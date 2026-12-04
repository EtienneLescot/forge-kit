#!/usr/bin/env node
import { loadConfig, portes } from '../lib/config.mjs';
import { issueForm } from '../lib/intention.mjs';
import { parseArgs } from '../lib/util.mjs';

const AIDE = `forge — les commandes de forge-kit

Contrôles du socle (CI et poste) :
  forge scenarios [--list]     chaque scénario du changement est cité par un test
  forge changements            un seul changement actif par exigence
  forge trailers               les commits portent CLI, modèle, humain et session
  forge proprietaire           le changement déclare son propriétaire et son intention
  forge dependances [--seuil moderate]  aucune faille introduite par le changement (npm audit)
  forge tokens [--css]         le code n'écrit ni couleur, ni police, ni espacement hors des tokens (--css : génère leur feuille)

Intention et build :
  forge dor [--issue N]        Definition of Ready d'une intention
  forge demarrer N [--nom x]   fige l'intention N dans un nouveau changement OpenSpec
  forge curseur                affiche la plateforme, le niveau du curseur et les portes actives

Revue (PR sur GitHub, MR sur GitLab) :
  forge ouvrir --resume F [--intention N]  ouvre la revue de la branche, corps rempli depuis le modèle
  forge controles [--revue N]  attend la fin des contrôles, et montre le journal de ceux en échec
  forge revue-ia FICHIER       publie la revue IA indicative en commentaire de la revue
  forge diff                   le diff de la revue, pour le relecteur
  forge fusion-auto            tout automatique : la revue fusionne seule quand ses contrôles sont verts

Preuves et mesure :
  forge qualite                couverture du code modifié et duplication
  forge dossier                publie le dossier de preuves sur la PR
  forge videos                 range les vidéos et les captures Playwright par scénario
  forge mesure-operateur       publie la consommation de la CLI (ccusage) sur la PR
  forge mesure                 mesure le changement après la mise en service

Environnement local :
  forge local [--une]          agent de mise en service des versions publiées
  forge servir [dossier] [--port 3000]  sert un site statique construit (preview, essai)
  forge services               démarre les services de test de la preview (preview.services)
  forge local --arreter        arrête l'application et la base locales
  forge essayer N              essaie la PR N sur le poste
  forge publier                publie la version courante (CI)
  forge image --construire|--migrer|--demarrer  la preview sur l'image de production (mode conteneur, CI)
  forge production [--services]  environnement d'une application en conteneur : secrets et variables de la porte, ou simulation (CI)
  forge retour-arriere [--version sha]  remet en service la version précédente

Installation :
  forge init [dossier] [--extends paquet]  installe le kit, et une distribution par-dessus
  forge sync [--verifier]      regénère les fichiers gérés (ou vérifie qu'ils sont conformes)
  forge plateforme             étiquettes, environnements et ruleset sur GitHub
  forge formulaire             affiche le formulaire d'issue généré du contrat
  forge config [--shell] [--env-preview]  les réglages lus par la CI (mise en service, preview, site) ;
                               --env-preview : les variables de la preview rejoignent le job (preview seule)
  forge session                hook de démarrage de session (CLI)
  forge trailer-hook FICHIER   hook Git prepare-commit-msg
`;

const COMMANDES = {
  scenarios: () => import('../lib/commands/scenarios.mjs').then((m) => m.run),
  changements: () => import('../lib/commands/changements.mjs').then((m) => m.run),
  trailers: () => import('../lib/commands/trailers.mjs').then((m) => m.run),
  proprietaire: () => import('../lib/commands/proprietaire.mjs').then((m) => m.run),
  dependances: () => import('../lib/commands/dependances.mjs').then((m) => m.run),
  tokens: () => import('../lib/commands/tokens.mjs').then((m) => m.run),
  servir: () => import('../lib/commands/servir.mjs').then((m) => m.run),
  services: () => import('../lib/commands/services.mjs').then((m) => m.run),
  production: () => import('../lib/commands/production.mjs').then((m) => m.run),
  image: () => import('../lib/commands/image.mjs').then((m) => m.run),
  config: () => import('../lib/commands/config.mjs').then((m) => m.run),
  dor: () => import('../lib/commands/dor.mjs').then((m) => m.run),
  demarrer: () => import('../lib/commands/demarrer.mjs').then((m) => m.run),
  ouvrir: () => import('../lib/commands/revue.mjs').then((m) => m.ouvrir),
  controles: () => import('../lib/commands/revue.mjs').then((m) => m.controles),
  'revue-ia': () => import('../lib/commands/revue.mjs').then((m) => m.revueIa),
  diff: () => import('../lib/commands/revue.mjs').then((m) => m.diff),
  'fusion-auto': () => import('../lib/commands/revue.mjs').then((m) => m.fusionAuto),
  dossier: () => import('../lib/commands/dossier.mjs').then((m) => m.run),
  qualite: () => import('../lib/commands/qualite.mjs').then((m) => m.run),
  local: () => import('../lib/commands/local.mjs').then((m) => m.run),
  essayer: () => import('../lib/commands/essayer.mjs').then((m) => m.run),
  publier: () => import('../lib/commands/publier.mjs').then((m) => m.run),
  'retour-arriere': () => import('../lib/commands/publier.mjs').then((m) => m.retourArriere),
  videos: () => import('../lib/commands/videos.mjs').then((m) => m.run),
  'mesure-operateur': () => import('../lib/commands/mesure.mjs').then((m) => m.operateur),
  mesure: () => import('../lib/commands/mesure.mjs').then((m) => m.run),
  init: () => import('../lib/commands/init.mjs').then((m) => m.run),
  sync: () => import('../lib/commands/sync.mjs').then((m) => m.run),
  plateforme: () => import('../lib/commands/plateforme.mjs').then((m) => m.run),
  session: () => import('../lib/commands/session.mjs').then((m) => m.run),
  'trailer-hook': () => import('../lib/commands/session.mjs').then((m) => m.trailerHook),
  formulaire: async () => async () => {
    process.stdout.write(issueForm());
    return 0;
  },
  curseur: async () => async () => {
    const cfg = loadConfig();
    const p = portes(cfg.curseur);
    const { detecter } = await import('../lib/plateforme.mjs');
    console.log(`Plateforme : ${detecter() === 'gitlab' ? 'GitLab, la revue est une merge request (MR)' : 'GitHub, la revue est une pull request (PR)'}`);
    console.log(`Curseur : ${cfg.curseur}`);
    console.log(`- validation de l'intention par l'opérateur : ${p.validationIntention ? 'oui' : 'non'}`);
    console.log(`- décision de fusion par l'opérateur : ${p.decisionFusion ? 'oui' : 'non (fusion automatique)'}`);
    console.log(`- approbation de la mise en service : ${p.approbationProduction ? 'oui (environnement production)' : 'non (environnement production-auto)'}`);
    if (process.env.GITHUB_OUTPUT) {
      const { appendFileSync } = await import('node:fs');
      appendFileSync(process.env.GITHUB_OUTPUT, `niveau=${cfg.curseur}\nenvironnement=${p.approbationProduction ? 'production' : 'production-auto'}\n`);
    }
    return 0;
  },
};

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === 'aide' || cmd === '--help' || !COMMANDES[cmd]) {
  console.log(AIDE);
  process.exit(cmd && !COMMANDES[cmd] && cmd !== 'aide' && cmd !== '--help' ? 2 : 0);
}
try {
  const fn = await COMMANDES[cmd]();
  process.exitCode = await fn(parseArgs(rest));
} catch (e) {
  console.error(`❌ forge ${cmd} : ${e.message}`);
  process.exitCode = 1;
}
