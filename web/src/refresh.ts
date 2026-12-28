import { useEffect, useRef } from 'react';

// Avoid overlapping requests. Back off when idle and pause when hidden.
export function useVisibleRefresh(load: () => Promise<boolean | void>, delay: number, maxDelay: number, key = '') {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let stopped = false, busy = false, queued = false;
    let interval = delay;
    let timer = 0;
    const run = async () => {
      window.clearTimeout(timer);
      if (stopped || document.hidden || !navigator.onLine) return;
      if (busy) { queued = true; return; }
      busy = true;
      try {
        const changed = await latest.current();
        interval = changed ? delay : Math.min(maxDelay, interval * 1.5);
      } catch {
        interval = maxDelay;
      } finally {
        busy = false;
        if (!stopped && !document.hidden && navigator.onLine) {
          timer = window.setTimeout(run, queued ? 0 : interval);
          queued = false;
        }
      }
    };
    const signal = () => { interval = delay; void run(); };
    timer = window.setTimeout(run, 0);
    document.addEventListener('visibilitychange', signal);
    window.addEventListener('online', signal);
    if (key === 'badges') window.addEventListener('uit:counts', signal);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', signal);
      window.removeEventListener('online', signal);
      window.removeEventListener('uit:counts', signal);
    };
  }, [delay, maxDelay, key]);
}
export function refreshCounts() { window.dispatchEvent(new Event('uit:counts')); }
