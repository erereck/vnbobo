/**
 * Os SAVES do jogo: gravar (manual, por ação, automático da entrada com a espera entre autosaves), carregar e listar.
 * Extraído de `game-runtime.ts` na F8 (S1, extração mecânica — nada mudou: mesmas regras, mesma ordem, mesmos
 * registros). O armazenamento em si (IndexedDB/memória, chaves, perfil) é o `storage.ts`.
 *
 * Regras de sempre (FORMATO §10.1; `game.ts`): o save manual grava o estado ATUAL (`onEnterApplied: true`); no slot do
 * autosave (`auto…`), o instantâneo de ENTRADA (a não ser com `current` — W17, codigo-02); o autosave da entrada é
 * CALCULADO na entrada e gravado quando o slide ASSENTA (W17, AMIGO-01 — `game-runtime.ts#settleEntry`), com a espera
 * `RUNTIME_CONFIG.autosaveThrottleMs` entre autosaves (o do ponto CARREGADO grava na hora — W15); o `endShow` que volta
 * ao título apaga o autosave do capítulo terminado (W19). Falha ao gravar o autosave = registrada e ignorada.
 *
 * F8.06 (onda 2a, F8_DESENHO §5.3):
 * - `hasSave()` = o índice SÍNCRONO do armazenamento (`SaveStore.hasSave`, `storage.ts`) — a base do `hasSave()` das
 *   expressões (o provedor `GameEvalEnv.saves`).
 * - Miniatura sem captura: TODA gravação (manual, por ação, automática) leva em `SaveData.thumb` a imagem
 *   representativa do slide na tela (`saveThumbAsset`: tela cheia visível, senão o fundo). O slide vem da ENTRADA
 *   (`entryAutosave` recebe o slide resolvido a cada entrada; ele fica lembrado para as gravações seguintes).
 * - Revisita: com `SavesHost.replaying()` verdadeiro (`revisit.ts`, F8.09) nada é gravado — o manual recusa com erro,
 *   a ação `save` e o automático são ignorados (registro).
 *
 * Depois da F8 (PE36): o TÍTULO DESENHADO (`Project.titleSlide`) não é lugar de save — "Continuar" por ele cairia no
 * próprio título. Com o jogo NELE (`GameState.slideId === titleSlide`) nada é gravado: o manual recusa com
 * `TitleSaveRefusedError` (mensagem `TITLE_SAVE_REFUSED_TEXT`, que o player mostra), a ação `save` com slot é
 * ignorada com um registro `warn` que CONTÉM `TITLE_SAVE_REFUSED_TEXT` (o player o mostra como aviso — a ligação de
 * um evento próprio seria do plantão) e o automático não grava (o título é `launcher`: já não era elegível). A
 * sobreposição de pausa não muda `slideId`: o save da pausa desenhada é o slide de BAIXO, como antes. Projeto sem
 * `titleSlide` (todo importado): igual a antes.
 *
 * Depois da F8 (PE40): o mesmo para um CAPÍTULO que não grava (`isSaveablePlace` do formato: `Chapter.saveable`, senão
 * um `launcher` num projeto com `titleSlide` — as telas de menu): o manual lança `PlaceSaveRefusedError`, a ação
 * `save` com slot registra `warn` (com `PLACE_SAVE_REFUSED_TEXT`) e emite `saveRefused 'place'`, o automático e o
 * `writeSave` não gravam; `refusal(state)` é a decisão única (`replay` > `title` > `place`, o `Game.saveBlock()`). O
 * Continuar ignora um save ANTIGO num lugar que não grava: `latest()` (o `load latest`, a base da revisita e do
 * `startChapter`) e `hasSave()` filtram pela regra; o save segue na lista e carrega por escolha explícita (`read`).
 */
import {
  autosaveSlot,
  isAutosaveEligible,
  isSaveablePlace,
  type Chapter,
  type ChapterId,
  type EntryVia,
  type Project,
  type SaveData,
  type SaveSlotId,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { RUNTIME_CONFIG } from '../core/config.ts';
import { snapshotSave } from '../core/save.ts';
import type { GameState } from '../core/state.ts';
import { nowMs } from './frame.ts';
import type { SaveRefusalReason } from './game.ts';
import { saveThumbAsset, type SaveSlotInfo, type SaveStore } from './storage.ts';

/** F8.06: o erro do save manual recusado durante a revisita (a tela de saves já desabilita o Salvar). */
export class ReplaySaveRefusedError extends Error {
  override name = 'ReplaySaveRefusedError';
  constructor() {
    super('revisita em andamento: nada é gravado');
  }
}

/** Depois da F8 (PE36): o aviso de quem tenta gravar no título desenhado (pt-BR, a interface do player). */
export const TITLE_SAVE_REFUSED_TEXT = 'No título não há o que gravar';

/** Depois da F8 (PE36): o erro do save manual recusado no título desenhado (`Project.titleSlide`). */
export class TitleSaveRefusedError extends Error {
  override name = 'TitleSaveRefusedError';
  constructor() {
    super(TITLE_SAVE_REFUSED_TEXT);
  }
}

/** Depois da F8 (PE40): o aviso de quem tenta gravar num capítulo que não grava (as telas de menu; pt-BR). */
export const PLACE_SAVE_REFUSED_TEXT = 'Nesta tela não há o que gravar';

/** Depois da F8 (PE40): o erro do save manual recusado num capítulo que não grava (`isSaveablePlace` do formato). */
export class PlaceSaveRefusedError extends Error {
  override name = 'PlaceSaveRefusedError';
  constructor() {
    super(PLACE_SAVE_REFUSED_TEXT);
  }
}

/** Depois da F8 (PE36): o slide `slide` é o título desenhado do projeto? (sem `titleSlide` = nunca) */
export function isTitleSlide(project: Pick<Project, 'titleSlide'>, slide: string | null | undefined): boolean {
  return project.titleSlide !== undefined && slide !== null && slide !== undefined && slide === project.titleSlide;
}

/**
 * Depois da F8 (PE40): o projeto tem lugar que não grava? (`titleSlide` ou algum `Chapter.saveable: false`). Sem isso
 * (todo importado) as regras do PE40 não mudam nada — e nenhuma busca é feita.
 */
function placeRuled(project: Project): boolean {
  return project.titleSlide !== undefined || project.chapters.some((c) => c.saveable === false);
}

/**
 * Depois da F8 (PE40): o lugar (slide e capítulo) aceita save? A regra do formato (`isSaveablePlace`: nem o título
 * desenhado nem um capítulo que não grava — por padrão, um `launcher` num projeto com `titleSlide`).
 */
export function isSaveablePlaceOf(
  project: Project,
  place: { readonly slideId: string; readonly chapterId?: ChapterId | undefined },
): boolean {
  if (!placeRuled(project)) return true;
  return isSaveablePlace(project, place);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** O que os saves leem e pedem do jogo (`game-runtime.ts`). */
export interface SavesHost {
  readonly storage: SaveStore;
  project(): Project;
  /** O estado do jogo agora (`null` antes de começar). */
  state(): GameState | null;
  /** Relógio de parede dos saves (`GameOptions.clock`). */
  clock(): Date;
  chapterOf(id: ChapterId | undefined): Chapter | undefined;
  log(level: 'warn', message: string): void;
  /** O jogo avisa o player: `{ type: 'saved', slot }`. */
  saved(slot: SaveSlotId): void;
  /** Esquece o autosave da ENTRADA do slide na tela (o `save(auto…, { current: true })` vale no lugar dele). */
  dropEntryAutosave(): void;
  /** Abre o seletor de slots (o `save` sem slot de uma ação). */
  openSaveMenu(): void;
  /**
   * F8.06 (aditivo): uma revisita está rodando (`RevisitSession#state().active`, F8.09)? Com ela nada é gravado.
   * Ausente = nunca (a ligação no `game-runtime.ts` é do arquiteto de plantão).
   */
  replaying?(): boolean;
  /**
   * Depois da F8 (plantão, aditivo): a ação `save` com slot foi recusada (evento `saveRefused` do jogo). Ausente =
   * só o registro `warn`.
   */
  refused?(slot: SaveSlotId, reason: SaveRefusalReason): void;
  /**
   * F8.06 (aditivo): avalia o `visibleWhen` de um objeto do slide na tela (miniatura: a imagem de tela cheia com
   * condição verdadeira conta). Ausente = a imagem com condição só conta se o mundo a mostrou (ligação: plantão).
   */
  visibleWhen?(o: SceneObject): boolean;
}

/** Os saves de UM jogo (um por `GameRuntime`). */
export class GameSaves {
  /**
   * F6 (`SaveAction.label`, W13 onda 2): o nome do local do ponto de save que ABRIU o seletor de slots (`save` sem
   * `slot`) — o `save(slot)` da tela de slots grava com ele; fechar a pausa/o seletor esquece (`closePause`).
   */
  menuSavePlace: string | null = null;
  private readonly host: SavesHost;
  private pendingAutosave: SaveData | null = null;
  private lastAutosaveAt = -Infinity;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** F8.06: o slide (resolvido) da última entrada — de onde sai a miniatura das gravações. */
  private shown: Pick<Slide, 'id' | 'objects' | 'background'> | null = null;

  constructor(host: SavesHost) {
    this.host = host;
  }

  /** F8.06: há uma revisita rodando (nada é gravado)? */
  private replaying(): boolean {
    try {
      return this.host.replaying?.() === true;
    } catch {
      return false;
    }
  }

  /**
   * F8.06: a miniatura de um save (`SaveData.thumb`) — do slide lembrado da entrada, se for o slide do save; o mundo é
   * o do próprio save (o de entrada no automático, o de agora no manual).
   */
  private withThumb(save: SaveData): SaveData {
    const slide = this.shown;
    if (!slide || slide.id !== save.slideId) return save;
    const evalVisible = this.host.visibleWhen?.bind(this.host);
    const thumb = saveThumbAsset(slide, save.world, this.host.project().stage, evalVisible);
    if (thumb !== undefined) save.thumb = thumb;
    return save;
  }

  // ---- gravar ----

  /**
   * Depois da F8 (PE40): gravar o estado `state` seria recusado? `null` = grava; senão o motivo, na precedência
   * `replay` > `title` > `place` (a MESMA decisão de `save`, `saveFromAction` e `Game.saveBlock()`).
   */
  refusal(state: Pick<GameState, 'slideId' | 'chapterId'>): SaveRefusalReason | null {
    if (this.replaying()) return 'replay';
    const project = this.host.project();
    if (isTitleSlide(project, state.slideId)) return 'title';
    if (!isSaveablePlaceOf(project, state)) return 'place';
    return null;
  }

  /** `Game.save` (o estado já conferido pelo jogo). */
  async save(state: GameState, slot: SaveSlotId, opts: { current?: boolean } = {}): Promise<SaveData> {
    if (this.replaying()) throw new ReplaySaveRefusedError();
    // PE36: no título desenhado nada é gravado
    if (isTitleSlide(this.host.project(), state.slideId)) throw new TitleSaveRefusedError();
    // PE40: num capítulo que não grava (as telas de menu de um jogo com título desenhado) também não
    if (!isSaveablePlaceOf(this.host.project(), state)) throw new PlaceSaveRefusedError();
    // F6: o seletor aberto por um ponto de save (`save { label }` sem slot) grava com o nome do local dele
    const place = slot.startsWith('auto') ? undefined : (this.menuSavePlace ?? undefined);
    // W17 (codigo-02): `current` = o estado de AGORA também no slot do autosave (o "Atualizar" da versão nova)
    const save = this.withThumb(
      snapshotSave(
        state,
        this.host.project(),
        slot,
        this.host.clock(),
        slot.startsWith('auto') && opts.current !== true ? 'entry' : 'current',
        place,
      ),
    );
    if (slot.startsWith('auto') && opts.current === true) {
      // o automático da espera (de uma entrada anterior) não pode sobrescrever este depois
      if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
      this.pendingAutosave = null;
      this.host.dropEntryAutosave();
    }
    await this.host.storage.write(save);
    this.host.saved(slot);
    return save;
  }

  /** A ação `save` (`ActionHost.save`): `null` abre o seletor; senão grava NA HORA o estado capturado agora. */
  async saveFromAction(slot: SaveSlotId | null, place?: string): Promise<void> {
    if (slot === null) {
      // F6 (`SaveAction.label`): o nome do local vale para o slot que o jogador escolher no seletor (`save(slot)`);
      // fechar o seletor (`resume`) ou sair do slide esquece
      this.menuSavePlace = place ?? null;
      this.host.openSaveMenu();
      return;
    }
    const state = this.host.state();
    if (!state) return;
    if (this.replaying()) {
      this.host.log('warn', `save "${slot}" ignorado: revisita em andamento (nada é gravado)`);
      this.host.refused?.(slot, 'replay');
      return;
    }
    if (isTitleSlide(this.host.project(), state.slideId)) {
      this.host.log('warn', `save "${slot}" ignorado: ${TITLE_SAVE_REFUSED_TEXT} (Project.titleSlide)`);
      this.host.refused?.(slot, 'title');
      return;
    }
    if (!isSaveablePlaceOf(this.host.project(), state)) {
      this.host.log('warn', `save "${slot}" ignorado: ${PLACE_SAVE_REFUSED_TEXT} (capítulo "${state.chapterId}")`);
      this.host.refused?.(slot, 'place');
      return;
    }
    // captura SÍNCRONA (as ações seguintes da lista não entram no save)
    const save = this.withThumb(
      snapshotSave(
        state,
        this.host.project(),
        slot,
        this.host.clock(),
        slot.startsWith('auto') ? 'entry' : 'current',
        place,
      ),
    );
    await this.writeSave(save);
    this.host.saved(slot);
  }

  /**
   * Autosave na entrada do slide (FORMATO §10.1). `loaded` (W15): a entrada é de um save CARREGADO — a entrada via
   * `load` continua fora do autosave comum, mas o autosave do capítulo passa a ser o ponto carregado (nos slides em que
   * o autosave valeria: nunca `system`/`minigame`/`launcher`), gravado NA HORA (sem a espera entre autosaves): quem
   * carrega e recarrega a página logo depois tem o "Continuar" no save carregado, não no automático de antes. Save de
   * entrada carregado = instantâneo de entrada de novo (o `onEnter` roda uma vez ao continuar); manual = o estado como
   * carregado (`onEnterApplied`); o nome do local do save carregado (`SaveData.label`) vai junto.
   * W17 (AMIGO-01): aqui só se CALCULA (o instantâneo é o da entrada); a gravação espera o slide assentar
   * (`settleEntry`).
   */
  entryAutosave(
    slide: Slide,
    via: EntryVia,
    loaded?: { label?: string },
  ): { save: SaveData; afterLoad: boolean } | null {
    // F8.06: o slide da entrada fica lembrado (a miniatura de toda gravação neste slide sai dele)
    this.shown = slide;
    const state = this.host.state();
    const project = this.host.project();
    if (!state || !project.player.autosave || this.replaying()) return null;
    const chapter = this.host.chapterOf(state.chapterId);
    const where = { slideKind: slide.kind, chapterKind: chapter?.kind };
    const afterLoad = loaded !== undefined && isAutosaveEligible({ ...where, via: 'goto' });
    if (!afterLoad && !isAutosaveEligible({ ...where, via })) return null;
    const slot = autosaveSlot(state.chapterId);
    return {
      save: this.withThumb(snapshotSave(state, project, slot, this.host.clock(), 'entry', loaded?.label)),
      afterLoad,
    };
  }

  /** Grava o autosave (o do ponto carregado na hora; o comum com a espera entre autosaves). */
  queueAutosave(save: SaveData, afterLoad: boolean): void {
    this.pendingAutosave = save;
    const now = nowMs();
    if (afterLoad) {
      if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
      this.lastAutosaveAt = now;
      const s = this.pendingAutosave;
      this.pendingAutosave = null;
      void this.writeSave(s);
      return;
    }
    const wait = this.lastAutosaveAt + RUNTIME_CONFIG.autosaveThrottleMs - now;
    if (wait <= 0) {
      this.lastAutosaveAt = now;
      const s = this.pendingAutosave;
      this.pendingAutosave = null;
      void this.writeSave(s);
    } else if (!this.autosaveTimer) {
      this.autosaveTimer = setTimeout(() => {
        this.autosaveTimer = null;
        this.lastAutosaveAt = nowMs();
        const s = this.pendingAutosave;
        this.pendingAutosave = null;
        if (s) void this.writeSave(s);
      }, wait);
    }
  }

  /** Grava um save (falha = registrada e ignorada; na revisita, nada — F8.06). */
  async writeSave(save: SaveData): Promise<void> {
    if (this.replaying()) return;
    // PE36: nunca um save cujo slide é o título desenhado (o automático de um launcher já não era elegível)
    if (isTitleSlide(this.host.project(), save.slideId)) return;
    // PE40: nem num capítulo que não grava (o automático de um launcher já não era elegível; `saveable: false` num
    // capítulo de história também corta o automático)
    if (!isSaveablePlaceOf(this.host.project(), save)) return;
    try {
      await this.host.storage.write(save);
    } catch (e) {
      this.host.log('warn', `save não gravado (${save.slotId}): ${errorText(e)}`);
    }
  }

  /**
   * `Game.flush` (o app indo para o segundo plano): o autosave que esperava sai da espera — devolvido para o jogo
   * gravar já (SÍNCRONO: a espera é cancelada na hora).
   */
  takePendingAutosave(): SaveData | null {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = null;
    const pending = this.pendingAutosave;
    this.pendingAutosave = null;
    return pending;
  }

  /**
   * W19 (fechamento; pedido 3 do grupo editor): o `endShow` do fim do capítulo voltou à tela de título — o autosave do
   * capítulo (pendente ou gravado) é o slide do FIM, e "Continuar" por ele levava ao fim e o toque, ao título de novo
   * (laço). Ele sai: o pendente é descartado e o gravado, apagado. Saves manuais, `quick` e os automáticos de OUTROS
   * capítulos ficam (o "Continuar" vai ao mais recente deles). Falha ao apagar = registrada e ignorada.
   */
  async forgetFinishedAutosave(chapter: ChapterId): Promise<void> {
    const slot = autosaveSlot(chapter);
    if (this.pendingAutosave?.slotId === slot) {
      this.pendingAutosave = null;
      if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    try {
      await this.host.storage.remove(slot);
    } catch (e) {
      this.host.log('warn', `autosave do fim não apagado (${slot}): ${errorText(e)}`);
    }
  }

  // ---- carregar e listar ----

  /** O save mais novo (do projeto, ou do capítulo — `opts.chapter`), ou `null`. */
  latest(opts?: { chapter?: ChapterId }): Promise<SaveData | null> {
    const project = this.host.project();
    if (!placeRuled(project)) return opts ? this.host.storage.latest(opts) : this.host.storage.latest();
    // PE40: só os saves num lugar que grava — o Continuar (`load latest`) e a base da revisita/`startChapter` ignoram
    // um save ANTIGO que caiu numa tela de menu (ele segue na lista e carrega por escolha explícita)
    const accept = (i: SaveSlotInfo): boolean => isSaveablePlace(project, i);
    return this.host.storage.latest(opts?.chapter !== undefined ? { chapter: opts.chapter, accept } : { accept });
  }

  /** O save de um slot, ou `null`. */
  read(slot: SaveSlotId): Promise<SaveData | null> {
    return this.host.storage.read(slot);
  }

  /** Os saves gravados (metadados de cada slot). */
  list(): Promise<SaveSlotInfo[]> {
    return this.host.storage.list();
  }

  /**
   * Há algum save (manual, `quick` ou automático)? A base SÍNCRONA do `hasSave()` das expressões (o provedor
   * `GameEvalEnv.saves`, ligado no `game-runtime.ts`). F8.06: o índice em memória do armazenamento
   * (`SaveStore.hasSave` — carregado ao abrir, atualizado a cada gravação e remoção); armazenamento sem índice = `false`.
   */
  hasSave(): boolean {
    const storage = this.host.storage;
    const any = storage.hasSave?.() ?? false;
    // PE40: um save que caiu num lugar que não grava (save ANTIGO numa tela de menu) não conta — o Continuar do título
    // desenhado (`enabledWhen: "hasSave()"`) não leva a ele. Projeto sem a regra, ou índice ausente: como antes.
    const project = this.host.project();
    if (!any || !placeRuled(project)) return any;
    const index = storage.indexed?.();
    if (!index) return any;
    return index.some((i) => isSaveablePlace(project, i));
  }
}
