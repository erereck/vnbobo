/**
 * V07 — o roteiro da COMPACTAÇÃO pelo STORE (docs/PLANO_F5.md, V07): a proposta inteira (a detecção, com os nomes
 * da confirmação) é aplicada SEÇÃO A SEÇÃO, cada uma conferida contra o original no documento de AGORA
 * (`planSection`: as três réguas, os de fora, os papéis) e gravada pelo comando `compact.section` — UMA entrada de
 * desfazer por seção. Entre uma seção e outra o roteiro devolve a vez ao navegador (a janela mostra o progresso).
 *
 * Sem DOM (só o store e os planos): os testes rodam no Node; a janela (`compact.overlay.tsx`) e o cenário no Edge
 * usam o mesmo código.
 */
import { compactSection } from '../doc/commands/compact.ts';
import { findSection } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { isEmptyPlan, planSection, type PlanOptions, type SectionPlan } from './apply.ts';
import type { CompactionProposal, CompactSectionRef } from './detect.ts';

export interface SectionOutcome {
  readonly ref: CompactSectionRef;
  readonly plan: SectionPlan;
  /** `applied` = gravada (uma entrada); `empty` = nada a gravar; `error` = não conferida; `refused` = o comando recusou. */
  readonly status: 'applied' | 'empty' | 'error' | 'refused';
  /** A entrada de desfazer da seção (`applied`). */
  readonly historyId?: number;
}

export interface RunOptions extends PlanOptions {
  /** Progresso: seção `done` de `total` (antes de conferir a seção `done`). */
  readonly onProgress?: (done: number, total: number, ref: CompactSectionRef) => void;
  /** Devolver a vez ao navegador entre as seções (padrão: uma tarefa de `setTimeout`). */
  readonly yieldEach?: () => Promise<void>;
  /** Para no meio (as seções já gravadas ficam; cada uma tem a sua entrada). */
  readonly signal?: { readonly aborted: boolean };
}

/** A última execução da janela (o cenário no Edge lê pelo gancho de teste; a janela escreve). */
export interface CompactRunInfo {
  readonly outcomes: readonly SectionOutcome[];
  /** Detecção e conferência + gravação, medidas DENTRO da página (ms). */
  readonly detectMs: number | null;
  readonly runMs: number | null;
}
export const lastRun: { info: CompactRunInfo | null; detectMs: number | null } = { info: null, detectMs: null };

const nextTask = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/**
 * Aplica a proposta `full` nas seções `refs`, na ordem, pelo store: cada seção = `planSection` sobre o documento
 * ATUAL do store + `dispatch(compactSection)` (uma entrada). O documento não pode mudar por outro caminho no meio
 * (a janela é modal): se mudar, o comando recusa a seção (`refused`, "procure de novo").
 */
export async function runCompaction(
  store: EditorStore,
  full: CompactionProposal,
  refs: readonly CompactSectionRef[],
  opts: RunOptions = {},
): Promise<SectionOutcome[]> {
  const out: SectionOutcome[] = [];
  const pause = opts.yieldEach ?? nextTask;
  for (let i = 0; i < refs.length; i++) {
    if (opts.signal?.aborted) break;
    const ref = refs[i] as CompactSectionRef;
    opts.onProgress?.(i, refs.length, ref);
    await pause();
    const doc = store.getState().doc;
    if (!doc) break;
    const plan = planSection(doc, full, ref, opts);
    if (plan.error) {
      out.push({ ref, plan, status: 'error' });
      continue;
    }
    if (isEmptyPlan(plan)) {
      out.push({ ref, plan, status: 'empty' });
      continue;
    }
    const title = findSection(doc.project, ref.chapter, ref.section)?.title ?? ref.section;
    const ok = store.getState().dispatch(compactSection, { plan, label: `Compactar falas — ${title}` });
    const historyId = store.getState().history.past.at(-1)?.id;
    out.push(
      ok && historyId !== undefined ? { ref, plan, status: 'applied', historyId } : { ref, plan, status: 'refused' },
    );
  }
  opts.onProgress?.(out.length, refs.length, refs[refs.length - 1] as CompactSectionRef);
  return out;
}

/**
 * Desfaz as seções gravadas por um `runCompaction` (da última para a primeira), enquanto o topo da história for uma
 * delas — uma edição feita DEPOIS fica (e para o desfazer aqui). Devolve quantas foram desfeitas.
 */
export function undoCompaction(store: EditorStore, outcomes: readonly SectionOutcome[]): number {
  const ids = new Set(outcomes.flatMap((o) => (o.historyId !== undefined ? [o.historyId] : [])));
  let n = 0;
  for (;;) {
    const top = store.getState().history.past.at(-1);
    if (!top || !ids.has(top.id)) break;
    if (!store.getState().undo()) break;
    ids.delete(top.id);
    n++;
  }
  return n;
}
