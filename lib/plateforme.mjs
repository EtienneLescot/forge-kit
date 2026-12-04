// La plateforme qui héberge le projet : GitHub ou GitLab.
// Les commandes passent par un adaptateur commun :
//   projet()                                    l'identifiant du projet
//   lireIssue(n) / issueDeLEvenement()          { numero, titre, corps, etiquettes, majLe, fiable, url }
//   assurerEtiquette(nom, couleur, description)
//   changerEtiquettes(n, { ajouter, retirer })
//   commenter(cible, marqueur, corps)           cible : { type: 'issue' | 'revue', numero }
//   trouverCommentaire(cible, marqueur)         { corps } ou null
//   utilisateur()                               '@identifiant' de l'opérateur
//   revue, gabaritRevue                         { nom: 'PR' | 'MR', signe: '#' | '!' }, le modèle géré de la revue
//   brancheParDefaut()                          la branche cible par défaut des revues
//   revueCourante()                             le numéro de la PR ou MR ouverte pour la branche courante
//   revueDeLaBranche(branche) / lireRevue(n)    { numero, url, cible, sha }, ou null s'il n'y en a pas
//   ouvrirRevue({ source, cible, titre, corps }) la revue créée
//   etatControles(n)                            { sha, cible, conflit, enCours, controles: [{ id, nom, etat, url }] },
//                                               etat : attente, succes, echec, annule ou ignore
//   journal(controle)                           le journal brut d'un contrôle, ou null
//   activerFusionAuto(n)                        { etat: 'programmee' | 'fusionnee', url } ; l'erreur porte
//                                               raison 'droits' si le jeton ne peut pas fusionner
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
