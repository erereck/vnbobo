/**
 * F6 (L03 marco 1) — `buildMapGraph` (F6_DESENHO §D4.3): blocos por cadeia linear, cada slide em
 * exatamente 1 bloco, toda aresta não passiva do fluxo representada (aresta do mapa ou elo interno),
 * pausa/HUD/regra do capítulo FORA do desenho (arestas laterais + selos), achados por código, determinístico.
 */
import { DEFAULT_PLAYER_SETTINGS, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { buildFlowGraph, verifyProject, type FlowEdge } from '../src/index.ts';
import { buildMapGraph, type MapGraph } from '../src/map.ts';
import { build, button, go, next, shape, slide, syntheticChapter } from './build.ts';
import { LOGIC_VARS, hudSlide } from './f6-build.ts';

const auto = { onClick: false, afterMs: 0 };

/**
 * Toda aresta do fluxo que não é lateral está numa aresta do mapa (mesma origem/destino de bloco) ou é elo interno.
 * W19 (autor-03): a VOLTA (`return`) de uma região aberta só pela pausa/HUD está nas laterais (com o chamador) e no
 * desenho como aresta para `dynamic`.
 */
function checkRepresented(b: ReturnType<typeof build>, m: MapGraph): void {
  const g = buildFlowGraph(b.project, b.sections);
  const within = new Set<string>();
  for (const n of m.nodes)
    for (let i = 0; i + 1 < n.slides.length; i++) within.add(`${n.slides[i]}>${n.slides[i + 1]}`);
  const keys = new Set(m.edges.map((e) => `${e.from}>${e.to}`));
  const sideKeys = new Set(m.sideEdges.map((e) => `${e.from}>${e.to}`));
  const side = (e: FlowEdge) => e.overlay !== undefined || e.rule !== undefined || e.passive === true;
  let drawn = 0;
  for (const e of g.edges) {
    if (side(e)) continue;
    drawn++;
    if (within.has(`${e.from}>${e.to}`)) continue;
    const to = e.to === 'endShow' || e.to === 'dynamic' ? e.to : m.nodeOf[e.to];
    const key = `${m.nodeOf[e.from]}>${to}`;
    if (e.via === 'return' && !keys.has(key) && sideKeys.has(key)) {
      expect(keys.has(`${m.nodeOf[e.from]}>dynamic`), `${e.from} → ${e.to} (volta da pausa/HUD)`).toBe(true);
      continue;
    }
    expect(keys.has(key), `${e.from} → ${e.to} (${e.via})`).toBe(true);
  }
  const counted = m.edges.reduce((n, e) => n + e.count, 0) + within.size;
  expect(counted).toBeGreaterThanOrEqual(drawn - within.size);
  // cada slide em exatamente um bloco
  const all = m.nodes.flatMap((n) => n.slides);
  expect(new Set(all).size).toBe(all.length);
  expect(all.length).toBe(g.slides.size);
}

describe('buildMapGraph', () => {
  it('cadeia linear = 1 bloco; menu abre blocos; entrada começa bloco; fim = destino endShow', () => {
    const slides: Slide[] = [
      slide('a.s1', { advance: auto }),
      slide('a.s2', { advance: auto }),
      slide('a.s3', { objects: [button('a.s3/2', [go('a.s4')]), button('a.s3/3', [go('a.s6')], { x: 0 })] }),
      slide('a.s4', { advance: auto }),
      slide('a.s5', { objects: [button('a.s5/2', [{ do: 'endShow' }])] }),
      slide('a.s6', { objects: [button('a.s6/2', [go('a.s3')])] }),
    ];
    const b = build([{ id: 'a', slides }]);
    const m = buildMapGraph(b.project, b.sections);
    // a.s3 tem DUAS entradas (a.s2 e a volta de a.s6): começa bloco
    expect(m.nodes.map((n) => n.slides)).toEqual([['a.s1', 'a.s2'], ['a.s3'], ['a.s4', 'a.s5'], ['a.s6']]);
    expect(m.nodes.map((n) => n.kind)).toEqual(['dialogue', 'menu', 'end', 'dialogue']);
    expect(m.nodes[0]?.badges).toEqual(['entry']);
    expect(m.edges.map((e) => `${e.from}>${e.to}`)).toEqual([
      'a.s1>a.s3',
      'a.s3>a.s4',
      'a.s3>a.s6',
      'a.s4>endShow',
      'a.s6>a.s3',
    ]);
    expect(m.nodeOf['a.s2']).toBe('a.s1');
    checkRepresented(b, m);
  });

  it('anel sem começo vira 1 bloco a partir do 1º slide; rótulos de resultado e de botão; condicional = todas condicionais', () => {
    const seguir = shape('a.s2/2', {
      ui: true,
      on: { click: [go('a.s3', { when: 'n > 0' })] },
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [{ runs: [{ text: 'Seguir', font: 'Arimo', size: 20, color: '#000000' }] }],
      },
    } as never);
    const slides: Slide[] = [
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
      slide('a.s2', { objects: [seguir, button('a.s2/3', [go('a.s1')], { y: 0 })] }),
      slide('a.s3', { module: { module: 'battle', onWin: [go('a.s1')], onLose: [go('a.s2')] } }),
      // anel oculto sem entrada de fora: a.s4 → a.s5 → a.s6 → a.s4
      slide('a.s4', { hidden: true, advance: auto }),
      slide('a.s5', { hidden: true, advance: auto }),
      slide('a.s6', { hidden: true, objects: [button('a.s6/2', [go('a.s4')])] }),
    ];
    const b = build([{ id: 'a', slides }]);
    const m = buildMapGraph(b.project, b.sections);
    expect(m.nodes.find((n) => n.id === 'a.s4')?.slides).toEqual(['a.s4', 'a.s5', 'a.s6']);
    expect(m.nodes.find((n) => n.id === 'a.s4')?.kind).toBe('hidden');
    expect(m.edges.find((e) => e.from === 'a.s4')).toMatchObject({ to: 'a.s4', vias: ['goto'], count: 1 });
    expect(m.edges.find((e) => e.from === 'a.s2' && e.to === 'a.s3')).toMatchObject({
      label: 'Seguir',
      conditional: true,
    });
    expect(m.edges.find((e) => e.from === 'a.s3' && e.to === 'a.s1')).toMatchObject({
      label: 'win',
      conditional: true,
    });
    expect(m.edges.find((e) => e.from === 'a.s1' && e.to === 'a.s2')?.conditional).toBe(false);
    expect(m.nodes.find((n) => n.id === 'a.s3')?.kind).toBe('minigame');
    checkRepresented(b, m);
  });

  it('pausa, HUD e Regra do Capítulo FORA do desenho: arestas laterais e selos', () => {
    const slides: Slide[] = [
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'pause' }])] }),
      slide('a.s7', {
        hidden: true,
        objects: [button('a.s7/2', [{ do: 'resume' }]), button('a.s7/3', [go('a.s1')], { y: 0 })],
      }),
      slide('a.s8', { hidden: true, objects: [button('a.s8/2', [{ do: 'return' }])] }),
      hudSlide('a.s9', [
        shape('a.s9/2', { x: 900, y: 0, w: 60, h: 60, on: { click: [{ do: 'call', slide: 'a.s8' }] } }),
      ]),
    ];
    const b = build(
      [
        {
          id: 'a',
          slides,
          pauseSlide: 'a.s7',
          hud: 'a.s9',
          watches: [{ id: 'cw', when: 'n < 0', actions: [{ do: 'gameOver' }] }],
        },
      ],
      {
        variables: LOGIC_VARS,
        player: { ...DEFAULT_PLAYER_SETTINGS, pauseEverywhere: false },
      },
    );
    const m = buildMapGraph(b.project, b.sections);
    expect(m.edges.every((e) => !['a.s7', 'a.s9'].includes(e.to))).toBe(true);
    const sides = new Set(m.sideEdges.map((e) => e.side));
    expect(sides).toEqual(new Set(['pause', 'hud', 'rule']));
    // W19 (autor-03): a volta de a.s8 (aberto pelo HUD) não é mais entrada de a.s2 — a.s1 e a.s2 são UM bloco
    const n1 = m.nodes.find((n) => n.slides.includes('a.s1'));
    expect(n1?.slides).toEqual(['a.s1', 'a.s2']);
    expect(n1?.badges).toEqual(['entry', 'pause', 'hud', 'chapterRule']);
    expect(m.nodes.find((n) => n.id === 'a.s9')?.badges).toContain('overlay');
    checkRepresented(b, m);
  });

  it('achados do Verificar por código no bloco do slide citado (as contagens batem com o relatório)', () => {
    const slides: Slide[] = [
      slide('a.s1', { advance: auto }),
      slide('a.s2', {
        objects: [
          button('a.s2/2', [go('a.s99')]),
          shape('a.s2/3', { x: 300, y: 200, w: 20, h: 12, ui: true, on: { click: [go('a.s1')] } }),
          shape('a.s2/4', { x: 325, y: 195, w: 30, h: 30 }),
        ],
      }),
      slide('a.s3'),
    ];
    const b = build([{ id: 'a', slides }]);
    const r = verifyProject(b.project, b.sections);
    const m = buildMapGraph(b.project, b.sections, { findings: r.issues });
    const total: Record<string, number> = {};
    for (const n of m.nodes) for (const [c, k] of Object.entries(n.findings)) total[c] = (total[c] ?? 0) + (k ?? 0);
    const expected: Record<string, number> = {};
    for (const i of r.issues) if (i.slideId) expected[i.code] = (expected[i.code] ?? 0) + 1;
    expect(total).toEqual(expected);
    expect(m.nodes[0]?.findings['flow.deadLink']).toBe(1);
  });

  it('determinístico (mesmo JSON) e o fluxo pronto dá o mesmo mapa; capítulo realista de 600 slides', () => {
    const b = build([{ id: 'a', slides: syntheticChapter('a', 600, 12, 'realistic') }]);
    const a = buildMapGraph(b.project, b.sections);
    const flow = buildFlowGraph(b.project, b.sections);
    expect(JSON.stringify(buildMapGraph(b.project, b.sections, { flow }))).toBe(JSON.stringify(a));
    expect(JSON.stringify(buildMapGraph(b.project, b.sections))).toBe(JSON.stringify(a));
    expect(a.nodes.length).toBeLessThan(600);
    checkRepresented(b, a);
  });

  it('`next` entre slides de seções diferentes abre bloco (o nó tem UMA seção)', () => {
    const b = build([
      { id: 'a', slides: [slide('a.s1', { advance: auto }), slide('a.s2', { objects: [button('a.s2/2', [next])] })] },
    ]);
    const two = JSON.parse(JSON.stringify(b)) as typeof b;
    const ch = two.project.chapters[0]!;
    ch.sections = [
      { id: 'main', title: 'Principal', file: 'chapters/a/main.json', slides: ['a.s1'] },
      { id: 'dois', title: 'Dois', file: 'chapters/a/dois.json', slides: ['a.s2'] },
    ];
    two.sections = [
      { ...two.sections[0]!, slides: [two.sections[0]!.slides[0]!] },
      { format: two.sections[0]!.format, chapter: 'a', section: 'dois', slides: [two.sections[0]!.slides[1]!] },
    ];
    expect(buildMapGraph(b.project, b.sections).nodes).toHaveLength(1);
    const m = buildMapGraph(two.project, two.sections);
    expect(m.nodes.map((n) => [n.id, n.section])).toEqual([
      ['a.s1', 'main'],
      ['a.s2', 'dois'],
    ]);
  });
});

describe('W19 (autor-03): a Mochila aberta pelo HUD não estilhaça o mapa', () => {
  /** Capítulo com HUD que CHAMA a Mochila (oculta, "Voltar" = `return`) e 6 falas seguidas, como o Inventário do editor. */
  function mochila(extraOnS3: Slide['objects'] = [], mochilaHidden = true): ReturnType<typeof build> {
    const slides: Slide[] = [
      slide('a.s1', { advance: auto }),
      slide('a.s2', { advance: auto }),
      slide('a.s3', { advance: auto, objects: extraOnS3 }),
      slide('a.s4', { advance: auto }),
      slide('a.s5', { advance: auto }),
      slide('a.s6', { objects: [button('a.s6/2', [{ do: 'endShow' }])] }),
      slide('a.s8', { hidden: mochilaHidden, hud: 'hide', objects: [button('a.s8/2', [{ do: 'return' }])] }),
      hudSlide('a.s9', [
        shape('a.s9/2', { x: 900, y: 0, w: 60, h: 60, on: { click: [{ do: 'call', slide: 'a.s8' }] } }),
      ]),
    ];
    return build([{ id: 'a', slides, hud: 'a.s9' }], { variables: LOGIC_VARS });
  }

  it('as falas seguidas formam UM bloco; o "Voltar" vira UMA aresta para `dynamic`; as voltas ficam nas laterais (HUD)', () => {
    const b = mochila();
    const m = buildMapGraph(b.project, b.sections);
    // sem o conserto: 6 blocos de 1 slide (cada fala com a entrada "← Mochila") e 6 arestas "Voltar"
    expect(m.nodes.find((n) => n.id === 'a.s1')?.slides).toEqual(['a.s1', 'a.s2', 'a.s3', 'a.s4', 'a.s5', 'a.s6']);
    expect(m.edges.filter((e) => e.from === 'a.s8')).toEqual([
      { from: 'a.s8', to: 'dynamic', vias: ['return'], conditional: true, count: 6, label: '2' },
    ]);
    expect(m.edges.some((e) => e.to === 'a.s1' && e.from !== 'a.s1')).toBe(false);
    const back = m.sideEdges.filter((e) => e.from === 'a.s8');
    expect(back).toHaveLength(1); // as 6 voltas agregadas por bloco de destino (todas no bloco a.s1)
    expect(back[0]).toMatchObject({ to: 'a.s1', side: 'hud', vias: ['return'], count: 6 });
    // a Mochila não ganha o selo "hud" pelas voltas dela; os blocos de baixo mantêm o selo do HUD
    expect(m.nodes.find((n) => n.id === 'a.s8')?.badges).toEqual([]);
    expect(m.nodes.find((n) => n.id === 'a.s1')?.badges).toEqual(['entry', 'hud']);
    checkRepresented(b, m);
  });

  it('a Mochila VISÍVEL também (só o tipo do bloco muda) e o fluxo pronto dá o mesmo mapa', () => {
    const b = mochila([], false);
    const m = buildMapGraph(b.project, b.sections);
    expect(m.nodes.find((n) => n.id === 'a.s1')?.slides).toHaveLength(6);
    expect(m.edges.find((e) => e.from === 'a.s8')?.to).toBe('dynamic');
    const flow = buildFlowGraph(b.project, b.sections);
    expect(JSON.stringify(buildMapGraph(b.project, b.sections, { flow }))).toBe(JSON.stringify(m));
    checkRepresented(b, m);
  });

  it('chamador que TAMBÉM chama a Mochila por um botão do slide: a volta para ele continua no desenho', () => {
    const b = mochila([button('a.s3/2', [{ do: 'call', slide: 'a.s8' }])]);
    const m = buildMapGraph(b.project, b.sections);
    expect(m.edges.some((e) => e.from === 'a.s8' && e.to === m.nodeOf['a.s3'] && e.vias.includes('return'))).toBe(true);
    // as outras voltas (só pelo HUD) continuam fora do desenho
    expect(m.edges.find((e) => e.from === 'a.s8' && e.to === 'dynamic')?.count).toBe(5);
    checkRepresented(b, m);
  });
});
