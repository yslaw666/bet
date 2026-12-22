// Paris à repérer (football) : pas le vainqueur, mais les paris que le profil du match rend intéressants.
// Pour chaque pari : la probabilité (simulation + bookmakers), la cote juste, la meilleure cote quand
// les bookmakers en donnent une (1N2 et plus/moins de 2,5 buts seulement), et les raisons tirées des données :
// forme des deux équipes, face-à-face des 3 dernières saisons, buteurs qui aiment marquer contre l'adversaire.
App.spots = (() => {
  const S = () => App.sport();
  const P = () => S().provider;
  const VALUE = 0.05;     // valeur minimale pour parler de « cote intéressante »
  const MARGIN = 1.05;    // cote à viser : cote juste + 5 %

  // Fréquence d'un événement sur une liste de matchs : { k: réussis, n: matchs }.
  const freq = (list, f) => ({ k: list.filter(f).length, n: list.length });
  const rate = x => (x && x.n ? x.k / x.n : null);

  function build(m, now = Date.now()) {
    const H = P().team(m.home), A = P().team(m.away);
    const an = S().analyse(m);
    const r = App.sim.forMatch(m, an.pred);
    const pr = an.pred || {};
    const row = k => an.rows.find(x => x.mk.k === k);
    const fH = P().form(m.home, 10, m.kickoff), fA = P().form(m.away, 10, m.kickoff);
    const vs = P().vs ? P().vs(m.id) : null;
    // Face-à-face : ESPN (3 saisons) s'il y en a, sinon ceux des données du site.
    const meets = vs && vs.meets.length ? vs.meets.map(([t, , fh, fa]) => ({ t, tot: fh + fa, btts: fh > 0 && fa > 0 }))
      : P().h2h(m.home, m.away, m.kickoff).slice(0, 8).map(x => ({ t: x.kickoff, tot: x.fh + x.fa, btts: x.fh > 0 && x.fa > 0 }));
    const out = [];

    // Un pari : p = probabilité, ev = raisons [{txt, k, n}], book = meilleure cote si connue.
    const add = (o) => {
      const fair = 1 / o.p;
      const best = o.row && o.row.best ? o.row.best : null;
      const value = best ? o.p * best.o - 1 : null;
      // Accord des données : moyenne des fréquences observées (forme, face-à-face).
      const rs = o.ev.map(e => rate(e)).filter(x => x != null);
      const agree = rs.length ? rs.reduce((s, x) => s + x, 0) / rs.length : null;
      // Intérêt : valeur chez les bookmakers d'abord, sinon probabilité confirmée par les données.
      const score = value != null && value >= VALUE ? 1 + value
        : agree != null ? (o.p + agree) / 2 + (o.bonus || 0) : o.p * 0.9 + (o.bonus || 0);
      out.push({ ...o, fair, best, value, agree, score, target: Math.round(fair * MARGIN * 100) / 100 });
    };

    // ---- Buts ----
    const o25 = pr.O25 != null ? pr.O25 : r.o25;
    const ov = (f, line) => freq(f, x => x.gf + x.ga > line);
    const meetOv = line => meets.length >= 2 ? freq(meets, x => x.tot > line) : null;
    const goalsEv = (line, under) => {
      const t = x => (under ? { k: x.n - x.k, n: x.n } : x);
      const list = [
        { txt: `${H.name}, 10 derniers matchs`, ...t(ov(fH, line)) },
        { txt: `${A.name}, 10 derniers matchs`, ...t(ov(fA, line)) },
      ];
      const mo = meetOv(line);
      if (mo) list.push({ txt: 'Face-à-face', ...t(mo) });
      return list.filter(x => x.n);
    };
    add({ id: 'o25', cat: 'Buts', label: 'Plus de 2,5 buts', p: o25, row: row('O25'), ev: goalsEv(2.5), check: s => s.h + s.a > 2 });
    add({ id: 'u25', cat: 'Buts', label: 'Moins de 2,5 buts', p: 1 - o25, row: row('U25'), ev: goalsEv(2.5, true), check: s => s.h + s.a < 3 });
    add({ id: 'o15', cat: 'Buts', label: 'Plus de 1,5 but', p: r.o15, ev: goalsEv(1.5), check: s => s.h + s.a > 1 });
    add({ id: 'o35', cat: 'Buts', label: 'Plus de 3,5 buts', p: r.o35, ev: goalsEv(3.5), check: s => s.h + s.a > 3 });

    const btts = pr.BTTS_Y != null ? pr.BTTS_Y : r.btts;
    const bt = (f) => freq(f, x => x.gf > 0 && x.ga > 0);
    const bttsEv = no => {
      const t = x => (no ? { k: x.n - x.k, n: x.n } : x);
      const list = [{ txt: `${H.name}, 10 derniers matchs`, ...t(bt(fH)) }, { txt: `${A.name}, 10 derniers matchs`, ...t(bt(fA)) }];
      if (meets.length >= 2) list.push({ txt: 'Face-à-face', ...t(freq(meets, x => x.btts)) });
      return list.filter(x => x.n);
    };
    add({ id: 'btts', cat: 'Buts', label: 'Les deux équipes marquent', p: btts, ev: bttsEv(false), check: s => s.h > 0 && s.a > 0 });
    add({ id: 'bttsn', cat: 'Buts', label: 'Les deux ne marquent pas', p: 1 - btts, ev: bttsEv(true), check: s => !(s.h > 0 && s.a > 0) });

    // Buts d'une équipe : 2 buts ou plus, ou ne prend pas de but.
    for (const [T, f, two, cs, side] of [[H, fH, r.twoH, r.csH, 'h'], [A, fA, r.twoA, r.csA, 'a']]) {
      const O = side === 'h' ? A : H, fO = side === 'h' ? fA : fH;
      add({ id: 'two' + side, cat: 'Équipe', label: `${T.name} marque 2 buts ou plus`, p: two, side,
        ev: [{ txt: `${T.name} a marqué 2+, 10 derniers`, ...freq(f, x => x.gf >= 2) }, { txt: `${O.name} a pris 2+, 10 derniers`, ...freq(fO, x => x.ga >= 2) }].filter(x => x.n),
        check: s => (side === 'h' ? s.h : s.a) >= 2 });
      add({ id: 'cs' + side, cat: 'Équipe', label: `${T.name} ne prend pas de but`, p: cs, side,
        ev: [{ txt: `${T.name} sans encaisser, 10 derniers`, ...freq(f, x => x.ga === 0) }, { txt: `${O.name} muet, 10 derniers`, ...freq(fO, x => x.gf === 0) }].filter(x => x.n),
        check: s => (side === 'h' ? s.a : s.h) === 0 });
    }

    // ---- Nul et outsider : seulement si les bookmakers les paient trop cher (le favori ne nous intéresse pas).
    const fav = (pr['1'] || r.p1) >= (pr['2'] || r.p2) ? '1' : '2';
    for (const [k, label, p, side] of [['X', 'Match nul', pr.X != null ? pr.X : r.pX], [fav === '1' ? '2' : '1', `${fav === '1' ? A.name : H.name} gagne (outsider)`, fav === '1' ? (pr['2'] || r.p2) : (pr['1'] || r.p1), fav === '1' ? 'a' : 'h']]) {
      const rw = row(k);
      if (!rw || !rw.best || p * rw.best.o - 1 < VALUE || rw.doubt) continue;
      add({ id: 'w' + k, cat: k === 'X' ? 'Nul' : 'Outsider', label, p, row: rw, side, ev: [], check: s => (k === 'X' ? s.h === s.a : k === '1' ? s.h > s.a : s.h < s.a) });
    }

    // ---- Buteurs : probabilité de la simulation + buts déjà marqués contre cet adversaire.
    const vsPlayers = (vs && vs.players) || [];
    const nMeets = vs ? vs.meets.length : 0;
    const same = (a, b) => {
      const n = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/);
      const x = n(a), y = n(b);
      return x[x.length - 1] === y[y.length - 1] && (x.length === 1 || y.length === 1 || x[0][0] === y[0][0]);
    };
    const sims = r.scorers ? [...r.scorers.home.map(p => ({ ...p, T: H, side: 'h' })), ...r.scorers.away.map(p => ({ ...p, T: A, side: 'a' }))] : [];
    const seen = new Set();
    for (const p of sims) {
      const hist = vsPlayers.find(x => x.t === p.side && same(x.n, p.name));
      if (p.any < 0.2 && !hist) continue;
      const O = p.side === 'h' ? A : H;
      const ev = [];
      if (hist) { seen.add(hist); ev.push({ txt: `a marqué contre ${O.name}`, k: hist.m, n: nMeets, g: hist.g, vs: true }); }
      ev.push({ txt: `${p.g} but${p.g > 1 ? 's' : ''} en ${p.pm} match${p.pm > 1 ? 's' : ''} cette saison`, k: Math.min(p.g, p.pm), n: p.pm, plain: true });
      // Bonus quand le joueur a marqué dans au moins la moitié des face-à-face (2 au minimum).
      const bonus = hist && hist.m >= 2 && hist.m / nMeets >= 0.5 ? 0.12 : hist && hist.m >= 2 ? 0.06 : 0;
      add({ id: 'sc:' + p.name, cat: 'Buteur', label: `${p.name} buteur`, p: p.any, player: p, T: p.T, side: p.side, hist, ev: ev.filter(e => !e.plain || e.n), bonus,
        // Agrégat juste pour le classement : le face-à-face compte, pas la saison.
        check: null });
    }
    // Joueurs qui marquent souvent contre l'adversaire mais absents de la liste des buteurs de la saison.
    for (const x of vsPlayers) {
      if (seen.has(x) || x.m < 2) continue;
      const T = x.t === 'h' ? H : A, O = x.t === 'h' ? A : H;
      add({ id: 'sc:' + x.n, cat: 'Buteur', label: `${x.n} buteur`, p: 0.18, player: { name: x.n }, T, side: x.t, hist: x, noProb: true,
        ev: [{ txt: `a marqué contre ${O.name}`, k: x.m, n: nMeets, g: x.g, vs: true }], bonus: 0.05, check: null });
    }

    // Les scores agrégés des buteurs ne prennent que la partie face-à-face : on corrige « agree ».
    for (const s of out) if (s.cat === 'Buteur') {
      const e = s.ev.find(x => x.vs);
      s.agree = e ? e.k / Math.max(e.n, 1) : null;
      s.score = (s.value != null && s.value >= VALUE) ? 1 + s.value : s.p * 1.2 + (s.agree || 0) * 0.35 + (s.bonus || 0);
    }

    // On garde : les paris avec une vraie valeur, puis ceux que les données confirment (proba et fréquences ≥ 55 %),
    // et les buteurs. Les paris presque certains (cote juste < 1,25) ne rapportent rien : écartés.
    const keep = out.filter(s => s.fair >= 1.25 && (
      (s.value != null && s.value >= VALUE) ||
      (s.cat === 'Buteur' ? (s.p >= 0.3 || (s.hist && s.hist.m >= 2)) : s.p >= 0.55 && (s.agree == null || s.agree >= 0.55))));
    // Pas deux paris contraires (plus / moins, oui / non) : on garde le meilleur.
    const opp = { o25: 'u25', u25: 'o25', btts: 'bttsn', bttsn: 'btts' };
    const pick = [];
    for (const s of keep.sort((a, b) => b.score - a.score)) {
      if (opp[s.id] && pick.some(x => x.id === opp[s.id])) continue;
      pick.push(s);
    }
    // Le pari du match : le premier de la liste, seulement si les stats le confirment vraiment.
    const strong = s => s.fair >= 1.3 && (
      (s.value != null && s.value >= VALUE && !(s.row && s.row.doubt)) ||
      (s.cat === 'Buteur' ? !s.noProb && s.p >= 0.33 && s.hist && s.hist.m >= 2
        : s.p >= 0.6 && s.agree != null && s.agree >= 0.65 && s.ev.length >= 2 && s.ev.every(e => e.n && e.k / e.n >= 0.5)));
    const top = pick.find(strong) || null;
    if (top) { pick.splice(pick.indexOf(top), 1); pick.unshift(top); top.top = true; }
    return { list: pick, top, H, A, r, an, vs, meets, fH, fA };
  }

  // Même joueur : même nom de famille et même initiale (les sources écrivent les noms différemment).
  function samePlayer(a, b) {
    const n = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/);
    const x = n(a), y = n(b);
    if (x.join(' ') === y.join(' ')) return true;
    return x[x.length - 1] === y[y.length - 1] && (x.length === 1 || y.length === 1 || x[0][0] === y[0][0]);
  }

  // Résultat d'un pari une fois le match joué : true (passé), false (perdu), null (on ne sait pas).
  // sc = { h, a } score final ; scored = buteurs du match (« h:Nom », « a:Nom ») ou null.
  function judge(s, sc, scored) {
    if (!sc) return null;
    const t = sc.h + sc.a;
    switch (s.id) {
      case 'o15': return t > 1;
      case 'o25': return t > 2;
      case 'o35': return t > 3;
      case 'u25': return t < 3;
      case 'btts': return sc.h > 0 && sc.a > 0;
      case 'bttsn': return !(sc.h > 0 && sc.a > 0);
      case 'twoh': return sc.h >= 2;
      case 'twoa': return sc.a >= 2;
      case 'csh': return sc.a === 0;
      case 'csa': return sc.h === 0;
      case 'wX': return sc.h === sc.a;
      case 'w1': return sc.h > sc.a;
      case 'w2': return sc.a > sc.h;
    }
    if (s.id.startsWith('sc:')) {
      const side = s.side || s.s;
      // Équipe sans but : le joueur n'a pas marqué, même sans la liste des buteurs.
      if ((side === 'h' && sc.h === 0) || (side === 'a' && sc.a === 0)) return false;
      if (!scored) return null;
      const name = s.id.slice(3);
      return scored.some(x => x.slice(0, 2) === side + ':' && samePlayer(x.slice(2), name));
    }
    return null;
  }

  // Version courte d'un pari, enregistrée avant le match (scripts/preds.mjs) pour la page Bilan.
  const r2 = x => Math.round(x * 100) / 100;
  const record = list => list.map(s => ({
    id: s.id, l: s.label, c: s.cat, s: s.side || undefined,
    p: s.noProb ? null : Math.round(s.p * 1000) / 1000, f: r2(s.target),
    ...(s.best ? { o: s.best.o, b: s.best.book.name } : {}),
    ...(s.hist && s.hist.m >= 2 ? { hot: 1 } : {}),
    ...(s.top ? { top: 1 } : {}),
  }));
  // Cote retenue pour le bilan : celle du bookmaker quand on l'a, sinon la cote à viser.
  const priceOf = s => s.o || s.f;

  // Tous les paris enregistrés des matchs joués, avec leur résultat (pour la page Bilan).
  // onlyLive : seulement ceux enregistrés avant le match (pas les recalculés).
  function results(onlyLive) {
    const out = [];
    for (const m of P().matches()) {
      if (m.status !== 'ft' || m.fh == null) continue;
      const pr = P().pred && P().pred(m.id);
      if (!pr || !pr.sp) continue;
      if (onlyLive && (pr.spBf || pr.bf)) continue;
      const sc = { h: m.fh, a: m.fa };
      const scored = P().scored ? P().scored(m.id) : null;
      for (const s of pr.sp) {
        const ok = judge(s, sc, scored);
        if (ok == null) continue;
        out.push({ m, s, ok, price: priceOf(s), live: !(pr.spBf || pr.bf) });
      }
    }
    return out.sort((a, b) => a.m.kickoff - b.m.kickoff);
  }

  return { build, VALUE, judge, record, priceOf, samePlayer, results };
})();
