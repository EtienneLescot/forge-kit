// Sert un site statique construit (par exemple le dossier `out` d'un export Next.js) :
// la preview en CI et l'essai sur le poste, sans dépendance.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { loadConfig } from '../config.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Le fichier à servir pour un chemin d'URL, comme GitHub Pages : le fichier lui-même,
 * puis `chemin.html`, puis `chemin/index.html`. Null hors du dossier ou si rien ne correspond.
 */
export function fichierPour(racine, urlPath) {
  let chemin;
  try {
    chemin = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  const base = resolve(racine);
  const cible = normalize(join(base, chemin));
  if (cible !== base && !cible.startsWith(base + sep)) return null;
  const candidats = [cible, `${cible}.html`, join(cible, 'index.html')];
  return candidats.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

export function serveur(racine) {
  return createServer((req, res) => {
    const f = fichierPour(racine, req.url ?? '/');
    const introuvable = f ? null : fichierPour(racine, '/404.html');
    const servi = f ?? introuvable;
    if (!servi) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Introuvable');
      return;
    }
    res.writeHead(f ? 200 : 404, { 'content-type': TYPES[extname(servi).toLowerCase()] ?? 'application/octet-stream' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(servi).pipe(res);
  });
}

export async function run(opts) {
  const dossier = opts._[0] ?? loadConfig().site.dossier;
  if (!existsSync(dossier)) throw new Error(`le dossier « ${dossier} » n'existe pas : construisez le site d'abord`);
  const port = Number(opts.port ?? process.env.PORT ?? 3000);
  await new Promise((ok) => serveur(dossier).listen(port, ok));
  console.log(`✅ Site statique « ${dossier} » servi sur http://localhost:${port}`);
  return new Promise(() => {});
}
