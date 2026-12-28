import type { Filters, Meta } from '../types';

export default function FilterFields({ meta, value, onChange }: {
  meta: Meta; value: Filters; onChange: (next: Filters) => void;
}) {
  const choices: [keyof Filters, string, (string | number)[]][] = [
    ['major', 'Major', meta.majors], ['year', 'Year', meta.studyYears], ['semester', 'Semester', meta.studySemesters],
    ['interest', 'Interest', meta.interests], ['intention', 'Intention', meta.intentions],
  ];
  return (
    <fieldset id="filters" className="privacy-fields">
      <legend>Discovery filters</legend>
      <p className="muted">You’ll only see people whose preferences also include you. Campus filters apply to visible details. Your choices stay private.</p>
      <div className="filter-grid">
        {choices.map(([key, label, items]) => <label className="label" key={key}>{label}
          <select className="select" value={value[key] ?? ''} onChange={e => {
            const pick = items.find(item => String(item) === e.target.value);
            onChange({ ...value, [key]: pick });
          }}>
            <option value="">Any</option>
            {items.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>)}
      </div>
      <button type="button" className="link-btn" onClick={() => onChange({})}>Clear filters</button>
    </fieldset>
  );
}
