// Les pages du site. Chaque vue reçoit l'élément <main> et la route { parts, q }.
App.views = (() => {
  const U = App.util;
  const esc = U.esc;
  const S = () => App.sport();
  const P = () => S().provider;
  const C = () => App.charts;
  const settings = () => App.store.settings();
  const th = () => settings().threshold / 100;

  // ---------- petits composants ----------
  function link(path, q = {}) {
    const p = Object.keys(q).filter(k => q[k] != null && q[k] !== '')
      .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(q[k]));
    return '#' + path + (p.length ? '?' + p.join('&') : '');
  }
  function badge(t, big) {
    const initials = `<span class="badge${big ? ' big' : ''}" style="--h:${U.hue(t.name)}" aria-hidden="true"${t.crest ? ' hidden' : ''}>${esc(t.short)}</span>`;
    if (!t.crest) return initials;
    // Logo du club ; s'il ne se charge pas, on affiche les initiales à la place.
    return `<img class="badge crest${big ? ' big' : ''}" src="${esc(t.crest)}" alt="" loading="lazy"
      onerror="this.hidden=true;this.nextElementSibling.hidden=false">${initials}`;
  }
  // Logo du championnat (vraies données) ou drapeau (démo).
  function lgIcon(L) {
    if (L.emblem) return `<img src="${esc(L.emblem)}" alt="" loading="lazy">`;
    return L.flag ? `<span aria-hidden="true">${L.flag}</span>` : '';
  }
  function vclass(v) {
    if (v == null) return '';
    return v >= th() ? 'good' : v >= 0 ? 'mid' : 'bad';
  }
  function statusHtml(m, now) {
    const st = P().status(m, now);
    if (st.s === 'upcoming') return `<span class="ko">${U.time(m.kickoff)}</span>`;
    if (st.s === 'live') return `<span class="live"><i></i>${st.label || st.min + "'"}</span>`;
    if (st.s === 'ht') return `<span class="live"><i></i>MT</span>`;
    if (st.s === 'off') return `<span class="ft" title="Reporté ou annulé">Rep.</span>`;
    return `<span class="ft">Fin</span>`;
  }
  function statusLong(m, now) {
    const st = P().status(m, now);
    if (st.s === 'upcoming') return U.dayTime(m.kickoff);
    if (st.s === 'live') return `<span class="live"><i></i>En direct · ${st.label || st.min + "'"}</span>`;
    if (st.s === 'ht') return `<span class="live"><i></i>Mi-temps</span>`;
    if (st.s === 'off') return 'Reporté ou annulé';
    return 'Terminé';
  }
  function chips(items, active, hrefFor) {
    return `<div class="chips">${items.map(it =>
      `<a class="chip${it.id === active ? ' on' : ''}" href="${hrefFor(it.id)}">${it.label}</a>`).join('')}</div>`;
  }
  function leagueChips(active, hrefFor) {
    return chips([{ id: '', label: 'Tous' }].concat(P().leagues().map(l => ({ id: l.id, label: `${lgIcon(l)}${esc(l.name)}` }))),
      active, hrefFor);
  }
  const doubtTag = ` <span class="tag doubt" title="Le modèle et les bookmakers sont en fort désaccord : souvent, le modèle manque une information (blessures, niveau réel de l'effectif…).">à vérifier</span>`;
  function empty(msg) { return `<p class="empty">${msg}</p>`; }
  // Étoile « équipe favorite » (gérée par le clic [data-fav] dans app.js).
  function favBtn(t) {
    const on = App.store.isFav(t.id);
    return `<button class="fav${on ? ' on' : ''}" type="button" data-fav="${esc(t.id)}" aria-pressed="${on}"
      title="${on ? 'Retirer des' : 'Ajouter aux'} équipes favorites" aria-label="${esc(t.name)} : équipe favorite">${on ? '★' : '☆'}</button>`;
  }

  // Plus de section « Mes paris » : pas de bouton « + » dans les tableaux de cotes.
  const addBtn = () => '';

  // ---------- Matchs ----------
  function matchs(el, r) {
    const now = Date.now();
    const days = P().days();
    const todayKey = U.dayKey(now);
    // Par défaut : aujourd'hui, sinon le prochain jour de match, sinon le dernier.
    const day = r.q.d || days.find(k => k >= todayKey) || days[days.length - 1] || todayKey;
    const lg = r.q.l || '';
    const f = r.q.f || '';
    const q = { d: day, l: lg, f };

    let list = P().matchesOn(day).filter(m => !lg || m.league === lg);
    const liveCount = list.filter(m => ['live', 'ht'].includes(P().status(m, now).s)).length;
    if (f === 'live') list = list.filter(m => ['live', 'ht'].includes(P().status(m, now).s));

    // Sélecteur de date compact : jour précédent / suivant parmi les jours qui ont des matchs.
    const i = days.indexOf(day);
    const prev = i > 0 ? days[i - 1] : null, next = i >= 0 && i < days.length - 1 ? days[i + 1] : null;
    const dObj = new Date(day + 'T12:00:00');
    const long = dObj.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const nav = (k, t, lbl) => k ? `<a class="dn-b" href="${link('/', { ...q, d: k })}" aria-label="${lbl}">${t}</a>` : `<span class="dn-b off">${t}</span>`;
    let html = `<div class="toolbar">
      <div class="dnav">${nav(prev, '‹', 'Jour précédent')}
        <div class="dn-c"><b>${esc(U.dayLabel(day))}</b><small>${esc(long)}</small></div>${nav(next, '›', 'Jour suivant')}</div>
      ${day !== todayKey && days.includes(todayKey) ? `<a class="chip" href="${link('/', { ...q, d: todayKey })}">Aujourd'hui</a>` : ''}
      <a class="chip${f === 'live' ? ' on' : ''}" href="${link('/', { ...q, f: f === 'live' ? '' : 'live' })}"><span class="ldot"></span>En direct${liveCount ? ` <b>${liveCount}</b>` : ''}</a>
    </div>`;
    html = (f !== 'live' ? stadium(list, now, day) : '') + html;
    html += leagueChips(lg, id => link('/', { ...q, l: id }));
    html += favSection(now, lg);

    let body = '';
    const leagues = new Set(list.map(m => m.league));
    if (list.length <= 12 && leagues.size > 1) {
      // Peu de matchs : une seule grille par heure de début, le championnat écrit sur chaque carte.
      const ctx = {};
      for (const id of leagues) Object.assign(ctx, rankCtx(id));
      body = `<section class="lgroup"><div class="sb-list">${list.slice().sort((a, b) => a.kickoff - b.kickoff).map(m => sbRow(m, now, ctx, { league: true })).join('')}</div></section>`;
    } else {
      for (const L of P().leagues()) {
        const ms = list.filter(m => m.league === L.id).sort((a, b) => a.kickoff - b.kickoff);
        if (!ms.length) continue;
        const ctx = rankCtx(L.id);
        body += `<section class="lgroup"><div class="lg-h">${lgIcon(L)}<b>${esc(L.name)}</b><small>${esc(L.country || '')}</small><span class="lg-n">${ms.length} match${ms.length > 1 ? 's' : ''}</span></div>
          <div class="sb-list">${ms.map(m => sbRow(m, now, ctx)).join('')}</div></section>`;
      }
    }
    // Tennis en pause : les prochains tournois, plutôt qu'une page vide.
    const nx = S().id === 'tennis' && !P().matches().some(m => m.kickoff > now) && App.tennisData && App.tennisData.nextEvents;
    if (nx && nx.length) html += `<div class="card tn-next"><b>Pause du circuit : reprise le ${esc(U.shortDate(nx[0].d))}</b><p class="mute">Les matchs apparaîtront dès le tirage des tableaux.</p><ul>${nx.map(e => `<li>${esc(U.shortDate(e.d))} · ${esc(e.n)} <small class="mute">${e.tour.toUpperCase()}</small></li>`).join('')}</ul></div>`;
    html += body || empty(f === 'live' ? 'Aucun match en direct pour le moment.' : 'Aucun match ce jour-là.');
    el.innerHTML = html;
  }

  // Petite carte « Le pari du match » (onglets Analyse) : à la place du favori, qui n'intéresse pas le parieur.
  function potmMini(m, H, A, now = Date.now()) {
    let t = null;
    const rec = topPick(m, true);
    if (P().status(m, now).s !== 'upcoming' && rec) t = { label: rec.l, p: rec.p, target: rec.f, side: rec.s, o: rec.o, b: rec.b, w: !rec.top, e: rec.e };
    else if (App.spots) { try { const X = App.spots.build(m, now); const Y = X.top || X.watch; if (Y) t = { label: Y.label, p: Y.p, target: Y.target, side: Y.side, o: Y.best && Y.best.o, b: Y.best && Y.best.book.name, w: !X.top, e: Y.est }; } catch (e) { /* pas assez de données */ } }
    const ok = t && !t.w ? topOk(m, now) : null;
    const go = `<a class="hero-s" href="${link('/match/' + m.id, { t: 'ia' })}">Voir tous les paris à repérer →</a>`;
    if (!t) return `<section class="card pad c5 b-verdict"><span class="kicker">✦ Le pari du match</span><div class="hero-t">Rien à jouer</div><span class="hero-s">Aucun pari n'est payé plus cher que ce qu'il vaut, ou pas de cote de bookmaker.</span>${go}</section>`;
    const T = t.side === 'a' ? A : t.side === 'h' ? H : null;
    return `<section class="card pad c5 b-verdict"><span class="kicker">${t.w ? '👀 À surveiller' : '✦ Le pari du match'}${ok != null ? ` · ${ok ? 'passé ✓' : 'perdu ✗'}` : ''}</span>
      <div class="hero-t">${T ? badge(T) : ''}${esc(t.label)}</div>
      <div class="hero-n">${t.p != null ? U.pct(t.p, 0) : '–'}<small class="u"> de chance</small></div>
      ${t.p != null ? C().meter(t.p, { big: true }) : ''}
      <span class="hero-s">${t.o ? `<b>${U.fmt(t.o)}</b> chez ${esc(t.b)}` : t.w ? `rentable seulement à partir de <b>${U.fmt(t.target)}</b>${t.e ? ` · cote probable ≈ ${U.fmt(t.e)}` : ''}` : `à jouer à partir de <b>${U.fmt(t.target)}</b>`}</span>${go}</section>`;
  }

  // Le pari du match enregistré avant le match (scripts/preds.mjs), et s'il est passé une fois le match joué.
  // withWatch : à défaut de pari du match, le pari « à surveiller » (affichage seulement, pas compté au bilan).
  function topPick(m, withWatch) {
    const rec = P().pred ? P().pred(m.id) : null;
    return rec && rec.sp ? rec.sp.find(x => x.top) || (withWatch && rec.sp.find(x => x.w)) || null : null;
  }
  function topOk(m, now) {
    const t = topPick(m), sc = t ? P().score(m, now) : null;
    if (!sc || P().status(m, now).s !== 'ft' || !App.spots) return null;
    return App.spots.judge(t, sc, App.spots.scoredOf(m), m);
  }

  // Match joué : nos paris conseillés avant le match, passés ou non (le pari du match d'abord).
  function betsDone(m, now) {
    const rec = P().pred ? P().pred(m.id) : null;
    const sc = P().score(m, now);
    if (!rec || !rec.sp || !sc || !App.spots) return '';
    const scored = App.spots.scoredOf(m);
    const js = rec.sp.map(x => ({ x, ok: App.spots.judge(x, sc, scored, m) }));
    const top = js.find(j => j.x.top);
    const rest = js.filter(j => !j.x.top && j.ok != null);
    const mark = ok => (ok == null ? '<i class="mc-ok">?</i>' : `<i class="mc-ok ${ok ? 'y' : 'n'}">${ok ? '✓' : '✗'}</i>`);
    const k = rest.filter(j => j.ok).length;
    return `<div class="mc-bets">
      ${top ? `<div class="mb-top${top.ok ? ' y' : top.ok === false ? ' n' : ''}"><small>✦ Pari du match</small>
        <b>${esc(top.x.l)}</b>${mark(top.ok)}<em>${top.x.p != null ? U.pct(top.x.p, 0) + ' · ' : ''}${top.x.o ? `cote ${U.fmt(top.x.o)}` : `à viser ${U.fmt(top.x.f)}`}</em></div>` : ''}
      ${rest.length ? `<div class="mb-rest"><small>Paris à repérer : <b>${k}/${rest.length}</b> passés</small>
        <span>${rest.map(j => `<i class="mb-d ${j.ok ? 'y' : 'n'}" title="${esc(j.x.l)} : ${j.ok ? 'passé' : 'perdu'}">${esc(j.x.l)} ${j.ok ? '✓' : '✗'}</i>`).join('')}</span></div>` : ''}
    </div>`;
  }

  // « À retenir » : les paris du match du jour, et ceux des matchs finis passés ou non.
  function dayPulse(list, now) {
    const up = list.filter(m => P().status(m, now).s === 'upcoming');
    const withTop = up.filter(m => topPick(m)).length;
    const done = list.filter(m => P().status(m, now).s === 'ft').map(m => ({ m, ok: topOk(m, now), t: topPick(m), sc: P().score(m, now) })).filter(x => x.ok != null);
    if (!up.length && !done.length) return '';
    const ok = done.filter(x => x.ok).length;
    // Tous les paris conseillés des matchs finis du jour.
    let sk = 0, sn = 0;
    for (const m of list) {
      const rec = P().status(m, now).s === 'ft' && P().pred ? P().pred(m.id) : null, sc = rec ? P().score(m, now) : null;
      if (!rec || !rec.sp || !sc) continue;
      const scd = App.spots.scoredOf(m);
      for (const x of rec.sp) { const j = App.spots.judge(x, sc, scd, m); if (j != null) { sn++; if (j) sk++; } }
    }
    return `<div class="story k-day">
        ${up.length ? `<span class="st-n"><b>${withTop}<i>/${up.length}</i></b><small>match${up.length > 1 ? 's' : ''} avec un pari du match</small></span>${C().meter(withTop / up.length)}
` : ''}
        ${done.length ? `<span class="st-n"><b>${ok}/${done.length}</b><small>paris du match passés</small></span>${sn ? `<span class="st-n"><b>${sk}/${sn}</b><small>paris conseillés passés (${U.pct(sk / sn, 0)})</small></span>` : ''}
          <span class="hits sm">${done.map(x => `<a class="${x.ok ? 'y' : 'n'}" href="${link('/match/' + x.m.id, { t: 'ia' })}" data-tip="${esc(x.t.l)}|${esc(`${P().team(x.m.home).short || P().team(x.m.home).name} ${x.sc.h}-${x.sc.a} ${P().team(x.m.away).short || P().team(x.m.away).name}`)}" aria-label="${x.ok ? 'Pari passé' : 'Pari perdu'}">${x.ok ? '✓' : '✗'}</a>`).join('')}</span>` : ''}
      </div>`;
  }

  // Visage d'un pari enregistré : photo du joueur (buteur, marqueur, joueur NBA), sinon logo de l'équipe concernée.
  function pickFace(m, t, SP = P(), sid = S().id) {
    const T = t.s === 'a' ? SP.team(m.away) : t.s === 'h' ? SP.team(m.home) : null;
    const name = /^(sc|tr|pp|hg|ha|hp):/.test(t.id) ? t.id.slice(3).split('>')[0] : null;
    if (!name) return T ? badge(T) : '';
    let photo = null;
    try {
      const same = (a, b) => App.spots.samePlayer(a, b);
      if (sid === 'basket' || sid === 'hockey') {
        // Nom exact d'abord : « Hutson » ou « Hughes » existent en plusieurs exemplaires dans la ligue.
        const pn = (App[sid + 'Data'] && App[sid + 'Data'].pn) || {};
        const pid = Object.keys(pn).find(k => pn[k] === name) || Object.keys(pn).find(k => same(pn[k], name));
        if (pid && SP.playerPhoto) photo = SP.playerPhoto(pid);
      } else if (SP.scorersFor) {
        const x = SP.scorersFor(t.s === 'a' ? m.away : m.home, sid === 'rugby' ? m : undefined);
        const p = x && x.list.find(q => same(q.name, name));
        photo = p && p.photo;
      }
    } catch (e) { /* pas de photo */ }
    return avatar({ name, photo }, T || SP.team(m.home));
  }

  function dayRecap(list, now) {
    const pulse = dayPulse(list, now);
    const tops = list.filter(m => P().status(m, now).s === 'upcoming').map(m => ({ m, t: topPick(m, true) })).filter(x => x.t && x.t.p)
      .sort((a, b) => (b.t.top ? 1 : 0) - (a.t.top ? 1 : 0) || (b.t.o ? 1 : 0) - (a.t.o ? 1 : 0) || b.t.p - a.t.p).slice(0, 6);
    const items = tops.map(x => `<a class="story k-hi" href="${link('/match/' + x.m.id, { t: 'ia' })}">
        <span class="st-top"><span class="cf ${x.t.top ? 'cf-hi' : 'cf-md'}">${x.t.top ? '✦ Pari du match' : '👀 À surveiller'}</span><em>${U.time(x.m.kickoff)}</em></span>
        <span class="st-pick">${pickFace(x.m, x.t)}<b>${esc(x.t.l)}</b></span>
        <span class="st-m">${esc(P().team(x.m.home).name)} – ${esc(P().team(x.m.away).name)}</span>
        <span class="st-k"><span><small>Chance</small><b>${U.pct(x.t.p, 0)}</b></span>${x.t.o
          ? `<span class="hl"><small>${esc(x.t.b)}</small><b>${U.fmt(x.t.o)}</b></span>` : `<span class="hl soft"><small>${x.t.top ? 'À partir de' : 'Rentable dès'}</small><b>${U.fmt(x.t.f)}</b></span>`}</span></a>`);
    return items.length || pulse ? `<div class="stories" aria-label="À retenir">${pulse}${items.join('')}</div>` : '';
  }
  const DRAW_HINT = 0.29; // au-delà, le nul est presque aussi probable que la victoire d'une des deux équipes

  // ---------- Refonte « stade » ----------
  // Compte à rebours lisible : « 45 min », « 3 h 12 », « 2 j ».
  function untilTxt(ms) {
    if (ms < 3600e3) return `${Math.max(1, Math.round(ms / 60e3))} min`;
    if (ms < 48 * 3600e3) return `${Math.floor(ms / 3600e3)} h ${String(Math.floor((ms % 3600e3) / 60e3)).padStart(2, '0')}`;
    return `${Math.round(ms / 864e5)} j`;
  }
  // Anneau de chance (SVG).
  function ring(p, cls = '') {
    const r = 19, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, p));
    return `<span class="ring ${cls}" role="img" aria-label="Chance ${U.pct(p, 0)}"><svg viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="${r}" class="bg"/><circle cx="23" cy="23" r="${r}" class="fg" stroke-dasharray="${(c * v).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 23 23)"/></svg><b>${Math.round(p * 100)}<small>%</small></b></span>`;
  }

  // Scène d'accueil d'un sport : le terrain en 3D, le pari du jour en grand, le prochain match en compte à rebours.
  function stadium(list, now, day) {
    const sp = S();
    const up = list.filter(m => P().status(m, now).s === 'upcoming');
    const live = list.filter(m => ['live', 'ht'].includes(P().status(m, now).s));
    const picks = list.filter(m => P().status(m, now).s !== 'ft').map(m => ({ m, t: topPick(m, true) })).filter(x => x.t && x.t.p != null)
      .sort((a, b) => (b.t.top ? 1 : 0) - (a.t.top ? 1 : 0) || (b.t.o ? 1 : 0) - (a.t.o ? 1 : 0) || b.t.p - a.t.p);
    const best = picks[0];
    const next = up.filter(m => m.kickoff > now).sort((a, b) => a.kickoff - b.kickoff)[0];
    const done = list.filter(m => P().status(m, now).s === 'ft').map(m => topOk(m, now)).filter(x => x != null);
    const nTop = picks.filter(x => x.t.top).length;
    const today = day === U.dayKey(now);
    const pickHtml = best ? (() => {
      const { m, t } = best, H = P().team(m.home), A = P().team(m.away);
      return `<a class="sd-pick${t.top ? '' : ' wt'}" href="${link('/match/' + m.id, { t: 'ia' })}">
        <span class="sd-k">${t.top ? '✦ Le pari du jour' : '👀 À surveiller'}<em>${esc(U.time(m.kickoff))}</em></span>
        <span class="sd-pl">${pickFace(m, t)}<b>${esc(t.l)}</b></span>
        <span class="sd-m">${badge(H)}${esc(H.name)}<i>–</i>${esc(A.name)}${badge(A)}</span>
        <span class="sd-n">${ring(t.p, t.top ? '' : 'wt')}
          <span class="sd-o"><small>${t.o ? esc(t.b || 'Meilleure cote') : t.top ? 'Joue-le dès' : 'Rentable dès'}</small><b>${U.fmt(t.o || t.f)}</b>${t.o && t.p ? `<em>${U.signedPct(t.p * t.o - 1, 0)}</em>` : ''}</span></span>
      </a>`;
    })() : `<div class="sd-pick none"><span class="sd-k">✦ Le pari du jour</span><b class="sd-none">Rien à jouer ${today ? "aujourd'hui" : 'ce jour-là'}</b>
        <p>Aucun pari ne vaut le coup d'après nos stats. Mieux vaut passer son tour que jouer perdant.</p></div>`;
    const others = picks.slice(1, 4);
    return `<section class="stad" aria-label="${esc(sp.name)} : le pari du jour">
      <div class="sd-scene" aria-hidden="true"><div class="sd-floor"><i class="sd-surf"></i><i class="sd-lines"></i></div>
        <span class="sd-ball">${sp.icon || ''}</span><i class="sd-shadow"></i><i class="sd-beam b1"></i><i class="sd-beam b2"></i></div>
      <div class="sd-in">
        <div class="sd-l">
          <span class="sd-eyebrow">${esc(U.dayLabel(day))} · ${list.length} match${list.length > 1 ? 's' : ''}</span>
          <h1 class="sd-title">${esc(sp.name)}</h1>
          ${pickHtml}
        </div>
        <div class="sd-r">
          ${next ? `<a class="sd-next" href="${link('/match/' + next.id)}"><small>Prochain match</small><b data-until="${next.kickoff}">${untilTxt(next.kickoff - now)}</b>
            <span>${badge(P().team(next.home))}${esc(P().team(next.home).short || P().team(next.home).name)}<i>–</i>${esc(P().team(next.away).short || P().team(next.away).name)}${badge(P().team(next.away))}</span></a>`
            : live.length ? `<div class="sd-next live"><small>En ce moment</small><b>${live.length} en direct</b></div>` : `<div class="sd-next"><small>Prochain match</small><b>–</b></div>`}
          <div class="sd-stats">
            <span><b>${nTop}</b><small>pari${nTop > 1 ? 's' : ''} du match</small></span>
            <span class="${live.length ? 'lv' : ''}"><b>${live.length}</b><small>en direct</small></span>
            <span><b>${done.length ? `${done.filter(Boolean).length}/${done.length}` : '–'}</b><small>passés</small></span>
          </div>
          ${others.length ? `<div class="sd-more"><small>Autres paris</small>${others.map(x => `<a href="${link('/match/' + x.m.id, { t: 'ia' })}" class="${x.t.top ? '' : 'wt'}"><b>${esc(x.t.l)}</b><em>${U.pct(x.t.p, 0)}</em></a>`).join('')}</div>` : ''}
        </div>
      </div>
    </section>`;
  }

  // Ligne de match façon tableau d'affichage : heure ou état, les deux équipes, score ou chances, le pari.
  // Météo du match (Open-Meteo) : icône, texte, et un mot quand elle peut peser sur le match.
  function wxIc(c) { return c >= 95 ? '⛈' : c >= 71 && c <= 77 || c === 85 || c === 86 ? '❄️' : c >= 61 || c >= 80 ? '🌧' : c >= 51 ? '🌦' : c >= 45 ? '🌫' : c >= 2 ? '⛅' : c === 1 ? '🌤' : '☀️'; }
  function wxLbl(c) { return c >= 95 ? 'orage' : c >= 71 && c <= 77 || c === 85 || c === 86 ? 'neige' : c >= 80 ? 'averses' : c >= 61 ? 'pluie' : c >= 51 ? 'bruine' : c >= 45 ? 'brouillard' : c >= 2 ? 'nuageux' : 'dégagé'; }
  function wxTxt(w) { return `${wxLbl(w.c)}, ${w.t}°, ${w.pp != null ? `pluie ${w.pp} %, ` : ''}vent ${w.w} km/h${w.city ? ` (${w.city})` : ''}`; }
  function wxTag(m) {
    const w = m.wx;
    if (!w || P().status(m, Date.now()).s === 'ft') return '';
    return `<span class="tag wx" title="Météo prévue au coup d'envoi${w.city ? ', ' + esc(w.city) : ''}">${wxIc(w.c)} ${w.t}° · ${w.pp != null ? `pluie ${w.pp} % · ` : ''}vent ${w.w} km/h</span>`;
  }
  function wxNote(m) {
    const w = m.wx;
    if (!w || P().status(m, Date.now()).s !== 'upcoming') return '';
    const wet = w.mm >= 1.5 || (w.c >= 63 && w.c < 70) || w.c >= 81, wind = w.w >= 35, cold = w.c >= 71 && w.c <= 77;
    if (!wet && !wind && !cold) return '';
    const what = [wet && 'forte pluie', wind && 'vent fort', cold && 'neige'].filter(Boolean).join(' et ');
    const eff = S().id === 'rugby' ? 'moins de jeu à la main, plus de jeu au pied : souvent moins d\u2019essais et de points' : 'ballon plus dur à jouer : souvent un peu moins de buts, plus de matchs fermés';
    return `<p class="wx-note">${wxIc(w.c)} <b>${what[0].toUpperCase() + what.slice(1)} prévu${what.includes('pluie') || what.includes('neige') ? 'e' : ''}</b> : ${eff}. Pense-y avant de jouer un « plus de ».</p>`;
  }

  function sbRow(m, now, ctx = {}, o = {}) {
    const H = P().team(m.home), A = P().team(m.away);
    const st = P().status(m, now), sc = P().score(m, now);
    const live = ['live', 'ht'].includes(st.s), up = st.s === 'upcoming';
    const an = safeAnalyse(m), p = an && an.pred;
    const p1 = p ? p['1'] : null, p2 = p ? p['2'] : null, pX = p && p.X != null && !S().noDraw ? p.X : 0;
    const res = st.s === 'ft' && sc ? (sc.h > sc.a ? 'h' : sc.h < sc.a ? 'a' : '') : '';
    const rk = T => { const r = ctx[T.id]; return r ? `<small>${r.rank === 1 ? '1er' : r.rank + 'e'}</small>` : ''; };
    const side = (T, s) => `<span class="sb-tm ${s}${res ? (res === s ? ' win' : ' lose') : ''}">${badge(T)}<span class="nm">${esc(T.name)}</span>${rk(T)}</span>`;
    let center;
    if (sc) center = `<span class="sb-sc${live ? ' lv' : ''}"><b>${sc.h}</b><i>–</i><b>${sc.a}</b></span>`;
    else if (p1 != null && p2 != null) {
      const [a, x, b] = pct3(p1, pX, p2);
      center = `<span class="sb-pr" role="img" aria-label="Chances : ${esc(H.name)} ${a}${pX > 0.005 ? `, nul ${x}` : ''}, ${esc(A.name)} ${b}">
        <span class="sb-pn"><b class="${p1 >= p2 ? 'fav' : ''}">${a}</b>${pX > 0.005 ? `<em>${x}</em>` : ''}<b class="${p2 > p1 ? 'fav' : ''}">${b}</b></span>
        <span class="sb-bar"><i class="bh" style="flex:${p1}"></i>${pX > 0.005 ? `<i class="bx" style="flex:${pX}"></i>` : ''}<i class="ba" style="flex:${p2}"></i></span></span>`;
    } else center = '<span class="sb-vs">VS</span>';
    // Le pari : à venir, celui conseillé ; fini, s'il est passé.
    let pick = '';
    const t = topPick(m, true);
    if (up && t && t.p != null) pick = `<span class="sb-pk${t.top ? '' : ' wt'}"><i>${t.top ? '✦' : '👀'}</i><b>${esc(t.l)}</b><em>${U.pct(t.p, 0)}</em></span>`;
    else if (st.s === 'ft') {
      const rec = P().pred ? P().pred(m.id) : null;
      if (rec && rec.sp && sc && App.spots) {
        const scd = App.spots.scoredOf(m);
        const js = rec.sp.map(x => ({ x, ok: App.spots.judge(x, sc, scd, m) })).filter(j => j.ok != null);
        const top = js.find(j => j.x.top);
        const k = js.filter(j => j.ok).length;
        if (js.length) pick = `<span class="sb-done">${top ? `<i class="${top.ok ? 'y' : 'n'}" title="Pari du match : ${esc(top.x.l)}">${top.ok ? '✓' : '✗'}</i>` : ''}<b>${k}/${js.length}</b><small>paris passés</small></span>`;
      }
    }
    const when = live ? statusHtml(m, now) : up ? `<b>${U.time(m.kickoff)}</b>${o.date ? `<small>${esc(U.shortDate(m.kickoff))}</small>` : ''}` : st.s === 'off' ? '<small>Reporté</small>' : '<small>Terminé</small>';
    const L = o.league ? P().league(m.league) : null;
    return `<a class="sb${live ? ' is-live' : ''}${st.s === 'ft' ? ' is-ft' : ''}" href="${link('/match/' + m.id)}">
      <span class="sb-t">${when}${L ? `<small class="sb-lg">${esc(L.name)}</small>` : ''}${m.wx && up ? `<small class="sb-wx" title="${esc(wxTxt(m.wx))}">${wxIc(m.wx.c)} ${m.wx.t}°</small>` : ''}</span>
      ${side(H, 'h')}${center}${side(A, 'a')}
      <span class="sb-p">${pick}</span><span class="sb-go" aria-hidden="true">›</span></a>`;
  }

  // Classement d'une compétition, pour afficher « 3e · 32 pts » sous chaque équipe.
  function rankCtx(leagueId) {
    const out = {};
    try { P().standings(leagueId).forEach((x, i) => { if (x.p) out[x.team.id] = { rank: i + 1, pts: x.pts, x }; }); } catch (e) { /* coupe sans classement */ }
    return out;
  }
  function safeAnalyse(m) {
    try { return S().analyse(m); } catch (e) { return null; }
  }
  const ord = n => (n === 1 ? '1er' : `${n}e`);
  // Forme en carrés avec la lettre (V / N / D), du plus ancien au plus récent.
  function formPills(teamId, before, n = 5) {
    const f = P().form(teamId, n, before).reverse();
    return f.length ? `<span class="pills sm" aria-label="Forme : ${f.map(x => x.res).join(' ')}">${f.map(x => `<span class="pill ${x.res}" title="${esc(x.opp.name)} ${x.gf}-${x.ga}">${x.res}</span>`).join('')}</span>` : '';
  }
  // Barre 1 / N / 2 d'un match (bleu domicile, gris nul, orange extérieur).
  // 1 / N / 2 en texte, arrondis pour faire 100 % au total (nul ignoré sous 0,5 %).
  const pct3 = (p1, pX, p2) => U.pcts([p1, pX > 0.005 ? pX : 0, p2]);
  const favPct = (k, p1, pX, p2) => pct3(p1, pX, p2)[{ 1: 0, X: 1, 2: 2 }[k]];
  function probSplit(H, A, p1, pX, p2, o = {}) {
    const [t1, tX, t2] = pct3(p1, pX, p2);
    return C().split([
      { v: p1, cls: 's-h', label: H.name, txt: t1 },
      ...(pX > 0.005 ? [{ v: pX, cls: 's-x', label: 'Match nul', txt: tX }] : []),
      { v: p2, cls: 's-a', label: A.name, txt: t2 },
    ], { aria: `Probabilités : ${H.name} ${t1}${pX > 0.005 ? `, nul ${tX}` : ''}, ${A.name} ${t2}`, ...o });
  }
  // Niveau de confiance d'un pronostic, d'après la probabilité du favori (seuils propres à chaque sport :
  // au rugby le nul est rare et les favoris gagnent plus souvent).
  App.confidence = (p, sportId) => {
    if (!p || p['1'] == null || p['2'] == null) return null;
    const top = Math.max(p['1'], p['2']);
    const [hi, lo] = (App.sports[sportId] && App.sports[sportId].conf) || (sportId === 'rugby' ? [0.75, 0.6] : [0.6, 0.45]);
    return top >= hi ? { k: 'hi', label: 'Confiance forte' } : top >= lo ? { k: 'mid', label: 'Confiance moyenne' } : { k: 'low', label: 'Match serré' };
  };

  const confTip = c => (c.k === 'low' ? 'Les deux équipes sont proches : un pari sur le vainqueur revient presque à pile ou face.'
    : c.k === 'hi' ? 'Favori net. Voir sur la page Bilan à quelle fréquence ces favoris gagnent vraiment.' : 'Favori, sans plus.');

  // Carte d'un match : logos, heure ou score au centre, forme en carrés, barre 1 / N / 2 et cotes.
  // o.date : écrire la date sous l'heure (listes sur plusieurs jours).
  // Bandeau en bas d'une carte de match à venir : le pari du match (ou à surveiller), sa chance et la cote à prendre.
  function pickStrip(m) {
    const t = topPick(m, true);
    if (!t || t.p == null) return '';
    const v = Math.max(0, Math.min(1, t.p));
    return `<div class="mc-pick${t.top ? '' : ' wt'}"><span class="mp-k">${t.top ? '✦' : '👀'}</span>
      <span class="mp-l"><b>${esc(t.l)}</b><i class="mp-bar"><u style="width:${(v * 100).toFixed(0)}%"></u></i></span>
      <span class="mp-n"><b>${U.pct(t.p, 0)}</b><small>${t.o ? `${esc(t.b || '')} ${U.fmt(t.o)}` : `dès ${U.fmt(t.f)}`}</small></span></div>`;
  }

  function matchCard(m, now, ctx = {}, o = {}) {
    const H = P().team(m.home), A = P().team(m.away);
    const st = P().status(m, now), sc = P().score(m, now);
    const an = safeAnalyse(m), p = an && an.pred;
    const p1 = p ? p['1'] : null, p2 = p ? p['2'] : null, pX = p && p.X != null && !S().noDraw ? p.X : 0;
    const up = st.s === 'upcoming', live = ['live', 'ht'].includes(st.s);
    const res = st.s === 'ft' && sc ? (sc.h > sc.a ? '1' : sc.h < sc.a ? '2' : 'X') : null;
    const favK = p1 != null && p2 != null ? (pX > Math.max(p1, p2) ? 'X' : p1 >= p2 ? '1' : '2') : null;
    const row = k => an && an.rows.find(x => x.mk.k === k);
    const odd = k => { const x = row(k); return x && x.best ? U.fmt(x.best.o) : null; };
    const sub = T => {
      const r = ctx[T.id];
      return r ? (S().rankTxt ? S().rankTxt(r.x) : `${ord(r.rank)} · ${r.pts} pts`) : S().cardSub ? S().cardSub(T, m) : esc(P().league(m.league).name);
    };
    const team = (T, s) => `<div class="mc-t ${s}${res && res !== 'X' ? (res === (s === 'h' ? '1' : '2') ? ' win' : ' lose') : ''}">${badge(T)}<b>${esc(T.name)}</b><small>${sub(T)}</small>${formPills(T.id, m.kickoff)}</div>`;
    const center = sc
      ? `<b class="sc">${sc.h}<i>-</i>${sc.a}</b><small>${live ? statusHtml(m, now) : st.s === 'off' ? 'Reporté' : 'Terminé'}</small>`
      : `<b>${st.s === 'off' ? '–' : U.time(m.kickoff)}</b><small>${st.s === 'off' ? 'Reporté' : o.date ? esc(U.shortDate(m.kickoff)) : 'VS'}</small>`;
    const rl = P().roundLabel ? P().roundLabel(m) : '';
    const L = o.league ? P().league(m.league) : null;
    const conf = App.confidence(p, S().id);
    const tags = [
      up && topPick(m) ? `<span class="cf cf-hi" title="${esc(topPick(m).l)}">✦ Pari du match</span>` : '',

    ].join('');
    const o1 = odd('1'), oX = S().noDraw ? null : odd('X'), o2 = odd('2');
    const odds = up && (o1 || o2) ? `<div class="mc-odds"><span class="${favK === '1' ? 'top' : ''}"><i>1</i>${o1 || '–'}</span>${oX ? `<span class="${favK === 'X' ? 'top' : ''}"><i>N</i>${oX}</span>` : ''}<span class="${favK === '2' ? 'top' : ''}"><i>2</i>${o2 || '–'}</span></div>` : '';
    return `<a class="mc${live ? ' is-live' : ''}" href="${link('/match/' + m.id)}">
      <div class="mc-top">${L ? `<span class="tag lg"${rl ? ` title="${esc(rl)}"` : ''}>${lgIcon(L)}${esc(L.name)}</span>` : rl ? `<span class="tag">${esc(rl)}</span>` : ''}<span class="sp"></span>${tags}</div>
      <div class="mc-mid">${team(H, 'h')}<div class="mc-c">${center}</div>${team(A, 'a')}</div>
      ${p1 != null && p2 != null ? probSplit(H, A, p1, pX, p2) : ''}
      ${odds}
      ${up ? pickStrip(m) : ''}
      ${st.s === 'ft' ? betsDone(m, now) : ''}
    </a>`;
  }

  // « Mes équipes » : le match en cours ou le prochain match de chaque équipe favorite.
  function favSection(now, lg) {
    const favs = App.store.favs().filter(id => P().team(id));
    if (!favs.length) return '';
    const seen = new Set(), list = [];
    for (const id of favs) {
      const ms = P().matches().filter(m => (m.home === id || m.away === id) && (!lg || m.league === lg));
      const cur = ms.find(m => ['live', 'ht'].includes(P().status(m, now).s)) ||
        ms.find(m => P().status(m, now).s === 'upcoming');
      if (cur && !seen.has(cur.id)) { seen.add(cur.id); list.push(cur); }
    }
    if (!list.length) return '';
    list.sort((a, b) => a.kickoff - b.kickoff);
    return `<section class="lgroup"><div class="lg-h"><span class="star" aria-hidden="true">★</span><b>Mes équipes</b><small>prochain match</small></div>
      <div class="sb-list">${list.map(m => sbRow(m, now, rankCtx(m.league), { date: true })).join('')}</div></section>`;
  }

  function matchRow(m, now, an, withDate) {
    const H = P().team(m.home), A = P().team(m.away);
    const sc = P().score(m, now);
    const st = P().status(m, now);
    const won = st.s === 'ft' ? (m.fh > m.fa ? 'h' : m.fh < m.fa ? 'a' : '') : '';
    let odds = '';
    if (an) {
      odds = an.rows.slice(0, 3).map(x => {
        const tip = x.best ? `Cote ${U.fmt(x.best.o)} chez ${x.best.book.name} · proba ${U.pct(x.p, 0)}` : '';
        return `<span class="odd" title="${esc(tip)}">${x.best ? U.fmt(x.best.o) : '–'}</span>`;
      }).join('');
    } else {
      odds = '<span class="odd">–</span><span class="odd">–</span><span class="odd">–</span>';
    }
    return `<a class="mrow${['live', 'ht'].includes(st.s) ? ' is-live' : ''}" href="${link('/match/' + m.id)}">
      <span class="st">${withDate && P().status(m, now).s === 'upcoming' ? `<small class="dt">${esc(U.shortDate(m.kickoff))}</small>` : ''}${statusHtml(m, now)}</span>
      <span class="teams">
        <span class="tm${won === 'h' ? ' w' : ''}">${badge(H)}<span class="nm">${esc(H.name)}</span><b>${sc ? sc.h : ''}</b></span>
        <span class="tm${won === 'a' ? ' w' : ''}">${badge(A)}<span class="nm">${esc(A.name)}</span><b>${sc ? sc.a : ''}</b></span>
      </span>
      <span class="odds">${odds}</span>
    </a>`;
  }

  // ---------- Fiche match ----------
  function match(el, r) {
    const m = P().match(r.parts[1]);
    if (!m) { el.innerHTML = empty('Match introuvable. <a href="#/">Retour aux matchs</a>'); return; }
    const now = Date.now();
    const H = P().team(m.home), A = P().team(m.away), L = P().league(m.league);
    const sc = P().score(m, now);
    const tabs = S().tabs || [
      { id: 'analyse', label: 'Analyse' }, { id: 'ia', label: '✦ IA' }, { id: 'cotes', label: 'Cotes' },
      { id: 'forme', label: 'Forme' }, { id: 'classement', label: 'Classement' },
    ];
    // Onglet inconnu pour ce sport (lien d'un autre sport, adresse modifiée) : on revient à l'analyse.
    const tab = tabs.some(t => t.id === r.q.t) ? r.q.t : 'analyse';
    const goals = P().goalsSoFar(m, now);

    let html = `<a class="back" href="${link('/', { d: U.dayKey(m.kickoff) })}">← Tous les matchs</a>
    <section class="card mhead stadhead"><div class="sd-scene" aria-hidden="true"><div class="sd-floor"><i class="sd-surf"></i><i class="sd-lines"></i></div><i class="sd-beam b1"></i><i class="sd-beam b2"></i><i class="sh-glow h"></i><i class="sh-glow a"></i></div>${matchHead(m, H, A, L, sc, now)}
      ${S().views && S().views.headEvents ? S().views.headEvents(m, H, A, now) : ''}
      ${goals.length ? `<ul class="goals">${goals.map(g =>
        `<li class="${g.side}"><b>${g.min}'</b> ⚽ ${g.p ? `${g.pen ? 'Penalty' : 'But'} · ${esc(g.p)} <span class="mute">(${esc((g.side === 'home' ? H : A).short || (g.side === 'home' ? H : A).name)})</span>` : `But ${esc((g.side === 'home' ? H : A).name)}`}</li>`).join('')}</ul>` : ''}
    </section>`;

    html += `<div class="mtabs">${chips(tabs, tab, id => link('/match/' + m.id, { t: id }))}</div>`;

    const SV = S().views || {};
    if ((tab === 'analyse' || tab === 'ia') && App.lineups) html += App.lineups.block(m, H, A);
    if ((tab === 'analyse' || tab === 'ia' || tab === 'score') && App.usLineups) html += App.usLineups.block(m, H, A);
    if ((tab === 'analyse' || tab === 'ia') && m.inj && P().status(m, now).s === 'upcoming' && !(App.lineups && App.lineups.get(m))) html += injBlock(m, H, A);
    if (tab === 'ia') html += (SV.iaTab || iaTab)(m, H, A, now);
    else if (tab === 'cotes') html += oddsTab(m);
    else if (tab === 'forme') html += (SV.formTab || formTab)(m, H, A);
    else if (tab === 'classement') html += standingsTable(m.league, [m.home, m.away]);
    else if (SV.extraTabs && SV.extraTabs[tab]) html += SV.extraTabs[tab](m, H, A, now);
    else html += (SV.analyseTab || analyseTab)(m, H, A, now);
    el.innerHTML = html;
  }

  // En-tête de la fiche : les deux équipes en grand, les probabilités en très gros, la barre 1 / N / 2,
  // puis des tuiles chiffrées (avec une jauge quand c'est une probabilité).
  function matchHead(m, H, A, L, sc, now) {
    const an = safeAnalyse(m), p = an && an.pred;
    const ctx = rankCtx(m.league);
    const st = P().status(m, now);
    const p1 = p ? p['1'] : null, p2 = p ? p['2'] : null, pX = p && p.X != null && !S().noDraw ? p.X : 0;
    const favSide = p1 != null ? (p1 >= p2 ? 'h' : 'a') : null;
    const conf = App.confidence(p, S().id);
    const sub = T => {
      const r = ctx[T.id];
      return r ? (S().rankTxt ? S().rankTxt(r.x) : `${ord(r.rank)} · ${r.pts} pts`) : S().cardSub ? S().cardSub(T, m) : esc(L.name);
    };
    const team = (T, s) => `<div class="mh-team ${s}">${badge(T, true)}<span class="nm">${teamLink(T)}${favBtn(T)}</span>
      <small>${sub(T)}</small>${formPills(T.id, m.kickoff)}</div>`;
    const mid = sc
      ? `<div class="big">${sc.h}<i>-</i>${sc.a}</div><small>${statusLong(m, now)}</small>`
      : `<div class="mh-ko">${st.s === 'off' ? '–' : U.time(m.kickoff)}</div><small>${st.s === 'off' ? 'Reporté' : esc(U.dayLabel(U.dayKey(m.kickoff)))}</small>${st.s === 'upcoming' && m.kickoff - now < 48 * 3600e3 && m.kickoff > now ? `<span class="mh-cd" data-until="${m.kickoff}" data-pre="dans ">dans ${m.kickoff - now < 3600e3 ? Math.max(1, Math.round((m.kickoff - now) / 60e3)) + ' min' : Math.floor((m.kickoff - now) / 3600e3) + ' h ' + String(Math.round(((m.kickoff - now) % 3600e3) / 60e3)).padStart(2, '0')}</span>` : ''}`;
    const rl = P().roundLabel ? P().roundLabel(m) : '';
    const hh = P().h2h(m.home, m.away, m.kickoff);
    let hw = 0, hl = 0;
    for (const x of hh) { const gh = x.home === m.home ? x.fh : x.fa, ga = x.home === m.home ? x.fa : x.fh; if (gh > ga) hw++; else if (gh < ga) hl++; }
    const unit = S().unit || 'buts';
    const mu = an && (an.mu || null);
    const tiles = [];
    if (ctx[H.id] && ctx[A.id]) tiles.push(['Classement', `${ord(ctx[H.id].x.crank || ctx[H.id].rank)} – ${ord(ctx[A.id].x.crank || ctx[A.id].rank)}`, '']);
    if (hh.length) tiles.push(['Face-à-face', `${hw} – ${hl}`, `${hh.length} match${hh.length > 1 ? 's' : ''}${hh.length - hw - hl ? ` · ${hh.length - hw - hl} nul${hh.length - hw - hl > 1 ? 's' : ''}` : ''}`]);
    if (mu) tiles.push([`${unit[0].toUpperCase()}${unit.slice(1)} attendus`, `${U.fmt(mu.h, mu.h >= 20 ? 0 : 1)} – ${U.fmt(mu.a, mu.a >= 20 ? 0 : 1)}`, '']);
    if (p && p.O25 != null) tiles.push(['Plus de 2,5 buts', U.pct(p.O25, 0), '', p.O25]);
    if (p && p.BTTS_Y != null) tiles.push(['Les deux marquent', U.pct(p.BTTS_Y, 0), '', p.BTTS_Y]);
    if (S().headTiles && an) tiles.push(...S().headTiles(m, H, A, an));
    const prob = p1 != null && p2 != null ? `<div class="mh-prob">
        <div class="mh-pn"><b class="h">${pct3(p1, pX, p2)[0]}</b>${pX > 0.005 ? `<span><b>${pct3(p1, pX, p2)[1]}</b>nul</span>` : '<span></span>'}<b class="a">${pct3(p1, pX, p2)[2]}</b></div>
        ${probSplit(H, A, p1, pX, p2, { thin: true, focus: true })}
        ${an.market && an.market['1'] != null && an.model && an.model['1'] != null ? `<p class="mh-src">Chances des bookmakers (marge retirée) · notre modèle : ${pct3(an.model['1'], an.model.X || 0, an.model['2']).join(' / ')}</p>` : ''}</div>` : '';
    return `<div class="mh-tags"><span class="tag">${lgIcon(L)} ${esc(L.name)}</span>${rl ? `<span class="tag">${esc(rl)}</span>` : ''}${wxTag(m)}</div>${wxNote(m)}
      <div class="mh-board">${team(H, 'h')}<div class="mh-mid">${mid}</div>${team(A, 'a')}</div>
      ${prob}
      ${tiles.length ? `<div class="kt">${tiles.map(t => `<div><span class="lbl">${t[0]}</span><b>${t[1]}</b>${t[2] ? `<small>${esc(t[2])}</small>` : ''}${t[3] != null ? C().meter(t[3], { label: `${t[0]} ${t[1]}` }) : ''}</div>`).join('')}</div>` : ''}`;
  }

  // Grille des scores (carte de chaleur) : buts de l'équipe à domicile en lignes (5 en haut),
  // buts de l'équipe à l'extérieur en colonnes. Le score le plus probable est entouré en volt, le score final en blanc.
  function scoreGrid(r, H, A, sc) {
    const max = Math.max(...r.grid.flat());
    const best = r.top[0].s;
    const cell = (h, a) => {
      const p = r.grid[h][a];
      const real = sc && sc.h === h && sc.a === a;
      const cls = [C().heat(p / max).cls, real ? 'real' : '', `${h}-${a}` === best ? 'top' : ''].filter(Boolean).join(' ');
      return `<td class="${cls}" tabindex="0" data-tip="${esc(U.pct(p, 1))}|${esc(`${H.short} ${h} – ${a} ${A.short}`)}">${p >= 0.0005 ? U.fmt(p * 100, 1) : '<0,1'}<small>%</small></td>`;
    };
    return `<div class="scroll"><table class="sgrid" aria-label="Probabilité de chaque score (en %)">
        <tbody>${[5, 4, 3, 2, 1, 0].map(h => `<tr><th scope="row">${h}</th>${[0, 1, 2, 3, 4, 5].map(a => cell(h, a)).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr><th></th>${[0, 1, 2, 3, 4, 5].map(a => `<th>${a}</th>`).join('')}</tr></tfoot>
      </table></div>
      <div class="sgrid-leg"><span><b class="hk"></b>↑ ${esc(H.short)}</span><span><b class="ak"></b>→ ${esc(A.short)}</span><span>% de chances<i></i></span>${sc ? '<span><b class="rk"></b>score final</span>' : ''}</div>`;
  }

  // Prédiction : le match simulé 100 000 fois (voir js/sim.js), en tuiles.
  function simCard(m, H, A, an, sc) {
    const r = App.sim.forMatch(m, an.pred);
    const pr = an.pred || {};
    // 1 / N / 2, plus de 2,5 buts et « les deux marquent » : les probabilités de l'analyse (celles de l'en-tête et
    // de la liste des paris) ; la simulation donne le reste (scores, minutes, buteurs).
    const q = (k, alt) => (pr[k] != null ? pr[k] : alt);
    const out = [['1', q('1', r.p1), H], ['X', q('X', r.pX), null], ['2', q('2', r.p2), A]].sort((a, b) => b[1] - a[1]);
    const fav = out[0];
    const o25 = q('O25', r.o25), btts = q('BTTS_Y', r.btts);
    const lbl = { 1: H.short, N: 'Nul', 2: A.short };
    const n = r.n.toLocaleString('fr-FR');
    const favT = fav[2];
    const goals = r.goals.map((g, i) => ({ label: i === 6 ? '6+' : String(i), v: g, txt: U.pct(g, 0), tip: `${i === 6 ? '6 buts ou plus' : `${i} but${i > 1 ? 's' : ''}`} dans le match` }));
    const ov = [
      { label: '+1,5 buts', v: r.o15, txt: U.pct(r.o15, 0) },
      { label: '+2,5 buts', v: o25, txt: U.pct(o25, 0) },
      { label: '+3,5 buts', v: r.o35, txt: U.pct(r.o35, 0) },
      { label: 'Les deux marquent', v: btts, txt: U.pct(btts, 0) },
    ];
    const noGoal = Math.max(0, 1 - r.firstH - r.firstA);
    const ht = r.htft.slice(0, 4);
    return `<div class="bento sim">
      ${potmMini(m, H, A)}
      <section class="card pad c3 b-score">
        <span class="kicker">Score le plus probable</span>
        <div class="hero-n">${r.top[0].s.replace('-', '–')}</div>
        <span class="hero-s"><b>${U.pct(r.top[0].p, 0)}</b> des simulations</span>
        <div class="tops">${r.top.slice(1, 4).map(x => `<span data-tip="${esc(U.pct(x.p, 1))}|score ${esc(x.s)}"><b>${x.s.replace('-', '–')}</b>${U.pct(x.p, 0)}</span>`).join('')}</div>
      </section>
      <section class="card pad c4 b-xg">
        <span class="kicker">Buts attendus</span>
        <div class="xg"><b class="h">${U.fmt(r.lh, 1)}</b><i>–</i><b class="a">${U.fmt(r.la, 1)}</b></div>
        ${C().split([{ v: r.lh, cls: 's-h', label: `${H.short} : buts attendus`, txt: U.fmt(r.lh, 1) }, { v: r.la, cls: 's-a', label: `${A.short} : buts attendus`, txt: U.fmt(r.la, 1) }], { thin: true })}
        <div class="split-k"><span><i class="s-h"></i>${esc(H.short)}</span><span><i class="s-a"></i>${esc(A.short)}</span></div>
      </section>
      <section class="card pad c7">
        <h3>Chaque score</h3>
        ${scoreGrid(r, H, A, sc)}
      </section>
      <section class="card pad c5">
        <h3>Buts dans le match</h3>
        ${C().cols(goals, { h: 120, label: 'Nombre de buts dans le match' })}
        <div class="sp16"></div>
        ${C().meters(ov)}
      </section>
      <section class="card pad c6">
        <h3>Qui ouvre le score</h3>
        ${C().split([
          { v: r.firstH, cls: 's-h', label: H.short, txt: U.pct(r.firstH, 0) },
          { v: noGoal, cls: 's-x', label: 'Aucun but', txt: U.pct(noGoal, 0) },
          { v: r.firstA, cls: 's-a', label: A.short, txt: U.pct(r.firstA, 0) }], { big: true, focus: true })}
        ${C().splitKey([{ cls: 's-h', label: H.short }, { cls: 's-x', label: 'Aucun but' }, { cls: 's-a', label: A.short }])}
        <div class="sp16"></div>
        <h4 class="lbl">Ne prend pas de but</h4>
        ${C().meters([{ label: esc(H.short), v: r.csH, txt: U.pct(r.csH, 0), cls: 'h' }, { label: esc(A.short), v: r.csA, txt: U.pct(r.csA, 0), cls: 'a' }])}
      </section>
      <section class="card pad c6">
        <h3>Mi-temps / fin</h3>
        ${C().hbars(ht.map((x, i) => ({ label: `${esc(lbl[x.k[0]])} / ${esc(lbl[x.k[2]])}`, v: x.p, txt: U.pct(x.p, 0), cls: i ? 'dim' : '', tip: `${U.pct(x.p, 1)}|mi-temps ${lbl[x.k[0]]}, fin ${lbl[x.k[2]]}` })), { wide: true })}
        <div class="sp16"></div>
        ${C().meters([
          { label: 'But en 1re mi-temps', v: r.htGoal, txt: U.pct(r.htGoal, 0) },
          { label: `${esc(H.short)} mène à la pause`, v: r.htLeadH, txt: U.pct(r.htLeadH, 0), cls: 'h' },
          { label: `${esc(A.short)} mène à la pause`, v: r.htLeadA, txt: U.pct(r.htLeadA, 0), cls: 'a' }])}
      </section>
    </div>
    ${scorersBlock(r, H, A, m)}
    <details class="card pad more"><summary><b>Autres paris</b><span>double chance, écarts, mi-temps…</span></summary>
      <div class="scroll"><table class="tbl extra">
        <thead><tr><th>Pari</th><th class="r">Proba</th><th class="r">Cote juste</th></tr></thead>
        <tbody>${extraBets(r, H, A).map(([t, p]) => `<tr><td>${esc(t)}</td><td class="r">${U.pct(p, 0)}</td><td class="r"><b>${p > 0.005 ? U.fmt(1 / p) : '–'}</b></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="note">Cote juste = à partir de cette cote, le pari devient rentable.</p>
    </details>`;
  }

  // Photo du joueur (TheSportsDB) ; sans photo ou si elle ne charge pas : ses initiales.
  function avatar(p, T) {
    const ini = p.name.split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const fb = `<span class="ava ini" style="--h:${U.hue(T.name)}"${p.photo ? ' hidden' : ''} aria-hidden="true">${esc(ini)}</span>`;
    if (!p.photo) return fb;
    return `<img class="ava" src="${esc(p.photo)}" alt="" loading="lazy" onerror="this.hidden=true;this.nextElementSibling.hidden=false">${fb}`;
  }

  // Buteurs potentiels : dans chaque simulation, chaque but est attribué à un joueur
  // au prorata de ses buts de la saison.
  // Étiquette « titulaire / remplaçant / pas sur la feuille » d'après les compositions officielles (foot).
  function luTag(m, s, name) {
    if (!m) return '';
    const lu = App.lineups && App.lineups.get(m);
    if (lu) return App.lineups.tag(App.lineups.status(lu, s, name));
    const p = injOf(m, s, name);
    return p ? `<span class="lu-tag ${p.q ? 'bn' : 'ab'}">${p.q ? '⚠ incertain' : '✕ ' + esc(p.r.toLowerCase())}</span>` : '';
  }
  // Joueur dans la liste des blessés / suspendus (API-Sports écrit « L. Miller ») : même nom, même initiale.
  function injOf(m, s, name) {
    const list = m && m.inj && m.inj[s === 'a' || s === 'away' ? 'a' : 'h'];
    if (!list) return null;
    const st = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/\s+/);
    const a = st(name);
    return list.find(p => { const b = st(p.n); return b[b.length - 1] === a[a.length - 1] && (b.length < 2 || a.length < 2 || b[0][0] === a[0][0]); }) || null;
  }
  function injBlock(m, H, A) {
    const col = (T, s, list) => `<div class="lu-col ${s}"><div class="scl-h">${badge(T)}<span>${esc(T.name)}</span><b class="lu-f">${list.length} absent${list.length > 1 ? 's' : ''}</b></div>
      ${list.length ? `<ul class="inj-l">${list.map(p => `<li><span>${esc(p.n)}</span><span class="lu-tag ${p.q ? 'bn' : 'ab'}">${p.q ? 'incertain · ' : ''}${esc(p.r)}</span></li>`).join('')}</ul>` : '<p class="mute small">Aucun absent signalé.</p>'}</div>`;
    return `<section class="card pad lu"><div class="sim-head"><h3>Blessés et suspendus</h3><span class="tag">API-Sports</span></div>
      <div class="lu-grid">${col(H, 'h', m.inj.h || [])}${col(A, 'a', m.inj.a || [])}</div>
      <p class="sp-note">Connus la veille du match. Les compositions officielles les remplacent 1 h avant le coup d'envoi.</p></section>`;
  }

  function scorersBlock(r, H, A, m) {
    if (!r.scorers) return '';
    const list = (T, s, arr) => {
      const top = arr.slice().sort((a, b) => b.any - a.any).slice(0, 5);
      const max = top.length ? top[0].any : 1;
      return `<section class="card pad c6"><div class="scl-h">${badge(T)}<span>${esc(T.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
        ${top.length ? `<div class="scl">${top.map(p => `<div data-tip="${esc(U.pct(p.any, 0))}|${esc(`${p.name} marque · 1er buteur ${U.pct(p.first, 0)} · doublé ${U.pct(p.two, 0)}`)}">${avatar(p, T)}
          <span class="scn"><b>${esc(p.name)}</b>${luTag(m, s, p.name)}<small>${p.g} but${p.g > 1 ? 's' : ''} en ${p.pm} match${p.pm > 1 ? 's' : ''}${p.pen ? ` · ${p.pen} pen.` : ''}</small>${C().meter(p.any, { cls: s, label: `${p.name} ${U.pct(p.any, 0)}` })}</span>
          <b>${U.pct(p.any, 0)}</b></div>`).join('')}</div>` : '<p class="mute small">Pas de données.</p>'}
      </section>`;
    };
    return `<div class="sec-h"><h2>Buteurs</h2><span>probabilité de marquer · photos TheSportsDB</span></div>
      <div class="bento">${list(H, 'h', r.scorers.home)}${list(A, 'a', r.scorers.away)}</div>`;
  }

  // Paris dérivés de la simulation : double chance, remboursé si nul, écarts, buts par équipe, mi-temps.
  function extraBets(r, H, A) {
    return [
      [`Double chance : ${H.name} ou nul`, r.p1 + r.pX],
      [`Double chance : ${A.name} ou nul`, r.p2 + r.pX],
      [`Double chance : ${H.name} ou ${A.name}`, r.p1 + r.p2],
      [`Remboursé si nul : ${H.name}`, r.p1 / (r.p1 + r.p2)],
      [`Remboursé si nul : ${A.name}`, r.p2 / (r.p1 + r.p2)],
      [`${H.name} gagne sans encaisser`, r.wtnH],
      [`${A.name} gagne sans encaisser`, r.wtnA],
      [`${H.name} gagne par 2 buts ou plus`, r.by2H],
      [`${A.name} gagne par 2 buts ou plus`, r.by2A],
      [`${H.name} marque 2 buts ou plus`, r.twoH],
      [`${A.name} marque 2 buts ou plus`, r.twoA],
      ['Au moins un but en 1re mi-temps', r.htGoal],
      [`${H.name} mène à la mi-temps`, r.htLeadH],
      [`${A.name} mène à la mi-temps`, r.htLeadA],
      ...r.top.slice(0, 3).map(x => [`Score exact ${x.s}`, x.p]),
    ];
  }

  // Analyse IA : texte écrit à l'avance (site GitHub, voir scripts/ai.mjs),
  // ou demandé à la volée dans l'artifact (bouton « Demander à l'IA », géré dans app.js).
  // Le texte arrive en parties « ## Titre » suivies d'un paragraphe ; la dernière est « Notre idée de pari ».
  function aiParts(text) {
    const parts = [];
    for (const raw of String(text).split('\n')) {
      const l = raw.trim().replace(/\*\*/g, '');
      if (!l) continue;
      const head = l.match(/^#{1,4}\s*(.*)$/);
      if (head) { parts.push({ title: head[1].trim(), lines: [] }); continue; }
      if (!parts.length) parts.push({ title: '', lines: [] });
      parts[parts.length - 1].lines.push(l.replace(/^[•*-]\s+/, '• '));
    }
    return parts.filter(p => p.title || p.lines.length);
  }
  // Les chiffres du texte ressortent : pourcentages, scores, décimales (« 47 % », « 2-1 », « 1,6 »).
  const NUM = /(\d+(?:[,.]\d+)?\s?%|\d+\s?[-–]\s?\d+|\d+,\d+)/;
  const hl = s => String(s).split(NUM).map((x, i) => (i % 2 ? `<b>${esc(x)}</b>` : esc(x))).join('');
  // Première phrase d'un paragraphe, et la suite (qu'on lit en dépliant).
  function lead(s) {
    const x = s.match(/^(.{40,}?[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ«"])/);
    return x ? [x[1], s.slice(x[0].length)] : [s, ''];
  }

  // Onglet IA : les paris à repérer (pas le vainqueur : les buts, les buteurs, les cotes trop généreuses),
  // les buteurs qui aiment marquer contre l'adversaire, puis l'avis rédigé par l'IA.
  function iaTab(m, H, A, now) {
    const st = P().status(m, now).s;
    const sc = st === 'ft' ? P().score(m, now) : null;
    const X = App.spots.build(m, now);
    // Match joué : les paris tels qu'enregistrés avant le coup d'envoi (scripts/preds.mjs), vérifiés avec le score et les buteurs.
    const rec = st === 'ft' && P().pred ? P().pred(m.id) : null;
    const scored = st === 'ft' ? App.spots.scoredOf(m) : null;
    const list = rec && rec.sp ? rec.sp.map(x => ({
      id: x.id, label: x.l, cat: x.c, side: x.s, p: x.p || 0, noProb: x.p == null, fair: x.p ? 1 / x.p : null, target: x.f,
      best: x.o ? { o: x.o, book: { name: x.b } } : null, value: x.o && x.p ? x.p * x.o - 1 : null, ev: [], mkt: x.q,
      hist: x.hot ? { m: 2 } : null, top: !!x.top, watch: !!x.w, est: x.e, player: /^(sc|tr|pp):/.test(x.id) ? { name: x.id.slice(3).split('>')[0] } : null, T: x.s === 'a' ? A : H,
    })) : X.list.slice(0, 7);
    const n = (k, nn) => `<span class="ev-n">${k}/${nn}</span>`;
    const evHtml = e => `<li${e.n && e.k / e.n >= 0.6 ? ' class="hi"' : ''}>${e.n ? n(e.k, e.n) : ''}<i style="--w:${e.n ? Math.round(e.k / e.n * 100) : 0}%"></i><span>${esc(e.txt)}${e.g && e.g > e.k ? ` (${e.g} ${S().id === 'rugby' ? 'essais' : 'buts'})` : ''}</span></li>`;
    const faceOf = s => (s.player ? avatar((X.faces || []).find(x => App.spots.samePlayer(x.name, s.player.name)) || s.player, s.T || (s.side === 'a' ? A : H)) : s.side ? badge(s.side === 'h' ? H : A) : '');
    // Bouton « J'ai joué » : le pari part dans le CARNET (seulement avant le match ou pendant).
    const play = s => (st === 'ft' || !App.playBet) ? '' : `<button type="button" class="tk-play" data-pb="${App.playReg.push({ sid: S().id, matchId: m.id, spot: { id: s.id, l: s.label, s: s.side, side: s.side }, label: s.label,
      match: `${H.name} – ${A.name}`, odds: s.best ? s.best.o : s.est || s.target, f: s.target, p: s.p, stake: 1, kickoff: m.kickoff, cat: s.cat, top: !!s.top, watch: !!s.watch }) - 1}">🎟 J'ai joué</button>`;
    const row = s => {
      const good = s.value != null && s.value >= App.spots.VALUE;
      const ok = sc ? App.spots.judge(s, sc, scored, m) : null;
      const who = faceOf(s);
      const price = good
        ? `<span class="sp-odd"><b>${U.fmt(s.best.o)}</b><small>${esc(s.best.book.name)}</small></span><span class="tag good">cote intéressante ${U.signedPct(s.value, 0)}</span>`
        : s.best ? `<span class="sp-odd"><b>${U.fmt(s.best.o)}</b><small>${esc(s.best.book.name)}</small></span><span class="tag">pas de valeur à cette cote</span>`
        : s.est ? `<span class="sp-odd est"><b>≈ ${U.fmt(s.est)}</b><small>cote estimée</small></span><span class="tag">rentable dès ${U.fmt(s.target)}</span>`
        : `<span class="sp-odd"><b>${U.fmt(s.target)}</b><small>cote à viser</small></span>`;
      return `<div class="spot${good ? ' good' : ''}${s.hist && s.hist.m >= 2 ? ' hot' : ''}">
        <div class="sp-main">
          <span class="sp-cat">${esc(s.cat)}${s.hist && s.hist.m >= 2 ? ' · aime ce match' : ''}</span>
          <div class="sp-name">${who}<b>${esc(s.label)}</b>${ok != null ? `<i class="mc-ok ${ok ? 'y' : 'n'}" aria-label="${ok ? 'passé' : 'perdu'}">${ok ? '✓' : '✗'}</i>` : ''}</div>
          ${s.ev.length ? `<ul class="sp-ev">${s.ev.map(evHtml).join('')}</ul>` : ''}
        </div>
        <div class="sp-side">
          <span class="sp-p">${s.noProb ? '–' : U.pct(s.p, 0)}<small>${s.noProb ? 'pas de proba' : 'chance'}</small></span>
          ${s.noProb ? '' : `<small class="sp-fair"><span>cote juste </span><b>${U.fmt(s.fair)}</b>${s.mkt != null ? `<em> · bookmaker ${U.pct(s.mkt, 0)}</em>` : ''}</small>`}
          ${s.noProb ? '' : price}${s.noProb ? '' : play(s)}
        </div>
      </div>`;
    };
    // Profil du match en une ligne (buts ou points attendus, face-à-face…).
    const prof = (X.prof || []).map(([k, v]) => `<span><small>${esc(k)}</small><b>${esc(v)}</b></span>`).join('');

    // Le pari du match : un seul, mis en avant, ou « rien à jouer » si les stats ne confirment rien.
    const top = list.find(x => x.top);
    const watch = top ? null : list.find(x => x.watch);
    const potm = (() => {
      if (!top && watch) {
        const ok = sc ? App.spots.judge(watch, sc, scored, m) : null;
        return `<section class="card pad potm watch${ok === true ? ' y' : ok === false ? ' n' : ''}">
        <span class="kicker">👀 À surveiller${ok != null ? ` · ${ok ? 'passé ✓' : 'perdu ✗'}` : ''}</span>
        <div class="potm-b"><div class="potm-l">${faceOf(watch)}<h2>${esc(watch.label)}</h2></div>
          <div class="potm-n">
            <span><small>Chance</small><b>${U.pct(watch.p, 0)}</b></span>
            ${watch.est ? `<span><small>Cote probable</small><b>≈ ${U.fmt(watch.est)}</b></span>` : ''}
            <span class="hl"><small>Rentable à partir de</small><b>${U.fmt(watch.target)}</b></span>
          </div></div>${play(watch)}
        ${watch.ev && watch.ev.length ? `<ul class="sp-ev">${watch.ev.map(evHtml).join('')}</ul>` : ''}
        <p class="potm-why">Le meilleur pari d'après nos stats, mais <b>pas un pari du match</b> : pas de vraie cote relevée${watch.est ? `, et la cote probable chez un bookmaker français (≈ ${U.fmt(watch.est)}) est sous la cote où il devient rentable (${U.fmt(watch.target)})` : ''}. Joue-le seulement si tu trouves ${U.fmt(watch.target)} ou plus — c'est rare.</p>
      </section>`;
      }
      if (!top) {
        return `<section class="card pad potm none"><span class="kicker">✦ Le pari du match</span>
          <h2>Rien à jouer sur ce match</h2>
          <p>${list.some(x => x.best) || (m.odds && Object.keys(m.odds).length) || m.bl || m.props || (st === 'ft' && rec && rec.sp && rec.sp.some(x => x.o))
            ? 'Les bookmakers ne paient aucun pari plus cher que ce qu’il vaut d’après nos stats : mieux vaut passer ton tour.'
            : 'Aucun pari n’a à la fois une bonne chance de passer et des stats qui le confirment : mieux vaut passer ton tour.'}${list.length ? ' Les pistes ci-dessous restent à comparer avec la cote de ton bookmaker.' : ''}</p></section>`;
      }
      const ok = sc ? App.spots.judge(top, sc, scored, m) : null;
      const good = top.value != null && top.value >= App.spots.VALUE;
      const face = faceOf(top);
      return `<section class="card pad potm${ok === true ? ' y' : ok === false ? ' n' : ''}">
        <span class="kicker">✦ Le pari du match${ok != null ? ` · ${ok ? 'passé ✓' : 'perdu ✗'}` : ''}</span>
        <div class="potm-b"><div class="potm-l">${face}<h2>${esc(top.label)}</h2></div>
          <div class="potm-n">
            <span><small>Chance</small><b>${U.pct(top.p, 0)}</b></span>
            <span><small>Cote juste</small><b>${U.fmt(top.fair)}</b></span>
            ${top.best ? `<span class="hl"><small>${esc(top.best.book.name)}</small><b>${U.fmt(top.best.o)}</b></span>`
              : `<span class="hl"><small>À jouer à partir de</small><b>${U.fmt(top.target)}</b></span>`}
          </div></div>
        ${!top.best && top.est ? `<p class="pj-est">Cote probable chez un bookmaker français : <b>≈ ${U.fmt(top.est)}</b> (estimée, pas relevée). Compare avec ton appli avant de jouer.</p>` : ''}
        ${top.ev.length ? `<ul class="sp-ev">${top.ev.map(evHtml).join('')}</ul>` : ''}
        <p class="potm-why">${top.best ? `${esc(top.best.book.name)} le paie ${U.fmt(top.best.o)}, soit ${U.signedPct(top.value, 0)} au-dessus de sa vraie valeur${top.mkt != null ? ` (notre chance mélange nos stats et celle du bookmaker, ${U.pct(top.mkt, 0)})` : ''}. Ne le joue pas en dessous de ${U.fmt(top.fair)}.${top.best.wx ? ` Winamax le paie ${U.fmt(top.best.wx)}${top.best.wx >= top.target ? ' : ça vaut le coup aussi.' : ' : trop bas, prends-le ailleurs.'}` : ''}`
          : `Choisi sur les stats : pas encore de cote de bookmaker relevée. Joue-le seulement si ton bookmaker paie au moins ${U.fmt(top.target)} ; en dessous, il ne vaut pas le coup.`}</p>
        ${play(top)}</section>`;
    })();

    let html = potm + `<section class="card pad spots">
      <div class="sim-head"><h3>Paris à repérer</h3><span class="tag">${st === 'upcoming' ? (S().id === 'football' || S().id === 'rugby' ? 'hors vainqueur · dernières cotes' : 'hors vainqueur') : rec && rec.sp ? (rec.spBf ? 'recalculés après coup' : 'enregistrés avant le match') : 'calculés avant le match'}</span></div>
      <div class="sp-prof">${prof}</div>
      ${list.length ? `<div class="sp-list">${list.filter(x => !x.top && !x.watch).map(row).join('') || '<p class="mute">Pas d\'autre pari à signaler.</p>'}</div>`
        : '<p class="mute">Rien ne ressort sur ce match : aucun pari n\'a à la fois une bonne probabilité et des chiffres qui la confirment.</p>'}
      <p class="sp-note">« Chance » : nos stats, corrigées d'après la réussite réelle de ce type de pari, et mélangées à celle du bookmaker quand on a sa cote. « Cote juste » : la cote qui correspond à cette chance. Un pari n'est intéressant que si un bookmaker paie plus ; sinon il n'y a rien à gagner à le jouer. ${esc(X.note || '')}</p>
    </section>`;

    // Buteurs : les cotes, à titre d'info (pas de conseil : un but reste trop aléatoire).
    if (st === 'upcoming' && X.scorers && X.scorers.length) {
      html += `<section class="card pad sco">
        <div class="sim-head"><h3>Cotes des buteurs</h3><span class="tag">pour info · pas un conseil</span></div>
        <div class="sco-l">${X.scorers.map(x => `<div class="sco-r">${avatar((X.faces || []).find(f => App.spots.samePlayer(f.name, x.name)) || x.player, x.T)}
          <span class="sco-n"><b>${esc(x.name)}</b><small>${esc(x.T.short || x.T.name)}${x.vs ? ` · a marqué dans ${x.vs}/${x.nMeets} face-à-face` : ''}</small>${luTag(m, x.T === A || (x.T && x.T.id === A.id) ? 'a' : 'h', x.name)}</span>
          <span class="sco-k"><small>Chance de marquer</small><b>${U.pct(x.p, 0)}</b></span>
          <span class="sco-k">${x.best ? `<small>${esc(x.best.book.name)}</small><b>${U.fmt(x.best.o)}</b>` : '<small>Cote</small><b class="mute">non relevée</b>'}</span></div>`).join('')}</div>
        <p class="sp-note">Les buteurs ne sont jamais conseillés : même un attaquant en forme ne marque qu'un match sur deux ou trois. Cotes relevées pour quelques matchs par jour seulement.</p>
      </section>`;
    }

    // Les joueurs qui ont déjà marqué contre l'adversaire, et les derniers face-à-face.
    const vs = X.vs;
    if (vs && X.r && (vs.players.length || vs.meets.length)) {
      const col = (T, O, s) => {
        const ps = vs.players.filter(p => p.t === s);
        const sims = X.r.scorers ? X.r.scorers[s === 'h' ? 'home' : 'away'] : [];
        return `<div class="vs-col"><div class="scl-h">${badge(T)}<span>${esc(T.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
          ${ps.length ? ps.map(p => {
            const sp = sims.find(x => x.name.split(' ').pop() === p.n.split(' ').pop()) || { name: p.n };
            return `<div class="vs-p">${avatar(sp, T)}<span><b>${esc(p.n)}</b><small>${p.g} but${p.g > 1 ? 's' : ''} contre ${esc(O.name)}${p.pen ? ` (${p.pen} pen.)` : ''} · dernier ${esc(U.shortDate(p.last))}</small></span>
              <span class="vs-m" title="Face-à-face où il a marqué">${p.m}/${vs.meets.length}</span></div>`;
          }).join('') : `<p class="mute small">Aucun joueur actuel n'a marqué contre ${esc(O.name)} sur les 3 dernières saisons.</p>`}
        </div>`;
      };
      const meetsHtml = vs.meets.map(([t, same, fh, fa]) => {
        const h = same ? H : A, a = same ? A : H;
        return `<span class="vs-g"><small>${esc(U.shortDate(t))}</small><b>${esc(h.short)} ${fh}–${fa} ${esc(a.short)}</b></span>`;
      }).join('');
      html += `<section class="card pad vsc">
        <div class="sim-head"><h3>Buteurs contre l'adversaire</h3><span class="tag">3 dernières saisons · ESPN</span></div>
        <div class="vs-cols">${col(H, A, 'h')}${col(A, H, 'a')}</div>
        ${meetsHtml ? `<div class="vs-meets"><small>Derniers face-à-face</small>${meetsHtml}</div>` : ''}
      </section>`;
    }
    return html + (S().id === 'football' || S().id === 'rugby' ? aiCard(m, now) : '');
  }

  // Pages web utilisées par l'IA (seulement des liens https).
  function sourcesHtml(list) {
    const ok = (list || []).filter(x => x && /^https:\/\//.test(x.url || '')).slice(0, 8);
    if (!ok.length) return '';
    return `<div class="ai-src"><small>Sources</small>${ok.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || new URL(x.url).hostname)}</a>`).join('')}</div>`;
  }

  // Carte « Analyse IA » (foot et rugby). Toujours une seule <section class="card ai"> :
  // app.js la remplace en direct pendant que Claude écrit, dans l'artifact.
  // L'idée de pari vient en premier, puis une carte par partie (titre + 1re phrase ; la suite en dépliant).
  function aiCard(m, now) {
    const live = App.aiAnswers && App.aiAnswers.get(m.id);
    const saved = P().ai && P().ai(m.id);
    const st = P().status(m, now).s;
    const text = live ? live.text : saved ? saved.text : '';
    const web = live ? live.web : saved && saved.web;
    const writing = !!(live && !live.done);
    const btn = st !== 'ft' && App.aiSample !== undefined
      ? `<button class="btn ghost" type="button" data-ai-ask="${esc(m.id)}"${App.aiSample ? '' : ' hidden'}${writing ? ' disabled' : ''}>${text ? 'Nouvelle analyse' : "Demander à l'IA"}</button>` : '';
    const meta = live ? (writing ? 'Claude écrit…' : "Claude · demandée à l'instant")
      : saved ? `${saved.by || 'IA'} · écrite ${App.ago(saved.at)}${st !== 'upcoming' ? ', avant le match' : ''}${web ? ' · avec recherche web' : ''}`
      : 'pas encore écrite';
    const top = `<div class="ai-top"><span class="ai-orb" aria-hidden="true">✦</span>
      <div class="ai-meta"><h3>Analyse IA</h3><span>${esc(meta)}</span></div>${btn}</div>`;
    if (!text) return `<section class="card ai" aria-live="polite">${top}${aiWait(m, now, st, live)}</section>`;

    const parts = aiParts(text);
    const isBet = p => /idée de pari/i.test(p.title);
    const bet = parts.find(isBet);
    const card = (p, i) => {
      const [first, more] = lead(p.lines[0] || '');
      const rest = [more, ...p.lines.slice(1)].filter(Boolean).map(l => `<p>${hl(l)}</p>`).join('');
      const head = `<i class="n">${i + 1}</i><b class="t">${esc(p.title || 'Analyse')}</b><span class="lead">${hl(first)}</span>`;
      return rest
        ? `<details class="ai-part"${writing ? ' open' : ''}><summary>${head}<em class="more"></em></summary><div class="rest">${rest}</div></details>`
        : `<div class="ai-part"><div class="ai-ph">${head}</div></div>`;
    };
    const others = parts.filter(p => !isBet(p));
    return `<section class="card ai" aria-live="polite">${top}
      ${bet ? `<div class="ai-bet"><span class="kicker">✦ Notre idée de pari</span>${bet.lines.map(l => `<p>${hl(l)}</p>`).join('')}</div>` : ''}
      ${others.length ? `<div class="ai-parts">${others.map(card).join('')}</div>` : ''}
      ${sourcesHtml(live ? live.sources : saved && !live ? saved.sources : null)}
      ${live && live.error ? `<p class="note">${esc(live.error)}</p>` : ''}
      <p class="ai-note">Avis écrit par ${esc(live ? 'Claude' : (saved && saved.by) || 'une IA')} à partir des chiffres du site${web ? ' et de recherches sur le web (absents, compositions probables) : vérifie les infos de dernière minute avant de parier' : '. Il ne connaît ni les blessés ni les compositions'}.</p>
    </section>`;
  }

  // Pas encore d'analyse : pourquoi, et quand elle arrive, en 3 étapes.
  function aiWait(m, now, st, live) {
    if (live && live.error) return `<p class="note">${esc(live.error)}</p>`;
    if (st !== 'upcoming') {
      return `<div class="ai-wait solo"><div><b class="ai-wait-t">Pas d'analyse pour ce match</b>
        <p>L'IA n'a pas écrit d'avis avant le coup d'envoi. Le pronostic chiffré ci-dessus, lui, a bien été fait avant le match.</p></div></div>`;
    }
    const q = (P().aiQuota && P().aiQuota()) || {};
    const foot = S().id === 'football';
    const left = m.kickoff - now;
    const H = 3600e3;
    // Quotas gratuits de Gemini : ils repartent à minuit, heure du Pacifique (9 h à Paris).
    const pday = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    let reset = now;
    while (pday(reset) === pday(now) && reset - now < 26 * H) reset += 15 * 60e3;
    const limited = q.limit && q.stopAt && q.stopAt > (q.ok || 0) && now - q.stopAt < 3 * H;
    const step = (cls, ic, label, at) => `<li class="${cls}"><i>${ic}</i><span>${esc(label)}</span>${at ? `<small>${esc(at)}</small>` : ''}</li>`;
    const odds = !foot ? '' : m.odds ? step('ok', '✓', 'Cotes publiées', '') : step(left > 6 * H ? 'now' : '', '…', 'Cotes', left > 6 * H ? 'en attente' : 'pas de cotes');
    const ko = step('', esc(S().icon || '●'), "Coup d'envoi", U.dayTime(m.kickoff));
    let t, p, ai;
    if (left > 36 * H) {
      t = "L'analyse arrive la veille du match";
      p = "L'IA écrit son avis dans les 36 h avant le coup d'envoi" + (foot ? ', une fois les cotes publiées.' : '.');
      ai = step('', '✦', 'Analyse IA', 'dès ' + U.dayTime(m.kickoff - 36 * H).toLowerCase());
    } else if (limited) {
      t = "Limite gratuite de l'IA atteinte";
      p = `L'IA gratuite (Gemini) a écrit toutes les analyses que son quota du jour permet. Elle reprend toute seule ${reset < m.kickoff ? 'avant ce match' : 'après ce match, trop tard pour lui'}. Le pronostic chiffré ci-dessus reste à jour.`;
      ai = step('off', '⏸', 'Analyse IA', 'reprise ' + U.dayTime(reset).toLowerCase());
    } else if (foot && !m.odds && left > 6 * H) {
      t = 'En attente des cotes';
      p = "L'IA écrit son avis dès que les bookmakers publient leurs cotes, au plus tard 6 h avant le match.";
      ai = step('', '✦', 'Analyse IA', 'au plus tard ' + U.dayTime(m.kickoff - 6 * H).toLowerCase());
    } else {
      t = 'Analyse en préparation';
      p = "Elle sera écrite lors d'une des prochaines mises à jour du site (environ toutes les heures).";
      ai = step('now', '✦', 'Analyse IA', 'bientôt');
    }
    if (App.aiSample !== undefined) p += " Tu peux aussi la demander tout de suite à Claude avec le bouton.";
    return `<div class="ai-wait"><div><b class="ai-wait-t">${esc(t)}</b><p>${esc(p)}</p></div>
      <ol class="ai-steps">${odds}${ai}${ko}</ol></div>`;
  }

  // Probabilité de chaque pari en jauge, avec la cote juste et la meilleure cote relevée.
  function probList(an, o = {}) {
    const rows = an.rows.map(x => ({
      label: esc(x.label), v: x.p, txt: U.pct(x.p, 0),
      extra: [U.fmt(x.fair), x.best ? `<span title="${esc(x.best.book.name)}">${U.fmt(x.best.o)}</span>` : '–'],
    }));
    return `<section class="card pad"><div class="sim-head"><h3>${o.title || 'Tous les paris'}</h3><span class="tag">${o.tag || (an.rows.some(x => x.best) ? 'modèle + cotes' : 'modèle seul')}</span></div>
      <div class="mlist-h"><span>Pari</span><span></span><span>Proba</span><span title="À partir de cette cote, le pari devient rentable">Juste</span><span title="Meilleure cote relevée">Max</span></div>
      ${C().meters(rows, { c4: true })}
    </section>`;
  }

  function analyseTab(m, H, A, now) {
    const an = S().analyse(m);
    const sc = P().status(m, now).s === 'ft' ? P().score(m, now) : null;
    return simCard(m, H, A, an, sc) + probList(an);
  }

  function oddsTab(m) {
    if (!m.odds) return empty('Pas encore de cotes pour ce match.');
    const bks = P().booksFor(m);
    // Seuls les paris cotés par au moins un bookmaker sont affichés.
    const mks = S().markets.filter(mk => bks.some(b => m.odds[b.id][mk.k]));
    // Mes bookmakers d'abord ; la meilleure cote est cherchée parmi eux.
    const mine = S().myBooks();
    bks.sort((a, b) => mine.has(b.id) - mine.has(a.id) || a.name.localeCompare(b.name));
    const best = {};
    for (const mk of mks) best[mk.k] = Math.max(...bks.filter(b => mine.has(b.id)).map(b => m.odds[b.id][mk.k] || 0));
    const full = bks.filter(b => m.odds[b.id]['1'] && m.odds[b.id].X && m.odds[b.id]['2']);
    const margin = full.length
      ? full.reduce((s, b) => s + (1 / m.odds[b.id]['1'] + 1 / m.odds[b.id].X + 1 / m.odds[b.id]['2'] - 1), 0) / full.length
      : null;
    return `<section class="card"><div class="scroll"><table class="tbl odds-tbl">
      <thead><tr><th>Bookmaker</th>${mks.map(mk => `<th class="r" title="${esc(S().marketLabel(mk, m))}">${esc(mk.short)}</th>`).join('')}</tr></thead>
      <tbody>${bks.map(b => `<tr class="${mine.has(b.id) ? 'mine' : 'other'}"><td>${esc(b.name)}</td>${mks.map(mk => {
        const o = m.odds[b.id][mk.k];
        return o ? `<td class="r${mine.has(b.id) && o === best[mk.k] ? ' best' : ''}">${U.fmt(o)}</td>` : '<td class="r mute">–</td>';
      }).join('')}</tr>`).join('')}
      ${margin != null ? `<tr class="marg"><td>Marge moyenne 1X2</td><td class="r" colspan="${mks.length}">${U.pct(margin)}</td></tr>` : ''}
      </tbody></table></div></section>
      ${P().oddsUpdated ? `<p class="note">Cotes relevées ${esc(App.ago(P().oddsUpdated))}. Elles bougent : vérifie toujours chez le bookmaker.</p>` : ''}
      <p class="note">En haut, en gras : tes bookmakers. En vert : leur meilleure cote pour chaque pari. ${S().oddsNote || '1 = victoire domicile, X = nul, 2 = victoire extérieur, +2,5 / −2,5 = plus ou moins de 2,5 buts, LDM = les deux équipes marquent.'}</p>`;
  }

  function formList(t, before) {
    const f = P().form(t.id, 5, before);
    if (!f.length) return empty('Pas de match récent.');
    const gf = f.reduce((s, x) => s + x.gf, 0) / f.length, ga = f.reduce((s, x) => s + x.ga, 0) / f.length;
    return `<div class="pills">${f.map(x => `<span class="pill ${x.res}" title="${esc(x.opp.name)} ${x.gf}-${x.ga}">${x.res}</span>`).join('')}</div>
      <p class="mute small">${U.fmt(gf, 1)} ${S().unit || 'buts'} marqués et ${U.fmt(ga, 1)} encaissés par match</p>
      <ul class="flist">${f.map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span>
        <span>${x.home ? 'vs' : '@'} ${esc(x.opp.name)}</span><b>${x.gf}-${x.ga}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul>`;
  }

  // Points de classement pris par une équipe dans un match terminé (3/1/0 au foot, 4/2/0 + bonus au rugby).
  function matchPts(m, teamId) {
    const side = m.home === teamId ? 'home' : 'away';
    const pf = side === 'home' ? m.fh : m.fa, pa = side === 'home' ? m.fa : m.fh;
    if (S().id === 'basket') return pf > pa ? 1 : 0;
    if (S().id === 'hockey') return pf > pa ? 2 : m.ot ? 1 : 0;
    if (S().id === 'volley') return pf === 3 ? (pa === 2 ? 2 : 3) : pf === 2 && pa === 3 ? 1 : 0;
    if (S().id !== 'rugby') return pf > pa ? 3 : pf === pa ? 1 : 0;
    const b = P().bonus ? P().bonus(m, side) : { bo: 0, bd: 0 };
    return (pf > pa ? 4 : pf === pa ? 2 : 0) + (b.bo || 0) + (b.bd || 0);
  }

  // Basket : on cumule les victoires (pas de points de classement).
  const cumL = () => (S().id === 'basket' ? 'Victoires cumulées' : 'Points cumulés');
  const perTxt = (c, n) => (S().id === 'basket' ? `${U.pct(c / Math.max(1, n), 0)} de victoires` : `${U.fmt(c / Math.max(1, n), 2)} pt/match`);
  // Courbe : points cumulés sur les 10 derniers matchs des deux équipes.
  function formChart(H, A, before) {
    const C = App.charts;
    const seq = t => P().form(t.id, 10, before).reverse();
    const sh = seq(H), sa = seq(A);
    if (sh.length < 3 || sa.length < 3) return '';
    const cum = list => list.reduce((acc, x) => (acc.push((acc[acc.length - 1] || 0) + matchPts(x.match, x.home ? x.match.home : x.match.away)), acc), [0]);
    const ch = cum(sh), ca = cum(sa);
    const n = Math.max(ch.length, ca.length);
    const per = (c, l) => perTxt(c[c.length - 1], l.length);
    return `<section class="card pad"><div class="sim-head"><h3>Dynamique</h3><span class="tag">${cumL()} · ${n - 1} derniers matchs</span></div>
      ${C.lines([
        { pts: ch, color: C.COL.home, label: `${esc(H.name)} · ${per(ch, sh)}`, tipLabel: H.short },
        { pts: ca, color: C.COL.away, label: `${esc(A.name)} · ${per(ca, sa)}`, tipLabel: A.short },
      ], { h: 200, fmt: 'int', xname: 'Match', x0: 0, xlabels: [[0, 'début'], [n - 1, 'dernier']], label: cumL() + ' des deux équipes' })}
      ${diffBars(sh, H)}${diffBars(sa, A)}
    </section>`;
  }
  // Écart de score de chaque match récent, en petites barres (vert gagné, rouge perdu).
  function diffBars(list, T) {
    const max = Math.max(1, ...list.map(x => Math.abs(x.gf - x.ga)));
    return `<div class="dbars"><span class="dl">${esc(T.short || T.name)}</span><div>${list.map(x => {
      const d = x.gf - x.ga, hgt = Math.max(8, (Math.abs(d) / max) * 100);
      return `<i class="${d > 0 ? 'w' : d < 0 ? 'l' : 'd'}" style="height:${hgt}%" data-tip="${x.gf}-${x.ga}|${esc(`${x.home ? 'contre' : 'chez'} ${x.opp.name}`)}"></i>`;
    }).join('')}</div></div>`;
  }

  // Forme d'une équipe : 5 derniers résultats en grands carrés, moyennes marquées / encaissées, puis la liste.
  function formBlock(T, s, before) {
    const f = P().form(T.id, 5, before);
    const unit = S().unit || 'buts';
    if (!f.length) return `<section class="card pad c6"><div class="scl-h">${badge(T)}<span>${esc(T.name)}</span></div>${empty('Pas de match récent.')}</section>`;
    const gf = f.reduce((a, x) => a + x.gf, 0) / f.length, ga = f.reduce((a, x) => a + x.ga, 0) / f.length;
    const w = f.filter(x => x.res === 'V').length;
    return `<section class="card pad c6"><div class="scl-h">${badge(T)}<span>${esc(T.name)}</span><i class="${s === 'h' ? 's-h' : 's-a'}"></i></div>
      <div class="pills lg">${f.slice().reverse().map(x => `<span class="pill ${x.res}" data-tip="${x.gf}-${x.ga}|${esc(`${x.home ? 'contre' : 'chez'} ${x.opp.name}`)}">${x.res}</span>`).join('')}</div>
      <div class="kt sm">
        <div><span class="lbl">Victoires</span><b>${w}/${f.length}</b>${C().meter(w / f.length, { cls: s })}</div>
        <div><span class="lbl">${unit[0].toUpperCase()}${unit.slice(1)} pour</span><b>${U.fmt(gf, gf >= 20 ? 0 : 1)}</b><small>par match</small></div>
        <div><span class="lbl">Contre</span><b>${U.fmt(ga, ga >= 20 ? 0 : 1)}</b><small>par match</small></div>
      </div>
      <ul class="flist">${f.map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span>
        <span>${x.home ? '' : '@ '}${esc(x.opp.name)}</span><b>${x.gf}-${x.ga}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul>
    </section>`;
  }

  function formTab(m, H, A) {
    const hh = P().h2h(m.home, m.away, m.kickoff);
    let hw = 0, hl = 0;
    for (const x of hh) { const a = x.home === m.home ? x.fh : x.fa, b = x.home === m.home ? x.fa : x.fh; if (a > b) hw++; else if (a < b) hl++; }
    const hd = hh.length - hw - hl;
    return formChart(H, A, m.kickoff) + `<div class="bento">${formBlock(H, 'h', m.kickoff)}${formBlock(A, 'a', m.kickoff)}</div>
    <section class="card pad"><div class="sim-head"><h3>Face-à-face</h3>${hh.length ? `<span class="tag">${hh.length} match${hh.length > 1 ? 's' : ''}</span>` : ''}</div>
      ${hh.length ? `${C().split([
        { v: hw, cls: 's-h', label: `Victoires ${H.short}`, txt: String(hw) },
        { v: hd, cls: 's-x', label: 'Nuls', txt: String(hd) },
        { v: hl, cls: 's-a', label: `Victoires ${A.short}`, txt: String(hl) }], { big: true, min: 0.08, focus: true })}
        ${C().splitKey([{ cls: 's-h', label: H.short }, ...(hd ? [{ cls: 's-x', label: 'Nuls' }] : []), { cls: 's-a', label: A.short }])}
        <ul class="flist mt">${hh.map(x => `<li><span class="mute">${U.shortDate(x.kickoff)}</span><span>${esc(P().team(x.home).name)} – ${esc(P().team(x.away).name)}</span><b>${x.fh}-${x.fa}</b></li>`).join('')}</ul>`
      : empty('Pas de confrontation récente.')}</section>`;
  }

  // Zones du classement (indicatives, saison 2025-26) : [première place, dernière place, type].
  const ZONES = {
    fr1: [[1, 3, 'ldc'], [4, 4, 'ldcq'], [5, 5, 'eu'], [6, 6, 'ecl'], [16, 16, 'bar'], [17, 18, 'rel']],
    en1: [[1, 4, 'ldc'], [5, 5, 'eu'], [6, 6, 'ecl'], [18, 20, 'rel']],
    es1: [[1, 4, 'ldc'], [5, 6, 'eu'], [7, 7, 'ecl'], [18, 20, 'rel']],
    it1: [[1, 4, 'ldc'], [5, 6, 'eu'], [7, 7, 'ecl'], [18, 20, 'rel']],
    de1: [[1, 4, 'ldc'], [5, 5, 'eu'], [6, 6, 'ecl'], [16, 16, 'bar'], [17, 18, 'rel']],
    en2: [[1, 2, 'up'], [3, 6, 'po'], [22, 24, 'rel']],
    nl1: [[1, 2, 'ldc'], [3, 3, 'eu'], [4, 4, 'ecl'], [16, 16, 'bar'], [17, 18, 'rel']],
    pt1: [[1, 2, 'ldc'], [3, 3, 'eu'], [4, 4, 'ecl'], [16, 16, 'bar'], [17, 18, 'rel']],
  };
  const ZNAME = { ldc: 'Ligue des champions', ldcq: 'Qualif. Ligue des champions', eu: 'Ligue Europa', ecl: 'Conference League', up: 'Montée directe', po: 'Barrages de montée', bar: 'Barrage', rel: 'Relégation' };
  function zoneOf(leagueId, pos, n) {
    const z = ZONES[leagueId];
    if (z) { const x = z.find(([a, b]) => pos >= a && pos <= b); return x ? x[2] : ''; }
    return n >= 10 ? (pos <= 4 ? 'ldc' : pos > n - 3 ? 'rel' : '') : '';
  }
  // Podium : les trois premiers en grand au-dessus du tableau.
  function podium(rows) {
    if (rows.length < 3 || !rows[0].p) return '';
    const o = [rows[1], rows[0], rows[2]], cls = ['p2', 'p1', 'p3'], rk = [2, 1, 3];
    return `<div class="podium">${o.map((x, k) => `<a class="pd ${cls[k]}" href="${link('/equipe/' + x.team.id)}">
      ${badge(x.team, true)}<b>${esc(x.team.name)}</b><span class="pd-pts">${x.pts}<small> pts</small></span>
      <span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span>
      <i class="pd-step"><em>${rk[k]}</em></i></a>`).join('')}</div>`;
  }
  function standingsTable(leagueId, highlight = [], withPodium = false) {
    if (S().views && S().views.standingsTable) return S().views.standingsTable(leagueId, highlight);
    const rows = P().standings(leagueId);
    const top = Math.max(1, ...rows.map(x => x.pts));
    const used = new Set();
    const body = rows.map((x, i) => {
      const z = zoneOf(leagueId, i + 1, rows.length);
      if (z) used.add(z);
      const gd = x.gf - x.ga;
      return `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}${z ? ' z-' + z : ''}">
        <td class="r rk"><span>${i + 1}</span></td><td><span class="tcell">${badge(x.team)} ${teamLink(x.team)} ${favBtn(x.team)}</span></td>
        <td class="r"><span class="ptsb"><i><u style="width:${((Math.max(0, x.pts) / top) * 100).toFixed(1)}%"></u></i><b>${x.pts}</b></span></td>
        <td class="r">${x.p}</td><td class="r">${x.w}</td><td class="r">${x.d}</td><td class="r">${x.l}</td>
        <td class="r gd ${gd > 0 ? 'pos' : gd < 0 ? 'neg' : ''}" title="${x.gf} pour, ${x.ga} contre">${gd > 0 ? '+' : ''}${gd}</td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span></td></tr>`;
    }).join('');
    const order = ['ldc', 'ldcq', 'eu', 'ecl', 'up', 'po', 'bar', 'rel'].filter(z => used.has(z));
    return `${withPodium ? podium(rows) : ''}<section class="card stand-card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">Pts</th><th class="r">J</th><th class="r">V</th><th class="r">N</th><th class="r">D</th><th class="r">Diff</th><th>Forme</th></tr></thead>
      <tbody>${body}</tbody></table></div>${order.length ? `<p class="zones">${order.map(z => `<span><i class="zd z-${z}"></i>${ZNAME[z]}</span>`).join('')}</p>` : ''}</section>`;
  }

  // ---------- Page équipe ----------
  function equipe(el, r) {
    if (S().views && S().views.equipe) return S().views.equipe(el, r);
    const id = r.parts[1], T = id && P().team(id);
    if (!T) { el.innerHTML = empty('Équipe introuvable.'); return; }
    const now = Date.now();
    const all = P().form(id, 200, now).reverse(); // du plus ancien au plus récent
    const L = P().league(T.league) || P().leagues()[0];
    const ctx = rankCtx(L.id), rk = ctx[id];
    const split = list => {
      const w = list.filter(x => x.res === 'V').length, d = list.filter(x => x.res === 'N').length, l = list.filter(x => x.res === 'D').length, n = list.length;
      const gf = n ? list.reduce((s, x) => s + x.gf, 0) / n : 0, ga = n ? list.reduce((s, x) => s + x.ga, 0) / n : 0;
      return { w, d, l, n, gf, ga };
    };
    const tot = split(all), dom = split(all.filter(x => x.home)), ext = split(all.filter(x => !x.home));
    const unit = S().unit || 'buts';
    const draws = !((S().id === 'rugby' && !tot.d) || S().noDraw);
    // Bilan V / N / D en barre segmentée (vert, gris, rouge), avec le pourcentage de victoires en gros.
    const box = (t, x) => `<div class="tile"><small>${t}</small><b>${x.n ? U.pct(x.w / x.n, 0) : '–'}</b>
      ${x.n ? C().split([
        { v: x.w, cls: 's-g', label: 'Victoires', txt: `${x.w}V` },
        ...(draws ? [{ v: x.d, cls: 's-x', label: 'Nuls', txt: `${x.d}N` }] : []),
        { v: x.l, cls: 's-b', label: 'Défaites', txt: `${x.l}D` }], { min: 0.2 }) : ''}
      <em>${x.n ? `${U.fmt(x.gf, x.gf >= 20 ? 0 : 1)} ${unit} pour · ${U.fmt(x.ga, x.ga >= 20 ? 0 : 1)} contre` : 'aucun match'}</em></div>`;
    const cum = all.reduce((acc, x) => (acc.push((acc[acc.length - 1] || 0) + matchPts(x.match, id)), acc), [0]);
    const next = P().matches().filter(m => (m.home === id || m.away === id) && P().status(m, now).s !== 'ft' && m.status !== 'off').sort((a, b) => a.kickoff - b.kickoff).slice(0, 4);
    // En-tête : l'équipe sur le terrain 3D, le rang en très grand.
    const last5 = all.slice(-5), pts5 = last5.reduce((s2, x) => s2 + (x.res === 'V' ? 3 : x.res === 'N' ? 1 : 0), 0);
    const col = /^#[0-9a-f]{6}$/i.test(T.color || '') && T.color.toLowerCase() !== '#000000' ? T.color : null;
    let html = `<section class="stad thero"${col ? ` style="--tc:${col}"` : ''}><div class="sd-scene" aria-hidden="true"><div class="sd-floor"><i class="sd-surf"></i><i class="sd-lines"></i></div><i class="sd-beam b1"></i><i class="sd-beam b2"></i><i class="th-glow"></i></div>
      <div class="th-in"><div class="th-badge">${badge(T, true)}</div>
        <div class="th-id"><span class="sd-eyebrow">${lgIcon(L)} ${esc(L.name)}</span><h1 class="th-name">${esc(T.name)} ${favBtn(T)}</h1>
          <div class="th-form"><small>Forme</small>${formPills(id, now, 8)}</div></div>
        ${rk ? `<div class="th-rank"><small>Classement</small><b>${rk.rank}<sup>${rk.rank === 1 ? 'er' : 'e'}</sup></b><em>${rk.pts} pts</em></div>` : ''}</div>
      <div class="th-stats"><span><b>${tot.n}</b><small>matchs</small></span><span><b>${tot.w}</b><small>victoires</small></span>${draws ? `<span><b>${tot.d}</b><small>nuls</small></span>` : ''}<span><b>${tot.l}</b><small>défaites</small></span>
        <span><b>${U.fmt(tot.gf, tot.gf >= 20 ? 0 : 1)}</b><small>marqués / match</small></span><span><b>${U.fmt(tot.ga, tot.ga >= 20 ? 0 : 1)}</b><small>encaissés / match</small></span>
        ${last5.length === 5 && !S().noDraw ? `<span class="hot"><b>${pts5}</b><small>pts sur les 5 derniers</small></span>` : ''}</div></section>`;
    // Prochain match en face-à-face.
    if (next.length) {
      const m = next[0], H = P().team(m.home), A = P().team(m.away), an = safeAnalyse(m), pr = an && an.pred;
      const up = m.kickoff > now;
      html += `<a class="card nx" href="${link('/match/' + m.id)}"><span class="nx-k">Prochain match${up ? ` · <b data-until="${m.kickoff}"></b>` : ' · en cours'}</span>
        <span class="nx-b"><span class="nx-t${m.home === id ? ' me' : ''}">${badge(H, true)}<b>${esc(H.nick || H.name)}</b></span>
          <span class="nx-mid"><b>${esc(U.time(m.kickoff))}</b><small>${esc(U.dayLabel(U.dayKey(m.kickoff)))}</small></span>
          <span class="nx-t${m.away === id ? ' me' : ''}">${badge(A, true)}<b>${esc(A.nick || A.name)}</b></span></span>
        ${pr && pr['1'] != null ? `<span class="nx-p"><em>${U.pct(pr['1'], 0)}</em>${C().split([{ v: pr['1'], cls: 's-h', label: H.name, txt: '' }, ...(pr.X && !S().noDraw ? [{ v: pr.X, cls: 's-x', label: 'Nul', txt: '' }] : []), { v: pr['2'], cls: 's-a', label: A.name, txt: '' }], { thin: true })}<em>${U.pct(pr['2'], 0)}</em></span>` : ''}</a>`;
    }
    html += `<div class="tiles">${box('Saison', tot)}${box('À domicile', dom)}${box('À l’extérieur', ext)}</div>`;
    if (all.length >= 3) {
      html += `<section class="card pad"><div class="sim-head"><h3>Saison</h3><span class="tag">${cumL()}</span></div>
        ${C().lines([{ pts: cum, color: C().COL.volt, label: `${esc(T.name)} · ${perTxt(cum[cum.length - 1], all.length)}`, tipLabel: cumL() }],
          { h: 180, area: 1, fmt: 'int', xname: 'Match', xlabels: [[0, 'début'], [cum.length - 1, 'dernier']], label: cumL() })}
        ${diffBars(all.slice(-20), T)}</section>`;
    }
    if (next.length > 1) html += `<div class="sec-h"><h2>Matchs suivants</h2></div><div class="sb-list">${next.slice(1).map(m => sbRow(m, now, rankCtx(m.league), { date: true })).join('')}</div>`;
    // Derniers résultats : une ligne par match, l'adversaire avec son logo, le score en grand.
    html += `<div class="sec-h"><h2>Derniers résultats</h2><span>${tot.w} V${draws ? ` · ${tot.d} N` : ''} · ${tot.l} D</span></div><div class="lr-list">${all.slice(-12).reverse().map(x => `<a class="lr ${x.res}" href="${link('/match/' + x.match.id)}">
        <span class="lr-d">${esc(U.shortDate(x.match.kickoff))}<small>${x.home ? 'domicile' : 'extérieur'}</small></span>
        <span class="lr-o">${badge(x.opp)}<b>${esc(x.opp.name)}</b></span>
        <span class="lr-s"><b>${x.gf}</b><i>-</i><b>${x.ga}</b></span><span class="pill ${x.res}">${x.res}</span></a>`).join('')}</div>`;
    el.innerHTML = html;
  }
  const teamLink = T => `<a class="tlink" href="${link('/equipe/' + T.id)}">${esc(T.name)}</a>`;

  function classements(el, r) {
    if (S().views && S().views.classements) return S().views.classements(el, r);
    const lg = r.q.l || P().leagues()[0].id;
    const L = P().league(lg);
    el.innerHTML = `<h1>Classements</h1>` +
      chips(P().leagues().map(l => ({ id: l.id, label: `${lgIcon(l)}${esc(l.name)}` })), lg, id => link('/classements', { l: id })) +
      `<h2 class="h2 league-title">${lgIcon(L)} ${esc(L.name)}</h2>` + standingsTable(lg, [], true) + raceChart(lg) +
      `<p class="note">${S().standingsNote ? S().standingsNote(L) : 'J = joués, V/N/D = victoires, nuls, défaites, BP/BC = buts pour et contre.'}</p>`;
  }

  // Course au classement : points cumulés match après match des 6 premiers.
  function raceChart(leagueId) {
    const rows = P().standings(leagueId).slice(0, 6);
    if (!rows.length || rows[0].p < 3) return '';
    const now = Date.now();
    const done = P().matches().filter(m => m.league === leagueId && m.fh != null && P().status(m, now).s === 'ft').sort((a, b) => a.kickoff - b.kickoff);
    const series = rows.map((r, k) => {
      const pts = [0];
      for (const m of done) if (m.home === r.team.id || m.away === r.team.id) pts.push(pts[pts.length - 1] + matchPts(m, r.team.id));
      return { pts, color: App.charts.PALETTE[k], label: `${esc(r.team.name)} · ${r.pts}`, width: k === 0 ? 2.5 : 1.8 };
    });
    const n = Math.max(...series.map(s => s.pts.length));
    return `<section class="card pad"><div class="sim-head"><h3>Course en tête</h3><span class="tag">${cumL()} · 6 premiers</span></div>
      ${App.charts.lines(series, { h: 240, fmt: 'int', xname: 'Match', xlabels: [[0, '0'], [Math.floor((n - 1) / 2), String(Math.floor((n - 1) / 2))], [n - 1, `${n - 1} matchs`]], label: cumL() + ' des six premiers' })}
      </section>`;
  }

  // ---------- Mes paris ----------
  // Règle les paris en cours avec les vrais résultats. Un combiné est perdu dès qu'une sélection est perdue,
  // gagné quand toutes sont gagnées ; un match reporté est remboursé.
  // En démo, les matchs changent chaque jour : seuls les paris du jour sont réglés.
  function legResult(leg) {
    const m = P().match(leg.matchId);
    if (!m) return 'pending';
    const st = P().status(m).s;
    if (st === 'off') return 'void';
    if (st !== 'ft' || m.fh == null) return 'pending';
    return S().outcome(leg.market, m.fh, m.fa) ? 'won' : 'lost';
  }
  function settle() {
    const today = U.dayKey(Date.now());
    for (const b of App.store.bets()) {
      if (b.status !== 'pending' || (b.demo && U.dayKey(b.created) !== today) || (b.demo && !P().demo) || (!b.demo && P().demo)) continue;
      if (b.legs) {
        const rs = b.legs.map(legResult);
        if (rs.includes('lost')) App.store.updateBet(b.id, { status: 'lost', settledAt: Date.now() });
        else if (rs.every(x => x === 'won' || x === 'void') && rs.includes('won')) {
          // Sélection remboursée : sa cote compte pour 1.
          const odds = Math.round(b.legs.reduce((o, l, i) => o * (rs[i] === 'void' ? 1 : l.odds), 1) * 100) / 100;
          App.store.updateBet(b.id, { status: 'won', odds, settledAt: Date.now() });
        } else if (rs.every(x => x === 'void')) App.store.updateBet(b.id, { status: 'void', settledAt: Date.now() });
        continue;
      }
      if (!b.matchId || !b.market) continue;
      const r = legResult(b);
      if (r === 'pending') continue;
      const m = P().match(b.matchId);
      App.store.updateBet(b.id, { status: r, settledAt: Date.now(), ...(r !== 'void' ? { score: `${m.fh}-${m.fa}` } : {}) });
    }
  }

  // Courbe de la bankroll : capital de départ + gains cumulés des paris réglés, dans l'ordre.
  function bankrollChart(bets) {
    const done = bets.filter(b => b.status !== 'pending').sort((a, b) => (a.settledAt || a.created) - (b.settledAt || b.created));
    if (done.length < 2) return '';
    const start = settings().bankroll;
    const pts = [start];
    for (const b of done) pts.push(pts[pts.length - 1] + profit(b));
    const W = 600, Hh = 160, pad = 6;
    const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
    const x = i => pad + (i / (pts.length - 1)) * (W - 2 * pad);
    const y = v => pad + (1 - (v - lo) / span) * (Hh - 2 * pad);
    const line = pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const end = pts[pts.length - 1], up = end >= start;
    return `<section class="card pad chart"><div class="sim-head"><h3>Ma bankroll</h3>
        <span class="mute small">${done.length} paris réglés</span></div>
      <svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Bankroll : de ${esc(U.money(start))} à ${esc(U.money(end))}">
        <line x1="0" x2="${W}" y1="${y(start)}" y2="${y(start)}" class="base"/>
        <polyline points="${pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} ${x(pts.length - 1)},${Hh} ${x(0)},${Hh}" class="area ${up ? 'up' : 'down'}"/>
        <polyline points="${line}" class="ln ${up ? 'up' : 'down'}" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="chart-legend"><span>Départ ${U.money(start)}</span><b class="${up ? 'good' : 'bad'}">Aujourd'hui ${U.money(end)}</b></div>
    </section>`;
  }
  const STATUS = { pending: 'En cours', won: 'Gagné', lost: 'Perdu', void: 'Remboursé' };
  function profit(b) {
    if (b.status === 'won') return b.stake * (b.odds - 1);
    if (b.status === 'lost') return -b.stake;
    return 0;
  }

  function paris(el) {
    settle();
    const bets = App.store.bets();
    const settled = bets.filter(b => b.status === 'won' || b.status === 'lost');
    const staked = settled.reduce((s, b) => s + b.stake, 0);
    const pnl = bets.reduce((s, b) => s + profit(b), 0);
    const won = settled.filter(b => b.status === 'won').length;
    const pending = bets.filter(b => b.status === 'pending');
    const tiles = [
      ['Bénéfice', U.signedMoney(pnl), pnl > 0 ? 'good' : pnl < 0 ? 'bad' : ''],
      ['Rendement (ROI)', staked ? U.signedPct(pnl / staked) : '–', pnl > 0 ? 'good' : pnl < 0 ? 'bad' : ''],
      ['Réussite', settled.length ? U.pct(won / settled.length, 0) : '–', ''],
      ['En cours', `${pending.length} · ${U.money(pending.reduce((s, b) => s + b.stake, 0))}`, ''],
    ];
    el.innerHTML = `<h1>Mes paris</h1>
      <p class="sub">Note tous tes paris, même ceux faits ailleurs, pour suivre ton bénéfice réel.
        Ceux ajoutés depuis le site se règlent tout seuls avec les vrais résultats.</p>
      <div class="tiles">${tiles.map(t => `<div class="tile"><small>${t[0]}</small><b class="${t[2]}">${t[1]}</b></div>`).join('')}</div>
      ${bankrollChart(bets)}
      <form class="card pad addform" id="addf">
        <h3>Ajouter un pari</h3>
        <div class="grid">
          <label>Match<input name="match" required placeholder="Lens – Lille"></label>
          <label>Pari<input name="pick" required placeholder="Victoire Lens"></label>
          <label>Cote<input name="odds" required inputmode="decimal" placeholder="2,10"></label>
          <label>Mise (€)<input name="stake" required inputmode="decimal" placeholder="5"></label>
        </div>
        <button class="btn" type="submit">Ajouter</button>
      </form>
      ${bets.length ? `<section class="card"><div class="scroll"><table class="tbl bets">
        <thead><tr><th>Date</th><th>Match</th><th>Pari</th><th class="r">Cote</th><th class="r">Mise</th><th>Statut</th><th class="r">Gain</th><th></th></tr></thead>
        <tbody>${bets.map(b => {
          const g = profit(b);
          return `<tr data-id="${esc(b.id)}">
          <td class="mute">${U.shortDate(b.created)}</td>
          <td>${esc(b.match)}${b.demo ? ' <span class="tag">démo</span>' : ''}${b.score ? `<div class="mute small">Score ${esc(b.score)}</div>` : ''}</td>
          <td>${esc(b.pick)}${b.legs ? `<ul class="legs">${b.legs.map(l => `<li class="${legResult(l)}">${esc(l.match)} : ${esc(l.pick)} <span class="mute">${U.fmt(l.odds)}</span></li>`).join('')}</ul>` : ''}</td><td class="r">${U.fmt(b.odds)}</td>
          <td class="r"><input class="stake" inputmode="decimal" value="${esc(U.fmt(b.stake))}" aria-label="Mise"></td>
          <td><select class="stat" aria-label="Statut">${Object.keys(STATUS).map(k =>
            `<option value="${k}"${k === b.status ? ' selected' : ''}>${STATUS[k]}</option>`).join('')}</select></td>
          <td class="r v ${g > 0 ? 'good' : g < 0 ? 'bad' : ''}">${b.status === 'pending' ? '–' : U.signedMoney(g)}</td>
          <td class="r"><button class="x" type="button" aria-label="Supprimer ce pari">✕</button></td></tr>`;
        }).join('')}</tbody></table></div></section>` : empty('Aucun pari pour l\'instant. Ajoute-en un ci-dessus ou depuis la page Value bets.')}`;

    App.onForm(el.querySelector('#addf'), e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const odds = U.num(fd.get('odds')), stake = U.num(fd.get('stake'));
      if (!odds || odds <= 1 || !stake || stake <= 0) { App.toast('Cote ou mise invalide.'); return; }
      App.store.addBet({ match: fd.get('match').trim(), pick: fd.get('pick').trim(), odds, stake });
      App.render();
    });
    el.querySelectorAll('tr[data-id]').forEach(tr => {
      const id = tr.dataset.id;
      tr.querySelector('.stat').addEventListener('change', e => { App.store.updateBet(id, { status: e.target.value }); App.render(); });
      tr.querySelector('.stake').addEventListener('change', e => {
        const v = U.num(e.target.value);
        if (v != null && v > 0) App.store.updateBet(id, { stake: v });
        App.render();
      });
      tr.querySelector('.x').addEventListener('click', () => { App.store.removeBet(id); App.render(); });
    });
  }

  // ---------- Réglages ----------
  function reglages(el) {
    const s = settings();
    const allBooks = P().books.slice().sort((a, b) => a.name.localeCompare(b.name));
    const mine = S().myBooks();
    const frIds = allBooks.map(b => b.id).filter(id => S().FR_BOOKS.includes(id));
    el.innerHTML = `<h1>Réglages</h1>
      <form class="card pad settings" id="setf">
        <label>Bankroll (€)<input name="bankroll" inputmode="decimal" value="${esc(U.fmt(s.bankroll))}">
          <small>Le capital que tu consacres aux paris. Les mises conseillées en dépendent.</small></label>
        <label>Seuil de value bet (%)<input name="threshold" inputmode="decimal" value="${esc(U.fmt(s.threshold, 1))}">
          <small>Valeur minimale pour qu'un pari soit signalé. 7 % par défaut : en dessous, l'écart peut n'être que du bruit.</small></label>
        <label>Prudence des mises<select name="kelly">
          ${[[0.1, 'Très prudent (10 % de Kelly)'], [0.25, 'Prudent (25 % de Kelly)'], [0.5, 'Agressif (50 % de Kelly)']]
            .map(([v, t]) => `<option value="${v}"${v === s.kelly ? ' selected' : ''}>${t}</option>`).join('')}</select>
          <small>Le critère de Kelly calcule la mise idéale selon la valeur du pari. En prendre une fraction limite les pertes quand le modèle se trompe.</small></label>
        <label>Mise maximale (% de la bankroll)<input name="maxStake" inputmode="decimal" value="${esc(U.fmt(s.maxStake, 1))}">
          <small>Plafond de sécurité pour un seul pari.</small></label>
        <fieldset class="books"><legend>Mes bookmakers</legend>
          <small>Les value bets ne sont cherchés que chez les bookmakers cochés : ceux où tu peux vraiment parier.</small>
          <div class="booklist">${allBooks.map(b => `<label class="ck"><input type="checkbox" name="books" value="${esc(b.id)}"${mine.has(b.id) ? ' checked' : ''}>
            ${esc(b.name)}${S().FR_BOOKS.includes(b.id) ? ' <span class="tag">FR</span>' : ''}</label>`).join('')}</div>
          ${frIds.length ? '<button class="btn ghost2" id="frb" type="button">Seulement les bookmakers français</button>' : ''}
        </fieldset>
        <button class="btn" type="submit">Enregistrer</button>
      </form>
      <section class="card pad" id="account"></section>
      <section class="card pad"><h3>Données</h3>
        <p class="mute" id="dataNote">Tes réglages et tes paris sont enregistrés dans ce navigateur uniquement.</p>
        <button class="btn ghost" id="clr" type="button">Effacer tous mes paris</button></section>`;
    renderAccount(el);
    App.onForm(el.querySelector('#setf'), e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const patch = {
        bankroll: U.num(fd.get('bankroll')), threshold: U.num(fd.get('threshold')),
        kelly: U.num(fd.get('kelly')), maxStake: U.num(fd.get('maxStake')),
      };
      if (Object.values(patch).some(v => v == null || v < 0)) { App.toast('Une valeur est invalide.'); return; }
      const books = fd.getAll('books');
      if (allBooks.length && !books.length) { App.toast('Coche au moins un bookmaker.'); return; }
      if (allBooks.length) patch.books = books;
      App.store.setSettings(patch);
      App.toast('Réglages enregistrés.');
    });
    const frb = el.querySelector('#frb');
    if (frb) frb.addEventListener('click', () => {
      el.querySelectorAll('input[name=books]').forEach(c => { c.checked = frIds.includes(c.value); });
    });
    // Deux clics pour effacer : le premier demande confirmation.
    const clr = el.querySelector('#clr');
    clr.addEventListener('click', () => {
      if (clr.dataset.sure) { App.store.clearBets(); App.toast('Paris effacés.'); clr.textContent = 'Effacer tous mes paris'; delete clr.dataset.sure; return; }
      clr.dataset.sure = '1';
      clr.textContent = 'Clique encore pour confirmer';
      setTimeout(() => { if (clr.dataset.sure) { delete clr.dataset.sure; clr.textContent = 'Effacer tous mes paris'; } }, 4000);
    });
  }

  // Carte « Compte » dans les réglages : connexion / inscription pour sauvegarder en ligne (si Supabase est configuré).
  function renderAccount(el) {
    const box = el.querySelector('#account');
    const note = el.querySelector('#dataNote');
    if (!box) return;
    const C = App.cloud;
    if (!C || !C.enabled) {
      box.innerHTML = `<h3>Compte</h3><p class="mute">La sauvegarde en ligne n'est pas activée. Tes données restent dans ce navigateur.</p>`;
      return;
    }
    const u = C.user && C.user();
    if (u) {
      box.innerHTML = `<h3>Compte</h3>
        <p class="mute">Connecté : <b>${esc(u.email || 'toi')}</b>. Tes paris et favoris sont sauvegardés en ligne et te suivent sur tous tes appareils.</p>
        <button class="btn ghost" id="signout" type="button">Se déconnecter</button>`;
      if (note) note.textContent = 'Tes réglages et tes paris sont sauvegardés en ligne (et gardés dans ce navigateur).';
      box.querySelector('#signout').addEventListener('click', async () => { await C.signOut(); });
      return;
    }
    box.innerHTML = `<h3>Compte</h3>
      <p class="mute">Crée un compte pour retrouver tes paris et tes favoris sur tous tes appareils.</p>
      <form class="settings" id="authf" autocomplete="on">
        <label>Email<input name="email" type="email" required autocomplete="email"></label>
        <label>Mot de passe<input name="password" type="password" required minlength="6" autocomplete="current-password"><small>6 caractères minimum.</small></label>
        <div class="row-btns"><button class="btn" type="submit" data-a="in">Se connecter</button>
          <button class="btn ghost" type="submit" data-a="up">Créer un compte</button></div>
        <p class="mute small" id="authmsg"></p>
      </form>`;
    let act = 'in';
    box.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', () => { act = b.dataset.a; }));
    App.onForm(box.querySelector('#authf'), async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const email = fd.get('email'), password = fd.get('password');
      const msg = box.querySelector('#authmsg');
      msg.textContent = act === 'up' ? 'Création…' : 'Connexion…';
      const r = act === 'up' ? await C.signUp(email, password) : await C.signIn(email, password);
      if (r.error) { msg.textContent = 'Erreur : ' + r.error; return; }
      if (r.needConfirm) { msg.textContent = 'Compte créé. Vérifie ta boîte mail pour confirmer, puis connecte-toi.'; return; }
      msg.textContent = 'Connecté.';
    });
  }

  return {
    matchs, match, classements, equipe, paris, reglages,
    // Petits composants partagés avec les autres pages (bilan.js, combo.js).
    aiCardFor: m => aiCard(m, Date.now()),
    h: { matchCard, sbRow, ring, matchPts, teamLink, link, badge, lgIcon, chips, leagueChips, empty, vclass, doubtTag, favBtn, matchRow, profit, avatar, aiCard, addBtn, formList,
      formPills, probSplit, favPct, potmMini, pickFace, probList, formBlock, rankCtx, diffBars },
  };
})();
