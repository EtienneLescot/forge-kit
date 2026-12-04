// La revue du changement, PR sur GitHub ou MR sur GitLab : les commandes de la skill « livrer ».
// - ouvrir      : ouvre la revue de la branche courante, avec le corps rempli depuis le modèle géré ;
// - controles   : attend la fin des contrôles de la revue, et montre le journal de ceux en échec ;
// - revue-ia    : publie la revue IA indicative en commentaire marqué ;
// - diff        : le diff de la revue, pour le relecteur ;
// - fusion-auto : en tout automatique, la revue fusionne seule quand les contrôles sont verts.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig, portes } from '../config.mjs';
import { changesTouched, readChange } from '../openspec.mjs';
import { plateforme } from '../plateforme.mjs';
import { changedFiles, git, readText, sh } from '../util.mjs';

export const MARQUEUR_REVUE_IA = 'forge:revue-ia';

// Le modèle de secours, si le projet n'a pas le fichier géré.
const GABARIT = `Intention : #

Closes #

## Ce qui change pour l'utilisateur

<!-- Trois phrases au plus, sans code. -->

Curseur :
`;

const libelle = (p, n) => `${p.revue.nom} ${p.revue.signe}${n}`;
const dormirParDefaut = (ms) => new Promise((r) => setTimeout(r, ms));

/** Remplit le modèle de la revue ; ce que le modèle ne prévoit pas est ajouté à la fin. */
export function corpsRevue(gabarit, { intention, resume, curseur }) {
  let corps = (gabarit ?? GABARIT).replace(/\r\n/g, '\n');
  const manques = [];
  const remplir = (motif, valeur) => {
    const avant = corps;
    corps = corps.replace(motif, () => valeur);
    if (corps === avant) manques.push(valeur);
  };
  remplir(/^Intention[ \t]*:[ \t]*#?[ \t]*$/m, `Intention : #${intention}`);
  remplir(/^Closes[ \t]*#?[ \t]*$/m, `Closes #${intention}`);
  // Le résumé prend la place de la consigne placée sous « Ce qui change » ; à défaut, de la première consigne.
  const avant = corps;
  corps = corps.replace(/(^##[^\n]*Ce qui change[^\n]*\n\s*)<!--[\s\S]*?-->/m, (_, titre) => `${titre}${resume.trim()}`);
  if (corps === avant) remplir(/<!--[\s\S]*?-->/, resume.trim());
  remplir(/^Curseur[ \t]*:[ \t]*$/m, `Curseur : ${curseur}`);
  // Les autres consignes du modèle n'ont plus lieu d'être dans une revue remplie.
  corps = corps.replace(/\n*<!--[\s\S]*?-->\n*/g, '\n\n').replace(/^\n+/, '');
  return `${[corps.trimEnd(), ...manques].join('\n\n')}\n`;
}

/** Les intentions figées des changements touchés par la branche : { numero, titre }. */
function intentionsFigees(root, base) {
  let fichiers;
  try {
    fichiers = changedFiles(base, 'HEAD', root);
  } catch {
    return [];
  }
  return changesTouched(fichiers)
    .map((rel) => readChange(root, rel).intention?.data)
    .filter((d) => d?.numero);
}

/** Le numéro de l'intention, lu dans l'intention figée du changement de la branche. */
export function intentionDuChangement(root, base) {
  return intentionsFigees(root, base)[0]?.numero ?? null;
}

/** Le numéro de l'intention dans le nom de la branche que crée « démarrer » : intention-<n>-<nom>. */
export function intentionDeLaBranche(branche) {
  return /^intention-(\d+)(?:-|$)/.exec(branche ?? '')?.[1] ?? null;
}

/** Le titre de la revue tiré de celui de l'issue : sans le préfixe « Intention : » du formulaire, avec une majuscule. */
export function titreDepuisIntention(titre) {
  const t = String(titre ?? '')
    .replace(/^\s*intention\s*:\s*/i, '')
    .trim();
  return t ? t[0].toUpperCase() + t.slice(1) : null;
}

/**
 * Le titre de la revue : --titre s'il est donné ; sinon celui de l'issue de l'intention, lu sur la plateforme,
 * ou à défaut dans l'intention figée ; en dernier recours, le sujet du premier commit de la branche.
 * Le premier commit n'est pas un bon titre quand il monte la version du kit, d'où l'issue d'abord.
 */
export async function titreRevue({ opts, p, root, base, intention }) {
  if (typeof opts.titre === 'string' && opts.titre.trim()) return opts.titre;
  try {
    const t = titreDepuisIntention((await p.lireIssue(intention)).titre);
    if (t) return t;
  } catch (e) {
    console.log(`⚠️ Titre de l'intention #${intention} illisible sur la plateforme (${e.message.split('\n')[0]}).`);
  }
  const figee = intentionsFigees(root, base).find((d) => String(d.numero) === String(intention));
  const t = titreDepuisIntention(figee?.titre);
  if (t) return t;
  return git(['log', '--reverse', '--format=%s', `${base}..HEAD`], root).split('\n')[0] || null;
}

function lireFichier(chemin, root) {
  return chemin === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(root, chemin), 'utf8');
}

/**
 * La fin lisible d'un journal de job : sans couleurs, sans horodatage, sans marques de section.
 * GitHub préfixe chaque ligne de son horodatage ; GitLab, de son horodatage et du flux (« 00O », « 01E+ »).
 */
export function finDuJournal(texte, lignes = 80) {
  const propres = texte
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) =>
      l
        .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
        .replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z(?: [0-9a-f]{2}[OE]\+?)? ?/, '')
        .replace(/section_(?:start|end):\d+:[\w.-]+(?:\[[^\]]*\])?\r?/g, '')
        .split('\r')
        .filter(Boolean)
        .at(-1) ?? '',
    )
    .filter((l) => l.trim());
  return propres.slice(-lignes).join('\n');
}

/** Où en sont les contrôles : terminés quand il y en a, qu'aucun n'attend et que la CI n'en ajoute plus. */
export function bilanControles({ controles, enCours }) {
  const enAttente = controles.filter((c) => c.etat === 'attente');
  return {
    total: controles.length,
    finis: controles.length - enAttente.length,
    reussis: controles.filter((c) => c.etat === 'succes').length,
    echecs: controles.filter((c) => c.etat === 'echec' || c.etat === 'annule'),
    enAttente,
    termine: controles.length > 0 && !enCours && enAttente.length === 0,
  };
}

async function numeroRevue(opts, p) {
  return Number(opts.revue ?? (await p.revueCourante()));
}

export async function ouvrir(opts, { p, root = process.cwd() } = {}) {
  if (typeof opts.resume !== 'string') throw new Error('Usage : forge ouvrir --resume <fichier> [--intention N] [--titre "…"] [--cible branche]');
  p ??= await plateforme();
  const cfg = loadConfig(root);
  const branche = git(['branch', '--show-current'], root);
  if (!branche) throw new Error('HEAD est détachée : la revue part d’une branche de travail.');
  const cible = opts.cible ?? (await p.brancheParDefaut());
  if (branche === cible) throw new Error(`la branche courante est ${cible} : la revue part d’une branche de travail.`);

  const existante = await p.revueDeLaBranche(branche);
  if (existante) {
    console.log(`✅ ${libelle(p, existante.numero)} déjà ouverte pour la branche ${branche} : ${existante.url}`);
    return 0;
  }

  let amont = null;
  try {
    amont = git(['rev-parse', '@{u}'], root);
  } catch {
    // pas de branche amont : la branche n'a jamais été poussée
  }
  if (!amont) throw new Error('la branche n’est pas poussée : git push -u origin HEAD');
  if (amont !== git(['rev-parse', 'HEAD'], root)) throw new Error('la branche a des commits non poussés : git push');

  const base = `origin/${cible}`;
  const intention = opts.intention ?? intentionDuChangement(root, base) ?? intentionDeLaBranche(branche);
  if (!intention) throw new Error('aucune intention figée dans le changement de la branche, ni dans son nom (intention-<n>-…) : précisez --intention <numéro>');
  const resume = lireFichier(opts.resume, root).trim();
  if (!resume) throw new Error(`le résumé ${opts.resume} est vide`);
  if (!git(['log', '--format=%H', `${base}..HEAD`], root)) throw new Error(`aucun commit entre ${base} et la branche`);
  const titre = await titreRevue({ opts, p, root, base, intention });

  const corps = corpsRevue(readText(root, p.gabaritRevue), { intention, resume, curseur: cfg.curseur });
  const revue = await p.ouvrirRevue({ source: branche, cible, titre, corps });
  console.log(`✅ ${libelle(p, revue.numero)} ouverte : ${revue.url}`);
  return 0;
}

/** Le dernier commit poussé de la branche courante, ou null. */
function shaPousse(root) {
  try {
    return git(['rev-parse', '@{u}'], root);
  } catch {
    return null;
  }
}

export async function controles(opts, { p, root = process.cwd(), dormir = dormirParDefaut, maintenant = Date.now } = {}) {
  p ??= await plateforme();
  const n = await numeroRevue(opts, p);
  const nom = libelle(p, n);
  // Juste après un push, la revue porte encore un moment l'ancienne version, et ses contrôles :
  // on attend qu'elle ait la version poussée.
  const version = opts.sha ?? (opts.revue ? null : shaPousse(root));
  const intervalle = Number(opts.intervalle ?? 15) * 1000;
  const delai = Number(opts.delai ?? 30) * 60_000;
  const lignes = Number(opts.lignes ?? 80);
  // Sans aucun contrôle au bout de cinq minutes, la CI ne démarrera sans doute pas.
  const delaiPremier = Math.min(delai, 5 * 60_000);
  const debut = maintenant();
  let dernier = '';
  let erreurs = 0;

  for (;;) {
    let etat;
    try {
      etat = await p.etatControles(n);
      erreurs = 0;
    } catch (e) {
      // Une erreur passagère de l'API n'interrompt pas l'attente ; trois de suite, si.
      if (++erreurs >= 3) throw e;
      console.log(`⚠️ ${e.message.split('\n')[0]} : nouvel essai dans ${intervalle / 1000} s`);
      await dormir(intervalle);
      continue;
    }
    const aJour = !version || etat.sha === version;
    const b = bilanControles(aJour ? etat : { controles: [], enCours: true });
    let avancement = b.total ? `${b.finis}/${b.total} contrôles terminés` : 'en attente du premier contrôle';
    if (!aJour) avancement = `en attente de la version poussée (${version.slice(0, 7)})`;
    if (avancement !== dernier) console.log(`⏳ ${nom} : ${avancement}`);
    dernier = avancement;

    if (b.echecs.length && (!opts.tout || b.termine)) {
      console.log(`\n❌ ${nom} : ${b.echecs.length} contrôle(s) en échec.`);
      for (const c of b.echecs) {
        console.log(`\n── ${c.nom} (${c.etat === 'annule' ? 'annulé' : 'échec'}) ── ${c.url ?? ''}`);
        try {
          const journal = await p.journal(c);
          console.log(journal ? finDuJournal(journal, lignes) : '(pas de journal ici : ouvrez le lien)');
        } catch (e) {
          console.log(`(journal illisible : ${e.message.split('\n')[0]})`);
        }
      }
      return 1;
    }
    // En conflit, la revue ne fusionnera pas, et GitHub ne lance même pas la CI : inutile d'attendre.
    if (aJour && etat.conflit && !b.enAttente.length && !etat.enCours) {
      console.log(`❌ ${nom} est en conflit avec sa branche cible : ni la CI ne peut la valider, ni la plateforme la fusionner.`);
      console.log(`   Mets la branche à jour (git merge origin/${etat.cible ?? '<cible>'}), résous les conflits, pousse, puis relance forge controles.`);
      return 1;
    }
    if (b.termine && !b.reussis) {
      console.log(`❌ ${nom} : aucun contrôle n'a vraiment tourné (${b.total} ignoré(s)). La CI est-elle en place pour les revues ?`);
      return 1;
    }
    if (b.termine) {
      const verts = b.total === 1 ? 'son contrôle est vert' : `les ${b.total} contrôles sont verts`;
      console.log(`✅ ${nom} : ${verts}${etat.pipeline ? ` (${etat.pipeline})` : ''}.`);
      return 0;
    }
    const ecoule = maintenant() - debut;
    if (!aJour && ecoule >= delaiPremier) {
      console.log(`❌ ${nom} porte toujours ${etat.sha?.slice(0, 7)}, pas la version poussée ${version.slice(0, 7)} : la branche poussée est-elle celle de la revue ?`);
      return 1;
    }
    if (!b.total && ecoule >= delaiPremier) {
      console.log(`❌ ${nom} : aucun contrôle n'a démarré en ${Math.round(ecoule / 60_000)} min. La CI est-elle en place pour les revues ?`);
      return 1;
    }
    if (ecoule >= delai) {
      console.log(`❌ ${nom} : délai dépassé, encore en cours : ${b.enAttente.map((c) => c.nom).join(', ') || 'des workflows'}.`);
      return 1;
    }
    await dormir(intervalle);
  }
}

export async function revueIa(opts, { p, root = process.cwd() } = {}) {
  const fichier = opts._[0];
  if (!fichier) throw new Error('Usage : forge revue-ia <fichier du retour> [--revue N]');
  const retour = lireFichier(fichier, root)
    .replace(new RegExp(`^\\s*<!--\\s*${MARQUEUR_REVUE_IA}\\s*-->\\s*`), '')
    .trim();
  if (!retour) throw new Error(`le retour ${fichier} est vide`);
  p ??= await plateforme();
  const n = await numeroRevue(opts, p);
  await p.commenter({ type: 'revue', numero: n }, MARQUEUR_REVUE_IA, `### Revue IA indicative\n\n${retour}`);
  console.log(`✅ Revue IA publiée sur ${libelle(p, n)}.`);
  return 0;
}

/** Le diff de la branche courante depuis la branche cible de la revue. */
export async function texteDiff(opts, { p, root = process.cwd() } = {}) {
  let cible = opts.cible;
  if (!cible) {
    p ??= await plateforme();
    const revue = opts.revue ? await p.lireRevue(opts.revue) : await p.revueDeLaBranche(git(['branch', '--show-current'], root));
    cible = revue?.cible ?? (await p.brancheParDefaut());
  }
  try {
    git(['fetch', '-q', 'origin', cible], root);
  } catch {
    // hors ligne : la dernière copie de la branche cible fait l'affaire
  }
  return sh('git', ['diff', `origin/${cible}...HEAD`], { cwd: root, maxBuffer: 256 * 1024 * 1024 });
}

export async function diff(opts, deps) {
  process.stdout.write(`${await texteDiff(opts, deps)}\n`);
  return 0;
}

export async function fusionAuto(opts, { p, root = process.cwd() } = {}) {
  const cfg = loadConfig(root);
  if (portes(cfg.curseur).decisionFusion) {
    console.log(`❌ Curseur « ${cfg.curseur} » : la fusion revient à l'opérateur. forge fusion-auto ne sert qu'en tout automatique.`);
    return 1;
  }
  p ??= await plateforme();
  const n = await numeroRevue(opts, p);
  const nom = libelle(p, n);
  try {
    const r = await p.activerFusionAuto(n);
    if (r.etat === 'fusionnee') console.log(`✅ ${nom} fusionnée : ses contrôles étaient déjà verts. ${r.url}`);
    else console.log(`✅ Fusion automatique activée : ${nom} fusionnera seule quand ses contrôles seront verts. ${r.url}`);
    return 0;
  } catch (e) {
    if (e.raison === 'droits') {
      console.log(`❌ Fusion automatique non activée : le jeton n'a pas le droit de fusionner ${nom}.`);
      console.log(`   ${e.message}`);
      console.log("   À l'opérateur : la revue reste ouverte. Fusionnez-la vous-même quand les contrôles sont verts, ou donnez au jeton le droit de fusionner sur la branche cible.");
      return 1;
    }
    if (e.raison === 'reglage') {
      console.log(`❌ Fusion automatique non activée sur ${nom} : ${e.message}.`);
      return 1;
    }
    throw e;
  }
}
