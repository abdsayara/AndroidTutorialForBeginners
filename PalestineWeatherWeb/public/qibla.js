// The qibla compass on the prayer page: a dial that turns with the phone, the Kaaba marked at the
// qibla's bearing, and a word on which way to turn. Phones only (it reads the compass sensor); on a
// computer it shows the bearing alone.

/** Magnetic declination over Palestine (east, about 5° in 2026): the sensor gives magnetic north. */
const DECLINATION = 5;
/** Within this many degrees the phone counts as facing the qibla. */
const ON_TARGET = 5;

const norm = (a) => ((a % 360) + 360) % 360;
/** The signed turn from a to b, -180..180 (positive: to the right). */
const turn = (a, b) => ((b - a + 540) % 360) - 180;

function dial(bearing) {
  const ticks = [];
  for (let d = 0; d < 360; d += 5) {
    const major = d % 30 === 0;
    ticks.push(`<line x1="0" y1="${major ? -84 : -86}" x2="0" y2="-90" transform="rotate(${d})" class="${major ? 'qb-tick major' : 'qb-tick'}"/>`);
  }
  const letters = [['ش', 0], ['ق', 90], ['ج', 180], ['غ', 270]]
    .map(([t, d]) => `<text data-d="${d}" transform="rotate(${d}) translate(0 -70) rotate(${-d})" class="qb-letter${d === 0 ? ' north' : ''}">${t}</text>`).join('');
  // The Kaaba: a dark block with its gold band, on the rim at the qibla's bearing.
  const kaaba = `<g data-d="${bearing}" transform="rotate(${bearing}) translate(0 -70) rotate(${-bearing})" class="qb-kaaba">
    <rect x="-8" y="-8" width="16" height="16" rx="2"/><rect x="-8" y="-4.5" width="16" height="3" class="band"/></g>`;
  const needle = `<g transform="rotate(${bearing})"><path d="M0 -58 L5 -8 L0 -2 L-5 -8 Z" class="qb-needle"/><path d="M0 0 L4 8 L0 30 L-4 8 Z" class="qb-tail"/></g>`;
  return `<circle r="96" class="qb-rim"/><circle r="90" class="qb-face"/>${ticks.join('')}${letters}${needle}${kaaba}<circle r="4" class="qb-hub"/>`;
}

/** Draws the compass into [box] for a qibla [bearing] (degrees from true north); returns its cleanup. */
export function mountQibla(box, bearing) {
  const deg = Math.round(bearing);
  box.innerHTML = `<section class="card qibla" aria-label="بوصلة القبلة">
    <div class="qb-head"><div><div class="muted tiny">اتجاه القبلة</div><div class="bold">${deg}° من الشمال</div></div>
      <button class="btn small" data-qb-start hidden>تشغيل البوصلة</button></div>
    <div class="qb-wrap"><svg viewBox="-100 -108 200 208" class="qb-svg" role="img" aria-label="القبلة على ${deg}° من الشمال">
      <path d="M0 -107 L6 -97 L-6 -97 Z" class="qb-mark"/>
      <g class="qb-dial">${dial(bearing)}</g></svg></div>
    <p class="qb-say center" aria-live="polite">ضع الهاتف أفقياً بعيداً عن المعادن والمغناطيس.</p>
  </section>`;
  const card = box.querySelector('.qibla');
  const rotor = box.querySelector('.qb-dial');
  const upright = [...box.querySelectorAll('[data-d]')];
  const say = box.querySelector('.qb-say');
  const startBtn = box.querySelector('[data-qb-start]');

  let heading = null;
  let shown = null;
  let onTarget = false;
  let frame = 0;
  let got = false;

  const paint = () => {
    frame = 0;
    if (heading == null) return;
    // Ease towards the reading, the short way round, so the dial does not jitter.
    shown = shown == null ? heading : norm(shown + turn(shown, heading) * 0.25);
    rotor.setAttribute('transform', `rotate(${(-shown).toFixed(1)})`);
    // The letters and the Kaaba stay upright as the dial turns.
    upright.forEach((u) => u.setAttribute('transform', `rotate(${u.dataset.d}) translate(0 -70) rotate(${(-u.dataset.d + shown).toFixed(1)})`));
    const off = turn(shown, bearing);
    const now = Math.abs(off) <= ON_TARGET;
    if (now !== onTarget) {
      onTarget = now;
      card.classList.toggle('on', now);
      if (now) navigator.vibrate?.(60);
    }
    say.textContent = now ? 'أنت باتجاه القبلة ✓'
      : `استدر ${off > 0 ? 'يميناً' : 'يساراً'} ${Math.round(Math.abs(off))}°`;
    if (Math.abs(turn(shown, heading)) > 0.3) frame = requestAnimationFrame(paint);
  };

  const onEvent = (e) => {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading; // iPhone
    else if (e.absolute && typeof e.alpha === 'number') h = 360 - e.alpha; // Android
    if (h == null) return;
    got = true;
    startBtn.hidden = true;
    heading = norm(h + DECLINATION + (screen.orientation?.angle ?? 0));
    if (!frame) frame = requestAnimationFrame(paint);
  };

  const events = ['deviceorientationabsolute', 'deviceorientation'];
  const listen = () => events.forEach((n) => addEventListener(n, onEvent));
  let quiet = 0;
  const waitForSensor = () => {
    quiet = setTimeout(() => {
      if (got) return;
      // A phone whose browser waits for a yes, or a computer with no compass.
      const phone = matchMedia('(pointer: coarse)').matches;
      say.textContent = phone && !startBtn.hidden ? 'اضغط «تشغيل البوصلة» ثم اسمح باستخدام الحساسات.'
        : phone ? 'لم تصل قراءة من بوصلة الهاتف. القبلة على ' + deg + '° من الشمال (جنوب شرق).'
        : `البوصلة تعمل على الهاتف. على الحاسوب: القبلة على ${deg}° من الشمال (جنوب شرق).`;
    }, 2500);
  };

  const DOE = window.DeviceOrientationEvent;
  if (DOE) {
    // Listen at once (Android needs no asking); where the browser asks first (iPhone), the button
    // stays until the user says yes, and goes as soon as a reading comes.
    listen();
    waitForSensor();
    if (typeof DOE.requestPermission === 'function') {
      startBtn.hidden = false;
      startBtn.addEventListener('click', async () => {
        try {
          if ((await DOE.requestPermission()) === 'granted') { startBtn.hidden = true; clearTimeout(quiet); waitForSensor(); }
          else say.textContent = 'لم يُسمح باستخدام البوصلة. يمكن السماح من إعدادات المتصفح.';
        } catch { say.textContent = 'تعذّر تشغيل البوصلة.'; }
      });
    }
  } else {
    say.textContent = `القبلة على ${deg}° من الشمال.`;
  }

  return () => {
    events.forEach((n) => removeEventListener(n, onEvent));
    clearTimeout(quiet);
    if (frame) cancelAnimationFrame(frame);
  };
}
