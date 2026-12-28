// Graphiques sans bibliothèque : courbes (avec réticule), calibration, barre segmentée, jauges, colonnes,
// barres classées, « annoncé / réel », vue en tableau. Une seule infobulle pour tout le site :
// tout élément [data-tip="valeur|libellé"] l'affiche au survol et au clavier.
App.charts = (() => {
  const U = App.util, esc = U.esc;
  // Séries : ordre fixe (bleu, orange, turquoise, jaune, magenta, vert, violet, rouge), validé sur le fond des cartes.
  const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  const COL = { home: '#338ced', away: '#e76624', draw: '#4a5060', get volt() { try { return getComputedStyle(document.body).getPropertyValue('--volt').trim() || '#d2ff3c'; } catch (e) { return '#d2ff3c'; } }, ink3: '#7d8394', surf: '#0f1117' };
  const f1 = n => (Math.round(n * 10) / 10).toString().replace('.', ',');
  const FMT = { pct: v => `${Math.round(v)} %`, int: v => String(Math.round(v)), f1 };

  // ---------- Infobulle ----------
  let tipEl = null, tipOn = null;
  function tipBox() {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }
    return tipEl;
  }
  function place(x, y) {
    const t = tipBox(), r = t.getBoundingClientRect();
    let left = x + 14, top = y - r.height - 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (left < 8) left = 8;
    if (top < 8) top = y + 20;
    t.style.left = `${Math.round(left)}px`;
    t.style.top = `${Math.round(top)}px`;
  }
  // Le texte vient des données : on le pose avec textContent, jamais en HTML.
  function fill(build) {
    const t = tipBox();
    t.textContent = '';
    build(t);
    t.classList.add('show');
  }
  function simpleTip(el) {
    const [v, l] = String(el.dataset.tip).split('|');
    fill(t => {
      const b = document.createElement('b'); b.textContent = v; t.appendChild(b);
      if (l) t.appendChild(document.createTextNode(l));
    });
  }
  function hide() { if (tipEl) tipEl.classList.remove('show'); tipOn = null; hideCross(); }

  // Réticule des courbes : la ligne verticale suit le pointeur et se cale sur le match le plus proche.
  let crossSvg = null;
  function hideCross() {
    if (crossSvg) { const l = crossSvg.querySelector('.gcx'); if (l) l.style.visibility = 'hidden'; crossSvg = null; }
  }
  function crossAt(svg, clientX, clientY) {
    let d;
    try { d = JSON.parse(svg.dataset.lc); } catch (e) { return; }
    const r = svg.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * d.W;
    const i = Math.max(0, Math.min(d.n - 1, Math.round(((sx - d.L) / (d.W - d.L - d.R)) * (d.n - 1))));
    const x = d.L + (d.n > 1 ? i / (d.n - 1) : 0.5) * (d.W - d.L - d.R);
    const l = svg.querySelector('.gcx');
    if (l) { l.setAttribute('x1', x); l.setAttribute('x2', x); l.style.visibility = 'visible'; }
    crossSvg = svg;
    const fmt = FMT[d.f] || f1;
    fill(t => {
      const b = document.createElement('b');
      b.textContent = d.x ? `${d.x} ${i + (d.x0 || 0)}` : `${i + 1}`;
      t.appendChild(b);
      for (const s of d.s) {
        const v = s.p[i];
        if (v == null) continue;
        const row = document.createElement('div'); row.className = 'tr';
        const k = document.createElement('i'); k.style.background = s.c;
        const n = document.createElement('span'); n.textContent = s.l;
        const vb = document.createElement('b'); vb.textContent = fmt(v);
        row.append(k, n, vb);
        t.appendChild(row);
      }
    });
    place(clientX, clientY);
  }

  document.addEventListener('pointermove', e => {
    const svg = e.target.closest && e.target.closest('svg[data-lc]');
    if (svg) { tipOn = svg; crossAt(svg, e.clientX, e.clientY); return; }
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el) {
      if (tipOn !== el) { tipOn = el; hideCross(); simpleTip(el); }
      place(e.clientX, e.clientY);
    } else if (tipOn) hide();
  }, { passive: true });
  document.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', e => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el) return;
    tipOn = el; simpleTip(el);
    const r = el.getBoundingClientRect();
    place(r.left + r.width / 2, r.top);
  });
  document.addEventListener('focusout', hide);
  window.addEventListener('scroll', () => { if (tipOn) hide(); }, { passive: true });

  // ---------- Courbes ----------
  // Graduations « rondes » entre lo et hi.
  function ticks(lo, hi, n = 5) {
    const span = hi - lo || 1;
    const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }

  // series = [{ pts: [y0, y1, …], color, label, width }], x = indice.
  // o : { h, yfmt, fmt ('pct' | 'int' | 'f1', pour l'infobulle), zero, ref: { v, label }, xlabels: [[i, texte]],
  //       area (remplit sous la 1re courbe), xname (« Match » → infobulle « Match 12 »), x0 (décalage du numéro) }
  function lines(series, o = {}) {
    const vw = window.innerWidth || 800;
    const W = Math.round(Math.min(1080, Math.max(320, (o.half && vw > 900 ? vw / 2 - 80 : vw - 90))));
    const H = o.h || 200, L = 40, R = o.ref ? 18 : 14, T = 14, B = 26;
    const all = series.flatMap(s => s.pts.filter(v => v != null));
    if (!all.length) return '';
    let lo = Math.min(...all, o.zero ?? Infinity, o.ref ? o.ref.v : Infinity), hi = Math.max(...all, o.zero ?? -Infinity, o.ref ? o.ref.v : -Infinity);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const n = Math.max(...series.map(s => s.pts.length));
    const x = i => L + (n > 1 ? i / (n - 1) : 0.5) * (W - L - R);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const yf = o.yfmt || f1;
    const tk = ticks(lo, hi, 4);
    let g = tk.map((v, k) => `<line class="${k === 0 ? 'gbase' : 'gx'}" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="gt" x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(yf(v))}</text>`).join('');
    if (o.zero != null) g += `<line class="gdiag" x1="${L}" x2="${W - R}" y1="${y(o.zero)}" y2="${y(o.zero)}"/>`;
    for (const [i, t] of o.xlabels || []) g += `<text class="gt" x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i >= n - 1 ? 'end' : 'middle'}">${esc(t)}</text>`;
    let marks = '';
    series.forEach((s, k) => {
      const c = s.color || PALETTE[k % PALETTE.length];
      const pts = s.pts.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
      if (!pts.length) return;
      if (o.area && k === 0) {
        const base = y(o.zero ?? lo);
        g += `<polygon points="${pts.join(' ')} ${x(s.pts.length - 1).toFixed(1)},${base.toFixed(1)} ${x(0).toFixed(1)},${base.toFixed(1)}" fill="${c}" opacity=".1"/>`;
      }
      g += `<polyline points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="${s.width || 2}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"${s.dash ? ' stroke-dasharray="6 4"' : ''}/>`;
      const last = pts[pts.length - 1].split(',');
      marks += `<circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="${c}" stroke="${COL.surf}" stroke-width="2"/>`;
    });
    // Ligne de référence (moyenne, objectif) : tiretée, sous les courbes, avec son nom et sa valeur au bout.
    if (o.ref) {
      g = g.replace(/(<polyline)/, `<line class="gdiag" x1="${L}" x2="${W - R}" y1="${y(o.ref.v).toFixed(1)}" y2="${y(o.ref.v).toFixed(1)}"/>$1`);
      if (!o.legend) g += `<text class="gref" x="${W - R}" y="${(y(o.ref.v) - 7).toFixed(1)}" text-anchor="end">${esc(o.ref.label)}</text>`;
    }
    const data = { W, L, R, n, f: o.fmt || '', x: o.xname || '', x0: o.x0 || 0,
      s: series.map((s, k) => ({ l: String(s.tipLabel || s.label || '').replace(/<[^>]*>/g, ''), c: s.color || PALETTE[k % PALETTE.length], p: s.pts.map(v => (v == null ? null : Math.round(v * 100) / 100)) })) };
    const leg = series.length > 1 || o.legend ? `<div class="legend">${series.map((s, k) => s.label ? `<span><i style="background:${s.color || PALETTE[k % PALETTE.length]}"></i>${s.label}</span>` : '').join('')}${o.ref ? `<span><i style="background:repeating-linear-gradient(90deg,${COL.ink3} 0 5px,transparent 5px 8px)"></i>${esc(o.ref.label)}</span>` : ''}</div>` : '';
    return `<svg class="svgc" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Graphique')}" data-lc="${esc(JSON.stringify(data))}">${g}<line class="gcx" x1="0" x2="0" y1="${T}" y2="${H - B}" style="visibility:hidden"/>${marks}<rect class="ghit" x="${L}" y="0" width="${W - L - R}" height="${H}"/></svg>${leg}`;
  }

  // Calibration : points (probabilité annoncée, fréquence réelle), taille selon le nombre d'issues.
  function calib(points, o = {}) {
    const S = 300, P = 38, T = 10;
    const x = v => P + v * (S - P - T), y = v => S - P - v * (S - P - T);
    let g = '';
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      g += `<line class="${v ? 'gx' : 'gbase'}" x1="${x(0)}" x2="${x(1)}" y1="${y(v)}" y2="${y(v)}"/><text class="gt" x="${x(0) - 7}" y="${y(v) + 4}" text-anchor="end">${v * 100}</text>`;
      g += `<text class="gt" x="${x(v)}" y="${S - 16}" text-anchor="middle">${v * 100}</text>`;
    }
    g += `<text class="gt" x="${x(1)}" y="${S - 2}" text-anchor="end">annoncé (%) →</text>`;
    g += `<line class="gdiag" x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}"/>`;
    const maxN = Math.max(1, ...points.map(p => p.n));
    const pts = points.slice().sort((a, b) => a.p - b.p);
    if (pts.length > 1) g += `<polyline class="gline" points="${pts.map(p => `${x(p.p).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')}"/>`;
    for (const p of pts) {
      const r = 4 + 5 * Math.sqrt(p.n / maxN);
      g += `<circle class="gdot" cx="${x(p.p).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${r.toFixed(1)}"/>`;
      g += `<circle class="ghit" cx="${x(p.p).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${Math.max(12, r + 6).toFixed(1)}" data-tip="${esc(`Arrivé ${U.pct(p.y, 0)}`)}|${esc(`annoncé ${U.pct(p.p, 0)} · ${p.n} issues`)}"/>`;
    }
    return `<svg class="svgc" viewBox="0 0 ${S} ${S}" style="max-width:${o.max || 340}px;margin:0 auto" role="img" aria-label="${esc(o.label || 'Calibration')}">${g}</svg>`;
  }

  // ---------- Barres et jauges (HTML : le texte garde sa taille) ----------
  // Barre segmentée : parts = [{ v, cls ('s-h' bleu, 's-x' gris, 's-a' orange, 's-v' volt…), label, txt }].
  // o : { big, thin, min (part minimale pour écrire le chiffre dedans), focus (blocs atteignables au clavier), aria }
  function split(parts, o = {}) {
    const ok = parts.filter(p => p.v > 0);
    const tot = ok.reduce((s, p) => s + p.v, 0) || 1;
    const min = o.min ?? 0.13;
    const items = ok.map((p, i) => {
      const share = p.v / tot;
      const pos = i === 0 ? '' : i === ok.length - 1 ? ' r' : ' c';
      return `<i class="${p.cls}${pos}" style="flex:${share.toFixed(4)} 1 0" data-tip="${esc(p.txt)}|${esc(p.label)}"${o.focus ? ' tabindex="0"' : ''}>${!o.thin && share >= min ? `<b>${esc(p.txt)}</b>` : ''}</i>`;
    });
    return `<div class="split${o.big ? ' big' : ''}${o.thin ? ' thin' : ''}" role="img" aria-label="${esc(o.aria || ok.map(p => `${p.label} ${p.txt}`).join(', '))}">${items.join('')}</div>`;
  }
  // Légende d'une barre segmentée (petits carrés + noms, dans l'ordre des blocs).
  function splitKey(parts) {
    return `<div class="split-k">${parts.map(p => `<span><i class="${p.cls}"></i>${esc(p.label)}</span>`).join('')}</div>`;
  }
  // Jauge : v entre 0 et 1. o : { cls ('h' bleu, 'a' orange, '' volt), big, label }
  function meter(v, o = {}) {
    const w = Math.max(0, Math.min(1, v || 0)) * 100;
    return `<div class="meter${o.cls ? ' ' + o.cls : ''}${o.big ? ' big' : ''}" role="img" aria-label="${esc(o.label || U.pct(v, 0))}"><i style="width:${w.toFixed(1)}%"></i></div>`;
  }
  // Liste de jauges : rows = [{ label, sub, v, txt, cls, extra: [texte…] }]
  function meters(rows, o = {}) {
    return `<div class="mlist${o.c4 ? ' c4' : o.c3 ? ' c3' : ''}">${rows.map(r => `<div><span>${r.label}${r.sub ? `<small>${r.sub}</small>` : ''}</span>${meter(r.v, { cls: r.cls, label: `${String(r.label).replace(/<[^>]*>/g, '')} ${r.txt}` })}<b${r.best ? ' class="best"' : ''}>${r.txt}</b>${(r.extra || []).map(t => `<em>${t}</em>`).join('')}</div>`).join('')}</div>`;
  }
  // Colonnes verticales : items = [{ label, v, txt, on, tip, cls ('h' bleu, 'a' orange, 'x' gris ; volt sinon) }].
  // Seul le pic est écrit ; les autres au survol. Dans un graphique étroit, « 16–20 » devient « 16 » (le détail reste au survol).
  const colLabel = it => {
    const sh = it.short != null ? String(it.short) : String(it.label).replace(/^(\d+)–\d+$/, '$1');
    return sh === String(it.label) ? esc(it.label) : `<em class="l">${esc(it.label)}</em><em class="s">${esc(sh)}</em>`;
  };
  function cols(items, o = {}) {
    const max = Math.max(...items.map(i => i.v), 1e-9);
    const peak = items.findIndex(i => i.v === max);
    return `<div class="cols" style="--h:${o.h || 140}px" role="img" aria-label="${esc(o.label || 'Graphique')}">${items.map((it, k) =>
      `<div class="${[k === peak ? 'lab on' : '', it.on ? 'on' : '', it.cls ? 'c-' + it.cls : ''].filter(Boolean).join(' ')}" data-tip="${esc(it.txt || '')}|${esc(it.tip || it.label)}" tabindex="0"><b>${esc(it.txt || '')}</b><i style="height:${Math.max(1.5, (it.v / max) * 100).toFixed(1)}%"></i><hr><span>${colLabel(it)}</span></div>`).join('')}</div>`;
  }
  // Barres horizontales : items = [{ label (HTML permis), v, txt, cls ('h' | 'a' | 'dim'), tip }], déjà triées.
  function hbars(items, o = {}) {
    const max = o.max || Math.max(...items.map(i => i.v), 1e-9);
    return `<div class="hbars">${items.map(it => `<div class="hrow${o.wide ? ' wide' : ''}${o.xl ? ' xl' : ''}${it.cls ? ' ' + it.cls : ''}"${it.tip ? ` data-tip="${esc(it.tip)}"` : ''}><span>${it.label}</span><i><u style="width:${Math.max(0.5, (it.v / max) * 100).toFixed(1)}%"></u></i><b>${esc(it.txt)}</b></div>`).join('')}</div>`;
  }
  // « Annoncé → réel » : rows = [{ label, sub, a, b, atxt, btxt }] ; échelle [lo, hi] (0..1).
  function dumbbell(rows, o = {}) {
    const lo = o.lo ?? 0, hi = o.hi ?? 1;
    const pos = v => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
    return `<div class="db">${rows.map(r => {
      const a = pos(r.a), b = pos(r.b);
      return `<div><span class="dbn">${r.label}${r.sub ? `<small>${r.sub}</small>` : ''}</span>
        <span class="dbt" role="img" aria-label="${esc(`${String(r.label).replace(/<[^>]*>/g, '')} : ${o.an || 'annoncé'} ${r.atxt}, ${o.re || 'réel'} ${r.btxt}`)}"><u style="left:${Math.min(a, b).toFixed(1)}%;width:${Math.abs(b - a).toFixed(1)}%"></u>
          <i class="p" style="left:${a.toFixed(1)}%" data-tip="${esc(r.atxt)}|${esc(o.an || 'annoncé')}"></i><i class="y" style="left:${b.toFixed(1)}%" data-tip="${esc(r.btxt)}|${esc(o.re || 'réel')}"></i></span>
        <span class="dbv">${esc(r.btxt)}<small>${esc(o.vs ? 'vs' : o.an || 'annoncé')} ${esc(r.atxt)}</small></span></div>`;
    }).join('')}</div><div class="db-k"><span><i style="background:${COL.ink3}"></i>${esc(o.an ? o.an[0].toUpperCase() + o.an.slice(1) : 'Annoncé')}</span><span><i style="background:${COL.volt}"></i>${esc(o.re ? o.re[0].toUpperCase() + o.re.slice(1) : 'Réel')}</span></div>`;
  }
  // Carte de chaleur : 7 paliers d'une seule teinte (vert sombre → volt), classes q1 à q7 (couleurs dans le CSS).
  // share = valeur / maximum. Texte clair sur les paliers 1 à 3, foncé de 4 à 7 (contraste ≥ 4,8 partout).
  function heat(share) {
    const n = 1 + Math.round(6 * Math.sqrt(Math.max(0, Math.min(1, share || 0))));
    return { n, cls: `q${n}${n >= 4 ? ' hi' : ''}` };
  }
  // Vue en tableau, repliée sous un graphique : head = [titres], rows = [[cellules]].
  function tv(head, rows, label = 'Chiffres') {
    return `<details class="tv"><summary>${esc(label)}</summary><div class="scroll"><table class="tbl small"><thead><tr>${head.map((h, i) => `<th${i ? ' class="r"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ''}>${esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
  }
  // Échantillon régulier d'une longue série (pour la vue en tableau).
  function sample(n, max = 12) {
    if (n <= max) return Array.from({ length: n }, (_, i) => i);
    const out = [];
    for (let k = 0; k < max; k++) out.push(Math.round((k / (max - 1)) * (n - 1)));
    return [...new Set(out)];
  }

  // Anciennes formes, gardées pour les pages qui s'en servent encore.
  function donut(parts, center = '') {
    const tot = parts.reduce((s, p) => s + p.v, 0) || 1, R = 15.9155;
    let off = 0, g = `<circle cx="21" cy="21" r="${R}" fill="none" stroke="#1e222d" stroke-width="5"/>`;
    for (const p of parts) {
      const d = (p.v / tot) * 100;
      g += `<circle cx="21" cy="21" r="${R}" fill="none" stroke="${p.color}" stroke-width="5" stroke-dasharray="${Math.max(0, d - 0.8).toFixed(2)} ${(100 - d + 0.8).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
      off += d;
    }
    return `<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="${esc(parts.map(p => `${p.label} ${p.txt}`).join(', '))}">${g}</svg>
      <div class="dk">${center}${parts.map(p => `<div><i style="background:${p.color}"></i><span>${p.label}</span><b>${p.txt}</b></div>`).join('')}</div></div>`;
  }
  function bars(items, o = {}) {
    return cols(items.map(i => ({ label: i.label, v: i.v, txt: i.txt, on: i.on })), o);
  }

  return { lines, calib, split, splitKey, meter, meters, cols, hbars, dumbbell, heat, tv, sample, donut, bars, ticks, PALETTE, COL };
})();
