/**
 * F8.06 (F8_DESENHO §5.3) — a LIGAÇÃO dos saves completos ao player, num ponto só (o app chama `attachSaves` uma vez
 * depois de criar o jogo e `afterLoad(save)` depois de começar a partir de um save):
 *
 * - **gravação e carga rápidas** (slot `quick`): pelas teclas (F5/F9 — `QUICK_SAVE_BINDINGS`, configuráveis em
 *   `input.bindings.quickSave`/`quickLoad`; `quickSaveActionFor`) e pelos itens do menu rápido (`quickmenu.ts` lê
 *   daqui); na revisita nada é gravado;
 * - **miniatura** nas telas de slots: a URL da variante pequena (`BuildManifest.thumbs` — `assets.ts#thumbUrl`);
 * - **histórico reconstruído** ao carregar: as falas do `SaveData.history` (até 100 — `historyBacklog`) entram no
 *   histórico do leitor ANTES da fala do slide carregado.
 *
 * Depois da F8 (PE36/PE31, parte do player):
 * - **título desenhado** (`Project.titleSlide`): com o jogo NELE, a gravação rápida (F5, ≡) não grava — aviso
 *   `TITLE_SAVE_TEXT`; a ação `save` de um botão no título é recusada pelo runtime (`dom/saves.ts`, evento
 *   `saveRefused` com `reason: 'title'`) e o aviso aparece aqui;
 * - **lugar que não grava** (PE40 — `isSaveablePlace` do formato: as telas de menu, capítulos `launcher` num jogo com
 *   título desenhado, ou `Chapter.saveable: false`): a gravação rápida (F5, ≡) não grava — aviso `PLACE_SAVE_TEXT`; o
 *   motivo vem de `Game.saveBlock()` (runtime; ausente = a mesma regra calculada aqui — `saveBlockOf`); a ação `save`
 *   recusada pelo runtime (`saveRefused` `reason: 'place'`) também avisa; uma gravação rápida ANTIGA que caiu num lugar
 *   que não grava não conta (F9 = "Nenhuma gravação rápida"; `hasQuick` falso) — ela segue na lista do Carregar;
 * - **"Gravação rápida feita"** também para a gravação no slot `quick` que não veio daqui (a ação `save { slot:
 *   'quick' }` de um botão — evento `saved`; o "Jogo salvo" do app é trocado por ele).
 *
 * As telas extraídas (`slots.ts`, `quickmenu.ts`) acham a ligação pelo DOCUMENTO (`savesWiring(doc)`): sem ela (o
 * player de antes da ligação, a prévia do editor sem saves), a tela funciona como antes — sem miniatura e sem os itens
 * rápidos.
 */
import {
  historyBacklog,
  quickSaveActionFor,
  PLACE_SAVE_REFUSED_TEXT,
  TITLE_SAVE_REFUSED_TEXT,
  type Backlog,
  type Game,
  type HistorySlide,
  type SaveRefusalReason,
  type SaveStore,
} from '@vnbobo/runtime';
import { isSaveablePlace, type AssetId, type Project, type SaveData, type SlideId } from '@vnbobo/format';

/** PE36: o aviso de quem tenta gravar no título desenhado — o texto do runtime (`TITLE_SAVE_REFUSED_TEXT`, no barril). */
export const TITLE_SAVE_TEXT = TITLE_SAVE_REFUSED_TEXT;

/** PE40: o aviso de quem tenta gravar numa tela que não grava — o texto do runtime (`PLACE_SAVE_REFUSED_TEXT`). */
export const PLACE_SAVE_TEXT = PLACE_SAVE_REFUSED_TEXT;

/** F8.06: o aviso da gravação recusada durante a revisita. */
export const REPLAY_SAVE_TEXT = 'Revisita: o jogo não grava agora';

/** PE31: o aviso da gravação rápida (F5, ≡ e a ação `save { slot: 'quick' }`). */
export const QUICK_SAVED_TEXT = 'Gravação rápida feita';

/** PE36: o jogo está NO título desenhado (`Project.titleSlide`, sem a pausa)? Sem `titleSlide` = nunca. */
export function onTitleSlide(project: Pick<Project, 'titleSlide'>, game: Pick<Game, 'slide'> | null): boolean {
  const id = project.titleSlide;
  return id !== undefined && !!game && game.slide?.id === id;
}

/**
 * PE40: gravar AGORA seria recusado? `Game.saveBlock()` quando o runtime tem; senão a mesma regra aqui (precedência
 * `replay` > `title` > `place`; o lugar é o slide de baixo — a pausa nativa não é slide). Sem jogo ou sem slide = `null`.
 */
export function saveBlockOf(
  project: Project,
  game: Pick<Game, 'slide'> & Partial<Pick<Game, 'replayState' | 'saveBlock'>>,
): SaveRefusalReason | null {
  if (typeof game.saveBlock === 'function') {
    try {
      return game.saveBlock();
    } catch {
      // runtime de antes / estado sem jogo: a regra daqui
    }
  }
  if (game.replayState?.().active === true) return 'replay';
  const id = game.slide?.id;
  if (id === undefined) return null;
  if (project.titleSlide !== undefined && id === project.titleSlide) return 'title';
  return isSaveablePlace(project, { slideId: id }) ? null : 'place';
}

/** PE40: o aviso de uma gravação recusada pelo motivo `reason`. */
export function saveRefusalText(reason: SaveRefusalReason): string {
  return reason === 'replay' ? REPLAY_SAVE_TEXT : reason === 'title' ? TITLE_SAVE_TEXT : PLACE_SAVE_TEXT;
}

/**
 * PE40: o filtro do Continuar (o `latest({ accept })` do título nativo e de Capítulos): um save que caiu num lugar
 * que não grava (o título desenhado, uma tela de menu) não é alvo — ele segue na lista do Carregar.
 */
export function continueAccept(
  project: Project,
): (info: { readonly slideId: string; readonly chapterId?: string | undefined }) => boolean {
  return (info) => isSaveablePlace(project, info);
}

/** PE40: os erros de gravação recusada do runtime (comparados pelo nome — o aviso é a própria mensagem). */
export function isSaveRefusalError(e: unknown): e is Error {
  return (
    e instanceof Error &&
    (e.name === 'TitleSaveRefusedError' || e.name === 'PlaceSaveRefusedError' || e.name === 'ReplaySaveRefusedError')
  );
}

export interface SavesWiringDeps {
  readonly doc: Document;
  readonly project: Project;
  game(): Game | null;
  readonly storage: SaveStore;
  /** Começa o jogo a partir de um save (o mesmo caminho do Carregar). */
  loadSave(save: SaveData): Promise<void>;
  /** URL da miniatura de um asset (`assets.ts#thumbUrl` sobre o manifesto ATUAL), ou `null`. */
  thumbUrl(asset: AssetId): string | null;
  /** O slide resolvido de um ID do histórico (o `ResolvingSlideSource#resolved` do app). */
  resolved?(id: SlideId): Promise<HistorySlide>;
  /** O histórico do leitor (`VnLayer.backlog`), ou `null` (sem camada de VN — `?still`). */
  backlog?(): Backlog | null;
  toast(text: string): void;
  /** A gravação/carga rápida vale AGORA? (o jogo na tela, sem pausa nem tela por cima). Padrão: jogo rodando. */
  canQuick?(): boolean;
}

/** O que as telas leem da ligação. */
export interface SavesWiring {
  thumbUrl(asset: AssetId): string | null;
  quickSave(): Promise<boolean>;
  quickLoad(): Promise<boolean>;
  /** Há gravação rápida (índice síncrono)? */
  hasQuick(): boolean;
  /** Uma revisita está rodando (o Salvar fica desabilitado)? */
  replaying(): boolean;
  /** PE40: gravar agora seria recusado? (`saveBlockOf`; `null` = grava). O ≡ desliga o "Gravar rápido". */
  saveBlocked(): SaveRefusalReason | null;
}

export interface SavesAttachment {
  readonly wiring: SavesWiring;
  /** Depois de começar a partir de `save`: reconstrói o histórico de falas (resolve quando terminou). */
  afterLoad(save: SaveData): Promise<number>;
  dispose(): void;
}

const registry = new WeakMap<Document, SavesWiring>();

/** A ligação dos saves deste documento (ou `null`: player sem a ligação). */
export function savesWiring(doc: Document): SavesWiring | null {
  return registry.get(doc) ?? null;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Liga os saves completos ao player (regras no topo do arquivo). */
export function attachSaves(deps: SavesWiringDeps): SavesAttachment {
  const doc = deps.doc;
  const replaying = (): boolean => deps.game()?.replayState?.().active === true;
  const canQuick = (): boolean => {
    if (deps.canQuick) return deps.canQuick();
    const g = deps.game();
    return !!g && !g.paused && !g.halted && g.slide !== null;
  };
  const saveBlocked = (): SaveRefusalReason | null => {
    const g = deps.game();
    return g ? saveBlockOf(deps.project, g) : null;
  };
  /** PE40: a gravação rápida vale (uma antiga numa tela de menu não conta). */
  const quickUsable = (info: { readonly slideId: string; readonly chapterId?: string | undefined }): boolean =>
    isSaveablePlace(deps.project, info);
  let busy = false;
  const wiring: SavesWiring = {
    thumbUrl: (asset) => deps.thumbUrl(asset),
    replaying,
    saveBlocked,
    hasQuick: () => deps.storage.indexed?.()?.some((i) => i.slot === 'quick' && quickUsable(i)) ?? false,
    async quickSave() {
      const g = deps.game();
      if (!g || busy) return false;
      const block = saveBlocked();
      if (block) {
        deps.toast(saveRefusalText(block));
        return false;
      }
      busy = true;
      try {
        await g.save('quick');
        deps.toast(QUICK_SAVED_TEXT);
        return true;
      } catch (e) {
        deps.toast(isSaveRefusalError(e) ? e.message : `Não foi possível gravar: ${errorText(e)}`);
        return false;
      } finally {
        busy = false;
      }
    },
    async quickLoad() {
      if (busy) return false;
      busy = true;
      try {
        const save = await deps.storage.read('quick');
        // PE40: a gravação rápida antiga numa tela que não grava não é carregada pelo F9/≡ (só pela lista)
        if (!save || !quickUsable(save)) {
          deps.toast('Nenhuma gravação rápida');
          return false;
        }
        await deps.loadSave(save);
        deps.toast('Carga rápida feita');
        return true;
      } catch (e) {
        deps.toast(`Não foi possível carregar: ${errorText(e)}`);
        return false;
      } finally {
        busy = false;
      }
    },
  };
  registry.set(doc, wiring);

  const onKey = (e: Event): void => {
    const ke = e as KeyboardEvent;
    const action = quickSaveActionFor(ke.code, deps.project.input?.bindings ?? {});
    if (!action) return;
    const t = ke.target as Element | null;
    if (t && typeof t.closest === 'function' && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    // F5 recarregaria a página: dentro do jogo a tecla é do jogo
    if (!canQuick()) return;
    ke.preventDefault();
    if (ke.repeat) return;
    void (action === 'quickSave' ? wiring.quickSave() : wiring.quickLoad());
  };
  doc.addEventListener('keydown', onKey);

  // PE31/PE36: os avisos das gravações que não passam por aqui (a ação `save` de um botão). O jogo é o mesmo a vida
  // toda do app (`PlayerApp.requireGame`); o ouvinte do app vem antes (o "Jogo salvo" dele é trocado por este aviso)
  const game0 = deps.game();
  const offGame =
    game0?.on((e) => {
      if (e.type === 'saved' && e.slot === 'quick') deps.toast(QUICK_SAVED_TEXT);
      // plantão: o evento próprio da gravação recusada (antes: o texto do registro `warn`)
      else if (e.type === 'saveRefused' && (e.reason === 'title' || e.reason === 'place'))
        deps.toast(saveRefusalText(e.reason));
    }) ?? null;

  let generation = 0;
  return {
    wiring,
    async afterLoad(save) {
      const gen = ++generation;
      const backlog = deps.backlog?.();
      const resolved = deps.resolved;
      if (!backlog || !resolved) return 0;
      const epoch = backlog.epoch;
      const entries = await historyBacklog(save.history, (id) => resolved(id), { world: save.world });
      // outro jogo/carga começou (ou saiu para o título) enquanto lia: este histórico não vale mais
      if (gen !== generation || deps.backlog?.() !== backlog || backlog.epoch !== epoch) return 0;
      backlog.prepend(entries);
      return entries.length;
    },
    dispose() {
      doc.removeEventListener('keydown', onKey);
      offGame?.();
      if (registry.get(doc) === wiring) registry.delete(doc);
      generation++;
    },
  };
}
