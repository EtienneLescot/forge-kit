---
name: livrer
description: "Livre le changement en cours. À utiliser après « démarrer », ou quand l'opérateur dit « livre », « ouvre la PR », « ouvre la MR » ou « mets en ligne ». Ouvre la revue, lance la revue IA indicative, fait passer la CI, publie la consommation, puis fusionne ou laisse décider l'opérateur selon le curseur."
---

# Livrer un changement

La skill sert sur GitHub comme sur GitLab : les commandes `npx forge` parlent à la plateforme du projet. Sur GitHub, la revue est une pull request (PR, `#12`) ; sur GitLab, une merge request (MR, `!12`). `npx forge curseur` dit laquelle.

## 1. Ouvrir la revue

Écris dans un fichier, hors du dépôt, ce qui change pour l'utilisateur : trois phrases au plus, en français, sans code. Puis :

```bash
git push -u origin HEAD
npx forge ouvrir --resume <fichier>
```

La commande remplit le corps de la revue depuis le modèle géré :
- `Intention : #<N>` sur la première ligne, puis `Closes #<N>` ; elle lit le numéro dans l'intention figée du changement, ou dans le nom de la branche `intention-<N>-…` (`--intention <N>` pour le donner) ;
- tes trois phrases ;
- le niveau du curseur.

Le titre est celui de l'issue de l'intention, sans le préfixe « Intention : » (`--titre` pour en choisir un autre). Si l'issue est illisible, c'est le titre de l'intention figée, puis le sujet du premier commit de la branche. Si la revue existe déjà, la commande donne son lien sans en créer une autre.

## 2. Lancer la revue IA indicative

Lance le sous-agent **relecteur** avec un contexte vierge. Donne-lui seulement le numéro de la revue et le nom du changement, rien de ce que tu as raisonné : il doit juger sans tes hypothèses.

Écris son retour tel quel dans un fichier, hors du dépôt, puis publie-le :

```bash
npx forge revue-ia <fichier du retour>
```

La commande le publie dans un commentaire à part, marqué `<!-- forge:revue-ia -->`. Relancée, elle met ce commentaire à jour au lieu d'en ajouter un.

La revue est **indicative**. Elle ne bloque rien. Si elle signale un problème grave, corrige-le, puis dis-le dans le commentaire.

## 3. Faire passer la CI

```bash
npx forge controles
```

La commande attend la fin des contrôles de la revue. Dès qu'un contrôle est rouge, elle s'arrête et affiche la fin de son journal.

- Un contrôle rouge : lis son journal, corrige, pousse (`git push`) et relance `npx forge controles`.
- Après trois tentatives sur le même contrôle, arrête-toi et explique la situation à l'opérateur, en langage clair.
- Ne contourne jamais un contrôle.

## 4. Publier la consommation

Quand la CI est verte et que tu n'as plus rien à pousser :

```bash
npx forge mesure-operateur
```

La commande additionne la consommation des sessions citées dans les trailers et la publie sur la revue. Le dossier de preuves la compare à l'appétit de l'intention.

## 5. Décider selon le curseur

```bash
npx forge curseur
```

### Tout automatique

Active la fusion automatique :

```bash
npx forge fusion-auto
```

La revue fusionnera seule quand ses contrôles seront verts. Si la commande répond que le jeton n'a pas le droit de fusionner, ne cherche pas d'autre moyen : transmets son message à l'opérateur, la fusion lui revient.

- **Sur GitHub**, la mise en service suit seule. Attends qu'elle soit faite (étape 6), puis donne à l'opérateur l'adresse de l'application et le commentaire de mesure publié sur la PR.
- **Sur GitLab**, dis à l'opérateur que la MR fusionnera seule quand le pipeline sera vert, et que la mise en service reste à faire par le moyen habituel du projet.

### Jalons

Ne fusionne pas : la décision revient à l'opérateur. Donne-lui :
- le lien de la revue et de son dossier de preuves ;
- les exceptions éventuelles, en une phrase chacune ;
- **sur GitHub**, la commande pour essayer la PR sur son poste : `npx forge essayer <PR>`. **Sur GitLab**, cet essai n'est pas encore disponible : ne le propose pas ;
- la suite :
  - **sur GitHub**, il fusionne s'il est d'accord, puis il approuve le déploiement dans l'environnement `production`. La version est alors mise en service ;
  - **sur GitLab**, il fusionne la MR s'il est d'accord. La mise en service par la forge n'est pas encore disponible sur GitLab : dis-le-lui.

## 6. Constater la mise en service

**Sur GitHub**, elle dépend de `miseEnService` dans `forge.config.json` (`npx forge config` l'affiche) :
- `local` : la CI publie la version, puis l'agent du poste (`npx forge local`, lancé par l'opérateur dans un terminal) la construit et la sert. La version est en service quand le déploiement de l'environnement `local` passe à `success` :

  ```bash
  gh api "repos/{owner}/{repo}/deployments?environment=local&per_page=1" --jq '.[0].id' \
    | xargs -I{} gh api "repos/{owner}/{repo}/deployments/{}/statuses?per_page=1" --jq '.[0].state'
  ```

- `pages` : la CI construit le site et le publie sur GitHub Pages. Le site est en ligne quand le workflow `forge-deploiement` de la fusion a réussi ; son adresse est celle de l'environnement de la mise en service (`gh api "repos/{owner}/{repo}/pages" --jq .html_url`).
- `conteneur` : la CI construit l'image, la publie sur le registre de GitHub, puis la met en service. Tant que l'hébergeur réel n'est pas branché, elle tourne dans le runner, avec les services de simulation si un secret manque, et passe les scénarios de fumée (`@fumee`). La version est en service quand le workflow `forge-deploiement` de la fusion a réussi ; dis à l'opérateur si c'était en simulation, et quels secrets manquaient.

Ne dis jamais « c'est en service » avant de l'avoir constaté : le déploiement `local` en `success`, ou le workflow `forge-deploiement` réussi et le site qui répond. En mode `local`, si l'agent du poste ne tourne pas, dis-le à l'opérateur : la version attend, publiée, qu'il le lance.

**Sur GitLab**, la mise en service n'est pas encore disponible : ni `npx forge local`, ni GitHub Pages, ni les environnements `local` et `production`. Ne les tente pas, et ne dis jamais « c'est en service ».
