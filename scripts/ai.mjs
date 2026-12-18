// Analyses IA écrites à l'avance, pendant la mise à jour du site.
// On charge le code du site (js/*.js) dans Node pour obtenir exactement les mêmes chiffres que la page
// (probabilités, simulation, cotes), puis Claude écrit un court avis pour chaque match des 36 prochaines heures.
// Sans ANTHROPIC_API_KEY, rien n'est demandé : les analyses déjà écrites sont simplement gardées.
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const HOURS_AHEAD = Number(process.env.AI_HOURS_AHEAD || 36);
const PER_RUN = Number(process.env.AI_PER_RUN ?? 6); // analyses écrites au plus par passage (toutes les 5 min)
const AI_VERSION = 3; // même valeur que App.ai.VERSION (js/ai.js)
const SITE_FILES = ['js/util.js', 'js/model.js', 'js/sim.js', 'js/store.js', 'js/sports/football/core.js',
  'js/sports/football/live.js', 'js/sports/football/index.js',
  'js/sports/rugby/core.js', 'js/sports/rugby/model.js', 'js/sports/rugby/index.js', 'js/ai.js'];

// Le site tel qu'il tourne dans le navigateur, avec les données du jour.
// sport : 'football' (par défaut) ou 'rugby'.
export async function loadSite(data, sport = 'football') {
  const ctx = vm.createContext({
    console, performance,
    localStorage: { getItem: () => null, setItem() {} },
  });
  ctx.window = ctx;
  vm.runInContext('window.App = {};', ctx);
  if (sport === 'rugby') ctx.App.rugbyData = data; else ctx.App.footballData = data;
  for (const f of SITE_FILES) {
    const code = await readFile(new URL('../' + f, import.meta.url), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  ctx.App.sportId = sport;
  return ctx.App;
}

// Deux façons d'écrire les analyses :
// - Google Gemini (gratuit, clé GEMINI_API_KEY créée sur Google AI Studio) ;
// - Claude (payant) si le secret ANTHROPIC_API_KEY existe : il passe en premier.
// Modèles essayés dans l'ordre : d'abord les plus rapides (peu ou pas de réflexion avant d'écrire).
// `search` : le modèle cherche sur Google (blessés, compositions probables…) avant d'écrire.
// Les derniers de la liste, sans recherche, ne servent que si la recherche est refusée.
const GEMINI_MODELS = process.env.AI_GEMINI_MODEL ? [{ model: process.env.AI_GEMINI_MODEL, search: true }] : [
  { model: 'gemini-flash-lite-latest', search: true },
  { model: 'gemini-2.5-flash', thinking: { thinkingBudget: 0 }, search: true },
  { model: 'gemini-flash-latest', search: true },
  { model: 'gemini-flash-lite-latest' },
];
const GEMINI_PER_DAY = Number(process.env.AI_GEMINI_PER_DAY || 200); // sous la limite gratuite
const GEMINI_PER_RUN = 3;
const AI_TIME_BUDGET = 200e3; // au plus 2 min 30 d'IA par mise à jour, pour que le site reste à jour
const AI_TIMEOUT = 90e3;      // une analyse qui tarde plus est abandonnée (réessayée au passage suivant)

async function claudeWriter() {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  return {
    by: 'Claude', perRun: PER_RUN,
    async write(system, user) {
      try {
        const res = await client.beta.messages.create({
          model: MODEL,
          max_tokens: 16000,
          output_config: { effort: 'low' },
          // Si le modèle refuse (filtre de sécurité), l'API relance la demande sur un autre modèle.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: system.plain,
          messages: [{ role: 'user', content: user }],
        });
        if (res.stop_reason === 'refusal') return { skip: 'refusé' };
        return { text: res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim() };
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { stop: 'clé ANTHROPIC_API_KEY refusée', error: true };
        if (e instanceof Anthropic.RateLimitError) return { stop: 'limite de requêtes atteinte' };
        return { skip: e instanceof Anthropic.APIError ? `erreur ${e.status}` : e.message, error: true };
      }
    },
  };
}

function geminiWriter(key, log) {
  let k = 0; // modèle qui a marché la dernière fois
  async function call(c, system, user) {
    const generationConfig = { maxOutputTokens: 4000, ...(c.thinking ? { thinkingConfig: c.thinking } : {}) };
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${c.model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(AI_TIMEOUT),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: c.search ? system.web : system.plain }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig,
        ...(c.search ? { tools: [{ google_search: {} }] } : {}),
      }),
    });
    const body = await res.text();
    let j = null;
    try { j = JSON.parse(body); } catch { /* pas du JSON */ }
    return { status: res.status, body, j };
  }
  return {
    by: 'Gemini (Google)', perRun: GEMINI_PER_RUN, perDay: GEMINI_PER_DAY,
    async write(system, user) {
      for (; k < GEMINI_MODELS.length; k++) {
        const c = GEMINI_MODELS[k];
        let r;
        const t = Date.now();
        try { r = await call(c, system, user); } catch (e) {
          if (e.name === 'TimeoutError') return { stop: `Gemini (${c.model}) trop lent, on reprend au prochain passage` };
          return { stop: `Gemini injoignable (${e.message})`, error: true };
        }
        if (r.status === 429) return { stop: 'limite gratuite de Gemini atteinte' };
        if (r.status === 503 || r.status === 500) return { stop: 'Gemini surchargé, on reprend au prochain passage' };
        if (/API_KEY_INVALID|API key not valid/i.test(r.body)) return { stop: 'clé GEMINI_API_KEY refusée', error: true };
        if (r.status === 401 || r.status === 403) return { stop: `Gemini refuse l'accès (${r.status})`, error: true };
        // Modèle inconnu ou réglage refusé : on passe au modèle suivant de la liste.
        if (r.status === 404 || r.status === 400) { log(`IA : ${c.model} indisponible (${r.status}), modèle suivant`); continue; }
        if (!r.j || r.status !== 200) return { skip: `Gemini : erreur ${r.status} ${r.body.replace(/\s+/g, ' ').slice(0, 160)}`, error: true };
        const cand = r.j.candidates && r.j.candidates[0];
        if (!cand || !cand.content) return { skip: `refusé (${(cand && cand.finishReason) || (r.j.promptFeedback && r.j.promptFeedback.blockReason) || 'sans réponse'})` };
        // Pages trouvées par la recherche Google, affichées sous l'analyse.
        const seen = new Set();
        const sources = ((cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [])
          .map(g => g.web).filter(w => w && /^https:\/\//.test(w.uri || ''))
          .filter(w => !seen.has(w.title || w.uri) && seen.add(w.title || w.uri))
          .slice(0, 8).map(w => ({ url: w.uri, title: String(w.title || '').slice(0, 80) }));
        log(`IA : ${c.model}${c.search ? ' avec recherche' : ''} a répondu en ${Math.round((Date.now() - t) / 1000)} s (${sources.length} sources)`);
        return { text: (cand.content.parts || []).map(x => x.text || '').join('').trim(), sources, web: !!c.search };
      }
      k = 0;
      return { stop: 'aucun modèle Gemini disponible', error: true };
    },
  };
}

// Renvoie les analyses à publier : celles d'avant (pour les matchs encore présents) et les nouvelles.
// Une analyse est écrite une fois par match, dès que ses cotes sont connues (ou 6 h avant s'il n'y en a pas).
export async function addAi(data, prev, now, log, errors, { sport = 'football' } = {}) {
  const prevAi = (prev && prev.ai) || {};
  const ids = new Set(data.matches.map(m => m.id));
  const ai = {};
  for (const [id, v] of Object.entries(prevAi)) if (ids.has(id)) ai[id] = v;
  const day = new Date(now).toISOString().slice(0, 10);
  const quota = prev && prev.aiQuota && prev.aiQuota.day === day ? { ...prev.aiQuota } : { day, n: 0 };

  let writer;
  if (process.env.ANTHROPIC_API_KEY) writer = await claudeWriter();
  else if (process.env.GEMINI_API_KEY) writer = geminiWriter(process.env.GEMINI_API_KEY, log);
  else { log('Pas de nouvelle analyse IA : ajoute le secret GEMINI_API_KEY (gratuit) pour les activer.'); return { ai, quota }; }

  let room = sport === 'rugby' ? Math.min(writer.perRun, 2) : writer.perRun;
  if (writer.perDay) room = Math.min(room, writer.perDay - quota.n);
  if (room <= 0) { log(`IA : quota du jour atteint (${quota.n} analyses)`); return { ai, quota }; }

  const todo = data.matches
    .filter(m => m.status === 'upcoming' && m.kickoff > now && m.kickoff - now < HOURS_AHEAD * 3600e3)
    // Football : on attend les cotes (ou 6 h avant). Rugby : peu de compétitions sont cotées, on n'attend pas.
    .filter(m => m.odds || sport === 'rugby' || m.kickoff - now < 6 * 3600e3)
    .filter(m => !ai[m.id] || ai[m.id].v !== AI_VERSION || (!ai[m.id].odds && m.odds))
    .sort((a, b) => a.kickoff - b.kickoff)
    .slice(0, room);
  if (!todo.length) return { ai, quota };

  const App = await loadSite({ ...data, ai }, sport);
  const P = App.sport().provider;
  const t0 = Date.now();
  for (const x of todo) {
    if (Date.now() - t0 > AI_TIME_BUDGET) { log('IA : temps écoulé, la suite au prochain passage'); break; }
    const m = P.match(x.id);
    const name = `${P.team(m.home).name} – ${P.team(m.away).name}`;
    const r = await writer.write({ plain: App.ai.instructions(false), web: App.ai.instructions(true) }, `Données du match :\n${App.ai.facts(m)}`);
    quota.n++;
    if (r.stop) { (r.error ? errors : { push: log }).push(`Analyse IA${sport === 'rugby' ? ' (rugby)' : ''} : ${r.stop}`); break; }
    if (r.skip) { (r.error ? errors : { push: log }).push(`Analyse IA (${name}) : ${r.skip}`); continue; }
    if (!r.text) continue;
    ai[m.id] = { text: r.text, at: now, odds: !!m.odds, v: AI_VERSION, by: writer.by, ...(r.sources && r.sources.length ? { sources: r.sources } : {}), ...(r.web ? { web: true } : {}) };
    log(`IA (${writer.by}) : analyse de ${name}`);
  }
  return { ai, quota };
}
