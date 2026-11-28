/**
 * R1 (F7) — o lado do PLAYER da recuperação de versão (a fonte de slides do runtime relê a versão publicada:
 * `runtime/src/dom/version-recovery.ts`). `attachVersionRecovery` liga a fonte ao resto do player (gancho pedido no
 * `app.ts`, logo depois de `createGame`):
 * - **troca de versão** (`version`): o resolvedor de imagens passa para o manifesto novo (`swap`) e o app guarda o
 *   projeto/manifesto novos (`adopt`: "Baixar capítulo", rótulos dos saves…) ANTES de o slide novo ser montado (o
 *   evento é síncrono); o jogo passa a navegar pelo projeto novo (`Game.adoptProject` — gancho pedido ao runtime) agora
 *   E de novo no próximo slide (o estado que a navegação em curso montou também ganha as variáveis novas); toast
 *   "Jogo atualizado"; os caches perdem os pedaços que ninguém cita (`caches.ts`); se o motor mudou
 *   (`engineVersion`), pede ao service worker para conferir a versão nova do app (a oferta "Atualizar" vem por ele);
 * - **o slide da TELA é da versão anterior** (troca pela pré-carga ou por `check()`, com o slide apagado ou não na
 *   versão nova): o jogo recebe `source.navigationProject(slide da tela)` — a versão nova com os slides apagados de
 *   volta, ocultos — e só recebe a versão nova "pura" quando um slide dela entra (ou no título). Assim o toque, o
 *   avanço automático e os botões do slide da tela continuam saindo dele: o "próximo" é o 1º que vinha depois e
 *   continua na versão nova; um destino apagado cai no `removed` (nunca "preso no slide");
 * - **slide apagado** (`removed`): o jogo continua no slide de antes (sem o toast de falha — gancho no runtime); com
 *   `redirects` vai para o destino; sem destino, a tela "Este jogo foi atualizado" com "Voltar ao título" (nunca tela
 *   preta — ARQUITETURA §13);
 * - **asset desconhecido** no manifesto (pedaço de nome fixo da versão nova lido com o manifesto velho — antes do B1):
 *   uma conferência da versão (`source.check()`), no máximo uma por versão;
 * - **"Atualizar" fora de um slide de fala** (`offerUpdate`, chamado pelo `app.offerUpdate` — gancho): com um service
 *   worker novo esperando, um botão discreto aparece no jogo SÓ em slide onde o jogador escolhe (menu, botões) — nunca
 *   em fala, minigame/módulo, desafio, exploração, cena ou slide que passa sozinho — e sem pausa aberta; o toque grava
 *   o jogo no slot do autosave do capítulo (`Game.save` — o "Continuar" do título volta exatamente aqui) e recarrega. No
 *   título o app continua mostrando o "Atualizar" de sempre (G7).
 */
import {
  autosaveSlot,
  type BuildManifest,
  type Project,
  type SaveData,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import type { UiLayer } from '../ui.ts';
import { button, h } from '../ui.ts';
import type { VersionedAssetResolver } from './assets.ts';
import { browserCaches, pruneGameCaches, readRetained, type PrunableCaches, type PruneReport } from './caches.ts';
import './version.css';

/** Textos da interface (pt-BR, sem jargão). */
export const VERSION_TEXT = {
  updated: 'Jogo atualizado',
  removedTitle: 'Este jogo foi atualizado',
  removedBody: 'Esta parte do jogo mudou na versão nova. Volte ao título e use "Continuar" para seguir de onde parou.',
  toTitle: 'Voltar ao título',
  updatePill: 'Versão nova do jogo — Atualizar',
  updateFailed: 'Não deu para guardar o jogo antes de atualizar. Tente de novo.',
} as const;

/** Uma versão publicada (o `GameVersion` do runtime). */
export interface VersionLike {
  readonly project: Project;
  readonly manifest: BuildManifest;
  readonly generation: number;
}

/** Os eventos da fonte versionada (o `VersionEvent` do runtime). */
export type VersionEventLike =
  | { type: 'version'; change: { previous: VersionLike; current: VersionLike; trigger: { kind: string } } }
  | { type: 'removed'; slide: SlideId; redirect?: SlideId }
  | { type: 'log'; level: 'debug' | 'info' | 'warn'; message: string };

/** O que o player usa da fonte versionada (`VersionedSlideSource` do runtime — estrutural). */
export interface VersionSourceLike {
  on(listener: (e: VersionEventLike) => void): () => void;
  version(): VersionLike;
  check?(): Promise<unknown>;
  /** O projeto pelo qual o jogo navega com `onScreen` na tela (a ponte do runtime); ausente = `version().project`. */
  navigationProject?(onScreen: SlideId | null): Project;
}

/** O que o player usa do jogo (`Game` do runtime — estrutural; `adoptProject` é o GANCHO pedido ao runtime). */
export interface VersionGameLike {
  on(listener: (e: { type: string; open?: boolean; slide?: SlideId }) => void): () => void;
  goto(slide: SlideId): Promise<void>;
  halt(reason?: 'title' | 'chapters' | 'load'): Promise<void>;
  /** W17 (codigo-02): `current` = o estado de AGORA também no slot do autosave (o "Atualizar"). */
  save(slot: string, opts?: { current?: boolean }): Promise<SaveData>;
  readonly slide: Slide | null;
  readonly paused: boolean;
  readonly halted: boolean;
  readonly state: { readonly chapterId: string };
  adoptProject?(project: Project): void;
}

export interface AttachVersionOptions {
  source: VersionSourceLike;
  game: VersionGameLike;
  /** O resolvedor que o jogo recebeu (`versionedAssetResolver`); um resolvedor comum não troca (só avisa no log). */
  resolver: AssetResolver & Partial<Pick<VersionedAssetResolver, 'swap' | 'onUnknown'>>;
  ui: Pick<UiLayer, 'toast' | 'dialog' | 'screen' | 'el'>;
  /** URL absoluta da pasta `game/` (com barra final). */
  gameBase: string;
  /** O app guarda o projeto/manifesto novos (os dele: "Baixar capítulo", rótulos…). */
  adopt?(project: Project, manifest: BuildManifest): void;
  log?(level: 'debug' | 'info' | 'warn' | 'error', message: string): void;
  /** Janela (Cache API, `fetch`, service worker, recarregar). Padrão: a do `ui.el`. */
  win?: (Window & typeof globalThis) | null;
  /** Cache API (testes); `null` = não limpa. Padrão: `win.caches`. */
  caches?: PrunableCaches | null;
  /** `fetch` do `retained.json` (testes). Padrão: `win.fetch`. */
  fetch?: (url: string, init?: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
}

export interface VersionRecovery {
  /** Service worker novo esperando (`app.offerUpdate`): o botão "Atualizar" aparece fora de slide de fala. */
  offerUpdate(apply: () => void): void;
  /**
   * Limpa os caches agora, pela versão em uso (`caches.ts`) — o app chama depois de "Baixar capítulo" (gancho); a troca
   * de versão chama sozinha. `null` = sem Cache API ou a limpeza falhou (registrado no log).
   */
  prune(): Promise<PruneReport | null>;
  /** Última limpeza dos caches (diagnóstico/testes). */
  lastPrune(): Promise<PruneReport | null>;
  /** Trocas vistas, slides apagados e conferências pedidas (diagnóstico/testes). */
  stats(): {
    swaps: number;
    removed: number;
    redirects: number;
    checks: number;
    /** Vezes em que o jogo recebeu a PONTE (o slide da tela era de uma versão anterior). */
    bridges: number;
    pillShown: boolean;
  };
  dispose(): void;
}

/**
 * Slide onde o "Atualizar" pode aparecer: o jogador ESCOLHE (menu, botões) e um toque a mais não atrapalha. Nunca em
 * fala (o toque em qualquer lugar avança), minigame/módulo ou desafio (o dedo controla o jogo — no Bird, a altura),
 * exploração (labirinto), cena ou slide que passa sozinho.
 */
export function offersUpdateOn(slide: Slide | null): boolean {
  if (!slide) return false;
  if (slide.advance.tapAnywhere === true || slide.advance.afterMs !== undefined) return false;
  if (slide.module !== undefined || slide.challenge !== undefined) return false;
  return slide.kind === undefined || slide.kind === 'dialogue' || slide.kind === 'system';
}

export function attachVersionRecovery(opts: AttachVersionOptions): VersionRecovery {
  const { source, game, ui } = opts;
  const doc = ui.el.ownerDocument;
  const win = opts.win === undefined ? (doc.defaultView as (Window & typeof globalThis) | null) : opts.win;
  const log = (level: 'debug' | 'info' | 'warn' | 'error', message: string): void => opts.log?.(level, message);
  const caches = opts.caches === undefined ? browserCaches(win) : opts.caches;
  const fetchFn = opts.fetch ?? (win ? (u: string, i?: RequestInit) => win.fetch(u, i) : null);
  const counts = { swaps: 0, removed: 0, redirects: 0, checks: 0, bridges: 0 };
  /** Adotar de novo quando o próximo slide entrar (estado da navegação em curso; ponte do slide da tela). */
  let followUp = false;
  let prune: Promise<PruneReport | null> = Promise.resolve(null);
  let removedOpen = false;
  let checkedGeneration = -1;
  let warnedNoAdopt = false;
  let disposed = false;

  const adoptInGame = (project: Project): void => {
    if (game.adoptProject) game.adoptProject(project);
    else if (!warnedNoAdopt) {
      warnedNoAdopt = true;
      log('warn', 'versão nova: o jogo continua navegando pela ordem da versão anterior até recarregar');
    }
  };

  /**
   * O jogo passa a navegar pela versão atual — ou pela PONTE, se o slide da tela veio de uma versão anterior. Devolve
   * se foi a ponte (aí adota de novo no próximo slide).
   */
  const adoptFor = (onScreen: SlideId | null): boolean => {
    const latest = source.version().project;
    const p = source.navigationProject?.(onScreen) ?? latest;
    adoptInGame(p);
    if (p === latest) return false;
    counts.bridges++;
    log('info', `versão nova: o slide da tela (${String(onScreen)}) é da anterior — o jogo sai dele pela ordem dela`);
    return true;
  };

  const pruneNow = (v: VersionLike): Promise<PruneReport | null> => {
    if (!caches) return Promise.resolve(null);
    prune = (async () => {
      const retained = fetchFn ? await readRetained(fetchFn, opts.gameBase) : [];
      const r = await pruneGameCaches({
        caches,
        gameBase: opts.gameBase,
        projectId: v.project.id,
        manifest: v.manifest,
        retained,
      });
      log('info', `cache do jogo: ${r.removed} pedaço(s) antigo(s) saíram (${r.kept} ficaram)`);
      return r;
    })().catch((e: unknown) => {
      log('warn', `cache do jogo: a limpeza falhou: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    return prune;
  };

  const askServiceWorker = (): void => {
    const sw = win?.navigator?.serviceWorker;
    if (!sw?.getRegistration) return;
    void sw
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => undefined);
  };

  const showRemoved = (): void => {
    if (removedOpen) return;
    removedOpen = true;
    void ui
      .dialog<boolean>(false, undefined, (answer) =>
        ui.screen(
          'nvp-version-removed',
          h(doc, 'h2', { class: 'nvp-subtitle', text: VERSION_TEXT.removedTitle }),
          h(doc, 'p', { class: 'nvp-text', text: VERSION_TEXT.removedBody }),
          h(
            doc,
            'div',
            { class: 'nvp-row' },
            button(doc, {
              label: VERSION_TEXT.toTitle,
              primary: true,
              id: 'version-title',
              onClick: () => answer(true),
            }),
          ),
        ),
      )
      .then((toTitle) => {
        removedOpen = false;
        if (toTitle && !disposed) void game.halt('title');
      });
  };

  const offSource = source.on((e) => {
    if (disposed) return;
    if (e.type === 'log') {
      log(e.level, e.message);
      return;
    }
    if (e.type === 'version') {
      const { previous, current } = e.change;
      counts.swaps++;
      opts.resolver.swap?.(current.manifest);
      if (!opts.resolver.swap) log('warn', 'versão nova: o resolvedor de imagens não troca de versão');
      opts.adopt?.(current.project, current.manifest);
      adoptFor(game.halted ? null : (game.slide?.id ?? null));
      followUp = true;
      ui.toast(VERSION_TEXT.updated);
      void pruneNow(current);
      if (previous.manifest.engineVersion !== current.manifest.engineVersion) askServiceWorker();
      return;
    }
    // e.type === 'removed': o slide pedido não existe na versão nova; o jogo continua no de antes (que já navega pela
    // versão nova ou pela ponte — a troca veio antes)
    counts.removed++;
    const to = e.redirect;
    // a navegação que falhou termina nesta mesma volta (microtarefas): a próxima só é aceita depois dela
    setTimeout(() => {
      if (disposed) return;
      if (to !== undefined) {
        counts.redirects++;
        void game.goto(to);
      } else showRemoved();
    }, 0);
  });

  // ---- "Atualizar" (service worker novo) fora de slide de fala ----
  let applyUpdate: (() => void) | null = null;
  let pill: HTMLElement | null = null;
  const syncPill = (): void => {
    const show = !!applyUpdate && !disposed && !game.halted && !game.paused && offersUpdateOn(game.slide);
    if (!show) {
      pill?.remove();
      pill = null;
      return;
    }
    if (pill?.isConnected) return;
    const apply = applyUpdate as () => void;
    const b = button(doc, {
      label: VERSION_TEXT.updatePill,
      id: 'version-update',
      onClick: () => {
        // guarda o jogo AQUI (slot do autosave do capítulo: o "Continuar" volta a este slide) e só então recarrega.
        // W17 (codigo-02): o estado de AGORA (`current`), não o da entrada do slide — o botão só aparece em slides de
        // escolha (loja, menu): a compra feita nele não pode sumir com a recarga
        void game
          .save(autosaveSlot(game.state.chapterId), { current: true })
          .then(() => apply())
          .catch((err: unknown) => {
            log(
              'warn',
              `atualizar: não gravou antes de recarregar: ${err instanceof Error ? err.message : String(err)}`,
            );
            ui.toast(VERSION_TEXT.updateFailed);
          });
      },
    });
    pill = h(doc, 'div', { class: 'nvp-version-pill', attrs: { 'data-nv-ui': '', role: 'status' } }, b);
    ui.el.appendChild(pill);
  };

  const offGame = game.on((e) => {
    if (disposed) return;
    if (e.type === 'slide') {
      // o estado montado pela navegação em curso também passa para a versão nova (idempotente); com o slide da tela de
      // uma versão anterior (corrida com a troca), continua na ponte até um slide da versão nova entrar
      if (followUp) followUp = adoptFor(e.slide ?? game.slide?.id ?? null);
      syncPill();
    } else if (e.type === 'halt') {
      // no título não há slide da tela: a versão nova "pura"
      if (followUp) {
        followUp = false;
        adoptFor(null);
      }
      syncPill();
    } else if (e.type === 'pause') syncPill();
  });

  const offUnknown = opts.resolver.onUnknown?.(() => {
    const gen = source.version().generation;
    if (disposed || !source.check || checkedGeneration === gen) return;
    checkedGeneration = gen;
    counts.checks++;
    log('info', 'asset fora do manifesto: conferindo se há versão nova publicada');
    void source.check().catch(() => undefined);
  });

  return {
    offerUpdate(apply) {
      applyUpdate = apply;
      syncPill();
    },
    prune: () => pruneNow(source.version()),
    lastPrune: () => prune,
    stats: () => ({ ...counts, pillShown: !!pill?.isConnected }),
    dispose() {
      disposed = true;
      offSource();
      offGame();
      offUnknown?.();
      pill?.remove();
      pill = null;
    },
  };
}
