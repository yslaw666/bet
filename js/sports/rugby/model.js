// Modèle rugby : forces d'attaque et de défense (en points) calculées sur les matchs joués,
// puis simulation du match essai par essai (essais, transformations, pénalités).
App.rugbyModel = (() => {
  const PRIOR = 3;          // chaque équipe démarre avec 3 matchs « moyens » : évite les forces extrêmes en début de saison
  const TRY_SHARE = 0.62;   // part des points marqués sur essais (transformations comprises), en moyenne
  const CONV = 0.72;        // réussite moyenne des transformations

  const CUP_W = 0.5;        // un match de coupe d'Europe compte moitié (rotations, équipes B)
  const CAP = 35;           // écart plafonné à 35 points : un 77-17 ne pèse pas plus qu'un 52-17
  const PRIOR_K = 6;        // la saison dernière vaut 6 matchs au départ
  const PRIOR_SHRINK = 0.7; // et on la rapproche un peu de la moyenne (effectifs qui changent)

  // Score retenu pour le calcul des forces : écart plafonné.
  function capped(m, cap) {
    const d = m.fh - m.fa;
    if (!cap || Math.abs(d) <= cap) return [m.fh, m.fa];
    return d > 0 ? [m.fa + cap, m.fa] : [m.fh, m.fh + cap];
  }

  // Forces de départ tirées de la saison dernière.
  function priorFrom(prevList, leagues) {
    if (!prevList || !prevList.length) return null;
    const f = fit(prevList, leagues, { prior: null });
    const sh = x => 1 + PRIOR_SHRINK * (x - 1);
    const att = {}, def = {};
    for (const t in f.att) { att[t] = sh(f.att[t]); def[t] = sh(f.def[t]); }
    return { att, def };
  }

  function fit(hist, leagues, opts = {}) {
    const legacy = !!opts.legacy;
    const cupOf = {};
    for (const l of leagues) cupOf[l.id] = !!l.cup;
    const cupW = legacy ? 1 : opts.cupW ?? CUP_W, cap = legacy ? 0 : opts.cap ?? CAP;
    const prior = legacy ? null : opts.prior || null, K = opts.K ?? PRIOR_K;
    const lg = {};
    const L = id => lg[id] || (lg[id] = { h: 0, a: 0, n: 0 });
    for (const m of hist) { const x = L(m.league); x.h += m.fh; x.a += m.fa; x.n++; }
    const base = {};
    let allH = 0, allA = 0, allN = 0;
    for (const id in lg) { allH += lg[id].h; allA += lg[id].a; allN += lg[id].n; }
    const gh = allN ? allH / allN : 27, ga = allN ? allA / allN : 19;
    for (const l of leagues) {
      const x = lg[l.id] || { h: 0, a: 0, n: 0 };
      // Moyenne du championnat, rapprochée de la moyenne générale s'il y a peu de matchs.
      base[l.id] = { h: (x.h + 10 * gh) / (x.n + 10), a: (x.a + 10 * ga) / (x.n + 10) };
    }
    const teams = new Set();
    for (const m of hist) { teams.add(m.home); teams.add(m.away); }
    const att = {}, def = {};
    for (const t of teams) { att[t] = 1; def[t] = 1; }
    const avg = (gh + ga) / 2;
    for (let it = 0; it < 25; it++) {
      const sA = {}, eA = {}, sD = {}, eD = {};
      for (const t of teams) {
        const pa = prior && prior.att[t], pd = prior && prior.def[t];
        if (pa) { sA[t] = K * avg * pa; eA[t] = K * avg; sD[t] = K * avg * pd; eD[t] = K * avg; }
        else { sA[t] = PRIOR * avg; eA[t] = PRIOR * avg; sD[t] = PRIOR * avg; eD[t] = PRIOR * avg; }
      }
      for (const m of hist) {
        const b = base[m.league] || { h: gh, a: ga };
        const w = cupOf[m.league] ? cupW : 1;
        const [fh, fa] = capped(m, cap);
        sA[m.home] += w * fh; eA[m.home] += w * b.h * def[m.away];
        sA[m.away] += w * fa; eA[m.away] += w * b.a * def[m.home];
        sD[m.home] += w * fa; eD[m.home] += w * b.a * att[m.away];
        sD[m.away] += w * fh; eD[m.away] += w * b.h * att[m.home];
      }
      for (const t of teams) { att[t] = sA[t] / eA[t]; def[t] = sD[t] / eD[t]; }
    }
    // Style de jeu : part des points sur essais et réussite au pied (quand le détail est connu).
    const st = {};
    for (const m of hist) {
      if (!m.ev || m.partial) continue;
      for (const side of ['home', 'away']) {
        const t = m[side];
        const x = st[t] || (st[t] = { tp: 0, pts: 0, tries: 0, con: 0 });
        x.pts += side === 'home' ? m.fh : m.fa;
        for (const e of m.ev) {
          if (e.side !== side) continue;
          if (e.k === 'try') { x.tries++; x.tp += 5; } else if (e.k === 'ptry') x.tp += 7;
          else if (e.k === 'con') { x.con++; x.tp += 2; }
        }
      }
    }
    const style = {};
    for (const [t, x] of Object.entries(st)) {
      style[t] = {
        share: Math.min(0.85, Math.max(0.35, (x.tp + 60 * TRY_SHARE) / (x.pts + 60))),
        conv: (x.con + 8 * CONV) / (x.tries + 8),
      };
    }
    return { att, def, base, style, n: hist.length, gh, ga };
  }

  // Points attendus de chaque équipe.
  function expected(fit, m) {
    const b = fit.base[m.league] || { h: fit.gh, a: fit.ga };
    const a = t => fit.att[t] || 1, d = t => fit.def[t] || 1;
    return { h: b.h * a(m.home) * d(m.away), a: b.a * a(m.away) * d(m.home) };
  }
  const styleOf = (fit, t) => fit.style[t] || { share: TRY_SHARE, conv: CONV };

  // ---------- tirages ----------
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function poisson(r, l) {
    if (l <= 0) return 0;
    const L = Math.exp(-l);
    let k = 0, p = 1;
    do { k++; p *= r(); } while (p > L);
    return k - 1;
  }
  function normal(r) { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

  // Simule le match n fois. mu = points attendus { h, a } ; sty = style { h: {share, conv}, a } ; bonus = règles du championnat.
  function simulate(mu, sty, bonus, n = 100000, seed = 7) {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    const r = rng(seed);
    const lam = (m, s) => ({ t: (m * s.share) / (5 + 2 * s.conv), p: (m * (1 - s.share)) / 3, c: s.conv });
    const H = lam(mu.h, sty.h), A = lam(mu.a, sty.a);
    const SD_DOM = 0.2, SD_DAY = 0.12;
    const OFF = 60;
    const margin = new Float64Array(2 * OFF + 1), total = new Float64Array(161);
    const tH = new Float64Array(16), tA = new Float64Array(16);
    let p1 = 0, pX = 0, p2 = 0, boH = 0, boA = 0, bdH = 0, bdA = 0, firstH = 0, firstA = 0, sh = 0, sa = 0, both3 = 0;
    const bon = bonus || { tries: 4, def: 7 };
    for (let i = 0; i < n; i++) {
      const d = SD_DOM * normal(r);
      const fh = Math.exp(d - SD_DOM * SD_DOM / 2 + SD_DAY * normal(r) - SD_DAY * SD_DAY / 2);
      const fa = Math.exp(-d - SD_DOM * SD_DOM / 2 + SD_DAY * normal(r) - SD_DAY * SD_DAY / 2);
      const th = poisson(r, H.t * fh), ta = poisson(r, A.t * fa);
      let ch = 0, ca = 0;
      for (let k = 0; k < th; k++) if (r() < H.c) ch++;
      for (let k = 0; k < ta; k++) if (r() < A.c) ca++;
      const ph = poisson(r, H.p * Math.sqrt(fh)), pa = poisson(r, A.p * Math.sqrt(fa));
      const h = 5 * th + 2 * ch + 3 * ph, a = 5 * ta + 2 * ca + 3 * pa;
      sh += h; sa += a;
      const mg = h - a;
      margin[Math.max(-OFF, Math.min(OFF, mg)) + OFF]++;
      total[Math.min(160, h + a)]++;
      tH[Math.min(15, th)]++; tA[Math.min(15, ta)]++;
      if (mg > 0) p1++; else if (mg < 0) p2++; else pX++;
      if (bon.tryDiff ? (mg > 0 && th - ta >= bon.tryDiff) : th >= bon.tries) boH++;
      if (bon.tryDiff ? (mg < 0 && ta - th >= bon.tryDiff) : ta >= bon.tries) boA++;
      if (mg < 0 && -mg <= bon.def) bdH++;
      if (mg > 0 && mg <= bon.def) bdA++;
      if (th + ta) { const f = th / (th + ta); firstH += f; firstA += 1 - f; }
      if (th >= 3 && ta >= 3) both3++;
    }
    const norm = a => Array.from(a, x => x / n);
    return {
      n, ms: Math.round((typeof performance !== 'undefined' ? performance : Date).now() - t0),
      mu, lh: sh / n, la: sa / n, triesH: H.t, triesA: A.t,
      p1: p1 / n, pX: pX / n, p2: p2 / n,
      margin: norm(margin), OFF, total: norm(total), tH: norm(tH), tA: norm(tA),
      boH: boH / n, boA: boA / n, bdH: bdH / n, bdA: bdA / n, firstH: firstH / n, firstA: firstA / n, both3: both3 / n,
    };
  }

  // Probabilité que l'écart (domicile − extérieur) soit > x, et que le total soit > x.
  const marginOver = (r, x) => r.margin.reduce((s, p, i) => s + (i - r.OFF > x ? p : 0), 0);
  const totalOver = (r, x) => r.total.reduce((s, p, i) => s + (i > x ? p : 0), 0);
  const marginBetween = (r, lo, hi) => r.margin.reduce((s, p, i) => s + (i - r.OFF >= lo && i - r.OFF <= hi ? p : 0), 0);

  // Probabilité qu'un joueur marque (au moins 1 ou 2 essais) quand son équipe marque T essais (loi de T connue).
  function playerTry(dist, share) {
    let any = 0, two = 0;
    dist.forEach((p, t) => {
      const none = Math.pow(1 - share, t), one = t * share * Math.pow(1 - share, Math.max(0, t - 1));
      any += p * (1 - none);
      two += p * (1 - none - one);
    });
    return { any, two };
  }

  return { fit, priorFrom, expected, styleOf, simulate, marginOver, totalOver, marginBetween, playerTry, TRY_SHARE, CONV };
})();
