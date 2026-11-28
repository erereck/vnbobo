/**
 * Store do editor (zustand, sem React aqui — `app/env.tsx` dá os hooks).
 *
 * Fonte única do estado EDITÁVEL: documento + história + seleção + gravação. A interface só lê
 * daqui e só muda o documento por `dispatch(comando, args)` (docs/EDITOR.md §4). Estado de
 * VISÃO (aba da faixa, zoom, painéis) também mora aqui para os atalhos e os testes enxergarem,
 * mas nunca entra na história.
 *
 * Três protocolos que toda tarefa respeita (docs/EDITOR.md §4.7):
 * - **Abertura com época** (`epoch`): cada `open`/`close` incrementa; leituras atrasadas de uma
 *   abertura anterior (`hydrate`/`setLoading` com a época velha) são IGNORADAS.
 * - **Edições pendentes** (`registerFlush`/`flushPending`): campos que guardam texto digitado
 *   fora do documento (Anotações, Tiptap, caixas do Formatar) registram um "descarregar"; ele roda
 *   antes de desfazer/refazer, trocar de slide, comandos de interface, gravar, prévia e ao sair.
 * - **Gravação por instantâneo** (`saveSnapshot` → gravar → `markSaved(snapshot, historyId)`): o
 *   que mudou DURANTE a gravação continua sujo.
 *
 * E mais (E01):
 * - **Transação** (`begin(label)` → `preview` → `commit`/`cancel` — `transaction.ts`): gestos e
 *   janelas com "Cancelar" viram UMA entrada; e **lote** (`dispatchBatch`): vários comandos numa
 *   entrada (Substituir em todos os slides).
 * - **Aviso de links relativos** depois de cada comando que muda a sequência de slides
 *   (`relativeLinkNotice`), com a AÇÃO "Fixar destino antigo" na mensagem (`runMessageAction`).
 * - **Índice de referências aquecido** em fatias ociosas (`createRefsWarmer`) depois de abrir.
 * - **Uma mensagem por gesto** (`EditorMessage`): avisos do comando, aviso de links relativos e o
 *   `notify` da interface logo depois do `dispatch` viram UMA mensagem (a barra mostra a última).
 */
import { applyPatches, type Patch } from 'immer';
import { newUlid as formatUlid, type JsonValue, type ObjectId, type SectionFile, type TableId } from '@vnbobo/format';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { CommandError, commandLabel, runCommand, type DocCommand } from './command.ts';
import { fixRelativeLinks } from './commands/slides.ts';
import {
  emptyHistory,
  pushEntry,
  takeRedo,
  takeUndo,
  topId,
  type History,
  type HistoryEntry,
  HISTORY_DEFAULTS,
} from './history.ts';
import { hydrateData, hydrateFiles, hydrateSections, reuseSaved, withLoadedFrom, type EditorDoc } from './model.ts';
import {
  browserIdleScheduler,
  createRefsWarmer,
  isRefsWarm,
  relativeLinkChanges,
  relativeLinkNotice,
  type IdleScheduler,
  type RefsWarmer,
} from './refs.ts';
import { EMPTY_SELECTION, normalizeSelection, type Selection } from './selection.ts';
import { runBatch, startTx, txApply, txHydrate, txNet, type BatchStep, type TxState } from './transaction.ts';

/**
 * Abas da faixa de opções (docs/EDITOR.md §3.2), inclusive as CONTEXTUAIS (aparecem com a
 * seleção). Lista completa do v1 — acrescentar uma é pedido ao arquiteto do editor.
 */
export type RibbonTabId =
  | 'home'
  | 'insert'
  | 'draw'
  | 'design'
  // Efeitos Artísticos (27/10, docs/EFEITOS_ARTISTICOS.md §3.1): aba não contextual entre Design e Transições
  | 'artisticEffects'
  | 'transitions'
  | 'animations'
  | 'slideshow'
  | 'game'
  | 'view'
  | 'developer'
  | 'shapeFormat'
  | 'pictureFormat'
  | 'playback'
  // F6 (L01): guia contextual "Componente" (a seleção é a raiz ou parte de um componente)
  | 'component';

/** Modo de exibição (F6: além dos da janela, o ID de um `VIEW_MODES` de tarefa — `map`). */
export type ViewModeId = 'normal' | 'sorter' | (string & {});

/** Painéis de tarefas à direita (um por vez, como no PowerPoint). Lista completa do v1. */
export type TaskPaneId =
  'selection' | 'format' | 'animation' | 'actions' | 'variables' | 'music' | 'find' | 'verify' | 'inspector';

/** Onde o foco do teclado está (decide o que Ctrl+D/Delete fazem, como no PowerPoint). */
export type EditorFocus = 'slides' | 'canvas';

/** Prévia aberta (E12): do começo do jogo, do começo do capítulo, do slide atual. */
export type PreviewMode = 'game' | 'chapter' | 'current';

/**
 * Perfil de teclado (docs/EDITOR.md §3.6): os atalhos do PowerPoint em PORTUGUÊS (Ctrl+N =
 * negrito, Ctrl+S = sublinhado, Ctrl+B = salvar, Ctrl+T = selecionar tudo…) ou em INGLÊS
 * (Ctrl+B = negrito, Ctrl+S = salvar…). Arquivo › Opções (E03); padrão `pt` até o Erick e o
 * amigo confirmarem no PowerPoint deles (PLANO_F4, pergunta 6).
 */
export type KeyboardProfile = 'pt' | 'en';
export const DEFAULT_KEYBOARD_PROFILE: KeyboardProfile = 'pt';

export interface ViewState {
  ribbonTab: RibbonTabId;
  ribbonCollapsed: boolean;
  /** Letras de atalho (KeyTips) visíveis — Alt (E03). */
  keyTips: boolean;
  /**
   * Modo de exibição: Normal ou Classificação de Slides (E04) — ou, F6, o ID de um modo de uma tarefa (`VIEW_MODES`,
   * `app/view-modes.ts`: o Mapa do Jogo = `map`).
   */
  mode: ViewModeId;
  /** `fit` = Ajustar à janela; número = fator (1 = 100 %). */
  zoom: 'fit' | number;
  /** Fator efetivo medido pelo palco (para a barra de status). */
  effectiveZoom: number;
  taskPane: TaskPaneId | null;
  notesVisible: boolean;
  focus: EditorFocus;
  /** Seções recolhidas na faixa de miniaturas. */
  collapsed: readonly string[];
  /** Guia Desenvolvedor (oculta por padrão — DECISOES #11). */
  developer: boolean;
  /** Exibir › Mostrar Objetos Ocultos (só no editor; E05). */
  showHidden: boolean;
  /** Exibir › Guias / Réguas (E06). */
  guides: boolean;
  rulers: boolean;
  /** Ferramenta ativa do palco (`select` padrão; `insert:<preset>`, `draw`… — E05/E08). */
  tool: string;
  /** Objeto em modo Cortar (E05) ou com o texto em edição no lugar (E09). */
  cropping: ObjectId | null;
  editingText: ObjectId | null;
  /** Prévia F5 aberta (E12): os atalhos só valem no escopo `preview` (Esc fecha). */
  preview: PreviewMode | null;
  /**
   * Janelas MODAIS abertas (Backstage, Localizar/Substituir, Configurações de Ação, Salvar
   * como…), a de cima por último — `openModal(id)`. Com alguma aberta, o documento está
   * escondido/bloqueado: só atalhos `global` ou de escopo `modal` valem (Ctrl+D/Delete não agem
   * no slide por trás da janela). Cada entrada é `<id>#<n>` (a mesma janela aberta duas vezes
   * fecha uma por vez); `topModal(view)` dá o ID da de cima.
   */
  modals: readonly string[];
  /** Perfil de teclado (atalhos do PowerPoint em português ou em inglês). */
  keyboardProfile: KeyboardProfile;
  /**
   * Estado de visão de uma ÁREA sem campo próprio aqui (`ext[<área>]`, com acessor tipado no
   * arquivo da tarefa, ex. `src/thumbnails/view.ts`). Evita pedido ao E01 por campo novo.
   */
  ext: Readonly<Record<string, unknown>>;
}

export const DEFAULT_VIEW: ViewState = {
  ribbonTab: 'home',
  ribbonCollapsed: false,
  keyTips: false,
  mode: 'normal',
  zoom: 'fit',
  effectiveZoom: 1,
  taskPane: null,
  notesVisible: true,
  focus: 'slides',
  collapsed: [],
  developer: false,
  showHidden: false,
  guides: false,
  rulers: false,
  tool: 'select',
  cropping: null,
  editingText: null,
  preview: null,
  modals: [],
  keyboardProfile: DEFAULT_KEYBOARD_PROFILE,
  ext: {},
};

/** ID da janela modal de cima (`null` = nenhuma). */
export function topModal(view: Pick<ViewState, 'modals'>): string | null {
  const top = view.modals[view.modals.length - 1];
  return top === undefined ? null : top.slice(0, top.lastIndexOf('#'));
}

/**
 * Ação de uma mensagem (o botão da barra: "Fixar destino antigo"). É um COMANDO do documento com
 * os argumentos prontos — `runMessageAction(id)` despacha (desfazível como qualquer outro).
 */
export interface MessageAction {
  /** Texto do botão (pt-BR). */
  label: string;
  command: DocCommand<never>;
  args: unknown;
}

/**
 * Mensagem da barra. A barra mostra a ÚLTIMA, então o store junta numa mensagem só tudo o que um
 * GESTO diz (docs/EDITOR.md §8.7 — "a barra mostra"): os avisos do comando (`ctx.warn`), o aviso
 * de links relativos e o que a interface avisar com `notify` LOGO depois de despachar (no mesmo
 * turno síncrono, sem outra ação do store no meio — ex. "65 links… agora levam ao slide 126"
 * depois do Delete). O texto da interface vem primeiro (o resultado principal), os avisos do
 * comando depois; nível = o mais grave.
 */
export interface EditorMessage {
  id: number;
  level: 'info' | 'warning' | 'error';
  text: string;
  /** Botão da mensagem (o E03 desenha na barra). */
  action?: MessageAction;
  /**
   * Entrada da história que GEROU a mensagem (avisos `ctx.warn`, o de links relativos e o
   * `notify` do mesmo gesto). Desfazer essa entrada tira a mensagem (o texto deixou de ser verdade
   * e o botão não vale mais); abrir ou fechar o projeto tira todas as que têm entrada ou botão.
   */
  historyId?: number;
  /**
   * Época do documento (`EditorState.epoch`) quando a mensagem saiu (W17, AMIGO-04). A mensagem SOLTA continua
   * atravessando a troca de projeto (regra acima), mas a barra de status não mostra a INFORMAÇÃO de outra época: a
   * confirmação de um projeto (dada com o Backstage aberto, sem barra à vista) não aparece por cima do outro.
   */
  epoch?: number;
}

/** Transação aberta (`begin`): prévias sem história → UMA entrada ou nada (`transaction.ts`). */
export interface Transaction {
  readonly label: string;
  /** Aberta (nem confirmada nem cancelada — inclusive por `dispatch`/`undo`/abrir outro projeto). */
  readonly active: boolean;
  /** Prévias com efeito aplicadas até agora. */
  readonly steps: number;
  /**
   * Aplica um comando como PRÉVIA: o documento mostrado muda, a história não. Recusado
   * (`CommandError`) = mensagem na barra e `null` (as prévias anteriores ficam). Transação já
   * encerrada = `null`.
   */
  preview<A>(cmd: DocCommand<A>, args: A): EditorDoc | null;
  /**
   * UMA entrada com a soma das prévias (rótulo da transação, ou `label`). `false` = nada mudou
   * (ou a transação já tinha acabado).
   */
  commit(opts?: { label?: string; coalesceKey?: string }): boolean;
  /** Volta ao documento e à seleção de antes do `begin` (mesma referência do documento). */
  cancel(): void;
}

export interface LoadProgress {
  /** Seções lidas / total. */
  done: number;
  total: number;
  errors: readonly string[];
}

export interface EditorState {
  doc: EditorDoc | null;
  /** Documento na última gravação (mudanças = `changedSince(savedDoc, doc)`). */
  savedDoc: EditorDoc | null;
  /** `topId(history)` na última gravação: o título mostra "•" quando difere. */
  cleanId: number;
  history: History;
  selection: Selection;
  /** Nome da origem aberta (pasta, projeto local, fixture) — só para mostrar. */
  sourceLabel: string | null;
  /** Época da abertura atual (cresce a cada `open`/`close`). */
  epoch: number;
  loading: LoadProgress | null;
  view: ViewState;
  messages: readonly EditorMessage[];
}

export interface DispatchOptions {
  /** Funde com a entrada anterior de mesma chave dentro de `coalesceMs`. */
  coalesceKey?: string;
  /**
   * Avisar os links relativos (`next`/`prev` explícitos) que mudaram de destino (padrão true —
   * docs/EDITOR.md §8.7). `false` para quem já avisa por conta própria.
   */
  relativeLinks?: boolean;
}

/** O que gravar e como marcar depois (`markSaved(snapshot.doc, snapshot.historyId)`). */
export interface SaveSnapshot {
  doc: EditorDoc;
  /** Documento gravado ANTES (base do `changedSince`). */
  saved: EditorDoc;
  historyId: number;
  epoch: number;
}

export interface EditorActions {
  /**
   * Começa uma abertura: nova época JÁ (leituras atrasadas da abertura anterior passam a ser
   * ignoradas), documento atual intacto até o `open`. Devolve a época desta abertura.
   */
  beginOpen(): number;
  /**
   * Abre um documento (zera história e seleção). Com `epoch` (de `beginOpen`): recusa (devolve
   * -1) se outra abertura começou depois. Devolve a época do documento aberto.
   */
  open(doc: EditorDoc, sourceLabel?: string, epoch?: number): number;
  /**
   * Acrescenta seções lidas (fora da história). `epoch` diferente da atual = leitura de uma
   * abertura anterior: ignorada (devolve false).
   */
  hydrate(files: readonly SectionFile[], epoch?: number): boolean;
  /**
   * F6: acrescenta TABELAS lidas (`EditorDoc.data`, fora da história — como `hydrate`): no documento, no gravado
   * e numa transação aberta. Tabela já lida não é trocada. `epoch` de outra abertura = ignorado (`false`).
   */
  hydrateData(tables: Readonly<Record<TableId, JsonValue>>, epoch?: number): boolean;
  /** F6: acrescenta o TEXTO de scripts lidos (`EditorDoc.files`), como `hydrateData`. */
  hydrateFiles(files: Readonly<Record<string, string>>, epoch?: number): boolean;
  /** Progresso da carga; ignorado se `epoch` for de outra abertura. */
  setLoading(progress: LoadProgress | null, epoch?: number): void;
  /**
   * Roda um comando. `false` = recusado (a mensagem vai para `messages`) ou sem efeito (sem
   * patches = sem entrada na história).
   */
  dispatch<A>(cmd: DocCommand<A>, args: A, opts?: DispatchOptions): boolean;
  /**
   * Vários comandos como UMA entrada (`label`): cada passo vê o documento do anterior; um passo
   * recusado recusa o lote inteiro (nada aplicado, mensagem na barra). `false` = recusado ou sem
   * efeito.
   */
  dispatchBatch(label: string, steps: readonly BatchStep[], opts?: DispatchOptions): boolean;
  /**
   * Abre uma TRANSAÇÃO (`transaction.ts`): prévias sem história, depois UMA entrada (`commit`) ou
   * nada (`cancel`). Uma transação ainda aberta é confirmada antes (nada se perde).
   */
  begin(label: string): Transaction;
  /** Há transação aberta (com ou sem prévias)? */
  inTransaction(): boolean;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Rótulos para "Desfazer X"/"Refazer X". */
  undoLabel(): string | null;
  redoLabel(): string | null;
  isDirty(): boolean;
  /** Descarrega as edições pendentes e tira o instantâneo a gravar (`null` sem documento). */
  saveSnapshot(): SaveSnapshot | null;
  /**
   * Marca como gravado. Sem argumentos: o documento ATUAL. Com o instantâneo de `saveSnapshot`:
   * só o que foi gravado — edições feitas durante a gravação continuam sujas. Instantâneo de
   * outra época (projeto trocado no meio) é ignorado.
   */
  markSaved(snapshot?: Pick<SaveSnapshot, 'doc' | 'historyId'> & { epoch?: number; saved?: EditorDoc }): void;
  /**
   * Registra quem guarda edição PENDENTE fora do documento (texto digitado ainda não
   * despachado). O `flush` deve despachar o pendente (com a coalescência de sempre) e ficar
   * limpo. Devolve o "desregistrar".
   */
  registerFlush(flush: () => void): () => void;
  /** Roda todos os `flush` registrados (antes de desfazer, gravar, prévia, trocar de slide…). */
  flushPending(): void;
  select(sel: Partial<Selection>): void;
  setView(patch: Partial<ViewState>): void;
  /** `view.ext[area] = value` (estado de visão de uma tarefa — ver `ViewState.ext`). */
  setViewExt(area: string, value: unknown): void;
  /**
   * Abre uma janela modal (`view.modals`): descarrega o pendente e devolve o "fechar" (chamar
   * mais de uma vez não faz mal). As janelas de cada tarefa (`*.overlay.tsx`) usam isto — nenhuma
   * edita App.tsx/shortcuts.ts para bloquear as teclas do documento.
   */
  openModal(id: string): () => void;
  /**
   * Mensagem na barra. Chamado LOGO depois de um `dispatch`/`dispatchBatch`/`commit` aplicado (no
   * mesmo turno síncrono, sem outra ação do store no meio), é o resultado daquele gesto: entra na
   * MESMA mensagem dos avisos do comando e sai com o desfazer da entrada (ver `EditorMessage`).
   * Aviso que NÃO é do gesto e precisa sobreviver ao Ctrl+Z: depois de um limite de turno (`await`)
   * ou de outra ação do store. Regra anunciada em packages/editor/CONTRACT.md (E01 › API).
   */
  notify(level: EditorMessage['level'], text: string, action?: MessageAction): void;
  /**
   * Junta um texto à mensagem da entrada `historyId` da história — DENTRO ou DEPOIS do gesto (W9, pedidos 6 da V02
   * e 8 da V05): a frase que custa calcular (o alcance de uma edição do layout) sai fora do quadro e vai para a MESMA
   * mensagem do comando, mesmo que o gesto já tenha fechado (uma janela que fecha no mesmo clique encerra o gesto).
   * No gesto da entrada = `notify`. Fora dele: o texto vai para o fim da mensagem daquela entrada (ou uma nova, com
   * o `historyId` — sai com o Ctrl+Z dela); com botão, e a mensagem já tendo um, outra mensagem da mesma entrada.
   * Entrada que não está aplicada (desfeita, ou fora da história) = nada (`false`).
   */
  noteEntry(historyId: number, level: EditorMessage['level'], text: string, action?: MessageAction): boolean;
  dismiss(id: number): void;
  /** Roda o botão da mensagem (`EditorMessage.action`) e a fecha. `false` = sem ação ou recusado. */
  runMessageAction(id: number): boolean;
  /** O índice de referências (e de links relativos) de todos os slides carregados está pronto. */
  refsReady(): boolean;
  /**
   * Muda o documento FORA da história (um fato que não é edição do usuário: o ID da pasta no Salvar como,
   * a versão do conteúdo que já foi ao ar no Publicar): `recipe` dá o documento novo e `rewritePatch`
   * reescreve CADA patch das entradas de desfazer/refazer que traria o valor velho de volta (nenhum
   * Ctrl+Z/Ctrl+Y o devolve). O documento gravado continua o do disco e nenhum ponto da história passa
   * a ser o gravado (`cleanId` = -1): fica sujo até a próxima gravação. `recipe` devolvendo o MESMO
   * documento = só a história é reescrita (e o estado limpo fica). Com uma TRANSAÇÃO aberta (as prévias
   * guardam o documento de antes) recusa — devolve `false` e quem chama usa um comando. Sem documento =
   * `false`. (Pedidos E13 (9) / E02 (8), entregues pela V02.)
   */
  rebaseOutsideHistory(recipe: (doc: EditorDoc) => EditorDoc, rewritePatch: (p: Patch) => Patch): boolean;
  close(): void;
}

export type EditorStore = StoreApi<EditorState & EditorActions>;

export interface EditorStoreOptions {
  /** Relógio (testes). */
  now?: () => number;
  /** Gerador de ULID (testes determinísticos). */
  newUlid?: () => string;
  historyLimit?: number;
  coalesceMs?: number;
  /**
   * Agendador ocioso do aquecimento do índice de referências (`createRefsWarmer`). Padrão: o
   * `requestIdleCallback` do navegador; fora dele (Node, testes) não aquece. `null` = desligado.
   */
  idle?: IdleScheduler | null;
}

export function createEditorStore(opts: EditorStoreOptions = {}): EditorStore {
  const now = opts.now ?? (() => Date.now());
  const ulid = opts.newUlid ?? (() => formatUlid());
  const coalesceMs = opts.coalesceMs ?? HISTORY_DEFAULTS.coalesceMs;
  let messageId = 0;
  const flushers = new Set<() => void>();
  let flushing = false;
  let modalSeq = 0;
  /** Transação aberta (`begin`) — fora do estado do zustand: a prévia já atualiza `doc`. */
  let tx: (TxState & { readonly seq: number }) | null = null;
  let txSeq = 0;
  const schedule = opts.idle === undefined ? browserIdleScheduler() : opts.idle;
  const warmer: RefsWarmer | null = schedule ? createRefsWarmer(schedule) : null;

  /**
   * GESTO em curso (`EditorMessage`): a entrada que um `dispatch`/lote/`commit` acabou de aplicar
   * e a mensagem dela. Vale até o fim do turno síncrono (microtarefa) ou até a próxima ação do
   * store (qualquer `set` fora do próprio `post` também encerra) — o `notify` que chega antes é o
   * resultado do mesmo gesto e entra na mesma mensagem. Mutável de propósito: a microtarefa
   * confere a IDENTIDADE do gesto que abriu.
   */
  interface Turn {
    historyId: number;
    /** Mensagem do gesto na barra (`null` = nenhuma ainda). */
    messageId: number | null;
    /** Textos da interface (`notify` do mesmo gesto), na ordem. */
    ui: string[];
    /** Avisos do comando + o de links relativos (`null` = nenhum). */
    command: string | null;
  }
  let turn: Turn | null = null;
  /** Dentro do `set` das mensagens do próprio gesto (não encerra o gesto). */
  let posting = false;
  const endTurn = (): void => void (turn = null);
  function openTurn(t: Turn | null): void {
    turn = t;
    if (t) queueMicrotask(() => void (turn === t && (turn = null)));
  }
  const SEVERITY: Record<EditorMessage['level'], number> = { info: 0, warning: 1, error: 2 };

  /**
   * Documento depois de desfazer/refazer. O `applyPatches` do Immer COPIA os valores (um slide
   * restaurado é igual, mas outra referência): quando a história volta exatamente ao ponto da
   * última gravação, usa o documento GRAVADO — as referências voltam a bater, `changedSince` fica
   * vazio e miniaturas/índices não são refeitos à toa.
   */
  function landing(
    state: Pick<EditorState, 'savedDoc' | 'cleanId'>,
    doc: EditorDoc,
    patches: HistoryEntry['patches'],
    next: History,
  ): EditorDoc {
    const { savedDoc, cleanId } = state;
    if (savedDoc && topId(next) === cleanId) return savedDoc;
    const applied = applyPatches(doc, patches as Parameters<typeof applyPatches>[1]);
    if (!savedDoc) return applied;
    // o que voltou IGUAL ao gravado reaproveita a referência dele (changedSince exato)
    const slides = new Set<string>();
    const data = new Set<TableId>();
    let project = false;
    for (const p of patches) {
      if (p.path[0] === 'project') project = true;
      else if (p.path[0] === 'slides' && typeof p.path[1] === 'string') slides.add(p.path[1]);
      else if (p.path[0] === 'data' && typeof p.path[1] === 'string') data.add(p.path[1]);
    }
    return reuseSaved(applied, savedDoc, { slides, project, data });
  }

  const store = createStore<EditorState & EditorActions>()((set, get) => {
    /** Troca as mensagens SEM encerrar o gesto em curso. */
    function setMessages(messages: readonly EditorMessage[]): void {
      posting = true;
      try {
        set({ messages });
      } finally {
        posting = false;
      }
    }

    /** Acrescenta uma mensagem à barra (as 5 mais novas ficam). Devolve o ID. */
    function post(
      level: EditorMessage['level'],
      text: string,
      extra: Omit<EditorMessage, 'id' | 'level' | 'text'>,
    ): number {
      const msg: EditorMessage = { id: ++messageId, level, text, epoch: get().epoch, ...extra };
      setMessages([...get().messages.slice(-4), msg]);
      return msg.id;
    }

    /**
     * `notify` dentro do gesto em curso: o texto entra na MESMA mensagem (texto da interface
     * primeiro, avisos do comando depois; nível = o mais grave). Dois botões não cabem numa
     * mensagem: o segundo vira outra mensagem (da mesma entrada). `false` = não há gesto.
     */
    function joinTurn(level: EditorMessage['level'], text: string, action: MessageAction | undefined): boolean {
      const t = turn;
      if (!t || topId(get().history) !== t.historyId) return false;
      const messages = get().messages;
      const cur = t.messageId === null ? undefined : messages.find((m) => m.id === t.messageId);
      if (cur?.action && action) {
        t.messageId = post(level, text, { historyId: t.historyId, action });
        t.ui = [text];
        t.command = null;
        return true;
      }
      t.ui.push(text);
      const joined = [...t.ui, ...(t.command !== null ? [t.command] : [])].join(' ');
      if (!cur) {
        t.messageId = post(level, joined, { historyId: t.historyId, ...(action ? { action } : {}) });
        return true;
      }
      const merged: EditorMessage = {
        ...cur,
        level: SEVERITY[level] > SEVERITY[cur.level] ? level : cur.level,
        text: joined,
        ...(action ? { action } : {}),
      };
      setMessages(messages.map((m) => (m.id === cur.id ? merged : m)));
      return true;
    }

    /**
     * Tira as mensagens de entradas da história que não estão mais aplicadas (desfeitas): os IDs
     * das entradas crescem ao longo de `past`, então "acima do topo" = desfeita (ou fundida numa
     * coalescência que foi desfeita).
     */
    function dropUndoneMessages(history: History): void {
      const top = topId(history);
      const messages = get().messages;
      const kept = messages.filter((m) => m.historyId === undefined || m.historyId <= top);
      if (kept.length !== messages.length) set({ messages: kept });
    }

    /** Mensagens que não sobrevivem à troca de documento (geradas por comando ou com botão). */
    const outlivesDocument = (m: EditorMessage): boolean => m.historyId === undefined && !m.action;

    /**
     * Empilha uma mudança já calculada (comando, lote ou transação): documento novo, seleção
     * normalizada e UMA mensagem com os avisos dos comandos e o aviso de links relativos (com
     * "Fixar destino antigo") — com o ID da entrada (desfazer a entrada tira a mensagem). Devolve
     * o gesto (quem chamou abre com `openTurn` para o `notify` seguinte entrar na mesma mensagem).
     */
    function apply(
      before: EditorDoc,
      after: EditorDoc,
      change: { patches: HistoryEntry['patches']; inverse: HistoryEntry['inverse'] },
      label: string,
      selectionBefore: Selection,
      selection: Selection | null,
      messages: readonly string[],
      dopts: DispatchOptions | undefined,
      notes: readonly string[] = [],
    ): Turn {
      const selectionAfter = normalizeSelection(after, selection ?? get().selection, before);
      const history = pushEntry(
        get().history,
        {
          label,
          patches: change.patches,
          inverse: change.inverse,
          selectionBefore,
          selectionAfter,
          at: now(),
          ...(dopts?.coalesceKey !== undefined ? { coalesceKey: dopts.coalesceKey } : {}),
        },
        coalesceMs,
      );
      set({ doc: after, selection: selectionAfter, history });
      const historyId = topId(history);
      const texts = [...messages];
      let action: MessageAction | undefined;
      if (dopts?.relativeLinks !== false) {
        const notice = relativeLinkNotice(after, relativeLinkChanges(before, after));
        if (notice) {
          // por último: o botão da mensagem é dele
          texts.push(notice.text);
          action = {
            label: 'Fixar destino antigo',
            command: fixRelativeLinks as DocCommand<never>,
            args: { links: notice.fixes },
          };
        }
      }
      const command = texts.length ? texts.join(' ') : null;
      // W17 (erick-11): só confirmações (`ctx.info`) = ícone de informação; qualquer aviso junto = aviso
      const level = action || texts.some((t) => !notes.includes(t)) ? 'warning' : 'info';
      const id = command === null ? null : post(level, command, { historyId, ...(action ? { action } : {}) });
      return { historyId, messageId: id, ui: [], command };
    }

    /** Fecha a transação aberta confirmando as prévias (uma entrada). `null` = nada mudou. */
    function commitTx(o?: { label?: string; coalesceKey?: string }): Turn | null {
      const t = tx;
      if (!t) return null;
      tx = null;
      const net = txNet(t);
      if (!net) return null;
      return apply(
        t.base,
        t.doc,
        net,
        o?.label ?? t.label,
        t.selectionBefore,
        get().selection,
        t.messages,
        { ...(o?.coalesceKey !== undefined ? { coalesceKey: o.coalesceKey } : {}) },
        t.notes,
      );
    }

    /**
     * F6: hidrata tabelas/scripts (`fn`) no documento, no gravado e numa transação aberta — o mesmo protocolo das
     * seções (`hydrate`): sem prévias, a transação continua com UM documento (base = doc).
     */
    function hydrateWith(fn: (d: EditorDoc) => EditorDoc, epoch: number | undefined): boolean {
      const { doc, savedDoc } = get();
      if (!doc || (epoch !== undefined && epoch !== get().epoch)) return false;
      endTurn();
      try {
        const next = fn(doc);
        const saved = savedDoc ? fn(savedDoc) : next;
        if (tx) {
          const t = tx;
          const shown = t.doc === doc ? next : fn(t.doc);
          tx = t.doc === t.base ? { ...t, base: shown, doc: shown } : { ...t, base: fn(t.base), doc: shown };
        }
        if (next !== doc || saved !== savedDoc) set({ doc: next, savedDoc: saved });
        return true;
      } catch (e) {
        get().notify('error', (e as Error).message);
        return false;
      }
    }

    /** Fecha a transação aberta voltando ao documento e à seleção de antes. */
    function cancelTx(): boolean {
      const t = tx;
      if (!t) return false;
      tx = null;
      if (t.doc === t.base) return false;
      set({ doc: t.base, selection: normalizeSelection(t.base, t.selectionBefore, t.doc) });
      return true;
    }

    return {
      doc: null,
      savedDoc: null,
      cleanId: 0,
      history: emptyHistory(opts.historyLimit),
      selection: EMPTY_SELECTION,
      sourceLabel: null,
      epoch: 0,
      loading: null,
      view: DEFAULT_VIEW,
      messages: [],

      beginOpen() {
        const epoch = get().epoch + 1;
        set({ epoch, loading: null });
        return epoch;
      },

      open(doc, sourceLabel, requested) {
        if (requested !== undefined && requested !== get().epoch) return -1;
        endTurn();
        // o pendente (e uma transação aberta) vão para o documento ANTERIOR (quem troca de
        // projeto pergunta se grava — E02)
        get().flushPending();
        commitTx();
        const epoch = requested ?? get().epoch + 1;
        set({
          doc,
          savedDoc: doc,
          cleanId: 0,
          history: emptyHistory(opts.historyLimit),
          selection: normalizeSelection(doc, EMPTY_SELECTION),
          sourceLabel: sourceLabel ?? null,
          epoch,
          loading: null,
          // avisos e botões do projeto anterior não valem para este (a história recomeça do 1)
          messages: get().messages.filter(outlivesDocument),
        });
        return epoch;
      },

      hydrate(files, epoch) {
        const { doc, savedDoc, selection } = get();
        if (!doc || (epoch !== undefined && epoch !== get().epoch)) return false;
        endTurn();
        try {
          const next = hydrateSections(doc, files);
          // o documento gravado recebe as MESMAS referências: a seção não fica "suja".
          const saved = savedDoc ? hydrateSections(savedDoc, files) : next;
          // transação aberta: a seção entra nos dois documentos; sem prévias eles continuam o
          // MESMO objeto (senão "sujo", Desfazer e o rótulo contariam uma prévia que não houve)
          if (tx) tx = { ...txHydrate(tx, files, next), seq: tx.seq };
          set({ doc: next, savedDoc: saved, selection: normalizeSelection(next, selection, doc) });
          return true;
        } catch (e) {
          get().notify('error', (e as Error).message);
          return false;
        }
      },

      hydrateData(tables, epoch) {
        return hydrateWith((d) => hydrateData(d, tables), epoch);
      },

      hydrateFiles(files, epoch) {
        return hydrateWith((d) => hydrateFiles(d, files), epoch);
      },

      setLoading(progress, epoch) {
        if (epoch !== undefined && epoch !== get().epoch) return;
        set({ loading: progress });
      },

      dispatch(cmd, args, dopts) {
        endTurn();
        // uma transação aberta é confirmada antes: o comando parte do que o usuário vê
        commitTx();
        const { doc, selection } = get();
        if (!doc) return false;
        let result;
        try {
          result = runCommand(doc, cmd, args, { selection, newUlid: ulid, now: now() });
        } catch (e) {
          if (e instanceof CommandError) {
            get().notify('warning', e.message);
            return false;
          }
          throw e;
        }
        if (!result.patches.length) return false;
        openTurn(
          apply(
            doc,
            result.doc,
            result,
            commandLabel(cmd, args),
            selection,
            result.selection,
            result.messages,
            dopts,
            result.notes,
          ),
        );
        return true;
      },

      dispatchBatch(label, steps, dopts) {
        endTurn();
        commitTx();
        const { doc, selection } = get();
        if (!doc || !steps.length) return false;
        let r;
        try {
          r = runBatch(doc, steps, { selection, newUlid: ulid, now: now() });
        } catch (e) {
          if (e instanceof CommandError) {
            get().notify('warning', e.message);
            return false;
          }
          throw e;
        }
        const net = txNet(r.tx);
        if (!net) return false;
        openTurn(apply(doc, r.tx.doc, net, label, selection, r.selection, r.tx.messages, dopts, r.tx.notes));
        return true;
      },

      begin(label) {
        endTurn();
        commitTx();
        const doc = get().doc;
        if (!doc) throw new Error('Nenhum projeto aberto.');
        const seq = ++txSeq;
        tx = { ...startTx(doc, label, get().selection), seq };
        const mine = (): boolean => tx !== null && tx.seq === seq;
        return {
          label,
          get active() {
            return mine();
          },
          get steps() {
            return mine() && tx ? tx.steps : 0;
          },
          preview(cmd, args) {
            if (!mine() || !tx) return null;
            endTurn();
            try {
              const r = txApply(tx, cmd, args, { selection: get().selection, newUlid: ulid, now: now() });
              if (r.tx === tx) return tx.doc;
              const before = tx.doc;
              tx = { ...r.tx, seq };
              set({ doc: tx.doc, selection: normalizeSelection(tx.doc, r.selection ?? get().selection, before) });
              return tx.doc;
            } catch (e) {
              if (e instanceof CommandError) {
                get().notify('warning', e.message);
                return null;
              }
              throw e;
            }
          },
          commit(o) {
            if (!mine()) return false;
            endTurn();
            const t = commitTx(o);
            openTurn(t);
            return t !== null;
          },
          cancel() {
            if (!mine()) return;
            endTurn();
            cancelTx();
          },
        };
      },

      inTransaction: () => tx !== null,

      undo() {
        endTurn();
        get().flushPending();
        // com prévias na tela, Ctrl+Z desfaz as PRÉVIAS (o que o usuário vê por último)
        if (tx) {
          if (cancelTx()) return true;
        }
        const { doc, history } = get();
        const step = doc ? takeUndo(history) : null;
        if (!doc || !step) return false;
        const next = landing(get(), doc, step.entry.inverse, step.history);
        set({
          doc: next,
          history: step.history,
          selection: normalizeSelection(next, step.entry.selectionBefore, doc),
        });
        // o aviso da entrada desfeita (e o botão dele) deixou de ser verdade
        dropUndoneMessages(step.history);
        return true;
      },

      redo() {
        endTurn();
        get().flushPending();
        if (tx) {
          // refazer por cima de prévias não confirmadas as perderia: recusa
          if (tx.doc !== tx.base) return false;
          tx = null;
        }
        const { doc, history } = get();
        const step = doc ? takeRedo(history) : null;
        if (!doc || !step) return false;
        const next = landing(get(), doc, step.entry.patches, step.history);
        set({
          doc: next,
          history: step.history,
          selection: normalizeSelection(next, step.entry.selectionAfter, doc),
        });
        return true;
      },

      canUndo: () => get().history.past.length > 0 || (tx !== null && tx.doc !== tx.base),
      canRedo: () => get().history.future.length > 0 && (tx === null || tx.doc === tx.base),
      undoLabel: () => (tx && tx.doc !== tx.base ? tx.label : (get().history.past.at(-1)?.label ?? null)),
      redoLabel: () => (tx && tx.doc !== tx.base ? null : (get().history.future.at(-1)?.label ?? null)),
      isDirty: () => topId(get().history) !== get().cleanId || (tx !== null && tx.doc !== tx.base),

      saveSnapshot() {
        endTurn();
        get().flushPending();
        const { doc, savedDoc, history, epoch } = get();
        if (!doc) return null;
        // prévias de uma transação aberta NÃO estão confirmadas: grava o documento de antes delas
        const committed = tx ? tx.base : doc;
        return { doc: committed, saved: savedDoc ?? committed, historyId: topId(history), epoch };
      },

      markSaved(snapshot) {
        endTurn();
        const { doc, savedDoc, history, epoch } = get();
        if (!snapshot) {
          set({ savedDoc: tx ? tx.base : doc, cleanId: topId(history) });
          return;
        }
        if (snapshot.epoch !== undefined && snapshot.epoch !== epoch) return;
        // seções (e, F6, tabelas/scripts) que chegaram DURANTE a gravação vieram do disco: continuam limpas
        const saved = savedDoc ? withLoadedFrom(snapshot.doc, savedDoc, snapshot.saved) : snapshot.doc;
        set({ savedDoc: saved, cleanId: snapshot.historyId });
      },

      registerFlush(flush) {
        flushers.add(flush);
        return () => void flushers.delete(flush);
      },

      flushPending() {
        if (flushing) return;
        endTurn();
        flushing = true;
        try {
          for (const f of [...flushers]) {
            try {
              f();
            } catch (e) {
              get().notify('error', `Não foi possível aplicar uma edição pendente: ${(e as Error).message}`);
            }
          }
        } finally {
          flushing = false;
        }
      },

      select(patch) {
        if (patch.slide !== undefined && patch.slide !== get().selection.slide) get().flushPending();
        const { doc, selection } = get();
        const merged: Selection = { ...selection, ...patch };
        // trocar de slide limpa a seleção de objetos (a menos que o chamador mande outra)
        const next =
          patch.slide !== undefined && patch.slide !== selection.slide && patch.objects === undefined
            ? { ...merged, objects: [] }
            : merged;
        set({ selection: doc ? normalizeSelection(doc, next) : next });
      },

      setView(patch) {
        set({ view: { ...get().view, ...patch } });
      },

      setViewExt(area, value) {
        const view = get().view;
        if (view.ext[area] === value) return;
        set({ view: { ...view, ext: { ...view.ext, [area]: value } } });
      },

      openModal(id) {
        get().flushPending();
        // chave única por abertura: a mesma janela aberta duas vezes fecha uma de cada vez
        const key = `${id}#${++modalSeq}`;
        set({ view: { ...get().view, modals: [...get().view.modals, key] } });
        let open = true;
        return () => {
          if (!open) return;
          open = false;
          const modals = get().view.modals;
          if (modals.includes(key)) set({ view: { ...get().view, modals: modals.filter((m) => m !== key) } });
        };
      },

      notify(level, text, action) {
        // logo depois de um comando aplicado: é o resultado do MESMO gesto (uma mensagem só)
        if (joinTurn(level, text, action)) return;
        post(level, text, action ? { action } : {});
      },

      noteEntry(historyId, level, text, action) {
        if (!get().history.past.some((e) => e.id === historyId)) return false;
        if (turn?.historyId === historyId && joinTurn(level, text, action)) return true;
        const messages = get().messages;
        const cur = messages.findLast((m) => m.historyId === historyId && !(action && m.action));
        if (!cur) {
          post(level, text, { historyId, ...(action ? { action } : {}) });
          return true;
        }
        const merged: EditorMessage = {
          ...cur,
          level: SEVERITY[level] > SEVERITY[cur.level] ? level : cur.level,
          text: `${cur.text} ${text}`,
          ...(action ? { action } : {}),
        };
        setMessages(messages.map((m) => (m.id === cur.id ? merged : m)));
        return true;
      },

      dismiss(id) {
        endTurn();
        set({ messages: get().messages.filter((m) => m.id !== id) });
      },

      runMessageAction(id) {
        endTurn();
        const msg = get().messages.find((m) => m.id === id);
        if (!msg?.action) return false;
        get().flushPending();
        // a entrada que gerou o aviso foi desfeita: o botão não vale mais (a mensagem já devia
        // ter saído no desfazer — defesa para quem guardou o ID)
        if (msg.historyId !== undefined && msg.historyId > topId(get().history)) {
          get().dismiss(id);
          return false;
        }
        const ok = get().dispatch(msg.action.command, msg.action.args as never, { relativeLinks: false });
        if (ok) get().dismiss(id);
        return ok;
      },

      refsReady() {
        const doc = get().doc;
        return doc ? isRefsWarm(doc) : false;
      },

      rebaseOutsideHistory(recipe, rewritePatch) {
        const st = get();
        if (!st.doc || tx) return false;
        endTurn();
        const entry = (e: HistoryEntry): HistoryEntry => {
          const patches = e.patches.map((p) => rewritePatch(p as Patch));
          const inverse = e.inverse.map((p) => rewritePatch(p as Patch));
          const same = patches.every((p, i) => p === e.patches[i]) && inverse.every((p, i) => p === e.inverse[i]);
          return same ? e : { ...e, patches, inverse };
        };
        const h = st.history;
        const past = h.past.map(entry);
        const future = h.future.map(entry);
        const touched = past.some((e, i) => e !== h.past[i]) || future.some((e, i) => e !== h.future[i]);
        const history = touched ? { ...h, past, future } : h;
        const next = recipe(st.doc);
        if (next === st.doc) {
          if (touched) set({ history });
          return true;
        }
        set({ doc: next, history, cleanId: -1 });
        return true;
      },

      close() {
        endTurn();
        get().flushPending();
        tx = null;
        set({
          doc: null,
          savedDoc: null,
          cleanId: 0,
          history: emptyHistory(opts.historyLimit),
          selection: EMPTY_SELECTION,
          sourceLabel: null,
          epoch: get().epoch + 1,
          loading: null,
          messages: get().messages.filter(outlivesDocument),
        });
      },
    };
  });

  // aquecimento do índice de referências: a cada documento novo (abrir, hidratar, comando), em
  // fatias ociosas — os slides já aquecidos custam um `WeakMap.has`
  if (warmer) store.subscribe((s, prev) => void (s.doc !== prev.doc && warmer.touch(s.doc)));
  // qualquer outra mudança do estado (seleção, visão, `setState` direto…) encerra o gesto em curso
  store.subscribe(() => void (!posting && endTurn()));
  return store;
}
