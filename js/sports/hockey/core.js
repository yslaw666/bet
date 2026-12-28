// Hockey : à partir des données (data/hockey.js, produit par scripts/fetch-hockey.mjs), fournit au site
// les matchs, le statut (période et chrono), les classements (points NHL), la forme et le face-à-face.
//
// match : { id, league, round?, home, away, kickoff, status, fh, fa, qs?: [[q1..], [q1..]], period?, clock?, ot?,
//           stype?, note?, pr?: { p, h, a, sd, rest: [jours domicile, jours extérieur] } }
App.hockeyCore = data => {
  const U = App.util;
  const DAY = 864e5, MIN = 60000;
  const leagues = data.leagues || [];
  const teams = data.teams || {};
  const matches = (data.matches || []).slice().sort((a, b) => a.kickoff - b.kickoff);
  const byId = {};
  for (const m of matches) byId[m.id] = m;
  const L = id => leagues.find(l => l.id === id);
  const CONF = { est: 'Conférence Est', ouest: 'Conférence Ouest' };

  function team(id) {
    const t = teams[id];
    if (t) return t;
    return { id, name: 'Équipe inconnue', short: '?', nick: '?' };
  }

  function status(m, now = Date.now()) {
    if (m.status === 'ft') return { s: 'ft' };
    if (m.status === 'off') return { s: 'off' };
    if (m.status === 'live') {
      const q = m.period ? (m.period > 3 ? (m.period > 4 ? 'Tirs au but' : 'Prol.') : `${m.period}${m.period === 1 ? 're' : 'e'} pér.`) : 'En cours';
      return { s: 'live', label: m.clock && m.period ? `${q} · ${m.clock}` : q };
    }
    // Pas encore relevé : un match de hockey dure environ 2 h 30.
    const e = (now - m.kickoff) / MIN;
    if (e >= 0 && e < 160) return { s: 'live', label: 'En cours' };
    return { s: 'upcoming' };
  }
  function score(m, now = Date.now()) {
    const st = status(m, now).s;
    if (st === 'upcoming' || st === 'off' || m.fh == null || m.fa == null) return null;
    return { h: m.fh, a: m.fa };
  }
  const done = (m, t = Date.now()) => m.status === 'ft' && m.fh != null && m.fa != null && m.kickoff < t;

  // Classement NHL : 2 points la victoire, 1 la défaite en prolongation ou aux tirs au but ; par conférence.
  function standings(leagueId, now = Date.now()) {
    const rows = {};
    const row = id => rows[id] || (rows[id] = { team: team(id), p: 0, w: 0, d: 0, l: 0, otl: 0, gf: 0, ga: 0, hw: 0, hl: 0, aw: 0, al: 0, pts: 0 });
    for (const m of matches) {
      if (m.league !== leagueId) continue;
      if (m.stype && m.stype !== 2) continue; // saison régulière seulement
      row(m.home); row(m.away);
      if (!done(m, now)) continue;
      for (const side of ['home', 'away']) {
        const r = rows[m[side]];
        const pf = side === 'home' ? m.fh : m.fa, pa = side === 'home' ? m.fa : m.fh;
        r.p++; r.gf += pf; r.ga += pa;
        const w = pf > pa;
        if (w) r.w++; else if (m.ot) r.otl++; else r.l++;
        if (side === 'home') { if (w) r.hw++; else r.hl++; } else if (w) r.aw++; else r.al++;
      }
    }
    const list = Object.values(rows);
    for (const r of list) { r.pts = 2 * r.w + r.otl; r.pct = r.p ? r.pts / (2 * r.p) : 0; }
    list.sort((x, y) => y.pts - x.pts || x.p - y.p || y.w - x.w || (y.gf - y.ga) - (x.gf - x.ga) || x.team.name.localeCompare(y.team.name));
    // Rang dans la conférence (NBA) et retard sur le premier (en matchs).
    const groups = {};
    for (const r of list) (groups[r.team.conf || 'all'] || (groups[r.team.conf || 'all'] = [])).push(r);
    for (const g of Object.values(groups)) {
      const top = g[0];
      g.forEach((r, i) => { r.crank = i + 1; r.gb = top.pts - r.pts; });
    }
    return list;
  }

  function form(teamId, n = 5, before = Date.now()) {
    return matches
      .filter(m => (m.home === teamId || m.away === teamId) && done(m, before))
      .sort((a, b) => b.kickoff - a.kickoff)
      .slice(0, n)
      .map(m => {
        const home = m.home === teamId;
        const gf = home ? m.fh : m.fa, ga = home ? m.fa : m.fh;
        return { match: m, home, opp: team(home ? m.away : m.home), gf, ga, res: gf > ga ? 'V' : 'D' };
      });
  }
  // Face-à-face : cette saison et la saison dernière (données du script).
  function h2h(a, b, before = Date.now()) {
    const cur = matches.filter(m => ((m.home === a && m.away === b) || (m.home === b && m.away === a)) && done(m, before));
    const old = ((data.h2h && data.h2h[a < b ? a + '|' + b : b + '|' + a]) || []).map(x => ({ kickoff: x[0], home: x[1], away: x[2], fh: x[3], fa: x[4], old: 1 }));
    return cur.concat(old.filter(x => x.kickoff < before)).sort((x, y) => y.kickoff - x.kickoff);
  }

  // Jours affichés : la semaine passée et les 12 prochains jours.
  function days() {
    const today = U.startOfDay(new Date());
    const from = +U.addDays(today, -7), to = +U.addDays(today, 12);
    const keys = new Set(matches.filter(m => m.kickoff >= from && m.kickoff < to).map(m => U.dayKey(m.kickoff)));
    return [...keys].sort();
  }

  // Jours de repos avant un match (null si pas de match avant dans les données).
  function restDays(teamId, t) {
    const prev = matches.filter(x => (x.home === teamId || x.away === teamId) && x.kickoff < t - 3 * 3600e3 && x.status !== 'off')
      .reduce((s, x) => Math.max(s, x.kickoff), 0);
    return prev ? (t - prev) / DAY : null;
  }

  function roundLabel(m) {
    if (m.stype === 3) return m.note || 'Playoffs';
    return m.note || '';
  }

  return {
    sport: 'hockey', demo: false,
    updated: data.updated || null,
    books: [], booksFor: () => [],
    leagues: () => leagues,
    allLeagues: () => leagues,
    league: id => L(id) || { id, name: 'Hockey' },
    team, match: id => byId[id], matches: () => matches,
    matchesOn: key => matches.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar: () => [], events: () => [],
    standings, form, h2h, roundLabel, restDays, CONF,
    injuries: id => (data.injuries && data.injuries[id]) || [],
    // Feuilles de match (ESPN) : [côté 0 domicile / 1 extérieur, id joueur, minutes, buts, passes, tirs cadrés] ; sans id : toutes.
    box: id => (id == null ? data.box || null : (data.box && data.box[id]) || null),
    playerName: pid => (data.pn && data.pn[pid]) || null,
    playerPhoto: pid => (App.facesNhl && App.facesNhl[pid]) || `https://a.espncdn.com/i/headshots/nhl/players/full/${pid}.png`,
    ai: () => null,
    pred: id => (data.preds && data.preds[id]) || null,
    hasPreds: () => !!(data.preds && Object.keys(data.preds).length),
    alerts: () => (data.alerts || []).filter(a => Date.now() - a.at < DAY).map(a => a.msg),
  };
};
App.hockeyLive = () => (App.hockeyData ? App.hockeyCore(App.hockeyData) : null);
