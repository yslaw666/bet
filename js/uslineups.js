// Compositions NHL et NBA, lues par le navigateur sur ESPN.
// Hockey : gardiens annoncés + blessés (connus la veille). NBA : blessés, puis les cinq de départ dès qu'ils sont publiés.
// Sert aussi à écarter un joueur absent des pointeurs conseillés.
App.usLineups = (() => {
  const BASE = 'https://site.api.espn.com/apis/site/v2/sports/';
  const PATH = { hockey: 'hockey/nhl', basket: 'basketball/nba' };
  const cache = {}, busy = {};
  const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const STATUS = { 'out': ['Absent', 'ab'], 'injured reserve': ['Blessé (longue durée)', 'ab'], 'suspension': ['Suspendu', 'ab'], 'day to day': ['Incertain', 'bn'], 'questionable': ['Incertain', 'bn'], 'doubtful': ['Douteux', 'bn'], 'probable': ['Probable', 'xi'] };
  const PART = { ankle: 'cheville', knee: 'genou', hamstring: 'ischio-jambiers', groin: 'aine', back: 'dos', shoulder: 'épaule', foot: 'pied', hand: 'main', wrist: 'poignet', hip: 'hanche', calf: 'mollet', concussion: 'commotion', illness: 'maladie', head: 'tête', upper: 'haut du corps', lower: 'bas du corps', 'upper body': 'haut du corps', 'lower body': 'bas du corps', thumb: 'pouce', finger: 'doigt', achilles: 'tendon d\'Achille', elbow: 'coude', rest: 'repos', personal: 'raison personnelle', neck: 'cou', abdomen: 'abdomen', quadriceps: 'quadriceps', toe: 'orteil', face: 'visage', ribs: 'côtes', oblique: 'oblique', shin: 'tibia', leg: 'jambe', eye: 'œil', heel: 'talon', undisclosed: 'non communiqué', 'not injury related': 'hors blessure' };

  const sid = () => App.sport().id;
  const eventId = m => (PATH[sid()] && (sid() === 'hockey' ? /^k\d+$/ : /^n\d+$/).test(m.id)) ? m.id.slice(1) : null;
  // Utile de la veille du match à la fin du match.
  const useful = (m, now) => eventId(m) && m.status !== 'off' && m.kickoff - 36 * 3600e3 <= now && now - m.kickoff < 4 * 3600e3;

  function injuries(list) {
    return (list || []).map(i => {
      const st = STATUS[strip(i.status)] || [i.status || 'Incertain', 'bn'];
      const t = i.details && (i.details.type || i.details.location);
      return { n: i.athlete && i.athlete.displayName, st: st[0], c: st[1], part: t ? (PART[strip(t)] || t) : '' };
    }).filter(x => x.n);
  }

  async function load(m) {
    const r = await fetch(`${BASE}${PATH[sid()]}/summary?event=${eventId(m)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    const comp = d.header && d.header.competitions && d.header.competitions[0];
    const homeId = comp && (comp.competitors.find(c => c.homeAway === 'home') || {}).id;
    const out = { h: { inj: [], gk: [], five: [] }, a: { inj: [], gk: [], five: [] } };
    const sideOf = teamId => (String(teamId) === String(homeId) ? 'h' : 'a');
    for (const t of d.injuries || []) out[sideOf(t.team && t.team.id)].inj = injuries(t.injuries);
    if (d.goalies) for (const k of ['homeTeam', 'awayTeam']) {
      const g = d.goalies[k]; if (!g) continue;
      out[sideOf(g.teamId)].gk = (g.athletes || []).map(a => {
        const st = Object.fromEntries((a.statistics || []).map(s => [s.abbreviation, s.displayValue]));
        return { n: a.displayName, pid: a.id, gaa: st.GAA, sv: st['SV%'], gp: st.GP };
      });
    }
    for (const p of (d.boxscore && d.boxscore.players) || []) {
      const ath = (p.statistics && p.statistics[0] && p.statistics[0].athletes) || [];
      out[sideOf(p.team && p.team.id)].five = ath.filter(a => a.starter).map(a => ({ n: a.athlete.displayName, pid: a.athlete.id, pos: a.athlete.position && a.athlete.position.abbreviation }));
    }
    return out;
  }

  function get(m, now = Date.now()) {
    if (!useful(m, now)) return null;
    const c = cache[m.id];
    const ttl = m.kickoff - now < 2 * 3600e3 ? 4 * 60e3 : 20 * 60e3;
    if ((!c || now - c.at > ttl) && !busy[m.id]) {
      busy[m.id] = true;
      const had = !!(c && c.data);
      load(m).then(data => { cache[m.id] = { at: Date.now(), data }; if (!had) { const r = (location.hash || '').split(/[/?]/); if (r.includes(m.id)) App.render(); } })
        .catch(() => { cache[m.id] = { at: Date.now(), data: c && c.data }; })
        .finally(() => { busy[m.id] = false; });
    }
    return c && c.data;
  }

  // Joueur signalé absent (pas « incertain ») : on ne le conseille pas.
  function out(m, name, side) {
    const d = get(m); if (!d) return false;
    const same = (a, b) => (App.spots ? App.spots.samePlayer(a, b) : strip(a) === strip(b));
    return (side ? [d[side]] : [d.h, d.a]).some(x => x.inj.some(p => p.c === 'ab' && same(p.n, name)));
  }
  function tag(m, name, side) {
    const d = get(m); if (!d) return '';
    const same = (a, b) => (App.spots ? App.spots.samePlayer(a, b) : strip(a) === strip(b));
    const p = (side ? [d[side]] : [d.h, d.a]).flatMap(x => x.inj).find(x => same(x.n, name));
    return p ? `<span class="lu-tag ${p.c}">${p.c === 'ab' ? '✕' : '⚠'} ${App.util.esc(p.st)}</span>` : '';
  }

  function block(m, H, A) {
    const now = Date.now();
    if (!eventId(m)) return '';
    const d = get(m, now);
    const ex = App.util.esc, badge = App.views.h.badge;
    const hk = sid() === 'hockey';
    if (!d) return useful(m, now) ? `<section class="card pad lu"><div class="sim-head"><h3>${hk ? 'Gardiens et absents' : 'Compositions et absents'}</h3><span class="tag">ESPN</span></div><p class="mute small">Chargement…</p></section>` : '';
    const injL = l => l.length ? `<ul class="inj-l">${l.map(p => `<li><span>${ex(p.n)}</span><span class="lu-tag ${p.c}">${ex(p.st)}${p.part ? ' · ' + ex(p.part) : ''}</span></li>`).join('')}</ul>` : '<p class="mute small">Aucun absent signalé.</p>';
    const col = (T, s, x) => {
      const gk = hk && x.gk.length ? `<p class="lu-gk"><span class="mute small">Gardien annoncé</span><b>${ex(x.gk[0].n)}</b><small>${[x.gk[0].sv && `${x.gk[0].sv} d'arrêts`, x.gk[0].gaa && `${x.gk[0].gaa} buts encaissés/match`].filter(Boolean).join(' · ')}</small>${x.gk[1] ? `<small class="mute">remplaçant : ${ex(x.gk[1].n)}</small>` : ''}</p>` : '';
      const five = !hk && x.five.length ? `<ul class="lu-xi">${x.five.map(p => `<li><i>${ex(p.pos || '')}</i><span>${ex(p.n)}</span><small>titulaire</small></li>`).join('')}</ul>` : '';
      return `<div class="lu-col ${s}"><div class="scl-h">${badge(T)}<span>${ex(T.name)}</span><b class="lu-f">${x.five.length ? 'cinq de départ' : `${x.inj.length} absent${x.inj.length > 1 ? 's' : ''}`}</b></div>${gk}${five}${injL(x.inj)}</div>`;
    };
    const note = hk ? 'Gardien annoncé par ESPN, confirmé à l\'échauffement. Un joueur « Absent » est retiré des pointeurs conseillés.'
      : (d.h.five.length ? 'Cinq de départ officiels.' : 'Les cinq de départ sont publiés juste avant l\'entre-deux.');
    return `<section class="card pad lu"><div class="sim-head"><h3>${hk ? 'Gardiens et absents' : (d.h.five.length ? 'Compositions' : 'Absents')}</h3><span class="tag">ESPN</span></div>
      <div class="lu-grid">${col(H, 'h', d.h)}${col(A, 'a', d.a)}</div><p class="sp-note">${note}</p></section>`;
  }

  return { get, out, tag, block };
})();
