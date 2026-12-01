// La quality gate, en outils libres : couverture des lignes modifiées (diff-cover, Apache-2.0)
// et duplication (jscpd, MIT). Les bugs et code smells passent par ESLint (eslint-plugin-sonarjs),
// les vulnérabilités par CodeQL.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { loadConfig } from '../config.mjs';
import { prBase, report } from '../util.mjs';

export const DIFF_COVER = 'diff-cover==11.0.5';
export const JSCPD = 'jscpd@5.4.3';

export async function run(opts) {
  const cfg = loadConfig();
  const q = { couvertureMin: 80, duplicationMax: 3, chemins: ['src'], ...(cfg.qualite ?? {}) };
  const problems = [];
  const base = opts.base ?? prBase();

  if (base) {
    const lcov = opts.lcov ?? 'coverage/lcov.info';
    if (!existsSync(lcov)) problems.push(`Rapport de couverture absent (${lcov}).`);
    else {
      console.log(`Couverture des lignes modifiées (seuil ${q.couvertureMin} %) :`);
      const r = spawnSync('pipx', ['run', '--spec', DIFF_COVER, 'diff-cover', lcov, `--compare-branch=${base}`, `--fail-under=${q.couvertureMin}`], { stdio: 'inherit' });
      if (r.error) problems.push(`diff-cover n'a pas pu être lancé (${r.error.message}).`);
      else if (r.status !== 0) problems.push(`La couverture des lignes modifiées est sous ${q.couvertureMin} %. Ajoutez les tests manquants.`);
    }
  } else console.log('Couverture des lignes modifiées : hors PR, non vérifiée.');

  console.log(`\nDuplication (seuil ${q.duplicationMax} %) :`);
  const d = spawnSync('npx', ['--yes', JSCPD, '--threshold', String(q.duplicationMax), '--min-tokens', '50', '--reporters', 'console', ...q.chemins], { stdio: 'inherit' });
  if (d.status !== 0) problems.push(`La duplication dépasse ${q.duplicationMax} % dans ${q.chemins.join(', ')}.`);

  return report('Qualité', problems, `couverture du code modifié ≥ ${q.couvertureMin} %, duplication ≤ ${q.duplicationMax} %`);
}
