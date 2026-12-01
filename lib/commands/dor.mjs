// Definition of Ready sur l'issue d'intention.
import { readFileSync } from 'node:fs';
import { loadConfig } from '../config.mjs';
import { definitionOfReady } from '../intention.mjs';
import { api, ensureLabel, repoSlug, setLabels, upsertComment } from '../github.mjs';
import { fileAt } from '../util.mjs';

const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];

export const LABELS = {
  intention: ['intention', '1d76db', 'Une intention, au format du contrat de contenu'],
  prete: ['prête', '0e8a16', 'Definition of Ready verte et intention validée : prête pour le build'],
  aValider: ['à-valider', 'fbca04', "Definition of Ready verte, en attente de la validation de l'opérateur"],
  incomplete: ['incomplète', 'd93f0b', 'La Definition of Ready liste ce qui manque'],
};

function curseurParDefaut() {
  // Le curseur de la branche par défaut fait foi, pas celui d'une branche de travail.
  const text = fileAt('origin/HEAD', 'forge.config.json') ?? fileAt('HEAD', 'forge.config.json');
  return loadConfig(process.cwd(), text ?? '{}').curseur;
}

export async function run(opts) {
  const repo = repoSlug();
  let issue;
  if (opts.issue) issue = await api('GET', `/repos/${repo}/issues/${opts.issue}`);
  else issue = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).issue;

  const labels = issue.labels.map((l) => l.name);
  if (!labels.includes('intention')) {
    console.log(`Issue #${issue.number} : pas une intention, rien à vérifier.`);
    return 0;
  }
  const dor = definitionOfReady(issue.body);
  const curseur = opts.curseur ?? curseurParDefaut();
  const fiable = TRUSTED.includes(issue.author_association);

  if (opts['dry-run']) {
    console.log(JSON.stringify({ number: issue.number, curseur, fiable, ...dor }, null, 2));
    return dor.ok ? 0 : 1;
  }

  for (const [name, color, desc] of Object.values(LABELS)) await ensureLabel(repo, name, color, desc);

  if (!dor.ok) {
    await setLabels(repo, issue.number, { add: ['incomplète'], remove: ['prête', 'à-valider'] });
    const liste = dor.manques.map((m) => `- ${m}`).join('\n');
    await upsertComment(
      repo,
      issue.number,
      'forge:dor',
      `### Definition of Ready : incomplète\n\nL'intention ne peut pas passer au build. Ce qui manque :\n\n${liste}\n\nModifiez l'issue : le contrôle repasse à chaque modification.`,
    );
    console.log(`❌ Intention #${issue.number} incomplète :\n${liste}`);
    return 0;
  }

  const auto = curseur === 'tout-automatique' && fiable;
  const dejaValidee = labels.includes('prête');
  if (auto || dejaValidee) {
    await setLabels(repo, issue.number, { add: ['prête'], remove: ['incomplète', 'à-valider'] });
  } else {
    await setLabels(repo, issue.number, { add: ['à-valider'], remove: ['incomplète'] });
  }
  const suite = auto
    ? "Curseur **tout automatique** : l'intention passe directement en « prête ». L'opérateur peut lancer le build."
    : dejaValidee
      ? "L'opérateur a validé l'intention : elle est « prête » pour le build."
      : fiable
        ? "Curseur **jalons** : l'opérateur valide l'intention en ajoutant l'étiquette « prête »."
        : "L'intention vient d'une personne extérieure au projet : un mainteneur la valide en ajoutant l'étiquette « prête ».";
  await upsertComment(repo, issue.number, 'forge:dor', `### Definition of Ready : complète\n\n${suite}`);
  console.log(`✅ Intention #${issue.number} complète (${curseur}).`);
  return 0;
}
