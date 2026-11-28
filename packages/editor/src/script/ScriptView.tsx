/**
 * MODO ROTEIRO (dono: V03 — docs/PLANO_F5.md V03; EDITOR §12.3): a seção do slide ativo como lista "Nome: fala",
 * uma linha por slide — a fala da F5 (`line`) ou a caixa da Fala v0 (o texto e a etiqueta); os passos de
 * encenação e os outros slides em cinza. Como a Estrutura de Tópicos do PowerPoint: clicar numa linha a edita
 * no lugar (a fala da F5 grava `line.runs`, preservando a ênfase do que não mudou; a da v0, `overrides.text` da
 * caixa "só nesta fala"), **Enter** = Nova Fala logo depois (o cursor vai para a linha nova), Shift+Enter =
 * quebra, ↑/↓ nas bordas = linha de cima/de baixo, Esc = sair da edição, Ctrl+1..9 = falante. **Colar** várias
 * linhas (do Word, do Docs ou do WhatsApp) abre a janela do colar (`paste.overlay.tsx`): N falas vinculadas
 * numa entrada.
 *
 * Edição pendente (EDITOR §4.7): a linha em edição registra o `flush` — trocar de slide, sair do Modo Roteiro,
 * desfazer ou gravar despacham o digitado antes (nada se perde).
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  mergeClasses,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import {
  isLinkedSlide,
  type Character,
  type ObjectId,
  type ShapeObject,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import { shortcutOf } from '../commands-ui/shortcuts.ts';
import { setLineSpeaker, setLineText, setSpeaker } from '../doc/commands/speech.ts';
import { setTextBody } from '../doc/commands/text.ts';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { deleteSlidesFromUi } from '../thumbnails/delete.ts';
import { ownObjects, readObject } from '../doc/slide-view.ts';
import { browserMeasurer, measureLineFits } from '../speech/fit.ts';
import { applyPlainText, firstStyleOf } from '../speech/plain.ts';
import { anyNvl, overflowWarning } from '../speech/refit.ts';
import { applyPlainRuns } from '../speech/runs.ts';
import { runNewLine, runSpeaker } from '../speech/state.ts';
import { createTextMeasurer, withFit } from '../text/measure.ts';
import { isNameCandidate } from './parse.ts';
import { lineIsEmpty } from './paste.ts';
import { characterNamed } from './plan.ts';
import { countLines, scriptSection, type ScriptRow } from './rows.ts';
import { openPaste, scriptExt, setScriptOpen } from './state.ts';

/** Espera sem digitar antes de despachar (ms) — a mesma do Painel de Fala. */
export const SCRIPT_IDLE_MS = 500;

const useStyles = makeStyles({
  root: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground2,
    minHeight: 0,
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 12px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    flexWrap: 'wrap',
  },
  title: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase400 },
  count: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  spacer: { flexGrow: 1 },
  btn: { '@media (pointer: coarse)': { minHeight: '44px' } },
  list: { flexGrow: 1, overflowY: 'auto', padding: '8px 0 48px' },
  row: {
    display: 'grid',
    gridTemplateColumns: '48px minmax(80px, max-content) 1fr',
    alignItems: 'baseline',
    columnGap: '8px',
    padding: '3px 16px',
    margin: '0 auto',
    maxWidth: '980px',
    cursor: 'text',
    borderLeft: '3px solid transparent',
    counterIncrement: 'nvslide',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    '@media (pointer: coarse)': { minHeight: '44px', alignItems: 'center' },
  },
  active: { backgroundColor: tokens.colorBrandBackground2, borderLeftColor: tokens.colorBrandStroke1 },
  grey: { color: tokens.colorNeutralForeground4, fontStyle: 'italic', cursor: 'default' },
  num: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    textAlign: 'right',
    '::before': { content: 'counter(nvslide)' },
  },
  name: {
    fontWeight: tokens.fontWeightSemibold,
    whiteSpace: 'nowrap',
    background: 'none',
    border: 'none',
    padding: 0,
    font: 'inherit',
    cursor: 'pointer',
    textAlign: 'left',
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  narration: { color: tokens.colorNeutralForeground3, fontWeight: tokens.fontWeightRegular, fontStyle: 'italic' },
  text: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minHeight: '1.4em' },
  edit: {
    width: '100%',
    boxSizing: 'border-box',
    resize: 'none',
    font: 'inherit',
    lineHeight: '1.4',
    padding: '2px 6px',
    border: `1px solid ${tokens.colorBrandStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    outline: 'none',
    overflow: 'hidden',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  loading: { padding: '24px', color: tokens.colorNeutralForeground3 },
});

interface Pending {
  slide: SlideId;
  epoch: number;
  text: string;
  kind: 'line' | 'v0';
  box?: ObjectId;
}

/** O prefixo "Nome:" de uma linha digitada: o nome escrito e o texto depois dos dois-pontos. */
function namePrefix(text: string): { name: string; rest: string } | null {
  const m = /^\s*([^:\n]{1,24}?)\s*:[ \t]?([\s\S]*)$/.exec(text);
  if (!m || !isNameCandidate(m[1] as string, m[2] as string)) return null;
  return { name: (m[1] as string).trim(), rest: m[2] as string };
}

/**
 * "Nome: fala" DIGITADO numa linha do Modo Roteiro (W17, erick-05): o personagem com esse nome (sem acento/caixa) e o
 * texto da fala sem o prefixo — como no Colar roteiro. `null` = não começa por um nome de personagem.
 */
export function typedSpeaker(doc: EditorDoc, text: string): { character: Character; rest: string } | null {
  const p = namePrefix(text);
  const character = p ? characterNamed(doc.project.characters, p.name) : null;
  return p && character ? { character, rest: p.rest } : null;
}

/** "Fulano:" já avisado nesta linha (o despacho roda a cada pausa da digitação: o aviso sai uma vez). */
const warnedNames = new WeakMap<EditorStore, Set<string>>();

/** Despacha o texto de uma linha (F5: `line.runs` + ajuste medido; v0: o corpo da caixa). */
function dispatchRow(env: EditorEnv, p0: Pending): void {
  const st = env.store.getState();
  if (st.epoch !== p0.epoch) return;
  const doc = st.doc;
  if (!doc?.slides[p0.slide]) return;
  let p = p0;
  // "Nome: fala": o nome vai para o falante da linha (UMA entrada com o texto) — antes ficava dentro da fala
  const typed = typedSpeaker(doc, p.text);
  if (typed) {
    p = { ...p, text: typed.rest };
    const cur = p.kind === 'line' ? doc.slides[p.slide]?.line?.speaker : undefined;
    if (p.kind === 'line' && cur !== typed.character.id)
      st.dispatch(
        setLineSpeaker,
        { slides: [p.slide], character: typed.character.id },
        { coalesceKey: `line:${p.slide}` },
      );
    else if (p.kind === 'v0')
      st.dispatch(setSpeaker, { slides: [p.slide], character: typed.character.id }, { coalesceKey: `text:${p.box}` });
  } else {
    const named = namePrefix(p.text);
    const key = named ? `${p.slide}|${named.name.toLowerCase()}` : '';
    const seen = warnedNames.get(env.store) ?? new Set<string>();
    if (named && !seen.has(key) && doc.project.characters.length) {
      seen.add(key);
      warnedNames.set(env.store, seen);
      st.notify(
        'info',
        `"${named.name}:" ficou no texto da fala: não há personagem com esse nome. Crie-o em Jogo › Personagens (ou use Colar roteiro…, que cria os personagens) e escreva a linha de novo.`,
      );
    }
  }
  // o documento DEPOIS do falante (a etiqueta e o nome no texto do inline/NVL entram na medida)
  const now = env.store.getState().doc ?? doc;
  if (p.kind === 'line') {
    const line = now.slides[p.slide]?.line;
    if (!line) return;
    const runs = applyPlainRuns(line.runs, p.text);
    const measurer = browserMeasurer(now, env.assets);
    let measured;
    try {
      measured = measureLineFits(now, p.slide, runs, measurer);
    } finally {
      measurer?.dispose();
    }
    const { fits, overflow } = measured;
    const ok = st.dispatch(
      setLineText,
      { slide: p.slide, runs, ...(Object.keys(fits).length ? { fits } : {}) },
      { coalesceKey: `line:${p.slide}` },
    );
    // nem o mínimo resolve: o aviso (como no Painel de Fala), com os slides
    if (ok && overflow.length) st.notify('warning', overflowWarning(now, overflow, anyNvl(now, overflow)));
    return;
  }
  if (!p.box) return;
  const o = readObject(now, p.slide, p.box);
  if (o?.kind !== 'shape' || !o.text) return;
  const old = o.text as TextBody;
  const { body, remap } = applyPlainText(old, p.text, firstStyleOf(old) ?? undefined);
  if (!remap) return;
  let text = body;
  let h: number | undefined;
  if (body.autofit !== 'none' && env.assets && typeof document !== 'undefined') {
    const m = createTextMeasurer({ project: now.project, assets: env.assets });
    try {
      const fit = m.fit(o as unknown as ShapeObject, body);
      if (body.autofit === 'shape') h = fit?.h;
      else text = withFit(body, fit);
    } finally {
      m.dispose();
    }
  }
  st.dispatch(
    setTextBody,
    { slide: p.slide, id: p.box, text, ...(h !== undefined ? { h } : {}), remap, label: 'Editar fala' },
    { coalesceKey: `text:${p.box}` },
  );
}

/** A linha em edição: um campo de texto com a fala (a do documento quando não há digitação pendente). */
function RowEditor({
  row,
  number,
  onMove,
  onDone,
  onRemoveEmpty,
}: {
  row: ScriptRow;
  number: number;
  onMove(dir: -1 | 1): void;
  onDone(): void;
  /** Backspace na linha VAZIA (W17, erick-09): tira a fala vazia e volta ao fim da de cima. `false` = não tirou. */
  onRemoveEmpty?(slide: SlideId): boolean;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [text, setText] = useState(row.text);
  const pending = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [flushes, setFlushes] = useState(0);

  useEffect(() => {
    if (!pending.current) setText(row.text);
  }, [row.text, row.slide, flushes]);

  // altura = o conteúdo (a linha cresce com a fala)
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [row.slide]);

  useEffect(() => {
    const store = env.store;
    const flush = (): void => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const p = pending.current;
      pending.current = null;
      if (!p) return;
      setFlushes((n) => n + 1);
      dispatchRow(env, p);
    };
    const unregister = store.getState().registerFlush(flush);
    return () => {
      flush();
      unregister();
    };
  }, [env]);

  const onChange = (value: string): void => {
    setText(value);
    if (row.kind !== 'line' && row.kind !== 'v0') return;
    pending.current = {
      slide: row.slide,
      epoch: env.store.getState().epoch,
      text: value,
      kind: row.kind,
      ...(row.box ? { box: row.box } : {}),
    };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => env.store.getState().flushPending(), SCRIPT_IDLE_MS);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    const ev = e.nativeEvent;
    if (ev.isComposing || ev.keyCode === 229) return;
    const key = shortcutOf(ev);
    const el = e.currentTarget;
    if (key === 'Enter' || key === 'Ctrl+Enter') {
      e.preventDefault();
      if (!ev.repeat) runNewLine(env);
      return;
    }
    if (key === 'Escape') {
      e.preventDefault();
      env.store.getState().flushPending();
      onDone();
      return;
    }
    if (key === 'Backspace' && el.value === '' && !ev.repeat && onRemoveEmpty) {
      // como na Estrutura de Tópicos do PowerPoint: Backspace na linha vazia tira a linha (a fala recém-criada)
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      if (onRemoveEmpty(row.slide)) {
        e.preventDefault();
        return;
      }
    }
    if (key === 'ArrowUp' && el.selectionStart === 0 && el.selectionEnd === 0) {
      e.preventDefault();
      onMove(-1);
      return;
    }
    if (key === 'ArrowDown' && el.selectionStart === el.value.length) {
      e.preventDefault();
      onMove(1);
      return;
    }
    const m = key ? /^Ctrl\+([1-9])$/.exec(key) : null;
    if (m) {
      e.preventDefault();
      runSpeaker(env, Number(m[1]) - 1);
      return;
    }
    if (key === 'Ctrl+Z') {
      e.preventDefault();
      env.store.getState().undo();
      return;
    }
    if (key === 'Ctrl+Y' || key === 'Ctrl+Shift+Z') {
      e.preventDefault();
      env.store.getState().redo();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const plain = e.clipboardData.getData('text/plain');
    const lines = plain.split(/\r\n|\r|\n/).filter((l) => l.trim());
    // uma linha só = texto comum no campo; várias = o colar do roteiro (N falas)
    if (lines.length < 2) return;
    e.preventDefault();
    env.store.getState().flushPending();
    const html = e.clipboardData.getData('text/html');
    openPaste(env.store, { text: plain, ...(html ? { html } : {}), after: row.slide });
  };

  return (
    <textarea
      ref={field}
      className={styles.edit}
      value={text}
      rows={1}
      aria-label={`Fala do slide ${number}`}
      data-testid="script-edit"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onBlur={() => env.store.getState().flushPending()}
    />
  );
}

/**
 * Uma linha da lista. MEMO pela linha (`stableRows`: a mesma referência enquanto o que ela mostra não muda) e sem o
 * número (o contador CSS): inserir uma fala no meio de 1.000 não redesenha as outras 999.
 */
const RowView = memo(function RowView({
  row,
  number,
  active,
  editing,
  onActivate,
  onName,
  onMove,
  onDone,
  onRemoveEmpty,
}: {
  row: ScriptRow;
  /** Só na linha em EDIÇÃO (o rótulo do campo); as outras mostram o contador CSS. */
  number: number | undefined;
  active: boolean;
  editing: boolean;
  onActivate(row: ScriptRow, edit: boolean): void;
  onName(row: ScriptRow, target: HTMLElement): void;
  onMove(dir: -1 | 1): void;
  onDone(): void;
  onRemoveEmpty(slide: SlideId): boolean;
}) {
  const styles = useStyles();
  const speech = row.kind === 'line' || row.kind === 'v0';
  const label =
    row.kind === 'step'
      ? 'passo de encenação'
      : row.kind === 'slide'
        ? row.text
          ? `slide sem fala — ${row.text}`
          : 'slide sem fala'
        : null;
  return (
    <div
      className={mergeClasses(styles.row, active && styles.active, !speech && styles.grey)}
      role="listitem"
      data-slide={row.slide}
      data-kind={row.kind}
      aria-current={active ? 'true' : undefined}
      onMouseDown={(e) => {
        // clicar no texto edita; no número só seleciona
        if ((e.target as HTMLElement).closest('textarea,button')) return;
        onActivate(row, speech);
      }}
    >
      <span className={styles.num} aria-hidden />
      {speech ? (
        <button
          type="button"
          className={mergeClasses(styles.name, !row.name && styles.narration)}
          style={row.color ? { color: row.color.slice(0, 7) } : undefined}
          aria-haspopup="menu"
          data-testid="script-name"
          onClick={(e) => {
            onActivate(row, false);
            onName(row, e.currentTarget);
          }}
        >
          {row.name ? `${row.name}:` : 'Narração'}
        </button>
      ) : (
        <span />
      )}
      {editing && speech ? (
        <RowEditor row={row} number={number ?? 0} onMove={onMove} onDone={onDone} onRemoveEmpty={onRemoveEmpty} />
      ) : (
        <span className={styles.text} data-testid="script-text">
          {label ?? (row.text || ' ')}
        </span>
      )}
    </div>
  );
});

/** O que a linha MOSTRA é o mesmo (o número fica de fora: é do contador CSS). */
function sameRow(a: ScriptRow, b: ScriptRow): boolean {
  return (
    a.slide === b.slide &&
    a.kind === b.kind &&
    a.name === b.name &&
    a.color === b.color &&
    a.speaker === b.speaker &&
    a.expression === b.expression &&
    a.text === b.text &&
    a.runs === b.runs &&
    a.box === b.box &&
    a.hidden === b.hidden
  );
}

/** O Modo Roteiro (a lista; `script.overlay.tsx` põe por cima do palco). */
export function ScriptView() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.selection.slide);
  const editSeq = useEditor((s) => scriptExt(s.view).editSeq ?? 0);
  const [editing, setEditing] = useState<SlideId | null>(null);
  const list = useRef<HTMLDivElement | null>(null);

  const place = doc && active ? placeOf(doc.project, active) : null;
  const section = useMemo(
    () => (doc && place ? scriptSection(doc, place.ci, place.si) : null),
    [doc, place?.ci, place?.si],
  );
  const counts = section ? countLines(section) : null;
  // as linhas que não mudaram mantêm a MESMA referência (o `RowView` memo não redesenha as 999 outras)
  const stable = useRef(new Map<SlideId, ScriptRow>());
  const rows = useMemo(() => {
    const out = (section?.rows ?? []).map((r) => {
      const prev = stable.current.get(r.slide);
      return prev && sameRow(prev, r) ? prev : r;
    });
    stable.current = new Map(out.map((r) => [r.slide, r] as const));
    return out;
  }, [section]);
  const first = section?.rows[0]?.number ?? 1;
  // um menu de falante só (o da linha clicada): 1.000 menus montados pesavam a abertura
  const characters = useEditor((s) => s.doc?.project.characters);
  const [nameMenu, setNameMenu] = useState<{ row: ScriptRow; target: HTMLElement } | null>(null);
  const onName = useCallback((row: ScriptRow, target: HTMLElement): void => setNameMenu({ row, target }), []);

  // pedido de edição (abrir o Modo Roteiro, Nova Fala por Enter): a linha do slide ativo
  const seen = useRef(0);
  useEffect(() => {
    if (editSeq <= seen.current) return;
    seen.current = editSeq;
    const row = rows.find((r) => r.slide === active);
    if (row && (row.kind === 'line' || row.kind === 'v0')) setEditing(row.slide);
  }, [editSeq, active, rows]);

  // a linha ativa à vista
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`[data-slide="${CSS.escape(active ?? '')}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [active, rows.length]);

  const onActivate = useCallback(
    (row: ScriptRow, edit: boolean): void => {
      const st = env.store.getState();
      if (st.selection.slide !== row.slide) {
        st.flushPending();
        st.select({ slide: row.slide, slides: [row.slide], objects: [] });
      }
      setEditing(edit ? row.slide : null);
    },
    [env],
  );

  // ↑/↓ leem a lista ATUAL por referência: a função não muda a cada fala (o memo das linhas vale)
  const live = useRef({ rows, editing });
  live.current = { rows, editing };
  const move = useCallback(
    (dir: -1 | 1): void => {
      const { rows: list, editing: at0 } = live.current;
      const at = list.findIndex((r) => r.slide === at0);
      for (let k = at + dir; k >= 0 && k < list.length; k += dir) {
        const r = list[k] as ScriptRow;
        if (r.kind === 'line' || r.kind === 'v0') {
          onActivate(r, true);
          return;
        }
      }
    },
    [onActivate],
  );

  const done = useCallback((): void => {
    setEditing(null);
    list.current?.focus();
  }, []);

  // Backspace na linha vazia (W17, erick-09): a fala VINCULADA vazia e sem objetos próprios (a que o Enter acabou de
  // criar) sai — Ctrl+Z traz de volta — e a edição vai para o fim da fala de cima; slide com conteúdo próprio fica
  const removeEmpty = useCallback(
    (slide: SlideId): boolean => {
      const st = env.store.getState();
      const doc = st.doc;
      const raw = doc?.slides[slide];
      if (!doc || !raw?.line || !isLinkedSlide(raw) || ownObjects(raw).length || !lineIsEmpty(doc, slide)) return false;
      const { rows: list } = live.current;
      const at = list.findIndex((r) => r.slide === slide);
      let above: ScriptRow | null = null;
      for (let k = at - 1; k >= 0; k--) {
        const r = list[k] as ScriptRow;
        if (r.kind === 'line' || r.kind === 'v0') {
          above = r;
          break;
        }
      }
      if (!above) return false;
      if (!deleteSlidesFromUi(env, [slide])) return false;
      onActivate(above, true);
      return true;
    },
    [env, onActivate],
  );

  const close = (): void => {
    env.store.getState().flushPending();
    setScriptOpen(env.store, false);
  };

  return (
    <div className={styles.root} data-testid="script-view">
      <div className={styles.head}>
        <span className={styles.title}>Modo Roteiro</span>
        <span className={styles.count} data-testid="script-count">
          {section
            ? `${section.title} · ${counts?.line ?? 0} falas com layout · ${counts?.v0 ?? 0} falas sem layout de jogo · ${counts?.step ?? 0} passos`
            : 'Selecione um slide'}
        </span>
        <span className={styles.spacer} />
        <Tooltip
          content="Cole várias linhas de um roteiro, do Word, do Docs ou do WhatsApp: cada linha vira uma fala depois da atual (uma alteração só)."
          relationship="description"
        >
          <Button
            className={styles.btn}
            disabled={!active}
            data-testid="script-paste"
            onClick={() => active && openPaste(env.store, { text: '', after: active })}
          >
            Colar roteiro…
          </Button>
        </Tooltip>
        <Button appearance="primary" className={styles.btn} onClick={close} data-testid="script-close">
          Voltar ao Normal
        </Button>
      </div>
      {section?.loading ? (
        <div className={styles.loading}>Carregando a seção…</div>
      ) : (
        <div
          ref={list}
          className={styles.list}
          role="list"
          aria-label="Falas da seção"
          style={{ counterReset: `nvslide ${first - 1}` }}
          tabIndex={-1}
          data-testid="script-list"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !editing) {
              e.preventDefault();
              close();
            }
          }}
        >
          {rows.map((r, i) => (
            <RowView
              key={r.slide}
              row={r}
              number={r.slide === editing ? first + i : undefined}
              active={r.slide === active}
              editing={r.slide === editing}
              onActivate={onActivate}
              onName={onName}
              onMove={move}
              onDone={done}
              onRemoveEmpty={removeEmpty}
            />
          ))}
        </div>
      )}
      <Menu
        open={nameMenu !== null}
        onOpenChange={(_, d) => {
          if (!d.open) setNameMenu(null);
        }}
        positioning={{ target: nameMenu?.target ?? null, position: 'below', align: 'start' }}
      >
        <MenuPopover>
          <MenuList data-testid="script-name-menu">
            {nameMenu?.row.kind === 'line' ? (
              <MenuItem onClick={() => void runSpeaker(env, null)}>Narração (sem falante)</MenuItem>
            ) : null}
            {(characters ?? []).slice(0, 9).map((c, i) => (
              <MenuItem key={c.id} onClick={() => void runSpeaker(env, i)} secondaryContent={`Ctrl+${i + 1}`}>
                {c.name}
              </MenuItem>
            ))}
          </MenuList>
        </MenuPopover>
      </Menu>
    </div>
  );
}
