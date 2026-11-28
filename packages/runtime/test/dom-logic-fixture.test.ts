// @vitest-environment happy-dom
/**
 * L02 (F6) — a fixture SINTÉTICA `logic` do formato (`packages/format/fixtures/logic/`, L00) jogada pelo jogo do
 * navegador com a fonte de verdade (`createFetchSlideSource`, que VALIDA com `ENGINE_ACCEPT` — a guarda da F6 saiu
 * em `dom/source.ts`): HUD do capítulo com a barra de vida segmentada, mochila por `imageExpr`, QTE com a barra de
 * tempo por `slideTime()` e o temporizador, o hub com "Só deixar avançar quando…", "Mostrar na sequência só
 * quando…" e a Regra do Capítulo ("Vida ≤ 0 → Game over").
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertValidSectionFile, emptyPlayerProfile, type Project } from '@vnbobo/format';
import { createStage } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFetchSlideSource,
  createGame,
  createMemoryBackend,
  createSaveStore,
  type GameEvent,
} from '../src/index.ts';
import { ASSETS, fakeAudio, manualScheduler, until, type TestGame } from './dom-support.ts';

const DIR = join(import.meta.dirname, '..', '..', 'format', 'fixtures', 'logic');
const read = (f: string): unknown => JSON.parse(readFileSync(join(DIR, f), 'utf8'));

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function fixtureGame(): Promise<TestGame> {
  const project = read('project.json') as Project;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const stage = createStage(host, project);
  const storage = createSaveStore(project.id, createMemoryBackend());
  const audio = fakeAudio();
  const sched = manualScheduler();
  const messages: string[] = [];
  const source = createFetchSlideSource('/p/', project, {
    fetch: (url) => {
      const f = url.replace(/^\/p\//, '');
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(read(f)) });
    },
    retryDelaysMs: [],
  });
  const game = createGame({
    project,
    slides: source,
    stage,
    assets: ASSETS,
    storage,
    audio: audio.engine,
    profile: emptyPlayerProfile(project.id),
    seed: 'logic',
    scheduler: sched,
    skipTransitions: true,
    readyTimeoutMs: 200,
    attachInput: false,
    ui: {
      message: (text) => {
        messages.push(text);
        return Promise.resolve();
      },
      challenge: () => Promise.resolve('win'),
    },
  });
  const events: GameEvent[] = [];
  game.on((e) => events.push(e));
  const g: TestGame = {
    game,
    sched,
    stage,
    storage,
    audio,
    events,
    messages,
    host,
    source: source as unknown as TestGame['source'],
    dispose() {
      game.destroy();
      stage.destroy();
      host.remove();
    },
  };
  games.push(g);
  return g;
}

const hud = (g: TestGame) => g.host.querySelector<HTMLElement>('[data-nv-slide="jogo.s10"]');
const fraction = (root: ParentNode | null, id: string): number =>
  Number(root?.querySelector<HTMLElement>(`[data-nv-id="${id}"] .nv-meter-fill`)?.dataset['nvFraction'] ?? NaN);

describe('L02 — fixture `logic` no jogo (fonte que valida com `ENGINE_ACCEPT`)', { timeout: 30_000 }, () => {
  it('a guarda: com `{ f6: "refuse" }` o pedaço é RECUSADO com a mensagem da F6; o padrão (desde a L11) e o runtime aceitam', () => {
    expect(() => assertValidSectionFile(read('chapters/jogo/main.json'), { f6: 'refuse' })).toThrow(/lógica da F6/);
    expect(() => assertValidSectionFile(read('chapters/jogo/main.json'))).not.toThrow();
  });

  it('HUD com a barra de vida segmentada; hub com "Só deixar avançar quando…"; mochila por `imageExpr`', async () => {
    const g = await fixtureGame();
    await g.game.start();
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('jogo.s1');
    expect(g.game.errors()).toEqual([]);
    // HUD montado por cima do hub; a vida 3/3 = barra cheia
    expect(hud(g)).not.toBeNull();
    expect(fraction(hud(g), 'jogo.s10/4')).toBe(1);
    expect(hud(g)?.querySelector('[data-nv-id="jogo.s10/4"] .nv-meter-label')?.textContent).toBe('3/3');
    // a regra do capítulo: vida −1 → a barra segmentada cai um segmento NA HORA
    g.game.setVar('Vida', 2);
    expect(fraction(hud(g), 'jogo.s10/4')).toBeCloseTo(2 / 3, 3);
    // Lugar A → o aro dá ponto e a chave
    g.game.input({ type: 'click', object: 'jogo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'jogo.s2');
    g.game.input({ type: 'click', object: 'jogo.s2/1', t: 0 });
    await g.sched.advance(32);
    expect(g.game.state.vars['Itens']).toEqual(['chave']);
    // mochila pelo botão do HUD (`call` a partir do slide de baixo): a casa 1 mostra a imagem da tabela
    g.game.input({ type: 'click', object: 'jogo.s10/5', t: 0 });
    await until(g, () => g.game.slide?.id === 'jogo.s9');
    const casa1 = g.game.view?.get('jogo.s9/1');
    expect(casa1?.el.style.visibility).toBe('');
    expect(casa1?.el.querySelector('img')?.getAttribute('src')).toBe('/img/b0bddbff73a4d537.png');
    expect(g.game.view?.get('jogo.s9/2')?.el.style.visibility).toBe('hidden');
    expect(g.game.errors()).toEqual([]);
  });

  it('QTE: a barra de tempo desce com `slideTime()` e o temporizador de 3 s leva à falha (HUD escondido nela)', async () => {
    const g = await fixtureGame();
    await g.game.start({ slide: 'jogo.s4' });
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('jogo.s4');
    const bar = () => fraction(g.game.view?.root ?? null, 'jogo.s4/1');
    const b0 = bar();
    await g.sched.advance(1500, 16);
    const b1 = bar();
    expect(b0).toBeGreaterThan(0.95);
    expect(b1).toBeGreaterThan(0.4);
    expect(b1).toBeLessThan(0.55);
    // "Rápido!" a cada 1 s enquanto slideTime() < 2500
    expect(g.messages.filter((m) => m === 'Rápido!').length).toBe(1);
    await until(g, () => g.game.slide?.id === 'jogo.s6', 2000, 16);
    expect(hud(g)?.style.visibility).toBe('hidden');
    expect(g.messages.filter((m) => m === 'Rápido!').length).toBe(2);
  });

  it('Regra do Capítulo "Vida ≤ 0 → Game over (slide de falha)"; "Mostrar na sequência só quando…" com Placar < 3', async () => {
    const g = await fixtureGame();
    await g.game.start({ slide: 'jogo.s4' });
    await g.sched.advance(32);
    g.game.setVar('Vida', 0);
    await until(g, () => g.game.slide?.id === 'jogo.s6');
    // o "Bônus" (jogo.s5) só aparece na sequência com Placar ≥ 3: a partir do QTE, `next` vai à falha
    await g.game.goto('jogo.s4');
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('jogo.s4');
  });
});
