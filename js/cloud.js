// Comptes et sauvegarde en ligne (facultatif), via Supabase.
// Sans configuration (js/config.js vide), tout est désactivé et le site marche avec le seul stockage du navigateur.
// Les données d'un utilisateur tiennent dans une ligne JSON de la table « user_data », que seules ses propres
// requêtes peuvent lire ou écrire (règles RLS côté Supabase).
App.cloud = (() => {
  const cfg = (App.config) || {};
  const enabled = !!(cfg.supabaseUrl && cfg.supabaseKey);
  let sb = null, user = null, ready = false, pushing = false, pushAgain = false;
  const subs = new Set();
  const emit = () => subs.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });

  async function load() {
    if (!enabled) return;
    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
      const { data } = await sb.auth.getSession();
      user = (data && data.session && data.session.user) || null;
      sb.auth.onAuthStateChange((_e, session) => {
        const was = user && user.id;
        user = (session && session.user) || null;
        if (user && user.id !== was) pull();   // nouvelle connexion : on récupère les données en ligne
        emit();
      });
      ready = true;
      if (user) await pull();
      // Dès qu'une donnée change dans le navigateur, on la renvoie en ligne (si connecté).
      App.store.onChange(() => { if (user) schedulePush(); });
      emit();
    } catch (e) { console.warn('Supabase indisponible', e); }
  }

  // Récupère la ligne de l'utilisateur et la fusionne avec ce qui est dans le navigateur.
  async function pull() {
    if (!sb || !user) return;
    try {
      const { data, error } = await sb.from('user_data').select('data').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      if (data && data.data) App.store.mergeRemote(data.data);
      await push(); // on renvoie la version fusionnée
      emit();
      if (App.render) App.render();
    } catch (e) { console.warn('Lecture Supabase', e); }
  }

  let pushTimer = null;
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(push, 800); }
  async function push() {
    if (!sb || !user) return;
    if (pushing) { pushAgain = true; return; }
    pushing = true;
    try {
      await sb.from('user_data').upsert({ user_id: user.id, data: App.store.dump(), updated_at: new Date().toISOString() });
    } catch (e) { console.warn('Écriture Supabase', e); }
    pushing = false;
    if (pushAgain) { pushAgain = false; schedulePush(); }
  }

  return {
    enabled,
    ready: () => ready,
    user: () => user,
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    async signUp(email, password) {
      if (!sb) return { error: 'Comptes non configurés.' };
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) return { error: error.message };
      // Selon le réglage Supabase, un email de confirmation peut être demandé.
      return { data, needConfirm: !(data && data.session) };
    },
    async signIn(email, password) {
      if (!sb) return { error: 'Comptes non configurés.' };
      const { error } = await sb.auth.signInWithPassword({ email, password });
      return error ? { error: error.message } : {};
    },
    async signOut() { if (sb) await sb.auth.signOut(); user = null; emit(); if (App.render) App.render(); },
    load,
  };
})();
