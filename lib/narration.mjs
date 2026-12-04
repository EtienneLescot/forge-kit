// La narration des vidéos de démo, sans Playwright : les scénarios tels que la spec les écrit,
// le carton d'ouverture, les encadrés et le verdict. lib/demo.mjs les met en scène dans les tests E2E.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { specFiles } from './openspec.mjs';
import { slug } from './util.mjs';

const MOTS = { GIVEN: 'Étant donné', WHEN: 'Quand', THEN: 'Alors', AND: 'Et', BUT: 'Mais' };

/** Les durées, en millisecondes : le carton du scénario, chaque étape, et l'état final. */
export const DUREES = { carton: 3500, etape: 1500, fin: 2500 };

/** Le réglage de la vidéo : grande, avec le titre de l'étape en cours et les éléments touchés mis en évidence. */
export const VIDEO = {
  mode: 'on',
  size: { width: 1280, height: 720 },
  show: {
    test: { level: 'step', position: 'bottom' },
    actions: { duration: DUREES.etape, position: 'top-right' },
  },
};

/** Une ligne de scénario (« - **GIVEN** des dépenses… ») dans les mots de l'opérateur. */
export function ligneEtape(ligne) {
  const m = /^\s*[-*]\s+\*\*(GIVEN|WHEN|THEN|AND|BUT)\*\*\s+(.+?)\s*$/.exec(ligne);
  return m ? `${MOTS[m[1]]} ${m[2]}` : null;
}

/** Les scénarios d'un fichier de spec, principal ou delta : identifiant, titre et étapes. */
export function scenariosDuFichier(texte, capacite) {
  const out = [];
  let courant = null;
  for (const ligne of texte.split('\n')) {
    const sc = /^####\s+Scenario:\s*(.+?)\s*$/.exec(ligne);
    if (sc) {
      courant = { id: `${capacite}/${slug(sc[1])}`, titre: sc[1], etapes: [] };
      out.push(courant);
    } else if (/^#{1,4}\s/.test(ligne)) courant = null;
    else if (courant) {
      const e = ligneEtape(ligne);
      if (e) courant.etapes.push(e);
    }
  }
  return out;
}

/** Les scénarios de la spec, par identifiant : la spec principale, puis les changements en cours, qui priment. */
export function scenariosDeLaSpec(root = process.cwd()) {
  const parId = new Map();
  const lire = (base) => {
    for (const f of specFiles(base)) {
      const capacite = relative(base, dirname(f)).split('\\').join('/');
      for (const s of scenariosDuFichier(readFileSync(f, 'utf8'), capacite)) parId.set(s.id, s);
    }
  };
  lire(join(root, 'openspec', 'specs'));
  const changes = join(root, 'openspec', 'changes');
  if (existsSync(changes)) {
    for (const nom of readdirSync(changes).sort()) {
      if (nom !== 'archive' && statSync(join(changes, nom)).isDirectory()) lire(join(changes, nom, 'specs'));
    }
  }
  return parId;
}

const ECHAPPEMENTS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ECHAPPEMENTS[c]);

/** Le carton d'ouverture : le scénario tel que la spec l'écrit. Son style est celui du kit, pas du projet. */
export function carton(scenario) {
  const etapes = scenario.etapes.map((e) => `<li>${echapper(e)}</li>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${echapper(scenario.titre)}</title></head>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#10162f;color:#f4f6fb;font-family:system-ui,sans-serif">
<main style="max-width:900px;padding:48px">
<p style="margin:0 0 12px;font-size:18px;letter-spacing:.08em;text-transform:uppercase;color:#9fb0e8">Scénario</p>
<h1 style="margin:0 0 8px;font-size:44px;line-height:1.15">${echapper(scenario.titre)}</h1>
<p style="margin:0 0 32px;font:16px ui-monospace,monospace;color:#9fb0e8">[${echapper(scenario.id)}]</p>
<ol style="margin:0;padding-left:28px;font-size:26px;line-height:1.6">${etapes}</ol>
</main></body></html>`;
}

/** Le bandeau de fin : le verdict du scénario, sans cacher l'état final de la page. */
export function verdict(ok) {
  const [texte, fond] = ok ? ['✅ Scénario vérifié', '#0f7b3f'] : ['❌ Scénario en échec', '#b3261e'];
  return `<div style="position:fixed;left:50%;top:24px;transform:translateX(-50%);padding:12px 28px;border-radius:999px;background:${fond};color:#fff;font:600 24px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)">${texte}</div>`;
}

/** L'encadré posé sur un élément vérifié, d'après sa position à l'écran. */
export function encadre({ x, y, width, height }) {
  return `<div style="position:fixed;left:${x - 6}px;top:${y - 4}px;width:${width + 12}px;height:${height + 8}px;border:3px solid #f5a524;border-radius:8px;background:rgba(245,165,36,.18)"></div>`;
}
