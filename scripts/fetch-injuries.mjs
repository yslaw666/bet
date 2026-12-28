// Blessés et suspendus du foot (API-Sports, plan gratuit : aujourd'hui et demain seulement, 1 appel par jour).
// Ajoutés aux matchs concernés (m.inj = { h: [...], a: [...] }) dans data/football.json et data/football.js.
import fs from 'node:fs';

const KEY = process.env.API_SPORTS_KEY;
if (!KEY) { console.log('API_SPORTS_KEY absente : pas de blessés.'); process.exit(0); }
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

const found = new Map(); // id du match -> { h, a }
for (const d of dates) {
  let body;
  try {
    const r = await fetch(`${API}/injuries?date=${d}`, { headers: { 'x-apisports-key': KEY } });
    body = await r.json();
  } catch (e) { console.log(`Blessés ${d} : ${e.message}`); continue; }
  const err = body && body.errors && (Array.isArray(body.errors) ? body.errors.length : Object.keys(body.errors).length);
  if (err) { console.log(`Blessés ${d} : ${JSON.stringify(body.errors).slice(0, 160)}`); continue; }
  const rows = (body.response || []).filter(x => LEAGUES[x.league && x.league.id]);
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
      const o = found.get(best.m.id) || { h: [], a: [] };
      const n = unesc(x.player.name);
      if (!o[best.s].some(p => p.n === n)) o[best.s].push({ n, r: fr(x.player.reason), q: /questionable|doubt/i.test(x.player.type) ? 1 : 0, ph: x.player.photo || '' });
      found.set(best.m.id, o);
    }
  }
  console.log(`Blessés ${d} : ${rows.length} joueurs dans nos championnats`);
}

let n = 0;
for (const m of data.matches || []) { const o = found.get(m.id); if (o) { m.inj = o; n++; } }
fs.writeFileSync(f.json, JSON.stringify(data));
if (fs.existsSync(f.js)) {
  const js = fs.readFileSync(f.js, 'utf8'), head = `App.${f.key}=`, a = js.indexOf(head);
  if (a >= 0) {
    const obj = JSON.parse(js.slice(a + head.length, js.lastIndexOf(';')));
    for (const m of obj.matches || []) { const o = found.get(m.id); if (o) m.inj = o; }
    fs.writeFileSync(f.js, js.slice(0, a + head.length) + JSON.stringify(obj) + js.slice(js.lastIndexOf(';')));
  }
}
console.log(`Blessés et suspendus ajoutés à ${n} matchs`);
