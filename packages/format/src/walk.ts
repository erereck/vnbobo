/**
 * Percorrer slides/objetos/ações. Use SEMPRE estes helpers (verificador, runtime,
 * importador, editor) para que nenhum lugar "esqueça" uma lista de ações aninhada.
 */
import type { ExprAst } from './expr/ast.ts';
import { calledFunctions, tryParseExpr } from './expr/parser.ts';
import { parseTemplate } from './expr/template.ts';
import type { ExprContextKind } from './game-functions.ts';
import { OBJECT_ID_RE } from './ids.ts';
import type { Action } from './types/actions.ts';
import type { AssetId, ChapterId, LayoutId, ObjectId, SlideId } from './types/common.ts';
import type { SceneObject } from './types/objects.ts';
import type { Fill, ImageRef } from './types/paint.ts';
import type { Chapter, LayoutDef, Project } from './types/project.ts';
import type { Slide } from './types/slide.ts';
import type { Run } from './types/text.ts';

/** Visita objetos em profundidade (pai antes dos filhos). `ancestors` = grupos acima, do topo para baixo. */
export function forEachObject(
  objects: readonly SceneObject[],
  fn: (obj: SceneObject, ancestors: readonly SceneObject[]) => void,
  ancestors: readonly SceneObject[] = [],
): void {
  for (const o of objects) {
    fn(o, ancestors);
    if (o.kind === 'group') forEachObject(o.children, fn, [...ancestors, o]);
  }
}

export interface FoundObject {
  object: SceneObject;
  /** Grupos ancestrais, do topo para baixo. */
  ancestors: readonly SceneObject[];
}

export function findObject(objects: readonly SceneObject[], id: ObjectId): FoundObject | null {
  let found: FoundObject | null = null;
  forEachObject(objects, (o, ancestors) => {
    if (!found && o.id === id) found = { object: o, ancestors };
  });
  return found;
}

/** Listas de ações diretamente aninhadas numa ação (if/then/else, onWin…). */
export function childActionLists(a: Action): Action[][] {
  switch (a.do) {
    case 'if':
      return a.else ? [a.then, a.else] : [a.then];
    case 'giveItem':
      return a.onFull ? [a.onFull] : [];
    case 'prompt':
      return a.then ? [a.then] : [];
    case 'return': // depois da F8 (PE34): a reserva com a pilha vazia
      return a.else ? [a.else] : [];
    case 'startModule':
      return [a.onWin ?? [], a.onLose ?? [], ...Object.values(a.outcomes ?? {})];
    case 'challenge':
      return [a.onWin, a.onLose, ...(a.onSkip ? [a.onSkip] : []), ...Object.values(a.outcomes ?? {})];
    default:
      return [];
  }
}

/** Onde uma ação está pendurada. */
export interface ActionSite {
  /** Ex.: `object.click`, `object.hover`, `run.link.click`, `slide.onEnter`, `slide.input.confirm`, `advance.tap`… */
  where: string;
  objectId?: ObjectId;
}

/** Visita TODAS as ações de uma lista, inclusive as aninhadas. */
export function forEachActionIn(
  list: readonly Action[] | undefined,
  site: ActionSite,
  fn: (a: Action, site: ActionSite) => void,
): void {
  if (!list) return;
  for (const a of list) {
    fn(a, site);
    for (const child of childActionLists(a)) forEachActionIn(child, site, fn);
  }
}

function runsOf(o: SceneObject): Run[] {
  if (o.kind !== 'shape' || !o.text) return [];
  return o.text.paragraphs.flatMap((p) => p.runs);
}

/** Visita todas as ações de um slide (objetos, links de texto, controles, avanço, entrada/saída, módulos…). */
export function forEachAction(slide: Slide, fn: (a: Action, site: ActionSite) => void): void {
  forEachObject(slide.objects, (o) => {
    forEachActionIn(o.on?.click, { where: 'object.click', objectId: o.id }, fn);
    forEachActionIn(o.on?.hover, { where: 'object.hover', objectId: o.id }, fn);
    for (const r of runsOf(o)) {
      forEachActionIn(r.link?.click, { where: 'run.link.click', objectId: o.id }, fn);
      forEachActionIn(r.link?.hover, { where: 'run.link.hover', objectId: o.id }, fn);
    }
    if (o.kind === 'control' && o.control.type === 'textInput') {
      forEachActionIn(o.control.onSubmit, { where: 'control.submit', objectId: o.id }, fn);
    }
  });
  forEachActionIn(slide.advance.tapActions, { where: 'advance.tap' }, fn);
  forEachActionIn(slide.onEnter, { where: 'slide.onEnter' }, fn);
  forEachActionIn(slide.onExit, { where: 'slide.onExit' }, fn);
  for (const [name, list] of Object.entries(slide.input ?? {}))
    forEachActionIn(list, { where: `slide.input.${name}` }, fn);
  if (slide.module) {
    forEachActionIn(slide.module.onWin, { where: 'module.onWin' }, fn);
    forEachActionIn(slide.module.onLose, { where: 'module.onLose' }, fn);
    for (const [name, list] of Object.entries(slide.module.outcomes ?? {}))
      forEachActionIn(list, { where: `module.outcomes.${name}` }, fn);
  }
  if (slide.challenge) {
    forEachActionIn(slide.challenge.onWin, { where: 'challenge.onWin' }, fn);
    forEachActionIn(slide.challenge.onLose, { where: 'challenge.onLose' }, fn);
    forEachActionIn(slide.challenge.onSkip, { where: 'challenge.onSkip' }, fn);
    for (const [name, list] of Object.entries(slide.challenge.outcomes ?? {}))
      forEachActionIn(list, { where: `challenge.outcomes.${name}` }, fn);
  }
  // F5: links de trecho dentro do texto SOBRESCRITO de um objeto herdado/do layout
  for (const [id, ov] of Object.entries(slide.overrides ?? {}))
    for (const r of ov.text?.paragraphs.flatMap((p) => p.runs) ?? []) {
      forEachActionIn(r.link?.click, { where: 'override.run.link.click', objectId: id }, fn);
      forEachActionIn(r.link?.hover, { where: 'override.run.link.hover', objectId: id }, fn);
    }
  // F6: temporizadores e regras do slide (FORMATO §5.9)
  for (const t of slide.timers ?? []) forEachActionIn(t.actions, { where: `slide.timer:${t.id}` }, fn);
  for (const w of slide.watches ?? []) forEachActionIn(w.actions, { where: `slide.watch:${w.id}` }, fn);
}

/**
 * F6 — todas as ações das Regras do Capítulo (`Chapter.watches`; site `chapter.watch:<id>`). Valem em
 * todo slide do capítulo: quem confere (integridade, verificador) olha uma vez por capítulo.
 */
export function forEachChapterAction(chapter: Chapter, fn: (a: Action, site: ActionSite) => void): void {
  for (const w of chapter.watches ?? []) forEachActionIn(w.actions, { where: `chapter.watch:${w.id}` }, fn);
}

/**
 * Todas as ações dos OBJETOS de um layout de jogo (F5): cliques, hovers, links de trecho, campos.
 * Os objetos do layout aparecem em todo slide que o usa — quem confere (integridade, verificador)
 * olha uma vez por layout, não por slide.
 */
export function forEachLayoutAction(layout: LayoutDef, fn: (a: Action, site: ActionSite) => void): void {
  forEachAction(layoutHolder(layout), (a, site) => fn(a, { ...site, where: `layout.${site.where}` }));
}

/** Slide "suporte" com os objetos de um layout (para reaproveitar os percursos de slide). */
function layoutHolder(layout: LayoutDef): Slide {
  return {
    id: 'layout.s0',
    hidden: false,
    background: { type: 'none' },
    objects: layout.objects ?? [],
    advance: { onClick: false },
  };
}

function imageRefsOfFill(f: Fill | null | undefined, out: ImageRef[]): void {
  if (f?.type === 'image') out.push(f.image);
}

/**
 * Todas as `ImageRef` de um slide (fundo, objetos, preenchimentos de forma/imagem/texto, pôsteres
 * e, na F5, as imagens/preenchimentos/textos SOBRESCRITOS de objetos herdados ou do layout).
 */
export function collectImageRefs(slide: Slide): ImageRef[] {
  const out: ImageRef[] = [];
  imageRefsOfFill(slide.background, out);
  for (const ov of Object.values(slide.overrides ?? {})) {
    if (ov.image) out.push(ov.image);
    imageRefsOfFill(ov.fill, out);
    for (const r of ov.text?.paragraphs.flatMap((p) => p.runs) ?? [])
      if (r.fill?.type === 'image') out.push(r.fill.image);
  }
  forEachObject(slide.objects, (o) => {
    if (o.kind === 'image') {
      imageRefsOfFill(o.fill, out);
      out.push(o.image);
    }
    if (o.kind === 'shape') {
      imageRefsOfFill(o.fill, out);
      for (const r of runsOf(o)) if (r.fill?.type === 'image') out.push(r.fill.image);
    }
    if (o.kind === 'media') {
      imageRefsOfFill(o.fill, out);
      if (o.poster) out.push(o.poster);
    }
  });
  return out;
}

/**
 * Todos os AssetIds referenciados por um slide (imagens, rasters, mídia, sons, ações; F8: a alternativa de uma imagem
 * sensível e o retrato explícito da fala — `DialogueLine.portrait`).
 */
export function collectAssetIds(slide: Slide): Set<AssetId> {
  const out = new Set<AssetId>();
  for (const r of collectImageRefs(slide)) {
    out.add(r.asset);
    if (r.svg) out.add(r.svg);
  }
  forEachObject(slide.objects, (o) => {
    if (o.kind === 'media') out.add(o.media.asset);
    if ((o.kind === 'shape' || o.kind === 'group') && o.raster) out.add(o.raster.asset);
    // F8 (F8.15): a alternativa da imagem sensível
    if (o.kind === 'image' && o.sensitive?.alt !== undefined) out.add(o.sensitive.alt);
  });
  // F8 (F8.03a): o retrato explícito da placa (`null` = sem retrato)
  if (typeof slide.line?.portrait === 'string') out.add(slide.line.portrait);
  if (slide.transition?.sound) out.add(slide.transition.sound.asset);
  forEachAction(slide, (a) => {
    if (a.do === 'sound' && a.asset) out.add(a.asset);
    if (a.do === 'setImage' && a.asset) out.add(a.asset);
  });
  return out;
}

/** AssetIds usados pelos objetos de um layout de jogo (F5). */
export function collectLayoutAssetIds(layout: LayoutDef): Set<AssetId> {
  return collectAssetIds(layoutHolder(layout));
}

// ---------------------------------------------------------------------------
// Alvos do MUNDO (F5: promover, compactar, verificar)
// ---------------------------------------------------------------------------

/** Objetos que o estado do MUNDO pode mudar ou ler. */
export interface WorldTargets {
  /** Por ObjectId (ações `show`/`hide`/`setText`/`setImage`/`setPos` por ID; `visible("…")`/`textOf("…")`). */
  objects: Set<ObjectId>;
  /** Por identidade (`{ identity }` nas ações; literal que não tem a forma de ObjectId nas expressões). */
  identities: Set<string>;
}

const WORLD_READERS: ReadonlySet<string> = new Set(['visible', 'textOf']);

function exprTargets(src: string | undefined, out: WorldTargets): void {
  if (!src || (!src.includes('visible') && !src.includes('textOf'))) return;
  const parsed = tryParseExpr(src);
  if (!parsed.ok) return; // o validador já acusa
  const walk = (n: ExprAst): void => {
    if (n.k === 'call') {
      const arg = n.args[0];
      if (WORLD_READERS.has(n.name) && arg?.k === 'str')
        (OBJECT_ID_RE.test(arg.v) ? out.objects : out.identities).add(arg.v);
      n.args.forEach(walk);
    } else if (n.k === 'list') n.items.forEach(walk);
    else if (n.k === 'un') walk(n.arg);
    else if (n.k === 'bin' || n.k === 'and' || n.k === 'or') {
      walk(n.l);
      walk(n.r);
    } else if (n.k === 'cond') {
      walk(n.c);
      walk(n.t);
      walk(n.f);
    }
  };
  walk(parsed.ast);
}

function templateTargets(src: string | undefined, out: WorldTargets): void {
  if (!src || !src.includes('{')) return;
  try {
    for (const part of parseTemplate(src)) if ('source' in part) exprTargets(part.source, out);
  } catch {
    // modelo inválido: o validador já acusa
  }
}

/**
 * Acrescenta a `out` (ou a um conjunto novo) os objetos que o MUNDO alcança neste slide: alvos das
 * ações de mundo e argumentos literais de `visible(…)`/`textOf(…)` em QUALQUER expressão ou modelo do
 * slide (`forEachExprSite`: condições `when`, valores, `if`, itens, `setImage.assetExpr`, `setPos.x/y`,
 * modelos de `setText`/`message`/`prompt.title`/`save.label`, rótulos e barras, `visibleWhen`/
 * `enabledWhen`/`imageExpr` dos objetos e, F6, `showWhen`, `advance.when`, regras e temporizadores).
 * Quem precisa saber se um objeto "tem estado de jogo": promover uma base (`PromoteResult.revived`),
 * compactar importados (V07: objeto alvo do mundo nunca é fundido), verificador.
 */
export function collectWorldTargets(
  slide: Slide,
  out: WorldTargets = { objects: new Set(), identities: new Set() },
): WorldTargets {
  const ref = (t: string | { identity: string }): void => {
    if (typeof t === 'string') out.objects.add(t);
    else out.identities.add(t.identity);
  };
  forEachAction(slide, (a) => {
    switch (a.do) {
      case 'show':
      case 'hide':
        a.targets.forEach(ref);
        break;
      case 'setText':
      case 'setImage':
      case 'setPos':
        ref(a.target);
        break;
      default:
        break;
    }
  });
  forEachExprSite(slide, (src, kind) => {
    if (kind === 'expr') exprTargets(src, out);
    else if (kind === 'template') templateTargets(src, out);
  });
  return out;
}

/** `collectWorldTargets` dos objetos de um layout de jogo. */
export function collectLayoutWorldTargets(layout: LayoutDef, out?: WorldTargets): WorldTargets {
  return collectWorldTargets(layoutHolder(layout), out);
}

// ---------------------------------------------------------------------------
// F6 — percurso de EXPRESSÕES (FORMATO §5.9.10): TODO lugar com ExprSource/TemplateString/VariableName
// ---------------------------------------------------------------------------

/** O que há no lugar: expressão, modelo de texto (`"{Placar} pontos"`) ou nome de variável. */
export type ExprSiteKind = 'expr' | 'template' | 'varName';

/** Um lugar com expressão, modelo ou nome de variável. */
export interface ExprSite {
  /**
   * Onde (estável, para log e mensagens): `<lista>>[<ação>].<campo>` nas ações (ex.
   * `object.click>setVar.value`, `slide.timer:t1>if.cond`), `object.visibleWhen`, `control.meter.value`,
   * `slide.showWhen`, `advance.when`, `slide.watch:<id>.when`, `chapter.watch:<id>.vars`,
   * `section.conditional`, `chapter.unlockWhen`, `variable.name`, `saveFixups.variable`… Objetos de
   * layout: o mesmo com o prefixo `layout.`.
   */
  where: string;
  /**
   * Contexto do `checkExpr` em que a expressão/modelo é avaliado (`game`, `trigger`, `profile`). Num
   * `varName`, `game`. As fórmulas de animação (`anim`) NÃO são visitadas: não citam o jogo.
   */
  context: Exclude<ExprContextKind, 'anim'>;
  /** Objeto dono (objetos do slide ou do layout). */
  objectId?: ObjectId;
  /** Capítulo dono (regras do capítulo, `unlockWhen`, `Section.conditional`). */
  chapterId?: ChapterId;
  /** Slide da cópia (`Section.conditional`). */
  slideId?: SlideId;
  /** Layout dono (objetos de `Project.layouts`). */
  layoutId?: LayoutId;
  /**
   * Só em `varName`: `write` (ações que guardam: `setVar`, `giveItem`/`removeItem`, `prompt`; o Campo de
   * Texto; as correções de save), `read` (`Watch.vars`), `definition` (`VariableDef.name`) ou `alias`
   * (`VariableDef.aliases` — nomes ANTIGOS: renomear não troca).
   */
  access?: 'read' | 'write' | 'definition' | 'alias';
  /**
   * `Section.conditional`: CÓPIA de um `Slide.showWhen` (renomear troca as duas — senão a integridade
   * recusa; CONTAR usos, só o original).
   */
  copy?: boolean;
}

/**
 * Visitante de lugar com expressão. No `rewriteExprSites`, devolver um texto DIFERENTE troca o valor
 * no lugar; `undefined` (ou o mesmo texto) deixa. No `forEachExprSite` o retorno é ignorado.
 */
export type ExprSiteVisitor = (source: string, kind: ExprSiteKind, site: ExprSite) => string | undefined | void;

type Holder = Record<string | number, unknown>;

/** Estado de um percurso de expressões (ler ou trocar). */
interface ExprWalk {
  visit: ExprSiteVisitor;
  write: boolean;
  changed: number;
}

/**
 * F8 (F8.09): as CHAVES de um registro como nomes de variável (`startChapter.set` — o que a revisita aplica). Trocar
 * RENOMEIA a chave, na mesma ordem (o valor fica).
 */
function varNameKeysAt(w: ExprWalk, holder: object, key: string, site: ExprSite): void {
  const rec = (holder as Holder)[key];
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return;
  let renamed = false;
  const out: [string, unknown][] = [];
  for (const [name, value] of Object.entries(rec as Record<string, unknown>)) {
    const v = w.visit(name, 'varName', site);
    if (w.write && typeof v === 'string' && v !== name) {
      out.push([v, value]);
      renamed = true;
      w.changed++;
    } else out.push([name, value]);
  }
  if (renamed) (holder as Holder)[key] = Object.fromEntries(out);
}

function exprAt(w: ExprWalk, holder: object, key: string | number, kind: ExprSiteKind, site: ExprSite): void {
  const h = holder as Holder;
  const src = h[key];
  if (typeof src !== 'string') return;
  const v = w.visit(src, kind, site);
  if (w.write && typeof v === 'string' && v !== src) {
    h[key] = v;
    w.changed++;
  }
}

function actionExprSites(
  w: ExprWalk,
  list: readonly Action[] | undefined,
  where: string,
  base: Omit<ExprSite, 'where' | 'context'>,
): void {
  if (!list) return;
  for (const a of list) {
    const p = `${where}>${a.do}`;
    const site = (field: string, extra: Partial<ExprSite> = {}): ExprSite => ({
      ...base,
      where: `${p}.${field}`,
      context: 'game',
      ...extra,
    });
    exprAt(w, a, 'when', 'expr', site('when'));
    switch (a.do) {
      case 'setVar':
        exprAt(w, a, 'name', 'varName', site('name', { access: 'write' }));
        exprAt(w, a, 'value', 'expr', site('value'));
        break;
      case 'if':
        exprAt(w, a, 'cond', 'expr', site('cond'));
        break;
      case 'giveItem':
      case 'removeItem':
        exprAt(w, a, 'list', 'varName', site('list', { access: 'write' }));
        exprAt(w, a, 'item', 'expr', site('item'));
        break;
      case 'setText':
        exprAt(w, a, 'text', 'template', site('text'));
        break;
      case 'setImage':
        exprAt(w, a, 'assetExpr', 'expr', site('assetExpr'));
        break;
      case 'setPos':
        exprAt(w, a, 'x', 'expr', site('x'));
        exprAt(w, a, 'y', 'expr', site('y'));
        break;
      case 'setFlag':
        exprAt(w, a, 'value', 'expr', site('value'));
        break;
      case 'prompt':
        exprAt(w, a, 'variable', 'varName', site('variable', { access: 'write' }));
        exprAt(w, a, 'title', 'template', site('title'));
        break;
      case 'message':
        exprAt(w, a, 'text', 'template', site('text'));
        break;
      case 'save':
        exprAt(w, a, 'label', 'template', site('label'));
        break;
      // F8 (F8.09): as variáveis que a revisita aplica (as chaves de `set`)
      case 'startChapter':
        varNameKeysAt(w, a, 'set', site('set', { access: 'write' }));
        break;
      default:
        break;
    }
    for (const child of childActionLists(a)) actionExprSites(w, child, p, base);
  }
}

function objectExprSites(
  w: ExprWalk,
  objects: readonly SceneObject[],
  prefix: string,
  base: Omit<ExprSite, 'where' | 'context'>,
): void {
  forEachObject(objects, (o) => {
    const b = { ...base, objectId: o.id };
    const site = (where: string, extra: Partial<ExprSite> = {}): ExprSite => ({
      ...b,
      where: `${prefix}${where}`,
      context: 'game',
      ...extra,
    });
    exprAt(w, o, 'visibleWhen', 'expr', site('object.visibleWhen'));
    exprAt(w, o, 'enabledWhen', 'expr', site('object.enabledWhen'));
    if (o.kind === 'image') exprAt(w, o, 'imageExpr', 'expr', site('object.imageExpr'));
    if (o.kind === 'control') {
      const c = o.control;
      if (c.type === 'textInput') exprAt(w, c, 'variable', 'varName', site('control.variable', { access: 'write' }));
      else if (c.type === 'label') exprAt(w, c, 'text', 'template', site('control.label.text'));
      else {
        exprAt(w, c, 'value', 'expr', site('control.meter.value'));
        exprAt(w, c, 'max', 'expr', site('control.meter.max'));
        exprAt(w, c, 'min', 'expr', site('control.meter.min'));
        exprAt(w, c, 'label', 'template', site('control.meter.label'));
      }
    }
    actionExprSites(w, o.on?.click, `${prefix}object.click`, b);
    actionExprSites(w, o.on?.hover, `${prefix}object.hover`, b);
    for (const r of runsOf(o)) {
      actionExprSites(w, r.link?.click, `${prefix}run.link.click`, b);
      actionExprSites(w, r.link?.hover, `${prefix}run.link.hover`, b);
    }
    if (o.kind === 'control' && o.control.type === 'textInput')
      actionExprSites(w, o.control.onSubmit, `${prefix}control.submit`, b);
  });
}

function logicExprSites(
  w: ExprWalk,
  owner: { timers?: Slide['timers']; watches?: Slide['watches'] },
  scope: 'slide' | 'chapter',
  base: Omit<ExprSite, 'where' | 'context'>,
): void {
  for (const t of owner.timers ?? []) {
    const where = `${scope}.timer:${t.id}`;
    exprAt(w, t, 'when', 'expr', { ...base, where: `${where}.when`, context: 'game' });
    actionExprSites(w, t.actions, where, base);
  }
  for (const wt of owner.watches ?? []) {
    const where = `${scope}.watch:${wt.id}`;
    (wt.vars ?? []).forEach((_, i, vars) =>
      exprAt(w, vars, i, 'varName', { ...base, where: `${where}.vars`, context: 'game', access: 'read' }),
    );
    exprAt(w, wt, 'when', 'expr', { ...base, where: `${where}.when`, context: 'trigger' });
    actionExprSites(w, wt.actions, where, base);
  }
}

function slideExprSites(w: ExprWalk, slide: Slide): void {
  objectExprSites(w, slide.objects, '', {});
  exprAt(w, slide, 'showWhen', 'expr', { where: 'slide.showWhen', context: 'trigger' });
  exprAt(w, slide.advance, 'when', 'expr', { where: 'advance.when', context: 'trigger' });
  actionExprSites(w, slide.advance.tapActions, 'advance.tap', {});
  actionExprSites(w, slide.onEnter, 'slide.onEnter', {});
  actionExprSites(w, slide.onExit, 'slide.onExit', {});
  for (const [name, list] of Object.entries(slide.input ?? {})) actionExprSites(w, list, `slide.input.${name}`, {});
  for (const holder of [slide.module, slide.challenge]) {
    if (!holder) continue;
    const where = holder === slide.module ? 'module' : 'challenge';
    actionExprSites(w, holder.onWin, `${where}.onWin`, {});
    actionExprSites(w, holder.onLose, `${where}.onLose`, {});
    if ('onSkip' in holder) actionExprSites(w, holder.onSkip, `${where}.onSkip`, {});
    for (const [name, list] of Object.entries(holder.outcomes ?? {}))
      actionExprSites(w, list, `${where}.outcomes.${name}`, {});
  }
  for (const [id, ov] of Object.entries(slide.overrides ?? {}))
    for (const r of ov.text?.paragraphs.flatMap((p) => p.runs) ?? []) {
      actionExprSites(w, r.link?.click, 'override.run.link.click', { objectId: id });
      actionExprSites(w, r.link?.hover, 'override.run.link.hover', { objectId: id });
    }
  logicExprSites(w, slide, 'slide', {});
}

function projectExprSites(w: ExprWalk, project: Project): void {
  for (const v of project.variables) {
    exprAt(w, v, 'name', 'varName', { where: 'variable.name', context: 'game', access: 'definition' });
    (v.aliases ?? []).forEach((_, i, aliases) =>
      exprAt(w, aliases, i, 'varName', { where: 'variable.aliases', context: 'game', access: 'alias' }),
    );
  }
  for (const ch of project.chapters) {
    const base = { chapterId: ch.id };
    exprAt(w, ch, 'unlockWhen', 'expr', { ...base, where: 'chapter.unlockWhen', context: 'profile' });
    logicExprSites(w, ch, 'chapter', base);
    for (const sec of ch.sections)
      for (const id of Object.keys(sec.conditional ?? {}))
        exprAt(w, sec.conditional as object, id, 'expr', {
          ...base,
          slideId: id,
          where: 'section.conditional',
          context: 'trigger',
          copy: true,
        });
  }
  for (const l of project.layouts ?? []) objectExprSites(w, l.objects ?? [], 'layout.', { layoutId: l.id });
  for (const f of project.saveFixups ?? [])
    for (const op of f.ops)
      exprAt(w, op, 'variable', 'varName', { where: 'saveFixups.variable', context: 'game', access: 'write' });
}

function isProject(x: Project | Slide): x is Project {
  return Array.isArray((x as Project).chapters);
}

/**
 * Visita TODO `ExprSource`/`TemplateString`/`VariableName` de um slide ou do `project.json` (só
 * leitura, sem cópia — serve para documentos congelados). É a lista ÚNICA de "onde há expressão":
 * usos/renomear/excluir variável (editor), regras `logic.*` (verificador), alvos do mundo
 * (`collectWorldTargets`) e a guarda da F6 (`slideTime()`) usam esta função — ninguém mantém lista à mão.
 *
 * - Slide: objetos (inclusive filhos de grupo) — `visibleWhen`, `enabledWhen`, `imageExpr`, controles
 *   (`textInput.variable`, rótulo, barra) e ações (clique, hover, links de trecho, Campo de Texto) —,
 *   `showWhen`, `advance.when`, ações do avanço/entrada/saída/teclas/módulo/desafio, links do texto
 *   sobrescrito (F5) e as regras/temporizadores (F6).
 * - Projeto (só o que mora no `project.json`; os slides, um por um): variáveis (`definition`/`alias`),
 *   `unlockWhen` (`profile`), Regras do Capítulo, as CÓPIAS `Section.conditional` (`copy`), objetos dos
 *   layouts (prefixo `layout.`) e as correções de save.
 * - Fora: fórmulas de animação (contexto `anim`, não citam o jogo).
 */
export function forEachExprSite(target: Project | Slide, fn: ExprSiteVisitor): void {
  const w: ExprWalk = { visit: fn, write: false, changed: 0 };
  if (isProject(target)) projectExprSites(w, target);
  else slideExprSites(w, target);
}

/**
 * Como `forEachExprSite`, mas TROCA no lugar o valor quando o visitante devolve um texto diferente
 * (renomear variável). MUTA o alvo: use num rascunho do immer ou numa cópia. Devolve quantos lugares
 * mudaram (0 = nada foi escrito).
 */
export function rewriteExprSites(target: Project | Slide, fn: ExprSiteVisitor): number {
  const w: ExprWalk = { visit: fn, write: true, changed: 0 };
  if (isProject(target)) projectExprSites(w, target);
  else slideExprSites(w, target);
  return w.changed;
}

/**
 * Funções de `names` que a expressão/modelo chama (vazio = nenhuma; inválida = vazio — o validador
 * acusa). Barato quando nenhum nome aparece no texto (sem análise).
 */
export function exprCalls(source: string, kind: 'expr' | 'template', names: readonly string[]): string[] {
  if (!names.some((n) => source.includes(n))) return [];
  const found = new Set<string>();
  const scan = (src: string): void => {
    const r = tryParseExpr(src);
    if (r.ok) for (const f of calledFunctions(r.ast)) if (names.includes(f)) found.add(f);
  };
  if (kind === 'expr') scan(source);
  else
    try {
      for (const part of parseTemplate(source)) if ('source' in part) scan(part.source);
    } catch {
      // modelo inválido: o validador já acusa
    }
  return [...found];
}

// ---------------------------------------------------------------------------
// Referências a IDs (duplicar/colar no editor, redirecionar, verificar)
// ---------------------------------------------------------------------------

export type IdRefKind = 'slide' | 'object';

/** Uma ocorrência de ID num slide. */
export interface IdReference {
  kind: IdRefKind;
  id: string;
  /** Onde está (ex. `slide.id`, `object.id`, `action.goto`, `timeline.target`, `touch.startZone`). */
  where: string;
  /** `true` = a DEFINIÇÃO (o próprio ID do slide/objeto); `false` = uma referência. */
  definition: boolean;
  /** F6: capítulo dono da referência de PROJETO (`forEachProjectReference`: início, pausa, HUD, regras). */
  chapter?: ChapterId;
}

/** Visitante que pode trocar o ID (devolve o novo) ou deixar (undefined). */
type IdVisitor = (
  kind: IdRefKind,
  id: string,
  where: string,
  definition: boolean,
  chapter?: ChapterId,
) => string | undefined;

/**
 * ID trocado pelo visitante, ou `undefined` quando fica igual. O percurso só ESCREVE quando há
 * troca: o mesmo percurso serve de leitura sobre objetos congelados (`forEachReference`, sem
 * cópia) e de troca sobre uma cópia (`remapIds`).
 */
function swapped(visit: IdVisitor, kind: IdRefKind, id: string, where: string, definition = false): string | undefined {
  const v = visit(kind, id, where, definition);
  return v !== undefined && v !== id ? v : undefined;
}

/** Lista com IDs trocados, ou a MESMA lista (mesma referência) quando nada mudou. */
function swappedList<T>(list: T[], each: (item: T) => T | undefined): T[] {
  let out: T[] | null = null;
  list.forEach((item, i) => {
    const v = each(item);
    if (v === undefined) return;
    out ??= [...list];
    out[i] = v;
  });
  return out ?? list;
}

function visitActionIds(list: Action[] | undefined, where: string, visit: IdVisitor): void {
  if (!list) return;
  for (const a of list) {
    const w = `${where}>${a.do}`;
    switch (a.do) {
      case 'goto':
      case 'call': {
        const v = swapped(visit, 'slide', a.slide, w);
        if (v !== undefined) a.slide = v;
        break;
      }
      case 'randomGoto': {
        const v = swappedList(a.slides, (s) => swapped(visit, 'slide', s, w));
        if (v !== a.slides) a.slides = v;
        break;
      }
      case 'gameOver':
        if (a.slide) {
          const v = swapped(visit, 'slide', a.slide, w);
          if (v !== undefined) a.slide = v;
        }
        break;
      case 'startModule':
      case 'challenge':
        if (a.checkpoint) {
          const v = swapped(visit, 'slide', a.checkpoint, w);
          if (v !== undefined) a.checkpoint = v;
        }
        break;
      // F8 (F8.09): o slide onde a revisita começa
      case 'startChapter':
        if (a.at !== undefined) {
          const v = swapped(visit, 'slide', a.at, w);
          if (v !== undefined) a.at = v;
        }
        break;
      case 'show':
      case 'hide': {
        const v = swappedList(a.targets, (t) => (typeof t === 'string' ? swapped(visit, 'object', t, w) : undefined));
        if (v !== a.targets) a.targets = v;
        break;
      }
      case 'setText':
      case 'setImage':
      case 'setPos':
        if (typeof a.target === 'string') {
          const v = swapped(visit, 'object', a.target, w);
          if (v !== undefined) a.target = v;
        }
        break;
      case 'media': {
        const v = swapped(visit, 'object', a.target, w);
        if (v !== undefined) a.target = v;
        break;
      }
      default:
        break;
    }
    for (const child of childActionLists(a)) visitActionIds(child, w, visit);
  }
}

function visitObjectIds(objects: SceneObject[], visit: IdVisitor): void {
  for (const o of objects) {
    const id = swapped(visit, 'object', o.id, 'object.id', true);
    if (id !== undefined) o.id = id;
    visitActionIds(o.on?.click, 'object.click', visit);
    visitActionIds(o.on?.hover, 'object.hover', visit);
    for (const r of runsOf(o)) {
      visitActionIds(r.link?.click, 'run.link.click', visit);
      visitActionIds(r.link?.hover, 'run.link.hover', visit);
    }
    if (o.kind === 'control' && o.control.type === 'textInput')
      visitActionIds(o.control.onSubmit, 'control.submit', visit);
    if (o.kind === 'group') visitObjectIds(o.children, visit);
  }
}

/** Registro com as CHAVES trocadas, ou o MESMO registro quando nada mudou. */
function remapKeys<T>(rec: Record<string, T>, kind: IdRefKind, where: string, visit: IdVisitor): Record<string, T> {
  let changed = false;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(rec)) {
    const nk = swapped(visit, kind, k, where);
    if (nk !== undefined) changed = true;
    out[nk ?? k] = v;
  }
  return changed ? out : rec;
}

function visitSlideIds(slide: Slide, visit: IdVisitor): void {
  const sid = swapped(visit, 'slide', slide.id, 'slide.id', true);
  if (sid !== undefined) slide.id = sid;
  visitObjectIds(slide.objects, visit);
  const tl = slide.timeline;
  if (tl) {
    const effects = [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)].flatMap((g) => g.effects);
    for (const e of effects) {
      const t = swapped(visit, 'object', e.target.object, 'timeline.target');
      if (t !== undefined) e.target.object = t;
      for (const b of e.behaviors)
        if (b.target) {
          const bt = swapped(visit, 'object', b.target.object, 'timeline.behaviorTarget');
          if (bt !== undefined) b.target.object = bt;
        }
    }
    for (const q of tl.interactive ?? []) {
      const t = swapped(visit, 'object', q.trigger, 'timeline.trigger');
      if (t !== undefined) q.trigger = t;
    }
    if (tl.build) {
      const b = remapKeys(tl.build, 'object', 'timeline.build', visit);
      if (b !== tl.build) tl.build = b;
    }
  }
  visitActionIds(slide.advance.tapActions, 'advance.tap', visit);
  visitActionIds(slide.onEnter, 'slide.onEnter', visit);
  visitActionIds(slide.onExit, 'slide.onExit', visit);
  for (const [name, list] of Object.entries(slide.input ?? {})) visitActionIds(list, `slide.input.${name}`, visit);
  for (const holder of [slide.module, slide.challenge]) {
    if (!holder) continue;
    const where = holder === slide.module ? 'module' : 'challenge';
    visitActionIds(holder.onWin, `${where}.onWin`, visit);
    visitActionIds(holder.onLose, `${where}.onLose`, visit);
    if ('onSkip' in holder) visitActionIds(holder.onSkip, `${where}.onSkip`, visit);
    for (const [name, list] of Object.entries(holder.outcomes ?? {}))
      visitActionIds(list, `${where}.outcomes.${name}`, visit);
    if (holder.checkpoint) {
      const v = swapped(visit, 'slide', holder.checkpoint, `${where}.checkpoint`);
      if (v !== undefined) holder.checkpoint = v;
    }
  }
  if (slide.choices) {
    const items = swappedList(slide.choices.items, (i) => swapped(visit, 'object', i, 'choices.items'));
    if (items !== slide.choices.items) slide.choices.items = items;
  }
  const zone = slide.touch?.startZone;
  if (slide.touch && zone !== undefined) {
    if (typeof zone === 'string') {
      const v = swapped(visit, 'object', zone, 'touch.startZone');
      if (v !== undefined) slide.touch.startZone = v;
    } else if (Array.isArray(zone)) {
      const v = swappedList(zone, (z) => swapped(visit, 'object', z, 'touch.startZone'));
      if (v !== zone) slide.touch.startZone = v;
    }
  }
  if (slide.inherits) {
    const v = swapped(visit, 'slide', slide.inherits.from, 'inherits.from');
    if (v !== undefined) slide.inherits.from = v;
  }
  if (slide.overrides) {
    const o = remapKeys(slide.overrides, 'object', 'overrides', visit);
    if (o !== slide.overrides) slide.overrides = o;
  }
  if (slide.removed) {
    const r = swappedList(slide.removed, (x) => swapped(visit, 'object', x, 'removed'));
    if (r !== slide.removed) slide.removed = r;
  }
  // F5: ações nos links de trecho do texto sobrescrito (a chave já foi visitada acima)
  for (const ov of Object.values(slide.overrides ?? {}))
    for (const r of ov.text?.paragraphs.flatMap((p) => p.runs) ?? []) {
      visitActionIds(r.link?.click, 'override.run.link.click', visit);
      visitActionIds(r.link?.hover, 'override.run.link.hover', visit);
    }
  if (slide.line?.anchor !== undefined) {
    const v = swapped(visit, 'object', slide.line.anchor, 'line.anchor');
    if (v !== undefined) slide.line.anchor = v;
  }
  // F6: ações dos temporizadores e das regras do slide
  for (const t of slide.timers ?? []) visitActionIds(t.actions, `slide.timer:${t.id}`, visit);
  for (const w of slide.watches ?? []) visitActionIds(w.actions, `slide.watch:${w.id}`, visit);
}

/**
 * Visita TODOS os IDs de slide e de objeto de um slide — definições e referências (ações,
 * timeline, gatilhos, `build`, escolhas, zona de toque, campos da F5). É a lista única de
 * "onde há ID": duplicar (Ctrl+D), colar, redirecionar e verificar usam esta função.
 * SÓ LEITURA e SEM cópia: o percurso só escreve quando o visitante troca um ID (aqui nunca
 * troca), então serve para slides congelados (editor). Pedido 14 do editor: a cópia era ~75 % do
 * índice de referências frio do SUB.
 */
export function forEachReference(slide: Slide, fn: (ref: IdReference) => void): void {
  visitSlideIds(slide, (kind, id, where, definition) => {
    fn({ kind, id, where, definition });
    return undefined;
  });
}

/** Mapa de troca de IDs (o que não estiver no mapa fica igual). */
export interface IdRemap {
  slides?: ReadonlyMap<string, string>;
  objects?: ReadonlyMap<string, string>;
}

/**
 * Cópia do slide com IDs trocados (definições E referências) — ex. Ctrl+D no editor:
 * ULIDs novos para o slide e seus objetos + referências internas acompanhando. Referências a
 * IDs fora do mapa (outros slides) ficam iguais. Não muta a entrada.
 */
export function remapIds(slide: Slide, map: IdRemap): Slide {
  const copy = cloneJson(slide);
  visitSlideIds(copy, (kind, id) => (kind === 'slide' ? map.slides : map.objects)?.get(id));
  return copy;
}

/**
 * Como `remapIds`, mas só troca as ocorrências cujo LUGAR (`IdReference.where`) passa no filtro
 * (definições inclusive: `object.id`/`slide.id`). Ex.: desvincular troca as referências LOCAIS
 * (timeline, escolhas, zona) e deixa as de mundo no ID original (F5, `unlinkSlide`).
 */
export function remapIdsWhere(slide: Slide, map: IdRemap, accept: (where: string) => boolean): Slide {
  const copy = cloneJson(slide);
  visitSlideIds(copy, (kind, id, where) =>
    accept(where) ? (kind === 'slide' ? map.slides : map.objects)?.get(id) : undefined,
  );
  return copy;
}

function visitLayoutIds(layout: LayoutDef, visit: IdVisitor): void {
  if (layout.objects) visitObjectIds(layout.objects, visit);
  for (const slot of layout.slots ?? []) {
    const v = swapped(visit, 'object', slot.object, `layout.slot.${slot.role}`);
    if (v !== undefined) slot.object = v;
  }
  // W9 (pedido 1 da V05): a entrada da caixa também cita um objeto do topo — Duplicar layout
  // (`remapLayoutIds`) deixava a entrada da cópia apontando para o objeto do ORIGINAL.
  for (const entrance of layout.entrances ?? []) {
    const v = swapped(visit, 'object', entrance.object, 'layout.entrance');
    if (v !== undefined) entrance.object = v;
  }
}

/**
 * Visita os IDs de objeto de um layout de jogo (F5): definições (os objetos), as referências das
 * ações deles e as vagas (`slots`). Só leitura, sem cópia (como `forEachReference`).
 */
export function forEachLayoutReference(layout: LayoutDef, fn: (ref: IdReference) => void): void {
  visitLayoutIds(layout, (kind, id, where, definition) => {
    fn({ kind, id, where, definition });
    return undefined;
  });
}

/**
 * Cópia do layout com IDs trocados (Duplicar layout no Slide Mestre): objetos, ações e vagas
 * acompanham. O `id` do layout NÃO muda aqui (é do chamador). Não muta a entrada.
 */
export function remapLayoutIds(layout: LayoutDef, map: IdRemap): LayoutDef {
  const copy = cloneJson(layout);
  visitLayoutIds(copy, (kind, id) => (kind === 'slide' ? map.slides : map.objects)?.get(id));
  return copy;
}

// ---------------------------------------------------------------------------
// F6 — referências de PROJETO (FORMATO §5.9.10): o que mora no project.json e cita slide/objeto
// ---------------------------------------------------------------------------

function visitProjectIds(project: Project, visit: IdVisitor): void {
  const s = swapped(visit, 'slide', project.start, 'project.start');
  if (s !== undefined) project.start = s;
  // F8 (F8.04): o título desenhado
  if (project.titleSlide !== undefined) {
    const v = swapped(visit, 'slide', project.titleSlide, 'project.titleSlide');
    if (v !== undefined) project.titleSlide = v;
  }
  if (project.cover?.slide !== undefined) {
    const v = swapped(visit, 'slide', project.cover.slide, 'project.cover.slide');
    if (v !== undefined) project.cover.slide = v;
  }
  for (const ch of project.chapters) {
    const inChapter: IdVisitor = (kind, id, where, definition) => visit(kind, id, where, definition, ch.id);
    const start = swapped(inChapter, 'slide', ch.start, 'chapter.start');
    if (start !== undefined) ch.start = start;
    if (ch.pauseSlide !== undefined) {
      const v = swapped(inChapter, 'slide', ch.pauseSlide, 'chapter.pauseSlide');
      if (v !== undefined) ch.pauseSlide = v;
    }
    if (ch.hud) {
      const v = swapped(inChapter, 'slide', ch.hud.slide, 'chapter.hud');
      if (v !== undefined) ch.hud.slide = v;
    }
    for (const w of ch.watches ?? []) visitActionIds(w.actions, `chapter.watch:${w.id}`, inChapter);
  }
  const rs = project.redirects?.slides;
  if (rs)
    for (const [from, to] of Object.entries(rs)) {
      const v = swapped(visit, 'slide', to, 'redirects.slides');
      if (v !== undefined) rs[from] = v;
    }
  const ro = project.redirects?.objects;
  if (ro)
    for (const [from, to] of Object.entries(ro)) {
      const v = swapped(visit, 'object', to, 'redirects.objects');
      if (v !== undefined) ro[from] = v;
    }
}

/**
 * Visita as REFERÊNCIAS a slide/objeto que moram no `project.json` (o `forEachReference(slide)` não
 * as vê): `start`, `cover.slide`, `titleSlide` (F8), por capítulo `start`, `pauseSlide`, `hud.slide` e as ações das
 * Regras do Capítulo (`chapter.watch:<id>>…`, com `IdReference.chapter`), e os DESTINOS de
 * `redirects` (as chaves são IDs mortos, não referências). Só leitura, sem cópia.
 *
 * Fora (de propósito): a PERTENÇA dos slides às seções (`Section.slides` e as cópias `hidden`/
 * `conditional` — comandos estruturais + `syncSectionCopies`); `onEnd` (não é ID: o `loop` volta ao
 * `start`, já visitado); os objetos dos layouts (`forEachLayoutReference`).
 */
export function forEachProjectReference(project: Project, fn: (ref: IdReference) => void): void {
  visitProjectIds(project, (kind, id, where, definition, chapter) => {
    fn(chapter !== undefined ? { kind, id, where, definition, chapter } : { kind, id, where, definition });
    return undefined;
  });
}

/**
 * Cópia do projeto com as referências de `forEachProjectReference` trocadas pelo mapa (o que não está no
 * mapa fica igual). Ex.: excluir um slide redirecionando os links para outro (o editor também troca nos
 * slides com `remapIds` e, para o HUD/pausa, LIMPA o campo em vez de redirecionar). Não muta a entrada.
 */
export function remapProjectIds(project: Project, map: IdRemap): Project {
  const copy = cloneJson(project);
  visitProjectIds(copy, (kind, id) => (kind === 'slide' ? map.slides : map.objects)?.get(id));
  return copy;
}

/** O capítulo tem uma Regra do Capítulo com `setImage {assetExpr}` (troca imagem por expressão)? */
function chapterSetsImageByExpr(chapter: Chapter): boolean {
  let dynamic = false;
  forEachChapterAction(chapter, (a) => {
    if (a.do === 'setImage' && a.assetExpr !== undefined) dynamic = true;
  });
  return dynamic;
}

/**
 * F6 — imagens que podem aparecer num slide por expressão (FORMATO §5.9.5): a MESMA norma do
 * `setImage {assetExpr}` que o build já aplica (`assets/src/plan.ts`): se o slide tem um `setImage`
 * com `assetExpr` ou um objeto imagem com `imageExpr`, ou se o CAPÍTULO dele (o que lista o slide numa
 * seção) tem uma Regra do Capítulo com `setImage {assetExpr}` — as regras do capítulo valem em TODO slide
 * dele —, qualquer imagem (`kind: 'image'`) do projeto pode aparecer; senão, nenhuma. Use no slide
 * RESOLVIDO (os objetos do layout entram) e junto de `collectAssetIds` (que não muda): o "Baixar
 * capítulo" baixa as duas listas. Inclui as alternativas SVG (`ImageRef.svg`), que o build não publica —
 * quem baixa ignora o que o manifesto não tem. `chapters` é OBRIGATÓRIO de propósito: sem ele, as regras
 * do capítulo ficariam de fora caladas.
 */
export function collectDynamicAssetIds(slide: Slide, project: Pick<Project, 'assets' | 'chapters'>): Set<AssetId> {
  let dynamic = false;
  forEachAction(slide, (a) => {
    if (a.do === 'setImage' && a.assetExpr !== undefined) dynamic = true;
  });
  if (!dynamic)
    forEachObject(slide.objects, (o) => {
      if (o.kind === 'image' && o.imageExpr !== undefined) dynamic = true;
    });
  // Regras do Capítulo: só procura a pertença quando o capítulo troca imagem por expressão (o caso comum,
  // sem regras, não varre as seções).
  if (!dynamic)
    dynamic = project.chapters.some(
      (ch) => chapterSetsImageByExpr(ch) && ch.sections.some((sec) => sec.slides.includes(slide.id)),
    );
  const out = new Set<AssetId>();
  if (!dynamic) return out;
  for (const [id, entry] of Object.entries(project.assets)) if (entry.kind === 'image') out.add(id);
  return out;
}

/** Cópia profunda de JSON puro (sem `structuredClone`, que não existe na lib ES pura). */
function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
