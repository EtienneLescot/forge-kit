---
name: maquette
description: "Produit la maquette d'un écran sur le design system du projet, et installe ce design system s'il n'existe pas encore. À utiliser pendant le cadrage, ou quand le stratégiste dit « fais la maquette de… » ou « pose le design system ». Rend une image prête à joindre à l'intention."
---

# Maquette et design system

Une maquette montre ce que l'utilisateur verra, avec les vraies couleurs, polices et espacements du projet, et un contenu réaliste. Elle sert de référence au métier pour valider l'intention, puis à l'agent qui construit.

## 1. Le design system

Il vit dans le dépôt :
- `DESIGN.md` : l'intention visuelle (ton, principes, palette, typographie, espacements, composants), en quelques sections courtes ;
- `design/tokens.json` : les tokens au format DTCG (`$value`, `$type`), groupés par `color`, `font`, `space`, `radius`, `shadow` ;
- `design/tokens.css` : les propriétés CSS générées par `npx forge tokens --css`. Ne l'écris jamais à la main.

**S'il n'existe pas encore**, crée-le à partir du besoin et de ses références, puis livre-le seul :

```bash
git switch -c design/systeme
npx forge tokens --css
git add DESIGN.md design/
git commit -m "docs(design): pose le design system"
git push -u origin HEAD
gh pr create --fill-first --body "Design system du projet, posé pendant le cadrage. Aucun code de l'application ne change."
```

Le design system n'est pas du code de l'application : la PR passe le socle sans changement OpenSpec. Selon le curseur, elle fusionne seule ou attend la décision du stratégiste. Les maquettes ne l'attendent pas.

**S'il existe**, lis `DESIGN.md` et les tokens, et respecte-les. Si l'écran demande un token qui manque, propose-le au stratégiste plutôt que de l'inventer dans la maquette.

Pour garder une palette lisible : un contraste d'au moins 4,5:1 entre le texte et son fond, une seule couleur d'accent, deux familles de polices au plus.

## 2. La maquette

Écris un fichier HTML autonome par écran, hors du dépôt (par exemple dans `.forge/maquettes/`, ignoré par Git) :
- la feuille `design/tokens.css` recopiée dans une balise `<style>`, et **uniquement des `var(--…)`** pour les couleurs, polices et espacements ;
- un contenu réaliste, en français : de vrais intitulés, des données plausibles, aucune donnée réelle de personne ;
- la mise en page à 1280 px de large ; vérifie aussi qu'elle tient à 375 px.

Rends-la en image avec Playwright :

```bash
npx playwright screenshot --full-page --viewport-size=1280,800 "file://$PWD/.forge/maquettes/<ecran>.html" .forge/maquettes/<ecran>.png
```

Regarde l'image avant de la donner : textes lisibles, rien de coupé, pas de faux texte latin.

## 3. La rendre

Joins l'image à l'intention, sous `### Story map et maquettes` (voir la skill **cadrer**). L'agent qui construit la reproduira avec les tokens : le contrôle `qualite` refuse toute couleur, police ou espacement écrit en dur hors du design system.
