import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { readJson } from './util.mjs';

export const NIVEAUX = ['jalons', 'tout-automatique'];

export const DEFAUTS = {
  curseur: 'jalons',
  proprietaire: null,
  tests: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'e2e/**/*.spec.ts'],
  code: ['src/**', 'e2e/**', 'drizzle/**'],
  migrations: ['drizzle/*.sql'],
  cheminsSensibles: [],
  preview: { maxScale: 1 },
  production: { maxScale: 2 },
};

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sansExtends = ({ extends: _, ...reste }) => reste;

/** Fusionne deux configurations : les objets se fusionnent, les tableaux et les valeurs simples sont remplacés. */
export function fusionner(base, ajout) {
  const out = { ...base };
  for (const [k, v] of Object.entries(ajout)) {
    out[k] = estObjet(v) && estObjet(base[k]) ? fusionner(base[k], v) : v;
  }
  return out;
}

/**
 * Résout une référence `extends` :
 * - un chemin (`./preset.json`) vers un preset JSON ;
 * - un nom de paquet installé, qui déclare dans son package.json
 *   `"forge": { "preset": "preset.json", "gabarit": "gabarit" }` (les deux sont facultatifs).
 */
export function resoudre(ref, depuis) {
  if (ref.startsWith('.') || isAbsolute(ref)) {
    const fichier = resolve(depuis, ref);
    if (!existsSync(fichier)) throw new Error(`extends : « ${ref} » introuvable depuis ${depuis}`);
    return { nom: fichier, preset: JSON.parse(readFileSync(fichier, 'utf8')), dossier: dirname(fichier), gabarit: null };
  }
  let manifeste;
  try {
    manifeste = createRequire(join(depuis, 'package.json')).resolve(`${ref}/package.json`);
  } catch {
    throw new Error(`extends : le paquet « ${ref} » n'est pas installé (npm i -D -E ${ref})`);
  }
  const dossier = dirname(manifeste);
  const decl = JSON.parse(readFileSync(manifeste, 'utf8')).forge ?? {};
  return {
    nom: dossier,
    preset: decl.preset ? JSON.parse(readFileSync(join(dossier, decl.preset), 'utf8')) : {},
    dossier,
    gabarit: decl.gabarit ? join(dossier, decl.gabarit) : null,
  };
}

/** Déplie la chaîne `extends`, de la couche la plus générale à la plus proche du projet. */
export function couches(raw, depuis, chemin = []) {
  const out = [];
  for (const ref of [raw.extends ?? []].flat()) {
    const c = resoudre(ref, depuis);
    if (chemin.includes(c.nom)) throw new Error(`extends : cycle sur « ${ref} »`);
    out.push(...couches(c.preset, c.dossier, [...chemin, c.nom]), c);
  }
  return out;
}

/** Lit forge.config.json, déplie ses `extends` et applique les valeurs par défaut. */
export function loadConfig(root = process.cwd(), text) {
  const raw = text !== undefined ? JSON.parse(text) : readJson(join(root, 'forge.config.json'), {});
  let cfg = DEFAUTS;
  for (const c of couches(raw, root)) cfg = fusionner(cfg, sansExtends(c.preset));
  cfg = fusionner(cfg, sansExtends(raw));
  if (!NIVEAUX.includes(cfg.curseur)) {
    throw new Error(`forge.config.json : curseur « ${cfg.curseur} » inconnu (attendu : ${NIVEAUX.join(', ')})`);
  }
  return cfg;
}

/** Les portes humaines actives pour un niveau du curseur. */
export function portes(curseur) {
  if (curseur === 'tout-automatique') {
    return { validationIntention: false, decisionFusion: false, approbationProduction: false };
  }
  return { validationIntention: true, decisionFusion: true, approbationProduction: true };
}
