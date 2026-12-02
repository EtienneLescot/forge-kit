// Regénère les fichiers gérés à partir du kit et des distributions installés.
// Avec --verifier, ne touche à rien et échoue si un fichier géré a été modifié à la main,
// manque ou n'est plus produit par aucune couche (contrôle « socle / gabarit »).
import { ecarts, fichiersGeres, synchroniser, versionDuKit } from '../gabarit.mjs';
import { report } from '../util.mjs';

export async function run(opts) {
  const root = process.cwd();
  const ref = opts.ref ?? versionDuKit();
  const attendus = fichiersGeres(root, { ref, plateforme: opts.plateforme });
  if (opts.verifier) {
    const problemes = ecarts(root, attendus).map(({ rel, etat }) => `${rel} : ${etat}`);
    const code = report('Fichiers gérés', problemes, `${attendus.size} fichier(s) conformes à forge-kit ${ref} et à ses distributions`);
    if (code) console.log('   Ces fichiers ne se modifient pas à la main : lancez `npx forge sync`, puis committez le résultat.');
    return code;
  }
  const { ecrits, supprimes } = synchroniser(root, attendus);
  console.log(`✅ ${ecrits.length} fichier(s) géré(s) à jour avec forge-kit ${ref}${supprimes.length ? `, ${supprimes.length} supprimé(s) : ${supprimes.join(', ')}` : ''}.`);
  return 0;
}
