/**
 * Camada das ÁREAS DE TOQUE (dono: E11 — docs/EDITOR.md §3.4, §11.5): o `hotspot` é invisível no
 * jogo; no editor aparece com um contorno TRACEJADO (e um véu bem leve) para dar para ver, selecionar
 * e arrastar — com a mesma transformação do objeto (dentro de grupos girados/espelhados). Objeto
 * oculto (ou dentro de grupo oculto) só com "Mostrar Objetos Ocultos". Coordenadas em pt do palco;
 * traço em px de tela.
 */
import { useEditor } from '../../app/env.tsx';
import { walkObjects } from '../../doc/slide-view.ts';
import type { CanvasLayerDef, CanvasLayerProps } from '../api.ts';
import { objectCorners } from '../pick.ts';

export const HOTSPOT_COLORS = {
  stroke: '#2B88D8',
  fill: 'rgba(43,136,216,0.06)',
} as const;

function ActionsLayer({ slideId, slide }: CanvasLayerProps) {
  const doc = useEditor((s) => s.doc);
  const showHidden = useEditor((s) => s.view.showHidden);
  if (!doc) return null;
  const hotspots: { id: string; points: string }[] = [];
  const hidden = new Set<string>();
  walkObjects(doc, slideId, (o, place) => {
    // pai antes dos filhos: um grupo oculto esconde tudo dentro dele
    if (o.hidden || place.ancestors.some((a) => hidden.has(a))) hidden.add(o.id);
    if (o.kind !== 'hotspot' || (!showHidden && hidden.has(o.id))) return;
    const corners = objectCorners(slide.objects, o.id);
    if (corners) hotspots.push({ id: o.id, points: corners.map((p) => `${p.x},${p.y}`).join(' ') });
  });
  if (!hotspots.length) return null;
  return (
    <g data-layer="actions" pointerEvents="none">
      {hotspots.map((h) => (
        <polygon
          key={h.id}
          data-hotspot={h.id}
          points={h.points}
          fill={HOTSPOT_COLORS.fill}
          stroke={HOTSPOT_COLORS.stroke}
          strokeWidth={1.25}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

export const LAYER: CanvasLayerDef = { id: 'actions', order: 12, kind: 'svg', component: ActionsLayer };
