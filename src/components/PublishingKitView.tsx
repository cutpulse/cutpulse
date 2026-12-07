import React, { useState } from 'react';
import { Copy, Check, RefreshCw, Sparkles, ArrowUpRight, Lock } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { PlatformPublishingKit, VideoClip } from '../types';
import { formatDurationCompact, formatTimecode } from '../utils/videoEngine';
import { buildLocalPublishingKit } from '../utils/localClipEngine';
import {
  AI_DAILY_LIMIT,
  AI_SESSION_LIMIT,
  getAiQuotaStatus,
  recordAiUsage,
} from '../utils/guardrails';
import { getAuthBearerHeaders } from '../utils/admin';

import type { UIStrings } from '../i18n/translations';

interface PublishingKitViewProps {
  t: UIStrings;
  aiLanguage: string;
  authUser: User | null;
  isDeveloper?: boolean;
  clips: VideoClip[];
  activeClip: VideoClip | null;
  onSelectClip: (clipId: string) => void;
  onUpdatePublishingKit: (clipId: string, kit: PlatformPublishingKit) => void;
  onApplyHookToVideo: (clipId: string, hookText: string) => void;
  onRequireSignIn: () => void;
  onGoToStudio: () => void;
}

const TONE_OPTIONS = [
  'Sharp & Editorial',
  'High-Energy Viral',
  'Educational & Clear',
  'Conversational',
];

export const PublishingKitView: React.FC<PublishingKitViewProps> = ({
  t,
  aiLanguage,
  authUser,
  isDeveloper = false,
  clips,
  activeClip,
  onSelectClip,
  onUpdatePublishingKit,
  onApplyHookToVideo,
  onRequireSignIn,
  onGoToStudio,
}) => {
  const [tone, setTone] = useState(TONE_OPTIONS[0]);
  const [brandContext, setBrandContext] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quota, setQuota] = useState(() => getAiQuotaStatus());

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleRegenerate = async () => {
    if (!activeClip || isGenerating) return;
    setNotice(null);
    const transcript = activeClip.captions.map((c) => c.text).join(' ');
    const clipDuration = activeClip.endTime - activeClip.startTime;

    const applyLocalFallback = (reason: string) => {
      const localKit = buildLocalPublishingKit({
        title: activeClip.title,
        summary: activeClip.summary,
        transcript,
        duration: clipDuration,
        tone,
        brandContext,
      });
      onUpdatePublishingKit(activeClip.id, localKit);
      setNotice(reason);
    };

    // Require Firebase sign-in before invoking optional AI API (visitors still get instant local copy)
    if (!authUser) {
      applyLocalFallback(
        'Generated clean local copy in your browser. Sign in to unlock optional AI copy rewrites.'
      );
      return;
    }

    // Enforce per-session & daily AI quota cap cleanly for regular users (bypassed for Developer/Admin)
    if (!isDeveloper) {
      const currentQuota = getAiQuotaStatus();
      setQuota(currentQuota);
      if (!currentQuota.allowed) {
        applyLocalFallback(
          currentQuota.reason ||
            'Optional AI copy limit reached — generated clean local copy instead.'
        );
        return;
      }
    }

    setIsGenerating(true);
    try {
      const authHeaders = await getAuthBearerHeaders(authUser);
      const res = await fetch('/api/generate-copy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          title: activeClip.title,
          summary: activeClip.summary,
          transcript,
          duration: clipDuration,
          tone,
          brandContext,
          language: aiLanguage,
        }),
      });
      const data = (await res.json()) as {
        publishingKit?: PlatformPublishingKit;
        fallbackUsed?: boolean;
        notice?: string;
        error?: string;
      };

      if (res.ok && data.publishingKit) {
        onUpdatePublishingKit(activeClip.id, data.publishingKit);
        if (!data.fallbackUsed && !isDeveloper) {
          setQuota(recordAiUsage());
        } else if (data.notice) {
          setNotice(data.notice);
        }
        return;
      }

      const isRateLimited =
        res.status === 429 ||
        res.status === 503 ||
        /rate limit|quota|resource_exhausted/i.test(data.error || '');
      applyLocalFallback(
        isRateLimited
          ? 'Optional AI copy hit a rate limit — generated clean local copy instead so you can keep editing.'
          : 'Optional AI copy is currently unavailable — generated clean local copy instead.'
      );
    } catch {
      applyLocalFallback(
        'Optional AI copy is offline right now — generated clean local copy in your browser instead.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  if (!activeClip) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-20 text-center">
        <h2 className="text-xl font-semibold text-white">{t.publishingKitEmpty}</h2>
        <p className="mt-2 text-sm text-[#94A3B8]">
          Upload a video and select a moment in the Studio to generate tailored copy for TikTok,
          Instagram Reels, YouTube, and your blog.
        </p>
        <button
          type="button"
          onClick={onGoToStudio}
          className="mt-5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-[#B8FF2C]"
        >
          Return to Studio
        </button>
      </div>
    );
  }

  const kit = activeClip.publishingKit;
  const slug = activeClip.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'clip';

  const blogMarkdown = kit
    ? `### ${kit.blog.headline}\n\n${kit.blog.summaryParagraph}\n\n> "${kit.blog.pullQuote}"\n\n<video controls playsinline poster="${slug}-cover.png" width="100%">\n  <source src="${slug}.mp4" type="video/mp4" />\n</video>\n\n*${kit.blog.altText}*`
    : '';

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-6 sm:py-8">
      {/* Header & Clip Switcher */}
      <div className="flex flex-col gap-5 border-b border-white/[0.08] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-mono tabular-nums text-[#94A3B8]">
            {formatTimecode(activeClip.startTime)}–{formatTimecode(activeClip.endTime)} ·{' '}
            {formatDurationCompact(activeClip.endTime - activeClip.startTime)} ·{' '}
            {activeClip.style.aspectRatio}
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white">
            {activeClip.title}
          </h1>
          {activeClip.summary && (
            <p className="mt-1.5 max-w-2xl text-sm text-[#94A3B8]">{activeClip.summary}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="kit-clip-select" className="text-xs text-[#94A3B8]">
            Active clip
          </label>
          <select
            id="kit-clip-select"
            value={activeClip.id}
            onChange={(e) => onSelectClip(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#131720] px-3 py-2 text-xs font-medium text-white focus:border-[#E85D2A] focus:outline-none"
          >
            {clips.map((c, idx) => (
              <option key={c.id} value={c.id}>
                {String(idx + 1).padStart(2, '0')}. {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* AI Copy Controls Bar */}
      <div className="mt-6 flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#131720] p-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-1.5">
          {TONE_OPTIONS.map((toneOpt) => (
            <button
              key={toneOpt}
              type="button"
              onClick={() => setTone(toneOpt)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tone === toneOpt
                  ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                  : 'border-white/10 bg-[#0B0D12] text-[#94A3B8] hover:text-white'
              }`}
            >
              {toneOpt}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={brandContext}
          onChange={(e) => setBrandContext(e.target.value)}
          placeholder="Optional channel or blog voice note (e.g. Indie SaaS founder newsletter)"
          className="flex-1 rounded-md border border-white/10 bg-[#0B0D12] px-3 py-1.5 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
        />

        <div className="flex items-center gap-2 shrink-0">
          {!authUser && (
            <button
              type="button"
              onClick={onRequireSignIn}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-3 py-2 text-xs font-medium text-[#E9D5FF] transition-colors hover:bg-[#8B5CF6]/25 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Sign in for AI</span>
            </button>
          )}
          <button
            type="button"
            disabled={isGenerating}
            onClick={handleRegenerate}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>
              {!authUser
                ? 'Generate Local Copy'
                : kit
                  ? t.regenerateCopy
                  : t.generatePublishingKit}
            </span>
          </button>
        </div>
      </div>

      {/* Quiet Optional AI Quota Status */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
        <span>
          {isDeveloper
            ? 'Developer Bypass active · Unlimited AI copy rewrites unlocked'
            : authUser
              ? `Optional AI rewrites remaining: ${quota.sessionRemaining}/${AI_SESSION_LIMIT} this session · ${quota.dailyRemaining}/${AI_DAILY_LIMIT} today`
              : 'Core local copy templates work free without sign-in. Sign in to use optional AI rewrites.'}
        </span>
        <span className="text-[#64748B]">Local video clipping, stills &amp; exports are always unlimited</span>
      </div>

      {notice && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          {notice}
        </div>
      )}

      {/* Channel Publishing Grid */}
      {!kit ? (
        <div className="mt-8 rounded-xl border border-white/[0.08] bg-[#131720] px-6 py-14 text-center">
          <p className="text-sm font-medium text-white">
            Generate platform-specific copy for this custom clip
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Click &ldquo;Generate Publishing Kit&rdquo; above to write tailored hooks, captions, SEO
            titles, and blog embed snippets from your clip captions.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* 1. TikTok */}
          <section className="rounded-xl border border-white/[0.08] bg-[#131720] p-6">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-white">TikTok</h2>
                <p className="text-xs text-[#94A3B8]">9:16 Vertical · Fast-hook pacing</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'tiktok',
                    `${kit.tiktok.caption}\n\n${kit.tiktok.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#171C28] px-3 py-1.5 text-xs font-medium text-white hover:border-white/25"
              >
                {copiedKey === 'tiktok' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'tiktok' ? 'Copied' : 'Copy Post'}</span>
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#94A3B8]">On-Screen Hook Overlay</span>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyHookToVideo(activeClip.id, kit.tiktok.hookOverlay);
                      onGoToStudio();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#E85D2A] hover:underline"
                  >
                    <span>Apply to Video</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
                <p className="mt-1 font-semibold text-white">{kit.tiktok.hookOverlay}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Caption</span>
                <p className="mt-1 leading-relaxed text-[#E2E8F0]">{kit.tiktok.caption}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Hashtags</span>
                <p className="mt-1 font-mono text-xs text-[#94A3B8]">
                  {kit.tiktok.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}
                </p>
              </div>

              <div className="border-t border-white/[0.06] pt-3 text-xs text-[#94A3B8]">
                <strong className="font-medium text-[#CBD5E1]">Pacing note:</strong> {kit.tiktok.pacingTip}
              </div>
            </div>
          </section>

          {/* 2. Instagram Reels */}
          <section className="rounded-xl border border-white/[0.08] bg-[#131720] p-6">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-white">Instagram Reels</h2>
                <p className="text-xs text-[#94A3B8]">9:16 Reels · 4:5 Feed preview</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'instagram',
                    `${kit.instagram.caption}\n\n${kit.instagram.cta}\n\n${kit.instagram.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#171C28] px-3 py-1.5 text-xs font-medium text-white hover:border-white/25"
              >
                {copiedKey === 'instagram' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'instagram' ? 'Copied' : 'Copy Post'}</span>
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#94A3B8]">Reels Cover Title</span>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyHookToVideo(activeClip.id, kit.instagram.coverTitle);
                      onGoToStudio();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#E85D2A] hover:underline"
                  >
                    <span>Apply as Banner</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
                <p className="mt-1 font-semibold text-white">{kit.instagram.coverTitle}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Caption</span>
                <p className="mt-1 leading-relaxed text-[#E2E8F0]">{kit.instagram.caption}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Call to Action</span>
                <p className="mt-1 text-[#CBD5E1]">{kit.instagram.cta}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Hashtags</span>
                <p className="mt-1 font-mono text-xs text-[#94A3B8]">
                  {kit.instagram.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}
                </p>
              </div>
            </div>
          </section>

          {/* 3. YouTube Shorts / Highlight */}
          <section className="rounded-xl border border-white/[0.08] bg-[#131720] p-6">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-white">YouTube Shorts & Highlights</h2>
                <p className="text-xs text-[#94A3B8]">9:16 Shorts · 16:9 Channel Highlight</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'youtube',
                    `${kit.youtube.title}\n\n${kit.youtube.description}\n\nTags: ${kit.youtube.tags.join(', ')}`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#171C28] px-3 py-1.5 text-xs font-medium text-white hover:border-white/25"
              >
                {copiedKey === 'youtube' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'youtube' ? 'Copied' : 'Copy Metadata'}</span>
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div>
                <span className="text-xs text-[#94A3B8]">Title</span>
                <p className="mt-1 font-semibold text-white">{kit.youtube.title}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Description</span>
                <p className="mt-1 leading-relaxed text-[#E2E8F0]">{kit.youtube.description}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Search Tags</span>
                <p className="mt-1 font-mono text-xs text-[#94A3B8]">
                  {kit.youtube.tags.join(' · ')}
                </p>
              </div>
            </div>
          </section>

          {/* 4. Blog Embed & Editorial Copy */}
          <section className="rounded-xl border border-white/[0.08] bg-[#131720] p-6">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-white">Blog Article Embed</h2>
                <p className="text-xs text-[#94A3B8]">Markdown · WordPress · Ghost · Substack</p>
              </div>
              <button
                type="button"
                onClick={() => copyText('blog', blogMarkdown)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#171C28] px-3 py-1.5 text-xs font-medium text-white hover:border-white/25"
              >
                {copiedKey === 'blog' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'blog' ? 'Copied' : 'Copy Markdown'}</span>
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div>
                <span className="text-xs text-[#94A3B8]">Subheading</span>
                <p className="mt-1 font-semibold text-white">{kit.blog.headline}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Pull Quote</span>
                <p className="mt-1 italic text-[#F8FAFC]">&ldquo;{kit.blog.pullQuote}&rdquo;</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Editorial Context</span>
                <p className="mt-1 leading-relaxed text-[#E2E8F0]">{kit.blog.summaryParagraph}</p>
              </div>

              <div>
                <span className="text-xs text-[#94A3B8]">Ready-to-Paste Embed Snippet</span>
                <pre className="mt-1.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0D12] p-3 font-mono text-[11px] leading-relaxed text-[#CBD5E1]">
                  {blogMarkdown}
                </pre>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
