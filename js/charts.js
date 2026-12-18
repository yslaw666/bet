// Petits graphiques en SVG, sans bibliothèque : courbes, calibration, anneau, barres.
// Les couleurs viennent de la feuille de style (classes .gx, .gt, .gline…), le texte est en police à chasse fixe.
App.charts = (() => {
  const U = App.util, esc = U.esc;
  const PALETTE = ['#4ade80', '#8b7ff6', '#5b86ff', '#fbbf24', '#f26060', '#2dd4bf', '#f472b6', '#a3a3ad'];
  const f1 = n => (Math.round(n * 10) / 10).toString();

  // Graduations « rondes » entre lo et hi.
  function ticks(lo, hi, n = 5) {
    const span = hi - lo || 1;
    const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }

  // Courbes : series = [{ pts: [y0, y1, …], color, label, width }], x = indice.
  // o : { h, yfmt, zero (ligne de référence), xlabels: [[i, texte]], area (remplit sous la 1re courbe) }
  function lines(series, o = {}) {
    // Largeur proche de la largeur affichée, pour que le texte garde sa taille (téléphone comme ordinateur).
    const vw = window.innerWidth || 800, W = Math.round(Math.min(1080, Math.max(320, (o.half && vw > 900 ? vw / 2 - 70 : vw - 90)))), H = o.h || 200, L = 40, R = 12, T = 10, B = 24;
    const all = series.flatMap(s => s.pts.filter(v => v != null));
    if (!all.length) return '';
    let lo = Math.min(...all, o.zero ?? Infinity), hi = Math.max(...all, o.zero ?? -Infinity);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const n = Math.max(...series.map(s => s.pts.length));
    const x = i => L + (n > 1 ? i / (n - 1) : 0.5) * (W - L - R);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const yf = o.yfmt || f1;
    let g = ticks(lo, hi).map(v => `<line class="gx" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="gt" x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${esc(yf(v))}</text>`).join('');
    if (o.zero != null) g += `<line class="gdiag" x1="${L}" x2="${W - R}" y1="${y(o.zero)}" y2="${y(o.zero)}"/>`;
    for (const [i, t] of o.xlabels || []) g += `<text class="gt" x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i >= n - 1 ? 'end' : 'middle'}">${esc(t)}</text>`;
    series.forEach((s, k) => {
      const c = s.color || PALETTE[k % PALETTE.length];
      const pts = s.pts.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
      if (!pts.length) return;
      if (o.area && k === 0) {
        const base = y(o.zero ?? lo);
        g += `<polygon points="${pts.join(' ')} ${x(s.pts.length - 1).toFixed(1)},${base} ${x(0).toFixed(1)},${base}" fill="${c}" opacity=".1"/>`;
      }
      g += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="${s.width || 2}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"${s.dash ? ' stroke-dasharray="4 4"' : ''}/>`;
      const last = pts[pts.length - 1].split(',');
      g += `<circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="${c}" stroke="#121215" stroke-width="2"/>`;
    });
    const leg = series.some(s => s.label) ? `<div class="legend">${series.map((s, k) => s.label ? `<span><i style="background:${s.color || PALETTE[k % PALETTE.length]}"></i>${s.label}</span>` : '').join('')}</div>` : '';
    return `<svg class="svgc" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Graphique')}">${g}</svg>${leg}`;
  }

  // Calibration : points (probabilité annoncée, fréquence réelle), taille selon le nombre d'issues.
  function calib(points, o = {}) {
    const S = 300, P = 34, T = 8;
    const x = v => P + v * (S - P - T), y = v => S - P + T - v * (S - P - T) - T;
    let g = '';
    for (const v of [0, .25, .5, .75, 1]) {
      g += `<line class="gx" x1="${x(0)}" x2="${x(1)}" y1="${y(v)}" y2="${y(v)}"/><text class="gt" x="${x(0) - 6}" y="${y(v) + 3}" text-anchor="end">${v * 100}</text>`;
      g += `<text class="gt" x="${x(v)}" y="${S - 12}" text-anchor="middle">${v * 100}</text>`;
    }
    g += `<line class="gdiag" x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}"/>`;
    const maxN = Math.max(1, ...points.map(p => p.n));
    const pts = points.slice().sort((a, b) => a.p - b.p);
    if (pts.length > 1) g += `<polyline class="gline" points="${pts.map(p => `${x(p.p).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')}"/>`;
    for (const p of pts) g += `<circle class="gdot" cx="${x(p.p).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${(3.5 + 5 * Math.sqrt(p.n / maxN)).toFixed(1)}"><title>Annoncé ${U.pct(p.p, 0)} · arrivé ${U.pct(p.y, 0)} · ${p.n} issues</title></circle>`;
    return `<svg class="svgc" viewBox="0 0 ${S} ${S}" style="max-width:${o.max || 340}px" role="img" aria-label="${esc(o.label || 'Calibration')}">${g}</svg>`;
  }

  // Anneau : parts = [{ v, color, label, txt }].
  function donut(parts, center = '') {
    const tot = parts.reduce((s, p) => s + p.v, 0) || 1, R = 15.9155;
    let off = 0, g = `<circle cx="21" cy="21" r="${R}" fill="none" stroke="#202026" stroke-width="5"/>`;
    for (const p of parts) {
      const d = (p.v / tot) * 100;
      g += `<circle cx="21" cy="21" r="${R}" fill="none" stroke="${p.color}" stroke-width="5" stroke-dasharray="${Math.max(0, d - 0.8).toFixed(2)} ${(100 - d + 0.8).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
      off += d;
    }
    return `<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="${esc(parts.map(p => `${p.label} ${p.txt}`).join(', '))}">${g}</svg>
      <div class="dk">${center}${parts.map(p => `<div><i style="background:${p.color}"></i><span>${p.label}</span><b>${p.txt}</b></div>`).join('')}</div></div>`;
  }

  // Barres verticales en HTML (le texte garde sa taille quelle que soit la largeur) : items = [{ label, v, on, txt }].
  function bars(items, o = {}) {
    const max = Math.max(...items.map(i => i.v), 1e-9);
    return `<div class="vbars" style="--h:${o.h || 150}px" role="img" aria-label="${esc(o.label || 'Graphique')}">${items.map(it =>
      `<div><b>${esc(it.txt || '')}</b><i class="${it.on ? 'on' : ''}" style="height:${Math.max(2, (it.v / max) * 100)}%"></i><span>${esc(it.label)}</span></div>`).join('')}</div>`;
  }

  return { lines, calib, donut, bars, ticks, PALETTE };
})();
