// @vitest-environment happy-dom
/**
 * Depois da F8 — PE45 (trilha BOOT), sem navegador: com a pausa DESENHADA (`Chapter.pauseSlide`) aberta num slide de
 * fala, em pé o modo leitura NÃO liga por baixo (a folha olhava o slide de baixo e a pausa ficava espremida na faixa de
 * cima, com botões < 44 px): a classe `.nvp-reading` sai e o "Gire o celular" de sempre cobre a tela. Fechar a pausa em
 * pé volta ao modo leitura. Sem pausa: o modo leitura como antes (`portrait.test.ts` intocado). Jogo SINTÉTICO
 * (`support/vn.ts`). O Edge (800×360 → pausa → 360×800 → 800×360): `e2e-pe44-pe45.test.ts`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import type { Game } from '@vnbobo/runtime';
import { boot, destroyApps, until } from './support/boot.ts';
import { filesFor, synthChapter } from './support/vn.ts';

const realMatchMedia = window.matchMedia;
let standing = false;

afterEach(() => {
  destroyApps();
  window.matchMedia = realMatchMedia;
  standing = false;
});

/** O aparelho em pé (retrato, toque) enquanto `standing` — a consulta do aviso "Gire o celular". */
function mediaStub(): void {
  window.matchMedia = ((q: string) => ({
    get matches() {
      return /portrait/.test(q) ? standing : /coarse/.test(q);
    },
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

/** O capítulo sintético com uma pausa DESENHADA (slide oculto com um botão "Voltar" que retoma). */
function withDrawnPause(): Record<string, unknown> {
  const s = synthChapter({ lines: 3 });
  const project = s.project as Project;
  const section = s.section as SectionFile;
  const pause = {
    id: 'c.s90',
    hidden: true,
    kind: 'cutscene',
    background: { type: 'solid', color: '#101820' },
    advance: { onClick: false },
    objects: [
      {
        id: 'c.s90/1',
        name: 'Voltar',
        kind: 'shape',
        x: 330,
        y: 220,
        w: 300,
        h: 80,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#335577' },
        on: { click: [{ do: 'resume' }] },
        ui: true,
      },
    ],
    choices: { items: ['c.s90/1'] },
  } as unknown as Slide;
  section.slides.push(pause);
  const ch = project.chapters[0] as Project['chapters'][number] & { pauseSlide?: string };
  const sec = ch.sections[0] as { slides: string[]; hidden?: string[] };
  sec.slides.push('c.s90');
  sec.hidden = [...(sec.hidden ?? []), 'c.s90'];
  ch.pauseSlide = 'c.s90';
  return filesFor(project, { 'chapters/cap/main.json': section });
}

describe('PE45 — pausa desenhada aberta em pé', () => {
  it('o modo leitura sai com a pausa desenhada aberta e volta quando ela fecha em pé', async () => {
    mediaStub();
    standing = true;
    const { app, root } = await boot('?slide=c.s1', {
      files: withDrawnPause(),
      deps: { touch: () => true, modules: [] },
    });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s1');
    await until(() => app.hooks.vn?.()?.reading.active === true);
    expect(root.classList.contains('nvp-reading')).toBe(true);
    g.pause();
    await until(() => g.paused && g.view?.slide.id === 'c.s90');
    await until(() => !root.classList.contains('nvp-reading'));
    expect(app.hooks.vn?.()?.reading.active).toBe(false);
    expect(root.querySelector('.nvp-readsheet')).toBeNull();
    // o palco volta ao tamanho inteiro (a pausa não fica espremida na faixa de cima)
    expect((root.querySelector('.nvp-host') as HTMLElement).style.height).toBe('');
    // fecha a pausa ainda em pé (Voltar do Android): o slide de fala volta ao modo leitura, sem pausar de novo
    g.resume();
    await until(() => !g.paused);
    await until(() => app.hooks.vn?.()?.reading.active === true);
    await new Promise((r) => setTimeout(r, 30));
    expect(g.paused).toBe(false);
    expect(root.classList.contains('nvp-reading')).toBe(true);
  });

  it('pausa desenhada aberta DEITADO e o aparelho fica em pé: nada de modo leitura (o "Gire o celular" cobre)', async () => {
    mediaStub();
    standing = false;
    const { app, root } = await boot('?slide=c.s1', {
      files: withDrawnPause(),
      deps: { touch: () => true, modules: [] },
    });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s1');
    expect(root.classList.contains('nvp-reading')).toBe(false);
    g.pause();
    await until(() => g.paused && g.view?.slide.id === 'c.s90');
    standing = true;
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 60));
    expect(app.hooks.vn?.()?.reading.active).toBe(false);
    expect(root.classList.contains('nvp-reading')).toBe(false);
    expect(g.paused).toBe(true);
    // deitado de novo: a pausa como antes (mesmo slide por baixo)
    standing = false;
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 30));
    expect(g.view?.slide.id).toBe('c.s90');
    expect(app.hooks.slide()).toBe('c.s1');
  });
});
