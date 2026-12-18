// Données d'EXEMPLE pour le football, utilisées tant qu'il n'y a pas de vraies données
// (fichier data/football.js absent). Tout est inventé : résultats, scores en direct, cotes.
App.footballSample = (() => {
  const U = App.util;

  const BOOKS = [
    { id: 'a', name: 'Bookmaker A' },
    { id: 'b', name: 'Bookmaker B' },
    { id: 'c', name: 'Bookmaker C' },
    { id: 'd', name: 'Bookmaker D' },
  ];

  // [nom, attaque, défense, abréviation] : forces cachées servant à simuler les matchs.
  const LEAGUES = [
    { id: 'fr1', name: 'Ligue 1', country: 'France', flag: '🇫🇷', teams: [
      ['Paris SG', 1.95, 0.72, 'PSG'], ['Marseille', 1.5, 0.95, 'OM'], ['Monaco', 1.55, 1.0, 'ASM'],
      ['Lille', 1.35, 0.88, 'LIL'], ['Lyon', 1.4, 1.05, 'OL'], ['Nice', 1.2, 0.95, 'NIC'],
      ['Lens', 1.25, 0.95, 'RCL'], ['Rennes', 1.25, 1.1, 'REN'], ['Strasbourg', 1.1, 1.15, 'RCS'],
      ['Nantes', 0.92, 1.25, 'FCN']] },
    { id: 'en1', name: 'Premier League', country: 'Angleterre', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', teams: [
      ['Man City', 1.85, 0.78, 'MCI'], ['Arsenal', 1.75, 0.72, 'ARS'], ['Liverpool', 1.8, 0.85, 'LIV'],
      ['Chelsea', 1.45, 0.95, 'CHE'], ['Tottenham', 1.4, 1.1, 'TOT'], ['Newcastle', 1.4, 0.95, 'NEW'],
      ['Aston Villa', 1.35, 1.0, 'AVL'], ['Man United', 1.2, 1.05, 'MUN'], ['Brighton', 1.25, 1.1, 'BHA'],
      ['Everton', 0.95, 1.15, 'EVE']] },
    { id: 'es1', name: 'Liga', country: 'Espagne', flag: '🇪🇸', teams: [
      ['Real Madrid', 1.85, 0.75, 'RMA'], ['Barcelone', 1.9, 0.85, 'BAR'], ['Atlético Madrid', 1.45, 0.75, 'ATM'],
      ['Athletic Bilbao', 1.25, 0.9, 'ATH'], ['Villarreal', 1.35, 1.05, 'VIL'], ['Real Sociedad', 1.15, 0.95, 'RSO'],
      ['Betis', 1.2, 1.05, 'BET'], ['Séville', 1.05, 1.1, 'SEV'], ['Valence', 1.0, 1.1, 'VAL'],
      ['Gérone', 1.15, 1.2, 'GIR']] },
    { id: 'it1', name: 'Serie A', country: 'Italie', flag: '🇮🇹', teams: [
      ['Inter', 1.8, 0.72, 'INT'], ['Naples', 1.55, 0.85, 'NAP'], ['Juventus', 1.45, 0.8, 'JUV'],
      ['Milan', 1.5, 0.95, 'MIL'], ['Atalanta', 1.6, 0.95, 'ATA'], ['Roma', 1.3, 0.92, 'ROM'],
      ['Lazio', 1.3, 1.0, 'LAZ'], ['Fiorentina', 1.2, 1.0, 'FIO'], ['Bologne', 1.2, 1.0, 'BOL'],
      ['Turin', 1.0, 1.1, 'TOR']] },
    { id: 'de1', name: 'Bundesliga', country: 'Allemagne', flag: '🇩🇪', teams: [
      ['Bayern', 2.1, 0.8, 'FCB'], ['Leverkusen', 1.75, 0.85, 'B04'], ['Dortmund', 1.65, 1.0, 'BVB'],
      ['Leipzig', 1.6, 0.95, 'RBL'], ['Stuttgart', 1.5, 1.05, 'VFB'], ['Francfort', 1.45, 1.05, 'SGE'],
      ['Fribourg', 1.2, 1.05, 'SCF'], ['Wolfsburg', 1.15, 1.15, 'WOB'], ['Brême', 1.1, 1.2, 'SVW'],
      ['Mönchengladbach', 1.2, 1.2, 'BMG']] },
  ];

  const today = U.startOfDay(new Date());
  const seedBase = U.hash(U.dayKey(today));
  const teams = {};
  const matches = [];

  function roundRobin(n) {
    const ids = [...Array(n).keys()], rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = ids[i], b = ids[n - 1 - i];
        pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      ids.splice(1, 0, ids.pop());
    }
    return rounds;
  }

  function price(p, margin, r) {
    const noise = 1 + (r() - 0.5) * 0.1;
    return Math.max(1.01, Math.round(100 / (p * (1 + margin) * noise)) / 100);
  }

  function makeOdds(lh, la, r) {
    const t = App.model.probs(lh, la), odds = {};
    for (const b of BOOKS) {
      const margin = 0.04 + r() * 0.04, o = {};
      for (const k of ['1', 'X', '2', 'O25', 'U25', 'BTTS_Y', 'BTTS_N']) o[k] = price(t[k], margin, r);
      odds[b.id] = o;
    }
    return odds;
  }

  // Historique de 34 journées (une tous les 3 jours, la dernière hier), puis aujourd'hui et demain.
  const TODAY_ROUND = 34; // index (base 0) de la journée du jour
  LEAGUES.forEach((L, li) => {
    const r = U.rng(seedBase ^ U.hash(L.id));
    const ids = L.teams.map((t, i) => {
      const id = L.id + '-' + i;
      teams[id] = { id, name: t[0], att: t[1], def: t[2], short: t[3], league: L.id };
      return id;
    });
    const order = ids.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const half = roundRobin(order.length);
    const rounds = half.concat(half.map(rd => rd.map(p => [p[1], p[0]])));

    for (let ri = 0; ri <= TODAY_ROUND + 1; ri++) {
      const day = ri < TODAY_ROUND
        ? U.addDays(today, -1 - (TODAY_ROUND - 1 - ri) * 3)
        : U.addDays(today, ri - TODAY_ROUND);
      rounds[ri % rounds.length].forEach((p, mi) => {
        const home = order[p[0]], away = order[p[1]];
        const ko = new Date(day);
        ko.setHours(13 + mi * 2, li * 20, 0, 0);
        const lh = 1.3 * teams[home].att * teams[away].def;
        const la = 1.05 * teams[away].att * teams[home].def;
        const fh = U.poissonSample(lh, r), fa = U.poissonSample(la, r);
        const goals = [];
        for (let g = 0; g < fh; g++) goals.push({ min: 1 + Math.floor(r() * 90), side: 'home' });
        for (let g = 0; g < fa; g++) goals.push({ min: 1 + Math.floor(r() * 90), side: 'away' });
        goals.sort((x, y) => x.min - y.min);
        const m = {
          id: L.id + '-' + (ri + 1) + '-' + mi, league: L.id, round: (ri % rounds.length) + 1,
          home, away, kickoff: +ko, fh, fa, goals,
        };
        if (ri >= TODAY_ROUND - 1) m.odds = makeOdds(lh, la, r);
        matches.push(m);
      });
    }
  });

  return App.footballCore({
    demo: true,
    leagues: LEAGUES.map(({ id, name, country, flag }) => ({ id, name, country, flag })),
    teams, matches, books: BOOKS,
  });
})();
