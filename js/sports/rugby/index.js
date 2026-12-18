// Déclaration du sport « Rugby » : marchés (1X2, handicap, total de points), analyse et simulation.
(() => {
  const P = () => App.sports.rugby.provider;
  const RM = App.rugbyModel;
  const U = App.util;

  const markets = [
    { k: '1', group: '1X2', short: '1', label: 'Victoire {home}' },
    { k: 'X', group: '1X2', short: 'X', label: 'Match nul' },
    { k: '2', group: '1X2', short: '2', label: 'Victoire {away}' },
    { k: 'SH', group: 'Handicap', short: 'Hcp 1', label: '{home} {s}' },
    { k: 'SA', group: 'Handicap', short: 'Hcp 2', label: '{away} {-s}' },
    { k: 'TO', group: 'Points', short: '+pts', label: 'Plus de {t} points' },
    { k: 'TU', group: 'Points', short: '−pts', label: 'Moins de {t} points' },
  ];
  const line = x => (x > 0 ? '+' : x < 0 ? '−' : '') + U.fmt(Math.abs(x), Number.isInteger(x) ? 0 : 1);

  function outcome(k, h, a, m) {
    const s = m && m.lines ? m.lines.s : null, t = m && m.lines ? m.lines.t : null;
    switch (k) {
      case '1': return h > a;
      case 'X': return h === a;
      case '2': return h < a;
      case 'SH': return s == null ? null : h + s > a;
      case 'SA': return s == null ? null : a - s > h;
      case 'TO': return t == null ? null : h + a > t;
      case 'TU': return t == null ? null : h + a < t;
    }
    return null;
  }

  function marketLabel(mk, m) {
    const l = m.lines || {};
    return mk.label.replace('{home}', P().team(m.home).name).replace('{away}', P().team(m.away).name)
      .replace('{-s}', l.s != null ? line(-l.s) : '').replace('{s}', l.s != null ? line(l.s) : '')
      .replace('{t}', l.t != null ? U.fmt(l.t, 1) : '');
  }

  const EXCHANGES = { betfair_ex_eu: 0.05, betfair_ex_uk: 0.05, betfair_ex_au: 0.05, matchbook: 0.02, smarkets: 0.02 };
  const FR_BOOKS = ['betclic_fr', 'unibet_fr', 'winamax_fr', 'pmu_fr', 'parionssport_fr', 'zebet_fr'];
  function myBooks() {
    const chosen = App.store.settings().books;
    const ids = P().books.map(b => b.id);
    if (Array.isArray(chosen) && chosen.some(id => ids.includes(id))) return new Set(chosen);
    const fr = ids.filter(id => FR_BOOKS.includes(id));
    return new Set(fr.length ? fr : ids);
  }
  const netOdds = (b, o) => (EXCHANGES[b.id] ? Math.round((1 + (o - 1) * (1 - EXCHANGES[b.id])) * 100) / 100 : o);
  const median = xs => {
    const a = xs.slice().sort((x, y) => x - y), n = a.length;
    return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
  };

  // Avis des bookmakers, marge retirée (médiane des bookmakers qui cotent toutes les issues du groupe).
  function marketProbs(m) {
    if (!m.odds) return null;
    const out = {};
    const groups = [['1', 'X', '2'], ['SH', 'SA'], ['TO', 'TU']];
    for (const ks of groups) {
      let use = ks;
      let bks = P().booksFor(m).filter(b => use.every(k => m.odds[b.id][k] > 1));
      // Beaucoup de bookmakers ne cotent pas le nul au rugby : on se contente alors de 1 et 2.
      if (!bks.length && ks.length === 3) { use = ['1', '2']; bks = P().booksFor(m).filter(b => use.every(k => m.odds[b.id][k] > 1)); }
      if (!bks.length) continue;
      const raw = use.map(k => median(bks.map(b => 1 / m.odds[b.id][k])));
      const tot = raw.reduce((s, x) => s + x, 0);
      use.forEach((k, i) => { out[k] = raw[i] / tot; });
    }
    return Object.keys(out).length ? out : null;
  }

  // Inverse de la loi normale (approximation d'Acklam, suffisante ici).
  function probit(p) {
    p = Math.min(0.999, Math.max(0.001, p));
    const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
    const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
    const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
    const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
    const q = Math.min(p, 1 - p);
    let x;
    if (q > 0.02425) {
      const u = q - 0.5, r = u * u;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * u / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else {
      const u = Math.sqrt(-2 * Math.log(q));
      x = (((((c[0] * u + c[1]) * u + c[2]) * u + c[3]) * u + c[4]) * u + c[5]) / ((((d[0] * u + d[1]) * u + d[2]) * u + d[3]) * u + 1);
    }
    return p < 0.5 ? x : -x;
  }

  // Points attendus selon les bookmakers : écart déduit du handicap (ou du 1-2), total déduit de la ligne de points.
  const SD_MARGIN = 14, SD_TOTAL = 15;
  function marketMu(m, mkt, model) {
    if (!mkt) return null;
    const l = m.lines || {};
    let diff = null, tot = model.h + model.a;
    if (l.s != null && mkt.SH != null) diff = -l.s + SD_MARGIN * probit(mkt.SH);
    else if (mkt['1'] != null && mkt['2'] != null) diff = SD_MARGIN * probit(mkt['1'] / (mkt['1'] + mkt['2']));
    if (l.t != null && mkt.TO != null) tot = l.t + SD_TOTAL * probit(mkt.TO);
    if (diff == null) return null;
    return { h: Math.max(3, (tot + diff) / 2), a: Math.max(3, (tot - diff) / 2) };
  }

  const MODEL_WEIGHT = 0.25;
  const DOUBT_GAP = 0.15;

  function probsFrom(r, m) {
    const l = m.lines || {};
    const o = { '1': r.p1, X: r.pX, '2': r.p2 };
    if (l.s != null) { o.SH = RM.marginOver(r, -l.s); o.SA = 1 - o.SH - (Number.isInteger(l.s) ? RM.marginBetween(r, -l.s, -l.s) : 0); }
    if (l.t != null) { o.TO = RM.totalOver(r, l.t); o.TU = 1 - o.TO - (Number.isInteger(l.t) ? RM.totalOver(r, l.t - 1) - o.TO : 0); }
    return o;
  }

  // Simulation 100 000 fois, gardée en mémoire tant que les données du match ne changent pas.
  const simCache = new Map();
  function simFor(m, mu, n = 100000) {
    const fit = P().fitFor(m);
    const lg = P().league(m.league);
    const key = `${m.id}|${n}|${mu.h.toFixed(3)}|${mu.a.toFixed(3)}|${fit.n}`;
    if (!simCache.has(key)) {
      const sty = { h: RM.styleOf(fit, m.home), a: RM.styleOf(fit, m.away) };
      const r = RM.simulate(mu, sty, lg && lg.bonus, n, 7 + (Number(String(m.id).replace(/\D/g, '').slice(-6)) || 0));
      r.scorers = scorers(m, r);
      simCache.set(key, r);
    }
    return simCache.get(key);
  }

  // Marqueurs d'essais : chaque essai de l'équipe revient à un joueur au prorata de ses essais de la saison.
  function scorers(m, r) {
    const side = (teamId, dist) => {
      const x = P().scorersFor(teamId, m);
      if (!x) return [];
      return x.list.filter(p => p.sel !== 'abs').map(p => {
        // Remplaçant : moins de temps de jeu, on compte la moitié de sa part.
        const share = p.share * (p.sel === 'remp' ? 0.5 : 1);
        const t = RM.playerTry(dist, share);
        return { ...p, any: t.any, two: t.two };
      }).concat(x.list.filter(p => p.sel === 'abs').map(p => ({ ...p, any: 0, two: 0 })));
    };
    const h = side(m.home, r.tH), a = side(m.away, r.tA);
    return h.length || a.length ? { home: h, away: a } : null;
  }

  const anCache = new Map();
  function analyse(m) {
    const key = m.id + '|' + (P().updated || 0);
    if (anCache.has(key)) return anCache.get(key);
    const s = App.store.settings();
    const fit = P().fitFor(m);
    const modelMu = RM.expected(fit, m);
    const mkt = marketProbs(m);
    const mMu = marketMu(m, mkt, modelMu);
    const mu = mMu ? { h: MODEL_WEIGHT * modelMu.h + (1 - MODEL_WEIGHT) * mMu.h, a: MODEL_WEIGHT * modelMu.a + (1 - MODEL_WEIGHT) * mMu.a } : modelMu;
    const sim = simFor(m, mu, App.rugbySimN || 100000);
    const est = probsFrom(sim, m);
    const model = mMu ? probsFrom(simFor(m, modelMu, 20000), m) : est;
    const mine = myBooks();
    const rows = markets.filter(mk => est[mk.k] != null).map(mk => {
      const p = est[mk.k];
      let best = null;
      for (const b of P().booksFor(m)) {
        if (!mine.has(b.id) || !m.odds[b.id][mk.k]) continue;
        const o = netOdds(b, m.odds[b.id][mk.k]);
        if (!best || o > best.o) best = { o, book: b };
      }
      const value = best ? p * best.o - 1 : null;
      const k = best ? App.model.kelly(p, best.o) : 0;
      const stake = Math.min(k * s.kelly, s.maxStake / 100) * s.bankroll;
      const market = mkt && mkt[mk.k];
      const doubt = market != null && Math.abs(model[mk.k] - market) > DOUBT_GAP;
      return { mk, label: marketLabel(mk, m), p, model: model[mk.k], market, doubt, fair: 1 / p, best, value, stake: Math.round(stake * 100) / 100 };
    });
    const res = { pred: est, model, market: mkt, rows, fit, mu, modelMu, sim };
    anCache.set(key, res);
    return res;
  }

  App.sports = App.sports || {};
  App.sports.rugby = {
    id: 'rugby', name: 'Rugby', icon: '🏉',
    provider: App.rugbyLive(), markets, outcome, marketLabel, analyse, simFor,
    myBooks, netOdds, FR_BOOKS, line,
    credits: 'résultats ESPN et TheSportsDB · cotes The Odds API',
    oddsNote: '1 = victoire domicile, X = nul, 2 = victoire extérieur, Hcp 1 / Hcp 2 = handicap (ligne indiquée dans « Analyse »), +pts / −pts = plus ou moins de points dans le match.',
  };
})();
