/**
 * V07a — COMPACTAÇÃO OPCIONAL DOS IMPORTADOS, a parte PURA: DETECÇÃO e PROPOSTA (docs/PLANO_F5.md,
 * V07a; FORMATO §5.3). Nada aqui grava: quem aplica (uma entrada de desfazer por seção, confirmação dos
 * layouts e personagens, "Concluir migração") é a V07 (`doc/commands/compact.ts`, onda 2).
 *
 * Para cada seção, acha as SEQUÊNCIAS de slides de fala consecutivos com o MESMO palco (os objetos fora
 * do kit de fala — caixa, nome, ▶, ícone —, achado pelo `role` marcado pela I01 ou pelo "semelhante" do
 * E06: `speechPartsOf`) e propõe para cada slide o slide CRU vinculado: a base (`inherits.from`, a 1ª fala
 * da sequência — falas ADV irmãs, 1 salto), `overrides` (só chaves de `OVERRIDABLE_KEYS` cujo valor
 * difere), `removed`, os objetos próprios, a FALA extraída da caixa (`line.runs`; formatação que
 * `LineRun` não representa deixa a caixa como OBJETO — nada se perde), o falante (nome da etiqueta →
 * personagem, cor da etiqueta → `Character.color`, imagem do ícone → retrato) e o LAYOUT do kit
 * (`LayoutDef`: vagas por papel, tinta da cor do falante, máquina de escrever tirada da timeline, o sinal
 * que entra no fim do texto — o "Z" — como entrada `after: 'text'`, o ícone como vaga de retrato quando
 * ≥ 90 % deles são a imagem exata).
 *
 * A V07 aplica uma entrada de desfazer por seção: `sliceProposal` dá a parte de uma seção sobre o projeto
 * de agora (com os layouts, personagens e `redirects` que ela usa), `applyProposal` o documento depois.
 *
 * COMPACTAR DE NOVO (seção a seção — o padrão da janela —, ou uma seção e depois o capítulo) REAPROVEITA o que o
 * projeto já tem: um layout que cobre o kit das falas (`adoptLayout`, `coversKit`: a mesma caixa fica num layout
 * só), o personagem que as falas gravadas já usam para a etiqueta e a cor (`charactersInUse`: a variante "Nome (2)"
 * da vez anterior, também renomeada), o retrato que um personagem que já existe ainda não tinha (só quando nenhuma
 * fala que já existe muda: `unsafeEnrichments`); nomes de layout e de variante nunca se repetem no projeto.
 *
 * Regras:
 * - **Regra do MUNDO** (compactar FUNDE objetos que eram distintos por slide num ID herdado ou do layout,
 *   e o estado do mundo é por ID): nunca entra numa fusão — de NENHUM dos dois lados — um objeto alcançado
 *   pelo mundo (ação de mundo por ID ou identidade, `visible()`/`textOf()`: `collectWorldTargets` em TODO
 *   o projeto e nos layouts, com a linhagem `aliases`), citado de OUTRO slide (`forEachReference`), por
 *   `redirects`, `saveFixups` ou parâmetros de módulo, nem mídia ou controle: ele fica PRÓPRIO no slide.
 *   Os fundidos voltam em `merged` (ID antigo → o da base ou do layout) e, com `redirects: 'merged'`, em
 *   `redirects` (para `redirects.objects`; o padrão é `none`: ver `CompactDetectOptions.redirects`); as
 *   referências locais que restam (timeline, escolhas, zona de toque, `build`, ações dos próprios objetos)
 *   acompanham (`remapIds`).
 * - **Sanidade**: cada slide proposto é RESOLVIDO pelo resolvedor do formato e comparado com o original
 *   (`compareWithOriginal`), e o Morph com os vizinhos na ordem do CAPÍTULO (atravessa seções, como a
 *   navegação sequencial) casa os mesmos objetos — com a visibilidade que o RUNTIME usa no Morph
 *   (`morphVisibility`); diferença = a proposta RECUA (desfunde o objeto, deixa a
 *   caixa como objeto ou deixa o slide como está) e o motivo vai para o relatório. Nenhuma proposta
 *   devolvida muda o palco de um slide. A V07 confere de novo, de forma INDEPENDENTE, antes de aplicar:
 *   `verifyProposal` (palco e Morph, com um resolvedor novo) e `verifyProposalWorld` (com um MUNDO
 *   SORTEADO: visibilidade, texto, pose e imagem efetivos de cada objeto = os do original, também com o
 *   mundo de um save antigo passado pelos `redirects`).
 * - PURO (`src/compact`): sem DOM, sem Node; lê o documento do editor e devolve dados. Pode ler os
 *   campos crus da F5 (como `src/doc` e `src/link`: teste de contrato da V02).
 */
import {
  buildDependentsIndex,
  collectLayoutWorldTargets,
  collectWorldTargets,
  createSlideResolver,
  effectiveOverrideOf,
  forEachAction,
  forEachLayoutAction,
  FORMAT_ID,
  forEachObject,
  forEachReference,
  hasF5Fields,
  isObjectId,
  iterationUnits,
  layoutObjectId,
  OVERRIDABLE_KEYS,
  overrideApplies,
  parseObjectId,
  remapIds,
  serializeDocument,
  slugify,
  uniqueSlug,
  worldBounds,
  type Action,
  type AssetId,
  type Behavior,
  type ChapterId,
  type Character,
  type CharacterId,
  type Color,
  type DialogueLine,
  type Effect,
  type EffectGroup,
  type Fill,
  type LayoutDef,
  type LayoutEffect,
  type LayoutEntrance,
  type LayoutId,
  type LayoutSlot,
  type LineFit,
  type LineRun,
  type ObjectId,
  type ObjectOverride,
  type Paragraph,
  type Placement,
  type Project,
  type Rect,
  type ResolveContext,
  type Run,
  type RunStyle,
  type SceneObject,
  type SectionFile,
  type SectionId,
  type ShapeObject,
  type Slide,
  type SlideId,
  type SlideResolver,
  type TextBody,
  type Timeline,
  type WorldOverride,
  type WorldState,
} from '@vnbobo/format';
import { createRng, effectNaturalDuration, planMorph } from '@vnbobo/runtime/core';
import { freeze } from 'immer';
import { speechPartsOf } from '../doc/commands/speech.ts';
import { deepEqual, normalizeParagraphRuns, styleOnly } from '../doc/commands/text.ts';
import { findSection, isFullyLoaded, placeOf, type EditorDoc } from '../doc/model.ts';
import { isAutoName } from '../doc/similar.ts';
import { rawSlide } from '../doc/slide-view.ts';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Fração mínima do palco (fora do kit) herdada da base para um slide ENTRAR na sequência (padrão). */
export const COMPACT_MIN_SHARED = 0.6;
/** Um layout só é proposto para uma caixa usada em pelo menos tantas falas (as outras ficam como objeto). */
export const COMPACT_MIN_LAYOUT_LINES = 3;
/** Caixas de fala a até tantos pt uma da outra (x, y, largura) vão para o MESMO layout (com sobrescrita). */
export const COMPACT_POSITION_TOLERANCE_PT = 12;
/** Folga (pt) somada às bordas na regra "a ordem de desenho só importa onde há sobreposição". */
export const COMPACT_OVERLAP_MARGIN_PT = 2;
/** Uma DECORAÇÃO do kit (a caixa atrás do texto) cobre pelo menos esta fração da caixa de fala. */
const DECORATION_COVER = 0.8;
/** Área máxima (fração do palco) de uma decoração do kit. */
const DECORATION_MAX_AREA = 0.5;
/** Área máxima (fração do palco) de um ícone/retrato do kit. */
const ICON_MAX_AREA = 0.1;
/** Fração mínima das falas de um layout em que a cor da propriedade = a do falante para ela virar TINTA. */
const TINT_AGREEMENT = 0.9;
/**
 * Fração mínima dos ícones do kit que a vaga de retrato REPRODUZ (o mesmo quadro do retrato modelo, sem recorte
 * nem versão vetorial — `portraitAsset`) para o ícone virar VAGA DE RETRATO; os outros (recortados, com outro
 * quadro) ficam no palco do slide.
 */
const PORTRAIT_AGREEMENT = 0.9;
/** Fração mínima das falas de um layout com o MESMO sinal de fim do texto para ele virar entrada do layout. */
const CUE_AGREEMENT = 0.5;
/** Recuos por modo (desfundir os objetos que o resolvido não reproduz) antes de desistir do modo. */
const MAX_ATTEMPTS = 8;
/** Texto modelo das vagas (o que o Slide Mestre mostra). */
const SAMPLE_LINE = 'Texto da fala';
const SAMPLE_NAME = 'Nome';

const NO_FILL: Fill = { type: 'none' };
const EMPHASIS = ['bold', 'italic', 'underline', 'strike', 'color', 'highlight'] as const;
type EmphasisKey = (typeof EMPHASIS)[number];
type OverrideKey = (typeof OVERRIDABLE_KEYS)[number];

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

export interface CompactSectionRef {
  readonly chapter: ChapterId;
  readonly section: SectionId;
}

export interface CompactDetectOptions {
  /** Seções a analisar, na ordem (ausente = todas as do projeto). */
  sections?: readonly CompactSectionRef[];
  /** Fração mínima do palco herdada da base para o slide entrar na sequência (0..1). Padrão `COMPACT_MIN_SHARED`. */
  minShared?: number;
  /**
   * O que entra em `project.redirects.objects`. `none` (PADRÃO): nada — um save só guarda estado de objeto em
   * `world.objects`, escrito por ação de mundo (`writeWorld`), e pela regra do mundo nenhum fundido é alvo do
   * mundo: nenhum save do conteúdo de agora tem estado num fundido, o mapa não teria o que levar. `merged` = todos
   * os fundidos, ID antigo → o da base/layout (o texto do PLANO_F5 V07a): custa bytes no `project.json` que o
   * player baixa e lê ao abrir (SUB inteiro compactado: 575 K sem o mapa × 1.327 K com ele, gzip 54 × 123 K,
   * 19.996 entradas, `JSON.parse` 2,9 × 13,4 ms no desktop) e só faria diferença num estado
   * VELHO (de uma versão do conteúdo em que o fundido ainda era alvo do mundo) — que ele ESPALHARIA para o objeto
   * da base/layout em TODAS as irmãs (`restoreSave` junta as chaves redirecionadas no destino), enquanto sem o
   * mapa esse estado velho é descartado (o objeto não existe mais). Desvio registrado no CONTRACT.
   */
  redirects?: 'merged' | 'none';
}

/**
 * Onde a fala fica no slide compactado: no LAYOUT (`line`), na caixa como OBJETO (Fala v0 sobre o
 * vinculado), ou `step` — slide SEM caixa de fala (passo de encenação: herda o palco; as vagas somem).
 */
export type CompactMode = 'layout' | 'objects' | 'step';

/** Proposta para UM slide (só os que mudam). */
export interface SlideCompaction {
  readonly id: SlideId;
  readonly chapter: ChapterId;
  readonly section: SectionId;
  /** Índice em `CompactionProposal.sequences`. */
  readonly sequence: number;
  /** `base` = 1º slide da sequência (sem herança); `dependent` = herda da base. */
  readonly role: 'base' | 'dependent';
  readonly base?: SlideId;
  readonly mode: CompactMode;
  /** Layout efetivo do slide (modo `layout`). */
  readonly layout?: LayoutId;
  readonly speaker?: CharacterId;
  /** O slide CRU proposto (pronto para gravar). */
  readonly slide: Slide;
  /** IDs antigos → novos dos objetos FUNDIDOS (na base ou no layout). Os próprios mantêm o ID. */
  readonly merged: Readonly<Record<ObjectId, ObjectId>>;
  readonly counts: {
    /** Objetos de topo herdados da base. */
    readonly inherited: number;
    /** Objetos de topo próprios (ficaram no slide). */
    readonly own: number;
    /** Objetos com sobrescrita. */
    readonly overrides: number;
    /** Objetos da base removidos. */
    readonly removed: number;
    /** Objetos de topo que ficaram próprios pela REGRA DO MUNDO (alcançados pelo mundo ou citados de fora). */
    readonly protected: number;
  };
  /** Bytes do slide no JSON canônico, antes e depois. */
  readonly bytes: { readonly before: number; readonly after: number };
  /** O que a fusão troca sem mudar o palco (`lostMetadata`): para o relatório e a confirmação. */
  readonly lost: LostMetadata;
  /** Por que a caixa ficou como objeto (modo `objects`); vazio no modo `layout`. */
  readonly notes: readonly string[];
}

/**
 * METADADOS que a fusão troca pelos do objeto que fica (da base ou do layout) — as tolerâncias 2 e 4 de
 * `compareWithOriginal`: o palco é o mesmo, mas isto se perde (contado por objeto fundido, filhos inclusive).
 */
export interface LostMetadata {
  /**
   * Texto alternativo (o render o usa como `aria-label`) que ficou diferente: o do objeto fundido some e vale o
   * do objeto que fica (num objeto de LAYOUT, o do modelo; a vaga de retrato fica SEM — o nome do arquivo do
   * ícone do modelo seria de todos).
   */
  readonly alt: number;
  /** Nome no Painel de Seleção (o da base/do modelo; só nomes AUTOMÁTICOS diferentes num objeto do palco). */
  readonly name: number;
  /**
   * Origem da importação (`origin`: o `shapeId` e o nome do PowerPoint) — o rastro que a camada estrutural da
   * fidelidade usa para casar com o XML do slide: num projeto compactado ela não serve (pedido no CONTRACT).
   */
  readonly origin: number;
}

/** Quantos objetos fundidos trocam texto alternativo, nome ou origem (`LostMetadata`). */
function lostMetadata(raw: Slide, resolved: Slide, merged: ReadonlyMap<ObjectId, ObjectId>): LostMetadata {
  const now = new Map<ObjectId, SceneObject>();
  forEachObject(resolved.objects, (o) => now.set(o.id, o));
  const out = { alt: 0, name: 0, origin: 0 };
  forEachObject(raw.objects, (o) => {
    const to = merged.get(o.id);
    const n = to === undefined ? undefined : now.get(to);
    if (!n) return;
    if (o.alt !== undefined && o.alt !== n.alt) out.alt++;
    if (o.name !== n.name) out.name++;
    if (!deepEqual(o.origin, n.origin)) out.origin++;
  });
  return out;
}

export interface CompactSequence {
  readonly chapter: ChapterId;
  readonly section: SectionId;
  readonly base: SlideId;
  /** A base e os dependentes, na ordem da faixa. */
  readonly slides: readonly SlideId[];
}

export type LeftOutCode =
  /** Já tem campos da F5 ou é base de um vinculado: a compactação não mexe. */
  | 'alreadyLinked'
  /** Sozinho, sem layout possível (a caixa fica como está): o motivo vem no `detail`. */
  | 'notCompacted';

export interface LeftOut {
  readonly slide: SlideId;
  readonly code: LeftOutCode;
  /** pt-BR, para o relatório. */
  readonly detail: string;
}

export interface SectionCompactionReport {
  readonly chapter: ChapterId;
  readonly section: SectionId;
  readonly slides: number;
  /** Slides com caixa de fala. */
  readonly speech: number;
  /** Falas que mudam: dependentes + bases/sozinhas cuja caixa virou o layout. */
  readonly compacted: number;
  /** Slides SEM caixa de fala que viram passos vinculados (herdam o palco). */
  readonly steps: number;
  /** Falas que viram dependentes (herdam o palco). */
  readonly dependents: number;
  /** Bases (com dependentes) cuja caixa virou o layout. */
  readonly layoutBases: number;
  /** Falas sozinhas (sem sequência) cuja caixa virou o layout. */
  readonly layoutSingles: number;
  /** Bases que ficam como estão (a caixa não vira layout) mas recebem dependentes. */
  readonly unchangedBases: number;
  /** Falas em que a caixa ficou como objeto (modo `objects`). */
  readonly objectMode: number;
  readonly sequences: number;
  readonly leftOut: readonly LeftOut[];
  /** Objetos de topo que ficaram próprios pela regra do mundo, nos slides compactados. */
  readonly protected: number;
  /** A soma do `lost` dos slides compactados (o que se perde sem mudar o palco). */
  readonly lost: LostMetadata;
  /** Bytes da seção (JSON canônico), antes e depois. */
  readonly bytes: { readonly before: number; readonly after: number };
}

export interface LayoutProposal {
  readonly layout: LayoutDef;
  /** Slide de onde o kit foi tirado (num layout que já existe: a 1ª fala que passa a usá-lo). */
  readonly model: SlideId;
  /** Slides que passam a usar o layout. */
  readonly slides: number;
  /**
   * O layout JÁ está no projeto (de uma compactação anterior, ou feito à mão) e as falas desta vez o
   * REAPROVEITAM: compactar seção a seção, ou uma seção e depois o capítulo, não cria outro layout para a MESMA
   * caixa (`adoptLayout`). Não se renomeia nem se grava de novo.
   */
  readonly existing?: boolean;
}

export interface CharacterProposal {
  readonly character: Character;
  /** Já estava no projeto (só é usado). */
  readonly existing: boolean;
  /** Falas que passam a ter este falante. */
  readonly lines: number;
  /**
   * Personagem que JÁ EXISTE e ganha o retrato (e as expressões) que não tinha: `character` é a versão nova e
   * este, a do projeto (compactar seção a seção — a 1ª seção, sem retratos, criou o personagem). Só quando
   * nenhuma fala que já existe muda por isso (`unsafeEnrichments`).
   */
  readonly before?: Character;
  /**
   * Variante de COR de outro personagem de mesmo nome (a etiqueta com outra cor vira "Nome (2)"): o 1º de
   * mesmo nome — do projeto ou da proposta. A confirmação da V07 mostra as variantes agrupadas (fundir ou
   * renomear é decisão de quem confirma: fundir muda a tinta das falas da variante).
   */
  readonly variantOf?: CharacterId;
}

export interface CompactionProposal {
  readonly sections: readonly SectionCompactionReport[];
  readonly slides: readonly SlideCompaction[];
  readonly sequences: readonly CompactSequence[];
  readonly layouts: readonly LayoutProposal[];
  readonly characters: readonly CharacterProposal[];
  /** O que entra em `project.redirects.objects` (ID antigo → o da base/layout). */
  readonly redirects: Readonly<Record<ObjectId, ObjectId>>;
  /** O projeto com os layouts, personagens e `redirects` novos (as seções vêm de `slides`). */
  readonly project: Project;
}

/** Diferença entre o palco resolvido e o original (`compareWithOriginal`). */
export interface StageDifference {
  readonly kind: 'slide' | 'background' | 'object' | 'missing' | 'extra' | 'order' | 'timeline' | 'morph' | 'world';
  readonly id?: ObjectId;
  /** `order`: o outro objeto do par trocado (desenhado por cima no original). */
  readonly other?: ObjectId;
  readonly keys?: readonly string[];
  readonly detail: string;
}

export interface CompareOptions {
  readonly stage: { readonly w: number; readonly h: number };
  /** O ID é de um objeto de LAYOUT (nome, origem e identidade não contam; vaga oculta ausente no original não conta). */
  readonly isLayoutObject: (id: ObjectId) => boolean;
  /** Objetos que podem se mexer em jogo além da timeline (alvos do mundo): sobreposição = o palco inteiro. */
  readonly moving?: ReadonlySet<ObjectId>;
  /**
   * Alcance do toque AMPLIADO (pt; `touchReachPt`): um alvo de clique ocupa, para a ordem de desenho, a caixa
   * dele ampliada a este lado (centrada) — o player amplia um alvo pequeno só onde ele está POR CIMA do que
   * está pintado no ponto (`render/src/hit.ts`), então trocar a ordem com um vizinho dentro dessa área muda o
   * toque no celular. Ausente/0 = sem (só a caixa).
   */
  readonly touchReach?: number;
}

/** A largura (px) do celular mais estreito considerado (retrato): o alcance do toque ampliado mais largo. */
export const COMPACT_TOUCH_REFERENCE_PX = 320;

/**
 * O maior lado (pt) que o player dá a um alvo de toque ampliado: `minTouchPx` no celular mais estreito
 * (`COMPACT_TOUCH_REFERENCE_PX` de largura em retrato; o runtime usa `minTouchPx / escala`). SUB: 44 px ×
 * 960 / 320 = 132 pt.
 */
export function touchReachPt(project: Project): number {
  return ((project.player.minTouchPx ?? 44) * project.stage.w) / COMPACT_TOUCH_REFERENCE_PX;
}

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

const canon = (v: unknown): string => serializeDocument(v);

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n++;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

interface Size {
  /** Bytes (UTF-8) no nível 0 de indentação. */
  bytes: number;
  /** Quebras de linha DENTRO do valor (cada uma ganha 2 espaços por nível a mais). */
  lines: number;
}

const sizeMemo = new WeakMap<object, Size>();

/**
 * Tamanho EXATO do valor no JSON canônico (`serializeDocument`: 2 espaços, números a 6 casas) sem montar o
 * texto: a ordem das chaves não muda o tamanho. Objetos congelados (os do documento) ficam na memória.
 */
function sizeOf(v: unknown): Size {
  if (v === null || v === undefined) return { bytes: 4, lines: 0 };
  if (typeof v === 'number')
    return { bytes: Number.isFinite(v) ? String(round6(v) === 0 ? 0 : round6(v)).length : 4, lines: 0 };
  if (typeof v === 'boolean') return { bytes: v ? 4 : 5, lines: 0 };
  if (typeof v === 'string') return { bytes: utf8Length(JSON.stringify(v)), lines: 0 };
  if (typeof v !== 'object') return { bytes: 4, lines: 0 };
  const hit = sizeMemo.get(v);
  if (hit) return hit;
  let bytes = 0;
  let lines = 0;
  let n = 0;
  if (Array.isArray(v)) {
    for (const x of v) {
      const s = sizeOf(x);
      bytes += 3 + s.bytes + 2 * s.lines;
      lines += 1 + s.lines;
      n++;
    }
  } else {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (x === undefined) continue;
      const s = sizeOf(x);
      bytes += 3 + utf8Length(JSON.stringify(k)) + 2 + s.bytes + 2 * s.lines;
      lines += 1 + s.lines;
      n++;
    }
  }
  const out: Size = n === 0 ? { bytes: 2, lines: 0 } : { bytes: bytes + (n - 1) + 3, lines: lines + 1 };
  if (Object.isFrozen(v)) sizeMemo.set(v, out);
  return out;
}

/** Bytes do documento no JSON canônico (com a quebra de linha do fim). */
export function canonicalBytes(v: unknown): number {
  return sizeOf(v).bytes + 1;
}

const bytesOf = canonicalBytes;
const localOf = (id: ObjectId): string => parseObjectId(id)?.local ?? id;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const defined = <T>(v: T | undefined | null): v is T => v !== undefined && v !== null;

function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function plainText(body: TextBody | undefined): string {
  return (body?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

function hasText(o: SceneObject): boolean {
  return o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.text.trim().length > 0));
}

function area(r: Rect): number {
  return Math.max(0, r.w) * Math.max(0, r.h);
}

function intersection(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Troca, em qualquer valor JSON, os IDs de objeto pela parte local (`ep1.s5/3` → `/3`). */
function localized(v: unknown): unknown {
  if (typeof v === 'string') return isObjectId(v) ? `/${localOf(v)}` : v;
  if (Array.isArray(v)) return v.map(localized);
  if (v && typeof v === 'object') {
    // chaves em ordem: o `JSON.stringify` sai canônico (igualdade por texto)
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = localized(x);
    }
    return out;
  }
  return v;
}

/**
 * Nome AUTOMÁTICO do PowerPoint sem o número ("Retângulo 38" → "Retângulo #"): o número é o contador do
 * PowerPoint, não um nome dado pelo autor (`isAutoName` do E06); um nome dado fica como está. O Morph,
 * que casa por nome + conteúdo, é conferido à parte (`morphMismatches`).
 */
function nameShape(name: string): string {
  return isAutoName(name) ? name.trim().replace(/\s+\d+$/u, ' #') : name;
}

/** Fração do palco a partir da qual uma imagem é o CENÁRIO (trocar a imagem = outra cena, não sobrescrita). */
const SCENERY_AREA = 0.5;

/**
 * O objeto sem o ID e sem o que se SOBRESCREVE (a base pode carregar o resto), com o nome automático sem o
 * número; `keepName = false` (kit × layout) tira também nome, origem, identidade e texto alternativo; no
 * CENÁRIO (imagem que cobre ≥ `SCENERY_AREA` do palco) a imagem fica (`sceneryArea` em pt²).
 */
function stripped(o: SceneObject, keepName: boolean, sceneryArea = 0): Record<string, unknown> {
  const c: Record<string, unknown> = { ...o };
  delete c['id'];
  const scenery =
    sceneryArea > 0 &&
    (o.kind === 'image' || (o.kind === 'shape' && o.fill.type === 'image')) &&
    o.w * o.h >= sceneryArea;
  for (const k of OVERRIDABLE_KEYS)
    if (overrideApplies(o.kind, k) && !(scenery && (k === 'image' || k === 'fill'))) delete c[k];
  c['name'] = nameShape(o.name);
  if (o.origin) {
    const { shapeId: _s, ...rest } = o.origin;
    c['origin'] = { ...rest, name: nameShape(rest.name) };
  }
  if (!keepName) {
    delete c['name'];
    delete c['origin'];
    delete c['identity'];
    delete c['alt'];
  }
  if (o.kind === 'group') c['children'] = o.children.map((ch) => stripped(ch, keepName, sceneryArea));
  return c;
}

/**
 * "Impressão digital" de um objeto para casar com o da base: tudo o que NÃO se sobrescreve (geometria
 * da forma, ações, efeitos, nome, identidade, filhos…), com os IDs de objeto reduzidos à parte local.
 * Igual = o objeto da base com sobrescritas pode ser este (a sanidade confere no resolvido).
 */
function fingerprint(o: SceneObject, keepName: boolean, sceneryArea = 0): string {
  return JSON.stringify(localized(stripped(o, keepName, sceneryArea)));
}

/** Liga os IDs de dois objetos de mesma estrutura (pai antes dos filhos, na ordem). */
function mapSubtree(from: SceneObject, to: SceneObject, out: Map<ObjectId, ObjectId>): void {
  const a: ObjectId[] = [];
  const b: ObjectId[] = [];
  forEachObject([from], (o) => a.push(o.id));
  forEachObject([to], (o) => b.push(o.id));
  if (a.length !== b.length) return;
  a.forEach((id, i) => out.set(id, b[i] as ObjectId));
}

/** Maior subsequência comum de impressões digitais (peso: casar primeiro; depois, mesma parte local do ID). */
function lcs(a: readonly string[], b: readonly string[], bonus: (i: number, j: number) => number): [number, number][] {
  const n = a.length;
  const m = b.length;
  const W = m + 1;
  const dp = new Float64Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      let best = Math.max(dp[(i + 1) * W + j] as number, dp[i * W + j + 1] as number);
      if (a[i] === b[j]) best = Math.max(best, 1000 + bonus(i, j) + (dp[(i + 1) * W + j + 1] as number));
      dp[i * W + j] = best;
    }
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const here = dp[i * W + j] as number;
    if (a[i] === b[j] && here === 1000 + bonus(i, j) + (dp[(i + 1) * W + j + 1] as number)) {
      out.push([i, j]);
      i++;
      j++;
    } else if (here === (dp[(i + 1) * W + j] as number)) i++;
    else j++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Regra do MUNDO: o que nunca entra numa fusão
// ---------------------------------------------------------------------------

interface WorldGuard {
  /** Nunca entram numa fusão (de nenhum dos dois lados): o ALCANCE do mundo + citados de outro slide + chaves de `redirects`. */
  readonly ids: ReadonlySet<ObjectId>;
  readonly identities: ReadonlySet<string>;
  /**
   * O ALCANCE DO MUNDO: os IDs em que um estado de mundo (do jogo ou de um save) pode cair — alvos de ação de
   * mundo/`visible()`/`textOf()` (`collectWorldTargets` em todo o projeto e nos layouts), o que módulos,
   * desafios e `saveFixups` citam, a linhagem `aliases` e o DESTINO de um redirecionamento cuja chave o mundo
   * alcança (o save gravou na chave; `restoreSave` leva para o destino, seguindo a cadeia).
   */
  readonly reached: ReadonlySet<ObjectId>;
  /** Objetos que o mundo pode MOVER ou cujo texto pode trocar (`setPos`/`setText`): sobreposição = o palco inteiro. */
  readonly movers: ReadonlySet<ObjectId>;
}

function scanObjectIds(v: unknown, out: Set<ObjectId>): void {
  if (typeof v === 'string') {
    if (isObjectId(v)) out.add(v);
  } else if (Array.isArray(v)) for (const x of v) scanObjectIds(x, out);
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (isObjectId(k)) out.add(k);
      scanObjectIds(x, out);
    }
  }
}

const guardMemo = new WeakMap<EditorDoc, WorldGuard>();

/**
 * Objetos (por ID e por identidade) que NUNCA são fundidos: o ALCANCE DO MUNDO (alvos do mundo em todo o
 * projeto e nos layouts, o que `saveFixups` e parâmetros de módulo/desafio citam, com a linhagem e os
 * redirecionamentos de chaves alcançadas), os citados de outro slide e as CHAVES de `redirects.objects` (IDs
 * que um save antigo pode ter). O DESTINO de um redirecionamento só entra se a chave é alcançada pelo mundo:
 * os `redirects` que a própria compactação grava (fundido → objeto da base/layout) têm chaves que a regra do
 * mundo já deixou de fora — sem isso, aplicar a 1ª seção protegia os objetos do LAYOUT e a mesma régua
 * recusava todas as seções seguintes que usam o layout (falso positivo achado na revisão da V07a). Uma vez
 * por documento.
 */
function worldGuardOf(doc: EditorDoc): WorldGuard {
  const hit = guardMemo.get(doc);
  if (hit) return hit;
  const out = computeWorldGuard(doc);
  guardMemo.set(doc, out);
  return out;
}

function computeWorldGuard(doc: EditorDoc): WorldGuard {
  const w = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  const slides = Object.values(doc.slides);
  for (const s of slides) collectWorldTargets(s, w);
  for (const l of doc.project.layouts ?? []) collectLayoutWorldTargets(l, w);
  scanObjectIds(doc.project.saveFixups, w.objects);
  scanObjectIds(doc.project.modules, w.objects);
  for (const s of slides) {
    scanObjectIds(s.module?.params, w.objects);
    scanObjectIds(s.challenge?.params, w.objects);
  }
  scanObjectIds(doc.project.redirects?.slides, w.objects);
  // o destino de um redirecionamento recebe o estado que um save gravou na CHAVE (a cadeia inteira:
  // `restoreSave` segue A→B→C): entra no alcance quando a chave é alcançada pelo mundo
  const objectMap = doc.project.redirects?.objects ?? {};
  for (const [from] of Object.entries(objectMap)) {
    if (!w.objects.has(from)) continue;
    const seen = new Set<string>([from]);
    let cur: string | undefined = objectMap[from];
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      if (isObjectId(cur)) w.objects.add(cur);
      cur = Object.hasOwn(objectMap, cur) ? objectMap[cur] : undefined;
    }
  }
  // linhagem: o mundo gravado no ID do original chega à cópia desvinculada
  for (const s of slides)
    forEachObject(s.objects, (o) => {
      if (o.aliases?.some((a) => w.objects.has(a))) w.objects.add(o.id);
    });
  const reached = new Set(w.objects);
  // além do alcance: os citados de OUTRO slide e as chaves de `redirects.objects` (o ID antigo que um save
  // pode ter não se funde de novo)
  const definedIn = new Map<ObjectId, SlideId>();
  for (const s of slides) forEachObject(s.objects, (o) => definedIn.set(o.id, s.id));
  for (const s of slides)
    forEachReference(s, (r) => {
      if (r.kind !== 'object' || r.definition) return;
      const at = definedIn.get(r.id);
      if (at !== undefined && at !== s.id) w.objects.add(r.id);
    });
  for (const from of Object.keys(objectMap)) if (isObjectId(from)) w.objects.add(from);
  // quem o mundo pode mover (ou trocar o texto): `setPos`/`setText` por ID ou identidade
  const moverIds = new Set<ObjectId>();
  const moverIdentities = new Set<string>();
  const mover = (a: Action): void => {
    if (a.do !== 'setPos' && a.do !== 'setText') return;
    if (typeof a.target === 'string') moverIds.add(a.target);
    else moverIdentities.add(a.target.identity);
  };
  for (const s of slides) forEachAction(s, mover);
  for (const l of doc.project.layouts ?? []) forEachLayoutAction(l, mover);
  if (moverIdentities.size)
    for (const s of slides)
      forEachObject(s.objects, (o) => {
        if (o.identity !== undefined && moverIdentities.has(o.identity)) moverIds.add(o.id);
      });
  return { ids: w.objects, identities: w.identities, reached, movers: moverIds };
}

function isGuarded(o: SceneObject, guard: WorldGuard): boolean {
  let hit = false;
  forEachObject([o], (x) => {
    if (
      guard.ids.has(x.id) ||
      (x.identity !== undefined && guard.identities.has(x.identity)) ||
      x.kind === 'media' ||
      x.kind === 'control'
    )
      hit = true;
  });
  return hit;
}

// ---------------------------------------------------------------------------
// Kit de fala de um slide
// ---------------------------------------------------------------------------

/** Papel de um objeto do kit: `dialogue`, `speaker`, `advance`, `icon` ou `deco<i>` (decoração, de baixo para cima). */
type KitRole = string;

interface Kit {
  /** Papel → índice de topo no slide. */
  readonly roles: ReadonlyMap<KitRole, number>;
  /** Índices de topo do kit, em ordem crescente. */
  readonly members: readonly number[];
}

interface Analysis {
  readonly id: SlideId;
  readonly raw: Slide;
  /** Impressões digitais de cada objeto de topo: com nome (palco) e sem nome (kit × layout). */
  readonly fpStage: readonly string[];
  readonly fpKit: readonly string[];
  readonly guarded: readonly boolean[];
  /** Tem caixa de fala. */
  readonly speech: boolean;
  /** Menu, título, minigame ou desafio: fica como está e corta a sequência (`outsideSequences`). */
  readonly outside?: boolean;
  /** Kit que pode virar layout (`null` = a caixa fica como objeto: `kitWhy`). */
  readonly kit: Kit | null;
  readonly kitWhy?: string;
  /** Índices de topo das peças da fala (o kit, ou só as peças achadas quando não há kit para o layout). */
  readonly kitTops: ReadonlySet<number>;
  /** O sinal que entra no fim do texto (papel `cue` do kit). */
  readonly cue?: Cue;
}

function boxOf(o: SceneObject): Rect {
  return worldBounds([o as Placement]);
}

function isDecoration(o: SceneObject, dialogue: Rect, stageArea: number, guarded: boolean): boolean {
  if (o.kind !== 'shape' || guarded || o.on || o.hidden || o.raster || hasText(o)) return false;
  const b = boxOf(o);
  if (area(b) > DECORATION_MAX_AREA * stageArea) return false;
  return intersection(b, dialogue) >= DECORATION_COVER * area(dialogue);
}

function isIconLike(o: SceneObject, stageArea: number, guarded: boolean): boolean {
  if (guarded || o.on || o.hidden) return false;
  const pictured = o.kind === 'image' || (o.kind === 'shape' && o.fill.type === 'image' && !hasText(o));
  return pictured && area(boxOf(o)) <= ICON_MAX_AREA * stageArea;
}

function analyze(doc: EditorDoc, id: SlideId, raw: Slide, guard: WorldGuard): Analysis {
  const objects = raw.objects;
  const fpStage = objects.map((o) => fingerprint(o, true, SCENERY_AREA * doc.project.stage.w * doc.project.stage.h));
  const fpKit = objects.map((o) => fingerprint(o, false));
  const guarded = objects.map((o) => isGuarded(o, guard));
  const topOf = new Map<ObjectId, number>();
  objects.forEach((o, i) => forEachObject([o], (x) => topOf.set(x.id, i)));
  const parts = speechPartsOf(doc, id);
  const base = { id, raw, fpStage, fpKit, guarded };
  const dialogueTops = [...new Set(parts.dialogue.map((d) => topOf.get(d)).filter(defined))];
  if (!dialogueTops.length) return { ...base, speech: false, kit: null, kitTops: new Set() };
  const speechTops = new Set(
    [...parts.dialogue, ...parts.speaker, ...parts.advance, ...parts.icons].map((x) => topOf.get(x)).filter(defined),
  );
  const no = (why: string): Analysis => ({ ...base, speech: true, kit: null, kitWhy: why, kitTops: speechTops });
  if (dialogueTops.length > 1 || parts.dialogue.length > 1) return no('o slide tem mais de uma caixa de fala');
  const d = dialogueTops[0] as number;
  const dlg = objects[d] as SceneObject;
  if (dlg.id !== parts.dialogue[0]) return no('a caixa de fala está dentro de um grupo');
  if (dlg.kind !== 'shape' || !dlg.text) return no('a caixa de fala não é uma forma com texto');
  if (guarded[d])
    return no('a caixa de fala é alcançada pelo mundo (ação, visible()/textOf()) ou citada de outro slide');
  if (dlg.raster) return no('a caixa de fala é uma imagem pronta');
  const roles = new Map<KitRole, number>([['dialogue', d]]);
  const used = new Set([d]);
  const take = (role: KitRole, ids: readonly ObjectId[], topOnly: boolean): void => {
    for (const x of ids) {
      const t = topOf.get(x);
      if (t === undefined || used.has(t) || guarded[t]) continue;
      if (topOnly && (objects[t] as SceneObject).id !== x) continue;
      roles.set(role, t);
      used.add(t);
      return;
    }
  };
  take('speaker', parts.speaker, true);
  take('advance', parts.advance, false);
  take('icon', parts.icons, false);
  const stageArea = doc.project.stage.w * doc.project.stage.h;
  const core = [...used];
  const lo = Math.min(...core);
  const hi = Math.max(...core);
  // decorações: logo abaixo do kit, cobrindo a caixa de fala
  const dBox = boxOf(dlg);
  let deco = 0;
  for (let k = lo - 1; k >= 0; k--) {
    if (!isDecoration(objects[k] as SceneObject, dBox, stageArea, guarded[k] as boolean)) break;
    roles.set(`deco${deco++}`, k);
    used.add(k);
  }
  // ícone/retrato: uma imagem pequena entre as peças (ou logo acima) que TOCA a área do kit
  if (!roles.has('icon')) {
    const area0 = [...used].map((k) => boxOf(objects[k] as SceneObject)).reduce(union);
    for (let k = lo; k <= Math.min(hi + 1, objects.length - 1); k++) {
      if (used.has(k)) continue;
      const o = objects[k] as SceneObject;
      if (isIconLike(o, stageArea, guarded[k] as boolean) && intersection(boxOf(o), area0) > 0) {
        roles.set('icon', k);
        used.add(k);
        break;
      }
    }
  }
  // decorações numeradas de baixo para cima
  if (deco > 1) {
    const decos = [...roles].filter(([r]) => r.startsWith('deco')).map(([, k]) => k);
    decos.sort((a, b) => a - b);
    decos.forEach((k, i) => roles.set(`deco${i}`, k));
  }
  const speaker = roles.get('speaker');
  const label = speaker === undefined ? undefined : objects[speaker];
  if (label?.kind === 'shape' && label.raster) return no('a etiqueta do nome é uma imagem pronta');
  // sinal de avanço que ENTRA quando o texto acaba (o "Z"): vira entrada do layout (`after: 'text'`)
  const cue = cueOf(raw, dlg, used, guarded, stageArea);
  if (cue) {
    roles.set('cue', cue.index);
    used.add(cue.index);
  }
  const members = [...used].sort((a, b) => a - b);
  const out: Analysis = {
    ...base,
    speech: true,
    kit: { roles, members },
    kitTops: new Set([...members, ...speechTops]),
  };
  return cue ? { ...out, cue } : out;
}

/**
 * Sinal de avanço que entra no FIM DO TEXTO (o "Z" que esmaece 500 ms depois da fala do Salve): objeto de
 * topo pequeno, fora do kit, com UM efeito só em toda a timeline — uma entrada (sem iteração) no 1º grupo
 * automático, que começa depois do fim da máquina de escrever da caixa. `delayMs` = o atraso depois do fim
 * do texto (estimado como o resolvedor calcula; a sanidade confere o exato).
 */
interface Cue {
  readonly index: number;
  /** Mesmo sinal = mesma impressão (sem nome), mesmo efeito e mesmo atraso depois do texto. */
  readonly key: string;
  readonly effect: LayoutEffect;
  readonly delayMs: number;
}

/** Fim do texto da máquina de escrever da caixa (a regra do FORMATO §5.3.3: `delay + (letras − 1) × intervalo + D`). */
function textEndOf(raw: Slide, dlg: ShapeObject): number | null {
  const tw = typewriterOf(raw, dlg.id);
  const units = iterationUnits(dlg.text?.paragraphs ?? [], 'letter').length;
  if (!tw || units === 0) return null;
  return tw.delayMs + (units - 1) * tw.letterMs + effectNaturalDuration(tw.custom.behaviors);
}

function cueOf(
  raw: Slide,
  dlg: SceneObject,
  used: ReadonlySet<number>,
  guarded: readonly boolean[],
  stageArea: number,
): Cue | null {
  if (dlg.kind !== 'shape') return null;
  const end = textEndOf(raw, dlg);
  const g0 = raw.timeline?.main[0];
  if (end === null || !g0 || g0.trigger !== 'auto') return null;
  const tl = raw.timeline as Timeline;
  const all = [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)].flatMap((g) => g.effects);
  for (let k = 0; k < raw.objects.length; k++) {
    const o = raw.objects[k] as SceneObject;
    if (used.has(k) || guarded[k] || o.hidden || area(boxOf(o)) > ICON_MAX_AREA * stageArea) continue;
    const ids = new Set<ObjectId>();
    forEachObject([o], (x) => ids.add(x.id));
    const touching = all.filter((e) => [...effectTargets(e)].some((t) => ids.has(t)));
    if (touching.length !== 1) continue;
    const e = touching[0] as Effect;
    const t = e.target;
    if (!g0.effects.includes(e) || t.object !== o.id || t.paragraphs || t.chars || t.background) continue;
    if (e.class !== 'entr' || e.iterate || e.delay < end - 1e-6) continue;
    const { id: _i, target: _t, start: _s, delay: _d, iterate: _it, ...effect } = e;
    const delayMs = round6(e.delay - end);
    return { index: k, effect, delayMs, key: canon({ fp: fingerprint(o, false), effect, delayMs }) };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Modelo de texto da vaga de fala e extração da fala
// ---------------------------------------------------------------------------

type BodyRest = Omit<TextBody, 'paragraphs' | 'role' | 'autofit' | 'fontScale' | 'lineSpaceReduction'>;
type ParaProps = Omit<Paragraph, 'runs' | 'endStyle'>;

interface Typewriter {
  readonly custom: LayoutEffect;
  readonly letterMs: number;
  readonly delayMs: number;
}

interface TextTemplate {
  readonly bodyRest: BodyRest;
  readonly autofit: TextBody['autofit'];
  readonly para: ParaProps;
  /**
   * Estilo do texto: num slide, o do trecho DOMINANTE (o mais longo); no grupo, o do modelo com o tamanho e
   * a ênfase mais comuns (a ênfase diferente vai no trecho; o tamanho diferente vira `fit`).
   */
  readonly style: RunStyle;
  readonly tw: Typewriter | null;
}

function withoutEmphasis(s: RunStyle): RunStyle {
  const { bold: _b, italic: _i, underline: _u, strike: _s, highlight: _h, ...rest } = s;
  return rest;
}

function withoutColor(s: RunStyle): Omit<RunStyle, 'color'> {
  const { color: _c, ...rest } = withoutEmphasis(s);
  return rest;
}

function withoutSize<T extends { size?: number }>(s: T): Omit<T, 'size'> {
  const { size: _s, ...rest } = s;
  return rest;
}

/** A máquina de escrever do kit: o efeito de entrada POR LETRA na caixa, no 1º grupo automático. */
function typewriterOf(raw: Slide, dialogue: ObjectId): (Typewriter & { index: number }) | null {
  const g = raw.timeline?.main[0];
  if (!g || g.trigger !== 'auto') return null;
  const index = g.effects.findIndex(
    (e) =>
      e.target.object === dialogue &&
      e.target.paragraphs === undefined &&
      e.target.chars === undefined &&
      !e.target.background &&
      e.class === 'entr' &&
      e.iterate?.type === 'letter' &&
      !e.iterate.backwards,
  );
  if (index < 0) return null;
  const e = g.effects[index] as Effect;
  const { id: _i, target: _t, start: _s, delay, iterate, ...custom } = e;
  if (!iterate) return null;
  const letterMs = round6(
    'ms' in iterate.interval ? iterate.interval.ms : iterate.interval.fraction * effectNaturalDuration(e.behaviors),
  );
  if (!(letterMs > 0)) return null;
  return { custom, letterMs, delayMs: delay, index };
}

function textTemplateOf(raw: Slide, dlg: ShapeObject): TextTemplate | string {
  const body = dlg.text as TextBody;
  const { paragraphs, role: _r, autofit, fontScale: _f, lineSpaceReduction: _l, ...bodyRest } = body;
  if (paragraphs.length !== 1) return 'fala com mais de um parágrafo';
  const { runs, endStyle, ...para } = paragraphs[0] as Paragraph;
  const canonRuns = normalizeParagraphRuns(runs).filter((r) => r.text.length > 0);
  let dominant: RunStyle | undefined;
  let best = -1;
  for (const r of canonRuns)
    if (r.text.length > best) {
      best = r.text.length;
      dominant = styleOnly(r);
    }
  dominant ??= endStyle;
  if (!dominant) return 'caixa de fala sem estilo de texto';
  const tw = typewriterOf(raw, dlg.id);
  return {
    bodyRest,
    autofit,
    para,
    style: dominant,
    tw: tw ? { custom: tw.custom, letterMs: tw.letterMs, delayMs: tw.delayMs } : null,
  };
}

interface ExtractedLine {
  runs: LineRun[];
  fit?: LineFit;
}

/**
 * A fala da caixa em trechos (`LineRun`: texto + ênfase), ou o motivo de não caber: o que a fala NÃO
 * representa (outra fonte/idioma/efeito num trecho, link, campo, vários parágrafos, parágrafo ou corpo
 * diferentes do modelo) deixa a caixa como objeto. Fala com a fonte ENCOLHIDA À MÃO (todos os trechos no
 * mesmo tamanho menor que o do modelo — o "24 → 20 → 14 pt" do JANTAR, FORMATO §5.3.2) ou com "reduzir o
 * texto" vira `fit` (`fontScale` = tamanho efetivo ÷ o do modelo).
 */
function extractLine(
  body: TextBody,
  tpl: TextTemplate,
  fontScale: number | undefined,
  lineSpaceReduction: number | undefined,
): ExtractedLine | string {
  const { paragraphs, role: _r, autofit, fontScale: fs, lineSpaceReduction: lsr, ...rest } = body;
  if (!deepEqual(rest, tpl.bodyRest)) return 'o corpo do texto difere do modelo (margens, âncora, quebra de linha…)';
  if ((autofit === 'shape') !== (tpl.autofit === 'shape')) return 'o ajuste do texto difere do modelo';
  if (paragraphs.length !== 1) return 'fala com mais de um parágrafo';
  const { runs, endStyle: _e, ...para } = paragraphs[0] as Paragraph;
  if (!deepEqual(para, tpl.para))
    return 'parágrafo com formatação diferente do modelo (alinhamento, recuo, espaçamento…)';
  const base = withoutSize(withoutColor(tpl.style));
  const out: LineRun[] = [];
  let size: number | undefined;
  for (const r of normalizeParagraphRuns(runs)) {
    if (r.link || r.field !== undefined) return 'trecho com link ou campo';
    if (/[\r\v]/.test(r.text)) return 'trecho com caractere de controle';
    const style = styleOnly(r);
    if (!deepEqual(withoutSize(withoutColor(style)), base))
      return 'trecho com fonte, idioma ou efeito diferente do modelo';
    if (r.text.length > 0) {
      if (size === undefined) size = style.size;
      else if (Math.abs(size - style.size) > 1e-6) return 'trechos com tamanhos de fonte diferentes';
    }
    const lr: LineRun = { text: r.text };
    for (const k of EMPHASIS) {
      let v = (r as RunStyle)[k];
      const t = (tpl.style as RunStyle)[k];
      if (
        deepEqual(
          v ?? (k === 'bold' || k === 'italic' ? false : undefined),
          t ?? (k === 'bold' || k === 'italic' ? false : undefined),
        )
      )
        continue;
      // negrito/itálico ausente = desligado (padrão); as outras ênfases não têm "nenhuma"
      if (v === undefined && (k === 'bold' || k === 'italic')) v = false;
      if (v === undefined) return 'trecho sem a ênfase do modelo';
      (lr as Record<EmphasisKey, unknown>)[k] = v;
    }
    out.push(lr);
  }
  // tamanho efetivo = tamanho × escala ("reduzir o texto"); o do modelo idem
  const scaleOf = (a: TextBody['autofit'], f: number | undefined): number => (a === 'normal' ? (f ?? 1) : 1);
  const lsrOf = (a: TextBody['autofit'], l: number | undefined): number => (a === 'normal' ? (l ?? 0) : 0);
  const effective = (size ?? tpl.style.size) * scaleOf(autofit, fs);
  const model = tpl.style.size * scaleOf(tpl.autofit, fontScale);
  const ratio = round6(effective / tpl.style.size);
  const sameScale = Math.abs(effective - model) < 1e-6;
  const sameLsr = Math.abs(lsrOf(autofit, lsr) - lsrOf(tpl.autofit, lineSpaceReduction)) < 1e-9;
  if (sameScale && sameLsr) return { runs: out };
  if (!(ratio > 0 && ratio <= 1)) return 'fala com a fonte MAIOR que a do modelo';
  const l = lsrOf(autofit, lsr);
  return { runs: out, fit: l ? { fontScale: ratio, lineSpaceReduction: l } : { fontScale: ratio } };
}

// ---------------------------------------------------------------------------
// Grupos de layout, tinta e personagens
// ---------------------------------------------------------------------------

type Tint = NonNullable<LayoutSlot['tint']>;

interface LayoutGroup {
  readonly key: string;
  readonly slides: Analysis[];
  model?: Analysis;
  tpl?: TextTemplate;
  /** Escala/redução do modelo (as falas iguais não precisam de `fit`). */
  fontScale?: number;
  lineSpaceReduction?: number;
  layout?: LayoutDef;
  /** Papel do kit → objeto de topo do layout. */
  readonly objectOf: Map<KitRole, ObjectId>;
  /** Papel do kit → impressão (sem nome) do objeto do modelo. */
  readonly fpOf: Map<KitRole, string>;
  readonly tint: Map<KitRole, Tint>;
  /** O ícone vira vaga de RETRATO (senão é objeto comum do layout, com a imagem sobrescrita por fala). */
  portraitSlot: boolean;
  /** O sinal que entra no fim do texto vira objeto do layout com entrada `after: 'text'` (o do modelo). */
  cue?: Cue;
  /** Grupo de um layout que o projeto JÁ tem (`adoptLayout`): reaproveitado, nunca recriado. */
  readonly existing?: boolean;
  /** A caixa de fala do layout que já existe: os slides perto dela (`COMPACT_POSITION_TOLERANCE_PT`) entram no grupo. */
  readonly seed?: ShapeObject;
  /** O retrato MODELO da vaga (o quadro que o resolvedor mantém); ausente = o ícone do slide modelo. */
  portraitObj?: SceneObject;
}

function dialogueOf(a: Analysis): ShapeObject {
  return a.raw.objects[a.kit?.roles.get('dialogue') as number] as ShapeObject;
}

function roleObject(a: Analysis, role: KitRole): SceneObject | undefined {
  const k = a.kit?.roles.get(role);
  return k === undefined ? undefined : a.raw.objects[k];
}

/** Chave do layout (sem o LUGAR da caixa: lugares próximos são agrupados à parte, com folga). */
function groupKey(a: Analysis, tpl: TextTemplate): string {
  return canon({
    fp: a.fpKit[a.kit?.roles.get('dialogue') as number],
    bodyRest: tpl.bodyRest,
    autofit: tpl.autofit === 'shape' ? 'shape' : 'fixed',
    para: tpl.para,
    style: withoutSize(withoutEmphasis(tpl.style)),
    tw: tpl.tw,
  });
}

function solidColor(f: Fill | undefined): Color | undefined {
  return f?.type === 'solid' ? f.color : undefined;
}

function firstRunColor(o: SceneObject): Color | undefined {
  if (o.kind !== 'shape') return undefined;
  for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) if (r.text.length) return r.color;
  return undefined;
}

function tintValue(o: SceneObject, mode: Tint): Color | undefined {
  if (mode === 'fill')
    return o.kind === 'shape' || o.kind === 'image' || o.kind === 'media' ? solidColor(o.fill) : undefined;
  if (mode === 'line')
    return o.kind === 'shape' || o.kind === 'image' || o.kind === 'media' ? solidColor(o.line?.fill) : undefined;
  return firstRunColor(o);
}

/** Cor do falante num slide: o preenchimento da etiqueta; sem ele, a cor do texto do nome. */
function speakerColor(a: Analysis): Color | undefined {
  const label = roleObject(a, 'speaker');
  if (!label || label.kind !== 'shape') return undefined;
  return solidColor(label.fill) ?? firstRunColor(label);
}

function labelText(a: Analysis): string | undefined {
  const label = roleObject(a, 'speaker');
  return label?.kind === 'shape' ? plainText(label.text) : undefined;
}

/**
 * O QUADRO da imagem de um ícone/retrato — tudo o que a vaga de retrato mantém do MODELO quando troca a imagem
 * (`withImage` do resolvedor, W9: numa forma o preenchimento inteiro menos o asset — `mode`, `stretchInsets`,
 * `tile`, `rotateWithShape` —, e da imagem `alpha`/`colorOps`; recorte e versão vetorial do modelo SAEM). `null` =
 * não é imagem. Com `ownCut`, um ícone recortado (ou vetorial) também dá `null`: a vaga não o reproduz.
 */
function imageFrame(o: SceneObject | undefined, ownCut: boolean): string | null {
  if (!o) return null;
  const ref = (r: { crop?: unknown; svg?: unknown; alpha?: unknown; colorOps?: unknown }): unknown | null =>
    ownCut && (r.crop !== undefined || r.svg !== undefined) ? null : { alpha: r.alpha, colorOps: r.colorOps };
  if (o.kind === 'image') {
    const r = ref(o.image);
    return r === null ? null : canon({ kind: 'image', image: r });
  }
  if (o.kind === 'shape' && o.fill.type === 'image') {
    const { image, ...frame } = o.fill;
    const r = ref(image);
    return r === null ? null : canon({ kind: 'shape', frame, image: r });
  }
  return null;
}

/**
 * A imagem do ícone/retrato quando a VAGA de retrato a reproduz: sem recorte nem versão vetorial e com o mesmo
 * quadro do retrato MODELO do layout (`model`; o resolvedor mantém o quadro do modelo e troca só a imagem — W9,
 * pedido 1 da V07a: os retratos do Salve, com deslocamentos do esticar, passam a caber). Sem `model`, só o quadro
 * mais simples (`image` = só o asset; forma com preenchimento de imagem esticado).
 */
function portraitAsset(o: SceneObject | undefined, model?: SceneObject): AssetId | null {
  if (!o) return null;
  const asset =
    o.kind === 'image' ? o.image.asset : o.kind === 'shape' && o.fill.type === 'image' ? o.fill.image.asset : null;
  if (asset === null) return null;
  const mine = imageFrame(o, true);
  if (mine === null) return null;
  if (model) return mine === imageFrame(model, false) ? asset : null;
  if (o.kind === 'image') return Object.keys(o.image).length === 1 ? asset : null;
  if (o.kind !== 'shape' || o.fill.type !== 'image') return null;
  const f = o.fill;
  return Object.keys(f).length === 3 && f.mode === 'stretch' && Object.keys(f.image).length === 1 ? asset : null;
}

/** O retrato modelo de um grupo de layout (o da vaga do layout que já existe, ou o ícone do slide modelo). */
const portraitModel = (g: LayoutGroup): SceneObject | undefined =>
  g.portraitObj ?? (g.model ? roleObject(g.model, 'icon') : undefined);

interface CharacterTable {
  /** (nome normalizado, cor) → personagem. */
  readonly byKey: Map<string, Character>;
  readonly created: Character[];
  readonly reused: Set<CharacterId>;
  /** Personagem → asset → chave de expressão. */
  readonly expressions: Map<CharacterId, Map<AssetId, string>>;
  /** Criados: o nome da etiqueta (sem o número da variante) e se um do projeto já tinha esse nome. */
  readonly names: Map<CharacterId, { readonly base: string; readonly taken: boolean }>;
  /**
   * Personagens que JÁ EXISTEM, sem retrato nem expressões, e que esta vez ganham o retrato (e as expressões) das
   * falas com a vaga de retrato — compactar seção a seção: a 1ª seção (sem retratos) criou o personagem, a seguinte
   * tem o ícone dele. Personagem → a versão com o retrato. `unsafeEnrichments` tira o que mudaria outra fala.
   */
  readonly enriched: Map<CharacterId, Character>;
}

/** O retrato (o ícone mais usado) e as expressões (os outros, com a chave pelo nome do arquivo) de um personagem. */
function portraitsOf(
  project: Project,
  counts: ReadonlyMap<AssetId, number>,
): { icon: AssetId; sprites?: Record<string, AssetId>; exprs: Map<AssetId, string> } | null {
  const assets = [...counts].sort((a, b) => b[1] - a[1]);
  if (!assets.length) return null;
  const exprs = new Map<AssetId, string>();
  const used = new Set<string>();
  const sprites: Record<string, AssetId> = {};
  for (const [asset] of assets.slice(1)) {
    const file = project.assets[asset]?.originalName ?? '';
    const base = slugify(file.replace(/\.[^.]+$/, ''));
    const key = uniqueSlug(base === 'x' ? 'expressao' : base, used);
    used.add(key);
    sprites[key] = asset;
    exprs.set(asset, key);
  }
  const icon = (assets[0] as [AssetId, number])[0];
  return exprs.size ? { icon, sprites, exprs } : { icon, exprs };
}

const charKey = (name: string, color: Color | undefined): string => `${nameKey(name)}|${color ?? ''}`;

/** "Ana (2)" → "ana" (o nome de uma VARIANTE de cor, sem o número); outro nome → `null`. */
function variantBase(name: string): string | null {
  const m = /^(.*\S)\s*\(\d+\)$/u.exec(name.trim());
  return m ? nameKey(m[1] as string) : null;
}

/**
 * O personagem que as falas JÁ GRAVADAS usam para cada (etiqueta, cor) — `line.name` (a etiqueta de uma variante)
 * ou o nome do personagem, com a cor dele; o mais usado vence. Compactar DE NOVO (seção a seção, ou uma seção e
 * depois o capítulo) reaproveita a variante "??? (2)" da vez anterior — também depois de renomeada — em vez de
 * criar outra igual.
 */
function charactersInUse(doc: EditorDoc): Map<string, Character> {
  const byId = new Map(doc.project.characters.map((c) => [c.id, c] as const));
  const count = new Map<string, Map<CharacterId, number>>();
  for (const s of Object.values(doc.slides)) {
    const line = s.line;
    if (!line?.speaker) continue;
    const c = byId.get(line.speaker);
    const label = (line.name ?? c?.name ?? '').trim();
    if (!c || !label) continue;
    const k = charKey(label, c.color);
    let m = count.get(k);
    if (!m) count.set(k, (m = new Map()));
    m.set(c.id, (m.get(c.id) ?? 0) + 1);
  }
  const out = new Map<string, Character>();
  for (const [k, m] of count) {
    const best = [...m].sort((a, b) => b[1] - a[1])[0];
    const c = best ? byId.get(best[0]) : undefined;
    if (c) out.set(k, c);
  }
  return out;
}

function buildCharacters(
  project: Project,
  groups: readonly LayoutGroup[],
  inUse: ReadonlyMap<string, Character>,
): CharacterTable {
  interface Seen {
    name: string;
    color: Color | undefined;
    count: number;
    order: number;
    assets: Map<AssetId, number>;
  }
  const seen = new Map<string, Seen>();
  let order = 0;
  for (const g of groups) {
    if (!g.objectOf.has('speaker')) continue;
    for (const a of g.slides) {
      const name = labelText(a)?.trim();
      if (!name) continue;
      const color = speakerColor(a);
      const k = charKey(name, color);
      let s = seen.get(k);
      if (!s) seen.set(k, (s = { name, color, count: 0, order: order++, assets: new Map() }));
      s.count++;
      if (g.portraitSlot) {
        const asset = portraitAsset(roleObject(a, 'icon'), portraitModel(g));
        if (asset) s.assets.set(asset, (s.assets.get(asset) ?? 0) + 1);
      }
    }
  }
  const byKey = new Map<string, Character>();
  const created: Character[] = [];
  const reused = new Set<CharacterId>();
  const expressions = new Map<CharacterId, Map<AssetId, string>>();
  const names = new Map<CharacterId, { base: string; taken: boolean }>();
  const enriched = new Map<CharacterId, Character>();
  const taken = new Set(project.characters.map((c) => c.id));
  // por nome: a cor mais frequente fica com o nome; as outras viram variantes "Nome (2)"
  const byName = new Map<string, Seen[]>();
  for (const s of [...seen.values()].sort((a, b) => a.order - b.order)) {
    const k = nameKey(s.name);
    const list = byName.get(k);
    if (list) list.push(s);
    else byName.set(k, [s]);
  }
  for (const list of byName.values()) {
    list.sort((a, b) => b.count - a.count || a.order - b.order);
    // um personagem do projeto com o mesmo nome (e outra cor) já tem o nome: os novos são variantes
    const offset =
      list[0] && project.characters.some((c) => nameKey(c.name) === nameKey((list[0] as Seen).name)) ? 1 : 0;
    list.forEach((s, i) => {
      const k = charKey(s.name, s.color);
      // o que já existe: mesmo nome e cor; o que as falas gravadas já usam para esta etiqueta e cor (a variante
      // de uma compactação anterior, mesmo renomeada); a variante "Nome (n)" de mesma cor que ainda não fala
      const existing =
        project.characters.find((c) => nameKey(c.name) === nameKey(s.name) && c.color === s.color) ??
        inUse.get(k) ??
        project.characters.find((c) => c.color === s.color && variantBase(c.name) === nameKey(s.name));
      if (existing) {
        reused.add(existing.id);
        // sem retrato nem expressões: ganha os das falas desta vez (uma vez por personagem)
        const p = existing.icon === undefined && !existing.sprites ? portraitsOf(project, s.assets) : null;
        if (p && !enriched.has(existing.id)) {
          const rich: Character = { ...existing, icon: p.icon };
          if (p.sprites) rich.sprites = p.sprites;
          enriched.set(existing.id, rich);
          if (p.exprs.size) expressions.set(existing.id, p.exprs);
        }
        byKey.set(k, enriched.get(existing.id) ?? existing);
        // as expressões que ele já tem (asset → chave): a fala com outro retrato ganha a `expression`
        if (existing.sprites && !expressions.has(existing.id))
          expressions.set(
            existing.id,
            new Map(Object.entries(existing.sprites).map(([key, asset]) => [asset, key] as const)),
          );
        return;
      }
      const slug = slugify(s.name);
      const id = uniqueSlug(slug === 'x' ? 'personagem' : slug, taken);
      taken.add(id);
      const nth = i + offset;
      const c: Character = { id, name: nth === 0 ? s.name : `${s.name} (${nth + 1})` };
      names.set(id, { base: s.name, taken: offset === 1 });
      if (s.color !== undefined) c.color = s.color;
      const p = portraitsOf(project, s.assets);
      if (p) {
        c.icon = p.icon;
        if (p.sprites) {
          c.sprites = p.sprites;
          expressions.set(id, p.exprs);
        }
      }
      byKey.set(k, c);
      created.push(c);
    });
  }
  return { byKey, created, reused, expressions, names, enriched };
}

/**
 * Os personagens que JÁ EXISTEM e ganhariam o retrato (`CharacterTable.enriched`) mas cuja mudança alteraria o
 * palco de uma fala que já existe no documento (uma fala dele num layout com vaga de retrato, que hoje aparece sem
 * retrato): eles ficam como estão (as falas com retrato desta vez ficam com a caixa como objeto, como antes).
 * Confere cada slide com `line.speaker` deles, resolvido com e sem o retrato.
 */
function unsafeEnrichments(doc: EditorDoc, enriched: ReadonlyMap<CharacterId, Character>): Set<CharacterId> {
  const bad = new Set<CharacterId>();
  if (!enriched.size) return bad;
  const ctx0: ResolveContext = {
    stage: doc.project.stage,
    characters: doc.project.characters,
    layouts: doc.project.layouts ?? [],
  };
  const ctx1: ResolveContext = { ...ctx0, characters: doc.project.characters.map((c) => enriched.get(c.id) ?? c) };
  const lookup = (id: SlideId): Slide | undefined => rawSlide(doc, id) ?? undefined;
  const r0 = createSlideResolver(lookup);
  const r1 = createSlideResolver(lookup);
  for (const s of Object.values(doc.slides)) {
    const who = s.line?.speaker;
    if (who === undefined || !enriched.has(who) || bad.has(who)) continue;
    try {
      if (!deepEqual(r0.resolve(ctx0, s.id).slide, r1.resolve(ctx1, s.id).slide)) bad.add(who);
    } catch {
      bad.add(who);
    }
  }
  return bad;
}

/** Desfaz o retrato proposto a um personagem que já existe (`unsafeEnrichments`). */
function dropEnrichment(chars: CharacterTable, id: CharacterId, project: Project): void {
  const rich = chars.enriched.get(id);
  const plain = project.characters.find((c) => c.id === id);
  if (!rich || !plain) return;
  chars.enriched.delete(id);
  chars.expressions.delete(id);
  for (const [k, c] of chars.byKey) if (c === rich) chars.byKey.set(k, plain);
}

/**
 * Os personagens criados que a proposta USA, com as variantes renumeradas SEM BURACOS ("Nome", "Nome (2)",
 * "Nome (3)"… na ordem da frequência; "(2)" em diante quando o projeto já tem um "Nome"): as variantes que
 * nenhuma fala usou (a etiqueta delas ficou de fora) não deixam número vago. Um nome que o projeto JÁ tem (a
 * variante "Nome (2)" de uma compactação anterior) é pulado: nenhum nome se repete. Só o NOME muda — as falas de
 * uma variante já levam o texto da etiqueta em `line.name` (o nome dela sempre diferia da etiqueta), então o
 * palco é o mesmo. Devolve também, para a confirmação da V07, de quem cada um é variante (o 1º de mesmo nome).
 */
function renumberCharacters(
  project: Project,
  used: readonly Character[],
  names: CharacterTable['names'],
): { characters: Character[]; variantOf: Map<CharacterId, CharacterId> } {
  const next = new Map<string, number>();
  const taken = new Set(project.characters.map((c) => nameKey(c.name)));
  const characters = used.map((c) => {
    const n = names.get(c.id);
    if (!n) return c;
    const k = nameKey(n.base);
    let nth = next.get(k) ?? (n.taken ? 1 : 0);
    let name = n.base;
    for (; ; nth++) {
      name = nth === 0 ? n.base : `${n.base} (${nth + 1})`;
      if (!taken.has(nameKey(name))) break;
    }
    next.set(k, nth + 1);
    taken.add(nameKey(name));
    return name === c.name ? c : { ...c, name };
  });
  const variantOf = new Map<CharacterId, CharacterId>();
  const first = new Map<string, CharacterId>();
  for (const c of project.characters) if (!first.has(nameKey(c.name))) first.set(nameKey(c.name), c.id);
  for (const c of characters) {
    const k = nameKey(names.get(c.id)?.base ?? c.name);
    const main = first.get(k);
    if (main === undefined) first.set(k, c.id);
    else if (names.has(c.id)) variantOf.set(c.id, main);
  }
  return { characters, variantOf };
}

/** Tinta de cada vaga: a propriedade cuja cor é a do falante em ≥ 90 % das falas com falante. */
function detectTints(g: LayoutGroup, roles: readonly KitRole[]): void {
  for (const role of roles) {
    for (const mode of ['fill', 'line', 'text'] as const) {
      if (mode === 'text' && role !== 'speaker') continue;
      let samples = 0;
      let agree = 0;
      for (const a of g.slides) {
        const c = speakerColor(a);
        const o = roleObject(a, role);
        if (c === undefined || !o || !labelText(a)?.trim()) continue;
        samples++;
        if (tintValue(o, mode) === c) agree++;
      }
      if (samples > 0 && agree >= TINT_AGREEMENT * samples) {
        g.tint.set(role, mode);
        break;
      }
    }
  }
}

function mostCommon<T>(values: readonly T[]): T | undefined {
  const counts = new Map<string, { v: T; n: number }>();
  for (const v of values) {
    const k = canon(v ?? null);
    const c = counts.get(k);
    if (c) c.n++;
    else counts.set(k, { v, n: 1 });
  }
  let best: { v: T; n: number } | undefined;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  return best?.v;
}

/** Monta o `LayoutDef` do grupo a partir do kit do modelo. */
function buildLayout(g: LayoutGroup, id: LayoutId, name: string): void {
  const model = g.model as Analysis;
  const tpl = g.tpl as TextTemplate;
  const kit = model.kit as Kit;
  const roleAt = new Map<number, KitRole>([...kit.roles].map(([r, k]) => [k, r]));
  // o sinal do fim do texto só entra no layout quando o grupo o adotou (`g.cue`)
  const members = kit.members.filter((k) => g.cue !== undefined || roleAt.get(k) !== 'cue');
  const ids = new Map<ObjectId, ObjectId>();
  for (const k of members) {
    const o = model.raw.objects[k] as SceneObject;
    forEachObject([o], (x) => ids.set(x.id, layoutObjectId(id, localOf(x.id))));
  }
  const pseudo: Slide = {
    id: model.id,
    hidden: false,
    background: NO_FILL,
    advance: { onClick: false },
    objects: members.map((k) => model.raw.objects[k] as SceneObject),
  };
  const remapped = remapIds(pseudo, { objects: ids }).objects;
  const objects: SceneObject[] = remapped.map((o, i) => {
    const role = roleAt.get(members[i] as number);
    if (role) {
      g.objectOf.set(role, o.id);
      g.fpOf.set(role, model.fpKit[members[i] as number] as string);
    }
    if (role === 'dialogue' && o.kind === 'shape') {
      const text: TextBody = {
        ...tpl.bodyRest,
        autofit: tpl.autofit,
        paragraphs: [{ ...tpl.para, runs: [{ ...tpl.style, text: SAMPLE_LINE }], endStyle: tpl.style }],
        role: 'dialogue',
      };
      if (g.fontScale !== undefined) text.fontScale = g.fontScale;
      if (g.lineSpaceReduction !== undefined) text.lineSpaceReduction = g.lineSpaceReduction;
      return { ...o, text };
    }
    if (role === 'speaker' && o.kind === 'shape' && o.text) {
      const p0 = o.text.paragraphs[0];
      const run = p0 ? normalizeParagraphRuns(p0.runs).find((r) => r.text.length > 0) : undefined;
      const style = run ? styleOnly(run) : p0?.endStyle;
      if (p0 && style) {
        const { runs: _r, endStyle: _e, ...para } = p0;
        return {
          ...o,
          text: {
            ...o.text,
            paragraphs: [{ ...para, runs: [{ ...style, text: SAMPLE_NAME }], endStyle: style }],
            role: 'speaker',
          },
        };
      }
    }
    if (role === 'icon' && g.portraitSlot && o.alt !== undefined) {
      // o texto alternativo do retrato era o do arquivo do modelo ("Icon Fulano.png"): a vaga é de todos
      const { alt: _a, ...rest } = o;
      return rest as SceneObject;
    }
    return o;
  });
  const slots: LayoutSlot[] = [];
  const slot = (role: KitRole, as: LayoutSlot['role']): void => {
    const object = g.objectOf.get(role);
    if (!object) return;
    const s: LayoutSlot = { role: as, object };
    const t = g.tint.get(role);
    if (t) s.tint = t;
    slots.push(s);
  };
  slot('dialogue', 'dialogue');
  slot('speaker', 'speaker');
  if (g.portraitSlot) slot('icon', 'portrait');
  for (const role of g.objectOf.keys()) if (role.startsWith('deco')) slot(role, 'box');
  // com máquina de escrever, a vaga `advance` ganharia o "aparecer no fim do texto" que o original não
  // tem: o ▶ fica como vaga `box` (some sem fala, recebe a tinta, aparece desde o começo)
  slot('advance', tpl.tw ? 'box' : 'advance');
  // o sinal que entra no fim do texto é a vaga de AVANÇO (some sem fala, recebe a tinta) com entrada própria
  if (g.cue) slot('cue', 'advance');
  const layout: LayoutDef = {
    id,
    name,
    behavior: 'adv',
    objects,
    slots,
  };
  if (tpl.tw) {
    layout.typewriter = { letterMs: tpl.tw.letterMs, custom: tpl.tw.custom };
    if (tpl.tw.delayMs) layout.typewriter.delayMs = tpl.tw.delayMs;
  }
  const cueObject = g.objectOf.get('cue');
  if (g.cue && cueObject) {
    const entrance: LayoutEntrance = { object: cueObject, effect: g.cue.effect, after: 'text' };
    if (g.cue.delayMs) entrance.delayMs = g.cue.delayMs;
    layout.entrances = [entrance];
  }
  g.layout = layout;
}

/**
 * O que um layout NOVO do grupo teria (sem montá-lo): o slide modelo (o kit mais frequente, no lugar mais
 * comum), o texto modelo (tamanho e ênfase mais comuns; o ajuste mais comum), a vaga de retrato, o sinal do fim
 * do texto e a tinta de cada vaga.
 */
function prepareGroup(g: LayoutGroup, tplOf: ReadonlyMap<SlideId, TextTemplate>): void {
  // modelo: o kit mais frequente (peso: quantas peças ele tem), no lugar mais comum (meio ponto)
  const sigOf = (a: Analysis): string =>
    canon(
      [...(a.kit as Kit).roles]
        .map(([r, k]) => [r, a.fpKit[k]])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    );
  const sigs = new Map<string, { n: number; roles: number }>();
  for (const a of g.slides) {
    const k = sigOf(a);
    const c = sigs.get(k);
    if (c) c.n++;
    else sigs.set(k, { n: 1, roles: (a.kit as Kit).roles.size });
  }
  let bestSig = '';
  let bestScore = -1;
  for (const [k, c] of sigs)
    if (c.n * (1 + c.roles) > bestScore) {
      bestScore = c.n * (1 + c.roles);
      bestSig = k;
    }
  const typical = g.slides.filter((a) => sigOf(a) === bestSig);
  const at = (a: Analysis): string => {
    const d = dialogueOf(a);
    return canon([d.x, d.y, d.w].map((v) => Math.round(v * 2) / 2));
  };
  const place = mostCommon(typical.map(at));
  const model = typical.find((a) => at(a) === place) as Analysis;
  g.model = model;
  // o tamanho e a ênfase do texto do modelo são os mais comuns no grupo (as falas encolhidas à mão
  // viram `fit`; a ênfase diferente vai no trecho)
  const base = tplOf.get(model.id) as TextTemplate;
  const styles = g.slides.map((a) => (tplOf.get(a.id) as TextTemplate).style);
  const style: RunStyle = {
    ...withoutEmphasis(base.style),
    size: mostCommon(styles.map((x) => x.size)) ?? base.style.size,
  };
  for (const k of ['bold', 'italic', 'underline', 'strike', 'highlight'] as const) {
    const v = mostCommon(styles.map((x) => x[k]));
    if (v !== undefined) (style as unknown as Record<string, unknown>)[k] = v;
  }
  g.tpl = { ...base, style };
  const autofit = g.tpl.autofit;
  const fit = mostCommon(
    g.slides.map((a) => {
      const t = dialogueOf(a).text as TextBody;
      return t.autofit === autofit ? { f: t.fontScale, l: t.lineSpaceReduction } : { f: undefined, l: undefined };
    }),
  );
  if (fit?.f !== undefined) g.fontScale = fit.f;
  if (fit?.l !== undefined) g.lineSpaceReduction = fit.l;
  // retrato como VAGA se quase todas as imagens do ícone forem exatas (só o asset: `PORTRAIT_AGREEMENT`)
  const icons = g.slides.map((a) => roleObject(a, 'icon')).filter(defined);
  const pm = roleObject(model, 'icon');
  g.portraitSlot =
    portraitAsset(pm, pm) !== null &&
    icons.filter((o) => portraitAsset(o, pm) !== null).length >= PORTRAIT_AGREEMENT * icons.length;
  // o sinal do fim do texto (o "Z"): o do modelo, se a maioria das falas do grupo tem o MESMO
  const cueKey = mostCommon(g.slides.map((a) => a.cue?.key ?? null));
  const sameCue = g.slides.filter((a) => a.cue !== undefined && a.cue.key === cueKey).length;
  if (model.cue && model.cue.key === cueKey && sameCue >= CUE_AGREEMENT * g.slides.length) g.cue = model.cue;
  detectTints(g, [...(model.kit as Kit).roles.keys()]);
}

/**
 * O layout que já existe (`l`, de `adoptLayout`) COBRE o que um layout novo do grupo teria (`c`, de
 * `prepareGroup`): cada peça do kit modelo (fora o sinal que o grupo não adotou) tem no layout o MESMO papel, a
 * mesma impressão e a mesma tinta; a vaga de retrato e o sinal do fim do texto, se o novo teria, o layout tem
 * (o mesmo sinal). O layout pode ter peças A MAIS (elas somem nas falas que não as têm). Sem cobrir, reaproveitar
 * deixaria no palco de cada fala o que o layout não tem (o retrato, a caixa por trás…) — um layout novo é melhor.
 */
function coversKit(l: LayoutGroup, c: LayoutGroup): boolean {
  const model = c.model as Analysis;
  for (const [role, k] of (model.kit as Kit).roles) {
    if (role === 'cue' && !c.cue) continue;
    if (l.fpOf.get(role) !== model.fpKit[k] || l.tint.get(role) !== c.tint.get(role)) return false;
  }
  if (c.portraitSlot && !l.portraitSlot) return false;
  return !c.cue || l.cue?.key === c.cue.key;
}

/**
 * Um layout que o projeto JÁ TEM como GRUPO da detecção, para as falas desta vez o REAPROVEITAREM (compactar de
 * novo — seção a seção, o padrão da janela, ou uma seção e depois o capítulo — não cria outro layout para a MESMA
 * caixa, e mudar a caixa no Slide Mestre continua mudando todas as falas): a CHAVE vem da vaga de fala do layout
 * (a mesma impressão, corpo, parágrafo, estilo e máquina de escrever que `groupKey` tira de um slide) e um grupo
 * de falas desta vez o reaproveita com a caixa (a da 1ª fala dele) a até `COMPACT_POSITION_TOLERANCE_PT` da dela —
 * o mesmo critério que juntaria os dois numa detecção só — e quando o layout COBRE o kit (`coversKit`). Os PAPÉIS do kit vêm das vagas (fala, nome, retrato), da entrada do fim do texto (o
 * sinal), das decorações (vagas `box` que cobrem a caixa, de baixo para cima, como `analyze` numera) e do ▶ que
 * sobra; o que o slide tem diferente do layout (cor sem tinta, lugar do retrato, peça que o layout não tem) vira
 * sobrescrita ou fica no palco, e a sanidade confere tudo slide a slide como num layout novo. `null` = não serve
 * de grupo (outro comportamento, vaga com lado, entrada que não é a do fim do texto, vaga de fala que não é uma
 * forma com um parágrafo de texto, máquina de escrever sem o efeito por letra).
 */
function adoptLayout(l: LayoutDef, stageArea: number): LayoutGroup | null {
  const tops = l.objects ?? [];
  const slots = l.slots ?? [];
  if ((l.behavior ?? 'adv') !== 'adv' || !tops.length || slots.some((s) => s.side !== undefined)) return null;
  const top = new Map(tops.map((o) => [o.id, o] as const));
  const slotOf = new Map(slots.map((s) => [s.object, s] as const));
  const byRole = (role: LayoutSlot['role']): LayoutSlot[] => slots.filter((s) => s.role === role);
  const ds = byRole('dialogue');
  const d = ds.length === 1 ? top.get((ds[0] as LayoutSlot).object) : undefined;
  if (!d || d.kind !== 'shape' || !d.text) return null;
  const { paragraphs, role: _r, autofit, fontScale, lineSpaceReduction, ...bodyRest } = d.text;
  if (paragraphs.length !== 1) return null;
  const { runs, endStyle: _e, ...para } = paragraphs[0] as Paragraph;
  const run = normalizeParagraphRuns(runs).find((r) => r.text.length > 0);
  const tw = l.typewriter;
  if (!run || (tw && (!tw.custom || !(tw.letterMs > 0)))) return null;
  const entrances = l.entrances ?? [];
  if (entrances.length > 1 || entrances.some((x) => x.after !== 'text')) return null;
  const tpl: TextTemplate = {
    bodyRest,
    autofit,
    para,
    style: styleOnly(run),
    tw: tw?.custom ? { custom: tw.custom, letterMs: tw.letterMs, delayMs: tw.delayMs ?? 0 } : null,
  };
  const key = canon({
    fp: fingerprint(d, false),
    bodyRest: tpl.bodyRest,
    autofit: tpl.autofit === 'shape' ? 'shape' : 'fixed',
    para: tpl.para,
    style: withoutSize(withoutEmphasis(tpl.style)),
    tw: tpl.tw,
  });
  const g: LayoutGroup = {
    key,
    slides: [],
    tpl,
    layout: l,
    objectOf: new Map(),
    fpOf: new Map(),
    tint: new Map(),
    portraitSlot: false,
    existing: true,
    seed: d,
  };
  if (fontScale !== undefined) g.fontScale = fontScale;
  if (lineSpaceReduction !== undefined) g.lineSpaceReduction = lineSpaceReduction;
  const assign = (role: KitRole, o: SceneObject): void => {
    g.objectOf.set(role, o.id);
    g.fpOf.set(role, fingerprint(o, false));
    const t = slotOf.get(o.id)?.tint;
    if (t) g.tint.set(role, t);
  };
  const taken = (o: SceneObject): boolean => [...g.objectOf.values()].includes(o.id);
  assign('dialogue', d);
  const one = (role: LayoutSlot['role']): SceneObject | null | undefined => {
    const list = byRole(role);
    if (list.length > 1) return null;
    return list[0] ? top.get(list[0].object) : undefined;
  };
  const speaker = one('speaker');
  const portrait = one('portrait');
  if (speaker === null || portrait === null) return null;
  if (speaker) assign('speaker', speaker);
  if (portrait) {
    assign('icon', portrait);
    g.portraitSlot = true;
    g.portraitObj = portrait;
  }
  const cue = entrances[0];
  if (cue) {
    const o = top.get(cue.object);
    if (!o || slotOf.get(o.id)?.role !== 'advance' || taken(o)) return null;
    assign('cue', o);
    const delayMs = cue.delayMs ?? 0;
    g.cue = {
      index: -1,
      effect: cue.effect,
      delayMs,
      key: canon({ fp: fingerprint(o, false), effect: cue.effect, delayMs }),
    };
  }
  // decorações: vagas `box` que cobrem a caixa, de baixo para cima (a ordem dos objetos do layout)
  let deco = 0;
  for (const o of tops) {
    if (taken(o) || slotOf.get(o.id)?.role !== 'box') continue;
    if (isDecoration(o, boxOf(d), stageArea, false)) assign(`deco${deco++}`, o);
  }
  // o ▶: a vaga de avanço (ou `box`, com máquina de escrever) que sobrou — uma só
  const rest = tops.filter((o) => !taken(o) && ['box', 'advance'].includes(slotOf.get(o.id)?.role ?? ''));
  if (rest.length === 1) assign('advance', rest[0] as SceneObject);
  // o ícone que não é vaga de retrato: um objeto sem vaga com cara de ícone — um só
  if (!portrait) {
    const icons = tops.filter((o) => !taken(o) && !slotOf.has(o.id) && isIconLike(o, stageArea, false));
    if (icons.length === 1) assign('icon', icons[0] as SceneObject);
  }
  return g;
}

/**
 * Nome de um layout NOVO, único no projeto: "Caixa de fala N (do slide X)", com N contando a partir do 1º número
 * que nenhum layout do projeto (nem um desta vez) usa — compactar de novo não repete "Caixa de fala 1".
 */
function layoutNamer(project: Project): (model: SlideId) => string {
  const names = new Set((project.layouts ?? []).map((l) => l.name.trim()));
  let n = 1;
  const used = (head: string): boolean => [...names].some((x) => x === head || x.startsWith(`${head} `));
  return (model) => {
    while (used(`Caixa de fala ${n}`)) n++;
    const placeNo = placeOf(project, model)?.number;
    const name = placeNo !== undefined ? `Caixa de fala ${n} (do slide ${placeNo})` : `Caixa de fala ${n}`;
    names.add(name);
    n++;
    return name;
  };
}

// ---------------------------------------------------------------------------
// Comparação com o original (sanidade)
// ---------------------------------------------------------------------------

/**
 * Corpo de texto na forma de comparação: sem `role`; trechos canônicos; `endStyle` só em parágrafo vazio;
 * tamanho EFETIVO da fonte (o render multiplica pelo `fontScale` do "reduzir o texto" e não recalcula:
 * `none` e `normal` desenham igual com a mesma escala) — a fala encolhida à mão = a fala com `fit`.
 */
const textMemo = new WeakMap<TextBody, unknown>();

function normText(b: TextBody): unknown {
  const hit = textMemo.get(b);
  if (hit !== undefined) return hit;
  const out = computeNormText(b);
  textMemo.set(b, out);
  return out;
}

function computeNormText(b: TextBody): unknown {
  const { role: _r, autofit, fontScale, lineSpaceReduction, ...rest } = b;
  const scale = autofit === 'normal' ? (fontScale ?? 1) : 1;
  const lsr = autofit === 'normal' ? (lineSpaceReduction ?? 0) : 0;
  // tamanho efetivo; negrito/itálico `false` = ausente (padrão)
  const sized = <T extends RunStyle>(r: T): T => {
    const out = { ...r, size: Math.round(r.size * scale * 100) / 100 };
    if (out.bold === false) delete out.bold;
    if (out.italic === false) delete out.italic;
    return out;
  };
  return {
    ...rest,
    autofit: autofit === 'shape' ? 'shape' : 'fixed',
    lineSpaceReduction: round6(lsr),
    paragraphs: b.paragraphs.map((p) => {
      const runs = normalizeParagraphRuns(p.runs).map(sized);
      const filled = runs.some((r) => r.text.length > 0 || r.field !== undefined);
      const { endStyle, runs: _x, ...props } = p;
      // o estilo de fim só aparece num parágrafo VAZIO (o render ignora nos outros)
      return filled || endStyle === undefined ? { ...props, runs } : { ...props, runs, endStyle: sized(endStyle) };
    }),
  };
}

const normMemo = [
  new WeakMap<SceneObject, Record<string, unknown>>(),
  new WeakMap<SceneObject, Record<string, unknown>>(),
];

/** Objeto na forma de comparação (os filhos viram a lista de IDs; ver `compareWithOriginal`). */
function normObject(o: SceneObject, layout: boolean): Record<string, unknown> {
  const memo = normMemo[layout ? 1 : 0] as WeakMap<SceneObject, Record<string, unknown>>;
  const hit = memo.get(o);
  if (hit) return hit;
  const out = computeNormObject(o, layout);
  memo.set(o, out);
  return out;
}

function computeNormObject(o: SceneObject, layout: boolean): Record<string, unknown> {
  const c: Record<string, unknown> = { ...o };
  delete c['id'];
  if (o.kind === 'group') c['children'] = o.children.map((x) => x.id);
  if (c['rot'] === 0) delete c['rot'];
  for (const k of ['flipH', 'flipV', 'hidden'] as const) if (c[k] === false) delete c[k];
  if ((o.kind === 'image' || o.kind === 'media') && o.fill?.type === 'none') delete c['fill'];
  c['name'] = nameShape(o.name);
  if (o.origin) {
    const { shapeId: _s, ...rest } = o.origin;
    c['origin'] = { ...rest, name: nameShape(rest.name) };
  }
  if (layout) {
    delete c['name'];
    delete c['origin'];
    delete c['identity'];
    delete c['alt'];
  }
  if (o.kind === 'shape' && o.text) c['text'] = normText(o.text);
  return c;
}

function normEffect(e: Effect): string {
  const { id: _i, start: _s, iterate, ...rest } = e;
  const out: Record<string, unknown> = { ...rest };
  if (iterate) {
    const ms =
      'ms' in iterate.interval ? iterate.interval.ms : iterate.interval.fraction * effectNaturalDuration(e.behaviors);
    out['iterate'] = { ...iterate, interval: { ms: round6(ms) } };
  }
  return canon(out);
}

function effectTargets(e: Effect): Set<ObjectId> {
  const s = new Set<ObjectId>([e.target.object]);
  for (const b of e.behaviors) if (b.target) s.add(b.target.object);
  return s;
}

/** Os efeitos de um grupo são os mesmos, na mesma ordem entre os que tocam um mesmo objeto. */
function sameGroup(a: EffectGroup, b: EffectGroup): boolean {
  if (a.trigger !== b.trigger || a.effects.length !== b.effects.length) return false;
  const ka = a.effects.map(normEffect);
  const kb = b.effects.map(normEffect);
  const taken = new Array<boolean>(kb.length).fill(false);
  const pos: number[] = [];
  for (const k of ka) {
    const j = kb.findIndex((x, i) => !taken[i] && x === k);
    if (j < 0) return false;
    taken[j] = true;
    pos.push(j);
  }
  const targets = a.effects.map(effectTargets);
  for (let i = 0; i < pos.length; i++)
    for (let k = i + 1; k < pos.length; k++) {
      if ((pos[i] as number) < (pos[k] as number)) continue;
      const ti = targets[i] as Set<ObjectId>;
      if ([...(targets[k] as Set<ObjectId>)].some((x) => ti.has(x))) return false;
    }
  return true;
}

function sameTimeline(a: Timeline | undefined, b: Timeline | undefined): boolean {
  const ma = a?.main ?? [];
  const mb = b?.main ?? [];
  if (ma.length !== mb.length) return false;
  for (let i = 0; i < ma.length; i++) if (!sameGroup(ma[i] as EffectGroup, mb[i] as EffectGroup)) return false;
  const ia = a?.interactive ?? [];
  const ib = b?.interactive ?? [];
  if (ia.length !== ib.length) return false;
  for (let i = 0; i < ia.length; i++) {
    const x = ia[i];
    const y = ib[i];
    if (!x || !y || x.trigger !== y.trigger || (x.restart ?? 'whenNotActive') !== (y.restart ?? 'whenNotActive'))
      return false;
    if (x.groups.length !== y.groups.length) return false;
    for (let k = 0; k < x.groups.length; k++)
      if (!sameGroup(x.groups[k] as EffectGroup, y.groups[k] as EffectGroup)) return false;
  }
  const ba = a?.build && Object.keys(a.build).length ? a.build : undefined;
  const bb = b?.build && Object.keys(b.build).length ? b.build : undefined;
  return deepEqual(ba, bb);
}

/** Comportamento que pode levar o objeto para FORA da caixa dele (movimento, giro, crescimento). */
function grows(b: Behavior): boolean {
  if (b.type === 'animMotion' || b.type === 'animRot') return true;
  if (b.type === 'animScale') {
    const big = (v: [number, number] | undefined): boolean => !!v && (v[0] > 1 || v[1] > 1);
    return b.by !== undefined || big(b.from) || big(b.to);
  }
  if (b.type === 'anim') {
    if (['ppt_x', 'ppt_y', 'r', 'style.rotation'].includes(b.attr)) return true;
    if (b.attr !== 'ppt_w' && b.attr !== 'ppt_h') return false;
    const values = [b.from, b.to, b.by, ...(b.keyframes ?? []).map((k) => k.value)].filter((v) => v !== undefined);
    const shrinking = (v: unknown): boolean => {
      if (v === 0) return true;
      if (typeof v !== 'string') return false;
      const m = /^#ppt_[wh](?:\*([0-9.]+))?$/.exec(v.replace(/\s+/g, ''));
      return !!m && (m[1] === undefined || Number(m[1]) <= 1);
    };
    return b.by !== undefined || !values.every(shrinking) || (b.keyframes ?? []).some((k) => k.fmla !== undefined);
  }
  return false;
}

function movingTargets(s: Slide): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const tl = s.timeline;
  const groups = [...(tl?.main ?? []), ...(tl?.interactive ?? []).flatMap((q) => q.groups)];
  for (const g of groups)
    for (const e of g.effects) {
      if (!e.behaviors.some(grows) && !(e.repeat !== undefined && e.behaviors.some((b) => b.type === 'anim'))) continue;
      for (const t of effectTargets(e)) out.add(t);
    }
  return out;
}

const HUGE: Rect = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 };

/** Largura média CONSERVADORA de um caractere, em frações do tamanho da fonte (para estimar o transbordo). */
const CHAR_WIDTH_EM = 0.7;
/** Altura de linha conservadora, em frações do tamanho da fonte. */
const LINE_HEIGHT_EM = 1.3;

/**
 * Para onde o texto de uma forma pode TRANSBORDAR da caixa (estimativa conservadora, sem medir no DOM):
 * `none` quando cabe com folga; sem quebra de linha e linha longa = `any`; senão a direção da âncora.
 * Ajuste "forma" (a caixa cresce com o texto) e "reduzir o texto" não transbordam.
 */
function textSpill(o: ShapeObject, t: TextBody): 'none' | 'down' | 'up' | 'both' | 'any' {
  if (t.autofit === 'shape' || t.autofit === 'normal') return 'none';
  const w = o.w - t.insets.l - t.insets.r;
  const h = o.h - t.insets.t - t.insets.b;
  if (w <= 0 || h <= 0) return 'any';
  const scale = t.fontScale ?? 1;
  let height = 0;
  for (const p of t.paragraphs) {
    const sizes = p.runs.map((r) => r.size);
    const size = Math.max(p.endStyle?.size ?? 0, ...sizes, 1) * scale;
    const text = p.runs.map((r) => r.text).join('');
    for (const line of text.split('\n')) {
      const width = line.length * CHAR_WIDTH_EM * size;
      if (!t.wrap && width > w) return 'any';
      height += Math.max(1, Math.ceil(width / w)) * size * LINE_HEIGHT_EM;
    }
  }
  if (height <= h) return 'none';
  return t.anchor === 't' ? 'down' : t.anchor === 'b' ? 'up' : 'both';
}

function inflate(r: Rect, m: number): Rect {
  return { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Alvo de CLIQUE (o que o player pode ampliar no toque): clique próprio, gatilho de sequência, link de trecho. */
function clickable(o: SceneObject, triggers: ReadonlySet<ObjectId>): boolean {
  if (o.on?.click?.length || triggers.has(o.id)) return true;
  return o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.link?.click?.length));
}

/**
 * Bordas CONSERVADORAS de um objeto de topo (para "estes dois se sobrepõem?"): a caixa transformada com
 * os filhos, mais contorno, sombra, brilho e folga; texto com quebra pode transbordar na vertical (vai
 * do topo ao fim do palco), sem quebra ou vertical para qualquer lado (o palco inteiro); alvo de clique =
 * também a caixa do toque AMPLIADO (`touchReach`); objeto que se mexe (movimento/giro/crescimento na
 * timeline, ou alvo do mundo) e reflexo/3D = o palco inteiro.
 */
function looseBounds(
  top: SceneObject,
  stage: { w: number; h: number },
  moving: ReadonlySet<ObjectId>,
  touch: {
    readonly reach: number;
    readonly triggers: ReadonlySet<ObjectId>;
    readonly layout: (id: ObjectId) => boolean;
  },
): Rect {
  let whole = false;
  let out: Rect | null = null;
  const visit = (chain: SceneObject[]): void => {
    const o = chain[chain.length - 1] as SceneObject;
    if (moving.has(o.id)) whole = true;
    const effects = 'effects' in o ? o.effects : undefined;
    if (effects?.reflection || effects?.scene3d) whole = true;
    let m = COMPACT_OVERLAP_MARGIN_PT;
    const line = 'line' in o ? o.line : undefined;
    if (line) m += line.width;
    if (effects?.outerShadow) m += effects.outerShadow.dist + effects.outerShadow.blur;
    if (effects?.glow) m += effects.glow.radius;
    const box = worldBounds(chain as Placement[]);
    let r = inflate(box, m);
    if (touch.reach > 0 && !touch.layout(o.id) && clickable(o, touch.triggers)) {
      const w = Math.max(box.w, touch.reach);
      const h = Math.max(box.h, touch.reach);
      r = union(r, { x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h });
    }
    if (o.kind === 'shape' && hasText(o)) {
      const t = o.text as TextBody;
      const spill = textSpill(o, t);
      if (spill === 'any' || (t.vert !== undefined && t.vert !== 'horz') || t.rot) whole = true;
      else if (spill === 'down') r = { x: r.x, y: r.y, w: r.w, h: Math.max(stage.h - r.y, r.h) };
      else if (spill === 'up') r = { x: r.x, y: 0, w: r.w, h: r.y + r.h };
      else if (spill === 'both') r = { x: r.x, y: 0, w: r.w, h: Math.max(stage.h, r.y + r.h) };
    }
    if ((o.kind === 'shape' || o.kind === 'group') && o.raster?.box) whole = true;
    out = out ? union(out, r) : r;
    if (o.kind === 'group') for (const c of o.children) visit([...chain, c]);
  };
  visit([top]);
  return whole || !out ? HUGE : out;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Compara o palco RESOLVIDO de um slide compactado com o ORIGINAL (já com os IDs trocados pelo
 * mapeamento da proposta). Igualdade profunda, A MENOS DE (cada item com o porquê):
 * 1. `text.role` (o layout marca a vaga — plano V07);
 * 2. nome, origem, identidade e texto alternativo dos objetos de LAYOUT (são do modelo; o ID já é outro);
 * 3. vaga de layout OCULTA que o original não tem (o resolvedor esconde a vaga sem nome/retrato/fala);
 * 4. `origin.shapeId` (rastro do PowerPoint: o objeto fundido fica com o da base);
 * 5. `id` e `start` dos efeitos (rastreabilidade e interface: os tempos são absolutos) e o intervalo
 *    do `iterate` em fração × a duração natural = em ms (FORMATO §7.3);
 * 6. ordem dos efeitos de um grupo entre efeitos de alvos DIFERENTES (tempos absolutos);
 * 7. ordem de desenho entre objetos de topo que NÃO se sobrepõem (bordas conservadoras: `looseBounds`; um
 *    alvo de clique conta com a caixa do toque AMPLIADO — `touchReach`: a ampliação do player depende de
 *    quem está por cima);
 * 8. trechos na forma canônica do editor (`normalizeParagraphRuns`: trechos vizinhos iguais juntos) e o
 *    `endStyle` de parágrafo com texto (o render só usa o de parágrafo vazio);
 * 9. valores padrão escritos ou não (`rot: 0`, `flipH/flipV/hidden: false`, preenchimento `none` de imagem).
 */
export function compareWithOriginal(expected: Slide, resolved: Slide, opts: CompareOptions): StageDifference[] {
  const diffs: StageDifference[] = [];
  const { objects: eo, timeline: et, background: eb, ...ef } = expected;
  const { objects: ro, timeline: rt, background: rb, ...rf } = resolved;
  if (!deepEqual(ef, rf)) {
    const keys = [...new Set([...Object.keys(ef), ...Object.keys(rf)])].filter(
      (k) => !deepEqual((ef as Record<string, unknown>)[k], (rf as Record<string, unknown>)[k]),
    );
    diffs.push({ kind: 'slide', keys, detail: `campos do slide diferentes: ${keys.join(', ')}` });
  }
  if (!deepEqual(eb, rb)) diffs.push({ kind: 'background', detail: 'plano de fundo diferente' });
  const em = new Map<ObjectId, SceneObject>();
  forEachObject(eo, (o) => em.set(o.id, o));
  const rm = new Map<ObjectId, SceneObject>();
  const ignored = new Set<ObjectId>();
  forEachObject(ro, (o, anc) => {
    rm.set(o.id, o);
    const hiddenLayout = opts.isLayoutObject(o.id) && !em.has(o.id) && (o.hidden || anc.some((x) => ignored.has(x.id)));
    if (hiddenLayout) ignored.add(o.id);
  });
  for (const [id, e] of em) {
    const r = rm.get(id);
    if (!r) {
      diffs.push({ kind: 'missing', id, detail: `o objeto ${id} sumiu` });
      continue;
    }
    const layout = opts.isLayoutObject(id);
    const a = normObject(e, layout);
    const b = normObject(r, layout);
    if (!deepEqual(a, b)) {
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !deepEqual(a[k], b[k]));
      diffs.push({ kind: 'object', id, keys, detail: `${id} diferente em ${keys.join(', ')}` });
    }
  }
  for (const id of rm.keys())
    if (!em.has(id) && !ignored.has(id)) diffs.push({ kind: 'extra', id, detail: `objeto a mais: ${id}` });
  // ordem de desenho: só pares que se sobrepõem
  const rTop = ro.filter((o) => !ignored.has(o.id) && em.has(o.id));
  const posR = new Map(rTop.map((o, i) => [o.id, i] as const));
  const eTop = eo.filter((o) => posR.has(o.id));
  const moving = new Set([...movingTargets(expected), ...(opts.moving ?? [])]);
  // o alcance do toque vale para os alvos do PALCO: um objeto de layout só SOBE na ordem (vai por cima de
  // tudo), então só GANHA área de ampliação — o caso documentado no CONTRACT
  const touch = {
    reach: opts.touchReach ?? 0,
    triggers: new Set((expected.timeline?.interactive ?? []).map((q) => q.trigger)),
    layout: opts.isLayoutObject,
  };
  const bounds = new Map<ObjectId, Rect>();
  const boundsOf = (o: SceneObject): Rect => {
    let b = bounds.get(o.id);
    if (!b) bounds.set(o.id, (b = looseBounds(o, opts.stage, moving, touch)));
    return b;
  };
  for (let i = 0; i < eTop.length; i++)
    for (let k = i + 1; k < eTop.length; k++) {
      const a = eTop[i] as SceneObject;
      const b = eTop[k] as SceneObject;
      if ((posR.get(a.id) as number) < (posR.get(b.id) as number)) continue;
      if (overlaps(boundsOf(a), boundsOf(b)))
        diffs.push({
          kind: 'order',
          id: a.id,
          other: b.id,
          detail: `ordem de desenho trocada entre objetos que se sobrepõem: ${a.id} e ${b.id}`,
        });
    }
  if (!sameTimeline(et, rt)) diffs.push({ kind: 'timeline', detail: 'animações diferentes' });
  return diffs;
}

// ---------------------------------------------------------------------------
// Proposta por slide (com a sanidade)
// ---------------------------------------------------------------------------

interface BaseState {
  readonly id: SlideId;
  /** O slide CRU da base como fica (proposto ou o original). */
  readonly slide: Slide;
  /** Impressões (com nome) dos objetos de topo da base — o palco que os dependentes herdam. */
  readonly fps: readonly string[];
  readonly layout: LayoutId | null;
  /** Índices (em `slide.objects`) das peças da fala que a base ainda tem (base que ficou como está). */
  readonly kit: ReadonlySet<number>;
}

interface Built {
  slide: Slide;
  /** O original com os IDs novos (= o que o resolvido tem de mostrar). */
  expected: Slide;
  merged: Map<ObjectId, ObjectId>;
  /** Índice de topo no slide → índice de topo na base (objetos de palco herdados). */
  stagePairs: Map<number, number>;
  ownTop: number;
  stageTop: number;
  /** Índices de topo do original que ficaram no PALCO (não foram para o layout). */
  stage: number[];
  guardedOwn: number;
  speaker?: CharacterId;
  /** Objetos de topo do original que foram para o layout. */
  kitMapped: Set<number>;
}

interface Settled {
  slide: Slide;
  diffs: StageDifference[];
}

interface Engine {
  readonly doc: EditorDoc;
  readonly ctx: ResolveContext;
  readonly proposed: Map<SlideId, Slide>;
  /** O documento com o que já foi proposto (proposto ?? cru). */
  readonly resolver: SlideResolver;
  /** O documento ORIGINAL (o palco de antes de um vizinho que já é vinculado é o resolvido dele). */
  readonly original: SlideResolver;
  readonly guard: WorldGuard;
  readonly layoutIds: Set<ObjectId>;
  readonly chars: CharacterTable;
  readonly groupOf: Map<SlideId, LayoutGroup>;
  /** `touchReachPt` do projeto (a ordem de desenho perto de um alvo de clique conta). */
  readonly touchReach: number;
}

function lineFor(e: Engine, a: Analysis, g: LayoutGroup): { line: DialogueLine; speaker?: CharacterId } | string {
  const tpl = g.tpl as TextTemplate;
  const dlg = dialogueOf(a);
  const ex = extractLine(dlg.text as TextBody, tpl, g.fontScale, g.lineSpaceReduction);
  if (typeof ex === 'string') return ex;
  const line: DialogueLine = { runs: ex.runs };
  if (ex.fit) line.fit = ex.fit;
  if (!g.objectOf.has('speaker')) return { line };
  const text = labelText(a);
  if (text === undefined) return { line };
  const name = text.trim();
  if (!name) {
    line.name = text;
    return { line };
  }
  const ch = e.chars.byKey.get(charKey(name, speakerColor(a)));
  if (!ch) return 'personagem não encontrado para a etiqueta';
  line.speaker = ch.id;
  if (ch.name !== text) line.name = text;
  if (g.portraitSlot) {
    const asset = portraitAsset(roleObject(a, 'icon'), portraitModel(g));
    if (asset && asset !== ch.icon) {
      const key = e.chars.expressions.get(ch.id)?.get(asset);
      if (key) line.expression = key;
    }
  }
  return { line, speaker: ch.id };
}

/** Tira da timeline (já com os IDs novos) o efeito por letra que o layout sintetiza. */
function withoutTypewriter(tl: Timeline | undefined, dialogue: ObjectId): Timeline | undefined {
  const g = tl?.main[0];
  if (!tl || !g || g.trigger !== 'auto') return tl;
  const k = g.effects.findIndex(
    (e) =>
      e.target.object === dialogue &&
      e.target.paragraphs === undefined &&
      e.target.chars === undefined &&
      !e.target.background &&
      e.class === 'entr' &&
      e.iterate?.type === 'letter' &&
      !e.iterate.backwards,
  );
  if (k < 0) return tl;
  const effects = g.effects.filter((_, i) => i !== k);
  const main = effects.length ? [{ ...g, effects }, ...tl.main.slice(1)] : tl.main.slice(1);
  const out: Timeline = { ...tl, main };
  if (!main.length && !out.interactive?.length && !(out.build && Object.keys(out.build).length)) return undefined;
  return out;
}

/** Tira da timeline (já com os IDs novos) a entrada do sinal do fim do texto, que o layout sintetiza. */
function withoutEntrance(tl: Timeline | undefined, object: ObjectId): Timeline | undefined {
  const g = tl?.main[0];
  if (!tl || !g || g.trigger !== 'auto') return tl;
  const k = g.effects.findIndex((e) => e.target.object === object && e.class === 'entr' && !e.iterate);
  if (k < 0) return tl;
  const effects = g.effects.filter((_, i) => i !== k);
  const main = effects.length ? [{ ...g, effects }, ...tl.main.slice(1)] : tl.main.slice(1);
  const out: Timeline = { ...tl, main };
  if (!main.length && !out.interactive?.length && !(out.build && Object.keys(out.build).length)) return undefined;
  return out;
}

function build(
  e: Engine,
  a: Analysis,
  base: BaseState | null,
  mode: CompactMode,
  unmerge: ReadonlySet<number>,
): Built | string {
  const objects = a.raw.objects;
  const merged = new Map<ObjectId, ObjectId>();
  const kitMapped = new Set<number>();
  const g = e.groupOf.get(a.id);
  let line: DialogueLine | undefined;
  let speaker: CharacterId | undefined;
  if (mode === 'layout') {
    if (!a.kit || !g?.layout) return a.kitWhy ?? 'sem layout para a caixa';
    const lo = new Map((g.layout.objects ?? []).map((o) => [o.id, o] as const));
    for (const [role, k] of a.kit.roles) {
      const target = g.objectOf.get(role);
      if (!target || unmerge.has(k) || a.fpKit[k] !== g.fpOf.get(role)) {
        if (role === 'dialogue') return 'a caixa de fala não bate com a do layout';
        continue;
      }
      // a vaga de retrato só mostra a imagem EXATA do personagem: o ícone recortado fica no palco
      if (role === 'icon' && g.portraitSlot && portraitAsset(objects[k], portraitModel(g)) === null) continue;
      // o sinal do fim do texto só se for o MESMO do layout (impressão, efeito e atraso)
      if (role === 'cue' && a.cue?.key !== g.cue?.key) continue;
      mapSubtree(objects[k] as SceneObject, lo.get(target) as SceneObject, merged);
      kitMapped.add(k);
    }
    const l = lineFor(e, a, g);
    if (typeof l === 'string') return l;
    line = l.line;
    speaker = l.speaker;
  }
  const stage: number[] = [];
  objects.forEach((_, i) => {
    if (!kitMapped.has(i)) stage.push(i);
  });
  const stagePairs = new Map<number, number>();
  let removed: ObjectId[] = [];
  if (base) {
    const bObjects = base.slide.objects;
    const xs = stage.map((i) => (a.guarded[i] || unmerge.has(i) ? `#${objects[i]?.id}` : (a.fpStage[i] as string)));
    const bs = base.fps.map((fp, j) => (fp.startsWith('#') ? `#b${j}` : fp));
    const pairs = lcs(xs, bs, (i, j) =>
      localOf((objects[stage[i] as number] as SceneObject).id) === localOf((bObjects[j] as SceneObject).id) ? 1 : 0,
    );
    const pairedB = new Set<number>();
    for (const [i, j] of pairs) {
      const xi = stage[i] as number;
      stagePairs.set(xi, j);
      pairedB.add(j);
      mapSubtree(objects[xi] as SceneObject, bObjects[j] as SceneObject, merged);
    }
    removed = bObjects.filter((_, j) => !pairedB.has(j)).map((o) => o.id);
  }
  const own = stage.filter((i) => !stagePairs.has(i));
  const expected = merged.size ? remapIds(a.raw, { objects: merged }) : a.raw;
  const { objects: eObjects, timeline, background, ...fields } = expected;
  let tl = timeline;
  if (mode === 'layout' && g?.tpl?.tw) tl = withoutTypewriter(tl, g.objectOf.get('dialogue') as ObjectId);
  const cueAt = a.kit?.roles.get('cue');
  const cueObject = g?.objectOf.get('cue');
  if (mode === 'layout' && cueAt !== undefined && kitMapped.has(cueAt) && cueObject !== undefined)
    tl = withoutEntrance(tl, cueObject);
  const slide: Slide = { ...fields, background, objects: own.map((i) => eObjects[i] as SceneObject) };
  if (tl) slide.timeline = tl;
  if (base) {
    const same = deepEqual(a.raw.background, viewBackground(e, base));
    slide.inherits = same ? { from: base.id } : { from: base.id, ownBackground: true };
    if (same) slide.background = NO_FILL;
    if (removed.length) slide.removed = removed;
  }
  const inherited = base ? base.layout : null;
  // passo: o layout da cadeia fica (sem fala, as vagas somem sozinhas)
  const want = mode === 'layout' ? (g?.layout?.id ?? null) : mode === 'step' ? inherited : null;
  if (want !== inherited) slide.layout = want;
  if (line) slide.line = line;
  const out: Built = {
    slide,
    expected,
    merged,
    stagePairs,
    ownTop: own.length,
    stageTop: stage.length,
    stage,
    guardedOwn: own.filter((i) => a.guarded[i]).length,
    kitMapped,
  };
  if (speaker !== undefined) out.speaker = speaker;
  return out;
}

/** Fundo resolvido da base (o que um dependente sem `ownBackground` herda). */
function viewBackground(e: Engine, base: BaseState): Fill {
  return e.resolver.resolve(e.ctx, base.id).slide.background;
}

function propValue(o: SceneObject, key: OverrideKey): unknown {
  const v = (o as unknown as Record<string, unknown>)[key];
  if (v !== undefined) return v;
  switch (key) {
    case 'rot':
      return 0;
    case 'flipH':
    case 'flipV':
    case 'hidden':
      return false;
    case 'text':
    case 'line':
      return null;
    case 'fill':
      return NO_FILL;
    default:
      return undefined;
  }
}

function sameProp(key: OverrideKey, a: SceneObject, b: SceneObject): boolean {
  if (key === 'text' && a.kind === 'shape' && b.kind === 'shape')
    return deepEqual(a.text ? normText(a.text) : undefined, b.text ? normText(b.text) : undefined);
  const va = propValue(a, key);
  const vb = propValue(b, key);
  if (key === 'fill' && a.kind !== 'shape') return deepEqual(va ?? NO_FILL, vb ?? NO_FILL);
  return deepEqual(va, vb);
}

/**
 * A cadeia de `slide` (ele, a base, a base da base…) já esconde `id` de propósito? (a sobrescrita `hidden` mais
 * perto decide; `removed` em qualquer um = some). É o que o verificador lê como "o autor tirou o retrato".
 */
function chainHides(e: Engine, slide: Slide, id: ObjectId): boolean {
  let s: Slide | undefined = slide;
  for (let n = 0; s && n <= 64; n++) {
    if (s.removed?.includes(id)) return true;
    const h = s.overrides?.[id]?.hidden;
    if (h !== undefined) return h;
    const from: SlideId | undefined = s.inherits?.from;
    s = from === undefined ? undefined : (e.proposed.get(from) ?? rawSlide(e.doc, from) ?? undefined);
  }
  return false;
}

/**
 * O "oráculo": resolve o candidato, acrescenta as sobrescritas que faltam (chaves de `OVERRIDABLE_KEYS`
 * cujo valor no resolvido difere do original), tira o objeto do LAYOUT que o original não tem, resolve de
 * novo e compara com o original. O objeto do layout que o original não tem SAI do slide (`removed`) num
 * dependente — ninguém herda de um dependente (falas irmãs): o resolvido fica sem ele, como o original, e o
 * Morph do runtime não o vê (um oculto de mesmo ID que no anterior seria casado por ele) —; numa base (que
 * pode ganhar dependentes que o têm) ele fica OCULTO por sobrescrita. A vaga de RETRATO que o original não tem
 * fica explícita mesmo quando o resolvido já a esconde por falta de imagem (personagem sem ícone): o retrato
 * não aparece nessas falas se o personagem ganhar ícone depois, e o verificador não acusa `vn.portraitMissing`.
 */
function settle(e: Engine, a: Analysis, built: Built): Settled {
  const id = a.id;
  e.proposed.set(id, built.slide);
  const first = e.resolver.resolve(e.ctx, id);
  let r = first.slide;
  const portraits = new Set(
    (first.layout?.slots ?? []).filter((s) => s.role === 'portrait').map((s) => s.object as ObjectId),
  );
  const dependent = built.slide.inherits !== undefined;
  const exp = new Map<ObjectId, SceneObject>();
  forEachObject(built.expected.objects, (o) => exp.set(o.id, o));
  const ownIds = new Set<ObjectId>();
  forEachObject(built.slide.objects, (o) => ownIds.add(o.id));
  const ov: Record<ObjectId, ObjectOverride> = {};
  const extraRemoved: ObjectId[] = [];
  const isTop = new Set(r.objects.map((o) => o.id));
  forEachObject(r.objects, (o) => {
    if (ownIds.has(o.id)) return;
    const t = exp.get(o.id);
    if (!t) {
      if (e.layoutIds.has(o.id)) {
        const explicit = !o.hidden || (portraits.has(o.id) && !chainHides(e, built.slide, o.id));
        if (explicit && isTop.has(o.id)) {
          if (dependent) extraRemoved.push(o.id);
          else ov[o.id] = { ...ov[o.id], hidden: true };
        }
      } else if (isTop.has(o.id)) extraRemoved.push(o.id);
      return;
    }
    if (t.kind !== o.kind) return;
    for (const k of OVERRIDABLE_KEYS) {
      if (!overrideApplies(o.kind, k) || sameProp(k, o, t)) continue;
      const v = propValue(t, k);
      if (v === undefined) continue;
      (ov[o.id] ??= {})[k] = v as never;
    }
  });
  let slide = built.slide;
  if (Object.keys(ov).length || extraRemoved.length) {
    slide = { ...slide };
    if (Object.keys(ov).length) slide.overrides = { ...slide.overrides, ...ov };
    if (extraRemoved.length) slide.removed = [...(slide.removed ?? []), ...extraRemoved];
    if (slide.inherits === undefined && slide.layout === undefined) {
      // sobrescrita sem herança nem layout não vale: não há o que sobrescrever
      e.proposed.delete(id);
      return { slide, diffs: [{ kind: 'slide', detail: 'sobrescrita sem base nem layout' }] };
    }
    e.proposed.set(id, slide);
    r = e.resolver.resolve(e.ctx, id).slide;
  }
  const diffs = compareWithOriginal(built.expected, r, {
    stage: e.ctx.stage,
    isLayoutObject: (x) => e.layoutIds.has(x),
    moving: e.guard.movers,
    touchReach: e.touchReach,
  });
  return { slide, diffs };
}

interface Accepted {
  built: Built;
  slide: Slide;
  mode: CompactMode;
  notes: string[];
}

/**
 * Vizinhos na ordem do CAPÍTULO (as seções em sequência: a navegação sequencial atravessa seções, FORMATO
 * §5.2) — o Morph de entrada e o de saída são conferidos contra o original.
 */
interface Neighbors {
  /** O slide anterior como está agora (proposto ou o original) e o mapeamento dele (antigo → novo). */
  readonly prev?: Neighbor;
  /** O seguinte, idem (ainda o original quando vem depois na mesma rodada: o par é conferido de novo nele). */
  readonly next?: Neighbor;
}

interface Neighbor {
  readonly id: SlideId;
  readonly merged: ReadonlyMap<ObjectId, ObjectId>;
}

/** Anterior/seguinte de cada slide na ordem do capítulo (seções concatenadas). */
function chapterNeighbors(project: Project): Map<SlideId, { prev?: SlideId; next?: SlideId }> {
  const out = new Map<SlideId, { prev?: SlideId; next?: SlideId }>();
  for (const c of project.chapters) {
    const order = c.sections.flatMap((s) => s.slides);
    order.forEach((id, i) => {
      const nb: { prev?: SlideId; next?: SlideId } = {};
      if (i > 0) nb.prev = order[i - 1] as SlideId;
      if (i + 1 < order.length) nb.next = order[i + 1] as SlideId;
      out.set(id, nb);
    });
  }
  return out;
}

/**
 * Efeitos de um slide que valem para o objeto de topo INTEIRO (a chave do alvo é o próprio ID na timeline do
 * runtime — `timeline.ts`, `targetKeys`): sem parágrafos, letras nem fundo, e sem iteração por letra/palavra
 * num objeto com texto (essa vira uma chave por letra e o objeto em si continua visível).
 */
function wholeObjectEffects(s: Slide): { main: Effect[]; interactive: Effect[] } {
  const tops = new Map(s.objects.map((o) => [o.id, o] as const));
  const whole = (e: Effect): boolean => {
    const o = tops.get(e.target.object);
    if (!o || e.target.background || e.target.paragraphs !== undefined || e.target.chars !== undefined) return false;
    return !e.iterate || e.iterate.type === 'element' || !(o.kind === 'shape' && hasText(o));
  };
  const tl = s.timeline;
  return {
    main: (tl?.main ?? []).flatMap((g) => g.effects.filter(whole)),
    interactive: (tl?.interactive ?? []).flatMap((q) => q.groups.flatMap((g) => g.effects.filter(whole))),
  };
}

/**
 * A visibilidade que o RUNTIME usa para planejar o Morph (`game-runtime.ts`: `prev.view.get(id) ?
 * visibleIn(prev) : visibleIn(novo)`): um ID que existe no slide ANTERIOR vale pela visibilidade dele lá —
 * inclusive para o objeto de mesmo ID no novo (o normal depois de fundir: herdado ou do layout), mesmo que
 * no novo ele esteja oculto por sobrescrita —; um ID só do novo vale pela amostra t=0 dele (entrada que ainda
 * não começou = oculto). Sem mundo (o mesmo nos dois lados da comparação). O anterior é visto no FIM da
 * sequência principal (a última entrada/saída do objeto inteiro decide; entrada só numa sequência
 * interativa = não disparada, oculto).
 */
function morphVisibility(from: Slide, to: Slide): (id: ObjectId) => boolean {
  const end = new Map<ObjectId, boolean>();
  const fx = wholeObjectEffects(from);
  for (const o of from.objects) end.set(o.id, !o.hidden);
  const lastMain = new Map<ObjectId, Effect>();
  for (const e of fx.main) lastMain.set(e.target.object, e);
  const firstInteractive = new Map<ObjectId, Effect>();
  for (const e of fx.interactive) if (!firstInteractive.has(e.target.object)) firstInteractive.set(e.target.object, e);
  for (const o of from.objects) {
    if (o.hidden) continue;
    const last = lastMain.get(o.id);
    if (last) end.set(o.id, last.class !== 'exit');
    else if (firstInteractive.get(o.id)?.class === 'entr') end.set(o.id, false);
  }
  const start = new Map<ObjectId, boolean>();
  const tx = wholeObjectEffects(to);
  const first = new Map<ObjectId, Effect>();
  for (const e of [...tx.main, ...tx.interactive]) if (!first.has(e.target.object)) first.set(e.target.object, e);
  for (const o of to.objects) start.set(o.id, !o.hidden && first.get(o.id)?.class !== 'entr');
  return (id) => (end.has(id) ? end.get(id) === true : start.get(id) === true);
}

function morphPairs(
  from: Slide,
  to: Slide,
  mapFrom: (id: ObjectId) => ObjectId,
  mapTo: (id: ObjectId) => ObjectId,
): Set<string> {
  return new Set(planMorph(from, to, morphVisibility(from, to)).pairs.map((p) => `${mapFrom(p.from)}>${mapTo(p.to)}`));
}

/**
 * O Morph de entrada (anterior → este) e o de saída (este → seguinte), quando a transição é Morph, casam
 * os MESMOS objetos que no original (`planMorph` do runtime, com os IDs novos)? Devolve os IDs (novos)
 * deste slide que entram em pares diferentes — fundir muda o nome (nome automático) ou dá o mesmo ID, e
 * o Morph casa por ID, identidade, nome e conteúdo.
 */
/** O palco resolvido, ou `null` se o slide não resolve (vizinho com herança quebrada: a integridade acusa). */
function resolvedOrNull(r: SlideResolver, ctx: ResolveContext, id: SlideId): Slide | null {
  try {
    return r.resolve(ctx, id).slide;
  } catch {
    return null;
  }
}

function morphMismatches(e: Engine, a: Analysis, built: Built, nb: Neighbors): ObjectId[] {
  const out = new Set<ObjectId>();
  const mapX = (id: ObjectId): ObjectId => built.merged.get(id) ?? id;
  const same = (id: ObjectId): ObjectId => id;
  const now = e.resolver.resolve(e.ctx, a.id).slide;
  const prev = nb.prev;
  if (prev && a.raw.transition?.type === 'morph') {
    const before = resolvedOrNull(e.original, e.ctx, prev.id);
    if (before) {
      const want = morphPairs(before, a.raw, (id) => prev.merged.get(id) ?? id, mapX);
      const got = morphPairs(e.resolver.resolve(e.ctx, prev.id).slide, now, same, same);
      for (const k of want) if (!got.has(k)) out.add(k.split('>')[1] as ObjectId);
      for (const k of got) if (!want.has(k)) out.add(k.split('>')[1] as ObjectId);
    }
  }
  const next = nb.next;
  const after = next !== undefined ? resolvedOrNull(e.original, e.ctx, next.id) : null;
  if (next && after && after.transition?.type === 'morph') {
    const want = morphPairs(a.raw, after, mapX, (id) => next.merged.get(id) ?? id);
    const got = morphPairs(now, e.resolver.resolve(e.ctx, next.id).slide, same, same);
    for (const k of want) if (!got.has(k)) out.add(k.split('>')[0] as ObjectId);
    for (const k of got) if (!want.has(k)) out.add(k.split('>')[0] as ObjectId);
  }
  return [...out];
}

/**
 * Tenta o slide no modo dado: proposta → oráculo → diferenças (palco e Morph com os vizinhos) → recuo
 * (desfunde o objeto de palco que o resolvido não reproduz, o que ficou por baixo de um próprio que o
 * cobria, ou o que o Morph casaria diferente) até não haver diferença.
 */
function attempt(e: Engine, a: Analysis, base: BaseState | null, mode: CompactMode, nb: Neighbors): Accepted | string {
  const unmerge = new Set<number>();
  let why = 'diferença no palco';
  for (let n = 0; n < MAX_ATTEMPTS; n++) {
    const built = build(e, a, base, mode, unmerge);
    if (typeof built === 'string') return built;
    const { slide, diffs } = settle(e, a, built);
    // objeto (novo) → índice de topo no original, entre os fundidos com a base
    const xOf = (id: ObjectId): number | undefined => {
      for (const [xi, j] of built.stagePairs) {
        let hit = false;
        forEachObject([base?.slide.objects[j] as SceneObject], (o) => {
          if (o.id === id) hit = true;
        });
        if (hit) return xi;
      }
      return undefined;
    };
    let progress = false;
    let fatal = false;
    const undo = (id: ObjectId): boolean => {
      if (e.layoutIds.has(id)) return false;
      const xi = xOf(id);
      if (xi === undefined || unmerge.has(xi)) return false;
      unmerge.add(xi);
      return true;
    };
    if (!diffs.length) {
      const morph = morphMismatches(e, a, built, nb);
      if (!morph.length) return { built, slide, mode, notes: [] };
      why = 'o Morph com o slide vizinho casaria objetos diferentes';
      for (const id of morph) {
        if (undo(id)) progress = true;
        else fatal = true;
      }
    } else {
      why = diffs[0]?.detail ?? why;
      const cueAt = a.kit?.roles.get('cue');
      const cueMapped = cueAt !== undefined && built.kitMapped.has(cueAt) && !unmerge.has(cueAt);
      const cueObject = e.groupOf.get(a.id)?.objectOf.get('cue');
      for (const d of diffs) {
        // o sinal do fim do texto no layout não reproduz este slide (o tempo não bateu, ou um objeto do
        // palco o cobria — no layout ele iria por cima de tudo): ele fica no palco do slide, com a entrada dele
        const cueDiff =
          d.kind === 'timeline' ||
          ((d.kind === 'order' || d.kind === 'object') && (d.id === cueObject || d.other === cueObject));
        if (cueMapped && cueDiff && cueAt !== undefined && !unmerge.has(cueAt)) {
          unmerge.add(cueAt);
          progress = true;
          continue;
        }
        if (d.kind === 'object' && d.id && undo(d.id)) {
          progress = true;
          continue;
        }
        // `id` estava por baixo no original e ficou por cima (é próprio): o de cima (`other`) desfunde
        if (d.kind === 'order' && d.id && d.other && !e.layoutIds.has(d.id) && undo(d.other)) {
          progress = true;
          continue;
        }
        fatal = true;
      }
    }
    if (fatal || !progress) return why;
  }
  return why;
}

// ---------------------------------------------------------------------------
// Detecção (a função pública)
// ---------------------------------------------------------------------------

/** Menus, títulos, minigames e desafios ficam como estão (e cortam a sequência). */
function outsideSequences(s: Slide): boolean {
  return s.kind === 'system' || s.kind === 'minigame' || s.module !== undefined || s.challenge !== undefined;
}

/** Impressões (com nome) dos objetos de topo de um slide-base, com os protegidos únicos. */
function baseState(e: Engine, id: SlideId, slide: Slide, kit: ReadonlySet<number>): BaseState {
  return {
    id,
    slide,
    fps: slide.objects.map((o) =>
      isGuarded(o, e.guard) ? `#${o.id}` : fingerprint(o, true, SCENERY_AREA * e.ctx.stage.w * e.ctx.stage.h),
    ),
    layout: slide.layout ?? null,
    kit,
  };
}

function sectionBytes(doc: EditorDoc, ref: CompactSectionRef, proposed: ReadonlyMap<SlideId, Slide>): number {
  const sec = findSection(doc.project, ref.chapter, ref.section);
  const slides = (sec?.slides ?? []).map((id) => proposed.get(id) ?? (rawSlide(doc, id) as Slide));
  const file: SectionFile = { format: FORMAT_ID, chapter: ref.chapter, section: ref.section, slides };
  return bytesOf(file);
}

interface Pending {
  a: Analysis;
  acc: Accepted;
  role: 'base' | 'dependent';
  base?: SlideId;
}

/** Tenta `a` como DEPENDENTE de `base` (caixa no layout; senão, como objeto). `null` = não entra na sequência. */
function asDependent(
  e: Engine,
  a: Analysis,
  base: BaseState,
  minShared: number,
  kitless: string | undefined,
  nb: Neighbors,
): Accepted | null {
  const notes: string[] = [];
  if (!deepEqual(a.raw.background, viewBackground(e, base))) return null;
  const baseShared = base.fps.filter((f, j) => !f.startsWith('#') && !base.kit.has(j)).length;
  const modes: readonly CompactMode[] = a.speech ? ['layout', 'objects'] : ['step'];
  for (const mode of modes) {
    if (mode === 'layout' && (!a.kit || !e.groupOf.has(a.id))) {
      notes.push(a.kitWhy ?? kitless ?? 'sem layout para a caixa');
      continue;
    }
    const r = attempt(e, a, base, mode, nb);
    if (typeof r === 'string') {
      if (mode === 'layout') notes.push(r);
      continue;
    }
    // só o PALCO conta (as peças da fala de um e de outro não)
    const shared = [...r.built.stagePairs.keys()].filter((i) => !a.kitTops.has(i)).length;
    const mine = r.built.stage.filter((i) => !a.kitTops.has(i) && !a.guarded[i]).length;
    if (shared < minShared * Math.max(mine, 1) || shared < minShared * Math.max(baseShared, 1)) return null;
    return { ...r, notes: mode === 'objects' ? notes : [] };
  }
  return null;
}

/**
 * Proposta de compactação das seções pedidas (padrão: todas). Exige o projeto INTEIRO carregado (os
 * alvos do mundo vêm de todos os slides): sem isso, lança. Não muda `doc`.
 */
export function detectCompaction(doc: EditorDoc, opts: CompactDetectOptions = {}): CompactionProposal {
  if (!isFullyLoaded(doc)) throw new Error('Carregue o projeto inteiro antes de procurar falas para compactar.');
  const project = doc.project;
  const minShared = opts.minShared ?? COMPACT_MIN_SHARED;
  const refs: CompactSectionRef[] = opts.sections
    ? [...opts.sections]
    : project.chapters.flatMap((c) => c.sections.map((s) => ({ chapter: c.id, section: s.id })));
  const guard = worldGuardOf(doc);
  const dependents = buildDependentsIndex(Object.values(doc.slides));

  // 1. análise dos slides (kit de fala de cada um)
  const lists: Analysis[][] = [];
  const skipped = new Map<SlideId, string>();
  for (const ref of refs) {
    const sec = findSection(project, ref.chapter, ref.section);
    if (!sec) throw new Error(`Seção inexistente: ${ref.chapter}/${ref.section}`);
    const list: Analysis[] = [];
    for (const id of sec.slides) {
      const raw = rawSlide(doc, id);
      if (!raw) continue;
      const linked = hasF5Fields(raw) || dependents.has(id);
      if (linked)
        skipped.set(id, hasF5Fields(raw) ? 'o slide já é vinculado ou tem fala de layout' : 'outro slide herda deste');
      // o slide já vinculado (ou base) também CORTA a sequência: sem isso, procurar de novo num projeto
      // compactado ligava falas que não são vizinhas na faixa (as de fora de uma sequência às de outra)
      list.push(
        linked || outsideSequences(raw)
          ? {
              id,
              raw,
              fpStage: [],
              fpKit: [],
              guarded: [],
              speech: false,
              kit: null,
              kitTops: new Set(),
              outside: true,
            }
          : analyze(doc, id, raw, guard),
      );
    }
    lists.push(list);
  }

  // 2. grupos de layout (pela caixa de fala: corpo, estilo do texto e máquina de escrever; lugares a
  // até `COMPACT_POSITION_TOLERANCE_PT` um do outro no mesmo grupo — o resto vira sobrescrita por fala)
  const clusters: LayoutGroup[] = [];
  const byKey = new Map<string, LayoutGroup[]>();
  const tplOf = new Map<SlideId, TextTemplate>();
  const kitless = new Map<SlideId, string>();
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= COMPACT_POSITION_TOLERANCE_PT;
  const nearBox = (m: Rect, d: Rect): boolean => near(m.x, d.x) && near(m.y, d.y) && near(m.w, d.w);
  const newGroup = (key: string, slides: Analysis[]): LayoutGroup => ({
    key,
    slides,
    objectOf: new Map(),
    fpOf: new Map(),
    tint: new Map(),
    portraitSlot: false,
  });
  for (const list of lists)
    for (const a of list) {
      if (!a.kit) continue;
      const tpl = textTemplateOf(a.raw, dialogueOf(a));
      if (typeof tpl === 'string') {
        kitless.set(a.id, tpl);
        continue;
      }
      tplOf.set(a.id, tpl);
      const key = groupKey(a, tpl);
      const d = dialogueOf(a);
      const same = byKey.get(key) ?? [];
      byKey.set(key, same);
      let g = same.find((c) => nearBox(dialogueOf(c.slides[0] as Analysis), d));
      if (!g) {
        g = newGroup(key, []);
        same.push(g);
        clusters.push(g);
      }
      g.slides.push(a);
    }
  // as falas com a fonte MAIOR que a mais comum do grupo não cabem no layout dele (`fit` só encolhe): quando
  // são ≥ `COMPACT_MIN_LAYOUT_LINES`, viram um grupo (um layout) próprio — sem isso a 2ª passada (procurar de
  // novo no compactado) as juntava num layout novo. Os grupos novos vão para o FIM (os IDs dos outros ficam).
  const sizeOf = (a: Analysis): number => (tplOf.get(a.id) as TextTemplate).style.size;
  const effectiveSize = (a: Analysis): number => {
    const t = dialogueOf(a).text as TextBody;
    return sizeOf(a) * (t.autofit === 'normal' ? (t.fontScale ?? 1) : 1);
  };
  for (const c of [...clusters]) {
    let g = c;
    while (g.slides.length >= COMPACT_MIN_LAYOUT_LINES) {
      const size = mostCommon(g.slides.map(sizeOf)) as number;
      const big = new Set(g.slides.filter((a) => effectiveSize(a) > size + 1e-6));
      const keep = g.slides.filter((a) => !big.has(a));
      if (big.size < COMPACT_MIN_LAYOUT_LINES || keep.length < COMPACT_MIN_LAYOUT_LINES) break;
      g.slides.splice(0, g.slides.length, ...keep);
      const split = newGroup(g.key, [...big]);
      clusters.push(split);
      g = split;
    }
  }
  // os layouts que o projeto JÁ TEM (compactar de novo — seção a seção, ou uma seção e depois o capítulo): um
  // grupo com a caixa perto da de um deles (mesma chave) o REAPROVEITA quando ele cobre o kit que um layout novo
  // das mesmas falas teria e a fonte cabe (o tamanho do texto modelo dele, ou menor: vira `fit`); um grupo menor
  // que `COMPACT_MIN_LAYOUT_LINES` (que não ganharia layout) usa o 1º perto dele. Sem nenhum que sirva, o grupo
  // ganha um layout novo e completo, como numa detecção só (o layout da vez anterior pode não ter o retrato, a
  // caixa por trás…: deixaria essas peças no palco de cada fala)
  const stageArea = project.stage.w * project.stage.h;
  const adopted: LayoutGroup[] = [];
  for (const l of project.layouts ?? []) {
    const g = adoptLayout(l, stageArea);
    if (g) adopted.push(g);
  }
  if (adopted.length)
    for (const c of [...clusters]) {
      const seeds = adopted.filter(
        (s) => s.key === c.key && nearBox(s.seed as ShapeObject, dialogueOf(c.slides[0] as Analysis)),
      );
      if (!seeds.length) continue;
      let target = c.slides.length < COMPACT_MIN_LAYOUT_LINES ? seeds[0] : undefined;
      if (!target) {
        prepareGroup(c, tplOf);
        const size = (c.tpl as TextTemplate).style.size;
        target = seeds.find((s) => coversKit(s, c) && size <= (s.tpl as TextTemplate).style.size + 1e-6);
      }
      if (!target) continue;
      target.slides.push(...c.slides);
      clusters.splice(clusters.indexOf(c), 1);
    }
  // os reaproveitados vêm antes (os IDs dos novos não mudam por eles); um layout novo só para uma caixa usada em
  // ≥ `COMPACT_MIN_LAYOUT_LINES` falas
  clusters.unshift(...adopted.filter((g) => g.slides.length > 0));
  const isGroup = (g: LayoutGroup): boolean => g.existing === true || g.slides.length >= COMPACT_MIN_LAYOUT_LINES;
  const groups = clusters.filter(isGroup);
  const groupOf = new Map<SlideId, LayoutGroup>();
  for (const g of clusters) {
    if (isGroup(g)) for (const a of g.slides) groupOf.set(a.id, g);
    else
      for (const a of g.slides)
        kitless.set(a.id, `caixa desse jeito em menos de ${COMPACT_MIN_LAYOUT_LINES} falas: fica como objeto`);
  }
  const takenLayouts = new Set((project.layouts ?? []).map((l) => l.id));
  const nameOf = layoutNamer(project);
  groups.forEach((g) => {
    if (g.existing) {
      // reaproveitado: o kit, a fala modelo, a tinta e o retrato são os do layout (`adoptLayout`)
      g.model = g.slides[0] as Analysis;
      return;
    }
    prepareGroup(g, tplOf);
    const model = g.model as Analysis;
    const id = uniqueSlug('fala', takenLayouts);
    takenLayouts.add(id);
    buildLayout(g, id, nameOf(model.id));
  });
  const chars = buildCharacters(project, groups, charactersInUse(doc));
  for (const id of unsafeEnrichments(doc, chars.enriched)) dropEnrichment(chars, id, project);
  const projectChars = project.characters.map((c) => chars.enriched.get(c.id) ?? c);
  const newLayouts = groups.filter((g) => !g.existing).map((g) => g.layout as LayoutDef);
  const ctx: ResolveContext = {
    stage: project.stage,
    characters: [...projectChars, ...chars.created],
    layouts: [...(project.layouts ?? []), ...newLayouts],
  };
  const layoutIds = new Set<ObjectId>();
  for (const l of ctx.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutIds.add(o.id));
  const proposed = new Map<SlideId, Slide>();
  const resolver = createSlideResolver((id) => proposed.get(id) ?? rawSlide(doc, id) ?? undefined);
  const original = createSlideResolver((id) => rawSlide(doc, id) ?? undefined);
  const touchReach = touchReachPt(project);
  const e: Engine = { doc, ctx, proposed, resolver, original, guard, layoutIds, chars, groupOf, touchReach };

  // 3. sequências e propostas, seção a seção
  const slides: SlideCompaction[] = [];
  const sequences: CompactSequence[] = [];
  const reports: SectionCompactionReport[] = [];
  const layoutUse = new Map<LayoutId, number>();
  const charUse = new Map<CharacterId, number>();
  const around = chapterNeighbors(project);
  /** Mapeamento (antigo → novo) de cada slide proposto até aqui (todas as seções). */
  const mergedOf = new Map<SlideId, ReadonlyMap<ObjectId, ObjectId>>();
  const none: ReadonlyMap<ObjectId, ObjectId> = new Map();
  const neighbors = (id: SlideId): Neighbors => {
    const at = around.get(id);
    const nb: { prev?: Neighbor; next?: Neighbor } = {};
    if (at?.prev !== undefined) nb.prev = { id: at.prev, merged: mergedOf.get(at.prev) ?? none };
    if (at?.next !== undefined) nb.next = { id: at.next, merged: mergedOf.get(at.next) ?? none };
    return nb;
  };
  refs.forEach((ref, ri) => {
    const list = lists[ri] as Analysis[];
    const sec = findSection(project, ref.chapter, ref.section);
    const leftOut: LeftOut[] = [];
    for (const id of sec?.slides ?? []) {
      const why = skipped.get(id);
      if (why) leftOut.push({ slide: id, code: 'alreadyLinked', detail: why });
    }
    const pending: Pending[] = [];
    const runs: SlideId[][] = [];
    const unchanged = new Map<SlideId, string>();
    let base: BaseState | null = null;
    let run: SlideId[] = [];
    for (const a of list) {
      // menus, títulos, minigames e desafios ficam como estão e cortam a sequência
      if (a.outside) {
        if (run.length) runs.push(run);
        run = [];
        base = null;
        continue;
      }
      if (base) {
        const acc = asDependent(e, a, base, minShared, kitless.get(a.id), neighbors(a.id));
        if (acc) {
          proposed.set(a.id, acc.slide);
          mergedOf.set(a.id, acc.built.merged);
          run.push(a.id);
          pending.push({ a, acc, role: 'dependent', base: base.id });
          continue;
        }
        proposed.delete(a.id);
      }
      // nova base: a caixa vira o layout, ou o slide fica como está (e ainda pode ter dependentes)
      if (run.length) runs.push(run);
      let acc: Accepted | null = null;
      let why = a.kitWhy ?? kitless.get(a.id) ?? 'sem layout para a caixa';
      if (a.speech && a.kit && groupOf.has(a.id)) {
        const r = attempt(e, a, null, 'layout', neighbors(a.id));
        if (typeof r === 'string') why = r;
        else acc = r;
      }
      if (acc) {
        proposed.set(a.id, acc.slide);
        mergedOf.set(a.id, acc.built.merged);
        pending.push({ a, acc, role: 'base' });
        base = baseState(e, a.id, acc.slide, new Set());
      } else {
        proposed.delete(a.id);
        if (a.speech) unchanged.set(a.id, why);
        base = baseState(e, a.id, a.raw, a.kitTops);
      }
      run = [a.id];
    }
    if (run.length) runs.push(run);
    const seqOf = new Map<SlideId, number>();
    for (const r of runs) {
      if (r.length < 2) continue;
      const index = sequences.length;
      sequences.push({ chapter: ref.chapter, section: ref.section, base: r[0] as SlideId, slides: r });
      for (const id of r) seqOf.set(id, index);
    }
    let dependentsN = 0;
    let layoutBases = 0;
    let layoutSingles = 0;
    let objectMode = 0;
    let steps = 0;
    let protectedN = 0;
    const metadata = { alt: 0, name: 0, origin: 0 };
    for (const p of pending) {
      const seq = seqOf.get(p.a.id);
      if (p.acc.mode === 'step') steps++;
      else if (p.role === 'dependent') dependentsN++;
      else if (seq !== undefined) layoutBases++;
      else layoutSingles++;
      if (p.acc.mode === 'objects') objectMode++;
      protectedN += p.acc.built.guardedOwn;
      const slide = p.acc.slide;
      const resolved = resolver.resolve(ctx, p.a.id);
      const layout = resolved.layout?.id;
      if (layout !== undefined) layoutUse.set(layout, (layoutUse.get(layout) ?? 0) + 1);
      const speaker = p.acc.built.speaker;
      if (speaker !== undefined) charUse.set(speaker, (charUse.get(speaker) ?? 0) + 1);
      const lost = lostMetadata(p.a.raw, resolved.slide, p.acc.built.merged);
      for (const k of ['alt', 'name', 'origin'] as const) metadata[k] += lost[k];
      slides.push({
        id: p.a.id,
        chapter: ref.chapter,
        section: ref.section,
        sequence: seq ?? -1,
        role: p.role,
        ...(p.base !== undefined ? { base: p.base } : {}),
        mode: p.acc.mode,
        ...(layout !== undefined ? { layout } : {}),
        ...(speaker !== undefined ? { speaker } : {}),
        slide,
        merged: Object.fromEntries(p.acc.built.merged),
        counts: {
          inherited: p.acc.built.stagePairs.size,
          own: p.acc.built.ownTop,
          overrides: slide.overrides ? Object.keys(slide.overrides).length : 0,
          removed: slide.removed?.length ?? 0,
          protected: p.acc.built.guardedOwn,
        },
        bytes: { before: bytesOf(p.a.raw), after: bytesOf(slide) },
        lost,
        notes: p.acc.notes,
      });
    }
    for (const [id, why] of unchanged)
      if (!seqOf.has(id)) leftOut.push({ slide: id, code: 'notCompacted', detail: why });
    reports.push({
      chapter: ref.chapter,
      section: ref.section,
      slides: sec?.slides.length ?? 0,
      speech: list.filter((a) => a.speech).length,
      compacted: pending.length - steps,
      steps,
      dependents: dependentsN,
      layoutBases,
      layoutSingles,
      unchangedBases: [...unchanged.keys()].filter((id) => seqOf.has(id)).length,
      objectMode,
      sequences: runs.filter((r) => r.length > 1).length,
      leftOut,
      protected: protectedN,
      lost: metadata,
      bytes: { before: sectionBytes(doc, ref, new Map()), after: sectionBytes(doc, ref, proposed) },
    });
  });

  // 4. o projeto: só os layouts e personagens usados (variantes renumeradas sem buracos); `redirects` dos fundidos
  const usedLayouts = newLayouts.filter((l) => layoutUse.has(l.id));
  const reusedLayouts = groups.filter((g) => g.existing && layoutUse.has((g.layout as LayoutDef).id));
  const { characters: usedChars, variantOf } = renumberCharacters(
    project,
    chars.created.filter((c) => charUse.has(c.id)),
    chars.names,
  );
  const redirects: Record<ObjectId, ObjectId> = {};
  if (opts.redirects === 'merged') for (const s of slides) Object.assign(redirects, s.merged);
  // os que já existem e ganham o retrato (só os que falam desta vez)
  const richOf = (c: Character): Character | undefined => (charUse.has(c.id) ? chars.enriched.get(c.id) : undefined);
  const next: Project = {
    ...project,
    characters: [...project.characters.map((c) => richOf(c) ?? c), ...usedChars],
  };
  if (usedLayouts.length) next.layouts = [...(project.layouts ?? []), ...usedLayouts];
  if (Object.keys(redirects).length)
    next.redirects = { ...project.redirects, objects: { ...project.redirects?.objects, ...redirects } };
  return {
    sections: reports,
    slides,
    sequences,
    layouts: [
      ...usedLayouts.map((layout) => ({
        layout,
        model: (groups.find((g) => g.layout === layout)?.model as Analysis).id,
        slides: layoutUse.get(layout.id) ?? 0,
      })),
      ...reusedLayouts.map((g) => {
        const layout = g.layout as LayoutDef;
        return { layout, model: (g.model as Analysis).id, slides: layoutUse.get(layout.id) ?? 0, existing: true };
      }),
    ],
    characters: [
      ...project.characters
        .filter((c) => charUse.has(c.id))
        .map((c) => {
          const rich = richOf(c);
          return rich
            ? { character: rich, existing: true, lines: charUse.get(c.id) ?? 0, before: c }
            : { character: c, existing: true, lines: charUse.get(c.id) ?? 0 };
        }),
      ...usedChars.map((c) => {
        const main = variantOf.get(c.id);
        return {
          character: c,
          existing: false,
          lines: charUse.get(c.id) ?? 0,
          ...(main !== undefined ? { variantOf: main } : {}),
        };
      }),
    ],
    redirects,
    project: next,
  };
}

// ---------------------------------------------------------------------------
// Aplicar (puro) e conferir de novo
// ---------------------------------------------------------------------------

/** O documento depois da proposta (puro, congelado) — o que a V07 grava numa entrada de desfazer. */
export function applyProposal(doc: EditorDoc, proposal: CompactionProposal): EditorDoc {
  const slides: Record<SlideId, Slide> = { ...doc.slides };
  for (const s of proposal.slides) slides[s.id] = freeze(s.slide, true);
  // F6 (L01): o documento leva também as tabelas e os scripts lidos (`data`/`files`)
  return { ...doc, project: freeze(proposal.project, true), slides };
}

/**
 * A parte da proposta que é de ALGUMAS seções, sobre o projeto de AGORA (`project`: o que outras partes já
 * aplicaram fica) — a V07 aplica uma entrada de desfazer por seção. Leva os slides, as sequências e os
 * relatórios dessas seções; os layouts e personagens que os slides delas USAM e o projeto ainda não tem; e os
 * `redirects` dos objetos fundidos nelas. As sequências nunca atravessam seções (a base é da seção), então a
 * parte é uma proposta completa: confira com `verifyProposal`, `verifyProposalWorld` e `mergedWorldTargets`
 * sobre o documento de AGORA antes de aplicar (o Morph com a seção vizinha é conferido de novo ali). Os
 * layouts e personagens novos ficam no projeto na ORDEM da proposta inteira: aplicadas todas as partes, em
 * qualquer ordem, o documento é o MESMO de aplicar tudo de uma vez (slides e projeto).
 */
export function sliceProposal(
  proposal: CompactionProposal,
  refs: readonly CompactSectionRef[],
  project: Project,
): CompactionProposal {
  const want = new Set(refs.map((r) => `${r.chapter}\u0000${r.section}`));
  const inSlice = (x: { chapter: ChapterId; section: SectionId }): boolean =>
    want.has(`${x.chapter}\u0000${x.section}`);
  const index = new Map<number, number>();
  const sequences: CompactSequence[] = [];
  proposal.sequences.forEach((q, i) => {
    if (!inSlice(q)) return;
    index.set(i, sequences.length);
    sequences.push(q);
  });
  const slides = proposal.slides
    .filter(inSlice)
    .map((s) => (s.sequence < 0 ? s : { ...s, sequence: index.get(s.sequence) ?? -1 }));
  const usedLayouts = new Set(slides.map((s) => s.layout).filter(defined));
  const usedChars = new Set(slides.map((s) => s.speaker).filter(defined));
  const haveLayouts = new Set((project.layouts ?? []).map((l) => l.id));
  const haveChars = new Set(project.characters.map((c) => c.id));
  const layouts = proposal.layouts.filter((l) => usedLayouts.has(l.layout.id));
  const characters = proposal.characters.filter((c) => usedChars.has(c.character.id));
  // um layout/personagem de MESMO ID e outro conteúdo no projeto de agora = a proposta é de outro documento
  for (const l of layouts) {
    const now = project.layouts?.find((x) => x.id === l.layout.id);
    if ((now && !deepEqual(now, l.layout)) || (!now && l.existing))
      throw new Error(`O layout "${l.layout.name}" mudou depois da proposta: procure as falas de novo.`);
  }
  for (const c of characters) {
    const now = project.characters.find((x) => x.id === c.character.id);
    if (now && !deepEqual(now, c.character) && !(c.before && deepEqual(now, c.before)))
      throw new Error(`O personagem "${c.character.name}" mudou depois da proposta: procure as falas de novo.`);
  }
  const redirects: Record<ObjectId, ObjectId> = {};
  for (const s of slides)
    for (const [from, to] of Object.entries(s.merged)) if (from in proposal.redirects) redirects[from] = to;
  // os layouts e personagens NOVOS da proposta ficam, no projeto, na ORDEM da proposta inteira (os que outras
  // partes já puseram e os desta), depois dos outros: aplicar seção por seção dá o MESMO projeto que tudo de
  // uma vez, em qualquer ordem de seções
  const inOrder = <T extends { id: string }>(now: readonly T[], all: readonly T[], add: readonly T[]): T[] => {
    const mine = new Set(all.map((x) => x.id));
    // o que já está no projeto fica como está (só muda de lugar); o desta parte entra
    const present = new Map<string, T>([...add, ...now].map((x) => [x.id, x] as const));
    return [
      ...now.filter((x) => !mine.has(x.id)),
      ...all.flatMap((x) => {
        const v = present.get(x.id);
        return v ? [v] : [];
      }),
    ];
  };
  const next: Project = { ...project };
  const addLayouts = layouts.map((l) => l.layout).filter((l) => !haveLayouts.has(l.id));
  if (addLayouts.length)
    next.layouts = inOrder(
      project.layouts ?? [],
      // só os NOVOS: um layout que já existia (reaproveitado) fica no lugar dele
      proposal.layouts.filter((l) => !l.existing).map((l) => l.layout),
      addLayouts,
    );
  const addChars = characters.map((c) => c.character).filter((c) => !haveChars.has(c.id));
  if (addChars.length)
    next.characters = inOrder(
      project.characters,
      proposal.characters.filter((c) => !c.existing).map((c) => c.character),
      addChars,
    );
  // os que já existem e ganham o retrato: no lugar deles (uma vez — a parte seguinte já o acha com o retrato)
  const rich = new Map(
    characters
      .filter(
        (c) =>
          c.before &&
          deepEqual(
            project.characters.find((x) => x.id === c.character.id),
            c.before,
          ),
      )
      .map((c) => [c.character.id, c.character] as const),
  );
  if (rich.size) next.characters = (next.characters ?? project.characters).map((c) => rich.get(c.id) ?? c);
  if (Object.keys(redirects).length)
    next.redirects = { ...project.redirects, objects: { ...project.redirects?.objects, ...redirects } };
  return {
    sections: proposal.sections.filter(inSlice),
    slides,
    sequences,
    layouts: layouts.map((l) => ({ ...l, slides: slides.filter((s) => s.layout === l.layout.id).length })),
    characters: characters.map((c) => ({ ...c, lines: slides.filter((s) => s.speaker === c.character.id).length })),
    redirects,
    project: next,
  };
}

export interface ProposalCheck {
  readonly slide: SlideId;
  readonly diffs: readonly StageDifference[];
}

/**
 * Sanidade INDEPENDENTE da proposta: aplica, resolve cada slide compactado com um resolvedor novo e
 * compara com o original (IDs trocados pelo `merged` do slide). Devolve só os que diferem (vazio = ok).
 */
export function verifyProposal(doc: EditorDoc, proposal: CompactionProposal): ProposalCheck[] {
  const after = applyProposal(doc, proposal);
  const guard = worldGuardOf(doc);
  const ctx: ResolveContext = {
    stage: after.project.stage,
    characters: after.project.characters,
    layouts: after.project.layouts,
  };
  const layoutIds = new Set<ObjectId>();
  for (const l of after.project.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutIds.add(o.id));
  const resolver = createSlideResolver((id) => after.slides[id]);
  // o palco de ANTES de cada slide é o resolvido no documento original (um vizinho já vinculado — outra
  // seção compactada antes — mostra o palco dele, não só os objetos próprios)
  const before = createSlideResolver((id) => doc.slides[id]);
  const ctx0: ResolveContext = {
    stage: doc.project.stage,
    characters: doc.project.characters,
    layouts: doc.project.layouts,
  };
  const out: ProposalCheck[] = [];
  for (const s of proposal.slides) {
    const original = resolvedOrNull(before, ctx0, s.id) ?? (rawSlide(doc, s.id) as Slide);
    const expected = remapIds(original, { objects: new Map(Object.entries(s.merged)) });
    let diffs: StageDifference[];
    try {
      diffs = compareWithOriginal(expected, resolver.resolve(ctx, s.id).slide, {
        stage: ctx.stage,
        isLayoutObject: (id) => layoutIds.has(id),
        moving: guard.movers,
        touchReach: touchReachPt(doc.project),
      });
    } catch (err) {
      diffs = [{ kind: 'slide', detail: `não resolve: ${(err as Error).message}` }];
    }
    if (diffs.length) out.push({ slide: s.id, diffs });
  }
  // Morph: cada par vizinho (na ordem do CAPÍTULO, atravessando seções) com transição Morph casa os
  // mesmos objetos
  const mergedOf = new Map(proposal.slides.map((s) => [s.id, new Map(Object.entries(s.merged))] as const));
  const touched = new Set(proposal.slides.map((s) => s.id));
  for (const c of doc.project.chapters) {
    const order = c.sections.flatMap((sec) => sec.slides);
    order.forEach((id, i) => {
      const prev = i > 0 ? order[i - 1] : undefined;
      if (prev === undefined || (!touched.has(id) && !touched.has(prev))) return;
      const a0 = resolvedOrNull(before, ctx0, prev);
      const b0 = resolvedOrNull(before, ctx0, id);
      if (!a0 || !b0 || b0.transition?.type !== 'morph') return;
      const ma = mergedOf.get(prev);
      const mb = mergedOf.get(id);
      const want = morphPairs(
        a0,
        b0,
        (x) => ma?.get(x) ?? x,
        (x) => mb?.get(x) ?? x,
      );
      const got = morphPairs(
        resolver.resolve(ctx, prev).slide,
        resolver.resolve(ctx, id).slide,
        (x) => x,
        (x) => x,
      );
      const lost = [...want].filter((k) => !got.has(k));
      const extra = [...got].filter((k) => !want.has(k));
      if (!lost.length && !extra.length) return;
      const diff: StageDifference = {
        kind: 'morph',
        detail: `o Morph de ${prev} para ${id} casa outros objetos (${[...lost, ...extra].slice(0, 3).join(', ')})`,
      };
      const hit = out.find((x) => x.slide === id);
      if (hit) (hit.diffs as StageDifference[]).push(diff);
      else out.push({ slide: id, diffs: [diff] });
    });
  }
  return out;
}

export interface WorldCheckOptions {
  /** Semente do mundo sorteado (`createRng`). Padrão `'v07a'`. */
  readonly seed?: string;
  /** Quantos slides propostos sortear (padrão: TODOS, na ordem). */
  readonly samples?: number;
}

/** Imagem efetiva de um objeto sem o mundo (`image`, ou forma com preenchimento de imagem). */
function ownImage(o: SceneObject): AssetId | undefined {
  if (o.kind === 'image') return o.image.asset;
  if ((o.kind === 'shape' || o.kind === 'media') && o.fill?.type === 'image') return o.fill.image.asset;
  return undefined;
}

/** Estado EFETIVO de um objeto com o mundo aplicado (o que `show`/`hide`/`setText`/`setPos`/`setImage` mudam). */
function worldEffective(world: WorldState, o: SceneObject): Record<string, unknown> {
  const w = effectiveOverrideOf(world, o);
  return {
    visible: w?.visible ?? !o.hidden,
    text: w?.text ?? (o.kind === 'shape' ? plainText(o.text) : undefined),
    x: w?.x ?? o.x,
    y: w?.y ?? o.y,
    image: w?.image ?? ownImage(o),
  };
}

/**
 * Sanidade com um MUNDO SORTEADO (PLANO_F5 V07: a régua antes de aplicar). Sorteia um estado de mundo
 * (visível, pose, texto, imagem) para CADA alvo do mundo do projeto — por ID e por identidade, os de todos
 * os slides e layouts — e, nos slides propostos, confere que o estado EFETIVO de cada objeto do original
 * (ID trocado pelo `merged`) é o mesmo no resolvido: com o mundo do jogo e com o de um SAVE ANTIGO (as
 * chaves passadas pelos `redirects` da proposta, como o player faz ao carregar). Puro; devolve só os
 * slides com diferença (vazio = ok).
 */
export function verifyProposalWorld(
  doc: EditorDoc,
  proposal: CompactionProposal,
  opts: WorldCheckOptions = {},
): ProposalCheck[] {
  const rng = createRng(opts.seed ?? 'v07a');
  const targets = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  for (const s of Object.values(doc.slides)) collectWorldTargets(s, targets);
  for (const l of doc.project.layouts ?? []) collectLayoutWorldTargets(l, targets);
  const assets = Object.keys(doc.project.assets);
  const entry = (): WorldOverride => {
    // todo alvo ganha um estado (nunca vazio): a visibilidade sempre; pose, texto e imagem às vezes
    const w: WorldOverride = { visible: rng.next() < 0.5 };
    if (rng.next() < 0.6) {
      w.x = rng.int(0, Math.round(doc.project.stage.w));
      w.y = rng.int(0, Math.round(doc.project.stage.h));
    }
    if (rng.next() < 0.3) w.text = `mundo ${rng.int(0, 99)}`;
    if (assets.length && rng.next() < 0.2) w.image = rng.pick(assets);
    return w;
  };
  const world: WorldState = { objects: {}, identities: {} };
  for (const id of [...targets.objects].sort()) world.objects[id] = entry();
  for (const k of [...targets.identities].sort()) world.identities[k] = entry();
  // o save antigo: o mundo gravado nos IDs de antes, que o player passa pelos `redirects.objects`
  const old: WorldState = { objects: {}, identities: world.identities };
  for (const [k, v] of Object.entries(world.objects)) old.objects[proposal.redirects[k] ?? k] = v;
  const after = applyProposal(doc, proposal);
  const ctx: ResolveContext = {
    stage: after.project.stage,
    characters: after.project.characters,
    layouts: after.project.layouts,
  };
  const resolver = createSlideResolver((id) => after.slides[id]);
  const before = createSlideResolver((id) => doc.slides[id]);
  const ctx0: ResolveContext = {
    stage: doc.project.stage,
    characters: doc.project.characters,
    layouts: doc.project.layouts,
  };
  const picked =
    opts.samples === undefined
      ? proposal.slides
      : Array.from({ length: Math.min(opts.samples, proposal.slides.length) }, () =>
          rng.pick(proposal.slides as SlideCompaction[]),
        );
  const out: ProposalCheck[] = [];
  const seen = new Set<SlideId>();
  for (const s of picked) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const now = new Map<ObjectId, SceneObject>();
    try {
      forEachObject(resolver.resolve(ctx, s.id).slide.objects, (o) => now.set(o.id, o));
    } catch (err) {
      out.push({ slide: s.id, diffs: [{ kind: 'slide', detail: `não resolve: ${(err as Error).message}` }] });
      continue;
    }
    const diffs: StageDifference[] = [];
    const original = resolvedOrNull(before, ctx0, s.id) ?? (rawSlide(doc, s.id) as Slide);
    forEachObject(original.objects, (o) => {
      const id = s.merged[o.id] ?? o.id;
      const neu = now.get(id);
      if (!neu) {
        diffs.push({ kind: 'world', id, detail: `o objeto ${id} sumiu` });
        return;
      }
      const want = worldEffective(world, o);
      for (const [label, w] of [
        ['jogo', world],
        ['save antigo', old],
      ] as const) {
        const got = worldEffective(w, neu);
        if (deepEqual(got, want)) continue;
        const keys = Object.keys(want).filter((k) => !deepEqual(want[k], got[k]));
        diffs.push({
          kind: 'world',
          id,
          keys,
          detail: `${id}: estado efetivo diferente com o mundo (${label}): ${keys.join(', ')}`,
        });
      }
    });
    if (diffs.length) out.push({ slide: s.id, diffs });
  }
  return out;
}

/**
 * Objetos que a proposta FUNDIU e que o mundo alcança (tem de ser sempre vazio — regra do mundo), conferidos
 * no documento `doc` (o de AGORA, na V07: as seções já aplicadas inclusive). O lado ANTIGO (o que some)
 * contra tudo o que a regra protege (alcance do mundo, citado de outro slide, chave de `redirects`, identidade);
 * o lado NOVO (o objeto da base ou do layout que passa a valer também neste slide) contra o ALCANCE do mundo e
 * a identidade — um objeto do layout que outra seção já aplicada usa (e para onde os `redirects` dela apontam)
 * não é alcançado pelo mundo só por isso.
 */
export function mergedWorldTargets(doc: EditorDoc, proposal: CompactionProposal): ObjectId[] {
  const guard = worldGuardOf(doc);
  const identity = new Map<ObjectId, string>();
  const note = (o: SceneObject): void => {
    if (o.identity !== undefined) identity.set(o.id, o.identity);
  };
  for (const s of Object.values(doc.slides)) forEachObject(s.objects, note);
  for (const l of doc.project.layouts ?? []) forEachObject(l.objects ?? [], note);
  for (const l of proposal.project.layouts ?? []) forEachObject(l.objects ?? [], note);
  const byIdentity = (id: ObjectId): boolean => {
    const k = identity.get(id);
    return k !== undefined && guard.identities.has(k);
  };
  const out = new Set<ObjectId>();
  for (const s of proposal.slides)
    for (const [from, to] of Object.entries(s.merged)) {
      if (guard.ids.has(from) || byIdentity(from)) out.add(from);
      if (guard.reached.has(to) || byIdentity(to)) out.add(to);
    }
  return [...out];
}
