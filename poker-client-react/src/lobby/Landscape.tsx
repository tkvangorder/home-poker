const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** The painted dusk landscape behind the lobby's welcome. */
export function Landscape() {
  return (
    <svg className="art" viewBox="0 0 900 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#393571" />
          <stop offset=".36" stopColor="#e87689" />
          <stop offset=".6" stopColor="#ffbc73" />
          <stop offset="1" stopColor="#64498b" />
        </linearGradient>
        <path id="tree" d="M0 0l-7 24 4-2-9 20 6-2-11 19h34L6 40l6 2-9-20 4 2Z" />
      </defs>
      <rect width="900" height="300" fill="url(#sky)" />
      <circle cx="592" cy="138" r="97" fill="#ffbb73" opacity=".16" />
      <circle cx="592" cy="138" r="68" fill="#ffdf98" />
      {range(50).map((i) => (
        <circle key={i} cx={(i * 317) % 900} cy={(i * i) % 83} r={(i % 3) * 0.5} fill="ivory" />
      ))}
      <path fill="#a35279" d="M0 180L340 50 490 145 531 115 614 169 725 72 900 170V184H0" />
      <path fill="#593771" d="M0 175L320 48 424 134 460 105 557 181H0M620 181L751 88 780 116 834 55 900 120V181" />
      <path fill="#fa9d87" d="M460 105l-36 29 34-15 20 14ZM751 88l-73 52 65-34 12 9Z" />
      {range(32).map((i) => (
        <rect
          key={i}
          x={572 + Math.sin(i * 17) * i * 2}
          y={183 + i * 3.4}
          width={12 + i * 1.4}
          height="2"
          rx="1"
          fill="#ffd497"
          opacity=".75"
        />
      ))}
      {[0, 1].map((side) => (
        <g key={side} transform={side ? 'translate(1110 0) scale(-1 1)' : ''} fill="#211e46">
          <path d="M0 114L510 190 344 211 544 258 413 300H0Z" />
          {range(40).map((i) => (
            <use
              key={i}
              href="#tree"
              transform={`translate(${490 - i * 9} ${188 - i * 1.4}) scale(${0.18 + i * (1.3 + Math.sin(i * 23)) * 0.032}) translate(0 -59)`}
            />
          ))}
        </g>
      ))}
      <g fill="#10152e">
        {range(12).map((i) => (
          <use
            key={i}
            href="#tree"
            transform={`translate(${735 + i * 16} 302) scale(${1.6 + i * 0.21 + Math.sin(i * 11)}) translate(0 -59)`}
          />
        ))}
      </g>
      <path d="M560 58q7-2 11 5 3-8 12-9m14-12q6-1 9 4 4-7 10-7" fill="none" stroke="#372549" strokeWidth="2" />
    </svg>
  )
}
