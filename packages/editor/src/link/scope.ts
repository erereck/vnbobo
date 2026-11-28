/**
 * Seletor de ALCANCE da edição num slide vinculado (V02 — docs/PLANO_F5.md regra 7, EDITOR §12.1): o
 * valor atual ("Só nesta fala", "Daqui em diante", "Sequência toda", "Todas as falas com o layout X")
 * fica SEMPRE à vista (barra de status — `scope.status.tsx` — e Jogo › Fala › Aplicar a —
 * `scope.ribbon.tsx`; o Painel de Fala da V03 usa o mesmo `ScopeMenu`). É LEMBRADO por projeto
 * (preferência do navegador; nunca escondido) e entregue ao slide visto (`setEditScope`), que os
 * comandos usam quando não passam alcance.
 *
 * Sem DOM além do `localStorage` (protegido): testável no Node.
 */
import { hasF5Fields, type LayoutId, type SlideId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import type { Selection } from '../doc/selection.ts';
import {
  DEFAULT_EDIT_SCOPE,
  dependentsOf,
  EDIT_SCOPES,
  objectLink,
  resolvedOf,
  setEditScope,
  type EditScope,
  type ObjectLink,
} from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';

/** Área do `view.ext` do seletor. */
export const LINK_VIEW = 'link';

export interface LinkView {
  readonly scope: EditScope;
}

/** O alcance escolhido (o do seletor). */
export function linkScope(view: Pick<ViewState, 'ext'>): EditScope {
  return (view.ext[LINK_VIEW] as LinkView | undefined)?.scope ?? DEFAULT_EDIT_SCOPE;
}

const storageKey = (project: string): string => `novelo.editor.linkScope:${project}`;

function remembered(project: string): EditScope | null {
  try {
    const v = globalThis.localStorage?.getItem(storageKey(project));
    return v && (EDIT_SCOPES as readonly string[]).includes(v) ? (v as EditScope) : null;
  } catch {
    return null;
  }
}

function remember(project: string, scope: EditScope): void {
  try {
    globalThis.localStorage?.setItem(storageKey(project), scope);
  } catch {
    // preferência do navegador indisponível (janela privada, bloqueio): vale só nesta sessão
  }
}

/** Troca o alcance: visão (o seletor mostra), slide visto (os comandos usam) e a lembrança do projeto. */
export function setLinkScope(store: EditorStore, scope: EditScope): void {
  store.getState().setViewExt(LINK_VIEW, { scope } satisfies LinkView);
  setEditScope(scope);
  const project = store.getState().doc?.project.id;
  if (project) remember(project, scope);
}

/** Ao abrir um projeto: o alcance lembrado dele (senão o padrão), já entregue ao slide visto. */
export function restoreLinkScope(store: EditorStore): EditScope {
  const project = store.getState().doc?.project.id;
  const scope = (project && remembered(project)) || DEFAULT_EDIT_SCOPE;
  store.getState().setViewExt(LINK_VIEW, { scope } satisfies LinkView);
  setEditScope(scope);
  return scope;
}

export const SCOPE_LABELS: Readonly<Record<EditScope, string>> = {
  here: 'Só nesta fala',
  forward: 'Daqui em diante',
  all: 'Sequência toda',
  layout: 'Todas as falas com o layout',
};

/** Rótulo com o nome do layout ("Todas as falas com o layout Caixa ADV"). */
export function scopeLabel(scope: EditScope, layoutName?: string | null): string {
  return scope === 'layout' && layoutName ? `${SCOPE_LABELS.layout} ${layoutName}` : SCOPE_LABELS[scope];
}

/** O que cada alcance faz (dica dos itens do menu). */
export const SCOPE_TIPS: Readonly<Record<EditScope, string>> = {
  here: 'Muda só neste slide; as falas que herdam dele continuam como estavam.',
  forward:
    'Muda neste slide e nos seguintes da mesma sequência (o trecho contíguo da faixa); uma conversa mais adiante com a mesma base fica como está.',
  all: 'Muda no slide que define o objeto (a base): a sequência inteira vê; as falas com valor próprio diferente ficam e a barra diz quais.',
  layout: 'Muda o objeto no layout (Slide Mestre): todas as falas do jogo com esse layout.',
};

/** Contexto do seletor para o slide e a seleção de agora. */
export interface ScopeContext {
  /** O slide é vinculado, tem layout ou tem slides que herdam dele (o alcance vale). */
  readonly linked: boolean;
  /** Layout do slide (para "Todas as falas com o layout X"). */
  readonly layout: { readonly id: LayoutId; readonly name: string } | null;
  /** Slides que dependem deste. */
  readonly dependents: number;
  /** De onde vêm os objetos selecionados. */
  readonly origins: readonly ObjectLink['origin'][];
  /** Frase curta para a dica do seletor. */
  readonly hint: string;
}

const NONE: ScopeContext = Object.freeze({ linked: false, layout: null, dependents: 0, origins: [], hint: '' });

const ctxMemo = new WeakMap<EditorDoc, WeakMap<Selection, ScopeContext>>();

/** Contexto do alcance (puro; memoizado por documento e seleção). */
export function scopeContext(doc: EditorDoc | null, selection: Selection): ScopeContext {
  const slide: SlideId | null = selection.slide;
  if (!doc || !slide || !doc.slides[slide]) return NONE;
  let bySel = ctxMemo.get(doc);
  if (!bySel) ctxMemo.set(doc, (bySel = new WeakMap()));
  const hit = bySel.get(selection);
  if (hit) return hit;
  const raw = doc.slides[slide];
  const dependents = dependentsOf(doc, slide).length;
  const r = raw && hasF5Fields(raw) ? resolvedOf(doc, slide) : null;
  const layout = r?.layout ? { id: r.layout.id, name: r.layout.name } : null;
  const origins = selection.objects.flatMap((id) => {
    const l = objectLink(doc, slide, id);
    return l ? [l.origin] : [];
  });
  const linked = (!!raw && hasF5Fields(raw)) || dependents > 0;
  let hint: string;
  if (!linked) hint = 'Este slide não é vinculado e nada herda dele: a edição vale só aqui.';
  else if (origins.includes('layout')) hint = `Objeto do layout "${layout?.name ?? ''}".`;
  else if (origins.includes('inherited')) hint = 'Objeto herdado da base.';
  else if (dependents) hint = `${dependents === 1 ? '1 slide herda' : `${dependents} slides herdam`} deste.`;
  else hint = 'Fala vinculada.';
  const out: ScopeContext = { linked, layout, dependents, origins, hint };
  bySel.set(selection, out);
  return out;
}
