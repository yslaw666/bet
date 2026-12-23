// Volley : à partir des données (data/volley.js, produit par scripts/fetch-volley.mjs), fournit au site
// les matchs, le statut, les classements (points : 3 pour une victoire 3-0 ou 3-1, 2 pour 3-2, 1 pour une
// défaite 2-3), la forme (en sets) et le face-à-face.
//
// match : { id, league, round?, home, away, kickoff, status, fh, fa (sets), ss?: [[points dom, points ext] | null, …],
//           bo: 5, pr?: { p, s, rest } }
App.volleyCore = data => {
  const U = App.util;
  const DAY = 864e5, MIN = 60000;
  const leagues = data.leagues || [];
  const teams = data.teams || {};
  const matches = (data.matches || []).slice().sort((a, b) => a.kickoff - b.kickoff);
  const byId = {};
  for (const m of matches) byId[m.id] = m;
  const L = id => leagues.find(l => l.id === id);

  function team(id) {
    return teams[id] || { id, name: 'Équipe inconnue', short: '?', nick: '?' };
  }
  function status(m, now = Date.now()) {
    if (m.status === 'ft') return { s: 'ft' };
    if (m.status === 'off') return { s: 'off' };
    if (m.status === 'live') return { s: 'live', label: m.fh != null ? `Set ${m.fh + m.fa + 1}` : 'En cours' };
    const e = (now - m.kickoff) / MIN;
    if (e >= 0 && e < 150) return { s: 'live', label: 'En cours' };
    return { s: 'upcoming' };
  }
  function score(m, now = Date.now()) {
    const st = status(m, now).s;
    if (st === 'upcoming' || st === 'off' || m.fh == null || m.fa == null) return null;
    return { h: m.fh, a: m.fa };
  }
  const done = (m, t = Date.now()) => m.status === 'ft' && m.fh != null && m.fa != null && m.kickoff < t;
  const ptsOf = (w, l) => (w === 3 ? (l === 2 ? 2 : 3) : l === 3 && w === 2 ? 1 : 0);

  // Classement : points, victoires-défaites, sets gagnés-perdus. Ligue des champions : par poule (non fournie) → une seule liste.
  function standings(leagueId, now = Date.now()) {
    const rows = {};
    const row = id => rows[id] || (rows[id] = { team: team(id), p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 });
    for (const m of matches) {
      if (m.league !== leagueId) continue;
      row(m.home); row(m.away);
      if (!done(m, now)) continue;
      for (const side of ['home', 'away']) {
        const r = rows[m[side]];
        const sf = side === 'home' ? m.fh : m.fa, sa = side === 'home' ? m.fa : m.fh;
        r.p++; r.gf += sf; r.ga += sa; r.pts += ptsOf(sf, sa);
        if (sf > sa) r.w++; else r.l++;
      }
    }
    const list = Object.values(rows);
    list.sort((x, y) => y.pts - x.pts || y.w - x.w || (y.gf / Math.max(1, y.ga)) - (x.gf / Math.max(1, x.ga)) || x.team.name.localeCompare(y.team.name));
    list.forEach((r, i) => { r.crank = i + 1; });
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
  function h2h(a, b, before = Date.now()) {
    const cur = matches.filter(m => ((m.home === a && m.away === b) || (m.home === b && m.away === a)) && done(m, before));
    const old = ((data.h2h && data.h2h[a < b ? a + '|' + b : b + '|' + a]) || []).map(x => ({ kickoff: x[0], home: x[1], away: x[2], fh: x[3], fa: x[4], old: 1 }));
    return cur.concat(old.filter(x => x.kickoff < before)).sort((x, y) => y.kickoff - x.kickoff);
  }
  function days() {
    const today = U.startOfDay(new Date());
    const from = +U.addDays(today, -7), to = +U.addDays(today, 12);
    const keys = new Set(matches.filter(m => m.kickoff >= from && m.kickoff < to).map(m => U.dayKey(m.kickoff)));
    return [...keys].sort();
  }
  function restDays(teamId, t) {
    const prev = matches.filter(x => (x.home === teamId || x.away === teamId) && x.kickoff < t - 3 * 3600e3 && x.status !== 'off')
      .reduce((s, x) => Math.max(s, x.kickoff), 0);
    return prev ? (t - prev) / DAY : null;
  }
  const roundLabel = m => (m.round ? `Journée ${m.round}` : '');

  return {
    sport: 'volley', demo: false,
    updated: data.updated || null,
    books: [], booksFor: () => [],
    leagues: () => leagues,
    allLeagues: () => leagues,
    league: id => L(id) || { id, name: 'Volley' },
    team, match: id => byId[id], matches: () => matches,
    matchesOn: key => matches.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar: () => [], events: () => [],
    standings, form, h2h, roundLabel, restDays,
    ai: () => null,
    pred: id => (data.preds && data.preds[id]) || null,
    hasPreds: () => !!(data.preds && Object.keys(data.preds).length),
    alerts: () => (data.alerts || []).filter(a => Date.now() - a.at < DAY).map(a => a.msg),
  };
};
App.volleyLive = () => (App.volleyData ? App.volleyCore(App.volleyData) : null);
