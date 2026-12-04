// La revue (PR ou MR) de la skill « livrer » : les commandes, sur une API GitHub ou GitLab simulée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { github } from '../lib/plateformes/github.mjs';
import { gitlab } from '../lib/plateformes/gitlab.mjs';
import { bilanControles, controles, corpsRevue, finDuJournal, fusionAuto, intentionDeLaBranche, ouvrir, revueIa, texteDiff, titreDepuisIntention } from '../lib/commands/revue.mjs';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GABARIT_MR = readFileSync(join(KIT, 'template/geres-gitlab/.gitlab/merge_request_templates/Default.md'), 'utf8');
const GABARIT_PR = readFileSync(join(KIT, 'template/geres-github/.github/pull_request_template.md'), 'utf8');

const ENV_GITLAB = { GITLAB_TOKEN: 'jeton', CI_PROJECT_PATH: 'groupe/projet', CI_API_V4_URL: 'https://gitlab.exemple/api/v4' };
const PROJET = encodeURIComponent('groupe/projet');
const ENV_GITHUB = { GITHUB_TOKEN: 'jeton', GITHUB_REPOSITORY: 'o/r' };

/**
 * Une API simulée : la première route qui correspond répond, et chaque appel est noté.
 * Une réponse peut être une fonction du rang de l'appel sur cette route, pour simuler une CI qui avance.
 */
function apiSimulee(base, routes) {
  const appels = [];
  const rangs = new Map();
  const fetchFn = async (url, init) => {
    const chemin = url.replace(base, '');
    appels.push({ methode: init.method, chemin, corps: init.body ? JSON.parse(init.body) : undefined });
    const route = routes.find(([m, motif]) => m === init.method && motif.test(chemin));
    if (!route) return new Response('{"message":"404 Not Found"}', { status: 404 });
    const rang = rangs.get(route) ?? 0;
    rangs.set(route, rang + 1);
    let [, , status, corps] = route;
    if (typeof corps === 'function') [status, corps] = corps(rang);
    if (corps === undefined) return new Response('', { status });
    return new Response(typeof corps === 'string' ? corps : JSON.stringify(corps), { status });
  };
  return { appels, fetchFn };
}

const gitlabSimule = (routes, root) => {
  const s = apiSimulee(ENV_GITLAB.CI_API_V4_URL, routes);
  return { ...s, p: gitlab({ env: ENV_GITLAB, fetchFn: s.fetchFn, root }) };
};
const githubSimule = (routes, root) => {
  const s = apiSimulee('https://api.github.com', routes);
  return { ...s, p: github({ env: ENV_GITHUB, fetchFn: s.fetchFn, root }) };
};

/** Les lignes écrites par la commande, sans les afficher. */
function sortie(t) {
  t.mock.method(console, 'log', () => {});
  return () => console.log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
}

const git = (args, cwd) => execFileSync('git', ['-c', 'user.name=Opérateur', '-c', 'user.email=operateur@exemple.org', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' }).trim();

function ecrire(root, fichiers) {
  for (const [rel, texte] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), texte);
  }
}

const INTENTION = '---\nintention: https://exemple.org/issues/7\nnumero: 7\nproprietaire: "@operateur"\ncurseur: jalons\n---\n\n# Rapport\n';

/** Un dépôt poussé sur un distant local : main, puis une branche de travail avec son changement OpenSpec. */
function depot(fichiers = {}) {
  const distant = mkdtempSync(join(tmpdir(), 'forge-distant-'));
  git(['init', '-q', '--bare', '-b', 'main'], distant);
  const root = mkdtempSync(join(tmpdir(), 'forge-revue-'));
  git(['init', '-q', '-b', 'main'], root);
  ecrire(root, { 'README.md': '# Projet\n', ...fichiers });
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'chore: départ'], root);
  git(['remote', 'add', 'origin', distant], root);
  git(['push', '-q', '-u', 'origin', 'main'], root);
  git(['switch', '-q', '-c', 'intention-7-rapport'], root);
  ecrire(root, { 'openspec/changes/rapport/intention.md': INTENTION });
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'feat: le rapport par projet'], root);
  ecrire(root, { 'src/rapport.mjs': 'export const total = 1;\n' });
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'test: le total du rapport'], root);
  git(['push', '-q', '-u', 'origin', 'intention-7-rapport'], root);
  return root;
}

function resume(root) {
  const f = join(root, '..', `resume-${Date.now()}-${Math.random()}.txt`);
  writeFileSync(f, 'Le rapport totalise les dépenses par projet. Un projet sans dépense vaut 0 $&.\n');
  return f;
}

test('le corps de la revue se remplit depuis le modèle géré, sur GitHub comme sur GitLab', () => {
  for (const gabarit of [GABARIT_PR, GABARIT_MR]) {
    const corps = corpsRevue(gabarit, { intention: '7', resume: 'Une phrase qui coûte 3 $&.', curseur: 'jalons' });
    assert.match(corps, /^Intention : #7\n\nCloses #7\n\n## Ce qui change/);
    assert.match(corps, /\n\nCurseur : jalons\n$/);
    assert.ok(corps.includes('Une phrase qui coûte 3 $&.'), 'le résumé est recopié tel quel');
    assert.doesNotMatch(corps, /<!--/);
  }
  const libre = corpsRevue('## Notes de la distribution\n', { intention: '7', resume: 'Résumé.', curseur: 'tout-automatique' });
  assert.equal(libre, '## Notes de la distribution\n\nIntention : #7\n\nCloses #7\n\nRésumé.\n\nCurseur : tout-automatique\n');
});

test('GitLab : ouvrir crée la MR par l’API, avec le titre du premier commit si l’issue est illisible, et le corps du modèle', async (t) => {
  const root = depot({ '.gitlab/merge_request_templates/Default.md': GABARIT_MR });
  const { appels, p } = gitlabSimule(
    [
      ['GET', new RegExp(`^/projects/${PROJET}$`), 200, { default_branch: 'main' }],
      ['GET', /\/merge_requests\?state=opened&source_branch=intention-7-rapport$/, 200, []],
      ['POST', new RegExp(`^/projects/${PROJET}/merge_requests$`), 201, { iid: 4, web_url: 'https://gitlab.exemple/mr/4', target_branch: 'main', sha: 'abc' }],
    ],
    root,
  );
  const lu = sortie(t);
  assert.equal(await ouvrir({ _: [], resume: resume(root) }, { p, root }), 0);
  const creation = appels.find((a) => a.methode === 'POST');
  assert.equal(creation.corps.source_branch, 'intention-7-rapport');
  assert.equal(creation.corps.target_branch, 'main');
  assert.equal(creation.corps.title, 'feat: le rapport par projet');
  assert.match(creation.corps.description, /^Intention : #7\n\nCloses #7\n/);
  assert.match(creation.corps.description, /Un projet sans dépense vaut 0 \$&\./);
  assert.match(creation.corps.description, /Curseur : jalons/);
  assert.match(lu(), /MR !4 ouverte : https:\/\/gitlab\.exemple\/mr\/4/);
});

test('GitLab : ouvrir ne duplique pas une MR déjà ouverte, et refuse une branche pas à jour sur origin', async (t) => {
  const root = depot();
  const existante = gitlabSimule([['GET', /\/merge_requests\?state=opened/, 200, [{ iid: 4, web_url: 'u4', target_branch: 'main', sha: 'abc' }]]], root);
  const lu = sortie(t);
  assert.equal(await ouvrir({ _: [], resume: resume(root), cible: 'main' }, { p: existante.p, root }), 0);
  assert.ok(!existante.appels.some((a) => a.methode === 'POST'));
  assert.match(lu(), /MR !4 déjà ouverte/);

  ecrire(root, { 'src/autre.mjs': 'export const x = 2;\n' });
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'feat: autre'], root);
  const neuve = gitlabSimule([['GET', /\/merge_requests\?state=opened/, 200, []]], root);
  await assert.rejects(() => ouvrir({ _: [], resume: resume(root), cible: 'main' }, { p: neuve.p, root }), /commits non poussés/);
});

test('GitHub : ouvrir crée la PR sur la branche par défaut, avec le corps du modèle', async (t) => {
  const root = depot({ '.github/pull_request_template.md': GABARIT_PR });
  const { appels, p } = githubSimule(
    [
      ['GET', /^\/repos\/o\/r$/, 200, { default_branch: 'main' }],
      ['GET', /^\/repos\/o\/r\/pulls\?state=open&head=o%3Aintention-7-rapport$/, 200, []],
      ['POST', /^\/repos\/o\/r\/pulls$/, 201, { number: 5, html_url: 'https://github.com/o/r/pull/5', base: { ref: 'main' }, head: { sha: 'abc' } }],
    ],
    root,
  );
  const lu = sortie(t);
  assert.equal(await ouvrir({ _: [], resume: resume(root) }, { p, root }), 0);
  const creation = appels.find((a) => a.methode === 'POST');
  assert.deepEqual([creation.corps.head, creation.corps.base, creation.corps.title], ['intention-7-rapport', 'main', 'feat: le rapport par projet']);
  assert.match(creation.corps.body, /^Intention : #7\n\nCloses #7\n/);
  assert.match(lu(), /PR #5 ouverte/);
});

/** Une branche de travail qui commence par la montée de version du kit, sans intention figée. */
function depotMonteeDeVersion(intentionFigee = null) {
  const root = depot();
  git(['switch', '-q', 'main'], root);
  git(['switch', '-q', '-c', 'intention-12-reserver-un-creneau'], root);
  ecrire(root, { 'package.json': '{"devDependencies":{"forge-kit":"0.8.0"}}\n' });
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'chore: passe à forge-kit v0.8.0'], root);
  if (intentionFigee) {
    ecrire(root, { 'openspec/changes/creneau/intention.md': intentionFigee });
    git(['add', '-A'], root);
    git(['commit', '-q', '-m', 'feat: réserver un créneau'], root);
  }
  git(['push', '-q', '-u', 'origin', 'intention-12-reserver-un-creneau'], root);
  return root;
}

const routesPR = (issue) => [
  ['GET', /^\/repos\/o\/r$/, 200, { default_branch: 'main' }],
  ['GET', /^\/repos\/o\/r\/pulls\?state=open/, 200, []],
  ['GET', /^\/repos\/o\/r\/issues\/12$/, ...issue],
  ['POST', /^\/repos\/o\/r\/pulls$/, 201, { number: 6, html_url: 'https://github.com/o/r/pull/6', base: { ref: 'main' }, head: { sha: 'abc' } }],
];

test('le titre de la revue vient de l’issue de l’intention, sans le préfixe du formulaire', () => {
  assert.equal(titreDepuisIntention('Intention : réserver un créneau'), 'Réserver un créneau');
  assert.equal(titreDepuisIntention('intention: Réserver'), 'Réserver');
  assert.equal(titreDepuisIntention('Exporter le rapport'), 'Exporter le rapport');
  assert.equal(titreDepuisIntention('Intention : '), null);
  assert.equal(intentionDeLaBranche('intention-12-reserver-un-creneau'), '12');
  assert.equal(intentionDeLaBranche('intention-12'), '12');
  assert.equal(intentionDeLaBranche('chore/kit-0.8.0'), null);
  assert.equal(intentionDeLaBranche('intention-12b'), null);
});

test('GitHub : ouvrir titre la PR comme l’issue de l’intention, même quand le premier commit monte la version du kit', async (t) => {
  const root = depotMonteeDeVersion();
  const issue = { number: 12, title: 'Intention : réserver un créneau', body: '', labels: [], updated_at: '2026-12-04T10:00:00Z', html_url: 'u', user: { login: 'o' }, author_association: 'OWNER' };
  const { appels, p } = githubSimule(routesPR([200, issue]), root);
  sortie(t);
  assert.equal(await ouvrir({ _: [], resume: resume(root) }, { p, root }), 0);
  const creation = appels.find((a) => a.methode === 'POST');
  assert.equal(creation.corps.title, 'Réserver un créneau');
  // Sans intention figée, le numéro vient du nom de la branche.
  assert.match(creation.corps.body, /^Intention : #12\n\nCloses #12\n/);

  const force = githubSimule(routesPR([200, issue]), root);
  assert.equal(await ouvrir({ _: [], resume: resume(root), titre: 'feat: un titre choisi' }, { p: force.p, root }), 0);
  assert.equal(force.appels.find((a) => a.methode === 'POST').corps.title, 'feat: un titre choisi');
  assert.ok(!force.appels.some((a) => a.chemin.includes('/issues/')), '--titre ne lit pas l’issue');
});

test('GitHub : issue illisible, le titre vient de l’intention figée, puis du premier commit', async (t) => {
  const figee = '---\nintention: https://exemple.org/issues/12\nnumero: 12\ntitre: "Intention : réserver un créneau"\nproprietaire: "@operateur"\ncurseur: jalons\n---\n\n# Réserver\n';
  const lu = sortie(t);
  const root = depotMonteeDeVersion(figee);
  const f = githubSimule(routesPR([404, { message: 'Not Found' }]), root);
  assert.equal(await ouvrir({ _: [], resume: resume(root) }, { p: f.p, root }), 0);
  assert.equal(f.appels.find((a) => a.methode === 'POST').corps.title, 'Réserver un créneau');
  assert.match(lu(), /Titre de l'intention #12 illisible sur la plateforme/);

  const sansFigee = depotMonteeDeVersion();
  const s = githubSimule(routesPR([404, { message: 'Not Found' }]), sansFigee);
  assert.equal(await ouvrir({ _: [], resume: resume(sansFigee) }, { p: s.p, root: sansFigee }), 0);
  assert.equal(s.appels.find((a) => a.methode === 'POST').corps.title, 'chore: passe à forge-kit v0.8.0');
});

test('le diff de la revue part de la branche cible, sans ce qui était déjà sur main', async () => {
  const root = depot();
  const d = await texteDiff({ cible: 'main' }, { root });
  assert.match(d, /openspec\/changes\/rapport\/intention\.md/);
  assert.match(d, /\+export const total = 1;/);
  assert.doesNotMatch(d, /README\.md/);
});

test('le journal d’un job se lit sans couleurs, sans horodatage ni marques de section', () => {
  const trace = 'section_start:1733300000:step_script\r\x1b[0K\x1b[36;1mExecuting "step_script"\x1b[0;m\n\x1b[31mnot ok 1 - total\x1b[0m\nsection_end:1733300001:step_script\r\x1b[0K\n';
  assert.equal(finDuJournal(trace), 'Executing "step_script"\nnot ok 1 - total');
  assert.equal(finDuJournal('2026-12-04T10:00:00.1234567Z ligne 1\n2026-12-04T10:00:01.0000000Z ligne 2\n', 1), 'ligne 2');
  // Le journal horodaté de GitLab : l'horodatage, puis le flux et sa sortie (O ou E), suivis de + pour une suite de ligne.
  const horodate = '2026-12-04T10:00:00.123456Z 00O+section_start:1733300000:step_script\r\x1b[0KExecuting "step_script"\n2026-12-04T10:00:01.000000Z 01O $ npm audit\n2026-12-04T10:00:02.000000Z 01E mise all tools are installed\n';
  assert.equal(finDuJournal(horodate), 'Executing "step_script"\n$ npm audit\nmise all tools are installed');
  assert.equal(finDuJournal('Téléchargement 10 %\rTéléchargement 100 %\n'), 'Téléchargement 100 %');
});

test('les contrôles ne sont terminés que s’il y en a, qu’aucun n’attend et que la CI n’en ajoute plus', () => {
  const c = (etat) => ({ nom: etat, etat });
  assert.equal(bilanControles({ controles: [], enCours: false }).termine, false);
  assert.equal(bilanControles({ controles: [c('succes')], enCours: true }).termine, false);
  assert.equal(bilanControles({ controles: [c('succes'), c('attente')], enCours: false }).termine, false);
  const b = bilanControles({ controles: [c('succes'), c('ignore'), c('echec'), c('annule')], enCours: false });
  assert.equal(b.termine, true);
  assert.deepEqual(b.echecs.map((x) => x.etat), ['echec', 'annule']);
});

// Une attente sans attendre : chaque pause avance l'horloge d'une minute.
function horloge() {
  let t = 0;
  const pauses = [];
  return { pauses, dormir: async (ms) => pauses.push(ms) && (t += 60_000), maintenant: () => t };
}

test('GitLab : controles attend le pipeline de la MR, puis montre la fin du journal du job en échec', async (t) => {
  const { appels, p } = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, { iid: 3, sha: 'abc', target_branch: 'main', web_url: 'u3' }],
    ['GET', /\/pipelines\?sha=abc/, 200, [{ id: 12, source: 'merge_request_event', web_url: 'https://gitlab.exemple/p/12' }, { id: 11, source: 'push' }]],
    ['GET', /\/pipelines\/12\/jobs/, 200, (rang) => [200, [
      { id: 101, name: 'socle:tests', status: rang === 0 ? 'running' : 'failed', web_url: 'https://gitlab.exemple/j/101' },
      { id: 102, name: 'socle:secrets', status: rang === 0 ? 'pending' : 'success', web_url: 'j102' },
      { id: 103, name: 'socle:optionnel', status: 'failed', allow_failure: true, web_url: 'j103' },
    ]]],
    ['GET', /\/jobs\/101\/trace$/, 200, '\x1b[32m$ npm test\x1b[0m\nnot ok 1 - [rapport/total] le total\nERROR: Job failed: exit code 1\n'],
  ]);
  const lu = sortie(t);
  const h = horloge();
  assert.equal(await controles({ _: [], revue: '3' }, { p, ...h }), 1);
  assert.equal(h.pauses.length, 1);
  assert.ok(!appels.some((a) => /pipelines\/11\//.test(a.chemin)), 'le pipeline de branche est écarté');
  assert.ok(!appels.some((a) => /jobs\/103\//.test(a.chemin)), 'un job autorisé à échouer ne compte pas');
  const texte = lu();
  assert.match(texte, /⏳ MR !3 : 1\/3 contrôles terminés/);
  assert.match(texte, /❌ MR !3 : 1 contrôle\(s\) en échec/);
  assert.match(texte, /socle:tests \(échec\) ── https:\/\/gitlab\.exemple\/j\/101/);
  assert.match(texte, /\$ npm test\nnot ok 1 - \[rapport\/total\] le total\nERROR: Job failed: exit code 1/);
});

test('GitLab : controles réussit quand tous les jobs sont verts, malgré une erreur passagère de l’API', async (t) => {
  const { p } = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, (rang) => (rang === 0 ? [403, '<!DOCTYPE html><title>Just a moment...</title>'] : [200, { iid: 3, sha: 'abc' }])],
    ['GET', /\/pipelines\?sha=abc/, 200, [{ id: 12, source: 'merge_request_event', web_url: 'https://gitlab.exemple/p/12' }]],
    ['GET', /\/pipelines\/12\/jobs/, 200, [{ id: 1, name: 'socle:tests', status: 'success' }, { id: 2, name: 'socle:qualite', status: 'skipped' }]],
  ]);
  const lu = sortie(t);
  assert.equal(await controles({ _: [], revue: '3' }, { p, ...horloge() }), 0);
  assert.match(lu(), /⚠️ GitLab GET .*403 page HTML au lieu de JSON : nouvel essai/);
  assert.match(lu(), /✅ MR !3 : les 2 contrôles sont verts \(https:\/\/gitlab\.exemple\/p\/12\)/);
});

test('juste après un push, controles attend que la revue porte la version poussée, sans lire l’ancien pipeline rouge', async (t) => {
  const { p } = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, (rang) => [200, { iid: 3, sha: rang === 0 ? 'ancien' : 'nouveau' }]],
    ['GET', /\/pipelines\?sha=ancien/, 200, [{ id: 11, source: 'merge_request_event' }]],
    ['GET', /\/pipelines\/11\/jobs/, 200, [{ id: 1, name: 'socle:tests', status: 'failed' }]],
    ['GET', /\/pipelines\?sha=nouveau/, 200, [{ id: 12, source: 'merge_request_event' }]],
    ['GET', /\/pipelines\/12\/jobs/, 200, [{ id: 2, name: 'socle:tests', status: 'success' }]],
  ]);
  const lu = sortie(t);
  const h = horloge();
  assert.equal(await controles({ _: [], revue: '3', sha: 'nouveau' }, { p, ...h }), 0);
  assert.equal(h.pauses.length, 1);
  assert.match(lu(), /en attente de la version poussée \(nouveau\)/);
});

test('GitLab : sans pipeline, controles s’arrête au bout de cinq minutes et le dit', async (t) => {
  const { p } = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, { iid: 3, sha: 'abc' }],
    ['GET', /\/pipelines\?sha=abc/, 200, []],
  ]);
  const lu = sortie(t);
  const h = horloge();
  assert.equal(await controles({ _: [], revue: '3' }, { p, ...h }), 1);
  assert.equal(h.pauses.length, 5);
  assert.match(lu(), /aucun contrôle n'a démarré en 5 min/);
});

test('GitHub : controles attend les workflows en cours, puis montre le journal du job en échec', async (t) => {
  const { p } = githubSimule([
    ['GET', /^\/repos\/o\/r\/pulls\/5$/, 200, { number: 5, html_url: 'u5', base: { ref: 'main' }, head: { sha: 'def' } }],
    ['GET', /\/commits\/def\/check-runs/, 200, (rang) => [200, { check_runs: [
      { id: 1, name: 'socle / tests', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
      ...(rang === 0 ? [] : [{ id: 2, name: 'socle / qualite', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/o/r/runs/2', app: { slug: 'github-actions' } }]),
    ] }]],
    // Le job qualite attend tests (needs) : son check run n'existe pas tant que le workflow tourne.
    ['GET', /\/actions\/runs\?head_sha=def/, 200, (rang) => [200, { workflow_runs: [{ status: rang === 0 ? 'in_progress' : 'completed' }] }]],
    ['GET', /\/actions\/jobs\/2\/logs$/, 200, '2026-12-04T10:00:00.0000000Z Couverture du code modifié : 42 %\n2026-12-04T10:00:01.0000000Z ##[error]Process completed with exit code 1.\n'],
  ]);
  const lu = sortie(t);
  const h = horloge();
  assert.equal(await controles({ _: [], revue: '5' }, { p, ...h }), 1);
  assert.equal(h.pauses.length, 1, 'un check run vert ne suffit pas tant que le workflow tourne');
  assert.match(lu(), /socle \/ qualite \(échec\) ── https:\/\/github\.com\/o\/r\/runs\/2\nCouverture du code modifié : 42 %\n##\[error\]Process completed with exit code 1\./);
});

test('GitHub : une PR en conflit n’a pas de CI ; controles le dit au lieu de prendre un contrôle ignoré pour du vert', async (t) => {
  const IGNORE = { check_runs: [{ id: 9, name: 'Relecture externe', status: 'completed', conclusion: 'skipped', app: { slug: 'autre' } }] };
  const lu = sortie(t);
  const conflit = githubSimule([
    ['GET', /^\/repos\/o\/r\/pulls\/5$/, 200, { number: 5, mergeable_state: 'dirty', base: { ref: 'main' }, head: { sha: 'def' } }],
    ['GET', /\/commits\/def\/check-runs/, 200, IGNORE],
    ['GET', /\/actions\/runs\?head_sha=def/, 200, { workflow_runs: [] }],
  ]);
  const h = horloge();
  assert.equal(await controles({ _: [], revue: '5' }, { p: conflit.p, ...h }), 1);
  assert.equal(h.pauses.length, 0, 'inutile d’attendre une CI qui ne partira pas');
  assert.match(lu(), /PR #5 est en conflit avec sa branche cible/);
  assert.match(lu(), /git merge origin\/main/);

  const ignores = githubSimule([
    ['GET', /^\/repos\/o\/r\/pulls\/5$/, 200, { number: 5, mergeable_state: 'clean', base: { ref: 'main' }, head: { sha: 'def' } }],
    ['GET', /\/commits\/def\/check-runs/, 200, IGNORE],
    ['GET', /\/actions\/runs\?head_sha=def/, 200, { workflow_runs: [] }],
  ]);
  assert.equal(await controles({ _: [], revue: '5' }, { p: ignores.p, ...horloge() }), 1);
  assert.match(lu(), /aucun contrôle n'a vraiment tourné \(1 ignoré\(s\)\)/);
});

test('revue-ia publie le retour du relecteur dans un commentaire marqué, sur GitLab comme sur GitHub', async (t) => {
  const dossier = mkdtempSync(join(tmpdir(), 'forge-retour-'));
  writeFileSync(join(dossier, 'retour.md'), '<!-- forge:revue-ia -->\nrien de bloquant\n');
  sortie(t);

  const lab = gitlabSimule([['GET', /\/merge_requests\/3\/notes/, 200, []], ['POST', /\/merge_requests\/3\/notes$/, 201, { id: 1 }]]);
  assert.equal(await revueIa({ _: ['retour.md'], revue: '3' }, { p: lab.p, root: dossier }), 0);
  assert.equal(lab.appels.at(-1).corps.body, '<!-- forge:revue-ia -->\n### Revue IA indicative\n\nrien de bloquant');

  const hub = githubSimule([['GET', /\/issues\/5\/comments/, 200, []], ['POST', /^\/repos\/o\/r\/issues\/5\/comments$/, 201, { id: 1 }]]);
  assert.equal(await revueIa({ _: ['retour.md'], revue: '5' }, { p: hub.p, root: dossier }), 0);
  assert.equal(hub.appels.at(-1).corps.body, '<!-- forge:revue-ia -->\n### Revue IA indicative\n\nrien de bloquant');
});

function config(curseur) {
  const root = mkdtempSync(join(tmpdir(), 'forge-curseur-'));
  writeFileSync(join(root, 'forge.config.json'), JSON.stringify({ curseur }));
  return root;
}

test('fusion-auto refuse en jalons, sans appeler la plateforme : la fusion revient à l’opérateur', async (t) => {
  const { appels, p } = gitlabSimule([]);
  const lu = sortie(t);
  assert.equal(await fusionAuto({ _: [], revue: '3' }, { p, root: config('jalons') }), 1);
  assert.equal(appels.length, 0);
  assert.match(lu(), /la fusion revient à l'opérateur/);
});

test('GitLab : fusion-auto demande la fusion quand le pipeline réussit, pour la version relue', async (t) => {
  const { appels, p } = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, { iid: 3, state: 'opened', sha: 'abc', web_url: 'u3', user: { can_merge: true } }],
    ['PUT', /\/merge_requests\/3\/merge$/, 200, { iid: 3, state: 'opened', merge_when_pipeline_succeeds: true }],
  ]);
  const lu = sortie(t);
  assert.equal(await fusionAuto({ _: [], revue: '3' }, { p, root: config('tout-automatique') }), 0);
  assert.deepEqual(appels.at(-1).corps, { merge_when_pipeline_succeeds: true, auto_merge: true, sha: 'abc' });
  assert.match(lu(), /Fusion automatique activée : MR !3 fusionnera seule/);
});

test('GitLab : sans le droit de fusionner, fusion-auto le dit clairement au lieu d’échouer en silence', async (t) => {
  const root = config('tout-automatique');
  const avant = gitlabSimule([['GET', /\/merge_requests\/3$/, 200, { iid: 3, state: 'opened', sha: 'abc', user: { can_merge: false } }]]);
  const lu = sortie(t);
  assert.equal(await fusionAuto({ _: [], revue: '3' }, { p: avant.p, root }), 1);
  assert.ok(!avant.appels.some((a) => a.methode === 'PUT'), 'GitLab le dit avant toute tentative');
  assert.match(lu(), /le jeton n'a pas le droit de fusionner MR !3/);
  assert.match(lu(), /Fusionnez-la vous-même/);

  const refus = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, { iid: 3, state: 'opened', sha: 'abc' }],
    ['PUT', /\/merge_requests\/3\/merge$/, 401, { message: '401 Unauthorized' }],
  ]);
  assert.equal(await fusionAuto({ _: [], revue: '3' }, { p: refus.p, root }), 1);
  assert.match(lu(), /GitLab PUT .*401 "401 Unauthorized"/);

  // Un jeton à droits fins : l'utilisateur peut fusionner, mais pas le jeton.
  const fin = gitlabSimule([
    ['GET', /\/merge_requests\/3$/, 200, { iid: 3, state: 'opened', sha: 'abc', user: { can_merge: true } }],
    ['PUT', /\/merge_requests\/3\/merge$/, 403, { error: 'insufficient_granular_scope', error_description: 'Access denied: [Merge Request: Merge].' }],
  ]);
  assert.equal(await fusionAuto({ _: [], revue: '3' }, { p: fin.p, root }), 1);
  assert.match(lu(), /403 Access denied: \[Merge Request: Merge\]\./);
});

test('GitHub : fusion-auto active la fusion automatique par squash, ou fusionne si tout est déjà vert', async (t) => {
  const root = config('tout-automatique');
  const PR = ['GET', /^\/repos\/o\/r\/pulls\/5$/, 200, { number: 5, state: 'open', merged: false, node_id: 'PR_5', html_url: 'u5', base: { ref: 'main' }, head: { sha: 'def' } }];
  const lu = sortie(t);

  const auto = githubSimule([PR, ['POST', /^\/graphql$/, 200, { data: { enablePullRequestAutoMerge: { clientMutationId: null } } }]]);
  assert.equal(await fusionAuto({ _: [], revue: '5' }, { p: auto.p, root }), 0);
  assert.deepEqual(auto.appels.at(-1).corps.variables, { id: 'PR_5', sha: 'def' });
  assert.match(auto.appels.at(-1).corps.query, /mergeMethod: SQUASH/);
  assert.match(lu(), /Fusion automatique activée : PR #5/);

  const vert = githubSimule([
    PR,
    ['POST', /^\/graphql$/, 200, { errors: [{ type: 'UNPROCESSABLE', message: 'Pull request Pull request is in clean status' }] }],
    ['PUT', /^\/repos\/o\/r\/pulls\/5\/merge$/, 200, { merged: true }],
  ]);
  assert.equal(await fusionAuto({ _: [], revue: '5' }, { p: vert.p, root }), 0);
  assert.deepEqual(vert.appels.at(-1).corps, { merge_method: 'squash', sha: 'def' });
  assert.match(lu(), /PR #5 fusionnée : ses contrôles étaient déjà verts/);

  const interdit = githubSimule([PR, ['POST', /^\/graphql$/, 200, { errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] }]]);
  assert.equal(await fusionAuto({ _: [], revue: '5' }, { p: interdit.p, root }), 1);
  assert.match(lu(), /le jeton n'a pas le droit de fusionner PR #5/);
});

test('la skill livrer et le relecteur passent par les commandes forge, toutes connues de la CLI', () => {
  const aide = execFileSync(process.execPath, [join(KIT, 'bin/forge.mjs'), 'aide'], { encoding: 'utf8' });
  const connues = new Set([...aide.matchAll(/^ {2}forge ([a-z-]+)/gm)].map((m) => m[1]));
  for (const rel of ['template/geres/.rulesync/skills/livrer/SKILL.md', 'template/geres/.rulesync/subagents/relecteur.md']) {
    const texte = readFileSync(join(KIT, rel), 'utf8');
    assert.doesNotMatch(texte, /gh (pr|run) /, `${rel} n'appelle plus gh pour la revue`);
    for (const [, commande] of texte.matchAll(/npx forge ([a-z-]+)/g)) assert.ok(connues.has(commande), `${rel} : forge ${commande} est inconnue`);
  }
});
