/**
 * O COLAR do Modo Roteiro como UM lote de comandos (dono: V03 — docs/PLANO_F5.md V03): N falas vinculadas numa
 * entrada de desfazer (`store.dispatchBatch`). Cada fala = a Nova Fala da V02 (`speech.newLine`: "o que você vê
 * em cima", páginas NVL/chat re-encadeadas, o limite de 64 saltos) + `speech.fillLine` (o texto, o falante, o
 * "???", a expressão, a âncora padrão do balão). Os personagens novos ("criar personagem" da janela) entram no
 * MESMO lote, antes. PURO (só monta os passos).
 */
import type { SlideId, TextBody } from '@vnbobo/format';
import { addCharacter } from '../doc/commands/project.ts';
import { fillLine, newLine, speechKitOf, speechModeOf, type SpeechKit } from '../doc/commands/speech.ts';
import type { EditorDoc } from '../doc/model.ts';
import { readObject } from '../doc/slide-view.ts';
import { step, type BatchStep } from '../doc/transaction.ts';
import type { PastePlan } from './plan.ts';

export interface PasteOptions {
  /** A fala de onde o colar parte (as novas vêm logo depois, na ordem). */
  readonly after: SlideId;
  /** A fala `after` está VAZIA: a 1ª do colar entra nela (em vez de deixar uma fala vazia para trás). */
  readonly fillFirst?: boolean;
}

/** A fala de `slide` está vazia (sem texto)? — F5: `line.runs`; Fala v0: o texto da caixa. */
export function lineIsEmpty(doc: EditorDoc, slide: SlideId): boolean {
  const mode = speechModeOf(doc, slide);
  const raw = doc.slides[slide];
  if (mode.kind === 'line' || mode.kind === 'orphan') return !!raw?.line && raw.line.runs.every((r) => !r.text.trim());
  if (mode.kind !== 'v0') return false;
  const box = speechKitOf(doc, slide).dialogue[0];
  const o = box ? readObject(doc, slide, box) : null;
  const text = o?.kind === 'shape' ? (o.text as TextBody | undefined) : undefined;
  return !!o && o.kind === 'shape' && (text?.paragraphs ?? []).every((p) => p.runs.every((r) => !r.text.trim()));
}

/** Os passos do colar (ver o topo do arquivo). */
export function pasteSteps(doc: EditorDoc, plan: PastePlan, opts: PasteOptions): BatchStep[] {
  const steps: BatchStep[] = [];
  for (const c of plan.create) {
    steps.push(step(addCharacter, { id: c.id, name: c.name, ...(c.color ? { color: c.color } : {}) }));
  }
  const mode = speechModeOf(doc, opts.after);
  // Fala v0: as peças do kit lidas UMA vez do slide de partida (as falas novas são irmãs: os mesmos IDs)
  const kit: SpeechKit | undefined = mode.kind === 'v0' ? speechKitOf(doc, opts.after) : undefined;
  plan.lines.forEach((line, i) => {
    if (i === 0 && opts.fillFirst) {
      steps.push(step(fillLine, { slide: opts.after, line, ...(kit ? { kit } : {}) }));
      return;
    }
    steps.push(step(newLine, i === 0 || (i === 1 && opts.fillFirst) ? { after: opts.after } : {}));
    steps.push(step(fillLine, { line, ...(kit ? { kit } : {}) }));
  });
  return steps;
}
