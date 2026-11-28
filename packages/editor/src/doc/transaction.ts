/**
 * TRANSAÇÃO (docs/EDITOR.md §4.2; PLANO_F4 E01): gestos longos e janelas com "Cancelar"
 * (Formatar, arrastar com prévia no documento, Substituir em 800 slides) aplicam comandos como
 * PRÉVIA — sem história — e no fim viram UMA entrada (`commit`) ou nada (`cancel`).
 *
 *   const tx = store.getState().begin('Formatar forma');
 *   tx.preview(setFill, { … });     // o documento mostrado muda; a história não
 *   tx.preview(setLine, { … });
 *   tx.commit();                    // 1 entrada "Formatar forma" (desfazer volta tudo)
 *   // ou tx.cancel()               // documento IGUAL ao de antes (mesma referência)
 *
 * Os patches das prévias são somados e, no `commit`, reaplicados num rascunho do documento de
 * antes (`produceWithPatches`): a entrada guarda o patch LÍQUIDO (300 prévias de arrastar = os
 * campos que mudaram, não 300 patches). Prévias que se anulam não geram entrada.
 *
 * Regras do store (`store.ts`) com uma transação aberta: `dispatch` CONFIRMA a transação antes
 * (nada se perde); `undo` com prévias CANCELA a transação (é o que o usuário vê por último);
 * `redo` com prévias é recusado; gravar (`saveSnapshot`) grava o documento de ANTES das prévias
 * (elas não estão confirmadas — "Cancelar" continua valendo); abrir outro projeto confirma;
 * hidratar uma seção vale para os dois documentos.
 *
 * Puro (sem DOM): este arquivo tem as contas; o store guarda o estado e o entrega como `Transaction`.
 */
import { applyPatches, produceWithPatches, type Patch } from 'immer';
import type { SectionFile } from '@vnbobo/format';
import { runCommand, type CommandContext, type DocCommand } from './command.ts';
import { hydrateSections, type EditorDoc } from './model.ts';
import type { Selection } from './selection.ts';

/** Estado de uma transação aberta (imutável; cada prévia devolve um novo). */
export interface TxState {
  readonly label: string;
  /** Documento ANTES das prévias (o `cancel` volta a ele — mesma referência). */
  readonly base: EditorDoc;
  /** Documento com as prévias (o que a interface mostra). */
  readonly doc: EditorDoc;
  /** Patches das prévias, na ordem. */
  readonly patches: readonly Patch[];
  readonly selectionBefore: Selection;
  /** Avisos (`ctx.warn`) das prévias, sem repetir — vão para a barra no `commit`. */
  readonly messages: readonly string[];
  /** Os de `messages` que são confirmação (`ctx.info`). */
  readonly notes: readonly string[];
  /** Prévias aplicadas (com efeito). */
  readonly steps: number;
}

export function startTx(base: EditorDoc, label: string, selection: Selection): TxState {
  return { label, base, doc: base, patches: [], selectionBefore: selection, messages: [], notes: [], steps: 0 };
}

/**
 * Aplica um comando como prévia. Lança `CommandError` (recusa) sem mudar nada. Comando sem
 * efeito devolve a MESMA transação.
 */
export function txApply<A>(
  tx: TxState,
  cmd: DocCommand<A>,
  args: A,
  ctx: CommandContext,
): { tx: TxState; selection: Selection | null } {
  const r = runCommand(tx.doc, cmd, args, ctx);
  if (!r.patches.length) return { tx, selection: r.selection };
  const messages = r.messages.filter((m) => !tx.messages.includes(m));
  return {
    tx: {
      ...tx,
      doc: r.doc,
      patches: [...tx.patches, ...r.patches],
      messages: messages.length ? [...tx.messages, ...messages] : tx.messages,
      notes: messages.some((m) => r.notes.includes(m))
        ? [...tx.notes, ...messages.filter((m) => r.notes.includes(m))]
        : tx.notes,
      steps: tx.steps + 1,
    },
    selection: r.selection,
  };
}

/** A mudança LÍQUIDA da transação (patches de `base` até `doc`), ou `null` se as prévias se anulam. */
export function txNet(tx: TxState): { patches: Patch[]; inverse: Patch[] } | null {
  if (tx.doc === tx.base || !tx.patches.length) return null;
  const [, patches, inverse] = produceWithPatches(tx.base, (draft) => {
    applyPatches(draft, tx.patches as Patch[]);
  });
  return patches.length ? { patches, inverse } : null;
}

/**
 * Seções que chegaram durante a transação entram nos dois documentos (fora da história). Sem
 * prévias (`doc === base`) os dois continuam o MESMO objeto — é assim que o store sabe que não
 * há prévia ("sujo", Desfazer e o rótulo comparam as referências). `shown` = o documento mostrado
 * já hidratado pelo chamador (o store hidrata o `doc` dele; evita hidratar duas vezes).
 */
export function txHydrate(tx: TxState, files: readonly SectionFile[], shown?: EditorDoc): TxState {
  const doc = shown ?? hydrateSections(tx.doc, files);
  if (tx.doc === tx.base) return { ...tx, base: doc, doc };
  return { ...tx, base: hydrateSections(tx.base, files), doc };
}

/** Passo de um lote (`runBatch`/`dispatchBatch`). */
export interface BatchStep<A = unknown> {
  readonly command: DocCommand<A>;
  readonly args: A;
}

/** Passo tipado de um lote (ajuda a inferência: `step(setTextBody, { … })`). */
export function step<A>(command: DocCommand<A>, args: A): BatchStep {
  return { command, args } as BatchStep;
}

/**
 * Vários comandos como UMA mudança (Substituir em todos os slides, Pincel em 50 slides…): cada
 * passo roda sobre o documento do passo anterior (lugares e índices sempre atuais) e o
 * resultado é o patch LÍQUIDO. Um passo recusado recusa o lote inteiro (lança `CommandError`).
 */
export function runBatch(
  doc: EditorDoc,
  steps: readonly BatchStep[],
  ctx: CommandContext,
): { tx: TxState; selection: Selection | null } {
  let tx = startTx(doc, '', ctx.selection);
  let selection: Selection | null = null;
  for (const s of steps) {
    const r: { tx: TxState; selection: Selection | null } = txApply(tx, s.command, s.args, {
      ...ctx,
      selection: selection ?? ctx.selection,
    });
    tx = r.tx;
    if (r.selection) selection = r.selection;
  }
  return { tx, selection };
}
