/**
 * O DESENHO do HUD do capítulo no editor (dono: L08 — F6_DESENHO §D5.6; EDITOR §0 regra 3): o MESMO `renderSlide` do
 * jogo como SOBREPOSIÇÃO (`overlay: true` — sem fundo, raiz transparente; é assim que o runtime monta o HUD) e com as
 * expressões avaliadas como no COMEÇO do jogo (os valores iniciais das variáveis — o "Novo Jogo" do capítulo —, pelo
 * contexto de expressões do RUNTIME: `{Placar}` vira "0 pts", a barra de vida aparece cheia, a casa vazia da mochila
 * some). É o que o celular mostra ao entrar no capítulo; no palco o HUD não é editável (só no Editar HUD).
 *
 * Os objetos do PRÓPRIO slide no palco continuam sem avaliar (o modelo `{Placar}` à vista para editar) — o HUD é como
 * os objetos herdados do layout: referência, não edição.
 */
import {
  compileExpr,
  isTruthy,
  parseTemplate,
  renderTemplate,
  type CompiledExpr,
  type EvalContext,
  type JsonValue,
  type PlayerProfile,
  type Slide,
  type SlideId,
  type TemplatePart,
} from '@vnbobo/format';
import type { AssetResolver, RenderContext } from '@vnbobo/render';
import { createEvalContext, createRng, newGameState, type GameState } from '@vnbobo/runtime/core';
import { placeOf, type EditorDoc } from '../doc/model.ts';

const exprCache = new Map<string, CompiledExpr | null>();
const templateCache = new Map<string, TemplatePart[] | null>();

function compiled(expr: string): CompiledExpr | null {
  let c = exprCache.get(expr);
  if (c === undefined) {
    try {
      c = compileExpr(expr);
    } catch {
      c = null;
    }
    if (exprCache.size > 2048) exprCache.clear();
    exprCache.set(expr, c);
  }
  return c;
}

function templateParts(t: string): TemplatePart[] | null {
  let p = templateCache.get(t);
  if (p === undefined) {
    try {
      p = parseTemplate(t);
    } catch {
      p = null;
    }
    if (templateCache.size > 2048) templateCache.clear();
    templateCache.set(t, p);
  }
  return p;
}

const PROFILE = (projectId: string): PlayerProfile =>
  ({ formatVersion: 1, projectId, prefs: {}, flags: {}, completedChapters: [], seen: [] }) as unknown as PlayerProfile;

/** O estado do "Novo Jogo" no capítulo do slide (variáveis no valor inicial). */
function startState(doc: EditorDoc, under: SlideId | null): GameState {
  const place = under ? placeOf(doc.project, under) : null;
  try {
    return newGameState(doc.project, { seed: 'editor', ...(place ? { chapter: place.chapter } : {}) });
  } catch {
    return newGameState(doc.project, { seed: 'editor' });
  }
}

/** Avaliador do HUD (o `evaluate`/`interpolate` do `RenderContext`), como no começo do capítulo. */
export interface HudEval {
  evaluate(expr: string): boolean;
  interpolate(template: string): string;
}

/** As expressões do HUD avaliadas com os valores INICIAIS (as regras do runtime: inválida não esconde; modelo cru). */
export function hudEval(doc: EditorDoc, under: SlideId | null, hud: Slide): HudEval {
  let ctx: EvalContext | null = null;
  const context = (): EvalContext => {
    if (ctx) return ctx;
    const state = startState(doc, under);
    ctx = createEvalContext({
      state: { ...state, ...(under ? { slideId: under } : {}) },
      rng: createRng('editor'),
      tables: new Map<string, JsonValue>(Object.entries(doc.data) as [string, JsonValue][]),
      tableDefs: doc.project.tables,
      profile: PROFILE(doc.project.id),
      slide: hud,
      slideTime: () => 0,
    });
    return ctx;
  };
  return {
    evaluate(expr) {
      const c = compiled(expr);
      if (!c) return true;
      try {
        return isTruthy(c.evaluate(context()));
      } catch {
        // como no jogo: condição inválida não esconde nem desabilita
        return true;
      }
    },
    interpolate(t) {
      const parts = templateParts(t);
      if (!parts) return t;
      try {
        return renderTemplate(parts, context());
      } catch {
        return t;
      }
    },
  };
}

/** O `RenderContext` do HUD no editor (palco: `editor`; miniaturas: `still`). */
export function hudRenderContext(
  doc: EditorDoc,
  under: SlideId | null,
  hud: Slide,
  assets: AssetResolver,
  mode: 'editor' | 'still',
): RenderContext {
  const ev = hudEval(doc, under, hud);
  return {
    project: doc.project,
    assets,
    mode,
    overlay: true,
    evaluate: ev.evaluate,
    interpolate: ev.interpolate,
  };
}

/** Texto do valor de uma expressão como no jogo (para testes e dicas). */
export function hudValueText(doc: EditorDoc, under: SlideId | null, hud: Slide, expr: string): string {
  const ev = hudEval(doc, under, hud);
  const out = ev.interpolate(`{${expr}}`);
  return out === `{${expr}}` ? '' : out;
}
