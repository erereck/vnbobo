/**
 * Onde cada imagem do projeto aparece e em que TAMANHO (A1): a grade de revisão mostra "N objetos em M slides" e a
 * marcação por padrão só vale quando a imagem atual aparece no jogo MAIOR do que é (`match.ts`). PURO: lê o
 * documento pelo slide VISTO (`viewSlide` — o que o jogador vê: herdados, sobrescritas e objetos do layout já
 * resolvidos; EDITOR §4.6), nunca o cru.
 *
 * Tamanho exibido da imagem INTEIRA (pt), como o plano de variantes do build (`@vnbobo/assets`, `plan.ts`, sem
 * `animScale` nem ladrilho): caixa ÷ (1 − recorte) — o recorte mostra só uma parte, então a imagem inteira aparece
 * maior que a caixa. Onde o tamanho não se sabe no editor (retrato/pose de personagem, "Trocar imagem" de uma ação, a
 * capa) vale o PALCO inteiro (a mesma regra do build para imagem sem uso em slide). O `displayMax` do importador entra
 * como mínimo.
 */
import {
  forEachAction,
  forEachObject,
  type AssetEntry,
  type AssetId,
  type Fill,
  type ImageRef,
  type Insets,
  type SceneObject,
  type SlideId,
} from '@vnbobo/format';
import { orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { ART_SWAP } from './config.ts';

export interface ImageUse {
  readonly asset: AssetId;
  /** Objetos e fundos que mostram a imagem, somados em todos os slides vistos. */
  readonly objects: number;
  /** Slides em que aparece, na ordem do projeto. */
  readonly slides: readonly SlideId[];
  /** Layouts de jogo com a imagem (F5). */
  readonly layouts: number;
  /** Personagens com a imagem (retrato ou pose). */
  readonly characters: number;
  /** É a capa do jogo. */
  readonly cover: boolean;
  /** Ações "Trocar imagem" que mostram a imagem. */
  readonly actions: number;
  /** Maior tamanho EXIBIDO conhecido da imagem inteira (pt); `null` = nenhum uso com tamanho conhecido. */
  readonly displayPt: { readonly w: number; readonly h: number } | null;
  /** Algum uso sem tamanho conhecido (personagem, ação, capa) — o necessário passa a ser o palco inteiro. */
  readonly unsized: boolean;
}

interface MutableUse {
  asset: AssetId;
  objects: number;
  slides: SlideId[];
  layouts: number;
  characters: number;
  cover: boolean;
  actions: number;
  displayPt: { w: number; h: number } | null;
  unsized: boolean;
}

/** Fração mínima que sobra depois do recorte (um recorte de 100 % não dá tamanho infinito). */
const MIN_VISIBLE = 0.05;

/** Tamanho da imagem INTEIRA para uma caixa `w × h` (pt) com o recorte da referência. */
export function wholeImageSize(box: { w: number; h: number }, crop: Insets | undefined): { w: number; h: number } {
  const fx = Math.max(MIN_VISIBLE, 1 - (crop?.l ?? 0) - (crop?.r ?? 0));
  const fy = Math.max(MIN_VISIBLE, 1 - (crop?.t ?? 0) - (crop?.b ?? 0));
  return { w: Math.abs(box.w) / fx, h: Math.abs(box.h) / fy };
}

/** As referências de imagem de UM objeto (sem os filhos de grupo — `forEachObject` visita cada um). */
export function imageRefsOfObject(o: SceneObject): ImageRef[] {
  const out: ImageRef[] = [];
  const fill = (f: Fill | null | undefined): void => {
    if (f?.type === 'image') out.push(f.image);
  };
  if (o.kind === 'image') {
    out.push(o.image);
    fill(o.fill);
  } else if (o.kind === 'shape') {
    fill(o.fill);
    for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) fill(r.fill);
  } else if (o.kind === 'media') {
    fill(o.fill);
    if (o.poster) out.push(o.poster);
  }
  return out;
}

/** O que cada imagem do projeto mostra, em todos os slides CARREGADOS (vistos), layouts, personagens e capa. */
export function imageUsage(doc: EditorDoc): Map<AssetId, ImageUse> {
  const uses = new Map<AssetId, MutableUse>();
  const use = (asset: AssetId): MutableUse => {
    let u = uses.get(asset);
    if (!u) {
      u = {
        asset,
        objects: 0,
        slides: [],
        layouts: 0,
        characters: 0,
        cover: false,
        actions: 0,
        displayPt: null,
        unsized: false,
      };
      uses.set(asset, u);
    }
    return u;
  };
  const sized = (u: MutableUse, size: { w: number; h: number }): void => {
    const prev = u.displayPt ?? { w: 0, h: 0 };
    u.displayPt = { w: Math.max(prev.w, size.w), h: Math.max(prev.h, size.h) };
  };
  const stage = { w: doc.project.stage?.w ?? 960, h: doc.project.stage?.h ?? 540 };
  for (const id of orderedSlideIds(doc.project)) {
    const slide = viewSlide(doc, id);
    if (!slide) continue;
    const here = new Set<AssetId>();
    const bg = slide.background;
    if (bg?.type === 'image') {
      const u = use(bg.image.asset);
      u.objects++;
      sized(u, wholeImageSize(stage, bg.image.crop));
      here.add(bg.image.asset);
    }
    forEachObject(slide.objects, (o) => {
      for (const ref of imageRefsOfObject(o)) {
        const u = use(ref.asset);
        u.objects++;
        sized(u, wholeImageSize({ w: o.w, h: o.h }, ref.crop));
        here.add(ref.asset);
      }
    });
    forEachAction(slide, (a) => {
      if (a.do !== 'setImage' || !a.asset) return;
      const u = use(a.asset);
      u.actions++;
      u.unsized = true;
      here.add(a.asset);
    });
    for (const a of here) use(a).slides.push(id);
  }
  for (const l of doc.project.layouts ?? []) {
    const here = new Set<AssetId>();
    forEachObject(l.objects ?? [], (o) => {
      for (const ref of imageRefsOfObject(o)) {
        sized(use(ref.asset), wholeImageSize({ w: o.w, h: o.h }, ref.crop));
        here.add(ref.asset);
      }
    });
    for (const a of here) use(a).layouts++;
  }
  for (const c of doc.project.characters ?? []) {
    const mine = new Set<AssetId>([...(c.icon ? [c.icon] : []), ...Object.values(c.sprites ?? {})]);
    for (const a of mine) {
      const u = use(a);
      u.characters++;
      u.unsized = true;
    }
  }
  const cover = doc.project.cover?.image;
  if (cover) {
    const u = use(cover);
    u.cover = true;
    u.unsized = true;
  }
  return uses as Map<AssetId, ImageUse>;
}

/** O palco de referência do build contendo uma imagem `w × h` (sem ampliar além do palco). */
function stageFit(size: { w: number; h: number }): { w: number; h: number } {
  const t = ART_SWAP.targetStagePx;
  const s = Math.min(t.w / size.w, t.h / size.h);
  return { w: size.w * s, h: size.h * s };
}

/**
 * Tamanho NECESSÁRIO (px no palco de referência do build, 1920 × 1080 para um palco de 960 × 540 pt) de uma imagem:
 * o maior exibido (uso e `displayMax`), o palco inteiro quando algum uso não tem tamanho; teto `maxSidePx`.
 */
export function neededPx(
  use: ImageUse | undefined,
  entry: Pick<AssetEntry, 'w' | 'h' | 'displayMax'>,
  stage: { w: number; h: number },
): { w: number; h: number } {
  const pxPerPt = ART_SWAP.targetStagePx.w / stage.w;
  let w = 0;
  let h = 0;
  for (const pt of [use?.displayPt, entry.displayMax]) {
    if (!pt) continue;
    w = Math.max(w, pt.w * pxPerPt);
    h = Math.max(h, pt.h * pxPerPt);
  }
  const known = w > 0 && h > 0;
  if ((!known || use?.unsized) && entry.w && entry.h) {
    const fit = stageFit({ w: entry.w, h: entry.h });
    w = Math.max(w, fit.w);
    h = Math.max(h, fit.h);
  }
  const cap = ART_SWAP.maxSidePx;
  return { w: Math.min(cap, Math.round(w)), h: Math.min(cap, Math.round(h)) };
}

/** MIMEs de imagem que a troca aceita como ATUAL (raster publicável; SVG só como alternativa vetorial). */
const SWAPPABLE_MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);

/** Imagem do projeto que entra na troca: raster, não animada, com tamanho, e usada em algum lugar. */
export function isSwappable(entry: AssetEntry | undefined, use: ImageUse | undefined): boolean {
  if (!entry || entry.kind !== 'image' || !SWAPPABLE_MIME.has(entry.mime) || entry.animated) return false;
  if (!entry.w || !entry.h) return false;
  return !!use && (use.objects > 0 || use.layouts > 0 || use.characters > 0 || use.cover || use.actions > 0);
}
