// Adaptateur GitLab : l'API REST v4, sans dépendance.
// Jeton : FORGE_GITLAB_TOKEN ou GITLAB_TOKEN (droit api) ; à défaut, en CI, CI_JOB_TOKEN, en lecture seulement.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../util.mjs';

// Statut d'un job GitLab → conclusion à la façon de GitHub, celle qu'attend le dossier de preuves.
const CONCLUSIONS = { success: 'success', failed: 'failure', canceled: 'cancelled', skipped: 'skipped', manual: 'action_required' };

// Statut d'un job GitLab → l'état commun des contrôles ; les autres statuts sont en attente.
const ETATS = { success: 'succes', failed: 'echec', canceled: 'annule', skipped: 'ignore', manual: 'ignore' };
const etatControle = (j) => (j.status === 'failed' && j.allow_failure ? 'ignore' : (ETATS[j.status] ?? 'attente'));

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

const refus = (message, raison) => Object.assign(new Error(message), { raison });

export function gitlab({ env = process.env, fetchFn = globalThis.fetch, root = process.cwd() } = {}) {
  const base = urlApi(env);
  const id = () => encodeURIComponent(cheminProjet(env, root));

  function echec(method, path, res, text, data) {
    // Une page HTML à la place du JSON : le plus souvent, la protection anti-robots devant l'instance.
    // Un jeton à droits fins refusé explique pourquoi dans error_description.
    let message = text.slice(0, 200);
    if (data?.message) message = JSON.stringify(data.message);
    else if (data?.error_description) message = data.error_description;
    else if (text.trimStart().startsWith('<')) message = 'page HTML au lieu de JSON';
    const err = new Error(`GitLab ${method} ${path} : ${res.status} ${message}`);
    err.status = res.status;
    return err;
  }

  function requete(method, path, body) {
    // Un dépôt de fichier part en multipart (FormData), le reste en JSON.
    const formulaire = body instanceof FormData;
    return fetchFn(`${base}${path}`, {
      method,
      headers: { ...entetes(env), ...(body && !formulaire ? { 'content-type': 'application/json' } : {}) },
      body: formulaire ? body : body ? JSON.stringify(body) : undefined,
    });
  }

  async function api(method, path, body) {
    const res = await requete(method, path, body);
    if (res.status === 204) return null;
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw echec(method, path, res, text, null);
    }
    if (!res.ok) throw echec(method, path, res, text, data);
    return data;
  }

  /** Une réponse en texte brut, comme la trace d'un job. */
  async function texte(path) {
    const res = await requete('GET', path);
    const text = await res.text();
    if (!res.ok) throw echec('GET', path, res, text, null);
    return text;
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
  const revueNormalisee = (mr) => ({ numero: mr.iid, url: mr.web_url, cible: mr.target_branch, sha: mr.sha });
  const lireMr = (n) => api('GET', `/projects/${id()}/merge_requests/${n}`);

  async function revueDeLaBranche(branche) {
    const mrs = await api('GET', `/projects/${id()}/merge_requests?state=opened&source_branch=${encodeURIComponent(branche)}`);
    return mrs.length ? revueNormalisee(mrs[0]) : null;
  }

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
    revue: { nom: 'MR', signe: '!' },
    gabaritRevue: '.gitlab/merge_request_templates/Default.md',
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
    brancheParDefaut: async () => (await api('GET', `/projects/${id()}`)).default_branch,
    revueDeLaBranche,
    async revueCourante() {
      const branche = git(['branch', '--show-current'], root);
      const mr = await revueDeLaBranche(branche);
      if (!mr) throw new Error(`aucune merge request ouverte pour la branche ${branche}`);
      return mr.numero;
    },
    lireRevue: async (n) => revueNormalisee(await lireMr(n)),
    // Par l'API : les push options ne portent pas de description sur plusieurs lignes.
    async ouvrirRevue({ source, cible, titre, corps }) {
      const mr = await api('POST', `/projects/${id()}/merge_requests`, { source_branch: source, target_branch: cible, title: titre, description: corps });
      return revueNormalisee(mr);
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
    // Le dernier pipeline de la tête de la MR : celui de la merge request, s'il y en a aussi un de branche.
    async etatControles(n) {
      const mr = await lireMr(n);
      const { sha, cible } = revueNormalisee(mr);
      const conflit = Boolean(mr.has_conflicts);
      const pipelines = await api('GET', `/projects/${id()}/pipelines?sha=${sha}&order_by=id&sort=desc&per_page=20`);
      const pipeline = pipelines.find((p) => p.source === 'merge_request_event') ?? pipelines[0];
      if (!pipeline) return { sha, cible, conflit, enCours: false, controles: [] };
      const jobs = await paginer(`/projects/${id()}/pipelines/${pipeline.id}/jobs`);
      return {
        sha,
        cible,
        conflit,
        pipeline: pipeline.web_url,
        enCours: false,
        controles: jobs.map((j) => ({ id: j.id, nom: j.name, etat: etatControle(j), url: j.web_url })),
      };
    },
    journal: (c) => texte(`/projects/${id()}/jobs/${c.id}/trace`),
    // La fusion quand le pipeline réussit, et seulement de la version relue (sha).
    async activerFusionAuto(n) {
      const mr = await lireMr(n);
      if (mr.state === 'merged') return { etat: 'fusionnee', url: mr.web_url };
      if (mr.state !== 'opened') throw new Error(`la MR !${n} n'est pas ouverte (${mr.state})`);
      if (mr.user?.can_merge === false) throw refus(`GitLab indique que ce jeton ne peut pas fusionner la MR !${n}`, 'droits');
      try {
        const r = await api('PUT', `/projects/${id()}/merge_requests/${n}/merge`, { merge_when_pipeline_succeeds: true, auto_merge: true, sha: mr.sha });
        return { etat: r?.state === 'merged' ? 'fusionnee' : 'programmee', url: mr.web_url };
      } catch (e) {
        if (e.status === 401 || e.status === 403) throw refus(e.message, 'droits');
        throw e;
      }
    },
  };
}
