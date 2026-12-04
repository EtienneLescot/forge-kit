// Essayer une PR sur le poste : la preview à la demande, avec une base en mémoire.
// Ctrl+C arrête l'application et sa base.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { environnementPreview, loadConfig } from '../config.mjs';
import { attendreAdresse } from './services.mjs';
import { api, repoSlug } from '../github.mjs';
import { exigerGitHub } from '../plateforme.mjs';
import { arreter, attendre, dossierEtat, executer, lancerDetache, portOuvert, preparerVersion, remplir, repond } from '../local.mjs';

export async function run(opts) {
  exigerGitHub('essayer');
  const numero = opts._[0];
  if (!numero) throw new Error('Usage : forge essayer <numéro de la PR>');
  const repo = opts.repo ?? repoSlug();
  const pr = await api('GET', `/repos/${repo}/pulls/${numero}`);
  const etat = join(dossierEtat(repo), 'essais');
  mkdirSync(etat, { recursive: true });
  const journal = join(etat, `pr-${numero}.log`);
  console.log(`Préparation de la PR #${numero} (${pr.head.sha.slice(0, 7)}) : installation et construction…`);
  const { dir, reglages } = preparerVersion({ etat, repo, sha: pr.head.sha, journal });
  const r = { ...reglages, port: Number(opts.port ?? 3200), portBase: Number(opts['port-base'] ?? 5435) };
  const cfg = loadConfig(dir);
  if (cfg.miseEnService === 'pages') {
    // Un site statique : le dossier construit, servi tel quel, sans base.
    const { serveur } = await import('./servir.mjs');
    await new Promise((ok) => serveur(join(dir, cfg.site.dossier)).listen(r.port, ok));
    console.log(`✅ PR #${numero} servie sur http://localhost:${r.port} (site statique). Ctrl+C pour arrêter.`);
    return new Promise(() => {});
  }
  const pids = [];
  const arreterTout = () => {
    for (const p of pids) arreter(p);
  };
  const fin = () => {
    arreterTout();
    process.exit(0);
  };
  process.on('SIGINT', fin);
  process.on('SIGTERM', fin);

  if (await portOuvert(r.portBase)) throw new Error(`Le port ${r.portBase} est déjà pris.`);
  pids.push(lancerDetache(remplir(r.base, { ...r, donnees: 'memory://' }), dir, {}, journal));
  await attendre(() => portOuvert(r.portBase), { essais: 60 });
  const urlBase = remplir(r.urlBase, r);
  // Les services de test de la preview (un prestataire simulé, par exemple), comme en CI.
  const prev = environnementPreview(cfg);
  for (const cmd of prev.services) pids.push(lancerDetache(cmd, dir, prev.env, journal));
  for (const adresse of prev.attendre) {
    if (!(await attendreAdresse(adresse, { essais: 60, pauseMs: 1000 }))) {
      arreterTout();
      throw new Error(`Le service de test ${adresse} ne répond pas. Voir ${journal}`);
    }
  }
  executer(r.migrer, dir, { ...prev.env, DATABASE_URL: urlBase }, journal);
  pids.push(lancerDetache(remplir(r.demarrer, r), dir, { ...prev.env, DATABASE_URL: urlBase, NODE_ENV: 'production', PORT: String(r.port) }, journal));
  const url = `http://localhost:${r.port}`;
  if (!(await attendre(() => repond(`${url}${r.sante}`), { essais: 120 }))) {
    arreterTout();
    throw new Error(`La PR ne répond pas. Voir ${journal}`);
  }
  console.log(`✅ PR #${numero} en service sur ${url} (base en mémoire, vide au départ). Ctrl+C pour arrêter.`);
  // L'application et sa base tournent détachées : sans minuterie, Node rendrait la main
  // et les laisserait orphelines. La commande reste donc au premier plan jusqu'à Ctrl+C.
  await new Promise(() => setInterval(() => {}, 60_000));
  return 0;
}
