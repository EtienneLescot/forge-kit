# Prérequis d'un projet sur forge-kit

Le kit démarre sans aucun fournisseur en dehors de GitHub. Il ne demande ni compte supplémentaire, ni clé, ni secret.

## 1. GitHub

- Un dépôt **public**. Les rulesets, CodeQL et dependency-review y sont gratuits, tout comme les minutes de GitHub Actions.
- La CLI GitHub (`gh`) connectée au compte de l'opérateur, avec le droit de pousser des workflows :

  ```bash
  gh auth refresh -h github.com -s workflow
  ```

- `npx forge plateforme` règle le reste : graphe de dépendances, étiquettes, environnements de déploiement et ruleset du socle.

## 2. Le poste de l'opérateur

- Node.js 24 ou plus, et Git.
- [mise](https://mise.jdx.dev), qui installe les outils du projet et du socle aux versions déclarées : `mise install` à la racine du projet. Voir l'[ADR 0002](adr/0002-outils-par-mise.md).
- **L'agent de mise en service** tourne dans un terminal, depuis le dossier du projet :

  ```bash
  npx forge local
  ```

  Il interroge GitHub toutes les 15 secondes. Quand une version a passé la porte du curseur, il la construit dans `~/.forge/<propriétaire>-<dépôt>/versions/`, applique les migrations sur une base PostgreSQL locale (PGlite, données dans `~/.forge/<propriétaire>-<dépôt>/base/`), et la sert sur `http://localhost:3000`. Il rend ensuite compte à GitHub, ce qui déclenche la mesure.

  Si l'agent est arrêté, rien n'est perdu : les versions publiées l'attendent, et il les reprend au redémarrage. `npx forge local --arreter` arrête l'application et la base.

- **Essayer une PR** avant de décider : `npx forge essayer <numéro>` la sert sur `http://localhost:3200` avec une base en mémoire.

## 3. La sécurité de ce montage

- **Aucun runner auto-hébergé.** Sur un dépôt public, il exécuterait sur le poste du code venu de l'extérieur. L'agent, lui, ne construit que des versions de `main` qui ont passé le socle et la porte du curseur.
- **Les installations se font sans scripts** (`npm ci --ignore-scripts`).
- **Aucun secret dans le dépôt** : les PR venant de forks passent par le même chemin que les autres, preview comprise.

## Plus tard : un hébergeur

Le passage à un hébergeur (Scaleway, par exemple) ne touche que deux workflows : la preview et la publication. Le curseur, le dossier de preuves et la mesure restent tels quels.
