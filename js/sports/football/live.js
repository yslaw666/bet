// Vraies données : lues dans data/football.js, fichier produit par scripts/fetch-data.mjs
// (lancé automatiquement par GitHub Actions). Si le fichier est absent, on reste en démo.
App.footballLive = () => (App.footballData ? App.footballCore(App.footballData) : null);
