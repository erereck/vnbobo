/**
 * Uma TABELA de Dados na grade (F6, L05 — F6_DESENHO §D5.2): a coluna-CHAVE fixa à esquerda, as colunas tipadas
 * (número, texto, sim/não, lista; **imagem** com miniatura e o seletor das imagens do projeto; **slide** com o
 * seletor de slides; **música** pela lista das faixas), números de linha, menu ▾ por coluna (Renomear, Tipo, Mover,
 * Usar como chave, Excluir) e a barra (Inserir/Excluir/Mover linhas, Inserir coluna). Tudo vira comando de
 * `doc/commands/data.ts` (uma entrada de desfazer por gesto); colar uma planilha (Ctrl+V) é UMA entrada.
 *
 * Trocar a CHAVE numa tabela "cada linha tem um nome" reordena (ordem alfabética, a da gravação): a grade SEGUE A
 * LINHA (`commit` devolve onde ela foi parar) — "Inserir linha → nome → Tab → valor" escreve na linha nova. Célula com
 * valor COMPOSTO (objeto, lista de objetos — o arquivo feito à mão pode ter) é só leitura: editar pelo texto a trocaria
 * por textos.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Input,
  makeStyles,
  Menu,
  MenuDivider,
  MenuItem,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Option,
  tokens,
} from '@fluentui/react-components';
import type { JsonValue, SlideId, TableId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { ProjectImagePicker } from '../characters/ProjectImagePicker.tsx';
import { imageSrc } from '../characters/state.ts';
import {
  addColumn,
  columnNameProblem,
  deleteColumn,
  deleteRows,
  insertRows,
  moveColumn,
  moveRows,
  pasteCells,
  renameColumn,
  setCells,
  setColumnType,
  setKeyField,
  type CellWrite,
} from '../doc/commands/data.ts';
import type { DocCommand } from '../doc/command.ts';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { slideLabel } from '../thumbnails/names.ts';
import { SlidePicker, type PickTarget } from '../thumbnails/SlidePicker.tsx';
import {
  DataGrid,
  type Bounds,
  type CellPos,
  type DataGridHandle,
  type GridColumn,
  type GridCommit,
} from './grid/DataGrid.tsx';
import {
  cellLabel,
  cellProblem,
  cellText,
  COLUMN_TYPE_LABEL,
  COLUMN_TYPES,
  parseCell,
  refCatalog,
  refLookup,
  rowsOf,
  type ColumnType,
  type TableView,
} from './model.ts';

/** A chave da grade que passa o foco entre as tabelas (renomear/desfazer trocam a tabela mostrada). */
export const DATA_GRID_FOCUS = 'data-table';

/** Valor COMPOSTO (objeto, ou lista com objetos/listas): a célula não edita pelo texto (perderia a estrutura). */
export function isComposite(v: JsonValue | undefined): boolean {
  if (Array.isArray(v)) return v.some((x) => typeof x === 'object' && x !== null);
  return typeof v === 'object' && v !== null;
}

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '6px', minHeight: 0, minWidth: 0, flexGrow: 1 },
  bar: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' },
  ask: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    flexWrap: 'wrap',
    padding: '6px 8px',
    backgroundColor: tokens.colorNeutralBackground2,
    borderRadius: tokens.borderRadiusMedium,
  },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  error: { fontSize: tokens.fontSizeBase200, color: tokens.colorPaletteRedForeground1 },
  thumb: { width: '22px', height: '22px', objectFit: 'contain', flexShrink: 0 },
  menuButton: {
    minWidth: '20px',
    width: '20px',
    height: '20px',
    padding: 0,
    flexShrink: 0,
    '@media (pointer: coarse)': { minWidth: '44px', width: '44px', height: '44px' },
  },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  /** O `Dropdown` do Fluent tem largura mínima de 250 px: na barra de pergunta ele encolhe. */
  dropdown: { minWidth: '120px', '@media (pointer: coarse)': { minHeight: '46px' } },
  /** Campo com borda (Input): a borda conta na altura — 46 px deixam o controle de dentro com 44. */
  field: { '@media (pointer: coarse)': { minHeight: '46px' } },
});

/** Pergunta aberta na barra (renomear/inserir coluna). */
type Ask = { kind: 'rename'; column: string } | { kind: 'add'; at: number };

export interface TableGridProps {
  view: TableView;
  /** Projeto/slides para nomes e seletores. */
  doc: EditorDoc;
}

export function TableGrid({ view, doc }: TableGridProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const table: TableId = view.def.id;
  const grid = useRef<DataGridHandle | null>(null);
  const [sel, setSel] = useState<{ active: CellPos; bounds: Bounds }>({
    active: { row: 0, col: 0 },
    bounds: { r0: 0, r1: 0, c0: 0, c1: 0 },
  });
  const [ask, setAsk] = useState<Ask | null>(null);
  const [picker, setPicker] = useState<{ kind: 'asset' | 'slide'; row: number; column: string } | null>(null);
  /** Linha a focar depois que o comando entrar (inserir linha: a forma objeto reordena pela chave). */
  const focusKey = useRef<string | null>(null);
  const st = () => env.store.getState();
  const refs = refCatalog(doc.project);
  const lookup = useMemo(() => refLookup(doc), [doc]);
  const names = useMemo(
    () => ({
      image: (id: string) => doc.project.assets[id]?.originalName,
      slide: (id: string) =>
        placeOf(doc.project, id) ? `${placeOf(doc.project, id)!.number} · ${slideLabel(doc, id, 32)}` : undefined,
      track: (id: string) => doc.project.tracks.find((t) => t.id === id)?.title ?? undefined,
    }),
    [doc],
  );
  const cols = view.columns;
  const keyLabel = view.keyField ?? 'Chave';

  useEffect(() => {
    const k = focusKey.current;
    if (k === null) return;
    const i = view.rows.findIndex((r) => r.key === k);
    if (i >= 0) {
      focusKey.current = null;
      grid.current?.focusCell(i, 0);
    }
  }, [view]);

  /** Despacha e devolve o problema (a mensagem da recusa) ou `null`. */
  function run<A>(cmd: DocCommand<A>, args: A): string | null {
    const before = st().messages.at(-1);
    if (st().dispatch(cmd, args)) return null;
    const last = st().messages.at(-1);
    return last && last !== before ? last.text : null;
  }

  const keyMenu = (name: string) => (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Button
          size="small"
          appearance="subtle"
          className={styles.menuButton}
          aria-label={`Opções da coluna ${name}`}
          data-column-menu={name}
        >
          ▾
        </Button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <MenuItem onClick={() => setAsk({ kind: 'rename', column: name })}>Renomear coluna…</MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );

  const columnMenu = (name: string, ci: number) => (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Button
          size="small"
          appearance="subtle"
          className={styles.menuButton}
          aria-label={`Opções da coluna ${name}`}
          data-column-menu={name}
        >
          ▾
        </Button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList
          checkedValues={{ type: [cols[ci]?.type ?? 'string'] }}
          onCheckedValueChange={(_, d) => {
            const type = d.checkedItems[0] as ColumnType | undefined;
            if (type) run(setColumnType, { table, name, type });
          }}
        >
          <MenuItem onClick={() => setAsk({ kind: 'rename', column: name })}>Renomear coluna…</MenuItem>
          <MenuDivider />
          {COLUMN_TYPES.map((t) => (
            <MenuItemRadio key={t} name="type" value={t}>
              {`Tipo: ${COLUMN_TYPE_LABEL[t]}`}
            </MenuItemRadio>
          ))}
          <MenuDivider />
          <MenuItem disabled={ci <= 0} onClick={() => run(moveColumn, { table, name, to: ci - 1 })}>
            Mover para a esquerda
          </MenuItem>
          <MenuItem disabled={ci >= cols.length - 1} onClick={() => run(moveColumn, { table, name, to: ci + 1 })}>
            Mover para a direita
          </MenuItem>
          <MenuItem onClick={() => setAsk({ kind: 'add', at: ci + 1 })}>Inserir coluna à direita</MenuItem>
          {view.shape === 'list' ? (
            <MenuItem onClick={() => run(setKeyField, { table, field: name })}>Usar como chave</MenuItem>
          ) : null}
          <MenuDivider />
          <MenuItem onClick={() => run(deleteColumn, { table, name })}>Excluir coluna</MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );

  const columns = useMemo<GridColumn[]>(() => {
    const out: GridColumn[] = [
      {
        id: '\u0000key',
        label: keyLabel,
        width: 150,
        kind: 'text',
        sticky: true,
        headerTitle:
          view.shape === 'list'
            ? `A coluna "${keyLabel}" identifica cada linha (é o que table("${table}", …) procura).`
            : `O nome de cada linha (é o que table("${table}", …) procura).`,
        cellLabel: (r) => `Chave da linha ${r + 1}`,
        cellAttrs: (r) => ({ 'data-table-cell': `${r}:` }),
        ...(view.shape === 'list' ? { header: keyMenu(keyLabel) } : {}),
      },
    ];
    cols.forEach((c, ci) => {
      const kind =
        c.type === 'boolean'
          ? 'check'
          : c.type === 'track'
            ? 'select'
            : c.type === 'asset' || c.type === 'slide'
              ? 'button'
              : 'text';
      out.push({
        id: `c:${c.name}`,
        label: c.name,
        width:
          c.type === 'boolean' ? 90 : c.type === 'asset' || c.type === 'slide' ? 170 : c.type === 'number' ? 90 : 150,
        kind,
        align: c.type === 'number' ? 'end' : 'start',
        headerTitle: `${COLUMN_TYPE_LABEL[c.type]}${c.declared ? '' : ' (pelos valores)'}${c.description ? ` — ${c.description}` : ''}`,
        header: columnMenu(c.name, ci),
        ...(c.type === 'track'
          ? {
              options: () => [
                { value: '', label: '—' },
                ...doc.project.tracks.map((t) => ({ value: t.id, label: t.title ?? t.id })),
              ],
            }
          : {}),
        // valor composto: só leitura (editar pelo texto trocaria a estrutura por textos)
        editable: (r) => !isComposite(view.rows[r]?.values[c.name]),
        cellLabel: (r) =>
          isComposite(view.rows[r]?.values[c.name])
            ? `${c.name} da linha ${r + 1} (só leitura: valor com partes — edite no arquivo da tabela)`
            : `${c.name} da linha ${r + 1}`,
        cellAttrs: (r) => ({ 'data-table-cell': `${r}:${c.name}` }),
      });
    });
    return out;
    // o menu da coluna lê `cols`/`view` (as dependências abaixo)
  }, [view, cols, keyLabel, table, doc.project.tracks]);

  const valueAt = (row: number, col: number): JsonValue | undefined => {
    const r = view.rows[row];
    if (!r) return undefined;
    if (col === 0) return r.key;
    return r.values[cols[col - 1]!.name];
  };

  const text = (row: number, col: number): string => {
    if (col === 0) return view.rows[row]?.key ?? '';
    const c = cols[col - 1]!;
    return cellText(c.type, valueAt(row, col));
  };

  const display = (row: number, col: number) => {
    const c = cols[col - 1];
    if (!c) return text(row, col);
    const v = valueAt(row, col);
    if (c.type === 'asset' && typeof v === 'string' && v) {
      const src = refs.images.has(v) ? imageSrc(env, v, 22) : null;
      return (
        <>
          {src ? <img className={styles.thumb} src={src} alt="" loading="lazy" draggable={false} /> : null}
          <span>{cellLabel(c.type, v, names)}</span>
        </>
      );
    }
    if ((c.type === 'asset' || c.type === 'slide') && (v === undefined || v === ''))
      return <span className={styles.hint}>Escolher…</span>;
    return cellLabel(c.type, v, names);
  };

  const problem = (row: number, col: number): string | null => {
    if (col === 0) return view.rows[row]?.key ? null : 'linha sem chave';
    const c = cols[col - 1]!;
    return cellProblem(c.type, valueAt(row, col), refs);
  };

  const commit = (row: number, col: number, t: string): GridCommit => {
    if (col === 0) {
      const key = t.trim();
      if (key === view.rows[row]?.key) return null;
      if (!key) return 'A chave de uma linha não pode ficar vazia.';
      const problemText = run(setCells, { table, cells: [{ row, column: null, value: key }] satisfies CellWrite[] });
      if (problemText) return problemText;
      // a forma objeto põe as linhas em ordem alfabética da chave: a grade segue a linha até onde ela foi parar
      const at = rowsOf(view.def, st().doc?.data[table]).findIndex((r) => r.key === key);
      return at >= 0 && at !== row ? { row: at } : null;
    }
    const c = cols[col - 1]!;
    const p = parseCell(c.type, t, refs, lookup);
    if (!p.ok) return p.problem;
    const cur = valueAt(row, col);
    if (p.value === undefined ? cur === undefined : JSON.stringify(p.value) === JSON.stringify(cur)) return null;
    return run(setCells, { table, cells: [{ row, column: c.name, value: p.value ?? null }] });
  };

  const activate = (row: number, col: number): void => {
    const c = cols[col - 1];
    if (c && (c.type === 'asset' || c.type === 'slide')) setPicker({ kind: c.type, row, column: c.name });
  };

  const paste = (at: CellPos, cells: string[][]): void => {
    run(pasteCells, { table, row: at.row, col: at.col, cells });
  };

  const clear = (b: Bounds): void => {
    const cells: CellWrite[] = [];
    for (let r = b.r0; r <= Math.min(b.r1, view.rows.length - 1); r++)
      for (let c = Math.max(1, b.c0); c <= b.c1; c++) {
        const col = cols[c - 1];
        if (col && valueAt(r, c) !== undefined) cells.push({ row: r, column: col.name, value: null });
      }
    if (cells.length) run(setCells, { table, cells });
  };

  const selectedRows = (): number[] => {
    const out: number[] = [];
    for (let r = sel.bounds.r0; r <= sel.bounds.r1 && r < view.rows.length; r++) out.push(r);
    return out;
  };

  const insertRow = (): void => {
    const at = view.rows.length ? sel.active.row + 1 : 0;
    const before = new Set(view.rows.map((r) => r.key));
    if (!st().dispatch(insertRows, { table, at })) return;
    const after = st().doc?.data[table];
    // a linha nova: a chave que não existia (a forma objeto põe em ordem alfabética)
    const keys =
      after && typeof after === 'object'
        ? Array.isArray(after)
          ? after.map((r) => String((r as Record<string, JsonValue>)[view.keyField ?? 'key'] ?? ''))
          : Object.keys(after)
        : [];
    focusKey.current = keys.find((k) => !before.has(k)) ?? null;
  };

  const askBar = (() => {
    if (!ask) return null;
    return (
      <AskBar
        key={ask.kind === 'rename' ? `r:${ask.column}` : `a:${ask.at}`}
        label={ask.kind === 'rename' ? `Novo nome da coluna "${ask.column}"` : 'Nome da nova coluna'}
        initial={ask.kind === 'rename' ? ask.column : ''}
        withType={ask.kind === 'add'}
        validate={(n) => columnNameProblem(view, n, ask.kind === 'rename' ? ask.column : undefined)}
        onCancel={() => setAsk(null)}
        onOk={(name, type) => {
          const problemText =
            ask.kind === 'rename'
              ? run(renameColumn, { table, from: ask.column, to: name })
              : run(addColumn, { table, name, type, at: ask.at });
          if (!problemText) setAsk(null);
          return problemText;
        }}
      />
    );
  })();

  return (
    <div className={styles.root} data-testid={`table-grid-${table}`}>
      <div className={styles.bar} role="toolbar" aria-label="Linhas e colunas">
        <Button size="small" className={styles.coarse} onClick={insertRow} data-testid="data-insert-row">
          Inserir linha
        </Button>
        <Button
          size="small"
          className={styles.coarse}
          disabled={!view.rows.length}
          onClick={() => run(deleteRows, { table, rows: selectedRows() })}
        >
          Excluir {sel.bounds.r1 > sel.bounds.r0 ? 'linhas' : 'linha'}
        </Button>
        {view.shape === 'list' ? (
          <>
            <Button
              size="small"
              className={styles.coarse}
              aria-label="Mover linha para cima"
              disabled={sel.bounds.r0 <= 0}
              onClick={() => {
                if (run(moveRows, { table, rows: selectedRows(), to: sel.bounds.r0 - 1 }) === null)
                  grid.current?.focusCell(sel.active.row - 1, sel.active.col);
              }}
            >
              ↑
            </Button>
            <Button
              size="small"
              className={styles.coarse}
              aria-label="Mover linha para baixo"
              disabled={sel.bounds.r1 >= view.rows.length - 1}
              onClick={() => {
                if (run(moveRows, { table, rows: selectedRows(), to: sel.bounds.r1 + 2 }) === null)
                  grid.current?.focusCell(sel.active.row + 1, sel.active.col);
              }}
            >
              ↓
            </Button>
          </>
        ) : null}
        <Button size="small" className={styles.coarse} onClick={() => setAsk({ kind: 'add', at: cols.length })}>
          Inserir coluna
        </Button>
        <span className={styles.hint}>
          {view.rows.length} {view.rows.length === 1 ? 'linha' : 'linhas'} ·{' '}
          {view.shape === 'list'
            ? `lista (a chave é a coluna "${keyLabel}")`
            : 'cada linha tem um nome (a chave, em ordem alfabética)'}
        </span>
      </div>
      {askBar}
      <DataGrid
        label={`Tabela ${table}`}
        testId="data-grid"
        handle={grid}
        columns={columns}
        rowCount={view.rows.length}
        version={view}
        rowNumbers
        lightCells
        refocusKey={DATA_GRID_FOCUS}
        rowKey={(r) => `${r}`}
        text={text}
        display={display}
        problem={problem}
        commit={commit}
        onActivate={activate}
        onPaste={paste}
        onClear={clear}
        onSelect={(active, bounds) => setSel({ active, bounds })}
        emptyText={
          'Tabela vazia. Cole uma planilha (Ctrl+V) com os TÍTULOS na 1ª linha e o NOME de cada linha na 1ª coluna, ' +
          'ou use Inserir coluna / Inserir linha.'
        }
      />
      {picker?.kind === 'asset' ? (
        <ProjectImagePicker
          title={`Imagem de "${view.rows[picker.row]?.key ?? ''}" — ${picker.column}`}
          onClose={() => setPicker(null)}
          onPick={(asset) => {
            run(setCells, { table, cells: [{ row: picker.row, column: picker.column, value: asset }] });
            setPicker(null);
          }}
        />
      ) : null}
      {picker?.kind === 'slide' ? (
        <SlideCellPicker
          title={`Slide de "${view.rows[picker.row]?.key ?? ''}" — ${picker.column}`}
          value={(view.rows[picker.row]?.values[picker.column] as SlideId | undefined) ?? null}
          onClose={() => setPicker(null)}
          onPick={(slide) => {
            run(setCells, { table, cells: [{ row: picker.row, column: picker.column, value: slide }] });
            setPicker(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** Barra de pergunta (nome da coluna; tipo, ao inserir). */
function AskBar(props: {
  label: string;
  initial: string;
  withType: boolean;
  validate(name: string): string | null;
  onOk(name: string, type: ColumnType): string | null;
  onCancel(): void;
}) {
  const styles = useStyles();
  const [name, setName] = useState(props.initial);
  const [type, setType] = useState<ColumnType>('string');
  const [error, setError] = useState<string | null>(null);
  const problem = name.trim() ? props.validate(name) : null;
  const ok = (): void => {
    if (!name.trim() || problem) return;
    setError(props.onOk(name.trim(), type));
  };
  return (
    <div className={styles.ask} role="group" aria-label={props.label}>
      <Input
        size="small"
        className={styles.field}
        autoFocus
        aria-label={props.label}
        value={name}
        onChange={(_, d) => setName(d.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            ok();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            props.onCancel();
          }
        }}
      />
      {props.withType ? (
        <Dropdown
          size="small"
          className={styles.dropdown}
          aria-label="Tipo da nova coluna"
          value={COLUMN_TYPE_LABEL[type]}
          selectedOptions={[type]}
          onOptionSelect={(_, d) => d.optionValue && setType(d.optionValue as ColumnType)}
        >
          {COLUMN_TYPES.map((t) => (
            <Option key={t} value={t}>
              {COLUMN_TYPE_LABEL[t]}
            </Option>
          ))}
        </Dropdown>
      ) : null}
      <Button
        size="small"
        appearance="primary"
        className={styles.coarse}
        disabled={!name.trim() || !!problem}
        onClick={ok}
      >
        OK
      </Button>
      <Button size="small" className={styles.coarse} onClick={props.onCancel}>
        Cancelar
      </Button>
      {problem || error ? <span className={styles.error}>{problem ?? error}</span> : null}
    </div>
  );
}

/** Escolher um slide para uma célula (o seletor de slides do editor, com miniaturas e busca). */
function SlideCellPicker(props: {
  title: string;
  value: SlideId | null;
  onPick(slide: SlideId): void;
  onClose(): void;
}) {
  const doc = useEditor((s) => s.doc);
  const [value, setValue] = useState<PickTarget | null>(props.value ? { kind: 'slide', slide: props.value } : null);
  if (!doc) return null;
  const pick = (t: PickTarget | null): void => {
    if (t?.kind === 'slide') props.onPick(t.slide);
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : props.onClose())}>
      <DialogSurface style={{ width: 480, maxWidth: 'calc(100vw - 32px)' }} aria-label="Escolher slide">
        <DialogBody>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogContent>
            <SlidePicker value={value} onChange={setValue} onPick={pick} autoFocus label="Slides" />
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" disabled={value?.kind !== 'slide'} onClick={() => pick(value)}>
              OK
            </Button>
            <Button onClick={props.onClose}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
