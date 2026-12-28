#!/usr/bin/env node
// Hockey : NHL (ESPN, gratuit, sans clé). Matchs, blessés, feuilles de match (buts, passes), notes des équipes
// et pronostics, puis data/hockey.json et data/hockey.js, lus par le site.
// Lancé par GitHub Actions (.github/workflows/update.yml). En local :  node scripts/fetch-hockey.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ESPN, parseDay, ymd, addBoxes } from './hockey-espn.mjs';
import { addSpots } from './preds.mjs';
import * as BM from './basket-model.mjs';

const PREVIOUS_URL = process.env.PREVIOUS_HOCKEY_URL;
const OUT_DIR = new URL('../data/', import.meta.url);
const DAY = 864e5;
const T0 = Date.now(), BUDGET_MS = 5 * 60e3;
const AHEAD = 7 * DAY, SHOW_NEXT = 12 * DAY;
// Notes en buts au-dessus de la moyenne : mêmes calculs que le basket, réglés pour des scores bas.
const CFG = { HALF_LIFE: 70, LAMBDA: 8, SHRINK: 0.6, SD: 2, ITER: 25 };
const LEAGUES = [{ id: 'nhl', name: 'NHL', country: 'États-Unis et Canada', emblem: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png' }];

const log = (...a) => console.log(...a);
const errors = [], alerts = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30e3) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 120)}`);
  return JSON.parse(text);
}
async function loadPrevious() {
  try { if (PREVIOUS_URL) { const r = await fetch(PREVIOUS_URL + '?v=' + Date.now()); if (r.ok) return await r.json(); } } catch { /* première fois */ }
  try { return JSON.parse(await readFile(new URL('hockey.json', OUT_DIR), 'utf8')); } catch { return null; }
}
const seasonStart = now => { const d = new Date(now); const y = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return Date.UTC(y, 7, 1); };

async function days(list, teams) {
  let out = [], fails = 0;
  for (let i = 0; i < list.length; i += 8) {
    const res = await Promise.all(list.slice(i, i + 8).map(async d => {
      for (let k = 0; k < 3; k++) { try { return await getJson(`${ESPN}/scoreboard?dates=${d}`); } catch { await sleep(1000 * (k + 1)); } }
      fails++; return null;
    }));
    for (const b of res) out = out.concat(parseDay(b, teams));
  }
  if (fails) errors.push(`NHL : ${fails} jours non reçus`);
  return out;
}
const keep = m => m.stype === 2 || m.stype === 3; // saison régulière et playoffs
const fix = m => ({ ...m, id: 'k' + m.id, league: 'nhl', home: 'k' + m.home, away: 'k' + m.away });

async function fetchNhl(now, prev, teams) {
  const start = seasonStart(now);
  const old = ((prev && prev.matches) || []).filter(m => m.kickoff >= start);
  for (const m of old) for (const k of [m.home, m.away]) if (prev.teams[k] && !teams[k]) teams[k] = prev.teams[k];
  const byDay = {};
  for (const m of old) (byDay[ymd(m.kickoff)] || (byDay[ymd(m.kickoff)] = [])).push(m);
  const doneDays = new Set(Object.entries(byDay).filter(([, ms]) => ms.every(m => m.status === 'ft' || m.status === 'off')).map(([d]) => d));
  const list = [];
  for (let t = start + 60 * DAY; t < now + SHOW_NEXT; t += DAY) {
    const d = ymd(t);
    if (t < now - 3 * DAY && (doneDays.has(d) || (old.length && !byDay[d]))) continue;
    list.push(d);
  }
  const raw = {};
  const fresh = (await days(list, raw)).filter(keep).map(fix);
  for (const id in raw) teams['k' + id] = { ...raw[id], id: 'k' + id, league: 'nhl' };
  const byId = new Map(old.map(m => [m.id, m]));
  for (const m of fresh) {
    const b = byId.get(m.id);
    if (b && b.status === 'ft' && m.status === 'upcoming') continue;
    if (!m.bl && b && b.bl) m.bl = b.bl;
    byId.set(m.id, m);
  }
  log(`NHL : ${list.length} jours relus, ${byId.size} matchs cette saison`);
  return [...byId.values()];
}
async function prevSeasonOf(now, prev) {
  const start = seasonStart(now) - 365 * DAY;
  if (prev && prev.prevSeason && prev.prevSeason.from === start) return prev.prevSeason;
  const list = [];
  for (let t = start + 60 * DAY; t < seasonStart(now) - 30 * DAY; t += DAY) list.push(ymd(t));
  const ms = (await days(list, {})).filter(m => keep(m) && m.status === 'ft')
    .map(m => ({ home: 'k' + m.home, away: 'k' + m.away, fh: m.fh, fa: m.fa, kickoff: m.kickoff }));
  log(`NHL saison dernière : ${ms.length} matchs`);
  return { from: start, list: ms };
}
const INJ = { Out: 'Absent', 'Day-To-Day': 'Incertain', Questionable: 'Incertain', Doubtful: 'Peu probable', Probable: 'Probable', Suspension: 'Suspendu', 'Injured Reserve': 'Absent', 'Out For Season': 'Absent pour la saison' };
async function injuriesOf() {
  const b = await getJson(`${ESPN}/injuries`);
  const out = {};
  for (const t of b.injuries || []) out['k' + t.id] = (t.injuries || []).map(x => ({ n: x.athlete && x.athlete.displayName, s: INJ[x.status] || x.status, d: x.date ? Date.parse(x.date) : null, c: x.shortComment ? x.shortComment.slice(0, 220) : undefined })).filter(x => x.n);
  return out;
}

// Loi de Poisson : chance de victoire (prolongation comprise) à partir des buts attendus de chaque équipe.
const pois = (l, k) => { let f = Math.exp(-l); for (let i = 1; i <= k; i++) f *= l / i; return f; };
function winP(lh, la) {
  let w = 0, tie = 0;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) { const p = pois(lh, i) * pois(la, j); if (i > j) w += p; else if (i === j) tie += p; }
  return w + tie * (lh / (lh + la));
}
const r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000;

async function main() {
  const prev = await loadPrevious();
  const now = Date.now();
  const teams = {};
  let matches = [];
  try { matches = await fetchNhl(now, prev, teams); }
  catch (e) { errors.push(`NHL : ${e.message}`); matches = (prev && prev.matches) || []; Object.assign(teams, (prev && prev.teams) || {}); }
  if (!matches.length) { console.error('Aucun match de hockey :', errors.join(' | ')); process.exit(1); }
  let prevSeason = (prev && prev.prevSeason) || null;
  try { prevSeason = await prevSeasonOf(now, prev); } catch (e) { errors.push(`NHL saison dernière : ${e.message}`); }
  let boxes = { box: (prev && prev.box) || {}, pn: (prev && prev.pn) || {} };
  { const t0 = Date.now();
    try { boxes = await addBoxes(matches, prev, getJson, { log, overBudget: () => Date.now() - t0 > 120e3, perRun: +(process.env.BOX_PER_RUN || 200) }); }
    catch (e) { errors.push(`Feuilles de match NHL : ${e.message}`); } }
  let injuries = (prev && prev.injuries) || {};
  try { injuries = await injuriesOf(); } catch (e) { errors.push(`Blessés NHL : ${e.message}`); }
  matches.sort((a, b) => a.kickoff - b.kickoff);

  // Pronostics : à venir avec les notes actuelles ; déjà joués avec les seuls matchs d'avant.
  const prior = BM.priorFrom(prevSeason && prevSeason.list, CFG);
  const oldPreds = (prev && prev.preds) || {}, preds = {};
  const cache = new Map();
  const fitAt = t => {
    const day = Math.floor(t / DAY);
    // Saison dernière comprise (elle pèse de moins en moins : demi-vie de 70 jours), pour bien démarrer la saison.
    const old = ((prevSeason && prevSeason.list) || []);
    if (!cache.has(day)) cache.set(day, BM.fit(old.concat(matches.filter(x => x.status === 'ft' && x.fh != null && x.kickoff < day * DAY)), day * DAY, null, CFG));
    return cache.get(day);
  };
  const played = (id, t) => matches.filter(x => (x.home === id || x.away === id) && x.status === 'ft' && x.kickoff < t).length;
  let fresh = 0, back = 0;
  for (const m of matches) {
    if (m.status === 'off') continue;
    const upcoming = m.status === 'upcoming' && m.kickoff > now;
    if (upcoming && m.kickoff - now > SHOW_NEXT) continue;
    const known = id => played(id, m.kickoff) >= 3 || (prior && prior[id]);
    if (!known(m.home) || !known(m.away)) continue;
    const p = BM.predict(fitAt(m.kickoff), m, CFG);
    const lh = Math.max(1.2, p.ph), la = Math.max(1.2, p.pa), p1 = winP(lh, la);
    m.pr = { p: r3(p1), h: r2(lh), a: r2(la) };
    const snap = { at: now, p: { 1: r3(p1), 2: r3(1 - p1) }, mu: [r2(lh), r2(la)] };
    if (upcoming) { if (m.kickoff - now <= AHEAD) { preds[m.id] = snap; fresh++; } }
    else if (oldPreds[m.id] && !oldPreds[m.id].bf) preds[m.id] = oldPreds[m.id];
    else if (m.status === 'ft') { const o = oldPreds[m.id]; preds[m.id] = { ...snap, at: m.kickoff, bf: 1, ...(o && o.sp ? { sp: o.sp, spBf: 1 } : {}) }; back++; }
  }
  log(`Pronostics : ${fresh} à venir, ${back} matchs passés recalculés`);
  const f = fitAt(now), model = { lg: { nhl: { mu: r2(f.mu), hfa: r2(f.hfa), n: f.n } } };
  for (const id in f.T) if (teams[id]) { teams[id].o = r2(f.T[id].o); teams[id].d = r2(f.T[id].d); }
  const h2h = {};
  for (const m of (prevSeason && prevSeason.list) || []) {
    const k = m.home < m.away ? m.home + '|' + m.away : m.away + '|' + m.home;
    (h2h[k] || (h2h[k] = [])).push([m.kickoff, m.home, m.away, m.fh, m.fa]);
  }
  const data = {
    demo: false, sport: 'hockey', updated: now, alerts: alerts.concat(((prev && prev.alerts) || []).filter(a => now - a.at < DAY)), errors,
    leagues: LEAGUES, teams, matches, preds, injuries, h2h, prevSeason, model, ...boxes,
  };
  try { await addSpots(data, prev, now, log, 'hockey'); } catch (e) { errors.push(`Paris à repérer : ${e.message}`); }
  await mkdir(OUT_DIR, { recursive: true });
  const { prevSeason: _p, ...site } = data;
  await writeFile(new URL('hockey.json', OUT_DIR), JSON.stringify(data));
  await writeFile(new URL('hockey.js', OUT_DIR), `window.App=window.App||{};App.hockeyData=${JSON.stringify(site)};\n`);
  log(`Écrit data/hockey.json : ${matches.length} matchs, ${Object.keys(teams).length} équipes, site ${(JSON.stringify(site).length / 1024).toFixed(0)} Ko (${((Date.now() - T0) / 1000).toFixed(0)} s).`);
  if (errors.length) log('Avertissements :', errors.join(' | '));
}
main().catch(e => { console.error(e); process.exit(1); });
