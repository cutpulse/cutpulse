import React, { useRef } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Volume2,
  VolumeX,
  Repeat,
  Camera,
  Plus,
  Undo2,
  Redo2,
  Scissors,
  Copy,
  ChevronLeft,
  ChevronRight,
  Rewind,
} from 'lucide-react';
import type { VideoClip } from '../types';
import { formatTimecode } from '../utils/videoEngine';
import type { UIStrings } from '../i18n/translations';

interface VideoTimelineProps {
  t: UIStrings;
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  isMuted: boolean;
  loopClip: boolean;
  showCaptions: boolean;
  playbackRate: number;
  isReversed: boolean;
  canUndo: boolean;
  canRedo: boolean;
  clips: VideoClip[];
  activeClip: VideoClip | null;
  filmstrip: string[];
  onTogglePlay: () => void;
  onJumpToClipStart: () => void;
  onStepFrame: (deltaFrames: number) => void;
  onToggleMute: () => void;
  onToggleLoop: () => void;
  onToggleCaptions: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onToggleReverse: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSplitClipAtPlayhead: () => void;
  onDuplicateClip: () => void;
  onSeek: (time: number) => void;
  onSelectClip: (clipId: string) => void;
  onUpdateClipRange: (clipId: string, startTime: number, endTime: number) => void;
  onCaptureFrame: () => void;
  onAddCustomClipAtPlayhead: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const VideoTimeline: React.FC<VideoTimelineProps> = ({
  t,
  duration,
  currentTime,
  isPlaying,
  isMuted,
  loopClip,
  showCaptions,
  playbackRate,
  isReversed,
  canUndo,
  canRedo,
  clips,
  activeClip,
  filmstrip,
  onTogglePlay,
  onJumpToClipStart,
  onStepFrame,
  onToggleMute,
  onToggleLoop,
  onToggleCaptions,
  onChangePlaybackRate,
  onToggleReverse,
  onUndo,
  onRedo,
  onSplitClipAtPlayhead,
  onDuplicateClip,
  onSeek,
  onSelectClip,
  onUpdateClipRange,
  onCaptureFrame,
  onAddCustomClipAtPlayhead,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const safeDuration = Math.max(0.1, duration);

  const clientXToTime = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * safeDuration).toFixed(2));
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).dataset.handle) return;
    onSeek(clientXToTime(e.clientX));
  };

  const startTrimDrag = (edge: 'start' | 'end') => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!activeClip) return;
    const clipId = activeClip.id;
    const origStart = activeClip.startTime;
    const origEnd = activeClip.endTime;

    const onMove = (moveEvent: PointerEvent) => {
      const nextTime = clientXToTime(moveEvent.clientX);
      if (edge === 'start') {
        const nextStart = Math.max(0, Math.min(nextTime, origEnd - 0.8));
        onUpdateClipRange(clipId, Number(nextStart.toFixed(2)), origEnd);
        onSeek(nextStart);
      } else {
        const nextEnd = Math.min(safeDuration, Math.max(nextTime, origStart + 0.8));
        onUpdateClipRange(clipId, origStart, Number(nextEnd.toFixed(2)));
        onSeek(nextEnd);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const playheadPct = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));
  const canSplitNow =
    Boolean(activeClip) &&
    currentTime > (activeClip?.startTime ?? 0) + 0.5 &&
    currentTime < (activeClip?.endTime ?? 0) - 0.5;

  return (
    <div className="border-t border-white/[0.08] bg-[#10131B] px-4 py-3 sm:px-5">
      {/* Transport & Pro NLE Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Playback & Frame-Step */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onJumpToClipStart}
            title="Jump to clip start"
            aria-label="Jump to clip start"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#171C28] text-[#CBD5E1] transition-colors hover:border-white/20 hover:text-white"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            title="Step back 1 frame (Left Arrow)"
            aria-label="Step back 1 frame"
            className="flex h-8 w-7 items-center justify-center rounded-md border border-white/10 bg-[#171C28] text-[#CBD5E1] transition-colors hover:border-white/20 hover:text-white"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? t.pauseClip : t.playClip}
            className="flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#E2E8F0] whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? t.pauseClip : t.playClip}</span>
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            title="Step forward 1 frame (Right Arrow)"
            aria-label="Step forward 1 frame"
            className="flex h-8 w-7 items-center justify-center rounded-md border border-white/10 bg-[#171C28] text-[#CBD5E1] transition-colors hover:border-white/20 hover:text-white"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Unmute preview (M)' : 'Mute preview (M)'}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
              isMuted
                ? 'border-[#B44CFF]/50 bg-[#B44CFF]/15 text-[#D580FF]'
                : 'border-white/10 bg-[#171C28] text-[#CBD5E1] hover:text-white'
            }`}
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            title="Loop active clip"
            className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              loopClip
                ? 'border-[#A3F01C]/50 bg-[#A3F01C]/15 text-white'
                : 'border-white/10 bg-[#171C28] text-[#94A3B8] hover:text-white'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.loopLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCaptions}
            title={showCaptions ? 'Hide captions on clip' : 'Show captions on clip'}
            className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showCaptions
                ? 'border-[#B44CFF]/60 bg-[#B44CFF]/20 text-white'
                : 'border-white/10 bg-[#171C28] text-[#94A3B8] hover:text-white'
            }`}
          >
            <span className="font-mono text-[11px] font-bold">CC</span>
          </button>

          {/* Speed Selector */}
          <select
            aria-label="Clip playback speed"
            value={playbackRate}
            onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
            className="h-8 rounded-md border border-white/10 bg-[#171C28] px-2 font-mono text-[11px] font-medium text-white focus:border-[#A3F01C] focus:outline-none"
          >
            {SPEED_OPTIONS.map((rate) => (
              <option key={rate} value={rate}>
                {rate}x
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleReverse}
            title="Toggle Reverse playback on export"
            className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isReversed
                ? 'border-[#A3F01C]/50 bg-[#A3F01C]/15 text-[#A3F01C]'
                : 'border-white/10 bg-[#171C28] text-[#94A3B8] hover:text-white'
            }`}
          >
            <Rewind className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Rev</span>
          </button>
        </div>

        {/* Center: Timecode Readout */}
        <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums text-[#94A3B8]">
          <span className="font-semibold text-white">{formatTimecode(currentTime)}</span>
          <span aria-hidden="true">/</span>
          <span>{formatTimecode(duration)}</span>
          {activeClip && (
            <>
              <span aria-hidden="true" className="hidden text-white/20 sm:inline">
                |
              </span>
              <span className="hidden sm:inline">
                Len{' '}
                <strong className="text-[#A3F01C]">
                  {((activeClip.endTime - activeClip.startTime) / (playbackRate || 1)).toFixed(1)}s
                </strong>
              </span>
            </>
          )}
        </div>

        {/* Right: Undo/Redo, Split, Duplicate, New Cut, Capture Frame */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-white/10 bg-[#171C28]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="flex h-8 w-8 items-center justify-center text-[#CBD5E1] transition-colors hover:text-white disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              className="flex h-8 w-8 items-center justify-center border-l border-white/10 text-[#CBD5E1] transition-colors hover:text-white disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={!canSplitNow}
            onClick={onSplitClipAtPlayhead}
            title="Split active clip at playhead (S)"
            className="flex h-8 items-center gap-1 rounded-md border border-white/10 bg-[#171C28] px-2.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-[#A3F01C]/40 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Scissors className="h-3.5 w-3.5 text-[#A3F01C]" />
            <span className="hidden sm:inline">Split</span>
          </button>

          <button
            type="button"
            disabled={!activeClip}
            onClick={onDuplicateClip}
            title="Duplicate active clip"
            aria-label="Duplicate clip"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#171C28] text-[#CBD5E1] transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onAddCustomClipAtPlayhead}
            className="flex h-8 items-center gap-1 rounded-md border border-white/10 bg-[#171C28] px-2.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-white/25 hover:text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.cutHere}</span>
          </button>

          <button
            type="button"
            onClick={onCaptureFrame}
            className="flex h-8 items-center gap-1.5 rounded-md border border-[#A3F01C]/40 bg-[#A3F01C]/12 px-2.5 text-xs font-medium text-white transition-colors hover:bg-[#A3F01C]/20 whitespace-nowrap shrink-0"
          >
            <Camera className="h-3.5 w-3.5 text-[#A3F01C]" />
            <span className="hidden sm:inline">{t.captureFrame}</span>
          </button>
        </div>
      </div>

      {/* Interactive Filmstrip & Trim Track */}
      <div className="mt-3">
        <div
          ref={trackRef}
          onPointerDown={handleTrackPointerDown}
          className="relative h-14 w-full select-none overflow-hidden rounded-lg border border-white/10 bg-[#0B0D12] cursor-pointer"
        >
          {/* Filmstrip Thumbnails */}
          {filmstrip.length > 0 ? (
            <div className="flex h-full w-full opacity-55">
              {filmstrip.map((src, idx) => (
                <img
                  key={idx}
                  src={src}
                  alt=""
                  draggable={false}
                  className="h-full flex-1 object-cover border-r border-black/30 last:border-r-0"
                />
              ))}
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-between px-4">
              {Array.from({ length: 24 }).map((_, i) => (
                <div key={i} className="h-5 w-px bg-white/10" />
              ))}
            </div>
          )}

          {/* Unselected Clip Regions */}
          {clips
            .filter((c) => c.id !== activeClip?.id)
            .map((clip) => {
              const leftPct = (clip.startTime / safeDuration) * 100;
              const widthPct = Math.max(
                1.5,
                ((clip.endTime - clip.startTime) / safeDuration) * 100
              );
              return (
                <button
                  key={clip.id}
                  type="button"
                  title={`Select clip: ${clip.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectClip(clip.id);
                  }}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className="absolute inset-y-1.5 rounded border border-white/30 bg-white/10 transition-colors hover:bg-white/20"
                />
              );
            })}

          {/* Active Clip Trim Window with Draggable In/Out Handles */}
          {activeClip && (() => {
            const leftPct = (activeClip.startTime / safeDuration) * 100;
            const widthPct = Math.max(
              2,
              ((activeClip.endTime - activeClip.startTime) / safeDuration) * 100
            );
            return (
              <div
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                className="absolute inset-y-0.5 rounded-md border-2 border-[#A3F01C] bg-[#A3F01C]/15"
              >
                <div
                  data-handle="start"
                  onPointerDown={startTrimDrag('start')}
                  title="Drag to adjust clip start"
                  className="absolute inset-y-0 -left-1.5 flex w-3.5 cursor-ew-resize items-center justify-center rounded-l bg-[#A3F01C] hover:bg-[#B8FF2C]"
                >
                  <div className="h-5 w-0.5 rounded-full bg-[#0B0D12]" />
                </div>

                <div
                  data-handle="end"
                  onPointerDown={startTrimDrag('end')}
                  title="Drag to adjust clip end"
                  className="absolute inset-y-0 -right-1.5 flex w-3.5 cursor-ew-resize items-center justify-center rounded-r bg-[#A3F01C] hover:bg-[#B8FF2C]"
                >
                  <div className="h-5 w-0.5 rounded-full bg-[#0B0D12]" />
                </div>
              </div>
            );
          })()}

          {/* Live Playhead */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]"
          >
            <div className="absolute -top-0.5 -left-1.5 h-2.5 w-3.5 rounded-b-sm bg-white" />
          </div>
        </div>

        {/* Fine Nudge Trim Row */}
        {activeClip && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
            <div className="flex items-center gap-1.5">
              <span>In {formatTimecode(activeClip.startTime)}:</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateClipRange(
                    activeClip.id,
                    Math.max(0, Number((activeClip.startTime - 0.5).toFixed(2))),
                    activeClip.endTime
                  )
                }
                className="rounded border border-white/10 bg-[#171C28] px-2 py-0.5 font-mono tabular-nums text-white hover:border-white/25"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateClipRange(
                    activeClip.id,
                    Math.min(
                      activeClip.endTime - 0.8,
                      Number((activeClip.startTime + 0.5).toFixed(2))
                    ),
                    activeClip.endTime
                  )
                }
                className="rounded border border-white/10 bg-[#171C28] px-2 py-0.5 font-mono tabular-nums text-white hover:border-white/25"
              >
                +0.5s
              </button>
              <button
                type="button"
                title="Set In point to playhead (I)"
                onClick={() =>
                  onUpdateClipRange(
                    activeClip.id,
                    Math.min(activeClip.endTime - 0.8, Number(currentTime.toFixed(2))),
                    activeClip.endTime
                  )
                }
                className="rounded border border-white/10 bg-[#171C28] px-2 py-0.5 text-[#CBD5E1] hover:border-white/25 hover:text-white"
              >
                Set In (I)
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span>Out {formatTimecode(activeClip.endTime)}:</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateClipRange(
                    activeClip.id,
                    activeClip.startTime,
                    Math.max(
                      activeClip.startTime + 0.8,
                      Number((activeClip.endTime - 0.5).toFixed(2))
                    )
                  )
                }
                className="rounded border border-white/10 bg-[#171C28] px-2 py-0.5 font-mono tabular-nums text-white hover:border-white/25"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateClipRange(
                    activeClip.id,
                    activeClip.startTime,
                    Math.min(duration, Number((activeClip.endTime + 0.5).toFixed(2)))
                  )
                }
                className="rounded border border-white/10 bg-[#171C28] px-2 py-0.5 font-mono tabular-nums text-white hover:border-white/25"
              >
                +0.5s
              </button>
              <button
                type="button"
                title="Set Out point to playhead (O)"
                onClick={() =>
                  onUpdateClipRange(
                    activeClip.id,
                    activeClip.startTime,
                    Math.max(activeClip.startTime + 0.8, Number(currentTime.toFixed(2)))
                  )
                }
                className="rounded border border-white/10 bg-[#171C28] px-2 py-0.5 text-[#CBD5E1] hover:border-white/25 hover:text-white"
              >
                Set Out (O)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
