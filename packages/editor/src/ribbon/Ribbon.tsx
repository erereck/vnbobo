/**
 * Faixa de opções feita à mão (o Fluent UI v9 não tem Ribbon): botão "Arquivo", abas (com as
 * CONTEXTUAIS — coloridas — quando a seleção pede), grupos com rótulo embaixo, botões grandes
 * (ícone + texto embaixo), pequenos (empilhados de 3 em 3) ou em LINHAS só com ícone (Fonte e
 * Parágrafo: N I S, como no Office em português) e CONTROLES ricos (`controls.ts`). Tudo vem de
 * `tabs.ts` + os registros de comandos e controles — nenhum botão tem lógica própria.
 *
 * Faixa ADAPTATIVA v2 (E03, `adaptive.ts`): sem largura, os grupos ENCOLHEM em etapas — grandes
 * viram pequenos, pequenos viram só ícone — e só então recolhem num botão com o ÍCONE do grupo
 * ("Rótulo ▾") que abre o grupo inteiro; primeiro os de maior `collapseFirst` (Página Inicial:
 * Edição → Organizar → Desenho; Fonte e Parágrafo, o que mais se usa ao escrever falas, por
 * último). As larguras de cada etapa saem de cópias invisíveis do grupo — leves (sem dica nem
 * assinatura; os controles reais lá dentro leem um estado CONGELADO — `frozenEnv`), memorizadas por
 * aba e só das etapas 1/2 quando a aba NÃO cabe como desenhada. O grupo recolhido aberto fecha
 * depois de um comando de dentro dele e quando deixa de estar recolhido.
 *
 * Faixa RECOLHIDA (Ctrl+F1 ou duplo clique numa aba — "Mostrar Somente Guias"): clicar numa aba (ou as
 * KeyTips navegando, ou a Pesquisar achando um controle) mostra a aba POR CIMA do documento, sem
 * empurrar o palco, até um comando de dentro dela, um clique fora ou Esc (`PEEK_EXT`); só o duplo
 * clique/Ctrl+F1 desrecolhe de vez.
 *
 * Renderização: a faixa assina uma ASSINATURA (texto) só da sua forma — abas visíveis, aba atual,
 * recolhida —, e CADA botão assina o próprio estado (habilitado, marcado, dica "Desfazer
 * <rótulo>"): trocar de slide, abrir um painel ou desfazer redesenha só os botões que mudaram,
 * nunca a faixa inteira (teste e cenário no Edge contam as renderizações).
 *
 * KeyTips (Alt, `KeyTips.tsx`): cada alvo leva `data-keytip-id` e cada região `data-keytip-scope`.
 */
import {
  Button,
  Checkbox,
  makeStyles,
  mergeClasses,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Tab,
  TabList,
  ToggleButton,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { EditorEnvProvider, useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import { OFFICE_COLORS } from '../app/theme.ts';
import type { EditorStore, RibbonTabId } from '../doc/store.ts';
import { pendingNote, type UiCommand, type UiCommandRegistry } from '../commands-ui/registry.ts';
import { displayShortcut } from '../commands-ui/shortcuts.ts';
import { stagePlan, type GroupStage } from './adaptive.ts';
import type { RibbonControlDef, RibbonControlRegistry } from './controls.ts';
import { KEYTIPS_EXT, keyTipStateOf } from './keytips.ts';
import { RIBBON_TABS, type RibbonGroupDef, type RibbonItemDef, type RibbonTabDef } from './tabs.ts';

/**
 * Visão: grupo RECOLHIDO aberto (`view.ext[OPEN_GROUP_EXT]` = ID do grupo) — clique ou KeyTip. Fecha
 * depois de um comando de dentro dele (como o Office) e quando o grupo deixa de estar recolhido.
 */
export const OPEN_GROUP_EXT = 'ribbon.openGroup';

/**
 * Visão: com a faixa RECOLHIDA (Ctrl+F1, "Mostrar Somente Guias"), a aba aparece TEMPORÁRIA por cima
 * do documento (`view.ext[PEEK_EXT] = true`) — clique numa aba, controle achado pela Pesquisar ou
 * focado por KeyTip. Fecha com um comando de dentro dela, um clique/toque fora, Esc ou um clique na
 * mesma aba; NÃO muda `ribbonCollapsed` (nem a preferência guardada).
 */
export const PEEK_EXT = 'ribbon.peek';

/** Clique num COMANDO habilitado (botão da faixa, item de menu de um controle real)? */
function isCommandClick(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target.closest('[data-command]') : null;
  return !!el && !el.matches('[aria-disabled="true"], :disabled');
}

/** Renderizações do componente da faixa (testes: trocar de slide re-renderiza ≤ 1 vez). */
export const ribbonRenders = { count: 0 };

/** Abas visíveis agora (Desenvolvedor só ligada; contextuais só com a seleção que pedem). */
export function visibleTabs(env: EditorEnv): RibbonTabDef[] {
  const developer = env.store.getState().view.developer;
  return RIBBON_TABS.filter((t) => (!t.developer || developer) && (!t.contextual || t.contextual.when(env)));
}

/** Aba mostrada (a escolhida, se visível; senão a 1ª). */
export function currentTab(env: EditorEnv, tabs: readonly RibbonTabDef[] = visibleTabs(env)): RibbonTabDef | undefined {
  const id = env.store.getState().view.ribbonTab;
  return tabs.find((t) => t.id === id) ?? tabs[0];
}

/**
 * A FORMA da faixa, como TEXTO estável (seletor do zustand): abas visíveis, aba atual, recolhida.
 * Mesmo texto = nada a re-renderizar. O estado de cada botão é assinado pelo próprio botão
 * (`buttonStateKey`).
 */
export function ribbonSignature(env: EditorEnv): string {
  const tabs = visibleTabs(env);
  const cur = currentTab(env, tabs);
  return `${tabs.map((t) => t.id).join(',')}|${cur?.id ?? ''}|${env.store.getState().view.ribbonCollapsed ? 1 : 0}`;
}

/**
 * Estado de UM botão como TEXTO estável (seletor do zustand): habilitado, marcado e a dica dinâmica
 * ("Desfazer <rótulo>"). O botão só redesenha quando este texto muda.
 */
export function buttonStateKey(cmd: UiCommand, registry: UiCommandRegistry, env: EditorEnv): string {
  const c = cmd.checked?.(env);
  const enabled = registry.isEnabled(cmd, env) ? '1' : '0';
  // o perfil de teclado muda o atalho da dica (o App aplica o perfil ao registro antes de os botões
  // redesenharem: pai antes de filho na mesma passada)
  const profile = env.store.getState().view.keyboardProfile;
  return `${enabled}${c === undefined ? '-' : c ? 'x' : 'o'}${profile}${cmd.describe ? `|${cmd.describe(env)}` : ''}`;
}

const useStyles = makeStyles({
  ribbon: {
    position: 'relative',
    backgroundColor: OFFICE_COLORS.ribbon,
    borderBottom: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    display: 'flex',
    flexDirection: 'column',
    userSelect: 'none',
  },
  // faixa recolhida mostrando uma aba por cima: a faixa fica acima do palco e dos painéis
  ribbonOverlayHost: { zIndex: 100 },
  // a aba temporária (faixa recolhida): POR CIMA do documento, sem empurrar o palco
  bodyOverlay: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    zIndex: 1,
    backgroundColor: OFFICE_COLORS.ribbon,
    borderBottom: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    boxShadow: tokens.shadow16,
  },
  tabsRow: { display: 'flex', alignItems: 'center', gap: '4px', paddingLeft: '4px', minHeight: '32px' },
  fileTab: {
    color: tokens.colorNeutralForegroundOnBrand,
    backgroundColor: tokens.colorBrandBackground,
    minWidth: 'auto',
    ':hover': { backgroundColor: tokens.colorBrandBackgroundHover, color: tokens.colorNeutralForegroundOnBrand },
  },
  // a faixa colorida da aba contextual é uma SOMBRA interna (não borda): a faixa de opções não muda de altura
  // quando a aba aparece (com borda, 129 → 132 px e o palco "respirava" a cada seleção — medido pelo E05)
  contextualTab: { fontWeight: tokens.fontWeightSemibold },
  body: {
    position: 'relative',
    display: 'flex',
    alignItems: 'stretch',
    height: '92px',
    padding: '4px 4px 0',
    overflowX: 'hidden',
    overflowY: 'hidden',
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    padding: '0 6px',
    borderRight: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    flexShrink: 0,
  },
  groupItems: { display: 'flex', alignItems: 'flex-start', gap: '2px', flexGrow: 1 },
  groupLabel: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground3,
    textAlign: 'center',
    whiteSpace: 'nowrap',
    padding: '2px 0',
  },
  pending: {
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground4,
    padding: '8px 6px',
    maxWidth: '120px',
    whiteSpace: 'normal',
  },
  column: { display: 'flex', flexDirection: 'column', gap: '1px' },
  rows: { display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '4px' },
  row: { display: 'flex', alignItems: 'center', gap: '2px' },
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
  iconCaret: { minWidth: '36px', height: '24px', padding: '0 2px', fontSize: tokens.fontSizeBase100 },
  combo: {
    justifyContent: 'space-between',
    height: '24px',
    padding: '0 4px',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusSmall,
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
  },
  check: { height: '22px', fontSize: tokens.fontSizeBase200, '& label': { padding: '0 4px' } },
  slot: { display: 'contents' },
  // cópias invisíveis para medir a largura natural dos grupos em cada etapa (faixa adaptativa)
  measure: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: 0,
    display: 'flex',
    overflow: 'hidden',
    visibility: 'hidden',
    pointerEvents: 'none',
  },
  popover: { padding: '4px', display: 'flex', height: '92px', boxSizing: 'border-box' },
});

function tooltipOf(cmd: UiCommand, registry: UiCommandRegistry, env: EditorEnv): string {
  const first = registry.keysOf(cmd)[0];
  const keys = first ? ` (${displayShortcut(first)})` : '';
  const pending = cmd.pending ? ` — ${pendingNote(cmd)}` : '';
  return `${cmd.describe?.(env) ?? cmd.label}${keys}${cmd.tip ? `. ${cmd.tip}` : ''}${pending}`;
}

export function CommandButton({
  registry,
  id,
  size = 'small',
  iconOnly = false,
  keyTipId,
  bare = false,
}: {
  registry: UiCommandRegistry;
  id: string;
  size?: 'large' | 'small' | undefined;
  /** Só o ícone (o rótulo vai na dica e no `aria-label`) — grupos Fonte/Parágrafo. */
  iconOnly?: boolean | undefined;
  /** Alvo de KeyTip (padrão `command:<id>`). */
  keyTipId?: string | undefined;
  /** Cópia invisível só para MEDIR a largura (faixa adaptativa): sem dica e sem assinar o estado. */
  bare?: boolean | undefined;
}): ReactNode {
  const env = useEditorEnv();
  const styles = useStyles();
  const cmd = registry.get(id);
  // o botão assina o PRÓPRIO estado: mudar um botão não redesenha a faixa inteira
  useEditor(() => (cmd && !bare ? buttonStateKey(cmd, registry, env) : ''));
  if (!cmd) return null;
  const enabled = registry.isEnabled(cmd, env);
  const checked = cmd.checked?.(env) ?? null;
  const Icon = cmd.icon;
  const icon = Icon ? <Icon {...(size === 'large' ? { className: styles.largeIcon } : {})} /> : null;
  const compact = iconOnly && icon !== null;
  const common = {
    'aria-label': cmd.label,
    'data-command': cmd.id,
    'data-keytip-id': keyTipId ?? `command:${cmd.id}`,
    // focável mesmo desabilitado: a dica (com o "em breve") continua aparecendo
    disabledFocusable: !enabled,
    appearance: 'subtle' as const,
    size: 'small' as const,
    className: compact ? styles.iconOnly : size === 'large' ? styles.large : styles.small,
    // como no Office: clicar na faixa NÃO tira o foco do palco/miniaturas (Delete depois de
    // "Novo Slide" continua sendo do slide); pelo teclado (Tab) o botão continua focável
    onMouseDown: (e: { preventDefault(): void }) => e.preventDefault(),
    onClick: () => void registry.run(cmd.id, env),
  };
  const label = compact ? null : cmd.label;
  const button =
    checked === null ? (
      <Button {...common} icon={icon}>
        {label}
      </Button>
    ) : (
      <ToggleButton {...common} icon={icon} checked={checked}>
        {label}
      </ToggleButton>
    );
  if (bare) return button;
  return (
    <Tooltip content={tooltipOf(cmd, registry, env)} relationship="description" withArrow>
      {button}
    </Tooltip>
  );
}

/** Controle planejado: o mesmo lugar, tamanho e rótulo do real, desabilitado. */
function PlannedControl({
  def,
  size,
  iconOnly,
  bare,
}: {
  def: RibbonControlDef;
  size: 'large' | 'small';
  iconOnly: boolean;
  /** Cópia de medida: sem dica. */
  bare: boolean;
}) {
  const styles = useStyles();
  const keyTip = `control:${def.id}`;
  const common = {
    'aria-label': def.label,
    'data-control': def.id,
    'data-keytip-id': keyTip,
    disabledFocusable: true,
    appearance: 'subtle' as const,
    size: 'small' as const,
  };
  let el: ReactElement;
  if (def.kind === 'check') {
    el = (
      <Checkbox
        className={styles.check}
        size="medium"
        disabled
        label={def.label}
        data-control={def.id}
        data-keytip-id={keyTip}
      />
    );
  } else if (iconOnly && def.icon) {
    const Icon = def.icon;
    el = (
      <Button {...common} className={styles.iconCaret} icon={<Icon />}>
        ▾
      </Button>
    );
  } else if (def.kind === 'combo' && def.width) {
    el = (
      <Button {...common} className={styles.combo} style={{ width: `${def.width}px`, minWidth: `${def.width}px` }}>
        <span>{def.width > 80 ? def.label : ''}</span>▾
      </Button>
    );
  } else {
    el = (
      <Button {...common} className={size === 'large' ? styles.large : styles.small}>
        {def.label}
        {def.kind === 'spin' ? ': —' : ' ▾'}
      </Button>
    );
  }
  if (bare) return el;
  const tip = `${def.label}${def.tip ? `. ${def.tip}` : ''} — ${pendingNote(def)}`;
  return (
    <Tooltip content={tip} relationship="description" withArrow>
      {el}
    </Tooltip>
  );
}

function ControlItem({
  controls,
  id,
  size,
  iconOnly,
  bare,
}: {
  controls: RibbonControlRegistry;
  id: string;
  size: 'large' | 'small';
  iconOnly: boolean;
  bare: boolean;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const def = controls.get(id);
  if (!def) return null;
  const Real = def.component;
  if (!Real || def.pending) return <PlannedControl def={def} size={size} iconOnly={iconOnly} bare={bare} />;
  // o controle real é da tarefa dona: a "vaga" marca o alvo da KeyTip e da Pesquisa
  return (
    <span className={styles.slot} data-control-slot={def.id} data-keytip-id={`control:${def.id}`}>
      <Real env={env} size={size} {...(iconOnly ? { iconOnly: true } : {})} />
    </span>
  );
}

/** Ferramentas da faixa (registros) passadas para baixo. */
interface Tools {
  registry: UiCommandRegistry;
  controls: RibbonControlRegistry;
  /** Cópias de MEDIDA (faixa adaptativa): botões sem dica e sem assinar o estado. */
  bare: boolean;
}

/** O item tem ícone (pode virar "só ícone" na etapa 2)? */
function hasIcon(item: RibbonItemDef, { registry, controls }: Tools): boolean {
  return 'command' in item ? !!registry.get(item.command)?.icon : !!controls.get(item.control)?.icon;
}

/** Tamanho e "só ícone" de um item numa etapa da faixa adaptativa. */
export function itemAtStage(
  item: RibbonItemDef,
  stage: GroupStage,
  icon: boolean,
): { size: 'large' | 'small'; iconOnly: boolean } {
  return {
    size: stage >= 1 ? 'small' : (item.size ?? 'small'),
    iconOnly: item.iconOnly === true || (stage >= 2 && icon && item.keepLabel !== true),
  };
}

function Item({ item, stage, tools }: { item: RibbonItemDef; stage: GroupStage; tools: Tools }) {
  const { size, iconOnly } = itemAtStage(item, stage, hasIcon(item, tools));
  return 'command' in item ? (
    <CommandButton registry={tools.registry} id={item.command} size={size} iconOnly={iconOnly} bare={tools.bare} />
  ) : (
    <ControlItem controls={tools.controls} id={item.control} size={size} iconOnly={iconOnly} bare={tools.bare} />
  );
}

const keyOf = (item: RibbonItemDef): string => ('command' in item ? item.command : `control:${item.control}`);

function Group({ group, stage = 0, tools }: { group: RibbonGroupDef; stage?: GroupStage; tools: Tools }) {
  const styles = useStyles();
  if (group.rows) {
    return (
      <div className={styles.group} role="group" aria-label={group.label} data-group={group.id} data-stage={stage}>
        <div className={mergeClasses(styles.groupItems, styles.rows)}>
          {group.rows.map((row, i) => (
            <div key={i} className={styles.row}>
              {row.map((item) => (
                <Item key={keyOf(item)} item={item} stage={stage} tools={tools} />
              ))}
            </div>
          ))}
        </div>
        <div className={styles.groupLabel}>{group.label}</div>
      </div>
    );
  }
  // grandes viram uma coluna cada; pequenos são empilhados de 3 em 3
  const columns: RibbonItemDef[][] = [];
  let small: RibbonItemDef[] = [];
  for (const item of group.items) {
    if (itemAtStage(item, stage, false).size === 'large') {
      if (small.length) columns.push(small);
      small = [];
      columns.push([item]);
    } else {
      small.push(item);
      if (small.length === 3) {
        columns.push(small);
        small = [];
      }
    }
  }
  if (small.length) columns.push(small);
  return (
    <div className={styles.group} role="group" aria-label={group.label} data-group={group.id} data-stage={stage}>
      <div className={styles.groupItems}>
        {group.pending && !group.items.length ? (
          <span className={styles.pending}>Em breve{import.meta.env.DEV ? ` (${group.pending})` : ''}</span>
        ) : null}
        {columns.map((col, i) => (
          <div key={i} className={styles.column}>
            {col.map((item) => (
              <Item key={keyOf(item)} item={item} stage={stage} tools={tools} />
            ))}
          </div>
        ))}
      </div>
      <div className={styles.groupLabel}>{group.label}</div>
    </div>
  );
}

/**
 * Ambiente CONGELADO das cópias de medida: o estado de quando foi criado e um store que nunca
 * notifica. Os controles REAIS das tarefas (Fonte, Parágrafo, Girar…) assinam documento, seleção e
 * visão; nas cópias eles redesenhavam a cada mudança do store — 1 cópia por controle com a aba
 * cabendo, 3 sem caber (a 1280 a Página Inicial redesenhava Fonte e Parágrafo 4× por mudança da
 * visão). A largura não depende do estado; a cópia se renova ao trocar de aba e a cada abertura de
 * projeto (época + fim da carga das seções — `Ribbon`).
 * As ações do estado congelado continuam as do store de verdade (um efeito que registra algo age
 * no store real, como antes).
 */
export function frozenEnv(env: EditorEnv): EditorEnv {
  const snapshot = env.store.getState();
  const store: EditorStore = {
    getState: () => snapshot,
    getInitialState: () => snapshot,
    setState: env.store.setState,
    subscribe: () => () => undefined,
  };
  return { ...env, store };
}

/** Etapas medidas (0 = como desenhado, 1 = grandes→pequenos, 2 = só ícone, 3 = o botão recolhido). */
const ALL_STAGES = [0, 1, 2, 3] as const;
/** Só a etapa 0: a aba cabe como desenhada — as cópias das outras etapas nem são montadas. */
const STAGE_0 = [0] as const;

/**
 * Cópias invisíveis dos grupos da aba, uma por etapa, para MEDIR a largura de cada uma (a etapa 3 é
 * o BOTÃO do grupo recolhido, sem o popover). Memorizadas (só mudam com a aba e as etapas pedidas —
 * KeyTips, botões e seleção não as redesenham) e leves (sem dica nem assinatura de estado: a largura
 * não depende disso).
 */
const MeasureCopies = memo(function MeasureCopies({
  groups,
  stages,
  tools,
}: {
  groups: readonly RibbonGroupDef[];
  stages: readonly GroupStage[];
  tools: Tools;
}) {
  const styles = useStyles();
  return (
    <>
      {groups.flatMap((g, i) =>
        stages.map((s) => (
          <div key={`${g.id}:${s}`} data-measure={`${i}:${s}`} style={{ display: 'flex', flexShrink: 0 }}>
            {s === 3 ? (
              <div className={styles.group}>
                <CollapsedGroupButton group={g} />
              </div>
            ) : (
              <Group group={g} stage={s} tools={tools} />
            )}
          </div>
        )),
      )}
    </>
  );
});

/** A faixa. MEMORIZADA: redesenha só quando a FORMA muda (aba, abas visíveis, recolhida, etapas). */
export const Ribbon = memo(function Ribbon({
  registry,
  controls,
  onFile,
}: {
  registry: UiCommandRegistry;
  controls: RibbonControlRegistry;
  onFile: () => void;
}) {
  ribbonRenders.count++;
  const styles = useStyles();
  const env = useEditorEnv();
  // a FORMA da faixa (abas, aba atual, recolhida); o estado de cada botão é assinado pelo botão
  useEditor(() => ribbonSignature(env));
  const collapsedRibbon = useEditor((s) => s.view.ribbonCollapsed);
  // KeyTips só importam aqui quando navegam DENTRO de uma aba (faixa recolhida aparece por cima)
  const keyTipsInTab = useEditor((s) => (keyTipStateOf(s.view)?.level ?? 'root') !== 'root');
  const openGroup = useEditor((s) => s.view.ext[OPEN_GROUP_EXT] as string | undefined);
  const peek = useEditor((s) => s.view.ext[PEEK_EXT] === true);
  const root = useRef<HTMLDivElement>(null);
  const tabs = visibleTabs(env);
  const current = currentTab(env, tabs);
  const tools: Tools = useMemo(() => ({ registry, controls, bare: false }), [registry, controls]);
  const measureTools: Tools = useMemo(() => ({ registry, controls, bare: true }), [registry, controls]);
  // as cópias de medida leem um estado CONGELADO: os controles reais dentro delas não redesenham a
  // cada mudança do store. A foto se renova com a aba e a cada ABERTURA — a época muda no início
  // (com o documento antigo ainda no store) e a carga das seções liga e desliga depois que o novo
  // entrou: a última foto é a do projeto novo inteiro (nunca segura o anterior na memória)
  const opened = useEditor((s) => `${s.epoch}:${s.loading ? 1 : 0}`);
  const measureEnv = useMemo(() => frozenEnv(env), [env, current, opened]);
  const body = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [plan, setPlan] = useState<readonly GroupStage[]>([]);
  // a aba não cabe como desenhada: montar também as cópias das etapas 1 e 2
  const [deep, setDeep] = useState(false);
  // recolhida (Ctrl+F1): a aba aparece POR CIMA (sem empurrar o palco) enquanto as KeyTips navegam
  // por ela ou numa espiada (`PEEK_EXT`: clique numa aba, controle da Pesquisar)
  const showBody = !!current && (!collapsedRibbon || keyTipsInTab || peek);
  const overlay = collapsedRibbon && showBody;
  const st = () => env.store.getState();

  // a espiada vale só para a faixa recolhida em que nasceu: recolher/expandir a faixa a encerra
  // (efeito de LAYOUT: uma espiada velha nunca chega a aparecer ao recolher de novo)
  useLayoutEffect(() => {
    if (st().view.ext[PEEK_EXT] !== undefined) st().setViewExt(PEEK_EXT, undefined);
  }, [collapsedRibbon]);

  // espiada aberta: clique/toque FORA da faixa fecha (os portais das listas e menus dos controles
  // da faixa — `data-portal-node` do Fluent — contam como dentro)
  useEffect(() => {
    if (!overlay || !peek) return;
    const onDown = (e: PointerEvent): void => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && (root.current?.contains(t) || t.closest('[data-portal-node]'))) return;
      env.store.getState().setViewExt(PEEK_EXT, undefined);
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    return () => window.removeEventListener('pointerdown', onDown, { capture: true });
  }, [overlay, peek, env]);

  // o grupo aberto deixou de estar RECOLHIDO (a janela alargou, outra aba, faixa escondida): fecha —
  // senão ele reabria sozinho quando a janela voltasse a estreitar
  useEffect(() => {
    if (openGroup === undefined || !current) return;
    const i = current.groups.findIndex((g) => g.id === openGroup);
    if (showBody && i >= 0 && plan[i] === 3) return;
    const s = env.store.getState();
    s.setViewExt(OPEN_GROUP_EXT, undefined);
    if (keyTipStateOf(s.view)?.level === 'group') s.setViewExt(KEYTIPS_EXT, { level: 'tab', typed: '' });
  }, [openGroup, plan, current, showBody, env]);

  // mede a largura de cada grupo em cada etapa (cópias invisíveis) e escolhe as etapas
  useLayoutEffect(() => {
    const el = body.current;
    const m = measure.current;
    if (!el || !m || !current) return;
    const priorities = current.groups.map((g) => g.collapseFirst ?? 0);
    const widthOf = (g: number, s: number): number =>
      (m.querySelector(`[data-measure="${g}:${s}"]`) as HTMLElement | null)?.offsetWidth ?? 0;
    const compute = (): void => {
      const available = el.clientWidth - 8;
      // largura 0 = faixa sem layout (escondida; happy-dom): nada a medir, fica como desenhada
      const fits = el.clientWidth === 0 || current.groups.reduce((sum, _, g) => sum + widthOf(g, 0), 0) <= available;
      let next: GroupStage[];
      if (fits) {
        next = current.groups.map(() => 0);
        setDeep(false);
      } else if (!deep) {
        // as cópias das etapas 1–3 entram na próxima renderização (síncrona: estamos num efeito de
        // layout, antes da pintura) e este efeito roda de novo com elas
        setDeep(true);
        return;
      } else {
        next = stagePlan(
          current.groups.map((_, g) => ALL_STAGES.map((s) => widthOf(g, s))),
          available,
          undefined,
          priorities,
        );
      }
      setPlan((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    };
    compute();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    for (const c of m.children) ro.observe(c); // grupos que mudam de largura (fontes, controles reais)
    return () => ro.disconnect();
  }, [current, showBody, deep]);

  // aba clicada com a faixa recolhida = espiada por cima (a mesma aba de novo fecha); expandida =
  // só troca de aba. Duplo clique numa aba (clique, clique, duplo) recolhe/expande de vez.
  const selectTab = (tab: RibbonTabId): void => {
    const s = st();
    if (!s.view.ribbonCollapsed) {
      s.setView({ ribbonTab: tab });
      return;
    }
    const again = s.view.ext[PEEK_EXT] === true && currentTab(env)?.id === tab;
    s.setView({ ribbonTab: tab });
    s.setViewExt(PEEK_EXT, again ? undefined : true);
  };
  // um COMANDO rodou de dentro da faixa (botão, item do menu de um controle — o React traz os
  // cliques dos portais até aqui): o grupo recolhido aberto e a espiada fecham, como no Office
  const onBodyClick = (e: { target: EventTarget | null }): void => {
    if (!isCommandClick(e.target)) return;
    const s = st();
    if (s.view.ext[OPEN_GROUP_EXT] !== undefined) s.setViewExt(OPEN_GROUP_EXT, undefined);
    if (s.view.ext[PEEK_EXT] !== undefined) s.setViewExt(PEEK_EXT, undefined);
  };
  return (
    <div
      ref={root}
      className={mergeClasses(styles.ribbon, overlay && styles.ribbonOverlayHost)}
      data-testid="ribbon"
      data-overlay={overlay ? 'true' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && st().view.ext[PEEK_EXT] !== undefined)
          st().setViewExt(PEEK_EXT, undefined);
      }}
    >
      <div className={styles.tabsRow} data-keytip-scope="tabs">
        <Button
          className={styles.fileTab}
          size="small"
          appearance="primary"
          onClick={onFile}
          data-keytip-id="file"
          data-testid="file-tab"
        >
          Arquivo
        </Button>
        <TabList
          size="small"
          selectedValue={current?.id}
          onTabSelect={(_, d) => selectTab(d.value as RibbonTabId)}
          aria-label="Abas da faixa de opções"
        >
          {tabs.map((t) => (
            <Tab
              key={t.id}
              value={t.id}
              data-keytip-id={`tab:${t.id}`}
              data-contextual={t.contextual ? 'true' : undefined}
              className={t.contextual ? styles.contextualTab : undefined}
              style={
                t.contextual?.color
                  ? { color: t.contextual.color, boxShadow: `inset 0 3px 0 ${t.contextual.color}` }
                  : undefined
              }
              // duplo clique numa aba recolhe/expande a faixa (como no Office; também Ctrl+F1)
              onDoubleClick={() => {
                st().setView({ ribbonCollapsed: !st().view.ribbonCollapsed });
                if (st().view.ext[PEEK_EXT] !== undefined) st().setViewExt(PEEK_EXT, undefined);
              }}
            >
              {t.label}
            </Tab>
          ))}
        </TabList>
      </div>
      {!showBody || !current ? null : (
        <div
          ref={body}
          className={mergeClasses(styles.body, overlay && styles.bodyOverlay)}
          role="toolbar"
          aria-label={`Faixa de opções: ${current.label}`}
          data-keytip-scope="body"
          onClick={onBodyClick}
        >
          {current.groups.map((g, i) =>
            plan[i] === 3 ? (
              <CollapsedGroup key={g.id} group={g} tools={tools} open={openGroup === g.id} />
            ) : (
              <Group key={g.id} group={g} stage={plan[i] ?? 0} tools={tools} />
            ),
          )}
          <div ref={measure} className={styles.measure} aria-hidden="true" data-keytip-scope="measure">
            <EditorEnvProvider env={measureEnv}>
              <MeasureCopies groups={current.groups} stages={deep ? ALL_STAGES : STAGE_0} tools={measureTools} />
            </EditorEnvProvider>
          </div>
        </div>
      )}
    </div>
  );
});

/**
 * O botão de um grupo recolhido (ÍCONE + "Rótulo ▾"). O mesmo na faixa e na cópia de MEDIDA da etapa
 * 3 — a largura do recolhido é medida, não estimada.
 */
function CollapsedGroupButton({ group, ...rest }: { group: RibbonGroupDef; [prop: string]: unknown }) {
  const styles = useStyles();
  const Icon = group.icon;
  return (
    <Button
      appearance="subtle"
      size="small"
      className={styles.large}
      aria-label={`${group.label} (grupo)`}
      data-keytip-id={`group:${group.id}`}
      icon={Icon ? <Icon className={styles.largeIcon} /> : null}
      {...rest}
    >
      {group.label} ▾
    </Button>
  );
}

/** Grupo recolhido: um botão com o ÍCONE e o rótulo; o grupo inteiro abre por baixo (Office). */
function CollapsedGroup({ group, tools, open }: { group: RibbonGroupDef; tools: Tools; open: boolean }) {
  const styles = useStyles();
  const env = useEditorEnv();
  return (
    <div className={styles.group} role="group" aria-label={group.label} data-collapsed="true" data-group={group.id}>
      <Popover
        positioning="below-start"
        withArrow
        open={open}
        onOpenChange={(_, d) => env.store.getState().setViewExt(OPEN_GROUP_EXT, d.open ? group.id : undefined)}
      >
        <PopoverTrigger disableButtonEnhancement>
          <CollapsedGroupButton group={group} />
        </PopoverTrigger>
        <PopoverSurface className={styles.popover} data-keytip-scope={`group:${group.id}`}>
          <Group group={group} tools={tools} />
        </PopoverSurface>
      </Popover>
    </div>
  );
}
