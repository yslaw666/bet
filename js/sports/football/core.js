// Cœur commun du football : à partir d'une liste de matchs (démo ou réelle), fournit
// statut, score, classement, forme, face-à-face et modèle de prédiction.
//
// data = {
//   demo: bool, updated: ms | null,
//   leagues: [{ id, name, country, flag }],
//   teams: { id: { id, name, short, crest?, league } },
//   matches: [{ id, league, round, home, away, kickoff, status?, minute?, fh, fa, goals?, odds? }],
//   books: [{ id, name }],
// }
// status (données réelles) : 'upcoming' | 'live' | 'ht' | 'ft' | 'off' (reporté / annulé).
// Sans status (démo), le statut est déduit de l'heure du coup d'envoi.
App.footballCore = data => {
  const U = App.util;
  const MIN = 60000;
  const MATCH_SPAN = 110 * MIN; // durée d'un match, mi-temps comprise
  const { leagues, teams, matches, books } = data;
  matches.sort((a, b) => a.kickoff - b.kickoff);
  const byId = {};
  for (const m of matches) byId[m.id] = m;

  // Statut estimé à partir de l'heure : 1re mi-temps, pause, 2e mi-temps, fin.
  function byClock(m, now) {
    const e = (now - m.kickoff) / MIN;
    if (e < 0) return { s: 'upcoming' };
    if (e < 47) return { s: 'live', min: Math.max(1, Math.ceil(e)) };
    if (e < 62) return { s: 'ht', min: 45 };
    if (e < 110) return { s: 'live', min: Math.min(90, Math.ceil(e - 17)) };
    return { s: 'ft', min: 90 };
  }

  function status(m, now = Date.now()) {
    if (!m.status) return byClock(m, now);
    if (m.status === 'ft') return { s: 'ft', min: 90 };
    if (m.status === 'off') return { s: 'off' };
    if (m.status === 'ht') return { s: 'ht', min: 45 };
    const clock = byClock(m, now);
    if (m.status === 'live') return { s: 'live', min: m.minute || (clock.s === 'live' ? clock.min : 90) };
    // « à venir » dans les données, mais l'heure est passée : le match a sans doute commencé
    // depuis la dernière mise à jour.
    if (clock.s === 'live' || clock.s === 'ht') return clock;
    return { s: 'upcoming' };
  }

  function score(m, now = Date.now()) {
    const st = status(m, now);
    if (st.s === 'upcoming' || st.s === 'off') return null;
    if (m.goals && st.s !== 'ft') {
      const seen = m.goals.filter(g => g.min <= st.min);
      return { h: seen.filter(g => g.side === 'home').length, a: seen.filter(g => g.side === 'away').length };
    }
    if (m.fh == null || m.fa == null) return null;
    return { h: m.fh, a: m.fa };
  }

  function goalsSoFar(m, now = Date.now()) {
    if (!m.goals) return [];
    const st = status(m, now);
    if (st.s === 'upcoming' || st.s === 'off') return [];
    return st.s === 'ft' ? m.goals : m.goals.filter(g => g.min <= st.min);
  }

  // Terminé avant l'instant t (et donc connu à ce moment-là).
  const finishedBy = (x, t) => x.kickoff + MATCH_SPAN <= t && status(x).s === 'ft' && x.fh != null && x.fa != null;

  // Modèle : matchs du championnat terminés avant le coup d'envoi, en partant de la saison dernière (data.prevSeason).
  const fitCache = new Map();
  let prior;
  function fitFor(m) {
    const key = m.league + '@' + m.kickoff;
    if (!fitCache.has(key)) {
      const hist = matches.filter(x => x.league === m.league && finishedBy(x, m.kickoff));
      const lg = leagues.find(l => l.id === m.league);
      const opts = { at: m.kickoff, ...(App.footballModelOpts || {}) };
      if (!('prior' in opts)) {
        if (prior === undefined) prior = App.model.priorFrom && App.model.priorFrom(data.prevSeason && data.prevSeason.list);
        opts.prior = lg && lg.cup ? null : prior;
      }
      fitCache.set(key, App.model.fit(hist, opts));
    }
    return fitCache.get(key);
  }


  function standings(leagueId, now = Date.now()) {
    const rows = {};
    const row = id => rows[id] || (rows[id] = { team: teams[id], p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 });
    // Coupe : le classement ne compte que la phase de ligue, avec tous les clubs qui y jouent.
    const inTable = m => m.league === leagueId && (!m.stage || m.stage === 'LEAGUE_STAGE');
    for (const id in teams) if (teams[id].league === leagueId) row(id);
    for (const m of matches) if (inTable(m) && teams[m.home] && teams[m.away]) { row(m.home); row(m.away); }
    for (const m of matches) {
      if (!inTable(m) || !finishedBy(m, now)) continue;
      const h = rows[m.home], a = rows[m.away];
      if (!h || !a) continue;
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

  // Jours affichés : une semaine en arrière, dix jours en avant.
  function days() {
    const today = U.startOfDay(new Date());
    const from = +U.addDays(today, -7), to = +U.addDays(today, 11);
    const keys = new Set(matches.filter(m => m.kickoff >= from && m.kickoff < to).map(m => U.dayKey(m.kickoff)));
    return [...keys].sort();
  }

  // Bookmakers qui proposent des cotes pour ce match.
  const booksFor = m => (m.odds ? books.filter(b => m.odds[b.id]) : []);

  // Buteurs de la saison d'un club, avec leur part des buts de l'équipe dans la compétition d'où ils viennent.
  // share = buts du joueur / buts de l'équipe ; le reste (« autres ») couvre les autres joueurs et les csc.
  const scorerCache = {};
  // before : seulement les buts marqués avant cette date (feuilles de match ESPN), pour juger honnêtement
  // un match déjà joué sans utiliser ce qu'on a appris ensuite.
  function scorersFor(teamId, before) {
    if (before != null) return scorersBefore(teamId, before);
    if (scorerCache[teamId]) return scorerCache[teamId];
    const x = data.scorers && data.scorers[teamId];
    if (!x || !x.list.length) return null;
    let tg = 0;
    for (const m of matches) {
      if (m.league !== x.league || m.fh == null || status(m).s !== 'ft') continue;
      if (m.home === teamId) tg += m.fh; else if (m.away === teamId) tg += m.fa;
    }
    const tot = Math.max(tg, x.list.reduce((s, p) => s + p.g, 0));
    if (!tot) return null;
    const list = x.list.map(p => ({ ...p, share: p.g / tot }));
    return (scorerCache[teamId] = { list, teamGoals: tot, league: x.league });
  }

  function scorersBefore(teamId, before) {
    const key = teamId + '@' + before;
    if (scorerCache[key] !== undefined) return scorerCache[key];
    const sc = data.scored || {};
    const same = (a, b) => (App.spots ? App.spots.samePlayer(a, b) : a === b);
    // Saison en cours : depuis le 1er juillet qui précède le match.
    const d = new Date(before), y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
    const from = Date.UTC(y, 6, 1);
    const ms = matches.filter(x => (x.home === teamId || x.away === teamId) && x.status === 'ft' && x.fh != null && x.kickoff >= from && x.kickoff < before && sc[x.id]);
    let tg = 0;
    const by = [];
    for (const x of ms) {
      const side = x.home === teamId ? 'h:' : 'a:';
      tg += x.home === teamId ? x.fh : x.fa;
      for (const e of sc[x.id]) {
        if (!e.startsWith(side)) continue;
        const n = e.slice(2);
        let p = by.find(q => same(q.name, n));
        if (!p) by.push(p = { name: n, g: 0, ms: new Set() });
        p.g++; p.ms.add(x.id);
      }
    }
    if (!tg || !by.length) return (scorerCache[key] = null);
    // Photos et numéros : repris de la liste de la saison quand c'est le même joueur.
    const cur = (data.scorers && data.scorers[teamId] && data.scorers[teamId].list) || [];
    const list = by.sort((a, b) => b.g - a.g).slice(0, 12).map(p => {
      const c = cur.find(q => same(q.name, p.name)) || {};
      // Peu de matchs joués : part ramenée vers 0 (un joueur à 3 buts sur 6 ne marque pas la moitié des buts).
      return { ...c, name: c.name || p.name, g: p.g, pm: ms.length, sm: p.ms.size, share: p.g / (tg + 8), before: true };
    });
    return (scorerCache[key] = { list, teamGoals: tg, before: true });
  }

  // « Journée 12 », « 8es de finale »…
  const STAGES = { LEAGUE_STAGE: 'Phase de ligue', GROUP_STAGE: 'Phase de groupes', PLAYOFFS: 'Barrages', LAST_32: '16es de finale',
    LAST_16: '8es de finale', QUARTER_FINALS: 'Quarts de finale', SEMI_FINALS: 'Demi-finales', FINAL: 'Finale' };
  function roundLabel(m) {
    if (m.stage && m.stage !== 'LEAGUE_STAGE' && m.stage !== 'GROUP_STAGE') return STAGES[m.stage] || '';
    return m.round ? `Journée ${m.round}` : '';
  }

  return {
    roundLabel, scorersFor,
    // Analyse IA écrite à l'avance pour ce match (scripts/ai.mjs), s'il y en a une.
    ai: id => (data.ai && data.ai[id]) || null,
    // État de l'écriture des analyses (limite gratuite atteinte…), pour expliquer une analyse manquante.
    aiQuota: () => data.aiQuota || null,
    // Face-à-face des 3 dernières saisons et joueurs qui ont déjà marqué contre l'adversaire (ESPN).
    vs: id => (data.vs && data.vs[id]) || null,
    // Buteurs d'un match joué (« h:Nom » ou « a:Nom »), relevés sur ESPN.
    scored: id => (data.scored && data.scored[id]) || null,
    // Pronostic enregistré avant le match (scripts/preds.mjs), pour la page Bilan.
    pred: id => (data.preds && data.preds[id]) || null,
    // Anomalies des sources corrigées pendant les dernières 24 h (affichées dans le bandeau).
    alerts: () => (data.alerts || []).filter(a => Date.now() - a.at < 864e5).map(a => a.msg),
    hasPreds: () => !!(data.preds && Object.keys(data.preds).length),
    demo: !!data.demo,
    updated: data.updated || null,
    oddsUpdated: data.oddsUpdated || null,
    books,
    booksFor,
    leagues: () => leagues,
    league: id => leagues.find(l => l.id === id),
    team: id => teams[id],
    match: id => byId[id],
    matches: () => matches,
    matchesOn: key => matches.filter(m => U.dayKey(m.kickoff) === key),
    days, status, score, goalsSoFar, fitFor, standings, form, h2h,
  };
};
