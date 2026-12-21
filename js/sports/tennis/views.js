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

  // Bilan des deux joueurs à ce tour du tableau (finale, demi-finale…), tous tournois depuis 2024, par niveau.
  function rndBox(m, H, A) {
    const r = m.round;
    if (!r || /Qualif|Poules/i.test(r)) return '';
    const L = P().league(m.league);
    const line = t => {
      const b = t.byRnd && t.byRnd[r];
      if (!b) return `<p><b>${esc(t.name)}</b> : <span class="mute">jamais joué ce tour depuis 2024</span></p>`;
      const tot = Object.values(b).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
      const det = Object.entries(b).sort((x, y) => (y[1][0] + y[1][1]) - (x[1][0] + x[1][1])).map(([lv, x]) => `${lvlName(lv, L.tour)} ${x[0]}V-${x[1]}D`).join(' · ');
      return `<p><b>${esc(t.name)}</b> : <span class="g">${tot[0]}V</span>-<span class="r">${tot[1]}D</span> <span class="mute">(${U.pct(rate(tot), 0)})</span><br><small class="mute">${det}</small></p>`;
    };
    return `<section class="card pad rndbox"><h4>🏆 ${esc(r)} · bilan à ce tour</h4>${line(H)}${line(A)}</section>`;
  }

  // Résumé en une phrase, comme on l'expliquerait à quelqu'un.
  function clair(m, H, A, an, c) {
    const p = Math.max(an.pred['1'], an.pred['2']);
    const fav = an.pred['1'] >= an.pred['2'] ? H : A, und = fav === H ? A : H;
    const surfL = SURF[c.L.surf].toLowerCase();
    const ef = fav.es && fav.es[c.L.surf], eu = und.es && und.es[c.L.surf];
    let t = p < 0.6 ? `Léger avantage à <b>${esc(fav.name)}</b> (${U.pct(p, 0)}), mais ça s'annonce serré`
      : p < 0.72 ? `<b>${esc(fav.name)}</b> est favori (${U.pct(p, 0)}) sans être intouchable`
      : `<b>${esc(fav.name)}</b> est nettement favori (${U.pct(p, 0)})`;
    if (fav.elo && und.elo) t += fav.elo >= und.elo ? ` : meilleur niveau global (Elo ${fav.elo} contre ${und.elo})` : ` malgré un Elo général plus bas (${fav.elo} contre ${und.elo})`;
    if (ef && eu) t += `, ${ef >= eu ? 'et devant' : 'mais derrière'} sur ${surfL} (${ef} contre ${eu})`;
    t += '.';
    const vf = rate(fav === H ? c.vsH : c.vsA), vu = rate(fav === H ? c.vsA : c.vsH);
    if (vf != null && vu != null && Math.abs(vf - vu) >= 0.15) t += vu > vf ? ` Attention : ${esc(und.name)} s'en sort mieux contre ce style d'adversaire (${U.pct(vu, 0)} contre ${U.pct(vf, 0)}).` : ` Il gagne aussi plus souvent contre ce style d'adversaire (${U.pct(vf, 0)} contre ${U.pct(vu, 0)}).`;
    t += p < 0.6 ? " Rien n'est joué : sur un seul match, l'écart peut vite se resserrer." : p < 0.72 ? ' Une surprise reste fréquente à ce niveau d’écart (environ une fois sur trois).' : ' Même à ce niveau, le favori perd environ un match sur cinq.';
    return `<div class="clair"><span>💡</span><div><b class="lbl">En clair</b><p>${t}</p></div></div>`;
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
    let html = rndBox(m, H, A) + `<section class="card pad duels">${clair(m, H, A, an, c0)}<div class="vs-head"><span>${h().badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${h().badge(A)}</span></div>
      ${bar('Probabilité de victoire', `<span class="big-p">${U.pct(an.pred['1'], 0)}</span>`, `<span class="big-p">${U.pct(an.pred['2'], 0)}</span>`, an.pred['1'], an.pred['2'], 'Modèle Elo général + surface, rythme et reprise')}
      ${sect('Style de jeu', [styleRow(c0),
        bar(`% de victoires contre le style adverse`, pctRec(vsH), pctRec(vsA), rate(vsH), rate(vsA), `${esc(H.name)} contre les « ${profName(pA.main)} », ${esc(A.name)} contre les « ${profName(pH.main)} » (2 dernières saisons)`),
        bar(`% contre le style adverse (sur ${surfL})`, pctRec(vsHs), pctRec(vsAs), rate(vsHs), rate(vsAs)),
      ].join(''))}
      ${sect('Niveau et forme', [
        bar('Elo général', `${H.elo || '—'}${H.rank ? `<small> ${H.rank}e</small>` : ''}`, `${A.elo || '—'}${A.rank ? `<small> ${A.rank}e</small>` : ''}`, H.elo && H.elo - 1200, A.elo && A.elo - 1200, '1500 = niveau moyen du circuit'),
        bar(`Elo ${surfL}`, ehs || '—', eas || '—', ehs && ehs - 1200, eas && eas - 1200, 'Note calculée sur les seuls matchs de cette surface'),
        bar('Forme récente (10 derniers)', fr(fH) == null ? '—' : U.pct(fr(fH), 0), fr(fA) == null ? '—' : U.pct(fr(fA), 0), fr(fH), fr(fA)),
      ].join(''))}
      ${sect('Conditions et contexte du match', [
        bar(`% de victoires sur ${surfL} (saison)`, pctRec(sH && [sH[0], sH[1]]), pctRec(sA && [sA[0], sA[1]]), rate(sH), rate(sA)),
        bar(`Bilan ${COND[c].toLowerCase()}`, pctRec(cH), pctRec(cA), rate(cH), rate(cA), 'Sur ce type de court, depuis 2024'),
        tH || tA ? bar('% de victoires dans ce tournoi', pctRec(tH), pctRec(tA), rate(tH), rate(tA), 'Toutes éditions depuis 2024 (voir l’onglet Tournoi)') : '',
        lv ? bar(`Bilan en ${lvlName(lv, L.tour)}`, pctRec(lH), pctRec(lA), rate(lH), rate(lA)) : '',
        hh.length ? bar('Face-à-face', hw, hl, hw, hl, `Dont ${hs.length} sur ${surfL} : ${hsw}-${hs.length - hsw}`) : '',
      ].join(''))}
      ${sect('Moments clés', [
        bar('Tie-breaks gagnés', pctOr(pH.tb), pctOr(pA.tb), pH.tb, pA.tb),
        bar('Sets décisifs gagnés', pctOr(pH.dec), pctOr(pA.dec), pH.dec, pA.dec, '3e set (ou 5e) quand les deux joueurs sont à égalité'),
      ].join(''))}
      ${sect('Rythme et fatigue', [
        ctx ? bar('Matchs sur 14 jours', ctx[0], ctx[1], ctx[0], ctx[1], 'Un joueur qui enchaîne les matchs est en confiance : le modèle en tient compte') : '',
        ctx ? bar('Jours sans jouer', ctx[2] >= 99 ? '—' : ctx[2], ctx[3] >= 99 ? '—' : ctx[3], ctx[2] < 99 && ctx[3] < 99 ? -ctx[2] + 100 : null, ctx[2] < 99 && ctx[3] < 99 ? -ctx[3] + 100 : null, 'Plus de 30 jours sans match : le modèle baisse un peu ses chances') : '',
        fat ? bar('Jeux joués sur 7 jours', fat[0].g, fat[1].g, null, null, 'Pour info : la fatigue ne change pas les pronostics sur les saisons testées') : '',
      ].join(''))}
    </section>`;

    // Pourquoi
    const why = [];
    const fav = an.pred['1'] >= an.pred['2'] ? H : A, und = fav === H ? A : H;
    if (H.elo && A.elo) why.push(`${esc(fav.name)} a ${Math.abs(H.elo - A.elo)} points d'Elo ${fav.elo >= und.elo ? 'd’avance' : 'de retard'} au général.`);
    if (ehs && eas && Math.abs((ehs - eas) - (H.elo - A.elo)) >= 40) {
      const better = (ehs - eas) > (H.elo - A.elo) ? H : A;
      why.push(`Sur ${surfL}, l'écart penche plus vers ${esc(better.name)} (${ehs} contre ${eas}).`);
    }
    if (rate(vsH) != null && rate(vsA) != null && Math.abs(rate(vsH) - rate(vsA)) >= 0.15) {
      const x = rate(vsH) > rate(vsA) ? [H, vsH, pA] : [A, vsA, pH];
      why.push(`${esc(x[0].name)} gagne ${U.pct(rate(x[1]), 0)} de ses matchs contre les « ${profName(x[2].main)} » (${rec(x[1])}).`);
    }
    if (hh.length >= 2) why.push(`Face-à-face : ${hw}-${hl} pour ${esc(H.name)}${hs.length ? `, ${hsw}-${hs.length - hsw} sur ${surfL}` : ''}.`);
    if (pr.elo != null && Math.abs(pr.p - pr.elo) >= 0.015) why.push(`Rythme et reprise : le modèle passe ${esc(H.name)} de ${U.pct(pr.elo, 0)} (Elo seul) à ${U.pct(pr.p, 0)}.`);
    if (why.length) html += `<section class="card pad"><h3>Pourquoi ce pronostic</h3><ul class="why">${why.map(x => `<li>${x}</li>`).join('')}</ul></section>`;
    html += `<p class="note">Modèle Elo (général et surface) testé sur les ${U.fmt(8475, 0)} matchs ATP/WTA de 2026 : 63,9 % de bons pronostics. Les lignes en vert montrent qui a l'avantage ; seuls l'Elo, le rythme et la reprise entrent dans la probabilité, le reste aide à juger. Pas de cotes, de météo ni d'indice de vitesse : aucune source gratuite fiable.</p>`;
    return html;
  }

  // ---------- Onglet « Style de jeu » ----------
  function styleTab(m, H, A) {
    const { L, pH, pA, vsH, vsA, vsHs, vsAs } = ctxOf(m, H, A);
    const surfL = SURF[L.surf].toLowerCase();
    const card = (t, p, opp, vs, vss) => {
      const last = lastN(t, 25, m.kickoff).filter(x => P().profOf(x.opp.id) === opp.main);
      const tile = (k, x) => `<div><span class="lbl">${k}</span><b class="${rate(x) == null ? '' : rate(x) >= 0.55 ? 'g' : rate(x) < 0.45 ? 'r' : 'o'}">${pctOr(rate(x))}</b><small>${x ? `${x[0] + x[1]} matchs` : 'aucun match'}</small></div>`;
      return `<section class="card pad"><h3>${h().badge(t)} ${esc(t.name)}</h3>
        <p class="mute">Style : <b>${profName(p.main)}</b>${(p.tags || []).length ? ` · ${(p.tags || []).map(x => TAGS[x]).join(' · ')}` : ''}<br>contre les « ${profName(opp.main)} »</p>
        <div class="kt">${tile('Global', vs)}${tile(`Sur ${surfL}`, vss)}</div>
        <details class="mt"><summary>Derniers matchs contre les « ${profName(opp.main)} » (${last.length})</summary>
          ${last.length ? `<ul class="flist">${last.map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span><span>${esc(x.opp.name)} <small class="mute">${SURF[x.surf] || ''}</small></span><b>${esc(x.score)}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul>` : h().empty('Aucun parmi ses 25 derniers matchs.')}
        </details></section>`;
    };
    return `<div class="two">${card(H, pH, pA, vsH, vsHs)}${card(A, pA, pH, vsA, vsAs)}</div>
      <p class="note">Profils calculés par le site à partir des résultats (surface, tie-breaks, sets décisifs), voir Classements. Bilans sur les deux dernières saisons.</p>`;
  }

  // ---------- Onglet « Tournoi » ----------
  function tournoiTab(m, H, A) {
    const L = P().league(m.league);
    const card = (t, l) => {
      const r = tourRec(l);
      const years = {};
      for (const x of l || []) (years[new Date(x[0]).getFullYear()] || (years[new Date(x[0]).getFullYear()] = [])).push(x);
      const ys = Object.keys(years).sort((a, b) => b - a);
      return `<section class="card pad"><h3>${h().badge(t)} ${esc(t.name)}</h3><p class="mute">Historique dans ce tournoi</p>
        ${r ? `<div class="tbar"><span>Bilan global dans ce tournoi</span><b>${U.pct(rate(r), 0)}</b><i><u style="width:${rate(r) * 100}%"></u></i><small>${r[0]}V - ${r[1]}D · ${r[0] + r[1]} matchs · éditions depuis 2024</small></div>` : h().empty('Jamais joué ce tournoi depuis 2024.')}
        ${ys.map(y => {
          const xs = years[y], w = xs.filter(x => x[3]).length;
          return `<div class="ed"><p><b>${y}</b> <span class="mute">${xs.length} match${xs.length > 1 ? 's' : ''} · ${w}V-${xs.length - w}D · ${esc(xs[0][1])}</span></p>
            <ul class="flist">${xs.map(x => `<li><span class="pill ${x[3] ? 'V' : 'D'}">${x[3] ? 'V' : 'D'}</span><span class="mute">${esc(x[1])}</span><span>${esc(P().team(x[2]).name)}</span><b>${esc(x[4])}</b></li>`).join('')}</ul></div>`;
        }).join('')}</section>`;
    };
    return `<p class="mute">${esc(L.name)} · ${esc(L.country || '')} · ${SURF[L.surf]}${L.indoor ? ' intérieur' : ''}${m.lvl ? ` · ${lvlName(m.lvl, L.tour)}` : ''}</p>
      <div class="two">${card(H, m.th && m.th[0])}${card(A, m.th && m.th[1])}</div>`;
  }

  // ---------- Onglet « H2H » ----------
  function h2hTab(m, H, A) {
    const hh = P().h2h(m.home, m.away, m.kickoff);
    if (!hh.length) return h().empty('Jamais affrontés sur le circuit depuis 2024.');
    const w = l => l.filter(x => x.home === m.home).length;
    const tile = (k, l) => `<div><span class="lbl">${k}</span><b>${w(l)}-${l.length - w(l)}</b><small>${l.length} match${l.length > 1 ? 's' : ''}</small></div>`;
    const bySurf = ['hard', 'clay', 'grass'].map(sf => [sf, hh.filter(x => x.surf === sf)]).filter(x => x[1].length);
    const sets = hh.reduce((a, x) => (x.home === m.home ? [a[0] + x.fh, a[1] + x.fa] : [a[0] + x.fa, a[1] + x.fh]), [0, 0]);
    return `<section class="card pad"><div class="vs-head"><span>${h().badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${h().badge(A)}</span></div>
      <div class="kt">${tile('Tous les matchs', hh)}${bySurf.map(([sf, l]) => tile(SURF[sf], l)).join('')}
        <div><span class="lbl">Sets gagnés</span><b>${sets[0]}-${sets[1]}</b><small>dans leurs duels</small></div></div></section>
      <section class="card pad"><h3>Tous les duels</h3><ul class="flist">${hh.map(x => `<li><span class="mute">${U.shortDate(x.kickoff)}</span>
        <span><b>${esc(P().team(x.home).name)}</b> bat ${esc(P().team(x.away).name)} <small class="mute">${esc(P().league(x.league).name)}${x.round ? ` · ${esc(x.round)}` : ''} · ${SURF[x.surf] || ''}</small></span><b>${esc(x.score)}</b></li>`).join('')}</ul></section>
      <p class="note">Les scores sont écrits du point de vue du vainqueur. Face-à-face sur le circuit principal depuis 2024.</p>`;
  }

  // ---------- Onglet « Bilan » ----------
  function bilanTab(m, H, A) {
    const L = P().league(m.league);
    const rows = [];
    const sH = H.season, sA = A.season;
    const pr = (x) => (rate(x) == null ? '<span class="mute">—</span>' : `<b>${U.pct(rate(x), 0)}</b> <small class="mute">${x[0]}-${x[1]}</small>`);
    const row = (k, a, b) => rows.push(`<tr><td>${k}</td><td class="r ${rate(a) != null && rate(b) != null && rate(a) > rate(b) ? 'good' : ''}">${pr(a)}</td><td class="r ${rate(a) != null && rate(b) != null && rate(b) > rate(a) ? 'good' : ''}">${pr(b)}</td></tr>`);
    const head = t => `<tr class="sub"><td colspan="3">${t}</td></tr>`;
    rows.push(head(`Saison ${(sH || sA || {}).y || ''}`));
    row('Toutes surfaces', sH && [sH.w, sH.l], sA && [sA.w, sA.l]);
    for (const sf of ['hard', 'clay', 'grass']) row(SURF[sf], sH && sH[sf], sA && sA[sf]);
    rows.push(head('Type de court (depuis 2024)'));
    for (const c of Object.keys(COND)) row(COND[c], H.byCond && H.byCond[c], A.byCond && A.byCond[c]);
    rows.push(head('Niveau de tournoi'));
    for (const lv of ['slam', '1000', '250', 'finals', 'jo']) if ((H.byLvl && H.byLvl[lv]) || (A.byLvl && A.byLvl[lv])) row(lvlName(lv, L.tour), H.byLvl && H.byLvl[lv], A.byLvl && A.byLvl[lv]);
    const tot = b => (b ? Object.values(b).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]) : null);
    const RND = ['64e de finale', '32e de finale', '16e de finale', '1er tour', '2e tour', '3e tour', '8e de finale', 'Quart de finale', 'Demi-finale', 'Finale'];
    const rnds = RND.filter(r => (H.byRnd && H.byRnd[r]) || (A.byRnd && A.byRnd[r]));
    if (rnds.length) { rows.push(head('Par tour')); for (const r of rnds) row(r, tot(H.byRnd && H.byRnd[r]), tot(A.byRnd && A.byRnd[r])); }
    rows.push(head('Moments clés'));
    rows.push(`<tr><td>Tie-breaks gagnés</td><td class="r">${pctOr((H.prof || {}).tb)}</td><td class="r">${pctOr((A.prof || {}).tb)}</td></tr>`);
    rows.push(`<tr><td>Sets décisifs gagnés</td><td class="r">${pctOr((H.prof || {}).dec)}</td><td class="r">${pctOr((A.prof || {}).dec)}</td></tr>`);
    return `<section class="card"><div class="scroll"><table class="tbl bil"><thead><tr><th></th><th class="r">${esc(H.nick || H.name)}</th><th class="r">${esc(A.nick || A.name)}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></section>
      <p class="note">% de victoires et bilan victoires-défaites. En vert : le meilleur des deux.</p>`;
  }

  // ---------- Onglet « Score en sets » ----------
  function setsTab(m, H, A) {
    const an = T.analyse(m);
    if (!an.pred) return h().empty('Pas de pronostic pour ce match.');
    const need = m.bo === 5 ? 3 : 2;
    const maxP = Math.max(...an.sets.map(x => x.p));
    return `<section class="card pad"><div class="sim-head"><h3>Score en sets</h3><span class="kicker">calcul exact à partir du modèle</span></div>
      <div class="hbars">${an.sets.map(x => `<div class="hrow"><span>${x.h}-${x.a} <small class="mute">${esc((x.h > x.a ? H : A).nick || '')}</small></span><i><u style="width:${(x.p / maxP) * 100}%"></u></i><b>${U.pct(x.p, 0)}</b></div>`).join('')}</div>
      <div class="kt">
        <div><span class="lbl">Match en ${2 * need - 1} sets</span><b>${U.pct(an.full, 0)}</b><small>set décisif</small></div>
        <div><span class="lbl">${esc(H.nick || H.name)} gagne un set</span><b>${U.pct(an.oneSet.h, 0)}</b><small>au moins un</small></div>
        <div><span class="lbl">${esc(A.nick || A.name)} gagne un set</span><b>${U.pct(an.oneSet.a, 0)}</b><small>au moins un</small></div>
        <div><span class="lbl">Set gagné par ${esc(H.nick || H.name)}</span><b>${U.pct(an.s, 0)}</b><small>chaque set</small></div>
      </div></section>`;
  }

  // ---------- Forme ----------
  function list(t, before) {
    const f = lastN(t, 12, before);
    if (!f.length) return h().empty('Pas de match récent.');
    return `<div class="pills">${f.slice(0, 10).reverse().map(x => `<span class="pill ${x.res}" title="${esc(x.opp.name)} ${esc(x.score)}">${x.res}</span>`).join('')}</div>
      <ul class="flist">${f.map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span>
        <span>${esc(x.opp.name)} <small class="mute">${esc(P().league(x.league).name)}${x.round ? ` · ${esc(x.round)}` : ''} · ${SURF[x.surf] || ''}</small></span><b>${esc(x.score)}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul>`;
  }
  function formTab(m, H, A) {
    const hh = P().h2h(m.home, m.away, m.kickoff);
    return `<div class="two">
      <section class="card pad"><h3>${h().badge(H)} ${esc(H.name)}</h3>${list(H, m.kickoff)}</section>
      <section class="card pad"><h3>${h().badge(A)} ${esc(A.name)}</h3>${list(A, m.kickoff)}</section></div>
      <section class="card pad"><h3>Face-à-face</h3>${hh.length ? `<ul class="flist">${hh.map(x => `<li><span class="mute">${U.shortDate(x.kickoff)}</span>
        <span><b>${esc(P().team(x.home).name)}</b> bat ${esc(P().team(x.away).name)} <small class="mute">${esc(P().league(x.league).name)} · ${SURF[x.surf] || ''}</small></span><b>${esc(x.score)}</b></li>`).join('')}</ul>`
        : h().empty('Jamais affrontés sur le circuit depuis 2024.')}</section>
      <p class="note">V = victoire, D = défaite. Score vu du joueur de la colonne.</p>`;
  }

  // ---------- Classements : Elo ATP / WTA, profils ----------
  function classements(el, r) {
    const tour = r.q.l === 'wta' ? 'wta' : 'atp';
    const surf = ['clay', 'grass', 'hard'].includes(r.q.s) ? r.q.s : '';
    let rows = P().rankings(tour);
    if (surf) rows = rows.slice().sort((a, b) => (b.es ? b.es[surf] : 0) - (a.es ? a.es[surf] : 0));
    const lk = q => h().link('/classements', { l: tour, s: surf, ...q });
    let html = `<h1>Classements</h1>${h().chips([{ id: 'atp', label: 'ATP' }, { id: 'wta', label: 'WTA' }], tour, id => h().link('/classements', { l: id, s: surf }))}
      ${h().chips([{ id: '', label: 'Elo général' }, { id: 'hard', label: 'Dur' }, { id: 'clay', label: 'Terre' }, { id: 'grass', label: 'Gazon' }], surf, id => lk({ s: id }))}
      <section class="card"><div class="scroll"><table class="tbl stand"><thead><tr><th class="r">#</th><th>Joueur</th><th class="r">Elo</th><th class="r">Dur</th><th class="r">Terre</th><th class="r">Gazon</th><th>Profil</th><th class="r">Saison</th></tr></thead>
      <tbody>${rows.slice(0, 100).map((t, i) => {
        const inactive = t.lastPlay && Date.now() - t.lastPlay > 60 * DAY;
        return `<tr><td class="r mute">${i + 1}</td><td><span class="tcell">${h().badge(t)} ${h().teamLink(t)} ${flag(t)}${inactive ? ' <span class="tag" title="Dernier match il y a plus de 60 jours">absent</span>' : ''}</span></td>
        <td class="r"><b>${t.elo}</b></td>${['hard', 'clay', 'grass'].map(s => `<td class="r${s === surf ? '' : ' mute'}">${t.es ? t.es[s] : '—'}</td>`).join('')}
        <td>${profName(t.prof && t.prof.main)}</td><td class="r">${t.season ? `${t.season.w}-${t.season.l}` : '—'}</td></tr>`;
      }).join('')}</tbody></table></div></section>
      <p class="note">Classement Elo du site (pas le classement officiel) : chaque victoire rapporte plus de points contre un adversaire fort. 1500 = niveau moyen du circuit. Joueurs ayant joué depuis moins d'un an.</p>`;
    html += profilesCard();
    el.innerHTML = html;
  }

  function profilesCard() {
    const M = P().matrix();
    const ks = Object.keys(PROF).filter(k => M[k]);
    if (!ks.length) return '';
    const cell = (a, b) => {
      const x = M[a] && M[a][b];
      if (!x || x[0] + x[1] < 15) return '<td class="r mute">—</td>';
      const v = x[0] / (x[0] + x[1]);
      return `<td class="r ${v >= 0.55 ? 'good' : v <= 0.45 ? 'bad' : ''}" title="${x[0]}V ${x[1]}D">${U.pct(v, 0)}</td>`;
    };
    return `<h2 class="h2">Profils de jeu</h2><section class="card pad"><ul class="why">${ks.map(k => `<li><b>${PROF[k][0]}</b> : ${PROF[k][1]}</li>`).join('')}</ul>
      <div class="scroll"><table class="tbl"><thead><tr><th>Profil (ligne) contre profil (colonne)</th>${ks.map(k => `<th class="r">${PROF[k][0]}</th>`).join('')}</tr></thead>
      <tbody>${ks.map(a => `<tr><td><b>${PROF[a][0]}</b></td>${ks.map(b => (a === b ? '<td class="r mute">·</td>' : cell(a, b))).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="note">Pourcentage de victoires du profil de la ligne contre celui de la colonne, ATP et WTA, deux dernières saisons. Profils calculés par le site à partir des résultats (surface, tie-breaks, sets décisifs) : il n'existe pas de statistiques de service gratuites.</p></section>`;
  }

  // ---------- Fiche joueur ----------
  function equipe(el, r) {
    const t = P().team(r.parts[1]);
    if (!t || !t.elo) { el.innerHTML = h().empty('Joueur introuvable.'); return; }
    const now = Date.now();
    const f = lastN(t, 25, now);
    const w = f.filter(x => x.res === 'V').length;
    const p = t.prof || {};
    const tile = (k, v, s) => `<div class="tile"><small>${k}</small><b>${v}</b><em>${s}</em></div>`;
    let html = `<div class="team-h">${h().badge(t, true)}<div><h1>${esc(t.name)} ${h().favBtn(t)}</h1>
      <p class="sub">${flag(t)} ${esc(t.country || '')} · ${t.tour === 'wta' ? 'WTA' : 'ATP'}${t.rank ? ` · <b>${t.rank}e</b> au classement Elo du site` : ''} · ${t.n} matchs depuis 2024</p></div></div>
      <div class="tiles">${tile('Elo général', t.elo, '1500 = moyenne du circuit')}
        ${t.es ? tile('Elo par surface', `${t.es.hard} · ${t.es.clay} · ${t.es.grass}`, 'dur · terre · gazon') : ''}
        ${t.season ? tile(`Saison ${t.season.y}`, `${t.season.w}V ${t.season.l}D`, `dur ${t.season.hard[0]}-${t.season.hard[1]} · terre ${t.season.clay[0]}-${t.season.clay[1]} · gazon ${t.season.grass[0]}-${t.season.grass[1]}`) : ''}</div>
      <section class="card pad"><div class="sim-head"><h3>Profil : ${profName(p.main)}</h3><span class="kicker">${(p.tags || []).map(x => TAGS[x]).filter(Boolean).join(' · ')}</span></div>
        <p class="mute">${(PROF[p.main] || ['', ''])[1]}</p>
        <div class="kt"><div><span class="lbl">Tie-breaks gagnés</span><b>${pctOr(p.tb)}</b><small>${p.tbRate != null ? `${U.pct(p.tbRate, 0)} des sets au tie-break` : ''}</small></div>
          <div><span class="lbl">Sets décisifs gagnés</span><b>${pctOr(p.dec)}</b><small>3e ou 5e set</small></div>
          ${Object.keys(COND).map(c => { const x = t.byCond && t.byCond[c]; return `<div><span class="lbl">${COND[c]}</span><b>${pctOr(rate(x))}</b><small>${rec(x)}</small></div>`; }).join('')}</div>
        <h3 class="mt">Contre chaque profil</h3><div class="kt">${Object.keys(PROF).map(k => { const x = t.byProf && t.byProf[k]; return x ? `<div><span class="lbl">${PROF[k][0]}</span><b>${pctOr(rate(x))}</b><small>${rec(x)}</small></div>` : ''; }).join('')}</div>
      </section>`;
    const next = P().matches().filter(m => (m.home === t.id || m.away === t.id) && P().status(m, now).s !== 'ft' && m.status !== 'off').slice(0, 4);
    if (next.length) html += `<h2 class="h2">Prochains matchs</h2><section class="lgroup">${next.map(m => h().matchCard(m, now)).join('')}</section>`;
    html += `<section class="card pad"><h3>Derniers matchs · ${w}V ${f.length - w}D</h3>${list(t, now)}</section>`;
    el.innerHTML = html;
  }

  T.views = { headEvents, analyseTab, formTab, classements, equipe, extraTabs: { style: styleTab, tournoi: tournoiTab, sets: setsTab, h2h: h2hTab, bilan: bilanTab } };
})();
