/**
 * Controles dos FORMULÁRIOS da camada sem código (dono: E11 — docs/EDITOR.md §11.2): um controle por
 * tipo de campo do catálogo (slide com miniaturas e busca, objeto de qualquer slide ou identidade,
 * variável, expressão/modelo validados, tempo em segundos, volume em %, faixa, arquivo, capítulo,
 * minigame, slot de save, JSON). Texto digitado segue o PROTOCOLO DE EDIÇÃO PENDENTE (EDITOR §4.7):
 * vira comando ~500 ms depois de parar de digitar, no Enter, ao sair do campo e em todo
 * `flushPending`; um valor INVÁLIDO fica vermelho e não é gravado.
 */
import {
  Button,
  Checkbox,
  Dropdown,
  Input,
  makeStyles,
  mergeClasses,
  Option,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Textarea,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons/svg/dismiss';
import type { ObjectId, ObjectRef, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import type { EditorDoc } from '../doc/model.ts';
import { walkObjects } from '../doc/slide-view.ts';
import { SlidePicker, type PickTarget, type RelativeKind } from '../thumbnails/SlidePicker.tsx';
import type { FieldOption } from './catalog.ts';
import { objectPhrase, slidePhrase } from './context.ts';

/** Espera sem digitar antes de gravar (ms). */
export const ACTIONS_IDLE_MS = 500;

export const useFieldStyles = makeStyles({
  row: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0 },
  col: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 },
  label: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2, minWidth: '84px' },
  error: { fontSize: tokens.fontSizeBase200, color: tokens.colorPaletteRedForeground1 },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  invalid: { '& input, & textarea': { color: tokens.colorPaletteRedForeground1 } },
  grow: { flexGrow: 1, minWidth: '120px' },
  picker: { width: '420px', maxWidth: 'calc(100vw - 32px)', display: 'flex', flexDirection: 'column', gap: '6px' },
  slideButton: {
    justifyContent: 'flex-start',
    fontWeight: tokens.fontWeightRegular,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  chip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 2px 0 6px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground3,
    fontSize: tokens.fontSizeBase200,
  },
  dropdown: { minWidth: '140px', maxWidth: '100%' },
});

// ---------------------------------------------------------------------------
// Texto com o protocolo de edição pendente
// ---------------------------------------------------------------------------

export interface PendingTextProps {
  /** O valor do documento. */
  value: string;
  label: string;
  /** Chave do campo (coalescência `actions:<chave>` e `data-field`). */
  fieldKey: string;
  onCommit(text: string, coalesceKey: string): void;
  /** Problema do texto (vermelho e NÃO grava); `null` = serve. */
  validate?(text: string): string | null;
  multiline?: boolean;
  placeholder?: string;
  width?: number | string;
  disabled?: boolean;
  /**
   * F6 (L06): seleciona o texto ao entrar no campo (clicar e digitar TROCA o valor — o "3" do "Visível quando
   * Placar ≥ 3" sem apagar o "1" sugerido; caminho A.3 do PLANO_F6).
   */
  selectOnFocus?: boolean;
}

export function PendingText(props: PendingTextProps) {
  const env = useEditorEnv();
  const styles = useFieldStyles();
  const [text, setText] = useState(props.value);
  const [error, setError] = useState<string | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(props);
  live.current = props;
  const textRef = useRef(text);
  textRef.current = text;
  const justFocused = useRef(false);
  useEffect(() => {
    if (!dirty.current) {
      setText(props.value);
      setError(null);
    }
  }, [props.value]);
  const commit = (): void => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    const t = textRef.current;
    const p = live.current;
    const problem = p.validate?.(t) ?? null;
    setError(problem);
    if (problem) return; // fica vermelho; o documento continua com o valor anterior
    dirty.current = false;
    if (t !== p.value) p.onCommit(t, `actions:${p.fieldKey}`);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => env.store.getState().registerFlush(() => commitRef.current()), [env]);
  // desmontar com texto pendente (trocar de seleção/painel) grava o que foi digitado
  useEffect(() => () => commitRef.current(), []);
  const common = {
    'aria-label': props.label,
    'aria-invalid': error ? true : undefined,
    'data-field': props.fieldKey,
    value: text,
    placeholder: props.placeholder,
    disabled: !!props.disabled,
    onChange: (_: unknown, d: { value: string }) => {
      dirty.current = true;
      setText(d.value);
      // o erro aparece JÁ (antes de gravar), não só no fim
      setError(live.current.validate?.(d.value) ?? null);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => commitRef.current(), ACTIONS_IDLE_MS);
    },
    onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault(): void; stopPropagation(): void }) => {
      if (e.key === 'Enter' && !(props.multiline && e.shiftKey)) {
        e.preventDefault();
        commit();
      }
      if (e.key === 'Escape') {
        dirty.current = false;
        setText(live.current.value);
        setError(null);
        e.stopPropagation();
      }
    },
    onBlur: commit,
    ...(props.selectOnFocus
      ? {
          onFocus: (e: { target: { select?: () => void } }) => {
            justFocused.current = true;
            e.target.select?.();
          },
          // o clique que deu o foco não pode desfazer a seleção (o `mouseup` do navegador põe o cursor)
          onMouseUp: (e: { preventDefault(): void }) => {
            if (justFocused.current) e.preventDefault();
            justFocused.current = false;
          },
        }
      : {}),
  };
  return (
    <span className={styles.col} style={{ width: props.width ?? '100%', minWidth: 0 }}>
      {props.multiline ? (
        <Textarea {...common} resize="vertical" className={error ? styles.invalid : undefined} />
      ) : (
        <Input {...common} size="small" className={error ? styles.invalid : undefined} />
      )}
      {error ? (
        <span className={styles.error} role="alert" data-field-error={props.fieldKey}>
          {error}
        </span>
      ) : null}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Escolhas simples
// ---------------------------------------------------------------------------

export interface SelectProps {
  label: string;
  fieldKey: string;
  value: string | null;
  options: readonly FieldOption[];
  onChange(value: string): void;
  placeholder?: string;
  disabled?: boolean;
}

/** Lista suspensa (um valor). */
export function SelectField(props: SelectProps) {
  const styles = useFieldStyles();
  const current = props.options.find((o) => o.value === props.value);
  return (
    <Dropdown
      size="small"
      className={styles.dropdown}
      aria-label={props.label}
      data-field={props.fieldKey}
      disabled={!!props.disabled}
      value={current?.label ?? ''}
      placeholder={props.placeholder ?? 'Escolha…'}
      selectedOptions={props.value !== null ? [props.value] : []}
      onOptionSelect={(_, d) => {
        if (d.optionValue === undefined || d.optionValue === props.value) return;
        if (props.options.find((o) => o.value === d.optionValue)?.disabled) return;
        props.onChange(d.optionValue);
      }}
    >
      {props.options.map((o) => (
        <Option key={o.value} value={o.value} text={o.label} disabled={!!o.disabled}>
          {o.label}
        </Option>
      ))}
    </Dropdown>
  );
}

export interface MultiSelectProps {
  label: string;
  fieldKey: string;
  values: readonly string[];
  options: readonly FieldOption[];
  onChange(values: string[]): void;
  placeholder?: string;
}

/** Lista suspensa de vários valores. */
export function MultiSelectField(props: MultiSelectProps) {
  const styles = useFieldStyles();
  const labels = props.values.map((v) => props.options.find((o) => o.value === v)?.label ?? v);
  return (
    <Dropdown
      multiselect
      size="small"
      className={styles.dropdown}
      aria-label={props.label}
      data-field={props.fieldKey}
      value={labels.join(', ')}
      placeholder={props.placeholder ?? 'Escolha…'}
      selectedOptions={[...props.values]}
      onOptionSelect={(_, d) => props.onChange(d.selectedOptions)}
    >
      {props.options.map((o) => (
        <Option key={o.value} value={o.value} text={o.label}>
          {o.label}
        </Option>
      ))}
    </Dropdown>
  );
}

export function CheckField(props: { label: string; fieldKey: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <Checkbox
      label={props.label}
      data-field={props.fieldKey}
      checked={props.checked}
      onChange={(_, d) => props.onChange(d.checked === true)}
    />
  );
}

// ---------------------------------------------------------------------------
// Slides
// ---------------------------------------------------------------------------

export interface SlideFieldProps {
  doc: EditorDoc;
  label: string;
  fieldKey: string;
  value: SlideId | null;
  onChange(slide: SlideId): void;
  /** Destinos relativos no topo do seletor (a escolha vira `onRelative`). */
  relative?: readonly RelativeKind[];
  onRelative?(kind: RelativeKind): void;
  /** Texto do botão quando o valor é relativo. */
  shown?: string;
  placeholder?: string;
}

/** Botão com o slide escolhido ("Parque (slide 12)") que abre o seletor com miniaturas e busca. */
export function SlideField(props: SlideFieldProps) {
  const styles = useFieldStyles();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<PickTarget | null>(props.value ? { kind: 'slide', slide: props.value } : null);
  const done = (t: PickTarget | null): void => {
    if (!t) return;
    setOpen(false);
    if (t.kind === 'slide') {
      if (t.slide !== props.value) props.onChange(t.slide);
    } else props.onRelative?.(t.kind);
  };
  const text =
    props.shown ?? (props.value ? slidePhrase(props.doc, props.value) : (props.placeholder ?? 'Escolher slide…'));
  return (
    <Popover
      open={open}
      onOpenChange={(_, d) => {
        setOpen(d.open);
        if (d.open) setPick(props.value ? { kind: 'slide', slide: props.value } : null);
      }}
      positioning="below-start"
      trapFocus
    >
      <PopoverTrigger disableButtonEnhancement>
        <Button size="small" className={styles.slideButton} aria-label={props.label} data-field={props.fieldKey}>
          {text}
        </Button>
      </PopoverTrigger>
      <PopoverSurface className={styles.picker} aria-label={props.label}>
        <SlidePicker
          value={pick}
          onChange={setPick}
          onPick={done}
          {...(props.relative ? { relative: props.relative } : {})}
          height={260}
          autoFocus
          label={props.label}
        />
        <div className={styles.row}>
          <Button
            size="small"
            appearance="primary"
            disabled={!pick}
            onClick={() => done(pick)}
            data-testid="slide-field-ok"
          >
            Usar este slide
          </Button>
          <Button size="small" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
        </div>
      </PopoverSurface>
    </Popover>
  );
}

/** Vários slides (sorteio): fichas com ✕ e "Adicionar slide…". */
export function SlidesField(props: {
  doc: EditorDoc;
  label: string;
  fieldKey: string;
  value: readonly SlideId[];
  onChange(slides: SlideId[]): void;
}) {
  const styles = useFieldStyles();
  return (
    <span className={styles.row} data-field={props.fieldKey}>
      {props.value.map((s, i) => (
        <span key={`${s}-${i}`} className={styles.chip}>
          {slidePhrase(props.doc, s)}
          <Button
            size="small"
            appearance="subtle"
            icon={<DismissRegular />}
            aria-label={`Tirar ${slidePhrase(props.doc, s)}`}
            disabled={props.value.length <= 1}
            onClick={() => props.onChange(props.value.filter((_, k) => k !== i))}
          />
        </span>
      ))}
      <SlideField
        doc={props.doc}
        label={`${props.label}: adicionar`}
        fieldKey={`${props.fieldKey}.add`}
        value={null}
        placeholder="Adicionar slide…"
        // W19 (REG3-04): o slide que já está na lista não entra de novo
        onChange={(s) => {
          if (!props.value.includes(s)) props.onChange([...props.value, s]);
        }}
      />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Objetos
// ---------------------------------------------------------------------------

/** Objetos do slide (com o nome, recuado pelos grupos) e as identidades — opções de alvo. */
export function objectOptions(doc: EditorDoc, slide: SlideId, filter?: (kind: string) => boolean): FieldOption[] {
  const out: FieldOption[] = [];
  const identities = new Set<string>();
  walkObjects(doc, slide, (o, place) => {
    if (o.identity) identities.add(o.identity);
    if (filter && !filter(o.kind)) return;
    out.push({ value: o.id, label: `${'  '.repeat(place.ancestors.length)}${o.name || o.id}` });
  });
  if (!filter) {
    for (const id of [...identities].sort())
      out.push({ value: `@${id}`, label: `${objectPhrase(doc, { identity: id }, slide)}` });
  }
  return out;
}

/** Valor de opção ↔ `ObjectRef` (`@` = identidade). */
export const refValue = (r: ObjectRef): string => (typeof r === 'string' ? r : `@${r.identity}`);
export const valueRef = (v: string): ObjectRef => (v.startsWith('@') ? { identity: v.slice(1) } : v);

/** As opções + o valor atual (que pode ser de OUTRO slide) para não sumir da lista. */
export function withCurrent(doc: EditorDoc, slide: SlideId, options: FieldOption[], refs: readonly ObjectRef[]) {
  const have = new Set(options.map((o) => o.value));
  const extra = refs
    .map(refValue)
    .filter((v) => !have.has(v))
    .map((v) => ({ value: v, label: objectPhrase(doc, valueRef(v), slide) }));
  return [...options, ...extra];
}

// ---------------------------------------------------------------------------
// Números (segundos, %, inteiros)
// ---------------------------------------------------------------------------

/** "1,5" / "1.5" / "1,5 s" → número. */
export function parseLocaleNumber(text: string): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(s|ms|%|pt)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number((m[1] as string).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export const numText = (n: number, digits = 3): string =>
  (Math.round(n * 10 ** digits) / 10 ** digits).toLocaleString('pt-BR', { maximumFractionDigits: digits });

/** Campo numérico (`kind`: ms em segundos, fração em %, inteiro, número). */
export function NumberField(props: {
  label: string;
  fieldKey: string;
  kind: 'ms' | 'fraction' | 'int' | 'number';
  value: number | undefined;
  onChange(v: number): void;
  width?: number;
}) {
  const show = (v: number | undefined): string => {
    if (v === undefined) return '';
    if (props.kind === 'ms') return numText(v / 1000);
    if (props.kind === 'fraction') return numText(v * 100, 1);
    return numText(v);
  };
  const parse = (t: string): number | null => {
    const n = parseLocaleNumber(t);
    if (n === null) return null;
    if (props.kind === 'ms') return /ms\s*$/i.test(t) ? Math.round(n) : Math.round(n * 1000);
    if (props.kind === 'fraction') return Math.round(n * 10) / 1000;
    return props.kind === 'int' ? Math.round(n) : n;
  };
  const unit = props.kind === 'ms' ? 's' : props.kind === 'fraction' ? '%' : '';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
      <PendingText
        label={props.label}
        fieldKey={props.fieldKey}
        value={show(props.value)}
        width={props.width ?? 80}
        validate={(t) => {
          const v = parse(t);
          if (v === null) return 'Digite um número.';
          if (v < 0) return 'Não pode ser negativo.';
          if (props.kind === 'fraction' && v > 1) return 'No máximo 100 %.';
          if (props.kind === 'int' && v < 1) return 'Pelo menos 1.';
          return null;
        }}
        onCommit={(t) => {
          const v = parse(t);
          if (v !== null) props.onChange(v);
        }}
      />
      {unit}
    </span>
  );
}

/** Rótulo + controle numa linha. */
export function FieldRow({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const styles = useFieldStyles();
  return (
    <div className={styles.col}>
      <div className={styles.row}>
        <span className={styles.label}>{label}</span>
        <span className={styles.grow}>{children}</span>
      </div>
      {hint ? <span className={styles.hint}>{hint}</span> : null}
    </div>
  );
}

/** Memoiza as opções de objetos do slide (recalcula quando o slide muda). */
export function useObjectOptions(doc: EditorDoc, slide: SlideId, filter?: (kind: string) => boolean): FieldOption[] {
  const s = doc.slides[slide];
  // o slide (referência) muda a cada comando que mexe nele: as opções acompanham
  return useMemo(() => objectOptions(doc, slide, filter), [s, slide]);
}

/** Destaque discreto de um objeto escolhido (nome). */
export function objectNameOf(doc: EditorDoc, slide: SlideId, id: ObjectId): string {
  return objectPhrase(doc, id, slide);
}
