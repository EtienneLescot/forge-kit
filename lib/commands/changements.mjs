// Un seul changement actif par exigence (garde-fou 1 d'OpenSpec).
import { listChanges, readChange } from '../openspec.mjs';
import { report } from '../util.mjs';

export function conflicts(root) {
  const owners = new Map();
  for (const rel of listChanges(root)) {
    const change = readChange(root, rel);
    for (const cap of change.capabilities) {
      for (const d of cap.deltas) {
        const key = `${cap.capability} › ${d.requirement}`;
        if (!owners.has(key)) owners.set(key, new Set());
        owners.get(key).add(change.name);
      }
    }
  }
  return [...owners].filter(([, set]) => set.size > 1).map(([key, set]) => `L'exigence « ${key} » est touchée par ${set.size} changements actifs : ${[...set].join(', ')}`);
}

export async function run() {
  const problems = conflicts(process.cwd());
  return report('Un changement actif par exigence', problems, 'aucune exigence touchée par deux changements actifs');
}
