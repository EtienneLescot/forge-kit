// Cloisonnement : le socle est générique. Il ne cite aucune organisation, ni ses
// outils internes, ni ses clients ; tout cela vit dans des surcouches privées.
// Les termes refusés sont rangés ici sous forme d'empreintes SHA-256, pour ne pas
// les écrire en clair dans le dépôt. Pour en ajouter un, mettez son empreinte, en
// minuscules : node -e "console.log(require('crypto').createHash('sha256').update('terme').digest('hex'))"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));

const EMPREINTES_REFUSEES = new Set([
  '91bea028ca3a53c88222e5a1aee51e1ccc727e2424a057ca1b38bd1d7e8ece4b',
  '677562c4990949fb8e8c2f8166f80d8151a4a1c0e0679ac24d454633c1709c29',
  'ff7e6a5cd928c5a56a20e94ac46cc0f9876a05ff3b0c0db9c63e15b4543fd5a9',
  'eadcb38128f877ba1f6b744b2dc25125b25773ae7b922e561ed3eb944ae2cb06',
  'd13bfdcf62fb94bac0fdd6da73a6720c8a42541a3db62e67c7e55782cb84bb49',
  'a0d51961cdad77cbc5cafc2ebc5f5f7db5fde79b6a3b1f40ec743ed77e9a0038',
  'aca2e7ccb5d06d543cbd095805de49e040c79ee42094746a2f02388b118986f2',
]);

const empreinte = (mot) => createHash('sha256').update(mot).digest('hex');

// Renvoie les numéros des lignes qui contiennent un mot dont l'empreinte est refusée.
// Un mot est une suite de lettres et de chiffres : « Nom.com », « nom-outil » et « NOM »
// donnent tous le mot « nom ».
function lignesFautives(texte, empreintes) {
  const lignes = [];
  texte.split('\n').forEach((ligne, i) => {
    const mots = ligne.toLowerCase().split(/[^\p{L}\p{N}]+/u);
    if (mots.some((mot) => mot && empreintes.has(empreinte(mot)))) lignes.push(i + 1);
  });
  return lignes;
}

test('le détecteur repère un terme refusé, quelles que soient la casse et la ponctuation', () => {
  const refuses = new Set([empreinte('exempleinterdit')]);
  const texte = 'une ligne propre\nvoir https://Exempleinterdit.com/outil\nexempleinterditbis reste permis';
  assert.deepEqual(lignesFautives(texte, refuses), [2]);
});

test('aucun fichier suivi du kit ne cite une organisation, ses outils internes ou ses clients', () => {
  const fichiers = execFileSync('git', ['ls-files', '-z'], { cwd: RACINE, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  assert.ok(fichiers.length > 0, 'git ls-files ne renvoie aucun fichier');

  const fautes = [];
  for (const fichier of fichiers) {
    const contenu = readFileSync(join(RACINE, fichier));
    if (contenu.subarray(0, 8000).includes(0)) continue; // fichier binaire
    for (const ligne of lignesFautives(contenu.toString('utf8'), EMPREINTES_REFUSEES)) {
      fautes.push(`${fichier}:${ligne}`);
    }
  }

  assert.deepEqual(
    fautes,
    [],
    `Le socle doit rester générique. Ces lignes citent un terme réservé aux surcouches privées :\n${fautes.join('\n')}`,
  );
});
