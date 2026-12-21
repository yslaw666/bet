// Pages propres au basket : comparaison des deux équipes, écart et total de points, classements (NBA par conférence).
(() => {
  const U = App.util, esc = U.esc;
  const B = App.sports.basket;
  const P = () => B.provider;
  const h = () => App.views.h;
  const DAY = 864e5;
  const ord = n => (n === 1 ? '1er' : `${n}e`);
  const sign = x => (x > 0 ? '+' : x < 0 ? '−' : '') + U.fmt(Math.abs(x), 1);

  // Sous le score : points par quart-temps.
  function headEvents(m, H, A) {
    if (!m.qs || !m.qs[0] || !m.qs[0].length) return m.note && m.league === 'nba' ? `<p class="mute small center">${esc(m.note)}</p>` : '';
    const n = m.qs[0].length;
    const lbl = i => (i < 4 ? `Q${i + 1}` : n - 4 > 1 ? `P${i - 3}` : 'Prol.');
    const cell = (x, y) => `<td class="${x > y ? 'w' : ''}">${x}</td>`;
    return `<table class="sets"><thead><tr><th></th>${m.qs[0].map((_, i) => `<th>${lbl(i)}</th>`).join('')}</tr></thead><tbody>
      <tr><th>${esc(H.short || H.name)}</th>${m.qs[0].map((x, i) => cell(x, m.qs[1][i])).join('')}</tr>
      <tr><th>${esc(A.short || A.name)}</th>${m.qs[1].map((x, i) => cell(x, m.qs[0][i])).join('')}</tr></tbody></table>
      ${m.ot ? `<p class="mute small center">Après ${m.ot > 1 ? m.ot + ' prolongations' : 'prolongation'}</p>` : ''}`;
  }

  // Ligne face à face (même présentation que le tennis) : le meilleur côté en vert.
  function bar(label, a, b, va, vb, hint) {
    const known = va != null && vb != null && Number.isFinite(va) && Number.isFinite(vb);
    const better = !known || va === vb ? '' : va > vb ? 'l' : 'r';
    const lo = known ? Math.min(va, vb, 0) : 0;
    const wa = known ? Math.max(0.06, Math.min(0.94, (va - lo) / ((va - lo) + (vb - lo) || 1))) : 0.5;
    return `<div class="duel"><p>${label}${hint ? ` <i class="info" title="${esc(hint)}">i</i>` : ''}</p>
      <div><b class="${better === 'l' ? 'up' : ''}">${a}</b><span class="dbar"><u class="${better === 'l' ? 'up' : ''}" style="flex:${wa}"></u><u class="${better === 'r' ? 'up' : ''}" style="flex:${1 - wa}"></u></span><b class="${better === 'r' ? 'up' : ''}">${b}</b></div></div>`;
  }
  const sect = (t, body) => (body.trim() ? `<h4 class="duel-h">${t}</h4>${body}` : '');

  // Chiffres de saison d'une équipe avant le match.
  function stats(id, before) {
    const all = P().form(id, 200, before);
    const n = all.length;
    const w = all.filter(x => x.res === 'V').length;
    const hm = all.filter(x => x.home), aw = all.filter(x => !x.home);
    const f10 = all.slice(0, 10);
    const avg = (l, k) => (l.length ? l.reduce((s, x) => s + x[k], 0) / l.length : null);
    const games7 = all.filter(x => before - x.match.kickoff <= 7 * DAY).length;
    return {
      n, w, l: n - w, pct: n ? w / n : null,
      hw: hm.filter(x => x.res === 'V').length, hn: hm.length, aw: aw.filter(x => x.res === 'V').length, an: aw.length,
      f10: f10.length ? f10.filter(x => x.res === 'V').length / f10.length : null, f10n: f10.length,
      pf: avg(all, 'gf'), pa: avg(all, 'ga'), games7,
      streak: (() => { if (!n) return ''; const r = all[0].res; let k = 0; while (k < n && all[k].res === r) k++; return `${k} ${r === 'V' ? 'victoire' : 'défaite'}${k > 1 ? 's' : ''}`; })(),
    };
  }
  const recTxt = (w, n) => (n ? `${U.pct(w / n, 0)}<small> ${w}-${n - w}</small>` : '—');
  const restTxt = d => (d == null ? '—' : d < 1.5 ? 'dos à dos' : `${Math.floor(d)} j`);
  const outList = id => P().injuries(id).filter(x => /Absent|Suspendu|Peu probable/.test(x.s));

  // Écart final en colonnes (tranches de 5 points) : victoires de l'équipe à l'extérieur à gauche, domicile à droite.
  function marginCols(an, H, A, hgt = 130) {
    const C = App.charts;
    const bins = [[-99, -21], [-20, -16], [-15, -11], [-10, -6], [-5, -1], [1, 5], [6, 10], [11, 15], [16, 20], [21, 99]];
    const items = bins.map(([lo, hi]) => {
      const p = an.over(lo - 0.5) - an.over(hi + 0.5);
      const a = Math.min(Math.abs(lo), Math.abs(hi)), b = Math.max(Math.abs(lo), Math.abs(hi));
      const lab = b > 90 ? `${a}+` : `${a}–${b}`;
      return { label: lab, v: p, txt: U.pct(p, 0), cls: lo > 0 ? 'h' : 'a', tip: `${lo > 0 ? H.short || H.name : A.short || A.name} gagne de ${b > 90 ? `${a} pts ou plus` : `${a} à ${b} pts`}` };
    });
    return `${C.cols(items, { h: hgt, label: 'Écart final' })}
      <div class="split-k"><span><i class="s-a"></i>${esc(A.short || A.name)} gagne</span><span>${esc(H.short || H.name)} gagne<i class="s-h"></i></span></div>`;
  }
  // Total de points en colonnes : tranches de 8 points autour du total prévu (les deux bouts ouverts restent petits).
  function totalCols(an, hgt = 120) {
    const c = Math.round(an.total);
    const edges = [-28, -20, -12, -4, 4, 12, 20, 28].map(d => c + d);
    const bins = [[-Infinity, edges[0]], ...edges.slice(0, -1).map((e, i) => [e, edges[i + 1]]), [edges[edges.length - 1], Infinity]];
    return App.charts.cols(bins.map(([lo, hi]) => {
      const p = (lo === -Infinity ? 1 : an.tOver(lo)) - (hi === Infinity ? 0 : an.tOver(hi));
      const lab = lo === -Infinity ? `<${hi}` : hi === Infinity ? `${lo}+` : `${lo}–${hi - 1}`;
      return { label: lab, v: p, txt: U.pct(p, 0), tip: `${lab} points dans le match` };
    }), { h: hgt, label: 'Total de points' });
  }

  // ---------- Onglet « Analyse » ----------
  function analyseTab(m, H, A, now) {
    const an = B.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const C = App.charts, badge = h().badge;
    const before = m.kickoff;
    const sH = stats(m.home, before), sA = stats(m.away, before);
    const rH = P().restDays(m.home, before), rA = P().restDays(m.away, before);
    const oH = outList(m.home), oA = outList(m.away);
    const hh = P().h2h(m.home, m.away, before);
    const hw = hh.filter(x => (x.home === m.home ? x.fh > x.fa : x.fa > x.fh)).length;
    const net = t => (t.o != null && t.d != null ? t.o + t.d : null);
    const nba = m.league === 'nba';
    const favH = an.pred['1'] >= an.pred['2'];
    const favT = favH ? H : A, pf = Math.max(an.pred['1'], an.pred['2']);
    const by10 = favH ? an.over(10.5) : 1 - an.over(-10.5);

    let html = `<div class="bento sim">
      <section class="card pad c5 b-verdict">
        <span class="kicker">Favori</span>
        <div class="hero-t">${badge(favT)}${esc(favT.name)}</div>
        <div class="hero-n">${h().favPct(favH ? '1' : '2', an.pred['1'], 0, an.pred['2'])}</div>
        ${C.meter(pf, { big: true, cls: favH ? 'h' : 'a' })}
        <span class="hero-s">gagne de 10 pts ou plus : <b>${U.pct(by10, 0)}</b></span>
      </section>
      <section class="card pad c3 b-score">
        <span class="kicker">Écart prévu</span>
        <div class="hero-t">${badge(favT)}${esc(favT.short || favT.name)}</div>
        <div class="hero-n">+${U.fmt(Math.abs(an.margin), 1)}<small class="u"> pts</small></div>
      </section>
      <section class="card pad c4 b-xg">
        <span class="kicker">Score prévu</span>
        <div class="xg"><b class="h">${Math.round(an.mu.h)}</b><i>–</i><b class="a">${Math.round(an.mu.a)}</b></div>
        ${C.split([{ v: an.mu.h, cls: 's-h', label: `${H.short || H.name} : points prévus`, txt: String(Math.round(an.mu.h)) }, { v: an.mu.a, cls: 's-a', label: `${A.short || A.name} : points prévus`, txt: String(Math.round(an.mu.a)) }], { thin: true })}
        <div class="split-k"><span>total</span><span><b class="ink">${Math.round(an.total)}</b> pts</span></div>
      </section>
      <section class="card pad c7"><h3>Écart final</h3>${marginCols(an, H, A, 140)}</section>
      <section class="card pad c5"><h3>Total de points</h3>${totalCols(an, 140)}</section>
    </div>
    <section class="card pad duels"><div class="vs-head"><span>${badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${badge(A)}</span></div>
      ${sect('Niveau', [
        bar('Note globale', H.o != null ? sign(net(H)) : '—', A.o != null ? sign(net(A)) : '—', net(H), net(A), 'Points de plus que l’adversaire moyen sur terrain neutre, force des adversaires prise en compte'),
        bar('Attaque', H.o != null ? sign(H.o) : '—', A.o != null ? sign(A.o) : '—', H.o, A.o, 'Points marqués au-dessus de la moyenne du championnat'),
        bar('Défense', H.d != null ? sign(H.d) : '—', A.d != null ? sign(A.d) : '—', H.d, A.d, 'Points encaissés en moins que la moyenne (plus haut = meilleure défense)'),
      ].join(''))}
      ${sect('Saison et forme', [
        bar('Bilan', recTxt(sH.w, sH.n), recTxt(sA.w, sA.n), sH.pct, sA.pct),
        bar('Domicile / extérieur', recTxt(sH.hw, sH.hn), recTxt(sA.aw, sA.an), sH.hn ? sH.hw / sH.hn : null, sA.an ? sA.aw / sA.an : null, `${H.nick || H.name} à domicile, ${A.nick || A.name} à l’extérieur`),
        bar('10 derniers', sH.f10 == null ? '—' : U.pct(sH.f10, 0), sA.f10 == null ? '—' : U.pct(sA.f10, 0), sH.f10, sA.f10, `Série en cours : ${sH.streak || '—'} / ${sA.streak || '—'}`),
        bar('Points marqués', sH.pf == null ? '—' : U.fmt(sH.pf, 1), sA.pf == null ? '—' : U.fmt(sA.pf, 1), sH.pf, sA.pf),
        bar('Points encaissés', sH.pa == null ? '—' : U.fmt(sH.pa, 1), sA.pa == null ? '—' : U.fmt(sA.pa, 1), sH.pa == null ? null : -sH.pa + 200, sA.pa == null ? null : -sA.pa + 200),
        hh.length ? bar('Face-à-face', hw, hh.length - hw, hw, hh.length - hw, 'Cette saison et la saison dernière') : '',
      ].join(''))}
      ${sect('Repos et fatigue', [
        bar('Repos', restTxt(rH), restTxt(rA), rH == null || rA == null ? null : Math.min(rH, 4), rH == null || rA == null ? null : Math.min(rA, 4), 'Dos à dos = match la veille. Effet mesuré sur 1 590 matchs NBA, trop faible pour améliorer les pronostics : affiché pour info'),
        bar('Matchs sur 7 jours', sH.games7, sA.games7, -sH.games7, -sA.games7),
        nba ? bar('Absents', oH.length, oA.length, -oH.length, -oA.length, 'Liste ESPN : absents, suspendus et peu probables') : '',
      ].join(''))}
    </section>`;
    if (nba && (oH.length || oA.length || P().injuries(m.home).length || P().injuries(m.away).length)) html += injCard(m, H, A);
    html += `<p class="note">Modèle testé sur 1 590 matchs NBA : 68 % de bons vainqueurs. Pas de cotes pour le basket.</p>`;
    return html;
  }

  function injCard(m, H, A) {
    const col = (T, id, s) => {
      const l = P().injuries(id);
      // Le nom et le statut ; le détail (en anglais, chez ESPN) au survol.
      return `<section class="card pad c6"><div class="scl-h">${h().badge(T)}<span>${esc(T.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>${l.length ? `<ul class="flist inj">${l.map(x =>
        `<li${x.c ? ` tabindex="0" data-tip="${esc(x.s)}|${esc(x.c)}"` : ''}><b>${esc(x.n)}</b><span class="tag ${/Absent|Suspendu/.test(x.s) ? 'bad' : ''}">${esc(x.s)}</span></li>`).join('')}</ul>` : '<p class="mute small">Aucun blessé signalé.</p>'}</section>`;
    };
    return `<div class="sec-h"><h2>Blessés et absents</h2><span>ESPN</span></div><div class="bento">${col(H, m.home, 'h')}${col(A, m.away, 'a')}</div>`;
  }

  // ---------- Onglet « Écart et total » ----------
  function scoreTab(m, H, A) {
    const an = B.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const C = App.charts;
    const sc = P().score(m);
    const ou = an.tl.map(x => `<div class="ou"><span>${U.fmt(x.t, 1)}</span>${C.split([
      { v: x.p, cls: 's-v', label: `Plus de ${U.fmt(x.t, 1)}`, txt: U.pct(x.p, 0) },
      { v: 1 - x.p, cls: 's-n', label: `Moins de ${U.fmt(x.t, 1)}`, txt: U.pct(1 - x.p, 0) }], { min: 0.12 })}</div>`).join('');
    const nick = H.nick || H.short || H.name;
    const hc = [-9.5, -5.5, -2.5, 2.5, 5.5, 9.5].map(l => {
      const p = an.over(-l);
      return { label: `${esc(nick)} ${l > 0 ? '+' : '−'}${U.fmt(Math.abs(l), 1)}`, v: p, txt: U.pct(p, 0), cls: 'h', extra: [U.fmt(1 / p)] };
    });
    return `<div class="bento">
      <section class="card pad c7"><div class="sim-head"><h3>Écart final</h3><span class="tag">prévu ${sign(an.margin)} ${esc(nick)}</span></div>${marginCols(an, H, A, 150)}</section>
      <section class="card pad c5"><div class="sim-head"><h3>Total de points</h3><span class="tag">prévu ${Math.round(an.total)}${sc ? ` · réel ${sc.h + sc.a}` : ''}</span></div>${totalCols(an, 150)}</section>
      <section class="card pad c6"><h3>Plus / moins</h3>
        <div class="ou-k split-k"><span><i class="s-v"></i>Plus de</span><span>Moins de<i class="s-n"></i></span></div>
        <div class="ous">${ou}</div></section>
      <section class="card pad c6"><h3>Handicaps</h3>
        <div class="mlist-h c3"><span>Pari</span><span></span><span>Proba</span><span title="À partir de cette cote, le pari devient rentable">Juste</span></div>
        ${C.meters(hc, { c3: true })}</section>
    </div>`;
  }

  // ---------- Classements ----------
  function table(rows, highlight, nba) {
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">J</th><th class="r">V</th><th class="r">D</th><th class="r">%</th>${nba ? '<th class="r" title="Retard sur le premier, en matchs">Ret.</th>' : ''}<th class="r hm">Dom.</th><th class="r hm">Ext.</th><th class="r hm">Pts+</th><th class="r hm">Pts−</th><th class="r">Diff</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}${nba && (i === 5 || i === 9) ? ' cut' : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${h().badge(x.team)} ${h().teamLink(x.team)} ${h().favBtn(x.team)}</span></td>
        <td class="r">${x.p}</td><td class="r"><b>${x.w}</b></td><td class="r">${x.l}</td><td class="r">${x.p ? `<span class="ptsb"><i><u style="width:${(x.pct * 100).toFixed(1)}%"></u></i><b>${U.fmt(x.pct, 3).replace(/^0/, '')}</b></span>` : '—'}</td>
        ${nba ? `<td class="r mute">${x.gb ? U.fmt(x.gb, 1).replace(',0', '') : '—'}</td>` : ''}
        <td class="r hm mute">${x.hw}-${x.hl}</td><td class="r hm mute">${x.aw}-${x.al}</td>
        <td class="r hm">${x.p ? U.fmt(x.gf / x.p, 1) : '—'}</td><td class="r hm">${x.p ? U.fmt(x.ga / x.p, 1) : '—'}</td>
        <td class="r">${x.p ? sign((x.gf - x.ga) / x.p) : '—'}</td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span></td></tr>`).join('')}
      </tbody></table></div></section>`;
  }
  function standingsTable(leagueId, highlight = []) {
    const rows = P().standings(leagueId);
    if (!rows.length) return h().empty('Pas encore de classement.');
    if (leagueId !== 'nba') return table(rows, highlight, false);
    return ['est', 'ouest'].map(c => `<h3 class="h2">${P().CONF[c]}</h3>` + table(rows.filter(x => x.team.conf === c), highlight, true)).join('');
  }
  function classements(el, r) {
    const lg = r.q.l || P().leagues()[0].id;
    const L = P().league(lg);
    el.innerHTML = `<h1>Classements</h1>` +
      h().chips(P().leagues().map(l => ({ id: l.id, label: `${h().lgIcon(l)}${esc(l.name)}` })), lg, id => h().link('/classements', { l: id })) +
      `<h2 class="h2 league-title">${h().lgIcon(L)} ${esc(L.name)}</h2>` + standingsTable(lg) +
      `<p class="note">% = part de victoires${lg === 'nba' ? ' · Ret. = retard sur le 1er (en matchs) · trait : playoffs (1-6) et play-in (7-10)' : ''}.</p>`;
  }

  B.views = { headEvents, analyseTab, standingsTable, classements, extraTabs: { score: scoreTab } };
})();
