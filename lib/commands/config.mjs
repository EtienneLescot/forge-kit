// Les réglages dont les workflows ont besoin, lus dans forge.config.json :
// la mise en service, les commandes de la preview et le site statique.
// Avec --env-preview, et seulement alors, les variables de la preview (preview.env) rejoignent
// l'environnement des étapes suivantes du job : le job de la preview le demande, pas celui de la production.
import { appendFileSync } from 'node:fs';
import { commandesPreview, environnementPreview, loadConfig } from '../config.mjs';

/** Les sorties exposées aux workflows, en clés `nom=valeur`. */
export function sorties(cfg) {
  const p = commandesPreview(cfg);
  return {
    mise_en_service: cfg.miseEnService,
    preview_build: p.build,
    preview_migrate: p.migrate,
    preview_start: p.start,
    preview_sante: p.sante,
    site_build: cfg.site.build,
    site_dossier: cfg.site.dossier,
    conteneur_dockerfile: cfg.conteneur.dockerfile,
    conteneur_port: cfg.conteneur.port,
    conteneur_sante: cfg.conteneur.sante,
    conteneur_migrate: cfg.conteneur.migrate,
    conteneur_hebergeur: cfg.conteneur.hebergeur,
    conteneur_fumee: cfg.conteneur.fumee,
  };
}

/** Les mêmes réglages en variables de shell (FORGE_PREVIEW_START…), pour `eval` dans un job de CI. */
export function exports(s) {
  const cite = (v) => `'${String(v).replaceAll("'", `'\\''`)}'`;
  return Object.entries(s).map(([k, v]) => `export FORGE_${k.toUpperCase()}=${cite(v)}`);
}

export async function run(opts = {}, { root = process.cwd(), env = process.env } = {}) {
  const cfg = loadConfig(root);
  const s = sorties(cfg);
  // Les variables de la preview ne vont que dans le job qui les demande : un réglage de test
  // (une horloge simulée, par exemple) n'a rien à faire dans le job de la mise en service.
  const preview = environnementPreview(cfg).env;
  if (opts['env-preview'] && env.GITHUB_ENV && Object.keys(preview).length) {
    appendFileSync(env.GITHUB_ENV, Object.entries(preview).map(([k, v]) => `${k}=${v}\n`).join(''));
  }
  if (opts.shell) {
    for (const ligne of exports(s)) console.log(ligne);
    return 0;
  }
  for (const [k, v] of Object.entries(s)) console.log(`${k}=${v}`);
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, Object.entries(s).map(([k, v]) => `${k}=${v}\n`).join(''));
  }
  return 0;
}
