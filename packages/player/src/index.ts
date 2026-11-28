/**
 * @vnbobo/player — o app que o jogador abre (site estático + PWA).
 *
 * Telas: "Toque para jogar" (destrava áudio + tela cheia no Android), aviso "Gire o
 * celular" (retrato), título/launcher de capítulos, pausa como SOBREPOSIÇÃO (blur sobre o
 * slide congelado; em aparelho fraco só escurece), slots de save (3 + autosave + Continuar
 * + código de save + exportar arquivo), mensagens/toasts, prompt de texto, cartão de
 * desafio "Vencer / Perder / Pular", painel dev (F2, só com `?dev=1` ou prévia).
 * Contrato completo: CONTRACT.md. Implementação: `app.ts` (telas e jogo), `ui.ts` (DOM).
 */
import { PlayerApp, type PlayerDeps } from './app.ts';
import type { PlayerTestHooks, PlayerUrlParams } from './types.ts';

export type { PlayerTestHooks, PlayerUrlParams } from './types.ts';
export type { PlayerDeps, TimingRecord } from './app.ts';
export { createBuildAssetResolver } from './assets.ts';
export { PlayerApp, profileCondition } from './app.ts';

/** Lê os parâmetros (implementado: é contrato com CLI e tools/fidelity). */
export function parsePlayerUrl(search: string): PlayerUrlParams {
  const q = new URLSearchParams(search);
  const slide = q.get('slide');
  const still = q.get('still');
  const seed = q.get('seed');
  const modules = q.get('modules');
  const game = q.get('game') ?? './game/';
  return {
    ...(slide ? { slide } : {}),
    ...(still ? { still } : {}),
    mode: q.get('mode') === 'end' ? 'end' : 'static',
    dev: q.get('dev') === '1',
    ...(seed ? { seed } : {}),
    game: game.endsWith('/') ? game : `${game}/`,
    ...(modules ? { modules } : {}),
    ...(q.get('sw') === '1' ? { sw: true } : {}),
  };
}

export interface BootOptions {
  /** Elemento raiz (padrão `#app`). */
  root: HTMLElement;
  params: PlayerUrlParams;
  /** Dependências injetáveis (testes; aditivo, T10). */
  deps?: PlayerDeps;
}

/**
 * Inicializa o player: carrega `game/project.json` + `game/build.json`, monta telas e o jogo.
 * Expõe `window.__vnbobo` (ganchos de teste) ANTES de carregar, para o `ready` poder ser
 * aguardado desde o início. Resolve com o app pronto (tela "Toque para jogar" ou o `still`).
 */
export async function bootPlayer(opts: BootOptions): Promise<PlayerApp> {
  const app = new PlayerApp(opts.root, opts.params, opts.deps ?? {});
  const win = opts.root.ownerDocument.defaultView;
  if (win) win.__vnbobo = app.hooks;
  await app.boot();
  return app;
}

/** Atalho de tipo para quem só precisa dos ganchos. */
export type VnboboHooks = PlayerTestHooks;
