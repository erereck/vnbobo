/**
 * Regras da LÓGICA e dos SCRIPTS (F6 — L03; F6_DESENHO §D4.2; FORMATO §5.9). Percursos SÓ pelos helpers
 * do formato: as expressões pelo índice do `forEachExprSite` (`exprs.ts`), as ações por `forEachAction` /
 * `forEachChapterAction`, as listas por `collectActionLists` (o mesmo do grafo).
 *
 * | Código | Severidade | Quando |
 * |---|---|---|
 * | `logic.varUndeclared` | erro | expressão/modelo cita variável não declarada (os NOMES de `setVar`/itens/`prompt`/Campo de Texto/`Watch.vars` são da integridade) |
 * | `logic.varNeverWritten` | info | variável lida e nunca escrita |
 * | `logic.varNeverRead` | info | variável escrita e nunca lida |
 * | `logic.conditionConstant` | aviso | condição que só depende de literais e de variáveis nunca escritas |
 * | `logic.watchSelfTrigger` | aviso | regra (com `vars`) que escreve sem condição uma variável que observa, sem `when` que a desligue |
 * | `logic.hudCoversUi` | aviso | objeto do HUD com toque sobre um alvo de toque de um slide do capítulo — pela regra do player: num slide comum, qualquer clique que o toque alcança; num "tocar em qualquer lugar", só `ui` — escolha, Campo de Texto (ou um objeto de minigame com `hud: 'show'`) |
 * | `logic.hudIgnoredField` | info | slide do HUD com avanço/módulo/desafio/escolhas/temporizadores/regras |
 * | `logic.hudOnEnterWrites` | erro | "Ao Entrar" do HUD com `setVar`/`giveItem`/`removeItem`/`prompt`/`save`/`load`/`checkpoint`/`setFlag`/`completeChapter`/navegação |
 * | `logic.itemUnknown` | aviso | item literal que não é chave da `itemTable` (com `VerifyOptions.tables`) |
 * | `logic.linkIntoConditional` | info | `goto`/`call`/`randomGoto` para um slide com `showWhen` (salvo se o link está sob a MESMA condição) |
 * | `logic.imageExprAssets` | aviso | `imageExpr` sem lista conhecida de imagens |
 * | `logic.meterRange` | aviso | barra com `max ≤ min` constantes |
 * | `logic.tableType` | aviso | célula fora do tipo da coluna (com `VerifyOptions.tables`; as REFERÊNCIAS das colunas `slide`/`asset`/`track` são da integridade — FORMATO §5.9.7) |
 * | `script.opaque` | info | módulo/função de script usado: um achado por módulo, no 1º slide (os outros em `alsoIn`) |
 * | `script.varUndeclared` | aviso | W17 (codigo-06): nome LITERAL de `ctx.vars.set` (`VerifyOptions.scriptVars.writes`) fora de `project.variables` — o save não o leva |
 *
 * Variáveis de MÓDULOS (`module-vars.ts`, os padrões das configs): uma variável citada por um módulo da
 * engine é estado DELE — conta como lida E escrita para as três regras de variável (o critério da L03:
 * `Vida`, `maze_*` do SUB não são acusadas). Scripts: `VerifyOptions.scriptVars` (`'any'` desliga as três
 * para as variáveis; é o padrão quando há módulo de script e ninguém informou).
 */
import {
  BUILTIN_FUNCTIONS,
  calledFunctions,
  childActionLists,
  evaluateAst,
  forEachAction,
  forEachChapterAction,
  forEachObject,
  freeIdentifiers,
  isNavigationAction,
  isTruthy,
  tableRows,
  tryParseExpr,
  worldBounds,
  type Action,
  type ActionSite,
  type ExprAst,
  type ExprValue,
  type JsonValue,
  type ObjectId,
  type Rect,
  type SceneObject,
  type Slide,
  type SlideId,
  type TableId,
  type VariableDef,
} from '@vnbobo/format';
import { collectActionLists, interactionReachable, interactiveTriggers, type ActionList } from './actions.ts';
import { VERIFY_CONFIG, VERIFY_CODES } from './config.ts';
import { isConditionSite, messageWhere, type ExprIndex, type IndexedSite } from './exprs.ts';
import { showsHud, type ProjectModel } from './model.ts';
import { builtinName, moduleVars } from './module-vars.ts';
import type { ScriptVars, VerifyCode, VerifyIssue } from './types.ts';

export interface LogicOptions {
  scriptVars?: ScriptVars;
  tables?: Readonly<Record<TableId, JsonValue>>;
}

interface At {
  slideId?: SlideId | undefined;
  objectId?: ObjectId | undefined;
  path?: string | undefined;
  alsoIn?: SlideId[] | undefined;
}

function issue(code: VerifyCode, message: string, at: At = {}): VerifyIssue {
  return {
    code,
    severity: VERIFY_CODES[code].severity,
    message,
    ...(at.slideId !== undefined ? { slideId: at.slideId } : {}),
    ...(at.objectId !== undefined ? { objectId: at.objectId } : {}),
    ...(at.path !== undefined ? { path: at.path } : {}),
    ...(at.alsoIn?.length ? { alsoIn: at.alsoIn } : {}),
  };
}

function listText(items: readonly string[]): string {
  const max = VERIFY_CONFIG.maxListedInMessage;
  return items.length <= max ? items.join(', ') : `${items.slice(0, max).join(', ')} e mais ${items.length - max}`;
}

/** Texto curto de uma expressão nas mensagens (uma linha, até 80 caracteres). */
function quote(src: string): string {
  const one = src.replace(/\s+/g, ' ').trim();
  return one.length > 80 ? `${one.slice(0, 77)}…` : one;
}

/** Normalização para comparar duas condições (sem espaços). */
function sameCondition(a: string, b: string): boolean {
  return a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
}

/**
 * Capítulo dono de uma expressão FORA dos slides (Regra do Capítulo…): ` do capítulo <id> «<título>»` — o
 * achado não tem slide para o painel abrir, então o texto cita o capítulo pelo nome. Vazio nos slides.
 */
function chapterNote(model: ProjectModel, s: IndexedSite): string {
  if (s.slideId !== undefined || s.site.chapterId === undefined) return '';
  const title = model.chapters.get(s.site.chapterId)?.title.replace(/[«»]/g, '').trim();
  return ` do capítulo ${s.site.chapterId}${title ? ` «${title}»` : ''}`;
}

function placeText(s: IndexedSite): string {
  return `${messageWhere(s.site.where)}${s.slideId !== undefined ? ` em ${s.slideId}` : s.site.chapterId !== undefined ? ` do capítulo ${s.site.chapterId}` : ''}`;
}

/** `JsonValue` → valor de expressão (objetos não existem nas expressões: `undefined`). */
function exprValue(v: JsonValue): ExprValue | undefined {
  if (v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) {
    const out: ExprValue[] = [];
    for (const x of v) {
      const e = exprValue(x);
      if (e === undefined) return undefined;
      out.push(e);
    }
    return out;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------
// Variáveis: quem lê, quem escreve
// ---------------------------------------------------------------------------------------------------

interface Uses {
  /** Variável → lugares (texto) que a leem. */
  reads: Map<string, string[]>;
  /** Variável → lugares que a escrevem. */
  writes: Map<string, string[]>;
  /** Variáveis citadas pelos módulos da engine (estado do módulo: lida E escrita para as regras). */
  modules: Set<string>;
  /** Há módulo de script declarado (opaco). */
  scripts: boolean;
}

function addUse(map: Map<string, string[]>, name: string, where: string): void {
  const l = map.get(name);
  if (l) l.push(where);
  else map.set(name, [where]);
}

function collectUses(model: ProjectModel, exprs: ExprIndex): Uses {
  const uses: Uses = { reads: new Map(), writes: new Map(), modules: new Set(), scripts: false };
  for (const s of exprs.sites) {
    if (s.site.copy || s.site.context === 'profile') continue;
    if (s.kind === 'varName') {
      if (s.site.access === 'write') addUse(uses.writes, s.source, placeText(s));
      else if (s.site.access === 'read') addUse(uses.reads, s.source, placeText(s));
      continue;
    }
    for (const ast of s.asts) for (const id of freeIdentifiers(ast)) addUse(uses.reads, id, placeText(s));
  }
  for (const decl of model.project.modules ?? []) {
    const mv = moduleVars(decl);
    if (mv === null) {
      uses.scripts = true;
      continue;
    }
    for (const v of mv.reads) {
      addUse(uses.reads, v, `módulo ${decl.id}`);
      uses.modules.add(v);
    }
    for (const v of mv.writes) {
      addUse(uses.writes, v, `módulo ${decl.id}`);
      uses.modules.add(v);
    }
  }
  return uses;
}

/** O que os scripts leem/escrevem: o informado, ou `'any'` quando há script e ninguém informou. */
function effectiveScriptVars(uses: Uses, opt: ScriptVars | undefined): ScriptVars | null {
  if (opt !== undefined) return opt;
  return uses.scripts ? 'any' : null;
}

function variableRules(
  model: ProjectModel,
  exprs: ExprIndex,
  uses: Uses,
  scriptVars: ScriptVars | null,
): { issues: VerifyIssue[]; neverWritten: (name: string) => boolean } {
  const issues: VerifyIssue[] = [];
  const declared = new Map<string, { def: VariableDef; index: number }>();
  model.project.variables.forEach((def, index) => declared.set(def.name, { def, index }));

  // --- logic.varUndeclared: identificadores das expressões e modelos (os NOMES são da integridade) ---
  for (const s of exprs.sites) {
    if (s.kind === 'varName' || s.site.copy || s.site.context === 'profile') continue;
    const missing = new Set<string>();
    for (const ast of s.asts) for (const id of freeIdentifiers(ast)) if (!declared.has(id)) missing.add(id);
    for (const name of missing)
      issues.push(
        issue(
          'logic.varUndeclared',
          `variável não declarada "${name}" em ${messageWhere(s.site.where)}${chapterNote(model, s)}: "${quote(s.source)}"`,
          { slideId: s.slideId, objectId: s.site.objectId },
        ),
      );
  }

  const scriptReads = new Set(scriptVars !== null && scriptVars !== 'any' ? scriptVars.reads : []);
  const scriptWrites = new Set(scriptVars !== null && scriptVars !== 'any' ? scriptVars.writes : []);
  const anyScript = scriptVars === 'any';

  // --- W17 (codigo-06): script que GRAVA variável não declarada — o runtime aceita, mas o save não a leva ---
  for (const name of [...scriptWrites].sort())
    if (!declared.has(name))
      issues.push(
        issue(
          'script.varUndeclared',
          `variável "${name}" gravada por script (vars.set) não está declarada: vale na partida, mas some ao carregar um save`,
        ),
      );
  const written = (name: string): boolean =>
    anyScript || uses.modules.has(name) || uses.writes.has(name) || scriptWrites.has(name);
  const read = (name: string): boolean =>
    anyScript || uses.modules.has(name) || uses.reads.has(name) || scriptReads.has(name);

  if (!anyScript)
    for (const [name, { def, index }] of declared) {
      const path = `project.json#$.variables[${index}]`;
      const r = uses.reads.get(name);
      if (r && !written(name))
        issues.push(
          issue(
            'logic.varNeverWritten',
            `variável "${name}" é lida (${r.length} lugar(es), ex. ${listText([...new Set(r)])}) mas nada a escreve: vale sempre o valor inicial (${JSON.stringify(def.initial)})`,
            { path },
          ),
        );
      const w = uses.writes.get(name);
      if (w && !read(name))
        issues.push(
          issue(
            'logic.varNeverRead',
            `variável "${name}" é escrita (${w.length} lugar(es), ex. ${listText([...new Set(w)])}) mas nada a lê (condição, rótulo, barra, regra)`,
            { path },
          ),
        );
    }
  return { issues, neverWritten: (name) => declared.has(name) && !written(name) };
}

// ---------------------------------------------------------------------------------------------------
// Condições constantes
// ---------------------------------------------------------------------------------------------------

const PURE_FUNCTIONS = new Set(Object.keys(BUILTIN_FUNCTIONS).filter((f) => f !== 'rand'));

function conditionConsequence(where: string, value: boolean): string {
  if (where === 'slide.showWhen') return value ? '' : ' — o slide nunca aparece na sequência';
  if (where === 'advance.when') return value ? '' : ' — o slide nunca deixa avançar';
  if (where === 'object.visibleWhen') return value ? '' : ' — o objeto nunca aparece';
  if (where === 'object.enabledWhen') return value ? '' : ' — o objeto nunca recebe o toque';
  if (/^(slide|chapter)\.watch:[^>]*\.when$/.test(where)) return ' — a regra nunca dispara';
  return value ? '' : ' — o que depende dela nunca roda';
}

function constantConditions(
  model: ProjectModel,
  exprs: ExprIndex,
  neverWritten: (name: string) => boolean,
): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const initial = new Map(model.project.variables.map((v) => [v.name, exprValue(v.initial)] as const));
  for (const s of exprs.sites) {
    if (s.kind !== 'expr' || s.site.copy || s.site.context === 'profile' || !isConditionSite(s.site.where)) continue;
    const ast = s.asts[0];
    if (!ast) continue;
    if (calledFunctions(ast).some((f) => !PURE_FUNCTIONS.has(f))) continue;
    const ids = freeIdentifiers(ast);
    if (ids.some((id) => !neverWritten(id) || initial.get(id) === undefined)) continue;
    let value: boolean;
    try {
      value = isTruthy(evaluateAst(ast, { get: (name) => initial.get(name) }));
    } catch {
      continue; // erro de tipo etc.: o runtime registra e ignora — não é "constante"
    }
    const why = ids.length
      ? `só depende de ${ids.map((i) => `"${i}"`).join(', ')}, que nada escreve`
      : 'só tem valores fixos';
    issues.push(
      issue(
        'logic.conditionConstant',
        `condição "${quote(s.source)}" (${messageWhere(s.site.where)})${chapterNote(model, s)} é sempre ${value ? 'verdadeira' : 'falsa'}: ${why}${conditionConsequence(s.site.where, value)}`,
        { slideId: s.slideId, objectId: s.site.objectId },
      ),
    );
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------------
// Regras que se disparam sozinhas
// ---------------------------------------------------------------------------------------------------

/** Escrita que MUDA o valor a cada vez (soma, ou atribuição de algo que não é literal). */
function changingWrite(a: Action): string | null {
  if (a.do !== 'setVar' || a.when !== undefined) return null;
  if (a.op === 'add') return a.name;
  const r = tryParseExpr(a.value);
  if (!r.ok) return null;
  const literal = r.ast.k === 'num' || r.ast.k === 'str' || r.ast.k === 'bool' || r.ast.k === 'null';
  return literal ? null : a.name;
}

function selfTriggers(model: ProjectModel): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const check = (w: { id: string; vars?: string[]; when?: string; actions: Action[] }, at: At, owner: string): void => {
    if (!w.vars?.length) return; // só "Quando… ficar verdadeira" (subida) não se redispara sozinha
    const guard = new Set<string>();
    if (w.when !== undefined) {
      const r = tryParseExpr(w.when);
      if (r.ok) for (const id of freeIdentifiers(r.ast)) guard.add(id);
    }
    const hits = new Set<string>();
    for (const a of w.actions) {
      // só o nível de cima, sem `when` (uma ação dentro de "Se…" tem condição que pode desligar)
      const name = changingWrite(a);
      if (name !== null && w.vars.includes(name) && !guard.has(name)) hits.add(name);
    }
    if (hits.size)
      issues.push(
        issue(
          'logic.watchSelfTrigger',
          `regra ${owner}:${w.id} observa ${[...hits].map((h) => `"${h}"`).join(', ')} e muda essa variável sem condição: dispara de novo a cada rodada até o limite da cascata`,
          at,
        ),
      );
  };
  for (const [id, slide] of model.raw) for (const w of slide.watches ?? []) check(w, { slideId: id }, 'slide.watch');
  model.project.chapters.forEach((ch, ci) =>
    (ch.watches ?? []).forEach((w, wi) =>
      check(w, { path: `project.json#$.chapters[${ci}].watches[${wi}]` }, `chapter.watch(${ch.id})`),
    ),
  );
  return issues;
}

// ---------------------------------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------------------------------

function boxesOf(slide: Slide, pick: (o: SceneObject, chain: readonly SceneObject[]) => boolean): Map<ObjectId, Rect> {
  const out = new Map<ObjectId, Rect>();
  forEachObject(slide.objects, (o, ancestors) => {
    const chain = [...ancestors, o];
    if (pick(o, chain)) out.set(o.id, worldBounds(chain));
  });
  return out;
}

function hasInteraction(o: SceneObject): boolean {
  if (o.on?.click?.length || o.on?.hover?.length) return true;
  return o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.link?.click?.length));
}

/** Alvo de TOQUE (clique, link de texto ou gatilho de sequência interativa) — o `isClickTarget` do `touch.ts`. */
function tapTarget(o: SceneObject, triggers: ReadonlySet<string>): boolean {
  if (o.on?.click?.length || triggers.has(o.id)) return true;
  return o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.link?.click?.length));
}

const overlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h && a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0;

/**
 * Estados que o "Ao Entrar" do HUD não pode mudar (roda a cada montagem — FORMATO §5.9.4; F6_DESENHO §D2.3:
 * "ali só vale o que não muda estado"). Além da lista do §D4.2, `setFlag` e `completeChapter` (correção final
 * da L03): gravam no PERFIL a cada montagem — o capítulo ficaria "concluído" assim que o HUD aparece.
 */
const HUD_STATE_ACTIONS = new Set<Action['do']>([
  'setVar',
  'giveItem',
  'removeItem',
  'prompt',
  'save',
  'load',
  'checkpoint',
  'setFlag',
  'completeChapter',
]);

function hudRules(model: ProjectModel): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const kiosk = model.project.player.kiosk;
  for (const [hudId, chapterIds] of model.hudSlides) {
    const hud = model.slides.get(hudId);
    if (!hud) continue;

    // logic.hudIgnoredField
    const adv = hud.advance;
    const fields: string[] = [];
    if (
      adv.afterMs !== undefined ||
      adv.tapAnywhere ||
      adv.tapActions?.length ||
      adv.when !== undefined ||
      (adv.onClick && !kiosk)
    )
      fields.push('avanço');
    if (hud.module) fields.push('minigame');
    if (hud.challenge) fields.push('desafio');
    if (hud.choices?.items.length) fields.push('escolhas');
    if (hud.timers?.length) fields.push('temporizadores');
    if (hud.watches?.length) fields.push('regras do slide');
    if (fields.length)
      issues.push(
        issue('logic.hudIgnoredField', `slide do HUD com ${fields.join(', ')}: no HUD isso não vale`, {
          slideId: hudId,
        }),
      );

    // logic.hudOnEnterWrites
    const writes: string[] = [];
    const visit = (list: readonly Action[] | undefined): void => {
      for (const a of list ?? []) {
        if (HUD_STATE_ACTIONS.has(a.do) || isNavigationAction(a))
          writes.push(a.do === 'setVar' ? `setVar ${a.name}` : a.do);
        for (const c of childActionLists(a)) visit(c);
      }
    };
    visit(hud.onEnter);
    if (writes.length)
      issues.push(
        issue(
          'logic.hudOnEnterWrites',
          `"Ao Entrar" do slide do HUD muda o estado do jogo (${listText([...new Set(writes)])}): roda a cada montagem do HUD, inclusive ao carregar um save — use o valor inicial da variável`,
          { slideId: hudId },
        ),
      );

    // logic.hudCoversUi: objetos do HUD com toque (visíveis na base, não transparentes) × alvos do slide de baixo
    const hudTargets = boxesOf(
      hud,
      (o, chain) => hasInteraction(o) && !chain.some((x) => x.hidden === true || x.hit === 'none'),
    );
    if (!hudTargets.size) continue;
    const covered = new Map<ObjectId, { slides: SlideId[]; examples: string[] }>();
    for (const chapterId of chapterIds)
      for (const s of model.index.chapterSlides.get(chapterId) ?? []) {
        if (s === hudId || !showsHud(model, s)) continue;
        const slide = model.slides.get(s);
        if (!slide) continue;
        const choiceItems = new Set(slide.choices?.items ?? []);
        // num minigame com `hud: 'show'`, os objetos do slide são as zonas/sprites do módulo
        const minigame = slide.module !== undefined;
        // alvos de toque pela MESMA regra do teste de toque do player (`uiOnly` de `runtime/src/dom/browser.ts`,
        // `interactionReachable` do grafo e do `touch.ts`): num slide comum, todo objeto com clique que o toque
        // alcança (sem "Recebe Toque" também); num "tocar em qualquer lugar", só os com `ui` na cadeia
        const uiOnly = slide.advance.tapAnywhere === true;
        const triggers = interactiveTriggers(slide);
        const below = boxesOf(
          slide,
          (o, chain) =>
            !chain.some((x) => x.hit === 'none') &&
            (minigame ||
              choiceItems.has(o.id) ||
              (o.kind === 'control' && o.control.type === 'textInput') ||
              (tapTarget(o, triggers) && interactionReachable(o, chain.slice(0, -1), 'click', { uiOnly, triggers }))),
        );
        for (const [hid, hbox] of hudTargets)
          for (const [bid, bbox] of below) {
            if (!overlap(hbox, bbox)) continue;
            const c = covered.get(hid) ?? { slides: [], examples: [] };
            if (!c.slides.includes(s)) c.slides.push(s);
            if (c.examples.length < VERIFY_CONFIG.maxListedInMessage) c.examples.push(`${bid} em ${s}`);
            covered.set(hid, c);
          }
      }
    for (const [hid, c] of covered) {
      const slides = [...c.slides].sort((a, b) => (model.order.get(a) ?? 0) - (model.order.get(b) ?? 0));
      issues.push(
        issue(
          'logic.hudCoversUi',
          `objeto do HUD com toque fica por cima de ${slides.length === 1 ? '1 slide' : `${slides.length} slides`} com alvos de toque (ex. ${c.examples.join(', ')}): o HUD rouba o toque — mova o objeto do HUD`,
          { slideId: hudId, objectId: hid, alsoIn: slides },
        ),
      );
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------------
// Itens, links para slides condicionais, imagens calculadas, barras, tabelas
// ---------------------------------------------------------------------------------------------------

function literalString(src: string): string | null {
  const r = tryParseExpr(src);
  return r.ok && r.ast.k === 'str' ? r.ast.v : null;
}

/** Chamadas `has(L, "x")` com lista e item literais. */
function hasCalls(ast: ExprAst, out: { list: string; item: string }[]): void {
  switch (ast.k) {
    case 'call': {
      const [l, i] = ast.args;
      if (ast.name === 'has' && l?.k === 'id' && i?.k === 'str') out.push({ list: l.name, item: i.v });
      ast.args.forEach((x) => hasCalls(x, out));
      return;
    }
    case 'list':
      ast.items.forEach((x) => hasCalls(x, out));
      return;
    case 'un':
      hasCalls(ast.arg, out);
      return;
    case 'bin':
    case 'and':
    case 'or':
      hasCalls(ast.l, out);
      hasCalls(ast.r, out);
      return;
    case 'cond':
      hasCalls(ast.c, out);
      hasCalls(ast.t, out);
      hasCalls(ast.f, out);
      return;
    default:
      return;
  }
}

function itemRules(model: ProjectModel, exprs: ExprIndex, tables: Readonly<Record<TableId, JsonValue>>): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const keysOf = new Map<string, { table: TableId; keys: Set<string> }>();
  for (const v of model.project.variables) {
    if (v.itemTable === undefined) continue;
    const def = model.project.tables.find((t) => t.id === v.itemTable);
    const data = tables[v.itemTable];
    if (!def || data === undefined) continue;
    keysOf.set(v.name, { table: def.id, keys: new Set(tableRows(def, data).map((r) => r.key)) });
  }
  if (!keysOf.size) return issues;
  const report = (list: string, item: string, where: string, at: At): void => {
    const k = keysOf.get(list);
    if (!k || k.keys.has(item)) return;
    issues.push(
      issue(
        'logic.itemUnknown',
        `item "${item}" (${where}) não está na tabela de itens "${k.table}" da lista "${list}": a imagem do inventário sumiria`,
        at,
      ),
    );
  };
  const actionItems = (a: Action, site: ActionSite, at: At): void => {
    if (a.do !== 'giveItem' && a.do !== 'removeItem') return;
    const item = literalString(a.item);
    if (item !== null) report(a.list, item, `${site.where} > ${a.do}`, at);
  };
  for (const [id, slide] of model.slides)
    forEachAction(slide, (a, site) => actionItems(a, site, { slideId: id, objectId: site.objectId }));
  for (const ch of model.project.chapters) forEachChapterAction(ch, (a, site) => actionItems(a, site, {}));
  for (const s of exprs.sites) {
    if (s.kind === 'varName' || s.site.copy || !s.source.includes('has')) continue;
    const calls: { list: string; item: string }[] = [];
    for (const ast of s.asts) hasCalls(ast, calls);
    for (const c of calls)
      report(c.list, c.item, `has em ${messageWhere(s.site.where)}`, { slideId: s.slideId, objectId: s.site.objectId });
  }
  return issues;
}

/** Links explícitos para slides com "Mostrar na sequência só quando…". */
function conditionalLinks(model: ProjectModel): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  if (!model.conditional.size) return issues;
  const walk = (
    list: readonly Action[],
    guards: readonly string[],
    where: string,
    at: At,
    out: VerifyIssue[],
  ): void => {
    for (const a of list) {
      const g = a.when !== undefined ? [...guards, a.when] : guards;
      const targets = a.do === 'goto' || a.do === 'call' ? [a.slide] : a.do === 'randomGoto' ? a.slides : [];
      for (const t of targets) {
        const cond = model.conditional.get(t);
        if (cond === undefined || g.some((x) => sameCondition(x, cond))) continue;
        out.push(
          issue(
            'logic.linkIntoConditional',
            `"${a.do} ${t}" (${where}) entra no slide mesmo com "mostrar na sequência só quando ${quote(cond)}" falsa`,
            at,
          ),
        );
      }
      if (a.do === 'if') {
        walk(a.then, [...g, a.cond], where, at, out);
        if (a.else) walk(a.else, g, where, at, out);
      } else for (const c of childActionLists(a)) walk(c, g, where, at, out);
    }
  };
  const watchWhen = new Map<string, string>();
  for (const [id, slide] of model.slides) {
    watchWhen.clear();
    for (const w of slide.watches ?? []) if (w.when !== undefined) watchWhen.set(`slide.watch:${w.id}`, w.when);
    for (const t of slide.timers ?? []) if (t.when !== undefined) watchWhen.set(`slide.timer:${t.id}`, t.when);
    for (const l of collectActionLists(slide, { tapAnywhere: false }) as ActionList[]) {
      const guard = watchWhen.get(l.where);
      walk(l.list, guard !== undefined ? [guard] : [], l.where, { slideId: id, objectId: l.objectId }, issues);
    }
  }
  model.project.chapters.forEach((ch, ci) =>
    (ch.watches ?? []).forEach((w, wi) =>
      walk(
        w.actions,
        w.when !== undefined ? [w.when] : [],
        `chapter.watch:${w.id} do capítulo ${ch.id}`,
        { path: `project.json#$.chapters[${ci}].watches[${wi}]` },
        issues,
      ),
    ),
  );
  return issues;
}

/** As imagens possíveis de um `imageExpr` são conhecidas? (literais, `null`, `table(id, …, coluna asset)`, `?:`). */
function knownAssets(ast: ExprAst, assetColumns: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  switch (ast.k) {
    case 'str':
    case 'null':
      return true;
    case 'cond':
      return knownAssets(ast.t, assetColumns) && knownAssets(ast.f, assetColumns);
    case 'call': {
      if (ast.name !== 'table') return false;
      const [id, , field] = ast.args;
      return id?.k === 'str' && field?.k === 'str' && (assetColumns.get(id.v)?.has(field.v) ?? false);
    }
    default:
      return false;
  }
}

function objectRules(model: ProjectModel): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const assetColumns = new Map<string, Set<string>>();
  for (const t of model.project.tables)
    assetColumns.set(t.id, new Set((t.columns ?? []).filter((c) => c.type === 'asset').map((c) => c.name)));
  const constant = (src: string | undefined, fallback: number): number | null => {
    if (src === undefined) return fallback;
    const r = tryParseExpr(src);
    if (!r.ok || freeIdentifiers(r.ast).length || calledFunctions(r.ast).some((f) => !PURE_FUNCTIONS.has(f)))
      return null;
    try {
      const v = evaluateAst(r.ast, { get: () => undefined });
      return typeof v === 'number' ? v : null;
    } catch {
      return null;
    }
  };
  for (const [id, slide] of model.slides)
    forEachObject(slide.objects, (o) => {
      if (o.kind === 'image' && o.imageExpr !== undefined) {
        const r = tryParseExpr(o.imageExpr);
        if (r.ok && !knownAssets(r.ast, assetColumns))
          issues.push(
            issue(
              'logic.imageExprAssets',
              `"Trocar imagem conforme…" com "${quote(o.imageExpr)}": não dá para saber quais imagens podem aparecer — o site leva todas as imagens do projeto (use imagens fixas ou uma coluna de imagens de uma tabela)`,
              { slideId: id, objectId: o.id },
            ),
          );
      }
      if (o.kind === 'control' && o.control.type === 'meter') {
        const max = constant(o.control.max, NaN);
        const min = constant(o.control.min, 0);
        if (max !== null && min !== null && !Number.isNaN(max) && max <= min)
          issues.push(
            issue('logic.meterRange', `barra com máximo ${max} menor ou igual ao mínimo ${min}: fica sempre vazia`, {
              slideId: id,
              objectId: o.id,
            }),
          );
      }
    });
  return issues;
}

const TYPE_TEXT: Readonly<Record<string, string>> = {
  number: 'número',
  string: 'texto',
  boolean: 'sim/não',
  list: 'lista',
  asset: 'imagem/som (ID)',
  slide: 'slide (ID)',
  track: 'música (ID)',
};

function cellFits(type: string, v: JsonValue | undefined): boolean {
  if (v === undefined || v === null) return true; // célula vazia
  switch (type) {
    case 'number':
      return typeof v === 'number';
    case 'boolean':
      return typeof v === 'boolean';
    case 'list':
      return Array.isArray(v);
    default:
      return typeof v === 'string'; // string, asset, slide, track (a existência é da integridade)
  }
}

function tableRules(model: ProjectModel, tables: Readonly<Record<TableId, JsonValue>>): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  for (const t of model.project.tables) {
    const data = tables[t.id];
    if (!t.columns?.length || data === undefined) continue;
    const rows = tableRows(t, data);
    for (const c of t.columns) {
      const bad = rows.filter((r) => !cellFits(c.type, r.row[c.name]));
      if (!bad.length) continue;
      const ex = bad
        .slice(0, VERIFY_CONFIG.maxListedInMessage)
        .map((r) => `"${r.key}": ${JSON.stringify(r.row[c.name])}`);
      issues.push(
        issue(
          'logic.tableType',
          `tabela "${t.id}", coluna "${c.name}" (${TYPE_TEXT[c.type] ?? c.type}): ${bad.length} célula(s) fora do tipo (ex. ${ex.join(', ')})`,
          { path: t.file },
        ),
      );
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------------
// Scripts
// ---------------------------------------------------------------------------------------------------

function scriptRules(model: ProjectModel): VerifyIssue[] {
  const scripts = new Map<string, string>();
  for (const d of model.project.modules ?? []) if (builtinName(d.entry) === null) scripts.set(d.id, d.entry);
  if (!scripts.size) return [];
  const usedIn = new Map<string, SlideId[]>();
  const byRule = new Set<string>();
  const use = (module: string, slide: SlideId | null): void => {
    if (!scripts.has(module)) return;
    if (slide === null) {
      byRule.add(module);
      return;
    }
    const l = usedIn.get(module) ?? [];
    if (!l.includes(slide)) l.push(slide);
    usedIn.set(module, l);
  };
  const fromAction = (a: Action, slide: SlideId | null): void => {
    if (a.do === 'startModule' || a.do === 'runScript') use(a.module, slide);
  };
  for (const [id, slide] of model.slides) {
    if (slide.module) use(slide.module.module, id);
    forEachAction(slide, (a) => fromAction(a, id));
  }
  for (const ch of model.project.chapters) forEachChapterAction(ch, (a) => fromAction(a, null));
  const issues: VerifyIssue[] = [];
  for (const [module, entry] of scripts) {
    const slides = usedIn.get(module) ?? [];
    if (!slides.length && !byRule.has(module)) continue;
    const [first, ...rest] = slides;
    const n = slides.length + (byRule.has(module) ? 1 : 0);
    issues.push(
      issue(
        'script.opaque',
        `módulo de script "${module}" (${entry}): o verificador não enxerga o que o código lê ou escreve (usado em ${n === 1 ? '1 lugar' : `${n} lugares`}${byRule.has(module) ? ', inclusive numa Regra do Capítulo' : ''})`,
        { slideId: first, alsoIn: rest },
      ),
    );
  }
  return issues;
}

/** Todas as regras `logic.*` e `script.opaque`. */
export function checkLogic(model: ProjectModel, exprs: ExprIndex, opts: LogicOptions = {}): VerifyIssue[] {
  const uses = collectUses(model, exprs);
  const scriptVars = effectiveScriptVars(uses, opts.scriptVars);
  const vars = variableRules(model, exprs, uses, scriptVars);
  const issues: VerifyIssue[] = [...vars.issues];
  issues.push(...constantConditions(model, exprs, vars.neverWritten));
  issues.push(...selfTriggers(model));
  issues.push(...hudRules(model));
  if (opts.tables) issues.push(...itemRules(model, exprs, opts.tables));
  issues.push(...conditionalLinks(model));
  issues.push(...objectRules(model));
  if (opts.tables) issues.push(...tableRules(model, opts.tables));
  issues.push(...scriptRules(model));
  return issues;
}
