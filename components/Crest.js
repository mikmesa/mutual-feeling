/**
 * Mutual Feeling crest: a crowned heraldic eagle, wings raised, inside a double gold ring.
 * Pure SVG so it stays crisp at any size; `id` keeps gradient ids unique per instance.
 */
export default function Crest({ size = 48, id = 'crest', className = '' }) {
  const g = `${id}-gold`;
  const wing =
    'M56 50 C48 40 34 30 16 21 L22 29 L13 31 L21 37 L12 41 L21 45 L13 50 L22 54 L16 59 L26 60 L23 66 L35 62 L39 68 L46 61 C50 60 54 59 56 57 Z';
  return (
    <svg
      className={`crest ${className}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6e7b4" />
          <stop offset="0.55" stopColor="#d1aa55" />
          <stop offset="1" stopColor="#94701f" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="57" fill="none" stroke={`url(#${g})`} strokeWidth="2.5" />
      <circle cx="60" cy="60" r="51.5" fill="none" stroke={`url(#${g})`} strokeWidth="0.8" />
      <g fill={`url(#${g})`}>
        {/* crown */}
        <path d="M50 24 L52 14.5 L56.2 20 L60 10.5 L63.8 20 L68 14.5 L70 24 Z" />
        <rect x="50" y="25.4" width="20" height="2.4" rx="0.6" />
        {/* wings */}
        <path d={wing} />
        <path d={wing} transform="translate(120 0) scale(-1 1)" />
        {/* body */}
        <path d="M60 43 C67.5 47 68.5 61 64.5 73 L60 83 L55.5 73 C51.5 61 52.5 47 60 43 Z" />
        {/* tail */}
        <path d="M52 79 L55.5 97 L60 89 L64.5 97 L68 79 L60 85 Z" />
        {/* head with hooked beak, facing right */}
        <circle cx="59.5" cy="37.5" r="6.6" />
        <path d="M64.5 33.2 C70.5 32.2 76 35 76.4 40.6 C76.6 43 74.6 44.2 73.4 42.2 C72.4 40.4 70.2 39.6 66 41.2 Z" />
      </g>
      <circle cx="62" cy="36" r="1.25" fill="#0b1a2e" />
      <path d="M58.6 33.6 L64.4 34.6" stroke="#0b1a2e" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  );
}
