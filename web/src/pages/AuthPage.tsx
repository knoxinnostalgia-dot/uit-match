import { api, ApiError } from '../api';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import CampusSky from '../components/CampusSky';
import Mascot from '../components/Mascot';
import SoundToggle from '../components/SoundToggle';
import { useAuth } from '../state';

export default function AuthPage({ onSuccess }: { onSuccess: (message: string) => void }) {
  const { authenticate, verify, complete, meta } = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [pose, setPose] = useState<'rest' | 'curious' | 'shy'>('rest');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const signup = mode === 'up';
  const demo = meta?.synthetic && !meta.ownerMail;

  const [setting, setSetting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [sent, setSent] = useState(false);
  const verifyRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!checking) return;
    verifyRef.current?.focus();
    const tick = window.setInterval(() => setWait(value => Math.max(0, value - 1)), 1000);
    return () => clearInterval(tick);
  }, [checking]);

  async function resend() {
    if (pending.current || wait > 0) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setSent(false);
    try {
      const response = await api<{ resendAfter: number }>('/api/auth/resend', { method: 'POST' });
      setCode('');
      setWait(response.resendAfter);
      setSent(true);
      verifyRef.current?.focus();
    } catch (err) {
      if (err instanceof ApiError) setWait(err.retryAfter);
      setError(err instanceof Error ? err.message : 'Please try again later.');
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setError('');
    setBusy(true);
    try {
      if (setting) await complete(email, password, adult);
      else if (checking) {
        const result = await verify(code);
        setCode('');
        setChecking(false);
        setPose('rest');
        if (result === 'password') {
          setSetting(true);
          return;
        }
        if (result === 'in') {
          setMode('in');
          setError('This address already has an account. Sign in with your password.');
          return;
        }
      } else {
        const cooldown = await authenticate(mode, email, password);
        if (cooldown) {
          setPassword('');
          setPose('rest');
          setWait(cooldown);
          setChecking(true);
          return;
        }
      }
      onSuccess(signup ? 'Account created' : 'Signed in');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function enterPreview(fresh: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await api('/api/auth/local-preview', { method: 'POST', body: { fresh } });
      window.location.replace('/');
    } catch {
      setError('Could not open the local preview.');
      setBusy(false);
      pending.current = false;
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
          {meta?.preview ? <section className="preview-access">
            <p className="eyebrow">Local preview · Fictional adults</p>
            <div className="auth-greeting"><h2 id="auth-title">Meet <em>UIT Match</em></h2></div>
            <p className="auth-note">No mail is sent. These sample profiles live in memory. Use fictional details only.</p>
            <div className="credentials">
              <Mascot pose={pose} />
              <button type="button" className="btn" onClick={() => enterPreview(false)} disabled={busy}
                onFocus={() => setPose('curious')} onBlur={() => setPose('rest')}>Explore as River</button>
              <button type="button" className="btn btn-ghost" onClick={() => enterPreview(true)} disabled={busy}
                onFocus={() => setPose('shy')} onBlur={() => setPose('rest')}>Try onboarding</button>
            </div>
            {error && <p role="alert">{error}</p>}
          </section> : <>
          {meta?.synthetic && <p className="eyebrow">Private preview · Fictional adults only</p>}
          <div className="auth-greeting">
            <h2 id="auth-title" key={checking ? 'code' : mode}>{setting ? <>Set a <em>password</em></> : checking ? (demo ? <>Demo <em>inbox</em></> : <>Check your <em>email</em></>) : signup ? <>Join <em>UIT Match</em></> : <>Welcome <em>back</em></>}</h2>
          </div>
          {setting ? <p className="auth-note">{demo ? 'Simulated mailbox confirmed. Use a disposable test password.' : 'Email confirmed. Choose a password you don’t use elsewhere.'}</p> : checking ? <p className="auth-note">{demo ? 'No email was sent. Confirm this fictional mailbox in the same browser within 10 minutes.' : 'Enter the eight-digit code from your inbox in this browser within 10 minutes.'}</p> : <>
          <p className="auth-note">{demo ? 'Use a made-up name at @campus.invalid and a disposable password. Never enter personal details.' : meta?.ownerMail ? 'Private mailbox test. Use only the approved address and a disposable password.' : signup ? 'We’ll send a one-time code to your campus inbox.' : 'Use your UIT email to sign in.'}</p>
          <div className="auth-choices" role="group" aria-label="Account access" data-mode={mode}>
            {(['in', 'up'] as const).map(item => (
              <button key={item} type="button" aria-pressed={mode === item} disabled={busy}
                onClick={() => { if (mode !== item) { setPassword(''); setAdult(false); } setMode(item); setError(''); }}>
                {item === 'in' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>
          </>}
          <form onSubmit={submit} aria-busy={busy}>
            {error && <div role="alert" className="error-box">{error}</div>}
            {checking && demo ? <p id="demo-inbox" role="status" className="auth-note">{email}</p> : checking ? <div className="credentials verify-field">
              <Mascot pose={pose} />
              <label className="label" htmlFor="code">Verification code</label>
              <input ref={verifyRef} id="code" className="input" inputMode="numeric" autoComplete="one-time-code"
                required pattern="[0-9]{8}" maxLength={8} placeholder="00000000" value={code} readOnly={busy}
                onChange={e => setCode(e.target.value)} onFocus={() => setPose('shy')} onBlur={() => setPose('rest')} />
              {sent && <p role="status">Use the newest code in your inbox.</p>}
            </div> : <>
            <div className="credentials">
              <Mascot pose={pose} />
            {!setting && <div className="field">
              <label className="label" htmlFor="email">{demo ? 'Fictional email' : meta?.ownerMail ? 'Approved test email' : 'University email'}</label>
              <input id="email" className="input" type="email" autoComplete={meta?.synthetic ? 'off' : 'email'} pattern={demo ? '.+@campus[.]invalid' : undefined} autoCapitalize="none"
                placeholder={meta?.ownerMail ? 'Approved test address' : `you@${meta?.allowedEmailDomains[0] ?? 'uit.edu.mm'}`}
                value={email} onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setPose('curious')} onBlur={() => setPose('rest')} readOnly={busy} required />
            </div>}
            {(!signup || setting) && <div className="field">
              <label className="label" htmlFor="password">Password</label>
              <input id="password" className="input" type="password" autoComplete={signup ? 'new-password' : 'current-password'}
                placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)}
                onFocus={() => setPose('shy')} onBlur={() => setPose('rest')} required readOnly={busy} minLength={8} maxLength={signup ? 256 : 1024} autoFocus={setting} />
            </div>}
            </div>
            {setting && <label className="check-line">
              <input type="checkbox" required checked={adult} onChange={e => setAdult(e.target.checked)} disabled={busy} />
              I confirm I’m 18 or older.
            </label>}
            {signup && !setting && meta && !meta.synthetic && !meta.emailDelivery && <p className="delivery-note" role="status">
              This preview has no campus email connection. New accounts need a verification code.
            </p>}
            </>}
            <button className="btn auth-submit" type="submit" disabled={busy}>
              <span key={mode} role="status">{setting ? (busy ? 'Creating account…' : 'Create account') : checking ? (busy ? 'Checking…' : demo ? 'Confirm demo mailbox' : 'Verify email') : busy ? (signup ? 'Requesting code…' : 'Signing in…') : (signup ? (demo ? 'Open demo inbox' : 'Send code') : 'Sign in')}</span>
              {busy ? <i className="busy-dot" aria-hidden /> :
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 12h16m-7-7 7 7-7 7" />
                </svg>}
            </button>
            {(checking || setting) && <div className="code-actions">
              <button className="link-btn" type="button" disabled={busy} onClick={() => {
                setSetting(false); setPassword(''); setAdult(false); setChecking(false); setCode(''); setError(''); setSent(false); setMode('in'); setPose('rest');
              }}>Back to sign in</button>
              {checking && !demo && <button type="button" className="link-btn" disabled={busy || wait > 0} onClick={resend}>
                {wait ? `Resend in ${wait}s` : 'Resend code'}
              </button>}
            </div>}
          </form></>}
          <p className="legal-note">18+ only · Be kind and use your own identity. Your email and full timetable stay private.</p>
        </div>
      </section>
    </main>
  );
}
