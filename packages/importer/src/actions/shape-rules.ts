/**
 * `applyShapeRules`: regras por nome de shape do perfil (convenções do Salve, marcadores do
 * SUB, lixo técnico) + ajustes por número de slide (`params.slides`, o `Select Case
 * CurrentSlide` do VBA) + promoção de AVANÇO de fala + `ui` + menus de escolha + limpeza.
 *
 * Ordem (normativa para T05):
 * 1. Regras `shapes` do perfil, NA ORDEM, sobre os objetos ORIGINAIS do slide (remoções só
 *    no fim, então `$text(TP)` ainda lê o shape que a própria regra remove).
 * 2. `params.slides[capítulo][número]` (inclusive `touchStartZone` → `Slide.touch.startZone`,
 *    `dropClick`, que tira o clique com aviso `action.dropped`, e — G8 — `module` → `Slide.module`
 *    e `hoverGoals`, os alvos de labirinto de hover: clique → hover por arrasto).
 * 3. Checkpoint padrão do desafio por módulo (`params.challengeCheckpoints`), faixa de
 *    música do marcador (`params.music.cueShape`) e (G8) os objetos que o MÓDULO do slide controla
 *    (`params.moduleControlled`: o clique próprio sai com `action.dropped`; o do overlay de vitória
 *    vira a navegação do `onWin`).
 * 4. Avanço de fala: as regras de macro com `advance: true` (reavaliadas sobre o XML do
 *    slide) promovem o slide a `tapAnywhere` com `tapActions` = as ações da seta (e
 *    `kind: 'dialogue'`, se nenhum tipo foi dado); a seta vira `ui` + tag `advance-button`. Setas com destinos diferentes → sem promoção + aviso.
 *    Objetos de regras `system` viram `ui`. Num slide `tapAnywhere`, todo objeto com clique
 *    DIFERENTE de `tapActions` vira `ui` (continua clicável, como no original), exceto os de
 *    macro travada por `params.advanceLock` (a trava `Dial` desligava `PassarSld`).
 * 5. Menu de escolha (`slideChoices`): itens com tag `choice` em ORDEM VISUAL (de cima para
 *    baixo, depois da esquerda para a direita — DECISOES #10).
 * 6. Campos de texto ActiveX: variável `<capítulo>_<nome>` (`params.textInputVariable`).
 * 7. Remoções (poda da timeline com o `pruneTimeline` do IMPORTER-TIMING — grupos ficam, um
 *    `click` vazio ainda é passo do auto-avanço —, escolhas e zona de toque) + aviso
 *    `cleanup.removed` por objeto (com `data.timeline` = o que saiu da timeline, se algo saiu).
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import {
  checkExpr,
  forEachObject,
  isNavigationAction,
  stableStringify,
  worldBounds,
  type Action,
  type ActionTemplate,
  type Challenge,
  type ChoiceMenu,
  type JsonObject,
  type ModuleRef,
  type ObjectId,
  type SceneObject,
  type ShapeRule,
  type Slide,
  type Timeline,
} from '@vnbobo/format';
import type { ShapeInfo, SlideContext } from '../context.ts';
import { pruneTimeline, type PruneResult } from '../timing/prune.ts';
import { classifyHyperlink, pseudoMacroOf } from './hyperlink.ts';
import { expandRuleString, parseMacroName, resolveMacro } from './macros.ts';
import { appliesToFile } from './project-marks.ts';
import {
  profileParams,
  slideParam,
  textInputVariableName,
  type ModuleControlledParam,
  type SlideModuleParam,
  type SlideParam,
} from './params.ts';
import { expandJson, expandTemplate, isTemplateFailure, TemplateError, type TemplateEnv } from './template.ts';
import { macroNameOf, slideShapes } from './xmlshapes.ts';

/** Texto plano de um objeto convertido (parágrafos separados por `\n`). */
export function objectPlainText(o: SceneObject): string {
  if (o.kind === 'shape' && o.text) return o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
  if (o.kind === 'control' && o.control.type === 'label') return o.control.text;
  return '';
}

function shapeIdOf(o: SceneObject): number {
  if (o.origin?.shapeId !== undefined) return o.origin.shapeId;
  const tail = o.id.slice(o.id.lastIndexOf('/') + 1);
  return /^\d+$/.test(tail) ? Number(tail) : NaN;
}

function infoOf(o: SceneObject): ShapeInfo {
  return {
    shapeId: shapeIdOf(o),
    name: o.name,
    objectId: o.id,
    element:
      o.origin?.element ??
      (o.kind === 'image' ? 'pic' : o.kind === 'group' ? 'grpSp' : o.kind === 'control' ? 'control' : 'sp'),
    text: objectPlainText(o),
  };
}

interface Entry {
  obj: SceneObject;
  ancestors: readonly SceneObject[];
}

const regexCache = new Map<string, RegExp>();
function re(pattern: string): RegExp {
  let r = regexCache.get(pattern);
  if (!r) {
    r = new RegExp(pattern, 'u');
    regexCache.set(pattern, r);
  }
  return r;
}

/** O que saiu da timeline por causa de um objeto removido (ver `pruneTimeline`). */
export type TimelineRemoval = PruneResult['removed'];

/**
 * Remove objetos do slide e poda referências (timeline, escolhas, zona de toque). A poda da
 * timeline é a do IMPORTER-TIMING (`pruneTimeline`): efeitos/comportamentos/sequências/`build`
 * do objeto (e dos descendentes, se for grupo) saem; os GRUPOS ficam, mesmo vazios — um grupo
 * `click` vazio ainda é um passo do auto-avanço (FORMATO §5.1). Devolve, por objeto removido,
 * o que saiu da timeline (só os que tiraram alguma coisa).
 */
export function removeObjects(slide: Slide, ids: ReadonlySet<ObjectId>): Map<ObjectId, TimelineRemoval> {
  const removedFromTimeline = new Map<ObjectId, TimelineRemoval>();
  if (!ids.size) return removedFromTimeline;
  // Cada objeto removido com os seus descendentes (grupos levam os filhos junto).
  const subtree = new Map<ObjectId, Set<ObjectId>>();
  forEachObject(slide.objects, (o, ancestors) => {
    for (const a of [...ancestors, o])
      if (ids.has(a.id)) subtree.get(a.id)?.add(o.id) ?? subtree.set(a.id, new Set([o.id]));
  });
  const prune = (list: SceneObject[]): SceneObject[] =>
    list.filter((o) => !ids.has(o.id)).map((o) => (o.kind === 'group' ? { ...o, children: prune(o.children) } : o));
  slide.objects = prune(slide.objects);
  const alive = new Set<ObjectId>();
  forEachObject(slide.objects, (o) => alive.add(o.id));
  const dead = (id: ObjectId): boolean => ids.has(id) || !alive.has(id);
  let tl: Timeline | undefined = slide.timeline;
  for (const [id, gone] of subtree) {
    if (!tl) break;
    const res = pruneTimeline(tl, (x) => !gone.has(x));
    tl = res.timeline;
    if (res.removed.effects || res.removed.behaviors || res.removed.sequences || res.removed.build)
      removedFromTimeline.set(id, res.removed);
  }
  if (tl) slide.timeline = tl;
  else delete slide.timeline;
  if (slide.choices) {
    slide.choices.items = slide.choices.items.filter((i) => !dead(i));
    if (!slide.choices.items.length) delete slide.choices;
  }
  const zone = slide.touch?.startZone;
  if (slide.touch && zone !== undefined) {
    if (typeof zone === 'string' && dead(zone)) delete slide.touch.startZone;
    else if (Array.isArray(zone)) {
      const left = zone.filter((z) => !dead(z));
      if (left.length) slide.touch.startZone = left;
      else delete slide.touch.startZone;
    }
  }
  return removedFromTimeline;
}

/**
 * (G8) Objetos que o MÓDULO do slide controla (`params.moduleControlled[<módulo>]`; PLANO_F2 §1.7):
 * - `winFrom`: o clique do objeto mais de CIMA (o último na ordem de desenho) da subárvore do overlay de vitória —
 *   o que o toque do original acertava — vira a NAVEGAÇÃO do `onWin` do módulo e do desafio (as ações que não
 *   navegam, como a recompensa, ficam na ordem; a navegação antiga sai). Vale também para o cartão (Vencer e Pular
 *   rodam o `onWin`). Overlay sem clique: nada muda.
 * - `dropClick`: o clique de cada objeto que casa (e de toda a subárvore dos grupos que casam) SAI; cada um vai
 *   para `dropped` (não vira `ui`/seta) e é relatado por `onDrop`.
 */
export function applyModuleControlled(
  slide: Slide,
  mc: ModuleControlledParam,
  entries: readonly { obj: SceneObject; ancestors: readonly SceneObject[] }[],
  dropped: Set<ObjectId>,
  onDrop: (o: SceneObject) => void,
): void {
  const matchesUp = (e: { obj: SceneObject; ancestors: readonly SceneObject[] }, pattern: string): boolean =>
    [...e.ancestors, e.obj].some((o) => re(pattern).test(o.name));
  if (mc.winFrom) {
    const winFrom = mc.winFrom;
    const inOverlay = entries.filter((e) => matchesUp(e, winFrom));
    const top = [...inOverlay].reverse().find((e) => e.obj.on?.click?.length)?.obj.on?.click;
    if (top?.length) {
      const nav = structuredClone(top);
      const retarget = (list: readonly Action[]): Action[] => [
        ...list.filter((a) => !isNavigationAction(a)),
        ...structuredClone(nav),
      ];
      if (slide.challenge) slide.challenge.onWin = retarget(slide.challenge.onWin);
      if (slide.module?.onWin) slide.module.onWin = retarget(slide.module.onWin);
    }
  }
  for (const e of entries) {
    if (!e.obj.on?.click || !mc.dropClick.some((p) => matchesUp(e, p))) continue;
    delete e.obj.on.click;
    if (!Object.keys(e.obj.on).length) delete e.obj.on;
    dropped.add(e.obj.id);
    onDrop(e.obj);
  }
}

/** Aplica as regras de shape do perfil a um slide já convertido (remoções, tipo, entrada, módulos…). */
export function applyShapeRules(slide: Slide, rules: readonly ShapeRule[], sctx: SlideContext): Slide {
  const out: Slide = structuredClone(slide);
  const ctx = sctx.file.ctx;
  const chapter = sctx.file.chapter;
  const params = profileParams(ctx.options.profile);
  const removals = new Set<ObjectId>();
  /** Objetos cujo clique saiu por `params.slides[...].dropClick` (não voltam a ser `ui`/seta). */
  const dropped = new Set<ObjectId>();
  let choicesCfg: { cfg: NonNullable<ShapeRule['slideChoices']>; named?: string[] } | undefined;

  const entries = (): Entry[] => {
    const list: Entry[] = [];
    forEachObject(out.objects, (obj, ancestors) => list.push({ obj, ancestors }));
    return list;
  };
  const all = entries();
  const byName = (name: string): SceneObject | undefined =>
    all.find((e) => e.ancestors.length === 0 && e.obj.name === name)?.obj ?? all.find((e) => e.obj.name === name)?.obj;

  const envFor = (shape: ShapeInfo, ancestors: readonly SceneObject[], captures: readonly string[]): TemplateEnv => {
    const parent = ancestors[ancestors.length - 1];
    return {
      captures,
      shape,
      ...(parent ? { parent: infoOf(parent) } : {}),
      slide: sctx,
      textOf: (n) => {
        const o = byName(n);
        return o ? objectPlainText(o) : undefined;
      },
      objectIdOf: (n) => byName(n)?.id,
      slideIdByIndex: (n) => sctx.file.slideIdByIndex(n),
    };
  };
  const slideEnv = envFor({ shapeId: 0, name: '', objectId: `${sctx.slideId}/0`, element: 'sp', text: '' }, [], ['']);

  const report = (what: string, shape: ShapeInfo, e: { error: string; code?: 'action.deadLink' | string }): void => {
    const code = e.code === 'action.deadLink' ? 'action.deadLink' : 'action.badParameter';
    sctx.warn(code, `${what}: ${e.error}`, { objectId: shape.objectId, shapeName: shape.name });
    ctx.unresolved.push({
      kind: code === 'action.deadLink' ? 'slide' : 'shape',
      chapter,
      slideId: sctx.slideId,
      objectId: shape.objectId,
      shapeName: shape.name,
      detail: `${what}: ${e.error}`,
    });
  };

  const expandList = (list: readonly ActionTemplate[], env: TemplateEnv, what: string): Action[] =>
    list.map((tpl) => {
      const a = expandTemplate(tpl, env);
      if (!isTemplateFailure(a)) return a;
      report(what, env.shape, a);
      return { do: 'unsupported', macro: what, reason: a.error };
    });

  const expandParams = (p: JsonObject | undefined, env: TemplateEnv, what: string): JsonObject | undefined => {
    if (!p) return undefined;
    try {
      return expandJson(p, env) as JsonObject;
    } catch (e) {
      if (!(e instanceof TemplateError)) throw e;
      report(`${what}.params`, env.shape, { error: e.message, code: e.code });
      return undefined;
    }
  };

  const buildChallenge = (
    c: NonNullable<ShapeRule['slideChallenge']> & { checkpoint?: string; description?: string },
    env: TemplateEnv,
    what: string,
  ): Challenge => {
    const title = expandRuleString(c.title, env, (m) => report(`${what}.title`, env.shape, { error: m })) ?? c.title;
    const description =
      typeof c.description === 'string'
        ? (expandRuleString(c.description, env, (m) => report(`${what}.description`, env.shape, { error: m })) ??
          c.description)
        : undefined;
    const params = expandParams(c.params, env, what);
    const checkpoint =
      c.checkpoint !== undefined
        ? expandRuleString(c.checkpoint, env, (m) =>
            report(`${what}.checkpoint`, env.shape, { error: m, code: 'action.deadLink' }),
          )
        : undefined;
    return {
      title,
      ...(description ? { description } : {}),
      ...(c.module ? { module: c.module } : {}),
      ...(params ? { params } : {}),
      onWin: expandList(c.onWin, env, `${what}.onWin`),
      onLose: expandList(c.onLose, env, `${what}.onLose`),
      ...(c.onSkip ? { onSkip: expandList(c.onSkip, env, `${what}.onSkip`) } : {}),
      ...(checkpoint ? { checkpoint } : {}),
    };
  };

  /** (G8) `Slide.module` de `params.slides[…].module` (templates expandidos no slide). */
  const buildModule = (m: SlideModuleParam, env: TemplateEnv, what: string): ModuleRef => {
    const params = expandParams(m.params, env, what);
    const checkpoint =
      m.checkpoint !== undefined
        ? expandRuleString(m.checkpoint, env, (msg) =>
            report(`${what}.checkpoint`, env.shape, { error: msg, code: 'action.deadLink' }),
          )
        : undefined;
    const outcomes = m.outcomes
      ? Object.fromEntries(
          Object.entries(m.outcomes).map(([k, list]) => [k, expandList(list, env, `${what}.outcomes.${k}`)]),
        )
      : undefined;
    return {
      module: m.module,
      ...(params ? { params } : {}),
      ...(m.onWin ? { onWin: expandList(m.onWin, env, `${what}.onWin`) } : {}),
      ...(m.onLose ? { onLose: expandList(m.onLose, env, `${what}.onLose`) } : {}),
      ...(outcomes ? { outcomes } : {}),
      ...(checkpoint ? { checkpoint } : {}),
    };
  };

  // 1. Regras de shape, na ordem -------------------------------------------------------
  for (const rule of rules) {
    if (rule.chapters && !rule.chapters.includes(chapter)) continue;
    // W19 (PPTX-13): regra de UM jogo num perfil compartilhado (o Label1 do save do JANTAR), pela marca do arquivo
    if (!appliesToFile(rule.projects, sctx.file)) continue;
    const nameRe = re(rule.name);
    const textRe = rule.text !== undefined ? re(rule.text) : undefined;
    for (const { obj, ancestors } of all) {
      const m = nameRe.exec(obj.name);
      if (!m) continue;
      const info = infoOf(obj);
      if (textRe && !textRe.test(info.text)) continue;
      const env = envFor(
        info,
        ancestors,
        Array.from(m, (x) => x ?? ''),
      );
      const what = `regra ${rule.id}`;
      if (rule.remove) removals.add(obj.id);
      if (rule.slideKind) out.kind = rule.slideKind;
      if (rule.slideTags) out.tags = [...new Set([...(out.tags ?? []), ...rule.slideTags])];
      if (rule.slideInput)
        for (const [k, list] of Object.entries(rule.slideInput))
          out.input = { ...(out.input ?? {}), [k]: expandList(list, env, `${what}.input.${k}`) };
      if (rule.slideOnEnter)
        out.onEnter = [...(out.onEnter ?? []), ...expandList(rule.slideOnEnter, env, `${what}.onEnter`)];
      if (rule.slideAdvance) {
        if (rule.slideAdvance.tapAnywhere !== undefined) out.advance.tapAnywhere = rule.slideAdvance.tapAnywhere;
        if (rule.slideAdvance.tapActions)
          out.advance.tapActions = expandList(rule.slideAdvance.tapActions, env, `${what}.tapActions`);
      }
      if (rule.slideModule) {
        const p = expandParams(rule.slideModule.params, env, what);
        out.module = { module: rule.slideModule.module, ...(p ? { params: p } : {}) };
      }
      if (rule.slideChallenge) out.challenge = buildChallenge(rule.slideChallenge, env, what);
      if (rule.objectClick) obj.on = { ...(obj.on ?? {}), click: expandList(rule.objectClick, env, `${what}.click`) };
      if (rule.objectEnabledWhen) {
        const s = expandRuleString(rule.objectEnabledWhen, env, (msg) =>
          report(`${what}.enabledWhen`, info, { error: msg }),
        );
        const bad = s !== undefined ? checkExpr(s, 'game') : 'não expandiu';
        if (s !== undefined && !bad) obj.enabledWhen = s;
        else if (s !== undefined) report(`${what}.enabledWhen`, info, { error: bad ?? '' });
      }
      if (rule.objectTags) obj.tags = [...new Set([...(obj.tags ?? []), ...rule.objectTags])];
      if (rule.objectUi) obj.ui = true;
      if (rule.objectHidden) obj.hidden = true;
      if (rule.objectIdentity) {
        const id = expandRuleString(rule.objectIdentity, env, (msg) =>
          report(`${what}.identity`, info, { error: msg }),
        );
        if (id) obj.identity = id;
      }
      if (rule.slideChoices) choicesCfg = { cfg: rule.slideChoices };
      if (rule.toVariable) {
        removals.add(obj.id);
        const { name, type } = rule.toVariable;
        const text = info.text.trim();
        sctx.warn('text.dataHidden', `"${obj.name}" (${JSON.stringify(text)}) virou a variável ${name}`, {
          objectId: obj.id,
          shapeName: obj.name,
        });
        ctx.defer(`toVariable ${name}`, (draft) => {
          if (draft.project.variables.some((v) => v.name === name)) return;
          const initial =
            type === 'number'
              ? Number(text.replace(',', '.')) || 0
              : type === 'boolean'
                ? /^(1|true|sim|verdadeiro)$/i.test(text)
                : type === 'list'
                  ? text
                    ? text.split(/\s*[,;]\s*/)
                    : []
                  : text;
          draft.project.variables.push({
            name,
            type,
            initial,
            scope: 'chapter',
            chapter,
            origin: `${obj.name} (${sctx.slideId})`,
          });
        });
      }
    }
  }

  // 2. Ajustes por número de slide ------------------------------------------------------
  const sp: SlideParam | undefined = slideParam(params, chapter, sctx.entry.index, (projects) =>
    appliesToFile(projects, sctx.file),
  );
  if (sp) {
    const what = `params.slides.${chapter}.${sctx.entry.index}`;
    if (sp.kind) out.kind = sp.kind;
    if (sp.tags) out.tags = [...new Set([...(out.tags ?? []), ...sp.tags])];
    if (sp.onEnter) out.onEnter = [...(out.onEnter ?? []), ...expandList(sp.onEnter, slideEnv, `${what}.onEnter`)];
    if (sp.advance) {
      if (sp.advance.tapAnywhere !== undefined) out.advance.tapAnywhere = sp.advance.tapAnywhere;
      if (sp.advance.tapActions)
        out.advance.tapActions = expandList(sp.advance.tapActions, slideEnv, `${what}.tapActions`);
    }
    if (sp.challenge) out.challenge = buildChallenge(sp.challenge, slideEnv, what);
    if (sp.module && typeof sp.module.module === 'string' && sp.module.module)
      out.module = buildModule(sp.module, slideEnv, `${what}.module`);
    // `dropClick` (abaixo) roda ANTES de `click`: um nome nas duas listas fica com o clique novo.
    for (const pattern of sp.hide ?? []) for (const e of all) if (re(pattern).test(e.obj.name)) e.obj.hidden = true;
    for (const pattern of sp.remove ?? [])
      for (const e of all) if (e.ancestors.length === 0 && re(pattern).test(e.obj.name)) removals.add(e.obj.id);
    for (const pattern of sp.windowsOnly ?? [])
      for (const e of all)
        if (re(pattern).test(e.obj.name)) {
          e.obj.hidden = true;
          sctx.warn('action.windowsOnly', `${what}: opção só do Windows ocultada ("${e.obj.name}")`, {
            objectId: e.obj.id,
            shapeName: e.obj.name,
          });
        }
    for (const pattern of sp.dropClick ?? [])
      for (const e of all) {
        if (!re(pattern).test(e.obj.name) || !e.obj.on?.click) continue;
        delete e.obj.on.click;
        if (!Object.keys(e.obj.on).length) delete e.obj.on;
        dropped.add(e.obj.id);
        sctx.warn('action.dropped', `${what}.dropClick: clique de "${e.obj.name}" removido (${sp.note ?? 'perfil'})`, {
          objectId: e.obj.id,
          shapeName: e.obj.name,
        });
      }
    // (G8) Alvos de labirinto de hover: clique → hover por arrasto (referência: `asHoverGoal` da G5).
    if (sp.hoverGoals?.length) {
      const hit = new Set<string>();
      for (const e of all) {
        const ms = sp.hoverGoals.filter((p) => re(p).test(e.obj.name));
        if (!ms.length) continue;
        for (const p of ms) hit.add(p);
        const click = e.obj.on?.click;
        if (!click?.length) continue;
        const { click: _gone, ...rest } = e.obj.on ?? {};
        void _gone;
        e.obj.on = { ...rest, hover: [...(rest.hover ?? []), ...click], hoverTouch: 'drag' };
        dropped.add(e.obj.id);
      }
      const missing = sp.hoverGoals.filter((p) => !hit.has(p));
      if (missing.length)
        sctx.warn('action.badParameter', `${what}.hoverGoals: nenhum objeto com ${missing.join(' | ')}`);
    }
    for (const [name, list] of Object.entries(sp.click ?? {})) {
      const o = byName(name);
      if (!o) {
        sctx.warn('action.badParameter', `${what}.click: shape "${name}" não existe`, { shapeName: name });
        continue;
      }
      o.on = { ...(o.on ?? {}), click: expandList(list, envFor(infoOf(o), [], [name]), `${what}.click.${name}`) };
      o.ui = true;
    }
    if (sp.choices) choicesCfg = { cfg: sp.choices, named: sp.choices.items };
    const tz = sp.touchStartZone;
    if (tz && !Array.isArray(tz)) {
      if ([tz.x, tz.y, tz.w, tz.h].every((n) => typeof n === 'number' && Number.isFinite(n)) && tz.w > 0 && tz.h > 0)
        out.touch = { ...(out.touch ?? {}), startZone: { x: tz.x, y: tz.y, w: tz.w, h: tz.h } };
      else sctx.warn('action.badParameter', `${what}.touchStartZone: retângulo inválido ${JSON.stringify(tz)}`);
    } else if (tz) {
      const zone = all
        .filter((e) => e.ancestors.length === 0 && tz.some((p) => re(p).test(e.obj.name)))
        .map((e) => e.obj.id);
      if (zone.length)
        out.touch = { ...(out.touch ?? {}), startZone: zone.length === 1 ? (zone[0] as ObjectId) : zone };
      else sctx.warn('action.badParameter', `${what}.touchStartZone: nenhum objeto com ${tz.join(' | ')}`);
    }
  }

  // 3. Checkpoint padrão do desafio e faixa do marcador de música -----------------------
  if (out.challenge && out.challenge.checkpoint === undefined && out.challenge.module) {
    const tpl = params.challengeCheckpoints[out.challenge.module];
    if (tpl) {
      const cp = expandRuleString(tpl, slideEnv, (m) =>
        report('challengeCheckpoints', slideEnv.shape, { error: m, code: 'action.deadLink' }),
      );
      if (cp) out.challenge.checkpoint = cp;
    }
  }
  const cue = params.music?.cueShape ? byName(params.music.cueShape) : undefined;
  if (cue) {
    const track = objectPlainText(cue).trim();
    if (track) out.bgm = { track };
  }
  // (G8) Objetos controlados pelo módulo do slide (overlays de vitória/morte do original).
  for (const mod of new Set([out.module?.module, out.challenge?.module])) {
    const mc: ModuleControlledParam | undefined = mod ? params.moduleControlled[mod] : undefined;
    if (mc)
      applyModuleControlled(out, mc, all, dropped, (o) =>
        sctx.warn('action.dropped', `módulo ${mod}: clique de "${o.name}" removido (o módulo controla o objeto)`, {
          objectId: o.id,
          shapeName: o.name,
        }),
      );
  }

  // 4. Avanço de fala e `ui` -------------------------------------------------------------
  const objById = new Map<ObjectId, SceneObject>();
  forEachObject(out.objects, (o) => objById.set(o.id, o));
  const candidates: { obj: SceneObject; actions: Action[] }[] = [];
  const macroOfObj = new Map<ObjectId, string>();
  for (const xs of slideShapes(sctx)) {
    if (!xs.hlinkClick) continue;
    const obj = objById.get(xs.info.objectId);
    if (!obj || removals.has(obj.id) || dropped.has(obj.id)) continue;
    const macro = macroNameOf(xs.hlinkClick);
    let name = macro;
    let target: string | undefined;
    if (macro === null) {
      const k = classifyHyperlink(xs.hlinkClick, { slide: sctx, ancestors: xs.ancestors });
      name = pseudoMacroOf(k);
      target = k.target;
    } else macroOfObj.set(obj.id, parseMacroName(macro).proc.toLowerCase());
    if (name === null) continue;
    const r = resolveMacro(name, 'click', xs.info, xs.ancestors, sctx, {
      record: false,
      ...(target !== undefined ? { target } : {}),
    });
    if (!r.rule) continue;
    if (r.category === 'system') obj.ui = true;
    if (r.advance && r.resolved && r.actions.length) candidates.push({ obj, actions: r.actions });
  }
  if (candidates.length) {
    const sigs = new Set(candidates.map((c) => stableStringify(c.actions)));
    if (sigs.size === 1) {
      out.advance.tapAnywhere = true;
      out.advance.tapActions = structuredClone(candidates[0]?.actions ?? []);
      // Informativo (editor/relatório): a seta de fala marca o slide de fala, salvo tipo já dado.
      out.kind ??= 'dialogue';
      for (const c of candidates) {
        c.obj.ui = true;
        c.obj.tags = [...new Set([...(c.obj.tags ?? []), 'advance-button'])];
      }
    } else {
      sctx.warn(
        'action.badParameter',
        `setas de fala com destinos diferentes (${sigs.size}); o slide não vira tocar-em-qualquer-lugar`,
      );
    }
  }
  if (out.advance.tapAnywhere) {
    const tapSig = stableStringify(out.advance.tapActions ?? [{ do: 'next' }]);
    const lock = params.advanceLock;
    const lockObj = lock ? byName(lock.shape) : undefined;
    const locked = lockObj !== undefined && objectPlainText(lockObj).trim() !== '';
    const lockedMacros = new Set((lock?.macros ?? []).map((m) => m.toLowerCase()));
    forEachObject(out.objects, (o) => {
      if (o.ui || removals.has(o.id)) return;
      const lists: Action[][] = [];
      if (o.on?.click?.length) lists.push(o.on.click);
      if (o.kind === 'shape' && o.text)
        for (const p of o.text.paragraphs) for (const r of p.runs) if (r.link?.click?.length) lists.push(r.link.click);
      if (!lists.length) return;
      if (lists.every((l) => stableStringify(l) === tapSig)) return;
      const macro = macroOfObj.get(o.id);
      if (locked && macro !== undefined && lockedMacros.has(macro)) return;
      o.ui = true;
    });
  }

  // 5. Menu de escolha --------------------------------------------------------------------
  if (choicesCfg) {
    const { cfg, named } = choicesCfg;
    let items: ObjectId[];
    if (named) {
      items = [];
      for (const n of named) {
        const o = byName(n);
        if (o && !removals.has(o.id)) items.push(o.id);
        else sctx.warn('action.badParameter', `item de escolha "${n}" não existe`, { shapeName: n });
      }
    } else {
      const chosen: { id: ObjectId; x: number; y: number }[] = [];
      forEachObject(out.objects, (o, anc) => {
        if (!o.tags?.includes('choice') || removals.has(o.id)) return;
        const b = worldBounds([...anc, o]);
        chosen.push({ id: o.id, x: b.x, y: b.y });
      });
      chosen.sort((a, b) => (Math.abs(a.y - b.y) > 1 ? a.y - b.y : a.x - b.x));
      items = chosen.map((c) => c.id);
    }
    if (items.length) {
      const menu: ChoiceMenu = {
        items,
        wrap: cfg.wrap ?? true,
        ...('initial' in cfg && typeof cfg.initial === 'number' ? { initial: cfg.initial } : {}),
        ...(cfg.selectedColor ? { selectedFill: { type: 'solid', color: cfg.selectedColor } } : {}),
        ...(cfg.disabledColor ? { disabledColor: cfg.disabledColor } : {}),
      };
      out.choices = menu;
      for (const id of items) {
        const o = objById.get(id);
        if (o) o.ui = true;
      }
    } else sctx.warn('action.badParameter', 'menu de escolha sem itens (nenhum objeto com tag choice)');
  }

  // 6. Campos de texto ActiveX ------------------------------------------------------------
  forEachObject(out.objects, (o) => {
    if (o.kind === 'control' && o.control.type === 'textInput')
      o.control.variable = textInputVariableName(params, chapter, o.name);
  });

  // 7. Remoções ----------------------------------------------------------------------------
  const fromTimeline = removeObjects(out, removals);
  for (const id of removals) {
    const o = objById.get(id);
    const tl = fromTimeline.get(id);
    sctx.warn(
      'cleanup.removed',
      `shape técnico removido: "${o?.name ?? id}"${tl ? ` (+ ${tl.effects} efeito(s) da timeline)` : ''}`,
      {
        objectId: id,
        ...(o ? { shapeName: o.name } : {}),
        ...(tl ? { data: { timeline: { ...tl } } } : {}),
      },
    );
  }
  return out;
}
