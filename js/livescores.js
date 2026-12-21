// Scores en direct, lus par le navigateur sur ESPN chaque minute.
// Les données du site ne sont mises à jour qu'environ toutes les 30 minutes (GitHub retarde les tâches programmées) :
// pendant les matchs, on complète donc score, minute et statut directement depuis ESPN, qui autorise ces appels.
App.liveScores = (() => {
  const BASE = 'https://site.api.espn.com/apis/site/v2/sports/';
  const EVERY = 60e3;
  // Compétitions du site -> compétitions ESPN.
  const SOCCER = { fr1: 'fra.1', en1: 'eng.1', es1: 'esp.1', it1: 'ita.1', de1: 'ger.1', cl: 'uefa.champions', en2: 'eng.2', nl1: 'ned.1', pt1: 'por.1' };
  const RUGBY = { top14: 270559, prem: 267979, urc: 270557, ecc: 271937, chal: 272073, '6n': 180659 };
  const state = { at: 0, busy: false, n: 0 };

  // Noms anglais d'ESPN -> noms locaux.
  const ALIAS = { cologne: 'koln', munich: 'munchen', 'inter milan': 'inter', 'ac milan': 'milan', 'atletico madrid': 'atletico', 'paris saint germain': 'psg',
    'paris saint-germain': 'psg', 'sporting cp': 'sporting', 'nuremberg': 'nurnberg', 'hanover': 'hannover', seville: 'sevilla', turin: 'torino' };
  const alias = s => { let x = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); for (const [a, b] of Object.entries(ALIAS)) x = x.replace(a, b); return x; };
  const norm = s => alias(s)
    .replace(/\b(fc|cf|afc|ac|sc|ssc|as|rc|cd|ud|sd|rcd|vfb|vfl|tsg|bv|fk|sv|1\.|club|calcio|de|the)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const sim = (a, b) => {
    const x = norm(a), y = norm(b);
    if (!x || !y) return 0;
    if (x === y || x.includes(y) || y.includes(x)) return 1;
    const A = new Set(x.split(' ')), B = new Set(y.split(' '));
    const inter = [...A].filter(t => B.has(t) && t.length > 2).length;
    return inter / Math.max(A.size, B.size);
  };
  const teamSim = (T, espnTeam) => Math.max(sim(T.name, espnTeam.displayName), sim(T.full || '', espnTeam.displayName), sim(T.name, espnTeam.shortDisplayName));

  const ymd = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };

  // Matchs à surveiller : commencés depuis moins de 3 h (ou qui commencent dans 10 min) et pas encore terminés dans les données.
  function watched(P, now) {
    return P.matches().filter(m => m.status !== 'ft' && m.status !== 'off' && m.kickoff - 10 * 60e3 <= now && now - m.kickoff < 3 * 3600e3);
  }

  function read(e) {
    const c = e.competitions && e.competitions[0];
    if (!c) return null;
    const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
    if (!H || !A) return null;
    const t = e.status && e.status.type || {};
    const st = t.state === 'post' ? (/postpon|cancel|abandon/i.test(t.name) ? 'off' : 'ft') : t.state === 'in' ? (/HALF/i.test(t.name) ? 'ht' : 'live') : 'upcoming';
    return { id: String(e.id), date: Date.parse(e.date), H, A, st, fh: Number(H.score), fa: Number(A.score), minute: parseInt(e.status.displayClock, 10) || null };
  }

  async function events(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const b = await r.json();
    return (b.events || []).map(read).filter(Boolean);
  }

  // Applique un résultat ESPN à un match du site. Renvoie true si quelque chose a changé.
  function apply(m, x) {
    if (x.st === 'upcoming') return false;
    const before = `${m.status}|${m.fh}|${m.fa}|${m.minute}`;
    m.status = x.st;
    if (x.st !== 'off' && Number.isFinite(x.fh) && Number.isFinite(x.fa)) {
      m.fh = x.fh; m.fa = x.fa;
      if (m.goals && x.st !== 'ft') delete m.goals; // buts minute par minute pas à jour : on garde le score ESPN
    }
    if (x.minute) m.minute = x.minute;
    m.liveSrc = 'espn';
    return before !== `${m.status}|${m.fh}|${m.fa}|${m.minute}`;
  }

  async function tick() {
    if (state.busy || document.hidden) return;
    const S = App.sport(), P = S.provider;
    if (!P || P.demo) return;
    const now = Date.now();
    const list = watched(P, now);
    if (!list.length) return;
    state.busy = true;
    let changed = false;
    try {
      const byLeague = {};
      for (const m of list) (byLeague[m.league] || (byLeague[m.league] = [])).push(m);
      for (const [lg, ms] of Object.entries(byLeague)) {
        const days = [...new Set(ms.map(m => ymd(m.kickoff)))];
        for (const d of days) {
          let evs;
          if (S.id === 'basket') {
            if (lg !== 'nba') continue;
            const r = await fetch(`${BASE}basketball/nba/scoreboard?dates=${d}`, { cache: 'no-store' });
            if (!r.ok) throw new Error(r.status);
            const b = await r.json();
            for (const m of ms) {
              const e = (b.events || []).find(x => 'n' + x.id === m.id);
              const c = e && e.competitions && e.competitions[0];
              if (!c) continue;
              const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
              const t = (e.status && e.status.type) || {};
              if (t.state === 'pre') continue;
              const before = `${m.status}|${m.fh}|${m.fa}|${m.period}|${m.clock}`;
              m.status = t.state === 'post' ? 'ft' : 'live';
              m.fh = Number(H.score); m.fa = Number(A.score);
              m.period = e.status.period; m.clock = e.status.displayClock;
              m.liveSrc = 'espn';
              if (before !== `${m.status}|${m.fh}|${m.fa}|${m.period}|${m.clock}`) changed = true;
            }
            continue;
          }
          if (S.id === 'rugby') {
            if (!RUGBY[lg]) continue;
            evs = await events(`${BASE}rugby/${RUGBY[lg]}/scoreboard?dates=${d}`);
            for (const m of ms) { const x = m.espn && evs.find(e => e.id === String(m.espn)); if (x && apply(m, x)) changed = true; }
          } else {
            if (!SOCCER[lg]) continue;
            evs = await events(`${BASE}soccer/${SOCCER[lg]}/scoreboard?dates=${d}`);
            for (const m of ms) {
              const H = P.team(m.home), A = P.team(m.away);
              let best = null;
              for (const e of evs) {
                if (Math.abs(e.date - m.kickoff) > 90 * 60e3) continue;
                const a = teamSim(H, e.H.team), b = teamSim(A, e.A.team);
                let s = Math.min(a, b);
                // Une équipe reconnue à coup sûr et le même coup d'envoi : c'est le bon match.
                if (Math.max(a, b) >= 0.9 && Math.abs(e.date - m.kickoff) <= 5 * 60e3) s = Math.max(s, 0.6);
                if (s >= 0.5 && (!best || s > best.s)) best = { s, e };
              }
              if (best && apply(m, best.e)) changed = true;
            }
          }
        }
      }
      state.at = Date.now(); state.n = list.length;
    } catch (e) { /* ESPN indisponible : on garde les données du site */ }
    state.busy = false;
    const r = (location.hash || '').replace(/^#\/?/, '').split(/[/?]/)[0] || 'matchs';
    if (changed && (r === 'matchs' || r === 'match')) App.render(); else if (App.banner) App.banner();
  }

  function start() {
    tick();
    setInterval(tick, EVERY);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }

  return { start, tick, state, sim, norm };
})();
