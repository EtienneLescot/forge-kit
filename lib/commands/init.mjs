// Installe le kit dans un projet : copie le gabarit, génère le formulaire d'intention,
// initialise OpenSpec et rulesync, branche les hooks Git.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { issueForm } from '../intention.mjs';
import { git, sh } from '../util.mjs';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = join(KIT, 'template');

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

export async function run(opts) {
  const target = opts._[0] ?? process.cwd();
  const kitRef = opts.ref ?? 'v0.1.0';
  const copied = [];
  const skipped = [];
  for (const src of walk(TEMPLATE)) {
    const rel = relative(TEMPLATE, src);
    const dest = join(target, rel);
    if (existsSync(dest) && !opts.force) {
      skipped.push(rel);
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest);
    copied.push(rel);
  }
  // Les workflows appelants pointent sur la version du kit installée.
  for (const rel of copied.filter((r) => r.startsWith('.github/workflows/'))) {
    const p = join(target, rel);
    const text = readFileSync(p, 'utf8').replaceAll('@KIT_REF', `@${kitRef}`).replaceAll('KIT_REF', kitRef);
    writeFileSync(p, text);
  }
  mkdirSync(join(target, '.github', 'ISSUE_TEMPLATE'), { recursive: true });
  writeFileSync(join(target, '.github', 'ISSUE_TEMPLATE', 'intention.yml'), issueForm());

  const env = { ...process.env, OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' };
  if (!opts['sans-outils']) {
    sh('npx', ['--no-install', 'openspec', 'init', '--tools', 'claude', '--scope', 'project', '--language', 'fr', '--no-animation', '--no-copilot-cloud'], { cwd: target, env });
    sh('npx', ['--no-install', 'rulesync', 'generate'], { cwd: target });
    git(['config', 'core.hooksPath', '.githooks'], target);
  }
  console.log(`✅ forge-kit ${kitRef} installé : ${copied.length} fichier(s) copié(s), ${skipped.length} déjà présent(s).`);
  if (skipped.length) console.log(`   Gardés tels quels : ${skipped.join(', ')}`);
  console.log('   Suite : `npx forge plateforme` pour les étiquettes, les environnements et le ruleset.');
  return 0;
}
