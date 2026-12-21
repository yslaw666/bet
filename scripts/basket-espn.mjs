// Basket (NBA) : lecture des matchs ESPN, jour par jour (gratuit, sans clé).

export const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

// Conférence Est (abréviations ESPN) ; les autres équipes sont à l'Ouest.
const EAST = new Set(['ATL', 'BOS', 'BKN', 'CHA', 'CHI', 'CLE', 'DET', 'IND', 'MIA', 'MIL', 'NY', 'ORL', 'PHI', 'TOR', 'WSH']);
export const confOf = abbr => (EAST.has(abbr) ? 'est' : 'ouest');

const STATUS = { pre: 'upcoming', in: 'live', post: 'ft' };

export const ymd = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');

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
    });
  }
  return out;
}
