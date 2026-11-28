// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { emptyHistory, pushEntry, takeRedo, takeUndo, topId, type NewEntry } from '../src/doc/history.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';

const entry = (label: string, at: number, coalesceKey?: string): NewEntry => ({
  label,
  patches: [{ op: 'replace', path: ['x'], value: label }],
  inverse: [{ op: 'replace', path: ['x'], value: `-${label}` }],
  selectionBefore: EMPTY_SELECTION,
  selectionAfter: EMPTY_SELECTION,
  at,
  ...(coalesceKey ? { coalesceKey } : {}),
});

describe('história (pilhas de patches)', () => {
  it('empilha, desfaz e refaz na ordem; nova mudança limpa o refazer', () => {
    let h = emptyHistory();
    h = pushEntry(h, entry('a', 0));
    h = pushEntry(h, entry('b', 10));
    expect(h.past.map((e) => e.label)).toEqual(['a', 'b']);
    const u = takeUndo(h);
    expect(u?.entry.label).toBe('b');
    h = u!.history;
    expect(h.future.map((e) => e.label)).toEqual(['b']);
    const r = takeRedo(h);
    expect(r?.entry.label).toBe('b');
    h = takeUndo(r!.history)!.history;
    h = pushEntry(h, entry('c', 20));
    expect(h.future).toEqual([]);
    expect(h.past.map((e) => e.label)).toEqual(['a', 'c']);
  });

  it('pilha vazia: desfazer/refazer devolvem null', () => {
    expect(takeUndo(emptyHistory())).toBeNull();
    expect(takeRedo(emptyHistory())).toBeNull();
    expect(topId(emptyHistory())).toBe(0);
  });

  it('coalescência: mesma chave dentro da janela vira UMA entrada (patches em ordem, inversos ao contrário)', () => {
    let h = emptyHistory();
    h = pushEntry(h, entry('a', 0, 'k'), 1000);
    h = pushEntry(h, entry('b', 500, 'k'), 1000);
    expect(h.past).toHaveLength(1);
    const top = h.past[0]!;
    expect(top.patches.map((p) => p.value)).toEqual(['a', 'b']);
    expect(top.inverse.map((p) => p.value)).toEqual(['-b', '-a']);
    // fora da janela ou chave diferente: entrada nova
    h = pushEntry(h, entry('c', 2000, 'k'), 1000);
    h = pushEntry(h, entry('d', 2100, 'outra'), 1000);
    expect(h.past).toHaveLength(3);
  });

  it('coalescer depois de gravar dá ID novo ao topo (o documento volta a ficar sujo)', () => {
    let h = pushEntry(emptyHistory(), entry('a', 0, 'k'));
    const saved = topId(h);
    h = pushEntry(h, entry('b', 10, 'k'));
    expect(h.past).toHaveLength(1);
    expect(topId(h)).not.toBe(saved);
  });

  it('limite: as entradas mais antigas saem', () => {
    let h = emptyHistory(3);
    for (let i = 0; i < 5; i++) h = pushEntry(h, entry(`e${i}`, i * 5000));
    expect(h.past.map((e) => e.label)).toEqual(['e2', 'e3', 'e4']);
    // o PISO é a última entrada descartada: desfazer tudo não volta ao documento aberto
    expect(h.floorId).toBe(2);
    while (h.past.length) h = takeUndo(h)!.history;
    expect(topId(h)).toBe(2);
  });
});
