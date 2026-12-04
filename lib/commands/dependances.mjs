// Les vulnérabilités introduites par le changement : npm audit sur le verrou de la branche cible
// et sur celui du changement, sans rien installer. Seules les nouvelles failles bloquent ;
// celles déjà présentes sur la branche cible sont signalées sans bloquer.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileAt, prBase, readText, report } from '../util.mjs';

export const GRAVITES = ['info', 'low', 'moderate', 'high', 'critical'];

/** Les failles d'un rapport `npm audit --json`, de gravité au moins égale au seuil, par identifiant d'avis. */
export function failles(rapport, seuil = 'moderate') {
  const min = GRAVITES.indexOf(seuil);
  const out = new Map();
  for (const v of Object.values(rapport?.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      if (typeof via !== 'object' || GRAVITES.indexOf(via.severity) < min) continue;
      const id = String(via.source ?? via.url);
      out.set(id, { id, paquet: via.name, titre: via.title, gravite: via.severity, url: via.url });
    }
  }
  return out;
}

/** Les failles du changement qui n'existaient pas sur la branche cible. */
export function nouvelles(avant, apres) {
  return [...apres.values()].filter((f) => !avant.has(f.id));
}

function auditer(packageJson, verrou) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-audit-'));
  try {
    writeFileSync(join(dir, 'package.json'), packageJson);
    writeFileSync(join(dir, 'package-lock.json'), verrou);
    // Sous Windows, npm est un script .cmd, lancé par le shell : une seule ligne, sans argument variable.
    const r =
      process.platform === 'win32'
        ? spawnSync('npm audit --package-lock-only --json', { cwd: dir, encoding: 'utf8', shell: true })
        : spawnSync('npm', ['audit', '--package-lock-only', '--json'], { cwd: dir, encoding: 'utf8' });
    const rapport = JSON.parse(r.stdout || '{}');
    if (rapport.error) throw new Error(`npm audit : ${rapport.error.summary ?? JSON.stringify(rapport.error)}`);
    return rapport;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function run(opts) {
  const root = process.cwd();
  const base = opts.base ?? prBase();
  const seuil = opts.seuil ?? 'moderate';
  if (!base) {
    console.log('✅ Dépendances : hors revue, rien à comparer.');
    return 0;
  }
  const verrou = readText(root, 'package-lock.json');
  if (!verrou) return report('Dépendances', ['package-lock.json absent : les dépendances ne peuvent pas être auditées.'], '');

  const apres = failles(auditer(readText(root, 'package.json'), verrou), seuil);
  const verrouAvant = fileAt(base, 'package-lock.json', root);
  const avant = verrouAvant ? failles(auditer(fileAt(base, 'package.json', root) ?? '{}', verrouAvant), seuil) : new Map();
  const introduites = nouvelles(avant, apres);

  const anciennes = apres.size - introduites.length;
  if (anciennes) console.log(`ℹ️ ${anciennes} faille(s) déjà présente(s) sur ${base} : elles ne bloquent pas ce changement.`);
  return report(
    'Dépendances',
    introduites.map((f) => `${f.paquet} : ${f.titre} (${f.gravite}) ${f.url}`),
    `aucune faille de gravité ${seuil} ou plus introduite par le changement`,
  );
}
