/**
 * Camada do HUD DO CAPÍTULO no palco (dono: L08 — docs/PLANO_F6.md L08 (h)/(i); F6_DESENHO §D5.6; EDITOR §0 regra 3):
 *
 * - **palco Normal**: o HUD do capítulo DESENHADO por cima do slide com o MESMO render do jogo (sobreposição, valores
 *   iniciais — `hud/render.ts`), como os objetos herdados do layout: não selecionável. Clicar (ou botão direito) num
 *   objeto do HUD não seleciona nada e mostra a dica "Isto é do HUD do capítulo — **Editar no HUD do Capítulo**"; o
 *   duplo clique não atravessa o HUD (não edita o texto do objeto de baixo).
 *   Respeita `hud: 'hide'`/`'show'` e o padrão dos slides de minigame (`hudOver` = a regra do jogo);
 * - **Editar HUD** (o slide ativo é o HUD): o slide de BAIXO desbotado como referência POR BAIXO dos objetos do HUD, e
 *   o HUD sem o fundo dele (no jogo ele é sobreposição). Contorno (Pedido ao arquiteto do editor — `CanvasLayerDef`
 *   não tem camada "por baixo do slide"): a referência é posta como 1º filho do contêiner do slide montado (o
 *   `SlideView.root.parentElement` da `useCanvas().api.view()`), e uma regra CSS pelo `data-nv-slide` do HUD tira o
 *   fundo dele; tudo sai quando o modo acaba.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { disposeView } from '../../thumbnails/thumb-cache.ts';
import type { ChapterId, ObjectId, SceneObject, Slide, SlideId } from '@vnbobo/format';
import { renderSlide, type SlideView } from '@vnbobo/render';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import type { EditorDoc } from '../../doc/model.ts';
import { viewSlide } from '../../doc/slide-view.ts';
import { openChapterHud } from '../../hud/actions.ts';
import {
  editingHud,
  HUD_EDIT_LABEL,
  HUD_OBJECT_HINT,
  hudEditView,
  hudOver,
  hudReferenceSlide,
} from '../../hud/model.ts';
import { hudEval, hudRenderContext } from '../../hud/render.ts';
import { CANVAS_INTERACTIVE_ATTR, useCanvas, type CanvasLayerDef, type CanvasLayerProps } from '../api.ts';

/** Opacidade do slide de baixo no Editar HUD (a referência "desbotada"). */
export const HUD_REFERENCE_OPACITY = 0.45;

const useStyles = makeStyles({
  host: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' },
  hit: { position: 'absolute', pointerEvents: 'auto', cursor: 'default', transformOrigin: '50% 50%' },
  hint: {
    position: 'absolute',
    pointerEvents: 'auto',
    transformOrigin: '0 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '8px 10px',
    maxWidth: '260px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
    boxShadow: tokens.shadow16,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    whiteSpace: 'normal',
  },
});

/** Caixa de toque (pt do palco) de um objeto de TOPO do HUD visível. */
export interface HudHitBox {
  readonly id: ObjectId;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

/** Os objetos de topo do HUD que aparecem (não ocultos e `visibleWhen` verdadeira com os valores iniciais). */
export function hudHitBoxes(hud: Slide, visible: (expr: string) => boolean): HudHitBox[] {
  const out: HudHitBox[] = [];
  for (const o of hud.objects as readonly SceneObject[]) {
    if (o.hidden) continue;
    if (o.visibleWhen !== undefined && !visible(o.visibleWhen)) continue;
    const w = Math.max(Math.abs(o.w), 6);
    const h = Math.max(Math.abs(o.h), 6);
    out.push({
      id: o.id,
      name: o.name ?? '',
      x: o.x - (w - Math.abs(o.w)) / 2,
      y: o.y - (h - Math.abs(o.h)) / 2,
      w,
      h,
      rot: o.rot ?? 0,
    });
  }
  return out;
}

/** Seletor das caixas de toque do HUD e da dica (o que o duplo clique não pode atravessar). */
const HUD_TARGETS = '[data-hud-hit], [data-hud-hint]';

/**
 * O evento é num objeto do HUD (ou na dica)? Pelo alvo; com o ponteiro capturado pelo palco (o alvo vira o palco), pelo
 * elemento de CIMA no ponto.
 */
export function overHud(e: MouseEvent): boolean {
  const t = e.target as Element | null;
  if (t?.closest?.(HUD_TARGETS)) return true;
  if (!t?.closest?.('[data-testid="slide-canvas"]') || typeof document.elementFromPoint !== 'function') return false;
  return !!document.elementFromPoint(e.clientX, e.clientY)?.closest?.(HUD_TARGETS);
}

/** Chave do capítulo do slide (a mudança de capítulo muda os valores iniciais das variáveis do capítulo). */
function chapterKey(doc: EditorDoc, slide: SlideId): ChapterId | '' {
  for (const c of doc.project.chapters) for (const s of c.sections) if (s.slides.includes(slide)) return c.id;
  return '';
}

/** O HUD desenhado por cima do slide no palco Normal (não selecionável; a dica no clique). */
function HudOnStage({ hud, under, scale }: { hud: Slide; under: SlideId; scale: number }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc) as EditorDoc;
  const variables = doc.project.variables;
  const data = doc.data;
  const stage = doc.project.stage;
  const fonts = doc.project.fonts;
  const chapter = chapterKey(doc, under);
  const host = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<readonly HudHitBox[]>([]);
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  useLayoutEffect(() => {
    const el = host.current;
    const assets = env.assets;
    if (!el || !assets) return;
    const d = docRef.current;
    let view: SlideView | null = renderSlide(el, hud, hudRenderContext(d, under, hud, assets, 'editor'));
    view.root.style.position = 'absolute';
    view.root.style.left = '0';
    view.root.style.top = '0';
    view.root.dataset['hudFor'] = under;
    setBoxes(hudHitBoxes(hud, hudEval(d, under, hud).evaluate));
    return () => {
      if (view) disposeView(view);
      view = null;
    };
    // o HUD muda com o slide dele, as variáveis (valores iniciais), as tabelas lidas, o palco e o capítulo
  }, [env.assets, hud, variables, data, stage, fonts, chapter]);

  // a dica some no próximo clique fora dela (ou Esc)
  useEffect(() => {
    if (!hint) return;
    const away = (e: Event): void => {
      const t = e.target as Element | null;
      if (t?.closest?.('[data-hud-hint]') || t?.closest?.('[data-hud-hit]')) return;
      setHint(null);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setHint(null);
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [hint]);
  // trocar de slide tira a dica
  useEffect(() => setHint(null), [under]);
  // duplo clique num objeto do HUD (ou na dica): NADA — nem a edição de texto do objeto de BAIXO. A camada de texto
  // (E09) e o Rótulo de Variável (L07) ouvem o `dblclick` NATIVO no palco/janela e escolhem o objeto pela geometria; o
  // `onDoubleClick` do React chega tarde (achado do verificador da L08: o duplo clique editava o objeto escondido).
  // Captura na janela = antes de todos eles.
  useEffect(() => {
    const onDbl = (e: MouseEvent): void => {
      if (!overHud(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('dblclick', onDbl, true);
    return () => window.removeEventListener('dblclick', onDbl, true);
  }, []);

  const onHit = (e: ReactPointerEvent<HTMLDivElement> | ReactMouseEvent<HTMLDivElement>): void => {
    e.preventDefault();
    e.stopPropagation();
    const layer = (e.currentTarget.offsetParent as HTMLElement | null) ?? e.currentTarget.parentElement;
    const r = layer?.getBoundingClientRect();
    const x = r ? (e.clientX - r.left) / scale : 0;
    const y = r ? (e.clientY - r.top) / scale : 0;
    const s = env.store.getState();
    // nada fica selecionado (o objeto é do HUD, não deste slide)
    if (s.selection.objects.length) s.select({ objects: [] });
    s.setView({ focus: 'canvas' });
    setHint({ x, y });
  };

  return (
    <>
      <div ref={host} className={styles.host} style={{ width: stage.w, height: stage.h }} data-hud-layer={hud.id} />
      {boxes.map((b) => (
        <div
          key={b.id}
          className={styles.hit}
          style={{ left: b.x, top: b.y, width: b.w, height: b.h, transform: b.rot ? `rotate(${b.rot}deg)` : undefined }}
          {...{ [CANVAS_INTERACTIVE_ATTR]: '' }}
          data-hud-hit={b.id}
          title={`${HUD_OBJECT_HINT}${b.name ? ` (${b.name})` : ''} — ${HUD_EDIT_LABEL}`}
          onPointerDown={onHit}
          onContextMenu={onHit}
        />
      ))}
      {hint ? (
        <div
          className={styles.hint}
          style={{
            left: Math.min(hint.x, stage.w - 270 / Math.max(scale, 0.05)),
            top: Math.min(hint.y + 6 / Math.max(scale, 0.05), stage.h - 90 / Math.max(scale, 0.05)),
            transform: `scale(${1 / Math.max(scale, 0.05)})`,
          }}
          {...{ [CANVAS_INTERACTIVE_ATTR]: '' }}
          data-hud-hint=""
          role="status"
          aria-live="polite"
        >
          <span>{HUD_OBJECT_HINT}.</span>
          <Button
            size="small"
            appearance="primary"
            onClick={() => {
              setHint(null);
              void openChapterHud(env);
            }}
          >
            {HUD_EDIT_LABEL}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** Estilo que tira o FUNDO do slide do HUD no palco (no jogo ele é sobreposição) — um por slide de HUD. */
function hudBackgroundRule(id: SlideId): string {
  const sel = `[data-testid="slide-canvas"] .nv-slide.nv-editor[data-nv-slide="${CSS.escape(id)}"]`;
  return `${sel}{background-color:transparent!important}${sel}>svg.nv-bg{display:none!important}`;
}

/**
 * Editar HUD: o slide de baixo desbotado POR BAIXO do HUD (contorno — o contêiner do slide montado recebe a referência
 * como 1º filho) e o HUD sem fundo.
 */
function HudReference({ hudId, reference }: { hudId: SlideId; reference: SlideId | null }) {
  const env = useEditorEnv();
  const { api, viewVersion } = useCanvas();
  const refSlide = useEditor((s) => (reference ? viewSlide(s.doc, reference) : null));
  const stage = useEditor((s) => s.doc?.project.stage ?? null);
  const fonts = useEditor((s) => s.doc?.project.fonts ?? null);
  const hold = useRef<{ el: HTMLDivElement; view: SlideView | null; key: Slide | null } | null>(null);

  // o fundo do HUD some (regra CSS pelo ID do slide do HUD), enquanto o modo durar
  useLayoutEffect(() => {
    if (typeof document === 'undefined' || typeof CSS === 'undefined') return;
    const style = document.createElement('style');
    style.dataset['hudEdit'] = hudId;
    style.textContent = hudBackgroundRule(hudId);
    document.head.appendChild(style);
    return () => style.remove();
  }, [hudId]);

  // a referência, como 1º filho do contêiner do slide montado (a cada montagem do slide confere que continua lá)
  useLayoutEffect(() => {
    const container = api?.view()?.root.parentElement ?? null;
    if (!container || !stage || !fonts || !env.assets) return;
    let h = hold.current;
    if (!h) {
      const el = document.createElement('div');
      el.dataset['hudReference'] = reference ?? '';
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        width: `${stage.w}px`,
        height: `${stage.h}px`,
        opacity: String(HUD_REFERENCE_OPACITY),
        pointerEvents: 'none',
      });
      h = { el, view: null, key: null };
      hold.current = h;
    }
    if (h.el.parentElement !== container || container.firstChild !== h.el)
      container.insertBefore(h.el, container.firstChild);
    if (h.key !== refSlide) {
      if (h.view) disposeView(h.view);
      h.view = null;
      h.key = refSlide;
      h.el.dataset['hudReference'] = reference ?? '';
      if (refSlide)
        h.view = renderSlide(h.el, refSlide, { project: { stage, fonts }, assets: env.assets, mode: 'still' });
    }
  }, [api, viewVersion, refSlide, reference, stage, fonts, env.assets]);

  useEffect(
    () => () => {
      const h = hold.current;
      hold.current = null;
      if (h?.view) disposeView(h.view);
      h?.el.remove();
    },
    [],
  );
  return null;
}

function HudLayer({ slideId, scale }: CanvasLayerProps) {
  const doc = useEditor((s) => s.doc);
  const editing = useMemo(() => editingHud(doc, slideId), [doc, slideId]);
  const back = useEditor((s) => hudEditView(s.view)?.back ?? null);
  const over = useMemo(() => (editing ? null : hudOver(doc, slideId)), [doc, slideId, editing]);
  const reference = useMemo(
    () => (doc && editing ? hudReferenceSlide(doc, editing, back) : null),
    [doc, editing, back],
  );
  if (editing && editing.hud) return <HudReference hudId={editing.hud.slide} reference={reference} />;
  if (!over) return null;
  return <HudOnStage hud={over.hud} under={slideId} scale={scale} />;
}

export const LAYER: CanvasLayerDef = { id: 'hud', order: 1, kind: 'html', component: HudLayer };
