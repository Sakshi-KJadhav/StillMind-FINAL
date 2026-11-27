interface StillMindLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export function StillMindLogo({
  size = 'md',
  showWordmark = true,
}: StillMindLogoProps) {
  const iconDim =
    size === 'lg' ? 'w-10 h-10' : size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDim} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="stillmind-ring"
            x1="4"
            y1="4"
            x2="36"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="100%" stopColor="#A78BFA" />
          </linearGradient>
        </defs>
        {/* Outer calm water ripple */}
        <circle
          cx="20"
          cy="20"
          r="17"
          stroke="url(#stillmind-ring)"
          strokeOpacity="0.32"
          strokeWidth="1.5"
        />
        {/* Middle quiet breath arc */}
        <circle
          cx="20"
          cy="20"
          r="12"
          stroke="url(#stillmind-ring)"
          strokeOpacity="0.65"
          strokeWidth="1.5"
        />
        {/* Still horizon & serene crescent reflection */}
        <path
          d="M11 21.5C13.5 18.5 16.5 17 20 17C23.5 17 26.5 18.5 29 21.5"
          stroke="#0D9488"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M14 25.5H26"
          stroke="#7C3AED"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeOpacity="0.95"
        />
        <circle cx="20" cy="12.5" r="2" fill="#7C3AED" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display ${textSize} font-medium tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap`}
        >
          StillMind
        </span>
      )}
    </span>
  );
}
