// Client minimal de l'API GitHub, sans dépendance.
// Chaque appel accepte, en dernier argument, { env, fetchFn } : les tests y passent une API simulée.
import { sh } from './util.mjs';

function token(env = process.env) {
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  if (env.GH_TOKEN) return env.GH_TOKEN;
  return sh('gh', ['auth', 'token']);
}

export function repoSlug(env = process.env) {
  if (env.GITHUB_REPOSITORY) return env.GITHUB_REPOSITORY;
  return sh('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
}

function requete(method, path, body, { env = process.env, fetchFn = globalThis.fetch } = {}) {
  const url = path.startsWith('http') ? path : `https://api.github.com${path}`;
  return fetchFn(url, {
    method,
    headers: {
      authorization: `Bearer ${token(env)}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function api(method, path, body, o) {
  const res = await requete(method, path, body, o);
  if (res.status === 204) return null;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(`GitHub ${method} ${path} : ${res.status} ${data?.message ?? text}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Une réponse en texte brut, comme le journal d'un job. */
export async function texte(path, o) {
  const res = await requete('GET', path, undefined, o);
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`GitHub GET ${path} : ${res.status} ${text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return text;
}

export async function paginate(path, o) {
  const out = [];
  for (let page = 1; page < 50; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const data = await api('GET', `${path}${sep}per_page=100&page=${page}`, undefined, o);
    const items = Array.isArray(data) ? data : (data.workflow_runs ?? data.jobs ?? data.artifacts ?? data.check_runs ?? []);
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/** Crée ou met à jour le commentaire marqué d'une issue ou d'une PR. */
export async function upsertComment(repo, number, marker, body, o) {
  const full = `<!-- ${marker} -->\n${body}`;
  const comments = await paginate(`/repos/${repo}/issues/${number}/comments`, o);
  const existing = comments.find((c) => c.body?.startsWith(`<!-- ${marker} -->`));
  if (existing) return api('PATCH', `/repos/${repo}/issues/comments/${existing.id}`, { body: full }, o);
  return api('POST', `/repos/${repo}/issues/${number}/comments`, { body: full }, o);
}

export async function findComment(repo, number, marker, o) {
  const comments = await paginate(`/repos/${repo}/issues/${number}/comments`, o);
  return comments.find((c) => c.body?.startsWith(`<!-- ${marker} -->`)) ?? null;
}

export async function ensureLabel(repo, name, color, description, o) {
  try {
    await api('GET', `/repos/${repo}/labels/${encodeURIComponent(name)}`, undefined, o);
  } catch (e) {
    if (e.status !== 404) throw e;
    await api('POST', `/repos/${repo}/labels`, { name, color, description }, o);
  }
}

export async function setLabels(repo, number, { add = [], remove = [] }, o) {
  const issue = await api('GET', `/repos/${repo}/issues/${number}`, undefined, o);
  const current = issue.labels.map((l) => l.name);
  for (const name of remove) {
    if (current.includes(name)) await api('DELETE', `/repos/${repo}/issues/${number}/labels/${encodeURIComponent(name)}`, undefined, o);
  }
  const toAdd = add.filter((n) => !current.includes(n));
  if (toAdd.length) await api('POST', `/repos/${repo}/issues/${number}/labels`, { labels: toAdd }, o);
}
