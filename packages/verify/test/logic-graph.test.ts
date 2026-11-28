/**
 * F6 (L03) — as arestas novas do grafo de fluxo (F6_DESENHO §D4.1): temporizador, regra do slide, Regra do
 * Capítulo (`rule` + passiva, de cada slide do capítulo), HUD (montagem passiva + navegação a partir do
 * slide de baixo), "mostrar na sequência só quando…" (o slide E o seguinte que não pula) e "só deixar avançar
 * quando…" (avanço condicional). Critério (c): alcançável só por temporizador/regra NÃO é `flow.unreachable`;
 * arestas passivas (HUD, regra do capítulo) NÃO livram de beco sem saída.
 */
import { resolveSequential, type Action, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { buildFlowGraph, verifyProject, type FlowEdge } from '../src/index.ts';
import { build, button, go, next, shape, slide } from './build.ts';
import { LOGIC_VARS, hudSlide } from './f6-build.ts';

const codes = (b: ReturnType<typeof build>, code: string): string[] =>
  verifyProject(b.project, b.sections)
    .issues.filter((i) => i.code === code)
    .map((i) => i.slideId ?? '');

const edgesFrom = (edges: readonly FlowEdge[], from: string): FlowEdge[] => edges.filter((e) => e.from === from);

describe('temporizadores e regras do slide', () => {
  const b = build(
    [
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [button('a.s1/2', [go('a.s2')])],
            timers: [
              { id: 't1', afterMs: 3000, actions: [go('a.s3')] },
              {
                id: 't2',
                afterMs: 500,
                repeat: true,
                when: 'n < 3',
                actions: [{ do: 'setVar', name: 'n', op: 'add', value: '1' }],
              },
            ],
            watches: [{ id: 'w1', when: 'n >= 3', actions: [go('a.s4')] }],
          }),
          slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
          slide('a.s3', { hidden: true, objects: [button('a.s3/2', [go('a.s1')])] }),
          slide('a.s4', { hidden: true, objects: [button('a.s4/2', [go('a.s1')])] }),
        ],
      },
    ],
    { variables: LOGIC_VARS },
  );
  const g = buildFlowGraph(b.project, b.sections);

  it('temporizador sem `when` = aresta incondicional com o site do temporizador; regra = sempre condicional', () => {
    const e = edgesFrom(g.edges, 'a.s1');
    expect(e.find((x) => x.to === 'a.s3')).toMatchObject({ via: 'goto', site: 'slide.timer:t1', conditional: false });
    expect(e.find((x) => x.to === 'a.s4')).toMatchObject({ via: 'goto', site: 'slide.watch:w1', conditional: true });
    expect(e.every((x) => x.passive !== true && x.rule === undefined)).toBe(true);
  });

  it('slides alcançados SÓ por temporizador ou regra não são inalcançáveis (critério c)', () => {
    expect(g.reachable.has('a.s3')).toBe(true);
    expect(g.reachable.has('a.s4')).toBe(true);
    expect(codes(b, 'flow.unreachable')).toEqual([]);
  });

  it('temporizador com `when` = aresta condicional', () => {
    const c = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { timers: [{ id: 't1', afterMs: 100, when: 'n > 0', actions: [go('a.s2')] }] }),
            slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
          ],
        },
      ],
      { variables: LOGIC_VARS },
    );
    const e = buildFlowGraph(c.project, c.sections).edges.find((x) => x.from === 'a.s1' && x.to === 'a.s2');
    expect(e).toMatchObject({ site: 'slide.timer:t1', conditional: true });
  });
});

describe('Regras do Capítulo (aresta `rule`, passiva, de cada slide)', () => {
  const slides: Slide[] = [
    slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
    slide('a.s2'), // beco: só a regra do capítulo sai daqui
    slide('a.s9', { hidden: true, objects: [button('a.s9/2', [{ do: 'retry' }])] }),
  ];
  const b = build(
    [{ id: 'a', slides, watches: [{ id: 'cw1', when: 'n < 0', actions: [{ do: 'gameOver', slide: 'a.s9' }] }] }],
    { variables: LOGIC_VARS },
  );
  const g = buildFlowGraph(b.project, b.sections);

  it('sai de TODO slide do capítulo, com `rule`, passiva e condicional', () => {
    const rule = g.edges.filter((e) => e.rule !== undefined);
    expect(rule.map((e) => e.from).sort()).toEqual(['a.s1', 'a.s2', 'a.s9']);
    for (const e of rule)
      expect(e).toMatchObject({
        to: 'a.s9',
        via: 'gameOver',
        rule: 'a',
        passive: true,
        conditional: true,
        site: 'chapter.watch:cw1',
      });
    expect(rule.every((e) => e.overlay === undefined)).toBe(true);
  });

  it('o destino só da regra é alcançável; a aresta passiva NÃO livra o slide de beco sem saída (critério c)', () => {
    expect(g.reachable.has('a.s9')).toBe(true);
    expect(codes(b, 'flow.unreachable')).toEqual([]);
    expect(codes(b, 'flow.deadEnd')).toEqual(['a.s2']);
  });

  it('"vale a última" de uma regra do capítulo sai UMA vez (pelo capítulo, sem slide)', () => {
    const c = build([{ id: 'a', slides, watches: [{ id: 'cw1', when: 'n < 0', actions: [go('a.s1'), go('a.s9')] }] }], {
      variables: LOGIC_VARS,
    });
    const shadowed = verifyProject(c.project, c.sections).issues.filter((i) => i.code === 'flow.navShadowed');
    expect(shadowed).toHaveLength(1);
    expect(shadowed[0]?.slideId).toBeUndefined();
    expect(shadowed[0]?.message).toMatch(/chapter\.watch:cw1 do capítulo a/);
  });

  it('link morto numa regra do capítulo = flow.deadLink UMA vez, sem slide, fora do resumo (como o do temporizador, mas sem origem)', () => {
    const c = build(
      [
        {
          id: 'a',
          slides,
          watches: [
            { id: 'cw1', when: 'n < 0', actions: [go('a.s96'), { do: 'startChapter', chapter: 'zz', mode: 'start' }] },
            { id: 'cw2', when: 'n < 0', actions: [{ do: 'gameOver', slide: 'a.s9' }] },
          ],
        },
      ],
      { variables: LOGIC_VARS },
    );
    const r = verifyProject(c.project, c.sections);
    const dead = r.issues.filter((i) => i.code === 'flow.deadLink');
    expect(dead.map((i) => [i.slideId, i.message])).toEqual([
      [undefined, 'slide inexistente: a.s96 (chapter.watch:cw1 > goto do capítulo a)'],
      [undefined, 'capítulo inexistente: zz (chapter.watch:cw1 > startChapter do capítulo a)'],
    ]);
    expect(r.counts?.['flow.deadLink']).toBe(2);
    expect(r.summary.deadLinks).toEqual([]);
  });
});

describe('HUD do capítulo (sobreposição passiva; navegação parte do slide de baixo)', () => {
  const mochila = (extra: Partial<Slide> = {}): Slide =>
    slide('a.s7', { hidden: true, objects: [button('a.s7/2', [{ do: 'return' }])], ...extra });
  const b = build(
    [
      {
        id: 'a',
        slides: [
          slide('a.s1', { advance: { onClick: false, tapAnywhere: true } }),
          slide('a.s2', { hud: 'hide', objects: [button('a.s2/2', [go('a.s3')])] }),
          slide('a.s3', { module: { module: 'battle', onWin: [go('a.s4')] } }),
          slide('a.s4', { module: { module: 'battle', onWin: [go('a.s5')] }, hud: 'show' }),
          slide('a.s5'), // só o HUD sai daqui
          mochila(),
          hudSlide(
            'a.s8',
            [shape('a.s8/2', { x: 900, y: 0, w: 60, h: 60, on: { click: [{ do: 'call', slide: 'a.s7' }] } })],
            {
              timers: [{ id: 't1', afterMs: 100, actions: [go('a.s2')] }],
            },
          ),
        ],
        hud: 'a.s8',
      },
    ],
    { variables: LOGIC_VARS },
  );
  const g = buildFlowGraph(b.project, b.sections);

  it('montagem = aresta passiva `via: hud` dos slides que mostram o HUD (não: `hud: hide`, minigame sem `show`, o próprio HUD)', () => {
    const mounts = g.edges.filter((e) => e.via === 'hud');
    expect(mounts.map((e) => e.from).sort()).toEqual(['a.s1', 'a.s4', 'a.s5', 'a.s7']);
    for (const e of mounts) expect(e).toMatchObject({ to: 'a.s8', overlay: 'a.s8', passive: true, conditional: false });
  });

  it('o botão do HUD navega a partir do slide de baixo (passiva, `overlay` = HUD); temporizador do slide do HUD não vale', () => {
    const nav = g.edges.filter((e) => e.overlay === 'a.s8' && e.via === 'call');
    expect(nav.map((e) => e.from).sort()).toEqual(['a.s1', 'a.s4', 'a.s5', 'a.s7']);
    for (const e of nav) expect(e).toMatchObject({ to: 'a.s7', passive: true, objectId: 'a.s8/2' });
    expect(g.edges.some((e) => e.site === 'slide.timer:t1')).toBe(false);
  });

  it('HUD e mochila alcançáveis, sem beco nem "chamada sem volta"; o toque no HUD não é "qualquer lugar"', () => {
    expect(codes(b, 'flow.unreachable')).toEqual([]);
    expect(codes(b, 'flow.callWithoutReturn')).toEqual([]);
    const dead = codes(b, 'flow.deadEnd');
    expect(dead).not.toContain('a.s8');
    // só o HUD sairia de a.s5 → beco (a navegação do HUD é passiva)
    expect(dead).toEqual(['a.s5']);
    // a `return` da mochila volta ao slide de baixo de cada chamada (a pilha segue a do HUD)
    const back = g.edges.filter((e) => e.from === 'a.s7' && e.via === 'return').map((e) => e.to);
    expect(new Set(back)).toEqual(new Set(['a.s1', 'a.s4', 'a.s5', 'a.s7']));
  });

  it('o slide do HUD alcançado normalmente (por um link) ativa os pedidos dele como slide comum', () => {
    const c = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [button('a.s1/2', [go('a.s8')])] }),
            mochila(),
            hudSlide('a.s8', [shape('a.s8/2', { on: { click: [{ do: 'call', slide: 'a.s7' }] } })]),
          ],
          hud: 'a.s8',
        },
      ],
      { variables: LOGIC_VARS },
    );
    const h = buildFlowGraph(c.project, c.sections);
    expect(h.edges.some((e) => e.from === 'a.s8' && e.to === 'a.s7' && e.overlay === undefined)).toBe(true);
  });
});

describe('"Mostrar na sequência só quando…" (showWhen)', () => {
  const seq = (cond: Partial<Record<string, string>>, hidden: readonly string[] = []): ReturnType<typeof build> =>
    build(
      [
        {
          id: 'a',
          slides: ['a.s1', 'a.s2', 'a.s3', 'a.s4'].map((id) =>
            slide(id, {
              hidden: hidden.includes(id),
              advance: { onClick: false, afterMs: 0 },
              ...(cond[id] !== undefined ? { showWhen: cond[id] as string } : {}),
            }),
          ),
        },
      ],
      { variables: LOGIC_VARS },
    );

  it('sem condição: o MESMO destino do `resolveSequential`', () => {
    const b = seq({});
    const g = buildFlowGraph(b.project, b.sections);
    for (const s of ['a.s1', 'a.s2', 'a.s3'])
      expect(edgesFrom(g.edges, s).map((e) => e.to)).toEqual([resolveSequential(g.index, s, 'next')]);
  });

  it('quem chega por sequência ganha o slide condicional E o seguinte que não pula (condicionais)', () => {
    const b = seq({ 'a.s2': 'Placar >= 3', 'a.s3': 'Placar >= 5' });
    const e = edgesFrom(buildFlowGraph(b.project, b.sections).edges, 'a.s1');
    expect(e.map((x) => x.to)).toEqual(['a.s2', 'a.s3', 'a.s4']);
    expect(e.every((x) => x.conditional)).toBe(true);
  });

  it('o último condicional: o fim do capítulo também (e o fim é alcançável)', () => {
    const b = seq({ 'a.s4': 'Placar >= 3' });
    const e = edgesFrom(buildFlowGraph(b.project, b.sections).edges, 'a.s3');
    expect(e.map((x) => x.to)).toEqual(['a.s4', 'endShow']);
    expect(verifyProject(b.project, b.sections).chapters?.[0]?.endReachable).toBe(true);
  });

  it('a partir de um OCULTO: o vizinho imediato, sem consultar a condição (FORMATO §5.9.3 b)', () => {
    const b = seq({ 'a.s3': 'Placar >= 3' }, ['a.s2']);
    const e = edgesFrom(buildFlowGraph(b.project, b.sections).edges, 'a.s2');
    expect(e.map((x) => x.to)).toEqual(['a.s3']);
    expect(e[0]?.conditional).toBe(false);
  });

  it('`prev` e o "voltar" do `return` (fallback) também', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s3' }])] }),
            slide('a.s2', { showWhen: 'Placar >= 3', objects: [button('a.s2/2', [go('a.s1')])] }),
            slide('a.s3', {
              objects: [button('a.s3/2', [{ do: 'prev' }]), button('a.s3/3', [{ do: 'return' }], { y: 0 })],
            }),
            slide('a.s4', { objects: [button('a.s4/2', [go('a.s1')])] }),
          ],
        },
      ],
      { variables: LOGIC_VARS },
    );
    const g = buildFlowGraph(b.project, b.sections);
    const prev = g.edges.filter((e) => e.from === 'a.s3' && e.via === 'prev').map((e) => e.to);
    expect(prev).toEqual(['a.s2', 'a.s1']);
    const ret = new Set(g.edges.filter((e) => e.from === 'a.s3' && e.via === 'return').map((e) => e.to));
    expect(ret).toEqual(new Set(['a.s1']));
  });
});

describe('"Só deixar avançar quando…" (Advance.when)', () => {
  it('o auto-avanço e o toque de "qualquer lugar" ficam condicionais', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { advance: { onClick: false, afterMs: 1000, when: 'visited("a.s3")' } }),
            slide('a.s2', { advance: { onClick: false, tapAnywhere: true, when: 'n > 0' } }),
            slide('a.s3', { objects: [button('a.s3/2', [go('a.s1')])] }),
          ],
        },
      ],
      { variables: LOGIC_VARS },
    );
    const g = buildFlowGraph(b.project, b.sections);
    expect(g.edges.find((e) => e.from === 'a.s1' && e.via === 'auto')?.conditional).toBe(true);
    expect(g.edges.find((e) => e.from === 'a.s2' && e.site === 'advance.tap')?.conditional).toBe(true);
    // sem a condição: incondicionais (o de antes)
    const c = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', { advance: { onClick: false, afterMs: 1000 } }),
          slide('a.s2', { objects: [button('a.s2/2', [next as Action])] }),
        ],
      },
    ]);
    expect(buildFlowGraph(c.project, c.sections).edges.find((e) => e.via === 'auto')?.conditional).toBe(false);
  });
});
