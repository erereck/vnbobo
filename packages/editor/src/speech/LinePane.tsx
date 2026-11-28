/**
 * PAINEL DE FALA da F5 (dono: V03 — docs/PLANO_F5.md V03; EDITOR §12.3): a aba Fala de um slide cuja cadeia tem
 * um layout com vaga `dialogue` grava a FALA do slide (`line`) — trechos com negrito/itálico/sublinhado/
 * tachado/cor/realce (`LineEditor.tsx`), falante (Ctrl+1..9, Narração), nome mostrado "???", expressão (a faixa
 * de imagens da V04, `ExpressionStrip`), lado, página nova (NVL/chat) e para onde o balão aponta (padrão: o
 * sprite de quem fala — `defaultAnchor`, sem ação). O seletor de ALCANCE da V02 está sempre à vista aqui também
 * (PLANO_F5 regra 7; o texto e o falante valem sempre só nesta fala).
 *
 * - **Enter** = Nova Fala (a vinculada da V02, "o que você vê em cima", mantendo o falante); Shift+Enter =
 *   quebra de linha; Ctrl+1..9 = falante; Ctrl+Z/Ctrl+Y = desfazer/refazer do EDITOR.
 * - **Edição pendente** (EDITOR §4.7): o texto vai ao documento ~500 ms depois de parar de digitar, ao sair do
 *   campo e em todo `flushPending` (trocar de slide, Modo Roteiro, desfazer, gravar, F5) — `speech.lineText`
 *   com a coalescência `line:<slide>` e o AJUSTE MEDIDO (`fit.ts`: `line.fit` quando a fala não cabe na vaga;
 *   aviso só quando nem o mínimo resolve).
 * - Um PASSO de encenação (vinculado sem fala) mostra o que é e oferece Nova Fala e "Escrever fala aqui".
 * - Área baixa (< 120 px): UMA linha — a fala, Nova Fala, os personagens (rolando), "Mais ▾" (ênfase, "???",
 *   lado, página nova, balão, expressão), o alcance e Personagens…; nada numa linha escondida.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuDivider,
  MenuGroup,
  MenuGroupHeader,
  MenuItem,
  MenuItemCheckbox,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
  tokens,
  Tooltip,
  type MenuProps,
} from '@fluentui/react-components';
import { PeopleEditRegular } from '@fluentui/react-icons/svg/people-edit';
import { forEachObject, type Character, type LineRun, type ObjectId, type SlideId } from '@vnbobo/format';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type WheelEvent } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { ExpressionStrip } from '../characters/ExpressionStrip.tsx';
import { openExpression } from '../characters/state.ts';
import { COMMANDS as TEXT_COMMANDS } from '../commands-ui/text.commands.ts';
import { keysOf } from '../commands-ui/registry.ts';
import { shortcutOf } from '../commands-ui/shortcuts.ts';
import { lineExpressionTarget, quickImageKeys, setLineExpression, setLineSide } from '../doc/commands/characters.ts';
import { addLineHere, defaultAnchor, setLineMeta, setLineText, speechModeOf } from '../doc/commands/speech.ts';
import type { EditorStore } from '../doc/store.ts';
import { readObject, resolvedOf } from '../doc/slide-view.ts';
import { ScopeMenu } from '../link/ScopeMenu.tsx';
import { SELECT_ALL_KEYS } from '../text/session.ts';
import { browserMeasurer, measureLineFits } from './fit.ts';
import { anyNvl, dispatchRefitting, overflowWarning } from './refit.ts';
import { SPEAKER_KEYS } from './ids.ts';
import { LineEditor, type LineEditorHandle, type LineFormatState, type LineMark } from './LineEditor.tsx';
import { focusSpeechPane, openCharacters, runNewLine, runSpeaker, speechExt } from './state.ts';

/** Abaixo desta altura (px) a aba põe tudo numa linha (a altura padrão das Anotações é pequena). */
export const LINE_COMPACT_PX = 120;
/** Espera sem digitar antes de despachar (ms) — a mesma das Anotações e do texto no palco. */
export const LINE_IDLE_MS = 500;
const FADE_PX = 32;

/** Cores rápidas da ênfase (a cor do trecho vence a tinta do falante). */
const EMPHASIS_COLORS: readonly { name: string; color: string }[] = [
  { name: 'Vermelho', color: '#C0392B' },
  { name: 'Azul', color: '#1F5FBF' },
  { name: 'Verde', color: '#2E7D32' },
  { name: 'Laranja', color: '#D35400' },
  { name: 'Roxo', color: '#7B4FB0' },
];
const HIGHLIGHTS: readonly { name: string; color: string }[] = [
  { name: 'Amarelo', color: '#FFF176' },
  { name: 'Verde-claro', color: '#C5E1A5' },
  { name: 'Rosa', color: '#F8BBD0' },
];

const NO_CHARACTERS: readonly Character[] = Object.freeze([]);
const NO_RUNS: readonly LineRun[] = Object.freeze([]);

/** Último pedido de foco já atendido, por store (a aba pode montar DEPOIS do pedido). */
const focusConsumed = new WeakMap<EditorStore, number>();

const useStyles = makeStyles({
  pane: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
    minHeight: 0,
    overflow: 'hidden',
  },
  compact: { flexDirection: 'row', alignItems: 'stretch' },
  bar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '4px',
    padding: '3px 6px',
    flexShrink: 0,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  label: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, marginRight: '2px' },
  chip: {
    minWidth: 'auto',
    height: '26px',
    padding: '0 8px',
    gap: '5px',
    fontWeight: tokens.fontWeightRegular,
    // no toque, por CIMA da área de toque estendida do seletor da barra de status (a dele cresce 22 px para cima e,
    // com a área baixa de 25 px do celular deitado, cobria os botões desta linha — achado no Edge)
    '@media (pointer: coarse)': { height: '44px', padding: '0 12px', position: 'relative', zIndex: 2 },
  },
  mark: {
    minWidth: '28px',
    height: '26px',
    padding: '0 6px',
    '@media (pointer: coarse)': { minWidth: '44px', height: '44px', position: 'relative', zIndex: 2 },
  },
  // botão só com ícone (Personagens…): o ícone de 20 px + o padding não cabiam nos 28 px de `mark` (cortava 3 px)
  iconButton: { minWidth: '32px', padding: '0 5px' },
  dot: {
    width: '12px',
    height: '12px',
    borderRadius: '50%',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    flexShrink: 0,
  },
  key: { fontSize: tokens.fontSizeBase100, color: 'inherit', opacity: 0.75 },
  spacer: { flexGrow: 1 },
  sep: { width: '1px', alignSelf: 'stretch', backgroundColor: tokens.colorNeutralStroke2, margin: '2px 2px' },
  field: { flexGrow: 1, minHeight: 0, minWidth: 0, margin: '4px 6px' },
  // na linha única o campo parte de 240 px e divide o que sobra com os falantes (antes ele crescia pelo texto e,
  // a 1024 px, a faixa dos personagens ficava com ~40 px — só "Narr…" à vista)
  fieldCompact: {
    flexBasis: '240px',
    flexShrink: 1,
    minWidth: '160px',
    margin: '2px 4px',
    '& .ProseMirror': { fontSize: tokens.fontSizeBase300, lineHeight: '1.3', paddingTop: '1px', paddingBottom: '1px' },
  },
  side: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '0 4px',
    flex: '0 1 auto',
    minWidth: 0,
    // (a F5 tem mais na linha — Mais ▾ e o alcance —: os personagens ganham mais da largura que a v0)
    maxWidth: '72%',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  scroller: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    flex: '0 1 auto',
    minWidth: 0,
    height: '100%',
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollbarWidth: 'thin',
  },
  moreRight: { maskImage: `linear-gradient(to right, #000 calc(100% - ${FADE_PX}px), transparent)` },
  fit: {
    flexShrink: 0,
    height: '100%',
    maxHeight: '26px',
    minHeight: 0,
    whiteSpace: 'nowrap',
    '@media (pointer: coarse)': { height: '100%', maxHeight: '44px' },
  },
  strip: {
    padding: '2px 6px',
    overflowX: 'auto',
    flexShrink: 0,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  warn: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorPaletteDarkOrangeForeground1,
    backgroundColor: tokens.colorPaletteYellowBackground1,
    padding: '2px 8px',
  },
  empty: {
    padding: '8px 12px',
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForeground3,
    display: 'flex',
    gap: '8px',
    alignItems: 'center',
    alignContent: 'flex-start',
    flexWrap: 'wrap',
    // W18 (avancado-09): o painel de baixo é baixo (1366×768 com o painel de tarefas aberto): o que não cabe rola —
    // antes ficava embaixo da barra de status e o clique no botão caía no "Aplicar a ▾" dela
    flex: '1 1 auto',
    minHeight: 0,
    overflowY: 'auto',
  },
  stepText: { flex: '1 1 260px', minWidth: 0 },
});

interface Pending {
  slide: SlideId;
  epoch: number;
  runs: LineRun[];
}

/** Teclas das ênfases pelo PERFIL (as mesmas do texto do palco — `text.commands.ts`). */
function markKeysFor(profile: 'pt' | 'en'): Partial<Record<LineMark, readonly string[]>> {
  const get = (id: string): readonly string[] => {
    const c = TEXT_COMMANDS.find((x) => x.id === id);
    return c ? keysOf(c, profile) : [];
  };
  return { bold: get('text.bold'), italic: get('text.italic'), underline: get('text.underline') };
}

/** Objetos do PALCO (não do layout) que podem receber o balão, com o nome. */
function anchorChoices(store: EditorStore, slide: SlideId): { id: ObjectId; name: string }[] {
  const doc = store.getState().doc;
  const r = doc ? resolvedOf(doc, slide) : null;
  if (!r) return [];
  const out: { id: ObjectId; name: string }[] = [];
  forEachObject(r.slide.objects, (o) => {
    if (r.layoutObjects.has(o.id) || o.kind === 'media' || o.kind === 'hotspot') return;
    out.push({ id: o.id, name: o.name || o.id });
  });
  return out;
}

export function LinePane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const slide = useEditor((s) => s.selection.slide);
  const raw = useEditor((s) => (s.selection.slide ? s.doc?.slides[s.selection.slide] : undefined));
  const characters = useEditor((s) => s.doc?.project.characters ?? NO_CHARACTERS);
  const layouts = useEditor((s) => s.doc?.project.layouts);
  const profile = useEditor((s) => s.view.keyboardProfile);
  const focusSeq = useEditor((s) => speechExt(s.view).focus ?? 0);
  const editor = useRef<LineEditorHandle | null>(null);
  const pending = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [flushes, setFlushes] = useState(0);
  const [format, setFormat] = useState<LineFormatState>({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
  });

  const info = useMemo(() => {
    const doc = env.store.getState().doc;
    if (!doc || !slide) return null;
    const mode = speechModeOf(doc, slide);
    const r = resolvedOf(doc, slide);
    return { mode, resolved: r?.line ?? null, behavior: r?.behavior ?? null, layout: r?.layout ?? null };
    // o resolvido muda com o slide cru, os personagens e os layouts
  }, [env, slide, raw, characters, layouts]);

  const line = raw?.line ?? null;
  const runs = line?.runs ?? NO_RUNS;
  const hasLine = line !== null;
  const markKeys = useMemo(() => markKeysFor(profile), [profile]);

  // área baixa: tudo numa linha
  const root = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? 0;
      if (h > 0) setCompact(h < LINE_COMPACT_PX);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasLine]);

  // pedido de foco (Nova Fala por Ctrl+Enter no palco/miniaturas; W19, "Escrever fala neste slide"): também quando a
  // aba MONTA por causa dele. W19 (autor-04): logo depois, a área baixa mede a altura e pode passar ao modo compacto — o
  // campo muda de lugar (remonta) e o foco caía no BODY (o que se digitava sumia): no 1º segundo, o campo que remonta
  // sem ninguém com o foco recebe o foco de novo
  const focusUntil = useRef(0);
  useEffect(() => {
    if (!hasLine) return;
    if (focusSeq > (focusConsumed.get(env.store) ?? 0)) {
      focusConsumed.set(env.store, focusSeq);
      focusUntil.current = Date.now() + 1000;
      editor.current?.focus(true);
      return;
    }
    const active = typeof document === 'undefined' ? null : document.activeElement;
    if (Date.now() < focusUntil.current && (!active || active === document.body)) editor.current?.focus(true);
  }, [env, focusSeq, hasLine, slide, compact]);

  // edição pendente
  useEffect(() => {
    const store = env.store;
    const flush = (): void => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const p = pending.current;
      pending.current = null;
      if (!p) return;
      setFlushes((n) => n + 1);
      const st = store.getState();
      if (st.epoch !== p.epoch || !st.doc?.slides[p.slide]?.line) return;
      const doc = st.doc;
      const measurer = browserMeasurer(doc, env.assets);
      let result;
      try {
        result = measureLineFits(doc, p.slide, p.runs, measurer);
      } finally {
        measurer?.dispose();
      }
      const ok = st.dispatch(
        setLineText,
        { slide: p.slide, runs: p.runs, ...(Object.keys(result.fits).length ? { fits: result.fits } : {}) },
        { coalesceKey: `line:${p.slide}` },
      );
      if (ok && result.overflow.length) {
        st.notify('warning', overflowWarning(doc, result.overflow, anyNvl(doc, result.overflow)));
      }
    };
    const unregister = store.getState().registerFlush(flush);
    return () => {
      flush();
      unregister();
    };
  }, [env]);

  const onChange = useCallback(
    (next: LineRun[]): void => {
      if (!slide) return;
      pending.current = { slide, epoch: env.store.getState().epoch, runs: next };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => env.store.getState().flushPending(), LINE_IDLE_MS);
    },
    [env, slide],
  );

  const onKey = useCallback(
    (key: string, e: KeyboardEvent): boolean => {
      if (key === 'Enter' || key === 'Ctrl+Enter') {
        if (!e.repeat) runNewLine(env);
        return true;
      }
      if (SELECT_ALL_KEYS[env.store.getState().view.keyboardProfile].includes(key)) {
        editor.current?.selectAll();
        return true;
      }
      const m = /^Ctrl\+([1-9])$/.exec(key);
      if (m) {
        runSpeaker(env, Number(m[1]) - 1);
        return true;
      }
      if (key === 'Ctrl+Z') {
        env.store.getState().undo();
        return true;
      }
      if (key === 'Ctrl+Y' || key === 'Ctrl+Shift+Z') {
        env.store.getState().redo();
        return true;
      }
      return false;
    },
    [env],
  );

  // a faixa dos personagens (área baixa): o atual à vista; a roda rola na horizontal
  const scroller = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  const measureMore = useCallback((): void => {
    const el = scroller.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !compact || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureMore);
    ro.observe(el);
    return () => ro.disconnect();
  }, [compact, measureMore]);
  const onWheel = useCallback((e: WheelEvent<HTMLDivElement>): void => {
    const el = e.currentTarget;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
  }, []);

  if (!slide || !info) return <div className={styles.pane} />;
  const speakerId = line?.speaker ?? null;
  const tight = compact && hasLine;
  const dispatch = env.store.getState().dispatch;
  const behavior = info.behavior;
  const accumulating = behavior === 'nvl' || behavior === 'chat';
  const hidden = line?.name === '???';
  const side = line?.side ?? null;
  const doc = env.store.getState().doc;
  const expr = doc && hasLine ? lineExpressionTarget(doc, slide) : null;
  const exprChar = expr?.characters[0] ?? null;
  const anchorName = (() => {
    const a = line?.anchor;
    if (!a || !doc) return null;
    const o = readObject(doc, slide, a);
    return o ? o.name || a : a;
  })();
  const anchorAuto =
    !!doc && hasLine && behavior === 'balloon' && line?.anchor === defaultAnchor(doc, slide, speakerId);

  const chips = [
    <Tooltip
      key="__narration"
      content="Narração: a fala sem personagem (o nome e o retrato somem)."
      relationship="description"
    >
      <Button
        size="small"
        appearance={hasLine && speakerId === null ? 'primary' : 'subtle'}
        className={mergeClasses(styles.chip, tight && styles.fit)}
        aria-pressed={hasLine && speakerId === null}
        data-testid="speech-narration"
        disabled={!hasLine}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runSpeaker(env, null)}
      >
        Narração
      </Button>
    </Tooltip>,
    ...characters.slice(0, SPEAKER_KEYS).map((c, i) => {
      const current = speakerId === c.id;
      return (
        <Tooltip
          key={c.id}
          content={`${c.name} fala aqui: nome, cor e retrato vêm do personagem (Ctrl+${i + 1}).`}
          relationship="description"
        >
          <Button
            size="small"
            appearance={current ? 'primary' : 'subtle'}
            // (sem negrito no atual: a largura do botão não muda e a linha não pula ao trocar o falante)
            className={mergeClasses(styles.chip, tight && styles.fit)}
            aria-pressed={current}
            aria-keyshortcuts={`Control+${i + 1}`}
            data-testid={`speech-speaker-${i + 1}`}
            disabled={!hasLine}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runSpeaker(env, i)}
          >
            <span className={styles.dot} style={{ backgroundColor: c.color ?? 'transparent' }} aria-hidden />
            {c.name}
            {tight ? null : <span className={styles.key}>Ctrl+{i + 1}</span>}
          </Button>
        </Tooltip>
      );
    }),
  ];

  const newLineButton = (
    <Tooltip
      content="Próxima fala: vinculada a esta (o que você vê em cima), com o mesmo falante (Enter)."
      relationship="description"
    >
      <Button
        size="small"
        appearance="subtle"
        className={mergeClasses(styles.chip, tight && styles.fit)}
        data-testid="speech-new-line"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runNewLine(env)}
      >
        Nova Fala
      </Button>
    </Tooltip>
  );

  const charactersButton = (
    <Tooltip content="Personagens… Nome, cor, imagens e lado de cada personagem." relationship="label">
      <Button
        size="small"
        appearance="subtle"
        icon={<PeopleEditRegular />}
        className={mergeClasses(styles.mark, styles.iconButton, tight && styles.fit)}
        data-testid="speech-characters"
        onClick={() => openCharacters(env.store)}
      />
    </Tooltip>
  );

  const toggleMark = (m: LineMark): void => editor.current?.toggle(m);
  const markButton = (m: LineMark, label: string, glyph: string, style: CSSProperties) => (
    <Tooltip key={m} content={label} relationship="label">
      <Button
        size="small"
        appearance={format[m] ? 'primary' : 'subtle'}
        aria-pressed={format[m]}
        className={styles.mark}
        data-testid={`speech-mark-${m}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => toggleMark(m)}
        style={style}
      >
        {glyph}
      </Button>
    </Tooltip>
  );

  // o texto MOSTRADO muda sem digitar (o "Nome: " do inline/NVL, as páginas NVL, a vaga do lado): o ajuste é medido
  // de novo e gravado na MESMA entrada (`refit.ts`)
  const setSide = (v: 'left' | 'right' | null): void =>
    void dispatchRefitting(env, setLineSide, { slides: [slide], side: v }, [slide]);
  const setHidden = (on: boolean): void =>
    void dispatchRefitting(env, setLineMeta, { slides: [slide], name: on ? '???' : null }, [slide]);
  const setClear = (on: boolean): void =>
    void dispatchRefitting(env, setLineMeta, { slides: [slide], clear: on }, [slide]);
  const setAnchor = (id: ObjectId | null): void => void dispatch(setLineMeta, { slides: [slide], anchor: id });

  const onMoreCheck: MenuProps['onCheckedValueChange'] = (_e, d) => {
    const on = d.checkedItems;
    if (d.name === 'marks') {
      for (const m of ['bold', 'italic', 'underline', 'strike'] as const)
        if (on.includes(m) !== format[m]) toggleMark(m);
    } else if (d.name === 'name') setHidden(on.includes('hidden'));
    else if (d.name === 'side') setSide(on[0] === 'left' ? 'left' : on[0] === 'right' ? 'right' : null);
    else if (d.name === 'page') setClear(on.includes('clear'));
  };
  const checked: Record<string, string[]> = {
    marks: (['bold', 'italic', 'underline', 'strike'] as const).filter((m) => format[m]),
    name: hidden ? ['hidden'] : [],
    side: [side ?? 'auto'],
    page: line?.clear ? ['clear'] : [],
  };
  const moreMenu = (
    <Menu checkedValues={checked} onCheckedValueChange={onMoreCheck}>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip
          content="Mais da fala: ênfase, nome escondido, lado, página nova, balão, expressão."
          relationship="label"
        >
          <Button
            size="small"
            appearance="subtle"
            className={mergeClasses(styles.chip, tight && styles.fit)}
            data-testid="speech-more"
            disabled={!hasLine}
          >
            Mais ▾
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <MenuGroup>
            <MenuGroupHeader>Ênfase do trecho</MenuGroupHeader>
            <MenuItemCheckbox name="marks" value="bold">
              Negrito
            </MenuItemCheckbox>
            <MenuItemCheckbox name="marks" value="italic">
              Itálico
            </MenuItemCheckbox>
            <MenuItemCheckbox name="marks" value="underline">
              Sublinhado
            </MenuItemCheckbox>
            <MenuItemCheckbox name="marks" value="strike">
              Tachado
            </MenuItemCheckbox>
          </MenuGroup>
          <MenuDivider />
          <MenuItemCheckbox name="name" value="hidden">
            Nome escondido ("???")
          </MenuItemCheckbox>
          <MenuGroup>
            <MenuGroupHeader>Lado da fala</MenuGroupHeader>
            <MenuItemRadio name="side" value="auto">
              O do personagem
            </MenuItemRadio>
            <MenuItemRadio name="side" value="left">
              Esquerda
            </MenuItemRadio>
            <MenuItemRadio name="side" value="right">
              Direita
            </MenuItemRadio>
          </MenuGroup>
          {accumulating ? (
            <MenuItemCheckbox name="page" value="clear">
              Página nova (as falas de cima saem)
            </MenuItemCheckbox>
          ) : null}
          {behavior === 'balloon' ? (
            <MenuItem onClick={() => setAnchor(null)}>Balão: apontar para quem fala (automático)</MenuItem>
          ) : null}
          {exprChar ? <MenuItem onClick={() => openExpression(env.store, [slide])}>Expressão da fala…</MenuItem> : null}
        </MenuList>
      </MenuPopover>
    </Menu>
  );

  const anchorMenu =
    behavior === 'balloon' && hasLine ? (
      <Menu>
        <MenuTrigger disableButtonEnhancement>
          <Tooltip
            content="Para onde o balão aponta. Automático = o sprite de quem fala (ninguém precisa escolher fala a fala)."
            relationship="description"
          >
            <Button size="small" appearance="subtle" className={styles.chip} data-testid="speech-anchor">
              {`Balão: ${anchorName ?? 'sem objeto'}${anchorAuto ? ' (automático)' : ''} ▾`}
            </Button>
          </Tooltip>
        </MenuTrigger>
        <MenuPopover>
          <MenuList>
            <MenuItem onClick={() => setAnchor(null)}>Automático (quem fala)</MenuItem>
            <MenuDivider />
            {anchorChoices(env.store, slide).map((o) => (
              <MenuItem key={o.id} onClick={() => setAnchor(o.id)}>
                {o.name}
              </MenuItem>
            ))}
          </MenuList>
        </MenuPopover>
      </Menu>
    ) : null;

  const sideButtons = (
    <>
      <span className={styles.label}>Lado:</span>
      {(
        [
          ['auto', 'Personagem', null],
          ['left', 'Esq.', 'left'],
          ['right', 'Dir.', 'right'],
        ] as const
      ).map(([k, label, v]) => (
        <Button
          key={k}
          size="small"
          appearance={(side ?? 'auto') === k ? 'primary' : 'subtle'}
          aria-pressed={(side ?? 'auto') === k}
          className={styles.chip}
          data-testid={`speech-side-${k}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setSide(v)}
        >
          {label}
        </Button>
      ))}
    </>
  );

  const field = hasLine ? (
    <LineEditor
      ref={editor}
      runs={runs}
      resetKey={`${slide}:${flushes}`}
      onChange={onChange}
      onKey={onKey}
      markKeys={markKeys}
      shortcut={(e) => shortcutOf(e)}
      onBlur={() => env.store.getState().flushPending()}
      onFormat={setFormat}
      placeholder="Escreva a fala. Enter = próxima fala · Shift+Enter = quebra de linha · Ctrl+1…9 = falante"
      ariaLabel="Fala"
      testId="speech-text"
      className={mergeClasses(styles.field, tight && styles.fieldCompact)}
    />
  ) : null;

  const warning =
    info.mode.kind === 'orphan' ? (
      <div className={styles.warn} role="status">
        Esta fala não aparece no palco: o slide não tem layout de jogo com lugar para a fala (Página Inicial › Layout
        ▾).
      </div>
    ) : null;

  if (!hasLine) {
    return (
      <div className={styles.pane} data-testid="speech-pane" data-speech-mode="step">
        <div className={styles.empty}>
          {/* W18 (avancado-09): os botões PRIMEIRO (sempre à vista no painel baixo); a explicação depois */}
          <Button
            size="small"
            data-testid="speech-add-line"
            onClick={() => {
              // W19 (autor-04): o botão promete escrever — o cursor vai para o campo da fala (antes ficava no BODY e
              // o que se digitava em seguida sumia)
              if (dispatch(addLineHere, { slide })) focusSpeechPane(env.store);
            }}
          >
            Escrever fala neste slide
          </Button>
          {newLineButton}
          <span className={styles.stepText}>
            Passo de encenação: este slide não tem fala (as vagas do layout somem nele e os personagens podem se mexer
            com Morph).
          </span>
        </div>
      </div>
    );
  }

  if (tight) {
    return (
      <div
        ref={root}
        className={mergeClasses(styles.pane, styles.compact)}
        data-testid="speech-pane"
        data-speech-mode="line"
        data-compact="1"
      >
        {field}
        <div className={styles.side} role="toolbar" aria-label="Falante">
          {newLineButton}
          <div
            ref={scroller}
            className={mergeClasses(styles.scroller, more && styles.moreRight)}
            data-testid="speech-speakers"
            onWheel={onWheel}
            onScroll={measureMore}
          >
            {chips}
          </div>
          {moreMenu}
          <ScopeMenu store={env.store} look="compact" always />
          {charactersButton}
        </div>
      </div>
    );
  }

  return (
    <div ref={root} className={styles.pane} data-testid="speech-pane" data-speech-mode="line">
      <div className={styles.bar} role="toolbar" aria-label="Falante">
        <span className={styles.label}>Falante:</span>
        {chips}
        {charactersButton}
        <span className={styles.sep} aria-hidden />
        <Tooltip
          content='Nome escondido: a fala mostra "???" no lugar do nome do personagem.'
          relationship="description"
        >
          <Button
            size="small"
            appearance={hidden ? 'primary' : 'subtle'}
            aria-pressed={hidden}
            className={styles.chip}
            data-testid="speech-hidden-name"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setHidden(!hidden)}
          >
            ???
          </Button>
        </Tooltip>
        {sideButtons}
        {accumulating ? (
          <Tooltip content="Página nova: as falas de cima saem da caixa a partir desta." relationship="description">
            <Button
              size="small"
              appearance={line?.clear ? 'primary' : 'subtle'}
              aria-pressed={!!line?.clear}
              className={styles.chip}
              data-testid="speech-page-break"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setClear(!line?.clear)}
            >
              Página nova
            </Button>
          </Tooltip>
        ) : null}
        {anchorMenu}
        <span className={styles.spacer} />
        <ScopeMenu store={env.store} look="small" always />
        {newLineButton}
      </div>
      <div className={styles.bar} role="toolbar" aria-label="Ênfase">
        {markButton('bold', 'Negrito', 'N', { fontWeight: 700 })}
        {markButton('italic', 'Itálico', 'I', { fontStyle: 'italic' })}
        {markButton('underline', 'Sublinhado', 'S', { textDecoration: 'underline' })}
        {markButton('strike', 'Tachado', 'T', { textDecoration: 'line-through' })}
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button size="small" appearance="subtle" className={styles.chip} data-testid="speech-color">
              Cor ▾
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem onClick={() => editor.current?.setColor('color', null)}>A cor do layout (sem cor)</MenuItem>
              {EMPHASIS_COLORS.map((c) => (
                <MenuItem
                  key={c.color}
                  onClick={() => editor.current?.setColor('color', c.color)}
                  icon={<span className={styles.dot} style={{ backgroundColor: c.color }} />}
                >
                  {c.name}
                </MenuItem>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button size="small" appearance="subtle" className={styles.chip} data-testid="speech-highlight">
              Realce ▾
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem onClick={() => editor.current?.setColor('highlight', null)}>Sem realce</MenuItem>
              {HIGHLIGHTS.map((c) => (
                <MenuItem
                  key={c.color}
                  onClick={() => editor.current?.setColor('highlight', c.color)}
                  icon={<span className={styles.dot} style={{ backgroundColor: c.color }} />}
                >
                  {c.name}
                </MenuItem>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
        {exprChar ? (
          <>
            <span className={styles.sep} aria-hidden />
            <span className={styles.label}>Expressão de {exprChar.name}:</span>
          </>
        ) : null}
      </div>
      {exprChar && expr ? (
        <div className={styles.strip} data-testid="speech-expressions">
          <ExpressionStrip
            character={exprChar}
            current={expr.current(exprChar)}
            keys={quickImageKeys(exprChar, expr.current(exprChar))}
            label={`Expressão de ${exprChar.name} nesta fala`}
            onPick={(key) => void dispatch(setLineExpression, { slides: [slide], expression: key })}
          />
        </div>
      ) : null}
      {warning}
      {field}
    </div>
  );
}
