/**
 * Campos dos FORMULÁRIOS de componente (dono: L07 — PLANO_F6 L07 marco 1; a L08 usa os mesmos). Os valores moram no
 * estado da janela até o OK (nada vai para o documento antes) — por isso estes campos são CONTROLADOS simples, sem o
 * protocolo de edição pendente dos painéis. Para condição e lista de ações, os da L06 (`ConditionField`, `ActionList`)
 * e o seletor de slide do E11 (`SlideField`).
 *
 * Todos com rótulo acessível = o texto visível (os roteiros acham pelo rótulo — PLANO_F6 regra 13) e alvos de toque de
 * 44 px no celular (`@media (pointer: coarse)`).
 */
import {
  Button,
  Checkbox,
  Input,
  makeStyles,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  tokens,
} from '@fluentui/react-components';
import type { Action, Color, SlideId, VariableDef, VariableType } from '@vnbobo/format';
import { useRef, useState, type ReactNode } from 'react';
import { ActionList } from '../../actions/ActionList.tsx';
import { SelectField, SlideField } from '../../actions/fields.tsx';
import type { LinkTarget } from '../../doc/commands/actions.ts';
import { variableNameProblem } from '../../doc/commands/variables.ts';
import type { EditorDoc } from '../../doc/model.ts';
import { RELATIVE_LABELS, type RelativeKind } from '../../thumbnails/picker-rows.ts';
import {
  destinationActions,
  isColor,
  SWATCHES,
  variableChapterOf,
  type Destination,
  type VariableChoice,
} from './kit.ts';

export { suggestVariable, variableChoiceProblem, type VariableChoice } from './kit.ts';

export const useFormStyles = makeStyles({
  form: { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 },
  row: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 },
  label: { minWidth: '120px', fontSize: tokens.fontSizeBase300 },
  grow: { flexGrow: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  error: { fontSize: tokens.fontSizeBase200, color: tokens.colorPaletteRedForeground1 },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '8px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  sectionTitle: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase300 },
  swatch: {
    width: '28px',
    height: '28px',
    minWidth: '28px',
    padding: 0,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusSmall,
    '@media (pointer: coarse)': { width: '44px', height: '44px', minWidth: '44px' },
  },
  swatches: { display: 'grid', gridTemplateColumns: 'repeat(6, auto)', gap: '6px', padding: '4px' },
  colorButton: { minWidth: 'auto', gap: '6px', '@media (pointer: coarse)': { minHeight: '44px' } },
  chip: { display: 'inline-block', width: '16px', height: '16px', border: `1px solid ${tokens.colorNeutralStroke1}` },
  caption: { fontWeight: tokens.fontWeightSemibold },
  touch: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

/** Rótulo + controle numa linha. */
export function FormRow({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const s = useFormStyles();
  return (
    <div className={s.form} style={{ gap: 2 }}>
      <div className={s.row}>
        <span className={s.label}>{label}</span>
        <span className={s.grow}>{children}</span>
      </div>
      {hint ? <span className={s.hint}>{hint}</span> : null}
    </div>
  );
}

/** Campo de texto controlado (o rótulo acessível é `label`). */
export function TextInput(props: {
  label: string;
  value: string;
  onChange(v: string): void;
  fieldKey: string;
  placeholder?: string;
  width?: number | string;
  problem?: string | null;
  inputMode?: 'numeric' | 'text';
  maxLength?: number;
}) {
  const s = useFormStyles();
  // o texto sugerido ("Opção 1", o nome do slide) fica selecionado ao entrar no campo: digitar TROCA, como nas janelas
  // do PowerPoint (o soltar do clique que deu o foco não desfaz a seleção)
  const justFocused = useRef(false);
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, width: props.width ?? '100%', minWidth: 0 }}>
      <Input
        size="medium"
        className={s.touch}
        aria-label={props.label}
        aria-invalid={props.problem ? true : undefined}
        data-field={props.fieldKey}
        value={props.value}
        placeholder={props.placeholder}
        {...(props.maxLength ? { maxLength: props.maxLength } : {})}
        {...(props.inputMode === 'numeric' ? { inputMode: 'numeric' as const } : {})}
        onFocus={(e) => {
          e.currentTarget.select();
          justFocused.current = true;
        }}
        onMouseUp={(e) => {
          if (justFocused.current) e.preventDefault();
          justFocused.current = false;
        }}
        onBlur={() => (justFocused.current = false)}
        onChange={(_, d) => props.onChange(d.value)}
      />
      {props.problem ? (
        <span className={s.error} role="alert" data-field-error={props.fieldKey}>
          {props.problem}
        </span>
      ) : null}
    </span>
  );
}

/** Caixa de seleção. */
export function CheckInput(props: { label: string; checked: boolean; onChange(v: boolean): void; fieldKey: string }) {
  const s = useFormStyles();
  return (
    <Checkbox
      className={s.touch}
      label={props.label}
      data-field={props.fieldKey}
      checked={props.checked}
      onChange={(_, d) => props.onChange(d.checked === true)}
    />
  );
}

/** Nome legível de uma cor da paleta (leitor de tela e roteiros). */
const COLOR_NAMES: Readonly<Record<string, string>> = {
  '#4472C4': 'Azul',
  '#ED7D31': 'Laranja',
  '#A5A5A5': 'Cinza',
  '#FFC000': 'Ouro',
  '#5B9BD5': 'Azul claro',
  '#70AD47': 'Verde',
  '#C00000': 'Vermelho escuro',
  '#7030A0': 'Roxo',
  '#1F2A44': 'Azul-marinho',
  '#000000': 'Preto',
  '#FFFFFF': 'Branco',
  '#F2F2F2': 'Branco, mais escuro 5%',
  // as do modelo da tela de derrota (`templates/gameover.ts`)
  '#1E1E1E': 'Quase preto',
  '#595959': 'Cinza escuro',
};

/** Nome de uma cor fora da paleta pelo tom e pela claridade ("Vermelho escuro", "Cinza claro") — nunca o hex cru. */
function describeColor(c: string): string {
  const n = parseInt(c.slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (sat < 0.15 || d < 0.08) {
    if (l < 0.12) return 'Quase preto';
    if (l < 0.4) return 'Cinza escuro';
    if (l < 0.7) return 'Cinza';
    if (l < 0.93) return 'Cinza claro';
    return 'Quase branco';
  }
  let h = 0;
  if (max === r) h = ((g - b) / d + 6) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  const hue =
    h < 15 || h >= 345
      ? 'Vermelho'
      : h < 45
        ? 'Laranja'
        : h < 70
          ? 'Amarelo'
          : h < 160
            ? 'Verde'
            : h < 195
              ? 'Ciano'
              : h < 255
                ? 'Azul'
                : h < 290
                  ? 'Roxo'
                  : 'Rosa';
  return l < 0.3 ? `${hue} escuro` : l > 0.75 ? `${hue} claro` : hue;
}

/** Nome legível de uma cor: o da paleta, senão o tom ("Vermelho escuro") — o hex fica na dica (`title`). */
export function colorName(c: Color): string {
  const up = c.slice(0, 7).toUpperCase();
  return COLOR_NAMES[up] ?? (isColor(up) ? describeColor(up) : up);
}

/** Paleta de cores (as do tema + "outra cor" em hexadecimal). */
export function ColorPalette(props: { label: string; value: Color | null; onPick(c: Color): void }) {
  const s = useFormStyles();
  const [hex, setHex] = useState(props.value ?? '#');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className={s.swatches} role="group" aria-label={props.label}>
        {SWATCHES.map((c) => (
          <Button
            key={c}
            className={s.swatch}
            style={{ backgroundColor: c }}
            aria-label={colorName(c)}
            aria-pressed={props.value?.toUpperCase() === c}
            title={colorName(c)}
            onClick={() => props.onPick(c)}
          />
        ))}
      </div>
      <div className={s.row}>
        <Input
          size="small"
          aria-label="Outra cor (#RRGGBB)"
          value={hex}
          onChange={(_, d) => setHex(d.value)}
          style={{ width: 110 }}
        />
        <Button
          size="small"
          disabled={!isColor(hex)}
          onClick={() => isColor(hex) && props.onPick(hex.toUpperCase() as Color)}
        >
          Usar
        </Button>
      </div>
    </div>
  );
}

/**
 * Botão com a cor atual que abre a paleta. `caption` = rótulo CURTO e VISÍVEL no próprio botão ("Botões", "Texto",
 * "Título", "Fundo") — numa linha "Cores" com várias fichas, é o que diz qual é qual (o nome acessível continua
 * `label: nome da cor`, que contém o texto visível).
 */
export function ColorField(props: {
  label: string;
  value: Color;
  onChange(c: Color): void;
  fieldKey: string;
  caption?: string;
}) {
  const s = useFormStyles();
  const [open, setOpen] = useState(false);
  const name = colorName(props.value);
  return (
    <Popover open={open} onOpenChange={(_, d) => setOpen(d.open)} positioning="below-start" trapFocus>
      <PopoverTrigger disableButtonEnhancement>
        <Button
          size="small"
          className={s.colorButton}
          aria-label={`${props.label}: ${name}`}
          title={`${props.label}: ${name} (${props.value.slice(0, 7).toUpperCase()})`}
          data-field={props.fieldKey}
        >
          {props.caption ? <span className={s.caption}>{props.caption}:</span> : null}
          <span className={s.chip} style={{ backgroundColor: props.value }} />
          {name}
        </Button>
      </PopoverTrigger>
      <PopoverSurface aria-label={props.label}>
        <ColorPalette
          label={props.label}
          value={props.value}
          onPick={(c) => {
            setOpen(false);
            props.onChange(c);
          }}
        />
      </PopoverSurface>
    </Popover>
  );
}

// ---------------------------------------------------------------------------------------------
// Destino: "ir para [slide ▾]" ou "fazer ações…"
// ---------------------------------------------------------------------------------------------

/** Texto do botão para um destino relativo. */
function relativeShown(t: LinkTarget): string | undefined {
  if (t.kind === 'slide') return undefined;
  if (t.kind === 'call') return undefined;
  if (t.kind === 'endShow') return 'Finalizar apresentação';
  return RELATIVE_LABELS[t.kind as RelativeKind];
}

/**
 * "Ir para [slide ▾]" (o seletor com miniaturas do E11, com os destinos relativos no topo) e, opcional, "Fazer
 * ações…" — a lista de ações da L06 (o que não é um link simples).
 */
export function DestinationField(props: {
  doc: EditorDoc;
  slide: SlideId;
  label: string;
  fieldKey: string;
  value: Destination;
  onChange(d: Destination): void;
  /** Oferece "Fazer ações…" (padrão sim). */
  actions?: boolean;
  /** Texto sem destino (padrão "Escolher slide…"). */
  placeholder?: string;
  relative?: readonly RelativeKind[];
}) {
  const s = useFormStyles();
  const d = props.value;
  if (d.kind === 'actions') {
    return (
      <div className={s.section} data-field={props.fieldKey}>
        <ActionList
          doc={props.doc}
          slide={props.slide}
          list={d.actions}
          onChange={(update) => props.onChange({ kind: 'actions', actions: update(d.actions) as Action[] })}
          label={props.label}
          path={`component.${props.fieldKey}`}
          developer={false}
        />
        <span>
          <Button size="small" appearance="transparent" onClick={() => props.onChange({ kind: 'none' })}>
            Ir para um slide…
          </Button>
        </span>
      </div>
    );
  }
  const target = d.kind === 'link' ? d.target : null;
  const shown = target ? relativeShown(target) : undefined;
  return (
    <span className={s.grow}>
      <SlideField
        doc={props.doc}
        label={props.label}
        fieldKey={props.fieldKey}
        value={target && (target.kind === 'slide' || target.kind === 'call') ? target.slide : null}
        relative={props.relative ?? ['next']}
        onChange={(slide) => props.onChange({ kind: 'link', target: { kind: 'slide', slide } })}
        onRelative={(kind) => props.onChange({ kind: 'link', target: { kind } })}
        {...(shown ? { shown } : {})}
        placeholder={props.placeholder ?? 'Escolher slide…'}
      />
      {props.actions !== false ? (
        <Button
          size="small"
          appearance="transparent"
          onClick={() => props.onChange({ kind: 'actions', actions: destinationActions(d) })}
        >
          Mais ações…
        </Button>
      ) : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Variável: escolher uma ou criar uma nova
// ---------------------------------------------------------------------------------------------

/** Escolher uma variável (dos tipos aceitos) ou "Nova variável…" (nome sugerido). */
export function VariableField(props: {
  doc: EditorDoc;
  label: string;
  fieldKey: string;
  value: VariableChoice;
  onChange(v: VariableChoice): void;
  types: readonly VariableType[];
  /** Nome sugerido para a nova. */
  suggest: string;
  /**
   * W19 (autor-09): o slide do componente — as variáveis de OUTRO capítulo vão para o fim da lista, marcadas
   * "(só em …)" (no capítulo do componente elas não valem).
   */
  slide?: SlideId;
}) {
  const s = useFormStyles();
  const chapter = props.slide ? variableChapterOf(props.doc, props.slide) : null;
  const elsewhere = (v: VariableDef): boolean => chapter !== null && v.scope === 'chapter' && v.chapter !== chapter;
  const typed = props.doc.project.variables.filter((v) => props.types.includes(v.type));
  const vars = [...typed.filter((v) => !elsewhere(v)), ...typed.filter(elsewhere)];
  const chapterTitle = (id: string | undefined): string =>
    props.doc.project.chapters.find((c) => c.id === id)?.title ?? id ?? '';
  const NEW = '\u0000nova';
  const problem = props.value.create ? variableNameProblem(props.doc.project, props.value.name) : null;
  return (
    <span className={s.grow}>
      <SelectField
        label={props.label}
        fieldKey={props.fieldKey}
        value={props.value.create ? NEW : props.value.name || null}
        options={[
          ...vars.map((v) => ({
            value: v.name,
            label: elsewhere(v) ? `${v.name} (só em ${chapterTitle(v.chapter)})` : v.name,
          })),
          { value: NEW, label: 'Nova variável…' },
        ]}
        onChange={(v) => props.onChange(v === NEW ? { name: props.suggest, create: true } : { name: v, create: false })}
      />
      {props.value.create ? (
        <TextInput
          label="Nome da nova variável"
          fieldKey={`${props.fieldKey}.new`}
          value={props.value.name}
          width={180}
          problem={problem}
          onChange={(name) => props.onChange({ name, create: true })}
        />
      ) : null}
    </span>
  );
}
