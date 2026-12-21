// Les pages du site. Chaque vue reçoit l'élément <main> et la route { parts, q }.
App.views = (() => {
  const U = App.util;
  const esc = U.esc;
  const S = () => App.sport();
  const P = () => S().provider;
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
    html += leagueChips(lg, id => link('/', { ...q, l: id }));
    html += favSection(now, lg);
    if (f !== 'live') html += dayRecap(list, now);

    let body = '';
    for (const L of P().leagues()) {
      const ms = list.filter(m => m.league === L.id).sort((a, b) => a.kickoff - b.kickoff);
      if (!ms.length) continue;
      const ctx = rankCtx(L.id);
      body += `<section class="lgroup"><div class="lg-h">${lgIcon(L)}<b>${esc(L.name)}</b><small>${esc(L.country || '')}</small><span class="lg-n">${ms.length} match${ms.length > 1 ? 's' : ''}</span></div>
        ${ms.map(m => matchCard(m, now, ctx)).join('')}</section>`;
    }
    html += body || empty(f === 'live' ? 'Aucun match en direct pour le moment.' : 'Aucun match ce jour-là.');
    el.innerHTML = html;
  }

  // « À retenir » : les favoris les plus nets, les matchs serrés et (foot) les nuls possibles du jour.
  function dayRecap(list, now) {
    const up = list.filter(m => P().status(m, now).s === 'upcoming').map(m => ({ m, p: (safeAnalyse(m) || {}).pred })).filter(x => x.p && x.p['1'] != null);
    if (up.length < 3) return '';
    const top = x => Math.max(x.p['1'], x.p['2']);
    const name = id => esc(P().team(id).name);
    const fav = x => (x.p['1'] >= x.p['2'] ? x.m.home : x.m.away);
    const item = (x, txt) => `<li><a href="${link('/match/' + x.m.id)}"><b>${name(x.m.home)} – ${name(x.m.away)}</b></a> <span class="mute small">${U.time(x.m.kickoff)} · ${txt}</span></li>`;
    const strong = up.filter(x => App.confidence(x.p, S().id).k === 'hi').sort((a, b) => top(b) - top(a)).slice(0, 4);
    const close = up.filter(x => App.confidence(x.p, S().id).k === 'low').sort((a, b) => top(a) - top(b)).slice(0, 3);
    const draws = S().id === 'football' ? up.filter(x => x.p.X >= DRAW_HINT).sort((a, b) => b.p.X - a.p.X).slice(0, 3) : [];
    const col = (t, cl, xs, f) => xs.length ? `<div><p class="lbl"><span class="cf ${cl}">${t}</span></p><ul class="abs">${xs.map(f).join('')}</ul></div>` : '';
    const cols = [
      col('Favoris nets', 'cf-hi', strong, x => item(x, `${name(fav(x))} à ${U.pct(top(x), 0)}`)),
      col('Matchs serrés', 'cf-low', close, x => item(x, `${U.pct(x.p['1'], 0)} / ${U.pct(x.p['2'], 0)}`)),
      col('Nul possible', 'cf-mid', draws, x => item(x, `nul à ${U.pct(x.p.X, 0)}`)),
    ].filter(Boolean);
    if (!cols.length) return '';
    return `<section class="card pad recap"><div class="sim-head"><h3>À retenir</h3><span class="kicker">${up.length} matchs à venir ce jour</span></div>
      <div class="recap-g">${cols.join('')}</div></section>`;
  }
  const DRAW_HINT = 0.29; // au-delà, le nul est presque aussi probable que la victoire d'une des deux équipes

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
  function dots(teamId, before) {
    const f = P().form(teamId, 5, before).reverse();
    return f.length ? `<span class="dots">${f.map(x => `<i class="${x.res}" title="${esc(x.opp.name)} ${x.gf}-${x.ga}"></i>`).join('')}</span>` : '';
  }
  function h2hLine(m) {
    const hh = P().h2h(m.home, m.away, m.kickoff);
    if (!hh.length) return '';
    let w = 0, l = 0;
    for (const x of hh) { const gh = x.home === m.home ? x.fh : x.fa, ga = x.home === m.home ? x.fa : x.fh; if (gh > ga) w++; else if (gh < ga) l++; }
    return `H2H <b>${w}-${l}</b>`;
  }

  // Carte d'un match : les deux équipes côte à côte, cote, probabilité, forme ; le favori est surligné.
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

  function matchCard(m, now, ctx = {}) {
    const H = P().team(m.home), A = P().team(m.away);
    const st = P().status(m, now), sc = P().score(m, now);
    const an = safeAnalyse(m), p = an && an.pred;
    const p1 = p ? p['1'] : null, p2 = p ? p['2'] : null;
    const favSide = p1 != null && p2 != null ? (p1 >= p2 ? 'h' : 'a') : null;
    const won = st.s === 'ft' && sc ? (sc.h > sc.a ? 'h' : sc.h < sc.a ? 'a' : 'n') : null;
    const row = k => an && an.rows.find(x => x.mk.k === k);
    const odd = k => { const x = row(k); return x && x.best ? U.fmt(x.best.o) : null; };
    const side = (T, s, pr, k) => {
      const r = ctx[T.id];
      const o = odd(k);
      const cls = [favSide === s && st.s === 'upcoming' ? 'is-fav' : '', won === s ? 'win' : '', won && won !== s && won !== 'n' ? 'lose' : ''].join(' ');
      return `<div class="tp ${cls}">
        <div class="tp-t">${badge(T)}<div class="tp-n"><b>${esc(T.name)}</b><small>${r ? (S().rankTxt ? S().rankTxt(r.x) : `${ord(r.rank)} · ${r.pts} pts`) : S().cardSub ? S().cardSub(T, m) : esc(P().league(m.league).name)}</small></div>
          ${sc ? `<div class="tp-sc">${s === 'h' ? sc.h : sc.a}</div>` : o ? `<div class="tp-o"><small>Cote</small><b>${o}</b></div>` : ''}</div>
        <div class="tp-b">${dots(T.id, m.kickoff)}${pr != null ? `<span class="tp-p">${U.pct(pr, 0)}</span>` : ''}${favSide === s && st.s === 'upcoming' ? '<span class="tp-f">Favori</span>' : ''}</div>
      </div>`;
    };
    const rl = P().roundLabel ? P().roundLabel(m) : '';
    const live = ['live', 'ht'].includes(st.s);
    const draw = odd('X');
    const conf = App.confidence(p, S().id);
    return `<a class="mc${live ? ' is-live' : ''}" href="${link('/match/' + m.id)}">
      <div class="mc-h">${rl ? `<span class="tag">${esc(rl)}</span>` : ''}${conf && st.s === 'upcoming' ? `<span class="cf cf-${conf.k}">${conf.label}</span>` : ''}${p && p.X >= DRAW_HINT && S().id === 'football' && st.s === 'upcoming' ? '<span class="cf cf-draw" title="Nul presque aussi probable qu’une victoire">Nul possible</span>' : ''}<span class="mc-w">${statusLong(m, now)}</span></div>
      <div class="mc-b">${side(H, 'h', p1, '1')}<div class="vs">VS${draw ? `<small>N ${draw}</small>` : ''}</div>${side(A, 'a', p2, '2')}</div>
      <div class="mc-f"><span>${h2hLine(m)}</span><span class="go">Voir l'analyse →</span></div>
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
      ${list.map(m => matchCard(m, now, rankCtx(m.league))).join('')}</section>`;
  }

  // Match à la une : un match en direct, sinon le match le plus serré à venir, sinon le dernier résultat.
  function featured(list, an, now) {
    const st = m => P().status(m, now).s;
    const best = m => {
      const a = an.get(m.id);
      return a && a.pred && a.pred['1'] != null ? -Math.abs(a.pred['1'] - a.pred['2']) : -1;
    };
    const live = list.filter(m => st(m) === 'live' || st(m) === 'ht');
    const up = list.filter(m => st(m) === 'upcoming');
    let m, kicker;
    if (live.length) { m = live[0]; kicker = 'En direct'; }
    else if (up.length) {
      m = up.slice().sort((a, b) => best(b) - best(a) || a.kickoff - b.kickoff)[0];
      kicker = 'Match à suivre';
    } else if (list.length) { m = list[list.length - 1]; kicker = 'Dernier résultat'; }
    else return '';
    const H = P().team(m.home), A = P().team(m.away), L = P().league(m.league);
    const sc = P().score(m, now);
    const a = an.get(m.id);
    const open = st(m) === 'upcoming';
    const names = [H.name, 'Nul', A.name];
    const odds = a ? a.rows.slice(0, 3).filter(x => x.best).map((x, i) =>
      `<span class="odd"><small>${esc(names[i])}</small>${U.fmt(x.best.o)}</span>`).join('') : '';
    return `<section class="feature" aria-label="Match à la une">
      <div class="f-kicker"><span class="tag">${kicker}</span>${lgIcon(L)}<span>${esc(L.name)}</span></div>
      <div class="f-board">
        <div class="f-team">${badge(H, true)}<span>${esc(H.name)}</span></div>
        <div class="f-mid"><div class="f-score">${sc ? `${sc.h} - ${sc.a}` : U.time(m.kickoff)}</div><div class="f-when">${statusLong(m, now)}</div></div>
        <div class="f-team">${badge(A, true)}<span>${esc(A.name)}</span></div>
      </div>
      ${odds ? `<div class="f-odds">${odds}</div>` : ''}
      <a class="f-cta" href="${link('/match/' + m.id)}">Voir l'analyse</a>
    </section>`;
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
    const tab = r.q.t || 'analyse';
    const goals = P().goalsSoFar(m, now);

    let html = `<a class="back" href="${link('/', { d: U.dayKey(m.kickoff) })}">← Tous les matchs</a>
    <section class="card mhead">${matchHead(m, H, A, L, sc, now)}
      ${S().views && S().views.headEvents ? S().views.headEvents(m, H, A, now) : ''}
      ${goals.length ? `<ul class="goals">${goals.map(g =>
        `<li class="${g.side}"><b>${g.min}'</b> ⚽ But ${esc((g.side === 'home' ? H : A).name)}</li>`).join('')}</ul>` : ''}
    </section>`;

    html += chips(S().tabs || [
      { id: 'analyse', label: 'Analyse' }, { id: 'ia', label: '✦ IA' }, { id: 'cotes', label: 'Cotes' },
      { id: 'forme', label: 'Forme' }, { id: 'classement', label: 'Classement' },
    ], tab, id => link('/match/' + m.id, { t: id }));

    const SV = S().views || {};
    if (tab === 'ia') html += (SV.iaTab || iaTab)(m, H, A, now);
    else if (tab === 'cotes') html += oddsTab(m);
    else if (tab === 'forme') html += (SV.formTab || formTab)(m, H, A);
    else if (tab === 'classement') html += standingsTable(m.league, [m.home, m.away]);
    else if (SV.extraTabs && SV.extraTabs[tab]) html += SV.extraTabs[tab](m, H, A, now);
    else html += (SV.analyseTab || analyseTab)(m, H, A, now);
    el.innerHTML = html;
  }

  // En-tête de la fiche : deux cartes d'équipe avec leur probabilité de victoire, puis quelques chiffres clés.
  function matchHead(m, H, A, L, sc, now) {
    const an = safeAnalyse(m), p = an && an.pred;
    const ctx = rankCtx(m.league);
    const st = P().status(m, now);
    const p1 = p ? p['1'] : null, p2 = p ? p['2'] : null, pX = p && p.X != null ? p.X : 0;
    const favSide = p1 != null ? (p1 >= p2 ? 'h' : 'a') : null;
    const conf = App.confidence(p, S().id);
    const rec = id => {
      const f = P().form(id, 50, m.kickoff);
      const w = f.filter(x => x.res === 'V').length, d = f.filter(x => x.res === 'N').length, l = f.filter(x => x.res === 'D').length;
      return { w, d, l, n: f.length };
    };
    const card = (T, s, pr) => {
      const r = ctx[T.id], b = rec(T.id);
      return `<div class="tc ${favSide === s ? 'is-fav' : 'oth'}">
        <div class="tc-t">${badge(T, true)}<div class="tc-n"><b>${teamLink(T)} ${favBtn(T)}</b><small>${r ? (S().rankTxt ? S().rankTxt(r.x) : `${ord(r.rank)} du classement · ${r.pts} pts`) : S().cardSub ? S().cardSub(T, m) : esc(L.name)}${favSide === s ? ' · <span class="crown">Favori</span>' : ''}</small></div>
          ${pr != null ? `<div class="tc-p"><b>${U.pct(pr, 0)}</b><small>probabilité</small></div>` : ''}</div>
        ${b.n ? `<div class="tc-r"><span class="lbl">Bilan cette saison</span><div class="tc-bar"><span class="mono">${b.w}V</span><i><u style="width:${(b.w / b.n) * 100}%"></u></i><span class="mono mute">${b.l}D</span><em>${U.pct(b.w / b.n, 0)}</em></div></div>` : ''}
        <div class="tc-f"><span class="lbl">Forme</span>${P().form(T.id, 5, m.kickoff).reverse().map(x => `<span class="pill ${x.res}" title="${esc(x.opp.name)} ${x.gf}-${x.ga}">${x.res}</span>`).join('')}</div>
      </div>`;
    };
    const rl = P().roundLabel ? P().roundLabel(m) : '';
    const hh = h2hLine(m);
    const unit = S().unit || 'buts';
    const mu = an && (an.mu || null);
    const tiles = [];
    if (ctx[H.id] && ctx[A.id]) tiles.push(['Classement', `${ord(ctx[H.id].x.crank || ctx[H.id].rank)} / ${ord(ctx[A.id].x.crank || ctx[A.id].rank)}`, `${H.short} / ${A.short}`]);
    if (hh) tiles.push(['Face-à-face', hh.replace(/^H2H /, '').replace(/<\/?b>/g, ''), `victoires ${H.short} – ${A.short}`]);
    if (mu) tiles.push([`${unit[0].toUpperCase()}${unit.slice(1)} attendus`, `${U.fmt(mu.h, 1)} – ${U.fmt(mu.a, 1)}`, 'simulation']);
    else if (p && p.O25 != null) tiles.push(['Plus de 2,5 buts', U.pct(p.O25, 0), 'probabilité']);
    if (p && pX > 0.01) tiles.push(['Match nul', U.pct(pX, 0), 'probabilité']);
    return `<div class="mh-tags"><span class="tag">${lgIcon(L)} ${esc(L.name)}</span>${rl ? `<span class="tag">${esc(rl)}</span>` : ''}<span class="tag">${statusLong(m, now)}</span>${conf && st.s === 'upcoming' ? `<span class="cf cf-${conf.k}" title="${esc(confTip(conf))}">${conf.label}</span>` : ''}</div>
      <div class="duo">${card(H, 'h', p1)}<div class="mh-mid">${sc ? `<div class="big">${sc.h}<i>-</i>${sc.a}</div>` : `<div class="mh-ko">${U.time(m.kickoff)}</div>`}<small>${st.s === 'upcoming' ? 'VS' : ''}</small></div>${card(A, 'a', p2)}</div>
      ${p1 != null ? `<div class="pb2"><div class="pb2-h"><b class="${favSide === 'h' ? 'g' : 'b'}">${esc(H.name)}</b><span class="lbl">Probabilité de victoire</span><b class="${favSide === 'a' ? 'g' : 'b'}">${esc(A.name)}</b></div>
        <div class="pb2-t"><i class="${favSide === 'h' ? 'g' : 'b'}" style="flex:${p1}"></i>${pX > 0.01 ? `<i class="n" style="flex:${pX}"></i>` : ''}<i class="${favSide === 'a' ? 'g' : 'b'}" style="flex:${p2}"></i></div></div>` : ''}
      ${tiles.length ? `<div class="kt">${tiles.map(t => `<div><span class="lbl">${t[0]}</span><b>${t[1]}</b><small>${esc(t[2])}</small></div>`).join('')}</div>` : ''}`;
  }

  // Prédiction : le match simulé 100 000 fois (voir js/sim.js).
  function simCard(m, H, A, an) {
    const r = App.sim.forMatch(m, an.pred);
    const out = [[r.p1, `Victoire ${H.name}`], [r.pX, 'Match nul'], [r.p2, `Victoire ${A.name}`]].sort((a, b) => b[0] - a[0]);
    const fav = out[0];
    const conf = fav[0] >= 0.6 ? 'forte' : fav[0] >= 0.45 ? 'moyenne' : 'faible';
    const lbl = { 1: H.name, N: 'Nul', 2: A.name };
    const maxScore = r.top[0].p, maxGoals = Math.max(...r.goals);
    const n = r.n.toLocaleString('fr-FR');
    const nw = t => `<span class="nw">${t}</span>`;
    return `<section class="card pad sim">
      <div class="sim-head"><h3>Prédiction</h3><span class="mute small">${n} matchs simulés en ${r.ms} ms</span></div>
      <div class="verdict">
        <div><small>Issue la plus probable</small><b>${esc(fav[1])}</b><span>${U.pct(fav[0], 0)} des simulations · confiance ${conf}</span></div>
        <div><small>Score le plus probable</small><b>${r.top[0].s}</b><span>${U.pct(r.top[0].p, 1)} des simulations</span></div>
      </div>
      <div class="sim-grid">
        <div><h4>Scores les plus fréquents</h4>
          ${r.top.map(x => `<div class="hrow"><span>${x.s}</span><i style="width:${(x.p / maxScore) * 100}%"></i><b>${U.pct(x.p, 1)}</b></div>`).join('')}</div>
        <div><h4>Nombre de buts dans le match</h4>
          ${r.goals.map((g, i) => `<div class="hrow"><span>${i === 6 ? '6+' : i}</span><i style="width:${(g / maxGoals) * 100}%"></i><b>${U.pct(g, 0)}</b></div>`).join('')}</div>
      </div>
      <div class="facts">
        <div><small>Buts attendus</small><b>${U.fmt(r.lh, 1)} – ${U.fmt(r.la, 1)}</b></div>
        <div><small>Plus de 1,5 / 2,5 / 3,5 buts</small><b>${nw(U.pct(r.o15, 0))} · ${nw(U.pct(r.o25, 0))} · ${nw(U.pct(r.o35, 0))}</b></div>
        <div><small>Les deux marquent</small><b>${U.pct(r.btts, 0)}</b></div>
        <div><small>Ouvre le score</small><b>${nw(esc(H.short) + ' ' + U.pct(r.firstH, 0))} · ${nw(esc(A.short) + ' ' + U.pct(r.firstA, 0))}</b></div>
        <div><small>Ne prend pas de but</small><b>${nw(esc(H.short) + ' ' + U.pct(r.csH, 0))} · ${nw(esc(A.short) + ' ' + U.pct(r.csA, 0))}</b></div>
        <div><small>Mi-temps / fin (le plus fréquent)</small><b>${esc(lbl[r.htft[0].k[0]])} / ${esc(lbl[r.htft[0].k[2]])}</b> <span class="mute">${U.pct(r.htft[0].p, 0)}</span></div>
      </div>
      ${scorersBlock(r, H, A)}
      <h4 class="sim-h4">Autres paris (calculés par la simulation)</h4>
      <div class="scroll"><table class="tbl extra">
        <thead><tr><th>Pari</th><th class="r">Proba</th><th class="r">Cote juste</th></tr></thead>
        <tbody>${extraBets(r, H, A).map(([t, p]) => `<tr><td>${esc(t)}</td><td class="r">${U.pct(p, 0)}</td><td class="r"><b>${p > 0.005 ? U.fmt(1 / p) : '–'}</b></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="note">Cote juste = cote à partir de laquelle le pari devient rentable. Ces paris n'ont pas de cotes dans nos données : compare toi-même.</p>
      <p class="note">Chaque simulation tire la forme du jour des deux équipes, le nombre de buts de chacune et la minute de chaque but,
      à partir des probabilités estimées ci-dessous (modèle + avis des bookmakers). Ce n'est pas une certitude :
      même l'issue la plus probable ne se produit que dans ${U.pct(fav[0], 0)} des cas.</p>
    </section>`;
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
  function scorersBlock(r, H, A) {
    if (!r.scorers) return `<p class="note">Pas encore de données de buteurs pour ce match.</p>`;
    const table = (T, list) => {
      const top = list.slice().sort((a, b) => b.any - a.any).slice(0, 6);
      if (!top.length) return `<div><h4 class="sim-h4">${badge(T)} ${esc(T.name)}</h4><p class="mute small">Pas de données de buteurs.</p></div>`;
      return `<div><h4 class="sim-h4">${badge(T)} ${esc(T.name)}</h4>
        <table class="tbl small scorers"><thead><tr><th>Joueur</th><th class="r">Marque</th><th class="r">Cote juste</th><th class="r">1er buteur</th><th class="r">Doublé</th></tr></thead>
        <tbody>${top.map(p => `<tr><td><div class="pl">${avatar(p, T)}<div><b>${esc(p.name)}</b><div class="mute small">${p.g} but${p.g > 1 ? 's' : ''} en ${p.pm} match${p.pm > 1 ? 's' : ''}${p.pen ? ` · ${p.pen} pen.` : ''}</div></div></div></td>
          <td class="r"><b>${U.pct(p.any, 0)}</b></td><td class="r">${p.any > 0.005 ? U.fmt(1 / p.any) : '–'}</td>
          <td class="r">${U.pct(p.first, 0)}</td><td class="r">${U.pct(p.two, 0)}</td></tr>`).join('')}</tbody></table></div>`;
    };
    return `<h4 class="sim-h4 big">Buteurs potentiels</h4>
      <div class="sim-grid">${table(H, r.scorers.home)}${table(A, r.scorers.away)}</div>
      <p class="note">Dans chaque simulation, chaque but est donné à un joueur au prorata de ses buts cette saison.
      Le site ne connaît ni les blessés ni la composition d'équipe : vérifie que le joueur est titulaire avant de parier. Photos : TheSportsDB.</p>`;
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

  // Analyse IA : texte écrit à l'avance par Claude (site GitHub, voir scripts/ai.mjs),
  // ou demandé à la volée dans l'artifact (bouton « Demander à l'IA », géré dans app.js).
  function aiHtml(text) {
    const lines = String(text).split('\n').map(l => l.trim()).filter(Boolean);
    let html = '', list = [];
    const flush = () => { if (list.length) { html += `<ul>${list.join('')}</ul>`; list = []; } };
    for (const raw of lines) {
      const l = raw.replace(/\*\*/g, '');
      const head = l.match(/^#{1,4}\s*(.*)$/);
      if (head) { flush(); html += `<h4${/idée de pari/i.test(head[1]) ? ' class="ai-bet-h"' : ''}>${esc(head[1])}</h4>`; continue; }
      const bullet = l.match(/^[•\-*]\s*(.*)$/);
      if (bullet) { list.push(`<li>${esc(bullet[1])}</li>`); continue; }
      flush();
      const lab = l.match(/^(Verdict|Pari)\s*:\s*(.*)$/i);
      html += lab ? `<p><b>${esc(lab[1])}</b> ${esc(lab[2])}</p>` : `<p>${esc(l)}</p>`;
    }
    flush();
    return html;
  }

  // Onglet IA : pronostic chiffré, grille des scores, puis l'analyse rédigée par Claude.
  function iaTab(m, H, A, now) {
    const an = S().analyse(m);
    const r = App.sim.forMatch(m, an.pred);
    const st = P().status(m, now).s;
    const sc = st === 'ft' ? P().score(m, now) : null;
    const res = sc ? (sc.h > sc.a ? '1' : sc.h < sc.a ? '2' : 'X') : null;
    const fav = [['1', r.p1, H.name], ['X', r.pX, 'Match nul'], ['2', r.p2, A.name]].sort((a, b) => b[1] - a[1])[0];
    const [tH, tA] = r.top[0].s.split('-').map(Number);
    const all = r.scorers ? [...r.scorers.home.map(p => ({ ...p, T: H })), ...r.scorers.away.map(p => ({ ...p, T: A }))].sort((a, b) => b.any - a.any) : [];
    const yes = b => (b ? 'Oui' : 'Non');
    const mark = ok => (sc ? `<i class="ok ${ok ? 'y' : 'n'}" aria-label="${ok ? 'juste' : 'raté'}">${ok ? '✓' : '✗'}</i>` : '');
    const rows = [
      ['Vainqueur', fav[0] === 'X' ? 'Match nul' : fav[2], `${U.pct(fav[1], 0)}`, res && res === fav[0]],
      ['Score le plus probable', r.top[0].s, U.pct(r.top[0].p, 1), sc && sc.h === tH && sc.a === tA],
      ['Les deux équipes marquent', yes(r.btts >= 0.5), U.pct(r.btts, 0), sc && (sc.h > 0 && sc.a > 0) === (r.btts >= 0.5)],
      ['Plus de 2,5 buts', yes(r.o25 >= 0.5), U.pct(r.o25, 0), sc && (sc.h + sc.a > 2) === (r.o25 >= 0.5)],
      ['Buts attendus', `${U.fmt(r.lh + r.la, 1)}`, `${U.fmt(r.lh, 1)} – ${U.fmt(r.la, 1)}`, null],
    ];
    if (all.length) rows.push(['Buteur le plus probable', `${all[0].name}`, U.pct(all[0].any, 0), null]);
    const verdict = sc ? (res === fav[0]
      ? `<p class="aicheck y">✓ Pronostic juste ! ${res === 'X' ? 'Match nul' : `Vainqueur : ${esc(res === '1' ? H.name : A.name)}`} (${sc.h}-${sc.a})</p>`
      : `<p class="aicheck n">✗ Pronostic raté : ${res === 'X' ? 'match nul' : `victoire de ${esc(res === '1' ? H.name : A.name)}`} ${sc.h}-${sc.a}</p>`) : '';

    let html = `<section class="card pad aipro">
      <div class="sim-head"><h3>Pronostic de l'IA</h3><span class="mute small">${st === 'upcoming' ? 'Calculé avec les dernières cotes' : 'Calculé avant le match'}</span></div>
      <table class="aipro-t"><tbody>${rows.map(([k, v, p, ok]) => `<tr><td>${esc(k)}</td><td class="r"><b>${esc(v)}</b> <span class="mute small nw">${esc(p)}</span>${ok == null ? '' : mark(ok)}</td></tr>`).join('')}</tbody></table>
      <div class="ai1x2">
        <small>Probabilité de victoire sur le temps réglementaire</small>
        <div class="row">${badge(H)}<b class="${fav[0] === '1' ? 'top' : ''}">${U.pct(r.p1, 0)}</b><i></i><b class="${fav[0] === 'X' ? 'top' : ''}">${U.pct(r.pX, 0)}</b><i></i><b class="${fav[0] === '2' ? 'top' : ''}">${U.pct(r.p2, 0)}</b>${badge(A)}</div>
        ${verdict}
      </div>
    </section>`;

    // Grille : buts de l'équipe à domicile en lignes (5 en haut), buts de l'équipe à l'extérieur en colonnes.
    const max = Math.max(...r.grid.flat());
    const cell = (h, a) => {
      const p = r.grid[h][a];
      const real = sc && sc.h === h && sc.a === a;
      const txt = p < 0.001 ? '<0,1' : U.fmt(p * 100, 1);
      const k = 0.12 + 0.88 * Math.sqrt(p / max);
      return `<td class="${real ? 'real ' : ''}${k > 0.6 ? 'hi' : ''}" style="--a:${Math.round(k * 100)}%" title="${esc(H.short)} ${h} – ${a} ${esc(A.short)} : ${U.pct(p, 1)}">${txt}</td>`;
    };
    html += `<section class="card pad aigrid">
      <h3>Probabilité de chaque score</h3>
      <p class="mute small">En % des 100 000 matchs simulés${sc ? ' · encadré : le score final' : ''}.</p>
      <div class="scroll"><table class="sgrid" aria-label="Probabilité de chaque score">
        <tbody>${[5, 4, 3, 2, 1, 0].map(h => `<tr><th scope="row">${h}</th>${[0, 1, 2, 3, 4, 5].map(a => cell(h, a)).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr><th></th>${[0, 1, 2, 3, 4, 5].map(a => `<th>${a}</th>`).join('')}</tr></tfoot>
      </table></div>
      <div class="sgrid-leg"><span>↑ Buts ${esc(H.name)}</span><span>→ Buts ${esc(A.name)}</span></div>
    </section>`;

    html += aiCard(m, now) || `<section class="card pad ai"><div class="sim-head"><h3>Analyse IA</h3></div>
      <p class="mute">${st === 'upcoming' ? "L'analyse rédigée par l'IA arrive dans les 36 heures avant le coup d'envoi, dès que les cotes sont connues." : "Pas d'analyse rédigée pour ce match."}</p></section>`;
    html += `<p class="note">À titre d'information : ce n'est pas une certitude, et aucun pari n'est sûr.</p>`;
    return html;
  }

  // Pages web utilisées par l'IA (seulement des liens https).
  function sourcesHtml(list) {
    const ok = (list || []).filter(x => x && /^https:\/\//.test(x.url || '')).slice(0, 8);
    if (!ok.length) return '';
    return `<div class="ai-src"><small>Sources</small>${ok.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || new URL(x.url).hostname)}</a>`).join('')}</div>`;
  }

  function aiCard(m, now) {
    const live = App.aiAnswers && App.aiAnswers.get(m.id);
    const saved = P().ai && P().ai(m.id);
    const can = P().status(m, now).s !== 'ft';
    if (!live && !saved && !(can && App.aiSample !== undefined)) return '';
    const text = live ? live.text : saved ? saved.text : '';
    const when = live ? (live.done ? "Demandée à l'instant" : 'Claude écrit…')
      : saved ? `Écrite ${App.ago(saved.at)}${P().status(m, now).s !== 'upcoming' ? ', avant le match' : ''}` : '';
    const btn = can ? `<button class="btn ghost" type="button" data-ai-ask="${esc(m.id)}"${App.aiSample ? '' : ' hidden'}${live && !live.done ? ' disabled' : ''}>${text ? 'Nouvelle analyse' : "Demander à l'IA"}</button>` : '';
    return `<section class="card pad ai" aria-live="polite">
      <div class="sim-head"><h3>Analyse IA</h3><span class="mute small">${esc(when)}</span></div>
      <div class="ai-text">${text ? aiHtml(text) : `<p class="mute">Claude lit les chiffres du match (classement, forme, simulation, cotes) et donne son avis.</p>`}</div>
      ${sourcesHtml(live ? live.sources : saved && !live ? saved.sources : null)}
      ${live && live.error ? `<p class="note">${esc(live.error)}</p>` : ''}
      <div class="ai-foot">${btn}<span class="mute small">Avis écrit par ${esc(live ? 'Claude' : (saved && saved.by) || 'une IA')} à partir des chiffres du site${(live ? live.web : saved && saved.web) ? ' et de recherches sur le web (absents, compositions probables) : vérifie les infos de dernière minute avant de parier' : '. Il ne connaît ni les blessés ni les compositions'}.</span></div>
    </section>`;
  }

  function analyseTab(m, H, A, now) {
    const an = S().analyse(m), p = an.pred;
    const started = P().status(m, now).s !== 'upcoming';
    let html = simCard(m, H, A, an);
    if (!m.odds) html += `<p class="note">Pas encore de cotes pour ce match : les probabilités viennent du modèle seul.</p>`;
    else if (started) html += `<p class="note">Le match a commencé : les cotes ci-dessous sont celles d'avant-match.</p>`;
    html += `<section class="card"><div class="scroll"><table class="tbl an">
      <thead><tr><th>Pari</th><th class="r">Proba</th><th class="r hm">Cote juste</th><th class="r" title="Meilleure cote disponible">Cote max</th></tr></thead><tbody>
      ${an.rows.map(x => `<tr>
        <td>${esc(x.label)}</td>
        <td class="r">${U.pct(x.p)}</td>
        <td class="r hm">${U.fmt(x.fair)}</td>
        <td class="r">${x.best ? `<b>${U.fmt(x.best.o)}</b><div class="mute small hm">${esc(x.best.book.name)}</div>` : '–'}</td>
</tr>`).join('')}
      </tbody></table></div></section>
      <p class="note">Proba = mélange de notre modèle (forces d'attaque et de défense calculées sur les matchs déjà joués) et de l'avis moyen des bookmakers, marge retirée.
      La cote juste est la cote minimale à partir de laquelle le pari devient rentable selon le modèle.</p>`;
    return html;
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
    return `<section class="card pad"><div class="sim-head"><h3>Dynamique</h3><span class="kicker">${cumL()} · ${n - 1} derniers matchs</span></div>
      ${C.lines([
        { pts: ch, color: '#8b7ff6', label: `${esc(H.name)} · ${per(ch, sh)}` },
        { pts: ca, color: '#5b86ff', label: `${esc(A.name)} · ${per(ca, sa)}` },
      ], { h: 190, xlabels: [[0, 'début'], [n - 1, 'dernier']], label: cumL() + ' des deux équipes' })}
      ${diffBars(sh, H)}${diffBars(sa, A)}
    </section>`;
  }
  // Écart de score de chaque match récent, en petites barres (vert gagné, rouge perdu).
  function diffBars(list, T) {
    const max = Math.max(1, ...list.map(x => Math.abs(x.gf - x.ga)));
    return `<div class="dbars"><span class="dl">${esc(T.short || T.name)}</span><div>${list.map(x => {
      const d = x.gf - x.ga, hgt = Math.max(8, (Math.abs(d) / max) * 100);
      return `<i class="${d > 0 ? 'w' : d < 0 ? 'l' : 'd'}" style="height:${hgt}%" title="${esc(x.opp.name)} ${x.gf}-${x.ga}"></i>`;
    }).join('')}</div></div>`;
  }

  function formTab(m, H, A) {
    const hh = P().h2h(m.home, m.away, m.kickoff);
    return formChart(H, A, m.kickoff) + `<div class="two">
      <section class="card pad"><h3>${badge(H)} ${esc(H.name)}</h3>${formList(H, m.kickoff)}</section>
      <section class="card pad"><h3>${badge(A)} ${esc(A.name)}</h3>${formList(A, m.kickoff)}</section>
    </div>
    <section class="card pad"><h3>Face-à-face</h3>${hh.length ? `<ul class="flist">${hh.map(x =>
      `<li><span class="mute">${U.shortDate(x.kickoff)}</span><span>${esc(P().team(x.home).name)} – ${esc(P().team(x.away).name)}</span><b>${x.fh}-${x.fa}</b></li>`).join('')}</ul>`
      : empty('Pas de confrontation récente.')}</section>
    <p class="note">V = victoire, N = nul, D = défaite. Forme calculée sur les 5 derniers matchs avant la rencontre.</p>`;
  }

  function standingsTable(leagueId, highlight = []) {
    if (S().views && S().views.standingsTable) return S().views.standingsTable(leagueId, highlight);
    const rows = P().standings(leagueId);
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">J</th><th class="r">V</th><th class="r">N</th><th class="r">D</th><th class="r">BP</th><th class="r">BC</th><th class="r">Diff</th><th class="r">Pts</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${badge(x.team)} ${teamLink(x.team)} ${favBtn(x.team)}</span></td>
        <td class="r">${x.p}</td><td class="r">${x.w}</td><td class="r">${x.d}</td><td class="r">${x.l}</td>
        <td class="r">${x.gf}</td><td class="r">${x.ga}</td><td class="r">${x.gf - x.ga > 0 ? '+' : ''}${x.gf - x.ga}</td>
        <td class="r"><b>${x.pts}</b></td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span></td></tr>`).join('')}
      </tbody></table></div></section>`;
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
    const box = (t, x) => `<div class="tile"><small>${t}</small><b>${x.w}V ${(S().id === 'rugby' && !x.d) || S().noDraw ? '' : `${x.d}N `}${x.l}D</b>
      <em>${x.n ? `${U.pct(x.w / x.n, 0)} de victoires · ${U.fmt(x.gf, 1)} ${unit} pour, ${U.fmt(x.ga, 1)} contre` : 'aucun match'}</em></div>`;
    const cum = all.reduce((acc, x) => (acc.push((acc[acc.length - 1] || 0) + matchPts(x.match, id)), acc), [0]);
    const next = P().matches().filter(m => (m.home === id || m.away === id) && P().status(m, now).s !== 'ft' && m.status !== 'off').sort((a, b) => a.kickoff - b.kickoff).slice(0, 4);
    let html = `<div class="team-h">${badge(T, true)}<div><h1>${esc(T.name)} ${favBtn(T)}</h1>
      <p class="sub">${lgIcon(L)} ${esc(L.name)}${rk ? ` · <b>${ord(rk.rank)}</b> avec ${rk.pts} pts` : ''} · ${tot.n} matchs joués cette saison (toutes compétitions suivies)</p></div></div>
      <div class="tiles">${box('Saison', tot)}${box('À domicile', dom)}${box('À l’extérieur', ext)}</div>`;
    if (all.length >= 3) {
      html += `<section class="card pad"><div class="sim-head"><h3>Saison</h3><span class="kicker">${cumL()} · écarts de score</span></div>
        ${App.charts.lines([{ pts: cum, color: '#4ade80', label: `${esc(T.name)} · ${perTxt(cum[cum.length - 1], all.length)}` }],
          { h: 180, area: 1, xlabels: [[0, 'début'], [cum.length - 1, 'dernier']], label: cumL() })}
        ${diffBars(all.slice(-20), T)}</section>`;
    }
    if (next.length) {
      html += `<h2 class="h2">Prochains matchs</h2><section class="lgroup">${next.map(m => matchCard(m, now, rankCtx(m.league))).join('')}</section>`;
    }
    html += `<div class="two"><section class="card pad"><h3>Derniers résultats</h3>${formList(T, now)}</section>
      <section class="card pad"><h3>À domicile / à l’extérieur</h3><ul class="flist">${all.slice(-12).reverse().map(x => `<li><span class="mute">${U.shortDate(x.match.kickoff)}</span>
        <span>${x.home ? 'Domicile' : 'Extérieur'} · ${esc(x.opp.name)}</span><b>${x.gf}-${x.ga}</b><span class="pill ${x.res}">${x.res}</span></li>`).join('')}</ul></section></div>`;
    el.innerHTML = html;
  }
  const teamLink = T => `<a class="tlink" href="${link('/equipe/' + T.id)}">${esc(T.name)}</a>`;

  function classements(el, r) {
    if (S().views && S().views.classements) return S().views.classements(el, r);
    const lg = r.q.l || P().leagues()[0].id;
    const L = P().league(lg);
    el.innerHTML = `<h1>Classements</h1>` +
      chips(P().leagues().map(l => ({ id: l.id, label: `${lgIcon(l)}${esc(l.name)}` })), lg, id => link('/classements', { l: id })) +
      `<h2 class="h2 league-title">${lgIcon(L)} ${esc(L.name)}</h2>` + standingsTable(lg) + raceChart(lg) +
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
    return `<section class="card pad"><div class="sim-head"><h3>Course en tête</h3><span class="kicker">${cumL()} · 6 premiers</span></div>
      ${App.charts.lines(series, { h: 220, xlabels: [[0, '0'], [Math.floor((n - 1) / 2), String(Math.floor((n - 1) / 2))], [n - 1, String(n - 1)]], label: cumL() + ' des six premiers' })}
      <p class="note">En abscisse : nombre de matchs joués. ${S().id === 'rugby' ? 'Bonus compris quand les essais sont connus.' : ''}</p></section>`;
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

    el.querySelector('#addf').addEventListener('submit', e => {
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
        <button class="btn ghost" id="clr" type="button">Effacer tous mes paris</button>
        <p class="mute small"><a class="tlink" href="#/paris">Voir et gérer mes paris suivis →</a></p></section>`;
    renderAccount(el);
    el.querySelector('#setf').addEventListener('submit', e => {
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
    box.querySelector('#authf').addEventListener('submit', async e => {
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
    h: { matchCard, matchPts, teamLink, aiHtml, link, badge, lgIcon, chips, leagueChips, empty, vclass, doubtTag, favBtn, matchRow, profit, avatar, aiCard, addBtn, formList },
  };
})();
