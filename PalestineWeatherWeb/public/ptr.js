// Pull to refresh: on a page that can be refreshed (its hidden [data-ptr] button), pulling down from
// the top and letting go past the mark refreshes it, with a circle that follows the finger.
import { icon } from './icons.js';

const MARK = 70; // px of pull that refreshes
const MAX = 110;

export function mountPullToRefresh(main) {
  if (typeof window === 'undefined' || !('ontouchstart' in window)) return;
  const dot = document.createElement('div');
  dot.className = 'ptr';
  dot.setAttribute('aria-hidden', 'true');
  dot.innerHTML = icon('refresh', 22);
  document.body.append(dot);
  let startY = null;
  let pull = 0;
  const target = () => main.querySelector('[data-ptr]');
  const show = (d, spin = false) => {
    dot.style.transform = `translate(-50%, ${Math.min(d, MAX) - 48}px) rotate(${d * 3}deg)`;
    dot.style.opacity = String(Math.min(1, d / MARK));
    dot.classList.toggle('ready', d >= MARK);
    dot.classList.toggle('spin', spin);
  };
  const reset = () => { pull = 0; startY = null; dot.classList.add('back'); show(0); setTimeout(() => dot.classList.remove('back'), 250); };

  window.addEventListener('touchstart', (e) => {
    // Only from the very top, with one finger, on a page that refreshes, and not inside a map.
    if (window.scrollY > 0 || e.touches.length !== 1 || !target() || e.target.closest('.leaflet-container, .wm-stage, input, [data-no-ptr]')) return;
    startY = e.touches[0].clientY;
    pull = 0;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const d = e.touches[0].clientY - startY;
    if (d <= 0 || window.scrollY > 0) { if (pull) reset(); else startY = null; return; }
    pull = d * 0.55; // resistance, as on the phone
    show(pull);
  }, { passive: true });

  window.addEventListener('touchend', () => {
    if (startY == null) return;
    const btn = target();
    if (pull >= MARK && btn) {
      show(MARK, true);
      if (navigator.vibrate) navigator.vibrate(10);
      btn.click();
      setTimeout(reset, 900);
    } else reset();
    startY = null;
  });
  window.addEventListener('touchcancel', reset);
}
