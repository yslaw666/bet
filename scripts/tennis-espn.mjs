// Tennis : lecture des saisons ESPN (un appel par circuit et par année donne tous les tournois et tous les matchs).

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/tennis';

// Surface des tournois (identifiant ESPN du tournoi). Absent = dur.
const CLAY = new Set(`299 518 375 620 145 228 524 1032 28 974 949 42 1064 12 338 254 900 995 1061 413 770 947 1062 414 870 896
  396 942 231 237 172 897 864 1016 1065 1070 872 873 306 7 22 1069 874 1017 1072 192 400 304 525 401 1002 1073 1023 964
  899 871 1024 786 1022 1019 1033 1037 966 1007 1006 904 867 1066 1058 1012 976 1013 199`.split(/\s+/).filter(Boolean));
const GRASS = new Set('227 49 415 997 1015 27 129 866 635 444 637 636 188 1018 18'.split(' '));
const INDOOR = new Set(`1053 29 836 4 1056 1057 1059 10 23 13 114 1010 148 339 801 504 865 440 1039 110 452 1031 1025 254 900
  12 382`.split(/\s+/).filter(Boolean));
const SLAMS = new Set(['154', '172', '188', '189']);
export const surfaceOf = tid => (CLAY.has(tid) ? 'clay' : GRASS.has(tid) ? 'grass' : 'hard');

const SURF_FR = { hard: 'Dur', clay: 'Terre battue', grass: 'Gazon' };
export const surfaceFr = s => SURF_FR[s] || 'Dur';

// Tours en français.
const ROUND_FR = {
  'Round 1': '1er tour', 'Round 2': '2e tour', 'Round 3': '3e tour', 'Round 4': '8e de finale', 'Round of 16': '8e de finale',
  'Round of 32': '16e de finale', 'Round of 64': '32e de finale', 'Round of 128': '64e de finale',
  Quarterfinal: 'Quart de finale', Quarterfinals: 'Quart de finale', Semifinal: 'Demi-finale', Semifinals: 'Demi-finale', Final: 'Finale',
  'Qualifying 1st Round': 'Qualifs, 1er tour', 'Qualifying 2nd Round': 'Qualifs, 2e tour', 'Qualifying 3rd Round': 'Qualifs, 3e tour',
  'Qualifying Final': 'Qualifs, dernier tour', 'Round Robin': 'Poules', 'Group Stage': 'Poules',
};
export const roundFr = r => ROUND_FR[r] || r || '';

const STATUS = {
  STATUS_FINAL: 'ft', STATUS_RETIRED: 'ft', STATUS_WALKOVER: 'ft', STATUS_SCHEDULED: 'upcoming', STATUS_IN_PROGRESS: 'live',
  STATUS_POSTPONED: 'off', STATUS_CANCELED: 'off', STATUS_SUSPENDED: 'live', STATUS_DELAYED: 'upcoming', STATUS_RAIN_DELAY: 'live',
  STATUS_END_PERIOD: 'live', STATUS_PLAY_COMPLETE: 'ft', STATUS_ABANDONED: 'off', STATUS_FORFEIT: 'ft',
};

export async function fetchSeason(tour, year, getJson) {
  const { body } = await getJson(`${ESPN}/${tour}/scoreboard?dates=${year}`);
  return body;
}

// Transforme une saison ESPN en tournois, joueurs et matchs de simple compacts.
// seen : Set des identifiants déjà lus (les Grands Chelems apparaissent dans les deux circuits).
export function parseSeason(body, seen, players, tournaments) {
  const out = [];
  for (const e of (body && body.events) || []) {
    const tid = String(e.id).split('-')[0];
    const venue = (e.venue && e.venue.displayName) || '';
    for (const g of e.groupings || []) {
      const slug = g.grouping && g.grouping.slug;
      const tour = slug === 'mens-singles' ? 'atp' : slug === 'womens-singles' ? 'wta' : null;
      if (!tour) continue;
      const key = `${tour}-${e.id}`;
      if (!tournaments[key]) {
        tournaments[key] = {
          id: key, t: tid, tour, name: e.name, city: venue.replace(/^(Center|Centre) Court, |^Centre, |^Inalpi Arena, /, ''),
          start: Date.parse(e.date), end: Date.parse(e.endDate || e.date), surf: surfaceOf(tid), indoor: INDOOR.has(tid), slam: SLAMS.has(tid),
          major: !!e.major,
        };
      }
      for (const c of g.competitions || []) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        const cs = c.competitors || [];
        if (cs.length !== 2 || !cs.every(x => x.athlete && x.id)) continue;
        // Adversaire pas encore connu (tableau pas tiré, vainqueur d'un autre match) : « TBD », identifiant négatif.
        const tbd = cs.some(x => String(x.id).startsWith('-') || /^TBD$/i.test(x.athlete.displayName || ''));
        for (const x of cs) {
          if (tbd) break;
          const a = x.athlete;
          const flag = a.flag && a.flag.href;
          players[x.id] = {
            id: x.id, name: a.displayName || a.fullName, short: a.shortName || a.displayName, tour,
            ...(flag ? { flag, country: a.flag.alt || '' } : {}),
          };
        }
        const stName = c.status && c.status.type && c.status.type.name;
        const status = STATUS[stName] || (c.status && c.status.type && c.status.type.completed ? 'ft' : 'upcoming');
        const [h, a] = cs[0].order === 1 || cs[0].homeAway === 'home' ? [cs[0], cs[1]] : [cs[1], cs[0]];
        const ls = (x, i) => (x.linescores && x.linescores[i] ? x.linescores[i].value : null);
        const n = Math.max((h.linescores || []).length, (a.linescores || []).length);
        const sets = [];
        for (let i = 0; i < n; i++) {
          const x = ls(h, i), y = ls(a, i);
          if (x == null || y == null) continue;
          const tb = (h.linescores[i] && h.linescores[i].tiebreak) ?? (a.linescores[i] && a.linescores[i].tiebreak);
          sets.push(tb != null ? [x, y, tb] : [x, y]);
        }
        const end = stName === 'STATUS_RETIRED' ? 'ret' : stName === 'STATUS_WALKOVER' ? 'wo' : undefined;
        const w = h.winner ? 'h' : a.winner ? 'a' : null;
        const rnd = (c.round && c.round.displayName) || '';
        out.push({
          id: String(c.id), tour, lg: key, t: tid, d: Date.parse(c.date || c.startDate || e.date), h: String(h.id), a: String(a.id),
          status, w, sets, end, rnd, q: /Qualif/i.test(rnd) ? 1 : 0, tbd: tbd || undefined,
          seed: [h, a].map(x => (x.curatedRank && x.curatedRank.current < 99 ? x.curatedRank.current : null)),
          bo: c.format && c.format.regulation && c.format.regulation.periods === 5 ? 5 : 3,
          surf: surfaceOf(tid), court: c.venue && c.venue.court,
        });
      }
    }
  }
  return out;
}
