// La mise en service d'une application en conteneur, côté CI, une fois la porte passée.
// - `forge production` prépare l'environnement de l'application : les secrets déclarés (conteneur.secrets),
//   lus dans l'environnement GitHub de la porte, ou, s'il en manque un, les variables de simulation ;
//   il écrit production.env (format --env-file de docker), masque les valeurs et dit le mode.
// - `forge production --services` démarre les services de simulation (un prestataire simulé, par exemple).
import { appendFileSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { environnementProduction, loadConfig } from '../config.mjs';
import { attendreAdresse } from './services.mjs';

/** Le fichier --env-file de docker : une variable par ligne ; une valeur sur plusieurs lignes est refusée. */
export function fichierEnv(env) {
  return Object.entries(env)
    .map(([k, v]) => {
      if (/[\r\n]/.test(String(v))) throw new Error(`la valeur de ${k} tient sur plusieurs lignes : docker ne la lirait pas`);
      return `${k}=${v}\n`;
    })
    .join('');
}

function lireSecrets() {
  try {
    return JSON.parse(process.env.FORGE_SECRETS_JSON ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export async function run(opts) {
  const cfg = loadConfig();
  const prod = environnementProduction(cfg, lireSecrets());
  if (opts.services) {
    if (prod.mode !== 'simule' || prod.services.length === 0) {
      console.log('Aucun service de simulation à démarrer.');
      return 0;
    }
    mkdirSync('simulation', { recursive: true });
    prod.services.forEach((cmd, i) => {
      const fd = openSync(join('simulation', `${i + 1}.log`), 'a');
      spawn(cmd, { shell: true, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, ...prod.env } }).unref();
      console.log(`▶ Simulation ${i + 1} démarrée : ${cmd}`);
    });
    for (const url of prod.attendre) {
      if (!(await attendreAdresse(url))) {
        console.log(`❌ ${url} ne répond pas. Voir simulation/.`);
        return 1;
      }
    }
    return 0;
  }
  // Les valeurs des secrets restent masquées dans les journaux de la CI.
  if (prod.mode === 'reel' && process.env.GITHUB_ACTIONS) for (const v of Object.values(prod.env)) console.log(`::add-mask::${v}`);
  writeFileSync(opts.fichier ?? 'production.env', fichierEnv({ ...prod.env, PORT: String(cfg.conteneur.port), NODE_ENV: 'production' }));
  const message =
    prod.mode === 'reel'
      ? `Mode réel : ${cfg.conteneur.secrets.length} secret(s) de l'environnement de la porte.`
      : cfg.conteneur.secrets.length
        ? `Mode simulé : secret(s) absent(s) de l'environnement de la porte (${prod.manquants.join(', ')}). L'application tourne avec les variables de simulation.`
        : "Mode simulé : aucun secret déclaré (conteneur.secrets).";
  console.log(message);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `mode=${prod.mode}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Environnement de production\n\n${message}\n\n`);
  return 0;
}
