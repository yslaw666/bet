// « Mes paris » : les paris que tu as vraiment joués (bouton « J'ai joué »), suivis en direct puis réglés tout seuls.
(() => {
  const U = App.util, esc = U.esc;
  const h = () => App.views.h;
  const ICON = Object.fromEntries(App.sportList.map(s => [s.id, s.icon]));

  // Exécute fn avec le sport du pari actif (les fonctions de règlement lisent le sport affiché).
  function withSport(sid, fn) {
    const prev = App.sportId;
    if (prev !== sid) App.setSport(sid, false);
    try { return fn(App.sport().provider); } finally { if (prev !== sid) App.setSport(prev, false); }
  }

  // Où en est le pari en ce moment : texte, part remplie de la jauge, état (ok = gagné, ko = perdu, on = passerait, off = ne passerait pas).
  function progress(b, P, m, now) {
    const st = P.status(m, now).s;
    const sc = P.score(m, now);
    if (st === 'upcoming' || !sc) return { st, txt: 'Pas commencé', frac: 0, k: 'wait' };
    const s = b.spot, t = sc.h + sc.a, fin = st === 'ft';
    const tries = m.tries || null;
    let line = null, v = null, over = true;
    const goals = { o15: 1.5, o25: 2.5, o35: 3.5 }[s.id];
    if (goals) { line = goals; v = t; }
    if (s.id === 'u25') { line = 2.5; v = t; over = false; }
    const nm = /^n:(t|h|a|m|th|ta)([<>])(-?[\d.]+)$/.exec(s.id);
    if (nm) { v = { t, h: sc.h, a: sc.a, m: sc.h - sc.a, th: tries && tries.h, ta: tries && tries.a }[nm[1]]; line = +nm[3]; over = nm[2] === '>'; if (nm[1] === 'm') line = null; }
    const unit = App.sports[b.sid] && App.sports[b.sid].unit || (b.sid === 'basket' ? 'points' : 'buts');
    let res = fin ? withSport(b.sid, () => App.spots.judge(s, sc, App.spots.scoredOf(m), m)) : null;
    if (line != null && v != null) {
      const need = Math.floor(line) + 1;
      if (over) {
        if (v >= need) return { st, txt: `${v} ${unit} : c'est passé ✓`, frac: 1, k: 'ok' };
        if (fin) return { st, txt: `${v} sur ${need} ${unit}`, frac: v / need, k: 'ko' };
        return { st, txt: `${v} sur ${need} ${unit} · encore ${need - v}`, frac: v / need, k: 'on2' };
      }
      const max = Math.ceil(line) - 1;
      if (v > max) return { st, txt: `${v} ${unit} : trop, c'est perdu`, frac: 1, k: 'ko' };
      if (fin) return { st, txt: `${v} ${unit}, max ${max} ✓`, frac: v / Math.max(1, max), k: 'ok' };
      return { st, txt: `${v} ${unit} · encore ${max - v} de marge`, frac: v / Math.max(1, max), k: 'on' };
    }
    if (s.id === 'btts' && !fin) {
      const n = (sc.h > 0) + (sc.a > 0);
      return n === 2 ? { st, txt: 'Les deux ont marqué ✓', frac: 1, k: 'ok' } : { st, txt: `${n} équipe sur 2 a marqué`, frac: n / 2, k: 'on2' };
    }
    if (fin) return res == null ? { st, txt: 'Résultat en attente', frac: 0, k: 'wait' } : { st, txt: res ? 'Passé ✓' : 'Pas passé', frac: 1, k: res ? 'ok' : 'ko' };
    // En cours, pour les autres paris : est-ce qu'il passerait si le match s'arrêtait maintenant ?
    const now2 = withSport(b.sid, () => App.spots.judge(s, sc, App.spots.scoredOf(m), m));
    if (now2 == null) return { st, txt: 'En cours', frac: .5, k: 'on2' };
    return { st, txt: now2 ? 'Passerait si ça s’arrêtait maintenant' : 'Ne passerait pas pour l’instant', frac: now2 ? 1 : .2, k: now2 ? 'on' : 'off' };
  }

  // Règle les paris finis (gagné / perdu) avec le vrai résultat.
  function settle(now) {
    for (const b of App.store.bets()) {
      if (b.status !== 'pending' || !b.spot || !b.sid || !App.sports[b.sid]) continue;
      const P = App.sports[b.sid].provider, m = P && P.match && P.match(b.matchId);
      if (!m || P.status(m, now).s !== 'ft') continue;
      const p = progress(b, P, m, now);
      if (p.k === 'ok' || p.k === 'ko') {
        const sc = P.score(m, now);
        App.store.updateBet(b.id, { status: p.k === 'ok' ? 'won' : 'lost', settledAt: now, score: sc ? `${sc.h}-${sc.a}` : undefined });
      }
    }
  }

  const profit = b => b.status === 'won' ? b.stake * (b.odds - 1) : b.status === 'lost' ? -b.stake : 0;

  // ---------- Fenêtre « J'ai joué » ----------
  App.playBet = x => {
    const set = App.store.settings(), bank = set.bankroll || 100;
    const pct = x.stake ? x.stake : 1;
    const odds = x.odds || x.f;
    let dlg = document.getElementById('play-dlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'play-dlg'; document.body.appendChild(dlg); }
    dlg.innerHTML = `<form method="dialog" class="pd-f">
      <span class="pd-k">${ICON[x.sid] || ''} J'ai joué ce pari</span>
      <b class="pd-l">${esc(x.label)}</b><small class="pd-m">${esc(x.match)}</small>
      <div class="pd-g"><label>Ma cote<input name="odds" inputmode="decimal" value="${esc(U.fmt(odds))}" required></label>
        <label>Ma mise (€)<input name="stake" inputmode="decimal" value="${esc(U.fmt(Math.max(1, Math.round(bank * pct / 100 * 2) / 2)))}" required></label></div>
      <p class="pd-n">Mise conseillée : ${pct} % de ta bankroll (${U.money(bank)}, à changer dans Réglages).${x.f ? ` Ta cote doit être d'au moins <b>${U.fmt(x.f)}</b>.` : ''}</p>
      <p class="pd-w" hidden></p>
      <div class="pd-b"><button value="cancel" type="button" class="pd-c">Annuler</button><button value="ok" class="pd-ok">Enregistrer</button></div></form>`;
    const f = dlg.querySelector('form'), warn = dlg.querySelector('.pd-w');
    const check = () => { const o = U.num(f.odds.value); warn.hidden = !(x.f && o && o < x.f); warn.textContent = `Attention : ${U.fmt(o || 0)} est sous la cote où le pari devient rentable (${U.fmt(x.f)}).`; };
    f.odds.addEventListener('input', check);
    dlg.querySelector('.pd-c').onclick = () => dlg.close();
    f.onsubmit = e => {
      e.preventDefault();
      const o = U.num(f.odds.value), st = U.num(f.stake.value);
      if (!o || o <= 1 || !st || st <= 0) { App.toast('Cote ou mise invalide.'); return; }
      App.store.addBet({ sid: x.sid, matchId: x.matchId, spot: x.spot, match: x.match, pick: x.label, odds: o, stake: st, kickoff: x.kickoff, fair: x.f, p: x.p });
      dlg.close();
      App.toast(`Ajouté à Mes paris : ${x.label} à ${U.fmt(o)} · ${U.money(st)}`);
      if (App.updateBetCount) App.updateBetCount();
    };
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    setTimeout(() => f.stake.focus(), 50);
  };

  // ---------- Page « Mes paris » ----------
  App.views.paris = el => {
    const now = Date.now();
    settle(now);
    const bets = App.store.bets();
    const rows = bets.map(b => {
      const S = b.sid && App.sports[b.sid], P = S && S.provider, m = P && P.match && b.matchId ? P.match(b.matchId) : null;
      const pr = m && b.spot && b.status === 'pending' ? progress(b, P, m, now) : null;
      return { b, P, m, pr, st: m ? P.status(m, now).s : null };
    });
    const live = rows.filter(r => r.b.status === 'pending' && r.m && ['live', 'ht'].includes(r.st));
    const up = rows.filter(r => r.b.status === 'pending' && !live.includes(r)).sort((a, b) => (a.b.kickoff || 0) - (b.b.kickoff || 0));
    const done = rows.filter(r => r.b.status !== 'pending');
    const settled = done.filter(r => r.b.status === 'won' || r.b.status === 'lost').map(r => r.b);
    const staked = settled.reduce((s, b) => s + b.stake, 0), pnl = bets.reduce((s, b) => s + profit(b), 0);
    const won = settled.filter(b => b.status === 'won').length;
    const engaged = up.concat(live).reduce((s, r) => s + r.b.stake, 0);
    const potential = up.concat(live).reduce((s, r) => s + r.b.stake * r.b.odds, 0);

    // Courbe des gains cumulés.
    const seq = settled.slice().sort((a, b) => (a.settledAt || a.created) - (b.settledAt || b.created));
    const cum = seq.reduce((acc, b) => (acc.push(acc[acc.length - 1] + profit(b)), acc), [0]);

    const card = r => {
      const { b, m, pr } = r, S = b.sid && App.sports[b.sid], P = S && S.provider;
      const H = m && P.team(m.home), A = m && P.team(m.away), sc = m ? P.score(m, now) : null;
      const g = profit(b), gain = b.stake * b.odds;
      const stTag = b.status === 'won' ? `<span class="mb-st ok">Gagné ${U.signedMoney(g)}</span>` : b.status === 'lost' ? `<span class="mb-st ko">Perdu ${U.signedMoney(g)}</span>`
        : b.status === 'void' ? '<span class="mb-st">Remboursé</span>' : r.st === 'live' || r.st === 'ht' ? '<span class="mb-st lv">En direct</span>'
        : b.kickoff && b.kickoff > now ? `<span class="mb-st">dans <b data-until="${b.kickoff}"></b></span>` : '<span class="mb-st">En attente</span>';
      return `<div class="mb ${b.status}${pr ? ' k-' + pr.k : ''}" data-id="${esc(b.id)}">
        <span class="mb-ic">${ICON[b.sid] || '🎟'}</span>
        <div class="mb-c">
          <span class="mb-vs">${m ? `${h().badge(H)}<span>${esc(H.nick || H.name)}</span>${sc ? `<b>${sc.h} - ${sc.a}</b>` : '<i>–</i>'}<span>${esc(A.nick || A.name)}</span>${h().badge(A)}` : esc(b.match)}</span>
          <b class="mb-p">${esc(b.pick)}</b>
          ${pr && pr.st !== 'upcoming' ? `<span class="mb-g"><i style="width:${Math.round(Math.min(1, Math.max(0, pr.frac)) * 100)}%"></i></span><small class="mb-t">${esc(pr.txt)}</small>` : ''}
        </div>
        <div class="mb-r">${stTag}<span class="mb-o"><small>${U.fmt(b.odds)} × ${U.money(b.stake)}</small><b>${b.status === 'pending' ? U.money(gain) : b.status === 'won' ? U.money(gain) : U.money(0)}</b></span>
          ${b.spot ? '' : `<select class="mb-sel" aria-label="Résultat"><option value="pending"${b.status === 'pending' ? ' selected' : ''}>En cours</option><option value="won"${b.status === 'won' ? ' selected' : ''}>Gagné</option><option value="lost"${b.status === 'lost' ? ' selected' : ''}>Perdu</option><option value="void"${b.status === 'void' ? ' selected' : ''}>Remboursé</option></select>`}
          <button type="button" class="mb-x" aria-label="Supprimer ce pari">✕</button></div>
        ${m ? `<a class="mb-a" href="#/match/${esc(m.id)}" aria-label="Voir le match"></a>` : ''}</div>`;
    };
    const sec = (t, list, sub) => list.length ? `<div class="sec-h"><h2>${t}</h2><span>${sub}</span></div><div class="mb-list">${list.map(card).join('')}</div>` : '';

    el.innerHTML = `<section class="stad mp-h"><div class="sd-scene" aria-hidden="true"><div class="sd-floor"><i class="sd-surf"></i></div><i class="sd-beam b1"></i><i class="sd-beam b2"></i></div>
      <div class="sd-in"><div class="sd-l"><span class="sd-eyebrow">Ton suivi</span><h1 class="sd-title">Mes<br>paris</h1>
        <div class="mp-pnl ${pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''}"><small>Bénéfice</small><b>${U.signedMoney(pnl)}</b><em>${staked ? `${U.signedPct(pnl / staked, 0)} de rendement · ${U.money(staked)} misés` : 'aucun pari réglé pour l’instant'}</em></div></div>
      <div class="sd-r"><div class="sd-stats"><span><b>${settled.length ? U.pct(won / settled.length, 0) : '–'}</b><small>réussite (${won}/${settled.length})</small></span><span class="${live.length ? 'lv' : ''}"><b>${live.length}</b><small>en direct</small></span><span><b>${up.length}</b><small>à venir</small></span></div>
        <div class="sd-next"><small>En jeu</small><b>${U.money(engaged)}</b><span>gain possible ${U.money(potential)}</span></div></div></div></section>
      ${cum.length > 2 ? `<section class="card pad"><div class="sim-head"><h3>Mes gains</h3><span class="tag">cumulés, pari après pari</span></div>${App.charts.lines([{ pts: cum, color: pnl >= 0 ? '#2fd27a' : '#e5484d', label: 'Bénéfice', tipLabel: 'Bénéfice' }], { h: 170, area: 1, fmt: 'money', xname: 'Pari', xlabels: [[0, 'début'], [cum.length - 1, 'dernier']], label: 'Gains cumulés' })}</section>` : ''}
      ${!bets.length ? `<section class="card pad mp-empty"><h2>Aucun pari pour l'instant</h2><p>Sur <a href="#/jour">Quoi jouer</a>, appuie sur <b>J'ai joué</b> sous un pari : il arrive ici, se suit en direct pendant le match et se règle tout seul à la fin.</p></section>` : ''}
      ${sec('🔴 En direct', live, 'mis à jour toutes les 30 s')}${sec('À venir', up, 'dans l’ordre des matchs')}${sec('Terminés', done, `${won} gagné${won > 1 ? 's' : ''} sur ${settled.length}`)}
      <details class="card pad mp-add"><summary>➕ Ajouter un pari joué ailleurs</summary>
        <form id="mpf" class="mp-fg"><label>Match<input name="match" required placeholder="Lens – Lille"></label><label>Pari<input name="pick" required placeholder="Victoire Lens"></label>
          <label>Cote<input name="odds" required inputmode="decimal" placeholder="2,10"></label><label>Mise (€)<input name="stake" required inputmode="decimal" placeholder="5"></label><button class="btn" type="submit">Ajouter</button></form>
        <p class="note">Ces paris-là ne se règlent pas tout seuls : choisis Gagné ou Perdu quand le match est fini.</p></details>
      <p class="note">Tes paris restent dans ce navigateur${App.cloud ? ' (et dans ton compte si tu es connecté)' : ''}. Ne mise que ce que tu peux perdre.</p>`;

    const f = el.querySelector('#mpf');
    f.addEventListener('submit', e => {
      e.preventDefault();
      const o = U.num(f.odds.value), st = U.num(f.stake.value);
      if (!o || o <= 1 || !st || st <= 0) { App.toast('Cote ou mise invalide.'); return; }
      App.store.addBet({ match: f.match.value.trim(), pick: f.pick.value.trim(), odds: o, stake: st });
      App.render();
    });
    el.querySelectorAll('.mb').forEach(c => {
      const id = c.dataset.id;
      c.querySelector('.mb-x').addEventListener('click', () => { if (confirm('Supprimer ce pari ?')) { App.store.removeBet(id); App.render(); } });
      const sel = c.querySelector('.mb-sel');
      if (sel) sel.addEventListener('change', () => { App.store.updateBet(id, { status: sel.value, settledAt: Date.now() }); App.render(); });
    });
  };
  App.myBets = { settle, progress };
})();
