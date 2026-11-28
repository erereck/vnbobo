/**
 * Construtores SINTÉTICOS da F6 (L03) para os testes do verificador: um "kitchen sink" que dispara cada
 * código novo (`logic.*`, `script.opaque` e as três regras adiadas da F4) e atalhos de slides com a lógica
 * (temporizador, regra, HUD, "mostrar na sequência"). Nada de conteúdo real; tudo passa pelo validador com
 * `ENGINE_ACCEPT` (`build.ts`).
 */
import type { Action, JsonValue, SceneObject, Slide, SlideId, VariableDef } from '@vnbobo/format';
import { ASSET, build, button, go, shape, slide, type Built } from './build.ts';

/** Variáveis padrão dos testes da lógica. */
export const LOGIC_VARS: VariableDef[] = [
  { name: 'n', type: 'number', initial: 0, scope: 'series' },
  { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
  { name: 'Itens', type: 'list', initial: [], scope: 'series', itemTable: 'itens' },
];

/** Forma com texto (tamanho em pt). */
export function textShape(id: string, text: string, size: number, extra: Partial<SceneObject> = {}): SceneObject {
  return shape(id, {
    x: 100,
    y: 100,
    w: 400,
    h: 80,
    text: {
      insets: { l: 0, t: 0, r: 0, b: 0 },
      anchor: 't',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ runs: [{ text, font: 'Arimo', size, color: '#000000' }] }],
    },
    ...extra,
  } as never);
}

/** Barra (`control meter`). */
export function meter(id: string, value: string, max: string, extra: Record<string, unknown> = {}): SceneObject {
  return {
    id,
    name: id,
    kind: 'control',
    x: 20,
    y: 20,
    w: 200,
    h: 20,
    control: { type: 'meter', value, max, fill: { type: 'solid', color: '#E03C31' }, ...extra },
  } as unknown as SceneObject;
}

/** Imagem com "Trocar imagem conforme…". */
export function exprImage(id: string, imageExpr: string): SceneObject {
  return { id, name: id, kind: 'image', x: 0, y: 0, w: 80, h: 80, image: { asset: ASSET }, imageExpr } as SceneObject;
}

/** Slide do HUD (oculto, `system`). */
export function hudSlide(id: SlideId, objects: SceneObject[], extra: Partial<Slide> = {}): Slide {
  return slide(id, { hidden: true, kind: 'system', objects, ...extra });
}

export const ITENS_DATA: JsonValue = { chave: { nome: 'Chave', imagem: ASSET }, mapa: { nome: 'Mapa', imagem: ASSET } };

/**
 * Um projeto que dispara CADA código novo da L03 (um caso de cada). Rode com `tables` (itens e preços) e
 * `scriptVars: { reads: [], writes: [] }` (sem isso o script desliga as regras de variável — `'any'`).
 */
export function logicKitchenSink(): { built: Built; tables: Record<string, JsonValue> } {
  const tap = { onClick: false, tapAnywhere: true };
  const slides: Slide[] = [
    slide('a.s1', {
      objects: [
        button('a.s1/2', [go('a.s2')]),
        button('a.s1/3', [go('a.s5')], { y: 0 }), // logic.linkIntoConditional (a.s5 tem showWhen)
        button('a.s1/4', [{ do: 'setVar', name: 'SoEscrita', op: 'set', value: '1' }], { x: 0 }), // logic.varNeverRead
        shape('a.s1/5', { x: 700, y: 0, w: 60, h: 60, visibleWhen: 'Fantasma > 0' }), // logic.varUndeclared
        shape('a.s1/6', { x: 700, y: 100, w: 60, h: 60, visibleWhen: 'Constante > 5' }), // varNeverWritten + conditionConstant
        button('a.s1/7', [{ do: 'giveItem', list: 'Itens', item: '"espada"' }], { x: 0, y: 0 }), // logic.itemUnknown
        textShape('a.s1/8', 'letra miúda', 10, { x: 100, y: 460 }), // text.smallOnPhone
        exprImage('a.s1/9', 'str(n)'), // logic.imageExprAssets
        meter('a.s1/10', 'n', '0', { min: '5' }), // logic.meterRange
      ],
      onEnter: [{ do: 'runScript', module: 'macro', fn: 'bonus' }], // script.opaque
      watches: [{ id: 'w1', vars: ['n'], actions: [{ do: 'setVar', name: 'n', op: 'add', value: '1' }] }], // logic.watchSelfTrigger
    }),
    slide('a.s2', {
      advance: tap,
      objects: [button('a.s2/2', [go('a.s3')]), button('a.s2/3', [go('a.s1')], { x: 0 })], // flow.tapAnywhereMenu
      timeline: {
        main: [
          {
            trigger: 'click', // anim.clickGroupInDialogue
            effects: [
              {
                target: { object: 'a.s2/2' },
                class: 'emph',
                start: 'click',
                delay: 0,
                behaviors: [{ type: 'anim', attr: 'ppt_x', delay: 0, dur: 100, from: 0, to: 1 }],
              },
            ],
          },
        ],
      } as never,
    }),
    slide('a.s3', { objects: [button('a.s3/2', [go('a.s1')], { x: 20, y: 20, w: 120, h: 80 })] }), // coberto pelo HUD
    slide('a.s4', { objects: [button('a.s4/2', [go('a.s1')])] }),
    slide('a.s5', { showWhen: 'Placar >= 3', objects: [button('a.s5/2', [go('a.s1')])] }),
    hudSlide(
      'a.s9',
      [shape('a.s9/2', { x: 0, y: 0, w: 200, h: 120, on: { click: [{ do: 'menu', menu: 'pause' }] } })], // logic.hudCoversUi
      {
        onEnter: [{ do: 'setVar', name: 'Placar', op: 'set', value: '0' }], // logic.hudOnEnterWrites
        timers: [{ id: 't1', afterMs: 1000, actions: [{ do: 'sound', asset: ASSET } as Action] }], // logic.hudIgnoredField
      },
    ),
  ];
  const built = build([{ id: 'a', slides, hud: 'a.s9' }], {
    variables: [
      ...LOGIC_VARS,
      { name: 'SoEscrita', type: 'number', initial: 0, scope: 'series' },
      { name: 'Constante', type: 'number', initial: 1, scope: 'series' },
    ],
    tables: [
      {
        id: 'itens',
        file: 'data/itens.json',
        columns: [
          { name: 'nome', type: 'string' },
          { name: 'imagem', type: 'asset' },
        ],
      },
      { id: 'precos', file: 'data/precos.json', columns: [{ name: 'preco', type: 'number' }] }, // logic.tableType
    ],
    modules: [{ id: 'macro', entry: 'scripts/macro.ts' }],
  });
  return { built, tables: { itens: ITENS_DATA, precos: { espada: { preco: 'caro' }, escudo: { preco: 3 } } } };
}
