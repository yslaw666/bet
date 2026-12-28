// Déclaration du sport « Hockey » : buts attendus de chaque équipe (loi de Poisson), prolongation comprise.
(() => {
  const P = () => App.sports.hockey.provider;
  const markets = [
    { k: '1', group: 'Vainqueur', short: '1', label: 'Victoire {home}' },
    { k: '2', group: 'Vainqueur', short: '2', label: 'Victoire {away}' },
  ];
  const outcome = (k, h, a) => (k === '1' ? h > a : k === '2' ? a > h : null);
  const marketLabel = (mk, m) => mk.label.replace('{home}', P().team(m.home).name).replace('{away}', P().team(m.away).name);
  const pois = (l, k) => { let f = Math.exp(-l); for (let i = 1; i <= k; i++) f *= l / i; return f; };
  const N = 11;
  // Grille des scores au bout du temps réglementaire, puis prolongation : un but de plus pour l'un des deux.
  function grid(lh, la) {
    const g = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) g.push({ i, j, p: pois(lh, i) * pois(la, j) });
    const sh = lh / (lh + la);
    return { g, sh,
      tOver: t => g.reduce((s, x) => s + x.p * (x.i + x.j + (x.i === x.j ? 1 : 0) > t ? 1 : 0), 0),
      over: v => g.reduce((s, x) => s + x.p * (x.i === x.j ? (1 > v ? sh : 0) + (-1 > v ? 1 - sh : 0) : (x.i - x.j > v ? 1 : 0)), 0),
      team: (side, t) => g.reduce((s, x) => s + x.p * ((side === 'h' ? x.i : x.j) > t ? 1 : 0), 0), // buts d'une équipe (sans le but des tirs au but)
      tie: g.reduce((s, x) => s + (x.i === x.j ? x.p : 0), 0),
    };
  }
  const cache = new Map();
  const W = 0.6; // poids des cotes du bookmaker quand on les a
  function analyse(m) {
    const key = m.id + '|' + (P().updated || 0);
    if (cache.has(key)) return cache.get(key);
    const saved = P().pred(m.id), pr = m.pr || null;
    let mu = pr ? { h: pr.h, a: pr.a } : saved && saved.mu ? { h: saved.mu[0], a: saved.mu[1] } : null;
    let res = { pred: null, rows: [], model: null };
    if (mu) {
      // Lignes du bookmaker (DraftKings via ESPN) : on cale le total de buts et le favori sur elles (60 %).
      const bl = m.bl;
      let G = grid(mu.h, mu.a);
      if (bl && bl.t != null && bl.to && bl.to[0] > 1 && bl.to[1] > 1) {
        const q = (1 / bl.to[0]) / (1 / bl.to[0] + 1 / bl.to[1]);
        let lo = 0.6, hi = 1.6;
        for (let it = 0; it < 30; it++) { const k = (lo + hi) / 2; if (grid(mu.h * k, mu.a * k).tOver(bl.t) < q) lo = k; else hi = k; }
        const k = Math.pow((lo + hi) / 2, W);
        mu = { h: mu.h * k, a: mu.a * k };
      }
      if (bl && bl.ml && bl.ml[0] > 1 && bl.ml[1] > 1) {
        const q = (1 / bl.ml[0]) / (1 / bl.ml[0] + 1 / bl.ml[1]), tot = mu.h + mu.a;
        let lo = 0.15, hi = 0.85;
        for (let it = 0; it < 30; it++) { const s = (lo + hi) / 2; if (grid(tot * s, tot * (1 - s)).over(0) < q) lo = s; else hi = s; }
        const s0 = mu.h / tot, s = (1 - W) * s0 + W * (lo + hi) / 2;
        mu = { h: tot * s, a: tot * (1 - s) };
      }
      G = grid(mu.h, mu.a);
      const p1 = G.over(0), pred = { 1: p1, 2: 1 - p1 };
      res = { pred, model: pred, market: null, mu, margin: mu.h - mu.a, total: mu.h + mu.a, tOver: G.tOver, over: G.over, team: G.team, tie: G.tie, grid: G.g,
        rows: markets.map(mk => ({ mk, label: marketLabel(mk, m), p: pred[mk.k], model: pred[mk.k], market: null, fair: 1 / pred[mk.k], best: null, value: null, stake: 0 })) };
    }
    cache.set(key, res);
    return res;
  }
  // Joueurs de chaque équipe : buts, passes et points par match (récents surtout), et chance de marquer,
  // de faire une passe décisive, de faire au moins un point dans ce match (loi de Poisson, ajustée aux buts
  // attendus de son équipe face à cet adversaire). Joueurs absents (liste ESPN) écartés.
  const plCache = new Map();
  function players(m) {
    const key = m.id + '|' + (P().updated || 0);
    if (plCache.has(key)) return plCache.get(key);
    const an = analyse(m), box = P().box();
    const out = { h: [], a: [] };
    if (!an.pred || !box) { plCache.set(key, out); return out; }
    for (const side of ['h', 'a']) {
      const tid = side === 'h' ? m.home : m.away, oid = side === 'h' ? m.away : m.home;
      const ms = P().matches().filter(x => x.status === 'ft' && x.kickoff < m.kickoff && (x.home === tid || x.away === tid) && box[x.id]).sort((a, b) => b.kickoff - a.kickoff);
      if (ms.length < 5) continue;
      const gf = ms.slice(0, 20).reduce((t, x) => t + (x.home === tid ? x.fh : x.fa), 0) / Math.min(20, ms.length);
      const adj = Math.max(0.8, Math.min(1.25, (side === 'h' ? an.mu.h : an.mu.a) / Math.max(1.5, gf)));
      const inj = P().injuries(tid).filter(x => /Absent|Suspendu|Peu probable/.test(x.s)).map(x => x.n);
      const by = new Map();
      for (const x of ms) {
        const sd = x.home === tid ? 0 : 1;
        for (const r of box[x.id]) {
          if (r[0] !== sd) continue;
          if (!by.has(r[1])) by.set(r[1], { pid: r[1], name: P().playerName(r[1]), g: [] });
          by.get(r[1]).g.push({ min: r[2], gl: r[3], as: r[4], sog: r[5], opp: sd ? x.home : x.away, t: x.kickoff });
        }
      }
      const recent = new Set(ms.slice(0, 5).flatMap(x => box[x.id].filter(r => r[0] === (x.home === tid ? 0 : 1)).map(r => r[1])));
      for (const pl of by.values()) {
        const g = pl.g, n = g.length;
        if (n < 8 || !recent.has(pl.pid) || !pl.name || inj.some(x => App.spots && App.spots.samePlayer ? App.spots.samePlayer(x, pl.name) : x === pl.name)) continue;
        const rate = (l, k) => l.reduce((t, x) => t + x[k], 0) / l.length;
        const l10 = g.slice(0, 10);
        const w = (k) => 0.55 * rate(l10, k) + 0.45 * rate(g, k);
        // Buts : séries courtes trompeuses, on se fie surtout à la saison, rapprochée d'un joueur moyen (0,25 but par match).
        const gs = 0.3 * rate(l10, 'gl') + 0.7 * rate(g, 'gl'), gRate = (n * gs + 12 * 0.25) / (n + 12);
        const as = 0.3 * rate(l10, 'as') + 0.7 * rate(g, 'as'), aRate = (n * as + 12 * 0.3) / (n + 12);
        const lg = gRate * adj, la = aRate * adj, lp = lg + la;
        const vs = g.filter(x => x.opp === oid);
        // Chance de pointer : la loi de Poisson tasse trop les joueurs réguliers (une vedette qui pointe 8 matchs sur 10
        // n'avait que 65 %). On la corrige avec sa part de matchs avec un point (saison et 10 derniers),
        // coefficients ajustés sur 8 800 feuilles de match NHL et vérifiés sur 3 900 autres.
        const lgt = x => Math.log(x / (1 - x)), sig = z => 1 / (1 + Math.exp(-z));
        const fS = (g.filter(x => x.gl + x.as > 0).length + 0.42 * 6) / (n + 6);
        const f10 = (l10.filter(x => x.gl + x.as > 0).length + 0.42 * 4) / (l10.length + 4);
        const pP0 = 1 - Math.exp(-lp);
        // Même correction pour marquer et pour faire une passe (part de matchs avec un but / une passe), vérifiée pareil.
        const cl = x => Math.min(0.97, Math.max(0.03, x));
        const share = (k, pr) => [(g.filter(x => x[k] > 0).length + pr * 6) / (n + 6), (l10.filter(x => x[k] > 0).length + pr * 4) / (l10.length + 4)];
        const [gS, g10s] = share('gl', 0.2), [aS, a10s] = share('as', 0.27);
        const pG = sig(-0.036 + 0.672 * lgt(cl(1 - Math.exp(-lg))) + 0.497 * lgt(gS) - 0.11 * lgt(g10s));
        const pA = sig(0.101 + 0.89 * lgt(cl(1 - Math.exp(-la))) + 0.352 * lgt(aS) - 0.157 * lgt(a10s));
        const pP = sig(0.043 + 0.948 * lgt(cl(pP0)) + 0.436 * lgt(fS) - 0.103 * lgt(f10));
        out[side].push({ ...pl, side, n, toi: rate(l10, 'min'), gpg: rate(g, 'gl'), apg: rate(g, 'as'), ppg: rate(g, 'gl') + rate(g, 'as'),
          g10: l10.reduce((t, x) => t + x.gl, 0), a10: l10.reduce((t, x) => t + x.as, 0), p10: l10.reduce((t, x) => t + x.gl + x.as, 0), n10: l10.length,
          pG, pA, pP, vs });
      }
      out[side].sort((x, y) => y.pP - x.pP);
    }
    plCache.set(key, out);
    return out;
  }

  // Pointeurs conseillés : 2 par équipe. On part de la chance de faire au moins un point dans ce match,
  // puis on tient compte de la forme du moment (5 derniers matchs, série en cours) et de ses matchs contre cet adversaire.
  function pointers(m) {
    const pl = players(m), out = { h: [], a: [] };
    for (const side of ['h', 'a']) {
      const rows = pl[side].map(p => {
        const g = p.g, l5 = g.slice(0, 5);
        const pts = x => x.gl + x.as;
        const f5 = l5.reduce((t, x) => t + pts(x), 0), w5 = l5.filter(x => pts(x) > 0).length;
        let streak = 0; for (const x of g) { if (pts(x) > 0) streak++; else break; }
        const season = g.filter(x => pts(x) > 0).length / g.length;
        const vs = p.vs || [], vsW = vs.filter(x => pts(x) > 0).length, vsP = vs.reduce((t, x) => t + pts(x), 0);
        // Bonus forme : écart entre les 5 derniers matchs et la saison ; bonus adversaire : seulement à partir de 2 matchs.
        const formB = Math.max(-0.08, Math.min(0.08, 0.12 * (w5 / Math.max(1, l5.length) - season)));
        const vsB = vs.length >= 2 ? Math.max(-0.06, Math.min(0.08, 0.1 * (vsW / vs.length - season))) : 0;
        const score = p.pP + formB + vsB + Math.min(0.03, streak * 0.01);
        const why = [];
        why.push(`${f5} pt${f5 > 1 ? 's' : ''} sur ses ${l5.length} derniers matchs (a pointé dans ${w5})`);
        if (streak >= 3) why.push(`série en cours : ${streak} matchs de suite avec un point`);
        if (vs.length) why.push(`contre cet adversaire : ${vsP} pt${vsP > 1 ? 's' : ''} en ${vs.length} match${vs.length > 1 ? 's' : ''} (a pointé dans ${vsW})`);
        why.push(`${Math.round(season * 100)} % de ses matchs avec un point cette saison · ${p.toi ? Math.round(p.toi) + ' min de jeu' : ''}`.replace(/ · $/, ''));
        return { ...p, f5, w5, n5: l5.length, streak, vsN: vs.length, vsW, vsP, season, score, why };
      }).filter(p => p.pP >= 0.35 && !(App.usLineups && App.usLineups.out(m, p.name, side))).sort((x, y) => y.score - x.score);
      out[side] = rows.slice(0, 2);
    }
    return out;
  }

  App.sports = App.sports || {};
  App.sports.hockey = {
    id: 'hockey', name: 'Hockey', icon: '🏒',
    provider: App.hockeyLive(), markets, outcome, marketLabel, analyse, players, pointers,
    myBooks: () => new Set(), netOdds: (b, o) => o, FR_BOOKS: [],
    unit: 'buts', unitOne: 'match de hockey',
    noDraw: true, noOdds: true,
    rankTxt: x => `${x.crank === 1 ? '1er' : x.crank + 'e'}${x.team.conf ? ' ' + (x.team.conf === 'est' ? 'Est' : 'Ouest') : ''} · ${x.pts} pts`,
    conf: [0.7, 0.58],
    tabs: [{ id: 'analyse', label: '★ Analyse' }, { id: 'ia', label: '✦ Paris' }, { id: 'score', label: 'Buts et joueurs' }, { id: 'forme', label: 'Forme' }, { id: 'classement', label: 'Classement' }],
    credits: 'NHL : ESPN · modèle yslaw Bet',
  };
})();
