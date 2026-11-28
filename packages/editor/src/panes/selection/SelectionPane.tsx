/**
 * Painel de Seleção (Exibir › Painel de Seleção, Alt+F10 — docs/EDITOR.md §3.5): os objetos do
 * slide com o de CIMA primeiro (como o PowerPoint), grupos expansíveis, olho = `hidden` (o MESMO
 * campo que o jogo usa), cadeado = `locked`, renomear (duplo clique/F2), arrastar para mudar a
 * ordem de desenho — também para dentro/fora de um grupo SEM mudar a aparência —, Mostrar Tudo /
 * Ocultar Tudo, Avançar/Recuar, filtro por nome, ícones de interação (clique, hover, ☝ recebe o
 * toque, animação, gatilho) e seleção múltipla sincronizada com o palco (Ctrl = alternar, Shift =
 * intervalo, setas). Menu de contexto: `selection.menu.ts`. F5: coluna de herança
 * (`inheritance.ts`) e SELOS DE PAPEL (ponto de extensão `ext.ts`: `roles*.tsx` da V05 — "Fala",
 * "Nome", "Retrato"… na linha, clicáveis se a extensão quiser, e uma faixa opcional abaixo do topo).
 *
 * Toque (notebook com tela de toque, tablet): tocar seleciona; TOQUE LONGO arrasta (o dedo que sai
 * andando rola a lista); com toque como ponteiro principal, linhas e botões de 44 px.
 *
 * Tudo lê o slide VISTO (`viewSlide`) e muda o documento só por comandos (um desfazer por gesto).
 * Desempenho (abrir num slide de 173 objetos): as linhas são DOM simples e memoizadas, SEM hooks —
 * os ícones do Fluent são desenhados UMA vez num "sprite" escondido e cada linha só os referencia
 * (`<use>`), e o arrastar é UM `useDraggable` da lista inteira (delegado pela linha apertada), não
 * um por linha.
 */
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type PointerSensorOptions,
} from '@dnd-kit/core';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { ChevronDownRegular } from '@fluentui/react-icons/svg/chevron-down';
import { ChevronRightRegular } from '@fluentui/react-icons/svg/chevron-right';
import { CursorClickRegular } from '@fluentui/react-icons/svg/cursor-click';
import { CursorHoverRegular } from '@fluentui/react-icons/svg/cursor-hover';
import { EyeOffRegular } from '@fluentui/react-icons/svg/eye-off';
import { EyeRegular } from '@fluentui/react-icons/svg/eye';
import { FilterRegular } from '@fluentui/react-icons/svg/filter';
import { FlashRegular } from '@fluentui/react-icons/svg/flash';
import { LinkMultipleRegular } from '@fluentui/react-icons/svg/link-multiple';
import { LockClosedRegular } from '@fluentui/react-icons/svg/lock-closed';
import { LockOpenRegular } from '@fluentui/react-icons/svg/lock-open';
import { SparkleRegular } from '@fluentui/react-icons/svg/sparkle';
import { TapSingleRegular } from '@fluentui/react-icons/svg/tap-single';
import type { ObjectId, SceneObject, SlideId } from '@vnbobo/format';
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../../app/env.tsx';
import {
  deleteSelected,
  setAllHidden,
  startRename,
  toggleHidden,
  toggleLocked,
} from '../../commands-ui/selection.commands.ts';
import { renameObject, reorderObjects, reparentObjects } from '../../doc/commands/objects.ts';
import { placeOf } from '../../doc/model.ts';
import { viewSlide } from '../../doc/slide-view.ts';
import { inheritanceTip, objectInheritance, type ObjectInheritance } from './inheritance.ts';
import { morphLinks, morphPairsChange, type MorphLink } from './morph.ts';
import {
  clickSelection,
  dropsInside,
  dropTarget,
  matchesFilter,
  moveBlock,
  moveBlockText,
  paneTree,
  planMove,
  revealRow,
  stepRow,
  visibleRows,
  type DropSide,
  type MoveBlock,
  type MovePlan,
  type PaneRow,
} from './model.ts';
import { collectSelectionRoles, roleBadges, type RoleBadgeView, type SelectionRolesDef } from './ext.ts';
import { selectionPaneView, setSelectionPaneView } from './view.ts';

/** Papéis contribuídos (F5: `roles*.tsx`, da V05 — ausentes = nada muda). */
export const SELECTION_PANE_ROLES: readonly SelectionRolesDef[] = collectSelectionRoles(
  import.meta.glob('./roles*.tsx', { eager: true }),
);

/** Altura FIXA de uma linha (px): o arrastar calcula a linha sob o ponteiro por ela. */
export const ROW_HEIGHT = 26;
/**
 * Altura da linha numa tela de TOQUE como ponteiro principal (`pointer: coarse` — tablet, celular de
 * teste): alvos de toque ≥ 44 px (CLAUDE.md). O editor é de PC (DECISOES #6); num notebook com tela de
 * toque o ponteiro principal é o mouse/touchpad (26 px), e o dedo arrasta com toque longo.
 */
export const ROW_HEIGHT_TOUCH = 44;
const COARSE = '@media (pointer: coarse)';
/** A tela usa toque como ponteiro principal? */
function coarsePointer(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
  } catch {
    return false;
  }
}
/** Altura das linhas nesta tela (a do CSS: 26 px, ou 44 px com toque como ponteiro principal). */
export function rowHeight(): number {
  return coarsePointer() ? ROW_HEIGHT_TOUCH : ROW_HEIGHT;
}
/**
 * Toque: o arrasto começa com o dedo PARADO por este tempo na linha (toque longo); mexer antes disso
 * rola a lista, como em qualquer lista de toque.
 */
export const TOUCH_DRAG_DELAY_MS = 250;
/** Quanto o dedo pode tremer (px) durante o toque longo sem virar rolagem. */
const TOUCH_TOLERANCE = 8;
/** Recuo por nível de grupo (px). */
const INDENT = 14;
/**
 * Teto de linhas desenhadas no 1º quadro de uma lista nova (abrir o painel, trocar de slide) — o
 * resto entra no quadro seguinte, como transição de baixa prioridade. Num slide de 173 objetos,
 * abrir não espera as ~2.000 peças de DOM das linhas que nem aparecem.
 */
export const FIRST_PAINT_ROWS = 60;

/**
 * Linhas do 1º quadro: as que cabem na ALTURA DA JANELA (o painel nunca é mais alto que ela) + 4,
 * entre 24 e `FIRST_PAINT_ROWS`. Medido no Edge (EDITOR §6): o 1º quadro de 60 linhas custava
 * ~20 ms a mais que o de um slide leve.
 */
function firstPaintRows(): number {
  const h = typeof window === 'undefined' ? 0 : window.innerHeight || 0;
  return Math.max(24, Math.min(FIRST_PAINT_ROWS, Math.ceil(h / rowHeight()) + 4));
}
/** Distância que o ponteiro anda antes de virar arrasto (o clique continua sendo clique). */
const DRAG_DISTANCE = 4;

/**
 * O `PointerSensor` do dnd-kit só para MOUSE e caneta. O dedo fica com o `TouchSensor` (toque longo):
 * com o ponteiro, o navegador toma o gesto do dedo para rolar e o arrasto era cancelado.
 */
class MousePointerSensor extends PointerSensor {
  static override activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent: e }: ReactPointerEvent, { onActivation }: PointerSensorOptions): boolean => {
        if (!e.isPrimary || e.button !== 0 || e.pointerType === 'touch') return false;
        onActivation?.({ event: e });
        return true;
      },
    },
  ];
}

/** Altura (y da tela) do ponteiro ou do 1º dedo de um evento. */
function eventY(e: Event | null | undefined): number {
  if (!e) return 0;
  const touches = (e as TouchEvent).touches ?? (e as TouchEvent).changedTouches;
  if (touches && touches.length) return touches[0]?.clientY ?? 0;
  return (e as PointerEvent).clientY ?? 0;
}
/** Altura do topo fixo do painel (botões + filtro): rolar até uma linha não a deixa por baixo dele. */
const HEAD_MARGIN = 72;
/** O mesmo com toque como ponteiro principal (botões e filtro de 44 px). */
const HEAD_MARGIN_TOUCH = 112;

/** O elemento que rola a lista (o corpo do painel de tarefas), ou `null` se nada rola. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Faixa da tela onde uma linha aparece INTEIRA (entre o topo fixo do painel e o pé da área que rola),
 * ou `null` se nada rola (lista curta: `scrollIntoView` com `nearest` não mexe em nada).
 */
function listViewport(list: HTMLElement, root: HTMLElement | null): { top: number; bottom: number } | null {
  const box = scrollParent(list);
  if (!box) return null;
  const c = box.getBoundingClientRect();
  const head = root?.querySelector<HTMLElement>('[data-pane-head]')?.getBoundingClientRect();
  return { top: Math.max(c.top, head ? head.bottom : c.top), bottom: c.bottom };
}

const KIND_LABEL: Record<SceneObject['kind'], string> = {
  shape: 'forma',
  image: 'imagem',
  group: 'grupo',
  media: 'mídia',
  control: 'controle',
  hotspot: 'área de toque',
};

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', minHeight: '100%' },
  head: {
    position: 'sticky',
    top: 0,
    zIndex: 2,
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '6px 8px',
    backgroundColor: '#FFFFFF',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  toolbar: { display: 'flex', alignItems: 'center', gap: '2px' },
  spacer: { flexGrow: 1 },
  // botões e filtro do topo em HTML simples com o visual "subtle small" do Fluent: montar 4 `Button` e
  // um `Input` do Fluent pesava na abertura do painel (EDITOR §6) e re-renderizava a cada seleção
  headBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '24px',
    minWidth: '24px',
    padding: '0 8px',
    border: 'none',
    borderRadius: tokens.borderRadiusMedium,
    background: 'none',
    color: tokens.colorNeutralForeground1,
    fontFamily: 'inherit',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    cursor: 'pointer',
    outline: 'none',
    ':hover:enabled': { backgroundColor: tokens.colorSubtleBackgroundHover },
    ':active:enabled': { backgroundColor: tokens.colorSubtleBackgroundPressed },
    ':disabled': { color: tokens.colorNeutralForegroundDisabled, cursor: 'default' },
    ':focus-visible': { boxShadow: `inset 0 0 0 2px ${tokens.colorStrokeFocus2}` },
    [COARSE]: { height: '44px', minWidth: '44px' },
  },
  headBtnIcon: { padding: '0 4px' },
  headIcon: { width: '16px', height: '16px', flexShrink: 0 },
  filter: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    height: '26px',
    boxSizing: 'border-box',
    padding: '0 8px',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground3,
    ':focus-within': { boxShadow: `inset 0 -2px 0 ${tokens.colorCompoundBrandStroke}` },
    [COARSE]: { height: '44px' },
  },
  filterInput: {
    flexGrow: 1,
    minWidth: 0,
    height: '100%',
    padding: 0,
    border: 'none',
    outline: 'none',
    background: 'none',
    color: tokens.colorNeutralForeground1,
    fontFamily: 'inherit',
    fontSize: tokens.fontSizeBase200,
  },
  body: { position: 'relative', flexGrow: 1, paddingBottom: '8px' },
  list: { listStyle: 'none', margin: 0, padding: 0, outline: 'none' },
  item: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    height: `${ROW_HEIGHT}px`,
    boxSizing: 'border-box',
    paddingRight: '4px',
    cursor: 'default',
    fontSize: tokens.fontSizeBase200,
    userSelect: 'none',
    outline: 'none',
    // linhas fora da área visível não são diagramadas nem pintadas (abrir com 173 objetos: o custo
    // era o LAYOUT forçado da lista inteira — medido no Edge, EDITOR §6)
    contentVisibility: 'auto',
    containIntrinsicSize: `auto ${ROW_HEIGHT}px`,
    scrollMarginTop: `${HEAD_MARGIN}px`,
    // toque: rolar a lista com o dedo continua (pan); o toque longo vira arrasto (TouchSensor) e o
    // duplo toque não dá zoom na página
    touchAction: 'manipulation',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    ':focus-visible': { boxShadow: `inset 0 0 0 1px ${tokens.colorStrokeFocus2}` },
    [COARSE]: {
      height: `${ROW_HEIGHT_TOUCH}px`,
      containIntrinsicSize: `auto ${ROW_HEIGHT_TOUCH}px`,
      scrollMarginTop: `${HEAD_MARGIN_TOUCH}px`,
    },
  },
  selected: {
    backgroundColor: tokens.colorBrandBackground2,
    ':hover': { backgroundColor: tokens.colorBrandBackground2Hover },
  },
  dragging: { opacity: 0.45 },
  twist: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '16px',
    height: '16px',
    flexShrink: 0,
    padding: 0,
    border: 'none',
    background: 'none',
    color: tokens.colorNeutralForeground3,
    cursor: 'pointer',
    [COARSE]: { width: '44px', height: '44px' },
  },
  name: { flexGrow: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  unnamed: { fontStyle: 'italic', color: tokens.colorNeutralForeground3 },
  dim: { color: tokens.colorNeutralForeground4 },
  match: { fontWeight: tokens.fontWeightSemibold },
  icons: { display: 'inline-flex', alignItems: 'center', gap: '1px', color: tokens.colorNeutralForeground3 },
  icon: { width: '14px', height: '14px', flexShrink: 0 },
  glyph: { width: '16px', height: '16px', flexShrink: 0 },
  ui: { color: tokens.colorBrandForeground1 },
  btn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '22px',
    height: '22px',
    flexShrink: 0,
    padding: 0,
    border: 'none',
    borderRadius: tokens.borderRadiusSmall,
    background: 'none',
    color: tokens.colorNeutralForeground2,
    cursor: 'pointer',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Pressed },
    [COARSE]: { width: '44px', height: '44px' },
  },
  off: { color: tokens.colorNeutralForeground4 },
  rename: {
    flexGrow: 1,
    minWidth: 0,
    height: '20px',
    fontSize: tokens.fontSizeBase200,
    fontFamily: 'inherit',
    padding: '0 4px',
    [COARSE]: { height: '36px' },
    border: `1px solid ${tokens.colorBrandStroke1}`,
    outline: 'none',
  },
  endZone: { height: `${ROW_HEIGHT}px`, [COARSE]: { height: `${ROW_HEIGHT_TOUCH}px` } },
  line: {
    position: 'absolute',
    right: '4px',
    height: '2px',
    marginTop: '-1px',
    backgroundColor: tokens.colorBrandBackground,
    pointerEvents: 'none',
    '::before': {
      content: '""',
      position: 'absolute',
      left: '-4px',
      top: '-3px',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      border: `2px solid ${tokens.colorBrandBackground}`,
      backgroundColor: '#FFFFFF',
      boxSizing: 'border-box',
    },
  },
  // soltar impossível (um grupo dentro dele mesmo): linha TRACEJADA cinza, sem a bolinha — a cor
  // da marca (#C43E1C) é vermelha e não serviria para diferenciar
  lineInvalid: {
    backgroundColor: 'transparent',
    borderTopWidth: '2px',
    borderTopStyle: 'dashed',
    borderTopColor: tokens.colorNeutralStroke1,
    height: 0,
    '::before': { display: 'none' },
  },
  ghostInvalid: { border: `1px solid ${tokens.colorNeutralStroke1}`, color: tokens.colorNeutralForeground3 },
  ghost: {
    display: 'inline-flex',
    alignItems: 'center',
    height: `${ROW_HEIGHT - 4}px`,
    padding: '0 8px',
    fontSize: tokens.fontSizeBase200,
    backgroundColor: '#FFFFFF',
    border: `1px solid ${tokens.colorBrandStroke1}`,
    boxShadow: tokens.shadow8,
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
  },
  empty: { padding: '12px', color: tokens.colorNeutralForeground3 },
  // selo de PAPEL (F5, `ext.ts`): pílula curta entre o nome e os ícones
  roles: { display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0 },
  role: {
    display: 'inline-flex',
    alignItems: 'center',
    height: '16px',
    padding: '0 6px',
    borderRadius: '8px',
    fontSize: tokens.fontSizeBase100,
    lineHeight: '16px',
    whiteSpace: 'nowrap',
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground2,
  },
  roleBrand: { backgroundColor: tokens.colorBrandBackground2, color: tokens.colorBrandForeground1 },
  roleWarning: { backgroundColor: tokens.colorStatusWarningBackground1, color: tokens.colorStatusWarningForeground1 },
  roleBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    padding: 0,
    border: 'none',
    background: 'none',
    cursor: 'pointer',
    ':focus-visible': { boxShadow: `inset 0 0 0 1px ${tokens.colorStrokeFocus2}` },
    [COARSE]: { minWidth: '44px', minHeight: '44px' },
  },
});

type Styles = ReturnType<typeof useStyles>;

/** Rótulo de um slide para a dica de herança (F5): "slide 12" (posição no capítulo dele). */
function slideLabel(env: EditorEnv, id: SlideId): string {
  const doc = env.store.getState().doc;
  const place = doc ? placeOf(doc.project, id) : null;
  if (!doc || !place) return `slide ${id}`;
  const chapter = doc.project.chapters[place.ci];
  const all = chapter?.sections.flatMap((s) => s.slides) ?? [];
  return `slide ${all.indexOf(id) + 1}`;
}

// ---------------------------------------------------------------------------
// Ícones: desenhados uma vez (sprite) e referenciados por linha
// ---------------------------------------------------------------------------

const SPRITE = 'nv-selpane-';

/** Os ícones do Fluent (átomos) do painel, cada um uma vez, num `<svg>` escondido. */
const SPRITE_ICONS = {
  arrowDown: ArrowDownRegular,
  arrowUp: ArrowUpRegular,
  filter: FilterRegular,
  chevronDown: ChevronDownRegular,
  chevronRight: ChevronRightRegular,
  click: CursorClickRegular,
  hover: CursorHoverRegular,
  eye: EyeRegular,
  eyeOff: EyeOffRegular,
  trigger: FlashRegular,
  inherit: LinkMultipleRegular,
  lock: LockClosedRegular,
  unlock: LockOpenRegular,
  animated: SparkleRegular,
  tap: TapSingleRegular,
} as const;
type GlyphName = keyof typeof SPRITE_ICONS;

/** Sem props e memoizado: desenhado uma vez por montagem do painel. */
const PaneSprite = memo(function PaneSprite(): ReactNode {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', overflow: 'hidden' }}>
      <defs>
        {Object.entries(SPRITE_ICONS).map(([name, Icon]) => (
          <Icon key={name} id={`${SPRITE}${name}`} />
        ))}
      </defs>
    </svg>
  );
});

/** Um ícone do sprite (2 nós de DOM, sem componente do Fluent por linha). */
function Glyph({ name, className }: { name: GlyphName; className: string }) {
  return (
    <svg className={className} aria-hidden="true" focusable="false">
      <use href={`#${SPRITE}${name}`} width="100%" height="100%" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Uma linha
// ---------------------------------------------------------------------------

interface RowProps {
  row: PaneRow;
  styles: Styles;
  selected: boolean;
  focusable: boolean;
  expanded: boolean | null;
  renaming: boolean;
  dragging: boolean;
  highlight: boolean;
  inherit: ObjectInheritance | null;
  inheritTip: string;
  /** Selos de papel (F5, `roles*.tsx`); `null` = nenhum. */
  roles: readonly RoleBadgeView[] | null;
  handlers: RowHandlers;
}

interface RowHandlers {
  click(id: ObjectId, e: ReactMouseEvent): void;
  doubleClick(id: ObjectId): void;
  contextMenu(id: ObjectId, e: ReactMouseEvent): void;
  toggleExpanded(id: ObjectId): void;
  toggleHidden(id: ObjectId): void;
  toggleLocked(id: ObjectId): void;
  commitRename(id: ObjectId, name: string): void;
  endRename(): void;
  /** Clique no selo de papel da extensão `def` (F5). */
  activateRole(def: string, id: ObjectId): void;
}

/** Selos de papel da linha (F5): pílula; com `activate`, um botão (44 px com toque). */
function RoleBadges({
  id,
  roles,
  styles,
  handlers,
}: {
  id: ObjectId;
  roles: readonly RoleBadgeView[];
  styles: Styles;
  handlers: RowHandlers;
}) {
  return (
    <span className={styles.roles} data-testid="role-badges">
      {roles.map((r) => {
        const pill = (
          <span
            className={mergeClasses(
              styles.role,
              r.tone === 'brand' && styles.roleBrand,
              r.tone === 'warning' && styles.roleWarning,
            )}
          >
            {r.label}
          </span>
        );
        return r.clickable ? (
          <button
            key={`${r.def}:${r.label}`}
            type="button"
            tabIndex={-1}
            className={styles.roleBtn}
            title={r.tip}
            aria-label={`Papel: ${r.label}`}
            data-role-badge={r.def}
            onClick={(e) => {
              e.stopPropagation();
              handlers.activateRole(r.def, id);
            }}
          >
            {pill}
          </button>
        ) : (
          <span
            key={`${r.def}:${r.label}`}
            role="img"
            aria-label={`Papel: ${r.label}`}
            title={r.tip}
            data-role-badge={r.def}
          >
            {pill}
          </span>
        );
      })}
    </span>
  );
}

function InteractionIcons({ row, styles }: { row: PaneRow; styles: Styles }) {
  const f = row.flags;
  if (!f.click && !f.hover && !f.ui && !f.animated && !f.trigger) return null;
  return (
    <span className={styles.icons} data-testid="interaction-icons">
      {f.ui ? (
        <span role="img" aria-label="Recebe o toque" title="Recebe o toque (mesmo com 'Ao tocar em qualquer lugar')">
          <Glyph name="tap" className={mergeClasses(styles.icon, styles.ui)} />
        </span>
      ) : null}
      {f.click ? (
        <span role="img" aria-label="Ação ao clicar" title="Ação ao clicar/tocar">
          <Glyph name="click" className={styles.icon} />
        </span>
      ) : null}
      {f.hover ? (
        <span role="img" aria-label="Ação ao passar o mouse" title="Ação ao passar o mouse/arrastar o dedo">
          <Glyph name="hover" className={styles.icon} />
        </span>
      ) : null}
      {f.trigger ? (
        <span role="img" aria-label="Gatilho de animação" title="Gatilho: tocar nele dispara animações">
          <Glyph name="trigger" className={styles.icon} />
        </span>
      ) : null}
      {f.animated ? (
        <span role="img" aria-label="Animado" title="Tem animação (Painel de Animação)">
          <Glyph name="animated" className={styles.icon} />
        </span>
      ) : null}
    </span>
  );
}

function RenameBox({
  id,
  initial,
  styles,
  handlers,
}: {
  id: ObjectId;
  initial: string;
  styles: Styles;
  handlers: RowHandlers;
}) {
  const env = useEditorEnv();
  const [value, setValue] = useState(initial);
  const valueRef = useRef(initial);
  const done = useRef(false);
  const input = useRef<HTMLInputElement | null>(null);
  const mountedAt = useRef(performance.now());
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  // edição pendente (docs/EDITOR.md §4.7): Ctrl+Z, gravar, trocar de slide… gravam o nome digitado E
  // fecham o campo — senão o Desfazer (que descarrega antes de desfazer) desfaria o nome gravado e o
  // campo, ainda aberto com o texto, o gravaria de novo ao perder o foco (o refazer se perdia)
  useEffect(() => {
    const unregister = env.store.getState().registerFlush(() => {
      if (done.current) return;
      done.current = true;
      handlers.commitRename(id, valueRef.current);
      handlers.endRename();
    });
    return unregister;
  }, [env.store, handlers, id]);
  const finish = (commit: boolean): void => {
    if (done.current) return;
    if (commit) handlers.commitRename(id, valueRef.current);
    done.current = true;
    handlers.endRename();
  };
  return (
    <input
      ref={input}
      className={styles.rename}
      aria-label="Nome do objeto"
      value={value}
      onChange={(e) => {
        valueRef.current = e.target.value;
        setValue(e.target.value);
      }}
      onKeyDown={(e) => {
        // só Enter e Esc são do campo; as outras teclas seguem para a janela: os atalhos do editor
        // tratam o campo de texto (só os globais agem: Salvar, Localizar…) e SEGURAM as do navegador
        // (Ctrl+R, Ctrl+P, Alt+←… — EDITOR §3.6); a lista ignora teclas vindas de um campo
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      onBlur={(e) => {
        // o menu de contexto ("Renomear") devolve o foco à linha logo depois de fechar: nesse instante
        // o campo retoma o foco (depois, clicar fora — inclusive na própria linha — grava)
        const to = e.relatedTarget as HTMLElement | null;
        if (to && performance.now() - mountedAt.current < 400 && e.currentTarget.closest('li')?.contains(to)) {
          requestAnimationFrame(() => input.current?.focus());
          return;
        }
        finish(true);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
}

const Row = memo(function Row(props: RowProps) {
  const { row, styles, handlers } = props;
  const o = row.object;
  const hidden = o.hidden === true;
  const locked = o.locked === true;
  const dim = hidden || row.hiddenByAncestor;
  const name = o.name || '(sem nome)';
  return (
    <li
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={props.selected}
      {...(props.expanded !== null ? { 'aria-expanded': props.expanded } : {})}
      aria-label={name}
      tabIndex={props.focusable ? 0 : -1}
      data-object={row.id}
      className={mergeClasses(styles.item, props.selected && styles.selected, props.dragging && styles.dragging)}
      style={{ paddingLeft: 4 + row.depth * INDENT }}
      title={`${name} — ${KIND_LABEL[o.kind]}${locked ? ' (bloqueado)' : ''}`}
      onClick={(e) => handlers.click(row.id, e)}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        handlers.doubleClick(row.id);
      }}
      onContextMenu={(e) => handlers.contextMenu(row.id, e)}
    >
      {props.expanded !== null ? (
        <button
          type="button"
          tabIndex={-1}
          className={styles.twist}
          aria-label={props.expanded ? `Recolher ${name}` : `Expandir ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            handlers.toggleExpanded(row.id);
          }}
        >
          <Glyph name={props.expanded ? 'chevronDown' : 'chevronRight'} className={styles.icon} />
        </button>
      ) : (
        <i className={styles.twist} aria-hidden="true" />
      )}
      {props.renaming ? (
        <RenameBox id={row.id} initial={o.name} styles={styles} handlers={handlers} />
      ) : (
        <span
          className={mergeClasses(
            styles.name,
            !o.name && styles.unnamed,
            dim && styles.dim,
            props.highlight && styles.match,
          )}
        >
          {name}
        </span>
      )}
      {props.inherit ? (
        <span role="img" aria-label="Herdado" title={props.inheritTip}>
          <Glyph name="inherit" className={styles.icon} />
        </span>
      ) : null}
      {props.roles ? <RoleBadges id={row.id} roles={props.roles} styles={styles} handlers={handlers} /> : null}
      <InteractionIcons row={row} styles={styles} />
      <button
        type="button"
        tabIndex={-1}
        className={mergeClasses(styles.btn, !locked && styles.off)}
        aria-label={locked ? `Desbloquear ${name}` : `Bloquear ${name}`}
        aria-pressed={locked}
        title={locked ? 'Bloqueado: não se move no palco (clique para desbloquear)' : 'Bloquear (não se move no palco)'}
        onClick={(e) => {
          e.stopPropagation();
          handlers.toggleLocked(row.id);
        }}
      >
        <Glyph name={locked ? 'lock' : 'unlock'} className={styles.glyph} />
      </button>
      <button
        type="button"
        tabIndex={-1}
        className={mergeClasses(styles.btn, row.hiddenByAncestor && styles.off)}
        aria-label={hidden ? `Mostrar ${name}` : `Ocultar ${name}`}
        aria-pressed={hidden}
        title={hidden ? 'Oculto: começa invisível no jogo (clique para mostrar)' : 'Visível (clique para ocultar)'}
        onClick={(e) => {
          e.stopPropagation();
          handlers.toggleHidden(row.id);
        }}
      >
        <Glyph name={hidden ? 'eyeOff' : 'eye'} className={styles.glyph} />
      </button>
    </li>
  );
});

// ---------------------------------------------------------------------------
// Topo do painel: Mostrar Tudo / Ocultar Tudo, Avançar / Recuar, filtro
// ---------------------------------------------------------------------------

interface HeaderActions {
  showAll(): void;
  hideAll(): void;
  forward(): void;
  backward(): void;
  setFilter(text: string): void;
}

/** Memoizado: só redesenha quando um "pode" ou o filtro muda (não a cada clique de seleção). */
const PaneHeader = memo(function PaneHeader(props: {
  styles: Styles;
  canShowAll: boolean;
  canHideAll: boolean;
  canMove: boolean;
  filter: string;
  actions: HeaderActions;
}) {
  const { styles, actions } = props;
  return (
    <div className={styles.head} data-pane-head="">
      <div className={styles.toolbar} role="toolbar" aria-label="Painel de Seleção">
        <button type="button" className={styles.headBtn} disabled={!props.canShowAll} onClick={actions.showAll}>
          Mostrar Tudo
        </button>
        <button type="button" className={styles.headBtn} disabled={!props.canHideAll} onClick={actions.hideAll}>
          Ocultar Tudo
        </button>
        <span className={styles.spacer} />
        <button
          type="button"
          className={mergeClasses(styles.headBtn, styles.headBtnIcon)}
          aria-label="Avançar"
          title="Avançar: um nível para a frente (por cima do de cima)"
          disabled={!props.canMove}
          onClick={actions.forward}
        >
          <Glyph name="arrowUp" className={styles.headIcon} />
        </button>
        <button
          type="button"
          className={mergeClasses(styles.headBtn, styles.headBtnIcon)}
          aria-label="Recuar"
          title="Recuar: um nível para trás (por baixo do de baixo)"
          disabled={!props.canMove}
          onClick={actions.backward}
        >
          <Glyph name="arrowDown" className={styles.headIcon} />
        </button>
      </div>
      <label className={styles.filter}>
        <Glyph name="filter" className={styles.headIcon} />
        <input
          className={styles.filterInput}
          type="search"
          placeholder="Filtrar por nome"
          aria-label="Filtrar objetos por nome"
          value={props.filter}
          onChange={(e) => actions.setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && props.filter) {
              e.preventDefault();
              e.stopPropagation();
              actions.setFilter('');
            }
          }}
        />
      </label>
    </div>
  );
});

// ---------------------------------------------------------------------------
// A lista: UM arrastável (dnd-kit), ativado pela linha apertada
// ---------------------------------------------------------------------------

/** ID do arrastável da lista (a linha de verdade vai em `pressed`). */
const DRAG_ID = 'selection-pane-rows';

function DragList(props: {
  listRef: { current: HTMLUListElement | null };
  pressed: { current: ObjectId | null };
  disabled: boolean;
  className: string;
  onKeyDown(e: ReactKeyboardEvent<HTMLUListElement>): void;
  children: ReactNode;
}) {
  const { setNodeRef, listeners } = useDraggable({ id: DRAG_ID, disabled: props.disabled });
  /** Delegação: a linha apertada vira o nó que o dnd-kit mede (onde a sombra nasce). */
  const delegate = (e: ReactPointerEvent<HTMLUListElement> | ReactTouchEvent<HTMLUListElement>, name: string): void => {
    const t = e.target as HTMLElement;
    // o arrasto não começa num botão (olho, cadeado, seta do grupo) nem no campo de renomear
    if (t.closest('button, input')) return;
    const li = t.closest<HTMLElement>('li[data-object]');
    if (!li) return;
    props.pressed.current = li.dataset['object'] ?? null;
    setNodeRef(li);
    listeners?.[name]?.(e);
  };
  // mouse/caneta: `PointerSensor` (4 px); dedo: `TouchSensor` (toque longo)
  const onPointerDown = (e: ReactPointerEvent<HTMLUListElement>): void => delegate(e, 'onPointerDown');
  const onTouchStart = (e: ReactTouchEvent<HTMLUListElement>): void => delegate(e, 'onTouchStart');
  return (
    <ul
      ref={(el) => {
        props.listRef.current = el;
      }}
      className={props.className}
      role="tree"
      aria-label="Objetos do slide"
      aria-multiselectable="true"
      data-testid="selection-pane"
      onKeyDown={props.onKeyDown}
      onPointerDown={onPointerDown}
      onTouchStart={onTouchStart}
    >
      {props.children}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// O painel
// ---------------------------------------------------------------------------

interface DragState {
  ids: readonly ObjectId[];
  label: string;
  /** Altura das linhas nesta tela (26 px; 44 px com toque como ponteiro principal). */
  rowH: number;
  /** Vizinhos com Transformar (`morphLinks`), lidos na 1ª vez que o soltar troca de pai. */
  links: readonly MorphLink[] | null;
}

interface Indicator {
  top: number;
  depth: number;
  /** `null` = soltar aqui não muda nada (a linha aparece, mas nada acontece). */
  plan: MovePlan | null;
  /**
   * Recusado: um grupo dentro de si mesmo, ou entrar/sair de um grupo que passa algo aos de dentro
   * no jogo (`block`) — linha tracejada cinza, cursor "proibido" e o motivo na sombra.
   */
  invalid: boolean;
  block: MoveBlock | null;
}

export function SelectionPane({
  roles = SELECTION_PANE_ROLES,
}: {
  /** Papéis contribuídos (testes); padrão: os recolhidos (`roles*.tsx`). */
  roles?: readonly SelectionRolesDef[];
} = {}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const slide = useEditor((s) => viewSlide(s.doc, s.selection.slide));
  const project = useEditor((s) => (roles.length ? (s.doc?.project ?? null) : null));
  const selected = useEditor((s) => s.selection.objects);
  const pane = useEditor((s) => selectionPaneView(s.view));
  const collapsed = useMemo(() => new Set(pane.collapsed), [pane.collapsed]);
  const tree = useMemo(() => (slide ? paneTree(slide) : null), [slide]);
  const filter = pane.filter;
  const rows = useMemo(() => (tree ? visibleRows(tree, { collapsed, filter }) : []), [tree, collapsed, filter]);
  // desenho progressivo: a lista de um slide NOVO começa pelas primeiras linhas (e as selecionadas)
  const [paint, setPaint] = useState<{ slide: SlideId | null; all: boolean }>({ slide: null, all: false });
  const fullPaint = paint.all && paint.slide === (slide?.id ?? null);
  const lastSelectedRow = useMemo(() => {
    let at = -1;
    if (!fullPaint)
      for (const id of selected)
        at = Math.max(
          at,
          rows.findIndex((r) => r.id === id),
        );
    return at;
  }, [fullPaint, selected, rows]);
  const painted = fullPaint ? rows.length : Math.max(firstPaintRows(), lastSelectedRow + 20);
  useEffect(() => {
    if (fullPaint || !slide) return;
    if (rows.length <= painted) {
      setPaint({ slide: slide.id, all: true });
      return;
    }
    const h = requestAnimationFrame(() => startTransition(() => setPaint({ slide: slide.id, all: true })));
    return () => cancelAnimationFrame(h);
  }, [fullPaint, slide, rows.length, painted]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const listRef = useRef<HTMLUListElement | null>(null);
  const anchor = useRef<ObjectId | null>(null);
  const [focusId, setFocusId] = useState<ObjectId | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [indicator, setIndicator] = useState<Indicator | null>(null);
  const suppressClick = useRef(false);
  const dragRef = useRef<DragState | null>(null);

  // estado atual para os manipuladores estáveis (as linhas são memoizadas)
  const live = useRef({ tree, rows, slide, collapsed });
  live.current = { tree, rows, slide, collapsed };

  // papéis (F5, `roles*.tsx`): UMA conta por (projeto, slide visto); sem extensão, nada
  const rolesCtx = useMemo(() => {
    const doc = env.store.getState().doc;
    return roles.length && doc && project && slide ? { doc, project, slideId: slide.id, slide } : null;
  }, [env.store, roles, project, slide]);
  const badges = useMemo(() => (rolesCtx ? roleBadges(roles, rolesCtx) : null), [roles, rolesCtx]);
  const rolesLive = useRef(roles);
  rolesLive.current = roles;

  // herança (F5): na F4 sempre vazio
  const inherit = useMemo(() => {
    const out = new Map<ObjectId, ObjectInheritance>();
    const doc = env.store.getState().doc;
    if (!doc || !slide || !tree) return out;
    for (const r of tree.rows) {
      const i = objectInheritance(doc, slide.id, r.id);
      if (i) out.set(r.id, i);
    }
    return out;
  }, [env.store, slide, tree]);

  // vizinhos com Transformar do slide visto, calculados com a página OCIOSA (o 1º índice de links que
  // entram no slide custa ~30 ms frio no SUB): o arrastar só lê o resultado memoizado
  useEffect(() => {
    if (!slide) return;
    const id = slide.id;
    const warm = (): void => {
      const doc = env.store.getState().doc;
      if (doc && doc.slides[id]) morphLinks(doc, id);
    };
    if (typeof requestIdleCallback === 'function') {
      const h = requestIdleCallback(warm, { timeout: 2000 });
      return () => cancelIdleCallback(h);
    }
    const t = setTimeout(warm, 300);
    return () => clearTimeout(t);
  }, [env.store, slide]);

  // renomear termina ao trocar de slide
  const slideId = slide?.id ?? null;
  useEffect(() => {
    const cur = selectionPaneView(env.store.getState().view);
    if (cur.renaming && !live.current.tree?.byId.has(cur.renaming)) setSelectionPaneView(env.store, { renaming: null });
  }, [env.store, slideId]);
  // "Renomear" numa linha que a lista não mostra (filtro, grupo recolhido — o `startRename` já abre o
  // caminho; isto cobre quem ligar o `renaming` por fora): abre o caminho; sem linha, cancela — um
  // `renaming` sem campo deixaria o arrastar desligado e o campo surgiria depois, sem aviso
  const renamingId = pane.renaming;
  useEffect(() => {
    if (!renamingId || !tree || rows.some((r) => r.id === renamingId)) return;
    const cur = selectionPaneView(env.store.getState().view);
    setSelectionPaneView(env.store, revealRow(tree, cur, renamingId) ?? { renaming: null });
  }, [env.store, renamingId, tree, rows]);

  // seleção NOVA vinda de FORA do painel (palco, Localizar, desfazer…): abre os grupos recolhidos
  // acima dela (recolher um grupo com um filho selecionado continua valendo) e, se NENHUMA linha
  // selecionada estiver à vista, rola até a 1ª. Seleção feita AQUI (clique, Ctrl/Shift+clique,
  // teclado, arrastar) não rola: a linha clicada já está à vista e o teclado a traz com o foco —
  // rolar até a 1ª selecionada tirava da tela a linha que acabou de ser clicada (como no PowerPoint)
  const localSelection = useRef<readonly ObjectId[] | null>(null);
  const [reveal, setReveal] = useState(0);
  useEffect(() => {
    const local = localSelection.current;
    localSelection.current = null;
    const t = live.current.tree;
    if (!t || !selected.length) return;
    if (local && local.length === selected.length && selected.every((id) => local.includes(id))) return;
    const c = live.current.collapsed;
    const opened = selected.flatMap((id) => t.byId.get(id)?.ancestors ?? []).filter((a) => c.has(a));
    if (opened.length) {
      const drop = new Set(opened);
      setSelectionPaneView(env.store, { collapsed: [...c].filter((x) => !drop.has(x)) });
    }
    setReveal((n) => n + 1);
  }, [env.store, selected]);
  // só quando há um pedido novo (`reveal`): rolar sempre que a lista muda por outro motivo incomoda
  const selectedNow = useRef<readonly ObjectId[]>(selected);
  selectedNow.current = selected;
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!reveal || !list) return;
    const els = selectedNow.current.flatMap((id) => {
      const el = list.querySelector<HTMLElement>(`[data-object="${id}"]`);
      return el ? [el] : [];
    });
    const first = els[0];
    if (!first) return;
    const view = listViewport(list, rootRef.current);
    const inView = (el: HTMLElement): boolean => {
      const r = el.getBoundingClientRect();
      return !!view && r.top >= view.top - 1 && r.bottom <= view.bottom + 1;
    };
    if (els.some(inView)) return;
    if (typeof first.scrollIntoView === 'function') first.scrollIntoView({ block: 'nearest' });
  }, [reveal]);

  const select = useCallback(
    (objects: readonly ObjectId[]): void => {
      const st = env.store.getState();
      localSelection.current = objects;
      st.setView({ focus: 'canvas' });
      st.select({ objects });
    },
    [env.store],
  );

  // foco do teclado numa linha (tabulação itinerante): aplicado DEPOIS do render — a linha pode ter
  // acabado de aparecer (grupo aberto pela seta →)
  const wantFocus = useRef<ObjectId | null>(null);
  const focusRow = useCallback((id: ObjectId | null): void => {
    setFocusId(id);
    wantFocus.current = id;
  }, []);
  useEffect(() => {
    const id = wantFocus.current;
    if (!id) return;
    // o objeto saiu do slide (excluído, desfeito): o pedido caduca — não rouba o foco depois
    if (!live.current.tree?.byId.has(id)) {
      wantFocus.current = null;
      return;
    }
    const el = listRef.current?.querySelector<HTMLElement>(`[data-object="${id}"]`);
    if (!el) return;
    wantFocus.current = null;
    el.focus();
  });

  const handlers: RowHandlers = useMemo(
    () => ({
      click(id, e) {
        if (suppressClick.current) return;
        const { tree: t, rows: r } = live.current;
        if (!t) return;
        const cur = env.store.getState().selection.objects;
        const next = clickSelection(
          t,
          r,
          cur,
          id,
          { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey },
          anchor.current,
        );
        if (!e.shiftKey) anchor.current = id;
        select(next);
        setFocusId(id);
      },
      doubleClick(id) {
        select([id]);
        startRename(env, id);
      },
      contextMenu(id, e) {
        // durante um arrasto (o toque longo do dedo também dispara o menu) o menu não abre
        if (dragRef.current) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // o menu (desenhado pelo E03 a partir de `selection.menu.ts`) age sobre a seleção
        const cur = env.store.getState().selection.objects;
        if (!cur.includes(id)) {
          anchor.current = id;
          select([id]);
        }
        setFocusId(id);
      },
      toggleExpanded(id) {
        const cur = selectionPaneView(env.store.getState().view).collapsed;
        setSelectionPaneView(env.store, {
          collapsed: cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id],
        });
      },
      toggleHidden(id) {
        env.store.getState().flushPending();
        toggleHidden(env, [id]);
      },
      toggleLocked(id) {
        env.store.getState().flushPending();
        toggleLocked(env, [id]);
      },
      commitRename(id, name) {
        const st = env.store.getState();
        const s = live.current.slide;
        const o = s ? live.current.tree?.byId.get(id)?.object : undefined;
        if (!s || !o || name.trim() === o.name) return;
        st.dispatch(renameObject, { slide: s.id, id, name });
      },
      endRename() {
        const id = selectionPaneView(env.store.getState().view).renaming;
        setSelectionPaneView(env.store, { renaming: null });
        if (id) focusRow(id);
      },
      activateRole(def, id) {
        const s = live.current.slide;
        const d = rolesLive.current.find((r) => r.id === def);
        if (!s || !d?.activate) return;
        env.store.getState().flushPending();
        d.activate(env, s.id, id);
      },
    }),
    [env, select, focusRow],
  );

  // ---- teclado da lista (as teclas sem Ctrl numa linha são da lista, não dos atalhos globais)
  const onKeyDown = (e: ReactKeyboardEvent<HTMLUListElement>): void => {
    const t = e.target as HTMLElement;
    if (t.closest('input, button') || !tree) return;
    const cur = env.store.getState().selection.objects;
    const here = (focusId && rows.some((r) => r.id === focusId) ? focusId : cur[cur.length - 1]) ?? null;
    const row = here ? tree.byId.get(here) : undefined;
    const go = (id: ObjectId | null, extend: boolean): void => {
      if (!id) return;
      if (extend) select(clickSelection(tree, rows, cur, id, { range: true }, anchor.current ?? here));
      else {
        anchor.current = id;
        select([id]);
      }
      focusRow(id);
    };
    let handled = true;
    if (e.ctrlKey || e.metaKey || e.altKey) handled = false;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const base = here ? [here] : cur;
      go(stepRow(rows, base, e.key === 'ArrowDown' ? 1 : -1), e.shiftKey);
    } else if (e.key === 'Home') go(rows[0]?.id ?? null, e.shiftKey);
    else if (e.key === 'End') go(rows[rows.length - 1]?.id ?? null, e.shiftKey);
    else if (e.key === 'ArrowRight' && row?.object.kind === 'group') {
      if (collapsed.has(row.id)) handlers.toggleExpanded(row.id);
      else {
        const child = rows[rows.findIndex((r) => r.id === row.id) + 1];
        if (child && child.parent === row.id) go(child.id, false);
      }
    } else if (e.key === 'ArrowLeft' && row) {
      if (row.object.kind === 'group' && !collapsed.has(row.id) && !filter) handlers.toggleExpanded(row.id);
      else if (row.parent) go(row.parent, false);
    } else if (e.key === 'F2' && here) {
      select([here]);
      startRename(env, here);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && cur.length) {
      // o foco do teclado fica na lista, na linha que tomou o lugar (setas continuam andando)
      const gone = new Set(cur);
      const alive = (r: PaneRow): boolean => !gone.has(r.id) && !r.ancestors.some((a) => gone.has(a));
      const at = Math.max(
        0,
        rows.findIndex((r) => r.id === here),
      );
      const next = rows.slice(at + 1).find(alive) ?? rows.slice(0, at).reverse().find(alive) ?? null;
      env.store.getState().flushPending(); // texto pendente (Anotações…) entra antes, como num UiCommand
      if (deleteSelected(env) && next) focusRow(next.id);
    } else if (e.key === 'Escape' && cur.length) select([]);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // ---- arrastar e soltar (dnd-kit): a linha sob o ponteiro sai da altura fixa das linhas
  const sensors = useSensors(
    useSensor(MousePointerSensor, { activationConstraint: { distance: DRAG_DISTANCE } }),
    useSensor(TouchSensor, { activationConstraint: { delay: TOUCH_DRAG_DELAY_MS, tolerance: TOUCH_TOLERANCE } }),
  );
  const pointerY = useRef(0);
  const indicatorRef = useRef<Indicator | null>(null);

  const measure = useCallback((): void => {
    const d = dragRef.current;
    const list = listRef.current;
    const { tree: t, rows: r, slide: s, collapsed: c } = live.current;
    if (!d || !list || !t || !s) return;
    const top = list.getBoundingClientRect().top;
    const y = pointerY.current - top;
    const h = d.rowH;
    let over: number | 'end';
    let side: DropSide;
    if (y < 0) {
      over = 0;
      side = 'before';
    } else if (y >= r.length * h) {
      over = 'end';
      side = 'after';
    } else {
      over = Math.floor(y / h);
      side = y - over * h < h / 2 ? 'before' : 'after';
    }
    const target = dropTarget(r, over, side, c);
    let next: Indicator | null = null;
    if (target) {
      const plan = planMove(t, s, d.ids, target);
      // vizinhos com Transformar: só quando o soltar troca de pai (e uma vez por arrasto)
      const links = (): readonly MorphLink[] => {
        if (!d.links) {
          const doc = env.store.getState().doc;
          d.links = doc ? morphLinks(doc, s.id) : [];
        }
        return d.links;
      };
      const block = plan ? moveBlock(t, s, plan, plan.sameParent ? [] : links()) : null;
      next = {
        top: over === 'end' ? r.length * h : (side === 'before' ? over : over + 1) * h,
        depth: target.depth,
        plan,
        invalid: block !== null || dropsInside(t, d.ids, target),
        block,
      };
    }
    const prev = indicatorRef.current;
    indicatorRef.current = next;
    // mesma linha de inserção e mesmo motivo: nada a redesenhar (o ponteiro anda a cada quadro)
    if (
      prev &&
      next &&
      prev.top === next.top &&
      prev.depth === next.depth &&
      prev.invalid === next.invalid &&
      prev.block?.group === next.block?.group &&
      prev.block?.how === next.block?.how
    )
      return;
    setIndicator(next);
  }, [env.store]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent | TouchEvent): void => {
      pointerY.current = eventY(e);
      measure();
    };
    const onScroll = (): void => measure();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('touchmove', onMove);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [drag, measure]);

  // cursor da janela durante o arrasto: "agarrando" ou "proibido" (soltar impossível)
  const invalidDrop = indicator?.invalid === true;
  useEffect(() => {
    if (!drag) return;
    const body = document.body;
    const before = body.style.cursor;
    body.style.cursor = invalidDrop ? 'not-allowed' : 'grabbing';
    return () => {
      body.style.cursor = before;
    };
  }, [drag, invalidDrop]);

  const pressed = useRef<ObjectId | null>(null);
  const onDragStart = (e: DragStartEvent): void => {
    const id = pressed.current;
    const t = live.current.tree;
    if (!t || !id) return;
    const cur = env.store.getState().selection.objects;
    const ids = cur.includes(id) ? cur.filter((x) => t.byId.has(x)) : [id];
    if (!cur.includes(id)) {
      anchor.current = id;
      select([id]);
    }
    const first = t.byId.get(id)?.object.name || '(sem nome)';
    const state: DragState = {
      ids,
      label: ids.length > 1 ? `${first} e mais ${ids.length - 1}` : first,
      rowH: rowHeight(),
      links: null,
    };
    dragRef.current = state;
    pointerY.current = eventY(e.activatorEvent);
    setDrag(state);
    measure();
  };

  /** O que o leitor de tela anuncia ao soltar/cancelar (o rótulo some com o arrasto: guardado aqui). */
  const announce = useRef('');
  const onDragCancel = (): void => {
    announce.current = `${dragRef.current?.label ?? ''} não foi movido.`;
    endDrag();
  };

  const endDrag = (): void => {
    dragRef.current = null;
    indicatorRef.current = null;
    setDrag(null);
    setIndicator(null);
    // o clique que o navegador manda ao soltar não pode virar "selecionar só esta linha"
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
  };

  const onDragEnd = (_e: DragEndEvent): void => {
    measure();
    const ind = indicatorRef.current;
    const plan = ind?.plan ?? null;
    const s = live.current.slide;
    const t = live.current.tree;
    const label = dragRef.current?.label ?? '';
    endDrag();
    if (ind?.invalid && t) {
      // recusado: nada muda; a barra de mensagens diz por quê (a sombra já dizia durante o arrasto)
      const why = ind.block ? moveBlockText(t, ind.block).long : 'Um grupo não pode entrar nele mesmo.';
      announce.current = `${label} não foi movido. ${why}`;
      env.store.getState().notify('warning', why);
      return;
    }
    if (!plan || !s) {
      announce.current = `${label} ficou no mesmo lugar.`;
      return;
    }
    // reordenar no mesmo pai é sempre aceito (é a ordem de desenho pedida), mas pode mexer no Transformar
    // com um vizinho (a ordem dos filhos entra no conteúdo do grupo que o Morph compara): avisa depois
    const doc0 = env.store.getState().doc;
    const morphNote = plan.sameParent && doc0 ? morphPairsChange(s, plan, morphLinks(doc0, s.id)) : null;
    // reparentar do E01: mesmo pai = só a ordem de desenho; outro pai = matriz de mundo mantida, caixas
    // dos grupos recalculadas, grupo que fica vazio sai (como no PowerPoint) — um desfazer
    const n = plan.ids.length;
    const moved = env.store.getState().dispatch(reparentObjects, {
      slide: s.id,
      ids: plan.ids,
      parent: plan.parent,
      index: plan.index,
      ...(plan.sameParent ? { label: n > 1 ? 'Mover objetos' : 'Mover objeto' } : {}),
    });
    const where = plan.parent === null ? 'no slide' : `no grupo “${t?.byId.get(plan.parent)?.object.name ?? ''}”`;
    announce.current = moved ? `${label} movido ${where}.` : `${label} não foi movido.`;
    if (moved && morphNote)
      env.store
        .getState()
        .notify(
          'info',
          `A nova ordem muda quem se transforma em quem na transição Transformar com o ${morphNote.label} (Ctrl+Z desfaz).`,
        );
  };

  // botões do topo (estáveis: o topo memoizado não redesenha a cada seleção); o texto pendente
  // (Anotações, um nome sendo digitado) entra antes, como num UiCommand
  const headerActions: HeaderActions = useMemo(() => {
    const run = (fn: () => unknown): void => {
      env.store.getState().flushPending();
      fn();
    };
    const reorder = (op: 'forward' | 'backward'): void => {
      const s = live.current.slide;
      if (s) run(() => env.store.getState().dispatch(reorderObjects, { slide: s.id, op }));
    };
    return {
      showAll: () => run(() => setAllHidden(env, false)),
      hideAll: () => run(() => setAllHidden(env, true)),
      forward: () => reorder('forward'),
      backward: () => reorder('backward'),
      setFilter: (text) => setSelectionPaneView(env.store, { filter: text }),
    };
  }, [env]);

  // textos do dnd-kit para leitor de tela, em pt-BR e com o NOME do objeto (os padrões são em inglês
  // e citam o ID interno do arrastável)
  const accessibility = useMemo(
    () => ({
      screenReaderInstructions: {
        draggable:
          'Arraste a linha com o mouse para mudar a ordem de desenho ou o grupo do objeto. Pelo teclado, use Avançar e Recuar no topo do painel.',
      },
      announcements: {
        onDragStart: () => `Arrastando ${dragRef.current?.label ?? 'o objeto'}.`,
        onDragOver: () => undefined,
        onDragEnd: () => announce.current || undefined,
        onDragCancel: () => announce.current || undefined,
      },
    }),
    [],
  );

  if (!slide || !tree) return <div className={styles.empty}>Nenhum slide.</div>;

  const selectedIds = selected.filter((id) => tree.byId.has(id));
  const tabStop = (focusId && rows.some((r) => r.id === focusId) ? focusId : selectedIds[0]) ?? rows[0]?.id ?? null;
  const dragged = new Set(drag?.ids ?? []);
  const renaming = pane.renaming;

  return (
    <div className={styles.root} ref={rootRef}>
      <PaneSprite />
      <PaneHeader
        styles={styles}
        canShowAll={tree.rows.some((r) => r.object.hidden === true)}
        canHideAll={tree.rows.some((r) => r.object.hidden !== true)}
        canMove={selectedIds.length > 0}
        filter={filter}
        actions={headerActions}
      />
      {rolesCtx ? roles.map((d) => (d.header ? <d.header key={d.id} ctx={rolesCtx} /> : null)) : null}
      {!tree.rows.length ? (
        <div className={styles.empty}>Este slide não tem objetos.</div>
      ) : !rows.length ? (
        <div className={styles.empty}>Nenhum objeto com “{filter}” no nome.</div>
      ) : (
        <DndContext
          sensors={sensors}
          accessibility={accessibility}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
        >
          {/* botão direito/Shift+F10 na lista = menu "selectionPane" (desenhado pelo E03, itens em selection.menu.ts) */}
          <div className={styles.body} data-menu="selectionPane">
            <DragList
              listRef={listRef}
              pressed={pressed}
              disabled={!!filter || renaming !== null}
              className={styles.list}
              onKeyDown={onKeyDown}
            >
              {(painted < rows.length ? rows.slice(0, painted) : rows).map((r) => {
                const o = r.object;
                const group = o.kind === 'group' && o.children.length > 0;
                const inh = inherit.get(r.id) ?? null;
                return (
                  <Row
                    key={r.id}
                    row={r}
                    styles={styles}
                    selected={selectedSet.has(r.id)}
                    focusable={r.id === tabStop}
                    expanded={group ? !!filter || !collapsed.has(r.id) : null}
                    renaming={renaming === r.id}
                    dragging={dragged.has(r.id)}
                    highlight={!!filter && matchesFilter(r, filter)}
                    inherit={inh}
                    inheritTip={inh ? inheritanceTip(inh, slideLabel(env, inh.base)) : ''}
                    roles={badges?.get(r.id) ?? null}
                    handlers={handlers}
                  />
                );
              })}
            </DragList>
            {/* soltar abaixo da última linha = por baixo de tudo, no slide */}
            <div className={styles.endZone} aria-hidden="true" />
            {indicator ? (
              <div
                className={mergeClasses(styles.line, indicator.invalid && styles.lineInvalid)}
                style={{ top: indicator.top, left: 4 + indicator.depth * INDENT + 18 }}
                data-testid="drop-indicator"
              />
            ) : null}
          </div>
          <DragOverlay dropAnimation={null}>
            {drag ? (
              <div
                className={mergeClasses(styles.ghost, indicator?.invalid && styles.ghostInvalid)}
                data-testid="drag-ghost"
              >
                {!indicator?.invalid
                  ? drag.label
                  : indicator.block
                    ? `${drag.label} — ${moveBlockText(tree, indicator.block).short}`
                    : `${drag.label} — não cabe dentro dele mesmo`}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}
