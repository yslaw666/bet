// Page « Bilan » : le modèle a-t-il vu juste sur les matchs déjà joués ?
// Chaque match est prédit avec les seuls matchs terminés avant lui (aucune triche avec le futur).
(() => {
  const U = App.util, esc = U.esc;
  const S = () => App.sport();
  const P = () => S().provider;
  const h = () => App.views.h;
  const KS = ['1', 'X', '2'];
  const MIN_GAMES = 3;   // matchs joués par chaque équipe avant de juger le modèle
  const BINS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1.01];
  let cache = null;

  const resultOf = m => (m.fh > m.fa ? '1' : m.fh < m.fa ? '2' : 'X');
  const brier = (p, res) => KS.reduce((s, k) => s + (p[k] - (k === res ? 1 : 0)) ** 2, 0);
  const favOf = p => KS.reduce((a, k) => (p[k] > p[a] ? k : a), '1');

  function compute() {
    const set = App.store.settings();
    const key = `${P().updated}|${P().demo}|${set.threshold}|${(set.books || []).join(',')}`;
    if (cache && cache.key === key) return cache;
    const now = Date.now(), th = set.threshold / 100;
    const t0 = performance.now();
    const fin = P().matches().filter(m => P().status(m, now).s === 'ft' && m.fh != null && m.fa != null && m.kickoff < now);

    const all = { n: 0, hit: 0, home: 0, brier: 0, o25n: 0, o25hit: 0 };
    const freq = { 1: 0, X: 0, 2: 0 };
    const bins = BINS.slice(1).map(() => ({ n: 0, p: 0, y: 0 }));
    const leagues = {};
    const withOdds = { n: 0, model: { hit: 0, brier: 0 }, market: { hit: 0, brier: 0 }, mix: { hit: 0, brier: 0 } };
    const vb = [];
    const preds = [];

    for (const m of fin) {
      const fit = P().fitFor(m);
      const th1 = fit.teams[m.home], ta = fit.teams[m.away];
      if (!th1 || !ta || th1.gp < MIN_GAMES || ta.gp < MIN_GAMES) continue;
      const p = App.model.predict(fit, m.home, m.away);
      const res = resultOf(m);
      preds.push({ p, res });
      freq[res]++;
      all.n++;
      if (favOf(p) === res) all.hit++;
      if (res === '1') all.home++;
      all.brier += brier(p, res);
      all.o25n++;
      if ((p.O25 > 0.5) === (m.fh + m.fa > 2)) all.o25hit++;
      for (const k of KS) {
        const i = BINS.findIndex((b, j) => p[k] >= b && p[k] < BINS[j + 1]);
        bins[i].n++; bins[i].p += p[k]; bins[i].y += k === res ? 1 : 0;
      }
      const L = leagues[m.league] || (leagues[m.league] = { n: 0, hit: 0 });
      L.n++; if (favOf(p) === res) L.hit++;

      if (!m.odds) continue;
      const an = S().analyse(m);
      if (an.market && KS.every(k => an.market[k] != null)) {
        withOdds.n++;
        for (const [name, q] of [['model', an.model], ['market', an.market], ['mix', an.pred]]) {
          if (favOf(q) === res) withOdds[name].hit++;
          withOdds[name].brier += brier(q, res);
        }
      }
      for (const x of an.rows) {
        if (x.value == null || x.value < th) continue;
        vb.push({ m, x, won: S().outcome(x.mk.k, m.fh, m.fa) });
      }
    }
    // Référence : deviner avec les fréquences moyennes (domicile, nul, extérieur) de ces mêmes matchs.
    const avg = {};
    for (const k of KS) avg[k] = all.n ? freq[k] / all.n : 1 / 3;
    let base = 0;
    for (const x of preds) base += brier(avg, x.res);
    vb.sort((a, b) => b.m.kickoff - a.m.kickoff);
    cache = { key, all, base, avg, bins, leagues, withOdds, vb, ms: Math.round(performance.now() - t0) };
    return cache;
  }

  function vbStats(list) {
    const won = list.filter(x => x.won).length;
    const pnl = list.reduce((s, x) => s + (x.won ? x.x.best.o - 1 : -1), 0);
    return { n: list.length, won, pnl, roi: list.length ? pnl / list.length : 0 };
  }

  App.views.bilan = el => {
    const c = compute(), a = c.all;
    if (!a.n) {
      el.innerHTML = `<h1>Bilan du modèle</h1>` + h().empty('Pas encore assez de matchs joués pour juger le modèle.');
      return;
    }
    const acc = a.hit / a.n, home = a.home / a.n;
    const gain = 1 - (a.brier / a.n) / (c.base / a.n);
    const tiles = [
      ['Matchs analysés', a.n.toLocaleString('fr-FR'), ''],
      ['Le favori du modèle gagne', U.pct(acc, 0), acc > home ? 'good' : ''],
      ['Si on prend toujours le club à domicile', U.pct(home, 0), ''],
      ['Plus / moins de 2,5 buts devinés', U.pct(a.o25hit / a.o25n, 0), ''],
    ];
    let html = `<h1>Bilan du modèle</h1>
      <p class="sub">Chaque match déjà joué cette saison est prédit à nouveau, uniquement avec les matchs terminés <em>avant</em> lui,
        puis comparé au vrai résultat. C'est le meilleur moyen de savoir quelle confiance accorder au site.</p>
      <div class="tiles">${tiles.map(t => `<div class="tile"><small>${t[0]}</small><b class="${t[2]}">${t[1]}</b></div>`).join('')}</div>
      <p class="note">Précision des probabilités : ${gain > 0
        ? `<b>${U.pct(gain, 0)} d'erreur en moins</b> que si on devinait avec les moyennes (${U.pct(c.avg['1'], 0)} domicile, ${U.pct(c.avg.X, 0)} nul, ${U.pct(c.avg['2'], 0)} extérieur).`
        : `pas mieux que de deviner avec les moyennes (${U.pct(c.avg['1'], 0)} domicile, ${U.pct(c.avg.X, 0)} nul, ${U.pct(c.avg['2'], 0)} extérieur).`}
        Mesure : score de Brier sur 1 / N / 2.</p>`;

    // Calibration : quand le modèle annonce X %, est-ce arrivé X % du temps ?
    html += `<section class="card pad calib"><h3>Quand le modèle annonce… est-ce que ça arrive ?</h3>
      <p class="mute small">Toutes les issues 1, N et 2 sont rangées selon la probabilité annoncée. Les deux barres doivent être proches.</p>
      ${c.bins.filter(b => b.n >= 10).map(b => {
        const pa = b.p / b.n, ya = b.y / b.n;
        return `<div class="crow"><span class="cl">Annoncé<b>${U.pct(pa, 0)}</b></span>
          <span class="cb"><i class="pred" style="width:${pa * 100}%"></i><i class="real" style="width:${ya * 100}%"></i></span>
          <span class="cl r">Arrivé<b class="${Math.abs(ya - pa) <= 0.05 ? 'good' : ''}">${U.pct(ya, 0)}</b></span>
          <span class="mute small cn">${b.n}</span></div>`;
      }).join('')}
      <div class="clegend"><span><i class="pred"></i>annoncé par le modèle</span><span><i class="real"></i>arrivé en vrai</span><span class="mute">nombre d'issues à droite</span></div>
    </section>`;

    // Modèle, bookmakers et mélange sur les matchs dont on a gardé les cotes.
    const w = c.withOdds;
    html += `<section class="card pad"><h3>Modèle contre bookmakers</h3>`;
    if (w.n) {
      const row = (t, q) => `<tr><td>${t}</td><td class="r">${U.pct(q.hit / w.n, 0)}</td><td class="r">${U.fmt(q.brier / w.n, 3)}</td></tr>`;
      html += `<div class="scroll"><table class="tbl small"><thead><tr><th>Sur ${w.n} matchs avec cotes</th><th class="r">Favori gagnant</th><th class="r">Erreur (plus bas = mieux)</th></tr></thead><tbody>
        ${row('Notre modèle seul', w.model)}${row('Bookmakers (marge retirée)', w.market)}${row('Mélange affiché sur le site', w.mix)}
        </tbody></table></div>`;
    } else {
      html += `<p class="mute">Les cotes ne sont relevées que depuis peu : aucun match terminé n'en a encore. Ce tableau se remplira tout seul au fil des journées.</p>`;
    }
    html += `</section>`;

    // Historique des value bets signalés avant le coup d'envoi.
    const allVb = vbStats(c.vb), sure = vbStats(c.vb.filter(x => !x.x.doubt));
    const line = (t, s) => `<tr><td>${t}</td><td class="r">${s.n}</td><td class="r">${s.n ? U.pct(s.won / s.n, 0) : '–'}</td>
      <td class="r v ${s.pnl > 0 ? 'good' : s.pnl < 0 ? 'bad' : ''}">${s.n ? U.signedMoney(s.pnl) : '–'}</td>
      <td class="r v ${s.roi > 0 ? 'good' : s.roi < 0 ? 'bad' : ''}">${s.n ? U.signedPct(s.roi) : '–'}</td></tr>`;
    html += `<section class="card pad"><h3>Les value bets signalés : gagnants ou pas ?</h3>`;
    if (allVb.n) {
      html += `<div class="scroll"><table class="tbl small"><thead><tr><th>Mise de 1 € sur chaque value bet</th><th class="r">Paris</th><th class="r">Gagnés</th><th class="r">Bénéfice</th><th class="r">Rendement</th></tr></thead><tbody>
        ${line('Tous', allVb)}${line('Sans les « à vérifier »', sure)}</tbody></table></div>
        ${allVb.n < 100 ? `<p class="note">Moins de 100 paris : à ce stade, le hasard pèse plus que le modèle. Attends plusieurs centaines de paris avant de conclure.</p>` : ''}
        <ul class="flist vbh">${c.vb.slice(0, 25).map(({ m, x, won }) =>
          `<li><span class="mute">${U.shortDate(m.kickoff)}</span><a href="${h().link('/match/' + m.id)}">${esc(P().team(m.home).name)} – ${esc(P().team(m.away).name)} : ${esc(x.label)} à ${U.fmt(x.best.o)}</a>
          <b>${m.fh}-${m.fa}</b><span class="pill ${won ? 'V' : 'D'}">${won ? '✓' : '✗'}</span></li>`).join('')}</ul>`;
    } else {
      html += `<p class="mute">Aucun value bet sur un match terminé pour l'instant (les cotes sont relevées depuis peu). Reviens après la prochaine journée.</p>`;
    }
    html += `</section>`;

    // Par championnat.
    html += `<section class="card"><div class="scroll"><table class="tbl small"><thead><tr><th>Championnat</th><th class="r">Matchs</th><th class="r">Favori gagnant</th></tr></thead><tbody>
      ${P().leagues().filter(L => c.leagues[L.id]).map(L => {
        const x = c.leagues[L.id];
        return `<tr><td><span class="tcell">${h().lgIcon(L)} ${esc(L.name)}</span></td><td class="r">${x.n}</td><td class="r">${U.pct(x.hit / x.n, 0)}</td></tr>`;
      }).join('')}</tbody></table></div></section>
      <p class="note">Sur un match de foot, même un très bon modèle ne trouve le vainqueur qu'environ une fois sur deux : le nul et les surprises sont fréquents.
      Ce qui compte pour gagner de l'argent, c'est que les probabilités soient justes et que la cote soit au-dessus. Calculé en ${c.ms} ms.</p>`;
    el.innerHTML = html;
  };
})();
