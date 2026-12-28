// Démarrage : routes (#/…), en-tête, ajout de paris, notifications, rafraîchissement.
(() => {
  const U = App.util;
  const view = document.getElementById('view');

  function parse() {
    let h = location.hash.slice(1) || '/';
    const q = {};
    const i = h.indexOf('?');
    if (i >= 0) {
      for (const kv of h.slice(i + 1).split('&')) {
        const [k, v = ''] = kv.split('=');
        q[decodeURIComponent(k)] = decodeURIComponent(v);
      }
      h = h.slice(0, i);
    }
    return { parts: h.split('/').filter(Boolean), q };
  }

  const ROUTES = { matchs: 'matchs', match: 'match', classements: 'classements', bilan: 'bilan', equipe: 'equipe', reglages: 'reglages', paris: 'paris', jour: 'jour' };
  const TAB_OF = { match: 'matchs', equipe: 'classements' };

  // Première visite sans adresse précise : on arrive sur « Quoi jouer aujourd'hui ».
  if (!location.hash || location.hash === '#' || location.hash === '#/') history.replaceState(null, '', '#/jour');
  App.render = () => {
    const r = parse();
    const name = ROUTES[r.parts[0]] || 'matchs';
    // Fiche d'un match de l'autre sport (lien partagé) : on passe sur ce sport.
    if (name === 'match' && r.parts[1] && !App.sport().provider.match(r.parts[1])) {
      const other = Object.values(App.sports).find(x => x.provider && x.provider.match && x.provider.match(r.parts[1]));
      if (other) App.setSport(other.id, false);
    }
    sportNav(name);
    banner();
    // « Quoi jouer » est une page à part, tous sports : pas d'onglets Matchs / Classements dessous.
    document.getElementById('tabs').style.display = name === 'jour' || name === 'paris' ? 'none' : '';
    document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.r === (TAB_OF[name] || name)));
    App.views[name](view, r);
    // Animations seulement quand on change de page, pas à chaque rafraîchissement des scores.
    const key = location.hash.split('&')[0];
    if (key !== lastKey) { lastKey = key; App.fx(view); }
    App.tick();
    App.liveFx(name, r);
    if (App.updateBetCount) App.updateBetCount();
  };
  let lastKey = null;
  App.updateBetCount = () => {
    const n = App.store.bets().filter(b => b.status === 'pending').length, el = document.querySelector('.mp-n');
    if (el) { el.hidden = !n; el.textContent = n; }
  };

  // ---------- Rappels : notification 30 min avant un pari, tant que le site est ouvert ----------
  App.reminders = (() => {
    const KEY = 'yb.remind', timers = [];
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } };
    const fire = x => {
      try {
        if (window.Notification && Notification.permission === 'granted') {
          const n = new Notification(x.title, { body: x.body, tag: x.url, icon: undefined });
          n.onclick = () => { window.focus(); location.hash = x.url; n.close(); };
        }
      } catch (e) { /* pas de notification possible ici */ }
    };
    const schedule = () => {
      timers.splice(0).forEach(clearTimeout);
      const now = Date.now(), keep = load().filter(x => x.at > now - 60e3);
      localStorage.setItem(KEY, JSON.stringify(keep));
      for (const x of keep) { const dt = x.at - now; if (dt < 2 ** 31 - 1) timers.push(setTimeout(() => fire(x), Math.max(0, dt))); }
    };
    schedule();
    return {
      add(list) {
        const cur = load(), urls = new Set(cur.map(x => x.url + x.title));
        localStorage.setItem(KEY, JSON.stringify(cur.concat(list.filter(x => !urls.has(x.url + x.title)))));
        if (window.Notification && Notification.permission === 'default') Notification.requestPermission().then(schedule, schedule); else schedule();
      },
    };
  })();

  // ---------- Mode direct : score qui s'anime, « BUT ! » à l'écran quand le score bouge ----------
  const lastSc = {};
  const WORD = { football: ['BUT !', '⚽'], hockey: ['BUT !', '🏒'], rugby: [null, '🏉'] };
  App.liveFx = (name, r) => {
    let P;
    try { P = App.sport().provider; } catch (e) { return; }
    if (!P || !P.matches || !P.score) return;
    const now = Date.now(), sid = App.sportId, events = [];
    let anyLive = false;
    for (const m of P.matches()) {
      const st = P.status(m, now).s;
      if (!['live', 'ht', 'ft'].includes(st) || now - m.kickoff > 5 * 3600e3 || m.kickoff > now) continue;
      const sc = P.score(m, now);
      if (!sc || !Number.isFinite(sc.h) || !Number.isFinite(sc.a)) continue;
      if (st !== 'ft') anyLive = true;
      const k = sid + ':' + m.id, prev = lastSc[k];
      lastSc[k] = sc.h + '-' + sc.a;
      if (!prev) continue;
      const [ph, pa] = prev.split('-').map(Number);
      if (sc.h > ph) events.push({ m, side: 'h', d: sc.h - ph, sc });
      if (sc.a > pa) events.push({ m, side: 'a', d: sc.a - pa, sc });
    }
    document.body.classList.toggle('has-live', anyLive && (name === 'matchs' || name === 'match'));
    // Fiche d'un match en cours : en-tête qui pulse.
    if (name === 'match') {
      const m = P.match && P.match(r.parts[1]), st = m && P.status(m, now).s;
      const head = document.querySelector('.mhead');
      if (head) head.classList.toggle('is-live', st === 'live' || st === 'ht');
    }
    for (const ev of events) {
      document.querySelectorAll(`a[href*="/match/${ev.m.id}"] .sb-sc b, a[href*="/match/${ev.m.id}"] .mc-sc b`).forEach(b => { b.classList.remove('sc-pop'); void b.offsetWidth; b.classList.add('sc-pop'); });
      if (name === 'match' && r.parts[1] === ev.m.id) document.querySelectorAll('.mh-mid .big').forEach(b => { b.classList.remove('sc-pop'); void b.offsetWidth; b.classList.add('sc-pop'); });
    }
    const ev = events[events.length - 1], w = WORD[sid];
    if (!ev || !w || document.hidden) return;
    const T = P.team(ev.side === 'h' ? ev.m.home : ev.m.away), H = P.team(ev.m.home), A = P.team(ev.m.away);
    const word = w[0] || (ev.d >= 5 ? 'ESSAI !' : ev.d === 3 ? 'PÉNALITÉ' : ev.d === 2 ? 'TRANSFO' : 'POINTS');
    let el = document.getElementById('goal-fx');
    if (!el) { el = document.createElement('div'); el.id = 'goal-fx'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
    el.innerHTML = `<i class="gf-flash"></i><div class="gf-in"><span class="gf-ic">${w[1]}</span><b class="gf-w">${word}</b>
      <span class="gf-t">${App.views.h.badge(T, true)}<em>${U.esc ? U.esc(T.name) : T.name}</em></span>
      <span class="gf-sc">${U.esc ? U.esc(H.nick || H.name) : H.name} <b>${ev.sc.h} - ${ev.sc.a}</b> ${U.esc ? U.esc(A.nick || A.name) : A.name}</span></div>`;
    el.className = 'on';
    clearTimeout(App.liveFx.t);
    App.liveFx.t = setTimeout(() => { el.className = ''; }, 3600);
    el.onclick = () => { el.className = ''; location.hash = '#/match/' + ev.m.id; };
    if (navigator.vibrate) try { navigator.vibrate([60, 40, 120]); } catch (e) {}
  };

  // ---------- Chiffres qui défilent, jauges qui se remplissent, comptes à rebours en direct ----------
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NUM_SEL = '.sd-o b, .sd-stats b, .jh-o b, .tk-f b, .tk-v, .ring b, .rc-ring b, .mh-pn > b, .mh-mid .big, .pd-pts, .sb-pn b, .kt b, .pj-n b, .rc-f b, .sb-sc b, .jh-pick .jh-o em, .sd-o em, .db .dbv, .mlist b, .hbars .hrow b';
  const NUM_RE = /^([+\u2212-]?)(\d+(?:,\d+)?)([\s\u00a0\u202f]*(?:%|pts)?)$/;
  App.fx = root => {
    if (!root || reduce()) return;
    root.classList.remove('fx-in'); void root.offsetWidth; root.classList.add('fx-in');
    clearTimeout(App.fx.t); App.fx.t = setTimeout(() => root.classList.remove('fx-in'), 1600);
    const items = [];
    root.querySelectorAll(NUM_SEL).forEach(el => {
      if (el.closest('[data-until]') || el.dataset.until) return;
      const tn = [...el.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim());
      if (!tn) return;
      const raw = tn.nodeValue, txt = raw.trim(), mm = txt.match(NUM_RE);
      if (!mm) return;
      const dec = (mm[2].split(',')[1] || '').length, to = parseFloat(mm[2].replace(',', '.'));
      if (!isFinite(to) || to === 0) return;
      const lead = raw.slice(0, raw.indexOf(txt)), tail = raw.slice(raw.indexOf(txt) + txt.length);
      items.push({ tn, to, dec, sign: mm[1], unit: mm[3], lead, tail, from: dec ? Math.max(1, to * 0.6) * (to > 1 && dec ? 1 : 0) : 0 });
    });
    const rings = [...root.querySelectorAll('.ring .fg, .rc-ring .fg')].map(c => { const v = c.getAttribute('stroke-dasharray'); c.style.transition = 'none'; c.setAttribute('stroke-dasharray', '0 200'); return [c, v]; });
    requestAnimationFrame(() => requestAnimationFrame(() => rings.forEach(([c, v]) => { c.style.transition = ''; c.setAttribute('stroke-dasharray', v); })));
    if (!items.length) return;
    const t0 = performance.now(), D = 950;
    const step = t => {
      const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
      for (const it of items) {
        const v = it.from + (it.to - it.from) * e;
        it.tn.nodeValue = it.lead + it.sign + v.toFixed(it.dec).replace('.', ',') + it.unit + it.tail;
      }
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // Comptes à rebours : mis à jour chaque seconde.
  const cdTxt = ms => {
    if (ms <= 0) return 'maintenant';
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
    if (h >= 48) return `${Math.round(h / 24)} j`;
    return h ? `${h} h ${String(m).padStart(2, "0")}<small> ${sec} s</small>` : `${m} min<small> ${sec} s</small>`;
  };
  App.tick = () => {
    const els = document.querySelectorAll('[data-until]');
    els.forEach(el => { const html = (el.dataset.pre || '') + cdTxt(+el.dataset.until - Date.now()); if (el.innerHTML !== html) el.innerHTML = html; });
    clearTimeout(App.tick.t);
    if (els.length) App.tick.t = setTimeout(App.tick, 1000 - (Date.now() % 1000));
  };

  // « il y a 5 min », « il y a 2 h », « le 12 déc. à 14:05 »
  App.ago = ms => {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return "à l'instant";
    if (m < 60) return `il y a ${m} min`;
    if (m < 24 * 60) return `il y a ${Math.round(m / 60)} h`;
    return `le ${U.shortDate(ms)} à ${U.time(ms)}`;
  };

  // Bandeau sous l'en-tête : « Mode démo » ou heure de la dernière mise à jour des données.
  function banner() {
    const P = App.sport().provider, el = document.getElementById('demo');
    if (P.demo) {
      el.className = 'demo';
      el.innerHTML = '<b>Mode démo</b> : matchs, scores et cotes inventés, générés automatiquement. Ne parie pas sur ces données.';
    } else {
      el.className = 'updated';
      const lv = App.liveScores && App.liveScores.state;
      const alerts = (P.alerts && P.alerts()) || [];
      // Une petite pastille : « À jour · il y a 5 min » (point orange si les données ont plus de 6 h).
      const chip = document.createElement('span');
      chip.className = 'upd' + (Date.now() - P.updated > 6 * 3600e3 ? ' old' : '');
      chip.textContent = `À jour ${App.ago(P.updated)}${lv && lv.at && Date.now() - lv.at < 5 * 60e3 ? ` · direct ${App.ago(lv.at)}` : ''}`;
      el.textContent = '';
      el.appendChild(chip);
      if (alerts.length) {
        const a = document.createElement('span');
        a.className = 'alert-dot';
        a.textContent = ' ⓘ';
        a.title = `${alerts.length} correction${alerts.length > 1 ? 's' : ''} automatique${alerts.length > 1 ? 's' : ''} : données bizarres reçues des sources, corrigées par le site :\n` + alerts.join('\n');
        chip.appendChild(a);
      }
    }
    const cr = document.getElementById('credits');
    if (cr) cr.textContent = `Sources : ${App.sport().credits || 'résultats football-data.org · cotes The Odds API'}`;
  }

  App.toast = msg => {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(App.toast.timer);
    App.toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
  };

  // Bouton « + » : ajoute le pari à « Mes paris » avec la mise conseillée.
  view.addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    e.preventDefault();
    const [id, k] = b.dataset.add.split('|');
    const S = App.sport(), P = S.provider, m = P.match(id);
    const row = S.analyse(m).rows.find(x => x.mk.k === k);
    if (!row || !row.best) return;
    App.store.addBet({
      matchId: m.id, market: k, demo: !!P.demo,
      match: `${P.team(m.home).name} – ${P.team(m.away).name}`,
      pick: row.label, odds: row.best.o, book: row.best.book.name,
      stake: row.stake > 0 ? row.stake : 1,
    });
    App.toast(`Ajouté à Mes paris : ${row.label} à ${U.fmt(row.best.o)}`);
  });

  // Analyse IA à la volée : seulement dans l'artifact Claude, qui sait demander à Claude.
  // App.aiSample : undefined = pas possible ici, null = en attente, sinon la fonction qui interroge Claude.
  App.aiAnswers = new Map();
  if (window.claude && typeof window.claude.use === 'function') {
    App.aiSample = null;
    window.claude.use('sample').then(s => {
      App.aiSample = s || undefined;
      if (s) document.querySelectorAll('[data-ai-ask]').forEach(b => { b.hidden = false; });
      else App.render();
    }, () => { App.aiSample = undefined; App.render(); });
  }

  view.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai-ask]');
    if (!b || !App.aiSample) return;
    e.preventDefault();
    const m = App.sport().provider.match(b.dataset.aiAsk);
    if (!m) return;
    const ans = { text: '', done: false };
    App.aiAnswers.set(m.id, ans);
    const paint = () => {
      const card = view.querySelector('.card.ai');
      if (!card || !location.hash.includes(m.id)) return;
      card.outerHTML = App.views.aiCardFor(m);
    };
    paint();
    try {
      // Recherche web (absents, compositions probables) si Claude la propose ici.
      let web = false;
      try { web = !!(App.aiSample.limits && (await App.aiSample.limits()).webSearch); } catch (e) { /* sans recherche */ }
      ans.web = web;
      const res = await App.aiSample(App.ai.prompt(m, web), {
        cache: false,
        ...(web ? { webSearch: true } : {}),
        onText: ({ text }) => { ans.text = text; paint(); },
      });
      ans.text = res.text;
      ans.sources = (res.sources || []).map(x => ({ url: String(x.url || ''), title: String(x.title || '') }));
    } catch (err) {
      ans.error = err && err.code === 'rate_limited' ? "Trop de demandes pour le moment : réessaie dans quelques minutes."
        : err && err.code === 'not_granted' ? "L'accès à Claude n'a pas été autorisé pour cette page."
        : "L'analyse n'a pas pu être écrite. Réessaie plus tard.";
      if (err && err.code === 'not_granted') App.aiSample = undefined;
    }
    ans.done = true;
    if (!ans.text && !ans.error) ans.error = "Claude n'a rien répondu. Réessaie.";
    paint();
  });

  // Étoile : ajoute ou retire une équipe favorite.
  view.addEventListener('click', e => {
    const b = e.target.closest('[data-fav]');
    if (!b) return;
    e.preventDefault();
    const t = App.sport().provider.team(b.dataset.fav);
    const on = App.store.toggleFav(b.dataset.fav);
    App.toast(on ? `${t.name} ajouté à Mes équipes (en haut de la page Matchs)` : `${t.name} retiré de Mes équipes`);
    App.render();
  });

  // Entrée dans un sport : un rideau à ses couleurs et son terrain qui se dessine (moins d'une seconde).
  function intro(id) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.body.dataset.sport = id;
    const old = document.querySelector('.sp-intro');
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'sp-intro';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<i class="si-sweep"></i><i class="si-art"></i><i class="si-shine"></i>';
    document.body.appendChild(el);
    const st = document.querySelector('.stage3d');
    if (st) { st.classList.remove('dive'); void st.offsetWidth; st.classList.add('dive'); setTimeout(() => st.classList.remove('dive'), 1300); }
    setTimeout(() => el.remove(), 1000);
  }

  // Terrain 3D en fond : il s'incline et glisse avec le défilement, et suit un peu la souris.
  // Les cartes prennent du relief sous le pointeur (souris seulement). Rien si l'animation est réduite.
  (() => {
    const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const root = document.documentElement;
    let mx = 0, my = 0, raf = 0;
    const paint = () => {
      raf = 0;
      root.style.setProperty('--sy', Math.min(window.scrollY, 2400).toFixed(0));
      root.style.setProperty('--mx', mx.toFixed(3));
      root.style.setProperty('--my', my.toFixed(3));
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(paint); };
    if (!calm) {
      window.addEventListener('scroll', ask, { passive: true });
      const fine = window.matchMedia && matchMedia('(pointer: fine)').matches;
      if (fine) {
        window.addEventListener('pointermove', e => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; ask(); }, { passive: true });
        const TILT = '.mc, .pj, .rc-r, .potm, .story, .kt > div, .pj-kpi > div';
        document.addEventListener('pointermove', e => {
          const c = e.target.closest && e.target.closest(TILT);
          document.querySelectorAll('.tilt3d').forEach(x => { if (x !== c) { x.classList.remove('tilt3d'); x.style.removeProperty('--rx'); x.style.removeProperty('--ry'); } });
          if (!c) return;
          const r = c.getBoundingClientRect();
          c.classList.add('tilt3d');
          c.style.setProperty('--ry', (((e.clientX - r.left) / r.width - 0.5) * 7).toFixed(2) + 'deg');
          c.style.setProperty('--rx', ((0.5 - (e.clientY - r.top) / r.height) * 6).toFixed(2) + 'deg');
          c.style.setProperty('--gx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
          c.style.setProperty('--gy', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
        }, { passive: true });
      }
    }
    paint();
  })();

  // En-tête : sélecteur de sport (le choix est gardé dans le navigateur).
  function sportNav(name) {
    const jour = name === 'jour';
    document.body.dataset.sport = jour || name === 'paris' ? 'jour' : App.sportId; // ambiance (couleur, fond) du sport
    document.getElementById('sports').innerHTML = `<a class="sport pj-tab${jour ? ' on' : ''}" href="#/jour">✦<span>Quoi jouer</span></a><a class="sport mp-tab${name === 'paris' ? ' on' : ''}" href="#/paris">🎟<span>Mes paris</span><i class="mp-n" hidden></i></a>` + App.sportList.map(s =>
      s.soon || !(App.sports[s.id] && App.sports[s.id].provider)
        ? `<span class="sport soon" title="${s.name} : bientôt">${s.icon}<span>${s.name}</span></span>`
        : `<a class="sport${!jour && name !== 'paris' && App.sportId === s.id ? ' on' : ''}" href="#/" data-sport="${s.id}">${s.icon}<span>${s.name}</span></a>`).join('');
  }
  document.getElementById('sports').addEventListener('click', e => {
    const a = e.target.closest('[data-sport]');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.sport !== document.body.dataset.sport) intro(a.dataset.sport);
    App.setSport(a.dataset.sport, true);
    if (location.hash !== '#/') location.hash = '#/';
    else App.render();
    window.scrollTo(0, 0);
  });

  window.addEventListener('hashchange', () => { App.render(); window.scrollTo(0, 0); });

  // Les scores en direct avancent : on rafraîchit les pages de matchs toutes les 30 s.
  setInterval(() => {
    banner();
    const n = parse().parts[0] || 'matchs';
    if ((n === 'matchs' || n === 'match') && !document.hidden) App.render();
  }, 30000);

  // Avec les vraies données, on recharge le fichier du sport affiché toutes les 2 min pour suivre les mises à jour.
  const FILES = { football: ['data/football.js', () => App.footballLive()], rugby: ['data/rugby.js', () => App.rugbyLive()], tennis: ['data/tennis.js', () => App.tennisLive()], basket: ['data/basket.js', () => App.basketLive()], volley: ['data/volley.js', () => App.volleyLive()], hockey: ['data/hockey.js', () => App.hockeyLive()] };
  function reloadData() {
    const id = App.sportId, f = FILES[id];
    if (document.hidden || !f || App.sport().provider.demo) return;
    const s = document.createElement('script');
    s.src = f[0] + '?v=' + Date.now();
    s.onload = () => {
      const live = f[1]();
      if (live && live.updated !== App.sports[id].provider.updated) {
        App.sports[id].provider = live;
        if (App.sportId === id) App.render();
        if (App.liveScores) App.liveScores.tick();
      }
      s.remove();
    };
    s.onerror = () => s.remove();
    document.head.appendChild(s);
  }
  setInterval(reloadData, 120000);

  App.banner = banner;
  App.render();
  if (App.liveScores) App.liveScores.start();
  // Comptes / sauvegarde en ligne (si configuré) : chargé après le premier rendu pour ne pas ralentir l'affichage.
  if (App.cloud && App.cloud.enabled) App.cloud.load();
})();
