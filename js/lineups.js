// Compositions officielles du foot, lues par le navigateur sur ESPN (publiées environ 1 h avant le coup d'envoi).
// Sert à afficher les onze de départ et à signaler un buteur remplaçant ou absent de la feuille de match.
App.lineups = (() => {
  const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
  const SOCCER = { fr1: 'fra.1', en1: 'eng.1', es1: 'esp.1', it1: 'ita.1', de1: 'ger.1', cl: 'uefa.champions', en2: 'eng.2', nl1: 'ned.1', pt1: 'por.1' };
  const cache = {}, busy = {};
  const ymd = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };
  const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

  // Fenêtre utile : de 90 min avant le coup d'envoi à la fin du match.
  const inWindow = (m, now) => App.sport().id === 'football' && SOCCER[m.league] && m.status !== 'off' && m.kickoff - 90 * 60e3 <= now && now - m.kickoff < 3 * 3600e3;

  function side(r) {
    const ps = (r.roster || []).map(p => ({ n: p.athlete && p.athlete.displayName, pos: p.position && p.position.abbreviation, j: p.jersey, xi: !!p.starter }));
    return { formation: r.formation || '', xi: ps.filter(p => p.xi), bench: ps.filter(p => !p.xi) };
  }

  async function load(m) {
    const P = App.sport().provider, LS = App.liveScores;
    const r = await fetch(`${BASE}${SOCCER[m.league]}/scoreboard?dates=${ymd(m.kickoff)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const evs = (await r.json()).events || [];
    const H = P.team(m.home), A = P.team(m.away);
    const ts = (T, t) => Math.max(LS.sim(T.name, t.displayName), LS.sim(T.full || '', t.displayName), LS.sim(T.name, t.shortDisplayName));
    let best = null;
    for (const e of evs) {
      const c = e.competitions && e.competitions[0];
      if (!c || Math.abs(Date.parse(e.date) - m.kickoff) > 90 * 60e3) continue;
      const h = c.competitors.find(x => x.homeAway === 'home'), a = c.competitors.find(x => x.homeAway === 'away');
      const s = Math.min(ts(H, h.team), ts(A, a.team));
      if (s >= 0.5 && (!best || s > best.s)) best = { s, id: e.id };
    }
    if (!best) return null;
    const q = await fetch(`${BASE}${SOCCER[m.league]}/summary?event=${best.id}`, { cache: 'no-store' });
    if (!q.ok) throw new Error(q.status);
    const d = await q.json();
    const ro = d.rosters || [];
    const h = ro.find(x => x.homeAway === 'home'), a = ro.find(x => x.homeAway === 'away');
    if (!h || !a || !(h.roster || []).some(p => p.starter)) return null; // pas encore publiées
    return { home: side(h), away: side(a) };
  }

  // Compositions du match si déjà chargées ; sinon lance le chargement (au plus toutes les 4 min) et redessine la page.
  function get(m) {
    const now = Date.now(), c = cache[m.id];
    if (!inWindow(m, now)) return c && c.data || null;
    if (!busy[m.id] && (!c || (!c.data && now - c.at > 4 * 60e3) || (c.data && now - c.at > 20 * 60e3))) {
      busy[m.id] = true;
      load(m).then(data => {
        const had = c && c.data;
        cache[m.id] = { at: Date.now(), data: data || (had || null) };
        if (data && !had) { const r = (location.hash || '').split(/[/?]/); if (r.includes(m.id)) App.render(); }
      }).catch(() => { cache[m.id] = { at: Date.now(), data: c && c.data || null }; }).finally(() => { busy[m.id] = false; });
    }
    return c && c.data || null;
  }

  // Statut d'un joueur dans les compositions : 'xi', 'banc', 'absent' (pas sur la feuille), ou null si inconnu.
  function status(lu, s, name) {
    if (!lu) return null;
    const t = lu[s === 'a' || s === 'away' ? 'away' : 'home'];
    const same = App.spots && App.spots.samePlayer ? App.spots.samePlayer : (a, b) => strip(a) === strip(b);
    const ln = x => strip(x).split(' ').pop();
    const f = list => list.find(p => same(p.n, name)) || list.find(p => ln(p.n) === ln(name) && strip(p.n)[0] === strip(name)[0]);
    return f(t.xi) ? 'xi' : f(t.bench) ? 'banc' : 'absent';
  }
  const TAG = { xi: '<span class="lu-tag xi">✓ titulaire</span>', banc: '<span class="lu-tag bn">⚠ remplaçant</span>', absent: '<span class="lu-tag ab">✕ pas sur la feuille</span>' };
  const tag = st => TAG[st] || '';

  function block(m, H, A) {
    const lu = get(m);
    const st = App.sport().provider.status(m, Date.now()).s;
    if (!lu) {
      if (!inWindow(m, Date.now()) || st !== 'upcoming') return '';
      return `<section class="card pad lu lu-wait"><div class="sim-head"><h3>Compositions officielles</h3><span class="tag">ESPN</span></div>
        <p class="mute small">Pas encore publiées : elles arrivent en général 1 h avant le coup d'envoi. La page se met à jour toute seule.</p></section>`;
    }
    const esc = App.util.esc;
    const col = (T, s, t) => `<div class="lu-col ${s}"><div class="scl-h">${App.views.h.badge(T)}<span>${esc(T.name)}</span>${t.formation ? `<b class="lu-f">${esc(t.formation)}</b>` : ''}</div>
      <ol class="lu-xi">${t.xi.map(p => `<li><i>${esc(p.j || '')}</i><span>${esc(p.n)}</span><small>${esc(p.pos || '')}</small></li>`).join('')}</ol>
      ${t.bench.length ? `<p class="lu-bn"><b>Banc :</b> ${t.bench.map(p => esc(p.n)).join(', ')}</p>` : ''}</div>`;
    return `<section class="card pad lu"><div class="sim-head"><h3>Compositions officielles</h3><span class="tag live-tag">✓ publiées · ESPN</span></div>
      <div class="lu-grid">${col(H, 'h', lu.home)}${col(A, 'a', lu.away)}</div></section>`;
  }

  return { get, status, tag, block };
})();
