/**
 * Kit sobre objetos (dono: arquiteto dos minigames), rodando no hospedeiro FALSO: controlador por
 * execução, sprites/cópias, toques, arrasto com zona de início, HUD e controles de toque.
 */
import type { ModuleContext } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import {
  Countdown,
  MissingObjectsError,
  countdownText,
  createBar,
  createCounter,
  createDrag,
  createFlash,
  createSpawner,
  defineGame,
  findDeep,
  keepInside,
  moveBy,
  requireObjects,
  setVisibleDeep,
  showControls,
  slots,
  tappedFirst,
  type DragState,
} from '../src/index.ts';
import { startFakeModule, type FakeObjectSpec } from '../src/testing/index.ts';

const box = (
  name: string,
  x: number,
  y: number,
  w = 50,
  h = 50,
  extra: Partial<FakeObjectSpec> = {},
): FakeObjectSpec => ({
  name,
  x,
  y,
  w,
  h,
  ...extra,
});

/** Módulo de teste que expõe o ctx e roda `onTick` dado. */
function probe(tick?: (ctx: ModuleContext, dt: number) => void) {
  let ctx: ModuleContext | null = null;
  const module = defineGame({
    id: 'probe',
    create(c) {
      ctx = c;
      return { tick: (dt) => tick?.(c, dt) };
    },
  });
  return { module, ctx: () => ctx as unknown as ModuleContext };
}

describe('defineGame', () => {
  it('create que falha: o erro sobe (estrito); sem estrito, o módulo termina como PULADO no quadro seguinte', () => {
    const m = defineGame({
      id: 'x',
      create() {
        throw new Error('slide sem o objeto');
      },
    });
    expect(() => startFakeModule(m)).toThrow('slide sem o objeto');
    const h = startFakeModule(m, { strict: false });
    expect(h.errors[0]).toContain('slide sem o objeto');
    expect(h.outcome).toBeNull();
    h.frame();
    expect(h.outcome).toBe('skip');
  });

  it('um controlador por execução: estado não vaza; exit e devWin chegam ao controlador certo', () => {
    const events: string[] = [];
    let created = 0;
    const module = defineGame({
      id: 'conta',
      title: 'Conta',
      create(ctx) {
        const n = ++created;
        let ticks = 0;
        return {
          tick() {
            ticks++;
            if (ticks === 3) ctx.go.win();
          },
          exit() {
            events.push(`exit${n}:${ticks}`);
          },
          devWin() {
            events.push(`dev${n}`);
          },
        };
      },
    });
    expect(module.title).toBe('Conta');
    const a = startFakeModule(module);
    const b = startFakeModule(module);
    a.advance(1);
    expect(a.outcome).toBe('win');
    b.frame();
    b.devWin();
    expect(b.outcome).toBe('win');
    expect(events).toEqual(['exit1:3', 'dev2', 'exit2:1']);
  });
});

describe('sprites', () => {
  it('requireObjects lista TODOS os que faltam; slots com null', () => {
    const p = probe();
    startFakeModule(p.module, { objects: [box('Heli', 0, 0), box('Carta1', 0, 0), box('Carta3', 0, 0)] });
    expect(requireObjects(p.ctx(), 'heli', ['Heli']).Heli.name).toBe('Heli');
    try {
      requireObjects(p.ctx(), 'heli', ['Heli', 'Tiro', 'Explo']);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(MissingObjectsError);
      expect((e as MissingObjectsError).missing).toEqual(['Tiro', 'Explo']);
      expect((e as Error).message).toContain('"Tiro"');
    }
    expect(slots(p.ctx(), 'Carta', 3).map((o) => o?.name ?? null)).toEqual(['Carta1', null, 'Carta3']);
  });

  it('setVisibleDeep mostra o grupo E os filhos ocultos; findDeep acha neto', () => {
    const p = probe();
    const host = startFakeModule(p.module, {
      objects: [
        box('Carta1', 0, 0, 90, 160, {
          hidden: true,
          children: [
            box('Base', 0, 0, 90, 160, { hidden: true, children: [box('Nome', 0, 90, 90, 20, { hidden: true })] }),
          ],
        }),
      ],
    });
    const c = p.ctx().obj('Carta1');
    setVisibleDeep(c, true);
    expect(host.state('Carta1').visible).toBe(true);
    expect(host.state('Base').visible).toBe(true);
    expect(host.state('Nome').visible).toBe(true);
    expect(findDeep(c, 'Nome')?.name).toBe('Nome');
    expect(findDeep(c, 'Nada')).toBeNull();
  });

  it('moveBy e keepInside', () => {
    const p = probe();
    startFakeModule(p.module, { objects: [box('Heli', 100, 100, 100, 50)] });
    const h = p.ctx().obj('Heli');
    moveBy(h, 0, -300, 0.5);
    expect(h.y).toBe(-50);
    keepInside(h, { x: 0, y: 0, w: 960, h: 540 });
    expect(h.y).toBe(0);
    h.x = 2000;
    keepInside(h, { x: 0, y: 0, w: 960, h: 540 });
    expect(h.x).toBe(860);
  });

  it('createSpawner: cópias visíveis com etiqueta, removeWhere/remove/clear', () => {
    const p = probe();
    const host = startFakeModule(p.module, { objects: [box('Vó1', -80, 40, 49, 70, { hidden: true })] });
    const s = createSpawner(p.ctx(), 'Vó1', 'velha');
    const a = s.spawn();
    const b = s.spawn({ x: 300 });
    expect(a.visible).toBe(true);
    expect(a.x).toBe(-80);
    expect(b.x).toBe(300);
    expect(host.clones('velha').length).toBe(2);
    expect(s.removeWhere((o) => o.x > 200)).toBe(1);
    expect(s.items).toEqual([a]);
    s.remove(b); // já removida: nada
    s.spawn();
    s.clear();
    expect(host.clones('velha')).toEqual([]);
    expect(p.ctx().obj('Vó1').visible).toBe(false);
  });
});

describe('entrada', () => {
  it('tappedFirst respeita a ordem e a visibilidade', () => {
    const hits: (string | null)[] = [];
    const p = probe((c) => {
      if (c.input.taps().length) hits.push(tappedFirst(c, [c.find('Cima'), c.find('Baixo'), null])?.name ?? null);
    });
    const host = startFakeModule(p.module, {
      objects: [
        box('Baixo', 0, 0, 100, 100),
        box('Cima', 50, 50, 100, 100),
        box('Oculta', 0, 0, 500, 500, { hidden: true }),
      ],
    });
    host.tap(75, 75);
    host.frame();
    host.tap(10, 10);
    host.frame();
    host.tap(400, 400);
    host.frame();
    host.frame();
    expect(hits).toEqual(['Cima', 'Baixo', null]);
  });

  it('createDrag: só começa na zona de início; deslocamento acima do dedo; cancel exige novo toque', () => {
    const states: DragState[] = [];
    let drag: ReturnType<typeof createDrag> | null = null;
    const p = probe((c) => {
      drag ??= createDrag(c, { startIn: () => c.obj('Avatar').bounds(), touchOffset: { x: 0, y: -60 } });
      states.push(drag.update());
    });
    const host = startFakeModule(p.module, { objects: [box('Avatar', 100, 100, 40, 40)] });
    // desce fora da zona: nada
    host.pointer(300, 300, true, true);
    host.frame();
    host.pointer(320, 300, true, true);
    host.frame();
    expect(states.every((s) => !s.active)).toBe(true);
    host.pointer(320, 300, false, true);
    host.frame();
    // desce no avatar: começa; o alvo fica 60 pt acima do dedo
    host.pointer(110, 110, true, true);
    host.frame();
    expect(states.at(-1)).toMatchObject({ active: true, started: true, x: 110, y: 50, touch: true });
    host.pointer(200, 150, true, true);
    host.frame();
    expect(states.at(-1)).toMatchObject({ active: true, started: false, x: 200, y: 90 });
    // cancel (voltou ao início): solto à força até um NOVO toque
    (drag as unknown as ReturnType<typeof createDrag>).cancel();
    host.pointer(210, 150, true, true);
    host.frame();
    expect(states.at(-1)?.active).toBe(false);
    host.pointer(210, 150, false, true);
    host.frame();
    host.pointer(110, 110, true, false);
    host.frame();
    // mouse: sem deslocamento
    expect(states.at(-1)).toMatchObject({ active: true, x: 110, y: 110, touch: false });
    host.pointer(110, 110, false, false);
    host.frame();
    expect(states.at(-1)).toMatchObject({ active: false, ended: true });
  });

  it('createDrag hover (mouse sem botão): só depois de passar pela zona de início, e de novo após cancel', () => {
    const states: DragState[] = [];
    let drag: ReturnType<typeof createDrag> | null = null;
    const p = probe((c) => {
      drag ??= createDrag(c, { hover: true, startIn: () => ({ x: 0, y: 0, w: 50, h: 50 }) });
      states.push(drag.update());
    });
    const host = startFakeModule(p.module);
    host.pointer(300, 300, false);
    host.frame();
    expect(states.at(-1)?.active).toBe(false);
    host.pointer(10, 10, false);
    host.frame();
    host.pointer(300, 300, false);
    host.frame();
    expect(states.at(-1)).toMatchObject({ active: true, x: 300, y: 300 });
    (drag as unknown as ReturnType<typeof createDrag>).cancel();
    host.pointer(310, 300, false);
    host.frame();
    expect(states.at(-1)?.active).toBe(false);
  });

  it('showControls liga o conjunto pronto (e o hospedeiro tira no fim)', () => {
    const p = probe();
    const host = startFakeModule(p.module);
    showControls(p.ctx(), 'upDownFire');
    expect(host.controls).toEqual({ spec: { up: '↑', down: '↓', confirm: 'Fogo' }, opts: { layout: 'split' } });
    showControls(p.ctx(), 'dpadConfirm', { confirm: 'Confirmar' });
    expect(host.controls?.opts.layout).toBe('dpad');
    expect(host.controls?.spec['confirm']).toBe('Confirmar');
    p.ctx().go.lose();
    expect(host.controls).toBeNull();
  });
});

describe('HUD', () => {
  it('createBar recorta pelo lado oposto à âncora; 1 = sem recorte', () => {
    const p = probe();
    const host = startFakeModule(p.module, { objects: [box('HP', 0, 0, 118, 12), box('T', 0, 0, 960, 14)] });
    const hp = createBar(p.ctx().obj('HP'));
    expect(host.state('HP').clip).toBeNull();
    hp.set(0.25);
    expect(host.state('HP').clip).toEqual({ right: 0.75 });
    hp.set(2);
    expect(hp.value).toBe(1);
    expect(host.state('HP').clip).toBeNull();
    const t = createBar(p.ctx().obj('T'), { anchor: 'right' });
    t.set(0.5);
    expect(host.state('T').clip).toEqual({ left: 0.5 });
  });

  it('createCounter só escreve quando muda; countdownText', () => {
    const p = probe();
    const host = startFakeModule(p.module, { objects: [box('Pontos', 0, 0), box('Timer', 0, 0)] });
    const c = createCounter(p.ctx().obj('Pontos'));
    c.set(3);
    expect(host.state('Pontos').text).toBe('3');
    const cd = new Countdown(90);
    const upd = countdownText(p.ctx().obj('Timer'), cd);
    expect(host.state('Timer').text).toBe('90s');
    cd.update(1.2);
    upd();
    expect(host.state('Timer').text).toBe('89s');
  });

  it('createFlash aparece e some no relógio do jogo; novo show reinicia', () => {
    const p = probe();
    const host = startFakeModule(p.module, { objects: [box('Aviso', 0, 0, 300, 30, { hidden: true })] });
    const f = createFlash(p.ctx(), p.ctx().obj('Aviso'), 1);
    f.show('Aviso de teste');
    expect(host.state('Aviso')).toMatchObject({ visible: true, text: 'Aviso de teste' });
    host.advance(0.6);
    f.show();
    host.advance(0.6);
    expect(host.state('Aviso').visible).toBe(true);
    host.advance(0.5);
    expect(host.state('Aviso').visible).toBe(false);
  });
});
