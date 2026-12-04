// Installe le kit dans un projet : copie les fichiers du projet, écrit les fichiers gérés,
// initialise OpenSpec et rulesync, branche les hooks Git.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fichiersGeres, installerProjet, synchroniser, versionDuKit } from '../gabarit.mjs';
import { detecter } from '../plateforme.mjs';
import { git, readJson, sh } from '../util.mjs';

export async function run(opts) {
  const target = resolve(opts._[0] ?? process.cwd());
  const ref = opts.ref ?? versionDuKit();
  // `--extends paquet` installe une distribution par-dessus le kit (plusieurs : séparées par des virgules).
  const ext = typeof opts.extends === 'string' ? opts.extends.split(',').map((s) => s.trim()).filter(Boolean) : null;
  const raw = ext ? { ...readJson(join(target, 'forge.config.json'), {}), extends: ext } : undefined;
  const plateforme = opts.plateforme ?? detecter(process.env, target);

  const { copies, gardes } = installerProjet(target, { raw, force: Boolean(opts.force), plateforme });
  if (ext && copies.includes('forge.config.json')) {
    const p = join(target, 'forge.config.json');
    const { extends: _, ...reste } = JSON.parse(readFileSync(p, 'utf8'));
    writeFileSync(p, `${JSON.stringify({ extends: ext, ...reste }, null, 2)}\n`);
  }
  const { ecrits } = synchroniser(target, fichiersGeres(target, { ref, raw, plateforme }));

  const env = { ...process.env, OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' };
  if (!opts['sans-outils']) {
    sh('npx', ['--no-install', 'openspec', 'init', '--tools', 'claude', '--scope', 'project', '--language', 'fr', '--no-animation', '--no-copilot-cloud'], { cwd: target, env });
    sh('npx', ['--no-install', 'rulesync', 'generate'], { cwd: target });
    git(['config', 'core.hooksPath', '.githooks'], target);
  }
  console.log(`✅ forge-kit ${ref} installé pour ${plateforme} : ${ecrits.length} fichier(s) géré(s), ${copies.length} fichier(s) du projet copié(s), ${gardes.length} déjà présent(s).`);
  if (gardes.length) console.log(`   Gardés tels quels : ${gardes.join(', ')}`);
  if (ext && gardes.includes('forge.config.json')) {
    console.log(`   ⚠️ forge.config.json existait déjà : ajoutez-y "extends": ${JSON.stringify(ext)}, puis lancez \`npx forge sync\`.`);
  }
  if (plateforme === 'gitlab') {
    console.log('   Suite, dans les réglages du projet GitLab : protéger main, exiger un pipeline réussi avant la fusion,');
    console.log('   et ajouter la variable masquée FORGE_GITLAB_TOKEN (jeton avec le droit api) pour publier le dossier de preuves.');
  } else console.log('   Suite : `npx forge plateforme` pour les étiquettes, les environnements et le ruleset.');
  console.log('   À chaque montée de version du kit ou d\'une distribution : `npx forge sync`.');
  return 0;
}
