// Rendu du dossier de preuves : le changement, la démo, les exceptions.
import { slug } from './util.mjs';

const OP = { ADDED: 'Ajoutée', MODIFIED: 'Modifiée', REMOVED: 'Retirée', RENAMED: 'Renommée' };

export function renderChangement(changes) {
  if (changes.length === 0) return "_Aucun changement OpenSpec : cette PR ne modifie pas le comportement spécifié._";
  const out = [];
  for (const c of changes) {
    const ref = c.intention?.data?.numero ? ` — intention #${c.intention.data.numero}` : '';
    out.push(`**Changement \`${c.name}\`**${ref}`);
    for (const cap of c.capabilities) {
      out.push('', `Capacité \`${cap.capability}\``);
      for (const d of cap.deltas) {
        out.push('', `- **${OP[d.op]}** : ${d.requirement}`);
        if (d.text && d.op !== 'REMOVED') out.push(`  ${d.text.split('\n').join(' ')}`);
        for (const s of d.scenarios) {
          const steps = s.text
            .split('\n')
            .map((l) => l.replace(/^\s*-\s*/, '').trim())
            .filter(Boolean)
            .join(' · ');
          out.push(`  - _${s.name}_ \`[${cap.capability}/${slug(s.name)}]\` : ${steps}`);
        }
      }
    }
  }
  return out.join('\n');
}

export function renderDemo({ previewUrl, videos }) {
  const out = [];
  out.push(previewUrl ? `Preview : ${previewUrl}` : '_Pas de preview pour cette PR._');
  if (videos.length) {
    out.push('', 'Une vidéo par scénario joué sur la preview :');
    for (const v of videos) out.push(`- ${v.ok ? '✅' : '❌'} \`[${v.id}]\` ${v.title} — [vidéo](${v.url})`);
  } else {
    out.push('', '_Aucune vidéo de scénario._');
  }
  return out.join('\n');
}

export function renderExceptions(ex) {
  const out = [];
  if (ex.rouges.length) {
    out.push('**Contrôles en rouge**');
    for (const r of ex.rouges) out.push(`- ${r.name} : ${r.conclusion}${r.url ? ` ([détail](${r.url}))` : ''}`);
  }
  if (ex.sensibles.length) {
    out.push('**Chemins sensibles touchés** : session de questions-réponses avec un expert avant la décision');
    for (const s of ex.sensibles) out.push(`- ${s.raison} : ${s.files.length} fichier(s)`);
  }
  if (ex.dependances.length) out.push(`**Nouvelles dépendances** : ${ex.dependances.map((d) => `\`${d}\``).join(', ')}`);
  if (ex.migrations.length) out.push(`**Migrations de données** : ${ex.migrations.map((m) => `\`${m}\``).join(', ')}`);
  if (ex.budget.length) {
    out.push('**Budget dépassé**');
    for (const b of ex.budget) out.push(`- ${b}`);
  }
  return out.join('\n');
}

export function countExceptions(ex) {
  return ex.rouges.length + ex.sensibles.length + ex.dependances.length + ex.migrations.length + ex.budget.length;
}

export function renderDossier({ changes, demo, exceptions, curseur, mesure }) {
  const n = countExceptions(exceptions);
  const parts = ['## Dossier de preuves', '', `Curseur : **${curseur}**`, '', '### 1. Le changement', '', renderChangement(changes), '', '### 2. La démo', '', renderDemo(demo)];
  if (n > 0) parts.push('', `### 3. Les exceptions (${n})`, '', renderExceptions(exceptions));
  if (mesure) parts.push('', '### Mesure', '', mesure);
  parts.push('', '---');
  if (n > 0) parts.push('**Décision** : des exceptions sont présentes. Traitez-les, au besoin en interrogeant l’agent (skill « questions »), avant toute fusion.');
  else if (curseur === 'tout-automatique') parts.push('**Décision** : aucune exception. Curseur tout automatique : la fusion et la mise en ligne partent seules quand les contrôles sont verts.');
  else parts.push("**Décision** : aucune exception. Curseur jalons : à l'opérateur de décider sur le changement et la démo, en fusionnant la PR. La mise en production attend ensuite son approbation.");
  return parts.join('\n');
}
