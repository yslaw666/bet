// Pronostics enregistrés avant chaque match, pour la page « Bilan ».
// À chaque mise à jour, on recalcule le pronostic des matchs à venir (7 prochains jours) ; au coup d'envoi il est figé.
// Les matchs déjà joués sans pronostic enregistré sont recalculés une fois avec les seuls matchs terminés avant eux
// (marqués bf : « recalculé »), pour avoir un bilan dès le premier jour.
import { loadSite } from './ai.mjs';

const AHEAD = 7 * 864e5;
const SP_BACK_PER_RUN = Number(process.env.SP_BACK_PER_RUN ?? 400); // paris à repérer recalculés par passage
const SP_BACK_DAYS = Number(process.env.SP_BACK_DAYS ?? 90); // paris recalculés sur les 90 derniers jours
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
  // Le site lit ces pronostics (correction des % d'après les paris déjà jugés).
  data.preds = preds;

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
  const spotsOf = m => (App.spots ? App.spots.record(App.spots.build(m, Math.min(now, m.kickoff - 60e3)).list.slice(0, 7)) : null);

  let fresh = 0, back = 0, spBack = 0;
  for (const m of P.matches()) {
    const cur = preds[m.id];
    if (m.status === 'upcoming' && m.kickoff > now) {
      if (m.kickoff - now > AHEAD) continue;
      preds[m.id] = snap(m, false);
      fresh++;
    } else if (!cur && m.status === 'ft' && m.fh != null) {
      if (played(m.home, m.kickoff) < MIN_GAMES || played(m.away, m.kickoff) < MIN_GAMES) continue;
      preds[m.id] = snap(m, true);
      back++;
    }
  }
  // Matchs déjà joués sans paris enregistrés : recalculés une fois (spBf), sur les 60 derniers jours,
  // avec une simulation plus courte pour rester rapide.
  if (App.spots) {
    App.footballSimN = 20000;
    // Du plus ancien au plus récent : la correction des % d'un match n'utilise que les paris déjà jugés avant lui.
    for (const m of P.matches().slice().sort((a, b) => a.kickoff - b.kickoff)) {
      const cur = preds[m.id];
      if (spBack >= SP_BACK_PER_RUN) break;
      if (!cur || (cur.sp && !App.spots.stale(cur)) || m.status !== 'ft' || m.fh == null || now - m.kickoff > SP_BACK_DAYS * 864e5) continue;
      try { cur.sp = spotsOf(m); cur.spBf = 1; cur.spv = App.spots.SPV; spBack++; } catch (e) { /* match sans données suffisantes */ }
      if (spBack % 25 === 0) App.spots.resetCalib();
    }
    App.footballSimN = 0;
    // Puis les matchs à venir, avec la correction des % à jour.
    App.spots.resetCalib();
    for (const m of P.matches()) {
      if (m.status !== 'upcoming' || m.kickoff <= now || m.kickoff - now > AHEAD || !preds[m.id]) continue;
      try { const sp = spotsOf(m); if (sp) preds[m.id].sp = sp; } catch (e) { /* données insuffisantes */ }
    }
  }
  log(`Bilan : ${fresh} pronostics à venir enregistrés${back ? `, ${back} matchs passés recalculés` : ''}${spBack ? `, paris à repérer recalculés pour ${spBack} matchs joués` : ''} (${Object.keys(preds).length} au total)`);
  return preds;
}

// Basket et tennis : les pronostics sont faits par leur propre script ; ici on ajoute seulement
// les « paris à repérer » (data.preds[id].sp), enregistrés avant le match, et recalculés une fois (spBf)
// pour les matchs des 60 derniers jours qui n'en ont pas.
export async function addSpots(data, prev, now, log, sport) {
  const App = await loadSite(data, sport);
  const P = App.sport().provider;
  const preds = data.preds || (data.preds = {});
  let fresh = 0, back = 0;
  const spotsOf = m => App.spots.record(App.spots.build(m, Math.min(now, m.kickoff - 60e3)).list.slice(0, 7));
  // Du plus ancien au plus récent : la correction des % n'utilise que les paris déjà jugés avant chaque match.
  for (const m of P.matches().slice().sort((a, b) => a.kickoff - b.kickoff)) {
    const cur = preds[m.id];
    if (!cur) continue;
    if (m.status === 'upcoming' && m.kickoff > now) {
      if (m.kickoff - now > AHEAD) continue;
      if (!fresh) App.spots.resetCalib();
      try { cur.sp = spotsOf(m); delete cur.spBf; delete cur.spv; fresh++; } catch (e) { /* données insuffisantes */ }
    } else if ((!cur.sp || App.spots.stale(cur)) && m.status === 'ft' && now - m.kickoff <= SP_BACK_DAYS * 864e5 && back < SP_BACK_PER_RUN) {
      try { cur.sp = spotsOf(m); cur.spBf = 1; cur.spv = App.spots.SPV; back++; } catch (e) { /* données insuffisantes */ }
      if (back % 25 === 0) App.spots.resetCalib();
    }
  }
  log(`Paris à repérer : ${fresh} matchs à venir${back ? `, ${back} matchs joués recalculés` : ''}`);
  return preds;
}
