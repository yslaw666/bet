// Modèle de prédiction : forces d'attaque/défense + loi de Poisson.
// Il estime les probabilités de chaque issue à partir des matchs déjà joués.
App.model = (() => {
  const U = App.util;
  const MAX_GOALS = 10;
  const PRIOR_GAMES = 4; // ramène les équipes vers la moyenne quand il y a peu de matchs

  // matches : [{ home, away, fh, fa }] terminés
  function fit(matches) {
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
    return { avgH, avgA, teams, n };
  }

  // Probabilités pour des buts attendus lh (domicile) et la (extérieur).
  function probs(lh, la) {
    const ph = [], pa = [];
    for (let k = 0; k <= MAX_GOALS; k++) {
      ph[k] = U.poissonPmf(k, lh);
      pa[k] = U.poissonPmf(k, la);
    }
    let p1 = 0, pX = 0, p2 = 0, over = 0, btts = 0, best = { h: 0, a: 0, p: 0 }, tot = 0;
    for (let i = 0; i <= MAX_GOALS; i++) {
      for (let j = 0; j <= MAX_GOALS; j++) {
        const p = ph[i] * pa[j];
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
    return probs(f.avgH * h.att * a.def, f.avgA * a.att * h.def);
  }

  // Part de bankroll conseillée par le critère de Kelly (avant fraction).
  function kelly(p, odds) {
    const b = odds - 1;
    if (b <= 0) return 0;
    const f = (p * odds - 1) / b;
    return f > 0 ? f : 0;
  }

  return { fit, probs, predict, kelly };
})();
