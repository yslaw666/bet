# yslaw Bet

Un site pour suivre les matchs et trouver des **value bets** : des paris dont la cote proposée
par un bookmaker est plus haute que ce que la probabilité réelle justifie.

On commence par le **football**, avec les 5 grands championnats : Ligue 1, Premier League, Liga,
Serie A et Bundesliga. Le site est prévu pour accueillir
d'autres sports ensuite (tennis, basket, rugby…).

Les données viennent de deux services :
- **football-data.org** : matchs, scores en direct, résultats ;
- **The Odds API** : cotes des bookmakers (1 / X / 2 et plus/moins de 2,5 buts).

Toutes les 15 minutes, GitHub lance `scripts/fetch-data.mjs`, qui récupère ces données et publie
le site sur **https://yslaw666.github.io/bet/**. Sans données (par exemple en ouvrant le site sur
ton PC sans les avoir téléchargées), le site passe en **mode démo** avec des matchs inventés.

## Mise en route (une seule fois, sur github.com)

1. **Les clés** (gratuites) :
   - football-data.org : crée un compte (offre Free), la clé arrive par e-mail ;
   - the-odds-api.com : choisis l'offre gratuite (500 crédits par mois), la clé arrive par e-mail.
2. **Les ajouter au dépôt** : *Settings → Secrets and variables → Actions → New repository secret*
   - `FOOTBALL_DATA_KEY` = la clé football-data.org
   - `ODDS_API_KEY` = la clé The Odds API

   Les clés restent secrètes : elles n'apparaissent ni dans le code ni sur le site.
3. **Rendre le dépôt public** (obligatoire pour GitHub Pages avec un compte gratuit) :
   *Settings → General → Danger Zone → Change visibility*. Le code et les données de matchs
   deviennent visibles ; tes paris et tes réglages restent dans ton navigateur.
4. **Activer GitHub Pages** : *Settings → Pages → Source : GitHub Actions*.
5. **Lancer une première fois** : onglet *Actions → Mise à jour du site → Run workflow*.
   Ensuite, ça tourne tout seul.

Réglages facultatifs (*Settings → Secrets and variables → Actions → onglet Variables*) :
- `ODDS_REGIONS` : groupe de bookmakers (`eu` par défaut ; liste des régions sur the-odds-api.com) ;
- `ODDS_EVERY_HOURS` : délai minimal entre deux relevés de cotes (12 par défaut).

**Crédits The Odds API** : un relevé coûte 2 crédits par championnat, soit 10 pour les 5. Les cotes
sont relevées au plus toutes les 12 h, et seulement s'il y a un match dans les 3 jours : environ 350 à
450 crédits par mois, sous la limite gratuite de 500. Le programme arrête de relever les cotes s'il reste moins de
20 crédits.

**À savoir** : GitHub met en pause les tâches automatiques d'un dépôt sans activité pendant 60 jours.
Si ça arrive, relance-les depuis l'onglet *Actions*.

## Ouvrir le site

- **En ligne** : https://yslaw666.github.io/bet/ une fois la mise en route faite.
- **Sur ton ordinateur** : récupère le dépôt puis double-clique sur `index.html`.

  ```bash
  git clone https://github.com/yslaw666/bet
  ```

  Sans données, c'est le mode démo. Pour télécharger les vraies données (Node.js 18 ou plus) :

  ```bash
  FOOTBALL_DATA_KEY=ta_cle ODDS_API_KEY=ta_cle node scripts/fetch-data.mjs
  ```

  Ajoute `DOWNLOAD_CRESTS=1` au début de la commande pour copier aussi les logos dans `data/crests/`.

  Le dossier `data/` créé reste sur ton PC : il n'est pas envoyé sur GitHub.

## Ce que fait le site

| Page | Contenu |
| --- | --- |
| **Matchs** | Matchs par jour et par championnat (5 grands + Ligue des champions), scores en direct, meilleures cotes 1 / X / 2, badge « Value », « Mes équipes » (favorites ★) en haut. |
| **Fiche match** | Prédiction (match simulé 100 000 fois) : issue et score les plus probables, scores fréquents, nombre de buts, buteurs potentiels avec photo (marque, 1er buteur, doublé, à partir des buts de la saison ; photos TheSportsDB, quelques joueurs à chaque passage), autres paris avec leur cote juste (double chance, remboursé si nul, écarts, mi-temps…). Puis valeur de chaque pari, mise conseillée, comparatif des cotes, forme, face-à-face, classement. |
| **Value bets** | Tous les paris à valeur des matchs à venir, chez tes bookmakers. |
| **Combiné** | Choisis un pari sur plusieurs matchs : vraie chance que tout passe, cote combinée chez ton meilleur bookmaker, valeur, mise conseillée. |
| **Classements** | Classement de chaque championnat (phase de ligue pour la Ligue des champions), étoile pour suivre une équipe. |
| **Bilan** | Le modèle rejoue chaque match passé avec les seuls matchs d'avant : taux de réussite, calibration, comparaison aux bookmakers, résultat des value bets signalés. |
| **Mes paris** | Suivi de tes paris (simples et combinés), réglés automatiquement avec les vrais résultats ; bénéfice, ROI, courbe de bankroll. |
| **Réglages** | Bankroll, seuil de value bet, prudence des mises (fraction de Kelly), mise maximale, mes bookmakers. |

Les réglages et les paris sont enregistrés dans le navigateur (localStorage).

## Comment sont calculées les probabilités

1. **Modèle** : pour chaque équipe, une force d'attaque et une force de défense sont calculées
   à partir des matchs déjà joués cette saison. On en déduit les buts attendus de chaque équipe,
   puis la loi de Poisson donne la probabilité de chaque score (et donc 1 / X / 2, plus/moins de
   2,5 buts, les deux équipes marquent).
2. **Marché** : on prend la médiane des probabilités des bookmakers, marge retirée.
3. **Estimation finale** : 25 % modèle + 75 % marché. Les bookmakers se trompent rarement de
   beaucoup ; ce mélange évite de voir des « value bets » partout quand le modèle se trompe.

**Valeur** = probabilité × cote − 1. Un pari est signalé au-dessus du seuil choisi (5 % par défaut).

**Mise conseillée** : critère de Kelly × fraction choisie, plafonné à un pourcentage de la bankroll.

## Organisation du code

```
index.html                     la page
css/style.css                  le style (clair / sombre automatique)
js/util.js                     outils : formats, dates, hasard, loi de Poisson
js/model.js                    modèle de prédiction et critère de Kelly
js/store.js                    réglages et paris enregistrés
js/sports/football/core.js     statut, classement, forme, face-à-face (commun démo / réel)
js/sports/football/sample.js   données d'exemple (mode démo)
js/sports/football/live.js     lecture des vraies données (data/football.js)
js/sports/football/index.js    marchés de paris et analyse du football
js/sim.js                      simulation d'un match (100 000 fois)
js/views.js                    les pages principales
js/bilan.js                    page Bilan du modèle
js/combo.js                    page Combiné
js/app.js                      navigation, bandeau, rechargement des données
scripts/fetch-data.mjs         récupération des matchs et des cotes
.github/workflows/update.yml   tâche GitHub : données toutes les 15 min + publication
```

Ligue 2 et Ligue Europa ne sont pas dans l'offre gratuite de football-data.org. Chaque championnat
ajouté coûte 2 crédits The Odds API par relevé de cotes ; sous 150 crédits restants, le script relève
les cotes deux fois moins souvent.

**Ajouter un championnat** : ajouter une ligne dans `LEAGUES` de `scripts/fetch-data.mjs` avec le
code football-data.org (ex. `SA` pour la Serie A) et la clé de sport The Odds API
(ex. `soccer_italy_serie_a`).

**Ajouter un sport** : créer `js/sports/<sport>/` sur le modèle du football, l'enregistrer dans
`App.sports`, puis retirer `soon: true` dans `App.sportList`.

## Jeu responsable

Aucun pari n'est sûr. Ne mise que ce que tu peux te permettre de perdre. Réservé aux 18 ans et plus.
Besoin d'aide : Joueurs Info Service, 09 74 75 13 13 (appel non surtaxé).
