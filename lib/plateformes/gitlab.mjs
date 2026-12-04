// Adaptateur GitLab : l'API REST v4, sans dépendance.
// Jeton : FORGE_GITLAB_TOKEN ou GITLAB_TOKEN (droit api) ; à défaut, en CI, CI_JOB_TOKEN, en lecture seulement.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../util.mjs';

// Statut d'un job GitLab → conclusion à la façon de GitHub, celle qu'attend le dossier de preuves.
const CONCLUSIONS = { success: 'success', failed: 'failure', canceled: 'cancelled', skipped: 'skipped', manual: 'action_required' };

export function urlApi(env = process.env) {
  if (env.CI_API_V4_URL) return env.CI_API_V4_URL;
  return `${(env.FORGE_GITLAB_URL ?? 'https://gitlab.com').replace(/\/$/, '')}/api/v4`;
}

/** Le chemin du projet (groupe/sous-groupe/projet), en CI ou d'après l'adresse de origin. */
export function cheminProjet(env = process.env, root = process.cwd()) {
  if (env.CI_PROJECT_PATH) return env.CI_PROJECT_PATH;
  const url = git(['remote', 'get-url', 'origin'], root).trim();
  const m = /^(?:https?:\/\/[^/]+\/|ssh:\/\/[^/]+\/|[^@]+@[^:]+:)(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) throw new Error(`origin n'a pas une adresse GitLab reconnaissable : ${url}`);
  return m[1];
}

function entetes(env) {
  const jeton = env.FORGE_GITLAB_TOKEN ?? env.GITLAB_TOKEN;
  if (jeton) return { 'private-token': jeton };
  if (env.CI_JOB_TOKEN) return { 'job-token': env.CI_JOB_TOKEN };
  throw new Error('GitLab : définissez GITLAB_TOKEN (jeton avec le droit api), ou FORGE_GITLAB_TOKEN dans les variables de CI.');
}

export function gitlab({ env = process.env, fetchFn = globalThis.fetch, root = process.cwd() } = {}) {
  const base = urlApi(env);
  const id = () => encodeURIComponent(cheminProjet(env, root));

  async function api(method, path, body) {
    const formulaire = body instanceof FormData;
    const res = await fetchFn(`${base}${path}`, {
      method,
      headers: { ...entetes(env), ...(body && !formulaire ? { 'content-type': 'application/json' } : {}) },
      body: formulaire ? body : body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null;
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const message = data?.message ? JSON.stringify(data.message) : text;
      const err = new Error(`GitLab ${method} ${path} : ${res.status} ${message}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function paginer(path) {
    const out = [];
    for (let page = 1; page < 50; page++) {
      const sep = path.includes('?') ? '&' : '?';
      const items = await api('GET', `${path}${sep}per_page=100&page=${page}`);
      out.push(...items);
      if (items.length < 100) break;
    }
    return out;
  }

  const notes = (cible) => `/projects/${id()}/${cible.type === 'revue' ? 'merge_requests' : 'issues'}/${cible.numero}/notes`;
  const trouverNote = async (cible, marqueur) =>
    (await paginer(notes(cible))).find((n) => n.body?.startsWith(`<!-- ${marqueur} -->`)) ?? null;

  // Fiable : membre du projet avec au moins le rôle Developer (30).
  async function fiable(auteur) {
    try {
      return (await api('GET', `/projects/${id()}/members/all/${auteur}`)).access_level >= 30;
    } catch (e) {
      if (e.status === 404) return false;
      throw e;
    }
  }

  return {
    nom: 'gitlab',
    projet: () => cheminProjet(env, root),
    async lireIssue(n) {
      const i = await api('GET', `/projects/${id()}/issues/${n}`);
      return {
        numero: i.iid,
        titre: i.title,
        corps: i.description ?? '',
        etiquettes: i.labels ?? [],
        majLe: i.updated_at,
        fiable: await fiable(i.author.id),
        url: i.web_url,
      };
    },
    // La CI de GitLab ne se déclenche pas sur une issue : la Definition of Ready se lance avec --issue.
    issueDeLEvenement: () => null,
    async assurerEtiquette(nom, couleur, description) {
      try {
        await api('GET', `/projects/${id()}/labels/${encodeURIComponent(nom)}`);
      } catch (e) {
        if (e.status !== 404) throw e;
        await api('POST', `/projects/${id()}/labels`, { name: nom, color: `#${couleur}`, description });
      }
    },
    async changerEtiquettes(n, { ajouter = [], retirer = [] }) {
      const corps = {};
      if (ajouter.length) corps.add_labels = ajouter.join(',');
      if (retirer.length) corps.remove_labels = retirer.join(',');
      if (Object.keys(corps).length) await api('PUT', `/projects/${id()}/issues/${n}`, corps);
    },
    async commenter(cible, marqueur, corps) {
      const complet = `<!-- ${marqueur} -->\n${corps}`;
      const note = await trouverNote(cible, marqueur);
      if (note) return api('PUT', `${notes(cible)}/${note.id}`, { body: complet });
      return api('POST', notes(cible), { body: complet });
    },
    async trouverCommentaire(cible, marqueur) {
      const note = await trouverNote(cible, marqueur);
      return note ? { corps: note.body } : null;
    },
    utilisateur: async () => `@${(await api('GET', '/user')).username}`,
    async revueCourante() {
      const branche = git(['branch', '--show-current'], root);
      const mrs = await api('GET', `/projects/${id()}/merge_requests?state=opened&source_branch=${encodeURIComponent(branche)}`);
      if (!mrs.length) throw new Error(`aucune merge request ouverte pour la branche ${branche}`);
      return mrs[0].iid;
    },
    contexte: () => ({
      revue: env.CI_MERGE_REQUEST_IID ? Number(env.CI_MERGE_REQUEST_IID) : null,
      sha: env.CI_COMMIT_SHA ?? null,
      run: env.CI_PIPELINE_ID ?? null,
    }),
    async controles(sha, run) {
      let pipeline = run;
      if (!pipeline && sha) pipeline = (await api('GET', `/projects/${id()}/pipelines?sha=${sha}&per_page=1`))[0]?.id;
      if (!pipeline) return [];
      return (await paginer(`/projects/${id()}/pipelines/${pipeline}/jobs`)).map((j) => ({
        nom: j.name,
        conclusion: CONCLUSIONS[j.status] ?? j.status,
        url: j.web_url,
      }));
    },
    // Les preuves des E2E : le dossier preuves/ laissé par le job preview:e2e, que le job du dossier
    // reçoit avec les artefacts des étapes précédentes. Chaque fichier est déposé sur le projet :
    // la note de la MR l'affiche en place, image ou lecteur vidéo. Le dépôt demande un jeton personnel.
    async artefacts() {
      const dossier = join(root, env.FORGE_PREUVES ?? 'preuves');
      if (!existsSync(dossier)) return [];
      const out = [];
      for (const nom of readdirSync(dossier).filter((f) => /\.(webm|png)$/.test(f)).sort()) {
        const form = new FormData();
        const type = nom.endsWith('.png') ? 'image/png' : 'video/webm';
        form.append('file', new Blob([readFileSync(join(dossier, nom))], { type }), nom);
        const depot = await api('POST', `/projects/${id()}/uploads`, form);
        out.push({ nom, url: depot.url, integre: true });
      }
      return out;
    },
  };
}
