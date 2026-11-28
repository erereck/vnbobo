/**
 * Comandos das VARIÁVEIS (E11 — docs/EDITOR.md §11.2, FORMATO §4.2; F6 — L05, PLANO_F6 L05 e F6_DESENHO §D5.2):
 * Jogo › Variáveis — criar número/texto/sim-não/lista com "Vale para" (Jogo todo = série / Este capítulo), valor
 * inicial, capacidade e "Itens de" (`itemTable`, F6), editar, RENOMEAR (grava `aliases` para os saves antigos e troca
 * o nome em TODOS os usos) e excluir SÓ SEM USO (a recusa diz onde é usada); colar várias linhas = várias variáveis
 * numa entrada (a grade monta um lote — `dispatchBatch`).
 *
 * L05: "onde há variável" vem do percurso ÚNICO do formato (`forEachExprSite`/`rewriteExprSites`, FORMATO §5.9.10) —
 * nada de percurso escrito à mão: ações (inclusive sublistas), condições, valores, modelos `{…}`, rótulos, barras
 * (`meter`), Campo de Texto, `visibleWhen`/`enabledWhen`/`imageExpr`, `showWhen`, `advance.when`, Regras do Slide
 * e do Capítulo (`Watch.vars` também), temporizadores, `unlockWhen`, objetos dos layouts, links do texto sobrescrito
 * (F5) e as correções de saves antigos. As CÓPIAS `Section.conditional` são renomeadas junto (senão a integridade
 * recusa), mas não contam como uso; `visited("x")`/textos entre aspas não contam.
 *
 * Os minigames da ENGINE que leem/escrevem uma variável PELO NOME da configuração (a vida máxima da batalha, o
 * dinheiro da loja, o estado do labirinto — inclusive pelo PADRÃO, `data/module-vars.ts`) também CONTAM como uso: o
 * Excluir recusa e o Renomear escreve o nome novo na configuração.
 *
 * PURO (`src/doc/`).
 */
import type { Draft } from 'immer';
import { scriptsPending, scriptsUsingVariable } from '../../code/exports.ts';
import {
  BUILTIN_ARITY,
  forEachExprSite,
  forEachObject,
  GAME_FUNCTIONS,
  isVariableName,
  RESERVED_WORDS,
  rewriteExprSites,
  tokenizeExpr,
  type ChapterId,
  type ExprSite,
  type ExprSiteVisitor,
  type JsonValue,
  type LayoutId,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionId,
  type Slide,
  type SlideId,
  type TableId,
  type VariableDef,
  type VariableName,
  type VariableType,
} from '@vnbobo/format';
import { moduleVarUses, withModuleVar, type ModuleVarKey } from '../../data/module-vars.ts';
import { retypeExpr, typeLabel } from '../../actions/condition.ts';
import { baseDoc, CommandError, defineCommand, type ApplyContext, type ContractSamples } from '../command.ts';
import { isFullyLoaded, sameJson, type EditorDoc } from '../model.ts';
import { ownObjects, patchObject } from '../slide-view.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Nomes
// ---------------------------------------------------------------------------

/** Nomes que não podem ser variável (palavras da linguagem, constantes, funções). */
export const RESERVED_VARIABLE_NAMES: ReadonlySet<string> = new Set([
  ...RESERVED_WORDS,
  ...Object.keys(BUILTIN_ARITY),
  ...GAME_FUNCTIONS.map((f) => f.name),
]);

/** Por que um nome não serve (`null` = serve). `except` = o nome atual (renomear para ele mesmo). */
export function variableNameProblem(
  project: Pick<EditorDoc['project'], 'variables'>,
  name: string,
  except?: VariableName,
): string | null {
  const n = name.trim();
  if (!n) return 'Dê um nome à variável.';
  if (!isVariableName(n)) return 'Use só letras sem acento, números e "_" (sem espaço; não comece com número).';
  if (RESERVED_VARIABLE_NAMES.has(n)) return `"${n}" é uma palavra da linguagem de expressões.`;
  for (const v of project.variables) {
    if (v.name === except) continue;
    if (v.name === n) return `Já existe a variável "${n}".`;
    if (v.aliases?.includes(n)) return `"${n}" é um nome antigo de "${v.name}" (saves antigos ainda o usam).`;
  }
  return null;
}

/** Valor inicial padrão de cada tipo. */
export function defaultInitial(type: VariableType): JsonValue {
  switch (type) {
    case 'number':
      return 0;
    case 'string':
      return '';
    case 'boolean':
      return false;
    case 'list':
      return [];
  }
}

/** O valor serve de inicial para o tipo? */
export function initialFits(type: VariableType, v: JsonValue): boolean {
  switch (type) {
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    case 'string':
      return typeof v === 'string';
    case 'boolean':
      return typeof v === 'boolean';
    case 'list':
      return Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number');
  }
}

// ---------------------------------------------------------------------------
// Expressões e modelos: identificadores livres
// ---------------------------------------------------------------------------

/** Faixas `[início, fim)` dos identificadores `name` (sem chamada de função) numa expressão. */
function identifierSpans(src: string, name: string): [number, number][] {
  let toks;
  try {
    toks = tokenizeExpr(src);
  } catch {
    return [];
  }
  const out: [number, number][] = [];
  toks.forEach((t, i) => {
    if (t.kind !== 'id' || t.text !== name) return;
    const next = toks[i + 1];
    if (next?.kind === 'op' && next.text === '(') return; // função
    const start = src[t.pos] === '#' ? t.pos + 1 : t.pos;
    out.push([start, start + name.length]);
  });
  return out;
}

/** Os identificadores livres (variáveis citadas; funções não) de uma expressão — inválida = nenhum. */
export function exprIdentifiers(src: string): string[] {
  let toks;
  try {
    toks = tokenizeExpr(src);
  } catch {
    return [];
  }
  const out: string[] = [];
  toks.forEach((t, i) => {
    if (t.kind !== 'id' || t.text === '$') return;
    const next = toks[i + 1];
    if (next?.kind === 'op' && next.text === '(') return;
    out.push(t.text);
  });
  return out;
}

/** A expressão cita a variável? */
export function exprUses(src: string | undefined, name: string): boolean {
  return src !== undefined && src.includes(name) && identifierSpans(src, name).length > 0;
}

/** Troca o identificador `from` por `to` numa expressão (textos entre aspas e funções ficam). */
export function renameInExpr(src: string, from: string, to: string): string {
  if (!src.includes(from)) return src;
  const spans = identifierSpans(src, from);
  let out = src;
  for (const [a, b] of spans.reverse()) out = out.slice(0, a) + to + out.slice(b);
  return out;
}

/** Partes `{…}` de um modelo de texto (fora de `{{`/`}}`), com as posições. */
export function templateExprs(src: string): { start: number; end: number; source: string }[] {
  const out: { start: number; end: number; source: string }[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if ((c === '{' && src[i + 1] === '{') || (c === '}' && src[i + 1] === '}')) {
      i += 2;
      continue;
    }
    if (c === '{') {
      const end = src.indexOf('}', i + 1);
      if (end < 0) break;
      out.push({ start: i + 1, end, source: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    i++;
  }
  return out;
}

/** Os identificadores livres das partes `{…}` de um modelo. */
export function templateIdentifiers(src: string): string[] {
  return src.includes('{') ? templateExprs(src).flatMap((p) => exprIdentifiers(p.source)) : [];
}

/** O modelo `"{Placar} pontos"` cita a variável? */
export function templateUses(src: string | undefined, name: string): boolean {
  return src !== undefined && src.includes(name) && templateExprs(src).some((p) => exprUses(p.source, name));
}

/** Troca a variável nas partes `{…}` de um modelo. */
export function renameInTemplate(src: string, from: string, to: string): string {
  if (!src.includes(from)) return src;
  let out = src;
  for (const p of templateExprs(src).reverse()) {
    const next = renameInExpr(p.source, from, to);
    if (next !== p.source) out = out.slice(0, p.start) + next + out.slice(p.end);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Usos (pelo `forEachExprSite` do formato), com memória por slide
// ---------------------------------------------------------------------------

/** Um uso de variável (a lista "Usos" da grade, a recusa do Excluir). */
export interface VariableUse {
  /** Slide do uso (`null` = no `project.json`: Regras do Capítulo, layouts, `unlockWhen`, correções de save). */
  slide: SlideId | null;
  objectId?: ObjectId;
  /** Capítulo dono (Regras do Capítulo, "libera quando"). */
  chapter?: ChapterId;
  /** Layout dono (objetos de um layout de jogo, F5). */
  layout?: LayoutId;
  /**
   * O LUGAR (o `where` do `forEachExprSite` agrupado por lista/controle): `slide.onEnter`, `object.on`,
   * `object.visibleWhen`, `control.label`, `control.meter`, `control.textInput`, `run.link`, `slide.showWhen`,
   * `advance.when`, `slide.watch:<id>`, `slide.timer:<id>`, `chapter.watch:<id>`, `chapter.unlockWhen`,
   * `module.onWin`, `challenge.outcomes.<nome>`, `slide.input.<tecla>`, `project.saveFixups`… e
   * `module.config` (um minigame da engine lê/escreve a variável pelo nome da configuração).
   */
  where: string;
  /** `module.config`: o minigame (`ModuleDecl.id` e o nome mostrado), a chave (`vars.keys`), o que ela é e se está ESCRITA. */
  module?: string;
  moduleTitle?: string;
  configKey?: string;
  label?: string;
  explicit?: boolean;
  /** `script`: o arquivo do script que lê/escreve a variável pelo nome (`vars.get('X')`/`vars.set('X', …)`) — W17. */
  script?: string;
}

/** Os usos pelas configurações dos minigames da engine, por variável (a ordem do projeto). */
function moduleUses(project: Pick<Project, 'modules'>): Map<VariableName, VariableUse[]> {
  const out = new Map<VariableName, VariableUse[]>();
  for (const u of moduleVarUses(project)) {
    let list = out.get(u.variable);
    if (!list) out.set(u.variable, (list = []));
    list.push({
      slide: null,
      where: 'module.config',
      module: u.module,
      moduleTitle: u.title,
      configKey: u.key.path.join('.'),
      label: u.key.label,
      explicit: u.explicit,
    });
  }
  return out;
}

/**
 * O lugar de um uso a partir do `where` de um `ExprSite`: a LISTA de ações (`object.click>if.cond` → `object.on`),
 * o controle inteiro (`control.meter.max` → `control.meter`), a regra/o temporizador (`slide.watch:w1.vars` →
 * `slide.watch:w1`).
 */
export function usePlace(where: string): string {
  const raw = where.split('>')[0] as string;
  const layout = raw.startsWith('layout.');
  const head = layout ? raw.slice('layout.'.length) : raw;
  let place: string;
  if (head === 'object.click' || head === 'object.hover') place = 'object.on';
  else if (head.startsWith('control.meter')) place = 'control.meter';
  else if (head.startsWith('control.label')) place = 'control.label';
  else if (head === 'control.variable' || head === 'control.submit') place = 'control.textInput';
  else if (head.startsWith('run.link') || head.startsWith('override.run.link')) place = 'run.link';
  else if (head === 'saveFixups.variable') place = 'project.saveFixups';
  else {
    const rule = /^((?:slide|chapter)\.(?:watch|timer):[^.]+)/.exec(head);
    place = rule ? (rule[1] as string) : head;
  }
  return layout ? `layout.${place}` : place;
}

/** Os usos de UM slide, por nome de variável (todas as citadas — a declaração é conferida na leitura). */
type UseMap = ReadonlyMap<VariableName, readonly VariableUse[]>;

/** Coletor de usos (dedup por lugar + objeto; correções de save: uma por correção). */
function useCollector(slide: SlideId | null): {
  visit: ExprSiteVisitor;
  result(): UseMap;
} {
  const map = new Map<VariableName, VariableUse[]>();
  const seen = new Set<string>();
  let fixup = 0;
  const add = (name: string, site: ExprSite): void => {
    const where = usePlace(site.where);
    const holder = site.layoutId ?? site.chapterId ?? '';
    const k = `${name}\u0000${holder}\u0000${site.objectId ?? ''}\u0000${where}${where === 'project.saveFixups' ? `#${fixup}` : ''}`;
    if (seen.has(k)) return;
    seen.add(k);
    const use: VariableUse = {
      slide,
      ...(site.objectId !== undefined ? { objectId: site.objectId } : {}),
      ...(site.chapterId !== undefined && slide === null ? { chapter: site.chapterId } : {}),
      ...(site.layoutId !== undefined ? { layout: site.layoutId } : {}),
      where,
    };
    let list = map.get(name);
    if (!list) map.set(name, (list = []));
    list.push(use);
  };
  return {
    visit: (src, kind, site) => {
      if (site.copy) return; // cópia de `showWhen` (`Section.conditional`): o original conta
      if (kind === 'varName') {
        if (site.access === 'definition' || site.access === 'alias') return;
        if (site.where === 'saveFixups.variable') fixup++;
        add(src, site);
        return;
      }
      const ids = kind === 'expr' ? exprIdentifiers(src) : templateIdentifiers(src);
      for (const id of new Set(ids)) add(id, site);
    },
    result: () => map,
  };
}

const SLIDE_USES = new WeakMap<Slide, UseMap>();

/** Os usos de variáveis de um slide CRU (memória pela referência — o documento é congelado). */
function slideUses(slide: Slide): UseMap {
  let hit = SLIDE_USES.get(slide);
  if (!hit) {
    const c = useCollector(slide.id);
    forEachExprSite(slide, c.visit);
    hit = c.result();
    SLIDE_USES.set(slide, hit);
  }
  return hit;
}

/** Memória dos usos no `project.json`: pela lista de capítulos, conferindo layouts e correções. */
const PROJECT_USES = new WeakMap<
  object,
  { layouts: Project['layouts']; fixups: Project['saveFixups']; uses: UseMap }
>();

/** Os usos no `project.json` (Regras do Capítulo, `unlockWhen`, layouts, correções de save). */
function projectUses(project: Project): UseMap {
  const memo = PROJECT_USES.get(project.chapters);
  if (memo && memo.layouts === project.layouts && memo.fixups === project.saveFixups) return memo.uses;
  const c = useCollector(null);
  // as definições (`variable.name`/`aliases`) não são uso: o percurso vê o projeto sem a lista de variáveis
  forEachExprSite({ ...project, variables: [] }, c.visit);
  const uses = c.result();
  PROJECT_USES.set(project.chapters, { layouts: project.layouts, fixups: project.saveFixups, uses });
  return uses;
}

/**
 * Todos os usos de uma variável: no `project.json` (Regras do Capítulo, "libera quando", layouts, correções de
 * saves antigos) e nos slides CARREGADOS — a lista "Usos" e a recusa do Excluir.
 */
export function variableUses(doc: EditorDoc, name: VariableName): VariableUse[] {
  const uses: VariableUse[] = [...(projectUses(doc.project).get(name) ?? [])];
  for (const slide of Object.values(doc.slides)) uses.push(...(slideUses(slide).get(name) ?? []));
  uses.push(...(moduleUses(doc.project).get(name) ?? []));
  // W17 (codigo-06): os scripts carregados que leem/escrevem a variável pelo nome
  for (const script of scriptsUsingVariable(doc, name)) uses.push({ slide: null, where: 'script', script });
  return uses;
}

/**
 * Quantos usos tem cada variável DECLARADA (a coluna "Usos" da grade): UMA passada pelo documento, com memória por
 * slide (editar um slide só recalcula aquele slide).
 */
export function variableUseCounts(doc: EditorDoc): Map<VariableName, number> {
  const out = new Map<VariableName, number>(doc.project.variables.map((v) => [v.name, 0]));
  const addAll = (m: UseMap): void => {
    for (const [name, list] of m) {
      const n = out.get(name);
      if (n !== undefined) out.set(name, n + list.length);
    }
  };
  addAll(projectUses(doc.project));
  for (const slide of Object.values(doc.slides)) addAll(slideUses(slide));
  addAll(moduleUses(doc.project));
  for (const [name, n] of out) {
    const scripts = scriptsUsingVariable(doc, name).length;
    if (scripts) out.set(name, n + scripts);
  }
  return out;
}

/** Algum slide (ou o projeto) cita a variável? (barato: memória por slide). */
function slideCites(slide: Slide, name: VariableName): boolean {
  return slideUses(slide).has(name);
}

// ---------------------------------------------------------------------------
// Renomear: o percurso do formato que TROCA (`rewriteExprSites`) sobre cópias
// ---------------------------------------------------------------------------

/** O visitante que troca `from` por `to` (a definição e os nomes antigos ficam com o comando). */
function renameVisitor(from: VariableName, to: VariableName): ExprSiteVisitor {
  return (src, kind, site) => {
    if (kind === 'varName') {
      if (site.access === 'definition' || site.access === 'alias') return undefined;
      return src === from ? to : undefined;
    }
    return kind === 'expr' ? renameInExpr(src, from, to) : renameInTemplate(src, from, to);
  };
}

/** Cópia JSON (os valores do documento são JSON puro). */
const cloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type Rec = Record<string, unknown>;

/**
 * Escreve no rascunho SÓ o que mudou entre `orig` (congelado) e `copy` (a cópia renomeada), descendo `depth` níveis
 * de objetos/listas de mesma forma — patches pequenos (um capítulo com mil slides não é trocado inteiro por causa de
 * uma regra).
 */
function writeChanged(target: Rec, orig: unknown, copy: unknown, depth: number): void {
  const o = orig as Rec;
  const c = copy as Rec;
  for (const k of new Set([...Object.keys(o), ...Object.keys(c)])) {
    if (sameJson(o[k], c[k])) continue;
    const a = o[k];
    const b = c[k];
    const container = (x: unknown): boolean => typeof x === 'object' && x !== null;
    const sameShape =
      container(a) &&
      container(b) &&
      Array.isArray(a) === Array.isArray(b) &&
      (!Array.isArray(a) || (a as unknown[]).length === (b as unknown[]).length);
    if (depth > 0 && sameShape) writeChanged(target[k] as Rec, a, b, depth - 1);
    else if (b === undefined) delete target[k];
    else target[k] = b;
  }
}

/** Chaves de topo de um objeto que mudaram (sem `id`/`kind`/`children`, que não se trocam). */
function objectChanges(o: SceneObject, n: SceneObject): Record<string, unknown> {
  const a = o as unknown as Rec;
  const b = n as unknown as Rec;
  const patch: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'id' || k === 'kind' || k === 'children') continue;
    if (!sameJson(a[k], b[k])) patch[k] = b[k];
  }
  return patch;
}

/**
 * Reescreve TODO lugar com expressão/modelo/nome de variável do documento (projeto + slides carregados) pelo
 * visitante `visit` do `rewriteExprSites` do formato — renomear variável (aqui) e os usos LITERAIS de tabela/coluna
 * (`doc/commands/data.ts`). Trabalha sobre CÓPIAS e escreve no rascunho só o que mudou. Slides: 1º as chaves do
 * SLIDE (avanço, listas, regras, sobrescritas da F5…), depois os OBJETOS PRÓPRIOS pela porta do slide visto
 * (`patchObject`, chaves de topo; "Sequência toda" — é dado, não aparência por fala). `mayCite` = filtro barato
 * (slide que certamente não cita não é copiado). Devolve quantos slides mudaram.
 */
export function rewriteDocExprSites(
  draft: DraftDoc,
  base: EditorDoc,
  visit: ExprSiteVisitor,
  mayCite: (slide: Slide) => boolean = () => true,
): number {
  const project = base.project;
  // --- project.json: Regras do Capítulo, cópias `conditional`, `unlockWhen`, layouts, correções ----------------
  const empty = { variables: [], chapters: [], layouts: [], saveFixups: [] };
  project.chapters.forEach((ch, i) => {
    const holder = { ...empty, chapters: [cloneJson(ch)] } as unknown as Project;
    if (rewriteExprSites(holder, visit))
      writeChanged(draft.project.chapters[i] as unknown as Rec, ch, holder.chapters[0], 2);
  });
  (project.layouts ?? []).forEach((l, i) => {
    const holder = { ...empty, layouts: [cloneJson(l)] } as unknown as Project;
    if (rewriteExprSites(holder, visit)) (draft.project.layouts as unknown as Rec[])[i] = holder.layouts![0] as never;
  });
  if (project.saveFixups?.length) {
    const holder = { ...empty, saveFixups: cloneJson(project.saveFixups) } as unknown as Project;
    if (rewriteExprSites(holder, visit))
      draft.project.saveFixups = project.saveFixups.map((f, i) =>
        sameJson(f, holder.saveFixups![i]) ? f : holder.saveFixups![i]!,
      ) as never;
  }
  // --- slides ---------------------------------------------------------------------------------------------
  const renamed: { id: SlideId; raw: Slide; copy: Slide }[] = [];
  for (const [id, raw] of Object.entries(base.slides)) {
    if (!mayCite(raw)) continue;
    const copy = cloneJson(raw);
    if (!rewriteExprSites(copy, visit)) continue;
    const target = draft.slides[id] as unknown as Rec;
    for (const k of new Set([...Object.keys(raw), ...Object.keys(copy)])) {
      if (k === 'objects') continue;
      const a = (raw as unknown as Rec)[k];
      const b = (copy as unknown as Rec)[k];
      if (sameJson(a, b)) continue;
      if (b === undefined) delete target[k];
      else target[k] = b;
    }
    renamed.push({ id, raw, copy });
  }
  for (const { id, raw, copy } of renamed) {
    const next = new Map<ObjectId, SceneObject>();
    forEachObject(ownObjects(copy), (o) => void next.set(o.id, o));
    const patches: { id: ObjectId; patch: Record<string, unknown> }[] = [];
    forEachObject(ownObjects(raw), (o) => {
      const n = next.get(o.id);
      if (!n) return;
      const patch = objectChanges(o, n);
      if (Object.keys(patch).length) patches.push({ id: o.id, patch });
    });
    for (const p of patches) patchObject(draft, id, p.id, p.patch, undefined, { scope: 'all' });
  }
  return renamed.length;
}

// ---------------------------------------------------------------------------
// Comandos
// ---------------------------------------------------------------------------

export interface AddVariableArgs {
  name: string;
  type: VariableType;
  /** Valor inicial (padrão do tipo: 0, "", não, lista vazia). */
  initial?: JsonValue;
  scope?: VariableDef['scope'];
  /** Capítulo dono (escopo `chapter` ou `section`). */
  chapter?: ChapterId;
  /** F8 (S0, plantão): seção dona (escopo `section` — variável local da seção; a interface é da F9). */
  section?: SectionId;
  description?: string;
  /** Lista: capacidade. */
  max?: number;
  /** Lista: "Itens de" — os itens são as CHAVES desta tabela (F6, inerte no jogo). */
  itemTable?: TableId;
}

function buildDef(project: EditorDoc['project'], args: AddVariableArgs, name: string): VariableDef {
  const initial = args.initial ?? defaultInitial(args.type);
  if (!initialFits(args.type, initial)) throw new CommandError('O valor inicial não combina com o tipo da variável.');
  const scope = args.scope ?? 'series';
  const def: VariableDef = { name, type: args.type, initial, scope };
  if (scope === 'chapter' || scope === 'section') {
    if (!args.chapter || !project.chapters.some((c) => c.id === args.chapter))
      throw new CommandError('Escolha o capítulo da variável.');
    def.chapter = args.chapter;
  }
  // F8 (S0, plantão): variável local da seção — a seção existe no capítulo
  if (scope === 'section') {
    const chapter = project.chapters.find((c) => c.id === args.chapter);
    if (!args.section || !chapter?.sections.some((s) => s.id === args.section))
      throw new CommandError('Escolha a seção da variável.');
    def.section = args.section;
  }
  if (args.description?.trim()) def.description = args.description.trim();
  if (args.max !== undefined) {
    if (args.type !== 'list') throw new CommandError('Só listas têm capacidade.');
    if (!Number.isInteger(args.max) || args.max < 1) throw new CommandError('A capacidade é um número inteiro ≥ 1.');
    def.max = args.max;
  }
  if (args.itemTable !== undefined) {
    if (args.type !== 'list') throw new CommandError('Só listas têm "Itens de" (a tabela dos itens).');
    if (!project.tables.some((t) => t.id === args.itemTable))
      throw new CommandError(`A tabela "${args.itemTable}" não existe.`);
    def.itemTable = args.itemTable;
  }
  return def;
}

/** Jogo › Variáveis › **Nova variável**. */
export const addVariable = defineCommand<AddVariableArgs>({
  id: 'variables.add',
  label: 'Nova Variável',
  apply(draft, args) {
    const project = baseDoc(draft).project;
    const name = args.name.trim();
    const problem = variableNameProblem(project, name);
    if (problem) throw new CommandError(problem);
    draft.project.variables = [...draft.project.variables, buildDef(project, args, name)];
  },
});

export interface UpdateVariableArgs {
  name: VariableName;
  type?: VariableType;
  initial?: JsonValue;
  scope?: VariableDef['scope'];
  chapter?: ChapterId;
  /** F8: seção dona (escopo `section`). */
  section?: SectionId;
  /** `''` = tira. */
  description?: string;
  /** `null` = tira. */
  max?: number | null;
  /** "Itens de" (listas); `null` = tira. */
  itemTable?: TableId | null;
}

/** Edita tipo, valor inicial, "Vale para", descrição, capacidade e "Itens de" (o nome muda por `renameVariable`). */
export const updateVariable = defineCommand<UpdateVariableArgs>({
  id: 'variables.update',
  label: 'Editar Variável',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const project = base.project;
    const i = project.variables.findIndex((v) => v.name === args.name);
    const cur = project.variables[i];
    if (!cur) throw new CommandError(`A variável "${args.name}" não existe.`);
    const type = args.type ?? cur.type;
    const typeChanged = type !== cur.type;
    const scope = args.scope ?? cur.scope;
    const chapter = scope === 'chapter' || scope === 'section' ? (args.chapter ?? cur.chapter) : undefined;
    // F8 (S0, plantão): a seção dona fica (o editor preserva o que não edita)
    const section = scope === 'section' ? (args.section ?? cur.section) : undefined;
    const description = args.description ?? cur.description;
    const max = args.max === null || type !== 'list' ? undefined : (args.max ?? cur.max);
    const itemTable = args.itemTable === null || type !== 'list' ? undefined : (args.itemTable ?? cur.itemTable);
    const def = buildDef(
      project,
      {
        name: cur.name,
        type,
        initial: args.initial ?? (typeChanged ? defaultInitial(type) : cur.initial),
        scope,
        ...(chapter !== undefined ? { chapter } : {}),
        ...(section !== undefined ? { section } : {}),
        ...(description ? { description } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(itemTable !== undefined ? { itemTable } : {}),
      },
      cur.name,
    );
    const next: VariableDef = {
      ...def,
      ...(cur.aliases ? { aliases: cur.aliases } : {}),
      ...(cur.origin ? { origin: cur.origin } : {}),
    };
    if (deepEqual(next, cur)) return;
    const list = [...draft.project.variables];
    list[i] = next;
    draft.project.variables = list;
    if (typeChanged) retypeUses(draft, base, cur.name, type, ctx);
  },
});

/**
 * W17 (codigo-05): trocar o TIPO da variável leva as comparações junto — `pontos == "10"` vira `pontos == 10` ao
 * passar a Número (antes a condição ficava sempre falsa e o construtor mostrava "é igual a 10" sem aviso). O que não
 * dá para converter ("abc" para Número) fica e a barra avisa (o construtor mostra em vermelho).
 */
function retypeUses(draft: DraftDoc, base: EditorDoc, name: VariableName, type: VariableType, ctx: ApplyContext): void {
  let changed = 0;
  let left = 0;
  const visit: ExprSiteVisitor = (src, kind, site) => {
    if (kind !== 'expr') return undefined;
    const r = retypeExpr(src, name, type);
    if (!site.copy) {
      changed += r.changed;
      left += r.left;
    }
    return r.changed ? r.text : undefined;
  };
  rewriteDocExprSites(draft, base, visit, (s) => slideCites(s, name));
  const label = typeLabel(type);
  if (changed)
    ctx.info(
      `${changed === 1 ? '1 comparação passou' : `${changed} comparações passaram`} a usar ${label} com "${name}" (os valores foram convertidos).`,
    );
  if (left)
    ctx.warn(
      `${left === 1 ? '1 comparação' : `${left} comparações`} de "${name}" com um valor que não vira ${label} ${left === 1 ? 'nunca vai' : 'nunca vão'} valer: confira (o construtor mostra em vermelho; Ctrl+Z desfaz).`,
    );
  if (!isFullyLoaded(base))
    ctx.warn(`O projeto ainda está carregando: confira as condições com "${name}" das seções que faltavam.`);
}

export interface RenameVariableArgs {
  from: VariableName;
  to: string;
}

/**
 * **Renomear** variável: o nome antigo vai para `aliases` (saves antigos leem o valor por ele — `restoreSave`) e
 * TODOS os usos (`forEachExprSite`) passam ao nome novo no MESMO comando — inclusive as correções de saves antigos
 * (o `restoreSave` lê os aliases ANTES delas: usam o nome NOVO). Precisa do projeto inteiro carregado (senão uma
 * seção ainda não lida ficaria com o nome velho).
 */
export const renameVariable = defineCommand<RenameVariableArgs>({
  id: 'variables.rename',
  label: 'Renomear Variável',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const project = base.project;
    const to = args.to.trim();
    const i = project.variables.findIndex((v) => v.name === args.from);
    const cur = project.variables[i];
    if (!cur) throw new CommandError(`A variável "${args.from}" não existe.`);
    if (to === cur.name) return;
    // o nome antigo da PRÓPRIA variável pode voltar (sai dos aliases)
    const problem = variableNameProblem(
      { variables: project.variables.map((v) => (v === cur ? { ...v, aliases: [] } : v)) },
      to,
      cur.name,
    );
    if (problem) throw new CommandError(problem);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para renomear.');
    const aliases = [...new Set([...(cur.aliases ?? []).filter((a) => a !== to), cur.name])];
    const list = [...draft.project.variables];
    list[i] = { ...cur, name: to, aliases };
    draft.project.variables = list;
    rewriteDocExprSites(draft, base, renameVisitor(cur.name, to), (s) => slideCites(s, cur.name));
    // os minigames da engine que leem a variável pelo nome (escrito ou PADRÃO): o nome novo vai para a configuração
    const byModule = new Map<string, ModuleVarKey[]>();
    let defaults = 0;
    for (const u of moduleVarUses(project)) {
      if (u.variable !== cur.name) continue;
      if (!u.explicit) defaults++;
      const keys = byModule.get(u.module) ?? [];
      keys.push(u.key);
      byModule.set(u.module, keys);
    }
    if (byModule.size) {
      draft.project.modules = (project.modules ?? []).map((m) => {
        const keys = byModule.get(m.id);
        return keys ? { ...m, config: withModuleVar(m, keys, to) } : m;
      });
      ctx.warn(
        `"${cur.name}" agora é "${to}" também na configuração de ${byModule.size} ` +
          `${byModule.size === 1 ? 'minigame' : 'minigames'}` +
          (defaults
            ? ` (${defaults === 1 ? '1 nome agora escrito' : `${defaults} nomes agora escritos`} — antes valia o padrão)`
            : '') +
          '.',
      );
    }
  },
});

export interface DeleteVariableArgs {
  name: VariableName;
}

/** Resumo dos lugares de uma lista de usos ("3 slides, 1 regra do capítulo e a correção de saves antigos"). */
export function usesSummary(uses: readonly VariableUse[]): string {
  const slides = new Set(uses.flatMap((u) => (u.slide ? [u.slide] : [])));
  const rules = uses.filter((u) => !u.slide && u.chapter !== undefined).length;
  const layouts = new Set(uses.flatMap((u) => (!u.slide && u.layout !== undefined ? [u.layout] : [])));
  const fixups = uses.filter((u) => u.where === 'project.saveFixups').length;
  const modules = new Set(uses.flatMap((u) => (u.module !== undefined ? [u.moduleTitle ?? u.module] : [])));
  const scripts = [...new Set(uses.flatMap((u) => (u.script !== undefined ? [u.script] : [])))];
  const parts = [
    ...(slides.size ? [`${slides.size} ${slides.size === 1 ? 'slide' : 'slides'}`] : []),
    ...(rules ? [rules === 1 ? '1 lugar do capítulo' : `${rules} lugares do capítulo`] : []),
    ...(layouts.size ? [`${layouts.size} ${layouts.size === 1 ? 'layout' : 'layouts'}`] : []),
    ...(fixups ? [fixups === 1 ? 'a correção de saves antigos' : `${fixups} correções de saves antigos`] : []),
    ...(modules.size
      ? [
          modules.size === 1
            ? `a configuração do minigame "${[...modules][0]}"`
            : `a configuração de ${modules.size} minigames`,
        ]
      : []),
    ...(scripts.length
      ? [scripts.length === 1 ? `o script ${scripts[0]?.replace(/^scripts\//, '')}` : `${scripts.length} scripts`]
      : []),
  ];
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

/** **Excluir** variável — só sem uso (a recusa diz onde ela é usada). */
export const deleteVariable = defineCommand<DeleteVariableArgs>({
  id: 'variables.delete',
  label: 'Excluir Variável',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    if (!base.project.variables.some((v) => v.name === args.name))
      throw new CommandError(`A variável "${args.name}" não existe.`);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para excluir.');
    const uses = variableUses(base, args.name);
    if (uses.length) {
      throw new CommandError(
        `A variável "${args.name}" é usada em ${uses.length} ${uses.length === 1 ? 'lugar' : 'lugares'} ` +
          `(${usesSummary(uses)}). Tire os usos antes de excluir.`,
      );
    }
    draft.project.variables = draft.project.variables.filter((v) => v.name !== args.name);
    // (a interface lê os scripts antes — `VariablesPane`; sem eles, o Excluir não sabe se um script usa)
    if (scriptsPending(base))
      ctx.warn(
        `Os scripts do projeto ainda não tinham sido lidos: confira se algum usa "${args.name}" (Ctrl+Z desfaz).`,
      );
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'variables.add': () => [
    { name: 'Placar', type: 'number', initial: 0 },
    { name: 'inventario', type: 'list', max: 8, description: 'Itens' },
    { name: 'visitouParque', type: 'boolean', scope: 'chapter', chapter: 'a' },
  ],
  'variables.update': () => [{ name: 'money', initial: 10, description: 'Dinheiro' }],
  // `money` é usada no rótulo `{money} C` do grupo girado e no Ao Entrar da vitrine: renomear troca
  // o identificador DENTRO do controle (chave de topo `control`)
  'variables.rename': () => [{ from: 'money', to: 'dinheiro' }],
  // `money` tem uso no projeto sintético (o teste próprio cobre a exclusão sem uso)
  'variables.delete': 'skip',
};
