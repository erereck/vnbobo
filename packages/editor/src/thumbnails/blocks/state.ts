/**
 * Estado de visão dos BLOCOS DE FALAS (V09): quais blocos estão RECOLHIDOS — fora do documento (nada é gravado no
 * projeto), em `view.ext.blocks`, e LEMBRADO por projeto (preferência do navegador, como o seletor de alcance da
 * V02; nunca escondido: o bloco recolhido mostra a contagem e a 1ª fala, e ▸ abre).
 *
 * O estado é por SLIDE: a lista tem os slides dos blocos recolhidos, e um bloco está recolhido quando algum slide
 * dele está nela (`isBlockCollapsed`). Assim ele acompanha o bloco quando a cabeça muda — soltar um bloco recolhido
 * colado noutro, excluir ou promover a base, desfazer — em vez de depender do 1º slide (correção final da V09). Uma
 * lista lembrada antiga, só com as cabeças, continua valendo.
 *
 * Padrão: tudo ABERTO (a faixa é a de sempre, com o colchete e os selos de cada família; nada some sem a pessoa
 * pedir) — "Recolher Todos os Blocos de Falas" (menu da faixa) recolhe os que existem AGORA; um bloco que nasce
 * depois (a Nova Fala num slide comum) nasce aberto.
 *
 * Sem DOM além do `localStorage` (protegido): testável no Node.
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import type { EditorStore, ViewState } from '../../doc/store.ts';
import { setCurrentSection } from '../sections.ts';
import { isBlockCollapsed } from './model.ts';

type BlockLike = { readonly slides: readonly SlideId[] };

/**
 * Seleciona os slides do bloco, como o clique num cabeçalho de seção da faixa. O ativo: num bloco RECOLHIDO, o
 * ÚLTIMO slide (Enter/Novo Slide e a Nova Fala nascem DEPOIS do bloco, não dentro dele, atrás da linha recolhida);
 * num bloco aberto, o ativo de agora se ele está no bloco (senão o 1º).
 */
export function selectBlock(env: EditorEnv, block: BlockLike, opts: { collapsed?: boolean } = {}): void {
  const first = block.slides[0];
  const last = block.slides[block.slides.length - 1];
  if (!first || !last) return;
  const st = env.store.getState();
  const now = st.selection.slide;
  const active = opts.collapsed ? last : now && block.slides.includes(now) ? now : first;
  st.setView({ focus: 'slides' });
  setCurrentSection(env, null);
  st.select({ slide: active, slides: [...block.slides] });
}

/** Área do `view.ext`. */
export const BLOCKS_EXT = 'blocks';

export interface BlocksExt {
  /** Projeto a que a lista se refere (outro projeto aberto = a lista lembrada dele). */
  readonly project: string;
  /** Os SLIDES dos blocos recolhidos (uma lista antiga pode ter só as cabeças: vale igual). */
  readonly collapsed: readonly string[];
}

/** Teto da lista lembrada (o SUB inteiro compactado tem ~2.000 slides em blocos; o teto só protege a preferência). */
const REMEMBER_MAX = 20000;

const storageKey = (project: string): string => `novelo.editor.blocks:${project}`;

function remembered(project: string): readonly string[] {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey(project));
    const v: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string').slice(0, REMEMBER_MAX) : [];
  } catch {
    return [];
  }
}

function remember(project: string, keys: readonly string[]): void {
  try {
    if (keys.length) globalThis.localStorage?.setItem(storageKey(project), JSON.stringify(keys.slice(0, REMEMBER_MAX)));
    else globalThis.localStorage?.removeItem(storageKey(project));
  } catch {
    // preferência do navegador indisponível (janela privada, bloqueio): vale só nesta sessão
  }
}

const EMPTY: ReadonlySet<string> = new Set();
const setMemo = new WeakMap<object, ReadonlySet<string>>();
const rememberedMemo = new Map<string, { list: readonly string[]; set: ReadonlySet<string> }>();

/** A lista de recolhidos de `project` como está na visão (ou a lembrada, se a visão é de outro projeto). */
export function collapsedList(view: Pick<ViewState, 'ext'>, project: string | null): readonly string[] {
  if (!project) return [];
  const ext = view.ext[BLOCKS_EXT] as BlocksExt | undefined;
  if (ext && ext.project === project) return ext.collapsed;
  let r = rememberedMemo.get(project);
  if (!r) {
    const list = remembered(project);
    r = { list, set: list.length ? new Set(list) : EMPTY };
    if (rememberedMemo.size > 8) rememberedMemo.clear();
    rememberedMemo.set(project, r);
  }
  return r.list;
}

/**
 * Os slides dos blocos recolhidos de `project` — referência ESTÁVEL enquanto nada muda (as linhas da faixa são
 * memoizadas por ela). Um bloco está recolhido quando algum slide dele está aqui (`isBlockCollapsed`).
 */
export function collapsedBlocks(view: Pick<ViewState, 'ext'>, project: string | null): ReadonlySet<string> {
  if (!project) return EMPTY;
  const ext = view.ext[BLOCKS_EXT] as BlocksExt | undefined;
  if (ext && ext.project === project) {
    let s = setMemo.get(ext);
    if (!s) setMemo.set(ext, (s = ext.collapsed.length ? new Set(ext.collapsed) : EMPTY));
    return s;
  }
  collapsedList(view, project);
  return rememberedMemo.get(project)?.set ?? EMPTY;
}

/**
 * Recolhe (`collapse`) ou abre os `blocks` do projeto aberto — recolher põe TODOS os slides do bloco na lista;
 * abrir tira todos. Devolve se o desenho de algum bloco mudou.
 */
export function setBlocksCollapsed(store: EditorStore, blocks: Iterable<BlockLike>, collapse: boolean): boolean {
  const st = store.getState();
  const project = st.doc?.project.id ?? null;
  if (!project) return false;
  const before = collapsedList(st.view, project);
  const was = collapsedBlocks(st.view, project);
  const next = new Set(before);
  let changed = false;
  let touched = false;
  for (const b of blocks) {
    if (isBlockCollapsed(b, was) !== collapse) changed = true;
    for (const id of b.slides) {
      if (collapse ? next.has(id) : !next.has(id)) continue;
      if (collapse) next.add(id);
      else next.delete(id);
      touched = true;
    }
  }
  if (!touched) return false;
  const list = [...next];
  st.setViewExt(BLOCKS_EXT, { project, collapsed: list } satisfies BlocksExt);
  remember(project, list);
  rememberedMemo.delete(project);
  return changed;
}

/** Abre TODOS os blocos do projeto aberto (esquece a lista). */
export function expandAllBlocks(store: EditorStore): boolean {
  const st = store.getState();
  const project = st.doc?.project.id ?? null;
  if (!project || !collapsedList(st.view, project).length) return false;
  st.setViewExt(BLOCKS_EXT, { project, collapsed: [] } satisfies BlocksExt);
  remember(project, []);
  rememberedMemo.delete(project);
  return true;
}
