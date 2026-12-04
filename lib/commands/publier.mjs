// Côté CI : une fois la porte du curseur passée, publier la version à mettre en service.
// La publication est un déploiement GitHub dans l'environnement « local », que l'agent du poste récupère.
import { appendFileSync, readFileSync } from 'node:fs';
import { api, repoSlug } from '../github.mjs';
import { exigerGitHub } from '../plateforme.mjs';
import { ENV_LOCAL } from './local.mjs';

async function creer(repo, sha, payload, description) {
  const d = await api('POST', `/repos/${repo}/deployments`, {
    ref: sha,
    environment: ENV_LOCAL,
    auto_merge: false,
    required_contexts: [],
    transient_environment: false,
    production_environment: true,
    description,
    payload,
  });
  await api('POST', `/repos/${repo}/deployments/${d.id}/statuses`, { state: 'queued', description: 'En attente de l’agent du poste' });
  return d;
}

export async function run(opts) {
  exigerGitHub('publier');
  const repo = repoSlug();
  const sha = opts.sha ?? process.env.GITHUB_SHA;
  const curseur = opts.curseur ?? JSON.parse(readFileSync('forge.config.json', 'utf8')).curseur;
  const d = await creer(repo, sha, { curseur, run_id: process.env.GITHUB_RUN_ID ?? null }, `Mise en service de ${sha.slice(0, 7)}`);
  console.log(`✅ Version ${sha.slice(0, 7)} publiée pour mise en service (déploiement ${d.id}, environnement ${ENV_LOCAL}).`);
  return 0;
}

/** Le retour arrière : publier de nouveau la version précédente, ou une version donnée. */
/** La version en service et la précédente, d'après les déploiements réussis des environnements donnés. */
export async function versionsDeployees(repo, environnements) {
  const reussis = [];
  for (const env of environnements) {
    const deps = await api('GET', `/repos/${repo}/deployments?environment=${encodeURIComponent(env)}&per_page=50`);
    for (const d of deps) {
      const s = await api('GET', `/repos/${repo}/deployments/${d.id}/statuses?per_page=20`);
      if (s.some((x) => x.state === 'success')) reussis.push(d);
    }
  }
  reussis.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const actuel = reussis[0]?.sha ?? null;
  return { actuel, precedente: reussis.find((d) => d.sha !== actuel)?.sha ?? null };
}

export async function retourArriere(opts) {
  exigerGitHub('retour-arriere');
  const repo = repoSlug();
  // En conteneur : la version à remettre en service (donnée, ou la précédente), pour le workflow de déploiement.
  if (opts.precedente) {
    const envs = String(opts.environnements ?? 'production,production-auto').split(',').map((e) => e.trim()).filter(Boolean);
    const demandee = typeof opts.version === 'string' && opts.version.trim() ? opts.version.trim() : null;
    const { actuel, precedente } = await versionsDeployees(repo, envs);
    const cible = demandee ?? precedente;
    if (!cible) {
      console.log('❌ Aucune version précédente à remettre en service.');
      return 1;
    }
    console.log(`Retour arrière : ${actuel ? actuel.slice(0, 7) : '?'} → ${cible.slice(0, 7)}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${cible}\n`);
    return 0;
  }
  const deps = await api('GET', `/repos/${repo}/deployments?environment=${ENV_LOCAL}&per_page=50`);
  const reussis = [];
  for (const d of deps) {
    // Une version déjà mise en service porte un statut « success » dans son historique.
    const s = await api('GET', `/repos/${repo}/deployments/${d.id}/statuses?per_page=20`);
    if (s.some((x) => x.state === 'success')) reussis.push(d);
  }
  const actuel = reussis[0]?.sha;
  const demandee = typeof opts.version === 'string' && opts.version.trim() ? opts.version.trim() : null;
  const cible = demandee ?? reussis.find((d) => d.sha !== actuel)?.sha;
  if (!cible) {
    console.log('❌ Aucune version précédente à remettre en service.');
    return 1;
  }
  const d = await creer(repo, cible, { retour_arriere: true, depuis: actuel ?? null }, `Retour arrière vers ${cible.slice(0, 7)}`);
  console.log(`✅ Retour arrière publié : ${actuel ? actuel.slice(0, 7) : '?'} → ${cible.slice(0, 7)} (déploiement ${d.id}).`);
  return 0;
}
