/**
 * Save versionado e perfil do jogador. NUNCA vão para o arquivo do projeto (acabam o
 * `Save=493`, os `Timer`…).
 *
 * Regras:
 * - A posição é o ID ESTÁVEL do slide: inserir conteúdo novo não quebra saves.
 * - Carregar restaura TUDO (variáveis, mundo, pilha, histórico, música); Novo Jogo zera tudo
 *   (menos o PERFIL do jogador, que é global — ver `PlayerProfile`).
 * - Mudou a estrutura? Incremente `SAVE_FORMAT_VERSION` e registre uma migração em
 *   `migrations/index.ts`. Saves antigos são migrados na leitura, nunca descartados.
 * - Mudou o CONTEÚDO do jogo (slide apagado, variável renomeada, carta renomeada)? Isso não
 *   é migração de formato: use `Project.redirects`, `VariableDef.aliases` e
 *   `Project.saveFixups` (aplicados pelo `restoreSave` do runtime).
 * - Armazenamento (IndexedDB, prefixo por projeto) e "código de save" (texto comprimido)
 *   são do runtime; este arquivo só define o conteúdo.
 *
 * INSTANTÂNEO DE ENTRADA (normativo): ao entrar num slide, o runtime guarda o estado ANTES
 * do `onEnter` (`GameState.entry`). O AUTOSAVE grava esse instantâneo
 * (`onEnterApplied: false`): carregar roda o `onEnter` de novo, uma única vez. Um save
 * MANUAL grava o estado atual com `onEnterApplied: true`: carregar NÃO roda o `onEnter`
 * (módulo, desafio e timeline recomeçam; variáveis/itens dados na entrada não duplicam).
 */
import type {
  AssetId,
  ChapterId,
  Fraction,
  JsonObject,
  JsonValue,
  ModuleId,
  Ms,
  ObjectId,
  Pt,
  SaveSlotId,
  SlideId,
  TrackId,
  VariableName,
} from './common.ts';

/** Sobrescrita persistente de um objeto, aplicada por ações (`show`, `hide`, `setText`…). */
export interface WorldOverride {
  visible?: boolean;
  text?: string;
  x?: Pt;
  y?: Pt;
  image?: AssetId;
  /**
   * Capítulo em que a ÚLTIMA mudança foi feita (o capítulo do slide atual quando a ação
   * rodou). `startChapter start` desfaz as mudanças feitas naquele capítulo — dispensa saber
   * onde o objeto mora (IDs são opacos e as seções carregam sob demanda).
   */
  chapter?: ChapterId;
}

/**
 * Estado do mundo. Precedência ao montar um slide: override por `ObjectId` >
 * override por `identity` > valor base do slide (ver também a regra de `visibleWhen`).
 */
export interface WorldState {
  objects: Record<ObjectId, WorldOverride>;
  identities: Record<string, WorldOverride>;
}

/**
 * F8 (F8_DESENHO §2; FORMATO §10.5 — runtime da F8.14) — estado da PASSAGEM atual por uma seção: começa quando o jogo
 * entra num slide da seção vindo de FORA dela (navegação, `call` no chamado, `startChapter`, `newGame`, `retry` sem
 * checkpoint, save sem `passage`); navegar DENTRO dela, a pausa e o `return` não começam passagem. Base de `here()`,
 * `times()`, `chosen()` e das variáveis `scope: 'section'`.
 */
export interface PassageState {
  /** `<capítulo>/<seção>` da passagem. */
  section: string;
  /** Entradas em cada slide da seção nesta passagem (inteiro ≥ 1; toda entrada soma 1, inclusive por salto). */
  visits: Record<SlideId, number>;
  /** Item de `choices` ativado por último no menu de cada slide nesta passagem (o último vence). */
  chosen: Record<SlideId, ObjectId>;
}

/** Quadro da pilha de `call`/`return`. */
export interface CallFrame {
  /** Para onde o `return` volta (o slide que chamou). */
  returnTo: SlideId;
  /** O slide chamado (diagnóstico e verificador). */
  callee: SlideId;
  /** F8 (F8.14): a passagem do CHAMADOR, devolvida pelo `return`. Ausente = o `return` começa passagem nova. */
  passage?: PassageState;
}

/** Instantâneo para `retry` (checkpoint, explícito ou implícito de módulo/desafio). */
export interface CheckpointData {
  /** Slide de retorno do `retry`. */
  slideId: SlideId;
  label?: string;
  vars: Record<VariableName, JsonValue>;
  world: WorldState;
  callStack: CallFrame[];
  visited?: SlideId[];
  /** Música no momento do checkpoint (o `retry` restaura; ex. a música do game over não fica). */
  bgm?: { track: TrackId; volume?: Fraction } | null;
  /** F8 (F8.14): a passagem no momento do checkpoint (o `retry` com checkpoint a restaura). Ausente = passagem nova. */
  passage?: PassageState;
}

export interface SaveData {
  formatVersion: number;
  projectId: string;
  /** Versão do jogo quando salvou (informativo). */
  gameVersion?: string;
  /** `Project.contentVersion` quando salvou (para `saveFixups`). Ausente = 0. */
  contentVersion?: number;
  slotId: SaveSlotId;
  /** ISO 8601. */
  timestamp: string;
  slideId: SlideId;
  chapterId?: ChapterId;
  /** `true` = o `onEnter` do slide já foi aplicado neste estado (save manual). Ausente = false. */
  onEnterApplied?: boolean;
  vars: Record<VariableName, JsonValue>;
  world: WorldState;
  /** Pilha de `call` (topo = último). */
  callStack: CallFrame[];
  /** Slides mostrados, o ATUAL por último (limite `HISTORY_LIMIT`; serve ao `lastViewed`). */
  history: SlideId[];
  /** Todos os slides já visitados nesta partida (sem limite; serve a `visited()`). */
  visited?: SlideId[];
  /** Slide que abriu o capítulo atual (`startChapter`); o `endShow` volta para ele. */
  returnTo?: SlideId;
  /** Música tocando ao salvar. */
  bgm: { track: TrackId; volume?: Fraction } | null;
  playtimeMs: number;
  /** Estado do RNG com semente (determinismo). */
  rng?: string;
  checkpoint?: CheckpointData;
  /** Rótulo mostrado no slot (ex. título da seção). */
  label?: string;
  /**
   * F8 (F8.06) — MINIATURA sem captura: o asset da imagem representativa do momento (a tela cheia visível, senão o
   * fundo). O player acha a variante pequena por `BuildManifest.thumbs` e confere o asset ao mostrar (sumiu = sem
   * miniatura). Ausente = sem miniatura.
   */
  thumb?: AssetId;
  /** F8 (F8.14) — a passagem atual (`PassageState`). Ausente (save de antes da F8) = passagem nova ao carregar. */
  passage?: PassageState;
}

/** Preferências do JOGADOR (não do projeto): ficam no perfil, valem para todos os saves. */
export interface PlayerPrefs {
  /** Multiplicador da velocidade do typewriter (padrão `PlayerSettings.typewriterSpeed`). */
  typewriterSpeed?: number;
  /** Volumes 0..1. */
  volume?: { master?: Fraction; music?: Fraction; sfx?: Fraction };
  reduceFlashes?: boolean;
  /** "Pular minigames" (modo história). Padrão `PlayerSettings.storyMode`. */
  storyMode?: boolean;
  /** Escala do texto dos menus/caixas do player (1 = 100 %). */
  textScale?: number;
  /** F5 — Auto: espera depois do fim da fala, em ms. Ausente = o padrão do player. */
  autoDelayMs?: Ms;
  /** F5 — Auto: espera extra por LETRA da fala (`iterationUnits`), em ms. Ausente = o padrão do player. */
  autoPerLetterMs?: Ms;
  /** F5 — Pular também o que ainda NÃO foi lido ("pular tudo"). Padrão false: só o lido (`PlayerProfile.seen`). */
  skipUnread?: boolean;
  /** Opções por módulo (sobrescrevem `ModuleDecl.config`): variante `original`, frequência de encontros… */
  modules?: Record<ModuleId, JsonObject>;

  // ---- F8 (S0 marco 1; F8_DESENHO §5.4 e §5.6 — inertes até a F8.07/F8.15) ----
  /** F8.07 — opacidade da caixa de fala (vagas `box` dos layouts), 0..1; nunca abaixo de `PlayerSettings.minBoxOpacity`. Ausente = a do layout. */
  boxOpacity?: Fraction;
  /** F8.07 — alto contraste (a paleta `contrast` do tema). Ausente = desligado. */
  highContrast?: boolean;
  /** F8.07 — tela cheia gravada (reaplicada no 1º gesto depois de abrir). Ausente = desligada. */
  fullscreen?: boolean;
  /** F8.07 — reduzir movimento (efeitos `intensity: 'motion'`; Morph e movimento viram esmaecer/corte). Ausente = desligado. */
  reduceMotion?: boolean;
  /** F8.07 — reduzir tremores (efeitos `intensity: 'shake'` não rodam; sem vibração). Ausente = desligado. */
  reduceShake?: boolean;
  /** F8.07 — vibração curta do aparelho nos efeitos `shake` (nunca com `reduceShake`). Ausente = desligada (decisão menor 8). */
  vibrate?: boolean;
  /**
   * F8.15 — mostrar os avisos de conteúdo dos capítulos (`Chapter.contentWarning`). Ausente = `true` (decisão menor 9). É
   * PREFERÊNCIA, não flag de perfil: as flags dividem o espaço de nomes com as `GameOption`.
   */
  contentWarnings?: boolean;
}

/**
 * Perfil do jogador: estado PERSISTENTE fora dos slots (um por projeto, no mesmo
 * armazenamento dos saves). Sobrevive a Novo Jogo. Versionado com migrações próprias
 * (`PROFILE_FORMAT_VERSION`, `PROFILE_MIGRATIONS`).
 */
export interface PlayerProfile {
  formatVersion: number;
  projectId: string;
  prefs: PlayerPrefs;
  /** Flags globais (`setFlag`, lidas por `flag(nome)`). */
  flags: Record<string, JsonValue>;
  /** Capítulos concluídos (`completeChapter`; desbloqueios: `completed(id)`). */
  completedChapters: ChapterId[];
  /** Slides já LIDOS em qualquer partida (para "pular só o que já foi lido", F5). */
  seen: SlideId[];
  /** F8 (F8.15) — capítulos cujo aviso de conteúdo já foi visto (sem repetição). Ausente = nenhum. */
  warningsSeen?: ChapterId[];
}
