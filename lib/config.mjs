import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { readJson } from './util.mjs';

export const NIVEAUX = ['jalons', 'tout-automatique'];

/** Où va la version une fois la porte passée : le poste de l'opérateur, ou GitHub Pages pour un site statique. */
export const MISES_EN_SERVICE = ['local', 'pages', 'conteneur'];

export const DEFAUTS = {
  curseur: 'jalons',
  proprietaire: null,
  tests: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'e2e/**/*.spec.ts'],
  code: ['src/**', 'e2e/**', 'drizzle/**'],
  migrations: ['drizzle/*.sql'],
  cheminsSensibles: [],
  preview: { maxScale: 1 },
  production: { maxScale: 2 },
  miseEnService: 'local',
  // Le site statique : la commande qui le construit et le dossier qu'elle produit (mise en service « pages »).
  site: { build: 'npm run build', dossier: 'out' },
  // L'application en conteneur : l'image publiée sur le registre de GitHub, puis son hébergeur.
  // Tant que l'hébergeur réel n'est pas branché (« simule »), l'image tourne dans le runner, avec les
  // services de simulation, et passe les scénarios de fumée. Les secrets déclarés viennent de
  // l'environnement GitHub de la porte ; s'il en manque un, la mise en service se fait en simulation.
  conteneur: {
    dockerfile: 'Dockerfile',
    port: 3000,
    sante: '/api/sante',
    migrate: 'node migrate.mjs',
    hebergeur: 'simule',
    fumee: '@fumee',
    secrets: [],
    simulation: { services: [], attendre: [], env: {} },
  },
  // Le design system : les tokens DTCG, la feuille de style qui en est générée, et le code où ils sont seuls autorisés.
  design: {
    tokens: 'design/tokens.json',
    css: 'design/tokens.css',
    sources: ['src/**/*.css', 'src/**/*.ts', 'src/**/*.tsx', 'src/**/*.js', 'src/**/*.jsx'],
  },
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
  if (!MISES_EN_SERVICE.includes(cfg.miseEnService)) {
    throw new Error(`forge.config.json : miseEnService « ${cfg.miseEnService} » inconnue (attendu : ${MISES_EN_SERVICE.join(', ')})`);
  }
  return cfg;
}

/**
 * Les commandes de la preview, déduites de la mise en service :
 * - « local » : une application Next.js et sa base PostgreSQL, comme en production sur le poste ;
 * - « pages » : un site statique, servi par `forge servir` depuis le dossier construit.
 * La clé `preview` de forge.config.json peut remplacer chacune.
 */
/**
 * Ce dont la preview a besoin autour de l'application : des services de test démarrés avant elle
 * (un prestataire simulé, par exemple), les adresses à attendre, et des variables d'environnement
 * sans secret. Clés en majuscules, valeurs sur une ligne : elles vont dans l'environnement du job.
 */
export function environnementPreview(cfg) {
  const p = cfg.preview ?? {};
  const env = p.env ?? {};
  for (const [k, v] of Object.entries(env)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(k)) throw new Error(`forge.config.json : preview.env « ${k} » doit être en majuscules (A-Z, 0-9, _)`);
    if (/^(GITHUB_|RUNNER_|ACTIONS_|NODE_OPTIONS$|PATH$|LD_)/.test(k)) throw new Error(`forge.config.json : preview.env « ${k} » est réservée`);
    if (typeof v !== 'string' || /[\r\n]/.test(v)) throw new Error(`forge.config.json : preview.env « ${k} » doit être une chaîne sur une ligne`);
  }
  return { services: [p.services ?? []].flat(), attendre: [p.attendre ?? []].flat(), env };
}

const NOM_VARIABLE = /^[A-Z][A-Z0-9_]*$/;

/**
 * L'environnement de l'application en production, à partir des secrets de l'environnement de la porte.
 * Tous les secrets déclarés présents : mode réel, avec ces secrets. Un seul absent : mode simulé, avec les
 * variables de simulation (sans secret) et les services de simulation. Les valeurs ne sont jamais affichées.
 */
export function environnementProduction(cfg, secrets = {}) {
  const c = cfg.conteneur;
  for (const nom of c.secrets) if (!NOM_VARIABLE.test(nom)) throw new Error(`forge.config.json : conteneur.secrets « ${nom} » doit être en majuscules`);
  const manquants = c.secrets.filter((nom) => !secrets[nom]);
  if (manquants.length === 0 && c.secrets.length > 0) {
    return { mode: 'reel', manquants, env: Object.fromEntries(c.secrets.map((n) => [n, secrets[n]])), services: [], attendre: [] };
  }
  const sim = c.simulation ?? {};
  return { mode: 'simule', manquants, env: { ...(sim.env ?? {}) }, services: [sim.services ?? []].flat(), attendre: [sim.attendre ?? []].flat() };
}

export function commandesPreview(cfg) {
  const forge = 'node .forge-kit/bin/forge.mjs';
  const bases = {
    pages: { build: cfg.site.build, migrate: '', start: `${forge} servir ${cfg.site.dossier}`, sante: '/' },
    // En conteneur, la preview tourne sur l'image de production elle-même : ce qui est prouvé est ce qui part.
    conteneur: { build: `${forge} image --construire`, migrate: cfg.conteneur.migrate ? `${forge} image --migrer` : '', start: `${forge} image --demarrer`, sante: cfg.conteneur.sante },
    local: { build: 'npm run build', migrate: 'node migrate.mjs', start: 'npx next start', sante: '/api/sante' },
  };
  const base = bases[cfg.miseEnService] ?? bases.local;
  const p = cfg.preview ?? {};
  return {
    build: p.build ?? base.build,
    migrate: p.migrate ?? base.migrate,
    start: p.start ?? base.start,
    sante: p.sante ?? base.sante,
  };
}

/** Les portes humaines actives pour un niveau du curseur. */
export function portes(curseur) {
  if (curseur === 'tout-automatique') {
    return { validationIntention: false, decisionFusion: false, approbationProduction: false };
  }
  return { validationIntention: true, decisionFusion: true, approbationProduction: true };
}
