// Volley : note de chaque équipe sur l'échelle « chance de gagner un set » (logit), ajustée à la force
// des adversaires. Chaque set compte comme une manche gagnée ou perdue ; les matchs récents comptent plus
// (demi-vie), un avantage du terrain est estimé, et la saison dernière sert de point de départ (rapprochée de 0).
// Les points de chaque set (quand la source les donne) affinent la note : 25-15 pèse plus que 26-24.

export const CFG = { HALF_LIFE: 50, LAMBDA: 4, SHRINK: 0.5, ITER: 40, PTS_W: 0.5, REST_PEN: 0.08 };
const DAY = 864e5;
const sig = x => 1 / (1 + Math.exp(-x));

// Un match → liste de « manches » [gagnées domicile, jouées] : les sets, plus les points quand on les a.
function obs(m, cfg) {
  const out = [{ k: m.fh, n: m.fh + m.fa, w: 1 }];
  if (cfg.PTS_W && m.ss) {
    let ph = 0, pa = 0;
    for (const s of m.ss) if (s && s[0] != null) { ph += s[0]; pa += s[1]; }
    // Points : très nombreux et liés entre eux, on les ramène à l'échelle d'environ 3 « manches ».
    if (ph + pa > 40) { const n = 3 * cfg.PTS_W; out.push({ k: n * ph / (ph + pa), n, w: 1, pts: true }); }
  }
  return out;
}

export function fit(hist, at, prior = null, cfg = CFG) {
  const ids = new Set();
  for (const m of hist) { ids.add(m.home); ids.add(m.away); }
  const P0 = id => (prior && prior[id] != null ? prior[id] : 0);
  const r = {};
  for (const id of ids) r[id] = P0(id);
  let hfa = 0.15;
  const rows = hist.map(m => ({ m, w: 0.5 ** (Math.max(0, at - m.kickoff) / (cfg.HALF_LIFE * DAY)), o: obs(m, cfg) }));
  // Descente de Newton coordonnée par coordonnée (modèle logistique, régularisé vers la saison dernière).
  for (let it = 0; it < cfg.ITER; it++) {
    const g = {}, h = {};
    for (const id of ids) { g[id] = -cfg.LAMBDA * (r[id] - P0(id)); h[id] = cfg.LAMBDA; }
    let gh = -2 * hfa, hh = 2;
    for (const { m, w, o } of rows) {
      const x = (m.neutral ? 0 : hfa) + r[m.home] - r[m.away];
      for (const { k, n, pts } of o) {
        // Les points vivent sur une autre échelle : un set à 60 % de chances ≈ 52 % des points.
        const sc = pts ? 0.25 : 1;
        const p = sig(sc * x);
        const gr = w * sc * (k - n * p), hs = w * sc * sc * n * p * (1 - p);
        g[m.home] += gr; h[m.home] += hs;
        g[m.away] -= gr; h[m.away] += hs;
        if (!m.neutral) { gh += gr; hh += hs; }
      }
    }
    for (const id of ids) r[id] += g[id] / h[id];
    hfa += gh / hh;
  }
  return { r, hfa, n: hist.length };
}

// Probabilité de gagner le match en 3 sets gagnants, à partir de s (chance de gagner un set).
export const matchP = s => s ** 3 * (10 - 15 * s + 6 * s * s);

export function predict(f, m, rest = [null, null], cfg = CFG) {
  let x = (m.neutral ? 0 : f.hfa) + (f.r[m.home] || 0) - (f.r[m.away] || 0);
  // Fatigue : moins de 3 jours depuis le dernier match.
  const tired = d => (d != null && d < 3 ? cfg.REST_PEN * (3 - d) / 2 : 0);
  x += tired(rest[1]) - tired(rest[0]);
  const s = sig(x);
  return { s, p: matchP(s) };
}

export function priorFrom(list, cfg = CFG) {
  if (!list || list.length < 40) return null;
  const at = Math.max(...list.map(m => m.kickoff));
  const f = fit(list, at, null, cfg);
  const out = {};
  for (const id in f.r) out[id] = f.r[id] * cfg.SHRINK;
  return out;
}
