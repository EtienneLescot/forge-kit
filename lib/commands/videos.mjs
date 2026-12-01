// Range les vidéos Playwright par scénario, pour les publier une par une.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

function* specs(suite) {
  for (const s of suite.specs ?? []) yield s;
  for (const child of suite.suites ?? []) yield* specs(child);
}

export function collectVideos(results) {
  const out = [];
  for (const suite of results.suites ?? []) {
    for (const spec of specs(suite)) {
      const m = /\[([a-z0-9][a-z0-9/-]*\/[a-z0-9-]+)\]/.exec(spec.title);
      if (!m) continue;
      for (const test of spec.tests ?? []) {
        const last = test.results?.[test.results.length - 1];
        const video = last?.attachments?.find((a) => a.name === 'video' && a.path);
        if (!video) continue;
        const ok = ['expected', 'flaky'].includes(test.status) || last.status === 'passed';
        out.push({ id: m[1], title: spec.title, ok, path: video.path, file: `${ok ? 'ok' : 'ko'}__${m[1].replaceAll('/', '__')}.webm` });
      }
    }
  }
  return out;
}

export async function run(opts) {
  const input = opts.input ?? 'e2e-results.json';
  const outDir = opts.out ?? 'preuves';
  if (!existsSync(input)) {
    console.log(`Aucun résultat Playwright (${input}).`);
    writeOutput([]);
    return 0;
  }
  const videos = collectVideos(JSON.parse(readFileSync(input, 'utf8')));
  mkdirSync(outDir, { recursive: true });
  const seen = new Set();
  const files = [];
  for (const v of videos) {
    if (seen.has(v.file) || !existsSync(v.path)) continue;
    seen.add(v.file);
    copyFileSync(v.path, join(outDir, v.file));
    files.push(v.file);
  }
  console.log(`${files.length} vidéo(s) de scénario rangée(s) dans ${outDir}/.`);
  writeOutput(files);
  return 0;
}

function writeOutput(files) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `videos=${JSON.stringify(files)}\n`);
}
