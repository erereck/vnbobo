// @vitest-environment happy-dom
/**
 * Controles de toque dos minigames (G7 — `src/controls.ts`): disposições `row`/`split`/`dpad`,
 * MULTITOQUE por ponteiro (cada botão com o seu dedo; a mesma ação em dois dedos só solta no último),
 * direcional de 8 direções com deslizar entre braços, soltar tudo (pausa) e alvos ≥ 44/56 px no CSS.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DPAD_DEAD_ZONE, createTouchControls, dpadDirections } from '../src/controls.ts';
import { pointer } from './support/boot.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

function make(layout: 'row' | 'split' | 'dpad', actions: [string, string][]) {
  const log: string[] = [];
  const tc = createTouchControls(document, {
    actions,
    layout,
    press: (a, d) => log.push(`${a}:${d ? 'down' : 'up'}`),
  });
  document.body.appendChild(tc.el);
  const btn = (a: string): HTMLElement => tc.el.querySelector(`[data-nv-action="touch-${a}"]`) as HTMLElement;
  return { tc, log, btn };
}

describe('direcional: direções pelo ponto do dedo', () => {
  it('zona morta no centro; 4 direções nos braços; diagonais entre eles', () => {
    const r = 84;
    expect(dpadDirections(0, 0, r)).toEqual([]);
    expect(dpadDirections(r * DPAD_DEAD_ZONE * 0.9, 0, r)).toEqual([]);
    expect(dpadDirections(0, -60, r)).toEqual(['up']);
    expect(dpadDirections(0, 60, r)).toEqual(['down']);
    expect(dpadDirections(-60, 5, r)).toEqual(['left']);
    expect(dpadDirections(60, -5, r)).toEqual(['right']);
    expect(dpadDirections(50, -50, r).sort()).toEqual(['right', 'up']);
    expect(dpadDirections(-40, 45, r).sort()).toEqual(['down', 'left']);
    // perto do eixo (22° do vertical): só vertical
    expect(dpadDirections(Math.tan((20 * Math.PI) / 180) * 60, -60, r)).toEqual(['up']);
  });
});

describe('disposições', () => {
  it('split: movimento à esquerda (↑ em cima de ↓), Fogo à direita; row: tudo numa fileira', () => {
    const { tc } = make('split', [
      ['up', '↑'],
      ['down', '↓'],
      ['confirm', 'Fogo'],
    ]);
    const left = tc.el.querySelector('.nvp-ctl-left') as HTMLElement;
    const right = tc.el.querySelector('.nvp-ctl-right') as HTMLElement;
    expect([...left.querySelectorAll('.nvp-ctl')].map((b) => b.textContent)).toEqual(['↑', '↓']);
    expect(left.querySelector('.nvp-ctl-col')).not.toBeNull();
    expect([...right.querySelectorAll('.nvp-ctl')].map((b) => b.textContent)).toEqual(['Fogo']);
    expect(tc.el.classList.contains('nvp-controls-split')).toBe(true);
    const row = make('row', [
      ['up', '↑'],
      ['confirm', 'Fogo'],
    ]);
    expect(row.tc.el.querySelector('.nvp-ctl-left')).toBeNull();
    expect(row.tc.el.querySelectorAll('.nvp-ctl-right .nvp-ctl').length).toBe(2);
  });

  it('dpad: cruz com os 4 braços (o que o módulo não pediu fica apagado) + ações à direita', () => {
    const { tc } = make('dpad', [
      ['up', '↑'],
      ['down', '↓'],
      ['left', '←'],
      ['confirm', 'OK'],
    ]);
    const pad = tc.el.querySelector('.nvp-ctl-left .nvp-dpad') as HTMLElement;
    expect(pad).not.toBeNull();
    expect(pad.querySelectorAll('.nvp-dpad-arm').length).toBe(4);
    expect(pad.querySelector('.nvp-dpad-right')?.classList.contains('nvp-dpad-off')).toBe(true);
    expect(tc.el.querySelector('.nvp-ctl-right [data-nv-action="touch-confirm"]')?.textContent).toBe('OK');
  });

  it('CSS: botão ≥ 44 px (64 px nos redondos), braço do direcional ≥ 56 px; contêiner não pega toque', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/style.css'), 'utf8');
    const v = (name: string): number => Number(new RegExp(`${name}:\\s*(\\d+)px`).exec(css)?.[1]);
    expect(v('--nvp-ctl-size')).toBeGreaterThanOrEqual(44);
    expect(v('--nvp-dpad-arm')).toBeGreaterThanOrEqual(56);
    expect(css).toMatch(/\.nvp-controls\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.nvp-ctl\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.nvp-ctl\s*\{[^}]*min-width:\s*56px/);
    expect(css).toMatch(/\.nvp-root\.nvp-paused \.nvp-controls\s*\{[^}]*display:\s*none/);
  });
});

describe('multitoque', () => {
  it('segurar ↑ (dedo 1) e tocar Fogo (dedo 2): duas ações independentes', () => {
    const { tc, log, btn } = make('split', [
      ['up', '↑'],
      ['down', '↓'],
      ['confirm', 'Fogo'],
    ]);
    pointer(btn('up'), 'pointerdown', 1);
    pointer(btn('confirm'), 'pointerdown', 2);
    expect(tc.held().sort()).toEqual(['confirm', 'up']);
    pointer(btn('confirm'), 'pointerup', 2);
    expect(tc.held()).toEqual(['up']);
    pointer(btn('confirm'), 'pointerdown', 3);
    pointer(btn('confirm'), 'pointerup', 3);
    pointer(btn('up'), 'pointerup', 1);
    expect(log).toEqual(['up:down', 'confirm:down', 'confirm:up', 'confirm:down', 'confirm:up', 'up:up']);
    expect(tc.held()).toEqual([]);
    // visual de segurado
    pointer(btn('down'), 'pointerdown', 4);
    expect(btn('down').classList.contains('nvp-ctl-on')).toBe(true);
    pointer(btn('down'), 'pointercancel', 4);
    expect(btn('down').classList.contains('nvp-ctl-on')).toBe(false);
  });

  it('a mesma ação em dois dedos só solta quando o último sai; o toque não sobe para o palco', () => {
    const { tc, log, btn } = make('row', [['confirm', 'Fogo']]);
    let reachedParent = 0;
    document.body.addEventListener('pointerdown', () => reachedParent++);
    pointer(btn('confirm'), 'pointerdown', 1);
    pointer(btn('confirm'), 'pointerdown', 2);
    pointer(btn('confirm'), 'pointerup', 1);
    expect(tc.held()).toEqual(['confirm']);
    pointer(btn('confirm'), 'pointerup', 2);
    expect(log).toEqual(['confirm:down', 'confirm:up']);
    expect(reachedParent).toBe(0);
  });

  it('direcional: deslizar de ↑ para → troca a ação sem soltar o dedo; diagonal segura as duas', () => {
    const { tc, log } = make('dpad', [
      ['up', '↑'],
      ['down', '↓'],
      ['left', '←'],
      ['right', '→'],
      ['confirm', 'OK'],
    ]);
    const pad = tc.el.querySelector('.nvp-dpad') as HTMLElement;
    pad.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 168, height: 168, right: 168, bottom: 168, x: 0, y: 0 }) as DOMRect;
    pointer(pad, 'pointerdown', 7, 84, 84); // centro: nada
    expect(tc.held()).toEqual([]);
    pointer(pad, 'pointermove', 7, 84, 20); // braço de cima
    expect(tc.held()).toEqual(['up']);
    pointer(pad, 'pointermove', 7, 150, 84); // braço da direita
    expect(tc.held()).toEqual(['right']);
    pointer(pad, 'pointermove', 7, 140, 30); // diagonal
    expect(tc.held().sort()).toEqual(['right', 'up']);
    // outro dedo no OK ao mesmo tempo
    pointer(tc.el.querySelector('[data-nv-action="touch-confirm"]') as HTMLElement, 'pointerdown', 8);
    expect(tc.held().sort()).toEqual(['confirm', 'right', 'up']);
    pointer(pad, 'pointerup', 7, 140, 30);
    expect(tc.held()).toEqual(['confirm']);
    expect(log.slice(0, 3)).toEqual(['up:down', 'right:down', 'up:up']);
  });

  it('releaseAll (pausa) solta cada ação segurada uma vez; destroy tira do DOM', () => {
    const { tc, log, btn } = make('split', [
      ['up', '↑'],
      ['confirm', 'Fogo'],
    ]);
    pointer(btn('up'), 'pointerdown', 1);
    pointer(btn('confirm'), 'pointerdown', 2);
    tc.releaseAll();
    expect(tc.held()).toEqual([]);
    expect(log.filter((l) => l.endsWith(':up')).sort()).toEqual(['confirm:up', 'up:up']);
    // o dedo que sai depois não solta de novo
    pointer(btn('up'), 'pointerup', 1);
    expect(log.filter((l) => l === 'up:up').length).toBe(1);
    tc.destroy();
    expect(tc.el.isConnected).toBe(false);
  });
});
