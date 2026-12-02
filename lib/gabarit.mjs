// Les couches du gabarit : le kit, puis chaque distribution déclarée par `extends`.
// - Les fichiers gérés (geres/, puis geres-<plateforme>/) sont regénérés à chaque montée de version,
//   la dernière couche l'emporte. Personne ne les modifie à la main : la CI vérifie qu'ils sont conformes.
// - Les fichiers du projet (projet/, puis projet-<plateforme>/) sont copiés une seule fois,
//   puis le projet les possède.
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { couches } from './config.mjs';
import { issueForm, issueMarkdown } from './intention.mjs';
import { detecter } from './plateforme.mjs';
import { readJson } from './util.mjs';

// Le modèle d'intention, généré à partir du contrat, au format de chaque plateforme.
const MODELES_INTENTION = {
  github: ['.github/ISSUE_TEMPLATE/intention.yml', issueForm],
  gitlab: ['.gitlab/issue_templates/Intention.md', issueMarkdown],
};

export const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MANIFESTE = 'forge.geres.json';

/** La version du kit installé, sous la forme de son étiquette Git. */
export function versionDuKit() {
  return `v${readJson(join(KIT, 'package.json')).version}`;
}

function* parcourir(dir) {
  for (const entree of readdirSync(dir)) {
    const p = join(dir, entree);
    if (statSync(p).isDirectory()) yield* parcourir(p);
    else yield p;
  }
}

/** Les dossiers de gabarit, du kit à la distribution la plus proche du projet. */
export function dossiersGabarit(root, raw = readJson(join(root, 'forge.config.json'), {})) {
  return [join(KIT, 'template'), ...couches(raw, root).map((c) => c.gabarit).filter(Boolean)];
}

// Une sorte de fichiers d'une couche : la partie commune, puis celle de la plateforme.
function lireCouche(dossier, sorte, plateforme) {
  const out = new Map();
  for (const sous of [sorte, `${sorte}-${plateforme}`]) {
    const base = join(dossier, sous);
    if (!existsSync(base)) continue;
    for (const f of parcourir(base)) {
      out.set(relative(base, f).split('\\').join('/'), { contenu: readFileSync(f), mode: statSync(f).mode });
    }
  }
  return out;
}

const texte = (contenu) => ({ contenu: Buffer.from(contenu), mode: 0o644 });

/** Le contenu attendu des fichiers gérés, manifeste compris : les couches empilées, la dernière l'emporte. */
export function fichiersGeres(root, { ref = versionDuKit(), raw, plateforme = detecter(process.env, root) } = {}) {
  const fichiers = new Map();
  for (const d of dossiersGabarit(root, raw)) {
    for (const [rel, f] of lireCouche(d, 'geres', plateforme)) fichiers.set(rel, f);
  }
  // Les workflows appelants pointent sur la version du kit installée.
  for (const [rel, f] of fichiers) {
    const t = f.contenu.toString('utf8');
    if (t.includes('KIT_REF')) fichiers.set(rel, { ...f, contenu: Buffer.from(t.replaceAll('@KIT_REF', `@${ref}`).replaceAll('KIT_REF', ref)) });
  }
  const [modele, generer] = MODELES_INTENTION[plateforme];
  fichiers.set(modele, texte(generer()));
  const tries = new Map([...fichiers].sort(([a], [b]) => a.localeCompare(b)));
  const empreintes = Object.fromEntries([...tries].map(([rel, f]) => [rel, createHash('sha256').update(f.contenu).digest('hex')]));
  tries.set(MANIFESTE, texte(`${JSON.stringify({ kit: ref, fichiers: empreintes }, null, 2)}\n`));
  return tries;
}

const normaliser = (buf) => buf.toString('utf8').replace(/\r\n/g, '\n');

/** Les écarts entre les fichiers gérés attendus et ceux du dépôt : manquant, modifié ou obsolète. */
export function ecarts(root, attendus) {
  const ancien = readJson(join(root, MANIFESTE), { fichiers: {} });
  const out = [];
  for (const [rel, f] of attendus) {
    const p = join(root, rel);
    if (!existsSync(p)) out.push({ rel, etat: 'manquant' });
    else if (normaliser(readFileSync(p)) !== normaliser(f.contenu)) out.push({ rel, etat: 'modifié' });
  }
  for (const rel of Object.keys(ancien.fichiers ?? {})) {
    if (!attendus.has(rel) && existsSync(join(root, rel))) out.push({ rel, etat: 'obsolète' });
  }
  return out;
}

/** Écrit les fichiers gérés et supprime ceux qu'aucune couche ne produit plus. */
export function synchroniser(root, attendus) {
  const ancien = readJson(join(root, MANIFESTE), { fichiers: {} });
  const supprimes = Object.keys(ancien.fichiers ?? {}).filter((rel) => !attendus.has(rel) && existsSync(join(root, rel)));
  for (const rel of supprimes) rmSync(join(root, rel), { force: true });
  for (const [rel, f] of attendus) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.contenu);
    if (f.mode & 0o111) chmodSync(p, 0o755);
  }
  return { ecrits: [...attendus.keys()], supprimes };
}

/** Copie les fichiers du projet qui n'existent pas encore ; la dernière couche l'emporte. */
export function installerProjet(root, { raw, force = false, plateforme = detecter(process.env, root) } = {}) {
  const fichiers = new Map();
  for (const d of dossiersGabarit(root, raw)) {
    for (const [rel, f] of lireCouche(d, 'projet', plateforme)) fichiers.set(rel, f);
  }
  const copies = [];
  const gardes = [];
  for (const [rel, f] of fichiers) {
    const p = join(root, rel);
    if (existsSync(p) && !force) {
      gardes.push(rel);
      continue;
    }
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.contenu);
    copies.push(rel);
  }
  return { copies, gardes };
}
