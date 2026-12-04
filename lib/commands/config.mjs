// Les réglages dont les workflows ont besoin, lus dans forge.config.json :
// la mise en service, les commandes de la preview et le site statique.
import { appendFileSync } from 'node:fs';
import { commandesPreview, loadConfig } from '../config.mjs';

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
  };
}

export async function run() {
  const s = sorties(loadConfig());
  for (const [k, v] of Object.entries(s)) console.log(`${k}=${v}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(s).map(([k, v]) => `${k}=${v}\n`).join(''));
  }
  return 0;
}
