// Pages propres au rugby : analyse (simulation 100 000 fois), onglet IA, classement avec bonus, actions du match.
(() => {
  const U = App.util, esc = U.esc;
  const R = App.sports.rugby;
  const P = () => R.provider;
  const RM = App.rugbyModel;
  const h = () => App.views.h;

  const KIND = { try: ['🏉', 'Essai'], ptry: ['🏉', 'Essai de pénalité'], pen: ['🎯', 'Pénalité'], drop: ['🎯', 'Drop'], yc: ['🟨', 'Carton jaune'], rc: ['🟥', 'Carton rouge'] };
  function headEvents(m, H, A, now) {
    const ev = P().events(m, now).filter(e => KIND[e.k]);
    if (!ev.length) return '';
    const tries = m.tries ? `<p class="tries">Essais : <b>${m.tries.h}</b> – <b>${m.tries.a}</b></p>` : '';
    return `${tries}<ul class="goals rugby">${ev.map(e => `<li class="${e.side}"><b>${e.min}'</b> ${KIND[e.k][0]} ${KIND[e.k][1]}${e.p ? ` · ${esc(e.p)}` : ''} <span class="mute">(${esc((e.side === 'home' ? H : A).short)})</span></li>`).join('')}</ul>`;
  }

  // Tranches d'écart, comme chez les bookmakers français (« victoire de 1 à 12 points », « 13 points ou plus »).
  function buckets(r, H, A) {
    const b = (lo, hi) => RM.marginBetween(r, lo, hi);
    return [
      [`${H.name} de 13 pts ou plus`, b(13, 999)], [`${H.name} de 1 à 12 pts`, b(1, 12)], ['Match nul', b(0, 0)],
      [`${A.name} de 1 à 12 pts`, b(-12, -1)], [`${A.name} de 13 pts ou plus`, b(-999, -13)],
    ];
  }
  // Écart final en colonnes : victoires de l'équipe à l'extérieur à gauche (orange), nul au centre, domicile à droite (bleu).
  function marginCols(r, H, A, h = 130) {
    const bins = [[-999, -21], [-20, -14], [-13, -8], [-7, -1], [0, 0], [1, 7], [8, 13], [14, 20], [21, 999]];
    const lab = ([lo, hi]) => (lo === 0 ? '=' : lo > 0 ? (hi > 900 ? `${lo}+` : `${lo}–${hi}`) : (lo < -900 ? `${-hi}+` : `${-hi}–${-lo}`));
    const items = bins.map(([lo, hi]) => {
      const p = RM.marginBetween(r, lo, hi);
      const rng = lo > 0 ? (hi > 900 ? `${lo} pts ou plus` : `${lo} à ${hi} pts`) : (lo < -900 ? `${-hi} pts ou plus` : `${-hi} à ${-lo} pts`);
      const who = lo === 0 ? 'Match nul' : `${lo > 0 ? H.short : A.short} gagne de ${rng}`;
      return { label: lab([lo, hi]), v: p, txt: U.pct(p, 0), tip: who, cls: lo === 0 ? 'x' : lo > 0 ? 'h' : 'a' };
    });
    return `${App.charts.cols(items, { h, label: 'Écart final' })}
      <div class="split-k"><span><i class="s-a"></i>${esc(A.short)} gagne</span><span><i class="s-h"></i>${esc(H.short)} gagne</span></div>`;
  }
  function totalCols(r, h = 130) {
    const bins = [[0, 29], [30, 39], [40, 49], [50, 59], [60, 69], [70, 160]];
    return App.charts.cols(bins.map(([lo, hi]) => {
      const p = r.total.slice(lo, hi + 1).reduce((s, x) => s + x, 0);
      return { label: lo === 0 ? '<30' : hi > 150 ? `${lo}+` : `${lo}–${hi}`, v: p, txt: U.pct(p, 0), tip: `${lo === 0 ? 'moins de 30' : hi > 150 ? `${lo} ou plus` : `${lo} à ${hi}`} points dans le match` };
    }), { h, label: 'Points dans le match' });
  }
  // Écart le plus probable, par tranche de 7 points.
  function likelyMargin(r, H, A) {
    let best = null;
    for (const [lo, hi, t] of [[1, 7, `${H.name} de 1 à 7 pts`], [8, 14, `${H.name} de 8 à 14 pts`], [15, 999, `${H.name} de 15 pts ou plus`],
      [-7, -1, `${A.name} de 1 à 7 pts`], [-14, -8, `${A.name} de 8 à 14 pts`], [-999, -15, `${A.name} de 15 pts ou plus`]]) {
      const p = RM.marginBetween(r, lo, hi);
      if (!best || p > best.p) best = { lo, hi, t, p };
    }
    return best;
  }

  // Titulaires habituels qui ne commencent pas le match : à regarder avant de parier (non compté dans les probabilités).
  function regularsCard(m, H, A) {
    if (!m.lineup || !P().regulars) return '';
    const C = App.charts;
    const col = (T, s) => {
      const x = P().regulars(m, T.id);
      if (!x) return `<section class="card pad c6"><div class="scl-h">${h().badge(T)}<span>${esc(T.name)}</span></div><p class="mute small">Pas assez de compositions connues.</p></section>`;
      const n = x.out.length;
      return `<section class="card pad c6"><div class="scl-h">${h().badge(T)}<span>${esc(T.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
        <div class="xg"><b class="${s}">${15 - n}<small>/15</small></b><small>titulaires habituels</small></div>
        ${C.meter((15 - n) / 15, { cls: s, big: true, label: `${15 - n} titulaires habituels sur 15` })}
        ${n ? `<ul class="abs">${x.out.map(p => `<li><b>${esc(p.n)}</b> <span class="mute small">${p.bench ? 'banc' : 'absent'} · ${p.starts}/${x.games} tit.</span></li>`).join('')}</ul>` : ''}
      </section>`;
    };
    return `<div class="sec-h"><h2>Compositions</h2><span>les 15 joueurs les plus souvent titulaires</span></div>
      <div class="bento">${col(H, 'h')}${col(A, 'a')}</div>`;
  }

  function scorersBlock(r, H, A, m) {
    if (!r.scorers) return '';
    const C = App.charts;
    const tag = p => (p.sel === 'tit' ? `<span class="tag">n°${p.j}</span>` : p.sel === 'remp' ? `<span class="tag">remp.</span>` : '');
    const list = (T, s, arr) => {
      const top = arr.filter(p => p.sel !== 'abs').sort((a, b) => b.any - a.any).slice(0, 6);
      return `<section class="card pad c6"><div class="scl-h">${h().badge(T)}<span>${esc(T.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
        ${top.length ? `<div class="scl">${top.map(p => `<div data-tip="${esc(U.pct(p.any, 0))}|${esc(`${p.name} marque un essai · doublé ${U.pct(p.two, 0)}`)}">${h().avatar(p, T)}
          <span class="scn"><b>${esc(p.name)} ${tag(p)}</b><small>${p.t} essai${p.t > 1 ? 's' : ''} cette saison</small>${C.meter(p.any, { cls: s, label: `${p.name} ${U.pct(p.any, 0)}` })}</span>
          <b>${U.pct(p.any, 0)}</b></div>`).join('')}</div>` : '<p class="mute small">Pas de données.</p>'}
      </section>`;
    };
    return `<div class="sec-h"><h2>Marqueurs d'essai</h2><span>${m.lineup ? 'compositions officielles prises en compte' : 'compositions pas encore annoncées : vérifie avant de parier'}</span></div>
      <div class="bento">${list(H, 'h', r.scorers.home)}${list(A, 'a', r.scorers.away)}</div>`;
  }

  function extraBets(r, H, A, lg) {
    const b = (lg && lg.bonus) || { tries: 4, def: 7 };
    return [
      ...buckets(r, H, A).map(([t, p]) => [`Écart : ${t}`, p]),
      [`${H.name} gagne de plus de 7,5 pts`, RM.marginOver(r, 7.5)],
      [`${A.name} gagne de plus de 7,5 pts`, 1 - RM.marginOver(r, -8.5)],
      [`${H.name} gagne de plus de 14,5 pts`, RM.marginOver(r, 14.5)],
      [`${A.name} gagne de plus de 14,5 pts`, 1 - RM.marginOver(r, -15.5)],
      ['Plus de 40,5 points dans le match', RM.totalOver(r, 40.5)],
      ['Plus de 50,5 points dans le match', RM.totalOver(r, 50.5)],
      [`Bonus offensif ${H.name}`, r.boH], [`Bonus offensif ${A.name}`, r.boA],
      [`Bonus défensif ${H.name} (perd de ${b.def} pts ou moins)`, r.bdH], [`Bonus défensif ${A.name} (perd de ${b.def} pts ou moins)`, r.bdA],
      ['Les deux équipes marquent 3 essais ou plus', r.both3],
      [`${H.name} marque le 1er essai`, r.firstH], [`${A.name} marque le 1er essai`, r.firstA],
    ];
  }

  // Simulation en tuiles : issue, écart, points attendus, colonnes d'écart et de total, bonus, premier essai.
  function simCard(m, H, A, an) {
    const r = an.sim;
    const C = App.charts, badge = h().badge;
    const lg = P().league(m.league);
    const out = [['1', r.p1, H], ['X', r.pX, null], ['2', r.p2, A]].sort((a, b) => b[1] - a[1]);
    const fav = out[0], favT = fav[2];
    const lm = likelyMargin(r, H, A);
    const lmT = lm.lo > 0 ? H : A;
    const lo = Math.min(Math.abs(lm.lo), Math.abs(lm.hi)), hi = Math.max(Math.abs(lm.lo), Math.abs(lm.hi));
    const bon = (lg && lg.bonus) || { tries: 4, def: 7 };
    const noTry = Math.max(0, 1 - r.firstH - r.firstA);
    return `<div class="bento sim">
      <section class="card pad c5 b-verdict">
        <span class="kicker">Issue la plus probable</span>
        <div class="hero-t">${favT ? badge(favT) : ''}${favT ? esc(favT.name) : 'Match nul'}</div>
        <div class="hero-n">${h().favPct(fav[0], r.p1, r.pX, r.p2)}</div>
        ${C.meter(fav[1], { big: true, cls: fav[0] === '1' ? 'h' : fav[0] === '2' ? 'a' : 'x' })}
        <span class="hero-s"><b>${r.n.toLocaleString('fr-FR')}</b> matchs simulés</span>
      </section>
      <section class="card pad c3 b-score">
        <span class="kicker">Écart le plus probable</span>
        <div class="hero-t">${badge(lmT)}${esc(lmT.short)}</div>
        <div class="hero-n">${hi > 900 ? `${lo}+` : `${lo}–${hi}`}<small class="u"> pts</small></div>
        <span class="hero-s"><b>${U.pct(lm.p, 0)}</b> des simulations</span>
      </section>
      <section class="card pad c4 b-xg">
        <span class="kicker">Points attendus</span>
        <div class="xg"><b class="h">${Math.round(r.lh)}</b><i>–</i><b class="a">${Math.round(r.la)}</b></div>
        ${C.split([{ v: r.lh, cls: 's-h', label: `${H.short} : points attendus`, txt: String(Math.round(r.lh)) }, { v: r.la, cls: 's-a', label: `${A.short} : points attendus`, txt: String(Math.round(r.la)) }], { thin: true })}
        <div class="split-k"><span><i class="s-h"></i>${U.fmt(r.triesH, 1)} essais</span><span>${U.fmt(r.triesA, 1)} essais<i class="s-a"></i></span></div>
      </section>
      <section class="card pad c7"><h3>Écart final</h3>${marginCols(r, H, A, 140)}</section>
      <section class="card pad c5"><h3>Points dans le match</h3>${totalCols(r, 120)}
        <div class="sp16"></div>
        ${C.meters([{ label: 'Plus de 40,5', v: RM.totalOver(r, 40.5), txt: U.pct(RM.totalOver(r, 40.5), 0) }, { label: 'Plus de 50,5', v: RM.totalOver(r, 50.5), txt: U.pct(RM.totalOver(r, 50.5), 0) }])}
      </section>
      <section class="card pad c6"><div class="sim-head"><h3>Bonus</h3><span class="tag">${bon.tryDiff ? `+${bon.tryDiff} essais` : `${bon.tries} essais`} · défaite ≤ ${bon.def} pts</span></div>
        ${C.meters([
          { label: `Offensif ${esc(H.short)}`, v: r.boH, txt: U.pct(r.boH, 0), cls: 'h' },
          { label: `Offensif ${esc(A.short)}`, v: r.boA, txt: U.pct(r.boA, 0), cls: 'a' },
          { label: `Défensif ${esc(H.short)}`, v: r.bdH, txt: U.pct(r.bdH, 0), cls: 'h' },
          { label: `Défensif ${esc(A.short)}`, v: r.bdA, txt: U.pct(r.bdA, 0), cls: 'a' }])}
      </section>
      <section class="card pad c6"><h3>Premier essai</h3>
        ${C.split([
          { v: r.firstH, cls: 's-h', label: H.short, txt: U.pct(r.firstH, 0) },
          { v: noTry, cls: 's-x', label: 'Aucun essai', txt: U.pct(noTry, 0) },
          { v: r.firstA, cls: 's-a', label: A.short, txt: U.pct(r.firstA, 0) }], { big: true, focus: true })}
        ${C.splitKey([{ cls: 's-h', label: H.short }, ...(noTry > 0.005 ? [{ cls: 's-x', label: 'Aucun' }] : []), { cls: 's-a', label: A.short }])}
        <div class="sp16"></div>
        ${C.meters([{ label: '3 essais ou plus chacun', v: r.both3, txt: U.pct(r.both3, 0) }])}
      </section>
    </div>
    ${scorersBlock(r, H, A, m)}
    <details class="card pad more"><summary><b>Autres paris</b><span>écarts, totaux, bonus…</span></summary>
      <div class="scroll"><table class="tbl extra">
        <thead><tr><th>Pari</th><th class="r">Proba</th><th class="r">Cote juste</th></tr></thead>
        <tbody>${extraBets(r, H, A, lg).map(([t, p]) => `<tr><td>${esc(t)}</td><td class="r">${U.pct(p, 0)}</td><td class="r"><b>${p > 0.005 ? U.fmt(1 / p) : '–'}</b></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="note">Cote juste = à partir de cette cote, le pari devient rentable.</p>
    </details>`;
  }

  function analyseTab(m, H, A, now) {
    const an = R.analyse(m);
    return simCard(m, H, A, an) + regularsCard(m, H, A) + h().probList(an);
  }

  function iaTab(m, H, A, now) {
    const an = R.analyse(m);
    const r = an.sim;
    const C = App.charts, badge = h().badge;
    const st = P().status(m, now).s;
    const sc = st === 'ft' ? P().score(m, now) : null;
    const res = sc ? (sc.h > sc.a ? '1' : sc.h < sc.a ? '2' : 'X') : null;
    const fav = [['1', r.p1], ['X', r.pX], ['2', r.p2]].sort((a, b) => b[1] - a[1])[0];
    const favT = fav[0] === '1' ? H : fav[0] === '2' ? A : null;
    const lm = likelyMargin(r, H, A);
    const lmT = lm.lo > 0 ? H : A;
    const lo = Math.min(Math.abs(lm.lo), Math.abs(lm.hi)), hi = Math.max(Math.abs(lm.lo), Math.abs(lm.hi));
    const all = r.scorers ? [...r.scorers.home.map(p => ({ ...p, T: H })), ...r.scorers.away.map(p => ({ ...p, T: A }))].filter(p => p.sel !== 'abs').sort((a, b) => b.any - a.any) : [];
    const mg = sc ? sc.h - sc.a : null;
    const o45 = RM.totalOver(r, 45.5);
    const bonusFav = r.boH >= r.boA ? [H, r.boH, 'h'] : [A, r.boA, 'a'];
    const pick = (k, v, p, ok, o = {}) => `<div class="pk${o.cls ? ' ' + o.cls : ''}">
        <span class="lbl">${esc(k)}${sc && ok != null ? `<i class="mc-ok ${ok ? 'y' : 'n'}" aria-label="${ok ? 'juste' : 'raté'}">${ok ? '✓' : '✗'}</i>` : ''}</span>
        <b>${o.pre || ''}${esc(v)}</b>
        ${p != null ? `${C.meter(p, { cls: o.m || '', label: `${k} ${U.pct(p, 0)}` })}<small>${o.sub || U.pct(p, 0)}</small>` : `<small>${o.sub || ''}</small>`}
      </div>`;
    const picks = [
      pick('Vainqueur', favT ? favT.name : 'Match nul', fav[1], res ? res === fav[0] : null, { pre: favT ? badge(favT) : '', cls: 'wide', m: fav[0] === '1' ? 'h' : fav[0] === '2' ? 'a' : 'x', sub: h().favPct(fav[0], r.p1, r.pX, r.p2) }),
      pick('Écart', `${lmT.short} ${hi > 900 ? `${lo}+` : `${lo}–${hi}`} pts`, lm.p, sc ? mg >= lm.lo && mg <= lm.hi : null, { m: lmT === H ? 'h' : 'a' }),
      pick('Plus de 45,5 pts', o45 >= 0.5 ? 'Oui' : 'Non', Math.max(o45, 1 - o45), sc ? (sc.h + sc.a > 45.5) === (o45 >= 0.5) : null),
      pick('Points attendus', `${Math.round(r.lh)} – ${Math.round(r.la)}`, null, null, { sub: `${U.fmt(r.triesH, 1)} – ${U.fmt(r.triesA, 1)} essais` }),
      pick('Bonus offensif', bonusFav[0].short, bonusFav[1], null, { m: bonusFav[2] }),
    ];
    if (all.length) picks.push(pick('Essai', all[0].name, all[0].any, null, { pre: h().avatar(all[0], all[0].T), cls: 'wide', m: all[0].T === H ? 'h' : 'a' }));
    const verdict = sc ? `<div class="aicheck ${res === fav[0] ? 'y' : 'n'}"><i class="mc-ok ${res === fav[0] ? 'y' : 'n'}">${res === fav[0] ? '✓' : '✗'}</i>
        <b>${res === fav[0] ? 'Pronostic juste' : 'Pronostic raté'}</b><span>${esc(H.short)} ${sc.h}–${sc.a} ${esc(A.short)}</span></div>` : '';
    let html = `<section class="card pad aipro">
      <div class="sim-head"><h3>Pronostic</h3><span class="tag">${st === 'upcoming' ? 'dernières cotes' : 'avant le match'}</span></div>
      ${verdict}
      <div class="pkg">${picks.join('')}</div>
    </section>`;
    // Tranches d'écart comme chez les bookmakers (carte de chaleur), l'écart réel encadré après le match.
    const bk = buckets(r, H, A);
    const real = sc ? (mg >= 13 ? 0 : mg >= 1 ? 1 : mg === 0 ? 2 : mg >= -12 ? 3 : 4) : -1;
    const max = Math.max(...bk.map(x => x[1]));
    html += `<section class="card pad aigrid"><h3>Chaque écart</h3>
      <div class="mgrid">${bk.map(([t, p], i) => `<div class="${C.heat(p / max).cls}${i === real ? ' real' : ''}" tabindex="0" data-tip="${esc(U.pct(p, 1))}|${esc(t)}"><b>${U.fmt(p * 100, 0)} %</b><small>${esc(t)}</small></div>`).join('')}</div>
      <div class="bento in">
        <div class="c6"><h4 class="lbl">Écart (détail)</h4>${marginCols(r, H, A, 110)}</div>
        <div class="c6"><h4 class="lbl">Points dans le match</h4>${totalCols(r, 110)}</div>
      </div>
    </section>`;
    html += h().aiCard(m, now) || `<section class="card pad ai"><div class="sim-head"><h3>Analyse IA</h3></div>
      <p class="mute">${st === 'upcoming' ? "Arrive dans les 36 h avant le coup d'envoi." : "Pas d'analyse rédigée pour ce match."}</p></section>`;
    return html;
  }

  function standingsTable(leagueId, highlight = []) {
    const rows = P().standings(leagueId);
    const { badge, favBtn } = h();
    const lg = P().league(leagueId);
    const noTries = rows.some(x => x.noTries);
    const top = Math.max(1, ...rows.map(x => x.pts));
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">Pts</th><th class="r">J</th><th class="r">V</th><th class="r">N</th><th class="r">D</th><th class="r">Diff</th><th class="r" title="Essais marqués">Ess.</th><th class="r" title="Bonus offensif">BO</th><th class="r" title="Bonus défensif">BD</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${badge(x.team)} ${h().teamLink(x.team)} ${favBtn(x.team)}</span></td>
        <td class="r"><span class="ptsb"><i><u style="width:${((Math.max(0, x.pts) / top) * 100).toFixed(1)}%"></u></i><b>${x.pts}</b></span></td>
        <td class="r">${x.p}</td><td class="r">${x.w}</td><td class="r">${x.d}</td><td class="r">${x.l}</td>
        <td class="r" title="${x.gf} points pour, ${x.ga} contre">${x.gf - x.ga > 0 ? '+' : ''}${x.gf - x.ga}</td>
        <td class="r">${x.noTries === x.p ? '–' : x.tf}</td><td class="r">${x.noTries === x.p ? '–' : x.bo}</td><td class="r">${x.bd}</td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span></td></tr>`).join('')}
      </tbody></table></div></section>
      ${noTries ? `<p class="note">${lg && lg.id === 'prod2' ? 'Pro D2 : sans le nombre d\'essais, les bonus offensifs ne sont pas comptés.' : 'Détail des essais manquant pour quelques matchs : bonus offensif non compté.'}</p>` : ''}`;
  }

  R.views = { headEvents, analyseTab, iaTab, standingsTable };
  R.unit = 'points';
  R.standingsNote = L => `J = joués, V/N/D = victoires, nuls, défaites, PP/PC = points pour et contre, Ess. = essais marqués, BO/BD = bonus offensif et défensif. Victoire 4 pts, nul 2 pts, bonus 1 pt${L && L.bonus ? ` (offensif : ${L.bonus.tryDiff ? `victoire avec ${L.bonus.tryDiff} essais de plus que l'adversaire` : `${L.bonus.tries} essais marqués`} ; défensif : défaite de ${L.bonus.def} points ou moins)` : ''}.`;
})();
