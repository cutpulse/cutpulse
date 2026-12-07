import {
  DEFAULT_CLIP_STYLE,
  type AspectRatioKey,
  type AutoEditOptions,
  type CaptionSegment,
  type ClipScoreBreakdown,
  type PlatformPublishingKit,
  type PlatformTarget,
  type TranscriptWord,
  type VideoClip,
} from '../types';

export interface LocalPublishingKitInput {
  title: string;
  summary?: string;
  transcript?: string;
  duration?: number;
  tone?: string;
  brandContext?: string;
}

export interface AudioActivityBucket {
  time: number;
  rms: number;
  normalized: number;
  /** Sudden sound impact / transient onset (0–100): gunshots, drops, screams, claps */
  transient: number;
  isSpeech: boolean;
}

function toHashtagWord(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 22);
}

/**
 * Splits a caption text string into word-level timestamped entries evenly distributed
 * across [startTime, endTime], weighted slightly by character length for natural cadence.
 */
export function buildWordTimestampsForText(
  text: string,
  startTime: number,
  endTime: number
): TranscriptWord[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const totalDur = Math.max(0.25, endTime - startTime);
  const weights = words.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let cursor = startTime;
  return words.map((word, idx) => {
    const share = (weights[idx] / Math.max(1, totalWeight)) * totalDur;
    const wStart = Number(cursor.toFixed(2));
    const wEnd =
      idx === words.length - 1
        ? Number(endTime.toFixed(2))
        : Number(Math.min(endTime, cursor + share).toFixed(2));
    cursor = wEnd;
    return { word, startTime: wStart, endTime: Math.max(wStart + 0.05, wEnd) };
  });
}

/**
 * Generates clean, ready-to-post social & blog copy 100% locally in the browser
 * with zero external API calls.
 */
export function buildLocalPublishingKit(input: LocalPublishingKitInput): PlatformPublishingKit {
  const cleanTitle = (input.title || 'Highlight Moment').trim().slice(0, 95);
  const cleanSummary = (input.summary || '').trim();
  const cleanTranscript = (input.transcript || '').trim();
  const tone = (input.tone || 'Sharp & Editorial').trim();
  const brand = (input.brandContext || '').trim();
  const durationSec = Math.max(1, Math.round(input.duration || 15));

  const keywords = cleanTitle
    .split(/\s+/)
    .map(toHashtagWord)
    .filter((w) => w.length >= 3)
    .slice(0, 3);

  const baseTags = Array.from(
    new Set([
      ...keywords.map((w) => `#${w.toLowerCase()}`),
      '#videohighlight',
      '#shorts',
      '#creator',
    ])
  ).slice(0, 5);

  const toneHookPrefix =
    tone === 'High-Energy Viral'
      ? 'Wait for this moment:'
      : tone === 'Educational & Clear'
        ? 'Quick breakdown:'
        : tone === 'Conversational'
          ? 'Here is the part worth saving:'
          : 'Key moment:';

  const coreSnippet =
    cleanTranscript.slice(0, 150) ||
    cleanSummary.slice(0, 160) ||
    `A focused ${durationSec}-second highlight cut from "${cleanTitle}".`;

  const brandLine = brand ? ` (${brand})` : '';

  return {
    tiktok: {
      hookOverlay: cleanTitle.slice(0, 62),
      caption: `${toneHookPrefix} ${cleanTitle}${brandLine}. ${coreSnippet}`,
      hashtags: baseTags,
      pacingTip: `Open right on the action & sound peak (${durationSec}s cut) and keep captions centered above the bottom UI safe zone.`,
    },
    instagram: {
      coverTitle: cleanTitle.slice(0, 54),
      caption: `${cleanTitle}${brandLine}\n\n${coreSnippet}\n\nSave this clip to revisit later.`,
      hashtags: Array.from(new Set([...baseTags, '#reels'])).slice(0, 6),
      cta: 'Save this clip or share it with someone who needs to see this moment.',
    },
    youtube: {
      title: `${cleanTitle}${durationSec <= 60 ? ' #Shorts' : ''}`.slice(0, 95),
      description: `${cleanTitle}${brandLine}\n\n${coreSnippet}\n\nEdited and exported locally with CutPulse.`,
      tags: Array.from(
        new Set([...keywords.map((k) => k.toLowerCase()), 'highlight', 'clip', 'shorts', 'video'])
      ).slice(0, 7),
    },
    blog: {
      headline: cleanTitle,
      pullQuote: cleanTranscript.slice(0, 140) || cleanSummary.slice(0, 140) || cleanTitle,
      summaryParagraph: `${coreSnippet}${brand ? ` Produced for ${brand}.` : ''}`,
      altText: `Video highlight clip titled "${cleanTitle}" (${durationSec} seconds).`,
    },
  };
}

export interface LocalClipDetectionOptions {
  videoUrl: string;
  videoFile?: File | null;
  videoName: string;
  duration: number;
  clipCount: number;
  minClipDuration: number;
  maxClipDuration: number;
  aspectRatio: AspectRatioKey;
  platforms: PlatformTarget[];
  focusPrompt?: string;
  autoEdit?: AutoEditOptions;
  unlimited?: boolean;
  onProgress?: (percent: number, phase: string) => void;
  signal?: AbortSignal;
}

interface SamplePoint {
  time: number;
  /** True frame-pair on-screen action velocity (0–100) */
  action: number;
  /** Dynamic lighting flashes, explosions, chiaroscuro contrast & glow (0–100) */
  lighting: number;
  /** Color drama, visual warmth & subject close-up focus (0–100) */
  visualEmotion: number;
  /** Average luminance (0–255) */
  luma: number;
  /** Contrast strength (0–100) */
  contrast: number;
  /** Composite visual intensity (0–100) */
  energy: number;
  /** Estimated horizontal focal subject center (0 = far left, 0.5 = center, 1 = far right) */
  subjectX: number;
  /** Estimated vertical focal subject center (0 = top, 0.5 = center, 1 = bottom) */
  subjectY: number;
}

const DEFAULT_AUTO_EDIT: AutoEditOptions = {
  autoReframe916: true,
  animatedCaptions: true,
  trimDeadAir: true,
};

/**
 * Decodes local audio in browser memory via Web Audio API to locate sound drops,
 * explosive transients, emotional swells, speech bursts, and dead-air silences.
 */
export async function analyzeAudioActivityLocally(
  videoFile: File | null | undefined,
  duration: number,
  signal?: AbortSignal
): Promise<AudioActivityBucket[]> {
  if (!videoFile || videoFile.size > 150 * 1024 * 1024 || typeof window === 'undefined') {
    return [];
  }
  if (signal?.aborted) return [];

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return [];

  let audioCtx: AudioContext | null = null;
  try {
    const arrayBuffer = await videoFile.arrayBuffer();
    if (signal?.aborted) return [];
    audioCtx = new AudioCtx();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    if (signal?.aborted) return [];

    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const totalSec = Math.max(0.5, audioBuffer.duration || duration);
    const bucketSec = 0.25;
    const bucketCount = Math.max(4, Math.ceil(totalSec / bucketSec));
    const samplesPerBucket = Math.max(1, Math.floor(sampleRate * bucketSec));

    const rmsValues: number[] = [];
    for (let i = 0; i < bucketCount; i++) {
      const offset = i * samplesPerBucket;
      const end = Math.min(channelData.length, offset + samplesPerBucket);
      if (offset >= end) {
        rmsValues.push(0);
        continue;
      }
      // Subsample every 8th audio sample for fast, low-CPU RMS estimation
      let sumSq = 0;
      let count = 0;
      for (let s = offset; s < end; s += 8) {
        const v = channelData[s];
        sumSq += v * v;
        count += 1;
      }
      rmsValues.push(Math.sqrt(sumSq / Math.max(1, count)));
    }

    const sortedRms = [...rmsValues].sort((a, b) => a - b);
    const noiseFloor = sortedRms[Math.floor(sortedRms.length * 0.2)] ?? 0.005;
    const maxRms = Math.max(0.01, sortedRms[sortedRms.length - 1] ?? 0.01);
    const speechThreshold = Math.max(0.012, noiseFloor * 1.6, maxRms * 0.13);

    // Compute sudden audio onset/transient spikes (explosions, hits, drops, screams)
    const rawTransients = rmsValues.map((rms, idx) => {
      if (idx === 0) return 0;
      const prevAvg =
        idx >= 2 ? (rmsValues[idx - 1] + rmsValues[idx - 2]) / 2 : rmsValues[idx - 1];
      return Math.max(0, rms - prevAvg);
    });
    const maxTransient = Math.max(0.008, ...rawTransients);

    return rmsValues.map((rms, idx) => ({
      time: Number((idx * bucketSec).toFixed(2)),
      rms,
      normalized: Math.min(100, Math.round((rms / maxRms) * 100)),
      transient: Math.min(100, Math.round((rawTransients[idx] / maxTransient) * 100)),
      isSpeech: rms >= speechThreshold,
    }));
  } catch {
    return [];
  } finally {
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  }
}

/**
 * Trims leading and trailing dead air (silence) off a clip range using decoded audio buckets,
 * while guaranteeing the clip stays above `minLen` seconds.
 */
export function trimDeadAirFromRange(
  start: number,
  end: number,
  audioBuckets: AudioActivityBucket[],
  minLen = 2.0
): { start: number; end: number; trimmedSec: number } {
  if (audioBuckets.length === 0) {
    return { start, end, trimmedSec: 0 };
  }

  const inside = audioBuckets.filter((b) => b.time >= start && b.time <= end);
  if (inside.length < 4) {
    return { start, end, trimmedSec: 0 };
  }

  const firstActiveIdx = inside.findIndex((b) => b.isSpeech);
  let lastActiveIdx = -1;
  for (let i = inside.length - 1; i >= 0; i--) {
    if (inside[i].isSpeech) {
      lastActiveIdx = i;
      break;
    }
  }

  if (firstActiveIdx < 0 || lastActiveIdx <= firstActiveIdx) {
    return { start, end, trimmedSec: 0 };
  }

  const candidateStart = Math.max(start, inside[firstActiveIdx].time - 0.18);
  const candidateEnd = Math.min(end, inside[lastActiveIdx].time + 0.35);

  if (candidateEnd - candidateStart < Math.max(1.5, minLen * 0.7)) {
    return { start, end, trimmedSec: 0 };
  }

  const nextStart = Number(candidateStart.toFixed(2));
  const nextEnd = Number(candidateEnd.toFixed(2));
  const trimmedSec = Number(Math.max(0, end - start - (nextEnd - nextStart)).toFixed(1));
  return { start: nextStart, end: nextEnd, trimmedSec };
}

function buildWordTimedCaptionsForClip(params: {
  clipId: string;
  start: number;
  end: number;
  sceneType: string;
  baseName: string;
  focusPrompt?: string;
  audioBuckets: AudioActivityBucket[];
}): CaptionSegment[] {
  const { clipId, start, end, sceneType, baseName, focusPrompt, audioBuckets } = params;
  const clipDur = Math.max(1.5, end - start);

  const bursts: Array<{ start: number; end: number }> = [];
  const insideAudio = audioBuckets.filter((b) => b.time >= start && b.time <= end);

  if (insideAudio.length >= 4) {
    let burstStart: number | null = null;
    let silenceRun = 0;
    for (let i = 0; i < insideAudio.length; i++) {
      const b = insideAudio[i];
      if (b.isSpeech) {
        if (burstStart === null) burstStart = b.time;
        silenceRun = 0;
      } else if (burstStart !== null) {
        silenceRun += 1;
        if (silenceRun >= 2 || b.time - burstStart >= 3.2) {
          const bEnd = Math.min(end, b.time);
          if (bEnd - burstStart >= 0.8) {
            bursts.push({ start: burstStart, end: bEnd });
          }
          burstStart = null;
          silenceRun = 0;
        }
      }
      if (burstStart !== null && b.time - burstStart >= 3.4) {
        bursts.push({ start: burstStart, end: Math.min(end, b.time + 0.2) });
        burstStart = null;
        silenceRun = 0;
      }
    }
    if (burstStart !== null && end - burstStart >= 0.8) {
      bursts.push({ start: burstStart, end });
    }
  }

  if (bursts.length === 0) {
    const segCount = Math.max(2, Math.min(5, Math.round(clipDur / 3.2)));
    const segLen = clipDur / segCount;
    for (let i = 0; i < segCount; i++) {
      const s = Number((start + i * segLen).toFixed(2));
      const e = Number(Math.min(end, s + segLen - 0.08).toFixed(2));
      if (e - s >= 0.5) bursts.push({ start: s, end: e });
    }
  }

  const topicPhrase = focusPrompt?.trim()
    ? focusPrompt.trim().slice(0, 36)
    : baseName.slice(0, 28);

  const starterLines = [
    `Watch this ${sceneType.toLowerCase()} right here`,
    `Key highlight from ${topicPhrase}`,
    `Feel the intensity build right on cue`,
    `The payoff moment worth saving`,
    `Tap Text tab to edit or paste exact spoken words`,
  ];

  return bursts.slice(0, 6).map((burst, idx) => {
    const text = starterLines[idx % starterLines.length];
    return {
      id: `${clipId}-cap-${idx + 1}`,
      startTime: Number(burst.start.toFixed(2)),
      endTime: Number(burst.end.toFixed(2)),
      text,
      words: buildWordTimedCaptionsText(text, burst.start, burst.end),
    };
  });
}

function buildWordTimedCaptionsText(text: string, start: number, end: number): TranscriptWord[] {
  return buildWordTimestampsForText(text, start, end);
}

/**
 * Parse user's optional focus prompt to dynamically weight Action, Emotion, Lighting, and Sound.
 */
function resolveSignalWeights(focusPrompt?: string) {
  const prompt = (focusPrompt || '').toLowerCase();
  let wAction = 0.32;
  let wLighting = 0.22;
  let wEmotion = 0.22;
  let wSound = 0.24;

  if (/action|fight|combat|battle|fast|chase|sport|kill|clutch|explode|explosion|kick|punch|war/.test(prompt)) {
    wAction += 0.24;
  }
  if (/light|flash|cinematic|glow|fire|neon|dark|shadow|visual|color|colour|aesthetic|epic/.test(prompt)) {
    wLighting += 0.24;
  }
  if (/emot|cry|tear|heart|sad|happy|love|face|react|drama|speech|inspir|goosebump|story/.test(prompt)) {
    wEmotion += 0.24;
  }
  if (/sound|audio|loud|bass|drop|music|scream|roar|cheer|laugh|boom|voice|dialogue|beat/.test(prompt)) {
    wSound += 0.24;
  }

  const total = wAction + wLighting + wEmotion + wSound;
  return {
    action: wAction / total,
    lighting: wLighting / total,
    emotion: wEmotion / total,
    sound: wSound / total,
  };
}

/**
 * 100% Local In-Browser Multi-Signal Cinematic AI Clipper Engine.
 * Evaluates true frame-pair Action velocity, Dynamic Lighting flashes/contrast,
 * Emotional mood/close-ups, and Sound impact/transients — completely on-device.
 */
export async function detectLocalHighlightClips(
  opts: LocalClipDetectionOptions
): Promise<VideoClip[]> {
  const {
    videoUrl,
    videoFile,
    videoName,
    duration,
    clipCount,
    minClipDuration,
    maxClipDuration,
    aspectRatio,
    platforms,
    focusPrompt,
    autoEdit = DEFAULT_AUTO_EDIT,
    onProgress,
    unlimited = false,
    signal,
  } = opts;

  const safeDuration = Number.isFinite(duration) && duration > 0.5 ? duration : 10;
  const targetCount = Math.max(1, Math.min(unlimited ? 100 : 20, Math.round(clipCount || 4)));
  const effMin = Math.max(1.5, Math.min(minClipDuration, Math.max(1.5, safeDuration * 0.85)));
  const effMax = Math.max(effMin + 0.5, Math.min(maxClipDuration, safeDuration));
  const preferredLen = Math.min(safeDuration, (effMin + effMax) / 2);

  const baseName =
    videoName
      .replace(/\.[^/.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 38) || 'Studio Clip';

  const safePlatforms: PlatformTarget[] =
    platforms.length > 0 ? platforms : ['tiktok', 'instagram', 'youtube', 'blog'];

  const weights = resolveSignalWeights(focusPrompt);

  onProgress?.(6, 'Stage 1/3 · Scanning action bursts, lighting flashes & sound impact...');

  const audioPromise = analyzeAudioActivityLocally(videoFile, safeDuration, signal);
  const samples = await sampleVideoActionLightingEmotionLocally(
    videoUrl,
    safeDuration,
    (pct) => {
      onProgress?.(
        Math.min(78, pct),
        `Stage 1/3 · Detecting action, lighting, emotion & framing... ${pct}%`
      );
    },
    signal
  );
  const audioBuckets = await audioPromise;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress?.(84, 'Stage 2/3 · Ranking peak action, lighting drama, emotion & sound...');

  const audioWindowAt = (t: number) => {
    if (audioBuckets.length === 0) {
      return { energy: -1, transient: -1, variance: -1, isSpeech: true };
    }
    const centerIdx = Math.max(0, Math.min(audioBuckets.length - 1, Math.round(t / 0.25)));
    const startIdx = Math.max(0, centerIdx - 6);
    const endIdx = Math.min(audioBuckets.length - 1, centerIdx + 6);
    let maxNorm = 0;
    let maxTrans = 0;
    let sum = 0;
    let count = 0;
    let speechHits = 0;
    for (let i = startIdx; i <= endIdx; i += 1) {
      const b = audioBuckets[i];
      if (b.normalized > maxNorm) maxNorm = b.normalized;
      if (b.transient > maxTrans) maxTrans = b.transient;
      sum += b.normalized;
      count += 1;
      if (b.isSpeech) speechHits += 1;
    }
    const mean = sum / Math.max(1, count);
    let varSum = 0;
    for (let i = startIdx; i <= endIdx; i += 1) {
      varSum += (audioBuckets[i].normalized - mean) ** 2;
    }
    const variance = Math.sqrt(varSum / Math.max(1, count));
    return {
      energy: Math.round(maxNorm * 0.65 + mean * 0.35),
      transient: maxTrans,
      variance,
      isSpeech: speechHits > 0,
    };
  };

  // Fuse visual Action, Dynamic Lighting, Visual Emotion, and real Audio Sound Impact
  const enrichedSamples = samples.map((s) => {
    const aud = audioWindowAt(s.time);
    const hasAudio = aud.energy >= 0;
    const soundScore = hasAudio
      ? Math.min(100, Math.round(aud.energy * 0.58 + aud.transient * 0.42))
      : Math.min(100, Math.round(s.action * 0.65 + s.lighting * 0.35));

    const emotionScore = hasAudio
      ? Math.min(
          100,
          Math.round(s.visualEmotion * 0.55 + Math.min(100, aud.variance * 2.6) * 0.45)
        )
      : s.visualEmotion;

    const compositeScore = Math.min(
      100,
      Math.round(
        s.action * weights.action +
          s.lighting * weights.lighting +
          emotionScore * weights.emotion +
          soundScore * weights.sound
      )
    );

    return {
      ...s,
      audioEnergy: hasAudio ? aud.energy : soundScore,
      soundScore,
      emotionScore,
      isSpeech: aud.isSpeech,
      combinedEnergy: compositeScore,
    };
  });

  const chosenRanges: Array<{
    start: number;
    end: number;
    peakTime: number;
    scores: ClipScoreBreakdown;
    avgMotion: number;
    panX: number;
    panY: number;
    zoom: number;
    deadAirTrimmedSec: number;
    hasRealAudio: boolean;
  }> = [];

  const rankedPeaks = [...enrichedSamples].sort((a, b) => b.combinedEnergy - a.combinedEnergy);

  const overlapsExisting = (start: number, end: number) =>
    chosenRanges.some((r) => {
      const overlap = Math.min(end, r.end) - Math.max(start, r.start);
      return overlap > Math.min(end - start, r.end - r.start) * 0.22;
    });

  const evaluateWindow = (rawStart: number, rawEnd: number, fallbackPeakTime: number) => {
    const trimmed = autoEdit.trimDeadAir
      ? trimDeadAirFromRange(rawStart, rawEnd, audioBuckets, effMin)
      : { start: rawStart, end: rawEnd, trimmedSec: 0 };

    const start = trimmed.start;
    const end = trimmed.end;
    const inside = enrichedSamples.filter((s) => s.time >= start && s.time <= end);
    const insideAudio = audioBuckets.filter((b) => b.time >= start && b.time <= end);

    const bestSample =
      [...inside].sort(
        (a, b) =>
          b.combinedEnergy * 0.6 +
          b.lighting * 0.2 +
          b.contrast * 0.2 -
          (a.combinedEnergy * 0.6 + a.lighting * 0.2 + a.contrast * 0.2)
      )[0] ?? null;

    const peakAction =
      inside.length > 0 ? Math.max(...inside.map((s) => s.action)) : 65;
    const peakLighting =
      inside.length > 0 ? Math.max(...inside.map((s) => s.lighting)) : 62;
    const peakSound =
      inside.length > 0 ? Math.max(...inside.map((s) => s.soundScore)) : 64;
    const peakEmotion =
      inside.length > 0 ? Math.max(...inside.map((s) => s.emotionScore)) : 64;

    // 4+3 Detailed Moment Scores (0–100)
    const action = Math.max(52, Math.min(99, Math.round(32 + peakAction * 0.68)));
    const lighting = Math.max(50, Math.min(99, Math.round(30 + peakLighting * 0.7)));
    const sound = Math.max(52, Math.min(99, Math.round(32 + peakSound * 0.68)));

    const openingWindow = inside.filter((s) => s.time <= start + Math.max(3.5, (end - start) * 0.35));
    const openingIntensity =
      openingWindow.length > 0
        ? Math.max(...openingWindow.map((s) => s.combinedEnergy))
        : bestSample?.combinedEnergy ?? 64;
    const openingSpeechBonus =
      insideAudio.slice(0, 8).some((b) => b.isSpeech || b.transient > 45) ? 9 : 4;
    const hook = Math.max(
      58,
      Math.min(99, Math.round(44 + openingIntensity * 0.46 + openingSpeechBonus))
    );

    const emotionalPull = Math.max(54, Math.min(99, Math.round(34 + peakEmotion * 0.66)));

    const speechRatio =
      insideAudio.length > 0
        ? insideAudio.filter((b) => b.isSpeech).length / insideAudio.length
        : Math.min(1, 0.55 + (peakAction + peakLighting) / 400);
    const clipLen = end - start;
    const durationFitBonus = clipLen >= 10 && clipLen <= 45 ? 10 : 4;
    const retention = Math.max(
      60,
      Math.min(99, Math.round(52 + speechRatio * 34 + durationFitBonus))
    );

    const avgMotion =
      inside.length > 0
        ? Math.round(inside.reduce((sum, s) => sum + s.action, 0) / inside.length)
        : 54;
    const energy = Math.max(
      56,
      Math.min(99, Math.round(action * 0.45 + sound * 0.35 + lighting * 0.2))
    );

    const overall = Math.max(
      60,
      Math.min(
        99,
        Math.round(
          action * weights.action +
            lighting * weights.lighting +
            emotionalPull * weights.emotion +
            sound * weights.sound * 0.65 +
            hook * 0.12
        )
      )
    );

    // Gentle, rock-steady subject centering so 9:16 NEVER zooms into a blurry corner wall
    const rawSubX = bestSample?.subjectX ?? 0.5;
    const rawSubY = bestSample?.subjectY ?? 0.48;
    // Blend 55% toward center for clean cinematic composition
    const safeSubX = rawSubX * 0.45 + 0.5 * 0.55;
    const safeSubY = rawSubY * 0.4 + 0.48 * 0.6;
    const panX = Math.max(-28, Math.min(28, Math.round((safeSubX - 0.5) * 110)));
    const panY = Math.max(-12, Math.min(12, Math.round((safeSubY - 0.48) * 65)));
    const zoom = 1.0;

    return {
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      peakTime: Number(
        Math.max(start, Math.min(end, bestSample?.time ?? fallbackPeakTime)).toFixed(2)
      ),
      scores: {
        overall,
        hook,
        emotionalPull,
        retention,
        energy,
        action,
        lighting,
        sound,
      },
      avgMotion,
      panX,
      panY,
      zoom,
      deadAirTrimmedSec: trimmed.trimmedSec,
      hasRealAudio: audioBuckets.length > 0,
    };
  };

  // Pick non-overlapping peak windows centered slightly after the lead-in so clips open right before the climax
  for (const peak of rankedPeaks) {
    if (chosenRanges.length >= targetCount) break;
    if (peak.luma < 12 && enrichedSamples.some((s) => s.luma >= 24)) continue;

    const clipLen = Math.min(safeDuration, Math.max(effMin, Math.min(effMax, preferredLen)));
    let start = Math.max(0, peak.time - clipLen * 0.32);
    let end = start + clipLen;
    if (end > safeDuration) {
      end = safeDuration;
      start = Math.max(0, end - clipLen);
    }

    if (end - start < 1.0) continue;
    if (overlapsExisting(start, end)) continue;

    chosenRanges.push(evaluateWindow(start, end, peak.time));
  }

  // Fill remaining slots evenly if video had uniform pacing
  if (chosenRanges.length < targetCount) {
    const needed = targetCount - chosenRanges.length;
    const maxNonOverlapping = Math.max(1, Math.floor(safeDuration / Math.max(1.5, effMin)));
    const totalTarget = Math.min(targetCount, Math.max(chosenRanges.length + 1, maxNonOverlapping));

    for (let i = 0; i < needed && chosenRanges.length < totalTarget; i++) {
      const slotLen = Math.min(
        safeDuration,
        Math.max(effMin, Math.min(effMax, safeDuration / totalTarget))
      );
      const anchor = ((i + 0.5) / needed) * safeDuration;
      let start = Math.max(0, anchor - slotLen / 2);
      let end = Math.min(safeDuration, start + slotLen);
      if (end - start < 1.0) {
        start = Math.max(0, safeDuration - Math.min(safeDuration, effMin));
        end = safeDuration;
      }
      if (overlapsExisting(start, end) && chosenRanges.length > 0) continue;

      chosenRanges.push(evaluateWindow(start, end, (start + end) / 2));
    }
  }

  if (chosenRanges.length === 0) {
    const end = Number(Math.min(safeDuration, effMax).toFixed(2));
    chosenRanges.push(evaluateWindow(0, Math.max(1, end), end / 2));
  }

  chosenRanges.sort((a, b) => b.scores.overall - a.scores.overall || a.start - b.start);

  onProgress?.(94, 'Stage 3/3 · Applying smart framing, captions & AI insights...');

  const focusNote = focusPrompt?.trim() ? ` Focus: ${focusPrompt.trim().slice(0, 70)}.` : '';
  const targetAspect: AspectRatioKey = autoEdit.autoReframe916 ? '9:16' : aspectRatio;

  const clips: VideoClip[] = chosenRanges.map((range, idx) => {
    const clipId = `local-clip-${idx + 1}-${Date.now().toString(36)}`;
    const act = range.scores.action ?? range.scores.energy;
    const lit = range.scores.lighting ?? 70;
    const emo = range.scores.emotionalPull;
    const snd = range.scores.sound ?? range.scores.energy;

    // Classify the clip accurately by its genuine winning cinematic signal
    const rankedSignals = [
      { key: 'action', val: act, label: 'Explosive Action Peak' },
      { key: 'lighting', val: lit, label: 'Dramatic Lighting Reveal' },
      { key: 'emotion', val: emo, label: 'Emotional Climax' },
      { key: 'sound', val: snd, label: 'Peak Sound Impact' },
    ].sort((a, b) => b.val - a.val);

    const topSignal = rankedSignals[0];
    const secondSignal = rankedSignals[1];
    const sceneType =
      act >= 86 && lit >= 82
        ? 'Cinematic Action Climax'
        : topSignal.val >= 78
          ? topSignal.label
          : range.scores.hook >= 84
            ? 'High-Retention Hook'
            : 'Dynamic Highlight';

    const title = `${baseName} · ${sceneType} ${idx + 1}`;
    const trimSummary =
      range.deadAirTrimmedSec > 0 ? ` Trimmed ${range.deadAirTrimmedSec}s of dead air.` : '';
    const summary = `Action ${act} · Emotion ${emo} · Lighting ${lit} · Sound ${snd}.${trimSummary}${focusNote}`;

    const whyItWorks =
      topSignal.key === 'action'
        ? `High-velocity motion surge (${act}/100) paired with ${secondSignal.key === 'lighting' ? `dramatic lighting contrast (${lit}/100)` : `strong sound energy (${snd}/100)`} grabs instant viewer attention.`
        : topSignal.key === 'lighting'
          ? `Striking lighting shift & cinematic highlight contrast (${lit}/100) with ${act}/100 action creates an eye-catching visual reveal.`
          : topSignal.key === 'emotion'
            ? `Strong emotional intensity (${emo}/100) driven by rich scene tone and expressive pacing keeps viewers locked in.`
            : `Standout audio impact & sound drop (${snd}/100) synced with ${act}/100 visual movement delivers a viral beat.`;

    const captions = autoEdit.animatedCaptions
      ? buildWordTimedCaptionsForClip({
          clipId,
          start: range.start,
          end: range.end,
          sceneType,
          baseName,
          focusPrompt,
          audioBuckets,
        })
      : [];

    const publishingKit = buildLocalPublishingKit({
      title,
      summary,
      transcript: captions.map((c) => c.text).join(' '),
      duration: range.end - range.start,
    });

    return {
      id: clipId,
      title,
      startTime: range.start,
      endTime: range.end,
      summary,
      whyItWorks,
      sceneType,
      interestScore: range.scores.overall,
      scoreBreakdown: range.scores,
      deadAirTrimmedSec: range.deadAirTrimmedSec,
      speakerCentered: autoEdit.autoReframe916,
      recommendedPlatforms: safePlatforms,
      captions,
      autoCrop: {
        panX: autoEdit.autoReframe916 ? range.panX : 0,
        panY: autoEdit.autoReframe916 ? range.panY : 0,
        zoom: 1,
        characterFocus: autoEdit.autoReframe916
          ? `Centered action focus (${range.panX >= 0 ? '+' : ''}${range.panX}% X)`
          : 'Full frame preserved',
        visualReason: `Action ${act} · Lighting ${lit} · Emotion ${emo} · Sound ${snd}`,
        soundCue: range.hasRealAudio
          ? `Audio peak & transient score ${snd}/100`
          : `Visual rhythm & impact energy ${snd}/100`,
        bestFrameTime: range.peakTime,
      },
      publishingKit,
      style: {
        ...DEFAULT_CLIP_STYLE,
        aspectRatio: targetAspect,
        // Use clean centered blur-backdrop framing on 9:16 by default so widescreen action videos stay crisp & never get over-cropped into a blurry corner
        fitMode: 'blur',
        panX: autoEdit.autoReframe916 ? range.panX : 0,
        panY: autoEdit.autoReframe916 ? range.panY : 0,
        zoom: 1,
        showCaptions: autoEdit.animatedCaptions,
        captionStyle: 'kinetic',
        hookText: title,
      },
    };
  });

  onProgress?.(100, 'AI action, lighting, emotion & sound clips ready');
  return clips;
}

/**
 * Samples micro-pairs (t and t + 0.42s) across the video to measure REAL on-screen action velocity,
 * dynamic lighting flashes/chiaroscuro contrast, emotional color/close-up presence, and focal subject center.
 * Mounts the hidden video element in DOM so Android Chrome/Brave never freezes frames during seeks.
 */
async function sampleVideoActionLightingEmotionLocally(
  videoUrl: string,
  duration: number,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<SamplePoint[]> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', 'true');
    video.preload = 'auto';
    // Visually invisible 2x2px DOM mount keeps Android hardware video decoder active
    video.style.position = 'fixed';
    video.style.left = '0';
    video.style.top = '0';
    video.style.width = '2px';
    video.style.height = '2px';
    video.style.opacity = '0.001';
    video.style.pointerEvents = 'none';
    video.style.zIndex = '-1';
    document.body.appendChild(video);

    const W = 64;
    const H = 36;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // Up to 26 micro-pair anchors (52 frames total): fast ~5-8s scan even on 60-minute videos
    const anchorCount = Math.min(26, Math.max(8, Math.round(duration / 4)));
    const pairOffset = Math.min(0.42, Math.max(0.15, duration * 0.04));
    const probeQueue: Array<{ anchorIdx: number; phase: 'A' | 'B'; time: number }> = [];
    for (let i = 0; i < anchorCount; i++) {
      const tA = Number(
        (((i + 0.5) / anchorCount) * Math.max(0.5, duration - pairOffset - 0.15)).toFixed(2)
      );
      const tB = Number(Math.min(duration - 0.08, tA + pairOffset).toFixed(2));
      probeQueue.push({ anchorIdx: i, phase: 'A', time: tA });
      probeQueue.push({ anchorIdx: i, phase: 'B', time: tB });
    }

    const detachVideo = () => {
      try {
        if (video.parentNode) video.parentNode.removeChild(video);
      } catch {
        // ignore
      }
    };

    if (!ctx) {
      detachVideo();
      resolve(
        Array.from({ length: anchorCount }, (_, idx) => ({
          time: probeQueue[idx * 2]?.time ?? idx,
          action: 55,
          lighting: 55,
          visualEmotion: 55,
          luma: 115,
          contrast: 55,
          energy: 65,
          subjectX: 0.5,
          subjectY: 0.48,
        }))
      );
      return;
    }

    interface FrameMetrics {
      time: number;
      pixels: Uint8ClampedArray;
      meanLuma: number;
      stdDev: number;
      highlightRatio: number;
      shadowRatio: number;
      avgSaturation: number;
      warmCloseUpRatio: number;
      edgeCenterX: number;
      edgeCenterY: number;
    }

    const analyzeCurrentFrame = (t: number): FrameMetrics => {
      ctx.drawImage(video, 0, 0, W, H);
      const data = ctx.getImageData(0, 0, W, H).data;
      const pixels = new Uint8ClampedArray(data);
      const pixelCount = W * H;

      let lumaSum = 0;
      let lumaSqSum = 0;
      let highlightCount = 0;
      let shadowCount = 0;
      let satSum = 0;
      let warmCenterCount = 0;
      let edgeWeightSum = 0;
      let edgeXSum = 0;
      let edgeYSum = 0;

      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const p = (y * W + x) * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          lumaSum += luma;
          lumaSqSum += luma * luma;

          if (luma > 202) highlightCount += 1;
          else if (luma < 42) shadowCount += 1;

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const sat = maxC > 10 ? (maxC - minC) / maxC : 0;
          satSum += sat;

          // Center-weighted warm human skin / focal face indicator for emotional close-ups
          const inCenterZone = x >= W * 0.2 && x <= W * 0.8 && y >= H * 0.12 && y <= H * 0.78;
          if (
            inCenterZone &&
            r > 95 &&
            g > 45 &&
            b > 25 &&
            r > g + 12 &&
            g > b + 5 &&
            sat > 0.18 &&
            sat < 0.72
          ) {
            warmCenterCount += 1;
          }

          // Local spatial edge gradient for crisp focal subject tracking (ignores flat walls)
          if (x > 0 && y > 0) {
            const pLeft = p - 4;
            const pUp = p - W * 4;
            const grad =
              Math.abs(r - data[pLeft]) +
              Math.abs(g - data[pLeft + 1]) +
              Math.abs(r - data[pUp]) +
              Math.abs(g - data[pUp + 1]);
            if (grad > 44) {
              const centerBias = inCenterZone ? 1.5 : 0.7;
              const w = Math.min(4, grad / 45) * centerBias;
              edgeWeightSum += w;
              edgeXSum += (x / (W - 1)) * w;
              edgeYSum += (y / (H - 1)) * w;
            }
          }
        }
      }

      const meanLuma = lumaSum / Math.max(1, pixelCount);
      const variance = Math.max(0, lumaSqSum / Math.max(1, pixelCount) - meanLuma * meanLuma);
      const stdDev = Math.sqrt(variance);

      return {
        time: t,
        pixels,
        meanLuma,
        stdDev,
        highlightRatio: highlightCount / pixelCount,
        shadowRatio: shadowCount / pixelCount,
        avgSaturation: satSum / pixelCount,
        warmCloseUpRatio: warmCenterCount / (pixelCount * 0.4),
        edgeCenterX: edgeWeightSum > 8 ? edgeXSum / edgeWeightSum : 0.5,
        edgeCenterY: edgeWeightSum > 8 ? edgeYSum / edgeWeightSum : 0.48,
      };
    };

    const frameAByAnchor = new Map<number, FrameMetrics>();
    const rawAnchors: Array<{
      time: number;
      motionRaw: number;
      lightingRaw: number;
      emotionRaw: number;
      luma: number;
      contrastRaw: number;
      subjectX: number;
      subjectY: number;
    }> = [];

    let queueIdx = 0;
    let settled = false;
    let stepTimer: number | null = null;
    let globalTimer: number | null = null;

    const cleanup = () => {
      if (stepTimer) window.clearTimeout(stepTimer);
      if (globalTimer) window.clearTimeout(globalTimer);
      signal?.removeEventListener('abort', onAbort);
      video.pause();
      video.removeAttribute('src');
      video.load();
      detachVideo();
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();

      if (rawAnchors.length === 0) {
        resolve(
          Array.from({ length: anchorCount }, (_, i) => ({
            time: probeQueue[i * 2]?.time ?? i,
            action: 55,
            lighting: 55,
            visualEmotion: 55,
            luma: 115,
            contrast: 55,
            energy: 60,
            subjectX: 0.5,
            subjectY: 0.48,
          }))
        );
        return;
      }

      const maxMotion = Math.max(1, ...rawAnchors.map((a) => a.motionRaw));
      const maxLighting = Math.max(1, ...rawAnchors.map((a) => a.lightingRaw));
      const maxEmotion = Math.max(0.01, ...rawAnchors.map((a) => a.emotionRaw));
      const maxContrast = Math.max(1, ...rawAnchors.map((a) => a.contrastRaw));

      const normalized: SamplePoint[] = rawAnchors.map((a) => {
        const action = Math.min(100, Math.round((a.motionRaw / maxMotion) * 100));
        const lighting = Math.min(100, Math.round((a.lightingRaw / maxLighting) * 100));
        const visualEmotion = Math.min(100, Math.round((a.emotionRaw / maxEmotion) * 100));
        const contrast = Math.min(100, Math.round((a.contrastRaw / maxContrast) * 100));
        const lumaBonus = a.luma >= 20 && a.luma <= 238 ? 8 : 0;
        const energy = Math.min(
          100,
          Math.round(action * 0.42 + lighting * 0.28 + visualEmotion * 0.22 + lumaBonus)
        );
        return {
          time: a.time,
          action,
          lighting,
          visualEmotion,
          luma: a.luma,
          contrast,
          energy,
          subjectX: a.subjectX,
          subjectY: a.subjectY,
        };
      });

      resolve(normalized);
    };

    const onAbort = () => finish();
    signal?.addEventListener('abort', onAbort, { once: true });

    // Generous 16s cap for long 60-minute videos on mobile hardware
    globalTimer = window.setTimeout(finish, 16_000);

    const captureAndAdvance = () => {
      if (settled) return;
      if (stepTimer) window.clearTimeout(stepTimer);

      const job = probeQueue[queueIdx];
      try {
        if (job && video.readyState >= 2) {
          const metrics = analyzeCurrentFrame(job.time);
          if (job.phase === 'A') {
            frameAByAnchor.set(job.anchorIdx, metrics);
          } else {
            const frameA = frameAByAnchor.get(job.anchorIdx);
            if (frameA) {
              // Compute TRUE short-interval motion velocity & sudden lighting flash delta between t and t+0.42s
              let diffSum = 0;
              let activeMotionPixels = 0;
              let motionXSum = 0;
              let motionYSum = 0;
              let motionWeight = 0;
              const pA = frameA.pixels;
              const pB = metrics.pixels;
              const pixelCount = W * H;

              for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                  const p = (y * W + x) * 4;
                  const pxDiff =
                    Math.abs(pB[p] - pA[p]) +
                    Math.abs(pB[p + 1] - pA[p + 1]) +
                    Math.abs(pB[p + 2] - pA[p + 2]);
                  diffSum += pxDiff;
                  if (pxDiff > 48) {
                    activeMotionPixels += 1;
                    const w = Math.min(4, pxDiff / 60);
                    motionWeight += w;
                    motionXSum += (x / (W - 1)) * w;
                    motionYSum += (y / (H - 1)) * w;
                  }
                }
              }

              const motionSpreadBonus = (activeMotionPixels / pixelCount) * 45_000;
              const motionRaw = diffSum + motionSpreadBonus;

              // Dynamic lighting: sudden brightness flash delta + dramatic highlight/shadow contrast (chiaroscuro)
              const lumaFlashDelta = Math.abs(metrics.meanLuma - frameA.meanLuma);
              const dramaticContrast = (frameA.stdDev + metrics.stdDev) / 2;
              const chiaroscuro =
                Math.min(frameA.highlightRatio, frameA.shadowRatio) * 180 +
                Math.min(metrics.highlightRatio, metrics.shadowRatio) * 180;
              const lightingRaw = lumaFlashDelta * 2.4 + dramaticContrast * 1.15 + chiaroscuro;

              // Visual emotion: rich color saturation + warm human close-up focus + dramatic framing contrast
              const satAvg = (frameA.avgSaturation + metrics.avgSaturation) / 2;
              const warmFocus = Math.max(frameA.warmCloseUpRatio, metrics.warmCloseUpRatio);
              const emotionRaw = satAvg * 55 + warmFocus * 65 + dramaticContrast * 0.45;

              const motionX = motionWeight > 12 ? motionXSum / motionWeight : frameA.edgeCenterX;
              const motionY = motionWeight > 12 ? motionYSum / motionWeight : frameA.edgeCenterY;
              const subjectX = motionX * 0.55 + frameA.edgeCenterX * 0.45;
              const subjectY = motionY * 0.55 + frameA.edgeCenterY * 0.45;

              rawAnchors.push({
                time: frameA.time,
                motionRaw,
                lightingRaw,
                emotionRaw,
                luma: (frameA.meanLuma + metrics.meanLuma) / 2,
                contrastRaw: dramaticContrast,
                subjectX,
                subjectY,
              });
            }
          }
        }
      } catch {
        // Ignore restricted frame errors
      }

      queueIdx += 1;
      const pct = Math.min(78, Math.max(10, Math.round((queueIdx / probeQueue.length) * 68) + 10));
      onProgress?.(pct);

      if (queueIdx < probeQueue.length) {
        seekNext();
      } else {
        finish();
      }
    };

    const seekNext = () => {
      if (settled) return;
      const job = probeQueue[queueIdx];
      if (!job) {
        finish();
        return;
      }
      stepTimer = window.setTimeout(captureAndAdvance, 700);
      if (Math.abs(video.currentTime - job.time) < 0.03) {
        captureAndAdvance();
      } else {
        try {
          video.currentTime = job.time;
        } catch {
          captureAndAdvance();
        }
      }
    };

    video.onseeked = captureAndAdvance;
    video.onloadeddata = seekNext;
    video.onerror = finish;
    video.load();
  });
}
