// Le design system dans le code : les couleurs, les polices et les espacements passent par les tokens.
// - `forge tokens --css` génère la feuille de style des tokens (propriétés CSS) depuis les tokens DTCG ;
// - `forge tokens` vérifie que le code n'écrit aucune valeur en dur hors des tokens, et que la feuille est à jour.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../config.mjs';
import { listFiles, matchesAny, report } from '../util.mjs';

const ENTETE = '/* Généré par `npx forge tokens --css` depuis les tokens du design system. Ne pas modifier à la main. */';

const nomCss = (chemin) => `--${chemin.map((s) => s.replace(/[^A-Za-z0-9-]+/g, '-')).join('-')}`;

/** Les tokens DTCG à plat : chemin, type et valeur, les types hérités des groupes. */
export function aplatir(arbre, chemin = [], typeParent = null) {
  const out = [];
  const type = arbre.$type ?? typeParent;
  for (const [cle, val] of Object.entries(arbre)) {
    if (cle.startsWith('$') || val === null || typeof val !== 'object') continue;
    if ('$value' in val) out.push({ chemin: [...chemin, cle], type: val.$type ?? type, valeur: val.$value });
    else out.push(...aplatir(val, [...chemin, cle], type));
  }
  return out;
}

/** La valeur CSS d'un token : les alias `{groupe.token}` deviennent des var(), les dimensions et les polices sont écrites en CSS. */
export function valeurCss(valeur, type) {
  if (typeof valeur === 'string') {
    const alias = /^\{([^}]+)\}$/.exec(valeur.trim());
    return alias ? `var(${nomCss(alias[1].split('.'))})` : valeur;
  }
  if (typeof valeur === 'number') return type === 'dimension' ? `${valeur}px` : String(valeur);
  if (Array.isArray(valeur)) {
    if (type === 'fontFamily' || valeur.every((v) => typeof v === 'string')) {
      return valeur.map((f) => (/^[\w-]+$/.test(f) ? f : `"${f}"`)).join(', ');
    }
    return valeur.map((v) => valeurCss(v, type)).join(', ');
  }
  if (valeur && typeof valeur === 'object') {
    if ('value' in valeur && 'unit' in valeur) return `${valeur.value}${valeur.unit}`;
    if (type === 'shadow') {
      const v = (k) => valeurCss(valeur[k] ?? 0, 'dimension');
      return `${v('offsetX')} ${v('offsetY')} ${v('blur')} ${v('spread')} ${valeurCss(valeur.color ?? 'transparent', 'color')}`;
    }
  }
  return null;
}

/** La feuille de style générée depuis les tokens DTCG. */
export function genererCss(tokens) {
  const lignes = aplatir(tokens)
    .map((t) => [nomCss(t.chemin), valeurCss(t.valeur, t.type)])
    .filter(([, v]) => v !== null)
    .map(([n, v]) => `  ${n}: ${v};`);
  return `${ENTETE}\n:root {\n${lignes.join('\n')}\n}\n`;
}

const HEX = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\\b';
const FONCTION_COULEUR = '\\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\\(';
const COULEUR_CSS = new RegExp(`${HEX}|${FONCTION_COULEUR}`);
// Dans le code TS/JS, une couleur dans une chaîne, un style ou une classe utilitaire (`bg-[#…]`).
const COULEUR_CODE = new RegExp(`(?:['"\`(\\[:,\\s])(?:${HEX}|${FONCTION_COULEUR})`);
const ESPACEMENT = /^(?:margin|padding|gap|row-gap|column-gap)(?:-[a-z-]+)?$/;
const LONGUEUR = /(?<![\w-])-?\d*\.?\d+(?:px|rem|em)\b/;

const sansCommentaires = (texte) => texte.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const horsVar = (valeur) => valeur.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '');

/** Les valeurs écrites en dur dans une feuille de style : couleurs, polices, espacements. */
export function verifierCss(texte) {
  const out = [];
  sansCommentaires(texte)
    .split('\n')
    .forEach((ligne, i) => {
      for (const decl of ligne.split(';')) {
        // Ce qui suit la dernière accolade ouvrante, jusqu'à la fermante : la déclaration, sans le sélecteur.
        const corps = decl.slice(decl.lastIndexOf('{') + 1).split('}')[0];
        const m = /^\s*([a-zA-Z-]+)\s*:\s*(.+?)\s*$/.exec(corps);
        if (!m || m[1].startsWith('--')) continue;
        const [, prop, valeur] = m;
        const reste = horsVar(valeur);
        if (COULEUR_CSS.test(reste)) out.push({ ligne: i + 1, quoi: `couleur écrite en dur (${prop}: ${valeur})` });
        else if (prop === 'font-family' && !/^(inherit|initial|unset|revert)$/.test(reste.trim()) && reste.trim())
          out.push({ ligne: i + 1, quoi: `police écrite en dur (${prop}: ${valeur})` });
        else if (ESPACEMENT.test(prop) && LONGUEUR.test(reste)) out.push({ ligne: i + 1, quoi: `espacement écrit en dur (${prop}: ${valeur})` });
      }
    });
  return out;
}

/** Les valeurs écrites en dur dans du code TS/JS : couleurs et polices. */
export function verifierCode(texte) {
  const out = [];
  texte.split('\n').forEach((ligne, i) => {
    const sansAncres = ligne.replace(/href=["'`]#[^"'`]*["'`]/g, '');
    if (COULEUR_CODE.test(sansAncres)) out.push({ ligne: i + 1, quoi: 'couleur écrite en dur' });
    else if (/fontFamily\s*:\s*['"`]/.test(ligne)) out.push({ ligne: i + 1, quoi: 'police écrite en dur' });
  });
  return out;
}

/** Le contrôle : le code respecte les tokens, et la feuille générée est à jour. */
export function check(root, cfg) {
  const { tokens, css, sources } = cfg.design;
  if (!existsSync(join(root, tokens))) return null;
  const problems = [];
  let attendu;
  try {
    attendu = genererCss(JSON.parse(readFileSync(join(root, tokens), 'utf8')));
  } catch (e) {
    return [`${tokens} n'est pas un JSON valide : ${e.message}`];
  }
  const actuel = existsSync(join(root, css)) ? readFileSync(join(root, css), 'utf8') : null;
  if (actuel !== attendu) problems.push(`${css} n'est pas à jour avec ${tokens} : lancez \`npx forge tokens --css\`.`);
  for (const f of listFiles(root, sources)) {
    if (f === css || f.startsWith('design/') || matchesAny(f, cfg.tests)) continue;
    const texte = readFileSync(join(root, f), 'utf8');
    const trouves = /\.(css|scss)$/.test(f) ? verifierCss(texte) : verifierCode(texte);
    for (const t of trouves) problems.push(`${f}:${t.ligne} : ${t.quoi}. Utilisez un token du design system.`);
  }
  return problems;
}

export async function run(opts) {
  const root = process.cwd();
  const cfg = loadConfig(root);
  if (opts.css) {
    const { tokens, css } = cfg.design;
    if (!existsSync(join(root, tokens))) throw new Error(`${tokens} introuvable`);
    writeFileSync(join(root, css), genererCss(JSON.parse(readFileSync(join(root, tokens), 'utf8'))));
    console.log(`✅ ${css} généré depuis ${tokens}.`);
    return 0;
  }
  const problems = check(root, cfg);
  if (problems === null) {
    console.log(`✅ Design : pas de design system (${cfg.design.tokens} absent), rien à vérifier.`);
    return 0;
  }
  return report('Design', problems, 'les couleurs, polices et espacements passent par les tokens');
}
