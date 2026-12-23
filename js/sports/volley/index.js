// Déclaration du sport « Volley » : vainqueur, score en sets (3-0, 3-1, 3-2), nombre de sets et total de points.
// s = chance de l'équipe qui reçoit de gagner un set (modèle), d'où tout le reste par un calcul exact.
(() => {
  const P = () => App.sports.volley.provider;

  const markets = [
    { k: '1', group: 'Vainqueur', short: '1', label: 'Victoire {home}' },
    { k: '2', group: 'Vainqueur', short: '2', label: 'Victoire {away}' },
  ];
  const outcome = (k, h, a) => (k === '1' ? h > a : k === '2' ? a > h : null);
  const marketLabel = (mk, m) => mk.label.replace('{home}', P().team(m.home).name).replace('{away}', P().team(m.away).name);

  // Scores en sets (3 sets gagnants). Le 5e set (tie-break à 15) est un peu plus aléatoire : chance rapprochée de 50 %.
  function setScores(s) {
    const s5 = 0.5 + (s - 0.5) * 0.85;
    const out = [
      { h: 3, a: 0, p: s ** 3 }, { h: 3, a: 1, p: 3 * s ** 3 * (1 - s) },
      { h: 0, a: 3, p: (1 - s) ** 3 }, { h: 1, a: 3, p: 3 * (1 - s) ** 3 * s },
    ];
    const two = 6 * s * s * (1 - s) * (1 - s);   // 2-2 après 4 sets
    out.push({ h: 3, a: 2, p: two * s5 }, { h: 2, a: 3, p: two * (1 - s5) });
    return out.sort((x, y) => y.h - x.h || x.a - y.a);
  }
  // Points d'un set : environ 45 en moyenne (25-20), plus serré quand les équipes se valent. Tie-break : environ 28.
  const ptsPerSet = s => 47 - 14 * Math.abs(s - 0.5);
  const SD_SET = 6;
  const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
  const Phi = x => 0.5 * (1 + erf(x / Math.SQRT2));

  const anCache = new Map();
  function analyse(m) {
    const key = m.id + '|' + (P().updated || 0);
    if (anCache.has(key)) return anCache.get(key);
    const saved = P().pred(m.id);
    let s = m.pr && m.pr.s != null ? m.pr.s : saved && saved.s != null ? saved.s : null;
    let res;
    if (s == null) res = { pred: null, rows: [], model: null };
    else {
      const sets = setScores(s);
      const sum = f => sets.filter(f).reduce((t, x) => t + x.p, 0);
      const p1 = sum(x => x.h === 3);
      const pred = { 1: p1, 2: 1 - p1 };
      const n = k => sum(x => x.h + x.a === k);
      const nSets = { 3: n(3), 4: n(4), 5: n(5) };
      const pps = ptsPerSet(s);
      // Total de points : mélange selon le nombre de sets (4 sets pleins, ou 4 + un tie-break).
      const comp = [[nSets[3], 3 * pps, Math.sqrt(3) * SD_SET], [nSets[4], 4 * pps, 2 * SD_SET], [nSets[5], 4 * pps + 28, Math.sqrt(4 * SD_SET * SD_SET + 16)]];
      const tOver = t => comp.reduce((a, [w, mu, sd]) => a + w * (1 - Phi((t - mu) / sd)), 0);
      const total = comp.reduce((a, [w, mu]) => a + w * mu, 0);
      res = {
        pred, model: pred, market: null, s, sets, nSets, total, tOver, pps,
        // Chaque équipe gagne au moins un set ; handicap de sets ±1,5 (gagner 3-0 / 3-1, ou perdre 2-3 au pire).
        oneSet: { h: 1 - sum(x => x.h === 0), a: 1 - sum(x => x.a === 0) },
        hcap: { h: sum(x => x.h - x.a >= 2), a: sum(x => x.a - x.h >= 2) },
        rows: markets.map(mk => ({ mk, label: marketLabel(mk, m), p: pred[mk.k], model: pred[mk.k], market: null, fair: 1 / pred[mk.k], best: null, value: null, stake: 0 })),
      };
    }
    anCache.set(key, res);
    return res;
  }

  App.sports = App.sports || {};
  App.sports.volley = {
    id: 'volley', name: 'Volley', icon: '🏐',
    provider: App.volleyLive(), markets, outcome, marketLabel, analyse, setScores,
    myBooks: () => new Set(), netOdds: (b, o) => o, FR_BOOKS: [],
    unit: 'sets', unitOne: 'match de volley',
    noDraw: true, noOdds: true,
    rankTxt: x => `${x.crank === 1 ? '1er' : x.crank + 'e'} · ${x.pts} pts`,
    conf: [0.75, 0.6],
    tabs: [{ id: 'analyse', label: '★ Analyse' }, { id: 'ia', label: '✦ Paris' }, { id: 'sets', label: 'Sets et points' }, { id: 'forme', label: 'Forme' }, { id: 'classement', label: 'Classement' }],
    credits: 'résultats TheSportsDB · modèle yslaw Bet',
  };
})();
