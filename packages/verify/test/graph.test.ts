import type { Action, FlowSummary, SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { buildFlowGraph, verifyProject, type FlowEdge, type FlowGraph } from '../src/index.ts';
import { ASSET, build, button, go, next, shape, slide, type ChapterSpec } from './build.ts';

/** Aresta compacta: `de>para:via` + `?` condicional, `@pausa` sobreposição, `~` passiva. */
function fmt(e: FlowEdge): string {
  return `${e.from}>${e.to}:${e.via}${e.conditional ? '?' : ''}${e.overlay ? `@${e.overlay}` : ''}${e.passive ? '~' : ''}`;
}
function edges(g: FlowGraph, from?: string): string[] {
  return g.edges
    .filter((e) => from === undefined || e.from === from)
    .map(fmt)
    .sort();
}
function graph(chapters: ChapterSpec[], extra: Parameters<typeof build>[1] = {}, opts = {}): FlowGraph {
  const { project, sections } = build(chapters, extra);
  return buildFlowGraph(project, sections, opts);
}
/** Capítulo `a` com slides `a.s1..a.sN` vazios, mais os dados. */
function chapter(slides: Slide[], extra: Partial<ChapterSpec> = {}): ChapterSpec {
  return { id: 'a', slides, ...extra };
}
function plain(n: number): Slide[] {
  return Array.from({ length: n }, (_, i) => slide(`a.s${i + 1}`));
}
function withSlide(list: Slide[], i: number, extra: Partial<Slide>): Slide[] {
  return list.map((s, k) => (k === i ? { ...s, ...extra } : s));
}

describe('buildFlowGraph — fontes de aresta', () => {
  it('cliques, hovers, links de texto e campo de texto', () => {
    const s1 = slide('a.s1', {
      objects: [
        button('a.s1/2', [go('a.s2')]),
        shape('a.s1/3', { on: { hover: [go('a.s3')] } }),
        shape('a.s1/4', {
          text: {
            insets: { l: 0, t: 0, r: 0, b: 0 },
            anchor: 't',
            wrap: true,
            autofit: 'none',
            paragraphs: [
              {
                runs: [
                  { text: 'link', font: 'Arial', size: 12, color: '#000000', link: { click: [go('a.s4')] } },
                  { text: 'hover', font: 'Arial', size: 12, color: '#000000', link: { hover: [go('a.s5')] } },
                ],
              },
            ],
          },
        }),
        {
          id: 'a.s1/5',
          name: 'campo',
          kind: 'control',
          x: 0,
          y: 300,
          w: 200,
          h: 40,
          control: { type: 'textInput', variable: 'n', onSubmit: [go('a.s6')] },
        },
      ],
    });
    const g = graph([chapter([s1, ...plain(6).slice(1)])]);
    const from1 = g.edges.filter((e) => e.from === 'a.s1').map((e) => `${e.to}|${e.site}|${e.objectId}`);
    expect(from1.sort()).toEqual([
      'a.s2|object.click|a.s1/2',
      'a.s3|object.hover|a.s1/3',
      'a.s4|run.link.click|a.s1/4',
      'a.s5|run.link.hover|a.s1/4',
      'a.s6|control.submit|a.s1/5',
    ]);
  });

  it('tapAnywhere: tapActions (padrão next), clique não-ui ignorado, input.confirm ignorado', () => {
    const s1 = slide('a.s1', {
      advance: { onClick: false, tapAnywhere: true },
      objects: [shape('a.s1/2', { on: { click: [go('a.s3')] } }), button('a.s1/3', [go('a.s4')])],
      input: { confirm: [go('a.s5')], chart: [{ do: 'call', slide: 'a.s6' }] },
    });
    const slides = [s1, ...plain(6).slice(1)];
    expect(edges(graph([chapter(slides)]), 'a.s1')).toEqual(['a.s1>a.s2:next', 'a.s1>a.s4:goto', 'a.s1>a.s6:call']);
    // dialogueTapAdvance = false desliga o tapAnywhere: tudo é clicável, sem toque em qualquer lugar
    const off = graph([chapter(slides)], {
      player: { ...build([chapter(plain(1))]).project.player, dialogueTapAdvance: false },
    });
    expect(edges(off, 'a.s1')).toEqual(['a.s1>a.s3:goto', 'a.s1>a.s4:goto', 'a.s1>a.s5:goto', 'a.s1>a.s6:call']);
  });

  it('tapActions explícitas substituem o next padrão', () => {
    const s1 = slide('a.s1', { advance: { onClick: false, tapAnywhere: true, tapActions: [go('a.s3')] } });
    expect(edges(graph([chapter([s1, ...plain(3).slice(1)])]), 'a.s1')).toEqual(['a.s1>a.s3:goto']);
  });

  it('auto-avanço: visível pula ocultos, oculto vai ao seguinte, último → Chapter.onEnd', () => {
    const auto = { onClick: false, afterMs: 0 };
    const slides = [
      slide('a.s1', { advance: auto }),
      slide('a.s2', { hidden: true, advance: auto }),
      slide('a.s3', { hidden: true, advance: auto }),
      slide('a.s4', { advance: auto }),
    ];
    expect(edges(graph([chapter(slides)]))).toEqual([
      'a.s1>a.s4:auto',
      'a.s2>a.s3:auto',
      'a.s3>a.s4:auto',
      'a.s4>endShow:auto',
    ]);
    expect(edges(graph([chapter(slides, { onEnd: 'loop' })]), 'a.s4')).toEqual(['a.s4>a.s1:auto']);
  });

  it('prev no primeiro não faz nada; first/last = visíveis do capítulo', () => {
    const slides = [
      slide('a.s1', { hidden: true }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'prev' }])] }),
      slide('a.s3', { objects: [button('a.s3/2', [{ do: 'first' }]), button('a.s3/3', [{ do: 'last' }])] }),
      slide('a.s4'),
      slide('a.s5', { hidden: true }),
    ];
    const g = graph([chapter(slides, { start: 'a.s2' })]);
    expect(edges(g, 'a.s2')).toEqual([]);
    expect(edges(g, 'a.s3')).toEqual(['a.s3>a.s2:first', 'a.s3>a.s4:last']);
  });

  it('onEnter gera aresta; onExit não', () => {
    const s1 = slide('a.s1', { onEnter: [go('a.s2')], onExit: [go('a.s3')] });
    expect(edges(graph([chapter([s1, ...plain(3).slice(1)])]), 'a.s1')).toEqual(['a.s1>a.s2:goto']);
  });

  it('advance.onClick só fora do modo quiosque (via tap)', () => {
    const s1 = slide('a.s1', { advance: { onClick: true } });
    const slides = [s1, ...plain(2).slice(1)];
    expect(edges(graph([chapter(slides)]), 'a.s1')).toEqual([]);
    const player = { ...build([chapter(plain(1))]).project.player, kiosk: false };
    expect(edges(graph([chapter(slides)], { player }), 'a.s1')).toEqual(['a.s1>a.s2:tap']);
  });

  it('objeto com hit "none" não gera aresta', () => {
    const s1 = slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')], { hit: 'none' })] });
    expect(edges(graph([chapter([s1, ...plain(2).slice(1)])]), 'a.s1')).toEqual([]);
  });

  it('condicionais: when, if, objeto oculto/visibleWhen/enabledWhen, randomGoto', () => {
    const s1 = slide('a.s1', {
      objects: [
        button('a.s1/2', [go('a.s2', { when: 'n > 0' })]),
        button('a.s1/3', [{ do: 'if', cond: 'n > 1', then: [go('a.s3')], else: [go('a.s4')] }], { y: 0 }),
        button('a.s1/4', [go('a.s5')], { hidden: true, y: 100 }),
        button('a.s1/5', [go('a.s6')], { visibleWhen: 'n == 2', y: 300 }),
        button('a.s1/6', [go('a.s7')], { enabledWhen: 'n == 3', y: 400 }),
        button('a.s1/7', [{ do: 'randomGoto', slides: ['a.s8', 'a.s9'] }], { x: 0 }),
        button('a.s1/8', [go('a.s10')], { x: 800 }),
      ],
    });
    const g = graph([chapter([s1, ...plain(10).slice(1)])]);
    expect(edges(g, 'a.s1')).toEqual([
      'a.s1>a.s10:goto',
      'a.s1>a.s2:goto?',
      'a.s1>a.s3:goto?',
      'a.s1>a.s4:goto?',
      'a.s1>a.s5:goto?',
      'a.s1>a.s6:goto?',
      'a.s1>a.s7:goto?',
      'a.s1>a.s8:randomGoto?',
      'a.s1>a.s9:randomGoto?',
    ]);
  });

  it('vale a ÚLTIMA navegação da lista (FORMATO §8.1)', () => {
    const lists: Action[][] = [
      [go('a.s2'), go('a.s3')],
      [go('a.s2', { when: 'n > 0' }), go('a.s3')],
      [go('a.s2'), go('a.s3', { when: 'n > 0' })],
      [go('a.s2'), { do: 'if', cond: 'n > 0', then: [go('a.s3')] }],
      [{ do: 'challenge', title: 'x', onWin: [go('a.s2')], onLose: [] }, go('a.s3')],
      [{ do: 'wait', ms: 100 }, go('a.s3')],
    ];
    const expected = [
      ['a.s1>a.s3:goto'],
      ['a.s1>a.s3:goto'],
      ['a.s1>a.s2:goto?', 'a.s1>a.s3:goto?'],
      ['a.s1>a.s2:goto?', 'a.s1>a.s3:goto?'],
      ['a.s1>a.s3:goto'],
      ['a.s1>a.s3:goto'],
    ];
    lists.forEach((click, i) => {
      const s1 = slide('a.s1', { objects: [button('a.s1/2', click)] });
      expect(edges(graph([chapter([s1, ...plain(3).slice(1)])]), 'a.s1'), `lista ${i}`).toEqual(expected[i]);
    });
  });

  it('módulo e desafio: onWin/onLose/onSkip/outcomes (condicionais) e o filtro moduleOutcomes', () => {
    const slides = [
      slide('a.s1', {
        module: { module: 'battle', onWin: [go('a.s2')], onLose: [go('a.s3')], outcomes: { fugiu: [go('a.s4')] } },
      }),
      slide('a.s2', {
        challenge: { title: 'Desafio', onWin: [go('a.s5')], onLose: [go('a.s6')], onSkip: [go('a.s7')] },
      }),
      slide('a.s3', {
        objects: [
          button('a.s3/2', [
            { do: 'startModule', module: 'battle', onWin: [go('a.s8')], onLose: [go('a.s9')] },
            { do: 'challenge', title: 'x', onWin: [go('a.s10')], onLose: [go('a.s11')] },
          ]),
        ],
      }),
      ...plain(11).slice(3),
    ];
    const all = graph([chapter(slides)]);
    expect(edges(all, 'a.s1')).toEqual(['a.s1>a.s2:goto?', 'a.s1>a.s3:goto?', 'a.s1>a.s4:goto?']);
    expect(edges(all, 'a.s2')).toEqual(['a.s2>a.s5:goto?', 'a.s2>a.s6:goto?', 'a.s2>a.s7:goto?']);
    expect(edges(all, 'a.s3')).toEqual(['a.s3>a.s10:goto?', 'a.s3>a.s11:goto?', 'a.s3>a.s8:goto?', 'a.s3>a.s9:goto?']);
    const win = graph([chapter(slides)], {}, { moduleOutcomes: 'win' });
    expect(edges(win, 'a.s1')).toEqual(['a.s1>a.s2:goto?']);
    expect(edges(win, 'a.s2')).toEqual(['a.s2>a.s5:goto?', 'a.s2>a.s7:goto?']);
    expect(edges(win, 'a.s3')).toEqual(['a.s3>a.s10:goto?', 'a.s3>a.s8:goto?']);
    const none = graph([chapter(slides)], {}, { moduleOutcomes: 'none' });
    // só navegação: nenhum resultado de módulo/desafio (nem das ações startModule/challenge)
    expect(edges(none)).toEqual([]);
  });

  it('checkpoint de módulo: aresta PASSIVA de retry', () => {
    const slides = withSlide(plain(3), 2, {
      hidden: true,
      challenge: { title: 'x', onWin: [], onLose: [{ do: 'gameOver' }], checkpoint: 'a.s2' },
    });
    expect(edges(graph([chapter(slides)]), 'a.s3')).toEqual(['a.s3>a.s2:retry?~', 'a.s3>dynamic:gameOver?']);
  });

  it('call/return: o retorno volta a CADA chamador (região de vários slides)', () => {
    const slides = [
      slide('a.s1', {
        objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s9' }]), button('a.s1/3', [go('a.s2')], { y: 0 })],
      }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'call', slide: 'a.s9' }])] }),
      ...plain(8).slice(2),
      slide('a.s9', { hidden: true, advance: { onClick: false, afterMs: 0 } }),
      slide('a.s10', { hidden: true, objects: [button('a.s10/2', [{ do: 'return' }])] }),
    ];
    const g = graph([chapter(slides)]);
    expect(edges(g, 'a.s9')).toEqual(['a.s9>a.s10:auto']);
    expect(edges(g, 'a.s10')).toEqual(['a.s10>a.s1:return?', 'a.s10>a.s2:return?']);
  });

  it('return também alcançável sem call: fallback next (ou nada com fallback none)', () => {
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [{ do: 'return' }])] }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'return', fallback: 'none' }])] }),
    ];
    const g = graph([chapter(slides)]);
    expect(edges(g, 'a.s1')).toEqual(['a.s1>a.s2:return']);
    expect(edges(g, 'a.s2')).toEqual(['a.s2>dynamic:return?~']);
  });

  it('return com pilha vazia: o fallback SEGUE o fluxo principal (ficha chamada e também na sequência)', () => {
    // padrão do Salve: a ficha (tecla G) fica NA sequência antes das falas que a chamam; entrar
    // nela por "próximo" e tocar devolve `fallback next`. A 2ª ficha só é alcançada depois da 1ª
    // pelo fallback — se o fallback não contasse como fluxo principal, a 2ª ficha perderia o
    // fallback e tudo depois dela ficaria "inalcançável" (era o caso real: 116 slides do Salve).
    const tap = (actions?: Action[]): Slide['advance'] => ({
      onClick: false,
      tapAnywhere: true,
      ...(actions ? { tapActions: actions } : {}),
    });
    const chart = (id: string): Slide => slide(id, { advance: tap([{ do: 'return', fallback: 'next' }]) });
    const line = (id: string, ficha: string): Slide =>
      slide(id, { advance: tap(), input: { chart: [{ do: 'call', slide: ficha }] } });
    const slides = [
      slide('a.s1', { advance: tap() }),
      chart('a.s2'),
      line('a.s3', 'a.s2'),
      line('a.s4', 'a.s2'),
      chart('a.s5'),
      line('a.s6', 'a.s5'),
      slide('a.s7', { objects: [button('a.s7/2', [{ do: 'endShow' }])] }),
    ];
    const { project, sections } = build([chapter(slides)]);
    const g = buildFlowGraph(project, sections);
    expect(edges(g, 'a.s2')).toEqual(['a.s2>a.s3:return?', 'a.s2>a.s4:return?']);
    expect(edges(g, 'a.s5')).toEqual(['a.s5>a.s6:return']);
    expect([...g.reachable].sort()).toEqual(slides.map((s) => s.id).sort());
    const report = verifyProject(project, sections);
    expect(report.issues.filter((i) => i.code.startsWith('flow.'))).toEqual([]);
  });

  it('itens de choices: o teclado ativa o on.click mesmo sem ui num slide tapAnywhere', () => {
    const s1 = slide('a.s1', {
      advance: { onClick: false, tapAnywhere: true },
      objects: [
        shape('a.s1/2', { on: { click: [go('a.s3')] }, tags: ['choice'] }),
        shape('a.s1/3', { y: 120, hit: 'none', on: { click: [go('a.s4')] }, tags: ['choice'] }),
        shape('a.s1/4', { y: 240, on: { click: [go('a.s5')] } }),
      ],
      choices: { items: ['a.s1/2', 'a.s1/3'] },
    });
    expect(edges(graph([chapter([s1, ...plain(5).slice(1)])]), 'a.s1')).toEqual([
      'a.s1>a.s2:next',
      'a.s1>a.s3:goto',
      'a.s1>a.s4:goto',
    ]);
  });

  it('lastViewed: cada predecessor ALCANÇÁVEL (histórico)', () => {
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s3')]), button('a.s1/3', [go('a.s2')], { y: 0 })] }),
      slide('a.s2', { objects: [button('a.s2/2', [go('a.s3')])] }),
      slide('a.s3', { objects: [button('a.s3/2', [{ do: 'lastViewed' }])] }),
      slide('a.s4', { hidden: true, objects: [button('a.s4/2', [go('a.s3')])] }),
    ];
    const g = graph([chapter(slides)]);
    expect(edges(g, 'a.s3')).toEqual(['a.s3>a.s1:lastViewed?', 'a.s3>a.s2:lastViewed?']);
    expect(g.reachable.has('a.s4')).toBe(false);
  });

  it('pedidos dinâmicos repetidos no mesmo local não duplicam arestas', () => {
    const twice: Action[] = [
      { do: 'lastViewed', when: 'n > 1' },
      { do: 'lastViewed', when: 'n > 2' },
    ];
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
      slide('a.s2', { objects: [button('a.s2/2', twice)] }),
    ];
    const g = graph([chapter(slides)]);
    expect(edges(g, 'a.s2')).toEqual(['a.s2>a.s1:lastViewed?']);
    const keys = g.edges.map(fmt);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('lastViewed sem predecessor (só entrada) não tem destino', () => {
    const g = graph([chapter([slide('a.s1', { objects: [button('a.s1/2', [{ do: 'lastViewed' }])] })])]);
    expect(edges(g)).toEqual(['a.s1>dynamic:lastViewed?~']);
  });

  it('pausa (Chapter.pauseSlide): abre de qualquer slide do capítulo; relativo parte do slide de BAIXO', () => {
    const slides = [
      slide('a.s1', { advance: { onClick: false, afterMs: 0 } }),
      slide('a.s2'),
      slide('a.s3', {
        hidden: true,
        objects: [
          button('a.s3/2', [{ do: 'resume' }]),
          button('a.s3/3', [next], { y: 0 }),
          button('a.s3/4', [go('a.s4')], { y: 400 }),
        ],
      }),
      slide('a.s4', { hidden: true }),
    ];
    const g = graph([chapter(slides, { pauseSlide: 'a.s3' })]);
    expect(edges(g, 'a.s1')).toEqual([
      'a.s1>a.s2:auto',
      'a.s1>a.s2:next@a.s3',
      'a.s1>a.s3:pause@a.s3~',
      'a.s1>a.s4:goto@a.s3',
    ]);
    // a partir do ÚLTIMO slide visível, o "próximo" da pausa acaba o capítulo
    expect(edges(g, 'a.s2')).toEqual(['a.s2>a.s3:pause@a.s3~', 'a.s2>a.s4:goto@a.s3', 'a.s2>endShow:next@a.s3']);
    // o slide de pausa não navega como slide normal (não é alcançado sem ser sobreposição)
    expect(edges(g, 'a.s3')).toEqual([]);
    expect(g.reachable.has('a.s4')).toBe(true);
  });

  it('pausa sem pauseEverywhere: só slides com a ação pause/menu abrem a sobreposição', () => {
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [{ do: 'pause' }]), button('a.s1/3', [go('a.s2')], { y: 0 })] }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'menu', menu: 'inventory' }])] }),
      slide('a.s3'),
      slide('a.s4', { hidden: true, objects: [button('a.s4/2', [go('a.s3')])] }),
    ];
    const player = { ...build([chapter(plain(1))]).project.player, pauseEverywhere: false };
    const g = graph([chapter(slides, { pauseSlide: 'a.s4' })], { player });
    expect(edges(g)).toEqual([
      'a.s1>a.s2:goto',
      'a.s1>a.s3:goto@a.s4',
      'a.s1>a.s4:pause@a.s4~',
      'a.s2>a.s3:goto@a.s4',
      'a.s2>a.s4:pause@a.s4~',
    ]);
  });

  it('slide de pausa alcançado NORMALMENTE (goto) também navega como slide normal', () => {
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s3')])] }),
      slide('a.s2'),
      slide('a.s3', { hidden: true, objects: [button('a.s3/2', [next])] }),
    ];
    const g = graph([chapter(slides, { pauseSlide: 'a.s3' })]);
    expect(edges(g, 'a.s3')).toEqual(['a.s3>endShow:next']);
  });

  it('newGame, startChapter, gameOver, retry, load, endShow, menus do player', () => {
    const menu = slide('menu.s1', {
      objects: [
        button('menu.s1/2', [{ do: 'startChapter', chapter: 'ep', mode: 'start' }], { y: 0 }),
        button('menu.s1/3', [{ do: 'startChapter', chapter: 'ep', mode: 'continue' }], { y: 90 }),
        button('menu.s1/4', [{ do: 'newGame' }], { y: 180 }),
        button('menu.s1/5', [{ do: 'newGame', chapter: 'ep' }], { y: 270 }),
        button('menu.s1/6', [{ do: 'gameOver', slide: 'ep.s3' }], { y: 360 }),
        button('menu.s1/7', [{ do: 'gameOver' }], { y: 450, x: 0 }),
        button('menu.s1/8', [{ do: 'retry' }], { y: 0, x: 0 }),
        button('menu.s1/9', [{ do: 'load', slot: 'latest' }], { y: 90, x: 0 }),
        button('menu.s1/10', [{ do: 'endShow' }], { y: 180, x: 0 }),
        button('menu.s1/11', [{ do: 'menu', menu: 'title' }], { y: 270, x: 0 }),
        button('menu.s1/12', [{ do: 'menu', menu: 'load' }], { y: 360, x: 0 }),
      ],
    });
    const ep = [slide('ep.s1'), slide('ep.s2'), slide('ep.s3', { hidden: true })];
    const g = graph([
      { id: 'menu', slides: [menu], kind: 'launcher' },
      { id: 'ep', slides: ep },
    ]);
    // menus do player são SAÍDAS (não passivas), sem alvo de slide
    expect(edges(g, 'menu.s1')).toEqual([
      'menu.s1>dynamic:gameOver',
      'menu.s1>dynamic:load',
      'menu.s1>dynamic:menu',
      'menu.s1>dynamic:retry',
      'menu.s1>dynamic:startChapter?',
      'menu.s1>endShow:endShow',
      'menu.s1>endShow:menu',
      'menu.s1>ep.s1:newGame',
      'menu.s1>ep.s1:startChapter',
      'menu.s1>ep.s1:startChapter?',
      'menu.s1>ep.s3:gameOver',
      'menu.s1>menu.s1:newGame',
    ]);
    expect(g.entries).toEqual(['menu.s1', 'ep.s1']);
  });

  it('entradas: project.start e o início de cada capítulo (mesmo sem link)', () => {
    const g = graph([
      { id: 'a', slides: plain(2) },
      { id: 'b', slides: [slide('b.s1'), slide('b.s2', { hidden: true })] },
    ]);
    expect(g.entries).toEqual(['a.s1', 'b.s1']);
    expect([...g.reachable].sort()).toEqual(['a.s1', 'b.s1']);
    expect(g.index.location.get('b.s2')?.chapter).toBe('b');
  });

  it('IDs opacos: a localização vem das seções, não do prefixo do ID', () => {
    // slide com prefixo "x" morando no capítulo "a": next segue a ordem de "a"
    const slides = [slide('a.s1', { advance: { onClick: false, afterMs: 0 } }), slide('x.s9')];
    expect(edges(graph([chapter(slides)]), 'a.s1')).toEqual(['a.s1>x.s9:auto']);
  });
});

// garante o tipo público do resumo (ImportReport.flow) sem depender da implementação
const _summaryShape: FlowSummary = { generatedAt: '', reachable: 0, unreachable: [], deadEnds: [], deadLinks: [] };
void _summaryShape;

describe('buildFlowGraph — correções da revisão (12/10)', () => {
  it('gameOver {slide} LIMPA a pilha: o return no destino vai ao fallback mesmo vindo de região chamada', () => {
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s3' }])] }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
      slide('a.s3', {
        hidden: true,
        objects: [
          button('a.s3/2', [{ do: 'gameOver', slide: 'a.s4' }]),
          button('a.s3/3', [{ do: 'return' }], { y: 0 }),
        ],
      }),
      slide('a.s4', { hidden: true, objects: [button('a.s4/2', [{ do: 'return' }])] }),
      slide('a.s5', { objects: [button('a.s5/2', [{ do: 'endShow' }])] }),
    ];
    const { project, sections } = build([chapter(slides)]);
    const g = buildFlowGraph(project, sections);
    expect(edges(g, 'a.s4')).toEqual(['a.s4>a.s5:return']);
    expect(g.reachable.has('a.s5')).toBe(true);
    const flow = verifyProject(project, sections).issues.filter((i) => i.code.startsWith('flow.'));
    // a.s2 é inalcançável de verdade (a.s1 só chama a.s3, que volta para a.s1)
    expect(flow.map((i) => `${i.code}@${i.slideId}`)).toEqual(['flow.unreachable@a.s2']);
  });

  it('cadeia longa de fallbacks (return com pilha vazia) não custa iterações do ponto fixo', () => {
    const n = 400;
    const slides = Array.from({ length: n }, (_, i) =>
      slide(`a.s${i + 1}`, { advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'return' }] } }),
    );
    const { project, sections } = build([chapter(slides)]);
    const r = verifyProject(project, sections, { maxFixedPointIterations: 3 });
    expect(r.summary.reachable).toBe(n);
    expect(r.issues.filter((i) => i.code === 'flow.incomplete' || i.code === 'flow.unreachable')).toEqual([]);
  });

  it('navegação que pode não fazer nada (prev no 1º, lastViewed, return none, alvo inexistente) não anula a anterior', () => {
    const lists: Action[][] = [
      [go('a.s3'), { do: 'prev' }],
      [go('a.s3'), { do: 'lastViewed' }],
      [go('a.s3'), { do: 'return', fallback: 'none' }],
      [go('a.s3'), go('a.s99')],
    ];
    for (const click of lists) {
      const s1 = slide('a.s1', { objects: [button('a.s1/2', click)] });
      const { project, sections } = build([chapter([s1, ...plain(3).slice(1)])]);
      const g = buildFlowGraph(project, sections);
      expect(
        edges(g, 'a.s1').filter((e) => e.includes('a.s3')),
        click[1]?.do,
      ).toEqual(['a.s1>a.s3:goto?']);
      const codes = verifyProject(project, sections).issues.map((i) => `${i.code}@${i.slideId}`);
      expect(codes, click[1]?.do).not.toContain('flow.navShadowed@a.s1');
      expect(codes, click[1]?.do).not.toContain('flow.unreachable@a.s3');
    }
    // `prev` que TEM destino continua anulando
    const s2 = slide('a.s2', { objects: [button('a.s2/2', [go('a.s3'), { do: 'prev' }])] });
    expect(edges(graph([chapter([slide('a.s1'), s2, slide('a.s3')])]), 'a.s2')).toEqual(['a.s2>a.s1:prev']);
  });

  it('tapAnywhere: ui só no grupo ACIMA do dono do clique não vale; grupo hit "none" torna os filhos transparentes', () => {
    const grp = (id: string, children: Slide['objects'], extra: Partial<Slide['objects'][number]> = {}) =>
      ({ id, name: 'g', kind: 'group', x: 0, y: 0, w: 200, h: 200, children, ...extra }) as Slide['objects'][number];
    const tap = { onClick: false, tapAnywhere: true };
    const above = slide('a.s1', {
      advance: tap,
      objects: [grp('a.s1/2', [shape('a.s1/3', { on: { click: [go('a.s3')] } })], { ui: true })],
    });
    expect(edges(graph([chapter([above, ...plain(3).slice(1)])]), 'a.s1')).toEqual(['a.s1>a.s2:next']);
    const owner = slide('a.s1', {
      advance: tap,
      objects: [grp('a.s1/2', [shape('a.s1/3', { ui: true })], { on: { click: [go('a.s3')] } })],
    });
    expect(edges(graph([chapter([owner, ...plain(3).slice(1)])]), 'a.s1')).toEqual([
      'a.s1>a.s2:next',
      'a.s1>a.s3:goto',
    ]);
    const transparent = slide('a.s1', {
      objects: [grp('a.s1/2', [shape('a.s1/3', { on: { click: [go('a.s3')] } })], { hit: 'none' })],
    });
    expect(edges(graph([chapter([transparent, ...plain(3).slice(1)])]), 'a.s1')).toEqual([]);
  });

  it('checkpoint explícito nas AÇÕES startModule/challenge: aresta PASSIVA de retry', () => {
    const s1 = slide('a.s1', {
      objects: [
        button('a.s1/2', [
          { do: 'startModule', module: 'battle', onWin: [go('a.s2')], onLose: [{ do: 'retry' }], checkpoint: 'a.s3' },
        ]),
      ],
    });
    const slides = [s1, slide('a.s2'), slide('a.s3', { hidden: true, objects: [button('a.s3/2', [go('a.s1')])] })];
    const g = graph([chapter(slides)]);
    expect(edges(g, 'a.s1')).toEqual(['a.s1>a.s2:goto?', 'a.s1>a.s3:retry?~', 'a.s1>dynamic:retry?']);
    expect(g.reachable.has('a.s3')).toBe(true);
  });
});

describe('buildFlowGraph — correções da 2ª revisão (12/10, tarde)', () => {
  const pauseWith = (click: Action[], rest: Slide[]): ChapterSpec =>
    chapter(
      [...rest.slice(0, 2), slide('a.s3', { hidden: true, objects: [button('a.s3/2', click)] }), ...rest.slice(2)],
      {
        pauseSlide: 'a.s3',
      },
    );
  const returns = (g: FlowGraph, via: RegExp): string[] => edges(g).filter((e) => via.test(e));

  it('pausa: lastViewed pedido NA sobreposição usa o histórico do slide de BAIXO', () => {
    const g = graph([
      pauseWith(
        [{ do: 'lastViewed' }],
        [
          slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
          slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
        ],
      ),
    ]);
    // de a.s2 volta a a.s1; de a.s1 (entrada) só depois de ter voltado de a.s2 — vai e volta
    expect(returns(g, /:lastViewed/)).toEqual(['a.s1>a.s2:lastViewed@a.s3', 'a.s2>a.s1:lastViewed@a.s3']);
  });

  it('pausa: return pedido NA sobreposição — chamador do slide de baixo, ou o fallback dele com a pilha vazia', () => {
    const g = graph([
      pauseWith(
        [{ do: 'return' }],
        [
          slide('a.s1', { objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s4' }])] }),
          slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
          slide('a.s4', { hidden: true }),
        ],
      ),
    ]);
    expect(returns(g, /:return/)).toEqual([
      'a.s1>a.s2:return@a.s3', // a.s1 no fluxo principal: fallback next a partir de a.s1
      'a.s2>endShow:return@a.s3', // último visível: fallback → Chapter.onEnd
      'a.s4>a.s1:return@a.s3', // a.s4 só é chamado: volta ao chamador
    ]);
  });

  it('pausa: call pedido NA sobreposição tem o slide de BAIXO como chamador (o return volta a ele)', () => {
    const g = graph([
      pauseWith(
        [{ do: 'call', slide: 'a.s4' }],
        [
          slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
          slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
          slide('a.s4', { hidden: true, objects: [button('a.s4/2', [{ do: 'return' }])] }),
        ],
      ),
    ]);
    expect(returns(g, /:(call|return)/)).toEqual([
      'a.s1>a.s4:call@a.s3',
      'a.s2>a.s4:call@a.s3',
      'a.s4>a.s1:return?',
      'a.s4>a.s2:return?',
      'a.s4>a.s4:call@a.s3',
      'a.s4>a.s4:return?',
    ]);
  });

  it('navegação feita NA pausa sobre uma região chamada mantém a pilha: o return no destino volta ao chamador', () => {
    const slides = (a5: Slide['objects']): Slide[] => [
      slide('a.s1', {
        objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s5' }]), button('a.s1/3', [go('a.s2')], { y: 0 })],
      }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
      slide('a.s3', {
        hidden: true,
        objects: [button('a.s3/2', [{ do: 'resume' }]), button('a.s3/3', [go('a.s4')], { y: 0 })],
      }),
      slide('a.s4', { hidden: true, objects: [button('a.s4/2', [{ do: 'return' }])] }),
      slide('a.s5', { hidden: true, objects: a5 }),
    ];
    // pausa em todo lugar: a.s4 é alcançado com a pilha vazia (de a.s1/a.s2) E dentro da região de a.s5
    const all = graph([chapter(slides([button('a.s5/2', [{ do: 'return' }])]), { pauseSlide: 'a.s3' })]);
    expect(edges(all, 'a.s4').filter((e) => e.includes(':return'))).toEqual(['a.s4>a.s1:return?', 'a.s4>a.s5:return?']);
    // pausa só em a.s5 (a região): o único caminho até a.s4 tem o quadro na pilha
    const player = { ...build([chapter(plain(1))]).project.player, pauseEverywhere: false };
    const { project, sections } = build(
      [
        chapter(slides([button('a.s5/2', [{ do: 'return' }]), button('a.s5/3', [{ do: 'pause' }], { y: 0 })]), {
          pauseSlide: 'a.s3',
        }),
      ],
      { player },
    );
    expect(edges(buildFlowGraph(project, sections), 'a.s4')).toEqual(['a.s4>a.s1:return']);
    // antes: a.s4 sem destino de return → beco sem saída falso
    const flow = verifyProject(project, sections).issues.filter((i) => i.code.startsWith('flow.'));
    expect(flow).toEqual([]);
  });

  it('lastViewed nunca volta ao próprio slide (o histórico não repete o slide atual)', () => {
    const g = graph([
      chapter([
        slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
        slide('a.s2', {
          objects: [button('a.s2/2', [go('a.s2')]), button('a.s2/3', [{ do: 'lastViewed' }], { y: 0 })],
        }),
      ]),
    ]);
    expect(edges(g, 'a.s2').filter((e) => e.includes(':lastViewed'))).toEqual(['a.s2>a.s1:lastViewed']);
  });

  it('filho de grupo com raster ATIVO não recebe toque (clique, hover, link); o clique do próprio grupo vale', () => {
    const child = shape('a.s1/3', {
      x: 0,
      y: 0,
      w: 200,
      h: 100,
      on: { click: [go('a.s2')], hover: [go('a.s3')] },
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [
          { runs: [{ text: 'x', font: 'Arial', size: 12, color: '#000000', link: { click: [go('a.s4')] } }] },
        ],
      },
    });
    const group = (extra: Partial<SceneObject>): SceneObject =>
      ({
        id: 'a.s1/2',
        name: 'g',
        kind: 'group',
        x: 100,
        y: 100,
        w: 200,
        h: 100,
        children: [child],
        ...extra,
      }) as SceneObject;
    const raster = { asset: ASSET, reason: 'manual' as const };
    const of = (g: SceneObject): string[] =>
      edges(graph([chapter([slide('a.s1', { objects: [g] }), ...plain(4).slice(1)])]), 'a.s1');
    expect(of(group({ raster } as Partial<SceneObject>))).toEqual([]);
    expect(of(group({ raster, on: { click: [go('a.s3')] } } as Partial<SceneObject>))).toEqual(['a.s1>a.s3:goto']);
    // raster `stale`: o vetor volta e os filhos também
    expect(of(group({ raster: { ...raster, stale: true } } as Partial<SceneObject>))).toEqual([
      'a.s1>a.s2:goto',
      'a.s1>a.s3:goto',
      'a.s1>a.s4:goto',
    ]);
  });
});
