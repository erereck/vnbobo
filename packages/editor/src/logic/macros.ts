/**
 * "EXECUTAR MACRO:" e os RESULTADOS de um minigame de script (dono: L06 — PLANO_F6 L06; F6_DESENHO §D2.8): a lista
 * `arquivo.função` das exportações nomeadas de um script, com os parâmetros e os tipos (o formulário de argumentos),
 * e os nomes dos resultados (`ctx.go.end('…')`) — quem SABE ler os scripts é a guia Desenvolvedor (L10,
 * `src/code/exports.ts`: `listScriptExports(doc)` e `scriptOutcomes(doc, module)`).
 *
 * Ponto de ligação SEM depender do arquivo da L10: ele é recolhido por `import.meta.glob` (ausente = lista vazia —
 * o contorno do PLANO_F6: o nome da função DIGITADO e os resultados digitados). Quando a L10 entregar o arquivo, os
 * seletores aparecem sozinhos. O formato esperado (lido com cuidado — campo que não bate é ignorado):
 *
 * ```ts
 * listScriptExports(doc): { file: string; module?: string; name: string;
 *                           params?: { name: string; type?: 'number' | 'string' | 'boolean' | 'json' }[] }[]
 * scriptOutcomes(doc, module: string): string[]
 * ```
 */
import type { JsonValue, ModuleId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';

/** Um parâmetro de uma macro. */
export interface MacroParam {
  readonly name: string;
  readonly type: 'number' | 'string' | 'boolean' | 'json';
}

/** Uma função exportada de um script (uma "macro"). */
export interface MacroExport {
  /** Arquivo (`scripts/heli.ts`). */
  readonly file: string;
  /** Módulo do projeto que aponta para o arquivo (`ModuleDecl.id`), se houver. */
  readonly module: ModuleId | null;
  readonly name: string;
  readonly params: readonly MacroParam[];
}

type ExportsModule = {
  listScriptExports?: (doc: EditorDoc) => unknown;
  scriptOutcomes?: (doc: EditorDoc, module: string) => unknown;
};

const MODULES = import.meta.glob<ExportsModule>('../code/exports.ts', { eager: true });
const provider: ExportsModule | null = Object.values(MODULES)[0] ?? null;

const PARAM_TYPES = new Set(['number', 'string', 'boolean', 'json']);

/** A guia Desenvolvedor sabe ler os scripts (o arquivo da L10 existe)? */
export function macrosKnown(): boolean {
  return typeof provider?.listScriptExports === 'function';
}

/** As macros (exportações nomeadas) de um módulo de script do projeto — vazio se não dá para saber. */
export function macrosOf(doc: EditorDoc, module: ModuleId): MacroExport[] {
  if (typeof provider?.listScriptExports !== 'function') return [];
  const entry = doc.project.modules?.find((m) => m.id === module)?.entry;
  let raw: unknown;
  try {
    raw = provider.listScriptExports(doc);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: MacroExport[] = [];
  for (const x of raw as unknown[]) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    if (typeof r['name'] !== 'string' || typeof r['file'] !== 'string') continue;
    const mod = typeof r['module'] === 'string' ? (r['module'] as string) : null;
    if (mod !== module && r['file'] !== entry) continue;
    const params: MacroParam[] = Array.isArray(r['params'])
      ? (r['params'] as unknown[]).flatMap((p) => {
          if (!p || typeof p !== 'object') return [];
          const q = p as Record<string, unknown>;
          if (typeof q['name'] !== 'string') return [];
          const type = typeof q['type'] === 'string' && PARAM_TYPES.has(q['type']) ? q['type'] : 'json';
          return [{ name: q['name'], type: type as MacroParam['type'] }];
        })
      : [];
    out.push({ file: r['file'] as string, module: mod, name: r['name'] as string, params });
  }
  return out;
}

/** Os resultados (`ctx.go.end('…')`) que o script do módulo declara — vazio se não dá para saber. */
export function scriptOutcomesOf(doc: EditorDoc, module: ModuleId): string[] {
  if (typeof provider?.scriptOutcomes !== 'function') return [];
  try {
    const r = provider.scriptOutcomes(doc, module);
    return Array.isArray(r) ? (r as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Tipo de um argumento já gravado (o formulário mostra o controle certo). */
export function argType(v: JsonValue | undefined): MacroParam['type'] {
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'string' || v === undefined) return 'string';
  return 'json';
}
