/**
 * F6 (L03) — cada regra nova (F6_DESENHO §D4.2) dispara no SEU caso sintético e não no vizinho que está certo
 * (critério b), as três regras adiadas da F4 inclusive. As fixtures `minimal`, `vn` e `logic` do formato: os
 * achados NOVOS delas são exatamente os listados (verdadeiros — divergência explicada no CONTRACT).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ENGINE_ACCEPT,
  assertValidProject,
  assertValidSectionFile,
  type Action,
  type JsonValue,
  type Project,
  type SectionFile,
  type Slide,
  type VariableDef,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { VERIFY_CODES, verifyProject, type VerifyIssue, type VerifyOptions } from '../src/index.ts';
import { messageWhere } from '../src/exprs.ts';
import type { ScriptVars } from '../src/types.ts';
import { build, button, go, shape, slide, type Built } from './build.ts';
import { ITENS_DATA, LOGIC_VARS, exprImage, hudSlide, logicKitchenSink, meter, textShape } from './f6-build.ts';

const NEW_CODES = new Set(
  Object.keys(VERIFY_CODES).filter(
    (c) =>
      c.startsWith('logic.') ||
      ['flow.tapAnywhereMenu', 'anim.clickGroupInDialogue', 'text.smallOnPhone', 'script.opaque'].includes(c),
  ),
);
const NONE: ScriptVars = { reads: [], writes: [] };

function only(b: Built, code: string, opts: VerifyOptions = {}): VerifyIssue[] {
  return verifyProject(b.project, b.sections, { scriptVars: NONE, ...opts }).issues.filter((i) => i.code === code);
}

/** Projeto de um capítulo com os slides dados e as variáveis da lógica (+ extras). */
function project(slides: Slide[], extra: Partial<Project> = {}, vars: VariableDef[] = []): Built {
  return build([{ id: 'a', slides }], { variables: [...LOGIC_VARS, ...vars], ...extra });
}

const hub = (extra: Partial<Slide> = {}): Slide =>
  slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])], ...extra });
const back = (id = 'a.s2', extra: Partial<Slide> = {}): Slide =>
  slide(id, { objects: [button(`${id}/2`, [go('a.s1')])], ...extra });

describe('catálogo da L03', () => {
  it('severidades padrão (F6_DESENHO §D4.2)', () => {
    const sev = Object.fromEntries(
      [...NEW_CODES].map((c) => [c, VERIFY_CODES[c as keyof typeof VERIFY_CODES].severity]),
    );
    expect(sev).toEqual({
      'flow.tapAnywhereMenu': 'warn',
      'anim.clickGroupInDialogue': 'warn',
      'text.smallOnPhone': 'info',
      'logic.varUndeclared': 'error',
      'logic.varNeverWritten': 'info',
      'logic.varNeverRead': 'info',
      'logic.conditionConstant': 'warn',
      'logic.watchSelfTrigger': 'warn',
      'logic.hudCoversUi': 'warn',
      'logic.hudIgnoredField': 'info',
      'logic.hudOnEnterWrites': 'error',
      'logic.itemUnknown': 'warn',
      'logic.linkIntoConditional': 'info',
      'logic.imageExprAssets': 'warn',
      'logic.meterRange': 'warn',
      'logic.tableType': 'warn',
      'script.opaque': 'info',
    });
  });

  it('o kitchen sink da F6 dispara cada código novo (e o resto do relatório continua determinístico)', () => {
    const k = logicKitchenSink();
    const run = () =>
      verifyProject(k.built.project, k.built.sections, { tables: k.tables, scriptVars: NONE, now: () => new Date(0) });
    const produced = new Set(run().issues.map((i) => i.code));
    expect([...NEW_CODES].filter((c) => !produced.has(c as VerifyIssue['code']))).toEqual([]);
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});

describe('flow.tapAnywhereMenu', () => {
  const tap = { onClick: false, tapAnywhere: true };
  it('2 botões que recebem o toque para 2 destinos num slide de fala = aviso; 1 botão, ou os 2 para o mesmo lugar, não', () => {
    const menu = project([
      slide('a.s1', {
        advance: tap,
        objects: [button('a.s1/2', [go('a.s2')]), button('a.s1/3', [go('a.s3')], { x: 0 })],
      }),
      back(),
      back('a.s3'),
    ]);
    expect(only(menu, 'flow.tapAnywhereMenu').map((i) => i.slideId)).toEqual(['a.s1']);
    const one = project([slide('a.s1', { advance: tap, objects: [button('a.s1/2', [go('a.s2')])] }), back()]);
    expect(only(one, 'flow.tapAnywhereMenu')).toEqual([]);
    const same = project([
      slide('a.s1', {
        advance: tap,
        objects: [button('a.s1/2', [go('a.s2')]), button('a.s1/3', [go('a.s2')], { x: 0 })],
      }),
      back(),
    ]);
    expect(only(same, 'flow.tapAnywhereMenu')).toEqual([]);
  });

  it('escolhas num slide de fala = aviso; botão SEM `ui` não conta (é o flow.inertNav, não um menu); fora da fala nada', () => {
    const choices = project([
      slide('a.s1', {
        advance: tap,
        objects: [button('a.s1/2', [go('a.s2')]), button('a.s1/3', [go('a.s2')], { x: 0 })],
        choices: { items: ['a.s1/2', 'a.s1/3'] },
      }),
      back(),
    ]);
    expect(only(choices, 'flow.tapAnywhereMenu')).toHaveLength(1);
    const inert = project([
      slide('a.s1', {
        advance: tap,
        objects: [button('a.s1/2', [go('a.s2')]), shape('a.s1/3', { x: 0, on: { click: [go('a.s3')] } })],
      }),
      back(),
      back('a.s3'),
    ]);
    expect(only(inert, 'flow.tapAnywhereMenu')).toEqual([]);
    expect(only(inert, 'flow.inertNav')).toHaveLength(1);
    const kiosk = project([
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')]), button('a.s1/3', [go('a.s3')], { x: 0 })] }),
      back(),
      back('a.s3'),
    ]);
    expect(only(kiosk, 'flow.tapAnywhereMenu')).toEqual([]);
  });
});

describe('anim.clickGroupInDialogue', () => {
  const group = (trigger: 'click' | 'auto') =>
    ({
      main: [
        {
          trigger,
          effects: [
            {
              target: { object: 'a.s1/2' },
              class: 'emph',
              start: 'click',
              delay: 0,
              behaviors: [{ type: 'anim', attr: 'ppt_x', delay: 0, dur: 100, from: 0, to: 1 }],
            },
          ],
        },
      ],
    }) as Slide['timeline'];
  it('grupo "Ao Clicar" num slide de fala sem "Após" = aviso; com "Após", automático ou fora da fala, não', () => {
    const mk = (advance: Slide['advance'], trigger: 'click' | 'auto') =>
      project([
        slide('a.s1', { advance, objects: [button('a.s1/2', [go('a.s2')])], timeline: group(trigger) as never }),
        back(),
      ]);
    expect(only(mk({ onClick: false, tapAnywhere: true }, 'click'), 'anim.clickGroupInDialogue')).toHaveLength(1);
    expect(only(mk({ onClick: false, tapAnywhere: true, afterMs: 0 }, 'click'), 'anim.clickGroupInDialogue')).toEqual(
      [],
    );
    expect(only(mk({ onClick: false, tapAnywhere: true }, 'auto'), 'anim.clickGroupInDialogue')).toEqual([]);
    expect(only(mk({ onClick: false }, 'click'), 'anim.clickGroupInDialogue')).toEqual([]);
  });
});

describe('text.smallOnPhone', () => {
  it('um achado por SLIDE, no menor texto; 18 pt (12 px no 800×360) não; texto-dado e forma-imagem não contam', () => {
    const b = project([
      hub({
        objects: [
          button('a.s1/2', [go('a.s2')]),
          textShape('a.s1/3', 'pequeno', 14),
          textShape('a.s1/4', 'menor', 11, { y: 300 }),
          textShape('a.s1/5', 'ok', 18, { y: 0 }),
        ],
      }),
      back('a.s2', {
        objects: [
          button('a.s2/2', [go('a.s1')]),
          textShape('a.s2/3', 'dado', 9, {
            text: {
              insets: { l: 0, t: 0, r: 0, b: 0 },
              anchor: 't',
              wrap: true,
              autofit: 'none',
              role: 'data',
              paragraphs: [{ runs: [{ text: 'dado', font: 'Arimo', size: 9, color: '#000000' }] }],
            },
          } as never),
        ],
      }),
    ]);
    const r = only(b, 'text.smallOnPhone');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ slideId: 'a.s1', objectId: 'a.s1/4' });
    expect(r[0]?.message).toMatch(/^2 textos com menos de 12 px .* o menor tem 7\.3 px — «4»$/);
  });

  it('"Reduzir o texto quando houver excesso" conta (fontScale) e o Rótulo de Variável com tamanho também', () => {
    const shrink = textShape('a.s1/3', 'encolhido', 20, {
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'normal',
        fontScale: 0.5,
        paragraphs: [{ runs: [{ text: 'encolhido', font: 'Arimo', size: 20, color: '#000000' }] }],
      },
    } as never);
    const label = {
      id: 'a.s2/3',
      name: 'Placar',
      kind: 'control',
      x: 0,
      y: 0,
      w: 100,
      h: 20,
      control: { type: 'label', text: '{Placar}', style: { font: 'Arimo', size: 12, color: '#000000' } },
    } as never;
    const b = project([
      hub({ objects: [button('a.s1/2', [go('a.s2')]), shrink] }),
      back('a.s2', { objects: [button('a.s2/2', [go('a.s1')]), label] }),
    ]);
    expect(only(b, 'text.smallOnPhone').map((i) => i.objectId)).toEqual(['a.s1/3', 'a.s2/3']);
  });
});

describe('variáveis (varUndeclared, varNeverWritten, varNeverRead, conditionConstant)', () => {
  it('temporizador, regra do slide e Regra do Capítulo: o lugar sai SEM ":" (as frases do editor cortam no ":") e a regra do capítulo cita o capítulo pelo nome', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            hub({
              timers: [{ id: 't1', afterMs: 500, when: 'Fantasma1 > 0', actions: [go('a.s2')] }],
              watches: [{ id: 'w1', vars: ['n'], actions: [{ do: 'if', cond: 'Fantasma2 > 0', then: [go('a.s2')] }] }],
            }),
            back(),
          ],
          watches: [
            { id: 'cw1', when: 'Fantasma3 > 0', actions: [go('a.s2')] },
            { id: 'cw2', when: '1 > 2', actions: [go('a.s2')] },
          ],
        },
      ],
      { variables: LOGIC_VARS },
    );
    const undeclared = only(b, 'logic.varUndeclared');
    // (os achados sem slide vêm antes na ordem do relatório)
    expect(undeclared.map((i) => i.message)).toEqual([
      'variável não declarada "Fantasma3" em chapter.watch[cw1].when do capítulo a «a»: "Fantasma3 > 0"',
      'variável não declarada "Fantasma1" em slide.timer[t1].when: "Fantasma1 > 0"',
      'variável não declarada "Fantasma2" em slide.watch[w1] > if.cond: "Fantasma2 > 0"',
    ]);
    expect(undeclared.map((i) => i.slideId)).toEqual([undefined, 'a.s1', 'a.s1']);
    expect(only(b, 'logic.conditionConstant').map((i) => i.message)).toEqual([
      'condição "1 > 2" (chapter.watch[cw2].when) do capítulo a «a» é sempre falsa: só tem valores fixos — a regra nunca dispara',
    ]);
    // o texto antigo do lugar não muda (os achados dos jogos importados continuam os mesmos)
    expect(messageWhere('object.click>if>setVar.value')).toBe('object.click > setVar.value');
    expect(messageWhere('object.visibleWhen')).toBe('visibleWhen');
    expect(messageWhere('slide.timer:t-1>if>setVar.value')).toBe('slide.timer[t-1] > setVar.value');
    expect(messageWhere('chapter.watch:cw_1.vars')).toBe('chapter.watch[cw_1].vars');
  });

  it('variável não declarada numa condição/modelo = ERRO (bloqueia o build); declarada, não', () => {
    const b = project([
      hub({
        objects: [button('a.s1/2', [go('a.s2', { when: 'Fantasma > 1' })]), textShape('a.s1/3', 'x', 20, { y: 0 })],
      }),
      back(),
    ]);
    const r = only(b, 'logic.varUndeclared');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'error', slideId: 'a.s1', objectId: 'a.s1/2' });
    const ok = project([hub({ objects: [button('a.s1/2', [go('a.s2', { when: 'Placar > 1' })])] }), back()]);
    expect(only(ok, 'logic.varUndeclared')).toEqual([]);
  });

  it('lida e nunca escrita = info; escrita e nunca lida = info; lida E escrita, nada', () => {
    const read = project([hub({ objects: [button('a.s1/2', [go('a.s2', { when: 'Placar > 1' })])] }), back()]);
    expect(only(read, 'logic.varNeverWritten').map((i) => i.message)).toEqual([
      'variável "Placar" é lida (1 lugar(es), ex. object.click > goto.when em a.s1) mas nada a escreve: vale sempre o valor inicial (0)',
    ]);
    const wrote = project([
      hub({ objects: [button('a.s1/2', [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }, go('a.s2')])] }),
      back(),
    ]);
    expect(only(wrote, 'logic.varNeverRead').map((i) => i.path)).toEqual(['project.json#$.variables[1]']);
    const both = project([
      hub({
        objects: [
          button('a.s1/2', [
            { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
            go('a.s2', { when: 'Placar > 1' }),
          ]),
        ],
      }),
      back(),
    ]);
    expect(
      [...only(both, 'logic.varNeverWritten'), ...only(both, 'logic.varNeverRead')].filter((i) =>
        i.message.includes('Placar'),
      ),
    ).toEqual([]);
  });

  it('Campo de Texto, prompt, regra (`vars`), módulos da engine e scripts contam', () => {
    const field = {
      id: 'a.s1/3',
      name: 'Campo',
      kind: 'control',
      x: 0,
      y: 0,
      w: 200,
      h: 80,
      control: { type: 'textInput', variable: 'Placar' },
    } as never;
    const b = project([
      hub({
        objects: [button('a.s1/2', [go('a.s2')]), field],
        watches: [{ id: 'w1', vars: ['Placar'], actions: [go('a.s2')] }],
      }),
      back(),
    ]);
    expect(
      [...only(b, 'logic.varNeverWritten'), ...only(b, 'logic.varNeverRead')].filter((i) =>
        i.message.includes('Placar'),
      ),
    ).toEqual([]);
    // módulo da engine: `Vida` só lida pela batalha (padrão `maxHpVar`) e `cards` (deck) — estado do módulo, sem achado
    const mod = project(
      [hub({ objects: [button('a.s1/2', [go('a.s2', { when: 'Vida > 0' })])] }), back()],
      { modules: [{ id: 'battle', entry: 'builtin:battle' }] },
      [{ name: 'Vida', type: 'number', initial: 100, scope: 'series' }],
    );
    expect(only(mod, 'logic.varNeverWritten')).toEqual([]);
    expect(only(mod, 'logic.conditionConstant')).toEqual([]);
    // config do projeto troca o nome (como o `readConfig` do kit)
    const renamed = project(
      [hub({ objects: [button('a.s1/2', [go('a.s2', { when: 'VidaMax > 0' })])] }), back()],
      { modules: [{ id: 'b2', entry: 'builtin:battle', config: { maxHpVar: 'VidaMax' } }] },
      [{ name: 'VidaMax', type: 'number', initial: 100, scope: 'series' }],
    );
    expect(only(renamed, 'logic.varNeverWritten')).toEqual([]);
    // script: `'any'` (o padrão com script) desliga; a lista informada pelo editor vale
    const script = project([hub({ objects: [button('a.s1/2', [go('a.s2', { when: 'Placar > 1' })])] }), back()], {
      modules: [{ id: 'm', entry: 'scripts/m.ts' }],
    });
    const run = (scriptVars?: ScriptVars) =>
      verifyProject(script.project, script.sections, scriptVars ? { scriptVars } : {}).issues.filter(
        (i) => i.code === 'logic.varNeverWritten',
      );
    expect(run()).toEqual([]);
    expect(run('any')).toEqual([]);
    expect(run({ reads: [], writes: ['Placar'] })).toEqual([]);
    expect(run({ reads: [], writes: [] })).toHaveLength(1);
  });

  it('condição constante: sempre falsa por literais ou por variável que nada escreve (aviso); com escrita, não', () => {
    const lit = project([hub({ objects: [button('a.s1/2', [go('a.s2', { when: '1 > 2' })])] }), back()]);
    expect(only(lit, 'logic.conditionConstant').map((i) => i.message)).toEqual([
      'condição "1 > 2" (object.click > goto.when) é sempre falsa: só tem valores fixos — o que depende dela nunca roda',
    ]);
    const never = project([
      hub({ objects: [button('a.s1/2', [go('a.s2')])] }),
      back('a.s2', { showWhen: 'Placar >= 3' }),
    ]);
    expect(only(never, 'logic.conditionConstant').map((i) => i.message)).toEqual([
      'condição "Placar >= 3" (slide.showWhen) é sempre falsa: só depende de "Placar", que nada escreve — o slide nunca aparece na sequência',
    ]);
    const writes = project([
      hub({ objects: [button('a.s1/2', [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }, go('a.s2')])] }),
      back('a.s2', { showWhen: 'Placar >= 3' }),
    ]);
    expect(only(writes, 'logic.conditionConstant')).toEqual([]);
    // função do jogo (visitou, rand) nunca é "constante"
    const fn = project([hub({ objects: [button('a.s1/2', [go('a.s2', { when: 'visited("a.s2")' })])] }), back()]);
    expect(only(fn, 'logic.conditionConstant')).toEqual([]);
  });
});

describe('logic.watchSelfTrigger', () => {
  const add = (name: string): Action => ({ do: 'setVar', name, op: 'add', value: '1' });
  it('regra com `vars` que soma na própria variável sem condição = aviso', () => {
    const b = project([hub({ watches: [{ id: 'w1', vars: ['n'], actions: [add('n')] }] }), back()]);
    expect(only(b, 'logic.watchSelfTrigger').map((i) => i.slideId)).toEqual(['a.s1']);
  });
  it('não: `when` que depende dela, ação dentro de "Se…", valor fixo, outra variável, só `when` (subida)', () => {
    const cases: NonNullable<Slide['watches']>[] = [
      [{ id: 'w1', vars: ['n'], when: 'n < 3', actions: [add('n')] }],
      [{ id: 'w1', vars: ['n'], actions: [{ do: 'if', cond: 'n < 3', then: [add('n')] }] }],
      [{ id: 'w1', vars: ['n'], actions: [{ do: 'setVar', name: 'n', op: 'set', value: '0' }] }],
      [{ id: 'w1', vars: ['n'], actions: [add('Placar')] }],
      [{ id: 'w1', when: 'n > 2', actions: [add('n')] }],
    ];
    for (const w of cases)
      expect(only(project([hub({ watches: w }), back()]), 'logic.watchSelfTrigger'), JSON.stringify(w)).toEqual([]);
  });
  it('Regra do Capítulo também (citada pelo caminho no project.json)', () => {
    const b = build([{ id: 'a', slides: [hub(), back()], watches: [{ id: 'cw', vars: ['n'], actions: [add('n')] }] }], {
      variables: LOGIC_VARS,
    });
    expect(only(b, 'logic.watchSelfTrigger').map((i) => i.path)).toEqual(['project.json#$.chapters[0].watches[0]']);
  });
});

describe('HUD (hudCoversUi, hudIgnoredField, hudOnEnterWrites)', () => {
  const hudButton = (x: number, y: number) =>
    shape('a.s9/2', { x, y, w: 100, h: 100, on: { click: [{ do: 'menu', menu: 'pause' }] } });
  const withHud = (hud: Slide, slides: Slide[] = [hub(), back()]) =>
    build([{ id: 'a', slides: [...slides, hud], hud: 'a.s9' }], { variables: LOGIC_VARS });

  it('botão do HUD por cima de um botão `ui` = 1 achado no slide do HUD com os outros slides em `alsoIn`; longe, nada', () => {
    const covered = withHud(hudSlide('a.s9', [hudButton(400, 200)]));
    const r = only(covered, 'logic.hudCoversUi');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ slideId: 'a.s9', objectId: 'a.s9/2', alsoIn: ['a.s1', 'a.s2'] });
    expect(only(withHud(hudSlide('a.s9', [hudButton(0, 0)])), 'logic.hudCoversUi')).toEqual([]);
  });

  it('pela regra de toque do player: num slide comum, botão SEM "Recebe Toque" conta; num "tocar em qualquer lugar", não', () => {
    const plain = withHud(hudSlide('a.s9', [hudButton(0, 0)]), [
      hub({
        objects: [button('a.s1/2', [go('a.s2')]), shape('a.s1/3', { x: 10, y: 10, on: { click: [go('a.s2')] } })],
      }),
      back(),
    ]);
    const r = only(plain, 'logic.hudCoversUi');
    expect(r).toHaveLength(1);
    expect(r[0]?.message).toMatch(/ex\. a\.s1\/3 em a\.s1\)/);
    expect(r[0]?.alsoIn).toEqual(['a.s1']);
    // o mesmo botão sem `ui` num slide "tocar em qualquer lugar": o toque nele avança a fala, não é dele
    const tap = withHud(hudSlide('a.s9', [hudButton(0, 0)]), [
      hub({
        advance: { onClick: false, tapAnywhere: true },
        objects: [button('a.s1/2', [go('a.s2')]), shape('a.s1/3', { x: 10, y: 10, on: { click: [go('a.s2')] } })],
      }),
      back(),
    ]);
    expect(only(tap, 'logic.hudCoversUi')).toEqual([]);
    // transparente ao toque (hit: none) também não
    const none = withHud(hudSlide('a.s9', [hudButton(0, 0)]), [
      hub({
        objects: [
          button('a.s1/2', [go('a.s2')]),
          shape('a.s1/3', { x: 10, y: 10, hit: 'none', on: { click: [go('a.s2')] } }),
        ],
      }),
      back(),
    ]);
    expect(only(none, 'logic.hudCoversUi')).toEqual([]);
  });

  it('`hud: hide` e minigame sem `show` não contam; minigame com `show`: os objetos do minigame contam', () => {
    const hidden = withHud(hudSlide('a.s9', [hudButton(400, 200)]), [
      hub({ hud: 'hide' }),
      back('a.s2', { hud: 'hide' }),
    ]);
    expect(only(hidden, 'logic.hudCoversUi')).toEqual([]);
    const game = (hud?: 'show') =>
      withHud(hudSlide('a.s9', [hudButton(0, 0)]), [
        hub({ hud: 'hide' }),
        slide('a.s2', {
          module: { module: 'battle', onWin: [go('a.s1')] },
          objects: [shape('a.s2/2', { x: 10, y: 10, w: 50, h: 50 })],
          ...(hud ? { hud } : {}),
        }),
      ]);
    expect(only(game(), 'logic.hudCoversUi')).toEqual([]);
    expect(only(game('show'), 'logic.hudCoversUi')).toHaveLength(1);
  });

  it('campos que o HUD ignora = info; "Ao Entrar" que muda estado = ERRO; o que não muda (som), nada', () => {
    const ignored = withHud(
      hudSlide('a.s9', [], {
        advance: { onClick: false, afterMs: 100 },
        watches: [{ id: 'w', when: 'n > 0', actions: [] }],
      }),
    );
    expect(only(ignored, 'logic.hudIgnoredField').map((i) => i.message)).toEqual([
      'slide do HUD com avanço, regras do slide: no HUD isso não vale',
    ]);
    const writes = withHud(
      hudSlide('a.s9', [], {
        onEnter: [{ do: 'if', cond: 'n > 0', then: [{ do: 'giveItem', list: 'Itens', item: '"chave"' }, go('a.s1')] }],
      }),
    );
    const w = only(writes, 'logic.hudOnEnterWrites');
    expect(w).toHaveLength(1);
    expect(w[0]?.severity).toBe('error');
    expect(w[0]?.message).toMatch(/\(giveItem, goto\)/);
    // perfil: conquista e capítulo concluído também são gravados a cada montagem
    const profile = withHud(
      hudSlide('a.s9', [], { onEnter: [{ do: 'setFlag', name: 'viu', value: 'true' }, { do: 'completeChapter' }] }),
    );
    expect(only(profile, 'logic.hudOnEnterWrites').map((i) => i.message)).toEqual([
      '"Ao Entrar" do slide do HUD muda o estado do jogo (setFlag, completeChapter): roda a cada montagem do HUD, inclusive ao carregar um save — use o valor inicial da variável',
    ]);
    const fine = withHud(hudSlide('a.s9', [], { onEnter: [{ do: 'show', targets: ['a.s9/3'] }] }));
    expect([...only(fine, 'logic.hudOnEnterWrites'), ...only(fine, 'logic.hudIgnoredField')]).toEqual([]);
  });
});

describe('itens, links para slide condicional, imagens calculadas, barras, tabelas, scripts', () => {
  const itens = {
    tables: [
      {
        id: 'itens',
        file: 'data/itens.json',
        columns: [
          { name: 'nome', type: 'string' as const },
          { name: 'imagem', type: 'asset' as const },
        ],
      },
    ],
  };
  const tables: Record<string, JsonValue> = { itens: ITENS_DATA };

  it('item literal fora da tabela de itens (dar, tirar, "tem o item") = aviso; da tabela, nada; sem os dados, não roda', () => {
    const b = project(
      [
        hub({
          objects: [
            button('a.s1/2', [
              { do: 'giveItem', list: 'Itens', item: '"espada"' },
              { do: 'removeItem', list: 'Itens', item: '"chave"' },
              go('a.s2', { when: 'has(Itens, "escudo")' }),
            ]),
          ],
        }),
        back(),
      ],
      itens,
    );
    const r = only(b, 'logic.itemUnknown', { tables });
    expect(r.map((i) => /item "([^"]+)"/.exec(i.message)?.[1])).toEqual(['espada', 'escudo']);
    expect(only(b, 'logic.itemUnknown')).toEqual([]);
  });

  it('link explícito para slide com showWhen = info; sob a MESMA condição, não', () => {
    const b = project([
      hub({
        objects: [button('a.s1/2', [go('a.s2')]), button('a.s1/3', [go('a.s2', { when: 'Placar >= 3' })], { x: 0 })],
      }),
      back('a.s2', { showWhen: 'Placar >= 3' }),
    ]);
    expect(only(b, 'logic.linkIntoConditional').map((i) => i.objectId)).toEqual(['a.s1/2']);
  });

  it('imagem calculada: literal/tabela com coluna de imagens = conhecida; `str(n)` = aviso', () => {
    const b = project(
      [
        hub({
          objects: [
            button('a.s1/2', [go('a.s2')]),
            exprImage('a.s1/3', 'table("itens", at(Itens, 0), "imagem")'),
            exprImage('a.s1/4', 'n > 0 ? "b0bddbff73a4d537" : null'),
            exprImage('a.s1/5', 'str(n)'),
          ],
        }),
        back(),
      ],
      itens,
    );
    expect(only(b, 'logic.imageExprAssets').map((i) => i.objectId)).toEqual(['a.s1/5']);
  });

  it('barra com máximo ≤ mínimo constantes = aviso; com variável, não', () => {
    const b = project([
      hub({
        objects: [
          button('a.s1/2', [go('a.s2')]),
          meter('a.s1/3', 'n', '3', { min: '3' }),
          meter('a.s1/4', 'n', 'Placar', { min: '5' }),
          meter('a.s1/5', 'n', '3'),
        ],
      }),
      back(),
    ]);
    expect(only(b, 'logic.meterRange').map((i) => i.objectId)).toEqual(['a.s1/3']);
  });

  it('célula fora do tipo da coluna = aviso por coluna; tabela sem colunas, nada', () => {
    const b = project([hub(), back()], {
      tables: [
        {
          id: 'precos',
          file: 'data/precos.json',
          columns: [
            { name: 'preco', type: 'number' },
            { name: 'raro', type: 'boolean' },
          ],
        },
        { id: 'livre', file: 'data/livre.json' },
      ],
    });
    const r = only(b, 'logic.tableType', {
      tables: {
        precos: [
          { key: 'a', preco: 'dez', raro: true },
          { key: 'b', preco: 3, raro: 'sim' },
        ],
        livre: { x: { y: 1 } },
      },
    });
    expect(r.map((i) => i.message)).toEqual([
      'tabela "precos", coluna "preco" (número): 1 célula(s) fora do tipo (ex. "a": "dez")',
      'tabela "precos", coluna "raro" (sim/não): 1 célula(s) fora do tipo (ex. "b": "sim")',
    ]);
    expect(r[0]?.path).toBe('data/precos.json');
  });

  it('script usado = UM info por módulo (no 1º slide, os outros em `alsoIn`); declarado sem uso ou da engine, nada', () => {
    const b = project(
      [
        hub({ onEnter: [{ do: 'runScript', module: 'm', fn: 'f' }] }),
        back('a.s2', { module: { module: 'm', onWin: [go('a.s1')] } }),
      ],
      {
        modules: [
          { id: 'm', entry: 'scripts/m.ts' },
          { id: 'n', entry: 'scripts/n.ts' },
          { id: 'battle', entry: 'builtin:battle' },
        ],
      },
    );
    const r = only(b, 'script.opaque');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ slideId: 'a.s1', alsoIn: ['a.s2'] });
  });
});

describe('fixtures do formato (critério b)', () => {
  const fixtures = fileURLToPath(new URL('../../format/fixtures/', import.meta.url));
  const load = (name: string): { project: Project; sections: SectionFile[]; tables: Record<string, JsonValue> } => {
    const dir = `${fixtures}${name}/`;
    const project = assertValidProject(JSON.parse(readFileSync(`${dir}project.json`, 'utf8')), ENGINE_ACCEPT);
    const sections = project.chapters.flatMap((c) =>
      c.sections.map((s) => assertValidSectionFile(JSON.parse(readFileSync(`${dir}${s.file}`, 'utf8')), ENGINE_ACCEPT)),
    );
    const tables = Object.fromEntries(
      project.tables.map((t) => [t.id, JSON.parse(readFileSync(`${dir}${t.file}`, 'utf8')) as JsonValue]),
    );
    return { project, sections, tables };
  };
  const added = (name: string): string[] => {
    const f = load(name);
    return verifyProject(f.project, f.sections, { tables: f.tables })
      .issues.filter((i) => NEW_CODES.has(i.code))
      .map((i) => `${i.code} ${i.slideId ?? ''} ${i.objectId ?? ''}`.trim());
  };

  it('minimal: só o `seenIntro` que o clique grava e nada lê (verdadeiro)', () => {
    expect(added('minimal')).toEqual(['logic.varNeverRead']);
  });
  it('vn: só a mensagem de chat de 16 pt (10,7 px no 800×360 — verdadeiro), nos 2 slides de chat', () => {
    expect(added('vn')).toEqual([
      'text.smallOnPhone cena.s10 layout:chat/2NPFZHP3586KNSANDEENBT3G7H',
      'text.smallOnPhone cena.s11 layout:chat/2NPFZHP3586KNSANDEENBT3G7H',
    ]);
  });
  it('logic: só o link do alvo do QTE para o bônus condicional e o script (os dois de propósito na fixture)', () => {
    expect(added('logic')).toEqual(['logic.linkIntoConditional jogo.s4 jogo.s4/2', 'script.opaque jogo.s7']);
  });
});
