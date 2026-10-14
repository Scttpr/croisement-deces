# Scoring de référence

`score.ts`, `masks.ts` et `communes.ts` sont des copies non modifiées de
`packages/deces-backend/src` du projet [matchID](https://github.com/matchID-project/matchID)
(commit `c2c146f2`, 10/10/2026), sous licence LGPL-3.0 (voir `../../LICENCE`).

Ils servent uniquement aux tests : `../compare.ts` vérifie que le portage de `client/Croisement deces.html`
donne exactement les mêmes scores. Les autres fichiers de ce dossier remplacent les dépendances
du backend dont le scoring n'a pas besoin : types, journalisation, chronométrage, et un
référentiel des communes vide, puisque la page ne l'embarque pas.

Pour suivre une évolution du scoring amont, recopier ces trois fichiers, relancer
`npm run test:score`, puis reporter les écarts dans `client/Croisement deces.html`.
