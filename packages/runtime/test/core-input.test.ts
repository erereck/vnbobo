/**
 * T07 — entrada por quadros e eventos semânticos, gravação e replay sem DOM.
 */
import { describe, expect, it } from 'vitest';
import {
  RUNTIME_CONFIG,
  createActionRepeater,
  createInputRecorder,
  createInputState,
  replayInput,
  type InputEvent,
} from '../src/core/index.ts';

const down = (action: string, t = 0): InputEvent => ({ type: 'action', action, down: true, t });
const up = (action: string, t = 0): InputEvent => ({ type: 'action', action, down: false, t });

describe('createInputState', () => {
  it('pressed/held/released por quadro; toque rápido no mesmo quadro não se perde', () => {
    const s = createInputState();
    s.push(down('confirm'));
    let f = s.frame();
    expect([...f.pressed]).toEqual(['confirm']);
    expect([...f.held]).toEqual(['confirm']);
    expect([...f.released]).toEqual([]);
    f = s.frame();
    expect([...f.pressed]).toEqual([]);
    expect([...f.held]).toEqual(['confirm']);
    s.push(down('confirm')); // repetição do teclado não é nova borda
    s.push(up('confirm'));
    f = s.frame();
    expect([...f.pressed]).toEqual([]);
    expect([...f.released]).toEqual(['confirm']);
    expect([...f.held]).toEqual([]);
    s.push(down('skip'));
    s.push(up('skip'));
    f = s.frame();
    expect([...f.pressed]).toEqual(['skip']);
    expect([...f.released]).toEqual(['skip']);
    expect([...f.held]).toEqual([]);
    s.push(up('pause')); // soltar algo que não estava apertado: ignorado
    expect([...s.frame().released]).toEqual([]);
  });

  it('eventos semânticos em ordem (click/hoverEnter/text/promptAnswer); ponteiro persiste; reset limpa tudo', () => {
    const s = createInputState();
    const sample = { x: 10, y: 20, down: true, touch: true };
    s.push({ type: 'pointer', sample, t: 1 });
    s.push({ type: 'click', object: 'a.s1/2', t: 2 });
    s.push({ type: 'hoverEnter', object: 'a.s1/3', t: 3 });
    s.push({ type: 'text', target: 'a.s1/4', value: 'Ana', t: 4 });
    s.push({ type: 'promptAnswer', value: null, t: 5 });
    s.push({ type: 'click', object: null, t: 6 });
    sample.x = 999; // cópia defensiva
    const f = s.frame();
    expect(f.events.map((e) => e.type)).toEqual(['click', 'hoverEnter', 'text', 'promptAnswer', 'click']);
    expect(f.pointer).toEqual({ x: 10, y: 20, down: true, touch: true });
    const g = s.frame();
    expect(g.events).toEqual([]);
    expect(g.pointer).toEqual({ x: 10, y: 20, down: true, touch: true });
    s.push(down('up'));
    s.reset();
    const h = s.frame();
    expect([...h.held]).toEqual([]);
    expect(h.pointer).toBeNull();
  });
});

describe('gravação e replay sem DOM', () => {
  it('replay reproduz os mesmos quadros a cada execução', () => {
    const rec = createInputRecorder('semente');
    const live: ReturnType<typeof rec.frame>[] = [];
    const script: [number, InputEvent][] = [
      [5, down('confirm', 5)],
      [12, up('confirm', 12)],
      [20, { type: 'click', object: 'a.s1/2', t: 20 }],
      [31, down('skip', 31)],
    ];
    const frameEnds = [10, 20, 30, 40];
    let k = 0;
    for (const end of frameEnds) {
      while (k < script.length && (script[k] as [number, InputEvent])[0] <= end)
        rec.push((script[k++] as [number, InputEvent])[1]);
      live.push(rec.frame());
    }
    expect(rec.recording.seed).toBe('semente');
    expect(rec.recording.events).toHaveLength(4);
    const replayed = replayInput(rec.recording, frameEnds);
    const view = (fs: typeof live) =>
      fs.map((f) => ({ p: [...f.pressed], h: [...f.held], r: [...f.released], e: f.events.map((e) => e.type) }));
    expect(view(replayed)).toEqual(view(live));
    expect(view(replayInput(JSON.parse(JSON.stringify(rec.recording)), frameEnds))).toEqual(view(live));
    expect(view(replayed)).toEqual([
      { p: ['confirm'], h: ['confirm'], r: [], e: [] },
      { p: [], h: [], r: ['confirm'], e: ['click'] },
      { p: [], h: [], r: [], e: [] },
      { p: ['skip'], h: ['skip'], r: [], e: [] },
    ]);
  });

  it('repetidor do skip: borda de subida e depois a cada skipRepeatMs', () => {
    const r = createActionRepeater();
    const step = RUNTIME_CONFIG.skipRepeatMs;
    expect(r.tick(false, 0)).toBe(false);
    expect(r.tick(true, 100)).toBe(true);
    expect(r.tick(true, 100 + step - 1)).toBe(false);
    expect(r.tick(true, 100 + step)).toBe(true);
    expect(r.tick(true, 100 + 10 * step)).toBe(true); // atrasou: dispara uma vez, sem rajada
    expect(r.tick(true, 100 + 10 * step + 1)).toBe(false);
    expect(r.tick(false, 5000)).toBe(false);
    expect(r.tick(true, 5001)).toBe(true);
  });
});
