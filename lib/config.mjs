import { join } from 'node:path';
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

/** Lit forge.config.json et applique les valeurs par défaut. */
export function loadConfig(root = process.cwd(), text) {
  const raw = text !== undefined ? JSON.parse(text) : readJson(join(root, 'forge.config.json'), {});
  const cfg = { ...DEFAUTS, ...raw };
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
