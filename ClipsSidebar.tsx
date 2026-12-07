import React, { useState } from 'react';
import { Sparkles, Plus, Trash2, RefreshCw, Scissors, SlidersHorizontal, LayoutGrid } from 'lucide-react';
import type { PlatformTarget, VideoClip } from '../types';
import { formatDurationCompact, formatTimecode } from '../utils/videoEngine';
import type { UIStrings } from '../i18n/translations';

interface ClipsSidebarProps {
  t: UIStrings;
  clips: VideoClip[];
  activeClipId: string | null;
  isAnalyzing: boolean;
  analysisPhase: string;
  analysisError: string | null;
  focusPrompt: string;
  clipCount: number;
  minClipDuration: number;
  maxClipDuration: number;
  onFocusPromptChange: (val: string) => void;
  onClipCountChange: (count: number) => void;
  onMinClipDurationChange: (sec: number) => void;
  onMaxClipDurationChange: (sec: number) => void;
  onSelectClip: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onAddCustomClip: () => void;
  onReanalyze: () => void;
  onOpenAllClips: () => void;
  isDeveloper?: boolean;
}

const PLATFORM_SHORT: Record<PlatformTarget, string> = {
  tiktok: 'TikTok',
  instagram: 'Reels',
  youtube: 'YouTube',
  blog: 'Blog',
};

export const ClipsSidebar: React.FC<ClipsSidebarProps> = ({
  t,
  clips,
  activeClipId,
  isAnalyzing,
  analysisPhase,
  analysisError,
  focusPrompt,
  clipCount,
  minClipDuration,
  maxClipDuration,
  onFocusPromptChange,
  onClipCountChange,
  onMinClipDurationChange,
  onMaxClipDurationChange,
  onSelectClip,
  onDeleteClip,
  onAddCustomClip,
  onReanalyze,
  onOpenAllClips,
  isDeveloper = false,
}) => {
  const [showSetupBox, setShowSetupBox] = useState(false);

  return (
    <aside className="flex w-full flex-col border-b border-white/[0.08] bg-[#10131B] lg:w-[300px] lg:shrink-0 lg:border-r lg:border-b-0">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">{t.detectedMoments}</h2>
          <p className="mt-0.5 text-xs text-[#94A3B8] tabular-nums">
            {isAnalyzing ? analysisPhase : `${clips.length} ${t.clipsReady}`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {clips.length > 0 && (
            <button
              type="button"
              onClick={onOpenAllClips}
              title="Show every cut clip separately"
              aria-label="Show every cut clip separately"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#171C28] text-[#CBD5E1] transition-colors hover:border-[#A3F01C]/50 hover:text-[#A3F01C]"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSetupBox((v) => !v)}
            title="Adjust clip count, duration & AI direction"
            className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
              showSetupBox
                ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-[#A3F01C]'
                : 'border-white/10 bg-[#171C28] text-[#CBD5E1] hover:border-white/25 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onAddCustomClip}
            title="Add custom clip"
            className="flex h-8 items-center gap-1 rounded-md border border-white/10 bg-[#171C28] px-2.5 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-white/25 hover:text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.newCut}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Clip Count, Length & AI Re-run Panel */}
      {showSetupBox && (
        <div className="space-y-3 border-b border-white/[0.08] bg-[#141925] p-3.5">
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="block text-[11px] text-[#94A3B8]">
                {isDeveloper ? 'Clips (unlimited)' : 'Clips (max 20)'}
              </span>
              <input
                type="number"
                min={1}
                max={isDeveloper ? 100 : 20}
                value={clipCount}
                onChange={(e) => {
                  const raw = Number(e.target.value) || 1;
                  onClipCountChange(isDeveloper ? Math.max(1, raw) : Math.max(1, Math.min(20, raw)));
                }}
                className="mt-1 w-full rounded-md border border-white/10 bg-[#0B0D12] px-2 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#A3F01C] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#94A3B8]">{t.minSecLabel}</span>
              <input
                type="number"
                min={2}
                max={isDeveloper ? 3600 : 180}
                value={minClipDuration}
                onChange={(e) => {
                  const maxAllowedMin = isDeveloper ? 3600 : 180;
                  const nextMin = Math.max(2, Math.min(maxAllowedMin, Number(e.target.value) || 2));
                  onMinClipDurationChange(nextMin);
                  if (maxClipDuration <= nextMin) onMaxClipDurationChange(nextMin + 5);
                }}
                className="mt-1 w-full rounded-md border border-white/10 bg-[#0B0D12] px-2 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#A3F01C] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#94A3B8]">{t.maxSecLabel}</span>
              <input
                type="number"
                min={3}
                max={isDeveloper ? 7200 : 300}
                value={maxClipDuration}
                onChange={(e) =>
                  onMaxClipDurationChange(
                    Math.max(
                      minClipDuration + 1,
                      Math.min(isDeveloper ? 7200 : 300, Number(e.target.value) || 15)
                    )
                  )
                }
                className="mt-1 w-full rounded-md border border-white/10 bg-[#0B0D12] px-2 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#A3F01C] focus:outline-none"
              />
            </label>
          </div>

          <div>
            <label htmlFor="reanalyze-prompt" className="block text-[11px] font-medium text-[#CBD5E1]">
              {t.focusLabel}
            </label>
            <textarea
              id="reanalyze-prompt"
              rows={2}
              value={focusPrompt}
              onChange={(e) => onFocusPromptChange(e.target.value)}
              placeholder={t.focusPlaceholder}
              className="mt-1 w-full resize-none rounded-md border border-white/10 bg-[#0B0D12] px-2.5 py-1.5 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => {
              onReanalyze();
              setShowSetupBox(false);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-[#A3F01C] px-3 py-1.5 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:opacity-50 whitespace-nowrap"
          >
            {isAnalyzing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{t.rerunAi}</span>
          </button>
        </div>
      )}

      {/* Analysis Error Banner */}
      {analysisError && (
        <div role="alert" className="mx-3.5 mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
          <p className="font-medium text-red-100">AI analysis did not complete</p>
          <p className="mt-1 leading-relaxed text-red-200/90">{analysisError}</p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={onReanalyze}
              className="rounded border border-red-400/40 bg-red-500/20 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-500/30"
            >
              Retry AI
            </button>
            <button
              type="button"
              onClick={onAddCustomClip}
              className="rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/10"
            >
              Cut Manually
            </button>
          </div>
        </div>
      )}

      {/* Clips List */}
      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
        {isAnalyzing && clips.length === 0 ? (
          <div className="space-y-0 divide-y divide-white/[0.06]">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="p-4 animate-pulse">
                <div className="h-3.5 w-3/4 rounded bg-white/10" />
                <div className="mt-2 h-2.5 w-1/2 rounded bg-white/[0.06]" />
                <div className="mt-3 h-2.5 w-full rounded bg-white/[0.05]" />
                <div className="mt-1.5 h-2.5 w-5/6 rounded bg-white/[0.05]" />
              </div>
            ))}
          </div>
        ) : clips.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <Scissors className="h-6 w-6 text-[#64748B]" />
            <p className="mt-3 text-sm font-medium text-white">No clips yet</p>
            <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
              Run AI detection with your clip count and length setup, or create a manual cut directly from the timeline.
            </p>
            <button
              type="button"
              onClick={onAddCustomClip}
              className="mt-4 rounded-md bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0B0D12] hover:bg-[#E2E8F0]"
            >
              Create Custom Clip
            </button>
          </div>
        ) : (
          clips.map((clip, index) => {
            const isActive = clip.id === activeClipId;
            const clipLen = Math.max(0.5, clip.endTime - clip.startTime);
            return (
              <div
                key={clip.id}
                onClick={() => onSelectClip(clip.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectClip(clip.id);
                  }
                }}
                className={`group relative px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#A3F01C] ${
                  isActive ? 'bg-[#191F2E]' : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {clip.thumbnailUrl && (
                    <img
                      src={clip.thumbnailUrl}
                      alt=""
                      className="mt-0.5 h-11 w-16 shrink-0 rounded border border-white/10 bg-black object-contain"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#A3F01C]">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <h3 className="truncate text-sm font-semibold text-white">{clip.title}</h3>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-[#94A3B8]">
                          <span>
                            {formatTimecode(clip.startTime)}–{formatTimecode(clip.endTime)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#CBD5E1]">{formatDurationCompact(clipLen)}</span>
                          {clip.interestScore !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#D580FF]">{clip.interestScore}/100</span>
                            </>
                          )}
                        </div>
                      </div>

                      {clips.length > 1 && (
                        <button
                          type="button"
                          title="Remove clip"
                          aria-label={`Remove ${clip.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteClip(clip.id);
                          }}
                          className="rounded p-1 text-[#64748B] opacity-0 transition-opacity hover:bg-white/10 hover:text-red-300 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {clip.scoreBreakdown && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] tabular-nums text-[#94A3B8]">
                    <span>
                      Act{' '}
                      <strong className="text-[#A3F01C]">
                        {clip.scoreBreakdown.action ?? clip.scoreBreakdown.energy}
                      </strong>
                    </span>
                    <span>
                      Emo <strong className="text-[#C4B5FD]">{clip.scoreBreakdown.emotionalPull}</strong>
                    </span>
                    <span>
                      Lit{' '}
                      <strong className="text-amber-300">
                        {clip.scoreBreakdown.lighting ?? clip.scoreBreakdown.hook}
                      </strong>
                    </span>
                    <span>
                      Snd{' '}
                      <strong className="text-[#D580FF]">
                        {clip.scoreBreakdown.sound ?? clip.scoreBreakdown.retention}
                      </strong>
                    </span>
                  </div>
                )}

                {clip.whyItWorks && (
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#94A3B8]">
                    {clip.whyItWorks}
                  </p>
                )}

                {(clip.sceneType || clip.autoCrop?.characterFocus || (clip.deadAirTrimmedSec ?? 0) > 0) && (
                  <p className="mt-1.5 truncate text-[11px] text-[#A3F01C]/85">
                    {[
                      clip.sceneType,
                      clip.speakerCentered && clip.style.aspectRatio === '9:16' ? '9:16 Reframed' : null,
                      clip.deadAirTrimmedSec ? `-${clip.deadAirTrimmedSec}s dead air` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
