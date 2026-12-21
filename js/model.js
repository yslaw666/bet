// Modèle de prédiction : forces d'attaque/défense + loi de Poisson.
// Il estime les probabilités de chaque issue à partir des matchs déjà joués.
App.model = (() => {
  const U = App.util;
  const MAX_GOALS = 10;
  const PRIOR_GAMES = 4; // ramène les équipes vers la moyenne quand il y a peu de matchs

  // Réglages du modèle (vérifiés sur toute la saison, voir le Bilan).
  const CFG = {
    // Essayés sans gain, donc écartés : avantage du terrain propre à chaque club, fatigue (3 jours de repos ou moins).
    HALF_LIFE: 150,     // jours : un match d'il y a 5 mois compte moitié moins que celui d'hier
    PRIOR_K: 10,        // la saison dernière vaut 10 matchs au départ
    PRIOR_SHRINK: 0.75, // rapprochée de la moyenne (mercato)
    PROMOTED: 0.85,     // un promu part avec une attaque et une défense plus faibles que la moyenne
    RHO: -0.1,          // correction des petits scores (0-0, 1-1 plus fréquents que la loi de Poisson)
  };

  // matches : [{ home, away, fh, fa, kickoff }] terminés.
  // opts : { at (date du match à prévoir), prior ({ att, def } de la saison dernière), legacy }
  // Forces calculées en tenant compte de l'adversaire (plusieurs passages), les matchs récents comptant plus.
  function fit(matches, opts = {}) {
    if (opts.legacy) return fitLegacy(matches);
    const at = opts.at || Date.now();
    const hl = opts.halfLife ?? CFG.HALF_LIFE;
    const w = m => (hl ? Math.pow(0.5, Math.max(0, at - m.kickoff) / 864e5 / hl) : 1);
    let W = 0, sH = 0, sA = 0;
    const ids = new Set();
    for (const m of matches) { const x = w(m); W += x; sH += x * m.fh; sA += x * m.fa; ids.add(m.home); ids.add(m.away); }
    const avgH = W ? sH / W : 1.5, avgA = W ? sA / W : 1.15;
    const prior = opts.prior || null, K = opts.K ?? CFG.PRIOR_K;
    const knownPrior = prior && Object.keys(prior.att).length;
    const att = {}, def = {}, gp = {};
    for (const t of ids) { att[t] = 1; def[t] = 1; gp[t] = 0; }
    for (const m of matches) { gp[m.home]++; gp[m.away]++; }
    const p0 = t => {
      if (prior && prior.att[t]) return [prior.att[t], prior.def[t], K];
      if (knownPrior) return [opts.promoted ?? CFG.PROMOTED, 2 - (opts.promoted ?? CFG.PROMOTED), K]; // promu
      return [1, 1, PRIOR_GAMES];
    };
    const mid = (avgH + avgA) / 2;
    for (let it = 0; it < 20; it++) {
      const nA = {}, dA = {}, nD = {}, dD = {};
      for (const t of ids) {
        const [a0, d0, k] = p0(t);
        nA[t] = k * mid * a0; dA[t] = k * mid; nD[t] = k * mid * d0; dD[t] = k * mid;
      }
      for (const m of matches) {
        const x = w(m);
        nA[m.home] += x * m.fh; dA[m.home] += x * avgH * def[m.away];
        nA[m.away] += x * m.fa; dA[m.away] += x * avgA * def[m.home];
        nD[m.home] += x * m.fa; dD[m.home] += x * avgA * att[m.away];
        nD[m.away] += x * m.fh; dD[m.away] += x * avgH * att[m.home];
      }
      for (const t of ids) { att[t] = nA[t] / dA[t]; def[t] = nD[t] / dD[t]; }
    }
    const teams = {};
    for (const t of ids) teams[t] = { att: att[t], def: def[t], gp: gp[t] };
    return { avgH, avgA, teams, n: matches.length, rho: opts.rho ?? CFG.RHO };
  }

  // Forces de départ tirées de la saison dernière.
  function priorFrom(list) {
    if (!list || !list.length) return null;
    const by = {};
    for (const m of list) (by[m.league] || (by[m.league] = [])).push(m);
    const att = {}, def = {};
    const sh = x => 1 + CFG.PRIOR_SHRINK * (x - 1);
    for (const ms of Object.values(by)) {
      const f = fit(ms, { at: Math.max(...ms.map(m => m.kickoff)), halfLife: 0, prior: null });
      for (const [t, x] of Object.entries(f.teams)) { att[t] = sh(x.att); def[t] = sh(x.def); }
    }
    return { att, def };
  }

  function fitLegacy(matches) {
    let n = 0, totH = 0, totA = 0;
    const raw = {};
    const T = id => raw[id] || (raw[id] = { gp: 0, gf: 0, ga: 0 });
    for (const m of matches) {
      n++; totH += m.fh; totA += m.fa;
      const h = T(m.home), a = T(m.away);
      h.gp++; a.gp++;
      h.gf += m.fh; h.ga += m.fa;
      a.gf += m.fa; a.ga += m.fh;
    }
    const avgH = n ? totH / n : 1.5;
    const avgA = n ? totA / n : 1.15;
    const avg = (avgH + avgA) / 2;
    const teams = {};
    for (const id in raw) {
      const x = raw[id];
      teams[id] = {
        att: (x.gf + PRIOR_GAMES * avg) / ((x.gp + PRIOR_GAMES) * avg),
        def: (x.ga + PRIOR_GAMES * avg) / ((x.gp + PRIOR_GAMES) * avg),
        gp: x.gp,
      };
    }
    return { avgH, avgA, teams, n, legacy: true };
  }

  // Probabilités pour des buts attendus lh (domicile) et la (extérieur).
  function probs(lh, la, rho = 0) {
    const ph = [], pa = [];
    for (let k = 0; k <= MAX_GOALS; k++) {
      ph[k] = U.poissonPmf(k, lh);
      pa[k] = U.poissonPmf(k, la);
    }
    let p1 = 0, pX = 0, p2 = 0, over = 0, btts = 0, best = { h: 0, a: 0, p: 0 }, tot = 0;
    for (let i = 0; i <= MAX_GOALS; i++) {
      for (let j = 0; j <= MAX_GOALS; j++) {
        let p = ph[i] * pa[j];
        // Correction de Dixon et Coles : un peu plus de 0-0 et de 1-1, un peu moins de 1-0 et 0-1.
        if (rho && i < 2 && j < 2) p *= i === 0 && j === 0 ? 1 - lh * la * rho : i === 1 && j === 1 ? 1 - rho : i === 0 ? 1 + la * rho : 1 + lh * rho;
        tot += p;
        if (i > j) p1 += p; else if (i === j) pX += p; else p2 += p;
        if (i + j > 2) over += p;
        if (i > 0 && j > 0) btts += p;
        if (p > best.p) best = { h: i, a: j, p };
      }
    }
    return {
      lh, la,
      '1': p1 / tot, X: pX / tot, '2': p2 / tot,
      O25: over / tot, U25: 1 - over / tot,
      BTTS_Y: btts / tot, BTTS_N: 1 - btts / tot,
      score: best,
    };
  }

  function predict(f, home, away) {
    const h = f.teams[home] || { att: 1, def: 1 };
    const a = f.teams[away] || { att: 1, def: 1 };
    return probs(f.avgH * h.att * a.def, f.avgA * a.att * h.def, f.legacy ? 0 : f.rho);
  }

  // Part de bankroll conseillée par le critère de Kelly (avant fraction).
  function kelly(p, odds) {
    const b = odds - 1;
    if (b <= 0) return 0;
    const f = (p * odds - 1) / b;
    return f > 0 ? f : 0;
  }

  return { fit, priorFrom, probs, predict, kelly, CFG };
})();
