// Basket (NBA) : lecture des matchs ESPN, jour par jour (gratuit, sans clé).

export const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

// Conférence Est (abréviations ESPN) ; les autres équipes sont à l'Ouest.
const EAST = new Set(['ATL', 'BOS', 'BKN', 'CHA', 'CHI', 'CLE', 'DET', 'IND', 'MIA', 'MIL', 'NY', 'ORL', 'PHI', 'TOR', 'WSH']);
export const confOf = abbr => (EAST.has(abbr) ? 'est' : 'ouest');

const STATUS = { pre: 'upcoming', in: 'live', post: 'ft' };

export const ymd = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');

// Cote américaine (« -110 », « +135 ») en cote décimale.
const dec = x => { const n = Number(String(x || '').replace('+', '')); return !n ? null : Math.round((n > 0 ? 1 + n / 100 : 1 + 100 / -n) * 100) / 100; };
const num = x => { const n = Number(String(x || '').replace(/^[ou]/, '')); return Number.isFinite(n) ? n : null; };
// Lignes du bookmaker affichées par ESPN (DraftKings) : total, handicap du club à domicile, vainqueur, avec leurs cotes.
export function lines(c) {
  const o = c.odds && c.odds[0];
  if (!o) return undefined;
  const cl = (side, k) => side && (side.close || side.open || {})[k];
  const tot = o.total || {}, sp = o.pointSpread || {}, ml = o.moneyline || {};
  const out = {
    bk: (o.provider && o.provider.name) || 'DraftKings',
    t: num(cl(tot.over, 'line')) ?? (Number.isFinite(o.overUnder) ? o.overUnder : null),
    to: [dec(cl(tot.over, 'odds')), dec(cl(tot.under, 'odds'))],
    s: num(cl(sp.home, 'line')) ?? (Number.isFinite(o.spread) ? o.spread : null),
    so: [dec(cl(sp.home, 'odds')), dec(cl(sp.away, 'odds'))],
    ml: [dec(cl(ml.home, 'odds')), dec(cl(ml.away, 'odds'))],
  };
  return out.t == null && out.s == null ? undefined : out;
}

// Un jour de matchs. Renvoie { matches, teams }.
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
        crest: t.logo || `https://a.espncdn.com/i/teamlogos/nba/500/${String(t.abbreviation || '').toLowerCase()}.png`,
        color: t.color ? '#' + t.color : undefined, conf: confOf(t.abbreviation),
      };
    }
    const st = (e.status && e.status.type) || {};
    const status = st.name === 'STATUS_POSTPONED' || st.name === 'STATUS_CANCELED' ? 'off' : STATUS[st.state] || 'upcoming';
    const type = e.season && e.season.type; // 1 présaison, 2 saison régulière, 3 playoffs, 5 play-in
    const q = x => (x.linescores || []).map(l => l.value);
    out.push({
      id: String(e.id), home: String(h.team.id), away: String(a.team.id), kickoff: Date.parse(e.date), status,
      fh: status === 'upcoming' || status === 'off' ? null : Number(h.score), fa: status === 'upcoming' || status === 'off' ? null : Number(a.score),
      qs: status === 'ft' ? [q(h), q(a)] : undefined,
      period: status === 'live' ? (e.status.period || null) : undefined, clock: status === 'live' ? e.status.displayClock : undefined,
      ot: status === 'ft' && (e.status.period || 4) > 4 ? e.status.period - 4 : undefined,
      season: e.season ? e.season.year : null, stype: type || 2, neutral: c.neutralSite || undefined,
      note: (c.notes && c.notes[0] && c.notes[0].headline) || undefined,
      bl: status === 'upcoming' ? lines(c) : undefined,
    });
  }
  return out;
}

// Feuilles de match NBA (points de chaque joueur), relues une fois par match joué.
// box[id du match] = [[0 domicile / 1 extérieur, id ESPN du joueur, minutes, points], …] ; pn[id joueur] = nom.
export async function addBoxes(matches, prev, getJson, { perRun = 150, log = () => {}, overBudget = () => false } = {}) {
  const ids = new Set(matches.filter(m => m.league === 'nba').map(m => m.id));
  const box = {}, pn = { ...((prev && prev.pn) || {}) };
  for (const [k, v] of Object.entries((prev && prev.box) || {})) if (ids.has(k)) box[k] = v;
  const todo = matches.filter(m => m.league === 'nba' && m.status === 'ft' && !box[m.id]).sort((a, b) => b.kickoff - a.kickoff);
  let done = 0, fail = 0;
  for (const m of todo.slice(0, perRun)) {
    if (overBudget()) break;
    try {
      const b = await getJson(`${ESPN}/summary?event=${m.id.replace(/^n/, '')}`);
      const rows = [];
      for (const t of (b.boxscore && b.boxscore.players) || []) {
        const side = 'n' + t.team.id === m.home ? 0 : 'n' + t.team.id === m.away ? 1 : -1;
        if (side < 0) continue;
        const st = t.statistics && t.statistics[0];
        if (!st) continue;
        const iMin = (st.names || st.labels).indexOf('MIN'), iPts = (st.names || st.labels).indexOf('PTS');
        for (const a of st.athletes || []) {
          if (a.didNotPlay || !a.stats || !a.stats.length) continue;
          const min = parseInt(a.stats[iMin], 10), pts = parseInt(a.stats[iPts], 10);
          if (!(min > 0) || !Number.isFinite(pts)) continue;
          pn[a.athlete.id] = a.athlete.displayName;
          rows.push([side, a.athlete.id, min, pts]);
        }
      }
      if (rows.length >= 10) { box[m.id] = rows; done++; } else fail++;
    } catch { fail++; }
  }
  // Noms des joueurs encore utiles seulement.
  const used = new Set();
  for (const v of Object.values(box)) for (const r of v) used.add(r[1]);
  for (const k of Object.keys(pn)) if (!used.has(k)) delete pn[k];
  log(`Feuilles de match NBA : ${done} lues${fail ? `, ${fail} manquantes` : ''}, ${Math.max(0, todo.length - done - fail)} restent (${Object.keys(box).length} au total)`);
  return { box, pn };
}
