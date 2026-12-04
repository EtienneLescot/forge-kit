// Le contrat de contenu de l'intention, défini une seule fois.
// Le formulaire d'issue est généré à partir de ce contrat (forge formulaire),
// et la Definition of Ready le vérifie sur l'issue.

export const CONTRAT = [
  {
    id: 'probleme',
    label: 'Le problème et la valeur attendue',
    type: 'textarea',
    requis: true,
    aide: 'Quel problème, pour qui, et ce qui change une fois la fonctionnalité en ligne.',
  },
  {
    id: 'dedans',
    label: 'Dans le périmètre',
    type: 'textarea',
    requis: true,
    aide: "Ce que l'intention couvre, en liste.",
    regle: 'liste',
  },
  {
    id: 'dehors',
    label: 'Hors périmètre',
    type: 'textarea',
    requis: true,
    aide: 'Ce qui est explicitement exclu, en liste.',
    regle: 'liste',
  },
  {
    id: 'scenarios',
    label: 'Scénarios métier',
    type: 'textarea',
    requis: true,
    aide: 'Un scénario par bloc, séparés par une ligne vide. Chaque bloc a un titre, puis « Étant donné… », « Quand… », « Alors… ».',
    exemple: 'Réserver une salle libre\nÉtant donné que la salle Atlas est libre mardi de 10 h à 11 h\nQuand je la réserve sur ce créneau\nAlors ma réservation apparaît dans la liste',
    regle: 'scenarios',
  },
  {
    id: 'criteres',
    label: 'Critères de recette',
    type: 'textarea',
    requis: true,
    aide: "Ce que le métier vérifiera sur l'application en ligne, en liste.",
    regle: 'liste',
  },
  {
    id: 'contraintes',
    label: 'Contraintes',
    type: 'textarea',
    requis: true,
    aide: 'Exigences non fonctionnelles : sécurité, accessibilité, performance, données. Écrire « aucune » s’il n’y en a pas.',
  },
  {
    id: 'profil',
    label: 'Profil client',
    type: 'dropdown',
    requis: true,
    options: ['Standard', 'UE', 'Souverain'],
    aide: 'Le profil de modèles autorisé pour ce projet.',
  },
  {
    id: 'appetit_duree',
    label: 'Appétit : durée',
    type: 'input',
    requis: true,
    aide: 'Durée maximale entre « prête » et la mise en ligne, par exemple « 2 h » ou « 45 min ».',
    regle: 'duree',
  },
  {
    id: 'appetit_cout',
    label: 'Appétit : coût IA',
    type: 'input',
    requis: true,
    aide: 'Coût IA maximal du changement, en dollars équivalent API (mesuré par ccusage), par exemple « 15 $ ».',
    regle: 'cout',
  },
  {
    id: 'interface',
    label: "Touche l'interface",
    type: 'dropdown',
    requis: false,
    options: ['Oui', 'Non'],
    aide: "Oui si l'intention change ce que l'utilisateur voit : la Definition of Ready exige alors une maquette.",
  },
  {
    id: 'liens',
    label: 'Story map et maquettes',
    type: 'textarea',
    requis: false,
    aide: "Liens vers le story map et les maquettes, ou la maquette en image. Obligatoire si l'intention touche l'interface.",
    regle: 'maquette',
  },
];

/** Une maquette : une image dans le corps, ou un lien. */
export function contientMaquette(texte) {
  return /!\[[^\]]*\]\([^)]+\)|<img\s[^>]*src=|https?:\/\/\S+/i.test(texte ?? '');
}

const VIDE = /^(_No response_|aucune réponse|)$/i;

/** Lit le corps d'une issue créée par le formulaire (sections « ### Libellé »). */
export function parseIssueBody(body) {
  const sections = {};
  let current = null;
  // Les consignes du modèle GitLab sont en commentaires HTML : elles ne comptent pas comme une réponse.
  const texte = (body ?? '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  for (const line of texte.split('\n')) {
    const h = /^###\s+(.+?)\s*$/.exec(line);
    if (h) {
      current = h[1];
      sections[current] = [];
      continue;
    }
    if (current) sections[current].push(line);
  }
  const values = {};
  for (const champ of CONTRAT) {
    const raw = sections[champ.label];
    const text = raw ? raw.join('\n').trim() : null;
    values[champ.id] = text === null || VIDE.test(text) ? null : text;
  }
  return values;
}

export function parseDuree(text) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(min|minutes?|h|heures?)\s*$/i.exec(text ?? '');
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return /^h/i.test(m[2]) ? n * 60 : n;
}

export function parseCout(text) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(\$|usd|dollars?)\s*$/i.exec(text ?? '');
  return m ? Number(m[1].replace(',', '.')) : null;
}

export function parseScenarios(text) {
  const blocs = (text ?? '')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocs.map((b) => ({
    texte: b,
    quand: /(^|\n)\s*[-*]?\s*(\*\*)?(quand|when)\b/i.test(b),
    alors: /(^|\n)\s*[-*]?\s*(\*\*)?(alors|then)\b/i.test(b),
  }));
}

function lignes(text) {
  return (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
}

/** La Definition of Ready : ce qui manque pour qu'une intention passe au build. */
export function definitionOfReady(body) {
  const v = parseIssueBody(body);
  const manques = [];
  if (v.interface === 'Oui' && !contientMaquette(v.liens)) {
    manques.push("L'intention touche l'interface : « Story map et maquettes » doit contenir la maquette (une image ou un lien).");
  }
  for (const champ of CONTRAT) {
    const val = v[champ.id];
    if (champ.requis && !val) {
      manques.push(`« ${champ.label} » est vide.`);
      continue;
    }
    if (!val) continue;
    if (champ.regle === 'liste' && lignes(val).length === 0) manques.push(`« ${champ.label} » ne contient aucun élément.`);
    if (champ.regle === 'duree' && parseDuree(val) === null) manques.push(`« ${champ.label} » doit être une durée comme « 2 h » ou « 45 min » (lu : « ${val} »).`);
    if (champ.regle === 'cout' && parseCout(val) === null) manques.push(`« ${champ.label} » doit être un montant comme « 15 $ » (lu : « ${val} »).`);
    if (champ.type === 'dropdown' && !champ.options.includes(val)) manques.push(`« ${champ.label} » doit valoir ${champ.options.join(', ')} (lu : « ${val} »).`);
    if (champ.regle === 'scenarios') {
      const sc = parseScenarios(val);
      if (sc.length === 0) manques.push('Aucun scénario métier.');
      sc.forEach((s, i) => {
        const absents = [!s.quand && '« Quand »', !s.alors && '« Alors »'].filter(Boolean);
        if (absents.length) manques.push(`Le scénario ${i + 1} n'a pas de ${absents.join(' ni de ')}.`);
      });
    }
  }
  return { ok: manques.length === 0, manques, valeurs: v };
}

/** Le formulaire d'issue GitHub, généré à partir du contrat. */
export function issueForm() {
  const q = (s) => JSON.stringify(s);
  const out = [
    'name: Intention',
    'description: Une intention prête à passer au build (contrat de contenu de forge-kit)',
    'title: "Intention : "',
    'labels: ["intention"]',
    'body:',
    '  - type: markdown',
    '    attributes:',
    '      value: |',
    '        Une intention décrit un résultat attendu, en langage métier. Elle ne parle pas de code.',
    '        Un contrôle automatique vérifie la Definition of Ready dès la création, puis à chaque modification.',
  ];
  for (const c of CONTRAT) {
    out.push(`  - type: ${c.type}`, `    id: ${c.id}`, '    attributes:', `      label: ${q(c.label)}`, `      description: ${q(c.aide)}`);
    if (c.options) {
      out.push('      options:');
      for (const o of c.options) out.push(`        - ${q(o)}`);
    }
    if (c.exemple) out.push(`      placeholder: ${q(c.exemple)}`);
    out.push('    validations:', `      required: ${c.requis}`);
  }
  return `${out.join('\n')}\n`;
}

/**
 * Le modèle d'issue GitLab, généré à partir du même contrat : une section « ### Libellé » par champ,
 * les consignes en commentaires HTML (ignorés par la Definition of Ready), et l'étiquette posée
 * par une action rapide.
 */
export function issueMarkdown() {
  const out = [
    '<!-- Une intention décrit un résultat attendu, en langage métier. Elle ne parle pas de code. -->',
    '<!-- Titre : « Intention : … ». La Definition of Ready se vérifie avec `npx forge dor --issue <numéro>`. -->',
    '',
  ];
  for (const c of CONTRAT) {
    const consignes = [c.aide, c.requis ? 'Obligatoire.' : 'Facultatif.'];
    if (c.options) consignes.push(`Une valeur parmi : ${c.options.join(', ')}.`);
    if (c.exemple) consignes.push(`Exemple :\n${c.exemple}`);
    out.push(`### ${c.label}`, '', `<!-- ${consignes.join(' ')} -->`, '', '');
  }
  out.push('/label ~intention');
  return `${out.join('\n')}\n`;
}
