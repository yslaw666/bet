#!/usr/bin/env node
// Récupère les matchs (football-data.org) et les cotes (The Odds API), puis écrit
// data/football.json et data/football.js, lus par le site.
//
// Lancé automatiquement par GitHub Actions (.github/workflows/update.yml).
// En local :  FOOTBALL_DATA_KEY=xxx ODDS_API_KEY=yyy node scripts/fetch-data.mjs
//
// Variables :
//   FOOTBALL_DATA_KEY   clé football-data.org (obligatoire)
//   ODDS_API_KEY        clé The Odds API (facultative : sans elle, pas de cotes)
//   ODDS_REGIONS        régions de bookmakers The Odds API (défaut : eu)
//   ODDS_EVERY_HOURS    délai minimal entre deux relevés de cotes d'un championnat (défaut : 12)
//   DOWNLOAD_CRESTS     1 = télécharger les logos dans data/crests/ (pour une copie hors ligne du site)
//   PREVIOUS_DATA_URL   adresse du football.json déjà publié, pour garder les cotes entre deux passages

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { addAi } from './ai.mjs';
import { addPreds } from './preds.mjs';
import { addGoalLog } from './goal-log.mjs';

const FD_KEY = process.env.FOOTBALL_DATA_KEY;
const ODDS_KEY = process.env.ODDS_API_KEY;
const ODDS_REGIONS = process.env.ODDS_REGIONS || 'eu';
const ODDS_MARKETS = 'h2h,totals';
const ODDS_EVERY_MS = Number(process.env.ODDS_EVERY_HOURS || 12) * 3600e3;
const DOWNLOAD_CRESTS = process.env.DOWNLOAD_CRESTS === '1';
const ODDS_RESERVE = 20; // crédits The Odds API qu'on ne dépense jamais
const ODDS_LOW = 150;
const PROPS_MARKETS = 'btts,player_goal_scorer_anytime';
const PROPS_PER_DAY = Number(process.env.PROPS_PER_DAY || 3); // matchs par jour avec cotes buteurs
const SCORERS_EVERY_MS = 6 * 3600e3;    // en dessous, on relève les cotes deux fois moins souvent
const PREVIOUS_URL = process.env.PREVIOUS_DATA_URL;
const OUT_DIR = new URL('../data/', import.meta.url);

// Les 5 grands championnats et la Ligue des champions. fd = code football-data.org, odds = clé The Odds API.
// (Ligue 2 et Ligue Europa ne sont pas dans l'offre gratuite de football-data.org.)
const LEAGUES = [
  { id: 'fr1', fd: 'FL1', odds: 'soccer_france_ligue_one', name: 'Ligue 1', country: 'France' },
  { id: 'en1', fd: 'PL', odds: 'soccer_epl', name: 'Premier League', country: 'Angleterre' },
  { id: 'es1', fd: 'PD', odds: 'soccer_spain_la_liga', name: 'Liga', country: 'Espagne' },
  { id: 'it1', fd: 'SA', odds: 'soccer_italy_serie_a', name: 'Serie A', country: 'Italie' },
  { id: 'de1', fd: 'BL1', odds: 'soccer_germany_bundesliga', name: 'Bundesliga', country: 'Allemagne' },
  { id: 'en2', fd: 'ELC', odds: 'soccer_efl_champ', slow: true, name: 'Championship', country: 'Angleterre' },
  { id: 'nl1', fd: 'DED', odds: 'soccer_netherlands_eredivisie', slow: true, name: 'Eredivisie', country: 'Pays-Bas' },
  { id: 'pt1', fd: 'PPL', odds: 'soccer_portugal_primeira_liga', slow: true, name: 'Liga Portugal', country: 'Portugal' },
  // En dernier : un club déjà vu dans son championnat y reste rattaché.
  { id: 'cl', fd: 'CL', odds: 'soccer_uefa_champs_league', name: 'Ligue des champions', country: 'Europe', cup: true },
];

const STATUS = {
  SCHEDULED: 'upcoming', TIMED: 'upcoming',
  IN_PLAY: 'live', LIVE: 'live', PAUSED: 'ht',
  FINISHED: 'ft', AWARDED: 'ft',
  POSTPONED: 'off', SUSPENDED: 'off', CANCELLED: 'off',
};

const log = (...a) => console.log(...a);
const errors = [];

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers });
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
  } catch { /* première publication : rien à reprendre */ }
  try { return JSON.parse(await readFile(new URL('football.json', OUT_DIR), 'utf8')); } catch { return null; }
}

// ---------- Matchs : football-data.org ----------
// L'offre gratuite autorise 10 appels par minute : on attend quand le quota de la minute est épuisé.
let fdLeft = 10, fdReset = 60;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fdGet(path) {
  if (fdLeft <= 0) { log(`  pause ${fdReset + 1} s (quota football-data.org)`); await sleep((fdReset + 1) * 1000); }
  let res;
  try {
    res = await getJson('https://api.football-data.org/v4/' + path, { 'X-Auth-Token': FD_KEY });
  } catch (e) {
    if (!/^429/.test(e.message)) throw e;
    log('  pause 61 s (quota football-data.org)');
    await sleep(61000);
    res = await getJson('https://api.football-data.org/v4/' + path, { 'X-Auth-Token': FD_KEY });
  }
  const left = Number(res.headers.get('x-requests-available-minute'));
  const reset = Number(res.headers.get('x-requestcounter-reset'));
  if (Number.isFinite(left)) fdLeft = left;
  if (Number.isFinite(reset)) fdReset = reset;
  return res;
}

async function fetchLeague(L, teams) {
  const { body } = await fdGet(`competitions/${L.fd}/matches`);
  const first = (body.matches || [])[0];
  if (first && first.competition && first.competition.emblem) L.emblem = first.competition.emblem;
  const matches = [];
  for (const m of body.matches || []) {
    if (!m.homeTeam || !m.homeTeam.id || !m.awayTeam || !m.awayTeam.id) continue; // équipes pas encore connues
    for (const t of [m.homeTeam, m.awayTeam]) {
      if (L.cup && teams['fd' + t.id]) continue;
      teams['fd' + t.id] = {
        id: 'fd' + t.id, name: t.shortName || t.name, full: t.name,
        short: t.tla || (t.shortName || t.name).slice(0, 3).toUpperCase(), crest: t.crest || null, league: L.id,
      };
    }
    // Les paris se jouent sur 90 minutes : sans la prolongation ni les tirs au but.
    const sc = m.score || {};
    const ft = (sc.duration && sc.duration !== 'REGULAR' && sc.regularTime) || sc.fullTime || {};
    const out = {
      id: 'fd' + m.id, league: L.id, round: m.matchday || null,
      home: 'fd' + m.homeTeam.id, away: 'fd' + m.awayTeam.id,
      kickoff: Date.parse(m.utcDate), status: STATUS[m.status] || 'upcoming',
      fh: ft.home ?? null, fa: ft.away ?? null,
    };
    if (m.stage && m.stage !== 'REGULAR_SEASON') out.stage = m.stage;
    if (m.minute) out.minute = Number(m.minute) || undefined;
    matches.push(out);
  }
  return matches;
}

// ---------- Saison dernière ----------
// Résultats de la saison passée des 5 championnats : point de départ du modèle. Relevés une fois par saison.
async function fetchPrevSeason(now, prev) {
  const d = new Date(now);
  const y = (d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1) - 1;
  const want = LEAGUES.filter(l => !l.cup).map(l => l.id);
  if (prev && prev.prevSeason && prev.prevSeason.y === y && want.every(id => prev.prevSeason.list.some(m => m.league === id))) return prev.prevSeason;
  const list = [];
  for (const L of LEAGUES.filter(l => !l.cup)) {
    const { body } = await fdGet(`competitions/${L.fd}/matches?season=${y}`);
    for (const m of body.matches || []) {
      const ft = m.score && m.score.fullTime;
      if (m.status !== 'FINISHED' || !ft || ft.home == null || !m.homeTeam.id || !m.awayTeam.id) continue;
      list.push({ league: L.id, home: 'fd' + m.homeTeam.id, away: 'fd' + m.awayTeam.id, fh: ft.home, fa: ft.away, kickoff: Date.parse(m.utcDate) });
    }
  }
  log(`Saison dernière : ${list.length} résultats relevés`);
  return { y, list };
}

// ---------- Buteurs : football-data.org ----------
// Tous les buteurs de la saison d'une compétition : buts, passes décisives, penalties, matchs joués.
async function fetchScorers(L) {
  const { body } = await fdGet(`competitions/${L.fd}/scorers?limit=400`);
  return (body.scorers || []).filter(x => x.player && x.team && x.goals > 0).map(x => ({
    team: 'fd' + x.team.id, name: x.player.name, dob: x.player.dateOfBirth || null, g: x.goals, a: x.assists || 0, pen: x.penalties || 0, pm: x.playedMatches || 0,
  }));
}

// ---------- Photos des joueurs : TheSportsDB ----------
// Clé de test gratuite (nombre de recherches par minute limité) : on cherche quelques joueurs à chaque passage
// et on garde les résultats. Un joueur introuvable est recherché de nouveau au bout de 7 jours.
const PHOTOS_PER_RUN = Number(process.env.PHOTOS_PER_RUN ?? 20);
const PHOTO_RETRY_MS = 7 * 864e5;
async function findPhoto(p, team) {
  const url = `https://www.thesportsdb.com/api/v1/json/123/searchplayers.php?p=${encodeURIComponent(p.name)}`;
  const { body } = await getJson(url);
  const found = ((body && body.player) || []).filter(x => x.strSport === 'Soccer');
  const best = found.find(x => p.dob && x.dateBorn === p.dob) ||
    found.find(x => x.strTeam && teamScore(team, x.strTeam) >= 0.5) ||
    (found.length === 1 && !p.dob ? found[0] : null);
  const img = best && (best.strCutout || best.strThumb);
  return img ? img + '/small' : null;
}
async function updatePhotos(scorers, teams, old, now, soon = new Set()) {
  const photos = { ...old };
  const key = p => p.name + '|' + (p.dob || '');
  // Les joueurs affichés d'abord : les 6 meilleurs buteurs de chaque équipe.
  const todo = [];
  for (const [id, x] of Object.entries(scorers)) {
    x.list.slice(0, 6).forEach((p, i) => {
      const o = photos[key(p)];
      if (!o || (!o.url && now - o.t > PHOTO_RETRY_MS)) todo.push({ p, team: teams[id], rank: i, id });
    });
  }
  // Les clubs qui jouent dans les 3 jours d'abord (leurs buteurs peuvent être conseillés), puis les meilleurs buteurs.
  todo.sort((a, b) => (soon.has(b.id) ? 1 : 0) - (soon.has(a.id) ? 1 : 0) || a.rank - b.rank || b.p.g - a.p.g);
  let n = 0;
  let blocked = 0;
  for (const { p, team } of todo.slice(0, PHOTOS_PER_RUN)) {
    try {
      photos[key(p)] = { url: await findPhoto(p, team), t: now };
      n++;
    } catch (e) {
      // Trop de recherches : on attend une minute, puis on reprend (deux blocages : on s'arrête là).
      if (/^429/.test(e.message) && ++blocked < 3) { log('  pause 65 s (quota TheSportsDB)'); await sleep(65000); continue; }
      log(`  photo non trouvée (${p.name}) : ${e.message.slice(0, 60)}`);
      if (/^429/.test(e.message)) break;
    }
    await sleep(4000);
  }
  log(`Photos : ${n} joueurs cherchés, ${Object.values(photos).filter(x => x.url).length} photos connues, ${Math.max(0, todo.length - n)} restants`);
  return photos;
}

// ---------- Cotes : The Odds API ----------
const STOP = new Set(['fc', 'cf', 'afc', 'ac', 'as', 'sc', 'rc', 'ogc', 'osc', 'ssc', 'us', 'sd', 'ud', 'cd', 'rcd', 'ca',
  'club', 'de', 'del', 'la', 'le', 'les', 'du', 'and', 'the', 'football', 'futbol', 'calcio', 'sporting', 'stade', 'olympique',
  'association', 'hotspur', 'albion', 'wanderers', 'balompie']);
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
function tokens(s) {
  const all = norm(s).split(' ').filter(Boolean);
  const kept = all.filter(w => !STOP.has(w));
  return new Set(kept.length ? kept : all);
}
function commonPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  if (!inter) {
    // « Man » / « Manchester », « Rennais » / « Rennes » : début de mot commun
    for (const w of A) for (const v of B) {
      if (w.length >= 3 && v.length >= 3 && (w.startsWith(v) || v.startsWith(w) || commonPrefix(w, v) >= 4)) inter += 0.5;
    }
  }
  return inter / Math.min(A.size, B.size);
}
const teamScore = (t, name) => Math.max(similarity(t.name, name), similarity(t.full || t.name, name));

// Associe chaque événement de cotes à un match : même championnat, coup d'envoi à 3 h près, noms proches.
function attachOdds(events, matches, teams, books) {
  let linked = 0;
  for (const ev of events) {
    const t = Date.parse(ev.commence_time);
    let best = null;
    for (const m of matches) {
      if (Math.abs(m.kickoff - t) > 3 * 3600e3) continue;
      const sc = teamScore(teams[m.home], ev.home_team) + teamScore(teams[m.away], ev.away_team);
      if (!best || sc > best.sc) best = { m, sc };
    }
    if (!best || best.sc < 0.5) { log(`  cotes non rattachées : ${ev.home_team} – ${ev.away_team}`); continue; }
    const odds = {};
    for (const bk of ev.bookmakers || []) {
      const o = {};
      for (const mk of bk.markets || []) {
        if (mk.key === 'h2h') {
          for (const x of mk.outcomes) {
            if (x.name === ev.home_team) o['1'] = x.price;
            else if (x.name === ev.away_team) o['2'] = x.price;
            else if (x.name === 'Draw') o.X = x.price;
          }
        } else if (mk.key === 'totals') {
          // Ligne principale 2,5, et les autres lignes quand le bookmaker en donne (O15, U35…).
          for (const x of mk.outcomes) {
            if (!Number.isFinite(x.point) || x.point % 1 !== 0.5 || x.point > 5.5) continue;
            const k = (x.name === 'Over' ? 'O' : x.name === 'Under' ? 'U' : '') + String(x.point).replace('.', '');
            if (k.length > 1) o[k] = x.price;
          }
        }
      }
      if (Object.keys(o).length) {
        odds[bk.key] = o;
        books[bk.key] = bk.title;
      }
    }
    if (Object.keys(odds).length) { best.m.odds = odds; best.m.oddsEv = ev.id; linked++; }
  }
  return linked;
}

async function fetchOdds(L) {
  const url = `https://api.the-odds-api.com/v4/sports/${L.odds}/odds/?apiKey=${encodeURIComponent(ODDS_KEY)}` +
    `&regions=${encodeURIComponent(ODDS_REGIONS)}&markets=${ODDS_MARKETS}&oddsFormat=decimal&dateFormat=iso`;
  const { body, headers } = await getJson(url);
  return { events: body || [], remaining: Number(headers.get('x-requests-remaining')) };
}

// Cotes d'un match : buteurs (« marque à tout moment ») et les deux équipes marquent.
async function fetchProps(L, evId) {
  const url = `https://api.the-odds-api.com/v4/sports/${L.odds}/events/${encodeURIComponent(evId)}/odds?apiKey=${encodeURIComponent(ODDS_KEY)}` +
    `&regions=${encodeURIComponent(ODDS_REGIONS)}&markets=${PROPS_MARKETS}&oddsFormat=decimal&dateFormat=iso`;
  const { body, headers } = await getJson(url);
  return { event: body || {}, remaining: Number(headers.get('x-requests-remaining')) };
}
// { at, btts: { bookmaker: [oui, non] }, sc: { joueur: { bookmaker: cote } } }
function parseProps(ev, books) {
  const out = { at: Date.now(), btts: {}, sc: {}, bn: {} };
  for (const bk of ev.bookmakers || []) {
    out.bn[bk.key] = bk.title;
    for (const mk of bk.markets || []) {
      if (mk.key === 'btts') {
        const y = mk.outcomes.find(x => x.name === 'Yes'), n = mk.outcomes.find(x => x.name === 'No');
        if (y && n) { out.btts[bk.key] = [y.price, n.price]; books[bk.key] = bk.title; }
      } else if (mk.key === 'player_goal_scorer_anytime') {
        for (const x of mk.outcomes) {
          const name = x.description || x.name;
          if (!name || (x.description && x.name !== 'Yes')) continue;
          (out.sc[name] || (out.sc[name] = {}))[bk.key] = x.price;
          books[bk.key] = bk.title;
        }
      }
    }
  }
  return out;
}

// ---------- Logos ----------
// Copie locale des logos (data/crests/), pour un site qui fonctionne sans accès à crests.football-data.org.
async function downloadCrests(data) {
  const dir = new URL('crests/', OUT_DIR);
  await mkdir(dir, { recursive: true });
  const items = [...Object.values(data.teams), ...data.leagues.map(l => ({ crest: l.emblem, set: u => { l.emblem = u; } }))];
  for (const x of Object.values(data.scorers || {})) {
    for (const p of x.list) if (p.photo) items.push({ crest: p.photo, set: u => { p.photo = u; }, photo: true });
  }
  let ok = 0;
  for (const it of items) {
    const url = it.crest;
    if (!url || !/^https:\/\//.test(url)) continue;
    // Photo : « …/abc123.png/small » devient « p-abc123.png ».
    const name = (it.photo ? 'p-' + url.split('/').slice(-2, -1)[0] : url.split('/').pop()).replace(/[^A-Za-z0-9._-]/g, '');
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      await writeFile(new URL(name, dir), Buffer.from(await res.arrayBuffer()));
      const local = 'data/crests/' + name;
      if (it.set) it.set(local); else it.crest = local;
      ok++;
    } catch (e) {
      log(`  logo non téléchargé : ${url} (${e.message})`);
    }
  }
  log(`Logos téléchargés : ${ok}/${items.length}`);
}

// ---------- Programme principal ----------
async function main() {
  if (!FD_KEY) {
    console.error('FOOTBALL_DATA_KEY manquante : ajoute la clé football-data.org (voir README).');
    process.exit(1);
  }
  const prev = await loadPrevious();
  const prevMatches = new Map((prev && prev.matches || []).map(m => [m.id, m]));
  const now = Date.now();

  const teams = {}, matches = [];
  const leaguesOk = new Set();
  // Anomalies des sources (corrigées) : gardées 24 h pour le bandeau du site.
  const alerts = ((prev && prev.alerts) || []).filter(a => now - a.at < 864e5);
  for (const L of LEAGUES) {
    try {
      const ms = await fetchLeague(L, teams);
      // football-data.org remet parfois « à venir » un match commencé ou fini : on garde alors ce qu'on savait.
      for (const m of ms) {
        const old = prevMatches.get(m.id);
        if (m.status === 'upcoming' && m.kickoff < now && old && old.status !== 'upcoming' && old.status !== 'off') {
          m.status = old.status; m.fh = old.fh; m.fa = old.fa; if (old.minute) m.minute = old.minute;
          alerts.push({ at: now, msg: `${L.name} : match ${m.id} remis « à venir » par football-data.org, dernier score gardé` });
        }
      }
      const before = prev ? prev.matches.filter(x => x.league === L.id).length : 0;
      if (before > 20 && ms.length < 0.8 * before) alerts.push({ at: now, msg: `${L.name} : ${ms.length} matchs reçus au lieu de ${before}` });
      matches.push(...ms);
      leaguesOk.add(L.id);
      log(`${L.name} : ${ms.length} matchs`);
    } catch (e) {
      errors.push(`${L.name} (matchs) : ${e.message}`);
      log(`${L.name} : erreur ${e.message}`);
      // On garde les données précédentes de ce championnat.
      if (prev) {
        for (const m of prev.matches) if (m.league === L.id) matches.push(m);
        for (const id in prev.teams) if (prev.teams[id].league === L.id && !teams[id]) teams[id] = prev.teams[id];
      }
    }
  }
  if (!matches.length) {
    console.error('Aucun match récupéré :', errors.join(' | '));
    process.exit(1);
  }

  // Buteurs : relevés toutes les 6 h (ils ne changent qu'après chaque journée), sinon on garde les précédents.
  // Pour chaque club, on garde ceux de son championnat (ou de la coupe s'il n'est que là).
  const scorersFetched = { ...(prev && prev.scorersFetched) };
  const prevScorers = {};
  for (const [team, x] of Object.entries((prev && prev.scorers) || {})) {
    for (const pl of x.list) (prevScorers[x.league] || (prevScorers[x.league] = [])).push({ team, ...pl });
  }
  const scorerLists = {};
  for (const L of LEAGUES) {
    if (!leaguesOk.has(L.id)) continue;
    if (scorersFetched[L.id] && now - scorersFetched[L.id] < SCORERS_EVERY_MS && prevScorers[L.id]) { scorerLists[L.id] = prevScorers[L.id]; continue; }
    try {
      scorerLists[L.id] = await fetchScorers(L);
      scorersFetched[L.id] = now;
      log(`${L.name} : ${scorerLists[L.id].length} buteurs`);
    } catch (e) {
      errors.push(`${L.name} (buteurs) : ${e.message}`);
      if (prevScorers[L.id]) scorerLists[L.id] = prevScorers[L.id];
    }
  }
  const scorers = {};
  for (const [lid, list] of Object.entries(scorerLists)) {
    for (const x of list) {
      const t = teams[x.team];
      if (!t || (t.league !== lid && t.league !== undefined && scorerLists[t.league])) continue;
      (scorers[x.team] || (scorers[x.team] = { league: lid, list: [] })).list.push({ name: x.name, dob: x.dob, g: x.g, a: x.a, pen: x.pen, pm: x.pm });
    }
  }
  for (const id in scorers) scorers[id].list.sort((a, b) => b.g - a.g || b.a - a.a);
  // Photos déjà trouvées : fichier de départ du dépôt (scripts/photos-seed.json), puis relevés précédents.
  let seed = {};
  try { seed = JSON.parse(await readFile(new URL('./photos-seed.json', import.meta.url), 'utf8')); } catch { /* pas de fichier */ }
  const known = { ...seed };
  for (const [k, v] of Object.entries((prev && prev.photos) || {})) if (v.url || !known[k]) known[k] = v;
  const soon = new Set(matches.filter(m => m.status === 'upcoming' && m.kickoff > now && m.kickoff - now < 3 * 864e5).flatMap(m => [m.home, m.away]));
  const photos = await updatePhotos(scorers, teams, known, now, soon);
  for (const x of Object.values(scorers)) {
    for (const p of x.list) { const ph = photos[p.name + '|' + (p.dob || '')]; if (ph && ph.url) p.photo = ph.url; }
  }

  // Cotes : on reprend celles déjà relevées, puis on rafraîchit si c'est le moment.
  const books = { ...(prev && prev.bookNames) };
  for (const m of matches) {
    const old = prevMatches.get(m.id);
    if (old && old.odds && !m.odds) m.odds = old.odds;
    if (old && old.oddsEv && !m.oddsEv) m.oddsEv = old.oddsEv;
    if (old && old.props && !m.props) m.props = old.props;
  }
  const oddsFetched = { ...(prev && prev.oddsFetched) };
  let remaining = prev ? prev.oddsRemaining ?? null : null; // crédits The Odds API restants
  let propsDay = (prev && prev.propsDay) || null;
  if (ODDS_KEY) {
    for (const L of LEAGUES) {
      if (!leaguesOk.has(L.id) || !L.odds) continue;
      const soon = matches.some(m => m.league === L.id && m.status === 'upcoming' && m.kickoff > now && m.kickoff < now + 3 * 864e5);
      // slow : une fois par jour seulement (crédits The Odds API limités).
      const every = (remaining != null && remaining < ODDS_LOW ? 2 : 1) * (L.slow ? 2 : 1) * ODDS_EVERY_MS;
      const due = !oddsFetched[L.id] || now - oddsFetched[L.id] >= every;
      if (!soon || !due) { log(`${L.name} : cotes non relevées (${!soon ? 'pas de match dans les 3 jours' : 'relevé récent'})`); continue; }
      if (remaining != null && remaining < ODDS_RESERVE) {
        log(`${L.name} : cotes non relevées (crédits The Odds API presque épuisés)`);
        continue;
      }
      try {
        const res = await fetchOdds(L);
        const leagueMatches = matches.filter(m => m.league === L.id && m.status === 'upcoming');
        const linked = attachOdds(res.events, leagueMatches, teams, books);
        oddsFetched[L.id] = now;
        if (Number.isFinite(res.remaining)) remaining = res.remaining;
        log(`${L.name} : cotes de ${linked}/${res.events.length} matchs (crédits restants : ${remaining})`);
      } catch (e) {
        errors.push(`${L.name} (cotes) : ${e.message}`);
        log(`${L.name} : erreur cotes ${e.message}`);
      }
    }
    // Cotes des buteurs et de « les deux équipes marquent » : une requête par match (2 crédits),
    // seulement pour quelques matchs par jour, les plus proches, quand il reste assez de crédits.
    const day = Math.floor(now / 864e5);
    const pd = prev && prev.propsDay && prev.propsDay.day === day ? { ...prev.propsDay } : { day, n: 0 };
    const cand = matches.filter(m => m.status === 'upcoming' && m.oddsEv && !m.props && m.kickoff > now && m.kickoff - now < 30 * 3600e3)
      .sort((a, b) => a.kickoff - b.kickoff);
    for (const m of cand) {
      if (pd.n >= PROPS_PER_DAY || (remaining != null && remaining < ODDS_LOW)) break;
      const L = LEAGUES.find(l => l.id === m.league);
      if (!L || !L.odds) continue;
      try {
        const res = await fetchProps(L, m.oddsEv);
        m.props = parseProps(res.event, books);
        pd.n++;
        if (Number.isFinite(res.remaining)) remaining = res.remaining;
        log(`Cotes buteurs : ${teams[m.home].name} – ${teams[m.away].name}, ${Object.keys(m.props.sc).length} joueurs (crédits restants : ${remaining})`);
      } catch (e) { errors.push(`Cotes buteurs : ${e.message}`); break; }
    }
    propsDay = pd;
  } else {
    log('ODDS_API_KEY absente : pas de nouvelles cotes.');
  }

  const lastOdds = Math.max(0, ...Object.values(oddsFetched));
  const data = {
    demo: false,
    updated: now,
    alerts,
    oddsUpdated: lastOdds || null,
    oddsFetched,
    oddsRemaining: remaining,
    propsDay,
    errors,
    leagues: LEAGUES.map(({ id, name, country, emblem, cup }) => ({ id, name, country, emblem: emblem || null, ...(cup ? { cup } : {}) })),
    teams,
    matches,
    scorers,
    scorersFetched,
    photos,
    bookNames: books,
    books: Object.entries(books).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };

  // Pronostics enregistrés avant chaque match, pour la page Bilan (voir scripts/preds.mjs).
  try { data.prevSeason = await fetchPrevSeason(now, prev); }
  catch (e) { errors.push(`Saison dernière : ${e.message}`); data.prevSeason = (prev && prev.prevSeason) || null; }

  // Buteurs des face-à-face (ESPN) : qui marque souvent contre l'adversaire (voir scripts/goal-log.mjs).
  // Avant les pronostics : les paris à repérer enregistrés s'en servent.
  try { ({ goalLog: data.goalLog, vs: data.vs, scored: data.scored } = await addGoalLog(data, prev, now, log)); }
  catch (e) { errors.push(`Buteurs ESPN : ${e.message}`); data.goalLog = prev && prev.goalLog; data.vs = (prev && prev.vs) || {}; data.scored = (prev && prev.scored) || {}; }

  try { data.preds = await addPreds(data, prev, now, log); }
  catch (e) { errors.push(`Bilan : ${e.message}`); data.preds = (prev && prev.preds) || {}; }

  // Analyses IA des prochains matchs (voir scripts/ai.mjs).
  try { ({ ai: data.ai, quota: data.aiQuota } = await addAi(data, prev, now, log, errors)); }
  catch (e) { errors.push(`Analyse IA : ${e.message}`); data.ai = (prev && prev.ai) || {}; data.aiQuota = prev && prev.aiQuota; }

  await mkdir(OUT_DIR, { recursive: true });
  if (DOWNLOAD_CRESTS) await downloadCrests(data);
  const json = JSON.stringify(data);
  await writeFile(new URL('football.json', OUT_DIR), json);
  // Le site n'a pas besoin du relevé complet des buteurs (gardé dans football.json pour le passage suivant).
  const { goalLog, ...site } = data;
  await writeFile(new URL('football.js', OUT_DIR), `window.App=window.App||{};App.footballData=${JSON.stringify(site)};\n`);
  log(`Écrit data/football.json (${matches.length} matchs, ${Object.keys(teams).length} équipes, ${data.books.length} bookmakers).`);
  if (errors.length) log('Avertissements :', errors.join(' | '));
}

main().catch(e => { console.error(e); process.exit(1); });
