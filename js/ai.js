// Analyse IA : on résume les chiffres du site pour un match, et Claude en tire un avis écrit.
// Le même texte sert au site GitHub (analyses écrites à l'avance par scripts/ai.mjs)
// et à l'artifact (analyse demandée à la volée, bouton « Demander à l'IA »).
App.ai = (() => {
  const U = App.util;
  const S = () => App.sport();
  const P = () => S().provider;
  const pc = p => Math.round(p * 100) + ' %';

  // Version du format : quand elle change, le site GitHub réécrit les analyses (scripts/ai.mjs).
  const VERSION = 5;

  // Consignes données à l'IA. Avec `search`, elle cherche d'abord sur le web les absents et les compositions.
  function instructions(search) {
    const web = search ? `
Recherche sur le web, avant d'écrire :
- Cherche les informations d'avant-match récentes (7 derniers jours) sur CE match, à la date indiquée : blessés, suspendus, joueurs incertains, retours de blessure, compositions probables, déclarations des entraîneurs, enjeux (course au titre, maintien, qualification), calendrier chargé ou rotation.
- Fais plusieurs recherches (en français, en anglais et dans la langue du pays des clubs) et préfère les sources fiables : sites officiels des clubs et des compétitions, grands médias sportifs, sites spécialisés dans les compositions probables.
- N'écris une absence ou une composition que si une source trouvée la mentionne, et dis « incertain » ou « probable » quand c'est le cas. Si tu ne trouves rien de fiable, dis-le en une phrase.
- Tiens compte des absences dans tout ton avis : ne mets jamais en avant un buteur blessé ou suspendu, et dis si une absence importante change le pronostic des chiffres.
` : `
- N'invente rien : pas de blessés, de suspensions, de compositions, d'arbitre, de cartons, de corners ni d'actualité, car ces informations ne sont pas dans les données. Si une information manque, n'en parle pas.`;
    const parts = search
      ? `le profil du match (ouvert ou fermé, buts attendus, enjeu) ; « ## Absents et compositions probables » (absents, incertains, puis les onze probables de chaque équipe s'ils sont connus) ; les paris sur les buts (plus ou moins de buts, les deux équipes marquent) ; les buteurs à suivre, surtout ceux qui marquent souvent contre cet adversaire (en tenant compte des absents) ; la forme récente des deux équipes ; les confrontations directes ; la dernière s'appelle exactement « ## Notre idée de pari »`
      : `le profil du match (ouvert ou fermé, buts attendus) ; les paris sur les buts (plus ou moins de buts, les deux équipes marquent) ; les buteurs à suivre, surtout ceux qui marquent souvent contre cet adversaire ; la forme récente des deux équipes ; les confrontations directes ; la dernière s'appelle exactement « ## Notre idée de pari »`;
    return `Tu es l'analyste foot du site yslaw Bet, qui aide un parieur français.
Écris en français l'analyse d'avant-match du match ci-dessous${search ? ', à partir des chiffres fournis et de ce que tu trouves sur le web' : ', à partir des seuls chiffres fournis'}.
${web}
Règles :
- Cite des chiffres précis tirés des données (séries, buts marqués et encaissés, classement, pourcentages de la simulation, buts des joueurs). Ne change pas ces chiffres.
- Les probabilités viennent d'un mélange de notre modèle statistique et de l'avis des bookmakers ; la simulation joue le match 100 000 fois. Elles ne tiennent pas compte des absents : à toi de dire s'ils changent la donne.
- Le parieur ne s'intéresse pas au vainqueur du match : ne lui conseille jamais la victoire du favori et ne consacre pas de partie à savoir qui va gagner. Cherche les paris que le profil du match rend intéressants : nombre de buts, les deux équipes marquent, buts d'une équipe, buteurs (en priorité ceux qui ont déjà marqué plusieurs fois contre cet adversaire), et le nul ou l'outsider seulement si leur cote est trop généreuse.
- « Notre idée de pari » reprend le « PARI DU MATCH » de la liste s'il y en a un (avec la cote minimale à viser) ; s'il n'y en a pas, dis qu'il n'y a rien à jouer sur ce match.
- Appuie-toi sur la liste « Paris à repérer » des données : chaque pari y a sa probabilité, sa cote juste et les fréquences qui le confirment (forme, face-à-face).
- Quand les bookmakers donnent une cote (1N2, plus ou moins de 2,5 buts), un pari n'est conseillé que si sa valeur est d'au moins 7 %. Pour les autres paris (buteurs, les deux marquent, plus de 1,5 ou 3,5 buts), donne la cote minimale à viser chez son bookmaker. S'il n'y a rien d'intéressant, dis-le clairement et propose au plus une piste à surveiller.
- Un pari « à vérifier » (gros écart entre modèle et bookmakers) demande de la prudence : dis-le.
- Ton journalistique, direct et concret, sans promesse de gain.

Format : ${search ? '6 ou 7 parties, 380 à 560 mots' : '5 ou 6 parties, 300 à 420 mots'} au total. Chaque partie commence par une ligne « ## » suivie d'un titre court qui résume l'idée (exemple : « ## Un match fait pour les buts »), puis un paragraphe de 2 à 4 phrases. Pas d'autre markdown (ni gras, ni listes, ni liens, ni numéros de sources entre crochets).
Parties, dans cet ordre : ${parts}.`;
  }
  const INSTRUCTIONS = instructions(false);

  // Classement d'une équipe dans un championnat : « 3e sur 18, 31 pts en 15 matchs, diff. +12 ».
  function rank(teamId, leagueId) {
    const table = P().standings(leagueId);
    const i = table.findIndex(r => r.team && r.team.id === teamId);
    if (i < 0 || !table[i].p) return null;
    const r = table[i];
    const d = r.gf - r.ga;
    return `${i ? i + 1 + 'e' : '1er'} sur ${table.length}, ${r.pts} pts en ${r.p} matchs, diff. ${d > 0 ? '+' : ''}${d}`;
  }

  function formLine(teamId, before) {
    const f = P().form(teamId, 10, before);
    if (!f.length) return 'pas de match joué';
    const c = k => f.filter(x => x.res === k).length;
    const gf = f.reduce((t, x) => t + x.gf, 0), ga = f.reduce((t, x) => t + x.ga, 0);
    const sum = `sur ses ${f.length} derniers matchs : ${c('V')} victoires, ${c('N')} nuls, ${c('D')} défaites, ${gf} buts marqués et ${ga} encaissés, `
      + `a marqué dans ${f.filter(x => x.gf > 0).length}, sans encaisser dans ${f.filter(x => x.ga === 0).length}, plus de 2,5 buts dans ${f.filter(x => x.gf + x.ga > 2).length}`;
    const last = f.slice(0, 5).map(x => `${x.res} ${x.gf}-${x.ga} ${x.home ? 'contre' : 'à'} ${x.opp ? x.opp.name : '?'}`).join(' ; ');
    return `${sum}. Les 5 derniers (du plus récent) : ${last}`;
  }

  // Les chiffres du match, en texte. `m` est un match du fournisseur de données.
  // Les « paris à repérer » du site (hors vainqueur), avec le pari du match s'il y en a un.
  function spotsFacts(m) {
    const out = [];
    if (App.spots) {
      const sp = App.spots.build(m).list.slice(0, 7);
      if (sp.length) {
        out.push('Paris à repérer (hors vainqueur), du plus intéressant au moins intéressant :');
        for (const x of sp) {
          const ev = x.ev.map(e => `${e.k}/${e.n} ${e.txt}`).join(', ');
          const price = x.best ? `meilleure cote ${U.fmt(x.best.o)} chez ${x.best.book.name}, valeur ${U.signedPct(x.value, 0)}` : `pas de cote bookmaker, cote à viser ${U.fmt(x.target)}`;
          out.push(`- ${x.top ? 'PARI DU MATCH : ' : ''}${x.label} : ${x.noProb ? 'probabilité non calculée' : `proba ${pc(x.p)}, cote juste ${U.fmt(x.fair)}`} ; ${price}${ev ? ` ; confirmé par : ${ev}` : ''}`);
        }
      } else out.push('Paris à repérer : aucun pari ne ressort nettement sur ce match.');
    }
    return out;
  }

  function facts(m) {
    const H = P().team(m.home), A = P().team(m.away);
    const L = P().league(m.league);
    const an = S().analyse(m);
    const r = App.sim.forMatch(m, an.pred);
    const out = [];
    out.push(`Match : ${H.name} (domicile) contre ${A.name} (extérieur)`);
    out.push(`Compétition : ${L ? L.name : m.league}${P().roundLabel(m) ? ' · ' + P().roundLabel(m) : ''} · ${U.dayTime(m.kickoff)}`);
    out.push(`Date du match : ${new Date(m.kickoff).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })} (heure de Paris)`);

    for (const T of [H, A]) {
      const ranks = [];
      if (L && !L.cup) { const x = rank(T.id, m.league); if (x) ranks.push(x); }
      else {
        const cup = rank(T.id, m.league); if (cup) ranks.push(`${L ? L.name : 'coupe'} : ${cup}`);
        const home = T.league && P().league(T.league);
        if (home && T.league !== m.league) { const x = rank(T.id, T.league); if (x) ranks.push(`${home.name} : ${x}`); }
      }
      out.push(`Classement ${T.name} : ${ranks.join(' · ') || 'inconnu'}`);
      out.push(`Forme ${T.name} (du plus récent au plus ancien) : ${formLine(T.id, m.kickoff)}`);
    }
    const h2h = P().h2h(m.home, m.away, m.kickoff).slice(0, 6);
    if (h2h.length) out.push(`Derniers face-à-face (cette saison et la précédente dans nos données) : ${h2h.map(x => `${U.shortDate(x.kickoff)} ${P().team(x.home).name} ${x.fh}-${x.fa} ${P().team(x.away).name}`).join(' ; ')}`);

    const p = an.pred;
    out.push(`Probabilités estimées : victoire ${H.name} ${pc(p['1'])}, nul ${pc(p.X)}, victoire ${A.name} ${pc(p['2'])} ; plus de 2,5 buts ${pc(p.O25)} ; les deux marquent ${pc(p.BTTS_Y)}`);
    if (an.market) out.push(`Avis des bookmakers seul (marge retirée) : 1 ${pc(an.market['1'])}, N ${pc(an.market.X)}, 2 ${pc(an.market['2'])}`);
    out.push(`Modèle statistique seul : 1 ${pc(an.model['1'])}, N ${pc(an.model.X)}, 2 ${pc(an.model['2'])}`);
    out.push(`Simulation (${r.n.toLocaleString('fr-FR')} matchs) : buts attendus ${U.fmt(r.lh, 1)} – ${U.fmt(r.la, 1)} ; scores les plus fréquents ${r.top.slice(0, 3).map(x => `${x.s} (${pc(x.p)})`).join(', ')} ; ${H.name} ne prend pas de but ${pc(r.csH)}, ${A.name} ${pc(r.csA)}`);
    if (r.scorers) {
      for (const [T, list] of [[H, r.scorers.home], [A, r.scorers.away]]) {
        const top = list.slice().sort((a, b) => b.any - a.any).slice(0, 3);
        if (top.length) out.push(`Buteurs probables ${T.name} : ${top.map(x => `${x.name} ${pc(x.any)} (${x.g} buts cette saison)`).join(', ')}`);
      }
    }
    // Buteurs contre cet adversaire et face-à-face des 3 dernières saisons (ESPN).
    const vs = P().vs ? P().vs(m.id) : null;
    if (vs && vs.meets.length) {
      out.push(`Face-à-face des 3 dernières saisons : ${vs.meets.map(([t, same, fh, fa]) => { const h = same ? H : A, a = same ? A : H; return `${U.shortDate(t)} ${h.name} ${fh}-${fa} ${a.name}`; }).join(' ; ')}`);
      const ps = vs.players.map(x => `${x.n} (${x.t === 'h' ? H.name : A.name}) : ${x.g} but${x.g > 1 ? 's' : ''}, a marqué dans ${x.m} des ${vs.meets.length} face-à-face`);
      out.push(ps.length ? `Joueurs actuels qui ont déjà marqué contre l'adversaire : ${ps.join(' ; ')}` : "Aucun joueur actuel n'a marqué dans ces face-à-face.");
    }
    out.push(...spotsFacts(m));
    if (m.odds) {
      out.push('Paris (meilleure cote chez les bookmakers du parieur) :');
      for (const x of an.rows) {
        if (!x.best) continue;
        out.push(`- ${x.label} : proba ${pc(x.p)}, cote ${U.fmt(x.best.o)} chez ${x.best.book.name}, valeur ${U.signedPct(x.value, 0)}${x.doubt ? ' (à vérifier : modèle et bookmakers en désaccord)' : ''}`);
      }
    } else {
      out.push('Pas encore de cotes pour ce match : ne conseille pas de pari précis.');
    }
    return out.join('\n');
  }

  // ---------- Rugby ----------
  function rugbyInstructions(search) {
    const web = search ? `
Recherche sur le web, avant d'écrire :
- Cherche les informations d'avant-match récentes (7 derniers jours) sur CE match, à la date indiquée : blessés, suspendus, joueurs incertains, internationaux absents (doublons, liste France), compositions annoncées ou probables, déclarations des entraîneurs, enjeux (phases finales, maintien, qualification européenne), turn-over.
- Fais plusieurs recherches (en français et en anglais) et préfère les sources fiables : sites officiels des clubs et des ligues, grands médias sportifs, sites spécialisés rugby.
- N'écris une absence ou une composition que si une source trouvée la mentionne, et dis « incertain » ou « probable » quand c'est le cas. Si tu ne trouves rien de fiable, dis-le en une phrase.
- Tiens compte des absences dans tout ton avis : ne mets jamais en avant un joueur blessé, suspendu ou non retenu.
` : `
- N'invente rien : pas de blessés, de suspensions, d'arbitre, de météo ni d'actualité, car ces informations ne sont pas dans les données. Si une information manque, n'en parle pas.`;
    const parts = search
      ? `le profil du match (serré ou déséquilibré, ouvert ou fermé, avantage du terrain compris) ; « ## Absents et compositions » (absents, incertains, puis les XV annoncés ou probables s'ils sont connus) ; l'écart et le nombre de points attendus, avec les bonus probables ; les joueurs à suivre (marqueurs d'essai, buteur au pied) ; la forme récente des deux équipes ; le classement ou les confrontations directes ; la dernière s'appelle exactement « ## Notre idée de pari »`
      : `le profil du match (serré ou déséquilibré, ouvert ou fermé, avantage du terrain compris) ; l'écart et le nombre de points attendus, avec les bonus probables ; les joueurs à suivre (marqueurs d'essai) ; la forme récente des deux équipes ; le classement ou les confrontations directes ; la dernière s'appelle exactement « ## Notre idée de pari »`;
    return `Tu es l'analyste rugby du site yslaw Bet, qui aide un parieur français.
Écris en français l'analyse d'avant-match du match de rugby à XV ci-dessous${search ? ', à partir des chiffres fournis et de ce que tu trouves sur le web' : ', à partir des seuls chiffres fournis'}.
${web}
Règles :
- Cite des chiffres précis tirés des données (séries, points et essais marqués et encaissés, classement, pourcentages de la simulation, essais des joueurs). Ne change pas ces chiffres.
- Les probabilités viennent d'un mélange de notre modèle statistique et de l'avis des bookmakers ; la simulation joue le match 100 000 fois. Elles ne tiennent pas compte des absents : à toi de dire s'ils changent la donne.
- Au rugby, les paris utiles sont souvent le handicap, l'écart (1 à 12 points, 13 et plus) et le total de points plutôt que le simple vainqueur.
- Ne conseille jamais le simple vainqueur : le parieur veut des paris repérés selon le profil du match (handicap, total de points, essais, bonus, marqueurs d'essais). Appuie-toi sur la liste « Paris à repérer ».
- La dernière partie, « Notre idée de pari », reprend le « PARI DU MATCH » s'il y en a un (avec sa cote à viser) ; s'il n'y en a pas, dis clairement qu'il n'y a rien à jouer. Un pari avec une cote bookmaker n'est conseillé que si sa valeur est d'au moins 7 %.
- Un pari « à vérifier » (gros écart entre modèle et bookmakers) demande de la prudence : dis-le.
- Ton journalistique, direct et concret, sans promesse de gain.

Format : ${search ? '6 ou 7 parties, 380 à 560 mots' : '5 ou 6 parties, 300 à 420 mots'} au total. Chaque partie commence par une ligne « ## » suivie d'un titre court qui résume l'idée (exemple : « ## Toulouse intraitable à Ernest-Wallon »), puis un paragraphe de 2 à 4 phrases. Pas d'autre markdown (ni gras, ni listes, ni liens, ni numéros de sources entre crochets).
Parties, dans cet ordre : ${parts}.`;
  }

  function rugbyRank(teamId, leagueId) {
    const table = P().standings(leagueId);
    const i = table.findIndex(r => r.team && r.team.id === teamId);
    if (i < 0 || !table[i].p) return null;
    const r = table[i];
    const d = r.gf - r.ga;
    return `${i ? i + 1 + 'e' : '1er'} sur ${table.length}, ${r.pts} pts en ${r.p} matchs (${r.w} V, ${r.d} N, ${r.l} D), diff. ${d > 0 ? '+' : ''}${d}, bonus ${r.bo} offensifs et ${r.bd} défensifs`;
  }
  function rugbyForm(teamId, before) {
    const f = P().form(teamId, 10, before);
    if (!f.length) return 'pas de match joué';
    const c = k => f.filter(x => x.res === k).length;
    const gf = f.reduce((t, x) => t + x.gf, 0), ga = f.reduce((t, x) => t + x.ga, 0);
    const wt = f.filter(x => x.tf != null);
    const tries = wt.length ? `, ${wt.reduce((t, x) => t + x.tf, 0)} essais marqués et ${wt.reduce((t, x) => t + x.ta, 0)} encaissés sur ${wt.length} matchs connus` : '';
    const homeF = f.filter(x => x.home), awayF = f.filter(x => !x.home);
    const sum = `sur ses ${f.length} derniers matchs : ${c('V')} victoires, ${c('N')} nuls, ${c('D')} défaites, ${gf} points marqués et ${ga} encaissés${tries}`
      + ` ; à domicile ${homeF.filter(x => x.res === 'V').length} victoires sur ${homeF.length}, à l'extérieur ${awayF.filter(x => x.res === 'V').length} sur ${awayF.length}`;
    const last = f.slice(0, 5).map(x => `${x.res} ${x.gf}-${x.ga}${x.tf != null ? ` (${x.tf} essais à ${x.ta})` : ''} ${x.home ? 'contre' : 'à'} ${x.opp ? x.opp.name : '?'}`).join(' ; ');
    return `${sum}. Les 5 derniers (du plus récent) : ${last}`;
  }
  function rugbyFacts(m) {
    const H = P().team(m.home), A = P().team(m.away);
    const L = P().league(m.league);
    const an = S().analyse(m);
    const r = an.sim;
    const RM = App.rugbyModel;
    const out = [];
    out.push(`Match : ${H.name} (domicile) contre ${A.name} (extérieur)`);
    out.push(`Compétition : ${L ? L.name : m.league}${P().roundLabel(m) ? ' · ' + P().roundLabel(m) : ''} · ${U.dayTime(m.kickoff)}`);
    out.push(`Date du match : ${new Date(m.kickoff).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })} (heure de Paris)`);
    if (L && L.bonus) out.push(`Règles de bonus : offensif ${L.bonus.tryDiff ? `si victoire avec ${L.bonus.tryDiff} essais de plus que l'adversaire` : `dès ${L.bonus.tries} essais marqués`}, défensif si défaite de ${L.bonus.def} points ou moins`);
    for (const T of [H, A]) {
      const ranks = [];
      const x = rugbyRank(T.id, m.league); if (x) ranks.push(`${L ? L.name : ''} : ${x}`);
      const home = T.league && P().league(T.league);
      if (home && T.league !== m.league) { const y = rugbyRank(T.id, T.league); if (y) ranks.push(`${home.name} : ${y}`); }
      out.push(`Classement ${T.name} : ${ranks.join(' · ') || 'inconnu'}`);
      out.push(`Forme ${T.name} : ${rugbyForm(T.id, m.kickoff)}`);
    }
    const hh = P().h2h(m.home, m.away, m.kickoff).slice(0, 6);
    if (hh.length) out.push(`Face-à-face cette saison : ${hh.map(x => `${U.shortDate(x.kickoff)} ${P().team(x.home).name} ${x.fh}-${x.fa} ${P().team(x.away).name}`).join(' ; ')}`);
    out.push(`Probabilités estimées : victoire ${H.name} ${pc(r.p1)}, nul ${pc(r.pX)}, victoire ${A.name} ${pc(r.p2)}`);
    if (an.market && an.market['1'] != null) out.push(`Avis des bookmakers seul (marge retirée) : 1 ${pc(an.market['1'])}${an.market.X != null ? `, N ${pc(an.market.X)}` : ''}, 2 ${pc(an.market['2'])}${m.lines && m.lines.s != null ? ` ; handicap ${H.name} ${S().line(m.lines.s)}` : ''}${m.lines && m.lines.t != null ? ` ; total ${U.fmt(m.lines.t, 1)} points` : ''}`);
    out.push(`Modèle statistique seul : points attendus ${U.fmt(an.modelMu.h, 1)} – ${U.fmt(an.modelMu.a, 1)}`);
    out.push(`Simulation (${r.n.toLocaleString('fr-FR')} matchs) : points attendus ${U.fmt(r.lh, 1)} – ${U.fmt(r.la, 1)}, essais attendus ${U.fmt(r.triesH, 1)} – ${U.fmt(r.triesA, 1)} ; `
      + `${H.name} gagne de 1 à 12 pts ${pc(RM.marginBetween(r, 1, 12))}, de 13 pts ou plus ${pc(RM.marginBetween(r, 13, 999))} ; ${A.name} gagne de 1 à 12 pts ${pc(RM.marginBetween(r, -12, -1))}, de 13 pts ou plus ${pc(RM.marginBetween(r, -999, -13))} ; `
      + `plus de 45,5 points ${pc(RM.totalOver(r, 45.5))} ; bonus offensif ${H.name} ${pc(r.boH)}, ${A.name} ${pc(r.boA)} ; bonus défensif ${H.name} ${pc(r.bdH)}, ${A.name} ${pc(r.bdA)}`);
    if (r.scorers) {
      for (const [T, list] of [[H, r.scorers.home], [A, r.scorers.away]]) {
        const top = list.filter(x => x.sel !== 'abs').sort((a, b) => b.any - a.any).slice(0, 3);
        if (top.length) out.push(`Marqueurs d'essai probables ${T.name} : ${top.map(x => `${x.name} ${pc(x.any)} (${x.t} essais cette saison${x.sel === 'remp' ? ', remplaçant' : ''})`).join(', ')}`);
      }
    }
    if (m.lineup) {
      for (const [T, side] of [[H, 'home'], [A, 'away']]) {
        out.push(`Composition annoncée ${T.name} : ${m.lineup[side].filter(p => p.j <= 15).map(p => `${p.j}. ${p.n}`).join(', ')} ; remplaçants : ${m.lineup[side].filter(p => p.j > 15).map(p => p.n).join(', ')}`);
      }
    }
    if (m.odds) {
      out.push('Paris (meilleure cote chez les bookmakers du parieur) :');
      for (const x of an.rows) {
        if (!x.best) continue;
        out.push(`- ${x.label} : proba ${pc(x.p)}, cote ${U.fmt(x.best.o)} chez ${x.best.book.name}, valeur ${U.signedPct(x.value, 0)}${x.doubt ? ' (à vérifier : modèle et bookmakers en désaccord)' : ''}`);
      }
    } else out.push('Pas encore de cotes pour ce match : ne conseille pas de pari précis.');
    out.push(...spotsFacts(m));
    return out.join('\n');
  }

  const isRugby = () => S().id === 'rugby';
  const pickInstructions = search => (isRugby() ? rugbyInstructions(search) : instructions(search));
  const pickFacts = m => (isRugby() ? rugbyFacts(m) : facts(m));

  // Le texte complet envoyé à Claude depuis le navigateur (consignes + chiffres).
  const prompt = (m, search) => `${pickInstructions(search)}\n\nDonnées du match :\n${pickFacts(m)}`;

  return { VERSION, INSTRUCTIONS, instructions: pickInstructions, facts: pickFacts, prompt };
})();
