/**
 * Comandos de FORMATAR (dono: E08 — docs/EDITOR.md §3.2 contextuais Formato da Forma/Imagem, §3.5
 * painel Formatar, §11.3 "Definir como Plano de Fundo"): preenchimento, contorno, efeitos, forma
 * (Alterar Forma), imagem (transparência e operações de cor — `colorOps`, assadas no build), texto
 * alternativo, Caixa de Texto (margens, ancoragem, quebra) e o PLANO DE FUNDO do slide (com
 * "Aplicar a todos").
 *
 * Regras:
 * - um comando por gesto, aplicado a TODA a seleção; num GRUPO, a formatação vai para as folhas que
 *   aceitam (como o PowerPoint: preencher um grupo preenche as formas dele);
 * - chaves de topo inteiras (`patchObject`), padrões fora do JSON (`fill` de imagem `none` = sem a
 *   chave; `colorOps` vazio = sem a chave; `alpha` 1 = sem a chave), como o importador grava;
 * - forma com IMAGEM PRONTA (`raster`) que muda de pintura/forma fica `stale` (o render volta ao
 *   vetor até a imagem ser refeita — FORMATO §6);
 * - nada aplicável na seleção = `CommandError` (mensagem na barra), nada muda.
 *
 * PURO (`src/doc/`).
 */
import type { Draft } from 'immer';
import type {
  AssetEntry,
  AssetId,
  ColorOp,
  Effects,
  Fill,
  Geometry,
  ImageFill,
  ImageRef,
  Insets,
  Line,
  ObjectId,
  SceneObject,
  Slide,
  SlideId,
  TextBody,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { derivationOf } from './image-tools.ts';
import { isFullyLoaded, orderedSlideIds, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import {
  childrenOf,
  patchObject,
  placeOfObject,
  readObject,
  requireObject,
  writeBackground,
  type ReadonlyObject,
} from '../slide-view.ts';
import { ensureAsset } from './assets.ts';
import { roundPt } from './canvas.ts';
import { OFFICE_DEFAULTS, stageOf } from './insert.ts';
import { deleteObjects } from './objects.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;
type Kind = SceneObject['kind'];

// ---------------------------------------------------------------------------
// Alvos
// ---------------------------------------------------------------------------

/**
 * Objetos que recebem a formatação: os da seleção que são de um tipo aceito e, para cada GRUPO,
 * as folhas (de qualquer profundidade) de um tipo aceito. Sem repetição, na ordem.
 */
export function formatTargets(
  doc: EditorDoc | DraftDoc,
  slide: SlideId,
  ids: readonly ObjectId[],
  kinds: readonly Kind[],
): ReadonlyObject[] {
  const out: ReadonlyObject[] = [];
  const seen = new Set<ObjectId>();
  const visit = (o: ReadonlyObject): void => {
    if (seen.has(o.id)) return;
    seen.add(o.id);
    if (o.kind === 'group') {
      for (const c of childrenOf(doc, slide, o.id)) visit(c);
      return;
    }
    if (kinds.includes(o.kind)) out.push(o);
  };
  for (const id of ids) {
    const o = readObject(doc, slide, id);
    if (o) visit(o);
  }
  return out;
}

function targetsOrThrow(
  draft: DraftDoc,
  slide: SlideId,
  ids: readonly ObjectId[],
  kinds: readonly Kind[],
  what: string,
): ReadonlyObject[] {
  requireLoaded(draft, slide);
  const t = formatTargets(draft, slide, ids, kinds);
  if (!t.length) throw new CommandError(what);
  return t;
}

/** Imagem pronta de uma forma/grupo marcada como desatualizada (o vetor mudou). */
function staleRaster(o: ReadonlyObject): { raster?: unknown } {
  if ((o.kind === 'shape' || o.kind === 'group') && o.raster && !o.raster.stale) {
    return { raster: { ...o.raster, stale: true } };
  }
  return {};
}

/** Preenchimento como o formato grava num objeto: forma sempre tem `fill`; imagem/mídia sem = ausente. */
function fillPatch(o: ReadonlyObject, fill: Fill): { fill?: Fill | undefined } | null {
  if (o.kind === 'shape') return deepEqual(o.fill, fill) ? null : { fill };
  if (o.kind === 'image' || o.kind === 'media') {
    const next = fill.type === 'none' ? undefined : fill;
    return deepEqual(o.fill, next) ? null : { fill: next };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Preenchimento, contorno, efeitos, forma
// ---------------------------------------------------------------------------

const PAINTABLE: readonly Kind[] = ['shape', 'image', 'media'];

export interface SetFillArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  fill: Fill;
  /** Imagem NOVA do preenchimento (Preenchimento › Imagem…): o asset entra no mesmo comando. */
  asset?: NewAsset;
}

/** Asset novo que entra junto com a formatação (mesmo hash = mesmo arquivo — `ensureAsset`). */
export interface NewAsset {
  id: AssetId;
  entry: AssetEntry;
}

/**
 * Preenchimento da Forma (sólido, gradiente, imagem, padrão, nenhum — com transparência na cor
 * `#RRGGBBAA`). Numa imagem/mídia é o preenchimento POR BAIXO dela (aparece nas áreas
 * transparentes do PNG); "Sem Preenchimento" tira a chave.
 */
export const setFill = defineCommand<SetFillArgs>({
  id: 'format.fill',
  label: 'Preenchimento da Forma',
  apply(draft, args) {
    const targets = targetsOrThrow(
      draft,
      args.slide,
      args.ids,
      PAINTABLE,
      'Selecione uma forma ou imagem para preencher.',
    );
    if (args.asset) ensureAsset(draft, args.asset.id, args.asset.entry);
    for (const o of targets) {
      const p = fillPatch(o, args.fill);
      if (p) patchObject(draft, args.slide, o.id, { ...p, ...staleRaster(o) } as never);
    }
  },
});

/** Contorno padrão quando a forma não tinha (a cor do Office para formas). */
export const DEFAULT_LINE: Line = Object.freeze({
  width: OFFICE_DEFAULTS.lineWidth,
  fill: Object.freeze({ type: 'solid', color: OFFICE_DEFAULTS.line }),
}) as Line;

export interface SetLineArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  /**
   * `null` = Sem Contorno (tira a chave `line`). Senão, campos do contorno MESCLADOS no de cada
   * objeto (Espessura muda só a largura e mantém a cor de cada um); sem contorno antes = parte do
   * contorno padrão (`DEFAULT_LINE`).
   */
  line: Partial<Line> | null;
  /** Campos a tirar (ex. `dash` = Sólido, `head`/`tail` = sem ponta). */
  unset?: readonly (keyof Line)[];
}

/** Contorno da Forma: cor, espessura, tracejado, pontas — ou "Sem Contorno". */
export const setLine = defineCommand<SetLineArgs>({
  id: 'format.line',
  label: 'Contorno da Forma',
  apply(draft, args) {
    for (const o of targetsOrThrow(draft, args.slide, args.ids, PAINTABLE, 'Selecione uma forma ou imagem.')) {
      const current = (o as { line?: Line }).line;
      let next: Line | undefined;
      if (args.line === null) next = undefined;
      else {
        const merged: Record<string, unknown> = { ...(current ?? DEFAULT_LINE), ...args.line };
        for (const k of args.unset ?? []) delete merged[k];
        next = merged as unknown as Line;
      }
      if (deepEqual(current, next)) continue;
      patchObject(draft, args.slide, o.id, { line: next, ...staleRaster(o) } as never);
    }
  },
});

export interface SetEffectsArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  /** Efeitos a pôr (substituem o do mesmo nome: `outerShadow`, `glow`…). */
  set?: Partial<Effects>;
  /** Efeitos a tirar ("Sem Sombra", "Sem Brilho"…). */
  unset?: readonly (keyof Effects)[];
}

/** Efeitos de Forma: Sombra, Brilho, Bordas Suaves, Reflexo (o 3D fica somente leitura). */
export const setEffects = defineCommand<SetEffectsArgs>({
  id: 'format.effects',
  label: 'Efeitos de Forma',
  apply(draft, args) {
    for (const o of targetsOrThrow(draft, args.slide, args.ids, PAINTABLE, 'Selecione uma forma ou imagem.')) {
      const current = (o as { effects?: Effects }).effects;
      const merged: Record<string, unknown> = { ...(current ?? {}), ...(args.set ?? {}) };
      for (const k of args.unset ?? []) delete merged[k];
      const next = Object.keys(merged).length ? (merged as Effects) : undefined;
      if (deepEqual(current, next)) continue;
      patchObject(draft, args.slide, o.id, { effects: next, ...staleRaster(o) } as never);
    }
  },
});

export interface SetGeometryArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  geometry: Geometry;
}

/**
 * Editar Forma › Alterar Forma: troca o preset (com os ajustes PADRÃO do novo) mantendo caixa,
 * pintura e texto. Numa IMAGEM vira a máscara ("Cortar para Forma"); `rect` numa imagem tira a
 * máscara.
 */
export const setGeometry = defineCommand<SetGeometryArgs>({
  id: 'format.geometry',
  label: 'Alterar Forma',
  apply(draft, args) {
    for (const o of targetsOrThrow(draft, args.slide, args.ids, PAINTABLE, 'Selecione uma forma ou imagem.')) {
      const current = (o as { geometry?: Geometry }).geometry;
      const clear = o.kind !== 'shape' && 'preset' in args.geometry && args.geometry.preset === 'rect';
      const next = clear ? undefined : args.geometry;
      if (deepEqual(current, next)) continue;
      patchObject(draft, args.slide, o.id, { geometry: next, ...staleRaster(o) } as never);
    }
  },
});

// ---------------------------------------------------------------------------
// Imagem: transparência e cores
// ---------------------------------------------------------------------------

export interface SetPictureArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  /** Opacidade 0..1 (Transparência = 1 − alfa); `null` = 100 % opaca (tira a chave). */
  alpha?: number | null;
  /** Operações de cor na ordem (Cor, Correções, Definir Cor Transparente); `null`/vazio = nenhuma. */
  colorOps?: readonly ColorOp[] | null;
}

/** Ref nova de imagem com `alpha`/`colorOps` trocados (padrões fora do JSON). */
function pictureRef(ref: ImageRef, args: Pick<SetPictureArgs, 'alpha' | 'colorOps'>): ImageRef {
  const next: ImageRef = { ...ref };
  if (args.alpha !== undefined) {
    const a = args.alpha === null ? 1 : Math.max(0, Math.min(1, Math.round(args.alpha * 1000) / 1000));
    if (a >= 1) delete next.alpha;
    else next.alpha = a;
  }
  if (args.colorOps !== undefined) {
    if (!args.colorOps?.length) delete next.colorOps;
    else next.colorOps = [...args.colorOps];
  }
  return next;
}

/**
 * Formato da Imagem › Transparência / Cor / Correções (e Definir Cor Transparente): grava no
 * `ImageRef` da imagem (`alpha`, `colorOps` — o build ASSA as cores; o jogo nunca aplica em tempo
 * real). O corte fica.
 */
export const setPicture = defineCommand<SetPictureArgs>({
  id: 'format.picture',
  label: (a) => (a.alpha !== undefined && a.colorOps === undefined ? 'Transparência da Imagem' : 'Cor da Imagem'),
  apply(draft, args) {
    for (const o of targetsOrThrow(draft, args.slide, args.ids, ['image'], 'Selecione uma imagem.')) {
      if (o.kind !== 'image') continue;
      const next = pictureRef(o.image as ImageRef, args);
      if (!deepEqual(o.image, next)) patchObject(draft, args.slide, o.id, { image: next }, 'image');
    }
  },
});

/**
 * Redefinir Imagem: descarta a formatação (cor, correções, transparência, contorno, efeitos,
 * preenchimento por baixo e a máscara de forma) — o tamanho e o CORTE ficam (como no PowerPoint;
 * o corte sai pelo Cortar).
 */
export const resetPicture = defineCommand<{ slide: SlideId; ids: readonly ObjectId[] }>({
  id: 'format.resetPicture',
  label: 'Redefinir Imagem',
  apply(draft, args) {
    for (const o of targetsOrThrow(draft, args.slide, args.ids, ['image'], 'Selecione uma imagem.')) {
      if (o.kind !== 'image') continue;
      // F7 (gancho G11 da M1, aplicado pela W13 onda 1): Redefinir Imagem numa imagem DERIVADA (Remover Plano de
      // Fundo, Cor Transparente) volta à ORIGINAL — o asset de origem e o SVG dela (se ainda existirem)
      const d = derivationOf(draft.project.assets[o.image.asset]);
      const back = d && draft.project.assets[d.source] ? d : null;
      const image: ImageRef = {
        asset: back ? back.source : o.image.asset,
        ...(o.image.crop ? { crop: { ...o.image.crop } } : {}),
      };
      const svg = back ? (back.svg && draft.project.assets[back.svg] ? back.svg : undefined) : o.image.svg;
      if (svg) image.svg = svg;
      patchObject(
        draft,
        args.slide,
        o.id,
        {
          image: deepEqual(o.image, image) ? o.image : image,
          fill: undefined,
          line: undefined,
          effects: undefined,
          geometry: undefined,
        } as never,
        'image',
      );
    }
  },
});

// ---------------------------------------------------------------------------
// Texto alternativo e Caixa de Texto
// ---------------------------------------------------------------------------

/** Formatar › Tamanho e Propriedades › Texto Alternativo (vazio = tira). */
export const setAltText = defineCommand<{ slide: SlideId; id: ObjectId; alt: string }>({
  id: 'format.alt',
  label: 'Texto Alternativo',
  apply(draft, args) {
    requireLoaded(draft, args.slide);
    const o = requireObject(draft, args.slide, args.id);
    const alt = args.alt.replace(/\s+/g, ' ').trim();
    if ((o.alt ?? '') === alt) return;
    patchObject(draft, args.slide, args.id, { alt: alt || undefined });
  },
});

export interface SetTextBoxArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  insets?: Partial<Insets>;
  anchor?: TextBody['anchor'];
  wrap?: boolean;
  anchorCenter?: boolean;
}

/**
 * Formatar › Caixa de Texto: margens internas, alinhamento vertical, "Quebrar texto
 * automaticamente na forma". (O autoajuste é `setTextAutofit` do E09, que mede.)
 */
export const setTextBox = defineCommand<SetTextBoxArgs>({
  id: 'format.textBox',
  label: 'Caixa de Texto',
  apply(draft, args) {
    const targets = targetsOrThrow(draft, args.slide, args.ids, ['shape'], 'Selecione uma forma com texto.').filter(
      (o) => o.kind === 'shape' && o.text,
    );
    if (!targets.length) throw new CommandError('Selecione uma forma com texto.');
    for (const o of targets) {
      if (o.kind !== 'shape' || !o.text) continue;
      const body = { ...(o.text as TextBody) };
      if (args.insets) {
        const ins = { ...body.insets };
        for (const [k, v] of Object.entries(args.insets) as [keyof Insets, number][]) ins[k] = Math.max(0, roundPt(v));
        body.insets = ins;
      }
      if (args.anchor) body.anchor = args.anchor;
      if (args.wrap !== undefined) body.wrap = args.wrap;
      if (args.anchorCenter !== undefined) {
        if (args.anchorCenter) body.anchorCenter = true;
        else delete body.anchorCenter;
      }
      if (deepEqual(body, o.text)) continue;
      patchObject(draft, args.slide, o.id, { text: body, ...staleRaster(o) } as never, 'shape');
    }
  },
});

// ---------------------------------------------------------------------------
// Plano de fundo
// ---------------------------------------------------------------------------

export interface SetBackgroundArgs {
  /** Slides que recebem o fundo (padrão: o atual da seleção). */
  slides?: readonly SlideId[];
  /** "Aplicar a todos": todos os slides do projeto (exige o projeto inteiro carregado). */
  all?: boolean;
  fill: Fill;
  /** Imagem NOVA do fundo (Formatar Plano de Fundo › Imagem…): o asset entra no mesmo comando. */
  asset?: NewAsset;
}

/**
 * Design › Formatar Plano de Fundo: sólido, gradiente, imagem (esticada), padrão ou nenhum (o preto
 * do palco); "Aplicar a todos" em todos os slides do projeto, numa entrada. (As formas que usam o
 * fundo do slide — `useBgFill` — acompanham quando o formato tiver o tipo: pedido 8.)
 */
export const setBackground = defineCommand<SetBackgroundArgs>({
  id: 'format.background',
  label: (a) => (a.all ? 'Aplicar Plano de Fundo a Todos' : 'Formatar Plano de Fundo'),
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    let slides: readonly SlideId[];
    if (args.all) {
      if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para aplicar a todos.');
      slides = orderedSlideIds(base.project);
    } else {
      slides = args.slides ?? (ctx.selection.slide ? [ctx.selection.slide] : []);
    }
    if (!slides.length) throw new CommandError('Selecione um slide.');
    for (const id of slides) requireLoaded(draft, id);
    if (args.asset) ensureAsset(draft, args.asset.id, args.asset.entry);
    // F5 (V02): o fundo de um slide vinculado segue o ALCANCE (o cru grava o marcador da herança — slide-view)
    for (const id of slides) writeBackground(draft, id, args.fill, args.all ? { scope: 'all' } : {});
  },
});

/** Distância (pt) até a qual a imagem "cobre o slide" (cenário em tela cheia dos importados). */
export const FULL_SLIDE_TOLERANCE_PT = 1;

/** A imagem cobre o slide inteiro (cenário dos importados)? */
export function coversSlide(
  o: Pick<SceneObject, 'x' | 'y' | 'w' | 'h' | 'rot'>,
  stage: { w: number; h: number },
): boolean {
  const t = FULL_SLIDE_TOLERANCE_PT;
  return (
    !o.rot &&
    Math.abs(o.x) <= t &&
    Math.abs(o.y) <= t &&
    Math.abs(o.x + o.w - stage.w) <= t &&
    Math.abs(o.y + o.h - stage.h) <= t
  );
}

/**
 * A imagem que pode virar plano de fundo: uma IMAGEM de topo (fora de grupo). `null` = não pode
 * (a mensagem diz por quê).
 */
export function backgroundCandidate(
  doc: EditorDoc | DraftDoc,
  slide: SlideId,
  id: ObjectId,
): { ok: true } | { ok: false; why: string } {
  const o = readObject(doc, slide, id);
  if (!o) return { ok: false, why: 'O objeto não está neste slide.' };
  if (o.kind !== 'image') return { ok: false, why: 'Só uma imagem pode virar plano de fundo.' };
  if (placeOfObject(doc, slide, id)?.parent)
    return { ok: false, why: 'Desagrupe a imagem antes de defini-la como plano de fundo.' };
  return { ok: true };
}

/**
 * "Definir como Plano de Fundo" (menu da imagem e Formatar Imagem — docs/EDITOR.md §11.3): a imagem
 * vira o `background` do slide (esticada no slide inteiro, com o corte, a transparência e as
 * operações de cor dela) e SAI dos objetos — UMA entrada. Daí em diante o Novo Slide (Ctrl+M)
 * herda o cenário. Avisa quando a aparência muda: imagem que não cobria o slide (esticada),
 * girada/espelhada, que não era a de baixo, ou com animação.
 */
export const setAsBackground = defineCommand<{ slide: SlideId; id: ObjectId }>({
  id: 'format.setAsBackground',
  label: 'Definir como Plano de Fundo',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const check = backgroundCandidate(draft, args.slide, args.id);
    if (!check.ok) throw new CommandError(check.why);
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'image') throw new CommandError('Só uma imagem pode virar plano de fundo.');
    const stage = stageOf(draft as EditorDoc);
    const notes: string[] = [];
    if (!coversSlide(o, stage)) notes.push('foi esticada para cobrir o slide inteiro');
    if (o.rot || o.flipH || o.flipV) notes.push('perdeu a rotação/o espelhamento');
    if (placeOfObject(draft, args.slide, args.id)?.index !== 0) notes.push('ficou atrás de todos os objetos');
    const slide = draft.slides[args.slide] as Draft<Slide>;
    const animated = [...(slide.timeline?.main ?? []), ...(slide.timeline?.interactive ?? []).flatMap((q) => q.groups)]
      .flatMap((g) => g.effects)
      .some((e) => e.target.object === args.id);
    if (animated) notes.push('perdeu as animações');
    const fill: ImageFill = { type: 'image', image: { ...(o.image as ImageRef) }, mode: 'stretch' };
    writeBackground(draft, args.slide, fill);
    deleteObjects.apply(draft, { slide: args.slide, ids: [args.id] }, ctx);
    if (notes.length) ctx.warn(`A imagem virou o plano de fundo e ${notes.join(', ')} (Ctrl+Z desfaz).`);
    return { slide: args.slide, slides: [args.slide], objects: [] };
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'format.fill': (f) => [
    { slide: f.slide, ids: [f.shape], fill: { type: 'solid', color: '#FF000080' } },
    // grupo inteiro (as folhas que aceitam), imagem por baixo
    {
      slide: f.slide,
      ids: [f.group],
      fill: {
        type: 'gradient',
        kind: 'linear',
        angle: 90,
        stops: [
          { pos: 0, color: '#FFFFFF' },
          { pos: 1, color: '#000000' },
        ],
      },
    },
    { slide: f.slide, ids: [f.image], fill: { type: 'solid', color: '#FFFFFF' } },
    { slide: f.slide, ids: [f.top], fill: { type: 'none' } },
  ],
  'format.line': (f) => [
    { slide: f.slide, ids: [f.shape], line: { width: 3 } },
    { slide: f.slide, ids: [f.group], line: { fill: { type: 'solid', color: '#00FF00' }, dash: 'dash' } },
  ],
  'format.effects': (f) => [
    { slide: f.slide, ids: [f.shape], set: { glow: { color: '#FFC00099', radius: 8 } } },
    { slide: f.slide, ids: [f.nested], set: { softEdge: { radius: 5 } }, unset: ['glow'] },
  ],
  'format.geometry': (f) => [
    { slide: f.slide, ids: [f.shape], geometry: { preset: 'ellipse' } },
    { slide: f.slide, ids: [f.image], geometry: { preset: 'ellipse' } },
  ],
  'format.picture': (f) => [
    { slide: f.slide, ids: [f.image], alpha: 0.5 },
    { slide: f.slide, ids: [f.image], colorOps: [{ op: 'grayscale' }, { op: 'lum', bright: 0.2, contrast: -0.2 }] },
  ],
  // a imagem do projeto sintético não tem formatação a descartar (nenhum patch): test/format-commands.test.ts
  'format.resetPicture': 'skip',
  'format.alt': (f) => [{ slide: f.slide, id: f.image, alt: 'Foto do parque' }],
  'format.textBox': (f) => [
    { slide: f.slide, ids: [f.shape], insets: { l: 0, r: 0 }, anchor: 'b', wrap: false },
    { slide: f.slide, ids: [f.group], anchorCenter: true },
  ],
  'format.background': (f) => [
    { slides: [f.slide], fill: { type: 'solid', color: '#202020' } },
    { all: true, fill: { type: 'image', image: { asset: f.asset }, mode: 'stretch' } },
  ],
  // o projeto sintético só tem imagem DENTRO do grupo (recusado de propósito: "Desagrupe…");
  // a imagem de topo e o cenário em tela cheia estão em test/format-commands.test.ts
  'format.setAsBackground': 'skip',
};
