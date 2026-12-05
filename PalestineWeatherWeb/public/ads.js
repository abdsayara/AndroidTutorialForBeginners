// Ads: one place on each page (two on the home page), filled by a local advertiser when one has
// booked it, else by Google AdSense when it is set up. Never above the weather card, never inside
// warnings, never on the alerts or satellite pages, and none on the home page while a serious
// warning is out. Each ad says plainly that it is one («إعلان», «راعٍ», «مميّز»).

import { api, apiUrl } from './api.js';
import { esc } from './format.js';

/** Where each page's ad goes: after (or before, or at the top of) an element already there. */
const PLACES = {
  '/': [
    { slot: 'home-1', at: '#radar-card', how: 'after' },
    { slot: 'home-2', at: 'section.metrics', how: 'after' },
  ],
  '/hourly': [{ slot: 'hourly', at: '#slot > .page > section.card', how: 'after' }],
  '/cities': [{ slot: 'cities', at: '#list > :nth-child(5)', how: 'after' }],
  '/map': [{ slot: 'map', at: '#wrap', how: 'before' }],
  '/roads': [{ slot: 'roads', at: '#overview', how: 'after' }],
  '/prayer': [{ slot: 'prayer', at: 'section.next-prayer', how: 'after' }],
  '/currency': [{ slot: 'currency', at: 'section.converter', how: 'after' }],
  '/farming': [{ slot: 'farm', at: '#farm-card', how: 'after' }],
  '/directory': [{ slot: 'directory', at: '#results', how: 'prepend' }],
  '/weather-maps': [{ slot: 'weather-maps', at: 'section.wm-card', how: 'after' }],
  '/stations': [{ slot: 'stations', at: '.stations > :nth-child(2)', how: 'after' }],
  '/more': [{ slot: 'more', at: 'nav.menu', how: 'after' }],
};

/** Inside the iPhone app Google's web ads are not allowed; local ads are. */
const native = typeof window !== 'undefined' && (window.Capacitor?.isNativePlatform?.() || location.protocol === 'capacitor:');

let feed = null;
let feedAt = 0;
function loadAds() {
  if (!feed || Date.now() - feedAt > 10 * 60e3) {
    feedAt = Date.now();
    feed = api('/api/ads').then((r) => r.data).catch(() => ({ ads: [], adsense: null, quiet: false }));
  }
  return feed;
}

const norm = (s) => String(s ?? '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^قرب /, '').trim();
/** An ad meant for some towns only shows where the chosen place is one of them. */
export function forPlace(ad, place) {
  if (!ad.cities?.length) return true;
  const here = [place?.name, place?.area].map(norm).filter(Boolean);
  return ad.cities.map(norm).some((c) => here.some((h) => h.includes(c) || c.includes(h)));
}

/** One ad for a place on the page, chosen by weight among those that fit. */
export function pick(ads, slot, place, category = null, rnd = Math.random) {
  const fit = ads.filter((a) => a.slots.includes(slot) && forPlace(a, place)
    && (!category || !a.categories?.length || a.categories.includes(category)));
  if (!fit.length) return null;
  let r = rnd() * fit.reduce((s, a) => s + a.weight, 0);
  for (const a of fit) { r -= a.weight; if (r < 0) return a; }
  return fit[fit.length - 1];
}

const target = (ad) => ad.url ?? (ad.phone ? `tel:${ad.phone}` : null);

function logo(ad, size) {
  if (ad.image) return `<img class="ad-logo" src="${esc(ad.image)}" width="${size}" height="${size}" alt="" loading="lazy" data-drop>`;
  return `<span class="ad-logo" style="background:${esc(ad.color ?? '#3a5f8f')}" aria-hidden="true">${esc(ad.emoji ?? (ad.advertiser ?? ad.title ?? '').slice(0, 1))}</span>`;
}

/** The ad as HTML: the whole card is the link (when it has one), marked as sponsored. */
export function adHtml(ad) {
  const name = ad.advertiser ?? ad.title ?? '';
  const href = target(ad);
  const open = href ? `<a class="ad-link" href="${esc(href)}" ${href.startsWith('http') ? 'target="_blank" rel="sponsored noopener"' : ''} data-ad-click="${esc(ad.id)}">` : '<div class="ad-link">';
  const close = href ? '</a>' : '</div>';
  const body = ad.body ? `<span class="ad-text">${esc(ad.body)}</span>` : '';
  const cta = href ? `<span class="ad-cta">${esc(ad.cta)}</span>` : '';
  const aria = `aria-label="${ad.kind === 'strip' ? 'راعٍ' : 'إعلان'}${name ? `: ${esc(name)}` : ''}"`;
  const title = ad.title ? `<b>${esc(ad.title)}</b>` : '';
  // A picture alone: the picture is the ad.
  if (ad.image && !ad.title && !ad.body) {
    return `<aside class="card ad ad-picture" data-ad="${esc(ad.id)}" ${aria}>${open}<img src="${esc(ad.image)}" alt="${esc(name)}" loading="lazy" data-drop><span class="ad-label">${ad.kind === 'strip' ? 'راعٍ' : ad.kind === 'featured' ? '⭐ مميّز' : 'إعلان'}</span>${close}</aside>`;
  }
  if (ad.kind === 'strip') {
    return `<aside class="card ad ad-strip" data-ad="${esc(ad.id)}" ${aria}>${open}${logo(ad, 34)}
      <span class="grow">${ad.advertiser ? `برعاية <b>${esc(ad.advertiser)}</b>` : title}${ad.body ? `${ad.advertiser || ad.title ? ' · ' : ''}${esc(ad.body)}` : ''}</span><span class="ad-label">راعٍ</span>${close}</aside>`;
  }
  if (ad.kind === 'hero') {
    const pic = ad.image
      ? `<img class="ad-pic" src="${esc(ad.image)}" alt="" loading="lazy" data-drop>`
      : `<span class="ad-pic" style="background:${esc(ad.color ?? '#2f6b2f')}" aria-hidden="true">${esc(ad.emoji ?? '')}</span>`;
    return `<aside class="card ad ad-hero" data-ad="${esc(ad.id)}" ${aria}>${open}${pic}
      <span class="ad-in"><span class="grow"><span class="ad-label">إعلان</span>${title}${body}</span>${cta}</span>${close}</aside>`;
  }
  const label = ad.kind === 'featured' ? '⭐ مميّز' : 'إعلان';
  return `<aside class="card ad ad-banner${ad.kind === 'featured' ? ' ad-featured' : ''}" data-ad="${esc(ad.id)}" ${aria}>${open}${logo(ad, 54)}
    <span class="grow"><span class="ad-label">${label}</span>${title}${body}</span>${cta}${close}</aside>`;
}

// ---------------------------------------------------------------- AdSense

let adsenseLoaded = false;
function adsenseHtml(cfg) {
  return `<aside class="card ad ad-google" aria-label="إعلان"><span class="ad-label">إعلان</span>
    <ins class="adsbygoogle" style="display:block" data-ad-client="${esc(cfg.client)}"${cfg.slot ? ` data-ad-slot="${esc(cfg.slot)}"` : ''} data-ad-format="auto" data-full-width-responsive="true"></ins></aside>`;
}
function startAdsense(cfg, box) {
  if (!adsenseLoaded) {
    adsenseLoaded = true;
    const s = document.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(cfg.client)}`;
    document.head.append(s);
  }
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { box.remove(); }
}

// ---------------------------------------------------------------- counting

const seen = new Set();
let pending = [];
let flushTimer = null;
const ping = (q) => fetch(apiUrl(`/api/ad-seen?${q}`), { keepalive: true }).catch(() => {});
function countView(id) {
  if (seen.has(id)) return;
  seen.add(id);
  pending.push(id);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { const ids = pending.splice(0, 8); if (ids.length) ping(`ids=${ids.join(',')}`); }, 1500);
}
const watcher = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { countView(e.target.dataset.ad); watcher.unobserve(e.target); }
  }, { threshold: 0.5 })
  : null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ad-click]');
    if (a) ping(`click=1&ids=${encodeURIComponent(a.dataset.adClick)}`);
  });
}

// ---------------------------------------------------------------- placing

let observer = null;

/** Puts the page's ads in place, now and whenever the page redraws the part they follow. */
export async function placeAds(path, root, place, cancelled) {
  observer?.disconnect();
  observer = null;
  const places = PLACES[path];
  if (!places) return;
  const { ads = [], adsense = null, quiet = false } = await loadAds();
  if (cancelled() || (quiet && path === '/')) return;
  const google = native ? null : adsense;
  const chosen = new Map();
  const choose = (p) => {
    const category = p.slot === 'directory' ? root.querySelector('[data-action="cat"][aria-pressed="true"]')?.dataset.id ?? null : null;
    const key = `${p.slot}|${category}`;
    if (!chosen.has(key)) chosen.set(key, pick(ads, p.slot, place, category));
    return chosen.get(key);
  };
  const fill = () => {
    for (const p of places) {
      if (root.querySelector(`[data-slot="${p.slot}"]`)) continue;
      const at = root.querySelector(p.at);
      if (!at) continue;
      const ad = choose(p);
      // Sponsor strips and the directory's featured place are local only.
      const useGoogle = !ad && google && !['map', 'prayer', 'weather-maps', 'directory'].includes(p.slot);
      if (!ad && !useGoogle) continue;
      const box = document.createElement('div');
      box.className = 'ad-slot';
      box.dataset.slot = p.slot;
      box.innerHTML = ad ? adHtml(ad) : adsenseHtml(google);
      if (p.how === 'after') at.after(box);
      else if (p.how === 'before') at.before(box);
      else at.prepend(box);
      if (ad) watcher?.observe(box.firstElementChild);
      else startAdsense(google, box);
    }
  };
  fill();
  observer = new MutationObserver(() => { if (!cancelled()) fill(); else observer?.disconnect(); });
  observer.observe(root, { childList: true, subtree: true });
}
