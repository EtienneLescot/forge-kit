// Les réglages dont les workflows ont besoin, lus dans forge.config.json :
// la mise en service, les commandes de la preview et le site statique.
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

export async function run(opts = {}) {
  const cfg = loadConfig();
  const s = sorties(cfg);
  // Les variables de la preview (preview.env) rejoignent l'environnement des étapes suivantes du job.
  const { env } = environnementPreview(cfg);
  if (process.env.GITHUB_ENV && Object.keys(env).length) {
    appendFileSync(process.env.GITHUB_ENV, Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join(''));
  }
  if (opts.shell) {
    for (const ligne of exports(s)) console.log(ligne);
    return 0;
  }
  for (const [k, v] of Object.entries(s)) console.log(`${k}=${v}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(s).map(([k, v]) => `${k}=${v}\n`).join(''));
  }
  return 0;
}
