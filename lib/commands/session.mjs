// Accélérateurs du poste : la session de la CLI est notée au démarrage,
// et chaque commit reçoit ses trailers sans que l'agent ait à y penser.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { plateforme } from '../plateforme.mjs';
import { git } from '../util.mjs';

const FILE = '.forge/session.json';

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

/** L'humain responsable : le réglage git forge.human, sinon le compte du jeton de la plateforme
 * (gh sur GitHub, GITLAB_TOKEN sur GitLab), sinon rien. */
export async function human({ cwd = process.cwd(), adaptateur = () => plateforme() } = {}) {
  try {
    const configured = git(['config', '--get', 'forge.human'], cwd);
    if (configured) return configured;
  } catch {
    /* pas de réglage local */
  }
  try {
    return await (await adaptateur()).utilisateur();
  } catch {
    return null;
  }
}

/** Hook SessionStart : note l'identifiant de session, le modèle et l'humain. */
export async function run() {
  let input = {};
  try {
    input = JSON.parse(readStdin() || '{}');
  } catch {
    input = {};
  }
  const session = {
    cli: process.env.FORGE_CLI ?? 'claude-code',
    model: process.env.FORGE_MODEL ?? input.model?.id ?? input.model ?? process.env.ANTHROPIC_MODEL ?? null,
    human: process.env.FORGE_HUMAN ?? (await human()),
    session: process.env.FORGE_SESSION ?? input.session_id ?? 'inconnue',
    transcript: input.transcript_path ?? null,
    started: new Date().toISOString(),
  };
  mkdirSync('.forge', { recursive: true });
  writeFileSync(FILE, `${JSON.stringify(session, null, 2)}\n`);
  return 0;
}

/** La note de session : dans l'arbre de travail courant, sinon dans le dossier principal du dépôt
 * (une session démarrée dans le dossier principal peut ensuite travailler dans un arbre à part). */
export function lireSession(cwd = process.cwd()) {
  const candidats = [join(cwd, FILE)];
  try {
    const commun = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd);
    candidats.push(join(dirname(commun), FILE));
  } catch {
    /* hors d'un dépôt Git */
  }
  const trouve = candidats.find((p) => existsSync(p));
  return trouve ? JSON.parse(readFileSync(trouve, 'utf8')) : {};
}

/** Le dernier modèle utilisé, lu dans la trace de la session. */
export function modeleDepuisTrace(transcript) {
  if (!transcript || !existsSync(transcript)) return null;
  const trouves = readFileSync(transcript, 'utf8').match(/"model":"(claude-[a-z0-9.-]+)"/g);
  return trouves ? trouves[trouves.length - 1].slice(9, -1) : null;
}

/** La trace d'une session Claude Code, retrouvée par son identifiant parmi les projets. */
export function traceDeSession(id, racine = join(homedir(), '.claude', 'projects')) {
  if (!id || !existsSync(racine)) return null;
  for (const projet of readdirSync(racine)) {
    const p = join(racine, projet, `${id}.jsonl`);
    if (existsSync(p)) return p;
  }
  return null;
}

/** La session qui fait le commit. Un commit lancé depuis Claude Code porte la session en cours,
 * même si l'identifiant a changé depuis le démarrage ou si la note vient d'une autre session. */
export function sessionDuCommit(env = process.env, cwd = process.cwd()) {
  const note = lireSession(cwd);
  const enCours = env.CLAUDECODE === '1' && env.CLAUDE_CODE_SESSION_ID;
  if (!enCours || enCours === note.session) return note;
  return { ...note, cli: 'claude-code', session: enCours, model: null, transcript: traceDeSession(enCours) };
}

/** Hook Git prepare-commit-msg : ajoute les trailers absents du message. */
export async function trailerHook(opts) {
  const msgFile = opts._[0];
  if (!msgFile) return 0;
  const s = sessionDuCommit();
  const values = {
    'Forge-CLI': process.env.FORGE_CLI ?? s.cli,
    'Forge-Model': process.env.FORGE_MODEL ?? (s.model && s.model !== 'inconnu' ? s.model : modeleDepuisTrace(s.transcript)) ?? 'inconnu',
    'Forge-Human': process.env.FORGE_HUMAN ?? s.human ?? (await human()),
    'Forge-Session': process.env.FORGE_SESSION ?? s.session,
  };
  let msg = readFileSync(msgFile, 'utf8');
  const add = Object.entries(values).filter(([k, v]) => v && !new RegExp(`^${k}:`, 'm').test(msg));
  if (add.length === 0) return 0;
  const lines = add.map(([k, v]) => `${k}: ${v}`).join('\n');
  // Les trailers vont dans le dernier paragraphe, avant les commentaires de Git.
  const [body, ...comments] = msg.split(/\n(?=#)/);
  const trimmed = body.replace(/\s+$/, '');
  const lastBlock = trimmed.split(/\n\n/).pop();
  const joinWith = /^[A-Za-z-]+: /m.test(lastBlock) && lastBlock !== trimmed ? '\n' : '\n\n';
  msg = `${trimmed}${joinWith}${lines}\n${comments.length ? `\n${comments.join('\n')}` : ''}`;
  writeFileSync(msgFile, msg);
  return 0;
}

export const sessionFile = (root) => join(root, FILE);
