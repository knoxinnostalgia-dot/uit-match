import { Link } from 'react-router-dom';
import SafetySheet from '../components/SafetySheet';
import { cue } from '../sound';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import Glyph from '../components/Glyph';
import { refreshCounts } from '../refresh';
import FateCard from '../components/FateCard';
import MatchModal from '../components/MatchModal';
import SparkSheet from '../components/SparkSheet';
import StageLoader from '../components/StageLoader';
import SwipeCard, { type SwipeDir } from '../components/SwipeCard';
import { firstName } from '../names';
import { useAuth } from '../state';
import type { DeckCard, FreeTimeInfo, Profile, Spark } from '../types';

type SwipeAction = 'like' | 'pass' | 'superlike';

const ACTION_FOR: Record<SwipeDir, SwipeAction> = { right: 'like', left: 'pass', up: 'superlike' };

interface NewMatch {
  id: number;
  profile: Profile;
  freeTime: FreeTimeInfo;
  sparks?: Spark[];
}

export default function DiscoverPage() {
  const { profile } = useAuth();
  const [safety, setSafety] = useState<DeckCard | null>(null);
  const [cards, setCards] = useState<DeckCard[]>([]);
  const [fate, setFate] = useState<DeckCard | null>(null);
  const [weekday, setWeekday] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forcedExit, setForcedExit] = useState<SwipeDir | null>(null);
  const [newMatch, setNewMatch] = useState<NewMatch | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [prompt, setPrompt] = useState<number>();
  const [sparkFor, setSparkFor] = useState<DeckCard | null>(null);
  const [canRewind, setCanRewind] = useState(false);
  const [rewindBusy, setRewindBusy] = useState(false);

  const [pending, setPending] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setForcedExit(null);
    setCards([]);
    setFate(null);
    Promise.all([
      api<{ cards: DeckCard[] }>('/api/discover'),
      api<{ person: DeckCard | null; weekday: string | null }>('/api/fate'),

    ])
      .then(([deck, today]) => {
        const pick = deck.cards.length > 1 ? today.person : null;
        setFate(pick);
        setWeekday(today.weekday);

        setCards(
          pick
            ? deck.cards.filter((card) => card.userId !== pick.userId)
            : deck.cards,
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load profiles.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const top = cards[0];

  useEffect(() => {
    setPhotoIndex(0);
  }, [top?.userId]);

  const swipe = useCallback(
    (userId: number, action: SwipeAction, extra: { sparkNote?: string; sparkPhoto?: number; sparkPrompt?: number } = {}) => {
      if (pending) return;
      setPending(true);
      setCards((current) => current.filter((card) => card.userId !== userId));
      setFate((current) => (current?.userId === userId ? null : current));
      setError('');
      setCanRewind(false);
      cue(action === 'pass' ? 'pass' : 'like');

      api<{ match: NewMatch | null }>('/api/swipes', {
        method: 'POST',
        body: { targetId: userId, action, ...extra },
      })
        .then((data) => {
          setCanRewind(action === 'pass');
          if (data.match) {
            cue('match');
            setNewMatch(data.match);
          }
          refreshCounts();
        })
        .finally(() => setPending(false))
        .catch(err => { setError(err instanceof Error ? err.message : 'Please try again.'); load(); });
    },
    [load, pending],
  );

  const commit = useCallback(
    (dir: SwipeDir) => {
      const card = cards[0];
      if (!card) return;
      setForcedExit(null);
      swipe(card.userId, ACTION_FOR[dir]);
    },
    [cards, swipe],
  );

  async function rewind() {
    setRewindBusy(true);
    try {
      await api('/api/swipes/rewind', { method: 'POST' });
      setCanRewind(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot undo this pass.');
      setCanRewind(false);
    } finally {
      setRewindBusy(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || pending || safety || !top || forcedExit || newMatch || sparkFor) return;
      if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'ArrowRight') setForcedExit('right');
      else if (event.key === 'ArrowLeft') setForcedExit('left');
      else if (event.key === 'ArrowUp') setForcedExit('up');
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [top, forcedExit, newMatch, sparkFor, safety, pending]);

  if (profile?.paused) return <div className="empty-panel">
    <span className="big" aria-hidden>☾</span>
    <h1 className="page-title">Discovery is paused</h1>
    <p className="muted">You’re hidden from new people. Your existing conversations stay open.</p>
    <Link className="btn btn-sm" to="/profile#filters">Manage visibility</Link>
  </div>;
  return (
    <>
      <header className="page-hero deck-header">
        <div>
          <h1 className="page-title">Discover</h1>
          <p className="page-sub">Ages {profile?.minAge}–{profile?.maxAge} · {Object.values(profile?.filters ?? {}).join(' · ') || 'All majors & years'}</p>
        </div>
        <Link to="/profile#filters" className="glass-link" aria-label="Edit discovery filters">
          <Glyph name="filter" /><span>Filters</span>
        </Link>
      </header>
      {error && <div role="alert" className="error-box">{error}</div>}

      <div className="discover-layout">
        <div className="discover-stage">
          <div className="deck">
            {loading ? (
              <StageLoader label="Finding classmates…" />
            ) : cards.length === 0 ? (
              <div className="empty-deck">
                <span className="big">♥</span>
                <strong>No classmates to show yet</strong>
                <p className="muted" style={{ margin: 0, lineHeight: 1.65 }}>
                  Try widening your filters or come back when more people have joined.
                </p>
                <button className="btn btn-ghost btn-sm spark-action" type="button" onClick={() => { setError(''); load(); }}>
                  Refresh
                </button>
              </div>
            ) : (
              cards
                .slice(0, 2)
                .reverse()
                .map((card, reversedIndex, array) => {
                  const depth = array.length - 1 - reversedIndex;
                  return (
                    <SwipeCard
                      key={card.userId}
                      card={card}
                      depth={depth}
                      isTop={depth === 0}
                      locked={pending}
                      forcedExit={depth === 0 ? forcedExit : null}
                      onExited={commit}
                      onPhotoIndex={setPhotoIndex}
                    />
                  );
                })
            )}
          </div>

          {cards.length > 0 && (
            <div className="deck-actions">
              <button
                className="action-btn pass"
                type="button"
                disabled={!top || !!forcedExit || pending}
                onClick={() => setForcedExit('left')}
                aria-label="Pass"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                disabled={!top || !!forcedExit || pending}
                onClick={() => top && setSparkFor(top)}
              >
                <Glyph name="spark" size={18} /> Spark
              </button>
              <button
                className="action-btn like"
                type="button"
                disabled={!top || !!forcedExit || pending}
                onClick={() => setForcedExit('right')}
                aria-label="Like"
              >
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 20.4S3.5 14.7 3.5 8.9A4.4 4.4 0 0 1 12 7.2 4.4 4.4 0 0 1 20.5 8.9C20.5 14.7 12 20.4 12 20.4z" />
                </svg>
              </button>
            </div>
          )}

          {canRewind && (
            <button className="rewind" type="button" disabled={rewindBusy} onClick={rewind}>
              Rewind that pass
            </button>
          )}
        </div>

        {top && <aside className="profile-panel" key={top.userId}>
          <article className="prompt-card connection">
            <div className="connection-head">
              <span className="eyebrow">Common ground</span>
              <button type="button" className="glass-icon" aria-label="Block or report" title="Block or report"
                onClick={() => setSafety(top)}><Glyph name="safety" /></button>
            </div>
            <h2>{top.compatibility.sharedInterests.length > 0
              ? <>You both like <em>{top.compatibility.sharedInterests.slice(0,2).join(' & ')}</em></>
              : top.intention && top.intention === profile?.intention ? <>Both here for <em>{top.intention.toLowerCase()}</em></>
              : <>Meet <em>{firstName(top.displayName)}</em></>}</h2>
            {top.bio && <p className="panel-bio">{top.bio}</p>}
            {top.interests.length > 0 && <div className="chips">{top.interests.map(tag =>
              <span key={tag} className={'chip' + (top.compatibility.sharedInterests.includes(tag) ? ' shared' : '')}>{tag}</span>
            )}</div>}
            <details className="why-match"><summary>Why this profile?</summary>
              <p>Your preferences match in both directions. The percentage compares interests, age range, shared campus details and optional free time. It’s a guide, not a prediction.</p>
              {top.freeTime.overlapCount > 0 && <p>Specific shared times appear after you both like each other.</p>}
            </details>
          </article>
          {top.prompts.map((item, index) => <article className="answer-block" key={item.question}>
            <p className="label">{item.question}</p>
            <p>{item.answer}</p>
            <button type="button" className="link-btn" disabled={pending}
              onClick={() => { setPrompt(index); setSparkFor(top); }}>Like this answer</button>
          </article>)}
          <div className="gesture-hint">← Pass <span>↑ Super like</span> Like →</div>
        </aside>}
      </div>

      {!loading && !pending && fate && (
        <FateCard
          person={fate}
          weekday={weekday}
          onSafety={() => setSafety(fate)}
          onLike={() => swipe(fate.userId, 'like')}
          onPass={() => swipe(fate.userId, 'pass')}
          onSpark={() => setSparkFor(fate)}
        />
      )}

      {safety && <SafetySheet userId={safety.userId} name={safety.displayName} onClose={() => setSafety(null)}
        onDone={() => { setSafety(null); refreshCounts(); load(); }} />}
      {sparkFor && (
        <SparkSheet
          initialPrompt={prompt}
          card={sparkFor}
          photoIndex={sparkFor.userId === top?.userId ? photoIndex : 0}
          onClose={() => { setPrompt(undefined); setSparkFor(null); }}
          onSend={(note, index, prompt) => {
            const target = sparkFor;
            setPrompt(undefined);
            setSparkFor(null);
            swipe(target.userId, 'like', { sparkNote: note, sparkPhoto: index, sparkPrompt: prompt });
          }}
        />
      )}

      {newMatch && (
        <MatchModal
          matchId={newMatch.id}
          them={newMatch.profile}
          myPhoto={profile?.photos[0]}
          freeTime={newMatch.freeTime}
          sparks={newMatch.sparks}
          onClose={() => setNewMatch(null)}
        />
      )}
    </>
  );
}
