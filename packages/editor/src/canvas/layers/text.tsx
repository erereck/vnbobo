/**
 * Camada do TEXTO EM EDIÇÃO no palco (dono: E09 — docs/EDITOR.md §7 regra 8): o editor de texto rico
 * (Tiptap) montado NO LUGAR, na caixa de texto da forma, com a mesma transformação dela (matriz de
 * mundo, inclusive dentro de grupos girados/espelhados) e o CSS do render; o texto renderizado do
 * objeto fica com `opacity: 0` enquanto edita e o re-render do palco fica suspenso (a sessão o solta
 * uma vez quando a forma muda de altura/escala com o autoajuste).
 *
 * Como a edição começa (§3.4): F2 (`text.edit`, todo o texto selecionado), duplo clique na forma
 * (cursor no ponto, palavra selecionada) ou começar a digitar com UMA forma selecionada e o foco no
 * palco (o que foi digitado substitui o texto, como no PowerPoint). Sai com Esc, clique fora, outro
 * slide ou foco nas miniaturas.
 */
import { makeStyles } from '@fluentui/react-components';
import { isMirrored, objectMatrix, worldMatrix, type Placement, type ShapeObject, type TextBody } from '@vnbobo/format';
import { useEffect, useRef } from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../../app/env.tsx';
import { handleShortcut, isInteractiveTarget, isTypingTarget } from '../../commands-ui/shortcuts.ts';
import { textShortcut } from '../../commands-ui/text.commands.ts';
import { placeOfObject, readObject, type ReadonlyObject } from '../../doc/slide-view.ts';
import { beginTextEdit, takeTextStart } from '../../text/active.ts';
import { createTextMeasurer, textRectOf, type TextMeasurer } from '../../text/measure.ts';
import { defaultTextBodyFor, TextEditSession } from '../../text/session.ts';
import {
  CANVAS_INTERACTIVE_ATTR,
  useCanvas,
  type CanvasApi,
  type CanvasLayerDef,
  type CanvasLayerProps,
} from '../api.ts';
import { pickLeaf } from '../pick.ts';
import { pickOptions } from '../tools/select.ts';

const ANCHOR: Record<TextBody['anchor'], string> = {
  t: 'flex-start',
  ctr: 'center',
  b: 'flex-end',
  just: 'center',
  dist: 'center',
};

const useStyles = makeStyles({
  box: { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', pointerEvents: 'none' },
  text: {
    position: 'absolute',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'visible',
    overflowWrap: 'break-word',
    boxSizing: 'border-box',
    transformOrigin: '50% 50%',
    pointerEvents: 'auto',
    cursor: 'text',
    lineHeight: 'normal',
    fontSize: 0,
    textAlign: 'left',
    '& .nv-text-editor': { outline: 'none', minHeight: '1px', flex: 'none', fontSize: 0 },
  },
});

/** Seletor CSS (atributo) com o ID escapado. */
function attr(id: string): string {
  return id.replace(/["\\]/g, '\\$&');
}

/** Esconde o texto (e a imagem pronta) renderizado do objeto no PALCO enquanto ele é editado. */
function hideRenderedText(doc: Document, id: string): () => void {
  const style = doc.createElement('style');
  style.dataset['nvTextEdit'] = id;
  const o = `[data-testid="slide-canvas"] .nv-o[data-nv-id="${attr(id)}"] > .nv-c`;
  style.textContent = `${o} > .nv-text{opacity:0 !important}${o} > .nv-raster{visibility:hidden !important}`;
  doc.head.appendChild(style);
  return () => style.remove();
}

interface Geometry {
  matrix: readonly number[];
  mirrored: boolean;
  rect: { x: number; y: number; w: number; h: number };
  body: TextBody;
  w: number;
  h: number;
}

/** Caixa do texto do objeto: matriz de mundo (cadeia de grupos) e o retângulo de texto menos as margens. */
function geometryOf(objectOf: (id: string) => ReadonlyObject | null, chain: readonly string[]): Geometry | null {
  const objects = chain.map(objectOf);
  const o = objects[objects.length - 1];
  if (!o || o.kind !== 'shape' || objects.some((x) => !x)) return null;
  const m = worldMatrix(objects as unknown as Placement[]);
  const body = (o.text as TextBody | undefined) ?? defaultTextBodyFor(o);
  const tr = textRectOf((o as unknown as ShapeObject).geometry, o.w, o.h);
  const ins = body.insets;
  return {
    matrix: m,
    mirrored: isMirrored(m),
    rect: {
      x: tr.x + ins.l,
      y: tr.y + ins.t,
      w: Math.max(0, tr.w - ins.l - ins.r),
      h: Math.max(0, tr.h - ins.t - ins.b),
    },
    body,
    w: o.w,
    h: o.h,
  };
}

/** Até quando (ms) depois de a edição começar o duplo clique ainda posiciona o cursor. */
const DOUBLE_CLICK_WINDOW_MS = 1000;
/** Espera máxima pela remontagem do palco antes de mostrar o texto renderizado de novo. */
const UNHIDE_TIMEOUT_MS = 1500;

function TextEditLayer({ slideId, scale }: CanvasLayerProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const { api, viewVersion } = useCanvas();
  const apiRef = useRef<CanvasApi | null>(api);
  apiRef.current = api;
  // o registro de comandos (a tecla do app dentro do texto — Ctrl+Enter = Nova Fala)
  const reg = useUiRegistries();
  const registries = useRef(reg);
  registries.current = reg;
  const versionRef = useRef(viewVersion);
  versionRef.current = viewVersion;
  /** Sessão atual e quando começou (o duplo clique da ferramenta `select` posiciona o cursor). */
  const live = useRef<{ session: TextEditSession; since: number } | null>(null);
  const editing = useEditor((s) => s.view.editingText);
  // o objeto em edição (referência estável do documento)
  const object = useEditor((s) =>
    s.view.editingText && s.doc ? readObject(s.doc, slideId, s.view.editingText) : null,
  );
  const doc = useEditor((s) => s.doc);
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const measurer = useRef<TextMeasurer | null>(null);

  // medidor (autoajuste) do projeto aberto
  const project = useEditor((s) => s.doc?.project ?? null);
  const stage = project?.stage;
  const fonts = project?.fonts;
  useEffect(() => {
    if (!stage || !fonts || !env.assets || typeof document === 'undefined') return;
    const m = createTextMeasurer({ project: { stage, fonts }, assets: env.assets });
    measurer.current = m;
    return () => {
      m.dispose();
      if (measurer.current === m) measurer.current = null;
    };
  }, [stage, fonts, env.assets]);

  // sessão de edição: criada quando `view.editingText` aponta para uma forma deste slide
  const editable = object?.kind === 'shape';
  useEffect(() => {
    const el = host.current;
    if (!editing || !editable || !el) return;
    const store = env.store;
    const start = takeTextStart(store, editing) ?? { mode: 'end' as const };
    const unhide = hideRenderedText(el.ownerDocument, editing);
    let session: TextEditSession;
    try {
      session = new TextEditSession({
        store,
        slide: slideId,
        id: editing,
        element: el,
        measurer: measurer.current,
        suspend: () => apiRef.current?.suspendRerender() ?? (() => undefined),
        shortcut: (key) => textShortcut(env, key),
        // Ctrl+Enter (Nova Fala) dentro do texto em edição: ao REGISTRO (pedido E15 (3), V03)
        appKey: (event) => {
          const registry = registries.current?.commands;
          return !!registry && handleShortcut(event, registry, env) !== 'none';
        },
        start,
        onClose: (reason) => {
          if (reason === 'escape') {
            // como no PowerPoint: a forma continua selecionada e o teclado volta ao palco
            el.closest<HTMLElement>('[data-testid="slide-canvas"]')?.focus({ preventScroll: true });
          }
        },
      });
    } catch (e) {
      unhide();
      store.getState().notify('warning', (e as Error).message);
      store.getState().setView({ editingText: null });
      return;
    }
    live.current = { session, since: performance.now() };
    return () => {
      if (live.current?.session === session) live.current = null;
      session.close();
      // o palco remonta com o texto novo ao soltar a suspensão: até lá o renderizado é o ANTIGO
      if (!session.stagePending) {
        unhide();
        return;
      }
      const v0 = versionRef.current;
      const t0 = performance.now();
      const wait = (): void => {
        if (versionRef.current !== v0 || performance.now() - t0 > UNHIDE_TIMEOUT_MS) unhide();
        else requestAnimationFrame(wait);
      };
      requestAnimationFrame(wait);
    };
  }, [editing, editable, slideId, env]);

  // Duplo clique numa forma: edita com o cursor no ponto (e a palavra em volta selecionada), como
  // no PowerPoint. Pelo evento `dblclick` no PALCO inteiro: no Edge o `detail` dos eventos de
  // PONTEIRO é sempre 0 (medido — o "2º clique" da ferramenta `select` não chega) e, com a captura
  // do ponteiro da ferramenta, o `dblclick` vai para o palco, não para a página do slide.
  useEffect(() => {
    const viewport = root.current?.closest<HTMLElement>('[data-testid="slide-canvas"]');
    if (!viewport) return;
    const onDbl = (e: MouseEvent): void => {
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      // dentro do texto em edição o ProseMirror seleciona a palavra sozinho
      if ((e.target as Element | null)?.closest?.('.nv-text-editor')) return;
      const a = apiRef.current;
      const st = env.store.getState();
      if (!a || !st.doc || st.view.tool !== 'select' || st.selection.slide !== a.slideId) return;
      const p = a.screenToSlide(e.clientX, e.clientY);
      const leaf = pickLeaf(a.slide.objects, p.x, p.y, pickOptions(a, null));
      const o = leaf ? readObject(st.doc, a.slideId, leaf) : null;
      if (!leaf || o?.kind !== 'shape' || o.locked) return;
      e.preventDefault();
      if (st.view.editingText === leaf) {
        // a ferramenta `select` já ligou a edição no 2º clique (navegador que dá `detail` ao
        // ponteiro): só o cursor no ponto + a palavra
        const cur = live.current;
        if (cur && cur.session.id === leaf && performance.now() - cur.since < DOUBLE_CLICK_WINDOW_MS) {
          cur.session.placeAt(e.clientX, e.clientY, !!o.text);
        }
        return;
      }
      const sel = st.selection.objects;
      if (sel.length !== 1 || sel[0] !== leaf) st.select({ objects: [leaf] });
      beginTextEdit(env.store, leaf, { mode: 'point', x: e.clientX, y: e.clientY, word: !!o.text });
    };
    viewport.addEventListener('dblclick', onDbl);
    return () => viewport.removeEventListener('dblclick', onDbl);
  }, [env]);

  // começar a digitar com uma forma selecionada (foco no palco): o texto digitado substitui o dela
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (isTypingTarget(e.target) || isInteractiveTarget(e.target)) return;
      const st = env.store.getState();
      // com as KeyTips na tela as letras são delas (defesa: hoje a ordem da captura já resolve — pedido 9 do E03, W5)
      if (st.view.focus !== 'canvas' || st.view.editingText || st.view.modals.length || st.view.preview) return;
      if (st.view.keyTips) return;
      if (!st.doc || !st.selection.slide || st.selection.slide !== slideId || st.selection.objects.length !== 1) return;
      const id = st.selection.objects[0] as string;
      if (readObject(st.doc, slideId, id)?.kind !== 'shape') return;
      e.preventDefault();
      e.stopPropagation();
      beginTextEdit(env.store, id, { mode: 'replace', text: e.key });
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [env, slideId]);

  const geo =
    editing && editable && doc
      ? geometryOf(
          (id) => readObject(doc, slideId, id),
          [...(placeOfObject(doc, slideId, editing)?.ancestors ?? []), editing],
        )
      : null;
  const body = geo?.body;
  const transforms: string[] = [];
  if (body?.rot) transforms.push(`rotate(${body.rot}deg)`);
  if (body?.vert === 'vert270') transforms.push('rotate(180deg)');
  if (geo?.mirrored) transforms.push('scaleX(-1)');

  return (
    <div ref={root} data-text-layer="">
      {geo && body ? (
        <div
          className={styles.box}
          style={{ width: geo.w, height: geo.h, transform: `matrix(${geo.matrix.join(',')})` }}
          data-text-edit={editing ?? undefined}
        >
          <div
            className={styles.text}
            style={{
              left: geo.rect.x,
              top: geo.rect.y,
              width: geo.rect.w,
              height: geo.rect.h,
              justifyContent: ANCHOR[body.anchor] ?? 'flex-start',
              ...(body.anchorCenter ? { alignItems: 'center' } : {}),
              ...(body.vert && body.vert !== 'horz'
                ? { writingMode: body.vert === 'mongolianVert' ? 'vertical-lr' : 'vertical-rl' }
                : {}),
              ...(transforms.length ? { transform: transforms.join(' ') } : {}),
              outline: `${1 / Math.max(scale, 0.01)}px dashed rgba(94, 94, 94, 0.9)`,
            }}
            // cliques no texto são do editor (a ferramenta do palco não reseleciona)
            {...{ [CANVAS_INTERACTIVE_ATTR]: '' }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div ref={host} />
          </div>
        </div>
      ) : (
        <div ref={host} hidden />
      )}
    </div>
  );
}

export const LAYER: CanvasLayerDef = { id: 'text', order: 50, kind: 'html', component: TextEditLayer };
