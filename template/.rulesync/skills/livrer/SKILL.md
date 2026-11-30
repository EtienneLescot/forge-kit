---
name: livrer
description: Livre le changement en cours. À utiliser après « démarrer », ou quand l'opérateur dit « livre », « ouvre la PR » ou « mets en ligne ». Ouvre la PR, lance la revue IA indicative, fait passer la CI, publie la consommation, puis fusionne ou laisse décider l'opérateur selon le curseur.
---

# Livrer un changement

## 1. Ouvrir la PR

```bash
git push -u origin HEAD
gh pr create --fill-first --body-file <corps>
```

Le corps de la PR, en français, sans code :
- `Intention : #<N>` sur la première ligne, puis `Closes #<N>` ;
- en trois phrases au plus, ce qui change pour l'utilisateur ;
- le niveau du curseur.

## 2. Lancer la revue IA indicative

Lance le sous-agent **relecteur** avec un contexte vierge. Donne-lui seulement le numéro de la PR et le nom du changement, rien de ce que tu as raisonné : il doit juger sans tes hypothèses.

Publie son retour tel quel dans un commentaire à part, qui commence par `<!-- forge:revue-ia -->` :

```bash
gh pr comment <PR> --body-file <retour>
```

La revue est **indicative**. Elle ne bloque rien. Si elle signale un problème grave, corrige-le, puis dis-le dans le commentaire.

## 3. Faire passer la CI

```bash
gh pr checks <PR> --watch --fail-fast
```

- Un contrôle rouge : lis son journal (`gh run view <id> --log-failed`), corrige, pousse et recommence.
- Après trois tentatives sur le même contrôle, arrête-toi et explique la situation à l'opérateur, en langage clair.
- Ne contourne jamais un contrôle.

## 4. Publier la consommation

Quand la CI est verte et que tu n'as plus rien à pousser :

```bash
npx forge mesure-operateur
```

La commande additionne la consommation des sessions citées dans les trailers et la publie sur la PR. Le dossier de preuves la compare à l'appétit de l'intention.

## 5. Décider selon le curseur

```bash
npx forge curseur
```

- **Tout automatique** : active la fusion automatique avec `gh pr merge <PR> --auto --squash`. La mise en ligne suit seule. Attends la fin du workflow `forge-deploiement` et donne à l'opérateur l'adresse en ligne et le tableau de mesure.
- **Jalons** : ne fusionne pas. La décision revient à l'opérateur. Donne-lui :
  - le lien de la PR et de son dossier de preuves ;
  - les exceptions éventuelles, en une phrase chacune ;
  - la suite : il fusionne s'il est d'accord, puis il approuve le déploiement dans l'environnement `production`.

Ne dis jamais « c'est en ligne » avant d'avoir vu le workflow de déploiement réussir.
