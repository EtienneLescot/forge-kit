# Prérequis d'un projet sur forge-kit

Ce guide liste ce que l'opérateur prépare lui-même avant le premier build. Il crée les comptes et saisit les clés. Ni le kit ni l'agent ne manipulent ces identifiants.

Les exemples utilisent un projet nommé `forge-resa`. Remplacez ce nom par celui de votre projet.

## 1. GitHub

- Un dépôt **public**. Les rulesets, CodeQL, SonarQube Cloud et dependency-review y sont gratuits.
- La CLI GitHub doit pouvoir pousser des workflows. Lancez dans votre terminal :

  ```bash
  gh auth refresh -h github.com -s workflow
  ```

## 2. Scaleway

Scaleway ne propose pas de plafond de dépense dur. Seules des alertes de budget existent. Le kit borne donc le coût par la technique : conteneurs et bases mis à l'échelle zéro, une instance au plus par preview, et la destruction de chaque preview à la fermeture de sa PR.

1. **Un projet dédié**, par exemple `forge-resa`. Il porte les previews et la production, et rien d'autre.
2. **Une alerte de budget** : Billing > Consumption > Billing alerts. Par exemple, un budget mensuel de 20 € avec des seuils à 50, 80 et 100 %.
3. **Un namespace de conteneurs** dans ce projet : Serverless > Containers > Create namespace, région `fr-par`, nom `forge-resa`. Notez son identifiant.
4. **Deux applications IAM**, dans IAM > Applications. Chacune reçoit une politique limitée au seul projet (« Specific projects ») :

   | Application | Ensembles de permissions | Usage |
   |---|---|---|
   | `forge-resa-ci` | `ContainersFullAccess`, `ContainerRegistryFullAccess`, `ServerlessSQLDatabaseFullAccess` | La CI : construire l'image, créer et détruire les previews et leurs bases, déployer, migrer |
   | `forge-resa-app` | `ServerlessSQLDatabaseDataReadWrite` | L'application en fonctionnement : lire et écrire des données, sans pouvoir créer, supprimer ni modifier le schéma |

   Pour chacune, générez une clé API (IAM > API keys, porteur = l'application). La clé secrète ne s'affiche qu'une fois.

## 3. SonarQube Cloud

1. Connectez-vous sur [sonarcloud.io](https://sonarcloud.io) avec GitHub.
2. Créez une organisation liée à votre compte GitHub et choisissez le plan **gratuit pour l'open source** (« SonarQube for OSS »). Il analyse les PR et les branches des dépôts publics.
3. Importez les dépôts du projet.
4. Pour le dépôt de l'application : Administration > Analysis Method, **désactivez Automatic Analysis**. La CI fait l'analyse et importe la couverture des tests.
5. Générez un jeton : My Account > Security.

## 4. Secrets et variables du dépôt

Dans le dépôt de l'application : Settings > Secrets and variables > Actions.

**Secrets** (vous seul les saisissez) :

| Nom | Valeur |
|---|---|
| `SCW_ACCESS_KEY` | La clé d'accès de `forge-resa-ci` |
| `SCW_SECRET_KEY` | La clé secrète de `forge-resa-ci` |
| `SCW_APP_SECRET_KEY` | La clé secrète de `forge-resa-app` |
| `SONAR_TOKEN` | Le jeton SonarQube Cloud |

**Variables** (des identifiants, pas des secrets) :

| Nom | Valeur |
|---|---|
| `SCW_DEFAULT_ORGANIZATION_ID` | L'identifiant de l'organisation Scaleway |
| `SCW_DEFAULT_PROJECT_ID` | L'identifiant du projet |
| `SCW_CONTAINER_NAMESPACE_ID` | L'identifiant du namespace de conteneurs |
| `SCW_CI_APP_ID` | L'identifiant de l'application `forge-resa-ci` |
| `SCW_APP_ID` | L'identifiant de l'application `forge-resa-app` |
| `SONAR_ORGANIZATION` | La clé de l'organisation SonarQube Cloud |

Les secrets ne sont jamais transmis aux workflows déclenchés par une PR venant d'un fork. Ces PR ne peuvent donc ni déployer de preview ni lancer l'analyse SonarQube Cloud : un mainteneur doit les reprendre dans une branche du dépôt.

## 5. Environnements de déploiement

Le kit les crée par l'API, et vous n'avez rien à saisir :
- `production` : le déploiement attend l'approbation de l'opérateur (niveau « jalons » du curseur) ;
- `production-auto` : le déploiement part seul (niveau « tout automatique »).

Les deux n'acceptent que la branche `main`.
