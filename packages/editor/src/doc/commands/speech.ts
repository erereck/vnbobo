/**
 * Comandos da FALA v0 (dono: E15 — docs/EDITOR.md §12.0): Falante (Ctrl+1..9), Nova Fala (Enter na
 * aba Fala, Ctrl+Enter), "Marcar como Caixa de Fala / Nome do Falante" e o ícone do personagem.
 * Nada de campo novo no formato: só `TextBody.role` (`dialogue`/`speaker`, já do `novelo/1`), a tag
 * reservada `advance-button` (▶) e a tag livre `speaker-icon`.
 *
 * **Peças da fala de um slide** (`speechPartsOf`): a CAIXA (`role: 'dialogue'`), a ETIQUETA do nome
 * (`role: 'speaker'`), o ▶ (tag `advance-button`) e o ÍCONE (imagem com a tag `speaker-icon` ou cujo
 * asset é o ícone de algum personagem). Caixa/etiqueta sem `role` (jogos importados — pedido 12 ao
 * importador) são achadas pelo "SEMELHANTE" (`doc/similar.ts`, E06) a partir do slide de referência
 * mais perto (antes, depois) que TEM o papel marcado — o do modelo "Novela visual" ou o que a pessoa
 * marcou pelo menu do objeto.
 *
 * **Falante** (`setSpeaker`): numa entrada só, em cada slide escolhido, a etiqueta ganha o NOME do
 * personagem (o estilo do 1º trecho fica) e a COR (o preenchimento, se for sólido; senão a cor do
 * texto), o contorno da caixa e o preenchimento do ▶ ganham a cor (a transparência de cada um fica) e
 * o ícone troca de imagem (personagem sem ícone = ícone oculto; a imagem mexida ganha a tag
 * `speaker-icon` e continua ícone mesmo se o personagem trocar de ícone depois). Personagem sem cor =
 * só nome/ícone. Trocar o ícone do personagem (`setCharacterIcon`) leva as imagens dos slides junto.
 *
 * **Nova Fala** (`newLine`): duplica o slide logo depois dele, ESVAZIA a caixa (o estilo do texto
 * fica no estilo de fim — digitar continua na mesma fonte) e mantém o falante, numa entrada; a cópia
 * não leva o nome do slide, as anotações nem as ações Ao Entrar/Ao Sair (são daquele slide — na F5 o
 * MESMO comando cria o slide VINCULADO, que também não herda essas).
 *
 * Este arquivo é PURO (`src/doc/`); quem lê os objetos usa as operações do slide visto.
 */
import { current, isDraft, type Draft } from 'immer';
import {
  forEachObject,
  INHERITANCE_MAX_DEPTH,
  isAssetId,
  type AssetEntry,
  type AssetId,
  type Character,
  type CharacterId,
  type Color,
  type DialogueLine,
  type LayoutBehavior,
  type LayoutDef,
  type Line,
  type LineFit,
  type LineRun,
  type ObjectId,
  type Paragraph,
  type RunStyle,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import {
  baseDoc,
  CommandError,
  defineCommand,
  requireLoaded,
  type ApplyContext,
  type ContractSamples,
} from '../command.ts';
import { duplicateSlide, newSlideId } from '../ids.ts';
import { isFullyLoaded, orderedSlideIds, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import { probeOf, similarInSlide } from '../similar.ts';
import {
  patchObject,
  readObject,
  requireObject,
  resolvedOf,
  walkObjects,
  type ObjectPatch,
  type ReadonlyObject,
} from '../slide-view.ts';
import { ensureAsset } from './assets.ts';
import { assignSpeaker } from './characters.ts';
import { insertLinkedLine, linkedLinesFor } from './link.ts';
import { placeOrThrow, sectionAt, syncSectionCopiesAt } from './slides.ts';
import { deepEqual, remapTextTargets, styleOnly, type TextRemap } from './text.ts';

type DraftDoc = Draft<EditorDoc>;

/** Tag do ícone do falante (livre — não reservada no formato). */
export const SPEAKER_ICON_TAG = 'speaker-icon';
/** Tag reservada do ▶ (FORMATO §6). */
export const ADVANCE_TAG = 'advance-button';

/** Estilo da etiqueta/caixa sem nenhum trecho nem estilo de fim. */
const FALLBACK_STYLE: RunStyle = { font: 'Calibri', size: 18, color: '#000000' };

// ---------------------------------------------------------------------------
// Peças da fala de um slide
// ---------------------------------------------------------------------------

/** O que um slide tem de fala, por papel (IDs na ordem de desenho). */
export interface SpeechParts {
  /** Caixas de fala. */
  readonly dialogue: readonly ObjectId[];
  /** Etiquetas do nome de quem fala. */
  readonly speaker: readonly ObjectId[];
  /** ▶ (tag `advance-button`). */
  readonly advance: readonly ObjectId[];
  /** Ícones do falante (imagens). */
  readonly icons: readonly ObjectId[];
  /** Caixa/etiqueta achadas pelo "semelhante" a partir deste slide de referência (`null` = pelo `role`). */
  readonly reference: SlideId | null;
}

interface MarkedParts {
  dialogue: ObjectId[];
  speaker: ObjectId[];
  advance: ObjectId[];
  /** Imagens com a tag `speaker-icon` (sempre ícone). */
  iconTagged: { id: ObjectId; asset: AssetId }[];
  /** As outras imagens (ícone se o asset é o ícone de algum personagem). */
  images: { id: ObjectId; asset: AssetId }[];
}

const isShapeWithText = (o: ReadonlyObject | null): boolean => o?.kind === 'shape' && o.text !== undefined;

/** Peças MARCADAS de um slide congelado (memo pela referência do slide: slides iguais não são revisitados). */
const markedMemo = new WeakMap<object, MarkedParts>();

function markedPartsOf(doc: EditorDoc, slide: SlideId): MarkedParts | null {
  const ref = doc.slides[slide];
  if (!ref) return null;
  const cached = markedMemo.get(ref);
  if (cached) return cached;
  const out: MarkedParts = { dialogue: [], speaker: [], advance: [], iconTagged: [], images: [] };
  walkObjects(doc, slide, (o) => {
    if (o.kind === 'shape' && o.text?.role === 'dialogue') out.dialogue.push(o.id);
    else if (o.kind === 'shape' && o.text?.role === 'speaker') out.speaker.push(o.id);
    if (o.tags?.includes(ADVANCE_TAG)) out.advance.push(o.id);
    if (o.kind === 'image') {
      (o.tags?.includes(SPEAKER_ICON_TAG) ? out.iconTagged : out.images).push({ id: o.id, asset: o.image.asset });
    }
  });
  if (Object.isFrozen(ref)) markedMemo.set(ref, out);
  return out;
}

/** Onde estão os papéis marcados no projeto: posições (crescentes) dos slides com caixa/etiqueta marcada. */
interface MarkIndex {
  order: readonly SlideId[];
  pos: ReadonlyMap<SlideId, number>;
  dialogue: readonly number[];
  speaker: readonly number[];
}

/**
 * Índice por VERSÃO do documento (cada comando cria outra): uma passada pelos slides (com o memo de
 * cada slide) — a busca da referência deixa de varrer o projeto a cada chamada (no SUB, 2.473 slides
 * sem `role`: os botões da faixa perguntam várias vezes por desenho).
 */
const markIndexMemo = new WeakMap<EditorDoc, MarkIndex>();

function markIndexOf(doc: EditorDoc): MarkIndex {
  const cached = markIndexMemo.get(doc);
  if (cached) return cached;
  const order = orderedSlideIds(doc.project);
  const pos = new Map<SlideId, number>();
  const dialogue: number[] = [];
  const speaker: number[] = [];
  order.forEach((id, i) => {
    pos.set(id, i);
    const m = markedPartsOf(doc, id);
    if (m?.dialogue.length) dialogue.push(i);
    if (m?.speaker.length) speaker.push(i);
  });
  const index: MarkIndex = { order, pos, dialogue, speaker };
  markIndexMemo.set(doc, index);
  return index;
}

/** Slide de referência mais perto (antes, depois; empate = antes) com o papel marcado (`kind`), fora `slide`. */
function referenceFor(
  doc: EditorDoc,
  slide: SlideId,
  kind: 'dialogue' | 'speaker',
): { slide: SlideId; id: ObjectId } | null {
  const index = markIndexOf(doc);
  const list = index[kind];
  const at = index.pos.get(slide);
  if (at === undefined || !list.length) return null;
  // 1ª posição ≥ at (busca binária); candidatos: a anterior a `at` e a seguinte (pulando o próprio)
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as number) < at) lo = mid + 1;
    else hi = mid;
  }
  const before = lo > 0 ? (list[lo - 1] as number) : undefined;
  const after = list[lo] === at ? list[lo + 1] : list[lo];
  const best = before === undefined ? after : after === undefined ? before : at - before <= after - at ? before : after;
  if (best === undefined) return null;
  const other = index.order[best] as SlideId;
  const ids = markedPartsOf(doc, other)?.[kind];
  return ids?.length ? { slide: other, id: ids[0] as ObjectId } : null;
}

function similarTexts(doc: EditorDoc, slide: SlideId, ref: { slide: SlideId; id: ObjectId }): ObjectId[] {
  const probe = probeOf(doc, ref);
  if (!probe) return [];
  return similarInSlide(doc, slide, probe).filter((id) => isShapeWithText(readObject(doc, slide, id)));
}

/**
 * Peças da fala de `slide` (carregado; senão tudo vazio). Caixa e etiqueta pelo `role`; a que faltar,
 * pelo "semelhante" a partir do slide de referência mais perto que tem o papel marcado.
 */
export function speechPartsOf(doc: EditorDoc, slide: SlideId): SpeechParts {
  let bySlide = partsMemo.get(doc);
  if (!bySlide) partsMemo.set(doc, (bySlide = new Map()));
  let parts = bySlide.get(slide);
  if (!parts) bySlide.set(slide, (parts = computeParts(doc, slide)));
  return parts;
}

/** Peças por versão do documento e slide (a faixa e a aba perguntam várias vezes por desenho). */
const partsMemo = new WeakMap<EditorDoc, Map<SlideId, SpeechParts>>();

function computeParts(doc: EditorDoc, slide: SlideId): SpeechParts {
  const marked = markedPartsOf(doc, slide);
  if (!marked) return { dialogue: [], speaker: [], advance: [], icons: [], reference: null };
  let dialogue: readonly ObjectId[] = marked.dialogue;
  let speaker: readonly ObjectId[] = marked.speaker;
  let reference: SlideId | null = null;
  for (const kind of ['dialogue', 'speaker'] as const) {
    if (marked[kind].length) continue;
    const ref = referenceFor(doc, slide, kind);
    if (!ref) continue;
    const taken = new Set([...dialogue, ...speaker, ...marked.advance]);
    const found = similarTexts(doc, slide, ref).filter((id) => !taken.has(id));
    if (!found.length) continue;
    reference ??= ref.slide;
    if (kind === 'dialogue') dialogue = found;
    else speaker = found;
  }
  const iconAssets = new Set(doc.project.characters.flatMap((c) => (c.icon ? [c.icon] : [])));
  const icons = [
    ...marked.iconTagged.map((i) => i.id),
    ...marked.images.filter((i) => iconAssets.has(i.asset)).map((i) => i.id),
  ];
  return { dialogue, speaker, advance: marked.advance, icons, reference };
}

/** Normaliza um nome para comparar (sem acento, sem caixa, sem espaço sobrando). */
function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const rgb = (c: string | undefined): string | null => (c ? c.slice(0, 7).toUpperCase() : null);

function plainOf(body: Readonly<TextBody> | undefined): string {
  return (body?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

/**
 * Quem fala em `slide`: o personagem cujo NOME está na etiqueta (sem acento/caixa) ou, sem etiqueta
 * reconhecida, cuja COR está na etiqueta ou no contorno da caixa. `null` = nenhum.
 */
export function currentSpeakerOf(doc: EditorDoc, slide: SlideId, parts = speechPartsOf(doc, slide)): Character | null {
  const chars = doc.project.characters;
  if (!chars.length) return null;
  for (const id of parts.speaker) {
    const o = readObject(doc, slide, id);
    if (o?.kind !== 'shape') continue;
    const key = nameKey(plainOf(o.text as TextBody | undefined));
    const hit = key ? chars.find((c) => nameKey(c.name) === key) : undefined;
    if (hit) return hit;
  }
  const byColor = (color: string | null): Character | null =>
    color ? (chars.find((c) => rgb(c.color) === color) ?? null) : null;
  for (const id of parts.speaker) {
    const o = readObject(doc, slide, id);
    if (o?.kind !== 'shape') continue;
    const hit = byColor(o.fill.type === 'solid' ? rgb(o.fill.color) : null);
    if (hit) return hit;
  }
  for (const id of parts.dialogue) {
    const o = readObject(doc, slide, id);
    if (o?.kind !== 'shape') continue;
    const hit = byColor(o.line?.fill.type === 'solid' ? rgb(o.line.fill.color) : null);
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Ajudantes de texto e cor
// ---------------------------------------------------------------------------

/** Cor `#RRGGBB` do personagem com a TRANSPARÊNCIA da cor antiga (`#RRGGBBAA`). */
export function tint(old: Color, color: Color): Color {
  const base = color.slice(0, 7).toUpperCase();
  return old.length === 9 ? `${base}${old.slice(7).toUpperCase()}` : base;
}

/** 1º estilo do corpo (1º trecho, senão o estilo de fim do 1º parágrafo que tiver). */
function firstStyle(body: Readonly<TextBody> | undefined): RunStyle | null {
  for (const p of body?.paragraphs ?? []) {
    const r = p.runs[0];
    if (r) return styleOnly(r as RunStyle);
    if (p.endStyle) return p.endStyle as RunStyle;
  }
  return null;
}

/** Propriedades do 1º parágrafo (sem trechos nem estilo de fim). */
function firstParagraphProps(body: Readonly<TextBody>): Omit<Paragraph, 'runs' | 'endStyle'> {
  const p = body.paragraphs[0] as Paragraph | undefined;
  if (!p) return {};
  const { runs: _r, endStyle: _e, ...props } = p;
  void _r;
  void _e;
  return props;
}

/** Corpo da etiqueta com `name` (um parágrafo, um trecho; o estilo do 1º trecho; `color` = cor do texto). */
export function labelBody(body: Readonly<TextBody>, name: string, color?: Color): TextBody {
  const style = { ...(firstStyle(body) ?? FALLBACK_STYLE) };
  if (color) style.color = tint(style.color, color);
  const first = body.paragraphs[0] as Paragraph | undefined;
  const endStyle = first?.endStyle
    ? { ...first.endStyle, ...(color ? { color: tint(first.endStyle.color, color) } : {}) }
    : undefined;
  return {
    ...(body as TextBody),
    paragraphs: [{ ...firstParagraphProps(body), runs: [{ ...style, text: name }], ...(endStyle ? { endStyle } : {}) }],
  };
}

/**
 * Corpo VAZIO com o estilo do texto antigo (estilo de fim do único parágrafo — digitar continua na
 * mesma fonte, tamanho e cor) e as propriedades do 1º parágrafo; sem a escala do "Reduzir o texto"
 * (texto vazio cabe; a aba Fala mede de novo ao digitar).
 */
export function emptiedBody(body: Readonly<TextBody>): TextBody {
  const style = firstStyle(body) ?? FALLBACK_STYLE;
  const { fontScale: _f, lineSpaceReduction: _l, ...rest } = body as TextBody;
  void _f;
  void _l;
  return { ...rest, paragraphs: [{ ...firstParagraphProps(body), runs: [], endStyle: { ...style } }] };
}

/** Alvos de animação por parágrafo/caractere presos ao texto novo (`paras` parágrafos, `chars` caracteres). */
function clampRemap(paras: number, chars: number): TextRemap {
  return {
    paragraph: (old) => ({ index: Math.max(0, Math.min(old, paras - 1)), deleted: old > paras - 1 }),
    char: (old) => ({ offset: Math.max(0, Math.min(old, chars)), deleted: old > chars }),
  };
}

/** Troca o texto de uma forma (imagem pronta marcada `stale`) e prende os alvos por faixa ao texto novo. */
function patchText(
  draft: DraftDoc,
  slide: SlideId,
  o: ReadonlyObject,
  text: TextBody,
  extra: Record<string, unknown> = {},
): number {
  if (o.kind !== 'shape') return 0;
  const patch: Record<string, unknown> = { ...extra };
  const textChanged = !deepEqual(o.text, text);
  if (textChanged) {
    patch['text'] = text;
    if (o.raster && !o.raster.stale) patch['raster'] = { ...o.raster, stale: true };
  }
  if (!Object.keys(patch).length) return 0;
  patchObject(draft, slide, o.id, patch as ObjectPatch<'shape'>, 'shape');
  if (!textChanged) return 0;
  const s = draft.slides[slide] as Draft<Slide>;
  const before = s.timeline as Slide['timeline'];
  const chars = plainOf(text).length;
  const r = remapTextTargets(before, o.id, clampRemap(Math.max(1, text.paragraphs.length), chars));
  if (r.timeline !== before && r.timeline) s.timeline = r.timeline;
  return r.adjusted;
}

// ---------------------------------------------------------------------------
// Falante
// ---------------------------------------------------------------------------

/** Aplica o falante `ch` às peças de um slide; devolve as animações de parte do texto ajustadas. */
function applySpeaker(draft: DraftDoc, base: EditorDoc, slide: SlideId, parts: SpeechParts, ch: Character): number {
  let adjusted = 0;
  const color = ch.color;
  for (const id of parts.speaker) {
    const o = readObject(base, slide, id);
    if (o?.kind !== 'shape' || !o.text) continue;
    const solid = o.fill.type === 'solid';
    const text = labelBody(o.text as TextBody, ch.name, color && !solid ? color : undefined);
    const extra: Record<string, unknown> = {};
    if (color && o.fill.type === 'solid' && tint(o.fill.color, color) !== o.fill.color) {
      extra['fill'] = { type: 'solid', color: tint(o.fill.color, color) };
    }
    adjusted += patchText(draft, slide, o, text, extra);
  }
  if (color) {
    for (const id of parts.dialogue) {
      const o = readObject(base, slide, id);
      if (o?.kind !== 'shape' || o.line?.fill.type !== 'solid') continue;
      const next = tint(o.line.fill.color, color);
      if (next !== o.line.fill.color) {
        patchObject(
          draft,
          slide,
          id,
          { line: { ...(o.line as unknown as Line), fill: { type: 'solid', color: next } } },
          'shape',
        );
      }
    }
    for (const id of parts.advance) {
      const o = readObject(base, slide, id);
      if (o?.kind !== 'shape' || o.fill.type !== 'solid') continue;
      const next = tint(o.fill.color, color);
      if (next !== o.fill.color) patchObject(draft, slide, id, { fill: { type: 'solid', color: next } }, 'shape');
    }
  }
  for (const id of parts.icons) applyIcon(draft, base, slide, id, ch.icon);
  return adjusted;
}

/**
 * A imagem do ícone mostra `icon` (o recorte e as operações de cor da antiga saem) e fica visível;
 * `undefined` (personagem sem ícone) = oculta. A imagem que muda ganha a tag `speaker-icon`: continua
 * reconhecida como ícone mesmo depois de o personagem trocar ou tirar o ícone (antes, reconhecida só
 * pelo asset, ela "soltava" e o Falante deixava de trocá-la — achado da verificação). Devolve se mudou.
 */
function applyIcon(draft: DraftDoc, base: EditorDoc, slide: SlideId, id: ObjectId, icon: AssetId | undefined): boolean {
  const o = readObject(base, slide, id);
  if (o?.kind !== 'image') return false;
  const patch: Record<string, unknown> = {};
  if (icon) {
    if (o.image.asset !== icon) {
      const { crop: _c, colorOps: _o, svg: _s, ...rest } = o.image;
      void _c;
      void _o;
      void _s;
      patch['image'] = { ...rest, asset: icon };
    }
    if (o.hidden) patch['hidden'] = undefined;
  } else if (!o.hidden) {
    patch['hidden'] = true;
  }
  if (!Object.keys(patch).length) return false;
  if (!o.tags?.includes(SPEAKER_ICON_TAG)) patch['tags'] = [...(o.tags ?? []), SPEAKER_ICON_TAG];
  patchObject(draft, slide, id, patch as ObjectPatch<'image'>, 'image');
  return true;
}

/** Slides de um comando da fala: os pedidos ou os selecionados (o ativo se não houver seleção). */
function targetSlides(
  args: { slides?: readonly SlideId[] },
  selection: { slide: SlideId | null; slides: readonly SlideId[] },
): SlideId[] {
  const list = args.slides ?? (selection.slides.length ? selection.slides : selection.slide ? [selection.slide] : []);
  return [...new Set(list)];
}

export interface SetSpeakerArgs {
  /** Padrão: os slides selecionados (ou o ativo). */
  slides?: readonly SlideId[];
  /** ID do personagem (`Project.characters`). */
  character: string;
}

/**
 * **Falante** (Jogo › Fala › Falante ▾, Ctrl+1..9): nome e cor da etiqueta, contorno da caixa, cor
 * do ▶ e ícone — em todos os slides escolhidos, UMA entrada. Slide sem caixa nem etiqueta fica como
 * estava (aviso); nenhum com fala = recusa.
 */
export const setSpeaker = defineCommand<SetSpeakerArgs>({
  id: 'speech.setSpeaker',
  label: 'Falante',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const ch = base.project.characters.find((c) => c.id === args.character);
    if (!ch) throw new CommandError(`O personagem ${args.character} não existe.`);
    const ids = targetSlides(args, ctx.selection);
    if (!ids.length) throw new CommandError('Selecione um slide de fala.');
    let applied = 0;
    let skipped = 0;
    let adjusted = 0;
    for (const id of ids) {
      requireLoaded(draft, id);
      const parts = speechPartsOf(base, id);
      if (!parts.dialogue.length && !parts.speaker.length) {
        skipped++;
        continue;
      }
      applied++;
      adjusted += applySpeaker(draft, base, id, parts, ch);
    }
    if (!applied) {
      throw new CommandError(
        ids.length > 1
          ? 'Nenhum dos slides selecionados tem caixa de fala ou etiqueta de nome.'
          : 'Este slide não tem caixa de fala nem etiqueta de nome (botão direito numa forma › Marcar como Caixa de Fala).',
      );
    }
    if (skipped) {
      ctx.warn(
        skipped === 1
          ? '1 slide sem caixa de fala ficou como estava.'
          : `${skipped} slides sem caixa de fala ficaram como estavam.`,
      );
    }
    if (adjusted) ctx.warn('Animações de parte do nome foram ajustadas ao nome novo (Ctrl+Z desfaz).');
  },
});

// ---------------------------------------------------------------------------
// Nova Fala
// ---------------------------------------------------------------------------

export interface NewLineArgs {
  /** O slide da fala atual (padrão: o ativo). */
  after?: SlideId;
  /**
   * `auto` (padrão): fala VINCULADA quando o projeto já usa a F5 (`linkedLinesFor` — antes da P01 no
   * portão global só esses; FORMATO §5.3.7), senão a cópia da Fala v0. `linked`/`copy` forçam.
   */
  mode?: 'auto' | 'linked' | 'copy';
}

/** Fala vinculada a partir de `src` (V02): com layout, a `line`; sem layout, as caixas da Fala v0. */
function newLinkedLine(draft: Draft<EditorDoc>, base: EditorDoc, src: SlideId, ctx: ApplyContext): Selection {
  const r = resolvedOf(base, src);
  const layoutLine = !!r?.layout?.slots?.some((s) => s.role === 'dialogue');
  const raw = base.slides[src] as Slide;
  const emptyBoxes = new Map<ObjectId, TextBody>();
  const kit = new Set<ObjectId>();
  if (!layoutLine) {
    const parts = speechPartsOf(base, src);
    if (!parts.dialogue.length && !raw.line) {
      throw new CommandError(
        'Este slide não tem caixa de fala: use Duplicar Slide (Ctrl+D) ou marque a caixa (botão direito › Marcar como Caixa de Fala).',
      );
    }
    for (const box of parts.dialogue) {
      const o = readObject(base, src, box);
      if (o?.kind === 'shape' && o.text) emptyBoxes.set(box, emptiedBody(o.text as TextBody));
    }
    for (const id of [...parts.dialogue, ...parts.speaker, ...parts.advance, ...parts.icons]) kit.add(id);
  }
  const { id } = insertLinkedLine(draft, ctx, src, { emptyBoxes, kitTargets: kit });
  // depois de um PASSO (sem fala), a conversa continua com o falante de cima ("mantendo o falante")
  const made = (draft.slides[id] as Draft<Slide> | undefined)?.line as Draft<DialogueLine> | undefined;
  if (layoutLine && made && !raw.line && made.speaker === undefined && made.name === undefined) {
    Object.assign(made, speakerAbove(base, src));
  }
  if (raw.onEnter !== undefined || raw.onExit !== undefined) {
    ctx.warn('As ações Ao Entrar/Ao Sair do slide não foram copiadas para a nova fala.');
  }
  return { slide: id, slides: [id], objects: [] };
}

/**
 * **Nova Fala** (Enter na aba Fala, Ctrl+Enter): na F5 (projeto que usa a F5 — `linkedLinesFor`) cria a
 * fala VINCULADA logo depois ("o que você vê em cima": `insertLinkedLine`); senão, como na Fala v0, a
 * cópia do slide logo depois dele com a caixa de fala VAZIA e o mesmo falante. Numa entrada; seleciona
 * a fala nova. Sem caixa de fala (nem `line`) = recusa (use Duplicar Slide).
 */
export const newLine = defineCommand<NewLineArgs>({
  id: 'speech.newLine',
  label: 'Nova Fala',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const src = args.after ?? ctx.selection.slide;
    if (!src) throw new CommandError('Selecione o slide da fala.');
    const place = placeOrThrow(base, src);
    const mode = args.mode ?? 'auto';
    if (mode === 'linked' || (mode === 'auto' && linkedLinesFor(base))) return newLinkedLine(draft, base, src, ctx);
    const parts = speechPartsOf(base, src);
    if (!parts.dialogue.length) {
      throw new CommandError(
        'Este slide não tem caixa de fala: use Duplicar Slide (Ctrl+D) ou marque a caixa (botão direito › Marcar como Caixa de Fala).',
      );
    }
    // ordem de desenho do original: a cópia tem a MESMA estrutura (só os IDs mudam)
    const order: ObjectId[] = [];
    walkObjects(base, src, (o) => order.push(o.id));
    const chapter = draft.project.chapters[place.ci]?.id as string;
    const id = newSlideId(chapter, () => ctx.newUlid());
    const copy = duplicateSlide(base.slides[src] as Slide, id, () => ctx.newUlid());
    const dropped = copy.onEnter !== undefined || copy.onExit !== undefined;
    delete copy.name;
    delete copy.notes;
    delete copy.onEnter;
    delete copy.onExit;
    draft.slides[id] = copy;
    const copyOrder: ObjectId[] = [];
    walkObjects(draft, id, (o) => copyOrder.push(o.id));
    for (const box of parts.dialogue) {
      const target = copyOrder[order.indexOf(box)];
      const o = target ? readObject(draft, id, target) : null;
      if (o?.kind === 'shape' && o.text) patchText(draft, id, o, emptiedBody(o.text as TextBody));
    }
    const sec = sectionAt(draft, place.ci, place.si);
    sec.slides = [...sec.slides.slice(0, place.index + 1), id, ...sec.slides.slice(place.index + 1)];
    syncSectionCopiesAt(draft, place.ci, place.si);
    if (dropped) ctx.warn('As ações Ao Entrar/Ao Sair do slide não foram copiadas para a nova fala.');
    return { slide: id, slides: [id], objects: [] };
  },
});

// ---------------------------------------------------------------------------
// Marcar papel (jogos importados: a caixa de referência para o "semelhante")
// ---------------------------------------------------------------------------

export interface MarkSpeechRoleArgs {
  slide: SlideId;
  id: ObjectId;
  /** `null` = desmarcar. */
  role: 'dialogue' | 'speaker' | null;
}

/**
 * Marca a forma como **Caixa de Fala** (`role: 'dialogue'`) ou **Nome do Falante** (`'speaker'`) — o
 * Falante e a Nova Fala acham as caixas dos outros slides pelo "semelhante" a partir dela.
 */
export const markSpeechRole = defineCommand<MarkSpeechRoleArgs>({
  id: 'speech.markRole',
  label: (a) =>
    a.role === 'dialogue'
      ? 'Marcar como Caixa de Fala'
      : a.role === 'speaker'
        ? 'Marcar como Nome do Falante'
        : 'Desmarcar fala',
  apply(draft, args) {
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'shape' || !o.text) {
      throw new CommandError('Só uma forma com texto pode ser caixa de fala ou etiqueta do nome.');
    }
    const text = { ...(o.text as TextBody) };
    if (args.role) text.role = args.role;
    else delete text.role;
    if (deepEqual(text, o.text)) return;
    patchObject(draft, args.slide, args.id, { text }, 'shape');
  },
});

// ---------------------------------------------------------------------------
// Ícone do personagem (Personagens › Ícone…): a imagem nova entra no manifesto no MESMO comando
// ---------------------------------------------------------------------------

export interface SetCharacterIconArgs {
  id: string;
  /** `null` = sem ícone. */
  icon: AssetId | null;
  /** Entrada do asset NOVO (imagem lida do computador; bytes já no `PendingAssets`). */
  entry?: AssetEntry;
}

/**
 * **Ícone do personagem** (Personagens › Ícone…/Sem ícone). No MESMO comando, as imagens de ícone dos
 * slides acompanham: onde o personagem FALA, o ícone passa a mostrar o novo (sem ícone = oculto, como
 * o Falante faria); nos outros slides, as imagens com o ícone ANTIGO dele (se nenhum outro personagem
 * usa a mesma imagem) trocam também. Todas ficam marcadas `speaker-icon` — sem isso, reconhecidas só
 * pelo asset, elas deixavam de ser ícone e o Falante não as trocava mais. Só os slides já lidos (o
 * projeto ainda carregando avisa).
 */
export const setCharacterIcon = defineCommand<SetCharacterIconArgs>({
  id: 'speech.characterIcon',
  label: 'Ícone do personagem',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const c = draft.project.characters.find((x) => x.id === args.id);
    if (!c) throw new CommandError(`O personagem ${args.id} não existe.`);
    const old = c.icon as AssetId | undefined;
    if (args.icon === null) {
      if (c.icon !== undefined) delete c.icon;
    } else {
      if (!isAssetId(args.icon)) throw new CommandError(`Imagem inválida: ${args.icon}.`);
      if (args.entry) ensureAsset(draft, args.icon, args.entry);
      const a = draft.project.assets[args.icon];
      if (!a) throw new CommandError(`A imagem ${args.icon} não está no projeto.`);
      if (a.kind !== 'image') throw new CommandError('Ícone: escolha uma imagem.');
      if (c.icon !== args.icon) c.icon = args.icon;
    }
    const next = args.icon ?? undefined;
    if (old === next) return;
    const changed = followIcon(draft, base, args.id, old, next);
    if (changed) {
      ctx.warn(
        next
          ? `O ícone foi trocado em ${changed === 1 ? '1 imagem dos slides' : `${changed} imagens dos slides`}.`
          : `O ícone ficou oculto em ${changed === 1 ? '1 imagem dos slides' : `${changed} imagens dos slides`} (personagem sem ícone).`,
      );
    }
    if (!isFullyLoaded(base)) {
      ctx.warn('O projeto ainda está carregando: os ícones das seções que faltam ler não foram trocados.');
    }
  },
});

/** As imagens de ícone que acompanham a troca do ícone do personagem `character` (`old` → `next`). */
function followIcon(
  draft: DraftDoc,
  base: EditorDoc,
  character: string,
  old: AssetId | undefined,
  next: AssetId | undefined,
): number {
  const iconAssets = new Set(base.project.characters.flatMap((c) => (c.icon ? [c.icon] : [])));
  // a imagem antiga ainda é o ícone de OUTRO personagem: nos slides onde este não fala, ela é do outro
  const shared = old !== undefined && base.project.characters.some((c) => c.id !== character && c.icon === old);
  let changed = 0;
  for (const slide of Object.keys(base.slides) as SlideId[]) {
    const marked = markedPartsOf(base, slide);
    // atalho: slide sem nenhuma imagem que possa ser ícone (a maioria) não calcula as peças
    if (!marked || (!marked.iconTagged.length && !marked.images.some((i) => iconAssets.has(i.asset)))) continue;
    const parts = speechPartsOf(base, slide);
    const speaks = currentSpeakerOf(base, slide, parts)?.id === character;
    for (const id of parts.icons) {
      if (!speaks) {
        const o = readObject(base, slide, id);
        if (shared || old === undefined || o?.kind !== 'image' || o.image.asset !== old) continue;
      }
      if (applyIcon(draft, base, slide, id, next)) changed++;
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// F5 — PAINEL DE FALA e MODO ROTEIRO (V03): a fala é DADO do slide (`line`) quando a cadeia tem um layout
// com vaga `dialogue` (FORMATO §5.3.2); sem layout continua a Fala v0 sobre o vinculado (`overrides.text`
// da caixa — o `patchObject` da V02 grava "só nesta fala")
// ---------------------------------------------------------------------------

/** Como o Painel de Fala edita um slide. */
export type SpeechMode =
  /** Fala da F5: a cadeia tem layout com vaga `dialogue` (`hasLine` = o slide tem `line`; sem = passo). */
  | {
      readonly kind: 'line';
      readonly layout: LayoutDef;
      readonly behavior: LayoutBehavior;
      readonly hasLine: boolean;
    }
  /** O slide tem `line` mas nenhum layout com vaga de fala: a fala não aparece no palco (a integridade avisa). */
  | { readonly kind: 'orphan' }
  /** Fala v0: a caixa (`role` ou "semelhante"). */
  | { readonly kind: 'v0' }
  | { readonly kind: 'none' };

const NO_SPEECH: SpeechMode = Object.freeze({ kind: 'none' });
const ORPHAN: SpeechMode = Object.freeze({ kind: 'orphan' });
const V0: SpeechMode = Object.freeze({ kind: 'v0' });

/** O layout de fala do slide (vaga `dialogue` na cadeia), ou `null`. */
export function lineLayoutOf(doc: EditorDoc, slide: SlideId): LayoutDef | null {
  const r = resolvedOf(doc, slide);
  return r?.layout && r.layout.slots?.some((s) => s.role === 'dialogue') ? r.layout : null;
}

/** O modo do Painel de Fala para `slide` (ver `SpeechMode`). */
export function speechModeOf(doc: EditorDoc | null | undefined, slide: SlideId | null | undefined): SpeechMode {
  if (!doc || !slide || !doc.slides[slide]) return NO_SPEECH;
  const raw = doc.slides[slide] as Slide;
  const r = resolvedOf(doc, slide);
  if (r?.layout && r.layout.slots?.some((s) => s.role === 'dialogue')) {
    return { kind: 'line', layout: r.layout, behavior: r.behavior ?? 'adv', hasLine: raw.line !== undefined };
  }
  if (raw.line) return ORPHAN;
  return speechPartsOf(doc, slide).dialogue.length ? V0 : NO_SPEECH;
}

/** O slide é uma fala (ou um passo) da F5 — a Nova Fala e o Falante mexem em `line`? */
export function isLineSlide(doc: EditorDoc, slide: SlideId): boolean {
  const m = speechModeOf(doc, slide);
  return m.kind === 'line' || m.kind === 'orphan';
}

function lineOf(draft: DraftDoc, slide: SlideId): Draft<DialogueLine> {
  const s = draft.slides[slide] as Draft<Slide> | undefined;
  if (!s?.line) {
    throw new CommandError('Este slide não tem fala (é um passo de encenação): use Nova Fala para escrever.');
  }
  return s.line as Draft<DialogueLine>;
}

const jsonEq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Grava/tira o `fit` de uma fala (`null` = tira). Devolve se mudou. */
function writeFit(line: Draft<DialogueLine>, fit: LineFit | null | undefined): boolean {
  if (fit === undefined) return false;
  if (fit === null) {
    if (line.fit === undefined) return false;
    delete line.fit;
    return true;
  }
  if (!(fit.fontScale > 0 && fit.fontScale <= 1)) throw new CommandError(`Ajuste de texto inválido: ${fit.fontScale}.`);
  const next: LineFit = { fontScale: fit.fontScale };
  if (fit.lineSpaceReduction) next.lineSpaceReduction = fit.lineSpaceReduction;
  if (jsonEq(snapValue(line.fit), next)) return false;
  line.fit = next;
  return true;
}

function snapValue<T>(v: T): T {
  return (isDraft(v) ? current(v as Draft<T>) : v) as T;
}

/** Trechos válidos (`\r`/`\v` viram quebra; vazios saem; vizinhos de mesma ênfase juntos). */
export function cleanLineRuns(runs: readonly LineRun[]): LineRun[] {
  const out: LineRun[] = [];
  for (const r of runs) {
    const text = r.text.replace(/\r\n?|\v/g, '\n');
    if (!text) continue;
    const next: LineRun = { text };
    if (r.bold) next.bold = true;
    if (r.italic) next.italic = true;
    if (r.underline) next.underline = r.underline;
    if (r.strike) next.strike = r.strike;
    if (r.color) next.color = r.color;
    if (r.highlight) next.highlight = r.highlight;
    const prev = out[out.length - 1];
    if (
      prev &&
      !!prev.bold === !!next.bold &&
      !!prev.italic === !!next.italic &&
      prev.underline === next.underline &&
      prev.strike === next.strike &&
      prev.color === next.color &&
      prev.highlight === next.highlight
    ) {
      prev.text += next.text;
    } else out.push(next);
  }
  return out;
}

export interface SetLineTextArgs {
  slide: SlideId;
  /** A fala: só texto e ênfase. */
  runs: readonly LineRun[];
  /**
   * Ajuste MEDIDO pela interface (o "Reduzir o texto" por fala — FORMATO §5.3.2): por slide (a fala e, no NVL,
   * as seguintes da página, que mostram o texto acumulado); `null` = cabe sem ajuste (tira o gravado).
   */
  fits?: Readonly<Record<SlideId, LineFit | null>>;
}

/**
 * **Texto da fala** (Painel de Fala, Modo Roteiro): `line.runs` (e o `line.fit` medido) — a fala é do slide,
 * vale só nele, qualquer que seja o alcance. Coalescência pela interface (`line:<slide>`).
 */
export const setLineText = defineCommand<SetLineTextArgs>({
  id: 'speech.lineText',
  label: 'Editar fala',
  apply(draft, args) {
    requireLoaded(draft, args.slide);
    const line = lineOf(draft, args.slide);
    const runs = cleanLineRuns(args.runs);
    if (!jsonEq(snapValue(line.runs), runs)) line.runs = runs;
    for (const [id, fit] of Object.entries(args.fits ?? {}) as [SlideId, LineFit | null][]) {
      if (id === args.slide) writeFit(line, fit);
      else {
        const other = draft.slides[id] as Draft<Slide> | undefined;
        if (other?.line) writeFit(other.line as Draft<DialogueLine>, fit);
      }
    }
  },
});

export interface SetLineFitsArgs {
  fits: Readonly<Record<SlideId, LineFit | null>>;
  /**
   * Falas que passam a começar uma PÁGINA NOVA (`line.clear`, NVL/chat) — o colar numa cena NVL abre página nova onde a
   * página cheia encolheria o texto (`src/speech/fit.ts` `paginateLines`).
   */
  pages?: readonly SlideId[];
}

/**
 * O `line.fit` MEDIDO de várias falas (e as páginas novas do colar) — sempre DEPOIS do gesto que mudou o texto
 * mostrado (colar, trocar o falante, "???", página nova, lado), na MESMA entrada (`coalesceKey` do gesto).
 */
export const setLineFits = defineCommand<SetLineFitsArgs>({
  id: 'speech.lineFits',
  label: 'Ajustar o texto das falas',
  apply(draft, args) {
    for (const id of args.pages ?? []) {
      const line = (draft.slides[id] as Draft<Slide> | undefined)?.line as Draft<DialogueLine> | undefined;
      if (line && !line.clear) line.clear = true;
    }
    for (const [id, fit] of Object.entries(args.fits) as [SlideId, LineFit | null][]) {
      const s = draft.slides[id] as Draft<Slide> | undefined;
      if (s?.line) writeFit(s.line as Draft<DialogueLine>, fit);
    }
  },
});

export interface SetLineMetaArgs {
  /** Padrão: os selecionados (ou o ativo). */
  slides?: readonly SlideId[];
  /** Nome MOSTRADO ("???"); `null`/vazio = o nome do personagem. */
  name?: string | null;
  /** NVL/chat: a fala começa uma página nova. */
  clear?: boolean;
  /** Balão: para onde aponta; `null` = o padrão (o sprite de quem fala — `defaultAnchor`). */
  anchor?: ObjectId | null;
}

/** **Nome mostrado**, **página nova** e **âncora do balão** das falas — numa entrada. */
export const setLineMeta = defineCommand<SetLineMetaArgs>({
  id: 'speech.lineMeta',
  label: (a) =>
    a.name !== undefined ? 'Nome mostrado' : a.clear !== undefined ? 'Página nova' : 'Para onde o balão aponta',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const ids = targetSlides(args, ctx.selection);
    if (!ids.length) throw new CommandError('Selecione uma fala.');
    let applied = 0;
    for (const id of ids) {
      requireLoaded(draft, id);
      const s = draft.slides[id] as Draft<Slide> | undefined;
      if (!s?.line) continue;
      applied++;
      const line = s.line as Draft<DialogueLine>;
      if (args.name !== undefined) {
        const name = args.name?.trim() ?? '';
        if (!name) delete line.name;
        else if (line.name !== name) line.name = name;
      }
      if (args.clear !== undefined) {
        if (args.clear) line.clear = true;
        else delete line.clear;
      }
      if (args.anchor !== undefined) {
        const next = args.anchor ?? defaultAnchor(base, id, line.speaker);
        if (next === undefined) delete line.anchor;
        else {
          if (!stageHas(base, id, next)) throw new CommandError('Esse objeto não está no palco desta fala.');
          line.anchor = next;
        }
      }
    }
    if (!applied) throw new CommandError('Nenhum dos slides escolhidos tem fala com layout de jogo.');
  },
});

/** O objeto `id` está no PALCO do slide (herdado ou próprio — nunca do layout)? */
function stageHas(doc: EditorDoc, slide: SlideId, id: ObjectId): boolean {
  const r = resolvedOf(doc, slide);
  if (!r || r.layoutObjects.has(id)) return false;
  let found = false;
  forEachObject(r.slide.objects, (o) => {
    if (o.id === id) found = true;
  });
  return found;
}

/** Imagens de um personagem (ícone + sprites). */
function characterAssets(c: Character | undefined): Set<AssetId> {
  const out = new Set<AssetId>();
  if (c?.icon) out.add(c.icon);
  for (const a of Object.values(c?.sprites ?? {})) out.add(a as AssetId);
  return out;
}

/** Quantos slides para trás a âncora "do mesmo falante na sequência" é procurada. */
export const ANCHOR_LOOKBACK = 200;

/**
 * **Âncora padrão do balão** (PLANO_F5 V03): o sprite do falante no PALCO (imagem — ou forma com imagem — cuja
 * imagem é o ícone ou um sprite do personagem; o de cima, se houver mais); sem ele, a última âncora do mesmo
 * falante na sequência (que ainda está no palco desta fala). `undefined` = nada a apontar.
 */
export function defaultAnchor(
  doc: EditorDoc,
  slide: SlideId,
  speaker: CharacterId | null | undefined,
): ObjectId | undefined {
  if (!speaker) return undefined;
  const c = doc.project.characters.find((x) => x.id === speaker);
  const assets = characterAssets(c);
  const r = resolvedOf(doc, slide);
  if (!r) return undefined;
  let sprite: ObjectId | undefined;
  if (assets.size) {
    forEachObject(r.slide.objects, (o) => {
      if (r.layoutObjects.has(o.id)) return;
      const a =
        o.kind === 'image' ? o.image.asset : o.kind === 'shape' && o.fill.type === 'image' ? o.fill.image.asset : null;
      if (a && assets.has(a)) sprite = o.id;
    });
  }
  if (sprite) return sprite;
  const order = orderedSlideIds(doc.project);
  const at = order.indexOf(slide);
  for (let k = at - 1; k >= 0 && k >= at - ANCHOR_LOOKBACK; k--) {
    const l = doc.slides[order[k] as SlideId]?.line;
    if (l?.speaker === speaker && l.anchor && stageHas(doc, slide, l.anchor)) return l.anchor;
  }
  return undefined;
}

export interface SetLineSpeakerArgs {
  slides?: readonly SlideId[];
  /** `null` = narração. */
  character: CharacterId | null;
}

/**
 * **Falante** das falas pelo Painel de Fala, pelos Ctrl+1..9 e pelo Falante ▾: numa fala da F5 só `line.speaker`
 * (o `assignSpeaker` da V04: nome, cor e retrato pelo resolvedor), o lado volta ao do personagem (o lado
 * copiado da fala de cima era do falante antigo) e, num balão, a âncora vai para o sprite do novo falante — a
 * âncora padrão não custa ação. Fala v0: o Falante de sempre. UMA entrada.
 */
export const setLineSpeaker = defineCommand<SetLineSpeakerArgs>({
  id: 'speech.lineSpeaker',
  label: 'Falante',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const ids = targetSlides(args, ctx.selection);
    const before = new Map(ids.map((id) => [id, base.slides[id]?.line?.speaker] as const));
    assignSpeaker.apply(draft, { slides: ids, character: args.character }, ctx);
    for (const id of ids) {
      const s = draft.slides[id] as Draft<Slide> | undefined;
      const line = s?.line as Draft<DialogueLine> | undefined;
      if (!line || before.get(id) === line.speaker) continue;
      if (line.side !== undefined) delete line.side;
      if (resolvedOf(base, id)?.behavior === 'balloon') {
        const a = defaultAnchor(base, id, line.speaker);
        if (a !== undefined && line.anchor !== a) line.anchor = a;
      }
    }
  },
});

/** **Pôr uma fala neste slide** (um passo de encenação vira fala): `line` vazia com o falante de cima. */
export const addLineHere = defineCommand<{ slide: SlideId }>({
  id: 'speech.addLine',
  label: 'Escrever fala neste slide',
  apply(draft, args) {
    const base = baseDoc(draft);
    requireLoaded(draft, args.slide);
    const s = draft.slides[args.slide] as Draft<Slide>;
    if (s.line) throw new CommandError('Este slide já tem fala.');
    if (!lineLayoutOf(base, args.slide)) {
      throw new CommandError('Este slide não tem layout de jogo com lugar para a fala (Página Inicial › Layout ▾).');
    }
    s.line = { runs: [], ...speakerAbove(base, args.slide) };
    // o passo avançava sozinho ("após as animações"): com fala, ESPERA o toque (o Morph do passo fica — o movimento
    // e depois a fala); sem isto a fala passava sem o jogador ler (V08)
    if (s.advance.tapAnywhere !== true && s.advance.onClick !== true) {
      s.advance = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };
      s.kind = 'dialogue';
    }
  },
});

/** Falante (e nome/expressão/lado) da fala mais perto ACIMA na cadeia (um passo continua a conversa). */
function speakerAbove(doc: EditorDoc, slide: SlideId): Partial<DialogueLine> {
  let cur = doc.slides[slide]?.inherits?.from;
  for (let n = 0; cur && n <= INHERITANCE_MAX_DEPTH; n++) {
    const s = doc.slides[cur];
    if (!s) break;
    if (s.line) {
      const { speaker, name, expression, side } = s.line;
      return {
        ...(speaker !== undefined ? { speaker } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(expression !== undefined ? { expression } : {}),
        ...(side !== undefined ? { side } : {}),
      };
    }
    cur = s.inherits?.from;
  }
  return {};
}

/** Peças do kit da Fala v0 de um slide (as falas vinculadas irmãs têm os MESMOS IDs) — o colar passa pronto. */
export interface SpeechKit {
  /** Slide de onde ler os objetos (o de antes do colar). */
  readonly from: SlideId;
  readonly dialogue: readonly ObjectId[];
  readonly speaker: readonly ObjectId[];
  readonly advance: readonly ObjectId[];
  readonly icons: readonly ObjectId[];
}

export function speechKitOf(doc: EditorDoc, slide: SlideId): SpeechKit {
  const p = speechPartsOf(doc, slide);
  return { from: slide, dialogue: p.dialogue, speaker: p.speaker, advance: p.advance, icons: p.icons };
}

/** Corpo da caixa da Fala v0 com a fala (o estilo do texto antigo; a ênfase dos trechos por cima). */
export function bodyWithRuns(model: Readonly<TextBody>, runs: readonly LineRun[]): TextBody {
  const style = firstStyle(model) ?? FALLBACK_STYLE;
  const empty = emptiedBody(model);
  const p0 = empty.paragraphs[0] as Paragraph;
  const out = cleanLineRuns(runs).map((r) => {
    const s: RunStyle & { text: string } = { ...style, text: r.text };
    if (r.bold !== undefined) s.bold = r.bold;
    if (r.italic !== undefined) s.italic = r.italic;
    if (r.underline) s.underline = r.underline;
    if (r.strike) s.strike = r.strike;
    if (r.color) s.color = r.color;
    if (r.highlight) s.highlight = r.highlight;
    return s;
  });
  return { ...empty, paragraphs: [{ ...p0, runs: out }] };
}

/** Uma fala do colar (`src/script/plan.ts` `PastedLine`). */
export interface FillLine {
  readonly speaker: CharacterId | null;
  readonly name?: string;
  readonly expression?: string;
  readonly runs: readonly LineRun[];
}

export interface FillLineArgs {
  /** Padrão: o slide ativo (no lote do colar, a fala que o `newLine` do passo anterior criou). */
  slide?: SlideId;
  line: FillLine;
  /** Fala v0: as peças do kit (lidas do slide de antes do colar). */
  kit?: SpeechKit;
}

/**
 * **Preenche a fala** de um slide (cada passo do COLAR do Modo Roteiro, depois da Nova Fala): F5 → `line`
 * (trechos, falante, nome "???", expressão; o lado volta ao do personagem; no balão, a âncora padrão); Fala v0
 * → o texto da caixa (`overrides.text` "só nesta fala") e o Falante do kit (narração = etiqueta vazia).
 */
export const fillLine = defineCommand<FillLineArgs>({
  id: 'speech.fillLine',
  label: 'Colar fala',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const slide = args.slide ?? ctx.selection.slide;
    if (!slide) throw new CommandError('Selecione a fala.');
    requireLoaded(draft, slide);
    const l = args.line;
    const ch = l.speaker ? base.project.characters.find((c) => c.id === l.speaker) : undefined;
    if (l.speaker && !ch) throw new CommandError(`O personagem ${l.speaker} não existe.`);
    const s = draft.slides[slide] as Draft<Slide>;
    if (s.line) {
      const line = s.line as Draft<DialogueLine>;
      line.runs = cleanLineRuns(l.runs);
      if (l.speaker) line.speaker = l.speaker;
      else delete line.speaker;
      if (l.name) line.name = l.name;
      else delete line.name;
      if (l.expression) line.expression = l.expression;
      else delete line.expression;
      delete line.side;
      delete line.fit;
      if (resolvedOf(base, slide)?.behavior === 'balloon') {
        const a = defaultAnchor(base, slide, l.speaker);
        if (a !== undefined) line.anchor = a;
        else delete line.anchor;
      }
      return;
    }
    const kit = args.kit ?? speechKitOf(base, slide);
    const box = kit.dialogue[0];
    if (!box) throw new CommandError('Este slide não tem caixa de fala.');
    const model = readObject(base, kit.from, box);
    if (model?.kind !== 'shape' || !model.text) throw new CommandError('A caixa de fala não tem texto.');
    const target = readObject(base, slide, box) ?? model;
    patchText(draft, slide, target, bodyWithRuns(model.text as TextBody, l.runs));
    if (ch) applySpeakerFrom(draft, base, kit.from, slide, kit, ch);
    else {
      // narração na Fala v0: a etiqueta fica vazia (o Falante escreve o nome de novo)
      for (const id of kit.speaker) {
        const o = readObject(base, kit.from, id);
        if (o?.kind === 'shape' && o.text)
          patchText(draft, slide, readObject(base, slide, id) ?? o, emptiedBody(o.text as TextBody));
      }
    }
  },
});

/** O Falante da Fala v0 lendo os objetos de `from` e gravando em `slide` (a fala nova ainda não está em `base`). */
function applySpeakerFrom(
  draft: DraftDoc,
  base: EditorDoc,
  from: SlideId,
  slide: SlideId,
  kit: SpeechKit,
  ch: Character,
): void {
  const color = ch.color;
  const read = (id: ObjectId): ReadonlyObject | null => readObject(base, slide, id) ?? readObject(base, from, id);
  for (const id of kit.speaker) {
    const o = read(id);
    if (o?.kind !== 'shape' || !o.text) continue;
    const solid = o.fill.type === 'solid';
    const text = labelBody(o.text as TextBody, ch.name, color && !solid ? color : undefined);
    const extra: Record<string, unknown> = {};
    if (color && o.fill.type === 'solid' && tint(o.fill.color, color) !== o.fill.color) {
      extra['fill'] = { type: 'solid', color: tint(o.fill.color, color) };
    }
    patchText(draft, slide, o, text, extra);
  }
  if (color) {
    for (const id of kit.dialogue) {
      const o = read(id);
      if (o?.kind !== 'shape' || o.line?.fill.type !== 'solid') continue;
      const next = tint(o.line.fill.color, color);
      if (next !== o.line.fill.color) {
        patchObject(
          draft,
          slide,
          id,
          { line: { ...(o.line as unknown as Line), fill: { type: 'solid', color: next } } },
          'shape',
        );
      }
    }
    for (const id of kit.advance) {
      const o = read(id);
      if (o?.kind !== 'shape' || o.fill.type !== 'solid') continue;
      const next = tint(o.fill.color, color);
      if (next !== o.fill.color) patchObject(draft, slide, id, { fill: { type: 'solid', color: next } }, 'shape');
    }
  }
  for (const id of kit.icons) {
    const o = read(id);
    if (o?.kind !== 'image') continue;
    const patch: Record<string, unknown> = {};
    if (ch.icon) {
      if (o.image.asset !== ch.icon) {
        const { crop: _c, colorOps: _o, svg: _s, ...rest } = o.image;
        void _c;
        void _o;
        void _s;
        patch['image'] = { ...rest, asset: ch.icon };
      }
      if (o.hidden) patch['hidden'] = undefined;
    } else if (!o.hidden) patch['hidden'] = true;
    if (!Object.keys(patch).length) continue;
    if (!o.tags?.includes(SPEAKER_ICON_TAG)) patch['tags'] = [...(o.tags ?? []), SPEAKER_ICON_TAG];
    patchObject(draft, slide, id, patch as ObjectPatch<'image'>, 'image');
  }
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts): no slide-vitrine, a forma de texto do
// grupo girado e espelhado é a caixa de fala (`role: 'dialogue'`) e a imagem dele usa o ícone da Bia
// ---------------------------------------------------------------------------

const NEW_ICON = 'e5e5e5e5e5e5e5e5';

export const CONTRACT_SAMPLES: ContractSamples = {
  // Ana não tem ícone: o ícone (a imagem com o asset do ícone da Bia) fica oculto
  'speech.setSpeaker': (f) => [{ slides: [f.slide], character: 'ana' }],
  // a Nova Fala VINCULADA (o padrão desde a V03) grava campos da F5: conferida no contrato da V02 (`doc-link-contract`,
  // fixture `vn`); aqui a cópia da Fala v0, que continua valendo (`mode: 'copy'`)
  'speech.newLine': (f) => [{ after: f.slide, mode: 'copy' }],
  'speech.markRole': (f) => [
    { slide: f.slide, id: f.shape, role: 'speaker' },
    { slide: f.slide, id: f.shape, role: null },
  ],
  'speech.characterIcon': (f) => [
    { id: 'ana', icon: f.asset },
    {
      id: 'ana',
      icon: NEW_ICON,
      entry: {
        kind: 'image',
        mime: 'image/png',
        file: `assets/${NEW_ICON}.png`,
        bytes: 100,
        w: 10,
        h: 10,
        originalName: 'ana.png',
        origin: [{ file: 'ana.png' }],
      },
    },
    { id: 'bia', icon: null },
  ],
  // F5 (V03): o projeto sintético do contrato não tem `line` — conferidos em `speech-line.test.ts` (fixture `vn`)
  'speech.lineText': 'skip',
  'speech.lineFits': 'skip',
  'speech.lineMeta': 'skip',
  'speech.addLine': 'skip',
  // na Fala v0 o Falante e o colar valem (a caixa do slide-vitrine)
  'speech.lineSpeaker': (f) => [{ slides: [f.slide], character: 'ana' }],
  'speech.fillLine': (f) => [
    { slide: f.slide, line: { speaker: 'ana', runs: [{ text: 'Oi, ' }, { text: 'Bia', bold: true }] } },
  ],
};
