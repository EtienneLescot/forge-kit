// Range les preuves Playwright par scénario, pour les publier une par une :
// la vidéo (ok__<id>.webm ou ko__<id>.webm) et la capture de fin (ok__<id>.png ou ko__<id>.png).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const PIECES = { video: 'webm', screenshot: 'png' };

function* specs(suite) {
  for (const s of suite.specs ?? []) yield s;
  for (const child of suite.suites ?? []) yield* specs(child);
}

/** Les pièces jointes de chaque test cité par un scénario : vidéo et capture. */
export function collectPreuves(results) {
  const out = [];
  for (const suite of results.suites ?? []) {
    for (const spec of specs(suite)) {
      const m = /\[([a-z0-9][a-z0-9/-]*\/[a-z0-9-]+)\]/.exec(spec.title);
      if (!m) continue;
      for (const test of spec.tests ?? []) {
        const last = test.results?.[test.results.length - 1];
        if (!last) continue;
        const ok = ['expected', 'flaky'].includes(test.status) || last.status === 'passed';
        for (const [nom, ext] of Object.entries(PIECES)) {
          const piece = last.attachments?.find((a) => a.name === nom && a.path);
          if (!piece) continue;
          out.push({ id: m[1], title: spec.title, ok, path: piece.path, file: `${ok ? 'ok' : 'ko'}__${m[1].replaceAll('/', '__')}.${ext}` });
        }
      }
    }
  }
  return out;
}

export const collectVideos = (results) => collectPreuves(results).filter((p) => p.file.endsWith('.webm'));

export async function run(opts) {
  const input = opts.input ?? 'e2e-results.json';
  const outDir = opts.out ?? 'preuves';
  if (!existsSync(input)) {
    console.log(`Aucun résultat Playwright (${input}).`);
    writeOutput([]);
    return 0;
  }
  const preuves = collectPreuves(JSON.parse(readFileSync(input, 'utf8')));
  mkdirSync(outDir, { recursive: true });
  const seen = new Set();
  const files = [];
  for (const p of preuves) {
    if (seen.has(p.file) || !existsSync(p.path)) continue;
    seen.add(p.file);
    copyFileSync(p.path, join(outDir, p.file));
    files.push(p.file);
  }
  const videos = files.filter((f) => f.endsWith('.webm'));
  console.log(`${videos.length} vidéo(s) et ${files.length - videos.length} capture(s) de scénario rangée(s) dans ${outDir}/.`);
  writeOutput(videos);
  return 0;
}

// Sur GitHub, chaque vidéo devient un artefact lisible dans le navigateur ; les captures restent dans preuves-e2e.
function writeOutput(videos) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `videos=${JSON.stringify(videos)}\n`);
}
