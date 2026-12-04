// Adaptateur GitHub : l'API REST, par lib/github.mjs.
import { readFileSync } from 'node:fs';
import { api, ensureLabel, findComment, paginate, repoSlug, setLabels, upsertComment } from '../github.mjs';
import { sh } from '../util.mjs';

// Les auteurs dont une intention peut passer en « prête » sans validation, en tout automatique.
const FIABLES = ['OWNER', 'MEMBER', 'COLLABORATOR'];

function evenement() {
  return process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
}

function issueNormalisee(repo, i) {
  return {
    numero: i.number,
    titre: i.title,
    corps: i.body ?? '',
    etiquettes: (i.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name)),
    majLe: i.updated_at,
    fiable: FIABLES.includes(i.author_association),
    url: i.html_url ?? `https://github.com/${repo}/issues/${i.number}`,
  };
}

export function github() {
  return {
    nom: 'github',
    projet: repoSlug,
    async lireIssue(n) {
      const repo = repoSlug();
      return issueNormalisee(repo, await api('GET', `/repos/${repo}/issues/${n}`));
    },
    issueDeLEvenement() {
      const e = evenement();
      return e.issue ? issueNormalisee(repoSlug(), e.issue) : null;
    },
    assurerEtiquette: (nom, couleur, description) => ensureLabel(repoSlug(), nom, couleur, description),
    changerEtiquettes: (n, { ajouter = [], retirer = [] }) => setLabels(repoSlug(), n, { add: ajouter, remove: retirer }),
    commenter: (cible, marqueur, corps) => upsertComment(repoSlug(), cible.numero, marqueur, corps),
    async trouverCommentaire(cible, marqueur) {
      const c = await findComment(repoSlug(), cible.numero, marqueur);
      return c ? { corps: c.body } : null;
    },
    utilisateur: async () => `@${(await api('GET', '/user')).login}`,
    revueCourante: async () => Number(sh('gh', ['pr', 'view', '--json', 'number', '--jq', '.number'])),
    contexte() {
      const e = evenement();
      return {
        revue: e.pull_request?.number ?? null,
        sha: e.pull_request?.head?.sha ?? process.env.GITHUB_SHA ?? null,
        run: process.env.GITHUB_RUN_ID ?? null,
      };
    },
    async controles(sha) {
      return (await paginate(`/repos/${repoSlug()}/commits/${sha}/check-runs`)).map((c) => ({ nom: c.name, conclusion: c.conclusion, url: c.html_url }));
    },
    async artefacts(run) {
      const repo = repoSlug();
      return (await paginate(`/repos/${repo}/actions/runs/${run}/artifacts`)).map((a) => ({
        nom: a.name,
        url: `https://github.com/${repo}/actions/runs/${run}/artifacts/${a.id}`,
      }));
    },
  };
}
