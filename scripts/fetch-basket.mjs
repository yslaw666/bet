#!/usr/bin/env node
// Basket : NBA (ESPN, gratuit, sans clé), Betclic Élite et Euroligue (TheSportsDB, clé de test « 123 »).
// Récupère les matchs et les blessés NBA, calcule les notes des équipes et les pronostics, puis écrit
// data/basket.json et data/basket.js, lus par le site.
//
// Lancé par GitHub Actions (.github/workflows/update.yml). En local :  node scripts/fetch-basket.mjs
// Variables : PREVIOUS_BASKET_URL (basket.json déjà publié : matchs déjà relevés, saison dernière, pronostics).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ESPN, parseDay, ymd, addBoxes } from './basket-espn.mjs';
import { addSpots } from './preds.mjs';
import * as BM from './basket-model.mjs';

const PREVIOUS_URL = process.env.PREVIOUS_BASKET_URL;
const OUT_DIR = new URL('../data/', import.meta.url);
const DAY = 864e5;
const T0 = Date.now(), BUDGET_MS = 7 * 60e3;
const overBudget = () => Date.now() - T0 > BUDGET_MS;
const FULL_EVERY_MS = 24 * 3600e3;   // TheSportsDB : toutes les journées une fois par jour (sinon seulement celles autour d'aujourd'hui)
const AHEAD = 7 * DAY;
const SHOW_PAST = 7 * DAY, SHOW_NEXT = 12 * DAY;

const LEAGUES = [
  { id: 'nba', name: 'NBA', country: 'États-Unis', espn: true, emblem: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png' },
  { id: 'lnb', name: 'Betclic Élite', country: 'France', tsdb: 4423, rounds: 30, emblem: 'https://r2.thesportsdb.com/images/media/league/badge/60detm1757608684.png/small' },
  { id: 'euro', name: 'Euroligue', country: 'Europe', tsdb: 4546, rounds: 38, emblem: 'https://r2.thesportsdb.com/images/media/league/badge/7xjtuy1554397263.png/small' },
];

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
  try {
    if (PREVIOUS_URL) { const r = await fetch(PREVIOUS_URL + '?v=' + Date.now()); if (r.ok) return await r.json(); }
  } catch { /* première publication */ }
  try { return JSON.parse(await readFile(new URL('basket.json', OUT_DIR), 'utf8')); } catch { return null; }
}

// Saison : d'août à juin. Début de la saison en cours (1er août).
const seasonStart = now => { const d = new Date(now); const y = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return Date.UTC(y, 7, 1); };
const seasonLabel = now => { const y = new Date(seasonStart(now)).getUTCFullYear(); return `${y}-${y + 1}`; };

// ---------- NBA (ESPN, jour par jour) ----------
async function nbaDays(days, teams) {
  let out = [], fails = 0;
  for (let i = 0; i < days.length; i += 8) {
    const res = await Promise.all(days.slice(i, i + 8).map(async d => {
      for (let k = 0; k < 3; k++) {
        try { return await getJson(`${ESPN}/scoreboard?dates=${d}`); } catch { await sleep(1000 * (k + 1)); }
      }
      fails++;
      return null;
    }));
    for (const b of res) out = out.concat(parseDay(b, teams));
  }
  if (fails) errors.push(`NBA : ${fails} jours non reçus`);
  return out;
}
const nbaKeep = m => m.stype === 2 || m.stype === 3 || m.stype === 5; // saison régulière, playoffs, play-in
function nbaFix(m) { return { ...m, id: 'n' + m.id, league: 'nba', home: 'n' + m.home, away: 'n' + m.away }; }

async function fetchNba(now, prev, teams) {
  const start = seasonStart(now);
  const old = ((prev && prev.matches) || []).filter(m => m.league === 'nba' && m.kickoff >= start);
  for (const m of old) for (const k of [m.home, m.away]) if (prev.teams[k] && !teams[k]) teams[k] = prev.teams[k];
  // Jours déjà terminés et relevés : gardés. On relit les 3 derniers jours, les jours avec un match pas terminé, et les 12 prochains.
  const doneDays = new Set();
  const byDay = {};
  for (const m of old) (byDay[ymd(m.kickoff)] || (byDay[ymd(m.kickoff)] = [])).push(m);
  for (const [d, ms] of Object.entries(byDay)) if (ms.every(m => m.status === 'ft' || m.status === 'off')) doneDays.add(d);
  const days = [];
  for (let t = start + 60 * DAY; t < now + SHOW_NEXT; t += DAY) {
    const d = ymd(t);
    if (t < now - 3 * DAY && (doneDays.has(d) || (old.length && !byDay[d]))) continue;
    days.push(d);
  }
  const raw = {};
  const fresh = (await nbaDays(days, raw)).filter(nbaKeep).map(nbaFix);
  for (const id in raw) teams['n' + id] = { ...raw[id], id: 'n' + id, league: 'nba' };
  const byId = new Map(old.map(m => [m.id, m]));
  for (const m of fresh) {
    const b = byId.get(m.id);
    if (b && b.status === 'ft' && m.status === 'upcoming') { alerts.push({ at: now, msg: `NBA : ${m.id} revenu « à venir » chez ESPN, résultat gardé` }); continue; }
    // Lignes du bookmaker : on garde les dernières relevées avant le match.
    if (!m.bl && b && b.bl) m.bl = b.bl;
    byId.set(m.id, m);
  }
  log(`NBA : ${days.length} jours relus, ${byId.size} matchs cette saison`);
  return [...byId.values()];
}

async function nbaPrevSeason(now, prev) {
  const start = seasonStart(now) - 365 * DAY;
  if (prev && prev.prevSeason && prev.prevSeason.nba && prev.prevSeason.nba.from === start) return prev.prevSeason.nba;
  const days = [];
  for (let t = start + 60 * DAY; t < seasonStart(now) - 30 * DAY; t += DAY) days.push(ymd(t));
  const list = (await nbaDays(days, {})).filter(m => nbaKeep(m) && m.status === 'ft')
    .map(m => ({ home: 'n' + m.home, away: 'n' + m.away, fh: m.fh, fa: m.fa, kickoff: m.kickoff }));
  log(`NBA saison dernière : ${list.length} matchs`);
  return { from: start, list };
}

const INJ = { Out: 'Absent', 'Day-To-Day': 'Incertain', Questionable: 'Incertain', Doubtful: 'Peu probable', Probable: 'Probable', Suspension: 'Suspendu', 'Out For Season': 'Absent pour la saison' };
async function nbaInjuries() {
  const b = await getJson(`${ESPN}/injuries`);
  const out = {};
  for (const t of b.injuries || []) {
    out['n' + t.id] = (t.injuries || []).map(x => ({
      n: x.athlete && x.athlete.displayName, s: INJ[x.status] || x.status, d: x.date ? Date.parse(x.date) : null,
      c: x.shortComment ? x.shortComment.slice(0, 220) : undefined,
    })).filter(x => x.n);
  }
  return out;
}

// ---------- Betclic Élite et Euroligue (TheSportsDB, journée par journée) ----------
const TSDB = 'https://www.thesportsdb.com/api/v1/json/123/';
async function tsdbGet(path) {
  for (let i = 0; ; i++) {
    try { return await getJson(TSDB + path); } catch (e) {
      if (!/^429/.test(e.message) || i >= 2) throw e;
      log('  pause 65 s (quota TheSportsDB)');
      await sleep(65000);
    }
  }
}
const shortName = n => n.replace(/\b(Basket(ball|bol)?|Baloncesto|BC|BK|KK|Pallacanestro|Sarthe|Basket-Ball|Dordogne|Club|Metropolitans 92)\b/g, '').replace(/\s+/g, ' ').trim();
function tsdbMatch(L, e, teams) {
  const tid = (id, name, badge) => {
    const k = 'b' + id;
    if (!teams[k]) teams[k] = { id: k, name, nick: shortName(name) || name, short: (shortName(name) || name).slice(0, 3).toUpperCase(), crest: badge ? badge + '/small' : null, league: L.id };
    return k;
  };
  const home = tid(e.idHomeTeam, e.strHomeTeam, e.strHomeTeamBadge), away = tid(e.idAwayTeam, e.strAwayTeam, e.strAwayTeamBadge);
  const kickoff = Date.parse((e.strTimestamp || `${e.dateEvent}T${e.strTime || '00:00:00'}`) + 'Z');
  const has = e.intHomeScore != null && e.intHomeScore !== '';
  const done = has && /FT|AOT|AET|Finished|Match Finished/i.test(e.strStatus || 'FT');
  const off = /postpon|cancel/i.test(e.strStatus || '') || e.strPostponed === 'yes';
  const m = { id: 'b' + e.idEvent, league: L.id, round: Number(e.intRound) || null, home, away, kickoff, status: off ? 'off' : done ? 'ft' : has ? 'live' : 'upcoming' };
  if (m.status === 'ft' || m.status === 'live') { m.fh = Number(e.intHomeScore); m.fa = Number(e.intAwayScore); }
  return m;
}
async function fetchTsdb(L, now, prev, teams, state) {
  const season = seasonLabel(now);
  const old = ((prev && prev.matches) || []).filter(m => m.league === L.id && m.kickoff >= seasonStart(now));
  for (const m of old) for (const k of [m.home, m.away]) if (prev.teams[k] && !teams[k]) teams[k] = prev.teams[k];
  const last = prev && prev.full && prev.full[L.id];
  const full = !old.length || !last || now - last > FULL_EVERY_MS;
  let rounds;
  if (full) rounds = Array.from({ length: L.rounds }, (_, i) => i + 1);
  else rounds = [...new Set(old.filter(m => Math.abs(m.kickoff - now) < 5 * DAY || (m.status !== 'ft' && m.kickoff < now)).map(m => m.round).filter(Boolean))];
  const byId = new Map(old.map(m => [m.id, m]));
  let done = 0;
  for (const r of rounds) {
    if (overBudget()) break;
    const b = await tsdbGet(`eventsround.php?id=${L.tsdb}&r=${r}&s=${season}`);
    for (const e of (b && b.events) || []) {
      const m = tsdbMatch(L, e, teams);
      const o = byId.get(m.id);
      if (o && o.status === 'ft' && m.status !== 'ft') { alerts.push({ at: now, msg: `${L.name} : un match terminé est revenu « à venir » chez TheSportsDB, résultat gardé` }); continue; }
      byId.set(m.id, m);
    }
    done++;
    await sleep(2100); // TheSportsDB gratuit : 30 appels par minute, au-delà pause d'une minute
  }
  if (full && done === rounds.length) state.full[L.id] = now;
  log(`${L.name} : ${done} journées relues${full ? ' (toutes)' : ''}, ${byId.size} matchs`);
  return [...byId.values()];
}
async function tsdbPrevSeason(L, now, prev) {
  const y = new Date(seasonStart(now)).getUTCFullYear() - 1;
  const key = `${y}-${y + 1}`;
  const c = prev && prev.prevSeason && prev.prevSeason[L.id];
  if (c && c.season === key && c.list.length && !c.next) return c;
  // Reprise : on garde les journées déjà lues et on continue au passage suivant (sans tout relire à chaque fois).
  const resume = c && c.season === key && c.next;
  const list = resume ? c.list.slice() : [];
  const r0 = resume ? c.next : 1;
  for (let r = r0; r <= L.rounds; r++) {
    if (r - r0 >= 12 || overBudget() || Date.now() - T0 > BUDGET_MS - 60e3) { log(`${L.name} saison dernière : ${list.length} matchs, reprise à la journée ${r}`); return { season: key, list, next: r }; }
    const b = await tsdbGet(`eventsround.php?id=${L.tsdb}&r=${r}&s=${key}`);
    for (const e of (b && b.events) || []) {
      if (e.intHomeScore == null || e.intHomeScore === '') continue;
      list.push({ home: 'b' + e.idHomeTeam, away: 'b' + e.idAwayTeam, fh: Number(e.intHomeScore), fa: Number(e.intAwayScore), kickoff: Date.parse((e.strTimestamp || e.dateEvent) + (e.strTimestamp ? 'Z' : 'T20:00:00Z')) });
    }
    await sleep(2100); // TheSportsDB gratuit : 30 appels par minute, au-delà pause d'une minute
  }
  log(`${L.name} saison dernière : ${list.length} matchs`);
  return { season: key, list };
}

// ---------- Pronostics ----------
const r1 = x => Math.round(x * 10) / 10, r3 = x => Math.round(x * 1000) / 1000;
function restInfo(list, m) {
  const before = id => list.filter(x => (x.home === id || x.away === id) && x.kickoff < m.kickoff - 3 * 3600e3 && x.status !== 'off')
    .reduce((t, x) => Math.max(t, x.kickoff), 0);
  const f = id => { const t = before(id); return t ? Math.round((m.kickoff - t) / DAY * 10) / 10 : null; };
  return [f(m.home), f(m.away)];
}


// ---------- Cotes Euroligue / Betclic Élite : The Odds API ----------
// Une fois toutes les 12 h par championnat qui a un match dans les 2 jours (3 crédits par relevé).
// Même format que les lignes NBA d'ESPN (m.bl) : le site s'en sert tel quel.
const ODDS_KEY = process.env.ODDS_API_KEY;
// Bookmakers français d'abord (Winamax, Betclic…) ; européens seulement s'ils n'ont rien.
const ODDS_REGIONS = (process.env.BASKET_ODDS_REGIONS || 'fr,eu').split(',');
const ODDS_EVERY_MS = 12 * 3600e3, ODDS_RESERVE = 60;
const ODDS_RX = { euro: /euroleague/i, lnb: /france|lnb|pro a|betclic/i };
const BOOK_PREF = ['winamax_fr', 'betclic_fr', 'unibet_fr', 'betclic', 'unibet_eu', 'pinnacle'];
const ALIAS = [[/\b(ldlc )?asvel\b/, 'lyon villeurbanne'], [/\bred star\b/, 'crvena zvezda'], [/\bmunich\b/, 'munchen'], [/\b(ea7 )?(emporio )?armani( milan)?\b|\bmilan\b/, 'olimpia milano'],
  [/\bjda\b/, 'dijon'], [/\bjl bourg\b/, 'bourg en bresse'], [/\bpau( lacq orthez)?\b/, 'elan bearnais'], [/\bbcm\b/, 'gravelines dunkerque']];
const normName = x => { let s = String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); for (const [r, v] of ALIAS) s = s.replace(r, v); return s; };
const STOPW = new Set(['basket', 'basketball', 'baloncesto', 'bc', 'bk', 'kk', 'club', 'fc', 'pallacanestro', 'as', 'cb', 'the']);
const toks = x => { const a = normName(x).split(' ').filter(Boolean); const k = a.filter(w => !STOPW.has(w)); return new Set(k.length ? k : a); };
function similar(a, b) {
  const A = toks(a), B = toks(b);
  let n = 0;
  for (const w of A) if (B.has(w)) n++; else for (const v of B) if (w.length >= 4 && v.length >= 4 && (w.startsWith(v) || v.startsWith(w))) { n += 0.7; break; }
  return n / Math.min(A.size, B.size);
}
const mode = xs => { const c = new Map(); for (const x of xs) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]; };
function linesOf(ev) {
  const sL = [], tL = [];
  for (const bk of ev.bookmakers || []) for (const mk of bk.markets || []) {
    if (mk.key === 'spreads') { const h = mk.outcomes.find(x => x.name === ev.home_team); if (h) sL.push(h.point); }
    if (mk.key === 'totals') { const o = mk.outcomes.find(x => x.name === 'Over'); if (o) tL.push(o.point); }
  }
  const s = mode(sL), t = mode(tL);
  let best = null;
  for (const bk of ev.bookmakers || []) {
    const o = { bk: bk.title, t: null, to: [null, null], s: null, so: [null, null], ml: [null, null] };
    for (const mk of bk.markets || []) for (const x of mk.outcomes) {
      if (mk.key === 'h2h') { if (x.name === ev.home_team) o.ml[0] = x.price; else if (x.name === ev.away_team) o.ml[1] = x.price; }
      if (mk.key === 'spreads' && s != null) { if (x.name === ev.home_team && x.point === s) o.so[0] = x.price; if (x.name === ev.away_team && x.point === -s) o.so[1] = x.price; }
      if (mk.key === 'totals' && t != null && x.point === t) { if (x.name === 'Over') o.to[0] = x.price; if (x.name === 'Under') o.to[1] = x.price; }
    }
    if (o.to[0] && o.to[1]) o.t = t;
    if (o.so[0] && o.so[1]) o.s = s;
    const score = (o.t != null) + (o.s != null) + (o.ml[0] ? 0.5 : 0) + (BOOK_PREF.includes(bk.key) ? (BOOK_PREF.length - BOOK_PREF.indexOf(bk.key)) / 100 : 0);
    if (o.t != null || o.s != null) if (!best || score > best.score) best = { score, o };
  }
  return best && best.o;
}
async function addOdds(matches, teams, prev, now) {
  const st = { fetched: { ...((prev && prev.oddsFetched) || {}) }, remaining: prev ? prev.oddsRemaining ?? null : null, keys: (prev && prev.oddsKeys) || null, keysAt: (prev && prev.oddsKeysAt) || 0 };
  // Lignes déjà relevées : gardées d'un passage à l'autre (les matchs TheSportsDB sont recréés à chaque fois).
  const kept = (prev && prev.oddsBl) || {};
  const bl = {};
  for (const m of matches) if (m.league !== 'nba' && m.status === 'upcoming' && kept[m.id]) { m.bl = kept[m.id]; bl[m.id] = kept[m.id]; }
  if (!ODDS_KEY) { log('ODDS_API_KEY absente : pas de cotes Euroligue.'); return { ...st, bl }; }
  // Crédits restants les plus récents : ceux du football (relevés juste avant dans la même mise à jour).
  try { const f = JSON.parse(await readFile(new URL('football.json', OUT_DIR), 'utf8')); if (Number.isFinite(f.oddsRemaining) && f.updated > (prev ? prev.updated || 0 : 0)) st.remaining = f.oddsRemaining; } catch { /* pas de foot local */ }
  const q = `apiKey=${encodeURIComponent(ODDS_KEY)}`;
  try {
    // Liste complète (all=true, gratuite) : sinon un championnat sans cote ouverte ce jour-là n'y figure pas.
    const missing = LEAGUES.some(L => ODDS_RX[L.id] && !(st.keys && st.keys[L.id]));
    if (!st.keys || now - st.keysAt > (missing ? 6 * 3600e3 : 864e5)) {
      const list = (await getJson(`https://api.the-odds-api.com/v4/sports/?${q}&all=true`)) || [];
      const bb = list.filter(x => /basketball/i.test(x.group || '') || /^basketball_/.test(x.key || ''));
      st.keys = {};
      for (const L of LEAGUES) if (ODDS_RX[L.id]) { const x = bb.find(y => ODDS_RX[L.id].test(`${y.title} ${y.description} ${y.key}`)); if (x) st.keys[L.id] = x.key; }
      st.keysAt = now;
      log(`Cotes basket : ${Object.entries(st.keys).map(([k, v]) => k + ' → ' + v).join(', ') || 'ni Euroligue ni Betclic Élite'} (${bb.length} compétitions de basket chez The Odds API)`);
    }
  } catch (e) { errors.push(`Cotes basket (liste) : ${e.message}`); }
  const KNOWN = { euro: 'basketball_euroleague' }; // clé habituelle si la liste ne la donne pas
  for (const L of LEAGUES) {
    const key = (st.keys && st.keys[L.id]) || KNOWN[L.id];
    if (!key) continue;
    const up = matches.filter(m => m.league === L.id && m.status === 'upcoming' && m.kickoff > now);
    const soon = up.some(m => m.kickoff < now + 2 * DAY);
    if (!soon || (st.fetched[L.id] && now - st.fetched[L.id] < ODDS_EVERY_MS)) continue;
    if (st.remaining != null && st.remaining < ODDS_RESERVE) { log(`${L.name} : cotes non relevées (crédits gardés pour le football)`); continue; }
    for (const region of ODDS_REGIONS) try {
      const r = await fetch(`https://api.the-odds-api.com/v4/sports/${key}/odds/?${q}&regions=${encodeURIComponent(region)}&markets=h2h,spreads,totals&oddsFormat=decimal&dateFormat=iso`);
      if (!r.ok) throw new Error(`${r.status}`);
      const left = Number(r.headers.get('x-requests-remaining'));
      if (Number.isFinite(left)) st.remaining = left;
      const events = await r.json();
      let n = 0;
      for (const ev of events || []) {
        const t = Date.parse(ev.commence_time);
        let best = null;
        for (const m of up) {
          if (Math.abs(m.kickoff - t) > 4 * 3600e3) continue;
          const h = similar(teams[m.home].name, ev.home_team), w = similar(teams[m.away].name, ev.away_team);
          if (h < 0.4 || w < 0.4) continue;
          const sc = h + w;
          if (!best || sc > best.sc) best = { m, sc };
        }
        if (!best || best.sc < 0.9) { log(`  cotes non rattachées : ${ev.home_team} – ${ev.away_team}`); continue; }
        const o = linesOf(ev);
        if (o) { best.m.bl = o; bl[best.m.id] = o; n++; }
      }
      st.fetched[L.id] = now;
      log(`${L.name} : cotes (${region}) de ${n}/${(events || []).length} matchs (crédits restants : ${st.remaining})`);
      if (n) break;
    } catch (e) { errors.push(`${L.name} (cotes ${region}) : ${e.message}`); break; }
  }
  return { ...st, bl };
}


// ---------- Cotes Betclic Élite / Euroligue : API-Sports (quand The Odds API n'en a pas) ----------
// Plan gratuit : 100 appels par jour, seulement hier / aujourd'hui / demain. Liste des matchs par jour (1 appel),
// puis les cotes match par match : chaque match au plus toutes les 6 h, 12 appels au plus par passage, 85 par jour.
const APS_KEY = process.env.API_SPORTS_KEY;
const APS = 'https://v1.basketball.api-sports.io';
const APS_LEAGUE = { 2: 'lnb', 120: 'euro' };
const APS_EVERY_MS = 6 * 3600e3, APS_PER_RUN = 12, APS_PER_DAY = 85;
async function apsGet(path, budget) {
  budget.n++;
  const r = await fetch(APS + path, { headers: { 'x-apisports-key': APS_KEY } });
  if (!r.ok) throw new Error(`${r.status}`);
  const body = await r.json();
  const e = body && body.errors && (Array.isArray(body.errors) ? body.errors.length : Object.keys(body.errors).length);
  if (e) throw new Error(JSON.stringify(body.errors).slice(0, 160));
  return (body && body.response) || [];
}
// Ligne « équilibrée » d'un marché API-Sports (« Home -3.5 », « Over 160.5 ») : celle dont les deux cotes sont les plus proches.
function apsMain(values, a, b, same) {
  const by = {};
  for (const v of values || []) {
    const m = /^(\S+)\s+([+-]?[\d.]+)$/.exec(String(v.value).trim());
    if (!m) continue;
    const side = m[1].toLowerCase(), pt = +m[2], odd = +v.odd;
    if (!(odd > 1)) continue;
    const k = same || side === a ? pt : -pt;
    (by[k] = by[k] || {})[side] = { pt, odd };
  }
  let best = null;
  for (const x of Object.values(by)) if (x[a] && x[b]) { const d = Math.abs(x[a].odd - x[b].odd); if (!best || d < best.d) best = { d, ...x }; }
  return best;
}
// Cotes API-Sports → même format que The Odds API, pour réutiliser linesOf.
function apsEvent(g, odds) {
  const home = g.teams.home.name, away = g.teams.away.name, bookmakers = [];
  for (const bk of odds.bookmakers || []) {
    const bet = n => (bk.bets || []).find(t => t.name === n);
    const markets = [];
    const ha = bet('Home/Away');
    if (ha) markets.push({ key: 'h2h', outcomes: ha.values.map(v => ({ name: v.value === 'Home' ? home : away, price: +v.odd })) });
    const ah = bet('Asian Handicap') && apsMain(bet('Asian Handicap').values, 'home', 'away', true);
    if (ah) markets.push({ key: 'spreads', outcomes: [{ name: home, point: ah.home.pt, price: ah.home.odd }, { name: away, point: -ah.home.pt, price: ah.away.odd }] });
    const ou = bet('Over/Under') && apsMain(bet('Over/Under').values, 'over', 'under', true);
    if (ou) markets.push({ key: 'totals', outcomes: [{ name: 'Over', point: ou.over.pt, price: ou.over.odd }, { name: 'Under', point: ou.under.pt, price: ou.under.odd }] });
    const key = /betclic/i.test(bk.name) ? 'betclic' : /unibet/i.test(bk.name) ? 'unibet_eu' : /pinnacle/i.test(bk.name) ? 'pinnacle' : 'aps_' + normName(bk.name).replace(/ /g, '');
    if (markets.length) bookmakers.push({ key, title: bk.name, markets });
  }
  return { home_team: home, away_team: away, bookmakers };
}
async function addApsOdds(matches, teams, prev, now, bl) {
  const state = { ...((prev && prev.apsState) || {}) };
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.day !== day) { state.day = day; state.n = 0; }
  const seen = { ...(state.seen || {}) };
  for (const k of Object.keys(seen)) if (now - seen[k] > 3 * DAY) delete seen[k];
  state.seen = seen;
  if (!APS_KEY) { log('API_SPORTS_KEY absente : pas de cotes API-Sports pour la Betclic Élite et l\u2019Euroligue.'); return state; }
  // Matchs des 30 prochaines heures sans cotes, ou dont les cotes API-Sports ont plus de 6 h.
  const soon = matches.filter(m => APS_LEAGUE_IDS.has(m.league) && m.status === 'upcoming' && m.kickoff > now && m.kickoff < now + 30 * 3600e3
    && (!m.bl || m.bl.src === 'aps' || (m.bl.src !== 'mix' && m.bl.s == null) || m.bl.t == null));
  if (!soon.length) { log('API-Sports basket : rien à relever'); return state; }
  const budget = { n: 0 }, games = [];
  for (const d of [...new Set(soon.map(m => new Date(m.kickoff).toISOString().slice(0, 10)))]) {
    if (state.n + budget.n >= APS_PER_DAY) break;
    try { for (const g of await apsGet(`/games?date=${d}`, budget)) if (APS_LEAGUE[g.league && g.league.id]) games.push(g); }
    catch (e) { errors.push(`API-Sports basket (matchs ${d}) : ${e.message}`); }
  }
  let linked = 0;
  for (const g of games.sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    if (budget.n >= APS_PER_RUN || state.n + budget.n >= APS_PER_DAY) break;
    if (seen[g.id] && now - seen[g.id] < APS_EVERY_MS) continue;
    const t = Date.parse(g.date);
    if (!(t > now && t < now + 31 * 3600e3)) continue;
    let best = null;
    for (const m of soon) {
      if (m.league !== APS_LEAGUE[g.league.id] || Math.abs(m.kickoff - t) > 4 * 3600e3) continue;
      const h = similar(teams[m.home].name, g.teams.home.name), w = similar(teams[m.away].name, g.teams.away.name);
      if (h < 0.4 || w < 0.4) continue;
      if (!best || h + w > best.sc) best = { m, sc: h + w };
    }
    if (!best || best.sc < 0.9) { log(`  API-Sports non rattaché : ${g.teams.home.name} – ${g.teams.away.name}`); continue; }
    try {
      const res = await apsGet(`/odds?game=${g.id}`, budget);
      seen[g.id] = now;
      if (!res[0]) continue;
      const o = linesOf(apsEvent(g, res[0]));
      if (o) {
        // Cotes déjà relevées ailleurs (bookmaker français) : on garde les leurs, API-Sports complète ce qui manque.
        const old = best.m.bl && best.m.bl.src !== 'aps' ? best.m.bl : null;
        const x = old ? { ...old, src: 'mix' } : { ...o, src: 'aps' };
        if (old && old.s == null && o.s != null) { x.s = o.s; x.so = o.so; x.sbk = o.bk; }
        if (old && old.t == null && o.t != null) { x.t = o.t; x.to = o.to; x.tbk = o.bk; }
        best.m.bl = x; bl[best.m.id] = x; linked++;
      }
    } catch (e) { errors.push(`API-Sports basket (cotes ${g.id}) : ${e.message}`); break; }
  }
  state.n += budget.n;
  log(`API-Sports basket : cotes de ${linked} matchs (${budget.n} appels, ${state.n}/${APS_PER_DAY} aujourd'hui)`);
  return state;
}
const APS_LEAGUE_IDS = new Set(Object.values(APS_LEAGUE));

// ---------- Points des joueurs NBA : The Odds API ----------
// Paliers alternatifs (10+, 15+, 20+… = nos lignes 9,5, 14,5, 19,5) chez un bookmaker américain,
// seulement pour les 3 matchs dont le meilleur pari est un pari joueur (1 crédit par match), une fois par jour.
const PP_MAX = Number(process.env.PP_ODDS_MAX ?? 3), PP_EVERY_MS = 20 * 3600e3;
async function addPlayerOdds(matches, teams, prev, now, st) {
  const kept = (prev && prev.ppOdds) || {}, out = {};
  for (const m of matches) if (m.league === 'nba' && m.status === 'upcoming' && kept[m.id]) { m.pp = kept[m.id]; out[m.id] = kept[m.id]; }
  if (!ODDS_KEY) return { pp: out, at: prev && prev.ppAt };
  const at = (prev && prev.ppAt) || 0;
  if (now - at < PP_EVERY_MS) return { pp: out, at };
  if (st.remaining != null && st.remaining < ODDS_RESERVE + 20) { log('Cotes joueurs NBA : crédits gardés pour le football'); return { pp: out, at }; }
  const preds = (prev && prev.preds) || {};
  const cand = matches.filter(m => m.league === 'nba' && m.status === 'upcoming' && m.kickoff > now && m.kickoff < now + 30 * 3600e3 && !out[m.id])
    .map(m => { const sp = (preds[m.id] && preds[m.id].sp) || []; const t = sp.find(x => x.top || x.w) || sp[0]; return { m, t }; })
    .filter(x => x.t && /^pp:/.test(x.t.id)).sort((a, b) => b.t.p - a.t.p).slice(0, PP_MAX);
  if (!cand.length) return { pp: out, at };
  const q = `apiKey=${encodeURIComponent(ODDS_KEY)}`;
  const events = (await getJson(`https://api.the-odds-api.com/v4/sports/basketball_nba/events?${q}`)) || []; // gratuit
  let n = 0;
  for (const { m } of cand) {
    const ev = events.find(e => Math.abs(Date.parse(e.commence_time) - m.kickoff) < 4 * 3600e3 && similar(teams[m.home].name, e.home_team) >= 0.5 && similar(teams[m.away].name, e.away_team) >= 0.5);
    if (!ev) { log(`  cotes joueurs : ${teams[m.home].name} – ${teams[m.away].name} introuvable`); continue; }
    try {
      const r = await fetch(`https://api.the-odds-api.com/v4/sports/basketball_nba/events/${ev.id}/odds?${q}&regions=us&markets=player_points_alternate&oddsFormat=decimal`);
      if (!r.ok) throw new Error(`${r.status}`);
      const left = Number(r.headers.get('x-requests-remaining')); if (Number.isFinite(left)) st.remaining = left;
      const body = await r.json();
      // Un seul bookmaker : celui qui a le plus de paliers (DraftKings ou FanDuel en général).
      let best = null;
      for (const bk of body.bookmakers || []) {
        const l = {};
        for (const mk of bk.markets || []) for (const o of mk.outcomes || []) {
          const name = o.description, pt = Number(o.point);
          if (!name || !Number.isFinite(pt) || pt % 1 !== 0.5) continue;
          const row = (l[name] || (l[name] = [])).find(x => x[0] === pt) || (l[name].push([pt, null, null]), l[name][l[name].length - 1]);
          if (o.name === 'Over') row[1] = o.price; else if (o.name === 'Under') row[2] = o.price;
        }
        const size = Object.values(l).reduce((t, x) => t + x.length, 0);
        if (size && (!best || size > best.size)) best = { size, v: { bk: bk.title, l } };
      }
      if (best) { m.pp = best.v; out[m.id] = best.v; n++; }
    } catch (e) { errors.push(`Cotes joueurs NBA : ${e.message}`); }
  }
  log(`Cotes joueurs NBA : ${n}/${cand.length} matchs (crédits restants : ${st.remaining})`);
  return { pp: out, at: now };
}

async function main() {
  const now = Date.now();
  const prev = await loadPrevious();
  const teams = {};
  let matches = [];
  const state = { full: { ...((prev && prev.full) || {}) } };
  const prevSeason = { ...((prev && prev.prevSeason) || {}) };

  try { matches = matches.concat(await fetchNba(now, prev, teams)); }
  catch (e) { errors.push(`NBA : ${e.message}`); matches = matches.concat(((prev && prev.matches) || []).filter(m => m.league === 'nba')); }
  try { prevSeason.nba = await nbaPrevSeason(now, prev); } catch (e) { errors.push(`NBA saison dernière : ${e.message}`); }
  // Feuilles de match NBA tout de suite (ESPN, rapide) : avant, elles venaient après les pauses de TheSportsDB
  // et le temps manquait toujours, si bien qu'aucune n'était jamais lue. Budget à part : 90 s au plus.
  let boxes = { box: (prev && prev.box) || {}, pn: (prev && prev.pn) || {} };
  { const t0 = Date.now();
    try { boxes = await addBoxes(matches, prev, getJson, { log, overBudget: () => Date.now() - t0 > 90e3, perRun: +(process.env.BOX_PER_RUN || 150) }); }
    catch (e) { errors.push(`Feuilles de match NBA : ${e.message}`); } }
  let injuries = (prev && prev.injuries) || {};
  try { injuries = await nbaInjuries(); } catch (e) { errors.push(`Blessés NBA : ${e.message}`); }

  // D'abord la saison en cours des deux championnats (ce que le site affiche), puis les saisons précédentes
  // (seulement utiles au modèle) : ainsi l'Euroligue a ses matchs même si la limite d'appels tombe ensuite.
  const tsdbLeagues = LEAGUES.filter(x => x.tsdb);
  for (const L of tsdbLeagues) {
    try { matches = matches.concat(await fetchTsdb(L, now, prev, teams, state)); }
    catch (e) {
      errors.push(`${L.name} : ${e.message}`);
      const old = ((prev && prev.matches) || []).filter(m => m.league === L.id);
      for (const m of old) for (const k of [m.home, m.away]) if (prev.teams[k]) teams[k] = prev.teams[k];
      matches = matches.concat(old);
    }
  }
  for (const L of tsdbLeagues) {
    try { const p = await tsdbPrevSeason(L, now, prev); if (p) prevSeason[L.id] = p; } catch (e) { errors.push(`${L.name} saison dernière : ${e.message}`); }
  }
  for (const m of matches) for (const k of [m.home, m.away]) if (teams[k] && !teams[k].league) teams[k].league = m.league;
  matches.sort((a, b) => a.kickoff - b.kickoff);
  let odds = {};
  try { odds = await addOdds(matches, teams, prev, now); } catch (e) { errors.push(`Cotes basket : ${e.message}`); }
  let apsState = (prev && prev.apsState) || null;
  try { if (!odds.bl) odds.bl = {}; apsState = await addApsOdds(matches, teams, prev, now, odds.bl); } catch (e) { errors.push(`API-Sports basket : ${e.message}`); }
  let ppo = { pp: (prev && prev.ppOdds) || {}, at: prev && prev.ppAt };
  try { ppo = await addPlayerOdds(matches, teams, prev, now, odds); } catch (e) { errors.push(`Cotes joueurs NBA : ${e.message}`); }

  // Pronostics : à venir avec les notes actuelles ; déjà joués (cette saison) avec les seuls matchs d'avant.
  const oldPreds = (prev && prev.preds) || {};
  const preds = {};
  const fitCache = new Map();
  const priors = {};
  for (const L of LEAGUES) priors[L.id] = BM.priorFrom(prevSeason[L.id] && prevSeason[L.id].list);
  const fitAt = (lg, t) => {
    const day = Math.floor(t / DAY);
    const k = lg + day;
    if (!fitCache.has(k)) {
      const hist = matches.filter(x => x.league === lg && x.status === 'ft' && x.fh != null && x.kickoff < day * DAY);
      fitCache.set(k, BM.fit(hist, day * DAY, priors[lg]));
    }
    return fitCache.get(k);
  };
  const played = (id, t) => matches.filter(x => (x.home === id || x.away === id) && x.status === 'ft' && x.kickoff < t).length;
  let fresh = 0, back = 0;
  for (const m of matches) {
    if (m.status === 'off') continue;
    const upcoming = m.status === 'upcoming' && m.kickoff > now;
    if (upcoming && m.kickoff - now > SHOW_NEXT) continue;
    // Il faut un peu d'historique : 3 matchs joués chacun cette saison, ou la saison dernière.
    const known = id => played(id, m.kickoff) >= 3 || (priors[m.league] && priors[m.league][id]);
    if (!known(m.home) || !known(m.away)) continue;
    const f = fitAt(m.league, m.kickoff);
    const p = BM.predict(f, m);
    m.pr = { p: r3(p.p1), h: r1(p.ph), a: r1(p.pa), sd: BM.CFG.SD, rest: restInfo(matches, m) };
    const snap = { at: now, p: { 1: r3(p.p1), 2: r3(1 - p.p1) }, mu: [r1(p.ph), r1(p.pa)] };
    if (upcoming) { if (m.kickoff - now <= AHEAD) { preds[m.id] = snap; fresh++; } }
    else if (oldPreds[m.id] && !oldPreds[m.id].bf) preds[m.id] = oldPreds[m.id];
    else if (m.status === 'ft') {
      const o = oldPreds[m.id];
      preds[m.id] = { ...snap, at: m.kickoff, bf: 1, ...(o && o.sp ? { sp: o.sp, spBf: 1 } : {}) }; back++;
    }
  }
  log(`Bilan : ${fresh} pronostics à venir, ${back} matchs passés recalculés`);

  // Notes actuelles de chaque équipe (attaque / défense en points au-dessus de la moyenne), avantage du terrain,
  // et écart type du total de points mesuré sur les pronostics déjà joués.
  const model = { sd: BM.CFG.SD, lg: {} };
  for (const L of LEAGUES) {
    const f = fitAt(L.id, now);
    if (!f.n) continue;
    for (const id in f.T) if (teams[id]) { teams[id].o = r1(f.T[id].o); teams[id].d = r1(f.T[id].d); }
    const res = matches.filter(m => m.league === L.id && m.status === 'ft' && preds[m.id] && preds[m.id].mu).map(m => m.fh + m.fa - preds[m.id].mu[0] - preds[m.id].mu[1]);
    const sdt = res.length >= 30 ? Math.sqrt(res.reduce((t, x) => t + x * x, 0) / res.length) : 18;
    model.lg[L.id] = { mu: r1(f.mu), hfa: r1(f.hfa), sdt: r1(sdt), n: f.n };
  }
  // Face-à-face de la saison dernière : [date, domicile, extérieur, score domicile, score extérieur].
  const h2h = {};
  for (const lg in prevSeason) for (const m of (prevSeason[lg] && prevSeason[lg].list) || []) {
    const k = m.home < m.away ? m.home + '|' + m.away : m.away + '|' + m.home;
    (h2h[k] || (h2h[k] = [])).push([m.kickoff, m.home, m.away, m.fh, m.fa]);
  }

  // Matchs envoyés au site : la saison en cours (pour le classement et la forme).
  const data = {
    demo: false, sport: 'basket', updated: now, alerts: alerts.concat(((prev && prev.alerts) || []).filter(a => now - a.at < DAY)), errors,
    leagues: LEAGUES.map(({ id, name, country, emblem }) => ({ id, name, country, ...(emblem ? { emblem } : {}) })),
    teams, matches, preds, injuries, h2h, prevSeason, full: state.full, model,
    ppOdds: ppo.pp, ppAt: ppo.at || null,
    apsState, oddsBl: odds.bl || {}, oddsFetched: odds.fetched, oddsRemaining: odds.remaining, oddsKeys: odds.keys, oddsKeysAt: odds.keysAt,
  };
  // Points des joueurs NBA (feuilles de match ESPN), puis les paris à repérer enregistrés avant chaque match.
  Object.assign(data, boxes);
  try { await addSpots(data, prev, now, log, 'basket'); } catch (e) { errors.push(`Paris à repérer : ${e.message}`); }
  await mkdir(OUT_DIR, { recursive: true });
  // La saison dernière ne sert qu'au script : elle reste dans basket.json (relu au passage suivant), pas dans basket.js.
  const json = JSON.stringify(data);
  const { prevSeason: _p, full: _f, ...site } = data;
  await writeFile(new URL('basket.json', OUT_DIR), json);
  await writeFile(new URL('basket.js', OUT_DIR), `window.App=window.App||{};App.basketData=${JSON.stringify(site)};\n`);
  log(`Écrit data/basket.json : ${matches.length} matchs, ${Object.keys(teams).length} équipes, site ${(JSON.stringify(site).length / 1024).toFixed(0)} Ko.`);
  if (errors.length) log('Avertissements :', errors.join(' | '));
}

main().catch(e => { console.error(e); process.exit(1); });
