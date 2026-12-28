// Hockey (NHL) : lecture des matchs ESPN, jour par jour (gratuit, sans clé), et feuilles de match.
import { lines } from './basket-espn.mjs';

export const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl';

// Conférence Est (abréviations ESPN) ; les autres équipes sont à l'Ouest.
const EAST = new Set(['BOS', 'BUF', 'DET', 'FLA', 'MTL', 'OTT', 'TB', 'TOR', 'CAR', 'CBJ', 'NJ', 'NYI', 'NYR', 'PHI', 'PIT', 'WSH']);
export const confOf = abbr => (EAST.has(abbr) ? 'est' : 'ouest');
const STATUS = { pre: 'upcoming', in: 'live', post: 'ft' };
export const ymd = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');

// Un jour de matchs. Score final : prolongation et tirs au but compris (comme chez les bookmakers).
export function parseDay(body, teams) {
  const out = [];
  for (const e of (body && body.events) || []) {
    const c = e.competitions && e.competitions[0];
    if (!c || !c.competitors || c.competitors.length !== 2) continue;
    const h = c.competitors.find(x => x.homeAway === 'home'), a = c.competitors.find(x => x.homeAway === 'away');
    if (!h || !a) continue;
    for (const x of [h, a]) {
      const t = x.team;
      if (!t || !t.id) continue;
      teams[t.id] = {
        id: String(t.id), name: t.displayName, short: t.abbreviation, nick: t.shortDisplayName || t.name,
        crest: t.logo || `https://a.espncdn.com/i/teamlogos/nhl/500/${String(t.abbreviation || '').toLowerCase()}.png`,
        color: t.color ? '#' + t.color : undefined, conf: confOf(t.abbreviation),
      };
    }
    const st = (e.status && e.status.type) || {};
    const status = st.name === 'STATUS_POSTPONED' || st.name === 'STATUS_CANCELED' ? 'off' : STATUS[st.state] || 'upcoming';
    const q = x => (x.linescores || []).map(l => l.value);
    const per = (e.status && e.status.period) || 3;
    const so = /SO/.test(st.detail || st.shortDetail || '');
    out.push({
      id: String(e.id), home: String(h.team.id), away: String(a.team.id), kickoff: Date.parse(e.date), status,
      fh: status === 'upcoming' || status === 'off' ? null : Number(h.score), fa: status === 'upcoming' || status === 'off' ? null : Number(a.score),
      qs: status === 'ft' ? [q(h), q(a)] : undefined,
      period: status === 'live' ? (e.status.period || null) : undefined, clock: status === 'live' ? e.status.displayClock : undefined,
      ot: status === 'ft' && (per > 3 || so) ? (so ? 'so' : 'ot') : undefined,
      season: e.season ? e.season.year : null, stype: (e.season && e.season.type) || 2, neutral: c.neutralSite || undefined,
      note: (c.notes && c.notes[0] && c.notes[0].headline) || undefined,
      bl: status === 'upcoming' ? lines(c) : undefined,
    });
  }
  return out;
}

// Feuilles de match : [0 domicile / 1 extérieur, id joueur, minutes de glace, buts, passes, tirs cadrés] (joueurs de champ).
export async function addBoxes(matches, prev, getJson, { perRun = 150, log = () => {}, overBudget = () => false } = {}) {
  const ids = new Set(matches.map(m => m.id));
  const box = {}, pn = { ...((prev && prev.pn) || {}) };
  for (const [k, v] of Object.entries((prev && prev.box) || {})) if (ids.has(k)) box[k] = v;
  const todo = matches.filter(m => m.status === 'ft' && !box[m.id]).sort((a, b) => b.kickoff - a.kickoff);
  let done = 0, fail = 0;
  for (const m of todo.slice(0, perRun)) {
    if (overBudget()) break;
    try {
      const b = await getJson(`${ESPN}/summary?event=${m.id.replace(/^k/, '')}`);
      const rows = [];
      for (const t of (b.boxscore && b.boxscore.players) || []) {
        const side = 'k' + t.team.id === m.home ? 0 : 'k' + t.team.id === m.away ? 1 : -1;
        if (side < 0) continue;
        for (const st of t.statistics || []) {
          const nm = st.names || st.labels || [];
          const iG = nm.indexOf('G'), iA = nm.indexOf('A'), iT = nm.indexOf('TOI'), iS = nm.indexOf('SOG');
          if (iG < 0 || iA < 0 || nm.includes('SV')) continue;
          for (const a of st.athletes || []) {
            if (!a.stats || !a.stats.length) continue;
            const toi = String(a.stats[iT] || '0:00').split(':'), min = Math.round(+toi[0] + (+toi[1] || 0) / 60);
            if (!(min > 0)) continue;
            pn[a.athlete.id] = a.athlete.displayName;
            rows.push([side, a.athlete.id, min, +a.stats[iG] || 0, +a.stats[iA] || 0, iS >= 0 ? +a.stats[iS] || 0 : 0]);
          }
        }
      }
      if (rows.length >= 20) { box[m.id] = rows; done++; } else fail++;
    } catch { fail++; }
  }
  const used = new Set();
  for (const v of Object.values(box)) for (const r of v) used.add(r[1]);
  for (const k of Object.keys(pn)) if (!used.has(k)) delete pn[k];
  log(`Feuilles de match NHL : ${done} lues${fail ? `, ${fail} manquantes` : ''}, ${Math.max(0, todo.length - done - fail)} restent (${Object.keys(box).length} au total)`);
  return { box, pn };
}
