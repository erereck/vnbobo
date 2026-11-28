/**
 * API de MÓDULOS e scripts (minigames: batalha, labirinto, Heli, Bird, cirurgia…).
 * Os módulos da engine (`@vnbobo/modules`) são escritos SÓ com esta API (prova de que ela basta).
 * Dono: arquiteto dos minigames (F2b, `docs/PLANO_F2.md`); mudanças registradas em
 * `docs/CONTRATO_MUDANCAS.md`.
 *
 * Ciclo de vida com limpeza total: `onEnter` → `onTick(dt)` a cada quadro → `onExit`.
 * Timers (`every`/`after`), clones, filtros/recortes/destaques e controles de toque criados pelo
 * módulo são desfeitos automaticamente quando ele termina ou o slide sai. Sorteios via `ctx.rand`
 * (RNG do jogo, com semente — vai para o save).
 *
 * CONTRATO DE ENTRADA E SAÍDA (normativo; FORMATO §5.5, `ModuleRef`):
 * - O módulo roda se estiver declarado (`Project.modules`) E registrado no runtime E a
 *   preferência "pular minigames" estiver desligada; senão aparece o cartão de desafio.
 *   Vale para `Slide.module`, para `Slide.challenge.module` (mesma semântica da ação
 *   `challenge`) e para as ações `startModule`/`challenge`. No `Chapter.pauseSlide` montado
 *   como sobreposição, `Slide.module` roda SEM checkpoint e sem olhar o modo história (é
 *   interface — deck, loja —, não minigame).
 * - O módulo TERMINA com um resultado: `ctx.go.end('win' | 'lose' | <nome de outcomes>)`.
 *   Ele NÃO navega (não há `go.to`): os destinos ficam nas ações do resultado, visíveis
 *   para o verificador de fluxo.
 * - O módulo NUNCA aplica recompensa de vitória (dinheiro, cartas): isso fica nas ações do
 *   resultado, para "Pular" = "Vencer". `vars.set` é para estado próprio (HP da batalha,
 *   compra na loja da pausa, chaves do labirinto). Estado que atravessa slides ou saves
 *   precisa de variável DECLARADA no projeto (`restoreSave` descarta as não declaradas).
 * - Ao começar (fora da pausa), o runtime marca um checkpoint implícito (alvo do `retry`).
 * - Configuração: `ctx.config` = `ModuleDecl.config` com `PlayerProfile.prefs.modules[id]`
 *   por cima (variante `original`, frequência de encontros…).
 *
 * Coordenadas em pt do palco (960 × 540). Limites conhecidos do hospedeiro do navegador
 * (`dom/module-host.ts`): `x/y` escritos movem o objeto na VISÃO (não no mundo salvo);
 * `rot`/`opacity` usam o estado visual do objeto (uma animação da timeline no mesmo objeto, no
 * mesmo quadro, vence); colisão e toque usam a caixa alinhada aos eixos (`bounds()`), sem
 * rotação — igual ao `InCollision`/`CursorOnShape` do VBA.
 */
import type { JsonObject, JsonValue, PlayerPrefs, Rect } from '@vnbobo/format';
import type { InputActionName } from './input.ts';

/** Recorte por FRAÇÕES da caixa (0..1 em cada lado; ausente = 0). Ex. barra de vida: `{ right: 0.4 }`. */
export interface ClipInset {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface ObjectApi {
  /** ID do objeto (num clone, o ID do molde). */
  readonly id: string;
  readonly name: string;
  /** Posição/tamanho em pt do palco (escrever move o objeto). */
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
  rot: number;
  opacity: number;
  visible: boolean;
  text: string;
  /**
   * Brilho multiplicador (1 = normal, 0 = preto, > 1 clareia). Ex.: o retrato do inimigo que
   * escurece com a vida (o `PictureFormat.Brightness` do CartaCore). Aditivo (F2b).
   */
  brightness: number;
  /** Troca a imagem por um asset do projeto (imagem ou forma com preenchimento de imagem; não em clones). */
  setImage(asset: string): void;
  /** Caixa atual (pt do palco, alinhada aos eixos). Num filho de clone, inclui o deslocamento da cópia. */
  bounds(): Rect;
  /** Filho de grupo por nome (o primeiro). Num clone, o filho da CÓPIA. */
  child(name: string): ObjectApi | null;
  /** Filhos diretos (vazio se não for grupo). Num clone, os da CÓPIA. Aditivo (F2b). */
  children(): ObjectApi[];
  /** Clona (some ao sair do slide/terminar o módulo). A cópia nasce com o estado do molde. */
  clone(opts?: { tag?: string; x?: number; y?: number }): ObjectApi;
  /** Clone: remove. Objeto do slide: esconde. */
  destroy(): void;
  /**
   * Destaque (brilho colorido em volta, a mesma linguagem visual da escolha selecionada) ou
   * `null` para tirar. Cor `#RRGGBB`. Ex.: a opção selecionada da cirurgia. Aditivo (F2b).
   */
  highlight(color: string | null): void;
  /** Recorte (barras de vida/tempo) ou `null` para tirar. Aditivo (F2b). */
  setClip(inset: ClipInset | null): void;
  /** Animações utilitárias. */
  fadeOut(seconds: number): Promise<void>;
  moveTo(target: ObjectApi | { x: number; y: number }, seconds?: number): Promise<void>;
}

/** Toque/clique terminado sem arrasto (pt do palco). */
export interface TapSample {
  x: number;
  y: number;
}

export interface InputApi {
  pressed(action: InputActionName): boolean;
  held(action: InputActionName): boolean;
  /** -1..1 (`horizontal`: left/right; `vertical`: up/down; inclui direcional virtual). */
  axis(axis: 'horizontal' | 'vertical'): number;
  /**
   * Ponteiro/dedo em pt do palco, ou null. `touch` = dedo (no toque só há amostras enquanto o
   * dedo está na tela e a do momento em que sai; o mouse manda amostras também sem botão).
   */
  pointer(): { x: number; y: number; down: boolean; touch: boolean } | null;
  /**
   * Toques/cliques TERMINADOS neste quadro sem arrasto (o mesmo gesto que vira `click` no slide),
   * com a posição em pt do palco. Valem em qualquer objeto, com ou sem ação de clique. Aditivo (F2b).
   */
  taps(): readonly TapSample[];
  /** Algum toque deste quadro caiu na caixa ATUAL do objeto (visível)? Atalho de `taps()`. Aditivo (F2b). */
  tapped(target: ObjectApi): boolean;
}

export interface TimerHandle {
  cancel(): void;
}

/**
 * Disposição dos controles de toque (`ctx.controls`). `row` (padrão): uma fileira no canto;
 * `split`: as ações de movimento (`up`/`down`/`left`/`right`) à esquerda e o resto à direita
 * (Heli: ↑ ↓ | Fogo); `dpad`: direcional em cruz à esquerda e o resto à direita (cirurgia). O
 * player decide o desenho; disposição desconhecida = `row`. Aditivo (F2b).
 */
export interface ControlsOptions {
  layout?: 'row' | 'split' | 'dpad';
}

export interface ModuleContext {
  readonly params: JsonObject;
  /** `ModuleDecl.config` + preferências do jogador para este módulo. */
  readonly config: JsonObject;
  /** Preferências do jogador (somente leitura). */
  readonly prefs: Readonly<PlayerPrefs>;
  readonly stage: { w: number; h: number };
  /** Objeto do slide atual por nome ou ID (lança se não existir). */
  obj(nameOrId: string): ObjectApi;
  /** Como `obj`, mas devolve `null` se não existir. Aditivo (F2b). */
  find(nameOrId: string): ObjectApi | null;
  /**
   * Todos os objetos do slide cujo NOME casa (texto exato ou RegExp; sem filtro = todos), com os
   * filhos de grupos, na ordem de desenho, e depois os clones vivos (pelo nome do molde). É o
   * jeito de ler as convenções por nome do VBA (`!`, `#`, `$1`, `%`, `*`, `N.M`…). Aditivo (F2b).
   */
  all(name?: string | RegExp): ObjectApi[];
  /** Objetos com a tag (inclui clones). */
  tagged(tag: string): ObjectApi[];
  readonly input: InputApi;
  readonly rand: { int(min: number, max: number): number; float(): number; pick<T>(items: readonly T[]): T };
  readonly vars: { get(name: string): JsonValue; set(name: string, value: JsonValue): void };
  /** Tabelas de dados do projeto. */
  table(id: string): JsonValue;
  readonly audio: { music(track: string | null): void; sfx(asset: string, volume?: number): void };
  readonly ui: {
    message(text: string): Promise<void>;
    prompt(title: string, opts?: { numeric?: boolean; maxLength?: number }): Promise<string | null>;
    /** Aviso curto que não espera resposta (o `Avisar` do VBA). Aditivo (F2b). */
    toast(text: string, ms?: number): void;
  };
  /**
   * Resultado do módulo (encerra o módulo; as ações do resultado rodam em seguida).
   * `win()`/`lose()` = `end('win')`/`end('lose')`. `end('skip')` = PULADO (`onSkip ?? onWin`, o mesmo
   * do cartão; o kit usa quando o módulo não consegue começar). Nome fora de `outcomes` = `onLose` + log.
   */
  readonly go: { end(outcome: string): void; win(): void; lose(): void };
  /** Segundos de jogo desde o início do módulo (relógio do JOGO: a pausa congela). Aditivo (F2b). */
  elapsed(): number;
  every(seconds: number, fn: () => void): TimerHandle;
  after(seconds: number, fn: () => void): TimerHandle;
  overlaps(a: ObjectApi, b: ObjectApi): boolean;
  /**
   * Controles de toque na tela (só em dispositivos de toque), ex. `{ up: '↑', down: '↓', confirm: 'Fogo' }`.
   * Pressionar/soltar viram a ação (`pressed`/`held`), como a tecla. Chamar de novo troca; `{}` tira.
   */
  controls(spec: Readonly<Record<InputActionName, string>>, opts?: ControlsOptions): void;
  /** Log no console de depuração (F2). */
  log(...args: unknown[]): void;
}

export interface GameModule {
  id: string;
  title?: string;
  onEnter?(ctx: ModuleContext): void | Promise<void>;
  /** `dt` em segundos (limitado a `RUNTIME_CONFIG.maxDtSeconds`). */
  onTick?(ctx: ModuleContext, dt: number): void;
  onExit?(ctx: ModuleContext): void;
  /** Modo dev: "vencer minigame" (o cheat U oficial). */
  devWin?(ctx: ModuleContext): void;
  /**
   * F6 (L02 — pendência G6 (8) da W5; aditivo, padrão `false` = o de sempre): o módulo do `Slide.module` é montado
   * ANTES da transição de entrada — o `onEnter` roda sobre o slide já montado e o objeto que ele mexe já está no
   * lugar no 1º quadro da transição (não "pula"). O `tick` só começa com o slide na tela (como sempre); o checkpoint
   * implícito continua na entrada. Só para `Slide.module` (a ação `startModule` roda quando a lista chega nela).
   */
  mountBeforeTransition?: boolean;
}

// ---------------------------------------------------------------------------
// F6 (L02): scripts do projeto (FORMATO §5.9.8; docs/F6_DESENHO.md §D2.8)
// ---------------------------------------------------------------------------

/**
 * API das FUNÇÕES de script ("Executar macro:" — a ação `runScript`): o `ModuleContext` SEM quadro nem entrada
 * (sem `input`, `go`, timers, `controls`, `elapsed`). Objetos do slide ATUAL (mesmos limites do hospedeiro: posição
 * na VISÃO; o que a função cria some quando o slide sai). Script NUNCA navega: quem precisa decidir grava uma
 * variável e a lista segue com `if`.
 */
export type ScriptApi = Pick<
  ModuleContext,
  'stage' | 'prefs' | 'obj' | 'find' | 'all' | 'tagged' | 'rand' | 'vars' | 'table' | 'audio' | 'ui' | 'log'
>;

/** O que roda enquanto um minigame de script (fábrica) está ativo — o mesmo controlador do `defineGame` do kit. */
export interface ScriptController {
  tick?(dt: number): void;
  exit?(): void;
  devWin?(): void;
}

/** Exportação PADRÃO de um script de minigame: fábrica `(ctx) => controlador` (estado novo a cada execução). */
export type ScriptFactory = ((ctx: ModuleContext) => ScriptController | void) & { mountBeforeTransition?: boolean };

/** Exportação NOMEADA chamada pela ação `runScript`: `fn(api, ...args)` (args POSICIONAIS, como o formato grava). */
export type ScriptFunction = (api: ScriptApi, ...args: JsonValue[]) => void | Promise<void>;

/** As exportações de um módulo de script carregado (o namespace do `import()`). */
export type ScriptExports = Readonly<Record<string, unknown>>;

/** Ajuda de tipagem para declarar módulos. */
export function defineModule(m: GameModule): GameModule {
  return m;
}

/** CSS `inset()` de um `ClipInset` (frações limitadas a 0..1); `null` = sem recorte. Puro (testável). */
export function clipInsetCss(inset: ClipInset | null): string | null {
  if (!inset) return null;
  const f = (v: number | undefined): string => {
    const n = Number.isFinite(v) ? Math.max(0, Math.min(1, v as number)) : 0;
    return `${Math.round(n * 10000) / 100}%`;
  };
  return `inset(${f(inset.top)} ${f(inset.right)} ${f(inset.bottom)} ${f(inset.left)})`;
}
