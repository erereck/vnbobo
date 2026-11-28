/**
 * Camada da SELEÇÃO (dono: E05): contorno dos objetos selecionados (caixa girada), as 8 alças de
 * tamanho e a de rotação (`handles.ts` — a ferramenta acerta o clique pela mesma conta), o laço,
 * o contorno TRACEJADO do grupo quando um filho está selecionado (2º clique), objeto travado sem
 * alças, o LOSANGO amarelo de ajuste (um objeto selecionado com preset ajustável; durante o arrasto,
 * o contorno da forma com o ajuste novo) e, durante um gesto, a PRÉVIA (o contorno acompanha o
 * mouse; Ctrl+arrastar mostra as cópias tracejadas e o original fica). Coordenadas em pt do palco;
 * traço e alças em px de TELA.
 */
import type { Geometry, ObjectId, Placement, Point, Slide } from '@vnbobo/format';
import { resolveGeometry } from '@vnbobo/geometry';
import { useEditor } from '../../app/env.tsx';
import { useCanvasGesture, type CanvasLayerDef, type CanvasLayerProps } from '../api.ts';
import { adjustLayout, handleLayout, HANDLE_UI } from '../handles.ts';
import { cornersOf, locate, type Located } from '../transform.ts';
import { previewWorld } from '../tools/select.ts';

export const SELECTION_COLORS = {
  outline: '#5E5E5E',
  handleFill: '#FFFFFF',
  handleStroke: '#5E5E5E',
  group: '#8A8A8A',
  lasso: '#5E5E5E',
  lassoFill: 'rgba(120,120,120,0.08)',
  ghost: '#C43E1C',
  adjustFill: '#FFD800',
  adjustStroke: '#5E5E5E',
} as const;

const points = (pts: readonly Point[]): string => pts.map((p) => `${p.x},${p.y}`).join(' ');

function Outline({
  loc,
  placement,
  scale,
  id,
  dashed,
  color = SELECTION_COLORS.outline,
  handles,
}: {
  loc: Located;
  placement: Placement | null;
  scale: number;
  id: ObjectId;
  dashed: boolean;
  color?: string;
  handles: boolean;
}) {
  const o = placement ?? loc.object;
  const world = placement ? previewWorld(loc, placement) : loc.world;
  const corners = cornersOf(world, o.w, o.h);
  const r = HANDLE_UI.sizePx / 2 / scale;
  const layout = handles ? handleLayout(world, o, scale, { locked: !!loc.object.locked }) : null;
  return (
    <g data-object={id}>
      <polygon
        points={points(corners)}
        fill="none"
        stroke={color}
        strokeWidth={1}
        strokeDasharray={dashed ? '4 3' : undefined}
        vectorEffect="non-scaling-stroke"
        data-object={id}
      />
      {layout?.rotate ? (
        <g data-handle="rotate">
          <line
            x1={layout.rotate.base.x}
            y1={layout.rotate.base.y}
            x2={layout.rotate.point.x}
            y2={layout.rotate.point.y}
            stroke={SELECTION_COLORS.handleStroke}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={layout.rotate.point.x}
            cy={layout.rotate.point.y}
            r={r * 1.2}
            fill={SELECTION_COLORS.handleFill}
            stroke={SELECTION_COLORS.handleStroke}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`M ${layout.rotate.point.x + r * 0.6} ${layout.rotate.point.y - r * 0.2} A ${r * 0.6} ${r * 0.6} 0 1 1 ${layout.rotate.point.x + r * 0.2} ${layout.rotate.point.y - r * 0.6}`}
            fill="none"
            stroke={SELECTION_COLORS.handleStroke}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ) : null}
      {layout?.resize.map((hnd) => (
        <circle
          key={hnd.id}
          data-handle={hnd.id}
          cx={hnd.point.x}
          cy={hnd.point.y}
          r={r}
          fill={SELECTION_COLORS.handleFill}
          stroke={SELECTION_COLORS.handleStroke}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

/** Losangos de ajuste (e, no arrasto, o contorno com o ajuste novo) de UM objeto selecionado. */
function AdjustDiamonds({
  loc,
  scale,
  live,
}: {
  loc: Located;
  scale: number;
  live: Readonly<Record<string, number>> | null;
}) {
  const o = loc.object;
  const geometry = 'geometry' in o ? (o.geometry as Geometry | undefined) : undefined;
  if (!geometry || !('preset' in geometry)) return null;
  const g: Geometry = live ? { ...geometry, adjust: live } : geometry;
  const diamonds = adjustLayout(loc.world, { w: o.w, h: o.h, geometry: g });
  if (!diamonds.length) return null;
  const r = (HANDLE_UI.sizePx / 2 + 1) / scale;
  const m = loc.world;
  let outline: string[] = [];
  if (live) {
    try {
      outline = resolveGeometry(g, o.w, o.h).paths.map((p) => p.d);
    } catch {
      outline = [];
    }
  }
  return (
    <g data-adjust={o.id}>
      {outline.length ? (
        <g transform={`matrix(${m[0]} ${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]})`}>
          {outline.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={SELECTION_COLORS.outline}
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
      ) : null}
      {diamonds.map((a) => (
        <polygon
          key={a.index}
          data-adjust-handle={a.index}
          points={points([
            { x: a.point.x, y: a.point.y - r },
            { x: a.point.x + r, y: a.point.y },
            { x: a.point.x, y: a.point.y + r },
            { x: a.point.x - r, y: a.point.y },
          ])}
          fill={SELECTION_COLORS.adjustFill}
          stroke={SELECTION_COLORS.adjustStroke}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

function parentGroups(slide: Slide, selected: readonly ObjectId[]): Located[] {
  const seen = new Set<ObjectId>();
  const out: Located[] = [];
  for (const id of selected) {
    const loc = locate(slide.objects, id);
    const parent = loc?.ancestors.at(-1);
    if (!parent || seen.has(parent.id) || selected.includes(parent.id)) continue;
    seen.add(parent.id);
    const g = locate(slide.objects, parent.id);
    if (g) out.push(g);
  }
  return out;
}

function SelectionLayer({ slide, selected, scale }: CanvasLayerProps) {
  const preview = useCanvasGesture((g) => g.preview);
  const copy = useCanvasGesture((g) => g.copy);
  const kind = useCanvasGesture((g) => g.kind);
  const lasso = useCanvasGesture((g) => g.lasso);
  const adjust = useCanvasGesture((g) => g.adjust);
  const cropping = useEditor((s) => s.view.cropping);
  const showHidden = useEditor((s) => s.view.showHidden);
  const gesturing = kind === 'move' || kind === 'resize' || kind === 'rotate';
  const items = selected.flatMap((id) => {
    const loc = locate(slide.objects, id);
    return loc ? [{ id, loc }] : [];
  });
  return (
    <>
      {parentGroups(slide, selected).map((g) => (
        <Outline
          key={`group:${g.object.id}`}
          id={g.object.id}
          loc={g}
          placement={null}
          scale={scale}
          dashed
          color={SELECTION_COLORS.group}
          handles={false}
        />
      ))}
      {items.map(({ id, loc }) => {
        const p = gesturing ? (preview?.get(id) ?? null) : null;
        const invisible = (loc.object.hidden || loc.ancestors.some((a) => a.hidden)) && !showHidden;
        const locked = !!loc.object.locked || loc.ancestors.some((a) => a.locked);
        if (cropping === id) return null; // o modo Cortar desenha as alças dele (`layers/crop.tsx`)
        return (
          <g key={id}>
            <Outline
              id={id}
              loc={loc}
              placement={copy ? null : p}
              scale={scale}
              dashed={invisible || locked}
              handles={!gesturing && !locked}
            />
            {copy && p ? (
              <Outline
                id={`${id}#copia`}
                loc={loc}
                placement={p}
                scale={scale}
                dashed
                color={SELECTION_COLORS.ghost}
                handles={false}
              />
            ) : null}
          </g>
        );
      })}
      {items.length === 1 &&
      !gesturing &&
      cropping !== items[0]!.id &&
      !items[0]!.loc.object.locked &&
      !items[0]!.loc.ancestors.some((a) => a.locked) ? (
        <AdjustDiamonds
          loc={items[0]!.loc}
          scale={scale}
          live={adjust && adjust.id === items[0]!.id ? adjust.adjust : null}
        />
      ) : null}
      {lasso ? (
        <rect
          data-testid="lasso"
          x={lasso.x}
          y={lasso.y}
          width={lasso.w}
          height={lasso.h}
          fill={SELECTION_COLORS.lassoFill}
          stroke={SELECTION_COLORS.lasso}
          strokeWidth={1}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </>
  );
}

export const LAYER: CanvasLayerDef = { id: 'selection', order: 100, kind: 'svg', component: SelectionLayer };
