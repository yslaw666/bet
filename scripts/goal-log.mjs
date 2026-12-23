// Buteurs des matchs passés (ESPN, 3 saisons) : qui marque souvent contre quelle équipe.
// On garde le relevé complet dans data/football.json (pour le passage suivant) et, pour chaque
// match des 10 prochains jours, un résumé dans data.vs : les derniers face-à-face (scores)
// et les joueurs de chaque équipe qui ont déjà marqué contre l'adversaire.
// ESPN autorise ces appels (API publique de ses pages de scores) ; un mois passé n'est relevé qu'une fois.

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const SLUG = { fr1: 'fra.1', en1: 'eng.1', es1: 'esp.1', it1: 'ita.1', de1: 'ger.1', cl: 'uefa.champions', en2: 'eng.2', nl1: 'ned.1', pt1: 'por.1' };
const FIRST_SEASON = 2023; // saison 2023-2024 et les suivantes
const PER_RUN = Number(process.env.GOALS_PER_RUN ?? 140); // appels ESPN au plus par passage
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ym = (y, m) => `${y}${String(m).padStart(2, '0')}`;
const monthEnd = (y, m) => Date.UTC(y, m, 1); // m de 1 à 12 : début du mois suivant

// Les mois à relever : d'août 2023 à ce mois-ci, sauf juillet (pas de championnat).
function months(now) {
  const d = new Date(now), out = [];
  for (let y = FIRST_SEASON, m = 8; y < d.getUTCFullYear() || (y === d.getUTCFullYear() && m <= d.getUTCMonth() + 1); m === 12 ? (y++, m = 1) : m++) {
    if (m !== 7) out.push([y, m]);
  }
  return out;
}

async function getJson(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { accept: 'application/json' } });
      if (r.ok) return await r.json();
      if (r.status < 500 && r.status !== 429) throw new Error(`HTTP ${r.status}`);
    } catch (e) { if (i === 2) throw e; }
    await sleep(1500 * (i + 1));
  }
  throw new Error('ESPN ne répond pas');
}

// Un match ESPN, en tableau compact : [id, compétition, date, idDom, idExt, nomDom, nomExt, butsDom, butsExt, buts]
// buts : [côté (0 domicile, 1 extérieur), joueur, minute, 'p' penalty]. Les buts contre son camp sont ignorés.
function compact(e, lg) {
  const c = e.competitions && e.competitions[0];
  const t = e.status && e.status.type;
  if (!c || !t || t.state !== 'post' || /postpon|cancel|abandon/i.test(t.name || '')) return null;
  const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
  if (!H || !A) return null;
  const goals = [];
  for (const d of c.details || []) {
    if (!d.scoringPlay || d.ownGoal || d.shootout) continue;
    const who = d.athletesInvolved && d.athletesInvolved[0];
    if (!who || !d.team) continue;
    const side = String(d.team.id) === String(H.team.id) ? 0 : String(d.team.id) === String(A.team.id) ? 1 : -1;
    if (side < 0) continue;
    const g = [side, who.displayName, parseInt(d.clock && d.clock.displayValue, 10) || 0];
    if (d.penaltyKick) g.push('p');
    goals.push(g);
  }
  return [String(e.id), lg, Date.parse(e.date), String(H.team.id), String(A.team.id), H.team.displayName, A.team.displayName,
    Number(H.score), Number(A.score), goals];
}

// ---------- Noms ----------
const ALIAS = { cologne: 'koln', munich: 'munchen', 'inter milan': 'inter', 'ac milan': 'milan', 'atletico madrid': 'atletico',
  'paris saint germain': 'psg', 'paris saint-germain': 'psg', 'sporting cp': 'sporting', nuremberg: 'nurnberg', hanover: 'hannover', seville: 'sevilla', turin: 'torino' };
const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const normTeam = s => {
  let x = plain(s);
  for (const [a, b] of Object.entries(ALIAS)) x = x.replace(a, b);
  return x.replace(/\b(fc|cf|afc|ac|sc|ssc|as|rc|cd|ud|sd|rcd|vfb|vfl|tsg|bv|fk|sv|1\.|club|calcio|de|the)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
};
function teamSim(a, b) {
  const x = normTeam(a), y = normTeam(b);
  if (!x || !y) return 0;
  if (x === y || x.includes(y) || y.includes(x)) return 1;
  const A = new Set(x.split(' ')), B = new Set(y.split(' '));
  return [...A].filter(t => B.has(t) && t.length > 2).length / Math.max(A.size, B.size);
}
// Joueurs : même nom de famille (dernier mot) et même initiale, ou nom complet identique.
const normName = s => plain(s).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
function samePlayer(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const X = x.split(' '), Y = y.split(' ');
  if (X[X.length - 1] !== Y[Y.length - 1]) return false;
  return X.length === 1 || Y.length === 1 || X[0][0] === Y[0][0];
}

// Équipes ESPN -> équipes du site : on relie les matchs ESPN aux matchs du site (même jour, noms proches),
// puis chaque identifiant ESPN prend l'équipe qui revient le plus souvent.
function linkTeams(list, data) {
  const ours = [...data.matches, ...((data.prevSeason && data.prevSeason.list) || [])].filter(m => m.home && m.away);
  const byDay = new Map();
  for (const m of ours) {
    const k = Math.floor(m.kickoff / 864e5);
    for (const d of [k - 1, k, k + 1]) (byDay.get(d) || byDay.set(d, []).get(d)).push(m);
  }
  const votes = new Map();
  const vote = (espn, fd) => { const v = votes.get(espn) || votes.set(espn, new Map()).get(espn); v.set(fd, (v.get(fd) || 0) + 1); };
  for (const e of list) {
    const cands = byDay.get(Math.floor(e[2] / 864e5)) || [];
    let best = null;
    for (const m of cands) {
      if (Math.abs(m.kickoff - e[2]) > 6 * 3600e3) continue;
      const H = data.teams[m.home], A = data.teams[m.away];
      if (!H || !A) continue;
      const sc = Math.max(teamSim(H.name, e[5]), teamSim(H.full || '', e[5])) + Math.max(teamSim(A.name, e[6]), teamSim(A.full || '', e[6]));
      if (!best || sc > best.sc) best = { m, sc };
    }
    if (best && best.sc >= 1) { vote(e[3], best.m.home); vote(e[4], best.m.away); }
  }
  const map = {};
  for (const [espn, v] of votes) map[espn] = [...v.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return map;
}

// ---------- Relevé ----------
async function updateLog(prev, now, log) {
  const old = (prev && prev.goalLog) || { months: {}, list: [] };
  const fetched = { ...old.months };
  const events = new Map(old.list.map(e => [e[0], e]));
  const todo = [];
  for (const lg of Object.keys(SLUG)) {
    for (const [y, m] of months(now)) {
      const k = `${lg}:${ym(y, m)}`;
      // Un mois est relu tant qu'il n'est pas fini depuis 3 jours (scores corrigés, matchs reportés).
      const done = fetched[k] && fetched[k] > monthEnd(y, m) + 3 * 864e5;
      if (!done) todo.push([lg, y, m, k, fetched[k] ? 1 : 0]);
    }
  }
  // D'abord les mois jamais relevés, les plus récents en premier ; puis les mois en cours.
  todo.sort((a, b) => a[4] - b[4] || (b[1] * 12 + b[2]) - (a[1] * 12 + a[2]));
  let calls = 0, added = 0, errs = 0;
  for (const [lg, y, m, k] of todo) {
    if (calls >= PER_RUN) break;
    calls++;
    try {
      const body = await getJson(`${BASE}${SLUG[lg]}/scoreboard?dates=${ym(y, m)}&limit=500`);
      for (const e of body.events || []) {
        const x = compact(e, lg);
        if (!x) continue;
        if (!events.has(x[0])) added++;
        events.set(x[0], x);
      }
      fetched[k] = now;
    } catch (e) { errs++; }
    await sleep(250);
  }
  const left = todo.length - calls;
  log(`Buteurs ESPN : ${calls} mois relus, ${added} matchs ajoutés (${events.size} en tout)${left > 0 ? `, ${left} mois restent pour les prochains passages` : ''}${errs ? `, ${errs} erreurs` : ''}`);
  return { months: fetched, list: [...events.values()].sort((a, b) => a[2] - b[2]) };
}

// Pour chaque match à venir : face-à-face et buteurs contre cet adversaire.
function summarize(goalLog, data, now) {
  const map = linkTeams(goalLog.list, data);
  const seasonStart = (() => { const d = new Date(now); const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return Date.UTC(y, 6, 1); })();
  // Matchs du relevé avec les équipes du site.
  const games = [];
  for (const e of goalLog.list) {
    const h = map[e[3]], a = map[e[4]];
    if (h && a && h !== a) games.push({ t: e[2], h, a, fh: e[7], fa: e[8], goals: e[9] });
  }
  // Buteurs de chaque équipe cette saison (pour ne garder que les joueurs encore au club).
  const seasonScorers = new Map();
  for (const g of games) {
    if (g.t < seasonStart) continue;
    for (const [side, name] of g.goals) {
      const team = side ? g.a : g.h;
      (seasonScorers.get(team) || seasonScorers.set(team, new Set()).get(team)).add(name);
    }
  }
  const stillHere = (team, name) => (seasonScorers.get(team) && [...seasonScorers.get(team)].some(n => samePlayer(n, name)))
    || ((data.scorers[team] && data.scorers[team].list) || []).some(p => samePlayer(p.name, name));

  // Buteurs de chaque match terminé du site (pour vérifier les buteurs conseillés).
  const scored = {};
  const byPair = new Map();
  for (const g of games) { const k = g.h + '|' + g.a; (byPair.get(k) || byPair.set(k, []).get(k)).push(g); }
  for (const m of data.matches) {
    if (m.status !== 'ft' || m.kickoff < seasonStart - 365 * 864e5) continue;
    const g = (byPair.get(m.home + '|' + m.away) || []).find(x => Math.abs(x.t - m.kickoff) < 36 * 3600e3);
    if (!g) continue;
    scored[m.id] = [...new Set(g.goals.map(([side, name]) => (side ? 'a:' : 'h:') + name))];
    // Déroulé du match pour la page du match : minute, équipe, buteur (p = penalty).
    m.goals = g.goals.map(([side, name, min, pen]) => ({ side: side ? 'away' : 'home', min, p: name, ...(pen ? { pen: 1 } : {}) })).sort((a, b) => a.min - b.min);
  }

  const vs = {};
  for (const m of data.matches) {
    if (m.status !== 'upcoming' || m.kickoff < now - 3 * 3600e3 || m.kickoff > now + 10 * 864e5) continue;
    const meets = games.filter(g => g.t < m.kickoff && ((g.h === m.home && g.a === m.away) || (g.h === m.away && g.a === m.home)))
      .sort((a, b) => b.t - a.t).slice(0, 8);
    if (!meets.length) continue;
    const players = [];
    for (const [team, s] of [[m.home, 'h'], [m.away, 'a']]) {
      const by = new Map();
      meets.forEach((g, i) => {
        const side = g.h === team ? 0 : 1;
        for (const [gs, name, , pen] of g.goals) {
          if (gs !== side) continue;
          const key = [...by.keys()].find(n => samePlayer(n, name)) || name;
          const x = by.get(key) || { n: key, t: s, g: 0, pen: 0, in: new Set(), last: 0 };
          x.g++; if (pen) x.pen++;
          x.in.add(i); x.last = Math.max(x.last, g.t);
          by.set(key, x);
        }
      });
      for (const x of by.values()) {
        if (!stillHere(team, x.n)) continue;
        players.push({ n: x.n, t: x.t, g: x.g, m: x.in.size, pen: x.pen || undefined, last: x.last });
      }
    }
    players.sort((a, b) => b.m - a.m || b.g - a.g || b.last - a.last);
    vs[m.id] = { meets: meets.map(g => [g.t, g.h === m.home ? 1 : 0, g.fh, g.fa]), players: players.slice(0, 8) };
  }
  return { vs, scored };
}

export async function addGoalLog(data, prev, now, log) {
  const goalLog = await updateLog(prev, now, log);
  const { vs, scored } = summarize(goalLog, data, now);
  log(`Buteurs contre l'adversaire : ${Object.keys(vs).length} matchs à venir avec des face-à-face ; buteurs connus pour ${Object.keys(scored).length} matchs joués`);
  return { goalLog, vs, scored };
}
