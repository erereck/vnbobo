/**
 * O lado do NAVEGADOR de "Atualizar do roteiro" (F8.03c): pedir o estado e a atualização ao servidor local e, depois
 * de atualizar, RECARREGAR o projeto. Sem compilador aqui (é do servidor). Dono: F8.03c.
 */
import { DEV_API, EDITOR_WRITE_HEADER, devLocation, type DevRoot } from '../io/dev-source.ts';
import { sessionOf } from '../io/session.ts';
import type { EditorStore } from '../doc/store.ts';
import {
  parseStatus,
  parseUpdateReply,
  SCREENPLAY_ROUTE_PREFIX,
  type ScreenplayStatus,
  type ScreenplayUpdateReply,
} from './protocol.ts';
import { serverFetch } from '../app/host.ts';

export interface ProjectLocation {
  readonly root: DevRoot;
  readonly id: string;
}

const base = (loc: ProjectLocation): string =>
  `${DEV_API}/${SCREENPLAY_ROUTE_PREFIX}/%A/${encodeURIComponent(loc.root)}/${encodeURIComponent(loc.id)}`;

/** O projeto aberto é do servidor local? (`null` = pasta aberta pelo navegador, ou nada aberto). */
export function openProjectLocation(store: EditorStore): ProjectLocation | null {
  return devLocation(sessionOf(store).source);
}

export async function fetchScreenplayStatus(
  loc: ProjectLocation,
  fetcher: typeof fetch = serverFetch,
): Promise<ScreenplayStatus | null> {
  try {
    const r = await fetcher(base(loc).replace('%A', 'status'));
    if (!r.ok) return null;
    return parseStatus(await r.json());
  } catch {
    return null; // servidor antigo (sem a rota) ou fora do ar
  }
}

export async function requestScreenplayUpdate(
  loc: ProjectLocation,
  folder: string,
  fetcher: typeof fetch = serverFetch,
): Promise<ScreenplayUpdateReply> {
  let r: Response;
  try {
    r = await fetcher(base(loc).replace('%A', 'update'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', [EDITOR_WRITE_HEADER]: '1' },
      body: JSON.stringify({ folder }),
    });
  } catch {
    return { ok: false, code: 'error', details: ['O servidor do VNbobo não respondeu (ele está aberto?).'] };
  }
  if (r.status === 404)
    return { ok: false, code: 'error', details: ['Esta instalação do VNbobo não tem a atualização pelo roteiro.'] };
  try {
    return parseUpdateReply(await r.json());
  } catch {
    return { ok: false, code: 'error', details: [`Resposta inesperada do servidor (${r.status}).`] };
  }
}

/** O que a atualização precisa do editor (as do Arquivo; os testes dão as suas). */
export interface UpdateFlowDeps {
  /** Salvar (Ctrl+S) — devolve se ficou tudo no disco. */
  save(): Promise<boolean>;
  /** Recarregar o projeto do disco. */
  reload(): Promise<boolean>;
  fetcher?: typeof fetch;
}

export type UpdateFlowResult =
  | { readonly kind: 'not-server' }
  | { readonly kind: 'not-saved' }
  | { readonly kind: 'reply'; readonly reply: ScreenplayUpdateReply; readonly reloaded: boolean };

/**
 * Arquivo › Atualizar do roteiro: salva o que está pendente (o ajuste feito aqui vai para os ajustes guardados, que o
 * gerador reaplica), pede a geração ao servidor e, se deu certo, recarrega o projeto.
 */
export async function runScreenplayUpdate(
  store: EditorStore,
  folder: string,
  deps: UpdateFlowDeps,
): Promise<UpdateFlowResult> {
  const loc = openProjectLocation(store);
  if (!loc) return { kind: 'not-server' };
  if (store.getState().isDirty() && !(await deps.save())) return { kind: 'not-saved' };
  if (store.getState().isDirty()) return { kind: 'not-saved' };
  const reply = await requestScreenplayUpdate(loc, folder.trim(), deps.fetcher);
  if (!reply.ok) return { kind: 'reply', reply, reloaded: false };
  const reloaded = await deps.reload();
  return { kind: 'reply', reply, reloaded };
}
