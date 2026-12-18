// Analyses IA écrites à l'avance, pendant la mise à jour du site.
// On charge le code du site (js/*.js) dans Node pour obtenir exactement les mêmes chiffres que la page
// (probabilités, simulation, cotes), puis Claude écrit un court avis pour chaque match des 36 prochaines heures.
// Sans ANTHROPIC_API_KEY, rien n'est demandé : les analyses déjà écrites sont simplement gardées.
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const HOURS_AHEAD = Number(process.env.AI_HOURS_AHEAD || 36);
const PER_RUN = Number(process.env.AI_PER_RUN ?? 6); // analyses écrites au plus par passage (toutes les 5 min)
const AI_VERSION = 2; // même valeur que App.ai.VERSION (js/ai.js)
const SITE_FILES = ['js/util.js', 'js/model.js', 'js/sim.js', 'js/store.js', 'js/sports/football/core.js',
  'js/sports/football/live.js', 'js/sports/football/index.js', 'js/ai.js'];

// Le site tel qu'il tourne dans le navigateur, avec les données du jour.
export async function loadSite(data) {
  const ctx = vm.createContext({
    console, performance,
    localStorage: { getItem: () => null, setItem() {} },
  });
  ctx.window = ctx;
  vm.runInContext('window.App = {};', ctx);
  ctx.App.footballData = data;
  for (const f of SITE_FILES) {
    const code = await readFile(new URL('../' + f, import.meta.url), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  return ctx.App;
}

// Renvoie les analyses à publier : celles d'avant (pour les matchs encore présents) et les nouvelles.
// Une analyse est écrite une fois par match, et réécrite une seule fois si les cotes arrivent après.
export async function addAi(data, prevAi, now, log, errors) {
  const ids = new Set(data.matches.map(m => m.id));
  const ai = {};
  for (const [id, v] of Object.entries(prevAi || {})) if (ids.has(id)) ai[id] = v;
  if (!process.env.ANTHROPIC_API_KEY) { log('ANTHROPIC_API_KEY absente : pas de nouvelle analyse IA.'); return ai; }

  const todo = data.matches
    .filter(m => m.status === 'upcoming' && m.kickoff > now && m.kickoff - now < HOURS_AHEAD * 3600e3)
    .filter(m => !ai[m.id] || ai[m.id].v !== AI_VERSION || (!ai[m.id].odds && m.odds))
    .sort((a, b) => a.kickoff - b.kickoff)
    .slice(0, PER_RUN);
  if (!todo.length) return ai;

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const App = await loadSite({ ...data, ai });
  const P = App.sport().provider;

  for (const x of todo) {
    const m = P.match(x.id);
    const name = `${P.team(m.home).name} – ${P.team(m.away).name}`;
    try {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort: 'low' },
        // Si le modèle refuse (filtre de sécurité), l'API relance la demande sur un autre modèle.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: App.ai.INSTRUCTIONS,
        messages: [{ role: 'user', content: `Données du match :\n${App.ai.facts(m)}` }],
      });
      if (res.stop_reason === 'refusal') { log(`IA : ${name} refusé`); continue; }
      const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
      if (!text) continue;
      ai[m.id] = { text, at: now, odds: !!m.odds, v: AI_VERSION };
      log(`IA : analyse de ${name} (${res.usage.input_tokens} + ${res.usage.output_tokens} jetons)`);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
        errors.push('Analyse IA : clé ANTHROPIC_API_KEY refusée');
        break;
      } else if (e instanceof Anthropic.RateLimitError) {
        log('IA : limite de requêtes atteinte, on reprend au prochain passage');
        break;
      } else if (e instanceof Anthropic.APIError) {
        errors.push(`Analyse IA (${name}) : erreur ${e.status}`);
      } else {
        errors.push(`Analyse IA (${name}) : ${e.message}`);
      }
    }
  }
  return ai;
}
