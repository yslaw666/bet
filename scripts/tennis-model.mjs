// Tennis : modèle Elo (général + par surface), forme, fatigue, profils de jeu, indice de vitesse des tournois.
// Utilisé par scripts/fetch-tennis.mjs (calcul des pronostics) et par le backtest.
//
// Un match : { id, tour: 'atp'|'wta', t: identifiant du tournoi, d: date (ms), a, b: joueurs (a = vainqueur pour un match
//              terminé), sets: [[ga, gb], ...] (jeux de a, jeux de b), bo: 3|5, end: 'ret'|'wo'|undefined, surf, rnd }

export const CFG = {
  K: 250, OFF: 5, SHAPE: 0.4,   // K(n) = K / (n + OFF)^SHAPE : les joueurs avec peu de matchs bougent vite
  SURF_W: 0.5,                  // poids de l'Elo surface dans la note du match (le reste : Elo général)
  START: 1500,
  RET_K: 0.5,                   // abandon : le résultat compte à moitié
  // Testés sur 2025 et 2026 (probabilités un peu meilleures les deux années) :
  RHYTHM: 0.05,                 // par match joué de plus que l'adversaire sur les 14 derniers jours (joueur en confiance)
  RUST: -0.15,                  // retour après plus de 30 jours sans match
};
// La fatigue (jeux joués sur 3 ou 7 jours) et la forme récente n'apportent rien : l'Elo les contient déjà.

const logit = p => Math.log(p / (1 - p)), sigm = x => 1 / (1 + Math.exp(-x));
// ctx = { ca, cb : matchs joués sur 14 jours ; ra, rb : jours depuis le dernier match }
export function adjust(p, ctx) {
  if (!ctx) return p;
  const rust = (ctx.ra > 30 ? 1 : 0) - (ctx.rb > 30 ? 1 : 0);
  return sigm(logit(Math.min(0.999, Math.max(0.001, p))) + CFG.RHYTHM * (ctx.ca - ctx.cb) + CFG.RUST * rust);
}

export const expect = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));

// Probabilité de gagner un set (s) à partir de la probabilité de gagner un match en 2 sets gagnants, et inversement.
export const bo3 = s => s * s * (3 - 2 * s);
export const bo5 = s => s ** 3 * (10 - 15 * s + 6 * s * s);
export function setProb(p3) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (bo3(m) < p3) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

export function newState() { return { pl: new Map() }; }
function player(st, id) {
  let p = st.pl.get(id);
  if (!p) {
    p = { id, elo: CFG.START, n: 0, s: { hard: { elo: CFG.START, n: 0 }, clay: { elo: CFG.START, n: 0 }, grass: { elo: CFG.START, n: 0 } }, last: [] };
    st.pl.set(id, p);
  }
  return p;
}
const kOf = n => CFG.K / (n + CFG.OFF) ** CFG.SHAPE;

// Note utilisée pour un match sur une surface.
export function rating(st, id, surf) {
  const p = st.pl.get(id);
  if (!p) return { r: CFG.START, elo: CFG.START, se: CFG.START, n: 0, sn: 0 };
  const s = p.s[surf] || p.s.hard;
  // Peu de matchs sur cette surface : on se rapproche de l'Elo général.
  const w = CFG.SURF_W * Math.min(1, s.n / 10);
  return { r: (1 - w) * p.elo + w * s.elo, elo: p.elo, se: s.elo, n: p.n, sn: s.n };
}

// Probabilité que a batte b (avant le match).
export function predict(st, a, b, surf, bestOf = 3, ctx) {
  const ra = rating(st, a, surf), rb = rating(st, b, surf);
  const p3 = expect(ra.r, rb.r);
  const s = setProb(p3);
  const elo = bestOf === 5 ? bo5(s) : p3;
  const p = adjust(elo, ctx);
  // Probabilité de gagner un set, recalculée après l'ajustement.
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if ((bestOf === 5 ? bo5(m) : bo3(m)) < p) lo = m; else hi = m; }
  return { p, elo, s: (lo + hi) / 2, ra, rb };
}

// Met à jour les notes avec un match terminé (a = vainqueur).
export function update(st, m) {
  if (m.end === 'wo') return;
  const A = player(st, m.a), B = player(st, m.b);
  const surf = m.surf || 'hard';
  const mult = m.end === 'ret' ? CFG.RET_K : 1;
  const e = expect(A.elo, B.elo);
  const ka = kOf(A.n) * mult, kb = kOf(B.n) * mult;
  A.elo += ka * (1 - e); B.elo -= kb * (1 - e);
  const sa = A.s[surf], sb = B.s[surf];
  const es = expect(sa.elo, sb.elo);
  sa.elo += kOf(sa.n) * mult * (1 - es); sb.elo -= kOf(sb.n) * mult * (1 - es);
  A.n++; B.n++; sa.n++; sb.n++;
}

// Rejoue tout l'historique (trié par date) et renvoie l'état final ; onMatch(m, pred) est appelé avant chaque mise à jour.
export function run(matches, onMatch) {
  const st = newState();
  for (const m of matches) {
    if (onMatch) onMatch(m, st);
    update(st, m);
  }
  return st;
}
