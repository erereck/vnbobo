/**
 * Estado de `startChapter` (`mode: 'start' | 'continue'` — FORMATO §8): construtores PUROS que devolvem CÓPIAS (o
 * modelo de mutação no topo de `state.ts`). Extraído de `state.ts` na F8 (S1, extração mecânica — nada mudou;
 * `state.ts` reexporta `startChapterState` e `continueChapterState`). Dono depois do S1: F8.09 (onda 2b: a revisita,
 * `mode: 'replay'`, `at`, `set` — `replayChapterState` — e a regra do início do jogo do PE04, `storyStartSlide`).
 */
import {
  emptyWorld,
  valueFitsVariableType,
  type Chapter,
  type ChapterId,
  type JsonValue,
  type Project,
  type ProjectIndex,
  type SlideId,
  type VariableName,
  type WorldState,
} from '@vnbobo/format';
import { createRng } from './rng.ts';
import type { GameState } from './state.ts';

/** Cópia profunda de JSON puro (a lib ES pura não tem `structuredClone`) — a mesma de `state.ts`. */
function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Semente nova quando o chamador não passa uma — a mesma regra de `state.ts`. */
function freshSeed(): string {
  return `seed-${Math.floor(Math.random() * 0x7fffffff).toString(36)}-${Math.floor(Math.random() * 0x7fffffff).toString(36)}`;
}

/** O capítulo pedido (inexistente = `RangeError`, como em `state.ts`). */
function chapterDef(project: Pick<Project, 'chapters'>, chapter: ChapterId) {
  const ch = project.chapters.find((c) => c.id === chapter);
  if (!ch) throw new RangeError(`Capítulo inexistente: ${chapter}`);
  return ch;
}

/** Mundo sem as sobrescritas feitas no capítulo dado (`WorldOverride.chapter`). */
function worldWithoutChapter(world: WorldState, chapter: ChapterId): WorldState {
  const out = emptyWorld();
  for (const [k, v] of Object.entries(world.objects)) if (v.chapter !== chapter) out.objects[k] = cloneJson(v);
  for (const [k, v] of Object.entries(world.identities)) if (v.chapter !== chapter) out.identities[k] = cloneJson(v);
  return out;
}

/**
 * `startChapter mode=start` (PURO). `base` = jogo em andamento nesta sessão, ou o estado do
 * save mais recente do PROJETO, ou null (variáveis `series` no `initial`). Vai a
 * `chapter.start`; zera as variáveis `scope: 'chapter'` DESTE capítulo; apaga do mundo as
 * mudanças feitas nele (`WorldOverride.chapter === chapter`); limpa pilha e histórico; tira
 * dos visitados os slides do capítulo (via `index.location`); `returnTo` = quem pediu.
 * Variáveis `chapter` de OUTROS capítulos, mundo dos outros capítulos, música tocando, tempo
 * de jogo e RNG vêm de `base` (RNG novo se `seed`). O checkpoint não atravessa.
 */
export function startChapterState(
  base: GameState | null,
  project: Project,
  index: ProjectIndex,
  chapter: ChapterId,
  opts: { returnTo?: SlideId; seed?: string } = {},
): GameState {
  const ch = chapterDef(project, chapter);
  const vars: Record<VariableName, JsonValue> = {};
  for (const def of project.variables) {
    const own = def.scope === 'chapter' && def.chapter === chapter;
    vars[def.name] =
      !own && base && Object.hasOwn(base.vars, def.name)
        ? cloneJson(base.vars[def.name] as JsonValue)
        : cloneJson(def.initial);
  }
  const chapterSlides = new Set(index.chapterSlides.get(chapter) ?? []);
  const state: GameState = {
    slideId: ch.start,
    chapterId: ch.id,
    vars,
    world: base ? worldWithoutChapter(base.world, chapter) : emptyWorld(),
    callStack: [],
    history: [],
    visited: base ? base.visited.filter((s) => !chapterSlides.has(s)) : [],
    bgm: base?.bgm ? cloneJson(base.bgm) : null,
    playtimeMs: base?.playtimeMs ?? 0,
    rng: opts.seed !== undefined || !base ? createRng(opts.seed ?? freshSeed()).state() : base.rng,
  };
  if (opts.returnTo !== undefined) state.returnTo = opts.returnTo;
  return state;
}

/**
 * `startChapter mode=continue` (PURO): posição, mundo e variáveis `chapter` do save mais
 * recente DESTE capítulo (`chapterSave`, já restaurado); variáveis `series` de `base` (mesma
 * regra do `start`). Sem `chapterSave` = `startChapterState`.
 *
 * Mundo e visitados (interpretação documentada no CONTRACT, T07): as sobrescritas e visitas
 * DESTE capítulo vêm de `chapterSave`; as dos OUTROS capítulos vêm de `base` (o jogo em
 * andamento é mais novo para eles). Sem `base`, tudo vem de `chapterSave`.
 * Pilha, histórico, checkpoint e música vêm de `chapterSave`; tempo de jogo e RNG de `base`.
 */
export function continueChapterState(
  base: GameState | null,
  chapterSave: GameState | null,
  project: Project,
  index: ProjectIndex,
  chapter: ChapterId,
  opts: { returnTo?: SlideId; seed?: string } = {},
): GameState {
  if (!chapterSave) return startChapterState(base, project, index, chapter, opts);
  chapterDef(project, chapter);
  const series = base ?? chapterSave;
  const vars: Record<VariableName, JsonValue> = {};
  for (const def of project.variables) {
    const own = def.scope === 'chapter' && def.chapter === chapter;
    const src = own ? chapterSave : series;
    vars[def.name] = Object.hasOwn(src.vars, def.name)
      ? cloneJson(src.vars[def.name] as JsonValue)
      : cloneJson(def.initial);
  }
  let world: WorldState;
  let visited: SlideId[];
  if (base) {
    world = worldWithoutChapter(base.world, chapter);
    for (const [k, v] of Object.entries(chapterSave.world.objects))
      if (v.chapter === chapter || (v.chapter === undefined && !(k in world.objects))) world.objects[k] = cloneJson(v);
    for (const [k, v] of Object.entries(chapterSave.world.identities))
      if (v.chapter === chapter || (v.chapter === undefined && !(k in world.identities)))
        world.identities[k] = cloneJson(v);
    const own = new Set(index.chapterSlides.get(chapter) ?? []);
    visited = base.visited.filter((s) => !own.has(s));
    const seen = new Set(visited);
    for (const s of chapterSave.visited) if (own.has(s) && !seen.has(s)) visited.push(s);
  } else {
    world = cloneJson(chapterSave.world);
    visited = [...chapterSave.visited];
  }
  const state: GameState = {
    slideId: chapterSave.slideId,
    chapterId: index.location.get(chapterSave.slideId)?.chapter ?? chapter,
    vars,
    world,
    callStack: cloneJson(chapterSave.callStack),
    history: [...chapterSave.history],
    visited,
    bgm: chapterSave.bgm ? cloneJson(chapterSave.bgm) : null,
    playtimeMs: base?.playtimeMs ?? chapterSave.playtimeMs,
    rng: opts.seed !== undefined ? createRng(opts.seed).state() : (base?.rng ?? chapterSave.rng),
  };
  if (chapterSave.checkpoint) state.checkpoint = cloneJson(chapterSave.checkpoint);
  if (opts.returnTo !== undefined) state.returnTo = opts.returnTo;
  return state;
}

/**
 * F8.09 — `startChapter mode=replay` (PURO): a REVISITA (F8_DESENHO §5.5). O estado é o do `start` (séries de `base`,
 * as variáveis `chapter` DESTE capítulo no `initial`, os visitados do capítulo apagados — os pontos da campanha não
 * valem na revisita —, sem `passage`: a 1ª entrada começa uma passagem nova) e, ANTES do 1º `onEnter`:
 *
 * - `at`: o slide onde a revisita começa — tem de ser DO capítulo (senão `RangeError`: a ação é registrada e ignorada);
 * - `set`: variáveis aplicadas (declaradas e com valor do tipo — `valueFitsVariableType`; senão `RangeError`).
 *
 * `base` NÃO é tocado (cópias): a partida em andamento fica como estava (a sessão de revisita a devolve no fim).
 */
export function replayChapterState(
  base: GameState | null,
  project: Project,
  index: ProjectIndex,
  chapter: ChapterId,
  opts: {
    at?: SlideId;
    set?: Record<VariableName, JsonValue>;
    returnTo?: SlideId;
    seed?: string;
  } = {},
): GameState {
  chapterDef(project, chapter);
  if (opts.at !== undefined && index.location.get(opts.at)?.chapter !== chapter)
    throw new RangeError(`revisita: o slide ${opts.at} não é do capítulo ${chapter}`);
  const set = opts.set ?? {};
  for (const [name, value] of Object.entries(set)) {
    const def = project.variables.find((v) => v.name === name);
    if (!def) throw new RangeError(`revisita: variável não declarada em set: ${name}`);
    if (!valueFitsVariableType(def.type, value))
      throw new RangeError(`revisita: valor de ${name} não é do tipo ${def.type}`);
  }
  const o: { returnTo?: SlideId; seed?: string } = {};
  if (opts.returnTo !== undefined) o.returnTo = opts.returnTo;
  if (opts.seed !== undefined) o.seed = opts.seed;
  const state = startChapterState(base, project, index, chapter, o);
  if (opts.at !== undefined) state.slideId = opts.at;
  for (const [name, value] of Object.entries(set)) state.vars[name] = cloneJson(value);
  return state;
}

/**
 * F8.09 — PE04 (o lado do runtime; a MESMA regra que o gerador do roteiro aplica ao escrever `project.start`): o início
 * do jogo é o slide DECLARADO (`declared`, ex. o `inicio` do `roteiro.json`) quando ele existe; senão o `start` do 1º
 * capítulo `story` da lista (capítulo sem `kind` = `story`). Um capítulo `launcher` (extras, menus desenhados,
 * dependências) NUNCA é o início por posição; só `launcher` na lista = o 1º deles (o jogo ainda abre). Lista vazia =
 * `undefined`. O runtime continua usando `project.start` como a verdade (um projeto cujo `start` cai num `launcher` de
 * propósito — um menu desenhado — joga igual): esta função é a regra de QUEM ESCREVE o `start`.
 */
export function storyStartSlide(
  chapters: readonly Pick<Chapter, 'start' | 'kind'>[],
  declared?: SlideId,
  exists?: (slide: SlideId) => boolean,
): SlideId | undefined {
  if (declared !== undefined && (exists ? exists(declared) : true)) return declared;
  const story = chapters.find((c) => (c.kind ?? 'story') === 'story');
  return (story ?? chapters[0])?.start;
}
