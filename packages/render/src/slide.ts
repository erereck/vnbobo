/**
 * `renderSlide`: monta o slide (fundo + objetos) e devolve a `SlideView` com handles,
 * teste de toque, `ready()` e `dispose()` (ciclo de vida com limpeza total).
 */
import { resolveSlideFilter, type ImageRef, type ObjectId, type Slide } from '@vnbobo/format';
import { ensureBaseStyles, html, px, svg, cssColor } from './css.ts';
import { createSlideFilter, inFilterScope } from './filter.ts';
import { waitForSlideFonts } from './fonts.ts';
import { hitTest, type HitScene } from './hit.ts';
import { mountObject, type MountContext, type ObjectNode } from './node.ts';
import { applyFill, createDefs, svgPaint } from './paint.ts';
import type { AssetResolver, HitResult, HitTestOptions, ObjectHandle, RenderContext, SlideView } from './index.ts';

/** Cor do palco quando o fundo é `none` (FORMATO §5: "preto do palco"). */
const STAGE_BLACK = '#000000';

function decodeImage(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) return Promise.resolve();
  if (typeof img.decode === 'function') return img.decode().catch(() => undefined);
  return new Promise((done) => {
    img.addEventListener('load', () => done(), { once: true });
    img.addEventListener('error', () => done(), { once: true });
  });
}

function preloadUrl(doc: Document, url: string): Promise<void> {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  if (!view || typeof view.Image !== 'function') return Promise.resolve();
  const img = new view.Image();
  img.decoding = 'async';
  img.src = url;
  return decodeImage(img);
}

/**
 * PE46: o `decode()` de uma imagem SVG (`<image>` do fundo, dos preenchimentos e das imagens recortadas). O
 * `SVGImageElement.decode` do Chromium quando houver; senão (ou se ele rejeitar) a mesma URL num `Image` à parte — o
 * cache de imagens do navegador é o mesmo.
 */
function decodeSvgImage(doc: Document, el: Element, url: string): Promise<void> {
  const d = (el as Element & { decode?: () => Promise<void> }).decode;
  if (typeof d === 'function') return d.call(el).catch(() => preloadUrl(doc, url));
  return preloadUrl(doc, url);
}

/**
 * PE47: uma URL de imagem que a montagem pediu ao resolvedor (o `rebindImages` pede de novo com os MESMOS argumentos e
 * troca no DOM a URL que mudou). Uma por (referência, tamanho): trocar a imagem várias vezes não acumula.
 */
interface ImageBinding {
  ref: ImageRef;
  displayPt: { w: number; h: number } | undefined;
  url: string;
}

/** PE47: o resolvedor da montagem, que anota cada `imageUrl` (a URL provisória de um pacote a caminho, a definitiva…). */
function recordingResolver(base: AssetResolver, out: Map<string, ImageBinding>): AssetResolver {
  const r: AssetResolver = {
    imageUrl(ref, displayPt) {
      const url = base.imageUrl(ref, displayPt);
      const key = JSON.stringify([ref.asset, ref.colorOps ?? null, displayPt ? [displayPt.w, displayPt.h] : null]);
      const b = out.get(key);
      if (b) b.url = url;
      else out.set(key, { ref, displayPt, url });
      return url;
    },
    mediaUrl: (asset) => base.mediaUrl(asset),
  };
  if (base.prepare) r.prepare = base.prepare.bind(base);
  return r;
}

/** PE47: `url("…")` como o render escreve no `background-image` (o preenchimento de imagem do texto). */
function cssUrl(url: string): string {
  return `url("${url.replace(/"/g, '%22')}")`;
}

/** PE46/PE47: a imagem segurada (opacidade 0 até o `decode()`) — o estilo de antes e a geração do esmaecer. */
interface HeldImage {
  restore: string;
  target: number;
  gen: number;
}

class View implements SlideView {
  readonly slide: Slide;
  readonly root: HTMLElement;
  readonly objects: ReadonlyMap<ObjectId, ObjectHandle>;
  private readonly nodes: ObjectNode[];
  private readonly names = new Map<string, ObjectNode[]>();
  private readonly scene: HitScene;
  private readonly m: MountContext;
  private readonly ctx: RenderContext;
  private readyPromise: Promise<void> | null = null;
  private disposed = false;
  /** PE46: URLs das imagens SVG cujo `decode()` do `ready()` já terminou. */
  private readonly decodedUrls = new Set<string>();
  /** PE46: o `decode()` de cada URL SVG pedido pelo `ready()` (o `holdUndecoded` revela no 1º que terminar). */
  private readonly urlDecodes = new Map<string, Promise<void>>();
  /** PE46/PE47: elementos segurados (`holdUndecoded` é idempotente; o `rebindImages` segura de novo o que trocou). */
  private readonly held = new Map<Element, HeldImage>();
  /** PE47: as URLs que a montagem pediu (`recordingResolver`) e o resolvedor de verdade. */
  private readonly bindings: Map<string, ImageBinding>;
  private readonly baseAssets: AssetResolver;

  constructor(
    slide: Slide,
    root: HTMLElement,
    m: MountContext,
    ctx: RenderContext,
    bindings: Map<string, ImageBinding> = new Map(),
  ) {
    this.bindings = bindings;
    this.baseAssets = ctx.assets;
    this.slide = slide;
    this.root = root;
    this.m = m;
    this.ctx = ctx;
    this.nodes = m.nodes;
    const map = new Map<ObjectId, ObjectHandle>();
    for (const n of m.nodes) {
      if (!map.has(n.id)) map.set(n.id, n);
      const list = this.names.get(n.object.name);
      if (list) list.push(n);
      else this.names.set(n.object.name, [n]);
    }
    this.objects = map;
    this.scene = { nodes: m.nodes, triggers: m.triggers };
  }

  get(id: ObjectId): ObjectHandle | undefined {
    return this.objects.get(id);
  }

  byName(name: string): ObjectHandle[] {
    return [...(this.names.get(name) ?? [])];
  }

  /** Regra normativa em `hit.ts`. O resultado traz `link` (`LinkedHitResult`) quando o alvo é um trecho com link. */
  hitTest(x: number, y: number, opts?: HitTestOptions): HitResult | null {
    if (this.disposed) return null;
    return hitTest(this.scene, x, y, opts);
  }

  refresh(): void {
    if (this.disposed) return;
    for (const n of this.nodes) n.refresh();
  }

  ready(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    const doc = this.m.doc;
    const waits: Promise<unknown>[] = [];
    for (const img of this.m.images) waits.push(decodeImage(img));
    for (const url of this.m.defs.imageUrls) {
      const p = preloadUrl(doc, url).then(() => void this.decodedUrls.add(url));
      this.urlDecodes.set(url, p);
      waits.push(p);
    }
    waits.push(waitForSlideFonts(doc, this.slide, this.ctx.project).catch(() => undefined));
    this.readyPromise = Promise.all(waits).then(() => {
      // F5 (P01): com as fontes carregadas as medidas mudam — reajusta o texto de fala (antes de alguém
      // dividir as partes: o runtime só pede `textParts()` depois do `ready`) SÓ onde a medida da montagem
      // foi feita com alguma fonte carregando (`speechFitStale`); a do slide com as fontes prontas vale
      if (this.disposed || this.m.textScale === 1) return;
      for (const n of this.nodes) if (!n.partsRequested && n.speechTarget() !== null && n.speechFitStale) n.fitSpeech();
    });
    return this.readyPromise;
  }

  /**
   * PE46: o teto do `ready()` venceu — cada imagem ainda não decodificada (`<img>` incompleto; `<image>` SVG cuja URL o
   * `ready()` ainda não decodificou) fica com opacidade 0 e aparece depois do `decode()` dela, num esmaecer de `fadeMs`
   * até a opacidade de antes (o `opacity` da imagem com transparência continua valendo). Só mexe no ESTILO do elemento
   * da imagem (o objeto, as animações e o toque continuam iguais).
   */
  holdUndecoded(opts: { fadeMs: number }): number {
    if (this.disposed) return 0;
    const doc = this.m.doc;
    let n = 0;
    const hold = (el: HTMLElement | SVGElement, decoded: Promise<void>): void => {
      if (this.held.has(el)) return;
      this.holdElement(el, decoded, opts.fadeMs);
      n++;
    };
    for (const img of this.m.images) if (!(img.complete && img.naturalWidth > 0)) hold(img, decodeImage(img));
    for (const el of this.root.querySelectorAll('image')) {
      const url = el.getAttribute('href') ?? '';
      if (!url || this.decodedUrls.has(url)) continue;
      const pending = this.urlDecodes.get(url);
      const own = decodeSvgImage(doc, el, url);
      hold(el as SVGElement, pending ? Promise.race([pending, own]) : own);
    }
    return n;
  }

  /**
   * PE46/PE47: segura `el` (opacidade 0) até `decoded` e então esmaece até o estilo de antes. Segurar de novo (o
   * `rebindImages` trocou a URL) mantém o estilo ORIGINAL e cancela o esmaecer anterior (a geração).
   */
  private holdElement(el: HTMLElement | SVGElement, decoded: Promise<void>, fadeMs: number): void {
    let h = this.held.get(el);
    if (!h) {
      const before = el.style.opacity;
      const attr = el.getAttribute('opacity');
      const target = before !== '' ? parseFloat(before) : attr !== null ? parseFloat(attr) : 1;
      h = { restore: before, target: Number.isFinite(target) ? target : 1, gen: 0 };
      this.held.set(el, h);
    }
    const gen = ++h.gen;
    const rec = h;
    el.style.opacity = '0';
    void decoded.then(() => {
      if (!this.disposed && rec.gen === gen) this.fadeIn(el, rec, gen, fadeMs);
    });
  }

  /**
   * PE47: o slide entrou com a URL provisória de uma imagem (o pacote dela ainda a caminho — o teto da entrada venceu)
   * e agora o resolvedor tem outra: pede de novo cada URL anotada na montagem e troca as que mudaram (`<img>`,
   * `<image>` SVG, o `background-image` do texto). Cada `<img>`/`<image>` trocada fica invisível até o `decode()` e
   * esmaece em `fadeMs` (a regra do `holdUndecoded`); o fundo do texto troca depois do `decode()` da URL nova.
   */
  rebindImages(opts: { fadeMs: number }): number {
    if (this.disposed) return 0;
    const swaps = new Map<string, string>();
    const conflict = new Set<string>();
    for (const b of this.bindings.values()) {
      const next = this.baseAssets.imageUrl(b.ref, b.displayPt);
      if (next === b.url) continue;
      const prev = swaps.get(b.url);
      // a mesma URL antiga com duas novas (o resolvedor deu a MESMA provisória a duas imagens): não há como saber qual
      // elemento é qual — fica como está (o resolvedor do player dá uma provisória por arquivo)
      if (prev !== undefined && prev !== next) conflict.add(b.url);
      else swaps.set(b.url, next);
    }
    for (const c of conflict) swaps.delete(c);
    if (!swaps.size) return 0;
    for (const b of this.bindings.values()) {
      const next = swaps.get(b.url);
      if (next !== undefined) b.url = next;
    }
    const doc = this.m.doc;
    let n = 0;
    for (const img of this.m.images) {
      const next = swaps.get(img.getAttribute('src') ?? '');
      if (next === undefined) continue;
      // segura ANTES de trocar (guarda a opacidade de antes); o decode() é o da URL nova (depois desta volta síncrona)
      this.holdElement(
        img,
        Promise.resolve().then(() => decodeImage(img)),
        opts.fadeMs,
      );
      img.src = next;
      n++;
    }
    for (const el of this.root.querySelectorAll('image')) {
      const next = swaps.get(el.getAttribute('href') ?? '');
      if (next === undefined) continue;
      const decoded = Promise.resolve()
        .then(() => decodeSvgImage(doc, el, next))
        .then(() => void this.decodedUrls.add(next));
      this.holdElement(el as SVGElement, decoded, opts.fadeMs);
      el.setAttribute('href', next);
      n++;
    }
    for (const [old, next] of swaps) {
      if (this.m.defs.imageUrls.delete(old)) this.m.defs.imageUrls.add(next);
      for (const el of this.root.querySelectorAll<HTMLElement>('[style*="background-image"]')) {
        if (!el.style.backgroundImage.includes(old) && !(el.getAttribute('style') ?? '').includes(old)) continue;
        n++;
        void preloadUrl(doc, next).then(() => {
          if (!this.disposed) el.style.backgroundImage = cssUrl(next);
        });
      }
    }
    return n;
  }

  /** PE46: esmaecer da imagem segurada (quadro a quadro; termina no estilo de antes). */
  private fadeIn(el: HTMLElement | SVGElement, h: HeldImage, gen: number, ms: number): void {
    const restore = h.restore;
    const target = h.target;
    const win = this.m.doc.defaultView;
    const raf = win?.requestAnimationFrame?.bind(win);
    if (!raf || !(ms > 0)) {
      el.style.opacity = restore;
      return;
    }
    let id = 0;
    // o relógio do esmaecer começa no `decode()` (o `now` do rAF é o do `performance.now()`): inteira em ≤ ms + 1 quadro
    const t0 = win?.performance?.now?.() ?? -1;
    const stop = (): void => win?.cancelAnimationFrame?.(id);
    this.m.cleanups.push(stop);
    const step = (now: number): void => {
      if (this.disposed || h.gen !== gen) return;
      const p = t0 < 0 ? 1 : Math.min(1, Math.max(0, now - t0) / ms);
      if (p >= 1) {
        el.style.opacity = restore;
        return;
      }
      el.style.opacity = String(target * p);
      id = raf(step);
    };
    id = raf(step);
  }

  setTextScale(scale: number): ObjectId[] {
    if (this.disposed) return [];
    const s = textScaleOf(scale);
    if (s === this.m.textScale) return [];
    this.m.textScale = s;
    const out: ObjectId[] = [];
    for (const n of this.nodes) if (n.fitSpeech()) out.push(n.id);
    return out;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const c of this.m.cleanups.splice(0)) {
      try {
        c();
      } catch {
        // limpeza nunca derruba o jogo
      }
    }
    // mídia que o runtime NÃO levou para o canal "carry" (ainda dentro do slide) é parada e
    // liberada. Regra para o runtime (T10): para tocar entre slides, MOVA o elemento da raiz do
    // slide para outro contêiner NO DOCUMENTO antes do `dispose`. Aqui só se para o que ficou
    // dentro da raiz; um elemento desanexado também é poupado, mas o navegador o pausa sozinho
    // (HTML: mídia removida do documento é pausada; medido pelo T10 no Edge, Pedido 6 dele).
    for (const n of this.nodes) {
      const media = n.mediaEl;
      if (media && this.root.contains(media)) {
        try {
          media.pause();
          media.removeAttribute('src');
          media.load();
        } catch {
          // happy-dom/navegadores antigos
        }
      }
    }
    for (const img of this.m.images) img.removeAttribute('src');
    this.m.images.length = 0;
    this.root.remove();
    this.names.clear();
    (this.objects as Map<ObjectId, ObjectHandle>).clear();
    this.nodes.length = 0;
  }
}

/** Monta um slide (estado base + mundo) dentro de `container`. */
export function renderSlide(container: HTMLElement, slide: Slide, ctx: RenderContext): SlideView {
  const doc = ctx.document ?? container.ownerDocument ?? globalThis.document;
  ensureBaseStyles(doc);
  const { w, h } = ctx.project.stage;
  // `RenderContext.overlay` (barril, fim da onda 1): SOBREPOSIÇÃO — a pausa normativa (FORMATO
  // §5.6, DIRECAO #19: o `Chapter.pauseSlide` é montado POR CIMA do slide congelado). Sem o fundo
  // do slide (nem cor, nem imagem; `none` não vira preto): a raiz fica transparente e o slide de
  // baixo aparece. Caso real: a pausa do ep3 tem fundo sólido branco e o importador esconde o
  // "Fundo" esperando ver o slide congelado por baixo; montada com fundo, a tela fica cinza.
  const overlay = ctx.overlay === true;
  const root = html(doc, 'div', `nv-slide nv-${ctx.mode}${overlay ? ' nv-overlay' : ''}`);
  root.dataset['nvSlide'] = slide.id;
  root.style.width = px(w);
  root.style.height = px(h);

  const defsSvg = svg(doc, 'svg', { class: 'nv-defs', width: 0, height: 0 });
  defsSvg.setAttribute('aria-hidden', 'true');
  const defsEl = svg(doc, 'defs');
  defsSvg.appendChild(defsEl);
  root.appendChild(defsSvg);
  // PE47: a montagem pede as URLs por um resolvedor que as anota (`rebindImages`)
  const bindings = new Map<string, ImageBinding>();
  const assets = recordingResolver(ctx.assets, bindings);
  const defs = createDefs(doc, defsEl, assets);

  // Filtro do Slide (Efeitos Artísticos, docs/EFEITOS_ARTISTICOS.md §2.3 — `filter.ts`): o fundo e os objetos do
  // ESCOPO vão para o contêiner filtrado; a sobreposição (pausa, HUD) não leva filtro
  const filter = overlay ? null : resolveSlideFilter(slide.filter);
  const reduced = ctx.motion === 'reduced';
  const fx = filter
    ? createSlideFilter(doc, filter, { w, h, reduced, animate: !reduced && ctx.mode !== 'still' })
    : null;
  if (fx) root.style.isolation = 'isolate';
  const bgHost: HTMLElement = fx ? fx.container : root;

  // fundo (nenhum na sobreposição)
  const bg = slide.background;
  if (overlay) root.style.backgroundColor = 'transparent';
  else if (bg.type === 'none') root.style.backgroundColor = STAGE_BLACK;
  else if (bg.type === 'solid') root.style.backgroundColor = cssColor(bg.color);
  else {
    root.style.backgroundColor = STAGE_BLACK;
    const bgSvg = svg(doc, 'svg', { class: 'nv-bg', width: w, height: h });
    bgSvg.setAttribute('aria-hidden', 'true');
    const rect = svg(doc, 'rect', { x: 0, y: 0, width: w, height: h });
    applyFill(rect, svgPaint(bg, { x: 0, y: 0, w, h }, defs));
    bgSvg.appendChild(rect);
    bgHost.appendChild(bgSvg);
  }
  // a cor do fundo também passa pelo filtro (a Noite escurece o céu liso)
  if (fx) fx.container.style.backgroundColor = root.style.backgroundColor;

  const triggers = new Set<ObjectId>((slide.timeline?.interactive ?? []).map((s) => s.trigger));
  const m: MountContext = {
    doc,
    ctx,
    assets,
    defs,
    text: { doc, substitutions: ctx.project.fonts?.substitutions ?? {}, assets, imageUrls: defs.imageUrls },
    triggers,
    images: [],
    cleanups: [],
    nodes: [],
    root,
    textScale: textScaleOf(ctx.textScale),
  };
  const frag = doc.createDocumentFragment() as unknown as HTMLElement;
  if (fx && filter) {
    // ordem z mantida dentro de cada lado; fora do escopo = por cima do filtro, na ordem relativa deles
    const outside = doc.createDocumentFragment() as unknown as HTMLElement;
    for (const o of slide.objects) mountObject(o, inFilterScope(o, filter.scope) ? fx.container : outside, null, m);
    frag.appendChild(fx.container);
    for (const l of fx.layers) frag.appendChild(l);
    frag.appendChild(outside);
    m.cleanups.push(() => fx.stop());
  } else for (const o of slide.objects) mountObject(o, frag, null, m);
  root.appendChild(frag);
  container.appendChild(root);
  // F5 (P01): caixas de fala com a escala do jogador reajustadas já no documento (medem no DOM)
  if (m.textScale !== 1) for (const n of m.nodes) if (n.speechTarget() !== null) n.fitSpeech();
  return new View(slide, root, m, ctx, bindings);
}

/** Escala do texto de fala válida (`RenderContext.textScale`; outra coisa = 1). */
function textScaleOf(v: number | undefined): number {
  return v !== undefined && Number.isFinite(v) && v > 0 ? v : 1;
}
