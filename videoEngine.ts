import {
  EXPORT_QUALITY_PRESETS,
  getAspectDimensions,
  type CaptionSegment,
  type ClipStyleSettings,
  type ColorGradeKey,
  type ExportFormatKey,
  type ExportFps,
  type ExportQualityKey,
  type MusicTrackMeta,
  type RotationDegrees,
  type VideoClip,
} from '../types';

// Reusable offscreen canvas to avoid Android Chrome/Brave GPU video-texture scaling bugs when ctx.filter is active
// Also handles clean 90/180/270 rotation and horizontal/vertical mirror flips at full export resolution.
let scratchVideoCanvas: HTMLCanvasElement | null = null;
function getVideoCopyCanvas(
  video: HTMLVideoElement,
  vw: number,
  vh: number,
  rotation: RotationDegrees = 0,
  flipH = false,
  flipV = false,
  maxDim = 2560
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!scratchVideoCanvas) {
    scratchVideoCanvas = document.createElement('canvas');
  }
  const rotated90 = rotation === 90 || rotation === 270;
  const effW = rotated90 ? vh : vw;
  const effH = rotated90 ? vw : vh;

  const safeMax = Math.max(1280, maxDim);
  const ratio = Math.min(1, safeMax / Math.max(effW, effH));
  const sw = Math.max(16, Math.round(effW * ratio));
  const sh = Math.max(16, Math.round(effH * ratio));
  if (scratchVideoCanvas.width !== sw || scratchVideoCanvas.height !== sh) {
    scratchVideoCanvas.width = sw;
    scratchVideoCanvas.height = sh;
  }
  const sctx = scratchVideoCanvas.getContext('2d');
  if (!sctx) return null;
  sctx.save();
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.filter = 'none';
  sctx.clearRect(0, 0, sw, sh);
  sctx.translate(sw / 2, sh / 2);
  if (flipH || flipV) {
    sctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  }
  if (rotation !== 0) {
    sctx.rotate((rotation * Math.PI) / 180);
  }
  const drawW = rotated90 ? sh : sw;
  const drawH = rotated90 ? sw : sh;
  sctx.drawImage(video, 0, 0, vw, vh, -drawW / 2, -drawH / 2, drawW, drawH);
  sctx.restore();
  return scratchVideoCanvas;
}

// Fast tiny offscreen canvas for smooth blurred letterbox backdrop (avoids heavy full-1080p Gaussian blur per frame on Android)
let blurBackdropCanvas: HTMLCanvasElement | null = null;
function getBlurredBackdropCanvas(
  source: HTMLVideoElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  filterStr: string
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!blurBackdropCanvas) {
    blurBackdropCanvas = document.createElement('canvas');
  }
  const maxBlurDim = 180;
  const ratio = Math.min(1, maxBlurDim / Math.max(srcW, srcH));
  const bw = Math.max(32, Math.round(srcW * ratio));
  const bh = Math.max(32, Math.round(srcH * ratio));
  if (blurBackdropCanvas.width !== bw || blurBackdropCanvas.height !== bh) {
    blurBackdropCanvas.width = bw;
    blurBackdropCanvas.height = bh;
  }
  const bctx = blurBackdropCanvas.getContext('2d');
  if (!bctx) return null;
  bctx.save();
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.clearRect(0, 0, bw, bh);
  bctx.filter = `${filterStr !== 'none' ? `${filterStr} ` : ''}blur(6px) brightness(48%)`;
  bctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, bw, bh);
  bctx.restore();
  return blurBackdropCanvas;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds - Math.floor(seconds)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatDurationCompact(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0s';
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s}s`;
}

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtContent(clip: VideoClip): string {
  const lines = clip.captions
    .filter((c) => c.text.trim().length > 0)
    .sort((a, b) => a.startTime - b.startTime)
    .map((cap, idx) => {
      const relStart = Math.max(0, cap.startTime - clip.startTime);
      const relEnd = Math.max(relStart + 0.3, cap.endTime - clip.startTime);
      return `${idx + 1}\n${formatSrtTimestamp(relStart)} --> ${formatSrtTimestamp(relEnd)}\n${cap.text.trim()}\n`;
    });
  return lines.join('\n');
}

export function getColorGradeFilter(
  grade: ColorGradeKey,
  brightness: number,
  contrast: number,
  saturation: number,
  exposure = 0,
  warmth = 0
): string {
  let b = Math.max(50, Math.min(160, brightness + exposure * 0.55));
  let c = contrast;
  let s = saturation;
  let extra = '';

  switch (grade) {
    case 'cinema':
      c *= 1.14;
      s *= 0.92;
      b *= 0.96;
      extra = ' sepia(8%)';
      break;
    case 'crisp':
      c *= 1.08;
      s *= 1.12;
      b *= 1.04;
      break;
    case 'warm-film':
      c *= 1.04;
      s *= 1.06;
      extra = ' sepia(22%) hue-rotate(-6deg)';
      break;
    case 'cool-teal':
      c *= 1.08;
      s *= 1.05;
      extra = ' hue-rotate(12deg)';
      break;
    case 'vivid':
      c *= 1.14;
      s *= 1.32;
      b *= 1.03;
      break;
    case 'vintage':
      c *= 0.92;
      s *= 0.78;
      b *= 0.98;
      extra = ' sepia(34%)';
      break;
    case 'mono':
      s = 0;
      c *= 1.18;
      break;
    default:
      break;
  }

  if (warmth > 2) {
    extra += ` sepia(${Math.round(warmth * 0.55)}%)`;
  } else if (warmth < -2) {
    extra += ` hue-rotate(${Math.round(Math.abs(warmth) * 0.35)}deg)`;
  }

  const rb = Math.round(b);
  const rc = Math.round(c);
  const rs = Math.round(s);
  if (grade === 'original' && rb === 100 && rc === 100 && rs === 100 && !extra) {
    return 'none';
  }

  return `brightness(${rb}%) contrast(${rc}%) saturate(${rs}%)${extra}`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface DrawClipFrameParams {
  ctx: CanvasRenderingContext2D;
  canvasWidth: number;
  canvasHeight: number;
  video: HTMLVideoElement;
  style: ClipStyleSettings;
  captions: CaptionSegment[];
  currentTime: number;
  clipStartTime: number;
  clipEndTime: number;
  includeCutPulseWatermark?: boolean;
}

export function drawClipFrameToCanvas({
  ctx,
  canvasWidth: cw,
  canvasHeight: ch,
  video,
  style,
  captions,
  currentTime,
  clipStartTime,
  clipEndTime,
  includeCutPulseWatermark = false,
}: DrawClipFrameParams): void {
  const rawVw = video.videoWidth || 1280;
  const rawVh = video.videoHeight || 720;
  const rotation = style.rotation || 0;
  const flipH = Boolean(style.flipH);
  const flipV = Boolean(style.flipV);
  const hasTransform = rotation !== 0 || flipH || flipV;
  const rotated90 = rotation === 90 || rotation === 270;
  const vw = rotated90 ? rawVh : rawVw;
  const vh = rotated90 ? rawVw : rawVh;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, cw, ch);

  const filterStr = getColorGradeFilter(
    style.colorGrade,
    style.brightness,
    style.contrast,
    style.saturation,
    style.exposure ?? 0,
    style.warmth ?? 0
  );

  // 1. Background & Video Framing
  // Copy through full-resolution scratch canvas only when color filter or rotation/flip transform requires it
  const needsFilter = filterStr !== 'none';
  const useScratch = needsFilter || hasTransform;
  const targetMaxDim = Math.max(cw, ch, Math.max(vw, vh));
  const filteredSource = useScratch
    ? getVideoCopyCanvas(video, rawVw, rawVh, rotation, flipH, flipV, Math.min(3840, targetMaxDim))
    : null;

  if (style.fitMode === 'cover') {
    ctx.fillStyle = '#0B0D12';
    ctx.fillRect(0, 0, cw, ch);

    const coverScale = Math.max(cw / vw, ch / vh) * Math.max(1, style.zoom);
    const drawW = vw * coverScale;
    const drawH = vh * coverScale;
    const maxPanX = Math.max(0, (drawW - cw) / 2);
    const maxPanY = Math.max(0, (drawH - ch) / 2);
    const dx = Math.round((cw - drawW) / 2 - (style.panX / 100) * maxPanX);
    const dy = Math.round((ch - drawH) / 2 - (style.panY / 100) * maxPanY);

    ctx.filter = filterStr;
    if (filteredSource && (needsFilter || hasTransform)) {
      ctx.drawImage(
        filteredSource,
        0,
        0,
        filteredSource.width,
        filteredSource.height,
        dx,
        dy,
        Math.round(drawW),
        Math.round(drawH)
      );
    } else {
      ctx.drawImage(video, 0, 0, rawVw, rawVh, dx, dy, Math.round(drawW), Math.round(drawH));
    }
    ctx.filter = 'none';
  } else {
    // Full Screen: show 100% of the entire video frame dead-center (no sideways shift, no cropped graphics)
    ctx.fillStyle = style.fitMode === 'matte' ? style.matteColor || '#0B0D12' : '#0B0D12';
    ctx.fillRect(0, 0, cw, ch);

    const containScale = Math.min(cw / vw, ch / vh) * Math.max(1, style.zoom);
    const fgW = Math.round(vw * containScale);
    const fgH = Math.round(vh * containScale);
    const maxPanX = Math.max(0, (fgW - cw) / 2);
    const maxPanY = Math.max(0, (fgH - ch) / 2);
    const dx = Math.round((cw - fgW) / 2 - (style.panX / 100) * maxPanX);
    const dy = Math.round((ch - fgH) / 2 - (style.panY / 100) * maxPanY);
    const hasLetterbox = fgW < cw - 2 || fgH < ch - 2;

    if (style.fitMode === 'blur' && hasLetterbox) {
      const blurSrc = filteredSource ?? video;
      const blurSrcW = filteredSource ? filteredSource.width : rawVw;
      const blurSrcH = filteredSource ? filteredSource.height : rawVh;
      const blurredBackdrop = getBlurredBackdropCanvas(blurSrc, blurSrcW, blurSrcH, filterStr);
      if (blurredBackdrop) {
        const bgScale = Math.max(cw / vw, ch / vh) * 1.2;
        const bgW = Math.round(vw * bgScale);
        const bgH = Math.round(vh * bgScale);
        ctx.save();
        ctx.filter = 'none';
        ctx.drawImage(
          blurredBackdrop,
          0,
          0,
          blurredBackdrop.width,
          blurredBackdrop.height,
          Math.round((cw - bgW) / 2),
          Math.round((ch - bgH) / 2),
          bgW,
          bgH
        );
        ctx.restore();
      }
    }

    if (hasLetterbox) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = Math.round(cw * 0.028);
      ctx.fillStyle = '#000000';
      ctx.fillRect(dx, dy, fgW, fgH);
      ctx.restore();
    }

    ctx.filter = filterStr;
    if (filteredSource && (needsFilter || hasTransform)) {
      ctx.drawImage(
        filteredSource,
        0,
        0,
        filteredSource.width,
        filteredSource.height,
        dx,
        dy,
        fgW,
        fgH
      );
    } else {
      ctx.drawImage(video, 0, 0, rawVw, rawVh, dx, dy, fgW, fgH);
    }
    ctx.filter = 'none';
  }

  // 1b. Optional Vignette Effect
  if ((style.vignette ?? 0) > 0) {
    const strength = Math.min(1, (style.vignette ?? 0) / 100);
    const rad = Math.hypot(cw, ch) * 0.55;
    const vGrad = ctx.createRadialGradient(cw / 2, ch / 2, rad * 0.32, cw / 2, ch / 2, rad);
    vGrad.addColorStop(0, 'rgba(0,0,0,0)');
    vGrad.addColorStop(1, `rgba(0,0,0,${(0.78 * strength).toFixed(2)})`);
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, cw, ch);
  }

  // Scale factor proportional to frame geometry (keeps captions balanced on 9:16, 4:5, 1:1, and 16:9)
  const scale = Math.min(cw, ch) / 1080;
  const isWide = cw > ch;
  const aspectCaptionFactor = isWide ? 0.86 : ch / cw > 1.5 ? 1.0 : 0.94;

  // 2. Subtle top/bottom contrast scrim when overlays are present
  if (style.showCaptions && style.captionPosition === 'bottom') {
    const grad = ctx.createLinearGradient(0, ch * 0.68, 0, ch);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, ch * 0.68, cw, ch * 0.32);
  } else if (style.showHookBanner || (style.showCaptions && style.captionPosition === 'top')) {
    const grad = ctx.createLinearGradient(0, 0, 0, ch * 0.3);
    grad.addColorStop(0, 'rgba(0,0,0,0.6)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch * 0.3);
  }

  // 3. Optional Hook Title Banner
  if (style.showHookBanner && style.hookText.trim()) {
    const fontSize = Math.round(40 * scale * aspectCaptionFactor);
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const maxTextW = cw * 0.82;
    const lines = wrapCanvasText(ctx, style.hookText.trim(), maxTextW).slice(0, 2);
    const lineHeight = fontSize * 1.28;
    const boxPadX = 32 * scale;
    const boxPadY = 18 * scale;
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const boxW = Math.min(cw * 0.9, maxLineW + boxPadX * 2);
    const boxH = lines.length * lineHeight + boxPadY * 2;
    const boxX = (cw - boxW) / 2;
    const boxY = ch * 0.08;

    ctx.fillStyle = 'rgba(11, 13, 18, 0.84)';
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16 * scale);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    lines.forEach((line, idx) => {
      const y = boxY + boxPadY + lineHeight * (idx + 0.5);
      ctx.fillText(line, cw / 2, y);
    });
  }

  // 4. Proportional Auto-Fitted Timed Captions (controlled by simple On/Off toggle)
  if (style.showCaptions) {
    const activeCaption = captions.find(
      (c) => currentTime >= c.startTime - 0.05 && currentTime <= c.endTime + 0.05
    );
    if (activeCaption && activeCaption.text.trim()) {
      const rawText = style.captionUppercase
        ? activeCaption.text.trim().toUpperCase()
        : activeCaption.text.trim();

      // Auto-proportion font size relative to frame width & text length so captions never clip or overwhelm
      const userScale = Math.max(0.7, Math.min(1.4, style.captionScale || 1));
      const lengthFactor = rawText.length > 52 ? 0.84 : rawText.length > 34 ? 0.92 : 1.0;
      const baseRefPx = isWide ? 46 : 44;
      const fontSize = Math.max(
        14,
        Math.round(baseRefPx * scale * aspectCaptionFactor * userScale * lengthFactor)
      );

      const fontFamilyMap = {
        modern: '"Plus Jakarta Sans", system-ui, sans-serif',
        impact: '"Oswald", "Plus Jakarta Sans", system-ui, sans-serif',
        serif: 'Georgia, "Times New Roman", serif',
        mono: '"JetBrains Mono", ui-monospace, monospace',
      };
      const chosenFamily =
        style.captionStyle === 'editorial'
          ? fontFamilyMap.serif
          : fontFamilyMap[style.captionFontFamily || 'modern'];

      ctx.font = `${style.captionStyle === 'editorial' ? 600 : 700} ${fontSize}px ${chosenFamily}`;
      ctx.textBaseline = 'middle';

      const safeMarginX = cw * 0.08;
      const maxTextW = cw - safeMarginX * 2;
      const lines = wrapCanvasText(ctx, rawText, maxTextW).slice(0, 3);
      const lineHeight = fontSize * 1.28;
      const totalH = lines.length * lineHeight;

      const align = style.captionAlignment || 'center';
      ctx.textAlign = align;
      const anchorX =
        align === 'left' ? safeMarginX : align === 'right' ? cw - safeMarginX : cw / 2;

      let baseY = ch * (isWide ? 0.84 : 0.8) - totalH / 2;
      if (style.captionPosition === 'top') {
        baseY = style.showHookBanner ? ch * 0.24 : ch * 0.13;
      } else if (style.captionPosition === 'center') {
        baseY = ch * 0.5 - totalH / 2;
      }

      if (style.captionStyle === 'subtitle-bar') {
        const padX = 26 * scale;
        const padY = 14 * scale;
        const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
        const rectW = Math.min(cw * 0.92, maxW + padX * 2);
        const rectH = totalH + padY * 2;
        const rectX =
          align === 'left'
            ? safeMarginX - padX * 0.5
            : align === 'right'
              ? cw - safeMarginX - rectW + padX * 0.5
              : (cw - rectW) / 2;

        ctx.fillStyle = 'rgba(11, 13, 18, 0.86)';
        drawRoundedRect(ctx, rectX, baseY - padY, rectW, rectH, 12 * scale);
        ctx.fill();

        ctx.fillStyle = style.captionColor;
        lines.forEach((line, i) => {
          ctx.fillText(line, anchorX, baseY + lineHeight * (i + 0.5));
        });
      } else if (style.captionStyle === 'boxed-pop') {
        const padX = 22 * scale;
        const padY = 8 * scale;
        lines.forEach((line, i) => {
          const y = baseY + lineHeight * (i + 0.5);
          const lineW = ctx.measureText(line).width;
          const rectW = Math.min(cw * 0.9, lineW + padX * 2);
          const rectH = fontSize * 1.12 + padY * 1.2;
          const rectX =
            align === 'left'
              ? safeMarginX - padX * 0.5
              : align === 'right'
                ? cw - safeMarginX - rectW + padX * 0.5
                : (cw - rectW) / 2;

          ctx.fillStyle = style.captionAccentColor || '#9333EA';
          drawRoundedRect(ctx, rectX, y - rectH / 2, rectW, rectH, 10 * scale);
          ctx.fill();

          ctx.fillStyle = style.captionColor;
          ctx.fillText(line, anchorX, y);
        });
      } else if (style.captionStyle === 'kinetic') {
        const allWords = rawText.split(/\s+/);
        let activeWordIndex = 0;

        if (activeCaption.words && activeCaption.words.length === allWords.length) {
          const timedIdx = activeCaption.words.findIndex(
            (w) => currentTime >= w.startTime && currentTime <= w.endTime
          );
          if (timedIdx >= 0) {
            activeWordIndex = timedIdx;
          } else {
            // Find the nearest spoken word at or just before currentTime
            let lastStarted = 0;
            for (let wi = 0; wi < activeCaption.words.length; wi += 1) {
              if (currentTime >= activeCaption.words[wi].startTime) {
                lastStarted = wi;
              }
            }
            activeWordIndex = lastStarted;
          }
        } else {
          const segDuration = Math.max(0.2, activeCaption.endTime - activeCaption.startTime);
          const segProgress = Math.max(
            0,
            Math.min(0.999, (currentTime - activeCaption.startTime) / segDuration)
          );
          activeWordIndex = Math.floor(segProgress * allWords.length);
        }

        ctx.textAlign = 'center';
        let globalWordIdx = 0;
        lines.forEach((line, i) => {
          const lineWords = line.split(/\s+/);
          const y = baseY + lineHeight * (i + 0.5);
          const spaceW = ctx.measureText(' ').width;
          const wordWidths = lineWords.map((w) => ctx.measureText(w).width);
          const lineTotalW =
            wordWidths.reduce((sum, w) => sum + w, 0) +
            spaceW * Math.max(0, lineWords.length - 1);

          let cursorX =
            align === 'left'
              ? safeMarginX
              : align === 'right'
                ? cw - safeMarginX - lineTotalW
                : (cw - lineTotalW) / 2;

          lineWords.forEach((word, wIdx) => {
            const wWidth = wordWidths[wIdx];
            const isHighlighted = globalWordIdx === activeWordIndex;
            const centerX = cursorX + wWidth / 2;

            if (isHighlighted) {
              const padX = 11 * scale;
              const padY = 6 * scale;
              ctx.fillStyle = style.captionAccentColor || '#9333EA';
              drawRoundedRect(
                ctx,
                cursorX - padX,
                y - fontSize * 0.56 - padY * 0.35,
                wWidth + padX * 2,
                fontSize * 1.14 + padY,
                10 * scale
              );
              ctx.fill();
            }

            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(2, 6 * scale);
            ctx.strokeStyle = 'rgba(0,0,0,0.82)';
            if (!isHighlighted) {
              ctx.strokeText(word, centerX, y);
            }
            ctx.fillStyle = isHighlighted ? '#FFFFFF' : style.captionColor;
            ctx.fillText(word, centerX, y);

            cursorX += wWidth + spaceW;
            globalWordIdx += 1;
          });
        });
      } else if (style.captionStyle === 'outline') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2.5, 8 * scale);
        ctx.strokeStyle = 'rgba(8, 10, 14, 0.92)';
        ctx.fillStyle = style.captionColor;
        lines.forEach((line, i) => {
          const y = baseY + lineHeight * (i + 0.5);
          ctx.strokeText(line, anchorX, y);
          ctx.fillText(line, anchorX, y);
        });
      } else {
        // editorial
        ctx.shadowColor = 'rgba(0,0,0,0.78)';
        ctx.shadowBlur = 16 * scale;
        ctx.shadowOffsetY = 3 * scale;
        ctx.fillStyle = style.captionColor;
        lines.forEach((line, i) => {
          ctx.fillText(line, anchorX, baseY + lineHeight * (i + 0.5));
        });
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }
    }
  }

  // 5. Optional Watermark / Handle
  if (style.watermarkText.trim()) {
    const wmFont = Math.round(28 * scale);
    ctx.save();
    ctx.globalAlpha = Math.max(0.1, Math.min(1, style.watermarkOpacity));
    ctx.font = `600 ${wmFont}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 8 * scale;

    const padX = 36 * scale;
    const padY = 44 * scale;
    const isLeft = style.watermarkPosition.includes('left');
    const isTop = style.watermarkPosition.includes('top');

    ctx.textAlign = isLeft ? 'left' : 'right';
    ctx.textBaseline = isTop ? 'top' : 'bottom';
    const x = isLeft ? padX : cw - padX;
    const y = isTop ? padY : ch - padY - (style.showProgressBar ? 14 * scale : 0);
    ctx.fillText(style.watermarkText.trim(), x, y);
    ctx.restore();
  }

  // 5b. Custom Timed Text & Emoji Overlays
  if (Array.isArray(style.textOverlays) && style.textOverlays.length > 0) {
    const overlayFontMap = {
      modern: '"Plus Jakarta Sans", system-ui, sans-serif',
      impact: '"Oswald", "Plus Jakarta Sans", system-ui, sans-serif',
      serif: 'Georgia, "Times New Roman", serif',
      mono: '"JetBrains Mono", ui-monospace, monospace',
    };
    for (const ov of style.textOverlays) {
      if (!ov.text.trim()) continue;
      if (currentTime < ov.startTime - 0.05 || currentTime > ov.endTime + 0.05) continue;

      const pxVal = ov.fontSize > 4 ? ov.fontSize : Math.round(48 * (ov.fontSize || 1));
      const ovSize = Math.max(14, Math.round(pxVal * scale));
      const fam = overlayFontMap[ov.fontFamily || 'modern'];
      ctx.save();
      ctx.font = `${ov.bold === false ? '500' : '700'} ${ovSize}px ${fam}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const px = (Math.max(5, Math.min(95, ov.x)) / 100) * cw;
      const py = (Math.max(8, Math.min(92, ov.y)) / 100) * ch;
      const renderedText = ov.uppercase ? ov.text.trim().toUpperCase() : ov.text.trim();
      const lines = wrapCanvasText(ctx, renderedText, cw * 0.84).slice(0, 3);
      const lh = ovSize * 1.24;
      const totalH = lines.length * lh;

      if (ov.backgroundColor && ov.backgroundColor !== 'transparent') {
        const padX = 24 * scale;
        const padY = 12 * scale;
        const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
        const boxW = Math.min(cw * 0.92, maxW + padX * 2);
        const boxH = totalH + padY * 2;
        ctx.fillStyle = ov.backgroundColor;
        drawRoundedRect(ctx, px - boxW / 2, py - boxH / 2, boxW, boxH, 14 * scale);
        ctx.fill();
      } else {
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2, 6 * scale);
        ctx.strokeStyle = 'rgba(0,0,0,0.82)';
      }

      ctx.fillStyle = ov.color || '#FFFFFF';
      lines.forEach((line, idx) => {
        const ly = py - totalH / 2 + lh * (idx + 0.5);
        if (!ov.backgroundColor || ov.backgroundColor === 'transparent') {
          ctx.strokeText(line, px, ly);
        }
        ctx.fillText(line, px, ly);
      });
      ctx.restore();
    }
  }

  // 6. Optional Progress Bar
  if (style.showProgressBar) {
    const clipLen = Math.max(0.1, clipEndTime - clipStartTime);
    const progress = Math.max(0, Math.min(1, (currentTime - clipStartTime) / clipLen));
    const barH = Math.max(4, Math.round(8 * scale));
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, ch - barH, cw, barH);
    ctx.fillStyle = style.progressBarColor || '#A3F01C';
    ctx.fillRect(0, ch - barH, cw * progress, barH);
  }

  // 6b. Optional Removable "Made with CutPulse" Export Watermark Badge (100% client-side)
  if (includeCutPulseWatermark) {
    ctx.save();
    const badgeFontSize = Math.max(11, Math.round(21 * scale));
    ctx.font = `600 ${badgeFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const badgeText = 'Made with CutPulse';
    const textW = ctx.measureText(badgeText).width;
    const dotSize = Math.max(4, Math.round(6 * scale));
    const gap = Math.max(5, Math.round(8 * scale));
    const padX = Math.max(8, Math.round(14 * scale));
    const padY = Math.max(5, Math.round(8 * scale));
    const boxW = textW + dotSize + gap + padX * 2;
    const boxH = badgeFontSize + padY * 2;
    const marginX = Math.max(12, Math.round(24 * scale));
    const progressOffset = style.showProgressBar ? Math.max(6, Math.round(14 * scale)) : 0;
    const marginY = Math.max(12, Math.round(22 * scale)) + progressOffset;
    // Tuck cleanly into bottom-right (or bottom-left if user placed custom watermark at bottom-right)
    const placeLeft =
      Boolean(style.watermarkText?.trim()) && style.watermarkPosition === 'bottom-right';
    const bx = placeLeft ? marginX : cw - boxW - marginX;
    const by = ch - boxH - marginY;

    ctx.globalAlpha = 0.68;
    ctx.fillStyle = 'rgba(11, 13, 18, 0.72)';
    drawRoundedRect(ctx, bx, by, boxW, boxH, Math.max(5, Math.round(8 * scale)));
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1, scale);
    ctx.stroke();

    // Subtle CutPulse accent dot
    ctx.fillStyle = '#A3F01C';
    ctx.beginPath();
    ctx.arc(bx + padX + dotSize / 2, by + boxH / 2, dotSize / 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bx + padX + dotSize + gap, by + boxH / 2);
    ctx.restore();
  }

  // 7. Video Fade-In / Fade-Out Transitions
  const fadeIn = Math.max(0, style.fadeIn || 0);
  const fadeOut = Math.max(0, style.fadeOut || 0);
  const rate = style.playbackRate || 1;
  const elapsedClip = Math.max(0, (currentTime - clipStartTime) / rate);
  const remainingClip = Math.max(0, (clipEndTime - currentTime) / rate);
  let fadeDarkness = 0;
  if (fadeIn > 0 && elapsedClip < fadeIn) {
    fadeDarkness = Math.max(fadeDarkness, 1 - elapsedClip / fadeIn);
  }
  if (fadeOut > 0 && remainingClip < fadeOut) {
    fadeDarkness = Math.max(fadeDarkness, 1 - remainingClip / fadeOut);
  }
  if (fadeDarkness > 0.01) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fadeDarkness).toFixed(3)})`;
    ctx.fillRect(0, 0, cw, ch);
  }

  ctx.restore();
}

export async function extractKeyframesFromVideo(
  videoUrl: string,
  duration: number,
  frameCount = 22
): Promise<Array<{ timestamp: number; dataUrl: string; motionScore: number }>> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', 'true');
    video.preload = 'auto';
    video.style.position = 'fixed';
    video.style.left = '0';
    video.style.top = '0';
    video.style.width = '2px';
    video.style.height = '2px';
    video.style.opacity = '0.001';
    video.style.pointerEvents = 'none';
    video.style.zIndex = '-1';
    document.body.appendChild(video);

    const rawFrames: Array<{ timestamp: number; dataUrl: string; rawDiff: number }> = [];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = 48;
    diffCanvas.height = 27;
    const diffCtx = diffCanvas.getContext('2d', { willReadFrequently: true });

    if (!ctx || !diffCtx) {
      try {
        if (video.parentNode) video.parentNode.removeChild(video);
      } catch {
        // ignore
      }
      reject(new Error('Unable to initialize canvas for frame extraction.'));
      return;
    }

    const safeDuration = Number.isFinite(duration) && duration > 0.5 ? duration : 6;
    const targetKeep = Math.max(4, Math.min(24, frameCount));
    // Oversample slightly so we can detect genuine action spikes & scene transitions
    const sampleCount = Math.min(34, Math.max(targetKeep, targetKeep + 10));
    const timestamps: number[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const t = ((i + 0.5) / sampleCount) * Math.max(0.4, safeDuration - 0.15);
      timestamps.push(Number(t.toFixed(2)));
    }

    let prevPixels: Uint8ClampedArray | null = null;
    let currentIdx = 0;
    let settled = false;
    let frameTimer: number | null = null;
    let overallTimer: number | null = null;

    const cleanup = () => {
      if (frameTimer) window.clearTimeout(frameTimer);
      if (overallTimer) window.clearTimeout(overallTimer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      try {
        if (video.parentNode) video.parentNode.removeChild(video);
      } catch {
        // ignore
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (rawFrames.length === 0) {
        reject(new Error('Could not extract frames from this video.'));
        return;
      }

      const maxDiff = Math.max(1, ...rawFrames.map((f) => f.rawDiff));
      const scored = rawFrames.map((f, idx) => ({
        timestamp: f.timestamp,
        dataUrl: f.dataUrl,
        motionScore: idx === 0 ? 35 : Math.min(100, Math.round((f.rawDiff / maxDiff) * 100)),
      }));

      if (scored.length <= targetKeep) {
        resolve(scored);
        return;
      }

      // Keep evenly-spaced timeline anchors PLUS the highest-action motion spikes
      const chosenIndices = new Set<number>();
      const anchorStep = Math.max(1, Math.floor(scored.length / Math.floor(targetKeep / 2)));
      for (let i = 0; i < scored.length; i += anchorStep) {
        chosenIndices.add(i);
      }
      const byMotion = scored
        .map((item, idx) => ({ idx, score: item.motionScore }))
        .sort((a, b) => b.score - a.score);
      for (const entry of byMotion) {
        if (chosenIndices.size >= targetKeep) break;
        chosenIndices.add(entry.idx);
      }

      const selected = Array.from(chosenIndices)
        .sort((a, b) => a - b)
        .slice(0, targetKeep)
        .map((i) => scored[i]);

      resolve(selected);
    };

    overallTimer = window.setTimeout(finish, 18_000);

    const captureCurrentAndAdvance = () => {
      if (settled) return;
      if (frameTimer) window.clearTimeout(frameTimer);

      try {
        if (video.readyState >= 2) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.68);

          // Compute frame-to-frame visual motion intensity
          diffCtx.drawImage(video, 0, 0, diffCanvas.width, diffCanvas.height);
          const currPixels = diffCtx.getImageData(0, 0, diffCanvas.width, diffCanvas.height).data;
          let diffSum = 0;
          if (prevPixels) {
            for (let p = 0; p < currPixels.length; p += 4) {
              diffSum +=
                Math.abs(currPixels[p] - prevPixels[p]) +
                Math.abs(currPixels[p + 1] - prevPixels[p + 1]) +
                Math.abs(currPixels[p + 2] - prevPixels[p + 2]);
            }
          }
          prevPixels = new Uint8ClampedArray(currPixels);
          rawFrames.push({ timestamp: timestamps[currentIdx], dataUrl, rawDiff: diffSum });
        }
      } catch {
        // Skip unreadable frame
      }

      currentIdx += 1;
      if (currentIdx < timestamps.length) {
        seekNext();
      } else {
        finish();
      }
    };

    const seekNext = () => {
      if (settled) return;
      const target = timestamps[currentIdx];
      frameTimer = window.setTimeout(captureCurrentAndAdvance, 1000);

      if (Math.abs(video.currentTime - target) < 0.02) {
        captureCurrentAndAdvance();
      } else {
        try {
          video.currentTime = target;
        } catch {
          captureCurrentAndAdvance();
        }
      }
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Could not decode video frames in browser.'));
    };

    video.onloadeddata = () => {
      const targetW = 420;
      const ratio = (video.videoHeight || 720) / (video.videoWidth || 1280);
      canvas.width = targetW;
      canvas.height = Math.max(160, Math.round(targetW * ratio));
      seekNext();
    };

    video.onseeked = () => {
      captureCurrentAndAdvance();
    };

    video.load();
  });
}

export async function extractFilmstripThumbnails(
  videoUrl: string,
  duration: number,
  count = 10
): Promise<string[]> {
  try {
    const frames = await extractKeyframesFromVideo(videoUrl, duration, count);
    return frames.map((f) => f.dataUrl);
  } catch {
    return [];
  }
}

/**
 * Automatically seeks to each clip's AI-selected bestFrameTime and renders
 * an auto-cropped, styled HD thumbnail/still for immediate use on blogs,
 * YouTube thumbnails, and Reels covers.
 */
export async function captureBestFramesForClips(
  videoUrl: string,
  clips: VideoClip[]
): Promise<
  Array<{
    clipId: string;
    clipTitle: string;
    timestamp: number;
    aspectRatio: ClipStyleSettings['aspectRatio'];
    dataUrl: string;
    width: number;
    height: number;
  }>
> {
  if (clips.length === 0) return [];

  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', 'true');
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '0';
  video.style.top = '0';
  video.style.width = '2px';
  video.style.height = '2px';
  video.style.opacity = '0.001';
  video.style.pointerEvents = 'none';
  video.style.zIndex = '-1';
  document.body.appendChild(video);

  const detach = () => {
    try {
      if (video.parentNode) video.parentNode.removeChild(video);
    } catch {
      // ignore
    }
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(), 8000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Could not decode video for auto-capture.'));
      };
      video.load();
    });
  } catch (err) {
    detach();
    throw err;
  }

  const results: Array<{
    clipId: string;
    clipTitle: string;
    timestamp: number;
    aspectRatio: ClipStyleSettings['aspectRatio'];
    dataUrl: string;
    width: number;
    height: number;
  }> = [];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    detach();
    return results;
  }

  try {
    for (const clip of clips.slice(0, 15)) {
      const targetTs =
        clip.autoCrop?.bestFrameTime !== undefined
          ? clip.autoCrop.bestFrameTime
          : Number(((clip.startTime + clip.endTime) / 2).toFixed(2));

      if (Math.abs(video.currentTime - targetTs) > 0.03) {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          }, 3000);
          const onSeeked = () => {
            window.clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked);
          try {
            video.currentTime = targetTs;
          } catch {
            window.clearTimeout(timer);
            resolve();
          }
        });
      }

      if (video.readyState < 2) continue;

      const dims = getAspectDimensions(
        clip.style.aspectRatio,
        video.videoWidth || 1280,
        video.videoHeight || 720
      );
      // Render crisp 720p-equivalent still for fast storage & download
      const outW = Math.round((dims.width * 0.75) / 2) * 2;
      const outH = Math.round((dims.height * 0.75) / 2) * 2;
      canvas.width = outW;
      canvas.height = outH;

      drawClipFrameToCanvas({
        ctx,
        canvasWidth: outW,
        canvasHeight: outH,
        video,
        style: clip.style,
        captions: clip.captions,
        currentTime: targetTs,
        clipStartTime: clip.startTime,
        clipEndTime: clip.endTime,
      });

      results.push({
        clipId: clip.id,
        clipTitle: clip.title,
        timestamp: targetTs,
        aspectRatio: clip.style.aspectRatio,
        dataUrl: canvas.toDataURL('image/png'),
        width: outW,
        height: outH,
      });
    }
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    detach();
  }

  return results;
}

export type ExportStage = 'rendering' | 'encoding' | 'ready';

export interface ExportClipResult {
  blob: Blob;
  extension: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  fileName: string;
}

export interface ServerExportClipResult {
  exportId: string;
  downloadUrl: string;
  streamUrl: string;
  fileName: string;
  sizeBytes: number;
  width: number;
  height: number;
  serverVideoId?: string | null;
}

/**
 * Direct Server-Side FFmpeg Clip Export:
 * Cuts, frames (Full Screen / Original / Cover), grades, burns optional captions,
 * and encodes a universally playable H.264 + AAC fast-start MP4 directly on the server.
 * Completely avoids mobile MediaRecorder bugs and iframe blob-download blocking.
 */
export async function exportClipOnServer(opts: {
  videoFile?: File;
  musicFile?: File;
  serverVideoId?: string | null;
  musicTrack?: MusicTrackMeta | null;
  clip: VideoClip;
  quality: ExportQualityKey;
  fps?: ExportFps;
  format?: ExportFormatKey;
  onProgress: (percent: number) => void;
  onStage?: (stage: ExportStage) => void;
  signal?: AbortSignal;
}): Promise<ServerExportClipResult> {
  const {
    videoFile,
    musicFile,
    serverVideoId,
    musicTrack,
    clip,
    quality,
    fps = 30,
    format = 'mp4',
    onProgress,
    onStage,
    signal,
  } = opts;

  const attachedMusicFile = musicFile ?? musicTrack?.file;

  const preset = EXPORT_QUALITY_PRESETS[quality] ?? EXPORT_QUALITY_PRESETS['1080p'];
  const safeSlug =
    clip.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'cutpulse-clip';
  const baseFilename =
    format === 'mp3'
      ? `${safeSlug}-audio`
      : `${safeSlug}-${clip.style.aspectRatio.replace(':', 'x')}-${preset.shortLabel.toLowerCase()}`;

  const settingsPayload = {
    startTime: clip.startTime,
    endTime: clip.endTime,
    aspectRatio: clip.style.aspectRatio,
    fitMode: clip.style.fitMode,
    matteColor: clip.style.matteColor,
    zoom: clip.style.zoom,
    panX: clip.style.panX,
    panY: clip.style.panY,
    rotation: clip.style.rotation || 0,
    flipH: Boolean(clip.style.flipH),
    flipV: Boolean(clip.style.flipV),
    colorGrade: clip.style.colorGrade,
    brightness: clip.style.brightness,
    contrast: clip.style.contrast,
    saturation: clip.style.saturation,
    warmth: clip.style.warmth ?? 0,
    exposure: clip.style.exposure ?? 0,
    sharpness: clip.style.sharpness ?? 0,
    vignette: clip.style.vignette ?? 0,
    fadeIn: clip.style.fadeIn ?? 0,
    fadeOut: clip.style.fadeOut ?? 0,
    playbackRate: clip.style.playbackRate || 1,
    reverse: Boolean(clip.style.reverse),
    volume: clip.style.volume ?? 100,
    muteAudio: Boolean(clip.style.muteAudio),
    audioFadeIn: clip.style.audioFadeIn ?? 0,
    audioFadeOut: clip.style.audioFadeOut ?? 0,
    showCaptions: clip.style.showCaptions,
    captionStyle: clip.style.captionStyle,
    captionFontFamily: clip.style.captionFontFamily,
    captionPosition: clip.style.captionPosition,
    captionAlignment: clip.style.captionAlignment,
    captionScale: clip.style.captionScale,
    captionUppercase: clip.style.captionUppercase,
    captionColor: clip.style.captionColor,
    captionAccentColor: clip.style.captionAccentColor,
    showHookBanner: clip.style.showHookBanner,
    hookText: clip.style.hookText,
    textOverlays: clip.style.textOverlays ?? [],
    watermarkText: clip.style.watermarkText,
    watermarkPosition: clip.style.watermarkPosition,
    watermarkOpacity: clip.style.watermarkOpacity,
    showProgressBar: clip.style.showProgressBar,
    progressBarColor: clip.style.progressBarColor,
    captions: clip.captions,
    musicVolume: clip.style.musicVolume ?? 45,
    musicStartOffset: clip.style.musicStartOffset ?? 0,
    musicLoop: clip.style.musicLoop !== false,
    quality,
    fps,
    format,
    filename: baseFilename,
  };

  const sendRequest = (attachFile: boolean): Promise<{ status: number; data: Record<string, unknown> }> => {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error('Export cancelled.'));
        return;
      }

      const form = new FormData();
      form.append('settings', JSON.stringify(settingsPayload));
      if (attachFile && videoFile) {
        form.append('video', videoFile, videoFile.name || 'source.mp4');
      } else if (serverVideoId) {
        form.append('serverVideoId', serverVideoId);
      }
      if (attachedMusicFile) {
        form.append('music', attachedMusicFile, attachedMusicFile.name || 'music.mp3');
      }

      const xhr = new XMLHttpRequest();
      let encodePulse: number | null = null;
      let currentPct = attachFile ? 4 : 30;

      const clearPulse = () => {
        if (encodePulse !== null) {
          window.clearInterval(encodePulse);
          encodePulse = null;
        }
      };

      const startEncodePulse = () => {
        if (encodePulse !== null) return;
        onStage?.('encoding');
        currentPct = Math.max(currentPct, 42);
        onProgress(currentPct);
        encodePulse = window.setInterval(() => {
          currentPct = Math.min(95, currentPct + 2);
          onProgress(currentPct);
        }, 420);
      };

      const onAbort = () => {
        clearPulse();
        xhr.abort();
        reject(new Error('Export cancelled.'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      onStage?.(attachFile ? 'rendering' : 'encoding');
      onProgress(currentPct);

      xhr.upload.onprogress = (ev) => {
        if (!attachFile || !ev.lengthComputable) return;
        const uploadFraction = ev.total > 0 ? ev.loaded / ev.total : 1;
        currentPct = Math.min(40, Math.max(5, Math.round(5 + uploadFraction * 35)));
        onProgress(currentPct);
        if (uploadFraction >= 0.99) {
          startEncodePulse();
        }
      };

      xhr.upload.onload = () => {
        startEncodePulse();
      };

      if (!attachFile) {
        startEncodePulse();
      }

      xhr.onload = () => {
        clearPulse();
        signal?.removeEventListener('abort', onAbort);
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
        } catch {
          parsed = { error: 'Unexpected response from export server.' };
        }
        resolve({ status: xhr.status, data: parsed });
      };

      xhr.onerror = () => {
        clearPulse();
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Network connection interrupted while exporting MP4. Please try again.'));
      };

      xhr.ontimeout = () => {
        clearPulse();
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Export took too long on the server. Try 720p or a shorter clip.'));
      };

      xhr.open('POST', '/api/export-clip', true);
      xhr.timeout = 185_000;
      xhr.send(form);
    });
  };

  // Prefer cached serverVideoId first (instant, zero re-upload); fallback to uploading videoFile if needed
  let response: { status: number; data: Record<string, unknown> };
  if (serverVideoId) {
    response = await sendRequest(false);
    if (response.status === 400 && response.data.needsUpload === true && videoFile) {
      response = await sendRequest(true);
    }
  } else if (videoFile) {
    response = await sendRequest(true);
  } else {
    throw new Error('Source video file is unavailable for server export.');
  }

  if (response.status < 200 || response.status >= 300) {
    const errMsg =
      typeof response.data.error === 'string' && response.data.error
        ? response.data.error
        : 'Server MP4 export failed.';
    throw new Error(errMsg);
  }

  onProgress(100);
  onStage?.('ready');

  return {
    exportId: String(response.data.exportId ?? ''),
    downloadUrl: String(response.data.downloadUrl ?? ''),
    streamUrl: String(response.data.streamUrl ?? ''),
    fileName: String(response.data.fileName ?? `${baseFilename}.mp4`),
    sizeBytes: Number(response.data.sizeBytes) || 0,
    width: Number(response.data.width) || 1280,
    height: Number(response.data.height) || 720,
    serverVideoId:
      typeof response.data.serverVideoId === 'string' ? response.data.serverVideoId : null,
  };
}

function writeWavString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeWavString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeWavString(view, 8, 'WAVE');
  writeWavString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeWavString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * 100% Local In-Browser Audio-Only Export (WAV).
 * Decodes and mixes clip audio + optional background music locally using Web Audio API.
 * Never uploads files to any server.
 */
export async function exportClipAudioLocally(opts: {
  videoFile?: File | null;
  videoUrl: string;
  musicTrack?: MusicTrackMeta | null;
  clip: VideoClip;
  onProgress: (percent: number) => void;
  onStage?: (stage: ExportStage) => void;
  signal?: AbortSignal;
}): Promise<ExportClipResult> {
  const { videoFile, videoUrl, musicTrack, clip, onProgress, onStage, signal } = opts;

  const safeSlug =
    clip.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'cutpulse-audio';
  const baseFilename = `${safeSlug}-audio`;

  onStage?.('rendering');
  onProgress(5);
  if (signal?.aborted) throw new Error('Export cancelled.');

  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor || typeof OfflineAudioContext === 'undefined') {
    throw new Error('This browser does not support local Web Audio export.');
  }

  const rate = Math.max(0.5, Math.min(2, clip.style.playbackRate || 1));
  const clipSpan = Math.max(0.25, clip.endTime - clip.startTime);
  const outDuration = Math.max(0.25, clipSpan / rate);
  const sampleRate = 48_000;

  const decodeCtx = new AudioContextCtor();
  let videoAudioBuf: AudioBuffer | null = null;
  let musicAudioBuf: AudioBuffer | null = null;

  try {
    if (!clip.style.muteAudio && (clip.style.volume ?? 100) > 0) {
      onProgress(18);
      try {
        const rawBytes = videoFile
          ? await videoFile.arrayBuffer()
          : await (await fetch(videoUrl)).arrayBuffer();
        if (signal?.aborted) throw new Error('Export cancelled.');
        videoAudioBuf = await decodeCtx.decodeAudioData(rawBytes.slice(0));
      } catch (err) {
        if (err instanceof Error && err.message === 'Export cancelled.') throw err;
        videoAudioBuf = null;
      }
    }

    if (musicTrack && (clip.style.musicVolume ?? 45) > 0) {
      onProgress(38);
      try {
        const mBytes = musicTrack.file
          ? await musicTrack.file.arrayBuffer()
          : await (await fetch(musicTrack.url)).arrayBuffer();
        if (signal?.aborted) throw new Error('Export cancelled.');
        musicAudioBuf = await decodeCtx.decodeAudioData(mBytes.slice(0));
      } catch (err) {
        if (err instanceof Error && err.message === 'Export cancelled.') throw err;
        musicAudioBuf = null;
      }
    }
  } finally {
    decodeCtx.close().catch(() => {});
  }

  if (signal?.aborted) throw new Error('Export cancelled.');
  if (!videoAudioBuf && !musicAudioBuf) {
    throw new Error(
      'No audible audio track found to export (the clip may be muted or have no decoded audio stream).'
    );
  }

  onStage?.('encoding');
  onProgress(60);

  const totalFrames = Math.max(1, Math.ceil(outDuration * sampleRate));
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);

  const fadeIn = Math.max(0, Math.min(clip.style.audioFadeIn ?? 0, outDuration / 2));
  const fadeOut = Math.max(0, Math.min(clip.style.audioFadeOut ?? 0, outDuration / 2));

  if (videoAudioBuf && !clip.style.muteAudio) {
    // Optionally reverse trimmed slice if clip.style.reverse is active
    let srcBuffer = videoAudioBuf;
    const startSec = Math.max(0, Math.min(clip.startTime, Math.max(0, videoAudioBuf.duration - 0.1)));
    const availDur = Math.max(0.1, Math.min(clipSpan, videoAudioBuf.duration - startSec));

    if (clip.style.reverse) {
      const startSample = Math.floor(startSec * videoAudioBuf.sampleRate);
      const lenSamples = Math.max(1, Math.floor(availDur * videoAudioBuf.sampleRate));
      const revBuf = offline.createBuffer(
        videoAudioBuf.numberOfChannels,
        lenSamples,
        videoAudioBuf.sampleRate
      );
      for (let ch = 0; ch < videoAudioBuf.numberOfChannels; ch++) {
        const srcData = videoAudioBuf.getChannelData(ch);
        const dstData = revBuf.getChannelData(ch);
        for (let i = 0; i < lenSamples; i++) {
          dstData[i] = srcData[Math.min(srcData.length - 1, startSample + lenSamples - 1 - i)] ?? 0;
        }
      }
      srcBuffer = revBuf;
    }

    const vSrc = offline.createBufferSource();
    vSrc.buffer = srcBuffer;
    vSrc.playbackRate.value = rate;

    const vGain = offline.createGain();
    const vol = Math.max(0, Math.min(2, (clip.style.volume ?? 100) / 100));
    if (fadeIn > 0.05) {
      vGain.gain.setValueAtTime(0.0001, 0);
      vGain.gain.linearRampToValueAtTime(vol, fadeIn);
    } else {
      vGain.gain.setValueAtTime(vol, 0);
    }
    if (fadeOut > 0.05) {
      vGain.gain.setValueAtTime(vol, Math.max(fadeIn, outDuration - fadeOut));
      vGain.gain.linearRampToValueAtTime(0.0001, outDuration);
    }

    vSrc.connect(vGain);
    vGain.connect(offline.destination);
    if (clip.style.reverse) {
      vSrc.start(0, 0, availDur);
    } else {
      vSrc.start(0, startSec, availDur);
    }
  }

  if (musicAudioBuf) {
    const mSrc = offline.createBufferSource();
    mSrc.buffer = musicAudioBuf;
    mSrc.loop = clip.style.musicLoop !== false;
    const mOffset = Math.max(0, Math.min(clip.style.musicStartOffset ?? 0, Math.max(0, musicAudioBuf.duration - 0.2)));

    const mGain = offline.createGain();
    const mVol = Math.max(0, Math.min(1.5, (clip.style.musicVolume ?? 45) / 100));
    if (fadeIn > 0.05) {
      mGain.gain.setValueAtTime(0.0001, 0);
      mGain.gain.linearRampToValueAtTime(mVol, fadeIn);
    } else {
      mGain.gain.setValueAtTime(mVol, 0);
    }
    if (fadeOut > 0.05) {
      mGain.gain.setValueAtTime(mVol, Math.max(fadeIn, outDuration - fadeOut));
      mGain.gain.linearRampToValueAtTime(0.0001, outDuration);
    }

    mSrc.connect(mGain);
    mGain.connect(offline.destination);
    mSrc.start(0, mOffset, outDuration);
  }

  onProgress(80);
  const rendered = await offline.startRendering();
  if (signal?.aborted) throw new Error('Export cancelled.');

  onProgress(94);
  const wavBlob = encodeAudioBufferToWav(rendered);

  onProgress(100);
  onStage?.('ready');

  return {
    blob: wavBlob,
    extension: 'wav',
    mimeType: 'audio/wav',
    width: 0,
    height: 0,
    sizeBytes: wavBlob.size,
    fileName: `${baseFilename}.wav`,
  };
}

/**
 * 100% Local In-Browser Video Clip Exporter.
 * Renders every frame (aspect framing, color grade, captions, hook banner, overlays, watermark,
 * progress bar, speed, reverse, fades) on an offscreen canvas and mixes audio + optional music
 * via Web Audio API + MediaRecorder directly in the user's browser with zero server calls.
 */
export async function exportClipAsVideo(opts: {
  videoUrl: string;
  musicTrack?: MusicTrackMeta | null;
  clip: VideoClip;
  quality: ExportQualityKey;
  fps?: ExportFps;
  includeCutPulseWatermark?: boolean;
  onProgress: (percent: number) => void;
  onStage?: (stage: ExportStage) => void;
  signal?: AbortSignal;
}): Promise<ExportClipResult> {
  const {
    videoUrl,
    musicTrack,
    clip,
    quality,
    fps = 30,
    includeCutPulseWatermark = true,
    onProgress,
    onStage,
    signal,
  } = opts;
  const preset = EXPORT_QUALITY_PRESETS[quality] ?? EXPORT_QUALITY_PRESETS['1080p'];

  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'This browser does not support local MediaRecorder video export. Try Chrome, Edge, Brave, or Safari.'
    );
  }

  const safeSlug =
    clip.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'cutpulse-clip';
  const baseFilename = `${safeSlug}-${clip.style.aspectRatio.replace(':', 'x')}-${preset.shortLabel.toLowerCase()}`;

  onStage?.('rendering');
  onProgress(2);

  // Create & resume AudioContext immediately while still inside the user's tap gesture
  let audioCtx: AudioContext | null = null;
  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextCtor) {
      audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    }
  } catch {
    audioCtx = null;
  }

  // Keep screen awake during export on supported Android/mobile browsers
  let wakeLock: { release: () => Promise<void> } | null = null;
  try {
    const navWithWake = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (navWithWake.wakeLock?.request) {
      wakeLock = await navWithWake.wakeLock.request('screen').catch(() => null);
    }
  } catch {
    wakeLock = null;
  }

  // Mount export <video> in DOM (visually invisible 2x2px) so Android Chrome/TWA NEVER throttles or freezes hardware decoding
  const video = document.createElement('video');
  video.src = videoUrl;
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.muted = Boolean(clip.style.muteAudio) || Boolean(clip.style.reverse);
  video.preload = 'auto';
  video.playbackRate = clip.style.playbackRate || 1;
  video.style.position = 'fixed';
  video.style.left = '0';
  video.style.top = '0';
  video.style.width = '2px';
  video.style.height = '2px';
  video.style.opacity = '0.001';
  video.style.pointerEvents = 'none';
  video.style.zIndex = '-1';
  document.body.appendChild(video);

  const detachVideoFromDom = () => {
    try {
      if (video.parentNode) video.parentNode.removeChild(video);
    } catch {
      // ignore
    }
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  };

  let musicAudioEl: HTMLAudioElement | null = null;
  if (musicTrack && (clip.style.musicVolume ?? 45) > 0) {
    musicAudioEl = document.createElement('audio');
    musicAudioEl.src = musicTrack.url;
    musicAudioEl.crossOrigin = 'anonymous';
    musicAudioEl.preload = 'auto';
    musicAudioEl.loop = clip.style.musicLoop !== false;
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        video.removeEventListener('canplay', done);
        video.removeEventListener('loadeddata', done);
        resolve();
      }, 15_000);
      const done = () => {
        window.clearTimeout(timer);
        video.removeEventListener('canplay', done);
        video.removeEventListener('loadeddata', done);
        resolve();
      };
      video.addEventListener('canplay', done);
      video.addEventListener('loadeddata', done);
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Failed to load source video locally for export.'));
      };
      video.load();
    });
  } catch (err) {
    detachVideoFromDom();
    throw err;
  }

  if (signal?.aborted) {
    detachVideoFromDom();
    throw new Error('Export cancelled.');
  }

  const activeRotation = clip.style.rotation || 0;
  const rawW = video.videoWidth || 1280;
  const rawH = video.videoHeight || 720;
  const effW = activeRotation === 90 || activeRotation === 270 ? rawH : rawW;
  const effH = activeRotation === 90 || activeRotation === 270 ? rawW : rawH;

  // Preserve crisp source resolution when exporting in Original ratio so we never blur by upscaling or needlessly downscaling
  const dims = getAspectDimensions(clip.style.aspectRatio, effW, effH);
  let outW: number;
  let outH: number;
  if (clip.style.aspectRatio === 'original') {
    const sourceLongEdge = Math.max(effW, effH);
    const maxLongEdge =
      quality === '480p'
        ? 854
        : quality === '720p'
          ? 1280
          : quality === '1080p'
            ? 1920
            : 2560;
    const fitScale = sourceLongEdge > maxLongEdge ? maxLongEdge / sourceLongEdge : 1;
    outW = Math.max(256, Math.round((effW * fitScale) / 2) * 2);
    outH = Math.max(256, Math.round((effH * fitScale) / 2) * 2);
  } else {
    outW = Math.max(256, Math.round((dims.width * preset.scale) / 2) * 2);
    outH = Math.max(256, Math.round((dims.height * preset.scale) / 2) * 2);
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    detachVideoFromDom();
    throw new Error('Canvas 2D context unavailable for local export.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const safeDuration =
    Number.isFinite(video.duration) && video.duration > 0 ? video.duration : clip.endTime;
  const clampedStart = Math.max(0, Math.min(clip.startTime, Math.max(0, safeDuration - 0.2)));
  const clampedEnd = Math.max(
    clampedStart + 0.2,
    Math.min(clip.endTime, safeDuration)
  );
  const startTarget = clip.style.reverse ? clampedEnd : clampedStart;

  const seekVideoAccurately = async (targetTime: number): Promise<void> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (Math.abs(video.currentTime - targetTime) <= 0.08 && video.readyState >= 2) {
        return;
      }
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('canplay', onCanPlay);
          resolve();
        }, 12_000);
        const onCanPlay = () => {
          if (Math.abs(video.currentTime - targetTime) <= 0.5 && video.readyState >= 2) {
            window.clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('canplay', onCanPlay);
            resolve();
          }
        };
        const onSeeked = () => {
          if (video.readyState >= 2) {
            window.clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('canplay', onCanPlay);
            resolve();
          }
        };
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('canplay', onCanPlay);
        try {
          video.currentTime = targetTime;
        } catch {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('canplay', onCanPlay);
          resolve();
        }
      });
    }
  };

  await seekVideoAccurately(startTarget);

  if (signal?.aborted) {
    detachVideoFromDom();
    throw new Error('Export cancelled.');
  }

  if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 4000);
      const onReady = () => {
        window.clearTimeout(timer);
        video.removeEventListener('canplay', onReady);
        resolve();
      };
      video.addEventListener('canplay', onReady);
    });
  }

  drawClipFrameToCanvas({
    ctx,
    canvasWidth: outW,
    canvasHeight: outH,
    video,
    style: clip.style,
    captions: clip.captions,
    currentTime: video.currentTime,
    clipStartTime: clampedStart,
    clipEndTime: clampedEnd,
    includeCutPulseWatermark,
  });

  // Capture local video + mixed audio stream without leaking sound to device speakers
  let keepAliveOsc: OscillatorNode | null = null;
  const canvasStream = canvas.captureStream(fps);
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  const clipDuration = Math.max(0.25, clampedEnd - clampedStart);
  const rate = Math.max(0.25, Math.min(4, clip.style.playbackRate || 1));
  const expectedOutSec = clipDuration / rate;

  try {
    if (!audioCtx) {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        audioCtx = new AudioContextCtor();
      }
    }
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const destNode = audioCtx.createMediaStreamDestination();
      const fadeIn = Math.max(0, Math.min(clip.style.audioFadeIn ?? 0, expectedOutSec / 2));
      const fadeOut = Math.max(0, Math.min(clip.style.audioFadeOut ?? 0, expectedOutSec / 2));
      const now = audioCtx.currentTime;

      // Silent audio keepalive ensures Chromium's MediaRecorder muxer NEVER stalls mid-clip on quiet or audio-less segments
      keepAliveOsc = audioCtx.createOscillator();
      const keepAliveGain = audioCtx.createGain();
      keepAliveGain.gain.setValueAtTime(0.00001, now);
      keepAliveOsc.connect(keepAliveGain);
      keepAliveGain.connect(destNode);
      keepAliveOsc.start(now);

      if (!clip.style.muteAudio && !clip.style.reverse) {
        const sourceNode = audioCtx.createMediaElementSource(video);
        const vGain = audioCtx.createGain();
        const targetVol = Math.max(0, Math.min(2, (clip.style.volume ?? 100) / 100));
        if (fadeIn > 0.05) {
          vGain.gain.setValueAtTime(0.0001, now);
          vGain.gain.linearRampToValueAtTime(targetVol, now + fadeIn);
        } else {
          vGain.gain.setValueAtTime(targetVol, now);
        }
        if (fadeOut > 0.05) {
          vGain.gain.setValueAtTime(targetVol, now + Math.max(fadeIn, expectedOutSec - fadeOut));
          vGain.gain.linearRampToValueAtTime(0.0001, now + expectedOutSec);
        }
        sourceNode.connect(vGain);
        vGain.connect(destNode);
      }

      if (musicAudioEl) {
        const musicNode = audioCtx.createMediaElementSource(musicAudioEl);
        const mGain = audioCtx.createGain();
        const mVol = Math.max(0, Math.min(1.5, (clip.style.musicVolume ?? 45) / 100));
        if (fadeIn > 0.05) {
          mGain.gain.setValueAtTime(0.0001, now);
          mGain.gain.linearRampToValueAtTime(mVol, now + fadeIn);
        } else {
          mGain.gain.setValueAtTime(mVol, now);
        }
        if (fadeOut > 0.05) {
          mGain.gain.setValueAtTime(mVol, now + Math.max(fadeIn, expectedOutSec - fadeOut));
          mGain.gain.linearRampToValueAtTime(0.0001, now + expectedOutSec);
        }
        musicNode.connect(mGain);
        mGain.connect(destNode);
      }

      const audioTrack = destNode.stream.getAudioTracks()[0];
      if (audioTrack) tracks.push(audioTrack);
    }
  } catch {
    video.muted = true;
  }

  const combinedStream = new MediaStream(tracks);
  const targetVideoBitrate = Math.round(
    preset.videoBitrate * (fps >= 60 ? 1.35 : 1)
  );

  // Prefer High/Main Profile H.264 MP4 (never low-quality Constrained Baseline L3.0 first!) or crisp VP9 WebM
  const preferredTypes = [
    { mime: 'video/mp4;codecs=avc1.64002A,mp4a.40.2', ext: 'mp4', cleanMime: 'video/mp4' },
    { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4', cleanMime: 'video/mp4' },
    { mime: 'video/mp4;codecs=avc1.4D4028,mp4a.40.2', ext: 'mp4', cleanMime: 'video/mp4' },
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4', cleanMime: 'video/mp4' },
    { mime: 'video/mp4', ext: 'mp4', cleanMime: 'video/mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', cleanMime: 'video/webm' },
    { mime: 'video/webm;codecs=h264,opus', ext: 'webm', cleanMime: 'video/webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', cleanMime: 'video/webm' },
    { mime: 'video/webm', ext: 'webm', cleanMime: 'video/webm' },
  ];

  let chosen = { mime: '', ext: 'webm', cleanMime: 'video/webm' };
  let recorder: MediaRecorder | null = null;
  for (const candidate of preferredTypes) {
    if (!MediaRecorder.isTypeSupported(candidate.mime)) continue;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType: candidate.mime,
        videoBitsPerSecond: targetVideoBitrate,
        audioBitsPerSecond: 256_000,
      });
      chosen = candidate;
      break;
    } catch {
      recorder = null;
    }
  }
  if (!recorder) {
    recorder = new MediaRecorder(combinedStream, {
      videoBitsPerSecond: targetVideoBitrate,
    });
  }
  const activeRecorder = recorder;

  const chunks: BlobPart[] = [];
  activeRecorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  type VideoWithFrameCallback = HTMLVideoElement & {
    requestVideoFrameCallback?: (cb: () => void) => number;
    cancelVideoFrameCallback?: (id: number) => void;
  };
  const rvfcVideo = video as VideoWithFrameCallback;

  // Render & record 100% locally in browser (2% -> 94%)
  const finalBlob = await new Promise<Blob>((resolve, reject) => {
    let watchdogId = 0;
    let rafId = 0;
    let rvfcId = 0;
    let reverseIntervalId = 0;
    let finishDelayId = 0;
    let finished = false;
    let recordingStartedAt = performance.now();
    let lastProgressWallMs = performance.now();
    let lastObservedVideoTime = video.currentTime;
    let lastRenderedVideoTime = -1;
    let lastRenderWallMs = 0;
    let stallRecoveryCount = 0;
    const frameMs = Math.max(16, Math.round(1000 / fps));
    // Generous safety cap so slower mobile devices NEVER truncate an actively exporting clip
    const absoluteMaxWallMs = Math.max(120_000, (expectedOutSec * 5 + 30) * 1000);
    const stallAbortMs = 22_000;

    const cleanup = () => {
      window.clearInterval(watchdogId);
      window.clearInterval(reverseIntervalId);
      window.clearTimeout(finishDelayId);
      cancelAnimationFrame(rafId);
      if (rvfcId && rvfcVideo.cancelVideoFrameCallback) {
        try {
          rvfcVideo.cancelVideoFrameCallback(rvfcId);
        } catch {
          // ignore
        }
      }
      video.removeEventListener('waiting', handlePlaybackInterruption);
      video.removeEventListener('stalled', handlePlaybackInterruption);
      video.removeEventListener('pause', handleUnexpectedPause);
      video.removeEventListener('ended', handleVideoEnded);
      video.pause();
      video.removeAttribute('src');
      video.load();
      detachVideoFromDom();
      if (musicAudioEl) {
        musicAudioEl.pause();
        musicAudioEl.removeAttribute('src');
        musicAudioEl.load();
      }
      if (keepAliveOsc) {
        try {
          keepAliveOsc.stop();
        } catch {
          // ignore
        }
      }
      tracks.forEach((t) => t.stop());
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
    };

    const renderCurrentFrame = (force = false) => {
      if (video.readyState < 2) return;
      const nowMs = performance.now();
      const vTime = video.currentTime;
      if (!force && Math.abs(vTime - lastRenderedVideoTime) < 0.002 && nowMs - lastRenderWallMs < 180) {
        return;
      }
      lastRenderedVideoTime = vTime;
      lastRenderWallMs = nowMs;
      drawClipFrameToCanvas({
        ctx,
        canvasWidth: outW,
        canvasHeight: outH,
        video,
        style: clip.style,
        captions: clip.captions,
        currentTime: Math.min(clampedEnd, Math.max(clampedStart, vTime)),
        clipStartTime: clampedStart,
        clipEndTime: clampedEnd,
        includeCutPulseWatermark,
      });
    };

    const finishRecording = () => {
      if (finished) return;
      finished = true;
      window.clearInterval(watchdogId);
      window.clearInterval(reverseIntervalId);
      cancelAnimationFrame(rafId);
      if (rvfcId && rvfcVideo.cancelVideoFrameCallback) {
        try {
          rvfcVideo.cancelVideoFrameCallback(rvfcId);
        } catch {
          // ignore
        }
      }
      // Draw the exact final frame cleanly before pausing & flushing encoder
      renderCurrentFrame(true);
      video.pause();
      musicAudioEl?.pause();
      onStage?.('encoding');
      onProgress(95);
      finishDelayId = window.setTimeout(() => {
        if (activeRecorder.state !== 'inactive') {
          try {
            activeRecorder.stop();
          } catch {
            const mimeType = chosen.cleanMime || chosen.mime || 'video/webm';
            const blob = new Blob(chunks, { type: mimeType });
            cleanup();
            resolve(blob);
          }
        }
      }, 90);
    };

    const handlePlaybackInterruption = () => {
      if (finished || clip.style.reverse) return;
      if (video.paused && video.currentTime < clampedEnd - 0.05) {
        video.play().catch(() => {});
      }
    };

    const handleUnexpectedPause = () => {
      if (finished || clip.style.reverse) return;
      if (video.currentTime < clampedEnd - 0.06 && !video.ended) {
        video.play().catch(() => {});
      }
    };

    const handleVideoEnded = () => {
      if (finished || clip.style.reverse) return;
      finishRecording();
    };

    const onAbort = () => {
      if (!finished) {
        finished = true;
        window.clearTimeout(finishDelayId);
        try {
          if (activeRecorder.state !== 'inactive') activeRecorder.stop();
        } catch {
          // ignore
        }
        cleanup();
        reject(new Error('Export cancelled.'));
      }
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    activeRecorder.onstop = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      const mimeType = chosen.cleanMime || chosen.mime || 'video/webm';
      const blob = new Blob(chunks, { type: mimeType });
      cleanup();
      onProgress(99);
      resolve(blob);
    };

    activeRecorder.onerror = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      cleanup();
      reject(new Error('Local browser video recorder failed during export.'));
    };

    if (clip.style.reverse) {
      // Reverse local rendering: step backwards cleanly from clampedEnd to clampedStart
      activeRecorder.start(500);
      if (musicAudioEl) {
        musicAudioEl.currentTime = Math.max(0, clip.style.musicStartOffset ?? 0);
        musicAudioEl.play().catch(() => {});
      }

      const stepSec = (frameMs / 1000) * rate;
      let cursor = clampedEnd;

      const stepReverse = () => {
        if (finished) return;
        renderCurrentFrame(true);
        const rawPct = Math.max(0, Math.min(1, (clampedEnd - cursor) / clipDuration));
        onProgress(Math.min(93, Math.max(3, Math.round(rawPct * 90) + 2)));

        cursor -= stepSec;
        if (cursor <= clampedStart + 0.02 || performance.now() - recordingStartedAt > absoluteMaxWallMs) {
          finishRecording();
          return;
        }
        try {
          video.currentTime = Math.max(clampedStart, cursor);
        } catch {
          finishRecording();
        }
      };

      reverseIntervalId = window.setInterval(stepReverse, frameMs);
      stepReverse();
      return;
    }

    video.addEventListener('waiting', handlePlaybackInterruption);
    video.addEventListener('stalled', handlePlaybackInterruption);
    video.addEventListener('pause', handleUnexpectedPause);
    video.addEventListener('ended', handleVideoEnded);

    const checkProgressAndEnd = () => {
      if (finished) return;
      const vTime = video.currentTime;
      const nowMs = performance.now();

      if (vTime > lastObservedVideoTime + 0.008) {
        lastObservedVideoTime = vTime;
        lastProgressWallMs = nowMs;
        stallRecoveryCount = 0;
      }

      const rawPct = Math.max(0, Math.min(1, (vTime - clampedStart) / clipDuration));
      onProgress(Math.min(93, Math.max(3, Math.round(rawPct * 90) + 2)));

      if (vTime >= clampedEnd - 0.025 || video.ended) {
        finishRecording();
        return;
      }

      // Recover automatically if Android decoder stalls mid-clip
      const stalledForMs = nowMs - lastProgressWallMs;
      if (stalledForMs > 2200 && stalledForMs < stallAbortMs) {
        if (video.paused) {
          video.play().catch(() => {});
        } else if (stalledForMs > 4500 && stallRecoveryCount < 4) {
          stallRecoveryCount += 1;
          lastProgressWallMs = nowMs - 1500;
          try {
            const nudgeTarget = Math.min(clampedEnd - 0.04, Math.max(clampedStart, vTime + 0.08));
            video.currentTime = nudgeTarget;
            video.play().catch(() => {});
          } catch {
            // ignore
          }
        }
      } else if (stalledForMs >= stallAbortMs || nowMs - recordingStartedAt > absoluteMaxWallMs) {
        cleanup();
        reject(
          new Error(
            'Your phone paused video decoding mid-export. Keep the screen on and try exporting again (or try 720p for very large files).'
          )
        );
      }
    };

    const scheduleVideoFrame = () => {
      if (finished) return;
      if (rvfcVideo.requestVideoFrameCallback) {
        rvfcId = rvfcVideo.requestVideoFrameCallback(() => {
          if (finished) return;
          renderCurrentFrame(false);
          checkProgressAndEnd();
          scheduleVideoFrame();
        });
      } else {
        rafId = requestAnimationFrame(() => {
          if (finished) return;
          if (performance.now() - lastRenderWallMs >= frameMs - 2) {
            renderCurrentFrame(false);
            checkProgressAndEnd();
          }
          scheduleVideoFrame();
        });
      }
    };

    const startCaptureLoops = () => {
      if (finished) return;
      recordingStartedAt = performance.now();
      lastProgressWallMs = recordingStartedAt;
      lastObservedVideoTime = video.currentTime;

      renderCurrentFrame(true);
      activeRecorder.start(500);
      if (musicAudioEl) {
        musicAudioEl.currentTime = Math.max(0, clip.style.musicStartOffset ?? 0);
        musicAudioEl.play().catch(() => {});
      }

      scheduleVideoFrame();
      // Lightweight 250ms watchdog handles progress/end/stall-recovery even if browser throttles rAF
      watchdogId = window.setInterval(() => {
        if (finished) return;
        renderCurrentFrame(false);
        checkProgressAndEnd();
      }, 250);
    };

    video
      .play()
      .then(startCaptureLoops)
      .catch(() => {
        video.muted = true;
        video
          .play()
          .then(startCaptureLoops)
          .catch((err) => {
            cleanup();
            reject(
              new Error(
                `Unable to start local playback for export: ${err instanceof Error ? err.message : String(err)}`
              )
            );
          });
      });
  });

  if (signal?.aborted) throw new Error('Export cancelled.');
  if (finalBlob.size < 512) {
    throw new Error('Exported clip was empty. Please play the clip briefly and try exporting again.');
  }

  onProgress(100);
  onStage?.('ready');

  return {
    blob: finalBlob,
    extension: chosen.ext,
    mimeType: chosen.cleanMime || chosen.mime || 'video/webm',
    width: outW,
    height: outH,
    sizeBytes: finalBlob.size,
    fileName: `${baseFilename}.${chosen.ext}`,
  };
}

/**
 * Generates a real playable 5.5-second multi-scene studio demo video
 * in the browser so users can immediately test real AI analysis, cutting,
 * caption customization, still capture, and video export.
 */
export async function generateSampleStudioVideo(
  backdropImageUrl: string,
  onProgress?: (percent: number) => void
): Promise<{ file: File; duration: number }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support in-browser video recording. Please upload an MP4 or WebM file instead.');
  }

  const width = 1280;
  const height = 720;
  const durationSec = 5.5;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = backdropImageUrl;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => resolve(), 3000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  let audioCtx: AudioContext | null = null;
  const stream = canvas.captureStream(30);
  const tracks = [...stream.getVideoTracks()];

  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioCtx = new AudioContextCtor();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }
    const dest = audioCtx.createMediaStreamDestination();
    const masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.08;
    masterGain.connect(dest);

    const notes = [220, 277.18, 329.63, 440];
    notes.forEach((freq, idx) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = audioCtx.currentTime + idx * 1.3;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 1.25);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(start);
      osc.stop(start + 1.3);
    });

    const audioTrack = dest.stream.getAudioTracks()[0];
    if (audioTrack) tracks.push(audioTrack);
  } catch {
    // Video-only fallback
  }

  const combined = new MediaStream(tracks);
  const candidateMimes = [
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', type: 'video/webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', type: 'video/webm' },
    { mime: 'video/webm', ext: 'webm', type: 'video/webm' },
    { mime: 'video/mp4', ext: 'mp4', type: 'video/mp4' },
  ];
  const picked = candidateMimes.find((c) => MediaRecorder.isTypeSupported(c.mime));

  const recorder = new MediaRecorder(
    combined,
    picked ? { mimeType: picked.mime, videoBitsPerSecond: 3_000_000 } : { videoBitsPerSecond: 3_000_000 }
  );
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const scenes = [
    {
      start: 0,
      end: 1.85,
      kicker: '01 · THE OPENING HOOK',
      headline: 'Stop publishing 40-minute recordings without a 15-second hook.',
      accent: '#E85D2A',
    },
    {
      start: 1.85,
      end: 3.7,
      kicker: '02 · WORKFLOW INSIGHT',
      headline: 'One studio take should power your blog, YouTube, Reels, and TikTok.',
      accent: '#38BDF8',
    },
    {
      start: 3.7,
      end: 6.0,
      kicker: '03 · CREATOR TAKEAWAY',
      headline: 'Frame the subject, burn crisp captions, and export directly in seconds.',
      accent: '#10B981',
    },
  ];

  return new Promise<{ file: File; duration: number }>((resolve, reject) => {
    const startMs = performance.now();
    let intervalId = 0;

    const cleanup = () => {
      window.clearInterval(intervalId);
      tracks.forEach((t) => t.stop());
      if (audioCtx) audioCtx.close().catch(() => {});
    };

    recorder.onstop = () => {
      cleanup();
      const fileType = picked?.type ?? 'video/webm';
      const fileExt = picked?.ext ?? 'webm';
      const blob = new Blob(chunks, { type: fileType });
      const file = new File([blob], `creator-studio-session-demo.${fileExt}`, { type: fileType });
      onProgress?.(100);
      resolve({ file, duration: durationSec });
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error('Unable to generate studio demo reel.'));
    };

    const drawFrame = () => {
      const elapsed = (performance.now() - startMs) / 1000;
      const pct = Math.min(99, Math.round((elapsed / durationSec) * 100));
      onProgress?.(pct);

      const scene = scenes.find((s) => elapsed >= s.start && elapsed < s.end) ?? scenes[scenes.length - 1];
      const zoom = 1 + (elapsed / durationSec) * 0.1;

      ctx.fillStyle = '#0B0D12';
      ctx.fillRect(0, 0, width, height);

      if (img.naturalWidth > 0) {
        const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight) * zoom;
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.save();
        ctx.filter = 'brightness(78%) contrast(108%)';
        ctx.drawImage(img, (width - dw) / 2 - elapsed * 8, (height - dh) / 2, dw, dh);
        ctx.restore();
      }

      const grad = ctx.createLinearGradient(0, height * 0.35, 0, height);
      grad.addColorStop(0, 'rgba(11,13,18,0.05)');
      grad.addColorStop(1, 'rgba(11,13,18,0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < 18; i++) {
        const barH = 12 + Math.abs(Math.sin(elapsed * 7 + i * 0.65)) * 42;
        ctx.fillStyle = i < 12 ? 'rgba(248,250,252,0.75)' : scene.accent;
        ctx.fillRect(72 + i * 10, height - 210 - barH, 5, barH);
      }

      ctx.fillStyle = scene.accent;
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(scene.kicker, 72, height - 165);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 42px "Plus Jakarta Sans", system-ui, sans-serif';
      const lines = wrapCanvasText(ctx, scene.headline, width - 160);
      lines.forEach((l, idx) => {
        ctx.fillText(l, 72, height - 110 + idx * 54);
      });

      if (elapsed >= durationSec) {
        window.clearInterval(intervalId);
        if (recorder.state !== 'inactive') recorder.stop();
      }
    };

    drawFrame();
    recorder.start(100);
    intervalId = window.setInterval(drawFrame, 33);
  });
}
