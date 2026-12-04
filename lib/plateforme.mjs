// La plateforme qui héberge le projet : GitHub ou GitLab.
// Les commandes passent par un adaptateur commun :
//   projet()                                    l'identifiant du projet
//   lireIssue(n) / issueDeLEvenement()          { numero, titre, corps, etiquettes, majLe, fiable, url }
//   assurerEtiquette(nom, couleur, description)
//   changerEtiquettes(n, { ajouter, retirer })
//   commenter(cible, marqueur, corps)           cible : { type: 'issue' | 'revue', numero }
//   trouverCommentaire(cible, marqueur)         { corps } ou null
//   utilisateur()                               '@identifiant' de l'opérateur
//   revueCourante()                             la PR ou MR ouverte pour la branche courante
//   contexte()                                  { revue, sha, run } lus dans l'environnement de la CI
//   controles(sha, run)                         [{ nom, conclusion, url }], conclusions à la façon de GitHub
//   artefacts(run)                              [{ nom, url }]
import { join } from 'node:path';
import { loadConfig } from './config.mjs';
import { git, readJson } from './util.mjs';

export const PLATEFORMES = ['github', 'gitlab'];

/** La plateforme du projet : variable FORGE_PLATEFORME, CI en cours, configuration, puis adresse du dépôt. */
export function detecter(env = process.env, root = process.cwd()) {
  if (env.FORGE_PLATEFORME) return env.FORGE_PLATEFORME;
  if (env.GITLAB_CI) return 'gitlab';
  if (env.GITHUB_ACTIONS) return 'github';
  let cfg;
  try {
    cfg = loadConfig(root);
  } catch {
    cfg = readJson(join(root, 'forge.config.json'), {});
  }
  if (cfg.plateforme) return cfg.plateforme;
  try {
    return /gitlab/i.test(git(['remote', 'get-url', 'origin'], root)) ? 'gitlab' : 'github';
  } catch {
    return 'github';
  }
}

export async function plateforme(nom = detecter()) {
  if (nom === 'github') return (await import('./plateformes/github.mjs')).github();
  if (nom === 'gitlab') return (await import('./plateformes/gitlab.mjs')).gitlab();
  throw new Error(`plateforme « ${nom} » inconnue (attendu : ${PLATEFORMES.join(', ')})`);
}

/** Pour les commandes qui ne parlent encore qu'à GitHub. */
export function exigerGitHub(commande, nom = detecter()) {
  if (nom !== 'github') throw new Error(`forge ${commande} n'est pas encore disponible sur ${nom}.`);
}
