// Chaque scénario ajouté ou modifié par le changement est cité par au moins un test.
// Convention : le titre du test contient l'identifiant entre crochets,
// par exemple [reservation/reserver-une-salle-libre].
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../config.mjs';
import { changesTouched, listChanges, readChange, scenarioIds } from '../openspec.mjs';
import { changedFiles, fichiersNonCommites, listFiles, prBase, report } from '../util.mjs';

/** Les changements de la revue. Le travail pas encore commité en fait partie :
 * sur le poste, --list donne les identifiants d'un changement tout juste créé. */
export function changesToCheck(root, base) {
  if (base) return changesTouched([...changedFiles(base, 'HEAD', root), ...fichiersNonCommites(root)]);
  return listChanges(root);
}

export function citations(root, patterns) {
  const found = new Map();
  for (const file of listFiles(root, patterns)) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const m of text.matchAll(/\[([a-z0-9][a-z0-9/-]*\/[a-z0-9-]+)\]/g)) {
      if (!found.has(m[1])) found.set(m[1], []);
      found.get(m[1]).push(file);
    }
  }
  return found;
}

export async function run(opts) {
  const root = process.cwd();
  const cfg = loadConfig(root);
  const changes = opts.change ? [opts.change] : changesToCheck(root, prBase());
  const cites = citations(root, cfg.tests);
  const problems = [];
  let total = 0;
  for (const rel of changes) {
    const change = readChange(root, rel);
    for (const s of scenarioIds(change)) {
      total++;
      if (opts.list) console.log(`[${s.id}]  ${s.requirement} › ${s.scenario}`);
      if (!cites.has(s.id)) problems.push(`Le scénario « ${s.scenario} » (${change.name}) n'est cité par aucun test. Identifiant attendu dans un titre de test : [${s.id}]`);
    }
  }
  if (changes.length === 0) {
    console.log('✅ Scénarios : aucun changement OpenSpec dans cette PR.');
    return 0;
  }
  return report('Scénarios cités par les tests', problems, `${total} scénario(s), tous cités par au moins un test`);
}
