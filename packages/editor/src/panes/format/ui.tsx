/**
 * Peças de interface do FORMATAR e da MÚSICA (dono: E08): o botão da faixa que abre um painel
 * suspenso (como os "▾" do Office), a paleta de cores do Office ("Cores do Tema", "Cores Padrão",
 * "Mais Cores…", conta-gotas do Edge) e a lista de opções com marca. Clicar na faixa NÃO tira o foco
 * do palco (como no Office).
 */
import {
  Button,
  Input,
  makeStyles,
  mergeClasses,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Textarea,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { CheckmarkRegular } from '@fluentui/react-icons/svg/checkmark';
import { EyedropperRegular } from '@fluentui/react-icons/svg/eyedropper';
import type { Color } from '@vnbobo/format';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { IconComponent } from '../../commands-ui/registry.ts';
import { rgbOf, STANDARD_COLORS, THEME_COLORS } from './model.ts';

export const useFormatStyles = makeStyles({
  large: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    height: '66px',
    minWidth: '48px',
    maxWidth: '80px',
    padding: '2px 4px',
    fontSize: tokens.fontSizeBase200,
    lineHeight: '14px',
    whiteSpace: 'normal',
    textAlign: 'center',
  },
  largeIcon: { fontSize: '28px' },
  small: {
    justifyContent: 'flex-start',
    height: '22px',
    minWidth: 'auto',
    padding: '0 6px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
  },
  iconOnly: { minWidth: '26px', width: '26px', height: '24px', padding: '0' },
  surface: { padding: '6px', maxWidth: '420px' },
  title: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
    padding: '6px 4px 4px',
    backgroundColor: tokens.colorNeutralBackground2,
  },
  palette: { display: 'grid', gridTemplateColumns: 'repeat(10, 18px)', gap: '3px', padding: '4px' },
  swatch: {
    width: '18px',
    height: '18px',
    minWidth: '18px',
    padding: '0',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: '0',
  },
  list: { display: 'flex', flexDirection: 'column', minWidth: '200px' },
  item: {
    justifyContent: 'flex-start',
    fontWeight: tokens.fontWeightRegular,
    fontSize: tokens.fontSizeBase200,
    minHeight: '26px',
    padding: '0 8px',
    gap: '6px',
  },
  check: { width: '16px', display: 'inline-flex', flexShrink: 0 },
  bar: { width: '16px', height: '3px', marginTop: '-2px' },
  sep: { height: '1px', backgroundColor: tokens.colorNeutralStroke2, margin: '4px 0' },
});

/** Clicar na faixa não tira o foco do palco/miniaturas (como no Office). */
export const keepFocus = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };

/**
 * Botão da faixa com um painel suspenso (o "▾" do Office). `content` recebe o "fechar". Grande,
 * pequeno ou só o ícone (faixa encolhida).
 */
export function DropButton({
  id,
  label,
  tip,
  icon: Icon,
  size,
  iconOnly,
  disabled,
  bar,
  content,
}: {
  id: string;
  label: string;
  tip: string;
  icon: IconComponent;
  size: 'large' | 'small';
  iconOnly?: boolean | undefined;
  disabled?: boolean;
  /** Faixa de cor embaixo do ícone (última cor usada). */
  bar?: Color | null;
  content: (close: () => void) => ReactNode;
}) {
  const styles = useFormatStyles();
  const [open, setOpen] = useState(false);
  const compact = !!iconOnly;
  const icon = (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}>
      <Icon {...(size === 'large' && !compact ? { className: styles.largeIcon } : {})} />
      {bar ? <span className={styles.bar} style={{ backgroundColor: rgbOf(bar) }} /> : null}
    </span>
  );
  return (
    <Popover open={open} onOpenChange={(_, d) => setOpen(d.open)} positioning="below-start" withArrow>
      <PopoverTrigger disableButtonEnhancement>
        <Tooltip content={tip} relationship="description" withArrow>
          <Button
            {...keepFocus}
            appearance="subtle"
            size="small"
            className={compact ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            disabledFocusable={!!disabled}
            aria-label={label}
            aria-haspopup="true"
            data-control={id}
            icon={icon}
          >
            {compact ? null : `${label} ▾`}
          </Button>
        </Tooltip>
      </PopoverTrigger>
      <PopoverSurface className={styles.surface} aria-label={label} data-control-popover={id}>
        {open ? content(() => setOpen(false)) : null}
      </PopoverSurface>
    </Popover>
  );
}

/** Título de seção dentro de um painel suspenso. */
export function MenuTitle({ children }: { children: ReactNode }) {
  return <div className={useFormatStyles().title}>{children}</div>;
}

export function MenuSeparator() {
  return <div className={useFormatStyles().sep} role="separator" />;
}

/** Item de lista de um painel suspenso (com marca quando `checked`). */
export function MenuOption({
  checked,
  onClick,
  children,
  disabled,
  testid,
}: {
  checked?: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  testid?: string;
}) {
  const styles = useFormatStyles();
  return (
    <Button
      {...keepFocus}
      appearance="subtle"
      className={styles.item}
      disabled={!!disabled}
      onClick={onClick}
      role="menuitemcheckbox"
      aria-checked={!!checked}
      {...(testid ? { 'data-option': testid } : {})}
    >
      <span className={styles.check}>{checked ? <CheckmarkRegular /> : null}</span>
      {children}
    </Button>
  );
}

/** Conta-gotas do navegador (Edge/Chrome: pega a cor de qualquer ponto da tela). */
interface EyeDropperLike {
  open(): Promise<{ sRGBHex: string }>;
}
const eyeDropperCtor = (): (new () => EyeDropperLike) | null =>
  (globalThis as { EyeDropper?: new () => EyeDropperLike }).EyeDropper ?? null;

/** Pede uma cor da tela pelo conta-gotas (`null` = cancelou ou sem suporte). */
export async function pickScreenColor(): Promise<Color | null> {
  const Ctor = eyeDropperCtor();
  if (!Ctor) return null;
  try {
    const r = await new Ctor().open();
    return r.sRGBHex.toUpperCase();
  } catch {
    return null;
  }
}

/**
 * Paleta do Office: Cores do Tema, Cores Padrão, "Sem …" (opcional), "Mais Cores…" (seletor do
 * sistema) e o Conta-gotas (quando o navegador tem).
 */
export function ColorPalette({
  onPick,
  current,
  noneLabel,
  moreLabel = 'Mais Cores…',
}: {
  onPick: (c: Color | null) => void;
  current?: Color | null;
  noneLabel?: string;
  moreLabel?: string;
}) {
  const styles = useFormatStyles();
  const more = useRef<HTMLInputElement>(null);
  const sections = [
    { title: 'Cores do Tema', colors: THEME_COLORS },
    { title: 'Cores Padrão', colors: STANDARD_COLORS },
  ];
  const cur = current ? rgbOf(current) : null;
  return (
    <div className={styles.list}>
      {sections.map((s) => (
        <div key={s.title}>
          <MenuTitle>{s.title}</MenuTitle>
          <div className={styles.palette}>
            {s.colors.map(([c, name]) => (
              <Button
                key={`${s.title}${c}`}
                {...keepFocus}
                className={styles.swatch}
                style={{
                  backgroundColor: c,
                  ...(cur === c ? { outline: `2px solid ${tokens.colorBrandStroke1}`, outlineOffset: '1px' } : {}),
                }}
                title={`${name} (${c})`}
                aria-label={name}
                data-color={c}
                onClick={() => onPick(c)}
              />
            ))}
          </div>
        </div>
      ))}
      <MenuSeparator />
      {noneLabel ? (
        <MenuOption onClick={() => onPick(null)} testid="none">
          {noneLabel}
        </MenuOption>
      ) : null}
      <MenuOption onClick={() => more.current?.click()} testid="more">
        {moreLabel}
      </MenuOption>
      {eyeDropperCtor() ? (
        <MenuOption
          onClick={() => {
            void pickScreenColor().then((c) => c && onPick(c));
          }}
          testid="eyedropper"
        >
          <EyedropperRegular /> Conta-gotas
        </MenuOption>
      ) : null}
      <input
        ref={more}
        type="color"
        hidden
        value={(cur ?? '#000000').toLowerCase()}
        onChange={(e) => onPick(e.target.value.toUpperCase())}
      />
    </div>
  );
}

/**
 * Campo digitável com o PROTOCOLO DE EDIÇÃO PENDENTE (docs/EDITOR.md §4.7): o texto fica no campo e
 * vira UM comando depois de ~500 ms sem digitar, no Enter, ao sair do campo e em todo
 * `flushPending` (desfazer, trocar de slide, gravar…) — com a coalescência `format:<campo>`. Esc
 * volta ao valor do documento; texto que não é número volta também.
 */
export function PendingInput<T>({
  env,
  label,
  fieldKey,
  shown,
  parse,
  onCommit,
  disabled,
  width = 90,
  multiline = false,
}: {
  env: { store: { getState(): { registerFlush(fn: () => void): () => void } } };
  label: string;
  /** Chave do campo (coalescência e `data-field`). */
  fieldKey: string;
  /** O valor do documento como texto ('' = misto/sem valor). */
  shown: string;
  parse: (text: string) => T | null;
  onCommit: (value: T, coalesceKey: string) => void;
  disabled?: boolean;
  width?: number;
  multiline?: boolean;
}) {
  const [text, setText] = useState(shown);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useEffect(() => {
    if (!dirty.current) setText(shown);
  }, [shown]);
  const commit = (): void => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    const v = parse(textRef.current);
    if (v === null) {
      setText(shownRef.current);
      return;
    }
    onCommit(v, `format:${fieldKey}`);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => env.store.getState().registerFlush(() => commitRef.current()), [env]);
  // desmontar com texto pendente (trocar de guia/seleção) grava o que foi digitado
  useEffect(() => () => commitRef.current(), []);
  const common = {
    'aria-label': label,
    'data-field': fieldKey,
    value: text,
    disabled: !!disabled,
    onChange: (_: unknown, d: { value: string }) => {
      dirty.current = true;
      setText(d.value);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => commitRef.current(), 500);
    },
    onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault(): void }) => {
      if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
        if (multiline) e.preventDefault();
        commit();
      }
      if (e.key === 'Escape') {
        dirty.current = false;
        setText(shownRef.current);
      }
    },
    onBlur: commit,
  };
  return multiline ? (
    <Textarea {...common} resize="vertical" style={{ width: '100%' }} />
  ) : (
    <Input {...common} size="small" style={{ width: `${width}px`, minWidth: `${width}px` }} />
  );
}

/** Número digitado em pt-BR ("1,5", "30 %", "45°") → número; `null` se não for. */
export function parseNumber(text: string, min = -Infinity, max = Infinity): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(%|°|pt)?\s*$/i.exec(text);
  if (!m) return null;
  const v = Number((m[1] as string).replace(',', '.'));
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : null;
}

/** Número para o campo ("1,5"). */
export const numText = (n: number, digits = 2): string =>
  (Math.round(n * 10 ** digits) / 10 ** digits).toLocaleString('pt-BR', { maximumFractionDigits: digits });

/** Caixa de seleção de cor compacta (painel Formatar): o quadrado da cor + a paleta. */
export function ColorField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: Color | null;
  onChange: (c: Color) => void;
  disabled?: boolean;
}) {
  const styles = useFormatStyles();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={(_, d) => setOpen(d.open)} positioning="below-end" withArrow>
      <PopoverTrigger disableButtonEnhancement>
        <Button
          size="small"
          aria-label={label}
          disabled={!!disabled}
          icon={
            <span
              className={mergeClasses(styles.swatch)}
              style={{ display: 'inline-block', backgroundColor: value ? rgbOf(value) : 'transparent' }}
            />
          }
        >
          ▾
        </Button>
      </PopoverTrigger>
      <PopoverSurface className={styles.surface} aria-label={label}>
        <ColorPalette
          current={value}
          onPick={(c) => {
            setOpen(false);
            if (c) onChange(c);
          }}
        />
      </PopoverSurface>
    </Popover>
  );
}
