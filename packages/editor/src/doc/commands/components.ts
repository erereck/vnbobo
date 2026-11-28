/**
 * Comandos dos COMPONENTES POR FORMULÁRIO (dono: L07 — PLANO_F6 L07; F6_DESENHO §D2.5 e §D6; FORMATO §5.9.6).
 *
 * Um componente é um GERADOR de dados comuns (objetos, ações, condições, escolhas, variáveis, um slide de modelo):
 * o formulário (`src/components/**`) calcula a SAÍDA (`ComponentOutput`, dados puros) e estes comandos a aplicam ao
 * documento — o jogo nunca sabe que houve um componente (a marca `ObjectBase.component` é inerte). PURO (`src/doc/`).
 *
 * - **`components.apply`** — Inserir (raiz nova), Editar Componente… (REGENERAR a raiz marcada) e "aplicar sobre o
 *   objeto selecionado" (o Ponto de save na lixeira: a raiz é um objeto comum que passa a ter a marca).
 *   Regenerar é uma MESCLA EM 3 VIAS por chave de topo de cada parte (casadas pelo `component.part`): `base` = o que o
 *   gerador dá com os valores RELIDOS das partes; `next` = o que ele dá com os valores do formulário; o documento
 *   recebe SÓ as chaves em que `base` e `next` diferem — tudo o que o autor mexeu à mão (a cor da tecla 1, a posição de
 *   uma opção, o estilo do texto) fica, a não ser que o formulário tenha mudado AQUELA chave. "OK sem mexer" = `base`
 *   igual a `next` = nenhuma escrita (nenhuma entrada na história, documento idêntico — PLANO_F6 L07 (g)).
 *   Partes novas entram com ID novo; partes que o gerador não dá mais saem pelo `object.delete` (animações, escolhas e
 *   zona de toque que apontavam para elas saem junto); objetos SEM marca de parte dentro do grupo (o autor pôs) ficam.
 *   O `text` de uma parte é mesclado mais fundo (`mergeText`: trecho a trecho, propriedade a propriedade) — mudar só o
 *   texto pelo formulário não leva a cor posta à mão, e mudar só a cor não desfaz o texto mudado no palco.
 *   Um GRUPO do autor que vira a raiz (o Ponto de save num grupo selecionado) volta na saída com os filhos dele, sem
 *   marca de parte: eles ficam como estão (só as chaves de topo da raiz mudam).
 *   As escolhas do slide que não são do componente continuam no menu (junto com as dele, na ordem visual).
 * - **`components.convert`** — **Converter em Formas**: tira a marca da raiz e das partes; ficam os objetos comuns.
 *
 * As regras do `ui` e do menu (docs/EDITOR.md §11.4) vêm dos comandos do E11 chamados DENTRO deste (`setChoices` para
 * as Escolhas, `setInteractions` para o clique de outro objeto); variáveis novas pelo `variables.add` (o mesmo
 * conferidor de nome); o slide de modelo pelo `slide.new` + `syncSectionCopiesAt`. Um desfazer desfaz tudo.
 *
 * Referências DENTRO da saída do gerador usam marcadores trocados aqui pelos IDs reais: `#root` (a raiz),
 * `#part:<nome>` (uma parte — o mesmo ID da parte de mesmo nome na raiz existente, ou um ID novo) e `#slide:new` (o
 * slide de modelo criado). O gerador nunca inventa ID.
 */
import type { Draft } from 'immer';
import type { Action, Color, Fill, ObjectId, SceneObject, Slide, SlideId, SlideKind, TextBody } from '@vnbobo/format';
import {
  baseDoc,
  CommandError,
  defineCommand,
  requireLoaded,
  type ApplyContext,
  type ContractSamples,
} from '../command.ts';
import { newObjectId } from '../ids.ts';
import { placeOf, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import {
  insertObjects,
  patchObject,
  rawSlide,
  readObject,
  reorderObjectsIn,
  type ReadonlyObject,
} from '../slide-view.ts';
import { RULE_MESSAGES, setChoices, setInteractions } from './actions.ts';
import { TEXT_FONT_SUBSTITUTION } from './insert.ts';
import { deleteObjects } from './objects.ts';
import { newSlide, syncSectionCopiesAt } from './slides.ts';
import { deepEqual } from './text.ts';
import { addVariable, type AddVariableArgs } from './variables.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------------------------
// Marcadores e saída do gerador
// ---------------------------------------------------------------------------------------------

/** Marcador da RAIZ do componente na saída do gerador. */
export const ROOT_REF = '#root';
/** Prefixo do marcador de uma PARTE (`#part:key-1`). */
export const PART_REF_PREFIX = '#part:';
/** Marcador do slide de modelo criado pelo componente (`ComponentOutput.newSlide`). */
export const NEW_SLIDE_REF = '#slide:new';

/** Marcador da parte `name` (o comando troca pelo ID real). */
export function partRef(name: string): string {
  return `${PART_REF_PREFIX}${name}`;
}

/** Variável que o componente precisa (criada se faltar; nunca alterada). */
export type ComponentVariable = AddVariableArgs;

/**
 * O que um gerador devolve (dados puros). Só `root` é obrigatório; o resto é opcional e só é escrito quando muda entre
 * `base` e `next` (regenerar) ou sempre (novo).
 */
export interface ComponentOutput {
  /**
   * A RAIZ com a marca `component` (sem `part`) e, se for um grupo, as PARTES (filhos com `component.part`, IDs
   * `#part:<nome>`). ID da raiz: `#root`. Filhos sem `part` não são aceitos (o gerador marca tudo o que cria), a não
   * ser os que JÁ são filhos da raiz no documento (o grupo do autor que vira a raiz — ficam como estão).
   */
  root: SceneObject;
  /** Escolhas do slide (`items` com marcadores de parte); `null` = tira; ausente = não mexe. */
  choices?: { items: readonly string[]; wrap?: boolean; disabledColor?: Color } | null;
  /** Variáveis que o componente usa (criadas se não existirem). */
  variables?: readonly ComponentVariable[];
  /** Ações acrescentadas ao "Ao entrar" de OUTROS slides (o `checkpoint` no começo da cena), sem repetir. */
  enterActions?: readonly { slide: SlideId; actions: readonly Action[] }[];
  /** Nova lista de clique de OUTRO objeto do slide (o gatilho do Game over), com as regras do `ui` e do menu. */
  clicks?: readonly { object: ObjectId; click: readonly Action[] }[];
  /** O componente mora num slide NOVO (a tela de derrota a partir do modelo), criado logo depois de `after`. */
  newSlide?: { after: SlideId; name?: string; kind?: SlideKind; background?: Fill; hidden?: boolean };
  /** O slide deixa de ser "Ao tocar em qualquer lugar" (teclado num slide de fala: tocar fora não avança). */
  kiosk?: boolean;
  /**
   * Avisos ao autor (pt-BR), mostrados depois do OK como os do E11: o que o componente tirou do objeto (a ida a outro
   * slide do clique que vira Ponto de save), a Escolha que ficou por cima de outro objeto. Ao regenerar, só os que a
   * saída com os valores relidos (`base`) não tinha.
   */
  warnings?: readonly string[];
}

export interface ApplyComponentArgs {
  /** Slide da raiz existente, ou onde inserir a nova (com `next.newSlide`, o slide do GATILHO). */
  slide: SlideId;
  /** Raiz existente (regenerar, ou objeto comum que vira a raiz); `null` = componente novo. */
  root: ObjectId | null;
  /** Saída do gerador com os valores RELIDOS (base da mescla); `null` = sem base (novo; objeto comum = ele mesmo). */
  base: ComponentOutput | null;
  /** Saída do gerador com os valores do formulário. */
  next: ComponentOutput;
  /** Rótulo da história ("Inserir Teclado de senha", "Editar Componente"). */
  label?: string;
  /** Onde inserir a raiz nova na raiz do slide (padrão: por cima de tudo). */
  index?: number;
}

// ---------------------------------------------------------------------------------------------
// Leitura de componentes (também da interface)
// ---------------------------------------------------------------------------------------------

/** A marca é de RAIZ (sem `part`)? */
export function isComponentRoot(o: Pick<SceneObject, 'component'> | ReadonlyObject | null | undefined): boolean {
  return !!o?.component && o.component.part === undefined;
}

/** As PARTES diretas de uma raiz (filhos com `component.part`), por nome. */
export function partsOf(root: ReadonlyObject | SceneObject | null | undefined): Map<string, ReadonlyObject> {
  const out = new Map<string, ReadonlyObject>();
  if (!root || root.kind !== 'group') return out;
  for (const c of root.children) {
    const p = c.component?.part;
    if (p !== undefined && !out.has(p)) out.set(p, c as ReadonlyObject);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Mescla em 3 vias
// ---------------------------------------------------------------------------------------------

/** Chaves que a mescla nunca troca por patch. */
const FIXED_KEYS = new Set(['id', 'kind', 'children']);

type Rec = Readonly<Record<string, unknown>>;
/** Mescla em 3 vias de um valor: onde `base` e `next` são iguais, o de `old`; senão, o de `next` (ou mais fundo). */
type Merge3 = (old: unknown, base: unknown, next: unknown) => unknown;

const isRecord = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

/** Registro chave a chave (cada chave inteira, ou pela mescla mais funda de `deep`). */
function mergeRecord(deep: Readonly<Record<string, Merge3>> = {}): Merge3 {
  return (old, base, next) => {
    if (deepEqual(base, next)) return old;
    if (!isRecord(old) || !isRecord(base) || !isRecord(next)) return next;
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(old), ...Object.keys(base), ...Object.keys(next)])) {
      const f = deep[k];
      const v = f ? f(old[k], base[k], next[k]) : deepEqual(base[k], next[k]) ? old[k] : next[k];
      if (v !== undefined) out[k] = v;
    }
    return out;
  };
}

/** Lista casada por posição (só com o MESMO tamanho nas três); senão, a de `next` inteira. */
function mergeList(item: Merge3): Merge3 {
  return (old, base, next) => {
    if (deepEqual(base, next)) return old;
    if (!Array.isArray(old) || !Array.isArray(base) || !Array.isArray(next)) return next;
    if (old.length !== base.length || base.length !== next.length) return next;
    return next.map((n: unknown, i) => item(old[i], base[i], n));
  };
}

/**
 * Mescla do TEXTO de uma parte (corpo → parágrafos → trechos, cada propriedade inteira): o formulário que muda só o
 * texto de uma opção não leva junto a cor que o autor pôs nela no palco, e o que muda só a cor não desfaz o texto
 * mudado no palco. Com outro número de parágrafos/trechos, o texto do formulário inteiro (como antes).
 */
const mergeText: Merge3 = (() => {
  const run = mergeRecord();
  const paragraph = mergeRecord({ runs: mergeList(run), endStyle: run });
  return mergeRecord({ paragraphs: mergeList(paragraph) });
})();

/** Chaves de topo com mescla mais funda que "a chave inteira". */
const DEEP_KEYS: Readonly<Record<string, Merge3>> = { text: mergeText };

/**
 * As chaves de topo a escrever num objeto existente `old`: onde `base` e `next` diferem, o valor de `next`
 * (`undefined` = tirar) — o `text` de uma forma, mais fundo (`mergeText`); onde são iguais, nada (fica o que está no
 * documento — a mão do autor).
 */
export function mergePatch(old: Rec, base: Rec, next: Rec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(next)]);
  for (const k of keys) {
    if (FIXED_KEYS.has(k)) continue;
    if (deepEqual(base[k], next[k])) continue;
    const deep = DEEP_KEYS[k];
    const v = deep ? deep(old[k], base[k], next[k]) : next[k];
    if (deepEqual(old[k], v)) continue;
    out[k] = v;
  }
  return out;
}

/** Troca os marcadores (strings exatas) em qualquer profundidade. */
function resolveRefs<T>(value: T, map: ReadonlyMap<string, string>): T {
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

/** Recusa de um gerador com defeito (frase do usuário: nada mudou; o detalhe vai entre parênteses). */
function generatorError(detail: string): CommandError {
  return new CommandError(`Não deu para aplicar o componente — nada mudou (${detail}).`);
}

/**
 * Filhos (parte → objeto) de uma raiz da SAÍDA. Um filho sem `part` só é aceito se JÁ é filho da raiz no documento
 * (`keep`): é o grupo do AUTOR que vira a raiz (o Ponto de save ou o Game over num grupo selecionado) — os filhos dele
 * ficam como estão, não são partes.
 */
function outputParts(root: SceneObject | undefined, keep: ReadonlySet<string> = new Set()): Map<string, SceneObject> {
  const out = new Map<string, SceneObject>();
  if (!root || root.kind !== 'group') return out;
  for (const c of root.children) {
    const p = c.component?.part;
    if (p === undefined) {
      if (keep.has(c.id)) continue;
      throw generatorError('uma peça sem nome');
    }
    if (out.has(p)) throw generatorError(`a peça "${p}" aparece duas vezes`);
    out.set(p, c);
  }
  return out;
}

/** Os IDs dos filhos diretos de um objeto do documento (vazio se não é grupo). */
function childIds(o: ReadonlyObject | null): Set<string> {
  const out = new Set<string>();
  if (o?.kind === 'group') for (const c of o.children) out.add(c.id);
  return out;
}

/** As partes de `old` que são DESTE componente (mesmo `type`), por nome. */
function ownParts(old: ReadonlyObject | null, type: string): Map<string, ReadonlyObject> {
  return new Map([...partsOf(old)].filter(([, o]) => o.component?.type === type));
}

/** Os IDs de um objeto e de todos os filhos. */
function subtreeIds(o: ReadonlyObject | null): Set<string> {
  const out = new Set<string>();
  const walk = (x: ReadonlyObject): void => {
    out.add(x.id);
    if (x.kind === 'group') for (const c of x.children) walk(c as ReadonlyObject);
  };
  if (o) walk(o);
  return out;
}

/** O objeto sem os filhos (para comparar/patchear chaves de topo). */
function topOf(o: SceneObject | ReadonlyObject): Record<string, unknown> {
  const { children: _c, ...rest } = o as unknown as Record<string, unknown> & { children?: unknown };
  void _c;
  return rest;
}

/** Acrescenta a substituta livre das famílias de texto usadas (Calibri → Carlito), como o Inserir do E08. */
function addFonts(draft: DraftDoc, objects: readonly SceneObject[]): void {
  const subs = draft.project.fonts.substitutions;
  const add = (font: string | undefined): void => {
    const sub = font ? TEXT_FONT_SUBSTITUTION[font] : undefined;
    if (font && sub && !subs[font]) subs[font] = { ...sub };
  };
  const body = (b: TextBody | undefined): void => {
    for (const p of b?.paragraphs ?? []) for (const s of [...p.runs, ...(p.endStyle ? [p.endStyle] : [])]) add(s.font);
  };
  const visit = (o: SceneObject): void => {
    if (o.kind === 'shape') body(o.text);
    if (o.kind === 'control') add(o.control.style?.font);
    if (o.kind === 'group') o.children.forEach(visit);
  };
  objects.forEach(visit);
}

// ---------------------------------------------------------------------------------------------
// components.apply
// ---------------------------------------------------------------------------------------------

/** Cria o slide de modelo (tela de derrota) depois de `after`; devolve o ID. */
function createTemplateSlide(
  draft: DraftDoc,
  spec: NonNullable<ComponentOutput['newSlide']>,
  ctx: ApplyContext,
): SlideId {
  const place = placeOf(baseDoc(draft).project, spec.after);
  if (!place) throw new CommandError('O slide de referência não existe.');
  const sel = newSlide.apply(draft, { after: spec.after }, ctx) as Selection;
  const id = sel.slide as SlideId;
  const s = draft.slides[id] as Draft<Slide>;
  if (spec.name) s.name = spec.name;
  if (spec.kind) s.kind = spec.kind;
  if (spec.background) s.background = spec.background as Draft<Fill>;
  s.advance = { onClick: false };
  if (spec.hidden) {
    s.hidden = true;
    syncSectionCopiesAt(draft, place.ci, place.si);
  }
  return id;
}

/** Monta o mapa marcador → ID real. */
function idMap(
  slide: SlideId,
  root: ObjectId,
  old: ReadonlyObject | null,
  outputs: readonly (ComponentOutput | null)[],
  newSlideId: SlideId | null,
  newUlid: () => string,
  type: string,
): Map<string, string> {
  const map = new Map<string, string>([[ROOT_REF, root]]);
  if (newSlideId) map.set(NEW_SLIDE_REF, newSlideId);
  const oldParts = ownParts(old, type);
  const keep = childIds(old);
  for (const out of outputs) {
    if (!out) continue;
    for (const p of outputParts(out.root, keep).keys()) {
      const ref = partRef(p);
      if (map.has(ref)) continue;
      map.set(ref, oldParts.get(p)?.id ?? newObjectId(slide, newUlid));
    }
  }
  return map;
}

/**
 * Insere, regenera ou aplica um componente (ver o topo). Recusa sem mudar nada: raiz que não existe, gerador com parte
 * sem nome/repetida, variável com nome inválido, slide não carregado.
 */
export const applyComponent = defineCommand<ApplyComponentArgs>({
  id: 'components.apply',
  label: (a) => a.label ?? (a.root ? 'Editar Componente' : 'Inserir Componente'),
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const next0 = args.next;
    if (!next0.root.component || next0.root.component.part !== undefined) throw generatorError('raiz sem a marca');
    const type = next0.root.component.type;
    // 1. o slide da raiz (o de modelo é criado ANTES, para os marcadores)
    let slide = args.slide;
    let created: SlideId | null = null;
    if (!args.root && next0.newSlide) {
      created = createTemplateSlide(draft, next0.newSlide, ctx);
      slide = created;
    }
    const old = args.root ? readObject(draft, slide, args.root) : null;
    if (args.root && !old) throw new CommandError('O componente não está mais neste slide.');
    const rootId = args.root ?? newObjectId(slide, ctx.newUlid);
    // 2. marcadores → IDs reais (as partes que já existem guardam o ID: referências de fora continuam valendo)
    const map = idMap(slide, rootId, old, [args.base, next0], created, ctx.newUlid, type);
    const next = resolveRefs(next0, map);
    const base = args.base ? resolveRefs(args.base, map) : null;
    // 3. variáveis que faltam (antes dos objetos: os rótulos e as condições as citam)
    const known = new Set(draft.project.variables.map((v) => v.name));
    for (const v of next.variables ?? []) {
      if (known.has(v.name)) continue;
      addVariable.apply(draft, v, ctx);
      known.add(v.name);
    }
    // 4. a raiz e as partes
    if (!old) {
      // o slide de modelo nasce vazio (`slide.new`): a raiz entra nele pelas operações do slide visto, como em outro
      const at = args.index === undefined || created ? { parent: null } : { parent: null, index: args.index };
      insertObjects(draft, slide, at, [next.root]);
      addFonts(draft, [next.root]);
    } else {
      // sem base (objeto comum que vira a raiz): só as chaves que o gerador DÁ (o resto do objeto fica)
      const top = topOf(next.root);
      const rootPatch = base
        ? mergePatch(topOf(old), topOf(base.root), top)
        : mergePatch(topOf(old), Object.fromEntries(Object.keys(top).map((k) => [k, topOf(old)[k]])), top);
      if (Object.keys(rootPatch).length) patchObject(draft, slide, rootId, rootPatch);
      if (next.root.kind === 'group') {
        if (old.kind !== 'group') throw generatorError('o componente mudou de forma');
        const keep = childIds(old);
        const oldParts = ownParts(old, type);
        const baseParts = base ? outputParts(base.root, keep) : new Map<string, SceneObject>();
        const nextParts = outputParts(next.root, keep);
        const added: SceneObject[] = [];
        for (const [name, n] of nextParts) {
          const o = oldParts.get(name);
          if (!o) {
            added.push(n);
            continue;
          }
          if (o.kind !== n.kind) throw generatorError(`a peça "${name}" mudou de tipo`);
          const b = baseParts.get(name) ?? (o as unknown as SceneObject);
          const patch = mergePatch(topOf(o), topOf(b), topOf(n));
          if (Object.keys(patch).length) patchObject(draft, slide, o.id, patch);
        }
        if (added.length) {
          insertObjects(draft, slide, { parent: rootId }, added);
          addFonts(draft, added);
        }
        const gone = [...oldParts].filter(([name]) => !nextParts.has(name)).map(([, o]) => o.id);
        if (gone.length) deleteObjects.apply(draft, { slide, ids: gone }, ctx);
        // ordem de desenho = a do gerador; objetos do autor (sem parte) por cima, na ordem em que estavam
        const now = readObject(draft, slide, rootId) as unknown as SceneObject | null;
        if (now?.kind === 'group') {
          const kids: readonly SceneObject[] = now.children;
          const order = [
            ...[...nextParts.values()].map((p) => p.id),
            ...kids.filter((c) => c.component?.part === undefined).map((c) => c.id),
          ].filter((id) => kids.some((c) => c.id === id));
          if (order.length === kids.length && order.some((id, i) => kids[i]?.id !== id))
            reorderObjectsIn(draft, slide, rootId, order);
        }
      }
    }
    // 5. escolhas do slide (as regras do E11: ordem visual, `ui`, o slide vira menu). As escolhas que NÃO são deste
    //    componente (botões do autor, outra Escolha no mesmo slide) continuam no menu, na ordem visual com as dele.
    if (next.choices !== undefined && (!base || !deepEqual(base.choices, next.choices))) {
      const own = subtreeIds(readObject(draft, slide, rootId));
      const cur = (draft.slides[slide] as Draft<Slide> | undefined)?.choices;
      const others = (cur?.items ?? []).filter((id) => !own.has(id) && readObject(draft, slide, id));
      if (next.choices === null) {
        if (cur)
          setChoices.apply(
            draft,
            { slide, items: others.length ? others : null, ...(cur.wrap === false ? { wrap: false } : {}) },
            ctx,
          );
      } else {
        setChoices.apply(
          draft,
          {
            slide,
            items: [...others, ...next.choices.items],
            ...(next.choices.wrap === false ? { wrap: false } : {}),
          },
          ctx,
        );
        const s = draft.slides[slide] as Draft<Slide>;
        const want = next.choices.disabledColor;
        if (s.choices && s.choices.disabledColor !== want) {
          if (want) s.choices.disabledColor = want;
          else delete s.choices.disabledColor;
        }
      }
    }
    // 6. o "Ao entrar" de outros slides (checkpoint no começo da cena) — só acrescenta o que falta
    for (const e of next.enterActions ?? []) {
      if (base?.enterActions?.some((b) => b.slide === e.slide && deepEqual(b.actions, e.actions))) continue;
      requireLoaded(draft, e.slide);
      const s = draft.slides[e.slide] as Draft<Slide>;
      const cur = (rawSlide(baseDoc(draft), e.slide)?.onEnter ?? []) as Action[];
      const missing = e.actions.filter((a) => !cur.some((c) => deepEqual(c, a)));
      if (missing.length) s.onEnter = [...(s.onEnter ?? []), ...missing] as Draft<Action>[];
    }
    // 7. o clique de outro objeto (o gatilho) — com as regras do `ui` e do menu
    for (const c of next.clicks ?? []) {
      if (base?.clicks?.some((b) => b.object === c.object && deepEqual(b.click, c.click))) continue;
      setInteractions.apply(draft, { slide: args.slide, id: c.object, click: [...c.click], label: 'Componente' }, ctx);
    }
    // 8. quiosque: num slide "Ao tocar em qualquer lugar", tocar fora do teclado avançaria a fala
    if (next.kiosk && !base?.kiosk) {
      const s = draft.slides[slide] as Draft<Slide>;
      if (s.advance.tapAnywhere) {
        const advance = { ...s.advance };
        delete advance.tapAnywhere;
        s.advance = advance;
        ctx.warn(RULE_MESSAGES.menu);
      }
    }
    // 9. avisos do gerador (só os novos ao regenerar)
    for (const w of next.warnings ?? []) if (!base?.warnings?.includes(w)) ctx.warn(w);
    return { slide, slides: [slide], objects: [rootId] };
  },
});

// ---------------------------------------------------------------------------------------------
// components.convert — Converter em Formas
// ---------------------------------------------------------------------------------------------

export interface ConvertComponentArgs {
  slide: SlideId;
  /** A raiz do componente. */
  root: ObjectId;
}

/** Tira a marca de componente da raiz e de todas as partes (ficam os objetos comuns, as ações e as condições). */
export const convertComponent = defineCommand<ConvertComponentArgs>({
  id: 'components.convert',
  label: 'Converter em Formas',
  apply(draft, args): Selection {
    requireLoaded(draft, args.slide);
    const root = readObject(draft, args.slide, args.root);
    if (!root || !isComponentRoot(root)) throw new CommandError('Selecione um componente.');
    const type = root.component?.type;
    const ids: ObjectId[] = [];
    const visit = (o: ReadonlyObject): void => {
      if (o.component && (o.id === root.id || o.component.type === type)) ids.push(o.id);
      if (o.kind === 'group') for (const c of o.children) visit(c as ReadonlyObject);
    };
    visit(root);
    for (const id of ids) patchObject(draft, args.slide, id, { component: undefined });
    return { slide: args.slide, slides: [args.slide], objects: [args.root] };
  },
});

// ---------------------------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------------------------

const SAMPLE_MARK = { type: 'sample', version: 1 } as const;

function sampleButton(part: string, x: number, text: string, click: Action[]): SceneObject {
  return {
    id: partRef(part),
    name: `Opção ${part}`,
    kind: 'shape',
    x,
    y: 0,
    w: 120,
    h: 66,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#4472C4' },
    ui: true,
    on: { click },
    text: {
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text, font: 'Calibri', size: 20, color: '#FFFFFF' }] }],
    },
    component: { ...SAMPLE_MARK, part },
  };
}

function sampleOutput(target: SlideId): ComponentOutput {
  return {
    root: {
      id: ROOT_REF,
      name: 'Escolha',
      kind: 'group',
      x: 100,
      y: 100,
      w: 260,
      h: 66,
      component: { ...SAMPLE_MARK, params: { layout: 'list' } },
      children: [
        sampleButton('option-1', 0, 'Sim', [{ do: 'goto', slide: target }]),
        sampleButton('option-2', 140, 'Não', [{ do: 'next' }]),
      ],
    },
    choices: { items: [partRef('option-1'), partRef('option-2')] },
    variables: [{ name: 'Escolha_feita', type: 'string', scope: 'series', description: 'Amostra' }],
  };
}

export const CONTRACT_SAMPLES: ContractSamples = {
  'components.apply': (f) => [
    // componente novo com escolhas e uma variável
    { slide: f.slide, root: null, base: null, next: sampleOutput(f.otherSlide) },
    // objeto comum vira a raiz (Ponto de save na forma): só as chaves que o gerador muda
    {
      slide: f.slide,
      root: f.shape,
      base: null,
      next: {
        root: {
          id: ROOT_REF,
          name: 'Forma',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          geometry: { preset: 'rect' },
          fill: { type: 'none' },
          on: { click: [{ do: 'save', label: 'Parque' }] },
          component: { type: 'savepoint', version: 1 },
        },
      },
    },
    // tela de modelo num slide NOVO + o gatilho num objeto do slide de origem
    {
      slide: f.slide,
      root: null,
      base: null,
      next: {
        ...sampleOutput(f.otherSlide),
        choices: undefined,
        newSlide: { after: f.slide, name: 'Fim de jogo', kind: 'system', hidden: true },
        clicks: [{ object: f.shape, click: [{ do: 'gameOver', slide: NEW_SLIDE_REF }] }],
        enterActions: [{ slide: f.otherSlide, actions: [{ do: 'checkpoint' }] }],
      },
    },
  ],
  // precisa de um componente no slide (o projeto do contrato não tem): coberto por test/components-framework.test.ts
  'components.convert': 'skip',
};
