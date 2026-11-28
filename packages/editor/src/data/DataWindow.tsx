/**
 * Janela **Dados** (Jogo › Dados, `game.data` — F6, L05; F6_DESENHO §D5.2): à esquerda a lista das tabelas do
 * projeto (com o tamanho "linhas × campos"), **Nova tabela** e **Importar .csv…**; à direita a tabela aberta em
 * grade (`TableGrid`), com Renomear (troca os usos literais numa entrada e diz o que não deu para trocar), Excluir
 * (só sem uso), a descrição e **Usos** (expressões `table("id", …)`, minigames da engine — inclusive pelo padrão —,
 * listas com "Itens de").
 *
 * As tabelas são lidas ao abrir a janela (`loadTables` — abrir o projeto não lê `data/`); mudar = comando, com
 * desfazer (Ctrl+Z na grade). Janela MODAL (o slide por trás não recebe teclas).
 */
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Input,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  Option,
  tokens,
} from '@fluentui/react-components';
import { scriptsPending } from '../code/exports.ts';
import { ensureAuthorScripts } from '../code/live.ts';
import type { TableId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { DocCommand } from '../doc/command.ts';
import { createTable, deleteTable, renameTable, setTableDescription, tableIdProblem } from '../doc/commands/data.ts';
import { usesText } from '../panes/variables/VariablesPane.tsx';
import { changedSince, isFullyLoaded, placeOf, type EditorDoc } from '../doc/model.ts';
import { decodeText, parseDelimited } from './delimited.ts';
import { queueGridFocus } from './grid/DataGrid.tsx';
import { refCatalog, tableSize, tableView, type TableShape } from './model.ts';
import { previewUsesDocData } from './preview-data.ts';
import { DATA_GRID_FOCUS, TableGrid } from './TableGrid.tsx';
import { ensureTables, useTable } from './use-table.ts';
import { MODULE_TABLES, builtinName, tableUses, type TableUse } from './uses.ts';
import { closeData, dataExt, DATA_MODAL, showTable } from './view.ts';

const useStyles = makeStyles({
  surface: {
    width: 'min(1280px, calc(100vw - 32px))',
    maxWidth: 'calc(100vw - 32px)',
    height: 'min(820px, calc(100vh - 32px))',
    display: 'flex',
    flexDirection: 'column',
    padding: '16px 20px',
  },
  body: { display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 },
  titleRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
  content: { display: 'flex', gap: '12px', flexGrow: 1, minHeight: 0, paddingTop: '8px' },
  side: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    width: '220px',
    flexShrink: 0,
    minHeight: 0,
    overflowY: 'auto',
    overflowX: 'hidden',
  },
  item: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    minHeight: '32px',
    padding: '4px 8px',
    border: `1px solid transparent`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'start',
    fontSize: tokens.fontSizeBase300,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  current: {
    backgroundColor: tokens.colorBrandBackground2,
    border: `1px solid ${tokens.colorBrandStroke2}`,
  },
  size: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, whiteSpace: 'nowrap' },
  box: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '8px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    minWidth: 0,
  },
  /** O `Dropdown` do Fluent tem largura mínima de 250 px: dentro da coluna lateral ele ocupa a largura da caixa. */
  fill: { width: '100%', minWidth: 0, boxSizing: 'border-box', '@media (pointer: coarse)': { minHeight: '46px' } },
  main: { display: 'flex', flexDirection: 'column', gap: '6px', flexGrow: 1, minWidth: 0, minHeight: 0 },
  head: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
  name: { fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold, marginRight: '8px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  error: { fontSize: tokens.fontSizeBase200, color: tokens.colorPaletteRedForeground1 },
  uses: { margin: 0, paddingLeft: '18px', fontSize: tokens.fontSizeBase200, maxHeight: '120px', overflowY: 'auto' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  /** Campo com borda (Input/Dropdown): a borda conta na altura — 46 px deixam o controle de dentro com 44. */
  field: { '@media (pointer: coarse)': { minHeight: '46px' } },
});

/** ID de tabela a partir do nome de um arquivo (`Itens da loja.csv` → `Itens_da_loja`), livre no projeto. */
export function tableIdFrom(fileName: string, taken: ReadonlySet<string>): string {
  const base =
    fileName
      .replace(/\.[^.]+$/, '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'tabela';
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}_${i}`;
  return id;
}

/** Um uso de tabela em texto ("Slide 3: ao entrar", "Minigame Loja de cartas: tabela da loja (padrão)"). */
export function tableUseText(doc: EditorDoc, u: TableUse): string {
  if (u.kind === 'module') {
    const decl = doc.project.modules?.find((m) => m.id === u.module);
    const name = decl ? builtinName(decl.entry) : null;
    const key = (name ? MODULE_TABLES[name] : undefined)?.find((k) => k.key === u.configKey);
    return `Minigame ${decl?.title ?? u.module}: ${key?.label ?? u.configKey}${u.explicit === false ? ' (pelo padrão)' : ''}`;
  }
  if (u.kind === 'itemTable') return `Lista ${u.variable}: Itens de`;
  if (u.kind === 'params') return `Slide ${placeOf(doc.project, u.slide ?? '')?.number ?? '?'}: parâmetro do minigame`;
  return usesText(doc, {
    slide: u.slide,
    where: u.where,
    ...(u.objectId ? { objectId: u.objectId } : {}),
    ...(u.chapter ? { chapter: u.chapter } : {}),
    ...(u.layout ? { layout: u.layout } : {}),
  });
}

export function DataWindow() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const saved = useEditor((s) => s.savedDoc);
  const wanted = useEditor((s) => dataExt(s.view).table);
  const [previewLive, setPreviewLive] = useState<boolean | null>(null);
  useEffect(() => env.store.getState().openModal(DATA_MODAL), [env]);
  // a lista mostra o tamanho de cada tabela: lê todas ao abrir (o SUB: 4 tabelas em ~4 ms)
  useEffect(() => void ensureTables(env.store), [env]);
  useEffect(() => {
    let alive = true;
    void previewUsesDocData().then((v) => alive && setPreviewLive(v));
    return () => {
      alive = false;
    };
  }, []);
  if (!doc) return null;
  const tables = doc.project.tables;
  const current: TableId | undefined = tables.some((t) => t.id === wanted) ? wanted : tables[0]?.id;
  const close = (): void => {
    env.store.getState().flushPending();
    closeData(env.store);
  };
  const unsavedData = !!saved && (changedSince(saved, doc).data?.length ?? 0) > 0;
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Dados" data-testid="data-window">
        <DialogBody className={styles.body}>
          <DialogTitle
            action={
              <Button
                appearance="subtle"
                className={styles.coarse}
                aria-label="Fechar"
                onClick={close}
                data-testid="data-close"
              >
                Fechar
              </Button>
            }
          >
            Dados
          </DialogTitle>
          <DialogContent className={styles.content}>
            <div className={styles.side}>
              <span className={styles.hint}>
                Tabelas guardam dados fixos do jogo (cartas, inimigos, loja, itens). Nas expressões: table("nome",
                linha, "coluna").
              </span>
              <div role="list" aria-label="Tabelas">
                {tables.map((t) => (
                  <TableItem key={t.id} id={t.id} current={t.id === current} doc={doc} />
                ))}
                {!tables.length ? <span className={styles.hint}>Nenhuma tabela ainda.</span> : null}
              </div>
              <NewTable doc={doc} />
              <ImportCsv doc={doc} />
            </div>
            <div className={styles.main}>
              {unsavedData && previewLive === false ? (
                <MessageBar intent="info">
                  <MessageBarBody>
                    A prévia (Apresentação de Slides) ainda joga com os Dados SALVOS: salve para ver estas mudanças
                    nela.
                  </MessageBarBody>
                </MessageBar>
              ) : null}
              {current ? (
                <TablePanel key={current} id={current} doc={doc} />
              ) : (
                <span className={styles.hint}>Crie ou importe uma tabela.</span>
              )}
            </div>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function TableItem({ id, current, doc }: { id: TableId; current: boolean; doc: EditorDoc }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const def = doc.project.tables.find((t) => t.id === id);
  const data = doc.data[id];
  const size = useMemo(() => {
    if (!def || data === undefined) return '…';
    const v = tableView(def, data, refCatalog(doc.project));
    if (v.problem) return '?';
    const s = tableSize(v);
    return `${s.rows} × ${s.fields}`;
  }, [def, data, doc.project]);
  return (
    <button
      type="button"
      role="listitem"
      className={mergeClasses(styles.item, current && styles.current)}
      aria-current={current ? 'true' : undefined}
      data-table-item={id}
      onClick={() => showTable(env.store, id)}
    >
      <span>{id}</span>
      <span className={styles.size} data-table-size={id}>
        {size}
      </span>
    </button>
  );
}

function NewTable({ doc }: { doc: EditorDoc }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [name, setName] = useState('');
  const [shape, setShape] = useState<TableShape>('object');
  const problem = name.trim() ? tableIdProblem(doc.project, name) : null;
  const create = (): void => {
    if (!name.trim() || problem) return;
    const id = name.trim();
    if (env.store.getState().dispatch(createTable, { id, shape, ...(shape === 'list' ? { key: 'nome' } : {}) })) {
      setName('');
      showTable(env.store, id);
    }
  };
  return (
    <div className={styles.box} role="group" aria-label="Nova tabela">
      <Input
        size="small"
        className={styles.field}
        placeholder="itens"
        aria-label="Nome da nova tabela"
        value={name}
        onChange={(_, d) => setName(d.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            create();
          }
        }}
      />
      <Dropdown
        size="small"
        className={styles.fill}
        aria-label="Forma da nova tabela"
        value={shape === 'object' ? 'Cada linha tem um nome' : 'Lista em ordem'}
        selectedOptions={[shape]}
        onOptionSelect={(_, d) => d.optionValue && setShape(d.optionValue as TableShape)}
      >
        <Option value="object">Cada linha tem um nome</Option>
        <Option value="list">Lista em ordem</Option>
      </Dropdown>
      <Button
        size="small"
        appearance="primary"
        className={styles.coarse}
        disabled={!name.trim() || !!problem}
        onClick={create}
        data-testid="data-new-table"
      >
        Nova tabela
      </Button>
      {problem ? <span className={styles.error}>{problem}</span> : null}
    </div>
  );
}

function ImportCsv({ doc }: { doc: EditorDoc }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const input = useRef<HTMLInputElement | null>(null);
  const onFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // os bytes, não `file.text()` (só UTF-8): o .csv do Excel em português é Windows-1252
    const text = decodeText(new Uint8Array(await file.arrayBuffer()));
    const cells = parseDelimited(text);
    if (!cells.length) {
      env.store.getState().notify('warning', `${file.name} está vazio.`);
      return;
    }
    const id = tableIdFrom(file.name, new Set(doc.project.tables.map((t) => t.id)));
    if (env.store.getState().dispatch(createTable, { id, cells })) showTable(env.store, id);
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        hidden
        data-testid="data-import-file"
        onChange={(e) => void onFile(e)}
      />
      <Button size="small" className={styles.coarse} onClick={() => input.current?.click()}>
        Importar .csv…
      </Button>
    </>
  );
}

function TablePanel({ id, doc }: { id: TableId; doc: EditorDoc }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const t = useTable(id);
  const [renaming, setRenaming] = useState(false);
  const [showUses, setShowUses] = useState(false);
  const [desc, setDesc] = useState(t.def?.description ?? '');
  useEffect(() => setDesc(t.def?.description ?? ''), [t.def?.description]);
  const loaded = isFullyLoaded(doc);
  const uses = useMemo(() => (showUses ? tableUses(doc, id) : null), [doc, id, showUses]);
  const st = () => env.store.getState();
  function run<A>(cmd: DocCommand<A>, args: A): boolean {
    return st().dispatch(cmd, args);
  }
  if (t.status === 'loading') return <span className={styles.hint}>Lendo a tabela…</span>;
  if (t.status === 'error' || !t.view || !t.def)
    return <span className={styles.error}>{t.error ?? 'Não foi possível ler a tabela.'}</span>;
  const view = t.view;
  return (
    <>
      <div className={styles.head}>
        {renaming ? (
          <RenameTable
            id={id}
            doc={doc}
            onDone={(to) => {
              setRenaming(false);
              // a tabela mostrada troca (o painel monta de novo): a grade nova fica com o foco (senão ele cai no
              // `body` e Ctrl+Z/Ctrl+Y/setas não fazem nada até clicar numa célula)
              queueGridFocus(DATA_GRID_FOCUS);
              if (to) showTable(env.store, to);
            }}
          />
        ) : (
          <>
            <span className={styles.name} data-testid="data-table-name">
              {id}
            </span>
            <Button size="small" className={styles.coarse} onClick={() => setRenaming(true)} disabled={!loaded}>
              Renomear…
            </Button>
          </>
        )}
        <Button
          size="small"
          className={styles.coarse}
          onClick={() => setShowUses((x) => !x)}
          aria-expanded={showUses}
          data-testid="data-uses"
        >
          Usos…
        </Button>
        <Button
          size="small"
          className={styles.coarse}
          disabled={!loaded}
          onClick={() => {
            // W17 (codigo-06): os scripts lidos antes — `table("…")` de um script é uso (o Excluir recusa)
            const del = (): void => {
              if (!run(deleteTable, { id })) setShowUses(true);
            };
            if (!scriptsPending(doc)) del();
            else
              void ensureAuthorScripts(env.store)
                .catch(() => undefined)
                .then(del);
          }}
        >
          Excluir tabela
        </Button>
        <Input
          size="small"
          className={styles.field}
          style={{ flexGrow: 1, minWidth: 160 }}
          aria-label="Descrição da tabela"
          placeholder="Descrição (o que esta tabela guarda)"
          value={desc}
          onChange={(_, d) => setDesc(d.value)}
          onBlur={() => desc !== (t.def?.description ?? '') && run(setTableDescription, { id, description: desc })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (desc !== (t.def?.description ?? '')) run(setTableDescription, { id, description: desc });
            }
          }}
        />
      </div>
      {!loaded ? (
        <span className={styles.hint}>O projeto ainda está carregando: renomear e excluir esperam o fim.</span>
      ) : null}
      {uses ? (
        <div className={styles.box} data-testid="data-uses-list">
          {uses.uses.length ? (
            <ul className={styles.uses}>
              {uses.uses.slice(0, 60).map((u, i) => (
                <li key={i}>{tableUseText(doc, u)}</li>
              ))}
              {uses.uses.length > 60 ? <li>… e mais {uses.uses.length - 60}</li> : null}
            </ul>
          ) : (
            <span className={styles.hint}>Nenhum lugar usa esta tabela pelo nome.</span>
          )}
          {uses.unsure.length ? (
            <span className={styles.hint}>
              {uses.unsure.length} {uses.unsure.length === 1 ? 'lugar monta' : 'lugares montam'} o nome de uma tabela
              (pode ser esta):{' '}
              {uses.unsure
                .slice(0, 5)
                .map((u) => tableUseText(doc, u))
                .join('; ')}
            </span>
          ) : null}
        </div>
      ) : null}
      {view.problem ? <span className={styles.error}>{view.problem}</span> : <TableGrid view={view} doc={doc} />}
    </>
  );
}

function RenameTable({ id, doc, onDone }: { id: TableId; doc: EditorDoc; onDone(to: TableId | null): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [name, setName] = useState(id);
  const problem = name.trim() && name.trim() !== id ? tableIdProblem(doc.project, name, id) : null;
  const ok = (): void => {
    const to = name.trim();
    if (!to || problem) return;
    if (to === id) return onDone(null);
    if (env.store.getState().dispatch(renameTable, { from: id, to })) onDone(to);
  };
  return (
    <span role="group" aria-label="Renomear tabela" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <Input
        size="small"
        className={styles.field}
        autoFocus
        aria-label="Novo nome da tabela"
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
            onDone(null);
          }
        }}
      />
      <Button
        size="small"
        appearance="primary"
        className={styles.coarse}
        disabled={!name.trim() || !!problem}
        onClick={ok}
      >
        OK
      </Button>
      <Button size="small" className={styles.coarse} onClick={() => onDone(null)}>
        Cancelar
      </Button>
      {problem ? <span className={styles.error}>{problem}</span> : null}
    </span>
  );
}
