// @vitest-environment node
/**
 * Mapa do Jogo (F6, L09) — o LAYOUT EM CAMADAS (`src/map/layout.ts`), puro, no Node: camadas pelo caminho mais longo
 * com os ciclos condensados, ordem por baricentro, coordenadas sem sobreposição (critério L09 (f): "0 nós
 * sobrepostos pelas caixas" e "layout determinístico"). Grafos SINTÉTICOS sorteados com semente (`createRng`).
 */
import { createRng } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, layoutMap, placeInOrder, type LayoutEdge, type MapLayout } from '../src/map/layout.ts';
import { overlaps } from '../src/map/model.ts';
import { cpuMs } from './thumbnails-support.ts';

const W = DEFAULT_LAYOUT.nodeW;
const H = DEFAULT_LAYOUT.nodeH;

const edges = (...pairs: string[]): LayoutEdge[] =>
  pairs.map((p) => {
    const [from, to] = p.split('>') as [string, string];
    return { from, to };
  });

const boxes = (l: MapLayout) => Object.entries(l.pos).map(([id, p]) => ({ id, x: p.x, y: p.y, w: W, h: H }));

/** Grafo sorteado: `n` blocos, cada um com 0–4 saídas (inclusive para trás — ciclos — e para si mesmo). */
function randomGraph(seed: string, maxN = 150): { ids: string[]; edges: LayoutEdge[] } {
  const rng = createRng(seed);
  const n = rng.int(0, maxN);
  const ids = Array.from({ length: n }, (_, i) => `c.s${i + 1}`);
  const out: LayoutEdge[] = [];
  for (let i = 0; i < n; i++) {
    const k = rng.int(0, 4);
    for (let j = 0; j < k; j++) {
      // mais saídas para a frente (como um jogo), algumas para trás (voltar ao hub) e algumas para fora do mapa
      const r = rng.next();
      const to = r < 0.65 ? Math.min(n - 1, i + rng.int(1, 6)) : r < 0.92 ? rng.int(0, Math.max(0, n - 1)) : -1;
      out.push({ from: ids[i] as string, to: to < 0 ? 'fora.s1' : (ids[to] as string) });
    }
  }
  return { ids, edges: out };
}

/** Confere as invariantes de um layout. */
function checkLayout(ids: readonly string[], es: readonly LayoutEdge[], l: MapLayout): void {
  // todo bloco em exatamente uma camada, na posição y da camada, com x inteiro ≥ 0
  expect(Object.keys(l.pos).sort()).toEqual([...ids].sort());
  const inLayers = l.layers.flat();
  expect(inLayers.length).toBe(ids.length);
  expect(new Set(inLayers).size).toBe(ids.length);
  l.layers.forEach((row, i) => {
    for (const id of row) {
      expect(l.layer[id]).toBe(i);
      expect(l.pos[id]?.y).toBe(i * (H + DEFAULT_LAYOUT.gapY));
    }
    // a ordem da camada é a da esquerda para a direita, com a folga mínima
    for (let k = 1; k < row.length; k++) {
      const a = l.pos[row[k - 1] as string] as { x: number };
      const b = l.pos[row[k] as string] as { x: number };
      expect(b.x - a.x, `camada ${i}: ${row[k - 1]} → ${row[k]}`).toBeGreaterThanOrEqual(W + DEFAULT_LAYOUT.gapX - 1);
    }
  });
  for (const p of Object.values(l.pos)) {
    expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + W).toBeLessThanOrEqual(l.width);
    expect(p.y + H).toBeLessThanOrEqual(l.height);
  }
  // 0 caixas sobrepostas
  expect(overlaps(boxes(l))).toEqual([]);
  // toda aresta entre componentes diferentes DESCE; dentro de um componente (ciclo), a ordem topológica não importa
  const known = new Set(ids);
  for (const e of es) {
    if (!known.has(e.from) || !known.has(e.to) || e.from === e.to) continue;
    if (l.component[e.from] !== l.component[e.to]) {
      expect(l.layer[e.to] as number, `${e.from} → ${e.to}`).toBeGreaterThan(l.layer[e.from] as number);
      expect(l.component[e.to] as number).toBeGreaterThan(l.component[e.from] as number);
    }
  }
}

describe('layoutMap — casos pequenos', () => {
  it('vazio = nada; um bloco só = canto (0, 0)', () => {
    expect(layoutMap([], [])).toEqual({ pos: {}, layer: {}, layers: [], width: 0, height: 0, component: {} });
    const one = layoutMap(['a'], edges('a>a', 'a>fora'));
    expect(one.pos).toEqual({ a: { x: 0, y: 0 } });
    expect(one.layers).toEqual([['a']]);
    expect(one.width).toBe(W);
    expect(one.height).toBe(H);
  });

  it('cadeia = uma coluna (mesmo x), uma camada por bloco', () => {
    const l = layoutMap(['a', 'b', 'c'], edges('a>b', 'b>c'));
    expect(l.layers).toEqual([['a'], ['b'], ['c']]);
    expect(new Set(Object.values(l.pos).map((p) => p.x)).size).toBe(1);
    checkLayout(['a', 'b', 'c'], edges('a>b', 'b>c'), l);
  });

  it('camadas pelo caminho MAIS LONGO: a → c direto e a → b → c põe c embaixo de b', () => {
    const es = edges('a>c', 'a>b', 'b>c');
    const l = layoutMap(['a', 'b', 'c'], es);
    expect(l.layer).toEqual({ a: 0, b: 1, c: 2 });
    checkLayout(['a', 'b', 'c'], es, l);
  });

  it('losango: os dois do meio lado a lado sem encostar, o de baixo centrado entre eles', () => {
    const es = edges('a>b', 'a>c', 'b>d', 'c>d');
    const l = layoutMap(['a', 'b', 'c', 'd'], es);
    expect(l.layers).toEqual([['a'], ['b', 'c'], ['d']]);
    const [b, c, d, a] = [l.pos['b'], l.pos['c'], l.pos['d'], l.pos['a']] as { x: number }[];
    expect(c!.x - b!.x).toBe(W + DEFAULT_LAYOUT.gapX);
    expect(d!.x).toBe(Math.round((b!.x + c!.x) / 2));
    expect(a!.x).toBe(d!.x);
    checkLayout(['a', 'b', 'c', 'd'], es, l);
  });

  it('ciclo condensado: entra pelo bloco que recebe de fora; o resto do anel desce a partir dele', () => {
    // x → b; anel a → b → c → a; depois c → d (o anel ocupa 3 camadas: d vem DEPOIS dele inteiro)
    const ids = ['x', 'a', 'b', 'c', 'd'];
    const es = edges('x>b', 'a>b', 'b>c', 'c>a', 'c>d');
    const l = layoutMap(ids, es);
    expect(l.layer).toEqual({ x: 0, b: 1, c: 2, a: 3, d: 4 });
    // a, b e c no mesmo componente; x antes, d depois
    expect(l.component['a']).toBe(l.component['b']);
    expect(l.component['b']).toBe(l.component['c']);
    expect(l.component['x']).toBeLessThan(l.component['b'] as number);
    expect(l.component['d']).toBeGreaterThan(l.component['b'] as number);
    checkLayout(ids, es, l);
  });

  it('anel sem entrada de fora começa no 1º bloco dele na ordem do projeto', () => {
    const l = layoutMap(['p', 'q', 'r'], edges('q>r', 'r>p', 'p>q'));
    expect(l.layer).toEqual({ p: 0, q: 1, r: 2 });
  });

  it('anel que contém o INÍCIO do jogo começa nele (antes do bloco que recebe de fora) — o caso do JANTAR', () => {
    // a história inteira num anel (o fim volta ao começo): x (bloco solto) → b; anel b → c → s → t → b; s = Início
    const ids = ['x', 'b', 'c', 's', 't'];
    const es = edges('x>b', 'b>c', 'c>s', 's>t', 't>b');
    // sem o início: a raiz do anel é b (recebe de fora) e o Início fica no fundo
    expect(layoutMap(ids, es).layer).toEqual({ x: 0, b: 1, c: 2, s: 3, t: 4 });
    // com o início: o anel desce a partir dele (o bloco solto continua acima — as ligações entre componentes descem)
    const l = layoutMap(ids, es, {}, new Set(['s']));
    expect(l.layer).toEqual({ x: 0, s: 1, t: 2, b: 3, c: 4 });
    checkLayout(ids, es, l);
    // o início que não está em anel nenhum não muda nada
    expect(layoutMap(ids, es, {}, new Set(['x'])).layer).toEqual(layoutMap(ids, es).layer);
  });

  it('baricentro: os filhos ficam embaixo dos pais (sem cruzar quando dá)', () => {
    // dois ramos independentes: a → a1, a → a2; b → b1, b → b2 — a ordem dos de baixo segue a dos de cima
    const ids = ['a', 'b', 'b1', 'a1', 'b2', 'a2'];
    const es = edges('a>a1', 'a>a2', 'b>b1', 'b>b2');
    const l = layoutMap(ids, es);
    const row = l.layers[1] as string[];
    const left = (id: string) => row.indexOf(id);
    expect(Math.max(left('a1'), left('a2'))).toBeLessThan(Math.min(left('b1'), left('b2')));
    checkLayout(ids, es, l);
  });
});

describe('layoutMap — propriedades com grafos sorteados (semente fixa)', () => {
  it('400 grafos: invariantes (camadas, folga, 0 sobreposição, arestas entre componentes descem)', () => {
    for (let s = 0; s < 400; s++) {
      const g = randomGraph(`l09-layout-${s}`);
      checkLayout(g.ids, g.edges, layoutMap(g.ids, g.edges));
    }
  });

  it('determinístico: a mesma entrada = o mesmo JSON; a ordem das arestas não muda nada', () => {
    for (let s = 0; s < 120; s++) {
      const g = randomGraph(`l09-det-${s}`);
      const a = layoutMap(g.ids, g.edges);
      const b = layoutMap(
        [...g.ids],
        g.edges.map((e) => ({ ...e })),
      );
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
      const rng = createRng(`embaralhar-${s}`);
      const shuffled = [...g.edges];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [shuffled[i], shuffled[j]] = [shuffled[j] as LayoutEdge, shuffled[i] as LayoutEdge];
      }
      expect(JSON.stringify(layoutMap(g.ids, shuffled))).toBe(JSON.stringify(a));
    }
  });

  it('tamanho do SUB (320 blocos, ~900 ligações): ≤ 60 ms de CPU (mediana de 5)', () => {
    const rng = createRng('l09-sub');
    const ids = Array.from({ length: 320 }, (_, i) => `ep.s${i}`);
    const es: LayoutEdge[] = [];
    for (let i = 0; i < 320; i++)
      for (let k = 0; k < 3; k++) {
        const to = rng.next() < 0.8 ? Math.min(319, i + rng.int(1, 12)) : rng.int(0, 319);
        es.push({ from: ids[i] as string, to: ids[to] as string });
      }
    const runs: number[] = [];
    let l: MapLayout | null = null;
    for (let r = 0; r < 5; r++) {
      const c0 = cpuMs();
      l = layoutMap(ids, es);
      runs.push(cpuMs() - c0);
    }
    runs.sort((a, b) => a - b);
    console.log(`[L09] layout 320 blocos / ${es.length} ligações: CPU ${runs.map((x) => x.toFixed(1)).join(', ')} ms`);
    checkLayout(ids, es, l as MapLayout);
    expect(runs[2]).toBeLessThan(60);
  });
});

describe('placeInOrder (regressão isotônica)', () => {
  it('já separados = o desejado; todos no mesmo ponto = abertos em volta dele com a folga', () => {
    expect(placeInOrder([0, 300, 900], 100)).toEqual([0, 300, 900]);
    expect(placeInOrder([50, 50, 50], 100)).toEqual([-50, 50, 150]);
    expect(placeInOrder([], 10)).toEqual([]);
  });

  it('sorteados: ordem mantida, folga ≥ sep e o mais perto possível (média preservada em cada bloco)', () => {
    const rng = createRng('l09-pava');
    for (let s = 0; s < 300; s++) {
      const n = rng.int(1, 40);
      const desired = Array.from({ length: n }, () => rng.int(-2000, 2000));
      const out = placeInOrder(desired, 256);
      for (let i = 1; i < n; i++)
        expect((out[i] as number) - (out[i - 1] as number)).toBeGreaterThanOrEqual(256 - 1e-9);
      // a soma dos deslocamentos de x − i·sep é preservada (projeção sobre o cone isotônico)
      const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
      expect(sum(out)).toBeCloseTo(sum(desired), 6);
    }
  });
});
