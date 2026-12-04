// Traçabilité : chaque commit de la PR indique la CLI, le modèle, l'humain responsable et la session.
import { git, prBase, report } from '../util.mjs';

export const TRAILERS = ['Forge-CLI', 'Forge-Model', 'Forge-Human', 'Forge-Session'];

// Un identifiant GitHub ou GitLab : GitLab admet aussi le point et le tiret bas.
export const IDENTIFIANT = /^@[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function parseTrailers(message) {
  const out = {};
  for (const line of message.split('\n')) {
    const m = /^([A-Za-z][A-Za-z-]*):\s*(.+)$/.exec(line.trim());
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

export function checkMessage(message) {
  const t = parseTrailers(message);
  const missing = TRAILERS.filter((k) => !t[k]);
  const problems = [];
  if (missing.length) problems.push(`trailers manquants : ${missing.join(', ')}`);
  if (t['Forge-Human'] && !IDENTIFIANT.test(t['Forge-Human'])) problems.push(`Forge-Human doit être un identifiant GitHub ou GitLab comme @nom (lu : ${t['Forge-Human']})`);
  return problems;
}

export function commitsInRange(range) {
  const out = git(['log', '--no-merges', '--format=%H%x1f%an%x1f%B%x1e', range]);
  return out
    .split('\x1e')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [sha, author, message] = c.split('\x1f');
      return { sha, author, message };
    });
}

export async function run(opts) {
  const base = opts.base ?? prBase();
  if (!base) {
    console.log('✅ Trailers : hors PR, rien à vérifier.');
    return 0;
  }
  const problems = [];
  const commits = commitsInRange(`${base}..HEAD`);
  for (const c of commits) {
    if (/\[bot\]$/.test(c.author)) continue;
    for (const p of checkMessage(c.message)) problems.push(`${c.sha.slice(0, 7)} « ${c.message.split('\n')[0]} » : ${p}`);
  }
  return report('Trailers de commit', problems, `${commits.length} commit(s) tracé(s)`);
}

export const sessions = (base) => [...new Set(commitsInRange(`${base}..HEAD`).map((c) => parseTrailers(c.message)['Forge-Session']).filter(Boolean))];
