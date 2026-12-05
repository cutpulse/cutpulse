import 'dotenv/config';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const MAX_VIDEO_UPLOAD_BYTES = 45 * 1024 * 1024; // 45 MB direct upload cap
const MAX_EXPORT_SOURCE_BYTES = 200 * 1024 * 1024; // 200 MB direct FFmpeg export cap
const DEV_MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB developer/admin bypass cap
const INLINE_VIDEO_LIMIT_BYTES = 12 * 1024 * 1024; // 12 MB fast inline bypass
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

const DEFAULT_ADMIN_EMAILS = ['sainathbhange5@gmail.com'];
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedFirebaseProjectId: string | null = null;
function getFirebaseProjectId(): string {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  if (process.env.FIREBASE_PROJECT_ID) {
    cachedFirebaseProjectId = process.env.FIREBASE_PROJECT_ID.trim();
    return cachedFirebaseProjectId;
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) {
      cachedFirebaseProjectId = parsed.projectId.trim();
      return cachedFirebaseProjectId;
    }
  } catch {
    // Fallback if config file is unavailable
  }
  return '';
}

function parseAdminCsv(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function getServerAdminEmails(): Set<string> {
  const configured = [
    ...parseAdminCsv(process.env.ADMIN_EMAILS),
    ...parseAdminCsv(process.env.VITE_ADMIN_EMAILS),
  ].map((email) => email.toLowerCase());
  const list = configured.length > 0 ? configured : DEFAULT_ADMIN_EMAILS;
  return new Set(list);
}

function getServerAdminUids(): Set<string> {
  return new Set([
    ...parseAdminCsv(process.env.ADMIN_UIDS),
    ...parseAdminCsv(process.env.VITE_ADMIN_UIDS),
  ]);
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedGoogleCerts && cachedGoogleCerts.expiresAt > Date.now()) {
    return cachedGoogleCerts.certs;
  }
  const response = await fetch(FIREBASE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (HTTP ${response.status}).`);
  }
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const certs = (await response.json()) as Record<string, string>;
  cachedGoogleCerts = {
    certs,
    expiresAt: Date.now() + maxAgeSec * 1000,
  };
  return certs;
}

interface VerifiedFirebaseClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  role?: string;
  admin?: boolean;
  isDeveloper?: boolean;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseClaims | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  try {
    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(encodedHeader);
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await fetchFirebasePublicCerts();
    const pemCert = certs[header.kid];
    if (!pemCert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${encodedHeader}.${encodedPayload}`);
    verifier.end();

    const sigBuffer = Buffer.from(
      encodedSignature.replace(/-/g, '+').replace(/_/g, '/'),
      'base64'
    );
    if (!verifier.verify(pemCert, sigBuffer)) return null;

    const payload = decodeBase64UrlJson<VerifiedFirebaseClaims>(encodedPayload);
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload.sub ||
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export interface ServerDeveloperContext {
  authenticated: boolean;
  isDeveloper: boolean;
  isAdmin: boolean;
  uid: string | null;
  email: string | null;
  source: 'email' | 'uid' | 'claim' | 'none';
}

async function resolveDeveloperBypass(req: Request): Promise<ServerDeveloperContext> {
  const claims = await verifyFirebaseBearerToken(req);
  if (!claims) {
    return {
      authenticated: false,
      isDeveloper: false,
      isAdmin: false,
      uid: null,
      email: null,
      source: 'none',
    };
  }

  const email = (claims.email || '').trim().toLowerCase();
  const uid = claims.sub;

  if (claims.role === 'admin' || claims.admin === true || claims.isDeveloper === true) {
    return { authenticated: true, isDeveloper: true, isAdmin: true, uid, email: email || null, source: 'claim' };
  }
  if (getServerAdminUids().has(uid)) {
    return { authenticated: true, isDeveloper: true, isAdmin: true, uid, email: email || null, source: 'uid' };
  }
  if (email && claims.email_verified === true && getServerAdminEmails().has(email)) {
    return { authenticated: true, isDeveloper: true, isAdmin: true, uid, email, source: 'email' };
  }

  return {
    authenticated: true,
    isDeveloper: false,
    isAdmin: false,
    uid,
    email: email || null,
    source: 'none',
  };
}

interface TempFileEntry {
  filePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  expiresAt: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cachedSources = new Map<string, TempFileEntry>();
const exportedClips = new Map<string, TempFileEntry>();

function pruneExpiredTempFiles() {
  const now = Date.now();
  for (const [id, entry] of cachedSources.entries()) {
    if (entry.expiresAt <= now) {
      cachedSources.delete(id);
      fs.promises.unlink(entry.filePath).catch(() => {});
    }
  }
  for (const [id, entry] of exportedClips.entries()) {
    if (entry.expiresAt <= now) {
      exportedClips.delete(id);
      fs.promises.unlink(entry.filePath).catch(() => {});
    }
  }
}

setInterval(pruneExpiredTempFiles, 5 * 60 * 1000).unref();

function hexToAssColor(hex: string, alphaHex = '00'): string {
  const clean = String(hex || '#FFFFFF').replace('#', '').trim();
  const full = /^[0-9a-fA-F]{6}$/.test(clean) ? clean : 'FFFFFF';
  const r = full.slice(0, 2);
  const g = full.slice(2, 4);
  const b = full.slice(4, 6);
  // ASS color format is &HAABBGGRR
  return `&H${alphaHex}${b}${g}${r}`.toUpperCase();
}

function formatAssTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, '\\N');
}

interface AssTextOverlayInput {
  text?: string;
  x?: number;
  y?: number;
  startTime?: number;
  endTime?: number;
  fontSize?: number;
  fontFamily?: string;
  color?: string;
  backgroundColor?: string;
  bold?: boolean;
  uppercase?: boolean;
}

function buildAssSubtitlesFile(opts: {
  width: number;
  height: number;
  clipStartTime: number;
  clipEndTime: number;
  playbackRate: number;
  showCaptions: boolean;
  captions: Array<{ startTime: number; endTime: number; text: string }>;
  captionStyle: string;
  captionFontFamily: string;
  captionPosition: string;
  captionAlignment: string;
  captionScale: number;
  captionUppercase: boolean;
  captionColor: string;
  captionAccentColor: string;
  showHookBanner?: boolean;
  hookText?: string;
  textOverlays?: AssTextOverlayInput[];
  watermarkText?: string;
  watermarkPosition?: string;
  watermarkOpacity?: number;
}): string {
  const { width, height, clipStartTime, clipEndTime, playbackRate } = opts;
  const minDim = Math.min(width, height);
  const isWide = width > height;
  const aspectFactor = isWide ? 0.86 : height / width > 1.5 ? 1.0 : 0.94;
  const userScale = Math.max(0.75, Math.min(1.35, opts.captionScale || 1));
  const fontSize = Math.max(18, Math.round((isWide ? 48 : 46) * (minDim / 1080) * aspectFactor * userScale));

  const fontMap: Record<string, string> = {
    modern: 'Liberation Sans',
    impact: 'Liberation Sans Narrow',
    serif: 'Liberation Serif',
    mono: 'JetBrains Mono',
  };
  const fontName =
    opts.captionStyle === 'editorial'
      ? 'Liberation Serif'
      : fontMap[opts.captionFontFamily] ?? 'Liberation Sans';

  // ASS Numpad alignment: 1-3 bottom, 4-6 middle, 7-9 top
  const rowBase = opts.captionPosition === 'top' ? 7 : opts.captionPosition === 'center' ? 4 : 1;
  const colOffset = opts.captionAlignment === 'left' ? 0 : opts.captionAlignment === 'right' ? 2 : 1;
  const alignment = rowBase + colOffset;

  const primaryColor = hexToAssColor(opts.captionColor, '00');
  const isBoxed = opts.captionStyle === 'subtitle-bar' || opts.captionStyle === 'boxed-pop';
  const borderStyle = isBoxed ? 3 : 1;
  const outlineColor =
    opts.captionStyle === 'boxed-pop'
      ? hexToAssColor(opts.captionAccentColor || '#9333EA', '15')
      : opts.captionStyle === 'subtitle-bar'
        ? '&H280B0D12'
        : '&H00080A0E';
  const backColor = '&H80000000';
  const outlineWidth = isBoxed ? Math.max(6, Math.round(fontSize * 0.22)) : Math.max(2, Math.round(fontSize * 0.09));
  const shadowDepth = opts.captionStyle === 'editorial' ? 2 : isBoxed ? 0 : 1;
  const marginV = Math.round(height * (opts.captionPosition === 'center' ? 0.04 : 0.08));
  const marginH = Math.round(width * 0.07);

  // Hook Banner Style (top center bold pill-like box)
  const hookFontSize = Math.max(18, Math.round(minDim * 0.042));
  const hookMarginV = Math.round(height * 0.055);

  // Watermark Style
  const wmFontSize = Math.max(14, Math.round(minDim * 0.024));
  const wmAlpha = Math.round((1 - Math.max(0.15, Math.min(1, opts.watermarkOpacity ?? 0.72))) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  const wmColor = `&H${wmAlpha}FFFFFF`;
  const wmAlignMap: Record<string, number> = {
    'top-left': 7,
    'top-right': 9,
    'bottom-left': 1,
    'bottom-right': 3,
  };
  const wmAlign = wmAlignMap[opts.watermarkPosition ?? 'top-right'] ?? 9;
  const wmMargin = Math.max(18, Math.round(minDim * 0.032));

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},${primaryColor},${primaryColor},${outlineColor},${backColor},-1,0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},${alignment},${marginH},${marginH},${marginV},1`,
    `Style: HookBanner,Liberation Sans,${hookFontSize},&H00FFFFFF,&H00FFFFFF,&H1C0B0D12,&H80000000,-1,0,0,0,100,100,0,0,3,${Math.max(8, Math.round(hookFontSize * 0.3))},0,8,${marginH},${marginH},${hookMarginV},1`,
    `Style: CustomText,Liberation Sans,${Math.max(20, Math.round(minDim * 0.045))},&H00FFFFFF,&H00FFFFFF,&H00080A0E,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,5,20,20,20,1`,
    `Style: Watermark,Liberation Sans,${wmFontSize},${wmColor},${wmColor},&H60000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,0,${wmAlign},${wmMargin},${wmMargin},${wmMargin},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const rate = playbackRate > 0 ? playbackRate : 1;
  const clipDuration = Math.max(0.2, (clipEndTime - clipStartTime) / rate);
  const lines: string[] = [];

  // 1. Captions
  if (opts.showCaptions && opts.captions.length > 0) {
    for (const cap of opts.captions) {
      const raw = String(cap.text ?? '').trim();
      if (!raw) continue;
      const relStart = Math.max(0, (cap.startTime - clipStartTime) / rate);
      const relEnd = Math.min(clipDuration, Math.max(relStart + 0.25, (cap.endTime - clipStartTime) / rate));
      if (relStart >= clipDuration || relEnd <= 0) continue;
      const formattedText = escapeAssText(opts.captionUppercase ? raw.toUpperCase() : raw);
      lines.push(
        `Dialogue: 1,${formatAssTimestamp(relStart)},${formatAssTimestamp(relEnd)},Default,,0,0,0,,${formattedText}`
      );
    }
  }

  // 2. Hook Headline Banner
  if (opts.showHookBanner && opts.hookText && opts.hookText.trim()) {
    const cleanHook = escapeAssText(opts.hookText.trim().slice(0, 120));
    lines.push(
      `Dialogue: 2,0:00:00.00,${formatAssTimestamp(clipDuration)},HookBanner,,0,0,0,,${cleanHook}`
    );
  }

  // 3. Custom Timed Text / Emoji Overlays
  if (Array.isArray(opts.textOverlays)) {
    for (const ov of opts.textOverlays) {
      const rawText = String(ov.text ?? '').trim();
      if (!rawText) continue;
      const ovStart = Math.max(0, (Number(ov.startTime ?? clipStartTime) - clipStartTime) / rate);
      const ovEnd = Math.min(
        clipDuration,
        Math.max(ovStart + 0.2, (Number(ov.endTime ?? clipEndTime) - clipStartTime) / rate)
      );
      if (ovStart >= clipDuration || ovEnd <= 0) continue;

      const px = Math.round((Math.max(5, Math.min(95, Number(ov.x ?? 50))) / 100) * width);
      const py = Math.round((Math.max(5, Math.min(95, Number(ov.y ?? 25))) / 100) * height);
      const fs = Math.max(16, Math.round((Math.max(16, Math.min(96, Number(ov.fontSize ?? 42))) / 1080) * minDim * 1.1));
      const ovFont = fontMap[String(ov.fontFamily ?? 'modern')] ?? 'Liberation Sans';
      const ovColor = hexToAssColor(String(ov.color ?? '#FFFFFF'), '00');
      const hasBg = Boolean(ov.backgroundColor && ov.backgroundColor !== 'transparent');
      const bgTag = hasBg
        ? `\\3c${hexToAssColor(String(ov.backgroundColor), '18')}\\bord${Math.max(6, Math.round(fs * 0.2))}`
        : `\\3c&H00080A0E&\\bord${Math.max(2, Math.round(fs * 0.08))}`;
      const boldTag = ov.bold === false ? '\\b0' : '\\b1';
      const finalText = escapeAssText(ov.uppercase ? rawText.toUpperCase() : rawText);
      const override = `{\\an5\\pos(${px},${py})\\fn${ovFont}\\fs${fs}${boldTag}\\1c${ovColor}&${bgTag}}`;
      lines.push(
        `Dialogue: 3,${formatAssTimestamp(ovStart)},${formatAssTimestamp(ovEnd)},CustomText,,0,0,0,,${override}${finalText}`
      );
    }
  }

  // 4. Watermark
  if (opts.watermarkText && opts.watermarkText.trim()) {
    const wmText = escapeAssText(opts.watermarkText.trim().slice(0, 60));
    lines.push(
      `Dialogue: 4,0:00:00.00,${formatAssTimestamp(clipDuration)},Watermark,,0,0,0,,${wmText}`
    );
  }

  return [...header, ...lines].join('\n');
}

async function probeVideoDimensions(filePath: string): Promise<{ width: number; height: number; hasAudio: boolean }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_streams', '-of', 'json', filePath],
      { timeout: 15_000 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
        tags?: { rotate?: string };
        side_data_list?: Array<{ rotation?: number | string }>;
      }>;
    };
    const streams = parsed.streams ?? [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const hasAudio = streams.some((s) => s.codec_type === 'audio');
    let width = Number(vStream?.width) || 1280;
    let height = Number(vStream?.height) || 720;

    // Respect mobile portrait rotation metadata (FFmpeg auto-rotates frames during filtering)
    const tagRot = Number(vStream?.tags?.rotate ?? 0);
    const sideRot = Number(
      vStream?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0
    );
    const rotation = Number.isFinite(tagRot) && tagRot !== 0 ? tagRot : sideRot;
    if (Number.isFinite(rotation) && Math.abs(Math.round(rotation)) % 180 === 90) {
      [width, height] = [height, width];
    }

    return { width, height, hasAudio };
  } catch {
    return { width: 1280, height: 720, hasAudio: true };
  }
}

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'video/ogg',
  'video/x-m4v',
  'video/mpeg',
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('500') ||
    msg.includes('INTERNAL') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('ECONNRESET')
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>,
  thinkingLevel: ThinkingLevel = ThinkingLevel.LOW
) {
  const attempts: Array<{ model: string; level: ThinkingLevel; delayMs: number; timeoutMs: number }> = [
    { model: PRIMARY_MODEL, level: thinkingLevel, delayMs: 0, timeoutMs: 42_000 },
    { model: FALLBACK_MODEL, level: ThinkingLevel.LOW, delayMs: 500, timeoutMs: 32_000 },
    { model: PRIMARY_MODEL, level: ThinkingLevel.LOW, delayMs: 1000, timeoutMs: 32_000 },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const config = {
        ...(params.config ?? {}),
        thinkingConfig: { thinkingLevel: attempt.level },
      };
      const reqPromise = ai.models.generateContent({
        ...params,
        model: attempt.model,
        config,
      });
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('DEADLINE_EXCEEDED: Model request timed out.'));
        }, attempt.timeoutMs);
      });
      return await Promise.race([reqPromise, timeoutPromise]);
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastError;
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, os.tmpdir());
  },
  filename: (_req, file, cb) => {
    const extMap: Record<string, string> = {
      'video/mp4': '.mp4',
      'video/webm': '.webm',
      'video/quicktime': '.mov',
      'video/x-matroska': '.mkv',
      'video/ogg': '.ogv',
      'video/x-m4v': '.m4v',
      'video/mpeg': '.mpeg',
      'audio/mpeg': '.mp3',
      'audio/mp3': '.mp3',
      'audio/wav': '.wav',
      'audio/x-wav': '.wav',
      'audio/mp4': '.m4a',
      'audio/x-m4a': '.m4a',
      'audio/aac': '.aac',
      'audio/ogg': '.ogg',
      'audio/webm': '.weba',
    };
    const safeExt = extMap[file.mimetype] ?? path.extname(file.originalname || '').toLowerCase() ?? '.mp4';
    cb(null, `cutpulse_${crypto.randomUUID()}${/^\.[a-z0-9]{2,5}$/.test(safeExt) ? safeExt : '.bin'}`);
  },
});

const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.ogv', '.m4v', '.mpeg', '.mpg', '.3gp']);
const ALLOWED_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.weba', '.flac']);

function isAcceptedVideoFile(file: Express.Multer.File): boolean {
  const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_VIDEO_MIMES.has(baseMime) || baseMime.startsWith('video/')) {
    return true;
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  return (baseMime === '' || baseMime === 'application/octet-stream') && ALLOWED_VIDEO_EXTENSIONS.has(ext);
}

function isAcceptedAudioFile(file: Express.Multer.File): boolean {
  const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
  if (baseMime.startsWith('audio/')) {
    return true;
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  return (baseMime === '' || baseMime === 'application/octet-stream') && ALLOWED_AUDIO_EXTENSIONS.has(ext);
}

const upload = multer({
  storage: uploadStorage,
  limits: {
    fileSize: MAX_VIDEO_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!isAcceptedVideoFile(file)) {
      cb(new Error(`Unsupported video format (${file.mimetype || 'unknown'}). Please upload MP4, WebM, MOV, or M4V.`));
      return;
    }
    cb(null, true);
  },
});

const devUpload = multer({
  storage: uploadStorage,
  limits: {
    fileSize: DEV_MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!isAcceptedVideoFile(file)) {
      cb(new Error(`Unsupported video format (${file.mimetype || 'unknown'}). Please upload MP4, WebM, MOV, or M4V.`));
      return;
    }
    cb(null, true);
  },
});

const exportSourceUpload = multer({
  storage: uploadStorage,
  limits: {
    fileSize: MAX_EXPORT_SOURCE_BYTES,
    files: 2,
  },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'music') {
      if (isAcceptedAudioFile(file)) {
        cb(null, true);
        return;
      }
      cb(new Error(`Unsupported audio track format (${file.mimetype || 'unknown'}). Use MP3, WAV, M4A, AAC, or OGG.`));
      return;
    }
    if (isAcceptedVideoFile(file)) {
      cb(null, true);
      return;
    }
    cb(new Error(`Unsupported video format (${file.mimetype || 'unknown'}).`));
  },
});

const devExportSourceUpload = multer({
  storage: uploadStorage,
  limits: {
    fileSize: DEV_MAX_UPLOAD_BYTES,
    files: 2,
  },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'music') {
      if (isAcceptedAudioFile(file)) {
        cb(null, true);
        return;
      }
      cb(new Error(`Unsupported audio track format (${file.mimetype || 'unknown'}). Use MP3, WAV, M4A, AAC, or OGG.`));
      return;
    }
    if (isAcceptedVideoFile(file)) {
      cb(null, true);
      return;
    }
    cb(new Error(`Unsupported video format (${file.mimetype || 'unknown'}).`));
  },
});

const transcodeUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, _file, cb) => cb(null, `cutpulse_raw_${crypto.randomUUID()}.webm`),
  }),
  limits: {
    fileSize: 160 * 1024 * 1024, // 160 MB max intermediate clip capture
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (baseMime === 'video/webm' || baseMime === 'video/mp4' || baseMime === 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new Error(`Unsupported intermediate recording type: ${file.mimetype}`));
  },
});

const devTranscodeUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, _file, cb) => cb(null, `cutpulse_raw_${crypto.randomUUID()}.webm`),
  }),
  limits: {
    fileSize: DEV_MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (baseMime === 'video/webm' || baseMime === 'video/mp4' || baseMime === 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new Error(`Unsupported intermediate recording type: ${file.mimetype}`));
  },
});

const publishingKitSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    tiktok: {
      type: Type.OBJECT,
      properties: {
        hookOverlay: { type: Type.STRING, description: 'Short 3-6 word on-screen hook for the first 2 seconds.' },
        caption: { type: Type.STRING, description: 'Punchy TikTok caption.' },
        hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
        pacingTip: { type: Type.STRING, description: 'Brief editing or sound pacing tip for TikTok.' },
      },
      required: ['hookOverlay', 'caption', 'hashtags', 'pacingTip'],
    },
    instagram: {
      type: Type.OBJECT,
      properties: {
        coverTitle: { type: Type.STRING, description: 'Clean 3-5 word Reels cover title.' },
        caption: { type: Type.STRING, description: 'Engaging Instagram Reels caption.' },
        hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
        cta: { type: Type.STRING, description: 'Clear call to action for saves or comments.' },
      },
      required: ['coverTitle', 'caption', 'hashtags', 'cta'],
    },
    youtube: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'High-CTR YouTube Shorts or highlight title under 70 characters.' },
        description: { type: Type.STRING, description: 'Concise SEO-friendly YouTube description.' },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['title', 'description', 'tags'],
    },
    blog: {
      type: Type.OBJECT,
      properties: {
        headline: { type: Type.STRING, description: 'Editorial subheading for embedding this clip in a blog post.' },
        pullQuote: { type: Type.STRING, description: 'Quotable takeaway or highlight line from the moment.' },
        summaryParagraph: { type: Type.STRING, description: '2-3 sentence blog context paragraph introducing the clip.' },
        altText: { type: Type.STRING, description: 'Accessible descriptive alt text for captured stills from this moment.' },
      },
      required: ['headline', 'pullQuote', 'summaryParagraph', 'altText'],
    },
  },
  required: ['tiktok', 'instagram', 'youtube', 'blog'],
};

const clipAnalysisResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    clips: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Concise, specific title describing the standout moment (4-8 words).' },
          startTime: { type: Type.NUMBER, description: 'Start time in seconds (float).' },
          endTime: { type: Type.NUMBER, description: 'End time in seconds (float), strictly greater than startTime.' },
          summary: { type: Type.STRING, description: '1-2 sentence summary of what happens in this moment.' },
          whyItWorks: { type: Type.STRING, description: 'Concrete editorial reason this action or high-interest scene hooks viewers.' },
          sceneType: {
            type: Type.STRING,
            description: 'Short category label for the scene (e.g. Action Peak, Climax, Visual Reveal, Reaction, Comedy Hook, Highlight).',
          },
          interestScore: {
            type: Type.INTEGER,
            description: 'Viewer retention & excitement score from 1 to 100 (90-100 = peak action/climax/must-watch moment).',
          },
          hookText: { type: Type.STRING, description: 'Short 3-7 word hook headline suitable for on-screen overlay.' },
          recommendedPlatforms: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Subset of: tiktok, instagram, youtube, blog',
          },
          captions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                startTime: { type: Type.NUMBER, description: 'Caption start in seconds relative to full video.' },
                endTime: { type: Type.NUMBER, description: 'Caption end in seconds relative to full video.' },
                text: { type: Type.STRING, description: 'Spoken words or crisp visual narration (3-8 words per line).' },
              },
              required: ['startTime', 'endTime', 'text'],
            },
          },
          autoCrop: {
            type: Type.OBJECT,
            description: 'AI subject-tracking framing & best still-capture timestamp based on visuals, characters, and sound.',
            properties: {
              panX: {
                type: Type.NUMBER,
                description: 'Horizontal framing offset from -80 (subject on far left) to 0 (centered) to +80 (subject on far right) to keep the main character/subject centered when cropping to 9:16.',
              },
              panY: {
                type: Type.NUMBER,
                description: 'Vertical framing offset from -60 (upper frame) to 0 (centered) to +60 (lower frame) to keep faces/action in frame.',
              },
              zoom: {
                type: Type.NUMBER,
                description: 'Recommended zoom factor between 1.0 and 1.45 to frame the speaker or key visual closely.',
              },
              characterFocus: {
                type: Type.STRING,
                description: 'Who or what is the main subject/character tracked in this moment (3-10 words).',
              },
              visualReason: {
                type: Type.STRING,
                description: 'What makes the visuals/action engaging here (fast movement, stunt, expression, reveal, scene change).',
              },
              soundCue: {
                type: Type.STRING,
                description: 'Key audio/sound hook (impact sound, music drop, vocal energy, punchline, laughter, crowd roar).',
              },
              bestFrameTime: {
                type: Type.NUMBER,
                description: 'Single sharpest, most eye-catching timestamp (in seconds, within [startTime, endTime]) to auto-capture as a thumbnail/blog cover.',
              },
            },
            required: ['panX', 'panY', 'zoom', 'characterFocus', 'visualReason', 'soundCue', 'bestFrameTime'],
          },
          publishingKit: publishingKitSchema,
        },
        required: [
          'title',
          'startTime',
          'endTime',
          'summary',
          'whyItWorks',
          'sceneType',
          'interestScore',
          'hookText',
          'recommendedPlatforms',
          'captions',
          'autoCrop',
          'publishingKit',
        ],
      },
    },
  },
  required: ['clips'],
};

interface RawClip {
  title?: string;
  startTime?: number;
  endTime?: number;
  summary?: string;
  whyItWorks?: string;
  sceneType?: string;
  interestScore?: number;
  hookText?: string;
  recommendedPlatforms?: string[];
  captions?: Array<{ startTime?: number; endTime?: number; text?: string }>;
  autoCrop?: {
    panX?: number;
    panY?: number;
    zoom?: number;
    characterFocus?: string;
    visualReason?: string;
    soundCue?: string;
    bestFrameTime?: number;
  };
  publishingKit?: unknown;
}

const VALID_PLATFORMS = new Set(['tiktok', 'instagram', 'youtube', 'blog']);

function normalizeAnalyzedClips(rawClips: RawClip[], durationSec: number) {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 1 ? durationSec : 60;
  return rawClips
    .map((clip, idx) => {
      let start = typeof clip.startTime === 'number' && Number.isFinite(clip.startTime) ? clip.startTime : 0;
      let end = typeof clip.endTime === 'number' && Number.isFinite(clip.endTime) ? clip.endTime : Math.min(safeDuration, start + 10);
      start = Math.max(0, Math.min(start, Math.max(0, safeDuration - 1)));
      end = Math.max(start + 1, Math.min(end, safeDuration));

      const platforms = Array.isArray(clip.recommendedPlatforms)
        ? clip.recommendedPlatforms
            .map((p) => String(p).toLowerCase().trim())
            .filter((p) => VALID_PLATFORMS.has(p))
        : [];

      const finalPlatforms = platforms.length > 0 ? Array.from(new Set(platforms)) : ['tiktok', 'instagram', 'youtube', 'blog'];

      const captions = Array.isArray(clip.captions)
        ? clip.captions
            .filter((c) => typeof c.text === 'string' && c.text.trim().length > 0)
            .map((c, cIdx) => {
              const cStart = Math.max(start, Math.min(Number(c.startTime ?? start), end - 0.3));
              const cEnd = Math.max(cStart + 0.3, Math.min(Number(c.endTime ?? cStart + 2.5), end));
              return {
                id: `cap-${idx}-${cIdx}-${crypto.randomUUID().slice(0, 6)}`,
                startTime: Number(cStart.toFixed(2)),
                endTime: Number(cEnd.toFixed(2)),
                text: String(c.text).trim().slice(0, 140),
              };
            })
        : [];

      const rawCrop = clip.autoCrop ?? {};
      const panX = Number.isFinite(Number(rawCrop.panX))
        ? Math.max(-85, Math.min(85, Math.round(Number(rawCrop.panX))))
        : 0;
      const panY = Number.isFinite(Number(rawCrop.panY))
        ? Math.max(-65, Math.min(65, Math.round(Number(rawCrop.panY))))
        : 0;
      const zoom = Number.isFinite(Number(rawCrop.zoom))
        ? Number(Math.max(1, Math.min(1.5, Number(rawCrop.zoom))).toFixed(2))
        : 1.05;
      const rawBestFrame = Number(rawCrop.bestFrameTime);
      const bestFrameTime = Number.isFinite(rawBestFrame)
        ? Number(Math.max(start, Math.min(end, rawBestFrame)).toFixed(2))
        : Number(((start + end) / 2).toFixed(2));

      const rawScore = Number(clip.interestScore);
      const interestScore = Number.isFinite(rawScore)
        ? Math.max(1, Math.min(100, Math.round(rawScore)))
        : 80;
      const sceneType = String(clip.sceneType || 'Action Peak').trim().slice(0, 40) || 'Highlight';

      return {
        id: `clip-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
        title: String(clip.title || `Highlight ${idx + 1}`).trim().slice(0, 100),
        startTime: Number(start.toFixed(2)),
        endTime: Number(end.toFixed(2)),
        summary: String(clip.summary || '').trim().slice(0, 400),
        whyItWorks: String(clip.whyItWorks || '').trim().slice(0, 300),
        sceneType,
        interestScore,
        hookText: String(clip.hookText || clip.title || '').trim().slice(0, 90),
        recommendedPlatforms: finalPlatforms,
        captions,
        autoCrop: {
          panX,
          panY,
          zoom,
          characterFocus: String(rawCrop.characterFocus || '').trim().slice(0, 100),
          visualReason: String(rawCrop.visualReason || '').trim().slice(0, 180),
          soundCue: String(rawCrop.soundCue || '').trim().slice(0, 180),
          bestFrameTime,
        },
        publishingKit: clip.publishingKit,
      };
    })
    .sort((a, b) => (b.interestScore - a.interestScore) || (a.startTime - b.startTime));
}

function buildClipPrompt(opts: {
  duration: number;
  clipCount: number;
  minClipDuration: number;
  maxClipDuration: number;
  language: string;
  focusPrompt: string;
  platforms: string[];
  mode: 'video' | 'frames';
}): string {
  const focusLine = opts.focusPrompt
    ? `Creator focus & instructions: "${opts.focusPrompt}".`
    : 'Creator focus: Hunt down the most exciting ACTION SCENES and high-retention moments viewers actually stop scrolling to watch—fast action, fights/stunts/gameplay peaks, dramatic visual reveals, intense character reactions, comedy/punchlines, and big audio/music drops.';

  const platformLine = opts.platforms.length
    ? `Primary target channels: ${opts.platforms.join(', ')}.`
    : 'Primary target channels: blog, youtube, instagram, tiktok.';

  // Respect user-chosen clip length while clamping safely to the source video's actual duration
  const effectiveMin = Math.max(1.5, Math.min(opts.minClipDuration, Math.max(1.5, opts.duration * 0.85)));
  const effectiveMax = Math.max(effectiveMin + 0.5, Math.min(opts.maxClipDuration, opts.duration));

  return [
    `You are an elite viral film & action-highlight editor analyzing a ${opts.duration.toFixed(1)}-second video (${opts.mode === 'video' ? 'watching the full video frames and listening to the entire audio/sound track' : 'inspecting timestamped visual keyframes annotated with motion intensity'}).`,
    `OUTPUT LANGUAGE REQUIREMENT: Write ALL clip titles, summaries, whyItWorks notes, sceneType labels, hookText, captions, autoCrop descriptions, and publishingKit copy naturally in ${opts.language}.`,
    focusLine,
    platformLine,
    `CRITICAL SCENE-SELECTION ACCURACY RULES (DO NOT MISS THE REAL ACTION):`,
    `1. SCAN THE ENTIRE TIMELINE from 0s to ${opts.duration.toFixed(1)}s before picking any clip. NEVER lazily slice the video into sequential/equal chunks (like 0-15s, 15-30s, 30-45s).`,
    `2. PRIORITIZE ACTION & VIEWER INTEREST: Pick the exact timestamps where peak action, intense motion, stunts, gameplay clutches, dramatic plot reveals, emotional confrontations, comedic punchlines, or loud sound/music drops actually occur.`,
    `3. EXPLICITLY SKIP BORING FOOTAGE: Do NOT clip logos, slow intros, static loading/menu screens, silent pauses, filler walking/setup transitions, or repetitive low-energy talking.`,
    `4. PRECISION CUT BOUNDARIES: Start each clip 0.5-1.5 seconds right BEFORE the action or hook begins (so the viewer gets clean anticipation) and end right AFTER the climax/payoff lands. Never cut right in the middle of an action hit or sentence.`,
    `5. DISTINCT NON-OVERLAPPING CLIPS: Return EXACTLY ${opts.clipCount} distinct, non-overlapping clips ranked by excitement with an honest interestScore (1-100) and a crisp sceneType (e.g., "Action Peak", "Climax", "Visual Reveal", "Reaction", "Comedy Hook").`,
    `6. BEST FRAME & METADATA: For each clip, return bestFrameTime as the single sharpest, most dynamic frame inside [startTime, endTime] (never a blurry transition or black fade) and describe the main characterFocus, visualReason, and soundCue.`,
    `Duration & timing rules:`,
    `- Every clip startTime and endTime MUST lie strictly between 0 and ${opts.duration.toFixed(2)} seconds.`,
    `- Target each clip duration between ${effectiveMin.toFixed(1)} and ${effectiveMax.toFixed(1)} seconds as closely as the video length allows.`,
    `- For captions: ${opts.mode === 'video' ? `transcribe or translate the spoken dialogue into crisp 3-7 word timed chunks in ${opts.language} within [startTime, endTime]; if there is no speech (e.g. pure action/music), write punchy short visual action captions in ${opts.language}.` : `write concise, punchy timed captions (3-7 words each) in ${opts.language} describing the action across [startTime, endTime].`}`,
    `- Tailor the publishingKit (TikTok, Instagram Reels, YouTube Shorts, and Blog Embed copy) concretely to what happens in each clip, written fluently in ${opts.language}.`,
  ].join('\n');
}

function formatApiError(err: unknown): { status: number; message: string } {
  let msg = err instanceof Error ? err.message : String(err);

  // Unwrap nested JSON error messages from SDK
  if (msg.startsWith('{')) {
    try {
      const parsed = JSON.parse(msg) as { error?: { message?: string; code?: number } };
      if (parsed.error?.message) {
        msg = parsed.error.message;
      }
    } catch {
      // keep raw message
    }
  }

  if (msg.includes('GEMINI_API_KEY')) {
    return { status: 500, message: msg };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API key was rejected. Please verify your key in Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Please wait a moment and try again, or check your quota in Settings > Secrets.',
    };
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return {
      status: 503,
      message: 'AI service is temporarily busy due to high demand. Please click Retry AI in a few seconds.',
    };
  }
  return {
    status: 500,
    message: msg || 'An unexpected error occurred while analyzing the video.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Server-verified Developer / Admin Bypass status check (cryptographically verifies Firebase ID token)
  app.get('/api/auth/admin-status', async (req: Request, res: Response) => {
    const ctx = await resolveDeveloperBypass(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      authenticated: ctx.authenticated,
      isDeveloper: ctx.isDeveloper,
      isAdmin: ctx.isAdmin,
      source: ctx.source,
    });
  });

  // Google Play Store Trusted Web Activity (TWA) Digital Asset Links verification.
  // Set ANDROID_PACKAGE_NAME and ANDROID_SHA256_CERT_FINGERPRINTS in Railway Variables.
  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const packageName = (process.env.ANDROID_PACKAGE_NAME || 'app.cutpulse.studio').trim();
    const fingerprints = (process.env.ANDROID_SHA256_CERT_FINGERPRINTS || '')
      .split(',')
      .map((fp) => fp.trim().toUpperCase())
      .filter((fp) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fp));

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');

    if (fingerprints.length === 0) {
      res.json([]);
      return;
    }

    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  // 1. Direct multimodal video analysis (fast inline for <=12MB, Gemini Files API for 12-45MB; unlimited for verified developer)
  app.post('/api/analyze-video', async (req: Request, res: Response, next: NextFunction) => {
    const devCtx = await resolveDeveloperBypass(req);
    (req as Request & { isDeveloper?: boolean }).isDeveloper = devCtx.isDeveloper;
    const activeUpload = devCtx.isDeveloper ? devUpload : upload;
    activeUpload.single('video')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'File upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      next();
    });
  }, async (req: Request, res: Response) => {
    const isDeveloper = Boolean((req as Request & { isDeveloper?: boolean }).isDeveloper);
    const uploadedFile = req.file;
    if (!uploadedFile) {
      res.status(400).json({ error: 'No video file provided.' });
      return;
    }

    let geminiFileName: string | null = null;
    let keepUploadedFile = false;
    try {
      const duration = Math.max(1, Math.min(isDeveloper ? 86400 : 7200, Number(req.body.duration) || 30));
      const clipCount = Math.max(
        1,
        Math.min(isDeveloper ? 100 : 15, Math.round(Number(req.body.clipCount) || 4))
      );
      const minClipDuration = Math.max(
        2,
        Math.min(isDeveloper ? 3600 : 180, Number(req.body.minClipDuration) || 10)
      );
      const maxClipDuration = Math.max(
        minClipDuration + 1,
        Math.min(isDeveloper ? 7200 : 300, Number(req.body.maxClipDuration) || 30)
      );
      const language = String(req.body.language ?? 'English').trim().slice(0, 60) || 'English';
      const focusPrompt = String(req.body.focusPrompt ?? '').trim().slice(0, 500);
      const platformsRaw = String(req.body.platforms ?? 'tiktok,instagram,youtube,blog');
      const platforms = platformsRaw
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter((p) => VALID_PLATFORMS.has(p));

      const ai = getGeminiClient();
      const prompt = buildClipPrompt({
        duration,
        clipCount,
        minClipDuration,
        maxClipDuration,
        language,
        focusPrompt,
        platforms,
        mode: 'video',
      });

      let mediaPart:
        | { inlineData: { mimeType: string; data: string } }
        | { fileData: { fileUri: string; mimeType: string } };

      if (uploadedFile.size <= INLINE_VIDEO_LIMIT_BYTES) {
        // Fast inline path — avoids slow Files API upload & transcoding wait
        const buffer = await fs.promises.readFile(uploadedFile.path);
        mediaPart = {
          inlineData: {
            mimeType: uploadedFile.mimetype,
            data: buffer.toString('base64'),
          },
        };
      } else {
        // Larger 12-45MB files use Gemini Files API
        const fileResult = await ai.files.upload({
          file: uploadedFile.path,
          config: {
            mimeType: uploadedFile.mimetype,
          },
        });

        geminiFileName = fileResult.name ?? null;
        if (!geminiFileName) {
          throw new Error('Failed to register video file with Gemini Files API.');
        }

        let currentFile = fileResult;
        const pollStart = Date.now();
        while (currentFile.state === 'PROCESSING') {
          if (Date.now() - pollStart > 45_000) {
            throw new Error('Video processing took too long. Switching to fast keyframe analysis is recommended.');
          }
          await new Promise((r) => setTimeout(r, 1200));
          currentFile = await ai.files.get({ name: geminiFileName });
        }

        if (currentFile.state === 'FAILED' || !currentFile.uri) {
          throw new Error('Gemini could not decode this video container. Try MP4 (H.264) or keyframe analysis.');
        }

        mediaPart = {
          fileData: {
            fileUri: currentFile.uri,
            mimeType: currentFile.mimeType ?? uploadedFile.mimetype,
          },
        };
      }

      const response = await generateWithFallback(
        ai,
        {
          contents: [
            {
              role: 'user',
              parts: [mediaPart, { text: prompt }],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: clipAnalysisResponseSchema,
          },
        },
        ThinkingLevel.LOW
      );

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText || '{"clips":[]}') as { clips?: RawClip[] };
      const clips = normalizeAnalyzedClips(parsed.clips ?? [], duration);

      if (clips.length === 0) {
        res.status(422).json({ error: 'No standout clips could be extracted. Try adjusting your prompt or duration.' });
        return;
      }

      // Cache source file temporarily on server so subsequent FFmpeg exports are instant without re-uploading
      const serverVideoId = crypto.randomUUID();
      cachedSources.set(serverVideoId, {
        filePath: uploadedFile.path,
        fileName: uploadedFile.originalname || 'source.mp4',
        mimeType: uploadedFile.mimetype,
        sizeBytes: uploadedFile.size,
        expiresAt: Date.now() + 45 * 60 * 1000,
      });
      keepUploadedFile = true;

      res.json({ clips, analysisMode: 'multimodal-video', serverVideoId });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    } finally {
      if (!keepUploadedFile) {
        await fs.promises.unlink(uploadedFile.path).catch(() => {});
      }
      if (geminiFileName) {
        try {
          const ai = getGeminiClient();
          await ai.files.delete({ name: geminiFileName });
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  });

  // 2. Keyframe-based multimodal analysis for large (>40MB) videos or fast fallback
  app.post('/api/analyze-frames', async (req: Request, res: Response) => {
    try {
      const { frames, duration, focusPrompt, clipCount, minClipDuration, maxClipDuration, language, platforms } = req.body as {
        frames?: Array<{ timestamp: number; dataUrl: string; motionScore?: number }>;
        duration?: number;
        focusPrompt?: string;
        clipCount?: number;
        minClipDuration?: number;
        maxClipDuration?: number;
        language?: string;
        platforms?: string[];
      };

      if (!Array.isArray(frames) || frames.length === 0 || frames.length > 24) {
        res.status(400).json({ error: 'Please supply between 1 and 24 video keyframes for analysis.' });
        return;
      }

      const safeDuration = Math.max(1, Math.min(14400, Number(duration) || 60));
      const safeClipCount = Math.max(1, Math.min(15, Math.round(Number(clipCount) || 4)));
      const safeMinDur = Math.max(2, Math.min(180, Number(minClipDuration) || 10));
      const safeMaxDur = Math.max(safeMinDur + 1, Math.min(300, Number(maxClipDuration) || 30));
      const safeLanguage = String(language ?? 'English').trim().slice(0, 60) || 'English';
      const safeFocus = String(focusPrompt ?? '').trim().slice(0, 500);
      const safePlatforms = Array.isArray(platforms)
        ? platforms.map((p) => String(p).toLowerCase()).filter((p) => VALID_PLATFORMS.has(p))
        : ['tiktok', 'instagram', 'youtube', 'blog'];

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      for (const frame of frames) {
        const ts = Number(frame.timestamp);
        const dataUrl = String(frame.dataUrl ?? '');
        const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
        if (!match || !Number.isFinite(ts) || ts < 0) {
          res.status(400).json({ error: 'Invalid keyframe payload.' });
          return;
        }
        const [, mimeType, base64Data] = match;
        if (base64Data.length > 1_200_000) {
          res.status(400).json({ error: 'Individual keyframe exceeds size limit.' });
          return;
        }
        const motionNum = Number(frame.motionScore);
        const motionTag =
          Number.isFinite(motionNum) && motionNum >= 0
            ? motionNum >= 70
              ? ` | Action/Motion: PEAK (${Math.round(motionNum)}/100)`
              : motionNum >= 40
                ? ` | Action/Motion: HIGH (${Math.round(motionNum)}/100)`
                : ` | Action/Motion: LOW (${Math.round(motionNum)}/100)`
            : '';
        parts.push({ text: `[Keyframe at ${ts.toFixed(1)}s${motionTag}]` });
        parts.push({ inlineData: { mimeType, data: base64Data } });
      }

      parts.push({
        text: buildClipPrompt({
          duration: safeDuration,
          clipCount: safeClipCount,
          minClipDuration: safeMinDur,
          maxClipDuration: safeMaxDur,
          language: safeLanguage,
          focusPrompt: safeFocus,
          platforms: safePlatforms,
          mode: 'frames',
        }),
      });

      const ai = getGeminiClient();
      const response = await generateWithFallback(
        ai,
        {
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: clipAnalysisResponseSchema,
          },
        },
        ThinkingLevel.LOW
      );

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText || '{"clips":[]}') as { clips?: RawClip[] };
      const clips = normalizeAnalyzedClips(parsed.clips ?? [], safeDuration);

      if (clips.length === 0) {
        res.status(422).json({ error: 'No standout clips could be extracted from these keyframes.' });
        return;
      }

      res.json({ clips, analysisMode: 'keyframe-sequence' });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Optional AI publishing copy refresh — gracefully falls back to local templates on rate limit / quota cap
  const copyQuotaByIp = new Map<string, { day: string; count: number }>();
  const SERVER_DAILY_COPY_CAP = 20;

  app.post('/api/generate-copy', async (req: Request, res: Response) => {
    const { title, summary, transcript, duration, tone, brandContext, language } = req.body as {
      title?: string;
      summary?: string;
      transcript?: string;
      duration?: number;
      tone?: string;
      brandContext?: string;
      language?: string;
    };

    const safeTitle = String(title ?? '').trim().slice(0, 140);
    const safeSummary = String(summary ?? '').trim().slice(0, 600);
    const safeTranscript = String(transcript ?? '').trim().slice(0, 2000);
    const safeTone = String(tone ?? 'Sharp & Editorial').trim().slice(0, 80);
    const safeBrand = String(brandContext ?? '').trim().slice(0, 200);
    const safeLanguage = String(language ?? 'English').trim().slice(0, 60) || 'English';
    const safeDuration = Math.max(1, Math.min(600, Number(duration) || 15));

    if (!safeTitle && !safeSummary && !safeTranscript) {
      res.status(400).json({ error: 'Provide clip title, summary, or captions to generate publishing copy.' });
      return;
    }

    const buildServerFallbackKit = () => {
      const cleanTitle = safeTitle || 'Highlight Moment';
      const words = cleanTitle
        .split(/\s+/)
        .map((w) => w.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
        .filter((w) => w.length >= 3)
        .slice(0, 3);
      const hashtags = Array.from(new Set([...words.map((w) => `#${w}`), '#shorts', '#videohighlight'])).slice(0, 5);
      const snippet =
        safeTranscript.slice(0, 150) ||
        safeSummary.slice(0, 160) ||
        `A focused ${Math.round(safeDuration)}-second highlight cut from "${cleanTitle}".`;
      const brandSuffix = safeBrand ? ` (${safeBrand})` : '';
      return {
        tiktok: {
          hookOverlay: cleanTitle.slice(0, 62),
          caption: `${cleanTitle}${brandSuffix}. ${snippet}`,
          hashtags,
          pacingTip: 'Start right on the motion peak and keep captions above the bottom safe zone.',
        },
        instagram: {
          coverTitle: cleanTitle.slice(0, 54),
          caption: `${cleanTitle}${brandSuffix}\n\n${snippet}`,
          hashtags: Array.from(new Set([...hashtags, '#reels'])).slice(0, 6),
          cta: 'Save or share this clip if you found it useful.',
        },
        youtube: {
          title: `${cleanTitle}${safeDuration <= 60 ? ' #Shorts' : ''}`.slice(0, 95),
          description: `${cleanTitle}${brandSuffix}\n\n${snippet}`,
          tags: Array.from(new Set([...words, 'highlight', 'clip', 'shorts'])).slice(0, 7),
        },
        blog: {
          headline: cleanTitle,
          pullQuote: safeTranscript.slice(0, 140) || safeSummary.slice(0, 140) || cleanTitle,
          summaryParagraph: `${snippet}${safeBrand ? ` Created for ${safeBrand}.` : ''}`,
          altText: `Video highlight clip titled "${cleanTitle}".`,
        },
      };
    };

    // Lightweight per-IP daily quota protection (bypassed for verified Developer / Admin)
    const devCtx = await resolveDeveloperBypass(req);
    const ipKey = String(req.ip || req.socket.remoteAddress || 'anon');
    const todayKey = new Date().toISOString().slice(0, 10);
    const prevQuota = copyQuotaByIp.get(ipKey);
    const usedToday = prevQuota && prevQuota.day === todayKey ? prevQuota.count : 0;
    if (!devCtx.isDeveloper && usedToday >= SERVER_DAILY_COPY_CAP) {
      res.json({
        publishingKit: buildServerFallbackKit(),
        fallbackUsed: true,
        notice:
          'Daily optional AI copy quota reached — generated clean local copy instead so you can keep editing.',
      });
      return;
    }

    try {
      const prompt = [
        `Create a platform-ready publishing kit for a ${safeDuration.toFixed(1)}-second video clip.`,
        `OUTPUT LANGUAGE: Write ALL copy, titles, captions, hooks, hashtags, and blog text naturally in ${safeLanguage}.`,
        `Clip title: ${safeTitle || 'Untitled highlight'}`,
        safeSummary ? `Summary: ${safeSummary}` : '',
        safeTranscript ? `Captions / spoken lines:\n${safeTranscript}` : '',
        `Desired voice/tone: ${safeTone}`,
        safeBrand ? `Creator/Brand context: ${safeBrand}` : '',
        `Return tailored, immediately publishable copy for TikTok, Instagram Reels, YouTube Shorts, and a Blog post embed.`,
      ]
        .filter(Boolean)
        .join('\n');

      const ai = getGeminiClient();
      const response = await generateWithFallback(ai, {
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: publishingKitSchema,
        },
      });

      const rawText = (response.text ?? '').trim();
      const publishingKit = JSON.parse(rawText || '{}');
      if (!devCtx.isDeveloper) {
        copyQuotaByIp.set(ipKey, { day: todayKey, count: usedToday + 1 });
      }
      res.json({ publishingKit, fallbackUsed: false, developerBypass: devCtx.isDeveloper });
    } catch (err) {
      const { status } = formatApiError(err);
      const notice =
        status === 429 || status === 503
          ? 'Optional AI copy hit a rate limit — generated clean local copy instead so you can keep editing.'
          : 'Optional AI copy service is currently unavailable — generated clean local copy instead.';
      res.json({
        publishingKit: buildServerFallbackKit(),
        fallbackUsed: true,
        notice,
      });
    }
  });

  // 4. FFmpeg MP4 Mastering: converts captured browser stream into universally playable H.264 + AAC faststart MP4
  app.post('/api/transcode-mp4', async (req: Request, res: Response, next: NextFunction) => {
    const devCtx = await resolveDeveloperBypass(req);
    const activeUpload = devCtx.isDeveloper ? devTranscodeUpload : transcodeUpload;
    activeUpload.single('clip')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Clip upload failed for mastering.';
        res.status(400).json({ error: message });
        return;
      }
      next();
    });
  }, async (req: Request, res: Response) => {
    const rawFile = req.file;
    if (!rawFile) {
      res.status(400).json({ error: 'No recorded clip provided for MP4 mastering.' });
      return;
    }

    const qualityMap: Record<string, { crf: string; audioBitrate: string }> = {
      '480p': { crf: '24', audioBitrate: '128k' },
      '720p': { crf: '21', audioBitrate: '160k' },
      '1080p': { crf: '18', audioBitrate: '192k' },
      '2k': { crf: '16', audioBitrate: '256k' },
    };

    const qualityKey = String(req.body.quality ?? '1080p').toLowerCase();
    const preset = qualityMap[qualityKey] ?? qualityMap['1080p'];
    const safeFps = Number(req.body.fps) === 60 ? 60 : 30;
    const rawName = String(req.body.filename ?? 'cutpulse-clip');
    const safeName =
      rawName
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80) || 'cutpulse-clip';

    const outputPath = path.join(os.tmpdir(), `cutpulse_mp4_${crypto.randomUUID()}.mp4`);

    try {
      const ffmpegArgs = [
        '-y',
        '-i',
        rawFile.path,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-r',
        String(safeFps),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        preset.crf,
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'main',
        '-level',
        '4.1',
        '-c:a',
        'aac',
        '-b:a',
        preset.audioBitrate,
        '-ar',
        '48000',
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        outputPath,
      ];

      await execFileAsync('ffmpeg', ffmpegArgs, {
        timeout: 120_000,
        maxBuffer: 10 * 1024 * 1024,
      });

      const stat = await fs.promises.stat(outputPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.mp4"`);

      const stream = fs.createReadStream(outputPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to stream mastered MP4 file.' });
        } else {
          res.end();
        }
      });
      res.on('finish', () => {
        fs.promises.unlink(outputPath).catch(() => {});
      });
      res.on('close', () => {
        fs.promises.unlink(outputPath).catch(() => {});
      });
      stream.pipe(res);
    } catch (err) {
      fs.promises.unlink(outputPath).catch(() => {});
      const message =
        err instanceof Error ? err.message : 'Failed to encode playable MP4 on server.';
      res.status(500).json({ error: `MP4 mastering failed: ${message.slice(0, 220)}` });
    } finally {
      fs.promises.unlink(rawFile.path).catch(() => {});
    }
  });

  // 5. Direct Server-Side FFmpeg Clip Export (fast H.264+AAC MP4 or MP3 audio, full pro video editor pipeline)
  app.post('/api/export-clip', async (req: Request, res: Response, next: NextFunction) => {
    const devCtx = await resolveDeveloperBypass(req);
    (req as Request & { isDeveloper?: boolean }).isDeveloper = devCtx.isDeveloper;
    const activeUpload = devCtx.isDeveloper ? devExportSourceUpload : exportSourceUpload;
    activeUpload.fields([
      { name: 'video', maxCount: 1 },
      { name: 'music', maxCount: 1 },
    ])(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'File upload failed for export.';
        res.status(400).json({ error: message });
        return;
      }
      next();
    });
  }, async (req: Request, res: Response) => {
    pruneExpiredTempFiles();

    const isDeveloper = Boolean((req as Request & { isDeveloper?: boolean }).isDeveloper);
    const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
    const uploadedVideo = filesMap.video?.[0];
    const uploadedMusic = filesMap.music?.[0];

    // Enforce 40MB cap on optional music file for regular users (bypassed for verified developer)
    if (!isDeveloper && uploadedMusic && uploadedMusic.size > 40 * 1024 * 1024) {
      fs.promises.unlink(uploadedMusic.path).catch(() => {});
      if (uploadedVideo) fs.promises.unlink(uploadedVideo.path).catch(() => {});
      res.status(400).json({ error: 'Background music file exceeds 40 MB limit.' });
      return;
    }

    let sourcePath: string | null = null;
    let returnedVideoId: string | null = null;
    const requestedVideoId = String(req.body.serverVideoId ?? '').trim();

    if (uploadedVideo) {
      returnedVideoId = crypto.randomUUID();
      cachedSources.set(returnedVideoId, {
        filePath: uploadedVideo.path,
        fileName: uploadedVideo.originalname || 'source.mp4',
        mimeType: uploadedVideo.mimetype,
        sizeBytes: uploadedVideo.size,
        expiresAt: Date.now() + 45 * 60 * 1000,
      });
      sourcePath = uploadedVideo.path;
    } else if (UUID_REGEX.test(requestedVideoId)) {
      const cached = cachedSources.get(requestedVideoId);
      if (cached && fs.existsSync(cached.filePath)) {
        cached.expiresAt = Date.now() + 45 * 60 * 1000;
        sourcePath = cached.filePath;
        returnedVideoId = requestedVideoId;
      }
    }

    if (!sourcePath) {
      if (uploadedMusic) fs.promises.unlink(uploadedMusic.path).catch(() => {});
      res.status(400).json({
        error: 'Source video needs to be sent for export.',
        needsUpload: true,
      });
      return;
    }

    let assFilePath: string | null = null;
    const exportId = crypto.randomUUID();
    let outputPath = path.join(os.tmpdir(), `cutpulse_export_${exportId}.mp4`);

    try {
      const rawSettings = typeof req.body.settings === 'string' ? JSON.parse(req.body.settings) : req.body;
      const exportFormat = String(rawSettings.format ?? 'mp4').toLowerCase() === 'mp3' ? 'mp3' : 'mp4';
      if (exportFormat === 'mp3') {
        outputPath = path.join(os.tmpdir(), `cutpulse_export_${exportId}.mp3`);
      }

      const startTime = Math.max(0, Number(rawSettings.startTime) || 0);
      const endTime = Math.max(startTime + 0.4, Number(rawSettings.endTime) || startTime + 10);
      const clipDuration = Math.min(600, Math.max(0.4, endTime - startTime));

      const qualityKey = String(rawSettings.quality ?? '1080p').toLowerCase();
      const qualityConfig: Record<string, { scale: number; crf: string; audioBitrate: string; preset: string }> = {
        '480p': { scale: 0.4445, crf: '24', audioBitrate: '128k', preset: 'ultrafast' },
        '720p': { scale: 0.6667, crf: '21', audioBitrate: '160k', preset: 'superfast' },
        '1080p': { scale: 1, crf: '19', audioBitrate: '192k', preset: 'superfast' },
        '2k': { scale: 1.3334, crf: '17', audioBitrate: '256k', preset: 'veryfast' },
      };
      const qCfg = qualityConfig[qualityKey] ?? qualityConfig['1080p'];
      const safeFps = Number(rawSettings.fps) === 60 ? 60 : 30;
      const aspectRatio = String(rawSettings.aspectRatio ?? 'original');
      const fitMode = String(rawSettings.fitMode ?? 'blur');
      const matteHex = /^#[0-9a-fA-F]{6}$/.test(String(rawSettings.matteColor ?? ''))
        ? String(rawSettings.matteColor).slice(1)
        : '0B0D12';

      const probed = await probeVideoDimensions(sourcePath);

      // Transform settings
      const rotationRaw = Number(rawSettings.rotation) || 0;
      const rotation = [0, 90, 180, 270].includes(rotationRaw) ? rotationRaw : 0;
      const flipH = Boolean(rawSettings.flipH);
      const flipV = Boolean(rawSettings.flipV);

      const effW = rotation === 90 || rotation === 270 ? probed.height : probed.width;
      const effH = rotation === 90 || rotation === 270 ? probed.width : probed.height;

      // Speed & Reverse
      const rawRate = Number(rawSettings.playbackRate);
      const playbackRate = [0.5, 0.75, 1, 1.25, 1.5, 2].includes(rawRate) ? rawRate : 1;
      const reverse = Boolean(rawSettings.reverse) && clipDuration <= 60;
      const finalDuration = Math.max(0.2, clipDuration / playbackRate);

      // Audio settings
      const muteAudio = Boolean(rawSettings.muteAudio);
      const volumePct = Math.max(0, Math.min(200, Number(rawSettings.volume ?? 100)));
      const audioFadeIn = Math.max(0, Math.min(3, Number(rawSettings.audioFadeIn) || 0));
      const audioFadeOut = Math.max(0, Math.min(3, Number(rawSettings.audioFadeOut) || 0));
      const musicVolumePct = Math.max(0, Math.min(150, Number(rawSettings.musicVolume ?? 45)));
      const musicStartOffset = Math.max(0, Math.min(3600, Number(rawSettings.musicStartOffset) || 0));
      const musicLoop = rawSettings.musicLoop !== false;

      const rawName = String(rawSettings.filename ?? 'cutpulse-clip');
      const safeName =
        rawName
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80) || 'cutpulse-clip';

      // Helper to build audio filter chain for both MP4 and MP3 exports
      const useOriginalAudio = probed.hasAudio && !muteAudio && volumePct > 0;
      const hasMusic = Boolean(uploadedMusic && musicVolumePct > 0);

      const buildAudioFilters = (musicInputIndex: number): { filters: string[]; outputLabel: string | null } => {
        const aFilters: string[] = [];
        let origLabel: string | null = null;
        let musLabel: string | null = null;

        if (useOriginalAudio) {
          const chain: string[] = [];
          if (reverse) chain.push('areverse');
          if (playbackRate !== 1) chain.push(`atempo=${playbackRate.toFixed(2)}`);
          if (Math.abs(volumePct - 100) > 1) chain.push(`volume=${(volumePct / 100).toFixed(2)}`);
          if (audioFadeIn > 0.05) {
            chain.push(`afade=t=in:st=0:d=${Math.min(audioFadeIn, finalDuration / 2).toFixed(2)}`);
          }
          if (audioFadeOut > 0.05) {
            const fadeDur = Math.min(audioFadeOut, finalDuration / 2);
            const fadeStart = Math.max(0, finalDuration - fadeDur);
            chain.push(`afade=t=out:st=${fadeStart.toFixed(2)}:d=${fadeDur.toFixed(2)}`);
          }
          if (chain.length > 0) {
            aFilters.push(`[0:a:0]${chain.join(',')}[a_orig]`);
            origLabel = '[a_orig]';
          } else {
            origLabel = '0:a:0';
          }
        }

        if (hasMusic) {
          const mChain: string[] = [`atrim=0:${finalDuration.toFixed(3)}`, 'asetpts=PTS-STARTPTS'];
          mChain.push(`volume=${(musicVolumePct / 100).toFixed(2)}`);
          if (audioFadeIn > 0.05) {
            mChain.push(`afade=t=in:st=0:d=${Math.min(audioFadeIn, finalDuration / 2).toFixed(2)}`);
          }
          if (audioFadeOut > 0.05) {
            const fadeDur = Math.min(audioFadeOut, finalDuration / 2);
            const fadeStart = Math.max(0, finalDuration - fadeDur);
            mChain.push(`afade=t=out:st=${fadeStart.toFixed(2)}:d=${fadeDur.toFixed(2)}`);
          }
          aFilters.push(`[${musicInputIndex}:a:0]${mChain.join(',')}[a_mus]`);
          musLabel = '[a_mus]';
        }

        if (origLabel && musLabel) {
          const left = origLabel.startsWith('[') ? origLabel : `[${origLabel}]`;
          aFilters.push(`${left}${musLabel}amix=inputs=2:duration=first:dropout_transition=2:normalize=0[a_mix]`);
          return { filters: aFilters, outputLabel: '[a_mix]' };
        }
        if (origLabel) {
          return { filters: aFilters, outputLabel: origLabel };
        }
        if (musLabel) {
          return { filters: aFilters, outputLabel: musLabel };
        }
        return { filters: [], outputLabel: null };
      };

      // Audio-Only MP3 Export Path
      if (exportFormat === 'mp3') {
        const audioSetup = buildAudioFilters(1);
        if (!audioSetup.outputLabel) {
          res.status(400).json({ error: 'Cannot export MP3 because original audio is muted/missing and no music track is attached.' });
          return;
        }
        const mp3Args: string[] = [
          '-y',
          '-threads',
          '0',
          '-ss',
          startTime.toFixed(3),
          '-t',
          clipDuration.toFixed(3),
          '-i',
          sourcePath,
        ];
        if (uploadedMusic && hasMusic) {
          if (musicLoop) mp3Args.push('-stream_loop', '-1');
          if (musicStartOffset > 0) mp3Args.push('-ss', musicStartOffset.toFixed(3));
          mp3Args.push('-i', uploadedMusic.path);
        }
        if (audioSetup.filters.length > 0) {
          mp3Args.push('-filter_complex', audioSetup.filters.join(';'));
        }
        mp3Args.push(
          '-map',
          audioSetup.outputLabel,
          '-vn',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '192k',
          '-ar',
          '48000',
          '-ac',
          '2',
          outputPath
        );

        await execFileAsync('ffmpeg', mp3Args, {
          timeout: 120_000,
          maxBuffer: 10 * 1024 * 1024,
        });

        const stat = await fs.promises.stat(outputPath);
        const finalFileName = `${safeName}.mp3`;
        exportedClips.set(exportId, {
          filePath: outputPath,
          fileName: finalFileName,
          mimeType: 'audio/mpeg',
          sizeBytes: stat.size,
          expiresAt: Date.now() + 20 * 60 * 1000,
        });

        res.json({
          exportId,
          downloadUrl: `/api/exports/${exportId}?download=1`,
          streamUrl: `/api/exports/${exportId}`,
          fileName: finalFileName,
          sizeBytes: stat.size,
          width: 0,
          height: 0,
          serverVideoId: returnedVideoId,
          format: 'mp3',
        });
        return;
      }

      // Compute exact target output canvas dimensions (always even integers for H.264 yuv420p)
      let baseW = 1920;
      let baseH = 1080;
      if (aspectRatio === '9:16') {
        baseW = 1080;
        baseH = 1920;
      } else if (aspectRatio === '4:5') {
        baseW = 1080;
        baseH = 1350;
      } else if (aspectRatio === '1:1') {
        baseW = 1080;
        baseH = 1080;
      } else if (aspectRatio === '16:9') {
        baseW = 1920;
        baseH = 1080;
      } else {
        const norm = 1920 / Math.max(16, effW, effH);
        baseW = Math.max(256, Math.round((effW * norm) / 2) * 2);
        baseH = Math.max(256, Math.round((effH * norm) / 2) * 2);
      }

      const outW = Math.max(256, Math.round((baseW * qCfg.scale) / 2) * 2);
      const outH = Math.max(256, Math.round((baseH * qCfg.scale) / 2) * 2);

      // Color grade & fine adjustments (matching all 8 grades in videoEngine.ts)
      const colorGrade = String(rawSettings.colorGrade ?? 'original');
      let bright = Math.max(70, Math.min(130, Number(rawSettings.brightness) || 100));
      let contr = Math.max(70, Math.min(140, Number(rawSettings.contrast) || 100));
      let sat = Math.max(0, Math.min(160, Number(rawSettings.saturation) || 100));
      const exposure = Math.max(-50, Math.min(50, Number(rawSettings.exposure) || 0));
      let warmth = Math.max(-50, Math.min(50, Number(rawSettings.warmth) || 0));
      const sharpness = Math.max(0, Math.min(100, Number(rawSettings.sharpness) || 0));
      const vignette = Math.max(0, Math.min(100, Number(rawSettings.vignette) || 0));

      bright = Math.max(50, Math.min(160, bright + exposure * 0.55));

      if (colorGrade === 'cinema') {
        contr *= 1.12;
        sat *= 0.92;
        bright *= 0.97;
      } else if (colorGrade === 'crisp') {
        contr *= 1.08;
        sat *= 1.12;
        bright *= 1.03;
      } else if (colorGrade === 'warm-film') {
        contr *= 1.04;
        sat *= 1.06;
        warmth += 18;
      } else if (colorGrade === 'cool-teal') {
        contr *= 1.06;
        sat *= 1.04;
        warmth -= 22;
      } else if (colorGrade === 'vivid') {
        contr *= 1.1;
        sat *= 1.28;
        bright *= 1.04;
      } else if (colorGrade === 'vintage') {
        contr *= 0.95;
        sat *= 0.8;
        bright *= 1.02;
        warmth += 24;
      } else if (colorGrade === 'mono') {
        sat = 0;
        contr *= 1.15;
      }

      const eqBrightness = ((bright - 100) / 100) * 0.4;
      const eqContrast = contr / 100;
      const eqSaturation = sat / 100;
      const hasEqAdjust =
        Math.abs(eqBrightness) > 0.01 ||
        Math.abs(eqContrast - 1) > 0.02 ||
        Math.abs(eqSaturation - 1) > 0.02;

      const zoom = Math.max(1, Math.min(2.2, Number(rawSettings.zoom) || 1));
      const panX = Math.max(-100, Math.min(100, Number(rawSettings.panX) || 0));
      const panY = Math.max(-100, Math.min(100, Number(rawSettings.panY) || 0));

      // Build clean FFmpeg video filtergraph
      const filterParts: string[] = [];
      let currentLabel = '[0:v]';

      // Step 1: Rotate & Flip transforms
      const xformOps: string[] = [];
      if (rotation === 90) xformOps.push('transpose=1');
      else if (rotation === 180) xformOps.push('hflip', 'vflip');
      else if (rotation === 270) xformOps.push('transpose=2');
      if (flipH) xformOps.push('hflip');
      if (flipV) xformOps.push('vflip');

      if (xformOps.length > 0) {
        filterParts.push(`${currentLabel}${xformOps.join(',')}[v_xform]`);
        currentLabel = '[v_xform]';
      }

      // Step 2: Aspect ratio & framing
      if (aspectRatio === 'original' && fitMode !== 'cover' && zoom <= 1.01) {
        filterParts.push(
          `${currentLabel}scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[v_framed]`
        );
        currentLabel = '[v_framed]';
      } else if (fitMode === 'cover') {
        const coverScale = Math.max(outW / effW, outH / effH) * zoom;
        const scaledW = Math.max(outW, Math.round((effW * coverScale) / 2) * 2);
        const scaledH = Math.max(outH, Math.round((effH * coverScale) / 2) * 2);
        const maxPanX = Math.max(0, (scaledW - outW) / 2);
        const maxPanY = Math.max(0, (scaledH - outH) / 2);
        const cropX = Math.max(0, Math.min(scaledW - outW, Math.round((scaledW - outW) / 2 + (panX / 100) * maxPanX)));
        const cropY = Math.max(0, Math.min(scaledH - outH, Math.round((scaledH - outH) / 2 + (panY / 100) * maxPanY)));
        filterParts.push(
          `${currentLabel}scale=${scaledW}:${scaledH}:flags=lanczos,crop=${outW}:${outH}:${cropX}:${cropY},setsar=1[v_framed]`
        );
        currentLabel = '[v_framed]';
      } else if (fitMode === 'matte') {
        filterParts.push(
          `${currentLabel}scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=0x${matteHex},setsar=1[v_framed]`
        );
        currentLabel = '[v_framed]';
      } else {
        filterParts.push(
          `${currentLabel}split[v_bg_in][v_fg_in];` +
            `[v_bg_in]scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=fast_bilinear,crop=${outW}:${outH},boxblur=luma_radius=16:luma_power=2:chroma_radius=8:chroma_power=2,eq=brightness=-0.16[v_bg];` +
            `[v_fg_in]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos[v_fg];` +
            `[v_bg][v_fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v_framed]`
        );
        currentLabel = '[v_framed]';
      }

      // Step 3: Color grading, warmth, sharpness, vignette
      const lookOps: string[] = [];
      if (hasEqAdjust) {
        lookOps.push(
          `eq=brightness=${eqBrightness.toFixed(3)}:contrast=${eqContrast.toFixed(3)}:saturation=${eqSaturation.toFixed(3)}`
        );
      }
      if (Math.abs(warmth) > 3 && colorGrade !== 'mono') {
        const wNorm = Math.max(-0.35, Math.min(0.35, (warmth / 50) * 0.2));
        lookOps.push(`colorbalance=rm=${wNorm.toFixed(3)}:bm=${(-wNorm).toFixed(3)}`);
      }
      if (sharpness > 5) {
        const amt = ((sharpness / 100) * 1.4).toFixed(2);
        lookOps.push(`unsharp=5:5:${amt}:5:5:0.0`);
      }
      if (vignette > 5) {
        const angle = (0.35 + (vignette / 100) * 0.9).toFixed(3);
        lookOps.push(`vignette=angle=${angle}`);
      }
      if (lookOps.length > 0) {
        filterParts.push(`${currentLabel}${lookOps.join(',')}[v_look]`);
        currentLabel = '[v_look]';
      }

      // Step 4: Reverse & Speed
      if (reverse) {
        filterParts.push(`${currentLabel}reverse[v_rev]`);
        currentLabel = '[v_rev]';
      }
      if (playbackRate !== 1) {
        filterParts.push(`${currentLabel}setpts=${(1 / playbackRate).toFixed(4)}*PTS[v_speed]`);
        currentLabel = '[v_speed]';
      }

      // Step 5: Video Fade In / Fade Out transitions
      const fadeIn = Math.max(0, Math.min(2, Number(rawSettings.fadeIn) || 0));
      const fadeOut = Math.max(0, Math.min(2, Number(rawSettings.fadeOut) || 0));
      const fadeOps: string[] = [];
      if (fadeIn > 0.05) {
        fadeOps.push(`fade=t=in:st=0:d=${Math.min(fadeIn, finalDuration / 2).toFixed(2)}`);
      }
      if (fadeOut > 0.05) {
        const fDur = Math.min(fadeOut, finalDuration / 2);
        const fStart = Math.max(0, finalDuration - fDur);
        fadeOps.push(`fade=t=out:st=${fStart.toFixed(2)}:d=${fDur.toFixed(2)}`);
      }
      if (fadeOps.length > 0) {
        filterParts.push(`${currentLabel}${fadeOps.join(',')}[v_fade]`);
        currentLabel = '[v_fade]';
      }

      // Step 6: Optional Clip Progress Bar
      const showProgressBar = Boolean(rawSettings.showProgressBar);
      if (showProgressBar) {
        const barHex = /^#[0-9a-fA-F]{6}$/.test(String(rawSettings.progressBarColor ?? ''))
          ? String(rawSettings.progressBarColor).slice(1)
          : 'A3F01C';
        const barH = Math.max(6, Math.round(outH * 0.008));
        filterParts.push(
          `color=c=0x${barHex}:s=${outW}x${barH}:d=${finalDuration.toFixed(3)}[v_bar];` +
            `${currentLabel}[v_bar]overlay=x='-W*(1-min(1,t/${finalDuration.toFixed(3)}))':y=H-h:shortest=1[v_pbar]`
        );
        currentLabel = '[v_pbar]';
      }

      // Step 7: Burned-in Captions, Hook Banner, Custom Text Overlays & Watermark via ASS
      const showCaptions = Boolean(rawSettings.showCaptions);
      const captions = Array.isArray(rawSettings.captions) ? rawSettings.captions : [];
      const showHookBanner = Boolean(rawSettings.showHookBanner);
      const hookText = String(rawSettings.hookText ?? '');
      const textOverlays = Array.isArray(rawSettings.textOverlays) ? (rawSettings.textOverlays as AssTextOverlayInput[]) : [];
      const watermarkText = String(rawSettings.watermarkText ?? '');

      const hasAssContent =
        (showCaptions && captions.length > 0) ||
        (showHookBanner && hookText.trim().length > 0) ||
        textOverlays.some((o) => String(o?.text ?? '').trim().length > 0) ||
        watermarkText.trim().length > 0;

      if (hasAssContent) {
        const assContent = buildAssSubtitlesFile({
          width: outW,
          height: outH,
          clipStartTime: startTime,
          clipEndTime: endTime,
          playbackRate,
          showCaptions,
          captions,
          captionStyle: String(rawSettings.captionStyle ?? 'kinetic'),
          captionFontFamily: String(rawSettings.captionFontFamily ?? 'modern'),
          captionPosition: String(rawSettings.captionPosition ?? 'bottom'),
          captionAlignment: String(rawSettings.captionAlignment ?? 'center'),
          captionScale: Number(rawSettings.captionScale) || 1,
          captionUppercase: Boolean(rawSettings.captionUppercase),
          captionColor: String(rawSettings.captionColor ?? '#FFFFFF'),
          captionAccentColor: String(rawSettings.captionAccentColor ?? '#9333EA'),
          showHookBanner,
          hookText,
          textOverlays,
          watermarkText,
          watermarkPosition: String(rawSettings.watermarkPosition ?? 'top-right'),
          watermarkOpacity: Number(rawSettings.watermarkOpacity ?? 0.72),
        });
        assFilePath = path.join(os.tmpdir(), `cutpulse_subs_${exportId}.ass`);
        await fs.promises.writeFile(assFilePath, assContent, 'utf8');
        const escapedAss = assFilePath.replace(/\\/g, '/').replace(/:/g, '\\:');
        filterParts.push(`${currentLabel}ass='${escapedAss}'[v_sub]`);
        currentLabel = '[v_sub]';
      }

      // Step 8: Audio Mixer
      const audioSetup = buildAudioFilters(1);
      if (audioSetup.filters.length > 0) {
        filterParts.push(...audioSetup.filters);
      }

      // Place -ss and -t BEFORE -i so the exact source [startTime, endTime] is trimmed before speed adjustments
      const ffmpegArgs: string[] = [
        '-y',
        '-threads',
        '0',
        '-ss',
        startTime.toFixed(3),
        '-t',
        clipDuration.toFixed(3),
        '-i',
        sourcePath,
      ];

      if (uploadedMusic && hasMusic) {
        if (musicLoop) ffmpegArgs.push('-stream_loop', '-1');
        if (musicStartOffset > 0) ffmpegArgs.push('-ss', musicStartOffset.toFixed(3));
        ffmpegArgs.push('-i', uploadedMusic.path);
      }

      ffmpegArgs.push('-filter_complex', filterParts.join(';'), '-map', currentLabel);

      if (audioSetup.outputLabel) {
        ffmpegArgs.push(
          '-map',
          audioSetup.outputLabel,
          '-c:a',
          'aac',
          '-b:a',
          qCfg.audioBitrate,
          '-ar',
          '48000',
          '-ac',
          '2'
        );
      } else {
        ffmpegArgs.push('-an');
      }

      ffmpegArgs.push(
        '-r',
        String(safeFps),
        '-c:v',
        'libx264',
        '-preset',
        qCfg.preset,
        '-crf',
        qCfg.crf,
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'main',
        '-level',
        '4.1',
        '-movflags',
        '+faststart',
        outputPath
      );

      await execFileAsync('ffmpeg', ffmpegArgs, {
        timeout: 180_000,
        maxBuffer: 12 * 1024 * 1024,
      });

      const stat = await fs.promises.stat(outputPath);
      const finalFileName = `${safeName}.mp4`;

      exportedClips.set(exportId, {
        filePath: outputPath,
        fileName: finalFileName,
        mimeType: 'video/mp4',
        sizeBytes: stat.size,
        width: outW,
        height: outH,
        expiresAt: Date.now() + 20 * 60 * 1000,
      });

      res.json({
        exportId,
        downloadUrl: `/api/exports/${exportId}?download=1`,
        streamUrl: `/api/exports/${exportId}`,
        fileName: finalFileName,
        sizeBytes: stat.size,
        width: outW,
        height: outH,
        serverVideoId: returnedVideoId,
        format: 'mp4',
      });
    } catch (err) {
      fs.promises.unlink(outputPath).catch(() => {});
      const message =
        err instanceof Error ? err.message : 'Server FFmpeg export failed.';
      res.status(500).json({ error: `Export failed: ${message.slice(0, 260)}` });
    } finally {
      if (assFilePath) {
        fs.promises.unlink(assFilePath).catch(() => {});
      }
      if (uploadedMusic) {
        fs.promises.unlink(uploadedMusic.path).catch(() => {});
      }
    }
  });

  // 6. Real HTTP Download & Byte-Range Streaming Route for Mastered MP4 / MP3 (works natively on Android Brave, iOS Safari, & Desktop)
  app.get('/api/exports/:id', (req: Request, res: Response) => {
    const id = String(req.params.id ?? '');
    if (!UUID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid export identifier.' });
      return;
    }

    const entry = exportedClips.get(id);
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({ error: 'Export expired or not found. Please export the clip again.' });
      return;
    }

    res.setHeader('Content-Type', entry.mimeType || 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=600');
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${entry.fileName}"`);
    }
    res.sendFile(entry.filePath);
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CutPulse server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
