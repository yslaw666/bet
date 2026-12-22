// Cœur commun du rugby : à partir des données (data/rugby.js, produit par scripts/fetch-rugby.mjs), fournit
// statut, score, classement avec bonus, forme, face-à-face, marqueurs d'essais et compositions.
//
// match : { id, league, round?, home, away, kickoff, status, minute?, fh, fa,
//           tries?: { h, a }, ev?: [{ k: 'try'|'ptry'|'con'|'pen'|'drop'|'yc'|'rc', side, min, p? }],
//           lineup?: { home: [{ n, j, pos }], away }, odds?, lines?: { s, t } }
App.rugbyCore = data => {
  const U = App.util;
  const MIN = 60000;
  const MATCH_SPAN = 100 * MIN;
  const { leagues, teams, matches } = data;
  const books = data.books || [];
  matches.sort((a, b) => a.kickoff - b.kickoff);
  const byId = {};
  for (const m of matches) byId[m.id] = m;

  function byClock(m, now) {
    const e = (now - m.kickoff) / MIN;
    if (e < 0) return { s: 'upcoming' };
    if (e < 42) return { s: 'live', min: Math.max(1, Math.ceil(e)) };
    if (e < 57) return { s: 'ht', min: 40 };
    if (e < 100) return { s: 'live', min: Math.min(80, Math.ceil(e - 17)) };
    return { s: 'ft', min: 80 };
  }
  function status(m, now = Date.now()) {
    if (m.status === 'ft') return { s: 'ft', min: 80 };
    if (m.status === 'off') return { s: 'off' };
    if (m.status === 'ht') return { s: 'ht', min: 40 };
    const clock = byClock(m, now);
    if (m.status === 'live') return { s: 'live', min: m.minute || (clock.s === 'live' ? clock.min : 80) };
    if (clock.s === 'live' || clock.s === 'ht') return clock;
    return { s: 'upcoming' };
  }
  function score(m, now = Date.now()) {
    const st = status(m, now);
    if (st.s === 'upcoming' || st.s === 'off' || m.fh == null || m.fa == null) return null;
    return { h: m.fh, a: m.fa };
  }
  // Actions de jeu affichées sous le score : essais, pénalités, drops, cartons.
  const goalsSoFar = () => [];
  function events(m, now = Date.now()) {
    const st = status(m, now).s;
    if (st === 'upcoming' || st === 'off' || !m.ev) return [];
    return m.ev.filter(e => e.k !== 'con');
  }

  const finishedBy = (x, t) => x.kickoff + MATCH_SPAN <= t && x.status === 'ft' && x.fh != null && x.fa != null;
  const L = id => leagues.find(l => l.id === id);

  // Le détail des points est parfois incomplet (une pénalité ou une transformation oubliée) : le nombre d'essais
  // reste fiable si le reste du score peut s'écrire avec des transformations (2 pts, au plus une par essai) et des pénalités (3 pts).
  function fits(score, tries) {
    const r = score - 5 * tries;
    if (r < 0) return false;
    for (let c = 0; c <= tries && 2 * c <= r; c++) if ((r - 2 * c) % 3 === 0) return true;
    return false;
  }
  const triesKnown = m => !!m.tries && (!m.partial || (fits(m.fh, m.tries.h) && fits(m.fa, m.tries.a)));

  // Bonus offensif / défensif d'une équipe dans un match terminé (null si on ne connaît pas les essais).
  function bonus(m, side, lg = L(m.league)) {
    const b = (lg && lg.bonus) || { tries: 4, def: 7 };
    const pf = side === 'home' ? m.fh : m.fa, pa = side === 'home' ? m.fa : m.fh;
    const ok = triesKnown(m);
    const tf = ok ? (side === 'home' ? m.tries.h : m.tries.a) : null;
    const ta = ok ? (side === 'home' ? m.tries.a : m.tries.h) : null;
    let bo = null;
    if (tf != null) bo = b.tryDiff ? (pf > pa && tf - ta >= b.tryDiff ? 1 : 0) : (tf >= b.tries ? 1 : 0);
    const bd = pf < pa && pa - pf <= b.def ? 1 : 0;
    return { bo, bd };
  }

  // Classement : 4 pts la victoire, 2 le nul, + bonus. En coupe : la phase de poules seulement.
  function standings(leagueId, now = Date.now()) {
    const lg = L(leagueId);
    const rows = {};
    const row = id => rows[id] || (rows[id] = { team: teams[id], p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, tf: 0, ta: 0, bo: 0, bd: 0, pts: 0, noTries: 0 });
    for (const id in teams) if (teams[id].league === leagueId) row(id);
    for (const m of matches) if (m.league === leagueId && teams[m.home] && teams[m.away]) { row(m.home); row(m.away); }
    for (const m of matches) {
      if (m.league !== leagueId || !finishedBy(m, now)) continue;
      for (const side of ['home', 'away']) {
        const r = rows[m[side]];
        const pf = side === 'home' ? m.fh : m.fa, pa = side === 'home' ? m.fa : m.fh;
        r.p++; r.gf += pf; r.ga += pa;
        if (m.tries) { r.tf += side === 'home' ? m.tries.h : m.tries.a; r.ta += side === 'home' ? m.tries.a : m.tries.h; }
        if (pf > pa) { r.w++; r.pts += 4; } else if (pf < pa) r.l++; else { r.d++; r.pts += 2; }
        const b = bonus(m, side, lg);
        if (b.bo == null) r.noTries++; else { r.bo += b.bo; r.pts += b.bo; }
        r.bd += b.bd; r.pts += b.bd;
      }
    }
    const list = Object.values(rows);
    const overall = (x, y) => (y.gf - y.ga) - (x.gf - x.ga) || y.tf - x.tf || y.gf - x.gf || x.team.name.localeCompare(y.team.name);
    if (!(lg && lg.bonus && lg.bonus.tryDiff)) return list.sort((x, y) => y.pts - x.pts || overall(x, y));
    // Top 14 / Pro D2 : à égalité de points, on départage d'abord par les matchs entre les équipes à égalité
    // (points de classement, puis différence de points), puis par la différence générale.
    const groups = new Map();
    for (const r of list) (groups.get(r.pts) || groups.set(r.pts, []).get(r.pts)).push(r);
    const mini = {};
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const ids = new Set(g.map(r => r.team.id));
      for (const r of g) mini[r.team.id] = { pts: 0, diff: 0 };
      for (const m of matches) {
        if (m.league !== leagueId || !finishedBy(m, now) || !ids.has(m.home) || !ids.has(m.away)) continue;
        for (const side of ['home', 'away']) {
          const x = mini[m[side]];
          const pf = side === 'home' ? m.fh : m.fa, pa = side === 'home' ? m.fa : m.fh;
          const b = bonus(m, side, lg);
          x.pts += (pf > pa ? 4 : pf === pa ? 2 : 0) + (b.bo || 0) + b.bd;
          x.diff += pf - pa;
        }
      }
    }
    const h2hCmp = (x, y) => (mini[x.team.id] && mini[y.team.id]
      ? mini[y.team.id].pts - mini[x.team.id].pts || mini[y.team.id].diff - mini[x.team.id].diff : 0);
    return list.sort((x, y) => y.pts - x.pts || h2hCmp(x, y) || overall(x, y));
  }

  function form(teamId, n = 5, before = Date.now()) {
    return matches
      .filter(m => (m.home === teamId || m.away === teamId) && finishedBy(m, before))
      .sort((a, b) => b.kickoff - a.kickoff)
      .slice(0, n)
      .map(m => {
        const home = m.home === teamId;
        const gf = home ? m.fh : m.fa, ga = home ? m.fa : m.fh;
        const tf = m.tries ? (home ? m.tries.h : m.tries.a) : null, ta = m.tries ? (home ? m.tries.a : m.tries.h) : null;
        return { match: m, home, opp: teams[home ? m.away : m.home], gf, ga, tf, ta, res: gf > ga ? 'V' : gf < ga ? 'D' : 'N' };
      });
  }
  function h2h(a, b, before = Date.now()) {
    return matches
      .filter(m => ((m.home === a && m.away === b) || (m.home === b && m.away === a)) && finishedBy(m, before))
      .sort((x, y) => y.kickoff - x.kickoff);
  }
  function days() {
    const today = U.startOfDay(new Date());
    const from = +U.addDays(today, -7), to = +U.addDays(today, 11);
    const keys = new Set(matches.filter(m => m.kickoff >= from && m.kickoff < to).map(m => U.dayKey(m.kickoff)));
    return [...keys].sort();
  }
  const booksFor = m => (m.odds ? books.filter(b => m.odds[b.id]) : []);

  // Historique pour le modèle : matchs terminés avant le coup d'envoi, dans les compétitions de clubs
  // (ou internationales pour un match international).
  // Les clubs partent des forces de la saison dernière (data.prevSeason).
  const fitCache = new Map();
  let prior;
  function fitFor(m) {
    const lg = L(m.league);
    const intl = !!(lg && lg.intl);
    const key = (intl ? 'i' : 'c') + '@' + m.kickoff;
    if (!fitCache.has(key)) {
      const hist = matches.filter(x => !!(L(x.league) || {}).intl === intl && finishedBy(x, m.kickoff));
      const opts = { ...(App.rugbyModelOpts || {}) };
      if (!intl && !('prior' in opts)) {
        if (prior === undefined) prior = App.rugbyModel.priorFrom(data.prevSeason && data.prevSeason.list, leagues);
        opts.prior = prior;
      }
      fitCache.set(key, App.rugbyModel.fit(hist, leagues, opts));
    }
    return fitCache.get(key);
  }

  // Marqueurs d'essais d'un club. Si la composition est connue, on ne garde que les joueurs retenus.
  // Match joué : seulement les essais marqués avant ce match (pour un bilan honnête).
  function scorersFor(teamId, m) {
    if (m && m.status === 'ft') return scorersBefore(teamId, m);
    const x = data.scorers && data.scorers[teamId];
    if (!x || !x.list.length) return null;
    const side = m && m.lineup ? (m.home === teamId ? 'home' : m.away === teamId ? 'away' : null) : null;
    const lu = side && m.lineup[side];
    const inLu = lu ? new Map(lu.map(p => [p.n, p])) : null;
    const tot = Math.max(1, x.tries);
    const list = x.list.filter(p => p.t > 0).map(p => {
      const sel = inLu ? inLu.get(p.name) : null;
      return { ...p, share: p.t / tot, sel: inLu ? (sel ? (sel.j <= 15 ? 'tit' : 'remp') : 'abs') : null, j: sel ? sel.j : null };
    });
    return { list, teamTries: x.tries, played: x.played, lineup: !!inLu };
  }

  const sbCache = {};
  function scorersBefore(teamId, m) {
    const key = teamId + '@' + m.kickoff;
    if (sbCache[key] !== undefined) return sbCache[key];
    const d = new Date(m.kickoff), y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
    const from = Date.UTC(y, 6, 1);
    const ms = matches.filter(x => (x.home === teamId || x.away === teamId) && x.status === 'ft' && x.kickoff >= from && x.kickoff < m.kickoff
      && x.ev && x.ev.some(e => e.k === 'try' && e.p));
    const by = new Map();
    let tt = 0;
    for (const x of ms) {
      const side = x.home === teamId ? 'home' : 'away';
      const lu = x.lineup && x.lineup[side];
      for (const e of x.ev) {
        if ((e.k !== 'try' && e.k !== 'ptry') || e.side !== side) continue;
        tt++;
        if (e.k !== 'try' || !e.p) continue;
        if (!by.has(e.p)) by.set(e.p, { name: e.p, pid: e.pid, t: 0, set: new Set() });
        const q = by.get(e.p); q.t++; q.set.add(x.id);
      }
      if (lu) for (const pl of lu) if (by.has(pl.n)) by.get(pl.n).seen = (by.get(pl.n).seen || 0) + 1;
    }
    if (!tt || !by.size) return (sbCache[key] = null);
    const cur = (data.scorers && data.scorers[teamId] && data.scorers[teamId].list) || [];
    const list = [...by.values()].sort((a, b) => b.t - a.t).slice(0, 15).map(q => {
      const c = cur.find(p => p.name === q.name) || {};
      return { ...c, name: q.name, pid: q.pid || c.pid, t: q.t, pm: Math.max(q.set.size, q.seen || ms.length), sm: q.set.size, share: q.t / (tt + 6), sel: null, j: null, before: true };
    });
    return (sbCache[key] = { list, teamTries: tt, played: ms.length, lineup: false, before: true });
  }

  // XV habituel d'un club avant un match : les 15 joueurs les plus souvent titulaires sur les compositions connues.
  // Renvoie ceux qui ne sont pas titulaires pour ce match (absents ou sur le banc), ou null si on manque de données.
  function regulars(m, teamId) {
    const side = x => (x.home === teamId ? 'home' : x.away === teamId ? 'away' : null);
    const s0 = side(m);
    if (!m.lineup || !s0 || !m.lineup[s0]) return null;
    const prev = matches.filter(x => x.lineup && x.kickoff < m.kickoff && side(x) && x.lineup[side(x)]);
    if (prev.length < 4) return null;
    const c = {};
    for (const x of prev) for (const p of x.lineup[side(x)]) if (p.j <= 15) c[p.n] = (c[p.n] || 0) + 1;
    const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 15);
    const now = new Map(m.lineup[s0].map(p => [p.n, p.j]));
    const out = top.filter(([n]) => !(now.get(n) <= 15)).map(([n, k]) => ({ n, starts: k, bench: now.has(n) }));
    return { games: prev.length, out };
  }

  function roundLabel(m) {
    if (m.round) return `Journée ${m.round}`;
    return '';
  }

  return {
    sport: 'rugby', roundLabel, scorersFor, regulars, bonus, events,
    ai: id => (data.ai && data.ai[id]) || null,
    aiQuota: () => data.aiQuota || null,
    // Pronostic enregistré avant le match (scripts/preds.mjs), pour la page Bilan.
    pred: id => (data.preds && data.preds[id]) || null,
    // Anomalies des sources corrigées pendant les dernières 24 h (affichées dans le bandeau).
    alerts: () => (data.alerts || []).filter(a => Date.now() - a.at < 864e5).map(a => a.msg),
    hasPreds: () => !!(data.preds && Object.keys(data.preds).length),
    demo: false,
    updated: data.updated || null,
    oddsUpdated: data.oddsUpdated || null,
    books, booksFor,
    leagues: () => leagues,
    league: L,
    team: id => teams[id],
    match: id => byId[id],
    matches: () => matches,
    matchesOn: key => matches.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar, fitFor, standings, form, h2h,
  };
};
App.rugbyLive = () => (App.rugbyData ? App.rugbyCore(App.rugbyData) : null);
