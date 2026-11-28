/**
 * Camada das GUIAS (dono: E06 — docs/EDITOR.md §3.4, §5.7), no SVG do palco (pt do slide, traço em
 * px de tela):
 *
 * - **guias inteligentes** do gesto em andamento (`gesture.guides`, postas pelo encaixe —
 *   `canvas/guides/snap.ts`): linhas vermelhas tracejadas de borda/centro e as setas do espaçamento
 *   igual, como as do PowerPoint;
 * - **guias fixas** (Exibir › Guias): tracejadas, atravessando o slide; ARRASTÁVEIS (mostra a
 *   distância do centro em cm, como o PowerPoint; Ctrl+arrastar copia; soltar fora do slide tira);
 *   publicadas para o encaixe (`setActiveFixedGuides`);
 * - **réguas** (Exibir › Réguas): em cima e à esquerda do slide, em cm com o 0 no CENTRO (como o
 *   PowerPoint), com a extensão dos objetos selecionados marcada.
 */
import { cmToPt, ptToCm, type Rect } from '@vnbobo/format';
import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import {
  CANVAS_INTERACTIVE_ATTR,
  useCanvas,
  useCanvasGesture,
  type CanvasLayerDef,
  type CanvasLayerProps,
} from '../api.ts';
import type { SnapGuide } from '../gesture.ts';
import { defaultGuides, GUIDES_EXT, setActiveFixedGuides, type FixedGuides } from '../guides/fixed.ts';
import { setFixedGuides } from '../guides/view.ts';
import { objectBounds } from '../pick.ts';

export const GUIDE_COLORS = {
  smart: '#E8412F',
  fixed: '#7A7A7A',
  fixedActive: '#C43E1C',
  ruler: '#F3F3F3',
  rulerText: '#444444',
  rulerTick: '#8A8A8A',
  rulerMark: '#C9DDF2',
} as const;

/** Espessura das réguas (px de tela) e folga além do slide das guias fixas. */
export const RULER_PX = 16;
const OVERHANG_PX = 20;
/** Largura de pegar uma guia fixa (px de tela): mouse e dedo (alvo de toque ≥ 44 px). */
export const MOUSE_HIT_PX = 10;
export const TOUCH_HIT_PX = 44;

const NO_GUIDES: readonly SnapGuide[] = Object.freeze([]);

/** Tela de toque (ponteiro "grosso": celular/tablet)? */
function coarsePointer(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

const fmtCm = (pt: number): string => {
  const cm = ptToCm(pt);
  return (Math.round(cm * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

function SmartGuides({ guides, scale }: { guides: readonly SnapGuide[]; scale: number }) {
  if (!guides.length) return null;
  const tick = 4 / scale;
  return (
    <g data-guides="smart">
      {guides.map((g, i) => {
        const spacing = g.kind === 'spacing';
        const vertical = g.x1 === g.x2;
        return (
          <g key={i} data-guide-kind={g.kind ?? 'edge'}>
            <line
              x1={g.x1}
              y1={g.y1}
              x2={g.x2}
              y2={g.y2}
              stroke={GUIDE_COLORS.smart}
              strokeWidth={1}
              strokeDasharray={spacing ? undefined : g.kind === 'center' ? '6 3' : '4 3'}
              vectorEffect="non-scaling-stroke"
            />
            {spacing ? (
              <>
                {/* as pontas do vão (como as setinhas do espaçamento igual do PowerPoint) */}
                <line
                  x1={vertical ? g.x1 - tick : g.x1}
                  y1={vertical ? g.y1 : g.y1 - tick}
                  x2={vertical ? g.x1 + tick : g.x1}
                  y2={vertical ? g.y1 : g.y1 + tick}
                  stroke={GUIDE_COLORS.smart}
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={vertical ? g.x2 - tick : g.x2}
                  y1={vertical ? g.y2 : g.y2 - tick}
                  x2={vertical ? g.x2 + tick : g.x2}
                  y2={vertical ? g.y2 : g.y2 + tick}
                  stroke={GUIDE_COLORS.smart}
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              </>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

interface Drag {
  axis: 'v' | 'h';
  index: number;
  at: number;
  /** Guia − ponteiro no início (a guia não pula para o dedo/mouse: anda o quanto ele andar). */
  grab: number;
  copy: boolean;
}

/** Guias fixas arrastáveis. */
function FixedGuideLines({
  guides,
  stage,
  scale,
}: {
  guides: FixedGuides;
  stage: { w: number; h: number };
  scale: number;
}) {
  const env = useEditorEnv();
  const { api } = useCanvas();
  const [drag, setDrag] = useState<Drag | null>(null);
  const over = OVERHANG_PX / scale;
  // faixa de pegar a guia: 10 px de mouse; com o dedo (tela de toque), o alvo de 44 px (CLAUDE.md)
  const hit = (coarsePointer() ? TOUCH_HIT_PX : MOUSE_HIT_PX) / scale;
  const pos = (e: ReactPointerEvent, axis: 'v' | 'h'): number => {
    const p = api?.screenToSlide(e.clientX, e.clientY) ?? { x: 0, y: 0 };
    return axis === 'v' ? p.x : p.y;
  };
  const start = (axis: 'v' | 'h', index: number) => (e: ReactPointerEvent<SVGLineElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const at = (axis === 'v' ? guides.v : guides.h)[index] ?? pos(e, axis);
    setDrag({ axis, index, at, grab: at - pos(e, axis), copy: e.ctrlKey || e.metaKey });
  };
  const move = (e: ReactPointerEvent<SVGLineElement>): void => {
    if (!drag) return;
    setDrag({ ...drag, at: pos(e, drag.axis) + drag.grab, copy: e.ctrlKey || e.metaKey });
  };
  const end = (e: ReactPointerEvent<SVGLineElement>): void => {
    if (!drag) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const size = drag.axis === 'v' ? stage.w : stage.h;
    const at = pos(e, drag.axis) + drag.grab;
    const list = [...(drag.axis === 'v' ? guides.v : guides.h)];
    const outside = at < 0 || at > size;
    if (drag.copy) {
      if (!outside) list.push(at);
    } else if (outside) list.splice(drag.index, 1);
    else list[drag.index] = at;
    setFixedGuides(env, drag.axis === 'v' ? { v: list, h: guides.h } : { v: guides.v, h: list });
    setDrag(null);
  };
  /**
   * Uma guia. A linha de PEGAR continua montada durante o arrasto (ela tem a captura do ponteiro:
   * desmontá-la perderia os movimentos e o soltar); só a posição desenhada acompanha o mouse.
   */
  const line = (axis: 'v' | 'h', at: number, index: number) => {
    const vertical = axis === 'v';
    const mine = !!drag && drag.axis === axis && drag.index === index;
    const shown = mine && !drag.copy ? drag.at : at;
    const coords = (v: number) =>
      vertical ? { x1: v, y1: -over, x2: v, y2: stage.h + over } : { x1: -over, y1: v, x2: stage.w + over, y2: v };
    return (
      <g key={`${axis}${index}`} data-fixed-guide={axis} data-at={shown.toFixed(2)}>
        <line
          {...coords(shown)}
          stroke={mine && !drag.copy ? GUIDE_COLORS.fixedActive : GUIDE_COLORS.fixed}
          strokeWidth={1}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
        <line
          {...coords(shown)}
          stroke="transparent"
          strokeWidth={hit}
          style={{ pointerEvents: 'stroke', cursor: vertical ? 'col-resize' : 'row-resize' }}
          {...{ [CANVAS_INTERACTIVE_ATTR]: '' }}
          data-guide-handle={axis}
          onPointerDown={start(axis, index)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={() => setDrag(null)}
        />
      </g>
    );
  };
  const ghost = (axis: 'v' | 'h', at: number) => {
    const c =
      axis === 'v'
        ? { x1: at, y1: -over, x2: at, y2: stage.h + over }
        : { x1: -over, y1: at, x2: stage.w + over, y2: at };
    return (
      <line
        {...c}
        stroke={GUIDE_COLORS.fixedActive}
        strokeWidth={1}
        strokeDasharray="3 3"
        vectorEffect="non-scaling-stroke"
        data-guide-copy=""
      />
    );
  };
  return (
    <g data-guides="fixed">
      {guides.v.map((x, i) => line('v', x, i))}
      {guides.h.map((y, i) => line('h', y, i))}
      {drag ? (
        <>
          {/* Ctrl+arrastar: a CÓPIA acompanha o mouse; a guia original fica */}
          {drag.copy ? ghost(drag.axis, drag.at) : null}
          {/* a distância do centro, em cm (como o PowerPoint mostra ao arrastar a guia) */}
          <text
            x={drag.axis === 'v' ? drag.at + 4 / scale : 4 / scale}
            y={drag.axis === 'v' ? 14 / scale : drag.at - 4 / scale}
            fontSize={11 / scale}
            fill={GUIDE_COLORS.fixedActive}
            data-guide-label=""
          >
            {fmtCm(Math.abs(drag.at - (drag.axis === 'v' ? stage.w : stage.h) / 2))}
          </text>
        </>
      ) : null}
    </g>
  );
}

/** Passo dos rótulos da régua (cm) para caberem (≥ 28 px entre rótulos). */
function rulerStep(scale: number): number {
  const pxPerCm = cmToPt(1) * scale;
  for (const s of [1, 2, 5, 10]) if (pxPerCm * s >= 28) return s;
  return 20;
}

/** Réguas em cm (0 no centro), em cima e à esquerda do slide. */
function Rulers({ stage, scale, marks }: { stage: { w: number; h: number }; scale: number; marks: Rect | null }) {
  const band = RULER_PX / scale;
  const gap = 2 / scale;
  const step = rulerStep(scale);
  const cm = cmToPt(1);
  const font = 9 / scale;
  const ticks = (size: number): { at: number; major: boolean; label: string | null }[] => {
    const out: { at: number; major: boolean; label: string | null }[] = [];
    const half = size / 2;
    const quarters = Math.floor(half / (cm / 4));
    for (let q = -quarters; q <= quarters; q++) {
      const at = half + (q * cm) / 4;
      const whole = q % 4 === 0;
      const n = q / 4;
      out.push({ at, major: whole, label: whole && n % step === 0 ? String(Math.abs(n)) : null });
    }
    return out;
  };
  return (
    <g data-guides="rulers" style={{ pointerEvents: 'none' }}>
      {/* horizontal, em cima */}
      <rect x={0} y={-band - gap} width={stage.w} height={band} fill={GUIDE_COLORS.ruler} />
      {marks ? <rect x={marks.x} y={-band - gap} width={marks.w} height={band} fill={GUIDE_COLORS.rulerMark} /> : null}
      {ticks(stage.w).map((t) => (
        <g key={`h${t.at}`}>
          <line
            x1={t.at}
            x2={t.at}
            y1={-gap}
            y2={-gap - (t.major ? band * 0.45 : band * 0.2)}
            stroke={GUIDE_COLORS.rulerTick}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          {t.label !== null ? (
            <text x={t.at} y={-band * 0.55 - gap} fontSize={font} textAnchor="middle" fill={GUIDE_COLORS.rulerText}>
              {t.label}
            </text>
          ) : null}
        </g>
      ))}
      {/* vertical, à esquerda */}
      <rect x={-band - gap} y={0} width={band} height={stage.h} fill={GUIDE_COLORS.ruler} />
      {marks ? <rect x={-band - gap} y={marks.y} width={band} height={marks.h} fill={GUIDE_COLORS.rulerMark} /> : null}
      {ticks(stage.h).map((t) => (
        <g key={`v${t.at}`}>
          <line
            y1={t.at}
            y2={t.at}
            x1={-gap}
            x2={-gap - (t.major ? band * 0.45 : band * 0.2)}
            stroke={GUIDE_COLORS.rulerTick}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          {t.label !== null ? (
            <text
              x={-band * 0.55 - gap}
              y={t.at + font * 0.35}
              fontSize={font}
              textAnchor="middle"
              fill={GUIDE_COLORS.rulerText}
            >
              {t.label}
            </text>
          ) : null}
        </g>
      ))}
    </g>
  );
}

function GuidesLayer({ slide, stage, scale, selected }: CanvasLayerProps) {
  // valor ESTÁVEL quando não há guia (o gesto troca o array vazio a cada movimento do mouse)
  const smart = useCanvasGesture((g) => (g.guides.length ? g.guides : NO_GUIDES));
  const showGuides = useEditor((s) => s.view.guides);
  const showRulers = useEditor((s) => s.view.rulers);
  const stored = useEditor((s) => s.view.ext[GUIDES_EXT] as FixedGuides | undefined);
  const fixed = useMemo(() => stored ?? defaultGuides(stage), [stored, stage.w, stage.h]);
  // o encaixe enxerga as guias fixas só com Exibir › Guias ligado
  useEffect(() => {
    setActiveFixedGuides(showGuides ? fixed : null);
    return () => setActiveFixedGuides(null);
  }, [showGuides, fixed]);
  const marks = useMemo(() => {
    if (!showRulers || !selected.length) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const id of selected) {
      const b = objectBounds(slide.objects, id);
      if (!b) continue;
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    }
    return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }, [showRulers, selected, slide]);
  return (
    <>
      {showRulers ? <Rulers stage={stage} scale={scale} marks={marks} /> : null}
      {showGuides ? <FixedGuideLines guides={fixed} stage={stage} scale={scale} /> : null}
      <SmartGuides guides={smart} scale={scale} />
    </>
  );
}

export const LAYER: CanvasLayerDef = { id: 'guides', order: 20, kind: 'svg', component: GuidesLayer };
