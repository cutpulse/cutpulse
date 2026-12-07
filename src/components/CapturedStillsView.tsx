import React, { useState } from 'react';
import { Camera, Download, Copy, Check, Trash2 } from 'lucide-react';
import type { CapturedStill } from '../types';
import { formatTimecode } from '../utils/videoEngine';

import type { UIStrings } from '../i18n/translations';

interface CapturedStillsViewProps {
  t: UIStrings;
  stills: CapturedStill[];
  hasVideo: boolean;
  onCaptureCurrentFrame: () => void;
  onDeleteStill: (id: string) => void;
  onClearAllStills: () => void;
  onGoToStudio: () => void;
}

export const CapturedStillsView: React.FC<CapturedStillsViewProps> = ({
  t,
  stills,
  hasVideo,
  onCaptureCurrentFrame,
  onDeleteStill,
  onClearAllStills,
  onGoToStudio,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const downloadStill = (still: CapturedStill) => {
    const a = document.createElement('a');
    const safeSlug =
      still.clipTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'frame';
    a.href = still.dataUrl;
    a.download = `${safeSlug}-${formatTimecode(still.timestamp).replace(':', '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const copyBlogMarkdown = async (still: CapturedStill) => {
    const safeSlug =
      still.clipTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'frame';
    const md = `![${still.clipTitle} at ${formatTimecode(still.timestamp)}](${safeSlug}.png)`;
    try {
      await navigator.clipboard.writeText(md);
      setCopiedId(still.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{t.capturedStillsTitle}</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            {t.capturedStillsSubtitle} Stored only in your browser memory for this session—never uploaded or saved to any database.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {stills.length > 0 && (
            <button
              type="button"
              onClick={onClearAllStills}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C28] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-red-500/40 hover:text-red-300 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All</span>
            </button>
          )}
          {hasVideo && (
            <button
              type="button"
              onClick={onCaptureCurrentFrame}
              className="inline-flex items-center gap-2 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] whitespace-nowrap"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{t.captureFrame}</span>
            </button>
          )}
        </div>
      </div>

      {stills.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#131720] px-6 py-16 text-center">
          <Camera className="h-8 w-8 text-[#64748B]" />
          <h2 className="mt-4 text-base font-semibold text-white">{t.noFramesYet}</h2>
          <p className="mt-1.5 max-w-md text-sm text-[#94A3B8]">
            Scrub to any sharp expression or visual reveal in the Studio and click Capture Frame to
            save a crisp still with your active crop, color grade, and headline overlay.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="mt-5 rounded-lg border border-white/15 bg-[#171C28] px-4 py-2 text-xs font-medium text-white hover:border-white/30"
          >
            Open Studio Timeline
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {stills.map((still) => (
            <article
              key={still.id}
              className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#131720]"
            >
              <div className="relative flex aspect-video items-center justify-center bg-[#0B0D12] p-3">
                <img
                  src={still.dataUrl}
                  alt={`${still.clipTitle} captured at ${formatTimecode(still.timestamp)}`}
                  className="max-h-full max-w-full rounded object-contain shadow-lg"
                />
              </div>

              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-white">{still.clipTitle}</h3>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#94A3B8]">
                      {formatTimecode(still.timestamp)} · {still.aspectRatio} · {still.width}×
                      {still.height}
                      {still.autoCaptured && (
                        <span className="font-sans text-[#A3F01C]"> · AI Auto-Captured</span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteStill(still.id)}
                    aria-label="Delete captured still"
                    className="rounded p-1 text-[#64748B] hover:bg-white/10 hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadStill(still)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#E2E8F0]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t.downloadPng}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyBlogMarkdown(still)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#171C28] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-white/25"
                  >
                    {copiedId === still.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedId === still.id ? 'Copied' : 'Blog MD'}</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
