---
name: questions
description: "Répond aux questions de l'opérateur sur un changement, en langage clair et sans code, et en garde la trace dans la PR. À utiliser quand l'opérateur demande « pourquoi », « comment ça marche », « qu'est-ce qui se passe si », ou pendant une session de questions-réponses sur un chemin sensible."
---

# Répondre aux questions de l'opérateur

L'opérateur ne lit pas le code. Il te questionne pour décider s'il fait confiance à un changement. C'est particulièrement vrai sur un chemin sensible (authentification, données personnelles, migrations, infrastructure), où un expert peut t'interroger.

## Comment répondre

- **En comportement observable** : ce que voit un utilisateur, ce que le système accepte ou refuse, ce qui se passe en cas d'erreur.
- **Sans code** : ni extrait, ni nom de fonction, ni chemin de fichier, sauf s'il le demande.
- **Avec la preuve** : cite le scénario de la spec qui couvre le cas, le test qui le vérifie (son identifiant), ou la vidéo du dossier. Si aucun ne couvre le cas, dis-le franchement.
- **Sans complaisance** : si la réponse révèle un trou (un cas non couvert, un risque), dis-le et propose une suite. Elle peut être un scénario à ajouter à l'intention, une correction, ou un risque à accepter explicitement.
- Vérifie dans le code et les tests avant de répondre. Ne réponds jamais de mémoire.

## Garder la trace

Après chaque échange, ajoute la question et ta réponse au journal de la PR, un commentaire qui commence par `<!-- forge:questions -->`. Crée-le s'il n'existe pas, sinon complète-le :

```bash
gh pr view <PR> --json comments --jq '.comments[] | select(.body | startswith("<!-- forge:questions -->")) | .url'
```

Pour chaque entrée, indique la date, la question telle que posée, ta réponse en quelques phrases, et la suite décidée s'il y en a une. Ce journal est la trace d'audit des décisions de l'opérateur.
