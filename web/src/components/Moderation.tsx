import { useEffect, useState } from 'react';
import { api } from '../api';

interface Report { id: number; reason: string; details: string; subject: string; createdAt: string }

export default function Moderation() {
  const [items, setItems] = useState<Report[]>([]);
  const [message, setMessage] = useState('Loading reports…');
  const [busy, setBusy] = useState(false);
  function load() {
    api<{ reports: Report[] }>('/api/moderation')
      .then(({ reports }) => { setItems(reports); setMessage(reports.length ? '' : 'No reports awaiting review.'); })
      .catch(() => setMessage('Could not load reports.'));
  }
  useEffect(load, []);
  async function review(id: number, decision: 'suspended' | 'dismissed') {
    if (busy || !window.confirm(decision === 'suspended'
      ? 'Suspend this account, revoke sessions and close all its matches?' : 'Dismiss this report?')) return;
    setBusy(true);
    try {
      await api('/api/moderation/' + id, { method: 'POST', body: { decision } });
      load();
    } catch { setMessage('Review unavailable. Refresh the queue.'); }
    finally { setBusy(false); }
  }
  return <section className="panel">
    <h1 className="page-title">Review reports</h1>
    <p role="status">{message}</p>
    {items.map(item => <article key={item.id} className="answer-block">
      <p className="muted">#{item.id} · {new Date(item.createdAt).toLocaleDateString()}</p>
      <h2>{item.subject} · {item.reason}</h2>
      <p>{item.details}</p>
      <div className="row">
        <button className="btn btn-ghost" disabled={busy} onClick={() => review(item.id, 'dismissed')}>Dismiss</button>
        <button className="btn" disabled={busy} onClick={() => review(item.id, 'suspended')}>Suspend account</button>
      </div>
    </article>)}
  </section>;
}
