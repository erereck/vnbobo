// @vitest-environment node
/**
 * W17 — conserto do grupo editor, parte da LÓGICA SEM CÓDIGO (projetos SINTÉTICOS do editor e a fixture `logic`):
 * - codigo-01: Excluir slide leva `visited("excluído")` ao MESMO destino dos links e dos saves (o slide que ficou no
 *   lugar) e diz na barra; sem destino (ou com os links mantidos), avisa; o recorte devolve ao colar;
 * - codigo-05: trocar o TIPO da variável converte as comparações (`pontos == "10"` → `pontos == 10`) e o construtor
 *   acusa a comparação com outro tipo (vermelho);
 * - codigo-06: variável (e tabela) usada só por script conta como USO — o Excluir recusa e a grade mostra;
 * - codigo-09: "1.500" no construtor é 1500, como na grade de Variáveis.
 */
import { contextFromRecord, evalExpr, isTruthy, type Slide, type VariableDef } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { conditionText, exprProblem, literalFor, parseCondition, retypeExpr } from '../src/actions/condition.ts';
import { runCommand, type CommandResult, type DocCommand } from '../src/doc/command.ts';
import { deleteTable } from '../src/doc/commands/data.ts';
import { deleteLinkPlan, deleteSlides } from '../src/doc/commands/slides.ts';
import {
  addVariable,
  deleteVariable,
  updateVariable,
  usesSummary,
  variableUseCounts,
  variableUses,
} from '../src/doc/commands/variables.ts';
import { retargetSlideLiterals } from '../src/doc/commands/visited-refs.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { docProblems, syntheticProject } from './doc-fixture.ts';
import { logicDoc } from './logic-support.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid();
const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A): CommandResult =>
  runCommand(doc, cmd, args, { selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });

/** O hub `a.s5` com "Seguir" ativo só depois de visitar a.s6 e a.s8 (o construtor "visitou os slides…"). */
function hubDoc(): EditorDoc {
  const { project, sections } = syntheticProject();
  const cond = conditionText({ kind: 'visitedAll', slides: ['a.s6', 'a.s8'] }, project.variables);
  const hub = sections.flatMap((s) => s.slides).find((s) => s.id === 'a.s5') as Slide;
  hub.objects[1] = { ...hub.objects[1]!, enabledWhen: cond } as never;
  return createDoc(project, sections);
}
const enabledOf = (doc: EditorDoc): string | undefined =>
  (doc.slides['a.s5']!.objects[1] as { enabledWhen?: string }).enabledWhen;

describe('W17 codigo-01 — Excluir slide × "visitou o slide…"', () => {
  it('retarget: a condição vai ao slide que ficou no lugar (o mesmo do redirecionamento dos saves) e a barra diz', () => {
    const doc = hubDoc();
    const r = run(doc, deleteSlides, { ids: ['a.s6'], references: 'retarget' });
    const to = r.doc.project.redirects?.slides?.['a.s6'];
    expect(to).toBe('a.s7');
    expect(enabledOf(r.doc)).toBe('visited("a.s7") and visited("a.s8")');
    expect(r.messages.join(' ')).toMatch(/condição "visitou o slide" passou a olhar o slide que ficou no lugar/);
    expect(r.notes.join(' ')).toMatch(/visitou o slide/);
    expect(docProblems(r.doc)).toEqual([]);
  });

  it('a interface corrige mesmo sem link: o plano conta as condições (`cites`)', () => {
    const doc = hubDoc();
    // tira o link do botão para a.s6 (só a condição cita)
    const hub = doc.slides['a.s5']!;
    const noLink = { ...hub, objects: [{ ...hub.objects[0]!, on: { click: [] } }, ...hub.objects.slice(1)] } as Slide;
    const d2 = { ...doc, slides: { ...doc.slides, 'a.s5': noLink } };
    const plan = deleteLinkPlan(d2, { ids: ['a.s6'] });
    expect(plan?.total).toBe(0);
    expect(plan?.cites).toBe(1);
  });

  it('links mantidos (o padrão do comando): avisa que a condição nunca vai valer', () => {
    const r = run(hubDoc(), deleteSlides, { ids: ['a.s6'] });
    expect(enabledOf(r.doc)).toContain('"a.s6"');
    expect(r.messages.join(' ')).toMatch(/"visitou o slide…" do slide excluído: a condição nunca vai valer/);
  });

  it('o texto: só o literal do excluído muda (aspas simples e outras chamadas ficam)', () => {
    const map = new Map([['a.s6', 'a.s7'] as const]);
    expect(retargetSlideLiterals(`visited('a.s6') or slide() == "a.s6"`, map).text).toBe(
      `visited("a.s7") or slide() == "a.s6"`,
    );
    expect(retargetSlideLiterals('visited("a.s6")', new Map([['a.s6', null]]))).toMatchObject({
      broken: 1,
      changed: 0,
    });
  });
});

describe('W17 codigo-05 — trocar o tipo da variável', () => {
  const asText: VariableDef = { name: 'pontos', type: 'string', initial: '', scope: 'series' };
  const asNumber: VariableDef = { name: 'pontos', type: 'number', initial: 0, scope: 'series' };

  it('Texto → Número: "pontos é igual a 10" passa a valer com pontos = 10; o construtor mostra 10', () => {
    let doc = run(hubDoc(), addVariable, { name: 'pontos', type: 'string' }).doc;
    const stored = conditionText({ kind: 'compare', variable: 'pontos', op: '==', value: '10' }, [asText]);
    expect(stored).toBe('pontos == "10"');
    const hub = doc.slides['a.s5']!;
    doc = {
      ...doc,
      slides: { ...doc.slides, 'a.s5': { ...hub, advance: { ...hub.advance, when: stored } } as Slide },
    };
    const r = run(doc, updateVariable, { name: 'pontos', type: 'number' });
    const when = r.doc.slides['a.s5']!.advance.when!;
    expect(when).toBe('pontos == 10');
    expect(isTruthy(evalExpr(when, contextFromRecord({ pontos: 10 })))).toBe(true);
    expect(parseCondition(when, [asNumber])).toEqual({ kind: 'compare', variable: 'pontos', op: '==', value: '10' });
    expect(r.messages.join(' ')).toMatch(/1 comparação passou a usar Número com "pontos"/);
  });

  it('o que não vira número fica, e o construtor acusa (vermelho) a comparação com outro tipo', () => {
    expect(retypeExpr('pontos == "abc" or pontos >= "2"', 'pontos', 'number')).toEqual({
      text: 'pontos == "abc" or pontos >= 2',
      left: 1,
      changed: 1,
    });
    expect(exprProblem('pontos == "10"', [asNumber])).toMatch(/"pontos" é Número: compare com um número/);
    expect(exprProblem('pontos == 10', [asNumber])).toBeNull();
    // só nomes (sem tipo): como antes
    expect(exprProblem('pontos == "10"', [{ name: 'pontos' }])).toBeNull();
  });
});

describe('W17 codigo-06 — variável/tabela usada só por script', () => {
  const SCRIPT =
    "export default (ctx) => ({ onEnter() { const r = ctx.vars.get('Recorde') ?? 0; ctx.vars.set('Recorde', r + 1); ctx.table('itens'); } });\n";
  function docWithScript(): EditorDoc {
    const base = logicDoc({ tables: true });
    const project = {
      ...base.project,
      variables: [
        ...base.project.variables,
        { name: 'Recorde', scope: 'series' as const, type: 'number' as const, initial: 0 },
      ],
    };
    return { ...base, project, files: { ...base.files, 'scripts/heli.ts': SCRIPT } };
  }

  it('o script conta como uso: a grade mostra 1 uso e o Excluir recusa dizendo o script', () => {
    const doc = docWithScript();
    const uses = variableUses(doc, 'Recorde');
    expect(uses).toEqual([{ slide: null, where: 'script', script: 'scripts/heli.ts' }]);
    expect(variableUseCounts(doc).get('Recorde')).toBe(1);
    expect(usesSummary(uses)).toBe('o script heli.ts');
    expect(() => run(doc, deleteVariable, { name: 'Recorde' })).toThrow(/usada em 1 lugar \(o script heli\.ts\)/);
  });

  it('Excluir Tabela citada por `table("…")` de um script: recusa', () => {
    const doc = docWithScript();
    const table = doc.project.tables[0]!.id;
    const withTable = {
      ...doc,
      files: { ...doc.files, 'scripts/heli.ts': SCRIPT.replace("'itens'", `'${table}'`) },
    };
    expect(() => run(withTable, deleteTable, { id: table })).toThrow(/usada pelo script scripts\/heli\.ts/);
  });
});

describe('W17 codigo-09 — milhar pt-BR no construtor', () => {
  it('"1.500" = 1500 (como na grade de Variáveis); "1,5" = 1,5; "2.000" não libera com 2', () => {
    expect(literalFor('number', '1.500')).toBe('1500');
    expect(literalFor('number', '12.000')).toBe('12000');
    expect(literalFor('number', '1,5')).toBe('1.5');
    expect(literalFor('number', '1.234,5')).toBe('1234.5');
    expect(literalFor('number', '0.5')).toBe('0.5');
    const vars: VariableDef[] = [{ name: 'Dinheiro', type: 'number', initial: 0, scope: 'series' }];
    const cond = conditionText({ kind: 'compare', variable: 'Dinheiro', op: '>=', value: '2.000' }, vars);
    expect(cond).toBe('Dinheiro >= 2000');
    expect(isTruthy(evalExpr(cond, contextFromRecord({ Dinheiro: 2 })))).toBe(false);
    expect(parseCondition(cond, vars)).toMatchObject({ value: '2000' });
  });
});
