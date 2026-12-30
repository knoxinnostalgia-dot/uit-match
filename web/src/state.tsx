import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setViewer } from './api';
import type { Meta, OwnProfile } from './types';

type SessionResponse = { user: { moderator: boolean; id: number; emailVerified: boolean }; profile: OwnProfile | null };
type Challenge = { verificationRequired: true; resendAfter: number };

interface AuthValue {
  ready: boolean;
  signedIn: boolean;
  moderator: boolean;
  profile: OwnProfile | null;
  emailVerified: boolean;
  meta: Meta | null;
  authenticate: (mode: 'up' | 'in', email: string, password: string) => Promise<number>;
  verify: (code: string) => Promise<'password' | 'in' | 'done'>;
  complete: (email: string, password: string, adult: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setProfile: (profile: OwnProfile) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

function signalTabs() {
  try { localStorage.setItem('uitmatch.session-changed', String(Date.now())); } catch { /* Cookies still work. */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [ready, setReady] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [issue, setIssue] = useState('');
  const [retry, setRetry] = useState(0);

  const apply = useCallback((data: SessionResponse | null, broadcast = false) => {
    setViewer(data?.user.id ?? null);
    setSession(data);
    if (broadcast) signalTabs();
  }, []);

  useEffect(() => {
    try { localStorage.removeItem('uitmatch.token'); } catch { /* Legacy storage may be blocked. */ }
    function syncSession(e: StorageEvent) {
      if (e.key === 'uitmatch.session-changed' || !e.key) window.location.reload();
    }
    const expire = () => apply(null);
    const restore = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener('storage', syncSession);
    window.addEventListener('uit:expired', expire);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('storage', syncSession);
      window.removeEventListener('uit:expired', expire);
      window.removeEventListener('pageshow', restore);
    };
  }, [apply]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([api<Meta>('/api/meta', options), api<SessionResponse | undefined>('/api/auth/session', options)])
      .then(([config, data]) => {
        if (controller.signal.aborted) return;
        setMeta(config);
        apply(data ?? null);
        setReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setIssue('Can’t reach UIT Match. Check your connection and try again.');
      });
    return () => controller.abort();
  }, [apply, retry]);

  const setProfile = useCallback((profile: OwnProfile | null) =>
    setSession(prev => prev && { ...prev, profile }), []);

  const refreshProfile = useCallback(async () => {
    const data = await api<{ profile: OwnProfile }>('/api/profile/me');
    setProfile(data.profile);
  }, [setProfile]);

  const value = useMemo<AuthValue>(() => ({
    ready, signedIn: Boolean(session), meta,
    moderator: session?.user.moderator === true,
    emailVerified: session?.user.emailVerified === true,
    profile: session?.profile ?? null,
    authenticate: async (mode, email, password) => {
      const response = await api<SessionResponse | Challenge>(mode === 'up' ? '/api/auth/signup' : '/api/auth/login',
        { method: 'POST', body: mode === 'up' ? { email } : { email, password } });
      if ('verificationRequired' in response) return response.resendAfter;
      apply(response, true);
      return 0;
    },
    verify: async code => {
      const result = await api<SessionResponse | { passwordRequired: true } | { signInRequired: true }>(
        '/api/auth/verify', { method: 'POST', body: meta?.synthetic && !meta.ownerMail ? { confirmSyntheticMailbox: true } : { code } });
      if ('passwordRequired' in result) return 'password';
      if ('signInRequired' in result) return 'in';
      apply(result, true);
      return 'done';
    },
    complete: async (email, password, adult) => {
      const result = await api<SessionResponse>('/api/auth/complete', { method: 'POST', body: { email, password, adult } });
      apply(result, true);
    },
    signOut: async () => {
      await api('/api/auth/logout', { method: 'POST' });
      apply(null, true);
    },
    refreshProfile,
    setProfile,
  }), [ready, meta, session, apply, setProfile, refreshProfile]);

  if (issue) return <main className="boot"><div className="panel" role="alert">
    <p>{issue}</p>
    <button type="button" className="btn" onClick={() => { setIssue(''); setRetry(n => n + 1); }}>Try again</button>
  </div></main>;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
