#!/usr/bin/env node
// Rugby : récupère les matchs, les essais, les compositions et les cotes, puis écrit
// data/rugby.json et data/rugby.js, lus par le site.
//
// Sources (gratuites) :
//   - ESPN (sans clé) : Top 14, Premiership, URC, Champions Cup, Challenge Cup, Six Nations,
//     avec le détail des points (essais, transformations, pénalités) et les compositions ;
//   - TheSportsDB (clé de test « 123 ») : Pro D2 (scores seulement) et photos des joueurs ;
//   - The Odds API (ODDS_API_KEY, facultative) : cotes 1X2, handicap et total de points.
//
// Lancé par GitHub Actions (.github/workflows/update.yml), après scripts/fetch-data.mjs.
// En local :  node scripts/fetch-rugby.mjs
//
// Variables : ODDS_API_KEY, ODDS_REGIONS (défaut eu), PREVIOUS_RUGBY_URL (rugby.json déjà publié),
//             GEMINI_API_KEY / ANTHROPIC_API_KEY (analyses IA), PHOTOS_PER_RUN.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { addAi } from './ai.mjs';
import { addPreds } from './preds.mjs';

const ODDS_KEY = process.env.ODDS_API_KEY;
const ODDS_REGIONS = process.env.ODDS_REGIONS || 'eu';
const ODDS_EVERY_MS = Number(process.env.RUGBY_ODDS_EVERY_HOURS || 24) * 3600e3;
const ODDS_RESERVE = 60; // crédits The Odds API laissés au football
const PREVIOUS_URL = process.env.PREVIOUS_RUGBY_URL;
const OUT_DIR = new URL('../data/', import.meta.url);
const PHOTOS_PER_RUN = Number(process.env.PHOTOS_PER_RUN ?? 8);
const PHOTO_RETRY_MS = 7 * 864e5;
const LINEUP_EVERY_MS = 2 * 3600e3;      // compositions : relevées toutes les 2 h dans les 3 jours avant le match
// Budget de temps : au-delà, on n'interroge plus TheSportsDB (quota lent) et on garde ce qu'on a déjà.
// Le site est mis à jour toutes les 5 minutes : ce qui n'est pas fait maintenant le sera au passage suivant.
const T0 = Date.now(), TSDB_BUDGET_MS = 6 * 60e3;
const overBudget = () => Date.now() - T0 > TSDB_BUDGET_MS;
const PROD2_FULL_EVERY_MS = 12 * 3600e3; // Pro D2 : toutes les journées deux fois par jour, sinon celles du moment

// espn = identifiant ESPN ; tsdb = identifiant TheSportsDB ; odds = mots du titre chez The Odds API.
// bonus : écart d'essais pour le bonus offensif (Top 14 / Pro D2 : 3 de plus que l'adversaire ; ailleurs : 4 essais)
// et écart de points maximal pour le bonus défensif.
const LEAGUES = [
  { id: 'top14', espn: 270559, logos: 4430, rounds: 26, name: 'Top 14', country: 'France', odds: /top ?14/i, bonus: { tryDiff: 3, def: 5 } },
  { id: 'prod2', tsdb: 5172, name: 'Pro D2', country: 'France', odds: /pro ?d2/i, bonus: { tryDiff: 3, def: 5 }, rounds: 30 },
  { id: 'prem', espn: 267979, logos: 4414, rounds: 18, name: 'Premiership', country: 'Angleterre', odds: /premiership/i, bonus: { tries: 4, def: 7 } },
  { id: 'urc', espn: 270557, logos: 4446, rounds: 18, name: 'URC', country: 'Irlande, Écosse, Galles, Italie, Afrique du Sud', odds: /united rugby|urc/i, bonus: { tries: 4, def: 7 } },
  { id: 'ecc', espn: 271937, logos: 4550, name: 'Champions Cup', country: 'Europe', odds: /champions cup/i, bonus: { tries: 4, def: 7 }, cup: true },
  { id: 'chal', espn: 272073, name: 'Challenge Cup', country: 'Europe', odds: /challenge cup/i, bonus: { tries: 4, def: 7 }, cup: true },
  { id: '6n', espn: 180659, name: 'Six Nations', country: 'Europe', odds: /six nations/i, bonus: { tries: 4, def: 7 }, intl: true },
];

const log = (...a) => console.log(...a);
const errors = [];
// Anomalies des sources (corrigées) : gardées 24 h pour le bandeau du site.
const alerts = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30e3) });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = null; }
  if (!res.ok) {
    const msg = (body && (body.message || body.error_code)) || text.slice(0, 200);
    throw new Error(`${res.status} ${msg}`);
  }
  return { body, headers: res.headers };
}

async function loadPrevious() {
  try {
    if (PREVIOUS_URL) {
      const r = await fetch(PREVIOUS_URL + '?v=' + Date.now());
      if (r.ok) return await r.json();
    }
  } catch { /* première publication */ }
  try { return JSON.parse(await readFile(new URL('rugby.json', OUT_DIR), 'utf8')); } catch { return null; }
}

// Saison en cours : d'août à juillet (Six Nations : l'année civile).
function seasonMonths(L, now) {
  const d = new Date(now);
  const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  const from = L.intl ? new Date(Date.UTC(d.getUTCFullYear(), 0, 1)) : new Date(Date.UTC(y, 7, 1));
  const to = new Date(now + 45 * 864e5);
  const out = [];
  for (let t = new Date(from); t <= to; t.setUTCMonth(t.getUTCMonth() + 1)) {
    out.push(`${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

// ---------- ESPN ----------
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/rugby/';
const KIND = { try: 'try', 'penalty try': 'ptry', conversion: 'con', 'penalty goal': 'pen', 'drop goal': 'drop', 'yellow card': 'yc', 'red card': 'rc' };

function espnStatus(st) {
  const t = st.type || {};
  if (t.state === 'pre') return /postpon|cancel/i.test(t.name) ? 'off' : 'upcoming';
  if (t.state === 'post') return /postpon|cancel|abandon/i.test(t.name) ? 'off' : 'ft';
  if (/HALF_?TIME/i.test(t.name)) return 'ht';
  return 'live';
}

// Code court de 3 lettres tiré du nom (« Bordeaux Begles » → BOR, « Stade Toulousain » → TOU).
const SHORT_SKIP = /^(stade|section|rc|us|su|ca|fc|as|cs|aviron|union|asm|lou|rugby|club|olympique|racing)$/i;
const SHORT_FIX = { 'stade francais paris': 'SFP', 'racing 92': 'R92', 'la rochelle': 'LRO', 'stade rochelais': 'LRO', 'lou rugby': 'LYO' };
function shortName(name) {
  const n = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (SHORT_FIX[n.toLowerCase()]) return SHORT_FIX[n.toLowerCase()];
  const words = n.split(/[\s-]+/).filter(Boolean);
  const w = words.find(x => !SHORT_SKIP.test(x) && /[a-z]/i.test(x)) || words[0] || '?';
  return w.replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase();
}

function espnTeam(c, L, teams) {
  const t = c.team;
  const id = 'rg' + t.id;
  if (!teams[id]) {
    teams[id] = { id, name: t.displayName || t.name, short: shortName(t.displayName || t.name),
      crest: t.logo || null, ...(L.cup ? {} : { league: L.id }) };
  } else if (!L.cup && !teams[id].league) teams[id].league = L.id;
  return id;
}

async function fetchEspnLeague(L, now, teams, prev) {
  const byId = new Map();
  const stale = [];
  const take = e => {
    const c = e.competitions && e.competitions[0];
    if (!c) return;
    const H = c.competitors.find(x => x.homeAway === 'home') || c.competitors[0];
    const A = c.competitors.find(x => x.homeAway === 'away') || c.competitors[1];
    if (!H || !A || !H.team || !A.team) return;
    const status = espnStatus(e.status);
    // ESPN garde parfois des matchs joués en « à venir », sans score et avec d'autres identifiants d'équipes :
    // on les met de côté, TheSportsDB donnera leur résultat (voir mergeResults).
    if (status === 'upcoming' && Date.parse(e.date) < now - 12 * 3600e3) {
      stale.push({ espn: e.id, kickoff: Date.parse(e.date), h: H.team.displayName, a: A.team.displayName });
      return;
    }
    const home = espnTeam(H, L, teams), away = espnTeam(A, L, teams);
    const m = { id: 'rg' + e.id, src: 'espn', espn: e.id, league: L.id, home, away, kickoff: Date.parse(e.date), status };
    if (status === 'live') m.minute = parseInt(e.status.displayClock, 10) || null;
    if (status !== 'upcoming' && status !== 'off') { m.fh = Number(H.score); m.fa = Number(A.score); }
    const side = id => (id === H.team.id ? 'home' : id === A.team.id ? 'away' : null);
    const ev = [];
    for (const d of c.details || []) {
      const k = KIND[(d.type && d.type.text || '').toLowerCase()];
      const s = d.team && side(d.team.id);
      if (!k || !s) continue;
      const who = d.athletesInvolved && d.athletesInvolved[0];
      ev.push({ k, side: s, min: parseInt(d.clock && d.clock.displayValue, 10) || 0, ...(who ? { p: who.displayName, pid: who.id } : {}) });
    }
    if (ev.length) {
      m.ev = ev;
      m.tries = { h: ev.filter(x => x.side === 'home' && (x.k === 'try' || x.k === 'ptry')).length, a: ev.filter(x => x.side === 'away' && (x.k === 'try' || x.k === 'ptry')).length };
      // Détail incomplet (points du détail ≠ score) : on ne s'en sert pas pour les bonus.
      const pts = s => ev.filter(x => x.side === s).reduce((t, x) => t + ({ try: 5, ptry: 7, con: 2, pen: 3, drop: 3 }[x.k] || 0), 0);
      if (m.fh != null && (pts('home') !== m.fh || pts('away') !== m.fa)) m.partial = true;
    }
    // ESPN renvoie parfois 0-0 sur un match fini alors que des points ont été marqués :
    // on garde le score du passage précédent, sinon celui du détail des actions.
    if (m.fh === 0 && m.fa === 0 && ev.some(x => x.k === 'try' || x.k === 'pen' || x.k === 'ptry' || x.k === 'drop')) {
      const old = prev && prev.matches && prev.matches.find(x => x.id === m.id);
      alerts.push({ at: now, msg: `${L.name} : score 0-0 reçu d'ESPN pour ${m.id} malgré des points marqués, corrigé` });
      if (old && old.fh != null && old.fh + old.fa > 0) { m.fh = old.fh; m.fa = old.fa; }
      else {
        const pts = s => ev.filter(x => x.side === s).reduce((t, x) => t + ({ try: 5, ptry: 7, con: 2, pen: 3, drop: 3 }[x.k] || 0), 0);
        m.fh = pts('home'); m.fa = pts('away');
      }
      if (m.status === 'ft') m.partial = true;
    }
    byId.set(m.id, m);
  };
  let calendar = [];
  for (const ym of seasonMonths(L, now)) {
    const { body } = await getJson(`${ESPN}${L.espn}/scoreboard?dates=${ym}&limit=400`);
    if (!calendar.length) calendar = ((body && body.leagues && body.leagues[0] && body.leagues[0].calendar) || []).map(x => String(x).slice(0, 10));
    for (const e of (body && body.events) || []) take(e);
    await sleep(300);
  }
  // La recherche par mois d'ESPN oublie certains jours : on reprend jour par jour ceux du calendrier qui manquent.
  // Un jour déjà complet (matchs terminés depuis 2 jours) est repris des données précédentes sans nouvel appel.
  const seen = new Set([...byId.values()].map(m => new Date(m.kickoff).toISOString().slice(0, 10)));
  const first = seasonMonths(L, now)[0];
  const from = `${first.slice(0, 4)}-${first.slice(4, 6)}-01`, to = new Date(now + 45 * 864e5).toISOString().slice(0, 10);
  const prevBy = new Map();
  for (const m of (prev && prev.matches) || []) {
    if (m.league !== L.id || m.src !== 'espn') continue;
    const d = new Date(m.kickoff).toISOString().slice(0, 10);
    (prevBy.get(d) || prevBy.set(d, []).get(d)).push(m);
  }
  let days = 0;
  for (const d of calendar) {
    if (seen.has(d) || d < from || d > to) continue;
    const old = prevBy.get(d);
    if (old && old.length && old.every(m => m.status === 'ft') && Date.parse(d) < now - 2 * 864e5) {
      for (const m of old) { byId.set(m.id, m); for (const k of [m.home, m.away]) if (!teams[k] && prev.teams[k]) teams[k] = prev.teams[k]; }
      continue;
    }
    const { body } = await getJson(`${ESPN}${L.espn}/scoreboard?dates=${d.replace(/-/g, '')}`);
    for (const e of (body && body.events) || []) take(e);
    days++;
    await sleep(250);
  }
  if (days) log(`  ${L.name} : ${days} journées reprises jour par jour chez ESPN`);
  const out = [...byId.values()];
  out.stale = stale;
  return out;
}

// Compositions annoncées (ESPN) : titulaires (1 à 15) et remplaçants.
async function fetchLineup(L, m) {
  const { body } = await getJson(`${ESPN}${L.espn}/summary?event=${m.espn}`);
  const out = {};
  for (const r of (body && body.rosters) || []) {
    const s = r.homeAway === 'home' ? 'home' : r.homeAway === 'away' ? 'away' : null;
    const list = (r.roster || []).map(p => ({ n: p.athlete && p.athlete.displayName, pid: p.athlete && p.athlete.id, j: Number(p.jersey) || null, pos: p.position && p.position.abbreviation || '' }))
      .filter(p => p.n && p.j).sort((a, b) => a.j - b.j);
    if (s && list.length >= 15) out[s] = list;
  }
  return out.home && out.away ? out : null;
}

// ---------- TheSportsDB (Pro D2) ----------
const TSDB = 'https://www.thesportsdb.com/api/v1/json/123/';
async function tsdbGet(path) {
  for (let i = 0; ; i++) {
    try { return (await getJson(TSDB + path)).body; } catch (e) {
      if (!/^429/.test(e.message) || i >= 2) throw e;
      log('  pause 65 s (quota TheSportsDB)');
      await sleep(65000);
    }
  }
}
function tsdbSeason(now) {
  const d = new Date(now);
  const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${y + 1}`;
}
function tsdbMatch(L, e, teams) {
  const tid = (id, name, badge) => {
    const k = 'rt' + id;
    if (!teams[k]) teams[k] = { id: k, name, short: shortName(name), crest: badge ? badge + '/small' : null, league: L.id };
    return k;
  };
  const home = tid(e.idHomeTeam, e.strHomeTeam, e.strHomeTeamBadge), away = tid(e.idAwayTeam, e.strAwayTeam, e.strAwayTeamBadge);
  const kickoff = Date.parse((e.strTimestamp || `${e.dateEvent}T${e.strTime || '00:00:00'}`) + 'Z');
  const done = e.intHomeScore != null && e.intAwayScore != null && e.intHomeScore !== '' && /FT|AET|Finished/i.test(e.strStatus || 'FT');
  const off = /postpon|cancel/i.test(e.strStatus || '') || e.strPostponed === 'yes';
  const m = { id: 'rt' + e.idEvent, src: 'tsdb', league: L.id, round: Number(e.intRound) || null, home, away, kickoff, status: off ? 'off' : done ? 'ft' : 'upcoming' };
  if (!done && e.intHomeScore != null && e.intHomeScore !== '' && !off) { m.status = 'live'; }
  if (m.status === 'ft' || m.status === 'live') { m.fh = Number(e.intHomeScore); m.fa = Number(e.intAwayScore); }
  return m;
}
async function fetchProD2(L, now, teams, prev, state) {
  const season = tsdbSeason(now);
  const old = (prev && prev.matches || []).filter(m => m.league === L.id);
  for (const m of old) for (const k of [m.home, m.away]) if (prev.teams[k] && !teams[k]) teams[k] = prev.teams[k];
  const full = !old.length || ((!prev.prod2Full || now - prev.prod2Full > PROD2_FULL_EVERY_MS) && !state.fullDone && !overBudget());
  if (full) state.fullDone = true;
  let rounds;
  if (full) rounds = Array.from({ length: L.rounds }, (_, i) => i + 1);
  else {
    // Journées des matchs joués depuis 4 jours ou prévus dans les 4 jours.
    rounds = [...new Set(old.filter(m => Math.abs(m.kickoff - now) < 4 * 864e5).map(m => m.round).filter(Boolean))];
  }
  const byId = new Map(old.map(m => [m.id, m]));
  for (const r of rounds) {
    if (!full && overBudget()) break;
    const body = await tsdbGet(`eventsround.php?id=${L.tsdb}&r=${r}&s=${season}`);
    for (const e of (body && body.events) || []) { const m = tsdbMatch(L, e, teams); byId.set(m.id, m); }
    await sleep(2100);
  }
  return { matches: [...byId.values()], full };
}

// ---------- Résultats manquants chez ESPN : TheSportsDB ----------
// TheSportsDB donne chaque journée (scores et numéro de journée). On complète les matchs ESPN : numéro de journée,
// score des matchs restés « à venir » chez ESPN, et matchs absents d'ESPN. Toutes les journées deux fois par jour
// (une compétition à la fois), sinon seulement celles du moment.
async function mergeResults(L, ms, teams, now, prev, state) {
  const season = tsdbSeason(now);
  const cache = (prev && prev.tsdbEv && prev.tsdbEv[L.id]) || [];
  // Une seule compétition entièrement relue par passage (quota de TheSportsDB : environ 30 requêtes par minute).
  const stale = !cache.length || !prev || !prev.tsdbFull || !prev.tsdbFull[L.id] || now - prev.tsdbFull[L.id] > PROD2_FULL_EVERY_MS;
  const full = stale && !state.fullDone && !overBudget();
  if (!full && !cache.length) { log(`  ${L.name} : TheSportsDB au prochain passage`); state.ev[L.id] = []; return; }
  const rounds = overBudget() ? [] : full ? Array.from({ length: L.rounds }, (_, i) => i + 1)
    : [...new Set(cache.filter(e => Math.abs(e.t - now) < 4 * 864e5).map(e => e.r).filter(Boolean))];
  const byId = new Map(cache.map(e => [e.id, e]));
  for (const r of rounds) {
    const body = await tsdbGet(`eventsround.php?id=${L.logos}&r=${r}&s=${season}`);
    for (const e of (body && body.events) || []) {
      const done = e.intHomeScore != null && e.intHomeScore !== '' && e.intAwayScore != null && e.intAwayScore !== '';
      byId.set(e.idEvent, { id: e.idEvent, r: Number(e.intRound) || r, t: Date.parse((e.strTimestamp || `${e.dateEvent}T00:00:00`) + 'Z'),
        h: e.strHomeTeam, a: e.strAwayTeam, ...(done ? { fh: Number(e.intHomeScore), fa: Number(e.intAwayScore) } : {}) });
    }
    await sleep(2100);
  }
  if (full) { state.fullDone = true; state.full[L.id] = now; }
  const evs = [...byId.values()];
  state.ev[L.id] = evs;

  // Équipes « officielles » de la compétition : celles des matchs ESPN valides.
  const ids = [...new Set(ms.flatMap(m => [m.home, m.away]))].filter(id => teams[id]);
  const find = name => {
    let best = null;
    for (const id of ids) { const sc = similarity(teams[id].name, name); if (sc >= 0.5 && (!best || sc > best.sc)) best = { id, sc }; }
    return best && best.id;
  };
  let added = 0, scored = 0;
  for (const e of evs) {
    const home = find(e.h), away = find(e.a);
    if (!home || !away) continue;
    const m = ms.find(x => x.home === home && x.away === away && Math.abs(x.kickoff - e.t) < 3 * 864e5);
    if (m) {
      if (e.r) m.round = e.r;
      if (e.fh != null && m.status === 'upcoming' && m.kickoff < now - 3 * 3600e3) { m.status = 'ft'; m.fh = e.fh; m.fa = e.fa; scored++; }
      continue;
    }
    if (e.fh == null && e.t < now - 12 * 3600e3) continue; // pas encore de score : on attend
    const st = (ms.stale || []).find(x => Math.abs(x.kickoff - e.t) < 3 * 864e5 && similarity(x.h, e.h) >= 0.5 && similarity(x.a, e.a) >= 0.5);
    ms.push({ id: st ? 'rg' + st.espn : 'rt' + e.id, src: 'tsdb', league: L.id, round: e.r, home, away, kickoff: st ? st.kickoff : e.t,
      status: e.fh != null ? 'ft' : 'upcoming', ...(e.fh != null ? { fh: e.fh, fa: e.fa } : {}) });
    added++;
  }
  log(`  ${L.name} : ${evs.length} matchs TheSportsDB, ${added} ajoutés, ${scored} scores complétés${full ? ' (toutes les journées)' : ''}`);
}

// ---------- Photos : TheSportsDB, sinon photo ESPN ----------
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['rc', 'us', 'su', 'ca', 'fc', 'as', 'stade', 'rugby', 'club', 'olympique', 'de', 'du', 'la', 'le', 'the', 'and', 'xv']);
function tokens(s) {
  const all = norm(s).split(' ').filter(Boolean);
  const kept = all.filter(w => !STOP.has(w));
  return new Set(kept.length ? kept : all);
}
function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  if (!inter) for (const w of A) for (const v of B) {
    let k = 0;
    while (k < w.length && k < v.length && w[k] === v[k]) k++;
    // « Bayonne » / « Bayonnais », « Toulon » / « Toulonnais »
    if (w.length >= 3 && v.length >= 3 && (w.startsWith(v) || v.startsWith(w) || k >= 5)) inter += 0.5;
  }
  return inter / Math.min(A.size, B.size);
}

async function findPhoto(p, team) {
  const body = await tsdbGet(`searchplayers.php?p=${encodeURIComponent(p.name)}`);
  const found = ((body && body.player) || []).filter(x => x.strSport === 'Rugby');
  const best = found.find(x => x.strTeam && similarity(team.name, x.strTeam) >= 0.5) || (found.length === 1 ? found[0] : null);
  const img = best && (best.strCutout || best.strThumb);
  return img ? img + '/small' : null;
}
// Logos : ESPN met parfois un drapeau de pays à la place du logo d'un club (Vannes, Perpignan…) ou n'en a pas.
// On prend alors le logo de TheSportsDB (début de saison de la compétition : toutes les équipes y sont).
const badLogo = (t, lg) => !t.crest || (/\/countries\//.test(t.crest) && !(lg && lg.intl));
async function fixLogos(teams, matches, prev) {
  const fixed = { ...((prev && prev.logoFix) || {}) };
  for (const [id, url] of Object.entries(fixed)) if (teams[id] && url && badLogo(teams[id], LEAGUES.find(l => l.id === teams[id].league))) teams[id].crest = url;
  for (const L of LEAGUES.filter(l => l.logos)) {
    const ids = new Set(matches.filter(m => m.league === L.id).flatMap(m => [m.home, m.away]));
    const bad = [...ids].filter(id => teams[id] && badLogo(teams[id], L) && !(id in fixed));
    if (!bad.length) continue;
    try {
      const body = await tsdbGet(`eventsseason.php?id=${L.logos}&s=${tsdbSeason(Date.now())}`);
      const badges = new Map();
      for (const e of (body && body.events) || []) {
        if (e.strHomeTeamBadge) badges.set(e.strHomeTeam, e.strHomeTeamBadge);
        if (e.strAwayTeamBadge) badges.set(e.strAwayTeam, e.strAwayTeamBadge);
      }
      for (const id of bad) {
        let best = null;
        for (const [name, url] of badges) { const sc = similarity(teams[id].name, name); if (sc >= 0.5 && (!best || sc > best.sc)) best = { sc, url, name }; }
        fixed[id] = best ? best.url + '/small' : null;
        if (best) { teams[id].crest = fixed[id]; log(`  logo de ${teams[id].name} : ${best.name} (TheSportsDB)`); }
        else if (/\/countries\//.test(teams[id].crest || '')) teams[id].crest = null;
      }
    } catch (e) { log(`  logos ${L.name} : ${e.message.slice(0, 60)}`); }
    await sleep(2100);
  }
  return fixed;
}

const espnPhoto = pid => (pid ? `https://a.espncdn.com/i/headshots/rugby/players/full/${pid}.png` : null);

async function updatePhotos(scorers, teams, old, now) {
  const photos = { ...old };
  const todo = [];
  for (const [id, x] of Object.entries(scorers)) {
    x.list.slice(0, 6).forEach((p, i) => {
      const o = photos[p.name];
      if (!o || (!o.url && now - o.t > PHOTO_RETRY_MS)) todo.push({ p, team: teams[id], rank: i });
    });
  }
  todo.sort((a, b) => a.rank - b.rank || b.p.t - a.p.t);
  let n = 0;
  for (const { p, team } of todo.slice(0, PHOTOS_PER_RUN)) {
    try { photos[p.name] = { url: await findPhoto(p, team), t: now }; n++; }
    catch (e) { log(`  photo non trouvée (${p.name}) : ${e.message.slice(0, 60)}`); if (/^429/.test(e.message)) break; }
    await sleep(2100);
  }
  log(`Photos rugby : ${n} joueurs cherchés, ${Object.values(photos).filter(x => x.url).length} trouvées`);
  return photos;
}

// Marqueurs d'essais de la saison, par club (toutes compétitions ESPN confondues).
function tryScorers(matches) {
  const out = {};
  for (const m of matches) {
    if (m.status !== 'ft' || !m.ev) continue;
    for (const side of ['home', 'away']) {
      const team = m[side];
      const box = out[team] || (out[team] = { players: {}, played: 0, tries: 0 });
      box.played++;
      const seen = new Set();
      for (const e of m.ev) {
        if (e.side !== side || !e.p) continue;
        const pl = box.players[e.p] || (box.players[e.p] = { name: e.p, pid: e.pid, t: 0, pts: 0, pm: 0 });
        if (!seen.has(e.p)) { pl.pm++; seen.add(e.p); }
        if (e.k === 'try') { pl.t++; box.tries++; }
        pl.pts += { try: 5, con: 2, pen: 3, drop: 3 }[e.k] || 0;
      }
    }
  }
  const res = {};
  for (const [team, b] of Object.entries(out)) {
    const list = Object.values(b.players).filter(p => p.t > 0 || p.pts >= 10).sort((a, b) => b.t - a.t || b.pts - a.pts).slice(0, 25);
    if (list.length) res[team] = { list, tries: b.tries, played: b.played };
  }
  return res;
}

// ---------- Cotes : The Odds API ----------
const median = xs => { const a = xs.slice().sort((x, y) => x - y), n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };
const mode = xs => { const c = new Map(); for (const x of xs) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]; };

// Ligne la plus proposée pour le handicap (côté domicile) et le total, puis les cotes de chaque bookmaker à cette ligne.
function attachOdds(events, matches, teams, books) {
  let linked = 0;
  for (const ev of events) {
    const t = Date.parse(ev.commence_time);
    let best = null;
    for (const m of matches) {
      if (Math.abs(m.kickoff - t) > 3 * 3600e3) continue;
      const sc = similarity(teams[m.home].name, ev.home_team) + similarity(teams[m.away].name, ev.away_team);
      if (!best || sc > best.sc) best = { m, sc };
    }
    if (!best || best.sc < 0.5) { log(`  cotes non rattachées : ${ev.home_team} – ${ev.away_team}`); continue; }
    const sLines = [], tLines = [];
    for (const bk of ev.bookmakers || []) for (const mk of bk.markets || []) {
      if (mk.key === 'spreads') { const h = mk.outcomes.find(x => x.name === ev.home_team); if (h) sLines.push(h.point); }
      if (mk.key === 'totals') { const o = mk.outcomes.find(x => x.name === 'Over'); if (o) tLines.push(o.point); }
    }
    const sl = mode(sLines), tl = mode(tLines);
    const odds = {};
    for (const bk of ev.bookmakers || []) {
      const o = {};
      for (const mk of bk.markets || []) {
        for (const x of mk.outcomes) {
          if (mk.key === 'h2h') {
            if (x.name === ev.home_team) o['1'] = x.price; else if (x.name === ev.away_team) o['2'] = x.price; else if (x.name === 'Draw') o.X = x.price;
          } else if (mk.key === 'spreads' && sl != null) {
            if (x.name === ev.home_team && x.point === sl) o.SH = x.price;
            if (x.name === ev.away_team && x.point === -sl) o.SA = x.price;
          } else if (mk.key === 'totals' && tl != null && x.point === tl) {
            if (x.name === 'Over') o.TO = x.price; if (x.name === 'Under') o.TU = x.price;
          }
        }
      }
      if (Object.keys(o).length) { odds[bk.key] = o; books[bk.key] = bk.title; }
    }
    if (Object.keys(odds).length) {
      best.m.odds = odds;
      best.m.lines = { ...(sl != null ? { s: sl } : {}), ...(tl != null ? { t: tl } : {}) };
      linked++;
    }
  }
  return linked;
}

async function oddsSports() {
  const { body } = await getJson(`https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(ODDS_KEY)}`);
  return (body || []).filter(s => /rugby union/i.test(s.group || '') || /^rugbyunion/.test(s.key || ''));
}
async function fetchOdds(key) {
  const url = `https://api.the-odds-api.com/v4/sports/${key}/odds/?apiKey=${encodeURIComponent(ODDS_KEY)}` +
    `&regions=${encodeURIComponent(ODDS_REGIONS)}&markets=h2h,spreads,totals&oddsFormat=decimal&dateFormat=iso`;
  const { body, headers } = await getJson(url);
  return { events: body || [], remaining: Number(headers.get('x-requests-remaining')) };
}

// ---------- Cotes API-Sports (Top 14, Pro D2, Premiership, URC, coupes d'Europe) ----------
// Plan gratuit : 100 appels par jour, et seulement hier / aujourd'hui / demain. On relève les matchs des 30 prochaines
// heures, chaque match au plus toutes les 6 h, 14 appels au plus par passage et 90 par jour.
const APS_KEY = process.env.API_SPORTS_KEY;
const APS = 'https://v1.rugby.api-sports.io';
const APS_LEAGUE = { 16: 'top14', 17: 'prod2', 13: 'prem', 76: 'urc', 54: 'ecc', 52: 'chal', 51: '6n' };
const APS_EVERY_MS = 6 * 3600e3, APS_PER_RUN = 14, APS_PER_DAY = 90;
async function apsGet(path, budget) {
  budget.n++;
  const { body } = await getJson(APS + path, { 'x-apisports-key': APS_KEY });
  const e = body && body.errors && (Array.isArray(body.errors) ? body.errors.length : Object.keys(body.errors).length);
  if (e) throw new Error(JSON.stringify(body.errors).slice(0, 160));
  return (body && body.response) || [];
}
// Une ligne principale par bookmaker : celle dont les deux cotes sont les plus proches (la ligne « équilibrée »).
function apsMain(values, a, b, same) {
  const by = {};
  for (const v of values || []) {
    const m = /^(\S+)\s+([+-]?[\d.]+)$/.exec(String(v.value).trim());
    if (!m) continue;
    const side = m[1].toLowerCase(), pt = +m[2], odd = +v.odd;
    if (!(odd > 1)) continue;
    const k = same || side === a ? pt : -pt; // handicap : « Home -3.5 » va avec « Away +3.5 » ; total : même nombre
    (by[k] = by[k] || {})[side] = { pt, odd };
  }
  let best = null;
  for (const x of Object.values(by)) if (x[a] && x[b]) { const d = Math.abs(x[a].odd - x[b].odd); if (!best || d < best.d) best = { d, ...x }; }
  return best;
}
function apsEvent(g, odds) {
  const home = g.teams.home.name, away = g.teams.away.name, bookmakers = [];
  for (const bk of odds.bookmakers || []) {
    const bet = n => (bk.bets || []).find(t => t.name === n);
    const markets = [];
    const r3 = bet('3Way Result') || bet('Home/Away');
    if (r3) markets.push({ key: 'h2h', outcomes: r3.values.map(v => ({ name: v.value === 'Home' ? home : v.value === 'Away' ? away : 'Draw', price: +v.odd })) });
    const ah = bet('Asian Handicap') && apsMain(bet('Asian Handicap').values, 'home', 'away', true);
    if (ah) markets.push({ key: 'spreads', outcomes: [{ name: home, point: ah.home.pt, price: ah.home.odd }, { name: away, point: -ah.home.pt, price: ah.away.odd }] });
    const ou = bet('Over/Under') && apsMain(bet('Over/Under').values, 'over', 'under', true);
    if (ou) markets.push({ key: 'totals', outcomes: [{ name: 'Over', point: ou.over.pt, price: ou.over.odd }, { name: 'Under', point: ou.under.pt, price: ou.under.odd }] });
    if (markets.length) bookmakers.push({ key: 'aps_' + norm(bk.name).replace(/ /g, ''), title: bk.name, markets });
  }
  return { commence_time: g.date, home_team: home, away_team: away, bookmakers };
}
async function fetchApsOdds(matches, teams, books, now, prev) {
  const state = { ...((prev && prev.apsState) || {}) };
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.day !== day) { state.day = day; state.n = 0; }
  const seen = { ...(state.seen || {}) };
  for (const k of Object.keys(seen)) if (now - seen[k] > 3 * 864e5) delete seen[k];
  const soon = matches.filter(m => m.status === 'upcoming' && m.kickoff > now && m.kickoff < now + 30 * 3600e3 && Object.values(APS_LEAGUE).includes(m.league));
  if (!soon.length) { log('API-Sports : aucun match de rugby dans les 30 h'); return { ...state, seen }; }
  const budget = { n: 0 };
  const games = [];
  const dates = [...new Set(soon.map(m => new Date(m.kickoff).toISOString().slice(0, 10)))];
  for (const d of dates) {
    if (state.n + budget.n >= APS_PER_DAY) break;
    try { for (const g of await apsGet(`/games?date=${d}`, budget)) if (APS_LEAGUE[g.league && g.league.id]) games.push(g); }
    catch (e) { errors.push(`API-Sports (matchs ${d}) : ${e.message}`); }
  }
  let linked = 0, asked = 0;
  for (const g of games.sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    if (budget.n >= APS_PER_RUN || state.n + budget.n >= APS_PER_DAY) break;
    if (seen[g.id] && now - seen[g.id] < APS_EVERY_MS) continue;
    const cand = soon.filter(m => m.league === APS_LEAGUE[g.league.id]);
    if (!cand.length) continue;
    try {
      const r = await apsGet(`/odds?game=${g.id}`, budget);
      seen[g.id] = now; asked++;
      if (r[0]) linked += attachOdds([apsEvent(g, r[0])], cand, teams, books);
    } catch (e) { errors.push(`API-Sports (cotes) : ${e.message}`); break; }
    await sleep(300);
  }
  state.n += budget.n;
  log(`API-Sports : cotes de ${linked}/${asked} matchs relevés (${budget.n} appels, ${state.n}/${APS_PER_DAY} aujourd'hui)`);
  return { ...state, seen };
}

// ---------- Saison dernière ----------
// Résultats de la saison passée (clubs, ESPN), pour que le modèle ne parte pas de zéro en début de saison.
// Ils ne changent plus : on les relève une seule fois par saison.
async function fetchPrevSeason(now, prev) {
  const d = new Date(now);
  const y = (d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1) - 1;
  if (prev && prev.prevSeason && prev.prevSeason.y === y && prev.prevSeason.list.length > 200) return prev.prevSeason;
  const list = [];
  for (const L of LEAGUES.filter(l => l.espn && !l.intl)) {
    for (let mo = 7; mo <= 17; mo++) {
      const t = new Date(Date.UTC(y, mo, 1));
      const ym = `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
      const { body } = await getJson(`${ESPN}${L.espn}/scoreboard?dates=${ym}&limit=400`);
      for (const e of (body && body.events) || []) {
        const c = e.competitions && e.competitions[0];
        if (!c || espnStatus(e.status) !== 'ft') continue;
        const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
        if (!H || !A || !H.team || !A.team) continue;
        const fh = Number(H.score), fa = Number(A.score);
        if (!Number.isFinite(fh) || !Number.isFinite(fa)) continue;
        list.push({ league: L.id, home: 'rg' + H.team.id, away: 'rg' + A.team.id, fh, fa, kickoff: Date.parse(e.date) });
      }
      await sleep(250);
    }
  }
  const seen = new Set();
  const out = list.filter(m => { const k = `${m.home}-${m.away}-${m.kickoff}`; if (seen.has(k)) return false; seen.add(k); return true; });
  log(`Saison dernière : ${out.length} résultats relevés`);
  return { y, list: out };
}

// ---------- Programme principal ----------
async function main() {
  const prev = await loadPrevious();
  const prevMatches = new Map((prev && prev.matches || []).map(m => [m.id, m]));
  const now = Date.now();
  alerts.push(...((prev && prev.alerts) || []).filter(a => now - a.at < 864e5));
  const teams = {}, matches = [];
  const ok = new Set();
  let prod2Full = prev && prev.prod2Full || 0;
  const tsdbState = { ev: {}, full: { ...((prev && prev.tsdbFull) || {}) }, fullDone: false };

  for (const L of LEAGUES) {
    try {
      let ms;
      if (L.espn) {
        ms = await fetchEspnLeague(L, now, teams, prev);
        if (L.rounds) {
          try { await mergeResults(L, ms, teams, now, prev, tsdbState); }
          catch (e) { errors.push(`${L.name} (TheSportsDB) : ${e.message}`); if (prev && prev.tsdbEv && prev.tsdbEv[L.id]) tsdbState.ev[L.id] = prev.tsdbEv[L.id]; }
        }
      }
      else { const r = await fetchProD2(L, now, teams, prev, tsdbState); ms = r.matches; if (r.full) prod2Full = now; }
      matches.push(...ms);
      ok.add(L.id);
      log(`${L.name} : ${ms.length} matchs`);
    } catch (e) {
      errors.push(`${L.name} (matchs) : ${e.message}`);
      log(`${L.name} : erreur ${e.message}`);
      if (prev) {
        for (const m of prev.matches) if (m.league === L.id) { matches.push(m); for (const k of [m.home, m.away]) if (!teams[k] && prev.teams[k]) teams[k] = prev.teams[k]; }
      }
    }
  }
  if (!matches.length) { console.error('Aucun match de rugby récupéré :', errors.join(' | ')); process.exit(1); }
  // Doublons d'ESPN : le même match publié deux fois (domicile et extérieur inversés, équipes « fantômes » vues une seule fois).
  // On garde celui dont les équipes sont celles de la saison.
  {
    const seen = {}; for (const m of matches) for (const k of [m.home, m.away]) seen[k] = (seen[k] || 0) + 1;
    const key = id => String((teams[id] && teams[id].name) || id).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[\s-]/)[0];
    const pair = m => [key(m.home), key(m.away)].sort().join('|');
    const drop = new Set();
    for (const a of matches) for (const b of matches) {
      if (a === b || drop.has(a) || drop.has(b) || a.league !== b.league || Math.abs(a.kickoff - b.kickoff) > 12 * 3600e3 || pair(a) !== pair(b)) continue;
      const wa = (seen[a.home] || 0) + (seen[a.away] || 0), wb = (seen[b.home] || 0) + (seen[b.away] || 0);
      if (wa === wb) continue;
      const bad = wa < wb ? a : b; drop.add(bad);
      log(`Doublon écarté : ${teams[bad.home]?.name} – ${teams[bad.away]?.name} (${bad.id})`);
    }
    if (drop.size) for (let i = matches.length - 1; i >= 0; i--) if (drop.has(matches[i])) matches.splice(i, 1);
  }

  const logoFix = await fixLogos(teams, matches, prev);

  // Compositions : gardées d'un passage à l'autre, relevées pour les matchs ESPN des 3 prochains jours.
  for (const m of matches) {
    const old = prevMatches.get(m.id);
    if (old && old.lineup) { m.lineup = old.lineup; m.lineupAt = old.lineupAt; }
    if (old && old.odds && !m.odds) { m.odds = old.odds; if (old.lines) m.lines = old.lines; }
  }
  const lineupTodo = matches.filter(m => m.src === 'espn' && m.status === 'upcoming' && m.kickoff - now < 3 * 864e5 && m.kickoff > now
    && (!m.lineupAt || now - m.lineupAt > LINEUP_EVERY_MS)).slice(0, 20);
  let lineups = 0;
  for (const m of lineupTodo) {
    try {
      const L = LEAGUES.find(l => l.id === m.league);
      const lu = await fetchLineup(L, m);
      m.lineupAt = now;
      if (lu) { m.lineup = lu; lineups++; }
    } catch (e) { log(`  composition non lue (${m.id}) : ${e.message.slice(0, 60)}`); }
    await sleep(250);
  }
  if (lineupTodo.length) log(`Compositions : ${lineups} annoncées sur ${lineupTodo.length} matchs regardés`);

  // Compositions des matchs déjà joués (pour connaître le XV habituel de chaque club) : 40 par passage au plus.
  const pastTodo = matches.filter(m => m.src === 'espn' && m.status === 'ft' && !m.lineup && !m.lineupAt).slice(0, 40);
  let past = 0;
  for (const m of pastTodo) {
    if (Date.now() - T0 > 4 * 60e3) break;
    try {
      const lu = await fetchLineup(LEAGUES.find(l => l.id === m.league), m);
      m.lineupAt = now;
      if (lu) { m.lineup = lu; past++; }
    } catch (e) { log(`  composition passée non lue (${m.id}) : ${e.message.slice(0, 60)}`); }
    await sleep(150);
  }
  if (pastTodo.length) log(`Compositions des matchs joués : ${past} relevées sur ${pastTodo.length}`);
  // Matchs joués : on ne garde que le nom et le numéro de chaque joueur, pour un fichier plus léger.
  for (const m of matches) {
    if (m.status !== 'ft' || !m.lineup) continue;
    for (const s of ['home', 'away']) if (m.lineup[s]) m.lineup[s] = m.lineup[s].map(p => ({ n: p.n, j: p.j }));
  }

  // Cotes : The Odds API, une fois par jour et par compétition qui a un match dans les 3 jours.
  const books = { ...(prev && prev.bookNames) };
  const oddsFetched = { ...(prev && prev.oddsFetched) };
  let remaining = prev ? prev.oddsRemaining ?? null : null;
  let oddsKeys = (prev && prev.oddsKeys) || null;
  if (ODDS_KEY) {
    try {
      if (!oddsKeys || !prev.oddsKeysAt || now - prev.oddsKeysAt > 864e5) {
        const list = await oddsSports();
        oddsKeys = {};
        for (const L of LEAGUES) { const s = list.find(x => L.odds.test(x.title || '') || L.odds.test(x.description || '')); if (s) oddsKeys[L.id] = s.key; }
        log(`Cotes rugby disponibles : ${list.map(s => s.title).join(', ') || 'aucune'}`);
      }
    } catch (e) { errors.push(`Cotes (liste) : ${e.message}`); }
    for (const L of LEAGUES) {
      const key = oddsKeys && oddsKeys[L.id];
      if (!key || !ok.has(L.id)) continue;
      const soon = matches.some(m => m.league === L.id && m.status === 'upcoming' && m.kickoff > now && m.kickoff < now + 3 * 864e5);
      const due = !oddsFetched[L.id] || now - oddsFetched[L.id] >= ODDS_EVERY_MS;
      if (!soon || !due) continue;
      if (remaining != null && remaining < ODDS_RESERVE) { log(`${L.name} : cotes non relevées (crédits gardés pour le football)`); continue; }
      try {
        const res = await fetchOdds(key);
        const linked = attachOdds(res.events, matches.filter(m => m.league === L.id && m.status === 'upcoming'), teams, books);
        oddsFetched[L.id] = now;
        if (Number.isFinite(res.remaining)) remaining = res.remaining;
        log(`${L.name} : cotes de ${linked}/${res.events.length} matchs (crédits restants : ${remaining})`);
      } catch (e) { errors.push(`${L.name} (cotes) : ${e.message}`); }
    }
  } else log('ODDS_API_KEY absente : pas de cotes rugby.');
  // Cotes des championnats que The Odds API ne couvre pas : API-Sports.
  let apsState = (prev && prev.apsState) || null;
  if (APS_KEY) {
    try { apsState = await fetchApsOdds(matches, teams, books, now, prev); }
    catch (e) { errors.push(`API-Sports : ${e.message}`); }
  } else log('API_SPORTS_KEY absente : pas de cotes Top 14 / Premiership / URC.');

  // Marqueurs d'essais et photos.
  const scorers = tryScorers(matches);
  // Après le grand relevé de la Pro D2, le quota TheSportsDB est épuisé : les photos attendront le passage suivant.
  const photos = prod2Full === now || Date.now() - T0 > 3 * 60e3 ? { ...((prev && prev.photos) || {}) } : await updatePhotos(scorers, teams, (prev && prev.photos) || {}, now);
  for (const x of Object.values(scorers)) for (const p of x.list) p.photo = (photos[p.name] && photos[p.name].url) || espnPhoto(p.pid);

  const lastOdds = Math.max(0, ...Object.values(oddsFetched), ...Object.values((apsState && apsState.seen) || {}));
  const data = {
    demo: false, sport: 'rugby', updated: now, alerts,
    oddsUpdated: lastOdds || null, oddsFetched, oddsRemaining: remaining, oddsKeys, oddsKeysAt: prev && oddsKeys === prev.oddsKeys ? prev.oddsKeysAt : oddsKeys ? now : null,
    prod2Full, logoFix, tsdbEv: tsdbState.ev, tsdbFull: tsdbState.full, errors,
    leagues: LEAGUES.map(({ id, name, country, cup, intl, bonus }) => ({ id, name, country, bonus, ...(cup ? { cup } : {}), ...(intl ? { intl } : {}) })),
    teams, matches, scorers, photos,
    bookNames: books, apsState,
    books: Object.entries(books).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };

  try { data.prevSeason = await fetchPrevSeason(now, prev); }
  catch (e) { errors.push(`Saison dernière : ${e.message}`); data.prevSeason = (prev && prev.prevSeason) || null; }

  try { data.preds = await addPreds(data, prev, now, log, 'rugby'); }
  catch (e) { errors.push(`Bilan : ${e.message}`); data.preds = (prev && prev.preds) || {}; }

  try { ({ ai: data.ai, quota: data.aiQuota } = await addAi(data, prev, now, log, errors, { sport: 'rugby' })); }
  catch (e) { errors.push(`Analyse IA : ${e.message}`); data.ai = (prev && prev.ai) || {}; data.aiQuota = prev && prev.aiQuota; }

  await mkdir(OUT_DIR, { recursive: true });
  const json = JSON.stringify(data);
  await writeFile(new URL('rugby.json', OUT_DIR), json);
  await writeFile(new URL('rugby.js', OUT_DIR), `window.App=window.App||{};App.rugbyData=${json};\n`);
  log(`Écrit data/rugby.json (${matches.length} matchs, ${Object.keys(teams).length} équipes, ${data.books.length} bookmakers).`);
  if (errors.length) log('Avertissements :', errors.join(' | '));
}

main().catch(e => { console.error(e); process.exit(1); });
