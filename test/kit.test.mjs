import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ligneWindows, slug } from '../lib/util.mjs';
import { parseDelta, readChange, scenarioIds, changesTouched } from '../lib/openspec.mjs';
import { definitionOfReady, issueForm, parseDuree, parseCout } from '../lib/intention.mjs';
import { conflicts } from '../lib/commands/changements.mjs';
import { checkMessage } from '../lib/commands/trailers.mjs';
import { check as checkOwner } from '../lib/commands/proprietaire.mjs';
import { citations } from '../lib/commands/scenarios.mjs';
import { collectPreuves, collectVideos } from '../lib/commands/videos.mjs';
import { preuvesParScenario } from '../lib/commands/dossier.mjs';
import { renderDemo, renderDossier } from '../lib/dossier.mjs';
import { VIDEO, carton, encadre, scenariosDeLaSpec, verdict } from '../lib/narration.mjs';
import { loadConfig, portes } from '../lib/config.mjs';
import { ruleset, CONTROLES_REQUIS } from '../lib/commands/plateforme.mjs';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');

const DELTA = `## Purpose
Réserver des ressources.

## ADDED Requirements

### Requirement: Réserver un créneau
Le système SHALL permettre de réserver une ressource libre.

#### Scenario: Réserver une salle libre
- **WHEN** je réserve la salle Atlas mardi de 10 h à 11 h
- **THEN** ma réservation apparaît

#### Scenario: Créneau invalide
- **WHEN** la fin précède le début
- **THEN** la réservation est refusée

## REMOVED Requirements

### Requirement: Ancienne règle
**Reason**: obsolète
**Migration**: aucune
`;

function projet(files) {
  const root = mkdtempSync(join(tmpdir(), 'forge-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const INTENTION = `---
intention: https://github.com/o/r/issues/1
numero: 1
proprietaire: "@etienne"
curseur: jalons
---

### Appétit : coût IA

10 $
`;

test('Windows : la ligne de commande de npx garde chaque argument entier', () => {
  assert.equal(ligneWindows('npx', ['--no-install', 'openspec', 'init', '--tools', 'claude']), 'npx --no-install openspec init --tools claude');
  assert.equal(ligneWindows('npx', ['openspec', 'new', 'change', 'un nom']), 'npx openspec new change "un nom"');
  assert.equal(ligneWindows('npm', ['run', 'a&b']), 'npm run "a&b"');
});

test('slug : minuscules, sans accents, tirets', () => {
  assert.equal(slug('Réserver une salle libre !'), 'reserver-une-salle-libre');
  assert.equal(slug('  Créneau déjà pris  '), 'creneau-deja-pris');
});

test('parseDelta lit opérations, exigences et scénarios', () => {
  const d = parseDelta(DELTA);
  assert.equal(d.length, 2);
  assert.equal(d[0].op, 'ADDED');
  assert.equal(d[0].requirement, 'Réserver un créneau');
  assert.deepEqual(d[0].scenarios.map((s) => s.name), ['Réserver une salle libre', 'Créneau invalide']);
  assert.match(d[0].scenarios[0].text, /WHEN/);
  assert.equal(d[1].op, 'REMOVED');
});

test('scenarioIds : seulement les exigences ajoutées ou modifiées', () => {
  const root = projet({ 'openspec/changes/reserver/specs/reservation/spec.md': DELTA });
  const ids = scenarioIds(readChange(root, 'openspec/changes/reserver')).map((s) => s.id);
  assert.deepEqual(ids, ['reservation/reserver-une-salle-libre', 'reservation/creneau-invalide']);
});

test('changesTouched reconnaît changements actifs et archivés', () => {
  const files = ['src/a.ts', 'openspec/changes/x/proposal.md', 'openspec/changes/archive/2026-11-30-y/specs/a/spec.md', 'openspec/specs/a/spec.md'];
  assert.deepEqual(changesTouched(files), ['openspec/changes/archive/2026-11-30-y', 'openspec/changes/x']);
});

test('citations trouve les identifiants entre crochets dans les tests', () => {
  const root = projet({
    'src/a.test.ts': "it('[reservation/reserver-une-salle-libre] réserve', () => {})",
    'e2e/b.spec.ts': "test('[reservation/creneau-invalide] refuse', () => {})",
    'src/c.ts': '[reservation/autre] ne compte pas',
  });
  const c = citations(root, ['src/**/*.test.ts', 'e2e/**/*.spec.ts']);
  assert.ok(c.has('reservation/reserver-une-salle-libre'));
  assert.ok(c.has('reservation/creneau-invalide'));
  assert.ok(!c.has('reservation/autre'));
});

test('un seul changement actif par exigence', () => {
  const root = projet({
    'openspec/changes/a/specs/reservation/spec.md': DELTA,
    'openspec/changes/b/specs/reservation/spec.md': DELTA.replace('Ancienne règle', 'Autre règle'),
    'openspec/changes/archive/2026-01-01-c/specs/reservation/spec.md': DELTA,
  });
  const c = conflicts(root);
  assert.equal(c.length, 1);
  assert.match(c[0], /Réserver un créneau/);
});

test('trailers : les quatre sont exigés, Forge-Human est un identifiant GitHub ou GitLab', () => {
  const ok = 'feat: x\n\nForge-CLI: claude-code\nForge-Model: m\nForge-Human: @etienne\nForge-Session: abc';
  assert.deepEqual(checkMessage(ok), []);
  assert.match(checkMessage('feat: x')[0], /Forge-CLI, Forge-Model, Forge-Human, Forge-Session/);
  assert.match(checkMessage(ok.replace('@etienne', 'Etienne'))[0], /identifiant GitHub ou GitLab/);
  assert.deepEqual(checkMessage(ok.replace('@etienne', '@etienne.lescot_ext')), []);
});

test("propriétaire : le code ne change pas sans changement, le changement déclare son propriétaire", () => {
  const cfg = loadConfig(projet({}));
  const sans = checkOwner(projet({}), ['src/app/page.tsx'], cfg);
  assert.match(sans[0], /sans changement OpenSpec/);
  const root = projet({ 'openspec/changes/x/intention.md': INTENTION, 'openspec/changes/x/specs/r/spec.md': DELTA });
  assert.deepEqual(checkOwner(root, ['src/app/page.tsx', 'openspec/changes/x/proposal.md'], cfg), []);
  const root2 = projet({ 'openspec/changes/x/intention.md': INTENTION.replace('proprietaire: "@etienne"\n', '') });
  assert.match(checkOwner(root2, ['openspec/changes/x/proposal.md'], cfg)[0], /propriétaire/);
});

const ISSUE_COMPLETE = `### Le problème et la valeur attendue

Réserver une salle sans passer par l'accueil.

### Dans le périmètre

- voir les salles

### Hors périmètre

- le paiement

### Scénarios métier

Réserver une salle libre
Étant donné que la salle Atlas est libre
Quand je la réserve
Alors elle apparaît dans mes réservations

### Critères de recette

- la réservation est visible

### Contraintes

aucune

### Profil client

Standard

### Appétit : durée

2 h

### Appétit : coût IA

15 $

### Story map et maquettes

_No response_`;

test('Definition of Ready : une intention complète passe', () => {
  const r = definitionOfReady(ISSUE_COMPLETE);
  assert.deepEqual(r.manques, []);
  assert.equal(r.ok, true);
});

test('Definition of Ready : une intention incomplète liste ce qui manque', () => {
  const body = ISSUE_COMPLETE.replace('Quand je la réserve\n', '').replace('2 h', 'bientôt').replace('- le paiement', '_No response_');
  const r = definitionOfReady(body);
  assert.equal(r.ok, false);
  assert.equal(r.manques.length, 3);
  assert.ok(r.manques.some((m) => /Hors périmètre/.test(m)));
  assert.ok(r.manques.some((m) => /Quand/.test(m)));
  assert.ok(r.manques.some((m) => /durée/.test(m)));
});

test('durée et coût de l’appétit', () => {
  assert.equal(parseDuree('2 h'), 120);
  assert.equal(parseDuree('45 min'), 45);
  assert.equal(parseDuree('1,5h'), 90);
  assert.equal(parseDuree('demain'), null);
  assert.equal(parseCout('15 $'), 15);
  assert.equal(parseCout('7,5 USD'), 7.5);
  assert.equal(parseCout('15 €'), null);
});

test('le formulaire porte tous les champs du contrat', () => {
  const form = issueForm();
  for (const id of ['probleme', 'dedans', 'dehors', 'scenarios', 'criteres', 'contraintes', 'profil', 'appetit_duree', 'appetit_cout', 'liens']) {
    assert.match(form, new RegExp(`id: ${id}\\n`));
  }
});

test('collectVideos rattache chaque vidéo à son scénario', () => {
  const results = {
    suites: [
      {
        suites: [
          {
            specs: [
              { title: '[reservation/reserver-une-salle-libre] réserve', tests: [{ status: 'expected', results: [{ status: 'passed', attachments: [{ name: 'video', path: '/tmp/v1.webm' }] }] }] },
              { title: 'sans identifiant', tests: [{ results: [{ status: 'passed', attachments: [{ name: 'video', path: '/tmp/v2.webm' }] }] }] },
            ],
          },
        ],
      },
    ],
  };
  const v = collectVideos(results);
  assert.equal(v.length, 1);
  assert.equal(v[0].file, 'ok__reservation__reserver-une-salle-libre.webm');
});

test('collectPreuves range aussi la capture de fin de chaque scénario', () => {
  const pieces = [
    { name: 'video', path: '/tmp/v.webm' },
    { name: 'screenshot', path: '/tmp/s.png' },
    { name: 'trace', path: '/tmp/t.zip' },
  ];
  const results = { suites: [{ specs: [{ title: '[rapport/afficher-le-total] affiche', tests: [{ status: 'unexpected', results: [{ status: 'failed', attachments: pieces }] }] }] }] };
  assert.deepEqual(collectPreuves(results).map((p) => p.file), ['ko__rapport__afficher-le-total.webm', 'ko__rapport__afficher-le-total.png']);
});

test('la vidéo de démo s’ouvre sur le scénario tel que la spec l’écrit, le changement en cours primant', () => {
  const PRINCIPALE = `## Purpose\nRéserver.\n\n## Requirements\n\n### Requirement: Réserver\nTexte.\n\n#### Scenario: Réserver une salle libre\n- **GIVEN** une ancienne version\n- **WHEN** je réserve\n\n#### Scenario: Annuler une réservation\n- **GIVEN** une réservation\n- **WHEN** je l'annule\n- **THEN** la salle redevient libre\n`;
  const root = projet({ 'openspec/specs/reservation/spec.md': PRINCIPALE, 'openspec/changes/x/specs/reservation/spec.md': DELTA });
  const sc = scenariosDeLaSpec(root);
  assert.deepEqual(sc.get('reservation/annuler-une-reservation').etapes, ['Étant donné une réservation', "Quand je l'annule", 'Alors la salle redevient libre']);
  assert.deepEqual(sc.get('reservation/reserver-une-salle-libre').etapes, ['Quand je réserve la salle Atlas mardi de 10 h à 11 h', 'Alors ma réservation apparaît']);
  assert.equal(sc.get('reservation/creneau-invalide').titre, 'Créneau invalide');
  const c = carton({ id: 'a/b', titre: 'Titre <b>', etapes: ['Quand <x>'] });
  assert.match(c, /Titre &lt;b&gt;/);
  assert.match(c, /<li>Quand &lt;x&gt;<\/li>/);
  assert.match(verdict(true), /Scénario vérifié/);
  assert.match(verdict(false), /Scénario en échec/);
  assert.match(encadre({ x: 10, y: 20, width: 100, height: 30 }), /left:4px;top:16px;width:112px;height:38px/);
  assert.equal(VIDEO.mode, 'on');
  assert.equal(VIDEO.show.test.level, 'step');
});

test('le dossier regroupe vidéo et capture par scénario, et les intègre quand la plateforme le permet', () => {
  const ids = new Map([['rapport/afficher-le-total', 'Afficher le total']]);
  const artefacts = [
    { nom: 'ok__rapport__afficher-le-total.png', url: '/uploads/a/c.png', integre: true },
    { nom: 'ok__rapport__afficher-le-total.webm', url: '/uploads/b/v.webm', integre: true },
    { nom: 'ko__autre__scenario.webm', url: '/uploads/c/v.webm', integre: true },
    { nom: 'preuves-e2e', url: 'ignoré' },
  ];
  const videos = preuvesParScenario(artefacts, ids);
  assert.deepEqual(videos.map((v) => v.id), ['rapport/afficher-le-total', 'autre/scenario']);
  assert.deepEqual(videos[0], { id: 'rapport/afficher-le-total', ok: true, title: 'Afficher le total', inChange: true, integre: true, capture: '/uploads/a/c.png', url: '/uploads/b/v.webm' });
  const integre = renderDemo({ previewUrl: null, videos, essayer: null });
  assert.match(integre, /Preview éphémère/);
  assert.match(integre, /#### ✅ `\[rapport\/afficher-le-total\]` Afficher le total\n\n!\[Capture du scénario rapport\/afficher-le-total\]\(\/uploads\/a\/c\.png\)\n\n!\[Vidéo du scénario rapport\/afficher-le-total\]\(\/uploads\/b\/v\.webm\)/);
  assert.match(integre, /#### ❌ `\[autre\/scenario\]`/);
  const liens = renderDemo({ previewUrl: null, videos: [{ id: 'a/b', ok: true, title: 'T', url: 'https://v', capture: 'https://c' }], essayer: 'npx forge essayer 3' });
  assert.match(liens, /- ✅ `\[a\/b\]` T — \[vidéo\]\(https:\/\/v\) · \[capture\]\(https:\/\/c\)/);
});

test('le dossier montre les exceptions seulement si la liste n’est pas vide', () => {
  const root = projet({ 'openspec/changes/x/specs/reservation/spec.md': DELTA, 'openspec/changes/x/intention.md': INTENTION });
  const changes = [readChange(root, 'openspec/changes/x')];
  const vide = { rouges: [], sensibles: [], dependances: [], migrations: [], budget: [] };
  const sans = renderDossier({ changes, demo: { previewUrl: 'https://p', videos: [] }, exceptions: vide, curseur: 'jalons' });
  assert.match(sans, /### 1\. Le changement/);
  assert.match(sans, /\[reservation\/reserver-une-salle-libre\]/);
  assert.doesNotMatch(sans, /Les exceptions/);
  assert.match(sans, /à l'opérateur de décider/);
  const avec = renderDossier({ changes, demo: { previewUrl: null, videos: [] }, exceptions: { ...vide, sensibles: [{ raison: 'Authentification', files: ['a'] }] }, curseur: 'tout-automatique' });
  assert.match(avec, /### 3\. Les exceptions \(1\)/);
  assert.match(avec, /questions-réponses avec un expert/);
});

test('curseur : deux niveaux, des portes différentes', () => {
  assert.deepEqual(portes('tout-automatique'), { validationIntention: false, decisionFusion: false, approbationProduction: false });
  assert.equal(portes('jalons').approbationProduction, true);
  assert.throws(() => loadConfig('.', '{"curseur":"exceptions"}'), /inconnu/);
});

test('ruleset : contrôles requis, CodeQL, squash seulement', () => {
  const r = ruleset(CONTROLES_REQUIS);
  const types = r.rules.map((x) => x.type);
  assert.deepEqual(types, ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks', 'code_scanning']);
  assert.equal(r.rules[3].parameters.required_status_checks.length, CONTROLES_REQUIS.length);
});

test('les jobs du socle correspondent aux contrôles requis', () => {
  const socle = readFileSync(join(KIT, '.github/workflows/socle.yml'), 'utf8');
  const jobs = [...socle.matchAll(/^  ([a-z-]+):\n    (?:if|needs|runs-on)/gm)].map((m) => `socle / ${m[1]}`);
  for (const c of CONTROLES_REQUIS.filter((c) => c.startsWith('socle /'))) assert.ok(jobs.includes(c), `job manquant : ${c}`);
});

test('le compte des exceptions regroupe dépendances et migrations', async () => {
  const { countExceptions, renderExceptions } = await import('../lib/dossier.mjs');
  const ex = { rouges: [{ name: 'socle / lint', conclusion: 'failure' }], sensibles: [], dependances: ['a', 'b', 'c'], migrations: ['drizzle/0001.sql'], budget: [] };
  assert.equal(countExceptions(ex), 3);
  assert.match(renderExceptions(ex), /\n\n\*\*Nouvelles dépendances \(3\)\*\*/);
});

test('le modèle se lit dans la trace de la session', async () => {
  const { modeleDepuisTrace } = await import('../lib/commands/session.mjs');
  const root = projet({ 't.jsonl': '{"message":{"model":"claude-sonnet-5-5"}}\n{"message":{"model":"claude-opus-5-5"}}\n' });
  assert.equal(modeleDepuisTrace(join(root, 't.jsonl')), 'claude-opus-5-5');
  assert.equal(modeleDepuisTrace(null), null);
});

test('une option vide reste une chaîne vide', async () => {
  const { parseArgs } = await import('../lib/util.mjs');
  assert.deepEqual(parseArgs(['--version', '']), { _: [], version: '' });
  assert.deepEqual(parseArgs(['--une']), { _: [], une: true });
});

test('en tout automatique, le dossier ne demande pas de traiter les exceptions avant la fusion', async () => {
  const { renderDossier } = await import('../lib/dossier.mjs');
  const ex = { rouges: [], sensibles: [], dependances: [], migrations: ['drizzle/0000.sql'], budget: [] };
  const d = renderDossier({ changes: [], demo: { videos: [] }, exceptions: ex, curseur: 'tout-automatique' });
  assert.match(d, /la fusion n'attend pas/);
  assert.doesNotMatch(d, /avant toute fusion/);
});

test('un commit lancé depuis Claude Code porte la session en cours, pas une note périmée', async () => {
  const { sessionDuCommit, traceDeSession } = await import('../lib/commands/session.mjs');
  const root = projet({ '.forge/session.json': JSON.stringify({ cli: 'claude-code', model: 'claude-opus-5-5', human: '@etienne', session: 'ancienne' }) });
  const projets = projet({ 'un-projet/nouvelle.jsonl': '{"message":{"model":"claude-sonnet-5-5"}}\n' });
  assert.equal(traceDeSession('nouvelle', projets), join(projets, 'un-projet', 'nouvelle.jsonl'));
  assert.equal(traceDeSession('absente', projets), null);
  // Hors de Claude Code, la note du démarrage fait foi.
  assert.equal(sessionDuCommit({}, root).session, 'ancienne');
  // Même session : la note est reprise telle quelle, avec son modèle.
  assert.equal(sessionDuCommit({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'ancienne' }, root).model, 'claude-opus-5-5');
  // Autre session : son identifiant, l'humain de la note, et le modèle à relire dans sa trace.
  const s = sessionDuCommit({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'nouvelle' }, root);
  assert.equal(s.session, 'nouvelle');
  assert.equal(s.human, '@etienne');
  assert.equal(s.model, null);
});

test('les règles OpenSpec du gabarit sont entre guillemets, sans quoi YAML lit « : » comme une clé', () => {
  const texte = readFileSync(join(KIT, 'template/projet/openspec/config.yaml'), 'utf8');
  const regles = texte.slice(texte.indexOf('\nrules:')).split('\n').filter((l) => /^\s+- /.test(l));
  assert.ok(regles.length >= 6);
  for (const l of regles) assert.match(l, /^\s+- ".*"$/, l);
});

test('essayer crée son dossier avant d’y écrire et reste au premier plan', () => {
  const source = readFileSync(join(KIT, 'lib/commands/essayer.mjs'), 'utf8');
  assert.ok(source.indexOf('mkdirSync(etat') < source.indexOf('preparerVersion('));
  assert.match(source, /setInterval/);
});

test('sur GitLab, le dossier parle de MR et ne propose pas forge essayer, réservé à GitHub', () => {
  const vide = { rouges: [], sensibles: [], dependances: [], migrations: [], budget: [] };
  const github = renderDossier({ changes: [], demo: { videos: [], numero: 7 }, exceptions: vide, curseur: 'jalons' });
  assert.match(github, /Essayer la PR sur votre poste : `npx forge essayer 7`/);
  assert.match(github, /en fusionnant la PR/);
  const gitlab = renderDossier({ changes: [], demo: { videos: [], numero: 7 }, exceptions: vide, curseur: 'jalons', plateforme: 'gitlab' });
  assert.doesNotMatch(gitlab, /essayer/i);
  assert.doesNotMatch(gitlab, /\bPR\b/);
  assert.match(gitlab, /cette MR ne modifie pas/);
  assert.match(gitlab, /Pas de preview pour cette MR/);
  assert.match(gitlab, /en fusionnant la MR/);
});

test('propriétaire : un identifiant GitLab avec point ou tiret bas est admis, le message ne cite pas que GitHub', () => {
  const cfg = loadConfig(projet({}));
  const avec = (owner) => projet({ 'openspec/changes/x/intention.md': INTENTION.replace('"@etienne"', `"${owner}"`) });
  assert.deepEqual(checkOwner(avec('@jean.dupont_ext'), ['openspec/changes/x/proposal.md'], cfg), []);
  const [probleme] = checkOwner(avec('Etienne'), ['openspec/changes/x/proposal.md'], cfg);
  assert.match(probleme, /identifiant GitHub ou GitLab comme @nom \(lu : Etienne\)/);
});

test('session : sans forge.human, l’identifiant vient de l’adaptateur de la plateforme, sans glab', async () => {
  const { human } = await import('../lib/commands/session.mjs');
  const depot = projet({});
  execFileSync('git', ['init', '-q'], { cwd: depot });
  const adaptateur = async () => ({ utilisateur: async () => '@jean.dupont' });
  assert.equal(await human({ cwd: depot, adaptateur }), '@jean.dupont');
  // Sans jeton, l'adaptateur échoue : pas d'identifiant, le trailer le signalera.
  assert.equal(await human({ cwd: depot, adaptateur: async () => ({ utilisateur: async () => { throw new Error('GitLab : définissez GITLAB_TOKEN'); } }) }), null);
  execFileSync('git', ['config', 'forge.human', '@reglage'], { cwd: depot });
  assert.equal(await human({ cwd: depot, adaptateur }), '@reglage');
  assert.doesNotMatch(readFileSync(join(KIT, 'lib/commands/session.mjs'), 'utf8'), /glab/);
});

test('les prérequis disent comment donner le jeton GitLab à Git et à forge', () => {
  const doc = readFileSync(join(KIT, 'docs/prerequis.md'), 'utf8');
  assert.match(doc, /GITLAB_TOKEN/);
  assert.match(doc, /git config --global credential\.https:\/\/gitlab\.com\.helper ""/);
  assert.match(doc, /password=\$GITLAB_TOKEN/);
  assert.match(doc, /git config forge\.human @nom/);
});

test('la démo filmée a ses déclarations TypeScript, déclarées dans exports, et chaque export y est typé', async () => {
  const { createRequire } = await import('node:module');
  const { symlinkSync } = await import('node:fs');
  const manifeste = JSON.parse(readFileSync(join(KIT, 'package.json'), 'utf8'));
  assert.deepEqual(manifeste.exports['./lib/demo.mjs'], { types: './lib/demo.d.mts', default: './lib/demo.mjs' });
  assert.equal(Object.keys(manifeste.exports['./lib/demo.mjs'])[0], 'types', 'la condition types passe en premier');

  // Les exports de lib/demo.mjs, lus dans sa source (Playwright n'est pas une dépendance du kit).
  const source = readFileSync(join(KIT, 'lib/demo.mjs'), 'utf8');
  const exportes = new Set([
    ...[...source.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map((m) => m[1]),
    ...[...source.matchAll(/^export \{([^}]+)\}/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim())),
  ]);
  const types = readFileSync(join(KIT, 'lib/demo.d.mts'), 'utf8');
  const declares = new Set([
    ...[...types.matchAll(/^export declare (?:const|function) (\w+)/gm)].map((m) => m[1]),
    ...[...types.matchAll(/^export \{([^}]+)\} from/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim())),
  ]);
  assert.deepEqual([...declares].sort(), [...exportes].sort());

  // Les chemins profonds restent importables par Node : exports n'en ferme aucun.
  const projetNode = projet({ 'package.json': '{"type":"module"}' });
  mkdirSync(join(projetNode, 'node_modules'));
  symlinkSync(KIT, join(projetNode, 'node_modules/forge-kit'), 'dir');
  const require = createRequire(join(projetNode, 'package.json'));
  for (const chemin of ['lib/demo.mjs', 'lib/narration.mjs', 'bin/forge.mjs', 'package.json']) {
    assert.equal(require.resolve(`forge-kit/${chemin}`), join(KIT, chemin));
  }
});
