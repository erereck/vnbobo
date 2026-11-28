/**
 * Ponte "**Reescrever em script…**" (dono: L06 — PLANO_F6 L06/L10; F6_DESENHO §D7.9): uma linha "Ignorada pelo jogo:
 * <macro>" da lista de ações (a ação `unsupported` que o importador deixa no lugar de uma macro VBA) ganha o item
 * Reescrever em script…, que roda o comando `dev.rewriteMacro` da guia Desenvolvedor (L10). Esta ponte é o CONTRATO
 * entre as duas tarefas, sem uma importar a outra:
 *
 * - a lista (L06) registra o PEDIDO (`setRewriteRequest`) com a macro e a função `replace`, que troca AQUELA linha
 *   pela ação `runScript` no documento (um comando, um desfazer — o dono da lista despacha) — e roda o comando;
 * - o comando (L10) lê `currentRewriteRequest()`, cria o esboço da função em `scripts/` com o VBA como comentário e
 *   chama `replace({ do: 'runScript', module, fn })`. Sem pedido, o comando não faz nada.
 *
 * O pedido vale só para a próxima execução (`takeRewriteRequest` o consome). Nada aqui toca o documento.
 */
import type { RunScriptAction, UnsupportedAction } from '@vnbobo/format';

export interface RewriteMacroRequest {
  /** A ação "Ignorada pelo jogo" (macro do VBA, motivo, detalhe). */
  readonly action: UnsupportedAction;
  /** Slide da lista (onde a linha está). */
  readonly slide: string;
  /** Troca a linha pela macro reescrita (um comando no documento). */
  replace(action: RunScriptAction): void;
}

let pending: RewriteMacroRequest | null = null;

export function setRewriteRequest(req: RewriteMacroRequest | null): void {
  pending = req;
}

/** O pedido atual (sem consumir). */
export function currentRewriteRequest(): RewriteMacroRequest | null {
  return pending;
}

/** O pedido atual, consumido (o comando da L10 chama uma vez). */
export function takeRewriteRequest(): RewriteMacroRequest | null {
  const r = pending;
  pending = null;
  return r;
}
