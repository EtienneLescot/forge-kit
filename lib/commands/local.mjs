// L'agent de mise en service locale : un GitOps en mode « pull ».
// La CI publie un déploiement GitHub dans l'environnement « local » une fois la porte du curseur passée.
// L'agent le récupère, construit la version, migre la base, met la version en service, et rend compte à GitHub.
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { api, repoSlug } from '../github.mjs';
import { exigerGitHub } from '../plateforme.mjs';
import {
  arreter,
  attendre,
  dossierEtat,
  executer,
  journaliser,
  lancerDetache,
  lireJson,
  portOuvert,
  preparerVersion,
  remplir,
  repond,
} from '../local.mjs';

export const ENV_LOCAL = 'local';

async function statut(repo, id, state, extra = {}) {
  await api('POST', `/repos/${repo}/deployments/${id}/statuses`, { state, auto_inactive: true, ...extra });
}

async function aTraiter(repo) {
  const deps = await api('GET', `/repos/${repo}/deployments?environment=${ENV_LOCAL}&per_page=10`);
  if (!deps.length) return null;
  const [plusRecent, ...anciens] = deps;
  const statuts = await api('GET', `/repos/${repo}/deployments/${plusRecent.id}/statuses?per_page=1`);
  const dernier = statuts[0]?.state;
  // Les demandes plus anciennes encore en attente sont remplacées par la plus récente.
  for (const d of anciens) {
    const s = await api('GET', `/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
    if (!s[0] || ['queued', 'pending'].includes(s[0].state)) await statut(repo, d.id, 'inactive', { description: 'Remplacé par une version plus récente' });
  }
  return !dernier || ['queued', 'pending'].includes(dernier) ? plusRecent : null;
}

async function demarrerBase(etat, version, r) {
  if (await portOuvert(r.portBase)) return;
  const donnees = join(etat, 'base');
  lancerDetache(remplir(r.base, { ...r, donnees }), version, {}, join(etat, 'base.log'));
  if (!(await attendre(() => portOuvert(r.portBase), { essais: 60 }))) throw new Error(`La base locale ne démarre pas sur le port ${r.portBase}.`);
  journaliser(etat, `Base locale démarrée (port ${r.portBase}, données dans ${donnees}).`);
}

async function servir({ etat, dir, r, journal }) {
  const urlBase = remplir(r.urlBase, r);
  executer(r.migrer, dir, { DATABASE_URL: urlBase }, journal);
  const courant = lireJson(join(etat, 'etat.json'), {});
  arreter(courant.pid);
  await attendre(async () => !(await portOuvert(r.port)), { essais: 30 });
  const pid = lancerDetache(remplir(r.demarrer, r), dir, { DATABASE_URL: urlBase, NODE_ENV: 'production', PORT: String(r.port), NEXT_TELEMETRY_DISABLED: '1' }, join(etat, 'app.log'));
  const ok = await attendre(() => repond(`http://localhost:${r.port}${r.sante}`), { essais: 120 });
  return { pid, ok, precedent: courant };
}

async function deployer(repo, etat, d) {
  const journal = join(etat, 'journal.log');
  const sha = d.sha;
  const retour = d.payload?.retour_arriere ? ' (retour arrière)' : '';
  journaliser(etat, `Déploiement ${d.id} : version ${sha.slice(0, 7)}${retour}.`);
  await statut(repo, d.id, 'in_progress', { description: 'Construction de la version sur le poste' });
  try {
    const { dir, reglages: r } = preparerVersion({ etat, repo, sha, journal });
    await demarrerBase(etat, dir, r);
    const { pid, ok, precedent } = await servir({ etat, dir, r, journal });
    const url = `http://localhost:${r.port}`;
    if (!ok) {
      arreter(pid);
      if (precedent.sha) {
        const prev = preparerVersion({ etat, repo, sha: precedent.sha, journal });
        const relance = await servir({ etat, dir: prev.dir, r: prev.reglages, journal });
        writeFileSync(join(etat, 'etat.json'), JSON.stringify({ ...precedent, pid: relance.pid }, null, 2));
      }
      throw new Error(`La version ${sha.slice(0, 7)} ne répond pas sur ${url}${r.sante}. Version précédente remise en service.`);
    }
    writeFileSync(join(etat, 'etat.json'), JSON.stringify({ sha, pid, deploiement: d.id, depuis: new Date().toISOString(), url }, null, 2));
    await statut(repo, d.id, 'success', { environment_url: url, description: `En service sur ${url}` });
    journaliser(etat, `✅ Version ${sha.slice(0, 7)} en service sur ${url}.`);
  } catch (e) {
    journaliser(etat, `❌ ${e.message}`);
    await statut(repo, d.id, 'failure', { description: e.message.split('\n')[0].slice(0, 140) });
  }
}

export async function run(opts) {
  exigerGitHub('local');
  const repo = opts.repo ?? repoSlug();
  const etat = dossierEtat(repo);
  if (opts.arreter) {
    const courant = lireJson(join(etat, 'etat.json'), {});
    arreter(courant.pid);
    executer(`lsof -ti tcp:${opts['port-base'] ?? 5434} | xargs kill 2>/dev/null || true`, etat);
    journaliser(etat, 'Application et base locales arrêtées.');
    return 0;
  }
  const pause = Number(opts.intervalle ?? 15) * 1000;
  journaliser(etat, `Agent de mise en service locale pour ${repo}. Dossier : ${etat}. Interrogation toutes les ${pause / 1000} s.`);
  for (;;) {
    try {
      const d = await aTraiter(repo);
      if (d) await deployer(repo, etat, d);
    } catch (e) {
      journaliser(etat, `⚠️ ${e.message}`);
    }
    if (opts.une) return 0;
    await new Promise((r) => setTimeout(r, pause));
  }
}
