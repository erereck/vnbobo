/**
 * A TABELA DE FUNÇÕES DO JOGO dos contextos de expressão (`createEvalContext` — `game`/`trigger` — e
 * `createProfileEvalContext` — `profile`). PURO. Extraído de `actions.ts` na F8 (S1, extração mecânica — nada mudou;
 * `actions.ts` reexporta tudo o que era público dali: `GameEvalEnv`, `createEvalContext`, `createProfileEvalContext`,
 * `plainTextOf`). O contexto do jogo junta as funções de PASSAGEM (`passage.ts` — `here`/`times`/`chosen`, F8.14;
 * hoje nenhuma). Regra que não muda: as funções do contexto são EXATAMENTE as de `GAME_FUNCTIONS` do formato (teste de
 * paridade em `core-actions.test.ts`). Fora do barril (`core/index.ts`). Dono: F8.04 (onda 2b) — `hasSave()` (o
 * Continuar do título desenhado, `enabledWhen: "hasSave()"`, F8_DESENHO §5.1) responde pelo provedor `saves` do
 * `GameEvalEnv` (`SaveIndex`, ligado pelo jogo ao índice SÍNCRONO de saves da F8.06, `dom/saves.ts`: carregado ao abrir,
 * atualizado a cada gravação e apagamento); sem provedor, ou com um provedor que falha, `false` (nunca lança — o
 * botão fica desabilitado em vez de a expressão falhar). A dependência para as regras mora em `logic.ts#exprDeps`.
 */
import {
  ExprEvalError,
  GAME_FUNCTIONS,
  answersToId,
  effectiveOverrideOf,
  findObject,
  formatValue,
  isObjectId,
  isTruthy,
  valuesEqual,
  type EvalContext,
  type ExprValue,
  type FoundObject,
  type JsonValue,
  type PlayerProfile,
  type SceneObject,
  type Slide,
  type TableDef,
} from '@vnbobo/format';
import { evaluate, toExpr } from './expr-cache.ts';
import { passageFunctions } from './passage.ts';
import type { Rng } from './rng.ts';
import type { GameState } from './state.ts';

/** Ambiente das expressões do jogo. */
export interface GameEvalEnv {
  state: GameState;
  rng: Rng;
  tables: ReadonlyMap<string, JsonValue>;
  profile: Readonly<PlayerProfile>;
  /** Slide atual (para a base de `visible()`/`textOf()`); null fora de um slide. */
  slide: Slide | null;
  /**
   * Definições das tabelas (`TableDef.key` = campo-chave de tabelas que são LISTAS de
   * objetos). Ausente: chave `id`.
   */
  tableDefs?: readonly TableDef[];
  /**
   * F6 (L02): `slideTime()` — ms desde o FIM da transição de entrada do slide, no relógio do JOGO (0 durante
   * a transição; a pausa congela). Ausente = 0.
   */
  slideTime?: () => number;
  /**
   * F8 (S0 marco 1; F8.04/F8.06): o índice de saves do jogo — base SÍNCRONA de `hasSave()` (o Continuar do título
   * desenhado, `enabledWhen: "hasSave()"`). Ausente = `hasSave()` falso.
   */
  saves?: SaveIndex;
  /**
   * Depois da F8 (PE41, S0 do plantão): `replaying()` — uma revisita está rodando (`RevisitSession#state().active`)?
   * Ausente = falso (a ligação no `game-runtime.ts` é da trilha RUNTIME).
   */
  replaying?: () => boolean;
}

/** F8 (S0 marco 1): o que `hasSave()` consulta — há algum save (manual, `quick` ou automático)? Síncrono. */
export interface SaveIndex {
  hasSave(): boolean;
}

/** F8.04: `hasSave()` sobre o índice (sem índice, ou índice que falha = `false`). */
export function hasSaveOf(saves: SaveIndex | undefined): boolean {
  try {
    return saves?.hasSave() === true;
  } catch {
    return false;
  }
}

/** Uma função do jogo (os argumentos já avaliados). */
export type GameFn = (...args: ExprValue[]) => ExprValue;

function stringArg(fn: string, v: ExprValue | undefined): string {
  if (typeof v !== 'string') throw new ExprEvalError(`${fn}: esperado texto`);
  return v;
}

/** Texto simples de um objeto (parágrafos separados por `\n`). */
export function plainTextOf(object: SceneObject): string {
  if (object.kind === 'shape' && object.text)
    return object.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
  if (object.kind === 'control' && object.control.type === 'label') return object.control.text;
  return '';
}

function findWhere(objects: readonly SceneObject[], test: (o: SceneObject) => boolean): FoundObject | null {
  const stack: { o: SceneObject; anc: SceneObject[] }[] = objects.map((o) => ({ o, anc: [] }));
  for (let i = 0; i < stack.length; i++) {
    const { o, anc } = stack[i] as { o: SceneObject; anc: SceneObject[] };
    if (test(o)) return { object: o, ancestors: anc };
    if (o.kind === 'group') for (const c of o.children) stack.push({ o: c, anc: [...anc, o] });
  }
  return null;
}

function findByIdentity(objects: readonly SceneObject[], identity: string): FoundObject | null {
  return findWhere(objects, (o) => o.identity === identity);
}

/**
 * O objeto do slide que RESPONDE pelo ID (F5, `answersToId`): o próprio ID; senão a cópia desvinculada
 * cuja linhagem (`aliases`) o tem — `visible("<ID do original>")` no slide desvinculado olha a cópia.
 */
function findAnswering(objects: readonly SceneObject[], ref: string): FoundObject | null {
  return findObject(objects, ref) ?? findWhere(objects, (o) => answersToId(o, ref));
}

/**
 * Linha de uma tabela: tabela-objeto → `tabela[chave]`; tabela-lista de objetos → a linha
 * com `linha[TableDef.key ?? 'id'] == chave`; tabela-lista de listas → a linha com
 * `linha[0] == chave` (ou o índice, se a chave for número).
 */
function tableRow(table: JsonValue, key: ExprValue, keyField: string): JsonValue | undefined {
  if (Array.isArray(table)) {
    for (const row of table) {
      if (Array.isArray(row) && row.length && valuesEqual(toExpr(row[0]), key)) return row;
      if (row && typeof row === 'object' && !Array.isArray(row) && valuesEqual(toExpr(row[keyField]), key)) return row;
    }
    if (typeof key === 'number' && Number.isInteger(key)) return table[key];
    return undefined;
  }
  if (table && typeof table === 'object') return table[formatValue(key)];
  return undefined;
}

function tableField(row: JsonValue | undefined, field: ExprValue): ExprValue {
  if (row === undefined || row === null) return null;
  if (Array.isArray(row)) {
    const i = typeof field === 'number' ? field : Number(field);
    return Number.isInteger(i) ? toExpr(row[i]) : null;
  }
  if (typeof row === 'object') return toExpr(row[formatValue(field)]);
  return null;
}

/**
 * Contexto de expressões do jogo: variáveis do estado + EXATAMENTE as funções de
 * `GAME_FUNCTIONS` do formato (`visited`, `table`, `chapter`, `slide`, `visible`, `textOf`,
 * `completed`, `flag`; F6: `slideTime`; F8: as de passagem de `passage.ts`); `random` = RNG do jogo. Lê o estado
 * VIVO a cada avaliação.
 *
 * `visible(ref)` / `textOf(ref)`: `ref` é um ObjectId ou o nome de uma identidade. Precedência:
 * mundo (ObjectId > linhagem > identidade — `effectiveOverrideOf`) > base do objeto se ele estiver
 * no slide atual (inclui `hidden`, `visibleWhen` e os grupos ancestrais) > `true` / `""`. F5: um
 * ObjectId acha também a cópia desvinculada que responde por ele (`answersToId`).
 */
export function createEvalContext(env: GameEvalEnv): EvalContext {
  let depth = 0;
  const ctx: EvalContext = {
    get: (name) => (Object.hasOwn(env.state.vars, name) ? toExpr(env.state.vars[name]) : undefined),
    random: () => env.rng.next(),
  };

  const visibleOnSlide = (found: FoundObject): boolean => {
    for (const o of [...found.ancestors, found.object]) {
      const ov = effectiveOverrideOf(env.state.world, o);
      if (ov?.visible === false) return false;
      if (ov?.visible !== true && o.hidden) return false;
      if (o.visibleWhen !== undefined) {
        if (depth > 8) continue; // visibleWhen que se referencia: sem recursão infinita
        depth++;
        try {
          if (!isTruthy(evaluate(o.visibleWhen, ctx))) return false;
        } catch {
          // condição inválida não esconde (o erro aparece onde ela é avaliada)
        } finally {
          depth--;
        }
      }
    }
    return true;
  };

  const locate = (ref: string): FoundObject | null => {
    if (!env.slide) return null;
    return isObjectId(ref) ? findAnswering(env.slide.objects, ref) : findByIdentity(env.slide.objects, ref);
  };

  const functions: Record<string, GameFn> = {
    visited: (slide) => env.state.visited.includes(stringArg('visited', slide)),
    table: (id, key, field) => {
      const tid = stringArg('table', id);
      const table = env.tables.get(tid);
      if (table === undefined) return null;
      const keyField = env.tableDefs?.find((t) => t.id === tid)?.key ?? 'id';
      return tableField(tableRow(table, key ?? null, keyField), field ?? null);
    },
    chapter: () => env.state.chapterId,
    slide: () => env.state.slideId,
    visible: (refArg) => {
      const ref = stringArg('visible', refArg);
      const found = locate(ref);
      if (found) return visibleOnSlide(found);
      const ov = isObjectId(ref) ? env.state.world.objects[ref] : env.state.world.identities[ref];
      return ov?.visible ?? true;
    },
    textOf: (refArg) => {
      const ref = stringArg('textOf', refArg);
      const found = locate(ref);
      const ov = found
        ? effectiveOverrideOf(env.state.world, found.object)
        : isObjectId(ref)
          ? env.state.world.objects[ref]
          : env.state.world.identities[ref];
      if (ov?.text !== undefined) return ov.text;
      return found ? plainTextOf(found.object) : '';
    },
    completed: (ch) => env.profile.completedChapters.includes(stringArg('completed', ch)),
    flag: (name) => toExpr(env.profile.flags[stringArg('flag', name)]),
    slideTime: () => {
      const t = env.slideTime?.() ?? 0;
      return Number.isFinite(t) && t > 0 ? t : 0;
    },
    // F8.04: há algum save? (o índice do jogo; sem ele, falso)
    hasSave: () => hasSaveOf(env.saves),
    // Depois da F8 (PE41): a revisita está rodando? (sem o provedor, falso)
    replaying: () => {
      try {
        return env.replaying?.() === true;
      } catch {
        return false;
      }
    },
    // F8 (S1): as funções de PASSAGEM (`passage.ts`, F8.14) entram na mesma tabela — S0 m1: stubs inertes
    ...passageFunctions(env),
  };
  ctx.functions = functions;
  return ctx;
}

/** Nomes das funções do jogo por contexto (fonte: `GAME_FUNCTIONS`). */
function gameFunctionNames(context: 'game' | 'profile'): string[] {
  return GAME_FUNCTIONS.filter((f) => f.contexts.includes(context)).map((f) => f.name);
}

/**
 * Contexto de expressões do PERFIL (tela de título, `Chapter.unlockWhen`): só `completed`,
 * `flag` e (F8, S0 marco 1) `hasSave()` — sobre `saves`, quando quem chama o tem; sem ele, falso —, sem variáveis.
 */
export function createProfileEvalContext(profile: Readonly<PlayerProfile>, saves?: SaveIndex): EvalContext {
  const all: Record<string, GameFn> = {
    completed: (ch) => profile.completedChapters.includes(stringArg('completed', ch)),
    flag: (name) => toExpr(profile.flags[stringArg('flag', name)]),
    hasSave: () => hasSaveOf(saves),
  };
  const functions: Record<string, GameFn> = {};
  for (const name of gameFunctionNames('profile')) if (all[name]) functions[name] = all[name];
  return { get: () => undefined, functions };
}
