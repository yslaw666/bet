// Pronostics enregistrés avant chaque match, pour la page « Bilan ».
// À chaque mise à jour, on recalcule le pronostic des matchs à venir (7 prochains jours) ; au coup d'envoi il est figé.
// Les matchs déjà joués sans pronostic enregistré sont recalculés une fois avec les seuls matchs terminés avant eux
// (marqués bf : « recalculé »), pour avoir un bilan dès le premier jour.
import { loadSite } from './ai.mjs';

const AHEAD = 7 * 864e5;
const SP_BACK_PER_RUN = Number(process.env.SP_BACK_PER_RUN ?? 400); // paris à repérer recalculés par passage
const MIN_GAMES = 3; // matchs joués par chaque équipe avant de juger le modèle
// Version du modèle : quand elle change, les matchs passés « recalculés » (bf) le sont de nouveau.
// Les pronostics vraiment enregistrés avant le match ne sont jamais touchés.
const MODEL_V = { football: 2, rugby: 4 };
const r3 = x => (x == null ? null : Math.round(x * 1000) / 1000);
const probs = (o, ks) => (o ? Object.fromEntries(ks.filter(k => o[k] != null).map(k => [k, r3(o[k])])) : null);

export async function addPreds(data, prev, now, log, sport = 'football') {
  const old = (prev && prev.preds) || {};
  const ids = new Set(data.matches.map(m => m.id));
  const preds = {};
  const ver = MODEL_V[sport] || 1;
  for (const [id, v] of Object.entries(old)) if (ids.has(id) && !(v.bf && (v.v || 1) < ver)) preds[id] = v;

  const App = await loadSite(data, sport);
  const S = App.sport(), P = S.provider;
  if (sport === 'rugby') App.rugbySimN = 20000; // assez précis pour un bilan, et 5 fois plus rapide
  const KS = sport === 'rugby' ? ['1', 'X', '2', 'SH', 'SA', 'TO', 'TU'] : ['1', 'X', '2', 'O25', 'U25', 'BTTS_Y', 'BTTS_N'];
  const played = (team, before) => P.matches().filter(x => (x.home === team || x.away === team) && x.status === 'ft' && x.kickoff < before).length;

  function snap(m, bf) {
    const an = S.analyse(m);
    return {
      at: now, p: probs(an.pred, KS), mod: probs(an.model, ['1', 'X', '2']), mkt: probs(an.market, ['1', 'X', '2']),
      ...(m.lines ? { lines: m.lines } : {}), ...(bf ? { bf: 1 } : {}), ...(ver > 1 ? { v: ver } : {}),
      // Rugby : bonus offensif et défensif de chaque équipe (domicile, extérieur).
      ...(an.sim && an.sim.boH != null ? { bo: [an.sim.boH, an.sim.boA, an.sim.bdH, an.sim.bdA].map(r3) } : {}),
    };
  }

  // Football : les « paris à repérer » (hors vainqueur), pour vérifier après le match s'ils sont passés.
  const spotsOf = m => (sport === 'football' && App.spots ? App.spots.record(App.spots.build(m, Math.min(now, m.kickoff - 60e3)).list.slice(0, 7)) : null);

  let fresh = 0, back = 0, spBack = 0;
  for (const m of P.matches()) {
    const cur = preds[m.id];
    if (m.status === 'upcoming' && m.kickoff > now) {
      if (m.kickoff - now > AHEAD) continue;
      preds[m.id] = snap(m, false);
      const sp = spotsOf(m);
      if (sp) preds[m.id].sp = sp;
      fresh++;
    } else if (!cur && m.status === 'ft' && m.fh != null) {
      if (played(m.home, m.kickoff) < MIN_GAMES || played(m.away, m.kickoff) < MIN_GAMES) continue;
      preds[m.id] = snap(m, true);
      back++;
    }
  }
  // Matchs déjà joués sans paris enregistrés : recalculés une fois (spBf), sur les 60 derniers jours,
  // avec une simulation plus courte pour rester rapide.
  if (sport === 'football' && App.spots) {
    App.footballSimN = 20000;
    for (const m of P.matches()) {
      const cur = preds[m.id];
      if (spBack >= SP_BACK_PER_RUN) break;
      if (!cur || cur.sp || m.status !== 'ft' || m.fh == null || now - m.kickoff > 60 * 864e5) continue;
      try { cur.sp = spotsOf(m); cur.spBf = 1; spBack++; } catch (e) { /* match sans données suffisantes */ }
    }
    App.footballSimN = 0;
  }
  log(`Bilan : ${fresh} pronostics à venir enregistrés${back ? `, ${back} matchs passés recalculés` : ''}${spBack ? `, paris à repérer recalculés pour ${spBack} matchs joués` : ''} (${Object.keys(preds).length} au total)`);
  return preds;
}
