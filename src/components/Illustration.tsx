// Original compact route illustration for the desk guide.
export function ParcelRoute() {
  return (
    <svg viewBox="0 0 194 90" fill="none" aria-hidden className="route-illustration">
      <defs>
        <pattern
          id="map"
          width="44"
          height="32"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-24)"
        >
          <path d="M0 2H44 M2 0V32 M21 14H44M21 14V32" stroke="#cce8df" strokeWidth="2" />
        </pattern>
        <linearGradient id="fade">
          <stop stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity=".2" />
        </linearGradient>
        <mask id="soft">
          <rect width="194" height="90" fill="url(#fade)" />
        </mask>
      </defs>
      <rect width="194" height="90" fill="url(#map)" opacity=".6" mask="url(#soft)" />
      <path
        d="M-8 66C22 52 27 83 58 69S105 30 117 48S144 69 171 35"
        stroke="#178878"
        strokeWidth="1.9"
        strokeDasharray="4 5"
        strokeLinecap="round"
      />
      <circle cx="170" cy="36" r="6" fill="#f26e24" fillOpacity=".18" />
      <circle cx="170" cy="36" r="2.4" fill="#f26e24" />
      <path d="M170 32c-4-6-10-10-10-16a10 10 0 1 1 20 0c0 6-7 12-10 16Z" fill="#ef732b" />
      <circle cx="170" cy="16" r="3.5" fill="white" />
      <g transform="translate(32 15) rotate(-8 40 30)">
        <ellipse cx="47" cy="54" rx="40" ry="4.5" fill="#10756b" opacity=".14" />
        <rect x="10" y="8" width="51" height="37" rx="4" fill="#159c8c" />
        <path d="M61 18h12q3 0 5 3l9 13v11H61Z" fill="#095c56" />
        <path d="M66 22h6q1 0 3 2l6 9H66Z" fill="#d9fcf4" />
        <path d="M87 39h-4" stroke="#f8ba64" strokeWidth="3" />
        <rect x="8" y="43" width="81" height="5" rx="2" fill="#194543" />
        <path d="m29 20 8-4 9 4v10l-9 5-8-5z" fill="white" />
        <path d="m29 20 8 4 9-4m-9 4v11m-4-17 9 4" stroke="#159c8c" strokeWidth="1.5" />
        {[24, 74].map((x) => (
          <g key={x}>
            <circle cx={x} cy="47" r="7.6" fill="#163c3b" />
            <circle cx={x} cy="47" r="3.3" fill="#c8eae5" />
          </g>
        ))}
        <path
          d="M0 24h15M-7 30h18m-11 6h11"
          stroke="#56c2ad"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}
