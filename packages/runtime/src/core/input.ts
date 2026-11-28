/**
 * Entrada como AÇÕES (regra do projeto): teclado/mouse/toque/controle viram nomes de ação
 * (`confirm`, `cancel`, `skip`, `pause`, `up`…, ou ações do projeto como `chart`).
 * O estado é por QUADRO e é limpo a cada troca de slide (fim do "flush das 256 teclas").
 * Quadros podem ser gravados e reproduzidos (testes determinísticos, bot de playthrough).
 *
 * Regras normativas:
 * - Cada tecla pertence a UMA ação (`DEFAULT_BINDINGS`). Com um campo de texto focado,
 *   NENHUMA ligação de tecla dispara (o texto vira evento `text`).
 * - Eventos SEMÂNTICOS (`click`, `hoverEnter`, `text`, `promptAnswer`) são produzidos pela
 *   camada DOM (que tem o hit test) e consumidos pelo núcleo: assim o replay e o bot rodam
 *   em Node, sem DOM.
 * - `skip` segurado: a cada `RUNTIME_CONFIG.skipRepeatMs`, completa a timeline e roda
 *   `tapActions`, SÓ em slides `tapAnywhere`; para em escolhas, módulos, prompts e no fim
 *   do capítulo. Nunca confirma uma escolha. (F5: só pula o que já foi lido.)
 * - Durante uma transição, a entrada é ignorada (a pausa fica na fila); o toque/`confirm` na transição de ENTRADA a
 *   completa na hora e não conta para o slide novo (V08 (4), W13 onda 2 — como o 1º toque na máquina de escrever).
 *
 * Quadro (T07): `pressed`/`released` = bordas desde o quadro anterior (um toque rápido —
 * desce e sobe no mesmo quadro — aparece em `pressed` E em `released`, nunca se perde);
 * `held` = ações mantidas no FIM do quadro; `pointer` = última amostra conhecida (persiste
 * entre quadros até `reset`); `events` = semânticos do quadro, em ordem.
 */
import type { InputBinding, ObjectId } from '@vnbobo/format';
import { DEFAULT_BINDINGS, RUNTIME_CONFIG } from './config.ts';

// ---------------------------------------------------------------------------
// F8.06 — gravação e carga RÁPIDAS por tecla (F8_DESENHO §5.3)
// ---------------------------------------------------------------------------

/** As ações da gravação/carga rápida (slot `quick`). */
export type QuickSaveAction = 'quickSave' | 'quickLoad';

/**
 * Teclas padrão da gravação/carga rápida (`KeyboardEvent.code`): F5 grava, F9 carrega. Configuráveis pelo projeto em
 * `input.bindings.quickSave`/`quickLoad` (a ligação do projeto troca a padrão; `keys: []` desliga). Nenhuma tecla
 * daqui é de outra ação padrão (`DEFAULT_BINDINGS` — teste em `runtime/test/*-f8-saves*`).
 */
export const QUICK_SAVE_BINDINGS: Readonly<Record<QuickSaveAction, InputBinding>> = {
  quickSave: { keys: ['F5'], label: 'Gravação rápida' },
  quickLoad: { keys: ['F9'], label: 'Carga rápida' },
};

/**
 * A ação rápida de uma tecla (`KeyboardEvent.code`), ou `null`. Regra "uma tecla = uma ação": as ligações do PROJETO
 * vencem — uma tecla que o projeto deu a OUTRA ação nunca grava/carrega.
 */
export function quickSaveActionFor(
  code: string,
  projectBindings: Readonly<Record<string, InputBinding>> = {},
): QuickSaveAction | null {
  for (const action of ['quickSave', 'quickLoad'] as const) {
    const keys = projectBindings[action]?.keys ?? QUICK_SAVE_BINDINGS[action].keys;
    if (!keys.includes(code)) continue;
    for (const [other, b] of Object.entries(projectBindings))
      if (other !== action && b.keys.includes(code)) return null;
    for (const [other, b] of Object.entries(DEFAULT_BINDINGS))
      if (other !== action && !projectBindings[other] && b.keys.includes(code)) return null;
    return action;
  }
  return null;
}

// ---------------------------------------------------------------------------
// F8.07 — teclado da APRESENTAÇÃO COMUM (DECISOES, W19 "Teclado numa apresentação comum"; F8_DESENHO §5.4)
// ---------------------------------------------------------------------------

/** O que a tecla faz numa apresentação comum: `click` = o mesmo que o clique/toque; `back` = voltar. */
export type PresentationKey = 'click' | 'back';

/**
 * Teclas da apresentação comum (`KeyboardEvent.code`), como no PowerPoint: espaço, → e PageDown = clique (próxima
 * animação "Ao Clicar" ou próximo slide); ← e PageUp = voltar. Enter NÃO está aqui: continua sendo o "confirmar".
 * Nenhuma é de gravação/carga rápida (`QUICK_SAVE_BINDINGS` — teste).
 */
export const PRESENTATION_KEYS: Readonly<Record<PresentationKey, readonly string[]>> = {
  click: ['Space', 'ArrowRight', 'PageDown'],
  back: ['ArrowLeft', 'PageUp'],
};

/** O que a regra do teclado da apresentação olha no slide na tela. */
export interface PresentationSlideInfo {
  advance: { tapAnywhere?: boolean; onClick?: boolean };
  /** Ações por tecla do próprio slide (`Slide.input`): a tecla cuja ação o slide usa é DELE. */
  input?: Readonly<Record<string, unknown>>;
  choices?: unknown;
  module?: unknown;
  challenge?: unknown;
}

/**
 * A tecla `code` num slide de uma apresentação COMUM (`player.kiosk` falso) vira clique ou voltar? `null` = a tecla
 * segue o caminho de sempre (ligações do runtime). Regras:
 * - só fora do quiosque, num slide que avança pelo clique (`advance.onClick`) ou toque (`tapAnywhere`), sem escolha,
 *   minigame nem desafio (esses usam as setas e o confirmar);
 * - uma ligação do PROJETO para a tecla (inclusive `quickSave`/`quickLoad`) vence — uma tecla, uma ação;
 * - a ação padrão da tecla (`DEFAULT_BINDINGS`: espaço = `confirm`, setas = `left`/`right`) que o slide usa
 *   (`Slide.input[ação]`) vence;
 * - espaço num slide `tapAnywhere` já é o `confirm` (completa a máquina de escrever e avança): fica com ele (nunca dois
 *   avanços por uma tecla).
 */
export function presentationKeyAction(
  code: string,
  slide: PresentationSlideInfo | null,
  opts: { kiosk?: boolean; bindings?: Readonly<Record<string, InputBinding>> } = {},
): PresentationKey | null {
  if (!slide || opts.kiosk === true) return null;
  const kind: PresentationKey | null = PRESENTATION_KEYS.click.includes(code)
    ? 'click'
    : PRESENTATION_KEYS.back.includes(code)
      ? 'back'
      : null;
  if (!kind) return null;
  if (slide.choices || slide.module || slide.challenge) return null;
  const tap = slide.advance.tapAnywhere === true;
  if (!tap && slide.advance.onClick !== true) return null;
  const project = opts.bindings ?? {};
  for (const b of Object.values(project)) if (b.keys.includes(code)) return null;
  if (quickSaveActionFor(code, project) !== null) return null;
  for (const [action, b] of Object.entries(DEFAULT_BINDINGS)) {
    if (!b.keys.includes(code) || project[action]) continue;
    if (slide.input?.[action] !== undefined) return null;
    if (action === 'confirm' && tap) return null;
  }
  return kind;
}

export type InputActionName = string;

export interface PointerSample {
  /** Posição em pt do palco. */
  x: number;
  y: number;
  down: boolean;
  /** Toque (dedo) ou mouse/caneta. */
  touch: boolean;
}

/**
 * Trecho de texto com `Run.link` atingido pelo teste de toque (`HitResult.link` do render):
 * parágrafo e trecho no texto EFETIVO do objeto (com `setText`/template aplicados). Só índices
 * (gravável/reproduzível); o jogo acha `Run.link.click`/`hover` no texto do objeto e roda ESSAS
 * ações em vez de `object.on` (o trecho com link vence a ação da forma, FORMATO §6).
 */
export interface RunLinkRef {
  paragraph: number;
  run: number;
}

/** Eventos já traduzidos (o adaptador DOM produz; testes e o bot fabricam). */
export type InputEvent =
  | { type: 'action'; action: InputActionName; down: boolean; t: number }
  | { type: 'pointer'; sample: PointerSample; t: number }
  /**
   * Clique/toque resolvido pelo hit test num objeto (ou `null` = "qualquer lugar"). Com `link`,
   * o alvo é um trecho com link do objeto (aditivo, fim da onda 1).
   */
  | { type: 'click'; object: ObjectId | null; link?: RunLinkRef; t: number }
  /** O ponteiro/dedo pressionado ENTROU num objeto com hover (reavaliado a cada quadro); `link` idem. */
  | { type: 'hoverEnter'; object: ObjectId; link?: RunLinkRef; t: number }
  /** Texto confirmado num campo (`control textInput`). */
  | { type: 'text'; target: ObjectId; value: string; t: number }
  /** Resposta do `prompt` (null = cancelado). */
  | { type: 'promptAnswer'; value: string | null; t: number };

/** Eventos semânticos (tudo menos ação bruta e ponteiro). */
export type SemanticInputEvent = Exclude<InputEvent, { type: 'action' } | { type: 'pointer' }>;

/** Entrada de um quadro. */
export interface InputFrame {
  /** Ações que começaram neste quadro (borda de subida). */
  pressed: ReadonlySet<InputActionName>;
  /** Ações mantidas. */
  held: ReadonlySet<InputActionName>;
  released: ReadonlySet<InputActionName>;
  pointer: PointerSample | null;
  /** Eventos semânticos do quadro, em ordem. */
  events: readonly SemanticInputEvent[];
}

/** Acumula eventos e fecha quadros. */
export interface InputState {
  push(e: InputEvent): void;
  /** Fecha o quadro atual e devolve o estado (pressed/released/events zeram no próximo). */
  frame(): InputFrame;
  /** Limpa tudo (troca de slide, pausa). */
  reset(): void;
}

export function createInputState(): InputState {
  let held = new Set<InputActionName>();
  let pressed = new Set<InputActionName>();
  let released = new Set<InputActionName>();
  let pointer: PointerSample | null = null;
  let events: SemanticInputEvent[] = [];
  return {
    push(e) {
      switch (e.type) {
        case 'action':
          if (e.down) {
            if (!held.has(e.action)) {
              held.add(e.action);
              pressed.add(e.action);
            }
          } else if (held.has(e.action)) {
            held.delete(e.action);
            released.add(e.action);
          }
          return;
        case 'pointer':
          pointer = { ...e.sample };
          return;
        default:
          events.push(e);
      }
    },
    frame() {
      const f: InputFrame = {
        pressed,
        held: new Set(held),
        released,
        pointer: pointer ? { ...pointer } : null,
        events,
      };
      pressed = new Set();
      released = new Set();
      events = [];
      return f;
    },
    reset() {
      held = new Set();
      pressed = new Set();
      released = new Set();
      pointer = null;
      events = [];
    },
  };
}

/** Gravação de entrada (para replay em testes e no bot). */
export interface InputRecording {
  seed: string;
  events: InputEvent[];
}

/** Estado de entrada que também GRAVA tudo o que recebe (cópias). */
export interface InputRecorder extends InputState {
  readonly recording: InputRecording;
}

/** Grava os eventos (com `t`) enquanto os repassa a um `InputState` normal. */
export function createInputRecorder(seed: string): InputRecorder {
  const inner = createInputState();
  const recording: InputRecording = { seed, events: [] };
  return {
    recording,
    push(e) {
      recording.events.push(JSON.parse(JSON.stringify(e)) as InputEvent);
      inner.push(e);
    },
    frame: () => inner.frame(),
    reset: () => inner.reset(),
  };
}

/**
 * Reproduz uma gravação SEM DOM: um quadro por instante de `frameEnds` (crescente), com os
 * eventos de `t ≤ fim do quadro` ainda não entregues. Mesmo resultado a cada execução.
 */
export function replayInput(recording: InputRecording, frameEnds: readonly number[]): InputFrame[] {
  const state = createInputState();
  const events = [...recording.events].sort((a, b) => a.t - b.t);
  const frames: InputFrame[] = [];
  let i = 0;
  for (const end of frameEnds) {
    while (i < events.length && (events[i] as InputEvent).t <= end) state.push(events[i++] as InputEvent);
    frames.push(state.frame());
  }
  return frames;
}

/**
 * Repetição de uma ação segurada (o `skip`): `true` na borda de subida e depois a cada
 * `intervalMs` enquanto `held`. `t` em ms do relógio do jogo.
 */
export interface ActionRepeater {
  tick(held: boolean, t: number): boolean;
  reset(): void;
}

export function createActionRepeater(intervalMs: number = RUNTIME_CONFIG.skipRepeatMs): ActionRepeater {
  let next: number | null = null;
  return {
    tick(held, t) {
      if (!held) {
        next = null;
        return false;
      }
      if (next === null || t >= next) {
        next = (next === null ? t : next) + intervalMs;
        if (next <= t) next = t + intervalMs;
        return true;
      }
      return false;
    },
    reset() {
      next = null;
    },
  };
}
