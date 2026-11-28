/**
 * Mensagens entre a página e o Worker do Verificar Jogo (E13; docs/EDITOR.md §8.7, PLANO_F4 E13).
 *
 * A página manda só o que MUDOU desde a última verificação (o documento é imutável: slide com outra
 * referência = slide mudado), em LOTES pequenos — clonar os 2.473 slides do SUB de uma vez travaria a
 * interface por centenas de ms. O Worker guarda o projeto e os slides por ID e, no `run`, monta as
 * seções pela ordem do `project.json` e roda o MESMO verificador do `vnbobo build` (`verifyProject`)
 * mais a integridade com links pendurados como AVISO (`danglingSeverity: 'warning'`, como o Salvar).
 */
import type { Issue, Project, Slide } from '@vnbobo/format';
import type { ChapterFlowStats, VerifyIssue, VerifyOptions } from '@vnbobo/verify';

/** Da página para o Worker. */
export type ToVerifyWorker =
  /** Esquece tudo (outro projeto, ou a página perdeu a conta do que mandou). */
  | { readonly type: 'reset' }
  | { readonly type: 'project'; readonly project: Project }
  /** Slides novos ou mudados (por ID; o mesmo ID substitui). */
  | { readonly type: 'slides'; readonly slides: readonly Slide[] }
  /**
   * F6 (L10 — Pedido 2 da L03): opções do `verifyProject` que só a página sabe — as tabelas LIDAS (`EditorDoc.data`,
   * para `logic.itemUnknown`/`logic.tableType`) e as variáveis dos scripts (`scriptVars`: os literais de
   * `ctx.vars.get/set` — `code/exports.ts`; `'any'` = desconhecido). Ausente = o padrão do verificador.
   */
  | { readonly type: 'options'; readonly options: VerifyEngineOptions }
  /** Verifica com o que já recebeu. `now` = relógio do relatório (testes). */
  | { readonly type: 'run'; readonly id: number; readonly now?: number };

/** F6 (L10): opções do motor (ver a mensagem `options`). */
export interface VerifyEngineOptions {
  readonly tables?: VerifyOptions['tables'];
  readonly scriptVars?: VerifyOptions['scriptVars'];
}

/** Do Worker para a página. */
export type FromVerifyWorker =
  | { readonly type: 'result'; readonly id: number; readonly result: EngineResult }
  | { readonly type: 'error'; readonly id: number; readonly message: string };

/** Resultado cru de uma verificação (os achados para a interface saem de `findings.ts`). */
export interface EngineResult {
  /** Achados do `verifyProject` (mesmas opções do build: fontes livres). */
  readonly issues: readonly VerifyIssue[];
  /** `checkProjectIntegrity` com `danglingSeverity: 'warning'` (o mesmo critério do Salvar). */
  readonly integrity: readonly Issue[];
  /** Números por capítulo (`ChapterFlowStats`). */
  readonly chapters: readonly ChapterFlowStats[];
  /** Slides verificados. */
  readonly slides: number;
  /** Slides citados pelas seções que o Worker não recebeu (deve ser 0 — senão a página perdeu a conta). */
  readonly missing: number;
  /** Tempo DENTRO do Worker (ms): montar as seções, verificar, integridade. */
  readonly ms: { readonly build: number; readonly verify: number; readonly integrity: number };
}
