// La base de comparaison sur le poste : une branche de travail se compare à la branche par défaut,
// comme la CI le fera sur la revue, même après l'archivage du changement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { brancheParDefaut, prBase } from '../lib/util.mjs';
import { changesToCheck } from '../lib/commands/scenarios.mjs';

const git = (args, cwd) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@exemple.org', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

function ecrire(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

const SPEC = '## ADDED Requirements\n\n### Requirement: Réserver\nLe système SHALL réserver.\n\n#### Scenario: Réserver une salle libre\n- **WHEN** je réserve\n- **THEN** c’est réservé\n';

/** Un dépôt amont avec main, et un clone sur une branche de travail dont le changement est déjà archivé. */
function poste() {
  const dossier = mkdtempSync(join(tmpdir(), 'forge-base-'));
  const amont = join(dossier, 'amont');
  mkdirSync(amont);
  git(['init', '-q', '-b', 'main'], amont);
  ecrire(amont, { 'README.md': 'projet\n' });
  git(['add', '.'], amont);
  git(['commit', '-q', '-m', 'init'], amont);
  const clone = join(dossier, 'poste');
  git(['clone', '-q', amont, clone], dossier);
  git(['switch', '-q', '-c', 'intention-1-reserver'], clone);
  ecrire(clone, { 'openspec/changes/archive/2026-12-04-reserver/specs/reservation/spec.md': SPEC, 'src/a.ts': 'export {};\n' });
  git(['add', '.'], clone);
  git(['commit', '-q', '-m', 'feat: réserver'], clone);
  return clone;
}

test('sur une branche de travail, hors CI, la base est la branche par défaut', () => {
  const clone = poste();
  assert.equal(prBase({}, clone), 'origin/main');
  // La CI garde sa propre base : la branche cible, ou rien hors revue.
  assert.equal(prBase({ GITHUB_BASE_REF: 'develop' }, clone), 'origin/develop');
  assert.equal(prBase({ CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main' }, clone), 'origin/main');
  assert.equal(prBase({ CI: 'true' }, clone), null);
  assert.equal(prBase({ GITLAB_CI: 'true' }, clone), null);
  assert.equal(prBase({ FORGE_BASE: 'origin/autre' }, clone), 'origin/autre');
  // Sur la branche par défaut elle-même, rien à comparer.
  git(['switch', '-q', 'main'], clone);
  assert.equal(prBase({}, clone), null);
});

test('sans origin/HEAD, la branche par défaut est origin/main ; sans origin, il n’y a pas de base', () => {
  const clone = poste();
  git(['remote', 'set-head', 'origin', '-d'], clone);
  assert.equal(brancheParDefaut(clone), 'origin/main');
  assert.equal(prBase({}, clone), 'origin/main');
  git(['remote', 'remove', 'origin'], clone);
  assert.equal(brancheParDefaut(clone), null);
  assert.equal(prBase({}, clone), null);
});

test('après l’archivage, les scénarios du changement restent à contrôler sur le poste', () => {
  const clone = poste();
  assert.deepEqual(changesToCheck(clone, prBase({}, clone)), ['openspec/changes/archive/2026-12-04-reserver']);
  // Sans base, seuls les changements actifs comptent : le changement archivé échappait au contrôle.
  assert.deepEqual(changesToCheck(clone, null), []);
});

test('un changement pas encore commité est déjà dans la liste des scénarios', () => {
  const clone = poste();
  ecrire(clone, { 'openspec/changes/annuler/specs/reservation/spec.md': SPEC });
  assert.deepEqual(changesToCheck(clone, prBase({}, clone)), ['openspec/changes/annuler', 'openspec/changes/archive/2026-12-04-reserver']);
});
