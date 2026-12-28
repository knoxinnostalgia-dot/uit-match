import { cue } from './sound';

const motion = matchMedia('(prefers-reduced-motion: reduce)');

// Capture before routing or a submit disables the button. Keyboard clicks
// originate at the control centre, with the same feedback as touch.
document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest<HTMLElement>('button, .site-nav a, .match-row, .match-card');
  if (!control || control.matches(':disabled,.sound-toggle,.action-btn,.send,.tt-cell,.entrance-next,.entrance-pages button')) return;
  if (control.matches('.btn,.site-nav a,.auth-choices button,.chip,.match-row,.match-card')) cue('tap');
  if (motion.matches || !control.matches('.btn,.auth-choices button,.site-nav a')) return;
  const bounds = control.getBoundingClientRect();
  const wave = document.createElement('span');
  wave.setAttribute('aria-hidden', 'true');
  wave.className = 'press-light';
  wave.style.left = (event.detail ? event.clientX - bounds.left : bounds.width / 2) + 'px';
  wave.style.top = (event.detail ? event.clientY - bounds.top : bounds.height / 2) + 'px';
  control.appendChild(wave);
  window.setTimeout(() => wave.remove(), 590);
}, true);
