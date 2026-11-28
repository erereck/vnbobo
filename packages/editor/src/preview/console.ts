/**
 * O CONSOLE do editor (dono: L10 — PLANO_F6 L10 (i); F6_DESENHO §D7.4): o registro da prévia (o `ctx.log` dos
 * minigames/scripts, os erros do jogo com o slide/ação ou o arquivo:linha, os disparos de regras e temporizadores do
 * modo dev, a recarga dos scripts) e a linha de EXPRESSÃO, que avalia a LINGUAGEM DO FORMATO na partida da prévia
 * (`Placar + 1`, `has(Itens, "chave")`) e aceita `Placar = 5` (vira o `setVar` do modo dev). Nada de JavaScript
 * livre: seria `eval` na página do editor (que grava no disco).
 *
 * Estado de MÓDULO (uma janela do editor = um console): as entradas chegam pelo gancho da prévia
 * (`scripts.preview.ts`) e pela recarga (`code/live.ts`); a interface (`console-panel.tsx`) assina. Puro (sem DOM).
 */
import type { JsonValue, VariableType } from '@vnbobo/format';
import type { Game, GameEvent, LogSource } from '@vnbobo/runtime';

export type ConsoleLevel = 'debug' | 'info' | 'log' | 'warn' | 'error' | 'trigger' | 'input' | 'result';

export interface ConsoleEntry {
  readonly id: number;
  /** Quando (ms, `Date.now()`). */
  readonly at: number;
  readonly level: ConsoleLevel;
  readonly text: string;
  /** De onde veio (o slide/ação ou o arquivo:linha) — clicável. */
  readonly source?: LogSource;
}

/** Quantas entradas o console guarda. */
export const CONSOLE_MAX = 500;

let entries: readonly ConsoleEntry[] = [];
let seq = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of [...listeners]) fn();
}

/** Acrescenta uma entrada (devolve-a). */
export function pushConsole(e: Omit<ConsoleEntry, 'id' | 'at'> & { at?: number }): ConsoleEntry {
  const entry: ConsoleEntry = {
    id: ++seq,
    at: e.at ?? Date.now(),
    level: e.level,
    text: e.text,
    ...(e.source ? { source: e.source } : {}),
  };
  const next = [...entries, entry];
  entries = next.length > CONSOLE_MAX ? next.slice(next.length - CONSOLE_MAX) : next;
  emit();
  return entry;
}

/** As entradas de agora (a mesma referência enquanto nada muda). */
export function consoleEntries(): readonly ConsoleEntry[] {
  return entries;
}

export function clearConsole(): void {
  if (!entries.length) return;
  entries = [];
  emit();
}

export function subscribeConsole(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** "scripts/heli.ts:12" / "slide jogo.s3 · object.click:jogo.s3/2" — o lugar de uma entrada, em texto. */
export function sourceText(s: LogSource | undefined): string {
  if (!s) return '';
  if ('script' in s) return `${s.script}${s.line ? `:${s.line}${s.column ? `:${s.column}` : ''}` : ''}`;
  const parts: string[] = [];
  if (s.slide) parts.push(`slide ${s.slide}`);
  else if (s.chapter) parts.push(`capítulo ${s.chapter}`);
  if (s.site) parts.push(s.site);
  return parts.join(' · ');
}

/** Um evento do jogo da prévia vira entrada (ou nada). `dev` = os disparos das regras também. */
export function consoleFromEvent(e: GameEvent, dev = true): Omit<ConsoleEntry, 'id' | 'at'> | null {
  if (e.type === 'log') {
    // a função de "Executar macro:" INTERROMPIDA pela saída do slide chega como `info` (L02, Pedido 9): não é erro
    return {
      level: e.level === 'debug' ? 'log' : e.level,
      text: e.message,
      ...(e.source ? { source: e.source } : {}),
    };
  }
  if (e.type === 'trigger' && dev && e.fired) {
    const what = e.kind === 'timer' ? 'temporizador' : e.kind === 'advance' ? 'avançar' : 'regra';
    const owner = e.owner === 'chapter' ? `capítulo ${e.ownerId}` : `slide ${e.ownerId}`;
    return {
      level: 'trigger',
      text: `disparou: ${what} ${e.id} (${owner})`,
      source:
        e.owner === 'chapter'
          ? { chapter: e.ownerId, site: `chapter.${e.kind}:${e.id}` }
          : { slide: e.ownerId, site: `slide.${e.kind}:${e.id}` },
    };
  }
  return null;
}

/** Valor de expressão em texto (como o painel F2: texto entre aspas, listas em JSON). */
export function valueText(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(v);
  if (v === undefined) return 'nada';
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** `Placar = 5` → { name: 'Placar', expr: '5' }; `Placar == 5`, `a >= 1`… = `null` (é expressão). */
export function parseAssignment(line: string): { name: string; expr: string } | null {
  const m = /^\s*([A-Za-zÀ-ÖØ-öø-ÿ_][A-Za-zÀ-ÖØ-öø-ÿ0-9_.]*)\s*=(?!=)\s*(.+?)\s*;?\s*$/.exec(line);
  return m ? { name: m[1]!, expr: m[2]! } : null;
}

/** Uma variável do projeto para o console: o nome (e o tipo, para recusar `Vida = "abc"` numa de número). */
export type ConsoleVariable = string | { readonly name: string; readonly type?: VariableType };

const TYPE_LABELS: Readonly<Record<VariableType, string>> = {
  number: 'número',
  string: 'texto',
  boolean: 'Sim/Não (true ou false)',
  list: 'lista',
};

const TYPE_EXAMPLES: Readonly<Record<VariableType, string>> = {
  number: '3',
  string: '"texto"',
  boolean: 'true',
  list: '["a", "b"]',
};

/** O tipo (do formato) de um valor, ou `null` se não cabe em nenhum. */
function valueType(v: unknown): VariableType | null {
  if (typeof v === 'number') return Number.isFinite(v) ? 'number' : null;
  if (typeof v === 'string') return 'string';
  if (typeof v === 'boolean') return 'boolean';
  if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return 'list';
  return null;
}

/**
 * Roda uma linha do console na partida: atribuição a uma VARIÁVEL do projeto (`setVar` do modo dev — o valor tem de
 * ser do TIPO da variável) ou expressão (`game.evaluate`). Devolve as entradas a mostrar (a linha digitada e o
 * resultado/erro). Nunca JavaScript.
 */
export function runConsoleLine(
  game: Game | null,
  line: string,
  variables: readonly ConsoleVariable[],
): Omit<ConsoleEntry, 'id' | 'at'>[] {
  const text = line.trim();
  if (!text) return [];
  const out: Omit<ConsoleEntry, 'id' | 'at'>[] = [{ level: 'input', text }];
  if (!game) {
    out.push({ level: 'warn', text: 'Abra a prévia (F5) para avaliar expressões na partida.' });
    return out;
  }
  const assign = parseAssignment(text);
  try {
    if (assign) {
      const decl = variables
        .map((v) => (typeof v === 'string' ? { name: v } : v))
        .find((v) => v.name === assign.name) as { name: string; type?: VariableType } | undefined;
      if (!decl) {
        out.push({
          level: 'error',
          text: `"${assign.name}" não é uma variável do projeto (Jogo › Variáveis). O console só muda variáveis.`,
        });
        return out;
      }
      const value = game.evaluate(assign.expr) as JsonValue;
      const got = valueType(value);
      if (decl.type && got !== decl.type) {
        out.push({
          level: 'error',
          text: `"${assign.name}" é uma variável de ${TYPE_LABELS[decl.type]}: ${valueText(value)} ${got ? `é ${TYPE_LABELS[got]}` : 'não cabe numa variável'}. Escreva, por exemplo, ${assign.name} = ${TYPE_EXAMPLES[decl.type]}.`,
        });
        return out;
      }
      game.setVar(assign.name, value);
      out.push({ level: 'result', text: `${assign.name} = ${valueText(value)}` });
      return out;
    }
    out.push({ level: 'result', text: valueText(game.evaluate(text)) });
  } catch (e) {
    out.push({ level: 'error', text: e instanceof Error ? e.message : String(e) });
  }
  return out;
}
