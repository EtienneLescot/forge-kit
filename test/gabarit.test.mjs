// Les couches : extends dans la configuration, fichiers gérés regénérés, fichiers du projet copiés une fois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { ecarts, fichiersGeres, installerProjet, MANIFESTE, synchroniser } from '../lib/gabarit.mjs';

function projet(fichiers) {
  const root = mkdtempSync(join(tmpdir(), 'forge-gabarit-'));
  for (const [rel, contenu] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), typeof contenu === 'string' ? contenu : JSON.stringify(contenu));
  }
  return root;
}

// Une distribution installée dans node_modules, avec son preset et son gabarit.
const DISTRIBUTION = {
  'node_modules/dist-exemple/package.json': { name: 'dist-exemple', version: '1.0.0', forge: { preset: 'preset.json', gabarit: 'gabarit' } },
  'node_modules/dist-exemple/preset.json': { curseur: 'tout-automatique', qualite: { couvertureMin: 90 } },
  'node_modules/dist-exemple/gabarit/geres/.rulesync/rules/organisation.md': 'Règles de l’organisation\n',
  'node_modules/dist-exemple/gabarit/geres/.github/workflows/forge.yml': 'name: forge\n# version distribution @KIT_REF\n',
  'node_modules/dist-exemple/gabarit/projet/forge.config.json': { extends: 'dist-exemple', proprietaire: '@equipe' },
};

test('extends : un preset local, puis le projet ; les objets se fusionnent, la dernière couche l’emporte', () => {
  const root = projet({
    'preset.json': { curseur: 'tout-automatique', tests: ['a.test.ts'], qualite: { couvertureMin: 90, duplicationMax: 3 } },
    'forge.config.json': { extends: './preset.json', qualite: { duplicationMax: 5 } },
  });
  const cfg = loadConfig(root);
  assert.equal(cfg.curseur, 'tout-automatique');
  assert.deepEqual(cfg.tests, ['a.test.ts']);
  assert.deepEqual(cfg.qualite, { couvertureMin: 90, duplicationMax: 5 });
  assert.equal(cfg.extends, undefined);
});

test('extends : une distribution installée apporte son preset et ses fichiers gérés', () => {
  const root = projet({ ...DISTRIBUTION, 'forge.config.json': { extends: 'dist-exemple' } });
  assert.equal(loadConfig(root).curseur, 'tout-automatique');
  const geres = fichiersGeres(root, { ref: 'v9.9.9' });
  assert.ok(geres.has('.rulesync/rules/organisation.md'), 'fichier ajouté par la distribution');
  assert.ok(geres.has('.rulesync/rules/forge.md'), 'fichier du kit toujours présent');
  assert.equal(geres.get('.github/workflows/forge.yml').contenu.toString(), 'name: forge\n# version distribution @v9.9.9\n');
});

test('extends : un paquet absent ou un cycle donnent une erreur claire', () => {
  assert.throws(() => loadConfig(projet({ 'forge.config.json': { extends: 'absent' } })), /n'est pas installé/);
  const cycle = projet({
    'a.json': { extends: './b.json' },
    'b.json': { extends: './a.json' },
    'forge.config.json': { extends: './a.json' },
  });
  assert.throws(() => loadConfig(cycle), /cycle/);
});

test('sync : écrit les fichiers gérés à la version du kit, avec leur manifeste', () => {
  const root = projet({});
  synchroniser(root, fichiersGeres(root, { ref: 'v9.9.9' }));
  const forge = readFileSync(join(root, '.github/workflows/forge.yml'), 'utf8');
  assert.match(forge, /socle\.yml@v9\.9\.9/);
  assert.doesNotMatch(forge, /KIT_REF/);
  assert.ok(existsSync(join(root, '.github/ISSUE_TEMPLATE/intention.yml')));
  const manifeste = JSON.parse(readFileSync(join(root, MANIFESTE), 'utf8'));
  assert.equal(manifeste.kit, 'v9.9.9');
  assert.ok(manifeste.fichiers['.rulesync/skills/demarrer/SKILL.md']);
  assert.deepEqual(ecarts(root, fichiersGeres(root, { ref: 'v9.9.9' })), []);
});

test('sync --verifier : un fichier géré modifié, supprimé ou obsolète est signalé', () => {
  const root = projet({});
  synchroniser(root, fichiersGeres(root, { ref: 'v9.9.9' }));
  writeFileSync(join(root, '.rulesync/rules/forge.md'), 'modifié à la main\n');
  writeFileSync(join(root, '.github/pull_request_template.md'), '');
  const manifeste = JSON.parse(readFileSync(join(root, MANIFESTE), 'utf8'));
  manifeste.fichiers['.rulesync/rules/ancienne.md'] = '0';
  writeFileSync(join(root, MANIFESTE), JSON.stringify(manifeste));
  writeFileSync(join(root, '.rulesync/rules/ancienne.md'), 'plus produite par aucune couche\n');
  const e = ecarts(root, fichiersGeres(root, { ref: 'v9.9.9' }));
  const etat = (rel) => e.find((x) => x.rel === rel)?.etat;
  assert.equal(etat('.rulesync/rules/forge.md'), 'modifié');
  assert.equal(etat('.github/pull_request_template.md'), 'modifié');
  assert.equal(etat('.rulesync/rules/ancienne.md'), 'obsolète');
  assert.equal(etat(MANIFESTE), 'modifié');
});

test('sync : une montée de version supprime les fichiers gérés qu’aucune couche ne produit plus', () => {
  const root = projet({ ...DISTRIBUTION, 'forge.config.json': { extends: 'dist-exemple' } });
  synchroniser(root, fichiersGeres(root, { ref: 'v9.9.9' }));
  assert.ok(existsSync(join(root, '.rulesync/rules/organisation.md')));
  writeFileSync(join(root, 'forge.config.json'), '{}');
  const { supprimes } = synchroniser(root, fichiersGeres(root, { ref: 'v9.9.9' }));
  assert.deepEqual(supprimes, ['.rulesync/rules/organisation.md']);
  assert.equal(existsSync(join(root, '.rulesync/rules/organisation.md')), false);
});

test('les fichiers du projet sont copiés une seule fois, et la distribution passe devant le kit', () => {
  const root = projet({ ...DISTRIBUTION, 'openspec/config.yaml': 'schema: perso\n' });
  const { copies, gardes } = installerProjet(root, { raw: { extends: ['dist-exemple'] } });
  assert.ok(gardes.includes('openspec/config.yaml'));
  assert.equal(readFileSync(join(root, 'openspec/config.yaml'), 'utf8'), 'schema: perso\n');
  assert.ok(copies.includes('forge.config.json'));
  assert.equal(JSON.parse(readFileSync(join(root, 'forge.config.json'), 'utf8')).proprietaire, '@equipe');
});
