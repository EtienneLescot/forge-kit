// Le contrôle des dépendances : seules les failles introduites par le changement bloquent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failles, nouvelles } from '../lib/commands/dependances.mjs';

// Un extrait de rapport `npm audit --json` (format 2) : un avis peut remonter par plusieurs paquets.
const rapport = (avis) => ({
  auditReportVersion: 2,
  vulnerabilities: Object.fromEntries(
    avis.map((a) => [a.name, { name: a.name, severity: a.severity, via: [a, 'paquet-parent'] }]),
  ),
});
const TAR = { source: 1101, name: 'tar', title: 'Écriture hors du dossier', severity: 'critical', url: 'https://github.com/advisories/GHSA-tar' };
const LODASH = { source: 2202, name: 'lodash', title: 'Pollution de prototype', severity: 'high', url: 'https://github.com/advisories/GHSA-lodash' };
const BAS = { source: 3303, name: 'minimist', title: 'Peu grave', severity: 'low', url: 'https://github.com/advisories/GHSA-min' };

test('dépendances : les failles sous le seuil sont ignorées, les références textuelles aussi', () => {
  const f = failles(rapport([TAR, BAS]), 'moderate');
  assert.deepEqual([...f.keys()], ['1101']);
  assert.equal(f.get('1101').paquet, 'tar');
  assert.equal(failles(rapport([BAS]), 'low').size, 1);
});

test('dépendances : une faille déjà présente sur la branche cible ne bloque pas, une nouvelle bloque', () => {
  const avant = failles(rapport([TAR]));
  const apres = failles(rapport([TAR, LODASH]));
  assert.deepEqual(nouvelles(avant, apres).map((f) => f.paquet), ['lodash']);
  assert.deepEqual(nouvelles(apres, apres), []);
  assert.deepEqual(nouvelles(new Map(), apres).map((f) => f.id), ['1101', '2202']);
});
