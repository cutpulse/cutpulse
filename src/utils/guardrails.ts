import type { ExportQualityKey } from '../types';

export const MAX_CLIPS_PER_BATCH = 20;
export const AI_SESSION_LIMIT = 5;
export const AI_DAILY_LIMIT = 10;
export const AUTH_COOLDOWN_MS = 3000;

const AI_DAILY_STORAGE_KEY = 'cutpulse_ai_copy_quota_v1';
let sessionAiCalls = 0;

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function readDailyAiCount(): number {
  try {
    const raw = window.localStorage.getItem(AI_DAILY_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { date?: string; count?: number };
    if (parsed.date !== getTodayKey()) return 0;
    return Math.max(0, Number(parsed.count) || 0);
  } catch {
    return 0;
  }
}

export interface AiQuotaStatus {
  allowed: boolean;
  sessionUsed: number;
  sessionRemaining: number;
  dailyUsed: number;
  dailyRemaining: number;
  reason?: string;
}

export function getAiQuotaStatus(): AiQuotaStatus {
  const dailyUsed = readDailyAiCount();
  const sessionRemaining = Math.max(0, AI_SESSION_LIMIT - sessionAiCalls);
  const dailyRemaining = Math.max(0, AI_DAILY_LIMIT - dailyUsed);

  if (sessionRemaining <= 0) {
    return {
      allowed: false,
      sessionUsed: sessionAiCalls,
      sessionRemaining: 0,
      dailyUsed,
      dailyRemaining,
      reason: `You have reached the optional AI copy limit for this session (${AI_SESSION_LIMIT}/session). Generated clean local copy instead—all video clipping, stills, and exports remain unlimited.`,
    };
  }

  if (dailyRemaining <= 0) {
    return {
      allowed: false,
      sessionUsed: sessionAiCalls,
      sessionRemaining,
      dailyUsed,
      dailyRemaining: 0,
      reason: `You have reached today's optional AI copy limit (${AI_DAILY_LIMIT}/day). Generated clean local copy instead—all video clipping, stills, and exports remain unlimited.`,
    };
  }

  return {
    allowed: true,
    sessionUsed: sessionAiCalls,
    sessionRemaining,
    dailyUsed,
    dailyRemaining,
  };
}

export function recordAiUsage(): AiQuotaStatus {
  sessionAiCalls += 1;
  try {
    const today = getTodayKey();
    const nextDaily = readDailyAiCount() + 1;
    window.localStorage.setItem(
      AI_DAILY_STORAGE_KEY,
      JSON.stringify({ date: today, count: nextDaily })
    );
  } catch {
    // Ignore storage access errors in private browsing
  }
  return getAiQuotaStatus();
}

export interface MemorySafetyTip {
  level: 'info' | 'warn';
  message: string;
}

/**
 * Returns a friendly browser memory tip when exporting high resolutions (1080p / 2K)
 * or large videos, especially on lower-memory or mobile devices.
 */
export function getMemorySafetyTip(
  quality: ExportQualityKey,
  videoSizeBytes?: number,
  durationSec?: number
): MemorySafetyTip | null {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number })
    : undefined;
  const deviceMemoryGb = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null;
  const isMobileUa =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const isLowerMemory = (deviceMemoryGb !== null && deviceMemoryGb <= 4) || isMobileUa;
  const isLargeFile = (videoSizeBytes ?? 0) >= 120 * 1024 * 1024; // >= 120 MB
  const isLongClip = (durationSec ?? 0) >= 90;

  if (quality === '2k' && (isLowerMemory || isLargeFile || isLongClip)) {
    return {
      level: 'warn',
      message:
        'Tip: 2K local browser export uses significant memory. If your device feels slow, switch to 720p or 1080p for faster, freeze-free exports.',
    };
  }

  if ((quality === '1080p' || quality === '2k') && isLowerMemory) {
    return {
      level: 'info',
      message:
        'Tip: On mobile or lower-memory devices, 720p exports faster and helps prevent browser memory limits on longer clips.',
    };
  }

  if (isLargeFile) {
    return {
      level: 'info',
      message:
        'Large video detected—processing stays 100% local in your browser. Choosing 720p or shorter clips keeps exports quick and smooth.',
    };
  }

  return null;
}

export async function shareCutPulseApp(): Promise<'shared' | 'copied' | 'failed'> {
  const shareUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://cutpulse.app';
  const shareText = `Check out CutPulse — fast, private video clipping, frame capture, and HD exporting right in your browser: ${shareUrl}`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'CutPulse — Private Browser Video Editor',
        text: 'Clip videos, capture crisp stills, and export locally right in your browser with CutPulse.',
        url: shareUrl,
      });
      return 'shared';
    } catch (err) {
      // If user explicitly dismissed the native share sheet, treat cleanly without error
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
      // Otherwise fall back to clipboard copy below
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareText);
      return 'copied';
    }
  } catch {
    // Fall through to legacy copy helper
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = shareText;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return 'copied';
  } catch {
    return 'failed';
  }
}
