// @vitest-environment happy-dom
/**
 * CONFORMIDADE: o mesmo módulo-sonda, com o mesmo roteiro de entrada, dá o MESMO rastro no hospedeiro
 * do navegador (`runtime/src/dom/module-host.ts` sobre um slide montado pelo `@vnbobo/render`) e no
 * hospedeiro falso (`@vnbobo/modules/testing`). É o que deixa as tarefas G1–G6 confiarem nos testes sem
 * DOM. Dono: arquiteto dos minigames (é dono também do hospedeiro do navegador — PLANO_F2 §3). Slide
 * sintético.
 */
import type { JsonValue, Slide } from '@vnbobo/format';
import { renderSlide } from '@vnbobo/render';
import {
  createInputState,
  createRng,
  type GameModule,
  type InputFrame,
  type ModuleContext,
  type ObjectApi,
} from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import { startModule } from '../../runtime/src/dom/module-host.ts';
import { defineGame } from '../src/index.ts';
import { startFakeModule } from '../src/testing/index.ts';

const shape = (id: string, name: string, x: number, y: number, w: number, h: number, extra: object = {}) => ({
  id,
  name,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#336699' },
  ...extra,
});

const SLIDE = {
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
      children: [shape('demo.s1/2', 'Saida', 40, 96, 7, 4), shape('demo.s1/3', 'Base', 0, 0, 178, 121)],
    },
    shape('demo.s1/4', 'Vó1', -80, 40, 49, 70, { hidden: true, rot: 16 }),
    {
      id: 'demo.s1/5',
      name: 'Cano',
      kind: 'group',
      x: 900,
      y: -20,
      w: 54,
      h: 962,
      children: [shape('demo.s1/6', '$1', 0, 0, 54, 411), shape('demo.s1/7', 'Coin', 18, 463, 26, 29)],
    },
    shape('demo.s1/8', 'Alvo', 100, 100, 100, 100),
    shape('demo.s1/9', '!', 0, 300, 50, 50),
    shape('demo.s1/10', '!', 60, 300, 50, 50),
    shape('demo.s1/11', 'Placar', 10, 10, 60, 20, {
      text: {
        insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
        anchor: 'ctr',
        wrap: true,
        autofit: 'none',
        paragraphs: [{ align: 'ctr', runs: [{ text: '0', font: 'Arial', size: 14, color: '#FFFFFF' }] }],
      },
    }),
  ],
} as unknown as Slide;

const round = (v: number): number => Math.round(v * 1e4) / 1e4;
const rect = (o: ObjectApi): number[] => {
  const b = o.bounds();
  return [b.x, b.y, b.w, b.h].map(round);
};

/** Sonda: em cada quadro faz uma coisa e anota o que vê. */
function probe(trace: unknown[]): GameModule {
  return defineGame({
    id: 'probe',
    create(ctx: ModuleContext) {
      let frame = 0;
      let clone: ObjectApi | null = null;
      let cano: ObjectApi | null = null;
      ctx.after(0.05, () => trace.push(['after', round(ctx.elapsed())]));
      const ev = ctx.every(0.1, () => trace.push(['every', round(ctx.elapsed())]));
      ctx.after(0.25, () => ev.cancel());
      trace.push([
        'enter',
        ctx.find('nada'),
        ctx.all('!').length,
        ctx
          .obj('Heli')
          .children()
          .map((c) => c.name),
      ]);
      trace.push(['saida', rect(ctx.obj('Heli').child('Saida') as ObjectApi), rect(ctx.obj('Vó1'))]);
      return {
        tick(dt) {
          frame++;
          const p = ctx.input.pointer();
          trace.push([
            'in',
            frame,
            round(dt),
            ctx.input.pressed('confirm'),
            ctx.input.held('confirm'),
            ctx.input.axis('vertical'),
            p ? [round(p.x), round(p.y), p.down, p.touch] : null,
            ctx.input.taps().length,
            ctx.input.tapped(ctx.obj('Alvo')),
          ]);
          if (frame === 1) {
            clone = ctx.obj('Vó1').clone({ tag: 'v', x: 100 });
            trace.push(['clone', clone.visible, rect(clone), ctx.tagged('v').length, ctx.all('Vó1').length]);
            clone.visible = true;
          }
          if (frame === 2 && clone) {
            clone.x += 50;
            clone.y = 120;
            trace.push(['move', rect(clone), ctx.overlaps(clone, ctx.obj('Alvo')), ctx.obj('Vó1').visible]);
          }
          if (frame === 3) {
            const tmpl = ctx.obj('Cano');
            tmpl.x = 880;
            cano = tmpl.clone({ tag: 'c' });
            cano.x = 500;
            const coin = cano.child('Coin') as ObjectApi;
            coin.visible = false;
            trace.push([
              'cano',
              rect(cano),
              rect(coin),
              coin.visible,
              (tmpl.child('Coin') as ObjectApi).visible,
              ctx.overlaps(coin, cano),
              cano.children().length,
            ]);
          }
          if (frame === 4) {
            const v = ctx.obj('Vó1');
            v.opacity = 0.3;
            v.rot = 10;
            v.brightness = 0.5;
            trace.push(['vis', v.opacity, v.rot, v.brightness, ctx.obj('Placar').text]);
            ctx.obj('Placar').text = '7';
            trace.push(['txt', ctx.obj('Placar').text, ctx.rand.int(1, 5), round(ctx.rand.float())]);
          }
          if (frame === 6 && cano) {
            cano.destroy();
            trace.push(['destroy', ctx.tagged('c').length, ctx.all('Cano').length]);
          }
          if (frame === 20) {
            trace.push(['elapsed', round(ctx.elapsed())]);
            ctx.go.end('fim');
          }
        },
        exit() {
          trace.push(['exit']);
        },
      };
    },
  });
}

/** Roteiro de entrada: antes do quadro N. */
type Push = (e: Parameters<ReturnType<typeof createInputState>['push']>[0]) => void;
function script(frame: number, push: Push): void {
  if (frame === 2) push({ type: 'action', action: 'confirm', down: true, t: 0 });
  if (frame === 3) push({ type: 'action', action: 'down', down: true, t: 0 });
  if (frame === 4) {
    push({ type: 'action', action: 'confirm', down: false, t: 0 });
    push({ type: 'action', action: 'down', down: false, t: 0 });
  }
  if (frame === 5) push({ type: 'pointer', sample: { x: 150, y: 150, down: true, touch: true }, t: 0 });
  if (frame === 6) {
    push({ type: 'pointer', sample: { x: 150, y: 150, down: false, touch: true }, t: 0 });
    push({ type: 'click', object: null, t: 0 });
  }
  if (frame === 8) {
    push({ type: 'pointer', sample: { x: 600, y: 20, down: false, touch: false }, t: 0 });
    push({ type: 'click', object: null, t: 0 });
  }
}

const DT = 1 / 60;
const FRAMES = 30;

function runReal(): unknown[] {
  const trace: unknown[] = [];
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = renderSlide(host, SLIDE, {
    project: { stage: { w: 960, h: 540 }, fonts: { substitutions: {} } },
    assets: { imageUrl: (r) => `/img/${r.asset}.png`, mediaUrl: (a) => `/media/${a}` },
    mode: 'player',
    document,
  });
  const input = createInputState();
  let frame: InputFrame | null = null;
  let now = 0;
  const rng = createRng('conformidade');
  const vars: Record<string, JsonValue> = {};
  const run = startModule({
    module: probe(trace),
    params: {},
    config: {},
    prefs: {},
    stage: { w: 960, h: 540 },
    view,
    rng: () => rng,
    input: () => frame,
    vars: { get: (n) => vars[n] ?? null, set: (n, v) => (vars[n] = v) },
    table: () => null,
    audio: { music: () => undefined, sfx: () => undefined },
    ui: { message: () => Promise.resolve(), prompt: () => Promise.resolve(null), toast: () => undefined },
    now: () => now,
    controls: () => undefined,
    log: () => undefined,
  });
  for (let f = 1; f <= FRAMES && !run.ended; f++) {
    script(f, (e) => input.push(e));
    now += DT * 1000;
    frame = input.frame();
    run.tick(DT);
  }
  view.dispose();
  host.remove();
  return trace;
}

function runFake(): unknown[] {
  const trace: unknown[] = [];
  const host = startFakeModule(probe(trace), { slide: SLIDE, seed: 'conformidade' });
  const push: Push = (e) => {
    if (e.type === 'action') (e.down ? host.press : host.release)(e.action);
    else if (e.type === 'pointer') host.pointer(e.sample.x, e.sample.y, e.sample.down, e.sample.touch);
    else if (e.type === 'click') host.click();
  };
  for (let f = 1; f <= FRAMES && !host.ended; f++) {
    script(f, push);
    host.frame(DT);
  }
  return trace;
}

describe('hospedeiro do navegador × hospedeiro falso', () => {
  it('mesmo rastro (objetos, clones e filhos, entrada e toques, timers, tempo, aparência, fim)', async () => {
    const real = runReal();
    const fake = runFake();
    expect(real.length).toBeGreaterThan(25);
    // depuração: NV_TRACE=<arquivo> grava o rastro do navegador
    const out = process.env['NV_TRACE'];
    if (out) (await import('node:fs')).writeFileSync(out, JSON.stringify(real));
    expect(fake).toEqual(real);
    expect(real.at(-1)).toEqual(['exit']);
  });
});
