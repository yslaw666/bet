// Pages propres au hockey : score par période et meilleurs joueurs, analyse, buts et joueurs, classements NHL.
(() => {
  const U = App.util, esc = U.esc;
  const K = App.sports.hockey;
  const P = () => K.provider;
  const h = () => App.views.h;
  const sign = x => (x > 0 ? '+' : x < 0 ? '−' : '') + U.fmt(Math.abs(x), 2);
  const nm = T => T.nick || T.short || T.name;

  // Sous le score : buts par période, puis les joueurs qui ont marqué ou fait une passe.
  function headEvents(m, H, A) {
    if (!m.qs || !m.qs[0] || !m.qs[0].length) return m.note ? `<p class="mute small center">${esc(m.note)}</p>` : '';
    const n = m.qs[0].length;
    const lbl = i => (i < 3 ? `P${i + 1}` : i === 3 ? 'Prol.' : 'TAB');
    const cell = (x, y) => `<td class="${x > y ? 'w' : ''}">${x}</td>`;
    return `<table class="sets"><thead><tr><th></th>${m.qs[0].map((_, i) => `<th>${lbl(i)}</th>`).join('')}</tr></thead><tbody>
      <tr><th>${esc(H.short || H.name)}</th>${m.qs[0].map((x, i) => cell(x, m.qs[1][i])).join('')}</tr>
      <tr><th>${esc(A.short || A.name)}</th>${m.qs[1].map((x, i) => cell(x, m.qs[0][i])).join('')}</tr></tbody></table>
      ${m.ot ? `<p class="mute small center">${m.ot === 'so' ? 'Après tirs au but' : 'Après prolongation'}</p>` : ''}${n ? topPlayers(m, H, A) : ''}`;
  }
  function topPlayers(m, H, A) {
    const b = P().box(m.id);
    if (!b || !b.length) return '';
    const col = (side, T) => {
      const rows = b.filter(r => r[0] === side && r[3] + r[4] > 0).sort((x, y) => (y[3] * 2 + y[4]) - (x[3] * 2 + x[4])).slice(0, 6);
      return `<div class="bx-col"><h4>${esc(T.short || T.name)}</h4>${rows.length ? rows.map(([, pid, min, g, a]) => `<div class="bx-r">
        <img class="ava" src="${esc(P().playerPhoto(pid))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
        <span class="bx-n">${esc(P().playerName(pid) || '?')}<small>${min} min</small></span><b>${g ? `${g} <small>but${g > 1 ? 's' : ''}</small>` : ''}${g && a ? ' · ' : ''}${a ? `${a} <small>passe${a > 1 ? 's' : ''}</small>` : ''}</b></div>`).join('') : '<p class="mute small">Aucun point.</p>'}</div>`;
    };
    return `<div class="bx"><p class="bx-t">Buts et passes</p><div class="bx-g">${col(0, H)}${col(1, A)}</div></div>`;
  }

  // Rang de l'équipe dans son championnat sur une stat (1er = la meilleure), avec la valeur brute en petit.
  function rankTxt(T, f, raw) {
    const v = f(T);
    if (v == null) return '—';
    const all = Object.values((App.hockeyData && App.hockeyData.teams) || {}).filter(t => t.league === T.league && f(t) != null);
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
  function stats(id, before) {
    const all = P().form(id, 200, before), n = all.length, f10 = all.slice(0, 10);
    const avg = (l, f) => (l.length ? l.reduce((s, x) => s + f(x), 0) / l.length : null);
    return { n, w: all.filter(x => x.res === 'V').length, f10: f10.length ? f10.filter(x => x.res === 'V').length / f10.length : null,
      gf: avg(all, x => x.gf), ga: avg(all, x => x.ga), gf10: avg(f10, x => x.gf), ga10: avg(f10, x => x.ga), tot: avg(all, x => x.gf + x.ga) };
  }
  // Total de buts du match (prolongation comprise) en colonnes.
  function totalCols(an, hgt = 130) {
    const items = [[0, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 99]].map(([a, b]) => {
      const p = (a === 0 ? 1 : an.tOver(a - 0.5)) - an.tOver(b + 0.5);
      const lab = a === 0 ? '≤3' : b > 90 ? `${a}+` : String(a);
      return { label: lab, v: p, txt: U.pct(p, 0), tip: `${lab} buts dans le match` };
    });
    return App.charts.cols(items, { h: hgt, label: 'Total de buts' });
  }
  function marginCols(an, H, A, hgt = 130) {
    const bins = [[-99, -3], [-2, -2], [-1, -1], [1, 1], [2, 2], [3, 99]];
    const items = bins.map(([lo, hi]) => {
      const p = an.over(lo - 0.5) - an.over(hi + 0.5), a = Math.min(Math.abs(lo), Math.abs(hi));
      const lab = Math.max(Math.abs(lo), Math.abs(hi)) > 90 ? `${a}+` : String(a);
      return { label: lab, v: p, txt: U.pct(p, 0), cls: lo > 0 ? 'h' : 'a', tip: `${lo > 0 ? nm(H) : nm(A)} gagne de ${lab} but${a > 1 ? 's' : ''}` };
    });
    return `${App.charts.cols(items, { h: hgt, label: 'Écart final' })}<div class="split-k"><span><i class="s-a"></i>${esc(nm(A))} gagne</span><span>${esc(nm(H))} gagne<i class="s-h"></i></span></div>`;
  }

  function analyseTab(m, H, A) {
    const an = K.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const C = App.charts, badge = h().badge;
    const sH = stats(m.home, m.kickoff), sA = stats(m.away, m.kickoff);
    const favH = an.pred['1'] >= an.pred['2'], favT = favH ? H : A;
    const net = t => (t.o != null && t.d != null ? t.o + t.d : null);
    const f2 = v => (v == null ? '—' : U.fmt(v, 2));
    const out = id => P().injuries(id).filter(x => /Absent|Suspendu|Peu probable/.test(x.s));
    return `${pointersBlock(m, H, A)}<div class="bento sim">
      ${h().potmMini(m, H, A)}
      <section class="card pad c3 b-score"><span class="kicker">Favori</span>
        <div class="hero-t">${badge(favT)}${esc(nm(favT))}</div><div class="hero-n">${U.pct(Math.max(an.pred['1'], an.pred['2']), 0)}</div></section>
      <section class="card pad c4 b-xg"><span class="kicker">Buts attendus</span>
        <div class="xg"><b class="h">${U.fmt(an.mu.h, 1)}</b><i>–</i><b class="a">${U.fmt(an.mu.a, 1)}</b></div>
        ${C.split([{ v: an.mu.h, cls: 's-h', label: nm(H), txt: U.fmt(an.mu.h, 1) }, { v: an.mu.a, cls: 's-a', label: nm(A), txt: U.fmt(an.mu.a, 1) }], { thin: true })}
        <div class="split-k"><span>prolongation</span><span><b class="ink">${U.pct(an.tie, 0)}</b></span></div></section>
      <section class="card pad c7"><h3>Écart final</h3>${marginCols(an, H, A, 140)}</section>
      <section class="card pad c5"><h3>Total de buts</h3>${totalCols(an, 140)}</section>
    </div>
    <section class="card pad duels"><div class="vs-head"><span>${badge(H)} ${esc(H.name)}</span><span>${esc(A.name)} ${badge(A)}</span></div>
      <h4 class="duel-h">Niveau</h4>
      ${bar('Note globale', rankTxt(H, net, H.o != null ? sign(net(H)) : ''), rankTxt(A, net, A.o != null ? sign(net(A)) : ''), net(H), net(A), 'Rang dans la ligue (1er = le meilleur). En petit : buts de plus que l’adversaire moyen par match, force des adversaires prise en compte')}
      ${bar('Attaque', rankTxt(H, t => t.o, H.o != null ? sign(H.o) : ''), rankTxt(A, t => t.o, A.o != null ? sign(A.o) : ''), H.o, A.o, 'Rang de l’attaque dans la ligue. En petit : buts marqués au-dessus de la moyenne')}
      ${bar('Défense', rankTxt(H, t => t.d, H.d != null ? sign(H.d) : ''), rankTxt(A, t => t.d, A.d != null ? sign(A.d) : ''), H.d, A.d, 'Rang de la défense dans la ligue. En petit : buts encaissés en moins que la moyenne')}
      <h4 class="duel-h">Saison et forme</h4>
      ${bar('Victoires', `${sH.w}/${sH.n}`, `${sA.w}/${sA.n}`, sH.n ? sH.w / sH.n : null, sA.n ? sA.w / sA.n : null)}
      ${bar('10 derniers', sH.f10 == null ? '—' : U.pct(sH.f10, 0), sA.f10 == null ? '—' : U.pct(sA.f10, 0), sH.f10, sA.f10)}
      ${bar('Buts marqués', f2(sH.gf), f2(sA.gf), sH.gf, sA.gf)}
      ${bar('Buts encaissés', f2(sH.ga), f2(sA.ga), sH.ga == null ? null : 10 - sH.ga, sA.ga == null ? null : 10 - sA.ga)}
      ${bar('Absents', out(m.home).length, out(m.away).length, -out(m.home).length, -out(m.away).length, 'Liste ESPN')}
    </section>
    <p class="note">Score final prolongation et tirs au but compris, comme chez les bookmakers. Buts attendus calés à 60 % sur les cotes DraftKings quand ESPN les donne.</p>`;
  }

  // ---------- Bouton « Activer les cotes joueurs » ----------
  // Les cotes buteur / passe / point coûtent 3 crédits par match : on ne les relève que pour les matchs demandés ici.
  // La demande est notée dans Supabase (table hp_requests) ; le passage suivant du site (environ 1 h) les relève.
  const REQ = 'yb.hpreq';
  const asked = () => { try { return JSON.parse(localStorage.getItem(REQ) || '{}'); } catch { return {}; } };
  function hpButton(m) {
    if (m.hp || P().status(m, Date.now()).s !== 'upcoming') return '';
    const cfg = App.config || {};
    if (!cfg.supabaseUrl || !cfg.supabaseKey) return '';
    const at = asked()[m.id];
    return `<div class="hp-req">${at
      ? `<span class="hp-ok">⏳ Cotes joueurs demandées · elles arrivent au prochain passage du site (environ 1 h)</span>`
      : `<button class="btn hp-btn" type="button" data-hpreq="${esc(m.id)}">🎟 Activer les cotes buteur, passe et point</button><small>3 crédits sur ton quota gratuit · seulement pour ce match</small>`}</div>`;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-hpreq]');
    if (!b) return;
    const id = b.dataset.hpreq, cfg = App.config || {};
    b.disabled = true; b.textContent = 'Envoi…';
    try {
      const r = await fetch(`${cfg.supabaseUrl}/rest/v1/hp_requests`, { method: 'POST',
        headers: { apikey: cfg.supabaseKey, authorization: `Bearer ${cfg.supabaseKey}`, 'content-type': 'application/json', prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({ match_id: id }) });
      if (!r.ok && r.status !== 409) throw new Error(r.status);
      const a = asked(); a[id] = Date.now(); localStorage.setItem(REQ, JSON.stringify(a));
      if (App.toast) App.toast('Cotes joueurs demandées pour ce match');
      App.render();
    } catch (err) { b.disabled = false; b.textContent = 'Échec, réessayer'; }
  });

  // ---------- Pointeurs conseillés (2 par équipe) ----------
  function pointersBlock(m, H, A) {
    if (P().status(m, Date.now()).s === 'ft' || !K.pointers) return '';
    const pt = K.pointers(m);
    if (!pt.h.length && !pt.a.length) return '';
    const card = (p, T, s) => {
      const b = m.hp && App.spots ? App.spots.bookFor(m, `hp:${p.name}`) : null;
      const fair = 1 / p.pP, value = b && b.o * p.pP > 1.03;
      return `<div class="pt-c ${s}">
        <div class="pt-top">${h().avatar({ name: p.name, photo: P().playerPhoto(p.pid) }, T)}<span class="pt-n"><b>${esc(p.name)}</b>${App.usLineups ? App.usLineups.tag(m, p.name, s) : ''}<small>${esc(nm(T))} · au moins 1 point</small></span>
          <span class="pt-p"><b>${U.pct(p.pP, 0)}</b><small>chance</small></span></div>
        <div class="pt-form" title="Points sur ses 5 derniers matchs (le plus récent à gauche)">${p.g.slice(0, 5).map(x => { const v = x.gl + x.as; return `<i class="${v ? 'y' : 'n'}">${v}</i>`; }).join('')}<span>5 derniers</span></div>
        <ul class="pt-why">${p.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
        <div class="pt-odds"><span>Cote juste <b>${U.fmt(fair)}</b></span><span>Joue-le dès <b>${U.fmt(fair * 1.05)}</b></span>
          ${b ? `<span class="${value ? 'good' : 'mute'}">${esc(b.book.name)} <b>${U.fmt(b.o)}</b>${value ? ' ✓' : ''}</span>` : '<span class="mute">cote non relevée</span>'}</div>
      </div>`;
    };
    return `<section class="card pad pt"><div class="sim-head"><h3>🎯 Pointeurs conseillés</h3><span class="tag">2 par équipe · forme + adversaire</span></div>${hpButton(m)}
      <div class="pt-grid">${pt.h.map(p => card(p, H, 'h')).join('')}${pt.a.map(p => card(p, A, 'a')).join('')}</div>
      <p class="sp-note">« Pointer » = au moins un but ou une passe décisive. Chance tirée de sa saison, ajustée aux buts attendus de son équipe, à sa forme sur 5 matchs et à ses matchs contre cet adversaire. Joue-le seulement si ton bookmaker paie au moins « Joue-le dès ».</p></section>`;
  }

  // ---------- Onglet « Buts et joueurs » ----------
  function scoreTab(m, H, A) {
    const an = K.analyse(m);
    if (!an.pred) return h().empty('Pas encore assez de matchs joués pour juger ces équipes.');
    const sc = P().score(m), badge = h().badge;
    const lineRow = (label, p, ok) => `<tr class="${p >= 0.6 && p <= 0.85 ? 'good' : ''}"><th scope="row">${label}${ok != null ? ` <i class="mc-ok ${ok ? 'y' : 'n'}">${ok ? '✓' : '✗'}</i>` : ''}</th>
      <td><span class="ptsb"><i><u style="width:${(p * 100).toFixed(1)}%"></u></i><b>${U.pct(p, 0)}</b></span></td><td>${p > 0.02 ? U.fmt(1 / p) : '—'}</td><td><b>${p > 0.02 ? U.fmt(1.05 / p) : '—'}</b></td></tr>`;
    const head = `<thead><tr><th>Pari</th><th>Chance</th><th>Cote juste</th><th title="Joue le pari seulement si ton bookmaker paie au moins cette cote">À viser</th></tr></thead>`;
    const tbl = rows => `<div class="scroll"><table class="tbl small bk-lines">${head}<tbody>${rows.join('')}</tbody></table></div>`;
    const tot = sc ? sc.h + sc.a : null, mg = sc ? sc.h - sc.a : null;
    const totals = [4.5, 5.5, 6.5, 7.5].flatMap(t => [lineRow(`Plus de ${U.fmt(t, 1)} buts`, an.tOver(t), tot != null ? tot > t : null), lineRow(`Moins de ${U.fmt(t, 1)} buts`, 1 - an.tOver(t), tot != null ? tot < t : null)]);
    const hc = [lineRow(`${esc(nm(H))} −1,5`, an.over(1.5), mg != null ? mg > 1.5 : null), lineRow(`${esc(nm(H))} +1,5`, an.over(-1.5), mg != null ? mg > -1.5 : null),
      lineRow(`${esc(nm(A))} −1,5`, 1 - an.over(-1.5), mg != null ? -mg > 1.5 : null), lineRow(`${esc(nm(A))} +1,5`, 1 - an.over(1.5), mg != null ? -mg > -1.5 : null)];
    const pl = K.players(m);
    // Chance du joueur, puis la cote du bookmaker si on l'a (en vert si elle paie plus que la cote juste), sinon la cote juste.
    const cell = (p, k, pr) => {
      const b = m.hp && App.spots ? App.spots.bookFor(m, `h${k}:${p.name}`) : null;
      return `<td><b>${U.pct(pr, 0)}</b>${b ? `<small class="${b.o * pr > 1.03 ? 'good' : 'mute'}" title="${esc(b.book.name)} (cote ramenée à un bookmaker français)"> cote ${U.fmt(b.o)}</small>` : `<small class="mute"> ${U.fmt(1 / pr)}</small>`}</td>`;
    };
    const pTbl = (T, list) => `<section class="card pad c6"><div class="sim-head"><h3>${badge(T)} ${esc(nm(T))}</h3><span class="tag">10 derniers matchs</span></div>
      ${list.length ? `<div class="scroll"><table class="tbl small hk-pl"><thead><tr><th>Joueur</th><th title="Buts / passes / points sur ses 10 derniers matchs">B · P · Pts</th><th>Marque</th><th>Passe</th><th>Point</th></tr></thead><tbody>
      ${list.slice(0, 9).map(p => `<tr><th scope="row"><span class="hk-pn">${h().avatar({ name: p.name, photo: P().playerPhoto(p.pid) }, T)}<span>${esc(p.name)}</span></span></th><td class="mute">${p.g10} · ${p.a10} · ${p.p10}</td>
        ${cell(p, 'g', p.pG)}${cell(p, 'a', p.pA)}${cell(p, 'p', p.pP)}</tr>`).join('')}
      </tbody></table></div>` : '<p class="mute small">Pas assez de feuilles de match pour cette équipe.</p>'}</section>`;
    const pb = pointersBlock(m, H, A);
    return `${pb || hpButton(m)}<p class="note">Chance de chaque pari et sa cote juste (1 ÷ la chance). Joue seulement si ton bookmaker paie au moins la cote « À viser ». Lignes en vert : 60 % ou plus.</p>
    <div class="bento">
      <section class="card pad c6"><div class="sim-head"><h3>Total de buts</h3><span class="tag">prévu ${U.fmt(an.total, 1)}</span></div>${tbl(totals)}</section>
      <section class="card pad c6"><div class="sim-head"><h3>Handicaps (puck line)</h3><span class="tag">écart prévu ${sign(an.margin)}</span></div>${tbl(hc)}</section>
      ${pTbl(H, pl.h)}${pTbl(A, pl.a)}
    </div>
    <p class="note">Joueurs : buts et passes de leurs matchs de la saison (les 10 derniers comptent plus), ajustés aux buts attendus de leur équipe dans ce match. À côté de chaque chance : la cote du bookmaker quand on l'a (en vert si elle paie plus que la chance ne vaut), sinon la cote juste.</p>`;
  }

  function table(rows, highlight) {
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">J</th><th class="r">V</th><th class="r">D</th><th class="r" title="Défaites en prolongation ou aux tirs au but">DP</th><th class="r"><b>Pts</b></th><th class="r hm">Buts+</th><th class="r hm">Buts−</th><th class="r">Diff</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}${i === 7 ? ' cut' : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${h().badge(x.team)} ${h().teamLink(x.team)} ${h().favBtn(x.team)}</span></td>
        <td class="r">${x.p}</td><td class="r">${x.w}</td><td class="r">${x.l}</td><td class="r mute">${x.otl}</td><td class="r"><b>${x.pts}</b></td>
        <td class="r hm">${x.gf}</td><td class="r hm">${x.ga}</td><td class="r">${x.gf - x.ga > 0 ? '+' : ''}${x.gf - x.ga}</td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span></td></tr>`).join('')}
      </tbody></table></div></section>`;
  }
  function standingsTable(leagueId, highlight = []) {
    const rows = P().standings(leagueId);
    if (!rows.length) return h().empty('Pas encore de classement.');
    return ['est', 'ouest'].map(c => `<h3 class="h2">${P().CONF[c]}</h3>` + table(rows.filter(x => x.team.conf === c), highlight)).join('');
  }
  function classements(el) {
    el.innerHTML = `<h1>Classements</h1><h2 class="h2 league-title">${h().lgIcon(P().league('nhl'))} NHL</h2>` + standingsTable('nhl') +
      `<p class="note">2 points la victoire, 1 point la défaite en prolongation ou aux tirs au but (DP). Trait : les 8 premiers de chaque conférence vont en playoffs (en gros).</p>`;
  }

  K.views = { headEvents, analyseTab, standingsTable, classements, extraTabs: { score: scoreTab } };
})();
