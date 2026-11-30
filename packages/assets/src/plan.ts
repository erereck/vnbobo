/**
 * Plano de variantes de imagem (PURO: só `@vnbobo/format`). Percorre os slides e decide quais
 * variantes publicar — uma por (asset, `colorOps`), chave `imageVariantKey(ref)` — e o MAIOR
 * tamanho em que cada uma aparece num palco de `targetStagePx` (1920×1080 por padrão).
 *
 * Tamanho exibido da imagem INTEIRA (em pt), por uso:
 * - objeto imagem / pôster de mídia: caixa × (1 − stretchInsets) ÷ (1 − crop) — o recorte
 *   mostra só uma parte, então a imagem inteira aparece MAIOR que a caixa (crop negativo =
 *   imagem encolhida dentro do quadro);
 * - preenchimento esticado (forma, fundo, `ImageObject.fill`, texto): caixa de referência
 *   (objeto; slide no fundo) × (1 − stretchInsets) ÷ (1 − crop);
 * - ladrilho: o tamanho do ladrilho (já em pt) ÷ (1 − crop);
 * - `raster`: a sua `box` (ou a caixa do objeto);
 * - `animScale` com escala > 1 no objeto (ou num grupo acima) multiplica o tamanho (teto 4×);
 * - `setImage`: o alvo (`ObjectRef`) vale em QUALQUER slide (ObjectId de outro slide; identidade =
 *   todos os objetos com ela, em todos os slides — o override de mundo persiste). Por isso o plano
 *   tem DUAS passadas: 1) usos diretos + a maior caixa (com `animScale`) de cada objeto e de cada
 *   identidade no projeto inteiro (slides e `layouts`); 2) os `setImage`, resolvidos por essas
 *   tabelas globais. `{asset}` → a caixa do alvo; `{assetExpr}` → a caixa do alvo vale para TODAS
 *   as imagens do projeto (qualquer uma pode ser a sorteada, inclusive a que aparece pequena em
 *   outro lugar). Alvo que não existe em lugar nenhum: a ação falha em runtime (registrada e
 *   ignorada; o validador avisa) e não exibe nada — não aumenta nenhuma imagem;
 * - **F6 (L04-B, FORMATO §5.9.5 — a MESMA norma):** o objeto imagem com "Trocar imagem conforme…"
 *   (`ImageObject.imageExpr`) é um alvo de imagem calculada em runtime — a caixa DELE (com `animScale`)
 *   entra na maior caixa dinâmica da 2ª passada; e os `setImage` das Regras do Capítulo
 *   (`Chapter.watches`, `forEachChapterAction`) entram na 2ª passada como os dos slides (valem em todo
 *   slide do capítulo). A imagem calculada perde recorte/operações de cor da base (o render troca só o
 *   `asset`), por isso vale a caixa, como no `setImage`. Projeto sem F6: o mesmo plano;
 * - imagem SEM uso em slide (só nas tabelas — a arte das cartas —, em módulos, personagens…):
 *   publicada com no máximo o PALCO INTEIRO (cobre 1920×1080; nunca amplia). O tamanho real só é
 *   conhecido em runtime, e nada no palco aparece maior que ele (sem recorte);
 * - `ImageRef.svg` (alternativa vetorial do `svgBlip`) NÃO é publicado: o render pede o `asset`
 *   PNG. Só entra se o mesmo asset também for usado diretamente.
 * Filhos de grupo já estão em pt reais (o importador resolve `chOff/chExt`, FORMATO §2.2) e a
 * rotação não muda a resolução necessária. pt → px = `targetStagePx.w / stage.w` × `zoomFactor`.
 *
 * **F5 (slide vinculado, FORMATO §5.3.7 — P04):** o plano roda sobre o slide RESOLVIDO
 * (`createSlideResolver`, UM por plano), nunca sobre o cru: o palco herdado, a pose sobrescrita
 * (`overrides.w/h` muda o tamanho pedido; `overrides.image` = a "Pose ▾" do sprite), os objetos do
 * layout com o retrato na vaga (`characterImage` da fala), as mensagens do chat e a timeline com os
 * efeitos sintetizados (máquina de escrever, entradas — um "Zoom" do `custom` entra no `animScale`).
 * Um slide sem campos da F5 resolve para O MESMO objeto: os jogos importados têm o MESMO plano. As
 * imagens dos personagens (`Character.icon`/`sprites`) são sempre publicadas — na vaga, no tamanho
 * dela; sem uso resolvido, como as outras imagens sem uso em slide (o palco inteiro) — e nunca são
 * tratadas como "só alternativa SVG". Slide cuja cadeia não fecha (`InheritanceError`: base
 * inexistente, ciclo, > 64 saltos — a integridade recusa o build antes) entra CRU no plano e vai para
 * `ImagePlan.unresolved` (nada some em silêncio).
 *
 * `AssetEntry.displayMax` (anotado pelo importador) é UM valor por ASSET — o maior de todos os
 * usos, de todas as variantes. Por isso NÃO entra nas chaves que o plano calculou dos slides (o
 * cálculo por chave é mais preciso: recorte, inserções e `animScale` de cada uso; aplicar o valor
 * do asset inflaria a variante que só aparece pequena com o tamanho de OUTRA variante). Só entra
 * como mínimo nas imagens sem uso em slide (o palco inteiro, ou mais se o importador as viu
 * maiores com recorte). Medido nos 3 jogos: o plano cobre o `displayMax` de todo asset usado.
 */
import {
  collectAssetIds,
  createSlideResolver,
  forEachAction,
  forEachChapterAction,
  forEachObject,
  imageVariantKey,
  InheritanceError,
  playerSettingsAssetIds,
  type AssetEntry,
  type AssetId,
  type ColorOp,
  type Fill,
  type ImageRef,
  type Insets,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionFile,
  type SetImageAction,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { ASSET_PIPELINE_DEFAULTS, type AssetPipelineSettings } from './config.ts';

/** Pedido de variante de imagem (planejado a partir do projeto). */
export interface ImageVariantRequest {
  /** `imageVariantKey(ref)`. */
  key: string;
  asset: AssetId;
  colorOps?: ColorOp[];
  /**
   * MAIOR tamanho EXIBIDO em px (largura e altura, já com a folga `zoomFactor` e o teto
   * `maxSidePx`). A saída mantém a proporção da imagem e cobre os DOIS lados (uma imagem
   * esticada fora da proporção precisa da resolução do lado mais esticado); nunca amplia.
   */
  maxPx: { w: number; h: number };
}

export interface PlanOptions {
  targetStagePx: { w: number; h: number };
  zoomFactor: number;
  maxSidePx: number;
  /** Teto do fator de `animScale` considerado. */
  maxAnimScale: number;
}

/** Plano com o que o relatório do build precisa saber além dos pedidos. */
export interface ImagePlan {
  /** Pedidos, em ordem determinística (por chave). */
  requests: ImageVariantRequest[];
  /** Imagens sem uso em slide (tabelas, módulos…), planejadas com o palco inteiro. Ordenadas. */
  unplaced: AssetId[];
  /** Assets que só aparecem como `ImageRef.svg` (não publicados). Ordenados. */
  svgOnly: AssetId[];
  /**
   * F5: slides cuja cadeia de herança não fecha (`InheritanceError`) — planejados CRUS (só os objetos
   * próprios). Num projeto que passou na integridade é sempre vazio. Na ordem das seções.
   */
  unresolved: { slide: SlideId; message: string }[];
}

/**
 * Os slides que o plano percorre: o RESOLVIDO de cada slide (F5), com UM resolvedor para o projeto
 * inteiro (cada moldura da cadeia é calculada uma vez). Sem campos da F5, o mesmo objeto cru.
 */
function resolvedSlides(
  project: Project,
  sections: readonly SectionFile[],
): { slides: Slide[]; unresolved: ImagePlan['unresolved'] } {
  const byId = new Map<SlideId, Slide>();
  for (const sec of sections) for (const s of sec.slides) byId.set(s.id, s);
  const resolver = createSlideResolver((id) => byId.get(id));
  const slides: Slide[] = [];
  const unresolved: ImagePlan['unresolved'] = [];
  for (const sec of sections)
    for (const s of sec.slides) {
      try {
        slides.push(resolver.resolve(project, s.id).slide);
      } catch (e) {
        if (!(e instanceof InheritanceError)) throw e;
        unresolved.push({ slide: s.id, message: e.message });
        slides.push(s);
      }
    }
  return { slides, unresolved };
}

/** Imagens dos personagens (`icon` e `sprites`), F5. */
function characterAssets(project: Project): Set<AssetId> {
  const out = new Set<AssetId>();
  for (const c of project.characters ?? []) {
    if (c.icon) out.add(c.icon);
    for (const a of Object.values(c.sprites ?? {})) out.add(a);
  }
  return out;
}

/** Recorte/inserções mínimos considerados (evita divisão por ~0 em recortes extremos). */
const MIN_VISIBLE_FRACTION = 0.01;

interface Box {
  w: number;
  h: number;
}

interface Need extends Box {
  asset: AssetId;
  colorOps?: ColorOp[];
}

function visibleFraction(a = 0, b = 0): number {
  return Math.max(MIN_VISIBLE_FRACTION, 1 - a - b);
}

/** Tamanho (pt) da imagem inteira quando esticada numa caixa w×h com inserções e recorte. */
function stretchedSize(w: number, h: number, ref: ImageRef, insets?: Insets): Box {
  const c = ref.crop;
  return {
    w: (w * visibleFraction(insets?.l, insets?.r)) / visibleFraction(c?.l, c?.r),
    h: (h * visibleFraction(insets?.t, insets?.b)) / visibleFraction(c?.t, c?.b),
  };
}

function growBox<K>(map: Map<K, Box>, key: K, w: number, h: number): void {
  const prev = map.get(key);
  map.set(key, { w: Math.max(prev?.w ?? 0, w), h: Math.max(prev?.h ?? 0, h) });
}

/** Fator de `animScale` (> 1) por objeto alvo, a partir da timeline do slide. */
function animScaleFactors(slide: Slide, cap: number): Map<ObjectId, number> {
  const out = new Map<ObjectId, number>();
  const tl = slide.timeline;
  if (!tl) return out;
  const groups = [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)];
  for (const g of groups) {
    for (const e of g.effects) {
      for (const b of e.behaviors) {
        if (b.type !== 'animScale') continue;
        const target = b.target?.object ?? e.target.object;
        let f = 1;
        for (const pair of [b.from, b.to]) if (pair) f = Math.max(f, pair[0], pair[1]);
        // `by` é multiplicativo sobre o valor atual (o PowerPoint grava "Aumentar" como by).
        if (b.by) f = Math.max(f, b.by[0], b.by[1], (b.from?.[0] ?? 1) * b.by[0], (b.from?.[1] ?? 1) * b.by[1]);
        if (f > 1) out.set(target, Math.max(out.get(target) ?? 1, Math.min(cap, f)));
      }
    }
  }
  return out;
}

class Collector {
  readonly needs = new Map<string, Need>();
  /** Maior caixa (pt, com `animScale`) de cada objeto e de cada identidade, no projeto inteiro. */
  readonly boxes = new Map<ObjectId, Box>();
  readonly byIdentity = new Map<string, Box>();
  /** Assets que aparecem como `ImageRef.svg`. */
  readonly svgAlternates = new Set<AssetId>();
  /** `setImage` vistos na 1ª passada (resolvidos depois, com as caixas de todos os slides). */
  readonly setImages: SetImageAction[] = [];
  /** F6: caixas (pt, com `animScale`) dos objetos com `imageExpr` — alvos de imagem calculada em runtime. */
  readonly exprTargets: Box[] = [];

  add(ref: Pick<ImageRef, 'asset' | 'colorOps' | 'svg'>, w: number, h: number): void {
    if (ref.svg) this.svgAlternates.add(ref.svg);
    const key = imageVariantKey(ref);
    const ww = Math.max(0, w);
    const hh = Math.max(0, h);
    const prev = this.needs.get(key);
    if (prev) {
      prev.w = Math.max(prev.w, ww);
      prev.h = Math.max(prev.h, hh);
      return;
    }
    const need: Need = { asset: ref.asset, w: ww, h: hh };
    if (ref.colorOps && ref.colorOps.length > 0) need.colorOps = ref.colorOps;
    this.needs.set(key, need);
  }

  fill(f: Fill | undefined, w: number, h: number, scale: number): void {
    if (f?.type !== 'image') return;
    const c = f.image.crop;
    if (f.mode === 'tile' && f.tile) {
      this.add(
        f.image,
        (f.tile.w * scale) / visibleFraction(c?.l, c?.r),
        (f.tile.h * scale) / visibleFraction(c?.t, c?.b),
      );
      return;
    }
    const s = stretchedSize(w * scale, h * scale, f.image, f.stretchInsets);
    this.add(f.image, s.w, s.h);
  }

  /** Usos diretos dos objetos + caixas para os alvos de `setImage`. */
  objects(objects: readonly SceneObject[], scales: ReadonlyMap<ObjectId, number>, cap: number): void {
    const scaleOf = (o: SceneObject, ancestors: readonly SceneObject[]): number => {
      let s = scales.get(o.id) ?? 1;
      for (const a of ancestors) s *= scales.get(a.id) ?? 1;
      return Math.min(cap, s);
    };
    forEachObject(objects, (o, ancestors) => {
      const k = scaleOf(o, ancestors);
      const w = o.w * k;
      const h = o.h * k;
      growBox(this.boxes, o.id, w, h);
      if (o.identity) growBox(this.byIdentity, o.identity, w, h);
      switch (o.kind) {
        case 'image': {
          const s = stretchedSize(w, h, o.image, o.stretchInsets);
          this.add(o.image, s.w, s.h);
          this.fill(o.fill, o.w, o.h, k);
          // F6: "Trocar imagem conforme…" — qualquer imagem pode aparecer nesta caixa (2ª passada)
          if (o.imageExpr !== undefined) this.exprTargets.push({ w, h });
          break;
        }
        case 'shape': {
          this.fill(o.fill, o.w, o.h, k);
          for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) this.fill(r.fill, o.w, o.h, k);
          if (o.raster) this.add({ asset: o.raster.asset }, (o.raster.box?.w ?? o.w) * k, (o.raster.box?.h ?? o.h) * k);
          break;
        }
        case 'group': {
          if (o.raster) this.add({ asset: o.raster.asset }, (o.raster.box?.w ?? o.w) * k, (o.raster.box?.h ?? o.h) * k);
          break;
        }
        case 'media': {
          if (o.poster) {
            const s = stretchedSize(w, h, o.poster, o.stretchInsets);
            this.add(o.poster, s.w, s.h);
          }
          this.fill(o.fill, o.w, o.h, k);
          break;
        }
        default:
          break;
      }
    });
  }

  slide(slide: Slide, stage: Box, cap: number): void {
    this.fill(slide.background, stage.w, stage.h, 1);
    this.objects(slide.objects, animScaleFactors(slide, cap), cap);
    forEachAction(slide, (a) => {
      if (a.do === 'setImage') this.setImages.push(a);
    });
  }
}

/** Pedido "sem redução" (tamanho natural) para imagens sem uso planejável. */
export function naturalRequest(
  asset: AssetId,
  entry: Pick<AssetEntry, 'w' | 'h'>,
  opts: Pick<PlanOptions, 'maxSidePx'>,
): ImageVariantRequest {
  return {
    key: asset,
    asset,
    maxPx: {
      w: Math.min(opts.maxSidePx, entry.w ?? opts.maxSidePx),
      h: Math.min(opts.maxSidePx, entry.h ?? opts.maxSidePx),
    },
  };
}

const byKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * PURO: o plano completo (pedidos + o que o relatório precisa). Toda imagem (`kind: 'image'`)
 * de `project.assets` é publicada, menos as alternativas `ImageRef.svg`; WMF/EMF/WDP (tipo
 * `other`) nunca — o build relata. Ordem determinística (por chave).
 */
export function planImages(
  project: Project,
  sections: readonly SectionFile[],
  opts: PlanOptions = ASSET_PIPELINE_DEFAULTS,
): ImagePlan {
  const c = new Collector();
  const cap = opts.maxAnimScale;
  // 1ª passada: usos diretos e caixas de TODOS os objetos (slides RESOLVIDOS e layouts — o modelo da
  // vaga, que o Slide Mestre mostra).
  const { slides, unresolved } = resolvedSlides(project, sections);
  for (const slide of slides) c.slide(slide, project.stage, cap);
  for (const l of project.layouts ?? []) c.objects(l.objects ?? [], new Map(), cap);
  // F6: os `setImage` das Regras do Capítulo valem em todo slide dele (FORMATO §5.9.5) — entram como os dos slides
  for (const ch of project.chapters)
    forEachChapterAction(ch, (a) => {
      if (a.do === 'setImage') c.setImages.push(a);
    });
  // 2ª passada: `setImage`, com as caixas do projeto inteiro.
  // Maior caixa de alvo de `setImage {assetExpr}` e (F6) dos objetos com `imageExpr` (o asset só é conhecido em runtime).
  const dynamic: Box = { w: 0, h: 0 };
  let anyDynamic = false;
  for (const box of c.exprTargets) {
    anyDynamic = true;
    dynamic.w = Math.max(dynamic.w, box.w);
    dynamic.h = Math.max(dynamic.h, box.h);
  }
  for (const a of c.setImages) {
    const box = typeof a.target === 'string' ? c.boxes.get(a.target) : c.byIdentity.get(a.target.identity);
    if (!box) continue; // alvo inexistente: a ação falha em runtime e não exibe nada
    if (a.asset !== undefined) c.add({ asset: a.asset }, box.w, box.h);
    else if (a.assetExpr !== undefined) {
      anyDynamic = true;
      dynamic.w = Math.max(dynamic.w, box.w);
      dynamic.h = Math.max(dynamic.h, box.h);
    }
  }
  const used = new Set([...c.needs.values()].map((n) => n.asset));
  const images = Object.keys(project.assets)
    .filter((id) => project.assets[id]?.kind === 'image')
    .sort(byKey);
  // imagem de personagem nunca é "só alternativa SVG": o resolvedor pode pô-la numa vaga ou pose
  const characters = characterAssets(project);
  const svgOnly = images.filter((id) => c.svgAlternates.has(id) && !used.has(id) && !characters.has(id));
  const skip = new Set(svgOnly);
  // Imagens sem uso em slide: o palco inteiro (o tamanho real só se sabe em runtime).
  const unplaced = images.filter((id) => !used.has(id) && !skip.has(id));
  for (const id of unplaced) c.add({ asset: id }, project.stage.w, project.stage.h);
  // `setImage` com expressão: qualquer imagem pode aparecer na caixa do alvo.
  if (anyDynamic) for (const id of images) if (!skip.has(id)) c.add({ asset: id }, dynamic.w, dynamic.h);

  const pxPerPt =
    Math.max(opts.targetStagePx.w / project.stage.w, opts.targetStagePx.h / project.stage.h) * opts.zoomFactor;
  const px = (pt: number): number => Math.max(1, Math.min(opts.maxSidePx, Math.ceil(pt * pxPerPt)));
  const unplacedSet = new Set(unplaced);
  const requests: ImageVariantRequest[] = [];
  for (const [key, need] of [...c.needs.entries()].sort(([a], [b]) => byKey(a, b))) {
    const entry = project.assets[need.asset];
    if (!entry || entry.kind !== 'image') continue;
    // `displayMax` é do ASSET (todas as variantes): só vale onde o plano não viu uso em slide.
    const floor = unplacedSet.has(need.asset) ? entry.displayMax : undefined;
    const req: ImageVariantRequest = {
      key,
      asset: need.asset,
      maxPx: { w: px(Math.max(need.w, floor?.w ?? 0)), h: px(Math.max(need.h, floor?.h ?? 0)) },
    };
    if (need.colorOps) req.colorOps = need.colorOps;
    requests.push(req);
  }
  return { requests, unplaced, svgOnly, unresolved };
}

/**
 * PURO: percorre o projeto e decide quais variantes gerar e em que tamanho (regras no topo do
 * arquivo; `planImages` devolve também as listas para o relatório). Ordem determinística.
 */
export function planImageVariants(
  project: Project,
  sections: readonly SectionFile[],
  opts: PlanOptions = ASSET_PIPELINE_DEFAULTS,
): ImageVariantRequest[] {
  return planImages(project, sections, opts).requests;
}

/**
 * Tamanho de SAÍDA (px) de uma imagem natural W×H para cobrir `maxPx` mantendo a proporção:
 * escala = min(1, max(maxW/W, maxH/H)), com o lado maior limitado a `maxSidePx`. Escalas acima
 * de `resizeThreshold` não redimensionam (reduzir 5 % só borra). Devolve `null` = manter.
 */
export function outputSize(
  natural: { w: number; h: number },
  maxPx: { w: number; h: number },
  opts: { maxSidePx: number; resizeThreshold: number },
): { w: number; h: number } | null {
  const { w, h } = natural;
  if (!(w > 0) || !(h > 0)) return null;
  let scale = Math.min(1, Math.max(maxPx.w / w, maxPx.h / h));
  scale = Math.min(scale, opts.maxSidePx / Math.max(w, h));
  if (scale >= opts.resizeThreshold && Math.max(w, h) <= opts.maxSidePx) return null;
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/**
 * F8 (pedido 4 da F8.05): as imagens do TEMA do player (`playerSettingsAssetIds`: painel, botão por estado, moldura do
 * slot, ícones). O player as pede pela chave simples (`imageUrl({ asset })` → `manifest.images[<AssetId>]`); aqui cada
 * uma ganha esse pedido com no mínimo o palco inteiro (a tela nativa nunca passa da tela; `outputSize` nunca amplia) —
 * também quando a imagem só aparece num slide com `colorOps` (outra chave) ou numa caixa pequena. Sem tema, o plano
 * volta IGUAL (mesmo array). Asset inexistente ou que não é imagem: fica de fora (a integridade do formato avisa).
 */
export function withThemeImages(
  plan: ImagePlan,
  project: Project,
  st: AssetPipelineSettings,
): { requests: ImageVariantRequest[]; theme: AssetId[] } {
  const ids = [...new Set(playerSettingsAssetIds(project.player))].filter((id) => project.assets[id]?.kind === 'image');
  if (ids.length === 0) return { requests: plan.requests, theme: [] };
  const pxPerPt = Math.max(st.targetStagePx.w / project.stage.w, st.targetStagePx.h / project.stage.h) * st.zoomFactor;
  const px = (pt: number): number => Math.max(1, Math.min(st.maxSidePx, Math.ceil(pt * pxPerPt)));
  const stage = { w: px(project.stage.w), h: px(project.stage.h) };
  const byKeyMap = new Map(plan.requests.map((r) => [r.key, r]));
  for (const id of ids) {
    const cur = byKeyMap.get(id);
    if (cur) {
      if (cur.maxPx.w < stage.w || cur.maxPx.h < stage.h)
        byKeyMap.set(id, { ...cur, maxPx: { w: Math.max(cur.maxPx.w, stage.w), h: Math.max(cur.maxPx.h, stage.h) } });
    } else byKeyMap.set(id, { key: id, asset: id, maxPx: stage });
  }
  return { requests: [...byKeyMap.values()].sort((a, b) => byKey(a.key, b.key)), theme: ids.sort(byKey) };
}

/** Áudio e vídeo usados (slides, sons, transições, faixas de música). */
export function referencedMedia(project: Project, sections: readonly SectionFile[]): Set<AssetId> {
  const ids = new Set<AssetId>();
  const add = (id: AssetId): void => {
    const k = project.assets[id]?.kind;
    if (k === 'audio' || k === 'video') ids.add(id);
  };
  for (const sec of sections) for (const slide of sec.slides) for (const id of collectAssetIds(slide)) add(id);
  for (const t of project.tracks) add(t.asset);
  return ids;
}
