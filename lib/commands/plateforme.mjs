// Côté GitHub : étiquettes, environnements de déploiement et ruleset du socle.
// Lancé par l'opérateur (ou son agent) avec ses propres droits, jamais en CI.
import { loadConfig } from '../config.mjs';
import { LABELS } from './dor.mjs';
import { api, ensureLabel, repoSlug } from '../github.mjs';
import { exigerGitHub } from '../plateforme.mjs';

/** Les contrôles requis : le contrat entre les jobs des workflows réutilisables et le ruleset. */
export const CONTROLES_REQUIS = [
  'socle / typage',
  'socle / lint',
  'socle / format',
  'socle / tests',
  'socle / qualite',
  'socle / codeql',
  'socle / secrets',
  'socle / dependances',
  'socle / specs',
  'socle / scenarios',
  'socle / tracabilite',
  'socle / proprietaire',
  'socle / gabarit',
  'preview / e2e',
];

export function ruleset(checks) {
  return {
    name: 'forge-socle',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      {
        type: 'pull_request',
        parameters: {
          required_approving_review_count: 0,
          dismiss_stale_reviews_on_push: false,
          require_code_owner_review: false,
          require_last_push_approval: false,
          required_review_thread_resolution: false,
          allowed_merge_methods: ['squash'],
        },
      },
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: false,
          required_status_checks: checks.map((context) => ({ context })),
        },
      },
      {
        type: 'code_scanning',
        parameters: {
          code_scanning_tools: [{ tool: 'CodeQL', alerts_threshold: 'errors', security_alerts_threshold: 'high_or_higher' }],
        },
      },
    ],
  };
}

async function environment(repo, name, reviewerId, { brancheMain = true } = {}) {
  await api('PUT', `/repos/${repo}/environments/${name}`, {
    wait_timer: 0,
    prevent_self_review: false,
    reviewers: reviewerId ? [{ type: 'User', id: reviewerId }] : [],
    deployment_branch_policy: brancheMain ? { protected_branches: false, custom_branch_policies: true } : null,
  });
  if (!brancheMain) return;
  const policies = await api('GET', `/repos/${repo}/environments/${name}/deployment-branch-policies`);
  if (!policies.branch_policies.some((p) => p.name === 'main')) {
    await api('POST', `/repos/${repo}/environments/${name}/deployment-branch-policies`, { name: 'main', type: 'branch' });
  }
}

/** GitHub Pages, publié par un workflow (et non depuis une branche). */
async function pages(repo) {
  let site = null;
  try {
    site = await api('GET', `/repos/${repo}/pages`);
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  if (!site) return api('POST', `/repos/${repo}/pages`, { build_type: 'workflow' });
  if (site.build_type !== 'workflow') await api('PUT', `/repos/${repo}/pages`, { build_type: 'workflow' });
  return site;
}

export async function run(opts) {
  exigerGitHub('plateforme');
  const repo = opts.repo ?? repoSlug();
  const me = await api('GET', '/user');
  // Le graphe de dépendances et les alertes de vulnérabilités : dependency-review en a besoin.
  await api('PUT', `/repos/${repo}/vulnerability-alerts`);
  console.log('✅ Graphe de dépendances et alertes de vulnérabilités actifs.');
  for (const [name, color, desc] of Object.values(LABELS)) await ensureLabel(repo, name, color, desc);
  await ensureLabel(repo, 'forge:suivi', '5319e7', 'Tableau de suivi de la mesure');
  await ensureLabel(repo, 'besoin', 'c5def5', 'Un besoin exprimé par le métier, à cadrer');
  console.log('✅ Étiquettes en place.');

  await environment(repo, 'production', me.id);
  await environment(repo, 'production-auto', null);
  // Les versions publiées pour l'agent du poste ; la porte est déjà passée en amont.
  await environment(repo, 'local', null, { brancheMain: false });
  console.log(`✅ Environnements : production (approbation de @${me.login}), production-auto (sans attente), local (mise en service sur le poste). Branche autorisée : main.`);

  if (loadConfig().miseEnService === 'pages') {
    const site = await pages(repo);
    // Pages publie depuis son propre environnement, sans attente : la porte est passée avant.
    await environment(repo, 'github-pages', null);
    console.log(`✅ GitHub Pages actif, publié par la CI après la porte du curseur : ${site.html_url ?? '(adresse donnée à la première publication)'}`);
  }

  if (opts['sans-ruleset']) return 0;
  const checks = opts.checks ? opts.checks.split(',').map((s) => s.trim()) : CONTROLES_REQUIS;
  const body = ruleset(checks);
  const existing = (await api('GET', `/repos/${repo}/rulesets`)).find((r) => r.name === body.name);
  if (existing) await api('PUT', `/repos/${repo}/rulesets/${existing.id}`, body);
  else await api('POST', `/repos/${repo}/rulesets`, body);
  console.log(`✅ Ruleset « ${body.name} » actif sur la branche par défaut : ${checks.length} contrôles requis, résultats CodeQL requis, fusion par squash seulement.`);
  return 0;
}
