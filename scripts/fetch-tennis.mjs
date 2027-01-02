#!/usr/bin/env node
// Tennis : récupère les saisons ATP et WTA chez ESPN (gratuit, sans clé), calcule les notes Elo (générale et par
// surface), les profils de jeu, les bilans par type de court et les pronostics, puis écrit data/tennis.json
// et data/tennis.js, lus par le site.
//
// Lancé par GitHub Actions (.github/workflows/update.yml). En local :  node scripts/fetch-tennis.mjs
// Variables : PREVIOUS_TENNIS_URL (tennis.json déjà publié, pour garder les pronostics d'avant-match).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fetchSeason, parseSeason, roundFr, surfaceFr } from './tennis-espn.mjs';
import * as TM from './tennis-model.mjs';
import { addSpots } from './preds.mjs';

Object.assign(TM.CFG, { K: 150, SHAPE: 0.4, SURF_W: 0.4 }); // réglages retenus après le backtest sur 2026

const PREVIOUS_URL = process.env.PREVIOUS_TENNIS_URL;
const OUT_DIR = new URL('../data/', import.meta.url);
const PAST_DAYS = 7, NEXT_DAYS = 14;    // matchs affichés sur le site
const BILAN_DAYS = 60;                  // matchs passés gardés pour la page Bilan
const PHOTO_CHECKS = 80;                // photos de joueurs vérifiées par passage
const log = (...a) => console.log(...a);
// Cotes (The Odds API, vainqueur du match) : seulement les tournois qu'elle couvre (surtout Grand Chelem et Masters).
// Crédits partagés avec le foot et le basket : relevé toutes les 6 h au plus, et jamais sous la réserve.
const ODDS_KEY = process.env.ODDS_API_KEY;
const ODDS_EVERY_MS = 6 * 3600e3, ODDS_RESERVE = 80;
const errors = [];
const alerts = [];
const DAY = 864e5;

async function getJson(url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60e3) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return { body: await res.json() };
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 2000 * (i + 1))); }
  }
  throw last;
}

async function loadPrevious() {
  try {
    if (PREVIOUS_URL) {
      const r = await fetch(PREVIOUS_URL + '?v=' + Date.now());
      if (r.ok) return await r.json();
    }
  } catch { /* première publication */ }
  try { return JSON.parse(await readFile(new URL('tennis.json', OUT_DIR), 'utf8')); } catch { return null; }
}

const r3 = x => Math.round(x * 1000) / 1000;
const setsWon = m => {
  let h = 0, a = 0;
  m.sets.forEach((s, i) => {
    const last = i === m.sets.length - 1;
    if (s[0] > s[1]) h++; else if (s[1] > s[0]) a++;
    // Dernier set inachevé (abandon) : on ne le compte pas.
    else if (last) { /* rien */ }
  });
  if (m.end === 'ret' && m.sets.length) {
    const s = m.sets[m.sets.length - 1];
    const done = (Math.max(s[0], s[1]) >= 6 && Math.abs(s[0] - s[1]) >= 2) || Math.max(s[0], s[1]) === 7;
    if (!done) { if (s[0] > s[1]) h--; else if (s[1] > s[0]) a--; }
  }
  return [Math.max(0, h), Math.max(0, a)];
};
const scoreText = (m, forH = true) => m.sets.map(s => (forH ? `${s[0]}-${s[1]}` : `${s[1]}-${s[0]}`)).join(' ') + (m.end === 'ret' ? ' ab.' : m.end === 'wo' ? ' forfait' : '');

// Profils de jeu (définis par le site, à partir des seuls scores) : le profil principal, puis des traits.
function profileOf(p, tourTop) {
  const sp = { clay: p.s.clay, grass: p.s.grass, hard: p.s.hard };
  const dev = k => (sp[k].n >= 8 ? sp[k].elo - p.elo : 0);
  const tb = p.tbN >= 12 ? p.tbW / p.tbN : null;
  const tbRate = p.setsN >= 30 ? p.tbN / p.setsN : null;
  const dec = p.decN >= 6 ? p.decW / p.decN : null;
  let main;
  if (tourTop.has(p.id)) main = 'elite';
  else if (dev('clay') >= 60 && dev('clay') > dev('grass')) main = 'clay';
  else if ((dev('grass') >= 50 || dev('hard') >= 50) && dev('clay') < 0) main = 'fast';
  else if (tbRate != null && tbRate >= 0.2) main = 'serve';
  else if (dec != null && dec >= 0.6 && p.decN >= 10) main = 'fighter';
  else main = 'solid';
  const tags = [];
  if (tb != null && tb >= 0.62) tags.push('tbw');
  if (tb != null && tb <= 0.38) tags.push('tbl');
  if (dec != null && dec >= 0.62) tags.push('decw');
  if (dec != null && dec <= 0.38) tags.push('decl');
  if (tbRate != null && tbRate >= 0.2 && main !== 'serve') tags.push('serve');
  return { main, tags, tb: tb == null ? null : r3(tb), tbRate: tbRate == null ? null : r3(tbRate), dec: dec == null ? null : r3(dec) };
}

async function main() {
  const now = Date.now();
  const prev = await loadPrevious();
  const y = new Date(now).getUTCFullYear();
  const years = [y - 2, y - 1, y, y + 1];
  const seen = new Set(), players = {}, tourns = {}, nextEv = [];
  let all = [];
  for (const yr of years) {
    for (const tour of ['atp', 'wta']) {
      try {
        const body = await fetchSeason(tour, yr, getJson);
        const ms = parseSeason(body, seen, players, tourns);
        // Prochains tournois (tableaux pas encore tirés compris), pour annoncer la reprise.
        for (const e of (body && body.events) || []) { const d = Date.parse(e.date); if (d > now && d < now + 21 * DAY && !nextEv.some(x => x.n === e.name)) nextEv.push({ n: e.name, d, tour }); }
        all = all.concat(ms);
        log(`${tour.toUpperCase()} ${yr} : ${ms.length} matchs de simple`);
      } catch (e) {
        // L'année suivante n'existe pas toujours : pas une erreur.
        if (yr <= y) errors.push(`${tour} ${yr} : ${e.message}`);
      }
    }
  }
  if (!all.length) throw new Error('aucun match de tennis reçu');
  all.sort((a, b) => a.d - b.d);
  // Format : ESPN annonce désormais 5 sets partout. En simple, seuls les hommes en Grand Chelem (hors qualifications)
  // jouent en 3 sets gagnants ; le format réel d'un match fini (un 4e ou 5e set) a le dernier mot.
  for (const m of all) {
    const five = tourns[m.lg] && tourns[m.lg].slam && m.tour === 'atp' && !m.q;
    m.bo = five || (m.sets && m.sets.length > 3) ? 5 : 3;
  }

  // Conditions de jeu : la surface, et pour le dur, intérieur ou extérieur.
  // Catégorie d'un tournoi : Grand Chelem, Masters (tableau d'au moins 56 joueurs), Masters de fin d'année, ou ATP/WTA 250-500.
  const mainN = {};
  for (const m of all) if (!m.q) mainN[m.lg] = (mainN[m.lg] || 0) + 1;
  const lvlOf = lg => {
    const t = tourns[lg] || {};
    if (t.slam) return 'slam';
    if (/finals/i.test(t.name || '')) return 'finals';
    if (/olympi/i.test(t.name || '')) return 'jo';
    return (mainN[lg] || 0) >= 55 ? '1000' : '250';
  };
  const cond = m => (m.surf === 'hard' ? (tourns[m.lg] && tourns[m.lg].indoor ? 'hi' : 'ho') : m.surf);

  // ---------- Notes Elo et statistiques par joueur, en rejouant l'historique ----------
  const fin = all.filter(m => m.status === 'ft' && m.w && m.sets.length);
  const stats = new Map();
  const S = id => stats.get(id) || (stats.set(id, {
    id, setsN: 0, tbN: 0, tbW: 0, decN: 0, decW: 0, last: [], season: {}, byCond: { ho: [0, 0], hi: [0, 0], clay: [0, 0], grass: [0, 0] }, byProf: {}, byProfS: {}, byLvl: {}, byRnd: {}, tour: {},
  }), stats.get(id));
  const window0 = now - BILAN_DAYS * DAY;
  const preMatch = new Map(); // pronostic recalculé avant les matchs récents (page Bilan)
  const st = TM.newState();
  // Rythme et retour de pause d'un joueur avant un match (d = date du match).
  const ctxOf = (h, a, d) => {
    const one = id => {
      const l = (stats.get(id) || { last: [] }).last;
      return { c: l.filter(x => x[0] < d && d - x[0] < 14 * DAY).length, r: l.length ? (d - l[l.length - 1][0]) / DAY : 99 };
    };
    const x = one(h), y = one(a);
    return { ca: x.c, cb: y.c, ra: x.r, rb: y.r };
  };
  for (const m of fin) {
    const pr = TM.predict(st, m.h, m.a, m.surf, m.bo, ctxOf(m.h, m.a, m.d));
    if (m.d >= window0 && m.end !== 'wo') preMatch.set(m.id, { p: pr.p, s: pr.s, ra: Math.round(pr.ra.r), rb: Math.round(pr.rb.r) });
    const win = m.w === 'h' ? m.h : m.a, lose = m.w === 'h' ? m.a : m.h;
    TM.update(st, { ...m, a: win, b: lose });
    if (m.end === 'wo') continue;
    const yr = new Date(m.d).getUTCFullYear();
    for (const [id, side] of [[m.h, 0], [m.a, 1]]) {
      const x = S(id);
      const won = id === win;
      const ss = x.season[yr] || (x.season[yr] = { w: 0, l: 0, hard: [0, 0], clay: [0, 0], grass: [0, 0] });
      ss[won ? 'w' : 'l']++; ss[m.surf][won ? 0 : 1]++;
      x.byCond[cond(m)][won ? 0 : 1]++;
      const lv = lvlOf(m.lg);
      (x.byLvl[lv] || (x.byLvl[lv] = [0, 0]))[won ? 0 : 1]++;
      // Bilan par tour (finale, demi-finale…) et niveau de tournoi.
      if (m.rnd && !m.q) { const r = roundFr(m.rnd), b = x.byRnd[r] || (x.byRnd[r] = {}); (b[lv] || (b[lv] = [0, 0]))[won ? 0 : 1]++; }
      // Historique dans chaque tournoi (toutes éditions) : [date, tour, adversaire, gagné, score].
      (x.tour[m.t] || (x.tour[m.t] = [])).push([m.d, m.rnd ? roundFr(m.rnd) : '', side === 0 ? m.a : m.h, won ? 1 : 0, scoreText(m, side === 0)]);
      for (const s of m.sets) {
        if (Math.max(s[0], s[1]) < 6) continue;
        x.setsN++;
        if ((s[0] === 7 && s[1] === 6) || (s[0] === 6 && s[1] === 7)) { x.tbN++; if (s[side] === 7) x.tbW++; }
      }
      const [sh, sa] = setsWon(m);
      const need = m.bo === 5 ? 3 : 2;
      if (sh === need - 1 + (m.w === 'h' ? 1 : 0) && sa === need - 1 + (m.w === 'a' ? 1 : 0) && m.end !== 'ret') { x.decN++; if (won) x.decW++; }
      x.last.push([m.d, side === 0 ? m.a : m.h, won ? 1 : 0, scoreText(m, side === 0), m.lg, m.rnd ? roundFr(m.rnd) : '', m.surf]);
      if (x.last.length > 40) x.last.shift();
    }
  }

  // Classement Elo de chaque circuit : joueurs actifs (un match dans les 120 derniers jours de jeu).
  const lastPlay = new Map();
  for (const m of fin) { lastPlay.set(m.h, m.d); lastPlay.set(m.a, m.d); }
  const lastMatch = fin.length ? fin[fin.length - 1].d : now;
  const rankings = {};
  for (const tour of ['atp', 'wta']) {
    rankings[tour] = [...st.pl.values()]
      .filter(p => players[p.id] && players[p.id].tour === tour && p.n >= 15 && lastMatch - (lastPlay.get(p.id) || 0) < 365 * DAY)
      .sort((a, b) => b.elo - a.elo).slice(0, 150).map(p => p.id);
  }
  const top = new Set([...rankings.atp.slice(0, 10), ...rankings.wta.slice(0, 10)]);
  const prof = {};
  for (const p of st.pl.values()) prof[p.id] = profileOf({ ...p, ...(stats.get(p.id) || {}) }, top);
  // Bilan de chaque joueur contre chaque profil (2 dernières saisons).
  for (const m of fin) {
    if (m.end === 'wo' || m.d < now - 730 * DAY) continue;
    const win = m.w === 'h' ? m.h : m.a, lose = m.w === 'h' ? m.a : m.h;
    const pw = prof[lose] && prof[lose].main, pl = prof[win] && prof[win].main;
    if (pw) { const b = S(win).byProf; (b[pw] || (b[pw] = [0, 0]))[0]++; const c = S(win).byProfS[m.surf] || (S(win).byProfS[m.surf] = {}); (c[pw] || (c[pw] = [0, 0]))[0]++; }
    if (pl) { const b = S(lose).byProf; (b[pl] || (b[pl] = [0, 0]))[1]++; const c = S(lose).byProfS[m.surf] || (S(lose).byProfS[m.surf] = {}); (c[pl] || (c[pl] = [0, 0]))[1]++; }
  }
  // Matrice profil contre profil (taux de victoire du profil de la ligne).
  const matrix = {};
  for (const m of fin) {
    if (m.end === 'wo' || m.d < now - 730 * DAY) continue;
    const win = m.w === 'h' ? m.h : m.a, lose = m.w === 'h' ? m.a : m.h;
    const a = prof[win] && prof[win].main, b = prof[lose] && prof[lose].main;
    if (!a || !b || a === b) continue;
    const r = matrix[a] || (matrix[a] = {}); (r[b] || (r[b] = [0, 0]))[0]++;
    const q = matrix[b] || (matrix[b] = {}); (q[a] || (q[a] = [0, 0]))[1]++;
  }

  // ---------- Matchs affichés ----------
  // Pendant la trêve, on montre quand même les derniers jours de compétition.
  const lastDay = fin.filter(m => m.d < now).reduce((t, m) => Math.max(t, m.d), 0);
  const from = Math.min(now - PAST_DAYS * DAY, lastDay - 3 * DAY), to = now + NEXT_DAYS * DAY;
  const shown = all.filter(m => m.d >= from && m.d < to && m.status !== 'off'
    && !m.tbd && !(m.status === 'upcoming' && (!players[m.h] || !players[m.a])));
  // Pronostics : matchs à venir avec les notes actuelles ; matchs joués avec les notes d'avant le match.
  const oldPreds = (prev && prev.preds) || {};
  const preds = {};
  const fatigue = (id, d) => {
    const x = stats.get(id);
    if (!x) return { m: 0, g: 0 };
    const rec = x.last.filter(l => l[0] < d && d - l[0] < 7 * DAY);
    return { m: rec.length, g: rec.reduce((s, l) => s + l[3].split(' ').reduce((t, set) => { const [a, b] = set.split('-').map(Number); return t + (a || 0) + (b || 0); }, 0), 0) };
  };
  const matches = [];
  const need = new Set();
  for (const m of shown) {
    const [fh, fa] = setsWon(m);
    const pm = preMatch.get(m.id);
    let pr;
    if (m.status === 'upcoming' || m.status === 'live') {
      const ctx = ctxOf(m.h, m.a, m.d);
      const x = TM.predict(st, m.h, m.a, m.surf, m.bo, ctx);
      pr = { p: x.p, elo: r3(x.elo), ctx: [ctx.ca, ctx.cb, Math.round(ctx.ra), Math.round(ctx.rb)], s: x.s, ra: Math.round(x.ra.r), rb: Math.round(x.rb.r), eh: Math.round(x.ra.elo), ea: Math.round(x.rb.elo), sh: Math.round(x.ra.se), sa: Math.round(x.rb.se) };
    } else if (pm) pr = { p: pm.p, s: pm.s, ra: pm.ra, rb: pm.rb };
    matches.push({
      id: m.id, league: m.lg, home: m.h, away: m.a, kickoff: m.d, status: m.status, round: roundFr(m.rnd), q: m.q || undefined,
      bo: m.bo, sets: m.sets, fh: m.status === 'upcoming' ? null : fh, fa: m.status === 'upcoming' ? null : fa, w: m.w || undefined,
      end: m.end, court: m.court || undefined, seed: m.seed && (m.seed[0] || m.seed[1]) ? m.seed : undefined, pr: pr ? { ...pr, p: r3(pr.p), ...(pr.s ? { s: r3(pr.s) } : {}) } : undefined,
      fat: m.status === 'upcoming' ? [fatigue(m.h, m.d), fatigue(m.a, m.d)] : undefined,
      lvl: lvlOf(m.lg),
      // Historique des deux joueurs dans ce tournoi, avant ce match.
      th: [m.h, m.a].map(id => ((stats.get(id) || { tour: {} }).tour[m.t] || []).filter(x => x[0] < m.d).slice(-30).reverse()),
    });
    need.add(m.h); need.add(m.a);
    // Pronostic gardé pour le Bilan : figé au début du match, recalculé (bf) sinon.
    if (oldPreds[m.id] && !oldPreds[m.id].bf && m.status !== 'upcoming') preds[m.id] = oldPreds[m.id];
    else if (pr && pr.p != null) preds[m.id] = { at: now, p: { 1: r3(pr.p), 2: r3(1 - pr.p) }, ...(m.status === 'upcoming' ? {} : { bf: 1 }) };
  }
  // Bilan : on garde aussi les pronostics des matchs plus anciens (60 jours), recalculés.
  const bilan = [];
  for (const m of fin) {
    if (m.d < window0 || m.d >= from || m.end === 'wo') continue;
    const pm = preMatch.get(m.id);
    if (!pm) continue;
    const [fh, fa] = setsWon(m);
    bilan.push({ id: m.id, league: m.lg, home: m.h, away: m.a, kickoff: m.d, status: 'ft', fh, fa, w: m.w, bo: m.bo, q: m.q || undefined, round: roundFr(m.rnd) });
    preds[m.id] = (oldPreds[m.id] && !oldPreds[m.id].bf) ? oldPreds[m.id] : { at: m.d, p: { 1: r3(pm.p), 2: r3(1 - pm.p) }, bf: 1 };
    need.add(m.h); need.add(m.a);
  }
  for (const t of ['atp', 'wta']) for (const id of rankings[t]) need.add(id);

  // Face-à-face des matchs affichés.
  const h2h = {};
  const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  const pairs = new Set(matches.map(m => pairKey(m.home, m.away)));
  for (const m of fin) {
    const k = pairKey(m.h, m.a);
    if (!pairs.has(k)) continue;
    (h2h[k] || (h2h[k] = [])).push([m.d, m.w === 'h' ? m.h : m.a, scoreText(m, m.w === 'h'), m.lg, m.surf, roundFr(m.rnd)]);
  }

  // ---------- Joueurs ----------
  const photos = { ...((prev && prev.photos) || {}) };
  let checks = 0;
  const leagueIds = new Set([...matches, ...bilan].map(m => m.league));
  for (const p of [...need]) {
    for (const l of (stats.get(p) || { last: [] }).last) leagueIds.add(l[4]);
  }
  // ESPN ajoute des photos au fil du temps : un joueur sans photo est revérifié chaque semaine,
  // en commençant par ceux des prochains matchs.
  const photoNo = { ...((prev && prev.photoNo) || {}) }, today = Math.floor(now / DAY);
  const soonIds = new Set(matches.filter(m => m.status === 'upcoming').flatMap(m => [m.home, m.away]));
  const toCheck = [...need].filter(id => photos[id] !== 1 && (photos[id] == null || today - (photoNo[id] || 0) >= 7))
    .sort((a, b) => (soonIds.has(b) ? 1 : 0) - (soonIds.has(a) ? 1 : 0));
  for (const id of toCheck) {
    if (checks >= PHOTO_CHECKS) break;
    checks++;
    try {
      const r = await fetch(`https://a.espncdn.com/i/headshots/tennis/players/full/${id}.png`, { method: 'HEAD', signal: AbortSignal.timeout(10e3) });
      photos[id] = r.ok ? 1 : 0;
      if (r.ok) delete photoNo[id]; else photoNo[id] = today;
    } catch { /* on réessaiera */ }
  }
  // Sans photo ESPN : on cherche le joueur sur TheSportsDB (joueurs des prochains matchs, quelques-uns par passage,
  // chacun au plus une fois par mois).
  const tsdbPh = { ...((prev && prev.tsdbPh) || {}) };
  let tsdbN = 0;
  for (const id of soonIds) {
    if (tsdbN >= 12 || photos[id] !== 0 || !players[id]) continue;
    const c = tsdbPh[id];
    if (c && (c[0] || today - c[1] < 30)) continue;
    tsdbN++;
    try {
      const r = await fetch(`https://www.thesportsdb.com/api/v1/json/123/searchplayers.php?p=${encodeURIComponent(players[id].name)}`, { signal: AbortSignal.timeout(10e3) });
      const j = r.ok ? await r.json() : null;
      const pl = ((j && (j.player || j.players)) || []).find(x => /tennis/i.test(x.strSport || '') && samePl(x.strPlayer, players[id].name));
      const img = pl && (pl.strCutout || pl.strThumb || pl.strRender);
      tsdbPh[id] = [img || '', today];
    } catch { /* on réessaiera */ }
    await new Promise(res => setTimeout(res, 1500));
  }
  const teams = {};
  for (const id of need) {
    const p = players[id];
    if (!p) continue;
    const e = st.pl.get(id);
    const x = stats.get(id) || { last: [], season: {}, byCond: {}, byProf: {}, byProfS: {}, byLvl: {}, byRnd: {} };
    const rk = rankings[p.tour].indexOf(id);
    teams[id] = {
      ...p,
      crest: photos[id] ? `https://a.espncdn.com/i/headshots/tennis/players/full/${id}.png` : (tsdbPh[id] && tsdbPh[id][0]) || p.flag || null,
      elo: e ? Math.round(e.elo) : null,
      es: e ? { hard: Math.round(e.s.hard.elo), clay: Math.round(e.s.clay.elo), grass: Math.round(e.s.grass.elo), n: [e.s.hard.n, e.s.clay.n, e.s.grass.n] } : null,
      rank: rk >= 0 ? rk + 1 : null, n: e ? e.n : 0, lastPlay: lastPlay.get(id) || null,
      prof: prof[id] || null,
      season: x.season[y] || x.season[y - 1] ? { y: x.season[y] ? y : y - 1, ...(x.season[y] || x.season[y - 1]) } : null,
      byCond: x.byCond, byProf: x.byProf, byProfS: x.byProfS, byLvl: x.byLvl, byRnd: x.byRnd,
      last: x.last.slice(-25).reverse(),
    };
  }

  // Noms courts de tous les adversaires cités (derniers matchs, face-à-face).
  const names = {};
  for (const id of Object.keys(teams)) for (const l of teams[id].last) if (!teams[l[1]] && players[l[1]]) names[l[1]] = players[l[1]].name;
  for (const k in h2h) for (const x of h2h[k]) if (!teams[x[1]] && players[x[1]]) names[x[1]] = players[x[1]].name;
  for (const m of matches) for (const l of m.th || []) for (const x of l) if (!teams[x[2]] && players[x[2]]) names[x[2]] = players[x[2]].name;
  // Profil de jeu de chaque adversaire cité (pour « derniers matchs contre ce style »).
  const profOf = {};
  for (const id of new Set([...Object.keys(teams), ...Object.keys(names)])) if (prof[id]) profOf[id] = prof[id].main;

  const leagues = [...leagueIds].filter(k => tourns[k]).map(k => {
    const t = tourns[k];
    return { id: k, tour: t.tour, name: t.name, country: t.city, surf: t.surf, surfFr: surfaceFr(t.surf), indoor: t.indoor || undefined, slam: t.slam || undefined, start: t.start, end: t.end };
  }).sort((a, b) => (b.slam ? 1 : 0) - (a.slam ? 1 : 0) || a.tour.localeCompare(b.tour) || a.start - b.start);

  // Contrôle : un match terminé qui redevient « à venir » chez ESPN garde son résultat d'avant.
  if (prev && prev.matches) {
    const before = new Map(prev.matches.map(m => [m.id, m]));
    for (const m of matches) {
      const b = before.get(m.id);
      if (b && b.status === 'ft' && m.status === 'upcoming') {
        Object.assign(m, { status: 'ft', sets: b.sets, fh: b.fh, fa: b.fa, w: b.w });
        alerts.push({ at: now, msg: `Tennis : ${teams[m.home] ? teams[m.home].name : m.home} – ${teams[m.away] ? teams[m.away].name : m.away} revenu « à venir » chez ESPN, résultat gardé` });
      }
    }
    for (const a of prev.alerts || []) if (now - a.at < DAY) alerts.push(a);
  }

  const data = {
    demo: false, sport: 'tennis', updated: now, alerts, errors,
    leagues, teams, names, profOf, matches, bilan, h2h, preds, rankings, matrix, photos, photoNo, tsdbPh,
    nextEvents: nextEv.sort((a, b) => a.d - b.d).slice(0, 8),
    counts: { matches: fin.length, players: st.pl.size },
  };
  try { data.oddsT = await tennisOdds(matches, teams, prev, now); } catch (e) { errors.push(`Cotes tennis : ${e.message}`); }
  // Paris à repérer (sets) : enregistrés avant chaque match, recalculés une fois pour les matchs récents.
  // Ceux déjà calculés sont repris des pronostics précédents.
  for (const id in preds) { const o = oldPreds[id]; if (o && o.sp && !preds[id].sp && preds[id] !== o) { preds[id].sp = o.sp; if (o.spBf) preds[id].spBf = 1; } }
  try { await addSpots(data, prev, now, log, 'tennis'); } catch (e) { errors.push(`Paris à repérer : ${e.message}`); }
  await mkdir(OUT_DIR, { recursive: true });
  const json = JSON.stringify(data);
  await writeFile(new URL('tennis.json', OUT_DIR), json);
  await writeFile(new URL('tennis.js', OUT_DIR), `window.App=window.App||{};App.tennisData=${json};\n`);
  log(`Écrit data/tennis.json : ${matches.length} matchs affichés, ${bilan.length} pour le bilan, ${Object.keys(teams).length} joueurs, ${(json.length / 1024).toFixed(0)} Ko (historique : ${fin.length} matchs).`);
  if (errors.length) log('Avertissements :', errors.join(' | '));
}

main().catch(e => { console.error(e); process.exit(1); });

// Nom de famille simplifié, pour rattacher les joueurs de The Odds API à ceux d'ESPN.
const normName = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim();
const lastOf = x => { const w = normName(x).split(/\s+/).filter(Boolean); return w[w.length - 1] || ''; };
const samePl = (a, b) => { const A = normName(a), B = normName(b); return A === B || (lastOf(a) === lastOf(b) && A[0] === B[0]); };

async function tennisOdds(matches, teams, prev, now) {
  const st = { keys: [], keysAt: 0, fetched: {}, remaining: null, mo: {}, ...((prev && prev.oddsT) || {}) };
  st.fetched = { ...(st.fetched || {}) };
  // Cotes déjà relevées : gardées pour les matchs encore à venir.
  const mo = {};
  for (const m of matches) if (m.status === 'upcoming' && st.mo && st.mo[m.id]) { m.mo = st.mo[m.id]; mo[m.id] = st.mo[m.id]; }
  st.mo = mo;
  if (!ODDS_KEY) { log('ODDS_API_KEY absente : pas de cotes tennis.'); return st; }
  try { const f = JSON.parse(await readFile(new URL('football.json', OUT_DIR), 'utf8')); if (Number.isFinite(f.oddsRemaining)) st.remaining = f.oddsRemaining; } catch { /* pas de foot local */ }
  const q = `apiKey=${encodeURIComponent(ODDS_KEY)}`;
  if (!st.keysAt || now - st.keysAt > 6 * 3600e3) {
    const r = await fetch(`https://api.the-odds-api.com/v4/sports/?${q}`); // gratuit : compétitions ouvertes
    if (!r.ok) throw new Error(`liste ${r.status}`);
    st.keys = (await r.json()).filter(x => /^tennis_/.test(x.key) && x.active && !x.has_outrights).map(x => x.key);
    st.keysAt = now;
    log(`Cotes tennis : tournois couverts ${st.keys.join(', ') || 'aucun en ce moment'}`);
  }
  const up = matches.filter(m => m.status === 'upcoming' && m.kickoff > now && m.kickoff < now + NEXT_DAYS * DAY && teams[m.home] && teams[m.away]);
  if (!up.length) return st;
  for (const key of st.keys) {
    if (st.fetched[key] && now - st.fetched[key] < ODDS_EVERY_MS) continue;
    if (st.remaining != null && st.remaining < ODDS_RESERVE) { log('Cotes tennis : non relevées (crédits gardés pour le football)'); break; }
    const r = await fetch(`https://api.the-odds-api.com/v4/sports/${key}/odds/?${q}&regions=eu&markets=h2h&oddsFormat=decimal&dateFormat=iso`);
    if (!r.ok) { errors.push(`Cotes tennis ${key} : ${r.status}`); continue; }
    const left = Number(r.headers.get('x-requests-remaining')); if (Number.isFinite(left)) st.remaining = left;
    st.fetched[key] = now;
    let n = 0; const events = await r.json();
    for (const ev of events || []) {
      const t = Date.parse(ev.commence_time);
      const m = up.find(x => Math.abs(x.kickoff - t) < 36 * 3600e3 && ((samePl(teams[x.home].name, ev.home_team) && samePl(teams[x.away].name, ev.away_team)) || (samePl(teams[x.home].name, ev.away_team) && samePl(teams[x.away].name, ev.home_team))));
      if (!m) continue;
      // Meilleure cote de chaque joueur, et le bookmaker (les français d'abord à cote égale).
      let bh = null, ba = null;
      for (const b of ev.bookmakers || []) for (const mk of b.markets || []) if (mk.key === 'h2h') for (const o of mk.outcomes || []) {
        const isH = samePl(teams[m.home].name, o.name), isA = samePl(teams[m.away].name, o.name);
        const fr = /\(FR\)|winamax|betclic|unibet|pmu/i.test(b.title);
        if (isH && (!bh || o.price > bh[0] || (o.price === bh[0] && fr))) bh = [o.price, b.title];
        if (isA && (!ba || o.price > ba[0] || (o.price === ba[0] && fr))) ba = [o.price, b.title];
      }
      if (bh && ba) { m.mo = [bh[0], ba[0], bh[1], ba[1]]; st.mo[m.id] = m.mo; n++; }
    }
    log(`Cotes tennis ${key} : ${n} match(s) rattaché(s) sur ${(events || []).length} (crédits restants : ${st.remaining})`);
  }
  return st;
}
