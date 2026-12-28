// Pages propres au volley : sets du match, comparaison des deux équipes, score en sets et total de points,
// classements (points de volley : 3 pour 3-0 / 3-1, 2 pour 3-2, 1 pour une défaite 2-3).
(() => {
  const U = App.util, esc = U.esc;
  const V = App.sports.volley;
  const P = () => V.provider;
  const h = () => App.views.h;
  const DAY = 864e5;
  const nm = T => T.nick || T.short || T.name;

  // Sous le score : les points de chaque set (TheSportsDB ne donne pas toujours le 4e set).
  function headEvents(m, H, A) {
    const L = P().league(m.league);
    const info = `<p class="mute small center">${esc(L.name)}${m.round ? ` · Journée ${m.round}` : ''} · 3 sets gagnants</p>`;
    if (!m.ss || !m.ss.length) return info;
    const cell = (s, i) => (s ? `<td class="${s[i] > s[1 - i] ? 'w' : ''}">${s[i]}</td>` : '<td class="mute">–</td>');
    return `<table class="sets"><thead><tr><th></th>${m.ss.map((_, i) => `<th>S${i + 1}</th>`).join('')}</tr></thead><tbody>
      <tr><th>${esc(H.short || H.name)}</th>${m.ss.map(s => cell(s, 0)).join('')}</tr>
      <tr><th>${esc(A.short || A.name)}</th>${m.ss.map(s => cell(s, 1)).join('')}</tr></tbody></table>${info}`;
  }

  // Rang de l'équipe dans son championnat sur une stat (1er = la meilleure), avec la valeur brute en petit.
  function rankTxt(T, f, raw) {
    const v = f(T);
    if (v == null) return '—';
    const all = Object.values((App.volleyData && App.volleyData.teams) || {}).filter(t => t.league === T.league && f(t) != null);
    const k = all.filter(t => f(t) > v).length + 1;
    return `${k === 1 ? '1er' : k + 'e'}<small> / ${all.length}</small>${raw ? `<small class="raw"> ${raw}</small>` : ''}`;
  }
  function bar(label, a, b, va, vb, hint) {
    const known = va != null && vb != null && Number.isFinite(va) && Number.isFinite(vb);
    const better = !known || va === vb ? '' : va > vb ? 'l' : 'r';
    const lo = known ? Math.min(va, vb, 0) : 0;
    const wa = known ? Math.max(0.06, Math.min(0.94, (va - lo) / ((va - lo) + (vb - lo) || 1))) : 0.5;
    return `<div class="duel"><p>${label}${hint ? ` <i class="info" title="${esc(hint)}">i</i>` : ''}</p>
      <div><b class="${better === 'l' ? 'up' : ''}">${a}</b><span class="dbar"><u class="${better === 'l' ? 'up' : ''}" style="flex:${wa}"></u><u class="${better === 'r' ? 'up' : ''}" style="flex:${1 - wa}"></u></span><b class="${better === 'r' ? 'up' : ''}">${b}</b></div></div>`;
  }
  const sect = (t, body) => (body.trim() ? `<h4 class="duel-h">${t}</h4>${body}` : '');

  function stats(id, before) {
    const all = P().form(id, 200, before);
    const n = all.length, w = all.filter(x => x.res === 'V').length;
    const hm = all.filter(x => x.home), aw = all.filter(x => !x.home);
    const sf = all.reduce((t, x) => t + x.gf, 0), sa = all.reduce((t, x) => t + x.ga, 0);
    const f10 = all.slice(0, 10);
    return {
      n, w, pct: n ? w / n : null, sf, sa, setPct: sf + sa ? sf / (sf + sa) : null,
      hw: hm.filter(x => x.res === 'V').length, hn: hm.length, aw: aw.filter(x => x.res === 'V').length, an: aw.length,
      f10: f10.length ? f10.filter(x => x.res === 'V').length / f10.length : null, f10w: f10.filter(x => x.res === 'V').length, f10n: f10.length,
      five: n ? all.filter(x => x.gf + x.ga === 5).length / n : null,
      games7: all.filter(x => before - x.match.kickoff <= 7 * DAY).length,
    };
  }
  const recTxt = (w, n) => (n ? `${U.pct(w / n, 0)}<small> ${w}-${n - w}</small>` : '—');
  const restTxt = d => (d == null ? '—' : d < 1.5 ? 'la veille' : `${Math.floor(d)} j`);

  // Score en sets, du plus large succès de l'un à celui de l'autre.
  function setCols(an, H, A, hgt = 150) {
    const order = an.sets.slice().sort((a, b) => (b.h - b.a) - (a.h - a.a));
    return `${App.charts.cols(order.map(x => ({ label: `${x.h}-${x.a}`, v: x.p, txt: U.pct(x.p, 0), cls: x.h > x.a ? 'h' : 'a', tip: `${nm(x.h > x.a ? H : A)} gagne ${Math.max(x.h, x.a)} sets à ${Math.min(x.h, x.a)}` })), { h: hgt, label: 'Score en sets' })}
      <div class="split-k"><span><i class="s-h"></i>${esc(nm(H))} gagne</span><span>${esc(nm(A))} gagne<i class="s-a"></i></span></div>`;
  }

  function analyseTab(m, H, A) {
    const an = V.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const badge = h().badge, C = App.charts;
    const before = m.kickoff;
    const sH = stats(m.home, before), sA = stats(m.away, before);
    const rH = P().restDays(m.home, before), rA = P().restDays(m.away, before);
    const hh = P().h2h(m.home, m.away, before);
    const hw = hh.filter(x => (x.home === m.home ? x.fh > x.fa : x.fa > x.fh)).length;
    const top = an.sets.slice().sort((a, b) => b.p - a.p)[0];
    const r = T => (T.r != null ? T.r : null);
    return `<div class="bento sim">
      ${h().potmMini(m, H, A)}
      <section class="card pad c3 b-score">
        <span class="kicker">Score le plus probable</span>
        <div class="hero-n">${top.h}-${top.a}</div>
        <span class="mute small">${U.pct(top.p, 0)} de chances</span>
      </section>
      <section class="card pad c4 b-xg">
        <span class="kicker">Chance de gagner chaque set</span>
        <div class="hero-t">${badge(an.s >= 0.5 ? H : A)}${esc(nm(an.s >= 0.5 ? H : A))}</div>
        <div class="hero-n">${U.pct(Math.max(an.s, 1 - an.s), 0)}</div>
        ${C.split([{ v: an.s, cls: 's-h', label: `${nm(H)} gagne un set`, txt: U.pct(an.s, 0) }, { v: 1 - an.s, cls: 's-a', label: `${nm(A)} gagne un set`, txt: U.pct(1 - an.s, 0) }], { thin: true })}
        <div class="split-k"><span>${esc(nm(H))}</span><span>${esc(nm(A))}</span></div>
      </section>
      <section class="card pad c7"><h3>Score en sets</h3>${setCols(an, H, A, 140)}</section>
      <section class="card pad c5"><h3>Nombre de sets</h3>
        ${C.meters([
          { label: 'Match en 3 sets', v: an.nSets[3], txt: U.pct(an.nSets[3], 0) },
          { label: 'Match en 4 sets', v: an.nSets[4], txt: U.pct(an.nSets[4], 0) },
          { label: 'Match en 5 sets (tie-break)', v: an.nSets[5], txt: U.pct(an.nSets[5], 0) },
          { label: `${esc(nm(H))} prend au moins un set`, v: an.oneSet.h, txt: U.pct(an.oneSet.h, 0), cls: 'h' },
          { label: `${esc(nm(A))} prend au moins un set`, v: an.oneSet.a, txt: U.pct(an.oneSet.a, 0), cls: 'a' }])}
      </section>
    </div>
    <section class="card pad duels"><div class="vs-head"><span>${badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${badge(A)}</span></div>
      ${sect('Niveau', [
        bar('Note globale', rankTxt(H, r, r(H) != null ? U.pct(1 / (1 + Math.exp(-r(H))), 0) : ''), rankTxt(A, r, r(A) != null ? U.pct(1 / (1 + Math.exp(-r(A))), 0) : ''), r(H), r(A), 'Rang dans le championnat (1er = le meilleur). En petit : chance de gagner un set contre une équipe moyenne'),
        bar('Sets gagnés', sH.setPct != null ? `${U.pct(sH.setPct, 0)}<small> ${sH.sf}-${sH.sa}</small>` : '—', sA.setPct != null ? `${U.pct(sA.setPct, 0)}<small> ${sA.sf}-${sA.sa}</small>` : '—', sH.setPct, sA.setPct),
      ].join(''))}
      ${sect('Saison et forme', [
        bar('Bilan', recTxt(sH.w, sH.n), recTxt(sA.w, sA.n), sH.pct, sA.pct),
        bar('Domicile / extérieur', recTxt(sH.hw, sH.hn), recTxt(sA.aw, sA.an), sH.hn ? sH.hw / sH.hn : null, sA.an ? sA.aw / sA.an : null, `${nm(H)} à domicile, ${nm(A)} à l’extérieur`),
        bar('10 derniers', sH.f10n ? `${sH.f10w}/${sH.f10n}` : '—', sA.f10n ? `${sA.f10w}/${sA.f10n}` : '—', sH.f10, sA.f10),
        bar('Matchs en 5 sets', sH.five != null ? U.pct(sH.five, 0) : '—', sA.five != null ? U.pct(sA.five, 0) : '—', null, null, 'Part de leurs matchs allés au tie-break'),
        hh.length ? bar('Face-à-face', String(hw), String(hh.length - hw), hw, hh.length - hw, 'Cette saison et la saison dernière') : '',
      ].join(''))}
      ${sect('Repos et fatigue', [
        bar('Repos', restTxt(rH), restTxt(rA), rH == null || rA == null ? null : Math.min(rH, 4), rH == null || rA == null ? null : Math.min(rA, 4), 'Moins de 3 jours de repos : petit malus dans le modèle'),
        bar('Matchs sur 7 jours', sH.games7, sA.games7, -sH.games7, -sA.games7),
      ].join(''))}
    </section>
    <p class="note">Modèle : chance de gagner chaque set, d'après les sets et les points gagnés cette saison (et la saison dernière), force des adversaires, avantage du terrain et repos. Pas de cotes pour le volley sur le site.</p>`;
  }

  // ---------- Onglet « Sets et points » ----------
  function setsTab(m, H, A) {
    const an = V.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const sc = P().score(m);
    const lineRow = (label, p, ok) => {
      const fair = 1 / p, good = p >= 0.6 && p <= 0.85;
      return `<tr class="${good ? 'good' : ''}"><th scope="row">${label}${ok != null ? ` <i class="mc-ok ${ok ? 'y' : 'n'}">${ok ? '✓' : '✗'}</i>` : ''}</th>
        <td><span class="ptsb"><i><u style="width:${(p * 100).toFixed(1)}%"></u></i><b>${U.pct(p, 0)}</b></span></td>
        <td>${p > 0.02 ? U.fmt(fair) : '—'}</td><td><b>${p > 0.02 ? U.fmt(fair * 1.05) : '—'}</b></td></tr>`;
    };
    const head = `<thead><tr><th>Pari</th><th>Chance</th><th>Cote juste</th><th title="Joue le pari seulement si ton bookmaker paie au moins cette cote">À viser</th></tr></thead>`;
    const tbl = rows => `<div class="scroll"><table class="tbl small bk-lines">${head}<tbody>${rows.join('')}</tbody></table></div>`;
    const n = sc ? sc.h + sc.a : null;
    const tp = m.ss && m.ss.every(Boolean) ? m.ss.reduce((t, s) => t + s[0] + s[1], 0) : null;
    const sets = [
      lineRow('Plus de 3,5 sets', an.nSets[4] + an.nSets[5], n != null ? n > 3 : null),
      lineRow('Moins de 3,5 sets', an.nSets[3], n != null ? n < 4 : null),
      lineRow('Plus de 4,5 sets (tie-break)', an.nSets[5], n != null ? n > 4 : null),
      lineRow(`${esc(nm(H))} −1,5 set`, an.hcap.h, sc ? sc.h - sc.a >= 2 : null),
      lineRow(`${esc(nm(A))} +1,5 set`, 1 - an.hcap.h, sc ? sc.h - sc.a < 2 : null),
      lineRow(`${esc(nm(A))} −1,5 set`, an.hcap.a, sc ? sc.a - sc.h >= 2 : null),
      lineRow(`${esc(nm(H))} +1,5 set`, 1 - an.hcap.a, sc ? sc.a - sc.h < 2 : null),
      lineRow(`${esc(nm(H))} gagne au moins un set`, an.oneSet.h, sc ? sc.h >= 1 : null),
      lineRow(`${esc(nm(A))} gagne au moins un set`, an.oneSet.a, sc ? sc.a >= 1 : null),
    ];
    const exact = an.sets.slice().sort((a, b) => (b.h - b.a) - (a.h - a.a)).map(x => lineRow(`${esc(nm(x.h > x.a ? H : A))} gagne ${Math.max(x.h, x.a)}-${Math.min(x.h, x.a)}`, x.p, sc ? sc.h === x.h && sc.a === x.a : null));
    const L = Math.round(an.total) + 0.5;
    const pts = [-15, -8, 0, 8, 15].flatMap(d => [lineRow(`Plus de ${U.fmt(L + d, 1)} points`, an.tOver(L + d), tp != null ? tp > L + d : null), lineRow(`Moins de ${U.fmt(L + d, 1)} points`, 1 - an.tOver(L + d), tp != null ? tp < L + d : null)]);
    return `<div class="bento">
      <section class="card pad c7"><div class="sim-head"><h3>Score en sets</h3><span class="tag">calcul exact</span></div>${setCols(an, H, A, 160)}</section>
      <section class="card pad c5"><div class="sim-head"><h3>Score exact</h3></div>${tbl(exact)}</section>
    </div>
    <p class="note">Lignes en vert : 60 % de chance ou plus. « Cote juste » = 1 ÷ la chance ; joue seulement si ton bookmaker paie au moins la cote « À viser ». Pas de cotes de bookmaker pour le volley sur le site : compare toi-même.</p>
    <div class="bento">
      <section class="card pad c6"><div class="sim-head"><h3>Sets et handicaps</h3></div>${tbl(sets)}</section>
      <section class="card pad c6"><div class="sim-head"><h3>Total de points</h3><span class="tag">prévu ≈ ${Math.round(an.total)}</span></div>${tbl(pts)}
        <p class="note">Estimation : environ ${Math.round(an.pps)} points par set, et un tie-break à 15.</p></section>
    </div>`;
  }

  // ---------- Classements ----------
  function standingsTable(leagueId, highlight = []) {
    const rows = P().standings(leagueId);
    if (!rows.length) return h().empty('Pas encore de classement.');
    const top = Math.max(1, ...rows.map(x => x.pts));
    const cl = leagueId === 'cl';
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">Pts</th><th class="r">J</th><th class="r">V</th><th class="r">D</th><th class="r hm">Sets</th><th class="r">Ratio</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}${!cl && rows.length >= 10 ? (i < 8 ? ' z-top' : i >= rows.length - 2 ? ' z-bot' : '') : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${h().badge(x.team)} ${h().teamLink(x.team)} ${h().favBtn(x.team)}</span></td>
        <td class="r"><span class="ptsb"><i><u style="width:${((x.pts / top) * 100).toFixed(1)}%"></u></i><b>${x.pts}</b></span></td>
        <td class="r">${x.p}</td><td class="r"><b>${x.w}</b></td><td class="r">${x.l}</td>
        <td class="r hm mute">${x.gf}-${x.ga}</td><td class="r">${x.ga ? U.fmt(x.gf / x.ga, 2) : x.gf ? '∞' : '—'}</td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}" title="${f.gf}-${f.ga}">${f.res}</span>`).join('')}</span></td></tr>`).join('')}
      </tbody></table></div>${!cl && rows.length >= 10 ? '<p class="zones"><span><i class="z1"></i>Playoffs (8 premiers)</span><span><i class="z2"></i>Relégation</span></p>' : ''}</section>`;
  }
  function classements(el, r) {
    const lg = r.q.l || P().leagues()[0].id;
    const L = P().league(lg);
    el.innerHTML = `<h1>Classements</h1>` +
      h().chips(P().leagues().map(l => ({ id: l.id, label: `${h().lgIcon(l)}${esc(l.name)}` })), lg, id => h().link('/classements', { l: id })) +
      `<h2 class="h2 league-title">${h().lgIcon(L)} ${esc(L.name)}</h2>` + standingsTable(lg) +
      `<p class="note">Points : 3 pour une victoire 3-0 ou 3-1, 2 pour 3-2, 1 pour une défaite 2-3. Ratio = sets gagnés ÷ sets perdus.${lg === 'cl' ? ' Ligue des champions : toutes poules réunies (la source ne donne pas les poules).' : ''}</p>`;
  }

  V.views = { headEvents, analyseTab, standingsTable, classements, extraTabs: { sets: setsTab } };
})();
