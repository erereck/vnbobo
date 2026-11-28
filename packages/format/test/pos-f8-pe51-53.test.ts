/**
 * Depois da F8 — PE53 (S0 do plantão; `docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da 90f5214 (PE51–PE53)"): a
 * conta de imagens COMPARTILHADA (`playAssetIds`) entre o plano do "Baixar capítulo" e o `sections` dos pacotes — o
 * slide resolvido mais o retrato de cada fala (inclusive a pose citada só por `line.expression`, sem vaga de retrato).
 * Tudo SINTÉTICO.
 */
import { describe, expect, it } from 'vitest';
import { playAssetIds, type Character, type ResolvedLine, type Slide } from '../src/index.ts';

const IMG = (n: number): string => `c0de${n.toString(16).padStart(12, '0')}`;

function slide(images: string[]): Slide {
  return {
    id: 'cap1.s1',
    hidden: false,
    background: { type: 'image', image: { asset: IMG(9) }, mode: 'stretch' },
    objects: images.map((a, k) => ({
      id: `cap1.s1/${k + 1}`,
      name: `I${k}`,
      kind: 'image',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      image: { asset: a },
    })),
    advance: { onClick: true },
  } as unknown as Slide;
}

const ana = { id: 'ana', name: 'Ana', color: '#D2486C', icon: IMG(1), sprites: { brava: IMG(2) } } as Character;
const line = (portrait?: string): ResolvedLine =>
  ({ character: ana, side: 'left', runs: [], text: '', ...(portrait ? { portrait } : {}) }) as unknown as ResolvedLine;
const project = { assets: {}, chapters: [] };

describe('PE53 — playAssetIds (a conta de imagens do slide resolvido)', () => {
  it('o slide resolvido (objetos e fundo) + o retrato de cada fala, mesmo sem vaga de retrato', () => {
    const r = playAssetIds({ slide: slide([IMG(3)]), lines: [line(IMG(2)), line(IMG(1))] }, project);
    expect([...r.shown].sort()).toEqual([IMG(1), IMG(2), IMG(3), IMG(9)].sort());
    expect(r.dynamic.size).toBe(0);
  });

  it('fala sem retrato (placa sem retrato: `portrait` ausente) não acrescenta nada', () => {
    const r = playAssetIds({ slide: slide([]), lines: [line()] }, project);
    expect([...r.shown]).toEqual([IMG(9)]);
  });
});
