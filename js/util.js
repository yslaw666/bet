// Outils communs : hasard reproductible, loi de Poisson, formats français, dates.
window.App = window.App || {};

App.util = (() => {
  // Générateur pseudo-aléatoire reproductible (même graine = mêmes données).
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function poissonSample(lambda, r) {
    const L = Math.exp(-lambda);
    let k = 0, p = 1;
    do { k++; p *= r(); } while (p > L);
    return k - 1;
  }

  const FACT = [1];
  for (let i = 1; i <= 25; i++) FACT[i] = FACT[i - 1] * i;
  function poissonPmf(k, lambda) {
    return Math.exp(-lambda) * Math.pow(lambda, k) / FACT[k];
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function num(x) {
    const n = parseFloat(String(x).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  const fmt = (n, d = 2) => n.toFixed(d).replace('.', ',');
  const pct = (p, d = 1) => fmt(p * 100, d) + ' %';
  const signedPct = (v, d = 1) => (v >= 0 ? '+' : '−') + fmt(Math.abs(v) * 100, d) + ' %';
  const money = n => fmt(n, 2) + ' €';
  const signedMoney = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n), 2) + ' €';

  const pad = n => (n < 10 ? '0' : '') + n;
  function dayKey(d) {
    d = new Date(d);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function startOfDay(d) { d = new Date(d); d.setHours(0, 0, 0, 0); return d; }
  function addDays(d, n) { d = new Date(d); d.setDate(d.getDate() + n); return d; }
  function time(d) { d = new Date(d); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function keyToDate(key) { const p = key.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); }

  function dayLabel(key) {
    const now = new Date();
    if (key === dayKey(now)) return "Aujourd'hui";
    if (key === dayKey(addDays(now, 1))) return 'Demain';
    if (key === dayKey(addDays(now, -1))) return 'Hier';
    return keyToDate(key).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function shortDate(ms) {
    return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  function dayTime(ms) {
    return dayLabel(dayKey(ms)) + ' · ' + time(ms);
  }

  const hue = s => hash(s) % 360;

  return { rng, hash, poissonSample, poissonPmf, esc, num, fmt, pct, signedPct, money, signedMoney,
    dayKey, startOfDay, addDays, time, dayLabel, shortDate, dayTime, hue };
})();
