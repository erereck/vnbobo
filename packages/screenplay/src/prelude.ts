/**
 * PE25 (ROTEIRO v0.6, correção declarada): o PRELÚDIO de um slide — as ações (`act`) logo antes dele que viram o
 * `onEnter` do slide — PARA no alvo de um desvio. Um índice que é `elseAt` de um `if`, `to` de um `jmp` ou o alvo de
 * um rótulo recebe quem chega de outro caminho; as ações ANTES dele (por exemplo, o corpo de um `@se` sem `@senao`)
 * não estão em todo caminho até o slide e ficam no fluxo de quem chega (dentro do ramo do `if`).
 *
 * Até a v0.5 a volta atravessava esses alvos: `@se flag("a")` / `@flag b` / `@fim` / `@flag c` / `> texto` dava
 * `onEnter` = `[b, c]` — o `b` sem a condição. Puro.
 */
import type { Instr } from './scene.ts';

/** Os índices que recebem um desvio: `elseAt` dos `if`, `to` dos `jmp` e os índices dos rótulos. */
export function branchTargets(instrs: readonly Instr[], labels?: Iterable<number>): Set<number> {
  const out = new Set<number>();
  for (const ins of instrs) {
    if (ins.op === 'if' && ins.elseAt >= 0) out.add(ins.elseAt);
    else if (ins.op === 'jmp' && ins.to >= 0) out.add(ins.to);
  }
  if (labels) for (const pc of labels) out.add(pc);
  return out;
}

/**
 * O 1º índice do prelúdio do slide em `pc` (o próprio `pc` quando não há prelúdio): volta pelas `act` seguidas e
 * para DEPOIS de incluir um alvo de desvio (quem chega nele passa pelas ações dele até o slide; as de antes, não).
 * Se o próprio slide é alvo de desvio, não há prelúdio.
 */
export function preludeStart(instrs: readonly Instr[], pc: number, targets: ReadonlySet<number>): number {
  let start = pc;
  // o próprio slide é alvo (ex.: `@se` sem `@senao` logo antes dele): ninguém antes está em todo caminho
  if (targets.has(pc)) return start;
  for (let q = pc - 1; q >= 0 && instrs[q]?.op === 'act'; q--) {
    start = q;
    if (targets.has(q)) break;
  }
  return start;
}
