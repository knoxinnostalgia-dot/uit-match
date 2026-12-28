import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { clamp01, revealHands, smoothstep } from './slides';

const EntranceScene = lazy(() => import('./EntranceScene'));

class SceneBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function initialProgress() {
  const p = Number(new URLSearchParams(window.location.search).get('p'));
  return Number.isFinite(p) ? Math.max(0, Math.min(1.98, p)) : 0;
}

function Arrow() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </svg>
  );
}

export default function Entrance({ children }: { children: ReactNode }) {
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [value, setValue] = useState(initialProgress);
  const progress = useRef(value);
  const target = useRef(value);
  const frame = useRef(0);
  const glide = useRef(false);
  const wheelEnd = useRef(0);
  const wheelStart = useRef<number | null>(null);
  const swiped = useRef(false);
  const drag = useRef<{ id: number; y: number; start: number } | null>(null);
  const [loaded, setLoaded] = useState([false, false]);
  const [fallback, setFallback] = useState(() => reduced || !window.WebGL2RenderingContext);
  const ready = useCallback((index: number) => {
    setLoaded((old) => old.map((v, i) => v || i === index));
  }, []);
  const showPosters = useCallback(() => setFallback(true), []);

  // One time-based easing function for wheel, touch and keyboard. Stop the
  // DOM animation when it settles, leaving only the model's breathing motion.
  const seek = useCallback((next: number, animate = true) => {
    window.clearTimeout(wheelEnd.current);
    if (animate) wheelStart.current = null;
    glide.current = animate;
    target.current = Math.max(0, Math.min(2, next));
    if (frame.current) return;
    let last = performance.now();
    function update(now: number) {
      const dt = Math.max(0, Math.min(72, now - last));
      last = now;
      const gap = target.current - progress.current;
      const settled = reduced || Math.abs(gap) < 0.001;
      const factor = 1 - Math.exp(-dt * (glide.current ? 0.008 : 0.018));
      const limit = dt * (glide.current ? 0.00175 : 0.005);
      const step = Math.sign(gap) * Math.min(Math.abs(gap) * factor, limit);
      progress.current = settled ? target.current : progress.current + step;
      setValue(progress.current);
      if (progress.current >= 1.985) setLeaving(true);
      frame.current = settled ? 0 : requestAnimationFrame(update);
    }
    frame.current = requestAnimationFrame(update);
  }, [reduced]);

  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add('entrance-lock');
    return () => {
      cancelAnimationFrame(frame.current);
      window.clearTimeout(wheelEnd.current);
      document.documentElement.classList.remove('entrance-lock');
    };
  }, [open]);

  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(() => setOpen(false), reduced ? 0 : 560);
    return () => window.clearTimeout(id);
  }, [leaving, reduced]);

  const advance = useCallback(() => seek(target.current < 0.76 ? 1 : 2), [seek]);
  useEffect(() => {
    if (!open || leaving) return;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey) return;
      event.preventDefault();
      if (reduced || !event.deltaY || drag.current) return;
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? window.innerHeight : 1;
      const delta = event.deltaY * unit / 750;
      // Treat trackpad momentum as part of a single gesture. A long flick
      // should reveal the hands before a second gesture opens sign-in.
      wheelStart.current ??= target.current;
      const next = target.current + delta;
      seek(wheelStart.current < 0.76 && delta > 0 ? Math.min(1, next) : next, false);
      wheelEnd.current = window.setTimeout(() => {
        wheelStart.current = null;
        const p = target.current;
        if (p >= 1.45) seek(2);
        else if (p >= 0.52 && p < 1) seek(delta > 0 ? 1 : 0);
      }, 180);
    }
    function key(event: KeyboardEvent) {
      if (event.target instanceof HTMLButtonElement && [' ', 'Enter'].includes(event.key)) return;
      if (['ArrowUp', 'ArrowRight', ' ', 'Enter'].includes(event.key)) advance();
      else if (['ArrowDown', 'ArrowLeft'].includes(event.key)) seek(0);
      else if (event.key === 'Escape') setLeaving(true);
      else return;
      event.preventDefault();
    }
    window.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
    };
  }, [open, leaving, reduced, advance, seek]);

  function startDrag(event: PointerEvent<HTMLElement>) {
    if (reduced || !event.isPrimary || event.button !== 0) return;
    swiped.current = false;
    wheelStart.current = null;
    window.clearTimeout(wheelEnd.current);
    // A swipe can start on the arrow. Keep the original button as the tap
    // target, and only suppress its click if this becomes a real drag.
    const surface = (event.target as Element).closest('button') ?? event.currentTarget;
    surface.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, y: event.clientY, start: target.current };
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const origin = drag.current;
    if (!origin || event.pointerId !== origin.id) return;
    const dy = origin.y - event.clientY;
    if (!swiped.current && Math.abs(dy) < 7) return;
    swiped.current = true;
    const delta = dy / (window.innerHeight * 0.57);
    seek(Math.min(origin.start < 0.76 ? 1 : 2, origin.start + delta), false);
  }

  function stopDrag() {
    if (!drag.current) return;
    const { start } = drag.current;
    drag.current = null;
    if (!swiped.current) return;
    const distance = target.current - start;
    if (Math.abs(distance) > 0.19) {
      seek(distance > 0 ? (start < 0.76 ? 1 : 2) : (start > 1.24 ? 1 : 0));
    } else seek(Math.round(target.current));
  }

  if (!open) return children;
  const reveal = revealHands(value);
  const second = value >= 0.76;
  const poster = fallback || !loaded[Number(second)];
  const fade = 1 - smoothstep(1.36, 1.97, value);
  const action = reduced
    ? (second ? 'Enter UIT Match' : 'Next')
    : (second ? 'Slide up to enter' : 'Slide up to explore');

  return (
    <>
      {leaving && <div className="entrance-underlay" aria-hidden>{children}</div>}
      <section
        className={`entrance${leaving ? ' is-leaving' : ''}`}
        aria-label="UIT Match intro"
        onPointerDown={startDrag} onPointerMove={moveDrag}
        onPointerUp={stopDrag} onLostPointerCapture={stopDrag}
        onClickCapture={(event) => {
          if (swiped.current && event.detail > 0) event.stopPropagation();
        }}
        style={{ '--reveal': reveal, '--fade': fade } as CSSProperties}
      >
        <div className="entrance-sky" aria-hidden="true">
          <div className="heart-aura" />
          <div className="orbit-path"><i /><i /><i /></div>
          <div className="orbit-path orbit-twin"><i /><i /></div>
          <div className="starlight"><i /><i /><i /><i /><i /><i /></div>
        </div>

        <div className="entrance-scene" aria-hidden="true">
          {poster && (
            <img className={second ? 'poster-hands' : 'poster-heart'} alt=""
              src={second ? '/entrance/hands-still.webp' : '/entrance/heart-still.webp'} />
          )}
          {!fallback && (
            <SceneBoundary onError={showPosters}>
              <Suspense fallback={null}>
                <EntranceScene progress={progress} onReady={ready} />
              </Suspense>
            </SceneBoundary>
          )}
        </div>
        <div className="hand-spark" aria-hidden="true" />

        <header className="entrance-top">
          <div className="entrance-brand">
            <svg viewBox="0 0 44 40" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <path d="M20 34C13 29 3 22 3 13 3 3 15 1 21 10 27 1 39 3 39 13c0 6-6 11-12 15-9 6-15 5-16 1-1-5 9-12 18-14" />
              <path fill="currentColor" stroke="none" d="M34 16q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
            </svg>
            <span>UIT <em>Match</em></span>
          </div>
          <button className="entrance-skip" type="button" onClick={() => setLeaving(true)}>
            Skip intro <Arrow />
          </button>
        </header>

        <h1 className="entrance-title" aria-label={second ? 'Make friends' : 'Find love'}>
          <span className="entrance-love" aria-hidden="true"><span>Find</span> <em>Love</em></span>
          <span className="entrance-friends" aria-hidden="true">Make <em>friends</em></span>
        </h1>
        <p className="entrance-caption" style={{ opacity: (second ? reveal : 1 - reveal) * fade }}>
          {second ? 'New people, same campus' : 'We match in the lecture gaps'}
        </p>
        <button type="button" className="entrance-next" onClick={advance}>
          <span><Arrow /></span>
          {action}
        </button>
        <div className="entrance-pages" aria-label="Intro slides" role="group">
          {['Find love', 'Make friends'].map((label, i) => (
            <button key={label} type="button" aria-label={label} aria-current={Number(second) === i ? 'step' : undefined}
              style={{ '--fill': clamp01(value - i) } as CSSProperties}
              onClick={() => seek(i)} />
          ))}
        </div>
      </section>
    </>
  );
}
