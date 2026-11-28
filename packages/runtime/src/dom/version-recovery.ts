/**
 * R1 (F7) — REPUBLICAR SEM MISTURAR VERSÕES: a fonte de slides que se recupera quando o site é republicado no meio de
 * uma partida (PLANO_F7 R1, F7_DESENHO §10).
 *
 * O problema: o jogador abriu o jogo na versão A (`project.json` + `build.json` na memória) e o autor publicou a B. Com
 * os pedaços de seção com hash no nome (B1), o pedaço de A que ainda não estava na memória dá 404; com os nomes fixos
 * de antes, o pedaço de mesmo nome chega com o conteúdo de B e o slide pode faltar nele. Em vez de "Não foi possível
 * carregar o próximo slide", o jogo relê a versão publicada e continua.
 *
 * Regras (normativas para o player):
 * - SINTOMA de versão trocada: HTTP 404/410 num pedaço ou tabela, slide ausente no pedaço que devia tê-lo, slide fora
 *   do projeto, base de herança ausente (F5). Falha de REDE (offline, abortada) e 5xx NÃO são sintoma: ficam com as
 *   novas tentativas de sempre (`createFetchSlideSource`) e o aviso "sem internet".
 * - Com o sintoma: relê `build.json` E `project.json` SEM cache (`cache: 'no-store'`), em paralelo, UMA vez por troca
 *   (vários pedidos que falham juntos esperam a MESMA releitura; o mesmo sintoma na mesma versão não relê de novo antes
 *   de `VERSION_RECOVERY_CONFIG.recheckMs`). Versão nova = `versionKey` diferente (`builtAt` + lista dos pedaços).
 * - A versão relida só vale se o par for COERENTE: mesmo `projectId`, as seções do projeto = as do manifesto, o número
 *   de pedaços de cada seção = `ceil(slides / chunkSlides)`, toda imagem e mídia do manifesto é de um asset do projeto
 *   e — W15 (G4), com `BuildManifest.projectSha256` — o sha256 dos BYTES do `project.json` relido é o do manifesto (um
 *   `project.json` de uma publicação com o `build.json` de outra — cache da hospedagem no meio da troca — é recusado e o
 *   erro original continua; com o hash, mesmo quando o número de pedaços e os assets não mudaram). Site de antes da
 *   W15 (sem o campo): só a conferência estrutural, como antes.
 * - Troca: fonte interna nova (`createFetchSlideSource` com o projeto e o manifesto novos — o MESMO código de sempre),
 *   evento `version` SÍNCRONO (o player troca o resolvedor de imagens e o projeto ANTES de o slide ser montado) e a
 *   mesma operação de novo, na versão nova. Na memória, os pedaços já lidos de A continuam valendo até a troca: quem
 *   já tem o pedaço joga A de forma coerente (com a retenção do B1 os pedaços de A continuam no ar e nada é relido).
 * - Slide que não existe na versão nova: `SlideRemovedError` (+ evento `removed`) com o destino de
 *   `Project.redirects.slides` da versão nova (como no save), se houver — o player navega para lá ou mostra a tela com
 *   "Voltar ao título" (nunca tela preta, ARQUITETURA §13). A fonte NUNCA devolve um slide com outro ID. Um slide que
 *   uma versão ANTERIOR tinha e a atual não tem é "apagado" na hora, sem reler.
 * - O estado do jogo vivo passa para o projeto novo por `adoptVersionState` (as mesmas regras do carregar um save —
 *   `restoreSave` —, NO LUGAR, sem trocar o slide que está na tela).
 * - O slide que ESTÁ NA TELA veio de uma versão anterior (troca pela pré-carga ou por `check()`): o jogo navega por
 *   `navigationProject(slide da tela)` — a versão nova com os slides apagados de volta, OCULTOS (`bridgeProject`) —
 *   até o próximo slide entrar: o "próximo" do slide da tela é o 1º que vinha depois dele e continua na versão nova, e
 *   um `goto` dele para um slide apagado passa pela fonte (`removed`). Sem isso o jogo ficaria preso no slide da tela
 *   ("slide atual fora do índice").
 *
 * Sem rede própria: usa o `fetch` injetado (ou o global). Nada aqui guarda estado fora da memória.
 */
import {
  ENGINE_ACCEPT,
  InheritanceError,
  assertValidProject,
  buildProjectIndex,
  sha256Hex,
  validateBuildManifest,
  type BuildManifest,
  type Chapter,
  type ChapterId,
  type Project,
  type ProjectIndex,
  type ResolvedSlide,
  type Section,
  type SlideId,
} from '@vnbobo/format';
import { restoreSave, snapshotSave } from '../core/save.ts';
import type { GameState } from '../core/state.ts';
import {
  createFetchSlideSource,
  type FetchSlideSourceOptions,
  type ResolvingSlideSource,
  type SlideSourceStats,
} from './source.ts';

/** Constantes da recuperação de versão (config, não números soltos no código). */
export const VERSION_RECOVERY_CONFIG = {
  /** O mesmo sintoma (mesmo slide/tabela) na MESMA versão só relê o `build.json` de novo depois disto (ms). */
  recheckMs: 30_000,
  /** Arquivos relidos (relativos à pasta `game/`). */
  manifestFile: 'build.json',
  projectFile: 'project.json',
  /**
   * Versões ANTERIORES guardadas (só projeto e índice, sem pedaços): de onde veio o slide da tela
   * (`navigationProject`) e quais slides foram apagados (`removed` sem reler).
   */
  keepVersions: 4,
} as const;

/** Resposta mínima de `fetch` (a mesma de `FetchSlideSourceOptions.fetch`). */
export interface VersionFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  /**
   * W15 (G4): o texto do arquivo (o `fetch` do navegador tem). Com ele, o `project.json` relido é conferido contra
   * `BuildManifest.projectSha256`; sem ele (resposta só com `json()`), só a conferência estrutural.
   */
  text?(): Promise<string>;
}
export type VersionFetch = (url: string) => Promise<VersionFetchResponse>;

/** Uma versão publicada do jogo, como a sessão a conhece. */
export interface GameVersion {
  readonly project: Project;
  readonly manifest: BuildManifest;
  /** Identidade (`versionKey`). */
  readonly key: string;
  /** 0 = a versão com que a sessão abriu; +1 a cada troca. */
  readonly generation: number;
}

/** O que levou a reler a versão publicada. */
export interface VersionTrigger {
  kind: 'slide' | 'table' | 'prefetch' | 'check';
  /** Slide, tabela ou `''` (pré-carga/conferência). */
  id: string;
  reason: 'notFound' | 'missingInChunk' | 'outsideProject' | 'missingBase' | 'manual';
}

/** Troca de versão (o player troca o resolvedor de imagens, o projeto e mostra "Jogo atualizado"). */
export interface VersionChange {
  readonly previous: GameVersion;
  readonly current: GameVersion;
  readonly trigger: VersionTrigger;
}

export type VersionEvent =
  | { type: 'version'; change: VersionChange }
  /** O slide pedido não existe na versão nova (`redirect` = destino de `Project.redirects.slides`, se houver). */
  | { type: 'removed'; slide: SlideId; redirect?: SlideId; version: GameVersion }
  /** Diagnóstico (o player manda para o log do F2). */
  | { type: 'log'; level: 'debug' | 'info' | 'warn'; message: string };

/** O slide pedido não existe mais na versão publicada (o jogo trata como slide que não carrega). */
export class SlideRemovedError extends Error {
  readonly slide: SlideId;
  readonly redirect: SlideId | undefined;
  constructor(slide: SlideId, redirect: SlideId | undefined) {
    super(
      `o slide ${slide} não existe na versão nova do jogo` +
        (redirect !== undefined ? ` (o novo endereço dele é ${redirect})` : ''),
    );
    this.name = 'SlideRemovedError';
    this.slide = slide;
    this.redirect = redirect;
  }
}

/** Opções (as de `createFetchSlideSource` + as da releitura). */
export interface VersionedSlideSourceOptions extends Omit<FetchSlideSourceOptions, 'manifest'> {
  /** O manifesto publicado (obrigatório: sem ele não há versão a conferir — prévia/editor usam a fonte simples). */
  manifest: BuildManifest;
  /**
   * Leitura SEM cache de `build.json`/`project.json` na releitura. Padrão: o `fetch` injetado (testes) ou
   * `fetch(url, { cache: 'no-store' })` (nem o cache HTTP — o GitHub Pages manda `max-age=600` — nem revalidação).
   */
  fetchFresh?: VersionFetch;
  /** Relógio (ms) da janela `recheckMs` (testes). Padrão `Date.now`. */
  now?: () => number;
}

/** Diagnóstico da recuperação (sai em `stats().versions`). */
export interface VersionStats {
  generation: number;
  key: string;
  /** Releituras do `build.json` feitas nesta sessão. */
  rereads: number;
  /** Trocas de versão. */
  swaps: number;
  /** Releituras que não acharam versão nova (ou acharam um par incoerente). */
  unchanged: number;
  /** Slides pedidos que não existem mais (`SlideRemovedError`). */
  removed: number;
  /** Respostas 404/410 vistas na fonte. */
  notFound: number;
}

/** Fonte de slides que se recupera de uma versão nova publicada. */
export interface VersionedSlideSource extends ResolvingSlideSource {
  /** A versão em uso agora. */
  version(): GameVersion;
  /** Eventos (`version`, `removed`, `log`); os ouvintes rodam SÍNCRONOS. Devolve o "desligar". */
  on(listener: (e: VersionEvent) => void): () => void;
  /** Relê a versão publicada agora (respeita a janela `recheckMs`); devolve a troca ou `null`. */
  check(): Promise<VersionChange | null>;
  /**
   * O projeto pelo qual o JOGO navega enquanto `onScreen` está na tela: a versão atual quando o slide veio dela (ou não
   * há slide); senão a ponte `bridgeProject(versão de onde ele veio, versão atual, onScreen)`. O player passa ao
   * `Game.adoptProject` na troca e de novo a cada slide que entra, até ser a versão atual.
   */
  navigationProject(onScreen: SlideId | null): Project;
  stats(): SlideSourceStats & { versions: VersionStats };
}

// ---------------------------------------------------------------------------------------------------------------------
// Identidade e coerência de uma versão (puras)
// ---------------------------------------------------------------------------------------------------------------------

/** FNV-1a de 32 bits em hex (identidade curta; não é segurança). */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Identidade de uma versão publicada: `builtAt` + a lista dos pedaços (com os nomes por hash do B1, a lista já muda
 * com o conteúdo; com os nomes fixos de antes, o `builtAt` é o que muda).
 */
export function versionKey(manifest: Pick<BuildManifest, 'builtAt' | 'sections' | 'chunkSlides'>): string {
  const sections = Object.keys(manifest.sections)
    .sort()
    .map((k) => `${k}=${(manifest.sections[k] ?? []).join(',')}`)
    .join(';');
  return `${manifest.builtAt}|${manifest.chunkSlides}|${fnv1a(sections)}`;
}

/**
 * W15 (G4): o TEXTO do `project.json` é o que o `build.json` publicado diz (`BuildManifest.projectSha256` = sha256
 * dos bytes UTF-8)? Devolve o motivo ou `null` — `null` também quando o manifesto não traz o campo (site de antes da
 * W15, prévia) ou quando o texto não está disponível (`undefined`/`null`: só a conferência estrutural).
 */
export function projectFileMismatch(
  projectText: string | null | undefined,
  manifest: Pick<BuildManifest, 'projectSha256'>,
): string | null {
  const want = manifest.projectSha256;
  if (want === undefined || projectText === undefined || projectText === null) return null;
  const got = sha256Hex(projectText);
  return got === want
    ? null
    : `project.json de outra publicação (sha256 ${got.slice(0, 12)}…, o build.json diz ${want.slice(0, 12)}…)`;
}

/**
 * O `project.json` e o `build.json` são da MESMA publicação? (mesmo `projectId`; W15: com `projectSha256` no
 * manifesto e o texto do `project.json` em `opts.projectText`, o sha256 dos bytes bate — `projectFileMismatch`; cada
 * seção do projeto com `ceil(slides / chunkSlides)` pedaços no manifesto; nenhuma seção a mais no manifesto; toda
 * imagem do manifesto — `imageVariantKey`: `<asset>` ou `<asset>-<hash das colorOps>` — e toda mídia são de um asset
 * do projeto). Devolve o motivo ou `null`. Sem o hash (site de antes da W15 ou sem o texto), um par com o mesmo número
 * de pedaços por seção e sem asset novo passa.
 */
export function versionMismatch(
  project: Project,
  manifest: BuildManifest,
  opts: { projectText?: string | null } = {},
): string | null {
  if (manifest.projectId !== project.id)
    return `build.json de outro jogo (${manifest.projectId}, esperado ${project.id})`;
  const file = projectFileMismatch(opts.projectText, manifest);
  if (file) return file;
  const chunk = Math.max(1, manifest.chunkSlides);
  const known = new Set<string>();
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const key = `${ch.id}/${sec.id}`;
      known.add(key);
      const files = manifest.sections[key];
      const want = Math.max(1, Math.ceil(sec.slides.length / chunk));
      if (!files) return `seção ${key} ausente do build.json`;
      if (files.length !== want) return `seção ${key}: ${files.length} pedaço(s) no build.json, ${want} pelo projeto`;
    }
  for (const key of Object.keys(manifest.sections)) if (!known.has(key)) return `seção ${key} só no build.json`;
  for (const key of Object.keys(manifest.images)) {
    if (Object.hasOwn(project.assets, key)) continue;
    // `<asset>-<hash das colorOps>` (o hash não tem `-`)
    const cut = key.lastIndexOf('-');
    const asset = cut < 0 ? key : key.slice(0, cut);
    if (!Object.hasOwn(project.assets, asset)) return `imagem ${asset} só no build.json`;
  }
  for (const asset of Object.keys(manifest.media ?? {}))
    if (!Object.hasOwn(project.assets, asset)) return `mídia ${asset} só no build.json`;
  return null;
}

/** O slide existe no projeto? */
function inProject(index: ProjectIndex, id: SlideId): boolean {
  return index.location.has(id);
}

/** Segue `redirects.slides` (cadeias), sem ciclo; devolve o destino que EXISTE no projeto, ou `undefined`. */
export function redirectedSlide(project: Project, index: ProjectIndex, id: SlideId): SlideId | undefined {
  const map = project.redirects?.slides;
  if (!map) return undefined;
  let cur = id;
  const seen = new Set<string>();
  while (Object.hasOwn(map, cur) && !seen.has(cur)) {
    seen.add(cur);
    cur = map[cur] as SlideId;
  }
  return cur !== id && inProject(index, cur) ? cur : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// A ponte de navegação (puro): sair do slide da tela, que é de uma versão anterior
// ---------------------------------------------------------------------------------------------------------------------

function copySection(s: Section, slides: SlideId[] = [...s.slides]): Section {
  const out: Section = { ...s, slides };
  if (s.hidden) out.hidden = [...s.hidden];
  return out;
}

/**
 * Projeto de NAVEGAÇÃO enquanto o slide da tela (`onScreen`) é da versão `home` e a atual é `next`: `next` com os
 * slides que `home` tinha e `next` não tem DE VOLTA na ordem — cada um logo antes do 1º slide que vinha depois dele em
 * `home` e continua na ponte (no mesmo capítulo); sem nenhum depois, logo depois do último que vinha antes; sem nenhum,
 * no fim do capítulo (ou num capítulo copiado de `home`, quando `next` não o tem). Os devolvidos entram OCULTOS (a
 * ordem de `next` pula todos), menos o `onScreen`, que fica como era em `home`. Assim:
 * - o jogo SAI do slide da tela pela ordem de `home`: o "próximo" é o 1º que vinha depois e continua na versão nova
 *   (de `next`), e o "anterior" o último que vinha antes;
 * - um `goto`/`call`/`return` do slide da tela para um slide apagado passa na checagem do jogo e chega à fonte, que
 *   responde `removed` (destino de `redirects` ou a tela "Este jogo foi atualizado").
 * Os `redirects.slides` dos devolvidos saem (na ponte eles existem; a versão `next` de verdade os aplica quando o jogo
 * a adotar). Nada a devolver = o próprio `next` (mesmo objeto). Só para o jogo (`Game.adoptProject`) até o próximo slide
 * entrar — nunca para a fonte nem para um save.
 */
export function bridgeProject(home: Project, next: Project, onScreen?: SlideId | null): Project {
  const homeIndex = buildProjectIndex(home);
  const nextIndex = buildProjectIndex(next);
  const missing = new Set<SlideId>();
  for (const id of homeIndex.location.keys()) if (!nextIndex.location.has(id)) missing.add(id);
  if (missing.size === 0) return next;
  const chapters: Chapter[] = next.chapters.map((ch) => ({ ...ch, sections: ch.sections.map((s) => copySection(s)) }));
  /** Onde cada slide está na ponte (as seções são as cópias acima: mexer nelas é mexer na ponte). */
  const where = new Map<SlideId, { chapter: ChapterId; section: Section }>();
  for (const ch of chapters)
    for (const s of ch.sections) for (const id of s.slides) where.set(id, { chapter: ch.id, section: s });
  const put = (id: SlideId, chapter: ChapterId, section: Section, at: number): void => {
    section.slides.splice(at, 0, id);
    where.set(id, { chapter, section });
    const hidden = id === onScreen ? homeIndex.hidden.has(id) : true;
    if (hidden) (section.hidden ??= []).push(id);
  };
  for (const hch of home.chapters) {
    const order = homeIndex.chapterSlides.get(hch.id) ?? [];
    for (let i = 0; i < order.length; i++) {
      const id = order[i] as SlideId;
      if (!missing.has(id)) continue;
      const anchor = (j: number): { chapter: ChapterId; section: Section } | undefined => {
        const w = where.get(order[j] as SlideId);
        return w && w.chapter === hch.id ? w : undefined;
      };
      let placed = false;
      for (let j = i + 1; j < order.length && !placed; j++) {
        const w = anchor(j);
        if (w) {
          put(id, w.chapter, w.section, w.section.slides.indexOf(order[j] as SlideId));
          placed = true;
        }
      }
      for (let j = i - 1; j >= 0 && !placed; j--) {
        const w = anchor(j);
        if (w) {
          put(id, w.chapter, w.section, w.section.slides.indexOf(order[j] as SlideId) + 1);
          placed = true;
        }
      }
      if (placed) continue;
      // nenhum vizinho do capítulo na ponte: no fim do capítulo (copiado de `home` se `next` não o tem)
      let ch = chapters.find((c) => c.id === hch.id);
      if (!ch) {
        ch = { ...hch, sections: [] };
        chapters.push(ch);
      }
      const homeSec = hch.sections.find((s) => s.slides.includes(id));
      let sec = ch.sections.find((s) => s.id === homeSec?.id) ?? ch.sections[ch.sections.length - 1];
      if (!sec) {
        sec = copySection(homeSec ?? { id: 'r1-ponte', title: '', file: '', slides: [] }, []);
        delete sec.hidden;
        ch.sections.push(sec);
      }
      put(id, ch.id, sec, sec.slides.length);
    }
  }
  const out: Project = { ...next, chapters };
  const redirects = next.redirects?.slides;
  if (redirects && Object.keys(redirects).some((k) => missing.has(k as SlideId)))
    out.redirects = {
      ...next.redirects,
      slides: Object.fromEntries(Object.entries(redirects).filter(([k]) => !missing.has(k as SlideId))),
    };
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// O estado vivo na versão nova (puro; usado pelo `Game.adoptProject` — gancho pedido ao dono do `game-runtime.ts`)
// ---------------------------------------------------------------------------------------------------------------------

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Torna `dst` igual a `src` trocando só as chaves que mudaram (o que não mudou mantém a identidade). */
function replaceRecord<T>(dst: Record<string, T>, src: Readonly<Record<string, T>>): void {
  for (const k of Object.keys(dst)) if (!Object.hasOwn(src, k)) delete dst[k];
  for (const [k, v] of Object.entries(src)) if (!Object.hasOwn(dst, k) || !same(dst[k], v)) dst[k] = v;
}

function replaceList<T>(dst: T[], src: readonly T[]): void {
  if (!same(dst, src)) dst.splice(0, dst.length, ...src);
}

type LiveState = Omit<GameState, 'entry'>;

/** Instante fixo dos instantâneos internos (o relógio de parede não entra no estado). */
const EPOCH = new Date(0);

function reconcile(target: LiveState, previous: Project, next: Project, index: ProjectIndex, notes: string[]): void {
  // as MESMAS regras de um carregar: redirecionamentos, aliases, correções de conteúdo, variáveis novas no `initial`,
  // referências a slides que não existem mais
  const save = snapshotSave(target as GameState, previous, 'rollback', EPOCH, 'current');
  const r = restoreSave(save, next, index);
  for (const n of r.notes) if (!/^slide \S+ (não existe mais|redirecionado para)/.test(n)) notes.push(n);
  const s = r.state;
  // o slide NA TELA continua o mesmo; só o capítulo dele passa a ser o da versão nova (quando ele existe lá)
  const loc = index.location.get(target.slideId);
  if (loc) target.chapterId = loc.chapter;
  replaceRecord(target.vars, s.vars);
  replaceRecord(target.world.objects, s.world.objects);
  replaceRecord(target.world.identities, s.world.identities);
  replaceList(target.callStack, s.callStack);
  // o histórico continua terminando no slide atual (mesmo que ele não exista na versão nova)
  const history = [...s.history];
  if (target.history[target.history.length - 1] === target.slideId && history[history.length - 1] !== target.slideId)
    history.push(target.slideId);
  replaceList(target.history, history);
  replaceList(target.visited, s.visited);
  if (s.returnTo !== undefined) target.returnTo = s.returnTo;
  else delete target.returnTo;
  if (!s.checkpoint) delete target.checkpoint;
  else if (!same(target.checkpoint, s.checkpoint)) target.checkpoint = s.checkpoint;
}

/**
 * Passa o estado VIVO do jogo da versão `previous` para a `next`, NO LUGAR (quem guarda referência ao estado, às
 * variáveis ou ao mundo continua vendo o objeto certo; o que não mudou mantém a identidade). Mesmas regras do
 * `restoreSave` (redirecionamentos de slides e objetos, `aliases`, `saveFixups` pelo `contentVersion`, variáveis novas
 * com o `initial`, as que não existem mais saem, referências a slides apagados saem da pilha/histórico/visitados/
 * checkpoint) — MENOS a posição: o slide que está na tela continua o atual (`slideId`), e o instantâneo de entrada
 * (`entry`) passa pelas mesmas regras. Relógio de jogo e RNG intactos. Devolve as notas (log do F2).
 */
export function adoptVersionState(
  state: GameState,
  previous: Project,
  next: Project,
  index: ProjectIndex = buildProjectIndex(next),
): string[] {
  const notes: string[] = [];
  reconcile(state, previous, next, index, notes);
  if (state.entry) reconcile(state.entry, previous, next, index, []);
  return notes;
}

// ---------------------------------------------------------------------------------------------------------------------
// A fonte
// ---------------------------------------------------------------------------------------------------------------------

interface Live extends GameVersion {
  readonly index: ProjectIndex;
  readonly inner: ResolvingSlideSource;
}

/**
 * Fonte de slides por `fetch` com recuperação de versão (regras no topo deste arquivo). Mesma assinatura de
 * `createFetchSlideSource` — o player troca uma pela outra (gancho R1 no `app.ts`).
 */
export function createVersionedSlideSource(
  baseUrl: string,
  project: Project,
  opts: VersionedSlideSourceOptions,
): VersionedSlideSource {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const now = opts.now ?? Date.now;
  const plainFetch: VersionFetch = opts.fetch ?? ((url) => fetch(url, { cache: 'no-cache' }));
  const freshFetch: VersionFetch = opts.fetchFresh ?? opts.fetch ?? ((url) => fetch(url, { cache: 'no-store' }));
  const listeners = new Set<(e: VersionEvent) => void>();
  const stats: VersionStats = { generation: 0, key: '', rereads: 0, swaps: 0, unchanged: 0, removed: 0, notFound: 0 };

  /** `fetch` das fontes internas: conta 404/410 (o sintoma de versão trocada). */
  const tracked: VersionFetch = async (url) => {
    const r = await plainFetch(url);
    if (r.status === 404 || r.status === 410) stats.notFound++;
    return r;
  };

  const emit = (e: VersionEvent): void => {
    for (const l of [...listeners]) {
      try {
        l(e);
      } catch (err) {
        // ouvinte quebrado não derruba a fonte (registrado e ignorado)
        if (e.type !== 'log')
          emit({ type: 'log', level: 'warn', message: `versão: ouvinte falhou: ${errorText(err)}` });
      }
    }
  };
  const log = (level: 'debug' | 'info' | 'warn', message: string): void => emit({ type: 'log', level, message });

  const makeLive = (p: Project, m: BuildManifest, generation: number): Live => {
    const { manifest: _m, fetchFresh: _f, now: _n, ...rest } = opts;
    void _m;
    void _f;
    void _n;
    return {
      project: p,
      manifest: m,
      key: versionKey(m),
      generation,
      index: buildProjectIndex(p),
      inner: createFetchSlideSource(base, p, { ...rest, manifest: m, fetch: tracked }),
    };
  };

  let cur = makeLive(project, opts.manifest, 0);
  stats.key = cur.key;
  /** Último instante em que cada sintoma (`tipo:id`) releu NESTA versão. */
  const checked = new Map<string, number>();
  let recovering: Promise<VersionChange | null> | null = null;
  /** Versões ANTERIORES (mais nova primeiro; só projeto e índice). */
  const older: { project: Project; index: ProjectIndex; generation: number }[] = [];
  /** Geração da versão que entregou cada slide por último (de onde veio o slide da tela). */
  const served = new Map<SlideId, number>();
  let bridgeCache: { key: string; project: Project } | null = null;
  /** O slide existia numa versão anterior e não existe na atual: apagado (sem reler). */
  const retired = (id: SlideId): boolean => !inProject(cur.index, id) && older.some((o) => inProject(o.index, id));

  const publicVersion = (v: Live): GameVersion => ({
    project: v.project,
    manifest: v.manifest,
    key: v.key,
    generation: v.generation,
  });

  /** Relê SEM cache; com `text()`, devolve também o texto (o `project.json` é conferido pelo sha256 — G4). */
  const getFresh = async (file: string): Promise<{ json: unknown; text: string | null }> => {
    const r = await freshFetch(base + file);
    if (!r.ok) throw new Error(`HTTP ${r.status} ao reler ${file}`);
    if (typeof r.text === 'function') {
      const text = await r.text();
      return { json: JSON.parse(text) as unknown, text };
    }
    return { json: await r.json(), text: null };
  };

  /** Relê a versão publicada e troca se ela for nova e coerente (uma releitura por vez, compartilhada). */
  const recover = (trigger: VersionTrigger): Promise<VersionChange | null> => {
    if (recovering) return recovering;
    const k = trigger.kind === 'prefetch' || trigger.kind === 'check' ? trigger.kind : `${trigger.kind}:${trigger.id}`;
    const last = checked.get(k);
    if (last !== undefined && now() - last < VERSION_RECOVERY_CONFIG.recheckMs) return Promise.resolve(null);
    checked.set(k, now());
    const from = cur;
    const run = async (): Promise<VersionChange | null> => {
      stats.rereads++;
      let p: Project;
      let m: BuildManifest;
      let projectText: string | null;
      try {
        const [bj, pj] = await Promise.all([
          getFresh(VERSION_RECOVERY_CONFIG.manifestFile),
          getFresh(VERSION_RECOVERY_CONFIG.projectFile),
        ]);
        const mv = validateBuildManifest(bj.json);
        if (!mv.ok) throw new Error(`build.json inválido: ${mv.errors[0]?.message ?? '?'}`);
        m = mv.value;
        // F6 (fechamento, W13 — PENDING da varredura de guardas): quem joga valida como a engine (`ENGINE_ACCEPT`)
        p = assertValidProject(pj.json, ENGINE_ACCEPT);
        projectText = pj.text;
      } catch (e) {
        stats.unchanged++;
        log('warn', `versão: releitura falhou (${describeTrigger(trigger)}): ${errorText(e)}`);
        return null;
      }
      if (from !== cur) return null; // outra troca entrou enquanto relia (não acontece com a releitura única)
      if (versionKey(m) === from.key) {
        stats.unchanged++;
        log('debug', `versão: nada mudou (${describeTrigger(trigger)})`);
        return null;
      }
      if (p.id !== from.project.id) {
        stats.unchanged++;
        log('warn', `versão: project.json de outro jogo (${p.id}) — ignorado`);
        return null;
      }
      const why = versionMismatch(p, m, { projectText });
      if (why) {
        stats.unchanged++;
        log('warn', `versão: project.json e build.json de publicações diferentes (${why}) — continua a anterior`);
        return null;
      }
      const next = makeLive(p, m, from.generation + 1);
      older.unshift({ project: from.project, index: from.index, generation: from.generation });
      older.splice(VERSION_RECOVERY_CONFIG.keepVersions);
      cur = next;
      checked.clear();
      stats.swaps++;
      stats.generation = next.generation;
      stats.key = next.key;
      const change: VersionChange = { previous: publicVersion(from), current: publicVersion(next), trigger };
      log('info', `versão nova publicada (${from.manifest.builtAt} → ${m.builtAt}; ${describeTrigger(trigger)})`);
      emit({ type: 'version', change });
      return change;
    };
    const p = run().finally(() => {
      if (recovering === p) recovering = null;
    });
    recovering = p;
    return p;
  };

  const removed = (id: SlideId): SlideRemovedError => {
    const redirect = redirectedSlide(cur.project, cur.index, id);
    stats.removed++;
    emit({ type: 'removed', slide: id, ...(redirect !== undefined ? { redirect } : {}), version: publicVersion(cur) });
    return new SlideRemovedError(id, redirect);
  };

  /** O erro é sintoma de versão trocada? (`sawGone`: um 404/410 apareceu durante a operação) */
  const symptom = (e: unknown, sawGone: boolean, v: Live, id: SlideId): VersionTrigger['reason'] | null => {
    if (sawGone) return 'notFound';
    if (!inProject(v.index, id)) return 'outsideProject';
    if (e instanceof InheritanceError) return e.problem === 'missing' ? 'missingBase' : null;
    if (e instanceof Error && e.name === 'MissingSlideError') return 'missingInChunk';
    return null;
  };

  const resolved = async (id: SlideId): Promise<ResolvedSlide> => {
    let recovered = false;
    for (let round = 0; ; round++) {
      const v = cur;
      if ((round > 0 && !inProject(v.index, id)) || retired(id)) throw removed(id);
      const g0 = stats.notFound;
      try {
        const r = await v.inner.resolved(id);
        served.set(id, v.generation);
        return r;
      } catch (e) {
        // outra chamada já trocou a versão enquanto esta falhava: tenta uma vez na nova
        if (v !== cur && round < 2) continue;
        if (recovered) throw e;
        const reason = symptom(e, stats.notFound > g0, v, id);
        if (!reason) throw e;
        recovered = true;
        const change = await recover({ kind: 'slide', id, reason });
        if (!change && cur === v) throw e;
      }
    }
  };

  const source: VersionedSlideSource = {
    async get(id) {
      return (await resolved(id)).slide;
    },
    resolved,
    async prefetch(ids) {
      const v = cur;
      const g0 = stats.notFound;
      await v.inner.prefetch(ids); // nunca lança
      if (stats.notFound === g0 || v !== cur) return;
      // um pedaço da pré-carga sumiu: a troca acontece AGORA, fora da navegação (o próximo slide já vem da nova)
      const change = await recover({ kind: 'prefetch', id: '', reason: 'notFound' }).catch(() => null);
      if (change) await cur.inner.prefetch(ids.filter((id) => inProject(cur.index, id)));
    },
    async table(id) {
      let recovered = false;
      for (;;) {
        const v = cur;
        const g0 = stats.notFound;
        try {
          return await v.inner.table(id);
        } catch (e) {
          if (v !== cur && !recovered) {
            recovered = true;
            continue;
          }
          if (recovered || stats.notFound === g0) throw e;
          recovered = true;
          const change = await recover({ kind: 'table', id, reason: 'notFound' });
          if (!change && cur === v) throw e;
        }
      }
    },
    stats() {
      return { ...cur.inner.stats(), versions: { ...stats } };
    },
    version: () => publicVersion(cur),
    navigationProject(onScreen) {
      if (onScreen === null) return cur.project;
      const g = served.get(onScreen);
      let home = g === undefined || g === cur.generation ? undefined : older.find((o) => o.generation === g);
      // veio de uma versão que não está mais guardada (ou não passou por aqui): a mais nova que o tem
      if (!home && !inProject(cur.index, onScreen)) home = older.find((o) => inProject(o.index, onScreen));
      if (!home) return cur.project;
      const key = `${cur.generation}|${home.generation}|${onScreen}`;
      if (bridgeCache?.key !== key) bridgeCache = { key, project: bridgeProject(home.project, cur.project, onScreen) };
      return bridgeCache.project;
    },
    on(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    check: () => recover({ kind: 'check', id: '', reason: 'manual' }),
  };
  return source;
}

function describeTrigger(t: VersionTrigger): string {
  const what = t.kind === 'slide' ? `slide ${t.id}` : t.kind === 'table' ? `tabela ${t.id}` : t.kind;
  const why: Record<VersionTrigger['reason'], string> = {
    notFound: '404',
    missingInChunk: 'ausente no pedaço',
    outsideProject: 'fora do projeto',
    missingBase: 'base ausente',
    manual: 'conferência',
  };
  return `${what}: ${why[t.reason]}`;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
