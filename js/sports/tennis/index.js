// Déclaration du sport « Tennis » : vainqueur du match, scores en sets (calcul exact à partir du modèle Elo).
(() => {
  const P = () => App.sports.tennis.provider;

  const markets = [
    { k: '1', group: 'Vainqueur', short: '1', label: 'Victoire {home}' },
    { k: '2', group: 'Vainqueur', short: '2', label: 'Victoire {away}' },
  ];
  const outcome = (k, h, a) => (k === '1' ? h > a : k === '2' ? a > h : null);
  const marketLabel = (mk, m) => mk.label.replace('{home}', P().team(m.home).name).replace('{away}', P().team(m.away).name);

  // Scores en sets possibles et leur probabilité, à partir de s = probabilité que le joueur 1 gagne un set.
  function setScores(s, bo) {
    const need = bo === 5 ? 3 : 2;
    const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
    const out = [];
    for (let lost = 0; lost < need; lost++) {
      // Le gagnant prend le dernier set : C(need - 1 + lost, lost) façons d'arranger les sets perdus avant.
      const c = C(need - 1 + lost, lost);
      out.push({ h: need, a: lost, p: c * s ** need * (1 - s) ** lost });
      out.push({ h: lost, a: need, p: c * (1 - s) ** need * s ** lost });
    }
    return out.sort((x, y) => y.h - x.h || x.a - y.a);
  }

  const anCache = new Map();
  function analyse(m) {
    const key = m.id + '|' + (P().updated || 0);
    if (anCache.has(key)) return anCache.get(key);
    const saved = P().pred(m.id);
    const p1 = m.pr && m.pr.p != null ? m.pr.p : saved && saved.p ? saved.p['1'] : null;
    let res;
    if (p1 == null) res = { pred: null, rows: [], model: null };
    else {
      const bo = m.bo || 3;
      // Probabilité de gagner un set : donnée par le modèle, sinon retrouvée à partir de la probabilité du match.
      let s = m.pr && m.pr.s;
      if (s == null) {
        const f = x => (bo === 5 ? x ** 3 * (10 - 15 * x + 6 * x * x) : x * x * (3 - 2 * x));
        let lo = 0, hi = 1;
        for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (f(mid) < p1) lo = mid; else hi = mid; }
        s = (lo + hi) / 2;
      }
      const sets = setScores(s, bo);
      const need = bo === 5 ? 3 : 2;
      const full = sets.filter(x => x.h + x.a === 2 * need - 1).reduce((t, x) => t + x.p, 0);
      const pred = { 1: p1, 2: 1 - p1 };
      res = {
        pred, model: pred, market: null, s, sets, full,
        // Chaque joueur gagne au moins un set.
        oneSet: { h: 1 - sets.filter(x => x.h === 0).reduce((t, x) => t + x.p, 0), a: 1 - sets.filter(x => x.a === 0).reduce((t, x) => t + x.p, 0) },
        rows: markets.map(mk => ({ mk, label: marketLabel(mk, m), p: pred[mk.k], model: pred[mk.k], market: null, fair: 1 / pred[mk.k], best: null, value: null, stake: 0 })),
      };
    }
    anCache.set(key, res);
    return res;
  }

  App.sports = App.sports || {};
  App.sports.tennis = {
    id: 'tennis', name: 'Tennis', icon: '🎾',
    provider: App.tennisLive(), markets, outcome, marketLabel, analyse, setScores,
    myBooks: () => new Set(), netOdds: (b, o) => o, FR_BOOKS: [],
    unit: 'sets', unitOne: 'match de tennis',
    noDraw: true, noOdds: true, side1: 'le joueur cité en premier', win1: 'Victoire du joueur cité en premier', win2: 'Victoire de l’autre joueur',
    // Seuils des badges de confiance (probabilité du favori).
    conf: [0.72, 0.6],
    tabs: [{ id: 'analyse', label: '★ Facteurs clés' }, { id: 'ia', label: '✦ Paris' }, { id: 'style', label: 'Style de jeu' }, { id: 'forme', label: 'Forme' }, { id: 'h2h', label: 'H2H' }, { id: 'bilan', label: 'Bilan' }, { id: 'tournoi', label: 'Tournoi' }, { id: 'sets', label: 'Score en sets' }],
    credits: 'résultats et tableaux ESPN · modèle Elo yslaw Bet',
  };
})();
