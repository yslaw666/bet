// Déclaration du sport « Basket » : vainqueur, écart et total de points (loi normale autour du score prévu).
(() => {
  const P = () => App.sports.basket.provider;
  const U = App.util;

  const markets = [
    { k: '1', group: 'Vainqueur', short: '1', label: 'Victoire {home}' },
    { k: '2', group: 'Vainqueur', short: '2', label: 'Victoire {away}' },
  ];
  const outcome = (k, h, a) => (k === '1' ? h > a : k === '2' ? a > h : null);
  const marketLabel = (mk, m) => mk.label.replace('{home}', P().team(m.home).name).replace('{away}', P().team(m.away).name);

  const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
  const Phi = x => 0.5 * (1 + erf(x / Math.SQRT2));

  const anCache = new Map();
  const MARKET_W = 0.7; // poids des lignes du bookmaker quand on les a
  function analyse(m) {
    const key = m.id + '|' + (P().updated || 0);
    if (anCache.has(key)) return anCache.get(key);
    const saved = P().pred(m.id);
    const pr = m.pr || null;
    let mu = pr ? { h: pr.h, a: pr.a } : saved && saved.mu ? { h: saved.mu[0], a: saved.mu[1] } : null;
    let p1 = pr && pr.p != null ? pr.p : saved && saved.p ? saved.p['1'] : null;
    // Lignes du bookmaker (NBA, via ESPN) : on part d'elles. Elles tiennent compte des absents et du marché,
    // notre modèle ne fait que les décaler un peu (30 %). Points de chaque équipe déduits du total et du handicap.
    const bl = m.bl;
    let mkt = null;
    if (mu && bl && bl.t != null && bl.s != null) {
      const W = MARKET_W, mh = (bl.t - bl.s) / 2, ma = (bl.t + bl.s) / 2;
      mkt = { h: mh, a: ma };
      mu = { h: (1 - W) * mu.h + W * mh, a: (1 - W) * mu.a + W * ma };
      if (p1 != null && bl.ml && bl.ml[0] > 1 && bl.ml[1] > 1) {
        const q = (1 / bl.ml[0]) / (1 / bl.ml[0] + 1 / bl.ml[1]);
        p1 = (1 - W) * p1 + W * q;
      }
    }
    let res;
    if (p1 == null || !mu) res = { pred: null, rows: [], model: null };
    else {
      const sd = (pr && pr.sd) || P().sd;
      const lg = (App.basketData.model && App.basketData.model.lg && App.basketData.model.lg[m.league]) || {};
      // Sans ligne de bookmaker (Euroligue, Betclic Élite), le total est moins sûr : marge d'erreur élargie.
      const sdt = Math.max(lg.sdt || 18, m.bl ? 0 : 21);
      const margin = mu.h - mu.a, total = mu.h + mu.a;
      // Probabilité que l'écart (domicile − extérieur) dépasse x, et que le total dépasse t.
      const over = x => 1 - Phi((x - margin) / sd);
      const tOver = t => 1 - Phi((t - total) / sdt);
      // Tranches d'écart pour chaque équipe.
      const bands = [[1, 5], [6, 10], [11, 15], [16, 99]];
      const mb = {
        h: bands.map(([a, b]) => ({ a, b, p: over(a - 0.5) - over(b + 0.5) })),
        a: bands.map(([a, b]) => ({ a, b, p: over(-b - 0.5) - over(-a + 0.5) })),
      };
      const line = Math.round(total) + 0.5;
      const tl = [-10, -5, 0, 5, 10].map(d => ({ t: line + d, p: tOver(line + d) }));
      const pred = { 1: p1, 2: 1 - p1 };
      res = {
        pred, model: pred, market: null, mu, sd, sdt, margin, total, mb, tl, over, tOver, mkt,
        rows: markets.map(mk => ({ mk, label: marketLabel(mk, m), p: pred[mk.k], model: pred[mk.k], market: null, fair: 1 / pred[mk.k], best: null, value: null, stake: 0 })),
      };
    }
    anCache.set(key, res);
    return res;
  }

  App.sports = App.sports || {};
  App.sports.basket = {
    id: 'basket', name: 'Basket', icon: '🏀',
    provider: App.basketLive(), markets, outcome, marketLabel, analyse,
    myBooks: () => new Set(), netOdds: (b, o) => o, FR_BOOKS: [],
    unit: 'points', unitOne: 'match de basket',
    noDraw: true, noOdds: true,
    // Badge sous le nom : « 3e Est · 18-7 » (NBA) ou « 2e · 10-3 ».
    rankTxt: x => `${x.crank === 1 ? '1er' : x.crank + 'e'}${x.team.conf ? ' ' + (x.team.conf === 'est' ? 'Est' : 'Ouest') : ''} · ${x.w}-${x.l}`,
    conf: [0.75, 0.6],
    tabs: [{ id: 'analyse', label: '★ Analyse' }, { id: 'ia', label: '✦ Paris' }, { id: 'score', label: 'Points et lignes' }, { id: 'forme', label: 'Forme' }, { id: 'classement', label: 'Classement' }],
    credits: 'NBA : ESPN · Betclic Élite et Euroligue : TheSportsDB · modèle yslaw Bet',
  };
})();
