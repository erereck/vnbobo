/**
 * "TESTAR AGORA" (dono: L06 — PLANO_F6 L06 marco 1; F6_DESENHO §D5.3): avalia uma condição com os valores INICIAIS
 * das variáveis (sem prévia) ou com os da PARTIDA da prévia aberta (`previewGame()` — o MESMO `Game` do celular), pelo
 * contexto de expressões do RUNTIME (`createEvalContext`: as funções do jogo — `visited`, `table`, `visible`… —
 * exatamente como no jogo). Também a camada "ƒ" do palco (contorno tracejado quando a condição é falsa agora).
 *
 * Nada daqui entra no documento nem na história. PURO quanto ao DOM (usa só o runtime).
 */
import {
  evaluateAst,
  formatValue,
  isTruthy,
  tryParseExpr,
  type ChapterId,
  type ExprValue,
  type JsonValue,
  type PlayerProfile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { createEvalContext, createRng, newGameState, type Game, type GameState } from '@vnbobo/runtime';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';

/** De onde vêm os valores. */
export type EvalSource = 'initial' | 'preview';

/** Resultado de um teste. */
export type TestResult =
  | { readonly ok: true; readonly value: boolean; readonly raw: string; readonly source: EvalSource }
  | { readonly ok: false; readonly error: string; readonly source: EvalSource };

/** Partida mínima para avaliar: o estado (vivo da prévia ou o de "Novo Jogo") e o slide. */
export interface EvalWorld {
  readonly state: Readonly<GameState>;
  readonly slide: Slide | null;
  readonly source: EvalSource;
}

const PROFILE = (projectId: string): PlayerProfile =>
  ({ formatVersion: 1, projectId, prefs: {}, flags: {}, completedChapters: [], seen: [] }) as unknown as PlayerProfile;

/** O estado de "Novo Jogo" do projeto no capítulo do slide (variáveis no valor inicial, nada visitado). */
export function initialWorld(doc: EditorDoc, slide: SlideId | null): EvalWorld {
  const place = slide ? placeOf(doc.project, slide) : null;
  let state: GameState;
  try {
    state = newGameState(doc.project, { seed: 'editor', ...(place ? { chapter: place.chapter as ChapterId } : {}) });
  } catch {
    state = newGameState(doc.project, { seed: 'editor' });
  }
  if (slide) state = { ...state, slideId: slide };
  return { state, slide: slide ? viewSlide(doc, slide) : null, source: 'initial' };
}

/**
 * O mundo da PARTIDA da prévia (o estado vivo), ou `null` se ela ainda não começou (antes do 1º slide o runtime
 * lança em `state` — "jogo ainda não começou") ou já saiu do slide.
 */
export function previewWorld(game: Pick<Game, 'state' | 'slide'> | null | undefined): EvalWorld | null {
  if (!game) return null;
  try {
    const slide = game.slide;
    return slide ? { state: game.state, slide, source: 'preview' } : null;
  } catch {
    return null;
  }
}

/** Avalia `text` no mundo dado. */
export function testCondition(doc: EditorDoc, text: string, world: EvalWorld): TestResult {
  const r = tryParseExpr(text);
  if (!r.ok) return { ok: false, error: r.error.message, source: world.source };
  const tables = new Map<string, JsonValue>(Object.entries(doc.data) as [string, JsonValue][]);
  const ctx = createEvalContext({
    state: world.state as GameState,
    rng: createRng('editor'),
    tables,
    tableDefs: doc.project.tables,
    profile: PROFILE(doc.project.id),
    slide: world.slide,
  });
  // `slideTime()` (F6): no editor o tempo é 0 (o slide acabou de entrar) — a L02 põe a função no runtime
  ctx.functions = { slideTime: () => 0, ...(ctx.functions ?? {}) };
  try {
    const v: ExprValue = evaluateAst(r.ast, ctx);
    return { ok: true, value: isTruthy(v), raw: formatValue(v), source: world.source };
  } catch (e) {
    return { ok: false, error: (e as Error).message, source: world.source };
  }
}

/** Frase do resultado ("verdadeira agora", "falsa com os valores iniciais"). */
export function testResultText(r: TestResult): string {
  const when = r.source === 'preview' ? 'agora (prévia)' : 'com os valores iniciais';
  if (!r.ok) return `Não deu para testar: ${r.error}`;
  return `${r.value ? 'Verdadeira' : 'Falsa'} ${when}.`;
}
