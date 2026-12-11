import React from 'react';
import { Clapperboard, Scissors, Sparkles, Camera, User as UserIcon } from 'lucide-react';

export type MobileNavTab = 'studio' | 'clips' | 'publishing' | 'stills';

interface MobileBottomNavProps {
  activeView: MobileNavTab;
  hasVideo: boolean;
  clipsCount: number;
  stillsCount: number;
  isSignedIn: boolean;
  onSelectView: (view: MobileNavTab) => void;
  onOpenAccount: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  hasVideo,
  clipsCount,
  stillsCount,
  isSignedIn,
  onSelectView,
  onOpenAccount,
}) => {
  return (
    <nav
      aria-label="App navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.09] bg-[#0C0F16]/95 backdrop-blur-md md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto grid h-[60px] max-w-lg grid-cols-5 items-stretch px-1">
        <button
          type="button"
          onClick={() => onSelectView('studio')}
          aria-current={activeView === 'studio' ? 'page' : undefined}
          className={`relative flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
            activeView === 'studio' ? 'text-[#A3F01C]' : 'text-[#94A3B8]'
          }`}
        >
          {activeView === 'studio' && (
            <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[#A3F01C]" />
          )}
          <Clapperboard className="h-[19px] w-[19px]" />
          <span className="text-[10px] font-semibold tracking-tight">Studio</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectView('clips')}
          aria-current={activeView === 'clips' ? 'page' : undefined}
          className={`relative flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
            activeView === 'clips'
              ? 'text-[#A3F01C]'
              : hasVideo
                ? 'text-[#94A3B8]'
                : 'text-[#64748B]'
          }`}
        >
          {activeView === 'clips' && (
            <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[#A3F01C]" />
          )}
          <span className="relative">
            <Scissors className="h-[19px] w-[19px]" />
            {clipsCount > 0 && (
              <span className="absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full bg-[#A3F01C] px-1 text-center font-mono text-[9px] font-bold leading-[15px] text-[#0B0D12]">
                {clipsCount}
              </span>
            )}
          </span>
          <span className="text-[10px] font-semibold tracking-tight">Clips</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectView('publishing')}
          aria-current={activeView === 'publishing' ? 'page' : undefined}
          className={`relative flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
            activeView === 'publishing' ? 'text-[#A3F01C]' : 'text-[#94A3B8]'
          }`}
        >
          {activeView === 'publishing' && (
            <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[#A3F01C]" />
          )}
          <Sparkles className="h-[19px] w-[19px]" />
          <span className="text-[10px] font-semibold tracking-tight">Kit</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectView('stills')}
          aria-current={activeView === 'stills' ? 'page' : undefined}
          className={`relative flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
            activeView === 'stills' ? 'text-[#A3F01C]' : 'text-[#94A3B8]'
          }`}
        >
          {activeView === 'stills' && (
            <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[#A3F01C]" />
          )}
          <span className="relative">
            <Camera className="h-[19px] w-[19px]" />
            {stillsCount > 0 && (
              <span className="absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full bg-[#8B5CF6] px-1 text-center font-mono text-[9px] font-bold leading-[15px] text-white">
                {stillsCount}
              </span>
            )}
          </span>
          <span className="text-[10px] font-semibold tracking-tight">Stills</span>
        </button>

        <button
          type="button"
          onClick={onOpenAccount}
          className="relative flex flex-col items-center justify-center gap-0.5 text-[#94A3B8] transition-transform active:scale-95 hover:text-white"
        >
          <span className="relative">
            <UserIcon className="h-[19px] w-[19px]" />
            {isSignedIn && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#A3F01C] ring-2 ring-[#0C0F16]" />
            )}
          </span>
          <span className="text-[10px] font-semibold tracking-tight">
            {isSignedIn ? 'Account' : 'Profile'}
          </span>
        </button>
      </div>
    </nav>
  );
};
