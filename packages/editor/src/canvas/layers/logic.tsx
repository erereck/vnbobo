/**
 * Camada "ƒ" do PALCO (dono: L06 — PLANO_F6 L06; F6_DESENHO §D5.3, §D5.7): o que depende de condição nunca é
 * invisível — todo objeto com **Visível quando…**, **Habilitado quando…** ou **Trocar imagem conforme…** ganha um selo
 * "ƒ" no canto, e o CONTORNO TRACEJADO quando a condição é falsa com os valores de agora (os da prévia aberta, ou os
 * iniciais) — o objeto que o jogador não vai ver (ou não vai poder tocar) no começo.
 *
 * Coordenadas em pt do palco; selo e traço em px de tela (`scale`). Objeto oculto (ou dentro de grupo oculto) só com
 * "Mostrar Objetos Ocultos". Não recebe o mouse.
 */
import { useMemo } from 'react';
import { useEditor } from '../../app/env.tsx';
import { walkObjects } from '../../doc/slide-view.ts';
import { initialWorld, previewWorld, testCondition, type EvalWorld } from '../../logic/evaluate.ts';
import { hasObjectLogic } from '../../logic/model.ts';
import { usePreviewGame } from '../../preview/current-game.ts';
import type { CanvasLayerDef, CanvasLayerProps } from '../api.ts';
import { objectCorners } from '../pick.ts';

export const LOGIC_COLORS = {
  badge: '#8764B8',
  text: '#FFFFFF',
  falseStroke: '#8764B8',
} as const;

interface Mark {
  id: string;
  points: string;
  x: number;
  y: number;
  /** A condição (Visível/Habilitado quando) é falsa agora. */
  off: boolean;
}

function LogicLayer({ slideId, slide, scale }: CanvasLayerProps) {
  const doc = useEditor((s) => s.doc);
  const showHidden = useEditor((s) => s.view.showHidden);
  const game = usePreviewGame();
  const marks = useMemo((): Mark[] => {
    if (!doc) return [];
    const world: EvalWorld = previewWorld(game) ?? initialWorld(doc, slideId);
    const out: Mark[] = [];
    const hidden = new Set<string>();
    walkObjects(doc, slideId, (o, place) => {
      if (o.hidden || place.ancestors.some((a) => hidden.has(a))) hidden.add(o.id);
      if (!hasObjectLogic(o as typeof o & { imageExpr?: string })) return;
      if (!showHidden && hidden.has(o.id)) return;
      const corners = objectCorners(slide.objects, o.id);
      if (!corners) return;
      const falseNow = (text: string | undefined): boolean => {
        if (text === undefined) return false;
        const r = testCondition(doc, text, world);
        return r.ok && !r.value;
      };
      out.push({
        id: o.id,
        points: corners.map((p) => `${p.x},${p.y}`).join(' '),
        x: Math.min(...corners.map((p) => p.x)),
        y: Math.min(...corners.map((p) => p.y)),
        off: falseNow(o.visibleWhen) || falseNow(o.enabledWhen),
      });
    });
    return out;
    // `game.state` muda por dentro (o jogo vivo): a camada recalcula quando o slide/documento muda
  }, [doc, slideId, slide, showHidden, game]);
  if (!marks.length) return null;
  const r = 8 / scale;
  return (
    <g data-layer="logic" pointerEvents="none">
      {marks.map((m) => (
        <g key={m.id} data-logic-mark={m.id} data-logic-off={m.off ? true : undefined}>
          {m.off ? (
            <polygon
              points={m.points}
              fill="none"
              stroke={LOGIC_COLORS.falseStroke}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          <circle cx={m.x + r} cy={m.y + r} r={r} fill={LOGIC_COLORS.badge} />
          <text
            x={m.x + r}
            y={m.y + r}
            fill={LOGIC_COLORS.text}
            fontSize={11 / scale}
            fontStyle="italic"
            fontWeight={700}
            textAnchor="middle"
            dominantBaseline="central"
          >
            ƒ
          </text>
        </g>
      ))}
    </g>
  );
}

export const LAYER: CanvasLayerDef = { id: 'logic', order: 13, kind: 'svg', component: LogicLayer };
