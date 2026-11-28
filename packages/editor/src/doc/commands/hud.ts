/**
 * Comandos do HUD DO CAPÍTULO (dono: L08 — docs/PLANO_F6.md L08; F6_DESENHO §D2.3, §D5.6; FORMATO §5.9.4):
 *
 * - **criar o HUD** (`hud.create`): uma seção "HUD" no FIM do capítulo (ou a seção "HUD" vazia que sobrou de um HUD
 *   excluído) com UM slide oculto (`kind: 'system'`, sem fundo — no jogo ele é montado como SOBREPOSIÇÃO, por cima dos
 *   slides) e o `Chapter.hud` apontando para ele, numa entrada; objetos opcionais já no HUD (o "Mover para o HUD" e os
 *   componentes que nascem nele);
 * - **Ocultar o HUD do capítulo** / **Mostrar o HUD neste slide** (`hud.setSlides`): o `Slide.hud` (`'hide'` |
 *   `'show'` | sem o campo) em VÁRIOS slides numa entrada — no slide CRU (os campos de slide da F6 não são herdados,
 *   FORMATO §5.3);
 * - **Mover para o HUD** (`hud.moveFromLayout`): objetos de um LAYOUT de jogo (que só aparecem nos slides com o layout)
 *   passam para o HUD do capítulo (criado na mesma entrada, se faltar) — saem do layout pela regra do Slide Mestre
 *   (`removeLayoutObjects`: vagas, entradas e sobrescritas juntas);
 * - **componentes de ESTADO** (`components.applyState` — Barra, Temporizador/QTE, Inventário, Deck/Loja; F6_DESENHO
 *   §D6): o `components.apply` da L07 (inserir/regenerar com a mescla em 3 vias) DENTRO deste, mais o que o
 *   `ComponentOutput` não cobre, na MESMA entrada — a tabela de itens embutida (MESCLADA numa tabela que já existe:
 *   colunas e campos feitos em Dados ficam), a variável lista com `itemTable` (e a capacidade dela = as casas), o
 *   "Avançar após N s para…" do slide (o MESMO temporizador da L06), o `ModuleDecl` + `Slide.module` (Deck/Loja), o
 *   `Slide.hud` do slide do componente (a Mochila oculta o HUD) e o botão da mochila NO HUD do capítulo (criado com o
 *   HUD, se faltar). Regenerar escreve só o que mudou entre a saída RELIDA e a do formulário (a regra da L07).
 *
 * O slide do HUD é PROTEGIDO pelo esqueleto (L01): excluir pergunta e limpa o `Chapter.hud`; Ctrl+D/mover/recortar
 * recusados (`refuseHudSlides`). Gravar campos da F6 segue a guarda (`F6_ON_DISK`); num importado "em migração", o HUD
 * é mudança ESTRUTURAL (a interface pede Concluir migração antes — `commands-ui/hud.commands.ts`).
 *
 * PURO (`src/doc/`): sem DOM. Objetos só pelas operações do slide visto.
 */
import { castDraft, current, isDraft, type Draft } from 'immer';
import {
  forEachObject,
  slugify,
  tableRows,
  type ChapterId,
  type JsonValue,
  type LayoutDef,
  type LayoutId,
  type ModuleDecl,
  type ModuleRef,
  type ObjectId,
  type Project,
  type SceneObject,
  type Slide,
  type SlideId,
  type TableColumn,
  type TableDef,
  type VariableDef,
} from '@vnbobo/format';
import { HUD_SECTION_TITLE, HUD_SLIDE_NAME } from '../../hud/model.ts';
import {
  baseDoc,
  CommandError,
  defineCommand,
  requireLoaded,
  requireTable,
  type ApplyContext,
  type ContractSamples,
} from '../command.ts';
import { duplicateObjects, newObjectId, newSlideId } from '../ids.ts';
import { locateSlide, sectionKey, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import {
  insertObjects,
  layoutOfSlide,
  patchObject,
  readObject,
  walkObjects,
  type ReadonlyObject,
} from '../slide-view.ts';
import {
  applyComponent,
  NEW_SLIDE_REF,
  PART_REF_PREFIX,
  partsOf,
  ROOT_REF,
  type ApplyComponentArgs,
  type ComponentOutput,
} from './components.ts';
import { createTable } from './data.ts';
import { removeLayoutObjects } from './layouts.ts';
import { deleteObjects } from './objects.ts';
import { setAdvanceTarget, type AdvanceTargetArg } from './logic.ts';
import { syncSectionCopiesAt } from './slides.ts';
import { deepEqual } from './text.ts';
import { variableNameProblem } from './variables.ts';

type DraftDoc = Draft<EditorDoc>;
type Chapter = Project['chapters'][number];

function chapterIndexOf(draft: DraftDoc, chapter: ChapterId): number {
  const ci = draft.project.chapters.findIndex((c) => c.id === chapter);
  if (ci < 0) throw new CommandError(`O capítulo ${chapter} não existe.`);
  return ci;
}

/** ID de seção (slug do título) único no capítulo + arquivo único no projeto (a regra de `sections.ts`). */
function hudSectionIdentity(draft: DraftDoc, ci: number): { id: string; file: string } {
  const chapter = draft.project.chapters[ci] as Chapter;
  const ids = new Set(chapter.sections.map((s) => s.id));
  const files = new Set(draft.project.chapters.flatMap((c) => c.sections.map((s) => s.file)));
  const slug = slugify(HUD_SECTION_TITLE);
  for (let n = 1; ; n++) {
    const id = n === 1 ? slug : `${slug}-${n}`;
    const file = `chapters/${chapter.id}/${id}.json`;
    if (!ids.has(id) && !files.has(file)) return { id, file };
  }
}

/**
 * Cria o slide e a seção do HUD no capítulo `ci` (no rascunho) e aponta o `Chapter.hud`. Devolve o ID do slide.
 * Recusa se o capítulo já tem HUD.
 */
function createHudIn(draft: DraftDoc, ci: number, ctx: ApplyContext): SlideId {
  const chapter = draft.project.chapters[ci] as Draft<Chapter>;
  if (chapter.hud) throw new CommandError('Este capítulo já tem HUD: edite em Jogo › HUD do Capítulo.');
  const id = newSlideId(chapter.id, () => ctx.newUlid());
  // sem fundo: no jogo o HUD é uma SOBREPOSIÇÃO (o render não desenha o fundo dele); a miniatura dele fica preta
  const slide: Slide = {
    id,
    name: HUD_SLIDE_NAME,
    kind: 'system',
    hidden: true,
    background: { type: 'none' },
    objects: [],
    advance: { onClick: false },
  };
  draft.slides[id] = slide;
  // a seção "HUD" VAZIA que sobrou de um HUD excluído (a exclusão tira só o slide) é reaproveitada: recriar o HUD não
  // deixa "HUD (0)" e "HUD (1)" na faixa (achado do verificador da L08)
  const empty = emptyHudSection(draft, ci);
  if (empty >= 0) {
    (chapter.sections[empty] as Draft<Chapter['sections'][number]>).slides = [id];
    syncSectionCopiesAt(draft, ci, empty);
  } else {
    const { id: section, file } = hudSectionIdentity(draft, ci);
    chapter.sections = [...chapter.sections, { id: section, title: HUD_SECTION_TITLE, file, slides: [id] }];
    draft.loaded[sectionKey(chapter.id, section)] = true;
    syncSectionCopiesAt(draft, ci, chapter.sections.length - 1);
  }
  chapter.hud = { slide: id };
  return id;
}

/** A última seção "HUD" vazia (e lida) do capítulo `ci`, ou −1. */
function emptyHudSection(draft: DraftDoc, ci: number): number {
  const chapter = draft.project.chapters[ci] as Chapter;
  for (let si = chapter.sections.length - 1; si >= 0; si--) {
    const s = chapter.sections[si] as Chapter['sections'][number];
    if (s.title === HUD_SECTION_TITLE && s.slides.length === 0 && draft.loaded[sectionKey(chapter.id, s.id)]) return si;
  }
  return -1;
}

// ---------------------------------------------------------------------------------------------
// Criar o HUD do capítulo
// ---------------------------------------------------------------------------------------------

export interface CreateHudArgs {
  chapter: ChapterId;
  /** Objetos que já nascem no HUD (IDs NOVOS são dados aqui; referências entre eles acompanham). */
  objects?: readonly SceneObject[];
}

/** **HUD do Capítulo (placar, vida, mochila)…** quando o capítulo ainda não tem: o slide do HUD vira o ativo. */
export const createHud = defineCommand<CreateHudArgs>({
  id: 'hud.create',
  label: 'Criar o HUD do Capítulo',
  apply(draft, args, ctx) {
    const ci = chapterIndexOf(draft, args.chapter);
    const id = createHudIn(draft, ci, ctx);
    let objects: ObjectId[] = [];
    if (args.objects?.length) {
      const { copies } = duplicateObjects(args.objects, id, () => ctx.newUlid());
      insertObjects(draft, id, { parent: null }, copies);
      objects = copies.map((o) => o.id);
    }
    return { slide: id, slides: [id], objects };
  },
});

// ---------------------------------------------------------------------------------------------
// Ocultar o HUD do capítulo / Mostrar o HUD neste slide
// ---------------------------------------------------------------------------------------------

export interface SetSlidesHudArgs {
  slides: readonly SlideId[];
  /** `'hide'` = Ocultar o HUD do capítulo; `'show'` = Mostrar o HUD neste slide (minigame); `null` = o padrão. */
  hud: 'hide' | 'show' | null;
}

/** `Slide.hud` em vários slides (uma entrada). O próprio slide do HUD e os layouts recusam. */
export const setSlidesHud = defineCommand<SetSlidesHudArgs>({
  id: 'hud.setSlides',
  label: (a) =>
    a.hud === 'hide' ? 'Ocultar o HUD do capítulo' : a.hud === 'show' ? 'Mostrar o HUD neste slide' : 'Mostrar o HUD',
  apply(draft, args) {
    const base = baseDoc(draft);
    const ids = [...new Set(args.slides)];
    if (!ids.length) throw new CommandError('Escolha os slides.');
    let changed = 0;
    for (const id of ids) {
      if (layoutOfSlide(id) !== null) throw new CommandError('O HUD é do capítulo: escolha slides, não um layout.');
      requireLoaded(draft, id);
      if (base.project.chapters.some((c) => c.hud?.slide === id))
        throw new CommandError('Este slide é o próprio HUD do capítulo.');
      const cur = base.slides[id]?.hud;
      if ((cur ?? null) === args.hud) continue;
      const ds = draft.slides[id] as Draft<Slide>;
      if (args.hud === null) delete ds.hud;
      else ds.hud = args.hud;
      changed++;
    }
    if (!changed) throw new CommandError('Nada mudou: os slides já estão assim.');
  },
});

// ---------------------------------------------------------------------------------------------
// Mover para o HUD (objetos de um layout de jogo)
// ---------------------------------------------------------------------------------------------

export interface MoveLayoutObjectsToHudArgs {
  layout: LayoutId;
  ids: readonly ObjectId[];
  /** O capítulo cujo HUD recebe (criado na mesma entrada, se faltar). */
  chapter: ChapterId;
}

/**
 * Os objetos do layout (e os filhos) passam para o HUD do capítulo — mesma posição no palco, IDs novos (o prefixo é
 * o slide do HUD, onde eles passam a morar). Saem do layout pela regra do Slide Mestre (vagas, entradas e sobrescritas
 * juntas; recusa se um slide anima/aciona o objeto). Uma entrada.
 */
export const moveLayoutObjectsToHud = defineCommand<MoveLayoutObjectsToHudArgs>({
  id: 'hud.moveFromLayout',
  label: 'Mover para o HUD',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const layout = (base.project.layouts ?? []).find((l) => l.id === args.layout) as LayoutDef | undefined;
    if (!layout) throw new CommandError(`O layout ${args.layout} não existe.`);
    const want = new Set(args.ids);
    // só os de CIMA da seleção (um filho de um grupo escolhido vai junto com o grupo)
    const top: SceneObject[] = [];
    const under = new Set<ObjectId>();
    forEachObject(layout.objects ?? [], (o, ancestors) => {
      if (ancestors.some((a) => under.has(a.id))) {
        under.add(o.id);
        return;
      }
      if (want.has(o.id)) {
        top.push(o as SceneObject);
        under.add(o.id);
      }
    });
    if (!top.length) throw new CommandError('Os objetos não estão neste layout.');
    const ci = chapterIndexOf(draft, args.chapter);
    // sai do layout primeiro (as recusas dele valem antes de o HUD nascer)
    removeLayoutObjects.apply(draft, { layout: args.layout, ids: top.map((o) => o.id) }, ctx);
    const chapter = draft.project.chapters[ci] as Draft<Chapter>;
    let hud = chapter.hud?.slide ?? null;
    if (hud === null) hud = createHudIn(draft, ci, ctx);
    else requireLoaded(draft, hud);
    const { copies } = duplicateObjects(top, hud, () => ctx.newUlid());
    insertObjects(draft, hud, { parent: null }, copies);
    ctx.warn(
      `${top.length > 1 ? `${top.length} objetos foram` : 'O objeto foi'} para o HUD do capítulo: agora aparece${
        top.length > 1 ? 'm' : ''
      } em todos os slides dele (menos nos que ocultam o HUD).`,
    );
  },
});

// ---------------------------------------------------------------------------------------------
// Componentes de ESTADO (Barra, Temporizador/QTE, Inventário, Deck/Loja)
// ---------------------------------------------------------------------------------------------

/** Tabela que o componente cria (se faltar) e cujo conteúdo/colunas ele escreve (a tabela de itens embutida). */
export interface StateTable {
  id: string;
  /** Forma do arquivo (padrão: objeto por chave); lista = linhas com o campo-chave `key`. */
  shape?: 'object' | 'list';
  key?: string;
  description?: string;
  columns?: TableColumn[];
  value: JsonValue;
  /**
   * Campos que o formulário controla numa linha que JÁ existe (os outros — colunas feitas em Dados, "Desc" da carta… —
   * ficam como estão). Padrão: os nomes de `columns`, senão todos os campos das linhas de `value`. Linha NOVA entra
   * inteira (`value`).
   */
  fields?: readonly string[];
}

/**
 * O que um componente de estado gera ALÉM do `ComponentOutput` da L07 (dados puros; marcadores `#root`,
 * `#part:<nome>` e `#slide:new` trocados pelos IDs reais depois da raiz aplicada).
 */
export interface StateExtras {
  /**
   * Tabelas: criadas se faltarem (o conteúdo e as colunas do formulário); se JÁ existem, MESCLADAS — as colunas que
   * faltam entram, numa linha existente só os `fields` mudam, linhas novas entram e sai só a linha que o formulário
   * mostrava e a pessoa tirou (nada feito em Dados some em silêncio).
   */
  tables?: readonly StateTable[];
  /**
   * Capacidade (`max`) da lista DO componente: a variável `name` cujo "Itens de" é `table` (as N casas da grade do
   * Inventário — a lista acompanha). Outra variável não muda.
   */
  listMax?: { name: string; table: string; max: number };
  /**
   * W19 (autor-01): a lista que JÁ existe (criada em Jogo › Variáveis antes do Inventário — o natural num jogo grande)
   * e não tem "Itens de" passa a ter a tabela do componente (`itemTable`). Antes ela continuava sem tabela: o "Dar
   * item"/"Tem o item…" não ofereciam os itens e a Mochila mostrava a imagem-base, sem nome. Uma lista que já tem OUTRA
   * tabela não muda.
   */
  listTable?: { name: string; table: string };
  /**
   * Variáveis que o componente cria (se faltarem; nunca alteradas) — as que precisam de `itemTable` (o `variables.add`
   * do `ComponentOutput` confere a tabela no documento de ANTES: a tabela criada no mesmo gesto ainda não existe lá).
   */
  variables?: readonly VariableDef[];
  /** "Avançar após N s para…" do slide da raiz (o 1º temporizador — o MESMO da L06, `logic.setAdvanceTarget`). */
  advance?: AdvanceTargetArg;
  /** Minigame declarado no projeto (criado; ou trocado, mantendo as chaves da config que o formulário não dá). */
  moduleDecl?: ModuleDecl;
  /** `Slide.module` do slide da raiz (`null` = tira). */
  module?: ModuleRef | null;
  /** `Slide.hud` do slide da raiz (`null` = o padrão). */
  slideHud?: 'hide' | 'show' | null;
  /**
   * Botão que mora no HUD DO CAPÍTULO do slide `chapterOf` (o HUD é criado na mesma entrada, se faltar) — a mochila
   * que abre o Inventário. Marcado com `component.part` (o mesmo `type` do componente): regenerar acha e troca SÓ as
   * chaves que mudaram; `null` = tira.
   */
  hudButton?: { chapterOf: SlideId; object: SceneObject } | null;
}

/** A saída de um componente de estado: a da L07 + `state`. */
export type StateComponentOutput = ComponentOutput & { state?: StateExtras };

export interface ApplyStateComponentArgs extends ApplyComponentArgs {
  base: StateComponentOutput | null;
  next: StateComponentOutput;
}

/**
 * Prefixo do marcador de um objeto DENTRO de uma parte (`#sub:slot-1/Imagem` — a imagem dentro da casa 1 da Loja): o
 * `components.apply` da L07 só troca os marcadores das partes diretas; estes são trocados aqui ANTES (o mesmo ID do
 * filho de mesmo nome na parte que já existe, ou um ID novo).
 */
export const SUB_REF_PREFIX = '#sub:';

/** Marcador de um filho de parte (`#sub:<parte>/<nome do filho>`). */
export function subRef(part: string, child: string): string {
  return `${SUB_REF_PREFIX}${part}/${child}`;
}

/** Os marcadores `#sub:` de uma saída → IDs (os que já existem na raiz `old`, ou novos). */
function subIdMap(
  outputs: readonly (ComponentOutput | null)[],
  old: ReadonlyObject | null,
  slide: SlideId,
  newUlid: () => string,
): Map<string, string> {
  const map = new Map<string, string>();
  const oldParts = partsOf(old);
  const visit = (v: unknown): void => {
    if (typeof v === 'string') {
      if (!v.startsWith(SUB_REF_PREFIX) || map.has(v)) return;
      const [part, ...rest] = v.slice(SUB_REF_PREFIX.length).split('/');
      const name = rest.join('/');
      let found: string | null = null;
      const p = part !== undefined ? oldParts.get(part) : undefined;
      if (p)
        forEachObject(
          [p as unknown as SceneObject],
          (o) => void (found ??= o.name === name && o.id !== p.id ? o.id : null),
        );
      map.set(v, found ?? newObjectId(slide, newUlid));
      return;
    }
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(visit);
  };
  for (const out of outputs) if (out) visit(out.root);
  return map;
}

/** Troca os marcadores (strings exatas) em qualquer profundidade. */
function resolveMarkers<T>(value: T, map: ReadonlyMap<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

/** As chaves de topo de um objeto (sem os filhos). */
function topKeys(o: SceneObject | ReadonlyObject): Record<string, unknown> {
  const { children: _c, ...rest } = o as unknown as Record<string, unknown> & { children?: unknown };
  void _c;
  return rest;
}

/**
 * O botão do componente (`type` + parte, com o MESMO clique — dois Inventários no capítulo têm duas mochilas) já no
 * HUD, ou `null`.
 */
function hudButtonIn(draft: DraftDoc, hud: SlideId, type: string, part: string, click: unknown): ReadonlyObject | null {
  if (!draft.slides[hud]) return null;
  let hit: ReadonlyObject | null = null;
  walkObjects(draft, hud, (o) => {
    if (hit || o.component?.type !== type || o.component.part !== part) return;
    if (deepEqual(o.on?.click ?? null, click ?? null)) hit = o;
  });
  return hit;
}

/** Valor simples (sem proxy do Immer) de algo do rascunho. */
function plainOf<T>(v: T): T {
  return isDraft(v) ? (current(v as Draft<T>) as T) : v;
}

/**
 * As linhas (chave → campos) de um valor de tabela; `null` = o formulário não sabe mesclar (nem lista de linhas nem
 * objeto por chave, uma entrada que não é linha ou chave repetida — mesclar perderia alguma coisa).
 */
function rowsByKey(key: string | undefined, value: JsonValue): Map<string, Record<string, JsonValue>> | null {
  if (typeof value !== 'object' || value === null) return null;
  const entries = Array.isArray(value) ? value.length : Object.keys(value).length;
  const out = new Map<string, Record<string, JsonValue>>();
  for (const { key: k, row } of tableRows({ ...(key ? { key } : {}) }, value)) {
    if (out.has(k)) return null;
    out.set(k, row);
  }
  return out.size === entries ? out : null;
}

/**
 * Escreve a tabela do componente numa tabela que JÁ existe, MESCLANDO (achado do verificador da L08: o Inventário que
 * adotava a tabela "itens" trocava a tabela inteira e as colunas feitas em Dados sumiam sem aviso): as colunas do
 * componente que faltam entram no fim (as outras ficam como estão); numa linha que já existe só os campos do formulário
 * (`fields`) mudam; linha nova entra inteira; sai só a linha que o formulário MOSTRAVA (a da saída relida `old`;
 * componente novo sobre tabela existente: o formulário mostrava a tabela toda) e a pessoa tirou. A ordem das linhas é
 * a do formulário; as que ele não conhecia (criadas em Dados depois de abrir) ficam no fim.
 */
function mergeStateTable(draft: DraftDoc, t: StateTable, old: StateTable | null): void {
  const def = draft.project.tables.find((d) => d.id === t.id) as Draft<TableDef>;
  const keyField = Array.isArray(t.value) ? (def.key ?? t.key ?? 'key') : undefined;
  const cur = plainOf(draft.data[t.id]) as JsonValue;
  const curRows = rowsByKey(keyField, cur);
  const nextRows = rowsByKey(keyField, t.value) ?? new Map<string, Record<string, JsonValue>>();
  if (!curRows || Array.isArray(cur) !== Array.isArray(t.value))
    throw new CommandError(
      `A tabela "${t.id}" tem um formato que o formulário não sabe juntar (linhas repetidas ou diferentes): ajuste em Dados ou escolha outra tabela.`,
    );
  const shown = old ? rowsByKey(keyField, old.value) : curRows;
  const fields = t.fields ?? t.columns?.map((c) => c.name) ?? [...new Set([...nextRows.values()].flatMap(Object.keys))];
  const rows: [string, Record<string, JsonValue>][] = [];
  for (const [k, row] of nextRows) {
    const was = curRows.get(k);
    if (!was) {
      rows.push([k, row]);
      continue;
    }
    const merged: Record<string, JsonValue> = { ...was };
    for (const f of fields) {
      if (f === keyField) continue;
      if (f in row) merged[f] = row[f] as JsonValue;
      else delete merged[f];
    }
    rows.push([k, merged]);
  }
  for (const [k, row] of curRows) if (!nextRows.has(k) && !shown?.has(k)) rows.push([k, row]);
  const value: JsonValue = Array.isArray(cur) ? rows.map(([, r]) => r) : Object.fromEntries(rows);
  if (!deepEqual(cur, value)) draft.data[t.id] = castDraft(value);
  if (t.columns?.length) {
    const have = plainOf(def.columns);
    const missing = t.columns.filter((c) => !have?.some((h) => h.name === c.name));
    if (missing.length) def.columns = castDraft([...(have ?? []), ...missing]);
  }
}

/**
 * **Componente de estado** (Barra, Temporizador/QTE, Inventário, Deck/Loja): o `components.apply` da L07 + os extras
 * (`StateExtras`), numa entrada. Ordem: tabelas → variáveis com `itemTable` → a raiz e as partes (L07) → o slide da
 * raiz (avançar, minigame, HUD oculto) → o botão no HUD. Regenerar escreve SÓ os extras que mudaram entre a saída
 * relida (`base`) e a do formulário (`next`).
 */
export const applyStateComponent = defineCommand<ApplyStateComponentArgs>({
  id: 'components.applyState',
  label: (a) => a.label ?? (a.root ? 'Editar Componente' : 'Inserir Componente'),
  apply(draft, args, ctx): Selection {
    const nextState = args.next.state ?? {};
    const baseState = args.base?.state ?? null;
    const changed = <K extends keyof StateExtras>(k: K): boolean =>
      nextState[k] !== undefined && (!baseState || !deepEqual(baseState[k], nextState[k]));
    // 1. tabelas (antes das expressões e das variáveis que as citam)
    if (changed('tables'))
      for (const t of nextState.tables ?? []) {
        const old = baseState?.tables?.find((b) => b.id === t.id);
        if (old && deepEqual(old, t)) continue;
        if (!draft.project.tables.some((d) => d.id === t.id)) {
          createTable.apply(
            draft,
            {
              id: t.id,
              value: t.value,
              ...(t.shape ? { shape: t.shape } : {}),
              ...(t.key ? { key: t.key } : {}),
              ...(t.columns ? { columns: t.columns } : {}),
              ...(t.description ? { description: t.description } : {}),
            },
            ctx,
          );
          continue;
        }
        requireTable(draft, t.id);
        mergeStateTable(draft, t, old ?? null);
      }
    // 2. variáveis com `itemTable` (o `variables.add` confere no documento de ANTES)
    for (const v of nextState.variables ?? []) {
      if (draft.project.variables.some((x) => x.name === v.name)) continue;
      const problem = variableNameProblem(draft.project as EditorDoc['project'], v.name);
      if (problem) throw new CommandError(problem);
      if (v.itemTable !== undefined && !draft.project.tables.some((t) => t.id === v.itemTable))
        throw new CommandError(`A tabela "${v.itemTable}" não existe.`);
      draft.project.variables = [...draft.project.variables, castDraft({ ...v })];
    }
    // 2a. W19 (autor-01): a lista que já existia, sem "Itens de", fica ligada à tabela do componente (antes do 2b)
    if (changed('listTable')) {
      const lt = nextState.listTable as NonNullable<StateExtras['listTable']>;
      const v = draft.project.variables.find((x) => x.name === lt.name);
      if (v && v.type === 'list' && v.itemTable === undefined) {
        if (!draft.project.tables.some((t) => t.id === lt.table))
          throw new CommandError(`A tabela "${lt.table}" não existe.`);
        v.itemTable = lt.table;
      }
    }
    // 2b. a capacidade da lista do componente acompanha as casas (só a lista com "Itens de" = a tabela dele)
    if (changed('listMax')) {
      const lm = nextState.listMax as NonNullable<StateExtras['listMax']>;
      const v = draft.project.variables.find((x) => x.name === lm.name);
      if (v && v.type === 'list' && v.itemTable === lm.table && v.max !== lm.max) v.max = lm.max;
    }
    // 3. a raiz e as partes (a L07: inserir, regenerar com a mescla em 3 vias, escolhas, cliques…); os filhos de
    // parte (`#sub:`) já com o ID real
    const oldRoot = args.root ? readObject(draft, args.slide, args.root) : null;
    const subs = subIdMap([args.base, args.next], oldRoot, args.slide, ctx.newUlid);
    const applied: ApplyComponentArgs = subs.size
      ? {
          ...args,
          base: args.base ? resolveMarkers(args.base, subs) : null,
          next: resolveMarkers(args.next, subs),
        }
      : args;
    const sel = applyComponent.apply(draft, applied, ctx) as Selection;
    const slide = sel.slide as SlideId;
    const rootId = sel.objects[0] as ObjectId;
    const root = readObject(draft, slide, rootId);
    const map = new Map<string, string>([[ROOT_REF, rootId]]);
    if (!args.root && args.next.newSlide) map.set(NEW_SLIDE_REF, slide);
    for (const [name, o] of partsOf(root)) map.set(`${PART_REF_PREFIX}${name}`, o.id);
    const next = resolveMarkers(nextState, map);
    const base = baseState ? resolveMarkers(baseState, map) : null;
    const differs = <K extends keyof StateExtras>(k: K): boolean =>
      next[k] !== undefined && (!base || !deepEqual(base[k], next[k]));
    // 4. o slide da raiz
    if (differs('advance')) setAdvanceTarget.apply(draft, { slide, target: next.advance as AdvanceTargetArg }, ctx);
    if (differs('moduleDecl')) {
      const decl = next.moduleDecl as ModuleDecl;
      const list = draft.project.modules ?? (draft.project.modules = []);
      const i = list.findIndex((m) => m.id === decl.id);
      if (i < 0) list.push(castDraft(structuredClone(decl)));
      else {
        const cur = list[i] as Draft<ModuleDecl>;
        if (cur.entry !== decl.entry)
          throw new CommandError(`Já existe outro minigame com o nome "${decl.id}": escolha outro nome.`);
        const config = { ...((cur.config ?? {}) as Record<string, JsonValue>), ...(decl.config ?? {}) };
        if (!deepEqual(cur.config ?? null, config)) cur.config = castDraft(config);
        if (decl.title !== undefined && cur.title !== decl.title) cur.title = decl.title;
      }
    }
    if (differs('module')) {
      // o `logic.setSlideModule` confere o minigame no documento de ANTES (o declarado neste gesto ainda não está lá)
      const m = next.module ?? null;
      const s = draft.slides[slide] as Draft<Slide>;
      if (!m) delete s.module;
      else {
        if (!(draft.project.modules ?? []).some((d) => d.id === m.module))
          throw new CommandError(`O minigame "${m.module}" não está no projeto.`);
        if (m.checkpoint !== undefined && !locateSlide(draft.project as Project, m.checkpoint))
          throw new CommandError('O slide do checkpoint não existe.');
        if (!deepEqual(s.module ?? null, m)) s.module = castDraft(structuredClone(m));
      }
    }
    if (differs('slideHud')) {
      const s = draft.slides[slide] as Draft<Slide>;
      if (next.slideHud === null) delete s.hud;
      else s.hud = next.slideHud as 'hide' | 'show';
    }
    // 5. o botão no HUD do capítulo
    if (next.hudButton !== undefined && (!base || !deepEqual(base.hudButton, next.hudButton))) {
      const type = (args.next.root.component?.type ?? '') as string;
      const want = next.hudButton;
      const anchor = want?.chapterOf ?? base?.hudButton?.chapterOf ?? slide;
      const place = locateSlide(draft.project as Project, anchor);
      if (!place) throw new CommandError('O capítulo do componente não existe.');
      const ci = place.ci;
      const chapter = draft.project.chapters[ci] as Draft<Chapter>;
      const part = (want?.object.component?.part ?? base?.hudButton?.object.component?.part ?? 'hud-button') as string;
      let hud = chapter.hud?.slide ?? null;
      if (hud) requireLoaded(draft, hud);
      // regenerar acha o botão pelo clique RELIDO (o da saída `base`); componente novo sempre põe um botão novo
      const was = base?.hudButton?.object;
      const old = hud && was ? hudButtonIn(draft, hud, type, part, was.on?.click) : null;
      if (!want) {
        if (old && hud) deleteObjects.apply(draft, { slide: hud, ids: [old.id] }, ctx);
      } else if (!old) {
        if (hud === null) hud = createHudIn(draft, ci, ctx);
        const obj = { ...want.object, id: newObjectId(hud, ctx.newUlid) } as SceneObject;
        insertObjects(draft, hud, { parent: null }, [obj]);
      } else if (hud) {
        const b = base?.hudButton?.object;
        const n = topKeys(want.object);
        const o = topKeys(old);
        const patch: Record<string, unknown> = {};
        for (const k of new Set([...Object.keys(n), ...Object.keys(b ? topKeys(b) : {})])) {
          if (k === 'id' || k === 'kind' || k === 'children') continue;
          if (b && deepEqual((topKeys(b) as Record<string, unknown>)[k], n[k])) continue;
          if (deepEqual(o[k], n[k])) continue;
          patch[k] = n[k];
        }
        if (Object.keys(patch).length) patchObject(draft, hud, old.id, patch);
      }
    }
    return sel;
  },
});

// ---------------------------------------------------------------------------------------------
// Contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'hud.create': (f) => [{ chapter: f.chapter }],
  'hud.setSlides': (f) => [
    { slides: [f.slide], hud: 'hide' },
    { slides: [f.slide, f.otherSlide], hud: 'show' },
  ],
  // o projeto sintético do contrato não tem layout de jogo (o caso tem teste próprio — test/hud-commands.test.ts)
  'hud.moveFromLayout': 'skip',
  'components.applyState': (f) => [
    // Barra: a raiz é o próprio controle `meter` (sem extras)
    {
      slide: f.slide,
      root: null,
      base: null,
      next: {
        root: {
          id: ROOT_REF,
          name: 'Barra',
          kind: 'control',
          x: 20,
          y: 20,
          w: 300,
          h: 36,
          control: { type: 'meter', value: 'money', max: '10', fill: { type: 'solid', color: '#C00000' } },
          component: { type: 'meter', version: 1 },
        },
      },
    },
    // Temporizador/QTE + tabela + lista com `itemTable` + botão no HUD (o HUD nasce na mesma entrada)
    {
      slide: f.slide,
      root: null,
      base: null,
      next: {
        root: {
          id: ROOT_REF,
          name: 'Temporizador',
          kind: 'group',
          x: 20,
          y: 80,
          w: 300,
          h: 20,
          component: { type: 'timer', version: 1 },
          children: [
            {
              id: `${PART_REF_PREFIX}bar`,
              name: 'Barra de tempo',
              kind: 'control',
              x: 0,
              y: 0,
              w: 300,
              h: 20,
              control: {
                type: 'meter',
                value: 'max(0, 3000 - slideTime())',
                max: '3000',
                fill: { type: 'solid', color: '#FFC000' },
              },
              component: { type: 'timer', version: 1, part: 'bar' },
            },
          ],
        },
        state: {
          advance: { kind: 'slide', ms: 3000, slide: f.otherSlide },
          tables: [
            {
              id: 'itens_contrato',
              columns: [
                { name: 'nome', type: 'string' },
                { name: 'imagem', type: 'asset' },
              ],
              value: { chave: { nome: 'Chave', imagem: f.asset } },
            },
          ],
          variables: [
            { name: 'Itens_contrato', type: 'list', initial: [], scope: 'series', itemTable: 'itens_contrato' },
          ],
          hudButton: {
            chapterOf: f.slide,
            object: {
              id: 'x',
              name: 'Mochila',
              kind: 'shape',
              x: 880,
              y: 10,
              w: 66,
              h: 66,
              geometry: { preset: 'roundRect' },
              fill: { type: 'solid', color: '#1F2A44' },
              ui: true,
              on: { click: [{ do: 'call', slide: f.otherSlide }] },
              component: { type: 'timer', version: 1, part: 'hud-button' },
            },
          },
        },
      } satisfies StateComponentOutput,
    },
  ],
};
