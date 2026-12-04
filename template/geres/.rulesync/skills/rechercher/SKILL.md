---
name: rechercher
description: "Mène une recherche sourcée et datée avant de décider : options du marché, critères, réglementation, recommandation. À utiliser pendant le cadrage d'un besoin à enjeux techniques, ou quand le stratégiste dit « fais une recherche sur… », « compare les options pour… » ou « qu'est-ce que la réglementation impose pour… »."
---

# Rechercher avant de décider

Le stratégiste a besoin d'une décision étayée : un prestataire, une architecture, une contrainte réglementaire. Tu produis une note de recherche qu'un expert peut vérifier ligne à ligne.

## 1. Poser la question

Écris en une phrase la décision à éclairer, puis les **critères** qui la départageront, tirés du besoin et de ses contraintes : coût, conformité, sécurité, hébergement des données, maturité, réversibilité, outillage de test. Pose au stratégiste au plus deux questions si un critère décisif manque.

## 2. Chercher

- **Les sources primaires d'abord** : la documentation officielle des produits, les textes et les guides des régulateurs, les normes. Un article de blog ou un comparatif ne sert qu'à trouver les sources primaires.
- **Chaque fait porte sa source et sa date de consultation.** Un tarif, une limite, une obligation légale : la page exacte, pas la page d'accueil.
- **Aucun chiffre inventé.** Ce que tu n'as pas pu vérifier est marqué « à vérifier », avec ce qu'il faudrait consulter.
- Trois à cinq options au plus, dont celle de ne rien acheter quand elle existe.

## 3. Écrire la note

Dans `docs/recherche/<sujet>.md` du projet, en français, sans jargon inutile :

1. **La question** et **la recommandation**, en tête, en trois phrases au plus ;
2. **Les critères**, et pourquoi ceux-là ;
3. **Le tableau des options** : une ligne par option, une colonne par critère, chaque case sourcée ;
4. **Ce que la réglementation impose**, obligation par obligation, avec la source ;
5. **Les risques et les inconnues**, et ce qui les lèverait ;
6. **Les sources**, numérotées, avec leur date de consultation.

La note alimente les ADR et le modèle de menaces (skill **cadrer**), puis passe devant les experts (skill **experts**).
