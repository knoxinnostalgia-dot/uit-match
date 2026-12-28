interface Props {
  interests: number;
  academic: number;
  age: number;
  freeTime: number | null;
}

function Arc({
  index,
  value,
  color,
}: {
  index: number;
  value: number;
  color: string;
}) {
  const radius = 42 - index * 8;
  const length = 2 * Math.PI * radius;
  const dash = Math.max(0.08, value / 100) * length;
  return (
    <circle
      cx="56"
      cy="56"
      r={radius}
      fill="none"
      stroke={color}
      strokeWidth="5"
      strokeLinecap="round"
      strokeDasharray={`${dash} ${length}`}
      transform="rotate(-90 56 56)"
    />
  );
}

export default function ChemistryOrbit({ interests, academic, age, freeTime }: Props) {
  const time = freeTime ?? 0;
  return (
    <div className="orbit-wrap">
      <svg className="orbit" viewBox="0 0 112 112" aria-hidden="true">
        <circle cx="56" cy="56" r="42" className="orbit-track" />
        <circle cx="56" cy="56" r="34" className="orbit-track" />
        <circle cx="56" cy="56" r="26" className="orbit-track" />
        <circle cx="56" cy="56" r="18" className="orbit-track" />
        <Arc index={0} value={interests} color="var(--accent)" />
        <Arc index={1} value={academic} color="var(--lilac)" />
        <Arc index={2} value={age} color="var(--gold)" />
        <Arc index={3} value={time} color="var(--green)" />
        <circle cx="56" cy="56" r="7" fill="var(--accent)" />
      </svg>
      <ul className="orbit-legend">
        <li><span style={{ background: 'var(--accent)' }} /> Interests {interests}%</li>
        <li><span style={{ background: 'var(--lilac)' }} /> Academic {academic}%</li>
        <li><span style={{ background: 'var(--gold)' }} /> Age {age}%</li>
        <li><span style={{ background: 'var(--green)' }} /> Free time {freeTime === null ? '—' : `${freeTime}%`}</li>
      </ul>
    </div>
  );
}
