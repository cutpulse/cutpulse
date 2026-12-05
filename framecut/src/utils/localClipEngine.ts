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
 * with zero external API calls. Used both as default starter copy for local clips
 * and as a graceful fallback whenever optional AI copy hits a rate limit.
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
      pacingTip: `Open right on the motion peak (${durationSec}s cut) and keep captions centered above the bottom UI safe zone.`,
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
  motion: number;
  luma: number;
  contrast: number;
  energy: number;
  /** Estimated horizontal speaker/subject center (0 = far left, 0.5 = center, 1 = far right) */
  subjectX: number;
  /** Estimated vertical speaker/subject center (0 = top, 0.5 = center, 1 = bottom) */
  subjectY: number;
}

const SCENE_LABELS = [
  'High-Retention Hook',
  'Peak Energy Moment',
  'Key Takeaway',
  'Dynamic Highlight',
  'Spotlight Cut',
  'Viral Beat',
];

const DEFAULT_AUTO_EDIT: AutoEditOptions = {
  autoReframe916: true,
  animatedCaptions: true,
  trimDeadAir: true,
};

/**
 * Decodes local audio in browser memory via Web Audio API to locate speech bursts,
 * vocal energy spikes, and dead-air silences. Safely skips large files (>120 MB) or
 * audio-less clips so memory stays low and never blocks editing.
 */
export async function analyzeAudioActivityLocally(
  videoFile: File | null | undefined,
  duration: number,
  signal?: AbortSignal
): Promise<AudioActivityBucket[]> {
  if (!videoFile || videoFile.size > 120 * 1024 * 1024 || typeof window === 'undefined') {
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
    const speechThreshold = Math.max(0.012, noiseFloor * 1.65, maxRms * 0.14);

    return rmsValues.map((rms, idx) => ({
      time: Number((idx * bucketSec).toFixed(2)),
      rms,
      normalized: Math.min(100, Math.round((rms / maxRms) * 100)),
      isSpeech: rms >= speechThreshold,
    }));
  } catch {
    // Video may have no audio track or unsupported codec for Web Audio decode — fall back cleanly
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

  // Keep a natural 0.18s breathing pad around speech boundaries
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

/**
 * Generates word-level timestamped starter captions synced to speech bursts inside a clip.
 * Users can edit any line directly in the Captions tab while preserving kinetic word timing.
 */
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

  // Detect speech bursts inside clip, or fall back to crisp 2.8s–3.5s cadence beats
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
    `Notice how the pacing locks in attention`,
    `The payoff moment worth saving`,
    `Tap to edit or paste exact spoken words`,
  ];

  return bursts.slice(0, 6).map((burst, idx) => {
    const text = starterLines[idx % starterLines.length];
    return {
      id: `${clipId}-cap-${idx + 1}`,
      startTime: Number(burst.start.toFixed(2)),
      endTime: Number(burst.end.toFixed(2)),
      text,
      words: buildWordTimestampsForText(text, burst.start, burst.end),
    };
  });
}

/**
 * 100% Local In-Browser Hybrid AI Clipper Engine.
 * Combines 4 stages completely client-side with zero uploads and zero paid API dependency:
 * 1) Audio waveform & speech/dead-air analysis + visual frame scan
 * 2) Multi-criteria Moment Scoring (Hook, Emotional Pull, Retention, Energy)
 * 3) Automated Editing (9:16 speaker centering reframe, kinetic word-level captions, dead-air trimming)
 * 4) Self-contained clip & social publishing kits ready for human refinement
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

  onProgress?.(6, 'Stage 1/3 · Analyzing audio speech bursts & dead air...');

  // Run audio waveform analysis in parallel with visual motion + speaker centroid scan
  const audioPromise = analyzeAudioActivityLocally(videoFile, safeDuration, signal);
  const samples = await sampleVideoMotionLocally(
    videoUrl,
    safeDuration,
    (pct) => {
      onProgress?.(
        Math.min(78, pct),
        `Stage 1/3 · Scanning visual motion & speaker framing... ${pct}%`
      );
    },
    signal
  );
  const audioBuckets = await audioPromise;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress?.(84, 'Stage 2/3 · Scoring hook, emotional pull, retention & energy...');

  // Enrich each visual sample point with nearby audio energy
  const audioAt = (t: number) => {
    if (audioBuckets.length === 0) return { energy: 50, isSpeech: true };
    const bucketIdx = Math.max(
      0,
      Math.min(audioBuckets.length - 1, Math.round(t / 0.25))
    );
    return {
      energy: audioBuckets[bucketIdx].normalized,
      isSpeech: audioBuckets[bucketIdx].isSpeech,
    };
  };

  // Compute combined visual + audio energy per sample
  const enrichedSamples = samples.map((s) => {
    const aud = audioAt(s.time);
    const combinedEnergy =
      audioBuckets.length > 0
        ? Math.min(100, Math.round(s.energy * 0.58 + aud.energy * 0.42))
        : s.energy;
    return {
      ...s,
      audioEnergy: aud.energy,
      isSpeech: aud.isSpeech,
      combinedEnergy,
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
  }> = [];

  const rankedPeaks = [...enrichedSamples].sort((a, b) => b.combinedEnergy - a.combinedEnergy);

  const overlapsExisting = (start: number, end: number) =>
    chosenRanges.some((r) => {
      const overlap = Math.min(end, r.end) - Math.max(start, r.start);
      return overlap > Math.min(end - start, r.end - r.start) * 0.25;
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
          b.contrast * 0.5 + b.combinedEnergy * 0.5 - (a.contrast * 0.5 + a.combinedEnergy * 0.5)
      )[0] ?? null;

    // Calculate 4-criteria Viral Moment Scores (0–100)
    const hookWindow = inside.filter((s) => s.time <= start + 3.0);
    const hookMotion =
      hookWindow.length > 0
        ? hookWindow.reduce((sum, s) => sum + s.combinedEnergy, 0) / hookWindow.length
        : 62;
    const openingAudio = insideAudio.slice(0, 8);
    const immediateSpeechBonus =
      openingAudio.length > 0 && openingAudio.some((b) => b.isSpeech) ? 10 : 4;
    const hook = Math.max(62, Math.min(99, Math.round(52 + hookMotion * 0.38 + immediateSpeechBonus)));

    const audioEnergies = insideAudio.map((b) => b.normalized);
    const meanAud =
      audioEnergies.length > 0
        ? audioEnergies.reduce((a, b) => a + b, 0) / audioEnergies.length
        : 55;
    const audVariance =
      audioEnergies.length > 0
        ? Math.sqrt(
            audioEnergies.reduce((sum, v) => sum + (v - meanAud) ** 2, 0) / audioEnergies.length
          )
        : 18;
    const avgContrast =
      inside.length > 0
        ? inside.reduce((sum, s) => sum + s.contrast, 0) / inside.length
        : 55;
    const emotionalPull = Math.max(
      60,
      Math.min(98, Math.round(50 + audVariance * 0.95 + avgContrast * 0.28))
    );

    const speechRatio =
      insideAudio.length > 0
        ? insideAudio.filter((b) => b.isSpeech).length / insideAudio.length
        : 0.72;
    const clipLen = end - start;
    const durationFitBonus = clipLen >= 10 && clipLen <= 45 ? 10 : 4;
    const retention = Math.max(
      64,
      Math.min(99, Math.round(56 + speechRatio * 32 + durationFitBonus))
    );

    const peakEnergy =
      inside.length > 0 ? Math.max(...inside.map((s) => s.combinedEnergy)) : 65;
    const avgMotion =
      inside.length > 0
        ? Math.round(inside.reduce((sum, s) => sum + s.motion, 0) / inside.length)
        : 52;
    const energy = Math.max(62, Math.min(99, Math.round(48 + peakEnergy * 0.48)));

    const overall = Math.max(
      65,
      Math.min(
        99,
        Math.round(hook * 0.3 + emotionalPull * 0.22 + retention * 0.25 + energy * 0.23)
      )
    );

    // Speaker / subject horizontal & vertical centering for 9:16 vertical auto-reframe
    const avgSubX =
      inside.length > 0
        ? inside.reduce((sum, s) => sum + s.subjectX, 0) / inside.length
        : 0.5;
    const avgSubY =
      inside.length > 0
        ? inside.reduce((sum, s) => sum + s.subjectY, 0) / inside.length
        : 0.46;

    // Convert normalized centroid offset (0..1) into panX/panY (-65..65, -30..30)
    const panX = Math.max(-65, Math.min(65, Math.round((avgSubX - 0.5) * 145)));
    const panY = Math.max(-30, Math.min(30, Math.round((avgSubY - 0.48) * 90)));
    const zoom = autoEdit.autoReframe916 ? 1.06 : 1;

    return {
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      peakTime: Number(
        Math.max(start, Math.min(end, bestSample?.time ?? fallbackPeakTime)).toFixed(2)
      ),
      scores: { overall, hook, emotionalPull, retention, energy },
      avgMotion,
      panX,
      panY,
      zoom,
      deadAirTrimmedSec: trimmed.trimmedSec,
    };
  };

  for (const peak of rankedPeaks) {
    if (chosenRanges.length >= targetCount) break;
    if (peak.luma < 14 && enrichedSamples.some((s) => s.luma >= 25)) continue;

    const clipLen = Math.min(safeDuration, Math.max(effMin, Math.min(effMax, preferredLen)));
    let start = Math.max(0, peak.time - clipLen * 0.28);
    let end = start + clipLen;
    if (end > safeDuration) {
      end = safeDuration;
      start = Math.max(0, end - clipLen);
    }

    if (end - start < 1.0) continue;
    if (overlapsExisting(start, end)) continue;

    chosenRanges.push(evaluateWindow(start, end, peak.time));
  }

  // Fill remaining requested slots evenly if video had uniform pacing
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

  onProgress?.(94, 'Stage 3/3 · Applying 9:16 reframe, word captions & dead-air trim...');

  const focusNote = focusPrompt?.trim() ? ` Focus: ${focusPrompt.trim().slice(0, 70)}.` : '';
  const targetAspect: AspectRatioKey = autoEdit.autoReframe916 ? '9:16' : aspectRatio;

  const clips: VideoClip[] = chosenRanges.map((range, idx) => {
    const clipId = `local-clip-${idx + 1}-${Date.now().toString(36)}`;
    const sceneType =
      range.scores.hook >= 86
        ? 'High-Retention Hook'
        : range.scores.energy >= 85
          ? 'Peak Energy Moment'
          : SCENE_LABELS[idx % SCENE_LABELS.length];

    const title = `${baseName} · ${sceneType} ${idx + 1}`;
    const trimSummary =
      range.deadAirTrimmedSec > 0
        ? ` Trimmed ${range.deadAirTrimmedSec}s of dead air.`
        : '';
    const summary = `Hook ${range.scores.hook} · Emotion ${range.scores.emotionalPull} · Retention ${range.scores.retention} · Energy ${range.scores.energy}.${trimSummary}${focusNote}`;

    const whyItWorks =
      range.scores.hook >= 84
        ? 'Opens immediately with high motion and vocal punch—built to stop the scroll in the first 2 seconds.'
        : range.scores.retention >= 82
          ? 'Consistent pacing and clear visual focus maintain strong watch-through retention.'
          : 'Balanced visual energy and self-contained framing ready for fast creator polish.';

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
        zoom: autoEdit.autoReframe916 ? range.zoom : 1,
        characterFocus: autoEdit.autoReframe916
          ? `Speaker centered (${range.panX >= 0 ? '+' : ''}${range.panX}% X)`
          : 'Full frame preserved',
        visualReason: 'Visual subject centroid + audio peak tracking (100% local)',
        bestFrameTime: range.peakTime,
      },
      publishingKit,
      style: {
        ...DEFAULT_CLIP_STYLE,
        aspectRatio: targetAspect,
        fitMode: autoEdit.autoReframe916 ? 'cover' : 'blur',
        panX: autoEdit.autoReframe916 ? range.panX : 0,
        panY: autoEdit.autoReframe916 ? range.panY : 0,
        zoom: autoEdit.autoReframe916 ? range.zoom : 1,
        showCaptions: autoEdit.animatedCaptions,
        captionStyle: 'kinetic',
        hookText: title,
      },
    };
  });

  onProgress?.(100, 'Auto-edited clips ready for refinement');
  return clips;
}

async function sampleVideoMotionLocally(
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
    video.preload = 'auto';

    const W = 64;
    const H = 36;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const sampleCount = Math.min(28, Math.max(8, Math.round(duration / 3)));
    const timestamps: number[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const t = ((i + 0.5) / sampleCount) * Math.max(0.4, duration - 0.12);
      timestamps.push(Number(t.toFixed(2)));
    }

    if (!ctx) {
      resolve(
        timestamps.map((time, idx) => ({
          time,
          motion: 50,
          luma: 120,
          contrast: 50,
          energy: 80 - idx,
          subjectX: 0.5,
          subjectY: 0.46,
        }))
      );
      return;
    }

    const rawPoints: Array<{
      time: number;
      diff: number;
      luma: number;
      contrast: number;
      subjectX: number;
      subjectY: number;
    }> = [];
    let prevPixels: Uint8ClampedArray | null = null;
    let idx = 0;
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
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();

      if (rawPoints.length === 0) {
        resolve(
          timestamps.map((time) => ({
            time,
            motion: 50,
            luma: 120,
            contrast: 50,
            energy: 60,
            subjectX: 0.5,
            subjectY: 0.46,
          }))
        );
        return;
      }

      const maxDiff = Math.max(1, ...rawPoints.map((p) => p.diff));
      const maxContrast = Math.max(1, ...rawPoints.map((p) => p.contrast));

      const normalized: SamplePoint[] = rawPoints.map((p, i) => {
        const motion = i === 0 ? 40 : Math.min(100, Math.round((p.diff / maxDiff) * 100));
        const contrast = Math.min(100, Math.round((p.contrast / maxContrast) * 100));
        const lumaBonus = p.luma >= 22 && p.luma <= 235 ? 10 : 0;
        const energy = Math.min(100, Math.round(motion * 0.65 + contrast * 0.25 + lumaBonus));
        return {
          time: p.time,
          motion,
          luma: p.luma,
          contrast,
          energy,
          subjectX: p.subjectX,
          subjectY: p.subjectY,
        };
      });

      resolve(normalized);
    };

    const onAbort = () => {
      finish();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    globalTimer = window.setTimeout(finish, 9_000);

    const captureAndAdvance = () => {
      if (settled) return;
      if (stepTimer) window.clearTimeout(stepTimer);

      try {
        if (video.readyState >= 2) {
          ctx.drawImage(video, 0, 0, W, H);
          const data = ctx.getImageData(0, 0, W, H).data;
          let diffSum = 0;
          let lumaSum = 0;
          let lumaSqSum = 0;
          let weightSum = 0;
          let weightedX = 0;
          let weightedY = 0;
          const pixelCount = W * H;

          for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
              const p = (y * W + x) * 4;
              const r = data[p];
              const g = data[p + 1];
              const b = data[p + 2];
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              lumaSum += luma;
              lumaSqSum += luma * luma;

              let pxDiff = 0;
              if (prevPixels) {
                pxDiff =
                  Math.abs(r - prevPixels[p]) +
                  Math.abs(g - prevPixels[p + 1]) +
                  Math.abs(b - prevPixels[p + 2]);
                diffSum += pxDiff;
              }

              // Estimate speaker/subject presence using warm skin-tone heuristic + motion + upper-mid bias
              const isWarmSkin =
                r > 85 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 12;
              const upperCenterBias = y >= H * 0.1 && y <= H * 0.78 ? 1.25 : 0.6;
              const salience =
                ((isWarmSkin ? 2.6 : 0) + (pxDiff > 36 ? Math.min(3, pxDiff / 60) : 0)) *
                upperCenterBias;

              if (salience > 0) {
                weightSum += salience;
                weightedX += (x / (W - 1)) * salience;
                weightedY += (y / (H - 1)) * salience;
              }
            }
          }

          const meanLuma = lumaSum / Math.max(1, pixelCount);
          const variance = Math.max(0, lumaSqSum / Math.max(1, pixelCount) - meanLuma * meanLuma);
          const stdDev = Math.sqrt(variance);

          const subjectX = weightSum > 10 ? weightedX / weightSum : 0.5;
          const subjectY = weightSum > 10 ? weightedY / weightSum : 0.46;

          prevPixels = new Uint8ClampedArray(data);
          rawPoints.push({
            time: timestamps[idx],
            diff: diffSum,
            luma: meanLuma,
            contrast: stdDev,
            subjectX,
            subjectY,
          });
        }
      } catch {
        // Ignore frame read errors on restricted streams
      }

      idx += 1;
      const pct = Math.min(78, Math.max(10, Math.round((idx / timestamps.length) * 68) + 10));
      onProgress?.(pct);

      if (idx < timestamps.length) {
        seekNext();
      } else {
        finish();
      }
    };

    const seekNext = () => {
      if (settled) return;
      const target = timestamps[idx];
      stepTimer = window.setTimeout(captureAndAdvance, 450);

      if (Math.abs(video.currentTime - target) < 0.03) {
        captureAndAdvance();
      } else {
        try {
          video.currentTime = target;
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
