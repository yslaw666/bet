// Simulation d'un match, rejouée 100 000 fois (méthode de Monte-Carlo).
// Chaque simulation tire la forme du jour des deux équipes (incertitude sur les buts attendus),
// le nombre de buts de chaque équipe (loi de Poisson) puis la minute de chaque but.
App.sim = (() => {
  const U = App.util;
  const N = 100000;
  const FORM_SD = 0.15;      // incertitude sur les buts attendus d'un match à l'autre
  const FIRST_HALF = 0.45;   // part des buts marqués en 1re mi-temps
  const cache = new Map();

  // Buts attendus (domicile, extérieur) qui reproduisent au mieux les probabilités estimées
  // (1, N, 2 et plus de 2,5 buts), pour que la simulation colle à l'analyse.
  function fitLambdas(target) {
    let best = null;
    for (let lh = 0.2; lh <= 4.01; lh += 0.05) {
      for (let la = 0.2; la <= 4.01; la += 0.05) {
        const p = App.model.probs(lh, la);
        const err = (p['1'] - target['1']) ** 2 + (p.X - target.X) ** 2 + (p['2'] - target['2']) ** 2 +
          0.5 * (p.O25 - target.O25) ** 2;
        if (!best || err < best.err) best = { lh, la, err };
      }
    }
    return best;
  }

  function normal(r) {
    let u = 0;
    while (u === 0) u = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  }

  function run(lh, la, seed, n = N) {
    const r = U.rng(seed);
    const t0 = performance.now();
    const scores = new Map();
    const goals = new Array(7).fill(0);          // 0, 1, …, 6 buts et plus
    const htft = {};                              // « 1/1 », « N/2 »…
    let w = 0, d = 0, l = 0, btts = 0, o15 = 0, o25 = 0, o35 = 0, csH = 0, csA = 0;
    let firstH = 0, firstA = 0, sumGoals = 0;
    let wtnH = 0, wtnA = 0, by2H = 0, by2A = 0, twoH = 0, twoA = 0, htGoal = 0, htLeadH = 0, htLeadA = 0;
    const res = (x, y) => (x > y ? '1' : x < y ? '2' : 'N');

    for (let i = 0; i < n; i++) {
      const fh = lh * Math.exp(FORM_SD * normal(r) - FORM_SD * FORM_SD / 2);
      const fa = la * Math.exp(FORM_SD * normal(r) - FORM_SD * FORM_SD / 2);
      const h = U.poissonSample(fh, r), a = U.poissonSample(fa, r);
      // Minute de chaque but : on garde le score à la pause et l'équipe qui ouvre le score.
      let htH = 0, htA = 0, firstMin = 99, firstSide = 0;
      for (let g = 0; g < h + a; g++) {
        const first = r() < FIRST_HALF;
        const min = first ? 1 + r() * 45 : 46 + r() * 45;
        const home = g < h;
        if (first) home ? htH++ : htA++;
        if (min < firstMin) { firstMin = min; firstSide = home ? 1 : 2; }
      }
      if (h > a) w++; else if (h === a) d++; else l++;
      const t = h + a;
      sumGoals += t;
      goals[Math.min(t, 6)]++;
      if (h > 0 && a > 0) btts++;
      if (t > 1) o15++;
      if (t > 2) o25++;
      if (t > 3) o35++;
      if (a === 0) csH++;
      if (h === 0) csA++;
      if (h > a && a === 0) wtnH++;
      if (a > h && h === 0) wtnA++;
      if (h - a >= 2) by2H++;
      if (a - h >= 2) by2A++;
      if (h >= 2) twoH++;
      if (a >= 2) twoA++;
      if (htH + htA > 0) htGoal++;
      if (htH > htA) htLeadH++; else if (htA > htH) htLeadA++;
      if (firstSide === 1) firstH++; else if (firstSide === 2) firstA++;
      const key = Math.min(h, 9) + '-' + Math.min(a, 9);
      scores.set(key, (scores.get(key) || 0) + 1);
      const hf = res(htH, htA) + '/' + res(h, a);
      htft[hf] = (htft[hf] || 0) + 1;
    }

    const top = [...scores.entries()].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([s, c]) => ({ s, p: c / n }));
    const htftTop = Object.entries(htft).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, c]) => ({ k, p: c / n }));
    return {
      n, ms: Math.round(performance.now() - t0), lh, la,
      p1: w / n, pX: d / n, p2: l / n,
      top, goals: goals.map(c => c / n), avgGoals: sumGoals / n,
      btts: btts / n, o15: o15 / n, o25: o25 / n, o35: o35 / n,
      csH: csH / n, csA: csA / n,
      firstH: firstH / n, firstA: firstA / n, firstNone: 1 - (firstH + firstA) / n,
      htft: htftTop,
      wtnH: wtnH / n, wtnA: wtnA / n, by2H: by2H / n, by2A: by2A / n, twoH: twoH / n, twoA: twoA / n,
      htGoal: htGoal / n, htLeadH: htLeadH / n, htLeadA: htLeadA / n,
    };
  }

  // Simulation d'un match à partir des probabilités estimées par l'analyse (gardée en mémoire).
  function forMatch(m, est) {
    const key = m.id + '|' + ['1', 'X', '2', 'O25'].map(k => est[k].toFixed(4)).join(',');
    if (!cache.has(key)) {
      const { lh, la } = fitLambdas(est);
      cache.set(key, run(lh, la, U.hash(m.id)));
    }
    return cache.get(key);
  }

  return { run, forMatch, fitLambdas, N };
})();
