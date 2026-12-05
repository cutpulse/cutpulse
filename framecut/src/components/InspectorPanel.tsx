import React, { useRef, useState } from 'react';
import {
  Crop,
  Type,
  Sliders,
  Download,
  Camera,
  FileText,
  RotateCcw,
  RotateCw,
  FlipHorizontal,
  FlipVertical,
  CopyCheck,
  X,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Sparkles,
  Volume2,
  VolumeX,
  Music,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ASPECT_RATIO_DIMENSIONS,
  EXPORT_QUALITY_PRESETS,
  getAspectDimensions,
  type AspectRatioKey,
  type CaptionAlignment,
  type CaptionFontFamily,
  type CaptionPosition,
  type CaptionStyleKey,
  type ClipStyleSettings,
  type ColorGradeKey,
  type ExportFormatKey,
  type ExportFps,
  type ExportQualityKey,
  type FitMode,
  type MusicTrackMeta,
  type RotationDegrees,
  type TextOverlayItem,
  type VideoClip,
  type WatermarkPosition,
} from '../types';
import type { UIStrings } from '../i18n/translations';

import { getMemorySafetyTip } from '../utils/guardrails';
import { buildWordTimestampsForText } from '../utils/localClipEngine';

type InspectorTab = 'frame' | 'captions' | 'audio' | 'look' | 'export';

interface InspectorPanelProps {
  t: UIStrings;
  clip: VideoClip | null;
  sourceWidth: number;
  sourceHeight: number;
  sourceSizeBytes?: number;
  musicTrack: MusicTrackMeta | null;
  exportQuality: ExportQualityKey;
  exportFps: ExportFps;
  exportFormat: ExportFormatKey;
  includeCutPulseWatermark: boolean;
  exportProgress: number | null;
  exportError: string | null;
  onSelectMusicFile: (file: File) => void;
  onRemoveMusicTrack: () => void;
  onChangeExportQuality: (q: ExportQualityKey) => void;
  onChangeExportFps: (fps: ExportFps) => void;
  onChangeExportFormat: (fmt: ExportFormatKey) => void;
  onToggleCutPulseWatermark: (include: boolean) => void;
  onUpdateClip: (clipId: string, updater: (prev: VideoClip) => VideoClip) => void;
  onApplyStyleToAll: (style: ClipStyleSettings) => void;
  onExportClip: (quality: ExportQualityKey, fps: ExportFps, format: ExportFormatKey) => void;
  onCancelExport: () => void;
  onCaptureFrame: (format: 'png' | 'jpeg') => void;
  onDownloadSrt: () => void;
  isDeveloper?: boolean;
}

const ASPECT_OPTIONS: AspectRatioKey[] = ['original', '9:16', '4:5', '1:1', '16:9'];

const CAPTION_STYLES: Array<{ id: CaptionStyleKey; label: string }> = [
  { id: 'kinetic', label: 'Kinetic' },
  { id: 'subtitle-bar', label: 'Subtitle Bar' },
  { id: 'boxed-pop', label: 'Boxed Pop' },
  { id: 'outline', label: 'Outline' },
  { id: 'editorial', label: 'Editorial' },
];

const FONT_FAMILIES: Array<{ id: CaptionFontFamily; label: string }> = [
  { id: 'modern', label: 'Modern' },
  { id: 'impact', label: 'Impact' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

const COLOR_GRADES: Array<{ id: ColorGradeKey; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'cinema', label: 'Cinema' },
  { id: 'crisp', label: 'Crisp' },
  { id: 'warm-film', label: 'Warm Film' },
  { id: 'cool-teal', label: 'Cool Teal' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'mono', label: 'Mono' },
];

const QUICK_EMOJIS = ['🔥', '⚡', '🎬', '💯', '🚀', '😱', '🏆', '✨'];
const TEXT_COLOR_SWATCHES = ['#FFFFFF', '#FEF08A', '#A3F01C', '#38BDF8', '#FB7185', '#0B0D12'];
const ACCENT_SWATCHES = ['#9333EA', '#A3F01C', '#E85D2A', '#2563EB', '#E11D48', '#0B0D12'];
const MATTE_SWATCHES = ['#0B0D12', '#171C28', '#1C1917', '#F8FAFC', '#1E293B'];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  t,
  clip,
  sourceWidth,
  sourceHeight,
  sourceSizeBytes,
  musicTrack,
  exportQuality,
  exportFps,
  exportFormat,
  includeCutPulseWatermark,
  exportProgress,
  exportError,
  onSelectMusicFile,
  onRemoveMusicTrack,
  onChangeExportQuality,
  onChangeExportFps,
  onChangeExportFormat,
  onToggleCutPulseWatermark,
  onUpdateClip,
  onApplyStyleToAll,
  onExportClip,
  onCancelExport,
  onCaptureFrame,
  onDownloadSrt,
  isDeveloper = false,
}) => {
  const [tab, setTab] = useState<InspectorTab>('frame');
  const [appliedAllNotice, setAppliedAllNotice] = useState(false);
  const musicInputRef = useRef<HTMLInputElement | null>(null);

  if (!clip) {
    return (
      <aside className="flex w-full flex-col border-t border-white/[0.08] bg-[#10131B] p-6 lg:w-[356px] lg:shrink-0 lg:border-l lg:border-t-0">
        <p className="text-sm font-medium text-[#94A3B8]">
          Select or create a clip to adjust framing, text overlays, audio mix, color grading, and
          export quality.
        </p>
      </aside>
    );
  }

  const updateStyle = (patch: Partial<ClipStyleSettings>) => {
    onUpdateClip(clip.id, (prev) => ({
      ...prev,
      style: { ...prev.style, ...patch },
    }));
  };

  const rotateBy = (delta: 90 | -90) => {
    const next = (((clip.style.rotation || 0) + delta + 360) % 360) as RotationDegrees;
    updateStyle({ rotation: next });
  };

  const applyAiAutoCrop = () => {
    if (!clip.autoCrop) return;
    updateStyle({
      fitMode: 'cover',
      panX: clip.autoCrop.panX,
      panY: clip.autoCrop.panY,
      zoom: clip.autoCrop.zoom,
    });
  };

  const addTextOverlay = (initialText = 'NEW TITLE', isEmoji = false) => {
    const newOverlay: TextOverlayItem = {
      id: `ov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: initialText,
      x: 50,
      y: isEmoji ? 22 : 30,
      startTime: clip.startTime,
      endTime: clip.endTime,
      fontSize: isEmoji ? 72 : 46,
      fontFamily: 'modern',
      color: '#FFFFFF',
      backgroundColor: isEmoji ? 'transparent' : '#0B0D12',
      bold: true,
      uppercase: !isEmoji,
    };
    updateStyle({
      textOverlays: [...(clip.style.textOverlays ?? []), newOverlay],
    });
  };

  const updateOverlay = (overlayId: string, patch: Partial<TextOverlayItem>) => {
    const current = clip.style.textOverlays ?? [];
    updateStyle({
      textOverlays: current.map((o) => (o.id === overlayId ? { ...o, ...patch } : o)),
    });
  };

  const deleteOverlay = (overlayId: string) => {
    const current = clip.style.textOverlays ?? [];
    updateStyle({
      textOverlays: current.filter((o) => o.id !== overlayId),
    });
  };

  const effW =
    clip.style.rotation === 90 || clip.style.rotation === 270 ? sourceHeight : sourceWidth;
  const effH =
    clip.style.rotation === 90 || clip.style.rotation === 270 ? sourceWidth : sourceHeight;
  const dims = getAspectDimensions(clip.style.aspectRatio, effW, effH);
  const qualityPreset = EXPORT_QUALITY_PRESETS[exportQuality] ?? EXPORT_QUALITY_PRESETS['1080p'];
  const outW = Math.max(256, Math.round((dims.width * qualityPreset.scale) / 2) * 2);
  const outH = Math.max(256, Math.round((dims.height * qualityPreset.scale) / 2) * 2);

  return (
    <aside className="flex w-full flex-col border-t border-white/[0.08] bg-[#10131B] lg:w-[356px] lg:shrink-0 lg:border-l lg:border-t-0">
      {/* Hidden standard file picker for background music */}
      <input
        ref={musicInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onSelectMusicFile(file);
          e.target.value = '';
        }}
      />

      {/* Editable Clip Title */}
      <div className="border-b border-white/[0.08] px-4 py-3">
        <label htmlFor="clip-title-input" className="sr-only">
          Clip title
        </label>
        <input
          id="clip-title-input"
          type="text"
          value={clip.title}
          onChange={(e) =>
            onUpdateClip(clip.id, (prev) => ({ ...prev, title: e.target.value }))
          }
          className="w-full bg-transparent text-sm font-semibold text-white placeholder-[#64748B] focus:outline-none"
          placeholder="Clip title"
        />
      </div>

      {/* 5-Tab Pro Inspector Navigation */}
      <div className="grid grid-cols-5 border-b border-white/[0.08] bg-[#0D1017] p-1">
        {(
          [
            { id: 'frame', label: t.tabFrame, icon: Crop },
            { id: 'captions', label: 'Text', icon: Type },
            { id: 'audio', label: 'Audio', icon: Volume2 },
            { id: 'look', label: t.tabLook, icon: Sliders },
            { id: 'export', label: t.tabExport, icon: Download },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                active ? 'bg-[#1C2230] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Inspector Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {tab === 'frame' && (
          <>
            {/* AI Moment Analysis Summary */}
            {clip.autoCrop && (
              <div className="rounded-lg border border-[#A3F01C]/25 bg-[#141925] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Sparkles className="h-3.5 w-3.5 text-[#A3F01C]" />
                    <span>AI Moment Insights</span>
                  </span>
                  {clip.style.fitMode === 'cover' ? (
                    <button
                      type="button"
                      onClick={() => updateStyle({ fitMode: 'blur', zoom: 1, panX: 0, panY: 0 })}
                      className="text-[11px] font-medium text-[#A3F01C] hover:underline whitespace-nowrap"
                    >
                      Restore Full Screen
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={applyAiAutoCrop}
                      className="text-[11px] font-medium text-[#94A3B8] hover:text-white hover:underline whitespace-nowrap"
                    >
                      Zoom to Subject
                    </button>
                  )}
                </div>
                {clip.autoCrop.characterFocus && (
                  <p className="text-xs text-[#CBD5E1]">
                    <span className="text-[#94A3B8]">Focus:</span> {clip.autoCrop.characterFocus}
                  </p>
                )}
                {clip.autoCrop.visualReason && (
                  <p className="text-xs text-[#CBD5E1]">
                    <span className="text-[#94A3B8]">Visuals:</span> {clip.autoCrop.visualReason}
                  </p>
                )}
              </div>
            )}

            {/* Aspect Ratio Selector */}
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">{t.aspectRatio}</span>
                <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                  {dims.width}×{dims.height}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {ASPECT_OPTIONS.map((ratio) => {
                  const info = ASPECT_RATIO_DIMENSIONS[ratio];
                  const active = clip.style.aspectRatio === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() =>
                        updateStyle(
                          clip.style.fitMode === 'cover'
                            ? { aspectRatio: ratio }
                            : { aspectRatio: ratio, zoom: 1, panX: 0, panY: 0 }
                        )
                      }
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        ratio === 'original' ? 'col-span-2' : ''
                      } ${
                        active
                          ? 'border-[#A3F01C] bg-[#A3F01C]/12 text-white'
                          : 'border-white/10 bg-[#151924] text-[#CBD5E1] hover:border-white/20'
                      }`}
                    >
                      <div className="font-mono text-xs font-semibold tabular-nums">
                        {ratio === 'original' ? 'Original (Match Source)' : ratio}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#94A3B8]">
                        {info.platforms}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rotate & Flip Transform Controls */}
            <div className="border-t border-white/[0.06] pt-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">Transform (Rotate & Flip)</span>
                <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                  {clip.style.rotation || 0}°
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => rotateBy(-90)}
                  className="flex items-center justify-center gap-1 rounded-md border border-white/10 bg-[#151924] py-2 text-xs text-[#CBD5E1] hover:border-white/25 hover:text-white"
                  title="Rotate 90° Left"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => rotateBy(90)}
                  className="flex items-center justify-center gap-1 rounded-md border border-white/10 bg-[#151924] py-2 text-xs text-[#CBD5E1] hover:border-white/25 hover:text-white"
                  title="Rotate 90° Right"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateStyle({ flipH: !clip.style.flipH })}
                  className={`flex items-center justify-center gap-1 rounded-md border py-2 text-xs transition-colors ${
                    clip.style.flipH
                      ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                      : 'border-white/10 bg-[#151924] text-[#CBD5E1] hover:text-white'
                  }`}
                  title="Flip Horizontally"
                >
                  <FlipHorizontal className="h-3.5 w-3.5" />
                  <span>Flip H</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateStyle({ flipV: !clip.style.flipV })}
                  className={`flex items-center justify-center gap-1 rounded-md border py-2 text-xs transition-colors ${
                    clip.style.flipV
                      ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                      : 'border-white/10 bg-[#151924] text-[#CBD5E1] hover:text-white'
                  }`}
                  title="Flip Vertically"
                >
                  <FlipVertical className="h-3.5 w-3.5" />
                  <span>Flip V</span>
                </button>
              </div>
            </div>

            {/* Fit / Backdrop Mode */}
            <div className="border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">{t.framingMode}</span>
                {clip.style.fitMode !== 'cover' && (
                  <span className="text-[11px] text-[#A3F01C]">Whole Screen</span>
                )}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-[#0B0D12] p-1">
                {(
                  [
                    { id: 'blur', label: 'Full Screen' },
                    { id: 'matte', label: 'Full Matte' },
                    { id: 'cover', label: 'Zoom Crop' },
                  ] as Array<{ id: FitMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() =>
                      updateStyle(
                        mode.id === 'cover'
                          ? { fitMode: mode.id }
                          : { fitMode: mode.id, zoom: 1, panX: 0, panY: 0 }
                      )
                    }
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      clip.style.fitMode === mode.id
                        ? 'bg-[#1E2534] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {clip.style.fitMode === 'matte' && (
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs text-[#94A3B8]">Backdrop color</span>
                  <div className="flex items-center gap-1.5">
                    {MATTE_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Set matte color ${hex}`}
                        onClick={() => updateStyle({ matteColor: hex })}
                        style={{ backgroundColor: hex }}
                        className={`h-5 w-5 rounded-full border ${
                          clip.style.matteColor === hex
                            ? 'border-[#A3F01C] ring-2 ring-[#A3F01C]/40'
                            : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Zoom & Pan Controls */}
            <div className="space-y-4 border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">Reframe Position</span>
                <button
                  type="button"
                  onClick={() =>
                    updateStyle({ zoom: 1, panX: 0, panY: 0, rotation: 0, flipH: false, flipV: false })
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#94A3B8]">
                  <span>Zoom</span>
                  <span className="font-mono tabular-nums text-white">
                    {clip.style.zoom.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2.2}
                  step={0.05}
                  value={clip.style.zoom}
                  onChange={(e) => updateStyle({ zoom: Number(e.target.value) })}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#94A3B8]">
                  <span>Horizontal Pan (X)</span>
                  <span className="font-mono tabular-nums text-white">{clip.style.panX}%</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  step={2}
                  value={clip.style.panX}
                  onChange={(e) => updateStyle({ panX: Number(e.target.value) })}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#94A3B8]">
                  <span>Vertical Pan (Y)</span>
                  <span className="font-mono tabular-nums text-white">{clip.style.panY}%</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  step={2}
                  value={clip.style.panY}
                  onChange={(e) => updateStyle({ panY: Number(e.target.value) })}
                  className="studio-slider mt-2 w-full"
                />
              </div>
            </div>

            {/* Batch Style Sync */}
            <div className="border-t border-white/[0.06] pt-5">
              <button
                type="button"
                onClick={() => {
                  onApplyStyleToAll(clip.style);
                  setAppliedAllNotice(true);
                  setTimeout(() => setAppliedAllNotice(false), 2000);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#171C28] px-3 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:border-white/25 hover:text-white"
              >
                <CopyCheck className="h-3.5 w-3.5 text-[#A3F01C]" />
                <span>{appliedAllNotice ? 'Applied style to all clips' : 'Apply Style to All Clips'}</span>
              </button>
            </div>
          </>
        )}

        {tab === 'captions' && (
          <>
            {/* Master Captions On / Off Toggle */}
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-[#151924] px-3.5 py-3">
              <div>
                <span className="block text-xs font-semibold text-white">Auto Captions</span>
                <span className="block text-[11px] text-[#94A3B8]">
                  Auto-proportioned to {clip.style.aspectRatio} frame
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={clip.style.showCaptions}
                onClick={() => updateStyle({ showCaptions: !clip.style.showCaptions })}
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  clip.style.showCaptions
                    ? 'border-[#A3F01C] bg-[#A3F01C] text-[#0B0D12]'
                    : 'border-white/15 bg-[#0B0D12] text-[#94A3B8] hover:text-white'
                }`}
              >
                {clip.style.showCaptions ? 'On' : 'Off'}
              </button>
            </div>

            {clip.style.showCaptions && (
              <>
                <div>
                  <span className="text-xs font-medium text-[#CBD5E1]">Caption Style</span>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {CAPTION_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => updateStyle({ captionStyle: st.id })}
                        className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          clip.style.captionStyle === st.id
                            ? 'border-[#A3F01C] bg-[#A3F01C]/12 text-white'
                            : 'border-white/10 bg-[#151924] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 border-t border-white/[0.06] pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#CBD5E1]">Font Family</span>
                    <button
                      type="button"
                      onClick={() => updateStyle({ captionUppercase: !clip.style.captionUppercase })}
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                        clip.style.captionUppercase
                          ? 'border-[#B44CFF] bg-[#B44CFF]/20 text-white'
                          : 'border-white/10 bg-[#0B0D12] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {clip.style.captionUppercase ? 'AA CAPS' : 'Aa Normal'}
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1 rounded-lg border border-white/10 bg-[#0B0D12] p-1">
                    {FONT_FAMILIES.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => updateStyle({ captionFontFamily: f.id })}
                        className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          clip.style.captionFontFamily === f.id
                            ? 'bg-[#1E2534] text-white'
                            : 'text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-white/[0.06] pt-5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#CBD5E1]">Size Proportion</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round((clip.style.captionScale || 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={clip.style.captionScale || 1}
                    onChange={(e) => updateStyle({ captionScale: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-3 border-t border-white/[0.06] pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#94A3B8]">Vertical Position</span>
                    <div className="inline-flex rounded-md border border-white/10 bg-[#0B0D12] p-0.5">
                      {(['top', 'center', 'bottom'] as CaptionPosition[]).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => updateStyle({ captionPosition: pos })}
                          className={`rounded px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                            clip.style.captionPosition === pos
                              ? 'bg-[#1E2534] text-white'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {pos}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#94A3B8]">Alignment</span>
                    <div className="inline-flex rounded-md border border-white/10 bg-[#0B0D12] p-0.5">
                      {(
                        [
                          { id: 'left', icon: AlignLeft },
                          { id: 'center', icon: AlignCenter },
                          { id: 'right', icon: AlignRight },
                        ] as Array<{
                          id: CaptionAlignment;
                          icon: React.ComponentType<{ className?: string }>;
                        }>
                      ).map((al) => {
                        const Icon = al.icon;
                        return (
                          <button
                            key={al.id}
                            type="button"
                            aria-label={`Align ${al.id}`}
                            onClick={() => updateStyle({ captionAlignment: al.id })}
                            className={`rounded px-2.5 py-1 transition-colors ${
                              (clip.style.captionAlignment || 'center') === al.id
                                ? 'bg-[#1E2534] text-white'
                                : 'text-[#94A3B8] hover:text-white'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-white/[0.06] pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#94A3B8]">Font Color</span>
                    <div className="flex items-center gap-1.5">
                      {TEXT_COLOR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Set font color ${hex}`}
                          onClick={() => updateStyle({ captionColor: hex })}
                          style={{ backgroundColor: hex }}
                          className={`h-5 w-5 rounded-full border ${
                            clip.style.captionColor.toUpperCase() === hex
                              ? 'border-[#A3F01C] ring-2 ring-[#A3F01C]/40'
                              : 'border-white/25'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#94A3B8]">Highlight Color</span>
                    <div className="flex items-center gap-1.5">
                      {ACCENT_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Set highlight color ${hex}`}
                          onClick={() => updateStyle({ captionAccentColor: hex })}
                          style={{ backgroundColor: hex }}
                          className={`h-5 w-5 rounded-full border ${
                            clip.style.captionAccentColor.toUpperCase() === hex
                              ? 'border-white ring-2 ring-white/40'
                              : 'border-white/25'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Word-Level Timed Caption Transcript Editor */}
                <div className="space-y-2.5 border-t border-white/[0.06] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#CBD5E1]">
                      Word-Timed Captions ({clip.captions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const lastEnd =
                          clip.captions.length > 0
                            ? clip.captions[clip.captions.length - 1].endTime
                            : clip.startTime;
                        const nextStart = Math.min(clip.endTime - 0.8, Number(lastEnd.toFixed(2)));
                        const nextEnd = Math.min(clip.endTime, Number((nextStart + 2.5).toFixed(2)));
                        const text = 'Add your spoken line here';
                        onUpdateClip(clip.id, (prev) => ({
                          ...prev,
                          captions: [
                            ...prev.captions,
                            {
                              id: `cap-${Date.now()}`,
                              startTime: Math.max(clip.startTime, nextStart),
                              endTime: Math.max(clip.startTime + 0.6, nextEnd),
                              text,
                              words: buildWordTimestampsForText(
                                text,
                                Math.max(clip.startTime, nextStart),
                                Math.max(clip.startTime + 0.6, nextEnd)
                              ),
                            },
                          ],
                        }));
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-[#8B5CF6]/45 bg-[#8B5CF6]/15 px-2 py-0.5 text-[11px] font-semibold text-[#E9D5FF] hover:bg-[#8B5CF6]/25"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Line</span>
                    </button>
                  </div>

                  {clip.captions.length === 0 ? (
                    <p className="text-[11px] text-[#64748B]">
                      No caption lines on this clip yet. Click &ldquo;Add Line&rdquo; to add animated word-synced subtitles.
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                      {clip.captions.map((seg, segIdx) => (
                        <div
                          key={seg.id}
                          className="rounded-lg border border-white/10 bg-[#0D1017] p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#94A3B8]">
                            <span>
                              #{segIdx + 1} · {seg.startTime.toFixed(1)}s–{seg.endTime.toFixed(1)}s
                            </span>
                            <button
                              type="button"
                              aria-label={`Delete caption line ${segIdx + 1}`}
                              onClick={() =>
                                onUpdateClip(clip.id, (prev) => ({
                                  ...prev,
                                  captions: prev.captions.filter((c) => c.id !== seg.id),
                                }))
                              }
                              className="text-[#64748B] hover:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={seg.text}
                            onChange={(e) => {
                              const nextText = e.target.value;
                              onUpdateClip(clip.id, (prev) => ({
                                ...prev,
                                captions: prev.captions.map((c) =>
                                  c.id === seg.id
                                    ? {
                                        ...c,
                                        text: nextText,
                                        words: buildWordTimestampsForText(
                                          nextText,
                                          c.startTime,
                                          c.endTime
                                        ),
                                      }
                                    : c
                                ),
                              }));
                            }}
                            placeholder="Type spoken words..."
                            className="w-full rounded border border-white/10 bg-[#151924] px-2 py-1 text-xs text-white focus:border-[#A3F01C] focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Hook Title Banner */}
            <div className="border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">Hook Headline Banner</span>
                <button
                  type="button"
                  onClick={() => updateStyle({ showHookBanner: !clip.style.showHookBanner })}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    clip.style.showHookBanner
                      ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                      : 'border-white/10 bg-[#151924] text-[#94A3B8]'
                  }`}
                >
                  {clip.style.showHookBanner ? 'Shown' : 'Hidden'}
                </button>
              </div>
              {clip.style.showHookBanner && (
                <input
                  type="text"
                  value={clip.style.hookText}
                  onChange={(e) => updateStyle({ hookText: e.target.value })}
                  placeholder="Enter punchy hook headline..."
                  className="mt-2.5 w-full rounded-md border border-white/10 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
                />
              )}
            </div>

            {/* Custom Timed Text & Emoji Overlays */}
            <div className="space-y-3 border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">
                  Text & Sticker Overlays ({(clip.style.textOverlays ?? []).length})
                </span>
                <button
                  type="button"
                  onClick={() => addTextOverlay('WATCH THIS', false)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#A3F01C]/40 bg-[#A3F01C]/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#A3F01C]/25"
                >
                  <Plus className="h-3 w-3 text-[#A3F01C]" />
                  <span>Add Text</span>
                </button>
              </div>

              {/* Quick Emoji Stickers */}
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => addTextOverlay(em, true)}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-white/10 bg-[#151924] text-sm transition-colors hover:border-[#A3F01C]/50 hover:bg-[#1D2434]"
                    title={`Add ${em} overlay`}
                  >
                    {em}
                  </button>
                ))}
              </div>

              {(clip.style.textOverlays ?? []).map((ov, idx) => (
                <div
                  key={ov.id}
                  className="space-y-2.5 rounded-lg border border-white/10 bg-[#0D1017] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[#94A3B8]">Layer {idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => deleteOverlay(ov.id)}
                      aria-label="Delete text overlay"
                      className="text-[#94A3B8] hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={ov.text}
                    onChange={(e) => updateOverlay(ov.id, { text: e.target.value })}
                    className="w-full rounded border border-white/10 bg-[#151924] px-2.5 py-1.5 text-xs text-white focus:border-[#A3F01C] focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-[#94A3B8]">
                    <div>
                      <div className="flex justify-between">
                        <span>X Pos</span>
                        <span className="font-mono text-white">{ov.x}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={90}
                        value={ov.x}
                        onChange={(e) => updateOverlay(ov.id, { x: Number(e.target.value) })}
                        className="studio-slider mt-1 w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between">
                        <span>Y Pos</span>
                        <span className="font-mono text-white">{ov.y}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={90}
                        value={ov.y}
                        onChange={(e) => updateOverlay(ov.id, { y: Number(e.target.value) })}
                        className="studio-slider mt-1 w-full"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#94A3B8]">Size {ov.fontSize}px</span>
                    <input
                      type="range"
                      min={20}
                      max={92}
                      value={ov.fontSize}
                      onChange={(e) => updateOverlay(ov.id, { fontSize: Number(e.target.value) })}
                      className="studio-slider w-28"
                    />
                    <div className="flex items-center gap-1">
                      {TEXT_COLOR_SWATCHES.slice(0, 4).map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => updateOverlay(ov.id, { color: hex })}
                          style={{ backgroundColor: hex }}
                          className={`h-4 w-4 rounded-full border ${
                            ov.color.toUpperCase() === hex ? 'border-[#A3F01C]' : 'border-white/25'
                          }`}
                        />
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          updateOverlay(ov.id, {
                            backgroundColor:
                              ov.backgroundColor === 'transparent' ? '#0B0D12' : 'transparent',
                          })
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          ov.backgroundColor !== 'transparent'
                            ? 'border-[#A3F01C]/50 bg-[#A3F01C]/15 text-white'
                            : 'border-white/10 text-[#94A3B8]'
                        }`}
                      >
                        Box
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'audio' && (
          <>
            {/* Original Clip Audio Mixer */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Original Video Audio</span>
                <button
                  type="button"
                  onClick={() => updateStyle({ muteAudio: !clip.style.muteAudio })}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    clip.style.muteAudio
                      ? 'border-red-500/50 bg-red-500/15 text-red-200'
                      : 'border-white/10 bg-[#151924] text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {clip.style.muteAudio ? (
                    <>
                      <VolumeX className="h-3 w-3" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3 w-3 text-[#A3F01C]" />
                      <span>Active</span>
                    </>
                  )}
                </button>
              </div>

              <div>
                <div className="flex justify-between text-xs text-[#94A3B8]">
                  <span>Clip Volume</span>
                  <span className="font-mono tabular-nums text-white">
                    {clip.style.muteAudio ? '0%' : `${clip.style.volume ?? 100}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={5}
                  disabled={clip.style.muteAudio}
                  value={clip.style.volume ?? 100}
                  onChange={(e) => updateStyle({ volume: Number(e.target.value) })}
                  className="studio-slider mt-2 w-full disabled:opacity-40"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs text-[#94A3B8]">
                    <span>Audio Fade In</span>
                    <span className="font-mono text-white">
                      {(clip.style.audioFadeIn ?? 0).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.2}
                    value={clip.style.audioFadeIn ?? 0}
                    onChange={(e) => updateStyle({ audioFadeIn: Number(e.target.value) })}
                    className="studio-slider mt-2 w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs text-[#94A3B8]">
                    <span>Audio Fade Out</span>
                    <span className="font-mono text-white">
                      {(clip.style.audioFadeOut ?? 0).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.2}
                    value={clip.style.audioFadeOut ?? 0}
                    onChange={(e) => updateStyle({ audioFadeOut: Number(e.target.value) })}
                    className="studio-slider mt-2 w-full"
                  />
                </div>
              </div>
            </div>

            {/* Background Music / Voiceover Track */}
            <div className="space-y-4 border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Music className="h-3.5 w-3.5 text-[#A3F01C]" />
                  <span className="text-xs font-semibold text-white">Background Music / Voice</span>
                </div>
                {musicTrack && (
                  <button
                    type="button"
                    onClick={onRemoveMusicTrack}
                    className="text-[11px] text-red-300 hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>

              {!musicTrack ? (
                <button
                  type="button"
                  onClick={() => musicInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-[#0D1017] px-4 py-5 text-center transition-colors hover:border-[#A3F01C]/50 hover:bg-[#131825]"
                >
                  <Upload className="h-4 w-4 text-[#A3F01C]" />
                  <span className="text-xs font-medium text-white">
                    Import Music or Voiceover
                  </span>
                  <span className="text-[11px] text-[#94A3B8]">
                    MP3, WAV, M4A, AAC, OGG · Mixed live & in export
                  </span>
                </button>
              ) : (
                <div className="space-y-3.5 rounded-lg border border-[#A3F01C]/25 bg-[#141925] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-white">{musicTrack.name}</p>
                    <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
                      {musicTrack.duration.toFixed(1)}s
                    </span>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-[#94A3B8]">
                      <span>Music Volume</span>
                      <span className="font-mono tabular-nums text-white">
                        {clip.style.musicVolume ?? 45}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      step={5}
                      value={clip.style.musicVolume ?? 45}
                      onChange={(e) => updateStyle({ musicVolume: Number(e.target.value) })}
                      className="studio-slider mt-2 w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-[#94A3B8]">
                      <span>Start Offset</span>
                      <span className="font-mono tabular-nums text-white">
                        {(clip.style.musicStartOffset ?? 0).toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, Math.floor(musicTrack.duration - 1))}
                      step={0.5}
                      value={clip.style.musicStartOffset ?? 0}
                      onChange={(e) => updateStyle({ musicStartOffset: Number(e.target.value) })}
                      className="studio-slider mt-2 w-full"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#94A3B8]">Loop Track</span>
                    <button
                      type="button"
                      onClick={() => updateStyle({ musicLoop: !(clip.style.musicLoop ?? true) })}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                        clip.style.musicLoop !== false
                          ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                          : 'border-white/10 bg-[#0B0D12] text-[#94A3B8]'
                      }`}
                    >
                      {clip.style.musicLoop !== false ? 'Loop On' : 'Play Once'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'look' && (
          <>
            {/* 8 Color Grading Presets */}
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">Color Grade</span>
                <button
                  type="button"
                  onClick={() =>
                    updateStyle({
                      colorGrade: 'original',
                      brightness: 100,
                      contrast: 100,
                      saturation: 100,
                      exposure: 0,
                      warmth: 0,
                      sharpness: 0,
                      vignette: 0,
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {COLOR_GRADES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => updateStyle({ colorGrade: g.id })}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      clip.style.colorGrade === g.id
                        ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                        : 'border-white/10 bg-[#151924] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Fine Color & Lens Sliders */}
            <div className="space-y-3.5 border-t border-white/[0.06] pt-5">
              {[
                { label: 'Brightness', key: 'brightness' as const, min: 70, max: 130, step: 2, suffix: '%' },
                { label: 'Contrast', key: 'contrast' as const, min: 70, max: 140, step: 2, suffix: '%' },
                { label: 'Saturation', key: 'saturation' as const, min: 0, max: 160, step: 4, suffix: '%' },
                { label: 'Exposure', key: 'exposure' as const, min: -40, max: 40, step: 2, suffix: '' },
                { label: 'Warmth', key: 'warmth' as const, min: -40, max: 40, step: 2, suffix: '' },
                { label: 'Sharpness', key: 'sharpness' as const, min: 0, max: 100, step: 5, suffix: '%' },
                { label: 'Vignette', key: 'vignette' as const, min: 0, max: 100, step: 5, suffix: '%' },
              ].map((s) => (
                <div key={s.key}>
                  <div className="flex justify-between text-xs text-[#94A3B8]">
                    <span>{s.label}</span>
                    <span className="font-mono tabular-nums text-white">
                      {clip.style[s.key] ?? 0}
                      {s.suffix}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={clip.style[s.key] ?? 0}
                    onChange={(e) => updateStyle({ [s.key]: Number(e.target.value) })}
                    className="studio-slider mt-1.5 w-full"
                  />
                </div>
              ))}
            </div>

            {/* Video Fade Transitions */}
            <div className="space-y-3 border-t border-white/[0.06] pt-5">
              <span className="block text-xs font-medium text-[#CBD5E1]">Video Transitions</span>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs text-[#94A3B8]">
                    <span>Fade In</span>
                    <span className="font-mono text-white">
                      {(clip.style.fadeIn ?? 0).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.2}
                    value={clip.style.fadeIn ?? 0}
                    onChange={(e) => updateStyle({ fadeIn: Number(e.target.value) })}
                    className="studio-slider mt-1.5 w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs text-[#94A3B8]">
                    <span>Fade Out</span>
                    <span className="font-mono text-white">
                      {(clip.style.fadeOut ?? 0).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.2}
                    value={clip.style.fadeOut ?? 0}
                    onChange={(e) => updateStyle({ fadeOut: Number(e.target.value) })}
                    className="studio-slider mt-1.5 w-full"
                  />
                </div>
              </div>
            </div>

            {/* Progress Bar Overlay */}
            <div className="space-y-3 border-t border-white/[0.06] pt-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">Clip Progress Bar</span>
                <button
                  type="button"
                  onClick={() => updateStyle({ showProgressBar: !clip.style.showProgressBar })}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    clip.style.showProgressBar
                      ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                      : 'border-white/10 bg-[#151924] text-[#94A3B8]'
                  }`}
                >
                  {clip.style.showProgressBar ? 'Enabled' : 'Off'}
                </button>
              </div>
              {clip.style.showProgressBar && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#94A3B8]">Bar Color</span>
                  <div className="flex items-center gap-1.5">
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Set progress bar color ${hex}`}
                        onClick={() => updateStyle({ progressBarColor: hex })}
                        style={{ backgroundColor: hex }}
                        className={`h-5 w-5 rounded-full border ${
                          clip.style.progressBarColor.toUpperCase() === hex
                            ? 'border-white ring-2 ring-white/40'
                            : 'border-white/20'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Brand Watermark / Creator Handle */}
            <div className="space-y-3 border-t border-white/[0.06] pt-5">
              <label htmlFor="watermark-input" className="block text-xs font-medium text-[#CBD5E1]">
                Watermark or Handle
              </label>
              <input
                id="watermark-input"
                type="text"
                value={clip.style.watermarkText}
                onChange={(e) => updateStyle({ watermarkText: e.target.value })}
                placeholder="@yourhandle or yourblog.com"
                className="w-full rounded-md border border-white/10 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
              />

              {clip.style.watermarkText.trim() && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#94A3B8]">Corner</span>
                    <div className="inline-flex rounded-md border border-white/10 bg-[#0B0D12] p-0.5">
                      {(
                        [
                          { id: 'top-left', label: 'TL' },
                          { id: 'top-right', label: 'TR' },
                          { id: 'bottom-left', label: 'BL' },
                          { id: 'bottom-right', label: 'BR' },
                        ] as Array<{ id: WatermarkPosition; label: string }>
                      ).map((pos) => (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() => updateStyle({ watermarkPosition: pos.id })}
                          className={`rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                            clip.style.watermarkPosition === pos.id
                              ? 'bg-[#1E2534] text-white'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-[#94A3B8]">
                      <span>Opacity</span>
                      <span className="font-mono tabular-nums text-white">
                        {Math.round(clip.style.watermarkOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={clip.style.watermarkOpacity}
                      onChange={(e) => updateStyle({ watermarkOpacity: Number(e.target.value) })}
                      className="studio-slider mt-2 w-full"
                    />
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {tab === 'export' && (
          <>
            {/* Format Picker: MP4 Video vs MP3 Audio */}
            <div>
              <span className="text-xs font-medium text-[#CBD5E1]">Export Format</span>
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-[#0B0D12] p-1">
                <button
                  type="button"
                  onClick={() => onChangeExportFormat('mp4')}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    exportFormat === 'mp4'
                      ? 'bg-[#1E2534] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Video Clip
                </button>
                <button
                  type="button"
                  onClick={() => onChangeExportFormat('mp3')}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    exportFormat === 'mp3'
                      ? 'bg-[#1E2534] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Audio Only (WAV)
                </button>
              </div>
            </div>

            {/* Output Summary */}
            <div className="rounded-lg border border-white/[0.08] bg-[#141822] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between text-[#94A3B8]">
                <span>Output Format</span>
                <span className="font-mono text-white">
                  {exportFormat === 'mp3' ? 'WAV Audio (Local)' : 'Video (100% Local)'}
                </span>
              </div>
              {exportFormat === 'mp4' && (
                <div className="flex justify-between text-[#94A3B8]">
                  <span>Resolution</span>
                  <span className="font-mono tabular-nums text-white">
                    {outW} × {outH} ({qualityPreset.shortLabel})
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[#94A3B8]">
                <span>Clip Duration</span>
                <span className="font-mono tabular-nums text-white">
                  {((clip.endTime - clip.startTime) / (clip.style.playbackRate || 1)).toFixed(1)}s
                  {exportFormat === 'mp4' ? ` · ${exportFps} FPS` : ''}
                </span>
              </div>
            </div>

            {/* Resolution Quality Selection (480p / 720p / 1080p / 2K) */}
            {exportFormat === 'mp4' && (
              <>
                <div>
                  <span className="text-xs font-medium text-[#CBD5E1]">Export Resolution</span>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {(['480p', '720p', '1080p', '2k'] as ExportQualityKey[]).map((qKey) => {
                      const info = EXPORT_QUALITY_PRESETS[qKey];
                      const active = exportQuality === qKey;
                      return (
                        <button
                          key={qKey}
                          type="button"
                          onClick={() => onChangeExportQuality(qKey)}
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            active
                              ? 'border-[#A3F01C] bg-[#A3F01C]/12 text-white'
                              : 'border-white/10 bg-[#151924] text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          <div className="text-xs font-semibold">{info.label}</div>
                          <div className="mt-0.5 truncate text-[11px] text-[#94A3B8]">
                            {info.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Frame Rate Selection */}
                <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                  <span className="text-xs font-medium text-[#CBD5E1]">Frame Rate</span>
                  <div className="inline-flex rounded-md border border-white/10 bg-[#0B0D12] p-0.5">
                    {([30, 60] as ExportFps[]).map((fpsVal) => (
                      <button
                        key={fpsVal}
                        type="button"
                        onClick={() => onChangeExportFps(fpsVal)}
                        className={`rounded px-3 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                          exportFps === fpsVal
                            ? 'bg-[#1E2534] text-white'
                            : 'text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {fpsVal} FPS
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional Removable "Made with CutPulse" Watermark (Default On, 100% Free to Toggle Off) */}
                <div
                  data-tour="stills-watermark"
                  className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#141822] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-white">
                      Include &lsquo;Made with CutPulse&rsquo; watermark
                    </span>
                    <span className="block text-[11px] text-[#94A3B8]">
                      {isDeveloper
                        ? 'Auto-disabled in Developer Mode · optional toggle for testing'
                        : 'Subtle local corner badge · 100% free to turn off anytime'}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeCutPulseWatermark}
                    aria-label="Include Made with CutPulse watermark"
                    onClick={() => onToggleCutPulseWatermark(!includeCutPulseWatermark)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      includeCutPulseWatermark ? 'bg-[#A3F01C]' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#0B0D12] transition-transform ${
                        includeCutPulseWatermark ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Helpful Low-Memory / High-Resolution Safety Tip */}
                {(() => {
                  const memTip = getMemorySafetyTip(
                    exportQuality,
                    sourceSizeBytes,
                    (clip.endTime - clip.startTime) / (clip.style.playbackRate || 1)
                  );
                  if (!memTip) return null;
                  return (
                    <div
                      className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
                        memTip.level === 'warn'
                          ? 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                          : 'border-[#8B5CF6]/30 bg-[#8B5CF6]/10 text-[#E9D5FF]'
                      }`}
                    >
                      {memTip.message}
                    </div>
                  );
                })()}
              </>
            )}

            {/* Primary Export Button */}
            <div className="space-y-2.5 border-t border-white/[0.06] pt-5">
              {exportProgress !== null ? (
                <div className="rounded-lg border border-[#A3F01C]/40 bg-[#171C28] p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white">
                      {exportFormat === 'mp3'
                        ? 'Exporting audio locally'
                        : `Exporting ${qualityPreset.shortLabel} locally`}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#A3F01C]">
                      {exportProgress}%
                    </span>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      style={{ width: `${exportProgress}%` }}
                      className="h-full bg-[#A3F01C] transition-all duration-150"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onCancelExport}
                    className="mt-3 inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel Export</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onExportClip(exportQuality, exportFps, exportFormat)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#A3F01C] px-4 py-2.5 text-sm font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C]"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {exportFormat === 'mp3'
                      ? 'Export Audio (WAV)'
                      : `${t.exportVideoClip} (${qualityPreset.shortLabel})`}
                  </span>
                </button>
              )}

              {exportError && (
                <p role="alert" className="text-xs text-red-300">
                  {exportError}
                </p>
              )}
            </div>

            {/* Still Frame & Subtitle Downloads */}
            <div className="space-y-2 border-t border-white/[0.06] pt-5">
              <span className="block text-xs font-medium text-[#CBD5E1]">
                Capture Stills & Subtitles
              </span>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onCaptureFrame('png')}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#171C28] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-white/25"
                >
                  <Camera className="h-3.5 w-3.5 text-[#A3F01C]" />
                  <span>Still (PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onCaptureFrame('jpeg')}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#171C28] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-white/25"
                >
                  <Camera className="h-3.5 w-3.5 text-[#B44CFF]" />
                  <span>Cover (JPG)</span>
                </button>
              </div>

              <button
                type="button"
                disabled={clip.captions.length === 0}
                onClick={onDownloadSrt}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#171C28] px-3 py-2 text-xs font-medium text-white transition-colors hover:border-white/25 disabled:opacity-40"
              >
                <FileText className="h-3.5 w-3.5 text-[#94A3B8]" />
                <span>Download Subtitles (.SRT)</span>
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
