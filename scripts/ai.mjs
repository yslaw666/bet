// Analyses IA écrites à l'avance, pendant la mise à jour du site.
// On charge le code du site (js/*.js) dans Node pour obtenir exactement les mêmes chiffres que la page
// (probabilités, simulation, cotes), puis Claude écrit un court avis pour chaque match des 36 prochaines heures.
// Sans ANTHROPIC_API_KEY, rien n'est demandé : les analyses déjà écrites sont simplement gardées.
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';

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

// Deux façons d'écrire les analyses :
// - Claude (payant) si le secret ANTHROPIC_API_KEY existe ;
// - sinon GitHub Models (gratuit, environ 50 demandes par jour), avec le jeton fourni par GitHub Actions.
const GH_MODEL = process.env.AI_GH_MODEL || 'openai/gpt-4.1';
const GH_PER_DAY = Number(process.env.AI_GH_PER_DAY || 45); // on garde une marge sous la limite gratuite
const GH_PER_RUN = 3;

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
          system,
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

// Deux adresses : celle de GitHub Models, puis l'ancienne (Azure) si la première ne répond pas comme prévu.
const GH_ENDPOINTS = [
  { url: 'https://models.github.ai/inference/chat/completions', model: m => m },
  { url: 'https://models.inference.ai.azure.com/chat/completions', model: m => m.replace(/^[^/]+\//, '') },
];

function githubWriter(token, log) {
  let ep = 0; // adresse qui a marché la dernière fois
  async function call(e, system, user) {
    const res = await fetch(e.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: e.model(GH_MODEL), max_tokens: 1500, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    const body = await res.text();
    let j = null;
    try { j = JSON.parse(body); } catch { /* réponse qui n'est pas du JSON */ }
    return { status: res.status, j, body };
  }
  // Outil officiel « gh models » (extension de la commande gh), installé par le workflow.
  function viaCli(system, user) {
    return new Promise(resolve => {
      const child = execFile('gh', ['models', 'run', GH_MODEL, '--system-prompt', system, '--max-tokens', '1500'],
        { env: { ...process.env, GH_TOKEN: token }, timeout: 120e3, maxBuffer: 1 << 20 },
        (err, stdout, stderr) => resolve(err ? { err: (stderr || err.message).replace(/\s+/g, ' ').slice(0, 200) } : { text: stdout.trim() }));
      child.stdin.end(user);
    });
  }
  let cli = true;
  return {
    by: 'GitHub Models (GPT-4.1)', perRun: GH_PER_RUN, perDay: GH_PER_DAY,
    async write(system, user) {
      if (cli) {
        const r = await viaCli(system, user);
        if (r.text) return { text: r.text };
        if (/rate ?limit|429|too many/i.test(r.err || '')) return { stop: 'limite gratuite de GitHub Models atteinte' };
        log(`IA : gh models → ${r.err || 'réponse vide'}`);
        cli = false;
      }
      let last = '';
      for (let i = ep; i < GH_ENDPOINTS.length; i++) {
        let r;
        try { r = await call(GH_ENDPOINTS[i], system, user); }
        catch (e) { last = `${GH_ENDPOINTS[i].url} injoignable (${e.message})`; continue; }
        if (r.status === 429) return { stop: 'limite gratuite de GitHub Models atteinte' };
        const c = r.j && r.j.choices && r.j.choices[0];
        if (r.status >= 200 && r.status < 300 && c) {
          ep = i;
          if (c.finish_reason === 'content_filter') return { skip: 'refusé' };
          return { text: String((c.message && c.message.content) || '').trim() };
        }
        last = `${GH_ENDPOINTS[i].url} → ${r.status} ${r.body.replace(/\s+/g, ' ').slice(0, 160)}`;
        log(`IA : ${last}`);
      }
      return { stop: `GitHub Models ne répond pas (${last})`, error: true };
    },
  };
}

// Renvoie les analyses à publier : celles d'avant (pour les matchs encore présents) et les nouvelles.
// Une analyse est écrite une fois par match, dès que ses cotes sont connues (ou 6 h avant s'il n'y en a pas).
export async function addAi(data, prev, now, log, errors) {
  const prevAi = (prev && prev.ai) || {};
  const ids = new Set(data.matches.map(m => m.id));
  const ai = {};
  for (const [id, v] of Object.entries(prevAi)) if (ids.has(id)) ai[id] = v;
  const day = new Date(now).toISOString().slice(0, 10);
  const quota = prev && prev.aiQuota && prev.aiQuota.day === day ? { ...prev.aiQuota } : { day, n: 0 };

  let writer;
  if (process.env.ANTHROPIC_API_KEY) writer = await claudeWriter();
  else if (process.env.GITHUB_TOKEN && process.env.AI_GITHUB_MODELS !== '0') writer = githubWriter(process.env.GITHUB_TOKEN, log);
  else { log('Pas de nouvelle analyse IA (ni ANTHROPIC_API_KEY ni GITHUB_TOKEN).'); return { ai, quota }; }

  let room = writer.perRun;
  if (writer.perDay) room = Math.min(room, writer.perDay - quota.n);
  if (room <= 0) { log(`IA : quota du jour atteint (${quota.n} analyses)`); return { ai, quota }; }

  const todo = data.matches
    .filter(m => m.status === 'upcoming' && m.kickoff > now && m.kickoff - now < HOURS_AHEAD * 3600e3)
    .filter(m => m.odds || m.kickoff - now < 6 * 3600e3)
    .filter(m => !ai[m.id] || ai[m.id].v !== AI_VERSION || (!ai[m.id].odds && m.odds))
    .sort((a, b) => a.kickoff - b.kickoff)
    .slice(0, room);
  if (!todo.length) return { ai, quota };

  const App = await loadSite({ ...data, ai });
  const P = App.sport().provider;
  for (const x of todo) {
    const m = P.match(x.id);
    const name = `${P.team(m.home).name} – ${P.team(m.away).name}`;
    const r = await writer.write(App.ai.INSTRUCTIONS, `Données du match :\n${App.ai.facts(m)}`);
    quota.n++;
    if (r.stop) { (r.error ? errors : { push: log }).push(`Analyse IA : ${r.stop}`); break; }
    if (r.skip) { (r.error ? errors : { push: log }).push(`Analyse IA (${name}) : ${r.skip}`); continue; }
    if (!r.text) continue;
    ai[m.id] = { text: r.text, at: now, odds: !!m.odds, v: AI_VERSION, by: writer.by };
    log(`IA (${writer.by}) : analyse de ${name}`);
  }
  return { ai, quota };
}
