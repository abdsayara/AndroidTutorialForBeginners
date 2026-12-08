// Pull to refresh, on every page: pulling down from the top and letting go past the mark refreshes
// it, with a circle that follows the finger. A page with its own refresh (a hidden [data-ptr]
// button) keeps what it shows while it fetches; any other page is drawn again from the start.
import { icon } from './icons.js';

const MARK = 70; // px of pull that refreshes
const MAX = 110;

/** Pages where a pull would lose what the person is doing (a form being filled, pictures being compared). */
const NO_PULL = ['/farm-setup', '/solar-setup', '/well-setup', '/satellite'];

export function mountPullToRefresh(main, redraw) {
  if (typeof window === 'undefined' || !('ontouchstart' in window)) return;
  const dot = document.createElement('div');
  dot.className = 'ptr';
  dot.setAttribute('aria-hidden', 'true');
  dot.innerHTML = icon('refresh', 22);
  document.body.append(dot);
  let startY = null;
  let pull = 0;
  const own = () => main.querySelector('[data-ptr]');
  const can = () => !NO_PULL.includes(location.pathname) && !main.querySelector('input:focus, textarea:focus, select:focus');
  const show = (d, spin = false) => {
    dot.style.transform = `translate(-50%, ${Math.min(d, MAX) - 48}px) rotate(${d * 3}deg)`;
    dot.style.opacity = String(Math.min(1, d / MARK));
    dot.classList.toggle('ready', d >= MARK);
    dot.classList.toggle('spin', spin);
  };
  const reset = () => { pull = 0; startY = null; dot.classList.add('back'); show(0); setTimeout(() => dot.classList.remove('back'), 250); };

  window.addEventListener('touchstart', (e) => {
    // Only from the very top, with one finger, on a page that refreshes, and not inside a map (on the
    // map page, a pull starts on the title or the time bar under the map).
    if (window.scrollY > 0 || e.touches.length !== 1 || !can() || e.target.closest('.leaflet-container, .wm-stage, .map-wrap, .layer-sheet, input, [data-no-ptr]')) return;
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
    if (pull >= MARK) {
      show(MARK, true);
      if (navigator.vibrate) navigator.vibrate(10);
      const btn = own();
      if (btn) btn.click(); else redraw();
      setTimeout(reset, 900);
    } else reset();
    startY = null;
  });
  window.addEventListener('touchcancel', reset);
}
