// @vitest-environment happy-dom
/**
 * F5 (P02) — Auto: a espera pura (`autoWaitMs` = `autoDelayMs + letras × autoPerLetterMs`, letras = a unidade da
 * máquina de escrever) e no jogo, no relógio de VERDADE: depois do `lineComplete`, o Auto chama `Game.advance()` no
 * tempo configurado (±50 ms); não avança em escolha nem campo de texto; a pausa segura a espera; o 1º toque continua
 * completando a fala com o Auto ligado (DECISOES #8).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryBackend, createSaveStore, type Game } from '@vnbobo/runtime';
import { READER_CONFIG, autoWaitMs, letterCount } from '../src/vnreader.ts';
import { boot, click, destroyApps, until } from './support/boot.ts';
import { synthChapter } from './support/vn.ts';

afterEach(() => destroyApps());

describe('espera pura do Auto', () => {
  it('letras sem espaços (grafemas); padrão do leitor; preferências do jogador', () => {
    expect(letterCount('Oi, Beto!')).toBe(8);
    expect(letterCount('a b\nc')).toBe(3);
    expect(letterCount('👍🏽 ok')).toBe(3);
    expect(autoWaitMs(10, {})).toBe(READER_CONFIG.autoDelayMs + 10 * READER_CONFIG.autoPerLetterMs);
    expect(autoWaitMs(10, { autoDelayMs: 300, autoPerLetterMs: 5 })).toBe(350);
    expect(autoWaitMs(0, { autoDelayMs: 0 })).toBe(0);
  });
});

async function autoBackend(projectId: string, delay: number, per: number) {
  const backend = createMemoryBackend();
  const store = createSaveStore(projectId, backend);
  const profile = await store.profile();
  profile.prefs.autoDelayMs = delay;
  profile.prefs.autoPerLetterMs = per;
  await store.saveProfile(profile);
  return backend;
}

describe('Auto no jogo (relógio de verdade)', () => {
  it('avança no tempo configurado (±50 ms) depois da fala completa; para na escolha', async () => {
    const s = synthChapter({ lines: 6, choiceAfter: [4], text: (i) => `Fala número ${i} do Auto.` });
    const backend = await autoBackend(s.project.id, 250, 10);
    const { app, root } = await boot('?slide=c.s1', { files: s.files, backend, deps: { modules: [] } });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s1');
    await until(() => app.hooks.vn?.()?.quick?.visible === true);
    click(root, 'quick-menu');
    click(root, 'quick-auto');
    expect(app.hooks.vn?.()?.auto).toBe(true);
    await until(() => app.hooks.slide() === s.choices[0], 20_000);
    const log = app.hooks.vn?.()?.autoLog ?? [];
    expect(log.length).toBeGreaterThanOrEqual(4);
    for (const a of log) {
      expect(a.result).toBe('advanced');
      expect(a.waitMs).toBe(250 + letterCount(`Fala número ${s.lineIds.indexOf(a.slide) + 1} do Auto.`) * 10);
      expect(Math.abs(a.elapsedMs - a.waitMs)).toBeLessThanOrEqual(50);
    }
    // na escolha o Auto fica ligado e NÃO avança
    await new Promise((r) => setTimeout(r, 900));
    expect(app.hooks.slide()).toBe(s.choices[0]);
    expect(app.hooks.vn?.()?.auto).toBe(true);
    g.input({ type: 'click', object: `${s.choices[0]}/2`, t: performance.now() });
    await until(() => app.hooks.slide() === s.lineIds[4]);
    await until(() => app.hooks.slide() === s.lineIds[5], 5000);
  }, 40_000);

  it('a pausa segura a espera (recomeça inteira ao fechar); o 1º toque completa a fala com o Auto ligado', async () => {
    const s = synthChapter({
      lines: 4,
      text: () => 'Uma fala bem longa para a máquina de escrever ainda estar escrevendo.',
    });
    const backend = await autoBackend(s.project.id, 400, 0);
    const { app, root } = await boot('?slide=c.s1', { files: s.files, backend, deps: { modules: [] } });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s1');
    await until(() => app.hooks.vn?.()?.quick?.visible === true);
    click(root, 'quick-menu');
    click(root, 'quick-auto');
    // DECISOES #8: o toque durante a máquina de escrever COMPLETA (não avança), com o Auto ligado
    expect(g.advance()).toBe('completed');
    expect(app.hooks.slide()).toBe('c.s1');
    await new Promise((r) => setTimeout(r, 150));
    g.pause();
    await new Promise((r) => setTimeout(r, 600));
    expect(app.hooks.slide()).toBe('c.s1');
    g.resume();
    const t0 = performance.now();
    await until(() => app.hooks.slide() === s.lineIds[1], 5000);
    // a espera recomeçou inteira depois da pausa
    expect(performance.now() - t0).toBeGreaterThanOrEqual(350);
    expect(app.hooks.vn?.()?.autoLog.at(-1)?.result).toBe('advanced');
  }, 20_000);
});
