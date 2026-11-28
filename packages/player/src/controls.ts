/**
 * Controles de TOQUE dos minigames e das ações extras (DECISOES #8, DIRECAO #24; G7 — PLANO_F2).
 *
 * Disposições (`ControlsOptions.layout` do módulo — `@vnbobo/runtime/core`):
 * - `row` (padrão): uma fileira de botões no canto de baixo à direita (ações extras do slide, como a
 *   "Ficha" do Salve, e módulos sem dica);
 * - `split`: as ações de MOVIMENTO (`up`/`down`/`left`/`right`) num grupo à esquerda (↑ em cima de ↓)
 *   e o resto à direita — o Heli (↑ ↓ | Fogo);
 * - `dpad`: um DIRECIONAL em cruz à esquerda (um só alvo: a direção sai da posição do dedo em relação
 *   ao centro, 8 direções, e o dedo pode deslizar de um braço para outro sem soltar) e o resto à
 *   direita — a cirurgia do Salve.
 *
 * Regras (medidas nos testes): alvos ≥ 44 px (`--nvp-ctl-size` 64 px; braço do direcional
 * `--nvp-dpad-arm` ≥ 56 px); MULTITOQUE — cada botão captura o PRÓPRIO ponteiro
 * (`setPointerCapture`), então segurar ↑ e tocar Fogo com outro dedo são dois gestos
 * independentes; a mesma ação segurada por dois dedos só solta quando o último sai (contagem);
 * o contêiner não pega toque (`pointer-events: none`): fora dos botões o toque chega ao PALCO (o
 * gesto do jogo não é roubado); os botões ficam FORA do `host` do palco, então o toque neles nunca
 * vira clique/arrasto no slide. Quem decide QUANDO aparecer (só em aparelho de toque, some quando o
 * módulo termina, escondido na pausa) é o `app.ts`.
 */

export type ControlsLayout = 'row' | 'split' | 'dpad';

/** Ações de movimento (vão para o grupo da esquerda em `split`/`dpad`). */
export const MOVE_ACTIONS: readonly string[] = ['up', 'down', 'left', 'right'];

/** Setores do direcional: com |dy| < |dx|·tan(22,5°) só a horizontal vale (e vice-versa); entre os dois, diagonal. */
const DIAGONAL_TAN = Math.tan(Math.PI / 8);
/** Zona morta no centro do direcional (fração do raio). */
export const DPAD_DEAD_ZONE = 0.2;

export interface TouchControlsOptions {
  /** `[ação, rótulo]` na ordem pedida. */
  actions: readonly (readonly [string, string])[];
  layout: ControlsLayout;
  /** Ação apertada/solta (vira a mesma `InputEvent` de uma tecla). */
  press(action: string, down: boolean): void;
}

export interface TouchControls {
  readonly el: HTMLElement;
  readonly layout: ControlsLayout;
  /** Ações seguradas agora (diagnóstico/testes). */
  held(): string[];
  /** Solta tudo (pausa, troca de tela): cada ação segurada recebe `down: false` uma vez. */
  releaseAll(): void;
  destroy(): void;
}

/**
 * Direções do direcional para um ponto relativo ao CENTRO (px), num direcional de raio `radius`.
 * Puro (testado sem DOM). Zona morta no centro; 8 setores de 45°.
 */
export function dpadDirections(dx: number, dy: number, radius: number): string[] {
  if (Math.hypot(dx, dy) < radius * DPAD_DEAD_ZONE) return [];
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const out: string[] = [];
  if (ay >= ax * DIAGONAL_TAN) out.push(dy < 0 ? 'up' : 'down');
  if (ax >= ay * DIAGONAL_TAN) out.push(dx < 0 ? 'left' : 'right');
  return out;
}

const ARROWS: Readonly<Record<string, string>> = { up: '↑', down: '↓', left: '←', right: '→' };

export function createTouchControls(doc: Document, opts: TouchControlsOptions): TouchControls {
  const counts = new Map<string, number>();
  const pointerActions = new Map<number, { owner: HTMLElement; actions: Set<string> }>();
  const visuals = new Map<string, HTMLElement[]>();
  let destroyed = false;

  const setVisual = (action: string, on: boolean): void => {
    for (const el of visuals.get(action) ?? []) el.classList.toggle('nvp-ctl-on', on);
  };
  const acquire = (action: string): void => {
    const n = counts.get(action) ?? 0;
    counts.set(action, n + 1);
    if (n === 0) {
      setVisual(action, true);
      opts.press(action, true);
    }
  };
  const release = (action: string): void => {
    const n = counts.get(action) ?? 0;
    if (n <= 0) return;
    if (n === 1) {
      counts.delete(action);
      setVisual(action, false);
      opts.press(action, false);
    } else counts.set(action, n - 1);
  };
  /** O ponteiro `id` passa a segurar exatamente `next` (diferença: aperta o novo, solta o velho). */
  const update = (id: number, owner: HTMLElement, next: readonly string[], keepEmpty = false): void => {
    const cur = pointerActions.get(id);
    const prev = cur?.actions ?? new Set<string>();
    const want = new Set(next);
    for (const a of want) if (!prev.has(a)) acquire(a);
    for (const a of prev) if (!want.has(a)) release(a);
    if (want.size || keepEmpty) pointerActions.set(id, { owner, actions: want });
    else pointerActions.delete(id);
  };
  const endPointer = (id: number): void => {
    const cur = pointerActions.get(id);
    if (!cur) return;
    pointerActions.delete(id);
    for (const a of cur.actions) release(a);
  };

  const stop = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
  };
  const capture = (el: HTMLElement, id: number): void => {
    try {
      el.setPointerCapture?.(id);
    } catch {
      // ponteiro já solto (ou ambiente sem captura)
    }
  };
  const bindRelease = (el: HTMLElement): void => {
    const end = (e: Event): void => {
      const id = (e as PointerEvent).pointerId;
      if (pointerActions.get(id)?.owner !== el) return;
      if (e.type !== 'lostpointercapture') stop(e);
      endPointer(id);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  };

  const button = (action: string, label: string, round: boolean): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `nvp-btn nvp-ctl${round ? ' nvp-ctl-round' : ''}`;
    b.textContent = label;
    b.setAttribute('data-nv-ui', '');
    b.setAttribute('data-nv-action', `touch-${action}`);
    b.setAttribute('aria-label', label);
    b.addEventListener('pointerdown', (e) => {
      stop(e);
      if (destroyed) return;
      capture(b, e.pointerId);
      update(e.pointerId, b, [action]);
    });
    bindRelease(b);
    visuals.set(action, [...(visuals.get(action) ?? []), b]);
    return b;
  };

  const dpad = (moves: readonly (readonly [string, string])[]): HTMLElement => {
    const pad = doc.createElement('div');
    pad.className = 'nvp-dpad';
    pad.setAttribute('data-nv-ui', '');
    pad.setAttribute('data-nv-action', 'touch-dpad');
    pad.setAttribute('role', 'group');
    pad.setAttribute('aria-label', 'Direcional');
    const enabled = new Set(moves.map(([a]) => a));
    for (const dir of MOVE_ACTIONS) {
      const arm = doc.createElement('span');
      arm.className = `nvp-dpad-arm nvp-dpad-${dir}${enabled.has(dir) ? '' : ' nvp-dpad-off'}`;
      const label = moves.find(([a]) => a === dir)?.[1] ?? ARROWS[dir] ?? dir;
      arm.textContent = label;
      arm.setAttribute('aria-hidden', 'true');
      pad.appendChild(arm);
      if (enabled.has(dir)) visuals.set(dir, [...(visuals.get(dir) ?? []), arm]);
    }
    const directions = (e: PointerEvent): string[] => {
      const r = pad.getBoundingClientRect();
      const radius = Math.max(1, Math.min(r.width, r.height) / 2);
      return dpadDirections(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), radius).filter(
        (d) => enabled.has(d),
      );
    };
    pad.addEventListener('pointerdown', (e) => {
      stop(e);
      if (destroyed) return;
      capture(pad, e.pointerId);
      // registrado mesmo no centro (zona morta): o deslizar seguinte decide a direção
      update(e.pointerId, pad, directions(e), true);
    });
    pad.addEventListener('pointermove', (e) => {
      const cur = pointerActions.get(e.pointerId);
      if (!cur || cur.owner !== pad) return;
      stop(e);
      update(e.pointerId, pad, directions(e), true);
    });
    bindRelease(pad);
    return pad;
  };

  const layout = opts.layout;
  const el = doc.createElement('div');
  el.className = `nvp-controls nvp-controls-${layout}`;
  el.setAttribute('data-nv-ui', '');
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  const right = doc.createElement('div');
  right.className = 'nvp-ctl-cluster nvp-ctl-right';
  if (layout === 'row') {
    for (const [a, l] of opts.actions) right.appendChild(button(a, l, false));
  } else {
    const moves = opts.actions.filter(([a]) => MOVE_ACTIONS.includes(a));
    const rest = opts.actions.filter(([a]) => !MOVE_ACTIONS.includes(a));
    if (moves.length) {
      const left = doc.createElement('div');
      left.className = 'nvp-ctl-cluster nvp-ctl-left';
      if (layout === 'dpad') left.appendChild(dpad(moves));
      else {
        // split: ↑ em cima de ↓; ← → lado a lado embaixo (se houver)
        const vertical = moves.filter(([a]) => a === 'up' || a === 'down');
        const horizontal = moves.filter(([a]) => a === 'left' || a === 'right');
        if (vertical.length) {
          const col = doc.createElement('div');
          col.className = 'nvp-ctl-col';
          for (const [a, l] of vertical) col.appendChild(button(a, l, true));
          left.appendChild(col);
        }
        if (horizontal.length) {
          const row = doc.createElement('div');
          row.className = 'nvp-ctl-rowgrp';
          for (const [a, l] of horizontal) row.appendChild(button(a, l, true));
          left.appendChild(row);
        }
      }
      el.appendChild(left);
    }
    for (const [a, l] of rest) right.appendChild(button(a, l, true));
  }
  if (right.childElementCount) el.appendChild(right);

  const releaseAll = (): void => {
    for (const id of [...pointerActions.keys()]) {
      const owner = pointerActions.get(id)?.owner;
      endPointer(id);
      try {
        if (owner?.hasPointerCapture?.(id)) owner.releasePointerCapture(id);
      } catch {
        // já solto
      }
    }
  };

  return {
    el,
    layout,
    held: () => [...counts.keys()],
    releaseAll,
    destroy() {
      if (destroyed) return;
      releaseAll();
      destroyed = true;
      el.remove();
    },
  };
}
