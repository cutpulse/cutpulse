import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SlidersHorizontal,
  Download,
  Trash2,
  Sparkles,
  Plus,
  RefreshCw,
  Film,
  Flame,
  Check,
  Circle,
  CheckSquare,
  Square,
  Layers,
} from 'lucide-react';
import {
  EXPORT_QUALITY_PRESETS,
  type ExportFps,
  type ExportQualityKey,
  type VideoClip,
} from '../types';
import { formatDurationCompact, formatTimecode } from '../utils/videoEngine';

interface ClipsGalleryViewProps {
  videoUrl: string | null;
  clips: VideoClip[];
  activeClipId: string | null;
  exportQuality: ExportQualityKey;
  exportFps: ExportFps;
  isAnalyzing: boolean;
  analysisPhase: string;
  exportingClipId: string | null;
  exportProgress: number | null;
  onChangeExportQuality: (q: ExportQualityKey) => void;
  onChangeExportFps: (fps: ExportFps) => void;
  onSelectClipOnly: (clipId: string) => void;
  onSelectAndEditClip: (clipId: string) => void;
  onExportSpecificClip: (clip: VideoClip) => void;
  onBatchExportClips: (clipsToExport: VideoClip[]) => void;
  onDeleteClip: (clipId: string) => void;
  onAddCustomClip: () => void;
  onReanalyze: () => void;
  onOpenStudio: () => void;
}

interface ClipPreviewCardProps {
  clip: VideoClip;
  rank: number;
  videoUrl: string | null;
  isSelected: boolean;
  isBatchChecked: boolean;
  isPlaying: boolean;
  isExporting: boolean;
  exportProgress: number | null;
  canDelete: boolean;
  onTogglePlay: () => void;
  onToggleBatchCheck: () => void;
  onSelectOnly: () => void;
  onSelectAndEdit: () => void;
  onExport: () => void;
  onDelete: () => void;
}

const ClipPreviewCard: React.FC<ClipPreviewCardProps> = ({
  clip,
  rank,
  videoUrl,
  isSelected,
  isBatchChecked,
  isPlaying,
  isExporting,
  exportProgress,
  canDelete,
  onTogglePlay,
  onToggleBatchCheck,
  onSelectOnly,
  onSelectAndEdit,
  onExport,
  onDelete,
}) => {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [playProgress, setPlayProgress] = useState(0);
  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);

  useEffect(() => {
    const vid = previewVideoRef.current;
    if (!vid) return;

    if (isPlaying) {
      if (vid.currentTime < clip.startTime || vid.currentTime >= clip.endTime - 0.08) {
        vid.currentTime = clip.startTime;
      }
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isPlaying, clip.startTime, clip.endTime]);

  const handleTimeUpdate = () => {
    const vid = previewVideoRef.current;
    if (!vid) return;
    if (vid.currentTime >= clip.endTime) {
      vid.currentTime = clip.startTime;
    }
    const pct = Math.max(
      0,
      Math.min(100, ((vid.currentTime - clip.startTime) / clipDuration) * 100)
    );
    setPlayProgress(pct);
  };

  const actionScore = clip.scoreBreakdown?.action ?? clip.scoreBreakdown?.energy;
  const lightingScore = clip.scoreBreakdown?.lighting ?? clip.scoreBreakdown?.hook;
  const soundScore = clip.scoreBreakdown?.sound ?? clip.scoreBreakdown?.retention;
  const emotionScore = clip.scoreBreakdown?.emotionalPull;

  return (
    <article
      className={`flex flex-col overflow-hidden rounded-xl border transition-all ${
        isBatchChecked
          ? 'border-[#A3F01C] bg-[#161F2E] ring-1 ring-[#A3F01C]/45'
          : isSelected
            ? 'border-[#A3F01C]/75 bg-[#151D2B] ring-1 ring-[#A3F01C]/25'
            : 'border-white/[0.08] bg-[#121620] hover:border-white/25'
      }`}
    >
      {/* Top Card Header Bar: Batch Checkbox + Clip Number + Select */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0E121B] px-3 py-2.5">
        <div className="flex items-center gap-2 font-mono text-xs tabular-nums min-w-0">
          <button
            type="button"
            onClick={onToggleBatchCheck}
            aria-pressed={isBatchChecked}
            aria-label={isBatchChecked ? `Uncheck ${clip.title} for batch download` : `Check ${clip.title} for batch download`}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
              isBatchChecked
                ? 'bg-[#A3F01C]/20 text-[#A3F01C]'
                : 'text-[#94A3B8] hover:bg-white/10 hover:text-white'
            }`}
          >
            {isBatchChecked ? (
              <CheckSquare className="h-3.5 w-3.5 text-[#A3F01C]" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            <span className="font-bold text-[#A3F01C]">CLIP {String(rank).padStart(2, '0')}</span>
          </button>
          <span className="text-white/25" aria-hidden="true">
            ·
          </span>
          <span className="text-[#CBD5E1]">{formatDurationCompact(clipDuration)}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onSelectOnly}
            aria-pressed={isSelected}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              isSelected
                ? 'border-[#A3F01C] bg-[#A3F01C] text-[#0B0D12]'
                : 'border-white/15 bg-[#171C28] text-white hover:border-[#A3F01C]/60'
            }`}
          >
            {isSelected ? (
              <>
                <Check className="h-3 w-3" />
                <span>Active</span>
              </>
            ) : (
              <>
                <Circle className="h-3 w-3 text-[#94A3B8]" />
                <span>Pick</span>
              </>
            )}
          </button>

          {canDelete && (
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Remove ${clip.title}`}
              className="rounded p-1 text-[#64748B] transition-colors hover:bg-white/10 hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Independent Clip Video Preview Player */}
      <div
        onClick={onTogglePlay}
        role="button"
        tabIndex={0}
        aria-label={isPlaying ? `Pause ${clip.title}` : `Preview ${clip.title}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onTogglePlay();
          }
        }}
        className="group relative aspect-video w-full cursor-pointer overflow-hidden bg-[#080A0F]"
      >
        {isPlaying && videoUrl ? (
          <video
            ref={previewVideoRef}
            src={videoUrl}
            playsInline
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = clip.startTime;
              e.currentTarget.play().catch(() => {});
            }}
            onTimeUpdate={handleTimeUpdate}
            className="h-full w-full object-contain bg-black"
          />
        ) : clip.thumbnailUrl ? (
          <img
            src={clip.thumbnailUrl}
            alt={clip.title}
            className="h-full w-full object-contain bg-[#090B10] transition-transform duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center text-[#64748B]">
            <Film className="h-7 w-7" />
            <span className="mt-2 font-mono text-[11px] tabular-nums">
              {formatTimecode(clip.startTime)} – {formatTimecode(clip.endTime)}
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

        <div
          className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity ${
            isPlaying ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-xs transition-transform group-hover:scale-105">
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </div>
        </div>

        <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-white/95">
          <span>
            {formatTimecode(clip.startTime)} – {formatTimecode(clip.endTime)}
          </span>
          <span className="text-[#CBD5E1]">{isPlaying ? 'Playing Preview' : 'Tap to Watch'}</span>
        </div>

        {isPlaying && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div
              style={{ width: `${playProgress}%` }}
              className="h-full bg-[#A3F01C] transition-all duration-100"
            />
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="truncate text-sm font-semibold text-white">{clip.title}</h3>

        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[#94A3B8]">
          {clip.sceneType && (
            <span className="inline-flex items-center gap-1 font-medium text-[#D580FF]">
              <Flame className="h-3 w-3" />
              {clip.sceneType}
            </span>
          )}
          {clip.sceneType && clip.interestScore !== undefined && <span aria-hidden="true">·</span>}
          {clip.interestScore !== undefined && (
            <span className="font-mono font-semibold tabular-nums text-[#A3F01C]">
              {clip.interestScore}/100 AI Score
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {clip.style.aspectRatio === 'original' ? 'Original' : clip.style.aspectRatio}
          </span>
        </p>

        {/* 4-Criteria Cinematic AI Score Breakdown: Action · Emotion · Lighting · Sound */}
        {clip.scoreBreakdown && (
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-white/[0.06] bg-[#0D1017] p-2.5 sm:grid-cols-4 sm:gap-1.5 sm:p-2">
            {[
              { label: 'Action', value: actionScore ?? 75, color: '#A3F01C' },
              { label: 'Emotion', value: emotionScore ?? 75, color: '#C084FC' },
              { label: 'Lighting', value: lightingScore ?? 75, color: '#38BDF8' },
              { label: 'Sound', value: soundScore ?? 75, color: '#F59E0B' },
            ].map((metric) => (
              <div key={metric.label} className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-[#94A3B8]">{metric.label}</span>
                  <span className="font-mono font-semibold tabular-nums text-white">
                    {metric.value}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    style={{ width: `${metric.value}%`, backgroundColor: metric.color }}
                    className="h-full rounded-full"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Auto-Edit Summary Line */}
        {(clip.deadAirTrimmedSec || clip.captions.length > 0 || clip.speakerCentered) && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[#94A3B8]">
            {clip.speakerCentered && clip.style.aspectRatio === '9:16' && (
              <span className="text-[#A3F01C]/90">Action Centered</span>
            )}
            {clip.captions.length > 0 && clip.style.showCaptions && (
              <span className="text-[#C4B5FD]">{clip.captions.length} Word Captions</span>
            )}
            {clip.deadAirTrimmedSec !== undefined && clip.deadAirTrimmedSec > 0 && (
              <span>Dead Air -{clip.deadAirTrimmedSec}s</span>
            )}
          </p>
        )}

        {clip.whyItWorks && (
          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#CBD5E1]/90">
            {clip.whyItWorks}
          </p>
        )}

        {/* Per-Clip Action Row */}
        <div className="mt-auto flex items-center gap-2 pt-4">
          <button
            type="button"
            onClick={onSelectAndEdit}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#171C28] px-3 py-2 text-xs font-semibold text-white transition-colors hover:border-[#A3F01C]/60 whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#A3F01C]" />
            <span>Edit Clip</span>
          </button>
          <button
            type="button"
            disabled={isExporting || (exportProgress !== null && !isExporting)}
            onClick={onExport}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#A3F01C] px-3 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isExporting && exportProgress !== null ? `${exportProgress}%` : 'Download'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};

export const ClipsGalleryView: React.FC<ClipsGalleryViewProps> = ({
  videoUrl,
  clips,
  activeClipId,
  exportQuality,
  exportFps,
  isAnalyzing,
  analysisPhase,
  exportingClipId,
  exportProgress,
  onChangeExportQuality,
  onChangeExportFps,
  onSelectClipOnly,
  onSelectAndEditClip,
  onExportSpecificClip,
  onBatchExportClips,
  onDeleteClip,
  onAddCustomClip,
  onReanalyze,
  onOpenStudio,
}) => {
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'best' | 'timeline'>('best');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);

  // Keep checkedIds clean if clips are deleted or re-scanned
  useEffect(() => {
    const validIds = new Set(clips.map((c) => c.id));
    setCheckedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [clips]);

  const sortedClips = [...clips].sort((a, b) => {
    if (sortBy === 'timeline') return a.startTime - b.startTime;
    return (b.interestScore ?? 75) - (a.interestScore ?? 75) || a.startTime - b.startTime;
  });

  const selectedClip = sortedClips.find((c) => c.id === activeClipId) ?? sortedClips[0] ?? null;
  const selectedRank = selectedClip
    ? sortedClips.findIndex((c) => c.id === selectedClip.id) + 1
    : 0;

  const checkedClips = sortedClips.filter((c) => checkedIds.includes(c.id));
  const allChecked = sortedClips.length > 0 && checkedClips.length === sortedClips.length;

  const toggleCheckClip = (clipId: string) => {
    setCheckedIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  const toggleSelectAll = () => {
    if (allChecked) {
      setCheckedIds([]);
    } else {
      setCheckedIds(sortedClips.map((c) => c.id));
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1360px] px-3.5 py-5 pb-44 sm:px-6 sm:py-8 sm:pb-32">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 border-b border-white/[0.08] pb-5 sm:pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Choose Your Clips ({clips.length})
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Check multiple clips to download them all together, or pick any clip to edit at <strong className="text-white">30 FPS or 60 FPS</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Sort Switcher */}
          <div className="inline-flex rounded-lg border border-white/10 bg-[#131720] p-0.5">
            <button
              type="button"
              onClick={() => setSortBy('best')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                sortBy === 'best' ? 'bg-[#1E2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Best AI Score
            </button>
            <button
              type="button"
              onClick={() => setSortBy('timeline')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                sortBy === 'timeline' ? 'bg-[#1E2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Timeline
            </button>
          </div>

          {sortedClips.length > 1 && (
            <>
              <button
                type="button"
                onClick={toggleSelectAll}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  allChecked
                    ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-[#A3F01C]'
                    : 'border-white/12 bg-[#171C28] text-white hover:border-[#A3F01C]/50'
                }`}
              >
                {allChecked ? (
                  <CheckSquare className="h-3.5 w-3.5" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                <span>{allChecked ? 'Unselect All' : `Select All (${sortedClips.length})`}</span>
              </button>

              <button
                type="button"
                disabled={exportProgress !== null}
                onClick={() => {
                  setPlayingClipId(null);
                  onBatchExportClips(checkedClips.length > 0 ? checkedClips : sortedClips);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-3 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>
                  {checkedClips.length > 0
                    ? `Download Selected (${checkedClips.length})`
                    : `Download All (${sortedClips.length})`}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onReanalyze}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C28] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-[#A3F01C]/50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isAnalyzing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#A3F01C]" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-[#A3F01C]" />
            )}
            <span>{isAnalyzing ? analysisPhase || 'Scanning...' : 'Re-scan AI'}</span>
          </button>

          <button
            type="button"
            onClick={onAddCustomClip}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C28] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-white/30 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Custom Cut</span>
          </button>
        </div>
      </div>

      {/* Clips Grid */}
      {isAnalyzing && clips.length === 0 ? (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#121620] animate-pulse"
            >
              <div className="aspect-video w-full bg-white/[0.05]" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 w-2/3 rounded bg-white/10" />
                <div className="h-3 w-1/2 rounded bg-white/[0.06]" />
                <div className="h-9 w-full rounded-lg bg-white/[0.06] mt-4" />
              </div>
            </div>
          ))}
        </div>
      ) : sortedClips.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#121620] px-6 py-16 text-center">
          <Film className="h-8 w-8 text-[#64748B]" />
          <h2 className="mt-4 text-base font-semibold text-white">No cut clips yet</h2>
          <p className="mt-1.5 max-w-md text-sm text-[#94A3B8]">
            Upload a video in the Studio to let CutPulse AI detect peak action, dramatic lighting, emotional beats, and sound drops.
          </p>
          <button
            type="button"
            onClick={onOpenStudio}
            className="mt-5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-[#B8FF2C]"
          >
            Open Studio
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {sortedClips.map((clip, idx) => (
            <ClipPreviewCard
              key={clip.id}
              clip={clip}
              rank={idx + 1}
              videoUrl={videoUrl}
              isSelected={clip.id === (selectedClip?.id ?? null)}
              isBatchChecked={checkedIds.includes(clip.id)}
              isPlaying={playingClipId === clip.id}
              isExporting={exportingClipId === clip.id}
              exportProgress={exportProgress}
              canDelete={clips.length > 1}
              onTogglePlay={() =>
                setPlayingClipId((curr) => (curr === clip.id ? null : clip.id))
              }
              onToggleBatchCheck={() => toggleCheckClip(clip.id)}
              onSelectOnly={() => onSelectClipOnly(clip.id)}
              onSelectAndEdit={() => {
                setPlayingClipId(null);
                onSelectAndEditClip(clip.id);
              }}
              onExport={() => {
                setPlayingClipId(null);
                onExportSpecificClip(clip);
              }}
              onDelete={() => {
                if (playingClipId === clip.id) setPlayingClipId(null);
                onDeleteClip(clip.id);
              }}
            />
          ))}
        </div>
      )}

      {/* Sticky Selected / Multi-Clip Download, Resolution & 30/60 FPS Action Bar */}
      {selectedClip && (
        <div
          className="fixed inset-x-0 bottom-[60px] z-30 border-t border-white/12 bg-[#0F131C]/95 px-3.5 py-2.5 sm:px-6 sm:py-3 backdrop-blur md:bottom-0"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center justify-between gap-2 sm:gap-4">
            <div className="flex min-w-0 w-full items-center gap-2 sm:w-auto sm:gap-3">
              {checkedClips.length > 1 ? (
                <>
                  <span className="font-mono text-[11px] sm:text-xs font-bold tabular-nums text-[#A3F01C] shrink-0">
                    BATCH · {checkedClips.length} CLIPS
                  </span>
                  <button
                    type="button"
                    onClick={() => setCheckedIds([])}
                    className="text-[11px] text-[#94A3B8] underline hover:text-white"
                  >
                    Clear
                  </button>
                </>
              ) : (
                <>
                  <span className="font-mono text-[11px] sm:text-xs font-bold tabular-nums text-[#A3F01C] shrink-0">
                    CLIP {String(selectedRank).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs sm:text-sm font-semibold text-white sm:max-w-[300px]">
                    {selectedClip.title}
                  </span>
                </>
              )}
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Quality Selector */}
                <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#0B0D12] p-0.5">
                  {(['480p', '720p', '1080p', '2k'] as ExportQualityKey[]).map((qKey) => (
                    <button
                      key={qKey}
                      type="button"
                      onClick={() => onChangeExportQuality(qKey)}
                      className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                        exportQuality === qKey
                          ? 'bg-[#1E2534] text-[#A3F01C]'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {EXPORT_QUALITY_PRESETS[qKey].shortLabel}
                    </button>
                  ))}
                </div>

                {/* 30 FPS / 60 FPS Toggle — ALWAYS visible on mobile & desktop */}
                <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#0B0D12] p-0.5">
                  {([30, 60] as ExportFps[]).map((fpsVal) => (
                    <button
                      key={fpsVal}
                      type="button"
                      onClick={() => onChangeExportFps(fpsVal)}
                      className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        exportFps === fpsVal
                          ? 'bg-[#A3F01C]/20 text-[#A3F01C]'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {fpsVal}fps
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
                {checkedClips.length <= 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlayingClipId(null);
                      onSelectAndEditClip(selectedClip.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#171C28] px-3 py-2 text-xs font-semibold text-white transition-colors hover:border-white/30 whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#A3F01C]" />
                    <span className="sm:hidden">Edit</span>
                    <span className="hidden sm:inline">Customize</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={exportProgress !== null}
                  onClick={() => {
                    setPlayingClipId(null);
                    if (checkedClips.length > 1) {
                      onBatchExportClips(checkedClips);
                    } else if (checkedClips.length === 1) {
                      onExportSpecificClip(checkedClips[0]);
                    } else {
                      onExportSpecificClip(selectedClip);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-3.5 sm:px-4 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {checkedClips.length > 1 ? (
                    <Layers className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {checkedClips.length > 1
                      ? `Download ${checkedClips.length} Clips (${exportFps}fps)`
                      : `Download ${EXPORT_QUALITY_PRESETS[exportQuality].shortLabel} · ${exportFps}fps`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
