// La mesure v1 : coût et durée de chaque changement.
// - côté poste (mesure-operateur) : la consommation de la CLI, par ccusage, rattachée par les sessions des trailers ;
// - côté CI (mesure) : la durée entre « prête » et la mise en ligne, et les minutes de CI.
import { readFileSync } from 'node:fs';
import { api, findComment, paginate, repoSlug, upsertComment } from '../github.mjs';
import { parseDuree, parseCout, parseIssueBody } from '../intention.mjs';
import { changesTouched, readChange } from '../openspec.mjs';
import { exigerGitHub, plateforme } from '../plateforme.mjs';
import { sessions } from './trailers.mjs';
import { sh } from '../util.mjs';

export const CCUSAGE = 'ccusage@20.1.2';

export async function operateur(opts) {
  const p = await plateforme();
  const pr = opts.pr ?? (await p.revueCourante());
  const base = opts.base ?? 'origin/main';
  const ids = opts.session ? [opts.session] : sessions(base);
  let cost = 0;
  let tokens = 0;
  const detail = [];
  for (const id of ids) {
    try {
      const out = JSON.parse(sh('npx', ['--yes', CCUSAGE, 'session', '--id', id, '--json'], { maxBuffer: 256 * 1024 * 1024 }));
      cost += out.totalCost ?? 0;
      tokens += out.totalTokens ?? 0;
      detail.push({ session: id, cost: out.totalCost ?? 0, tokens: out.totalTokens ?? 0, models: out.modelsUsed ?? [] });
    } catch (e) {
      detail.push({ session: id, erreur: e.message.split('\n')[0] });
    }
  }
  const data = { cost: Number(cost.toFixed(4)), tokens, sessions: detail, mesure_le: new Date().toISOString() };
  const body = [
    '### Consommation de l’opérateur',
    '',
    `Coût IA (équivalent API, ccusage) : **${cost.toFixed(2)} $** · ${tokens.toLocaleString('fr-FR')} jetons · ${ids.length} session(s)`,
    '',
    '<details><summary>Données brutes</summary>',
    '',
    '```json',
    JSON.stringify(data, null, 2),
    '```',
    '</details>',
  ].join('\n');
  await p.commenter({ type: 'revue', numero: pr }, 'forge:mesure-operateur', body);
  console.log(`✅ Consommation publiée sur la revue #${pr} : ${cost.toFixed(2)} $, ${tokens} jetons.`);
  return 0;
}

async function minutesCI(repo, shas) {
  let ms = 0;
  for (const sha of shas) {
    const runs = await paginate(`/repos/${repo}/actions/runs?head_sha=${sha}`);
    for (const run of runs) {
      const jobs = await paginate(`/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest`);
      for (const j of jobs) {
        if (j.started_at && j.completed_at) ms += new Date(j.completed_at) - new Date(j.started_at);
      }
    }
  }
  return ms / 60000;
}

const fmtDuree = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}` : `${Math.round(min)} min`);

/** Après la mise en service : mesure du changement, commentaire sur la PR, ligne au tableau de suivi. */
export async function run(opts) {
  exigerGitHub('mesure');
  const repo = repoSlug();
  const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
  if (event.deployment_status) {
    if (event.deployment_status.state !== 'success' || event.deployment?.environment !== 'local') return 0;
    if (event.deployment?.payload?.retour_arriere) {
      console.log('Retour arrière : pas de mesure de changement.');
      return 0;
    }
  }
  const sha = opts.sha ?? event.deployment?.sha ?? process.env.GITHUB_SHA;
  const enLigne = opts['en-ligne'] ?? event.deployment_status?.created_at ?? new Date().toISOString();
  const pulls = await api('GET', `/repos/${repo}/commits/${sha}/pulls`);
  const pr = pulls.find((p) => p.merged_at);
  if (!pr) {
    console.log(`Aucune PR fusionnée pour ${sha} : rien à mesurer.`);
    return 0;
  }
  const files = (await paginate(`/repos/${repo}/pulls/${pr.number}/files`)).map((f) => f.filename);
  const rel = changesTouched(files)[0];
  const change = rel ? readChange(process.cwd(), rel) : null;
  const numero = change?.intention?.data?.numero;
  const curseur = change?.intention?.data?.curseur ?? JSON.parse(readFileSync('forge.config.json', 'utf8')).curseur;

  let prete = null;
  let appetit = {};
  if (numero) {
    const events = await paginate(`/repos/${repo}/issues/${numero}/events`);
    const labeled = events.filter((e) => e.event === 'labeled' && e.label?.name === 'prête');
    prete = labeled.length ? labeled[labeled.length - 1].created_at : null;
    const v = parseIssueBody(change.intention.body);
    appetit = { duree: parseDuree(v.appetit_duree), cout: parseCout(v.appetit_cout) };
  }
  const commits = await paginate(`/repos/${repo}/pulls/${pr.number}/commits`);
  const minutes = await minutesCI(repo, [...new Set([...commits.map((c) => c.sha), sha])]);
  const opComment = await findComment(repo, pr.number, 'forge:mesure-operateur');
  const cost = opComment ? Number(/"cost":\s*([\d.]+)/.exec(opComment.body)?.[1]) : null;
  const tokens = opComment ? Number(/"tokens":\s*(\d+)/.exec(opComment.body)?.[1]) : null;
  const duree = prete ? (new Date(enLigne) - new Date(prete)) / 60000 : null;
  // Le build commence au premier commit de la PR : l'écart avec « prête » est l'attente avant le lancement.
  const premier = commits.map((c) => c.commit.author.date).sort()[0] ?? null;
  const build = premier ? (new Date(enLigne) - new Date(premier)) / 60000 : null;
  const decision = pr.merged_at && pr.created_at ? (new Date(pr.merged_at) - new Date(pr.created_at)) / 60000 : null;

  const row = {
    pr: pr.number,
    intention: numero ?? null,
    changement: change?.name ?? null,
    curseur,
    prete,
    fusion: pr.merged_at,
    en_ligne: enLigne,
    duree_min: duree === null ? null : Math.round(duree),
    build_min: build === null ? null : Math.round(build),
    pr_ouverte_min: decision === null ? null : Math.round(decision),
    ci_min: Math.round(minutes * 10) / 10,
    cout_usd: Number.isFinite(cost) ? cost : null,
    jetons: Number.isFinite(tokens) ? tokens : null,
    appetit_duree_min: appetit.duree ?? null,
    appetit_cout_usd: appetit.cout ?? null,
  };

  const lignes = [
    '### Mesure du changement',
    '',
    `| Durée « prête » → en service | dont build (1er commit → en service) | PR ouverte → fusion | Minutes de CI | Coût IA opérateur | Appétit |`,
    `|---|---|---|---|---|---|`,
    `| ${duree === null ? 'n/a' : fmtDuree(duree)} | ${build === null ? 'n/a' : fmtDuree(build)} | ${decision === null ? 'n/a' : fmtDuree(decision)} | ${row.ci_min} min | ${row.cout_usd === null ? 'non mesuré' : `${row.cout_usd.toFixed(2)} $`} | ${appetit.duree ? fmtDuree(appetit.duree) : '?'} · ${appetit.cout ?? '?'} $ |`,
    '',
    `Curseur : **${curseur}**. Mise en service : ${enLigne}.`,
  ];
  await upsertComment(repo, pr.number, 'forge:mesure', lignes.join('\n'));
  await suivi(repo, row);
  console.log(JSON.stringify(row, null, 2));
  return 0;
}

const SUIVI = 'Suivi des changements (mesure)';

/** Le tableau de suivi : une issue épinglée, régénérée à chaque mise en ligne. */
async function suivi(repo, row) {
  const issues = await paginate(`/repos/${repo}/issues?state=all&labels=forge:suivi`);
  let issue = issues.find((i) => i.title === SUIVI);
  if (!issue) {
    try {
      await api('POST', `/repos/${repo}/labels`, { name: 'forge:suivi', color: '5319e7', description: 'Tableau de suivi de la mesure' });
    } catch {
      /* déjà là */
    }
    issue = await api('POST', `/repos/${repo}/issues`, { title: SUIVI, body: '', labels: ['forge:suivi'] });
  }
  const prev = /<!-- forge:donnees\n([\s\S]*?)\n-->/.exec(issue.body ?? '');
  const rows = prev ? JSON.parse(prev[1]) : [];
  const i = rows.findIndex((r) => r.pr === row.pr);
  if (i >= 0) rows[i] = row;
  else rows.push(row);
  const tableau = [
    '| PR | Intention | Changement | Curseur | « prête » → en service | dont build | PR ouverte → fusion | CI | Coût IA | Appétit |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| #${r.pr} | ${r.intention ? `#${r.intention}` : '—'} | ${r.changement ?? '—'} | ${r.curseur} | ${r.duree_min === null ? 'n/a' : fmtDuree(r.duree_min)} | ${r.build_min == null ? 'n/a' : fmtDuree(r.build_min)} | ${r.pr_ouverte_min === null ? 'n/a' : fmtDuree(r.pr_ouverte_min)} | ${r.ci_min} min | ${r.cout_usd === null ? 'n/a' : `${r.cout_usd.toFixed(2)} $`} | ${r.appetit_duree_min ? fmtDuree(r.appetit_duree_min) : '?'} · ${r.appetit_cout_usd ?? '?'} $ |`,
    ),
  ];
  const body = [
    'Une ligne par changement mis en service. Le workflow de mesure régénère ce tableau ; ne pas modifier à la main.',
    '',
    ...tableau,
    '',
    `<!-- forge:donnees\n${JSON.stringify(rows, null, 2)}\n-->`,
  ].join('\n');
  await api('PATCH', `/repos/${repo}/issues/${issue.number}`, { body });
}
