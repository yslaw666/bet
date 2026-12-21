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
    cache = { key, all, base, avg, bins, leagues, cmp, tot, run, list, conf, bets };
    return cache;
  }

  const cls = v => (v > 0 ? 'good' : v < 0 ? 'bad' : '');
  const tile = (label, val, c = '', sub = '') => `<div class="tile"><small>${label}</small><b class="${c}">${val}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;

  // Dernière journée jouée : réussite et plus grosses surprises.
  function lastDay(c) {
    if (!c.list.length) return '';
    const day = U.dayKey(c.list[c.list.length - 1].m.kickoff);
    const xs = c.list.filter(x => U.dayKey(x.m.kickoff) === day).map(x => {
      const p = norm(x.pr.p), res = resultOf(x.m), fav = favOf(p);
      return { ...x, p, res, fav, ok: fav === res, pf: p[fav] };
    });
    const hit = xs.filter(x => x.ok).length;
    const miss = xs.filter(x => !x.ok).sort((a, b) => b.pf - a.pf).slice(0, 3);
    const name = id => esc(P().team(id).name);
    const line = x => `<li><a href="${h().link('/match/' + x.m.id)}"><b>${name(x.m.home)} ${x.m.fh}-${x.m.fa} ${name(x.m.away)}</b></a>
      <span class="mute small">le site donnait ${x.fav === 'X' ? 'le nul' : name(x.fav === '1' ? x.m.home : x.m.away)} à ${U.pct(x.pf, 0)}</span></li>`;
    const d = new Date(c.list[c.list.length - 1].m.kickoff).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const ou = S().id === 'football' ? xs.filter(x => x.pr.p.O25 != null) : [];
    const ouHit = ou.filter(x => (x.pr.p.O25 > 0.5) === (x.m.fh + x.m.fa > 2.5)).length;
    return `<section class="card pad last"><div class="sim-head"><h3>Dernière journée : ${esc(d)}</h3><span class="kicker">${xs.length} matchs</span></div>
      <div class="tiles in">
        ${tile('Favori gagnant', `${hit}/${xs.length}`, hit / xs.length >= 0.5 ? 'good' : 'bad')}
        ${ou.length ? tile('Plus / moins de 2,5 buts', `${ouHit}/${ou.length}`, ouHit / ou.length >= 0.5 ? 'good' : 'bad') : ''}
      </div>
      ${miss.length ? `<p class="lbl" style="margin:14px 0 6px">Plus grosses surprises</p><ul class="abs">${miss.map(line).join('')}</ul>` : '<p class="mute">Aucun favori battu : sans faute.</p>'}
    </section>`;
  }

  // Réussite par type de pari.
  function betsCard(c) {
    const names = S().id === 'football'
      ? [['win', 'Vainqueur (favori du site)'], ['o25', 'Plus / moins de 2,5 buts'], ['btts', 'Les deux équipes marquent']]
      : [['win', 'Vainqueur (favori du site)'], ['tot', 'Plus / moins de points (ligne des bookmakers)'], ['bo', 'Bonus offensif (par équipe)'], ['bd', 'Bonus défensif (par équipe)']];
    const rows = names.filter(([k]) => c.bets[k] && c.bets[k].n >= 5);
    if (!rows.length) return '';
    return `<section class="card pad"><div class="sim-head"><h3>Par type de pari</h3><span class="kicker">Réussite</span></div>
      <div class="scroll"><table class="tbl small"><thead><tr><th>Pari</th><th class="r">Jugés</th><th class="r">Site</th><th class="r">Réponse la plus fréquente</th></tr></thead><tbody>
      ${rows.map(([k, t]) => { const x = c.bets[k]; const base = k === 'win' ? null : Math.max(x.yes, x.n - x.yes) / x.n;
        return `<tr><td>${t}</td><td class="r">${x.n}</td><td class="r"><b class="${base != null && x.hit / x.n > base ? 'good' : ''}">${U.pct(x.hit / x.n, 0)}</b></td>
          <td class="r mute">${base == null ? '–' : `${U.pct(base, 0)} <span class="small">(${x.yes * 2 >= x.n ? 'toujours oui' : 'toujours non'})</span>`}</td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="note">Le site parie « oui » quand il donne plus de 50 %. La dernière colonne montre ce qu'on aurait en répondant toujours pareil :
      ${S().id === 'rugby' ? 'les bonus étant rares, dire toujours « non » marche souvent, le site doit faire mieux pour être utile.' : 'le site doit faire mieux pour être utile.'}
      ${S().id === 'rugby' ? ' Bonus offensif jugé seulement quand le détail des essais est connu.' : ''}</p></section>`;
  }

  // Réussite selon le niveau de confiance affiché sur les matchs.
  function confCard(c) {
    const rows = [['hi', 'Confiance forte', 'cf-hi'], ['mid', 'Confiance moyenne', 'cf-mid'], ['low', 'Match serré', 'cf-low']].filter(([k]) => c.conf[k].n);
    if (!rows.length) return '';
    const cf = S().conf || (S().id === 'rugby' ? [0.75, 0.6] : [0.6, 0.45]);
    const pc = x => Math.round(x * 100);
    const th = [`${pc(cf[0])} % ou plus`, `${pc(cf[1])} à ${pc(cf[0])} %`, `moins de ${pc(cf[1])} %`];
    const ix = { hi: 0, mid: 1, low: 2 };
    return `<section class="card pad"><div class="sim-head"><h3>Selon le niveau de confiance</h3><span class="kicker">Favori gagnant</span></div>
      <div class="scroll"><table class="tbl small"><thead><tr><th>Badge</th><th>Favori donné à</th><th class="r">Matchs</th><th class="r">Annoncé</th><th class="r">Réel</th></tr></thead><tbody>
      ${rows.map(([k, t, cl]) => { const x = c.conf[k]; return `<tr><td><span class="cf ${cl}">${t}</span></td><td class="mute">${th[ix[k]]}</td><td class="r">${x.n}</td>
        <td class="r">${U.pct(x.p / x.n, 0)}</td><td class="r"><b>${U.pct(x.hit / x.n, 0)}</b></td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="note">« Annoncé » : probabilité moyenne donnée au favori. « Réel » : part des matchs qu'il a vraiment gagnés. Si les deux sont proches, tu peux te fier au badge.</p></section>`;
  }

  App.views.bilan = (el, r = { q: {} }) => {
    const onlyLive = r.q.v === 'live';
    const unit = S().unitOne || (S().id === 'rugby' ? 'match de rugby' : 'match de foot');
    const head = `<h1>Bilan</h1>
      <p class="sub">Chaque pronostic du site est comparé au vrai résultat. Ceux enregistrés avant le coup d'envoi sont figés ;
        les plus anciens ont été recalculés après coup avec les seuls matchs joués avant eux.</p>
      ${h().chips([{ id: '', label: 'Tous les pronostics' }, { id: 'live', label: 'Enregistrés avant le match' }], onlyLive ? 'live' : '', id => h().link('/bilan', id ? { v: id } : {}))}`;
    if (!P().pred || !P().hasPreds || !P().hasPreds()) {
      el.innerHTML = head + h().empty('Aucun pronostic enregistré pour l’instant. Ils seront ajoutés à la prochaine mise à jour des données (toutes les 5 minutes).');
      return;
    }
    const c = compute(onlyLive), a = c.all;
    if (!a.n) {
      el.innerHTML = head + h().empty(onlyLive
        ? 'Aucun match terminé depuis le début de l’enregistrement. Reviens après la prochaine journée.'
        : 'Pas encore assez de matchs joués pour juger les pronostics.');
      return;
    }
    const acc = a.hit / a.n, home = a.home / a.n;
    const gain = 1 - a.brier / c.base;
    let html = head + `<div class="tiles">
      ${tile('Matchs jugés', a.n.toLocaleString('fr-FR'), '', `${a.live} enregistrés avant le match`)}
      ${tile('Favori du site gagnant', U.pct(acc, 0), acc > home ? 'good' : '', `toujours ${S().side1 || 'le club à domicile'} : ${U.pct(home, 0)}`)}
      ${tile('Erreur en moins', gain > 0 ? U.pct(gain, 0) : '0 %', gain > 0 ? 'good' : 'bad', 'contre deviner avec les moyennes')}
      ${c.tot.n ? tile(S().id === 'rugby' ? 'Plus / moins de points' : 'Plus / moins de 2,5 buts', U.pct(c.tot.hit / c.tot.n, 0), c.tot.hit / c.tot.n > 0.5 ? 'good' : '', `${c.tot.n} matchs`) : ''}
    </div>`;

    html += lastDay(c) + confCard(c) + betsCard(c);

    // Réussite au fil des matchs + répartition des résultats.
    html += `<div class="bgrid">
      <section class="card pad"><div class="sim-head"><h3>Réussite au fil des matchs</h3><span class="kicker">Favori gagnant, cumulé</span></div>
        ${C().lines([{ pts: c.run.map(v => v * 100), color: '#4ade80', label: 'yslaw Bet' }, { pts: c.run.map(() => home * 100), color: '#6b6b75', label: `toujours ${S().side1 || 'domicile'}`, dash: 1, width: 1.5 }],
          { h: 200, half: 1, area: 1, yfmt: v => `${Math.round(v)} %`, xlabels: [[0, '1'], [c.run.length - 1, String(c.run.length)]], label: 'Taux de réussite cumulé' })}
      </section>
      <section class="card pad"><div class="sim-head"><h3>Résultats des matchs jugés</h3><span class="kicker">${a.n} matchs</span></div>
        ${C().donut([
          { v: c.avg['1'], color: '#8b7ff6', label: S().win1 || 'Victoire à domicile', txt: U.pct(c.avg['1'], 0) },
          ...(S().noDraw ? [] : [{ v: c.avg.X, color: '#6b6b75', label: 'Match nul', txt: U.pct(c.avg.X, 0) }]),
          { v: c.avg['2'], color: '#5b86ff', label: S().win2 || 'Victoire à l’extérieur', txt: U.pct(c.avg['2'], 0) },
        ])}
        <p class="note">Ce sont ces moyennes qui servent de référence : un pronostic utile doit faire mieux que les deviner.</p>
      </section></div>`;

    // Calibration.
    const pts = c.bins.filter(b => b.n >= 8).map(b => ({ p: b.p / b.n, y: b.y / b.n, n: b.n }));
    html += `<div class="bgrid"><section class="card pad"><div class="sim-head"><h3>Quand le site annonce X %, ça arrive ?</h3><span class="kicker">Calibration</span></div>
      ${pts.length >= 2 ? C().calib(pts, { max: 300, label: 'Probabilité annoncée contre fréquence réelle' }) : '<p class="mute">Pas encore assez de matchs.</p>'}
      <p class="note">Abscisse : probabilité annoncée (%). Ordonnée : fréquence réelle (%). Plus les points collent à la diagonale, plus les probabilités sont justes.
      Taille d'un point : nombre d'issues.</p></section>`;

    // Modèle, bookmakers, mélange.
    const w = c.cmp;
    if (S().noOdds) html += '<span></span>';
    else html += `<section class="card pad"><div class="sim-head"><h3>Modèle, bookmakers ou mélange ?</h3><span class="kicker">${w.n} matchs avec cotes</span></div>`;
    if (S().noOdds) { /* pas de cotes pour ce sport */ } else if (w.n) {
      const names = [['model', 'Notre modèle seul'], ['market', 'Bookmakers'], ['mix', 'Mélange du site']];
      const bestB = names.reduce((b, [k]) => (w[k].brier < w[b].brier ? k : b), 'mix');
      const errs = names.map(([k]) => w[k].brier / w.n), lo = Math.min(...errs), hi = Math.max(...errs);
      html += `<p class="lbl" style="margin:4px 0 10px">Favori gagnant</p><div class="cmp">${names.map(([k, t]) =>
        `<div class="${k === bestB ? 'best' : ''}"><span>${t}</span><i><u style="width:${(w[k].hit / w.n) * 100}%"></u></i><b>${U.pct(w[k].hit / w.n, 0)}</b></div>`).join('')}</div>
        <p class="lbl" style="margin:18px 0 10px">Erreur (plus court = mieux)</p><div class="cmp">${names.map(([k, t]) => {
          const e = w[k].brier / w.n, wd = hi > lo ? 35 + 65 * (e - lo) / (hi - lo) : 60;
          return `<div class="${k === bestB ? 'best' : ''}"><span>${t}</span><i><u style="width:${wd}%"></u></i><b>${U.fmt(e, 3)}</b></div>`;
        }).join('')}</div>
        <p class="note">Erreur = score de Brier sur 1 / N / 2. En vert : le plus précis. Le mélange affiché sur le site pèse 25 % modèle, 75 % bookmakers.</p>`;
    } else {
      html += `<p class="mute">Les cotes ne sont relevées que depuis peu : aucun match terminé n'en a encore. Ce tableau se remplira tout seul.</p>`;
    }
    html += `${S().noOdds ? '' : '</section>'}</div>`;

    // Par championnat.
    const lg = (P().allLeagues ? P().allLeagues() : P().leagues()).filter(L => c.leagues[L.id] && c.leagues[L.id].n >= 3);
    if (lg.length) {
      html += `<section class="card pad"><div class="sim-head"><h3>Par championnat</h3><span class="kicker">Favori gagnant</span></div>
        ${C().bars(lg.map(L => ({ label: L.name, v: c.leagues[L.id].hit / c.leagues[L.id].n, txt: U.pct(c.leagues[L.id].hit / c.leagues[L.id].n, 0), on: 1 })), { h: 170, label: 'Réussite par championnat' })}
        <div class="scroll"><table class="tbl small"><thead><tr><th>Championnat</th><th class="r">Matchs</th><th class="r">Favori gagnant</th></tr></thead><tbody>
        ${lg.map(L => { const x = c.leagues[L.id]; return `<tr><td><span class="tcell">${h().lgIcon(L)} ${esc(L.name)}</span></td><td class="r">${x.n}</td><td class="r">${U.pct(x.hit / x.n, 0)}</td></tr>`; }).join('')}
        </tbody></table></div></section>`;
    }
    html += `<section class="card pad tips"><div class="sim-head"><h3>Bien utiliser les pronostics</h3><span class="kicker">Conseils</span></div>
      <ul>
        <li><b>Un favori n'est pas un pari sûr.</b> À 80 %, il perd une fois sur cinq : c'est normal, pas une erreur.</li>
        <li><b>Évite les matchs serrés</b> (badge orange) : parier sur le vainqueur y revient presque à pile ou face.</li>
        <li><b>Ajoute ce que le site ne voit pas</b> : absences, rotation avant une coupe d'Europe, enjeu du match, météo.
          ${S().id === 'rugby' ? 'La carte « Compositions : qui manque ? » sur chaque match t’aide pour les absences.' : ''}</li>
        <li><b>Une cote faible ne rapporte presque rien</b> : gagner sur la durée, c'est trouver une cote meilleure que la vraie probabilité, pas trouver le favori.</li>
        <li><b>Mise toujours le même petit montant</b>, fixé à l'avance, et ne cherche jamais à te refaire après une perte.</li>
        <li><b>Juge sur la durée</b> : un week-end ne prouve rien, regarde ce bilan sur plus de 100 matchs.</li>
      </ul></section>
      <p class="note">Sur un ${unit}, même un très bon modèle se trompe souvent : ce qui compte pour gagner de l'argent,
      c'est que les probabilités soient justes.</p>`;
    el.innerHTML = html;
  };
})();
