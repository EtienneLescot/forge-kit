# ADR 0001 : fichiers gérés, fichiers du projet et couches de distribution

- **Statut** : accepté
- **Date** : 02/12/2026

## Contexte

Jusqu'à la version 0.2, `forge init` copiait le gabarit une seule fois et sautait les fichiers déjà présents. Chaque projet devenait une copie du gabarit qui divergeait dès la version suivante : une correction d'un workflow appelant ou d'une skill n'atteignait pas les projets, sauf avec `--force`, qui écrasait aussi leurs propres réglages.

Une organisation qui adopte le kit veut aussi publier ses propres réglages et ses propres fichiers, une « distribution », sans recopier le kit. Sans séparation entre ce que le kit gère et ce que le projet possède, chaque couche ajoutée aggrave la divergence.

## Décision

1. **Deux sortes de fichiers dans le gabarit.**
   - `template/geres/` : les fichiers gérés (workflows appelants, hooks, règles, skills et sous-agents du kit, modèle de PR, formulaire d'intention). `npx forge sync` les regénère à chaque montée de version. Personne ne les modifie à la main.
   - `template/projet/` : les fichiers du projet (`forge.config.json`, `rulesync.jsonc`, `openspec/config.yaml`). `npx forge init` les copie une seule fois, puis le projet les possède.
2. **Des couches.** `forge.config.json` accepte `extends` : un chemin vers un preset JSON, ou un paquet installé qui déclare `"forge": { "preset": "…", "gabarit": "…" }` dans son `package.json`. Les presets se fusionnent dans l'ordre (les objets se fusionnent, les tableaux et les valeurs simples sont remplacés), puis le projet l'emporte. Les gabarits s'empilent de la même façon : le kit, puis chaque distribution.
3. **Un manifeste**, `forge.geres.json`, liste les fichiers gérés et leur empreinte. Il permet de supprimer un fichier qu'aucune couche ne produit plus.
4. **Un contrôle du socle**, `socle / gabarit` : `forge sync --verifier` échoue si un fichier géré a été modifié, manque ou est obsolète.

## Options écartées

- **projen** : il synthétise les fichiers à partir d'un type de projet, et une organisation peut publier le sien. Mais il prend la main sur toute la configuration du projet, `package.json` compris, et impose un modèle de projet en TypeScript compilé par jsii. C'est disproportionné pour une quinzaine de fichiers.
- **Copier** (ou cruft) : il traite le gabarit comme une dépendance versionnée et sait le mettre à jour par fusion à trois voies. Mais il ajoute Python à un kit Node, et la fusion à trois voies n'a d'intérêt que pour des fichiers que le projet modifie, ce qui est justement exclu pour les fichiers gérés.
- **Garder la copie unique** : c'est le défaut que cet ADR corrige.

## Conséquences

- Monter de version, c'est changer la dépendance puis lancer `npx forge sync`, et committer le résultat.
- `openspec/config.yaml` reste un fichier du projet alors qu'il contient aussi des règles du kit : une évolution de ces règles n'atteint pas les projets existants. À traiter quand OpenSpec permettra de séparer les deux.
- Les règles et skills d'une distribution passent pour l'instant par son gabarit. Les sources déclaratives de rulesync pourront les remplacer, une fois vérifiées sur la version épinglée.
- Les projets existants doivent relancer `npx forge plateforme` pour que le ruleset exige `socle / gabarit`.
