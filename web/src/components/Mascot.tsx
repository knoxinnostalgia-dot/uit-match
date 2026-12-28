// The companion only receives a pose inferred from focus and blur.
export default function Mascot({ pose }: { pose: 'rest' | 'curious' | 'shy' }) {
  return (
    <svg className={`mascot is-${pose}`} viewBox="0 0 112 132" aria-hidden="true" focusable="false"
      stroke="#46253d" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <linearGradient id="starlight" x2="0" y2="1">
          <stop stopColor="#fff3ad"/><stop offset=".55" stopColor="#ffd16f"/><stop offset="1" stopColor="#ff8764"/>
        </linearGradient>
        <linearGradient id="pillow" x2="0" y2="1">
          <stop stopColor="#fff7f0"/><stop offset="1" stopColor="#cbb9f5"/>
        </linearGradient>
      </defs>
      <g className="buddy">
        <g className="buddy-head">
          <path d="M44 24Q55 1 67 24L77 41 96 45Q115 49 101 65L87 78 89 96Q92 117 74 108L56 98 38 108Q19 117 23 96L25 78 10 63Q-3 48 16 45L35 41Z"
            fill="url(#starlight)" stroke="#ffe7ab" strokeWidth="3"/>
          <path d="M11 54Q12 50 23 50M46 31Q52 17 57 20" fill="none" stroke="#fffbee" strokeWidth="4"/>
          <g className="buddy-face">
            <g fill="#ff8a7a" stroke="none">
              <ellipse cx="31" cy="75" rx="8" ry="5"/><ellipse cx="81" cy="75" rx="8" ry="5"/>
            </g>
            <g className="buddy-eyes">
              {[39,73].map(x => <g key={x}>
                <ellipse cx={x} cy="64" rx="6.5" ry="9" fill="#331f37"/>
                <circle cx={x-2} cy="60.5" r="3" fill="white" stroke="none"/>
                <circle cx={x+2} cy="68" r="1.6" fill="#ffcab3" stroke="none"/>
              </g>)}
            </g>
            <path className="buddy-closed" d="M31 60q7 8 14 0M67 60q7 8 14 0" fill="none" strokeWidth="3.5"/>
            <path d="M49 74Q56 77 63 74Q57 89 49 74Z" fill="#fa6884"/>
          </g>
        </g>
        <g className="buddy-cloud">
          <path d="M19 119C-2 119 1 94 20 95 24 79 45 80 50 91 59 70 88 77 90 95 111 91 116 119 95 119Q84 126 73 120 54 130 40 120Q26 125 19 119Z"
            stroke="#fff6ed" fill="url(#pillow)"/>
          <path d="M24 98Q27 87 38 89M60 89Q72 77 82 94" fill="none" stroke="white" strokeWidth="4"/>
          <path d="M53 115C30 101 49 95 54 103 63 92 75 104 53 115Z" fill="#ff8191" stroke="#e96985" strokeWidth="1.4"/>
        </g>
      </g>
      <path className="buddy-star" d="M94 11Q94 21 103 21 94 21 94 31 94 21 85 21 94 21 94 11" fill="#ffdd83" stroke="#ffdd83"/>
      <path d="M20 22Q20 28 26 28 20 28 20 34 20 28 14 28 20 28 20 22" fill="#fbc4e3" stroke="#fbc4e3"/>
    </svg>
  );
}
