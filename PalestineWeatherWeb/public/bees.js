// «النحّال»: the beekeeper's weather: when the bees fly, when to open the hives, the week,
// warnings for the apiary, what is in flower now and the month's task.
import { api } from './api.js';
import { esc } from './format.js';
import * as F from './format.js';
import { weatherIcon } from './icons.js';
import { actions, errorBox, header, spinner, staleBanner } from './views.js';

const DOT = { good: '#6fd08c', some: '#ffd27a', none: 'rgba(127,127,127,.35)' };
const WARN = { cold: '❄️', heat: '🔥', wind: '💨', rain: '🌧️' };
const level = (v) => `<span class="bee-lvl" aria-label="${v} من 3">${[1, 2, 3].map((i) => `<i class="${i <= v ? 'on' : ''}"></i>`).join('')}</span>`;

export async function beesPage(el, ctx, cancelled) {
  el.innerHTML = `<div class="page">${header('النحّال 🐝', ctx.city.name, { back: '/more' })}<div id="slot">${spinner}</div></div>`;
  const slot = el.querySelector('#slot');
  const load = async () => {
    try {
      const r = await api(`/api/bees?${ctx.placeQuery()}`);
      if (cancelled()) return;
      const d = r.data, t = d.today, i = d.inspect;
      slot.innerHTML = staleBanner(r) + `
        <section class="bee-hero">
          <div class="small">${esc(F.relativeDay(t.date))}، ${esc(F.arabicDate(t.date))}</div>
          <h2>${esc(t.headline)}</h2>
          <div class="sea-count"><div><span>العظمى</span><b>${F.deg(t.max)}</b></div><div><span>الرياح</span><b>${esc(F.wind(t.wind))}</b></div><div><span>المطر</span><b>${t.rain >= 0.5 ? esc(F.rain(t.rain)) : 'لا'}</b></div></div>
          <div class="bee-hrs" dir="ltr">${t.hours.map((h) => `<div><i style="background:${DOT[h.flight]}"></i><span>${h.h}</span></div>`).join('')}</div>
          <div class="sol-key small"><span><i style="background:${DOT.good}"></i>طيران جيد</span><span><i style="background:${DOT.some}"></i>محدود</span><span><i style="background:${DOT.none}"></i>لا طيران (برد أو مطر أو ريح)</span></div>
        </section>
        <section class="card"><h2>🔍 أفضل وقت لفحص الخلايا</h2>
          ${i ? `<div class="row"><div class="grow"><b class="bee-big">${esc(F.relativeDay(i.date))} ${F.ltr(`${i.from}–${i.to}`)}</b>
              <div class="small muted">${F.deg(i.temp)} · ${esc(F.weatherText(i.code))} · رياح ${esc(F.wind(i.wind))}</div></div>
              <span class="tag ${i.status === 'good' ? 'open' : 'busy'}">${i.status === 'good' ? 'ممتاز' : 'مناسب'}</span></div>`
            : '<p class="small">لا يوم مناسب لفتح الخلايا هذا الأسبوع: الجو بارد أو ماطر أو عاصف. اكتفِ بوزن الخلايا من الخلف.</p>'}
          <p class="small muted" style="margin-bottom:0">لا تفتح الخلية تحت 15° ولا في الريح والمطر: تبرد الحضنة.</p></section>
        <section class="card"><h2>الأسبوع للنحل</h2>
          <div class="bee-week">${d.week.map((w) => `<div><span>${esc(w.word)}</span>${weatherIcon(w.code, { size: 22 })}<b>${F.deg(w.max)}</b><i style="background:${DOT[w.flight]}"></i></div>`).join('')}</div></section>
        ${d.warnings.length ? `<section class="card"><h2>تنبيهات النحّال</h2>${d.warnings.map((w) => `<p class="small bee-warn">${WARN[w.kind] ?? '⚠️'} ${esc(w.text)}</p>`).join('')}</section>` : ''}
        <section class="card"><div class="row"><h2 class="grow">المراعي والأزهار الآن</h2><span class="small muted">تقريبي لمنطقتك</span></div>
          ${d.forage.now.map((f) => `<div class="bee-fl"><span class="ic">${f.icon}</span><div class="grow"><b>${esc(f.name)}</b><div class="small muted">${esc(f.line)}</div></div>${level(f.value)}</div>`).join('')}
          ${d.forage.next ? `<div class="bee-fl"><span class="ic">${d.forage.next.icon}</span><div class="grow"><b>${esc(d.forage.next.name)}</b><div class="small muted">${esc(d.forage.next.line)}</div></div><span class="small muted">بعد ${d.forage.next.weeks === 1 ? 'أسبوع' : d.forage.next.weeks === 2 ? 'أسبوعين' : `${d.forage.next.weeks} أسابيع`}</span></div>` : ''}</section>
        <section class="card"><h2>📋 نصيحة الشهر: ${esc(d.tip.month)}</h2><p class="small" style="margin:0">${esc(d.tip.text)}</p></section>
        <p class="tiny muted center">حدود الطيران تقريبية، ومواعيد الإزهار تختلف بين الساحل والجبال والأغوار.</p>`;
    } catch {
      if (!cancelled()) slot.innerHTML = errorBox();
    }
  };
  load();
  return actions(el, { retry: load });
}
