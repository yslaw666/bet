// Réglages et paris enregistrés dans le navigateur (localStorage).
App.store = (() => {
  const KEY = 'yslawbet:v1';
  const DEFAULT_SETTINGS = {
    bankroll: 100,   // capital consacré aux paris, en €
    threshold: 7,    // valeur minimale (%) pour signaler un value bet
    kelly: 0.25,     // fraction de Kelly appliquée
    maxStake: 5,     // mise maximale en % de la bankroll
    books: null,     // bookmakers cochés (null = bookmakers français par défaut)
  };

  let state = load();

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      // Version 2 : le seuil par défaut passe de 5 % à 7 % (on garde un seuil choisi à la main).
      if (s && !s.v && s.settings && s.settings.threshold === 5) s.settings.threshold = 7;
      if (s) return { settings: { ...DEFAULT_SETTINGS, ...s.settings }, bets: s.bets || [], favs: s.favs || [], combo: s.combo || [] };
    } catch (e) { /* stockage indisponible ou illisible */ }
    return { settings: { ...DEFAULT_SETTINGS }, bets: [], favs: [], combo: [] };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 2, ...state })); } catch (e) { /* ignore */ }
  }

  return {
    settings: () => state.settings,
    setSettings(patch) { Object.assign(state.settings, patch); save(); },
    bets: () => state.bets,
    addBet(b) {
      const bet = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        created: Date.now(), status: 'pending', ...b };
      state.bets.unshift(bet);
      save();
      return bet;
    },
    updateBet(id, patch) {
      const b = state.bets.find(x => x.id === id);
      if (b) { Object.assign(b, patch); save(); }
    },
    removeBet(id) { state.bets = state.bets.filter(x => x.id !== id); save(); },
    clearBets() { state.bets = []; save(); },
    // Équipes favorites (identifiants d'équipes).
    favs: () => state.favs,
    isFav: id => state.favs.includes(id),
    toggleFav(id) {
      state.favs = state.favs.includes(id) ? state.favs.filter(x => x !== id) : state.favs.concat(id);
      save();
      return state.favs.includes(id);
    },
    // Combiné en préparation : [{ matchId, k }], une sélection par match.
    combo: () => state.combo,
    setCombo(list) { state.combo = list; save(); },
  };
})();
