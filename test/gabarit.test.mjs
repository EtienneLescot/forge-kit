// Les couches : extends dans la configuration, fichiers gérés regénérés, fichiers du projet copiés une fois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { ecarts, fichiersGeres, installerProjet, KIT, MANIFESTE, synchroniser } from '../lib/gabarit.mjs';
import { definitionOfReady, issueMarkdown } from '../lib/intention.mjs';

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

test('GitLab : le socle en GitLab CI, le modèle d’intention en Markdown, et rien de GitHub', () => {
  const root = projet({});
  const geres = fichiersGeres(root, { ref: 'v9.9.9', plateforme: 'gitlab' });
  assert.ok(geres.has('.gitlab/forge/socle.yml'));
  assert.ok(geres.has('.gitlab/issue_templates/Intention.md'));
  assert.ok(geres.has('.gitlab/merge_request_templates/Default.md'));
  assert.ok(geres.has('.rulesync/skills/demarrer/SKILL.md'), 'les fichiers communs restent');
  assert.equal([...geres.keys()].filter((rel) => rel.startsWith('.github/')).length, 0);
  assert.match(geres.get('.gitlab/forge/socle.yml').contenu.toString(), /forge-kit \(v9\.9\.9\)/);
  const { copies } = installerProjet(root, { plateforme: 'gitlab' });
  assert.ok(copies.includes('.gitlab-ci.yml'));
  assert.match(readFileSync(join(root, '.gitlab-ci.yml'), 'utf8'), /local: \.gitlab\/forge\/socle\.yml/);
});

test('GitHub : les workflows et le formulaire d’intention, et rien de GitLab', () => {
  const geres = fichiersGeres(projet({}), { ref: 'v9.9.9', plateforme: 'github' });
  assert.ok(geres.has('.github/workflows/forge.yml'));
  assert.ok(geres.has('.github/ISSUE_TEMPLATE/intention.yml'));
  assert.equal([...geres.keys()].filter((rel) => rel.startsWith('.gitlab')).length, 0);
});

test('le socle GitLab a un job par contrôle du socle GitHub, sauf CodeQL, et le dossier en fin de pipeline', () => {
  const texte = readFileSync(join(KIT, 'template/geres-gitlab/.gitlab/forge/socle.yml'), 'utf8');
  const jobs = [...texte.matchAll(/^([a-z:-]+):$/gm)].map((m) => m[1]);
  for (const c of ['typage', 'lint', 'format', 'tests', 'qualite', 'secrets', 'dependances', 'specs', 'scenarios', 'tracabilite', 'proprietaire', 'gabarit']) {
    assert.ok(jobs.includes(`socle:${c}`), `job manquant : socle:${c}`);
  }
  assert.match(texte, /^dossier:\n(?:.*\n)*?  stage: \.post$/m);
  // La démo : seulement pour un projet qui a des E2E, et ses preuves passent au dossier par les artefacts.
  assert.match(texte, /^preview:e2e:\n(?:.*\n)*?      exists: \[playwright\.config\.\*\]$/m);
  assert.match(texte, /^preview:e2e:\n(?:.*\n)*?    paths: \[preuves\/, playwright-report\/, preview\.log\]$/m);
  assert.doesNotMatch(texte, /include:|remote:/, 'aucun include distant');
  assert.match(texte, /FORGE_MISE_VERSION: v\d{4}\.\d+\.\d+/, 'mise épinglé');
  assert.match(texte, /FORGE_MISE_SHA256: [0-9a-f]{64}\n/, 'mise vérifié par sa somme de contrôle');
  assert.match(texte, /sha256sum -c -\n\s+- tar -xzf \/tmp\/mise\.tgz/, 'la vérification précède l’extraction');
});

test('mise : les outils du socle dans un fichier géré, ceux du projet dans son mise.toml', () => {
  const root = projet({});
  const geres = fichiersGeres(root, { ref: 'v9.9.9', plateforme: 'gitlab' });
  assert.match(geres.get('.config/mise/conf.d/forge.toml').contenu.toString(), /"aqua:gitleaks\/gitleaks" = "8\.30\.1"/);
  const { copies } = installerProjet(root, { plateforme: 'gitlab' });
  assert.ok(copies.includes('mise.toml'));
  assert.match(readFileSync(join(root, 'mise.toml'), 'utf8'), /^node = "\d+"$/m);
});

test('GitLab : le modèle d’intention vide ne passe pas la Definition of Ready, rempli il passe', () => {
  const modele = issueMarkdown();
  assert.equal(definitionOfReady(modele).ok, false, 'les consignes en commentaires ne comptent pas comme des réponses');
  const reponses = {
    'Le problème et la valeur attendue': 'La finance impute la consommation par projet.',
    'Dans le périmètre': '- le coût par projet',
    'Hors périmètre': '- la facturation',
    'Scénarios métier': 'Coût d’un projet\nÉtant donné deux dépenses taguées « avenir »\nQuand je produis le rapport de janvier\nAlors le projet Avenir coûte la somme des deux',
    'Critères de recette': '- le total par projet est juste',
    'Contraintes': 'aucune',
    'Profil client': 'Standard',
    'Appétit : durée': '2 h',
    'Appétit : coût IA': '15 $',
  };
  let rempli = modele;
  for (const [label, valeur] of Object.entries(reponses)) rempli = rempli.replace(`### ${label}\n`, `### ${label}\n${valeur}\n`);
  const dor = definitionOfReady(rempli);
  assert.deepEqual(dor.manques, []);
  assert.match(modele, /^\/label ~intention$/m);
});

test('les fichiers du projet sont copiés une seule fois, et la distribution passe devant le kit', () => {
  const root = projet({ ...DISTRIBUTION, 'openspec/config.yaml': 'schema: perso\n' });
  const { copies, gardes } = installerProjet(root, { raw: { extends: ['dist-exemple'] } });
  assert.ok(gardes.includes('openspec/config.yaml'));
  assert.equal(readFileSync(join(root, 'openspec/config.yaml'), 'utf8'), 'schema: perso\n');
  assert.ok(copies.includes('forge.config.json'));
  assert.equal(JSON.parse(readFileSync(join(root, 'forge.config.json'), 'utf8')).proprietaire, '@equipe');
});

test('.prettierignore appartient au projet : forge init l’amorce, forge sync n’y touche jamais', () => {
  const root = projet({});
  const { copies } = installerProjet(root, { plateforme: 'github' });
  assert.ok(copies.includes('.prettierignore'));
  assert.match(readFileSync(join(root, '.prettierignore'), 'utf8'), /^drizzle\/meta$/m);
  // Le projet y ajoute ses chemins ; la synchronisation et une nouvelle installation les gardent.
  writeFileSync(join(root, '.prettierignore'), 'drizzle/meta\ngenere/\n');
  const geres = fichiersGeres(root, { ref: 'v9.9.9', plateforme: 'github' });
  assert.equal(geres.has('.prettierignore'), false, 'ce n’est pas un fichier géré');
  synchroniser(root, geres);
  assert.deepEqual(ecarts(root, geres), []);
  assert.ok(installerProjet(root, { plateforme: 'github' }).gardes.includes('.prettierignore'));
  assert.equal(readFileSync(join(root, '.prettierignore'), 'utf8'), 'drizzle/meta\ngenere/\n');
});
