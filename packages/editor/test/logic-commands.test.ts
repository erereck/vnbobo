// @vitest-environment node
/**
 * L06 — os COMANDOS da lógica sem código (`doc/commands/logic.ts`) e o modelo puro (`logic/model.ts`,
 * `logic/phrases.ts`, `logic/items.ts`, `actions/list-model.ts` — Se/Senão em blocos, `panes/actions` — o modo
 * simples com as caixas), na fixture SINTÉTICA `logic`:
 *
 * - cada comando: grava o que o formato aceita com `ENGINE_ACCEPT` (validação + integridade), o verificador sem ERRO
 *   novo, desfazer = documento igual (`toEqual`) — PLANO_F6 regra 6 — e só mexe em chaves de topo;
 * - teste GERADO (L06 (b)): sequências sorteadas (semente fixa) de mudanças pela interface — Visível/Habilitado
 *   quando, Trocar imagem conforme, Mostrar na sequência só quando, Só deixar avançar quando, Avançar após… para (os 4
 *   destinos), Regras do Slide (as 3 formas), Regras do Capítulo, Minigame deste slide — cada passo válido;
 * - projeto EM MIGRAÇÃO (L06 (e)): desde que o importador valida com `ENGINE_ACCEPT` (W13 onda 1), temporizadores,
 *   regras e "Só deixar avançar" de um slide existente e as condições de objeto viram PATCH e sobrevivem à
 *   reimportação (o importador aplica e valida); "Mostrar na sequência" e Regras do Capítulo continuam ESTRUTURAIS.
 */
import { createRng } from '@vnbobo/runtime';
import { validateSectionFile, type Action, type Project, type SlideTimer, type Watch } from '@vnbobo/format';
import { applyPatches, produce, type Patch } from 'immer';
import { describe, expect, it } from 'vitest';
import { conditionText, parseCondition } from '../src/actions/condition.ts';
import { addrKey, listAt, moveAction, withListAt } from '../src/actions/list-model.ts';
import { dropResult, parseDragId } from '../src/actions/ActionList.tsx';
import { CommandError, runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  advanceTimerOf,
  keepAsRules,
  setAdvanceTarget,
  setChapterRules,
  setObjectConditions,
  setSlideConditions,
  setSlideModule,
  setSlideRules,
} from '../src/doc/commands/logic.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { mergePatches, migrationDiff } from '../src/io/migration.ts';
import { applyPatches as applyImportPatches } from '@vnbobo/importer';
import { IMPORT_GUARD } from '../../importer/src/patches.ts';
import { fakeImportContext } from '../../importer/test/support/context.ts';
import { initialWorld, testCondition } from '../src/logic/evaluate.ts';
import { itemChoices, itemExpr, itemKeyOf, usedItems } from '../src/logic/items.ts';
import { advanceTargetOf, chapterRulesOf, nextSlideCaption, slideLogicBadge, slideRules } from '../src/logic/model.ts';
import { conditionPhrase, nowText, prettyExpr, timerPhrase, watchPhrase } from '../src/logic/phrases.ts';
import {
  defaultSetVar,
  setVarOf,
  simpleList,
  simpleModelOf,
  simpleOptionOf,
  varBoxOf,
} from '../src/panes/actions/ActionsPane.tsx';
import { logicDoc, savedProblems, seqUlid, verifierErrors } from './logic-support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) => runCommand(doc, cmd, args, ctx());

/** Só chaves de TOPO de objeto, campos de slide, o projeto (o contrato do slide visto). */
function patchProblems(patches: readonly Patch[]): string[] {
  const out: string[] = [];
  for (const p of patches) {
    const path = p.path;
    if (path[0] === 'project' || path[0] === 'loaded' || path[0] === 'data' || path[0] === 'files') continue;
    if (path[0] !== 'slides') out.push(`raiz ${String(path[0])}`);
    let j = 2;
    if (path[j] !== 'objects') continue;
    while (path[j] === 'objects' || path[j] === 'children') {
      if (j + 1 === path.length) break;
      if (path[j + 2] === 'children') {
        j += 2;
        continue;
      }
      if (j + 3 < path.length) out.push(`aninhado ${path.join('.')}`);
      if (j + 2 === path.length) out.push(`item pelo índice ${path.join('.')}`);
      break;
    }
  }
  return out;
}

/** Roda e confere tudo (regra 6): válido, integridade, verificador sem erro NOVO, patches de topo, desfazer igual. */
function check<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A): EditorDoc {
  const before = verifierErrors(doc);
  const r = run(doc, cmd, args);
  expect(r.patches.length, `${cmd.id}: nenhum patch`).toBeGreaterThan(0);
  expect(savedProblems(r.doc), cmd.id).toEqual([]);
  expect(patchProblems(r.patches), cmd.id).toEqual([]);
  const after = verifierErrors(r.doc);
  if (before && after)
    expect(
      after.filter((e) => !before.includes(e)),
      `${cmd.id}: erro novo do verificador`,
    ).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r.doc;
}

const refused = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A): string => {
  try {
    run(doc, cmd, args);
  } catch (e) {
    expect(e).toBeInstanceOf(CommandError);
    return (e as Error).message;
  }
  throw new Error(`${cmd.id} devia recusar`);
};

describe('L06 — comandos da lógica (fixture `logic`)', () => {
  const base = logicDoc();

  it('a fixture abre válida com ENGINE_ACCEPT (linha de base)', () => {
    expect(savedProblems(base)).toEqual([]);
  });

  it('Formatar › Lógica: Visível/Habilitado quando em vários objetos (de slides diferentes) = 1 comando; Trocar imagem só nas imagens', () => {
    let d = check(base, setObjectConditions, {
      targets: [
        { slide: 'jogo.s2', ids: ['jogo.s2/1', 'jogo.s2/2'] },
        { slide: 'jogo.s3', ids: ['jogo.s3/1'] },
      ],
      visibleWhen: 'Placar >= 3',
    });
    expect(readObject(d, 'jogo.s2', 'jogo.s2/1')?.visibleWhen).toBe('Placar >= 3');
    expect(readObject(d, 'jogo.s3', 'jogo.s3/1')?.visibleWhen).toBe('Placar >= 3');
    d = check(d, setObjectConditions, { targets: [{ slide: 'jogo.s2', ids: ['jogo.s2/1'] }], enabledWhen: 'Vida > 0' });
    expect(readObject(d, 'jogo.s2', 'jogo.s2/1')?.enabledWhen).toBe('Vida > 0');
    // `null` tira
    d = check(d, setObjectConditions, { targets: [{ slide: 'jogo.s2', ids: ['jogo.s2/1'] }], visibleWhen: null });
    expect(readObject(d, 'jogo.s2', 'jogo.s2/1')?.visibleWhen).toBeUndefined();
    // slideTime() vale numa condição de objeto (contexto game)
    check(base, setObjectConditions, {
      targets: [{ slide: 'jogo.s2', ids: ['jogo.s2/1'] }],
      visibleWhen: 'slideTime() < 2000',
    });
    // Trocar imagem conforme: só imagens (a forma fica de fora, com aviso)
    const r = run(base, setObjectConditions, {
      targets: [{ slide: 'jogo.s3', ids: ['jogo.s3/1', 'jogo.s3/2'] }],
      imageExpr: 'table("itens", at(Itens, 0), "imagem")',
    });
    expect(readObject(r.doc, 'jogo.s3', 'jogo.s3/1')).toHaveProperty('imageExpr');
    expect(readObject(r.doc, 'jogo.s3', 'jogo.s3/2')).not.toHaveProperty('imageExpr');
    expect(r.messages.join(' ')).toMatch(/não é imagem/);
    expect(savedProblems(r.doc)).toEqual([]);
    expect(
      refused(base, setObjectConditions, { targets: [{ slide: 'jogo.s2', ids: ['jogo.s2/1'] }], imageExpr: '""' }),
    ).toMatch(/só para imagens/);
    // expressão ruim ou variável não declarada: recusa (o mesmo texto do vermelho da interface)
    expect(
      refused(base, setObjectConditions, {
        targets: [{ slide: 'jogo.s2', ids: ['jogo.s2/1'] }],
        visibleWhen: 'placar >= 3',
      }),
    ).toMatch(/não declarada: placar/);
  });

  it('Mostrar na sequência só quando… mantém a cópia da seção em dia; contexto trigger recusa slideTime()/rand()', () => {
    let d = check(base, setSlideConditions, { slides: ['jogo.s2'], showWhen: 'visited("jogo.s3")' });
    expect(d.slides['jogo.s2']!.showWhen).toBe('visited("jogo.s3")');
    expect(d.project.chapters[0]!.sections[0]!.conditional).toEqual({
      'jogo.s2': 'visited("jogo.s3")',
      'jogo.s5': 'Placar >= 3',
    });
    d = check(d, setSlideConditions, { slides: ['jogo.s5'], showWhen: null });
    expect(d.project.chapters[0]!.sections[0]!.conditional).toEqual({ 'jogo.s2': 'visited("jogo.s3")' });
    expect(refused(base, setSlideConditions, { slides: ['jogo.s2'], showWhen: 'slideTime() > 1000' })).toMatch(
      /temporizador/,
    );
    expect(refused(base, setSlideConditions, { slides: ['jogo.s2'], advanceWhen: 'rand(1, 6) > 3' })).toMatch(
      /temporizador/,
    );
    d = check(base, setSlideConditions, { slides: ['jogo.s3'], advanceWhen: 'Placar >= 1' });
    expect(d.slides['jogo.s3']!.advance.when).toBe('Placar >= 1');
    d = check(d, setSlideConditions, { slides: ['jogo.s3'], advanceWhen: null });
    expect(d.slides['jogo.s3']!.advance).toEqual(base.slides['jogo.s3']!.advance);
    expect(refused(base, setSlideConditions, { slides: ['layout:x'], showWhen: 'true' })).toMatch(/Slide Mestre/);
  });

  it('Avançar após N s para: Próximo slide (afterMs) / Slide… / Fazer ações… (o 1º temporizador) / sem tempo', () => {
    // jogo.s2 não tem nada
    let d = check(base, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'next', ms: 2000 } });
    expect(d.slides['jogo.s2']!.advance.afterMs).toBe(2000);
    expect(advanceTargetOf(d.slides['jogo.s2'])).toEqual({ kind: 'next', ms: 2000 });
    d = check(d, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'slide', ms: 2000, slide: 'jogo.s6' } });
    expect(d.slides['jogo.s2']!.advance.afterMs).toBeUndefined();
    const t = d.slides['jogo.s2']!.timers![0]!;
    expect(t).toMatchObject({ afterMs: 2000, actions: [{ do: 'goto', slide: 'jogo.s6' }] });
    expect(advanceTargetOf(d.slides['jogo.s2'])).toMatchObject({ kind: 'slide', slide: 'jogo.s6', timer: t.id });
    // trocar para "Fazer ações…" mantém o ID do temporizador
    d = check(d, setAdvanceTarget, {
      slide: 'jogo.s2',
      target: { kind: 'actions', ms: 3000, actions: [{ do: 'message', text: 'Tempo!' }] },
    });
    expect(d.slides['jogo.s2']!.timers).toEqual([
      { id: t.id, afterMs: 3000, actions: [{ do: 'message', text: 'Tempo!' }] },
    ]);
    d = check(d, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'none' } });
    expect(d.slides['jogo.s2']!.timers).toBeUndefined();
    expect(d.slides['jogo.s2']!.advance.afterMs).toBeUndefined();
    // jogo.s4: t1 (o do "Avançar após") e t2 (A cada 1 s, regra): trocar para "Próximo" deixa só a regra
    expect(advanceTimerOf(base.slides['jogo.s4'])?.id).toBe('t1');
    d = check(base, setAdvanceTarget, { slide: 'jogo.s4', target: { kind: 'next', ms: 3000 } });
    expect(d.slides['jogo.s4']!.timers!.map((x) => x.id)).toEqual(['t2']);
    expect(d.slides['jogo.s4']!.advance.afterMs).toBe(3000);
    // de volta para Slide…: o temporizador novo vai para o 1º lugar
    d = check(d, setAdvanceTarget, { slide: 'jogo.s4', target: { kind: 'slide', ms: 3000, slide: 'jogo.s6' } });
    expect(d.slides['jogo.s4']!.timers!.map((x) => x.id)[1]).toBe('t2');
    expect(advanceTimerOf(d.slides['jogo.s4'])?.actions).toEqual([{ do: 'goto', slide: 'jogo.s6' }]);
    expect(
      refused(base, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'slide', ms: 0, slide: 'jogo.s6' } }),
    ).toMatch(/maior que zero/);
    // 0 s com Próximo slide = o afterMs 0 dos importados (avança logo)
    expect(
      check(base, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'next', ms: 0 } }).slides['jogo.s2']!.advance
        .afterMs,
    ).toBe(0);
    expect(
      refused(base, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'slide', ms: 1, slide: 'nada.s1' } }),
    ).toMatch(/não existe/);
  });

  it('o temporizador do "Avançar após" e os das Regras do Slide ficam SEPARADOS (correção da L06)', () => {
    const rule: SlideTimer = { id: 'r1', afterMs: 5000, repeat: false, actions: [] };
    const plain: SlideTimer = { id: 'p1', afterMs: 4000, actions: [{ do: 'goto', slide: 'jogo.s6' }] };
    // "Outro temporizador (Após)" num slide SEM "Avançar após": `repeat: false` = regra, nunca o do controle
    let d = check(base, setSlideRules, { slide: 'jogo.s2', timers: [{ ...rule, id: '' }] });
    const s2 = d.slides['jogo.s2']!;
    expect(s2.timers).toEqual([{ id: s2.timers![0]!.id, afterMs: 5000, repeat: false, actions: [] }]);
    expect(advanceTimerOf(s2)).toBeNull();
    expect(advanceTargetOf(s2)).toEqual({ kind: 'none' });
    expect(slideRules(s2).map((r) => r.kind)).toEqual(['timer']);
    expect(timerPhrase(s2.timers![0]!, d, 'jogo.s2')).toBe('Após 5 s: nada');
    // afterMs (Próximo slide) + um temporizador sem `repeat` (Transições › Após, JSON à mão): o controle mostra o
    // afterMs e o temporizador fica nas regras — mudar os segundos do controle NÃO apaga nenhum dos dois
    d = check(base, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'next', ms: 2000 } });
    d = check(d, setSlideRules, { slide: 'jogo.s2', timers: [plain] });
    expect(advanceTargetOf(d.slides['jogo.s2'])).toEqual({ kind: 'next', ms: 2000 });
    expect(slideRules(d.slides['jogo.s2']).map((r) => (r.kind === 'timer' ? r.timer.id : r.watch.id))).toEqual(['p1']);
    d = check(d, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'next', ms: 3000 } });
    expect(d.slides['jogo.s2']!.advance.afterMs).toBe(3000);
    expect(d.slides['jogo.s2']!.timers).toEqual([plain]);
    // "Sem tempo": o afterMs sai e o temporizador CONTINUA regra (ganha `repeat: false` — o mesmo jogo)
    d = check(d, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'none' } });
    expect(d.slides['jogo.s2']!.advance.afterMs).toBeUndefined();
    expect(d.slides['jogo.s2']!.timers).toEqual([{ ...plain, repeat: false }]);
    expect(advanceTargetOf(d.slides['jogo.s2'])).toEqual({ kind: 'none' });
    // "Slide…" com uma regra "Após" na lista: o temporizador do controle vai na frente, a regra continua regra
    d = check(d, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'slide', ms: 2000, slide: 'jogo.s6' } });
    expect(d.slides['jogo.s2']!.timers!.map((t) => t.id)[1]).toBe('p1');
    expect(advanceTargetOf(d.slides['jogo.s2'])).toMatchObject({ kind: 'slide', slide: 'jogo.s6' });
    expect(slideRules(d.slides['jogo.s2']).map((r) => (r.kind === 'timer' ? r.timer.id : r.watch.id))).toEqual(['p1']);
    // keepAsRules: só o 1º sem `repeat` nem `when` ganha `repeat: false`
    expect(keepAsRules([plain, plain])).toEqual([{ ...plain, repeat: false }, plain]);
    expect(keepAsRules([{ ...plain, repeat: true }])).toEqual([{ ...plain, repeat: true }]);
    expect(keepAsRules([{ ...plain, when: 'Placar > 1' }])).toEqual([{ ...plain, when: 'Placar > 1' }]);
    expect(keepAsRules([])).toEqual([]);
  });

  it('Regras do Slide: item novo ganha ID; variável não declarada, ID repetido e tempo zero recusados', () => {
    const w: Watch = { id: '', when: 'Placar >= 3', actions: [{ do: 'goto', slide: 'jogo.s5' }] };
    let d = check(base, setSlideRules, { slide: 'jogo.s2', watches: [w] });
    const id = d.slides['jogo.s2']!.watches![0]!.id;
    expect(id).toMatch(/^w[0-9a-z]{8}$/);
    d = check(d, setSlideRules, {
      slide: 'jogo.s2',
      timers: [
        { id: '', afterMs: 1000, repeat: true, actions: [{ do: 'setVar', name: 'Vida', op: 'add', value: '-1' }] },
      ],
    });
    expect(d.slides['jogo.s2']!.timers![0]!.id).toMatch(/^t/);
    expect(
      refused(base, setSlideRules, { slide: 'jogo.s2', watches: [{ id: '', vars: ['Nada'], actions: [] }] }),
    ).toMatch(/não existe/);
    expect(
      refused(base, setSlideRules, {
        slide: 'jogo.s3',
        watches: [
          { id: 'w1', when: 'true', actions: [] },
          { id: 'w1', vars: ['Vida'], actions: [] },
        ],
      }),
    ).toMatch(/repetido/);
    expect(refused(base, setSlideRules, { slide: 'jogo.s2', timers: [{ id: 'x', afterMs: 0, actions: [] }] })).toMatch(
      /maior que zero/,
    );
    expect(refused(base, setSlideRules, { slide: 'jogo.s2', watches: [{ id: '', actions: [] }] })).toMatch(/condição/);
    // a regra do capítulo/slide no contexto trigger
    expect(
      refused(base, setSlideRules, { slide: 'jogo.s2', watches: [{ id: '', when: 'slideTime() > 1', actions: [] }] }),
    ).toMatch(/temporizador/);
  });

  it('Regras do Capítulo: grava, tira e recusa destino inexistente', () => {
    const w: Watch = { id: '', when: 'Placar >= 10', actions: [{ do: 'goto', slide: 'jogo.s8' }] };
    let d = check(base, setChapterRules, {
      chapter: 'jogo',
      watches: [...(base.project.chapters[0]!.watches ?? []), w],
    });
    expect(d.project.chapters[0]!.watches).toHaveLength(2);
    d = check(d, setChapterRules, { chapter: 'jogo', watches: null });
    expect(d.project.chapters[0]!.watches).toBeUndefined();
    expect(
      refused(base, setChapterRules, {
        chapter: 'jogo',
        watches: [{ id: '', when: 'true', actions: [{ do: 'goto', slide: 'x.s1' }] }],
      }),
    ).toMatch(/não existe/);
  });

  it('Minigame deste slide: liga o módulo com Se vencer/Se perder/Checkpoint (o ModuleRef de hoje), tira', () => {
    let d = check(base, setSlideModule, {
      slide: 'jogo.s2',
      module: {
        module: 'heli',
        onWin: [{ do: 'goto', slide: 'jogo.s8' }],
        onLose: [{ do: 'goto', slide: 'jogo.s6' }],
        checkpoint: 'jogo.s1',
      },
    });
    expect(d.slides['jogo.s2']!.module).toEqual({
      module: 'heli',
      onWin: [{ do: 'goto', slide: 'jogo.s8' }],
      onLose: [{ do: 'goto', slide: 'jogo.s6' }],
      checkpoint: 'jogo.s1',
    });
    d = check(d, setSlideModule, { slide: 'jogo.s2', module: null });
    expect(d.slides['jogo.s2']!.module).toBeUndefined();
    expect(refused(base, setSlideModule, { slide: 'jogo.s2', module: { module: 'nada' } })).toMatch(
      /não está no projeto/,
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Teste GERADO (L06 (b))
// ---------------------------------------------------------------------------------------------

describe('teste GERADO: cada campo novo criado pela interface grava JSON válido + integridade + verificador sem erro', () => {
  const SEEDS = 12;
  const STEPS = 14;
  const slides = ['jogo.s1', 'jogo.s2', 'jogo.s3', 'jogo.s4', 'jogo.s5', 'jogo.s7', 'jogo.s8'];
  const conds = ['Placar >= 3', 'Vida <= 0', 'visited("jogo.s2")', 'has(Itens, "chave")', 'Placar == 2 and Vida > 1'];
  type Step = { cmd: DocCommand<never>; args: unknown; what: string };
  const pick = <T>(rng: ReturnType<typeof createRng>, xs: readonly T[]): T =>
    xs[Math.floor(rng.next() * xs.length)] as T;

  function stepFor(rng: ReturnType<typeof createRng>, doc: EditorDoc): Step {
    const slide = pick(rng, slides);
    const cond = pick(rng, conds);
    const ms = (1 + Math.floor(rng.next() * 5)) * 500;
    const kind = Math.floor(rng.next() * 9);
    const actions: Action[] = [
      pick(rng, [
        { do: 'goto', slide: 'jogo.s6' },
        { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
      ] as Action[]),
    ];
    const objs = (Object.values(doc.slides[slide]?.objects ?? []) as { id: string; kind: string }[]).map((o) => o);
    switch (kind) {
      case 0:
        return objs.length
          ? {
              cmd: setObjectConditions as never,
              args: { targets: [{ slide, ids: [objs[0]!.id] }], visibleWhen: cond },
              what: 'visível quando',
            }
          : { cmd: setSlideConditions as never, args: { slides: [slide], showWhen: cond }, what: 'mostrar' };
      case 1:
        return objs.length
          ? {
              cmd: setObjectConditions as never,
              args: { targets: [{ slide, ids: objs.map((o) => o.id) }], enabledWhen: rng.next() < 0.3 ? null : cond },
              what: 'habilitado',
            }
          : { cmd: setSlideConditions as never, args: { slides: [slide], advanceWhen: cond }, what: 'avançar quando' };
      case 2:
        return {
          cmd: setSlideConditions as never,
          args: { slides: [slide], showWhen: rng.next() < 0.3 ? null : cond },
          what: 'mostrar',
        };
      case 3:
        return {
          cmd: setSlideConditions as never,
          args: { slides: [slide], advanceWhen: rng.next() < 0.3 ? null : cond },
          what: 'avançar quando',
        };
      case 4: {
        const t = pick(rng, [
          { kind: 'none' },
          { kind: 'next', ms },
          { kind: 'slide', ms, slide: 'jogo.s6' },
          { kind: 'actions', ms, actions },
        ]);
        return { cmd: setAdvanceTarget as never, args: { slide, target: t }, what: `avançar após ${t.kind}` };
      }
      case 5: {
        const cur = doc.slides[slide]?.watches ?? [];
        const w: Watch = rng.next() < 0.5 ? { id: '', when: cond, actions } : { id: '', vars: ['Vida'], actions };
        return { cmd: setSlideRules as never, args: { slide, watches: [...cur, w].slice(-3) }, what: 'regra do slide' };
      }
      case 6: {
        const cur = doc.slides[slide]?.timers ?? [];
        const t: SlideTimer = {
          id: '',
          afterMs: ms,
          ...(rng.next() < 0.5 ? { repeat: true } : {}),
          ...(rng.next() < 0.3 ? { when: 'slideTime() < 9000' } : {}),
          actions,
        };
        return { cmd: setSlideRules as never, args: { slide, timers: [...cur, t].slice(-3) }, what: 'temporizador' };
      }
      case 7: {
        const cur = doc.project.chapters[0]!.watches ?? [];
        return {
          cmd: setChapterRules as never,
          args: {
            chapter: 'jogo',
            watches: rng.next() < 0.2 ? null : [...cur, { id: '', when: cond, actions }].slice(-3),
          },
          what: 'regra do capítulo',
        };
      }
      default:
        return {
          cmd: setSlideModule as never,
          args: {
            slide,
            module:
              rng.next() < 0.3 ? null : { module: 'heli', onWin: actions, onLose: [{ do: 'goto', slide: 'jogo.s6' }] },
          },
          what: 'minigame',
        };
    }
  }

  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`semente ${seed}: ${STEPS} passos válidos; desfazer tudo = o original`, () => {
      const rng = createRng(`l06-${seed}`);
      const original = logicDoc();
      let doc = original;
      const inverses: Patch[][] = [];
      const baseline = verifierErrors(original);
      for (let i = 0; i < STEPS; i++) {
        const s = stepFor(rng, doc);
        let r;
        try {
          r = run(doc, s.cmd, s.args as never);
        } catch (e) {
          throw new Error(`semente ${seed}, passo ${i} (${s.what}): ${(e as Error).message}`);
        }
        expect(savedProblems(r.doc), `semente ${seed}, passo ${i} (${s.what})`).toEqual([]);
        const errs = verifierErrors(r.doc);
        if (baseline && errs)
          expect(
            errs.filter((e) => !baseline.includes(e)),
            `semente ${seed}, passo ${i} (${s.what})`,
          ).toEqual([]);
        inverses.push(r.inverse);
        doc = r.doc;
      }
      for (const inv of inverses.reverse()) doc = applyPatches(doc, inv);
      expect(doc).toEqual(original);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Projeto em migração (L06 (e))
// ---------------------------------------------------------------------------------------------

describe('projeto importado EM MIGRAÇÃO (L06 e): patch para o que a regra 7 deixa, Concluir migração para o resto', () => {
  const imported = produce(logicDoc(), (d) => {
    (d.project as Project).import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ file: 'f.pptx', chapter: 'jogo', bytes: 1 }],
    };
  });
  // ESTRUTURAL (pede Concluir migração): a cópia da seção (`showWhen`) e o `project.json` (Regras do Capítulo)
  const structural: [string, (d: EditorDoc) => EditorDoc][] = [
    ['Mostrar na sequência', (d) => run(d, setSlideConditions, { slides: ['jogo.s2'], showWhen: 'Placar > 1' }).doc],
    ['Regras do Capítulo', (d) => run(d, setChapterRules, { chapter: 'jogo', watches: null }).doc],
  ];
  for (const [what, apply] of structural)
    it(`${what}: estrutural`, () => {
      const diff = migrationDiff(imported, apply(imported));
      expect(diff.structural.length, what).toBeGreaterThan(0);
    });

  // PATCH (regra 7, desde que o importador valida com ENGINE_ACCEPT — W13 onda 1): temporizadores, regras e
  // "Só deixar avançar" de um slide que JÁ existe e as condições de OBJETO (com `slideTime()` inclusive)
  const patchable: [string, (d: EditorDoc) => EditorDoc, string][] = [
    [
      'Regras do Slide',
      (d) => run(d, setSlideRules, { slide: 'jogo.s2', watches: [{ id: '', when: 'Placar > 1', actions: [] }] }).doc,
      '/watches',
    ],
    [
      'Temporizadores',
      (d) => run(d, setAdvanceTarget, { slide: 'jogo.s2', target: { kind: 'slide', ms: 2000, slide: 'jogo.s6' } }).doc,
      '/timers',
    ],
    [
      'Só deixar avançar',
      (d) => run(d, setSlideConditions, { slides: ['jogo.s2'], advanceWhen: 'Placar > 1' }).doc,
      '/advance',
    ],
    [
      'Trocar imagem conforme',
      (d) => run(d, setObjectConditions, { targets: [{ slide: 'jogo.s3', ids: ['jogo.s3/1'] }], imageExpr: '""' }).doc,
      '/imageExpr',
    ],
    [
      'Visível quando com slideTime()',
      (d) =>
        run(d, setObjectConditions, {
          targets: [{ slide: 'jogo.s2', ids: ['jogo.s2/1'] }],
          visibleWhen: 'slideTime() < 3000',
        }).doc,
      '/visibleWhen',
    ],
  ];
  for (const [what, apply, path] of patchable)
    it(`${what}: PATCH de propriedade`, () => {
      const diff = migrationDiff(imported, apply(imported));
      expect(diff.structural, what).toEqual([]);
      expect(
        diff.ops.map((o) => o.path),
        what,
      ).toContain(path);
    });

  it('o patch SOBREVIVE a uma reimportação: o importador aplica e valida (IMPORT_GUARD) a lógica que o editor gravou', () => {
    let doc = imported;
    for (const [, apply] of patchable) doc = apply(doc);
    const diff = migrationDiff(imported, doc);
    expect(diff.structural).toEqual([]);
    const file = mergePatches(null, diff.ops);
    // a reimportação: o importador regera os slides (aqui: os de ANTES da edição) e reaplica os patches do editor
    const draft = {
      project: JSON.parse(JSON.stringify(imported.project)) as Project,
      sections: JSON.parse(JSON.stringify(sectionFiles(imported))) as ReturnType<typeof sectionFiles>,
    };
    const results = applyImportPatches(draft, [file], () => undefined, fakeImportContext());
    expect(results.length).toBeGreaterThanOrEqual(3);
    expect(results.map((r) => `${r.id}:${r.status}`)).toEqual(results.map((r) => `${r.id}:applied`));
    const slides = new Map(draft.sections.flatMap((f) => f.slides).map((x) => [x.id, x]));
    expect(slides.get('jogo.s2')?.watches?.[0]?.when).toBe('Placar > 1');
    expect(slides.get('jogo.s2')?.timers?.some((t) => t.afterMs === 2000)).toBe(true);
    expect(slides.get('jogo.s2')?.advance.when).toBe('Placar > 1');
    // a reimportação valida o que gera depois dos patches — com a guarda do importador, sem erro
    for (const f of draft.sections) expect(validateSectionFile(f, IMPORT_GUARD).ok, f.section).toBe(true);
    // e o que veio do importador é IGUAL ao que o editor tinha (os slides editados)
    for (const id of ['jogo.s2', 'jogo.s3']) expect(slides.get(id)).toEqual(doc.slides[id]);
  });
});

// ---------------------------------------------------------------------------------------------
// Modelo, frases, itens, "Testar agora"
// ---------------------------------------------------------------------------------------------

describe('modelo da lógica e frases legíveis', () => {
  const doc = logicDoc({ tables: true });

  it('selos de cada campo da F6 na miniatura (L06 (h)): ⛔, ✦, ⏱, ↷, ƒ — com a frase', () => {
    expect(slideLogicBadge(doc, 'jogo.s1')).toMatchObject({ label: '⛔' });
    expect(slideLogicBadge(doc, 'jogo.s1')!.phrases[0]).toBe(
      'Só deixar avançar quando visitou Lugar A (slide 2) e Lugar B (slide 3)',
    );
    expect(slideLogicBadge(doc, 'jogo.s3')).toMatchObject({ label: '✦' });
    expect(slideLogicBadge(doc, 'jogo.s3')!.phrases).toEqual([
      'Quando Placar ≥ 3: Ir para: Bônus (slide 5)',
      'Quando Vida mudar: Mensagem: "Vida: {Vida}"',
    ]);
    expect(slideLogicBadge(doc, 'jogo.s4')).toMatchObject({ label: '⏱' });
    expect(slideLogicBadge(doc, 'jogo.s4')!.phrases).toEqual([
      'Avançar após 3 s para: Falhou (slide 6)',
      'A cada 1 s (se slideTime() < 2500): Mensagem: "Rápido!"',
    ]);
    expect(slideLogicBadge(doc, 'jogo.s5')).toEqual({
      label: '↷',
      phrases: ['Mostrar na sequência só quando Placar ≥ 3'],
    });
    expect(slideLogicBadge(doc, 'jogo.s9')?.label).toBe('ƒ');
    expect(slideLogicBadge(doc, 'jogo.s6')).toBeNull();
    // seção não carregada: só o ↷ (a cópia da seção)
    const partial: EditorDoc = { ...doc, slides: { ...doc.slides } };
    delete (partial.slides as Record<string, unknown>)['jogo.s5'];
    expect(slideLogicBadge(partial, 'jogo.s5')?.label).toBe('↷');
  });

  it('condições legíveis: símbolos, visitou, tem o item (nome da tabela), cadeias e o resto pela expressão', () => {
    expect(conditionPhrase('Placar >= 3', doc)).toBe('Placar ≥ 3');
    expect(conditionPhrase('Vida != 0', doc)).toBe('Vida ≠ 0');
    expect(conditionPhrase('has(Itens, "chave")', doc)).toBe('tem o item Chave');
    expect(conditionPhrase('not has(Itens, "mapa")', doc)).toBe('não tem o item Mapa');
    expect(conditionPhrase('Placar >= 3 and Vida > 0', doc)).toBe('Placar ≥ 3 e Vida > 0');
    expect(conditionPhrase('len(Itens) > 2 or Placar == 1', doc)).toBe('len(Itens) > 2 ou Placar = 1');
    expect(prettyExpr('nome == "a >= b and c"')).toBe('nome = "a >= b and c"');
    expect(watchPhrase({ vars: ['Vida', 'Placar'], when: 'Vida <= 0', actions: [] }, doc, 'jogo.s1')).toBe(
      'Quando Vida ou Placar mudarem (e Vida ≤ 0): nada',
    );
    expect(timerPhrase({ afterMs: 1500, actions: [{ do: 'next' }] }, doc, 'jogo.s1')).toBe('Após 1,5 s: Próximo slide');
    expect(nowText('Placar >= 3', { Placar: 2 }, doc.project.variables)).toBe('2');
    expect(nowText('Placar >= 3 and Vida > 0', { Placar: 2, Vida: 1 }, doc.project.variables)).toBe(
      'Placar = 2, Vida = 1',
    );
    expect(chapterRulesOf(doc, 'jogo.s2')?.phrases).toEqual(['Quando Vida ≤ 0: Fim de jogo: Falhou (slide 6)']);
    expect(nextSlideCaption(doc, 'jogo.s4')).toBe('Próximo slide (Bônus (slide 5))');
  });

  it('Regras do Slide: as regras + os temporizadores fora o do "Avançar após"', () => {
    expect(slideRules(doc.slides['jogo.s4']).map((r) => (r.kind === 'timer' ? r.timer.id : r.watch.id))).toEqual([
      't2',
    ]);
    expect(slideRules(doc.slides['jogo.s3']).map((r) => r.kind)).toEqual(['watch', 'watch']);
  });

  it('seletor de itens: os da tabela (nome e imagem) com a tabela lida; sem tabela, os usados no projeto', () => {
    const c = itemChoices(doc, 'Itens');
    expect(c).toMatchObject({ table: 'itens', loaded: true });
    expect(c.items.map((i) => [i.key, i.label, i.image])).toEqual([
      ['chave', 'Chave', 'b0bddbff73a4d537'],
      ['lanterna', 'Lanterna', 'b0bddbff73a4d537'],
      ['mapa', 'Mapa', 'b0bddbff73a4d537'],
    ]);
    expect(itemChoices(logicDoc(), 'Itens')).toMatchObject({ loaded: false, items: [] });
    // sem `itemTable`: os literais de Dar item / tem o item do projeto
    const loose = produce(doc, (d) => {
      delete d.project.variables.find((v) => v.name === 'Itens')!.itemTable;
    });
    expect(usedItems(loose, 'Itens')).toEqual(['chave', 'mapa']);
    expect(itemExpr('chave')).toBe('"chave"');
    expect(itemKeyOf('"chave"')).toBe('chave');
    expect(itemKeyOf('item_atual')).toBeNull();
  });

  it('"Testar agora": valores iniciais (Placar 0, nada visitado) e funções do jogo do runtime', () => {
    const w = initialWorld(doc, 'jogo.s1');
    expect(testCondition(doc, 'Placar >= 3', w)).toMatchObject({ ok: true, value: false, source: 'initial' });
    expect(testCondition(doc, 'Vida == 3', w)).toMatchObject({ ok: true, value: true });
    expect(testCondition(doc, 'visited("jogo.s2")', w)).toMatchObject({ ok: true, value: false });
    expect(testCondition(doc, 'table("itens", "chave", "nome") == "Chave"', w)).toMatchObject({
      ok: true,
      value: true,
    });
    expect(testCondition(doc, 'slideTime() < 100', w)).toMatchObject({ ok: true, value: true });
    expect(testCondition(doc, 'Placar >=', w)).toMatchObject({ ok: false });
  });

  it('"visitou os slides…" no construtor (o hub que só deixa seguir depois dos lugares)', () => {
    const vars = doc.project.variables;
    const text = conditionText({ kind: 'visitedAll', slides: ['jogo.s2', 'jogo.s3'] }, vars);
    expect(text).toBe('visited("jogo.s2") and visited("jogo.s3")');
    expect(parseCondition(text, vars)).toEqual({ kind: 'visitedAll', slides: ['jogo.s2', 'jogo.s3'] });
  });
});

// ---------------------------------------------------------------------------------------------
// Configurações de Ação, modo Objeto: o modo simples com as caixas (L06 (i))
// ---------------------------------------------------------------------------------------------

describe('modo simples: [Mudar variável?] [Dar item?] [a ação da opção]', () => {
  const doc = logicDoc();
  it('reconhece e remonta a lista na mesma ordem; o resto vai para "Mais ações (lista)"', () => {
    const sv = { do: 'setVar', name: 'Placar', op: 'add', value: '1' } as const;
    const gi = { do: 'giveItem', list: 'Itens', item: '"chave"' } as const;
    const go = { do: 'goto', slide: 'jogo.s5' } as const;
    for (const list of [
      [go],
      [sv, go],
      [sv],
      [gi],
      [sv, gi],
      [sv, gi, go],
      [gi, { do: 'sound', stopAll: true }],
    ] as Action[][]) {
      const m = simpleModelOf(list);
      expect(m, JSON.stringify(list)).not.toBeNull();
      expect(simpleList(m!)).toEqual(list);
    }
    expect(simpleOptionOf([sv, go])).toBe('link');
    expect(simpleOptionOf([sv])).toBe('none');
    // fora do modo simples
    expect(simpleModelOf([go, sv])).toBeNull();
    expect(simpleModelOf([{ ...sv, when: 'true' }, go])).toBeNull();
    expect(simpleModelOf([{ do: 'wait', ms: 1 }])).toBeNull();
    expect(simpleModelOf([{ ...gi, max: 3 }])).toBeNull();
  });

  it('"Somar 1 em Placar" num botão que JÁ tem link: a caixa acrescenta antes do salto (um comando)', () => {
    const m = simpleModelOf([{ do: 'goto', slide: 'jogo.s5' }])!;
    const next = simpleList({ ...m, setVar: defaultSetVar(doc) });
    expect(next).toEqual([
      { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
      { do: 'goto', slide: 'jogo.s5' },
    ]);
  });

  it('Somar / Subtrair / Definir como', () => {
    expect(setVarOf('Vida', 'sub', '2')).toEqual({ do: 'setVar', name: 'Vida', op: 'add', value: '-2' });
    expect(varBoxOf(setVarOf('Vida', 'sub', '2'))).toEqual({ op: 'sub', value: '2' });
    expect(varBoxOf(setVarOf('Vida', 'set', '3'))).toEqual({ op: 'set', value: '3' });
    expect(varBoxOf(setVarOf('Vida', 'add', '1'))).toEqual({ op: 'add', value: '1' });
  });
});

// ---------------------------------------------------------------------------------------------
// Se/Senão em blocos: arrastar para dentro/fora (endereços de sublistas) — o JSON é o `if` de sempre
// ---------------------------------------------------------------------------------------------

describe('Se/Senão em blocos: mover entre listas', () => {
  const root: Action[] = [
    { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
    { do: 'if', cond: 'Placar >= 3', then: [{ do: 'goto', slide: 'jogo.s5' }], else: [{ do: 'next' }] },
    { do: 'message', text: 'oi' },
  ];
  it('para dentro do "Então", para fora do "Senão", e nunca para dentro de si mesmo', () => {
    const thenAddr = [{ index: 1, key: 'then' }];
    const elseAddr = [{ index: 1, key: 'else' }];
    const into = moveAction(root, { addr: [], index: 0 }, { addr: thenAddr, index: 0 })!;
    expect(into).toEqual([
      {
        do: 'if',
        cond: 'Placar >= 3',
        then: [
          { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
          { do: 'goto', slide: 'jogo.s5' },
        ],
        else: [{ do: 'next' }],
      },
      { do: 'message', text: 'oi' },
    ]);
    // o "Senão" que fica vazio SAI (opcional); o "Então" vazio fica (obrigatório)
    const out = moveAction(root, { addr: elseAddr, index: 0 }, { addr: [], index: 3 })!;
    expect(out[1]).toEqual({ do: 'if', cond: 'Placar >= 3', then: [{ do: 'goto', slide: 'jogo.s5' }] });
    expect(out[3]).toEqual({ do: 'next' });
    const emptyThen = moveAction(root, { addr: thenAddr, index: 0 }, { addr: [], index: 0 })!;
    expect(emptyThen[2]).toEqual({ do: 'if', cond: 'Placar >= 3', then: [], else: [{ do: 'next' }] });
    expect(moveAction(root, { addr: [], index: 1 }, { addr: thenAddr, index: 0 })).toBeNull();
    // a origem antes do destino na mesma lista-mãe (o endereço do destino é corrigido)
    const after = moveAction(
      [{ do: 'next' }, ...root],
      { addr: [], index: 0 },
      { addr: [{ index: 2, key: 'then' }], index: 1 },
    )!;
    expect((after[1] as { then: Action[] }).then).toEqual([{ do: 'goto', slide: 'jogo.s5' }, { do: 'next' }]);
    expect(listAt(root, elseAddr)).toEqual([{ do: 'next' }]);
    expect(withListAt(root, elseAddr, () => [])[1]).not.toHaveProperty('else');
    expect(addrKey(elseAddr)).toBe('1.else');
  });

  it('o fim do arrastar pelos ids das linhas e da zona do fim', () => {
    const id = (addr: unknown, i: number | 'end') => `a:${JSON.stringify(addr)}#${i}`;
    expect(parseDragId(id([{ index: 1, key: 'then' }], 'end'))).toEqual({
      addr: [{ index: 1, key: 'then' }],
      index: 'end',
    });
    const r = dropResult(root, id([], 2), id([{ index: 1, key: 'then' }], 'end'))!;
    expect((r[1] as { then: Action[] }).then.at(-1)).toEqual({ do: 'message', text: 'oi' });
    expect(dropResult(root, id([], 0), id([], 0))).toBeNull();
    expect(dropResult(root, 'x', null)).toBeNull();
  });
});

describe('o slide visto x cru e o capítulo', () => {
  it('sectionFiles da fixture trazem os campos novos (o que seria gravado)', () => {
    const files = sectionFiles(logicDoc());
    expect(files.flatMap((f) => f.slides).some((s) => s.timers?.length)).toBe(true);
  });
});
