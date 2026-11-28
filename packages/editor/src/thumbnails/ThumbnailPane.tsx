/**
 * Faixa de miniaturas (docs/EDITOR.md §3.3, §6): VIRTUALIZADA (só as linhas visíveis existem),
 * capítulos e seções recolhíveis, número do slide (riscado se oculto, como no PowerPoint), estrela
 * quando o slide tem animação/transição, NOME do slide embaixo da miniatura, dica com a posição
 * original no .pptm ("era 705 no .pptm"), clique/Ctrl/Shift para selecionar.
 *
 * ARRASTAR para reordenar (E04): segurar uma miniatura e arrastar move a seleção inteira (ou só
 * ela, se não estava selecionada) para a linha indicadora — inclusive para outra seção ou
 * capítulo, com rolagem automática perto das bordas; Esc cancela; soltar no lugar não muda nada.
 * O destino vem das LINHAS (`drag.ts`), não dos elementos montados. Um comando (`moveSlides`) =
 * um desfazer; depois, o aviso dos links relativos que mudaram de destino.
 *
 * Cada miniatura é o slide de verdade (`SlideThumb`: render `still`, fila com orçamento por
 * quadro, cache LRU). Depois de abrir, o índice de texto do Localizar é aquecido em fatias.
 * Shift+F10/tecla Menu com o foco na faixa abrem o menu junto do slide ativo (`keyboard-menu.ts`).
 *
 * F5 (ponto de extensão — `ext.ts`, `strip-layers.tsx`): CAMADAS de outras tarefas (`src/**\/*.strip.tsx`
 * — zonas de música da V06, selos e blocos da V09) reservam calhas ao lado das miniaturas, desenham por
 * cima/por baixo das linhas, põem selos nas molduras e reescrevem as linhas (bloco recolhido = UMA linha
 * `custom` desenhada pela camada; a faixa continua dona da rolagem, do arrastar e de seguir o ativo).
 */
import { makeStyles, mergeClasses, Spinner, tokens } from '@fluentui/react-components';
import type { ChapterId, SectionId, Slide, SlideId } from '@vnbobo/format';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../app/env.tsx';
import {
  CONTEXT_MENU_EXT,
  handleContextMenu,
  openContextMenu,
  type OpenContextMenu,
} from '../app/menus/ContextMenu.tsx';
import { OFFICE_COLORS } from '../app/theme.ts';
import { isFullyLoaded, orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { dropTarget, type DropTarget } from './drag.ts';
import { stripGeometry, type StripBadge, type StripLayerDef, type StripSpan } from './ext.ts';
import {
  STRIP_LAYER_DEFS,
  StripBadges,
  StripLayers,
  useStripBadges,
  useStripGutterOff,
  useStripRows,
} from './strip-layers.tsx';
import { menuPointNear, slideElementIn, useKeyboardMenuMark } from './keyboard-menu.ts';
import { namedSlides, slideName, slideTooltip } from './names.ts';
import { SCROLL_HOLD_MS, thumbnailQueue } from './queue.ts';
import { SlideThumb } from './SlideThumb.tsx';
import { sectionActions, setCurrentSection } from './sections.ts';
import { warmTextIndex } from './text-index.ts';
import { useSlideDrag } from './useSlideDrag.ts';
import {
  buildRows,
  followActive,
  rowMetrics,
  rowOffsets,
  rowOfSlide,
  visibleRange,
  type CustomRow,
  type FollowMemo,
  type RowMetrics,
  type ThumbRow,
} from './virtual.ts';

/** Largura fixa ao lado da miniatura: recuo 4 + número 28 + espaço 4 (esquerda) e 8 (direita). */
const ROW_CHROME = 44;
/** Da borda esquerda da linha até a moldura (recuo + número + espaço). */
const FRAME_X = 36;

const useStyles = makeStyles({
  pane: {
    position: 'relative',
    height: '100%',
    overflowY: 'auto',
    overflowX: 'hidden',
    backgroundColor: OFFICE_COLORS.ribbon,
    outline: 'none',
    // sem seleção de TEXTO na faixa: o Shift+clique estendia a seleção do navegador sobre as
    // linhas e o arrasto seguinte virava um arrasto nativo de texto (`dragstart` → o ponteiro é
    // cancelado e os slides não se movem) — achado no Edge pelo cenário do E04
    userSelect: 'none',
  },
  dragging: { cursor: 'grabbing' },
  row: { position: 'absolute', left: 0, right: 0, display: 'flex', boxSizing: 'border-box' },
  chapter: {
    alignItems: 'center',
    padding: '0 8px',
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase300,
    borderBottom: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    backgroundColor: OFFICE_COLORS.titleBar,
    cursor: 'default',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  },
  section: {
    alignItems: 'center',
    gap: '4px',
    padding: '0 8px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  sectionTitle: { overflow: 'hidden', textOverflow: 'ellipsis' },
  slideRow: { alignItems: 'flex-start', padding: '6px 8px 8px 4px', gap: '4px', cursor: 'pointer' },
  dragged: { opacity: 0.45 },
  number: {
    width: '28px',
    flexShrink: 0,
    textAlign: 'right',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: '2px',
  },
  hiddenNumber: { textDecoration: 'line-through' },
  star: { color: tokens.colorNeutralForeground3, fontSize: '10px' },
  body: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  frame: {
    position: 'relative',
    overflow: 'hidden',
    border: `1px solid ${OFFICE_COLORS.thumbBorder}`,
    backgroundColor: '#000',
    flexShrink: 0,
  },
  frameSelected: { outline: `3px solid ${OFFICE_COLORS.thumbSelected}`, outlineOffset: '0px' },
  frameActive: { outline: `3px solid ${OFFICE_COLORS.thumbSelected}`, outlineOffset: '1px' },
  frameHidden: { opacity: 0.5 },
  caption: {
    height: '16px',
    lineHeight: '16px',
    marginTop: '3px',
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  loading: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  dropLine: {
    position: 'absolute',
    left: '4px',
    right: '4px',
    height: '3px',
    marginTop: '-1px',
    borderRadius: '2px',
    backgroundColor: tokens.colorBrandBackground,
    pointerEvents: 'none',
    zIndex: 2,
  },
  badge: {
    position: 'fixed',
    zIndex: 1000,
    pointerEvents: 'none',
    padding: '2px 8px',
    borderRadius: '10px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForegroundOnBrand,
    backgroundColor: tokens.colorBrandBackground,
    boxShadow: tokens.shadow8,
    whiteSpace: 'nowrap',
  },
});

/** Linha de slide (miniatura + número + nome). */
function SlideRowView({
  row,
  top,
  doc,
  width,
  selected,
  active,
  dragged,
  onClick,
  onPointerDown,
  onContextMenu,
  gutters,
  badges,
}: {
  row: Extract<ThumbRow, { kind: 'slide' }>;
  top: number;
  doc: EditorDoc;
  width: number;
  selected: boolean;
  active: boolean;
  dragged: boolean;
  onClick: (e: MouseEvent, id: SlideId) => void;
  onPointerDown: (e: ReactPointerEvent, id: SlideId) => void;
  onContextMenu: (id: SlideId) => void;
  /** Calhas das camadas (F5): px reservados à esquerda e à direita. */
  gutters: { start: number; end: number };
  /** Selos das camadas (F5) no canto da moldura. */
  badges: readonly StripBadge[] | null;
}) {
  const styles = useStyles();
  // o slide VISTO (F5: o vinculado resolvido — a miniatura muda quando a base muda)
  const slide: Slide | null = viewSlide(doc, row.slide);
  const animated = !!slide && (!!slide.transition || !!slide.timeline?.main.length);
  const thumbH = row.height - 14 - (row.named ? 19 : 0);
  const name = row.named ? slideName(doc, row.slide) : null;
  // os selos das camadas ("vinculada a 1", "base de 5") também no nome acessível: o `aria-label` cobre o
  // conteúdo da linha e o leitor de tela não os ouvia (W9, pedido 2 da V09)
  const label = `${name ? `Slide ${row.number}: ${name}` : `Slide ${row.number}`}${
    badges?.length ? ` (${badges.map((b) => b.label).join(', ')})` : ''
  }`;
  return (
    <div
      className={mergeClasses(styles.row, styles.slideRow, dragged && styles.dragged)}
      style={{
        top,
        height: row.height,
        ...(gutters.start ? { paddingLeft: 4 + gutters.start } : {}),
        ...(gutters.end ? { paddingRight: 8 + gutters.end } : {}),
      }}
      role="option"
      aria-selected={selected}
      aria-label={label}
      title={slideTooltip(doc, row.slide)}
      data-slide={row.slide}
      data-menu="thumbnails"
      onClick={(e) => onClick(e, row.slide)}
      onPointerDown={(e) => onPointerDown(e, row.slide)}
      onContextMenu={() => onContextMenu(row.slide)}
    >
      <div className={styles.number}>
        <span className={slide?.hidden ? styles.hiddenNumber : undefined}>{row.number}</span>
        {animated ? (
          <span className={styles.star} title="Tem transição ou animação">
            ★
          </span>
        ) : null}
      </div>
      <div className={styles.body} style={{ width }}>
        <div
          className={mergeClasses(
            styles.frame,
            selected && styles.frameSelected,
            active && styles.frameActive,
            slide?.hidden && styles.frameHidden,
          )}
          style={{ width, height: thumbH }}
        >
          {slide ? (
            <SlideThumb slide={slide} stage={doc.project.stage} fonts={doc.project.fonts} width={width} />
          ) : (
            <div className={styles.loading}>
              <Spinner size="tiny" />
            </div>
          )}
          {badges?.length ? <StripBadges badges={badges} /> : null}
        </div>
        {name ? (
          <div className={styles.caption} data-testid="slide-name">
            {name}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ThumbnailPane({
  layers = STRIP_LAYER_DEFS,
}: {
  /** Camadas (testes); padrão: as recolhidas (`src/**\/*.strip.tsx`). A lista não muda na vida da faixa. */
  layers?: readonly StripLayerDef[];
} = {}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const project = useEditor((s) => s.doc?.project ?? null);
  const doc = useEditor((s) => s.doc);
  const slides = doc?.slides ?? null;
  const selection = useEditor((s) => s.selection);
  const collapsed = useEditor((s) => s.view.collapsed);
  const pane = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 220, h: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const registry = useUiRegistries()?.commands ?? null;
  const keyMenu = useKeyboardMenuMark();

  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    const measure = (): void => setSize({ w: el.clientWidth || 220, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // calhas das camadas (F5): a miniatura encolhe para caber
  const gutterOff = useStripGutterOff(layers);
  const geo = useMemo(() => stripGeometry(layers, size.w, gutterOff), [layers, size.w, gutterOff]);
  const thumbW = Math.max(60, Math.min(size.w, 600) - ROW_CHROME - geo.start - geo.end);
  const metrics = useMemo(() => (project ? rowMetrics(thumbW, project.stage) : null), [project, thumbW]);
  const named = useMemo(() => namedSlides(slides), [slides]);
  const baseRows = useMemo(
    () => (project && metrics ? buildRows(project, new Set(collapsed), metrics, named) : []),
    [project, collapsed, metrics, named],
  );
  // camadas que reescrevem as linhas (blocos recolhidos — F5); sem camadas, as mesmas
  const rowsCtx = useMemo(() => (doc && metrics ? { doc, metrics } : null), [doc, metrics]);
  const rows = useStripRows(layers, baseRows, rowsCtx);
  const badgesOf = useStripBadges(layers);
  const layerById = useMemo(() => new Map(layers.map((l) => [l.id, l] as const)), [layers]);
  const { offsets, total } = useMemo(() => rowOffsets(rows), [rows]);
  const viewportH = size.h || 900;
  const [from, to] = visibleRange(offsets, rows, scrollTop, viewportH);

  // rola até o slide ativo quando ELE muda (teclado, PageDown, Localizar, abrir com ?slide=) — não
  // quando se recolhe/expande uma seção: aí o cabeçalho clicado fica parado (`followActive`)
  const follow = useRef<FollowMemo | null>(null);
  const anchor = useRef<{ key: string; screenY: number } | null>(null);
  useLayoutEffect(() => {
    const el = pane.current;
    const a = anchor.current;
    anchor.current = null;
    if (!el || drag) return;
    const r = followActive(follow.current, {
      slide: selection.slide,
      collapsed,
      rows,
      offsets,
      total,
      active: selection.slide ? rowOfSlide(rows, selection.slide) : -1,
      scrollTop: el.scrollTop,
      // a do último evento de rolagem: com a faixa mais estreita o navegador já prendeu `el.scrollTop` no total novo
      lastScrollTop: scrollTop,
      viewport: viewportH,
      anchor: a ? { row: rows.findIndex((x) => x.key === a.key), screenY: a.screenY } : null,
    });
    follow.current = r.memo;
    if (r.scrollTop !== el.scrollTop) {
      el.scrollTop = r.scrollTop;
      setScrollTop(r.scrollTop);
    }
    // `drag` fora das dependências: ao soltar não pula de volta
  }, [selection.slide, collapsed, rows, offsets, total, viewportH]);

  // índice de texto do Localizar/SlidePicker aquecido em fatias depois de abrir/editar
  useEffect(() => {
    if (!doc || !isFullyLoaded(doc)) return;
    const ctl = new AbortController();
    const t = setTimeout(() => void warmTextIndex(doc, { signal: ctl.signal }), 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [doc]);

  // --- arrastar (destino pelas LINHAS, em coordenadas do conteúdo) ----------------------
  const geometry = useRef({ rows, offsets });
  geometry.current = { rows, offsets };
  const { drag, onItemPointerDown, consumeClick, containerHandlers } = useSlideDrag<DropTarget>({
    container: pane,
    targetAt: (_x, clientY) => {
      const el = pane.current;
      if (!el || !project) return null;
      const y = clientY - el.getBoundingClientRect().top + el.scrollTop;
      return dropTarget(project, geometry.current.rows, geometry.current.offsets, y);
    },
    onAutoScroll: setScrollTop,
  });

  if (!project || !slides || !doc) return null;
  const selectedSet = new Set(selection.slides);
  const draggedSet = new Set(drag?.ids ?? []);

  const onSlideClick = (e: MouseEvent, id: SlideId): void => {
    if (consumeClick()) return;
    const st = env.store.getState();
    st.setView({ focus: 'slides' });
    setCurrentSection(env, null);
    if (e.ctrlKey || e.metaKey) {
      const has = selectedSet.has(id);
      const next = has ? selection.slides.filter((s) => s !== id) : [...selection.slides, id];
      st.select({ slide: has ? (next[0] ?? id) : id, slides: next.length ? next : [id] });
    } else if (e.shiftKey && selection.slide) {
      const order = orderedSlideIds(project);
      const a = order.indexOf(selection.slide);
      const b = order.indexOf(id);
      const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
      st.select({ slide: id, slides: range });
    } else st.select({ slide: id, slides: [id] });
  };

  const onContextMenu = (id: SlideId): void => {
    // como o PowerPoint: botão direito num slide fora da seleção seleciona só ele
    const st = env.store.getState();
    st.setView({ focus: 'slides' });
    if (!selectedSet.has(id)) st.select({ slide: id, slides: [id] });
  };

  /**
   * Shift+F10/tecla Menu com o foco na faixa: o menu abre junto do slide ATIVO (`keyboard-menu.ts`).
   * O Shell (E03) abriria no ponto do evento, que o Chromium põe no CENTRO da faixa (medido: 115,9
   * com a célula ativa em 0,421). O botão direito do mouse segue para o Shell, que abre no clique.
   */
  const onPaneContextMenu = (e: MouseEvent): void => {
    if (!keyMenu.fromKeyboard(e) || !registry) return;
    e.stopPropagation();
    handleContextMenu(e, env.store, registry);
    const open = env.store.getState().view.ext[CONTEXT_MENU_EXT] as OpenContextMenu | undefined;
    const p = menuPointNear(slideElementIn(pane.current, env.store.getState().selection.slide));
    if (open && p) openContextMenu(env.store, open.menu, p.x, p.y);
  };

  const toggleSection = (key: string): void => {
    // o cabeçalho clicado fica parado na tela depois de recolher/expandir
    const i = rows.findIndex((r) => r.kind === 'section' && `${r.chapter}/${r.section}` === key);
    const el = pane.current;
    if (el && i >= 0) anchor.current = { key: (rows[i] as ThumbRow).key, screenY: (offsets[i] ?? 0) - el.scrollTop };
    const st = env.store.getState();
    const list = st.view.collapsed;
    st.setView({ collapsed: list.includes(key) ? list.filter((k) => k !== key) : [...list, key] });
  };

  /** Clique no cabeçalho: seleciona os slides da seção (como o PowerPoint) e a torna a "atual". */
  const selectSection = (chapter: ChapterId, section: SectionId): void => {
    const st = env.store.getState();
    st.setView({ focus: 'slides' });
    setCurrentSection(env, { chapter, section });
    const ids = project.chapters.find((c) => c.id === chapter)?.sections.find((s) => s.id === section)?.slides ?? [];
    if (ids.length) st.select({ slide: ids[0] as SlideId, slides: [...ids] });
  };

  const renderSection = (row: Extract<ThumbRow, { kind: 'section' }>, top: number) => {
    const key = `${row.chapter}/${row.section}`;
    return (
      <div
        key={row.key}
        className={mergeClasses(styles.row, styles.section)}
        style={{ top, height: row.height }}
        role="button"
        aria-expanded={!row.collapsed}
        aria-label={`Seção ${row.title}`}
        title={`${row.title} — ${row.slides} ${row.slides === 1 ? 'slide' : 'slides'} (clique: selecionar; seta: ${row.collapsed ? 'expandir' : 'recolher'}; clique duplo: renomear)`}
        data-menu="section"
        data-section={key}
        onClick={() => selectSection(row.chapter, row.section)}
        onDoubleClick={(e) => {
          e.preventDefault();
          sectionActions.rename(env, row.chapter, row.section);
        }}
        onContextMenu={() => {
          env.store.getState().setView({ focus: 'slides' });
          setCurrentSection(env, { chapter: row.chapter, section: row.section });
        }}
      >
        <span
          aria-hidden="true"
          data-testid="section-toggle"
          onClick={(e) => {
            e.stopPropagation();
            toggleSection(key);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{ padding: '0 4px', cursor: 'pointer' }}
        >
          {row.collapsed ? '▸' : '▾'}
        </span>
        <span className={styles.sectionTitle}>
          {row.title} ({row.slides})
        </span>
      </div>
    );
  };

  const renderRow = (row: ThumbRow, top: number) => {
    if (row.kind === 'chapter') {
      return (
        <div
          key={row.key}
          className={mergeClasses(styles.row, styles.chapter)}
          style={{ top, height: row.height }}
          title={row.title}
        >
          {row.title} ({row.slides})
        </div>
      );
    }
    if (row.kind === 'section') return renderSection(row, top);
    if (row.kind === 'custom') return renderCustom(row, top);
    return (
      <SlideRowView
        key={row.key}
        row={row}
        top={top}
        doc={doc}
        width={thumbW}
        selected={selectedSet.has(row.slide)}
        active={selection.slide === row.slide}
        dragged={draggedSet.has(row.slide)}
        onClick={onSlideClick}
        onPointerDown={onItemPointerDown}
        onContextMenu={onContextMenu}
        gutters={geo}
        badges={badgesOf ? badgesOf(row.slide) : null}
      />
    );
  };

  // --- camadas (F5) ------------------------------------------------------------------------
  const frame: StripSpan = { x: FRAME_X + geo.start, width: thumbW };
  const metricsNow = metrics as RowMetrics;

  /** Linha de uma camada (bloco recolhido): a faixa põe a caixa e o arrastar; a camada desenha. */
  const renderCustom = (row: CustomRow, top: number) => {
    const Row = layerById.get(row.layer)?.row;
    const ids = row.slides;
    const selected = ids.some((id) => selectedSet.has(id));
    const active = !!selection.slide && ids.includes(selection.slide);
    const first = ids[0];
    // selecionar a linha (botão direito, começar a arrastar) põe o ativo no ÚLTIMO slide dela: o que nasce
    // depois (Novo Slide, Nova Fala) nasce depois do bloco recolhido, não no meio dele (W9, pedido 8 da V09)
    const last = ids[ids.length - 1];
    return (
      <div
        key={row.key}
        className={mergeClasses(styles.row, ids.some((id) => draggedSet.has(id)) && styles.dragged)}
        style={{ top, height: row.height }}
        role="option"
        aria-selected={selected}
        data-strip-row={row.key}
        data-layer={row.layer}
        {...(first ? { 'data-slide': first, 'data-menu': 'thumbnails' } : {})}
        onContextMenu={() => {
          // o menu dos slides age sobre a seleção: botão direito num bloco fora dela seleciona o bloco
          if (!last || ids.every((id) => selectedSet.has(id))) return;
          const st = env.store.getState();
          st.setView({ focus: 'slides' });
          st.select({ slide: last, slides: [...ids] });
        }}
      >
        {Row ? (
          <Row
            row={row}
            doc={doc}
            frame={frame}
            metrics={metricsNow}
            selected={selected}
            active={active}
            startDrag={(e) => {
              if (!first || !last) return;
              const st = env.store.getState();
              if (!ids.every((id) => st.selection.slides.includes(id))) {
                st.setView({ focus: 'slides' });
                st.select({ slide: last, slides: [...ids] });
              }
              onItemPointerDown(e, first);
            }}
            consumeClick={consumeClick}
          />
        ) : null}
      </div>
    );
  };

  const layerProps = { doc, rows, offsets, total, from, to, width: size.w, frame, metrics: metricsNow };
  const gutterOf = (id: string): StripSpan | null => geo.gutters.get(id) ?? null;

  return (
    <div
      ref={pane}
      className={mergeClasses(styles.pane, drag ? styles.dragging : undefined)}
      tabIndex={0}
      role="listbox"
      aria-label="Miniaturas dos slides"
      aria-multiselectable="true"
      data-testid="thumbnails"
      onScroll={(e) => {
        // rolando: as miniaturas novas esperam a rolagem parar (W9, pedido 6 da V09 — `queue.ts`)
        thumbnailQueue.hold(SCROLL_HOLD_MS);
        setScrollTop(e.currentTarget.scrollTop);
      }}
      onFocus={() => env.store.getState().setView({ focus: 'slides' })}
      onKeyDown={keyMenu.onKeyDown}
      onPointerDownCapture={keyMenu.onPointerDown}
      onContextMenu={onPaneContextMenu}
      {...containerHandlers}
    >
      <div style={{ position: 'relative', height: total }}>
        {layers.length ? <StripLayers defs={layers} placement="below" props={layerProps} gutterOf={gutterOf} /> : null}
        {rows.slice(from, to).map((row, k) => renderRow(row, offsets[from + k] ?? 0))}
        {layers.length ? <StripLayers defs={layers} placement="above" props={layerProps} gutterOf={gutterOf} /> : null}
        {drag?.target ? (
          <div className={styles.dropLine} style={{ top: drag.target.lineY }} data-testid="drop-indicator" />
        ) : null}
      </div>
      {drag ? (
        <div className={styles.badge} style={{ left: drag.clientX + 14, top: drag.clientY + 10 }}>
          {drag.ids.length === 1 ? 'Mover 1 slide' : `Mover ${drag.ids.length} slides`}
        </div>
      ) : null}
    </div>
  );
}
