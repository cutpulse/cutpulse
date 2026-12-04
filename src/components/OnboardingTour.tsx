import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Upload,
  Sliders,
  Camera,
  Download,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  X,
  ShieldCheck,
} from 'lucide-react';

export const ONBOARDING_STORAGE_KEY = 'cutpulse_onboarding_completed';

export function isOnboardingCompleted(uid?: string | null): boolean {
  try {
    if (localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'true') {
      return true;
    }
    if (uid && localStorage.getItem(`${ONBOARDING_STORAGE_KEY}_${uid}`) === 'true') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(uid?: string | null): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
    if (uid) {
      localStorage.setItem(`${ONBOARDING_STORAGE_KEY}_${uid}`, 'true');
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes.
  }
}

interface TourStep {
  id: string;
  title: string;
  badge: string;
  description: string;
  highlightNote: string;
  targetSelector: string;
  fallbackSelector?: string;
  icon: React.ReactNode;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'upload',
    title: 'Load Your Video',
    badge: '100% Local Processing',
    description:
      'Drop any MP4, MOV, or WebM file here — or click to pick one from your device. Your video stays in your browser memory with zero server uploads.',
    highlightNote: 'Private by default: nothing is uploaded to any database or cloud storage.',
    targetSelector: '[data-tour="upload-zone"]',
    fallbackSelector: '[data-tour="header-upload"]',
    icon: <Upload className="w-4 h-4 text-[#A3E635]" />,
  },
  {
    id: 'clips-quality',
    title: 'Set Clips & Quality',
    badge: '480p to 2K Control',
    description:
      'Choose how many clips to generate (up to 20 per batch), set your ideal clip duration range, and pick your export resolution from 480p up to 2K.',
    highlightNote: 'Tip: 720p or 1080p gives the fastest local exports on mobile and lower-memory devices.',
    targetSelector: '[data-tour="clips-quality"]',
    fallbackSelector: '[data-tour="header-quality"]',
    icon: <Sliders className="w-4 h-4 text-[#A3E635]" />,
  },
  {
    id: 'stills-watermark',
    title: 'Capture Stills & Watermark Options',
    badge: 'Free Removable Watermark',
    description:
      'Snap crisp PNG frames in Captured Stills, polish titles in Publishing Kit, and toggle the "Made with CutPulse" corner badge on or off anytime — 100% free.',
    highlightNote: 'All captured stills stay strictly in browser memory until you save or close the tab.',
    targetSelector: '[data-tour="stills-watermark"]',
    fallbackSelector: '[data-tour="nav-stills"]',
    icon: <Camera className="w-4 h-4 text-[#8B5CF6]" />,
  },
  {
    id: 'export',
    title: 'Export & Download Locally',
    badge: 'Direct to Device',
    description:
      'Hit Export when you are ready. Finished video clips, WAV audio, and PNG stills render locally in your browser and download straight to your device.',
    highlightNote: 'You can replay this guide anytime from the (?) button in the header or Profile menu.',
    targetSelector: '[data-tour="export-action"]',
    fallbackSelector: '[data-tour="header-upload"]',
    icon: <Download className="w-4 h-4 text-[#A3E635]" />,
  },
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface OnboardingTourProps {
  open: boolean;
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onComplete: () => void;
  onSkip: () => void;
}

export const OnboardingTour: React.FC<OnboardingTourProps> = ({
  open,
  stepIndex,
  onStepChange,
  onComplete,
  onSkip,
}) => {
  const safeIndex = Math.max(0, Math.min(TOUR_STEPS.length - 1, stepIndex));
  const step = TOUR_STEPS[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === TOUR_STEPS.length - 1;

  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const cardRef = useRef<HTMLDivElement | null>(null);

  const measureTarget = useCallback(() => {
    if (!open || typeof window === 'undefined') {
      setTargetRect(null);
      return;
    }

    setViewport({ w: window.innerWidth, h: window.innerHeight });

    const findVisibleElement = (selector?: string): HTMLElement | null => {
      if (!selector) return null;
      const nodes = document.querySelectorAll(selector);
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i] as HTMLElement;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return el;
        }
      }
      return null;
    };

    const el =
      findVisibleElement(step.targetSelector) ||
      findVisibleElement(step.fallbackSelector);

    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    const isOffscreen =
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right < 0 ||
      rect.left > window.innerWidth;

    if (isOffscreen) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      window.setTimeout(() => {
        const updated = el.getBoundingClientRect();
        if (updated.width > 0 && updated.height > 0) {
          setTargetRect({
            top: updated.top,
            left: updated.left,
            width: updated.width,
            height: updated.height,
          });
        }
      }, 280);
      return;
    }

    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [open, step.targetSelector, step.fallbackSelector]);

  useEffect(() => {
    if (!open) return;
    measureTarget();

    const handleReposition = () => measureTarget();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkip();
      } else if (e.key === 'ArrowRight') {
        if (isLast) {
          onComplete();
        } else {
          onStepChange(safeIndex + 1);
        }
      } else if (e.key === 'ArrowLeft' && !isFirst) {
        onStepChange(safeIndex - 1);
      }
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('keydown', handleKeyDown);

    const timer = window.setTimeout(measureTarget, 150);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, measureTarget, onSkip, onComplete, onStepChange, isFirst, isLast, safeIndex]);

  if (!open) return null;

  const isMobile = viewport.w < 640;
  const cardWidth = isMobile ? Math.min(viewport.w - 24, 380) : 376;
  const estimatedCardHeight = 288;
  const margin = 16;

  // Compute non-blocking card coordinates safely within the viewport
  let cardStyle: React.CSSProperties;
  if (isMobile || !targetRect) {
    cardStyle = {
      position: 'fixed',
      left: '50%',
      bottom: isMobile ? 16 : 28,
      transform: 'translateX(-50%)',
      width: cardWidth,
      maxWidth: 'calc(100vw - 24px)',
    };
  } else {
    const spaceBelow = viewport.h - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = viewport.w - (targetRect.left + targetRect.width);
    const spaceLeft = targetRect.left;

    let top = viewport.h - estimatedCardHeight - margin;
    let left = Math.max(
      margin,
      Math.min(
        targetRect.left + targetRect.width / 2 - cardWidth / 2,
        viewport.w - cardWidth - margin
      )
    );

    if (spaceBelow >= estimatedCardHeight + 24) {
      top = targetRect.top + targetRect.height + 14;
    } else if (spaceAbove >= estimatedCardHeight + 24) {
      top = targetRect.top - estimatedCardHeight - 14;
    } else if (spaceRight >= cardWidth + 24) {
      left = targetRect.left + targetRect.width + 14;
      top = Math.max(
        margin,
        Math.min(targetRect.top, viewport.h - estimatedCardHeight - margin)
      );
    } else if (spaceLeft >= cardWidth + 24) {
      left = targetRect.left - cardWidth - 14;
      top = Math.max(
        margin,
        Math.min(targetRect.top, viewport.h - estimatedCardHeight - margin)
      );
    } else {
      // Fallback: anchor neatly at bottom-right so central workspace stays unobstructed
      left = Math.max(margin, viewport.w - cardWidth - 24);
      top = Math.max(margin, viewport.h - estimatedCardHeight - 24);
    }

    top = Math.max(margin, Math.min(top, viewport.h - estimatedCardHeight - margin));
    left = Math.max(margin, Math.min(left, viewport.w - cardWidth - margin));

    cardStyle = {
      position: 'fixed',
      top,
      left,
      width: cardWidth,
    };
  }

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none"
      role="dialog"
      aria-modal="false"
      aria-label={`CutPulse Quick Guide — Step ${safeIndex + 1} of ${TOUR_STEPS.length}: ${step.title}`}
    >
      {/* Subtle non-blocking highlight ring around the active UI element */}
      {targetRect && (
        <div
          className="fixed pointer-events-none rounded-2xl transition-all duration-300 ease-out"
          style={{
            top: Math.max(4, targetRect.top - 6),
            left: Math.max(4, targetRect.left - 6),
            width: Math.min(viewport.w - 8, targetRect.width + 12),
            height: Math.min(viewport.h - 8, targetRect.height + 12),
            border: '2px solid #A3E635',
            boxShadow:
              '0 0 0 4px rgba(139, 92, 246, 0.28), 0 0 28px rgba(163, 230, 53, 0.25)',
          }}
        />
      )}

      {/* Interactive dark tour card */}
      <div
        ref={cardRef}
        style={cardStyle}
        className="pointer-events-auto rounded-2xl bg-[#11151F]/98 backdrop-blur-xl border border-[#8B5CF6]/45 shadow-[0_20px_60px_rgba(0,0,0,0.72),0_0_0_1px_rgba(163,230,53,0.16)] overflow-hidden text-[#F3F4F6] transition-all duration-200"
      >
        {/* Top gradient accent stripe */}
        <div className="h-1 w-full bg-gradient-to-r from-[#A3E635] via-[#8B5CF6] to-[#A3E635]" />

        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Header row: Step count + Skip */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#A3E635]/12 border border-[#A3E635]/35 flex items-center justify-center shrink-0">
                {step.icon}
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#A3E635]">
                  Step {safeIndex + 1} of {TOUR_STEPS.length}
                </p>
                <p className="text-[11px] font-medium text-[#C4B5FD] truncate">
                  {step.badge}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onSkip}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08] transition-colors shrink-0 cursor-pointer"
            >
              <span>Skip Tour</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Step progress segments */}
          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {TOUR_STEPS.map((s, idx) => {
              const active = idx === safeIndex;
              const completed = idx < safeIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onStepChange(idx)}
                  title={`Go to Step ${idx + 1}: ${s.title}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    active
                      ? 'bg-[#A3E635] shadow-[0_0_10px_rgba(163,230,53,0.6)]'
                      : completed
                        ? 'bg-[#8B5CF6]'
                        : 'bg-white/[0.12] hover:bg-white/[0.22]'
                  }`}
                />
              );
            })}
          </div>

          {/* Body content */}
          <div className="space-y-2">
            <h3 className="text-sm sm:text-[15px] font-bold text-white tracking-tight flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
              <span>{step.title}</span>
            </h3>
            <p className="text-xs leading-relaxed text-[#D1D5DB]">
              {step.description}
            </p>
            <div className="flex items-start gap-2 rounded-xl bg-[#8B5CF6]/10 border border-[#8B5CF6]/25 px-3 py-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A3E635] shrink-0 mt-0.5" />
              <p className="text-[11px] leading-snug text-[#D8B4FE]">
                {step.highlightNote}
              </p>
            </div>
          </div>

          {/* Footer buttons */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => onStepChange(Math.max(0, safeIndex - 1))}
              disabled={isFirst}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#D1D5DB] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="flex items-center gap-2">
              {isLast ? (
                <button
                  type="button"
                  onClick={onComplete}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-[#A3E635] hover:bg-[#BEF264] text-[#0B0E14] shadow-[0_0_20px_rgba(163,230,53,0.3)] transition-colors cursor-pointer"
                >
                  <span>Get Started</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onStepChange(safeIndex + 1)}
                  className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-bold bg-[#A3E635] hover:bg-[#BEF264] text-[#0B0E14] shadow-[0_0_20px_rgba(163,230,53,0.25)] transition-colors cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
