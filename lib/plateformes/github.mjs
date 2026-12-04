// Adaptateur GitHub : l'API REST, par lib/github.mjs.
import { readFileSync } from 'node:fs';
import { api, ensureLabel, findComment, paginate, repoSlug, setLabels, texte, upsertComment } from '../github.mjs';
import { git } from '../util.mjs';

// Les auteurs dont une intention peut passer en « prête » sans validation, en tout automatique.
const FIABLES = ['OWNER', 'MEMBER', 'COLLABORATOR'];

// La fusion automatique, par squash comme l'exige le ruleset, et seulement de la version relue.
const FUSION_AUTO = `mutation($id: ID!, $sha: GitObjectID) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH, expectedHeadOid: $sha }) { clientMutationId }
}`;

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

const revueNormalisee = (pr) => ({ numero: pr.number, url: pr.html_url, cible: pr.base.ref, sha: pr.head.sha });

// Un check run → l'état commun des contrôles : attente, succes, echec, annule ou ignore.
function etatControle(c) {
  if (c.status !== 'completed') return 'attente';
  if (c.conclusion === 'success') return 'succes';
  if (c.conclusion === 'neutral' || c.conclusion === 'skipped') return 'ignore';
  if (c.conclusion === 'cancelled') return 'annule';
  return 'echec';
}

const refus = (message, raison) => Object.assign(new Error(message), { raison });

export function github({ env = process.env, fetchFn = globalThis.fetch, root = process.cwd() } = {}) {
  const o = { env, fetchFn };
  let slug;
  const repo = () => (slug ??= repoSlug(env));

  function evenement() {
    return env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {};
  }

  async function revueDeLaBranche(branche) {
    const proprietaire = repo().split('/')[0];
    const prs = await api('GET', `/repos/${repo()}/pulls?state=open&head=${encodeURIComponent(`${proprietaire}:${branche}`)}`, undefined, o);
    return prs.length ? revueNormalisee(prs[0]) : null;
  }

  async function fusionnerMaintenant(n, sha) {
    try {
      await api('PUT', `/repos/${repo()}/pulls/${n}/merge`, { merge_method: 'squash', sha }, o);
    } catch (e) {
      if (e.status === 403) throw refus(e.message, 'droits');
      throw e;
    }
  }

  return {
    nom: 'github',
    revue: { nom: 'PR', signe: '#' },
    gabaritRevue: '.github/pull_request_template.md',
    projet: repo,
    async lireIssue(n) {
      return issueNormalisee(repo(), await api('GET', `/repos/${repo()}/issues/${n}`, undefined, o));
    },
    issueDeLEvenement() {
      const e = evenement();
      return e.issue ? issueNormalisee(repo(), e.issue) : null;
    },
    assurerEtiquette: (nom, couleur, description) => ensureLabel(repo(), nom, couleur, description, o),
    changerEtiquettes: (n, { ajouter = [], retirer = [] }) => setLabels(repo(), n, { add: ajouter, remove: retirer }, o),
    commenter: (cible, marqueur, corps) => upsertComment(repo(), cible.numero, marqueur, corps, o),
    async trouverCommentaire(cible, marqueur) {
      const c = await findComment(repo(), cible.numero, marqueur, o);
      return c ? { corps: c.body } : null;
    },
    utilisateur: async () => `@${(await api('GET', '/user', undefined, o)).login}`,
    brancheParDefaut: async () => (await api('GET', `/repos/${repo()}`, undefined, o)).default_branch,
    revueDeLaBranche,
    async revueCourante() {
      const branche = git(['branch', '--show-current'], root);
      const pr = await revueDeLaBranche(branche);
      if (!pr) throw new Error(`aucune pull request ouverte pour la branche ${branche}`);
      return pr.numero;
    },
    lireRevue: async (n) => revueNormalisee(await api('GET', `/repos/${repo()}/pulls/${n}`, undefined, o)),
    async ouvrirRevue({ source, cible, titre, corps }) {
      const pr = await api('POST', `/repos/${repo()}/pulls`, { title: titre, head: source, base: cible, body: corps }, o);
      return revueNormalisee(pr);
    },
    contexte() {
      const e = evenement();
      return {
        revue: e.pull_request?.number ?? null,
        sha: e.pull_request?.head?.sha ?? env.GITHUB_SHA ?? null,
        run: env.GITHUB_RUN_ID ?? null,
      };
    },
    async controles(sha) {
      return (await paginate(`/repos/${repo()}/commits/${sha}/check-runs`, o)).map((c) => ({ nom: c.name, conclusion: c.conclusion, url: c.html_url }));
    },
    // Les check runs de la tête de la PR. Un job qui attend un autre (needs) n'a pas encore de check run :
    // tant qu'un workflow du commit tourne, la liste peut encore s'allonger.
    // Une PR en conflit ne déclenche pas les workflows pull_request.
    async etatControles(n) {
      const pr = await api('GET', `/repos/${repo()}/pulls/${n}`, undefined, o);
      const { sha, cible } = revueNormalisee(pr);
      const checks = await paginate(`/repos/${repo()}/commits/${sha}/check-runs`, o);
      const runs = await paginate(`/repos/${repo()}/actions/runs?head_sha=${sha}`, o);
      return {
        sha,
        cible,
        conflit: pr.mergeable_state === 'dirty',
        enCours: runs.some((r) => r.status !== 'completed'),
        controles: checks.map((c) => ({ id: c.id, nom: c.name, etat: etatControle(c), url: c.html_url, actions: c.app?.slug === 'github-actions' })),
      };
    },
    // Le check run d'un job GitHub Actions porte l'identifiant du job ; les autres n'ont pas de journal ici.
    journal: (c) => (c.actions ? texte(`/repos/${repo()}/actions/jobs/${c.id}/logs`, o) : null),
    async activerFusionAuto(n) {
      const pr = await api('GET', `/repos/${repo()}/pulls/${n}`, undefined, o);
      if (pr.merged) return { etat: 'fusionnee', url: pr.html_url };
      if (pr.state !== 'open') throw new Error(`la PR #${n} est fermée`);
      const r = await api('POST', '/graphql', { query: FUSION_AUTO, variables: { id: pr.node_id, sha: pr.head.sha } }, o);
      const erreur = r?.errors?.[0];
      if (!erreur) return { etat: 'programmee', url: pr.html_url };
      // Les contrôles sont déjà verts : GitHub refuse la fusion automatique, on fusionne tout de suite.
      if (/clean status/i.test(erreur.message)) {
        await fusionnerMaintenant(n, pr.head.sha);
        return { etat: 'fusionnee', url: pr.html_url };
      }
      if (/auto.?merge is not allowed/i.test(erreur.message)) {
        throw refus("la fusion automatique n'est pas autorisée sur le dépôt (Settings › General › Allow auto-merge)", 'reglage');
      }
      if (erreur.type === 'FORBIDDEN' || /permission|not accessible/i.test(erreur.message)) throw refus(erreur.message, 'droits');
      throw new Error(`GitHub refuse la fusion automatique de la PR #${n} : ${erreur.message}`);
    },
    async artefacts(run) {
      return (await paginate(`/repos/${repo()}/actions/runs/${run}/artifacts`, o)).map((a) => ({
        nom: a.name,
        url: `https://github.com/${repo()}/actions/runs/${run}/artifacts/${a.id}`,
      }));
    },
  };
}
