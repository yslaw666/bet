// Source de données d'EXEMPLE pour le football.
// Tout est généré : championnats, résultats, matchs du jour, scores en direct et cotes.
// Une vraie source (API) devra exposer les mêmes fonctions que l'objet retourné ici.
App.footballSample = (() => {
  const U = App.util;
  const MIN = 60000;
  const MATCH_SPAN = 110 * MIN; // durée d'un match, mi-temps comprise

  const BOOKS = [
    { id: 'a', name: 'Bookmaker A' },
    { id: 'b', name: 'Bookmaker B' },
    { id: 'c', name: 'Bookmaker C' },
    { id: 'd', name: 'Bookmaker D' },
  ];

  // [nom, attaque, défense, abréviation] : forces cachées servant à simuler les matchs.
  const LEAGUES = [
    { id: 'fr1', name: 'Ligue 1', country: 'France', flag: '🇫🇷', teams: [
      ['Paris SG', 1.95, 0.72, 'PSG'], ['Marseille', 1.5, 0.95, 'OM'], ['Monaco', 1.55, 1.0, 'ASM'],
      ['Lille', 1.35, 0.88, 'LIL'], ['Lyon', 1.4, 1.05, 'OL'], ['Nice', 1.2, 0.95, 'NIC'],
      ['Lens', 1.25, 0.95, 'RCL'], ['Rennes', 1.25, 1.1, 'REN'], ['Strasbourg', 1.1, 1.15, 'RCS'],
      ['Nantes', 0.92, 1.25, 'FCN']] },
    { id: 'en1', name: 'Premier League', country: 'Angleterre', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', teams: [
      ['Man City', 1.85, 0.78, 'MCI'], ['Arsenal', 1.75, 0.72, 'ARS'], ['Liverpool', 1.8, 0.85, 'LIV'],
      ['Chelsea', 1.45, 0.95, 'CHE'], ['Tottenham', 1.4, 1.1, 'TOT'], ['Newcastle', 1.4, 0.95, 'NEW'],
      ['Aston Villa', 1.35, 1.0, 'AVL'], ['Man United', 1.2, 1.05, 'MUN'], ['Brighton', 1.25, 1.1, 'BHA'],
      ['Everton', 0.95, 1.15, 'EVE']] },
    { id: 'es1', name: 'Liga', country: 'Espagne', flag: '🇪🇸', teams: [
      ['Real Madrid', 1.85, 0.75, 'RMA'], ['Barcelone', 1.9, 0.85, 'BAR'], ['Atlético Madrid', 1.45, 0.75, 'ATM'],
      ['Athletic Bilbao', 1.25, 0.9, 'ATH'], ['Villarreal', 1.35, 1.05, 'VIL'], ['Real Sociedad', 1.15, 0.95, 'RSO'],
      ['Betis', 1.2, 1.05, 'BET'], ['Séville', 1.05, 1.1, 'SEV'], ['Valence', 1.0, 1.1, 'VAL'],
      ['Gérone', 1.15, 1.2, 'GIR']] },
  ];

  const today = U.startOfDay(new Date());
  const seedBase = U.hash(U.dayKey(today));
  const teams = {};
  const matches = [];
  const byId = {};

  function roundRobin(n) {
    const ids = [...Array(n).keys()], rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = ids[i], b = ids[n - 1 - i];
        pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      ids.splice(1, 0, ids.pop());
    }
    return rounds;
  }

  function price(p, margin, r) {
    const noise = 1 + (r() - 0.5) * 0.1;
    return Math.max(1.01, Math.round(100 / (p * (1 + margin) * noise)) / 100);
  }

  function makeOdds(lh, la, r) {
    const t = App.model.probs(lh, la), odds = {};
    for (const b of BOOKS) {
      const margin = 0.04 + r() * 0.04, o = {};
      for (const k of ['1', 'X', '2', 'O25', 'U25', 'BTTS_Y', 'BTTS_N']) o[k] = price(t[k], margin, r);
      odds[b.id] = o;
    }
    return odds;
  }

  // Historique de 34 journées (une tous les 3 jours, la dernière hier), puis aujourd'hui et demain.
  const TODAY_ROUND = 34; // index (base 0) de la journée du jour
  LEAGUES.forEach((L, li) => {
    const r = U.rng(seedBase ^ U.hash(L.id));
    const ids = L.teams.map((t, i) => {
      const id = L.id + '-' + i;
      teams[id] = { id, name: t[0], att: t[1], def: t[2], short: t[3], league: L.id };
      return id;
    });
    const order = ids.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const half = roundRobin(order.length);
    const rounds = half.concat(half.map(rd => rd.map(p => [p[1], p[0]])));

    for (let ri = 0; ri <= TODAY_ROUND + 1; ri++) {
      const day = ri < TODAY_ROUND
        ? U.addDays(today, -1 - (TODAY_ROUND - 1 - ri) * 3)
        : U.addDays(today, ri - TODAY_ROUND);
      rounds[ri % rounds.length].forEach((p, mi) => {
        const home = order[p[0]], away = order[p[1]];
        const ko = new Date(day);
        ko.setHours(13 + mi * 2, li * 20, 0, 0);
        const lh = 1.3 * teams[home].att * teams[away].def;
        const la = 1.05 * teams[away].att * teams[home].def;
        const fh = U.poissonSample(lh, r), fa = U.poissonSample(la, r);
        const goals = [];
        for (let g = 0; g < fh; g++) goals.push({ min: 1 + Math.floor(r() * 90), side: 'home' });
        for (let g = 0; g < fa; g++) goals.push({ min: 1 + Math.floor(r() * 90), side: 'away' });
        goals.sort((x, y) => x.min - y.min);
        const m = {
          id: L.id + '-' + (ri + 1) + '-' + mi, sport: 'football', league: L.id, round: (ri % rounds.length) + 1,
          home, away, kickoff: +ko, fh, fa, goals,
        };
        if (ri >= TODAY_ROUND - 1) m.odds = makeOdds(lh, la, r);
        matches.push(m);
        byId[m.id] = m;
      });
    }
  });
  matches.sort((a, b) => a.kickoff - b.kickoff);

  // Statut au moment `now` : à venir, en direct, mi-temps ou terminé.
  function status(m, now = Date.now()) {
    const e = (now - m.kickoff) / MIN;
    if (e < 0) return { s: 'upcoming' };
    if (e < 47) return { s: 'live', min: Math.max(1, Math.ceil(e)) };
    if (e < 62) return { s: 'ht', min: 45 };
    if (e < 110) return { s: 'live', min: Math.min(90, Math.ceil(e - 17)) };
    return { s: 'ft', min: 90 };
  }

  function score(m, now = Date.now()) {
    const st = status(m, now);
    if (st.s === 'upcoming') return null;
    if (st.s === 'ft') return { h: m.fh, a: m.fa };
    const seen = m.goals.filter(g => g.min <= st.min);
    return { h: seen.filter(g => g.side === 'home').length, a: seen.filter(g => g.side === 'away').length };
  }

  function goalsSoFar(m, now = Date.now()) {
    const st = status(m, now);
    if (st.s === 'upcoming') return [];
    return m.goals.filter(g => g.min <= st.min);
  }

  const finishedBy = (x, t) => x.kickoff + MATCH_SPAN <= t;

  const fitCache = new Map();
  function fitFor(m) {
    const key = m.league + '@' + m.kickoff;
    if (!fitCache.has(key)) {
      const hist = matches.filter(x => x.league === m.league && finishedBy(x, m.kickoff));
      fitCache.set(key, App.model.fit(hist));
    }
    return fitCache.get(key);
  }

  function standings(leagueId, now = Date.now()) {
    const rows = {};
    for (const id in teams) {
      if (teams[id].league === leagueId) rows[id] = { team: teams[id], p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
    }
    for (const m of matches) {
      if (m.league !== leagueId || !finishedBy(m, now)) continue;
      const h = rows[m.home], a = rows[m.away];
      h.p++; a.p++;
      h.gf += m.fh; h.ga += m.fa; a.gf += m.fa; a.ga += m.fh;
      if (m.fh > m.fa) { h.w++; a.l++; h.pts += 3; }
      else if (m.fh < m.fa) { a.w++; h.l++; a.pts += 3; }
      else { h.d++; a.d++; h.pts++; a.pts++; }
    }
    return Object.values(rows).sort((x, y) =>
      y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || x.team.name.localeCompare(y.team.name));
  }

  // Derniers matchs terminés d'une équipe avant `before`, du plus récent au plus ancien.
  function form(teamId, n = 5, before = Date.now()) {
    return matches
      .filter(m => (m.home === teamId || m.away === teamId) && finishedBy(m, before))
      .sort((a, b) => b.kickoff - a.kickoff)
      .slice(0, n)
      .map(m => {
        const home = m.home === teamId;
        const gf = home ? m.fh : m.fa, ga = home ? m.fa : m.fh;
        return { match: m, home, opp: teams[home ? m.away : m.home], gf, ga, res: gf > ga ? 'V' : gf < ga ? 'D' : 'N' };
      });
  }

  function h2h(a, b, before = Date.now()) {
    return matches
      .filter(m => ((m.home === a && m.away === b) || (m.home === b && m.away === a)) && finishedBy(m, before))
      .sort((x, y) => y.kickoff - x.kickoff);
  }

  function days() {
    const from = +U.addDays(today, -7), to = +U.addDays(today, 3);
    const keys = new Set(matches.filter(m => m.kickoff >= from && m.kickoff < to).map(m => U.dayKey(m.kickoff)));
    return [...keys].sort();
  }

  return {
    demo: true,
    books: BOOKS,
    leagues: () => LEAGUES.map(({ id, name, country, flag }) => ({ id, name, country, flag })),
    league: id => LEAGUES.find(l => l.id === id),
    team: id => teams[id],
    match: id => byId[id],
    matches: () => matches,
    matchesOn: key => matches.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar, fitFor, standings, form, h2h,
  };
})();
