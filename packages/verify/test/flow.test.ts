import { assertValidProject, assertValidSectionFile, type Action, type Slide } from '@vnbobo/format';
import section from '@vnbobo/format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import project from '@vnbobo/format/fixtures/minimal/project.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { verifyProject, type VerifyCode, type VerifyIssue } from '../src/index.ts';
import { build, button, go, lastViewedChain, next, shape, slide, type ChapterSpec } from './build.ts';

function run(chapters: ChapterSpec[], extra: Parameters<typeof build>[1] = {}, opts = {}) {
  const b = build(chapters, extra);
  return verifyProject(b.project, b.sections, { now: () => new Date(0), ...opts });
}
function only(issues: readonly VerifyIssue[], code: VerifyCode): VerifyIssue[] {
  return issues.filter((i) => i.code === code);
}

describe('fixture minimal', () => {
  const p = assertValidProject(structuredClone(project));
  const s = assertValidSectionFile(structuredClone(section));
  const r = verifyProject(p, [s], { now: () => new Date(0) });

  it('alcançáveis a partir de demo.s256; demo.s258 (oculto sem link) → unreachable (info)', () => {
    expect(r.summary).toEqual({
      generatedAt: '1970-01-01T00:00:00.000Z',
      reachable: 3,
      unreachable: ['demo.s258'],
      deadEnds: [],
      deadLinks: [],
    });
    expect(only(r.issues, 'flow.unreachable')).toEqual([
      expect.objectContaining({ slideId: 'demo.s258', severity: 'info' }),
    ]);
  });

  it('endShow no onExit de demo.s259 → flow.navInOnExit', () => {
    expect(only(r.issues, 'flow.navInOnExit')).toEqual([
      expect.objectContaining({ slideId: 'demo.s259', severity: 'warn' }),
    ]);
  });

  it('a seta "Next" (40×30 pt, encostada na caixa de fala POR BAIXO): o player amplia; só o modo estrito avisa', () => {
    expect(only(r.issues, 'touch.smallTarget')).toEqual([]);
    const strict = verifyProject(p, [s], { now: () => new Date(0), touchBlockers: 'any' });
    expect(only(strict.issues, 'touch.smallTarget')).toEqual([
      expect.objectContaining({ slideId: 'demo.s257', objectId: 'demo.s257/8' }),
    ]);
  });

  it('números por capítulo e contagem por código', () => {
    expect(r.chapters).toEqual([
      { id: 'demo', slides: 4, hidden: 1, reachable: 3, unreachable: 1, deadEnds: 0, endReachable: true },
    ]);
    // F6 (L03): + 1 info verdadeiro — `seenIntro` é gravada pelo clique e nada a lê (`logic.varNeverRead`)
    // F8.16: + 1 aviso verdadeiro — o Logo (arquivo 4×4 recortado em 3×4) está numa caixa quadrada (`asset.distorted`)
    expect(r.counts).toEqual({
      'flow.unreachable': 1,
      'flow.navInOnExit': 1,
      'logic.varNeverRead': 1,
      'asset.distorted': 1,
    });
  });
});

describe('checagens de fluxo', () => {
  it('slide VISÍVEL inalcançável → flow.unreachable (aviso)', () => {
    const r = run([{ id: 'a', slides: [slide('a.s1'), slide('a.s2')] }]);
    expect(only(r.issues, 'flow.unreachable')).toEqual([
      expect.objectContaining({ slideId: 'a.s2', severity: 'warn' }),
    ]);
    expect(r.summary.unreachable).toEqual(['a.s2']);
  });

  it('slide sem saída (sem navegação, sem afterMs, sem tapAnywhere) → flow.deadEnd', () => {
    const r = run([
      {
        id: 'a',
        slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }), slide('a.s2'), slide('a.s3')],
        start: 'a.s1',
      },
    ]);
    expect(r.summary.deadEnds).toEqual(['a.s2']);
    expect(only(r.issues, 'flow.deadEnd').map((i) => i.slideId)).toEqual(['a.s2']);
  });

  it('a pausa NÃO livra de beco sem saída; slide de pausa não é checado como slide normal', () => {
    const slides = [
      slide('a.s1', { advance: { onClick: false, afterMs: 0 } }),
      slide('a.s2'),
      slide('a.s3', { hidden: true, objects: [button('a.s3/2', [{ do: 'endShow' }])] }),
    ];
    const r = run([{ id: 'a', slides, pauseSlide: 'a.s3' }]);
    expect(r.summary.deadEnds).toEqual(['a.s2']);
    expect(r.summary.unreachable).toEqual([]);
  });

  it('módulo cujos resultados não navegam → beco sem saída; com moduleOutcomes "none" também', () => {
    const slides = [
      slide('a.s1', { challenge: { title: 'x', onWin: [go('a.s2')], onLose: [{ do: 'retry' }] } }),
      slide('a.s2', { module: { module: 'battle', onWin: [{ do: 'setVar', name: 'n', op: 'add', value: '1' }] } }),
    ];
    const all = run([{ id: 'a', slides }]);
    expect(all.summary.deadEnds).toEqual(['a.s2']);
    const none = run([{ id: 'a', slides }], {}, { moduleOutcomes: 'none' });
    expect(none.summary.deadEnds).toEqual(['a.s1']);
    expect(none.summary.unreachable).toEqual(['a.s2']);
    const win = run([{ id: 'a', slides }], {}, { modulesAlwaysWin: true });
    expect(win.summary.reachable).toBe(2);
  });

  it('links mortos: goto/call/randomGoto/gameOver/checkpoint/capítulo, inclusive em onExit', () => {
    const s1 = slide('a.s1', {
      objects: [
        button('a.s1/2', [go('a.s99')]),
        button('a.s1/3', [{ do: 'call', slide: 'a.s98' }], { y: 0 }),
        button('a.s1/4', [{ do: 'randomGoto', slides: ['a.s2', 'a.s97'] }], { y: 400 }),
        button('a.s1/5', [{ do: 'gameOver', slide: 'a.s96' }], { x: 0 }),
        button('a.s1/6', [{ do: 'startChapter', chapter: 'zz', mode: 'start' }], { x: 800 }),
        button('a.s1/7', [{ do: 'challenge', title: 'x', onWin: [], onLose: [], checkpoint: 'a.s95' }], { x: 200 }),
      ],
      onExit: [go('a.s94')],
      module: { module: 'battle', onWin: [go('a.s2')], checkpoint: 'a.s93' },
    });
    const r = run([{ id: 'a', slides: [s1, slide('a.s2')] }]);
    const dl = only(r.issues, 'flow.deadLink');
    expect(dl.every((i) => i.severity === 'error')).toBe(true);
    expect(r.summary.deadLinks.map((d) => `${d.target}${d.objectId ? `@${d.objectId}` : ''}`).sort()).toEqual([
      'a.s93',
      'a.s94',
      'a.s95@a.s1/7',
      'a.s96@a.s1/5',
      'a.s97@a.s1/4',
      'a.s98@a.s1/3',
      'a.s99@a.s1/2',
      'zz@a.s1/6',
    ]);
  });

  it('oculto alcançado só por "próximo" a partir de outro oculto → flow.hiddenOnlyByNext', () => {
    const auto = { onClick: false, afterMs: 0 };
    const slides = [
      slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
      slide('a.s2', { hidden: true, advance: auto }),
      slide('a.s3', { hidden: true, advance: auto }),
      slide('a.s4'),
    ];
    const r = run([{ id: 'a', slides }]);
    expect(only(r.issues, 'flow.hiddenOnlyByNext')).toEqual([
      expect.objectContaining({ slideId: 'a.s3', severity: 'info' }),
    ]);
  });

  describe('flow.callWithoutReturn', () => {
    const caller = (target: string) =>
      slide('a.s1', {
        objects: [button('a.s1/2', [{ do: 'call', slide: target }]), button('a.s1/3', [go('a.s2')], { y: 0 })],
      });

    it('call/return bem formados: nenhum aviso', () => {
      const r = run([
        {
          id: 'a',
          slides: [
            caller('a.s3'),
            slide('a.s2', { advance: { onClick: false, afterMs: 0 } }),
            slide('a.s3', { hidden: true, objects: [button('a.s3/2', [{ do: 'return' }])] }),
          ],
        },
      ]);
      expect(only(r.issues, 'flow.callWithoutReturn')).toEqual([]);
    });

    it('região chamada sem return nenhum', () => {
      const r = run([
        {
          id: 'a',
          slides: [
            caller('a.s3'),
            slide('a.s2', { advance: { onClick: false, afterMs: 0 } }),
            slide('a.s3', { hidden: true, objects: [button('a.s3/2', [{ do: 'endShow' }])] }),
          ],
        },
      ]);
      expect(only(r.issues, 'flow.callWithoutReturn')).toEqual([
        expect.objectContaining({ slideId: 'a.s3', message: expect.stringContaining('nunca executa return') }),
      ]);
    });

    it('região que vaza para o fluxo principal sem return (goto, lastViewed)', () => {
      for (const leak of [go('a.s2'), { do: 'lastViewed' } as const]) {
        const r = run([
          {
            id: 'a',
            slides: [
              caller('a.s3'),
              slide('a.s2', { advance: { onClick: false, afterMs: 0 } }),
              slide('a.s3', {
                hidden: true,
                objects: [button('a.s3/2', [{ do: 'return' }]), button('a.s3/3', [leak], { y: 0 })],
              }),
            ],
          },
        ]);
        expect(only(r.issues, 'flow.callWithoutReturn'), leak.do).toEqual([
          expect.objectContaining({ slideId: 'a.s3', message: expect.stringContaining('do fluxo principal') }),
        ]);
      }
    });
  });

  it('navegação anulada por outra incondicional na mesma lista → flow.navShadowed (info)', () => {
    const r = run([
      {
        id: 'a',
        slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s2'), next])] }), slide('a.s2')],
      },
    ]);
    expect(only(r.issues, 'flow.navShadowed')).toEqual([
      expect.objectContaining({ slideId: 'a.s1', objectId: 'a.s1/2', severity: 'info' }),
    ]);
  });
});

describe('checagens de fluxo — correções da revisão (12/10)', () => {
  it('call cuja região só sai limpando a pilha (gameOver/newGame/…) não é callWithoutReturn; com endShow é', () => {
    const slides = (exit: Parameters<typeof button>[1]) => [
      slide('a.s1', {
        objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s3' }]), button('a.s1/3', [go('a.s2')], { y: 0 })],
      }),
      slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
      slide('a.s3', { hidden: true, objects: [button('a.s3/2', exit)] }),
      slide('a.s4', { hidden: true, objects: [button('a.s4/2', [go('a.s2')])] }),
    ];
    for (const exit of [[{ do: 'gameOver', slide: 'a.s4' }], [{ do: 'gameOver' }], [{ do: 'newGame' }]] as const) {
      const r = run([{ id: 'a', slides: slides([...exit]) }]);
      expect(only(r.issues, 'flow.callWithoutReturn'), exit[0].do).toEqual([]);
    }
    const kept = run([{ id: 'a', slides: slides([{ do: 'endShow' }]) }]);
    expect(only(kept.issues, 'flow.callWithoutReturn')).toHaveLength(1);
  });

  it('menu do player (title/chapters/load) é saída: o slide não é beco sem saída', () => {
    for (const menu of ['title', 'chapters', 'load'] as const) {
      const r = run([
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
            slide('a.s2', { objects: [button('a.s2/2', [{ do: 'menu', menu }])] }),
          ],
        },
      ]);
      expect(r.summary.deadEnds, menu).toEqual([]);
    }
  });

  it('flow.inertNav: clique sem ui num slide tapAnywhere que iria para OUTRO destino (info); igual ao toque, nada', () => {
    const tap = { onClick: false, tapAnywhere: true };
    const r = run([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            advance: tap,
            objects: [
              shape('a.s1/2', { on: { click: [go('a.s4')] } }), // "Voltar" sem ui → perdido
              shape('a.s1/3', { y: 120, on: { click: [next] } }), // = toque: nada a avisar
              button('a.s1/4', [go('a.s3')], { y: 300 }), // ui: funciona
            ],
            input: { confirm: [{ do: 'prev' }] },
          }),
          slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
          slide('a.s3', { objects: [button('a.s3/2', [{ do: 'endShow' }])] }),
          slide('a.s4', { objects: [button('a.s4/2', [{ do: 'endShow' }])] }),
        ],
      },
    ]);
    expect(only(r.issues, 'flow.inertNav').map((i) => `${i.objectId ?? ''}|${i.severity}`)).toEqual(['a.s1/2|info']);
    expect(only(r.issues, 'flow.inertNav')[0]?.message).toContain('goto a.s4');
    expect(r.summary.unreachable).toEqual(['a.s4']);
    // input.confirm com destino diferente do toque também avisa
    const confirm = run([
      {
        id: 'a',
        slides: [
          slide('a.s1', { advance: tap, input: { confirm: [go('a.s3')] } }),
          slide('a.s2', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
          slide('a.s3', { objects: [button('a.s3/2', [{ do: 'endShow' }])] }),
        ],
      },
    ]);
    expect(only(confirm.issues, 'flow.inertNav')).toEqual([
      expect.objectContaining({ slideId: 'a.s1', message: expect.stringContaining('input.confirm') }),
    ]);
  });

  it('ponto fixo sem convergir no limite → flow.incomplete (aviso); no padrão converge', () => {
    const b = lastViewedChain(3);
    const cut = verifyProject(b.project, b.sections, { maxFixedPointIterations: 2 });
    expect(only(cut.issues, 'flow.incomplete')).toEqual([expect.objectContaining({ severity: 'warn' })]);
    const full = verifyProject(b.project, b.sections);
    expect(only(full.issues, 'flow.incomplete')).toEqual([]);
    expect(full.summary.unreachable).toEqual([]);
    expect(full.summary.reachable).toBe(7);
  });
});

describe('checagens de fluxo — correções da 2ª revisão (12/10, tarde)', () => {
  it('região chamada que chega a um slide do fluxo principal que FAZ return não vaza; se ele segue adiante, o destino vaza', () => {
    const slides = (a3: Action[][]): Slide[] => [
      slide('a.s1', {
        objects: [button('a.s1/2', [{ do: 'call', slide: 'a.s2' }]), button('a.s1/3', [go('a.s3')], { y: 0 })],
      }),
      slide('a.s2', { hidden: true, advance: { onClick: false, afterMs: 0 } }),
      slide('a.s3', { objects: a3.map((click, i) => button(`a.s3/${i + 2}`, click, { y: i * 100 })) }),
      slide('a.s4', { objects: [button('a.s4/2', [{ do: 'endShow' }])] }),
    ];
    // a.s1 chama a.s2, que avança sozinho para a.s3 (também alcançado por goto): o return de a.s3
    // desempilha o quadro — não há vazamento
    const ok = run([{ id: 'a', slides: slides([[{ do: 'return' }]]) }]);
    expect(only(ok.issues, 'flow.callWithoutReturn')).toEqual([]);
    // a.s3 também segue para a.s4 (fluxo principal, sem return): ali o quadro fica na pilha
    const onward = run([{ id: 'a', slides: slides([[{ do: 'return' }], [go('a.s4')]]) }]);
    expect(only(onward.issues, 'flow.callWithoutReturn')).toEqual([
      expect.objectContaining({ slideId: 'a.s2', message: expect.stringContaining('chega a a.s4') }),
    ]);
  });

  it('endReachable por capítulo: completeChapter ou fim sequencial alcançável (endShow solto não conta)', () => {
    const auto = { onClick: false, afterMs: 0 };
    const chapters: ChapterSpec[] = [
      {
        id: 'a',
        slides: [
          slide('a.s1', { challenge: { title: 'x', onWin: [go('a.s2')], onLose: [{ do: 'retry' }] } }),
          slide('a.s2', { objects: [button('a.s2/2', [{ do: 'completeChapter' }, { do: 'endShow' }])] }),
        ],
      },
      { id: 'b', slides: [slide('b.s1', { advance: auto }), slide('b.s2', { advance: auto })] },
      {
        id: 'c',
        slides: [
          slide('c.s1', { objects: [button('c.s1/2', [{ do: 'endShow' }])] }),
          slide('c.s2', { objects: [button('c.s2/2', [{ do: 'completeChapter', chapter: 'c' }])] }),
        ],
      },
    ];
    const ends = (opts = {}): string[] =>
      (run(chapters, {}, opts).chapters ?? []).map((c) => `${c.id}:${c.endReachable}`);
    expect(ends()).toEqual(['a:true', 'b:true', 'c:false']);
    // só navegação (o jogador trava no desafio): o fim de "a" deixa de ser alcançável
    expect(ends({ moduleOutcomes: 'none' })).toEqual(['a:false', 'b:true', 'c:false']);
  });
});
