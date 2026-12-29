// Lecture d'une capture d'écran de ticket de pari, dans le navigateur (Tesseract, rien n'est envoyé ailleurs).
// Renvoie ce qu'on a pu reconnaître : match, pari, cote, mise, gains, bookmaker, sport. À vérifier avant d'enregistrer.
App.slipScan = (() => {
  const CDN = 'https://cdn.jsdelivr.net/npm/';
  let loading = null;
  const load = () => loading || (loading = new Promise((ok, ko) => {
    if (window.Tesseract) return ok(window.Tesseract);
    const s = document.createElement('script');
    s.src = CDN + 'tesseract.js@5/dist/tesseract.min.js';
    s.onload = () => ok(window.Tesseract); s.onerror = () => { loading = null; ko(new Error('lecteur indisponible')); };
    document.head.appendChild(s);
  }));

  const BOOKS = [['winamax', 'Winamax'], ['betclic', 'Betclic'], ['unibet', 'Unibet'], ['parions', 'Parions Sport'], ['pmu', 'PMU'], ['zebet', 'ZEbet'], ['bwin', 'Bwin'],
    ['betsson', 'Betsson'], ['pokerstars', 'PokerStars'], ['vbet', 'Vbet'], ['olybet', 'Olybet'], ['feelingbet', 'Feelingbet'], ['genybet', 'Genybet']];
  const num = s => s == null ? null : parseFloat(String(s).replace(/\s/g, '').replace(',', '.'));
  const NUM = '(\\d{1,5}(?:[ .]\\d{3})*(?:[.,]\\d{1,2})?)';
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Mots qui annoncent un pari (une ligne de sélection).
  const PICK = /(plus de|moins de|over|under|vainqueur|victoire|gagne|nul|double chance|les deux|buteur|marque|handicap|score exact|r[ée]sultat|mi-temps|total|points?|essais?|passe|jeux|sets?|qualifi|rembours|\b1n2\b|\+\d|−\d|-\d[.,]5)/i;
  const NOISE = /^(mise|cote|gains?|gain potentiel|total|paiement|ticket|pari (simple|combin)|valider|parier|r[ée]f|id|date|statut|en cours|cash ?out)/i;

  function parse(text) {
    const raw = text.replace(/\r/g, '');
    const lines = raw.split('\n').map(l => l.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(l => l.length > 1);
    const low = strip(raw);
    const out = { lines };
    const bk = BOOKS.find(([k]) => low.includes(k)); if (bk) out.book = bk[1];
    const grab = re => { const m = raw.match(re); return m ? num(m[1]) : null; };
    out.stake = grab(new RegExp('(?:mise|montant|stake|mis[ée]e?)\\s*(?:totale)?\\s*:?\\s*' + NUM + '\\s*€?', 'i'))
      ?? grab(new RegExp(NUM + '\\s*€\\s*(?:mis|de mise)', 'i'));
    out.gains = grab(new RegExp('(?:gains?|gain potentiel|gains potentiels|retour|paiement)\\s*(?:potentiels?|possibles?|estim[ée]s?)?\\s*:?\\s*' + NUM + '\\s*€?', 'i'));
    out.odds = grab(new RegExp('(?:cote|odds)\\s*(?:totale|boost[ée]e?)?\\s*:?\\s*@?\\s*(\\d{1,3}[.,]\\d{1,2})', 'i')) ?? grab(/@\s*(\d{1,3}[.,]\d{1,2})/);
    // Pas de cote écrite : gains ÷ mise, sinon le seul nombre « 1,xx – 50 » qui n'est pas un montant.
    if (!out.odds && out.stake && out.gains && out.gains > out.stake) out.odds = Math.round(out.gains / out.stake * 100) / 100;
    if (!out.odds) {
      const c = [...raw.matchAll(/(?<![\d.,])(\d{1,2}[.,]\d{2})(?!\s*€)(?![\d])/g)].map(m => num(m[1])).filter(v => v > 1 && v < 60 && v !== out.stake && v !== out.gains);
      if (c.length) out.odds = c[0];
    }
    if (!out.stake && out.gains && out.odds) out.stake = Math.round(out.gains / out.odds * 100) / 100;
    // Match(s) : « Équipe A - Équipe B ».
    // (pas « Football · Ligue 1 » : la ligne du sport et de la compétition, souvent lue « Football - Ligue 1 »)
    const SPORTL = /^(football|foot|soccer|rugby|tennis|basket(ball)?|hockey( sur glace)?|ice hockey|nba|nhl|volley(ball)?|handball)\b|\b(ligue \d|ligue des champions|premier league|liga|serie a|bundesliga|top 14|pro d2|nba|nhl|euroligue|atp|wta|coupe|championnat|journ[ée]e)\s*$/i;
    const vs = lines.filter(l => /\S{2,}.*\s[-–—]\s.*\S{2,}|\svs\.?\s|\scontre\s/i.test(l) && !/€/.test(l) && !SPORTL.test(l) && !/\d{1,2}[:/]\d{2}/.test(l.slice(0, 6)))
      .map(l => l.replace(/\s+\d{1,2}[.,]\d{2}$/, '').replace(/^[\d:/. ]+/, '').trim()).filter(l => l.length >= 5 && l.length <= 70);
    // Sélections : lignes avec un mot de pari, hors lignes « Mise », « Gains »…
    const picks = lines.filter(l => PICK.test(l) && !NOISE.test(l) && !/€/.test(l) && !vs.includes(l) && l.length <= 80)
      .map(l => l.replace(/\s*@?\s*\d{1,2}[.,]\d{2}$/, '').trim()).filter(Boolean);
    out.combo = vs.length > 1;
    out.match = out.combo ? `Combiné (${vs.length} sélections)` : vs[0] || '';
    out.pick = out.combo ? (picks.slice(0, vs.length).join(' + ') || vs.join(' + ')) : picks[0] || '';
    out.matches = vs;
    // Sport(s) : noms d'équipes du site présents dans le texte (un par match pour un combiné).
    const sportOf = txt => {
      const t = strip(txt);
      for (const sp of App.sportList) {
        const D = App[sp.id + 'Data']; if (!D || !D.teams) continue;
        for (const T of Object.values(D.teams)) {
          const n = T && strip(T.name || '');
          if (n.length >= 5 && t.includes(n)) return sp.id;
        }
      }
      return null;
    };
    try {
      const found = (vs.length ? vs : [raw]).map(sportOf).filter(Boolean);
      if (!found.length) { const g = sportOf(raw); if (g) found.push(g); }
      out.sids = [...new Set(found)];
      out.sid = out.sids[0];
    } catch (e) { out.sids = []; }
    return out;
  }

  async function read(file, onProgress) {
    const T = await load();
    const res = await T.recognize(file, 'fra', {
      langPath: CDN + '@tesseract.js-data/fra/4.0.0_best_int',
      logger: m => { if (onProgress && m.status === 'recognizing text') onProgress(m.progress); },
    });
    return parse(res.data.text || '');
  }
  return { read, parse };
})();
