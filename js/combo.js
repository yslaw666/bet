// Page « Combiné » : choisis plusieurs paris sur des matchs différents ; le site calcule la vraie chance
// que tout passe et la compare à la cote combinée de tes bookmakers.
(() => {
  const U = App.util, esc = U.esc;
  const S = () => App.sport();
  const P = () => S().provider;
  const h = () => App.views.h;
  const MAX_LEGS = 8;
  const PICKS = ['1', 'X', '2', 'O25', 'U25', 'BTTS_Y', 'BTTS_N'];

  const open = m => m.odds && P().status(m).s === 'upcoming';

  // Sélections encore jouables, avec leur analyse.
  function legs() {
    const out = [];
    for (const c of App.store.combo()) {
      const m = P().match(c.matchId);
      if (!m || !open(m)) continue;
      const row = S().analyse(m).rows.find(x => x.mk.k === c.k);
      if (row) out.push({ m, k: c.k, row });
    }
    return out;
  }

  // Cote du combiné chez un même bookmaker (on ne peut pas mélanger les bookmakers dans un combiné).
  function bestBook(ls) {
    let best = null;
    for (const b of P().books) {
      if (!S().myBooks().has(b.id)) continue;
      let o = 1;
      const each = [];
      for (const l of ls) {
        const x = l.m.odds[b.id] && l.m.odds[b.id][l.k];
        if (!x) { o = 0; break; }
        const n = S().netOdds(b, x);
        each.push(n);
        o *= n;
      }
      if (o > 1 && (!best || o > best.o)) best = { book: b, o: Math.round(o * 100) / 100, each };
    }
    return best;
  }

  function summary(ls) {
    if (!ls.length) {
      return `<section class="card pad combo-sum empty-sum"><h3>Ton combiné</h3>
        <p class="mute">Choisis un pari sur 2 à ${MAX_LEGS} matchs ci-dessous (un seul par match).</p></section>`;
    }
    const p = ls.reduce((s, l) => s * l.row.p, 1);
    const bb = bestBook(ls);
    const set = App.store.settings();
    const value = bb ? p * bb.o - 1 : null;
    const stake = bb ? Math.round(Math.min(App.model.kelly(p, bb.o) * set.kelly, set.maxStake / 100) * set.bankroll * 100) / 100 : 0;
    const one = p > 0 ? Math.round(1 / p) : 0;
    return `<section class="card pad combo-sum">
      <div class="sim-head"><h3>Ton combiné · ${ls.length} sélection${ls.length > 1 ? 's' : ''}</h3>
        <button class="btn ghost2 sm" type="button" data-combo-clear>Tout retirer</button></div>
      <ul class="legs big">${ls.map((l, i) => `<li><span><b>${esc(l.row.label)}</b><small class="mute">${esc(P().team(l.m.home).name)} – ${esc(P().team(l.m.away).name)} · ${esc(U.dayTime(l.m.kickoff))}</small></span>
        <span class="r">${U.pct(l.row.p, 0)}${bb ? ` · <b>${U.fmt(bb.each[i])}</b>` : ''}</span>
        <button class="x" type="button" data-pick="${esc(l.m.id)}|${l.k}" aria-label="Retirer ${esc(l.row.label)}">✕</button></li>`).join('')}</ul>
      <div class="verdict">
        <div><small>Chance que tout passe</small><b>${U.pct(p, p < 0.1 ? 1 : 0)}</b><span>environ 1 fois sur ${one.toLocaleString('fr-FR')} · cote juste ${U.fmt(1 / p)}</span></div>
        <div><small>Cote combinée${bb ? ` chez ${esc(bb.book.name)}` : ''}</small><b>${bb ? U.fmt(bb.o) : '–'}</b>
          <span>${bb ? `valeur <b class="${value >= set.threshold / 100 ? 'good' : value < 0 ? 'bad' : ''}">${U.signedPct(value)}</b>${stake > 0 ? ` · mise conseillée ${U.money(stake)}` : ''}`
            : 'Aucun de tes bookmakers ne cote toutes ces sélections.'}</span></div>
      </div>
      ${ls.length >= 2 && bb ? `<button class="btn" type="button" data-combo-add>Ajouter à Mes paris</button>` : ''}
      <p class="note">La chance que tout passe multiplie nos probabilités de chaque sélection (les matchs sont indépendants).
      Attention : chaque sélection ajoute la marge du bookmaker. Un combiné de paris sans valeur perd encore plus vite qu'un pari simple.</p>
    </section>`;
  }

  App.views.combine = (el, r) => {
    const lg = r.q.l || '';
    const now = Date.now();
    const ls = legs();
    const chosen = new Map(ls.map(l => [l.m.id, l.k]));
    const th = App.store.settings().threshold / 100;
    const limit = now + 4 * 864e5;
    const ms = P().matches().filter(m => open(m) && m.kickoff < limit && (!lg || m.league === lg)).sort((a, b) => a.kickoff - b.kickoff);
    let html = `<h1>Combiné</h1>
      <p class="sub">Assemble ton combiné et vois sa vraie chance de passer, comparée à la cote proposée.</p>` + summary(ls);
    html += h().leagueChips(lg, id => h().link('/combine', { l: id }));
    let day = '';
    let body = '';
    for (const m of ms) {
      const dk = U.dayKey(m.kickoff);
      if (dk !== day) { if (day) body += '</section>'; day = dk; body += `<section class="card league"><h2>${esc(U.dayLabel(dk))}</h2>`; }
      const an = S().analyse(m);
      const L = P().league(m.league);
      body += `<div class="crow2"><a class="cm" href="${h().link('/match/' + m.id)}">
          <span class="mute small">${U.time(m.kickoff)} · ${h().lgIcon(L)} ${esc(L.name)}</span>
          <span class="cteams">${h().badge(P().team(m.home))}${esc(P().team(m.home).name)} – ${h().badge(P().team(m.away))}${esc(P().team(m.away).name)}</span></a>
        <div class="picks">${PICKS.map(k => {
          const x = an.rows.find(y => y.mk.k === k);
          if (!x || !x.best) return '';
          const on = chosen.get(m.id) === k;
          return `<button type="button" class="pick${on ? ' on' : ''}${x.value >= th && !x.doubt ? ' good' : ''}" data-pick="${esc(m.id)}|${k}"
            aria-pressed="${on}" title="${esc(x.label)} · proba ${U.pct(x.p, 0)}"><small>${esc(x.mk.short)}</small>${U.fmt(x.best.o)}</button>`;
        }).join('')}</div></div>`;
    }
    if (day) body += '</section>';
    html += body || h().empty('Aucun match avec des cotes dans les 4 prochains jours.');
    html += `<p class="note">1 = victoire domicile, X = nul, 2 = victoire extérieur, +2,5 / −2,5 = plus ou moins de 2,5 buts, LDM = les deux marquent.
      En vert : value bet chez tes bookmakers.</p>`;
    el.innerHTML = html;
  };

  // Clics : choisir / retirer une sélection, vider, enregistrer le combiné.
  document.addEventListener('click', e => {
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      e.preventDefault();
      const [matchId, k] = pk.dataset.pick.split('|');
      let list = App.store.combo().slice();
      const i = list.findIndex(c => c.matchId === matchId);
      if (i >= 0 && list[i].k === k) list.splice(i, 1);
      else if (i >= 0) list[i] = { matchId, k };
      else if (legs().length >= MAX_LEGS) { App.toast(`${MAX_LEGS} sélections au maximum.`); return; }
      else list.push({ matchId, k });
      App.store.setCombo(list);
      App.render();
      return;
    }
    if (e.target.closest('[data-combo-clear]')) { App.store.setCombo([]); App.render(); return; }
    if (e.target.closest('[data-combo-add]')) {
      const ls = legs(), bb = bestBook(ls);
      if (ls.length < 2 || !bb) return;
      const p = ls.reduce((s, l) => s * l.row.p, 1);
      const set = App.store.settings();
      const stake = Math.round(Math.min(App.model.kelly(p, bb.o) * set.kelly, set.maxStake / 100) * set.bankroll * 100) / 100;
      App.store.addBet({
        demo: !!P().demo, match: `Combiné ${ls.length} matchs`, pick: `Combiné ${ls.length} sélections`,
        odds: bb.o, book: bb.book.name, stake: stake > 0 ? stake : 1,
        legs: ls.map((l, i) => ({ matchId: l.m.id, market: l.k, odds: bb.each[i], pick: l.row.label,
          match: `${P().team(l.m.home).name} – ${P().team(l.m.away).name}` })),
      });
      App.store.setCombo([]);
      App.toast(`Combiné ajouté à Mes paris, cote ${U.fmt(bb.o)}`);
      App.render();
    }
  });
})();
