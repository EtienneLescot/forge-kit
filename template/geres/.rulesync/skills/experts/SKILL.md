---
name: experts
description: "Tient une séance d'experts sur des documents ou un changement sensible : sécurité, protection des données, exploitation, métier. Chaque expert est un sous-agent en contexte vierge, et ses objections sont vérifiées. À utiliser avant de faire valider une intention à enjeux, ou quand l'opérateur dit « passe ça aux experts » ou « fais la séance d'experts »."
---

# La séance d'experts

Un changement sensible (argent, données personnelles, authentification, service extérieur, architecture) passe devant quatre regards avant d'aller plus loin. Ce n'est pas une relecture de code : les experts jugent ce que le changement fait, ce qu'il expose et ce qui le prouve.

## 1. Réunir le dossier

Liste ce que les experts doivent juger, par chemin : la note de recherche, les ADR, le modèle de menaces, les intentions ; ou, pour un changement déjà construit, la PR et son dossier de preuves.

## 2. Consulter chaque expert à part

Pour chaque rôle, lance un sous-agent en **contexte vierge**. Donne-lui seulement son rôle, les chemins du dossier et la consigne ci-dessous, rien de ce que tu as raisonné.

| Rôle | Ce qu'il cherche |
|---|---|
| **Sécurité** | Les menaces oubliées du modèle, les secrets et leur cycle de vie, l'authenticité des messages entrants, les abus (rejeu, concurrence, montants), ce qu'un attaquant gagnerait |
| **Protection des données** | Les données personnelles traitées, leur base légale, leur minimisation, leur durée de conservation, les sous-traitants et les transferts |
| **Exploitation** | Les pannes du service extérieur, la reprise, l'idempotence, la supervision, le retour arrière, les secrets en production |
| **Métier** | Les cas réels oubliés (annulation, remboursement, litige), les règles qui contredisent le besoin, ce que le client final verra quand ça se passe mal |

La consigne commune : « Lis le dossier. Donne au plus cinq constats, chacun avec sa gravité (bloquant, à surveiller, remarque), sa preuve (le passage exact, ou la source qui le contredit) et ce qu'il faudrait changer. Ne propose pas de code. »

## 3. Vérifier les constats

Un constat n'est retenu que s'il résiste à une vérification : la source citée, un essai réel quand le code existe, un test qui le montre. Écarte ceux qui ne tiennent pas, et dis pourquoi.

## 4. Rendre la décision

Publie le compte rendu en commentaire de l'issue du besoin, ou de la PR, en commençant par `<!-- forge:experts -->` :
- un tableau des constats retenus : rôle, gravité, constat, suite donnée ;
- les constats écartés, en une ligne chacun ;
- les changements faits dans les documents à la suite de la séance.

**Un constat bloquant arrête la suite** : corrige les documents, puis relance l'expert concerné. La porte experte est franchie quand il ne reste aucun constat bloquant ; l'opérateur, ou un expert humain, le confirme en commentaire. Alors seulement, les intentions partent à la validation du métier.
