import React, { useRef, useState } from 'react';
import {
  Film,
  Upload,
  Clapperboard,
  Sparkles,
  ArrowRight,
  Globe,
  Clock,
  Layers,
  Link2,
  Loader2,
  Smartphone,
  Type,
  VolumeX,
} from 'lucide-react';
import type { AutoEditOptions, PlatformTarget } from '../types';
import { SUPPORTED_LANGUAGES, type UIStrings } from '../i18n/translations';
import { CutPulseLogo } from './CutPulseLogo';
import studioPreviewImg from '../assets/images/studio_preview_frame_1796163012233.jpg';

const STUDIO_PREVIEW_IMG = studioPreviewImg;

interface StudioIntakeProps {
  t: UIStrings;
  languageCode: string;
  customLanguage: string;
  onLanguageCodeChange: (code: string) => void;
  onCustomLanguageChange: (val: string) => void;
  focusPrompt: string;
  onFocusPromptChange: (val: string) => void;
  selectedPlatforms: PlatformTarget[];
  onTogglePlatform: (platform: PlatformTarget) => void;
  clipCount: number;
  onClipCountChange: (count: number) => void;
  minClipDuration: number;
  maxClipDuration: number;
  onMinClipDurationChange: (sec: number) => void;
  onMaxClipDurationChange: (sec: number) => void;
  autoEditOptions: AutoEditOptions;
  onChangeAutoEditOptions: (next: AutoEditOptions) => void;
  onSelectVideoFile: (file: File) => void;
  onLoadVideoUrl: (url: string) => Promise<void> | void;
  isLoadingUrl: boolean;
  onGenerateDemoVideo: () => void;
  demoProgress: number | null;
  errorMessage: string | null;
  isDeveloper?: boolean;
}

const PLATFORMS: Array<{ id: PlatformTarget; label: string }> = [
  { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram Reels' },
  { id: 'youtube', label: 'YouTube Shorts' },
  { id: 'blog', label: 'Blog Embed' },
];

const DURATION_PRESETS: Array<{ label: string; min: number; max: number }> = [
  { label: '5–15s', min: 5, max: 15 },
  { label: '15–30s', min: 15, max: 30 },
  { label: '30–60s', min: 30, max: 60 },
  { label: '60–90s', min: 60, max: 90 },
];

export const StudioIntake: React.FC<StudioIntakeProps> = ({
  t,
  languageCode,
  customLanguage,
  onLanguageCodeChange,
  onCustomLanguageChange,
  focusPrompt,
  onFocusPromptChange,
  selectedPlatforms,
  onTogglePlatform,
  clipCount,
  onClipCountChange,
  minClipDuration,
  maxClipDuration,
  onMinClipDurationChange,
  onMaxClipDurationChange,
  autoEditOptions,
  onChangeAutoEditOptions,
  onSelectVideoFile,
  onLoadVideoUrl,
  isLoadingUrl,
  onGenerateDemoVideo,
  demoProgress,
  errorMessage,
  isDeveloper = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [videoUrlInput, setVideoUrlInput] = useState('');

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onSelectVideoFile(files[0]);
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = videoUrlInput.trim();
    if (!cleaned || isLoadingUrl) return;
    void onLoadVideoUrl(cleaned);
  };

  return (
    <div className="mx-auto w-full max-w-[1360px] px-4 py-4 sm:px-6 sm:py-8 lg:py-10">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-stretch lg:gap-10">
        {/* Left Column: Upload & Link Loader First at Top + Clip Setup */}
        <div className="flex min-w-0 flex-col justify-between lg:col-span-6">
          <div className="min-w-0">
            {/* Primary Top Video Upload Dropzone (immediately visible at top on Android & desktop) */}
            <div
              data-tour="upload-zone"
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 sm:px-6 sm:py-7 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3F01C] ${
                isDragging
                  ? 'border-[#A3F01C] bg-[#A3F01C]/10'
                  : 'border-white/15 bg-[#131720] hover:border-[#A3F01C]/50 hover:bg-[#171C28]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/x-matroska,video/ogg"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#A3F01C]/15 text-[#A3F01C]">
                <Upload className="h-5 w-5" />
              </div>
              <p className="mt-2.5 text-sm font-semibold text-white">{t.dropzoneTitle}</p>
              <p className="mt-1 text-xs text-[#94A3B8]">{t.dropzoneHint}</p>
            </div>

            {/* Paste Direct Video Link Bar (right at the top below upload) */}
            <form onSubmit={handleUrlSubmit} className="mt-3 flex w-full min-w-0 items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8B5CF6]" />
                <input
                  type="url"
                  value={videoUrlInput}
                  onChange={(e) => setVideoUrlInput(e.target.value)}
                  placeholder="Paste HTTPS video link (.mp4, .webm, .mov)"
                  aria-label="Paste a direct video link"
                  className="w-full min-w-0 rounded-lg border border-white/10 bg-[#131720] py-2 pl-9 pr-3 text-xs text-white placeholder-[#64748B] transition-colors focus:border-[#A3F01C] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!videoUrlInput.trim() || isLoadingUrl}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#171C28] px-3 sm:px-3.5 text-xs font-semibold text-white transition-colors hover:border-[#A3F01C]/60 hover:text-[#A3F01C] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isLoadingUrl ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A3F01C]" />
                    <span>Loading...</span>
                  </>
                ) : (
                  <span>Load Link</span>
                )}
              </button>
            </form>

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
              >
                {errorMessage}
              </div>
            )}

            {/* Compact Studio Headline Below Upload Controls */}
            <div className="mt-5">
              <p className="text-xs font-medium tracking-wide text-[#94A3B8]">
                {t.heroKicker}
              </p>
              <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-4xl leading-[1.12]">
                {t.heroTitle}
              </h1>
              <p className="mt-2 max-w-xl text-xs sm:text-sm leading-relaxed text-[#94A3B8]">
                {t.heroSubtitle}
              </p>
            </div>

            {/* Custom Clip Setup: Count, Exact Length & Language */}
            <div
              data-tour="clips-quality"
              className="mt-6 space-y-5 border-t border-white/[0.08] pt-5"
            >
              {/* Row 1: Number of Clips & Clip Length */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                {/* Number of Clips Control */}
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="intake-clip-count"
                      className="flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]"
                    >
                      <Layers className="h-3.5 w-3.5 text-[#A3F01C]" />
                      <span>{t.clipCountLabel}</span>
                    </label>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#A3F01C]">
                      {isDeveloper ? `${clipCount} · Unlimited` : `${clipCount} / 20 max`}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-white/10 bg-[#131720] p-0.5">
                      {[2, 4, 6, 8, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => onClipCountChange(n)}
                          className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                            clipCount === n
                              ? 'bg-[#A3F01C] text-[#0B0D12] font-semibold'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <input
                      id="intake-clip-count"
                      type="number"
                      min={1}
                      max={isDeveloper ? 100 : 20}
                      value={clipCount}
                      onChange={(e) => {
                        const raw = Number(e.target.value) || 1;
                        const v = isDeveloper ? Math.max(1, raw) : Math.max(1, Math.min(20, raw));
                        onClipCountChange(v);
                      }}
                      aria-label={
                        isDeveloper
                          ? 'Custom number of clips (unlimited in Developer Mode)'
                          : 'Custom number of clips (max 20 per batch)'
                      }
                      className="w-16 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 text-center font-mono text-xs tabular-nums text-white focus:border-[#A3F01C] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Clip Duration Control */}
                <div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]">
                      <Clock className="h-3.5 w-3.5 text-[#B44CFF]" />
                      <span>{t.clipLengthLabel}</span>
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#D580FF]">
                      {minClipDuration}s–{maxClipDuration}s
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {DURATION_PRESETS.map((preset) => {
                      const active =
                        minClipDuration === preset.min && maxClipDuration === preset.max;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            onMinClipDurationChange(preset.min);
                            onMaxClipDurationChange(preset.max);
                          }}
                          className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'border-[#B44CFF] bg-[#B44CFF]/20 text-white'
                              : 'border-white/10 bg-[#131720] text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1 text-[11px] text-[#94A3B8]">
                      <span>{t.minSecLabel}</span>
                      <input
                        type="number"
                        min={2}
                        max={isDeveloper ? 3600 : 180}
                        value={minClipDuration}
                        onChange={(e) => {
                          const maxAllowedMin = isDeveloper ? 3600 : 180;
                          const maxAllowedMax = isDeveloper ? 7200 : 300;
                          const nextMin = Math.max(
                            2,
                            Math.min(maxAllowedMin, Number(e.target.value) || 2)
                          );
                          onMinClipDurationChange(nextMin);
                          if (maxClipDuration <= nextMin) {
                            onMaxClipDurationChange(Math.min(maxAllowedMax, nextMin + 5));
                          }
                        }}
                        className="w-12 bg-transparent text-right font-mono text-xs tabular-nums text-white focus:outline-none"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1 text-[11px] text-[#94A3B8]">
                      <span>{t.maxSecLabel}</span>
                      <input
                        type="number"
                        min={3}
                        max={isDeveloper ? 7200 : 300}
                        value={maxClipDuration}
                        onChange={(e) => {
                          const maxAllowedMax = isDeveloper ? 7200 : 300;
                          const nextMax = Math.max(
                            minClipDuration + 1,
                            Math.min(maxAllowedMax, Number(e.target.value) || 15)
                          );
                          onMaxClipDurationChange(nextMax);
                        }}
                        className="w-12 bg-transparent text-right font-mono text-xs tabular-nums text-white focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Row 2: Language & Channels */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="intake-language-select"
                    className="flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]"
                  >
                    <Globe className="h-3.5 w-3.5 text-[#A3F01C]" />
                    <span>{t.languageLabel}</span>
                  </label>
                  <select
                    id="intake-language-select"
                    value={languageCode}
                    onChange={(e) => onLanguageCodeChange(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-white/10 bg-[#131720] px-3 py-2 text-xs font-medium text-white focus:border-[#A3F01C] focus:outline-none"
                  >
                    {SUPPORTED_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.nativeName} {lang.code !== 'en' && lang.code !== 'custom' ? `(${lang.englishName})` : ''}
                      </option>
                    ))}
                  </select>
                  {languageCode === 'custom' && (
                    <input
                      type="text"
                      value={customLanguage}
                      onChange={(e) => onCustomLanguageChange(e.target.value)}
                      placeholder={t.customLanguagePlaceholder}
                      className="mt-2 w-full rounded-lg border border-white/10 bg-[#131720] px-3 py-1.5 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
                    />
                  )}
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#CBD5E1]">
                    {t.channelsLabel}
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {PLATFORMS.map((p) => {
                      const active = selectedPlatforms.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onTogglePlatform(p.id)}
                          className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'border-[#A3F01C] bg-[#A3F01C]/12 text-white'
                              : 'border-white/10 bg-[#131720] text-[#94A3B8] hover:border-white/20 hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Row 3: Optional AI Direction */}
              <div>
                <label
                  htmlFor="ai-focus-prompt"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  {t.focusLabel}
                </label>
                <input
                  id="ai-focus-prompt"
                  type="text"
                  value={focusPrompt}
                  onChange={(e) => onFocusPromptChange(e.target.value)}
                  placeholder={t.focusPlaceholder}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#131720] px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] transition-colors focus:border-[#A3F01C] focus:outline-none"
                />
              </div>

              {/* Row 4: Automated 70% Editing Pipeline Controls */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]">
                    <Sparkles className="h-3.5 w-3.5 text-[#A3F01C]" />
                    <span>Automated Clip Editing</span>
                  </span>
                  <span className="text-[11px] text-[#94A3B8]">
                    Editable anytime in Studio
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    aria-pressed={autoEditOptions.autoReframe916}
                    onClick={() =>
                      onChangeAutoEditOptions({
                        ...autoEditOptions,
                        autoReframe916: !autoEditOptions.autoReframe916,
                      })
                    }
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      autoEditOptions.autoReframe916
                        ? 'border-[#A3F01C]/60 bg-[#A3F01C]/10 text-white'
                        : 'border-white/10 bg-[#131720] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Smartphone
                      className={`h-3.5 w-3.5 shrink-0 ${
                        autoEditOptions.autoReframe916 ? 'text-[#A3F01C]' : 'text-[#64748B]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold leading-tight">9:16 Reframe</p>
                      <p className="truncate text-[10px] text-[#94A3B8]">Center speaker</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={autoEditOptions.animatedCaptions}
                    onClick={() =>
                      onChangeAutoEditOptions({
                        ...autoEditOptions,
                        animatedCaptions: !autoEditOptions.animatedCaptions,
                      })
                    }
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      autoEditOptions.animatedCaptions
                        ? 'border-[#8B5CF6]/70 bg-[#8B5CF6]/15 text-white'
                        : 'border-white/10 bg-[#131720] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Type
                      className={`h-3.5 w-3.5 shrink-0 ${
                        autoEditOptions.animatedCaptions ? 'text-[#C4B5FD]' : 'text-[#64748B]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold leading-tight">Word Captions</p>
                      <p className="truncate text-[10px] text-[#94A3B8]">Kinetic highlights</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={autoEditOptions.trimDeadAir}
                    onClick={() =>
                      onChangeAutoEditOptions({
                        ...autoEditOptions,
                        trimDeadAir: !autoEditOptions.trimDeadAir,
                      })
                    }
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      autoEditOptions.trimDeadAir
                        ? 'border-[#A3F01C]/60 bg-[#A3F01C]/10 text-white'
                        : 'border-white/10 bg-[#131720] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <VolumeX
                      className={`h-3.5 w-3.5 shrink-0 ${
                        autoEditOptions.trimDeadAir ? 'text-[#A3F01C]' : 'text-[#64748B]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold leading-tight">Trim Dead Air</p>
                      <p className="truncate text-[10px] text-[#94A3B8]">Cut silent gaps</p>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Secondary Action: Demo Reel */}
          <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
            <div className="text-xs text-[#94A3B8]">{t.demoHint}</div>
            <button
              type="button"
              disabled={demoProgress !== null}
              onClick={onGenerateDemoVideo}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#171C28] px-4 py-2 text-xs font-medium text-white transition-colors hover:border-[#A3F01C]/50 hover:bg-[#1E2534] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Clapperboard className="h-3.5 w-3.5 text-[#A3F01C]" />
              {demoProgress !== null ? (
                <span className="font-mono tabular-nums">
                  {t.buildingReel} {demoProgress}%
                </span>
              ) : (
                <>
                  <span>{t.demoButton}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right Column: Editorial Studio Visual Preview with CutPulse Emblem */}
        <div className="flex min-w-0 flex-col lg:col-span-6">
          <div className="relative flex-1 overflow-hidden rounded-xl border border-white/[0.08] bg-[#131720] min-h-[300px] sm:min-h-[420px]">
            {!imgFailed ? (
              <img
                src={STUDIO_PREVIEW_IMG}
                alt="Creator speaking into a broadcast microphone in a studio"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#161B26] to-[#0B0D12] p-8 text-center">
                <Film className="h-10 w-10 text-[#64748B]" />
                <p className="mt-3 text-sm font-medium text-[#CBD5E1]">CutPulse Studio Monitor</p>
              </div>
            )}

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D12]/92 via-[#0B0D12]/25 to-[#0B0D12]/50" />

            {/* Top Brand Emblem Overlay */}
            <div className="pointer-events-none absolute top-5 left-5">
              <CutPulseLogo variant="navbar" />
            </div>

            {/* Full-Screen Preview Caption Overlay */}
            <div className="pointer-events-none absolute inset-x-6 top-5 flex justify-end">
              <span className="font-mono text-[11px] font-medium text-[#A3F01C] tabular-nums">
                {autoEditOptions.autoReframe916 ? '9:16 Auto-Reframe' : 'Original Ratio'} · {clipCount}× ({minClipDuration}–{maxClipDuration}s)
              </span>
            </div>
            <div className="pointer-events-none absolute inset-x-8 bottom-36 text-center">
              <span className="inline-block rounded bg-[#9333EA] px-2.5 py-0.5 text-sm font-bold text-white shadow">
                Hook 94 · Energy 91
              </span>
              <span className="ml-1.5 text-sm font-bold text-white drop-shadow">
                auto-cut & ready to refine.
              </span>
            </div>

            {/* Bottom 4-Stage Hybrid Clipper Strip */}
            <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
              <div className="grid grid-cols-2 gap-3.5 border-t border-white/15 pt-4 text-left sm:grid-cols-4">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span className="font-mono text-[10px] text-[#A3F01C]">01</span>
                    <span>Input & Scan</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#CBD5E1]/80">
                    Upload or link video for local audio & visual analysis.
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span className="font-mono text-[10px] text-[#B44CFF]">02</span>
                    <span>Viral Scoring</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#CBD5E1]/80">
                    Ranks hook, emotion, retention & energy per highlight.
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span className="font-mono text-[10px] text-[#A3F01C]">03</span>
                    <span>Auto-Edit 9:16</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#CBD5E1]/80">
                    Centers speakers, adds word captions & trims dead air.
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span className="font-mono text-[10px] text-[#B44CFF]">04</span>
                    <span>Refine & Post</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#CBD5E1]/80">
                    Fine-tune cuts & captions, then export to Shorts or Reels.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
