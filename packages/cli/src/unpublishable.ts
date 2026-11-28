/**
 * W19 (PPTX-03/12): a versão PUBLICADA sem referência a asset que o build NÃO publicou (`AssetBuildReport.skipped`:
 * WMF/EMF, JPEG XR, WMV/ASF, AVI, MIDI… — formato que o navegador não mostra/toca). Antes o objeto continuava
 * apontando para o arquivo que não foi para o site: o player pedia `game/media/<id>` (404) e mostrava o ícone de
 * imagem quebrada (EMF) ou um vídeo parado que nunca tocava (WMV, "no supported sources" só no console).
 *
 * Na CÓPIA publicada (o projeto não muda — o autor troca o arquivo no editor):
 * - `media` com o som/vídeo fora do site → `image` com o PÔSTER (a imagem parada que já aparecia) ou, sem pôster
 *   publicável, uma forma vazia na mesma caixa (as ações e animações do objeto continuam; os comandos de mídia da
 *   timeline num objeto que não é mídia o runtime ignora em silêncio);
 * - `media` com o pôster fora do site → sem pôster;
 * - `image` com a imagem fora do site → forma vazia na mesma caixa (mesmo contorno, efeitos e ações) — o lugar fica
 *   vazio em vez do ícone quebrado; com "Trocar imagem conforme…" (`imageExpr`) o objeto fica como está (as outras
 *   imagens podem ser publicáveis);
 * - preenchimento de imagem (forma, fundo do slide, texto) → sem preenchimento;
 * - ação `sound`/`setImage` com o asset fora do site → sai (o `stopAll` de um `sound` fica); som de transição → sai;
 * - sobrescritas (F5) de imagem → saem; objetos dos LAYOUTS e ícones/poses dos personagens também.
 *
 * Devolve CÓPIAS só do que mudou e a lista do que saiu (vai para as notas do build — o Publicar do editor mostra).
 * PURO (sem Node).
 *
 * Dono: grupo pipeline (W19).
 */
import { forEachObject, type AssetId, type Project, type SceneObject, type SectionFile } from '@vnbobo/format';

/** O que saiu da versão publicada. */
export interface UnpublishedRef {
  readonly slide?: string;
  readonly object?: string;
  /** Nome do objeto (o que o autor vê no Painel de Seleção). */
  readonly name?: string;
  /** `video`/`audio` (vira a imagem parada ou some), `image`, `poster`, `fill`, `sound`, `setImage`, `transition`… */
  readonly what: string;
  readonly asset: AssetId;
}

type JsonRec = Record<string, unknown>;
const isRec = (x: unknown): x is JsonRec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';

interface Ctx {
  skipped: ReadonlySet<string>;
  /** Objetos `media` cujo som/vídeo não vai para o site (deixam de ser mídia): as ações `media` neles saem. */
  demoted: ReadonlySet<string>;
  items: UnpublishedRef[];
  slide?: string | undefined;
  /** Só procura (não muda nada): a seção sem nada a tirar não é copiada. */
  dry: boolean;
  changed: boolean;
}

const assetOf = (ref: unknown): string | undefined => (isRec(ref) && isStr(ref['asset']) ? ref['asset'] : undefined);

function note(ctx: Ctx, what: string, asset: string, o?: JsonRec): void {
  ctx.items.push({
    ...(ctx.slide ? { slide: ctx.slide } : {}),
    ...(o && isStr(o['id']) ? { object: o['id'] } : {}),
    ...(o && isStr(o['name']) && o['name'] ? { name: o['name'] } : {}),
    what,
    asset,
  });
  ctx.changed = true;
}

/** Preenchimento de imagem com o asset fora do site → `none` (muta fora do `dry`). Devolve se mudou. */
function stripFill(fill: unknown, ctx: Ctx, owner?: JsonRec): void {
  if (!isRec(fill) || fill['type'] !== 'image') return;
  const asset = assetOf(fill['image']);
  if (!asset || !ctx.skipped.has(asset)) return;
  note(ctx, 'fill', asset, owner);
  if (ctx.dry) return;
  for (const k of Object.keys(fill)) delete fill[k];
  fill['type'] = 'none';
}

/** Campos de imagem/mídia que uma forma não tem (saem quando o objeto vira forma). */
const NOT_SHAPE_FIELDS = ['image', 'media', 'poster', 'stretchInsets', 'imageExpr'] as const;

/** O objeto vira forma vazia na mesma caixa (mantém ID, nome, caixa, contorno, efeitos, ações…). */
function toEmptyShape(o: JsonRec): void {
  for (const k of NOT_SHAPE_FIELDS) delete o[k];
  o['kind'] = 'shape';
  if (!isRec(o['geometry'])) o['geometry'] = { preset: 'rect' };
  if (!isRec(o['fill'])) o['fill'] = { type: 'none' };
}

/** Objeto de cena (imagem/mídia) com asset fora do site — muta fora do `dry`. */
function stripObject(o: JsonRec, ctx: Ctx): void {
  const kind = o['kind'];
  if (kind === 'image') {
    const asset = assetOf(o['image']);
    if (asset && ctx.skipped.has(asset) && o['imageExpr'] === undefined) {
      note(ctx, 'image', asset, o);
      if (!ctx.dry) toEmptyShape(o);
    }
  } else if (kind === 'media') {
    const media = o['media'];
    const asset = assetOf(media);
    const posterAsset = assetOf(o['poster']);
    const posterOk = posterAsset !== undefined && !ctx.skipped.has(posterAsset);
    if (posterAsset !== undefined && !posterOk) {
      note(ctx, 'poster', posterAsset, o);
      if (!ctx.dry) delete o['poster'];
    }
    if (asset && ctx.skipped.has(asset)) {
      note(ctx, isRec(media) && media['type'] === 'video' ? 'video' : 'audio', asset, o);
      if (!ctx.dry) {
        if (posterOk) {
          const poster = o['poster'];
          delete o['media'];
          delete o['poster'];
          o['kind'] = 'image';
          o['image'] = poster;
        } else toEmptyShape(o);
      }
    }
  }
  stripFill(o['fill'], ctx, o);
}

/** Uma ação com o asset fora do site? (`sound` só com `stopAll` fica, sem o asset). */
function stripAction(a: JsonRec, ctx: Ctx): 'keep' | 'drop' {
  const d = a['do'];
  if (d === 'media' && isStr(a['target']) && ctx.demoted.has(a['target'])) {
    // o objeto deixou de ser mídia na versão publicada: tocar/pausar nele não faria nada (a integridade recusaria)
    ctx.items.push({ ...(ctx.slide ? { slide: ctx.slide } : {}), object: a['target'], what: 'media', asset: '' });
    ctx.changed = true;
    return 'drop';
  }
  if ((d !== 'sound' && d !== 'setImage') || !isStr(a['asset']) || !ctx.skipped.has(a['asset'])) return 'keep';
  note(ctx, d, a['asset']);
  if (d === 'sound' && a['stopAll'] === true) {
    if (!ctx.dry) delete a['asset'];
    return 'keep';
  }
  return 'drop';
}

function walk(value: unknown, ctx: Ctx): void {
  if (Array.isArray(value)) {
    let removed = false;
    const kept: unknown[] = [];
    for (const item of value) {
      if (isRec(item) && isStr(item['do']) && stripAction(item, ctx) === 'drop') {
        removed = true;
        continue;
      }
      walk(item, ctx);
      kept.push(item);
    }
    if (removed && !ctx.dry) value.splice(0, value.length, ...kept);
    return;
  }
  if (!isRec(value)) return;
  // objeto de cena (o mesmo teste do `publishReplacer`)
  if (isStr(value['id']) && isStr(value['kind']) && 'x' in value) stripObject(value, ctx);
  // preenchimento de trecho de texto (`TextRun.fill`) e de sobrescrita
  else if (isRec(value['fill'])) stripFill(value['fill'], ctx);
  for (const v of Object.values(value)) walk(v, ctx);
}

function stripSlide(slide: JsonRec, ctx: Ctx): void {
  ctx.slide = isStr(slide['id']) ? slide['id'] : undefined;
  stripFill(slide['background'], ctx);
  const tr = slide['transition'];
  if (isRec(tr) && isRec(tr['sound'])) {
    const asset = assetOf(tr['sound']);
    if (asset && ctx.skipped.has(asset)) {
      note(ctx, 'transition', asset);
      if (!ctx.dry) delete tr['sound'];
    }
  }
  const overrides = slide['overrides'];
  if (isRec(overrides))
    for (const ov of Object.values(overrides)) {
      if (!isRec(ov)) continue;
      const asset = assetOf(ov['image']);
      if (asset && ctx.skipped.has(asset)) {
        note(ctx, 'override.image', asset);
        if (!ctx.dry) delete ov['image'];
      }
    }
  walk(slide, ctx);
  ctx.slide = undefined;
}

/**
 * Os assets que o build de assets NÃO publicou de jeito nenhum: os do `report.skipped` sem `key` (o asset inteiro —
 * formato não publicável, cópia que falhou; uma VARIANTE que falhou tem `key`) que não ficaram nem em `media` nem em
 * nenhuma variante de `images` (chave = o AssetId, ou `<AssetId>-<hash das operações de cor>`).
 */
export function unpublishedAssetIds(r: {
  readonly report: { readonly skipped: readonly { readonly asset: AssetId; readonly key?: string }[] };
  readonly images: Readonly<Record<string, unknown>>;
  readonly media: Readonly<Record<string, unknown>>;
}): Set<AssetId> {
  const imageAssets = new Set(Object.keys(r.images).map((k) => k.split('-')[0] as string));
  const out = new Set<AssetId>();
  for (const s of r.report.skipped)
    if (s.key === undefined && r.media[s.asset] === undefined && !imageAssets.has(s.asset)) out.add(s.asset);
  return out;
}

/** IDs dos objetos `media` (slides e layouts) cujo som/vídeo está fora do site. */
function demotedMedia(project: Project, sections: readonly SectionFile[], skipped: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const visit = (list: readonly SceneObject[]): void =>
    forEachObject(list, (o) => {
      if (o.kind === 'media' && skipped.has(o.media.asset)) out.add(o.id);
    });
  for (const s of sections) for (const slide of s.slides) visit(slide.objects);
  for (const l of project.layouts ?? []) visit(l.objects ?? []);
  return out;
}

/**
 * Tira da versão PUBLICADA as referências aos assets que o build deixou de fora (ver o topo do arquivo). `skipped`
 * vazio = nada muda (os mesmos objetos).
 */
export function withoutUnpublishedAssets(
  project: Project,
  sections: readonly SectionFile[],
  skipped: ReadonlySet<AssetId>,
): { project: Project; sections: SectionFile[]; items: UnpublishedRef[] } {
  const items: UnpublishedRef[] = [];
  if (!skipped.size) return { project, sections: [...sections], items };
  const demoted = demotedMedia(project, sections, skipped);
  const outSections = sections.map((s) => {
    const probe: Ctx = { skipped, demoted, items: [], dry: true, changed: false };
    for (const slide of s.slides) stripSlide(slide as unknown as JsonRec, probe);
    if (!probe.changed) return s;
    const copy = structuredClone(s);
    const ctx: Ctx = { skipped, demoted, items, dry: false, changed: false };
    for (const slide of copy.slides) stripSlide(slide as unknown as JsonRec, ctx);
    return copy;
  });
  // projeto: objetos dos layouts (F5) e as imagens dos personagens (retrato/pose)
  const usesSkipped = (p: Project): boolean =>
    p.characters.some(
      (c) =>
        (c.icon !== undefined && skipped.has(c.icon)) || Object.values(c.sprites ?? {}).some((a) => skipped.has(a)),
    ) ||
    (p.layouts ?? []).some((l) => {
      const probe: Ctx = { skipped, demoted, items: [], dry: true, changed: false };
      walk(l.objects ?? [], probe);
      return probe.changed;
    });
  if (!usesSkipped(project)) return { project, sections: outSections, items };
  const p = structuredClone(project);
  const ctx: Ctx = { skipped, demoted, items, dry: false, changed: false };
  for (const l of p.layouts ?? []) walk(l.objects ?? [], ctx);
  for (const c of p.characters) {
    if (c.icon !== undefined && skipped.has(c.icon)) {
      ctx.items.push({ what: `character.icon:${c.id}`, asset: c.icon });
      delete c.icon;
    }
    for (const [k, a] of Object.entries(c.sprites ?? {}))
      if (skipped.has(a)) {
        ctx.items.push({ what: `character.sprite:${c.id}:${k}`, asset: a });
        delete (c.sprites as Record<string, string>)[k];
      }
  }
  return { project: p, sections: outSections, items };
}

/** "vídeo «filme antigo» (slide cap1.s270) vira a imagem parada" — uma linha por item, para as notas do build. */
export function describeUnpublished(i: UnpublishedRef): string {
  const who = i.name ? `«${i.name}»` : (i.object ?? '');
  const where = i.slide ? ` (slide ${i.slide})` : '';
  switch (i.what) {
    case 'video':
    case 'audio':
      return `${i.what === 'video' ? 'vídeo' : 'som'} ${who}${where}: o arquivo não vai para o site (formato que o navegador não toca) — fica só a imagem parada, ou nada`;
    case 'image':
      return `imagem ${who}${where}: o arquivo não vai para o site (formato que o navegador não mostra) — o lugar fica vazio`;
    case 'poster':
      return `imagem parada de ${who}${where}: não vai para o site`;
    case 'fill':
      return `preenchimento de imagem${who ? ` de ${who}` : ''}${where}: não vai para o site`;
    case 'sound':
      return `ação "Tocar som"${where}: o som não vai para o site (formato que o navegador não toca)`;
    case 'setImage':
      return `ação "Trocar imagem"${where}: a imagem não vai para o site`;
    case 'transition':
      return `som de transição${where}: não vai para o site`;
    case 'media':
      return `ação "Tocar/Pausar mídia" em ${who}${where}: sai junto com o vídeo/som`;
    default:
      return `${i.what}${where}: o asset ${i.asset} não vai para o site`;
  }
}
