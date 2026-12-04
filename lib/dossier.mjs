// Rendu du dossier de preuves : le changement, la démo, les exceptions.
import { slug } from './util.mjs';

const OP = { ADDED: 'Ajoutée', MODIFIED: 'Modifiée', REMOVED: 'Retirée', RENAMED: 'Renommée' };

// Le nom de la revue sur chaque plateforme.
const REVUE = { github: 'PR', gitlab: 'MR' };
// Les plateformes où forge essayer fonctionne : le dossier ne le propose que là.
const ESSAYER = ['github'];

export function renderChangement(changes, revue = 'PR') {
  if (changes.length === 0) return `_Aucun changement OpenSpec : cette ${revue} ne modifie pas le comportement spécifié._`;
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

export function renderDemo({ previewUrl, videos, numero }, plateforme = 'github') {
  const revue = REVUE[plateforme] ?? 'PR';
  const essayer = numero && ESSAYER.includes(plateforme) ? `npx forge essayer ${numero}` : null;
  const out = [];
  if (previewUrl) out.push(`Preview : ${previewUrl}`);
  if (essayer) out.push(`Essayer la ${revue} sur votre poste : \`${essayer}\``);
  if (!previewUrl && !essayer) {
    out.push(videos.length ? '_Preview éphémère : l’application a tourné dans la CI, le temps des scénarios._' : `_Pas de preview pour cette ${revue}._`);
  }
  if (videos.length) {
    // Intégrées (GitLab) : la capture et la vidéo s'affichent dans la note. Sinon (GitHub) : des liens vers les artefacts.
    const integre = videos.some((v) => v.integre);
    out.push('', integre ? 'Chaque scénario joué sur la preview, avec sa capture de fin et sa vidéo :' : 'Une vidéo par scénario joué sur la preview :');
    for (const v of videos) {
      const tete = `${v.ok ? '✅' : '❌'} \`[${v.id}]\` ${v.title}`;
      if (v.integre) {
        out.push('', `#### ${tete}`);
        if (v.capture) out.push('', `![Capture du scénario ${v.id}](${v.capture})`);
        if (v.url) out.push('', `![Vidéo du scénario ${v.id}](${v.url})`);
      } else {
        const liens = [v.url && `[vidéo](${v.url})`, v.capture && `[capture](${v.capture})`].filter(Boolean).join(' · ');
        out.push(`- ${tete} — ${liens}`);
      }
    }
  } else {
    out.push('', '_Aucune vidéo de scénario._');
  }
  return out.join('\n');
}

export function renderExceptions(ex) {
  const blocs = [];
  if (ex.rouges.length) {
    blocs.push(['**Contrôles en rouge**', ...ex.rouges.map((r) => `- ${r.name} : ${r.conclusion}${r.url ? ` ([détail](${r.url}))` : ''}`)].join('\n'));
  }
  if (ex.sensibles.length) {
    blocs.push(['**Chemins sensibles touchés** : session de questions-réponses avec un expert avant la décision', ...ex.sensibles.map((s) => `- ${s.raison} : ${s.files.length} fichier(s)`)].join('\n'));
  }
  if (ex.dependances.length) blocs.push(`**Nouvelles dépendances (${ex.dependances.length})** : ${ex.dependances.map((d) => `\`${d}\``).join(', ')}`);
  if (ex.migrations.length) blocs.push(`**Migrations de données** : ${ex.migrations.map((m) => `\`${m}\``).join(', ')}`);
  if (ex.budget.length) blocs.push(['**Budget dépassé**', ...ex.budget.map((b) => `- ${b}`)].join('\n'));
  return blocs.join('\n\n');
}

/** Le nombre de points à traiter : un par contrôle rouge, par chemin sensible et par dépassement, un pour les dépendances, un pour les migrations. */
export function countExceptions(ex) {
  return ex.rouges.length + ex.sensibles.length + (ex.dependances.length ? 1 : 0) + (ex.migrations.length ? 1 : 0) + ex.budget.length;
}

export function renderDossier({ changes, demo, exceptions, curseur, mesure, plateforme = 'github' }) {
  const n = countExceptions(exceptions);
  const revue = REVUE[plateforme] ?? 'PR';
  const parts = ['## Dossier de preuves', '', `Curseur : **${curseur}**`, '', '### 1. Le changement', '', renderChangement(changes, revue), '', '### 2. La démo', '', renderDemo(demo, plateforme)];
  if (n > 0) parts.push('', `### 3. Les exceptions (${n})`, '', renderExceptions(exceptions));
  if (mesure) parts.push('', '### Mesure', '', mesure);
  parts.push('', '---');
  if (n > 0 && curseur === 'tout-automatique') parts.push("**Décision** : curseur tout automatique, la fusion n'attend pas. Les exceptions ci-dessus sont à examiner après coup ; le retour arrière en un clic reste disponible.");
  else if (n > 0) parts.push('**Décision** : des exceptions sont présentes. Traitez-les, au besoin en interrogeant l’agent (skill « questions »), avant toute fusion.');
  else if (curseur === 'tout-automatique') parts.push('**Décision** : aucune exception. Curseur tout automatique : la fusion et la mise en service partent seules quand les contrôles sont verts.');
  else parts.push(`**Décision** : aucune exception. Curseur jalons : à l'opérateur de décider sur le changement et la démo, en fusionnant la ${revue}. La mise en service attend ensuite son approbation.`);
  return parts.join('\n');
}
