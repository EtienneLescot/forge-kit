---
name: cadrer
description: "Cadre un besoin exprimé par le métier et en tire des intentions prêtes à valider. À utiliser quand le stratégiste dit « cadre le besoin #N », « on cadre l'issue N » ou « transforme ce besoin en intentions ». Écrit la note de cadrage, fait les maquettes de ce qui touche l'interface, puis crée les intentions au format du contrat."
---

# Cadrer un besoin

Le stratégiste te donne le numéro d'une issue « Besoin », écrite par le métier avec ses mots. Tu en tires une note de cadrage, puis une ou plusieurs intentions, chacune avec sa maquette si elle touche l'interface. Tu t'arrêtes quand les intentions existent et que leur Definition of Ready est verte : c'est au métier de les valider.

**Ce que tu ne fais pas** : pas d'OpenSpec, pas de code, pas de branche de build. L'amont parle de problème, de valeur et de comportement observable.

## 1. Lire le besoin

```bash
gh issue view <N> --json title,body,comments
npx forge curseur
```

Repère le problème, les personnes concernées, la valeur attendue, l'échéance et les références. S'il manque une information qui change le périmètre (pour qui, quoi d'indispensable, quelle contrainte forte), pose au stratégiste **au plus trois questions**, une à la fois, avec ta recommandation pour chacune. Sinon, avance avec des hypothèses explicites.

## 2. Quand le besoin a des enjeux techniques

Un besoin qui touche à l'argent, aux données personnelles, à l'authentification, à un service extérieur ou à l'architecture de l'application ne se cadre pas sur des hypothèses. Avant la note :

1. **La recherche** : skill **rechercher**. Elle produit une note sourcée et datée (les options, les critères, la réglementation, une recommandation).
2. **Les décisions d'architecture** : un ADR par décision structurante (le choix d'un prestataire, un changement d'architecture, l'hébergement), dans `docs/adr/` du projet, au format contexte, options, décision, conséquences. Et un **modèle de menaces** des flux sensibles dans `docs/securite/` : les actifs, les menaces (STRIDE), les parades, ce qui le vérifiera (un test, un contrôle).
3. **Une PR de documentation** les porte, avec la note de recherche dans `docs/recherche/`. Ce n'est pas du code de l'application : elle passe le socle sans changement OpenSpec.
4. **La porte experte** : skill **experts**, sur ces documents. Les intentions ne partent au métier qu'une fois les objections bloquantes levées.

Les intentions citent alors l'ADR et le modèle de menaces dans « Contraintes », et chacune reste démontrable seule.

## 3. Écrire la note de cadrage

Publie-la en commentaire de l'issue du besoin, en commençant par le marqueur `<!-- forge:cadrage -->` :

```bash
gh issue comment <N> --body-file <note>
```

La note, courte, en français, sans jargon technique :
- **Le problème** et **pour qui**, en deux ou trois phrases ;
- **La valeur attendue** : ce qui change une fois en ligne, et comment le métier le constatera ;
- **Le périmètre** : ce qui est dedans, ce qui est dehors ;
- **Les hypothèses et les risques** que tu as pris, pour que le métier les corrige ;
- **Le découpage en intentions** : une intention par résultat livrable et démontrable seul. Pour un premier livrable, préfère une seule intention.

## 4. Faire les maquettes

Pour chaque intention qui touche l'interface, utilise la skill **maquette**. Elle installe le design system s'il n'existe pas encore, puis produit la maquette en image.

## 5. Créer les intentions

Une issue par intention, au format exact du formulaire « Intention » : une section `### <Libellé>` par champ, dans l'ordre et avec les libellés de `npx forge formulaire`. La Definition of Ready lit ces sections.

- **Le problème et la valeur attendue** : repris de la note, et la phrase `Besoin : #<N>`.
- **Dans le périmètre**, **Hors périmètre**, **Critères de recette** : des listes.
- **Scénarios métier** : un bloc par scénario, séparés par une ligne vide, avec un titre puis « Étant donné… », « Quand… », « Alors… ». Ce sont les exemples concrets du besoin (example mapping) : des données réalistes, pas de règle abstraite.
- **Contraintes** : accessibilité, performance, données personnelles. « aucune » s'il n'y en a pas.
- **Profil client** : `Standard`, sauf indication contraire.
- **Appétit** : une durée comme `2 h` et un coût comme `15 $`, proportionnés au périmètre.
- **Touche l'interface** : `Oui` ou `Non`.
- **Story map et maquettes** : si l'intention touche l'interface, la maquette en image, référencée par son chemin local, que `gh` remplace par l'image envoyée :

```bash
gh issue create --title "Intention : <résultat attendu>" --label intention \
  --body-file <corps> --attach "<maquette.png>#Maquette : <écran>"
```

Dans le corps : `![Maquette : <écran>](<maquette.png>)` sous `### Story map et maquettes`.

## 6. Rendre compte

Commente l'issue du besoin avec la liste des intentions créées. Puis vérifie la Definition of Ready de chacune :

```bash
gh issue view <intention> --json labels --jq '.labels[].name'
```

- `à-valider` : la Definition of Ready est verte. Dis au stratégiste que le métier valide en posant l'étiquette `prête` (niveau « jalons ») ; au niveau « tout automatique », elle passe seule à `prête`.
- `incomplète` : lis le commentaire du contrôle, corrige l'issue, et recommence.

Donne au stratégiste, en langage clair : le lien de la note, les intentions avec leur maquette, les hypothèses à faire confirmer par le métier.
