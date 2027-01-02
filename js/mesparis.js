// Carnet de paris : les paris que tu as vraiment joués (bouton « J'ai joué »), suivis en direct, réglés tout seuls,
// avec le suivi de l'enveloppe (solde, rendement, stats par sport, type, bookmaker, tranche de cote) et tes règles.
(() => {
  const U = App.util, esc = U.esc;
  const h = () => App.views.h;
  const ICON = Object.fromEntries(App.sportList.map(s => [s.id, s.icon]));
  const BOOKS = ['Winamax', 'Betclic', 'Unibet', 'PMU', 'Parions Sport', 'Betsson', 'Bwin', 'ZEbet', 'PokerStars', 'Vbet', 'Olybet', 'Feelingbet', 'Genybet', 'Autre'];

  // Exécute fn avec le sport du pari actif (les fonctions de règlement lisent le sport affiché).
  function withSport(sid, fn) {
    const prev = App.sportId;
    if (prev !== sid) App.setSport(sid, false);
    try { return fn(App.sport().provider); } finally { if (prev !== sid) App.setSport(prev, false); }
  }

  // Où en est le pari en ce moment : texte, part remplie de la jauge, état (ok = gagné, ko = perdu, on = passerait, off = ne passerait pas).
  function progress(b, P, m, now) {
    const st = P.status(m, now).s;
    const sc = P.score(m, now);
    if (st === 'upcoming' || !sc) return { st, txt: 'Pas commencé', frac: 0, k: 'wait' };
    const s = b.spot, t = sc.h + sc.a, fin = st === 'ft';
    const tries = m.tries || null;
    let line = null, v = null, over = true;
    const goals = { o15: 1.5, o25: 2.5, o35: 3.5 }[s.id];
    if (goals) { line = goals; v = t; }
    if (s.id === 'u25') { line = 2.5; v = t; over = false; }
    const nm = /^n:(t|h|a|m|th|ta)([<>])(-?[\d.]+)$/.exec(s.id);
    if (nm) { v = { t, h: sc.h, a: sc.a, m: sc.h - sc.a, th: tries && tries.h, ta: tries && tries.a }[nm[1]]; line = +nm[3]; over = nm[2] === '>'; if (nm[1] === 'm') line = null; }
    const unit = App.sports[b.sid] && App.sports[b.sid].unit || (b.sid === 'basket' ? 'points' : 'buts');
    let res = fin ? withSport(b.sid, () => App.spots.judge(s, sc, App.spots.scoredOf(m), m)) : null;
    if (line != null && v != null) {
      const need = Math.floor(line) + 1;
      if (over) {
        if (v >= need) return { st, txt: `${v} ${unit} : c'est passé ✓`, frac: 1, k: 'ok' };
        if (fin) return { st, txt: `${v} sur ${need} ${unit}`, frac: v / need, k: 'ko' };
        return { st, txt: `${v} sur ${need} ${unit} · encore ${need - v}`, frac: v / need, k: 'on2' };
      }
      const max = Math.ceil(line) - 1;
      if (v > max) return { st, txt: `${v} ${unit} : trop, c'est perdu`, frac: 1, k: 'ko' };
      if (fin) return { st, txt: `${v} ${unit}, max ${max} ✓`, frac: v / Math.max(1, max), k: 'ok' };
      return { st, txt: `${v} ${unit} · encore ${max - v} de marge`, frac: v / Math.max(1, max), k: 'on' };
    }
    if (s.id === 'btts' && !fin) {
      const n = (sc.h > 0) + (sc.a > 0);
      return n === 2 ? { st, txt: 'Les deux ont marqué ✓', frac: 1, k: 'ok' } : { st, txt: `${n} équipe sur 2 a marqué`, frac: n / 2, k: 'on2' };
    }
    if (fin) return res == null ? { st, txt: 'Résultat en attente', frac: 0, k: 'wait' } : { st, txt: res ? 'Passé ✓' : 'Pas passé', frac: 1, k: res ? 'ok' : 'ko' };
    // En cours, pour les autres paris : est-ce qu'il passerait si le match s'arrêtait maintenant ?
    const now2 = withSport(b.sid, () => App.spots.judge(s, sc, App.spots.scoredOf(m), m));
    if (now2 == null) return { st, txt: 'En cours', frac: .5, k: 'on2' };
    return { st, txt: now2 ? 'Passerait si ça s’arrêtait maintenant' : 'Ne passerait pas pour l’instant', frac: now2 ? 1 : .2, k: now2 ? 'on' : 'off' };
  }

  // Règle les paris finis (gagné / perdu) avec le vrai résultat.
  function settle(now) {
    for (const b of App.store.bets()) {
      if (b.status !== 'pending' || !b.spot || !b.sid || !App.sports[b.sid]) continue;
      const P = App.sports[b.sid].provider, m = P && P.match && P.match(b.matchId);
      if (!m || P.status(m, now).s !== 'ft') continue;
      const p = progress(b, P, m, now);
      if (p.k === 'ok' || p.k === 'ko') {
        const sc = P.score(m, now);
        App.store.updateBet(b.id, { status: p.k === 'ok' ? 'won' : 'lost', settledAt: now, score: sc ? `${sc.h}-${sc.a}` : undefined });
      }
    }
  }

  const profit = b => b.status === 'won' ? b.stake * (b.odds - 1) : b.status === 'lost' ? -b.stake : 0;

  // Boutons « J'ai joué » des pages match : registre vidé à chaque affichage, un seul écouteur.
  App.playReg = [];
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-pb]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const x = App.playReg[+b.dataset.pb];
    if (x) App.playBet(x);
  });
  // ---------- Fenêtre « J'ai joué » ----------
  // Formulaires et confirmations sans les fonctions bloquées dans l'artefact (envoi de formulaire, confirm()).
  App.onForm = (f, fn) => {
    if (!f) return;
    const go = b => { if (f.reportValidity && !f.reportValidity()) return; fn({ preventDefault() {}, target: f, submitter: b }); };
    f.addEventListener('submit', e => { e.preventDefault(); go(e.submitter); });
    f.querySelectorAll('button:not([type]), button[type=submit]').forEach(b => { b.type = 'button'; b.addEventListener('click', () => go(b)); });
    f.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); go(null); } });
  };
  App.ask = (btn, label, fn) => {
    if (!btn) return;
    let t = null; const txt = btn.innerHTML;
    btn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      if (btn.dataset.armed) { clearTimeout(t); delete btn.dataset.armed; btn.classList.remove('armed'); btn.innerHTML = txt; fn(); return; }
      btn.dataset.armed = '1'; btn.classList.add('armed'); btn.textContent = label;
      t = setTimeout(() => { delete btn.dataset.armed; btn.classList.remove('armed'); btn.innerHTML = txt; }, 3500);
    });
  };
  // ---------- Enveloppes (bankrolls) : la principale vit dans les réglages, les autres dans settings.rolls ----------
  const rollList = () => {
    const st = App.store.settings();
    return [{ id: 'main', name: st.mainName || 'Principale', cap: st.capital || 1000, unit: st.unit || 1, maxDay: st.maxDay || 5, stop: st.stop || 50 }, ...(st.rolls || [])];
  };
  const activeRoll = () => { const L = rollList(), id = App.store.settings().roll; return L.find(r => r.id === id) || L[0]; };
  const rollOf = b => b.roll || 'main';
  const saveRoll = (id, v) => {
    if (id === 'main') { App.store.setSettings({ mainName: v.name, capital: v.cap, unit: v.unit, maxDay: v.maxDay, stop: v.stop, bankroll: v.cap }); return; }
    App.store.setSettings({ rolls: (App.store.settings().rolls || []).map(r => r.id === id ? { ...r, ...v } : r) });
  };
  App.rolls = { list: rollList, active: activeRoll };

  App.playBet = x => {
    let RL = activeRoll();
    const multi = rollList().length > 1;
    const st0 = RL, cap = st0.cap, unit = st0.unit, maxDay = st0.maxDay;
    // Mise conseillée : 1 unité, 2 sur un pari du match avec une vraie cote (x.stake = niveau de confiance 1 à 3).
    const units = x.top ? 2 : x.stake >= 3 ? 1.5 : 1;
    const stake = Math.max(1, Math.round(cap * unit / 100 * units * 2) / 2);
    const odds = x.odds || x.f;
    const today = App.store.bets().filter(b => rollOf(b) === RL.id && new Date(b.created).toDateString() === new Date().toDateString()).length;
    const lastBook = (App.store.bets().find(b => b.book) || {}).book || 'Winamax';
    let dlg = document.getElementById('play-dlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'play-dlg'; document.body.appendChild(dlg); }
    dlg.innerHTML = `<form method="dialog" class="pd-f">
      <span class="pd-k">${ICON[x.sid] || ''} J'ai joué ce pari</span>
      <b class="pd-l">${esc(x.label)}</b><small class="pd-m">${esc(x.match)}</small>
      <div class="pd-g"><label>Ma cote<input name="odds" inputmode="decimal" value="${esc(U.fmt(odds))}" required></label>
        <label>Ma mise (€)<input name="stake" inputmode="decimal" value="${esc(U.fmt(stake))}" required></label>
        <label class="pd-bk">Bookmaker<select name="book">${BOOKS.map(b => `<option${b === lastBook ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        ${multi ? `<label class="pd-bk">Enveloppe<select name="roll">${rollList().map(r => `<option value="${esc(r.id)}"${r.id === RL.id ? ' selected' : ''}>${esc(r.name)} (${esc(U.money(r.cap))})</option>`).join('')}</select></label>` : ''}</div>
      <p class="pd-n" data-n>Mise conseillée : ${U.fmt(units)} unité${units > 1 ? 's' : ''} (${U.money(stake)} sur ${U.money(cap)}).${x.f ? ` Ta cote doit être d'au moins <b>${U.fmt(x.f)}</b>.` : ''}</p>
      ${today >= maxDay ? `<p class="pd-w">Tu as déjà ${today} paris aujourd'hui (ta règle : ${maxDay}).</p>` : ''}
      <p class="pd-w" data-w hidden></p>
      <div class="pd-b"><button value="cancel" type="button" class="pd-c">Annuler</button><button value="ok" type="submit" class="pd-ok">Enregistrer</button></div></form>`;
    const f = dlg.querySelector('form'), warn = dlg.querySelector('[data-w]');
    const check = () => {
      const o = U.num(f.odds.value), m = U.num(f.stake.value), msg = [];
      if (x.f && o && o < x.f) msg.push(`${U.fmt(o)} est sous la cote à viser (${U.fmt(x.f)}) : sur la durée, ce pari ne rapporte pas.`);
      if (m && m > RL.cap * RL.unit / 100 * 2 + 0.001) msg.push(`${U.money(m)}, c'est plus de 2 unités (${U.money(RL.cap * RL.unit / 50)}).`);
      warn.hidden = !msg.length; warn.textContent = 'Attention : ' + msg.join(' ');
    };
    f.odds.addEventListener('input', check); f.stake.addEventListener('input', check); check();
    if (f.roll) f.roll.addEventListener('change', () => {
      RL = rollList().find(r => r.id === f.roll.value) || RL;
      const sk = Math.max(1, Math.round(RL.cap * RL.unit / 100 * units * 2) / 2);
      f.stake.value = U.fmt(sk);
      dlg.querySelector('[data-n]').innerHTML = `Mise conseillée : ${U.fmt(units)} unité${units > 1 ? 's' : ''} (${esc(U.money(sk))} sur ${esc(U.money(RL.cap))}).${x.f ? ` Ta cote doit être d'au moins <b>${U.fmt(x.f)}</b>.` : ''}`;
      check();
    });
    dlg.querySelector('.pd-c').onclick = () => dlg.close();
    App.onForm(f, e => {
      e.preventDefault();
      const o = U.num(f.odds.value), st = U.num(f.stake.value);
      if (!o || o <= 1 || !st || st <= 0) { App.toast('Cote ou mise invalide.'); return; }
      App.store.addBet({ sid: x.sid, matchId: x.matchId, spot: x.spot, match: x.match, pick: x.label, odds: o, stake: st, kickoff: x.kickoff, fair: x.f, p: x.p,
        book: f.book.value, cat: x.cat, ...(RL.id !== 'main' ? { roll: RL.id } : {}), ...(x.top ? { top: 1 } : {}), ...(x.watch ? { watch: 1 } : {}) });
      dlg.close();
      App.toast(`Ajouté au carnet${multi ? ` (${RL.name})` : ''} : ${x.label} à ${U.fmt(o)} · ${U.money(st)}`);
      if (App.updateBetCount) App.updateBetCount();
    });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    setTimeout(() => f.stake.focus(), 50);
  };

  // ---------- Page « Carnet » : suivi de l'enveloppe, comme une appli de suivi de paris ----------
  const SPORTS = () => App.sportList.filter(s => App.sports[s.id]);
  const day = t => new Date(t).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  const month = t => new Date(t).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', month: 'long', year: 'numeric' });
  const typeOf = b => b.cat || (b.spot ? 'Autre' : 'Joué ailleurs');
  const srcOf = b => b.top ? '⭐ Pari du match' : b.watch ? '👁 À surveiller' : b.spot ? 'Autre conseil du site' : 'Hors site';
  const oddsBand = o => o < 1.5 ? 'moins de 1,50' : o < 2 ? '1,50 à 1,99' : o < 3 ? '2,00 à 2,99' : o < 5 ? '3,00 à 4,99' : '5,00 et plus';
  const BANDS = ['moins de 1,50', '1,50 à 1,99', '2,00 à 2,99', '3,00 à 4,99', '5,00 et plus'];

  function rules() { return activeRoll(); }
  // État de l'enveloppe : solde, plus haut, pire baisse, série en cours.
  // Dépôts et retraits de l'enveloppe : changent le solde, pas le bénéfice ni le rendement.
  const movesOf = rollId => (App.store.settings().moves || []).filter(m => (m.roll || 'main') === rollId).sort((a, b) => a.t - b.t);
  function stats(bets) {
    const R = rules(), moves = movesOf(R.id);
    const settled = bets.filter(b => b.status === 'won' || b.status === 'lost' || b.status === 'void').sort((a, b) => (a.settledAt || a.created) - (b.settledAt || b.created));
    const ev = settled.map(b => ({ t: b.settledAt || b.created, b })).concat(moves.map(m => ({ t: m.t, m }))).sort((a, b) => a.t - b.t);
    let bal = R.cap, perf = R.cap, peak = R.cap, dd = 0, streak = 0, sk = null, best = 0, worst = 0, net = 0;
    const curve = [R.cap];
    for (const e of ev) {
      if (e.m) { bal += e.m.amt; net += e.m.amt; curve.push(Math.round(bal * 100) / 100); continue; }
      const b = e.b;
      bal += profit(b); perf += profit(b); curve.push(Math.round(bal * 100) / 100);
      // Pire baisse : mesurée sur les paris seuls (un retrait n'est pas une perte).
      peak = Math.max(peak, perf); dd = Math.max(dd, (peak - perf) / peak);
      if (b.status !== 'void') { const w = b.status === 'won'; streak = sk === w ? streak + 1 : 1; sk = w; if (w) best = Math.max(best, streak); else worst = Math.max(worst, streak); }
    }
    const base = R.cap + net;
    const real = settled.filter(b => b.status !== 'void');
    const staked = real.reduce((t, b) => t + b.stake, 0), pnl = real.reduce((t, b) => t + profit(b), 0);
    const won = real.filter(b => b.status === 'won').length;
    const avgO = real.length ? real.reduce((t, b) => t + b.odds, 0) / real.length : null;
    const pend = bets.filter(b => b.status === 'pending');
    return { R, moves, net, base, settled, real, bal, peak, dd, curve, staked, pnl, won, avgO, streak, sk, best, worst, pend,
      engaged: pend.reduce((t, b) => t + b.stake, 0), potential: pend.reduce((t, b) => t + b.stake * b.odds, 0) };
  }
  // Tableau « par … » : paris, réussite, misé, bénéfice, rendement.
  function groupTable(title, bets, key, order) {
    const g = {};
    for (const b of bets) { const k = key(b); const x = g[k] || (g[k] = { n: 0, w: 0, st: 0, pnl: 0, o: 0 }); x.n++; if (b.status === 'won') x.w++; x.st += b.stake; x.pnl += profit(b); x.o += b.odds; }
    const ks = Object.keys(g).sort(order ? (a, b) => order.indexOf(a) - order.indexOf(b) : (a, b) => g[b].st - g[a].st);
    if (!ks.length) return '';
    const max = Math.max(...ks.map(k => Math.abs(g[k].pnl)), 1);
    return `<section class="card pad cn-t"><h3>${title}</h3><table class="tbl"><thead><tr><th></th><th>Paris</th><th>Réussite</th><th>Cote moy.</th><th>Misé</th><th>Bénéfice</th><th>Rendement</th></tr></thead><tbody>
      ${ks.map(k => { const x = g[k], y = x.pnl / x.st; return `<tr><th scope="row">${esc(k)}</th><td>${x.n}</td><td>${U.pct(x.w / x.n, 0)}</td><td>${U.fmt(x.o / x.n)}</td><td>${U.money(x.st)}</td>
        <td class="cn-b ${x.pnl >= 0 ? 'up' : 'down'}"><i style="--w:${Math.round(Math.abs(x.pnl) / max * 100)}%"></i><span>${U.signedMoney(x.pnl)}</span></td><td class="${y >= 0 ? 'up' : 'down'}">${U.signedPct(y, 1)}</td></tr>`; }).join('')}
      </tbody></table></section>`;
  }

  // ---------- Objectifs ----------
  // Par enveloppe : une liste d'objectifs, chacun avec sa date de début et de fin (AAAA-MM-JJ).
  const ym = t => day(t).slice(0, 7);
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const MSHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const ymShort = k => MSHORT[+k.slice(5, 7) - 1];
  const dOf = k => new Date(k + 'T12:00:00');
  const kOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addD = (k, n) => { const d = dOf(k); d.setDate(d.getDate() + n); return kOf(d); };
  const nDays = (a, b) => Math.round((dOf(b) - dOf(a)) / 864e5) + 1;
  const dName = (k, y) => `${+k.slice(8)} ${MONTHS[+k.slice(5, 7) - 1]}${y ? ' ' + k.slice(0, 4) : ''}`;
  const dShort = k => `${+k.slice(8)} ${MSHORT[+k.slice(5, 7) - 1]}`;
  const endOfMonth = k => { const d = dOf(k); return kOf(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)); };
  function goalsOf(rollId) {
    const st = App.store.settings(), P = (st.goalsP || {})[rollId];
    if (P) return P;
    // Anciens objectifs (un par mois) : repris comme objectifs du 1er au dernier jour du mois.
    return Object.entries((st.goals || {})[rollId] || {}).filter(([, v]) => v && v.gain > 0)
      .map(([k, v]) => ({ id: 'g' + k, from: k + '-01', to: endOfMonth(k + '-01'), gain: v.gain, yield: v.yield || 0 }));
  }
  function saveGoals(rollId, list) {
    App.store.setSettings({ goalsP: { ...(App.store.settings().goalsP || {}), [rollId]: list } });
  }
  function goalCard(R0, S0, now) {
    const today = day(now), G = goalsOf(R0.id);
    const g = G.filter(x => x.from <= today && x.to >= today).slice(-1)[0] || null;
    const inP = (a, b) => S0.real.filter(x => { const k = day(x.settledAt || x.created); return k >= a && k <= b; });
    const sum = bs => bs.reduce((t, b) => t + profit(b), 0);
    // Calendrier : la période de l'objectif (jusqu'à 9 semaines), sinon le mois en cours.
    const from = g && nDays(g.from, g.to) <= 63 ? g.from : today.slice(0, 8) + '01';
    const to = g && nDays(g.from, g.to) <= 63 ? g.to : endOfMonth(today);
    const inC = inP(from, to), byDay = {};
    for (const b of inC) { const x = day(b.settledAt || b.created); const o = byDay[x] || (byDay[x] = { n: 0, pnl: 0 }); o.n++; o.pnl += profit(b); }
    const maxAbs = Math.max(1, ...Object.values(byDay).map(x => Math.abs(x.pnl)));
    const cells = [];
    for (let i = 0; i < (dOf(from).getDay() + 6) % 7; i++) cells.push('<i class="gl-c gl-e"></i>');
    for (let k = from; k <= to; k = addD(k, 1)) {
      const x = byDay[k], a = x ? Math.max(0.25, Math.abs(x.pnl) / maxAbs) : 0;
      cells.push(`<i class="gl-c${x ? (x.pnl > 0 ? ' up' : x.pnl < 0 ? ' down' : ' eq') : ''}${k === today ? ' now' : ''}${k > today ? ' fut' : ''}" style="--a:${a.toFixed(2)}" title="${dName(k)} : ${x ? `${x.n} pari${x.n > 1 ? 's' : ''}, ${U.signedMoney(x.pnl)}` : 'aucun pari réglé'}">${+k.slice(8) === 1 && k !== from ? MSHORT[+k.slice(5, 7) - 1] : +k.slice(8)}</i>`);
    }
    const cal = `<div class="gl-cal">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<b>${x}</b>`).join('')}${cells.join('')}</div>`;
    // Historique : 6 derniers mois, et les objectifs terminés.
    const d = dOf(today), hist = [];
    for (let i = 5; i >= 0; i--) {
      const kk = kOf(new Date(d.getFullYear(), d.getMonth() - i, 15, 12)).slice(0, 7), bs = S0.real.filter(b => ym(b.settledAt || b.created) === kk);
      hist.push({ k: kk, n: bs.length, pnl: sum(bs) });
    }
    const hMax = Math.max(1, ...hist.map(x => Math.abs(x.pnl)));
    const past = G.filter(x => x.to < today).slice(-6).reverse().map(x => { const p = sum(inP(x.from, x.to)); return { ...x, p, ok: p >= x.gain }; });
    const histHtml = (hist.some(x => x.n) ? `<div class="gl-hw"><small class="gl-lg">Bénéfice des 6 derniers mois</small><div class="gl-h">${hist.map(x => `<div class="gl-m${x.k === today.slice(0, 7) ? ' cur' : ''}" title="${MONTHS[+x.k.slice(5, 7) - 1]} ${x.k.slice(0, 4)} : ${x.n} pari${x.n > 1 ? 's' : ''}, ${U.signedMoney(x.pnl)}">
        <span class="gl-bar">${x.n ? `<i class="${x.pnl >= 0 ? 'up' : 'down'}" style="--h:${Math.round(Math.abs(x.pnl) / hMax * 100)}%"></i>` : ''}</span>
        <b class="${x.pnl > 0 ? 'up' : x.pnl < 0 ? 'down' : ''}">${x.n ? U.signedMoney(Math.round(x.pnl)).replace(',00', '') : '–'}</b><small>${ymShort(x.k)}</small></div>`).join('')}</div></div>` : '')
      + (past.length ? `<div class="gl-past"><small class="gl-lg">Objectifs terminés</small>${past.map(x => `<div class="gl-pi ${x.ok ? 'ok' : 'ko'}"><span>${x.ok ? '✓' : '✕'}</span><span>du ${dShort(x.from)} au ${dName(x.to, true)}</span><b class="${x.p >= 0 ? 'up' : 'down'}">${U.signedMoney(x.p)}</b><small>sur ${U.money(x.gain)}</small></div>`).join('')}</div>` : '');
    const f0 = g ? g.from : today, t0 = g ? g.to : endOfMonth(today);
    const form = `<form id="cng" class="mp-fg gl-f"${g ? ` data-id="${esc(g.id)}"` : ''}><label>Gain visé (€)<input name="gain" required inputmode="decimal" placeholder="${esc(U.fmt(Math.round(Math.max(0, S0.base) * 0.05)))}" value="${g ? esc(U.fmt(g.gain)) : ''}"></label>
        <label>Rendement visé (%)<input name="yield" inputmode="decimal" placeholder="facultatif" value="${g && g.yield ? esc(U.fmt(g.yield)) : ''}"></label>
        <label>Du<input name="from" type="date" required value="${f0}"></label><label>Au<input name="to" type="date" required value="${t0}"></label>
        <div class="gl-q" role="group" aria-label="Fin rapide">${[['Fin de semaine', addD(today, (7 - dOf(today).getDay()) % 7)], ['Fin du mois', endOfMonth(today)], ['30 jours', addD(today, 29)], ['3 mois', addD(today, 90)], ['Fin d’année', today.slice(0, 4) + '-12-31']].map(([l, v]) => `<button type="button" class="chip" data-to="${v}">${l}</button>`).join('')}</div>
        <button class="btn" type="submit">${g ? 'Enregistrer' : 'Fixer l’objectif'}</button>${g ? '<button type="button" class="btn ghost" id="cng-del">Supprimer l’objectif</button>' : ''}</form>`;
    if (!g) {
      return `<section class="card pad gl"><div class="sim-head"><h3>🎯 Objectif</h3><span class="tag">aucun en cours</span></div>
        <p class="mute">Fixe un gain à viser et choisis jusqu'à quand : le carnet suit ta progression jour par jour et garde l'historique. Raisonnable : 3 à 5 % de ton enveloppe par mois (${U.money(S0.base * 0.03)} à ${U.money(S0.base * 0.05)}).</p>
        ${form}<div class="gl-2">${cal}${histHtml ? `<div>${histHtml}</div>` : ''}</div></section>`;
    }
    const inM = inP(g.from, g.to), pnl = sum(inM), st = inM.reduce((t, b) => t + b.stake, 0);
    const len = nDays(g.from, g.to), el0 = Math.min(len, Math.max(0, nDays(g.from, today))), left = len - el0;
    const frac = pnl / g.gain, pace = el0 ? pnl / el0 * len : 0, y = st ? pnl / st : null;
    const early = el0 < 7 && el0 / len < 0.25;
    const state = pnl >= g.gain ? ['ok', '✓ Objectif atteint'] : pnl < 0 ? ['ko', 'En négatif'] : early ? ['on', 'C’est parti'] : pace >= g.gain ? ['on', 'En avance sur l’objectif'] : ['mid', 'Un peu en retard'];
    const days = Object.entries(inM.reduce((o, b) => { const k = day(b.settledAt || b.created); o[k] = (o[k] || 0) + profit(b); return o; }, {})).sort((a, b) => b[1] - a[1]);
    const bestD = days[0] && days[0][1] > 0 ? days[0] : null, worstD = days.length && days[days.length - 1][1] < 0 ? days[days.length - 1] : null;
    const sp = {};
    for (const b of inM) { const kk = b.sids && b.sids.length > 1 ? '🔀 Combiné' : `${ICON[b.sid] || '🎟'} ${(App.sportList.find(x => x.id === b.sid) || {}).name || 'Autre'}`; sp[kk] = (sp[kk] || 0) + profit(b); }
    const bestS = Object.entries(sp).sort((a, b) => b[1] - a[1])[0];
    return `<section class="card pad gl"><div class="sim-head"><h3>🎯 Objectif jusqu’au ${dName(g.to, g.to.slice(0, 4) !== today.slice(0, 4))}</h3><span class="tag gl-s ${state[0]}">${state[1]}</span></div>
      <div class="gl-top"><div class="gl-big"><small>Gagné depuis le ${dName(g.from)}</small><b class="${pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''}">${U.signedMoney(pnl)}</b><span>sur ${U.money(g.gain)} visés</span></div>
        <div class="gl-prog"><span class="gl-g"><i class="${pnl >= 0 ? 'up' : 'down'}" style="width:${Math.round(Math.min(1, Math.abs(frac)) * 100)}%"></i><em style="left:${Math.round(el0 / len * 100)}%" title="Où tu devrais être aujourd'hui pour tenir le rythme"></em></span>
          <small>${pnl >= g.gain ? `Dépassé de ${U.money(pnl - g.gain)}. Bravo : garde les mêmes mises, ne relâche pas tes règles.` : `Reste ${U.money(g.gain - pnl)} en ${left} jour${left > 1 ? 's' : ''}${early ? '' : ` · au rythme actuel : ${U.signedMoney(pace)} le ${dName(g.to)}`}`}</small></div></div>
      <div class="cn-kpis gl-k">
        ${kpi(`${inM.length}`, 'paris réglés sur la période')}
        ${kpi(y == null ? '–' : U.signedPct(y, 1), g.yield ? `rendement (visé ${U.fmt(g.yield)} %)` : 'rendement', y == null ? '' : g.yield ? (y * 100 >= g.yield ? 'up' : 'down') : y >= 0 ? 'up' : 'down')}
        ${kpi(bestD ? U.signedMoney(bestD[1]) : '–', bestD ? `meilleur jour (${dName(bestD[0])})` : 'meilleur jour', bestD ? 'up' : '')}
        ${kpi(worstD ? U.signedMoney(worstD[1]) : '–', worstD ? `pire jour (${dName(worstD[0])})` : 'pire jour', worstD ? 'down' : '')}
        ${kpi(bestS && bestS[1] > 0 ? esc(bestS[0]) : '–', bestS && bestS[1] > 0 ? `sport qui rapporte le plus (${U.signedMoney(bestS[1])})` : 'sport qui rapporte le plus')}
        ${kpi(inM.length ? U.pct(inM.filter(b => b.status === 'won').length / inM.length, 0) : '–', 'réussite')}
      </div>
      ${state[0] === 'ko' || state[0] === 'mid' ? '<p class="sp-note">Ne monte pas tes mises pour rattraper l’objectif : il se juge sur la durée, pas sur quelques jours.</p>' : ''}
      <div class="gl-2">${cal}${histHtml ? `<div>${histHtml}</div>` : ''}</div>
      <details class="gl-e2"><summary>Modifier l’objectif (montant, dates)</summary>${form}</details></section>`;
  }
  function movesCard(S0) {
    const M = S0.moves, dep = M.filter(m => m.amt > 0).reduce((t, m) => t + m.amt, 0), wd = -M.filter(m => m.amt < 0).reduce((t, m) => t + m.amt, 0);
    return `<section class="card pad mv"><div class="sim-head"><h3>💶 Dépôts et retraits</h3><span class="tag">met à jour ta bankroll</span></div>
      <form id="cnm" class="mv-f"><div class="mv-t" role="radiogroup" aria-label="Type"><label><input type="radio" name="kind" value="dep" checked><span>➕ Dépôt</span></label><label><input type="radio" name="kind" value="wd"><span>➖ Retrait</span></label></div>
        <input name="amt" required inputmode="decimal" placeholder="Montant (€)" aria-label="Montant en euros"><input name="note" maxlength="40" placeholder="Note (facultatif)" aria-label="Note">
        <input name="date" type="date" value="${day(Date.now())}" aria-label="Date"><button class="btn" type="submit">Valider</button></form>
      <div class="mv-s"><span>Départ <b>${U.money(S0.R.cap)}</b></span><span class="up">Dépôts <b>+${U.money(dep)}</b></span><span class="down">Retraits <b>−${U.money(wd)}</b></span><span>Bénéfice des paris <b class="${S0.pnl >= 0 ? 'up' : 'down'}">${U.signedMoney(S0.pnl)}</b></span><span>Solde <b>${U.money(S0.bal)}</b></span></div>
      ${M.length ? `<ul class="mv-l">${M.slice().reverse().map(m => `<li data-mv="${esc(m.id)}"><span class="mute">${new Date(m.t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</span><b class="${m.amt > 0 ? 'up' : 'down'}">${m.amt > 0 ? '➕ Dépôt ' : '➖ Retrait '}${U.money(Math.abs(m.amt))}</b><span>${esc(m.note || '')}</span><button type="button" class="mb-x" aria-label="Supprimer ce mouvement">✕</button></li>`).join('')}</ul>` : '<p class="note">Un dépôt ou un retrait change ton solde et ta mise de base, sans compter comme un gain ou une perte.</p>'}
    </section>`;
  }
  const kpi = (v, l, cls = '') => `<div class="cn-k ${cls}"><b>${v}</b><small>${l}</small></div>`;

  App.views.carnet = el => {
    const now = Date.now();
    settle(now);
    const R0 = activeRoll(), RLS = rollList();
    const bets = App.store.bets().filter(b => rollOf(b) === R0.id);
    const S0 = stats(bets), R = S0.R;
    const rollBar = `<nav class="cn-rolls" aria-label="Mes enveloppes">${RLS.map(r => `<button type="button" class="cn-roll${r.id === R0.id ? ' on' : ''}" data-roll="${esc(r.id)}">${esc(r.name)}<small>${esc(U.money(r.cap))}</small></button>`).join('')}
      <details class="cn-new"><summary>➕ Nouvelle enveloppe</summary><form id="cnn"><input name="name" required maxlength="24" placeholder="Nom (ex. Paris fun)"><input name="cap" required inputmode="decimal" placeholder="Montant (€)"><button class="btn" type="submit">Créer</button></form></details></nav>`;
    const rows = bets.map(b => {
      const S = b.sid && App.sports[b.sid], P = S && S.provider, m = P && P.match && b.matchId ? P.match(b.matchId) : null;
      const pr = m && b.spot && b.status === 'pending' ? progress(b, P, m, now) : null;
      return { b, P, m, pr, st: m ? P.status(m, now).s : null };
    });
    const live = rows.filter(r => r.b.status === 'pending' && r.m && ['live', 'ht'].includes(r.st));
    const up = rows.filter(r => r.b.status === 'pending' && !live.includes(r)).sort((a, b) => (a.b.kickoff || 0) - (b.b.kickoff || 0));
    const done = rows.filter(r => r.b.status !== 'pending').sort((a, b) => (b.b.settledAt || b.b.created) - (a.b.settledAt || a.b.created));
    const unitE = Math.round(Math.max(0, S0.base) * R.unit) / 100;

    // Rappels des règles.
    const today = bets.filter(b => day(b.created) === day(now)).length;
    const big = bets.filter(b => b.status === 'pending' && b.stake > unitE * 2 + 0.001);
    const low = S0.base > 0 && S0.bal <= S0.base * (1 - R.stop / 100);
    const alerts = [
      low && `🛑 Ton enveloppe a perdu ${R.stop} % ou plus (${U.money(S0.bal)} sur ${U.money(S0.base)} investis). Ta règle : on arrête et on fait le point avant de rejouer.`,
      today > R.maxDay && `✋ ${today} paris aujourd'hui : ta règle est de ${R.maxDay} au maximum.`,
      big.length && `⚠ ${big.length} pari${big.length > 1 ? 's' : ''} en cours au-dessus de 2 unités (${U.money(unitE * 2)}).`,
      S0.sk === false && S0.streak >= 4 && `🧊 ${S0.streak} paris perdus d'affilée : c'est normal de temps en temps. Garde la même mise, ne cherche pas à te refaire.`,
    ].filter(Boolean);

    // Cote jouée par rapport à la « cote à viser » du site.
    const withF = S0.real.filter(b => b.fair);
    const above = withF.filter(b => b.odds >= b.fair - 0.001), below = withF.filter(b => b.odds < b.fair - 0.001);
    const sub = arr => { const st = arr.reduce((t, b) => t + b.stake, 0); return st ? U.signedPct(arr.reduce((t, b) => t + profit(b), 0) / st, 1) : '–'; };

    const card = r => {
      const { b, m, pr } = r, S = b.sid && App.sports[b.sid], P = S && S.provider;
      const H = m && P.team(m.home), A = m && P.team(m.away), sc = m ? P.score(m, now) : null;
      const g = profit(b), gain = b.stake * b.odds;
      const stTag = b.status === 'won' ? `<span class="mb-st ok">Gagné ${U.signedMoney(g)}</span>` : b.status === 'lost' ? `<span class="mb-st ko">Perdu ${U.signedMoney(g)}</span>`
        : b.status === 'void' ? '<span class="mb-st">Remboursé</span>' : r.st === 'live' || r.st === 'ht' ? '<span class="mb-st lv">En direct</span>'
        : b.kickoff && b.kickoff > now ? `<span class="mb-st">dans <b data-until="${b.kickoff}"></b></span>` : '<span class="mb-st">En attente</span>';
      const meta = [b.book, b.cat, b.fair && (b.odds >= b.fair ? `✓ au-dessus de la cote à viser (${U.fmt(b.fair)})` : `✕ sous la cote à viser (${U.fmt(b.fair)})`)].filter(Boolean).join(' · ');
      return `<div class="mb ${b.status}${pr ? ' k-' + pr.k : ''}" data-id="${esc(b.id)}">
        <span class="mb-ic">${b.sids && b.sids.length > 1 ? b.sids.map(x => ICON[x] || '').join('') : ICON[b.sid] || '🎟'}</span>
        <div class="mb-c">
          <span class="mb-vs">${m ? `${h().badge(H)}<span>${esc(H.nick || H.name)}</span>${sc ? `<b>${sc.h} - ${sc.a}</b>` : '<i>–</i>'}<span>${esc(A.nick || A.name)}</span>${h().badge(A)}` : esc(b.match)}</span>
          <b class="mb-p">${esc(b.pick)}</b>${meta ? `<small class="mb-t">${esc(meta)}</small>` : ''}
          ${pr && pr.st !== 'upcoming' ? `<span class="mb-g"><i style="width:${Math.round(Math.min(1, Math.max(0, pr.frac)) * 100)}%"></i></span><small class="mb-t">${esc(pr.txt)}</small>` : ''}
        </div>
        <div class="mb-r">${stTag}<span class="mb-o"><small>${U.fmt(b.odds)} × ${U.money(b.stake)}</small><b>${b.status === 'lost' ? U.money(0) : b.status === 'void' ? U.money(b.stake) : U.money(gain)}</b></span>
          ${b.spot ? '' : `<select class="mb-sel" aria-label="Résultat"><option value="pending"${b.status === 'pending' ? ' selected' : ''}>En cours</option><option value="won"${b.status === 'won' ? ' selected' : ''}>Gagné</option><option value="lost"${b.status === 'lost' ? ' selected' : ''}>Perdu</option><option value="void"${b.status === 'void' ? ' selected' : ''}>Remboursé</option></select>`}
          <button type="button" class="mb-x" aria-label="Supprimer ce pari">✕</button></div>
        ${m ? `<a class="mb-a" href="#/match/${esc(m.id)}" aria-label="Voir le match"></a>` : ''}</div>`;
    };
    const sec = (t, list, sub2) => list.length ? `<div class="sec-h"><h2>${t}</h2><span>${sub2}</span></div><div class="mb-list">${list.map(card).join('')}</div>` : '';
    const yieldV = S0.staked ? S0.pnl / S0.staked : null;
    const curveLabels = [[0, 'départ'], [S0.curve.length - 1, 'aujourd\'hui']];

    el.innerHTML = `<section class="stad mp-h"><div class="sd-scene" aria-hidden="true"><div class="sd-floor"><i class="sd-surf"></i></div><i class="sd-beam b1"></i><i class="sd-beam b2"></i></div>
      <div class="sd-in"><div class="sd-l"><span class="sd-eyebrow">📒 ${RLS.length > 1 ? 'Enveloppe ' + esc(R0.name) : 'Ton enveloppe'}</span><h1 class="sd-title">CARNET</h1>
        <div class="mp-pnl ${S0.pnl > 0 ? 'up' : S0.pnl < 0 ? 'down' : ''}"><small>Solde</small><b>${U.money(S0.bal)}</b><em>${U.signedMoney(S0.pnl)} de bénéfice sur ${U.money(S0.base)} ${S0.moves.length ? 'investis' : 'de départ'}${S0.staked && S0.base > 0 ? ` · ${U.signedPct(S0.pnl / S0.base, 1)}` : ''}</em></div></div>
      <div class="sd-r"><div class="sd-stats"><span><b>${S0.real.length ? U.pct(S0.won / S0.real.length, 0) : '–'}</b><small>réussite (${S0.won}/${S0.real.length})</small></span><span class="${live.length ? 'lv' : ''}"><b>${live.length}</b><small>en direct</small></span><span><b>${up.length}</b><small>à venir</small></span></div>
        <div class="sd-next"><small>En jeu</small><b>${U.money(S0.engaged)}</b><span>gain possible ${U.money(S0.potential)}</span></div></div></div></section>
      ${rollBar}
      ${alerts.length ? `<section class="card pad cn-al">${alerts.map(a => `<p>${esc(a)}</p>`).join('')}</section>` : ''}
      <div class="cn-kpis">
        ${kpi(yieldV == null ? '–' : U.signedPct(yieldV, 1), 'rendement (bénéfice ÷ misé)', yieldV == null ? '' : yieldV >= 0 ? 'up' : 'down')}
        ${kpi(U.money(S0.staked), 'misé au total')}
        ${kpi(S0.avgO ? U.fmt(S0.avgO) : '–', 'cote moyenne')}
        ${kpi(S0.real.length ? `${S0.sk ? '✓' : '✕'} ${S0.streak}` : '–', 'série en cours')}
        ${kpi(S0.best || '–', 'meilleure série gagnée')}
        ${kpi(S0.dd ? '−' + U.fmt(S0.dd * 100, 0) + ' %' : '–', 'pire baisse depuis un plus haut', S0.dd >= 0.25 ? 'down' : '')}
        ${kpi(U.money(unitE), `ta mise de base (${U.fmt(R.unit)} %)`)}
        ${kpi(`${today}/${R.maxDay}`, 'paris aujourd\'hui', today > R.maxDay ? 'down' : '')}
      </div>
      ${movesCard(S0)}
      ${goalCard(R0, S0, now)}
      ${S0.curve.length > 2 ? `<section class="card pad"><div class="sim-head"><h3>Évolution de l'enveloppe</h3><span class="tag">après chaque pari réglé, dépôt ou retrait</span></div>${App.charts.lines([{ pts: S0.curve, color: S0.bal >= S0.base ? '#2fd27a' : '#e5484d', label: 'Solde', tipLabel: 'Solde' }], { h: 190, area: 1, fmt: 'money', zero: S0.base, xname: 'Mouvement', xlabels: curveLabels, label: 'Solde de l\'enveloppe', yfmt: v => U.fmt(v, 0) + ' €' })}</section>` : ''}
      ${withF.length >= 3 ? `<section class="card pad cn-clv"><h3>Ta cote par rapport à la « cote à viser »</h3>
        <div class="cn-2"><div class="up"><b>${above.length}</b><small>paris joués à la cote à viser ou mieux</small><em>rendement ${sub(above)}</em></div>
        <div class="${below.length ? 'down' : ''}"><b>${below.length}</b><small>paris joués en dessous</small><em>rendement ${sub(below)}</em></div></div>
        <p class="sp-note">Sur la durée, ce sont les paris joués au-dessus de la cote à viser qui rapportent. Si tu joues souvent en dessous, change de bookmaker ou passe ton tour.</p></section>` : ''}
      ${S0.real.length ? `<div class="sec-h"><h2>Tes statistiques</h2><span>paris réglés seulement</span></div>
        <div class="cn-grid">${groupTable('Par sport', S0.real, b => b.sids && b.sids.length > 1 ? `🔀 Combiné multi-sports` : `${ICON[b.sid] || '🎟'} ${(App.sportList.find(s => s.id === b.sid) || {}).name || 'Autre'}`)}
        ${groupTable('Par source', S0.real, srcOf)}
        ${groupTable('Par type de pari', S0.real, typeOf)}
        ${groupTable('Par bookmaker', S0.real, b => b.book || 'Non précisé')}
        ${groupTable('Par tranche de cote', S0.real, b => oddsBand(b.odds), BANDS)}
        ${groupTable('Par mois', S0.real, b => month(b.settledAt || b.created))}</div>` : ''}
      ${!bets.length ? `<section class="card pad mp-empty"><h2>Ton carnet est vide</h2><p>Sur <a href="#/jour">Quoi jouer</a> ou dans l'onglet ✦ Paris d'un match, appuie sur <b>🎟 J'ai joué</b> : le pari arrive ici, se suit en direct et se règle tout seul à la fin. Pour un pari pris ailleurs, utilise « Ajouter un pari » plus bas.</p></section>` : ''}
      ${sec('🔴 En direct', live, 'mis à jour toutes les 30 s')}${sec('À venir', up, 'dans l’ordre des matchs')}${sec('Terminés', done, `${S0.won} gagné${S0.won > 1 ? 's' : ''} sur ${S0.real.length}`)}
      <details class="card pad mp-add" id="cn-add"><summary>➕ Ajouter un pari (ou glisse ta capture d'écran)</summary>
        <label class="cn-drop" id="cn-drop"><input type="file" accept="image/*" hidden><span class="cn-di">📸</span>
          <b>Glisse ici la capture de ton ticket</b><small>ou clique pour la choisir · ou colle-la (Ctrl+V). Lue dans ton navigateur, rien n'est envoyé.</small><em class="cn-ds" hidden></em></label>
        <form id="mpf" class="mp-fg"><label>Match<input name="match" required placeholder="Lens – Lille"></label><label>Pari<input name="pick" required placeholder="Victoire Lens"></label>
          <fieldset class="cn-sp"><legend>Sport (plusieurs pour un combiné)</legend>${SPORTS().map((s, i) => `<label><input type="checkbox" name="sids" value="${s.id}"${i === 0 ? ' checked' : ''}><span>${s.icon} ${esc(s.name)}</span></label>`).join('')}</fieldset>
          <label>Bookmaker<select name="book">${BOOKS.map(b => `<option>${esc(b)}</option>`).join('')}</select></label>
          <label>Cote<input name="odds" required inputmode="decimal" placeholder="2,10"></label><label>Mise (€)<input name="stake" required inputmode="decimal" value="${esc(U.fmt(unitE))}"></label><button class="btn" type="submit">Ajouter</button></form>
        <p class="note">Ces paris-là ne se règlent pas tout seuls : choisis Gagné, Perdu ou Remboursé quand le match est fini.</p></details>
      <details class="card pad mp-add" id="cn-set"><summary>⚙️ ${RLS.length > 1 ? `Enveloppe « ${esc(R0.name)} » et ses règles` : 'Mon enveloppe et mes règles'}</summary>
        <form id="cnr" class="mp-fg"><label>Nom<input name="name" maxlength="24" value="${esc(R0.name)}"></label><label>Enveloppe de départ (€)<input name="cap" inputmode="decimal" value="${esc(U.fmt(R.cap, 0))}"></label>
          <label>Mise de base (% de l'enveloppe)<input name="unit" inputmode="decimal" value="${esc(U.fmt(R.unit))}"></label>
          <label>Paris par jour, au maximum<input name="maxDay" inputmode="numeric" value="${R.maxDay}"></label>
          <label>J'arrête si je perds (% de l'enveloppe)<input name="stop" inputmode="numeric" value="${R.stop}"></label><button class="btn" type="submit">Enregistrer</button></form>
        <p class="note">Conseillé : mise de base 1 %, jusqu'à 2 % sur un ⭐ pari du match. Jamais plus pour se refaire.</p>
        ${R0.id !== 'main' ? '<button type="button" class="btn ghost" id="cn-del">🗑 Supprimer cette enveloppe</button>' : ''}</details>
      <p class="note">${bets.length ? '<button type="button" class="btn ghost" id="cn-csv">⬇ Exporter en CSV</button> ' : ''}Ton carnet reste dans ce navigateur${App.cloud ? ' (et dans ton compte si tu es connecté)' : ''}. Ne mise que ce que tu peux perdre. Besoin d'aide : Joueurs Info Service, 09 74 75 13 13.</p>`;

    const f = el.querySelector('#mpf');
    // Capture d'écran → champs pré-remplis.
    const drop = el.querySelector('#cn-drop'), ds = drop.querySelector('.cn-ds'), fin = drop.querySelector('input');
    const scan = async file => {
      if (!file || !/^image\//.test(file.type)) return;
      if (!App.slipScan) { App.toast('Lecture des captures indisponible ici.'); return; }
      el.querySelector('#cn-add').open = true;
      drop.classList.add('busy'); ds.hidden = false; ds.textContent = 'Lecture de la capture…';
      try {
        const r = await App.slipScan.read(file, p => { ds.textContent = `Lecture de la capture… ${Math.round(p * 100)} %`; });
        if (r.match) f.match.value = r.match;
        if (r.pick) f.pick.value = r.pick;
        if (r.odds) f.odds.value = U.fmt(r.odds);
        if (r.stake) f.stake.value = U.fmt(r.stake);
        if (r.book) f.book.value = r.book;
        if (r.sids && r.sids.length) f.querySelectorAll('[name=sids]').forEach(x => { x.checked = r.sids.includes(x.value); });
        const got = [r.match && 'match', r.pick && 'pari', r.odds && 'cote', r.stake && 'mise', r.book && 'bookmaker'].filter(Boolean);
        const miss = ['match', 'pari', 'cote', 'mise'].filter(k => !got.includes(k));
        ds.textContent = got.length ? `✓ Reconnu : ${got.join(', ')}.${miss.length ? ` À compléter : ${miss.join(', ')}.` : ''} Vérifie avant d'ajouter.` : 'Rien reconnu sur cette image : remplis les champs à la main.';
        drop.classList.toggle('ok', got.length >= 3);
        (miss.length ? f[{ match: 'match', pari: 'pick', cote: 'odds', mise: 'stake' }[miss[0]]] : f.querySelector('button')).focus();
      } catch (e) { ds.textContent = 'Lecture impossible (connexion ?) : remplis les champs à la main.'; }
      finally { drop.classList.remove('busy'); }
    };
    fin.addEventListener('change', () => scan(fin.files[0]));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); scan(e.dataTransfer.files[0]); });
    if (App._cnPaste) document.removeEventListener('paste', App._cnPaste);
    App._cnPaste = e => { if (!document.getElementById('cn-drop')) return; const it = [...(e.clipboardData || {}).items || []].find(x => /^image\//.test(x.type)); if (it) scan(it.getAsFile()); };
    document.addEventListener('paste', App._cnPaste);
    App.onForm(f, e => {
      e.preventDefault();
      const o = U.num(f.odds.value), st = U.num(f.stake.value);
      if (!o || o <= 1 || !st || st <= 0) { App.toast('Cote ou mise invalide.'); return; }
      const sids = [...f.querySelectorAll('[name=sids]:checked')].map(x => x.value);
      App.store.addBet({ match: f.match.value.trim(), pick: f.pick.value.trim(), odds: o, stake: st, sid: sids[0], ...(sids.length > 1 ? { sids } : {}), book: f.book.value, ...(R0.id !== 'main' ? { roll: R0.id } : {}) });
      App.render();
    });
    const fm = el.querySelector('#cnm');
    App.onForm(fm, e => {
      e.preventDefault();
      const a = U.num(fm.amt.value);
      if (!(a > 0)) { App.toast('Montant invalide.'); return; }
      const wd = fm.querySelector('[name=kind]:checked').value === 'wd';
      if (wd && a > S0.bal + 0.001) { App.toast(`Retrait plus grand que ton solde (${U.money(S0.bal)}).`); return; }
      const d0 = fm.date.value, t = d0 && d0 !== day(Date.now()) ? Date.parse(d0 + 'T12:00:00') : Date.now();
      const mv = { id: 'm' + Date.now().toString(36), roll: R0.id, t, amt: wd ? -a : a, note: fm.note.value.trim() || undefined };
      App.store.setSettings({ moves: [...(App.store.settings().moves || []), mv] });
      App.toast(wd ? `Retrait de ${U.money(a)} enregistré` : `Dépôt de ${U.money(a)} enregistré`); App.render();
    });
    el.querySelectorAll('[data-mv]').forEach(li => App.ask(li.querySelector('.mb-x'), 'Supprimer ?', () => {
      App.store.setSettings({ moves: (App.store.settings().moves || []).filter(m => m.id !== li.dataset.mv) });
      App.render();
    }));
    const fg = el.querySelector('#cng');
    if (fg) {
      fg.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', () => {
        fg.to.value = b.dataset.to; if (!fg.from.value || fg.from.value > b.dataset.to) fg.from.value = day(now);
        fg.querySelectorAll('[data-to]').forEach(x => x.classList.toggle('on', x === b));
      }));
      App.onForm(fg, e => {
        e.preventDefault();
        const gain = U.num(fg.gain.value), yl = fg.yield.value.trim() ? U.num(fg.yield.value) : 0, from = fg.from.value, to = fg.to.value;
        if (!(gain > 0) || !(yl >= 0 && yl <= 100)) { App.toast('Gain ou rendement invalide.'); return; }
        if (!from || !to || to < from) { App.toast('La date de fin doit être après la date de début.'); return; }
        const G = goalsOf(R0.id).slice(), id = fg.dataset.id || 'g' + Date.now().toString(36), v = { id, from, to, gain, yield: yl };
        const i = G.findIndex(x => x.id === id);
        if (i >= 0) G[i] = v; else G.push(v);
        G.sort((a, b) => a.from.localeCompare(b.from));
        saveGoals(R0.id, G);
        App.toast(`Objectif enregistré jusqu’au ${dName(to, true)}`); App.render();
      });
      const gd = el.querySelector('#cng-del');
      if (gd) App.ask(gd, 'Appuie encore pour supprimer', () => { saveGoals(R0.id, goalsOf(R0.id).filter(x => x.id !== fg.dataset.id)); App.render(); });
    }
    const fr = el.querySelector('#cnr');
    App.onForm(fr, e => {
      e.preventDefault();
      const cap = U.num(fr.cap.value), unit = U.num(fr.unit.value), maxDay = Math.round(U.num(fr.maxDay.value)), stop = Math.round(U.num(fr.stop.value));
      if (!(cap > 0) || !(unit > 0 && unit <= 10) || !(maxDay >= 1) || !(stop >= 5 && stop <= 100)) { App.toast('Valeurs invalides.'); return; }
      saveRoll(R0.id, { name: (fr.name.value || '').trim() || R0.name, cap, unit, maxDay, stop });
      App.toast('Règles enregistrées'); App.render();
    });
    el.querySelectorAll('[data-roll]').forEach(b => b.addEventListener('click', () => { App.store.setSettings({ roll: b.dataset.roll }); App.render(); }));
    const fn = el.querySelector('#cnn');
    App.onForm(fn, e => {
      e.preventDefault();
      const name = fn.name.value.trim(), cap = U.num(fn.cap.value);
      if (!name || !(cap > 0)) { App.toast('Donne un nom et un montant.'); return; }
      const id = 'r' + Date.now().toString(36);
      App.store.setSettings({ rolls: [...(App.store.settings().rolls || []), { id, name, cap, unit: R0.unit, maxDay: R0.maxDay, stop: R0.stop }], roll: id });
      App.toast(`Enveloppe « ${name} » créée`); App.render();
    });
    const del = el.querySelector('#cn-del');
    if (del) App.ask(del, `Appuie encore pour supprimer « ${R0.name} »${bets.length ? ` et ses ${bets.length} pari${bets.length > 1 ? 's' : ''}` : ''}`, () => {
      for (const b of bets) App.store.removeBet(b.id);
      App.store.setSettings({ rolls: (App.store.settings().rolls || []).filter(r => r.id !== R0.id), moves: (App.store.settings().moves || []).filter(m => (m.roll || 'main') !== R0.id), roll: 'main' });
      App.render();
    });
    const csv = el.querySelector('#cn-csv');
    if (csv) csv.addEventListener('click', () => {
      const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const lines = [['date', 'sport', 'match', 'pari', 'type', 'bookmaker', 'cote', 'cote à viser', 'mise', 'résultat', 'bénéfice'].join(';')]
        .concat(bets.map(b => [new Date(b.created).toISOString().slice(0, 10), (b.sids || [b.sid || '']).join('+'), b.match, b.pick, b.cat || '', b.book || '', U.fmt(b.odds), b.fair ? U.fmt(b.fair) : '', U.fmt(b.stake), b.status, U.fmt(profit(b))].map(q).join(';')));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' }));
      a.download = 'carnet-paris.csv'; a.click();
    });
    el.querySelectorAll('.mb').forEach(c => {
      const id = c.dataset.id;
      App.ask(c.querySelector('.mb-x'), 'Supprimer ?', () => { App.store.removeBet(id); App.render(); });
      const sel = c.querySelector('.mb-sel');
      if (sel) sel.addEventListener('change', () => { App.store.updateBet(id, { status: sel.value, settledAt: Date.now() }); App.render(); });
    });
  };
  App.views.paris = App.views.carnet;
  App.myBets = { settle, progress };
})();
