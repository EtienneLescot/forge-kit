# forge-kit

Un kit portable pour construire du logiciel avec des agents de code, sans que personne n'ait à lire le code.

L'humain travaille sur l'intention, la spec, le comportement observable et les preuves. La confiance vient d'un socle de contrôles bloquants en CI et d'un dossier de preuves publié à chaque pull request.

Le kit assemble des briques éprouvées plutôt que d'en inventer :

| Brique | Rôle |
|---|---|
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) 2.x | La spec du système et les changements, pendant le build |
| [rulesync](https://github.com/dyoshikawa/rulesync) | Les règles, skills, sous-agents et hooks, écrits une fois, générés pour chaque CLI |
| GitHub Actions et rulesets | Le socle de contrôles bloquants |
| CodeQL, gitleaks, dependency-review | SAST, secrets, dépendances |
| eslint-plugin-sonarjs, diff-cover, jscpd | La quality gate en outils libres : bugs et code smells, couverture du code modifié, duplication |
| Playwright | La démo : une vidéo par scénario, jouée sur la preview ; le rendu des maquettes |
| Tokens DTCG | Le design system : les couleurs, polices et espacements, posés une fois et seuls autorisés dans le code |
| GitHub Pages | La mise en ligne publique d'un site statique, derrière la porte du curseur |
| PostgreSQL, PGlite | La base éphémère de la preview en CI, et la base de l'environnement local |
| ccusage | La consommation de la CLI de l'opérateur, rattachée à chaque changement |

Le kit ne demande aucun compte ni secret en dehors de GitHub.

`npx forge plateforme` pose les étiquettes, les environnements et le ruleset ; avec `"miseEnService": "pages"`, il active aussi GitHub Pages, publié par la CI.

## Le flux

0. **Le besoin** est une issue écrite par le métier avec ses mots (formulaire « Besoin »). La skill **« cadrer »** en tire une note de cadrage, les maquettes (skill **« maquette »**, sur le design system du projet), puis les intentions. Quand le besoin a des enjeux (argent, données personnelles, authentification, service extérieur, architecture), elle passe d'abord par une recherche sourcée (skill **« rechercher »**), des ADR et un modèle de menaces, puis une séance d'experts en sous-agents isolés (skill **« experts »**) : la porte experte.
1. **L'intention** est une issue GitHub, créée avec le formulaire « Intention ». La Definition of Ready la vérifie à chaque modification. Si l'intention touche l'interface, elle exige une maquette.
2. **La skill « démarrer »** fige l'intention dans un changement OpenSpec, écrit la spec et implémente.
3. **La skill « livrer »** ouvre la PR, lance une revue IA indicative par un sous-agent en contexte isolé, fait passer la CI, puis fusionne ou laisse décider l'opérateur.
4. **La CI** démarre une preview dans le runner, joue les scénarios E2E, et publie le dossier de preuves : le changement, la démo, les exceptions.
5. **À la fusion**, la porte du curseur s'applique, puis la version est mise en service, et la mesure suit : durée, minutes de CI et coût IA. Selon `miseEnService` dans `forge.config.json` :
   - `local` (par défaut) : la version est publiée, et l'agent du poste (`npx forge local`) la construit et la sert ;
   - la preview peut démarrer des **services de test** avant l'application, un prestataire simulé par exemple, et recevoir des variables sans secret : `preview.services`, `preview.attendre` et `preview.env` dans `forge.config.json`. Les variables de `preview.env` ne vont que dans le job de la preview (`forge config --env-preview`), jamais dans celui de la mise en service ;
   - `conteneur` : l'image de l'application (`Dockerfile` du projet) est construite et publiée sur le registre de GitHub, puis mise en service par l'hébergeur (`conteneur.hebergeur`). Les secrets déclarés (`conteneur.secrets`) viennent de l'environnement GitHub de la porte, et de lui seul ; les variables sans secret, de `conteneur.env` et des variables de cet environnement (`conteneur.variables`) ; les secrets de la seule migration, de `conteneur.migration.secrets` (voir [La mise en service en conteneur](#la-mise-en-service-en-conteneur)). Tant que l'hébergeur réel n'est pas branché (`"simule"`), ou qu'un secret manque, l'image tourne dans le runner, migrée sur une base éphémère, avec les services et les variables de simulation (`conteneur.simulation`), et passe les scénarios de fumée (`conteneur.fumee`, par défaut les tests marqués `@fumee`). La preview de chaque PR tourne déjà sur cette image (`forge image`) : ce qui est prouvé est ce qui part en production. Avant publication, l'image est contrôlée (vulnérabilités critiques corrigibles, secrets) ; elle est mise en service par son empreinte. Le retour arrière (`forge-retour-arriere`) remet en service une image déjà publiée, après la porte, avec les secrets de la porte ;
   - `pages` : le site statique est construit (`site.build`, dossier `site.dossier`) et publié sur GitHub Pages. Le site reçoit son chemin de publication dans la variable `BASE_PATH` (par exemple `/mon-depot`). La preview le sert avec `npx forge servir`, sans base de données.

## Le curseur d'autonomie

Il est lu dans `forge.config.json`, et il déplace les portes humaines sans retirer aucun contrôle.

| Niveau | Validation de l'intention | Fusion | Mise en service |
|---|---|---|---|
| `jalons` | L'opérateur ajoute l'étiquette `prête` | L'opérateur fusionne, sur la base du dossier | L'opérateur approuve l'environnement `production` |
| `tout-automatique` | Automatique si la Definition of Ready est verte | Automatique quand les contrôles sont verts | Automatique (environnement `production-auto`) |

## Le socle

Chaque contrôle est un job d'un workflow réutilisable, rendu bloquant par le ruleset `forge-socle` :

| Contrôle | Ce qu'il vérifie |
|---|---|
| `typage`, `lint`, `format`, `tests` | TypeScript, ESLint, Prettier, Vitest avec couverture |
| `qualite` | La couverture des lignes modifiées (diff-cover, 80 %) et la duplication (jscpd, 3 %) ; les bugs et code smells passent par `lint` avec les règles SonarJS. Si le projet a un design system, aucune couleur, police ou espacement écrit en dur hors des tokens (`forge tokens`) |
| `codeql` | Le SAST ; le ruleset exige aussi des résultats CodeQL sans alerte grave |
| `secrets` | gitleaks sur les commits de la PR |
| `dependances` | Vulnérabilités et licences des nouvelles dépendances |
| `specs` | `openspec validate --strict`, et un seul changement actif par exigence |
| `scenarios` | Chaque scénario ajouté ou modifié est cité par au moins un test |
| `tracabilite` | Chaque commit porte les trailers `Forge-CLI`, `Forge-Model`, `Forge-Human`, `Forge-Session` |
| `proprietaire` | Le changement déclare son propriétaire et son intention ; le code ne change pas sans changement |
| `gabarit` | Les fichiers gérés sont conformes au kit et aux distributions installés : aucun n'a été modifié à la main |
| `e2e` | Les scénarios E2E passent sur la preview, démarrée dans le runner avec un PostgreSQL éphémère |

**La convention des scénarios** : un test cite un scénario par son identifiant entre crochets dans son titre, par exemple `[reservation/reserver-une-salle-libre]`. L'identifiant est formé du chemin de la capacité et du nom du scénario, en minuscules, sans accents. `npx forge scenarios --list` les affiche.

## Installer le kit dans un projet

Voir [docs/prerequis.md](docs/prerequis.md).

```bash
npm i -D -E https://github.com/EtienneLescot/forge-kit/archive/refs/tags/v0.7.2.tar.gz @fission-ai/openspec@2.2.0 rulesync@43.18.0
npx forge init
npx forge plateforme
```

Le projet fournit les scripts `typecheck`, `lint`, `format:check`, `test:coverage`, `build` et `verifier`, un script `migrate.mjs` et une route de santé `/api/sante`. L'application de référence [forge-resa](https://github.com/EtienneLescot/forge-resa) montre un projet complet.

**Monter de version** : changer la version de la dépendance, lancer `npx forge sync`, committer le résultat.

## Le design system

Il vit dans le dépôt du projet, posé par la skill « maquette » pendant le cadrage :
- `DESIGN.md` : l'intention visuelle, en quelques sections ;
- `design/tokens.json` : les tokens au format [DTCG](https://www.designtokens.org/) ;
- `design/tokens.css` : les propriétés CSS générées par `npx forge tokens --css`, que l'application importe.

`npx forge tokens` refuse toute couleur, police ou espacement écrit en dur dans le code (`design.sources`, par défaut `src/**`), et une feuille générée qui ne suit plus les tokens.

## La mise en service en conteneur

Avec `"miseEnService": "conteneur"`, l'application et sa migration reçoivent quatre sortes de valeurs, chacune déclarée à une seule place dans `forge.config.json` :

| Clé | D'où vient la valeur | Qui la reçoit | Masquée dans les journaux |
|---|---|---|---|
| `conteneur.env` | La valeur fixe, versionnée dans `forge.config.json` | L'application et la migration | Non |
| `conteneur.variables` | Les **variables** de l'environnement GitHub de la porte (`production` ou `production-auto`) | L'application et la migration | Non |
| `conteneur.secrets` | Les **secrets** de cet environnement | L'application et la migration | Oui |
| `conteneur.migration.secrets` | Les **secrets** de cet environnement | La seule commande de migration (`conteneur.migrate`), jamais l'application | Oui |

Un exemple complet, pour une application avec sa base PostgreSQL et un prestataire de paiement :

```json
{
  "curseur": "jalons",
  "miseEnService": "conteneur",
  "conteneur": {
    "dockerfile": "Dockerfile",
    "port": 3000,
    "sante": "/api/sante",
    "migrate": "node migrate.mjs",
    "hebergeur": "simule",
    "fumee": "@fumee",
    "secrets": ["DATABASE_URL", "PAIEMENT_CLE"],
    "migration": { "secrets": ["DATABASE_MIGRATION_URL"] },
    "env": { "NB_PROXYS_CONFIANCE": "1" },
    "variables": ["SITE_URL", "PAIEMENT_API_URL"],
    "simulation": {
      "services": ["node outils/paiement-simule.mjs"],
      "attendre": ["http://localhost:4010/sante"],
      "env": {
        "PAIEMENT_CLE": "cle-de-test",
        "PAIEMENT_API_URL": "http://localhost:4010",
        "SITE_URL": "http://localhost:3000"
      }
    }
  },
  "preview": {
    "services": ["node outils/paiement-simule.mjs"],
    "attendre": ["http://localhost:4010/sante"],
    "env": {
      "PAIEMENT_CLE": "cle-de-test",
      "PAIEMENT_API_URL": "http://localhost:4010",
      "SITE_URL": "http://localhost:3000"
    }
  }
}
```

- **Le mode se décide sur les secrets seuls.** Tous ceux de `conteneur.secrets` et de `conteneur.migration.secrets` sont dans l'environnement de la porte : mode réel. Un seul manque : mode simulé, avec les services et les variables de `conteneur.simulation`.
- **En mode réel, une variable déclarée absente fait échouer la préparation** (`forge production`), qui la nomme. Les variables se créent dans *Settings > Environments > production* (ou `production-auto`) *> Environment variables*, les secrets dans *Environment secrets* du même environnement.
- **En mode simulé, `conteneur.simulation.env` l'emporte** sur `conteneur.variables` et `conteneur.env`. Une variable absente n'y fait rien échouer. Si `conteneur.simulation.env` donne une valeur à un secret de migration, elle ne va qu'à la migration.
- **Les noms** sont en majuscules (`A-Z`, `0-9`, `_`). `PORT` et `NODE_ENV`, que la forge pose, sont refusés, comme les noms réservés à la CI (`GITHUB_*`, `RUNNER_*`, `ACTIONS_*`, `NODE_OPTIONS`, `PATH`, `LD_*`). Les valeurs tiennent sur une ligne.
- **La CI** écrit deux fichiers d'environnement après la construction de l'image, jamais dedans : `production.env` pour l'application, et `migration.env` pour la migration, qui reçoit les deux. `migration.env` est supprimé une fois la migration jouée.

**Les secrets de la migration** : l'application ne tourne pas avec le compte propriétaire du schéma. La migration reçoit en plus `DATABASE_MIGRATION_URL`, l'application seulement `DATABASE_URL`. Le script de migration lit le premier, et retombe sur le second quand il manque :

```js
// migrate.mjs
const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
```

Il manque en preview, qui n'a aucun secret (`forge image --migrer` migre la base éphémère par `DATABASE_URL`), et en mode simulé sans valeur de simulation. Si `preview.env` définit un nom de `conteneur.migration.secrets`, seule la migration de la preview le reçoit. La preview ne reçoit ni `conteneur.env` ni `conteneur.variables` : ses variables sont dans `preview.env`.

**Pièges connus** :
- En local, le serveur socket de PGlite (`pglite-server`, la base de `forge local`) ne sait pas entrelacer les requêtes de plusieurs connexions : réduisez le pool de l'application à une connexion en local.
- `next dev` réécrit `AGENTS.md` quand il détecte un agent de code : restaurez le fichier, ou désactivez-le dans `next.config` avec `agentRules: false` (Next.js 16.3 et plus) et `experimental.agentUpgrade: false` ([documentation de `agentRules`](https://nextjs.org/docs/app/api-reference/config/next-config-js/agentRules)).

## Les fichiers gérés et les distributions

Le kit installe deux sortes de fichiers :
- **les fichiers gérés** (workflows appelants, hooks, règles et skills du kit, modèle de PR, formulaire d'intention) : `npx forge sync` les regénère à chaque montée de version. Ils ne se modifient pas à la main, et le contrôle `gabarit` le vérifie. La liste et les empreintes sont dans `forge.geres.json` ;
- **les fichiers du projet** (`forge.config.json`, `rulesync.jsonc`, `openspec/config.yaml`, `mise.toml`, `.prettierignore`) : copiés une seule fois par `npx forge init`, puis le projet les possède. Relancer `npx forge init` après une montée de version copie les nouveaux fichiers du projet sans toucher aux autres.

`.prettierignore` est donc au projet : `npx forge sync` ne l'écrit jamais. Celui qu'amorce le kit ignore déjà les instantanés de drizzle-kit (`drizzle/meta`), qu'il ne faut pas reformater, et les fichiers générés par OpenSpec, rulesync et la forge ; ajoutez-y vos propres chemins. Un projet installé avant la v0.8.0 qui n'en a pas le reçoit en relançant `npx forge init`.

**Les outils** s'installent par [mise](https://mise.jdx.dev) : ceux du socle sont déclarés dans le fichier géré `.config/mise/conf.d/forge.toml`, ceux du projet (dont Node) dans son `mise.toml`. Le socle GitLab les installe ainsi ; le socle GitHub y passera ensuite ([ADR 0002](docs/adr/0002-outils-par-mise.md)).

Une organisation peut publier une **distribution** du kit : un paquet npm qui dépend de forge-kit et déclare dans son `package.json` :

```json
{ "forge": { "preset": "preset.json", "gabarit": "gabarit" } }
```

- `preset.json` donne les réglages par défaut de l'organisation, au format de `forge.config.json` ;
- `gabarit/geres/` et `gabarit/projet/` ajoutent ou remplacent des fichiers du kit, selon les mêmes règles.

Le projet la déclare avec `"extends": "nom-de-la-distribution"` dans `forge.config.json`, ou l'installe d'emblée avec `npx forge init --extends nom-de-la-distribution`. Les couches s'empilent dans l'ordre : le kit, puis chaque distribution, puis le projet. Pour la configuration, les objets se fusionnent, et les tableaux et les valeurs simples sont remplacés. Le choix est expliqué dans l'[ADR 0001](docs/adr/0001-fichiers-geres-et-couches.md).

## Les plateformes

Les commandes parlent à la plateforme par un adaptateur commun, GitHub ou GitLab. La plateforme se déduit, dans l'ordre, de la variable `FORGE_PLATEFORME`, de la CI en cours, de la clé `plateforme` de `forge.config.json`, puis de l'adresse du dépôt `origin`.

| | GitHub | GitLab |
|---|---|---|
| Intention et Definition of Ready (`forge dor`) | À chaque modification de l'issue | Avec `--issue <numéro>` : la CI de GitLab ne se déclenche pas sur une issue |
| `forge demarrer`, `forge dossier`, `forge mesure-operateur` | Oui | Oui, sur la merge request |
| La skill « livrer » : `forge ouvrir`, `controles`, `revue-ia`, `diff`, `fusion-auto` | Oui, sur la pull request | Oui, sur la merge request ; la mise en service n'est pas encore disponible |
| `forge local`, `essayer`, `publier`, `retour-arriere`, `mesure`, `plateforme` | Oui | Pas encore |
| Le socle | GitHub Actions, rendu bloquant par le ruleset | GitLab CI : `.gitlab/forge/socle.yml`, inclus en `local:` par le `.gitlab-ci.yml` du projet |
| Le modèle d'intention | Formulaire d'issue | Modèle d'issue en Markdown, `.gitlab/issue_templates/Intention.md` |
| La démo (preview et E2E) | Une vidéo par scénario, en artefact lié depuis le dossier | Une capture et une vidéo par scénario, affichées dans la note de la merge request |

Sur GitLab, la skill « livrer » ouvre la MR par l'API, attend le pipeline de la MR et montre le journal des jobs en échec, publie la revue IA en note, et, en tout automatique, demande la fusion quand le pipeline réussit (`merge_when_pipeline_succeeds`). Si le jeton n'a pas le droit de fusionner, `forge fusion-auto` le dit et laisse la fusion à l'opérateur.

Sur GitLab, les commandes lisent le jeton dans `GITLAB_TOKEN` (droit `api`) ; en CI, dans la variable masquée `FORGE_GITLAB_TOKEN`, faute de quoi `CI_JOB_TOKEN` ne permet que la lecture. Ce jeton de CI publie le dossier : il lit le projet, ses merge requests et ses pipelines, écrit des notes et dépose des fichiers (un jeton à grain fin limité au projet suffit). Une instance autre que gitlab.com se déclare avec `FORGE_GITLAB_URL`.

**Installer le kit sur un projet GitLab** : `npx forge init --plateforme gitlab` (la plateforme se déduit aussi de l'adresse de `origin`). Le `.gitlab-ci.yml` appartient au projet et inclut le socle, qui est un fichier géré. Puis, dans les réglages du projet : protéger `main`, exiger un pipeline réussi avant la fusion, et ajouter la variable masquée `FORGE_GITLAB_TOKEN` pour publier le dossier de preuves.

Sur GitLab, `forge dependances` ne bloque que les failles introduites par la merge request : il audite le verrou de la branche cible et celui de la MR, sans rien installer, et signale sans bloquer celles qui existaient déjà. Ce que le socle GitLab ne fait pas encore : le SAST (CodeQL n'existe que sur GitHub) et le contrôle des licences des nouvelles dépendances.

**La démo sur GitLab** : le job `preview:e2e` tourne sur chaque merge request d'un projet qui a une configuration Playwright (`playwright.config.*`). Il construit et démarre l'application dans le job, avec un PostgreSQL éphémère, d'après les commandes de `forge config`, puis joue les scénarios E2E sur `BASE_URL`. La configuration Playwright du projet règle la vidéo avec `VIDEO` de `forge-kit/lib/demo.mjs`, et `screenshot: 'on'`. Le job du dossier reçoit les preuves en artefact, les dépose sur le projet et les affiche dans la note : la capture de fin, puis la vidéo, pour chaque scénario.

**La vidéo de démo raconte le scénario** : les tests E2E importent `test` et `expect` de `forge-kit/lib/demo.mjs`, typés pour TypeScript strict (`lib/demo.d.mts`, déclaré dans `exports`). La vidéo s'ouvre sur un carton qui reprend le scénario tel que la spec l'écrit (Étant donné, Quand, Alors). Chaque étape passée par `etape` affiche son titre le temps de la lire, `montrer` encadre ce que l'étape vérifie, et la vidéo se termine sur l'état final et le verdict. Sans cela, un test rapide sur une page statique donne une vidéo d'une seconde où il n'y a rien à voir.

## Sécurité des workflows publics

- Aucun `pull_request_target` : le code d'une PR ne s'exécute jamais avec des secrets du dépôt.
- Aucun secret dans le dépôt : les PR venant de forks passent par le même chemin que les autres.
- Les actions sont épinglées par empreinte de commit, et gitleaks est vérifié par somme de contrôle.
- Le jeton des workflows est en lecture seule par défaut ; chaque job déclare les droits dont il a besoin.
- Aucun runner auto-hébergé : l'agent du poste ne construit que des versions de `main` passées par la porte du curseur.

## Licence

Apache-2.0.
