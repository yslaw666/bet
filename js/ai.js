// Analyse IA : on résume les chiffres du site pour un match, et Claude en tire un avis écrit.
// Le même texte sert au site GitHub (analyses écrites à l'avance par scripts/ai.mjs)
// et à l'artifact (analyse demandée à la volée, bouton « Demander à l'IA »).
App.ai = (() => {
  const U = App.util;
  const S = () => App.sport();
  const P = () => S().provider;
  const pc = p => Math.round(p * 100) + ' %';

  // Version du format : quand elle change, le site GitHub réécrit les analyses (scripts/ai.mjs).
  const VERSION = 3;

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
      ? `le favori et pourquoi ; « ## Absents et compositions probables » (absents, incertains, puis les onze probables de chaque équipe s'ils sont connus) ; les scores les plus probables ; les joueurs à suivre (buteurs, en tenant compte des absents) ; la forme récente des deux équipes ; le classement ou les confrontations directes ; la dernière s'appelle exactement « ## Notre idée de pari »`
      : `le favori et pourquoi ; les scores les plus probables ; les joueurs à suivre (buteurs) ; la forme récente des deux équipes ; le classement ou les confrontations directes ; la dernière s'appelle exactement « ## Notre idée de pari »`;
    return `Tu es l'analyste foot du site yslaw Bet, qui aide un parieur français.
Écris en français l'analyse d'avant-match du match ci-dessous${search ? ', à partir des chiffres fournis et de ce que tu trouves sur le web' : ', à partir des seuls chiffres fournis'}.
${web}
Règles :
- Cite des chiffres précis tirés des données (séries, buts marqués et encaissés, classement, pourcentages de la simulation, buts des joueurs). Ne change pas ces chiffres.
- Les probabilités viennent d'un mélange de notre modèle statistique et de l'avis des bookmakers ; la simulation joue le match 100 000 fois. Elles ne tiennent pas compte des absents : à toi de dire s'ils changent la donne.
- Un pari n'est conseillé que si sa valeur est d'au moins 7 % chez un bookmaker du parieur. Sinon, dis clairement qu'il n'y a pas de pari intéressant et propose au plus une piste à surveiller.
- Un pari « à vérifier » (gros écart entre modèle et bookmakers) demande de la prudence : dis-le.
- Ton journalistique, direct et concret, sans promesse de gain.

Format : ${search ? '6 ou 7 parties, 380 à 560 mots' : '5 ou 6 parties, 300 à 420 mots'} au total. Chaque partie commence par une ligne « ## » suivie d'un titre court qui résume l'idée (exemple : « ## Lyon favori à domicile »), puis un paragraphe de 2 à 4 phrases. Pas d'autre markdown (ni gras, ni listes, ni liens, ni numéros de sources entre crochets).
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

  // Le texte complet envoyé à Claude depuis le navigateur (consignes + chiffres).
  const prompt = (m, search) => `${instructions(search)}\n\nDonnées du match :\n${facts(m)}`;

  return { VERSION, INSTRUCTIONS, instructions, facts, prompt };
})();
