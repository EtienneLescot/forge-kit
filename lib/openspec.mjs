// Lecture des changements OpenSpec, faite par le kit lui-même.
// Le harnais reste hors du framework (garde-fou 3) : on ne dépend pas
// du format JSON de la CLI OpenSpec, seulement du format Markdown des deltas.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { slug } from './util.mjs';

const CHANGES = 'openspec/changes';
const OPS = ['ADDED', 'MODIFIED', 'REMOVED', 'RENAMED'];

export function parseFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text ?? '');
  if (!m) return { data: {}, body: text ?? '' };
  const data = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (kv) data[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return { data, body: m[2] };
}

/** Découpe un delta de spec en opérations, exigences et scénarios. */
export function parseDelta(markdown) {
  const deltas = [];
  let op = null;
  let req = null;
  let sc = null;
  for (const line of markdown.split('\n')) {
    const h2 = /^##\s+(\w+)\s+Requirements\s*$/.exec(line);
    if (h2) {
      op = OPS.includes(h2[1]) ? h2[1] : null;
      req = sc = null;
      continue;
    }
    if (/^##\s/.test(line)) {
      op = req = sc = null;
      continue;
    }
    if (!op) continue;
    const h3 = /^###\s+Requirement:\s*(.+?)\s*$/.exec(line);
    if (h3) {
      req = { op, requirement: h3[1], text: '', scenarios: [] };
      deltas.push(req);
      sc = null;
      continue;
    }
    const h4 = /^####\s+Scenario:\s*(.+?)\s*$/.exec(line);
    if (h4 && req) {
      sc = { name: h4[1], text: '' };
      req.scenarios.push(sc);
      continue;
    }
    if (op === 'RENAMED') {
      const from = /FROM:\s*`?###\s+Requirement:\s*(.+?)`?\s*$/.exec(line);
      if (from) deltas.push({ op, requirement: from[1], text: '', scenarios: [] });
      continue;
    }
    if (sc) sc.text += `${line}\n`;
    else if (req) req.text += `${line}\n`;
  }
  for (const d of deltas) {
    d.text = d.text.trim();
    for (const s of d.scenarios) s.text = s.text.trim();
  }
  return deltas;
}

export function specFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...specFiles(p));
    else if (entry === 'spec.md') out.push(p);
  }
  return out;
}

export function readChange(root, rel) {
  const dir = join(root, rel);
  const specsDir = join(dir, 'specs');
  const capabilities = specFiles(specsDir).map((file) => ({
    capability: relative(specsDir, dirname(file)).split('\\').join('/'),
    deltas: parseDelta(readFileSync(file, 'utf8')),
  }));
  const intentionPath = join(dir, 'intention.md');
  const intention = existsSync(intentionPath) ? parseFrontmatter(readFileSync(intentionPath, 'utf8')) : null;
  const archived = rel.startsWith(`${CHANGES}/archive/`);
  const base = rel.split('/').pop();
  return {
    name: archived ? base.replace(/^\d{4}-\d{2}-\d{2}-/, '') : base,
    path: rel,
    archived,
    capabilities,
    intention,
  };
}

export function listChanges(root, { archived = false } = {}) {
  const base = join(root, CHANGES);
  if (!existsSync(base)) return [];
  const active = readdirSync(base)
    .filter((n) => n !== 'archive' && !n.startsWith('.') && statSync(join(base, n)).isDirectory())
    .map((n) => `${CHANGES}/${n}`);
  if (!archived) return active;
  const arch = join(base, 'archive');
  const old = existsSync(arch)
    ? readdirSync(arch)
        .filter((n) => !n.startsWith('.') && statSync(join(arch, n)).isDirectory())
        .map((n) => `${CHANGES}/archive/${n}`)
    : [];
  return [...active, ...old];
}

/** Les dossiers de changement touchés par une liste de fichiers modifiés. */
export function changesTouched(files) {
  const set = new Set();
  for (const f of files) {
    const m = /^(openspec\/changes\/archive\/[^/]+)\//.exec(f) ?? /^(openspec\/changes\/(?!archive\/)[^/]+)\//.exec(f);
    if (m) set.add(m[1]);
  }
  return [...set].sort();
}

/** Scénarios qu'un test doit citer : ceux des exigences ajoutées ou modifiées. */
export function scenarioIds(change) {
  const ids = [];
  for (const cap of change.capabilities) {
    for (const d of cap.deltas) {
      if (d.op !== 'ADDED' && d.op !== 'MODIFIED') continue;
      for (const s of d.scenarios) {
        ids.push({ id: `${cap.capability}/${slug(s.name)}`, capability: cap.capability, requirement: d.requirement, scenario: s.name });
      }
    }
  }
  return ids;
}
