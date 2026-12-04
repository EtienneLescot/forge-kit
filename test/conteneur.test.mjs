// La mise en service en conteneur : les secrets de l'environnement de la porte, ou la simulation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { environnementProduction, loadConfig } from '../lib/config.mjs';
import { fichierEnv } from '../lib/commands/production.mjs';

const cfg = (conteneur) => loadConfig(tmpdir(), JSON.stringify({ miseEnService: 'conteneur', conteneur }));
const SIMULATION = { services: ['node outils/psp-simule/serveur.mjs'], attendre: ['http://localhost:4010/sante'], env: { PSP_URL: 'http://localhost:4010', PSP_CLE: 'cle-simulee' } };

test('la mise en service en conteneur se lit dans la configuration, avec des valeurs par défaut', () => {
  const c = cfg({}).conteneur;
  assert.equal(c.dockerfile, 'Dockerfile');
  assert.equal(c.hebergeur, 'simule');
  assert.equal(c.fumee, '@fumee');
  assert.deepEqual(c.secrets, []);
});

test('tous les secrets déclarés présents : mode réel, avec eux seuls', () => {
  const p = environnementProduction(cfg({ secrets: ['PSP_CLE', 'PSP_SECRET_WEBHOOK'], simulation: SIMULATION }), { PSP_CLE: 'a', PSP_SECRET_WEBHOOK: 'b', AUTRE: 'c' });
  assert.equal(p.mode, 'reel');
  assert.deepEqual(p.env, { PSP_CLE: 'a', PSP_SECRET_WEBHOOK: 'b' });
  assert.deepEqual(p.services, []);
});

test('un secret absent : mode simulé, variables et services de simulation, et le nom de ce qui manque', () => {
  const p = environnementProduction(cfg({ secrets: ['PSP_CLE', 'PSP_SECRET_WEBHOOK'], simulation: SIMULATION }), { PSP_CLE: 'a' });
  assert.equal(p.mode, 'simule');
  assert.deepEqual(p.manquants, ['PSP_SECRET_WEBHOOK']);
  assert.deepEqual(p.env, SIMULATION.env);
  assert.deepEqual(p.services, SIMULATION.services);
  assert.equal(environnementProduction(cfg({}), {}).mode, 'simule');
});

test('un nom de secret invalide est refusé', () => {
  assert.throws(() => environnementProduction(cfg({ secrets: ['psp-cle'] }), {}), /majuscules/);
});

test('le fichier d’environnement de docker refuse une valeur sur plusieurs lignes', () => {
  assert.equal(fichierEnv({ A: '1', B: 'x=y' }), 'A=1\nB=x=y\n');
  assert.throws(() => fichierEnv({ CLE: 'ligne1\nligne2' }), /plusieurs lignes/);
});

test('en conteneur, la preview tourne sur l’image de production, avec la base éphémère et les variables de la preview', async () => {
  const { commandesPreview } = await import('../lib/config.mjs');
  const { envImage } = await import('../lib/commands/image.mjs');
  const c = cfg({ sante: '/api/sante' });
  assert.deepEqual(commandesPreview(c), {
    build: 'node .forge-kit/bin/forge.mjs image --construire',
    migrate: 'node .forge-kit/bin/forge.mjs image --migrer',
    start: 'node .forge-kit/bin/forge.mjs image --demarrer',
    sante: '/api/sante',
  });
  const avecPreview = loadConfig(tmpdir(), JSON.stringify({ miseEnService: 'conteneur', preview: { env: { PSP_URL: 'http://localhost:4010' } } }));
  assert.deepEqual(envImage(avecPreview, { DATABASE_URL: 'postgres://x', SECRET: 'jamais' }, 3000), {
    PSP_URL: 'http://localhost:4010',
    PORT: '3000',
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://x',
  });
  assert.equal(commandesPreview(cfg({ migrate: '' })).migrate, '');
});
