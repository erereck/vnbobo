// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRenderQueue } from '../src/thumbnails/queue.ts';
import {
  buildRows,
  followActive,
  rowMetrics,
  rowOffsets,
  rowOfSlide,
  scrollToRow,
  visibleRange,
  type FollowMemo,
} from '../src/thumbnails/virtual.ts';
import { fixtureProject } from './support.ts';

describe('faixa de miniaturas virtualizada', () => {
  const { project } = fixtureProject();
  const m = rowMetrics(176, project.stage);

  it('linhas: seção + slides numerados; recolher esconde os slides', () => {
    const rows = buildRows(project, new Set(), m);
    expect(rows.map((r) => r.kind)).toEqual(['section', 'slide', 'slide', 'slide', 'slide']);
    expect(rows.filter((r) => r.kind === 'slide').map((r) => (r.kind === 'slide' ? r.number : 0))).toEqual([
      1, 2, 3, 4,
    ]);
    const collapsed = buildRows(project, new Set(['demo/main']), m);
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]?.kind === 'section' && collapsed[0].collapsed).toBe(true);
  });

  it('janela visível com margem; 2.500 slides montam só ~uma tela', () => {
    const many = {
      ...project,
      chapters: [
        {
          ...project.chapters[0]!,
          sections: [
            { ...project.chapters[0]!.sections[0]!, slides: Array.from({ length: 2500 }, (_, i) => `demo.s${i + 1}`) },
          ],
        },
      ],
    };
    const rows = buildRows(many, new Set(), m);
    const { offsets, total } = rowOffsets(rows);
    expect(total).toBe(m.section + 2500 * m.slide);
    const [a, b] = visibleRange(offsets, rows, 50_000, 800, 3);
    expect(b - a).toBeLessThan(20);
    expect(offsets[a]!).toBeLessThanOrEqual(50_000);
    expect(offsets[b - 1]! + rows[b - 1]!.height).toBeGreaterThanOrEqual(50_800);
    // rolar até uma linha fora da tela
    expect(scrollToRow(offsets, rows, 2000, 0, 800)).toBe(offsets[2000]! + rows[2000]!.height - 800);
    expect(scrollToRow(offsets, rows, 2, 0, 800)).toBe(0);
  });

  it('fila de montagem: orçamento por quadro, mais recentes primeiro, cancelamento', () => {
    const frames: (() => void)[] = [];
    let t = 0;
    const q = createRenderQueue({ budgetMs: 10, frame: (cb) => frames.push(cb), now: () => t });
    const done: string[] = [];
    const job = (name: string) => () => {
      done.push(name);
      t += 6;
    };
    q.schedule(job('a'));
    const cancelB = q.schedule(job('b'));
    q.schedule(job('c'));
    cancelB();
    expect(q.size).toBe(2);
    frames.shift()!();
    expect(done).toEqual(['c', 'a']);
    expect(q.size).toBe(0);
  });

  it('fila SEGURA enquanto a lista rola (hold): nada monta até passar o prazo; depois, os mais recentes primeiro (W9)', () => {
    const frames: (() => void)[] = [];
    let t = 0;
    const q = createRenderQueue({ budgetMs: 10, frame: (cb) => frames.push(cb), now: () => t });
    const done: string[] = [];
    q.hold(120);
    q.schedule(() => done.push('a'));
    q.schedule(() => done.push('b'));
    // quadros durante a rolagem: nada monta, a fila continua pedindo quadro
    for (let i = 0; i < 5; i++) {
      t += 16;
      frames.shift()!();
    }
    expect(done).toEqual([]);
    expect(q.size).toBe(2);
    // outra rolagem estende o prazo
    q.hold(120);
    t += 100;
    frames.shift()!();
    expect(done).toEqual([]);
    // parou de rolar: monta no próximo quadro depois do prazo
    t += 40;
    frames.shift()!();
    expect(done).toEqual(['b', 'a']);
    expect(frames).toHaveLength(0);
  });
});

describe('followActive: para onde a faixa rola depois de um render (como o PowerPoint)', () => {
  const { project } = fixtureProject();
  const m = rowMetrics(176, project.stage); // slide 113 px, seção 26 px, legenda +16
  const base = project.chapters[0]!;
  /** Um capítulo com 3 seções (A, B, C) de 10 slides. */
  const three = {
    ...project,
    chapters: [
      {
        ...base,
        sections: ['a', 'b', 'c'].map((sid) => ({
          ...base.sections[0]!,
          id: sid,
          title: sid.toUpperCase(),
          file: `chapters/demo/${sid}.json`,
          slides: Array.from({ length: 10 }, (_, i) => `demo.${sid}${i + 1}`),
          hidden: [],
        })),
      },
    ],
  };
  const V = 400;
  const layout = (collapsed: readonly string[], named: readonly string[] = []) => {
    const rows = buildRows(three, new Set(collapsed), m, new Set(named));
    return { rows, ...rowOffsets(rows) };
  };
  /** Um render: o estado da lista + o que a pessoa fez (rolagem, seta de um cabeçalho). */
  const render = (
    memo: FollowMemo | null,
    slide: string | null,
    collapsed: readonly string[],
    scrollTop: number,
    o: { named?: string[]; anchor?: { key: string; screenY: number }; viewport?: number } = {},
  ) => {
    const l = layout(collapsed, o.named);
    const r = followActive(memo, {
      slide,
      collapsed,
      rows: l.rows,
      offsets: l.offsets,
      total: l.total,
      active: slide ? rowOfSlide(l.rows, slide) : -1,
      scrollTop,
      viewport: o.viewport ?? V,
      anchor: o.anchor ? { row: l.rows.findIndex((x) => x.key === o.anchor!.key), screenY: o.anchor.screenY } : null,
    });
    return { ...r, l };
  };
  const top = (l: ReturnType<typeof layout>, key: string): number => l.offsets[l.rows.findIndex((r) => r.key === key)]!;

  it('ativo NOVO (teclado, Localizar, abrir com ?slide=): rola até ele, o mínimo; depois de rolar para longe, fica', () => {
    const first = render(null, 'demo.b5', [], 0);
    // B5: 26 + 10 × 113 + 26 + 4 × 113 = 1.634; fim 1.747 → 1.747 − 400
    expect(top(first.l, 'demo.b5')).toBe(1634);
    expect(first.scrollTop).toBe(1347);
    // a pessoa rolou para o começo; nada mudou na lista: não puxa de volta
    expect(render(first.memo, 'demo.b5', [], 0).scrollTop).toBe(0);
    // outro ativo (F3, PageDown): até ele
    const next = render(first.memo, 'demo.c1', [], 1347);
    expect(next.scrollTop).toBe(scrollToRow(next.l.offsets, next.l.rows, rowOfSlide(next.l.rows, 'demo.c1'), 1347, V));
    expect(next.scrollTop).toBeGreaterThan(1347);
  });

  it('recolher/expandir pela SETA do cabeçalho: o cabeçalho fica parado na tela (antes a faixa voltava ao ativo)', () => {
    // ativo no começo (A2); a pessoa rolou até o cabeçalho B (na tela a 56 px do topo) e recolhe B
    let r = render(null, 'demo.a2', [], 0);
    expect(r.scrollTop).toBe(0);
    r = render(r.memo, 'demo.a2', [], 1100);
    expect(r.scrollTop).toBe(1100);
    const headerB = top(r.l, 's:demo/b');
    expect(headerB - 1100).toBe(56);
    r = render(r.memo, 'demo.a2', ['demo/b'], 1100, { anchor: { key: 's:demo/b', screenY: 56 } });
    expect(top(r.l, 's:demo/b') - r.scrollTop).toBe(56);
    expect(r.scrollTop).toBe(1100); // não pulou para o A2 (139)
    // expande de novo pela seta: parado de novo
    r = render(r.memo, 'demo.a2', [], 1100, { anchor: { key: 's:demo/b', screenY: 56 } });
    expect(r.scrollTop).toBe(1100);
    // recolher a seção do PRÓPRIO ativo (ele some): o cabeçalho fica onde estava
    r = render(r.memo, 'demo.a2', [], 0);
    r = render(r.memo, 'demo.a2', ['demo/a'], 0, { anchor: { key: 's:demo/a', screenY: 0 } });
    expect(r.scrollTop).toBe(0);
    expect(r.memo.top).toBeNull();
    // perto do fim, a rolagem não passa do total (o navegador também prende)
    r = render(r.memo, 'demo.a2', ['demo/a'], 1250);
    const c = top(r.l, 's:demo/c');
    r = render(r.memo, 'demo.a2', ['demo/a', 'demo/c'], 1250, { anchor: { key: 's:demo/c', screenY: c - 1250 } });
    expect(r.scrollTop).toBe(Math.max(0, r.l.total - V));
  });

  it('Recolher Tudo pelo menu (sem cabeçalho): nada pula; Expandir Tudo: o ativo que reapareceu fica à vista', () => {
    let r = render(null, 'demo.b5', [], 0);
    const shown = r.scrollTop;
    r = render(r.memo, 'demo.b5', ['demo/a', 'demo/b', 'demo/c'], shown);
    expect(r.scrollTop).toBe(shown); // o navegador prende a rolagem na lista curta
    expect(r.memo.top).toBeNull(); // o ativo sumiu (seção recolhida)
    r = render(r.memo, 'demo.b5', [], 0);
    expect(r.scrollTop).toBe(scrollToRow(r.l.offsets, r.l.rows, rowOfSlide(r.l.rows, 'demo.b5'), 0, V));
    expect(r.scrollTop).toBe(1347);
    // com o ativo VISÍVEL antes, Expandir Tudo não mexe
    r = render(r.memo, 'demo.b5', ['demo/c'], 1347);
    expect(render(r.memo, 'demo.b5', [], 1347).scrollTop).toBe(1347);
  });

  it('a linha do ativo muda de altura (nome novo) ou a janela encolhe: segue SÓ se ele estava visível', () => {
    // A9: 26 + 8 × 113 = 930; fim 1.043 = exatamente o fim da janela com a rolagem em 643
    let r = render(null, 'demo.a9', [], 643);
    expect(top(r.l, 'demo.a9')).toBe(930);
    expect(r.scrollTop).toBe(643);
    // ganhou nome: +16 px de legenda — o fim passaria da janela, a faixa acompanha
    const named = render(r.memo, 'demo.a9', [], 643, { named: ['demo.a9'] });
    expect(named.scrollTop).toBe(659);
    // fora da tela (a pessoa rolou para longe e renomeou pelo menu): não puxa a lista
    r = render(r.memo, 'demo.a9', [], 2000);
    expect(render(r.memo, 'demo.a9', [], 2000, { named: ['demo.a9'] }).scrollTop).toBe(2000);
    // a janela encolheu com o ativo visível: continua visível
    r = render(null, 'demo.a9', [], 643);
    expect(render(r.memo, 'demo.a9', [], 643, { viewport: 300 }).scrollTop).toBe(743);
  });

  it('a faixa fica mais ESTREITA (janela 1600 → 1280): o ativo visível continua à vista, no mesmo lugar da tela', () => {
    // achado do E14 na fumaça: as linhas encolhem, o navegador PRENDE a rolagem no total novo antes do efeito e o
    // "estava visível?" olhava a rolagem já presa — o ativo (perto do fim de uma lista longa) sumia da faixa
    const wide = rowMetrics(176, project.stage);
    const narrow = rowMetrics(120, project.stage);
    const at = (metrics: typeof wide) => {
      const rows = buildRows(three, new Set(), metrics, new Set());
      return { rows, ...rowOffsets(rows) };
    };
    const a = at(wide);
    const active = rowOfSlide(a.rows, 'demo.c9');
    const shown = (a.offsets[active] ?? 0) - 100; // o C9 a 100 px do topo da janela
    const first = followActive(null, {
      slide: 'demo.c9',
      collapsed: [],
      rows: a.rows,
      offsets: a.offsets,
      total: a.total,
      active,
      scrollTop: shown,
      viewport: V,
    });
    expect(first.scrollTop).toBe(shown);
    const b = at(narrow);
    const clamped = Math.min(shown, b.total - V); // o navegador prendeu
    const r = followActive(first.memo, {
      slide: 'demo.c9',
      collapsed: [],
      rows: b.rows,
      offsets: b.offsets,
      total: b.total,
      active: rowOfSlide(b.rows, 'demo.c9'),
      scrollTop: clamped,
      viewport: V,
      lastScrollTop: shown,
    });
    const top = b.offsets[rowOfSlide(b.rows, 'demo.c9')] ?? 0;
    const height = b.rows[rowOfSlide(b.rows, 'demo.c9')]?.height ?? 0;
    expect(top).toBeGreaterThanOrEqual(r.scrollTop);
    expect(top + height).toBeLessThanOrEqual(r.scrollTop + V);
    // sem a rolagem de antes (o comportamento antigo), o ativo ficava fora da janela
    const old = followActive(first.memo, {
      slide: 'demo.c9',
      collapsed: [],
      rows: b.rows,
      offsets: b.offsets,
      total: b.total,
      active: rowOfSlide(b.rows, 'demo.c9'),
      scrollTop: clamped,
      viewport: V,
    });
    expect(old.scrollTop).toBe(clamped);
  });

  it('lista vazia (projeto abrindo): devolve a rolagem e o memo como estavam (o ativo continua "novo")', () => {
    const r = followActive(null, {
      slide: 'demo.a1',
      collapsed: [],
      rows: [],
      offsets: [],
      total: 0,
      active: -1,
      scrollTop: 0,
      viewport: V,
    });
    expect(r).toEqual({ scrollTop: 0, memo: null });
    // quando as linhas chegam, o ativo é tratado como novo
    expect(render(r.memo, 'demo.b5', [], 0).scrollTop).toBe(1347);
  });
});
