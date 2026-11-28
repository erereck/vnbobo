/**
 * CLASSIFICAÇÃO DE SLIDES (Exibir › Modos de Exibição — docs/EDITOR.md §3.3): todos os slides em
 * grade VIRTUALIZADA (por linha), com seções recolhíveis, número, estrela de animação, oculto
 * esmaecido e nome; clique/Ctrl/Shift selecionam, ARRASTAR reordena (o mesmo `useSlideDrag` da
 * faixa), setas andam na grade, clique duplo ou Enter volta ao modo Normal no slide.
 *
 * Montada como SOBREPOSIÇÃO (`dialogs.overlay.tsx`) por cima da área de miniaturas + palco + painel
 * (entre a faixa de opções e a barra de status) enquanto `view.mode === 'sorter'` — a janela
 * (Shell, E03) não precisa saber do modo. Não é modal: Ctrl+D, Delete, Ctrl+Z, Ctrl+↑/↓ valem
 * (foco "slides"); entrar põe o foco na grade (as setas andam sem clicar antes). Como a grade fica
 * FORA do Shell, ela mesma abre os menus de contexto do editor (`handleContextMenu`): `thumbnails`
 * na célula e `section` no cabeçalho (que vira a seção "atual", como na faixa); pelo teclado
 * (Shift+F10, tecla Menu), junto da célula ATIVA (`keyboard-menu.ts`).
 *
 * Uma janela modal (Renomear Slide, Excluir e Redirecionar…, Adicionar/Renomear Seção) ou o
 * Backstage tiram a grade do DOM; na volta ela reaparece NA MESMA POSIÇÃO (ver "rolagem" abaixo).
 */
import { makeStyles, mergeClasses, Spinner, tokens } from '@fluentui/react-components';
import type { ChapterId, SectionId, SlideId } from '@vnbobo/format';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../app/env.tsx';
import {
  CONTEXT_MENU_EXT,
  handleContextMenu,
  openContextMenu,
  type OpenContextMenu,
} from '../app/menus/ContextMenu.tsx';
import { OFFICE_COLORS } from '../app/theme.ts';
import { orderedSlideIds } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { slideName, slideTooltip } from './names.ts';
import { setCurrentSection } from './sections.ts';
import { menuPointNear, slideElementIn, useKeyboardMenuMark } from './keyboard-menu.ts';
import { SCROLL_HOLD_MS, thumbnailQueue } from './queue.ts';
import { SlideThumb } from './SlideThumb.tsx';
import type { StripLayerDef } from './ext.ts';
import { STRIP_LAYER_DEFS, StripBadges, useStripBadges } from './strip-layers.tsx';
import { buildGrid, gridDropTarget, gridMetrics, gridRowOf, type GridDrop, type GridRow } from './sorter-layout.ts';
import { useSlideDrag } from './useSlideDrag.ts';
import { rowOffsets, scrollToRow, visibleRange } from './virtual.ts';

const useStyles = makeStyles({
  area: {
    position: 'fixed',
    zIndex: 20,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: OFFICE_COLORS.workspace,
    borderTop: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
  },
  // sem seleção de texto (Shift+clique + arrastar virava arrasto nativo — ver ThumbnailPane)
  scroller: {
    position: 'relative',
    flexGrow: 1,
    overflowY: 'auto',
    overflowX: 'hidden',
    outline: 'none',
    userSelect: 'none',
  },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '0 16px',
    boxSizing: 'border-box',
    fontSize: tokens.fontSizeBase300,
    color: tokens.colorNeutralForeground2,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
  },
  chapter: { fontWeight: tokens.fontWeightSemibold, color: tokens.colorNeutralForeground1, cursor: 'default' },
  cell: { position: 'absolute', display: 'flex', flexDirection: 'column', gap: '4px', cursor: 'pointer' },
  frame: {
    position: 'relative',
    overflow: 'hidden',
    border: `1px solid ${OFFICE_COLORS.thumbBorder}`,
    backgroundColor: '#000',
  },
  selected: { outline: `3px solid ${OFFICE_COLORS.thumbSelected}`, outlineOffset: '1px' },
  hidden: { opacity: 0.5 },
  dragged: { opacity: 0.45 },
  meta: {
    display: 'flex',
    gap: '6px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
  },
  hiddenNumber: { textDecoration: 'line-through' },
  name: { overflow: 'hidden', textOverflow: 'ellipsis' },
  line: { position: 'absolute', backgroundColor: tokens.colorBrandBackground, pointerEvents: 'none', zIndex: 2 },
  loading: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' },
});

interface Area {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Retângulo entre a faixa de opções e a barra de status (a área de miniaturas + palco + painel).
 * `epoch` muda quando a janela pode ter sido REMONTADA (o Backstage — Arquivo — tira o Shell da
 * tela e o põe de volta): mede de novo e observa os elementos NOVOS (os antigos saíram do DOM; sem
 * isso a grade sumia até a janela mudar de tamanho).
 */
function useMainArea(epoch: unknown): Area | null {
  const [area, setArea] = useState<Area | null>(null);
  useLayoutEffect(() => {
    const measure = (): void => {
      const thumbs = document.querySelector<HTMLElement>('[data-testid="thumbnails"]');
      const shell = document.querySelector<HTMLElement>('[data-testid="editor-shell"]');
      const status = document.querySelector<HTMLElement>('[data-testid="status-bar"]');
      if (!thumbs || !shell) {
        setArea(null);
        return;
      }
      const s = shell.getBoundingClientRect();
      const top = thumbs.getBoundingClientRect().top;
      const bottom = status ? status.getBoundingClientRect().top : s.bottom;
      const next = { top, left: s.left, width: s.width, height: Math.max(0, bottom - top) };
      setArea((a) =>
        a && a.top === next.top && a.left === next.left && a.width === next.width && a.height === next.height
          ? a
          : next,
      );
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    const watch = ['[data-testid="editor-shell"]', '[data-testid="thumbnails"]'];
    for (const sel of watch) {
      const el = document.querySelector(sel);
      if (el) ro?.observe(el);
    }
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [epoch]);
  return area;
}

/** Rola `el` o mínimo para a linha do slide `slide` ficar à vista (nada se ele não está na grade). */
function revealSlide(
  el: HTMLElement,
  rows: readonly GridRow[],
  offsets: readonly number[],
  slide: SlideId | null,
  viewportH: number,
): void {
  if (!slide) return;
  const i = gridRowOf(rows, slide);
  if (i < 0) return;
  const next = scrollToRow(offsets, rows, i, el.scrollTop, viewportH);
  if (next !== el.scrollTop) el.scrollTop = next;
}

export function SlideSorterOverlay({
  layers = STRIP_LAYER_DEFS,
}: {
  /** Camadas da faixa (F5 — aqui só os SELOS); testes. */
  layers?: readonly StripLayerDef[];
} = {}) {
  const mode = useEditor((s) => s.view.mode);
  const hasDoc = useEditor((s) => s.doc !== null);
  const modal = useEditor((s) => s.view.modals.length > 0);
  if (mode !== 'sorter' || !hasDoc) return null;
  return <SlideSorter hiddenByModal={modal} layers={layers} />;
}

function SlideSorter({ hiddenByModal, layers }: { hiddenByModal: boolean; layers: readonly StripLayerDef[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  // selos das camadas da faixa (F5: "base de 12"…), como na faixa
  const badgesOf = useStripBadges(layers);
  // uma janela modal (o Backstage remonta o Shell) e a volta: medir de novo
  const area = useMainArea(hiddenByModal);
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const collapsed = useEditor((s) => s.view.collapsed);
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const project = doc?.project ?? null;
  // sem medida (ambiente sem layout): tamanhos padrão
  const width = area?.width || 960;
  const viewportH = area?.height || 600;
  const metrics = useMemo(() => (project ? gridMetrics(width, project.stage) : null), [project, width]);
  const rows = useMemo(
    () => (project && metrics ? buildGrid(project, new Set(collapsed), metrics) : []),
    [project, collapsed, metrics],
  );
  const { offsets, total } = useMemo(() => rowOffsets(rows), [rows]);
  const [from, to] = visibleRange(offsets, rows, scrollTop, viewportH, 1);
  const registry = useUiRegistries()?.commands ?? null;
  const keyMenu = useKeyboardMenuMark();

  // foco na grade ao entrar (as teclas de slide valem aqui) — quando ela EXISTE: na 1ª montagem a
  // área ainda não foi medida e a grade não está no DOM (o efeito só com `env` nunca focava: o foco
  // ficava no botão da faixa e as setas não andavam); de volta de uma janela, de novo
  const shown = !!doc && !!metrics && !!area && !hiddenByModal;
  useEffect(() => {
    if (!shown) return;
    env.store.getState().setView({ focus: 'slides' });
    scroller.current?.focus({ preventScroll: true });
  }, [env, shown]);

  // ROLAGEM. O estado `scrollTop` decide quais linhas são desenhadas; o ELEMENTO guarda a sua. Uma
  // janela modal (Renomear Slide, Excluir e Redirecionar…, Adicionar/Renomear Seção) ou o Backstage
  // tiram a grade do DOM, e o elemento NOVO nasce com scrollTop 0 enquanto as linhas continuariam
  // desenhadas na posição guardada: a grade ficava EM BRANCO (linhas a ~30.000 px, fora da janela) e,
  // ao rolar, voltava no topo do projeto. Na volta: (1) devolve a posição guardada ao elemento;
  // (2) se o slide ativo ou as linhas mudaram enquanto a grade estava fora, revela o ativo. Os dois
  // antes de pintar (`useLayoutEffect`): nenhum quadro em branco.
  const lastTop = useRef(0);
  lastTop.current = scrollTop;
  const placed = useRef<HTMLDivElement | null>(null);
  const revealPending = useRef(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || placed.current === el) return;
    placed.current = el;
    el.scrollTop = lastTop.current;
    if (revealPending.current) {
      revealPending.current = false;
      revealSlide(el, rows, offsets, selection.slide, viewportH);
    }
    // o navegador limita a rolagem ao conteúdo (projeto que encolheu): o estado segue o elemento
    if (el.scrollTop !== lastTop.current) setScrollTop(el.scrollTop);
  }, [shown, rows, offsets, selection.slide, viewportH]);

  // o slide ativo fica visível (mexendo o mínimo); sem a grade no DOM, fica para a volta
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) {
      revealPending.current = true;
      return;
    }
    revealSlide(el, rows, offsets, selection.slide, viewportH);
    if (el.scrollTop !== lastTop.current) setScrollTop(el.scrollTop);
  }, [selection.slide, rows, offsets, viewportH]);

  const geometry = useRef({ rows, offsets, metrics });
  geometry.current = { rows, offsets, metrics };
  const { drag, onItemPointerDown, consumeClick, containerHandlers } = useSlideDrag<GridDrop>({
    container: scroller,
    targetAt: (clientX, clientY) => {
      const el = scroller.current;
      const g = geometry.current;
      if (!el || !project || !g.metrics) return null;
      const r = el.getBoundingClientRect();
      return gridDropTarget(project, g.rows, g.offsets, g.metrics, clientX - r.left, clientY - r.top + el.scrollTop);
    },
    onAutoScroll: setScrollTop,
  });

  if (!doc || !project || !metrics || !area || hiddenByModal) return null;
  const selectedSet = new Set(selection.slides);
  const draggedSet = new Set(drag?.ids ?? []);
  const thumbH = Math.round((metrics.thumbW * project.stage.h) / project.stage.w);

  const select = (e: MouseEvent, id: SlideId): void => {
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
      st.select({ slide: id, slides: order.slice(Math.min(a, b), Math.max(a, b) + 1) });
    } else st.select({ slide: id, slides: [id] });
  };

  const openNormal = (id: SlideId): void => {
    const st = env.store.getState();
    st.select({ slide: id, slides: [id] });
    st.setView({ mode: 'normal', focus: 'slides' });
  };

  const toggle = (chapter: ChapterId, section: SectionId): void => {
    const st = env.store.getState();
    const key = `${chapter}/${section}`;
    const list = st.view.collapsed;
    st.setView({ collapsed: list.includes(key) ? list.filter((k) => k !== key) : [...list, key] });
  };

  /**
   * Botão direito na grade: o menu de contexto do editor (a sobreposição está fora do Shell, que
   * abre o menu no resto da janela) — a região vem do `data-menu` da célula/cabeçalho. Pelo teclado
   * (Shift+F10, tecla Menu — reconhecido pela TECLA, `keyboard-menu.ts`: o Chromium manda o centro
   * da grade, não 0,0) o menu abre junto da célula ATIVA da grade (não da faixa por baixo); sem ela
   * desenhada, junto da 1ª selecionada à vista, senão no ponto do evento.
   */
  const onGridContextMenu = (e: MouseEvent): void => {
    const keyboard = keyMenu.fromKeyboard(e);
    if (!registry) return;
    handleContextMenu(e, env.store, registry);
    const open = env.store.getState().view.ext[CONTEXT_MENU_EXT] as OpenContextMenu | undefined;
    if (!open || !keyboard) return;
    const p = menuPointNear(slideElementIn(scroller.current, env.store.getState().selection.slide));
    if (p) openContextMenu(env.store, open.menu, p.x, p.y);
  };

  /** Setas na grade: ←/→ um slide; ↑/↓ uma linha (mesma coluna); Home/End; Enter = Normal. */
  const onKeyDown = (e: ReactKeyboardEvent): void => {
    keyMenu.onKeyDown(e);
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const cur = selection.slide;
    const cells = rows.flatMap((r, ri) => (r.kind === 'cells' ? r.cells.map((c, ci) => ({ ...c, ri, ci })) : []));
    const at = cells.findIndex((c) => c.slide === cur);
    let next = -1;
    if (e.key === 'ArrowRight') next = Math.min(cells.length - 1, at + 1);
    else if (e.key === 'ArrowLeft') next = Math.max(0, at - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = cells.length - 1;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const here = cells[at];
      if (!here) next = 0;
      else {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const rowsWithCells = [...new Set(cells.map((c) => c.ri))];
        const k = rowsWithCells.indexOf(here.ri) + dir;
        const ri = rowsWithCells[k];
        if (ri === undefined) next = at;
        else {
          const inRow = cells.filter((c) => c.ri === ri);
          const target = inRow[Math.min(here.ci, inRow.length - 1)];
          next = target ? cells.indexOf(target) : at;
        }
      }
    } else if (e.key === 'Enter' && cur) {
      e.preventDefault();
      openNormal(cur);
      return;
    } else return;
    e.preventDefault();
    const c = cells[next];
    if (c) {
      if (e.shiftKey && cur) {
        const order = orderedSlideIds(project);
        const a = order.indexOf(selection.slides[0] ?? cur);
        const b = order.indexOf(c.slide);
        env.store.getState().select({ slide: c.slide, slides: order.slice(Math.min(a, b), Math.max(a, b) + 1) });
      } else env.store.getState().select({ slide: c.slide, slides: [c.slide] });
    }
  };

  const renderRow = (row: GridRow, top: number) => {
    if (row.kind === 'chapter') {
      return (
        <div key={row.key} className={mergeClasses(styles.header, styles.chapter)} style={{ top, height: row.height }}>
          {row.title} ({row.slides})
        </div>
      );
    }
    if (row.kind === 'section') {
      return (
        <div
          key={row.key}
          className={styles.header}
          style={{ top, height: row.height }}
          role="button"
          aria-expanded={!row.collapsed}
          data-menu="section"
          data-section={`${row.chapter}/${row.section}`}
          onClick={() => toggle(row.chapter, row.section)}
          onContextMenu={() => {
            // o menu Seção age na seção do cabeçalho clicado (como na faixa)
            env.store.getState().setView({ focus: 'slides' });
            setCurrentSection(env, { chapter: row.chapter, section: row.section });
          }}
        >
          <span aria-hidden="true">{row.collapsed ? '▸' : '▾'}</span>
          <span>
            {row.title} ({row.slides})
          </span>
        </div>
      );
    }
    return row.cells.map((c, k) => {
      const slide = viewSlide(doc, c.slide);
      const name = slideName(doc, c.slide);
      const animated = !!slide && (!!slide.transition || !!slide.timeline?.main.length);
      // os selos das camadas também no nome acessível (W9, pedido 2 da V09 — como na faixa)
      const badges = badgesOf ? badgesOf(c.slide) : null;
      const label = `${name ? `Slide ${c.number}: ${name}` : `Slide ${c.number}`}${
        badges?.length ? ` (${badges.map((b) => b.label).join(', ')})` : ''
      }`;
      return (
        <div
          key={c.slide}
          className={mergeClasses(styles.cell, draggedSet.has(c.slide) && styles.dragged)}
          style={{ top: top + 8, left: metrics.pad + k * metrics.cellW, width: metrics.thumbW }}
          role="option"
          aria-selected={selectedSet.has(c.slide)}
          aria-label={label}
          title={slideTooltip(doc, c.slide)}
          data-slide={c.slide}
          data-menu="thumbnails"
          onClick={(e) => select(e, c.slide)}
          onDoubleClick={() => openNormal(c.slide)}
          onPointerDown={(e) => onItemPointerDown(e, c.slide)}
          onContextMenu={() => {
            if (!selectedSet.has(c.slide)) env.store.getState().select({ slide: c.slide, slides: [c.slide] });
          }}
        >
          <div
            className={mergeClasses(
              styles.frame,
              selectedSet.has(c.slide) && styles.selected,
              slide?.hidden && styles.hidden,
            )}
            style={{ width: metrics.thumbW, height: thumbH }}
          >
            {slide ? (
              <SlideThumb slide={slide} stage={project.stage} fonts={project.fonts} width={metrics.thumbW} />
            ) : (
              <div className={styles.loading}>
                <Spinner size="tiny" />
              </div>
            )}
            {badges ? <StripBadges badges={badges} /> : null}
          </div>
          <div className={styles.meta}>
            <span className={slide?.hidden ? styles.hiddenNumber : undefined}>{c.number}</span>
            {animated ? <span title="Tem transição ou animação">★</span> : null}
            {name ? <span className={styles.name}>{name}</span> : null}
          </div>
        </div>
      );
    });
  };

  const t = drag?.target;
  return (
    <div
      className={styles.area}
      style={{ top: area.top, left: area.left, width: area.width, height: area.height }}
      data-testid="slide-sorter"
    >
      <div
        ref={scroller}
        className={styles.scroller}
        tabIndex={0}
        role="listbox"
        aria-label="Classificação de Slides"
        aria-multiselectable="true"
        // fundo da grade e Shift+F10/tecla Menu com o foco nela: o menu dos slides (como na faixa)
        data-menu="thumbnails"
        onScroll={(e) => {
          // rolando: as miniaturas novas esperam a rolagem parar (W9, pedido 6 da V09 — `queue.ts`)
          thumbnailQueue.hold(SCROLL_HOLD_MS);
          setScrollTop(e.currentTarget.scrollTop);
        }}
        onFocus={() => env.store.getState().setView({ focus: 'slides' })}
        onKeyDown={onKeyDown}
        onPointerDownCapture={keyMenu.onPointerDown}
        onContextMenu={onGridContextMenu}
        {...containerHandlers}
      >
        <div style={{ position: 'relative', height: total + 16 }}>
          {rows.slice(from, to).map((row, k) => renderRow(row, offsets[from + k] ?? 0))}
          {t ? (
            t.lineX === null ? (
              <div
                className={styles.line}
                style={{ left: 12, right: 12, top: t.lineY - 1, height: 3 }}
                data-testid="drop-indicator"
              />
            ) : (
              <div
                className={styles.line}
                style={{ left: t.lineX - 1, top: t.lineY + 6, width: 3, height: metrics.cellH - 12 }}
                data-testid="drop-indicator"
              />
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
