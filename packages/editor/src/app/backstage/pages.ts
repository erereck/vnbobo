/**
 * Ponto de extensão do ARQUIVO (o Backstage — F7, S0; entregue pelo arquiteto do editor da F7 na W15): páginas de
 * outras tarefas entram na coluna do Arquivo SEM editar `Backstage.tsx`, como as sobreposições, os controles da faixa e
 * os comandos. Cada tarefa entrega `src/<área>/<nome>.backstage.tsx` exportando `BACKSTAGE_PAGES` (recolhido por
 * `import.meta.glob`; ID repetido = erro — `collect.ts`).
 *
 * Onde aparecem: no bloco de BAIXO da coluna, antes de **Opções** (como "Conta" no PowerPoint), na `order`; a página
 * mostra o título (`label`) e o componente. `needsDoc` = só com projeto aberto (padrão: também na tela inicial).
 * Exemplos: **Contas de publicação** (`src/deploy/accounts.backstage.tsx`, G6 do PLANO_F7) e **Atualizar do roteiro**
 * (`src/screenplay/screenplay.backstage.tsx`, F8.03c — só em projeto gerado, pelo `when`).
 *
 * `when` (F8, depois do fechamento): a página só aparece quando ele diz que sim (pode perguntar ao servidor — a
 * resposta chega depois; enquanto não chega, a página fica escondida). Um comando abre uma página direto com
 * `requestBackstagePage` (o App abre o Arquivo e o Backstage mostra a página pedida).
 */
import type { ComponentType } from 'react';
import type { EditorStore } from '../../doc/store.ts';
import { collectContributions } from '../collect.ts';
import type { EditorEnv } from '../env.tsx';

export interface BackstagePageProps {
  /** Voltar ao projeto (há projeto aberto) — o mesmo "Voltar" da coluna. */
  readonly onClose?: (() => void) | undefined;
}

export interface BackstagePageDef {
  /** ID estável (`<área>.<nome>`, ex. `deploy.accounts`). */
  readonly id: string;
  /** Rótulo da coluna e título da página ("Contas de publicação"). */
  readonly label: string;
  /** Ordem no bloco de baixo da coluna (menor primeiro). */
  readonly order: number;
  /** Só com projeto aberto (padrão: também na tela inicial). */
  readonly needsDoc?: boolean;
  /**
   * Mostrar a página agora? (padrão: sim). Reavaliado a cada projeto aberto; uma `Promise` esconde a página até
   * responder `true` (um erro esconde).
   */
  readonly when?: (env: EditorEnv) => boolean | Promise<boolean>;
  /** W20: só com o servidor do VNbobo (o editor como site descarta — `collect.ts`). */
  readonly needsServer?: boolean;
  readonly component: ComponentType<BackstagePageProps>;
}

/** Módulo `src/<área>/<nome>.backstage.tsx`. */
export interface BackstagePagesModule {
  readonly BACKSTAGE_PAGES: readonly BackstagePageDef[];
}

/** As páginas recolhidas de um resultado de `import.meta.glob` (os testes dão módulos falsos). */
export function collectBackstagePages(modules: Readonly<Record<string, unknown>>): BackstagePageDef[] {
  return collectContributions<BackstagePageDef>(modules, 'BACKSTAGE_PAGES', 'Arquivo (Backstage)');
}

/** As páginas do Arquivo das tarefas (`src/**\/*.backstage.tsx`), na ordem. */
export function backstagePageDefs(): BackstagePageDef[] {
  return collectBackstagePages(import.meta.glob('../../**/*.backstage.tsx', { eager: true }));
}

// --- abrir uma página do Arquivo a partir de um comando --------------------------------------------------------------

interface PageRequests {
  pending: string | null;
  readonly listeners: Set<(id: string) => void>;
}
const requests = new WeakMap<EditorStore, PageRequests>();
const requestsOf = (store: EditorStore): PageRequests => {
  let r = requests.get(store);
  if (!r) requests.set(store, (r = { pending: null, listeners: new Set() }));
  return r;
};

/** Pede ao App que abra o Arquivo na página `id` (ex.: `screenplay.update`). */
export function requestBackstagePage(store: EditorStore, id: string): void {
  const r = requestsOf(store);
  r.pending = id;
  for (const l of [...r.listeners]) l(id);
}

/** A página pedida e ainda não mostrada (o Backstage pega ao montar; `null` = nenhuma). */
export function takeBackstageRequest(store: EditorStore): string | null {
  const r = requestsOf(store);
  const id = r.pending;
  r.pending = null;
  return id;
}

/** Avisa a cada pedido (o App abre o Arquivo; o Backstage já aberto troca de página). Devolve o cancelamento. */
export function onBackstageRequest(store: EditorStore, listener: (id: string) => void): () => void {
  const r = requestsOf(store);
  r.listeners.add(listener);
  return () => void r.listeners.delete(listener);
}
