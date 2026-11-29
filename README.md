# Croisement avec le fichier des personnes décédées

Une page HTML qui compare une liste de personnes (CSV) au
[fichier INSEE des personnes décédées](https://www.data.gouv.fr/datasets/fichier-des-personnes-decedees)
depuis 1970, avec le scoring flou de matchID. Il n'y a ni serveur, ni installation, ni dépendance
externe : le CSV est lu et comparé dans le navigateur, et les seules requêtes réseau vont à
data.gouv.fr (catalogue, fichiers INSEE, oppositions RGPD).

## Organisation

```
client/                          à remettre tel quel au client (zip)
├── Croisement deces.html        la page : double-clic, s'ouvre dans le navigateur
├── Mettre a jour les deces.cmd  télécharge / met à jour deces.txt.gz (Windows, double-clic)
├── LISEZ-MOI.txt                notice pour le client
└── outils/mise-a-jour.ps1       script lancé par le .cmd ; outils/cache/ contient les fichiers téléchargés
build-deces-file.sh              équivalent du .cmd pour Linux / macOS
tests/                           tests de développement (Node.js), inutiles au client
```

Le client n'a besoin que du dossier `client/`, d'un navigateur récent (Edge, Chrome ou Firefox 113+)
et de Windows 10 ou 11 pour la mise à jour. Pour lui préparer un zip, prenez le dossier `client/`
sans `deces.txt.gz` ni `outils/cache/`, qu'il construira lui-même au premier lancement.

## Utilisation

1. **Mise à jour du fichier des décès** : double-clic sur `Mettre a jour les deces.cmd`. Le fichier
   `deces.txt.gz` (~860 Mo) apparaît à côté de la page. La première fois prend 10 à 20 minutes ; les
   suivantes, 2 à 3 minutes, puisque seuls les nouveaux fichiers sont téléchargés.
2. **Croisement** : ouvrir `Croisement deces.html`, déposer le CSV et vérifier les colonnes détectées
   (nom de naissance, nom d'usage, prénom(s), date de naissance, et en option sexe, lieu de naissance,
   identifiant). Choisir `deces.txt.gz` comme source puis lancer : environ 45 s pour l'historique
   complet.
3. **Export** du CSV enrichi : les colonnes d'origine, plus le score et les informations INSEE.
   L'export garde le séparateur de la liste. Avec un point-virgule (Excel en français), il est
   préparé pour Excel : virgule décimale dans le score, et codes INSEE et numéros d'acte à zéro
   initial écrits `="01053"` pour qu'Excel ne les convertisse pas en nombres. Dans tous les cas, une
   cellule qu'Excel exécuterait comme formule (`=`, `+`, `-`, `@` en tête, hors nombres) est
   précédée d'une apostrophe.

La page peut aussi télécharger les fichiers directement depuis data.gouv.fr, sans passer par
`deces.txt.gz` : c'est plus lent (environ 5 min pour l'historique complet), mais rien n'est à
préparer. Elle mémorise le dernier mode choisi, signale un `deces.txt.gz` de plus de 45 jours et
affiche, après chaque croisement, la date du décès le plus récent qu'il contient.

Le score va de 0 à 1. Au-dessus de 0,75, la correspondance est généralement fiable ; entre 0,3
(seuil d'élagage de matchID) et 0,75, elle est à vérifier.

## Mise à jour du fichier des décès

`Mettre a jour les deces.cmd` lance `outils/mise-a-jour.ps1` (PowerShell, livré avec Windows) en
contournant la stratégie d'exécution des scripts pour ce seul lancement. Il accepte les options du
script, par exemple `"Mettre a jour les deces.cmd" -From 2000`. Sous Linux ou macOS (`curl`, `jq` et
`gzip` requis) :

```sh
./build-deces-file.sh -c client/outils/cache -o client/deces.txt.gz
./build-deces-file.sh -f 2000                # à partir de 2000
```

Les deux scripts font la même chose et produisent un contenu identique. Pour chaque année, ils
prennent le fichier annuel s'il existe, sinon les trimestriels puis les mensuels postérieurs au
dernier trimestre, ce qui évite les doublons. Les fichiers remplacés sont retirés du cache, et ceux
dont l'URL ne correspond pas au titre sont ignorés : en octobre 2026, `deces-2026-m09.txt` pointait
vers `deces-2025-m09.txt`. Seules les ressources hébergées sur data.gouv.fr sont téléchargées. Un
fichier en cache est retéléchargé quand son URL change : data.gouv.fr la date à chaque
republication. Les décès faisant l'objet d'une opposition RGPD sont retirés, d'après le fichier des
oppositions téléchargé à chaque mise à jour, si bien que `deces.txt.gz` en tient compte même
quand la page est utilisée hors ligne. Le fichier produit garde le format INSEE à largeur fixe.

## Origine du scoring

Le scoring est un portage de celui du projet [matchID](https://github.com/matchID-project/matchID)
(`deces-backend/src/score.ts`, licence LGPL-3.0). Une copie figée de l'original est dans
`tests/reference/`, et `tests/compare.ts` vérifie que la page donne exactement les mêmes scores
(aucun écart sur ~14 000 comparaisons). Les candidats retenus reproduisent la requête Elasticsearch
du traitement par lot de matchID (`buildAdaptativeBlockMatch`), parce que sa pénalité de
correspondances multiples en dépend. Le projet ne dépend de matchID ni à l'exécution ni pour
les tests.

Écarts connus :

- **Lieu de naissance** : il est noté sans le référentiel des communes ni la géolocalisation du
  backend, donc un peu moins finement.
- **Nom d'usage chez les hommes** : matchID ne compare le nom d'usage qu'aux décès de femmes
  (nom marital). L'option « Comparer le nom d'usage aussi pour les hommes », cochée par défaut,
  l'étend aux hommes, ce qui rattrape les noms de naissance tronqués ou erronés. Décochée, la page
  se comporte comme matchID.
- **Sans date de naissance** : une personne n'est recherchée que si son premier nom et son premier
  prénom correspondent exactement.
- **Pénalité de correspondances multiples** : quand plusieurs décès ressemblent à une personne
  (même date de naissance, prénom proche), matchID abaisse le score du meilleur candidat, parfois
  sous 0,5. La colonne « Autres candidats » signale ces cas.
- **Oppositions RGPD** : les décès qui en font l'objet sont exclus, d'après le fichier des
  oppositions de data.gouv.fr, téléchargé à chaque lancement. Hors ligne, seules les oppositions
  déjà retirées de `deces.txt.gz` lors de sa dernière mise à jour sont prises en compte.
- **Fichiers mal nommés** : les ressources dont l'URL ne correspond pas au titre sont ignorées.
  En octobre 2026, `deces-2026-m09.txt` pointait vers `deces-2025-m09.txt`.

## Tests

Les tests demandent Node.js 22 ou plus (la CI utilise Node.js 24). Les commandes sont les mêmes sous Windows, Linux et macOS :

```sh
cd tests
npm ci
npm run setup             # télécharge un fichier mensuel INSEE d'essai (~10 Mo) et vérifie son empreinte
npm test                  # syntaxe de la page, parité du scoring, test de bout en bout (Chrome, Edge ou Chromium)
npm run test:ui:firefox   # test de bout en bout dans Firefox
npm run test:live         # lecture du vrai catalogue data.gouv.fr
```

Le test de bout en bout simule le catalogue et le fichier des oppositions de data.gouv.fr, pour ne
pas dépendre du réseau : `test:live` vérifie à part que le vrai catalogue reste lisible.

Le navigateur est cherché aux emplacements habituels : Edge ou Chrome sous Windows et macOS,
`chromium` / `google-chrome` / `firefox` dans le PATH sous Linux. On peut aussi indiquer son chemin
dans la variable `BROWSER_PATH`. Sous Firefox, l'export et le mode hors ligne ne sont pas vérifiés,
car leur pilotage repose sur des commandes propres à Chromium.

Les listes de personnes (`*.csv`) et les fichiers INSEE sont exclus du dépôt par `.gitignore`.

Sur chaque push et chaque pull request, GitHub Actions lance la vérification de syntaxe, la parité
du scoring, le test de bout en bout (Chrome), la lecture du vrai catalogue (sans bloquer en cas
d'indisponibilité), ShellCheck et PSScriptAnalyzer. Quand un script de mise à jour change, et chaque
semaine, un second workflow lance les deux scripts sur une année récente et vérifie qu'ils
produisent un contenu identique.

## Aide et contributions

- **Une question, un bug, une idée** : ouvrez une [issue](../../issues/new/choose). Ne joignez
  jamais de données personnelles réelles : des lignes fictives suffisent.
- **Contribuer** : les contributions sont les bienvenues, voir [CONTRIBUTING.md](CONTRIBUTING.md).
- **Faille de sécurité** : signalement privé uniquement, voir [SECURITY.md](SECURITY.md).

Les participants s'engagent à respecter le [code de conduite](CODE_OF_CONDUCT.md).

## Licence

LGPL-3.0 (voir `LICENCE`, qui complète la GPL-3.0 reproduite dans `COPYING`), comme le scoring de
matchID dont la page est dérivée.
