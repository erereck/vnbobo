/**
 * Palco do editor (docs/EDITOR.md §5): área de trabalho cinza, "página" do slide escalada
 * (Ajustar à janela ou zoom fixo; Ctrl+roda amplia CENTRADO no mouse), o slide montado pelo
 * @vnbobo/render e, por cima, a CAMADA DE EDIÇÃO montada a partir das camadas registradas
 * (`canvas/layers/*`) e do ponteiro entregue à ferramenta ativa (`canvas/tools/*`, `view.tool`) —
 * pontos de extensão em `api.ts`.
 *
 * O ponteiro é da área de trabalho INTEIRA (o laço e as alças podem sair do slide, como no
 * PowerPoint); as coordenadas vão em pt do palco. "Mostrar Objetos Ocultos" monta o slide com os
 * ocultos visíveis e ESMAECIDOS (só no editor; o dado não muda). Durante um gesto a ferramenta
 * mexe só no `SlideView` montado (`preview` → `setVisual`) e no estado do gesto; o slide não é
 * remontado até o comando do fim (`suspendRerender`).
 */
import { makeStyles, Spinner, tokens } from '@fluentui/react-components';
import { componentPreview } from '../components/preview.ts';
import type { ObjectId, SceneObject, Slide } from '@vnbobo/format';
import { NEUTRAL_VISUAL, type SlideView, type VisualState } from '@vnbobo/render';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { OFFICE_COLORS } from '../app/theme.ts';
import { viewSlide } from '../doc/slide-view.ts';
import {
  CANVAS_INTERACTIVE_ATTR,
  CanvasContext,
  collectLayers,
  collectTools,
  type CanvasApi,
  type CanvasContextValue,
  type CanvasPointer,
  type CanvasToolDef,
} from './api.ts';
import { CANVAS_MARGIN, fitScale } from './fit.ts';
import { createGestureStore, useGesture } from './gesture.ts';
import { createSlideHost, type SlideHost } from './host.ts';
import { installCanvasKeyGuards, type CanvasKeyGuard } from './keyguard.ts';

const LAYERS = collectLayers();
const TOOLS = collectTools();
const LAYER_IDS = new Set(LAYERS.map((l) => l.id));

/** Opacidade dos objetos ocultos com "Mostrar Objetos Ocultos" (só no editor). */
export const HIDDEN_FADE_OPACITY = 0.35;

/** Zoom com Ctrl+roda: fator por "dente" da roda e limites (como o controle do PowerPoint). */
export const WHEEL_ZOOM = { step: 1.1, min: 0.1, max: 4 } as const;

/**
 * Clique múltiplo (`CanvasPointer.detail`): no Edge o `detail` dos eventos de PONTEIRO é sempre 0,
 * então o palco conta sozinho — 2º `pointerdown` do mesmo botão em até 500 ms (o padrão do
 * Windows) e a até 4 px de tela do anterior = duplo clique.
 */
export const MULTI_CLICK = { ms: 500, slopPx: 4 } as const;

interface DownMark {
  t: number;
  x: number;
  y: number;
  button: number;
  count: number;
}

/** Contagem de cliques de um `pointerdown` (o `detail` nativo quando o navegador dá). */
export function clickCount(
  prev: DownMark | null,
  e: { detail: number; timeStamp: number; clientX: number; clientY: number; button: number },
): DownMark {
  const near =
    !!prev &&
    prev.button === e.button &&
    e.timeStamp - prev.t <= MULTI_CLICK.ms &&
    e.timeStamp >= prev.t &&
    Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= MULTI_CLICK.slopPx;
  const count = e.detail > 0 ? e.detail : near && prev ? prev.count + 1 : 1;
  return { t: e.timeStamp, x: e.clientX, y: e.clientY, button: e.button, count };
}

const useStyles = makeStyles({
  viewport: {
    position: 'relative',
    width: '100%',
    height: '100%',
    overflow: 'auto',
    backgroundColor: OFFICE_COLORS.workspace,
    outline: 'none',
    touchAction: 'none',
  },
  center: {
    minWidth: '100%',
    minHeight: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
  },
  page: {
    position: 'relative',
    flexShrink: 0,
    boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
    backgroundColor: '#000',
    cursor: 'default',
  },
  layer: { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', overflow: 'hidden' },
  overlay: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'visible' },
  placeholder: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: tokens.colorNeutralForeground3,
  },
});

/**
 * Slide com os ocultos VISÍVEIS (para desenhar esmaecido) e os IDs a esmaecer; o mesmo slide (e
 * nenhum ID) quando não há oculto. Só o oculto MAIS ALTO de cada ramo é esmaecido: a opacidade
 * do grupo já vale para os filhos (um filho oculto num grupo oculto esmaecido de novo ficaria a
 * 0,35 × 0,35 = 12 %, quase invisível).
 */
export function unhideSlide(slide: Slide): { slide: Slide; faded: ReadonlySet<ObjectId> } {
  const faded = new Set<ObjectId>();
  let shown = 0;
  const walk = (list: readonly SceneObject[], underFaded: boolean): SceneObject[] =>
    list.map((o) => {
      let next = o;
      if (o.hidden) {
        shown++;
        if (!underFaded) faded.add(o.id);
        const { hidden: _hidden, ...rest } = o;
        next = rest as SceneObject;
      }
      if (next.kind === 'group') {
        const children = walk(next.children, underFaded || !!o.hidden);
        if (children.some((c, i) => c !== (next as { children: SceneObject[] }).children[i])) {
          next = { ...next, children };
        }
      }
      return next;
    });
  const objects = walk(slide.objects, false);
  return shown ? { slide: { ...slide, objects }, faded } : { slide, faded };
}

function visualFor(id: ObjectId, faded: ReadonlySet<ObjectId>, extra?: Partial<VisualState>): VisualState {
  return { ...NEUTRAL_VISUAL, ...(faded.has(id) ? { opacity: HIDDEN_FADE_OPACITY } : {}), ...extra };
}

export function SlideCanvas() {
  const env = useEditorEnv();
  const styles = useStyles();
  const slideId = useEditor((s) => s.selection.slide);
  const slide = useEditor((s) => viewSlide(s.doc, s.selection.slide));
  const stage = useEditor((s) => s.doc?.project.stage ?? null);
  const fonts = useEditor((s) => s.doc?.project.fonts ?? null);
  const zoom = useEditor((s) => s.view.zoom);
  const toolId = useEditor((s) => s.view.tool);
  const showHidden = useEditor((s) => s.view.showHidden);
  const selected = useEditor((s) => s.selection.objects);
  const [gesture] = useState(createGestureStore);
  const cursor = useGesture(gesture, (g) => g.cursor);
  const viewport = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const host = useRef<SlideHost | null>(null);
  const suspended = useRef(0);
  /** Ocultos esmaecidos no slide montado e os objetos com prévia de gesto. */
  const faded = useRef<ReadonlySet<ObjectId>>(new Set());
  const previewed = useRef<Set<ObjectId>>(new Set());
  const zoomAnchor = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
  const activeTool = useRef<CanvasToolDef | null>(null);
  /** Último `pointerdown` (contagem de cliques do gesto em andamento). */
  const lastDown = useRef<DownMark | null>(null);
  /** Botão do mouse segurado no palco (gesto da ferramenta) e os contornos de teclado (`keyguard.ts`). */
  const pressed = useRef(false);
  const keyGuard = useRef<CanvasKeyGuard | null>(null);
  const [viewVersion, setViewVersion] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const w = stage?.w ?? 960;
  const h = stage?.h ?? 540;
  const scale = zoom === 'fit' ? fitScale(size.w || 1000, size.h || 600, { w, h }) : zoom;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useEffect(() => {
    const st = env.store.getState();
    if (Math.abs(st.view.effectiveZoom - scale) > 1e-4) st.setView({ effectiveZoom: scale });
  }, [env.store, scale]);

  // Ctrl+roda: zoom CENTRADO no mouse (o ponto do slide sob o mouse fica parado)
  useLayoutEffect(() => {
    const a = zoomAnchor.current;
    const el = viewport.current;
    const pg = page.current;
    if (!a || !el || !pg) return;
    zoomAnchor.current = null;
    const r = pg.getBoundingClientRect();
    el.scrollLeft += r.left + a.x * scale - a.clientX;
    el.scrollTop += r.top + a.y * scale - a.clientY;
  }, [scale]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); // o navegador ampliaria a PÁGINA inteira
      const pg = page.current;
      const z = scaleRef.current;
      const next = Math.min(
        WHEEL_ZOOM.max,
        Math.max(WHEEL_ZOOM.min, e.deltaY < 0 ? z * WHEEL_ZOOM.step : z / WHEEL_ZOOM.step),
      );
      if (Math.abs(next - z) < 1e-6 || !pg) return;
      const r = pg.getBoundingClientRect();
      zoomAnchor.current = {
        x: (e.clientX - r.left) / z,
        y: (e.clientY - r.top) / z,
        clientX: e.clientX,
        clientY: e.clientY,
      };
      env.store.getState().setView({ zoom: Math.round(next * 1000) / 1000 });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [env.store]);

  // Alt usado com o mouse não abre as KeyTips; Selecionar Tudo com o foco nas miniaturas
  useEffect(() => {
    const guard = installCanvasKeyGuards({ store: env.store, pressed: () => pressed.current });
    keyGuard.current = guard;
    return () => {
      guard.dispose();
      if (keyGuard.current === guard) keyGuard.current = null;
    };
  }, [env.store]);

  useEffect(() => {
    if (!layer.current || !env.assets || !stage || !fonts) return;
    const created = createSlideHost(layer.current, { project: { stage, fonts }, assets: env.assets, mode: 'editor' });
    host.current = created;
    return () => {
      created.dispose();
      if (host.current === created) host.current = null;
    };
  }, [env.assets, stage, fonts]);

  // W17 (AMIGO-06): os modelos das partes de componente (casas da Mochila, visor do Teclado) como o jogo mostra ao
  // começar — só no desenho (`componentPreview`)
  const drawn = useMemo(() => (slide ? componentPreview(env.store.getState().doc, slide) : null), [slide, env.store]);
  const shown = useMemo(
    () => (drawn && showHidden ? unhideSlide(drawn) : drawn ? { slide: drawn, faded: new Set<ObjectId>() } : null),
    [drawn, showHidden],
  );

  const applyFade = (v: SlideView, set: ReadonlySet<ObjectId>): void => {
    for (const id of set) v.get(id)?.setVisual(visualFor(id, set));
  };

  const show = (s: { slide: Slide; faded: ReadonlySet<ObjectId> }): void => {
    const h0 = host.current;
    if (!h0) return;
    void h0.show(s.slide).then((v) => {
      if (!v) return;
      faded.current = s.faded;
      previewed.current = new Set();
      applyFade(v, s.faded);
      setViewVersion((n) => n + 1);
    });
  };
  const pendingShow = useRef<{ slide: Slide; faded: ReadonlySet<ObjectId> } | null>(null);

  useEffect(() => {
    if (!shown || !host.current) return;
    if (suspended.current > 0) pendingShow.current = shown;
    else show(shown);
    // `show` só lê refs (fora das dependências de propósito)
  }, [shown, env.assets, stage, fonts]);

  const api: CanvasApi | null = useMemo(() => {
    if (!slide || !slideId) return null;
    return {
      env,
      slideId,
      slide,
      scale,
      gesture,
      view: () => host.current?.view ?? null,
      suspendRerender: () => {
        suspended.current++;
        let released = false;
        return () => {
          if (released) return;
          released = true;
          suspended.current--;
          const next = pendingShow.current;
          if (suspended.current === 0 && next) {
            pendingShow.current = null;
            show(next);
          }
        };
      },
      screenToSlide: (clientX, clientY) => {
        const rect = page.current?.getBoundingClientRect();
        return rect ? { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale } : { x: 0, y: 0 };
      },
      preview: (visuals) => {
        const v = host.current?.view;
        if (!v) return;
        const set = faded.current;
        for (const id of previewed.current) if (!visuals.has(id)) v.get(id)?.setVisual(visualFor(id, set));
        for (const [id, extra] of visuals) v.get(id)?.setVisual(visualFor(id, set, extra));
        previewed.current = new Set(visuals.keys());
      },
      clearPreview: () => {
        const v = host.current?.view;
        const set = faded.current;
        if (v) for (const id of previewed.current) v.get(id)?.setVisual(visualFor(id, set));
        previewed.current = new Set();
      },
      hasLayer: (id) => LAYER_IDS.has(id),
      focus: () => viewport.current?.focus({ preventScroll: true }),
    };
    // `show` só lê refs (fora das dependências de propósito)
  }, [env, slide, slideId, scale, gesture]);

  const apiRef = useRef(api);
  apiRef.current = api;
  const context: CanvasContextValue = useMemo(() => ({ api, viewVersion, gesture }), [api, viewVersion, gesture]);
  const tool = TOOLS.get(toolId) ?? TOOLS.get('select');

  // trocar de ferramenta/slide no meio de um gesto: a ferramenta antiga desfaz a prévia
  useEffect(() => {
    const before = activeTool.current;
    activeTool.current = tool ?? null;
    if (before && before !== tool && apiRef.current) before.onCancel?.(apiRef.current);
  }, [tool]);
  useEffect(
    () => () => {
      if (apiRef.current) activeTool.current?.onCancel?.(apiRef.current);
    },
    [slideId],
  );

  const pointerOf = (e: ReactPointerEvent<HTMLDivElement>, detail: number): CanvasPointer => {
    const rect = page.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
      button: e.button,
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      alt: e.altKey,
      detail,
      pointerType: e.pointerType,
    };
  };
  /** Contagem de cliques do gesto em andamento (a do `pointerdown`). */
  const clicks = (): number => lastDown.current?.count ?? 1;

  /** O evento é de um elemento que trata o mouse sozinho (editor de texto) ou da barra de rolagem? */
  const foreign = (e: ReactPointerEvent<HTMLDivElement>): boolean => {
    const t = e.target as Element | null;
    if (t?.closest?.(`[${CANVAS_INTERACTIVE_ATTR}]`)) return true;
    const el = viewport.current;
    if (el && t === el) {
      const r = el.getBoundingClientRect();
      if (e.clientX - r.left >= el.clientWidth || e.clientY - r.top >= el.clientHeight) return true;
    }
    return false;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!api || !tool || foreign(e)) return;
    lastDown.current = clickCount(lastDown.current, {
      detail: e.detail,
      timeStamp: e.timeStamp || performance.now(),
      clientX: e.clientX,
      clientY: e.clientY,
      button: e.button,
    });
    if (tool.onPointerMove || tool.onPointerUp) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      pressed.current = true;
      keyGuard.current?.pointer(e);
    }
    tool.onPointerDown(pointerOf(e, clicks()), api);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!api || !tool) return;
    const captured = e.currentTarget.hasPointerCapture?.(e.pointerId) ?? e.buttons !== 0;
    if (captured) {
      if (pressed.current) keyGuard.current?.pointer(e);
      tool.onPointerMove?.(pointerOf(e, clicks()), api);
    } else if (!foreign(e)) tool.onHover?.(pointerOf(e, 0), api);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (pressed.current) keyGuard.current?.pointer(e);
    pressed.current = false;
    if (!api || !tool) return;
    tool.onPointerUp?.(pointerOf(e, clicks()), api);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onCancel = (): void => {
    pressed.current = false;
    if (api && tool) tool.onCancel?.(api);
  };

  const layerProps = slide && slideId ? { slideId, slide, stage: { w, h }, scale, selected } : null;
  const pageCursor = cursor ?? tool?.cursor;

  return (
    <CanvasContext.Provider value={context}>
      <div
        ref={viewport}
        className={styles.viewport}
        tabIndex={0}
        data-testid="slide-canvas"
        aria-label="Slide atual"
        onFocus={() => env.store.getState().setView({ focus: 'canvas' })}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onCancel}
        onLostPointerCapture={(e) => {
          pressed.current = false;
          // captura perdida sem pointerup (janela trocou, alerta do sistema): cancela o gesto
          if (e.buttons !== 0) onCancel();
        }}
        style={pageCursor ? { cursor: pageCursor } : undefined}
      >
        <div className={styles.center} style={{ padding: CANVAS_MARGIN }}>
          <div
            ref={page}
            className={styles.page}
            style={{ width: w * scale, height: h * scale, ...(pageCursor ? { cursor: pageCursor } : {}) }}
            data-slide={slideId ?? undefined}
            data-testid="slide-page"
          >
            <div ref={layer} className={styles.layer} style={{ width: w, height: h, transform: `scale(${scale})` }} />
            {!slide && slideId ? (
              <div className={styles.placeholder}>
                <Spinner size="small" label="Carregando a seção…" />
              </div>
            ) : null}
            {layerProps
              ? LAYERS.filter((l) => l.kind === 'html').map(({ id, component: Layer }) => (
                  <div
                    key={id}
                    className={styles.layer}
                    style={{ width: w, height: h, transform: `scale(${scale})`, pointerEvents: 'none' }}
                    data-layer={id}
                  >
                    <Layer {...layerProps} />
                  </div>
                ))
              : null}
            <svg
              className={styles.overlay}
              width={w * scale}
              height={h * scale}
              viewBox={`0 0 ${w} ${h}`}
              aria-hidden="true"
              data-testid="selection-overlay"
            >
              {layerProps
                ? LAYERS.filter((l) => l.kind === 'svg').map(({ id, component: Layer }) => (
                    <g key={id} data-layer={id}>
                      <Layer {...layerProps} />
                    </g>
                  ))
                : null}
            </svg>
          </div>
        </div>
      </div>
    </CanvasContext.Provider>
  );
}
