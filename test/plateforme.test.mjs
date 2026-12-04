// L'adaptateur de plateforme : détection, et appels de l'adaptateur GitLab sur une API simulée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { detecter, exigerGitHub } from '../lib/plateforme.mjs';
import { cheminProjet, gitlab } from '../lib/plateformes/gitlab.mjs';

const git = (args, cwd, ignorerErreur = false) => {
  try {
    execFileSync('git', args, { cwd, stdio: 'ignore' });
  } catch (e) {
    if (!ignorerErreur) throw e;
  }
};

const ENV = { GITLAB_TOKEN: 'jeton', CI_PROJECT_PATH: 'groupe/sous-groupe/projet', CI_API_V4_URL: 'https://gitlab.exemple/api/v4' };
const PROJET = encodeURIComponent('groupe/sous-groupe/projet');

/** Une API GitLab simulée : les routes répondent dans l'ordre déclaré, et chaque appel est noté. */
function api(routes) {
  const appels = [];
  const fetchFn = async (url, init) => {
    const chemin = url.replace(ENV.CI_API_V4_URL, '');
    const envoye = init.body instanceof FormData ? init.body : init.body ? JSON.parse(init.body) : undefined;
    appels.push({ methode: init.method, chemin, corps: envoye, entetes: init.headers });
    const route = routes.find(([m, motif]) => m === init.method && motif.test(chemin));
    if (!route) return new Response('{"message":"404 Not Found"}', { status: 404 });
    const [, , status, corps] = route;
    return new Response(corps === undefined ? '' : JSON.stringify(corps), { status });
  };
  return { appels, fetchFn };
}

test('détection : la variable, puis la CI, puis la configuration', () => {
  const vide = mkdtempSync(join(tmpdir(), 'forge-plateforme-'));
  assert.equal(detecter({ FORGE_PLATEFORME: 'gitlab', GITHUB_ACTIONS: 'true' }, vide), 'gitlab');
  assert.equal(detecter({ GITLAB_CI: 'true' }, vide), 'gitlab');
  assert.equal(detecter({ GITHUB_ACTIONS: 'true' }, vide), 'github');
  writeFileSync(join(vide, 'forge.config.json'), '{"plateforme":"gitlab"}');
  assert.equal(detecter({}, vide), 'gitlab');
  assert.throws(() => exigerGitHub('local', 'gitlab'), /pas encore disponible sur gitlab/);
});

test('GitLab : le chemin du projet se lit dans l’adresse de origin, en HTTPS comme en SSH', () => {
  assert.equal(cheminProjet({ CI_PROJECT_PATH: 'a/b' }), 'a/b');
  const depot = mkdtempSync(join(tmpdir(), 'forge-origin-'));
  git(['init', '-q'], depot);
  for (const [url, attendu] of [
    ['https://gitlab.com/groupe/projet.git', 'groupe/projet'],
    ['git@gitlab.com:groupe/sous/projet.git', 'groupe/sous/projet'],
  ]) {
    git(['remote', 'remove', 'origin'], depot, true);
    git(['remote', 'add', 'origin', url], depot);
    assert.equal(cheminProjet({}, depot), attendu);
    assert.equal(detecter({}, depot), 'gitlab');
  }
});

test('GitLab : une issue lue est normalisée, et l’auteur est fiable à partir du rôle Developer', async () => {
  const { fetchFn } = api([
    ['GET', new RegExp(`^/projects/${PROJET}/issues/7$`), 200, { iid: 7, title: 'Intention : rapport', description: '### Problème\n\nX', labels: ['intention'], updated_at: '2026-12-02', author: { id: 42 }, web_url: 'https://gitlab.exemple/i/7' }],
    ['GET', new RegExp(`^/projects/${PROJET}/members/all/42$`), 200, { access_level: 30 }],
  ]);
  const issue = await gitlab({ env: ENV, fetchFn }).lireIssue(7);
  assert.deepEqual(issue, { numero: 7, titre: 'Intention : rapport', corps: '### Problème\n\nX', etiquettes: ['intention'], majLe: '2026-12-02', fiable: true, url: 'https://gitlab.exemple/i/7' });
});

test('GitLab : un commentaire marqué est créé, puis mis à jour au lieu d’être dupliqué', async () => {
  const neuf = api([['GET', /\/merge_requests\/3\/notes/, 200, []], ['POST', /\/merge_requests\/3\/notes$/, 201, { id: 1 }]]);
  await gitlab({ env: ENV, fetchFn: neuf.fetchFn }).commenter({ type: 'revue', numero: 3 }, 'forge:dossier', 'corps');
  assert.equal(neuf.appels.at(-1).methode, 'POST');
  assert.equal(neuf.appels.at(-1).corps.body, '<!-- forge:dossier -->\ncorps');
  assert.equal(neuf.appels[0].entetes['private-token'], 'jeton');

  const existant = api([
    ['GET', /\/issues\/5\/notes/, 200, [{ id: 99, body: '<!-- forge:dor -->\nancien' }]],
    ['PUT', /\/issues\/5\/notes\/99$/, 200, { id: 99 }],
  ]);
  await gitlab({ env: ENV, fetchFn: existant.fetchFn }).commenter({ type: 'issue', numero: 5 }, 'forge:dor', 'nouveau');
  assert.equal(existant.appels.at(-1).methode, 'PUT');
  assert.match(existant.appels.at(-1).chemin, /\/issues\/5\/notes\/99$/);
});

test('GitLab : étiquettes créées au besoin, ajoutées et retirées en un appel', async () => {
  const { appels, fetchFn } = api([
    ['POST', /\/labels$/, 201, {}],
    ['PUT', /\/issues\/5$/, 200, {}],
  ]);
  const p = gitlab({ env: ENV, fetchFn });
  await p.assurerEtiquette('prête', '0e8a16', 'Prête pour le build');
  assert.deepEqual(appels.at(-1).corps, { name: 'prête', color: '#0e8a16', description: 'Prête pour le build' });
  await p.changerEtiquettes(5, { ajouter: ['prête'], retirer: ['incomplète', 'à-valider'] });
  assert.deepEqual(appels.at(-1).corps, { add_labels: 'prête', remove_labels: 'incomplète,à-valider' });
});

test('GitLab : les jobs du pipeline donnent les contrôles, avec les conclusions attendues par le dossier', async () => {
  const { fetchFn } = api([
    ['GET', /\/pipelines\/12\/jobs/, 200, [
      { name: 'socle:tests', status: 'success', web_url: 'u1' },
      { name: 'socle:secrets', status: 'failed', web_url: 'u2' },
      { name: 'socle:specs', status: 'canceled', web_url: 'u3' },
    ]],
  ]);
  const controles = await gitlab({ env: ENV, fetchFn }).controles('abc', '12');
  assert.deepEqual(controles.map((c) => c.conclusion), ['success', 'failure', 'cancelled']);
});

test('GitLab : les preuves des E2E sont déposées sur le projet, pour s’afficher dans la note', async () => {
  const root = mkdtempSync(join(tmpdir(), 'forge-preuves-'));
  mkdirSync(join(root, 'preuves'));
  writeFileSync(join(root, 'preuves', 'ok__rapport__total.webm'), 'video');
  writeFileSync(join(root, 'preuves', 'ok__rapport__total.png'), 'image');
  writeFileSync(join(root, 'preuves', 'autre.txt'), 'ignoré');
  const { appels, fetchFn } = api([['POST', /\/uploads$/, 201, { url: '/uploads/abc/fichier' }]]);
  const artefacts = await gitlab({ env: ENV, fetchFn, root }).artefacts('12');
  assert.deepEqual(artefacts.map((a) => a.nom), ['ok__rapport__total.png', 'ok__rapport__total.webm']);
  assert.ok(artefacts.every((a) => a.integre && a.url === '/uploads/abc/fichier'));
  assert.equal(appels[0].chemin, `/projects/${PROJET}/uploads`);
  assert.equal(appels[0].corps.get('file').name, 'ok__rapport__total.png');
  assert.equal(appels[0].entetes['content-type'], undefined, 'le multipart pose lui-même son en-tête');
  assert.deepEqual(await gitlab({ env: ENV, fetchFn, root: mkdtempSync(join(tmpdir(), 'forge-sans-')) }).artefacts('12'), []);
});

test('GitLab : le contexte de la CI se lit dans les variables de GitLab', () => {
  const ctx = gitlab({ env: { ...ENV, CI_MERGE_REQUEST_IID: '8', CI_COMMIT_SHA: 'abc', CI_PIPELINE_ID: '12' }, fetchFn: async () => null }).contexte();
  assert.deepEqual(ctx, { revue: 8, sha: 'abc', run: '12' });
});

test('GitLab : sans jeton, une erreur dit quoi faire', async () => {
  const p = gitlab({ env: { CI_PROJECT_PATH: 'a/b' }, fetchFn: async () => null });
  await assert.rejects(() => p.lireIssue(1), /GITLAB_TOKEN/);
});
