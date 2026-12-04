# Prérequis d'un projet sur forge-kit

Le kit démarre sans aucun fournisseur en dehors de la plateforme qui héberge le projet, GitHub ou GitLab. Il ne demande ni compte supplémentaire, ni clé, ni secret.

## 1. GitHub

- Un dépôt **public**. Les rulesets, CodeQL et dependency-review y sont gratuits, tout comme les minutes de GitHub Actions.
- La CLI GitHub (`gh`) connectée au compte de l'opérateur, avec le droit de pousser des workflows :

  ```bash
  gh auth refresh -h github.com -s workflow
  ```

- `npx forge plateforme` règle le reste : graphe de dépendances, étiquettes, environnements de déploiement et ruleset du socle.

## 2. Ou GitLab

- Un projet sur gitlab.com, ou sur une autre instance déclarée par `FORGE_GITLAB_URL`. Les réglages du projet sont décrits dans le [README](../README.md).
- Un **jeton d'accès personnel** avec le droit `api`, dans la variable d'environnement `GITLAB_TOKEN` du poste. Les commandes de forge passent par l'API de GitLab avec ce jeton : `forge demarrer` lit l'issue, `forge session` et le hook des commits y trouvent l'identifiant de l'opérateur pour le trailer `Forge-Human`. Ni `glab` ni `gh` ne sont demandés. Sans jeton, l'identifiant se règle à la main : `git config forge.human @nom`.
- **Git lit le dépôt avec ses propres identifiants.** `forge demarrer` lance `git fetch origin main`. Si `git fetch` fonctionne déjà sur le poste (clé SSH, Git Credential Manager), il n'y a rien à faire. Sinon, un credential helper passe à Git le jeton de `GITLAB_TOKEN`, sans l'écrire sur le disque. Dans un terminal bash (Git Bash sous Windows) :

  ```bash
  git config --global credential.https://gitlab.com.helper ""
  git config --global --add credential.https://gitlab.com.helper '!f() { if [ "$1" = get ]; then echo username=oauth2; echo "password=$GITLAB_TOKEN"; fi; }; f'
  ```

  La première ligne écarte, pour ce seul hôte, les helpers déjà déclarés, comme celui de Git pour Windows, qui demanderait un mot de passe. GitLab ne vérifie pas le nom d'utilisateur : toute valeur non vide convient. Le droit `api` d'un jeton personnel couvre Git en HTTPS. Pour une autre instance, remplacez `https://gitlab.com` par son adresse.

## 3. Le poste de l'opérateur

- Node.js 24 ou plus, et Git.
- [mise](https://mise.jdx.dev), qui installe les outils du projet et du socle aux versions déclarées : `mise install` à la racine du projet. Voir l'[ADR 0002](adr/0002-outils-par-mise.md).
- **L'agent de mise en service** (sur GitHub pour l'instant) tourne dans un terminal, depuis le dossier du projet :

  ```bash
  npx forge local
  ```

  Il interroge GitHub toutes les 15 secondes. Quand une version a passé la porte du curseur, il la construit dans `~/.forge/<propriétaire>-<dépôt>/versions/`, applique les migrations sur une base PostgreSQL locale (PGlite, données dans `~/.forge/<propriétaire>-<dépôt>/base/`), et la sert sur `http://localhost:3000`. Il rend ensuite compte à GitHub, ce qui déclenche la mesure.

  Si l'agent est arrêté, rien n'est perdu : les versions publiées l'attendent, et il les reprend au redémarrage. `npx forge local --arreter` arrête l'application et la base.

- **Essayer une PR** avant de décider (sur GitHub pour l'instant) : `npx forge essayer <numéro>` la sert sur `http://localhost:3200` avec une base en mémoire.

## 4. La sécurité de ce montage

- **Aucun runner auto-hébergé.** Sur un dépôt public, il exécuterait sur le poste du code venu de l'extérieur. L'agent, lui, ne construit que des versions de `main` qui ont passé le socle et la porte du curseur.
- **Les installations se font sans scripts** (`npm ci --ignore-scripts`).
- **Aucun secret dans le dépôt** : les PR venant de forks passent par le même chemin que les autres, preview comprise.

## Plus tard : un hébergeur

Le passage à un hébergeur (Scaleway, par exemple) ne touche que deux workflows : la preview et la publication. Le curseur, le dossier de preuves et la mesure restent tels quels.
