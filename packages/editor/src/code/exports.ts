/**
 * O que os SCRIPTS do projeto oferecem ao resto do editor (dono: L10 — PLANO_F6 L10; Pedido 3 da L06, Pedido 2 da
 * L03), lido do TEXTO dos scripts JÁ CARREGADOS no documento (`EditorDoc.files`) — o contorno "por análise de texto"
 * do PLANO (síncrono, sem o servidor):
 *
 * - **`listScriptExports(doc)`** — as funções NOMEADAS exportadas (as de "Executar macro:"), com os parâmetros DEPOIS
 *   de `api` e o tipo de cada um (`number`/`string`/`boolean` pela anotação ou pelo valor padrão; o resto `json`). A
 *   L06 (`logic/macros.ts`) recolhe este arquivo por `import.meta.glob` e monta a lista `arquivo.função` e o formulário
 *   de argumentos.
 * - **`scriptOutcomes(doc, module)`** — os resultados com nome que o minigame de script termina (`ctx.go.end('saida')`
 *   literais, no arquivo do módulo e nos que ele importa por caminho relativo), menos `win`/`lose`/`skip` — os
 *   "Outros resultados" do Minigame deste slide.
 * - **`scriptVarsOf(doc)`** — as variáveis que os scripts leem/escrevem (`vars.get('X')`/`vars.set('X', …)` literais)
 *   para o Verificar (`VerifyOptions.scriptVars`): `'any'` se algum script de módulo não está carregado ou usa um nome
 *   calculado; `undefined` sem módulo de script (o verificador decide).
 * - **`requiredObjects(text)`** — os nomes dos objetos que o script exige (`ctx.obj('X')`) e os opcionais
 *   (`ctx.find('X')`): o "Usar neste slide" cria as peças que faltam; o autocompletar sugere os nomes.
 *
 * Script de módulo ainda NÃO carregado no documento (sessão nova, o Editor de Scripts nunca aberto): `listScriptExports`
 * e `scriptOutcomes` avisam quem sabe ler os scripts (`setMissingScriptsHandler` — o `live.ts` lê do projeto aberto, em
 * segundo plano) e a lista aparece no próximo desenho, quando o documento chega com o texto.
 *
 * Nada aqui executa código: só lê fichas (`scan.ts`). Puro (o aviso é um gancho; quem lê é o `live.ts`).
 */
import type { ModuleId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { isGeneratedTypesFile } from './paths.ts';
import { lineCol, matching, splitArgs, tokenize, type Token } from './scan.ts';

export type ParamType = 'number' | 'string' | 'boolean' | 'json';

export interface ScriptParam {
  readonly name: string;
  readonly type: ParamType;
}

/** Uma função exportada de um script (uma "macro"). */
export interface ScriptExport {
  /** Arquivo (`scripts/heli.ts`). */
  readonly file: string;
  /** Módulo do projeto que aponta para o arquivo (`ModuleDecl.id`), se houver. */
  readonly module?: ModuleId;
  readonly name: string;
  /** Parâmetros DEPOIS de `api` (os argumentos da ação `runScript`). */
  readonly params: readonly ScriptParam[];
  /** Linha (1-based) da declaração. */
  readonly line: number;
}

/** O que um arquivo exporta. */
export interface FileExports {
  /** Tem exportação padrão (um minigame)? */
  readonly defaultExport: boolean;
  readonly functions: readonly { name: string; params: readonly ScriptParam[]; line: number }[];
}

const TYPE_NAMES: Readonly<Record<string, ParamType>> = { number: 'number', string: 'string', boolean: 'boolean' };

/** Tipo de um parâmetro pelas fichas `name [?] [: tipo] [= padrão]`. */
function paramOf(tokens: readonly Token[], from: number, to: number): ScriptParam | null {
  const first = tokens[from];
  if (!first) return null;
  if (first.kind === 'punct' && first.text === '...') return null;
  if (first.kind !== 'name') return { name: `arg${from}`, type: 'json' }; // desestruturação
  let k = from + 1;
  if (tokens[k]?.text === '?') k++;
  let type: ParamType = 'json';
  let annotated = false;
  if (tokens[k]?.text === ':') {
    annotated = true;
    k++;
    // fim da anotação: o `=` do padrão no nível de cima (ou o fim do parâmetro)
    let end = to;
    let depth = 0;
    for (let j = k; j < to; j++) {
      const t = tokens[j]!;
      if (t.text === '(' || t.text === '[' || t.text === '{' || t.text === '<') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}' || t.text === '>') depth--;
      else if (t.text === '=' && depth === 0) {
        end = j;
        break;
      }
    }
    const parts = tokens.slice(k, end);
    const single = parts.length === 1 ? parts[0] : undefined;
    if (single?.kind === 'name' && TYPE_NAMES[single.text]) type = TYPE_NAMES[single.text]!;
    else if (parts.length && parts.every((p) => p.kind === 'string' || p.text === '|')) type = 'string';
    else if (parts.length && parts.every((p) => p.kind === 'number' || p.text === '|')) type = 'number';
    k = end;
  }
  if (tokens[k]?.text === '=' && !annotated) {
    const v = tokens[k + 1];
    if (v?.kind === 'number' || (v?.text === '-' && tokens[k + 2]?.kind === 'number')) type = 'number';
    else if (v?.kind === 'string' || v?.kind === 'template') type = 'string';
    else if (v?.text === 'true' || v?.text === 'false') type = 'boolean';
  }
  return { name: first.text, type };
}

/** Parâmetros de uma lista `( … )` aberta na ficha `open`, SEM o primeiro (`api`). */
function paramsAfterApi(tokens: readonly Token[], open: number): ScriptParam[] {
  const parts = splitArgs(tokens, open);
  const out: ScriptParam[] = [];
  for (const p of parts.slice(1)) {
    const param = paramOf(tokens, p.from, p.to);
    if (!param) break; // `...resto`: o formulário não sabe quantos
    out.push(param);
  }
  return out;
}

/** A lista `( … )` de uma função declarada por `const nome = …` a partir da ficha depois do `=`. */
function arrowParams(tokens: readonly Token[], k: number): number | null {
  let j = k;
  if (tokens[j]?.text === 'async') j++;
  if (tokens[j]?.text === 'function') {
    j++;
    if (tokens[j]?.kind === 'name') j++;
    return tokens[j]?.text === '(' ? j : null;
  }
  if (tokens[j]?.text === '(') {
    const close = matching(tokens, j);
    // `(…) =>` ou `(…): Tipo =>`
    for (let m = close + 1; m < Math.min(tokens.length, close + 40); m++) {
      const t = tokens[m]!;
      if (t.text === '=>') return j;
      if (t.text === ';' || t.text === '{' || t.text === ',') break;
    }
  }
  return null;
}

/** O que um arquivo de script exporta (só leitura das fichas). */
export function exportsOfText(text: string): FileExports {
  const tokens = tokenize(text);
  let defaultExport = false;
  const functions: { name: string; params: ScriptParam[]; line: number }[] = [];
  const seen = new Set<string>();
  /** Funções declaradas no arquivo (para `export { a, b as c }`). */
  const local = new Map<string, { open: number; at: number }>();
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.kind !== 'name') continue;
    if (t.text === 'function' && tokens[k + 1]?.kind === 'name' && tokens[k + 2]?.text === '(')
      local.set(tokens[k + 1]!.text, { open: k + 2, at: k + 1 });
    if ((t.text === 'const' || t.text === 'let') && tokens[k + 1]?.kind === 'name' && tokens[k + 2]?.text === '=') {
      const open = arrowParams(tokens, k + 3);
      if (open !== null) local.set(tokens[k + 1]!.text, { open, at: k + 1 });
    }
  }
  const add = (name: string, open: number, at: number): void => {
    if (seen.has(name) || name === 'default') return;
    seen.add(name);
    functions.push({ name, params: paramsAfterApi(tokens, open), line: lineCol(text, tokens[at]!.from).line });
  };
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.kind !== 'name' || t.text !== 'export') continue;
    let j = k + 1;
    const next = tokens[j];
    if (!next) break;
    if (next.text === 'default') {
      defaultExport = true;
      continue;
    }
    if (next.text === 'async') j++;
    if (tokens[j]?.text === 'function') {
      const name = tokens[j + 1];
      if (name?.kind === 'name' && tokens[j + 2]?.text === '(') add(name.text, j + 2, j + 1);
      else if (name?.text === '*' && tokens[j + 2]?.kind === 'name') continue; // gerador: não é macro
      continue;
    }
    if ((tokens[j]?.text === 'const' || tokens[j]?.text === 'let') && tokens[j + 1]?.kind === 'name') {
      const name = tokens[j + 1]!;
      let eq = j + 2;
      if (tokens[eq]?.text === ':') {
        // `export const f: ScriptFunction = (api, …) =>`
        while (eq < tokens.length && tokens[eq]!.text !== '=' && tokens[eq]!.text !== ';') eq++;
      }
      if (tokens[eq]?.text === '=') {
        const open = arrowParams(tokens, eq + 1);
        if (open !== null) add(name.text, open, j + 1);
      }
      continue;
    }
    if (tokens[j]?.text === '{') {
      const close = matching(tokens, j);
      // `export { … } from '…'` reexporta outro arquivo: fica de fora (o arquivo de lá lista as dele)
      if (tokens[close + 1]?.text === 'from') continue;
      for (const part of splitArgs(tokens, j)) {
        const a = tokens[part.from];
        if (a?.kind !== 'name') continue;
        const asIdx = part.from + 1 < part.to && tokens[part.from + 1]?.text === 'as' ? part.from + 2 : -1;
        const exported = asIdx > 0 ? (tokens[asIdx]?.text ?? a.text) : a.text;
        if (exported === 'default') {
          defaultExport = true;
          continue;
        }
        const def = local.get(a.text);
        if (def) add(exported, def.open, def.at);
      }
    }
  }
  return { defaultExport, functions };
}

/** Os módulos de script do projeto (`ModuleDecl` com `entry` em `scripts/`). */
export function scriptModules(doc: Pick<EditorDoc, 'project'>): { id: ModuleId; entry: string; title?: string }[] {
  return (doc.project.modules ?? []).flatMap((m) =>
    typeof m.entry === 'string' && m.entry.startsWith('scripts/')
      ? [{ id: m.id, entry: m.entry, ...(m.title !== undefined ? { title: m.title } : {}) }]
      : [],
  );
}

/** Quem lê os scripts de módulo que faltam no documento (o `live.ts` liga; nos testes, troca). */
let missingHandler: ((doc: Pick<EditorDoc, 'project' | 'files'>) => void) | null = null;

/** Liga (ou desliga, com `null`) quem lê os scripts que faltam — ler e escanear não executa nada. */
export function setMissingScriptsHandler(fn: ((doc: Pick<EditorDoc, 'project' | 'files'>) => void) | null): void {
  missingHandler = fn;
}

/** Algum arquivo de módulo de script não está no documento: pede a leitura (o handler não repete o pedido). */
function wantScripts(doc: Pick<EditorDoc, 'project' | 'files'>, entries: readonly string[]): void {
  if (!missingHandler || !entries.some((e) => !(e in doc.files))) return;
  try {
    missingHandler(doc);
  } catch {
    // quem lê falhou: a lista fica com o que já está carregado
  }
}

/** Os arquivos de script do documento (sem os tipos gerados). */
function authorFiles(doc: Pick<EditorDoc, 'files'>): [string, string][] {
  return Object.entries(doc.files)
    .filter(([p]) => !isGeneratedTypesFile(p) && !p.endsWith('.d.ts'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Cache pela identidade dos arquivos e dos módulos (o documento é imutável: referência igual = conteúdo igual). */
const exportsCache = new WeakMap<object, { modules: unknown; list: ScriptExport[] }>();

/**
 * As funções exportadas dos scripts CARREGADOS (`EditorDoc.files`), na ordem do arquivo, com o módulo de cada
 * arquivo (o 1º `ModuleDecl` que aponta para ele). Script de módulo ainda não carregado não aparece AGORA: a leitura
 * é pedida (`setMissingScriptsHandler`) e ele entra quando o documento chega com o texto.
 */
export function listScriptExports(doc: EditorDoc): ScriptExport[] {
  const mods = scriptModules(doc);
  wantScripts(
    doc,
    mods.map((m) => m.entry),
  );
  const hit = exportsCache.get(doc.files);
  if (hit && hit.modules === doc.project.modules) return hit.list;
  const out: ScriptExport[] = [];
  for (const [file, text] of authorFiles(doc)) {
    const module = mods.find((m) => m.entry === file)?.id;
    for (const f of exportsOfText(text).functions)
      out.push({ file, ...(module !== undefined ? { module } : {}), name: f.name, params: f.params, line: f.line });
  }
  exportsCache.set(doc.files, { modules: doc.project.modules, list: out });
  return out;
}

/** Caminho relativo `./x` (ou `../x`) a partir de um arquivo de `scripts/`, com as extensões que o empacotador tenta. */
export function resolveRelative(from: string, spec: string, files: Readonly<Record<string, unknown>>): string | null {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null;
  const dir = from.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') {
      if (dir.length <= 1) return null; // sairia de scripts/
      dir.pop();
    } else dir.push(seg);
  }
  const base = dir.join('/');
  for (const cand of [base, `${base}.ts`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.js`])
    if (cand in files) return cand;
  return null;
}

/** Os imports relativos de um texto (o especificador entre aspas). */
export function relativeImports(text: string): string[] {
  const tokens = tokenize(text);
  const out: string[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.kind === 'name' && t.text === 'from') {
      const s = tokens[k + 1];
      if (s?.kind === 'string' && (s.value ?? '').startsWith('.')) out.push(s.value!);
    }
    if (t.kind === 'name' && t.text === 'import' && tokens[k + 1]?.kind === 'string') {
      const s = tokens[k + 1]!;
      if ((s.value ?? '').startsWith('.')) out.push(s.value!);
    }
  }
  return out;
}

/** O arquivo de entrada e os que ele importa por caminho relativo (os carregados). */
function moduleFiles(doc: Pick<EditorDoc, 'files'>, entry: string): string[] {
  const files = doc.files;
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const f = queue.shift()!;
    if (seen.has(f) || !(f in files)) continue;
    seen.add(f);
    for (const spec of relativeImports(files[f] ?? '')) {
      const r = resolveRelative(f, spec, files);
      if (r && !seen.has(r)) queue.push(r);
    }
  }
  return [...seen];
}

/** Os resultados com nome de um texto (`go.end('x')` literais), sem `win`/`lose`/`skip`, na ordem. */
export function outcomesOfText(text: string): string[] {
  const tokens = tokenize(text);
  const out: string[] = [];
  for (let k = 0; k + 4 < tokens.length; k++) {
    if (tokens[k]!.text !== 'go' || tokens[k + 1]!.text !== '.' || tokens[k + 2]!.text !== 'end') continue;
    if (tokens[k + 3]!.text !== '(') continue;
    const arg = tokens[k + 4]!;
    const v = arg.kind === 'string' || (arg.kind === 'template' && arg.value !== undefined) ? arg.value : undefined;
    if (v !== undefined && v !== '' && !['win', 'lose', 'skip'].includes(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

/** Os "Outros resultados" de um módulo de script (vazio se não é script ou o arquivo não está carregado). */
export function scriptOutcomes(doc: EditorDoc, module: string): string[] {
  const decl = scriptModules(doc).find((m) => m.id === module);
  if (!decl) return [];
  wantScripts(doc, [decl.entry]);
  const out: string[] = [];
  for (const f of moduleFiles(doc, decl.entry))
    for (const o of outcomesOfText(doc.files[f] ?? '')) if (!out.includes(o)) out.push(o);
  return out;
}

/** Variáveis lidas/escritas por um texto (`vars.get('X')`/`vars.set('X', …)`); `dynamic` = algum nome calculado. */
export function varsOfText(text: string): { reads: string[]; writes: string[]; dynamic: boolean } {
  const tokens = tokenize(text);
  const reads: string[] = [];
  const writes: string[] = [];
  let dynamic = false;
  for (let k = 0; k + 3 < tokens.length; k++) {
    if (tokens[k]!.text !== 'vars' || tokens[k + 1]!.text !== '.') continue;
    const op = tokens[k + 2]!.text;
    if ((op !== 'get' && op !== 'set') || tokens[k + 3]!.text !== '(') continue;
    const arg = tokens[k + 4];
    const name =
      arg?.kind === 'string' || (arg?.kind === 'template' && arg.value !== undefined) ? arg.value : undefined;
    if (name === undefined) {
      dynamic = true;
      continue;
    }
    const list = op === 'get' ? reads : writes;
    if (!list.includes(name)) list.push(name);
  }
  return { reads, writes, dynamic };
}

/**
 * Variáveis dos scripts para o Verificar: `undefined` = o projeto não tem módulo de script; `'any'` = não dá para
 * saber (script de módulo não carregado, nome calculado); senão os literais lidos/escritos por TODOS os scripts
 * carregados (um script pode chamar o outro).
 */
export function scriptVarsOf(
  doc: EditorDoc,
): { reads: readonly string[]; writes: readonly string[] } | 'any' | undefined {
  const mods = scriptModules(doc);
  if (!mods.length) return undefined;
  if (mods.some((m) => !(m.entry in doc.files))) return 'any';
  const reads = new Set<string>();
  const writes = new Set<string>();
  for (const [, text] of authorFiles(doc)) {
    const v = varsOfText(text);
    if (v.dynamic) return 'any';
    for (const r of v.reads) reads.add(r);
    for (const w of v.writes) writes.add(w);
  }
  return { reads: [...reads].sort(), writes: [...writes].sort() };
}

/** Os objetos que um script cita por nome LITERAL: `obj('X')` (exigidos) e `find('X')` (opcionais). */
export function requiredObjects(text: string): { required: string[]; optional: string[] } {
  const tokens = tokenize(text);
  const required: string[] = [];
  const optional: string[] = [];
  for (let k = 1; k + 2 < tokens.length; k++) {
    const op = tokens[k]!.text;
    if ((op !== 'obj' && op !== 'find') || tokens[k - 1]!.text !== '.' || tokens[k + 1]!.text !== '(') continue;
    const arg = tokens[k + 2]!;
    if (arg.kind !== 'string' || !arg.value) continue;
    const list = op === 'obj' ? required : optional;
    if (!list.includes(arg.value)) list.push(arg.value);
  }
  return { required, optional: optional.filter((o) => !required.includes(o)) };
}

/** As tabelas que um texto cita por nome LITERAL: `table('itens')` (`ctx.table`/`api.table`); `dynamic` = nome calculado. */
export function tablesOfText(text: string): { names: string[]; dynamic: boolean } {
  const tokens = tokenize(text);
  const names: string[] = [];
  let dynamic = false;
  for (let k = 1; k + 2 < tokens.length; k++) {
    if (tokens[k]!.text !== 'table' || tokens[k - 1]!.text !== '.' || tokens[k + 1]!.text !== '(') continue;
    const arg = tokens[k + 2];
    const name =
      arg?.kind === 'string' || (arg?.kind === 'template' && arg.value !== undefined) ? arg.value : undefined;
    if (name === undefined) dynamic = true;
    else if (!names.includes(name)) names.push(name);
  }
  return { names, dynamic };
}

/** Cache por identidade dos arquivos: variável → scripts que a leem/escrevem; tabela → scripts que a citam. */
const scriptUsesCache = new WeakMap<object, { vars: Map<string, string[]>; tables: Map<string, string[]> }>();

function scriptUseMaps(doc: Pick<EditorDoc, 'files'>): { vars: Map<string, string[]>; tables: Map<string, string[]> } {
  const hit = scriptUsesCache.get(doc.files);
  if (hit) return hit;
  const vars = new Map<string, string[]>();
  const tables = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, name: string, path: string): void => {
    const list = m.get(name) ?? [];
    if (!list.includes(path)) list.push(path);
    m.set(name, list);
  };
  for (const [path, text] of authorFiles(doc)) {
    const v = varsOfText(text);
    for (const n of [...v.reads, ...v.writes]) add(vars, n, path);
    for (const n of tablesOfText(text).names) add(tables, n, path);
  }
  const out = { vars, tables };
  scriptUsesCache.set(doc.files, out);
  return out;
}

/**
 * Os scripts CARREGADOS que leem/escrevem a variável pelo nome literal (`vars.get('X')`/`vars.set('X', …)`) — W17
 * (codigo-06): a grade "Usos" e o Excluir contam o script (antes a variável usada só por script era "sem uso" e o
 * Excluir apagava; no jogo o valor sumia no Carregar).
 */
export function scriptsUsingVariable(doc: Pick<EditorDoc, 'files'>, name: string): string[] {
  return scriptUseMaps(doc).vars.get(name) ?? [];
}

/** Os scripts CARREGADOS que citam a tabela pelo nome literal (`table('itens')`) — W17 (codigo-06). */
export function scriptsUsingTable(doc: Pick<EditorDoc, 'files'>, id: string): string[] {
  return scriptUseMaps(doc).tables.get(id) ?? [];
}

/**
 * Os scripts de MÓDULO ainda não estão no documento (lidos sob demanda): quem precisa de todos (o Excluir) recusa e
 * pede a leitura. `false` = todos lidos (ou o projeto não tem script).
 */
export function scriptsPending(doc: Pick<EditorDoc, 'project' | 'files'>): boolean {
  const entries = scriptModules(doc).map((m) => m.entry);
  if (!entries.some((e) => !(e in doc.files))) return false;
  wantScripts(doc, entries);
  return true;
}
