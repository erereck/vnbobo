/**
 * Regras de macro do perfil (`MacroRule`, FORMATO §11.1) e tratadores embutidos.
 *
 * Resolução de uma macro (`Mod.Proc` ou `Proc`):
 * 1. Se o VBA do arquivo é conhecido e a macro NÃO existe nele → link morto do original:
 *    sem ações, `action.macroMissing`, `UnresolvedRef` (categoria `drop`).
 * 2. A primeira regra que casar (nome sem diferenciar maiúsculas, `module`, `trigger`,
 *    `chapters`, `match`) vence. `handler` chama um tratador embutido; senão os templates
 *    de `actions` são expandidos (erro → `unsupported` + `UnresolvedRef` + aviso).
 * 3. Sem regra → `unsupported` + `action.macroUnresolved` (categoria `unknown`).
 *
 * Pseudo-macros `jump:<tipo>` (extensão T05): regras para hyperlinks NATIVOS
 * (`jump:nextslide`, `jump:previousslide`, `jump:firstslide`, `jump:lastslide`,
 * `jump:endshow`, `jump:lastslideviewed`, `jump:sldjump`, `jump:media`, `jump:url`), com
 * `$target` = destino do link. Ex.: no SUB, "Voltar ao menu inicial" (`firstslide`) do game
 * over vira `endShow` (FORMATO §5.2).
 *
 * `resolveMacro(..., { record: false })` é PURA (sem avisos, contadores nem `defer`): é o
 * que `applyShapeRules` usa para reavaliar as regras (avanço de fala, `ui`).
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import type { Action, ChapterId, MacroRule, MacroRuleProfile, ObjectId, SlideId } from '@vnbobo/format';
import type { ShapeInfo, ShapeContext, SlideContext } from '../context.ts';
import { hasProcedure } from '../vba/vba.ts';
import { appliesToFile } from './project-marks.ts';
import {
  expandTemplate,
  expandTemplateString,
  isTemplateFailure,
  TemplateError,
  type TemplateEnv,
} from './template.ts';
import { slideShapes, xmlShapeByName } from './xmlshapes.ts';

export type MacroCategory = 'nav' | 'system' | 'module' | 'drop' | 'unknown';

export interface MacroResolution {
  actions: Action[];
  /** ID da regra que casou. */
  rule?: string;
  resolved: boolean;
  category: MacroCategory;
  /** A regra é de AVANÇO de fala (`MacroRule.advance`). */
  advance?: boolean;
  /** A macro existe no VBA do arquivo (false = link morto do original). */
  existsInVba?: boolean;
}

export interface ResolveOptions {
  /** Registrar avisos, contadores de macro, `UnresolvedRef` e passos `defer`. Padrão true. */
  record?: boolean;
  /** Destino de link nativo (`$target`). */
  target?: string;
}

/** `Mod.Proc` → `{ module: 'Mod', proc: 'Proc' }` (o módulo é tudo antes do ÚLTIMO ponto). */
export function parseMacroName(full: string): { module?: string; proc: string } {
  const i = full.lastIndexOf('.');
  return i < 0 ? { proc: full } : { module: full.slice(0, i), proc: full.slice(i + 1) };
}

export interface MacroRuleMatch {
  rule: MacroRule;
  captures: string[];
}

/** Primeira regra do perfil que casa (sem efeitos colaterais). */
export function findMacroRule(
  profile: MacroRuleProfile,
  macro: string,
  trigger: 'click' | 'hover',
  shape: ShapeInfo,
  ancestors: readonly ShapeInfo[],
  chapter: ChapterId,
  /**
   * W19: o arquivo é de um destes jogos? (`MacroRule.projects` — `appliesToFile` de `project-marks.ts`, pela marca
   * do arquivo). Ausente = só as regras sem `projects`.
   */
  inProject?: (projects: readonly string[]) => boolean,
): MacroRuleMatch | null {
  const { module, proc } = parseMacroName(macro);
  const parent = ancestors[ancestors.length - 1];
  for (const rule of profile.macros) {
    if (rule.macro.toLowerCase() !== proc.toLowerCase() && rule.macro.toLowerCase() !== macro.toLowerCase()) continue;
    if (rule.module !== undefined && rule.module.toLowerCase() !== (module ?? '').toLowerCase()) continue;
    if (rule.trigger !== undefined && rule.trigger !== trigger) continue;
    if (rule.chapters && !rule.chapters.includes(chapter)) continue;
    if (rule.projects && !inProject?.(rule.projects)) continue;
    if (!rule.match) return { rule, captures: [shape.name] };
    const source =
      rule.match.source === 'shapeName' ? shape.name : rule.match.source === 'parentName' ? parent?.name : shape.text;
    if (source === undefined) continue;
    const m = new RegExp(rule.match.pattern, 'u').exec(source);
    if (m) return { rule, captures: Array.from(m, (x) => x ?? '') };
  }
  return null;
}

/** Ambiente de template para um shape do XML original. */
export function templateEnvFor(
  shape: ShapeInfo,
  ancestors: readonly ShapeInfo[],
  slide: SlideContext,
  captures: readonly string[],
  target?: string,
): TemplateEnv {
  const parent = ancestors[ancestors.length - 1];
  return {
    captures,
    shape,
    ...(parent ? { parent } : {}),
    slide,
    textOf: (name) => xmlShapeByName(slide, name)?.info.text,
    objectIdOf: (name) => xmlShapeByName(slide, name)?.info.objectId,
    slideIdByIndex: (n) => slide.file.slideIdByIndex(n),
    ...(target !== undefined ? { target } : {}),
  };
}

// ---------------------------------------------------------------------------
// Tratadores embutidos (`MacroRule.handler`) — documentados no CONTRACT (T05)
// ---------------------------------------------------------------------------

export interface HandlerArgs {
  rule: MacroRule;
  macro: string;
  trigger: 'click' | 'hover';
  shape: ShapeInfo;
  ancestors: readonly ShapeInfo[];
  sctx: SlideContext;
  env: TemplateEnv;
  record: boolean;
}

export interface HandlerResult {
  actions: Action[];
  resolved: boolean;
}

export type MacroHandler = (a: HandlerArgs) => HandlerResult;

/** Identidade atribuída pelo importador: `<capítulo>:<nome>` (ex. `ep1:A12`). */
export function importerIdentity(chapter: ChapterId, name: string): string {
  return `${chapter}:${name}`;
}

function failure(a: HandlerArgs, detail: string, code: 'action.badParameter' | 'action.deadLink'): HandlerResult {
  if (a.record) {
    a.sctx.warn(code, `${a.macro} em "${a.shape.name}": ${detail}`, {
      objectId: a.shape.objectId,
      shapeName: a.shape.name,
    });
    a.sctx.file.ctx.unresolved.push({
      kind: code === 'action.deadLink' ? 'slide' : 'macro',
      chapter: a.sctx.file.chapter,
      slideId: a.sctx.slideId,
      objectId: a.shape.objectId,
      shapeName: a.shape.name,
      macro: a.macro,
      detail,
    });
  }
  return { actions: [{ do: 'unsupported', macro: a.macro, reason: detail }], resolved: false };
}

function slideOf(a: HandlerArgs, n: string): SlideId | null {
  return /^\d+$/.test(n) ? a.sctx.file.slideIdByIndex(Number(n)) : null;
}

/**
 * Marca com `identity` o shape de NÍVEL DE CIMA chamado `name` nos slides (números do VBA)
 * do capítulo — via `ImportContext.defer` (edição em OUTROS slides). Sem o shape: aviso.
 */
function deferIdentity(a: HandlerArgs, name: string, slides: SlideId[], identity: string): void {
  if (!a.record) return;
  const where = { chapter: a.sctx.file.chapter, slideId: a.sctx.slideId, shapeName: a.shape.name };
  a.sctx.file.ctx.defer(`${a.rule.handler}: identity ${identity}`, (draft, ctx) => {
    for (const sid of slides) {
      const slide = draft.sections.flatMap((s) => s.slides).find((s) => s.id === sid);
      const target = slide?.objects.find((o) => o.name === name);
      if (!target) {
        ctx.warnings.add('action.badParameter', `${a.macro}: shape "${name}" não existe no slide ${sid}`, where);
        continue;
      }
      if (target.identity && target.identity !== identity)
        ctx.warnings.add('action.badParameter', `${target.id} já tinha identidade ${target.identity}; trocada`, where);
      target.identity = identity;
    }
  });
}

/**
 * `Assassinar` — nome `Shape.Destino.SlideA.SlideB…`: o shape `Shape` (nível de cima) dos
 * slides A, B… ganha `identity` `<capítulo>:<Shape>` (via `defer`); no clique,
 * `hide { identity }` + `goto Destino`.
 */
const assassinar: MacroHandler = (a) => {
  const parts = a.shape.name.split('.');
  if (parts.length < 3)
    return failure(a, `nome "${a.shape.name}" não segue Shape.Destino.Slide…`, 'action.badParameter');
  const [shapeName, destN, ...slideNs] = parts as [string, string, ...string[]];
  const dest = slideOf(a, destN);
  if (!dest) return failure(a, `destino ${destN} não existe`, 'action.deadLink');
  const slides: SlideId[] = [];
  for (const n of slideNs) {
    const sid = slideOf(a, n);
    if (!sid) return failure(a, `slide ${n} não existe`, 'action.deadLink');
    slides.push(sid);
  }
  const identity = importerIdentity(a.sctx.file.chapter, shapeName);
  deferIdentity(a, shapeName, slides, identity);
  return {
    actions: [
      { do: 'hide', targets: [{ identity }] },
      { do: 'goto', slide: dest },
    ],
    resolved: true,
  };
};

/**
 * `ChecarSeMorreu` — nome `SeMorto.Shape.SeVivo`: `if !visible("<capítulo>:<Shape>")` vai a
 * SeMorto, senão a SeVivo. O `Shape` do slide ATUAL recebe a mesma identidade (via `defer`).
 */
const checarSeMorreu: MacroHandler = (a) => {
  const parts = a.shape.name.split('.');
  if (parts.length !== 3)
    return failure(a, `nome "${a.shape.name}" não segue SeMorto.Shape.SeVivo`, 'action.badParameter');
  const [deadN, shapeName, aliveN] = parts as [string, string, string];
  const dead = slideOf(a, deadN);
  const alive = slideOf(a, aliveN);
  if (!dead || !alive) return failure(a, `destino ${dead ? aliveN : deadN} não existe`, 'action.deadLink');
  const identity = importerIdentity(a.sctx.file.chapter, shapeName);
  deferIdentity(a, shapeName, [a.sctx.slideId], identity);
  return {
    actions: [
      {
        do: 'if',
        cond: `!visible(${JSON.stringify(identity)})`,
        then: [{ do: 'goto', slide: dead }],
        else: [{ do: 'goto', slide: alive }],
      },
    ],
    resolved: true,
  };
};

const NAV_MACROS = new Set(['passarsld', 'passarsldpc']);

/**
 * `PassarDlg` FORA de grupo (o VBA lê `oShp.ParentGroup` e dá erro): a seta de fala está
 * partida em duas peças e a outra peça (irmã, no nível de cima) chama `PassarSld`. Corrige
 * usando o destino da irmã (`Next` → next, `Previous` → prev, número → goto).
 */
const passarDlgSemGrupo: MacroHandler = (a) => {
  if (a.ancestors.length > 0)
    return failure(
      a,
      `grupo "${a.ancestors[a.ancestors.length - 1]?.name}" não é Next/Previous/número`,
      'action.badParameter',
    );
  const sibling = slideShapes(a.sctx).find((s) => {
    if (!s.topLevel || s.info.shapeId === a.shape.shapeId || !s.hlinkClick) return false;
    const action = s.hlinkClick.attrs.find((x) => x.local === 'action')?.value ?? '';
    const name = /name=(.*)$/.exec(action)?.[1];
    return name !== undefined && NAV_MACROS.has(decodeURIComponent(name).toLowerCase());
  });
  if (!sibling) return failure(a, 'fora de grupo e sem seta PassarSld irmã', 'action.badParameter');
  const n = sibling.info.name;
  if (a.record)
    a.sctx.warn(
      'action.badParameter',
      `PassarDlg fora de grupo em "${a.shape.name}" corrigido com o destino da seta irmã "${n}" (DECISOES #10)`,
      { objectId: a.shape.objectId, shapeName: a.shape.name },
    );
  if (n === 'Next') return { actions: [{ do: 'next' }], resolved: true };
  if (n === 'Previous') return { actions: [{ do: 'prev' }], resolved: true };
  const dest = slideOf(a, n);
  if (!dest) return failure(a, `destino da irmã "${n}" não existe`, 'action.deadLink');
  return { actions: [{ do: 'goto', slide: dest }], resolved: true };
};

/**
 * Macro cujo parâmetro no nome do shape é inválido (ex. `PassarSld` em "Imagem 4": erro de
 * tipo no original, clique sem efeito). Sem ações + `action.badParameter` (DECISOES #10:
 * a ação quebrada sai, o resto do objeto fica).
 */
const nomeInvalido: MacroHandler = (a) => {
  if (a.record)
    a.sctx.warn('action.badParameter', `${a.macro} em "${a.shape.name}": nome não é destino válido; ação removida`, {
      objectId: a.shape.objectId,
      shapeName: a.shape.name,
    });
  return { actions: [], resolved: true };
};

export const MACRO_HANDLERS: Readonly<Record<string, MacroHandler>> = {
  assassinar,
  checarSeMorreu,
  passarDlgSemGrupo,
  nomeInvalido,
};

// ---------------------------------------------------------------------------
// Resolução
// ---------------------------------------------------------------------------

function existsInVba(sctx: SlideContext, macro: string): boolean {
  const file = sctx.file;
  if (file.vba === null && file.vbaProcedures.size === 0) return true; // VBA desconhecido: não acusar
  return hasProcedure(file.vbaProcedures, macro);
}

/**
 * Resolve uma macro (ou pseudo-macro `jump:*`) para ações. Com `record` (padrão), registra
 * avisos, `UnresolvedRef`, o uso da macro (`ctx.macros`, só para macros reais) e `defer`.
 */
export function resolveMacro(
  macro: string,
  trigger: 'click' | 'hover',
  shape: ShapeInfo,
  ancestors: readonly ShapeInfo[],
  sctx: SlideContext,
  opts: ResolveOptions = {},
): MacroResolution {
  const record = opts.record ?? true;
  const ctx = sctx.file.ctx;
  const chapter = sctx.file.chapter;
  const pseudo = macro.startsWith('jump:');
  const where = { objectId: shape.objectId, shapeName: shape.name };
  const exists = pseudo || existsInVba(sctx, macro);

  const done = (r: MacroResolution): MacroResolution => {
    if (record && !pseudo) {
      ctx.macros.note({
        macro,
        chapter,
        trigger,
        category: r.category,
        existsInVba: exists,
        resolved: r.resolved,
        ...(r.rule ? { rule: r.rule } : {}),
      });
    }
    return { ...r, existsInVba: exists };
  };

  if (!exists) {
    if (record) {
      sctx.warn('action.macroMissing', `macro ${macro} (${trigger}) não existe no VBA: link morto do original`, where);
      ctx.unresolved.push({
        kind: 'macro',
        chapter,
        slideId: sctx.slideId,
        objectId: shape.objectId,
        shapeName: shape.name,
        macro,
        detail: 'macro inexistente no VBA',
      });
    }
    return done({ actions: [], resolved: false, category: 'drop' });
  }

  const match = findMacroRule(ctx.options.profile, macro, trigger, shape, ancestors, chapter, (projects) =>
    appliesToFile(projects, sctx.file),
  );
  if (!match) {
    if (pseudo) return { actions: [], resolved: false, category: 'unknown' };
    if (record) {
      sctx.warn(
        'action.macroUnresolved',
        `macro ${macro} (${trigger}) sem regra no perfil ${ctx.options.profile.id}`,
        where,
      );
      ctx.unresolved.push({
        kind: 'macro',
        chapter,
        slideId: sctx.slideId,
        objectId: shape.objectId,
        shapeName: shape.name,
        macro,
        detail: 'sem regra no perfil',
      });
    }
    return done({
      actions: [{ do: 'unsupported', macro, reason: 'sem regra no perfil' }],
      resolved: false,
      category: 'unknown',
    });
  }

  const { rule, captures } = match;
  const env = templateEnvFor(shape, ancestors, sctx, captures, opts.target);
  const base = { rule: rule.id, category: rule.category, ...(rule.advance ? { advance: true } : {}) } as const;

  if (rule.handler) {
    const h = MACRO_HANDLERS[rule.handler];
    if (!h) {
      if (record)
        sctx.warn('action.macroUnresolved', `tratador "${rule.handler}" desconhecido (regra ${rule.id})`, where);
      return done({
        ...base,
        actions: [{ do: 'unsupported', macro, reason: `tratador ${rule.handler} desconhecido` }],
        resolved: false,
      });
    }
    const r = h({ rule, macro, trigger, shape, ancestors, sctx, env, record });
    return done({ ...base, actions: r.actions, resolved: r.resolved });
  }

  const actions: Action[] = [];
  let ok = true;
  for (const tpl of rule.actions) {
    const a = expandTemplate(tpl, env);
    if (isTemplateFailure(a)) {
      ok = false;
      actions.push({ do: 'unsupported', macro, reason: a.error, detail: { rule: rule.id } });
      if (record) {
        sctx.warn(a.code ?? 'action.badParameter', `regra ${rule.id} em "${shape.name}": ${a.error}`, where);
        ctx.unresolved.push({
          kind: a.code === 'action.deadLink' ? 'slide' : 'macro',
          chapter,
          slideId: sctx.slideId,
          objectId: shape.objectId,
          shapeName: shape.name,
          macro,
          detail: a.error,
        });
      }
    } else actions.push(a);
  }
  // Só `unsupported` (interface de módulo ainda não portado) = pendente, não resolvida.
  const onlyUnsupported = actions.length > 0 && actions.every((a) => a.do === 'unsupported');
  return done({ ...base, actions, resolved: ok && !onlyUnsupported });
}

/**
 * Aplica as regras do perfil a uma macro (`Mod.Proc` ou `Proc`). A primeira regra que casar
 * (nome, módulo, gatilho, capítulo, `match`) vence. Sem regra → `unsupported` + aviso.
 */
export function applyMacroRules(
  macro: string,
  trigger: 'click' | 'hover',
  shape: ShapeInfo,
  sctx: ShapeContext,
): MacroResolution {
  return resolveMacro(macro, trigger, shape, sctx.ancestors, sctx.slide);
}

/** Expande uma string de regra (identidade, `enabledWhen`); erro → undefined + aviso. */
export function expandRuleString(s: string, env: TemplateEnv, warn: (message: string) => void): string | undefined {
  try {
    return expandTemplateString(s, env);
  } catch (e) {
    if (e instanceof TemplateError) {
      warn(e.message);
      return undefined;
    }
    throw e;
  }
}

/** ObjectIds de um conjunto de shapes do XML pelo nome (para avisos/diagnóstico). */
export function objectIdsNamed(sctx: SlideContext, name: string): ObjectId[] {
  return slideShapes(sctx)
    .filter((s) => s.info.name === name)
    .map((s) => s.info.objectId);
}
