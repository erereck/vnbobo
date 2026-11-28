/**
 * PALCO do Slide Mestre (V05): os objetos do layout desenhados pelo MESMO `@vnbobo/render` do palco
 * (`createSlideHost`, modo editor) a partir do pseudo-slide `layout:<id>` (V02, `viewSlide`) — ou, na
 * PRÉVIA, a fala de exemplo resolvida pelo formato (`layoutSample`) com a máquina de escrever e as entradas
 * TOCANDO (`playTimeline`, o mesmo amostrador do "Reproduzir" do Painel de Animação).
 *
 * Edição: clique seleciona (Shift soma), arrastar move (o objeto anda pelo `setVisual` durante o gesto e
 * UM comando no fim — `transformObjects` no pseudo-slide: 1 entrada, todas as falas), as vagas aparecem
 * com o nome do papel (como os espaços reservados do Slide Mestre do PowerPoint).
 *
 * Contorno: o palco do editor (`SlideCanvas`, camada de seleção e Formatar) é preso ao slide ATIVO da
 * seleção, e `normalizeSelection` não aceita o pseudo-slide `layout:<id>` (pedido 2 ao arquiteto do editor
 * no CONTRACT); até lá o Slide Mestre tem este palco próprio, com as MESMAS operações do documento.
 */
import { makeStyles, tokens } from '@fluentui/react-components';
import type { LayoutDef, ObjectId, Rect, Slide } from '@vnbobo/format';
import { NEUTRAL_VISUAL, type SlideView } from '@vnbobo/render';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import { playTimeline, type Playback } from '../animation/playback.ts';
import { fitScale } from '../canvas/fit.ts';
import { createSlideHost, type SlideHost } from '../canvas/host.ts';
import { objectBounds, pickObject } from '../canvas/pick.ts';
import { roleName } from '../doc/commands/layouts.ts';
import { transformObjects } from '../doc/commands/objects.ts';
import type { EditorDoc } from '../doc/model.ts';
import { layoutSlideId, viewSlide } from '../doc/slide-view.ts';
import { cachedLayoutSample } from './sample.ts';

const useStyles = makeStyles({
  viewport: {
    position: 'relative',
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    overflow: 'hidden',
    backgroundColor: '#D9D9D9',
    outline: 'none',
    ':focus-visible': { boxShadow: `inset 0 0 0 2px ${tokens.colorBrandStroke1}` },
  },
  page: { position: 'absolute', boxShadow: '0 1px 6px rgba(0,0,0,.35)', backgroundColor: '#FFFFFF' },
  layer: { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0' },
  overlay: { position: 'absolute', inset: 0, pointerEvents: 'none' },
  box: { position: 'absolute', border: `1px solid ${tokens.colorBrandStroke1}`, boxSizing: 'border-box' },
  slot: {
    position: 'absolute',
    border: '1px dashed rgba(0,0,0,.45)',
    boxSizing: 'border-box',
  },
  tag: {
    position: 'absolute',
    left: 0,
    top: '-18px',
    padding: '0 4px',
    fontSize: '11px',
    lineHeight: '16px',
    color: '#FFFFFF',
    backgroundColor: tokens.colorBrandBackground,
    borderRadius: '2px',
    whiteSpace: 'nowrap',
  },
  checker: {
    backgroundImage:
      'linear-gradient(45deg,#ccc 25%,transparent 25%),linear-gradient(-45deg,#ccc 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#ccc 75%),linear-gradient(-45deg,transparent 75%,#ccc 75%)',
    backgroundSize: '16px 16px',
    backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
  },
});

export interface MasterStageProps {
  readonly doc: EditorDoc;
  readonly layout: LayoutDef;
  readonly mode: 'edit' | 'preview';
  readonly selected: readonly ObjectId[];
  onSelect(ids: readonly ObjectId[]): void;
  /** Muda = toca a prévia de novo. */
  readonly playToken: number;
}

/** Margem do papel no palco (px). */
const MARGIN = 24;

export function MasterStage({ doc, layout, mode, selected, onSelect, playToken }: MasterStageProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const viewport = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const host = useRef<SlideHost | null>(null);
  const playback = useRef<Playback | null>(null);
  const drag = useRef<{ x: number; y: number; ids: ObjectId[]; dx: number; dy: number; pointer: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<SlideView | null>(null);
  const [offset, setOffset] = useState({ dx: 0, dy: 0 });
  const stage = doc.project.stage;
  const fonts = doc.project.fonts;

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

  const slide: Slide | null = useMemo(() => {
    if (mode === 'preview') return cachedLayoutSample(doc.project, layout).slide;
    return viewSlide(doc, layoutSlideId(layout.id));
  }, [doc, layout, mode]);

  useEffect(() => {
    if (!layer.current || !env.assets) return;
    // edição: a raiz TRANSPARENTE ('overlay' do render) — o xadrez mostra onde o palco de cada fala aparece
    const created = createSlideHost(layer.current, {
      project: { stage, fonts },
      assets: env.assets,
      mode: 'editor',
      overlay: mode === 'edit',
    });
    host.current = created;
    return () => {
      playback.current?.stop();
      created.dispose();
      if (host.current === created) host.current = null;
    };
  }, [env.assets, stage, fonts, mode]);

  useEffect(() => {
    const h = host.current;
    if (!h || !slide) return;
    let alive = true;
    playback.current?.stop();
    void h.show(slide).then((v) => {
      if (!alive || !v) return;
      setView(v);
      if (mode === 'preview') playback.current = playTimeline(v, slide, stage);
    });
    return () => {
      alive = false;
    };
  }, [slide, mode, stage, playToken, env.assets]);

  const scale = fitScale(Math.max(1, size.w), Math.max(1, size.h), { w: stage.w, h: stage.h }, MARGIN);
  const left = Math.max(0, (size.w - stage.w * scale) / 2);
  const top = Math.max(0, (size.h - stage.h * scale) / 2);

  const toSlide = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = viewport.current?.getBoundingClientRect();
    return { x: (e.clientX - (r?.left ?? 0) - left) / scale, y: (e.clientY - (r?.top ?? 0) - top) / scale };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    viewport.current?.focus();
    if (mode !== 'edit' || !slide || e.button !== 0) return;
    const p = toSlide(e);
    const id = pickObject(slide.objects, p.x, p.y, { includeHidden: true });
    if (!id) {
      if (!e.shiftKey) onSelect([]);
      return;
    }
    let next: ObjectId[];
    if (e.shiftKey) next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    else next = selected.includes(id) ? [...selected] : [id];
    onSelect(next);
    if (!next.includes(id)) return;
    drag.current = { x: p.x, y: p.y, ids: next, dx: 0, dy: 0, pointer: e.pointerId };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const p = toSlide(e);
    d.dx = Math.round((p.x - d.x) * 10) / 10;
    d.dy = Math.round((p.y - d.y) * 10) / 10;
    for (const id of d.ids) view?.get(id)?.setVisual({ ...NEUTRAL_VISUAL, tx: d.dx, ty: d.dy });
    setOffset({ dx: d.dx, dy: d.dy });
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setOffset({ dx: 0, dy: 0 });
    for (const id of d.ids) view?.get(id)?.setVisual(NEUTRAL_VISUAL);
    if (Math.abs(d.dx) < 0.5 && Math.abs(d.dy) < 0.5) return;
    const items = d.ids.flatMap((id) => {
      const o = slide?.objects.find((x) => x.id === id);
      return o ? [{ id, x: Math.round((o.x + d.dx) * 10) / 10, y: Math.round((o.y + d.dy) * 10) / 10 }] : [];
    });
    if (items.length) {
      env.store.getState().dispatch(transformObjects, {
        slide: layoutSlideId(layout.id),
        items,
        label: items.length > 1 ? 'Mover objetos do layout' : 'Mover objeto do layout',
      });
    }
  };

  const boundsOf = (id: ObjectId): Rect | null => (slide ? objectBounds(slide.objects, id) : null);
  const px = (r: Rect, dx = 0, dy = 0) => ({
    left: `${left + (r.x + dx) * scale}px`,
    top: `${top + (r.y + dy) * scale}px`,
    width: `${Math.max(1, r.w * scale)}px`,
    height: `${Math.max(1, r.h * scale)}px`,
  });

  return (
    <div
      ref={viewport}
      className={styles.viewport}
      tabIndex={0}
      role="application"
      aria-label={mode === 'edit' ? `Slide Mestre: ${layout.name}` : `Prévia do layout ${layout.name}`}
      data-master-stage={mode}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className={mode === 'edit' ? `${styles.page} ${styles.checker}` : styles.page}
        style={{ left: `${left}px`, top: `${top}px`, width: `${stage.w * scale}px`, height: `${stage.h * scale}px` }}
      >
        <div
          ref={layer}
          className={styles.layer}
          style={{ transform: `scale(${scale})`, width: stage.w, height: stage.h }}
        />
      </div>
      {mode === 'edit' && slide ? (
        <div className={styles.overlay} data-view={view ? 'ready' : 'loading'}>
          {(layout.slots ?? []).map((s) => {
            const b = boundsOf(s.object);
            return b ? (
              <div
                key={`${s.role}${s.object}`}
                className={styles.slot}
                style={px(b)}
                data-slot={s.role}
                data-slot-object={s.object}
              >
                <span className={styles.tag}>
                  {roleName(s.role)}
                  {s.side ? (s.side === 'left' ? ' (esq.)' : ' (dir.)') : ''}
                </span>
              </div>
            ) : null;
          })}
          {selected.map((id) => {
            const b = boundsOf(id);
            return b ? (
              <div key={id} className={styles.box} style={px(b, offset.dx, offset.dy)} data-selected={id} />
            ) : null;
          })}
        </div>
      ) : null}
    </div>
  );
}
