/**
 * Controles ricos do grupo PARÁGRAFO (Página Inicial; dono: E09): Marcadores (botão dividido — a
 * parte principal liga/desliga "•", a seta escolhe o símbolo ou a numeração) e Espaçamento entre
 * Linhas (1,0 / 1,15 / 1,5 / 2,0 / 2,5 / 3,0 — `lineSpacing.pct`, 1,0 = padrão, sai do JSON). Agem
 * nos parágrafos da seleção de texto ou da forma inteira.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import type { Bullet } from '@vnbobo/format';
import { useEditor, type EditorEnv } from '../app/env.tsx';
import { lineSlotRole } from '../doc/slide-view.ts';
import { activeTextSession } from './active.ts';
import { BulletsIcon, LineSpacingIcon } from '../commands-ui/icons.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { applyParagraphChange, LINE_SLOT_PARAGRAPH_TEXT, refocusText } from './format.ts';
import { useTextFormat } from './use-text-format.ts';

const useStyles = makeStyles({
  split: { display: 'inline-flex', alignItems: 'stretch' },
  main: { minWidth: '26px', width: '26px', height: '24px', padding: '0' },
  caret: { minWidth: '12px', width: '12px', height: '24px', padding: '0', fontSize: tokens.fontSizeBase100 },
  menuButton: { minWidth: '36px', height: '24px', padding: '0 2px', fontSize: tokens.fontSizeBase100 },
  glyph: { display: 'inline-block', width: '28px', textAlign: 'center' },
});

const keepFocus = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };

/**
 * Estado do texto (redesenha só quando o que os controles mostram muda — `use-text-format.ts`). Habilitado só com
 * PARÁGRAFOS (um Rótulo de Variável sozinho formata a fonte, não o parágrafo).
 */
const useState2 = (env: EditorEnv) => {
  const view = useTextFormat(env);
  // W19 (REG3-03): desligado porque o texto em edição é a vaga da FALA do layout — a dica diz por quê
  const lineSlot = useEditor((s) => {
    const session = activeTextSession(env.store);
    return !!session && !!lineSlotRole(s.doc, session.slide, session.id);
  });
  return { state: view.state, enabled: view.enabled && view.paragraphs, lineSlot };
};

/** Opções do menu Marcadores (o símbolo do Office e as numerações comuns). */
export const BULLET_OPTIONS: readonly { id: string; label: string; glyph: string; bullet: Bullet | null }[] = [
  { id: 'none', label: 'Nenhum', glyph: '—', bullet: null },
  { id: 'dot', label: 'Marcadores Redondos', glyph: '•', bullet: { type: 'char', char: '•' } },
  { id: 'hollow', label: 'Marcadores Redondos Vazios', glyph: '○', bullet: { type: 'char', char: '○' } },
  { id: 'square', label: 'Marcadores Quadrados', glyph: '■', bullet: { type: 'char', char: '■' } },
  { id: 'diamond', label: 'Marcadores de Losango', glyph: '◆', bullet: { type: 'char', char: '◆' } },
  { id: 'arrow', label: 'Marcadores de Seta', glyph: '➢', bullet: { type: 'char', char: '➢' } },
  { id: 'check', label: 'Marcadores de Seleção', glyph: '✓', bullet: { type: 'char', char: '✓' } },
  { id: 'arabic', label: 'Numeração 1. 2. 3.', glyph: '1.', bullet: { type: 'autoNum', scheme: 'arabicPeriod' } },
  { id: 'alpha', label: 'Numeração a) b) c)', glyph: 'a)', bullet: { type: 'autoNum', scheme: 'alphaLcParenR' } },
  { id: 'roman', label: 'Numeração I. II. III.', glyph: 'I.', bullet: { type: 'autoNum', scheme: 'romanUcPeriod' } },
];

function setBullet(env: EditorEnv, bullet: Bullet | null): void {
  // W18 (avancado-07): com o recuo DESLOCADO padrão (a linha quebrada alinha com o texto, não com o marcador); tirar
  // o marcador tira o recuo padrão que ele pôs. O padrão é `DEFAULT_LIST_HANG_PT` (27 pt desde o fechamento da W18,
  // quando o render passou a desenhar o marcador na margem com recuo negativo)
  applyParagraphChange(
    env,
    bullet ? { set: { bullet }, listIndent: 'hang' } : { unset: ['bullet'], listIndent: 'clear' },
    'Marcadores',
  );
  refocusText(env);
}

function Bullets({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { state, enabled, lineSlot } = useState2(env);
  const on = state?.bullet === 'char' || state?.bullet === 'autoNum';
  return (
    <span className={styles.split} data-control="paragraph.bullets">
      <Tooltip
        content={lineSlot ? LINE_SLOT_PARAGRAPH_TEXT : 'Marcadores: liga/desliga a lista com •'}
        relationship="description"
        withArrow
      >
        <Button
          {...keepFocus}
          appearance={on ? 'secondary' : 'subtle'}
          size="small"
          className={styles.main}
          icon={<BulletsIcon />}
          aria-label="Marcadores"
          aria-pressed={on}
          disabledFocusable={!enabled}
          onClick={() => setBullet(env, on ? null : { type: 'char', char: '•' })}
        />
      </Tooltip>
      <Menu checkedValues={{ bullet: on ? [] : ['none'] }}>
        <MenuTrigger disableButtonEnhancement>
          <Button
            {...keepFocus}
            appearance="subtle"
            size="small"
            className={styles.caret}
            disabledFocusable={!enabled}
            aria-label="Marcadores — mais opções"
          >
            ▾
          </Button>
        </MenuTrigger>
        <MenuPopover>
          <MenuList>
            {BULLET_OPTIONS.map((o) => (
              <MenuItemRadio key={o.id} name="bullet" value={o.id} onClick={() => setBullet(env, o.bullet)}>
                <span className={styles.glyph}>{o.glyph}</span>
                {o.label}
              </MenuItemRadio>
            ))}
          </MenuList>
        </MenuPopover>
      </Menu>
    </span>
  );
}

function setSpacing(env: EditorEnv, pct: number): void {
  applyParagraphChange(
    env,
    pct === 1 ? { unset: ['lineSpacing'] } : { set: { lineSpacing: { pct } } },
    'Espaçamento entre Linhas',
  );
  refocusText(env);
}

/** Espaçamentos do menu (fração da entrelinha simples). */
export const LINE_SPACINGS: readonly number[] = [1, 1.15, 1.5, 2, 2.5, 3];

function LineSpacing({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { state, enabled, lineSlot } = useState2(env);
  const current = state?.lineSpacing ?? null;
  return (
    <Menu checkedValues={{ spacing: current !== null ? [String(current)] : [] }}>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip
          content={lineSlot ? LINE_SLOT_PARAGRAPH_TEXT : 'Espaçamento entre Linhas'}
          relationship="description"
          withArrow
        >
          <Button
            {...keepFocus}
            appearance="subtle"
            size="small"
            className={styles.menuButton}
            icon={<LineSpacingIcon />}
            aria-label="Espaçamento entre Linhas"
            disabledFocusable={!enabled}
            data-control="paragraph.lineSpacing"
          >
            ▾
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {LINE_SPACINGS.map((v) => (
            <MenuItemRadio key={v} name="spacing" value={String(v)} onClick={() => setSpacing(env, v)}>
              {v.toFixed(v === 1.15 ? 2 : 1).replace('.', ',')}
            </MenuItemRadio>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  { id: 'paragraph.bullets', label: 'Marcadores', kind: 'split', icon: BulletsIcon, component: Bullets },
  {
    id: 'paragraph.lineSpacing',
    label: 'Espaçamento entre Linhas',
    kind: 'menu',
    icon: LineSpacingIcon,
    component: LineSpacing,
  },
];
