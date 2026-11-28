/**
 * Cache LRU de miniaturas MONTADAS (docs/EDITOR.md §6, E04): montar uma miniatura custa 14–35 ms
 * num slide grande (T08). Quando uma linha sai da tela, a miniatura dela (o `SlideView` do
 * render, com o DOM pronto) vai para o cache em vez de ser descartada; voltar a rolar até ela, ou
 * redimensionar a faixa (a escala é só CSS), reaproveita na hora. Chave = a REFERÊNCIA do slide
 * visto + o contexto do render (palco, fontes, imagens): slide editado = miniatura nova (a velha
 * sai do cache).
 *
 * Só as miniaturas FORA da tela ficam no cache (no máximo `capacity`); as visíveis são da linha.
 *
 * Ciclo de vida (limpeza total): o cache vale para UM projeto aberto. `retainProject(stage)` — o
 * `ThumbCacheJanitor` chama a cada abertura, troca e fechamento, pelo `project.stage`, que é outro
 * objeto em cada projeto lido — descarta as miniaturas de outro projeto e passa a recusar as que
 * ainda chegarem dele: as linhas do projeto anterior só desmontam (e devolvem a miniatura) DEPOIS
 * da troca no store, então o descarte não depende da ordem dos efeitos do React.
 */
import type { Project, Slide, SlideId } from '@vnbobo/format';
import type { AssetResolver, SlideView } from '@vnbobo/render';
import type { EditorAssetResolver } from '../io/assets.ts';

export interface ThumbContext {
  readonly stage: Project['stage'];
  readonly fonts: Project['fonts'];
  readonly assets: AssetResolver;
}

interface Entry {
  readonly slide: Slide;
  readonly ctx: ThumbContext;
  readonly view: SlideView;
}

/**
 * Solta as imagens de um desenho descartado (W17, ROB-05): o Chromium guarda cada `<img>` com `src` num ouvinte de
 * mudança de viewport do documento (`HTMLImageElement::ViewportChangeListener`) — a miniatura descartada ficava presa
 * por ele (+882 nós e as imagens decodificadas a cada abrir/fechar). Sem `src`, o ouvinte sai.
 */
export function releaseImages(root: ParentNode | null | undefined): void {
  if (!root || typeof (root as Element).querySelectorAll !== 'function') return;
  for (const img of (root as Element).querySelectorAll('img')) {
    img.removeAttribute('srcset');
    img.removeAttribute('src');
  }
}

/**
 * Descarta um desenho (as imagens primeiro — `releaseImages`). Medido no Edge (`e2e/W17-leak-probe.ts`): tirar o `src`
 * de uma `<img>` JÁ FORA do documento não solta o ouvinte (os nós continuavam presos, +421 por ciclo na fixture `vn`);
 * com ela no documento, solta (152 nós em todos os ciclos). O desenho fora do documento (a linha desmontada, o cache)
 * volta por um instante, invisível, só para isso.
 */
export function disposeView(view: SlideView): void {
  const root = view.root;
  const doc = root?.ownerDocument;
  if (root && doc?.body && !root.isConnected && root.querySelector?.('img[src]')) {
    const holder = doc.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
    holder.appendChild(root);
    doc.body.appendChild(holder);
    releaseImages(root);
    holder.remove();
    root.remove();
  } else releaseImages(root);
  view.dispose();
}

const sameCtx = (a: ThumbContext, b: ThumbContext): boolean =>
  a.stage === b.stage && a.fonts === b.fonts && a.assets === b.assets;

export class ThumbCache {
  /** Ordem de inserção = ordem de uso (a mais antiga sai primeiro). */
  private readonly idle = new Map<SlideId, Entry>();
  private hits = 0;
  private misses = 0;
  /** Palco do projeto aberto (`undefined` = sem dono ainda: aceita qualquer um — testes sem o app). */
  private owner: ThumbContext['stage'] | null | undefined = undefined;

  readonly capacity: number;

  constructor(capacity = 24) {
    this.capacity = capacity;
  }

  /**
   * Tira do cache a miniatura PRONTA deste slide (mesma referência e contexto), ou `null`. Uma
   * entrada velha do mesmo slide (editado/contexto trocado) é descartada.
   */
  take(slide: Slide, ctx: ThumbContext): SlideView | null {
    const e = this.idle.get(slide.id);
    if (!e) {
      this.misses++;
      return null;
    }
    this.idle.delete(slide.id);
    if (e.slide === slide && sameCtx(e.ctx, ctx)) {
      this.hits++;
      return e.view;
    }
    disposeView(e.view);
    this.misses++;
    return null;
  }

  /**
   * Devolve uma miniatura que saiu da tela (fica no cache; descarta as mais antigas). Miniatura de
   * OUTRO projeto (fechado ou trocado) é descartada na hora.
   */
  release(slide: Slide, ctx: ThumbContext, view: SlideView): void {
    const old = this.idle.get(slide.id);
    if (old && old.view !== view) disposeView(old.view);
    this.idle.delete(slide.id);
    view.root.remove();
    if (this.owner !== undefined && ctx.stage !== this.owner) {
      disposeView(view);
      return;
    }
    this.idle.set(slide.id, { slide, ctx, view });
    while (this.idle.size > this.capacity) {
      const [id, e] = this.idle.entries().next().value as [SlideId, Entry];
      this.idle.delete(id);
      disposeView(e.view);
    }
  }

  /** Esvazia (descarta todas as miniaturas guardadas). */
  clear(): void {
    for (const e of this.idle.values()) disposeView(e.view);
    this.idle.clear();
  }

  /**
   * O projeto aberto passou a ser o deste palco (`null` = nenhum: projeto fechado). As miniaturas
   * de outro palco saem (`dispose`), agora e quando forem devolvidas depois.
   */
  retainProject(stage: ThumbContext['stage'] | null): void {
    this.owner = stage;
    for (const [id, e] of [...this.idle]) {
      if (e.ctx.stage === stage) continue;
      this.idle.delete(id);
      disposeView(e.view);
    }
  }

  get size(): number {
    return this.idle.size;
  }

  stats(): { size: number; hits: number; misses: number } {
    return { size: this.idle.size, hits: this.hits, misses: this.misses };
  }
}

/** Cache único do editor (faixa de miniaturas, Classificação de Slides, `SlidePicker`). */
export const thumbCache = new ThumbCache();

/**
 * `AssetResolver` das miniaturas: pede a imagem no tamanho da MINIATURA (`displayPt` × escala),
 * para a fonte do projeto servir uma variante REDUZIDA (servidor `?w=`, pasta `createImageBitmap`
 * — E02) em vez de decodificar o PNG inteiro numa miniatura de 176 px.
 */
export function scaledAssets(assets: AssetResolver, scale: number): AssetResolver {
  // escala em potências de 2 (1/16 … 1): o mesmo resolvedor para larguras parecidas — a chave do
  // cache (e a URL da variante) não muda a cada pixel de redimensionamento da faixa
  const k = Math.min(1, Math.max(1 / 16, 2 ** Math.ceil(Math.log2(Math.max(scale, 1e-3)))));
  let byScale = scaledMemo.get(assets);
  if (!byScale) scaledMemo.set(assets, (byScale = new Map()));
  let r = byScale.get(k);
  if (!r) {
    // o resolvedor do editor (`io/assets.ts`) tem a variante REDUZIDA pela largura em px de tela
    // (servidor `?w=`, pasta `createImageBitmap`); outro resolvedor recebe a área reduzida
    const thumb = (assets as Partial<EditorAssetResolver>).thumbUrl;
    r = {
      imageUrl: (ref, displayPt) => {
        if (!displayPt) return assets.imageUrl(ref, displayPt);
        if (thumb) return thumb.call(assets, ref, Math.max(1, Math.ceil(displayPt.w * k)));
        return assets.imageUrl(ref, { w: Math.ceil(displayPt.w * k), h: Math.ceil(displayPt.h * k) });
      },
      mediaUrl: (asset) => assets.mediaUrl(asset),
    };
    byScale.set(k, r);
  }
  return r;
}

const scaledMemo = new WeakMap<AssetResolver, Map<number, AssetResolver>>();
