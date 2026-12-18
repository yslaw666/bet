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

  const ROUTES = { matchs: 'matchs', match: 'match', value: 'value', classements: 'classements', paris: 'paris', reglages: 'reglages' };
  const TAB_OF = { match: 'matchs' };

  App.render = () => {
    const r = parse();
    const name = ROUTES[r.parts[0]] || 'matchs';
    document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.r === (TAB_OF[name] || name)));
    App.views[name](view, r);
  };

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

  // En-tête : sélecteur de sport.
  document.getElementById('sports').innerHTML = App.sportList.map(s =>
    s.soon
      ? `<span class="sport soon" title="${s.name} : bientôt">${s.icon}<span>${s.name}</span></span>`
      : `<a class="sport on" href="#/">${s.icon}<span>${s.name}</span></a>`).join('');

  if (!App.sport().provider.demo) document.getElementById('demo').hidden = true;

  window.addEventListener('hashchange', () => { App.render(); window.scrollTo(0, 0); });

  // Les scores en direct avancent : on rafraîchit les pages de matchs toutes les 30 s.
  setInterval(() => {
    const n = parse().parts[0] || 'matchs';
    if ((n === 'matchs' || n === 'match') && !document.hidden) App.render();
  }, 30000);

  App.render();
})();
