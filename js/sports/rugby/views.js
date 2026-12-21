// Pages propres au rugby : analyse (simulation 100 000 fois), onglet IA, classement avec bonus, actions du match.
(() => {
  const U = App.util, esc = U.esc;
  const R = App.sports.rugby;
  const P = () => R.provider;
  const RM = App.rugbyModel;
  const h = () => App.views.h;
  const settings = () => App.store.settings();
  const th = () => settings().threshold / 100;
  const nw = t => `<span class="nw">${t}</span>`;

  const KIND = { try: ['🏉', 'Essai'], ptry: ['🏉', 'Essai de pénalité'], pen: ['🎯', 'Pénalité'], drop: ['🎯', 'Drop'], yc: ['🟨', 'Carton jaune'], rc: ['🟥', 'Carton rouge'] };
  function headEvents(m, H, A, now) {
    const ev = P().events(m, now).filter(e => KIND[e.k]);
    if (!ev.length) return '';
    const tries = m.tries ? `<p class="tries">Essais : <b>${m.tries.h}</b> – <b>${m.tries.a}</b></p>` : '';
    return `${tries}<ul class="goals rugby">${ev.map(e => `<li class="${e.side}"><b>${e.min}'</b> ${KIND[e.k][0]} ${KIND[e.k][1]}${e.p ? ` · ${esc(e.p)}` : ''} <span class="mute">(${esc((e.side === 'home' ? H : A).short)})</span></li>`).join('')}</ul>`;
  }

  // Tranches d'écart, comme chez les bookmakers français (« victoire de 1 à 12 points », « 13 points ou plus »).
  function buckets(r, H, A) {
    const b = (lo, hi) => RM.marginBetween(r, lo, hi);
    return [
      [`${H.name} de 13 pts ou plus`, b(13, 999)], [`${H.name} de 1 à 12 pts`, b(1, 12)], ['Match nul', b(0, 0)],
      [`${A.name} de 1 à 12 pts`, b(-12, -1)], [`${A.name} de 13 pts ou plus`, b(-999, -13)],
    ];
  }
  function marginBars(r, H, A) {
    const bins = [[-999, -21], [-20, -14], [-13, -8], [-7, -1], [0, 0], [1, 7], [8, 13], [14, 20], [21, 999]];
    const lab = ([lo, hi]) => (lo === 0 ? 'Nul' : lo > 0 ? `${esc(H.short)} ${hi > 900 ? lo + '+' : lo + '-' + hi}` : `${esc(A.short)} ${lo < -900 ? -hi + '+' : -hi + '-' + -lo}`);
    const ps = bins.map(([lo, hi]) => RM.marginBetween(r, lo, hi));
    const max = Math.max(...ps);
    return bins.map((bn, i) => `<div class="hrow w${ps[i] === max ? ' best' : ''}"><span>${lab(bn)}</span><i style="width:${(ps[i] / max) * 100}%"></i><b>${U.pct(ps[i], 0)}</b></div>`).join('');
  }
  function totalBars(r) {
    const bins = [[0, 29], [30, 39], [40, 49], [50, 59], [60, 69], [70, 160]];
    const ps = bins.map(([lo, hi]) => r.total.slice(lo, hi + 1).reduce((s, x) => s + x, 0));
    const max = Math.max(...ps);
    return bins.map(([lo, hi], i) => `<div class="hrow w${ps[i] === max ? ' best' : ''}"><span>${hi > 150 ? lo + '+' : lo + '-' + hi} pts</span><i style="width:${(ps[i] / max) * 100}%"></i><b>${U.pct(ps[i], 0)}</b></div>`).join('');
  }
  // Écart le plus probable, par tranche de 7 points.
  function likelyMargin(r, H, A) {
    let best = null;
    for (const [lo, hi, t] of [[1, 7, `${H.name} de 1 à 7 pts`], [8, 14, `${H.name} de 8 à 14 pts`], [15, 999, `${H.name} de 15 pts ou plus`],
      [-7, -1, `${A.name} de 1 à 7 pts`], [-14, -8, `${A.name} de 8 à 14 pts`], [-999, -15, `${A.name} de 15 pts ou plus`]]) {
      const p = RM.marginBetween(r, lo, hi);
      if (!best || p > best.p) best = { lo, hi, t, p };
    }
    return best;
  }

  function lineupNote(m) {
    return m.lineup ? `<p class="note">Compositions officielles prises en compte : les joueurs non retenus sont exclus, les remplaçants comptent pour moitié.</p>`
      : `<p class="note">Compositions pas encore annoncées (elles sortent en général 2 jours avant le match) : vérifie que le joueur joue avant de parier.</p>`;
  }

  // Titulaires habituels qui ne commencent pas le match : à regarder avant de parier (non compté dans les probabilités).
  function regularsCard(m, H, A) {
    if (!m.lineup || !P().regulars) return '';
    const col = T => {
      const x = P().regulars(m, T.id);
      if (!x) return `<div><h4 class="sim-h4">${h().badge(T)} ${esc(T.name)}</h4><p class="mute small">Pas assez de compositions connues pour ce club.</p></div>`;
      const n = x.out.length;
      return `<div><h4 class="sim-h4">${h().badge(T)} ${esc(T.name)} <span class="tag${n >= 6 ? ' bad' : ''}">${15 - n}/15 titulaires habituels</span></h4>
        ${n ? `<ul class="abs">${x.out.map(p => `<li><b>${esc(p.n)}</b> <span class="mute small">${p.bench ? 'sur le banc' : 'absent'} · ${p.starts} titularisation${p.starts > 1 ? 's' : ''} sur ${x.games}</span></li>`).join('')}</ul>`
          : '<p class="mute small">XV habituel au complet.</p>'}</div>`;
    };
    return `<section class="card regs"><h4 class="sim-h4 big">Compositions : qui manque ?</h4>
      <div class="sim-grid">${col(H)}${col(A)}</div>
      <p class="note">Les 15 joueurs les plus souvent titulaires de chaque club, absents de ce XV de départ. Vérifié sur les matchs de la saison :
      une équipe très remaniée fait en moyenne un peu moins bien que prévu, mais l'effet est trop irrégulier pour l'ajouter aux probabilités. À toi d'en juger.</p></section>`;
  }

  function scorersBlock(r, H, A, m) {
    if (!r.scorers) return `<p class="note">Pas de données de marqueurs d'essais pour ce match (le détail des essais n'est pas disponible pour cette compétition).</p>`;
    const tag = p => (p.sel === 'tit' ? `<span class="tag">n°${p.j}</span>` : p.sel === 'remp' ? `<span class="tag">remp. n°${p.j}</span>` : p.sel === 'abs' ? `<span class="tag bad">non retenu</span>` : '');
    const table = (T, list) => {
      const top = list.filter(p => p.sel !== 'abs').sort((a, b) => b.any - a.any).slice(0, 7);
      if (!top.length) return `<div><h4 class="sim-h4">${h().badge(T)} ${esc(T.name)}</h4><p class="mute small">Pas de données.</p></div>`;
      return `<div><h4 class="sim-h4">${h().badge(T)} ${esc(T.name)}</h4>
        <table class="tbl small scorers"><thead><tr><th>Joueur</th><th class="r">Marque</th><th class="r">Cote juste</th><th class="r">Doublé</th></tr></thead>
        <tbody>${top.map(p => `<tr><td><div class="pl">${h().avatar(p, T)}<div><b>${esc(p.name)}</b> ${tag(p)}<div class="mute small">${p.t} essai${p.t > 1 ? 's' : ''} cette saison</div></div></div></td>
          <td class="r"><b>${U.pct(p.any, 0)}</b></td><td class="r">${p.any > 0.005 ? U.fmt(1 / p.any) : '–'}</td><td class="r">${U.pct(p.two, 0)}</td></tr>`).join('')}</tbody></table></div>`;
    };
    return `<h4 class="sim-h4 big">Marqueurs d'essai potentiels</h4>
      <div class="sim-grid">${table(H, r.scorers.home)}${table(A, r.scorers.away)}</div>
      ${lineupNote(m)}`;
  }

  function extraBets(r, H, A, lg) {
    const b = (lg && lg.bonus) || { tries: 4, def: 7 };
    return [
      ...buckets(r, H, A).map(([t, p]) => [`Écart : ${t}`, p]),
      [`${H.name} gagne de plus de 7,5 pts`, RM.marginOver(r, 7.5)],
      [`${A.name} gagne de plus de 7,5 pts`, 1 - RM.marginOver(r, -8.5)],
      [`${H.name} gagne de plus de 14,5 pts`, RM.marginOver(r, 14.5)],
      [`${A.name} gagne de plus de 14,5 pts`, 1 - RM.marginOver(r, -15.5)],
      ['Plus de 40,5 points dans le match', RM.totalOver(r, 40.5)],
      ['Plus de 50,5 points dans le match', RM.totalOver(r, 50.5)],
      [`Bonus offensif ${H.name}`, r.boH], [`Bonus offensif ${A.name}`, r.boA],
      [`Bonus défensif ${H.name} (perd de ${b.def} pts ou moins)`, r.bdH], [`Bonus défensif ${A.name} (perd de ${b.def} pts ou moins)`, r.bdA],
      ['Les deux équipes marquent 3 essais ou plus', r.both3],
      [`${H.name} marque le 1er essai`, r.firstH], [`${A.name} marque le 1er essai`, r.firstA],
    ];
  }

  function simCard(m, H, A, an) {
    const r = an.sim;
    const lg = P().league(m.league);
    const out = [[r.p1, `Victoire ${H.name}`], [r.pX, 'Match nul'], [r.p2, `Victoire ${A.name}`]].sort((a, b) => b[0] - a[0]);
    const fav = out[0];
    const conf = fav[0] >= 0.75 ? 'forte' : fav[0] >= 0.58 ? 'moyenne' : 'faible';
    const lm = likelyMargin(r, H, A);
    const bon = (lg && lg.bonus) || { tries: 4, def: 7 };
    return `<section class="card pad sim">
      <div class="sim-head"><h3>Prédiction</h3><span class="mute small">${r.n.toLocaleString('fr-FR')} matchs simulés en ${r.ms} ms</span></div>
      <div class="verdict">
        <div><small>Issue la plus probable</small><b>${esc(fav[1])}</b><span>${U.pct(fav[0], 0)} des simulations · confiance ${conf}</span></div>
        <div><small>Écart le plus probable</small><b>${esc(lm.t)}</b><span>${U.pct(lm.p, 0)} des simulations</span></div>
      </div>
      <div class="sim-grid">
        <div><h4>Écart final</h4>${marginBars(r, H, A)}</div>
        <div><h4>Points dans le match</h4>${totalBars(r)}</div>
      </div>
      <div class="facts">
        <div><small>Points attendus</small><b>${U.fmt(r.lh, 1)} – ${U.fmt(r.la, 1)}</b></div>
        <div><small>Essais attendus</small><b>${U.fmt(r.triesH, 1)} – ${U.fmt(r.triesA, 1)}</b></div>
        <div><small>Bonus offensif ${bon.tryDiff ? `(${bon.tryDiff} essais de plus et victoire)` : `(${bon.tries} essais)`}</small><b>${nw(esc(H.short) + ' ' + U.pct(r.boH, 0))} · ${nw(esc(A.short) + ' ' + U.pct(r.boA, 0))}</b></div>
        <div><small>Bonus défensif (défaite de ${bon.def} pts ou moins)</small><b>${nw(esc(H.short) + ' ' + U.pct(r.bdH, 0))} · ${nw(esc(A.short) + ' ' + U.pct(r.bdA, 0))}</b></div>
        <div><small>Marque le 1er essai</small><b>${nw(esc(H.short) + ' ' + U.pct(r.firstH, 0))} · ${nw(esc(A.short) + ' ' + U.pct(r.firstA, 0))}</b></div>
        <div><small>Plus de 40,5 / 50,5 points</small><b>${nw(U.pct(RM.totalOver(r, 40.5), 0))} · ${nw(U.pct(RM.totalOver(r, 50.5), 0))}</b></div>
      </div>
      ${scorersBlock(r, H, A, m)}
      <h4 class="sim-h4">Autres paris (calculés par la simulation)</h4>
      <div class="scroll"><table class="tbl extra">
        <thead><tr><th>Pari</th><th class="r">Proba</th><th class="r">Cote juste</th></tr></thead>
        <tbody>${extraBets(r, H, A, lg).map(([t, p]) => `<tr><td>${esc(t)}</td><td class="r">${U.pct(p, 0)}</td><td class="r"><b>${p > 0.005 ? U.fmt(1 / p) : '–'}</b></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="note">Cote juste = cote à partir de laquelle le pari devient rentable. Ces paris n'ont pas de cotes dans nos données : compare toi-même.</p>
      <p class="note">Chaque simulation tire la forme du jour des deux équipes, puis le nombre d'essais, de transformations réussies et de pénalités de chacune,
      selon son style de jeu cette saison (part des points marqués sur essais, réussite au pied). Même l'issue la plus probable ne se produit que dans ${U.pct(fav[0], 0)} des cas.</p>
    </section>`;
  }

  function analyseTab(m, H, A, now) {
    const an = R.analyse(m);
    const started = P().status(m, now).s !== 'upcoming';
    let html = regularsCard(m, H, A) + simCard(m, H, A, an);
    if (!m.odds) html += `<p class="note">Pas encore de cotes pour ce match : les probabilités viennent du modèle seul.</p>`;
    else if (started) html += `<p class="note">Le match a commencé : les cotes ci-dessous sont celles d'avant-match.</p>`;
    html += `<section class="card"><div class="scroll"><table class="tbl an">
      <thead><tr><th>Pari</th><th class="r">Proba</th><th class="r hm">Cote juste</th><th class="r" title="Meilleure cote disponible">Cote max</th></tr></thead><tbody>
      ${an.rows.map(x => `<tr>
        <td>${esc(x.label)}</td>
        <td class="r">${U.pct(x.p)}</td>
        <td class="r hm">${U.fmt(x.fair)}</td>
        <td class="r">${x.best ? `<b>${U.fmt(x.best.o)}</b><div class="mute small hm">${esc(x.best.book.name)}</div>` : '–'}</td></tr>`).join('')}
      </tbody></table></div></section>
      <p class="note">Proba = simulation à partir des points attendus : un quart vient de notre modèle (attaque et défense de chaque équipe sur les matchs joués,
      avantage du terrain), trois quarts de l'avis des bookmakers (handicap et total de points).</p>`;
    return html;
  }

  function iaTab(m, H, A, now) {
    const an = R.analyse(m);
    const r = an.sim;
    const lg = P().league(m.league);
    const st = P().status(m, now).s;
    const sc = st === 'ft' ? P().score(m, now) : null;
    const res = sc ? (sc.h > sc.a ? '1' : sc.h < sc.a ? '2' : 'X') : null;
    const fav = [['1', r.p1, H.name], ['X', r.pX, 'Match nul'], ['2', r.p2, A.name]].sort((a, b) => b[1] - a[1])[0];
    const lm = likelyMargin(r, H, A);
    const all = r.scorers ? [...r.scorers.home.map(p => ({ ...p, T: H })), ...r.scorers.away.map(p => ({ ...p, T: A }))].sort((a, b) => b.any - a.any) : [];
    const mark = ok => (sc ? `<i class="ok ${ok ? 'y' : 'n'}" aria-label="${ok ? 'juste' : 'raté'}">${ok ? '✓' : '✗'}</i>` : '');
    const mg = sc ? sc.h - sc.a : null;
    const tot = r.lh + r.la;
    const bonusFav = r.boH >= r.boA ? [H, r.boH] : [A, r.boA];
    const rows = [
      ['Vainqueur', fav[0] === 'X' ? 'Match nul' : fav[2], U.pct(fav[1], 0), res && res === fav[0]],
      ['Écart le plus probable', lm.t, U.pct(lm.p, 0), sc && mg >= lm.lo && mg <= lm.hi],
      ['Points attendus', `${Math.round(r.lh)} – ${Math.round(r.la)}`, `total ${U.fmt(tot, 0)}`, null],
      ['Essais attendus', `${U.fmt(r.triesH, 1)} – ${U.fmt(r.triesA, 1)}`, '', null],
      ['Plus de 45,5 points', RM.totalOver(r, 45.5) >= 0.5 ? 'Oui' : 'Non', U.pct(RM.totalOver(r, 45.5), 0), sc && (sc.h + sc.a > 45.5) === (RM.totalOver(r, 45.5) >= 0.5)],
      ['Bonus offensif le plus probable', bonusFav[0].name, U.pct(bonusFav[1], 0), null],
    ];
    if (all.length) rows.push(["Marqueur d'essai le plus probable", all[0].name, U.pct(all[0].any, 0), null]);
    const verdict = sc ? (res === fav[0]
      ? `<p class="aicheck y">✓ Pronostic juste ! ${res === 'X' ? 'Match nul' : `Vainqueur : ${esc(res === '1' ? H.name : A.name)}`} (${sc.h}-${sc.a})</p>`
      : `<p class="aicheck n">✗ Pronostic raté : ${res === 'X' ? 'match nul' : `victoire de ${esc(res === '1' ? H.name : A.name)}`} ${sc.h}-${sc.a}</p>`) : '';
    const badge = h().badge;
    let html = `<section class="card pad aipro">
      <div class="sim-head"><h3>Pronostic de l'IA</h3><span class="mute small">${st === 'upcoming' ? 'Calculé avec les dernières cotes' : 'Calculé avant le match'}</span></div>
      <table class="aipro-t"><tbody>${rows.map(([k, v, p, ok]) => `<tr><td>${esc(k)}</td><td class="r"><b>${esc(v)}</b> <span class="mute small nw">${esc(p)}</span>${ok == null ? '' : mark(ok)}</td></tr>`).join('')}</tbody></table>
      <div class="ai1x2">
        <small>Probabilité de victoire</small>
        <div class="row">${badge(H)}<b class="${fav[0] === '1' ? 'top' : ''}">${U.pct(r.p1, 0)}</b><i></i><b class="${fav[0] === 'X' ? 'top' : ''}">${U.pct(r.pX, 0)}</b><i></i><b class="${fav[0] === '2' ? 'top' : ''}">${U.pct(r.p2, 0)}</b>${badge(A)}</div>
        ${verdict}
      </div>
    </section>`;
    // Tableau des écarts : tranches par équipe, avec l'écart réel encadré après le match.
    const bk = buckets(r, H, A);
    const real = sc ? (mg >= 13 ? 0 : mg >= 1 ? 1 : mg === 0 ? 2 : mg >= -12 ? 3 : 4) : -1;
    const max = Math.max(...bk.map(x => x[1]));
    html += `<section class="card pad aigrid">
      <h3>Probabilité de chaque écart</h3>
      <p class="mute small">En % des 100 000 matchs simulés${sc ? ' · encadré : le résultat final' : ''}.</p>
      <div class="mgrid">${bk.map(([t, p], i) => `<div class="${i === real ? 'real ' : ''}${Math.sqrt(p / max) > 0.6 ? 'hi' : ''}" style="--a:${Math.round((0.12 + 0.88 * Math.sqrt(p / max)) * 100)}%"><b>${U.fmt(p * 100, 0)} %</b><small>${esc(t)}</small></div>`).join('')}</div>
      <div class="sim-grid"><div><h4>Écart final (détail)</h4>${marginBars(r, H, A)}</div><div><h4>Points dans le match</h4>${totalBars(r)}</div></div>
    </section>`;
    html += h().aiCard(m, now) || `<section class="card pad ai"><div class="sim-head"><h3>Analyse IA</h3></div>
      <p class="mute">${st === 'upcoming' ? "L'analyse rédigée par l'IA arrive dans les 36 heures avant le coup d'envoi." : "Pas d'analyse rédigée pour ce match."}</p></section>`;
    html += `<p class="note">À titre d'information : ce n'est pas une certitude, et aucun pari n'est sûr.</p>`;
    return html;
  }

  function standingsTable(leagueId, highlight = []) {
    const rows = P().standings(leagueId);
    const { badge, favBtn } = h();
    const lg = P().league(leagueId);
    const noTries = rows.some(x => x.noTries);
    return `<section class="card"><div class="scroll"><table class="tbl stand">
      <thead><tr><th class="r">#</th><th>Équipe</th><th class="r">J</th><th class="r">V</th><th class="r">N</th><th class="r">D</th><th class="r hm">PP</th><th class="r hm">PC</th><th class="r">Diff</th><th class="r" title="Essais marqués">Ess.</th><th class="r" title="Bonus offensif">BO</th><th class="r" title="Bonus défensif">BD</th><th class="r">Pts</th><th>Forme</th></tr></thead>
      <tbody>${rows.map((x, i) => `<tr class="${highlight.includes(x.team.id) ? 'hl' : ''}">
        <td class="r mute">${i + 1}</td><td><span class="tcell">${badge(x.team)} ${h().teamLink(x.team)} ${favBtn(x.team)}</span></td>
        <td class="r">${x.p}</td><td class="r">${x.w}</td><td class="r">${x.d}</td><td class="r">${x.l}</td>
        <td class="r hm">${x.gf}</td><td class="r hm">${x.ga}</td><td class="r">${x.gf - x.ga > 0 ? '+' : ''}${x.gf - x.ga}</td>
        <td class="r">${x.noTries === x.p ? '–' : x.tf}</td><td class="r">${x.noTries === x.p ? '–' : x.bo}</td><td class="r">${x.bd}</td>
        <td class="r"><b>${x.pts}</b></td>
        <td><span class="pills sm">${P().form(x.team.id, 5).reverse().map(f => `<span class="pill ${f.res}">${f.res}</span>`).join('')}</span></td></tr>`).join('')}
      </tbody></table></div></section>
      ${noTries ? `<p class="note">${lg && lg.id === 'prod2' ? 'Pro D2 : le nombre d\'essais de chaque match n\'est pas dans nos données, donc les bonus offensifs ne sont pas comptés : le classement officiel peut avoir quelques points de plus.' : 'Pour quelques matchs, le détail des essais manque : leur bonus offensif n\'est pas compté.'}</p>` : ''}`;
  }

  R.views = { headEvents, analyseTab, iaTab, standingsTable };
  R.unit = 'points';
  R.standingsNote = L => `J = joués, V/N/D = victoires, nuls, défaites, PP/PC = points pour et contre, Ess. = essais marqués, BO/BD = bonus offensif et défensif. Victoire 4 pts, nul 2 pts, bonus 1 pt${L && L.bonus ? ` (offensif : ${L.bonus.tryDiff ? `victoire avec ${L.bonus.tryDiff} essais de plus que l'adversaire` : `${L.bonus.tries} essais marqués`} ; défensif : défaite de ${L.bonus.def} points ou moins)` : ''}.`;
})();
