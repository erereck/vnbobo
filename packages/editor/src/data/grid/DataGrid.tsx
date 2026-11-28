/**
 * GRADE de planilha (F6, L05 — PLANO_F6 L05 "grade própria, virtualizada, sem dependência nova"): a MESMA grade nas
 * duas telas — Variáveis (painel) e Dados (janela). Linhas virtualizadas (só as que aparecem — mais uma folga — vão
 * para o DOM: uma tabela de 1.000 linhas rola como uma de 10), cabeçalho fixo em cima, colunas fixas à esquerda
 * (chave/nome), números de linha opcionais.
 *
 * Teclado de planilha (`keys.ts`): setas, Tab, Enter, F2, Esc, Delete, Home/End, PageUp/PageDown, Shift+setas
 * (faixa), Ctrl+A, Ctrl+C/Ctrl+X/Ctrl+V (texto com tabulações — o que o Excel e o Planilhas Google trocam), Ctrl+Z/
 * Ctrl+Y na história do DOCUMENTO. Digitar numa célula selecionada substitui o valor (os acentos pelo teclado
 * brasileiro funcionam: o próprio campo recebe o texto); F2 ou clique duplo editam com o cursor.
 *
 * A grade não sabe de documento: lê pelo `text(row, col)` e grava pelo `commit(row, col, texto)` — que devolve um
 * PROBLEMA (a célula fica vermelha, com o texto digitado, e nada é gravado), `null` ou, quando a gravação MUDA a linha
 * de lugar (a chave nova numa tabela em ordem alfabética, o nome numa grade ordenada por nome), `{ row }` = onde a
 * linha foi parar: a grade SEGUE A LINHA (a célula ativa vai junto, e o Tab/Enter seguinte anda a partir dela — senão o
 * que se digita depois cairia noutra linha). Texto pendente é confirmado no `flushPending` do store (Salvar não perde
 * o que está sendo digitado). Confirmar sem ter mudado nada (F2 + Enter, clicar fora) não grava.
 */
import { makeStyles, mergeClasses, tokens, useFocusableGroup } from '@fluentui/react-components';
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useEditorEnv } from '../../app/env.tsx';
import { parseDelimited, toDelimited } from '../delimited.ts';
import {
  boundsOf,
  followRow,
  inBounds,
  keyAction,
  type Bounds,
  type CellKind,
  type CellPos,
  type GridMode,
} from './keys.ts';

export type { Bounds, CellPos } from './keys.ts';
export { followRow } from './keys.ts';

/** Opção de uma célula de lista suspensa. */
export interface GridOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface GridColumn {
  /** ID estável (`data-col-id`). */
  readonly id: string;
  /** Título do cabeçalho. */
  readonly label: string;
  readonly width: number;
  readonly kind: CellKind;
  /** Fixa à esquerda (só as primeiras colunas). */
  readonly sticky?: boolean;
  /** Opções (`select`). */
  options?(row: number): readonly GridOption[];
  /** A célula aceita edição? (padrão: sim) */
  editable?(row: number): boolean;
  /** Nome acessível do controle da célula. */
  cellLabel?(row: number): string;
  /** Atributos de conferência (`data-*`) do controle da célula. */
  cellAttrs?(row: number): Readonly<Record<string, string>>;
  /** Conteúdo extra do cabeçalho (menu ▾). */
  readonly header?: ReactNode;
  /** Dica do cabeçalho. */
  readonly headerTitle?: string;
  readonly align?: 'start' | 'end';
}

/**
 * Resultado de `commit`: `null` = gravou (ou nada a gravar); texto = o problema (a célula fica vermelha); `{ row }` =
 * gravou e a linha confirmada agora está no índice `row` (a grade reordenou).
 */
export type GridCommit = string | null | { readonly row: number };

export interface DataGridHandle {
  /** Seleciona e foca uma célula (rola até ela). */
  focusCell(row: number, col: number): void;
  /** A célula ativa e a faixa. */
  selection(): { active: CellPos; bounds: Bounds };
}

export interface DataGridProps {
  /** Nome acessível da grade. */
  label: string;
  columns: readonly GridColumn[];
  rowCount: number;
  /** Muda quando os dados mudam (as linhas visíveis são redesenhadas). */
  version: unknown;
  rowKey(row: number): string;
  /** Texto de uma célula (o que edita e o que é copiado). */
  text(row: number, col: number): string;
  /** O que a célula MOSTRA quando é `button`/`static` (miniatura, nome). Padrão: `text`. */
  display?(row: number, col: number): ReactNode;
  /** Problema do valor guardado (célula marcada em vermelho, com a dica). */
  problem?(row: number, col: number): string | null;
  /** Linha marcada (ex. variável colada com nome inválido). */
  rowTone?(row: number): 'error' | undefined;
  /** Números de linha à esquerda. */
  rowNumbers?: boolean;
  /**
   * Células de TEXTO fora da ativa desenhadas como texto, sem `<input>` (a ativa continua um campo de verdade — é
   * nela que se digita, com os acentos e a área de transferência nativos). Para tabelas GRANDES (Dados): cada
   * `<input>` traz a sua árvore interna, e rolar 1.000 linhas cria/remove dezenas por quadro (medido no Edge: menos
   * ~2–3 ms de CPU por quadro). Padrão: todas as células são campos (Variáveis — os testes e roteiros do E11 acham
   * `input[data-field=…]` em toda linha).
   */
  lightCells?: boolean;
  /** Confirma o texto de uma célula (`GridCommit`: `null` = gravou; texto = o problema; `{ row }` = a linha mudou de lugar). */
  commit(row: number, col: number, text: string): GridCommit;
  /** Colar uma planilha a partir de `at` (UMA entrada de desfazer — quem chama monta o comando). */
  onPaste?(at: CellPos, cells: string[][]): void;
  /** Apagar a faixa (Delete, Ctrl+X). */
  onClear?(bounds: Bounds): void;
  /** Célula `button`: Enter, espaço, F2 ou clique. */
  onActivate?(row: number, col: number): void;
  /** A seleção mudou. */
  onSelect?(active: CellPos, bounds: Bounds): void;
  /** Altura (px ou CSS). Padrão: ocupa o pai (flex). */
  height?: number | string;
  testId?: string;
  /** Texto quando não há linhas. */
  emptyText?: string;
  /** Referência imperativa (focar uma célula depois de inserir uma linha). */
  handle?: Ref<DataGridHandle>;
  /**
   * Grades com a MESMA chave passam o foco uma à outra (`queueGridFocus`): a grade que monta no lugar de outra — a
   * janela Dados troca a tabela mostrada ao renomear e ao desfazer/refazer um renomear — fica com o foco quando ele se
   * perdeu (senão ele cai no `body` e Ctrl+Y/setas não fazem nada até clicar numa célula).
   */
  refocusKey?: string;
}

// ---------------------------------------------------------------------------
// Passar o foco entre grades (`refocusKey`)
// ---------------------------------------------------------------------------

/** Pedido de foco por chave: a célula (`null` = a ativa) e quando foi pedido (pedido velho não vale). */
const refocusSlots = new Map<string, { pos: CellPos | null; at: number }>();
/** A grade montada de cada chave: foca uma célula (a última que montou). */
const mountedGrids = new Map<string, (pos: CellPos | null) => void>();
const REFOCUS_MS = 2000;

/** O foco está perdido (no `body`, ou num elemento que saiu da página)? */
function focusLost(): boolean {
  if (typeof document === 'undefined') return false;
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected;
}

/**
 * Pede o foco para a grade da chave `key` (a que montar em seguida — a tabela renomeada — ou, se nenhuma montar, a que
 * já está na tela), na célula `pos` (`null` = a ativa). Só age se o foco estiver perdido: não rouba o foco de quem
 * o tem.
 */
export function queueGridFocus(key: string, pos: CellPos | null = null): void {
  const slot = { pos, at: Date.now() };
  refocusSlots.set(key, slot);
  setTimeout(() => {
    if (refocusSlots.get(key) !== slot) return;
    refocusSlots.delete(key);
    if (focusLost()) mountedGrids.get(key)?.(pos);
  }, 0);
}

/** Altura da linha (px): 28 no mouse, 44 com toque como ponteiro principal (alvos ≥ 44 px). */
export function gridRowHeight(): number {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true ? 44 : 28;
  } catch {
    return 28;
  }
}

/** Altura do cabeçalho (px): 30 no mouse, 44 com toque (o menu ▾ das colunas é um alvo de toque ≥ 44 px). */
export function gridHeaderHeight(): number {
  return gridRowHeight() === 44 ? 44 : 30;
}

/** Linhas a mais desenhadas acima/abaixo da tela. */
export const GRID_OVERSCAN = 6;
/** Altura da tela quando o navegador ainda não mediu (happy-dom, primeiro quadro). */
const FALLBACK_VIEWPORT = 600;
const ROWNUM_W = 44;

const useStyles = makeStyles({
  root: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    minWidth: 0,
    flexGrow: 1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    overflow: 'hidden',
  },
  // fundo OPACO no próprio rolador: o Chromium rola na GPU (sem repintar nem recompor a página a cada quadro — medido
  // no Edge: a CPU por quadro rolando devagar cai de ~5,3 para ~3,4 ms)
  scroller: {
    position: 'relative',
    overflow: 'auto',
    flexGrow: 1,
    minHeight: 0,
    outlineStyle: 'none',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  header: {
    position: 'sticky',
    top: 0,
    zIndex: 3,
    display: 'flex',
    backgroundColor: tokens.colorNeutralBackground3,
    borderBottom: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  hcell: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    flexShrink: 0,
    boxSizing: 'border-box',
    padding: '0 4px 0 6px',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    backgroundColor: tokens.colorNeutralBackground3,
    cursor: 'default',
    userSelect: 'none',
  },
  hlabel: { overflow: 'hidden', textOverflow: 'ellipsis', flexGrow: 1 },
  row: { position: 'absolute', left: 0, display: 'flex' },
  cell: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    flexShrink: 0,
    boxSizing: 'border-box',
    borderRight: `1px solid ${tokens.colorNeutralStroke3}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    backgroundColor: tokens.colorNeutralBackground1,
    fontSize: tokens.fontSizeBase200,
    overflow: 'hidden',
  },
  sticky: { position: 'sticky', zIndex: 2 },
  stickyHeader: { position: 'sticky', zIndex: 4 },
  rownum: {
    justifyContent: 'flex-end',
    paddingRight: '6px',
    color: tokens.colorNeutralForeground3,
    backgroundColor: tokens.colorNeutralBackground3,
    userSelect: 'none',
    cursor: 'pointer',
  },
  inRange: { backgroundColor: tokens.colorBrandBackground2 },
  active: { outline: `2px solid ${tokens.colorBrandStroke1}`, outlineOffset: '-2px', zIndex: 1 },
  bad: { color: tokens.colorPaletteRedForeground1 },
  badCell: { outline: `2px solid ${tokens.colorPaletteRedBorder2}`, outlineOffset: '-2px' },
  rowError: { backgroundColor: tokens.colorPaletteRedBackground1 },
  readOnly: { color: tokens.colorNeutralForeground3 },
  control: {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    borderTopStyle: 'none',
    borderRightStyle: 'none',
    borderBottomStyle: 'none',
    borderLeftStyle: 'none',
    backgroundColor: 'transparent',
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    padding: '0 6px',
    outlineStyle: 'none',
    minWidth: 0,
  },
  /** Navegando: o texto fica marcado (digitar substitui) mas sem o realce azul — como a célula do Excel. */
  navInput: { '::selection': { backgroundColor: 'transparent' }, cursor: 'cell' },
  end: { textAlign: 'end' },
  /** Célula de texto LEVE (`lightCells`): o texto como o campo o mostraria — uma linha, sem quebrar, cortado. */
  light: { display: 'flex', alignItems: 'center', whiteSpace: 'pre', overflow: 'hidden', cursor: 'cell' },
  lightEnd: { justifyContent: 'flex-end' },
  button: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    justifyContent: 'flex-start',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  check: { width: '16px', height: '16px', margin: '0 auto', cursor: 'pointer' },
  empty: { padding: '12px', color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  problem: {
    padding: '4px 8px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorPaletteRedForeground1,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
});

const cellId = (row: number, col: number): string => `${row}:${col}`;

/** Algumas teclas digitadas mudam o valor sem passar pelo campo (lista suspensa, caixa). */
interface Live {
  active: CellPos;
  anchor: CellPos;
  focus: CellPos;
  mode: GridMode;
  draft: string | null;
  invalid: { row: number; col: number; text: string; problem: string } | null;
}

export function DataGrid(props: DataGridProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  // o Tab é da GRADE (anda entre as células, como no Excel): o Tabster do Fluent não o trata aqui dentro (sem isto o
  // Shift+Tab nem chegava à grade — medido no Edge)
  const tabster = useFocusableGroup({
    tabBehavior: 'unlimited',
    ignoreDefaultKeydown: { Tab: true, Escape: true, Enter: true },
  });
  const rh = useMemo(() => gridRowHeight(), []);
  const headerH = useMemo(() => gridHeaderHeight(), []);
  const scroller = useRef<HTMLDivElement | null>(null);
  // a 1ª linha VISÍVEL (não o `scrollTop` em px): rolar dentro da mesma linha não redesenha a grade
  const [topRow, setTopRow] = useState(0);
  const [viewport, setViewport] = useState(FALLBACK_VIEWPORT);
  const [active, setActive] = useState<CellPos>({ row: 0, col: 0 });
  const [anchor, setAnchor] = useState<CellPos>({ row: 0, col: 0 });
  const [focusPos, setFocusPos] = useState<CellPos>({ row: 0, col: 0 });
  const [mode, setMode] = useState<GridMode>('nav');
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<Live['invalid']>(null);
  const [, bump] = useState(0);
  const live = useRef<Live>({ active, anchor, focus: focusPos, mode, draft, invalid });
  live.current = { active, anchor, focus: focusPos, mode, draft, invalid };
  const propsRef = useRef(props);
  propsRef.current = props;
  /** Pedido de foco depois do próximo desenho (`select` = marcar o texto: navegação). */
  const wantFocus = useRef<{ caret: 'all' | 'end' | 'keep' } | null>(null);
  /** Clique que acabou de dar o foco (o `mouseup` não desmarca o texto). */
  const clickFocus = useRef(false);
  /** A última confirmação mudou a linha de lugar: de onde para onde (quem move a seleção depois segue a linha). */
  const lastMove = useRef<{ from: number; to: number } | null>(null);

  const cols = props.columns;
  const rows = props.rowCount;
  const bounds = boundsOf(anchor, focusPos);
  const stickyLeft = useMemo(() => {
    const out: number[] = [];
    let x = props.rowNumbers ? ROWNUM_W : 0;
    for (const c of cols) {
      out.push(x);
      x += c.width;
    }
    return out;
  }, [cols, props.rowNumbers]);
  const totalWidth = (props.rowNumbers ? ROWNUM_W : 0) + cols.reduce((s, c) => s + c.width, 0);

  // --- medidas da tela --------------------------------------------------------------------------------------
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = (): void => setViewport(el.clientHeight > 0 ? el.clientHeight : FALLBACK_VIEWPORT);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // as linhas encolheram (linha excluída): a célula ativa volta para dentro
  useEffect(() => {
    if (active.row >= rows && rows > 0) {
      const p = { row: rows - 1, col: Math.min(active.col, Math.max(0, cols.length - 1)) };
      setActive(p);
      setAnchor(p);
      setFocusPos(p);
    }
  }, [rows, cols.length, active]);

  const first = Math.max(0, topRow - GRID_OVERSCAN);
  const last = Math.min(rows - 1, topRow + Math.ceil(viewport / rh) + 1 + GRID_OVERSCAN);

  // --- confirmar / cancelar -------------------------------------------------------------------------------
  /** A célula ativa (e a faixa) vai para a linha `to` — a linha confirmada mudou de lugar. */
  const relocate = useCallback((from: number, to: number): void => {
    lastMove.current = { from, to };
    const p = { row: to, col: live.current.active.col };
    setActive(p);
    setAnchor(p);
    setFocusPos(p);
    live.current = { ...live.current, active: p, anchor: p, focus: p };
    propsRef.current.onSelect?.(p, boundsOf(p, p));
  }, []);

  const commitDraft = useCallback((): boolean => {
    lastMove.current = null;
    const l = live.current;
    if (l.mode === 'nav' || l.draft === null) return true;
    const { row, col } = l.active;
    // sem edição de verdade (F2 + Enter, clique duplo + sair): nada a gravar — regravar pelo texto mudaria o dado
    // (lista de objetos virando textos, número de uma coluna de texto virando texto) e criaria uma entrada de desfazer
    const res =
      !l.invalid && l.draft === propsRef.current.text(row, col) ? null : propsRef.current.commit(row, col, l.draft);
    if (typeof res === 'string') {
      setInvalid({ row, col, text: l.draft, problem: res });
      live.current = { ...live.current, invalid: { row, col, text: l.draft, problem: res } };
      return false;
    }
    setMode('nav');
    setDraft(null);
    setInvalid(null);
    live.current = { ...live.current, mode: 'nav', draft: null, invalid: null };
    if (res && res.row !== row && res.row >= 0) relocate(row, res.row);
    return true;
  }, [relocate]);

  const cancelDraft = useCallback((): void => {
    setMode('nav');
    setDraft(null);
    setInvalid(null);
    live.current = { ...live.current, mode: 'nav', draft: null, invalid: null };
    wantFocus.current = { caret: 'all' };
  }, []);

  // Salvar (e qualquer `flushPending`) confirma a célula em edição
  useEffect(() => env.store.getState().registerFlush(() => void commitDraft()), [env, commitDraft]);

  // --- seleção e rolagem ----------------------------------------------------------------------------------
  const scrollIntoView = useCallback(
    (p: CellPos): void => {
      const el = scroller.current;
      if (!el) return;
      const top = p.row * rh;
      const h = el.clientHeight || viewport;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + rh > el.scrollTop + h - headerH) el.scrollTop = top + rh - h + headerH;
      const col = cols[p.col];
      if (col && !col.sticky) {
        const fixed = (props.rowNumbers ? ROWNUM_W : 0) + cols.filter((c) => c.sticky).reduce((s, c) => s + c.width, 0);
        const left = stickyLeft[p.col] as number;
        const w = el.clientWidth || totalWidth;
        if (left - fixed < el.scrollLeft) el.scrollLeft = left - fixed;
        else if (left + col.width > el.scrollLeft + w) el.scrollLeft = left + col.width - w;
      }
      setTopRow(Math.floor(el.scrollTop / rh));
    },
    [cols, rh, headerH, viewport, stickyLeft, totalWidth, props.rowNumbers],
  );

  const select = useCallback(
    (to: CellPos, extend: boolean, caret: 'all' | 'end' | 'keep' = 'all'): void => {
      const l = live.current;
      if (extend) {
        setFocusPos(to);
        live.current = { ...l, focus: to };
      } else {
        setActive(to);
        setAnchor(to);
        setFocusPos(to);
        live.current = { ...l, active: to, anchor: to, focus: to };
      }
      scrollIntoView(to);
      wantFocus.current = { caret };
      const b = extend ? boundsOf(l.anchor, to) : boundsOf(to, to);
      propsRef.current.onSelect?.(extend ? l.active : to, b);
    },
    [scrollIntoView],
  );

  useImperativeHandle(
    props.handle,
    () => ({
      focusCell: (row, col) => {
        if (!commitDraft()) return;
        select({ row: Math.max(0, Math.min(rows - 1, row)), col: Math.max(0, Math.min(cols.length - 1, col)) }, false);
      },
      selection: () => ({ active: live.current.active, bounds: boundsOf(live.current.anchor, live.current.focus) }),
    }),
    [commitDraft, select, rows, cols.length],
  );

  // outra grade da mesma chave pediu o foco (a tabela renomeada montou no lugar da antiga): fica com ele
  const refocusKey = props.refocusKey;
  const selectRef = useRef(select);
  selectRef.current = select;
  useLayoutEffect(() => {
    if (!refocusKey) return;
    const focusAt = (pos: CellPos | null): void => {
      const n = propsRef.current.rowCount;
      const c = propsRef.current.columns.length;
      if (!n || !c) {
        scroller.current?.querySelector<HTMLElement>('[data-cell]')?.focus({ preventScroll: true });
        return;
      }
      const at = pos ?? live.current.active;
      selectRef.current(
        { row: Math.max(0, Math.min(n - 1, at.row)), col: Math.max(0, Math.min(c - 1, at.col)) },
        false,
      );
      bump((x) => x + 1);
    };
    mountedGrids.set(refocusKey, focusAt);
    const slot = refocusSlots.get(refocusKey);
    if (slot && Date.now() - slot.at < REFOCUS_MS && focusLost()) {
      refocusSlots.delete(refocusKey);
      focusAt(slot.pos);
    }
    return () => {
      if (mountedGrids.get(refocusKey) === focusAt) mountedGrids.delete(refocusKey);
    };
  }, [refocusKey]);

  // foco pedido: depois do desenho (a linha pode ter acabado de entrar na tela)
  useLayoutEffect(() => {
    const want = wantFocus.current;
    if (!want) return;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-cell="${cellId(active.row, active.col)}"]`);
    if (!el) return;
    wantFocus.current = null;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    if (el instanceof HTMLInputElement && el.type === 'text') {
      if (want.caret === 'all') el.select();
      else if (want.caret === 'end') el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  // --- área de transferência --------------------------------------------------------------------------------
  const rangeText = (b: Bounds): string => {
    const out: string[][] = [];
    for (let r = b.r0; r <= b.r1; r++) {
      const line: string[] = [];
      for (let c = b.c0; c <= b.c1; c++) line.push(propsRef.current.text(r, c));
      out.push(line);
    }
    return toDelimited(out, '\t');
  };

  const onCopy = (e: ReactClipboardEvent<HTMLDivElement>, cut = false): void => {
    if (live.current.mode !== 'nav' || !isCell(e.target)) return;
    const b = boundsOf(live.current.anchor, live.current.focus);
    e.clipboardData.setData('text/plain', rangeText(b));
    e.preventDefault();
    if (cut) propsRef.current.onClear?.(b);
  };

  const onPaste = (e: ReactClipboardEvent<HTMLDivElement>): void => {
    if (!isCell(e.target)) return;
    const text = e.clipboardData.getData('text/plain');
    const l = live.current;
    // editando: texto de uma linha só vai para dentro do campo (o normal)
    if (l.mode !== 'nav' && !/[\t\n\r]/.test(text.replace(/[\r\n]+$/, ''))) return;
    e.preventDefault();
    if (!propsRef.current.onPaste) return;
    if (l.mode !== 'nav') cancelDraft();
    const cells = parseDelimited(text, '\t');
    if (!cells.length) return;
    const b = boundsOf(l.anchor, l.focus);
    propsRef.current.onPaste({ row: b.r0, col: b.c0 }, cells);
    wantFocus.current = { caret: 'all' };
  };

  // --- teclado -------------------------------------------------------------------------------------------
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!isCell(e.target) || e.nativeEvent.isComposing) return;
    const l = live.current;
    const kind = cols[l.active.col]?.kind ?? 'static';
    const action = keyAction(e, l.mode, kind, l.active, l.focus, {
      rows,
      cols: cols.length,
      page: Math.max(1, Math.floor((viewport - headerH) / rh) - 1),
    });
    switch (action.kind) {
      case 'native':
        // tecla do campo (digitar, ←/→ no texto): fica com ele; nada sobe para os atalhos do editor
        if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
        return;
      case 'move': {
        e.preventDefault();
        e.stopPropagation();
        let to = action.to;
        if (action.commit) {
          if (!commitDraft()) return;
          // a linha confirmada mudou de lugar: anda a partir de onde ELA foi parar (Tab = a próxima coluna dela)
          const moved = lastMove.current;
          if (moved && moved.from === l.active.row)
            to = { row: Math.max(0, Math.min(rows - 1, moved.to + action.rowStep)), col: action.to.col };
        }
        select(to, action.extend);
        return;
      }
      case 'edit': {
        e.preventDefault();
        e.stopPropagation();
        if (!isEditable(l.active)) return;
        const text = propsRef.current.text(l.active.row, l.active.col);
        setMode('edit');
        setDraft(text);
        live.current = { ...live.current, mode: 'edit', draft: text };
        wantFocus.current = { caret: 'end' };
        return;
      }
      case 'cancel':
        e.preventDefault();
        e.stopPropagation(); // a janela (Dados) não fecha: o Esc era da célula
        cancelDraft();
        return;
      case 'clear':
        e.preventDefault();
        e.stopPropagation();
        propsRef.current.onClear?.(boundsOf(l.anchor, l.focus));
        return;
      case 'undo':
      case 'redo': {
        e.preventDefault();
        e.stopPropagation();
        const st = env.store.getState();
        st.flushPending();
        // desfazer pode trocar a tabela mostrada (desfazer um renomear): a grade que montar no lugar fica com o foco
        if (propsRef.current.refocusKey) queueGridFocus(propsRef.current.refocusKey, live.current.active);
        if (action.kind === 'undo') st.undo();
        else st.redo();
        wantFocus.current = { caret: 'all' };
        return;
      }
      case 'selectAll':
        e.preventDefault();
        e.stopPropagation();
        setAnchor({ row: 0, col: 0 });
        setFocusPos({ row: Math.max(0, rows - 1), col: Math.max(0, cols.length - 1) });
        return;
      case 'open': {
        e.preventDefault();
        e.stopPropagation();
        if (kind === 'button') propsRef.current.onActivate?.(l.active.row, l.active.col);
        else if (kind === 'select') {
          const el = e.target as HTMLSelectElement & { showPicker?: () => void };
          try {
            el.showPicker?.();
          } catch {
            // navegador sem `showPicker`: as setas com Alt continuam
          }
        }
        return;
      }
    }
  };

  const isEditable = (p: CellPos): boolean => {
    const c = cols[p.col];
    return !!c && c.kind !== 'static' && (c.editable?.(p.row) ?? true);
  };

  // --- células --------------------------------------------------------------------------------------------
  const onCellFocus = (clicked: number, col: number): void => {
    const l = live.current;
    if (l.active.row === clicked && l.active.col === col) return;
    // foco por clique/Tab do navegador numa célula que não era a ativa; a célula com valor recusado SEGURA o foco
    const editing = l.mode !== 'nav';
    if (editing && !commitDraft()) {
      wantFocus.current = { caret: 'end' };
      bump((n) => n + 1);
      return;
    }
    // a confirmação mudou a linha de lugar: a célula clicada é a da MESMA linha que estava ali (que pode ter andado)
    const moved = editing ? lastMove.current : null;
    const row = moved ? followRow(clicked, moved.from, moved.to) : clicked;
    if (moved) wantFocus.current = { caret: 'all' };
    setActive({ row, col });
    setAnchor({ row, col });
    setFocusPos({ row, col });
    live.current = { ...live.current, active: { row, col }, anchor: { row, col }, focus: { row, col } };
    // célula LEVE (texto sem campo) recebeu o foco (clique): o campo entra no lugar dela e fica com o foco, todo marcado
    if (propsRef.current.lightCells && cols[col]?.kind === 'text') wantFocus.current = { caret: 'all' };
    propsRef.current.onSelect?.({ row, col }, boundsOf({ row, col }, { row, col }));
  };

  const onTextChange = (typed: number, col: number, value: string): void => {
    const l = live.current;
    let row = typed;
    if (l.active.row !== typed || l.active.col !== col) {
      const editing = l.mode !== 'nav';
      if (editing && !commitDraft()) return;
      const moved = editing ? lastMove.current : null;
      if (moved) {
        row = followRow(typed, moved.from, moved.to);
        wantFocus.current = { caret: 'end' };
      }
      setActive({ row, col });
      setAnchor({ row, col });
      setFocusPos({ row, col });
    }
    const next: GridMode = l.mode === 'edit' && l.active.row === row && l.active.col === col ? 'edit' : 'enter';
    setMode(next);
    setDraft(value);
    setInvalid((cur) => (cur && cur.row === row && cur.col === col ? null : cur));
    live.current = {
      ...live.current,
      active: { row, col },
      anchor: { row, col },
      focus: { row, col },
      mode: next,
      draft: value,
    };
  };

  const onDirectCommit = (row: number, col: number, value: string): void => {
    const res = propsRef.current.commit(row, col, value);
    if (typeof res === 'string') {
      setInvalid({ row, col, text: value, problem: res });
      return;
    }
    setInvalid(null);
    const l = live.current;
    if (res && res.row !== row && res.row >= 0 && l.active.row === row && l.active.col === col) {
      relocate(row, res.row);
      wantFocus.current = { caret: 'all' };
    }
  };

  const onMouseDown = (row: number, col: number, shift: boolean, e: { preventDefault(): void }): void => {
    const l = live.current;
    if (shift) {
      e.preventDefault();
      setFocusPos({ row, col });
      live.current = { ...l, focus: { row, col } };
      return;
    }
    const kind = cols[col]?.kind;
    if (l.active.row === row && l.active.col === col) {
      // clicar de novo na célula selecionada (navegando) não edita — como no Excel: F2, clique duplo ou digitar;
      // o texto continua todo marcado (digitar substitui)
      if (kind === 'text' && l.mode === 'nav') {
        if (document.activeElement === (e as { currentTarget?: unknown }).currentTarget) e.preventDefault();
        else clickFocus.current = true; // a grade ainda não tinha o foco: o clique dá o foco e marca o texto
      }
      return;
    }
    clickFocus.current = kind === 'text';
  };

  /** Clique duplo numa célula de texto: edita com o cursor (o fim do texto). */
  const onDoubleClick = (clicked: number, col: number): void => {
    const l = live.current;
    if (cols[col]?.kind !== 'text' || !isEditable({ row: clicked, col })) return;
    if (l.mode !== 'nav' && l.active.row === clicked && l.active.col === col) return;
    let row = clicked;
    if (l.active.row !== clicked || l.active.col !== col) {
      // o clique duplo chegou sem o foco ter passado pela célula: ela vira a ativa (o rascunho é DELA)
      const editing = l.mode !== 'nav';
      if (editing && !commitDraft()) return;
      const moved = editing ? lastMove.current : null;
      if (moved) row = followRow(clicked, moved.from, moved.to);
      const p = { row, col };
      setActive(p);
      setAnchor(p);
      setFocusPos(p);
      live.current = { ...live.current, active: p, anchor: p, focus: p };
      propsRef.current.onSelect?.(p, boundsOf(p, p));
    }
    const text = propsRef.current.text(row, col);
    setMode('edit');
    setDraft(text);
    live.current = { ...live.current, mode: 'edit', draft: text };
    wantFocus.current = { caret: 'end' };
  };

  const colHeaderClick = (col: number, shift: boolean): void => {
    if (!commitDraft() || rows === 0) return;
    const a = shift ? live.current.anchor : { row: 0, col };
    setActive({ row: 0, col: shift ? live.current.active.col : col });
    setAnchor({ row: 0, col: a.col });
    setFocusPos({ row: rows - 1, col });
    live.current = { ...live.current, anchor: { row: 0, col: a.col }, focus: { row: rows - 1, col } };
    wantFocus.current = { caret: 'all' };
    propsRef.current.onSelect?.({ row: 0, col }, boundsOf({ row: 0, col: a.col }, { row: rows - 1, col }));
  };

  const rowHeaderClick = (clicked: number, shift: boolean): void => {
    if (!commitDraft()) return;
    const moved = lastMove.current;
    const row = moved ? followRow(clicked, moved.from, moved.to) : clicked;
    const a = shift ? live.current.anchor : { row, col: 0 };
    setActive({ row: shift ? live.current.active.row : row, col: 0 });
    setAnchor({ row: a.row, col: 0 });
    setFocusPos({ row, col: Math.max(0, cols.length - 1) });
    live.current = { ...live.current, anchor: { row: a.row, col: 0 }, focus: { row, col: cols.length - 1 } };
    wantFocus.current = { caret: 'all' };
    propsRef.current.onSelect?.({ row, col: 0 }, boundsOf({ row: a.row, col: 0 }, { row, col: cols.length - 1 }));
  };

  const rowsOut: ReactNode[] = [];
  for (let r = first; r <= last; r++) {
    rowsOut.push(
      <GridRow
        key={props.rowKey(r)}
        row={r}
        top={headerH + r * rh}
        height={rh}
        width={totalWidth}
        props={props}
        version={props.version}
        styles={styles}
        stickyLeft={stickyLeft}
        activeCol={active.row === r ? active.col : -1}
        mode={active.row === r ? mode : 'nav'}
        draft={active.row === r ? draft : null}
        invalid={invalid && invalid.row === r ? invalid : null}
        rangeC0={
          r >= bounds.r0 && r <= bounds.r1 && (bounds.r0 !== bounds.r1 || bounds.c0 !== bounds.c1) ? bounds.c0 : -1
        }
        rangeC1={r >= bounds.r0 && r <= bounds.r1 ? bounds.c1 : -1}
        handlers={{
          onCellFocus,
          onTextChange,
          onDirectCommit,
          onMouseDown,
          onDoubleClick,
          commitDraft,
          rowHeaderClick,
          clickFocus,
        }}
      />,
    );
  }

  return (
    <div
      className={styles.root}
      {...tabster}
      role="grid"
      aria-label={props.label}
      aria-rowcount={rows + 1}
      aria-colcount={cols.length}
      data-testid={props.testId}
      style={props.height !== undefined ? { height: props.height, flexGrow: 0 } : undefined}
      onKeyDown={onKeyDown}
      onCopy={(e) => onCopy(e)}
      onCut={(e) => onCopy(e, true)}
      onPaste={onPaste}
    >
      <div
        ref={scroller}
        className={styles.scroller}
        onScroll={(e) => setTopRow(Math.floor((e.target as HTMLDivElement).scrollTop / rh))}
        data-grid-scroller=""
      >
        <div style={{ position: 'relative', width: totalWidth, height: headerH + rows * rh }}>
          <div className={styles.header} role="row" aria-rowindex={1} style={{ width: totalWidth, height: headerH }}>
            {props.rowNumbers ? (
              <div
                className={mergeClasses(styles.hcell, styles.stickyHeader)}
                style={{ width: ROWNUM_W, left: 0 }}
                role="columnheader"
                aria-label="Linha"
              />
            ) : null}
            {cols.map((c, ci) => (
              <div
                key={c.id}
                className={mergeClasses(styles.hcell, c.sticky && styles.stickyHeader)}
                style={{ width: c.width, ...(c.sticky ? { left: stickyLeft[ci] } : {}) }}
                role="columnheader"
                aria-colindex={ci + 1}
                title={c.headerTitle}
                data-col-id={c.id}
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  e.preventDefault();
                  colHeaderClick(ci, e.shiftKey);
                }}
              >
                <span className={styles.hlabel}>{c.label}</span>
                {c.header}
              </div>
            ))}
          </div>
          {rowsOut}
        </div>
        {rows === 0 && props.emptyText ? (
          // grade vazia: a área recebe o foco e o COLAR (uma planilha inteira vira as linhas)
          <div
            className={styles.empty}
            tabIndex={0}
            data-cell="empty"
            role="note"
            aria-label={`${props.label}: ${props.emptyText}`}
          >
            {props.emptyText}
          </div>
        ) : null}
      </div>
      {invalid ? (
        <div className={styles.problem} role="alert" data-grid-problem="">
          {invalid.problem}
        </div>
      ) : null}
    </div>
  );
}

/** O alvo é o controle de uma célula (não um menu do cabeçalho)? */
function isCell(target: EventTarget | null): boolean {
  return !!(target as HTMLElement | null)?.closest?.('[data-cell]');
}

interface RowHandlers {
  onCellFocus(row: number, col: number): void;
  onTextChange(row: number, col: number, value: string): void;
  onDirectCommit(row: number, col: number, value: string): void;
  onMouseDown(row: number, col: number, shift: boolean, e: { preventDefault(): void }): void;
  onDoubleClick(row: number, col: number): void;
  commitDraft(): boolean;
  rowHeaderClick(row: number, shift: boolean): void;
  clickFocus: { current: boolean };
}

interface GridRowProps {
  row: number;
  top: number;
  height: number;
  width: number;
  props: DataGridProps;
  version: unknown;
  styles: ReturnType<typeof useStyles>;
  stickyLeft: readonly number[];
  activeCol: number;
  mode: GridMode;
  draft: string | null;
  invalid: Live['invalid'];
  rangeC0: number;
  rangeC1: number;
  handlers: RowHandlers;
}

/** Uma linha (memo: rolar só desenha as linhas que ENTRAM na tela). */
const GridRow = memo(
  function GridRow(p: GridRowProps) {
    const { row, props, styles, handlers } = p;
    const tone = props.rowTone?.(row);
    return (
      <div
        className={styles.row}
        role="row"
        aria-rowindex={row + 2}
        style={{ top: p.top, height: p.height, width: p.width }}
        data-row={row}
      >
        {props.rowNumbers ? (
          <div
            className={mergeClasses(styles.cell, styles.sticky, styles.rownum)}
            style={{ width: ROWNUM_W, left: 0 }}
            role="rowheader"
            onMouseDown={(e) => {
              e.preventDefault();
              handlers.rowHeaderClick(row, e.shiftKey);
            }}
          >
            {row + 1}
          </div>
        ) : null}
        {props.columns.map((c, ci) => {
          const isActive = ci === p.activeCol;
          const inRange = p.rangeC0 >= 0 && ci >= p.rangeC0 && ci <= p.rangeC1;
          const bad = p.invalid && p.invalid.col === ci ? p.invalid : null;
          const stored = props.problem?.(row, ci) ?? null;
          const editable = c.kind !== 'static' && (c.editable?.(row) ?? true);
          const attrs = c.cellAttrs?.(row) ?? {};
          const common = {
            'data-cell': cellId(row, ci),
            'data-col-id': c.id,
            tabIndex: isActive ? 0 : -1,
            'aria-label': c.cellLabel?.(row) ?? c.label,
            onFocus: () => handlers.onCellFocus(row, ci),
            ...attrs,
          };
          let body: ReactNode;
          if (c.kind === 'text' && props.lightCells && !isActive && !bad) {
            body = (
              <div
                {...common}
                className={mergeClasses(
                  styles.control,
                  styles.light,
                  c.align === 'end' && styles.lightEnd,
                  !!stored && styles.bad,
                  !editable && styles.readOnly,
                )}
                aria-invalid={stored ? true : undefined}
                title={stored ?? undefined}
                onMouseDown={(e) => handlers.onMouseDown(row, ci, e.shiftKey, e)}
                onDoubleClick={() => handlers.onDoubleClick(row, ci)}
              >
                {props.text(row, ci)}
              </div>
            );
          } else if (c.kind === 'text') {
            const value = bad ? bad.text : isActive && p.draft !== null ? p.draft : props.text(row, ci);
            body = (
              <input
                {...common}
                type="text"
                className={mergeClasses(
                  styles.control,
                  isActive && p.mode === 'nav' && styles.navInput,
                  c.align === 'end' && styles.end,
                  !!(bad || stored) && styles.bad,
                  !editable && styles.readOnly,
                )}
                value={value}
                readOnly={!editable}
                aria-invalid={bad || stored ? true : undefined}
                title={bad?.problem ?? stored ?? undefined}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => editable && handlers.onTextChange(row, ci, e.target.value)}
                onMouseDown={(e) => handlers.onMouseDown(row, ci, e.shiftKey, e)}
                onDoubleClick={() => handlers.onDoubleClick(row, ci)}
                onMouseUp={(e) => {
                  if (handlers.clickFocus.current) {
                    // o clique que deu o foco seleciona a célula (o texto continua todo marcado)
                    handlers.clickFocus.current = false;
                    e.preventDefault();
                    (e.target as HTMLInputElement).select();
                  }
                }}
                onBlur={() => {
                  if (isActive) handlers.commitDraft();
                }}
              />
            );
          } else if (c.kind === 'select') {
            const options = c.options?.(row) ?? [];
            const value = props.text(row, ci);
            body = (
              <select
                {...common}
                className={mergeClasses(styles.control, !editable && styles.readOnly)}
                value={value}
                disabled={!editable}
                onChange={(e) => handlers.onDirectCommit(row, ci, e.target.value)}
                onMouseDown={(e) => handlers.onMouseDown(row, ci, e.shiftKey, e)}
              >
                {options.some((o) => o.value === value) ? null : <option value={value}>{value}</option>}
                {options.map((o) => (
                  <option key={o.value} value={o.value} disabled={!!o.disabled}>
                    {o.label}
                  </option>
                ))}
              </select>
            );
          } else if (c.kind === 'check') {
            const checked = props.text(row, ci) === 'sim';
            body = (
              <input
                {...common}
                type="checkbox"
                className={styles.check}
                checked={checked}
                disabled={!editable}
                onChange={(e) => handlers.onDirectCommit(row, ci, e.target.checked ? 'sim' : 'não')}
                onMouseDown={(e) => handlers.onMouseDown(row, ci, e.shiftKey, e)}
              />
            );
          } else if (c.kind === 'button') {
            body = (
              <button
                {...common}
                type="button"
                className={mergeClasses(styles.control, styles.button, !!stored && styles.bad)}
                disabled={!editable}
                title={stored ?? undefined}
                onClick={() => props.onActivate?.(row, ci)}
                onMouseDown={(e) => handlers.onMouseDown(row, ci, e.shiftKey, e)}
              >
                {props.display?.(row, ci) ?? props.text(row, ci)}
              </button>
            );
          } else {
            body = (
              <div
                {...common}
                className={mergeClasses(styles.control, styles.button, styles.readOnly)}
                onMouseDown={(e) => handlers.onMouseDown(row, ci, e.shiftKey, e)}
              >
                {props.display?.(row, ci) ?? props.text(row, ci)}
              </div>
            );
          }
          return (
            <div
              key={c.id}
              role="gridcell"
              aria-colindex={ci + 1}
              aria-selected={isActive || inRange ? true : undefined}
              className={mergeClasses(
                styles.cell,
                c.sticky && styles.sticky,
                tone === 'error' && styles.rowError,
                inRange && styles.inRange,
                isActive && styles.active,
                !!bad && styles.badCell,
              )}
              style={{ width: c.width, ...(c.sticky ? { left: p.stickyLeft[ci] } : {}) }}
            >
              {body}
            </div>
          );
        })}
      </div>
    );
  },
  (a, b) =>
    a.row === b.row &&
    a.top === b.top &&
    a.height === b.height &&
    a.width === b.width &&
    a.version === b.version &&
    a.props.columns === b.props.columns &&
    a.activeCol === b.activeCol &&
    a.mode === b.mode &&
    a.draft === b.draft &&
    a.invalid === b.invalid &&
    a.rangeC0 === b.rangeC0 &&
    a.rangeC1 === b.rangeC1 &&
    a.stickyLeft === b.stickyLeft,
);
