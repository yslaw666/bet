// Basket : à partir des données (data/basket.js, produit par scripts/fetch-basket.mjs), fournit au site
// les matchs, le statut (quart-temps et chrono), les classements (victoires-défaites), la forme et le face-à-face.
//
// match : { id, league, round?, home, away, kickoff, status, fh, fa, qs?: [[q1..], [q1..]], period?, clock?, ot?,
//           stype?, note?, pr?: { p, h, a, sd, rest: [jours domicile, jours extérieur] } }
App.basketCore = data => {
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
      const q = m.period ? (m.period > 4 ? `Prol.${m.period > 5 ? ' ' + (m.period - 4) : ''}` : `Q${m.period}`) : 'En cours';
      return { s: 'live', label: m.clock && m.period ? `${q} · ${m.clock}` : q };
    }
    // Pas encore relevé : un match de basket dure environ 2 h 15.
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

  // Classement : victoires-défaites, % de victoires, points marqués et encaissés. NBA : par conférence.
  function standings(leagueId, now = Date.now()) {
    const rows = {};
    const row = id => rows[id] || (rows[id] = { team: team(id), p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, hw: 0, hl: 0, aw: 0, al: 0, pts: 0 });
    for (const m of matches) {
      if (m.league !== leagueId) continue;
      if (leagueId === 'nba' && m.stype && m.stype !== 2) continue; // saison régulière seulement
      row(m.home); row(m.away);
      if (!done(m, now)) continue;
      for (const side of ['home', 'away']) {
        const r = rows[m[side]];
        const pf = side === 'home' ? m.fh : m.fa, pa = side === 'home' ? m.fa : m.fh;
        r.p++; r.gf += pf; r.ga += pa;
        const w = pf > pa;
        if (w) r.w++; else r.l++;
        if (side === 'home') { if (w) r.hw++; else r.hl++; } else if (w) r.aw++; else r.al++;
      }
    }
    const list = Object.values(rows);
    for (const r of list) { r.pct = r.p ? r.w / r.p : 0; r.pts = r.w; }
    list.sort((x, y) => y.pct - x.pct || y.w - x.w || (y.gf - y.ga) - (x.gf - x.ga) || x.team.name.localeCompare(y.team.name));
    // Rang dans la conférence (NBA) et retard sur le premier (en matchs).
    const groups = {};
    for (const r of list) (groups[r.team.conf || 'all'] || (groups[r.team.conf || 'all'] = [])).push(r);
    for (const g of Object.values(groups)) {
      const top = g[0];
      g.forEach((r, i) => { r.crank = i + 1; r.gb = ((top.w - r.w) + (r.l - top.l)) / 2; });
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
    if (m.league === 'nba') {
      if (m.stype === 3) return m.note || 'Playoffs';
      if (m.stype === 5) return 'Play-in';
      return m.note || '';
    }
    return m.round ? `Journée ${m.round}` : '';
  }

  return {
    sport: 'basket', demo: false,
    updated: data.updated || null,
    books: [], booksFor: () => [],
    leagues: () => leagues,
    allLeagues: () => leagues,
    league: id => L(id) || { id, name: 'Basket' },
    team, match: id => byId[id], matches: () => matches,
    matchesOn: key => matches.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar: () => [], events: () => [],
    standings, form, h2h, roundLabel, restDays, CONF,
    injuries: id => (data.injuries && data.injuries[id]) || [],
    // Feuilles de match NBA (ESPN) : [côté 0 domicile / 1 extérieur, id joueur, minutes, points] ; sans id : toutes.
    box: id => (id == null ? data.box || null : (data.box && data.box[id]) || null),
    playerName: pid => (data.pn && data.pn[pid]) || null,
    playerPhoto: pid => (App.facesNba && App.facesNba[pid]) || `https://a.espncdn.com/i/headshots/nba/players/full/${pid}.png`,
    sd: (data.model && data.model.sd) || 13,
    ai: () => null,
    pred: id => (data.preds && data.preds[id]) || null,
    hasPreds: () => !!(data.preds && Object.keys(data.preds).length),
    alerts: () => (data.alerts || []).filter(a => Date.now() - a.at < DAY).map(a => a.msg),
  };
};
App.basketLive = () => (App.basketData ? App.basketCore(App.basketData) : null);
