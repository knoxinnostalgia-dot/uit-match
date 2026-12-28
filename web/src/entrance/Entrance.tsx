import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { beatPeriod, clamp01, CONTACT, HOLD, reach, revealHands, smoothstep, stage, stops } from './slides';
import SoundToggle from '../components/SoundToggle';
import { listenToIntro, useSound } from '../sound';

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

// Align each new wave with beatAt()'s primary peak on the document timeline.
function HaloLight() {
  const light = useRef<HTMLElement>(null);
  useEffect(() => {
    const wave = light.current!.animate([
      { offset: 0, transform: 'scale(.59)', opacity: 0 },
      { offset: .16, transform: 'scale(.59)', opacity: 0 },
      { offset: .21, transform: 'scale(.72)', opacity: .87 },
      { offset: .42, transform: 'scale(.97)', opacity: .66 },
      { offset: .68, transform: 'scale(1.18)', opacity: .27 },
      { offset: .94, transform: 'scale(1.36)', opacity: 0 },
      { offset: 1, transform: 'scale(1.36)', opacity: 0 },
    ], { duration: beatPeriod * 1000, iterations: Infinity });
    wave.startTime = 0;
    return () => wave.cancel();
  }, []);
  return <i ref={light} />;
}

function Arrow() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </svg>
  );
}

export default function Entrance({ children }: { children: ReactNode }) {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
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
  const [failed, setFailed] = useState(() => !window.WebGL2RenderingContext);
  const fallback = reduced || failed || Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
  const audible = useSound();
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (audible && open && !leaving) return listenToIntro(progress, reduced);
  }, [open, leaving, audible, reduced]);
  const ready = useCallback((index: number) => {
    setLoaded((old) => old.map((v, i) => v || i === index));
  }, []);
  const showPosters = useCallback(() => setFailed(true), []);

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
      const limit = dt * (glide.current ? (progress.current > 1 && gap > 0 ? 0.00115 : 0.0016) : 0.004);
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

  const advance = useCallback(() => seek(stops[stage(target.current) + 1]), [seek]);
  useEffect(() => {
    if (!open || leaving) return;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey) return;
      event.preventDefault();
      if (!event.deltaY || drag.current) return;
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? window.innerHeight : 1;
      const delta = event.deltaY * unit / 750;
      const first = wheelStart.current === null;
      const start = wheelStart.current ?? target.current;
      const index = stage(start);
      const max = stops[index + 1];
      const min = stops[Math.max(0, index - 1)];
      if (reduced) {
        if (first) seek(delta > 0 ? max : min);
      } else {
        seek(Math.min(max, Math.max(min, target.current + delta)), false);
      }
      wheelStart.current = start;
      wheelEnd.current = window.setTimeout(() => {
        wheelStart.current = null;
        if (reduced) return;
        const p = target.current;
        if (p > HOLD) seek(p >= 1.86 ? 2 : HOLD);
        else if (p >= CONTACT) seek(HOLD);
        else if (p >= 0.57 && p < 1) seek(delta > 0 ? 1 : 0);
      }, 210);
    }
    function key(event: KeyboardEvent) {
      if (event.target instanceof HTMLButtonElement && [' ', 'Enter'].includes(event.key)) return;
      if (['ArrowUp', 'ArrowRight', 'PageDown', ' ', 'Enter'].includes(event.key)) advance();
      else if (['ArrowDown', 'ArrowLeft', 'PageUp'].includes(event.key)) seek(stops[Math.max(0, stage(target.current) - 1)]);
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
    const index = stage(origin.start);
    seek(Math.min(stops[index + 1], Math.max(stops[Math.max(0, index - 1)], origin.start + delta)), false);
  }

  function stopDrag() {
    if (!drag.current) return;
    const { start } = drag.current;
    drag.current = null;
    if (!swiped.current) return;
    const distance = target.current - start;
    const index = stage(start);
    if (Math.abs(distance) > 0.17) {
      seek(stops[Math.max(0, index + Math.sign(distance))]);
    } else seek(stops[index]);
  }

  const reveal = revealHands(value);
  const index = stage(value);
  const second = index > 0;
  const still = ['pulse', 'reach', 'touch'][index];
  const poster = fallback || !loaded[Number(second)];
  const fade = 1 - smoothstep(HOLD, 2, value);
  const action = reduced ? ['Next', 'Bring hands together', 'Enter UIT Match'][index]
    : ['Slide up to explore', 'Slide up to connect', 'Enter UIT Match'][index];

  return (
    <>
      {leaving && <div className={open ? 'entrance-underlay' : undefined} aria-hidden={open || undefined}>{children}</div>}
      {open && <section
        className={`entrance${leaving ? ' is-leaving' : ''}`}
        aria-label="UIT Match intro"
        onPointerDown={startDrag} onPointerMove={moveDrag}
        onPointerUp={stopDrag} onLostPointerCapture={stopDrag}
        onClickCapture={(event) => {
          if (swiped.current && event.detail > 0) event.stopPropagation();
        }}
        style={{ '--reveal': reveal, '--fade': fade, '--reach': reach(value),
          '--dawn': smoothstep(0.22, 1, value), '--travel': value, '--turn': smoothstep(0, 0.75, value) } as CSSProperties}
      >
        <div className="entrance-sky" aria-hidden="true">
          <div className="dawn-sky" />
          <div className="sun-shafts" />
          <div className="cloud-bank distant" />
          <div className="cloud-bank near" />
          <div className="sky-shade" />
        </div>

        <div className="entrance-scene" aria-hidden="true">
          {/* Screen space deliberately isolates the halo from the model and camera. */}
          <span className={fallback ? 'heart-halo' : 'heart-halo has-wave'} style={{ opacity: 1 - smoothstep(0.42, 0.74, value) }}>
            {!fallback && <HaloLight />}
          </span>
          {poster && second && import.meta.env.MODE === 'uitpreview' ? <div className="preview-hand-still">
            <img alt="" src="/entrance/reaching.webp" /><img alt="" src="/entrance/reaching.webp" />
          </div> : poster && <picture>
            <source media="(max-aspect-ratio: 49/50)" srcSet={`/entrance/${still}-mobile.webp`} />
            <img className={`entrance-still${second ? ' is-hand' : ''}`} alt="" src={`/entrance/${still}.webp`} />
          </picture>}
          {!fallback && (
            <SceneBoundary onError={showPosters}>
              <Suspense fallback={null}>
                <EntranceScene progress={progress} onReady={ready} />
              </Suspense>
            </SceneBoundary>
          )}
        </div>


        <header className="entrance-top">
          <div className="entrance-brand">
            <svg viewBox="0 0 44 40" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
              <path d="M20 34C13 29 3 22 3 13 3 3 15 1 21 10 27 1 39 3 39 13c0 6-6 11-12 15-9 6-15 5-16 1-1-5 9-12 18-14" />
              <path fill="currentColor" stroke="none" d="M34 16q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" />
            </svg>
            <span>UIT <em>Match</em></span>
          </div>
          <SoundToggle showStatus />
          <button className="entrance-skip" type="button" onClick={() => setLeaving(true)}>
            Skip intro <Arrow />
          </button>
        </header>

        <h1 className="entrance-title" aria-live="polite" aria-label={['Find love', 'Make friends', 'Feel the spark'][index]}>
          <span className="entrance-love" aria-hidden="true"><span>Find</span> <em>Love</em></span>
          <span className="entrance-friends" aria-hidden="true"><span style={{ opacity: 1 - smoothstep(1.3, 1.53, value) }}>Make <em>friends</em></span>
            <span style={{ opacity: smoothstep(1.53, 1.68, value) }}>Feel the <em>spark</em></span>
          </span>
        </h1>
        <p className={`entrance-caption${second ? ' hands-caption' : ''}`} style={{ opacity: (second ? reveal : 1 - reveal) * fade }}>
          {['We match in the lecture gaps', 'New people, same campus', 'One moment can change everything'][index]}
        </p>
        <button type="button" className="entrance-next" onClick={advance}>
          <span><Arrow /></span>
          {action}
        </button>
        <div className="entrance-pages" aria-label="Intro slides" role="group">
          {['Find love', 'Make friends', 'Feel the spark'].map((label, i) => (
            <button key={label} type="button" aria-label={label} aria-current={index === i ? 'step' : undefined}
              style={{ '--fill': clamp01((value - stops[i]) / (stops[i + 1] - stops[i])) } as CSSProperties}
              onClick={() => seek(stops[i])} />
          ))}
        </div>
      </section>}
    </>
  );
}
