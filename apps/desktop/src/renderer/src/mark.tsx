export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="16" cy="16" r="9.2" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" />
      <path d="M4.5 18.5h5.2l2.7-8 3.1 12 2.8-8 2.6 4h6.6" fill="none" stroke="var(--ai)" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="15.5" cy="22.5" r="1.7" fill="var(--ai)" />
    </svg>
  )
}

export function ScopeBackdrop() {
  return (
    <svg className="scope-backdrop" viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="ai-glow" cx="82%" cy="38%" r="46%">
          <stop offset="0%" stopColor="var(--ai)" stopOpacity="0.22" />
          <stop offset="62%" stopColor="var(--ai)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1280" height="800" fill="url(#ai-glow)" />
      <g fill="none" stroke="var(--trace)" strokeWidth="1.25">
        <circle cx="640" cy="430" r="86" />
        <circle cx="640" cy="430" r="176" />
        <circle cx="640" cy="430" r="286" />
        <circle cx="640" cy="430" r="420" />
        <path d="M40 560h250l62-58 70 96 78-112 64 74H1240" />
        <path d="M80 250h160l48 36h240" opacity="0.7" />
      </g>
    </svg>
  )
}
