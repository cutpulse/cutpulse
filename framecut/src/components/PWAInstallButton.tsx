import React, { useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install CutPulse App"
        aria-label="Install CutPulse App"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#A3F01C]/40 bg-[#A3F01C]/12 px-2.5 text-xs font-semibold text-[#A3F01C] transition-colors hover:bg-[#A3F01C]/20 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install CutPulse on iPhone / iPad"
          aria-label="Install CutPulse on iOS"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#A3F01C]/40 bg-[#A3F01C]/12 px-2.5 text-xs font-semibold text-[#A3F01C] transition-colors hover:bg-[#A3F01C]/20 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Install</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Install CutPulse on iPhone or iPad"
          >
            <div className="w-full max-w-sm rounded-2xl border border-white/12 bg-[#11151F] p-5 text-[#F1F5F9] shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">Install CutPulse on iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="rounded-lg p-1 text-[#94A3B8] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[#CBD5E1] list-decimal list-inside">
                <li>
                  Tap the <strong className="text-white">Share</strong> button in your Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#A3F01C]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-white">Add</strong> to launch CutPulse full-screen.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg bg-[#A3F01C] py-2 text-xs font-bold text-[#0B0D12] hover:bg-[#BEF264] cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
