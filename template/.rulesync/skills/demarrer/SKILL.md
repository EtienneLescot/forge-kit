---
name: demarrer
description: Démarre le build d'une intention prête. À utiliser quand l'opérateur dit « démarre l'intention #N », « construis l'issue N » ou « on attaque l'intention N ». Fige l'intention dans un changement OpenSpec, écrit la spec et implémente jusqu'à des contrôles verts sur le poste.
---

# Démarrer une intention

L'opérateur te donne le numéro d'une issue d'intention. Tu vas jusqu'à une implémentation dont les contrôles sont verts sur le poste. Ensuite, tu enchaînes avec la skill **livrer**.

## 1. Vérifier et figer

```bash
npx forge curseur
npx forge demarrer <N>
```

- Si la commande refuse parce que l'intention n'est pas `prête`, arrête-toi. Dis à l'opérateur ce qui manque, en une phrase.
- Sinon, la commande crée la branche et le changement OpenSpec. Elle y copie l'intention figée dans `intention.md`, avec son propriétaire et le niveau du curseur. Lis cette copie : elle est ta référence.
- Le nom du changement est dérivé du titre de l'issue. Pour le choisir toi-même : `--nom <verbe-objet>`, en kebab-case.

## 2. Écrire la spec

Suis le flux OpenSpec du projet (skill `openspec-propose`) pour écrire `proposal.md`, les deltas de spec, `design.md` et `tasks.md`. Récupère les consignes de chaque artefact avec `openspec instructions <artefact> --change <nom> --json`.

- **Chaque scénario métier de l'intention devient au moins un scénario de spec**, au format `#### Scenario:` avec WHEN et THEN. N'en ajoute pas qui sortent du périmètre de l'intention. N'en retire pas. Si un scénario te paraît ambigu ou faux, pose la question à l'opérateur avant d'écrire.
- Les exigences parlent de comportement observable, en français, avec SHALL ou MUST.
- Dans `tasks.md`, chaque scénario a sa tâche de test, qui cite son identifiant.
- Valide : `npx openspec validate <nom> --strict`.

## 3. Implémenter

Suis `tasks.md` (skill `openspec-apply-change`), en cochant les tâches au fur et à mesure.

- D'abord les tests, puis le code. Chaque titre de test cite l'identifiant du scénario entre crochets : `npx forge scenarios --list` les donne.
- Un scénario visible par un utilisateur a un test E2E Playwright dans `e2e/`.
- Commits en Conventional Commits, petits et fréquents. Le hook ajoute les trailers.

## 4. Vérifier sur le poste

```bash
npm run verifier
```

Tout doit être vert. Corrige jusqu'à ce que ce soit le cas, sans contourner aucun contrôle.

## 5. Archiver le changement

```bash
npx openspec archive <nom> --yes
npx openspec validate --all --strict
```

L'archivage reporte les deltas dans la spec de l'état courant (`openspec/specs/`). Il fait partie de la PR : si la PR est refusée, rien n'est fusionné.

Enchaîne ensuite avec la skill **livrer**. Si l'opérateur te pose une question en cours de route, utilise la skill **questions**.
