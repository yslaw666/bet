// Page « Bilan » : le site a-t-il vu juste ? On compare chaque pronostic enregistré (scripts/preds.mjs)
// au vrai résultat. Pronostics figés au coup d'envoi ; ceux marqués « recalculés » ont été refaits après coup,
// mais seulement avec les matchs joués avant (aucune triche avec le futur).
(() => {
  const U = App.util, esc = U.esc;
  const S = () => App.sport();
  const P = () => S().provider;
  const h = () => App.views.h;
  const C = () => App.charts;
  const KS = ['1', 'X', '2'];
  const BINS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.01];
  let cache = null;

  const resultOf = m => (m.fh > m.fa ? '1' : m.fh < m.fa ? '2' : 'X');
  const norm = p => {
    const q = { 1: p['1'] || 0, X: p.X || 0, 2: p['2'] || 0 };
    const t = q['1'] + q.X + q['2'] || 1;
    return { 1: q['1'] / t, X: q.X / t, 2: q['2'] / t };
  };
  const brier = (p, res) => KS.reduce((s, k) => s + (p[k] - (k === res ? 1 : 0)) ** 2, 0);
  const favOf = p => KS.reduce((a, k) => (p[k] > p[a] ? k : a), '1');
  const blank = () => ({ n: 0, hit: 0, brier: 0 });

  function compute(onlyLive) {
    const key = `${S().id}|${P().updated}|${onlyLive}`;
    if (cache && cache.key === key) return cache;
    const now = Date.now();
    const list = P().matches()
      .filter(m => m.fh != null && m.fa != null && P().status(m, now).s === 'ft' && P().pred && P().pred(m.id))
      .map(m => ({ m, pr: P().pred(m.id) }))
      .filter(x => x.pr.p && (!onlyLive || !x.pr.bf))
      .sort((a, b) => a.m.kickoff - b.m.kickoff);

    const all = { n: 0, hit: 0, home: 0, brier: 0, live: 0 };
    const freq = { 1: 0, X: 0, 2: 0 };
    const bins = BINS.slice(1).map(() => ({ n: 0, p: 0, y: 0 }));
    const leagues = {};
    const cmp = { n: 0, model: blank(), market: blank(), mix: blank() };
    const tot = { n: 0, hit: 0 };
    const conf = { hi: { n: 0, hit: 0, p: 0 }, mid: { n: 0, hit: 0, p: 0 }, low: { n: 0, hit: 0, p: 0 } };
    const bySide = { 1: { n: 0, hit: 0 }, X: { n: 0, hit: 0 }, 2: { n: 0, hit: 0 } };
    // Par type de pari : prédit oui si proba > 50 %. base = réussite en disant toujours la réponse la plus fréquente.
    const bets = {};
    const bet = (k, prob, yes) => { const x = bets[k] || (bets[k] = { n: 0, hit: 0, yes: 0 }); x.n++; if ((prob > 0.5) === yes) x.hit++; if (yes) x.yes++; };
    const run = [];   // réussite cumulée, match après match
    const res3 = [];

    for (const { m, pr } of list) {
      const p = norm(pr.p), res = resultOf(m);
      res3.push(res);
      freq[res]++; all.n++;
      if (!pr.bf) all.live++;
      const ok = favOf(p) === res;
      if (ok) all.hit++;
      bySide[favOf(p)].n++; if (ok) bySide[favOf(p)].hit++;
      if (res === '1') all.home++;
      all.brier += brier(p, res);
      run.push(all.hit / all.n);
      for (const k of KS) {
        const i = BINS.findIndex((b, j) => p[k] >= b && p[k] < BINS[j + 1]);
        bins[i].n++; bins[i].p += p[k]; bins[i].y += k === res ? 1 : 0;
      }
      const cf = App.confidence && App.confidence(p, S().id);
      if (cf) { const x = conf[cf.k]; x.n++; if (ok) x.hit++; x.p += Math.max(p['1'], p['2']); }
      const L = leagues[m.league] || (leagues[m.league] = { n: 0, hit: 0 });
      L.n++; if (ok) L.hit++;

      // Plus / moins : 2,5 buts au foot, ligne de points des bookmakers au rugby.
      const ov = S().id === 'rugby' ? (pr.lines && pr.lines.t != null && pr.p.TO != null ? [pr.p.TO, m.fh + m.fa > pr.lines.t] : null)
        : (pr.p.O25 != null ? [pr.p.O25, m.fh + m.fa > 2.5] : null);
      if (ov && !(S().id === 'rugby' && m.fh + m.fa === pr.lines.t)) { tot.n++; if ((ov[0] > 0.5) === ov[1]) tot.hit++; }

      bet('win', 1, ok);
      if (S().id === 'football') {
        if (pr.p.O25 != null) bet('o25', pr.p.O25, m.fh + m.fa > 2.5);
        if (pr.p.BTTS_Y != null) bet('btts', pr.p.BTTS_Y, m.fh > 0 && m.fa > 0);
      } else {
        if (pr.lines && pr.lines.t != null && pr.p.TO != null && m.fh + m.fa !== pr.lines.t) bet('tot', pr.p.TO, m.fh + m.fa > pr.lines.t);
        const lgB = (P().league(m.league) || {}).bonus;
        if (pr.bo && lgB) {
          const mg = m.fh - m.fa, t = m.tries;
          if (t && !m.partial) {
            const off = s => (lgB.tryDiff ? (s === 'h' ? mg > 0 && t.h - t.a >= lgB.tryDiff : mg < 0 && t.a - t.h >= lgB.tryDiff) : (s === 'h' ? t.h : t.a) >= lgB.tries);
            bet('bo', pr.bo[0], off('h')); bet('bo', pr.bo[1], off('a'));
          }
          bet('bd', pr.bo[2], mg < 0 && -mg <= lgB.def); bet('bd', pr.bo[3], mg > 0 && mg <= lgB.def);
        }
      }

      if (pr.mod && pr.mkt && pr.mkt['1'] != null && pr.mkt['2'] != null) {
        cmp.n++;
        for (const [name, q] of [['model', norm(pr.mod)], ['market', norm(pr.mkt)], ['mix', p]]) {
          cmp[name].n++; if (favOf(q) === res) cmp[name].hit++; cmp[name].brier += brier(q, res);
        }
      }
    }
    const avg = {};
    for (const k of KS) avg[k] = all.n ? freq[k] / all.n : 1 / 3;
    const base = res3.reduce((s, r) => s + brier(avg, r), 0);
    cache = { key, all, base, avg, bins, leagues, cmp, tot, run, list, conf, bets, bySide };
    return cache;
  }

  const nm = id => esc(P().team(id).name);
  const tile = (label, val, sub = '', v = null) => `<div class="tile"><small>${label}</small><b>${val}</b>${v != null ? C().meter(Math.max(0, Math.min(1, v)), { label: `${label} ${val}` }) : ''}${sub ? `<em>${sub}</em>` : ''}</div>`;
  // Un carré par match : ✓ le favori du site a gagné, ✗ il a perdu (lien vers la fiche, score au survol).
  const hitSq = x => {
    const p = norm(x.pr.p), fav = favOf(p), ok = fav === resultOf(x.m);
    const who = fav === 'X' ? 'le nul' : P().team(fav === '1' ? x.m.home : x.m.away).name;
    return `<a class="${ok ? 'y' : 'n'}" href="${h().link('/match/' + x.m.id)}" data-tip="${esc(`${P().team(x.m.home).name} ${x.m.fh}-${x.m.fa} ${P().team(x.m.away).name}`)}|${esc(`${who} à ${U.pct(p[fav], 0)}`)}" aria-label="${ok ? 'juste' : 'raté'}">${ok ? '✓' : '✗'}</a>`;
  };

  // Dernière journée jouée : réussite en gros, plus grosses surprises.
  function lastDay(c) {
    if (!c.list.length) return '';
    const day = U.dayKey(c.list[c.list.length - 1].m.kickoff);
    const xs = c.list.filter(x => U.dayKey(x.m.kickoff) === day).map(x => {
      const p = norm(x.pr.p), res = resultOf(x.m), fav = favOf(p);
      return { ...x, p, res, fav, ok: fav === res, pf: p[fav] };
    });
    const hit = xs.filter(x => x.ok).length;
    const miss = xs.filter(x => !x.ok).sort((a, b) => b.pf - a.pf).slice(0, 3);
    const d = new Date(c.list[c.list.length - 1].m.kickoff).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const line = x => `<li><a href="${h().link('/match/' + x.m.id)}"><b>${nm(x.m.home)} ${x.m.fh}-${x.m.fa} ${nm(x.m.away)}</b></a>
      <span class="mute small">${x.fav === 'X' ? 'nul' : esc(P().team(x.fav === '1' ? x.m.home : x.m.away).short || '')} à ${U.pct(x.pf, 0)}</span></li>`;
    return `<section class="card pad c5 last"><div class="sim-head"><h3>Dernière journée</h3><span class="tag">${esc(d)}</span></div>
      <div class="big-hit"><b>${hit}/${xs.length}</b><span>favoris gagnants</span></div>
      ${C().split([{ v: hit, cls: 's-g', label: 'Favori gagnant', txt: `${hit} ✓` }, { v: xs.length - hit, cls: 's-b', label: 'Favori battu', txt: `${xs.length - hit} ✗` }], { min: 0.12 })}
      ${miss.length ? `<p class="lbl mt-s">Plus grosses surprises</p><ul class="abs">${miss.map(line).join('')}</ul>` : '<p class="mute mt-s">Aucun favori battu : sans faute.</p>'}
    </section>`;
  }

  // Réussite par type de pari, comparée à « répondre toujours pareil » (ou « toujours domicile » pour le vainqueur).
  function betsCard(c, home) {
    const names = S().id === 'football'
      ? [['win', 'Vainqueur'], ['o25', '+/− 2,5 buts'], ['btts', 'Les deux marquent']]
      : [['win', 'Vainqueur'], ['tot', '+/− points'], ['bo', 'Bonus offensif'], ['bd', 'Bonus défensif']];
    const rows = names.filter(([k]) => c.bets[k] && c.bets[k].n >= 5);
    if (!rows.length) return '';
    const data = rows.map(([k, t]) => {
      const x = c.bets[k], base = k === 'win' ? home : Math.max(x.yes, x.n - x.yes) / x.n;
      const same = k === 'win' ? `toujours ${S().side1 || 'domicile'}` : x.yes * 2 >= x.n ? 'toujours oui' : 'toujours non';
      return { label: t, sub: `${x.n} paris · ${same}`, a: base, b: x.hit / x.n, atxt: U.pct(base, 0), btxt: U.pct(x.hit / x.n, 0) };
    });
    const lo = Math.max(0, Math.floor(Math.min(...data.map(d => Math.min(d.a, d.b))) * 10) / 10 - 0.1);
    return `<section class="card pad"><div class="sim-head"><h3>Par type de pari</h3><span class="tag">réussite</span></div>
      ${C().dumbbell(data, { lo, hi: 1, an: 'toujours pareil', re: 'site', vs: 1 })}
      ${S().id === 'rugby' ? '<p class="note">Bonus offensif jugé quand le détail des essais est connu.</p>' : ''}</section>`;
  }

  // Annoncé contre réel selon le badge de confiance des matchs.
  function confCard(c) {
    const rows = [['hi', 'Confiance forte', 'cf-hi'], ['mid', 'Confiance moyenne', 'cf-mid'], ['low', 'Match serré', 'cf-low']].filter(([k]) => c.conf[k].n);
    if (!rows.length) return '';
    const data = rows.map(([k, t, cl]) => { const x = c.conf[k]; return { label: `<span class="cf ${cl}">${t}</span>`, sub: `${x.n} matchs`, a: x.p / x.n, b: x.hit / x.n, atxt: U.pct(x.p / x.n, 0), btxt: U.pct(x.hit / x.n, 0) }; });
    const lo = Math.max(0, Math.floor(Math.min(...data.map(d => Math.min(d.a, d.b))) * 10) / 10 - 0.1);
    return `<section class="card pad"><div class="sim-head"><h3>Selon le badge de confiance</h3><span class="tag">favori gagnant</span></div>
      ${C().dumbbell(data, { lo, hi: 1, an: 'annoncé', re: 'réel' })}</section>`;
  }

  // Notre modèle, les bookmakers et le mélange affiché : réussite et erreur (score de Brier, plus court = mieux).
  function cmpCard(c) {
    if (S().noOdds) return '';
    const w = c.cmp;
    if (!w.n) return '';
    const names = [['model', 'Modèle seul'], ['market', 'Bookmakers'], ['mix', 'Site (mélange)']];
    const best = names.reduce((b, [k]) => (w[k].brier < w[b].brier ? k : b), 'mix');
    const bestHit = names.reduce((b, [k]) => (w[k].hit > w[b].hit ? k : b), 'mix');
    return `<section class="card pad c6"><div class="sim-head"><h3>Modèle ou bookmakers ?</h3><span class="tag">${w.n} matchs avec cotes</span></div>
      <p class="lbl">Favori gagnant</p>
      ${C().hbars(names.map(([k, t]) => ({ label: t, v: w[k].hit / w.n, txt: U.pct(w[k].hit / w.n, 0), cls: k === bestHit ? '' : 'dim' })), { wide: 1, max: 1 })}
      <p class="lbl mt-s">Erreur · plus court = mieux</p>
      ${C().hbars(names.map(([k, t]) => ({ label: t, v: w[k].brier / w.n, txt: U.fmt(w[k].brier / w.n, 3), cls: k === best ? '' : 'dim' })), { wide: 1 })}
      <p class="note">Le site mélange 25 % modèle et 75 % bookmakers. En plein : le meilleur de chaque liste.</p></section>`;
  }

  // Football : les « paris à repérer » enregistrés avant chaque match (buts, buteurs…) sont-ils passés ?
  // « Rapport » : ce qu'aurait donné 1 € sur chaque pari, à la cote du bookmaker quand on l'a, sinon à la cote à viser.
  function spotsBilan(onlyLive) {
    if (!App.spots) return '';
    const all = App.spots.results(onlyLive);
    if (!all.length) return '';
    const sum = list => {
      const n = list.length, k = list.filter(x => x.ok).length;
      const p = list.filter(x => x.s.p != null);
      return { n, k, p: p.length ? p.reduce((t, x) => t + x.s.p, 0) / p.length : null, pl: list.reduce((t, x) => t + (x.ok ? x.price - 1 : -1), 0) };
    };
    const T = sum(all);
    const roi = x => (x.n ? x.pl / x.n : 0);
    const cn = {};
    for (const x of all) cn[x.s.c] = (cn[x.s.c] || 0) + 1;
    const cats = Object.keys(cn).sort((a, b) => cn[b] - cn[a]).map(c => [c, sum(all.filter(x => x.s.c === c))]);
    const hot = sum(all.filter(x => x.s.hot));
    const value = sum(all.filter(x => x.s.o));
    const tops = sum(all.filter(x => x.s.top));
    const live = all.filter(x => x.live).length;
    const row = (label, x) => `<tr><th scope="row">${label}</th><td>${x.n}</td><td><b>${U.pct(x.k / x.n, 0)}</b></td><td>${x.p != null ? U.pct(x.p, 0) : '–'}</td>
      <td class="${x.pl >= 0 ? 'pos' : 'neg'}">${U.signedPct(roi(x), 0)}</td></tr>`;
    const sc = all.filter(x => /^(sc|tr|pp):/.test(x.s.id)).slice(-14).reverse();
    const sid = S().id;
    const who = { football: ['Derniers buteurs conseillés', 'ont marqué'], rugby: ['Derniers marqueurs d’essais conseillés', 'ont marqué un essai'], basket: ['Derniers joueurs conseillés', 'ont passé leur ligne de points'] }[sid] || ['Derniers joueurs conseillés', 'passés'];
    const sub = { football: 'buts, buteurs…', rugby: 'points, essais, bonus, marqueurs…', basket: 'total, handicaps, points des joueurs…', tennis: 'sets…' }[sid] || '';
    const P_ = P();
    return `<div class="sec-h"><h2>Nos paris à repérer</h2><span>${sub} enregistrés avant le match, vérifiés après</span></div>
    <div class="bento">
      <section class="card pad c5 b-sp">
        <span class="kicker">Paris passés</span>
        <div class="hero-n">${U.pct(T.k / T.n, 0)}</div>
        <span>${T.k.toLocaleString('fr-FR')} sur ${T.n.toLocaleString('fr-FR')} paris · chance annoncée en moyenne ${T.p != null ? U.pct(T.p, 0) : '–'}</span>
        <em>${live ? `dont ${live.toLocaleString('fr-FR')} enregistrés avant le match` : 'recalculés après coup pour l’instant : les vrais enregistrements commencent maintenant'}</em>
        <div class="kt sm mt-s">
          <div><span class="lbl">1 € sur chaque pari</span><b class="${T.pl >= 0 ? 'pos' : 'neg'}">${T.pl >= 0 ? '+' : '−'}${U.fmt(Math.abs(T.pl), 1)} €</b><small>${U.signedPct(roi(T), 0)} par pari</small></div>
          ${tops.n ? `<div><span class="lbl">Pari du match</span><b>${U.pct(tops.k / tops.n, 0)}</b><small>${tops.k} sur ${tops.n} · <span class="${tops.pl >= 0 ? 'pos' : 'neg'}">${U.signedPct(roi(tops), 0)}</span></small></div>` : ''}
          ${hot.n ? `<div><span class="lbl">Joueurs « aime ce match »</span><b>${U.pct(hot.k / hot.n, 0)}</b><small>${hot.k} sur ${hot.n}</small></div>` : ''}
          ${value.n ? `<div><span class="lbl">Avec cote bookmaker</span><b class="${value.pl >= 0 ? 'pos' : 'neg'}">${U.signedPct(roi(value), 0)}</b><small>${value.n} paris</small></div>` : ''}
        </div>
      </section>
      <section class="card pad c7">
        <div class="sim-head"><h3>Par type de pari</h3><span class="tag">annoncé contre réel</span></div>
        <div class="scroll"><table class="tbl sp-tbl"><thead><tr><th></th><th>Paris</th><th>Passés</th><th>Annoncé</th><th>Rapport</th></tr></thead>
          <tbody>${cats.map(([c, x]) => row(esc(c), x)).join('')}</tbody></table></div>
        <p class="note">« Annoncé » : la chance moyenne donnée par le site. Si « Passés » est plus bas, le site est trop optimiste sur ce type de pari. « Rapport » : gain ou perte moyenne pour 1 € joué à la cote du bookmaker, ou à la cote à viser quand on n’a pas celle du bookmaker.</p>
      </section>
    </div>
    ${sc.length ? `<section class="card pad"><div class="sim-head"><h3>${who[0]}</h3><span class="tag">${sc.filter(x => x.ok).length} sur ${sc.length} ${who[1]}</span></div>
      <div class="sp-hist">${sc.map(x => {
        const H = P_.team(x.m.home), A = P_.team(x.m.away), T_ = x.s.s === 'a' ? A : H;
        return `<a class="sp-h ${x.ok ? 'y' : 'n'}" href="${h().link('/match/' + x.m.id, { t: 'ia' })}"><i class="mc-ok ${x.ok ? 'y' : 'n'}">${x.ok ? '✓' : '✗'}</i>
          <span><b>${esc(x.s.id.startsWith('pp:') ? x.s.l : x.s.id.slice(3))}</b><small>${esc(T_.short)} · ${esc(H.short)} ${x.m.fh}–${x.m.fa} ${esc(A.short)} · ${esc(U.shortDate(x.m.kickoff))}</small></span>
          <span class="sp-hp">${x.s.p != null ? U.pct(x.s.p, 0) : ''}<small>cote ${U.fmt(x.price)}</small></span></a>`;
      }).join('')}</div></section>` : ''}`;
  }

  App.views.bilan = (el, r = { q: {} }) => {
    const onlyLive = r.q.v === 'live';
    const unit = S().unitOne || (S().id === 'rugby' ? 'match de rugby' : 'match de foot');
    const head = `<h1>Bilan</h1>
      <p class="sub">Le site a-t-il raison ? Ici, on vérifie ses pronostics une fois les matchs joués, pour savoir si tu peux t'y fier.</p>
      <ol class="how">
        <li><i>1</i><b>Avant le match</b><span>le site donne un favori et des %</span></li>
        <li><i>2</i><b>Après le match</b><span>on regarde qui a vraiment gagné</span></li>
        <li><i>3</i><b>On fait le compte</b><span>plus le % est haut, plus le site est fiable</span></li>
      </ol>
      ${h().chips([{ id: '', label: 'Tous les pronostics' }, { id: 'live', label: 'Enregistrés avant le match' }], onlyLive ? 'live' : '', id => h().link('/bilan', id ? { v: id } : {}))}`;
    if (!P().pred || !P().hasPreds || !P().hasPreds()) {
      el.innerHTML = head + h().empty('Aucun pronostic enregistré pour l’instant. Ils arrivent à la prochaine mise à jour des données.');
      return;
    }
    const c = compute(onlyLive), a = c.all;
    const spotsH = spotsBilan(onlyLive);
    if (!a.n) {
      el.innerHTML = head + h().empty(onlyLive
        ? 'Aucun match terminé depuis le début de l’enregistrement. Reviens après la prochaine journée.'
        : 'Pas encore assez de matchs joués pour juger les pronostics.');
      return;
    }
    const acc = a.hit / a.n, home = a.home / a.n;
    const gain = 1 - a.brier / c.base;
    const side = S().side1 || 'domicile';
    const last = c.list.slice(-60);
    const s0 = c.run.length > 80 ? 20 : 0;
    const okOf = x => favOf(norm(x.pr.p)) === resultOf(x.m);
    const oks = c.list.map(okOf);
    let cur = 0;
    for (let i = oks.length - 1; i >= 0 && oks[i] === oks[oks.length - 1]; i--) cur++;
    let best = 0, run = 0;
    for (const v of oks) { run = v ? run + 1 : 0; best = Math.max(best, run); }
    const lastHit = last.filter(okOf).length;

    // En gros : la réussite du site, face à « toujours le même côté ».
    let html = head + spotsH + (spotsH ? '<div class="sec-h"><h2>Le favori</h2><span>pour info : le vainqueur annoncé par le site</span></div>' : '') + `<section class="card pad b-hero">
      <div class="bh-l">
        <span class="kicker">Le favori du site a gagné</span>
        <div class="hero-n">${U.pct(acc, 0)}</div>
        <span>${a.hit.toLocaleString('fr-FR')} matchs sur ${a.n.toLocaleString('fr-FR')}</span>
        <em>${a.live ? `dont ${a.live.toLocaleString('fr-FR')} enregistrés avant le match` : 'tous recalculés après coup pour l’instant'}</em>
        <p class="lbl mt-s">Mieux que de miser toujours ${esc(side === 'domicile' ? 'à domicile' : `sur ${side}`)} ?</p>
        <div class="bh-cmp">
          <div><span>Le site</span>${C().meter(acc, { big: true, label: `yslaw Bet ${U.pct(acc, 0)}` })}<b>${U.pct(acc, 0)}</b></div>
          <div><span>Toujours ${esc(side === 'domicile' ? 'domicile' : side.replace(/^le /, ''))}</span>${C().meter(home, { big: true, cls: 'x', label: `Toujours ${side} ${U.pct(home, 0)}` })}<b>${U.pct(home, 0)}</b></div>
        </div>
      </div>
      <div class="tiles">
        ${tile('Précision', gain > 0 ? `+${U.pct(gain, 0)}` : '0 %', 'mieux que des % au hasard', Math.max(0, gain))}
        ${c.tot.n ? tile(S().id === 'rugby' ? '+/− points' : '+/− 2,5 buts', U.pct(c.tot.hit / c.tot.n, 0), `${c.tot.n} matchs`, c.tot.hit / c.tot.n) : ''}
        ${tile('Matchs jugés', a.n.toLocaleString('fr-FR'), `${c.list.length ? `depuis le ${new Date(c.list[0].m.kickoff).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`)}
      </div>
    </section>`;

    // Les derniers pronostics, un carré chacun, et la dernière journée.
    html += `<div class="bento">
      <section class="card pad c7"><div class="sim-head"><h3>Les ${last.length} derniers pronostics</h3><span class="tag">${lastHit} justes</span></div>
        <div class="hits">${last.map(hitSq).join('')}</div>
        <div class="split-k"><span><i class="s-g"></i>favori gagnant</span><span>favori battu<i class="s-b"></i></span></div>
        <div class="kt sm mt-s">
          <div><span class="lbl">Sur ces ${last.length}</span><b>${U.pct(lastHit / last.length, 0)}</b>${C().meter(lastHit / last.length)}</div>
          <div><span class="lbl">Série en cours</span><b>${cur} ${oks[oks.length - 1] ? '✓' : '✗'}</b><small>${oks[oks.length - 1] ? 'justes d’affilée' : 'ratés d’affilée'}</small></div>
          <div><span class="lbl">Plus longue série</span><b>${best} ✓</b><small>depuis le début</small></div>
        </div>
      </section>
      ${lastDay(c)}
    </div>`;

    // Courbe de réussite et répartition des résultats.
    html += `<div class="bento">
      <section class="card pad c7"><div class="sim-head"><h3>Réussite au fil des matchs</h3><span class="tag">cumulée</span></div>
        ${C().lines([{ pts: c.run.slice(s0).map(v => v * 100), color: App.charts.COL.volt, label: 'yslaw Bet', tipLabel: 'Réussite' }],
          { h: 220, half: 1, area: 1, legend: 1, fmt: 'pct', xname: 'Match', x0: s0 + 1, ref: { v: home * 100, label: `Toujours ${side} : ${U.pct(home, 0)}` }, yfmt: v => `${Math.round(v)} %`, xlabels: [[0, String(s0 + 1)], [c.run.length - s0 - 1, `${c.run.length} matchs`]], label: 'Taux de réussite cumulé' })}
      </section>
      <section class="card pad c5"><div class="sim-head"><h3>Résultats</h3><span class="tag">${a.n} matchs</span></div>
        <div class="mh-pn"><b class="h">${U.pcts([c.avg['1'], S().noDraw ? 0 : c.avg.X, c.avg['2']])[0]}</b>${S().noDraw ? '<span></span>' : `<span><b>${U.pcts([c.avg['1'], c.avg.X, c.avg['2']])[1]}</b>nul</span>`}<b class="a">${U.pcts([c.avg['1'], S().noDraw ? 0 : c.avg.X, c.avg['2']])[2]}</b></div>
        ${C().split([
          { v: c.avg['1'], cls: 's-h', label: S().win1 || 'Victoire à domicile', txt: U.pct(c.avg['1'], 0) },
          ...(S().noDraw ? [] : [{ v: c.avg.X, cls: 's-x', label: 'Match nul', txt: U.pct(c.avg.X, 0) }]),
          { v: c.avg['2'], cls: 's-a', label: S().win2 || 'Victoire à l’extérieur', txt: U.pct(c.avg['2'], 0) },
        ], { thin: true, focus: true })}
        <div class="split-k"><span><i class="s-h"></i>${esc(S().noDraw ? (S().id === 'tennis' ? 'Joueur 1' : 'Domicile') : 'Domicile')}</span>${S().noDraw ? '' : '<span><i class="s-x"></i>Nul</span>'}<span>${esc(S().id === 'tennis' ? 'Joueur 2' : 'Extérieur')}<i class="s-a"></i></span></div>
        <p class="note">La référence à battre : deviner avec ces moyennes.</p>
        ${S().id === 'tennis' ? '' : `<p class="lbl mt-s">Le favori du site gagne…</p>${C().meters([
          ['1', 'à domicile', 'h'], ['X', 'nul annoncé', 'x'], ['2', 'à l’extérieur', 'a']].filter(([k]) => c.bySide[k].n >= 5)
          .map(([k, t, cl]) => ({ label: t, sub: `${c.bySide[k].n} matchs`, v: c.bySide[k].hit / c.bySide[k].n, txt: U.pct(c.bySide[k].hit / c.bySide[k].n, 0), cls: cl })))}`}
      </section>
    </div>`;

    // Confiance, calibration.
    const pts = c.bins.filter(b => b.n >= 8).map(b => ({ p: b.p / b.n, y: b.y / b.n, n: b.n }));
    html += `<div class="bento"><div class="c6 stack">${confCard(c)}${betsCard(c, home)}</div>
      <section class="card pad c6"><div class="sim-head"><h3>Les % sont-ils justes ?</h3><span class="tag">calibration</span></div>
        ${pts.length >= 2 ? C().calib(pts, { max: 340, label: 'Probabilité annoncée contre fréquence réelle' }) : '<p class="mute">Pas encore assez de matchs.</p>'}
        <p class="note">Quand le site annonce 70 %, ça arrive-t-il 7 fois sur 10 ? Point sur la diagonale = oui. Point plus gros = plus de matchs.</p>
      </section>
    </div>`;
    const cmpH = cmpCard(c);

    // Par championnat, du plus réussi au moins réussi.
    const lg = (P().allLeagues ? P().allLeagues() : P().leagues()).filter(L => c.leagues[L.id] && c.leagues[L.id].n >= 3)
      .sort((x, y) => c.leagues[y.id].hit / c.leagues[y.id].n - c.leagues[x.id].hit / c.leagues[x.id].n);
    const lgH = lg.length ? `<section class="card pad${cmpH ? ' c6' : ''}"><div class="sim-head"><h3>Par championnat</h3><span class="tag">favori gagnant</span></div>
        ${C().hbars(lg.map(L => { const x = c.leagues[L.id]; return { label: `${h().lgIcon(L)}${esc(L.name)}`, v: x.hit / x.n, txt: U.pct(x.hit / x.n, 0), tip: `${U.pct(x.hit / x.n, 0)}|${L.name} · ${x.n} matchs` }; }), { wide: 1, xl: !cmpH, max: 1 })}
      </section>` : '';
    if (cmpH || lgH) html += `<div class="bento">${cmpH}${lgH}</div>`;
    const tips = [
      ['🎯', 'Favori ≠ pari sûr', 'À 80 %, il perd une fois sur cinq.'],
      ['⚖️', 'Évite les matchs serrés', 'Badge orange : presque pile ou face.'],
      ['🩹', 'Ajoute ce que le site ne voit pas', S().id === 'rugby' ? 'Compositions, enjeu, météo.' : 'Absences, rotation, enjeu, météo.'],
      ['💶', 'Une cote faible rapporte peu', 'Gagner, c’est trouver une cote au-dessus de la vraie probabilité.'],
      ['🧊', 'Mise petite et fixe', 'Jamais pour se refaire après une perte.'],
      ['📈', 'Juge sur 100 matchs', 'Un week-end ne prouve rien.'],
    ];
    html += `<div class="sec-h"><h2>Bien utiliser les pronostics</h2></div>
      <section class="tips"><ul>${tips.map(t => `<li><i aria-hidden="true">${t[0]}</i><div><b>${t[1]}</b>${t[2]}</div></li>`).join('')}</ul></section>
      <p class="note">Sur un ${unit}, même un très bon modèle se trompe souvent : ce qui compte, ce sont des probabilités justes.</p>`;
    el.innerHTML = html;
  };
})();
