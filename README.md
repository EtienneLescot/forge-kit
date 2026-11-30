# forge-kit

Un kit portable pour construire du logiciel avec des agents de code, sans que personne n'ait à lire le code.

L'humain travaille sur l'intention, la spec, le comportement observable et les preuves. La confiance vient d'un socle de contrôles bloquants en CI et d'un dossier de preuves publié à chaque pull request.

Le kit assemble des briques éprouvées plutôt que d'en inventer :

| Brique | Rôle |
|---|---|
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) 2.x | La spec du système et les changements, pendant le build |
| [rulesync](https://github.com/dyoshikawa/rulesync) | Les règles, skills, sous-agents et hooks, écrits une fois, générés pour chaque CLI |
| GitHub Actions et rulesets | Le socle de contrôles bloquants |
| CodeQL, SonarQube Cloud, gitleaks, dependency-review | SAST, quality gate, secrets, dépendances |
| Playwright | La démo : une vidéo par scénario, jouée sur la preview |
| Scaleway Serverless Containers et Serverless SQL | Une preview par PR avec sa base éphémère, et la production |
| ccusage | La consommation de la CLI de l'opérateur, rattachée à chaque changement |

## Le flux

1. **L'intention** est une issue GitHub, créée avec le formulaire « Intention ». La Definition of Ready la vérifie à chaque modification.
2. **La skill « démarrer »** fige l'intention dans un changement OpenSpec, écrit la spec et implémente.
3. **La skill « livrer »** ouvre la PR, lance une revue IA indicative par un sous-agent en contexte isolé, fait passer la CI, puis fusionne ou laisse décider l'opérateur.
4. **La CI** déploie une preview, joue les scénarios E2E, et publie le dossier de preuves : le changement, la démo, les exceptions.
5. **À la fusion**, la mise en ligne part, puis la mesure du changement : durée, minutes de CI et coût IA.

## Le curseur d'autonomie

Il est lu dans `forge.config.json`, et il déplace les portes humaines sans retirer aucun contrôle.

| Niveau | Validation de l'intention | Fusion | Mise en production |
|---|---|---|---|
| `jalons` | L'opérateur ajoute l'étiquette `prête` | L'opérateur fusionne, sur la base du dossier | L'opérateur approuve l'environnement `production` |
| `tout-automatique` | Automatique si la Definition of Ready est verte | Automatique quand les contrôles sont verts | Automatique (environnement `production-auto`) |

## Le socle

Chaque contrôle est un job d'un workflow réutilisable, rendu bloquant par le ruleset `forge-socle` :

| Contrôle | Ce qu'il vérifie |
|---|---|
| `typage`, `lint`, `format`, `tests` | TypeScript, ESLint, Prettier, Vitest avec couverture |
| `sonar` | La quality gate de SonarQube Cloud sur le code nouveau |
| `codeql` | Le SAST ; le ruleset exige aussi des résultats CodeQL sans alerte grave |
| `secrets` | gitleaks sur les commits de la PR |
| `dependances` | Vulnérabilités et licences des nouvelles dépendances |
| `specs` | `openspec validate --strict`, et un seul changement actif par exigence |
| `scenarios` | Chaque scénario ajouté ou modifié est cité par au moins un test |
| `tracabilite` | Chaque commit porte les trailers `Forge-CLI`, `Forge-Model`, `Forge-Human`, `Forge-Session` |
| `proprietaire` | Le changement déclare son propriétaire et son intention ; le code ne change pas sans changement |
| `e2e` | Les scénarios E2E passent sur la preview |

**La convention des scénarios** : un test cite un scénario par son identifiant entre crochets dans son titre, par exemple `[reservation/reserver-une-salle-libre]`. L'identifiant est formé du chemin de la capacité et du nom du scénario, en minuscules, sans accents. `npx forge scenarios --list` les affiche.

## Installer le kit dans un projet

Préparez d'abord les comptes et les secrets : [docs/prerequis.md](docs/prerequis.md).

```bash
npm i -D -E github:EtienneLescot/forge-kit#v0.1.0 @fission-ai/openspec@2.2.0 rulesync@43.18.0
npx forge init --ref v0.1.0
npx forge plateforme
```

Le projet fournit les scripts `typecheck`, `lint`, `format:check`, `test:coverage` et `verifier`, un `Dockerfile`, un script `migrate.mjs` et une route de santé `/api/sante`. L'application de référence [forge-resa](https://github.com/EtienneLescot/forge-resa) montre un projet complet.

## Sécurité des workflows publics

- Aucun `pull_request_target` : le code d'une PR ne s'exécute jamais avec des secrets du dépôt.
- Les PR venant de forks ne reçoivent aucun secret : la preview et l'analyse SonarQube Cloud échouent avec un message clair, et un mainteneur reprend la PR.
- Les actions sont épinglées par empreinte de commit, et les binaires téléchargés (CLI Scaleway, gitleaks) sont vérifiés par somme de contrôle.
- Le jeton des workflows est en lecture seule par défaut ; chaque job déclare les droits dont il a besoin.
- Deux clés Scaleway, limitées au projet : celle de la CI déploie, celle de l'application ne fait que lire et écrire des données.

## Licence

Apache-2.0.
