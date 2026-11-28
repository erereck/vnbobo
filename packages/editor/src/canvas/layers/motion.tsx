/**
 * Camada das ANIMAÇÕES no palco (dono: E10 — docs/EDITOR.md §5.7, §10), no SVG (pt do slide):
 *
 * - **trajetórias** (`animMotion`): o caminho que o CENTRO do objeto percorre (frações do slide,
 *   relativo à posição original — FORMATO §7), com o início verde e o fim vermelho, como o PowerPoint.
 *   Mostra as de todos os objetos com a aba Animações ou o Painel de Animação aberto; senão, só as dos
 *   objetos selecionados;
 * - **Reproduzir** (Animações › Visualizar / Painel de Animação): toca a timeline no `SlideView` do
 *   palco com o amostrador do runtime (`animation/playback.ts`), com o re-render suspenso; no fim, os
 *   objetos voltam ao estado do palco (inclusive o esmaecido de "Mostrar Objetos Ocultos");
 * - **Visualizar a transição** (Transições › Visualizar): `transitions/preview.ts` com o
 *   `runTransition` do jogo;
 * - o **Pincel de Animação** armado ouve a seleção do palco (`animation/painter.ts`).
 *
 * As duas prévias são pedidas pelo estado de visão (`view.ext.animation.play`,
 * `view.ext.transition.preview`) — esta camada é quem tem o palco montado (`useCanvas`).
 */
import type { Effect, ObjectId } from '@vnbobo/format';
import { useEffect, useMemo, useRef } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import { watchPainter } from '../../animation/painter.ts';
import { playTimeline } from '../../animation/playback.ts';
import { animationExt, setAnimationExt } from '../../animation/view.ts';
import { allEffects } from '../../animation/timing.ts';
import { viewSlide } from '../../doc/slide-view.ts';
import { playTransition, previousSlide } from '../../transitions/preview.ts';
import { setTransitionExt, transitionExt } from '../../transitions/view.ts';
import { useCanvas, type CanvasApi, type CanvasLayerDef, type CanvasLayerProps } from '../api.ts';
import { objectBounds } from '../pick.ts';

export const MOTION_COLORS = { path: '#7F7F7F', start: '#2E9E3F', end: '#D13438', selected: '#2B579A' } as const;

interface DrawnPath {
  key: string;
  d: string;
  cx: number;
  cy: number;
  start: [number, number] | null;
  end: [number, number] | null;
  selected: boolean;
}

/** Primeiro e último ponto de um caminho M/L/C/Z (frações). */
function endpoints(d: string): { start: [number, number] | null; end: [number, number] | null } {
  const nums = d.match(/-?\d*\.?\d+(?:[eE][-+]?\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 2) return { start: null, end: null };
  return {
    start: [nums[0] as number, nums[1] as number],
    end: [nums[nums.length - 2] as number, nums[nums.length - 1] as number],
  };
}

/** Devolve os objetos mexidos pela prévia ao estado do palco (o esmaecido dos ocultos incluído). */
function restore(api: CanvasApi, touched: Iterable<ObjectId>): void {
  const v = api.view();
  const ids = [...touched];
  if (v) for (const id of ids) v.get(id)?.resetVisual();
  api.preview?.(new Map(ids.map((id) => [id, {}])));
  api.clearPreview?.();
}

function MotionLayer({ slideId, slide, stage, scale, selected }: CanvasLayerProps) {
  const env = useEditorEnv();
  const { api, viewVersion } = useCanvas();
  const play = useEditor((s) => animationExt(s.view).play);
  const preview = useEditor((s) => transitionExt(s.view).preview);
  const tab = useEditor((s) => s.view.ribbonTab);
  const pane = useEditor((s) => s.view.taskPane);
  const apiRef = useRef(api);
  apiRef.current = api;
  /** Pedidos já tocados (o palco pode trocar de `SlideView` antes de o pedido chegar: espera o certo). */
  const playedToken = useRef<number | null>(null);
  const previewedToken = useRef<number | null>(null);

  // Pincel de Animação armado: o clique no palco aplica (`animation/painter.ts`)
  useEffect(() => watchPainter(env), [env]);

  // --- Reproduzir -----------------------------------------------------------------------------
  useEffect(() => {
    const a = apiRef.current;
    // sem pedido: esquece o último tocado (defesa; o token já nunca se repete — `nextPreviewToken`)
    if (!play) playedToken.current = null;
    if (!play || play.slide !== slideId || !a || playedToken.current === play.token) return;
    const view = a.view();
    if (!view || view.slide.id !== slideId) return; // o palco ainda está trocando de slide (`viewVersion`)
    playedToken.current = play.token;
    const release = a.suspendRerender();
    setAnimationExt(env, { playing: true });
    let done = false;
    const end = (): void => {
      if (done) return;
      done = true;
      restore(a, pb.touched);
      release();
      const ext = animationExt(env.store.getState().view);
      if (ext.play?.token === play.token) setAnimationExt(env, { play: null, playing: false });
    };
    const pb = playTimeline(view, slide, stage, { fromGroup: play.fromGroup, onEnd: () => end() });
    return () => {
      pb.stop();
      end();
    };
    // toca de novo só num pedido novo (`token`); `viewVersion` = o palco montou o slide do pedido
  }, [play?.token, play?.slide, slideId, viewVersion]);

  // --- Visualizar a transição ---------------------------------------------------------------------
  useEffect(() => {
    const a = apiRef.current;
    if (!preview) previewedToken.current = null;
    if (!preview || preview.slide !== slideId || !a || !env.assets || previewedToken.current === preview.token) return;
    const view = a.view();
    const doc = env.store.getState().doc;
    if (view && view.slide.id !== slideId) return; // espera o palco montar o slide (`viewVersion`)
    previewedToken.current = preview.token;
    if (!view || !doc || !view.slide.transition) {
      setTransitionExt(env, { preview: null, playing: false });
      return;
    }
    const release = a.suspendRerender();
    const abort = new AbortController();
    setTransitionExt(env, { playing: true });
    const from = previousSlide(doc, slideId);
    void playTransition(
      view,
      from,
      { stage: doc.project.stage, fonts: doc.project.fonts, assets: env.assets },
      abort.signal,
    )
      .catch(() => undefined)
      .finally(() => {
        release();
        if (transitionExt(env.store.getState().view).preview?.token === preview.token)
          setTransitionExt(env, { preview: null, playing: false });
      });
    return () => abort.abort();
  }, [preview?.token, preview?.slide, slideId, viewVersion]);

  // --- Trajetórias ---------------------------------------------------------------------------------
  const showAll = tab === 'animations' || pane === 'animation';
  const paths = useMemo(() => {
    const out: DrawnPath[] = [];
    const sel = new Set(selected);
    const live = viewSlide(env.store.getState().doc, slideId) ?? slide;
    for (const f of allEffects(live.timeline)) {
      const e: Effect = f.effect;
      const obj = e.target.object;
      if (!showAll && !sel.has(obj)) continue;
      const box = objectBounds(live.objects, obj);
      if (!box) continue;
      e.behaviors.forEach((b, i) => {
        if (b.type !== 'animMotion') return;
        out.push({
          key: `${f.ref.seq}:${f.ref.index}:${i}`,
          d: b.path,
          cx: box.x + box.w / 2,
          cy: box.y + box.h / 2,
          ...endpoints(b.path),
          selected: sel.has(obj),
        });
      });
    }
    return out;
  }, [slide, slideId, selected, showAll, viewVersion, env.store]);

  if (!paths.length) return null;
  const W = stage.w;
  const H = stage.h;
  const r = 4.5 / Math.max(0.05, scale);
  return (
    <g data-testid="motion-paths" pointerEvents="none">
      {paths.map((p) => (
        <g key={p.key} data-motion-path={p.key}>
          <path
            d={p.d}
            transform={`translate(${p.cx} ${p.cy}) scale(${W} ${H})`}
            fill="none"
            stroke={p.selected ? MOTION_COLORS.selected : MOTION_COLORS.path}
            strokeWidth={1.25}
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
          {p.start ? (
            <circle cx={p.cx + p.start[0] * W} cy={p.cy + p.start[1] * H} r={r} fill={MOTION_COLORS.start} />
          ) : null}
          {p.end ? <circle cx={p.cx + p.end[0] * W} cy={p.cy + p.end[1] * H} r={r} fill={MOTION_COLORS.end} /> : null}
        </g>
      ))}
    </g>
  );
}

export const LAYER: CanvasLayerDef = { id: 'motion', order: 15, kind: 'svg', component: MotionLayer };
