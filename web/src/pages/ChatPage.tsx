import { refreshCounts, useVisibleRefresh } from '../refresh';
import { cue } from '../sound';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import PlanDatePanel from '../components/PlanDatePanel';
import SafetySheet from '../components/SafetySheet';
import StageLoader from '../components/StageLoader';
import { academicLabel, firstName, photoUrl } from '../names';
import { useAuth } from '../state';
import type { DatePlan, MatchDetail, Message } from '../types';

export default function ChatPage() {
  const { id } = useParams();
  const matchId = Number(id);
  const navigate = useNavigate();
  const { meta } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showPlan, setShowPlan] = useState(searchParams.get('plan') === '1');
  const [showPlans, setShowPlans] = useState(false);
  const [showSafety, setShowSafety] = useState(false);
  const [tab, setTab] = useState<'chat' | 'profile'>(
    searchParams.get('tab') === 'profile' ? 'profile' : 'chat',
  );

  const [answering, setAnswering] = useState<number | null>(null);
  const retry = useRef<{ body: string; clientId: string }>();
  const inFlight = useRef(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);

  const loadDetail = useCallback(() => {
    api<{ match: MatchDetail }>(`/api/matches/${matchId}`)
      .then((data) => setDetail(data.match))
      .catch(err => {
        if (err instanceof ApiError && [401, 404].includes(err.status)) navigate('/matches', { replace: true });
        else setError('Could not open the conversation. Check your connection.');
      });
  }, [matchId, navigate]);

  useEffect(loadDetail, [loadDetail]);

  const pullMessages = useCallback(async () => {
    if (tab !== 'chat' || document.hidden) return false;
    try {
      const data = await api<{ messages: Message[] }>(`/api/matches/${matchId}/messages?after=${lastId.current}`);
      setError(current => current === 'Could not refresh this conversation.' ? '' : current);
      if (!data.messages.length) return false;
      const previous = lastId.current;
      lastId.current = Math.max(previous, data.messages[data.messages.length - 1].id);
      setMessages(current => {
        const ids = new Set(current.map(m => m.id));
        return [...current, ...data.messages.filter(m => !ids.has(m.id))].sort((a,b) => a.id - b.id);
      });
      if (data.messages.some(m => !m.mine)) {
        refreshCounts();
        if (previous || data.messages.some(m => /^(Suggested a plan|Accepted|Cannot make it):/.test(m.body))) loadDetail();
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && [401, 404].includes(err.status)) {
        refreshCounts();
        navigate('/matches', { replace: true });
      } else setError('Could not refresh this conversation.');
      return false;
    }
  }, [matchId, navigate, tab, loadDetail]);
  useVisibleRefresh(pullMessages, 3500, 22500, tab + matchId);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [messages.length]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending || inFlight.current) return;
    inFlight.current = true;
    if (retry.current?.body !== body) retry.current = { body, clientId: crypto.randomUUID() };
    setError('');

    setSending(true);
    setDraft('');
    try {
      const data = await api<{ message: Message }>(`/api/matches/${matchId}/messages`, {
        method: 'POST',
        body: retry.current,
      });
      retry.current = undefined;
      cue('send');
      setMessages(current => current.some(m => m.id === data.message.id) ? current : [...current, data.message]);
      pullMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send.');
      setDraft(current => current || body);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  async function respond(plan: DatePlan, status: 'accepted' | 'declined') {
    if (answering) return;
    setAnswering(plan.id);
    try {
      await api(`/api/plans/${plan.id}/respond`, { method: 'POST', body: { status } });
      loadDetail();
      pullMessages();
    } catch { setError('Could not update the plan. Refresh and try again.'); }
    finally { setAnswering(null); }
  }

  function closePlanSheet() {
    setShowPlan(false);
    if (!searchParams.get('plan')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('plan');
    setSearchParams(next, { replace: true });
  }

  if (!detail && error) return <div className="empty-panel"><p role="alert">{error}</p><button className="btn" onClick={loadDetail}>Try again</button></div>;
  if (!detail) return <StageLoader label="Opening chat…" />;

  const given = firstName(detail.profile.displayName);
  const overlap = detail.freeTime.available ? detail.freeTime.overlapCount : 0;
  const activePlans = detail.plans.filter((p) => p.status !== 'declined');

  return (
    <>
    <div className="chat-frame">
      <div className="chat-head">
        <button className="back" type="button" onClick={() => navigate('/matches')} aria-label="Back">←</button>
        <img className="avatar sm" src={photoUrl(detail.profile.photos, detail.profile.displayName)} alt={detail.profile.displayName} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{detail.profile.displayName}</div>
          <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
            {detail.compatibility.score}% compatible
            {overlap > 0 && ` · ${overlap} shared free ${overlap === 1 ? 'period' : 'periods'}`}
          </div>
        </div>
        <button className="icon-btn" type="button" onClick={() => setShowSafety(true)} aria-label="More">⋯</button>
        <button className="btn btn-sm" type="button" onClick={() => setShowPlan(true)}>Plan a date</button>
      </div>
      <div className="chat-tabbar">
        <div className="chat-tabs">
          <button type="button" className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
            Chat
          </button>
          <button type="button" className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>
            Profile
          </button>
        </div>
      </div>

      <div className="chat-body">
        {tab === 'profile' ? (
          <div className="match-profile">
            <div className="match-photos">
              {(detail.profile.photos.length ? detail.profile.photos : [photoUrl(undefined, detail.profile.displayName)]).map((src) => (
                <img key={src} src={src} alt="" />
              ))}
            </div>
            <h2 className="page-title" style={{ marginTop: 8 }}>
              {detail.profile.displayName}, {detail.profile.age}
            </h2>
            <p className="page-sub">
              {detail.profile.major ?? 'UIT'}
              {detail.profile.studyYear
                ? ` · ${academicLabel(detail.profile.studyYear, detail.profile.studySemester)}`
                : ''}
            </p>
            <div className={`score-banner${detail.compatibility.score >= 75 ? ' high' : ''}`}>
              <strong>{detail.compatibility.score}%</strong>
              <span>compatible</span>
            </div>
            {detail.profile.intention && <p>{detail.profile.intention}</p>}
            {detail.profile.prompts.map(item => <div className="answer-block" key={item.question}>
              <strong>{item.question}</strong><p>{item.answer}</p>
            </div>)}
            {detail.profile.bio && <p className="panel-bio">{detail.profile.bio}</p>}
            {detail.profile.interests.length > 0 && (
              <>
                <p className="section-title">Interests</p>
                <div className="chips">
                  {detail.profile.interests.map((tag) => (
                    <span key={tag} className="chip">{tag}</span>
                  ))}
                </div>
              </>
            )}
            {detail.compatibility.chips.length > 0 && (
              <>
                <p className="section-title">In common</p>
                <div className="chips">
                  {detail.compatibility.chips.map((chip) => (
                    <span key={chip} className="chip tiny">{chip}</span>
                  ))}
                </div>
              </>
            )}
            {overlap > 0 && (
              <>
                <p className="section-title">Shared free periods</p>
                <div className="chips">
                  {detail.freeTime.slots.map((slot) => (
                    <span key={`${slot.day}:${slot.slot}`} className="chip tiny">
                      {slot.dayShort} · {slot.slotLabel}
                      {slot.slotRange ? ` ${slot.slotRange}` : ''}
                    </span>
                  ))}
                </div>
                <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  Only overlapping gaps are shown. Neither of you can see the other's full timetable.
                </p>
              </>
            )}
          </div>
        ) : (
          <>
        {detail.rightNow && (
          <div className="serendipity in-chat">
            <span className="pulse-dot" />
            <strong>You're both free right now</strong>
            <span>
              {detail.rightNow.slotLabel}
              {detail.rightNow.slotRange ? ` ${detail.rightNow.slotRange}` : ''}
              {detail.rightNow.endsInMinutes > 0 ? ` · ${detail.rightNow.endsInMinutes} min left` : ''}
            </span>
          </div>
        )}

        {overlap > 0 && (
          <button
            type="button"
            className="freetime-line"
            style={{ width: '100%', textAlign: 'left', marginTop: 12, cursor: 'pointer' }}
            onClick={() => setShowPlans((v) => !v)}
          >
            <span>
              <strong>You and {given} have overlapping free time.</strong>
              <span className="hint"> {showPlans ? 'Hide' : 'View'} shared times</span>
            </span>
          </button>
        )}

        {showPlans && (
          <div style={{ marginTop: 10 }}>
            <div className="chips">
              {detail.freeTime.slots.map((slot) => (
                <span key={`${slot.day}:${slot.slot}`} className="chip tiny">
                  {slot.dayShort} · {slot.slotLabel}
                </span>
              ))}
            </div>
            <p className="muted" style={{ fontSize: 11.5, marginTop: 8, lineHeight: 1.5 }}>
              Only the times you <em>both</em> marked free are shown. Neither of you can see the other's full week.
            </p>
          </div>
        )}

        {activePlans.length > 0 && (
          <div className="plan-stack">
            <p className="section-title" style={{ marginTop: 0 }}>Date plans</p>
            {activePlans.map((plan) => (
              <div key={plan.id} className={`plan ${plan.status}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <strong style={{ fontSize: 14.5 }}>
                    {meta?.activities.find((a) => a.key === plan.activity)?.emoji} {plan.title}
                  </strong>
                  <span className="plan-status">{plan.status}</span>
                </div>
                {plan.day !== null && (
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 5 }}>
                    🕐 {meta?.days.find((d) => d.index === plan.day)?.label}{' '}
                    {meta?.slots.find((s) => s.key === plan.slot)?.short}{' '}
                    {meta?.slots.find((s) => s.key === plan.slot)?.range}
                  </div>
                )}
                {plan.status === 'proposed' && !plan.proposedByMe && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 11 }}>
                    <button className="btn btn-sm" type="button" disabled={!!answering} onClick={() => respond(plan, 'accepted')}>Accept</button>
                    <button className="btn btn-ghost btn-sm" type="button" disabled={!!answering} onClick={() => respond(plan, 'declined')}>Can't make it</button>
                  </div>
                )}
                {plan.status === 'proposed' && plan.proposedByMe && (
                  <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Waiting for {given} to reply…</div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="thread" role="log" aria-label="Conversation" ref={threadRef}>
          <div className="chat-photo-card">
            <img src={photoUrl(detail.profile.photos, detail.profile.displayName)} alt="" />
            <p>You matched with {given}. Treat this conversation the way you would on campus.</p>
          </div>
          {messages.length === 0 && (
            <p className="notice center">Say something when you're ready.</p>
          )}
          {messages.map((message) => {
            return (
              <div key={message.id} className={`bubble ${message.mine ? 'mine' : 'them'}`}>
                {message.body}
                <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
              </div>
            );
          })}
        </div>

        {error && <p role="alert" className="error-box">{error}</p>}
        <form className="composer" onSubmit={send}>
          <input
            className="input"
            aria-label="Message"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message ${given}…`}
            maxLength={2000}
          />
          <button className={`send${sending ? ' is-busy' : ''}`} type="submit" disabled={sending || !draft.trim()} aria-label="Send">➤</button>
        </form>
          </>
        )}
      </div>
    </div>

      {showPlan && (
        <PlanDatePanel
          matchId={matchId}
          them={detail.profile}
          freeTime={detail.freeTime}
          onClose={closePlanSheet}
          onProposed={() => {
            loadDetail();
            pullMessages();
          }}
        />
      )}

      {showSafety && (
        <SafetySheet
          matchId={matchId}
          userId={detail.profile.userId}
          name={given}
          onClose={() => setShowSafety(false)}
          onDone={() => { refreshCounts(); navigate('/matches', { replace: true }); }}
        />
      )}
    </>
  );
}
