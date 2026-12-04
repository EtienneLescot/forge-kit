// Chaque changement touché par la PR déclare son propriétaire.
// Une PR qui modifie le code de l'application passe par un changement OpenSpec.
import { loadConfig } from '../config.mjs';
import { changesTouched, readChange } from '../openspec.mjs';
import { changedFiles, fileAt, matchesAny, prBase, report } from '../util.mjs';
import { IDENTIFIANT } from './trailers.mjs';

export function check(root, files, cfg) {
  const problems = [];
  const changes = changesTouched(files);
  const code = files.filter((f) => matchesAny(f, cfg.code));
  if (code.length && changes.length === 0) {
    problems.push(`La PR modifie le code (${code.length} fichier(s), dont ${code[0]}) sans changement OpenSpec. Démarrez l'intention avec la skill « démarrer ».`);
  }
  if (changes.length > 1) {
    problems.push(`La PR touche ${changes.length} changements OpenSpec (${changes.join(', ')}). Une PR porte un seul changement.`);
  }
  for (const rel of changes) {
    const c = readChange(root, rel);
    if (!c.intention) {
      problems.push(`Le changement « ${c.name} » n'a pas de copie figée de l'intention (intention.md).`);
      continue;
    }
    const owner = c.intention.data.proprietaire;
    if (!owner) problems.push(`Le changement « ${c.name} » ne déclare pas de propriétaire (champ « proprietaire » de intention.md).`);
    else if (!IDENTIFIANT.test(owner)) problems.push(`Le propriétaire du changement « ${c.name} » doit être un identifiant GitHub ou GitLab comme @nom (lu : ${owner}).`);
    if (!c.intention.data.intention) problems.push(`La copie figée de « ${c.name} » ne référence pas l'issue d'origine (champ « intention »).`);
  }
  return problems;
}

export async function run(opts) {
  const root = process.cwd();
  const base = opts.base ?? prBase();
  if (!base) {
    console.log('✅ Propriétaire : hors PR, rien à vérifier.');
    return 0;
  }
  if (!fileAt(base, 'forge.config.json', root)) {
    console.log("✅ Propriétaire : PR d'installation du kit (la branche de base n'est pas encore sous forge-kit).");
    return 0;
  }
  const problems = check(root, changedFiles(base, 'HEAD', root), loadConfig(root));
  return report('Propriétaire du changement', problems, 'changement rattaché à une intention et à son propriétaire');
}
