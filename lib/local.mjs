// L'environnement local : construire et servir une version de l'application sur le poste.
// Utilisé par l'agent de mise en service (forge local) et par l'essai d'une PR (forge essayer).
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './config.mjs';

export const LOCAL_DEFAUTS = {
  port: 3000,
  portBase: 5434,
  sante: '/api/sante',
  installer: 'npm ci --ignore-scripts',
  construire: 'npm run build',
  base: 'npx pglite-server --port={portBase} --db={donnees} --max-connections=10',
  urlBase: 'postgres://postgres:postgres@127.0.0.1:{portBase}/postgres?sslmode=disable',
  migrer: 'node migrate.mjs',
  demarrer: 'npx next start --port {port}',
};

export function reglages(dir, surcharge = {}) {
  const cfg = existsSync(join(dir, 'forge.config.json')) ? loadConfig(dir) : {};
  return { ...LOCAL_DEFAUTS, ...(cfg.local ?? {}), ...surcharge };
}

export function remplir(modele, valeurs) {
  return modele.replace(/\{(\w+)\}/g, (_, k) => String(valeurs[k] ?? `{${k}}`));
}

export function dossierEtat(repo) {
  const d = join(process.env.FORGE_HOME ?? join(homedir(), '.forge'), repo.replace('/', '-'));
  mkdirSync(d, { recursive: true });
  return d;
}

export function journaliser(dir, message) {
  const ligne = `[${new Date().toISOString()}] ${message}`;
  console.log(ligne);
  appendFileSync(join(dir, 'journal.log'), `${ligne}\n`);
}

/** Lance une commande dans le dossier d'une version ; échoue avec la fin de sa sortie. */
export function executer(cmd, cwd, env, journal) {
  const r = spawnSync(cmd, { cwd, env: { ...process.env, ...env }, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (journal) appendFileSync(journal, `$ ${cmd}\n${r.stdout ?? ''}${r.stderr ?? ''}\n`);
  if (r.status !== 0) {
    const fin = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-15).join('\n');
    throw new Error(`« ${cmd} » a échoué (code ${r.status}).\n${fin}`);
  }
  return r.stdout;
}

/** Lance un processus détaché, qui survit à l'agent ; sa sortie va dans un fichier. */
export function lancerDetache(cmd, cwd, env, sortie) {
  const fd = sortie ? openSync(sortie, 'a') : 'ignore';
  const p = spawn(cmd, { cwd, env: { ...process.env, ...env }, shell: true, detached: true, stdio: ['ignore', fd, fd] });
  p.unref();
  return p.pid;
}

export function portOuvert(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = createConnection({ port, host });
    s.once('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.once('error', () => resolve(false));
  });
}

export async function attendre(cond, { essais = 90, pauseMs = 1000 } = {}) {
  for (let i = 0; i < essais; i++) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, pauseMs));
  }
  return false;
}

export async function repond(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

export function arreter(pid) {
  if (!pid) return;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      /* déjà arrêté */
    }
  }
}

/** Prépare le dossier d'une version : clone partagé, arbre de travail au commit, installation, construction. */
export function preparerVersion({ etat, repo, sha, journal }) {
  const depot = join(etat, 'depot');
  if (!existsSync(join(depot, '.git'))) executer(`git clone --quiet https://github.com/${repo}.git depot`, etat, {}, journal);
  executer(`git fetch --quiet origin ${sha}`, depot, {}, journal);
  const dir = join(etat, 'versions', sha);
  if (!existsSync(dir)) {
    mkdirSync(join(etat, 'versions'), { recursive: true });
    executer(`git worktree add --detach --force "${dir}" ${sha}`, depot, {}, journal);
  }
  const marque = join(dir, '.forge-construit');
  const r = reglages(dir);
  if (!existsSync(marque)) {
    executer(r.installer, dir, {}, journal);
    executer(r.construire, dir, { NEXT_TELEMETRY_DISABLED: '1' }, journal);
    writeFileSync(marque, new Date().toISOString());
  }
  return { dir, reglages: r };
}

export function lireJson(path, defaut) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : defaut;
}
