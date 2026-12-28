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
      if (sid === 'basket' || sid === 'hockey') {
        const pn = (App[sid + 'Data'] && App[sid + 'Data'].pn) || {};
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
        const player = /^(sc|tr|pp|hg|ha|hp):/.test(t.id) ? t.id.slice(3).split('>')[0] : null;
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

  // Mise conseillée selon l'avantage : plus le bookmaker paie au-dessus de la vraie valeur, plus on peut miser.
  function stake(x) {
    if (!x.t.top) return null;
    if (x.value == null) return { k: 1, txt: 'Petite mise' };
    return x.value >= 0.15 ? { k: 3, txt: 'Forte mise' } : x.value >= 0.07 ? { k: 2, txt: 'Mise moyenne' } : { k: 1, txt: 'Petite mise' };
  }
  // Pourquoi en une phrase : les deux meilleurs chiffres qui appuient le pari (recalculés pour le match).
  function why(x) {
    try {
      const prev = App.sportId;
      if (prev !== x.sid) App.setSport(x.sid, false);
      const X = App.spots.build(x.m, Date.now());
      if (prev !== x.sid) App.setSport(prev, false);
      const s = X.list.find(y => y.id === x.t.id);
      // Seulement des chiffres solides : au moins 5 matchs et 60 % qui vont dans le sens du pari.
      const ev = s && s.ev ? s.ev.filter(e => e.n >= 5 && e.k / e.n >= 0.6).sort((a, b) => b.k / b.n - a.k / a.n || b.n - a.n).slice(0, 2) : [];
      return ev.map(e => `${e.k}/${e.n} : ${e.txt}`).join(' · ');
    } catch (e) { return ''; }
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
      ${x.st8 ? `<span class="pj-stake k${x.st8.k}">${'●'.repeat(x.st8.k)}${'○'.repeat(3 - x.st8.k)} ${x.st8.txt}</span>` : ''}
      ${x.why ? `<p class="pj-why">${esc(x.why)}</p>` : ''}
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

  // Récap clair en haut : une ligne par pari, la cote minimum à prendre.
  const FR = /\((FR)\)|winamax|betclic|unibet|pmu|parions|zebet|vbet|netbet|bwin|pokerstars/i;
  // Anneau de chance (SVG) : la part du cercle remplie = la chance du pari.
  function ring(p, cls) {
    const r = 19, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, p));
    return `<span class="rc-ring ${cls}" role="img" aria-label="Chance ${U.pct(p, 0)}"><svg viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="${r}" class="bg"/><circle cx="23" cy="23" r="${r}" class="fg" stroke-dasharray="${(c * v).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 23 23)"/></svg><b>${Math.round(p * 100)}<small>%</small></b></span>`;
  }

  function recap(rows, title, cls) {
    if (!rows.length) return '';
    const today = U.dayKey(Date.now());
    return `<div class="rc ${cls}"><h3>${title}<span>${rows.length}</span></h3>${rows.slice().sort((a, b) => a.m.kickoff - b.m.kickoff).map(x => {
      const t = x.t, foreign = t.o && t.b && !FR.test(t.b);
      const day = U.dayKey(x.m.kickoff) === today ? '' : esc(U.dayLabel(U.dayKey(x.m.kickoff)));
      const wx = t.wx ? ` · Winamax ${U.fmt(t.wx)}${t.wx >= t.f ? ' ✓' : ' (trop bas)'}` : '';
      const info = foreign ? `Meilleure cote : ${U.fmt(t.o)} chez ${esc(t.b)} (étranger)${wx || ' : vérifie chez ton bookmaker'}`
        : t.o ? `Meilleure cote : ${esc(t.b)} <b>${U.fmt(t.o)}</b>${wx}` : t.e ? `Cote probable ≈ ${U.fmt(t.e)}` : '';
      return `<a class="rc-r sp-${x.sid}" href="${h().link('/match/' + x.m.id, { t: 'ia' })}">
        <span class="rc-h">${x.st === 'live' ? '<i class="rc-live">en cours</i>' : `<b>${esc(U.time(x.m.kickoff))}</b>`}${day ? `<small>${day}</small>` : ''}</span>
        <span class="rc-m"><small class="rc-vs">${h().badge(x.H)}<span>${esc(x.H.nick || x.H.name)}</span><i>–</i><span>${esc(x.A.nick || x.A.name)}</span>${h().badge(x.A)}<em>${ICON[x.sid]}</em></small>
          <b class="rc-l">${esc(t.l)}</b>${info ? `<em>${info}</em>` : ''}</span>
        ${ring(t.p, cls)}
        <span class="rc-f"><small>Joue-le dès</small><b>${U.fmt(t.f)}</b></span></a>`;
    }).join('')}</div>`;
  }

  // Trois chiffres en tête de page : combien de paris, le meilleur avantage, le prochain match.
  function kpis(nTop, nWatch, best, list, now) {
    const next = list.filter(x => x.m.kickoff > now).sort((a, b) => a.m.kickoff - b.m.kickoff)[0];
    const inH = next ? (next.m.kickoff - now) / 3600e3 : 0;
    const when = !next ? '–' : inH < 1 ? `dans ${Math.max(1, Math.round(inH * 60))} min` : inH < 24 ? `dans ${Math.round(inH)} h` : esc(U.dayLabel(U.dayKey(next.m.kickoff)));
    return `<div class="pj-kpi">
      <div><small>À jouer</small><b>${nTop}</b><em>${nWatch} à surveiller</em></div>
      <div class="${best ? 'hot' : ''}"><small>Avantage max</small><b>${best ? U.signedPct(best.value, 0) : '–'}</b><em>${best ? esc(best.t.l) : 'aucune vraie cote au-dessus'}</em></div>
      <div><small>Prochain pari</small><b>${next ? esc(U.time(next.m.kickoff)) : '–'}</b><em>${next ? `${ICON[next.sid]} ${when}` : 'rien de prévu'}</em></div>
    </div>`;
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
    for (const x of priced.concat(stats, watch.slice(0, 12))) { x.st8 = stake(x); x.why = why(x); }
    // Rien aujourd'hui : combien de paris du match demain, pour ne pas laisser la page vide.
    const tmr = d === '0' && !nTop ? picks(today + DAY, today + 2 * DAY, now).filter(x => x.t.top).length : 0;
    const q = (k, v) => h().link('/jour', { ...r.q, [k]: v || undefined });
    const counts = {};
    for (const x of all) counts[x.sid] = (counts[x.sid] || 0) + 1;
    const best = priced[0];
    const avgP = list.length ? list.reduce((s, x) => s + x.t.p, 0) / list.length : 0;

    el.innerHTML = `<div class="pj-head">
        <div><h1>${d === '1' ? 'Quoi jouer demain' : d === '3' ? 'Quoi jouer ces 3 jours' : "Quoi jouer aujourd'hui"}</h1>
        <p class="sub">Les paris à jouer, tous sports : seulement quand un bookmaker les paie plus qu'ils ne valent. La mise conseillée suit l'avantage.</p></div>
        ${kpis(nTop, watch.length, best, priced.concat(stats, watch), now)}
      </div>
      ${h().chips([{ id: '0', label: "Aujourd'hui" }, { id: '1', label: 'Demain' }, { id: '3', label: '3 jours' }], d, v => q('d', v === '0' ? '' : v))}
      ${h().chips([{ id: '', label: `Tous les sports · ${all.length}` }].concat(App.sportList.filter(s => counts[s.id]).map(s => ({ id: s.id, label: `${s.icon} ${s.name} · ${counts[s.id]}` }))), sf, v => q('s', v))}
      ${nTop || watch.length ? `<section class="card pad rcap">${recap(priced.concat(stats), '✦ À jouer', 'go')}${recap(watch, '👀 À surveiller (seulement si tu trouves la cote)', 'wt')}
        <p class="note">Mets le pari dans ton panier : si ton bookmaker paie au moins la cote « Joue-le dès », il vaut le coup. En dessous, passe.</p></section>` : ''}
      ${nTop ? '' : `<section class="card pad pj-none"><h2>Rien à jouer ${d === '1' ? 'demain' : d === '3' ? 'sur ces 3 jours' : "aujourd'hui"}</h2>
        <p>Aucun bookmaker ne paie un pari plus cher qu'il ne vaut d'après nos stats. Mieux vaut ne rien jouer que jouer perdant.${tmr ? ` <a href="${q('d', '1')}">${tmr} pari${tmr > 1 ? 's' : ''} du match demain →</a>` : ''}</p></section>`}
      ${priced.length ? `<div class="sec-h"><h2>✦ À jouer</h2><span>vraie cote relevée · triés par avantage</span></div><div class="pj-grid">${priced.map(card).join('')}</div>` : ''}
      ${stats.length ? `<div class="sec-h"><h2>✦ À jouer, si tu trouves la cote</h2><span>pas de cote relevée · la cote probable atteint la cote à viser</span></div><div class="pj-grid">${stats.map(card).join('')}</div>` : ''}
      ${watch.length ? `<div class="sec-h"><h2>👀 À surveiller</h2><span>bons d'après nos stats, mais rarement payés assez cher</span></div>
        <p class="note">Pas de vraie cote pour ces paris, et la cote probable chez un bookmaker français est sous la cote où ils deviennent rentables. Ne les joue que si tu trouves la cote indiquée.</p>
        <div class="pj-grid">${watch.map(card).join('')}</div>` : ''}
      <p class="note">Mise : petite = 1 % de ton budget paris, moyenne = 2 %, forte = 3 %. « Chance » : nos stats corrigées d'après la réussite réelle de chaque type de pari, mélangées à celle du bookmaker quand on a sa cote. Aucun pari n'est sûr : ne mise que ce que tu peux perdre.</p>`;
  };
})();
