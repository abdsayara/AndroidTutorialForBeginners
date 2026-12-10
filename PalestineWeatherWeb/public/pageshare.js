// A page as a picture to share (history, seasons, prayer, rain, farm, sea): one 1080x1350 card in
// the same frame as the weather card (the brand at the top, the address at the bottom), and a sheet
// to share it with its text and link, copy the text and link, or save the picture. The same as the
// Android app's.
import { icon } from './icons.js';

const W = 1080;
const H = 1350;
const L = 84;
const R = W - 84;
const SITE = 'palestine-weather.vercel.app';
const FONT = "'MiSans Arabic', system-ui, sans-serif";

export const COLORS = {
  night: ['#16304F', '#2B5A86', '#3E7AAE'],
  rain: ['#1F4E79', '#2F75A8', '#5FA2CF'],
  farm: ['#2E5D3A', '#4C8A4F', '#86B66A'],
  winter: ['#3B4C7A', '#5E73A8', '#9DB3DA'],
  sea: ['#0F5A66', '#1E8A92', '#4FB9B5'],
};

/** The button for a page's header. */
export const shareButton = () => `<button class="icon-btn" data-action="page-share" aria-label="مشاركة">${icon('share')}</button>`;

/** Text drawn on a canvas carries no bidi isolation marks. */
const plain = (s) => String(s ?? '').replace(/[⁦-⁩]/g, '');

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** The font size (px, from `size` down) at which `text` fits in `width`. */
function fit(ctx, text, size, weight, width) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 4; } while (ctx.measureText(text).width > width && s > 30);
  return s + 4;
}

function wrap(ctx, text, max) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width > max && line) { out.push(line); line = w; } else line = next;
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * @param {{kind: string, title: string, sub: string, big?: string, bigUnit?: string, headline?: string,
 *   tiles?: {label: string, value: string, sub?: string}[], text?: string, footer: string, colors: string[]}} s
 */
export async function pageCardBlob(s) {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W * 0.45, H);
  s.colors.forEach((c, i) => g.addColorStop(i / (s.colors.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const text = (t, x, y, size, { weight = 400, color = '#fff', align = 'right', width = R - L } = {}) => {
    ctx.textAlign = align;
    fit(ctx, t, size, weight, width);
    ctx.fillStyle = color;
    ctx.fillText(t, x, y);
  };

  // Brand row.
  const logo = await loadImage('/logo.svg').catch(() => null);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.roundRect(R - 112, 76, 112, 92, 24); ctx.fill();
  if (logo) ctx.drawImage(logo, R - 102, 88, 92, 70);
  text('طقس الوطن', R - 136, 136, 40, { weight: 600 });

  // The page's name in a pill.
  ctx.font = `400 36px ${FONT}`;
  const pw = ctx.measureText(s.kind).width + 56;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(R - pw, 220, pw, 66, 33); ctx.fill();
  text(s.kind, R - 28, 266, 36);

  text(plain(s.title), R, 380, 80, { weight: 700 });
  text(plain(s.sub), R, 436, 36, { color: 'rgba(255,255,255,0.85)' });

  let y = 470;
  if (s.big != null) {
    const big = plain(s.big);
    const unit = s.bigUnit ? plain(s.bigUnit) : null;
    ctx.font = `700 58px ${FONT}`;
    const unitW = unit ? ctx.measureText(unit).width + 28 : 0;
    const size = fit(ctx, big, 190, 700, R - L - unitW);
    y += size * 0.95;
    ctx.direction = 'ltr';
    text(big, R, y, size, { weight: 700 });
    ctx.direction = 'rtl';
    ctx.font = `700 ${size}px ${FONT}`;
    const bw = ctx.measureText(big).width;
    if (unit) text(unit, R - bw - 28, y, 58, { weight: 700 });
    if (s.headline) { y += 74; text(plain(s.headline), R, y, 52, { weight: 700 }); }
  } else if (s.headline) {
    const size = fit(ctx, plain(s.headline), 96, 700, R - L);
    y += size + 30;
    text(plain(s.headline), R, y, size, { weight: 700 });
  }

  const tiles = s.tiles ?? [];
  if (tiles.length) {
    const per = tiles.length === 3 || tiles.length === 5 || tiles.length === 6 ? 3 : Math.min(4, tiles.length);
    const gap = 20;
    const tw = (R - L - gap * (per - 1)) / per;
    const th = tiles.some((t) => t.sub) ? 170 : 140;
    y += 44;
    for (let r = 0; r < tiles.length; r += per) {
      tiles.slice(r, r + per).forEach((t, i) => {
        const x = R - (i + 1) * tw - i * gap;
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath(); ctx.roundRect(x, y, tw, th, 28); ctx.fill();
        text(t.label, x + tw / 2, y + 50, 30, { color: 'rgba(255,255,255,0.8)', align: 'center', width: tw - 20 });
        text(plain(t.value), x + tw / 2, y + 112, 44, { weight: 600, align: 'center', width: tw - 20 });
        if (t.sub) text(plain(t.sub), x + tw / 2, y + 152, 28, { color: 'rgba(255,255,255,0.8)', align: 'center', width: tw - 20 });
      });
      y += th + gap;
    }
  }

  if (s.text) {
    ctx.font = `400 40px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    const room = Math.max(0, Math.min(5, Math.floor((H - 170 - (y + 24)) / 62)));
    const lines = wrap(ctx, plain(s.text), R - L);
    if (lines.length > room && room) lines[room - 1] = `${lines[room - 1].replace(/\s*\S+$/, '')}…`;
    lines.slice(0, room).forEach((line, i) => ctx.fillText(line, R, y + 64 + i * 62));
  }

  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(L, H - 130, R - L, 2);
  ctx.direction = 'ltr';
  text(SITE, L, H - 70, 32, { color: 'rgba(255,255,255,0.9)', align: 'left' });
  ctx.direction = 'rtl';
  text(s.footer, R, H - 70, 32, { color: 'rgba(255,255,255,0.9)' });
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/** Opens the sheet: the picture, then share it, copy the text and link, or save it. `s.path` is the page («history»). */
export async function openPageShare(s) {
  const blob = await pageCardBlob(s);
  if (!blob) return;
  const link = `https://${SITE}/${s.path}`;
  const message = `${plain(s.message)}\n${link}`;
  const file = new File([blob], 'palestine-weather.png', { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const canShare = !!navigator.canShare?.({ files: [file] });

  const dlg = document.createElement('dialog');
  dlg.className = 'share-sheet page-share';
  dlg.setAttribute('aria-label', 'مشاركة');
  dlg.innerHTML = `
    <img src="${url}" alt="الصورة التي ستُشارك" width="540" height="675">
    <div class="share-actions col">
      ${canShare ? '<button class="btn primary" data-share>مشاركة الصورة</button>' : ''}
      <button class="btn" data-copy>نسخ النص والرابط</button>
      <a class="btn ${canShare ? '' : 'primary'}" href="${url}" download="palestine-weather.png">تنزيل الصورة</a>
      <button class="btn ghost" data-close>إغلاق</button>
    </div>`;
  document.body.append(dlg);
  const close = () => { dlg.close(); dlg.remove(); URL.revokeObjectURL(url); };
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) close();
    else if (e.target.closest('[data-share]')) {
      try { await navigator.share({ files: [file], title: 'طقس الوطن', text: message }); close(); } catch { /* cancelled */ }
    } else if (e.target.closest('[data-copy]')) {
      const b = e.target.closest('[data-copy]');
      try { await navigator.clipboard.writeText(message); b.textContent = 'نُسخ ✓'; } catch { b.textContent = 'تعذّر النسخ'; }
      setTimeout(close, 900);
    }
  });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.showModal();
}
