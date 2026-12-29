const BASE = 'http://localhost:' + (process.env.PORT || 8765);
const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
 await pg.route('https://a.espncdn.com/**', r => r.abort());
 const out = {};
 for (const sp of ['hockey', 'basket']) {
  await pg.goto(`${BASE}/index.html#/`); await pg.evaluate(s => localStorage.setItem('yb.sport', s), sp);
  await pg.goto(`${BASE}/index.html?r=${Math.random()}#/matchs`); await pg.waitForTimeout(3000);
  const ids = await pg.evaluate(() => { const P = App.sports[App.sport().id].provider; const now = Date.now(); return P.matches().filter(m => m.kickoff > now - 3 * 3600e3 && m.kickoff < now + 48 * 3600e3).map(m => m.id); });
  const set = new Set();
  for (const id of ids) for (const t of App_tabs(sp)) {
   await pg.goto(`${BASE}/index.html?r=${Math.random()}#/match/${id}?t=${t}`); await pg.waitForTimeout(1200);
   (await pg.evaluate(() => [...document.querySelectorAll('img')].map(i => i.getAttribute('src')).filter(s => /headshots/.test(s || '')))).forEach(s => set.add(s));
  }
  for (const u of ['#/jour']) { await pg.goto(`${BASE}/index.html?r=${Math.random()}${u}`); await pg.waitForTimeout(2500); (await pg.evaluate(() => [...document.querySelectorAll('img')].map(i => i.getAttribute('src')).filter(s => /headshots/.test(s || '')))).forEach(s => set.add(s)); }
  out[sp] = [...set]; console.error(sp, ids.length, 'matchs', set.size, 'photos');
 }
 require('fs').writeFileSync(require('path').join(process.env.WORK || '/tmp/artwork', 'faces.json'), JSON.stringify(out)); await b.close(); })();
function App_tabs(sp) { return sp === 'hockey' ? ['analyse', 'ia', 'score'] : ['analyse', 'ia', 'score', 'joueurs']; }
