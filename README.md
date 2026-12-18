# yslaw Bet

Un site pour suivre les matchs et trouver des **value bets** : des paris dont la cote proposée
par un bookmaker est plus haute que ce que la probabilité réelle justifie.

On commence par le **football**. Le site est prévu pour accueillir d'autres sports ensuite
(tennis, basket, rugby…).

> ⚠️ **Mode démo** : pour l'instant, les matchs, scores et cotes sont **inventés** (générés
> automatiquement). Il ne faut pas parier en se fiant à ces données. Prochaine étape :
> brancher une vraie source de données (API).

## Ouvrir le site

Aucune installation nécessaire.

- **Sur ton ordinateur** : récupère le dépôt puis double-clique sur `index.html`.

  ```bash
  git clone https://github.com/yslaw666/bet
  ```

- **En ligne** : le site peut être publié gratuitement avec GitHub Pages
  (dans le dépôt sur GitHub : *Settings → Pages → Deploy from a branch → main*).

## Ce que fait le site

| Page | Contenu |
| --- | --- |
| **Matchs** | Matchs par jour et par championnat, scores en direct, meilleures cotes 1 / X / 2, badge « Value ». |
| **Fiche match** | Probabilités estimées, buts attendus, score le plus probable, valeur de chaque pari, mise conseillée, comparatif des cotes, forme des équipes, face-à-face, classement. |
| **Value bets** | Tous les paris à valeur des matchs à venir, du plus intéressant au moins intéressant. |
| **Classements** | Classement de chaque championnat avec la forme récente. |
| **Mes paris** | Suivi de tes paris : bénéfice, rendement (ROI), taux de réussite. |
| **Réglages** | Bankroll, seuil de value bet, prudence des mises (fraction de Kelly), mise maximale. |

Les réglages et les paris sont enregistrés dans le navigateur (localStorage).

## Comment sont calculées les probabilités

1. **Modèle** : pour chaque équipe, une force d'attaque et une force de défense sont calculées
   à partir des matchs déjà joués. On en déduit les buts attendus de chaque équipe, puis la loi
   de Poisson donne la probabilité de chaque score (et donc 1 / X / 2, plus/moins de 2,5 buts,
   les deux équipes marquent).
2. **Marché** : on prend la moyenne des cotes des bookmakers et on retire leur marge.
3. **Estimation finale** : 35 % modèle + 65 % marché. Les bookmakers se trompent rarement de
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
js/sports/football/sample.js   données d'exemple du football
js/sports/football/index.js    marchés de paris et analyse du football
js/views.js                    les pages
js/app.js                      navigation et démarrage
```

**Ajouter un sport** : créer `js/sports/<sport>/` sur le modèle du football, l'enregistrer dans
`App.sports`, puis retirer `soon: true` dans `App.sportList`.

**Brancher de vraies données** : écrire une source qui expose les mêmes fonctions que
`js/sports/football/sample.js` (`leagues`, `matchesOn`, `match`, `status`, `score`, `standings`,
`form`, `h2h`…), alimentée par une API de résultats et de cotes.

## Jeu responsable

Aucun pari n'est sûr. Ne mise que ce que tu peux te permettre de perdre. Réservé aux 18 ans et plus.
Besoin d'aide : Joueurs Info Service, 09 74 75 13 13 (appel non surtaxé).
