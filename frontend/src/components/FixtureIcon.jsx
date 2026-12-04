import React from 'react'

/**
 * 电器剪影：统一 48×48 线稿，2px 描边，主形体填 9% 当前色。
 * 只吃 currentColor，颜色完全由容器决定，便于在深/浅底上复用。
 */
const SHAPES = {
  tv: (
    <>
      <rect className="fl" x="4.5" y="8" width="39" height="25" rx="3" />
      <path d="M24 33v5.5M15.5 38.5h17" />
    </>
  ),
  monitor: (
    <>
      <rect className="fl" x="5.5" y="7" width="37" height="23" rx="2.5" />
      <path d="M20 30l-1.8 8M28 30l1.8 8M15 38h18" />
    </>
  ),
  speaker: (
    <>
      <rect className="fl" x="14.5" y="4.5" width="19" height="39" rx="3.5" />
      <circle cx="24" cy="14" r="3.8" />
      <circle cx="24" cy="30.5" r="6.5" />
      <circle cx="24" cy="30.5" r="2.2" />
    </>
  ),
  console: (
    <>
      <rect className="fl" x="4.5" y="17.5" width="39" height="13" rx="4" />
      <path d="M11 24h9" />
      <circle cx="31.5" cy="24" r="2" />
      <circle cx="37" cy="24" r="2" />
    </>
  ),
  router: (
    <>
      <rect className="fl" x="6.5" y="27" width="35" height="11" rx="3" />
      <path d="M15 27V17.5M24 27V13M33 27V17.5" />
      <circle cx="15" cy="16" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="24" cy="11.5" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="33" cy="16" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="32.5" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  printer: (
    <>
      <rect className="fl" x="5.5" y="18" width="37" height="15" rx="3" />
      <path d="M14 18V8.5h20V18" />
      <rect className="fl" x="12.5" y="28" width="23" height="12" rx="1.5" />
      <path d="M17 33.5h14" />
    </>
  ),
  fridge: (
    <>
      <rect className="fl" x="12" y="4" width="24" height="40" rx="3" />
      <path d="M12 20.5h24" />
      <path d="M17 9.5v4.5M17 25v5" />
    </>
  ),
  microwave: (
    <>
      <rect className="fl" x="4.5" y="13" width="39" height="22" rx="3" />
      <rect x="8.5" y="17" width="19" height="14" rx="1.5" />
      <path d="M32 19h8M32 24h8M32 29h8" />
    </>
  ),
  oven: (
    <>
      <rect className="fl" x="6.5" y="7" width="35" height="34" rx="3" />
      <path d="M6.5 16.5h35" />
      <rect x="10.5" y="20.5" width="27" height="16.5" rx="1.5" />
      <circle cx="12.5" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </>
  ),
  water: (
    <>
      <rect className="fl" x="12" y="19" width="24" height="25" rx="3" />
      <path className="fl" d="M17.5 19v-3.5c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5V19z" />
      <path d="M24 30v4.5" />
      <rect x="20" y="34.5" width="8" height="4" rx="1.2" />
    </>
  ),
  washer: (
    <>
      <rect className="fl" x="9" y="5" width="30" height="38" rx="3" />
      <path d="M9 14.5h30" />
      <circle cx="24" cy="28" r="9" />
      <circle cx="24" cy="28" r="4.5" />
      <circle cx="14" cy="9.8" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  aircon: (
    <>
      <rect className="fl" x="3.5" y="12" width="41" height="15" rx="4" />
      <path d="M8 21.5h32" />
      <path d="M9 30.5c.4 2.6 1.8 3.6 3.8 3.6M18 30.5c.4 3.6 1.8 4.6 3.8 4.6M27 30.5c.4 2.6 1.8 3.6 3.8 3.6" />
    </>
  ),
  purifier: (
    <>
      <rect className="fl" x="13" y="4" width="22" height="40" rx="4" />
      <circle cx="24" cy="13" r="4" />
      <path d="M18 24h12M18 29h12M18 34h12" />
    </>
  ),
  fan: (
    <>
      <circle className="fl" cx="24" cy="19" r="13" />
      <circle cx="24" cy="19" r="3.5" />
      <path d="M24 19c-4.6-1.6-6.6-5-6.1-8.6M24 19c4.6-1.6 6.6-5 6.1-8.6M24 19c1.6 4.6 1.2 7.2-.9 8.7" />
      <path d="M24 32v6M17 40h14" />
    </>
  ),
  aquarium: (
    <>
      <rect className="fl" x="4.5" y="11" width="39" height="24" rx="2.5" />
      <path d="M4.5 18h39" strokeDasharray="3 3" />
      <path d="M18 26.5c2-2.6 5.2-2.6 6.8 0-1.6 2.6-4.8 2.6-6.8 0z" />
      <path d="M18 26.5l-3.2 1.9v-3.8z" />
      <path d="M10 35v4.5h28V35" />
    </>
  ),
  safe: (
    <>
      <rect className="fl" x="5" y="5" width="38" height="38" rx="3" />
      <rect x="10" y="10" width="28" height="28" rx="2" />
      <circle cx="27.5" cy="24" r="4.5" />
      <path d="M27.5 19.5v-2M27.5 28.5v2M23 24h-2M32 24h2M15.5 24h3" />
    </>
  ),
  other: (
    <>
      <rect className="fl" x="8" y="8" width="32" height="32" rx="4" />
      <path d="M24 17v14M17 24h14" />
    </>
  ),
}

export default function FixtureIcon({ name, className = '' }) {
  return (
    <svg
      className={'fx-svg ' + className}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[name] || SHAPES.other}
    </svg>
  )
}
