// Tennis : à partir des données (data/tennis.js, produit par scripts/fetch-tennis.mjs), fournit au site les
// tournois, joueurs, matchs, forme et face-à-face, sous la même forme que pour le foot et le rugby
// (home / away = joueur 1 / joueur 2, score = sets gagnés).
App.tennisCore = data => {
  const U = App.util;
  const DAY = 864e5;
  const leagues = data.leagues || [];
  const teams = data.teams || {};
  const names = data.names || {};
  const L = id => leagues.find(l => l.id === id);
  // Abandon à égalité de sets : le vainqueur prend un set de plus dans le décompte (pas de match nul au tennis).
  const fixTie = m => (m.status === 'ft' && m.fh != null && m.fh === m.fa && m.w ? { ...m, fh: m.fh + (m.w === 'h' ? 1 : 0), fa: m.fa + (m.w === 'a' ? 1 : 0) } : m);
  const shown = (data.matches || []).map(fixTie);
  const old = (data.bilan || []).map(m => ({ ...fixTie(m), old: 1 }));
  const matches = shown.concat(old).sort((a, b) => a.kickoff - b.kickoff);
  const byId = {};
  for (const m of matches) byId[m.id] = m;
  const shownLeagues = [...new Set(shown.map(m => m.league))].map(L).filter(Boolean)
    .sort((a, b) => (b.slam ? 1 : 0) - (a.slam ? 1 : 0) || a.tour.localeCompare(b.tour) || a.name.localeCompare(b.name));

  const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase();
  function team(id) {
    const t = teams[id];
    // short = initiales (pastille), nick = « C. Alcaraz » (textes courts).
    if (t) return t._ok ? t : (teams[id] = { ...t, nick: t.short || t.name, short: initials(t.name), _ok: 1 });
    const n = names[id] || 'Joueur inconnu';
    return { id, name: n, nick: n, short: initials(n) };
  }

  function status(m, now = Date.now()) {
    if (m.status === 'ft') return { s: 'ft' };
    if (m.status === 'off') return { s: 'off' };
    if (m.status === 'live') return { s: 'live', label: `Set ${Math.max(1, (m.sets || []).length)}` };
    return { s: 'upcoming' };
  }
  function score(m, now = Date.now()) {
    const st = status(m, now).s;
    if (st === 'upcoming' || st === 'off' || m.fh == null) return null;
    return { h: m.fh, a: m.fa };
  }

  // Sets gagnés de chaque côté à partir d'un score écrit « 6-3 4-6 7-6 ».
  function setsOf(txt) {
    let a = 0, b = 0;
    for (const s of String(txt).split(' ')) {
      const [x, y] = s.split('-').map(Number);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      // Set gagné = plus de jeux (les sets courts de la Next Gen se jouent en 4 jeux).
      if (x > y) a++; else if (y > x) b++;
    }
    return [a, b];
  }

  // Derniers matchs d'un joueur : [date, adversaire, gagné, score vu du joueur, tournoi, tour, surface].
  function form(id, n = 5, before = Date.now()) {
    const t = teams[id];
    if (!t || !t.last) return [];
    return t.last.filter(x => x[0] < before).slice(0, n).map(x => {
      const [gf, ga] = setsOf(x[3]);
      return {
        match: { id: null, kickoff: x[0], league: x[4], round: x[5], surf: x[6], home: id, away: x[1], fh: gf, fa: ga },
        home: true, opp: team(x[1]), gf, ga, score: x[3], res: x[2] ? 'V' : 'D', surf: x[6], league: x[4], round: x[5],
      };
    });
  }

  // Face-à-face : liste de matchs (le vainqueur en « home »), du plus récent au plus ancien.
  function h2h(a, b, before = Date.now()) {
    const k = a < b ? a + '|' + b : b + '|' + a;
    return (data.h2h && data.h2h[k] || []).filter(x => x[0] < before).map(x => {
      const [gf, ga] = setsOf(x[2]);
      const lose = x[1] === a ? b : a;
      return { kickoff: x[0], home: x[1], away: lose, fh: gf, fa: ga, score: x[2], league: x[3], surf: x[4], round: x[5] };
    }).sort((x, y) => y.kickoff - x.kickoff);
  }

  function days() {
    const keys = new Set(shown.map(m => U.dayKey(m.kickoff)));
    return [...keys].sort();
  }

  return {
    sport: 'tennis', demo: false,
    updated: data.updated || null,
    books: [], booksFor: () => [],
    leagues: () => shownLeagues,
    allLeagues: () => leagues,
    league: id => L(id) || { id, name: 'Tournoi', tour: '', surf: 'hard' },
    team, match: id => byId[id], matches: () => matches,
    matchesOn: key => shown.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar: () => [], events: () => [],
    standings: () => [], form, h2h, setsOf,
    roundLabel: m => m.round || '',
    rankings: tour => ((data.rankings && data.rankings[tour]) || []).filter(id => teams[id]).map(team),
    matrix: () => data.matrix || {},
    profOf: id => (data.profOf || {})[id] || (teams[id] && teams[id].prof && teams[id].prof.main) || null,
    ai: () => null,
    pred: id => (data.preds && data.preds[id]) || null,
    hasPreds: () => !!(data.preds && Object.keys(data.preds).length),
    alerts: () => (data.alerts || []).filter(a => Date.now() - a.at < DAY).map(a => a.msg),
    counts: data.counts || {},
  };
};
App.tennisLive = () => (App.tennisData ? App.tennisCore(App.tennisData) : null);
