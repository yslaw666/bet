#!/usr/bin/env node
// Volley (hommes) : Ligue A, SuperLega, PlusLiga et Ligue des champions, par TheSportsDB (clé de test « 123 »).
// Récupère les matchs et le score de chaque set, calcule les notes des équipes et les pronostics, puis écrit
// data/volley.json et data/volley.js, lus par le site.
//
// Lancé par GitHub Actions (.github/workflows/update.yml). En local :  node scripts/fetch-volley.mjs
// Variables : PREVIOUS_VOLLEY_URL (volley.json déjà publié : matchs déjà relevés, saison dernière, pronostics).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { addSpots } from './preds.mjs';
import * as VM from './volley-model.mjs';

const PREVIOUS_URL = process.env.PREVIOUS_VOLLEY_URL;
const OUT_DIR = new URL('../data/', import.meta.url);
const DAY = 864e5;
const T0 = Date.now(), BUDGET_MS = 150e3;
const overBudget = () => Date.now() - T0 > BUDGET_MS;
const FULL_EVERY_MS = 12 * 3600e3;
const AHEAD = 7 * DAY, SHOW_NEXT = 12 * DAY;
const TSDB = 'https://www.thesportsdb.com/api/v1/json/123/';

// rounds : numéros de journée à relire (la Ligue des champions : qualifications en « 0 », puis 6 journées de poule).
const LEAGUES = [
  { id: 'fra', name: 'Ligue A', country: 'France', tsdb: 4582, rounds: 22 },
  { id: 'ita', name: 'SuperLega', country: 'Italie', tsdb: 4544, rounds: 22 },
  { id: 'pol', name: 'PlusLiga', country: 'Pologne', tsdb: 5619, rounds: 26 },
  { id: 'cl', name: 'Ligue des champions', country: 'Europe', tsdb: 5616, rounds: 6, from: 0 },
];

const log = (...a) => console.log(...a);
const errors = [], alerts = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r3 = x => Math.round(x * 1000) / 1000;

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30e3) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 120)}`);
  return JSON.parse(text);
}
async function tsdbGet(path) {
  for (let i = 0; ; i++) {
    try { return await getJson(TSDB + path); } catch (e) {
      // Quota dépassé : on attend une minute, sauf si le temps manque (on finira au prochain passage).
      if (!/^429/.test(e.message) || i >= 2 || Date.now() - T0 > BUDGET_MS - 70e3) throw e;
      log('  pause 65 s (quota TheSportsDB)');
      await sleep(65000);
    }
  }
}
async function loadPrevious() {
  try {
    if (PREVIOUS_URL) { const r = await fetch(PREVIOUS_URL + '?v=' + Date.now()); if (r.ok) return await r.json(); }
  } catch { /* première publication */ }
  try { return JSON.parse(await readFile(new URL('volley.json', OUT_DIR), 'utf8')); } catch { return null; }
}

// Saison : de septembre à mai. Début de la saison en cours (1er août).
const seasonStart = now => { const d = new Date(now); const y = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return Date.UTC(y, 7, 1); };
const seasonLabel = (now, back = 0) => { const y = new Date(seasonStart(now)).getUTCFullYear() - back; return `${y}-${y + 1}`; };

// « Équipe First:<br>25 16 <br>Second<br>22 25 … » : points de chaque set (domicile, extérieur). Le 4e set
// n'a jamais ses points chez TheSportsDB : on le garde vide (null).
function parseSets(txt, nSets) {
  if (!txt) return null;
  const parts = String(txt).replace(/\s+/g, ' ').split(/(?:First:|Second|Third|Forth|Fourth|Fifth)/i).slice(1);
  const out = parts.map(p => { const x = /(\d+)\D+(\d+)/.exec(p.replace(/<br>/g, ' ')); return x ? [Number(x[1]), Number(x[2])] : null; });
  while (out.length > nSets) out.pop();
  while (out.length < nSets) out.push(null);
  return out.some(Boolean) ? out : null;
}
const shortName = n => n.replace(/\b(Volley(-?Ball)?|VB|VBA|SC|HSC|SK|KS|Club|AZS|ChKS|Women)\b/gi, '').replace(/\s+/g, ' ').trim();
function tsdbMatch(L, e, teams) {
  const tid = (id, name, badge) => {
    const k = 'v' + id;
    if (!teams[k]) teams[k] = { id: k, name, nick: shortName(name) || name, short: (shortName(name) || name).replace(/[^A-Za-zÀ-ÿ]/g, '').slice(0, 3).toUpperCase(), crest: badge ? badge + '/small' : null };
    if (L.id !== 'cl') teams[k].league = L.id;
    return k;
  };
  const home = tid(e.idHomeTeam, e.strHomeTeam, e.strHomeTeamBadge), away = tid(e.idAwayTeam, e.strAwayTeam, e.strAwayTeamBadge);
  const kickoff = Date.parse((e.strTimestamp || `${e.dateEvent}T${e.strTime || '18:00:00'}`) + (/[Z+]/.test(e.strTimestamp || '') ? '' : 'Z'));
  const has = e.intHomeScore != null && e.intHomeScore !== '';
  const fh = Number(e.intHomeScore), fa = Number(e.intAwayScore);
  const done = has && (Math.max(fh, fa) === 3 || /FT|Finished/i.test(e.strStatus || ''));
  // Score impossible en sets (la source met parfois les points) : match écarté.
  const off = /postpon|cancel/i.test(e.strStatus || '') || e.strPostponed === 'yes' || (has && (fh > 3 || fa > 3));
  const m = { id: 'v' + e.idEvent, league: L.id, round: L.id === 'cl' ? null : Number(e.intRound) || null, home, away, kickoff, bo: 5,
    status: off ? 'off' : done ? 'ft' : has ? 'live' : 'upcoming' };
  if (m.status === 'ft' || m.status === 'live') { m.fh = fh; m.fa = fa; const ss = parseSets(e.strResult, fh + fa); if (ss) m.ss = ss; }
  return m;
}
async function fetchLeague(L, now, prev, teams, state) {
  const season = seasonLabel(now);
  const old = ((prev && prev.matches) || []).filter(m => m.league === L.id && m.kickoff >= seasonStart(now));
  for (const m of old) for (const k of [m.home, m.away]) if (prev.teams[k] && !teams[k]) teams[k] = prev.teams[k];
  const last = prev && prev.full && prev.full[L.id];
  const full = !old.length || !last || now - last > FULL_EVERY_MS;
  const all = Array.from({ length: L.rounds - (L.from || 1) + 1 }, (_, i) => i + (L.from == null ? 1 : L.from));
  // Sinon : les journées autour d'aujourd'hui, et celles avec un match pas encore terminé.
  const near = old.filter(m => Math.abs(m.kickoff - now) < 5 * DAY || (m.status !== 'ft' && m.status !== 'off' && m.kickoff < now));
  // Relecture complète : on saute les journées déjà toutes terminées et relevées (il y a plus de 2 jours).
  const settled = new Set(), seen = new Map();
  for (const m of old) { const k = L.id === 'cl' ? m.cr : m.round; if (k == null) continue; const v = seen.get(k); seen.set(k, (v == null || v) && m.status === 'ft' && m.kickoff < now - 2 * DAY); }
  for (const [k, v] of seen) if (v) settled.add(k);
  const rounds = full ? all.filter(r => !settled.has(r)) : L.id === 'cl' ? all.filter(r => r > 0 && !settled.has(r)) : [...new Set(near.map(m => m.round).filter(Boolean))];
  // Rien d'enregistré pour ce championnat : on commence par la prochaine journée et celles autour
  // (les pronostics des prochains matchs arrivent ainsi dès le premier passage).
  if (full && !old.length && L.id !== 'cl') {
    try {
      const nx = await tsdbGet(`eventsnextleague.php?id=${L.tsdb}`);
      const r0 = Number(((nx && nx.events) || [])[0]?.intRound);
      if (r0) rounds.sort((a, b) => Math.abs(a - r0 + 0.4) - Math.abs(b - r0 + 0.4));
      await sleep(2100);
    } catch { /* ordre normal */ }
  }
  const byId = new Map(old.map(m => [m.id, m]));
  let done = 0;
  for (const r of rounds) {
    if (overBudget()) break;
    let b;
    try { b = await tsdbGet(`eventsround.php?id=${L.tsdb}&r=${r}&s=${season}`); } catch (e) { errors.push(`${L.name} : ${e.message.slice(0, 60)}`); break; }
    for (const e of (b && b.events) || []) {
      const m = tsdbMatch(L, e, teams);
      if (L.id === 'cl') m.cr = r;
      const o = byId.get(m.id);
      if (o && o.status === 'ft' && m.status !== 'ft') { alerts.push({ at: now, msg: `${L.name} : un match terminé est revenu « à venir » chez TheSportsDB, résultat gardé` }); continue; }
      if (o && o.ss && !m.ss) m.ss = o.ss;
      byId.set(m.id, m);
    }
    done++;
    await sleep(2100);
  }
  if (full && done === rounds.length) state.full[L.id] = now;
  log(`${L.name} : ${done} journées relues${full ? ' (toutes)' : ''}, ${byId.size} matchs`);
  return [...byId.values()];
}
// Saison dernière (point de départ du modèle) : relue une fois par saison.
async function prevSeasonOf(L, now, prev) {
  const key = seasonLabel(now, 1);
  let c = prev && prev.prevSeason && prev.prevSeason[L.id];
  if (!c || c.season !== key) c = { season: key, list: [], next: L.from == null ? 1 : L.from };
  if (c.tried) return c;
  // Relue petit à petit (quota de la source) : on reprend à la journée où on s'était arrêté.
  const list = c.list.slice();
  let r = c.next;
  for (; r <= L.rounds; r++) {
    if (overBudget()) break;
    let b;
    try { b = await tsdbGet(`eventsround.php?id=${L.tsdb}&r=${r}&s=${key}`); } catch (e) { break; }
    for (const e of (b && b.events) || []) {
      if (e.intHomeScore == null || e.intHomeScore === '') continue;
      const fh = Number(e.intHomeScore), fa = Number(e.intAwayScore);
      if (Math.max(fh, fa) !== 3) continue;
      list.push({ home: 'v' + e.idHomeTeam, away: 'v' + e.idAwayTeam, fh, fa, kickoff: Date.parse((e.strTimestamp || e.dateEvent) + (e.strTimestamp ? 'Z' : 'T18:00:00Z')), ss: parseSets(e.strResult, fh + fa) || undefined });
    }
    await sleep(2100);
  }
  log(`${L.name} saison dernière : ${list.length} matchs${r <= L.rounds ? ` (à compléter, journée ${r})` : ''}`);
  return { season: key, list, next: r, ...(r > L.rounds ? { tried: 1 } : {}) };
}

function restDays(list, id, t) {
  const p = list.filter(x => (x.home === id || x.away === id) && x.kickoff < t - 3 * 3600e3 && x.status !== 'off').reduce((s, x) => Math.max(s, x.kickoff), 0);
  return p ? Math.round((t - p) / DAY * 10) / 10 : null;
}

async function main() {
  const now = Date.now();
  const prev = await loadPrevious();
  const teams = {};
  let matches = [];
  const state = { full: { ...((prev && prev.full) || {}) } };
  const prevSeason = { ...((prev && prev.prevSeason) || {}) };

  // D'abord la saison en cours de chaque compétition (ce que le site affiche), puis la saison dernière.
  for (const L of LEAGUES) {
    try { matches = matches.concat(await fetchLeague(L, now, prev, teams, state)); }
    catch (e) {
      errors.push(`${L.name} : ${e.message}`);
      const old = ((prev && prev.matches) || []).filter(m => m.league === L.id);
      for (const m of old) for (const k of [m.home, m.away]) if (prev.teams && prev.teams[k]) teams[k] = prev.teams[k];
      matches = matches.concat(old);
    }
  }
  for (const L of LEAGUES) {
    try { const p = await prevSeasonOf(L, now, prev); if (p) prevSeason[L.id] = p; } catch (e) { errors.push(`${L.name} saison dernière : ${e.message}`); }
  }
  matches.sort((a, b) => a.kickoff - b.kickoff);

  // Pronostics : un seul modèle pour toutes les compétitions (les clubs se croisent en Ligue des champions).
  const priorList = Object.values(prevSeason).flatMap(p => (p && p.list) || []);
  const prior = VM.priorFrom(priorList);
  const oldPreds = (prev && prev.preds) || {};
  const preds = {};
  const fitCache = new Map();
  const fitAt = t => {
    const day = Math.floor(t / DAY);
    if (!fitCache.has(day)) fitCache.set(day, VM.fit(matches.filter(x => x.status === 'ft' && x.fh != null && x.kickoff < day * DAY), day * DAY, prior));
    return fitCache.get(day);
  };
  const played = (id, t) => matches.filter(x => (x.home === id || x.away === id) && x.status === 'ft' && x.kickoff < t).length;
  let fresh = 0, back = 0;
  for (const m of matches) {
    if (m.status === 'off') continue;
    const upcoming = m.status === 'upcoming' && m.kickoff > now;
    if (upcoming && m.kickoff - now > SHOW_NEXT) continue;
    const known = id => played(id, m.kickoff) >= 3 || (prior && prior[id] != null);
    if (!known(m.home) || !known(m.away)) continue;
    const rest = [restDays(matches, m.home, m.kickoff), restDays(matches, m.away, m.kickoff)];
    const p = VM.predict(fitAt(m.kickoff), m, rest);
    m.pr = { p: r3(p.p), s: r3(p.s), rest };
    const snap = { at: now, p: { 1: r3(p.p), 2: r3(1 - p.p) }, s: r3(p.s) };
    if (upcoming) { if (m.kickoff - now <= AHEAD) { preds[m.id] = { ...snap, ...(oldPreds[m.id] && oldPreds[m.id].sp ? { sp: oldPreds[m.id].sp } : {}) }; fresh++; } }
    else if (oldPreds[m.id] && !oldPreds[m.id].bf) preds[m.id] = oldPreds[m.id];
    else if (m.status === 'ft') {
      const o = oldPreds[m.id];
      preds[m.id] = { ...snap, at: m.kickoff, bf: 1, ...(o && o.sp ? { sp: o.sp, spBf: 1, ...(o.spv ? { spv: o.spv } : {}) } : {}) }; back++;
    }
  }
  log(`Bilan : ${fresh} pronostics à venir, ${back} matchs passés recalculés`);

  // Notes actuelles et avantage du terrain.
  const f = fitAt(now);
  for (const id in f.r) if (teams[id]) teams[id].r = r3(f.r[id]);
  const model = { hfa: r3(f.hfa), n: f.n };

  // Face-à-face de la saison dernière : [date, domicile, extérieur, sets domicile, sets extérieur].
  const h2h = {};
  for (const p of Object.values(prevSeason)) for (const m of (p && p.list) || []) {
    const k = m.home < m.away ? m.home + '|' + m.away : m.away + '|' + m.home;
    (h2h[k] || (h2h[k] = [])).push([m.kickoff, m.home, m.away, m.fh, m.fa]);
  }

  const leagues = LEAGUES.map(({ id, name, country }) => ({ id, name, country }));
  // Logos des compétitions (une fois, puis gardés).
  const emb = (prev && prev.emblems) || {};
  for (const L of LEAGUES) {
    if (emb[L.id] || overBudget()) continue;
    try { const b = await tsdbGet(`lookupleague.php?id=${L.tsdb}`); const x = b && b.leagues && b.leagues[0]; if (x && x.strBadge) emb[L.id] = x.strBadge + '/small'; await sleep(1600); } catch { /* sans logo */ }
  }
  for (const l of leagues) if (emb[l.id]) l.emblem = emb[l.id];

  const data = {
    demo: false, sport: 'volley', updated: now, alerts: alerts.concat(((prev && prev.alerts) || []).filter(a => now - a.at < DAY)), errors,
    leagues, teams, matches, preds, h2h, model, prevSeason, full: state.full, emblems: emb,
  };
  try { await addSpots(data, prev, now, log, 'volley'); } catch (e) { errors.push(`Paris à repérer : ${e.message}`); }
  await mkdir(OUT_DIR, { recursive: true });
  const { prevSeason: _p, full: _f, emblems: _e, ...site } = data;
  await writeFile(new URL('volley.json', OUT_DIR), JSON.stringify(data));
  await writeFile(new URL('volley.js', OUT_DIR), `window.App=window.App||{};App.volleyData=${JSON.stringify(site)};\n`);
  log(`Écrit data/volley.json : ${matches.length} matchs, ${Object.keys(teams).length} équipes, site ${(JSON.stringify(site).length / 1024).toFixed(0)} Ko.`);
  if (errors.length) log('Avertissements :', errors.join(' | '));
}

main().catch(e => { console.error(e); process.exit(1); });
