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
  // Les variables sans secret : des valeurs fixes (env) et des noms lus dans les variables de cet
  // environnement (variables). Les secrets de la migration ne vont qu'à la commande de migration.
  conteneur: {
    dockerfile: 'Dockerfile',
    port: 3000,
    sante: '/api/sante',
    migrate: 'node migrate.mjs',
    hebergeur: 'simule',
    fumee: '@fumee',
    secrets: [],
    env: {},
    variables: [],
    migration: { secrets: [] },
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

const NOM_VARIABLE = /^[A-Z][A-Z0-9_]*$/;

// Les noms que la CI ou le système posent eux-mêmes : un projet ne les remplace pas.
const reserveeDuJob = (nom) => /^(GITHUB_|RUNNER_|ACTIONS_|NODE_OPTIONS$|PATH$|LD_)/.test(nom);
// En conteneur, la forge pose aussi le port et le mode de Node de l'application.
const reserveeDuConteneur = (nom) => reserveeDuJob(nom) || nom === 'PORT' || nom === 'NODE_ENV';

function verifierNom(cle, nom, reservee) {
  if (typeof nom !== 'string' || !NOM_VARIABLE.test(nom)) throw new Error(`forge.config.json : ${cle} « ${nom} » doit être en majuscules (A-Z, 0-9, _)`);
  if (reservee(nom)) throw new Error(`forge.config.json : ${cle} « ${nom} » est réservée`);
}

function verifierValeur(origine, nom, v) {
  if (typeof v !== 'string' || /[\r\n]/.test(v)) throw new Error(`${origine} « ${nom} » doit être une chaîne sur une ligne`);
}

/** Des variables sans secret, déclarées dans forge.config.json : clés en majuscules, valeurs sur une ligne. */
function verifierEnv(cle, env, reservee) {
  for (const [k, v] of Object.entries(env)) {
    verifierNom(cle, k, reservee);
    verifierValeur(`forge.config.json : ${cle}`, k, v);
  }
  return env;
}

/**
 * Ce dont la preview a besoin autour de l'application : des services de test démarrés avant elle
 * (un prestataire simulé, par exemple), les adresses à attendre, et des variables d'environnement
 * sans secret. Clés en majuscules, valeurs sur une ligne : elles vont dans l'environnement du job.
 */
export function environnementPreview(cfg) {
  const p = cfg.preview ?? {};
  const env = verifierEnv('preview.env', p.env ?? {}, reserveeDuJob);
  return { services: [p.services ?? []].flat(), attendre: [p.attendre ?? []].flat(), env };
}

/** L'environnement GitHub de la porte, d'après le curseur. */
export const environnementDeLaPorte = (cfg) => (portes(cfg.curseur).approbationProduction ? 'production' : 'production-auto');

/** Les noms déclarés en conteneur, chacun à une seule place : une valeur fixe, une variable, un secret de l'application ou de la migration. */
function declarationsDuConteneur(c) {
  const listes = {
    'conteneur.secrets': [c.secrets ?? []].flat(),
    'conteneur.migration.secrets': [c.migration?.secrets ?? []].flat(),
    'conteneur.variables': [c.variables ?? []].flat(),
    'conteneur.env': Object.keys(c.env ?? {}),
  };
  // Les secrets de l'application gardent leur règle d'avant ; les nouvelles clés refusent aussi les noms réservés.
  for (const nom of listes['conteneur.secrets']) if (!NOM_VARIABLE.test(nom)) throw new Error(`forge.config.json : conteneur.secrets « ${nom} » doit être en majuscules`);
  for (const cle of ['conteneur.migration.secrets', 'conteneur.variables']) for (const nom of listes[cle]) verifierNom(cle, nom, reserveeDuConteneur);
  verifierEnv('conteneur.env', c.env ?? {}, reserveeDuConteneur);
  const place = new Map();
  for (const [cle, noms] of Object.entries(listes)) {
    for (const nom of noms) {
      if (place.has(nom) && place.get(nom) !== cle) throw new Error(`forge.config.json : « ${nom} » est déclarée à la fois dans ${place.get(nom)} et dans ${cle} : une seule place par nom`);
      place.set(nom, cle);
    }
  }
  return listes;
}

const choisir = (noms, valeurs) => Object.fromEntries(noms.map((n) => [n, valeurs[n]]));

/**
 * L'environnement de l'application en production, et celui de sa migration, à partir de l'environnement
 * GitHub de la porte : ses secrets (`secrets`) et ses variables (`variables`).
 * - Le mode se décide sur les secrets seuls. Tous ceux de conteneur.secrets et de conteneur.migration.secrets
 *   présents : mode réel. Un seul absent : mode simulé, avec les services et les variables de simulation.
 * - Les variables sans secret : les valeurs fixes de conteneur.env, puis celles de conteneur.variables, lues
 *   dans l'environnement de la porte. En mode réel, une variable absente est une erreur. En mode simulé,
 *   conteneur.simulation.env l'emporte sur elles.
 * - Les secrets de la migration (ou leurs valeurs de simulation) vont dans `migration`, jamais dans `env` :
 *   l'application ne tourne pas avec le compte propriétaire du schéma.
 * `masques` nomme les valeurs à masquer dans les journaux ; les variables ne sont pas secrètes.
 */
export function environnementProduction(cfg, secrets = {}, variables = {}) {
  const c = cfg.conteneur;
  const d = declarationsDuConteneur(c);
  const declares = [...d['conteneur.secrets'], ...d['conteneur.migration.secrets']];
  const manquants = declares.filter((nom) => !secrets[nom]);
  const mode = declares.length > 0 && manquants.length === 0 ? 'reel' : 'simule';
  const sim = c.simulation ?? {};
  const simEnv = mode === 'simule' ? { ...(sim.env ?? {}) } : {};

  const lues = {};
  const absentes = [];
  for (const nom of d['conteneur.variables']) {
    const v = variables?.[nom];
    if (v === undefined || v === null || v === '') {
      if (!(nom in simEnv)) absentes.push(nom);
      continue;
    }
    verifierValeur(`la variable de l'environnement « ${environnementDeLaPorte(cfg)} »`, nom, v);
    lues[nom] = v;
  }
  if (mode === 'reel' && absentes.length) {
    throw new Error(
      `variable(s) absente(s) de l'environnement GitHub « ${environnementDeLaPorte(cfg)} » : ${absentes.join(', ')}. ` +
        'Ajoutez-les à ses variables (Settings > Environments), ou retirez-les de conteneur.variables.',
    );
  }
  const ordinaires = { ...(c.env ?? {}), ...lues };
  if (mode === 'reel') {
    return {
      mode,
      manquants,
      absentes,
      env: { ...ordinaires, ...choisir(d['conteneur.secrets'], secrets) },
      migration: choisir(d['conteneur.migration.secrets'], secrets),
      masques: declares,
      services: [],
      attendre: [],
    };
  }
  const migration = {};
  for (const nom of d['conteneur.migration.secrets']) {
    if (nom in simEnv) {
      migration[nom] = simEnv[nom];
      delete simEnv[nom];
    }
  }
  return {
    mode,
    manquants,
    absentes,
    env: { ...ordinaires, ...simEnv },
    migration,
    masques: [],
    services: [sim.services ?? []].flat(),
    attendre: [sim.attendre ?? []].flat(),
  };
}

/**
 * Les commandes de la preview, déduites de la mise en service :
 * - « local » : une application Next.js et sa base PostgreSQL, comme en production sur le poste ;
 * - « pages » : un site statique, servi par `forge servir` depuis le dossier construit.
 * La clé `preview` de forge.config.json peut remplacer chacune.
 */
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
