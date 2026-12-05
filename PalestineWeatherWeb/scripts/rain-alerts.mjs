// Rain-on-its-way alerts: asks the website which areas have rain falling or coming within half an
// hour (read from the radar, which sees two hours ahead, on unsettled days only), and sends each such area's phones a
// notification through Firebase, to the topic «rain_<city id>». At most one alert an area every
// two hours. Run every few minutes by GitHub Actions (.github/workflows/rain-radar-alerts.yml).
//
// Environment:
//   FIREBASE_SERVICE_ACCOUNT  the Firebase service account key (JSON). Without it: a dry run.
//   STATE_FILE                where the last alert time of each area is kept (default rain-alerts-state.json)
//   SITE                      the website (default https://palestine-weather.vercel.app)

import { createSign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { CITIES } from '../server/cities.js';
import { rainWatchText } from '../public/insights.js';
import { NOTIFY_MINUTES } from '../server/nowcast.js';

const SITE = process.env.SITE ?? 'https://palestine-weather.vercel.app';
const STATE_FILE = process.env.STATE_FILE ?? 'rain-alerts-state.json';
export const GAP_MS = 2 * 3600_000;

/** The notifications to send now, and the state after them. */
export function plan(view, state, now = Date.now()) {
  const sends = [];
  const next = { ...state };
  for (const c of CITIES) {
    const r = view.areas?.[c.id];
    if (!r || (r.state !== 'now' && r.state !== 'soon')) continue;
    // The radar looks two hours ahead; phones hear of it once it is half an hour away.
    if (r.state === 'soon' && r.minutes > NOTIFY_MINUTES) continue;
    // Light rain at the end of a spell is no news.
    if (r.tail) continue;
    if (now - (state[c.id] ?? 0) < GAP_MS) continue;
    const said = rainWatchText({ ...r, at: view.at }, now);
    if (!said) continue;
    const body = view.motion?.from ? `${said}، قادمة من ${view.motion.from}` : said;
    sends.push({
      topic: `rain_${c.id}`,
      title: r.state === 'now' ? `أمطار في ${c.name}` : `أمطار تقترب من ${c.name}`,
      body,
      data: { type: 'rain', id: `radar_${c.id}_${String(view.at).slice(0, 16)}`, level: r.level >= 3 ? 'warn' : 'info' },
    });
    next[c.id] = now;
  }
  // Forget areas not alerted for a day.
  for (const [k, t] of Object.entries(next)) if (now - t > 86400_000) delete next[k];
  return { sends, state: next };
}

const b64url = (v) => Buffer.from(v).toString('base64url');

/** A short-lived access token for Firebase Cloud Messaging, from the service account key. */
async function accessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const signature = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(account.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${signature}` }),
  });
  if (!res.ok) throw new Error(`token: HTTP ${res.status}`);
  return (await res.json()).access_token;
}

async function send(account, token, m) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        topic: m.topic,
        notification: { title: m.title, body: m.body },
        data: m.data,
        // Rain half an hour away is no news an hour later.
        android: { priority: 'HIGH', ttl: '1800s' },
        apns: { headers: { 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 1800) }, payload: { aps: { sound: 'default' } } },
      },
    }),
  });
  if (!res.ok) throw new Error(`send ${m.topic}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

async function main() {
  const state = JSON.parse(await readFile(STATE_FILE, 'utf8').catch(() => '{}'));
  const res = await fetch(`${SITE}/api/nowcast-areas`, { signal: AbortSignal.timeout(50_000) });
  if (!res.ok) throw new Error(`nowcast: HTTP ${res.status}`);
  const view = (await res.json()).data;
  const states = Object.values(view.areas ?? {}).map((a) => a.state);
  if (states.every((s) => s === 'stable')) { console.log('Settled weather everywhere: the radar was not read.'); return; }
  const { sends, state: next } = plan(view, state);
  console.log(`Radar picture ${view.at ?? '(none)'}: ${sends.length} alert(s) to send.`);

  const key = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!key) {
    for (const m of sends) console.log(`[dry run] ${m.topic}: ${m.title} — ${m.body}`);
    if (sends.length) console.log('::warning::FIREBASE_SERVICE_ACCOUNT is not set: nothing was sent.');
    return;
  }
  if (!sends.length) { await writeFile(STATE_FILE, JSON.stringify(next)); return; }
  const account = JSON.parse(key);
  const token = await accessToken(account);
  const done = { ...state };
  for (const m of sends) {
    try {
      await send(account, token, m);
      done[m.topic.slice(5)] = next[m.topic.slice(5)];
      console.log(`sent ${m.topic}: ${m.title} — ${m.body}`);
    } catch (e) { console.log(`::warning::${e.message}`); }
  }
  // Keep the forgetting of old areas from the plan, and the times of what was actually sent.
  for (const k of Object.keys(done)) if (!(k in next)) delete done[k];
  await writeFile(STATE_FILE, JSON.stringify(done));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
