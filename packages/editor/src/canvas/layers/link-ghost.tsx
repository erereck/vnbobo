/**
 * Camada do FANTASMA do passo de movimento (dono: V02 — docs/PLANO_F5.md, EDITOR §12.2), no SVG do palco
 * (pt do slide, traço em px de tela): num passo de encenação (slide vinculado sem fala), o contorno
 * tracejado de cada objeto na pose ANTERIOR (a do slide de onde este herda) quando a pose mudou aqui —
 * o Morph anda dali até a pose do palco. Só desenha (não recebe o mouse). A conta é pura e memoizada
 * (`src/link/ghost.ts`).
 */
import { useEditor } from '../../app/env.tsx';
import { ghostPoses } from '../../link/ghost.ts';
import type { CanvasLayerDef, CanvasLayerProps } from '../api.ts';

export const GHOST_COLORS = {
  stroke: '#8764B8',
  fill: 'rgba(135,100,184,0.08)',
} as const;

function GhostLayer({ slideId }: CanvasLayerProps) {
  const poses = useEditor((s) => ghostPoses(s.doc, slideId));
  if (!poses.length) return null;
  return (
    <g data-layer="link-ghost" pointerEvents="none">
      {poses.map((g) => (
        <polygon
          key={g.id}
          data-ghost={g.id}
          points={g.corners.map((p) => `${p.x},${p.y}`).join(' ')}
          fill={GHOST_COLORS.fill}
          stroke={GHOST_COLORS.stroke}
          strokeWidth={1.25}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        >
          <title>{`${g.name}: pose anterior (o Morph anda daqui até a pose deste passo)`}</title>
        </polygon>
      ))}
    </g>
  );
}

/** Por baixo das outras camadas (seleção, guias, áreas de toque). */
export const LAYER: CanvasLayerDef = { id: 'link-ghost', order: 2, kind: 'svg', component: GhostLayer };
