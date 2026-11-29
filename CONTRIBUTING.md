# Contribuer

Merci de votre intérêt ! Les signalements de bugs, les suggestions et les corrections sont les
bienvenus. En participant, vous acceptez de respecter le [code de conduite](CODE_OF_CONDUCT.md).

## ⚠️ Données personnelles

Ce projet sert à croiser des listes de personnes avec le fichier des décès. **Ne joignez jamais
de vraies données personnelles** (CSV de personnes, extraits de résultats, captures d'écran
montrant des noms) à une issue, une pull request ou un commit. Pour illustrer un problème,
fabriquez quelques lignes fictives ou utilisez des décès du fichier INSEE public. Le
`.gitignore` exclut les `*.csv` : ne le contournez pas.

## Signaler un bug

Ouvrez une [issue](../../issues/new/choose) avec le modèle « Bug » et indiquez :

- le système et le navigateur (avec leur version) ;
- la source utilisée (`deces.txt.gz` ou téléchargement direct depuis data.gouv.fr) ;
- ce que vous attendiez et ce qui s'est passé ;
- les messages d'erreur éventuels (console du navigateur : F12, onglet « Console ») ;
- si possible, une ou deux lignes de CSV **fictives** qui reproduisent le problème.

Une faille de sécurité ne se signale pas dans une issue publique : voir [SECURITY.md](SECURITY.md).

## Proposer une évolution

Ouvrez une issue avec le modèle « Suggestion » avant d'écrire du code, pour qu'on en discute.
Les principes du projet, à garder en tête :

- **aucun serveur, aucune installation** : tout tourne dans le navigateur, à partir d'un seul
  fichier HTML, sans dépendance externe chargée à l'exécution ;
- **les seules requêtes réseau vont à data.gouv.fr** ;
- **le scoring reste aligné sur celui de matchID** : tout écart volontaire doit être documenté
  dans la section « Écarts connus » du README (et, si possible, désactivable) ;
- **le client final est sous Windows** : la mise à jour doit rester un double-clic, et
  `build-deces-file.sh` doit produire un contenu identique à `outils/mise-a-jour.ps1`.

## Préparer l'environnement et lancer les tests

Il faut Node.js 22 ou plus et un navigateur Chrome, Edge, Chromium ou Firefox.

```sh
cd tests
npm ci
npm run setup             # télécharge un fichier mensuel INSEE d'essai (~10 Mo) et vérifie son empreinte
npm test                  # syntaxe de la page, parité du scoring, test de bout en bout
npm run test:ui:firefox   # test de bout en bout dans Firefox
```

Le chemin du navigateur peut être imposé par la variable `BROWSER_PATH`. Les mêmes tests
tournent automatiquement sur chaque pull request (GitHub Actions).

## Soumettre une pull request

1. Créez une branche à partir de `main`.
2. Faites des commits ciblés, avec un message qui explique le pourquoi.
3. Vérifiez que `npm test` passe. Si vous touchez au scoring, `npm run test:score` doit rester
   à zéro écart ; si l'écart est voulu, expliquez-le dans la PR et dans le README.
4. Si vous modifiez un script de mise à jour, reportez la modification dans l'autre
   (`build-deces-file.sh` ↔ `client/outils/mise-a-jour.ps1`) : le workflow « Scripts de mise à jour »
   vérifie qu'ils produisent un contenu identique.
5. Mettez à jour le README et, si le client est concerné, `client/LISEZ-MOI.txt`.
6. Ouvrez la PR en remplissant le modèle.

### Conventions

- Textes, commentaires et messages en français.
- Fins de ligne : elles sont fixées par `.gitattributes` (CRLF pour `.cmd`, `.ps1` et
  `LISEZ-MOI.txt`, LF pour `.sh`). Ne les changez pas.
- `tests/reference/` contient des copies **non modifiées** du code de matchID : ne les éditez
  pas, sauf pour les resynchroniser avec l'amont (voir `tests/reference/README.md`).

## Licence des contributions

Le projet est sous LGPL-3.0 (voir `LICENCE` et `COPYING`). En soumettant une contribution, vous
acceptez qu'elle soit diffusée sous cette licence.

## Obtenir de l'aide

Pour une question d'utilisation, ouvrez une issue : il n'y a pas d'autre canal pour l'instant.
