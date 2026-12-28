// Déclaration du sport « Football » : marchés de paris, règles de résultat, analyse.
(() => {
  // Source active : vraies données si data/football.js est chargé, sinon démo.
  const P = () => App.sports.football.provider;

  const markets = [
    { k: '1', group: '1X2', short: '1', label: 'Victoire {home}' },
    { k: 'X', group: '1X2', short: 'X', label: 'Match nul' },
    { k: '2', group: '1X2', short: '2', label: 'Victoire {away}' },
    { k: 'O25', group: 'Buts', short: '+2,5', label: 'Plus de 2,5 buts' },
    { k: 'U25', group: 'Buts', short: '−2,5', label: 'Moins de 2,5 buts' },
    { k: 'BTTS_Y', group: 'Les deux marquent', short: 'LDM oui', label: 'Les deux équipes marquent' },
    { k: 'BTTS_N', group: 'Les deux marquent', short: 'LDM non', label: 'Au moins une équipe ne marque pas' },
  ];

  function outcome(k, h, a) {
    switch (k) {
      case '1': return h > a;
      case 'X': return h === a;
      case '2': return h < a;
      case 'O25': return h + a > 2;
      case 'U25': return h + a < 3;
      case 'BTTS_Y': return h > 0 && a > 0;
      case 'BTTS_N': return !(h > 0 && a > 0);
    }
    return null;
  }

  function marketLabel(mk, m) {
    return mk.label.replace('{home}', P().team(m.home).name).replace('{away}', P().team(m.away).name);
  }

  // Bourses de paris : la cote affichée ne compte pas la commission prise sur les gains.
  const EXCHANGES = { betfair_ex_eu: 0.05, betfair_ex_uk: 0.05, betfair_ex_au: 0.05, matchbook: 0.02, smarkets: 0.02 };
  // Bookmakers agréés en France, cochés par défaut dans « Mes bookmakers ».
  const FR_BOOKS = ['betclic_fr', 'unibet_fr', 'winamax_fr', 'pmu_fr', 'parionssport_fr', 'zebet_fr'];

  // Bookmakers retenus pour chercher les value bets : ceux cochés dans Réglages,
  // sinon les bookmakers français s'il y en a, sinon tous.
  function myBooks() {
    const chosen = App.store.settings().books;
    const ids = P().books.map(b => b.id);
    if (Array.isArray(chosen) && chosen.some(id => ids.includes(id))) return new Set(chosen);
    const fr = ids.filter(id => FR_BOOKS.includes(id));
    return new Set(fr.length ? fr : ids);
  }

  // Cote réellement touchée : commission des bourses retirée.
  const netOdds = (b, o) => (EXCHANGES[b.id] ? Math.round((1 + (o - 1) * (1 - EXCHANGES[b.id])) * 100) / 100 : o);

  const median = xs => {
    const a = xs.slice().sort((x, y) => x - y), n = a.length;
    return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  };

  // Probabilité « du marché » : médiane des probabilités données par tous les bookmakers, marge retirée,
  // par groupe de paris. La médiane évite qu'un bookmaker très généreux fausse l'avis du marché.
  // Seuls les bookmakers qui cotent toutes les issues d'un groupe comptent.
  function marketProbs(m) {
    if (!m.odds) return null;
    const out = {};
    for (const g of [...new Set(markets.map(mk => mk.group))]) {
      const ks = markets.filter(mk => mk.group === g).map(mk => mk.k);
      const bks = P().booksFor(m).filter(b => ks.every(k => m.odds[b.id][k] > 1));
      if (!bks.length) continue;
      const raw = ks.map(k => median(bks.map(b => 1 / m.odds[b.id][k])));
      const tot = raw.reduce((s, x) => s + x, 0);
      ks.forEach((k, i) => { out[k] = raw[i] / tot; });
    }
    return out;
  }

  // Poids du modèle face au marché. Quand des cotes existent, on affiche la chance des bookmakers
  // (médiane, marge retirée), comme les applis de paris : ils connaissent blessés et compositions.
  // Notre modèle reste visible à part (« notre modèle ») et sert à repérer les écarts.
  const MODEL_WEIGHT = 0;
  // Au-delà de cet écart entre modèle et marché, le pari est signalé « à vérifier ».
  const DOUBT_GAP = 0.15;

  // Pour chaque pari : proba estimée, cote juste, meilleure cote, valeur, mise conseillée.
  function analyse(m) {
    const s = App.store.settings();
    const fit = P().fitFor(m);
    const pred = App.model.predict(fit, m.home, m.away);
    const mkt = marketProbs(m);
    const est = { ...pred };
    if (mkt) for (const mk of markets) if (mkt[mk.k] != null) est[mk.k] = MODEL_WEIGHT * pred[mk.k] + (1 - MODEL_WEIGHT) * mkt[mk.k];
    const rows = markets.map(mk => {
      const p = est[mk.k];
      let best = null;
      const mine = myBooks();
      for (const b of P().booksFor(m)) {
        if (!mine.has(b.id) || !m.odds[b.id][mk.k]) continue;
        const o = netOdds(b, m.odds[b.id][mk.k]);
        if (!best || o > best.o) best = { o, book: b };
      }
      const value = best ? p * best.o - 1 : null;
      const k = best ? App.model.kelly(p, best.o) : 0;
      const stake = Math.min(k * s.kelly, s.maxStake / 100) * s.bankroll;
      const market = mkt && mkt[mk.k];
      const doubt = market != null && Math.abs(pred[mk.k] - market) > DOUBT_GAP;
      return { mk, label: marketLabel(mk, m), p, model: pred[mk.k], market, doubt, fair: 1 / p, best, value, stake: Math.round(stake * 100) / 100 };
    });
    return { pred: est, model: pred, market: mkt, rows, fit };
  }

  App.sports = App.sports || {};
  App.sports.football = {
    id: 'football', name: 'Football', icon: '⚽',
    provider: App.footballLive() || App.footballSample, markets, outcome, marketLabel, analyse,
    myBooks, netOdds, FR_BOOKS,
  };
})();

// Liste des sports affichés dans l'en-tête. Les sports « soon » ne sont pas encore branchés.
App.sportList = [
  { id: 'football', name: 'Football', icon: '⚽' },
  { id: 'rugby', name: 'Rugby', icon: '🏉' },
  { id: 'tennis', name: 'Tennis', icon: '🎾' },
  { id: 'basket', name: 'Basket', icon: '🏀' },
  { id: 'volley', name: 'Volley', icon: '🏐' },
  { id: 'hockey', name: 'Hockey', icon: '🏒' },
];
// Sport affiché : choisi dans l'en-tête et gardé dans le navigateur.
App.sportId = (() => { try { return localStorage.getItem('yb.sport') || 'football'; } catch (e) { return 'football'; } })();
App.sport = () => (App.sports[App.sportId] && App.sports[App.sportId].provider ? App.sports[App.sportId] : App.sports.football);
App.setSport = (id, keep) => {
  App.sportId = id;
  if (keep) try { localStorage.setItem('yb.sport', id); } catch (e) { /* navigation privée */ }
};
