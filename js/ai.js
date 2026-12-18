// Analyse IA : on résume les chiffres du site pour un match, et Claude en tire un avis écrit.
// Le même texte sert au site GitHub (analyses écrites à l'avance par scripts/ai.mjs)
// et à l'artifact (analyse demandée à la volée, bouton « Demander à l'IA »).
App.ai = (() => {
  const U = App.util;
  const S = () => App.sport();
  const P = () => S().provider;
  const pc = p => Math.round(p * 100) + ' %';

  const INSTRUCTIONS = `Tu es l'analyste foot du site yslaw Bet, qui aide un parieur français.
Écris en français une courte analyse du match ci-dessous, à partir des seuls chiffres fournis.

Règles :
- N'invente rien : pas de blessés, de compositions, d'actualité ni de statistiques absentes des données. Si une information manque, n'en parle pas.
- Les probabilités viennent d'un mélange de notre modèle statistique et de l'avis des bookmakers ; la simulation joue le match 100 000 fois.
- Un pari n'est conseillé que si sa valeur est d'au moins 7 % chez un bookmaker du parieur. Sinon, dis clairement qu'il n'y a pas de pari intéressant, et propose au plus une piste à surveiller.
- Un pari « à vérifier » (gros écart entre modèle et bookmakers) demande de la prudence : dis-le.
- Ton direct et concret, pas de promesse de gain. 120 à 170 mots au total.

Format exact, en texte brut (pas de markdown, pas de titres) :
Verdict : une phrase.
• point clé
• point clé
• point clé
Pari : le pari conseillé avec sa cote et le bookmaker, ou « aucun pari intéressant » avec la raison.`;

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
    const f = P().form(teamId, 5, before);
    if (!f.length) return 'pas de match joué';
    return f.map(x => `${x.res} ${x.gf}-${x.ga} ${x.home ? 'contre' : 'à'} ${x.opp ? x.opp.name : '?'}`).join(' ; ');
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
    const h2h = P().h2h(m.home, m.away, m.kickoff).slice(0, 3);
    if (h2h.length) out.push(`Derniers face-à-face : ${h2h.map(x => `${P().team(x.home).name} ${x.fh}-${x.fa} ${P().team(x.away).name}`).join(' ; ')}`);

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
  const prompt = m => `${INSTRUCTIONS}\n\nDonnées du match :\n${facts(m)}`;

  return { INSTRUCTIONS, facts, prompt };
})();
