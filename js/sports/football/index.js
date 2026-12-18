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

  // Probabilité « du marché » : moyenne des cotes des bookmakers, marge retirée, par groupe de paris.
  // Seuls les bookmakers qui cotent toutes les issues d'un groupe comptent.
  function marketProbs(m) {
    if (!m.odds) return null;
    const out = {};
    for (const g of [...new Set(markets.map(mk => mk.group))]) {
      const ks = markets.filter(mk => mk.group === g).map(mk => mk.k);
      const bks = P().booksFor(m).filter(b => ks.every(k => m.odds[b.id][k] > 1));
      if (!bks.length) continue;
      const raw = ks.map(k => bks.reduce((s, b) => s + 1 / m.odds[b.id][k], 0) / bks.length);
      const tot = raw.reduce((s, x) => s + x, 0);
      ks.forEach((k, i) => { out[k] = raw[i] / tot; });
    }
    return out;
  }

  // Poids du modèle face au marché : les bookmakers se trompent rarement de beaucoup,
  // donc on ne garde qu'un tiers environ de l'avis du modèle. Cela évite les faux value bets.
  const MODEL_WEIGHT = 0.35;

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
      for (const b of P().booksFor(m)) {
        const o = m.odds[b.id][mk.k];
        if (o && (!best || o > best.o)) best = { o, book: b };
      }
      const value = best ? p * best.o - 1 : null;
      const k = best ? App.model.kelly(p, best.o) : 0;
      const stake = Math.min(k * s.kelly, s.maxStake / 100) * s.bankroll;
      return { mk, label: marketLabel(mk, m), p, model: pred[mk.k], market: mkt && mkt[mk.k], fair: 1 / p, best, value, stake: Math.round(stake * 100) / 100 };
    });
    return { pred: est, model: pred, market: mkt, rows, fit };
  }

  App.sports = App.sports || {};
  App.sports.football = {
    id: 'football', name: 'Football', icon: '⚽',
    provider: App.footballLive() || App.footballSample, markets, outcome, marketLabel, analyse,
  };
})();

// Liste des sports affichés dans l'en-tête. Les sports « soon » ne sont pas encore branchés.
App.sportList = [
  { id: 'football', name: 'Football', icon: '⚽' },
  { id: 'tennis', name: 'Tennis', icon: '🎾', soon: true },
  { id: 'basket', name: 'Basket', icon: '🏀', soon: true },
  { id: 'rugby', name: 'Rugby', icon: '🏉', soon: true },
];
App.sport = () => App.sports.football;
