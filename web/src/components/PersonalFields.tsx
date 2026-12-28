import { useState } from 'react';
import type { Meta, OwnProfile, PersonalPrompt } from '../types';

export function usePersonalFields(profile?: OwnProfile | null) {
  const [intention, setIntention] = useState(profile?.intention ?? '');
  const [campusVisible, setCampusVisible] = useState(profile?.campusVisible ?? false);
  const [prompts, setPrompts] = useState<PersonalPrompt[]>(profile?.prompts ?? []);
  const [consent, setConsent] = useState(profile?.consented ?? false);
  const [paused, setPaused] = useState(profile?.paused ?? true);
  return { intention, setIntention, campusVisible, setCampusVisible, prompts, setPrompts,
    consent, setConsent, paused, setPaused,
    payload: { intention, campusVisible, prompts, paused, consent: consent && !profile?.consented } };
}

type Fields = ReturnType<typeof usePersonalFields>;

export function PersonalFields({ fields, meta }: { fields: Fields; meta: Meta }) {
  const { prompts, setPrompts, campusVisible, setCampusVisible, intention, setIntention } = fields;
  const edit = (index: number, change: Partial<PersonalPrompt>) =>
    setPrompts(prompts.map((p, i) => index === i ? { ...p, ...change } : p));
  return (
    <>
      <label className="check-line">
        <input type="checkbox" checked={campusVisible} onChange={e => setCampusVisible(e.target.checked)} />
        Show my major, year and semester on my profile
      </label>
      <div className="field">
        <label htmlFor="intention" className="label">What are you looking for?</label>
        <select id="intention" className="select" value={intention} onChange={e => setIntention(e.target.value)}>
          <option value="">Keep this private</option>
          {meta.intentions.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
      <div className="field prompt-editor">
        <p className="label">Conversation starters</p>
        {prompts.map((item, i) => (
          <div key={i} className="answer-block">
            <select className="select" aria-label={`Prompt ${i + 1}`} value={item.question} onChange={e => edit(i, { question: e.target.value })}>
              {meta.prompts.map(value => <option key={value} disabled={prompts.some((p,j) => j !== i && p.question === value)}>{value}</option>)}
            </select>
            <textarea className="textarea" value={item.answer} placeholder="Give them something to ask you about…"
              aria-label={`Answer ${i + 1}`} maxLength={160} onChange={e => edit(i, { answer: e.target.value })} />
            <button type="button" className="link-btn" onClick={() => setPrompts(prompts.filter((_, j) => i !== j))}>Remove prompt</button>
          </div>
        ))}
        {prompts.length < 3 && <button type="button" className="btn btn-sm btn-ghost"
          onClick={() => setPrompts([...prompts, { question: meta.prompts.find(q => !prompts.some(p => p.question === q))!, answer: '' }])}>
          + Add a prompt
        </button>}
      </div>
    </>
  );
}

export function Visibility({ fields, existing = false }: { fields: Fields; existing?: boolean }) {
  return (
    <fieldset className="privacy-fields">
      <legend>Discovery</legend>
      {!existing && <label className="check-line">
        <input type="checkbox" checked={fields.consent} onChange={e => fields.setConsent(e.target.checked)} />
        I’m 18+ and agree to share my chosen display name, age and public profile when visible.
      </label>}
      <label className="check-line">
        <input type="checkbox" checked={!fields.paused} onChange={e => fields.setPaused(!e.target.checked)} />
        Show me in discovery
      </label>
      <p className="muted">While paused, you can still chat with existing matches. Your email and birthdate are never shown.</p>
    </fieldset>
  );
}
