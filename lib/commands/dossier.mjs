// Publie le dossier de preuves en commentaire de la PR.
// Ne lit que des fichiers et l'API GitHub : aucun code de la PR n'est exécuté.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { loadConfig } from '../config.mjs';
import { renderDossier } from '../dossier.mjs';
import { api, findComment, paginate, repoSlug, upsertComment } from '../github.mjs';
import { parseCout, parseIssueBody } from '../intention.mjs';
import { changesTouched, readChange, scenarioIds } from '../openspec.mjs';
import { changedFiles, fileAt, matchesAny, prBase, readText } from '../util.mjs';

const ECHECS = ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure'];

function deps(text) {
  if (!text) return new Set();
  const p = JSON.parse(text);
  return new Set([...Object.keys(p.dependencies ?? {}), ...Object.keys(p.devDependencies ?? {})]);
}

export function computeExceptions({ root, files, cfg, base, checkRuns, operatorCost, appetitCout }) {
  const rouges = checkRuns.filter((c) => ECHECS.includes(c.conclusion)).map((c) => ({ name: c.name, conclusion: c.conclusion, url: c.html_url }));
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

export async function run(opts) {
  const root = process.cwd();
  const cfg = loadConfig(root);
  const repo = repoSlug();
  const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
  const pr = Number(opts.pr ?? event.pull_request?.number);
  const head = opts.sha ?? event.pull_request?.head?.sha ?? process.env.GITHUB_SHA;
  const base = prBase() ?? 'origin/main';
  const runId = process.env.GITHUB_RUN_ID;

  const files = changedFiles(base, 'HEAD', root);
  const changes = changesTouched(files).map((rel) => readChange(root, rel));
  const ids = new Map(changes.flatMap((c) => scenarioIds(c)).map((s) => [s.id, s.scenario]));

  // Les vidéos : un artefact non compressé par scénario, nommé ok__<id>.webm ou ko__<id>.webm.
  let videos = [];
  if (runId) {
    const artifacts = await paginate(`/repos/${repo}/actions/runs/${runId}/artifacts`);
    videos = artifacts
      .filter((a) => /^(ok|ko)__.+\.webm$/.test(a.name))
      .map((a) => {
        const [, status, enc] = /^(ok|ko)__(.+)\.webm$/.exec(a.name);
        const id = enc.replaceAll('__', '/');
        return { id, ok: status === 'ok', title: ids.get(id) ?? id, url: `https://github.com/${repo}/actions/runs/${runId}/artifacts/${a.id}`, inChange: ids.has(id) };
      })
      .sort((a, b) => Number(b.inChange) - Number(a.inChange) || a.id.localeCompare(b.id));
  }

  const checks = await paginate(`/repos/${repo}/commits/${head}/check-runs`);
  const checkRuns = checks.filter((c) => !/dossier/i.test(c.name));

  let operatorCost = null;
  const mesureOp = pr ? await findComment(repo, pr, 'forge:mesure-operateur') : null;
  const m = mesureOp && /"cost":\s*([\d.]+)/.exec(mesureOp.body);
  if (m) operatorCost = Number(m[1]);
  const intention = changes.find((c) => c.intention)?.intention;
  const appetitCout = intention ? parseCout(parseIssueBody(intention.body).appetit_cout) : null;

  const exceptions = computeExceptions({ root, files, cfg, base, checkRuns, operatorCost, appetitCout });
  const body = renderDossier({
    changes,
    demo: { previewUrl: opts.preview ?? (process.env.PREVIEW_URL || null), videos, essayer: pr ? `npx forge essayer ${pr}` : null },
    exceptions,
    curseur: cfg.curseur,
  });

  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${body}\n`);
  if (opts.out) writeFileSync(opts.out, body);
  if (pr && !opts['dry-run']) {
    try {
      await upsertComment(repo, pr, 'forge:dossier', body);
      console.log(`✅ Dossier de preuves publié sur la PR #${pr}.`);
    } catch (e) {
      // PR venant d'un fork : le jeton est en lecture seule. Le dossier reste dans le résumé du job.
      console.log(`⚠️ Dossier non publié en commentaire (${e.message}). Il figure dans le résumé du job.`);
    }
  } else console.log(body);
  return 0;
}
