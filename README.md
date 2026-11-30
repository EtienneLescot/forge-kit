# forge-kit

Un kit portable pour construire du logiciel avec des agents de code, sans que personne n'ait à lire le code.

L'humain travaille sur l'intention, la spec, le comportement observable et les preuves. La confiance vient d'un harnais de contrôles bloquants en CI et d'un dossier de preuves publié à chaque pull request.

Le kit assemble des briques éprouvées plutôt que d'en inventer :

| Brique | Rôle |
|---|---|
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) 2.x | La spec du système et les changements, pendant le build |
| [rulesync](https://github.com/dyoshikawa/rulesync) | Les règles, skills et hooks écrits une fois, générés pour chaque CLI |
| GitHub Actions et rulesets | Les contrôles bloquants (le socle) |
| CodeQL, SonarQube Cloud, gitleaks, dependency-review | SAST, quality gate, secrets, dépendances |
| Playwright | Les démonstrations vidéo de chaque scénario |

## État

En construction. L'incrément 1 met en place la colonne vertébrale du build sur une application de référence, [forge-resa](https://github.com/EtienneLescot/forge-resa).

## Licence

Apache-2.0.
