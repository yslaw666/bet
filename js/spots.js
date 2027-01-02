// Paris à repérer (football) : pas le vainqueur, mais les paris que le profil du match rend intéressants.
// Pour chaque pari : la probabilité (simulation + bookmakers), la cote juste, la meilleure cote quand
// les bookmakers en donnent une (1N2 et plus/moins de 2,5 buts seulement), et les raisons tirées des données :
// forme des deux équipes, face-à-face des 3 dernières saisons, buteurs qui aiment marquer contre l'adversaire.
App.spots = (() => {
  const S = () => App.sport();
  const U = App.util;
  const P = () => S().provider;
  const VALUE = 0.05;     // valeur minimale pour parler de « cote intéressante »
  const MARGIN = 1.05;    // cote à viser : cote juste + 5 %
  const TOP_VALUE = 0.03; // pari du match : le bookmaker paie au moins 3 % de plus que la cote juste

  // Fréquence d'un événement sur une liste de matchs : { k: réussis, n: matchs }.
  const freq = (list, f) => ({ k: list.filter(f).length, n: list.length });
  const rate = x => (x && x.n ? x.k / x.n : null);

  // Un pari : p = probabilité, ev = raisons [{txt, k, n}], row = ligne des bookmakers (meilleure cote) si connue.
  // ---------- Correction des % (calibration) ----------
  // Pour chaque type de pari, on compare la chance annoncée (brute) à la réussite réelle des paris déjà joués
  // AVANT le match en cours, et on décale les % (en échelle logit) d'autant, moins quand il y a peu de paris.
  // Version des paris recalculés après coup : avant la 2, ils utilisaient des données d'après le match (buteurs de la saison).
  const SPV = 8;
  const stale = pr => !!pr.spBf && (pr.spv || 1) < SPV;
  let calBust = 0, calCache = null;
  const deltaCache = new Map();
  const CAL_K = 4, CAL_MIN = 12, CAL_SL = 0.5, CAL_KS = 150; // CAL_KS : paris qu'il faut pour se fier à la pente apprise
  const logit = p => Math.log(p / (1 - p)), sig = x => 1 / (1 + Math.exp(-x));
  const clip = p => Math.min(0.97, Math.max(0.03, p));
  function calItems() {
    const key = S().id + '|' + (P().updated || 0) + '|' + calBust;
    if (calCache && calCache.key === key) return calCache.items;
    const items = [];
    for (const m of P().matches()) {
      if (m.status !== 'ft' || m.fh == null) continue;
      const pr = P().pred && P().pred(m.id);
      if (!pr || !pr.sp || stale(pr)) continue;
      const sc = { h: m.fh, a: m.fa }, scored = scoredOf(m);
      for (const x of pr.sp) {
        const raw = x.r != null ? x.r : x.p;
        if (raw == null) continue;
        const ok = judge(x, sc, scored, m);
        if (ok != null) items.push({ t: m.kickoff, c: x.c, r: raw, ok, live: !(pr.spBf || pr.bf), w: !!x.w, p: x.p0 != null ? x.p0 : x.p });
      }
    }
    items.sort((a, b) => a.t - b.t);
    calCache = { key, items };
    return items;
  }
  // Corrections connues à une date : { type: { d, n, rate, ann } }.
  function calib(before = Date.now()) {
    const day = Math.floor(before / 864e5);
    const key = S().id + '|' + (P().updated || 0) + '|' + calBust + '|' + day;
    if (deltaCache.has(key)) return deltaCache.get(key);
    const by = {};
    for (const x of calItems()) { if (x.t >= day * 864e5) break; (by[x.c] || (by[x.c] = [])).push(x); }
    const out = {};
    for (const c in by) {
      // Les paris recalculés après coup passent nettement plus que ceux enregistrés avant le match :
      // dès qu'on en a assez, on n'apprend que sur les vrais (enregistrés avant le match).
      const lv = by[c].filter(x => x.live);
      const l = lv.length >= CAL_MIN ? lv : by[c], n = l.length;
      if (n < CAL_MIN) continue;
      const rate = l.filter(x => x.ok).length / n;
      // Nos chances varient plus que la réussite réelle (65 % ou 72 % passent à peu près pareil) :
      // on les resserre autour de leur moyenne (pente CAL_SL), puis on décale pour coller au taux réel.
      const L = l.map(x => logit(clip(x.r))), m0 = L.reduce((t, v) => t + v, 0) / n;
      // Décalage qui fait coller la moyenne au taux réel, pour une pente donnée.
      const shift = sl => { let lo = -3, hi = 3; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (L.reduce((t, v) => t + sig(m0 + sl * (v - m0) + mid), 0) / n < rate) lo = mid; else hi = mid; } return (lo + hi) / 2; };
      // Pente : celle qui prédit le mieux ces paris, rapprochée de CAL_SL tant qu'ils sont peu nombreux.
      let sl = CAL_SL;
      if (!App.spotsNoSlope && n >= 40) {
        const ys = l.map(x => x.ok ? 1 : 0);
        const ll = b => { const d = shift(b); let t = 0; for (let i = 0; i < n; i++) { const q = Math.min(0.999, Math.max(0.001, sig(m0 + b * (L[i] - m0) + d))); t -= ys[i] ? Math.log(q) : Math.log(1 - q); } return t; };
        let bb = CAL_SL, bl = Infinity;
        for (let b = 0.2; b <= 1.501; b += 0.1) { const v = ll(b); if (v < bl) { bl = v; bb = b; } }
        sl = CAL_SL + (bb - CAL_SL) * n / (n + CAL_KS);
      }
      out[c] = { d: shift(sl) * n / (n + CAL_K), sl, m0, n, rate, ann: l.reduce((t, x) => t + x.r, 0) / n };
    }
    deltaCache.set(key, out);
    return out;
  }
  // Effet de sélection : le pari « à surveiller » est le meilleur parmi des dizaines de paris du match, donc souvent
  // celui que nos chiffres surestiment le plus. On mesure l'écart entre la chance affichée et la réussite réelle
  // des paris « à surveiller » déjà joués (avant ce match), et on le retire, moins quand il y en a peu.
  // Testé sur les paris passés (correction connue le jour du match) : utile au hockey seulement ; ailleurs les % étaient déjà justes.
  const SEL_K = 100, SEL_SPORTS = new Set(['hockey']), selCache = new Map();
  function selPen(before = Date.now(), cat = null) {
    const day = Math.floor(before / 864e5), key = S().id + '|' + (P().updated || 0) + '|' + calBust + '|' + day + '|' + cat;
    if (selCache.has(key)) return selCache.get(key);
    const all = calItems().filter(x => x.w && x.p != null && x.t < day * 864e5 && (!cat || x.c === cat)), lv = all.filter(x => x.live);
    const l = lv.length >= CAL_MIN * 3 ? lv : all;
    let d = 0;
    if (l.length >= CAL_MIN && !App.spotsNoSel) {
      const n = l.length, rate = l.filter(x => x.ok).length / n, ann = l.reduce((t, x) => t + x.p, 0) / n;
      d = Math.min(0, logit(clip(rate)) - logit(clip(ann))) * n / (n + SEL_K);
    }
    selCache.set(key, d);
    return d;
  }
  const resetCalib = () => { selCache.clear(); calBust++; calCache = null; deltaCache.clear(); };
  const corrected = (cal, cat, p) => {
    const c = cal && cal[cat];
    if (!c || App.spotsNoCal) return p;
    const v = logit(clip(p)), m0 = c.m0 != null ? c.m0 : v;
    return sig(m0 + (c.sl != null ? c.sl : CAL_SL) * (v - m0) + c.d);
  };

  // ---------- Vraies cotes des bookmakers ----------
  // Pour un pari, la meilleure cote relevée chez un bookmaker et la chance qu'elle donne (marge retirée).
  // Foot : lignes de buts, les deux équipes marquent, buteurs (The Odds API). NBA : total et handicap principaux (ESPN).
  const FKEY = { o15: 'O15', u15: 'U15', o25: 'O25', u25: 'U25', o35: 'O35', u35: 'U35', wX: 'X', w1: '1', w2: '2' };
  const FOPP = { O15: 'U15', U15: 'O15', O25: 'U25', U25: 'O25', O35: 'U35', U35: 'O35' };
  function bookFor(m, id) {
    if (!m) return null;
    // On compare tous les bookmakers et on garde la meilleure cote ; celle de Winamax est gardée à part pour l'afficher à côté.
    let best = null, wx = null;
    const take = (o, name, q) => {
      if (!(o > 1)) return;
      if (/winamax \(fr\)|^winamax$/i.test(name) && (!wx || o > wx)) wx = o;
      if (!best || o > best.o) best = { o, book: { name }, q };
    };
    const pair = (a, b) => (a > 1 && b > 1 ? (1 / a) / (1 / a + 1 / b) : null);
    if (FKEY[id] && m.odds && P().booksFor) {
      const k = FKEY[id];
      for (const b of P().booksFor(m)) { const x = m.odds[b.id] || {}; take(x[k], b.name, FOPP[k] ? pair(x[k], x[FOPP[k]]) : null); }
    } else if ((id === 'btts' || id === 'bttsn') && m.props) {
      for (const [bk, v] of Object.entries(m.props.btts || {})) take(v[id === 'btts' ? 0 : 1], m.props.bn[bk] || bk, pair(v[id === 'btts' ? 0 : 1], v[id === 'btts' ? 1 : 0]));
    } else if (id.startsWith('sc:') && m.props) {
      const n = id.slice(3);
      const key = Object.keys(m.props.sc || {}).find(x => samePlayer(x, n));
      // Buteur : pas de cote contraire, on retire une marge habituelle de 12 %.
      if (key) for (const [bk, o] of Object.entries(m.props.sc[key])) take(o, m.props.bn[bk] || bk, 1 / o / 1.12);
    } else if (m.pp && id.startsWith('pp:')) {
      // Points d'un joueur NBA : paliers « 10+, 15+, 20+ » d'un bookmaker américain (The Odds API).
      // Les bookmakers français paient un peu moins sur ces paris : on retire 10 % du gain affiché.
      const x = /^pp:(.+)>([\d.]+)$/.exec(id);
      const key = x && Object.keys(m.pp.l || {}).find(k => samePlayer(k, x[1]));
      const ln = key && m.pp.l[key].find(r => r[0] === +x[2]);
      if (ln && ln[1] > 1) take(Math.round((1 + (ln[1] - 1) * 0.9) * 100) / 100, `≈ ${m.pp.bk}`, ln[2] > 1 ? pair(ln[1], ln[2]) : 1 / ln[1] / 1.08);
    } else if (m.hp && /^h[gap]:/.test(id)) {
      // Hockey : buteur, passe, point (bookmakers américains, The Odds API). Les bookmakers français paient
      // un peu moins sur ces paris : on retire 10 % du gain affiché.
      const k = id[1], name = id.slice(3), tab = m.hp[k] || {};
      const key = Object.keys(tab).find(x => samePlayer(x, name));
      const r = key && tab[key];
      const o = r && (k === 'g' ? r[0] : r[0]), bk = r && (k === 'g' ? r[1] : r[2]);
      if (o > 1) take(Math.round((1 + (o - 1) * 0.9) * 100) / 100, `≈ ${bk}`, k !== 'g' && r[1] > 1 ? pair(r[0], r[1]) : 1 / o / (k === 'g' ? 1.12 : 1.08));
    } else if (m.bl && id.startsWith('n:')) {
      const bl = m.bl, x = /^n:(t|m)([<>])(-?[\d.]+)$/.exec(id);
      if (x) {
        const v = +x[3];
        if (x[1] === 't' && v === bl.t) take(bl.to[x[2] === '>' ? 0 : 1], bl.bk, pair(bl.to[x[2] === '>' ? 0 : 1], bl.to[x[2] === '>' ? 1 : 0]));
        if (x[1] === 'm' && bl.s != null && v === -bl.s) take(bl.so[x[2] === '>' ? 0 : 1], bl.bk, pair(bl.so[x[2] === '>' ? 0 : 1], bl.so[x[2] === '>' ? 1 : 0]));
      }
    }
    if (best && wx && !/winamax/i.test(best.book.name)) best.wx = wx;
    return best;
  }
  // ---- Foot : chances « du marché » pour les paris sans cote relevée (1,5 but, 2 buts d'une équipe, deux équipes marquent…).
  // On retrouve les buts attendus de chaque équipe qui collent le mieux aux cotes 1N2 et plus/moins 2,5 (ou 3,5) des bookmakers,
  // puis on en déduit la chance de chaque pari. Médiane des bookmakers, marge retirée.
  const mktCache = new Map();
  const med = a => { const b = a.filter(x => x > 0 && x < 1).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
  const pois = (l, k) => { let f = Math.exp(-l); for (let i = 1; i <= k; i++) f *= l / i; return f; };
  function mktModel(m) {
    if (!m || !m.odds) return null;
    const key = m.id + '|' + JSON.stringify(m.odds).length;
    if (mktCache.has(key)) return mktCache.get(key);
    const qs = { h: [], a: [], o: [], line: null };
    const lines = [['O25', 'U25', 2.5], ['O35', 'U35', 3.5]];
    for (const x of Object.values(m.odds)) {
      if (x['1'] > 1 && x['2'] > 1 && x.X > 1) { const t = 1 / x['1'] + 1 / x['2'] + 1 / x.X; qs.h.push(1 / x['1'] / t); qs.a.push(1 / x['2'] / t); }
    }
    for (const [ko, ku, ln] of lines) {
      const v = Object.values(m.odds).filter(x => x[ko] > 1 && x[ku] > 1).map(x => (1 / x[ko]) / (1 / x[ko] + 1 / x[ku]));
      if (v.length) { qs.o = v; qs.line = ln; break; }
    }
    const qh = med(qs.h), qa = med(qs.a), qo = med(qs.o);
    let res = null;
    if (qh && qa && qo) {
      let bestErr = 1e9;
      for (let lh = 0.15; lh <= 4.2; lh += 0.05) for (let la = 0.1; la <= 3.5; la += 0.05) {
        const ph = [], pa = [];
        for (let k = 0; k <= 10; k++) { ph.push(pois(lh, k)); pa.push(pois(la, k)); }
        let hw = 0, aw = 0, ov = 0;
        for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) { const p = ph[i] * pa[j]; if (i > j) hw += p; else if (j > i) aw += p; if (i + j > qs.line) ov += p; }
        const e = (hw - qh) ** 2 + (aw - qa) ** 2 + 2 * (ov - qo) ** 2;
        if (e < bestErr) { bestErr = e; res = { lh, la }; }
      }
    }
    mktCache.set(key, res);
    return res;
  }
  // Chance d'un pari selon le marché (null si on ne sait pas la déduire).
  function impliedQ(m, id) {
    const g = mktModel(m);
    if (!g) return null;
    const { lh, la } = g, P0 = l => pois(l, 0), P1 = l => pois(l, 1), lt = lh + la;
    const atLeast = (l, n) => { let c = 0; for (let k = 0; k < n; k++) c += pois(l, k); return 1 - c; };
    switch (id) {
      case 'o15': return atLeast(lt, 2); case 'u15': return 1 - atLeast(lt, 2);
      case 'o25': return atLeast(lt, 3); case 'u25': return 1 - atLeast(lt, 3);
      case 'o35': return atLeast(lt, 4); case 'u35': return 1 - atLeast(lt, 4);
      case 'btts': return (1 - P0(lh)) * (1 - P0(la)); case 'bttsn': return 1 - (1 - P0(lh)) * (1 - P0(la));
      case 'twoh': return 1 - P0(lh) - P1(lh); case 'twoa': return 1 - P0(la) - P1(la);
      case 'csh': return P0(la); case 'csa': return P0(lh);
      default: return null;
    }
  }
  // Cote probable chez un bookmaker français (Winamax, Betclic…) : leur marge grossit sur les paris très probables
  // (ex. 1,5 but à ~78 % payé 1,12). Estimation, pas une cote relevée.
  // Chance du marché pour un pari de sets au tennis, d'après les cotes du vainqueur (marge retirée).
  // On cherche la chance de gagner un set qui donne cette chance de gagner le match (sets indépendants).
  function tennisQ(m, id) {
    const [oh, oa] = m.mo; if (!(oh > 1 && oa > 1)) return null;
    const qh = (1 / oh) / (1 / oh + 1 / oa), five = m.bo === 5;
    const win = s => (five ? s * s * s * (10 - 15 * s + 6 * s * s) : s * s * (3 - 2 * s));
    let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (win(mid) < qh) lo = mid; else hi = mid; }
    const s = (lo + hi) / 2, need = five ? 3 : 2;
    if (id === 'set:h') return 1 - Math.pow(1 - s, need);
    if (id === 'set:a') return 1 - Math.pow(s, need);
    return null;
  }
  const estFR = q => Math.max(1.01, Math.round(100 / (q * (1.05 + 0.3 * Math.max(0, q - 0.5)))) / 100);

  // Poids du bookmaker quand on mélange sa chance et la nôtre : plus fort sur les marchés à deux issues
  // (lignes principales, très suivies), moins sur les buteurs où sa marge est grande.
  const MKT_W = 0.65, MKT_W1 = 0.5;

  const adder = (out, m) => {
    const cal = m ? calib(m.kickoff) : null;
    return (o) => {
    if (!(o.p > 0.001)) return;
    o.raw = o.p;
    if (!o.noProb) o.p = corrected(cal, o.cat, o.p);
    const sd = m && !o.noProb && SEL_SPORTS.has(S().id) ? selPen(m.kickoff) : 0;
    o.pSel = !sd ? o.p : sig(logit(clip(o.p)) + sd);
    // Mauvais type de pari : réussite réelle bien en dessous de ce qu'on annonçait, sur assez de paris.
    const cc = cal && cal[o.cat];
    if (cc && cc.n >= 60 && cc.rate < cc.ann - 0.08) o.weak = true;
    let best = o.row && o.row.best ? o.row.best : null;
    if (!best) {
      const b = bookFor(m, o.id);
      if (b) {
        best = b;
        // Le marché sait des choses qu'on ignore (compositions, blessures) : on mélange sa chance et la nôtre.
        if (!o.noProb && b.q > 0 && b.q < 1) { const w = o.id.startsWith('sc:') ? MKT_W1 : MKT_W; o.mkt = b.q; o.p = (1 - w) * o.p + w * b.q; }
      } else if (!o.noProb && S().id === 'football') {
        // Pas de cote pour ce pari, mais des cotes sur le match : on en déduit la chance du marché et le prix probable.
        const q = o.mq != null ? o.mq : impliedQ(m, o.id);
        const sc = o.id.startsWith('sc:');
        if (q > 0.01 && q < 0.99) { const w = sc ? MKT_W1 : MKT_W; o.mkt = q; o.p = (1 - w) * o.p + w * q; o.est = sc ? Math.max(1.01, Math.round(100 / (q * 1.2)) / 100) : estFR(q); }
      } else if (!o.noProb && S().id === 'tennis' && m && m.mo) {
        // Tennis : cote du vainqueur du match (The Odds API) → chance du marché de gagner un set, puis au moins un set.
        const q = tennisQ(m, o.id);
        if (q > 0.01 && q < 0.99) { o.mkt = q; o.p = (1 - MKT_W) * o.p + MKT_W * q; o.est = estFR(q); }
      }
      if (!best && !o.est && !o.noProb && (S().id === 'basket' || S().id === 'rugby' || S().id === 'tennis' || S().id === 'hockey')) {
        // Basket et rugby : pas de cote pour ce pari. Cote probable chez un bookmaker français d'après notre chance
        // (marge plus forte sur les joueurs et marqueurs). En basket, nos points sont calés sur les lignes du bookmaker
        // quand on les a : l'estimation vaut alors comme celle du marché ; sinon c'est seulement un ordre d'idée.
        const pl = o.id.startsWith('pp:') || o.id.startsWith('tr:') || /^h[gap]:/.test(o.id);
        o.est = pl ? Math.max(1.01, Math.round(100 / (o.p * 1.15)) / 100) : estFR(o.p);
        o.estSelf = !((S().id === 'basket' || S().id === 'hockey') && m && m.bl && !pl);
      }
    }
    const fair = 1 / o.p;
    const value = best ? o.p * best.o - 1 : null;
    // Accord des données : moyenne des fréquences observées (forme, face-à-face).
    const rs = o.ev.map(e => rate(e)).filter(x => x != null);
    const agree = rs.length ? rs.reduce((s, x) => s + x, 0) / rs.length : null;
    // Intérêt : valeur chez les bookmakers d'abord, sinon probabilité confirmée par les données.
    const score = value != null && value >= VALUE ? 1 + value
      : agree != null ? (o.p + agree) / 2 + (o.bonus || 0) : o.p * 0.9 + (o.bonus || 0);
    out.push({ ...o, fair, best, value, agree, score, target: Math.round(fair * MARGIN * 100) / 100 });
  };
  };

  // Tri, filtre et pari du match, communs à tous les sports. Les buteurs (« Buteur ») et marqueurs d'essais (« Essai »)
  // sont jugés surtout sur leurs face-à-face ; les points d'un joueur de basket, comme une ligne de points.
  const PLAYER = new Set(['Buteur', 'Essai', 'Passe']);
  function finish(out) {
    for (const s of out) if (PLAYER.has(s.cat)) {
      const e = s.ev.find(x => x.vs);
      s.agree = e ? e.k / Math.max(e.n, 1) : (s.agree != null ? s.agree : null);
      s.score = (s.value != null && s.value >= VALUE) ? 1 + s.value : s.p * 1.2 + (e ? s.agree * 0.35 : 0) + (s.bonus || 0);
    }
    // Paris risqués (handicap −1,5 au hockey) : classés sur leur chance de passer, pas sur la cote.
    for (const s of out) if (s.risky) s.score = s.p + 0.1 * Math.max(0, s.value || 0);
    // On garde : les paris avec une vraie valeur, puis ceux que les données confirment (proba et fréquences ≥ 55 %),
    // et les joueurs. Les paris presque certains (cote juste < 1,25) ne rapportent rien : écartés.
    // Le bookmaker paie nettement moins que notre cote juste : pas une cote intéressante, on ne la montre pas.
    const keep = out.filter(s => s.fair >= 1.25 && !(s.value != null && s.value < -0.04) && !(s.est && !s.estSelf && s.est < s.fair * 0.88) && !(s.estSelf && s.est < 1.2) && (
      (s.value != null && s.value >= VALUE) ||
      (PLAYER.has(s.cat) ? (s.p >= 0.3 || (s.hist && s.hist.m >= 2)) : s.p >= 0.55 && (s.agree == null || s.agree >= 0.55))));
    // Pas deux paris contraires (plus / moins, oui / non) : on garde le meilleur. opp = identifiant du contraire.
    const pick = [];
    for (const s of keep.sort((a, b) => b.score - a.score)) {
      if (pick.some(x => x.id === s.opp || x.opp === s.id || (s.grp && x.grp === s.grp))) continue;
      pick.push(s);
    }
    // Le pari du match : le premier de la liste, seulement si les stats le confirment vraiment.
    // Le pari du match : seulement avec une vraie cote de bookmaker qui paie plus que notre cote juste
    // (au moins +3 %), et des stats qui vont dans le même sens. Sans cote, pas de pari du match.
    // Avec une cote : il faut qu'elle paie plus que ce qu'il vaut. Sans cote : choisi sur les stats seules
    // (% corrigés), à jouer seulement à partir de la cote à viser.
    const priced = s => s.fair >= 1.3 && !s.noProb && !s.weak && !s.risky && s.best && s.value >= TOP_VALUE && !(s.row && s.row.doubt) && (
      PLAYER.has(s.cat) ? s.p >= 0.3 && ((s.hist && s.hist.m >= 2) || (s.form && s.agree >= 0.5))
        : s.p >= 0.45 && (s.agree == null || s.agree >= 0.5));
    const byStats = s => s.fair >= 1.3 && !s.noProb && !s.weak && !s.risky && !s.best && !(s.est && !s.estSelf && s.est < s.target) && !(s.est && s.est < 1.3) && (
      PLAYER.has(s.cat) ? s.p >= 0.33 && ((s.hist && s.hist.m >= 2) || (s.form && s.agree >= 0.6))
        : s.p >= 0.6 && s.agree != null && s.agree >= 0.65 && s.ev.length >= 2 && s.ev.every(e => e.n && e.k / e.n >= 0.5));
    // Sans vraie cote, il faut une cote probable tirée du marché (pas de nos seules stats) qui atteigne la cote à viser :
    // sinon le pari est introuvable au bon prix chez un bookmaker français. Ces paris-là passent « à surveiller ».
    // Chance une fois l'effet de sélection retiré : c'est elle qui fixe la cote à viser des paris choisis sur les stats.
    const selTarget = s => (s.pSel != null && s.pSel < s.p ? Math.round(MARGIN * 100 / s.pSel) / 100 : s.target);
    const reachable = s => s.est && !s.estSelf && s.est >= selTarget(s);
    const top = pick.filter(priced).sort((a, b) => b.value - a.value)[0] || pick.find(s => byStats(s) && reachable(s)) || null;
    const watch = top ? null : pick.find(byStats) || null;
    const first = top || watch;
    if (first && !first.best && first.pSel != null && first.pSel < first.p) {
      first.p0 = first.p; first.target = selTarget(first); first.p = first.pSel; first.fair = 1 / first.p;
    }
    if (first) { pick.splice(pick.indexOf(first), 1); pick.unshift(first); if (top) top.top = true; else watch.watch = true; }
    return { list: pick, top, watch };
  }

  const half = x => Math.floor(x) + 0.5;
  // Lignes de points d'un joueur de basket chez les bookmakers.
  const PP_LINES = [4.5, 9.5, 14.5, 19.5, 24.5, 29.5, 34.5, 39.5];
  const f1 = x => U.fmt(x, 1);
  const Phi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const q = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - q : q; };
  const empty = (H, A, why) => ({ list: [], top: null, H, A, prof: [], faces: [], note: why || '' });
  // Fréquence d'un événement dans le face-à-face, seulement à partir de 2 matchs.
  const h2hEv = (hh, f, txt) => (hh.length >= 2 ? [{ txt, ...freq(hh, f) }] : []);

  function build(m, now = Date.now()) {
    const id = S().id;
    const X = id === 'rugby' ? rugbyBuild(m, now) : id === 'basket' ? basketBuild(m, now) : id === 'tennis' ? tennisBuild(m, now)
      : id === 'volley' ? volleyBuild(m, now) : id === 'hockey' ? hockeyBuild(m, now) : footBuild(m, now);
    // Basket : beaucoup de lignes possibles par match. On n'en garde que 4, et « à surveiller » seulement
    // quand la cote probable n'est pas trop loin de la cote à viser (sinon introuvable au bon prix).
    if ((id === 'basket' || id === 'hockey') && X.list) {
      const w = X.list.find(s => s.watch);
      if (w && !(w.est && w.est >= w.target * 0.86)) { w.watch = false; X.list.splice(X.list.indexOf(w), 1); }
      X.list = X.list.slice(0, 4);
    }
    X.watch = (X.list || []).find(s => s.watch) || null;
    return X;
  }

  // ---------- Rugby : totaux, handicaps, bonus, essais des équipes et marqueurs d'essais ----------
  function rugbyBuild(m, now) {
    const H = P().team(m.home), A = P().team(m.away);
    const an = S().analyse(m), r = an && an.sim;
    if (!r) return empty(H, A);
    const RM = App.rugbyModel;
    const lg = P().league(m.league) || {};
    const bon = lg.bonus || { tries: 4, def: 7 };
    const fH = P().form(m.home, 10, m.kickoff), fA = P().form(m.away, 10, m.kickoff);
    const hh = P().h2h(m.home, m.away, m.kickoff).slice(0, 8).map(x => {
      const hs = x.home === m.home;
      const tr = x.tries ? (hs ? [x.tries.h, x.tries.a] : [x.tries.a, x.tries.h]) : null;
      return { x, gf: hs ? x.fh : x.fa, ga: hs ? x.fa : x.fh, tH: tr ? tr[0] : null, tA: tr ? tr[1] : null, hs };
    });
    const row = k => an.rows.find(x => x.mk.k === k);
    const lines = m.lines || {};
    const out = [], add = adder(out, m);
    const tf = l => l.filter(x => x.tf != null);

    // Total de points : la ligne des bookmakers s'il y en a une, et des lignes autour.
    const L0 = lines.t != null ? lines.t : half(r.lh + r.la);
    for (const d of [-10, -5, 0, 5, 10]) {
      const t = L0 + d, p = RM.totalOver(r, t), bk = d === 0 && lines.t != null;
      const ev = u => [
        { txt: `${H.name}, 10 derniers matchs`, ...freq(fH, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t)) },
        { txt: `${A.name}, 10 derniers matchs`, ...freq(fA, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t)) },
        ...h2hEv(hh, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t), 'Face-à-face'),
      ];
      add({ id: `n:t>${t}`, opp: `n:t<${t}`, grp: 'tot', cat: 'Points', label: `Plus de ${f1(t)} points`, p, row: bk ? row('TO') : null, ev: ev(false) });
      add({ id: `n:t<${t}`, opp: `n:t>${t}`, grp: 'tot', cat: 'Points', label: `Moins de ${f1(t)} points`, p: 1 - p, row: bk ? row('TU') : null, ev: ev(true) });
    }
    // Handicaps : home + h passe si l'écart (domicile − extérieur) + h > 0.
    const nm = T => T.short || T.name;
    for (const h of [-14.5, -7.5, -3.5, 3.5, 7.5, 14.5]) {
      const pH = RM.marginOver(r, -h), pA = 1 - RM.marginOver(r, h);
      const sg = x => `${x > 0 ? '+' : '−'}${f1(Math.abs(x))}`;
      add({ id: `n:m>${-h}`, grp: 'hcH', cat: 'Handicap', label: `${nm(H)} ${sg(h)}`, p: pH, side: 'h', ev: [
        { txt: `${H.name}, 10 derniers matchs`, ...freq(fH, x => x.gf - x.ga + h > 0) },
        ...h2hEv(hh, x => x.gf - x.ga + h > 0, 'Face-à-face') ] });
      add({ id: `n:m<${h}`, grp: 'hcA', cat: 'Handicap', label: `${nm(A)} ${sg(h)}`, p: pA, side: 'a', ev: [
        { txt: `${A.name}, 10 derniers matchs`, ...freq(fA, x => x.gf - x.ga + h > 0) },
        ...h2hEv(hh, x => x.ga - x.gf + h > 0, 'Face-à-face') ] });
    }
    // La ligne des bookmakers, avec sa cote.
    if (lines.s != null && row('SH') && row('SA')) {
      for (const [k, side] of [['SH', 'h'], ['SA', 'a']]) {
        const x = row(k);
        if (!x || !(x.p > 0)) continue;
        const id = side === 'h' ? `n:m>${-lines.s}` : `n:m<${-lines.s}`;
        const T = side === 'h' ? H : A, f = side === 'h' ? fH : fA;
        const h = side === 'h' ? lines.s : -lines.s;
        add({ id, grp: side === 'h' ? 'hcH' : 'hcA', cat: 'Handicap', label: x.label, p: x.p, side, row: x, bonus: 0.02, ev: [
          { txt: `${T.name}, 10 derniers matchs`, ...freq(f, y => y.gf - y.ga + h > 0) }] });
      }
    }
    // Bonus offensif et défensif.
    const boOk = x => (bon.tryDiff ? x.gf > x.ga && x.tf - x.ta >= bon.tryDiff : x.tf >= bon.tries);
    const bdOk = x => x.gf < x.ga && x.ga - x.gf <= bon.def;
    const concOk = x => (bon.tryDiff ? x.ga > x.gf && x.ta - x.tf >= bon.tryDiff : x.ta >= bon.tries);
    add({ id: 'boh', cat: 'Bonus', label: `Bonus offensif ${H.name}`, p: r.boH, side: 'h', ev: [
      { txt: `${H.name} l'a pris, 10 derniers`, ...freq(tf(fH), boOk) }, { txt: `${A.name} l'a concédé, 10 derniers`, ...freq(tf(fA), concOk) }] });
    add({ id: 'boa', cat: 'Bonus', label: `Bonus offensif ${A.name}`, p: r.boA, side: 'a', ev: [
      { txt: `${A.name} l'a pris, 10 derniers`, ...freq(tf(fA), boOk) }, { txt: `${H.name} l'a concédé, 10 derniers`, ...freq(tf(fH), concOk) }] });
    add({ id: 'bdh', cat: 'Bonus', label: `Bonus défensif ${H.name}`, p: r.bdH, side: 'h', ev: [{ txt: `${H.name}, 10 derniers matchs`, ...freq(fH, bdOk) }] });
    add({ id: 'bda', cat: 'Bonus', label: `Bonus défensif ${A.name}`, p: r.bdA, side: 'a', ev: [{ txt: `${A.name}, 10 derniers matchs`, ...freq(fA, bdOk) }] });
    // Essais : 3 ou plus pour une équipe, et pour les deux.
    const ge = (d, k) => d.reduce((t, p, i) => t + (i >= k ? p : 0), 0);
    // Notre simulation surestimait un peu ces paris : chance baissée de 7 %, et proposés seulement si les deux équipes
    // le confirment (l'équipe a marqué 3 essais dans 6 de ses 10 derniers matchs, l'adversaire en a pris 3 dans 5).
    const tries3 = (T, O) => freq(tf(T), x => x.tf >= 3).k >= 6 && freq(tf(O), x => x.ta >= 3).k >= 5;
    if (tries3(fH, fA)) add({ id: 'n:th>2.5', cat: 'Essais', label: `${H.name} marque 3 essais ou plus`, p: ge(r.tH, 3) * 0.93, side: 'h', ev: [
      { txt: `${H.name}, 10 derniers matchs`, ...freq(tf(fH), x => x.tf >= 3) }, { txt: `${A.name} en encaisse 3+, 10 derniers`, ...freq(tf(fA), x => x.ta >= 3) }] });
    if (tries3(fA, fH)) add({ id: 'n:ta>2.5', cat: 'Essais', label: `${A.name} marque 3 essais ou plus`, p: ge(r.tA, 3) * 0.93, side: 'a', ev: [
      { txt: `${A.name}, 10 derniers matchs`, ...freq(tf(fA), x => x.tf >= 3) }, { txt: `${H.name} en encaisse 3+, 10 derniers`, ...freq(tf(fH), x => x.ta >= 3) }] });
    add({ id: 'b3', cat: 'Essais', label: 'Les deux équipes marquent 3 essais ou plus', p: r.both3, ev: [
      { txt: `${H.name}, 10 derniers matchs`, ...freq(tf(fH), x => x.tf >= 3 && x.ta >= 3) }, { txt: `${A.name}, 10 derniers matchs`, ...freq(tf(fA), x => x.tf >= 3 && x.ta >= 3) }] });

    // Marqueurs d'essais : simulation + essais déjà marqués contre cet adversaire (face-à-face de la saison passée et de celle-ci).
    const sims = r.scorers ? [...r.scorers.home.map(p => ({ ...p, side: 'h', T: H })), ...r.scorers.away.map(p => ({ ...p, side: 'a', T: A }))] : [];
    const withEv = hh.filter(y => y.x.ev && y.x.ev.length);
    for (const p of sims) {
      if (p.sel === 'abs' || !(p.any > 0)) continue;
      const O = p.side === 'h' ? A : H;
      let k = 0, g = 0;
      for (const y of withEv) {
        const sd = (p.side === 'h') === y.hs ? 'home' : 'away';
        const n = y.x.ev.filter(e => (e.k === 'try') && e.side === sd && e.p && samePlayer(e.p, p.name)).length;
        if (n) { k++; g += n; }
      }
      if (p.any < 0.25 && k < 1) continue;
      const hist = k ? { m: k, n: withEv.length, g } : null;
      const ev = [];
      if (withEv.length) ev.push({ txt: `essai contre ${O.name}`, k, n: withEv.length, g, vs: true });
      if (p.pm) ev.push(p.sm != null ? { txt: `a marqué dans ${p.sm} des ${p.pm} matchs (${p.t} essai${p.t > 1 ? 's' : ''})`, k: p.sm, n: p.pm }
        : { txt: `${p.t} essai${p.t > 1 ? 's' : ''} en ${p.pm} match${p.pm > 1 ? 's' : ''} cette saison`, k: Math.min(p.t, p.pm), n: p.pm });
      const bonus = hist && hist.m >= 2 && hist.m / withEv.length >= 0.5 ? 0.12 : hist && hist.m >= 2 ? 0.06 : 0;
      add({ id: 'tr:' + p.name, cat: 'Essai', label: `${p.name} marque un essai`, p: p.any, player: p, T: p.T, side: p.side, hist, ev, bonus });
    }
    const { list, top } = finish(out);
    const prof = [['Points attendus', `${Math.round(r.lh)} – ${Math.round(r.la)}`], ['Essais attendus', `${f1(r.triesH)} – ${f1(r.triesA)}`]];
    if (hh.length) prof.push(['Face-à-face', `${hh.length} match${hh.length > 1 ? 's' : ''}`], ['Points par face-à-face', f1(hh.reduce((t, y) => t + y.gf + y.ga, 0) / hh.length)]);
    return { list, top, H, A, r, an, prof, faces: sims,
      note: 'Les bookmakers ne nous donnent que le vainqueur, le handicap et le total de points : pour les essais et les bonus, compare toi-même.' };
  }

  // ---------- Basket : total, points de chaque équipe, handicaps, points des joueurs (NBA) ----------
  // Joueurs d'une équipe cette saison : points match par match (feuilles de match ESPN), du plus récent au plus ancien.
  function playersOf(teamId, before) {
    const box = P().box ? P().box() : null;
    if (!box) return [];
    const by = new Map();
    const ms = P().matches().filter(x => x.status === 'ft' && x.kickoff < before && (x.home === teamId || x.away === teamId) && box[x.id])
      .sort((a, b) => b.kickoff - a.kickoff);
    for (const x of ms) {
      const side = x.home === teamId ? 0 : 1, opp = side ? x.home : x.away;
      for (const [sd, pid, min, pts] of box[x.id]) {
        if (sd !== side) continue;
        if (!by.has(pid)) by.set(pid, { pid, name: P().playerName(pid), g: [] });
        by.get(pid).g.push({ pts, min, opp, t: x.kickoff });
      }
    }
    return [...by.values()].map(p => {
      const g = p.g, n = g.length, l10 = g.slice(0, 10);
      const avg = l => l.reduce((t, x) => t + x.pts, 0) / l.length;
      const mean = avg(g), m10 = avg(l10);
      const sd = Math.sqrt(g.reduce((t, x) => t + (x.pts - mean) ** 2, 0) / Math.max(1, n - 1));
      return { ...p, n, mean, m10, sd, min: g.slice(0, 10).reduce((t, x) => t + x.min, 0) / l10.length, played: ms.length };
    });
  }
  function basketBuild(m, now) {
    const H = P().team(m.home), A = P().team(m.away);
    const an = S().analyse(m);
    if (!an || !an.pred) return empty(H, A);
    const fH = P().form(m.home, 10, m.kickoff), fA = P().form(m.away, 10, m.kickoff);
    const hh = P().h2h(m.home, m.away, m.kickoff).slice(0, 6).map(x => {
      const hs = x.home === m.home;
      return { gf: hs ? x.fh : x.fa, ga: hs ? x.fa : x.fh };
    });
    const out = [], add = adder(out, m);
    const nm = T => T.nick || T.short || T.name;
    const sdT = an.sdt / (m.bl ? Math.SQRT2 : 1.25);
    const tOver = (mu, t) => 1 - Phi((t - mu) / sdT);
    // Total du match.
    const L = half(an.total), bl = m.bl || {};
    // Nos lignes autour du total prévu, plus la ligne du bookmaker (NBA) pour comparer à sa vraie cote.
    // Avec la ligne du bookmaker, on reste près d'elle : ce sont les lignes qu'on trouve vraiment chez les bookmakers.
    const tl = (bl.t != null ? [-6, -4, -2, 0, 2, 4, 6] : [-9, -6, -3, 0, 3, 6, 9]).map(d => L + d);
    if (bl.t != null && !tl.includes(bl.t)) tl.push(bl.t);
    for (const t of tl) {
      const p = an.tOver(t);
      const ev = u => [
        { txt: `${H.name}, 10 derniers matchs`, ...freq(fH, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t)) },
        { txt: `${A.name}, 10 derniers matchs`, ...freq(fA, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t)) },
        ...h2hEv(hh, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t), 'Face-à-face')];
      add({ id: `n:t>${t}`, opp: `n:t<${t}`, grp: 'tot', cat: 'Total', label: `Plus de ${f1(t)} points`, p, ev: ev(false) });
      add({ id: `n:t<${t}`, opp: `n:t>${t}`, grp: 'tot', cat: 'Total', label: `Moins de ${f1(t)} points`, p: 1 - p, ev: ev(true) });
    }
    // Points de chaque équipe : son attaque et la défense d'en face.
    // Sans ligne de bookmaker (Euroligue, Betclic Élite sans cote), ces paris passaient trop peu : on ne les propose plus.
    if (bl.t != null) for (const [T, O, mu, f, fo, k, side] of [[H, A, an.mu.h, fH, fA, 'h', 'h'], [A, H, an.mu.a, fA, fH, 'a', 'a']]) {
      const l0 = half(mu);
      for (const d of (bl.t != null ? [-4, -2, 0, 2, 4] : [-6, -3, 0, 3, 6])) {
        const t = l0 + d, p = tOver(mu, t);
        // « Plus de X pts » d'une équipe : passé bien moins qu'annoncé (40 à 59 %) ; seuls les « moins de » restent.
        if (false) add({ id: `n:${k}>${t}`, opp: `n:${k}<${t}`, grp: 'pts' + k, cat: 'Points équipe', label: `${nm(T)} plus de ${f1(t)} pts`, p, side, ev: [
          { txt: `${T.name} en marque plus, 10 derniers`, ...freq(f, x => x.gf > t) }, { txt: `${O.name} en encaisse plus, 10 derniers`, ...freq(fo, x => x.ga > t) }] });
        add({ id: `n:${k}<${t}`, opp: `n:${k}>${t}`, grp: 'pts' + k, cat: 'Points équipe', label: `${nm(T)} moins de ${f1(t)} pts`, p: 1 - p, side, ev: [
          { txt: `${T.name} en marque moins, 10 derniers`, ...freq(f, x => x.gf < t) }, { txt: `${O.name} en encaisse moins, 10 derniers`, ...freq(fo, x => x.ga < t) }] });
      }
    }
    // Handicaps.
    const sg = x => `${x > 0 ? '+' : '−'}${f1(Math.abs(x))}`;
    // Avec le handicap du bookmaker : seulement les lignes proches de la sienne (± 6 points).
    let hl = [-12.5, -9.5, -6.5, -3.5, -1.5, 1.5, 3.5, 6.5, 9.5, 12.5];
    if (bl.s != null) { hl = hl.filter(h => Math.abs(h - bl.s) <= 6 || Math.abs(h + bl.s) <= 6); if (bl.s % 1 && !hl.includes(bl.s)) hl.push(bl.s); }
    for (const h of hl) {
      add({ id: `n:m>${-h}`, grp: 'hcH', cat: 'Handicap', label: `${nm(H)} ${sg(h)}`, p: an.over(-h), side: 'h', ev: [
        { txt: `${H.name}, 10 derniers matchs`, ...freq(fH, x => x.gf - x.ga + h > 0) }, ...h2hEv(hh, x => x.gf - x.ga + h > 0, 'Face-à-face')] });
      add({ id: `n:m<${h}`, grp: 'hcA', cat: 'Handicap', label: `${nm(A)} ${sg(h)}`, p: 1 - an.over(h), side: 'a', ev: [
        { txt: `${A.name}, 10 derniers matchs`, ...freq(fA, x => x.gf - x.ga + h > 0) }, ...h2hEv(hh, x => x.ga - x.gf + h > 0, 'Face-à-face')] });
    }
    // Joueurs (NBA) : les 3 meilleurs marqueurs de chaque équipe qui jouent, plus de X points.
    const faces = [];
    for (const [T, O, side] of [[H, A, 'h'], [A, H, 'a']]) {
      const inj = (P().injuries ? P().injuries(side === 'h' ? m.home : m.away) : []).filter(x => /Absent|Suspendu|Incertain|Peu probable/.test(x.s)).map(x => x.n);
      const ps = playersOf(side === 'h' ? m.home : m.away, m.kickoff)
        .filter(p => p.name && p.n >= 8 && p.min >= 22 && !inj.some(n => samePlayer(n, p.name)))
        .sort((a, b) => b.m10 - a.m10).slice(0, 3);
      for (const p of ps) {
        // Points attendus : surtout la forme récente ; l'écart type de ses matchs, au moins 5 points.
        // Gros écart prévu : les titulaires sortent tôt (4e quart-temps). Moins de points attendus, plus d'incertitude.
        const gap = Math.abs(an.mu.h - an.mu.a), cut = Math.min(0.14, Math.max(0, gap - 7) * 0.012);
        const mu = (0.6 * p.m10 + 0.4 * p.mean) * (1 - cut), sd = Math.max(5, p.sd) * (1 + cut);
        const vs = p.g.filter(x => x.opp === (side === 'h' ? m.away : m.home));
        faces.push({ name: p.name, T, pid: p.pid, photo: P().playerPhoto(p.pid) });
        // Seulement les lignes proposées par les bookmakers (paliers de 5 : 4,5, 9,5, 14,5…) :
        // les deux plus proches sous sa moyenne.
        const lines = PP_LINES.filter(t => t < mu + 1).slice(-2);
        const blow = cut >= 0.05;
        for (const t of lines) {
          const pr = 1 - Phi((t - mu) / sd);
          const ev = [{ txt: '10 derniers matchs', ...freq(p.g.slice(0, 10), x => x.pts > t) }];
          if (p.n > 12) ev.push({ txt: 'cette saison', ...freq(p.g, x => x.pts > t) });
          if (vs.length) ev.push({ txt: `contre ${O.name}`, ...freq(vs, x => x.pts > t), vs: true });
          const c = { id: `pp:${p.name}>${t}`, grp: 'pp' + p.pid, cat: 'Points joueur', label: `${p.name} plus de ${f1(t)} pts`, p: pr, side, T, player: { name: p.name, pid: p.pid, photo: P().playerPhoto(p.pid) }, ev,
            sub: `${f1(p.m10)} pts en moyenne sur 10 matchs${blow ? ' · match qui peut être plié tôt' : ''}` };
          add(c);
        }
      }
    }
    const { list, top } = finish(out);
    const prof = [['Points prévus', `${Math.round(an.mu.h)} – ${Math.round(an.mu.a)}`], ['Total prévu', String(Math.round(an.total))], ['Écart prévu', `${an.margin > 0 ? '+' : '−'}${f1(Math.abs(an.margin))} ${nm(H)}`]];
    if (hh.length) prof.push(['Face-à-face', `${hh.length} · ${f1(hh.reduce((t, x) => t + x.gf + x.ga, 0) / hh.length)} pts`]);
    return { list, top, H, A, an, prof, faces,
      note: `${m.bl ? `Cotes ${m.bl.bk}${m.league === 'nba' ? ' (via ESPN)' : ''} pour la ligne principale du total et du handicap ; pour les autres lignes, compare avec la « cote à viser ».` : 'Pas encore de cote de bookmaker pour ce match : compare toi-même avec la « cote à viser ».'}${m.league === 'nba' ? ' Points des joueurs : feuilles de match ESPN de la saison.' : ' Points des joueurs : NBA seulement.'}` };
  }

  // ---------- Hockey : total de buts, handicaps, buts d'une équipe, buteur, passe, point ----------
  function hockeyBuild(m, now) {
    const H = P().team(m.home), A = P().team(m.away);
    const an = S().analyse(m);
    if (!an || !an.pred) return empty(H, A);
    const fH = P().form(m.home, 10, m.kickoff), fA = P().form(m.away, 10, m.kickoff);
    const hh = P().h2h(m.home, m.away, m.kickoff).slice(0, 6).map(x => { const hs = x.home === m.home; return { gf: hs ? x.fh : x.fa, ga: hs ? x.fa : x.fh }; });
    const out = [], add = adder(out, m), bl = m.bl || {};
    const nm = T => T.nick || T.short || T.name;
    // Total de buts (prolongation comprise) : la ligne du bookmaker et celles d'à côté.
    const tl = bl.t != null ? [bl.t - 1, bl.t, bl.t + 1] : [4.5, 5.5, 6.5, 7.5];
    for (const t of tl) {
      const p = an.tOver(t);
      const ev = u => [
        { txt: `${H.name}, 10 derniers matchs`, ...freq(fH, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t)) },
        { txt: `${A.name}, 10 derniers matchs`, ...freq(fA, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t)) },
        ...h2hEv(hh, x => (u ? x.gf + x.ga < t : x.gf + x.ga > t), 'Face-à-face')];
      add({ id: `n:t>${t}`, opp: `n:t<${t}`, grp: 'tot', cat: 'Total', label: `Plus de ${f1(t)} buts`, p, ev: ev(false) });
      add({ id: `n:t<${t}`, opp: `n:t>${t}`, grp: 'tot', cat: 'Total', label: `Moins de ${f1(t)} buts`, p: 1 - p, ev: ev(true) });
    }
    // Handicaps ±1,5 (puck line).
    for (const h of [-1.5, 1.5]) {
      const sg = `${h > 0 ? '+' : '−'}1,5`;
      // −1,5 : il faut gagner de 2 buts. Nos chances sont justes sur la saison (≈ 45 % annoncés, 46 % réels sur 518 matchs),
      // mais c'est un pile ou face à grosse cote : jamais pari du match, et placé après les paris plus sûrs.
      add({ id: `n:m>${-h}`, grp: 'hcH', cat: 'Handicap', label: `${nm(H)} ${sg}`, p: an.over(-h), side: 'h', risky: h < 0, ev: [
        { txt: `${H.name}, 10 derniers matchs`, ...freq(fH, x => x.gf - x.ga + h > 0) }, ...h2hEv(hh, x => x.gf - x.ga + h > 0, 'Face-à-face')] });
      add({ id: `n:m<${h}`, grp: 'hcA', cat: 'Handicap', label: `${nm(A)} ${sg}`, p: 1 - an.over(h), side: 'a', risky: h < 0, ev: [
        { txt: `${A.name}, 10 derniers matchs`, ...freq(fA, x => x.ga - x.gf + h > 0) }, ...h2hEv(hh, x => x.ga - x.gf + h > 0, 'Face-à-face')] });
    }
    // Buts d'une équipe.
    for (const [T, O, k, f, fo] of [[H, A, 'h', fH, fA], [A, H, 'a', fA, fH]]) {
      for (const t of [1.5, 2.5, 3.5]) {
        const p = an.team(k, t);
        add({ id: `n:${k}>${t}`, opp: `n:${k}<${t}`, grp: 'g' + k, cat: 'Buts équipe', label: `${nm(T)} plus de ${f1(t)} buts`, p, side: k, ev: [
          { txt: `${T.name} en marque plus, 10 derniers`, ...freq(f, x => x.gf > t) }, { txt: `${O.name} en encaisse plus, 10 derniers`, ...freq(fo, x => x.ga > t) }] });
        add({ id: `n:${k}<${t}`, opp: `n:${k}>${t}`, grp: 'g' + k, cat: 'Buts équipe', label: `${nm(T)} moins de ${f1(t)} buts`, p: 1 - p, side: k, ev: [
          { txt: `${T.name} en marque moins, 10 derniers`, ...freq(f, x => x.gf < t) }, { txt: `${O.name} en encaisse moins, 10 derniers`, ...freq(fo, x => x.ga < t) }] });
      }
    }
    // Joueurs : les 4 meilleurs de chaque équipe (points attendus), buteur, passe décisive, au moins un point.
    const pls = S().players ? S().players(m) : { h: [], a: [] }, faces = [];
    for (const side of ['h', 'a']) {
      const T = side === 'h' ? H : A, O = side === 'h' ? A : H;
      for (const p of pls[side].slice(0, 4)) {
        const player = { name: p.name, pid: p.pid, photo: P().playerPhoto(p.pid) };
        faces.push({ ...player, T });
        const l10 = p.g.slice(0, 10), vs = p.vs;
        const mk = (k, f, lab) => {
          const ev = [{ txt: '10 derniers matchs', ...freq(l10, f) }, { txt: 'cette saison', ...freq(p.g, f) }];
          if (vs.length >= 2) ev.push({ txt: `contre ${O.name}`, ...freq(vs, f), vs: true });
          const kv = vs.filter(f).length;
          return { ev, hist: vs.length >= 2 && kv >= 2 ? { m: kv, n: vs.length } : null, agree: freq(l10, f).k / Math.max(1, l10.length), form: true, label: lab };
        };
        const sub = `${p.g10} but${p.g10 > 1 ? 's' : ''}, ${p.a10} passe${p.a10 > 1 ? 's' : ''} sur ses ${p.n10} derniers matchs`;
        const g = mk('g', x => x.gl > 0, `${p.name} marque un but`);
        add({ id: 'hg:' + p.name, grp: 'pl' + p.pid + 'g', cat: 'Buteur', p: p.pG, side, T, player, sub, ...g });
        const a = mk('a', x => x.as > 0, `${p.name} fait une passe décisive`);
        add({ id: 'ha:' + p.name, grp: 'pl' + p.pid + 'a', cat: 'Passe', p: p.pA, side, T, player, sub, ...a });
        const pt = mk('p', x => x.gl + x.as > 0, `${p.name} marque ou fait une passe (1 point ou plus)`);
        add({ id: 'hp:' + p.name, grp: 'pl' + p.pid + 'p', cat: 'Point', p: p.pP, side, T, player, sub, ...pt });
      }
    }
    const { list, top } = finish(out);
    const prof = [['Buts attendus', `${f1(an.mu.h)} – ${f1(an.mu.a)}`], ['Total prévu', f1(an.total)], ['Prolongation', U.pct(an.tie, 0)]];
    if (hh.length) prof.push(['Face-à-face', `${hh.length} · ${f1(hh.reduce((t, x) => t + x.gf + x.ga, 0) / hh.length)} buts`]);
    return { list, top, H, A, an, prof, faces,
      note: `${m.bl ? `Cotes ${m.bl.bk} (via ESPN) pour la ligne principale du total et du handicap ; pour les autres paris, compare avec la « cote à viser ».` : 'Pas encore de cote de bookmaker pour ce match : compare toi-même avec la « cote à viser ».'} Score final prolongation et tirs au but compris. Joueurs : feuilles de match ESPN de la saison.` };
  }

  // ---------- Tennis : sets ----------
  function tennisBuild(m, now) {
    const H = P().team(m.home), A = P().team(m.away);
    const an = S().analyse(m);
    if (!an || !an.pred) return empty(H, A);
    const need = (m.bo || 3) === 5 ? 3 : 2, full = 2 * need - 1;
    const fH = P().form(m.home, 10, m.kickoff), fA = P().form(m.away, 10, m.kickoff);
    const hh = P().h2h(m.home, m.away, m.kickoff).slice(0, 8).map(x => ({ gf: x.home === m.home ? x.fh : x.fa, ga: x.home === m.home ? x.fa : x.fh }));
    const out = [], add = adder(out, m);
    const nm = T => T.nick || T.name;
    const dec = x => x.gf + x.ga >= 3 && Math.min(x.gf, x.ga) === Math.max(x.gf, x.ga) - 1;
    const pStr = side => an.sets.filter(x => (side === 'h' ? x.h === need && x.a === 0 : x.a === need && x.h === 0)).reduce((t, x) => t + x.p, 0);
    add({ id: 'set:h', cat: 'Sets', label: `${nm(H)} gagne au moins un set`, p: an.oneSet.h, side: 'h', ev: [
      { txt: `${nm(H)} en a gagné un, 10 derniers`, ...freq(fH, x => x.gf >= 1) }, { txt: `${nm(A)} en a lâché un, 10 derniers`, ...freq(fA, x => x.ga >= 1) },
      ...h2hEv(hh, x => x.gf >= 1, 'Face-à-face')] });
    add({ id: 'set:a', cat: 'Sets', label: `${nm(A)} gagne au moins un set`, p: an.oneSet.a, side: 'a', ev: [
      { txt: `${nm(A)} en a gagné un, 10 derniers`, ...freq(fA, x => x.gf >= 1) }, { txt: `${nm(H)} en a lâché un, 10 derniers`, ...freq(fH, x => x.ga >= 1) },
      ...h2hEv(hh, x => x.ga >= 1, 'Face-à-face')] });
    add({ id: 'full', opp: 'str', cat: 'Sets', label: `Match en ${full} sets`, p: an.full, ev: [
      { txt: `${nm(H)}, 10 derniers matchs`, ...freq(fH, dec) }, { txt: `${nm(A)}, 10 derniers matchs`, ...freq(fA, dec) }, ...h2hEv(hh, dec, 'Face-à-face')] });
    const pS = pStr('h') + pStr('a');
    add({ id: 'str', opp: 'full', cat: 'Sets', label: `Match plié en ${need} sets`, p: pS, ev: [
      { txt: `${nm(H)}, 10 derniers matchs`, ...freq(fH, x => Math.min(x.gf, x.ga) === 0) }, { txt: `${nm(A)}, 10 derniers matchs`, ...freq(fA, x => Math.min(x.gf, x.ga) === 0) },
      ...h2hEv(hh, x => Math.min(x.gf, x.ga) === 0, 'Face-à-face')] });
    add({ id: 'strh', grp: 'strX', cat: 'Sets', label: `${nm(H)} gagne ${need}-0`, p: pStr('h'), side: 'h', ev: [
      { txt: `${nm(H)} l'a fait, 10 derniers`, ...freq(fH, x => x.res === 'V' && x.ga === 0) }, { txt: `${nm(A)} l'a subi, 10 derniers`, ...freq(fA, x => x.res === 'D' && x.gf === 0) }] });
    add({ id: 'stra', grp: 'strX', cat: 'Sets', label: `${nm(A)} gagne ${need}-0`, p: pStr('a'), side: 'a', ev: [
      { txt: `${nm(A)} l'a fait, 10 derniers`, ...freq(fA, x => x.res === 'V' && x.ga === 0) }, { txt: `${nm(H)} l'a subi, 10 derniers`, ...freq(fH, x => x.res === 'D' && x.gf === 0) }] });
    const { list, top } = finish(out);
    const prof = [['Set gagné', `${U.pct(an.s, 0)} – ${U.pct(1 - an.s, 0)}`], [`En ${full} sets`, U.pct(an.full, 0)]];
    if (hh.length) prof.push(['Face-à-face', `${hh.filter(x => x.gf > x.ga).length}–${hh.filter(x => x.ga > x.gf).length}`]);
    return { list, top, H, A, an, prof, faces: [], note: m.mo ? 'Cotes des sets estimées d’après la cote du vainqueur chez les bookmakers : vérifie chez le tien, joue à partir de la « cote à viser ».' : 'Pas encore de cote de bookmaker pour ce match : compare toi-même avec la « cote à viser ».' };
  }

  // ---------- Volley : sets (3, 4 ou 5), handicaps de sets, score exact ----------
  function volleyBuild(m, now) {
    const H = P().team(m.home), A = P().team(m.away);
    const an = S().analyse(m);
    if (!an || !an.pred) return empty(H, A);
    const fH = P().form(m.home, 10, m.kickoff), fA = P().form(m.away, 10, m.kickoff);
    const hh = P().h2h(m.home, m.away, m.kickoff).slice(0, 8).map(x => ({ gf: x.home === m.home ? x.fh : x.fa, ga: x.home === m.home ? x.fa : x.fh }));
    const out = [], add = adder(out, m);
    const nm = T => T.nick || T.name;
    const tot = x => x.gf + x.ga;
    const sp = (h, a) => an.sets.filter(x => x.h === h && x.a === a).reduce((t, x) => t + x.p, 0);
    const both = (f, g, txtH, txtA, hf) => [{ txt: txtH, ...freq(fH, f) }, { txt: txtA, ...freq(fA, g || f) }, ...h2hEv(hh, hf || f, 'Face-à-face')];
    add({ id: 'o35s', opp: 'str', cat: 'Sets', label: 'Plus de 3,5 sets (match en 4 ou 5 sets)', p: an.nSets[4] + an.nSets[5],
      ev: both(x => tot(x) > 3, null, `${nm(H)}, 10 derniers matchs`, `${nm(A)}, 10 derniers matchs`) });
    add({ id: 'str', opp: 'o35s', cat: 'Sets', label: 'Match plié en 3 sets', p: an.nSets[3],
      ev: both(x => tot(x) === 3, null, `${nm(H)}, 10 derniers matchs`, `${nm(A)}, 10 derniers matchs`) });
    add({ id: 'full', cat: 'Sets', label: 'Match en 5 sets (tie-break)', p: an.nSets[5],
      ev: both(x => tot(x) === 5, null, `${nm(H)}, 10 derniers matchs`, `${nm(A)}, 10 derniers matchs`) });
    add({ id: 'set:h', opp: 'strha', cat: 'Sets', label: `${nm(H)} gagne au moins un set`, p: an.oneSet.h, side: 'h',
      ev: both(x => x.gf >= 1, x => x.ga >= 1, `${nm(H)} en a gagné un, 10 derniers`, `${nm(A)} en a lâché un, 10 derniers`) });
    add({ id: 'set:a', cat: 'Sets', label: `${nm(A)} gagne au moins un set`, p: an.oneSet.a, side: 'a',
      ev: both(x => x.ga >= 1, x => x.gf >= 1, `${nm(H)} en a lâché un, 10 derniers`, `${nm(A)} en a gagné un, 10 derniers`, x => x.ga >= 1) });
    add({ id: 'hch', grp: 'hc', cat: 'Handicap', label: `${nm(H)} −1,5 set (gagne 3-0 ou 3-1)`, p: an.hcap.h, side: 'h',
      ev: both(x => x.gf - x.ga >= 2, x => x.ga - x.gf >= 2, `${nm(H)} l'a fait, 10 derniers`, `${nm(A)} l'a subi, 10 derniers`) });
    add({ id: 'hca', grp: 'hc', cat: 'Handicap', label: `${nm(A)} −1,5 set (gagne 3-0 ou 3-1)`, p: an.hcap.a, side: 'a',
      ev: both(x => x.ga - x.gf >= 2, x => x.gf - x.ga >= 2, `${nm(H)} l'a subi, 10 derniers`, `${nm(A)} l'a fait, 10 derniers`, x => x.ga - x.gf >= 2) });
    add({ id: 'hcah', grp: 'hc', cat: 'Handicap', label: `${nm(A)} +1,5 set`, p: 1 - an.hcap.h, side: 'a',
      ev: both(x => x.gf - x.ga < 2, x => x.ga - x.gf < 2, `${nm(H)} n'a pas gagné largement, 10 derniers`, `${nm(A)} a tenu, 10 derniers`) });
    add({ id: 'hcha', grp: 'hc', cat: 'Handicap', label: `${nm(H)} +1,5 set`, p: 1 - an.hcap.a, side: 'h',
      ev: both(x => x.ga - x.gf < 2, x => x.gf - x.ga < 2, `${nm(H)} a tenu, 10 derniers`, `${nm(A)} n'a pas gagné largement, 10 derniers`, x => x.ga - x.gf < 2) });
    for (const [hs, as] of [[3, 0], [3, 1], [3, 2], [0, 3], [1, 3], [2, 3]]) {
      const homeWin = hs === 3, w = homeWin ? H : A, l = homeWin ? as : hs;
      add({ id: `x${hs}${as}`, grp: 'exact', cat: 'Score exact', label: `${nm(w)} gagne 3-${l}`, p: sp(hs, as), side: homeWin ? 'h' : 'a',
        ev: both(x => (homeWin ? x.gf === 3 && x.ga === l : x.ga === 3 && x.gf === l), x => (homeWin ? x.ga === 3 && x.gf === l : x.gf === 3 && x.ga === l),
          `${nm(H)}, 10 derniers`, `${nm(A)}, 10 derniers`) });
    }
    const { list, top } = finish(out);
    const prof = [['Set gagné', `${U.pct(an.s, 0)} – ${U.pct(1 - an.s, 0)}`], ['En 4 ou 5 sets', U.pct(an.nSets[4] + an.nSets[5], 0)]];
    if (hh.length) prof.push(['Face-à-face', `${hh.filter(x => x.gf > x.ga).length}–${hh.filter(x => x.ga > x.gf).length}`]);
    return { list, top, H, A, an, prof, faces: [], note: 'Pas de cotes de bookmaker pour le volley sur le site : cote française estimée, compare avec la « cote à viser ».' };
  }

  function footBuild(m, now = Date.now()) {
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

    const add = adder(out, m);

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
    add({ id: 'o25', cat: 'Buts', label: 'Plus de 2,5 buts', p: o25, row: row('O25'), ev: goalsEv(2.5), opp: 'u25', check: s => s.h + s.a > 2 });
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
    add({ id: 'btts', cat: 'Buts', label: 'Les deux équipes marquent', p: btts, opp: 'bttsn', ev: bttsEv(false), check: s => s.h > 0 && s.a > 0 });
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
    const seen = new Set(), scorerOdds = [];
    for (const p of sims) {
      const hist = vsPlayers.find(x => x.t === p.side && same(x.n, p.name));
      if (p.any < 0.2 && !hist) continue;
      const O = p.side === 'h' ? A : H;
      const ev = [];
      if (hist) { seen.add(hist); ev.push({ txt: `a marqué contre ${O.name}`, k: hist.m, n: nMeets, g: hist.g, vs: true }); }
      ev.push(p.sm != null ? { txt: `a marqué dans ${p.sm} des ${p.pm} matchs de son équipe (${p.g} but${p.g > 1 ? 's' : ''})`, k: p.sm, n: p.pm, plain: true }
        : { txt: `${p.g} but${p.g > 1 ? 's' : ''} en ${p.pm} match${p.pm > 1 ? 's' : ''} cette saison`, k: Math.min(p.g, p.pm), n: p.pm, plain: true });
      // Bonus quand le joueur a marqué dans au moins la moitié des face-à-face (2 au minimum).
      const bonus = hist && hist.m >= 2 && hist.m / nMeets >= 0.5 ? 0.12 : hist && hist.m >= 2 ? 0.06 : 0;
      // Chance « du marché » : même part des buts de son équipe, mais avec les buts attendus selon les bookmakers.
      const g = mktModel(m), lo = p.side === 'h' ? r.lh : r.la;
      const mq = g && lo > 0.05 && p.any < 0.99 ? 1 - Math.pow(1 - p.any, (p.side === 'h' ? g.lh : g.la) / lo) : null;
      // Buteurs : affichés avec leur cote, jamais conseillés (trop aléatoires).
      const b = bookFor(m, 'sc:' + p.name);
      const q = b && b.q > 0 && b.q < 1 ? b.q : mq;
      scorerOdds.push({ name: p.name, player: p, T: p.T, side: p.side, p: q != null ? (1 - MKT_W1) * p.any + MKT_W1 * q : p.any, best: b, vs: hist ? hist.m : 0, nMeets });
    }
    scorerOdds.sort((x, y) => (y.best ? 1 : 0) - (x.best ? 1 : 0) || y.p - x.p);

    const { list: pick, top } = finish(out);
    // Profil du match en une ligne : buts attendus, face-à-face.
    const prof = [['Buts attendus', U.fmt(r.lh + r.la, 1)]];
    if (meets.length) prof.push(['Face-à-face', `${meets.length} match${meets.length > 1 ? 's' : ''}`],
      ['Buts par face-à-face', U.fmt(meets.reduce((t, x) => t + x.tot, 0) / meets.length, 1)], ['+2,5 buts', `${meets.filter(x => x.tot > 2).length}/${meets.length}`]);
    return { list: pick, top, scorers: scorerOdds.slice(0, 12), H, A, r, an, vs, meets, fH, fA, prof, faces: r.scorers ? [...r.scorers.home, ...r.scorers.away] : [],
      note: m.props ? 'Cotes des buteurs et de « les deux équipes marquent » relevées pour ce match.' : 'Cotes relevées : 1N2 et lignes de buts. Les cotes des buteurs ne sont relevées que pour quelques matchs par jour : ici, compare avec ton bookmaker.' };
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
  // m = le match (rugby : essais et bonus ; tennis : format), scored = buteurs / marqueurs d'essais (« h:Nom »),
  // ou pour le basket les points des joueurs ({ nom: points }).
  function judge(s, sc, scored, m) {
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
    // Rugby : bonus et essais (seulement si on connaît le nombre d'essais).
    if (m && /^(bo|bd)[ha]$/.test(s.id) && P().bonus) {
      const b = P().bonus(m, s.id[2] === 'h' ? 'home' : 'away');
      return s.id.startsWith('bo') ? (b.bo == null ? null : b.bo === 1) : b.bd === 1;
    }
    const tries = m && m.tries ? m.tries : null;
    if (s.id === 'b3') return tries ? tries.h >= 3 && tries.a >= 3 : null;
    // Volley : sets et handicaps (sc = sets gagnés).
    if (m && /^v\d/.test(m.id)) {
      if (Math.max(sc.h, sc.a) !== 3) return null;
      if (s.id === 'o35s') return t > 3;
      if (s.id === 'hch') return sc.h - sc.a >= 2;
      if (s.id === 'hca') return sc.a - sc.h >= 2;
      if (s.id === 'hcah') return sc.h - sc.a < 2;
      if (s.id === 'hcha') return sc.a - sc.h < 2;
      const x = /^x(\d)(\d)$/.exec(s.id);
      if (x) return sc.h === +x[1] && sc.a === +x[2];
    }
    // Tennis : sets (sc = sets gagnés).
    if (m && /^(set:[ha]|full|str|str[ha])$/.test(s.id)) {
      // Abandon ou forfait : pari annulé. Le nombre de sets gagnants se lit sur le score final.
      if (m.end === 'ret' || m.end === 'wo') return null;
      const need = Math.max(sc.h, sc.a);
      if (need < 2) return null;
      if (s.id === 'set:h') return sc.h >= 1;
      if (s.id === 'set:a') return sc.a >= 1;
      if (s.id === 'full') return t === 2 * need - 1;
      if (s.id === 'str') return t === need;
      if (s.id === 'strh') return sc.h === need && sc.a === 0;
      return sc.a === need && sc.h === 0;
    }
    // Lignes de points : n:t>225.5 (total), n:h / n:a (une équipe), n:m (écart domicile − extérieur), n:th / n:ta (essais).
    const nm = /^n:(t|h|a|m|th|ta)([<>])(-?[\d.]+)$/.exec(s.id);
    if (nm) {
      const v = { t, h: sc.h, a: sc.a, m: sc.h - sc.a, th: tries && tries.h, ta: tries && tries.a }[nm[1]];
      if (v == null) return null;
      return nm[2] === '>' ? v > +nm[3] : v < +nm[3];
    }
    // Hockey : buteur, passe décisive, au moins un point (feuille de match).
    const hk = /^h([gap]):(.+)$/.exec(s.id);
    if (hk) {
      if (!scored || Array.isArray(scored)) return null;
      const k = Object.keys(scored).find(n => samePlayer(n, hk[2]));
      if (k == null) return null;   // joueur absent de la feuille : pari remboursé
      const [g, a] = scored[k];
      return hk[1] === 'g' ? g > 0 : hk[1] === 'a' ? a > 0 : g + a > 0;
    }
    // Basket : points d'un joueur.
    if (s.id.startsWith('pp:')) {
      const [name, line] = s.id.slice(3).split('>');
      if (!scored || Array.isArray(scored)) return null;
      const k = Object.keys(scored).find(n => samePlayer(n, name));
      return k == null ? null : scored[k] > +line;   // joueur absent de la feuille : pari remboursé
    }
    if (s.id.startsWith('sc:') || s.id.startsWith('tr:')) {
      const side = s.side || s.s;
      // Équipe sans but (sans essai) : le joueur n'a pas marqué, même sans la liste des marqueurs.
      if (s.id.startsWith('sc:') && ((side === 'h' && sc.h === 0) || (side === 'a' && sc.a === 0))) return false;
      if (s.id.startsWith('tr:') && tries && ((side === 'h' && tries.h === 0) || (side === 'a' && tries.a === 0))) return false;
      if (!scored || !Array.isArray(scored)) return null;
      const name = s.id.slice(3);
      return scored.some(x => x.slice(0, 2) === side + ':' && samePlayer(x.slice(2), name));
    }
    return null;
  }

  // Marqueurs d'un match joué, selon le sport.
  function scoredOf(m) {
    const id = S().id;
    if (id === 'rugby') {
      if (!m.ev || !m.ev.some(e => e.k === 'try' && e.p)) return null;
      return m.ev.filter(e => e.k === 'try' && e.p).map(e => (e.side === 'home' ? 'h:' : 'a:') + e.p);
    }
    if (id === 'hockey') {
      const b = P().box && P().box(m.id);
      if (!b) return null;
      const o = {};
      for (const [, pid, , g, a] of b) o[P().playerName(pid)] = [g, a];
      return o;
    }
    if (id === 'basket') {
      const b = P().box && P().box(m.id);
      if (!b) return null;
      const o = {};
      for (const [, pid, , pts] of b) o[P().playerName(pid)] = pts;
      return o;
    }
    return P().scored ? P().scored(m.id) : null;
  }

  // Version courte d'un pari, enregistrée avant le match (scripts/preds.mjs) pour la page Bilan.
  const r2 = x => Math.round(x * 100) / 100;
  const record = list => list.map(s => ({
    id: s.id, l: s.label, c: s.cat, s: s.side || undefined,
    p: s.noProb ? null : Math.round(s.p * 1000) / 1000, f: r2(s.target),
    ...(!s.noProb && s.raw != null && Math.abs(s.raw - s.p) > 0.0005 ? { r: Math.round(s.raw * 1000) / 1000 } : {}),
    ...(s.best ? { o: s.best.o, b: s.best.book.name, ...(s.best.wx ? { wx: s.best.wx } : {}) } : {}),
    ...(s.mkt != null ? { q: Math.round(s.mkt * 1000) / 1000 } : {}),
    ...(s.est ? { e: s.est } : {}),
    ...(s.hist && s.hist.m >= 2 ? { hot: 1 } : {}),
    ...(s.top ? { top: 1 } : {}),
    ...(s.watch ? { w: 1 } : {}),
    ...(s.p0 != null ? { p0: Math.round(s.p0 * 1000) / 1000 } : {}),
  }));
  // Cote retenue pour le bilan : seulement une vraie cote de bookmaker (la cote à viser gonflait le rapport).
  const priceOf = s => s.o || null;

  // Tous les paris enregistrés des matchs joués, avec leur résultat (pour la page Bilan).
  // onlyLive : seulement ceux enregistrés avant le match (pas les recalculés).
  function results(onlyLive) {
    const out = [];
    for (const m of P().matches()) {
      if (m.status !== 'ft' || m.fh == null) continue;
      const pr = P().pred && P().pred(m.id);
      if (!pr || !pr.sp || stale(pr)) continue;
      if (onlyLive && (pr.spBf || pr.bf)) continue;
      const sc = { h: m.fh, a: m.fa };
      const scored = scoredOf(m);
      for (const s of pr.sp) {
        const ok = judge(s, sc, scored, m);
        if (ok == null) continue;
        out.push({ m, s, ok, price: priceOf(s), live: !(pr.spBf || pr.bf) });
      }
    }
    return out.sort((a, b) => a.m.kickoff - b.m.kickoff);
  }

  return { build, VALUE, TOP_VALUE, bookFor, judge, record, priceOf, samePlayer, results, scoredOf, PLAYER, calib, resetCalib, selPen, SPV, stale };
})();
