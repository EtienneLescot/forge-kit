// Client minimal de l'API GitHub, sans dépendance.
import { sh } from './util.mjs';

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  return sh('gh', ['auth', 'token']);
}

export function repoSlug() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  return sh('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
}

export async function api(method, path, body) {
  const url = path.startsWith('http') ? path : `https://api.github.com${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${token()}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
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

export async function paginate(path) {
  const out = [];
  for (let page = 1; page < 50; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const data = await api('GET', `${path}${sep}per_page=100&page=${page}`);
    const items = Array.isArray(data) ? data : (data.workflow_runs ?? data.jobs ?? data.artifacts ?? data.check_runs ?? []);
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/** Crée ou met à jour le commentaire marqué d'une issue ou d'une PR. */
export async function upsertComment(repo, number, marker, body) {
  const full = `<!-- ${marker} -->\n${body}`;
  const comments = await paginate(`/repos/${repo}/issues/${number}/comments`);
  const existing = comments.find((c) => c.body?.startsWith(`<!-- ${marker} -->`));
  if (existing) return api('PATCH', `/repos/${repo}/issues/comments/${existing.id}`, { body: full });
  return api('POST', `/repos/${repo}/issues/${number}/comments`, { body: full });
}

export async function findComment(repo, number, marker) {
  const comments = await paginate(`/repos/${repo}/issues/${number}/comments`);
  return comments.find((c) => c.body?.startsWith(`<!-- ${marker} -->`)) ?? null;
}

export async function ensureLabel(repo, name, color, description) {
  try {
    await api('GET', `/repos/${repo}/labels/${encodeURIComponent(name)}`);
  } catch (e) {
    if (e.status !== 404) throw e;
    await api('POST', `/repos/${repo}/labels`, { name, color, description });
  }
}

export async function setLabels(repo, number, { add = [], remove = [] }) {
  const issue = await api('GET', `/repos/${repo}/issues/${number}`);
  const current = issue.labels.map((l) => l.name);
  for (const name of remove) {
    if (current.includes(name)) await api('DELETE', `/repos/${repo}/issues/${number}/labels/${encodeURIComponent(name)}`);
  }
  const toAdd = add.filter((n) => !current.includes(n));
  if (toAdd.length) await api('POST', `/repos/${repo}/issues/${number}/labels`, { labels: toAdd });
}
