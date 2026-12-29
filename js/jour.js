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
        const pid = Object.keys(pn).find(k => pn[k] === name) || Object.keys(pn).find(k => same(pn[k], name));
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

  function untilTxt(ms) {
    if (ms < 3600e3) return `${Math.max(1, Math.round(ms / 60e3))} min`;
    if (ms < 48 * 3600e3) return `${Math.floor(ms / 3600e3)} h ${String(Math.floor((ms % 3600e3) / 60e3)).padStart(2, '0')}`;
    return `${Math.round(ms / 864e5)} j`;
  }
  const bookInfo = t => {
    const foreign = t.o && t.b && !FR.test(t.b);
    const wx = t.wx ? ` · Winamax ${U.fmt(t.wx)}${t.wx >= t.f ? ' ✓' : ' (trop bas)'}` : '';
    return foreign ? `${U.fmt(t.o)} chez ${esc(t.b)} (étranger)${wx || ' · vérifie chez ton bookmaker'}`
      : t.o ? `${esc(t.b)} <b>${U.fmt(t.o)}</b>${wx}` : t.e ? `cote probable ≈ ${U.fmt(t.e)}` : '';
  };

  // Scène d'en-tête : le meilleur pari du moment en très grand, entouré des ballons de chaque sport.
  function hero(lead, nTop, nWatch, best, list, now, title) {
    const next = list.filter(x => x.m.kickoff > now).sort((a, b) => a.m.kickoff - b.m.kickoff)[0];
    const balls = App.sportList.map((s, i) => `<i class="jh-b b${i}" aria-hidden="true">${s.icon}</i>`).join('');
    const pick = lead ? (() => {
      const { t, m, H, A, L } = lead, wt = !t.top, priced = t.o && lead.value != null;
      const T = t.s === 'a' ? A : t.s === 'h' ? H : null;
      const who = lead.player ? h().avatar({ name: lead.player, photo: lead.photo }, T || H) : T ? h().badge(T) : `<span class="pj-ic" aria-hidden="true">${ICON[lead.sid]}</span>`;
      return `<a class="jh-pick${wt ? ' wt' : ''}" href="${h().link('/match/' + m.id, { t: 'ia' })}">
        <span class="jh-k">${wt ? '👀 À surveiller' : '✦ Le pari du moment'}<em>${ICON[lead.sid]} ${esc(L ? L.name : NAME[lead.sid])} · ${lead.st === 'live' ? 'en cours' : esc(U.time(m.kickoff))}</em></span>
        <span class="jh-pl">${who}<b>${esc(t.l)}</b></span>
        <span class="jh-m">${h().badge(H)}${esc(H.nick || H.name)}<i>–</i>${esc(A.nick || A.name)}${h().badge(A)}</span>
        ${lead.why ? `<span class="jh-why">${esc(lead.why)}</span>` : ''}
        <span class="jh-n">${ring(t.p, wt ? 'wt' : 'go')}
          <span class="jh-o"><small>Joue-le dès</small><b>${U.fmt(t.f)}</b></span>
          ${priced ? `<span class="jh-o best"><small>${esc(t.b)}</small><b>${U.fmt(t.o)}</b><em>${U.signedPct(lead.value, 0)}</em></span>` : t.e ? `<span class="jh-o"><small>Cote probable</small><b>≈ ${U.fmt(t.e)}</b></span>` : ''}
          ${lead.st8 ? `<span class="pj-stake k${lead.st8.k}">${'●'.repeat(lead.st8.k)}${'○'.repeat(3 - lead.st8.k)} ${lead.st8.txt}</span>` : ''}</span></a>`;
    })() : `<div class="jh-pick none"><span class="jh-k">Le pari du moment</span><b class="jh-nb">Rien à jouer</b><p>Aucun bookmaker ne paie un pari plus cher qu'il ne vaut. Mieux vaut passer son tour.</p></div>`;
    return `<section class="stad jh"><div class="sd-scene" aria-hidden="true"><div class="sd-floor"><i class="sd-surf"></i></div><i class="sd-beam b1"></i><i class="sd-beam b2"></i><div class="jh-orbit">${balls}</div></div>
      <div class="sd-in"><div class="sd-l"><span class="sd-eyebrow">Tous les sports · ${esc(title)}</span><h1 class="sd-title jh-title">Quoi<br>jouer</h1>${pick}</div>
      <div class="sd-r">
        ${next ? `<a class="sd-next" href="${h().link('/match/' + next.m.id, { t: 'ia' })}"><small>Prochain pari</small><b data-until="${next.m.kickoff}">${untilTxt(next.m.kickoff - now)}</b><span>${ICON[next.sid]} ${esc(U.time(next.m.kickoff))} · ${esc(next.t.l)}</span></a>` : `<div class="sd-next"><small>Prochain pari</small><b>–</b><span>rien de prévu</span></div>`}
        <div class="sd-stats"><span><b>${nTop}</b><small>à jouer</small></span><span><b>${nWatch}</b><small>à surveiller</small></span><span class="${best ? 'hot' : ''}"><b>${best ? U.signedPct(best.value, 0) : '–'}</b><small>avantage max</small></span></div>
      </div></div></section>`;
  }

  // Un pari = un ticket : talon à gauche (heure, sport), le pari au centre, la cote à viser à droite.
  const playMap = [];
  const playBtn = x => { playMap.push(x); return `<button type="button" class="tk-play" data-play="${playMap.length - 1}">🎟 J'ai joué</button>`; };
  function ticket(x, wt) {
    const { t, m, H, A, L } = x, priced = t.o && x.value != null;
    const T = t.s === 'a' ? A : t.s === 'h' ? H : null;
    const who = x.player ? h().avatar({ name: x.player, photo: x.photo }, T || H) : T ? h().badge(T) : '';
    const day = U.dayKey(m.kickoff) === U.dayKey(Date.now()) ? '' : esc(U.dayLabel(U.dayKey(m.kickoff)));
    const info = bookInfo(t);
    return `<a class="tk sp-${x.sid}${wt ? ' wt' : ''}${priced ? ' priced' : ''}" href="${h().link('/match/' + m.id, { t: 'ia' })}">
      <span class="tk-stub"><i>${ICON[x.sid]}</i>${x.st === 'live' ? '<b class="lv">en cours</b>' : `<b>${esc(U.time(m.kickoff))}</b>`}${day ? `<small>${day}</small>` : ''}</span>
      <span class="tk-body">
        <small class="tk-lg">${esc(L ? L.name : NAME[x.sid])}</small>
        <span class="tk-vs">${h().badge(H)}<span>${esc(H.nick || H.name)}</span><i>–</i><span>${esc(A.nick || A.name)}</span>${h().badge(A)}</span>
        <span class="tk-pick">${who}<b>${esc(t.l)}</b></span>
        ${x.why ? `<span class="tk-why">${esc(x.why)}</span>` : ''}
        ${info ? `<span class="tk-bk">${info}</span>` : ''}
      </span>
      <span class="tk-side">${ring(t.p, wt ? 'wt' : 'go')}
        <span class="tk-f"><small>Joue-le dès</small><b>${U.fmt(t.f)}</b></span>
        ${priced ? `<span class="tk-v">${U.signedPct(x.value, 0)}</span>` : ''}
        ${x.st8 ? `<span class="pj-stake k${x.st8.k}">${'●'.repeat(x.st8.k)}${'○'.repeat(3 - x.st8.k)} ${x.st8.txt}</span>` : ''}${x.m.kickoff > Date.now() - 2 * 3600e3 ? playBtn(x) : ''}</span></a>`;
  }

  App.views.jour = (el, r = { q: {} }) => {
    const now = Date.now();
    playMap.length = 0;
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
    const tmr = d === '0' && !nTop ? picks(today + DAY, today + 2 * DAY, now).filter(x => x.t.top).length : 0;
    const q = (k, v) => h().link('/jour', { ...r.q, [k]: v || undefined });
    const counts = {};
    for (const x of all) counts[x.sid] = (counts[x.sid] || 0) + 1;
    const best = priced[0];
    const go = priced.concat(stats);
    const lead = go[0] || watch[0];
    const title = d === '1' ? 'demain' : d === '3' ? '3 jours' : "aujourd'hui";
    const byTime = a => a.slice().sort((x, y) => x.m.kickoff - y.m.kickoff);

    // Ticket à copier : une ligne par pari, avec la cote minimum à prendre.
    const line = x => {
      const t = x.t, day = U.dayKey(x.m.kickoff) === U.dayKey(now) ? '' : U.dayLabel(U.dayKey(x.m.kickoff)) + ' ';
      const bk = t.o && t.b ? ` (meilleure cote ${t.b} ${U.fmt(t.o)})` : t.e ? ` (cote probable ≈ ${U.fmt(t.e)})` : '';
      return `${day}${x.st === 'live' ? 'en cours' : U.time(x.m.kickoff)} ${ICON[x.sid]} ${x.H.nick || x.H.name} – ${x.A.nick || x.A.name}\n   → ${t.l} · joue-le dès ${U.fmt(t.f)}${bk}${x.st8 ? ' · ' + x.st8.txt.toLowerCase() : ''}`;
    };
    const tkt = go.length || watch.length ? [`yslaw Bet · Quoi jouer ${title} (${new Date(now).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })})`,
      go.length ? `\n✦ À JOUER\n${byTime(go).map(line).join('\n')}` : '\n✦ Rien à jouer',
      watch.length ? `\n👀 À SURVEILLER (seulement à la cote indiquée ou plus)\n${byTime(watch).map(line).join('\n')}` : '',
      '\nEn dessous de la cote « joue-le dès », passe. Ne mise que ce que tu peux perdre.'].filter(Boolean).join('\n') : '';
    const copyBtn = tkt ? `<button type="button" class="copy-tk" data-copy-tk>📋 Copier mon ticket<small>${go.length + watch.length} pari${go.length + watch.length > 1 ? 's' : ''}</small></button>` : '';
    // Rappels : un fichier agenda (.ics) avec une alarme 30 min avant chaque pari, plus une notification si le site est ouvert.
    const remList = go.concat(watch).filter(x => x.m.kickoff > now);
    const remBtn = remList.length ? `<button type="button" class="rem-tk" data-rem-tk>🔔 Me rappeler<small>30 min avant</small></button>` : '';
    const ics = () => {
      const d = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
      const x2 = v => String(v).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
      const ev = remList.map(x => ['BEGIN:VEVENT', `UID:yslawbet-${`${x.sid}-${x.m.id}-${x.t.id}`.replace(/[^a-z0-9-]/gi, "-")}@yslaw`, `DTSTAMP:${d(now)}`, `DTSTART:${d(x.m.kickoff)}`, `DTEND:${d(x.m.kickoff + 2 * 3600e3)}`,
        `SUMMARY:${x2(`${ICON[x.sid]} ${x.t.l} (${x.H.nick || x.H.name} – ${x.A.nick || x.A.name})`)}`,
        `DESCRIPTION:${x2(`${x.t.top ? 'À jouer' : 'À surveiller'} : ${x.t.l}\nJoue-le dès ${U.fmt(x.t.f)}${x.t.o && x.t.b ? ` (meilleure cote ${x.t.b} ${U.fmt(x.t.o)})` : ''}. En dessous, passe.`)}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${x2(`Dans 30 min : ${x.t.l} · joue-le dès ${U.fmt(x.t.f)}`)}`, 'TRIGGER:-PT30M', 'END:VALARM', 'END:VEVENT'].join('\r\n'));
      return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//yslaw Bet//FR', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
    };
    const remind = b => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([ics()], { type: 'text/calendar;charset=utf-8' }));
      a.download = `paris-${new Date(now).toISOString().slice(0, 10)}.ics`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      App.reminders.add(remList.map(x => ({ at: x.m.kickoff - 30 * 60e3, title: `${ICON[x.sid]} Dans 30 min : ${x.t.l}`, body: `${x.H.nick || x.H.name} – ${x.A.nick || x.A.name} · joue-le dès ${U.fmt(x.t.f)}`, url: '#/match/' + x.m.id })));
      b.classList.add('ok'); b.firstChild.nodeValue = '✓ Ajouté : ouvre le fichier pour ton agenda';
      setTimeout(() => { b.classList.remove('ok'); b.firstChild.nodeValue = '🔔 Me rappeler'; }, 4000);
    };
    el.onclick = e => {
      const pb = e.target.closest('[data-play]');
      if (pb) {
        e.preventDefault(); e.stopPropagation();
        const x = playMap[+pb.dataset.play];
        if (x) App.playBet({ sid: x.sid, matchId: x.m.id, spot: { id: x.t.id, l: x.t.l, s: x.t.s, side: x.t.side }, label: x.t.l, match: `${x.H.name} – ${x.A.name}`, odds: x.t.o || x.t.e || x.t.f, f: x.t.f, p: x.t.p, stake: x.st8 ? x.st8.k : 1, kickoff: x.m.kickoff, cat: x.t.c, top: !!x.t.top, watch: !x.t.top && !!(x.t.w || x.t.watch) });
        return;
      }
      const rb = e.target.closest('[data-rem-tk]');
      if (rb) return remind(rb);
      const b = e.target.closest('[data-copy-tk]');
      if (!b) return;
      const done = ok => { b.classList.toggle('ok', ok); b.firstChild.nodeValue = ok ? '✓ Copié, colle-le où tu veux' : 'Copie impossible : sélectionne le texte'; setTimeout(() => { b.classList.remove('ok'); b.firstChild.nodeValue = '📋 Copier mon ticket'; }, 2500); };
      const fallback = () => { const ta = document.createElement('textarea'); ta.value = tkt; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (er) {} ta.remove(); done(ok); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tkt).then(() => done(true), fallback); else fallback();
    };
    el.innerHTML = hero(lead, nTop, watch.length, best, go.concat(watch), now, title) +
      `<div class="jr-f">${h().chips([{ id: '0', label: "Aujourd'hui" }, { id: '1', label: 'Demain' }, { id: '3', label: '3 jours' }], d, v => q('d', v === '0' ? '' : v))}
      <div class="tk-acts">${remBtn}${copyBtn}</div>${h().chips([{ id: '', label: `Tous · ${all.length}` }].concat(App.sportList.filter(s => counts[s.id]).map(s => ({ id: s.id, label: `${s.icon} ${s.name} · ${counts[s.id]}` }))), sf, v => q('s', v))}</div>
      ${go.length ? `<div class="sec-h"><h2>✦ À jouer</h2><span>${go.length} pari${go.length > 1 ? 's' : ''} · dans l'ordre des matchs</span></div><div class="tk-list">${byTime(go).map(x => ticket(x, false)).join('')}</div>`
        : `<section class="card pad pj-none"><h2>Rien à jouer ${d === '1' ? 'demain' : d === '3' ? 'sur ces 3 jours' : "aujourd'hui"}</h2>
        <p>Aucun bookmaker ne paie un pari plus cher qu'il ne vaut d'après nos stats. Mieux vaut ne rien jouer que jouer perdant.${tmr ? ` <a href="${q('d', '1')}">${tmr} pari${tmr > 1 ? 's' : ''} du match demain →</a>` : ''}</p></section>`}
      ${watch.length ? `<div class="sec-h"><h2>👀 À surveiller</h2><span>seulement si tu trouves la cote « Joue-le dès »</span></div><div class="tk-list">${byTime(watch).map(x => ticket(x, true)).join('')}</div>` : ''}
      <p class="note">Mets le pari dans ton panier : si ton bookmaker paie au moins la cote « Joue-le dès », il vaut le coup. En dessous, passe. Mise : petite = 1 % de ton budget paris, moyenne = 2 %, forte = 3 %. « Chance » : nos stats corrigées d'après la réussite réelle de chaque type de pari, mélangées à celle du bookmaker quand on a sa cote. Aucun pari n'est sûr : ne mise que ce que tu peux perdre.</p>`;
  };
})();
