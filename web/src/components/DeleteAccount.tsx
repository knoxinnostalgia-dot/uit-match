import { useState, type FormEvent } from 'react';
import { api } from '../api';


export default function DeleteAccount() {

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const password = new FormData(event.currentTarget).get('password');
    setBusy(true);
    try {
      await api('/api/profile/me', { method: 'DELETE', body: { password } });
      window.dispatchEvent(new Event('uit:expired'));
      try { localStorage.setItem('uitmatch.session-changed', String(Date.now())); } catch { /* Session revoked. */ }
      window.location.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deletion failed.');
      setBusy(false);
    }
  }
  return <details className="account-removal">
    <summary>Delete account</summary>
    <p>This permanently deletes your account, profile, photos, matches and conversations. You can pause discovery instead.</p>
    <form onSubmit={remove}>
      <label className="label" htmlFor="confirm-delete">Current password</label>
      <input id="confirm-delete" className="input" name="password" type="password" autoComplete="current-password" required />
      <label className="check-line"><input type="checkbox" required /> I understand this cannot be undone.</label>
      <button type="submit" className="btn btn-ghost" disabled={busy}>Permanently delete my account</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
