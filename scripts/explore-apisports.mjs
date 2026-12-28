// Exploration ponctuelle d'API-Sports (rugby) : ce que la clé gratuite donne. N'affiche jamais la clé.
const KEY = process.env.API_SPORTS_KEY;
if (!KEY) { console.log('API_SPORTS_KEY absente'); process.exit(0); }
const H = { 'x-apisports-key': KEY };
async function get(host, path) {
  const r = await fetch(`https://${host}${path}`, { headers: H });
  const j = await r.json().catch(() => ({}));
  const err = j.errors && (Array.isArray(j.errors) ? j.errors.length : Object.keys(j.errors).length) ? JSON.stringify(j.errors) : '';
  console.log(`GET ${host}${path} -> ${r.status} résultats=${j.results ?? '?'} ${err}`);
  return j;
}
const R = 'v1.rugby.api-sports.io';
const st = await get(R, '/status');
const s = st.response || {};
console.log('Abonnement :', s.subscription && s.subscription.plan, '| requêtes du jour :', s.requests && `${s.requests.current}/${s.requests.limit_day}`);
const lg = await get(R, '/leagues');
const want = /top 14|premiership|united rugby|champions cup|challenge cup|pro d2|six nations/i;
const mine = (lg.response || []).filter(l => want.test(l.name));
for (const l of mine) console.log(`Ligue ${l.id} ${l.name} (${l.country && l.country.name}) saisons : ${(l.seasons || []).slice(-3).map(x => `${x.season}${x.current ? '*' : ''}`).join(', ')}`);
const day = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const games = [];
for (const d of [0, 1, 2, 3, 4, 5, 6]) {
  const g = await get(R, `/games?date=${day(d)}`);
  for (const x of g.response || []) if (want.test(x.league && x.league.name)) games.push(x);
  if (games.length >= 6) break;
}
for (const x of games.slice(0, 6)) console.log(`Match ${x.id} ${x.date} ${x.league.name} saison ${x.league.season} : ${x.teams.home.name} - ${x.teams.away.name}`);
let shown = 0;
for (const x of games) {
  const o = await get(R, `/odds?game=${x.id}`);
  const b = ((o.response || [])[0] || {}).bookmakers || [];
  console.log(`Cotes ${x.teams.home.name} - ${x.teams.away.name} : ${b.length} bookmakers : ${b.map(k => k.name).join(', ')}`);
  if (b.length) {
    const bets = {};
    for (const k of b) for (const t of k.bets || []) bets[t.name] = (bets[t.name] || 0) + 1;
    console.log('  Paris proposés :', Object.entries(bets).map(([n, c]) => `${n} (${c})`).join(' · '));
    const k = b[0];
    for (const t of (k.bets || []).slice(0, 5)) console.log(`  ex. ${k.name} / ${t.name} : ${(t.values || []).slice(0, 6).map(v => `${v.value}=${v.odd}`).join(', ')}`);
    if (++shown >= 2) break;
  }
}
if (!shown && mine[0]) {
  const l = mine[0], season = ((l.seasons || []).find(x => x.current) || (l.seasons || []).slice(-1)[0] || {}).season;
  const o = await get(R, `/odds?league=${l.id}&season=${season}`);
  console.log(`Cotes par ligue ${l.name} ${season} : ${(o.response || []).length} matchs`);
}
