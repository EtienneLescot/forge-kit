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

// Les variables sans secret, et les secrets réservés à la migration (v0.8.0).
const COMPLET = {
  secrets: ['DATABASE_URL', 'PAIEMENT_CLE'],
  migration: { secrets: ['DATABASE_MIGRATION_URL'] },
  env: { NB_PROXYS_CONFIANCE: '1' },
  variables: ['SITE_URL', 'PAIEMENT_API_URL'],
  simulation: {
    services: ['node outils/paiement-simule.mjs'],
    attendre: ['http://localhost:4010/sante'],
    env: { PAIEMENT_CLE: 'cle-simulee', PAIEMENT_API_URL: 'http://localhost:4010', DATABASE_MIGRATION_URL: 'postgres://proprietaire@localhost/base' },
  },
};
const SECRETS = { DATABASE_URL: 'postgres://app@db/base', PAIEMENT_CLE: 'k', DATABASE_MIGRATION_URL: 'postgres://proprietaire@db/base', GITHUB_TOKEN: 'jamais' };
const VARIABLES = { SITE_URL: 'https://exemple.org', PAIEMENT_API_URL: 'https://paiement.exemple', AUTRE: 'jamais' };

test('mode réel : les valeurs fixes, les variables déclarées de la porte et les secrets ; la migration à part', () => {
  const p = environnementProduction(cfg(COMPLET), SECRETS, VARIABLES);
  assert.equal(p.mode, 'reel');
  assert.deepEqual(p.env, {
    NB_PROXYS_CONFIANCE: '1',
    SITE_URL: 'https://exemple.org',
    PAIEMENT_API_URL: 'https://paiement.exemple',
    DATABASE_URL: 'postgres://app@db/base',
    PAIEMENT_CLE: 'k',
  });
  assert.deepEqual(p.migration, { DATABASE_MIGRATION_URL: 'postgres://proprietaire@db/base' });
  assert.deepEqual(p.masques, ['DATABASE_URL', 'PAIEMENT_CLE', 'DATABASE_MIGRATION_URL'], 'seuls les secrets sont masqués');
});

test('mode réel : une variable déclarée absente de la porte fait échouer la préparation, en la nommant', () => {
  const { SITE_URL: _, ...sansSite } = VARIABLES;
  assert.throws(() => environnementProduction(cfg(COMPLET), SECRETS, sansSite), /absente\(s\) de l'environnement GitHub « production » : SITE_URL\./);
  const auto = loadConfig(tmpdir(), JSON.stringify({ curseur: 'tout-automatique', miseEnService: 'conteneur', conteneur: COMPLET }));
  assert.throws(() => environnementProduction(auto, SECRETS, {}), /« production-auto » : SITE_URL, PAIEMENT_API_URL\./);
});

test('le mode se décide sur les secrets seuls, ceux de la migration compris', () => {
  const { DATABASE_MIGRATION_URL: _, ...sansMigration } = SECRETS;
  const p = environnementProduction(cfg(COMPLET), sansMigration, VARIABLES);
  assert.equal(p.mode, 'simule');
  assert.deepEqual(p.manquants, ['DATABASE_MIGRATION_URL']);
  // Des variables seules, sans secret déclaré : toujours en simulation.
  assert.equal(environnementProduction(cfg({ variables: ['SITE_URL'] }), {}, VARIABLES).mode, 'simule');
});

test('mode simulé : la simulation l’emporte sur les variables et les valeurs fixes, et une variable absente n’échoue pas', () => {
  const p = environnementProduction(cfg({ ...COMPLET, env: { NB_PROXYS_CONFIANCE: '1', PAIEMENT_API_URL_SECOURS: 'x' } }), {}, { PAIEMENT_API_URL: 'https://paiement.exemple' });
  assert.equal(p.mode, 'simule');
  assert.deepEqual(p.env, {
    NB_PROXYS_CONFIANCE: '1',
    PAIEMENT_API_URL_SECOURS: 'x',
    PAIEMENT_API_URL: 'http://localhost:4010',
    PAIEMENT_CLE: 'cle-simulee',
  });
  assert.deepEqual(p.absentes, ['SITE_URL'], 'PAIEMENT_API_URL a sa valeur de simulation');
  assert.deepEqual(p.masques, []);
});

test('mode simulé : une valeur de simulation d’un secret de migration ne va qu’à la migration', () => {
  const p = environnementProduction(cfg(COMPLET), {}, VARIABLES);
  assert.deepEqual(p.migration, { DATABASE_MIGRATION_URL: 'postgres://proprietaire@localhost/base' });
  assert.equal('DATABASE_MIGRATION_URL' in p.env, false);
  assert.deepEqual(environnementProduction(cfg({ migration: { secrets: ['DATABASE_MIGRATION_URL'] } }), {}).migration, {});
});

test('une configuration sans les nouvelles clés se comporte comme avant', () => {
  const p = environnementProduction(cfg({ secrets: ['PSP_CLE'], simulation: SIMULATION }), { PSP_CLE: 'a' }, { SITE_URL: 'ignorée' });
  assert.deepEqual(p.env, { PSP_CLE: 'a' });
  assert.deepEqual(p.migration, {});
  assert.deepEqual(p.absentes, []);
  const c = cfg({}).conteneur;
  assert.deepEqual([c.env, c.variables, c.migration], [{}, [], { secrets: [] }]);
});

test('les nouvelles clés refusent les noms réservés, les noms en minuscules et les valeurs sur plusieurs lignes', () => {
  const essai = (conteneur, variables = {}) => () => environnementProduction(cfg(conteneur), {}, variables);
  for (const nom of ['PORT', 'NODE_ENV', 'GITHUB_TOKEN', 'NODE_OPTIONS', 'PATH', 'LD_PRELOAD']) {
    assert.throws(essai({ env: { [nom]: 'x' } }), new RegExp(`conteneur\\.env « ${nom} » est réservée`));
    assert.throws(essai({ variables: [nom] }), new RegExp(`conteneur\\.variables « ${nom} » est réservée`));
    assert.throws(essai({ migration: { secrets: [nom] } }), new RegExp(`conteneur\\.migration\\.secrets « ${nom} » est réservée`));
  }
  assert.throws(essai({ env: { site_url: 'x' } }), /majuscules/);
  assert.throws(essai({ variables: ['site-url'] }), /majuscules/);
  assert.throws(essai({ env: { SITE_URL: 'a\nB=c' } }), /conteneur\.env « SITE_URL » doit être une chaîne sur une ligne/);
  assert.throws(essai({ env: { NB_PROXYS_CONFIANCE: 1 } }), /une chaîne sur une ligne/);
  assert.throws(essai({ variables: ['SITE_URL'] }, { SITE_URL: 'a\nB=c' }), /variable de l'environnement « production » « SITE_URL » doit être une chaîne sur une ligne/);
});

test('un nom n’a qu’une place : un secret de migration ne peut pas être aussi un secret de l’application', () => {
  assert.throws(() => environnementProduction(cfg({ secrets: ['DATABASE_URL'], migration: { secrets: ['DATABASE_URL'] } }), {}), /à la fois dans conteneur\.secrets et dans conteneur\.migration\.secrets/);
  assert.throws(() => environnementProduction(cfg({ env: { SITE_URL: 'x' }, variables: ['SITE_URL'] }), {}), /à la fois dans conteneur\.variables et dans conteneur\.env/);
  assert.throws(() => environnementProduction(cfg({ secrets: ['SITE_URL'], variables: ['SITE_URL'] }), {}), /une seule place par nom/);
});

/** Lance `forge production` dans un projet temporaire, avec l'environnement de la porte simulé. */
async function preparer(t, conteneur, { secrets = {}, variables = {} } = {}) {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { run } = await import('../lib/commands/production.mjs');
  const root = mkdtempSync(join(tmpdir(), 'forge-production-'));
  writeFileSync(join(root, 'forge.config.json'), JSON.stringify({ miseEnService: 'conteneur', conteneur }));
  const avant = { cwd: process.cwd(), env: { ...process.env } };
  t.after(() => {
    process.chdir(avant.cwd);
    for (const k of ['FORGE_SECRETS_JSON', 'FORGE_VARIABLES_JSON', 'GITHUB_ACTIONS', 'GITHUB_OUTPUT', 'GITHUB_STEP_SUMMARY']) {
      if (k in avant.env) process.env[k] = avant.env[k];
      else delete process.env[k];
    }
  });
  process.chdir(root);
  Object.assign(process.env, { FORGE_SECRETS_JSON: JSON.stringify(secrets), FORGE_VARIABLES_JSON: JSON.stringify(variables), GITHUB_ACTIONS: 'true' });
  delete process.env.GITHUB_OUTPUT;
  delete process.env.GITHUB_STEP_SUMMARY;
  t.mock.method(console, 'log', () => {});
  const code = await run({ _: [] });
  const lignes = console.log.mock.calls.map((c) => c.arguments.join(' '));
  const lire = (f) => readFileSync(join(root, f), 'utf8');
  return { code, lignes, application: lire('production.env'), migration: lire('migration.env') };
}

test('forge production écrit production.env pour l’application et migration.env pour la seule migration, et ne masque que les secrets', async (t) => {
  const r = await preparer(t, COMPLET, { secrets: SECRETS, variables: VARIABLES });
  assert.equal(r.code, 0);
  assert.equal(
    r.application,
    'NB_PROXYS_CONFIANCE=1\nSITE_URL=https://exemple.org\nPAIEMENT_API_URL=https://paiement.exemple\nDATABASE_URL=postgres://app@db/base\nPAIEMENT_CLE=k\nPORT=3000\nNODE_ENV=production\n',
  );
  assert.equal(r.migration, 'DATABASE_MIGRATION_URL=postgres://proprietaire@db/base\n');
  const masques = r.lignes.filter((l) => l.startsWith('::add-mask::'));
  assert.deepEqual(masques, ['::add-mask::postgres://app@db/base', '::add-mask::k', '::add-mask::postgres://proprietaire@db/base']);
  const compte = r.lignes.filter((l) => !l.startsWith('::add-mask::')).join('\n');
  assert.match(compte, /Mode réel : 3 secret\(s\) de l'environnement « production », dont 1 réservé\(s\) à la migration\./);
  assert.match(compte, /Variables sans secret : NB_PROXYS_CONFIANCE, SITE_URL, PAIEMENT_API_URL\./);
  assert.doesNotMatch(compte, /postgres:|=k\b/, 'aucune valeur secrète dans le compte rendu');
});

test('forge production sans les nouvelles clés : un migration.env vide, comme avant pour l’application', async (t) => {
  const r = await preparer(t, { secrets: ['PSP_CLE'], simulation: SIMULATION });
  assert.equal(r.application, 'PSP_URL=http://localhost:4010\nPSP_CLE=cle-simulee\nPORT=3000\nNODE_ENV=production\n');
  assert.equal(r.migration, '');
  assert.ok(r.lignes.some((l) => /Mode simulé : secret\(s\) absent\(s\) de l'environnement « production » \(PSP_CLE\)/.test(l)));
  assert.equal(r.lignes.filter((l) => l.startsWith('::add-mask::')).length, 0);
});

test('en preview, un secret de migration défini par preview.env ne va qu’à la migration de l’image', async () => {
  const { envImage } = await import('../lib/commands/image.mjs');
  const c = loadConfig(
    tmpdir(),
    JSON.stringify({ miseEnService: 'conteneur', conteneur: { migration: { secrets: ['DATABASE_MIGRATION_URL'] } }, preview: { env: { DATABASE_MIGRATION_URL: 'postgres://proprietaire@localhost/preview', HORLOGE: 'fixe' } } }),
  );
  const base = { DATABASE_URL: 'postgres://x' };
  assert.equal('DATABASE_MIGRATION_URL' in envImage(c, base, 3000), false);
  assert.equal(envImage(c, base, 3000).HORLOGE, 'fixe');
  assert.equal(envImage(c, base, 3000, { migration: true }).DATABASE_MIGRATION_URL, 'postgres://proprietaire@localhost/preview');
});

// Le workflow de déploiement, côté conteneur.
const DEPLOIEMENT = new URL('../.github/workflows/deploiement.yml', import.meta.url);

test('le déploiement lit les variables de la porte, et seule la migration reçoit migration.env', async () => {
  const { readFileSync } = await import('node:fs');
  const texte = readFileSync(DEPLOIEMENT, 'utf8');
  assert.match(texte, /FORGE_SECRETS_JSON: \$\{\{ toJSON\(secrets\) \}\}\n\s+FORGE_VARIABLES_JSON: \$\{\{ toJSON\(vars\) \}\}\n\s+run: node \.forge-kit\/bin\/forge\.mjs production\n/);
  const runs = [...texte.matchAll(/docker run [^\n]*/g)].map((m) => m[0]);
  const migration = runs.filter((r) => r.includes('$MIGRATE'));
  assert.equal(migration.length, 1);
  assert.match(migration[0], /--env-file production\.env --env-file migration\.env/);
  for (const r of runs.filter((r) => !r.includes('$MIGRATE'))) assert.doesNotMatch(r, /migration\.env/, `l'application ne reçoit pas migration.env : ${r}`);
  // Le job de la mise en service lit ses réglages sans les variables de la preview.
  assert.doesNotMatch(texte, /forge\.mjs config --env-preview/);
});

test('chaque docker push vers le registre est réessayé : trois essais, après 10 s puis 30 s', async () => {
  const { mkdtempSync, readFileSync, writeFileSync, chmodSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const texte = readFileSync(DEPLOIEMENT, 'utf8');
  const etape = texte.slice(texte.indexOf("- name: Publier l'image sur le registre de GitHub"), texte.indexOf('- name: Préparer l'));
  assert.equal([...etape.matchAll(/^\s+docker push /gm)].length, 1, 'un seul docker push, dans la fonction de réessai');
  assert.match(etape, /^\s+pousser "\$REF"$/m);
  assert.match(etape, /^\s+pousser "\$image:production"$/m);
  const fonction = /^( *)pousser\(\) \{\n[\s\S]*?\n\1\}\n/m.exec(etape);
  assert.ok(fonction, 'la fonction pousser est introuvable');
  const corps = fonction[0].replace(new RegExp(`^${fonction[1]}`, 'gm'), '');

  // Un faux docker qui refuse les N premiers envois, et un sleep qui note l'attente au lieu d'attendre.
  const dossier = mkdtempSync(join(tmpdir(), 'forge-push-'));
  writeFileSync(
    join(dossier, 'docker'),
    '#!/usr/bin/env bash\nn=$(cat "$DOSSIER/essais" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$DOSSIER/essais"\n[ "$n" -gt "$REFUS" ] || { echo "denied" >&2; exit 1; }\n',
  );
  chmodSync(join(dossier, 'docker'), 0o755);
  const pousser = (refus) => {
    spawnSync('rm', ['-f', join(dossier, 'essais')]);
    return spawnSync('bash', ['-c', `set -e\nsleep() { echo "attente $1"; }\n${corps}\npousser ghcr.io/o/r:production`], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dossier}:${process.env.PATH}`, DOSSIER: dossier, REFUS: String(refus) },
    });
  };
  const apresDeuxRefus = pousser(2);
  assert.equal(apresDeuxRefus.status, 0, apresDeuxRefus.stderr);
  assert.deepEqual(apresDeuxRefus.stdout.match(/attente \d+/g), ['attente 10', 'attente 30']);
  assert.equal(apresDeuxRefus.stdout.match(/::warning title=Registre::/g).length, 2);
  const toujoursRefuse = pousser(9);
  assert.notEqual(toujoursRefuse.status, 0);
  assert.equal(readFileSync(join(dossier, 'essais'), 'utf8').trim(), '3');
  assert.match(toujoursRefuse.stdout, /::error title=Registre::docker push ghcr\.io\/o\/r:production refusé après 3 essais\./);
});
