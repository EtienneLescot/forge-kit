// Partie déterministe de la skill « démarrer » : vérifier que l'intention est prête,
// créer la branche et le changement OpenSpec, y copier l'intention figée.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../config.mjs';
import { plateforme } from '../plateforme.mjs';
import { git, sh, slug } from '../util.mjs';

export function intentionFigee({ issue, owner, curseur, date }) {
  return [
    '---',
    `intention: ${issue.url}`,
    `numero: ${issue.numero}`,
    `titre: ${JSON.stringify(issue.titre)}`,
    `figee_le: ${date}`,
    `issue_modifiee_le: ${issue.majLe}`,
    `proprietaire: "${owner}"`,
    `curseur: ${curseur}`,
    '---',
    '',
    `# ${issue.titre}`,
    '',
    "Copie figée de l'intention au démarrage du build. Ne pas modifier : c'est la référence de la revalidation.",
    '',
    issue.corps.replace(/\r\n/g, '\n').trim(),
    '',
  ].join('\n');
}

export async function run(opts) {
  const numero = opts._[0];
  if (!numero) throw new Error('Usage : forge demarrer <numéro de l’issue> [--nom <nom-du-changement>]');
  const root = process.cwd();
  const p = await plateforme();
  const cfg = loadConfig(root);
  const issue = await p.lireIssue(numero);
  const labels = issue.etiquettes;
  if (!labels.includes('prête')) {
    console.log(`❌ L'intention #${numero} n'est pas « prête » (étiquettes : ${labels.join(', ') || 'aucune'}). Le build ne démarre pas.`);
    return 1;
  }
  const nom = opts.nom ?? slug(issue.titre.replace(/^intention\s*:\s*/i, '')).slice(0, 48).replace(/-+$/, '');
  const branche = `intention-${numero}-${nom}`;
  const owner = cfg.proprietaire ?? (await p.utilisateur());

  git(['fetch', 'origin', 'main']);
  git(['switch', '-c', branche, 'origin/main']);
  const dir = join(root, 'openspec', 'changes', nom);
  if (existsSync(dir)) throw new Error(`Le changement ${nom} existe déjà.`);
  sh('npx', ['--no-install', 'openspec', 'new', 'change', nom], { env: { ...process.env, OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' } });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'intention.md'), intentionFigee({ issue, owner, curseur: cfg.curseur, date: new Date().toISOString() }));

  console.log(`✅ Intention #${numero} figée dans openspec/changes/${nom}/intention.md`);
  console.log(`   Branche : ${branche}`);
  console.log(`   Curseur : ${cfg.curseur}`);
  console.log(`   Suite : écrire proposal.md, les deltas de spec, design.md et tasks.md (openspec instructions <artefact> --change ${nom} --json).`);
  return 0;
}
