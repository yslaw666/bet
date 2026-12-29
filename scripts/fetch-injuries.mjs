// Foot, compléments API-Sports (plan gratuit : 100 appels par jour, aujourd'hui et demain seulement) :
//  - blessés et suspendus des matchs d'aujourd'hui et demain (m.inj = { h: [...], a: [...] }), relevés au plus toutes les 2 h ;
//  - photos des joueurs (effectif de chaque club, 6 clubs par passage, gardé 14 jours) pour les buteurs sans photo.
// Le cache (apsFoot) est repris des données déjà publiées, car data/football.json est refait à chaque passage.
import fs from 'node:fs';

const KEY = process.env.API_SPORTS_KEY;
if (!KEY) console.log('API_SPORTS_KEY absente : pas de nouveaux blessés, photos déjà relevées gardées.');
const API = 'https://v3.football.api-sports.io';
const LEAGUES = { 61: 'fr1', 39: 'en1', 140: 'es1', 135: 'it1', 78: 'de1', 88: 'nl1', 94: 'pt1', 40: 'en2', 2: 'cl' };
const REASON = [[/red card|suspen/i, 'Suspendu'], [/yellow/i, 'Suspendu (cartons)'], [/knee|acl|menisc/i, 'Genou'], [/hamstring/i, 'Ischios'], [/ankle/i, 'Cheville'],
  [/calf/i, 'Mollet'], [/thigh|muscle|groin|adductor/i, 'Blessure musculaire'], [/achilles/i, 'Tendon d\u2019Achille'], [/foot|toe/i, 'Pied'], [/back/i, 'Dos'],
  [/head|concussion/i, 'Commotion'], [/illness|virus|flu/i, 'Malade'], [/broken|fracture/i, 'Fracture'], [/shoulder/i, 'Épaule'], [/hip/i, 'Hanche'],
  [/international duty|africa cup|asian cup/i, 'En sélection'], [/personal|family/i, 'Raisons personnelles'], [/rest/i, 'Repos'], [/injur/i, 'Blessé']];
const fr = r => { for (const [x, l] of REASON) if (x.test(r || '')) return l; return 'Absent'; };
const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\b(fc|cf|afc|ac|sc|ssc|as|rc|cd|ud|sd|rcd|vfb|vfl|tsg|bv|fk|sv|club|calcio|de|the|sl|sporting clube)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const sim = (a, b) => {
  const x = strip(a), y = strip(b);
  if (!x || !y) return 0;
  if (x === y || x.includes(y) || y.includes(x)) return 1;
  const A = new Set(x.split(' ')), B = new Set(y.split(' '));
  return [...A].filter(t => B.has(t) && t.length > 2).length / Math.min(A.size, B.size);
};
const unesc = s => String(s || '').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const f = { json: 'data/football.json', js: 'data/football.js', key: 'footballData' };
if (!fs.existsSync(f.json)) { console.log('Pas de données foot.'); process.exit(0); }
const data = JSON.parse(fs.readFileSync(f.json, 'utf8'));
const teams = data.teams || {};
const now = Date.now();
const day = t => new Date(t).toISOString().slice(0, 10);
const dates = [day(now), day(now + 864e5)];

// Cache des passages précédents : dans les données publiées (GitHub), sinon dans le fichier local.
let cache = data.apsFoot;
if (!cache && process.env.PREVIOUS_DATA_URL) {
  try { const r = await fetch(process.env.PREVIOUS_DATA_URL); if (r.ok) cache = (await r.json()).apsFoot; } catch { /* pas de données publiées */ }
}
cache = { day: '', n: 0, injAt: 0, inj: {}, ids: {}, squads: {}, ...(cache || {}) };
if (cache.day !== day(now)) { cache.day = day(now); cache.n = 0; }
const MAX_DAY = 95;
async function aps(path) {
  if (!KEY) throw new Error('API-Sports en pause');
  if (cache.n >= MAX_DAY) throw new Error('quota du jour atteint');
  cache.n++;
  const r = await fetch(`${API}${path}`, { headers: { 'x-apisports-key': KEY } });
  const body = await r.json();
  const err = body && body.errors && (Array.isArray(body.errors) ? body.errors.length : Object.keys(body.errors).length);
  if (err) throw new Error(JSON.stringify(body.errors).slice(0, 160));
  return body.response || [];
}
const doInj = !!KEY && now - cache.injAt > 2 * 3600e3;

const found = new Map(); // id du match -> { h, a }
// Identifiants API-Sports de nos clubs : relevés au passage dans les listes de blessés et de matchs.
const learn = (m, s, apsId) => { const k = s === 'h' ? m.home : m.away; if (apsId && !cache.ids[k]) cache.ids[k] = apsId; };
for (const d of doInj ? dates : []) {
  let resp;
  try { resp = await aps(`/injuries?date=${d}`); } catch (e) { console.log(`Blessés ${d} : ${e.message}`); continue; }
  const rows = resp.filter(x => LEAGUES[x.league && x.league.id]);
  // Regroupés par match API-Sports, puis rattachés à nos matchs (même championnat, même heure, une des deux équipes reconnue).
  const byFix = new Map();
  for (const x of rows) { const k = x.fixture.id; if (!byFix.has(k)) byFix.set(k, { t: x.fixture.timestamp * 1000, lg: LEAGUES[x.league.id], rows: [] }); byFix.get(k).rows.push(x); }
  for (const fx of byFix.values()) {
    const cand = (data.matches || []).filter(m => m.league === fx.lg && Math.abs(m.kickoff - fx.t) < 2 * 3600e3);
    for (const x of fx.rows) {
      let best = null;
      for (const m of cand) for (const s of ['h', 'a']) {
        const T = teams[s === 'h' ? m.home : m.away];
        const v = T ? Math.max(sim(T.name, x.team.name), sim(T.full, x.team.name), sim(T.short, x.team.name)) : 0;
        if (v >= 0.5 && (!best || v > best.v)) best = { m, s, v };
      }
      if (!best) continue;
      learn(best.m, best.s, x.team.id);
      const o = found.get(best.m.id) || { h: [], a: [] };
      const n = unesc(x.player.name);
      if (!o[best.s].some(p => p.n === n)) o[best.s].push({ n, r: fr(x.player.reason), q: /questionable|doubt/i.test(x.player.type) ? 1 : 0, ph: x.player.photo || '' });
      found.set(best.m.id, o);
    }
  }
  console.log(`Blessés ${d} : ${rows.length} joueurs dans nos championnats`);
}

if (doInj) { cache.injAt = now; cache.inj = Object.fromEntries(found); }
else if (now - cache.injAt < 12 * 3600e3) for (const [k, v] of Object.entries(cache.inj || {})) found.set(k, v); // pas de vieux absents

// ---------- Photos : effectifs API-Sports ----------
// Clubs qui jouent aujourd'hui ou demain sans identifiant connu : la liste des matchs du jour les donne (1 appel par jour).
const soon = (data.matches || []).filter(m => m.status !== 'ft' && m.kickoff > now - 3 * 3600e3 && m.kickoff < now + 2 * 864e5);
if (KEY && soon.some(m => !cache.ids[m.home] || !cache.ids[m.away])) for (const d of dates) {
  if (cache.fixDay && cache.fixDay[d] && now - cache.fixDay[d] < 6 * 3600e3) continue;
  try {
    for (const g of await aps(`/fixtures?date=${d}`)) {
      const lg = LEAGUES[g.league && g.league.id];
      if (!lg) continue;
      const t = Date.parse(g.fixture.date);
      const m = soon.find(x => x.league === lg && Math.abs(x.kickoff - t) < 2 * 3600e3 &&
        Math.max(sim(teams[x.home]?.name, g.teams.home.name), sim(teams[x.home]?.full, g.teams.home.name)) >= 0.5);
      if (m) { learn(m, 'h', g.teams.home.id); learn(m, 'a', g.teams.away.id); }
    }
    (cache.fixDay = cache.fixDay || {})[d] = now;
  } catch (e) { console.log(`Matchs ${d} : ${e.message}`); }
}
// Effectifs : clubs qui jouent bientôt d'abord, puis tous ceux dont on connaît l'identifiant ; 6 par passage, gardés 14 jours.
const scorers = data.scorers || {};
const order = [...new Set(soon.flatMap(m => [m.home, m.away]).concat(Object.keys(cache.ids)))];
let got = 0;
for (const k of KEY ? order : []) {
  if (got >= 6 || !cache.ids[k] || !scorers[k]) continue;
  const sq = cache.squads[k];
  if (sq && now - sq.at < 14 * 864e5) continue;
  try {
    const r = await aps(`/players/squads?team=${cache.ids[k]}`);
    cache.squads[k] = { at: now, p: ((r[0] && r[0].players) || []).map(p => [unesc(p.name), p.photo]) };
    got++;
  } catch (e) { console.log(`Effectif ${teams[k]?.name} : ${e.message}`); break; }
}
// Buteurs sans photo : même nom de famille et même initiale qu'un joueur de l'effectif.
const words = x => strip(x).split(' ').filter(Boolean);
function squadPhoto(k, name) {
  const sq = cache.squads[k];
  if (!sq) return null;
  const a = words(name);
  const hit = sq.p.find(([n]) => strip(n) === strip(name)) || sq.p.find(([n]) => {
    const b = words(n);
    return b.length && a.length && b[b.length - 1] === a[a.length - 1] && b[0][0] === a[0][0];
  });
  return hit ? hit[1] : null;
}
let ph = 0;
const addPhotos = obj => { let c = 0; for (const [k, x] of Object.entries(obj.scorers || {})) for (const p of x.list || []) if (!p.photo) { const u = squadPhoto(k, p.name); if (u) { p.photo = u; c++; } } return c; };

let n = 0;
for (const m of data.matches || []) { const o = found.get(m.id); if (o) { m.inj = o; n++; } }
ph = addPhotos(data);
data.apsFoot = cache;
fs.writeFileSync(f.json, JSON.stringify(data));
if (fs.existsSync(f.js)) {
  const js = fs.readFileSync(f.js, 'utf8'), head = `App.${f.key}=`, a = js.indexOf(head);
  if (a >= 0) {
    const obj = JSON.parse(js.slice(a + head.length, js.lastIndexOf(';')));
    for (const m of obj.matches || []) { const o = found.get(m.id); if (o) m.inj = o; }
    addPhotos(obj);
    fs.writeFileSync(f.js, js.slice(0, a + head.length) + JSON.stringify(obj) + js.slice(js.lastIndexOf(';')));
  }
}
console.log(`Blessés et suspendus ajoutés à ${n} matchs ; ${got} effectifs relevés, ${ph} photos de buteurs ajoutées ; ${cache.n}/${MAX_DAY} appels aujourd'hui`);
