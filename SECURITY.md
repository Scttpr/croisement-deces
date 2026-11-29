# Politique de sécurité

## Signaler une vulnérabilité

**N'ouvrez pas d'issue publique.** Utilisez le signalement privé de GitHub : onglet
[Security](../../security) du dépôt, puis « Report a vulnerability ». Seul le mainteneur voit
le signalement.

Merci d'indiquer :

- la partie concernée (page HTML, `Mettre a jour les deces.cmd` / `mise-a-jour.ps1`,
  `build-deces-file.sh`) ;
- les étapes pour reproduire le problème et son impact ;
- une suggestion de correction, si vous en avez une.

N'incluez aucune donnée personnelle réelle : des lignes fictives suffisent.

## Délais

Projet maintenu sur le temps libre, sans engagement contractuel. Objectifs indicatifs :

- accusé de réception sous 7 jours ;
- première évaluation sous 14 jours ;
- correctif publié dès que possible selon la gravité, puis divulgation coordonnée avec la
  personne qui a fait le signalement, que nous remercierons si elle le souhaite.

## Versions prises en charge

Seule la dernière version de la branche `main` est corrigée.

## Périmètre et points d'attention

Ce qui entre dans le périmètre :

- **la page** (`client/Croisement deces.html`) : elle lit des CSV de personnes (des données
  personnelles) dans le navigateur. Toute fuite de ces données hors du poste (requête réseau
  vers un autre domaine que data.gouv.fr, stockage persistant non prévu, injection de
  script via le contenu d'un CSV ou d'un fichier INSEE) est une vulnérabilité ;
- **les scripts de mise à jour** : `Mettre a jour les deces.cmd` lance PowerShell en
  contournant la stratégie d'exécution pour ce seul script, et les deux scripts téléchargent
  des fichiers depuis data.gouv.fr. Une exécution de code arbitraire ou une écriture hors du
  dossier prévu (à partir d'un catalogue ou d'un nom de fichier malveillant, par exemple)
  est une vulnérabilité.

Hors périmètre : la disponibilité ou le contenu des fichiers publiés par l'INSEE et
data.gouv.fr, et les postes déjà compromis.
