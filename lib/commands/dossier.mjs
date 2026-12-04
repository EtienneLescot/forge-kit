// Publie le dossier de preuves en commentaire de la PR (GitHub) ou de la MR (GitLab).
// Ne lit que des fichiers et l'API de la plateforme : aucun code de la revue n'est exécuté.
import { writeFileSync, appendFileSync } from 'node:fs';
import { loadConfig } from '../config.mjs';
import { renderDossier } from '../dossier.mjs';
import { parseCout, parseIssueBody } from '../intention.mjs';
import { changesTouched, readChange, scenarioIds } from '../openspec.mjs';
import { plateforme } from '../plateforme.mjs';
import { changedFiles, fileAt, matchesAny, prBase, readText } from '../util.mjs';

const ECHECS = ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure'];

function deps(text) {
  if (!text) return new Set();
  const p = JSON.parse(text);
  return new Set([...Object.keys(p.dependencies ?? {}), ...Object.keys(p.devDependencies ?? {})]);
}

export function computeExceptions({ root, files, cfg, base, controles, operatorCost, appetitCout }) {
  const rouges = controles.filter((c) => ECHECS.includes(c.conclusion)).map((c) => ({ name: c.nom, conclusion: c.conclusion, url: c.url }));
  const sensibles = [];
  for (const s of cfg.cheminsSensibles) {
    const hit = files.filter((f) => matchesAny(f, [s.motif]));
    if (hit.length) {
      const existing = sensibles.find((x) => x.raison === s.raison);
      if (existing) existing.files.push(...hit);
      else sensibles.push({ raison: s.raison, files: hit });
    }
  }
  const before = deps(fileAt(base, 'package.json', root));
  const after = deps(readText(root, 'package.json'));
  const dependances = [...after].filter((d) => !before.has(d));
  const migrations = files.filter((f) => matchesAny(f, cfg.migrations) && !fileAt(base, f, root));
  const budget = [];
  if (operatorCost != null && appetitCout != null && operatorCost > appetitCout) {
    budget.push(`coût IA ${operatorCost.toFixed(2)} $ pour un appétit de ${appetitCout} $`);
  }
  return { rouges, sensibles, dependances, migrations, budget };
}

/** Regroupe les artefacts ok__<id>.webm et ok__<id>.png par scénario, ceux du changement en tête. */
export function preuvesParScenario(artefacts, ids) {
  const parId = new Map();
  for (const a of artefacts) {
    const m = /^(ok|ko)__(.+)\.(webm|png)$/.exec(a.nom);
    if (!m) continue;
    const id = m[2].replaceAll('__', '/');
    if (!parId.has(id)) parId.set(id, { id, ok: m[1] === 'ok', title: ids.get(id) ?? id, inChange: ids.has(id), integre: Boolean(a.integre) });
    parId.get(id)[m[3] === 'png' ? 'capture' : 'url'] = a.url;
  }
  return [...parId.values()].sort((a, b) => Number(b.inChange) - Number(a.inChange) || a.id.localeCompare(b.id));
}

export async function run(opts) {
  const root = process.cwd();
  const cfg = loadConfig(root);
  const p = await plateforme();
  const ctx = p.contexte();
  const pr = Number(opts.pr ?? ctx.revue);
  const head = opts.sha ?? ctx.sha;
  const base = prBase() ?? 'origin/main';
  const runId = ctx.run;

  const files = changedFiles(base, 'HEAD', root);
  const changes = changesTouched(files).map((rel) => readChange(root, rel));
  const ids = new Map(changes.flatMap((c) => scenarioIds(c)).map((s) => [s.id, s.scenario]));

  // Les preuves des E2E, par scénario : la vidéo (ok__<id>.webm ou ko__<id>.webm) et la capture (.png).
  let videos = [];
  if (runId) {
    let artefacts = [];
    try {
      artefacts = await p.artefacts(runId);
    } catch (e) {
      console.log(`⚠️ Preuves des E2E non publiées (${e.message}).`);
    }
    videos = preuvesParScenario(artefacts, ids);
  }

  const controles = (await p.controles(head, runId)).filter((c) => !/dossier/i.test(c.nom));

  let operatorCost = null;
  const revue = { type: 'revue', numero: pr };
  const mesureOp = pr ? await p.trouverCommentaire(revue, 'forge:mesure-operateur') : null;
  const m = mesureOp && /"cost":\s*([\d.]+)/.exec(mesureOp.corps);
  if (m) operatorCost = Number(m[1]);
  const intention = changes.find((c) => c.intention)?.intention;
  const appetitCout = intention ? parseCout(parseIssueBody(intention.body).appetit_cout) : null;

  const exceptions = computeExceptions({ root, files, cfg, base, controles, operatorCost, appetitCout });
  const body = renderDossier({
    changes,
    // `forge essayer` n'est proposé que là où il existe : renderDemo en décide selon la plateforme.
    demo: { previewUrl: opts.preview ?? (process.env.PREVIEW_URL || null), videos, numero: pr || null },
    exceptions,
    curseur: cfg.curseur,
    plateforme: p.nom,
  });

  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${body}\n`);
  if (opts.out) writeFileSync(opts.out, body);
  if (pr && !opts['dry-run']) {
    try {
      await p.commenter(revue, 'forge:dossier', body);
      console.log(`✅ Dossier de preuves publié sur la revue #${pr}.`);
    } catch (e) {
      // Jeton en lecture seule (PR venant d'un fork, ou CI GitLab sans FORGE_GITLAB_TOKEN) :
      // le dossier reste dans le résumé du job sur GitHub, dans son journal ailleurs.
      if (process.env.GITHUB_STEP_SUMMARY) console.log(`⚠️ Dossier non publié en commentaire (${e.message}). Il figure dans le résumé du job.`);
      else console.log(`⚠️ Dossier non publié en commentaire (${e.message}). Le voici :\n\n${body}`);
    }
  } else console.log(body);
  return 0;
}
