/**
 * Camada do modo CORTAR (dono: E05): a imagem INTEIRA esmaecida no quadro dela, a parte que fica
 * (a caixa) por cima com opacidade normal, contorno tracejado do quadro e as 8 alças pretas de
 * corte (cantos em "L", lados em barra), como no PowerPoint. Enquanto o modo dura, a imagem
 * montada no slide fica escondida (`api.preview` com opacidade 0) para a prévia do corte valer
 * sozinha; o slide volta ao normal ao sair. Sai sozinho se a imagem deixar de estar no slide ou
 * de estar selecionada.
 */
import { applyToPoint, type ImageRef, type Insets, type Placement } from '@vnbobo/format';
import { useEffect, useId } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import { placementOf } from '../../doc/commands/canvas.ts';
import { useCanvas, useCanvasGesture, type CanvasLayerDef, type CanvasLayerProps } from '../api.ts';
import { fullFrame, NO_CROP } from '../crop.ts';
import { handleLayout } from '../handles.ts';
import { locate } from '../transform.ts';
import { exitCropMode } from '../tools/crop.ts';
import { previewWorld } from '../tools/select.ts';

/** Comprimento das alças de corte (px de tela) e espessura. */
export const CROP_HANDLE = { lengthPx: 12, widthPx: 4 } as const;

function CropLayer({ slide, selected, scale }: CanvasLayerProps) {
  const env = useEditorEnv();
  const { api, viewVersion } = useCanvas();
  const cropping = useEditor((s) => s.view.cropping);
  const live = useCanvasGesture((g) => g.crop);
  const clip = useId().replace(/:/g, '_');
  const loc = cropping ? locate(slide.objects, cropping) : null;
  const valid =
    !!loc &&
    loc.object.kind === 'image' &&
    selected.includes(loc.object.id) &&
    !loc.object.locked &&
    !loc.ancestors.some((a) => a.locked);

  // a imagem montada some enquanto corta (a prévia desta camada vale sozinha)
  useEffect(() => {
    if (!cropping || !valid || !api) return;
    api.preview?.(new Map([[cropping, { opacity: 0 }]]));
    return () => api.clearPreview?.();
  }, [api, cropping, valid, viewVersion]);

  // imagem que saiu do slide, outra seleção, objeto travado: sai do modo Cortar
  useEffect(() => {
    if (cropping && !valid) exitCropMode(env);
  }, [cropping, valid, env]);

  if (!cropping || !loc || !valid || loc.object.kind !== 'image') return null;
  const o = loc.object;
  const state: { crop: Insets; box: Placement } =
    live && live.id === cropping
      ? { crop: live.crop, box: live.box }
      : { crop: o.image.crop ?? NO_CROP, box: placementOf(o) };
  const world = previewWorld(loc, state.box);
  const f = fullFrame(state.box, state.crop);
  const { crop: _crop, ...plain } = o.image;
  const ref: ImageRef = plain;
  const href = env.assets?.imageUrl(ref, { w: f.w, h: f.h }) ?? '';
  const len = CROP_HANDLE.lengthPx / scale;
  const { w, h } = state.box;
  const bars = handleLayout(world, state.box, scale, { rotatable: false }).resize.map((hnd) => {
    // a alça em coordenadas LOCAIS (a camada desenha no referencial da caixa)
    const lx = hnd.id.includes('w') ? 0 : hnd.id.includes('e') ? w : w / 2;
    const ly = hnd.id.includes('n') ? 0 : hnd.id.includes('s') ? h : h / 2;
    const dx = hnd.id.includes('w') ? 1 : -1;
    const dy = hnd.id.includes('n') ? 1 : -1;
    const d =
      hnd.id.length === 2
        ? `M ${lx + dx * len} ${ly} L ${lx} ${ly} L ${lx} ${ly + dy * len}`
        : hnd.id === 'n' || hnd.id === 's'
          ? `M ${lx - len / 2} ${ly} L ${lx + len / 2} ${ly}`
          : `M ${lx} ${ly - len / 2} L ${lx} ${ly + len / 2}`;
    return { id: hnd.id, d };
  });
  const m = world;
  const origin = applyToPoint(m, { x: 0, y: 0 });
  return (
    <g
      data-testid="crop-layer"
      data-object={o.id}
      transform={`matrix(${m[0]} ${m[1]} ${m[2]} ${m[3]} ${origin.x} ${origin.y})`}
    >
      <defs>
        <clipPath id={clip}>
          <rect x={0} y={0} width={w} height={h} />
        </clipPath>
      </defs>
      <image href={href} x={f.x} y={f.y} width={f.w} height={f.h} preserveAspectRatio="none" opacity={0.35} />
      <image
        href={href}
        x={f.x}
        y={f.y}
        width={f.w}
        height={f.h}
        preserveAspectRatio="none"
        clipPath={`url(#${clip})`}
      />
      <rect
        x={f.x}
        y={f.y}
        width={f.w}
        height={f.h}
        fill="none"
        stroke="#5E5E5E"
        strokeWidth={1}
        strokeDasharray="4 3"
        vectorEffect="non-scaling-stroke"
      />
      <rect
        x={0}
        y={0}
        width={w}
        height={h}
        fill="none"
        stroke="#000"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {bars.map((b) => (
        <path
          key={b.id}
          data-handle={b.id}
          d={b.d}
          fill="none"
          stroke="#000"
          strokeWidth={CROP_HANDLE.widthPx}
          strokeLinecap="square"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

export const LAYER: CanvasLayerDef = { id: 'crop', order: 110, kind: 'svg', component: CropLayer };
