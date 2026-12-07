import React from 'react';
import {
  Check,
  Download,
  Film,
  Music,
  Loader2,
  X,
  AlertCircle,
  RefreshCw,
  Share2,
  ExternalLink,
  Layers,
} from 'lucide-react';
import {
  EXPORT_QUALITY_PRESETS,
  type ExportFormatKey,
  type ExportFps,
  type ExportQualityKey,
} from '../types';
import type { ExportStage } from '../utils/videoEngine';

export interface BatchExportClipItem {
  clipId: string;
  clipTitle: string;
  status: 'queued' | 'rendering' | 'ready' | 'error';
  progress: number;
  downloadUrl?: string;
  fileName?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  errorMessage?: string;
}

export interface ActiveExportJob {
  clipId: string;
  clipTitle: string;
  aspectRatio: string;
  quality: ExportQualityKey;
  fps: ExportFps;
  format: ExportFormatKey;
  stage: ExportStage | 'error';
  progress: number;
  errorMessage?: string;
  downloadUrl?: string;
  streamUrl?: string;
  fileName?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  socialCopy?: {
    tiktokText: string;
    youtubeText: string;
    instagramText: string;
  };
  /** Optional multi-clip batch queue state when exporting multiple clips at once */
  batchItems?: BatchExportClipItem[];
  batchCurrentIndex?: number;
}

interface ExportManagerModalProps {
  job: ActiveExportJob | null;
  onCancel: () => void;
  onClose: () => void;
  onRetry: (qualityOverride?: ExportQualityKey) => void;
  onShareApp: () => void;
  onCopyCaptionToast?: (msg: string) => void;
  onDownloadAllBatch?: () => void;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ExportManagerModal: React.FC<ExportManagerModalProps> = ({
  job,
  onCancel,
  onClose,
  onRetry,
  onShareApp,
  onCopyCaptionToast,
  onDownloadAllBatch,
}) => {
  if (!job) return null;

  const preset = EXPORT_QUALITY_PRESETS[job.quality];
  const isAudio = job.format === 'mp3';
  const isBatch = Array.isArray(job.batchItems) && job.batchItems.length > 1;
  const isBusy = job.stage === 'rendering' || job.stage === 'encoding';
  const isReady = job.stage === 'ready';
  const isError = job.stage === 'error';

  const outExt = job.fileName?.split('.').pop()?.toUpperCase() || (isAudio ? 'WAV' : 'MP4');
  const readyBatchItems = (job.batchItems ?? []).filter(
    (item) => item.status === 'ready' && item.downloadUrl
  );

  const steps: Array<{ id: ExportStage; label: string; detail: string }> = [
    {
      id: 'rendering',
      label: isAudio ? 'Mixing audio & music locally' : 'Rendering frames, grade & audio locally',
      detail: isAudio
        ? '100% in-browser Web Audio · 48kHz Stereo'
        : `${preset.label} · ${job.fps} FPS · ${job.aspectRatio === 'original' ? 'Original Ratio' : job.aspectRatio} · On-device`,
    },
    {
      id: 'encoding',
      label: isAudio ? 'Encoding local WAV audio file' : 'Finalizing local video container',
      detail: isAudio
        ? 'Applying fades, volume & background music mix locally'
        : 'Packaged directly in your browser — zero server uploads',
    },
    {
      id: 'ready',
      label: `${outExt} ready to play & save`,
      detail: job.sizeBytes
        ? `${job.fileName} · ${formatFileSize(job.sizeBytes)}`
        : 'Ready to save directly to your device',
    },
  ];

  const stageOrder: Record<ExportStage, number> = {
    rendering: 0,
    encoding: 1,
    ready: 2,
  };
  const currentIdx = job.stage === 'error' ? -1 : stageOrder[job.stage];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export and download progress"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-white/15 bg-[#121620] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {isBatch ? (
              <Layers className="h-4 w-4 shrink-0 text-[#A3F01C]" />
            ) : isAudio ? (
              <Music className="h-4 w-4 shrink-0 text-[#A3F01C]" />
            ) : (
              <Film className="h-4 w-4 shrink-0 text-[#A3F01C]" />
            )}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-white">
                {isBatch
                  ? `Batch Download (${job.batchItems!.length} Clips)`
                  : job.clipTitle}
              </h2>
              <p className="font-mono text-xs text-[#94A3B8] tabular-nums">
                {isAudio
                  ? 'Local Audio Track · WAV 48kHz'
                  : `${preset.label} · ${job.fps} FPS · Local Browser Export`}
              </p>
            </div>
          </div>

          {!isBusy && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export manager"
              className="rounded-md p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="max-h-[75vh] overflow-y-auto p-5 space-y-5">
          {/* Live Percentage Progress Bar */}
          {!isError && (
            <div>
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="truncate font-medium text-[#E2E8F0]">
                  {isBatch
                    ? isBusy
                      ? `Exporting Clip ${Math.min(job.batchItems!.length, (job.batchCurrentIndex ?? 0) + 1)} of ${job.batchItems!.length} (${preset.shortLabel} · ${job.fps}fps)...`
                      : `${readyBatchItems.length} of ${job.batchItems!.length} clips ready to save`
                    : job.stage === 'rendering'
                      ? isAudio
                        ? 'Step 1 of 2 · Mixing audio locally...'
                        : `Step 1 of 2 · Rendering ${preset.shortLabel} · ${job.fps} FPS locally...`
                      : job.stage === 'encoding'
                        ? isAudio
                          ? 'Step 2 of 2 · Encoding local WAV audio...'
                          : `Step 2 of 2 · Packaging ${preset.shortLabel} file...`
                        : `${outExt} Ready · Tap Download below to save`}
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#A3F01C] shrink-0">
                  {job.progress}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  style={{ width: `${Math.max(4, job.progress)}%` }}
                  className="h-full bg-[#A3F01C] transition-all duration-150"
                />
              </div>
            </div>
          )}

          {/* Multi-Clip Batch Queue Checklist */}
          {isBatch && !isError && (
            <div className="space-y-2 rounded-lg border border-white/[0.08] bg-[#0D1017] p-3">
              {job.batchItems!.map((item, idx) => (
                <div
                  key={item.clipId}
                  className="flex items-center justify-between gap-2.5 rounded-md border border-white/[0.05] bg-[#121620] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-4 w-4 shrink-0 items-center justify-center">
                      {item.status === 'ready' ? (
                        <Check className="h-3.5 w-3.5 text-[#A3F01C]" />
                      ) : item.status === 'rendering' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A3F01C]" />
                      ) : item.status === 'error' ? (
                        <AlertCircle className="h-3.5 w-3.5 text-red-400" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white">
                        {String(idx + 1).padStart(2, '0')} · {item.clipTitle}
                      </p>
                      <p className="truncate font-mono text-[10px] text-[#94A3B8] tabular-nums">
                        {item.status === 'ready'
                          ? `${item.width && item.height ? `${item.width}×${item.height} · ` : ''}${formatFileSize(item.sizeBytes)} · Saved`
                          : item.status === 'rendering'
                            ? `Rendering ${preset.shortLabel} · ${job.fps}fps (${item.progress}%)`
                            : item.status === 'error'
                              ? item.errorMessage || 'Failed to render'
                              : 'Waiting in queue...'}
                      </p>
                    </div>
                  </div>

                  {item.status === 'ready' && item.downloadUrl && (
                    <a
                      href={item.downloadUrl}
                      download={item.fileName || `cutpulse-clip-${idx + 1}.mp4`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#A3F01C]/40 bg-[#A3F01C]/15 px-2.5 py-1 text-[11px] font-semibold text-[#A3F01C] hover:bg-[#A3F01C]/25"
                    >
                      <Download className="h-3 w-3" />
                      <span>Save</span>
                    </a>
                  )}
                </div>
              ))}
              {isBusy && (
                <p className="pt-1 text-[11px] text-[#94A3B8]">
                  Keep this screen open while CutPulse smoothly exports each clip at {preset.shortLabel} · {job.fps} FPS.
                </p>
              )}
            </div>
          )}

          {/* Single-Clip 3-Stage Managed Processing Checklist */}
          {!isBatch && !isError && (
            <div className="space-y-2.5 rounded-lg border border-white/[0.08] bg-[#0D1017] p-3.5">
              {steps.map((step, idx) => {
                const done = currentIdx > idx || isReady;
                const active = currentIdx === idx && !isReady;
                return (
                  <div key={step.id} className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                      {done ? (
                        <Check className="h-3.5 w-3.5 text-[#A3F01C]" />
                      ) : active ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A3F01C]" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-medium ${
                          done || active ? 'text-white' : 'text-[#64748B]'
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="truncate text-[11px] text-[#94A3B8]">{step.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Built-in Preview Player once Ready (Single Clip) */}
          {!isBatch && isReady && (job.streamUrl || job.downloadUrl) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                <span>Preview exported {outExt}</span>
                <span className="font-mono tabular-nums text-[#CBD5E1]">
                  {!isAudio && job.width && job.height ? `${job.width}×${job.height}` : ''}
                  {!isAudio ? ` · ${job.fps}fps` : ''}
                  {job.sizeBytes ? ` · ${formatFileSize(job.sizeBytes)}` : ''}
                </span>
              </div>
              {isAudio ? (
                <div className="rounded-lg border border-white/10 bg-[#0B0D12] p-3">
                  <audio
                    src={job.streamUrl || job.downloadUrl}
                    controls
                    className="w-full"
                  />
                </div>
              ) : (
                <div className="overflow-hidden rounded-lg border border-white/10 bg-black">
                  <video
                    src={job.streamUrl || job.downloadUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-60 w-full bg-black object-contain"
                  />
                </div>
              )}

              {/* Quick Switch Resolution & Re-Export */}
              {!isAudio && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0D1017] px-3 py-2 text-[11px]">
                  <span className="text-[#94A3B8]">Need another resolution?</span>
                  <div className="flex items-center gap-1">
                    {(['480p', '720p', '1080p', '2k'] as ExportQualityKey[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onRetry(q)}
                        className={`rounded px-2 py-0.5 font-mono font-medium transition-colors ${
                          job.quality === q
                            ? 'bg-[#A3F01C]/20 text-[#A3F01C]'
                            : 'bg-white/5 text-[#CBD5E1] hover:bg-white/15 hover:text-white'
                        }`}
                      >
                        {EXPORT_QUALITY_PRESETS[q].shortLabel}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Direct Social Publish Handoff */}
              {!isAudio && (
                <div className="rounded-lg border border-white/[0.08] bg-[#0D1017] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-white">
                      Publish to Social Platforms
                    </span>
                    <span className="text-[10px] text-[#94A3B8]">
                      Copies caption + opens upload
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      {
                        id: 'tiktok',
                        label: 'TikTok',
                        href: 'https://www.tiktok.com/creator-center/upload',
                        copyText: job.socialCopy?.tiktokText || job.clipTitle,
                      },
                      {
                        id: 'youtube',
                        label: 'YT Shorts',
                        href: 'https://studio.youtube.com/channel/UC/videos/upload',
                        copyText: job.socialCopy?.youtubeText || job.clipTitle,
                      },
                      {
                        id: 'instagram',
                        label: 'IG Reels',
                        href: 'https://www.instagram.com/',
                        copyText: job.socialCopy?.instagramText || job.clipTitle,
                      },
                    ].map((platform) => (
                      <a
                        key={platform.id}
                        href={platform.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (navigator.clipboard?.writeText && platform.copyText) {
                            navigator.clipboard
                              .writeText(platform.copyText)
                              .then(() => {
                                onCopyCaptionToast?.(
                                  `Copied ${platform.label} caption & hashtags — upload your downloaded clip!`
                                );
                              })
                              .catch(() => {});
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-[#141822] px-2.5 py-2 text-[11px] font-semibold text-white transition-colors hover:border-[#A3F01C]/60 hover:text-[#A3F01C]"
                      >
                        <span>{platform.label}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Error State */}
          {isError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200"
            >
              <div className="flex items-center gap-2 font-semibold text-red-100">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Export did not finish</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-red-200/90">
                {job.errorMessage || 'Something went wrong while building the file.'}
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0E1119] px-5 py-3.5">
          {isBusy ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171C28] px-4 py-2 text-xs font-medium text-white hover:border-white/30"
            >
              <X className="h-3.5 w-3.5" />
              <span>{isBatch ? 'Cancel Batch' : 'Cancel Export'}</span>
            </button>
          ) : isBatch && isReady ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/12 bg-[#171C28] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white"
              >
                Done
              </button>
              {readyBatchItems.length > 0 && onDownloadAllBatch && (
                <button
                  type="button"
                  onClick={onDownloadAllBatch}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Save All ({readyBatchItems.length}) Again</span>
                </button>
              )}
            </>
          ) : isReady && job.downloadUrl ? (
            <>
              <button
                type="button"
                onClick={onShareApp}
                className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-3 py-2 text-xs font-medium text-[#E9D5FF] transition-colors hover:bg-[#8B5CF6]/25"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Share App</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/12 bg-[#171C28] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white"
              >
                Done
              </button>
              <a
                href={job.downloadUrl}
                download={job.fileName || (isAudio ? 'cutpulse-audio.wav' : 'cutpulse-clip.mp4')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {isAudio
                    ? `Download ${outExt}`
                    : `Download ${preset.shortLabel} · ${job.fps}fps`}
                </span>
              </a>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/12 bg-[#171C28] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => onRetry()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-[#B8FF2C]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Export</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
