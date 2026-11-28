/**
 * Hospedeiro FALSO (`@vnbobo/modules/testing`, dono: arquiteto dos minigames): ciclo de quadro, timers,
 * animações, clones, limpeza no fim, erros, caixas de um `Slide` (com grupo e rotação). A IGUALDADE
 * com o hospedeiro do navegador é conferida em `conformance.test.ts`.
 */
import type { Slide } from '@vnbobo/format';
import { defineModule, type ModuleContext } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import { specsFromSlide, startFakeModule } from '../src/testing/index.ts';

function capture() {
  let ctx: ModuleContext | null = null;
  const ticks: number[] = [];
  const module = defineModule({
    id: 't',
    onEnter(c) {
      ctx = c;
    },
    onTick(_c, dt) {
      ticks.push(dt);
    },
  });
  return { module, ticks, ctx: () => ctx as unknown as ModuleContext };
}

describe('quadro e relógio', () => {
  it('timers vencem ANTES do onTick do quadro; every repete; cancel; dt limitado a 0,1 s', () => {
    const order: string[] = [];
    const m = defineModule({
      id: 't',
      onEnter(c) {
        c.after(0.05, () => order.push(`after@${c.elapsed().toFixed(3)}`));
        const h = c.every(0.1, () => order.push(`every@${c.elapsed().toFixed(3)}`));
        c.after(0.35, () => h.cancel());
      },
      onTick(c) {
        if (c.elapsed() > 0.04 && c.elapsed() < 0.07) order.push('tick');
      },
    });
    const host = startFakeModule(m);
    host.advance(0.5, 1 / 60);
    expect(order[0]).toBe('after@0.050');
    expect(order[1]).toBe('tick');
    expect(order.filter((o) => o.startsWith('every')).length).toBe(3);
    const c = capture();
    const h2 = startFakeModule(c.module);
    h2.frame(5);
    expect(c.ticks).toEqual([0.1]);
    expect(h2.time).toBeCloseTo(0.1);
  });

  it('fadeOut/moveTo no relógio do falso; completam quando o módulo termina', async () => {
    const c = capture();
    const host = startFakeModule(c.module, { objects: [{ name: 'E', x: 0, y: 0, w: 10, h: 10 }] });
    const e = c.ctx().obj('E');
    let done = 0;
    void e.fadeOut(1).then(() => done++);
    void e.moveTo({ x: 100, y: 50 }, 1).then(() => done++);
    host.advance(0.5);
    expect(e.opacity).toBeCloseTo(0.5, 1);
    expect(e.x).toBeCloseTo(50, 0);
    host.advance(0.6);
    await Promise.resolve();
    expect(done).toBe(2);
    void e.moveTo({ x: 0, y: 0 }, 9).then(() => done++);
    c.ctx().go.win();
    await Promise.resolve();
    expect(done).toBe(3);
  });
});

describe('entrada', () => {
  it('pressed só no quadro seguinte ao aperto; held até soltar; tapAction = pressed e released juntos', () => {
    const seen: string[] = [];
    const m = defineModule({
      id: 't',
      onTick(c) {
        seen.push(`${c.input.pressed('confirm')}/${c.input.held('confirm')}/${c.input.axis('vertical')}`);
      },
    });
    const host = startFakeModule(m);
    host.press('confirm');
    host.press('down');
    host.frame();
    host.frame();
    host.release('confirm');
    host.release('down');
    host.frame();
    host.tapAction('confirm');
    host.frame();
    expect(seen).toEqual(['true/true/1', 'false/true/1', 'false/false/0', 'true/false/0']);
  });

  it('tap = ponteiro desce/sobe + click; tapped usa a caixa ATUAL; tapObject toca no centro', () => {
    const hits: boolean[] = [];
    const m = defineModule({
      id: 't',
      onTick(c) {
        if (c.input.taps().length) hits.push(c.input.tapped(c.obj('A')));
      },
    });
    const host = startFakeModule(m, { objects: [{ name: 'A', x: 0, y: 0, w: 10, h: 10 }] });
    host.tapObject('A', true);
    host.frame();
    host.ctx.obj('A').x = 500;
    host.tap(5, 5);
    host.frame();
    expect(hits).toEqual([true, false]);
    expect(host.ctx.input.pointer()).toMatchObject({ x: 5, y: 5, down: false, touch: false });
  });
});

describe('objetos e clones', () => {
  const objects = [
    { name: 'Cano', x: 900, y: -20, w: 54, h: 962, children: [{ name: 'Coin', x: 918, y: 443, w: 26, h: 29 }] },
    { name: 'Dup', x: 0, y: 0, w: 5, h: 5 },
    { name: 'Dup', x: 10, y: 0, w: 5, h: 5, tags: ['t1'] },
  ];

  it('find/obj/all/tagged; clone nasce no molde; filho da cópia acompanha; clone de filho de cópia lança', () => {
    const c = capture();
    const host = startFakeModule(c.module, { objects });
    const ctx = c.ctx();
    expect(ctx.find('nada')).toBeNull();
    expect(() => ctx.obj('nada')).toThrow();
    expect(ctx.all('Dup').length).toBe(2);
    expect(ctx.all(/^C/).map((o) => o.name)).toEqual(['Cano', 'Coin']);
    expect(ctx.tagged('t1').length).toBe(1);
    const cano = ctx.obj('Cano');
    cano.x = 800;
    const copy = cano.clone({ tag: 'cano' });
    expect(copy.x).toBe(800);
    copy.x -= 100;
    const coin = copy.child('Coin');
    expect(coin?.bounds()).toEqual({ x: 718, y: 443, w: 26, h: 29 });
    coin!.visible = false;
    expect(ctx.obj('Coin').visible).toBe(true);
    expect(() => coin!.clone()).toThrow(/filho de cópia/);
    expect(host.clones('cano').length).toBe(1);
    expect(ctx.tagged('cano').length).toBe(1);
    expect(host.state(copy)).toMatchObject({ isClone: true, tag: 'cano', x: 700 });
    copy.text = 'x';
    expect(host.logs.some((l) => l.includes('texto de clone'))).toBe(true);
    copy.destroy();
    expect(host.clones()).toEqual([]);
    expect(() => host.state(copy)).toThrow(/desconhecido/);
  });

  it('fim: onExit uma vez, clones removidos, pose/filtro/recorte desfeitos (visível e texto ficam), controles tirados', () => {
    let exits = 0;
    let ctx: ModuleContext | null = null;
    const m = defineModule({
      id: 't',
      onEnter(c) {
        ctx = c;
        c.controls({ confirm: 'OK' });
      },
      onExit() {
        exits++;
      },
    });
    const host = startFakeModule(m, { objects });
    const c = ctx as unknown as ModuleContext;
    const d = c.obj('Dup');
    d.x = 300;
    d.brightness = 0.2;
    d.highlight('#007AE5');
    d.setClip({ right: 0.5 });
    d.visible = false;
    d.text = 'novo';
    c.obj('Cano').clone();
    expect(host.controls).not.toBeNull();
    c.go.end('fugiu');
    c.go.win();
    expect(host.outcome).toBe('fugiu');
    expect(exits).toBe(1);
    expect(host.clones()).toEqual([]);
    expect(host.state('Dup')).toMatchObject({
      x: 0,
      brightness: 1,
      highlight: null,
      clip: null,
      visible: false,
      text: 'novo',
    });
    expect(host.controls).toBeNull();
    host.frame();
    host.dispose();
    expect(exits).toBe(1);
  });

  it('dispose = slide saiu sem resultado', () => {
    const c = capture();
    const host = startFakeModule(c.module);
    host.dispose();
    expect(host.ended).toBe(true);
    expect(host.outcome).toBeNull();
  });
});

describe('erros', () => {
  it('strict (padrão): o erro sobe e fica em `errors`; não estrito: só registra', () => {
    const m = defineModule({
      id: 't',
      onTick() {
        throw new Error('quebrou');
      },
    });
    const a = startFakeModule(m);
    expect(() => a.frame()).toThrow('quebrou');
    expect(a.errors).toEqual(['onTick: quebrou']);
    const b = startFakeModule(m, { strict: false });
    b.advance(0.1);
    expect(b.errors.length).toBe(6);
  });
});

describe('interface, variáveis, tabelas, áudio', () => {
  it('vars/table/ui/audio/prompt', async () => {
    const c = capture();
    const host = startFakeModule(c.module, {
      vars: { money: 10 },
      tables: { loja: [{ name: 'A', price: 5 }] },
      promptAnswers: ['1234'],
      params: { enemy: 'X' },
      config: { speed: 2 },
    });
    const ctx = c.ctx();
    expect(ctx.vars.get('money')).toBe(10);
    expect(ctx.vars.get('nada')).toBeNull();
    ctx.vars.set('money', 3);
    expect(host.vars['money']).toBe(3);
    expect(ctx.table('loja')).toEqual([{ name: 'A', price: 5 }]);
    expect(ctx.table('x')).toBeNull();
    expect(ctx.params['enemy']).toBe('X');
    expect(ctx.config['speed']).toBe(2);
    ctx.ui.toast('t');
    await ctx.ui.message('m');
    expect(await ctx.ui.prompt('senha')).toBe('1234');
    expect(await ctx.ui.prompt('de novo')).toBeNull();
    ctx.audio.music('Faixa');
    ctx.audio.music(null);
    ctx.audio.sfx('abc');
    expect([host.toasts, host.messages, host.music, host.sfx]).toEqual([['t'], ['m'], ['Faixa', null], ['abc']]);
  });
});

describe('specsFromSlide', () => {
  it('caixas no palco pela cadeia de grupos (com rotação: caixa envolvente), oculto, texto e tags', () => {
    const slide = {
      id: 'demo.s1',
      hidden: false,
      background: { type: 'solid', color: '#000000' },
      advance: { onClick: false },
      objects: [
        {
          id: 'demo.s1/1',
          name: 'Heli',
          kind: 'group',
          x: 700,
          y: 200,
          w: 178,
          h: 121,
          children: [
            {
              id: 'demo.s1/2',
              name: 'Saida',
              kind: 'shape',
              x: 40,
              y: 96,
              w: 7,
              h: 4,
              geometry: { preset: 'rect' },
              tags: ['boca'],
            },
          ],
        },
        {
          id: 'demo.s1/3',
          name: 'Placar',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 100,
          h: 20,
          rot: 90,
          hidden: true,
          geometry: { preset: 'rect' },
          text: { paragraphs: [{ runs: [{ text: '90' }, { text: 's' }] }] },
        },
      ],
    } as unknown as Slide;
    const specs = specsFromSlide(slide);
    expect(specs[0]?.children?.[0]).toMatchObject({ id: 'demo.s1/2', x: 740, y: 296, w: 7, h: 4, tags: ['boca'] });
    const r = specs[1] as { x: number; y: number; w: number; h: number };
    expect(specs[1]).toMatchObject({ hidden: true, text: '90s' });
    expect([r.x, r.y, r.w, r.h].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([40, -40, 20, 100]);
    const c = capture();
    startFakeModule(c.module, { slide });
    expect(c.ctx().obj('Saida').bounds()).toEqual({ x: 740, y: 296, w: 7, h: 4 });
  });
});
