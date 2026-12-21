// Configuration publique du site. Les vraies valeurs sont injectées à la publication depuis les secrets GitHub
// (SUPABASE_URL, SUPABASE_ANON_KEY) : voir .github/workflows/update.yml. Vides ici = comptes en ligne désactivés,
// le site fonctionne alors uniquement avec le stockage du navigateur.
// La clé « anon » de Supabase est prévue pour être publique (visible dans la page) : elle n'autorise que ce que
// permettent les règles de sécurité (RLS), ici « chaque personne ne voit que ses propres données ».
window.App = window.App || {};
App.config = { supabaseUrl: '', supabaseKey: '' };
