import React from 'react';

interface CutPulseLogoProps {
  /** Compact horizontal lockup for navigation bar, or stacked emblem for intake/hero */
  variant?: 'navbar' | 'emblem';
  className?: string;
}

/**
 * Crisp vector rendition of the user-provided CutPulse logo:
 * Split crystalline play mark in lime green (left) and electric violet (right)
 * flanked by pulse waveform lines.
 */
export const CutPulseLogo: React.FC<CutPulseLogoProps> = ({
  variant = 'navbar',
  className = '',
}) => {
  if (variant === 'emblem') {
    return (
      <div className={`inline-flex flex-col items-center select-none ${className}`}>
        <svg
          viewBox="0 0 260 116"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-14 w-auto"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="cp-lime-lg" x1="88" y1="14" x2="132" y2="104" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#B8FF2C" />
              <stop offset="100%" stopColor="#7FD600" />
            </linearGradient>
            <linearGradient id="cp-purple-lg" x1="138" y1="14" x2="184" y2="96" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#D580FF" />
              <stop offset="100%" stopColor="#8E24F5" />
            </linearGradient>
          </defs>
          {/* Left Lime Pulse Waveform */}
          <circle cx="14" cy="58" r="3.5" fill="#A6F61E" />
          <path
            d="M17 58H42L48 45L54 73L62 32L70 84L77 50L82 58H102"
            stroke="#A6F61E"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Left Split Crystalline Play Facets (Lime) */}
          <path d="M98 16L138 35L108 50V26L98 16Z" fill="url(#cp-lime-lg)" stroke="#D9FF7A" strokeWidth="1.4" />
          <path d="M98 18L108 28V52H98V18Z" fill="#9AE814" stroke="#D9FF7A" strokeWidth="1.2" />
          <path d="M98 64H108V82L98 92V64Z" fill="#8CD90E" stroke="#D9FF7A" strokeWidth="1.2" />
          <path d="M139 38L114 78L105 74L131 35L139 38Z" fill="#C4FF57" stroke="#E5FF9E" strokeWidth="1.2" />
          <path d="M100 100L138 78L128 64L100 94V100Z" fill="url(#cp-lime-lg)" stroke="#D9FF7A" strokeWidth="1.4" />
          {/* Right Split Crystalline Play Facets (Violet) */}
          <path d="M168 18L142 60L150 64L174 26L168 18Z" fill="url(#cp-purple-lg)" stroke="#EBBFFF" strokeWidth="1.4" />
          <path d="M156 54L176 44L188 52L166 56L156 54Z" fill="#B54BFF" stroke="#EBBFFF" strokeWidth="1.2" />
          <path d="M144 82L186 62L174 78L140 94L144 82Z" fill="url(#cp-purple-lg)" stroke="#EBBFFF" strokeWidth="1.4" />
          {/* Right Violet Pulse Waveform */}
          <path
            d="M156 58H190L196 46L203 78L211 32L219 84L226 48L232 58H244"
            stroke="#B44CFF"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="246" cy="58" r="3.5" fill="#C46BFF" />
        </svg>
        <span className="mt-1 font-display text-lg font-bold tracking-tight whitespace-nowrap">
          <span className="text-[#A3F01C]">Cut</span>
          <span className="text-[#B44CFF]">Pulse</span>
        </span>
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1.5 sm:gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        viewBox="0 0 260 116"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 sm:h-7 w-auto shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cp-lime-sm" x1="88" y1="14" x2="132" y2="104" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#B8FF2C" />
            <stop offset="100%" stopColor="#7FD600" />
          </linearGradient>
          <linearGradient id="cp-purple-sm" x1="138" y1="14" x2="184" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#D580FF" />
            <stop offset="100%" stopColor="#8E24F5" />
          </linearGradient>
        </defs>
        <circle cx="14" cy="58" r="4" fill="#A6F61E" />
        <path
          d="M18 58H42L48 45L54 73L62 32L70 84L77 50L82 58H102"
          stroke="#A6F61E"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M98 16L138 35L108 50V26L98 16Z" fill="url(#cp-lime-sm)" />
        <path d="M98 18L108 28V52H98V18Z" fill="#9AE814" />
        <path d="M98 64H108V82L98 92V64Z" fill="#8CD90E" />
        <path d="M139 38L114 78L105 74L131 35L139 38Z" fill="#C4FF57" />
        <path d="M100 100L138 78L128 64L100 94V100Z" fill="url(#cp-lime-sm)" />
        <path d="M168 18L142 60L150 64L174 26L168 18Z" fill="url(#cp-purple-sm)" />
        <path d="M156 54L176 44L188 52L166 56L156 54Z" fill="#B54BFF" />
        <path d="M144 82L186 62L174 78L140 94L144 82Z" fill="url(#cp-purple-sm)" />
        <path
          d="M156 58H190L196 46L203 78L211 32L219 84L226 48L232 58H244"
          stroke="#B44CFF"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="246" cy="58" r="4" fill="#C46BFF" />
      </svg>
      <span className="font-display text-sm sm:text-base font-bold tracking-tight">
        <span className="text-[#A3F01C]">Cut</span>
        <span className="text-[#B44CFF]">Pulse</span>
      </span>
    </span>
  );
};
