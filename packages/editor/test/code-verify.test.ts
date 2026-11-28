// @vitest-environment node
/**
 * Verificar do editor com as opções que só a página sabe (L10 — Pedido 2 da L03): a mensagem `options` do protocolo do
 * Worker leva `scriptVars` (os literais de `ctx.vars.get/set` dos scripts carregados — `code/exports.ts`) e `tables`
 * (as LIDAS) ao `verifyProject`. Projeto SINTÉTICO (a fixture `logic` + uma variável que só um script escreve).
 */
import { describe, expect, it } from 'vitest';
import { scriptVarsOf } from '../src/code/exports.ts';
import { createVerifyEngine } from '../src/verify/engine.ts';
import { createVerifyRunner } from '../src/verify/runner.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { logicDoc } from './logic-support.ts';

/** A fixture `logic` com "Moedas", LIDA numa condição e escrita SÓ pelo script do minigame. */
function docWithScriptVar(scriptText: string | null): EditorDoc {
  const base = logicDoc({ tables: true });
  const project = {
    ...base.project,
    variables: [
      ...base.project.variables,
      { name: 'Moedas', scope: 'series' as const, type: 'number' as const, initial: 0 },
    ],
  };
  const s1 = base.slides['jogo.s1']!;
  const slides = {
    ...base.slides,
    'jogo.s1': { ...s1, objects: s1.objects.map((o, i) => (i === 0 ? { ...o, visibleWhen: 'Moedas >= 1' } : o)) },
  };
  const files = scriptText === null ? {} : { 'scripts/heli.ts': scriptText };
  return { ...base, project, slides, files };
}

const codes = (issues: readonly { code: string; message?: string }[], code: string) =>
  issues.filter((i) => i.code === code && JSON.stringify(i).includes('Moedas')).length;

describe('Verificar com scriptVars e tables (Pedido 2 da L03)', () => {
  it('o motor usa as opções da mensagem `options`; o runner manda quando mudam', async () => {
    const read = docWithScriptVar("export default (ctx) => { ctx.vars.set('Moedas', 1); return {}; };\n");
    expect(scriptVarsOf(read)).toEqual({ reads: [], writes: ['Moedas'] });
    const unread = docWithScriptVar(null);
    expect(scriptVarsOf(unread)).toBe('any');

    // o motor direto: com writes = ['Moedas'] não acusa "lida e nunca escrita"; com nada escrito, acusa
    const run = async (doc: EditorDoc) => {
      const runner = createVerifyRunner({ createWorker: () => null });
      const r = await runner.verify(doc);
      runner.dispose();
      return r.result.issues;
    };
    const withScript = await run(read);
    expect(codes(withScript, 'logic.varNeverWritten')).toBe(0);
    const noWrites = docWithScriptVar("export default (ctx) => { ctx.vars.get('Moedas'); return {}; };\n");
    expect(scriptVarsOf(noWrites)).toEqual({ reads: ['Moedas'], writes: [] });
    const flagged = await run(noWrites);
    expect(codes(flagged, 'logic.varNeverWritten')).toBe(1);
    // script do módulo não lido = 'any': as regras de variável ficam desligadas
    expect(codes(await run(unread), 'logic.varNeverWritten')).toBe(0);

    // o protocolo: `options` chega ao motor
    const engine = createVerifyEngine();
    expect(engine.handle({ type: 'project', project: noWrites.project })).toBeNull();
    expect(
      engine.handle({ type: 'slides', slides: Object.values(noWrites.slides).filter((x) => !!x) as never }),
    ).toBeNull();
    expect(engine.handle({ type: 'options', options: { scriptVars: 'any' } })).toBeNull();
    expect(codes(engine.run().issues, 'logic.varNeverWritten')).toBe(0);
    engine.handle({ type: 'options', options: { scriptVars: { reads: [], writes: [] } } });
    expect(codes(engine.run().issues, 'logic.varNeverWritten')).toBe(1);
  });
});
