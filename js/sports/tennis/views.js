// Pages propres au tennis : comparaison des deux joueurs, scores en sets, fiche joueur, classement Elo et profils de jeu.
(() => {
  const U = App.util, esc = U.esc;
  const T = App.sports.tennis;
  const P = () => T.provider;
  const h = () => App.views.h;
  const DAY = 864e5;

  const SURF = { hard: 'Dur', clay: 'Terre battue', grass: 'Gazon' };
  const COND = { ho: 'Dur extérieur', hi: 'Dur intérieur', clay: 'Terre battue', grass: 'Gazon' };
  // Profils définis par le site à partir des seuls résultats (pas de statistiques de service gratuites).
  const PROF = {
    elite: ['Élite', 'Parmi les 10 meilleurs Elo du circuit : gagne sur toutes les surfaces.'],
    clay: ['Spécialiste terre', 'Nettement plus fort sur terre battue que sur les autres surfaces.'],
    fast: ['Surfaces rapides', 'Plus fort sur dur et gazon que sur terre battue.'],
    serve: ['Serveur', 'Beaucoup de sets finis au tie-break : garde bien son service, breake peu.'],
    fighter: ['Combattant', 'Va souvent au set décisif et le gagne souvent.'],
    solid: ['Régulier', 'Pas de point fort marqué selon la surface ou le scénario du match.'],
  };
  const TAGS = { tbw: 'Solide en tie-break', tbl: 'Fragile en tie-break', decw: 'Fort au set décisif', decl: 'Fragile au set décisif', serve: 'Beaucoup de tie-breaks' };
  const profName = k => (PROF[k] || ['—'])[0];
  const condOf = L => (L.surf === 'hard' ? (L.indoor ? 'hi' : 'ho') : L.surf);
  const rec = x => (x && x[0] + x[1] ? `${x[0]}V ${x[1]}D` : '—');
  const rate = x => (x && x[0] + x[1] ? x[0] / (x[0] + x[1]) : null);
  const pctOr = (v, d = '—') => (v == null ? d : U.pct(v, 0));
  const flag = t => (t.flag ? `<img class="flag" src="${esc(t.flag)}" alt="${esc(t.country || '')}" title="${esc(t.country || '')}" loading="lazy">` : '');
  const surfTag = s => `<span class="tag surf-${s}">${SURF[s] || 'Dur'}</span>`;

  // Sous le nom sur les cartes de match : rang Elo et tête de série.
  T.cardSub = (t, m) => {
    const side = m.home === t.id ? 0 : 1;
    const seed = m.seed && m.seed[side];
    return [t.rank ? `${t.rank}e Elo ${P().league(m.league).tour === 'wta' ? 'WTA' : 'ATP'}` : '', seed ? `tête de série ${seed}` : ''].filter(Boolean).join(' · ') || esc(P().league(m.league).name);
  };

  // Tuiles de l'en-tête de la fiche : Elo (général et surface), match au set décisif.
  T.headTiles = (m, H, A, an) => {
    const L = P().league(m.league);
    const es = t => (t.es && t.es[L.surf]) || '—';
    const out = [];
    if (H.elo && A.elo) out.push(['Elo', `${H.elo} – ${A.elo}`, `${SURF[L.surf]} : ${es(H)} – ${es(A)}`]);
    if (an.full != null) out.push([`Match en ${m.bo === 5 ? 5 : 3} sets`, U.pct(an.full, 0), '', an.full]);
    return out;
  };

  // Sous le score : le détail des sets.
  function headEvents(m, H, A) {
    const L = P().league(m.league);
    const sets = m.sets || [];
    const info = `<p class="mute small center">${surfTag(L.surf)}${L.indoor ? ' <span class="tag">Intérieur</span>' : ''} ${m.bo === 5 ? '<span class="tag">3 sets gagnants</span>' : ''} ${m.court ? `· ${esc(m.court)}` : ''}${m.end === 'ret' ? ' · abandon' : m.end === 'wo' ? ' · forfait' : ''}</p>`;
    if (!sets.length) return info;
    const cell = (x, y, tb) => `<td class="${x > y ? 'w' : ''}">${x}${tb != null && x < y ? `<sup>${tb}</sup>` : ''}</td>`;
    return `<table class="sets"><tbody>
      <tr><th>${esc(H.nick || H.name)}</th>${sets.map(s => cell(s[0], s[1], s[2])).join('')}</tr>
      <tr><th>${esc(A.nick || A.name)}</th>${sets.map(s => cell(s[1], s[0], s[2])).join('')}</tr></tbody></table>${info}`;
  }

  // ---------- Analyse ----------
  function lastN(t, n, before) { return P().form(t.id, n, before); }
  function seasonOn(t, surf) { return t.season && t.season[surf]; }

  // Ligne face à face : valeur de chaque joueur et deux barres ; le meilleur côté est en vert.
  // va / vb : nombres comparables (plus grand = mieux), null si inconnu.
  function bar(label, a, b, va, vb, hint) {
    const known = va != null && vb != null;
    const better = !known || va === vb ? '' : va > vb ? 'l' : 'r';
    const lo = known ? Math.min(va, vb, 0) : 0;
    const wa = known ? Math.max(0.06, (va - lo) / ((va - lo) + (vb - lo) || 1)) : 0.5;
    return `<div class="duel"><p>${label}${hint ? ` <i class="info" title="${esc(hint)}">i</i>` : ''}</p>
      <div><b class="${better === 'l' ? 'up' : ''}">${a}</b><span class="dbar"><u class="${better === 'l' ? 'up' : ''}" style="flex:${wa}"></u><u class="${better === 'r' ? 'up' : ''}" style="flex:${1 - wa}"></u></span><b class="${better === 'r' ? 'up' : ''}">${b}</b></div></div>`;
  }
  const sect = (t, body) => (body.trim() ? `<h4 class="duel-h">${t}</h4>${body}` : '');
  const pctRec = x => (rate(x) == null ? '—' : `${U.pct(rate(x), 0)}<small> ${x[0]}-${x[1]}</small>`);
  const LVL = { slam: 'Grand Chelem', 1000: 'Masters 1000', 250: 'ATP/WTA 250-500', finals: 'Masters de fin d’année', jo: 'Jeux olympiques' };
  const lvlName = (lv, tour) => (lv === '1000' ? (tour === 'wta' ? 'WTA 1000' : 'Masters 1000') : lv === '250' ? (tour === 'wta' ? 'WTA 250-500' : 'ATP 250-500') : LVL[lv] || '');
  // Bilan d'un joueur dans ce tournoi (toutes éditions), à partir de m.th : [date, tour, adversaire, gagné, score].
  const tourRec = l => (l && l.length ? [l.filter(x => x[3]).length, l.filter(x => !x[3]).length] : null);

  function ctxOf(m, H, A) {
    const L = P().league(m.league);
    const pH = H.prof || {}, pA = A.prof || {};
    return {
      L, pH, pA,
      vsH: H.byProf && pA.main && H.byProf[pA.main], vsA: A.byProf && pH.main && A.byProf[pH.main],
      vsHs: H.byProfS && H.byProfS[L.surf] && pA.main && H.byProfS[L.surf][pA.main], vsAs: A.byProfS && A.byProfS[L.surf] && pH.main && A.byProfS[L.surf][pH.main],
    };
  }

  // Bilan des deux joueurs à ce tour du tableau (finale, demi-finale…), tous tournois depuis 2024 : deux jauges.
  function rndBox(m, H, A) {
    const r = m.round;
    if (!r || /Qualif|Poules/i.test(r)) return '';
    const L = P().league(m.league);
    const row = (t, s) => {
      const b = t.byRnd && t.byRnd[r];
      if (!b) return { label: esc(t.nick || t.name), sub: 'jamais joué depuis 2024', v: 0, txt: '—', cls: s };
      const tot = Object.values(b).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
      const det = Object.entries(b).sort((x, y) => (y[1][0] + y[1][1]) - (x[1][0] + x[1][1])).slice(0, 2).map(([lv, x]) => `${lvlName(lv, L.tour)} ${x[0]}-${x[1]}`).join(' · ');
      return { label: esc(t.nick || t.name), sub: `${tot[0]}V-${tot[1]}D · ${esc(det)}`, v: rate(tot), txt: U.pct(rate(tot), 0), cls: s };
    };
    return `<section class="card pad rndbox"><div class="sim-head"><h3>🏆 ${esc(r)}</h3><span class="tag">bilan à ce tour · depuis 2024</span></div>
      ${App.charts.meters([row(H, 'h'), row(A, 'a')])}</section>`;
  }

  // Les deux styles côte à côte, avec l'écart de réussite contre le style adverse.
  function styleRow(c) {
    const a = rate(c.vsH), b = rate(c.vsA);
    const d = a != null && b != null ? a - b : null;
    return `<div class="srow"><div><span class="lbl">Style</span><b>${profName(c.pH.main)}</b></div>
      <em class="${d == null ? '' : d > 0 ? 'l' : 'r'}">${d == null || Math.abs(d) < 0.01 ? '=' : `${d > 0 ? '◀' : ''}${U.pct(Math.abs(d), 0)}${d < 0 ? '▶' : ''}`}</em>
      <div class="r"><span class="lbl">Style</span><b>${profName(c.pA.main)}</b></div></div>`;
  }

  // ---------- Onglet « Facteurs clés » ----------
  function analyseTab(m, H, A, now) {
    const an = T.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs pour juger ces joueurs.');
    const C = App.charts, badge = h().badge;
    const { L, pH, pA, vsH, vsA, vsHs, vsAs } = ctxOf(m, H, A);
    const before = m.kickoff;
    const fH = lastN(H, 10, before), fA = lastN(A, 10, before);
    const fr = f => (f.length ? f.filter(x => x.res === 'V').length / f.length : null);
    const pr = m.pr || {};
    const ehs = H.es && H.es[L.surf], eas = A.es && A.es[L.surf];
    const sH = seasonOn(H, L.surf), sA = seasonOn(A, L.surf);
    const c = condOf(L);
    const cH = H.byCond && H.byCond[c], cA = A.byCond && A.byCond[c];
    const lv = m.lvl, lH = lv && H.byLvl && H.byLvl[lv], lA = lv && A.byLvl && A.byLvl[lv];
    const tH = tourRec(m.th && m.th[0]), tA = tourRec(m.th && m.th[1]);
    const hh = P().h2h(m.home, m.away, before);
    const hw = hh.filter(x => x.home === m.home).length, hl = hh.length - hw;
    const hs = hh.filter(x => x.surf === L.surf), hsw = hs.filter(x => x.home === m.home).length;
    const ctx = pr.ctx, fat = m.fat;
    const surfL = SURF[L.surf].toLowerCase();
    const c0 = ctxOf(m, H, A);
    const favH = an.pred['1'] >= an.pred['2'], favT = favH ? H : A, pf = Math.max(an.pred['1'], an.pred['2']);
    const top = (an.sets || []).slice().sort((a, b) => b.p - a.p)[0];
    const need = m.bo === 5 ? 3 : 2;

    let html = `<div class="bento sim">
      ${h().potmMini(m, H, A)}
      ${top ? `<section class="card pad c3 b-score">
        <span class="kicker">Score en sets</span>
        <div class="hero-t">${badge(top.h > top.a ? H : A)}${esc((top.h > top.a ? H : A).nick || (top.h > top.a ? H : A).name)}</div>
        <div class="hero-n">${top.h}–${top.a}</div>
        <span class="hero-s"><b>${U.pct(top.p, 0)}</b> de chances</span>
      </section>` : ''}
      ${an.full != null ? `<section class="card pad c4 b-xg">
        <span class="kicker">Match en ${2 * need - 1} sets</span>
        <div class="hero-n">${U.pct(an.full, 0)}</div>
        ${C.meter(an.full, { big: true })}
        <div class="split-k"><span>${esc(H.nick || H.name)} prend un set : <b class="ink">${U.pct(an.oneSet.h, 0)}</b></span><span>${esc(A.nick || A.name)} : <b class="ink">${U.pct(an.oneSet.a, 0)}</b></span></div>
      </section>` : ''}
    </div>
    ${m.mo ? `<section class="card pad"><div class="sim-head"><h3>💰 Cotes vainqueur</h3><span class="tag">meilleure cote relevée</span></div>
      <div class="split-k"><span>${badge(H)} ${esc(H.nick || H.name)} : <b class="ink">${U.fmt(m.mo[0])}</b> <small class="mute">${esc(m.mo[2] || '')}</small></span>
      <span>${esc(A.nick || A.name)} ${badge(A)} : <b class="ink">${U.fmt(m.mo[1])}</b> <small class="mute">${esc(m.mo[3] || '')}</small></span></div></section>` : ''}
    ${rndBox(m, H, A)}
    <section class="card pad duels"><div class="vs-head"><span>${badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${badge(A)}</span></div>
      ${sect('Style de jeu', [styleRow(c0),
        bar('Contre le style adverse', pctRec(vsH), pctRec(vsA), rate(vsH), rate(vsA), `${H.name} contre les « ${profName(pA.main)} », ${A.name} contre les « ${profName(pH.main)} » (2 dernières saisons)`),
        bar(`Contre le style adverse, sur ${surfL}`, pctRec(vsHs), pctRec(vsAs), rate(vsHs), rate(vsAs)),
      ].join(''))}
      ${sect('Niveau et forme', [
        bar('Elo général', `${H.elo || '—'}${H.rank ? `<small> ${H.rank}e</small>` : ''}`, `${A.elo || '—'}${A.rank ? `<small> ${A.rank}e</small>` : ''}`, H.elo && H.elo - 1200, A.elo && A.elo - 1200, '1500 = niveau moyen du circuit'),
        bar(`Elo ${surfL}`, ehs || '—', eas || '—', ehs && ehs - 1200, eas && eas - 1200, 'Note calculée sur les seuls matchs de cette surface'),
        bar('10 derniers matchs', fr(fH) == null ? '—' : U.pct(fr(fH), 0), fr(fA) == null ? '—' : U.pct(fr(fA), 0), fr(fH), fr(fA)),
      ].join(''))}
      ${sect('Conditions', [
        bar(`Sur ${surfL} (saison)`, pctRec(sH && [sH[0], sH[1]]), pctRec(sA && [sA[0], sA[1]]), rate(sH), rate(sA)),
        bar(COND[c], pctRec(cH), pctRec(cA), rate(cH), rate(cA), 'Sur ce type de court, depuis 2024'),
        tH || tA ? bar('Dans ce tournoi', pctRec(tH), pctRec(tA), rate(tH), rate(tA), 'Toutes éditions depuis 2024 (voir l’onglet Tournoi)') : '',
        lv ? bar(lvlName(lv, L.tour), pctRec(lH), pctRec(lA), rate(lH), rate(lA)) : '',
        hh.length ? bar('Face-à-face', hw, hl, hw, hl, `Dont ${hs.length} sur ${surfL} : ${hsw}-${hs.length - hsw}`) : '',
      ].join(''))}
      ${sect('Moments clés', [
        bar('Tie-breaks gagnés', pctOr(pH.tb), pctOr(pA.tb), pH.tb, pA.tb),
        bar('Sets décisifs gagnés', pctOr(pH.dec), pctOr(pA.dec), pH.dec, pA.dec, '3e set (ou 5e) quand les deux joueurs sont à égalité'),
      ].join(''))}
      ${sect('Rythme et fatigue', [
        ctx ? bar('Matchs sur 14 jours', ctx[0], ctx[1], ctx[0], ctx[1], 'Un joueur qui enchaîne les matchs est en confiance : le modèle en tient compte') : '',
        ctx ? bar('Jours sans jouer', ctx[2] >= 99 ? '—' : ctx[2], ctx[3] >= 99 ? '—' : ctx[3], ctx[2] < 99 && ctx[3] < 99 ? -ctx[2] + 100 : null, ctx[2] < 99 && ctx[3] < 99 ? -ctx[3] + 100 : null, 'Plus de 30 jours sans match : le modèle baisse un peu ses chances') : '',
        fat ? bar('Jeux sur 7 jours', fat[0].g, fat[1].g, null, null, 'Pour info : la fatigue ne change pas les pronostics sur les saisons testées') : '',
      ].join(''))}
    </section>
    <p class="note">Modèle Elo (général et surface) testé sur les 8 475 matchs ATP/WTA de 2026 : 64 % de bons pronostics. En couleur : qui a l'avantage sur chaque ligne.</p>`;
    return html;
  }

  // ---------- Onglet « Style de jeu » ----------
  function styleTab(m, H, A) {
    const { L, pH, pA, vsH, vsA, vsHs, vsAs } = ctxOf(m, H, A);
    const C = App.charts;
    const surfL = SURF[L.surf].toLowerCase();
    const card = (t, s, p, opp, vs, vss) => {
      const last = lastN(t, 25, m.kickoff).filter(x => P().profOf(x.opp.id) === opp.main);
      const tile = (k, x) => `<div><span class="lbl">${k}</span><b>${pctOr(rate(x))}</b>${rate(x) != null ? C.meter(rate(x), { cls: s }) : ''}<small>${x ? `${x[0]}V-${x[1]}D` : 'aucun match'}</small></div>`;
      return `<section class="card pad c6"><div class="scl-h">${h().badge(t)}<span>${esc(t.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
        <div class="tags"><span class="tag good">${profName(p.main)}</span>${(p.tags || []).map(x => `<span class="tag">${TAGS[x]}</span>`).join('')}</div>
        <p class="lbl">contre les « ${profName(opp.main)} »</p>
        <div class="kt sm">${tile('Global', vs)}${tile(`Sur ${surfL}`, vss)}</div>
        ${last.length ? `<span class="pills">${last.slice(0, 12).reverse().map(x => `<span class="pill ${x.res}" data-tip="${esc(x.score)}|${esc(x.opp.name)}">${x.res}</span>`).join('')}</span>` : ''}
      </section>`;
    };
    return `<div class="bento">${card(H, 'h', pH, pA, vsH, vsHs)}${card(A, 'a', pA, pH, vsA, vsAs)}</div>`;
  }

  // ---------- Onglet « Tournoi » ----------
  function tournoiTab(m, H, A) {
    const L = P().league(m.league);
    const C = App.charts;
    const card = (t, s, l) => {
      const r = tourRec(l);
      const years = {};
      for (const x of l || []) (years[new Date(x[0]).getFullYear()] || (years[new Date(x[0]).getFullYear()] = [])).push(x);
      const ys = Object.keys(years).sort((a, b) => b - a);
      return `<section class="card pad c6"><div class="scl-h">${h().badge(t)}<span>${esc(t.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
        ${r ? `<div class="xg"><b class="${s}">${U.pct(rate(r), 0)}</b><small>${r[0]}V-${r[1]}D</small></div>${C.meter(rate(r), { cls: s, big: true })}` : '<p class="mute small">Jamais joué ce tournoi depuis 2024.</p>'}
        ${ys.map(y => {
          const xs = years[y];
          return `<div class="ed"><span class="lbl">${y}</span><span class="pills">${xs.map(x => `<span class="pill ${x[3] ? 'V' : 'D'}" data-tip="${esc(x[4])}|${esc(`${x[1]} · ${P().team(x[2]).name}`)}">${x[3] ? 'V' : 'D'}</span>`).join('')}</span></div>`;
        }).join('')}</section>`;
    };
    return `<div class="sec-h"><h2>${esc(L.name)}</h2><span>${SURF[L.surf]}${L.indoor ? ' intérieur' : ''}${m.lvl ? ` · ${lvlName(m.lvl, L.tour)}` : ''} · éditions depuis 2024</span></div>
      <div class="bento">${card(H, 'h', m.th && m.th[0])}${card(A, 'a', m.th && m.th[1])}</div>`;
  }

  // ---------- Onglet « H2H » ----------
  function h2hTab(m, H, A) {
    const hh = P().h2h(m.home, m.away, m.kickoff);
    if (!hh.length) return h().empty('Jamais affrontés sur le circuit depuis 2024.');
    const C = App.charts;
    const w = l => l.filter(x => x.home === m.home).length;
    const sp = (l, big) => C.split([{ v: w(l), cls: 's-h', label: H.nick || H.name, txt: String(w(l)) }, { v: l.length - w(l), cls: 's-a', label: A.nick || A.name, txt: String(l.length - w(l)) }], { big, min: 0.08 });
    const bySurf = ['hard', 'clay', 'grass'].map(sf => [sf, hh.filter(x => x.surf === sf)]).filter(x => x[1].length);
    const sets = hh.reduce((a, x) => (x.home === m.home ? [a[0] + x.fh, a[1] + x.fa] : [a[0] + x.fa, a[1] + x.fh]), [0, 0]);
    return `<section class="card pad"><div class="sim-head"><h3>Face-à-face</h3><span class="tag">${hh.length} match${hh.length > 1 ? 's' : ''} depuis 2024</span></div>
      <div class="mh-pn"><b class="h">${w(hh)}</b><span></span><b class="a">${hh.length - w(hh)}</b></div>
      ${sp(hh, true)}
      <div class="split-k"><span><i class="s-h"></i>${h().badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${h().badge(A)}<i class="s-a"></i></span></div>
      <div class="h2s">${bySurf.map(([sf, l]) => `<div><span class="lbl">${SURF[sf]}</span>${sp(l)}</div>`).join('')}
        <div><span class="lbl">Sets</span>${C.split([{ v: sets[0], cls: 's-h', label: `Sets ${H.nick || H.name}`, txt: String(sets[0]) }, { v: sets[1], cls: 's-a', label: `Sets ${A.nick || A.name}`, txt: String(sets[1]) }], { min: 0.08 })}</div></div>
    </section>
    <section class="card pad"><h3>Tous les duels</h3><ul class="flist">${hh.map(x => `<li><span class="mute">${U.shortDate(x.kickoff)}</span>
      <span><b>${esc(P().team(x.home).nick || P().team(x.home).name)}</b> bat ${esc(P().team(x.away).nick || P().team(x.away).name)} <small class="mute">${SURF[x.surf] || ''}${x.round ? ` · ${esc(x.round)}` : ''}</small></span><b>${esc(x.score)}</b></li>`).join('')}</ul></section>`;
  }

  // ---------- Onglet « Bilan » : % de victoires en barres face à face ----------
  function bilanTab(m, H, A) {
    const L = P().league(m.league);
    const sH = H.season, sA = A.season;
    const row = (k, a, b) => (a || b ? bar(k, pctRec(a), pctRec(b), rate(a), rate(b)) : '');
    const tot = b => (b ? Object.values(b).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]) : null);
    const RND = ['64e de finale', '32e de finale', '16e de finale', '1er tour', '2e tour', '3e tour', '8e de finale', 'Quart de finale', 'Demi-finale', 'Finale'];
    const rnds = RND.filter(r => (H.byRnd && H.byRnd[r]) || (A.byRnd && A.byRnd[r]));
    return `<section class="card pad duels"><div class="vs-head"><span>${h().badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${h().badge(A)}</span></div>
      ${sect(`Saison ${(sH || sA || {}).y || ''}`, [row('Toutes surfaces', sH && [sH.w, sH.l], sA && [sA.w, sA.l]), ...['hard', 'clay', 'grass'].map(sf => row(SURF[sf], sH && sH[sf], sA && sA[sf]))].join(''))}
      ${sect('Type de court · depuis 2024', Object.keys(COND).map(c => row(COND[c], H.byCond && H.byCond[c], A.byCond && A.byCond[c])).join(''))}
      ${sect('Niveau de tournoi', ['slam', '1000', '250', 'finals', 'jo'].map(lv => row(lvlName(lv, L.tour), H.byLvl && H.byLvl[lv], A.byLvl && A.byLvl[lv])).join(''))}
      ${rnds.length ? sect('Par tour', rnds.map(r => row(r, tot(H.byRnd && H.byRnd[r]), tot(A.byRnd && A.byRnd[r]))).join('')) : ''}
      ${sect('Moments clés', [bar('Tie-breaks gagnés', pctOr((H.prof || {}).tb), pctOr((A.prof || {}).tb), (H.prof || {}).tb, (A.prof || {}).tb), bar('Sets décisifs gagnés', pctOr((H.prof || {}).dec), pctOr((A.prof || {}).dec), (H.prof || {}).dec, (A.prof || {}).dec)].join(''))}
    </section>`;
  }

  // ---------- Onglet « Score en sets » ----------
  function setsTab(m, H, A) {
    const an = T.analyse(m);
    if (!an.pred) return h().empty('Pas de pronostic pour ce match.');
    const C = App.charts;
    const need = m.bo === 5 ? 3 : 2;
    const nm = t => t.nick || t.name;
    // Du plus large succès de l'un au plus large succès de l'autre.
    const order = an.sets.slice().sort((a, b) => (b.h - b.a) - (a.h - a.a));
    return `<div class="bento">
      <section class="card pad c7"><div class="sim-head"><h3>Score en sets</h3><span class="tag">calcul exact</span></div>
        ${C.cols(order.map(x => ({ label: `${x.h}-${x.a}`, v: x.p, txt: U.pct(x.p, 0), cls: x.h > x.a ? 'h' : 'a', tip: `${nm(x.h > x.a ? H : A)} gagne ${Math.max(x.h, x.a)} sets à ${Math.min(x.h, x.a)}` })), { h: 160, label: 'Score en sets' })}
        <div class="split-k"><span><i class="s-h"></i>${esc(nm(H))} gagne</span><span>${esc(nm(A))} gagne<i class="s-a"></i></span></div>
      </section>
      <section class="card pad c5"><h3>Sets</h3>
        ${C.meters([
          { label: `Match en ${2 * need - 1} sets`, v: an.full, txt: U.pct(an.full, 0) },
          { label: `${esc(nm(H))} prend un set`, v: an.oneSet.h, txt: U.pct(an.oneSet.h, 0), cls: 'h' },
          { label: `${esc(nm(A))} prend un set`, v: an.oneSet.a, txt: U.pct(an.oneSet.a, 0), cls: 'a' },
          { label: `Chaque set pour ${esc(nm(H))}`, v: an.s, txt: U.pct(an.s, 0), cls: 'h' }])}
      </section>
    </div>`;
  }

  // ---------- Forme ----------
  function formCard(t, s, before) {
    const f = lastN(t, 12, before);
    const head = `<div class="scl-h">${h().badge(t)}<span>${esc(t.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>`;
    if (!f.length) return `<section class="card pad c6">${head}${h().empty('Pas de match récent.')}</section>`;
    const w = f.filter(x => x.res === 'V').length;
    return `<section class="card pad c6">${head}
      <div class="pills lg">${f.slice(0, 10).reverse().map(x => `<span class="pill ${x.res}" data-tip="${esc(x.score)}|${esc(x.opp.name)}">${x.res}</span>`).join('')}</div>
      <div class="kt sm"><div><span class="lbl">Victoires</span><b>${w}/${f.length}</b>${App.charts.meter(w / f.length, { cls: s })}</div></div>
      <ul class="flist">${f.map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span>
        <span>${esc(x.opp.name)} <small class="mute">${SURF[x.surf] || ''}${x.round ? ` · ${esc(x.round)}` : ''}</small></span><b>${esc(x.score)}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul>
    </section>`;
  }
  function list(t, before) {
    const f = lastN(t, 12, before);
    if (!f.length) return h().empty('Pas de match récent.');
    return `<div class="pills lg">${f.slice(0, 10).reverse().map(x => `<span class="pill ${x.res}" data-tip="${esc(x.score)}|${esc(x.opp.name)}">${x.res}</span>`).join('')}</div>
      <ul class="flist">${f.map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span>
        <span>${esc(x.opp.name)} <small class="mute">${esc(P().league(x.league).name)}${x.round ? ` · ${esc(x.round)}` : ''} · ${SURF[x.surf] || ''}</small></span><b>${esc(x.score)}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul>`;
  }
  function formTab(m, H, A) {
    return `<div class="bento">${formCard(H, 'h', m.kickoff)}${formCard(A, 'a', m.kickoff)}</div>`;
  }

  // ---------- Classements : Elo ATP / WTA, profils ----------
  function classements(el, r) {
    const tour = r.q.l === 'wta' ? 'wta' : 'atp';
    const surf = ['clay', 'grass', 'hard'].includes(r.q.s) ? r.q.s : '';
    let rows = P().rankings(tour);
    if (surf) rows = rows.slice().sort((a, b) => (b.es ? b.es[surf] : 0) - (a.es ? a.es[surf] : 0));
    const lk = q => h().link('/classements', { l: tour, s: surf, ...q });
    const val = t => (surf ? (t.es ? t.es[surf] : 0) : t.elo) || 0;
    const top = rows.length ? val(rows[0]) : 1, lo = 1300;
    let html = `<h1>Classements</h1>${h().chips([{ id: 'atp', label: 'ATP' }, { id: 'wta', label: 'WTA' }], tour, id => h().link('/classements', { l: id, s: surf }))}
      ${h().chips([{ id: '', label: 'Elo général' }, { id: 'hard', label: 'Dur' }, { id: 'clay', label: 'Terre' }, { id: 'grass', label: 'Gazon' }], surf, id => lk({ s: id }))}
      <section class="card"><div class="scroll"><table class="tbl stand"><thead><tr><th class="r">#</th><th>Joueur</th><th class="r">${surf ? `Elo ${SURF[surf].toLowerCase()}` : 'Elo'}</th>${['hard', 'clay', 'grass'].filter(s => s !== surf).map(s => `<th class="r">${s === 'hard' ? 'Dur' : s === 'clay' ? 'Terre' : 'Gazon'}</th>`).join('')}${surf ? '<th class="r">Général</th>' : ''}<th>Profil</th><th class="r">Saison</th></tr></thead>
      <tbody>${rows.slice(0, 100).map((t, i) => {
        const inactive = t.lastPlay && Date.now() - t.lastPlay > 60 * DAY;
        return `<tr><td class="r mute">${i + 1}</td><td><span class="tcell">${h().badge(t)} ${h().teamLink(t)} ${flag(t)}${inactive ? ' <span class="tag" title="Dernier match il y a plus de 60 jours">absent</span>' : ''}</span></td>
        <td class="r"><span class="ptsb"><i><u style="width:${Math.max(2, ((val(t) - lo) / Math.max(1, top - lo)) * 100).toFixed(1)}%"></u></i><b>${val(t) || '—'}</b></span></td>
        ${['hard', 'clay', 'grass'].filter(s => s !== surf).map(s => `<td class="r mute">${t.es ? t.es[s] : '—'}</td>`).join('')}${surf ? `<td class="r mute">${t.elo}</td>` : ''}
        <td>${profName(t.prof && t.prof.main)}</td><td class="r">${t.season ? `${t.season.w}-${t.season.l}` : '—'}</td></tr>`;
      }).join('')}</tbody></table></div></section>
      <p class="note">Elo du site (pas le classement officiel) · 1500 = niveau moyen du circuit.</p>`;
    html += profilesCard();
    el.innerHTML = html;
  }

  // Matrice profil contre profil : bleu au-dessus de 50 % de victoires, orange en dessous, gris autour de 50 %.
  function profilesCard() {
    const M = P().matrix();
    const ks = Object.keys(PROF).filter(k => M[k]);
    if (!ks.length) return '';
    const cell = (a, b) => {
      const x = M[a] && M[a][b];
      if (!x || x[0] + x[1] < 15) return '<td class="pm-c">—</td>';
      const v = x[0] / (x[0] + x[1]);
      const k = Math.min(1, Math.abs(v - 0.5) / 0.2);
      return `<td class="pm-c ${v >= 0.5 ? 'up' : 'dn'}" style="--k:${(0.12 + 0.6 * k).toFixed(2)}" tabindex="0" data-tip="${U.pct(v, 0)}|${esc(`${PROF[a][0]} contre ${PROF[b][0]} · ${x[0]}V-${x[1]}D`)}">${U.pct(v, 0)}</td>`;
    };
    return `<div class="sec-h"><h2>Profils de jeu</h2><span>% de victoires de la ligne contre la colonne · 2 saisons</span></div>
      <section class="card pad"><div class="tags">${ks.map(k => `<span class="tag" tabindex="0" data-tip="${esc(PROF[k][0])}|${esc(PROF[k][1])}">${PROF[k][0]}</span>`).join('')}</div>
      <div class="scroll"><table class="pm"><thead><tr><th></th>${ks.map(k => `<th>${PROF[k][0]}</th>`).join('')}</tr></thead>
      <tbody>${ks.map(a => `<tr><th>${PROF[a][0]}</th>${ks.map(b => (a === b ? '<td class="pm-c">·</td>' : cell(a, b))).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="split-k pm-k"><span><i class="s-a"></i>perd plus souvent</span><span>gagne plus souvent<i class="s-h"></i></span></div></section>`;
  }

  // ---------- Fiche joueur ----------
  function equipe(el, r) {
    const t = P().team(r.parts[1]);
    if (!t || !t.elo) { el.innerHTML = h().empty('Joueur introuvable.'); return; }
    const C = App.charts;
    const now = Date.now();
    const f = lastN(t, 25, now);
    const w = f.filter(x => x.res === 'V').length;
    const p = t.prof || {};
    const se = t.season;
    const surfTile = sf => { const x = se && se[sf]; return `<div class="tile"><small>${SURF[sf]}</small><b>${t.es ? t.es[sf] : '—'}</b>${rate(x) != null ? `${C.meter(rate(x))}<em>${x[0]}V-${x[1]}D cette saison</em>` : '<em>Elo surface</em>'}</div>`; };
    let html = `<div class="team-h">${h().badge(t, true)}<div><h1>${esc(t.name)} ${h().favBtn(t)}</h1>
      <p class="sub">${flag(t)} ${esc(t.country || '')} · ${t.tour === 'wta' ? 'WTA' : 'ATP'} · ${t.n} matchs depuis 2024</p>
      <div class="tags"><span class="tag good">${profName(p.main)}</span>${(p.tags || []).map(x => `<span class="tag">${TAGS[x]}</span>`).join('')}</div></div>
      ${t.rank ? `<div class="rank-n"><b>${t.rank}e</b><small>Elo ${t.elo}</small></div>` : ''}</div>
      <div class="tiles">${surfTile('hard')}${surfTile('clay')}${surfTile('grass')}
        ${se ? `<div class="tile"><small>Saison ${se.y}</small><b>${se.w + se.l ? U.pct(se.w / (se.w + se.l), 0) : '—'}</b>${se.w + se.l ? C.split([{ v: se.w, cls: 's-g', label: 'Victoires', txt: `${se.w}V` }, { v: se.l, cls: 's-b', label: 'Défaites', txt: `${se.l}D` }], { min: 0.2 }) : ''}</div>` : ''}</div>
      <div class="bento">
        <section class="card pad c6"><h3>Moments clés</h3>
          ${C.meters([
            { label: 'Tie-breaks gagnés', v: p.tb || 0, txt: pctOr(p.tb), sub: p.tbRate != null ? `${U.pct(p.tbRate, 0)} des sets au tie-break` : '' },
            { label: 'Sets décisifs gagnés', v: p.dec || 0, txt: pctOr(p.dec) },
            ...Object.keys(COND).map(c => { const x = t.byCond && t.byCond[c]; return { label: COND[c], v: rate(x) || 0, txt: pctOr(rate(x)), sub: rec(x) }; })])}
        </section>
        <section class="card pad c6"><h3>Contre chaque profil</h3>
          ${C.meters(Object.keys(PROF).map(k => { const x = t.byProf && t.byProf[k]; return x ? { label: PROF[k][0], v: rate(x) || 0, txt: pctOr(rate(x)), sub: rec(x) } : null; }).filter(Boolean))}
        </section>
      </div>`;
    const next = P().matches().filter(m => (m.home === t.id || m.away === t.id) && P().status(m, now).s !== 'ft' && m.status !== 'off').slice(0, 4);
    if (next.length) html += `<div class="sec-h"><h2>Prochains matchs</h2></div><div class="mc-grid">${next.map(m => h().matchCard(m, now, {}, { date: true })).join('')}</div>`;
    html += `<section class="card pad mt"><h3>Derniers matchs · ${w}V ${f.length - w}D</h3>${list(t, now)}</section>`;
    el.innerHTML = html;
  }

  T.views = { headEvents, analyseTab, formTab, classements, equipe, extraTabs: { style: styleTab, tournoi: tournoiTab, sets: setsTab, h2h: h2hTab, bilan: bilanTab } };
})();
