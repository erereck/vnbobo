/**
 * Comandos das FERRAMENTAS DE IMAGEM (dono: M1 — docs/PLANO_F7.md, docs/F7_DESENHO.md §14): uma imagem DERIVADA
 * (Remover Plano de Fundo, Cor Transparente com tolerância) entra como ASSET NOVO (PNG com alfa, por hash; os bytes
 * já no `PendingAssets`, como o "Alterar Imagem…") e o objeto passa a apontar para ela — UMA entrada de desfazer.
 * "Restaurar Imagem Original" volta ao asset de origem.
 *
 * **De onde veio** (contorno do `AssetEntry.derivedFrom` proposto ao formato — PLANO_F7 §7): a entrada do asset
 * derivado leva uma ORIGEM `{ file: <nome da original>, part: "novelo-derived:<op>:<asset de origem>[:svg:<id>]
 * [:clr:<de>-<para>[.<de>-<para>…]]" }`. Viaja com o `project.json` (sobrevive a Salvar/reabrir e a outro PC), é
 * válida no formato de hoje (`part` é texto livre) e não vai para o site publicado (o build tira `origin`). Desde a W15
 * (G13) o formato tem `AssetEntry.derivedFrom` e a leitura (`derivationOf`) olha os dois: a origem-contorno (que
 * guarda também `svg` e as cores assadas) e, sem ela, o campo (`removeBackground`/`transparentColor`). Uma TROCA de
 * arte (`op: 'replace'`, "Trocar por versões melhores…" mantendo as antigas) NÃO é derivação para o Redefinir nem
 * para o Restaurar: a imagem nova é a arte escolhida, não uma edição da antiga (decisão da W15 — pedido 2 da T1).
 *
 * - O corte, a transparência e as operações de cor da imagem FICAM (o PNG novo tem o mesmo tamanho em pixels da
 *   original: o corte continua certo; as cores são assadas no build por cima dele). A versão vetorial (`svg`) SAI —
 *   ela seria desenhada no lugar do PNG sem o fundo tirado — e volta no Restaurar.
 * - **"Definir Cor Transparente" exata ASSADA** (`clrChange` para alfa 0 no COMEÇO da lista de cores — nos jogos,
 *   131 objetos, sempre a única operação): o motor parte dos pixels COM ela aplicada (com a tolerância do formato da
 *   ORIGINAL — JPEG 15, PNG 1 —, a mesma do build), então o PNG derivado já a contém; ela sai do `ImageRef` e fica
 *   gravada na origem (`:clr:`). O Restaurar a devolve na frente da lista: a original volta igual. Sem isso, a cor
 *   que era transparente voltava OPACA na Cor Transparente noutra cor (o motor parte dos pixels originais), e o PNG
 *   derivado de um JPEG passava a ter a tolerância de PNG.
 * - `everywhere`: as OUTRAS imagens do projeto com o mesmo asset de origem E as mesmas cores assadas também trocam
 *   (o mesmo sprite em 50 falas) — só com o projeto inteiro carregado.
 * - Num projeto "em migração" o asset novo é mudança ESTRUTURAL (EDITOR §8.4, `io/migration.ts`): o Salvar pede
 *   **Concluir migração** — a janela da ferramenta avisa ANTES de aplicar.
 *
 * PURO (`src/doc/`).
 */
import type { Draft } from 'immer';
import type { AssetEntry, AssetId, AssetOrigin, ColorOp, ImageRef, ObjectId, SlideId } from '@vnbobo/format';
import { isAssetId } from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, type ContractSamples } from '../command.ts';
import { isFullyLoaded, type EditorDoc } from '../model.ts';
import { patchObject, requireObject, walkObjects, type ReadonlyObject } from '../slide-view.ts';
import { ensureAsset } from './assets.ts';

type DraftDoc = Draft<EditorDoc>;

export type DerivedOp = 'removeBackground' | 'transparentColor';

export const DERIVED_OPS: readonly DerivedOp[] = ['removeBackground', 'transparentColor'];

/** Prefixo da origem que marca um asset derivado. */
export const DERIVED_PART_PREFIX = 'novelo-derived:';

/** "Definir Cor Transparente" exata: `clrChange` para uma cor com alfa 0. */
export type TransparentClrChange = Extract<ColorOp, { op: 'clrChange' }>;

export interface Derivation {
  readonly op: DerivedOp;
  /** O asset de onde a imagem saiu (o "original" do Restaurar). */
  readonly source: AssetId;
  /** A versão vetorial que a original tinha (volta no Restaurar). */
  readonly svg?: AssetId;
  /**
   * As "Definir Cor Transparente" exatas ASSADAS no PNG derivado (saíram do `ImageRef`; voltam na frente da lista no
   * Restaurar). Ausente = nenhuma.
   */
  readonly baked?: readonly TransparentClrChange[];
}

/** Nome de arquivo sem os caracteres que o formato recusa em `origin.file` (`\` e `:`). */
function safeFileName(name: string): string {
  const clean = name.replace(/[\\:]/g, '_').trim();
  return clean || 'imagem';
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

/** "Definir Cor Transparente" exata (`clrChange` para alfa 0)? */
export function isTransparentClrChange(op: ColorOp): op is TransparentClrChange {
  return op.op === 'clrChange' && /^#[0-9a-fA-F]{6}00$/.test(op.to) && HEX_COLOR.test(op.from);
}

/** `:clr:` da origem — cada operação como `<de>-<para>` em hex SEM o `#` (a caixa das letras é mantida). */
function encodeBaked(ops: readonly TransparentClrChange[]): string {
  return ops.map((o) => `${o.from.slice(1)}-${o.to.slice(1)}`).join('.');
}

function decodeBaked(text: string): TransparentClrChange[] | null {
  const out: TransparentClrChange[] = [];
  for (const pair of text.split('.')) {
    const m = /^([0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?)-([0-9a-fA-F]{6}00)$/.exec(pair);
    if (!m) return null;
    out.push({ op: 'clrChange', from: `#${m[1] as string}`, to: `#${m[2] as string}` });
  }
  return out.length ? out : null;
}

/** A origem que marca a derivação (contorno do `derivedFrom`). */
export function derivationOrigin(d: Derivation, originalName: string): AssetOrigin {
  const svg = d.svg ? `:svg:${d.svg}` : '';
  const clr = d.baked?.length ? `:clr:${encodeBaked(d.baked)}` : '';
  return { file: safeFileName(originalName), part: `${DERIVED_PART_PREFIX}${d.op}:${d.source}${svg}${clr}` };
}

/** De onde um asset derivado veio (`null` = não é derivado). */
export function derivationOf(
  entry: Partial<Pick<AssetEntry, 'origin' | 'derivedFrom'>> | undefined | null,
): Derivation | null {
  for (const o of entry?.origin ?? []) {
    const part = o.part;
    if (!part?.startsWith(DERIVED_PART_PREFIX)) continue;
    const [op, source, ...rest] = part.slice(DERIVED_PART_PREFIX.length).split(':');
    if (!DERIVED_OPS.includes(op as DerivedOp) || !source || !isAssetId(source)) continue;
    let svg: AssetId | undefined;
    let baked: TransparentClrChange[] | undefined;
    // pares `<marca>:<valor>`; marca desconhecida ou valor estragado = ignorado (nunca inventa cor assada)
    for (let i = 0; i + 1 < rest.length; i += 2) {
      const tag = rest[i];
      const value = rest[i + 1] as string;
      if (tag === 'svg' && isAssetId(value)) svg = value;
      else if (tag === 'clr') baked = decodeBaked(value) ?? undefined;
    }
    return { op: op as DerivedOp, source, ...(svg ? { svg } : {}), ...(baked ? { baked } : {}) };
  }
  // sem a origem-contorno: o campo do formato (W15) — só as derivações das ferramentas de imagem, não a troca de arte
  const f = entry?.derivedFrom;
  if (f && DERIVED_OPS.includes(f.op as DerivedOp) && isAssetId(f.asset))
    return { op: f.op as DerivedOp, source: f.asset };
  return null;
}

/** Nome da imagem derivada ("foto (sem fundo).png"). */
export function derivedName(originalName: string, op: DerivedOp): string {
  const base = originalName.replace(/\.[a-z0-9]{1,8}$/i, '') || 'imagem';
  return `${base} (${op === 'removeBackground' ? 'sem fundo' : 'cor transparente'}).png`;
}

/**
 * As operações de cor RELATIVAS À IMAGEM ORIGINAL: as que uma derivação assou (voltam na frente) + as do `ImageRef`.
 * Numa imagem que não é derivada, as do próprio `ImageRef`.
 */
export function originalColorOps(ref: Pick<ImageRef, 'colorOps'>, d: Derivation | null): ColorOp[] {
  return [...(d?.baked ?? []), ...(ref.colorOps ?? [])];
}

/** As "Definir Cor Transparente" exatas do COMEÇO da lista (as que a imagem derivada leva assadas). */
export function leadingTransparentOps(ops: readonly ColorOp[]): TransparentClrChange[] {
  const out: TransparentClrChange[] = [];
  for (const op of ops) {
    if (!isTransparentClrChange(op)) break;
    out.push({ ...op });
  }
  return out;
}

const sameOp = (a: ColorOp, b: ColorOp): boolean => JSON.stringify(a) === JSON.stringify(b);

/** `ops` começa com `prefix` (mesmas operações, mesma ordem)? */
function startsWithOps(ops: readonly ColorOp[], prefix: readonly ColorOp[]): boolean {
  return prefix.length <= ops.length && prefix.every((p, i) => sameOp(p, ops[i] as ColorOp));
}

/** O `ImageRef` de um objeto `image` (`null` = não é imagem / não achou). */
function imageRefOf(doc: EditorDoc | DraftDoc, slide: SlideId, id: ObjectId): ImageRef | null {
  let ref: ImageRef | null = null;
  walkObjects(doc, slide, (o) => {
    if (o.id === id && o.kind === 'image') ref = o.image as ImageRef;
  });
  return ref;
}

/**
 * As cores que a ferramenta ASSA no PNG derivado deste objeto: as "Definir Cor Transparente" exatas do começo da lista
 * relativa à ORIGINAL (`originalColorOps`). A janela as manda ao motor (`open`) e grava na origem (`derivationOrigin`).
 */
export function opsToBake(doc: EditorDoc, slide: SlideId, id: ObjectId): TransparentClrChange[] {
  const ref = imageRefOf(doc, slide, id);
  if (!ref) return [];
  return leadingTransparentOps(originalColorOps(ref, derivationOf(doc.project.assets[ref.asset])));
}

/** As imagens (objetos `image`) que usam `asset` nos slides carregados — uma por ID (a herdada, na 1ª vez). */
function imagesUsing(draft: EditorDoc | DraftDoc, asset: AssetId): { slide: SlideId; id: ObjectId; ref: ImageRef }[] {
  const out: { slide: SlideId; id: ObjectId; ref: ImageRef }[] = [];
  const seen = new Set<ObjectId>();
  for (const slide of Object.keys(draft.slides)) {
    walkObjects(draft, slide, (o: ReadonlyObject) => {
      if (o.kind !== 'image' || o.image.asset !== asset || seen.has(o.id)) return;
      seen.add(o.id);
      out.push({ slide, id: o.id, ref: o.image as ImageRef });
    });
  }
  return out;
}

/**
 * Quantas OUTRAS imagens a ferramenta pode trocar junto ("aplicar também às outras N imagens iguais"): o mesmo asset
 * E as mesmas cores assadas no começo (a imagem nova as leva no PNG — numa imagem sem elas, apareceriam do nada).
 */
export function otherUses(doc: EditorDoc, slide: SlideId, objectId: ObjectId): { images: number; slides: number } {
  const ref = imageRefOf(doc, slide, objectId);
  if (!ref) return { images: 0, slides: 0 };
  const d = derivationOf(doc.project.assets[ref.asset]);
  const baked = leadingTransparentOps(originalColorOps(ref, d));
  let images = 0;
  const slides = new Set<SlideId>();
  for (const t of imagesUsing(doc, ref.asset)) {
    if (t.id === objectId || !startsWithOps(originalColorOps(t.ref, d), baked)) continue;
    images++;
    slides.add(t.slide);
  }
  return { images, slides: slides.size };
}

function retarget(draft: DraftDoc, slide: SlideId, id: ObjectId, make: (ref: ImageRef) => ImageRef): void {
  const o = requireObject(draft, slide, id);
  if (o.kind !== 'image') throw new CommandError('Selecione uma imagem.');
  patchObject(draft, slide, id, { image: make(o.image as ImageRef) }, 'image');
}

/** `ImageRef` com a lista de cores trocada (sem a chave quando fica vazia). */
function withColorOps(ref: ImageRef, ops: readonly ColorOp[]): ImageRef {
  const { colorOps: _old, ...rest } = ref;
  return ops.length ? { ...rest, colorOps: ops.map((o) => ({ ...o })) } : rest;
}

// ---------------------------------------------------------------------------
// Imagem derivada (Remover Plano de Fundo, Cor Transparente)
// ---------------------------------------------------------------------------

export interface DeriveImageArgs {
  slide: SlideId;
  /** A imagem (objeto `image`) que vira a derivada. */
  id: ObjectId;
  /** O asset NOVO (PNG com alfa) e a entrada dele (com a origem de `derivationOrigin`). */
  asset: AssetId;
  entry: AssetEntry;
  /** Também as outras imagens do projeto com o mesmo asset de origem (e as mesmas cores assadas). */
  everywhere?: boolean;
}

export const deriveImage = defineCommand<DeriveImageArgs>({
  id: 'picture.derive',
  label: (a) => (derivationOf(a.entry)?.op === 'transparentColor' ? 'Cor Transparente' : 'Remover Plano de Fundo'),
  apply(draft, args) {
    const d = derivationOf(args.entry);
    if (!d) throw new CommandError('A imagem nova não diz de onde veio.');
    if (args.entry.kind !== 'image') throw new CommandError('A imagem nova não é uma imagem.');
    if (d.source === args.asset) throw new CommandError('A imagem nova é igual à original: nada mudou.');
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'image') throw new CommandError('Selecione uma imagem.');
    // a imagem do objeto é a original — ou uma derivada DELA (refazer o fundo parte da original)
    const current = o.image.asset;
    const from = current === d.source ? null : derivationOf(draft.project.assets[current]);
    if (current !== d.source && from?.source !== d.source) {
      throw new CommandError('A imagem mudou enquanto a ferramenta estava aberta. Abra a ferramenta de novo.');
    }
    // as cores assadas no PNG novo saem da lista (contadas a partir da ORIGINAL); têm de ser as do começo dela
    const baked = d.baked ?? [];
    const relative = (ref: ImageRef): ColorOp[] => originalColorOps(ref, from);
    if (!startsWithOps(relative(o.image as ImageRef), baked)) {
      throw new CommandError(
        'As cores da imagem mudaram enquanto a ferramenta estava aberta. Abra a ferramenta de novo.',
      );
    }
    if (args.everywhere && !isFullyLoaded(baseDoc(draft))) {
      throw new CommandError('Espere o projeto terminar de carregar para aplicar em todas as imagens iguais.');
    }
    ensureAsset(draft, args.asset, args.entry);
    const make = (ref: ImageRef): ImageRef => {
      const { svg: _svg, ...rest } = ref;
      return withColorOps({ ...rest, asset: args.asset }, relative(ref).slice(baked.length));
    };
    retarget(draft, args.slide, args.id, make);
    if (args.everywhere) {
      // as outras com a MESMA imagem que este objeto mostrava (a original, ou a derivada anterior dela) e as mesmas
      // cores assadas no começo — numa sem elas, o PNG novo traria uma transparência que ela não tinha
      for (const t of imagesUsing(draft, current)) {
        if (t.id !== args.id && startsWithOps(relative(t.ref), baked)) retarget(draft, t.slide, t.id, make);
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Restaurar Imagem Original
// ---------------------------------------------------------------------------

export interface RestoreOriginalArgs {
  slide: SlideId;
  id: ObjectId;
  /** Também as outras imagens do projeto com a mesma imagem derivada. */
  everywhere?: boolean;
}

/** A derivação da imagem de um objeto (`null` = não é imagem derivada). */
export function objectDerivation(doc: EditorDoc | DraftDoc, slide: SlideId, id: ObjectId): Derivation | null {
  const ref = imageRefOf(doc, slide, id);
  return ref ? derivationOf(doc.project.assets[ref.asset]) : null;
}

export const restoreOriginalImage = defineCommand<RestoreOriginalArgs>({
  id: 'picture.restoreOriginal',
  label: 'Restaurar Imagem Original',
  apply(draft, args) {
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'image') throw new CommandError('Selecione uma imagem.');
    const derived = o.image.asset;
    const d = derivationOf(draft.project.assets[derived]);
    if (!d) throw new CommandError('Esta imagem não saiu do Remover Plano de Fundo nem da Cor Transparente.');
    if (!draft.project.assets[d.source]) {
      throw new CommandError('A imagem original não está mais no projeto (saiu com "Limpar mídia não usada").');
    }
    if (args.everywhere && !isFullyLoaded(baseDoc(draft))) {
      throw new CommandError('Espere o projeto terminar de carregar para restaurar todas as imagens iguais.');
    }
    const svg = d.svg && draft.project.assets[d.svg] ? d.svg : undefined;
    // as "Definir Cor Transparente" assadas no PNG derivado voltam na frente da lista
    const make = (ref: ImageRef): ImageRef =>
      withColorOps({ ...ref, asset: d.source, ...(svg ? { svg } : {}) }, originalColorOps(ref, d));
    retarget(draft, args.slide, args.id, make);
    if (args.everywhere) {
      for (const t of imagesUsing(draft, derived)) if (t.id !== args.id) retarget(draft, t.slide, t.id, make);
    }
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

/** Asset derivado de exemplo (sintético) para as amostras e os testes. */
export function sampleDerivedEntry(
  source: AssetId,
  id: AssetId,
  op: DerivedOp = 'removeBackground',
  baked: readonly TransparentClrChange[] = [],
): AssetEntry {
  return {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: 1234,
    w: 64,
    h: 32,
    hasAlpha: true,
    originalName: derivedName('foto.png', op),
    origin: [derivationOrigin({ op, source, ...(baked.length ? { baked } : {}) }, 'foto.png')],
  };
}

const SAMPLE_DERIVED = 'd4d4d4d4d4d4d4d4';

export const CONTRACT_SAMPLES: ContractSamples = {
  'picture.derive': (f) => [
    { slide: f.slide, id: f.image, asset: SAMPLE_DERIVED, entry: sampleDerivedEntry(f.asset, SAMPLE_DERIVED) },
    {
      slide: f.slide,
      id: f.image,
      asset: SAMPLE_DERIVED,
      entry: sampleDerivedEntry(f.asset, SAMPLE_DERIVED, 'transparentColor'),
      everywhere: true,
    },
  ],
  // precisa de uma imagem JÁ derivada (o projeto sintético não tem): test/image-tools-commands.test.ts
  'picture.restoreOriginal': 'skip',
};
