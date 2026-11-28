/**
 * Avisos de conteúdo por capítulo (F8.15 — F8_DESENHO §5.6). `Chapter.contentWarning` aparece na 1ª entrada do
 * capítulo, antes de o jogador ver a cena: uma caixa `role="dialog"` (modal, com o foco no "Continuar") por cima do
 * palco, com fundo opaco. O jogador fecha com "Continuar" (Enter/Espaço/Esc) ou desliga TODOS os avisos ("Não mostrar
 * avisos" — `PlayerPrefs.contentWarnings = false`; volta nas Configurações). Visto = o capítulo vai para
 * `PlayerProfile.warningsSeen` e nunca mais aparece — nem na revisita (F8.09), nem em outro save.
 *
 * Desacoplado do app: recebe o que precisa por funções (jogo, projeto, perfil, gravar perfil, registro) e é alimentado
 * pelos eventos do jogo (`onGameEvent`: `slide` abre, `halt` fecha sem marcar). A ligação no `app.ts` é do arquiteto
 * de plantão (pedido 1 da F8.15 no CONTRACT do player); o teste da F8.15 monta o módulo direto.
 *
 * O aviso SEGURA o jogo (correção final da F8.15): com a caixa aberta o jogo fica CONGELADO pela pausa do runtime
 * (`Game.pause`: timeline, avanço por tempo, minigame e áudio/mídia param; o Auto/pular do player param no evento
 * `pause`) e volta no Continuar/Esc/"Não mostrar avisos" (`Game.resume`). A tela da pausa que o player abre fica POR
 * BAIXO do fundo opaco (a caixa é a última na camada, `z-index` acima) e fecha junto no `resume`. Se algo fechar a
 * pausa com a caixa aberta (Voltar do Android), o módulo pausa de novo. Pausa que JÁ estava aberta não é dele: fica.
 */
import {
  buildProjectIndex,
  type ChapterId,
  type PlayerPrefs,
  type PlayerProfile,
  type Project,
  type SlideId,
} from '@vnbobo/format';
import type { Game } from '@vnbobo/runtime';
import { button, h } from '../ui.ts';
import './warnings.css';

/** Ação (`data-nv-action`) dos botões da caixa — estáveis para testes e bot. */
export const WARNING_ACTIONS = Object.freeze({ continue: 'warning-continue', disable: 'warning-disable' });

/** A preferência EFETIVA de mostrar os avisos (ausente = `true`, decisão menor 9). */
export function contentWarningsOn(prefs: Readonly<Pick<PlayerPrefs, 'contentWarnings'>>): boolean {
  return prefs.contentWarnings ?? true;
}

/** Liga/desliga os avisos no perfil (para o controle das Configurações, F8.07). Não grava: quem chama persiste. */
export function setContentWarnings(profile: PlayerProfile, on: boolean): void {
  profile.prefs = { ...profile.prefs, contentWarnings: on };
}

/** O aviso deste capítulo ainda deve aparecer neste perfil? */
export function warningPending(
  chapter: { id: ChapterId; contentWarning?: string } | undefined,
  profile: Readonly<Pick<PlayerProfile, 'prefs' | 'warningsSeen'>>,
): boolean {
  if (!chapter?.contentWarning) return false;
  if (!contentWarningsOn(profile.prefs)) return false;
  return !(profile.warningsSeen ?? []).includes(chapter.id);
}

/** Marca o aviso do capítulo como visto (sem repetição — o validador recusa repetidos). */
export function markWarningSeen(profile: PlayerProfile, chapter: ChapterId): void {
  const seen = profile.warningsSeen ?? [];
  if (!seen.includes(chapter)) profile.warningsSeen = [...seen, chapter];
}

/** O que o módulo usa do jogo para segurá-lo com a caixa aberta. */
export type WarningGame = Pick<Game, 'pause' | 'resume' | 'paused'>;

export interface ContentWarningsOptions {
  doc: Document;
  /** O jogo (`null` = ainda não existe): congelado enquanto a caixa está aberta. OBRIGATÓRIO. */
  game: () => WarningGame | null;
  /** Onde a caixa é montada (a camada de interface do player, `UiLayer.el`). */
  layer: HTMLElement;
  project: () => Pick<Project, 'chapters'>;
  /** O MESMO perfil que o jogo usa (o app o guarda). */
  profile: () => PlayerProfile;
  /** Grava o perfil (o app agrupa as gravações). */
  persistProfile: () => void;
  /** Registro do player (o console/painel). */
  note?: (level: 'info' | 'warn', message: string) => void;
}

/** Evento do jogo que interessa aqui (subconjunto de `GameEvent`). */
export type WarningGameEvent =
  { type: 'slide'; slide: SlideId } | { type: 'halt' } | { type: 'pause'; open: boolean } | { type: string };

export interface ContentWarnings {
  /** Alimentado com os eventos do jogo (`game.on`). */
  onGameEvent(e: WarningGameEvent): void;
  /** A caixa está aberta (o app não abre o menu rápido/F5 por cima). */
  readonly open: boolean;
  /** O capítulo do aviso aberto, ou `null`. */
  readonly chapter: ChapterId | null;
  /** Avisos mostrados desde a montagem (diagnóstico/testes). */
  readonly shownCount: number;
  /** O jogo está congelado POR ESTA caixa (diagnóstico/testes). */
  readonly holding: boolean;
  /** Fecha sem marcar como visto (saída para o título, troca de jogo). */
  close(): void;
  dispose(): void;
}

let uid = 0;

export function attachContentWarnings(opts: ContentWarningsOptions): ContentWarnings {
  const { doc } = opts;
  const win = doc.defaultView;
  let indexFor: Pick<Project, 'chapters'> | null = null;
  let index: ReturnType<typeof buildProjectIndex> | null = null;
  let current: { chapter: ChapterId; el: HTMLElement; restore: Element | null } | null = null;
  let shown = 0;
  /** A pausa aberta é desta caixa (a caixa a fecha ao sair). */
  let holding = false;

  const hold = (): void => {
    const g = opts.game();
    if (!g || g.paused) return;
    holding = true;
    g.pause();
  };
  const release = (): void => {
    if (!holding) return;
    holding = false;
    opts.game()?.resume();
  };
  /** A caixa volta a ser a ÚLTIMA da camada (por cima da tela da pausa que o player abriu) com o foco no Continuar. */
  const raise = (): void => {
    if (!current) return;
    if (current.el.parentNode === opts.layer && opts.layer.lastElementChild !== current.el)
      opts.layer.appendChild(current.el);
    refocus();
  };
  const refocus = (): void => {
    const btn = current?.el.querySelector<HTMLElement>(`[data-nv-action="${WARNING_ACTIONS.continue}"]`);
    if (btn && doc.activeElement !== btn) btn.focus();
  };

  const chapterOf = (slide: SlideId): ChapterId | undefined => {
    const p = opts.project();
    if (p !== indexFor) {
      indexFor = p;
      index = buildProjectIndex(p);
    }
    return index?.location.get(slide)?.chapter;
  };

  const focusables = (): HTMLElement[] =>
    current ? [...current.el.querySelectorAll<HTMLElement>('button:not([disabled])')] : [];

  /**
   * Teclado com a caixa aberta: nenhum `keydown` chega ao jogo (captura na janela — o Enter/Espaço do botão é ação
   * padrão e continua valendo); Esc = Continuar; Tab fica na caixa. O `keyup` passa (solta a tecla segurada antes).
   */
  const onKey = (e: Event): void => {
    if (!current) return;
    const ke = e as KeyboardEvent;
    e.stopPropagation();
    if (ke.key === 'Escape') {
      ke.preventDefault();
      finish(false);
      return;
    }
    if (ke.key === 'Tab') {
      const list = focusables();
      if (list.length === 0) return;
      ke.preventDefault();
      const at = list.indexOf(doc.activeElement as HTMLElement);
      const next = ke.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : at < 0 || at >= list.length - 1 ? 0 : at + 1;
      list[next]!.focus();
    }
  };
  const keyTarget: EventTarget = win ?? doc;
  keyTarget.addEventListener('keydown', onKey, true);

  const removeBox = (): void => {
    if (!current) return;
    const { el, restore } = current;
    current = null;
    el.remove();
    if (restore instanceof HTMLElement && restore.isConnected) restore.focus();
  };

  const finish = (disable: boolean): void => {
    if (!current) return;
    const chapter = current.chapter;
    const profile = opts.profile();
    markWarningSeen(profile, chapter);
    if (disable) setContentWarnings(profile, false);
    opts.persistProfile();
    opts.note?.('info', `aviso de conteúdo visto: ${chapter}${disable ? ' (avisos desligados)' : ''}`);
    removeBox();
    release();
  };

  const show = (chapter: ChapterId, text: string): void => {
    const n = ++uid;
    const titleId = `nvp-warning-title-${n}`;
    const textId = `nvp-warning-text-${n}`;
    const cont = button(doc, {
      label: 'Continuar',
      primary: true,
      id: WARNING_ACTIONS.continue,
      onClick: () => finish(false),
    });
    const off = button(doc, { label: 'Não mostrar avisos', id: WARNING_ACTIONS.disable, onClick: () => finish(true) });
    const panel = h(
      doc,
      'div',
      { class: 'nvp-panel nvp-warning' },
      h(doc, 'h2', { class: 'nvp-title nvp-warning-title', text: 'Aviso de conteúdo', attrs: { id: titleId } }),
      h(doc, 'p', { class: 'nvp-text nvp-warning-text', text, attrs: { id: textId } }),
      h(doc, 'div', { class: 'nvp-row nvp-warning-row' }, cont, off),
    );
    const el = h(
      doc,
      'div',
      {
        class: 'nvp-screen nvp-warning-screen',
        attrs: {
          'data-nv-ui': '',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': titleId,
          'aria-describedby': textId,
          'data-nv-warning': chapter,
        },
      },
      panel,
    );
    // o toque na caixa (e no fundo dela) nunca chega ao palco
    for (const t of ['pointerdown', 'pointerup', 'click']) el.addEventListener(t, (e) => e.stopPropagation());
    current = { chapter, el, restore: doc.activeElement };
    opts.layer.appendChild(el);
    shown++;
    // congela o jogo ANTES de o 1º slide correr (a pausa do player abre por baixo; o foco volta ao Continuar)
    hold();
    cont.focus();
    opts.note?.('info', `aviso de conteúdo mostrado: ${chapter}`);
  };

  return {
    onGameEvent(e) {
      if (e.type === 'halt') {
        // saiu do jogo: a pausa já não existe (nada a retomar); o aviso aparece de novo na próxima entrada
        holding = false;
        removeBox();
        return;
      }
      if (e.type === 'pause' && 'open' in e) {
        if (!current) return;
        if (e.open) {
          // a tela da pausa do player abriu (depois da caixa) e pegou o foco: a caixa volta para cima, foco no Continuar
          raise();
          queueMicrotask(raise);
        } else if (holding) {
          // algo fechou a pausa com a caixa aberta (Voltar do Android): o jogo não roda escondido
          holding = false;
          queueMicrotask(() => {
            if (current) hold();
          });
        }
        return;
      }
      if (e.type !== 'slide' || current || !('slide' in e)) return;
      const id = chapterOf(e.slide);
      if (id === undefined) return;
      const chapter = opts.project().chapters.find((c) => c.id === id);
      if (!chapter?.contentWarning || !warningPending(chapter, opts.profile())) return;
      show(chapter.id, chapter.contentWarning);
    },
    get open() {
      return current !== null;
    },
    get chapter() {
      return current?.chapter ?? null;
    },
    get shownCount() {
      return shown;
    },
    get holding() {
      return holding;
    },
    close() {
      removeBox();
      release();
    },
    dispose() {
      removeBox();
      release();
      keyTarget.removeEventListener('keydown', onKey, true);
    },
  };
}
