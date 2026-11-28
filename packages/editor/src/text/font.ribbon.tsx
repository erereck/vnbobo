/**
 * Controles ricos do grupo FONTE (Página Inicial; dono: E09): Fonte (família AUTORADA e, na lista,
 * "(na web: …)" — a substituta livre que o jogo usa, DECISOES #7), Tamanho da Fonte (lista do
 * PowerPoint, aceita digitar "10,5"), Cor da Fonte e Cor de Realce (botões divididos: a parte
 * principal aplica a última cor, a seta abre a paleta). Agem na seleção de texto em edição ou na
 * forma inteira (`src/text/format.ts`). Os IDs e larguras são os planejados (`ribbon/controls.ts`).
 */
import {
  Button,
  Combobox,
  makeStyles,
  Option,
  OptionGroup,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { DEFAULT_SUBSTITUTIONS, findSubstitution, WEB_FONTS } from '@vnbobo/fonts';
import type { Color, FontSubstitution } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEditor } from '../app/env.tsx';
import type { EditorEnv } from '../app/env.tsx';
import { FontColorIcon, HighlightIcon } from '../commands-ui/icons.ts';
import { FONT_SIZE_LIMITS, FONT_SIZES } from '../doc/commands/text.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { applyRunChange, refocusText } from './format.ts';
import { useTextFormat } from './use-text-format.ts';

const useStyles = makeStyles({
  combo: {
    minWidth: '0',
    height: '24px',
    '& input': { width: '100%', minWidth: '0', padding: '0 2px', fontSize: tokens.fontSizeBase200 },
  },
  web: { color: tokens.colorNeutralForeground3, marginLeft: '6px', fontSize: tokens.fontSizeBase100 },
  split: { display: 'inline-flex', alignItems: 'stretch' },
  main: { minWidth: '26px', width: '26px', height: '24px', padding: '0', flexDirection: 'column', gap: '0' },
  caret: { minWidth: '12px', width: '12px', height: '24px', padding: '0', fontSize: tokens.fontSizeBase100 },
  bar: { width: '16px', height: '3px', marginTop: '-3px' },
  palette: { display: 'grid', gridTemplateColumns: 'repeat(10, 18px)', gap: '3px', padding: '4px' },
  swatch: {
    width: '18px',
    height: '18px',
    minWidth: '18px',
    padding: '0',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: '0',
  },
  title: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, padding: '4px 4px 0' },
  wide: { gridColumn: '1 / -1', justifyContent: 'flex-start', fontSize: tokens.fontSizeBase200 },
});

/** Estado do texto (redesenha só quando o que os controles mostram muda — `use-text-format.ts`). */
const useTextState = (env: EditorEnv) => useTextFormat(env);

/** Clicar na faixa não tira o foco do texto em edição (como no Office). */
const keepFocus = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };

// ---------------------------------------------------------------------------
// Fonte
// ---------------------------------------------------------------------------

/** Famílias oferecidas: as do projeto primeiro, depois as conhecidas (tabela padrão + livres). */
export function fontFamilies(substitutions: Readonly<Record<string, FontSubstitution>>): {
  project: string[];
  all: string[];
} {
  const project = Object.keys(substitutions).sort((a, b) => a.localeCompare(b));
  const known = new Set<string>([
    ...Object.entries(DEFAULT_SUBSTITUTIONS)
      .filter(([, s]) => !s.decorative)
      .map(([f]) => f),
    ...Object.keys(WEB_FONTS),
  ]);
  for (const f of project) known.delete(f);
  return { project, all: [...known].sort((a, b) => a.localeCompare(b)) };
}

/** "(na web: Comic Relief)" — ou nada quando a família já é a livre. */
export function webNote(family: string, substitutions: Readonly<Record<string, FontSubstitution>>): string {
  const sub = findSubstitution(family, substitutions) ?? findSubstitution(family, DEFAULT_SUBSTITUTIONS);
  if (sub && sub.family.toLowerCase() !== family.toLowerCase()) return `(na web: ${sub.family})`;
  if (!sub && !WEB_FONTS[family]) return '(na web: fonte genérica)';
  return '';
}

function FontFamily({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { state, enabled } = useTextState(env);
  const subs = useEditor((s) => s.doc?.project.fonts.substitutions ?? null);
  const lists = useMemo(() => fontFamilies(subs ?? {}), [subs]);
  const current = state?.font ?? '';
  const [text, setText] = useState(current);
  useEffect(() => setText(current), [current]);
  const apply = (font: string | undefined): void => {
    const f = font?.trim();
    if (!f || f === current) return;
    applyRunChange(env, { kind: 'patch', set: { font: f } }, 'Fonte');
    refocusText(env);
  };
  // as ~50 opções (cada uma procura a substituta duas vezes) só mudam com as substituições do projeto
  const options = useMemo(() => {
    const option = (f: string): ReactNode => (
      <Option key={f} value={f} text={f}>
        <span style={{ fontFamily: `"${findSubstitution(f, subs ?? {})?.family ?? f}", "${f}", sans-serif` }}>{f}</span>
        <span className={styles.web}>{webNote(f, subs ?? {})}</span>
      </Option>
    );
    return (
      <>
        {lists.project.length ? <OptionGroup label="Fontes do projeto">{lists.project.map(option)}</OptionGroup> : null}
        <OptionGroup label="Todas as fontes">{lists.all.map(option)}</OptionGroup>
      </>
    );
  }, [lists, subs, styles.web]);
  const note = current ? webNote(current, subs ?? {}) : '';
  return (
    <Tooltip
      content={`Fonte${current ? `: ${current} ${note}` : ''}. A família como no PowerPoint; o jogo usa a substituta livre.`}
      relationship="description"
      withArrow
    >
      <Combobox
        className={styles.combo}
        style={{ width: '128px' }}
        size="small"
        freeform
        disabled={!enabled}
        aria-label="Fonte"
        // o Fluent nomeia a seta em inglês ("Open Fonte"): o leitor de tela lia inglês na faixa (verificador da W7)
        expandIcon={{ 'aria-label': 'Abrir lista de fontes' }}
        data-control="font.family"
        value={text}
        selectedOptions={current ? [current] : []}
        onChange={(e) => setText(e.target.value)}
        onOptionSelect={(_e, d) => {
          if (d.optionValue) apply(d.optionValue);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply(text);
          if (e.key === 'Escape') {
            setText(current);
            refocusText(env);
          }
        }}
        onBlur={() => setText(current)}
        listbox={{ style: { maxHeight: '360px', minWidth: '260px' } }}
      >
        {options}
      </Combobox>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Tamanho
// ---------------------------------------------------------------------------

/** "10,5" (como no PowerPoint em português). */
export const formatSize = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');

/** Tamanho digitado ("10,5", "12") → pt dentro dos limites; `null` se não for número. */
export function parseSize(text: string): number | null {
  const n = Number.parseFloat(text.trim().replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return Math.min(FONT_SIZE_LIMITS.max, Math.max(FONT_SIZE_LIMITS.min, Math.round(n * 10) / 10));
}

function FontSize({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { state, enabled } = useTextState(env);
  const current = state?.size ? formatSize(state.size) : '';
  const [text, setText] = useState(current);
  useEffect(() => setText(current), [current]);
  const apply = (value: string | undefined): void => {
    const size = value ? parseSize(value) : null;
    if (size === null) {
      setText(current);
      return;
    }
    if (size !== state?.size) applyRunChange(env, { kind: 'patch', set: { size } }, 'Tamanho da Fonte');
    refocusText(env);
  };
  return (
    <Tooltip content="Tamanho da Fonte (pt)" relationship="description" withArrow>
      <Combobox
        className={styles.combo}
        style={{ width: '52px' }}
        size="small"
        freeform
        disabled={!enabled}
        aria-label="Tamanho da Fonte"
        expandIcon={{ 'aria-label': 'Abrir lista de tamanhos' }}
        data-control="font.size"
        value={text}
        selectedOptions={current ? [current] : []}
        onChange={(e) => setText(e.target.value)}
        // o Fluent avisa com valor vazio quando o digitado deixa de bater com uma opção: só vale a escolha
        onOptionSelect={(_e, d) => {
          if (d.optionValue) apply(d.optionValue);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply(text);
        }}
        onBlur={() => setText(current)}
        listbox={{ style: { minWidth: '64px', maxHeight: '360px' } }}
      >
        {FONT_SIZES.map((s) => (
          <Option key={s} value={formatSize(s)} text={formatSize(s)}>
            {formatSize(s)}
          </Option>
        ))}
      </Combobox>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------
// Cores
// ---------------------------------------------------------------------------

/** Cores padrão do Office (linha "Cores Padrão") e tons da linha de cima. */
export const STANDARD_COLORS: readonly [Color, string][] = [
  ['#C00000', 'Vermelho Escuro'],
  ['#FF0000', 'Vermelho'],
  ['#FFC000', 'Laranja'],
  ['#FFFF00', 'Amarelo'],
  ['#92D050', 'Verde Claro'],
  ['#00B050', 'Verde'],
  ['#00B0F0', 'Azul Claro'],
  ['#0070C0', 'Azul'],
  ['#002060', 'Azul Escuro'],
  ['#7030A0', 'Roxo'],
];
const THEME_COLORS: readonly [Color, string][] = [
  ['#FFFFFF', 'Branco'],
  ['#000000', 'Preto'],
  ['#E7E6E6', 'Cinza Claro'],
  ['#44546A', 'Azul Acinzentado'],
  ['#4472C4', 'Azul Ênfase'],
  ['#ED7D31', 'Laranja Ênfase'],
  ['#A5A5A5', 'Cinza'],
  ['#FFC000', 'Ouro'],
  ['#5B9BD5', 'Azul Médio'],
  ['#70AD47', 'Verde Ênfase'],
];
/** Cores do Realce do Office. */
export const HIGHLIGHT_COLORS: readonly [Color, string][] = [
  ['#FFFF00', 'Amarelo'],
  ['#00FF00', 'Verde Brilhante'],
  ['#00FFFF', 'Turquesa'],
  ['#FF00FF', 'Rosa'],
  ['#0000FF', 'Azul'],
  ['#FF0000', 'Vermelho'],
  ['#000080', 'Azul Escuro'],
  ['#008080', 'Azul-petróleo'],
  ['#008000', 'Verde'],
  ['#800080', 'Violeta'],
  ['#800000', 'Vermelho Escuro'],
  ['#808000', 'Amarelo Escuro'],
  ['#808080', 'Cinza 50%'],
  ['#C0C0C0', 'Cinza 25%'],
  ['#000000', 'Preto'],
];

/** Última cor escolhida (a parte principal do botão aplica ela, como no Office). */
const lastColor: Record<'font' | 'highlight', Color> = { font: '#FF0000', highlight: '#FFFF00' };

function ColorSplit({
  env,
  kind,
  label,
  icon,
  sections,
  noneLabel,
}: {
  env: EditorEnv;
  kind: 'font' | 'highlight';
  label: string;
  icon: ReactNode;
  sections: readonly { title: string; colors: readonly [Color, string][] }[];
  noneLabel?: string;
}) {
  const styles = useStyles();
  const { enabled } = useTextState(env);
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState<Color>(lastColor[kind]);
  const more = useRef<HTMLInputElement>(null);
  const apply = (c: Color | null): void => {
    setOpen(false);
    if (c) {
      lastColor[kind] = c;
      setColor(c);
    }
    const change =
      kind === 'font'
        ? ({ kind: 'patch', set: { color: c ?? '#000000' } } as const)
        : c
          ? ({ kind: 'patch', set: { highlight: c } } as const)
          : ({ kind: 'patch', unset: ['highlight'] } as const);
    applyRunChange(env, change, label);
    refocusText(env);
  };
  return (
    <span className={styles.split} data-control={kind === 'font' ? 'font.color' : 'font.highlight'}>
      <Tooltip content={`${label}: ${color}`} relationship="description" withArrow>
        <Button
          {...keepFocus}
          appearance="subtle"
          size="small"
          className={styles.main}
          disabledFocusable={!enabled}
          aria-label={label}
          onClick={() => apply(color)}
        >
          {icon}
          <span className={styles.bar} style={{ backgroundColor: color }} />
        </Button>
      </Tooltip>
      <Popover open={open} onOpenChange={(_e, d) => setOpen(d.open)} positioning="below-start" withArrow>
        <PopoverTrigger disableButtonEnhancement>
          <Button
            {...keepFocus}
            appearance="subtle"
            size="small"
            className={styles.caret}
            disabledFocusable={!enabled}
            aria-label={`${label} — mais opções`}
          >
            ▾
          </Button>
        </PopoverTrigger>
        <PopoverSurface>
          {sections.map((s) => (
            <div key={s.title}>
              <div className={styles.title}>{s.title}</div>
              <div className={styles.palette}>
                {s.colors.map(([c, name]) => (
                  <Tooltip key={`${s.title}${c}`} content={`${name} (${c})`} relationship="label">
                    <Button
                      {...keepFocus}
                      className={styles.swatch}
                      style={{ backgroundColor: c }}
                      onClick={() => apply(c)}
                    />
                  </Tooltip>
                ))}
              </div>
            </div>
          ))}
          <div className={styles.palette}>
            {noneLabel ? (
              <Button
                {...keepFocus}
                className={styles.wide}
                appearance="subtle"
                size="small"
                onClick={() => apply(null)}
              >
                {noneLabel}
              </Button>
            ) : null}
            <Button
              {...keepFocus}
              className={styles.wide}
              appearance="subtle"
              size="small"
              onClick={() => more.current?.click()}
            >
              Mais Cores…
            </Button>
            <input
              ref={more}
              type="color"
              hidden
              value={color.slice(0, 7).toLowerCase()}
              onChange={(e) => apply(e.target.value.toUpperCase() as Color)}
            />
          </div>
        </PopoverSurface>
      </Popover>
    </span>
  );
}

function FontColor({ env }: RibbonControlProps) {
  return (
    <ColorSplit
      env={env}
      kind="font"
      label="Cor da Fonte"
      icon={<FontColorIcon />}
      sections={[
        { title: 'Cores do Tema', colors: THEME_COLORS },
        { title: 'Cores Padrão', colors: STANDARD_COLORS },
      ]}
    />
  );
}

function Highlight({ env }: RibbonControlProps) {
  return (
    <ColorSplit
      env={env}
      kind="highlight"
      label="Cor de Realce do Texto"
      icon={<HighlightIcon />}
      sections={[{ title: 'Realce', colors: HIGHLIGHT_COLORS }]}
      noneLabel="Sem Cor"
    />
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'font.family',
    label: 'Fonte',
    kind: 'combo',
    tip: 'Família autorada e, ao lado, a substituta livre (na web: …).',
    width: 128,
    component: FontFamily,
  },
  { id: 'font.size', label: 'Tamanho da Fonte', kind: 'combo', width: 52, component: FontSize },
  { id: 'font.color', label: 'Cor da Fonte', kind: 'split', icon: FontColorIcon, component: FontColor },
  { id: 'font.highlight', label: 'Cor de Realce do Texto', kind: 'split', icon: HighlightIcon, component: Highlight },
];
