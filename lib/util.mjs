import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync, globSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';

/** Identifiant stable d'un scénario : minuscules, sans accents, tirets. */
export function slug(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Sous Windows, npm et npx sont des scripts .cmd : Node ne les lance qu'à travers le shell. */
export function ligneWindows(cmd, args) {
  const echapper = (a) => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replaceAll('"', '\\"')}"`);
  return [cmd, ...args.map(echapper)].join(' ');
}

export function sh(cmd, args, opts = {}) {
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts };
  if (process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx')) return execSync(ligneWindows(cmd, args), options).trim();
  return execFileSync(cmd, args, options).trim();
}

export function git(args, cwd = process.cwd()) {
  return sh('git', args, { cwd });
}

export function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function matchesAny(path, patterns = []) {
  return patterns.some((p) => matchesGlob(path, p));
}

export function listFiles(root, patterns) {
  const out = new Set();
  for (const p of patterns) {
    for (const f of globSync(p, { cwd: root, exclude: (n) => n === 'node_modules' || n === '.git' })) {
      out.add(f.split('\\').join('/'));
    }
  }
  return [...out].sort();
}

/** Fichiers modifiés entre la base et la tête (PR) ; vide hors PR. */
export function changedFiles(base, head = 'HEAD', cwd = process.cwd()) {
  if (!base) return [];
  const out = git(['diff', '--name-only', '--no-renames', `${base}...${head}`], cwd);
  return out ? out.split('\n') : [];
}

export function prBase() {
  if (process.env.FORGE_BASE) return process.env.FORGE_BASE;
  if (process.env.GITHUB_BASE_REF) return `origin/${process.env.GITHUB_BASE_REF}`;
  if (process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME) return `origin/${process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME}`;
  return null;
}

export function fileAt(ref, path, cwd = process.cwd()) {
  try {
    return git(['show', `${ref}:${path}`], cwd);
  } catch {
    return null;
  }
}

export function readText(root, rel) {
  const p = join(root, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}

/** Sortie lisible pour un contrôle : titre, lignes, code de sortie. */
export function report(title, problems, okMessage) {
  if (problems.length === 0) {
    console.log(`✅ ${title} : ${okMessage}`);
    return 0;
  }
  console.log(`❌ ${title} : ${problems.length} problème(s)`);
  for (const p of problems) console.log(`   - ${p}`);
  if (process.env.GITHUB_ACTIONS) {
    for (const p of problems) console.log(`::error title=${title}::${p.replace(/\n/g, ' ')}`);
  }
  return 1;
}

export function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) opts[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) opts[k] = argv[++i];
      else opts[k] = true;
    } else opts._.push(a);
  }
  return opts;
}
