// Page « Paris du jour » : le pari du match de chaque rencontre, tous sports confondus.
// D'abord ceux qu'un bookmaker paie plus cher qu'ils ne valent (triés par valeur), puis ceux choisis
// sur les stats seules (triés par chance), à jouer seulement à partir de leur cote à viser.
(() => {
  const U = App.util, esc = U.esc;
  const h = () => App.views.h;
  const C = () => App.charts;
  const DAY = 864e5;
  const ICON = Object.fromEntries(App.sportList.map(s => [s.id, s.icon]));
  const NAME = Object.fromEntries(App.sportList.map(s => [s.id, s.name]));
  const same = (a, b) => (App.spots ? App.spots.samePlayer(a, b) : a === b);

  // Photo d'un joueur (buteur, marqueur d'essais, joueur NBA) quand on l'a.
  function photoOf(sid, SP, m, side, name) {
    const teamId = side === 'a' ? m.away : m.home;
    try {
      if (sid === 'football' || sid === 'rugby') {
        const x = SP.scorersFor && SP.scorersFor(teamId, sid === 'rugby' ? m : undefined);
        const p = x && x.list.find(q => same(q.name, name));
        return p && p.photo ? p.photo : null;
      }
      if (sid === 'basket') {
        const pn = (App.basketData && App.basketData.pn) || {};
        const pid = Object.keys(pn).find(k => same(pn[k], name));
        return pid && SP.playerPhoto ? SP.playerPhoto(pid) : null;
      }
    } catch (e) { /* pas de photo */ }
    return null;
  }

  // Tous les paris du match enregistrés pour les matchs à venir (ou en cours) dans la fenêtre choisie.
  function picks(from, to, now) {
    const out = [];
    for (const s of App.sportList) {
      const sp = App.sports[s.id];
      const SP = sp && sp.provider;
      if (!SP || SP.demo || !SP.pred) continue;
      for (const m of SP.matches()) {
        if (m.kickoff < from || m.kickoff >= to) continue;
        const st = SP.status(m, now).s;
        if (st !== 'upcoming' && st !== 'live') continue;
        const rec = SP.pred(m.id);
        const t = rec && rec.sp ? rec.sp.find(x => x.top) || rec.sp.find(x => x.w) : null;
        if (!t || t.p == null) continue;
        const H = SP.team(m.home), A = SP.team(m.away);
        const player = /^(sc|tr|pp):/.test(t.id) ? t.id.slice(3).split('>')[0] : null;
        out.push({
          sid: s.id, SP, m, st, H, A, t, player,
          L: SP.league ? SP.league(m.league) : null,
          value: t.o ? t.p * t.o - 1 : null,
          photo: player ? photoOf(s.id, SP, m, t.s, player) : null,
        });
      }
    }
    return out;
  }

  function card(x) {
    const { t, m, H, A, L } = x;
    const T = t.s === 'a' ? A : t.s === 'h' ? H : null;
    const who = x.player ? h().avatar({ name: x.player, photo: x.photo }, T || H) : T ? h().badge(T) : `<span class="pj-ic" aria-hidden="true">${ICON[x.sid]}</span>`;
    const priced = t.o && x.value != null;
    const when = x.st === 'live' ? '<span class="tag live">en cours</span>' : `<span class="pj-ko">${U.dayKey(m.kickoff) === U.dayKey(Date.now()) ? '' : esc(U.dayLabel(U.dayKey(m.kickoff))) + ' · '}${esc(U.time(m.kickoff))}</span>`;
    return `<a class="card pj${priced ? ' priced' : ''}${t.top ? '' : ' watch'}" href="${h().link('/match/' + m.id, { t: 'ia' })}">
      <div class="pj-top"><span class="pj-sp">${ICON[x.sid]} ${esc(L ? L.name : NAME[x.sid])}</span>${when}</div>
      <div class="pj-vs">${h().badge(H)}<span>${esc(H.nick || H.name)}</span><i>–</i><span>${esc(A.nick || A.name)}</span>${h().badge(A)}</div>
      <div class="pj-pick">${who}<b>${esc(t.l)}</b></div>
      ${C().meter(t.p, { label: `Chance ${U.pct(t.p, 0)}` })}
      <div class="pj-n">
        <span><small>Chance</small><b>${U.pct(t.p, 0)}</b></span>
        <span><small>Cote juste</small><b>${U.fmt(1 / t.p)}</b></span>
        ${priced ? `<span class="hl"><small>${esc(t.b)}</small><b>${U.fmt(t.o)}</b><em>${U.signedPct(x.value, 0)}</em></span>`
          : `<span class="hl soft"><small>${t.top ? 'À partir de' : 'Rentable dès'}</small><b>${U.fmt(t.f)}</b></span>`}
      </div>
      ${!priced && t.e ? `<p class="pj-est">Cote probable chez un bookmaker français : <b>≈ ${U.fmt(t.e)}</b>. Joue-le seulement si tu trouves ${U.fmt(t.f)} ou plus.</p>` : ''}
    </a>`;
  }

  App.views.jour = (el, r = { q: {} }) => {
    const now = Date.now();
    const d = r.q.d || '0', sf = r.q.s || '';
    const today = +U.startOfDay(new Date());
    const win = { 0: [now - 3 * 3600e3, today + DAY], 1: [today + DAY, today + 2 * DAY], 3: [now - 3 * 3600e3, today + 3 * DAY] }[d] || [now, today + DAY];
    const all = picks(win[0], win[1], now);
    const list = all.filter(x => !sf || x.sid === sf);
    const priced = list.filter(x => x.t.top && x.t.o).sort((a, b) => b.value - a.value);
    const stats = list.filter(x => x.t.top && !x.t.o).sort((a, b) => b.t.p - a.t.p);
    const watch = list.filter(x => !x.t.top).sort((a, b) => b.t.p - a.t.p);
    const nTop = priced.length + stats.length;
    const q = (k, v) => h().link('/jour', { ...r.q, [k]: v || undefined });
    const counts = {};
    for (const x of all) counts[x.sid] = (counts[x.sid] || 0) + 1;
    const best = priced[0];
    const avgP = list.length ? list.reduce((s, x) => s + x.t.p, 0) / list.length : 0;

    el.innerHTML = `<div class="pj-head">
        <div><h1>Paris du jour</h1>
        <p class="sub">Le pari du match de chaque rencontre, tous sports confondus : seulement quand on le trouve vraiment au bon prix. En dessous, les paris « à surveiller » : bons selon nos stats, mais rarement assez bien payés.</p></div>
      </div>
      ${h().chips([{ id: '0', label: "Aujourd'hui" }, { id: '1', label: 'Demain' }, { id: '3', label: '3 jours' }], d, v => q('d', v === '0' ? '' : v))}
      ${h().chips([{ id: '', label: `Tous les sports · ${all.length}` }].concat(App.sportList.filter(s => counts[s.id]).map(s => ({ id: s.id, label: `${s.icon} ${s.name} · ${counts[s.id]}` }))), sf, v => q('s', v))}
      ${list.length ? `<div class="bento pj-kpi">
        <section class="card pad c4"><span class="kicker">Paris du match</span><div class="hero-n">${nTop}</div><span class="mute">${watch.length} autre${watch.length > 1 ? 's' : ''} à surveiller</span></section>
        <section class="card pad c4"><span class="kicker">Avec une vraie cote</span><div class="hero-n">${priced.length}</div><span class="mute">${best ? `meilleure valeur : ${esc(best.t.l)} ${U.signedPct(best.value, 0)}` : 'aucune cote relevée pour l’instant'}</span></section>
        <section class="card pad c4"><span class="kicker">Chance moyenne</span><div class="hero-n">${U.pct(avgP, 0)}</div>${C().meter(avgP)}</section>
      </div>` : ''}
      ${priced.length ? `<div class="sec-h"><h2>✦ Bien payés par un bookmaker</h2><span>triés par valeur</span></div><div class="pj-grid">${priced.map(card).join('')}</div>` : ''}
      ${stats.length ? `<div class="sec-h"><h2>Choisis sur les stats</h2><span>cote probable au niveau de la cote à viser</span></div><div class="pj-grid">${stats.map(card).join('')}</div>` : ''}
      ${watch.length ? `<div class="sec-h"><h2>👀 À surveiller</h2><span>bons d'après nos stats, mais rarement payés assez cher</span></div>
        <p class="note">Pas de vraie cote pour ces paris, et la cote probable chez un bookmaker français est sous la cote où ils deviennent rentables. Ne les joue que si tu trouves la cote indiquée.</p>
        <div class="pj-grid">${watch.map(card).join('')}</div>` : ''}
      ${list.length ? '' : h().empty('Aucun pari du match sur cette période. Essaie « Demain » ou « 3 jours ».')}
      <p class="note">« Chance » : nos stats corrigées d'après la réussite réelle de chaque type de pari (voir Bilan), mélangées à la chance du bookmaker quand on a sa cote. Ne mise que ce que tu peux perdre.</p>`;
  };
})();
