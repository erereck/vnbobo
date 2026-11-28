/**
 * Entrada por AÇÕES (regra do projeto) + controles virtuais no toque (DECISOES #8, DIRECAO #24).
 *
 * Teclas: as ações padrão do runtime (`DEFAULT_BINDINGS`): `up`/`down`/`left`/`right` = setas e WASD,
 * `confirm` = Enter/Espaço/Z/E (o "atirar" do Heli e o "confirmar" da cirurgia — as mesmas teclas do
 * VBA), `cancel` = Backspace/X. No toque, `ctx.controls` desenha botões que viram ESSAS ações (o
 * módulo não distingue tecla de botão). Ações extras (ex. `boost` = Shift no Bird) precisam de
 * `Project.input.bindings` (perfil — G8).
 *
 * Ponteiro: `createDrag` (arrastar o avatar do labirinto, o submarino do Bird) e `tappedFirst`
 * (cartas da batalha, botões da loja).
 */
import type { Rect } from '@vnbobo/format';
import type { ControlsOptions, ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { contains } from './collide.ts';

/** Nomes das ações usadas pelos módulos. */
export const ACTION = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  /** Atirar/confirmar (Enter, Espaço, Z, E). */
  fire: 'confirm',
  confirm: 'confirm',
  cancel: 'cancel',
} as const;

/** Conjuntos prontos de controles de toque (rótulos em pt-BR; ≥ 44 px no player). */
export const CONTROL_PRESETS = {
  /** Heli: ↑ ↓ à esquerda, Fogo à direita. */
  upDownFire: { spec: { up: '↑', down: '↓', confirm: 'Fogo' }, opts: { layout: 'split' } },
  /** Cirurgia: direcional em cruz + OK. */
  dpadConfirm: { spec: { up: '↑', down: '↓', left: '←', right: '→', confirm: 'OK' }, opts: { layout: 'dpad' } },
  /** Só o botão de ação. */
  fire: { spec: { confirm: 'Fogo' }, opts: { layout: 'row' } },
} as const satisfies Record<string, { spec: Readonly<Record<string, string>>; opts: ControlsOptions }>;

/** Liga um conjunto de controles (o hospedeiro tira sozinho quando o módulo termina). */
export function showControls(
  ctx: ModuleContext,
  preset: keyof typeof CONTROL_PRESETS,
  labels: Readonly<Record<string, string>> = {},
): void {
  const p = CONTROL_PRESETS[preset];
  ctx.controls({ ...p.spec, ...labels }, p.opts);
}

/** Eixo vertical/horizontal (-1..1): teclado ou botões da tela. */
export function axis(ctx: ModuleContext, which: 'horizontal' | 'vertical'): number {
  return ctx.input.axis(which);
}

/** O 1º objeto (visível) tocado/clicado neste quadro, na ordem dada (ponha os de CIMA primeiro). */
export function tappedFirst<T extends ObjectApi | null>(ctx: ModuleContext, objs: readonly T[]): NonNullable<T> | null {
  if (!ctx.input.taps().length) return null;
  for (const o of objs) if (o && ctx.input.tapped(o)) return o as NonNullable<T>;
  return null;
}

/** Estado do arrasto num quadro. */
export interface DragState {
  /** Arrastando agora. */
  active: boolean;
  /** Começou / terminou NESTE quadro. */
  started: boolean;
  ended: boolean;
  /** Posição do alvo (ponteiro + deslocamento do toque), pt do palco. */
  x: number;
  y: number;
  /** Dedo (true) ou mouse. */
  touch: boolean;
}

export interface DragOptions {
  /**
   * Zona de início: o arrasto só começa se o dedo/botão descer DENTRO desta caixa (o avatar, a zona
   * de entrada do labirinto — DIRECAO #22). Ausente = qualquer lugar.
   */
  startIn?: () => Rect | null;
  /**
   * Deslocamento do alvo em relação ao DEDO (o avatar fica acima do dedo para não ser coberto, como o
   * `Galera` do VBA ficava acima do cursor). No mouse não há deslocamento.
   */
  touchOffset?: { x: number; y: number };
  /**
   * Mouse SEM botão também conduz (o cursor é o avatar, como no PC original). Padrão false. Com
   * `startIn`, só depois de o cursor passar pela zona de início (e de novo após `cancel`).
   */
  hover?: boolean;
}

export interface Drag {
  /** Chame uma vez por quadro (no `tick`). */
  update(): DragState;
  /** Solta à força (ex. o avatar voltou ao início): só recomeça num novo toque. */
  cancel(): void;
}

export function createDrag(ctx: ModuleContext, opts: DragOptions = {}): Drag {
  let wasDown = false;
  let active = false;
  let blocked = false;
  /** Modo hover: só conduz depois de o ponteiro passar pela zona de início (e de novo após `cancel`). */
  let armed = !opts.startIn;
  let last = { x: 0, y: 0, touch: false };
  return {
    update() {
      const p = ctx.input.pointer();
      const st: DragState = { active: false, started: false, ended: false, x: last.x, y: last.y, touch: last.touch };
      if (!p) {
        if (active) st.ended = true;
        active = false;
        wasDown = false;
        return st;
      }
      const off = p.touch ? (opts.touchOffset ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
      const target = { x: p.x + off.x, y: p.y + off.y, touch: p.touch };
      if (p.down && !wasDown) {
        // novo toque/clique
        const zone = opts.startIn?.() ?? null;
        blocked = !!opts.startIn && (!zone || !contains(zone, p));
        if (!blocked) {
          active = true;
          st.started = true;
        }
      }
      if (!p.down && wasDown) {
        if (active) st.ended = true;
        active = false;
        blocked = false;
      }
      wasDown = p.down;
      let hovering = false;
      if (opts.hover && !p.touch && !p.down && !blocked) {
        if (!armed) {
          const zone = opts.startIn?.() ?? null;
          if (zone && contains(zone, p)) armed = true;
        }
        hovering = armed;
      }
      st.active = active || hovering;
      if (st.active || st.ended) {
        last = target;
        st.x = target.x;
        st.y = target.y;
        st.touch = target.touch;
      }
      return st;
    },
    cancel() {
      active = false;
      blocked = wasDown;
      armed = !opts.startIn;
    },
  };
}
