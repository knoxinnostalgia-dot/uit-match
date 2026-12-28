import { useRef, useState, type FormEvent } from 'react';
import CampusSky from '../components/CampusSky';
import Mascot from '../components/Mascot';
import SoundToggle from '../components/SoundToggle';
import { useAuth } from '../state';

export default function AuthPage({ onSuccess }: { onSuccess: (message: string) => void }) {
  const { signIn, signUp, meta } = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [pose, setPose] = useState<'rest' | 'curious' | 'shy'>('rest');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const signup = mode === 'up';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setError('');
    setBusy(true);
    try {
      if (signup) await signUp(email, password, adult);
      else await signIn(email, password);
      onSuccess(signup ? 'Account created' : 'Signed in');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="auth-split">
      <CampusSky />
      <section className="auth-panel" aria-labelledby="auth-title">
        <header className="auth-mast">
          <div className="entrance-brand">
            <svg viewBox="0 0 44 40" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden>
              <path d="M20 34C13 29 3 22 3 13 3 3 15 1 21 10 27 1 39 3 39 13c0 6-6 11-12 15-9 6-15 5-16 1-1-5 9-12 18-14" />
              <path fill="currentColor" stroke="none" d="M34 16q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
            </svg>
            <span>UIT <em>Match</em></span>
          </div>
          <SoundToggle />
        </header>
        <div className="auth-card">
          <div className="auth-greeting">
            <h2 id="auth-title" key={mode}>{signup ? <>Join <em>UIT Match</em></> : <>Welcome <em>back</em></>}</h2>
          </div>
          <p className="auth-note">Use your UIT email to {signup ? 'create your account' : 'sign in'}.</p>
          <div className="auth-choices" role="group" aria-label="Account access" data-mode={mode}>
            {(['in', 'up'] as const).map(item => (
              <button key={item} type="button" aria-pressed={mode === item} disabled={busy}
                onClick={() => { setMode(item); setError(''); }}>
                {item === 'in' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>
          <form onSubmit={submit} aria-busy={busy}>
            {error && <div role="alert" className="error-box">{error}</div>}
            <div className="credentials">
              <Mascot pose={pose} />
            <div className="field">
              <label className="label" htmlFor="email">University email</label>
              <input id="email" className="input" type="email" autoComplete="email" autoCapitalize="none"
                placeholder={`you@${meta?.allowedEmailDomains[0] ?? 'uit.edu.mm'}`}
                value={email} onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setPose('curious')} onBlur={() => setPose('rest')} readOnly={busy} required />
            </div>
            <div className="field">
              <label className="label" htmlFor="password">Password</label>
              <input id="password" className="input" type="password" autoComplete={signup ? 'new-password' : 'current-password'}
                placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)}
                onFocus={() => setPose('shy')} onBlur={() => setPose('rest')} required readOnly={busy} minLength={8} />
            </div>
            </div>
            {signup && <label className="check-line">
              <input type="checkbox" required checked={adult} onChange={e => setAdult(e.target.checked)} disabled={busy} />
              I confirm I’m 18 or older.
            </label>}
            <button className="btn auth-submit" type="submit" disabled={busy}>
              <span key={mode} role="status">{busy ? (signup ? 'Creating account…' : 'Signing in…') : (signup ? 'Create account' : 'Sign in')}</span>
              {busy ? <i className="busy-dot" aria-hidden /> :
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 12h16m-7-7 7 7-7 7" />
                </svg>}
            </button>
          </form>
          <p className="legal-note">18+ only · Be kind and use your own identity. Your email and full timetable stay private.</p>
        </div>
      </section>
    </main>
  );
}
