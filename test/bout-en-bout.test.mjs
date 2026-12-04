// L'amont (maquette exigée), le design system (tokens) et la mise en ligne d'un site statique (Pages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commandesPreview, loadConfig } from '../lib/config.mjs';
import { execFileSync } from 'node:child_process';
import { exports, sorties } from '../lib/commands/config.mjs';
import { contientMaquette, definitionOfReady, issueForm } from '../lib/intention.mjs';
import { aplatir, check as checkTokens, genererCss, valeurCss, verifierCode, verifierCss } from '../lib/commands/tokens.mjs';
import { fichierPour, serveur } from '../lib/commands/servir.mjs';

const INTENTION = (iface, liens) => `### Le problème et la valeur attendue

Les clients ne trouvent pas les horaires de l'atelier.

### Dans le périmètre

- la page d'accueil

### Hors périmètre

- la prise de rendez-vous

### Scénarios métier

Voir les horaires
Étant donné que l'atelier ouvre le mardi de 9 h à 18 h
Quand j'ouvre la page d'accueil
Alors je vois « Mardi : 9 h – 18 h »

### Critères de recette

- les horaires sont visibles

### Contraintes

aucune

### Profil client

Standard

### Appétit : durée

2 h

### Appétit : coût IA

15 $

### Touche l'interface

${iface}

### Story map et maquettes

${liens}
`;

test('la Definition of Ready exige une maquette quand l’intention touche l’interface', () => {
  const sans = definitionOfReady(INTENTION('Oui', '_No response_'));
  assert.equal(sans.ok, false);
  assert.ok(sans.manques.some((m) => /maquette/.test(m)));
  assert.equal(definitionOfReady(INTENTION('Oui', '![Maquette : accueil](https://github.com/user-attachments/assets/abc)')).ok, true);
  assert.equal(definitionOfReady(INTENTION('Non', '_No response_')).ok, true);
  // Une intention écrite avant ce champ n'est pas rendue incomplète.
  assert.equal(definitionOfReady(INTENTION('_No response_', '_No response_')).ok, true);
});

test('une maquette : une image ou un lien', () => {
  assert.equal(contientMaquette('![accueil](./accueil.png)'), true);
  assert.equal(contientMaquette('<img width="800" src="https://x/y.png">'), true);
  assert.equal(contientMaquette('https://exemple.test/maquette'), true);
  assert.equal(contientMaquette('à venir'), false);
});

test('le formulaire d’intention demande si l’interface change', () => {
  const form = issueForm();
  assert.match(form, /id: interface/);
  assert.match(form, /- "Oui"\n {8}- "Non"/);
});

test('la mise en service se lit dans la configuration, et se refuse si elle est inconnue', () => {
  assert.equal(loadConfig(tmpdir(), '{}').miseEnService, 'local');
  assert.equal(loadConfig(tmpdir(), '{"miseEnService":"pages"}').miseEnService, 'pages');
  assert.throws(() => loadConfig(tmpdir(), '{"miseEnService":"ftp"}'), /miseEnService/);
});

test('la preview d’un site statique est servie par forge servir, sans base', () => {
  const pages = commandesPreview(loadConfig(tmpdir(), '{"miseEnService":"pages","site":{"dossier":"dist"}}'));
  assert.deepEqual(pages, { build: 'npm run build', migrate: '', start: 'node .forge-kit/bin/forge.mjs servir dist', sante: '/' });
  const local = commandesPreview(loadConfig(tmpdir(), '{}'));
  assert.equal(local.migrate, 'node migrate.mjs');
  assert.equal(local.sante, '/api/sante');
  const surcharge = commandesPreview(loadConfig(tmpdir(), '{"preview":{"sante":"/sante"}}'));
  assert.equal(surcharge.sante, '/sante');
  assert.deepEqual(Object.keys(sorties(loadConfig(tmpdir(), '{}'))), [
    'mise_en_service',
    'preview_build',
    'preview_migrate',
    'preview_start',
    'preview_sante',
    'site_build',
    'site_dossier',
    'conteneur_dockerfile',
    'conteneur_port',
    'conteneur_sante',
    'conteneur_migrate',
    'conteneur_hebergeur',
    'conteneur_fumee',
  ]);
  // En variables de shell pour un job GitLab : les apostrophes restent dans la valeur.
  const sh = exports({ preview_start: "node serveur.mjs --nom 'essai'" });
  assert.deepEqual(sh, [`export FORGE_PREVIEW_START='node serveur.mjs --nom '\\''essai'\\'''`]);
  assert.equal(execFileSync('sh', ['-c', `${sh[0]}; printf %s "$FORGE_PREVIEW_START"`], { encoding: 'utf8' }), "node serveur.mjs --nom 'essai'");
});

const TOKENS = {
  color: {
    $type: 'color',
    brand: { $value: '#0f5132' },
    texte: { $value: '{color.brand}' },
  },
  font: { corps: { $type: 'fontFamily', $value: ['Source Sans 3', 'system-ui', 'sans-serif'] } },
  space: { $type: 'dimension', m: { $value: { value: 1, unit: 'rem' } }, s: { $value: 8 } },
};

test('les tokens DTCG deviennent des propriétés CSS, alias compris', () => {
  assert.equal(aplatir(TOKENS).length, 5);
  assert.equal(valeurCss('{color.brand}', 'color'), 'var(--color-brand)');
  const css = genererCss(TOKENS);
  assert.match(css, /--color-brand: #0f5132;/);
  assert.match(css, /--color-texte: var\(--color-brand\);/);
  assert.match(css, /--font-corps: "Source Sans 3", system-ui, sans-serif;/);
  assert.match(css, /--space-m: 1rem;/);
  assert.match(css, /--space-s: 8px;/);
});

test('le contrôle des tokens refuse les valeurs en dur dans les feuilles de style', () => {
  const css = `.a { color: #333; padding: var(--space-m); }
/* color: #fff dans un commentaire */
.b { font-family: Arial, sans-serif; margin: 0 auto; }
.c { gap: 12px; background: var(--color-brand); border: 1px solid var(--color-texte); }
.d { --local: #fff; font-family: var(--font-corps); }`;
  const r = verifierCss(css);
  assert.deepEqual(
    r.map((x) => [x.ligne, x.quoi.split(' (')[0]]),
    [
      [1, 'couleur écrite en dur'],
      [3, 'police écrite en dur'],
      [4, 'espacement écrit en dur'],
    ],
  );
});

test('le contrôle des tokens refuse les couleurs et les polices en dur dans le code', () => {
  const code = [
    `<a href="#cafe">Café</a>`,
    `<div style={{ color: '#ff0000' }} />`,
    `<p className="bg-[#fafafa]" />`,
    `const style = { fontFamily: 'Georgia' };`,
    `<p className="text-muted">ok</p>`,
  ].join('\n');
  assert.deepEqual(
    verifierCode(code).map((x) => x.ligne),
    [2, 3, 4],
  );
});

test('le contrôle des tokens : rien sans design system, la feuille générée doit être à jour', () => {
  const root = mkdtempSync(join(tmpdir(), 'forge-tokens-'));
  const cfg = loadConfig(root, '{}');
  assert.equal(checkTokens(root, cfg), null);
  mkdirSync(join(root, 'design'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'design/tokens.json'), JSON.stringify(TOKENS));
  writeFileSync(join(root, 'src/page.module.css'), '.a { color: var(--color-brand); }\n');
  const perime = checkTokens(root, cfg);
  assert.equal(perime.length, 1);
  assert.match(perime[0], /tokens --css/);
  writeFileSync(join(root, 'design/tokens.css'), genererCss(TOKENS));
  assert.deepEqual(checkTokens(root, cfg), []);
  writeFileSync(join(root, 'src/page.module.css'), '.a { color: #000; }\n');
  assert.match(checkTokens(root, cfg)[0], /src\/page\.module\.css:1/);
});

test('forge servir sert le site construit comme GitHub Pages, sans sortir du dossier', async () => {
  const root = mkdtempSync(join(tmpdir(), 'forge-site-'));
  mkdirSync(join(root, 'atelier'));
  writeFileSync(join(root, 'index.html'), '<h1>Accueil</h1>');
  writeFileSync(join(root, 'tarifs.html'), '<h1>Tarifs</h1>');
  writeFileSync(join(root, 'atelier/index.html'), '<h1>Atelier</h1>');
  writeFileSync(join(root, '404.html'), '<h1>Introuvable</h1>');
  assert.equal(fichierPour(root, '/'), join(root, 'index.html'));
  assert.equal(fichierPour(root, '/tarifs'), join(root, 'tarifs.html'));
  assert.equal(fichierPour(root, '/atelier/?x=1'), join(root, 'atelier/index.html'));
  assert.equal(fichierPour(root, '/../../etc/passwd'), null);
  assert.equal(fichierPour(root, '/%2e%2e/%2e%2e/etc/passwd'), null);

  const srv = serveur(root);
  await new Promise((ok) => srv.listen(0, ok));
  const { port } = srv.address();
  try {
    const ok = await fetch(`http://localhost:${port}/tarifs`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /text\/html/);
    assert.match(await ok.text(), /Tarifs/);
    const ko = await fetch(`http://localhost:${port}/nulle-part`);
    assert.equal(ko.status, 404);
    assert.match(await ko.text(), /Introuvable/);
  } finally {
    srv.close();
  }
});

test('les descriptions des skills et des sous-agents sont protégées : un « #N » n’y ouvre pas de commentaire YAML', async () => {
  const { globSync, readFileSync: lire } = await import('node:fs');
  const racine = join(import.meta.dirname, '..', 'template', 'geres', '.rulesync');
  const fichiers = globSync(['skills/*/SKILL.md', 'subagents/*.md'], { cwd: racine });
  assert.ok(fichiers.length >= 6);
  for (const f of fichiers) {
    const ligne = lire(join(racine, f), 'utf8').split('\n').find((l) => l.startsWith('description:'));
    const valeur = ligne.slice('description:'.length).trim();
    assert.match(valeur, /^".*"$/, `${f} : description entre guillemets`);
    assert.doesNotMatch(valeur.slice(1, -1), /(?<!\\)"/, `${f} : guillemets échappés`);
  }
});
