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

  // ---------- Onglet « Analyse » ----------
  function analyseTab(m, H, A, now) {
    const an = B.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const before = m.kickoff;
    const sH = stats(m.home, before), sA = stats(m.away, before);
    const rH = P().restDays(m.home, before), rA = P().restDays(m.away, before);
    const oH = outList(m.home), oA = outList(m.away);
    const hh = P().h2h(m.home, m.away, before);
    const hw = hh.filter(x => (x.home === m.home ? x.fh > x.fa : x.fa > x.fh)).length;
    const net = t => (t.o != null && t.d != null ? t.o + t.d : null);
    const nba = m.league === 'nba';

    let html = `<section class="card pad duels"><div class="vs-head"><span>${h().badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${h().badge(A)}</span></div>
      ${bar('Probabilité de victoire', `<span class="big-p">${U.pct(an.pred['1'], 0)}</span>`, `<span class="big-p">${U.pct(an.pred['2'], 0)}</span>`, an.pred['1'], an.pred['2'], 'Notes d’attaque et de défense, avantage du terrain')}
      ${bar('Score prévu', `<span class="big-p">${Math.round(an.mu.h)}</span>`, `<span class="big-p">${Math.round(an.mu.a)}</span>`, an.mu.h, an.mu.a, `Écart prévu ${sign(an.margin)} pour ${esc(H.name)}, total ${Math.round(an.total)} points`)}
      ${sect('Niveau', [
        bar('Note globale (écart par match)', H.o != null ? sign(net(H)) : '—', A.o != null ? sign(net(A)) : '—', net(H), net(A), 'Points de plus que l’adversaire moyen sur terrain neutre, force des adversaires prise en compte'),
        bar('Attaque', H.o != null ? sign(H.o) : '—', A.o != null ? sign(A.o) : '—', H.o, A.o, 'Points marqués au-dessus de la moyenne du championnat'),
        bar('Défense', H.d != null ? sign(H.d) : '—', A.d != null ? sign(A.d) : '—', H.d, A.d, 'Points encaissés en moins que la moyenne (plus haut = meilleure défense)'),
      ].join(''))}
      ${sect('Saison et forme', [
        bar('Bilan cette saison', recTxt(sH.w, sH.n), recTxt(sA.w, sA.n), sH.pct, sA.pct),
        bar(`${esc(H.nick || H.name)} à domicile / ${esc(A.nick || A.name)} à l’extérieur`, recTxt(sH.hw, sH.hn), recTxt(sA.aw, sA.an), sH.hn ? sH.hw / sH.hn : null, sA.an ? sA.aw / sA.an : null),
        bar('Forme (10 derniers)', sH.f10 == null ? '—' : U.pct(sH.f10, 0), sA.f10 == null ? '—' : U.pct(sA.f10, 0), sH.f10, sA.f10, `Série en cours : ${sH.streak || '—'} / ${sA.streak || '—'}`),
        bar('Points marqués par match', sH.pf == null ? '—' : U.fmt(sH.pf, 1), sA.pf == null ? '—' : U.fmt(sA.pf, 1), sH.pf, sA.pf),
        bar('Points encaissés par match', sH.pa == null ? '—' : U.fmt(sH.pa, 1), sA.pa == null ? '—' : U.fmt(sA.pa, 1), sH.pa == null ? null : -sH.pa + 200, sA.pa == null ? null : -sA.pa + 200),
        hh.length ? bar('Face-à-face', hw, hh.length - hw, hw, hh.length - hw, 'Cette saison et la saison dernière') : '',
      ].join(''))}
      ${sect('Repos et fatigue', [
        bar('Repos avant le match', restTxt(rH), restTxt(rA), rH == null || rA == null ? null : Math.min(rH, 4), rH == null || rA == null ? null : Math.min(rA, 4), 'Dos à dos = match la veille. Testé sur 1 590 matchs NBA : l’effet existe mais il est trop faible pour améliorer les pronostics, il est donc affiché pour info'),
        bar('Matchs sur 7 jours', sH.games7, sA.games7, -sH.games7, -sA.games7),
        nba ? bar('Joueurs absents', oH.length, oA.length, -oH.length, -oA.length, 'Liste ESPN : absents, suspendus et peu probables') : '',
      ].join(''))}
    </section>`;

    // Pourquoi ce pronostic
    const why = [];
    const favH = an.pred['1'] >= an.pred['2'];
    const fav = favH ? H : A;
    if (net(H) != null && net(A) != null) why.push(`Notes : ${esc(H.name)} ${sign(net(H))}, ${esc(A.name)} ${sign(net(A))} points par match contre un adversaire moyen.`);
    const lg = (App.basketData.model && App.basketData.model.lg && App.basketData.model.lg[m.league]) || null;
    if (lg && lg.hfa && !m.neutral) why.push(`Avantage du terrain dans ce championnat : environ ${U.fmt(lg.hfa, 1)} points pour l’équipe qui reçoit.`);
    if (rH != null && rA != null && (rH < 1.5) !== (rA < 1.5)) why.push(`${esc((rH < 1.5 ? H : A).name)} joue le deuxième soir de suite (pas pris en compte dans la probabilité, voir ci-dessus).`);
    if (oH.length || oA.length) why.push(`Absents : ${oH.length} pour ${esc(H.name)}, ${oA.length} pour ${esc(A.name)}. Les notes viennent des matchs déjà joués : une absence récente d’un joueur clé n’y est pas encore.`);
    if (hh.length >= 2) why.push(`Face-à-face récents : ${hw}-${hh.length - hw} pour ${esc(H.name)}.`);
    why.push(`${esc(fav.name)} gagne dans ${U.pct(Math.max(an.pred['1'], an.pred['2']), 0)} des cas, et de plus de 10 points dans ${U.pct(favH ? an.over(10.5) : 1 - an.over(-10.5), 0)}.`);
    html += `<section class="card pad"><h3>Pourquoi ce pronostic</h3><ul class="why">${why.map(x => `<li>${x}</li>`).join('')}</ul></section>`;
    if (nba && (oH.length || oA.length || P().injuries(m.home).length || P().injuries(m.away).length)) html += injCard(m, H, A);
    html += `<p class="note">Modèle : notes d'attaque et de défense recalculées après chaque match (les matchs récents comptent plus), en partant de la saison dernière. Testé sur ${U.fmt(1590, 0)} matchs NBA : 68,4 % de bons vainqueurs, écart moyen de 11,4 points sur la marge. Pas de cotes : aucune source gratuite pour le basket.</p>`;
    return html;
  }

  function injCard(m, H, A) {
    const col = (T, id) => {
      const l = P().injuries(id);
      return `<section class="card pad"><h3>${h().badge(T)} ${esc(T.name)}</h3>${l.length ? `<ul class="flist inj">${l.map(x =>
        `<li><b>${esc(x.n)}</b><span class="tag ${/Absent|Suspendu/.test(x.s) ? 'bad' : ''}">${esc(x.s)}</span>${x.c ? `<small class="mute">${esc(x.c)}</small>` : ''}</li>`).join('')}</ul>` : h().empty('Aucun blessé signalé.')}</section>`;
    };
    return `<h2 class="h2">Blessés et absents</h2><div class="two">${col(H, m.home)}${col(A, m.away)}</div>`;
  }

  // ---------- Onglet « Écart et total » ----------
  function scoreTab(m, H, A) {
    const an = B.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const band = (x, T) => `<div class="hrow wide"><span>${esc(T.short || T.name)} <small class="mute">+${x.b > 50 ? `${x.a} et plus` : `${x.a} à ${x.b}`}</small></span><i><u style="width:${Math.min(100, x.p * 250)}%"></u></i><b>${U.pct(x.p, 0)}</b></div>`;
    const sc = P().score(m);
    return `<section class="card pad"><div class="sim-head"><h3>Écart final</h3><span class="kicker">Écart prévu ${sign(an.margin)} pour ${esc(H.nick || H.name)}</span></div>
      <div class="hbars">${an.mb.h.map(x => band(x, H)).join('')}${an.mb.a.map(x => band(x, A)).join('')}</div></section>
      <section class="card pad"><div class="sim-head"><h3>Total de points</h3><span class="kicker">Total prévu ${Math.round(an.total)}${sc ? ` · réel ${sc.h + sc.a}` : ''}</span></div>
      <div class="scroll"><table class="tbl an"><thead><tr><th>Total</th><th class="r">Plus de</th><th class="r">Moins de</th></tr></thead><tbody>
      ${an.tl.map(x => `<tr><td>${U.fmt(x.t, 1)}</td><td class="r">${U.pct(x.p, 0)}</td><td class="r">${U.pct(1 - x.p, 0)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="card pad"><h3>Handicaps</h3><div class="scroll"><table class="tbl an"><thead><tr><th>Pari</th><th class="r">Proba</th><th class="r">Cote juste</th></tr></thead><tbody>
      ${[-9.5, -5.5, -2.5, 2.5, 5.5, 9.5].map(l => { const p = an.over(-l); return `<tr><td>${esc(H.nick || H.name)} ${l > 0 ? '+' : '−'}${U.fmt(Math.abs(l), 1)}</td><td class="r">${U.pct(p, 0)}</td><td class="r">${U.fmt(1 / p)}</td></tr>`; }).join('')}
      </tbody></table></div></section>
      <p class="note">Calcul : loi normale autour du score prévu (écart type ${U.fmt(an.sd, 0)} points sur l'écart, ${U.fmt(an.sdt, 0)} sur le total, mesurés sur les matchs déjà joués). La cote juste est la cote minimale pour qu'un pari soit rentable selon le modèle.</p>`;
  }

  // ---------- Classements ----------
  function table(rows, highlight, nba) {
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">J</th><th class="r">V</th><th class="r">D</th><th class="r">%</th>${nba ? '<th class="r" title="Retard sur le premier, en matchs">Ret.</th>' : ''}<th class="r hm">Dom.</th><th class="r hm">Ext.</th><th class="r hm">Pts+</th><th class="r hm">Pts−</th><th class="r">Diff</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}${nba && (i === 5 || i === 9) ? ' cut' : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${h().badge(x.team)} ${h().teamLink(x.team)} ${h().favBtn(x.team)}</span></td>
        <td class="r">${x.p}</td><td class="r"><b>${x.w}</b></td><td class="r">${x.l}</td><td class="r">${x.p ? U.fmt(x.pct, 3).replace(/^0/, '') : '—'}</td>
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
      `<p class="note">J = joués, V/D = victoires et défaites, % = part de victoires${lg === 'nba' ? ', Ret. = retard sur le premier de la conférence (en matchs). NBA : saison régulière ; les 6 premiers de chaque conférence vont en playoffs, du 7e au 10e en play-in' : ''}. Dom./Ext. = bilan à domicile et à l'extérieur, Pts+/Pts− = points marqués et encaissés par match.</p>`;
  }

  B.views = { headEvents, analyseTab, standingsTable, classements, extraTabs: { score: scoreTab } };
})();
