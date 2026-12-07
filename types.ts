export type PlatformTarget = 'tiktok' | 'instagram' | 'youtube' | 'blog';

export type AspectRatioKey = 'original' | '9:16' | '4:5' | '1:1' | '16:9';

export type FitMode = 'cover' | 'blur' | 'matte';

export type RotationDegrees = 0 | 90 | 180 | 270;

export type CaptionStyleKey = 'kinetic' | 'subtitle-bar' | 'boxed-pop' | 'editorial' | 'outline';

export type CaptionFontFamily = 'modern' | 'impact' | 'serif' | 'mono';

export type CaptionPosition = 'top' | 'center' | 'bottom';

export type CaptionAlignment = 'left' | 'center' | 'right';

export type ColorGradeKey =
  | 'original'
  | 'cinema'
  | 'crisp'
  | 'warm-film'
  | 'cool-teal'
  | 'vivid'
  | 'vintage'
  | 'mono';

export type WatermarkPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export type ExportQualityKey = '480p' | '720p' | '1080p' | '2k';

export type ExportFormatKey = 'mp4' | 'mp3';

export type ExportFps = 30 | 60;

export const EXPORT_QUALITY_PRESETS: Record<
  ExportQualityKey,
  {
    label: string;
    shortLabel: string;
    description: string;
    scale: number;
    videoBitrate: number;
  }
> = {
  '480p': {
    label: '480p SD',
    shortLabel: '480p',
    description: 'Compact & fastest download',
    scale: 0.4445,
    videoBitrate: 4_000_000,
  },
  '720p': {
    label: '720p HD',
    shortLabel: '720p',
    description: 'Crisp HD for chats & blogs',
    scale: 0.6667,
    videoBitrate: 8_000_000,
  },
  '1080p': {
    label: '1080p Full HD',
    shortLabel: '1080p',
    description: 'Source-crisp HD for Reels, TikTok & YouTube',
    scale: 1,
    videoBitrate: 14_000_000,
  },
  '2k': {
    label: '2K Ultra HD',
    shortLabel: '2K',
    description: 'Maximum lossless-like sharpness & detail',
    scale: 1.3334,
    videoBitrate: 22_000_000,
  },
};

export interface TranscriptWord {
  word: string;
  /** Offset in seconds relative to the full source video */
  startTime: number;
  endTime: number;
}

export interface CaptionSegment {
  id: string;
  /** Offset in seconds relative to the full source video */
  startTime: number;
  endTime: number;
  text: string;
  /** Optional word-level timestamps for frame-accurate kinetic highlights */
  words?: TranscriptWord[];
}

export interface ClipScoreBreakdown {
  overall: number;
  hook: number;
  emotionalPull: number;
  retention: number;
  energy: number;
  action?: number;
  lighting?: number;
  sound?: number;
}

export interface AutoEditOptions {
  autoReframe916: boolean;
  animatedCaptions: boolean;
  trimDeadAir: boolean;
}

export interface TextOverlayItem {
  id: string;
  text: string;
  x: number; // 5..95 (%)
  y: number; // 5..95 (%)
  startTime: number;
  endTime: number;
  fontSize: number; // 16..96 px relative to 1080p
  fontFamily: CaptionFontFamily;
  color: string;
  backgroundColor: string; // hex or 'transparent'
  bold?: boolean;
  uppercase?: boolean;
}

export interface MusicTrackMeta {
  name: string;
  url: string;
  file: File;
  duration: number;
  sizeBytes: number;
}

export interface AutoCropMeta {
  panX: number; // -100 to 100
  panY: number; // -100 to 100
  zoom: number; // 1.0 to 1.6
  characterFocus?: string;
  visualReason?: string;
  soundCue?: string;
  bestFrameTime?: number;
}

export interface ClipStyleSettings {
  aspectRatio: AspectRatioKey;
  fitMode: FitMode;
  matteColor: string;
  zoom: number; // 1.0 to 2.2
  panX: number; // -100 to 100
  panY: number; // -100 to 100
  rotation: RotationDegrees;
  flipH: boolean;
  flipV: boolean;
  showCaptions: boolean;
  captionStyle: CaptionStyleKey;
  captionFontFamily: CaptionFontFamily;
  captionPosition: CaptionPosition;
  captionAlignment: CaptionAlignment;
  captionScale: number; // 0.75 to 1.35 proportional multiplier
  captionUppercase: boolean;
  captionColor: string;
  captionAccentColor: string;
  showHookBanner: boolean;
  hookText: string;
  textOverlays: TextOverlayItem[];
  colorGrade: ColorGradeKey;
  brightness: number; // 70 to 130 (%)
  contrast: number; // 70 to 140 (%)
  saturation: number; // 0 to 160 (%)
  exposure: number; // -40 to +40
  warmth: number; // -40 to +40
  sharpness: number; // 0 to 100 (%)
  vignette: number; // 0 to 100 (%)
  fadeIn: number; // 0 to 2s
  fadeOut: number; // 0 to 2s
  showProgressBar: boolean;
  progressBarColor: string;
  watermarkText: string;
  watermarkPosition: WatermarkPosition;
  watermarkOpacity: number; // 0.1 to 1.0
  playbackRate: number; // 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2
  reverse: boolean;
  volume: number; // 0 to 200 (%)
  muteAudio: boolean;
  audioFadeIn: number; // 0 to 3s
  audioFadeOut: number; // 0 to 3s
  musicVolume: number; // 0 to 150 (%)
  musicStartOffset: number; // seconds
  musicLoop: boolean;
}

export interface PlatformPublishingKit {
  tiktok: {
    hookOverlay: string;
    caption: string;
    hashtags: string[];
    pacingTip: string;
  };
  instagram: {
    coverTitle: string;
    caption: string;
    hashtags: string[];
    cta: string;
  };
  youtube: {
    title: string;
    description: string;
    tags: string[];
  };
  blog: {
    headline: string;
    pullQuote: string;
    summaryParagraph: string;
    altText: string;
  };
}

export interface VideoClip {
  id: string;
  title: string;
  startTime: number;
  endTime: number;
  summary: string;
  whyItWorks: string;
  sceneType?: string;
  interestScore?: number;
  scoreBreakdown?: ClipScoreBreakdown;
  deadAirTrimmedSec?: number;
  speakerCentered?: boolean;
  thumbnailUrl?: string;
  recommendedPlatforms: PlatformTarget[];
  captions: CaptionSegment[];
  style: ClipStyleSettings;
  autoCrop?: AutoCropMeta;
  publishingKit?: PlatformPublishingKit;
  isCustom?: boolean;
}

export interface CapturedStill {
  id: string;
  clipId: string;
  clipTitle: string;
  timestamp: number;
  aspectRatio: AspectRatioKey;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: string;
  autoCaptured?: boolean;
}

export interface VideoSourceMeta {
  name: string;
  url: string;
  file: File | null;
  duration: number;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
  isDemo?: boolean;
}

export const ASPECT_RATIO_DIMENSIONS: Record<
  AspectRatioKey,
  { width: number; height: number; label: string; platforms: string }
> = {
  original: {
    width: 1920,
    height: 1080,
    label: 'Original Full',
    platforms: 'Exact Video Ratio',
  },
  '9:16': {
    width: 1080,
    height: 1920,
    label: '9:16 Vertical',
    platforms: 'TikTok · Reels · Shorts',
  },
  '4:5': {
    width: 1080,
    height: 1350,
    label: '4:5 Portrait',
    platforms: 'Instagram Feed',
  },
  '1:1': {
    width: 1080,
    height: 1080,
    label: '1:1 Square',
    platforms: 'Social · Blog Card',
  },
  '16:9': {
    width: 1920,
    height: 1080,
    label: '16:9 Widescreen',
    platforms: 'YouTube · Blog Embed',
  },
};

export function getAspectDimensions(
  ratio: AspectRatioKey,
  sourceWidth = 1920,
  sourceHeight = 1080
): { width: number; height: number; label: string; platforms: string } {
  if (ratio === 'original') {
    const sw = Math.max(16, sourceWidth || 1920);
    const sh = Math.max(16, sourceHeight || 1080);
    const scale = 1920 / Math.max(sw, sh);
    const width = Math.max(256, Math.round((sw * scale) / 2) * 2);
    const height = Math.max(256, Math.round((sh * scale) / 2) * 2);
    return {
      width,
      height,
      label: 'Original Full',
      platforms: 'Exact Video Ratio',
    };
  }
  return ASPECT_RATIO_DIMENSIONS[ratio] ?? ASPECT_RATIO_DIMENSIONS['16:9'];
}

export const DEFAULT_CLIP_STYLE: ClipStyleSettings = {
  aspectRatio: 'original',
  fitMode: 'blur',
  matteColor: '#0B0D12',
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  showCaptions: true,
  captionStyle: 'kinetic',
  captionFontFamily: 'modern',
  captionPosition: 'bottom',
  captionAlignment: 'center',
  captionScale: 1,
  captionUppercase: false,
  captionColor: '#FFFFFF',
  captionAccentColor: '#9333EA',
  showHookBanner: false,
  hookText: '',
  textOverlays: [],
  colorGrade: 'original',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  exposure: 0,
  warmth: 0,
  sharpness: 0,
  vignette: 0,
  fadeIn: 0,
  fadeOut: 0,
  showProgressBar: true,
  progressBarColor: '#A3F01C',
  watermarkText: '',
  watermarkPosition: 'top-right',
  watermarkOpacity: 0.65,
  playbackRate: 1,
  reverse: false,
  volume: 100,
  muteAudio: false,
  audioFadeIn: 0,
  audioFadeOut: 0,
  musicVolume: 45,
  musicStartOffset: 0,
  musicLoop: true,
};
