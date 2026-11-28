// @vitest-environment happy-dom
/**
 * F5 (P02) — "pular só o lido": a regra pura (`readerCanSkip`) e o ⏩ do menu rápido / o Ctrl segurado num capítulo
 * SINTÉTICO de 100 falas com as 50 primeiras lidas (perfil com `seen`): o pular para na 51ª e nunca passa por escolha,
 * desafio (cartão) nem campo de texto; o ⏩ se desliga sozinho onde o pular parou; "pular tudo" (`skipUnread`) passa
 * pela 51ª. Relógio do jogo acelerado (`warpScheduler`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryBackend, createSaveStore, type Game } from '@vnbobo/runtime';
import { readerCanSkip } from '../src/vnreader.ts';
import type { PlayerApp } from '../src/app.ts';
import { boot, click, destroyApps, until } from './support/boot.ts';
import { synthChapter, warpScheduler, type Synth } from './support/vn.ts';

afterEach(() => destroyApps());

describe('regra pura do pular', () => {
  it('só o lido; nunca campo de texto; "pular tudo" passa pelo não lido', () => {
    expect(readerCanSkip({ seenBefore: true, hasTextInput: false }, {})).toBe(true);
    expect(readerCanSkip({ seenBefore: false, hasTextInput: false }, {})).toBe(false);
    expect(readerCanSkip({ seenBefore: true, hasTextInput: true }, {})).toBe(false);
    expect(readerCanSkip({ seenBefore: false, hasTextInput: false }, { skipUnread: true })).toBe(true);
    expect(readerCanSkip({ seenBefore: false, hasTextInput: true }, { skipUnread: true })).toBe(false);
  });
});

/** Capítulo de 100 falas: escolha depois da 20ª, desafio depois da 35ª, campo de texto depois da 42ª. */
function chapter(): Synth {
  return synthChapter({
    lines: 100,
    choiceAfter: [20],
    challengeAfter: [35],
    inputAfter: [42],
    text: (i) => `Fala ${i}.`,
  });
}

/** Perfil com as 50 primeiras falas (e o que vem entre elas) LIDAS. */
async function seenBackend(s: Synth, upTo: string) {
  const backend = createMemoryBackend();
  const store = createSaveStore(s.project.id, backend);
  const profile = await store.profile();
  profile.seen = s.order.slice(0, s.order.indexOf(upTo) + 1);
  await store.saveProfile(profile);
  return backend;
}

/** Liga o ⏩ pelo menu rápido e espera o pular parar (o ⏩ se desliga sozinho). */
async function skipUntilStop(app: PlayerApp, root: HTMLElement): Promise<{ slide: string; reason: string }> {
  await until(() => app.hooks.vn?.()?.quick?.visible === true, 5000);
  click(root, 'quick-menu');
  click(root, 'quick-skip');
  expect(app.hooks.vn?.()?.skip).toBe(true);
  await until(() => app.hooks.vn?.()?.skip === false, 30_000);
  const stop = app.hooks.vn?.()?.lastStop;
  return { slide: app.hooks.slide() ?? '', reason: stop?.reason ?? '' };
}

describe('pular só o lido no jogo (100 falas, 50 lidas)', () => {
  it('⏩: para na escolha, no desafio, no campo de texto e na 51ª fala (a 1ª não lida) — nunca passa por eles', async () => {
    const s = chapter();
    const line50 = s.lineIds[49] as string;
    const line51 = s.lineIds[50] as string;
    const backend = await seenBackend(s, line50);
    const { app, root } = await boot('?slide=c.s1', {
      files: s.files,
      backend,
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    const game = app.hooks.game?.() as Game;
    const visited: string[] = [];
    game.on((e) => {
      if (e.type === 'slide') visited.push(e.slide);
    });
    await until(() => app.hooks.slide() === 'c.s1');
    // 1. escolha
    const choice = s.choices[0] as string;
    expect(await skipUntilStop(app, root)).toEqual({ slide: choice, reason: 'escolha' });
    await new Promise((r) => setTimeout(r, 200));
    expect(app.hooks.slide()).toBe(choice);
    expect(app.hooks.vn?.()?.quick?.visible).toBe(true); // o menu continua à vista no slide de escolha
    game.input({ type: 'click', object: `${choice}/2`, t: performance.now() });
    await until(() => app.hooks.slide() === s.lineIds[20]);
    // 2. desafio (cartão "Vencer / Perder / Pular": o minigame não está registrado)
    const challenge = s.challenges[0] as string;
    expect(await skipUntilStop(app, root)).toEqual({ slide: challenge, reason: 'minigame' });
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    click(root, 'win');
    await until(() => app.hooks.slide() === s.lineIds[35]);
    // 3. campo de texto (o gancho `canSkip` recusa: `hasTextInput`)
    const input = s.inputs[0] as string;
    expect(await skipUntilStop(app, root)).toEqual({ slide: input, reason: 'campo de texto' });
    game.tap();
    game.tap();
    await until(() => app.hooks.slide() === s.lineIds[42]);
    // 4. a 1ª fala NÃO lida
    expect(await skipUntilStop(app, root)).toEqual({ slide: line51, reason: 'não lido' });
    await new Promise((r) => setTimeout(r, 300));
    expect(app.hooks.slide()).toBe(line51);
    // nunca passou por escolha/desafio/campo sem o jogador: depois de cada um vem a fala seguinte, por toque/escolha
    for (const sp of [choice, challenge, input]) expect(visited.filter((v) => v === sp).length).toBe(1);
    expect(visited).not.toContain(s.lineIds[51]);
  }, 60_000);

  it('Ctrl segurado (a ação `skip` do runtime) segue a mesma regra e avisa uma vez; "pular tudo" passa pela 51ª', async () => {
    const s = synthChapter({ lines: 60, text: (i) => `Fala ${i}.` });
    const line50 = s.lineIds[49] as string;
    const backend = await seenBackend(s, line50);
    const { app, root } = await boot(`?slide=${s.lineIds[44]}`, {
      files: s.files,
      backend,
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    const game = app.hooks.game?.() as Game;
    const toasts: string[] = [];
    new MutationObserver(() => {
      for (const t of root.querySelectorAll('.nvp-toast')) {
        const text = t.textContent ?? '';
        if (!t.hasAttribute('data-seen')) {
          t.setAttribute('data-seen', '');
          toasts.push(text);
        }
      }
    }).observe(root, { childList: true, subtree: true });
    await until(() => app.hooks.slide() === s.lineIds[44]);
    game.input({ type: 'action', action: 'skip', down: true, t: performance.now() });
    await until(() => app.hooks.slide() === s.lineIds[50], 15_000);
    await new Promise((r) => setTimeout(r, 400));
    expect(app.hooks.slide()).toBe(s.lineIds[50]);
    game.input({ type: 'action', action: 'skip', down: false, t: performance.now() });
    // o Ctrl recusado por "não lido" avisa (o mesmo aviso do ⏩) — UMA vez por sessão, mesmo com o Ctrl de novo
    expect(toasts.filter((t) => t.startsWith('Pular passa só pelo que você já leu'))).toHaveLength(1);
    game.input({ type: 'action', action: 'skip', down: true, t: performance.now() });
    await new Promise((r) => setTimeout(r, 300));
    game.input({ type: 'action', action: 'skip', down: false, t: performance.now() });
    expect(app.hooks.slide()).toBe(s.lineIds[50]);
    expect(toasts.filter((t) => t.startsWith('Pular passa só pelo que você já leu'))).toHaveLength(1);
    // "pular tudo"
    const prefs = (app as unknown as { profile: { prefs: { skipUnread?: boolean } } }).profile.prefs;
    prefs.skipUnread = true;
    game.input({ type: 'action', action: 'skip', down: true, t: performance.now() });
    await until(() => app.hooks.slide() === s.lineIds[55], 15_000);
    game.input({ type: 'action', action: 'skip', down: false, t: performance.now() });
  }, 40_000);

  it('o ⏩ não liga onde não há o que pular (escolha) e desliga na pausa', async () => {
    const s = synthChapter({ lines: 10, choiceAfter: [2], text: (i) => `Fala ${i}.` });
    const backend = await seenBackend(s, s.order[s.order.length - 1] as string);
    const { app, root } = await boot(`?slide=${s.choices[0]}`, {
      files: s.files,
      backend,
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    await until(() => app.hooks.slide() === s.choices[0]);
    await until(() => app.hooks.vn?.()?.quick?.visible === true);
    click(root, 'quick-menu');
    click(root, 'quick-skip');
    expect(app.hooks.vn?.()?.skip).toBe(false);
    expect(app.hooks.vn?.()?.lastStop?.reason).toBe('escolha');
    await app.hooks.goto(s.lineIds[4] as string);
    await until(() => app.hooks.slide() === s.lineIds[4]);
    click(root, 'quick-menu');
    click(root, 'quick-skip');
    expect(app.hooks.vn?.()?.skip).toBe(true);
    app.hooks.game?.()?.pause();
    expect(app.hooks.vn?.()?.skip).toBe(false);
  });
});
