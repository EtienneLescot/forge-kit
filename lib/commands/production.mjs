// La mise en service d'une application en conteneur, côté CI, une fois la porte passée.
// - `forge production` prépare l'environnement de l'application à partir de l'environnement GitHub de la porte :
//   ses secrets (FORGE_SECRETS_JSON) et ses variables (FORGE_VARIABLES_JSON), filtrés par forge.config.json.
//   Il écrit production.env pour l'application et migration.env pour la seule migration (format --env-file
//   de docker), masque les valeurs secrètes et dit le mode : réel, ou simulé s'il manque un secret.
// - `forge production --services` démarre les services de simulation (un prestataire simulé, par exemple).
import { appendFileSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { environnementDeLaPorte, environnementProduction, loadConfig } from '../config.mjs';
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

/** Un objet JSON passé par la CI dans une variable d'environnement ; vide s'il est absent ou illisible. */
function lireJson(nom, env = process.env) {
  try {
    const v = JSON.parse(env[nom] ?? '{}');
    return v !== null && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** Ce que la préparation dit du mode et des variables, sans aucune valeur secrète. */
export function compteRendu(cfg, prod) {
  const c = cfg.conteneur;
  const nbMigration = [c.migration?.secrets ?? []].flat().length;
  const lignes = [];
  if (prod.mode === 'reel') {
    lignes.push(
      `Mode réel : ${prod.masques.length} secret(s) de l'environnement « ${environnementDeLaPorte(cfg)} »` +
        (nbMigration ? `, dont ${nbMigration} réservé(s) à la migration.` : '.'),
    );
  } else if (prod.manquants.length) {
    lignes.push(
      `Mode simulé : secret(s) absent(s) de l'environnement « ${environnementDeLaPorte(cfg)} » (${prod.manquants.join(', ')}). L'application tourne avec les variables de simulation.`,
    );
  } else lignes.push('Mode simulé : aucun secret déclaré (conteneur.secrets).');
  const variables = Object.keys(c.env ?? {}).concat([c.variables ?? []].flat().filter((n) => !prod.absentes.includes(n)));
  if (variables.length) lignes.push(`Variables sans secret : ${variables.join(', ')}.`);
  if (prod.absentes.length) lignes.push(`Variable(s) absente(s) de l'environnement de la porte, sans valeur de simulation : ${prod.absentes.join(', ')}.`);
  if (Object.keys(prod.migration).length) lignes.push(`Migration seule : ${Object.keys(prod.migration).join(', ')} (migration.env, jamais passé à l'application).`);
  return lignes.join('\n');
}

export async function run(opts) {
  const cfg = loadConfig();
  const prod = environnementProduction(cfg, lireJson('FORGE_SECRETS_JSON'), lireJson('FORGE_VARIABLES_JSON'));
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
  // Les fichiers sont écrits une fois les deux validés : jamais l'un sans l'autre.
  const application = fichierEnv({ ...prod.env, PORT: String(cfg.conteneur.port), NODE_ENV: 'production' });
  const migration = fichierEnv(prod.migration);
  // Les valeurs des secrets restent masquées dans les journaux de la CI ; les variables ne sont pas secrètes.
  if (prod.mode === 'reel' && process.env.GITHUB_ACTIONS) {
    for (const nom of prod.masques) console.log(`::add-mask::${prod.env[nom] ?? prod.migration[nom]}`);
  }
  writeFileSync(opts.fichier ?? 'production.env', application);
  writeFileSync(opts.migration ?? 'migration.env', migration);
  const message = compteRendu(cfg, prod);
  console.log(message);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `mode=${prod.mode}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Environnement de production\n\n${message.split('\n').join('\n\n')}\n\n`);
  return 0;
}
