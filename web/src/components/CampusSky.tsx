// Original layered evening illustration for the signed-out page.
function Lantern({ x, length }: { x: number; length: number }) {
  return (
    <g transform={`translate(${x} ${length})`}>
      <path d="M0-260V0" stroke="#18182d" strokeWidth="3" />
      <g className="lamp">
        <circle cy="32" r="119" fill="url(#light)" />
        <path d="M-21 22h42l-5 42H-16Z" fill="#ffda92"/>
        <path d="M-26 22 -6 6v-6H6v6l20 16v4h-52ZM-18 62h36l-6 6h-24Z" fill="#20192d"/>
        <path d="M-21 24l5 41M21 24l-5 41M0 24v40" stroke="#281b2d" strokeWidth="3" />
      </g>
    </g>
  );
}

export default function CampusSky() {
  return (
    <section className="campus-sky" aria-label="UIT Match">
      <div className="campus-clouds" />
      <svg className="campus-art" viewBox="0 0 760 960" preserveAspectRatio="none" aria-hidden>
        <defs>
          <radialGradient id="light"><stop stopColor="#ffcc83" stopOpacity=".84" /><stop offset="1" stopColor="#ffaf57" stopOpacity="0" /></radialGradient>
          <linearGradient id="roof" x2="0" y2="1"><stop stopColor="#33304b" /><stop offset="1" stopColor="#110f25" /></linearGradient>
          <pattern id="windows" width="42" height="63" patternUnits="userSpaceOnUse">
            <path d="M9 51V26a11 11 0 0 1 22 0v25Z" fill="#ffbd85" opacity=".86" />
            <path d="M20 14v38M9 32h22" stroke="#34243c" strokeWidth="3" />
          </pattern>
          <path id="spark" d="M0-12Q1 0 9 0Q1 0 0 12Q-1 0-9 0Q-1 0 0-12" />
        </defs>
        <g fill="#fff5d9">
          <use href="#spark" x="160" y="194" /><use href="#spark" x="530" y="263"/>
          <use href="#spark" x="582" y="496" /><use href="#spark" x="202" y="587"/>
        </g>
        <path className="shooting" d="M460 163q46-28 156-53" fill="none" stroke="#fff3d9" pathLength="1" />
        <g fill="#55415c">
          {Array.from({length: 32}, (_,i) => <rect key={i} x={i*24} y={745 + 37*Math.sin(37*i)} width="28" height="170"/>)}
        </g>
        <circle cx="496" cy="706" r="155" fill="url(#light)" />
        <g fill="url(#roof)">
          <path d="M0 711h760v249H0z"/>
          <path d="M-20 716l39-41h221l32 41zm514 0 30-41h229l36 41z" />
          <path d="M250 711v-23l130-76 130 76v23Z"/>
          <path d="M256 687h248M254 700h252M0 704h248m264 0h248" stroke="#e69567" strokeWidth="2" />
          <circle cx="380" cy="661" r="16" fill="#fec98e" />
          <path d="M380 649v13l8 4" fill="none" stroke="#3f2b47" strokeWidth="3"/>
        </g>
        <path d="M0 712h760v134H0z" fill="url(#windows)"/>
        <path d="M0 753h760M0 816h760" stroke="#16142a" strokeWidth="7"/>
        <path d="M0 893Q420 782 760 890V960H0Z" fill="#100f21"/>
        <g fill="#161529">
          {Array.from({length: 46}, (_,i) => <circle key={i} cx={i*17} cy={866 - Math.abs(i-22)*3 + 14*Math.sin(i*11)} r={26+15*Math.sin(i*2.3)}/>)}
        </g>
        <Lantern x={622} length={226} /><Lantern x={551} length={157} />
        <path d="M0 0h760v960h-51V380C709-42 51-42 51 380v580H0Z" fill="#100f21"/>
        <path d="M36 960V380c0-444 688-444 688 0v580" stroke="#594051" strokeWidth="2" fill="none"/>
        <path d="M0 858h760M0 935h760" stroke="#100f21" strokeWidth="16"/>
        {Array.from({length: 22}, (_,i) => <path key={i} d={`M${i*36} 858v80`} stroke="#100f21" strokeWidth="8"/>)}
      </svg>
      <h1>See you<br /><em>between</em><br />classes.</h1>
    </section>
  );
}
