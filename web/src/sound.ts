// Short nonmusical effects, synthesized locally. Only the sound button can create a context.
import { useSyncExternalStore } from 'react';
import { beatPeriod, CONTACT, revealHands } from './entrance/slides';

let ctx: AudioContext | undefined;
let bus: GainNode;
let hiss: AudioBuffer;
let enabled = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
export function useSound() {
  return useSyncExternalStore(subscribe, () => enabled);
}

function setEnabled(value: boolean) {
  enabled = value;
  listeners.forEach(fn => fn());
  if (!ctx) return;
  bus.gain.setTargetAtTime(value && !document.hidden ? 0.74 : 0, ctx.currentTime, 0.012);
  if (!value) {

    const old = ctx;
    ctx = undefined;
    window.setTimeout(() => void old.close(), 100);
  }
}

export function toggleSound() {
  if (enabled) return setEnabled(false);
  if (!window.AudioContext) return;
  if (ctx) { void ctx.close(); ctx = undefined; }
  try {
    const audio = ctx = new AudioContext();
    bus = audio.createGain();
    bus.gain.value = 0;
    bus.connect(audio.destination);
    hiss = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // resume must be called synchronously during the trusted click or key event.
    const resumed = audio.resume();
    const sync = () => {
      if (ctx !== audio) return;
      if (audio.state === 'running' && !enabled) {
        setEnabled(true);
        cue('tap');
      } else if (audio.state !== 'running' && !document.hidden && enabled) {
        setEnabled(false);
      }
    };
    audio.onstatechange = sync;
    void resumed.then(sync).catch(() => { if (ctx === audio) setEnabled(false); });
  } catch { setEnabled(false); }
}

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (!document.hidden && ctx.state !== 'running') { setEnabled(false); return; }
  bus.gain.setTargetAtTime(document.hidden ? 0 : 0.74, ctx.currentTime, 0.012);

});

// Damped low-frequency transients and filtered air. No samples or audio requests.
function knock(audio: AudioContext, time: number, hz: number, end: number, gain: number, duration: number) {
  const tone = audio.createOscillator();
  const env = audio.createGain();
  tone.frequency.setValueAtTime(hz, time);
  tone.frequency.exponentialRampToValueAtTime(end, time + duration * 0.65);
  env.gain.setValueAtTime(0, time);
  env.gain.linearRampToValueAtTime(gain, time + duration * 0.09);
  env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  tone.connect(env).connect(bus);
  tone.start(time);
  tone.stop(time + duration);
}

function air(audio: AudioContext, time: number, start: number, end: number, level: number, duration: number) {
  const noise = audio.createBufferSource();
  noise.buffer = hiss;
  const band = audio.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 0.85;
  band.frequency.setValueAtTime(start, time);
  band.frequency.exponentialRampToValueAtTime(end, time + duration);
  const env = audio.createGain();
  env.gain.setValueAtTime(0, time);
  env.gain.linearRampToValueAtTime(level, time + duration * 0.12);
  env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
  noise.connect(band).connect(env).connect(bus);
  noise.start(time, Math.random() * 0.4);
  noise.stop(time + duration);
}

export function cue(effect: 'tap' | 'like' | 'pass' | 'match' | 'contact' | 'send') {
  if (!ctx || document.hidden) return;
  const now = ctx.currentTime;
  if (effect === 'contact' || effect === 'match') {
    knock(ctx, now, 192, 89, 0.132, 0.178);
    knock(ctx, now + 0.006, 354, 216, 0.044, 0.09);
    air(ctx, now, 1020, 510, 0.019, 0.19);
  } else if (effect === 'pass' || effect === 'send') {
    air(ctx, now, 1450, effect === 'pass' ? 290 : 3200, 0.17, 0.22);
  } else {
    knock(ctx, now, effect === 'like' ? 310 : 510, 125, 0.12, effect === 'like' ? 0.155 : 0.068);
    air(ctx, now, 2900, 820, 0.048, 0.064);
  }
}

// Called only when opted in. Use the same clock as the vertex deformation.
export function listenToIntro(progress: { current: number }, reduced: boolean) {
  let lastContact = -Infinity;
  let previous = progress.current;
  let cycle = Math.floor(performance.now() / 1000 / beatPeriod - 0.15);
  let frame = 0;
  function tick() {
    if (!ctx) return;
    const t = performance.now() / 1000;
    const p = progress.current;
    const now = ctx.currentTime;
    if (!document.hidden) {
      if (previous < CONTACT && p >= CONTACT && t - lastContact > 0.8) {
        cue('contact');
        lastContact = t;
      }
      if (!reduced) {
        const n = Math.floor(t / beatPeriod - 0.15);
        if (cycle !== n && p < 0.8 && t / beatPeriod - n < 0.27) {
          const start = now + Math.max(0, (n + 0.19) * beatPeriod - t);
          const strength = (1 - revealHands(p)) * 0.205;
          knock(ctx, start, 86, 48, strength, 0.32);
          knock(ctx, start + 0.008, 181, 110, strength * 0.34, 0.18);
          // Quiet midrange body carries the beat on small speakers.
          knock(ctx, start + 0.012, 257, 169, strength * 0.14, 0.135);
          knock(ctx, start + 0.216, 208, 126, strength * 0.16, 0.14);
          knock(ctx, start + 0.207, 96, 54, strength * 0.54, 0.215);
        }
        cycle = n;
      }
    }
    previous = p;
    frame = requestAnimationFrame(tick);
  }
  tick();
  return () => { cancelAnimationFrame(frame); };
}
