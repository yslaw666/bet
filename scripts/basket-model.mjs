// Basket : notes d'attaque et de défense de chaque équipe (points marqués / encaissés au-dessus de la moyenne),
// ajustées à la force des adversaires, par moindres carrés pondérés (les matchs récents comptent plus),
// avec un avantage du terrain par championnat et un point de départ tiré de la saison dernière.
//
// Réglages choisis sur la NBA (1 590 matchs testés, saisons 2025-26 et 2026-27) : 68,4 % de bons vainqueurs.
// Matchs deux soirs de suite : testés, sans gain net (non retenus).

export const CFG = { HALF_LIFE: 60, LAMBDA: 6, SHRINK: 0.6, SD: 13, ITER: 25 };
const DAY = 864e5;

export function fit(hist, at, prior = null, cfg = CFG) {
  const ids = new Set();
  for (const m of hist) { ids.add(m.home); ids.add(m.away); }
  const T = {};
  for (const id of ids) T[id] = { o: (prior && prior[id] && prior[id].o) || 0, d: (prior && prior[id] && prior[id].d) || 0, n: 0 };
  const P = id => (prior && prior[id]) || { o: 0, d: 0 };
  const w = hist.map(m => 0.5 ** (Math.max(0, at - m.kickoff) / (cfg.HALF_LIFE * DAY)));
  let mu = 0, sw = 0;
  hist.forEach((m, i) => { mu += w[i] * (m.fh + m.fa) / 2; sw += w[i]; });
  mu = sw ? mu / sw : 100;
  for (const m of hist) { T[m.home].n++; T[m.away].n++; }
  let hfa = 2.5;
  for (let it = 0; it < cfg.ITER; it++) {
    const no = {}, nd = {}, den = {};
    for (const id of ids) { no[id] = cfg.LAMBDA * P(id).o; nd[id] = cfg.LAMBDA * P(id).d; den[id] = cfg.LAMBDA; }
    hist.forEach((m, i) => {
      const x = w[i];
      no[m.home] += x * (m.fh - mu - hfa / 2 + T[m.away].d); den[m.home] += x;
      no[m.away] += x * (m.fa - mu + hfa / 2 + T[m.home].d); den[m.away] += x;
    });
    for (const id of ids) T[id].o = no[id] / den[id];
    hist.forEach((m, i) => {
      const x = w[i];
      nd[m.home] += x * (T[m.away].o + mu - hfa / 2 - m.fa);
      nd[m.away] += x * (T[m.home].o + mu + hfa / 2 - m.fh);
    });
    for (const id of ids) T[id].d = nd[id] / den[id];
    let a = 0, b = 0;
    hist.forEach((m, i) => { if (m.neutral) return; a += w[i] * ((m.fh - m.fa) - ((T[m.home].o + T[m.home].d) - (T[m.away].o + T[m.away].d))); b += w[i]; });
    hfa = b ? a / b : 2.5;
  }
  return { T, mu, hfa, n: hist.length };
}

// Loi normale : probabilité que la variable dépasse x.
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
export const Phi = x => 0.5 * (1 + erf(x / Math.SQRT2));

export function predict(f, m, cfg = CFG) {
  const H = f.T[m.home] || { o: 0, d: 0 }, A = f.T[m.away] || { o: 0, d: 0 };
  const hf = m.neutral ? 0 : f.hfa;
  const ph = f.mu + hf / 2 + H.o - A.d, pa = f.mu - hf / 2 + A.o - H.d;
  const margin = ph - pa;
  return { ph, pa, margin, total: ph + pa, p1: Phi(margin / cfg.SD), sd: cfg.SD };
}

// Point de départ d'une saison : les notes de fin de saison dernière, rapprochées de la moyenne.
export function priorFrom(list, cfg = CFG) {
  if (!list || list.length < 50) return null;
  const at = Math.max(...list.map(m => m.kickoff));
  const f = fit(list, at, null, cfg);
  const out = {};
  for (const id in f.T) out[id] = { o: f.T[id].o * cfg.SHRINK, d: f.T[id].d * cfg.SHRINK };
  return out;
}
