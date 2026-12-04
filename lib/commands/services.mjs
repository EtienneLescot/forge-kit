// Les services de test de la preview (preview.services de forge.config.json) : démarrés détachés,
// journal dans services/<n>.log, puis attente des adresses de preview.attendre.
import { mkdirSync, openSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { environnementPreview, loadConfig } from '../config.mjs';

export async function attendreAdresse(url, { essais = 60, pauseMs = 2000, fetchImpl = fetch } = {}) {
  for (let i = 0; i < essais; i++) {
    try {
      const r = await fetchImpl(url);
      if (r.ok) return true;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((ok) => setTimeout(ok, pauseMs));
  }
  return false;
}

export async function run(opts) {
  const { services, attendre, env } = environnementPreview(loadConfig());
  if (services.length === 0) {
    console.log('Aucun service de test pour la preview.');
    return 0;
  }
  const dossier = opts.journaux ?? 'services';
  mkdirSync(dossier, { recursive: true });
  services.forEach((cmd, i) => {
    const fd = openSync(join(dossier, `${i + 1}.log`), 'a');
    const p = spawn(cmd, { shell: true, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, ...env } });
    p.unref();
    console.log(`▶ Service ${i + 1} démarré : ${cmd}`);
  });
  for (const url of attendre) {
    if (!(await attendreAdresse(url))) {
      console.log(`❌ ${url} ne répond pas. Voir ${dossier}/.`);
      return 1;
    }
    console.log(`✅ ${url} répond.`);
  }
  return 0;
}
