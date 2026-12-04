# ADR 0002 : les outils du poste et de la CI par mise

- **Statut** : accepté pour GitLab ; GitHub suivra
- **Date** : 02/12/2026

## Contexte

Chaque outil s'installait à sa façon : Node par `setup-node` sur GitHub et par l'image sur GitLab, gitleaks par un téléchargement dont la somme de contrôle était écrite dans le workflow, et sur le poste par le gestionnaire de paquets du système (winget, Homebrew, apt), ou à la main sous WSL. Les versions pouvaient diverger entre le poste et la CI, et chaque plateforme demandait sa propre procédure.

## Décision

1. **mise** installe les outils, sur le poste comme en CI.
2. **Les outils du socle** (gitleaks pour commencer) sont déclarés dans un fichier géré, `.config/mise/conf.d/forge.toml`, que `npx forge sync` regénère à chaque montée de version.
3. **Les outils du projet**, dont sa version de Node, sont déclarés dans son `mise.toml`, un fichier du projet copié une seule fois.
4. **En CI GitLab**, chaque job installe mise à une version épinglée, vérifiée par la somme de contrôle publiée avec la release, puis lance `mise install`. Les installations sont mises en cache, avec une clé calculée sur les deux fichiers.

## Options écartées

- **asdf** : pas de Windows.
- **Nix ou Devbox** : lourds à installer, et pas de Windows natif.
- **aqua seul** : ne gère que des binaires, sans environnements d'exécution comme Node. mise l'utilise d'ailleurs comme registre.
- **proto** : même idée, mais un écosystème plus petit.
- **Un conteneur de développement** : lourd sur le poste, et il ne répond pas au cas où l'opérateur travaille directement sous Windows.

## Conséquences

- mise devient un prérequis du poste. Il remplace en échange les installations au cas par cas.
- Essayé le 02/12/2026 derrière un proxy d'entreprise qui inspecte le TLS : sous Windows, mise s'appuie sur le magasin de certificats du système. Sous WSL, il faut d'abord ajouter la racine de l'entreprise au magasin de la distribution.
- La version de mise est épinglée à une release publiée depuis au moins deux semaines.
- Sur GitHub, le socle garde `setup-node` et son téléchargement de gitleaks pour l'instant : `.config/mise/conf.d/forge.toml` y est installé mais pas encore lu par la CI.
- diff-cover, qui tourne par pipx, n'est pas encore passé à mise.
