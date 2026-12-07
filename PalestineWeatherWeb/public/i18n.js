// Interface language. Arabic is written in the code; English is laid over it by translating
// the page's text as it is drawn (text nodes, a few attributes, and canvas text).
// Place names from the data, news and directory entries stay as they are.

// Letters only: a word ends at Arabic punctuation (، ؛ ؟) as at a space.
const AR = '\\u0621-\\u065F\\u0671-\\u06D3';
const HAS_AR = /[\u0600-\u06FF]/;

export const lang = (() => {
  try { return JSON.parse(localStorage.getItem('pw.lang')) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; }
})();
export const isEn = lang === 'en';

export function setLang(v) {
  try { localStorage.setItem('pw.lang', JSON.stringify(v === 'en' ? 'en' : 'ar')); } catch { /* stays as it is */ }
  location.reload();
}

let dict = null;
let phrases = null;
const memo = new Map();

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
const UNIT = { 'دقيقة': 'min', 'دقائق': 'min', 'د': 'min', 'ساعة': 'h', 'ساعات': 'h', 'ساعتين': '2 h', 'س': 'h', 'يوم': 'day', 'أيام': 'days', 'يوماً': 'days', 'ثانية': 's' };
// Patterns whose word order changes in English, before the word-by-word pass.
const RULES = [
  [/(\d+)\s*م\s+(فوق|تحت)\s+(?:مستوى\s+)?سطح البحر/g, (_, n, w) => `${n} m ${w === 'فوق' ? 'above' : 'below'} sea level`],
  [/(\d{1,2}(?::\d{2})?)\s*ص(?![\u0621-\u065F])/g, '$1 AM'],
  [/(\d{1,2}(?::\d{2})?)\s*م(?![\u0621-\u065F])/g, '$1 PM'],
  [/(?:منذ|قبل)\s+(\d+)\s*(دقيقة|دقائق|ساعة|ساعات|يوم|أيام|يوماً|ثانية|د|س)(?![\u0621-\u065F])/g, (_, n, u) => `${n} ${UNIT[u]} ago`],
  [/(?:بعد|خلال)\s+(\d+)\s*(دقيقة|دقائق|ساعة|ساعات|يوم|أيام|يوماً|د|س)(?![\u0621-\u065F])/g, (_, n, u) => `in ${n} ${UNIT[u]}`],
  [/(\d+)\s*(دقيقة|دقائق|ساعة|ساعات|يوماً|أيام|يوم)(?![\u0621-\u065F])/g, (_, n, u) => `${n} ${UNIT[u]}`],
  [/(\d+)\s*س(?![\u0621-\u065F])\s*(\d+)\s*د(?![\u0621-\u065F])/g, '$1h $2m'],
];

/** English for one piece of Arabic interface text; the text itself when there is none. */
export function t(s) {
  if (!dict || typeof s !== 'string' || !HAS_AR.test(s)) return s;
  const hit = memo.get(s);
  if (hit !== undefined) return hit;
  const lead = s.match(/^\s*/)[0];
  const trail = s.match(/\s*$/)[0];
  const core = s.trim();
  let out = dict[core] ?? dict[core.replace(/[.:،]$/, '')];
  if (out === undefined) {
    out = core.replace(/[٠-٩]/g, (d) => DIGITS[d]);
    for (const [rx, to] of RULES) out = out.replace(rx, to);
    out = out.replace(phrases, (m) => dict[m]);
    out = out.replace(/(^|[\s(])و\s?(?=\d)/g, '$1and ');
    out = out.replace(/،/g, ',').replace(/؛/g, ';').replace(/؟/g, '?').replace(/٪/g, '%');
  }
  const res = lead + out + trail;
  if (memo.size > 5000) memo.clear();
  memo.set(s, res);
  return res;
}

const ATTRS = ['aria-label', 'placeholder', 'title', 'alt'];
// Text written by people, not the interface: bulletins, news, reports and posts stay as written.
const RAW = '[translate="no"],[data-raw],.b-day,.post-text,.news-text,.report .title,.report .small,.article-title,.article-body';
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT']);

function skip(el) {
  return !el || SKIP.has(el.nodeName) || el.closest?.(RAW);
}

function translateNode(node) {
  if (node.nodeType === 3) {
    const v = node.nodeValue;
    if (HAS_AR.test(v) && !skip(node.parentElement)) {
      const n = t(v);
      if (n !== v) node.nodeValue = n;
    }
    return;
  }
  if (node.nodeType !== 1 || skip(node)) return;
  for (const a of ATTRS) {
    const v = node.getAttribute(a);
    if (v && HAS_AR.test(v)) { const n = t(v); if (n !== v) node.setAttribute(a, n); }
  }
  if (node.nodeName === 'INPUT' && /^(button|submit)$/.test(node.type) && HAS_AR.test(node.value)) node.value = t(node.value);
  for (let c = node.firstChild; c; c = c.nextSibling) translateNode(c);
}

/** Loads the English words and keeps the page translated from now on. Arabic: nothing to do. */
export async function initI18n() {
  if (!isEn) return;
  dict = (await import('./i18n-en.js')).default;
  const keys = Object.keys(dict).filter((k) => k.length > 1).sort((a, b) => b.length - a.length);
  phrases = new RegExp(`(?<![${AR}])(?:${keys.map(esc).join('|')})(?![${AR}])`, 'g');
  const root = document.documentElement;
  root.lang = 'en'; root.dir = 'ltr';
  // Canvas text (the map's labels, the shared weather picture) goes through the same words.
  const P = CanvasRenderingContext2D.prototype;
  for (const m of ['fillText', 'strokeText', 'measureText']) {
    const orig = P[m];
    P[m] = function (text, ...rest) { return orig.call(this, t(String(text)), ...rest); };
  }
  translateNode(document.head.querySelector('title'));
  document.title = t(document.title);
  translateNode(document.body);
  new MutationObserver((list) => {
    for (const r of list) {
      if (r.type === 'characterData') translateNode(r.target);
      else if (r.type === 'attributes') translateNode(r.target);
      else r.addedNodes.forEach(translateNode);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  new MutationObserver(() => { const n = t(document.title); if (n !== document.title) document.title = n; })
    .observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true });
}
