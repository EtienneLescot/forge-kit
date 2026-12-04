// La preview et ses services de test : un prestataire simulé démarré avant l'application, et des variables sans secret.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { environnementPreview, loadConfig } from '../lib/config.mjs';
import { attendreAdresse } from '../lib/commands/services.mjs';

const cfg = (preview) => loadConfig(tmpdir(), JSON.stringify({ preview }));

test('la preview lit ses services, ses adresses à attendre et ses variables', () => {
  const e = environnementPreview(cfg({ services: 'node simulateur.mjs', attendre: ['http://localhost:4010/sante'], env: { PSP_URL: 'http://localhost:4010' } }));
  assert.deepEqual(e, { services: ['node simulateur.mjs'], attendre: ['http://localhost:4010/sante'], env: { PSP_URL: 'http://localhost:4010' } });
  assert.deepEqual(environnementPreview(loadConfig(tmpdir(), '{}')), { services: [], attendre: [], env: {} });
});

test('les variables de la preview refusent les noms réservés et les valeurs sur plusieurs lignes', () => {
  assert.throws(() => environnementPreview(cfg({ env: { psp_url: 'x' } })), /majuscules/);
  assert.throws(() => environnementPreview(cfg({ env: { GITHUB_TOKEN: 'x' } })), /réservée/);
  assert.throws(() => environnementPreview(cfg({ env: { NODE_OPTIONS: '--require x' } })), /réservée/);
  assert.throws(() => environnementPreview(cfg({ env: { PSP_URL: 'a\nB=c' } })), /une ligne/);
});

test('forge services attend qu’un service réponde', async () => {
  const srv = createServer((req, res) => res.end('ok'));
  await new Promise((ok) => srv.listen(0, ok));
  try {
    assert.equal(await attendreAdresse(`http://localhost:${srv.address().port}/sante`, { essais: 3, pauseMs: 10 }), true);
  } finally {
    srv.close();
  }
  assert.equal(await attendreAdresse('http://localhost:9/rien', { essais: 2, pauseMs: 10 }), false);
});

test('forge config ne verse les variables de la preview dans le job que sur demande (--env-preview)', async (t) => {
  const { mkdtempSync, readFileSync, writeFileSync, existsSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { run } = await import('../lib/commands/config.mjs');
  const root = mkdtempSync(join(tmpdir(), 'forge-config-'));
  writeFileSync(join(root, 'forge.config.json'), JSON.stringify({ miseEnService: 'conteneur', preview: { env: { HORLOGE_DE_TEST: 'oui' } } }));
  t.mock.method(console, 'log', () => {});
  const env = { GITHUB_ENV: join(root, 'env'), GITHUB_OUTPUT: join(root, 'sorties') };

  // Le job de la mise en service : ses réglages, sans aucun réglage de la preview.
  assert.equal(await run({ _: [] }, { root, env }), 0);
  assert.equal(existsSync(env.GITHUB_ENV), false);
  assert.match(readFileSync(env.GITHUB_OUTPUT, 'utf8'), /^mise_en_service=conteneur$/m);

  // Le job de la preview les demande.
  assert.equal(await run({ _: [], 'env-preview': true }, { root, env }), 0);
  assert.equal(readFileSync(env.GITHUB_ENV, 'utf8'), 'HORLOGE_DE_TEST=oui\n');
  const preview = readFileSync(new URL('../.github/workflows/preview.yml', import.meta.url), 'utf8');
  assert.match(preview, /run: node \.forge-kit\/bin\/forge\.mjs config --env-preview\n/);
});
