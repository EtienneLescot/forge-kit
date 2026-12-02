// Installe le kit dans un projet : copie les fichiers du projet, écrit les fichiers gérés,
// initialise OpenSpec et rulesync, branche les hooks Git.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fichiersGeres, installerProjet, synchroniser, versionDuKit } from '../gabarit.mjs';
import { git, readJson, sh } from '../util.mjs';

export async function run(opts) {
  const target = resolve(opts._[0] ?? process.cwd());
  const ref = opts.ref ?? versionDuKit();
  // `--extends paquet` installe une distribution par-dessus le kit (plusieurs : séparées par des virgules).
  const ext = typeof opts.extends === 'string' ? opts.extends.split(',').map((s) => s.trim()).filter(Boolean) : null;
  const raw = ext ? { ...readJson(join(target, 'forge.config.json'), {}), extends: ext } : undefined;

  const { copies, gardes } = installerProjet(target, { raw, force: Boolean(opts.force) });
  if (ext && copies.includes('forge.config.json')) {
    const p = join(target, 'forge.config.json');
    const { extends: _, ...reste } = JSON.parse(readFileSync(p, 'utf8'));
    writeFileSync(p, `${JSON.stringify({ extends: ext, ...reste }, null, 2)}\n`);
  }
  const { ecrits } = synchroniser(target, fichiersGeres(target, { ref, raw }));

  const env = { ...process.env, OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' };
  if (!opts['sans-outils']) {
    sh('npx', ['--no-install', 'openspec', 'init', '--tools', 'claude', '--scope', 'project', '--language', 'fr', '--no-animation', '--no-copilot-cloud'], { cwd: target, env });
    sh('npx', ['--no-install', 'rulesync', 'generate'], { cwd: target });
    git(['config', 'core.hooksPath', '.githooks'], target);
  }
  console.log(`✅ forge-kit ${ref} installé : ${ecrits.length} fichier(s) géré(s), ${copies.length} fichier(s) du projet copié(s), ${gardes.length} déjà présent(s).`);
  if (gardes.length) console.log(`   Gardés tels quels : ${gardes.join(', ')}`);
  if (ext && gardes.includes('forge.config.json')) {
    console.log(`   ⚠️ forge.config.json existait déjà : ajoutez-y "extends": ${JSON.stringify(ext)}, puis lancez \`npx forge sync\`.`);
  }
  console.log('   Suite : `npx forge plateforme` pour les étiquettes, les environnements et le ruleset.');
  console.log('   À chaque montée de version du kit ou d\'une distribution : `npx forge sync`.');
  return 0;
}
