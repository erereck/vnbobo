import {
  childActionLists,
  forEachAction,
  forEachActionIn,
  type Action,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import section from '@vnbobo/format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { collectActionLists, interactionReachable, labeledChildLists, listNavigation } from '../src/actions.ts';
import { ASSET, button, go, next, shape, slide } from './build.ts';

/** Slide com ação em TODO local que `forEachAction` conhece. */
function everySite(): Slide {
  const a = (n: number): Action => ({ do: 'setVar', name: 'n', op: 'set', value: String(n) });
  return slide('a.s1', {
    objects: [
      button('a.s1/2', [a(1)]),
      shape('a.s1/3', { on: { hover: [a(2)] } }),
      shape('a.s1/4', {
        text: {
          insets: { l: 0, t: 0, r: 0, b: 0 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          paragraphs: [
            {
              runs: [{ text: 'x', font: 'Arial', size: 10, color: '#000000', link: { click: [a(3)], hover: [a(4)] } }],
            },
          ],
        },
      }),
      {
        id: 'a.s1/5',
        name: 'c',
        kind: 'control',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        control: { type: 'textInput', variable: 'n', onSubmit: [a(5)] },
      },
      {
        id: 'a.s1/6',
        name: 'g',
        kind: 'group',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        children: [shape('a.s1/7', { on: { click: [{ do: 'if', cond: 'n > 0', then: [a(6)], else: [a(7)] }] } })],
      },
    ],
    advance: { onClick: false, tapActions: [a(8)] },
    onEnter: [{ do: 'giveItem', list: 'n', item: '1', onFull: [a(9)] }],
    onExit: [{ do: 'prompt', variable: 'n', then: [a(10)] }],
    input: { chart: [a(11)] },
    module: { module: 'battle', onWin: [a(12)], onLose: [a(13)], outcomes: { fugiu: [a(14)] } },
    challenge: {
      title: 't',
      onWin: [a(15)],
      onLose: [a(16)],
      onSkip: [a(17)],
      outcomes: { x: [{ do: 'startModule', module: 'battle', onWin: [a(18)], outcomes: { y: [a(19)] } }] },
    },
  });
}

describe('collectActionLists × forEachAction (mesmos locais)', () => {
  it('as listas cobrem exatamente as ações que forEachAction visita (slide com todos os locais)', () => {
    const s = everySite();
    const viaFormat: string[] = [];
    forEachAction(s, (a, site) => viaFormat.push(`${site.where}|${site.objectId ?? ''}|${JSON.stringify(a)}`));
    const viaLists: string[] = [];
    for (const l of collectActionLists(s, { tapAnywhere: false }))
      if (!l.synthetic)
        forEachActionIn(l.list, { where: l.where, ...(l.objectId ? { objectId: l.objectId } : {}) }, (a, site) =>
          viaLists.push(`${site.where}|${site.objectId ?? ''}|${JSON.stringify(a)}`),
        );
    expect(viaLists.sort()).toEqual(viaFormat.sort());
  });

  it('a fixture minimal também bate', () => {
    for (const s of (section as { slides: Slide[] }).slides) {
      const viaFormat: string[] = [];
      forEachAction(s, (a, site) => viaFormat.push(`${site.where}|${JSON.stringify(a)}`));
      const viaLists: string[] = [];
      for (const l of collectActionLists(s, { tapAnywhere: s.advance.tapAnywhere === true }))
        if (!l.synthetic)
          forEachActionIn(l.list, { where: l.where }, (a, site) => viaLists.push(`${site.where}|${JSON.stringify(a)}`));
      expect(viaLists.sort()).toEqual(viaFormat.sort());
    }
  });

  it('labeledChildLists devolve as MESMAS listas de childActionLists, com rótulos', () => {
    const s = everySite();
    forEachAction(s, (a) => {
      expect(labeledChildLists(a).map((l) => l.list)).toEqual(childActionLists(a));
    });
    const ch: Action = { do: 'challenge', title: 't', onWin: [next], onLose: [], onSkip: [], outcomes: { x: [] } };
    expect(labeledChildLists(ch).map((l) => l.outcome)).toEqual(['win', 'lose', 'skip', 'other']);
    expect(labeledChildLists({ do: 'prompt', variable: 'n', then: [] }).map((l) => l.conditional)).toEqual([false]);
  });

  it('tapAnywhere: lista padrão [next] sintetizada; tapActions sem tapAnywhere = inerte', () => {
    const tap = collectActionLists(slide('a.s1', { advance: { onClick: false, tapAnywhere: true } }), {
      tapAnywhere: true,
    });
    expect(tap).toEqual([expect.objectContaining({ where: 'advance.tap', synthetic: true, list: [next] })]);
    const inert = collectActionLists(slide('a.s1', { advance: { onClick: false, tapActions: [next] } }), {
      tapAnywhere: false,
    });
    expect(inert[0]?.inert).toBeDefined();
  });
});

describe('listNavigation (FORMATO §8.1: vale a última)', () => {
  it('incondicional de nível mais alto anula as anteriores (inclusive aninhadas)', () => {
    const r = listNavigation([{ do: 'if', cond: 'n', then: [go('a.s2')] }, go('a.s3'), go('a.s4')], 'all');
    expect(r.effective.map((c) => (c.action as { slide: string }).slide)).toEqual(['a.s4']);
    expect(r.shadowed).toHaveLength(2);
  });

  it('condicional posterior torna a anterior condicional; aninhada não anula', () => {
    const r = listNavigation(
      [go('a.s2'), { do: 'prompt', variable: 'n', then: [go('a.s3')] }, go('a.s4', { when: 'n' })],
      'all',
    );
    expect(r.effective.map((c) => `${(c.action as { slide: string }).slide}${c.conditional ? '?' : ''}`)).toEqual([
      'a.s2?',
      'a.s3?',
      'a.s4?',
    ]);
  });

  it('filtro de resultados: win só segue onWin/onSkip; none não segue nenhum', () => {
    const list: Action[] = [
      { do: 'challenge', title: 't', onWin: [go('a.s2')], onLose: [go('a.s3')], onSkip: [go('a.s4')] },
    ];
    const slides = (mode: 'all' | 'win' | 'none'): string[] =>
      listNavigation(list, mode).effective.map((c) => (c.action as { slide: string }).slide);
    expect(slides('all')).toEqual(['a.s2', 'a.s3', 'a.s4']);
    expect(slides('win')).toEqual(['a.s2', 'a.s4']);
    expect(slides('none')).toEqual([]);
  });

  it('pause/menu ficam fora do acumulador', () => {
    const r = listNavigation([{ do: 'pause' }, { do: 'menu', menu: 'title', when: 'n' }], 'all');
    expect(r.effective).toEqual([]);
    expect(r.menus.map((m) => `${m.action.do}${m.conditional ? '?' : ''}`)).toEqual(['pause', 'menu?']);
  });
});

describe('listNavigation — só uma navegação que SEMPRE produz pedido anula as anteriores', () => {
  const targets = (r: ReturnType<typeof listNavigation>): string[] =>
    r.effective.map(
      (c) => `${c.action.do}${'slide' in c.action ? ` ${c.action.slide}` : ''}${c.conditional ? '?' : ''}`,
    );

  it('padrão: lastViewed e return { fallback: none } podem não fazer nada → as anteriores ficam condicionais', () => {
    expect(targets(listNavigation([go('a.s2'), { do: 'lastViewed' }], 'all'))).toEqual(['goto a.s2?', 'lastViewed']);
    expect(targets(listNavigation([go('a.s2'), { do: 'return', fallback: 'none' }], 'all'))).toEqual([
      'goto a.s2?',
      'return',
    ]);
    // return com fallback next sempre navega (chamador ou próximo)
    const r = listNavigation([go('a.s2'), { do: 'return' }], 'all');
    expect(targets(r)).toEqual(['return']);
    expect(r.shadowed).toHaveLength(1);
  });

  it('predicado do grafo: prev sem destino / alvo inexistente não anulam', () => {
    const always = (a: Action): boolean => a.do !== 'prev' && !(a.do === 'goto' && a.slide === 'a.s99');
    expect(targets(listNavigation([go('a.s3'), { do: 'prev' }], 'all', always))).toEqual(['goto a.s3?', 'prev']);
    expect(targets(listNavigation([go('a.s3'), go('a.s99')], 'all', always))).toEqual(['goto a.s3?', 'goto a.s99']);
  });

  it('checkpoints de startModule/challenge (inclusive aninhados) são coletados', () => {
    const r = listNavigation(
      [
        { do: 'startModule', module: 'battle', checkpoint: 'a.s2', onLose: [{ do: 'retry' }] },
        { do: 'if', cond: 'n', then: [{ do: 'challenge', title: 't', onWin: [], onLose: [], checkpoint: 'a.s3' }] },
      ],
      'all',
    );
    expect(r.checkpoints.map((c) => `${c.action.checkpoint}${c.conditional ? '?' : ''}`)).toEqual(['a.s2', 'a.s3?']);
  });
});

describe('interactionReachable (mesma regra do hit test do render)', () => {
  const click = { on: { click: [go('a.s2')] } };
  const group = (children: SceneObject[], extra: Partial<SceneObject> = {}): SceneObject =>
    ({ id: 'a.s1/2', name: 'g', kind: 'group', x: 0, y: 0, w: 100, h: 100, children, ...extra }) as SceneObject;
  const opts = (uiOnly: boolean) => ({ uiOnly, triggers: new Set<string>() });

  it('hit "none" no objeto ou num grupo ancestral = transparente; grupo só com folhas transparentes também', () => {
    const leaf = shape('a.s1/3', click);
    expect(interactionReachable(leaf, [], 'click', opts(false))).toBe(true);
    expect(interactionReachable(leaf, [group([leaf], { hit: 'none' })], 'click', opts(false))).toBe(false);
    const g = group([shape('a.s1/3', { hit: 'none' }), shape('a.s1/4', { hit: 'none' })], click);
    expect(interactionReachable(g, [], 'click', opts(false))).toBe(false);
    expect(
      interactionReachable(group([shape('a.s1/3', { hit: 'none' }), shape('a.s1/4')], click), [], 'click', opts(false)),
    ).toBe(true);
  });

  it('tapAnywhere: ui no dono ou entre a folha e o dono vale; ui em grupo ACIMA do dono não', () => {
    const leaf = shape('a.s1/3', click);
    expect(interactionReachable(leaf, [group([leaf], { ui: true })], 'click', opts(true))).toBe(false);
    expect(interactionReachable({ ...leaf, ui: true }, [group([leaf])], 'click', opts(true))).toBe(true);
    expect(interactionReachable(group([shape('a.s1/3', { ui: true })], click), [], 'click', opts(true))).toBe(true);
    // hover não depende de ui
    const hover = shape('a.s1/3', { on: { hover: [go('a.s2')] } });
    expect(interactionReachable(hover, [group([hover], { ui: true })], 'hover', opts(true))).toBe(true);
  });

  it('descendente com a MESMA interação captura o toque (o mais próximo vence)', () => {
    const own = shape('a.s1/3', { on: { click: [go('a.s3')] } });
    expect(interactionReachable(group([own], click), [], 'click', opts(false))).toBe(false);
    expect(interactionReachable(group([own, shape('a.s1/4')], click), [], 'click', opts(false))).toBe(true);
    // gatilho de sequência interativa também é clique
    const trig = shape('a.s1/3');
    const triggers = new Set(['a.s1/3']);
    expect(interactionReachable(group([trig], click), [], 'click', { uiOnly: false, triggers })).toBe(false);
  });

  it('grupo com raster ATIVO: é folha (o clique dele vale); os filhos nunca são acertados (clique e hover)', () => {
    const raster = { asset: ASSET, reason: 'manual' as const };
    const leaf = shape('a.s1/3', { on: { click: [go('a.s2')], hover: [go('a.s3')] } });
    const rasterGroup = group([leaf], { raster } as Partial<SceneObject>);
    expect(interactionReachable(leaf, [rasterGroup], 'click', opts(false))).toBe(false);
    expect(interactionReachable(leaf, [rasterGroup], 'hover', opts(false))).toBe(false);
    // raster mais acima na cadeia também corta
    const inner = group([leaf]);
    expect(interactionReachable(leaf, [rasterGroup, inner], 'click', opts(false))).toBe(false);
    // o próprio grupo-raster (folha) recebe o toque, mesmo com filho clicável
    expect(
      interactionReachable(group([leaf], { raster, ...click } as Partial<SceneObject>), [], 'click', opts(false)),
    ).toBe(true);
    // raster `stale` (vetor de volta): o filho volta a ser acertado
    const stale = group([leaf], { raster: { ...raster, stale: true } } as Partial<SceneObject>);
    expect(interactionReachable(leaf, [stale], 'click', opts(false))).toBe(true);
  });
});
