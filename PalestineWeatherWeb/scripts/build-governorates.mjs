// Builds server/data/governorates.json: points across Palestine, each tagged with the Palestinian
// governorate it lies in, from Wikidata (CC0). A place's governorate is then read from the points
// nearest it, which follows the real boundaries far better than distance to a city centre.
//   node scripts/build-governorates.mjs [wikidata-result.json]
import { readFile, writeFile } from 'node:fs/promises';

const QUERY = `SELECT DISTINCT ?item ?coord ?govAr WHERE {
  ?gov wdt:P31 wd:Q50495. ?gov rdfs:label ?govAr FILTER(lang(?govAr)="ar").
  ?item wdt:P131+ ?gov; wdt:P625 ?coord.
}`;

// The governorate as people name the area: «محافظة رام الله والبيرة» → «رام الله».
const SHORT = {
  'محافظة القدس': 'القدس', 'محافظة رام الله والبيرة': 'رام الله', 'محافظة بيت لحم': 'بيت لحم',
  'محافظة الخليل': 'الخليل', 'محافظة نابلس': 'نابلس', 'محافظة جنين': 'جنين', 'محافظة طولكرم': 'طولكرم',
  'محافظة قلقيلية': 'قلقيلية', 'محافظة سلفيت': 'سلفيت', 'محافظة أريحا والأغوار': 'أريحا',
  'محافظة طوباس والأغوار الشمالية': 'طوباس', 'محافظة شمال غزة': 'شمال غزة', 'محافظة غزة': 'غزة',
  'محافظة دير البلح': 'دير البلح', 'محافظة خان يونس': 'خان يونس', 'محافظة رفح': 'رفح',
};

const json = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], 'utf8'))
  : await (await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(QUERY)}`, { headers: { 'User-Agent': 'weather-app-geodata/1.0' } })).json();

const byGov = new Map();
for (const b of json.results.bindings) {
  const name = SHORT[b.govAr.value];
  const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord.value);
  if (!name || !m) continue;
  const lon = +m[1], lat = +m[2];
  if (lat < 31.1 || lat > 32.6 || lon < 34.2 || lon > 35.6) continue;
  if (!byGov.has(name)) byGov.set(name, []);
  byGov.get(name).push([+lat.toFixed(4), +lon.toFixed(4)]);
}

// Drop points far from the rest of their governorate (a wrong coordinate on Wikidata).
const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos((a[0] * Math.PI) / 180));
const median = (xs) => { const v = [...xs].sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
const names = [...byGov.keys()].sort();
const points = [];
const seen = new Set();
for (const [name, pts] of byGov) {
  const mid = [median(pts.map((p) => p[0])), median(pts.map((p) => p[1]))];
  const far = Math.max(12, median(pts.map((p) => km(p, mid))) * 4);
  for (const p of pts) {
    const key = `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
    if (km(p, mid) > far || seen.has(key)) continue;
    seen.add(key);
    points.push([p[0], p[1], names.indexOf(name)]);
  }
}
await writeFile(new URL('../server/data/governorates.json', import.meta.url), JSON.stringify({
  source: 'Wikidata (CC0)', names, points,
}));
console.log(names.map((n) => `${n}: ${points.filter((p) => names[p[2]] === n).length}`).join('\n'), '\ntotal', points.length);
