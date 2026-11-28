// @vitest-environment happy-dom
/**
 * F5 (P02) — modo leitura em RETRATO: com o celular em pé, um slide de fala mostra o palco em cima e a fala grande
 * embaixo (folha), sem pausar nem pedir para girar; as caixas de fala (e as vagas do layout) somem do palco (o texto não
 * aparece duas vezes); a folha segue a MESMA máquina de escrever (letras ocultas enquanto o palco escreve; o 1º toque
 * na folha completa, o 2º avança); os outros slides (escolha) continuam pedindo para girar (pausa).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Game } from '@vnbobo/runtime';
import { boot, destroyApps, until } from './support/boot.ts';
import { synthChapter } from './support/vn.ts';

const realMatchMedia = window.matchMedia;

afterEach(() => {
  destroyApps();
  window.matchMedia = realMatchMedia;
});

/** O aparelho "em pé" (retrato, toque) — a consulta do aviso "Gire o celular". */
function standUp(): void {
  window.matchMedia = ((q: string) => ({
    matches: /portrait|coarse/.test(q),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const sheetText = (root: HTMLElement): string =>
  [...root.querySelectorAll('.nvp-read-text')].map((p) => p.textContent ?? '').join('|');

describe('modo leitura em retrato', () => {
  it('fala com layout: folha com nome e texto, vagas fora do palco, sem pausar; segue a máquina de escrever', async () => {
    standUp();
    const s = synthChapter({ lines: 3, choiceAfter: [2], text: (i) => `Fala ${i} lida em pé, com calma.` });
    const { app, root } = await boot('?slide=c.s1', { files: s.files, deps: { touch: () => true, modules: [] } });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s1');
    await until(() => app.hooks.vn?.()?.reading.active === true);
    expect(root.classList.contains('nvp-reading')).toBe(true);
    expect(g.paused).toBe(false);
    expect(sheetText(root)).toBe('Fala 1 lida em pé, com calma.');
    expect(root.querySelector('.nvp-read-name')?.textContent).toBe('Beto');
    // as vagas (caixa, texto, nome, ▶…) somem do PALCO: o texto não aparece duas vezes
    const dialogue = root.querySelector<HTMLElement>('.nvp-host [data-nv-id="layout:fala/2"]');
    expect(dialogue?.classList.contains('nvp-readhide')).toBe(true);
    expect(root.querySelector('.nvp-host [data-nv-id="layout:fala/3"]')?.classList.contains('nvp-readhide')).toBe(true);
    // a folha segue a máquina de escrever: no começo, letras ocultas como no palco
    const letters = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.nvp-read-ch')];
    const stageLetters = (): HTMLElement[] => [...(dialogue?.querySelectorAll<HTMLElement>('.nv-ch') ?? [])];
    await new Promise((r) => setTimeout(r, 60));
    expect(letters().length).toBe(stageLetters().length);
    const hiddenSheet = letters().filter((l) => l.style.visibility === 'hidden' || l.style.opacity === '0').length;
    expect(hiddenSheet).toBeGreaterThan(0);
    // 1º toque NA FOLHA completa (não avança)
    root.querySelector<HTMLElement>('.nvp-readsheet')?.click();
    await until(() => letters().every((l) => l.style.visibility !== 'hidden' && l.style.opacity !== '0'), 3000);
    expect(app.hooks.slide()).toBe('c.s1');
    // 2º toque avança
    root.querySelector<HTMLElement>('.nvp-readsheet')?.click();
    await until(() => app.hooks.slide() === s.lineIds[1]);
    await until(() => sheetText(root) === 'Fala 2 lida em pé, com calma.');
    expect(root.querySelector('.nvp-read-name')?.textContent).toBe('Ana');
    // o slide seguinte é de ESCOLHA: sem folha, pede para girar (pausa)
    g.advance();
    g.advance();
    await until(() => app.hooks.slide() === s.choices[0]);
    await until(() => app.hooks.vn?.()?.reading.active === false);
    expect(root.classList.contains('nvp-reading')).toBe(false);
    await until(() => g.paused === true);
  });

  it('Fala v0 (jogos importados): a caixa e a etiqueta (`text.role`) viram a folha', async () => {
    standUp();
    const s = synthChapter({ lines: 2, mode: 'v0', text: () => 'Uma fala da caixa importada.' });
    const { app, root } = await boot('?slide=c.s1', { files: s.files, deps: { touch: () => true, modules: [] } });
    await until(() => app.hooks.vn?.()?.reading.active === true);
    expect(sheetText(root)).toBe('Uma fala da caixa importada.');
    expect(root.querySelector('.nvp-read-name')?.textContent).toBe('Beto');
    expect(root.querySelector('.nvp-host [data-nv-id="c.s1/20"]')?.classList.contains('nvp-readhide')).toBe(true);
    expect(root.querySelector('.nvp-host [data-nv-id="c.s1/21"]')?.classList.contains('nvp-readhide')).toBe(true);
    expect(app.hooks.game?.()?.paused).toBe(false);
  });

  it('entrar de novo no MESMO slide (goto para si mesmo) refaz a folha: as caixas da visão NOVA somem do palco', async () => {
    standUp();
    for (const mode of ['layout', 'v0'] as const) {
      const s = synthChapter({ lines: 2, mode, text: () => 'Fala que entra de novo.' });
      const { app, root } = await boot('?slide=c.s1', { files: s.files, deps: { touch: () => true, modules: [] } });
      const g = app.hooks.game?.() as Game;
      await until(() => app.hooks.vn?.()?.reading.active === true);
      const ids = mode === 'layout' ? ['layout:fala/2', 'layout:fala/3'] : ['c.s1/20', 'c.s1/21'];
      const shownOnStage = (): string[] => ids.filter((id) => !g.view?.get(id)?.el.classList.contains('nvp-readhide'));
      expect(shownOnStage()).toEqual([]);
      const before = g.view;
      await app.hooks.goto('c.s1');
      await until(() => g.view !== before && app.hooks.slide() === 'c.s1');
      await until(() => shownOnStage().length === 0, 3000);
      expect(shownOnStage(), mode).toEqual([]);
      expect(sheetText(root)).toBe('Fala que entra de novo.');
      expect(root.querySelectorAll('.nvp-readsheet')).toHaveLength(1);
      destroyApps();
    }
  });

  it('CSS: "Gire o celular" não cobre o modo leitura; a vaga some com opacity !important', () => {
    const css = readFileSync(resolve(import.meta.dirname, '..', 'src', 'style.css'), 'utf8');
    expect(css).toMatch(/\.nvp-root\.nvp-landscape\.nvp-ingame:not\(\.nvp-reading\)::after/);
    expect(css).toMatch(/\.nvp-reading \.nvp-readhide \{\s*opacity: 0 !important;/);
    expect(css).toMatch(/--nvp-read-size: 19px/);
  });
});
