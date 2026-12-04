// La preview d'une application en conteneur, sur l'image de production elle-même (CI) :
//   forge image --construire          construit l'image depuis le Dockerfile du projet
//   forge image --migrer              lance les migrations dans l'image, sur la base de la preview
//   forge image --demarrer [--port]   démarre l'image, détachée ; son journal va dans preview.log
// L'application reçoit DATABASE_URL, les variables de la preview (preview.env) et le port, sans secret.
// Comme en production, un nom de conteneur.migration.secrets ne va qu'à la migration, jamais à l'application :
// si preview.env le définit, seul --migrer le reçoit ; sinon la migration lit DATABASE_URL, la base éphémère.
import { spawn, spawnSync } from 'node:child_process';
import { openSync, writeFileSync } from 'node:fs';
import { environnementPreview, loadConfig } from '../config.mjs';
import { fichierEnv } from './production.mjs';

export const IMAGE = 'forge-preview:courante';
const NOM = 'forge-preview';
const FICHIER_ENV = '.forge-preview.env';

/** Les noms réservés à la migration (conteneur.migration.secrets). */
const nomsDeMigration = (cfg) => [cfg.conteneur.migration?.secrets ?? []].flat();

/** L'environnement de l'image en preview : la base éphémère, les variables de la preview, le port. */
export function envImage(cfg, env = process.env, port = cfg.conteneur.port, { migration = false } = {}) {
  const reserves = nomsDeMigration(cfg);
  const preview = Object.entries(environnementPreview(cfg).env).filter(([k]) => migration || !reserves.includes(k));
  const out = { ...Object.fromEntries(preview), PORT: String(port), NODE_ENV: 'production' };
  if (env.DATABASE_URL) out.DATABASE_URL = env.DATABASE_URL;
  return out;
}

function docker(args, opts = {}) {
  const r = spawnSync('docker', args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`docker ${args[0]} a échoué (code ${r.status})`);
}

export async function run(opts) {
  const cfg = loadConfig();
  const c = cfg.conteneur;
  if (opts.construire) {
    docker(['build', '-f', c.dockerfile, '-t', IMAGE, '.']);
    console.log(`✅ Image de preview construite depuis ${c.dockerfile}.`);
    return 0;
  }
  const port = Number(opts.port ?? c.port);
  writeFileSync(FICHIER_ENV, fichierEnv(envImage(cfg, process.env, port, { migration: Boolean(opts.migrer) })));
  if (opts.migrer) {
    const absents = nomsDeMigration(cfg).filter((n) => !(n in environnementPreview(cfg).env));
    if (absents.length) console.log(`ℹ️ La preview n'a pas de secret : sans ${absents.join(', ')}, la migration lit DATABASE_URL, la base éphémère.`);
    docker(['run', '--rm', '--network', 'host', '--env-file', FICHIER_ENV, IMAGE, ...c.migrate.split(/\s+/).filter(Boolean)]);
    console.log('✅ Migrations jouées dans l’image.');
    return 0;
  }
  if (opts.demarrer) {
    spawnSync('docker', ['rm', '-f', NOM], { stdio: 'ignore' });
    docker(['run', '-d', '--name', NOM, '--network', 'host', '--env-file', FICHIER_ENV, IMAGE], { stdio: ['ignore', 'ignore', 'inherit'] });
    const fd = openSync('preview.log', 'a');
    spawn('docker', ['logs', '-f', NOM], { detached: true, stdio: ['ignore', fd, fd] }).unref();
    console.log(`✅ Image démarrée sur le port ${port}.`);
    return 0;
  }
  throw new Error('précisez --construire, --migrer ou --demarrer');
}
