// La consommation de l'opérateur compte aussi les sous-agents de Claude Code,
// rangés dans <projet>/<session>/subagents/agent-*.jsonl, et en montre la part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { consommation, corpsConsommation, reponses, sousAgents, tracesSousAgents } from '../lib/commands/mesure.mjs';

const reponse = (id, requete, usage) =>
  JSON.stringify({ type: 'assistant', requestId: requete, message: { id, model: 'claude-opus-5-5', usage } });

function projets(files) {
  const racine = mkdtempSync(join(tmpdir(), 'forge-projets-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(racine, rel)), { recursive: true });
    writeFileSync(join(racine, rel), text);
  }
  return racine;
}

// Le relecteur répond deux fois ; la première réponse est écrite une fois par bloc de contenu.
const RELECTEUR = [
  JSON.stringify({ type: 'user', message: { content: 'Relis la revue.' } }),
  reponse('msg_1', 'req_1', { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 300, cache_read_input_tokens: 0 }),
  reponse('msg_1', 'req_1', { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 300, cache_read_input_tokens: 0 }),
  reponse('msg_2', 'req_2', { input_tokens: 5, output_tokens: 15, cache_creation_input_tokens: 0, cache_read_input_tokens: 650 }),
].join('\n');

const RACINE = projets({
  'projet/S1.jsonl': reponse('msg_0', 'req_0', { input_tokens: 1, output_tokens: 1 }),
  'projet/S1/subagents/agent-a1.jsonl': RELECTEUR,
  'projet/S1/subagents/agent-a1.meta.json': '{}',
  'projet/S1/tool-results/sortie.txt': 'sans rapport',
  'projet/S2.jsonl': reponse('msg_9', 'req_9', { input_tokens: 1, output_tokens: 1 }),
});

test('les traces des sous-agents se trouvent sous le dossier de leur session', () => {
  assert.deepEqual(tracesSousAgents('S1', RACINE), [join(RACINE, 'projet', 'S1', 'subagents', 'agent-a1.jsonl')]);
  assert.deepEqual(tracesSousAgents('S2', RACINE), []);
  assert.deepEqual(tracesSousAgents('S1', join(RACINE, 'absente')), []);
});

test('chaque réponse d’un sous-agent compte une fois, par identifiant de message et de requête', () => {
  const r = reponses(tracesSousAgents('S1', RACINE));
  assert.equal(r.lignes.length, 2);
  assert.equal(r.tokens, 10 + 20 + 300 + 5 + 15 + 650);
});

test('ccusage chiffre les sous-agents comme une session ordinaire, lue dans un dossier à part', () => {
  let lu = null;
  const mesurer = (id, env) => {
    const trace = join(env.CLAUDE_CONFIG_DIR, 'projects', 'sous-agents', `${id}.jsonl`);
    lu = { id, lignes: readFileSync(trace, 'utf8').trim().split('\n').length, dossier: env.CLAUDE_CONFIG_DIR };
    return { cost: 0.8, tokens: 1000, models: ['claude-opus-5-5'] };
  };
  assert.deepEqual(sousAgents('S1', { racine: RACINE, mesurer }), { traces: 1, cost: 0.8, tokens: 1000, models: ['claude-opus-5-5'] });
  assert.equal(lu.id, 'S1');
  assert.equal(lu.lignes, 2);
  assert.equal(existsSync(lu.dossier), false, 'le dossier temporaire est retiré');
});

test('si ccusage échoue sur les sous-agents, leurs jetons restent comptés, sans coût', () => {
  const echec = () => {
    throw new Error('ccusage introuvable\ndétail');
  };
  const r = sousAgents('S1', { racine: RACINE, mesurer: echec });
  assert.equal(r.cost, null);
  assert.equal(r.tokens, 1000);
  assert.equal(r.erreur, 'ccusage introuvable');
  // ccusage qui ne compte rien n'est pas cru sur parole.
  assert.equal(sousAgents('S1', { racine: RACINE, mesurer: () => ({ cost: 0, tokens: 0, models: [] }) }).cost, null);
});

test('le commentaire publié montre la part des sous-agents, que le total de ccusage compte déjà', () => {
  // ccusage session --id lit toutes les traces de la session, sous-agents compris : son total ne reçoit rien de plus.
  const mesurer = (id, env) => (env?.CLAUDE_CONFIG_DIR ? { cost: 0.8, tokens: 690000, models: [] } : { cost: 2, tokens: 1000000, models: [] });
  const data = consommation(['S1', 'S2'], { racine: RACINE, mesurer });
  assert.equal(data.cost, 4);
  assert.equal(data.tokens, 2000000);
  assert.deepEqual({ ...data.sous_agents }, { cost: 0.8, tokens: 690000, traces: 1, non_chiffres: 0 });
  const corps = corpsConsommation(data);
  assert.match(corps, /Coût IA \(équivalent API, ccusage\) : \*\*4\.00 \$\*\*/);
  assert.match(corps, /Dont sous-agents : 0\.80 \$ \(20 %\) · 690.000 jetons \(35 %\) · 1 sous-agent\(s\)/);
  // Le dossier de preuves et la mesure lisent le premier « cost » et le premier « tokens » : ceux du total.
  assert.equal(Number(/"cost":\s*([\d.]+)/.exec(corps)[1]), data.cost);
  assert.equal(Number(/"tokens":\s*(\d+)/.exec(corps)[1]), data.tokens);
});

test('sans sous-agent, le commentaire le dit', () => {
  const data = consommation(['S2'], { racine: RACINE, mesurer: () => ({ cost: 0.1, tokens: 10, models: [] }) });
  assert.match(corpsConsommation(data), /Aucun sous-agent\./);
});
