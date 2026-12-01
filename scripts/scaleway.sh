#!/usr/bin/env bash
# Opérations Scaleway du kit : registre, base Serverless SQL, conteneur serverless.
# Lit SCW_ACCESS_KEY, SCW_SECRET_KEY, SCW_DEFAULT_PROJECT_ID, SCW_DEFAULT_ORGANIZATION_ID,
# SCW_DEFAULT_REGION (fr-par par défaut) et SCW_CONTAINER_NAMESPACE_ID.
set -euo pipefail
REGION="${SCW_DEFAULT_REGION:-fr-par}"

id_par_nom() { jq -r --arg n "$1" '[.[] | select(.name==$n)][0].id // empty'; }

# registre <nom> : crée le namespace privé s'il manque, affiche son adresse.
registre() {
  local nom="$1"
  if [ -z "$(scw registry namespace list name="$nom" region="$REGION" -o json | id_par_nom "$nom")" ]; then
    scw registry namespace create name="$nom" is-public=false region="$REGION" -o json >/dev/null
  fi
  echo "rg.$REGION.scw.cloud/$nom"
}

# base <nom> <cpu-max> : crée la base Serverless SQL si elle manque, attend qu'elle soit prête,
# affiche « hôte nom_de_base ».
base() {
  local nom="$1" cpu="$2" id json statut endpoint
  id=$(scw sdb-sql database list name="$nom" region="$REGION" -o json | id_par_nom "$nom")
  if [ -z "$id" ]; then
    id=$(scw sdb-sql database create name="$nom" cpu-min=0 cpu-max="$cpu" region="$REGION" -o json | jq -r .id)
  fi
  for _ in $(seq 1 60); do
    json=$(scw sdb-sql database get "$id" region="$REGION" -o json)
    statut=$(jq -r .status <<<"$json")
    [ "$statut" = ready ] && break
    sleep 5
  done
  if [ "$statut" != ready ]; then echo "La base $nom n'est pas prête (statut : $statut)." >&2; exit 1; fi
  endpoint=$(jq -r .endpoint <<<"$json")
  # postgres://<hôte>:5432/<base>?sslmode=require
  sed -E 's#^postgres(ql)?://([^:/]+)(:[0-9]+)?/([^?]+).*$#\2 \4#' <<<"$endpoint"
}

# conteneur <nom> <image> <max-scale> <port> : crée ou met à jour le conteneur, attend qu'il soit prêt,
# affiche son URL publique. La chaîne de connexion de l'application est lue dans APP_DATABASE_URL.
conteneur() {
  local nom="$1" image="$2" max="$3" port="$4" ns="$SCW_CONTAINER_NAMESPACE_ID" id
  id=$(scw container container list namespace-id="$ns" name="$nom" region="$REGION" -o json | id_par_nom "$nom")
  if [ -z "$id" ]; then
    id=$(scw container container create namespace-id="$ns" name="$nom" image="$image" port="$port" \
      min-scale=0 max-scale="$max" privacy=public enable-default-public-endpoint=true \
      "secret-environment-variables.DATABASE_URL=$APP_DATABASE_URL" \
      "environment-variables.FORGE_IMAGE=$image" region="$REGION" -o json | jq -r .id)
  else
    scw container container update "$id" image="$image" max-scale="$max" \
      "secret-environment-variables.DATABASE_URL=$APP_DATABASE_URL" \
      "environment-variables.FORGE_IMAGE=$image" region="$REGION" -o json >/dev/null
  fi
  scw container container wait "$id" region="$REGION" >/dev/null 2>&1 || true
  for _ in $(seq 1 90); do
    json=$(scw container container get "$id" region="$REGION" -o json)
    statut=$(jq -r .status <<<"$json")
    [ "$statut" = ready ] && break
    if [ "$statut" = error ]; then echo "Le conteneur $nom est en erreur : $(jq -r '.error_message // .status' <<<"$json")" >&2; exit 1; fi
    sleep 5
  done
  jq -r '.public_endpoint // ("https://" + .domain_name)' <<<"$json"
}

# image-actuelle <nom> : l'image que sert le conteneur.
image_actuelle() {
  local ns="$SCW_CONTAINER_NAMESPACE_ID" id
  id=$(scw container container list namespace-id="$ns" name="$1" region="$REGION" -o json | id_par_nom "$1")
  [ -n "$id" ] && scw container container get "$id" region="$REGION" -o json | jq -r '.image // .registry_image'
}

# supprimer <nom> : détruit le conteneur et la base du même nom.
supprimer() {
  local nom="$1" ns="$SCW_CONTAINER_NAMESPACE_ID" id
  id=$(scw container container list namespace-id="$ns" name="$nom" region="$REGION" -o json | id_par_nom "$nom")
  if [ -n "$id" ]; then scw container container delete "$id" region="$REGION" >/dev/null && echo "Conteneur $nom détruit."; fi
  id=$(scw sdb-sql database list name="$nom" region="$REGION" -o json | id_par_nom "$nom")
  if [ -n "$id" ]; then scw sdb-sql database delete "$id" region="$REGION" >/dev/null && echo "Base $nom détruite."; fi
  return 0
}

# prerequis [app] : vérifie que les secrets et variables du dépôt sont saisis.
prerequis() {
  local manquants=() v
  for v in SCW_ACCESS_KEY SCW_SECRET_KEY SCW_DEFAULT_ORGANIZATION_ID SCW_DEFAULT_PROJECT_ID SCW_CONTAINER_NAMESPACE_ID; do
    [ -n "${!v:-}" ] || manquants+=("$v")
  done
  if [ "${1:-}" = app ]; then
    for v in SCW_CI_APP_ID SCW_APP_ID SCW_APP_SECRET_KEY; do [ -n "${!v:-}" ] || manquants+=("$v"); done
  fi
  if [ ${#manquants[@]} -gt 0 ]; then
    echo "::error title=Prérequis Scaleway::Secrets ou variables du dépôt absents : ${manquants[*]}. Voir docs/prerequis.md de forge-kit."
    exit 1
  fi
  echo "Prérequis Scaleway présents."
}

cmd="$1"; shift
case "$cmd" in
  prerequis) prerequis "$@" ;;
  registre) registre "$@" ;;
  base) base "$@" ;;
  conteneur) conteneur "$@" ;;
  image-actuelle) image_actuelle "$@" ;;
  supprimer) supprimer "$@" ;;
  *) echo "Commande inconnue : $cmd" >&2; exit 2 ;;
esac
