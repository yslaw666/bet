// Météo des matchs de foot et de rugby (Open-Meteo, gratuit, sans clé).
// 1. Ville du stade de chaque équipe : TheSportsDB (lieu du club) puis Open-Meteo (coordonnées), gardée dans scripts/venues.json.
// 2. Pour chaque match des 7 prochains jours : température, pluie, vent à l'heure du coup d'envoi, ajoutés au match (m.wx).
import fs from 'node:fs';

const VENUES = new URL('./venues.json', import.meta.url);
const venues = fs.existsSync(VENUES) ? JSON.parse(fs.readFileSync(VENUES, 'utf8')) : {};
const SPORTS = [['football', 'footballData', 'Soccer'], ['rugby', 'rugbyData', 'Rugby']];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function json(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'yslaw-bet' } });
      if (r.status === 429) { await sleep(4000 * (i + 1)); continue; }
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) { if (i === 2) throw e; await sleep(1500); }
  }
  return null;
}

// Pays de chaque championnat (pour ne pas confondre deux villes ou deux clubs du même nom).
const LEAGUE_CC = { fr1: 'FR', en1: 'GB', en2: 'GB', es1: 'ES', it1: 'IT', de1: 'DE', nl1: 'NL', pt1: 'PT', top14: 'FR', prod2: 'FR', prem: 'GB', premiership: 'GB' };
const CC = { england: 'GB', wales: 'GB', scotland: 'GB', 'northern ireland': 'GB', 'united kingdom': 'GB', ireland: 'IE', france: 'FR', portugal: 'PT', spain: 'ES', italy: 'IT', germany: 'DE', netherlands: 'NL', 'south africa': 'ZA', belgium: 'BE', monaco: 'MC' };

// Clubs que TheSportsDB ne trouve pas bien : ville saisie à la main.
const MANUAL = { 'SL Benfica': ['Lisbon', 38.753, -9.185], 'Nottingham': ['Nottingham', 52.94, -1.133], 'Vitória SC': ['Guimarães', 41.446, -8.3], 'Brighton Hove': ['Brighton', 50.862, -0.084],
  'RC Lens': ['Lens', 50.433, 2.815], 'Clermont Auvergne': ['Clermont-Ferrand', 45.779, 3.087], 'Lyon': ['Lyon', 45.764, 4.835], 'Newcastle Falcons': ['Newcastle upon Tyne', 54.978, -1.618],
  'Bayonne': ['Bayonne', 43.493, -1.475], 'Toulon': ['Toulon', 43.125, 5.931], 'Racing 92': ['Nanterre', 48.896, 2.229], 'Stade Toulousain': ['Toulouse', 43.604, 1.444] };

// Ville du club → coordonnées : la ville la plus peuplée parmi les noms possibles, dans le bon pays.
async function locate(team, sport) {
  const man = MANUAL[team.name] || MANUAL[team.full];
  if (man) return { city: man[0], stadium: '', lat: man[1], lon: man[2] };
  const want = LEAGUE_CC[team.league];
  const names = [team.full, team.name].filter(Boolean);
  let club = null;
  for (const n of names) {
    const d = await json(`https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(n)}`).catch(() => null);
    await sleep(2100); // limite de la clé gratuite : 30 requêtes par minute
    const list = (d && d.teams || []).filter(t => t.strSport === sport && (!want || CC[strip(t.strCountry)] === want || (want === 'FR' && strip(t.strCountry) === 'monaco')));
    club = list.find(t => strip(t.strTeam) === strip(n)) || list[0];
    if (club) break;
  }
  if (!club) return null;
  const cc = CC[strip(club.strCountry)] || want;
  const parts = (club.strLocation || '').split(',').map(x => x.trim()).filter(x => x && !CC[strip(x)]);
  const cands = [...new Set(parts.concat([team.short, team.name].filter(x => x && x.length > 3)))];
  let best = null;
  for (const c of cands) {
    const g = await json(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(c)}&count=10&language=en`).catch(() => null);
    for (const x of (g && g.results) || []) {
      if (cc && x.country_code !== cc) continue;
      if (!best || (x.population || 0) > (best.x.population || 0)) best = { x, c };
    }
  }
  if (!best) return null;
  return { city: best.x.name, stadium: club.strStadium || '', lat: +best.x.latitude.toFixed(3), lon: +best.x.longitude.toFixed(3) };
}

const dataFile = (sid, key) => ({ json: `data/${sid}.json`, js: `data/${sid}.js`, key });

const now = Date.now(), horizon = now + 7 * 864e5;
let changedVenues = false;
for (const [sid, key, sport] of SPORTS) {
  const f = dataFile(sid, key);
  if (!fs.existsSync(f.json)) { console.log(`${sid} : pas de données`); continue; }
  const data = JSON.parse(fs.readFileSync(f.json, 'utf8'));
  const teams = data.teams || {};
  const soon = (data.matches || []).filter(m => m.kickoff > now - 3 * 3600e3 && m.kickoff < horizon && m.status !== 'ft' && m.status !== 'off');
  // Lieux manquants (au plus 25 par passage pour rester sous la limite de TheSportsDB).
  let looked = 0;
  for (const m of soon) {
    const k = `${sid}:${m.home}`, T = teams[m.home];
    if (!T || venues[k] || (k in venues && !(MANUAL[T.name] || MANUAL[T.full])) || looked >= (+process.env.VENUE_MAX || 25)) continue;
    looked++;
    try { venues[k] = await locate(T, sport); } catch (e) { venues[k] = null; }
    changedVenues = true;
    console.log(`${sid} · ${T.name} → ${venues[k] ? `${venues[k].city} (${venues[k].lat}, ${venues[k].lon})` : 'introuvable'}`);
  }
  // Prévisions groupées par lieu : une requête Open-Meteo pour plusieurs lieux.
  const byPlace = new Map();
  for (const m of soon) {
    const v = venues[`${sid}:${m.home}`];
    if (!v) continue;
    const pk = `${v.lat},${v.lon}`;
    if (!byPlace.has(pk)) byPlace.set(pk, { v, ms: [] });
    byPlace.get(pk).ms.push(m);
  }
  const places = [...byPlace.values()];
  let n = 0;
  for (let i = 0; i < places.length; i += 40) {
    const chunk = places.slice(i, i + 40);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${chunk.map(p => p.v.lat).join(',')}&longitude=${chunk.map(p => p.v.lon).join(',')}` +
      '&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m,weather_code&timezone=GMT&forecast_days=8&timeformat=unixtime';
    let res;
    try { res = await json(url); if (res && res.error) throw new Error(res.reason); } catch (e) { console.log(`météo ${sid} indisponible : ${e.message}`); continue; }
    const arr = Array.isArray(res) ? res : [res];
    chunk.forEach((p, j) => {
      const hr = arr[j] && arr[j].hourly;
      if (!hr) return;
      for (const m of p.ms) {
        // Heure la plus proche du coup d'envoi.
        const t = Math.round(m.kickoff / 1000);
        let bi = -1, bd = Infinity;
        hr.time.forEach((x, q) => { const d = Math.abs(x - t); if (d < bd) { bd = d; bi = q; } });
        if (bi < 0 || bd > 3 * 3600) continue;
        m.wx = { t: Math.round(hr.temperature_2m[bi]), pp: hr.precipitation_probability[bi], mm: hr.precipitation[bi], w: Math.round(hr.wind_speed_10m[bi]), c: hr.weather_code[bi], city: p.v.city };
        n++;
      }
    });
  }
  fs.writeFileSync(f.json, JSON.stringify(data));
  // Le .js est relu par le site : on remplace seulement les données, en gardant ce que le fichier ajoute autour.
  if (fs.existsSync(f.js)) {
    const js = fs.readFileSync(f.js, 'utf8');
    const head = `App.${key}=`, a = js.indexOf(head);
    if (a >= 0) {
      const obj = JSON.parse(js.slice(a + head.length, js.lastIndexOf(';')));
      const byId = new Map(data.matches.map(m => [m.id, m.wx]));
      for (const m of obj.matches || []) { const w = byId.get(m.id); if (w) m.wx = w; }
      fs.writeFileSync(f.js, js.slice(0, a + head.length) + JSON.stringify(obj) + js.slice(js.lastIndexOf(';')));
    }
  }
  console.log(`${sid} : météo pour ${n} matchs sur ${soon.length}`);
}
if (changedVenues) fs.writeFileSync(VENUES, JSON.stringify(venues, null, 1));
