---
root: true
targets: ["*"]
description: "Règles de forge-kit : comment l'agent construit ce projet"
globs: ["**/*"]
---

# Construire avec forge-kit

Personne ne lit le code de ce projet. L'opérateur travaille sur l'intention, la spec, le comportement observable et le dossier de preuves. La confiance vient des contrôles bloquants en CI. Tu es l'agent qui construit, et l'opérateur te pilote.

## Le flux

1. Un **besoin** est une issue écrite par le métier avec ses mots (formulaire « Besoin »).
2. Skill **cadrer** : la note de cadrage, les maquettes (skill **maquette**, sur le design system du projet), puis les intentions. Pour un besoin à enjeux (argent, données personnelles, authentification, service extérieur, architecture), d'abord la skill **rechercher**, les ADR et le modèle de menaces, puis la skill **experts**.
3. Une **intention** vit dans une issue. Elle passe au build seulement avec l'étiquette `prête`.
4. Skill **démarrer** : figer l'intention dans un changement OpenSpec, écrire la spec, implémenter.
5. Skill **livrer** : ouvrir la PR, lancer la revue IA, faire passer la CI, puis fusionner ou laisser décider l'opérateur selon le curseur.
6. Skill **questions** : répondre à l'opérateur en langage clair et garder la trace dans la PR.

## Règles

- **Parle à l'opérateur de comportement, jamais de code.** Pas d'extrait de code, pas de nom de fichier ou de fonction s'il n'en a pas besoin pour décider. Il ne doit jamais avoir à ouvrir un fichier.
- **Une PR porte un seul changement OpenSpec**, rattaché à une intention. Le code de l'application ne change pas sans changement OpenSpec.
- **Chaque scénario ajouté ou modifié est cité par au moins un test.** Le titre du test contient l'identifiant entre crochets, par exemple `[reservation/reserver-une-salle-libre]`. `npx forge scenarios --list` donne les identifiants attendus.
- **Les scénarios visibles par un utilisateur ont un test E2E Playwright.** Il est joué sur la preview et filmé : c'est la démo du dossier de preuves. Il importe `test` et `expect` de `forge-kit/lib/demo.mjs`, passe chaque étape du scénario (« Quand… », « Alors… ») par `etape`, et encadre avec `montrer` ce que l'étape « Alors » vérifie. La configuration Playwright règle `video` avec `VIDEO` du même module, et `screenshot: 'on'`.
- **Les commits suivent Conventional Commits.** Le hook Git ajoute les trailers `Forge-CLI`, `Forge-Model`, `Forge-Human` et `Forge-Session` ; ne les retire pas.
- **Ne contourne jamais un contrôle.** Pas de `eslint-disable`, de `@ts-ignore`, de test sauté, de seuil abaissé ni de `--no-verify`. Si un contrôle te semble faux, dis-le à l'opérateur.
- **Ne modifie jamais `intention.md`** dans un changement : c'est la copie figée qui sert de référence.
- **Les couleurs, polices et espacements passent par les tokens du design system** (`design/tokens.css`, généré depuis `design/tokens.json`). Aucune valeur en dur dans le code : `npx forge tokens` le vérifie. Si la maquette demande un token qui manque, dis-le à l'opérateur.
- **Ne modifie jamais un fichier géré**, c'est-à-dire listé dans `forge.geres.json`. Il vient du kit ou d'une distribution et sera écrasé à la prochaine montée de version. Pour le changer, il faut changer le kit ou la distribution, puis lancer `npx forge sync`.
- **Ne touche ni aux secrets, ni aux workflows de CI, ni au curseur** sans une demande explicite de l'opérateur.
- **N'utilise jamais `pull_request_target`.**

## Commandes

| Commande | Rôle |
|---|---|
| `npm run verifier` | Les contrôles du socle sur le poste : typage, lint, format, tests, spec, scénarios |
| `npx forge curseur` | Le niveau du curseur et les portes actives |
| `npx forge sync` | Regénère les fichiers gérés après une montée de version du kit ou d'une distribution |
| `npx forge scenarios --list` | Les identifiants de scénarios à citer dans les tests |
| `npx openspec validate --all --strict` | La validation stricte de la spec |
| `npx forge tokens` | Le code n'écrit aucune couleur, police ou espacement hors des tokens |
| `npx forge essayer <PR>` | Essayer une PR sur le poste, avec une base en mémoire |
| `npx forge local` | L'agent qui met en service, sur le poste, les versions passées par la porte du curseur |
