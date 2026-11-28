/**
 * TECLADO DE PLANILHA da grade (F6, L05 — PLANO_F6 L05 (f)): o que cada tecla faz em cada modo, como no Excel que o
 * autor já conhece. PURO (testado no Node e, no happy-dom/Edge, pela grade).
 *
 * Modos da célula ativa:
 * - `nav` — a célula está selecionada (o texto todo marcado): setas/Tab/Enter MOVEM, Shift+setas ESTENDEM a faixa,
 *   F2 EDITA, digitar SUBSTITUI (vai para `enter`), Delete APAGA a faixa, Ctrl+C/X/V copiam/recortam/colam a faixa,
 *   Ctrl+Z/Ctrl+Y desfazem/refazem NA HISTÓRIA DO DOCUMENTO, Ctrl+A seleciona tudo, Home/End e Ctrl+Home/End vão às
 *   pontas, PageUp/PageDown andam uma tela;
 * - `enter` — digitando por cima (começou digitando): setas, Tab e Enter CONFIRMAM e movem; Esc CANCELA;
 * - `edit` — editando com o cursor (F2 ou clique duplo): ←/→/Home/End andam no texto; ↑/↓, Tab e Enter CONFIRMAM e
 *   movem; Esc CANCELA.
 */

export type GridMode = 'nav' | 'enter' | 'edit';

/** Posição de uma célula (linha e coluna da grade, a partir de 0). */
export interface CellPos {
  readonly row: number;
  readonly col: number;
}

/** Faixa retangular (inclusiva). */
export interface Bounds {
  readonly r0: number;
  readonly r1: number;
  readonly c0: number;
  readonly c1: number;
}

export function boundsOf(a: CellPos, b: CellPos): Bounds {
  return {
    r0: Math.min(a.row, b.row),
    r1: Math.max(a.row, b.row),
    c0: Math.min(a.col, b.col),
    c1: Math.max(a.col, b.col),
  };
}

export function inBounds(b: Bounds, row: number, col: number): boolean {
  return row >= b.r0 && row <= b.r1 && col >= b.c0 && col <= b.c1;
}

/** A linha `row` (índice de ANTES) depois que a linha `from` foi para `to` (as outras mantêm a ordem entre si). */
export function followRow(row: number, from: number, to: number): number {
  if (from === to) return row;
  if (row === from) return to;
  const r = row > from ? row - 1 : row;
  return r >= to ? r + 1 : r;
}

/** O que a tecla pede. */
export type KeyAction =
  /**
   * `rowStep` = quantas linhas a tecla anda a partir da célula ATIVA, antes de limitar à grade (Enter = 1, Shift+Enter
   * = −1, Tab na última coluna = 1…): quando confirmar MUDA a linha de lugar (a chave nova numa tabela em ordem
   * alfabética), a grade anda a partir de onde a linha FOI parar — segue a linha, não o índice.
   */
  | { kind: 'move'; to: CellPos; extend: boolean; commit: boolean; rowStep: number }
  | { kind: 'edit' }
  | { kind: 'cancel' }
  | { kind: 'clear' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'selectAll' }
  | { kind: 'open' }
  | { kind: 'native' };

/** A tecla como o evento a entrega (o que importa dela). */
export interface KeyInput {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/** Tipo da célula ativa (muda o que Enter/F2/espaço fazem). */
export type CellKind = 'text' | 'select' | 'check' | 'button' | 'static';

export interface GridShape {
  rows: number;
  cols: number;
  /** Linhas que cabem numa tela (PageUp/PageDown). */
  page: number;
}

const clampPos = (p: CellPos, s: GridShape): CellPos => ({
  row: Math.max(0, Math.min(Math.max(0, s.rows - 1), p.row)),
  col: Math.max(0, Math.min(Math.max(0, s.cols - 1), p.col)),
});

/**
 * A ação de uma tecla. `focus` = a ponta da faixa que anda com Shift (no Excel a célula ativa fica e a faixa cresce
 * pelo outro canto); `active` = a célula ativa.
 */
export function keyAction(
  e: KeyInput,
  mode: GridMode,
  kind: CellKind,
  active: CellPos,
  focus: CellPos,
  shape: GridShape,
): KeyAction {
  const ctrl = !!(e.ctrlKey || e.metaKey);
  const shift = !!e.shiftKey;
  const editing = mode !== 'nav';
  const move = (to: CellPos, extend = false, commit = editing): KeyAction => ({
    kind: 'move',
    to: clampPos(to, shape),
    extend,
    commit,
    rowStep: to.row - active.row,
  });
  const from = shift && !editing ? focus : active;
  // --- edição: Esc cancela; Enter/Tab confirmam e movem ------------------------------------------------------
  if (e.key === 'Escape') return editing ? { kind: 'cancel' } : { kind: 'native' };
  if (e.key === 'Enter') {
    if (e.altKey) return { kind: 'native' };
    if (!editing && kind === 'button' && !shift) return { kind: 'open' };
    return move({ row: active.row + (shift ? -1 : 1), col: active.col });
  }
  if (e.key === 'Tab') {
    if (ctrl || e.altKey) return { kind: 'native' };
    const last = shape.cols - 1;
    if (!shift && active.col >= last) {
      if (active.row >= shape.rows - 1) return { kind: 'native' }; // sai da grade
      return move({ row: active.row + 1, col: 0 });
    }
    if (shift && active.col <= 0) {
      if (active.row <= 0) return { kind: 'native' };
      return move({ row: active.row - 1, col: last });
    }
    return move({ row: active.row, col: active.col + (shift ? -1 : 1) });
  }
  // --- setas ---------------------------------------------------------------------------------------------------
  const arrows: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  };
  const d = arrows[e.key];
  if (d) {
    if (e.altKey && e.key === 'ArrowDown' && !editing && kind === 'select') return { kind: 'open' };
    if (mode === 'edit' && d[0] === 0) return { kind: 'native' }; // ←/→ andam no texto
    if (ctrl && !editing) {
      // Ctrl+seta: vai à ponta (como o Excel numa planilha cheia)
      const to =
        d[0] === -1
          ? { row: 0, col: from.col }
          : d[0] === 1
            ? { row: shape.rows - 1, col: from.col }
            : d[1] === -1
              ? { row: from.row, col: 0 }
              : { row: from.row, col: shape.cols - 1 };
      return move(to, shift, false);
    }
    return move({ row: from.row + d[0], col: from.col + d[1] }, shift && !editing);
  }
  if (editing) return { kind: 'native' };
  // --- só na navegação ---------------------------------------------------------------------------------------
  if (e.key === 'F2') return kind === 'text' ? { kind: 'edit' } : { kind: 'open' };
  if (e.key === ' ' && (kind === 'button' || kind === 'select') && !ctrl) return { kind: 'open' };
  if (e.key === 'Delete') return { kind: 'clear' };
  if (e.key === 'Home') return move({ row: ctrl ? 0 : from.row, col: 0 }, shift, false);
  if (e.key === 'End') return move({ row: ctrl ? shape.rows - 1 : from.row, col: shape.cols - 1 }, shift, false);
  if (e.key === 'PageDown') return move({ row: from.row + Math.max(1, shape.page), col: from.col }, shift, false);
  if (e.key === 'PageUp') return move({ row: from.row - Math.max(1, shape.page), col: from.col }, shift, false);
  if (ctrl && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !shift) return { kind: 'undo' };
    if (k === 'y' || (k === 'z' && shift)) return { kind: 'redo' };
    if (k === 'a') return { kind: 'selectAll' };
  }
  return { kind: 'native' };
}
