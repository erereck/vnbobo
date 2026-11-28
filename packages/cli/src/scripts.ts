/**
 * Empacotador SEGURO dos scripts do projeto (PLANO_F6 L04-A; F6_DESENHO §D2.8 e §D7.6). Dono: L04 da F6.
 *
 * Um script é código do AUTOR (`ModuleDecl.entry = "scripts/<arquivo>.ts|js|mjs"`) que vira UM arquivo
 * `game/scripts/<id>.js` no site. O projeto pode ter vindo de outra pessoa (o amigo manda a pasta): empacotar NÃO
 * executa nada do projeto no Node e NÃO embute nada de fora de `scripts/`. Duas vias:
 *
 *  - **Vite/rolldown** (repositório, `vnbobo build`, prévia da CLI, rota da L10): `configFile: false`, `root`/`envDir`/
 *    `cacheDir` numa pasta TEMPORÁRIA vazia (nenhum `.env`, `postcss.config.*` ou `vite.config.*` do projeto é lido),
 *    `css.postcss: {}` (o Vite 8 resolvia o PostCSS de forma ANSIOSA e executava `postcss.config.*` — o pedido urgente),
 *    um arquivo só (`codeSplitting: false`) e o plugin `vnbobo:scripts-confinados`:
 *      - um arquivo do PROJETO só importa: relativo (`./`, `../`) SEM query nem `#` que resolva DENTRO de `scripts/` com
 *        extensão `.ts`/`.js`/`.mjs`, ou exatamente `vnbobo/kit` (o kit puro dos minigames — `KIT_ENTRY`); `vnbobo`
 *        só tem TIPOS (`import type`, apagado antes); o resto (pacote do npm, `node:`, URL, caminho absoluto, `?raw`,
 *        `?url`, `?worker`, `?inline`, `.css`, `.json`, imagem, fora da pasta) = RECUSA com a mensagem pt-BR;
 *      - `import.meta` é recusado nos arquivos do projeto (menos `import.meta.env`, que sai só com BASE_URL/MODE/DEV/
 *        PROD/SSR: `envPrefix` impossível — nem o `.env` do projeto NEM as variáveis `VITE_*` do AMBIENTE de quem roda
 *        o build entram): `new URL('…', import.meta.url)` copiava o arquivo citado para o site (o plugin de assets do
 *        Vite lê o disco sem passar pela resolução, e o EMBUTE em base64) e `new Worker(new URL(…))` empacotava o
 *        worker SEM este plugin; `import.meta.glob` listaria o disco (medido na sonda da L04-A antes do conserto);
 *      - a conferência de cada arquivo do projeto FALHA FECHADA (correção final da L04-A): a árvore é lida num worker
 *        com pilha grande (`astFactsOf` — o leitor do próprio rolldown, `preserveParens`) e percorrida INTEIRA sem
 *        recursão (`astFacts`, pilha explícita); erro de leitura = recusa; aninhamento acima de
 *        `SCRIPT_BUNDLE_LIMITS.maxDepth` = recusa (o empacotador nativo estourava a pilha e DERRUBAVA o processo com
 *        ~1.100 colchetes); o lexer (`scanModuleSyntax`) confere `import.meta` de novo; a SAÍDA não pode ter `data:`
 *        que não esteja no código dos scripts (arquivo embutido pelo Vite) nem marcador `__VITE_ASSET__`;
 *      - saída minificada SEM comentários (o modo lib `es` do Vite deixava `//#region <caminho da pasta do projeto>`);
 *      - o `vnbobo/kit` entra PRÉ-EMPACOTADO (`kitBundle`: o kit + o pedaço do `runtime/core` que ele usa num arquivo
 *        só, gerado uma vez por processo das fontes da ENGINE — só arquivos de `packages/`/`node_modules/` do
 *        repositório entram nele) como um módulo virtual; arquivo da engine importa só para dentro da engine.
 *  - **Sem o Vite** (pacote portátil — o `vite` não vai no zip): `stripTypeScriptTypes` do Node em UM arquivo, sem
 *    resolver nada; qualquer `import`/`export … from`/`import()` = `ScriptNeedsBundlerError` com a nota pt-BR (o
 *    Publicar segue sem aquele script e mostra a nota). O resto vazio de `import { type X } from 'vnbobo'` sai.
 *
 * Nas duas vias o resultado é varrido por `eval`/`new Function`/`setTimeout("…")`: o site publicado tem CSP sem
 * `unsafe-eval` (`csp.ts`) — o build AVISA (a prévia do editor e a L10 também mostram).
 */
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { scriptModuleIdIssues, scriptModuleIdProblem } from '@vnbobo/format';
import { CliError } from './config.ts';
import { REPO_ROOT } from './paths.ts';

/** Extensões que um script pode ter (entrada e imports relativos). */
export const SCRIPT_EXTENSIONS: readonly string[] = ['.ts', '.js', '.mjs'];
/** O único import de VALOR fora de `scripts/` (o kit puro dos minigames). */
export const KIT_SPECIFIER = 'vnbobo/kit';
/** Módulo só de TIPOS (`import type { … } from 'vnbobo'` — `.d.ts` da L10). */
export const TYPES_SPECIFIER = 'vnbobo';
/**
 * W19 (rename): os nomes de ANTES de 24/10/2026 (o VNbobo se chamava Novelo) — os scripts já escritos importam deles
 * (`import type … from 'novelo'`, `'novelo/kit'`) e continuam valendo, iguais aos novos.
 */
export const LEGACY_KIT_SPECIFIER = 'novelo/kit';
export const LEGACY_TYPES_SPECIFIER = 'novelo';
/** O kit, pelo nome novo ou pelo antigo. */
export const isKitSpecifier = (s: string): boolean => s === KIT_SPECIFIER || s === LEGACY_KIT_SPECIFIER;
/** O módulo só de tipos (ou um subcaminho inventado dele), pelo nome novo ou pelo antigo. */
export const isTypesSpecifier = (s: string): boolean =>
  [TYPES_SPECIFIER, LEGACY_TYPES_SPECIFIER].some((t) => s === t || s.startsWith(`${t}/`));
/**
 * ID de módulo que serve de nome de arquivo (`game/scripts/<id>.js`). W15: a regra do nome mora no FORMATO
 * (`@vnbobo/format`, `script-modules.ts` — a integridade do projeto avisa antes com as MESMAS frases); a CLI recusa.
 */
export { SCRIPT_MODULE_ID_RE } from '@vnbobo/format';

/**
 * Limites da conferência dos arquivos de `scripts/` (correção final da L04-A; medidos em 19/10/2026):
 * - `maxDepth`: profundidade da árvore em NÓS. O código real do repositório (1.334 arquivos) chega a 58; o empacotador
 *   nativo derrubava o processo (estouro de pilha 0xC00000FD) com ~1.200 colchetes/parênteses/modelos aninhados e
 *   ~3.000 ternários/setas encadeados (600 ainda passavam) — 300 deixa folga dos dois lados.
 * - `maxChars`: tamanho de UM arquivo de script — o mesmo 1 MiB que o editor aceita gravar (`MAX_SCRIPT_BYTES`); o
 *   leitor do worker aguenta 1 MiB de aninhamento puro com a pilha abaixo (524.288 colchetes; 13 formas medidas, ≤ 4 s).
 * - `gateStackMb`: pilha do worker que lê a árvore (a da linha principal do Node estourava com 10.000 colchetes).
 */
export const SCRIPT_BUNDLE_LIMITS = { maxDepth: 300, maxChars: 1024 * 1024, gateStackMb: 1024 } as const;

/**
 * Prefixo de variáveis de ambiente do Vite que NENHUMA variável tem (`import.meta.env` sai só com BASE_URL/MODE/DEV/
 * PROD/SSR): o padrão `VITE_` publicava no site qualquer `VITE_*` do ambiente de quem roda o build ou a prévia.
 */
const NO_ENV_PREFIX = `VNBOBO_SEM_AMBIENTE_${randomUUID().replaceAll('-', '')}_`;

/** Via do empacotamento: `auto` = o Vite quando instalado, senão `strip` (pacote portátil). */
export type ScriptBundler = 'auto' | 'vite' | 'strip';

export interface ScriptBundleOptions {
  bundler?: ScriptBundler;
}

export interface ScriptBundle {
  /** `<outDir>/<id>.js`. */
  file: string;
  bytes: number;
  bundler: 'vite' | 'strip';
  /** Avisos pt-BR (`eval`, `new Function`…) — o build põe nas notas. */
  warnings: string[];
  ms: number;
}

/** O script importa outros arquivos e este VNbobo não tem o empacotador (pacote portátil): o Publicar segue sem ele. */
export class ScriptNeedsBundlerError extends CliError {
  readonly moduleId: string;
  constructor(moduleId: string, entry: string, imports: readonly string[]) {
    super(
      `Script "${moduleId}" (${entry}) não publicado: ele importa outros arquivos (${imports.join(', ')}) e este VNbobo ` +
        'não tem o empacotador de scripts. Junte o código num arquivo só ou publique pelo VNbobo completo (repositório).',
    );
    this.moduleId = moduleId;
  }
}

/** Entrada do `vnbobo/kit`: o fonte do kit dos minigames (contorno do pedido `exports["./kit"]` do `@vnbobo/modules`). */
export function kitEntry(): string | null {
  const p = join(REPO_ROOT, 'packages', 'modules', 'src', 'kit', 'index.ts');
  return existsSync(p) ? p : null;
}

/** Pastas da ENGINE (o que o kit importa): `packages/` e `node_modules/` do repositório. */
function engineDirs(): string[] {
  return [join(REPO_ROOT, 'packages'), join(REPO_ROOT, 'node_modules')].filter((d) => existsSync(d)).map(realOrSelf);
}

function realOrSelf(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/** `file` está dentro de `dir` (ou é o próprio `dir`)? */
export function isInside(dir: string, file: string): boolean {
  const rel = relative(dir, file);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Caminho de um id do Vite/rolldown sem query/hash, normalizado. */
const cleanId = (id: string): string => resolve(id.split('?')[0]!.split('#')[0]!);

const scriptExt = (p: string): boolean => SCRIPT_EXTENSIONS.includes(extname(p).toLowerCase());

/** Linha (1-based) de um índice no texto. */
function lineAt(text: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Varredura da sintaxe de módulo (imports) — sem parser: um lexer que pula comentários, strings, modelos e regex
// ---------------------------------------------------------------------------

/** Um lugar com sintaxe de módulo num JS (já sem os tipos). */
export interface ModuleSyntaxSite {
  kind: 'import' | 'reexport' | 'dynamic-import' | 'import-meta';
  /** Especificador literal (`'./a.ts'`), quando há. */
  specifier?: string;
  /** `import {   } from 'x'` / `export {  } from 'x'`: sem nenhum nome (o resto de `import { type X } from 'x'`). */
  empty?: boolean;
  /** `import.meta.<member>` (`env`, `url`, `glob`…); ausente = `import.meta` sozinho. */
  member?: string;
  /** [start, end) da declaração inteira (com o `;`), para apagar. */
  start: number;
  end: number;
  line: number;
}

const WS = /\s/;
const ID_START = /[A-Za-z_$\u0080-\uffff]/;
const ID_PART = /[\w$\u0080-\uffff]/;
const DIGIT = /[0-9]/;
/** Depois destas palavras um `/` abre REGEX (não é divisão). */
const REGEX_AFTER_WORD = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await',
  'export',
  'default',
  'extends',
]);

/**
 * Acha `import …`, `import(…)`, `import.meta` e `export … from` num JS (sem tipos). Pula comentários, strings,
 * modelos (com `${…}` aninhados) e regex (heurística do token anterior, a mesma dos lexers de módulo). Conservador:
 * na dúvida acha um import a mais (o script é recusado com a nota), nunca a menos num código comum.
 */
export function scanModuleSyntax(js: string): ModuleSyntaxSite[] {
  const n = js.length;
  const sites: ModuleSyntaxSite[] = [];
  const braces: ('{' | '${')[] = [];
  let last: { t: 'id' | 'num' | 'str' | 'punct' | 'regex' | null; v: string } = { t: null, v: '' };
  let i = 0;

  const skipTrivia = (k: number): number => {
    while (k < n) {
      const c = js[k]!;
      if (WS.test(c)) k++;
      else if (c === '/' && js[k + 1] === '/') {
        const e = js.indexOf('\n', k);
        k = e < 0 ? n : e + 1;
      } else if (c === '/' && js[k + 1] === '*') {
        const e = js.indexOf('*/', k + 2);
        k = e < 0 ? n : e + 2;
      } else break;
    }
    return k;
  };
  const skipString = (k: number): number => {
    const q = js[k];
    k++;
    while (k < n) {
      const c = js[k];
      if (c === '\\') k += 2;
      else if (c === q) return k + 1;
      else if (c === '\n')
        return k; // string quebrada: deixa o resto ser código
      else k++;
    }
    return n;
  };
  /** Continua um modelo a partir de `k` (logo depois de `` ` `` ou de um `}` que fecha `${`). */
  const scanTemplate = (k: number): number => {
    while (k < n) {
      const c = js[k];
      if (c === '\\') k += 2;
      else if (c === '`') return k + 1;
      else if (c === '$' && js[k + 1] === '{') {
        braces.push('${');
        return k + 2;
      } else k++;
    }
    return n;
  };
  const skipRegex = (k: number): number => {
    k++;
    let inClass = false;
    while (k < n) {
      const c = js[k];
      if (c === '\\') k += 2;
      else if (c === '\n') return k;
      else {
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) {
          k++;
          break;
        }
        k++;
      }
    }
    while (k < n && ID_PART.test(js[k]!)) k++;
    return k;
  };
  const readString = (k: number): { value: string; end: number } => {
    const end = skipString(k);
    return { value: js.slice(k + 1, Math.max(k + 1, end - 1)), end };
  };
  const readIdent = (k: number): { name: string; end: number } => {
    let e = k;
    while (e < n && ID_PART.test(js[e]!)) e++;
    return { name: js.slice(k, e), end: e };
  };
  const regexAllowed = (): boolean =>
    last.t === null ||
    (last.t === 'punct' && last.v !== ')' && last.v !== ']' && last.v !== '++' && last.v !== '--') ||
    (last.t === 'id' && REGEX_AFTER_WORD.has(last.v));
  /** Fim da declaração: depois da string do especificador, com o `;` (se houver). */
  const statementEnd = (k: number): number => {
    const j = skipTrivia(k);
    return js[j] === ';' ? j + 1 : k;
  };
  /** `import … 'x'` / `export * … from 'x'`: acha a string do especificador (e se a lista `{}` está vazia). */
  const parseFrom = (k: number): { specifier?: string; empty: boolean; end: number } => {
    let empty = false;
    let sawNames = false;
    const limit = Math.min(n, k + 4000);
    while (k < limit) {
      k = skipTrivia(k);
      const c = js[k];
      if (c === undefined) break;
      if (c === '"' || c === "'") {
        const s = readString(k);
        return { specifier: s.value, empty: empty && !sawNames, end: statementEnd(s.end) };
      }
      if (c === '{') {
        const close = js.indexOf('}', k);
        if (close < 0) break;
        if (js.slice(k + 1, close).trim() === '') empty = true;
        else sawNames = true;
        k = close + 1;
      } else if (ID_START.test(c)) {
        const id = readIdent(k);
        if (id.name !== 'from' && id.name !== 'as') sawNames = true;
        k = id.end;
      } else if (c === ';' || c === ')' || c === '(' || c === '=') break;
      else {
        if (c === '*') sawNames = true;
        k++;
      }
    }
    return { empty: false, end: k };
  };

  while (i < n) {
    const c = js[i]!;
    if (WS.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && (js[i + 1] === '/' || js[i + 1] === '*')) {
      i = skipTrivia(i);
      continue;
    }
    if (c === '"' || c === "'") {
      i = skipString(i);
      last = { t: 'str', v: '' };
      continue;
    }
    if (c === '`') {
      i = scanTemplate(i + 1);
      last = { t: 'str', v: '' };
      continue;
    }
    if (c === '}' && braces[braces.length - 1] === '${') {
      braces.pop();
      i = scanTemplate(i + 1);
      last = { t: 'str', v: '' };
      continue;
    }
    if (c === '/') {
      if (regexAllowed()) {
        i = skipRegex(i);
        last = { t: 'regex', v: '' };
      } else {
        i++;
        last = { t: 'punct', v: '/' };
      }
      continue;
    }
    if (ID_START.test(c)) {
      const id = readIdent(i);
      const member = last.t === 'punct' && (last.v === '.' || last.v === '?.');
      if (!member && id.name === 'import') {
        const j = skipTrivia(id.end);
        if (js[j] === '.') {
          // `import.meta.<membro>` (o membro decide: `env` é inofensivo; `url`/`glob`/`resolve`… não)
          const meta = readIdent(skipTrivia(j + 1));
          const dot = skipTrivia(meta.end);
          const prop = js[dot] === '.' ? readIdent(skipTrivia(dot + 1)).name : '';
          sites.push({
            kind: 'import-meta',
            ...(prop ? { member: prop } : {}),
            start: i,
            end: j + 1,
            line: lineAt(js, i),
          });
        } else if (js[j] === '(') {
          const k = skipTrivia(j + 1);
          const spec = js[k] === '"' || js[k] === "'" ? readString(k).value : undefined;
          sites.push({
            kind: 'dynamic-import',
            ...(spec !== undefined ? { specifier: spec } : {}),
            start: i,
            end: j + 1,
            line: lineAt(js, i),
          });
        } else if (js[j] !== ':' && js[j] !== '=' && js[j] !== ',' && js[j] !== ')') {
          const f = parseFrom(j);
          sites.push({
            kind: 'import',
            ...(f.specifier !== undefined ? { specifier: f.specifier } : {}),
            empty: f.empty,
            start: i,
            end: f.end,
            line: lineAt(js, i),
          });
          i = Math.max(f.end, id.end);
          last = { t: 'punct', v: ';' };
          continue;
        }
      } else if (!member && id.name === 'export') {
        const j = skipTrivia(id.end);
        if (js[j] === '*') {
          const f = parseFrom(j);
          sites.push({
            kind: 'reexport',
            ...(f.specifier !== undefined ? { specifier: f.specifier } : {}),
            start: i,
            end: f.end,
            line: lineAt(js, i),
          });
          i = Math.max(f.end, id.end);
          last = { t: 'punct', v: ';' };
          continue;
        }
        if (js[j] === '{') {
          const close = js.indexOf('}', j);
          const k = close < 0 ? n : skipTrivia(close + 1);
          if (close >= 0 && js.startsWith('from', k) && !ID_PART.test(js[k + 4] ?? '')) {
            const f = parseFrom(k + 4);
            sites.push({
              kind: 'reexport',
              ...(f.specifier !== undefined ? { specifier: f.specifier } : {}),
              empty: js.slice(j + 1, close).trim() === '',
              start: i,
              end: f.end,
              line: lineAt(js, i),
            });
            i = Math.max(f.end, id.end);
            last = { t: 'punct', v: ';' };
            continue;
          }
        }
      }
      i = id.end;
      last = { t: 'id', v: id.name };
      continue;
    }
    if (DIGIT.test(c) || (c === '.' && DIGIT.test(js[i + 1] ?? ''))) {
      i++;
      while (i < n && (ID_PART.test(js[i]!) || js[i] === '.')) i++;
      last = { t: 'num', v: '' };
      continue;
    }
    if (c === '?' && js[i + 1] === '.' && !DIGIT.test(js[i + 2] ?? '')) {
      i += 2;
      last = { t: 'punct', v: '?.' };
      continue;
    }
    if ((c === '+' || c === '-') && js[i + 1] === c) {
      i += 2;
      last = { t: 'punct', v: c + c };
      continue;
    }
    if (c === '{') braces.push('{');
    else if (c === '}') braces.pop();
    i++;
    last = { t: 'punct', v: c };
  }
  return sites;
}

/** O que a conferência tira da árvore de UM arquivo do projeto (`astFacts`). */
export interface AstFacts {
  /** Profundidade máxima em NÓS (objetos com `type`; listas não contam). */
  depth: number;
  /** Usos de `import.meta`: o membro lido (`env`, `url`, `glob`…); sem membro = `import.meta` sozinho ou calculado. */
  metas: { member?: string; start: number }[];
}

/**
 * Percorre uma árvore ESTree INTEIRA, sem recursão (pilha explícita, sem limite de profundidade — a versão anterior
 * desistia em 2.000 níveis e tratava o resto como limpo: `!!!…(2.100×) new URL('../x', import.meta.url)` passava).
 * AUTOCONTIDA (nada de fora da função): o worker da conferência roda o texto dela (`astFactsOf`).
 */
export function astFacts(ast: unknown): AstFacts {
  const metas: { member?: string; start: number }[] = [];
  let depth = 0;
  const nodes: unknown[] = [ast];
  const levels: number[] = [0];
  const isMeta = (x: unknown): boolean => {
    const r = x as { type?: unknown; meta?: { name?: unknown }; property?: { name?: unknown } } | null;
    return (
      !!r &&
      r.type === 'MetaProperty' &&
      !!r.meta &&
      r.meta.name === 'import' &&
      !!r.property &&
      r.property.name === 'meta'
    );
  };
  while (nodes.length > 0) {
    const node = nodes.pop();
    const level = levels.pop() as number;
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const x of node) {
        if (x && typeof x === 'object') {
          nodes.push(x);
          levels.push(level);
        }
      }
      continue;
    }
    const n = node as Record<string, unknown>;
    const here = typeof n['type'] === 'string' ? level + 1 : level;
    if (here > depth) depth = here;
    if (n['type'] === 'MemberExpression' && isMeta(n['object'])) {
      const prop = n['property'] as { type?: unknown; name?: unknown } | null;
      const start = (n['object'] as { start: number }).start;
      if (!n['computed'] && prop && prop.type === 'Identifier' && typeof prop.name === 'string')
        metas.push({ member: prop.name, start });
      else metas.push({ start });
      if (n['computed']) {
        nodes.push(n['property']);
        levels.push(here);
      }
      continue;
    }
    if (isMeta(n)) {
      metas.push({ start: n['start'] as number });
      continue;
    }
    for (const k in n) {
      const v = n[k];
      if (v && typeof v === 'object') {
        nodes.push(v);
        levels.push(here);
      }
    }
  }
  return { depth, metas };
}

/** Usos de `import.meta` numa árvore ESTree (atalho de `astFacts`). */
export function importMetaUses(ast: unknown): { member?: string; start: number }[] {
  return astFacts(ast).metas;
}

// ---------------------------------------------------------------------------
// Conferência num worker com pilha grande (o leitor nativo NÃO roda na linha principal antes de conferir)
// ---------------------------------------------------------------------------

/** Resposta do worker: os fatos da árvore, ou o erro de sintaxe (mensagem + posição), ou uma falha dele. */
export type AstFactsReply =
  | { ok: true; facts: AstFacts }
  | { ok: false; syntax: { message: string; pos?: number } }
  | { ok: false; error: string };

interface GateWorker {
  worker: Worker;
  pending: Map<number, (r: AstFactsReply) => void>;
  next: number;
}

let gate: GateWorker | null = null;

/** O leitor do PRÓPRIO Vite (`rolldown/parseAst`, a dependência dele), resolvido a partir do `vite` instalado. */
function parserModuleUrl(): string {
  try {
    const vite = createRequire(import.meta.url).resolve('vite');
    return pathToFileURL(createRequire(vite).resolve('rolldown/parseAst')).href;
  } catch (e) {
    throw new CliError(
      `Empacotador de scripts: o leitor de código do Vite (rolldown/parseAst) não foi encontrado — ${(e as Error).message}`,
    );
  }
}

function gateWorker(): GateWorker {
  if (gate) return gate;
  const src = `"use strict";
const { parentPort, workerData } = require('node:worker_threads');
const astFacts = ${astFacts.toString()};
let parse = null;
parentPort.on('message', async (m) => {
  try {
    if (!parse) parse = (await import(workerData.parser)).parseAst;
    let ast;
    try {
      ast = parse(m.code, { lang: m.lang, preserveParens: true });
    } catch (e) {
      const msg = String((e && e.message) || e).split('\\n').filter(Boolean);
      parentPort.postMessage({ id: m.id, ok: false, syntax: { message: msg[1] || msg[0] || 'erro', pos: e && e.pos } });
      return;
    }
    parentPort.postMessage({ id: m.id, ok: true, facts: astFacts(ast) });
  } catch (e) {
    parentPort.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) });
  }
});`;
  const worker = new Worker(src, {
    eval: true,
    execArgv: [],
    workerData: { parser: parserModuleUrl() },
    resourceLimits: { stackSizeMb: SCRIPT_BUNDLE_LIMITS.gateStackMb },
  });
  worker.unref(); // só segura o processo enquanto há pedido pendente
  const g: GateWorker = { worker, pending: new Map(), next: 0 };
  worker.on('message', (m: AstFactsReply & { id: number }) => {
    const done = g.pending.get(m.id);
    if (!done) return;
    g.pending.delete(m.id);
    if (g.pending.size === 0) worker.unref();
    done(m);
  });
  const fail = (why: string): void => {
    if (gate === g) gate = null;
    for (const done of g.pending.values()) done({ ok: false, error: why });
    g.pending.clear();
  };
  worker.on('error', (e: Error) => fail(e.message));
  worker.on('exit', (code: number) => fail(`o conferidor de scripts parou (código ${code})`));
  gate = g;
  return g;
}

/**
 * Lê `code` (TS ou JS) num worker com pilha de `SCRIPT_BUNDLE_LIMITS.gateStackMb` e devolve `astFacts` da árvore (com
 * `ParenthesizedExpression`) — sem rodar o leitor nativo na linha principal, que estourava a pilha e derrubava o
 * processo com aninhamento fundo. Nunca lança: erro de sintaxe ou falha do worker vêm na resposta.
 */
export function astFactsOf(code: string, lang: 'ts' | 'js'): Promise<AstFactsReply> {
  let g: GateWorker;
  try {
    g = gateWorker();
  } catch (e) {
    return Promise.resolve({ ok: false, error: (e as Error).message });
  }
  const id = ++g.next;
  return new Promise((done) => {
    if (g.pending.size === 0) g.worker.ref();
    g.pending.set(id, done);
    g.worker.postMessage({ id, code, lang });
  });
}

/**
 * Confere a SAÍDA do empacotador: nenhum `data:` que não esteja escrito no código dos scripts (ou do kit) — é o
 * jeito do Vite embutir um arquivo do disco — e nenhum marcador de asset (`__VITE_ASSET__…`). Devolve o trecho
 * problemático, ou `null`.
 */
export function embeddedFileInOutput(js: string, sources: readonly string[]): string | null {
  const marker = /__VITE_(?:PUBLIC_)?ASSET__\w*/.exec(js);
  if (marker) return marker[0];
  for (const m of js.matchAll(/data:[a-z]+\/[a-z0-9.+-]+[;,][^"'`\s)]*/gi))
    if (!sources.some((s) => s.includes(m[0]))) return m[0].length > 60 ? `${m[0].slice(0, 60)}…` : m[0];
  return null;
}

/** Apaga um trecho trocando por espaços (mantém as quebras de linha: os números de linha dos erros continuam certos). */
function blank(text: string, start: number, end: number): string {
  return text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, ' ') + text.slice(end);
}

/**
 * Avisos pt-BR para o que a CSP do site (`script-src 'self'`, sem `unsafe-eval`) BLOQUEIA: `eval`, `new Function`,
 * `Function("…")`, `setTimeout("…")`/`setInterval("…")` com texto.
 */
export function unsafeCodeWarnings(js: string, label: string): string[] {
  const found: string[] = [];
  if (/(?<![\w$.])eval\s*\(/.test(js)) found.push('eval(…)');
  if (/(?<![\w$.])(?:new\s+)?Function\s*\(/.test(js)) found.push('new Function(…)');
  if (/(?<![\w$.])set(?:Timeout|Interval)\s*\(\s*["'`]/.test(js)) found.push('setTimeout/setInterval com texto');
  return found.length
    ? [
        `${label} usa ${found.join(', ')}: o site publicado BLOQUEIA (CSP sem unsafe-eval) — o script vai falhar nesse ponto. ` +
          'Escreva a lógica direto no código (sem montar código em texto).',
      ]
    : [];
}

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

/** Confere o módulo e devolve a entrada (absoluta) e a pasta `scripts/` real. */
function checkEntry(projectDir: string, module: { id: string; entry: string }): { entry: string; scriptsDir: string } {
  // padrão de nome de arquivo e nome reservado do Windows: a regra (e a frase) do formato
  const badId = scriptModuleIdProblem(module.id);
  if (badId) throw new CliError(badId);
  const norm = module.entry.split('\\').join('/');
  if (!norm.startsWith('scripts/') || norm.split('/').includes('..') || /^[A-Za-z]:/.test(norm))
    throw new CliError(`Módulo ${module.id}: ${module.entry} precisa ficar dentro da pasta scripts/ do projeto`);
  if (!scriptExt(norm))
    throw new CliError(`Módulo ${module.id}: ${module.entry} — um script é um arquivo .ts, .js ou .mjs`);
  const scriptsLink = resolve(projectDir, 'scripts');
  if (existsSync(scriptsLink) && lstatSync(scriptsLink).isSymbolicLink())
    throw new CliError(
      `Módulo ${module.id}: a pasta scripts/ do projeto é um atalho (link) — por segurança, não é usada`,
    );
  const abs = resolve(projectDir, norm);
  if (!existsSync(abs)) throw new CliError(`Módulo ${module.id}: ${module.entry} não existe na pasta do projeto`);
  const scriptsDir = realOrSelf(scriptsLink);
  const entry = realOrSelf(abs);
  if (!isInside(scriptsDir, entry) || !statSync(entry).isFile())
    throw new CliError(`Módulo ${module.id}: ${module.entry} precisa ficar dentro da pasta scripts/ do projeto`);
  return { entry, scriptsDir };
}

/**
 * Os IDs dos módulos de script (`entry` em `scripts/`) viram arquivos `game/scripts/<id>.js`: dois IDs iguais
 * IGNORANDO maiúsculas/minúsculas ("Heli" e "heli") ou repetidos seriam o MESMO arquivo no Windows/macOS (o segundo
 * sobrescreve o primeiro) e, no GitHub Pages (que diferencia), um daria 404 e o outro rodaria o código errado. Lança
 * `CliError` pt-BR (o build e a prévia da CLI chamam antes de empacotar). W15: a regra e as frases são as do formato
 * (`scriptModuleIdIssues`, que a integridade do projeto usa para AVISAR antes) — aqui só os repetidos; o padrão do nome
 * é conferido por módulo ao empacotar (`checkEntry`).
 */
export function checkScriptModuleIds(modules: readonly { id: string; entry: string }[]): void {
  const dup = scriptModuleIdIssues(modules).find((i) => i.kind === 'duplicate');
  if (dup) throw new CliError(dup.message);
}

// ---------------------------------------------------------------------------
// `vnbobo/kit` PRÉ-EMPACOTADO (uma vez por processo e por versão das fontes da engine)
// ---------------------------------------------------------------------------

/** Id virtual do kit pré-empacotado (o script importa `vnbobo/kit` → este módulo, um arquivo só, sem imports). */
const KIT_VIRTUAL = '\0vnbobo:kit.js';
/** Pastas cujas fontes o kit puxa (o carimbo do cache): o kit, o `runtime/src/core` e o `format/src`. */
const KIT_SOURCE_DIRS = ['packages/modules/src/kit', 'packages/runtime/src/core', 'packages/format/src'];

let kitCache: { stamp: string; code: Promise<string> } | null = null;

/** Carimbo (nome, data, tamanho) das fontes que o kit puxa. */
function kitStamp(): string {
  const parts: string[] = [];
  const walk = (d: string, depth: number): void => {
    if (depth > 8 || !existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.isFile() && SCRIPT_EXTENSIONS.includes(extname(e.name))) {
        const st = statSync(p);
        parts.push(`${p}:${st.mtimeMs}:${st.size}`);
      }
    }
  };
  for (const d of KIT_SOURCE_DIRS) walk(join(REPO_ROOT, d), 0);
  return parts.sort().join('|');
}

/**
 * O `vnbobo/kit` num ARQUIVO SÓ (ES, sem imports, sem minificar — o script que o usa é minificado junto), gerado pelo
 * Vite a partir das fontes da engine (só arquivos da engine entram). Sem isto cada script que importa o kit relia e
 * reanalisava o `runtime/core` e o `format` inteiros (~360 ms por script, medido na L04-A); com isto, ~1 build por
 * processo. `null` = sem kit nesta instalação.
 */
async function kitBundle(vite: typeof import('vite')): Promise<string | null> {
  const entry = kitEntry();
  if (!entry) return null;
  const stamp = kitStamp();
  let cached = kitCache;
  if (!cached || cached.stamp !== stamp) {
    const code = buildKit(vite, entry);
    cached = { stamp, code };
    kitCache = cached;
    code.catch(() => {
      if (kitCache?.code === code) kitCache = null; // falhou: a próxima tenta de novo
    });
  }
  return cached.code;
}

async function buildKit(vite: typeof import('vite'), entry: string): Promise<string> {
  const engine = engineDirs();
  const work = await mkdtemp(join(tmpdir(), 'vnbobo-kit-'));
  try {
    const result = await vite.build({
      configFile: false,
      root: work,
      envDir: work,
      envPrefix: NO_ENV_PREFIX,
      cacheDir: join(work, '.vite'),
      publicDir: false,
      logLevel: 'silent',
      css: { postcss: {} },
      plugins: [
        {
          name: 'vnbobo:kit-so-engine',
          enforce: 'pre',
          async resolveId(source, importer, options) {
            if (source.startsWith('\0') || importer === undefined) return null;
            const r = await this.resolve(source, importer, { ...options, skipSelf: true });
            if (!r || r.external || (!r.id.startsWith('\0') && !engine.some((d) => isInside(d, cleanId(r.id)))))
              throw new Error(`o kit importou "${source}", que não é da engine`);
            return r;
          },
        },
      ],
      build: {
        lib: { entry, formats: ['es'], fileName: () => 'kit.js' },
        write: false,
        minify: false,
        sourcemap: false,
        copyPublicDir: false,
        modulePreload: false,
        reportCompressedSize: false,
        rolldownOptions: { output: { codeSplitting: false } },
      },
    });
    const outputs = (Array.isArray(result) ? result : [result]) as { output?: { type: string; code?: string }[] }[];
    const chunks = outputs.flatMap((o) => o.output ?? []).filter((o) => o.type === 'chunk');
    const code = chunks.length === 1 ? chunks[0]!.code : undefined;
    if (code === undefined) throw new CliError('vnbobo/kit: o empacotador não gerou um arquivo só');
    if (scanModuleSyntax(code).some((s) => s.kind !== 'import-meta'))
      throw new CliError('vnbobo/kit: o kit empacotado ainda importa outros arquivos');
    return code;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** O `vite` está instalado? (no pacote portátil não está). */
async function loadVite(): Promise<typeof import('vite') | null> {
  try {
    return await import('vite');
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (package|module) 'vite'/.test(String((e as Error).message)))
      return null;
    throw e;
  }
}

/**
 * Empacota UM módulo de script (`ModuleDecl.entry = scripts/…`) em `<outDir>/<id>.js` (ES, um arquivo só) pela via
 * pedida (padrão `auto`). Recusa (`CliError`, mensagem pt-BR) o que sai das regras; na via `strip`, um script com
 * import lança `ScriptNeedsBundlerError`.
 */
export async function bundleScript(
  projectDir: string,
  module: { id: string; entry: string },
  outDir: string,
  opts: ScriptBundleOptions = {},
): Promise<ScriptBundle> {
  const t0 = performance.now();
  const { entry, scriptsDir } = checkEntry(projectDir, module);
  const want = opts.bundler ?? 'auto';
  const vite = want === 'strip' ? null : await loadVite();
  if (want === 'vite' && !vite) throw new CliError('Empacotador de scripts (Vite) não instalado');
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${module.id}.js`);
  if (vite) await viteBundle(vite, entry, scriptsDir, module, outDir);
  else writeFileSync(file, await stripBundle(entry, module));
  const js = readFileSync(file, 'utf8');
  return {
    file,
    bytes: Buffer.byteLength(js),
    bundler: vite ? 'vite' : 'strip',
    warnings: unsafeCodeWarnings(js, `O script "${module.id}" (${module.entry})`),
    ms: performance.now() - t0,
  };
}

/** Via sem o Vite: tira os tipos de UM arquivo; import = `ScriptNeedsBundlerError`. */
async function stripBundle(entry: string, module: { id: string; entry: string }): Promise<string> {
  const src = readFileSync(entry, 'utf8');
  let js = src;
  if (extname(entry).toLowerCase() === '.ts') {
    const { stripTypeScriptTypes } = (await import('node:module')) as {
      stripTypeScriptTypes?: (code: string, o: { mode: 'strip' }) => string;
    };
    if (!stripTypeScriptTypes)
      throw new CliError(`Módulo ${module.id}: este Node não tira tipos do TypeScript — use um script .js`);
    try {
      js = stripTypeScriptTypes(src, { mode: 'strip' });
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const msg = String(err.message ?? e).split('\n')[0];
      throw new CliError(
        err.code === 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX'
          ? `Módulo ${module.id}: ${module.entry} usa sintaxe do TypeScript que só o empacotador completo converte (${msg}) — troque enum/namespace por objetos comuns`
          : `Módulo ${module.id}: ${module.entry} com erro de sintaxe (${msg})`,
      );
    }
  }
  const blocking: string[] = [];
  for (const s of scanModuleSyntax(js).sort((a, b) => b.start - a.start)) {
    if (s.kind === 'import-meta') continue;
    if (
      (s.kind === 'import' || s.kind === 'reexport') &&
      (s.specifier === TYPES_SPECIFIER || s.specifier === LEGACY_TYPES_SPECIFIER) &&
      s.empty
    ) {
      js = blank(js, s.start, s.end); // resto de `import { type X } from 'vnbobo'`
      continue;
    }
    blocking.push(`linha ${s.line}: ${s.specifier !== undefined ? `"${s.specifier}"` : 'import(…)'}`);
  }
  if (blocking.length) throw new ScriptNeedsBundlerError(module.id, module.entry, blocking.reverse());
  return js;
}

/** Via do Vite/rolldown, confinada (ver o cabeçalho). */
async function viteBundle(
  vite: typeof import('vite'),
  entry: string,
  scriptsDir: string,
  module: { id: string; entry: string },
  outDir: string,
): Promise<void> {
  let kit: Promise<string | null> | null = null;
  /** Código dos arquivos do projeto que entraram (a saída é conferida contra ele — `embeddedFileInOutput`). */
  const sources: string[] = [];
  const engine = engineDirs();
  const isEngine = (p: string): boolean => !isInside(scriptsDir, p) && engine.some((d) => isInside(d, p));
  let refusal: string | null = null;
  const refuse = (msg: string): never => {
    refusal ??= `Módulo ${module.id}: ${msg}`;
    throw new Error(refusal);
  };
  const where = (importer: string | undefined): string =>
    importer && isInside(scriptsDir, cleanId(importer))
      ? ` (em scripts/${relative(scriptsDir, cleanId(importer)).split('\\').join('/')})`
      : '';
  const only = 'um script só importa arquivos .ts, .js ou .mjs de dentro da pasta scripts/ (ou "vnbobo/kit")';

  const plugin: import('vite').Plugin = {
    name: 'vnbobo:scripts-confinados',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      // ajudante interno do Vite/rolldown (`\0…`) importando: resolução normal (o `load` abaixo ainda confere o arquivo)
      if (importer?.startsWith('\0')) return null;
      const fromProject = importer === undefined || isInside(scriptsDir, cleanId(importer));
      if (source.startsWith('\0')) {
        // módulos internos do Vite/rolldown passam; um "\0…" escrito no script não
        if (fromProject && !/^\0(vite\/|rolldown|commonjsHelpers)/.test(source))
          return refuse(`"${source.replace(/\0/g, '\\0')}"${where(importer)}: especificador inválido — ${only}`);
        return null;
      }
      if (!fromProject) {
        if (!isEngine(cleanId(importer!))) return refuse(`"${source}" importado de fora do projeto e da engine`);
        const r = await this.resolve(source, importer, { ...options, skipSelf: true });
        if (!r || r.external || (!r.id.startsWith('\0') && !isEngine(cleanId(r.id))))
          return refuse(`a engine importou "${source}", que não é da engine`);
        return r;
      }
      if (importer !== undefined) {
        if (isKitSpecifier(source)) {
          kit ??= kitBundle(vite);
          return (await kit) !== null ? KIT_VIRTUAL : refuse('"vnbobo/kit" não está disponível nesta instalação');
        }
        if (isTypesSpecifier(source))
          return refuse(
            `"${source}"${where(importer)}: "vnbobo" só tem TIPOS — escreva import type { … } from 'vnbobo' (ou importe "vnbobo/kit")`,
          );
        // relativo que SAI de scripts/ (pelo caminho, antes de resolver) — com ou sem query
        if (
          (source.startsWith('./') || source.startsWith('../')) &&
          !isInside(scriptsDir, resolve(dirname(cleanId(importer)), source.split(/[?#]/)[0]!))
        )
          return refuse(`"${source}"${where(importer)} fica fora da pasta scripts/ do projeto — ${only}`);
        if (/[?#]/.test(source))
          return refuse(
            `"${source}"${where(importer)}: import com "?" ou "#" (?raw, ?url, ?worker, ?inline…) não é permitido — ${only}`,
          );
        if (!source.startsWith('./') && !source.startsWith('../')) {
          const kind = /^node:/.test(source)
            ? 'é um módulo do Node'
            : /^[a-z][a-z0-9+.-]*:/i.test(source) && !/^[A-Za-z]:[\\/]/.test(source)
              ? 'é um endereço'
              : source.startsWith('/') || /^[A-Za-z]:[\\/]/.test(source)
                ? 'é um caminho absoluto'
                : 'é um pacote (npm)';
          return refuse(`"${source}"${where(importer)} ${kind} — ${only}`);
        }
      }
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!r) return refuse(`"${source}"${where(importer)} não existe`);
      if (r.external || r.id.startsWith('\0')) return refuse(`"${source}"${where(importer)}: ${only}`);
      const p = cleanId(r.id);
      if (!isInside(scriptsDir, p))
        return refuse(`"${source}"${where(importer)} fica fora da pasta scripts/ do projeto — ${only}`);
      if (!scriptExt(p)) return refuse(`"${source}"${where(importer)}: ${only} (CSS, JSON, imagem e texto não entram)`);
      return r;
    },
    async load(id) {
      if (id === KIT_VIRTUAL) return (await kit) ?? refuse('"vnbobo/kit" não está disponível nesta instalação');
      if (id.startsWith('\0')) return null;
      const p = cleanId(id);
      if (isInside(scriptsDir, p)) return !id.includes('?') && scriptExt(p) ? null : refuse(`"${id}": ${only}`);
      return isEngine(p) ? null : refuse(`"${id}" fica fora da pasta scripts/ do projeto`);
    },
    async transform(code, id) {
      if (id.startsWith('\0') || !isInside(scriptsDir, cleanId(id))) return null;
      // FALHA FECHADA: só segue o arquivo cuja árvore inteira foi lida e conferida (a árvore do leitor do próprio
      // rolldown, num worker com pilha grande — o leitor nativo na linha principal derrubava o processo)
      const file = `scripts/${relative(scriptsDir, cleanId(id)).split('\\').join('/')}`;
      if (code.length > SCRIPT_BUNDLE_LIMITS.maxChars)
        return refuse(
          `${file} tem ${code.length.toLocaleString('pt-BR')} caracteres (máximo ${SCRIPT_BUNDLE_LIMITS.maxChars.toLocaleString('pt-BR')}) — ` +
            'guarde dados grandes nas tabelas do projeto, não no código',
        );
      sources.push(code);
      const r = await astFactsOf(code, extname(cleanId(id)).toLowerCase() === '.ts' ? 'ts' : 'js');
      if (!r.ok)
        return refuse(
          'syntax' in r
            ? `erro ao empacotar ${module.entry}: erro de sintaxe em ${file}` +
                `${r.syntax.pos !== undefined ? ` (linha ${lineAt(code, r.syntax.pos)})` : ''}: ${r.syntax.message}`
            : `não foi possível conferir ${file} (${r.error}) — por segurança, o script não é empacotado`,
        );
      // `import.meta.env` passa (só BASE_URL/MODE/DEV/PROD/SSR: `envPrefix` impossível); o resto de `import.meta` não.
      // A árvore é a prova; o lexer confere de novo (defesa extra — na dúvida ele acha a mais)
      const firstOf = <T extends { start: number }>(xs: T[]): T | undefined => xs.sort((a, b) => a.start - b.start)[0];
      const meta =
        firstOf(r.facts.metas.filter((u) => u.member !== 'env')) ??
        firstOf(
          scanModuleSyntax(code)
            .filter((s) => s.kind === 'import-meta' && s.member !== 'env')
            .map((s) => ({ member: s.member, start: s.start })),
        );
      if (meta)
        return refuse(
          `import.meta${meta.member ? `.${meta.member}` : ''}${where(id)} (linha ${lineAt(code, meta.start)}) não é ` +
            'permitido em scripts: new URL(…, import.meta.url), import.meta.glob e workers puxariam arquivos do ' +
            'computador para o site — use o ctx (imagens, sons, tabelas)',
        );
      if (r.facts.depth > SCRIPT_BUNDLE_LIMITS.maxDepth)
        return refuse(
          `${file} tem código aninhado demais (${r.facts.depth} níveis; máximo ${SCRIPT_BUNDLE_LIMITS.maxDepth}) — ` +
            'o empacotador não aguenta; divida em funções e variáveis menores',
        );
      return null;
    },
  };

  // tudo numa pasta temporária vazia: raiz, `.env`, cache do Vite E a saída (só o `<id>.js` sai dela, conferido)
  const work = await mkdtemp(join(tmpdir(), 'vnbobo-scripts-'));
  const name = `${module.id}.js`;
  const out = join(work, 'saida');
  try {
    try {
      await vite.build({
        configFile: false,
        root: work,
        envDir: work,
        // nenhuma variável do AMBIENTE entra em `import.meta.env` (o padrão `VITE_` publicava as do shell/CI)
        envPrefix: NO_ENV_PREFIX,
        cacheDir: join(work, '.vite'),
        publicDir: false,
        logLevel: 'silent',
        css: { postcss: {} },
        plugins: [plugin],
        build: {
          lib: { entry, formats: ['es'], fileName: () => name },
          outDir: out,
          emptyOutDir: false,
          minify: true,
          sourcemap: false,
          copyPublicDir: false,
          modulePreload: false,
          reportCompressedSize: false,
          // minificação COMPLETA e sem comentários: no modo lib `es` o Vite não tira espaços e deixava
          // `//#region <caminho da pasta do projeto>` no JS publicado (estrutura de pastas do PC no site)
          rolldownOptions: { output: { codeSplitting: false, minify: true, comments: false } },
        },
      });
    } catch (e) {
      if (refusal) throw new CliError(refusal);
      const first = String((e as Error).message ?? e)
        .split('\n')
        .map((l) => l.replace(/\u001b\[[0-9;]*m/g, '').trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' — ');
      throw new CliError(`Módulo ${module.id}: erro ao empacotar ${module.entry}: ${first}`);
    }
    if (refusal) throw new CliError(refusal);
    const made = existsSync(out) ? readdirSync(out, { recursive: true }).map(String) : [];
    if (made.length !== 1 || made[0] !== name)
      throw new CliError(
        `Módulo ${module.id}: o empacotador gerou ${made.length ? made.join(', ') : 'nada'} (esperado: só ${name})`,
      );
    // defesa extra: nenhum arquivo do disco embutido na saída (o `data:` tem de estar escrito no código)
    const kitCode = kit ? await kit : null;
    const leak = embeddedFileInOutput(readFileSync(join(out, name), 'utf8'), kitCode ? [...sources, kitCode] : sources);
    if (leak)
      throw new CliError(
        `Módulo ${module.id}: o empacotador embutiu no script um arquivo que não está no código de scripts/ ` +
          `(${leak}) — recusado`,
      );
    copyFileSync(join(out, name), join(outDir, name));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
