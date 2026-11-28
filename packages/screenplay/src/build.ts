/**
 * Compilador, fase 2 (F8_DESENHO §3.3–§3.5): IDs (travamento + provisórios), fluxo (as ações viajam com o caminho;
 * as de logo antes de um slide vão para o `onEnter` dele), slides (um slide-base por trecho com TODOS os objetos do
 * trecho; os outros herdam dele com sobrescritas), quadros para as regras e o projeto. Puro. Dono: F8.03a.
 */
import {
  DEFAULT_PLAYER_SETTINGS,
  FORMAT_ID,
  checkExpr,
  countIterationUnits,
  type Action,
  type AssetEntry,
  type Character,
  type Chapter,
  type DialogueLine,
  type Effect,
  type Fill,
  type ImageRef,
  type LayoutDef,
  type ObjectId,
  type ObjectOverride,
  type Paragraph,
  type Project,
  type SceneObject,
  type Section,
  type SectionFile,
  type Slide,
  type SlideId,
  type TextBody,
  type TrackDef,
  type VariableDef,
} from '@vnbobo/format';
import { primitivesEffect, shakeEffect } from './anim.ts';
import { BUTTON_MENUS, SCREENPLAY_CONFIG } from './constants.ts';
import { branchTargets, preludeStart } from './prelude.ts';
import {
  BUTTON_QUICK_SLOTS,
  gotoToCall,
  parseReturn,
  parseRevisit,
  parseTargetRaw,
  REVISIT_UNTIL,
  withConfirm,
} from './button-actions.ts';
import type { CastResolver, CatalogAccess, CatalogImage, NormalizedConfig, NormalizedStage } from './data.ts';
import type { StageItem } from './extension.ts';
import { translateExpr } from './expr.ts';
import type { FormatFeatures } from './features.ts';
import {
  alignBoxes,
  collapseRedirects,
  emptyLock,
  inheritOrphanSteps,
  LOCK_VERSION,
  provisionalId,
  type LockedBox,
  type SceneIdLock,
} from './ids.ts';
import { defaultLayout, DEFAULT_LAYOUT_IDS } from './layouts.ts';
import { CONFIG_PAUSE, CONFIG_TITLE, hasCoverPortrait, portraitFocus, withPortraitSlot } from './screens-config.ts';
import type { JumpTarget } from './parse.ts';
import {
  assignActions,
  BUILTIN_STYLES,
  type ActEnv,
  type Background,
  type SceneDraft,
  type SlideSpec,
} from './scene.ts';
import { artBox, eyeLineY } from './stage.ts';
import { textHash } from './text.ts';
import type { ScreenplayDiagnostic, SourceLocation, TextStyleConfig } from './types.ts';

// ---------------------------------------------------------------------------------------------
// Saída para as regras (F8_DESENHO §3.1) e para os relatórios
// ---------------------------------------------------------------------------------------------

/** Uma imagem visível num quadro (§3.1, "saída para as regras"). */
export interface FrameImage {
  readonly alias: string;
  /** Identidade no palco (personagem, ou alias + nome de instância). */
  readonly identity: string;
  readonly layer: string;
  readonly flipH: boolean;
  /** Caixa no palco (pt). */
  readonly box?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Caixa da arte útil no palco (pt). */
  readonly art?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Linha dos olhos no palco (pt; personagens). */
  readonly eyes?: number;
  /** Código do personagem (`@entra`). */
  readonly character?: string;
  /** `de=COD` (dono do inserto). */
  readonly owner?: string;
  readonly kind?: StageItem['kind'] | 'background';
}

/** UM quadro por slide (§3.3): o que as regras de continuidade (03b) avaliam. */
export interface Frame {
  readonly scene: string;
  readonly slide: SlideId;
  readonly at: import('./types.ts').SourceLocation;
  /** `presente` (padrão), `memoria`, `sonho`… (`@modo`). */
  readonly mode: string;
  /** Estado narrativo corrente (`@estado`). */
  readonly state: Readonly<Record<string, string>>;
  readonly images: readonly FrameImage[];
  /** Alias do retrato da placa; `null` = sem retrato. */
  readonly portrait: string | null;
  /** Texto das caixas do slide. */
  readonly text: readonly string[];
  /** `box` (fala/narração), `step` (passo sem caixa), `menu` (slide próprio do menu). */
  readonly kind?: SlideSpec['kind'];
  readonly chapter?: string;
  readonly section?: string;
  /** Falante (código) da caixa. */
  readonly speaker?: string;
  readonly background?: string;
  /** Tela cheia aberta (alias). */
  readonly fullscreen?: string;
  readonly layout?: string | null;
  /** Metadados correntes (`@meta origem=`/`escolha=`). */
  readonly meta?: Readonly<Record<string, string>>;
}

export interface SceneReport {
  readonly id: string;
  readonly file: string;
  readonly chapter: string;
  readonly section: string;
  readonly order: number;
  readonly title?: string;
  readonly slides: readonly SlideId[];
  readonly counts: {
    readonly falas: number;
    readonly narracoes: number;
    readonly passos: number;
    readonly menus: number;
  };
  readonly words: number;
  readonly longestRun: number;
  readonly images: readonly string[];
  readonly meta: Readonly<Record<string, string>>;
  readonly menus: readonly {
    readonly slide: SlideId;
    readonly pergunta: string;
    readonly opcoes: readonly { readonly texto: string; readonly alvo: string; readonly condicao?: string }[];
    readonly tipo?: string;
    readonly rotulo?: string;
  }[];
  /** Caixas sobre cada tela cheia (alias → caixas). */
  readonly boxesOverFullscreen: Readonly<Record<string, number>>;
}

export interface UsedAsset {
  readonly alias: string;
  readonly id: string;
  readonly image: CatalogImage;
  readonly file: string;
}

export interface NewId {
  readonly scene: string;
  readonly kind: 'caixa' | 'passo' | 'objeto' | 'opcao';
  readonly key: string;
  readonly id: string;
}

export interface BuildEnv {
  readonly config: NormalizedConfig;
  readonly stage: NormalizedStage;
  readonly catalog: CatalogAccess;
  readonly cast: CastResolver;
  readonly features: FormatFeatures;
  readonly variables: Map<string, VariableDef>;
  readonly implicitVars: ReadonlySet<string>;
  readonly locks: Readonly<Record<string, SceneIdLock>>;
  readonly diag: (d: ScreenplayDiagnostic) => void;
}

export interface BuildOutput {
  readonly project: Project;
  readonly sections: SectionFile[];
  readonly frames: Frame[];
  readonly locks: Record<string, SceneIdLock>;
  readonly newIds: NewId[];
  readonly scenes: SceneReport[];
  readonly assets: Record<string, UsedAsset>;
}

// ---------------------------------------------------------------------------------------------
// Fluxo
// ---------------------------------------------------------------------------------------------

type FlowTail =
  | { readonly kind: 'land'; readonly scene: number; readonly slide: number }
  | { readonly kind: 'if'; readonly cond: string; readonly yes: Flow; readonly no: Flow }
  /** `complete`: o FIM de um capítulo de história (a última cena acabou) — conclui o capítulo antes de sair. */
  | { readonly kind: 'end'; readonly scene: number; readonly complete?: boolean };

interface Flow {
  readonly acts: readonly Action[];
  readonly tail: FlowTail;
}

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function fillOf(bg: Background | null, assetId: (alias: string) => string | undefined): Fill {
  if (!bg) return { type: 'solid', color: '#000000' };
  if (bg.kind === 'color') return { type: 'solid', color: bg.color };
  const id = assetId(bg.alias);
  return id ? { type: 'image', image: { asset: id }, mode: 'stretch' } : { type: 'solid', color: '#000000' };
}

const sameBg = (a: Background | null, b: Background | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.kind === b.kind &&
    (a.kind === 'image' ? a.alias === (b as typeof a).alias : a.color === (b as typeof a).color));

interface ObjState {
  readonly visible: boolean;
  readonly alias?: string;
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly flipH: boolean;
  readonly text?: string;
}

function runStyle(
  st: TextStyleConfig | undefined,
  fallback: { size: number; color: string; bold?: boolean },
): {
  font: string;
  size: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
} {
  return {
    font: st?.fonte ?? SCREENPLAY_CONFIG.font,
    size: st?.tamanho ?? fallback.size,
    color: (st?.cor ?? fallback.color).toUpperCase(),
    ...((st?.negrito ?? fallback.bold) ? { bold: true } : {}),
    ...(st?.italico ? { italic: true } : {}),
  };
}

const ALIGN: Readonly<Record<string, Paragraph['align']>> = { esquerda: 'l', centro: 'ctr', direita: 'r' };

const BUILTIN_STYLE_DEFS: Readonly<Record<string, TextStyleConfig>> = {
  // F8.03a-fix (PE09): o padrão se lê sobre QUALQUER fundo — letra clara numa faixa escura translúcida (contraste
  // ≥ 4,5:1 pela `contrastRatio` do formato tanto sobre um fundo quase preto quanto sobre um quase branco)
  padrao: { tamanho: 18, cor: '#FFFFFF', alinhamento: 'centro', fundo: '#101828B3' },
  documento: { tamanho: 18, cor: '#2B2B2B', alinhamento: 'esquerda' },
  cartaz: { tamanho: 22, cor: '#1A1A1A', negrito: true, alinhamento: 'centro' },
  giz: { tamanho: 20, cor: '#F2F2F2', alinhamento: 'centro' },
};

/**
 * Corpo de texto de `@objeto texto`/`@botao`. `k` escala os tamanhos dos estilos EMBUTIDOS (medidos no palco 960 × 540);
 * os estilos do `palco*.json` são do autor, em pt do palco dele (`k` = 1).
 */
function textBody(
  text: string,
  st: TextStyleConfig | undefined,
  fallback: { size: number; color: string; bold?: boolean },
  k = 1,
): TextBody {
  const scaled = k === 1 ? st : st && { ...st, ...(st.tamanho !== undefined ? { tamanho: r6(st.tamanho * k) } : {}) };
  const fb = k === 1 ? fallback : { ...fallback, size: r6(fallback.size * k) };
  return textBodyOf(text, scaled, fb);
}

function textBodyOf(
  text: string,
  st: TextStyleConfig | undefined,
  fallback: { size: number; color: string; bold?: boolean },
): TextBody {
  return {
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: 'ctr',
    wrap: true,
    autofit: 'normal',
    paragraphs: text.split('\n').map((line) => ({
      align: ALIGN[st?.alinhamento ?? 'centro'] ?? 'ctr',
      runs: [{ text: line, ...runStyle(st, fallback) }],
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// A montagem
// ---------------------------------------------------------------------------------------------

export function buildProject(drafts: readonly SceneDraft[], env: BuildEnv): BuildOutput {
  const diag = env.diag;
  const W = env.stage.w;
  const H = env.stage.h;
  const sceneIdx = new Map<string, number>();
  drafts.forEach((d, k) => {
    sceneIdx.set(d.scene.id, k);
    if (!sceneIdx.has(d.scene.id.toLowerCase())) sceneIdx.set(d.scene.id.toLowerCase(), k);
  });

  // --- assets ---------------------------------------------------------------------------------
  const assets: Record<string, UsedAsset> = {};
  const assetEntries: Record<string, AssetEntry> = {};
  const assetIdOf = (alias: string, at?: SourceLocation): string | undefined => {
    const hit = assets[alias];
    if (hit) return hit.id;
    const img = env.catalog.get(alias);
    if (!img) {
      diag({
        severity: 'error',
        code: 'roteiro.catalogo',
        message: `alias fora do catálogo: ${alias}`,
        ...(at ? { at } : {}),
      });
      return undefined;
    }
    if (!img.sha256 || !/^[0-9a-f]{64}$/.test(img.sha256)) {
      diag({
        severity: 'error',
        code: 'roteiro.catalogo',
        message: `${alias}: o catálogo não tem o SHA-256 (rode vnbobo roteiro --catalogar)`,
        ...(at ? { at } : {}),
      });
      return undefined;
    }
    const id = img.sha256.slice(0, 16);
    const file = `assets/${id}.${img.ext}`;
    assets[alias] = { alias, id, image: img, file };
    if (!assetEntries[id]) {
      const mime = MIME[img.ext] ?? (img.kind === 'audio' ? 'audio/mpeg' : 'image/png');
      assetEntries[id] = {
        kind: img.kind,
        mime,
        file,
        bytes: typeof img.entry.bytes === 'number' ? img.entry.bytes : 0,
        ...(img.kind === 'image' ? { w: img.w, h: img.h, hasAlpha: img.hasAlpha } : {}),
        originalName: `${alias}.${img.ext}`,
        origin: [{ file: 'catalogo.json', part: alias }],
      };
    }
    return id;
  };

  // --- seções -------------------------------------------------------------------------------------
  const sectionOf: { chapter: string; section: string; file: string }[] = [];
  const sectionsSeen = new Map<string, string>();
  drafts.forEach((d) => {
    const cap = d.chapter.id;
    const section = env.config.granularity === 'capitulo' ? 'principal' : d.scene.id.toLowerCase();
    const key = `${cap}/${section}`;
    if (env.config.granularity === 'cena') {
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(section))
        diag({
          severity: 'error',
          code: 'roteiro.cena',
          message: `ID de cena "${d.scene.id}" não vira ID de seção`,
          at: d.scene.at,
        });
      const prev = sectionsSeen.get(key);
      if (prev)
        diag({
          severity: 'error',
          code: 'roteiro.cena',
          message: `cenas ${prev} e ${d.scene.id} viram a mesma seção`,
          at: d.scene.at,
        });
      sectionsSeen.set(key, d.scene.id);
    }
    sectionOf.push({ chapter: cap, section, file: `chapters/${cap}/${section}.json` });
  });

  // --- começo condicional (F8.03a-fix, rodada 3) -------------------------------------------------------
  // Uma cena que COMEÇA um capítulo (ou é o `inicio` declarado) e cuja 1ª instrução que conta não é uma caixa/passo
  // (`@se`, `->`) ganha um slide de ENTRADA invisível: sem objetos, sem toque, e o `onEnter` decide para onde ir
  // (as ações de antes do `@se` + o `if`/`goto` do fluxo). Sem ele, o começo do capítulo era sempre o 1º slide da
  // cena e a condição só valia para quem saltava para ela. Quem salta para a cena continua resolvendo o fluxo direto.
  const ENTRY_KEY = '@entrada';
  const startsWithFlow = (d: SceneDraft): boolean => {
    if (!d.slides.length) return false;
    for (const ins of d.instrs) {
      if (ins.op === 'act' || ins.op === 'label') continue;
      return ins.op !== 'slide';
    }
    return false;
  };
  const chapterFirst = new Set<number>();
  {
    const seenCh = new Set<string>();
    drafts.forEach((d, k) => {
      if (seenCh.has(d.chapter.id)) return;
      seenCh.add(d.chapter.id);
      chapterFirst.add(k);
    });
  }
  const declaredStart = env.config.start;
  const declaredStartScene =
    declaredStart !== undefined && !drafts.some((d) => d.chapter.id === declaredStart)
      ? (sceneIdx.get(declaredStart) ?? sceneIdx.get(declaredStart.toLowerCase()))
      : undefined;
  const entryScenes = new Set<number>();
  drafts.forEach((d, k) => {
    if ((chapterFirst.has(k) || k === declaredStartScene) && startsWithFlow(d)) entryScenes.add(k);
  });
  /** Cena → ID do slide de entrada. */
  const entryIds = new Map<number, string>();

  // --- IDs ------------------------------------------------------------------------------------------
  const newIds: NewId[] = [];
  const locks: Record<string, SceneIdLock> = {};
  const slideIds: string[][] = [];
  const objectIds: Map<string, string>[] = []; // por cena: `${seg}|${identity}` → id
  const optionIds: Map<string, string>[] = []; // por cena: chave → id
  const redirects: Record<string, string> = {};
  const allIds = new Set<string>();
  drafts.forEach((d, k) => {
    const lock = env.locks[d.scene.id] ?? emptyLock(d.scene.id);
    const used = new Set<string>();
    for (const b of lock.caixas) used.add(b.id);
    for (const v of Object.values(lock.passos)) used.add(v);
    const prefix = d.chapter.id;
    const pick = (kind: NewId['kind'], key: string): string => {
      let n = 1;
      for (;;) {
        const local = provisionalId(d.scene.id, `${kind}:${key}${n > 1 ? `~${n}` : ''}`);
        const id = kind === 'caixa' || kind === 'passo' ? `${prefix}.s${local}` : local;
        if (!used.has(id) && !allIds.has(id)) {
          if (n > 1)
            diag({
              severity: 'info',
              code: 'roteiro.colisao',
              message: `ID provisório repetido (${kind} ${key}): resolvido com um sufixo`,
              at: d.scene.at,
            });
          return id;
        }
        n++;
      }
    };
    const boxSlides = d.slides.filter((s) => s.kind === 'box' && s.node);
    const keys = boxSlides.map((s) => ({
      speaker: s.node?.kind === 'speech' ? s.node.speaker : '',
      hash: textHash(s.node?.plain ?? ''),
      ...(s.node?.anchor ? { anchor: s.node.anchor } : {}),
    }));
    const al = alignBoxes(lock.caixas, keys);
    const ids: string[] = new Array<string>(d.slides.length).fill('');
    const contentOrd = new Map<string, number>();
    const caixas: LockedBox[] = [];
    boxSlides.forEach((s, j) => {
      const kk = keys[j] as (typeof keys)[number];
      const base = kk.anchor ? `^${kk.anchor}` : `${kk.speaker}|${kk.hash}`;
      const n = (contentOrd.get(base) ?? 0) + 1;
      contentOrd.set(base, n);
      const chave = n > 1 ? `${base}#${n}` : base;
      let id = al.ids[j] ?? null;
      if (!id) {
        id = pick('caixa', chave);
        newIds.push({ scene: d.scene.id, kind: 'caixa', key: chave, id });
      }
      used.add(id);
      ids[s.index] = id;
      caixas.push({ chave: kk.anchor ? `^${kk.anchor}` : chave, falante: kk.speaker, hashTexto: kk.hash, id });
    });
    const passos: Record<string, string> = {};
    // ROTEIRO v0.7 (PE39): depois da busca exata, os passos sem chave herdam o ID de uma chave ÓRFÃ do mesmo rótulo
    // (1:1 na ordem, só com contagens iguais — ids.ts#inheritOrphanSteps); o travamento grava a chave nova com o ID
    // herdado, sem redirect. Nenhum ID que casa pela chave exata muda
    const exactKeys = new Set<string>();
    const fresh: string[] = [];
    for (const s of d.slides)
      if (s.kind !== 'box') {
        const key = s.stepKey as string;
        if (Object.hasOwn(lock.passos, key)) exactKeys.add(key);
        else fresh.push(key);
      }
    const inherited = inheritOrphanSteps(
      lock.passos,
      exactKeys,
      fresh,
      new Set([...ids.filter(Boolean), ...[...exactKeys].map((key) => lock.passos[key] as string)]),
    );
    for (const s of d.slides) {
      if (s.kind === 'box') continue;
      const key = s.stepKey as string;
      let id = Object.hasOwn(lock.passos, key) ? lock.passos[key] : inherited.get(key);
      if (inherited.has(key))
        diag({
          severity: 'info',
          code: 'roteiro.idHerdado',
          message: `passo "${key}": mantém o ID ${id as string} da chave anterior do mesmo rótulo (ROTEIRO §8)`,
          at: s.at,
        });
      if (!id) {
        id = pick('passo', key);
        newIds.push({ scene: d.scene.id, kind: 'passo', key, id });
      }
      used.add(id);
      ids[s.index] = id;
      passos[key] = id;
    }
    if (entryScenes.has(k)) {
      let id = lock.passos[ENTRY_KEY];
      if (!id) {
        id = pick('passo', ENTRY_KEY);
        newIds.push({ scene: d.scene.id, kind: 'passo', key: ENTRY_KEY, id });
      }
      used.add(id);
      passos[ENTRY_KEY] = id;
      entryIds.set(k, id);
    }
    for (const id of entryIds.has(k) ? [entryIds.get(k) as string, ...ids] : ids) {
      if (allIds.has(id))
        diag({
          severity: 'error',
          code: 'roteiro.id',
          message: `ID de slide repetido entre cenas: ${id}`,
          at: d.scene.at,
        });
      allIds.add(id);
    }
    // redirects: caixas apagadas → a nova que a substitui no mesmo trecho alterado, senão a vizinha que ficou
    const rd: Record<string, string> = { ...lock.redirects };
    // o começo real da cena: a entrada (quando houver), senão o 1º slide
    const sceneStart = entryIds.get(k) ?? ids[0];
    for (const i of al.deleted) {
      const sub = al.replacedBy[i] as number;
      let to: string | undefined = sub >= 0 ? ids[(boxSlides[sub] as SlideSpec).index] : undefined;
      // caixa sumida ANTES de qualquer caixa que ficou, numa cena com entrada: o save volta à entrada (que decide)
      if (!to && entryIds.has(k) && !lock.caixas.some((_, q) => q < i && (al.lockToNew[q] as number) >= 0))
        to = entryIds.get(k);
      for (let q = i + 1; q < lock.caixas.length && !to; q++)
        if ((al.lockToNew[q] as number) >= 0) to = lock.caixas[q]?.id;
      for (let q = i - 1; q >= 0 && !to; q--) if ((al.lockToNew[q] as number) >= 0) to = lock.caixas[q]?.id;
      to ??= sceneStart;
      if (to) rd[(lock.caixas[i] as LockedBox).id] = to;
    }
    for (const [key, id] of Object.entries(lock.passos))
      if (!Object.hasOwn(passos, key) && sceneStart && !ids.includes(id)) rd[id] = sceneStart;
    // slides que voltaram a existir (ex.: a entrada que some e volta) deixam de ser redirecionados
    for (const id of entryIds.has(k) ? [entryIds.get(k) as string, ...ids] : ids) delete rd[id];
    // objetos (por trecho + identidade) e opções
    const objs = new Map<string, string>();
    const objetos: Record<string, string> = {};
    d.segments.forEach((seg, si) => {
      if (seg.base < 0) return;
      const baseId = ids[seg.base] as string;
      const identities = new Set<string>();
      for (const s of d.slides) if (s.segment === si) for (const id of s.stage.keys()) identities.add(id);
      if (d.hasShake) {
        identities.add('grupo:palco');
        for (const s of d.slides)
          if (s.segment === si && s.background?.kind === 'image') identities.add(`fundo:${s.background.alias}`);
      }
      for (const identity of [...identities].sort()) {
        const key = `${seg.key}|${identity}`;
        let id = lock.objetos[key];
        if (!id) {
          id = `${baseId}/${pick('objeto', key)}`;
          newIds.push({ scene: d.scene.id, kind: 'objeto', key, id });
        }
        objs.set(key, id);
        objetos[key] = id;
      }
    });
    const opts = new Map<string, string>();
    const opcoes: Record<string, string> = {};
    for (const s of d.slides)
      for (const o of s.choice?.options ?? []) {
        let id = lock.opcoes[o.key];
        if (!id) {
          id = `${ids[s.index] as string}/${pick('opcao', o.key)}`;
          newIds.push({ scene: d.scene.id, kind: 'opcao', key: o.key, id });
        }
        opts.set(o.key, id);
        opcoes[o.key] = id;
      }
    const collapsed = collapseRedirects(rd);
    for (const [a, b] of Object.entries(collapsed)) redirects[a] = b;
    locks[d.scene.id] = {
      versao: LOCK_VERSION,
      cena: d.scene.id,
      caixas,
      passos,
      objetos,
      opcoes,
      redirects: collapsed,
    };
    slideIds[k] = ids;
    objectIds[k] = objs;
    optionIds[k] = opts;
  });

  // --- ordem dos capítulos (para "next") ---------------------------------------------------------
  const chapterOrder = new Map<string, string[]>();
  drafts.forEach((d, k) => {
    const list = chapterOrder.get(d.chapter.id) ?? [];
    const entry = entryIds.get(k);
    if (entry) list.push(entry);
    list.push(...(slideIds[k] as string[]));
    chapterOrder.set(d.chapter.id, list);
  });
  const nextOf = new Map<string, string | null>();
  for (const list of chapterOrder.values()) list.forEach((id, i) => nextOf.set(id, list[i + 1] ?? null));
  const chapterScenes = new Map<string, number[]>();
  drafts.forEach((d, k) => {
    const l = chapterScenes.get(d.chapter.id) ?? [];
    l.push(k);
    chapterScenes.set(d.chapter.id, l);
  });

  // --- PE14: o fim de cada capítulo story (`aoTerminar`) --------------------------------------------
  // `titulo` = o fim de sempre (`next`/`endShow` → tela de título). `proximo`/`<capítulo>` = `goto` ao COMEÇO do
  // capítulo destino (o slide de entrada, quando houver) — o `goto` e NÃO o `startChapter`, que grava `returnTo` (o
  // fim do último capítulo voltaria ao fim do anterior): o mesmo "Seguir para o próximo capítulo" do editor (W19,
  // `editor/src/doc/commands/chapter-flow.ts`). O `completeChapter` do fim continua um só (vem antes do `goto`).
  const endGoto = new Map<string, string>();
  {
    const atJson = { file: 'roteiro.json', line: 1, column: 1 };
    const startOf = (id: string): string | undefined => {
      const k0 = chapterScenes.get(id)?.[0];
      return k0 === undefined ? undefined : (entryIds.get(k0) ?? (slideIds[k0] as string[])[0]);
    };
    const all = env.config.chapters;
    const gen = all.filter((c) => c.generate && chapterScenes.has(c.id));
    gen.forEach((ch, i) => {
      const declared = ch.atEnd;
      if (ch.kind === 'launcher') {
        if (declared !== undefined)
          diag({
            severity: 'warning',
            code: 'roteiro.aoTerminar',
            message: `capítulo ${ch.id} é launcher: aoTerminar "${declared}" ignorado (só o fim de um capítulo story segue para outro)`,
            at: atJson,
          });
        return;
      }
      const want = declared ?? env.config.atEnd;
      if (want === 'titulo') return;
      const target =
        want === 'proximo' ? gen.slice(i + 1).find((c) => c.kind !== 'launcher') : gen.find((c) => c.id === want);
      const slide = target ? startOf(target.id) : undefined;
      if (!target || slide === undefined) {
        diag({
          severity: want === 'proximo' && declared === undefined ? 'info' : 'warning',
          code: 'roteiro.aoTerminar',
          message:
            want === 'proximo'
              ? `capítulo ${ch.id} é o último capítulo story do projeto gerado: aoTerminar "proximo" não tem para onde seguir — o fim volta à tela de título`
              : `capítulo ${ch.id}: aoTerminar "${want}" não é "titulo", "proximo" nem um capítulo do projeto gerado (gerar: false, fora do escopo ou inexistente) — o fim volta à tela de título`,
          at: atJson,
        });
        return;
      }
      // PE14 (nota, v0.4): destino que raramente é o que se quer — vale como está, mas não em silêncio
      if (want !== 'proximo' && (target.id === ch.id || target.kind === 'launcher'))
        diag({
          severity: 'info',
          code: 'roteiro.aoTerminar',
          message:
            target.id === ch.id
              ? `capítulo ${ch.id}: aoTerminar aponta para o próprio capítulo — o fim recomeça o capítulo (um laço sem saída para o título)`
              : `capítulo ${ch.id}: aoTerminar segue para ${target.id}, um launcher (galeria/extra) — a história termina nele, e o fim dele volta à tela de título`,
          at: atJson,
        });
      if (want === 'proximo') {
        // nada pulado em silêncio: o capítulo story da lista que não entrou no projeto gerado
        const from = all.indexOf(ch);
        const skipped = all.slice(from + 1, all.indexOf(target)).filter((c) => c.kind !== 'launcher');
        if (skipped.length)
          diag({
            severity: 'info',
            code: 'roteiro.aoTerminar',
            message: `capítulo ${ch.id}: aoTerminar "proximo" segue para ${target.id} — ${skipped.map((c) => c.id).join(', ')} fora do projeto gerado`,
            at: atJson,
          });
      }
      endGoto.set(ch.id, slide);
    });
  }

  // --- expressões --------------------------------------------------------------------------------
  const resolveTarget = (from: number, t: JumpTarget): { scene: number; pc: number } | null => {
    const sc = t.scene !== undefined ? (sceneIdx.get(t.scene) ?? sceneIdx.get(t.scene.toLowerCase())) : from;
    if (sc === undefined) {
      diag({ severity: 'error', code: 'roteiro.alvo', message: `cena desconhecida no alvo "${t.raw}"`, at: t.at });
      return null;
    }
    const d = drafts[sc] as SceneDraft;
    if (t.label === undefined) return { scene: sc, pc: 0 };
    const pc = d.labels.get(t.label);
    if (pc === undefined) {
      diag({
        severity: 'error',
        code: 'roteiro.alvo',
        message: `rótulo #${t.label} não existe na cena ${d.scene.id}`,
        at: t.at,
      });
      return null;
    }
    return { scene: sc, pc };
  };
  const firstSlideAfter = (scene: number, pc: number): string | null => {
    const d = drafts[scene] as SceneDraft;
    for (let i = pc; i < d.instrs.length; i++) {
      const ins = d.instrs[i];
      if (ins?.op === 'slide') return (slideIds[scene] as string[])[ins.slide] ?? null;
    }
    return null;
  };
  const exprEnvFor = (scene: number) => ({
    slideOf: (t: JumpTarget): string | null => {
      const r = resolveTarget(scene, t);
      return r ? firstSlideAfter(r.scene, r.pc) : null;
    },
    hasFunction: (n: string) => env.features.functions.has(n),
  });
  const translate = (
    scene: number,
    src: string,
    at: SourceLocation,
    ctx: 'game' | 'trigger' | 'profile' = 'game',
  ): string => {
    const r = translateExpr(src, exprEnvFor(scene), at, ctx);
    for (const i of r.issues)
      diag({ severity: i.severity, code: 'roteiro.expressao', message: `${i.message} — em "${src}"`, at });
    for (const name of r.reads)
      if (!env.variables.has(name) && !['true', 'false', 'null'].includes(name))
        diag({ severity: 'error', code: 'roteiro.variavel', message: `variável não declarada: ${name}`, at });
    return r.source;
  };
  const actEnvFor = (scene: number): ActEnv => ({
    translate: (src, at, ctx) => translate(scene, src, at, ctx),
    variable: (name) => env.variables.get(name),
    asset: (alias, at) => assetIdOf(alias, at),
    diag,
    features: env.features,
  });

  // PE28 (v0.6): as cenas usadas como pausa (o aviso roteiro.voltarNaPausa)
  const pauseScenes = new Set<number>();
  for (const ch of env.config.chapters) {
    const p = ch.pause === undefined ? undefined : (sceneIdx.get(ch.pause) ?? sceneIdx.get(ch.pause.toLowerCase()));
    if (p !== undefined) pauseScenes.add(p);
  }

  // --- fluxo ---------------------------------------------------------------------------------------
  // PE25 (v0.6, correção declarada): o prelúdio para no alvo de um desvio (`prelude.ts`)
  const targetsOf: Set<number>[] = drafts.map((d) => branchTargets(d.instrs, d.labels.values()));
  const preludeOf: Int32Array[] = drafts.map((d, k) => {
    const arr = new Int32Array(d.instrs.length).fill(-1);
    d.instrs.forEach((ins, pc) => {
      if (ins.op !== 'slide') return;
      for (let q = preludeStart(d.instrs, pc, targetsOf[k] as Set<number>); q < pc; q++) arr[q] = ins.slide;
    });
    return arr;
  });
  const actCache = new Map<string, Action[]>();
  const actsAt = (scene: number, pc: number): Action[] => {
    const key = `${scene}:${pc}`;
    const hit = actCache.get(key);
    if (hit) return hit;
    const ins = (drafts[scene] as SceneDraft).instrs[pc] as Extract<SceneDraft['instrs'][number], { op: 'act' }>;
    const made = ins.make(actEnvFor(scene));
    actCache.set(key, made);
    return made;
  };
  const flowMemo = new Map<string, Flow>();
  const inProgress = new Set<string>();
  const flowFrom = (scene0: number, pc0: number): Flow => {
    const memoKey = `${scene0}:${pc0}`;
    const memo = flowMemo.get(memoKey);
    if (memo) return memo;
    const acts: Action[] = [];
    let scene = scene0;
    let pc = pc0;
    const seen = new Set<string>();
    let result: Flow | undefined;
    if (inProgress.has(memoKey)) {
      diag({
        severity: 'error',
        code: 'roteiro.laco',
        message: 'salto em laço sem nenhuma caixa no caminho',
        at: (drafts[scene0] as SceneDraft).scene.at,
      });
      return { acts: [], tail: { kind: 'end', scene: scene0 } };
    }
    inProgress.add(memoKey);
    while (!result) {
      const d = drafts[scene] as SceneDraft;
      const ins = d.instrs[pc];
      const here = `${scene}:${pc}`;
      if (seen.has(here) || !ins) {
        diag({
          severity: 'error',
          code: 'roteiro.laco',
          message: 'salto em laço sem nenhuma caixa no caminho',
          at: d.scene.at,
        });
        result = { acts, tail: { kind: 'end', scene } };
        break;
      }
      seen.add(here);
      switch (ins.op) {
        case 'act': {
          const pre = (preludeOf[scene] as Int32Array)[pc] as number;
          if (pre >= 0) result = { acts, tail: { kind: 'land', scene, slide: pre } };
          else {
            acts.push(...actsAt(scene, pc));
            pc++;
          }
          break;
        }
        case 'label':
          pc++;
          break;
        case 'goto': {
          const t = resolveTarget(scene, ins.target);
          if (!t) result = { acts, tail: { kind: 'end', scene } };
          else {
            scene = t.scene;
            pc = t.pc;
          }
          break;
        }
        case 'jmp':
          pc = ins.to;
          break;
        case 'if':
          result = {
            acts,
            tail: {
              kind: 'if',
              cond: translate(scene, ins.cond, ins.at),
              yes: flowFrom(scene, pc + 1),
              no: flowFrom(scene, ins.elseAt),
            },
          };
          break;
        case 'slide':
          result = { acts, tail: { kind: 'land', scene, slide: ins.slide } };
          break;
        case 'end': {
          const order = chapterScenes.get(d.chapter.id) as number[];
          const pos = order.indexOf(scene);
          const next = order[pos + 1];
          // F8 (fechamento, pedido da AC): o fim de um capítulo de HISTÓRIA conclui o capítulo (`completeChapter`) — o
          // `unlockWhen: completed("…")` do seguinte passa a abrir num projeto gerado; `launcher` não conclui
          if (next === undefined)
            result = {
              acts,
              tail: { kind: 'end', scene, ...(d.chapter.kind !== 'launcher' ? { complete: true } : {}) },
            };
          else {
            scene = next;
            pc = 0;
          }
          break;
        }
      }
    }
    inProgress.delete(memoKey);
    flowMemo.set(memoKey, result);
    return result;
  };
  /** Fluxo → ações, a partir de `origin` (para usar `next` quando o destino é o slide seguinte); `null` = sempre `goto`. */
  const toActions = (flow: Flow, origin: string | null): Action[] => {
    const out: Action[] = [...flow.acts];
    const t = flow.tail;
    if (t.kind === 'land') {
      const id = (slideIds[t.scene] as string[])[t.slide] as string;
      out.push(origin !== null && nextOf.get(origin) === id ? { do: 'next' } : { do: 'goto', slide: id });
    } else if (t.kind === 'if')
      out.push({ do: 'if', cond: t.cond, then: toActions(t.yes, origin), else: toActions(t.no, origin) });
    else {
      if (t.complete) out.push({ do: 'completeChapter' });
      // PE14: o fim de capítulo story com `aoTerminar` ≠ `titulo` segue para o começo do capítulo destino
      const to = t.complete ? endGoto.get((drafts[t.scene] as SceneDraft).chapter.id) : undefined;
      if (to !== undefined) out.push({ do: 'goto', slide: to });
      else out.push(origin !== null && nextOf.get(origin) === null ? { do: 'next' } : { do: 'endShow' });
    }
    return out;
  };
  const isPlainNext = (acts: readonly Action[]): boolean => acts.length === 1 && acts[0]?.do === 'next';
  const pcOfSlide: Map<number, number>[] = drafts.map((d) => {
    const m = new Map<number, number>();
    d.instrs.forEach((ins, pc) => {
      if (ins.op === 'slide') m.set(ins.slide, pc);
    });
    return m;
  });

  // --- layouts -------------------------------------------------------------------------------------
  const layoutDefs = new Map<string, LayoutDef>();
  /** v0.6 (PE29): com `palco*.json > retrato`, `fala`/`pensamento` ganham a vaga do retrato (sem ela, os de antes). */
  const builtinLayout = (name: string): LayoutDef | undefined => {
    const def = defaultLayout(name, W, H);
    return def && env.stage.portraitFit ? withPortraitSlot(def, env.stage.portraitFit, W, H) : def;
  };
  const layoutIdOf = (name: string | null): string | null => {
    if (name === null) return null;
    const custom = env.stage.layouts[name];
    let def: LayoutDef | undefined;
    let id = name;
    if (typeof custom === 'string') {
      id = custom;
      def = builtinLayout(custom);
      if (!def && env.stage.layouts[custom] && typeof env.stage.layouts[custom] === 'object')
        def = env.stage.layouts[custom] as LayoutDef;
    } else if (custom && typeof custom === 'object')
      def = { ...(custom as LayoutDef), id: (custom as LayoutDef).id ?? name };
    else def = builtinLayout(name);
    if (!def) {
      diag({ severity: 'error', code: 'roteiro.layout', message: `layout "${name}" sem definição` });
      return null;
    }
    id = def.id;
    if (!layoutDefs.has(id)) layoutDefs.set(id, def);
    return id;
  };
  /** v0.6 (PE29): aliases mostrados numa vaga `portrait` `cover` (ganham `AssetEntry.focus`). */
  const coverPortraits = new Set<string>();
  const hasPortraitSlot = (layoutId: string | null): boolean =>
    !!layoutId && !!layoutDefs.get(layoutId)?.slots?.some((s) => s.role === 'portrait');

  // --- personagens usados ---------------------------------------------------------------------------
  const usedSprites = new Map<string, Map<string, string>>(); // code → key → alias
  const useSprite = (code: string, key: string | undefined, alias: string | undefined): void => {
    if (key === undefined || alias === undefined) return;
    const m = usedSprites.get(code) ?? new Map<string, string>();
    m.set(key, alias);
    usedSprites.set(code, m);
  };
  const usedCodes = new Set<string>();

  // --- slides ----------------------------------------------------------------------------------------
  const sections: SectionFile[] = [];
  const sectionSlides = new Map<string, Slide[]>();
  const frames: Frame[] = [];
  const scenesOut: SceneReport[] = [];
  const tracks = new Map<string, TrackDef>();
  const layerIndex = (layer: string): number => {
    const i = env.stage.layers.indexOf(layer);
    return i < 0 ? env.stage.layers.length : i;
  };

  drafts.forEach((d, k) => {
    const ids = slideIds[k] as string[];
    const objs = objectIds[k] as Map<string, string>;
    const opts = optionIds[k] as Map<string, string>;
    const sec = sectionOf[k] as { chapter: string; section: string; file: string };
    const out: Slide[] = [];
    const entryId = entryIds.get(k);
    if (entryId)
      out.push({
        id: entryId,
        hidden: false,
        kind: 'cutscene',
        name: `${d.scene.id} (entrada)`,
        background: { type: 'none' },
        objects: [],
        advance: { onClick: false },
        onEnter: toActions(flowFrom(k, 0), null),
      });
    for (const t of d.tracks) {
      const id = assetIdOf(t);
      if (id && !tracks.has(t)) tracks.set(t, { id: t, asset: id, loop: true });
    }
    // estado efetivo por slide (para as sobrescritas) e objetos transitórios (opções) por slide
    const effState = new Map<number, Map<string, ObjState>>();
    const effBg = new Map<number, Background | null>();
    const transient = new Map<number, string[]>();
    const objIdOf = (seg: number, identity: string): string | undefined =>
      objs.get(`${(d.segments[seg] as { key: string }).key}|${identity}`);
    const groupBleed = d.hasShake ? SCREENPLAY_CONFIG.shakeBleed : 0;
    const gx = -W * groupBleed;
    const gy = -H * groupBleed;
    const rel = (b: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } =>
      d.hasShake ? { x: r6(b.x - gx), y: r6(b.y - gy), w: b.w, h: b.h } : b;
    /**
     * Com `@tremor`, a imagem que cobre o palco INTEIRO (a tela cheia aberta, uma moldura do tamanho do palco…) ganha a
     * MESMA sangria do fundo — escala uniforme pelo centro do palco (a proporção não muda) —, senão o pico do tremor
     * abre uma faixa na borda (preta sem `@fundo`; o fundo ao lado da ilustração com ele). Texto, botão e imagem
     * girada ficam como estão.
     */
    const coverBleed = (it: StageItem): ObjState['box'] => {
      const b = it.box;
      if (!d.hasShake || it.kind === 'text' || it.kind === 'button' || it.rot) return b;
      const eps = 0.01;
      if (b.x > eps || b.y > eps || b.x + b.w < W - eps || b.y + b.h < H - eps) return b;
      const f = 1 + 2 * groupBleed;
      return {
        x: r6(W / 2 + (b.x - W / 2) * f),
        y: r6(H / 2 + (b.y - H / 2) * f),
        w: r6(b.w * f),
        h: r6(b.h * f),
      };
    };
    const stateOfSlide = (s: SlideSpec): Map<string, ObjState> => {
      const m = new Map<string, ObjState>();
      for (const it of s.stage.values())
        m.set(it.identity, {
          visible: true,
          ...(it.alias ? { alias: it.alias } : {}),
          box: coverBleed(it),
          flipH: !!it.flipH,
          ...(it.text !== undefined ? { text: it.text } : {}),
        });
      if (d.hasShake && s.background?.kind === 'image')
        m.set(`fundo:${s.background.alias}`, {
          visible: true,
          alias: s.background.alias,
          box: {
            x: r6(W * -groupBleed),
            y: r6(H * -groupBleed),
            w: r6(W * (1 + 2 * groupBleed)),
            h: r6(H * (1 + 2 * groupBleed)),
          },
          flipH: false,
        });
      if (d.hasShake)
        m.set('grupo:palco', {
          visible: true,
          box: { x: gx, y: gy, w: W * (1 + 2 * groupBleed), h: H * (1 + 2 * groupBleed) },
          flipH: false,
        });
      return m;
    };

    // itens do trecho (para a base): o 1º estado de cada identidade, na ordem das camadas
    const segItems = d.segments.map((seg, si) => {
      const first = new Map<string, { item: StageItem | null; state: ObjState; order: number }>();
      let order = 0;
      for (const s of d.slides) {
        if (s.segment !== si) continue;
        const st = stateOfSlide(s);
        for (const [identity, os] of st) {
          if (first.has(identity)) continue;
          first.set(identity, { item: s.stage.get(identity) ?? null, state: os, order: order++ });
        }
      }
      return first;
    });

    /** Estilo e corpo de texto de um objeto de texto/botão (estilo do palco*.json, embutido ou o padrão). */
    const textOf = (item: StageItem, text: string): { style: TextStyleConfig | undefined; body: TextBody } => {
      const isButton = item.kind === 'button';
      const own = item.style ? env.stage.styles[item.style] : undefined;
      // estilo desconhecido (o aviso roteiro.estilo já saiu) = o padrão legível, como sem estilo (PE09)
      const builtin = own
        ? undefined
        : item.style && BUILTIN_STYLE_DEFS[item.style]
          ? BUILTIN_STYLE_DEFS[item.style]
          : isButton
            ? undefined
            : BUILTIN_STYLE_DEFS['padrao'];
      const style = own ?? builtin;
      const fallback = isButton ? { size: 18, color: '#FFFFFF', bold: true } : { size: 18, color: '#1A1A1A' };
      const body = textBody(text, style, fallback, own ? 1 : H / SCREENPLAY_CONFIG.stage.h);
      // v0.6 (PE32): `estilos.<n>.escalaLeitura` — só no `@objeto texto` (o botão é interface)
      return { style, body: own?.escalaLeitura === true && !isButton ? { ...body, readingScale: true } : body };
    };
    /**
     * v0.4 (PE20): com `palco*.json > bustos > esfumar`, o retrato cortado embaixo (PNG com alfa cuja arte útil chega
     * à borda de baixo) ganha `effects.softEdge` — num busto de fundo transparente só a borda cortada aparece
     * esfumada. O formato não tem efeito por slide (`ObjectOverride` sem `effects`): vale no objeto do trecho; nos
     * passos COM caixa a borda fica sob a caixa, então o que se vê muda só nos passos sem caixa.
     */
    const bustSoftEdge = (alias: string): number | undefined => {
      const radius = env.stage.bustSoftEdge;
      if (radius === undefined) return undefined;
      const img = env.catalog.get(alias);
      if (!img?.hasAlpha) return undefined;
      return img.art.y + img.art.h >= img.h - 1 ? radius : undefined;
    };
    const buildObject = (
      si: number,
      identity: string,
      item: StageItem | null,
      state: ObjState,
      visible: boolean,
    ): SceneObject | null => {
      const id = objIdOf(si, identity);
      if (!id) return null;
      const box = rel(state.box);
      const base = { id, x: r6(box.x), y: r6(box.y), w: r6(box.w), h: r6(box.h), ...(visible ? {} : { hidden: true }) };
      if (identity.startsWith('fundo:')) {
        const asset = assetIdOf(state.alias as string);
        return asset
          ? { ...base, name: `Fundo ${state.alias as string}`, kind: 'image', image: { asset }, identity }
          : null;
      }
      if (!item) return null;
      if (item.kind === 'text' || item.kind === 'button') {
        const isButton = item.kind === 'button';
        const { style, body } = textOf(item, item.text ?? '');
        const fill: Fill = style?.fundo
          ? { type: 'solid', color: style.fundo.toUpperCase() }
          : isButton
            ? { type: 'solid', color: '#1E1E2EE6' }
            : { type: 'none' };
        return {
          ...base,
          name: item.name,
          kind: 'shape',
          geometry: { preset: isButton ? 'roundRect' : 'rect' },
          fill,
          ...(style?.borda || isButton
            ? { line: { width: 1.5, fill: { type: 'solid', color: (style?.borda ?? '#FFFFFF').toUpperCase() } } }
            : {}),
          text: { ...body, ...(isButton ? { role: 'ui' as const } : {}) },
          identity,
          ...(isButton
            ? {
                ui: true,
                on: { click: buttonActions(item), ...(item.confirmKind ? { confirm: item.confirmKind } : {}) },
              }
            : {}),
          ...(item.cond ? { visibleWhen: translate(k, item.cond.source, item.cond.at) } : {}),
        } as SceneObject;
      }
      const alias = state.alias as string;
      const asset = assetIdOf(alias, item.at);
      if (!asset) return null;
      if (item.kind === 'character' && item.code) {
        usedCodes.add(item.code);
        useSprite(item.code, item.spriteKey, alias);
      }
      const image: ImageRef = { asset, ...(item.alpha !== undefined ? { alpha: item.alpha } : {}) };
      const softEdge = item.kind === 'character' ? bustSoftEdge(alias) : undefined;
      return {
        ...base,
        name: item.name,
        kind: 'image',
        image,
        identity,
        ...(state.flipH ? { flipH: true } : {}),
        ...(item.rot ? { rot: item.rot } : {}),
        ...(softEdge !== undefined ? { effects: { softEdge: { radius: softEdge } } } : {}),
        ...(item.kind === 'character' ? { tags: ['personagem'] } : {}),
        ...(item.cond ? { visibleWhen: translate(k, item.cond.source, item.cond.at) } : {}),
      } as SceneObject;
    };

    // ROTEIRO v0.6 (PE28, PE30, PE31, PE34): as ações novas do @botao (partes puras em button-actions.ts) e o
    // atributo `confirmar`; o resto, como na v0.5 (`baseButtonActions`). O mesmo botão aparece em vários slides:
    // os avisos novos saem uma vez por linha
    const said = new Set<string>();
    const diagOnce = (d: ScreenplayDiagnostic): void => {
      const key = `${d.code}|${JSON.stringify(d.at)}|${d.message}`;
      if (said.has(key)) return;
      said.add(key);
      diag(d);
    };
    const buttonActions = (item: StageItem): Action[] => {
      const acts = newButtonActions(item) ?? baseButtonActions(item);
      // PE38 (v0.7): com `confirmar=<tipo>` a pergunta é do objeto (`on.confirm`), antes de tudo — a ação fica sem a sua
      if (!item.confirm || item.confirmKind) return acts;
      const c = withConfirm(acts);
      if (c) return c;
      diagOnce({
        severity: 'warning',
        code: 'roteiro.botao',
        message: `confirmar sem efeito em acao=${item.action ?? ''} (só com menu:titulo, menu:capitulos e novo_jogo)`,
        at: item.at,
      });
      return acts;
    };
    const newButtonActions = (item: StageItem): Action[] | null => {
      const a = item.action ?? '';
      const at = item.at;
      if (a === 'retomar') return [{ do: 'resume' }];
      if (a === 'voltar') {
        if (pauseScenes.has(k))
          diagOnce({
            severity: 'warning',
            code: 'roteiro.voltarNaPausa',
            message: 'acao=voltar numa cena de pausa: na pausa, voltar volta um slide do jogo; use acao=retomar',
            at,
          });
        return null;
      }
      if (a.startsWith('menu:')) {
        const q = Object.hasOwn(BUTTON_QUICK_SLOTS, a.slice(5)) ? BUTTON_QUICK_SLOTS[a.slice(5)] : undefined;
        return q ? [{ ...q }] : null;
      }
      if (a.startsWith('chamar:')) {
        const raw = a.slice(7);
        const t = resolveTarget(k, { ...parseTargetRaw(raw), raw, at });
        if (!t) return [];
        const call = gotoToCall(toActions(flowFrom(t.scene, t.pc), null));
        if (call) return call;
        diagOnce({
          severity: 'error',
          code: 'roteiro.botao',
          message: `acao=${a}: o caminho não chega a um slide (nada a chamar)`,
          at,
        });
        return [];
      }
      const ret = parseReturn(a);
      if (ret !== null) {
        const back = { do: 'return' as const, fallback: 'none' as const };
        if (ret === '') return [back];
        if (ret === 'titulo') return [{ ...back, else: [{ do: 'menu', menu: 'title' }] }];
        const t = resolveTarget(k, { ...parseTargetRaw(ret), raw: ret, at });
        return t ? [{ ...back, else: toActions(flowFrom(t.scene, t.pc), null) }] : [];
      }
      const rv = parseRevisit(a);
      if (rv?.until !== undefined) {
        let until = Object.hasOwn(REVISIT_UNTIL, rv.until) ? REVISIT_UNTIL[rv.until] : undefined;
        if (!until) {
          diagOnce({
            severity: 'error',
            code: 'roteiro.botao',
            message: `acao=${a}: alcance desconhecido "${rv.until}" (${Object.keys(REVISIT_UNTIL).join(', ')})`,
            at,
          });
          return [];
        }
        if (until === 'section' && env.config.granularity === 'capitulo') {
          diagOnce({
            severity: 'warning',
            code: 'roteiro.revisita',
            message: `acao=${a}: a cena não é uma seção nesta granularidade (capitulo) — a revisita vai até o fim do capítulo`,
            at,
          });
          until = 'chapter';
        }
        return baseButtonActions({ ...item, action: `revisitar:${rv.scene}` }).map((x) =>
          x.do === 'startChapter' ? ({ ...x, until } as Action) : x,
        );
      }
      return null;
    };
    const baseButtonActions = (item: StageItem): Action[] => {
      const a = item.action ?? '';
      const at = item.at;
      if (a === 'voltar') return [{ do: 'lastViewed' }];
      if (a === 'carregar:ultimo') return [{ do: 'load', slot: 'latest' }];
      if (a === 'novo_jogo') return [{ do: 'newGame' }];
      if (a.startsWith('ir:')) {
        const raw = a.slice(3);
        const target: JumpTarget = raw.startsWith('#')
          ? { label: raw.slice(1), raw, at }
          : raw.includes('#')
            ? { scene: raw.split('#')[0] as string, label: raw.split('#')[1] as string, raw, at }
            : { scene: raw, raw, at };
        const t = resolveTarget(k, target);
        return t ? toActions(flowFrom(t.scene, t.pc), null) : [];
      }
      if (a.startsWith('menu:')) {
        const m = Object.hasOwn(BUTTON_MENUS, a.slice(5)) ? BUTTON_MENUS[a.slice(5)] : undefined;
        if (!m) {
          diag({
            severity: 'error',
            code: 'roteiro.botao',
            message: `acao=${a}: menu desconhecido (${[...Object.keys(BUTTON_MENUS), ...Object.keys(BUTTON_QUICK_SLOTS)].join(', ')})`,
            at,
          });
          return [];
        }
        if ((m === 'backlog' || m === 'quit') && !env.features.menus.has(m)) {
          diag({
            severity: 'warning',
            code: 'roteiro.f8',
            message: `acao=${a} ainda sem efeito: o formato não tem menu "${m}" (S0 marco 1)`,
            at,
          });
          return [];
        }
        return [{ do: 'menu', menu: m } as Action];
      }
      if (a.startsWith('revisitar:')) {
        const sc = sceneIdx.get(a.slice(10)) ?? sceneIdx.get(a.slice(10).toLowerCase());
        if (sc === undefined) {
          diag({ severity: 'error', code: 'roteiro.botao', message: `acao=${a}: cena desconhecida`, at });
          return [];
        }
        if (!env.features.replay) {
          diag({
            severity: 'warning',
            code: 'roteiro.f8',
            message: `acao=${a} ainda sem efeito: o formato não tem startChapter replay (S0 marco 1)`,
            at,
          });
          return [];
        }
        const chap = (drafts[sc] as SceneDraft).chapter.id;
        const firstId = (slideIds[sc] as string[])[0];
        return [
          {
            do: 'startChapter',
            chapter: chap,
            mode: 'replay',
            ...(firstId ? { at: firstId } : {}),
          } as unknown as Action,
        ];
      }
      diag({
        severity: 'error',
        code: 'roteiro.botao',
        message: `acao="${a}" desconhecida (voltar, retomar, ir:<alvo>, chamar:<alvo>, retornar[:titulo|:<alvo>], menu:…, revisitar:<cena>[:cena|:capitulo], carregar:ultimo, novo_jogo)`,
        at,
      });
      return [];
    };

    // relatórios da cena
    const counts = { falas: 0, narracoes: 0, passos: 0, menus: 0 };
    let words = 0;
    let run = 0;
    let longest = 0;
    const imagesUsed = new Set<string>();
    const overFull: Record<string, number> = {};

    for (const s of d.slides) {
      const id = ids[s.index] as string;
      const si = s.segment;
      const seg = d.segments[si] as { key: string; base: number };
      const isBase = seg.base === s.index;
      const parent = isBase ? undefined : (s.pageParent ?? seg.base);
      const state = stateOfSlide(s);
      effState.set(s.index, state);
      const slide: Slide = {
        id,
        hidden: false,
        kind: s.kind === 'step' ? 'cutscene' : 'dialogue',
        background: { type: 'none' },
        objects: [],
        advance: { onClick: false },
      };
      if (s.index === 0) slide.name = d.scene.id;
      else if (isBase) slide.name = `${d.scene.id} #${seg.key}`;
      const objects: SceneObject[] = [];
      if (isBase) {
        // TODOS os objetos do trecho, na ordem das camadas; os ausentes daqui, ocultos
        const first = segItems[si] as Map<string, { item: StageItem | null; state: ObjState; order: number }>;
        const entries = [...first.entries()].filter(([idt]) => idt !== 'grupo:palco');
        entries.sort((a, b) => {
          const la = a[0].startsWith('fundo:') ? -1 : layerIndex(a[1].item?.layer ?? '');
          const lb = b[0].startsWith('fundo:') ? -1 : layerIndex(b[1].item?.layer ?? '');
          return la - lb || a[1].order - b[1].order;
        });
        const built: SceneObject[] = [];
        const recorded = new Map<string, ObjState>();
        for (const [identity, f] of entries) {
          const here = state.get(identity);
          const st = here ?? f.state;
          const o = buildObject(si, identity, f.item, st, !!here);
          if (o) built.push(o);
          recorded.set(identity, { ...st, visible: !!here });
        }
        if (d.hasShake) {
          const gid = objIdOf(si, 'grupo:palco');
          if (gid)
            objects.push({
              id: gid,
              name: 'Palco',
              kind: 'group',
              x: r6(gx),
              y: r6(gy),
              w: r6(W * (1 + 2 * groupBleed)),
              h: r6(H * (1 + 2 * groupBleed)),
              identity: 'grupo:palco',
              children: built,
            });
          recorded.set('grupo:palco', state.get('grupo:palco') as ObjState);
        } else objects.push(...built);
        effState.set(s.index, recorded);
        slide.background = d.hasShake
          ? { type: 'solid', color: '#000000' }
          : fillOf(s.background, (a) => assetIdOf(a, s.at));
        effBg.set(s.index, s.background);
      } else {
        const pstate = effState.get(parent as number) as Map<string, ObjState>;
        const overrides: Record<ObjectId, ObjectOverride> = {};
        const eff = new Map(pstate);
        for (const [identity, pst] of pstate) {
          if (identity === 'grupo:palco') continue;
          const now = state.get(identity);
          const oid = objIdOf(si, identity);
          if (!oid) continue;
          const o: ObjectOverride = {};
          const nextVisible = !!now;
          if (nextVisible !== pst.visible) o.hidden = !nextVisible;
          if (now) {
            if (now.alias !== undefined && now.alias !== pst.alias) {
              const asset = assetIdOf(now.alias, s.at);
              const item = s.stage.get(identity);
              if (asset) o.image = { asset, ...(item?.alpha !== undefined ? { alpha: item.alpha } : {}) };
              if (item?.kind === 'character' && item.code) useSprite(item.code, item.spriteKey, now.alias);
            }
            const b = rel(now.box);
            const pb = rel(pst.box);
            if (r6(b.x) !== r6(pb.x)) o.x = r6(b.x);
            if (r6(b.y) !== r6(pb.y)) o.y = r6(b.y);
            if (r6(b.w) !== r6(pb.w)) o.w = r6(b.w);
            if (r6(b.h) !== r6(pb.h)) o.h = r6(b.h);
            if (now.flipH !== pst.flipH) o.flipH = now.flipH;
            if (now.text !== undefined && now.text !== pst.text) {
              const item = s.stage.get(identity);
              if (item)
                o.text = { ...textOf(item, now.text).body, ...(item.kind === 'button' ? { role: 'ui' as const } : {}) };
            }
            eff.set(identity, { ...now, visible: true });
          } else eff.set(identity, { ...pst, visible: false });
          if (Object.keys(o).length) overrides[oid] = o;
        }
        for (const identity of state.keys())
          if (!pstate.has(identity))
            diag({
              severity: 'error',
              code: 'roteiro.interno',
              message: `item ${identity} fora do slide-base do trecho`,
              at: s.at,
            });
        effState.set(s.index, eff);
        slide.inherits = { from: ids[parent as number] as string };
        const pbg = effBg.get(parent as number) ?? null;
        if (!d.hasShake && !sameBg(pbg, s.background)) {
          slide.inherits.ownBackground = true;
          slide.background = fillOf(s.background, (a) => assetIdOf(a, s.at));
        }
        effBg.set(s.index, d.hasShake ? pbg : s.background);
        if (Object.keys(overrides).length) slide.overrides = overrides;
        const tr = transient.get(parent as number);
        if (tr?.length) slide.removed = [...tr];
      }
      // layout e fala
      const layoutId = layoutIdOf(s.layout);
      slide.layout = layoutId;
      if (s.line) {
        const line: DialogueLine = { runs: s.line.runs.map((r) => ({ ...r })) };
        if (s.line.speaker) {
          const c = env.cast.character(s.line.speaker);
          if (c) {
            line.speaker = c.id;
            usedCodes.add(s.line.speaker);
          }
          if (s.line.spriteKey !== undefined) {
            line.expression = s.line.spriteKey;
            const sp = env.cast.sprite(s.line.speaker, s.line.spriteKey);
            if (sp) useSprite(s.line.speaker, s.line.spriteKey, sp.alias);
          }
        }
        if (s.line.name !== undefined) line.name = s.line.name;
        if (s.line.clear) line.clear = true;
        if (s.line.anchorIdentity) {
          const oid = objIdOf(si, s.line.anchorIdentity);
          if (oid) line.anchor = oid;
        }
        if (s.line.noPortrait && env.features.portrait) (line as DialogueLine & { portrait?: null }).portrait = null;
        if (s.line.speaker && !s.line.noPortrait && layoutId && hasCoverPortrait(layoutDefs.get(layoutId))) {
          const key = s.line.spriteKey;
          const alias =
            (key !== undefined ? env.cast.sprite(s.line.speaker, key)?.alias : undefined) ??
            env.cast.character(s.line.speaker)?.icon;
          if (alias) coverPortraits.add(alias);
        }
        slide.line = line;
      }
      // timeline
      const effects: Effect[] = [];
      for (const e of s.effects) {
        const oid = objIdOf(si, e.identity);
        if (!oid) {
          diag({
            severity: 'error',
            code: 'roteiro.efeito',
            message: `efeito em "${e.identity}", que não está no palco`,
            ...(e.at ? { at: e.at } : {}),
          });
          continue;
        }
        const intensity = env.features.intensity ? e.intensity : undefined;
        if (e.behaviors)
          effects.push({
            target: { object: oid },
            class: e.effectClass ?? 'emph',
            start: 'with',
            delay: 0,
            behaviors: [...e.behaviors],
            ...(intensity ? { intensity } : {}),
          } as Effect);
        else if (e.primitives)
          effects.push(
            primitivesEffect(oid, e.primitives, {
              stageW: W,
              stageH: H,
              ...(intensity ? { intensity } : {}),
              ...(e.role ? { role: e.role } : {}),
            }),
          );
      }
      for (const sh of s.shakes) {
        const oid = objIdOf(si, sh.identity ?? 'grupo:palco');
        if (!oid) continue;
        effects.push(
          shakeEffect(oid, sh.strength, {
            stageW: W,
            stageH: H,
            ...(env.features.intensity ? { intensity: 'shake' as const } : {}),
          }),
        );
      }
      if (s.hideBoxMs && layoutId) {
        for (const slot of layoutDefs.get(layoutId)?.slots ?? [])
          effects.push({
            target: { object: slot.object },
            class: 'entr',
            start: 'with',
            delay: s.hideBoxMs,
            fill: 'hold',
            behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
          });
      }
      if (effects.length) slide.timeline = { main: [{ trigger: 'auto', effects }] };
      if (s.transition) slide.transition = s.transition;
      if (s.bgm !== undefined) slide.bgm = s.bgm;
      if (s.autoStop && env.features.autoStop) (slide as Slide & { autoStop?: boolean }).autoStop = true;
      if (s.autoHoldMs !== undefined && env.features.autoHoldMs)
        (slide as Slide & { autoHoldMs?: number }).autoHoldMs = s.autoHoldMs;
      // fluxo
      const pc = pcOfSlide[k]?.get(s.index) as number;
      const preludeActs: Action[] = [];
      for (let q = preludeStart(d.instrs, pc, targetsOf[k] as Set<number>); q < pc; q++)
        preludeActs.push(...actsAt(k, q));
      const onward = toActions(flowFrom(k, pc + 1), id);
      if (s.choice) {
        // opções: objetos próprios do slide do menu
        const ch = s.choice;
        const o = SCREENPLAY_CONFIG.options;
        const n = ch.options.length;
        // a faixa e a largura: o padrão do núcleo, ou a posição pedida pela extensão (gancho (a), PE07)
        const pl = ch.placement;
        const clamp01 = (v: number | undefined): number | undefined =>
          v === undefined || !Number.isFinite(v) ? undefined : Math.min(1, Math.max(0, v));
        const bandTop = clamp01(pl?.top) !== undefined ? (clamp01(pl?.top) as number) * H : o.top * (H / 540);
        const bandBottom =
          clamp01(pl?.bottom) !== undefined ? (clamp01(pl?.bottom) as number) * H : o.bottom * (H / 540);
        const band = Math.max(0, bandBottom - bandTop);
        const h = Math.min(o.height * (H / 540), (band - o.gap * (n - 1)) / Math.max(1, n));
        const total = n * h + (n - 1) * o.gap;
        // v0.6 (PE33): `pilha=topo|base` encosta a pilha inteira no alto/pé da faixa (sem ela, centrada)
        const top =
          pl?.stack === 'top'
            ? bandTop
            : pl?.stack === 'bottom'
              ? bandBottom - total
              : (bandTop + bandBottom) / 2 - total / 2;
        const w = W * (clamp01(pl?.width) || o.widthFraction);
        const margin = W * 0.04;
        const left = pl?.align === 'esquerda' ? margin : pl?.align === 'direita' ? W - margin - w : (W - w) / 2;
        const items: string[] = [];
        const conds: string[] = [];
        let alwaysVisible = false;
        ch.options.forEach((opt, j) => {
          const oid = opts.get(opt.key) as string;
          items.push(oid);
          const target = resolveTarget(k, opt.node.target);
          const assigns: Action[] = [];
          for (const a of opt.node.assigns) assigns.push(...assignActions(actEnvFor(k), a.name, a.op, a.value, a.at));
          const click = [...assigns, ...(target ? toActions(flowFrom(target.scene, target.pc), id) : [])];
          const cond = opt.node.cond ? translate(k, opt.node.cond.source, opt.node.cond.at) : undefined;
          if (cond) conds.push(cond);
          else alwaysVisible = true;
          objects.push({
            id: oid,
            name: `Opção ${j + 1}`,
            kind: 'shape',
            x: r6(left),
            y: r6(top + j * (h + o.gap)),
            w: r6(w),
            h: r6(h),
            geometry: { preset: 'roundRect' },
            fill: { type: 'solid', color: '#1E1E2EE6' },
            line: { width: 1.5, fill: { type: 'solid', color: '#FFFFFF' } },
            text: {
              insets: { l: 10, t: 4, r: 10, b: 4 },
              anchor: 'ctr',
              wrap: true,
              autofit: 'normal',
              role: 'ui',
              paragraphs: [
                {
                  align: 'ctr',
                  runs: opt.node.runs.map((r) => ({
                    ...r,
                    font: SCREENPLAY_CONFIG.font,
                    size: o.fontSize * (H / 540),
                    color: '#FFFFFF',
                  })),
                },
              ],
            },
            ui: true,
            tags: ['choice'],
            on: { click },
            ...(cond ? { visibleWhen: cond } : {}),
          } as SceneObject);
        });
        slide.choices = { items, wrap: true, ...(pl?.stack ? { align: pl.stack } : {}) };
        transient.set(s.index, items);
        if (ch.fechaVazio) {
          if (alwaysVisible)
            diag({
              severity: 'warning',
              code: 'roteiro.escolha',
              message: 'fecha-vazio sem efeito: há opção sem condição (o menu nunca fica vazio)',
              at: ch.node.at,
            });
          else {
            const t = resolveTarget(k, ch.fechaVazio);
            if (t)
              preludeActs.push({
                do: 'if',
                cond: conds.map((c) => `!(${c})`).join(' && '),
                then: toActions(flowFrom(t.scene, t.pc), null),
              });
          }
        }
        // o toque é das escolhas (FORMATO §5.7): sem "tocar em qualquer lugar", que avançaria em silêncio
        // (flow.tapAnywhereMenu do Verificar)
        slide.advance = { onClick: false };
      } else if (s.buttonsOnly) {
        // PE26 (v0.6): `@clique botoes` — sem "tocar em qualquer lugar"; sai só pelos botões
        slide.advance = { onClick: false };
        if (![...s.stage.values()].some((it) => it.kind === 'button' && it.action))
          diag({
            severity: 'warning',
            code: 'roteiro.semSaida',
            message: '@clique botoes sem nenhum @botao com acao= no passo: o jogador fica preso',
            at: s.at,
          });
      } else if (s.kind === 'box' || s.step === 'clique' || s.step === 'respiro') {
        slide.advance = { onClick: false, tapAnywhere: true, tapActions: onward };
      } else if (s.step === 'espera' || s.step === 'quebra') {
        const ms = s.step === 'quebra' ? 0 : (s.ms ?? 1000);
        if (isPlainNext(onward)) slide.advance = { onClick: false, afterMs: ms };
        else {
          slide.advance = { onClick: false };
          slide.timers = [{ id: 'roteiro', afterMs: Math.max(1, ms), actions: onward }];
        }
      } else slide.advance = { onClick: false, tapAnywhere: true, tapActions: onward };
      if (preludeActs.length) slide.onEnter = preludeActs;
      slide.objects = objects;
      out.push(slide);

      // quadro para as regras
      const images: FrameImage[] = [];
      if (s.background?.kind === 'image')
        images.push({
          alias: s.background.alias,
          identity: `fundo:${s.background.alias}`,
          layer: env.stage.roleLayer.fundo,
          flipH: false,
          kind: 'background',
          box: { x: 0, y: 0, w: W, h: H },
        });
      let fullscreen: string | undefined;
      for (const it of s.stage.values()) {
        if (s.exiting.has(it.identity) || !it.alias) continue;
        const img = env.catalog.get(it.alias);
        images.push({
          alias: it.alias,
          identity: it.identity,
          layer: it.layer,
          flipH: !!it.flipH,
          box: it.box,
          ...(img ? { art: artBox(img, it.box) } : {}),
          ...(img && it.kind === 'character' ? { eyes: eyeLineY(img, it.box) } : {}),
          ...(it.code ? { character: it.code } : {}),
          ...(it.owner ? { owner: it.owner } : {}),
          kind: it.kind,
        });
        imagesUsed.add(it.alias);
        if (it.kind === 'fullscreen') fullscreen = it.alias;
      }
      if (s.background?.kind === 'image') imagesUsed.add(s.background.alias);
      let portrait: string | null = null;
      if (s.line?.speaker && hasPortraitSlot(layoutId) && !s.line.noPortrait) {
        const key = s.line.spriteKey;
        const sp = key !== undefined ? env.cast.sprite(s.line.speaker, key) : null;
        portrait = sp?.alias ?? null;
      }
      const texts = s.line ? [s.line.plain] : [];
      frames.push({
        scene: d.scene.id,
        slide: id,
        at: s.at,
        mode: s.mode,
        state: s.state,
        images,
        portrait,
        text: texts,
        kind: s.kind,
        chapter: sec.chapter,
        section: sec.section,
        ...(s.line?.speaker ? { speaker: s.line.speaker } : {}),
        ...(s.background?.kind === 'image' ? { background: s.background.alias } : {}),
        ...(fullscreen ? { fullscreen } : {}),
        layout: layoutId,
        meta: s.meta,
      });
      // contagens
      if (s.kind === 'box') {
        if (s.node?.kind === 'speech') counts.falas++;
        else counts.narracoes++;
        words += countWords(s.line?.plain ?? '');
        run++;
        longest = Math.max(longest, run);
        if (fullscreen) overFull[fullscreen] = (overFull[fullscreen] ?? 0) + 1;
      } else counts.passos++;
      if (s.choice) {
        counts.menus++;
        run = 0;
      }
    }
    const existing = sectionSlides.get(`${sec.chapter}/${sec.section}`);
    if (existing) existing.push(...out);
    else {
      sectionSlides.set(`${sec.chapter}/${sec.section}`, out);
      sections.push({ format: FORMAT_ID, chapter: sec.chapter, section: sec.section, slides: out });
    }
    scenesOut.push({
      id: d.scene.id,
      file: d.scene.file,
      chapter: sec.chapter,
      section: sec.section,
      order: k + 1,
      ...(d.scene.title !== undefined ? { title: d.scene.title } : {}),
      slides: entryId ? [entryId, ...ids] : ids,
      counts,
      words,
      longestRun: longest,
      images: [...imagesUsed].sort(),
      meta: d.meta,
      menus: d.menus.map((m) => ({ ...m, slide: ids[m.slide] as string })),
      boxesOverFullscreen: overFull,
    });
  });

  // --- personagens -------------------------------------------------------------------------------
  const characters: Character[] = [];
  for (const code of [...usedCodes].sort()) {
    const c = env.cast.character(code);
    if (!c) continue;
    const sprites: Record<string, string> = {};
    for (const [key, alias] of [...(usedSprites.get(code) ?? new Map<string, string>())].sort((a, b) =>
      a[0] < b[0] ? -1 : 1,
    )) {
      const id = assetIdOf(alias);
      if (id && key !== '') sprites[key] = id;
    }
    const icon = c.icon ? assetIdOf(c.icon) : undefined;
    characters.push({
      id: c.id,
      name: c.name,
      color: c.color,
      ...(icon ? { icon } : {}),
      ...(Object.keys(sprites).length ? { sprites } : {}),
      ...(c.side ? { side: c.side } : {}),
    });
  }

  // --- capítulos ---------------------------------------------------------------------------------
  // v0.6 (PE35): a pausa do TOPO do roteiro.json com cena fora do projeto gerado = aviso (os capítulos ficam com a nativa)
  if (env.config.pause !== undefined) {
    const p = sceneIdx.get(env.config.pause) ?? sceneIdx.get(env.config.pause.toLowerCase());
    if (p === undefined)
      diag({
        severity: 'warning',
        code: CONFIG_PAUSE,
        message: `pausa "${env.config.pause}" (topo do roteiro.json) não é uma cena do projeto gerado (inexistente, gerar: false ou fora do escopo) — os capítulos sem pausa própria ficam com a pausa nativa`,
        at: { file: 'roteiro.json', line: 1, column: 1 },
      });
  }
  const chapters: Chapter[] = [];
  for (const ch of env.config.chapters) {
    const ks = chapterScenes.get(ch.id) ?? [];
    if (!ks.length) continue;
    const secs: Section[] = [];
    const seen = new Set<string>();
    for (const k of ks) {
      const so = sectionOf[k] as { chapter: string; section: string; file: string };
      if (seen.has(so.section)) continue;
      seen.add(so.section);
      const d = drafts[k] as SceneDraft;
      const list = sectionSlides.get(`${so.chapter}/${so.section}`) ?? [];
      secs.push({
        id: so.section,
        title: env.config.granularity === 'capitulo' ? ch.title : (d.ponto ?? ch.title),
        file: so.file,
        slides: list.map((s) => s.id),
      });
    }
    // F8.03a-fix (rodada 3): com `@se`/`->` antes da 1ª caixa da 1ª cena, o capítulo começa no slide de ENTRADA, que
    // decide (na v0.2 era só o aviso `roteiro.inicioCondicional`)
    const start = entryIds.get(ks[0] as number) ?? ((slideIds[ks[0] as number] as string[])[0] as string);
    let pauseSlide: string | undefined;
    if (ch.pause) {
      const p = sceneIdx.get(ch.pause) ?? sceneIdx.get(ch.pause.toLowerCase());
      if (p === undefined && ch.pauseInherited) {
        // o aviso roteiro.pausa sai uma vez, antes dos capítulos
      } else if (p === undefined)
        diag({
          severity: 'error',
          code: 'dados.capitulo',
          message: `capítulo ${ch.id}: pausa "${ch.pause}" não é uma cena do roteiro`,
        });
      else pauseSlide = (slideIds[p] as string[])[0];
    }
    let unlock: string | undefined;
    if (ch.unlockWhen) {
      const problem = checkExpr(ch.unlockWhen, 'profile');
      if (problem)
        diag({
          severity: 'error',
          code: 'dados.capitulo',
          message: `capítulo ${ch.id}: unlockWhen inválido (${problem})`,
        });
      else unlock = ch.unlockWhen;
    }
    chapters.push({
      id: ch.id,
      title: ch.title,
      start,
      sections: secs,
      kind: ch.kind,
      onEnd: 'endShow',
      ...(unlock ? { unlockWhen: unlock } : {}),
      ...(pauseSlide ? { pauseSlide } : {}),
      ...(ch.lockedTitle && env.features.lockedTitle ? { lockedTitle: ch.lockedTitle } : {}),
      // PE22: o aviso de conteúdo (F8.15) — num launcher também: o player o mostra na 1ª entrada em qualquer slide
      ...(ch.contentWarning && env.features.contentWarning ? { contentWarning: ch.contentWarning } : {}),
      // PE40 (v0.7): `gravar` → o capítulo grava? (ausente = a regra do formato, `isChapterSaveable`)
      ...(ch.saveable !== undefined ? { saveable: ch.saveable } : {}),
    } as Chapter);
    if (ch.lockedTitle && !env.features.lockedTitle)
      diag({
        severity: 'info',
        code: 'roteiro.f8',
        message: `capítulo ${ch.id}: tituloBloqueado ainda sem efeito (Chapter.lockedTitle, S0 marco 1)`,
      });
    if (ch.contentWarning && !env.features.contentWarning)
      diag({
        severity: 'info',
        code: 'roteiro.f8',
        message: `capítulo ${ch.id}: contentWarning ainda sem efeito (Chapter.contentWarning, F8.15)`,
      });
  }

  // --- variáveis ------------------------------------------------------------------------------------
  const declared = env.config.variables.map((v) => v.name);
  const generated = new Set(chapters.map((c) => c.id));
  const variables: VariableDef[] = [
    ...declared.map((n) => env.variables.get(n) as VariableDef),
    ...[...env.variables.keys()]
      .filter((n) => !declared.includes(n))
      .sort()
      .map((n) => env.variables.get(n) as VariableDef),
  ].filter((v) => {
    // PE06 (F8.03a-fix): variável de capítulo/seção de um capítulo que não entra no projeto gerado (gerar: false,
    // fora do escopo) é OMITIDA com aviso — nunca um erro de integridade
    if ((v.scope === 'chapter' || v.scope === 'section') && v.chapter !== undefined && !generated.has(v.chapter)) {
      diag({
        severity: 'warning',
        code: 'roteiro.variavelForaDoProjeto',
        message: `variável "${v.name}" (escopo ${v.scope === 'chapter' ? 'capítulo' : 'seção'} de ${v.chapter}) omitida: o capítulo ${v.chapter} não entra no projeto gerado`,
        at: { file: 'roteiro.json', line: 1, column: 1 },
      });
      return false;
    }
    return true;
  });

  /**
   * PE04 (F8.03a-fix, rodada 3): o início do jogo (`Project.start`, o "Novo jogo") = o `inicio` declarado no
   * `roteiro.json` (capítulo → o começo dele; cena → o começo dela) ou, sem ele, o começo do 1º capítulo `story` da
   * lista — um `launcher` na frente (galeria, extra, capítulo trazido por `--com-dependencias`) nunca é o início
   * implícito. Nunca em silêncio: `inicio` fora do projeto gerado, num `launcher`, ou nenhum `story` = aviso.
   */
  function resolveProjectStart(): string {
    const story = chapters.find((c) => c.kind !== 'launcher');
    const fallback = (story ?? chapters[0])?.start ?? '';
    const at = { file: 'roteiro.json', line: 1, column: 1 };
    if (!story && chapters.length)
      diag({
        severity: 'warning',
        code: 'roteiro.inicio',
        message: `nenhum capítulo story no projeto gerado: o jogo começa no capítulo launcher ${chapters[0]?.id ?? ''}`,
        at,
      });
    if (declaredStart === undefined) return fallback;
    const ch = chapters.find((c) => c.id === declaredStart);
    let slide: string | undefined;
    let kind: Chapter['kind'] | undefined;
    if (ch) {
      slide = ch.start;
      kind = ch.kind;
    } else if (declaredStartScene !== undefined) {
      const d = drafts[declaredStartScene] as SceneDraft;
      slide = entryIds.get(declaredStartScene) ?? (slideIds[declaredStartScene] as string[])[0];
      kind = chapters.find((c) => c.id === d.chapter.id)?.kind;
    }
    if (!slide) {
      diag({
        severity: 'warning',
        code: 'roteiro.inicio',
        message: `inicio "${declaredStart}" não é um capítulo nem uma cena do projeto gerado (gerar: false, fora do escopo ou inexistente): o jogo começa no 1º capítulo story`,
        at,
      });
      return fallback;
    }
    if (kind === 'launcher')
      diag({
        severity: 'warning',
        code: 'roteiro.inicio',
        message: `inicio "${declaredStart}" fica num capítulo launcher (fora da lista nativa e do Continuar)`,
        at,
      });
    return slide;
  }

  /**
   * v0.6 (PE27): o título desenhado (`Project.titleSlide`) = o começo da cena do `roteiro.json > titulo` (o slide de
   * entrada, se ela tiver um — §5.3). Cena fora do projeto gerado = aviso e sem título; fora de um `launcher` = aviso
   * (vale como escrito, como o `inicio`).
   */
  function resolveTitleSlide(): string | undefined {
    const name = env.config.titleScene;
    if (name === undefined) return undefined;
    const at = { file: 'roteiro.json', line: 1, column: 1 };
    const p = sceneIdx.get(name) ?? sceneIdx.get(name.toLowerCase());
    const ch = p === undefined ? undefined : chapters.find((c) => c.id === (drafts[p] as SceneDraft).chapter.id);
    const slide = p === undefined || !ch ? undefined : (entryIds.get(p) ?? (slideIds[p] as string[] | undefined)?.[0]);
    if (!slide || !ch) {
      diag({
        severity: 'warning',
        code: CONFIG_TITLE,
        message: `titulo "${name}" não é uma cena do projeto gerado (inexistente, gerar: false ou fora do escopo) — sem título desenhado (a tela de título nativa)`,
        at,
      });
      return undefined;
    }
    if (ch.kind !== 'launcher')
      diag({
        severity: 'warning',
        code: CONFIG_TITLE,
        message: `titulo "${name}" fica no capítulo ${ch.id}, que não é launcher: o autosave e o Continuar o tratariam como história — ponha a cena num capítulo "tipo": "launcher"`,
        at,
      });
    return slide;
  }

  // redirects: só para slides que existem
  const existing = new Set([...drafts.flatMap((_, k) => slideIds[k] as string[]), ...entryIds.values()]);
  const finalRedirects: Record<string, string> = {};
  for (const [a, b] of Object.entries(collapseRedirects(redirects)).sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (existing.has(a)) continue;
    if (!existing.has(b)) {
      diag({ severity: 'info', code: 'roteiro.redirect', message: `redirect ${a} → ${b} sem destino (descartado)` });
      continue;
    }
    finalRedirects[a] = b;
  }

  // v0.6 (PE29): o foco (os olhos, o centro da arte útil) dos retratos mostrados numa vaga cover
  for (const alias of [...coverPortraits].sort()) {
    const id = assetIdOf(alias);
    const img = env.catalog.get(alias);
    const entry = id ? assetEntries[id] : undefined;
    if (id && img && entry && img.kind === 'image') assetEntries[id] = { ...entry, focus: portraitFocus(img) };
  }
  const titleSlide = resolveTitleSlide();
  const firstChapter = chapters[0];
  const options = env.config.options;
  const project: Project = {
    format: FORMAT_ID,
    id: env.config.projectId,
    title: env.config.title,
    locale: 'pt-BR',
    stage: { w: W, h: H },
    start: resolveProjectStart(),
    chapters,
    variables,
    tables: [],
    tracks: [...tracks.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
    characters,
    layouts: [...layoutDefs.values()].sort(
      (a, b) => DEFAULT_LAYOUT_IDS.indexOf(a.id) - DEFAULT_LAYOUT_IDS.indexOf(b.id) || (a.id < b.id ? -1 : 1),
    ),
    fonts: { substitutions: {} },
    player: {
      ...DEFAULT_PLAYER_SETTINGS,
      ...(options.length && env.features.options ? ({ options } as object) : {}),
      // v0.6 (PE27): roteiro.json > jogador
      ...env.config.player,
    },
    assets: Object.fromEntries(Object.entries(assetEntries).sort((a, b) => (a[0] < b[0] ? -1 : 1))),
    contentVersion: 1,
    ...(Object.keys(finalRedirects).length ? { redirects: { slides: finalRedirects } } : {}),
    ...(titleSlide ? { titleSlide } : {}),
  };
  if (options.length && !env.features.options)
    diag({
      severity: 'info',
      code: 'roteiro.f8',
      message: 'opcoes do roteiro.json ainda sem efeito (PlayerSettings.options, S0 marco 1)',
    });
  if (!firstChapter)
    diag({ severity: 'error', code: 'roteiro.vazio', message: 'nenhum capítulo com cenas para gerar' });
  return { project, sections, frames, locks, newIds, scenes: scenesOut, assets };
}

const MIME: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
};

/** Palavras de um texto pela definição ÚNICA do formato (`countIterationUnits`, a do typewriter — §3.9). */
export function countWords(text: string): number {
  if (!text.trim()) return 0;
  return countIterationUnits([{ runs: [{ text, font: SCREENPLAY_CONFIG.font, size: 1, color: '#000000' }] }], 'word');
}
