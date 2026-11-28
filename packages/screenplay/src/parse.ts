/**
 * Analisador do ROTEIRO v0 (`docs/ROTEIRO.md` §2–§5): texto `.vnr` → linhas (um nó por linha útil, com
 * arquivo:linha:coluna) → árvore (escolhas com ramos, condicionais). Puro. Dono: F8.03a (marco A).
 */
import type { LineRun } from '@vnbobo/format';
import { parseArgs, stripTrailingComment, type ArgToken } from './args.ts';
import { parseMarkup, splitAnchor } from './text.ts';
import type { ScreenplayDiagnostic, ScreenplaySource, SourceLocation } from './types.ts';

export const SCENE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export const LABEL_RE = /^[a-z0-9_][a-z0-9_-]*$/;
export const SPEAKER_RE = /^[A-Z][A-Z0-9_]*$/;
const DIRECTIVE_NAME_RE = /^[a-z][a-z0-9_-]*$/;
/** Nome de variável no roteiro (o ponto vira `__` — ROTEIRO.md §7). */
export const SCRIPT_VAR_RE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/;

/** Diretivas de ESTRUTURA (o analisador as trata; nenhuma extensão pode registrá-las). */
export const STRUCTURAL_DIRECTIVES: readonly string[] = ['cena', 'escolha', 'junta', 'se', 'senao', 'fim'];

/** Alvo de opção/salto: `#rotulo`, `CENA` ou `CENA#rotulo`. */
export interface JumpTarget {
  readonly scene?: string;
  readonly label?: string;
  readonly raw: string;
  readonly at: SourceLocation;
}

export interface Assignment {
  readonly name: string;
  readonly op: '=' | '+=' | '-=';
  readonly value: string;
  readonly at: SourceLocation;
}

export interface DirectiveNode {
  readonly kind: 'directive';
  readonly name: string;
  readonly args: readonly ArgToken[];
  readonly cond?: { readonly source: string; readonly at: SourceLocation };
  /** O texto dos argumentos (sem o nome), para as extensões que leem do jeito delas. */
  readonly rest: string;
  readonly restAt: SourceLocation;
  readonly at: SourceLocation;
}

export interface SpeechNode {
  readonly kind: 'speech';
  readonly speaker: string;
  /** `COD (expressão):` — `[arco/]nome`. */
  readonly expr?: string;
  /** `COD [sem-retrato]:` — marcas entre colchetes. */
  readonly flags: readonly string[];
  readonly text: string;
  readonly runs: readonly LineRun[];
  readonly plain: string;
  readonly anchor?: string;
  readonly at: SourceLocation;
}

export interface NarrationNode {
  readonly kind: 'narration';
  readonly text: string;
  readonly runs: readonly LineRun[];
  readonly plain: string;
  readonly anchor?: string;
  readonly at: SourceLocation;
}

export interface OptionNode {
  readonly kind: 'option';
  readonly text: string;
  readonly runs: readonly LineRun[];
  readonly plain: string;
  readonly target: JumpTarget;
  readonly attrs: readonly ArgToken[];
  readonly cond?: { readonly source: string; readonly at: SourceLocation };
  readonly assigns: readonly Assignment[];
  readonly anchor?: string;
  readonly at: SourceLocation;
}

export interface LabelNode {
  readonly kind: 'label';
  readonly name: string;
  readonly attrs: readonly ArgToken[];
  readonly at: SourceLocation;
}

export interface JumpNode {
  readonly kind: 'jump';
  readonly target: JumpTarget;
  readonly at: SourceLocation;
}

/** Um nó por linha útil (a "árvore sintática" plana dos testes de conformidade). */
export type LineNode = DirectiveNode | SpeechNode | NarrationNode | OptionNode | LabelNode | JumpNode;

export interface ChoiceBranch {
  readonly label: LabelNode;
  readonly body: readonly Stmt[];
  /** Como o ramo termina: `@junta`, salto, fim do arquivo ou (erro) caindo no ramo seguinte. */
  readonly end: 'junta' | 'jump' | 'eof' | 'fallthrough';
  readonly manter?: boolean;
  readonly endAt?: SourceLocation;
}

/** Comando da árvore. */
export type Stmt =
  | { readonly kind: 'box'; readonly node: SpeechNode | NarrationNode }
  | { readonly kind: 'directive'; readonly node: DirectiveNode }
  | { readonly kind: 'label'; readonly node: LabelNode }
  | { readonly kind: 'jump'; readonly node: JumpNode }
  | {
      readonly kind: 'choice';
      readonly node: DirectiveNode;
      readonly options: readonly OptionNode[];
      readonly branches: readonly ChoiceBranch[];
    }
  | {
      readonly kind: 'if';
      readonly node: DirectiveNode;
      readonly then: readonly Stmt[];
      readonly else?: readonly Stmt[];
      readonly endAt: SourceLocation;
      /** `@fim manter` (v0.1): depois do bloco fica o palco dos ramos (que têm de chegar com as mesmas identidades). */
      readonly manter?: boolean;
    }
  /** `@junta` dentro de um `@se` de um ramo: salto para a junção do ramo mais interno. */
  | { readonly kind: 'junta'; readonly node: DirectiveNode; readonly manter: boolean };

/** Uma cena analisada (um `.vnr`). */
export interface ParsedScene {
  readonly file: string;
  /** O ID do `@cena` (como escrito). */
  readonly id: string;
  readonly title?: string;
  readonly at: SourceLocation;
  /** Um nó por linha útil, na ordem. */
  readonly nodes: readonly LineNode[];
  /** A árvore (escolhas com ramos, condicionais). */
  readonly body: readonly Stmt[];
}

export interface ParseResult {
  /** `null` quando o arquivo não pôde ser analisado (os erros estão em `diagnostics`). */
  readonly scene: ParsedScene | null;
  readonly diagnostics: readonly ScreenplayDiagnostic[];
}

// ---------------------------------------------------------------------------------------------
// Linhas
// ---------------------------------------------------------------------------------------------

function parseTarget(raw: string, at: SourceLocation): JumpTarget | string {
  const t = raw.trim();
  if (t.startsWith('#')) {
    const label = t.slice(1);
    return LABEL_RE.test(label) ? { label, raw: t, at } : `rótulo inválido no alvo "${t}"`;
  }
  const [scene, label, extra] = t.split('#');
  if (extra !== undefined || !scene || !SCENE_ID_RE.test(scene))
    return `alvo inválido "${t}" (use #rotulo, CENA ou CENA#rotulo)`;
  if (label !== undefined && !LABEL_RE.test(label)) return `rótulo inválido no alvo "${t}"`;
  return label !== undefined ? { scene, label, raw: t, at } : { scene, raw: t, at };
}

/** Separa atribuições `a = 1; b += 2` (fora de aspas e colchetes). */
function parseAssignments(text: string, at: SourceLocation, err: (m: string, a: SourceLocation) => void): Assignment[] {
  const parts: { s: string; off: number }[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ';' && depth === 0) {
      parts.push({ s: text.slice(start, i), off: start });
      start = i + 1;
    }
  }
  parts.push({ s: text.slice(start), off: start });
  const out: Assignment[] = [];
  for (const p of parts) {
    if (!p.s.trim()) continue;
    const lead = p.s.length - p.s.trimStart().length;
    const pat = { file: at.file, line: at.line, column: at.column + p.off + lead };
    const m = /^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*(\+=|-=|=)(?!=)\s*(.+?)\s*$/.exec(p.s);
    if (!m) {
      err(`atribuição inválida "${p.s.trim()}" (use nome = valor, nome += valor ou nome -= valor)`, pat);
      continue;
    }
    if (!SCRIPT_VAR_RE.test(m[1] as string)) {
      err(`nome de variável inválido "${m[1] as string}"`, pat);
      continue;
    }
    out.push({ name: m[1] as string, op: m[2] as Assignment['op'], value: m[3] as string, at: pat });
  }
  return out;
}

/** Acha o `{` que casa com o `}` final (fora de aspas); -1 se não houver. */
function trailingBraceStart(text: string): number {
  if (!text.endsWith('}')) return -1;
  let quote: string | null = null;
  const opens: number[] = [];
  let lastPairStart = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '{') opens.push(i);
    else if (c === '}') {
      const s = opens.pop();
      if (s !== undefined && opens.length === 0) lastPairStart = s;
    }
  }
  return lastPairStart;
}

/** Posição de ` -> ` fora de aspas; -1 se não houver. */
function arrowIndex(text: string): number {
  let quote: string | null = null;
  for (let i = 0; i < text.length - 1; i++) {
    const c = text[i] as string;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"') quote = c;
    else if (c === '-' && text[i + 1] === '>' && (i === 0 || /\s/.test(text[i - 1] as string))) return i;
  }
  return -1;
}

class LineParser {
  readonly diagnostics: ScreenplayDiagnostic[] = [];
  private readonly file: string;
  constructor(file: string) {
    this.file = file;
  }

  loc(line: number, column: number): SourceLocation {
    return { file: this.file, line, column };
  }

  error(code: string, message: string, at: SourceLocation): void {
    this.diagnostics.push({ severity: 'error', code, message, at });
  }

  warn(code: string, message: string, at: SourceLocation): void {
    this.diagnostics.push({ severity: 'warning', code, message, at });
  }

  markup(text: string, at: SourceLocation): { runs: LineRun[]; plain: string } {
    const r = parseMarkup(text);
    if (r.unpaired) this.warn('sintaxe.marcacao', 'marcador de ênfase (* ou **) sem par: ficou como texto', at);
    return { runs: r.runs, plain: r.plain };
  }

  /** Uma linha (sem o fim de linha) → nó, ou `null` (vazia/comentário/erro). */
  line(raw: string, lineNo: number): LineNode | null {
    const indent = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (!body || body.startsWith('//')) return null;
    const col = indent + 1;
    const at = this.loc(lineNo, col);
    const c = body[0] as string;
    if (c === '@') return this.directive(body, lineNo, col);
    if (c === '>' && !body.startsWith('->')) {
      const rest = body.slice(1);
      const lead = rest.length - rest.trimStart().length;
      const textAt = this.loc(lineNo, col + 1 + lead);
      const a = splitAnchor(rest.trim());
      if (!a.text) {
        this.error('sintaxe.caixa', 'narração vazia', at);
        return null;
      }
      const m = this.markup(a.text, textAt);
      return { kind: 'narration', text: a.text, ...m, ...(a.anchor ? { anchor: a.anchor } : {}), at };
    }
    if (c === '*') return this.option(body, lineNo, col);
    if (c === '#') {
      const content = stripTrailingComment(body.slice(1));
      const m = /^(\S*)(.*)$/.exec(content) as RegExpExecArray;
      const name = m[1] as string;
      if (!LABEL_RE.test(name)) {
        this.error('sintaxe.rotulo', `rótulo inválido "#${name}" (use letras minúsculas, números, _ e -)`, at);
        return null;
      }
      const args = parseArgs(m[2] as string, this.loc(lineNo, col + 1 + name.length));
      for (const e of args.errors) this.error('sintaxe.argumento', e.message, e.at);
      return { kind: 'label', name, attrs: args.tokens, at };
    }
    if (body.startsWith('->')) {
      const t = stripTrailingComment(body.slice(2)).trim();
      const tat = this.loc(lineNo, col + body.indexOf(t, 2));
      if (!t) {
        this.error('sintaxe.salto', 'salto sem alvo', at);
        return null;
      }
      const target = parseTarget(t, tat);
      if (typeof target === 'string') {
        this.error('sintaxe.salto', target, tat);
        return null;
      }
      return { kind: 'jump', target, at };
    }
    // fala
    const m = /^([A-Z][A-Z0-9_]*)[ \t]*(?:\(([^)]*)\))?[ \t]*(?:\[([^\]]*)\])?[ \t]*:(?:[ \t]+(.*))?$/.exec(body);
    if (m) {
      const text = (m[4] ?? '').trim();
      const textCol = col + body.length - (m[4] ?? '').length;
      const textAt = this.loc(lineNo, textCol);
      if (!text) {
        this.error('sintaxe.caixa', `fala de ${m[1] as string} sem texto (escreva "COD: texto")`, at);
        return null;
      }
      const a = splitAnchor(text);
      const expr = m[2]?.trim();
      const flags = (m[3] ?? '')
        .split(/[,\s]+/)
        .map((f) => f.trim())
        .filter(Boolean);
      for (const f of flags)
        if (f !== 'sem-retrato')
          this.error('sintaxe.caixa', `marca desconhecida [${f}] na fala (conhecida: sem-retrato)`, at);
      if (m[2] !== undefined && !expr) this.error('sintaxe.caixa', 'expressão vazia entre parênteses', at);
      const mk = this.markup(a.text, textAt);
      return {
        kind: 'speech',
        speaker: m[1] as string,
        ...(expr ? { expr } : {}),
        flags,
        text: a.text,
        ...mk,
        ...(a.anchor ? { anchor: a.anchor } : {}),
        at,
      };
    }
    this.error(
      'sintaxe.linha',
      'linha não reconhecida (use @diretiva, > narração, COD: fala, * opção, #rótulo, -> salto ou // comentário)',
      at,
    );
    return null;
  }

  directive(body: string, lineNo: number, col: number): DirectiveNode | null {
    const at = this.loc(lineNo, col);
    const m = /^@(\S*)(.*)$/.exec(body) as RegExpExecArray;
    const name = m[1] as string;
    if (!DIRECTIVE_NAME_RE.test(name)) {
      this.error('sintaxe.diretiva', `nome de diretiva inválido "@${name}"`, at);
      return null;
    }
    const rest = m[2] as string;
    const restAt = this.loc(lineNo, col + 1 + name.length);
    const args = parseArgs(rest, restAt);
    for (const e of args.errors) this.error('sintaxe.argumento', e.message, e.at);
    const seen = new Set<string>();
    for (const t of args.tokens)
      if (t.kind === 'named') {
        if (seen.has(t.key as string)) this.error('sintaxe.argumento', `atributo repetido "${t.key as string}"`, t.at);
        seen.add(t.key as string);
      }
    return {
      kind: 'directive',
      name,
      args: args.tokens,
      ...(args.cond ? { cond: args.cond } : {}),
      rest: stripTrailingComment(rest).trim(),
      restAt,
      at,
    };
  }

  option(body: string, lineNo: number, col: number): OptionNode | null {
    const at = this.loc(lineNo, col);
    let text = stripTrailingComment(body.slice(1));
    const lead = text.length - text.trimStart().length;
    text = text.trim();
    const base = col + 1 + lead;
    const a = splitAnchor(text);
    text = a.text;
    let assigns: Assignment[] = [];
    const brace = trailingBraceStart(text);
    if (brace >= 0) {
      const inner = text.slice(brace + 1, -1);
      assigns = parseAssignments(inner, this.loc(lineNo, base + brace + 1), (msg, where) =>
        this.error('sintaxe.opcao', msg, where),
      );
      text = text.slice(0, brace).trimEnd();
    }
    const arrow = arrowIndex(text);
    if (arrow < 0) {
      this.error('sintaxe.opcao', 'opção sem alvo (use "* texto -> alvo")', at);
      return null;
    }
    const label = text.slice(0, arrow).trim();
    if (!label) {
      this.error('sintaxe.opcao', 'opção sem texto', at);
      return null;
    }
    const after = text.slice(arrow + 2);
    const afterAt = this.loc(lineNo, base + arrow + 2);
    const args = parseArgs(after, afterAt);
    for (const e of args.errors) this.error('sintaxe.argumento', e.message, e.at);
    const first = args.tokens[0];
    if (!first || first.kind !== 'word') {
      this.error('sintaxe.opcao', 'opção sem alvo depois de "->"', afterAt);
      return null;
    }
    const target = parseTarget(first.value, first.at);
    if (typeof target === 'string') {
      this.error('sintaxe.opcao', target, first.at);
      return null;
    }
    const attrs = args.tokens.slice(1);
    for (const t of attrs)
      if (t.kind !== 'named') this.error('sintaxe.opcao', `texto solto depois do alvo: "${t.value}"`, t.at);
    const mk = this.markup(label, this.loc(lineNo, base));
    return {
      kind: 'option',
      text: label,
      ...mk,
      target,
      attrs: attrs.filter((t) => t.kind === 'named'),
      ...(args.cond ? { cond: args.cond } : {}),
      assigns,
      ...(a.anchor ? { anchor: a.anchor } : {}),
      at,
    };
  }
}

// ---------------------------------------------------------------------------------------------
// Estrutura
// ---------------------------------------------------------------------------------------------

interface SeqContext {
  /** Rótulos dos ramos do menu mais interno (no nível do ramo). */
  readonly branchLabels?: ReadonlySet<string>;
  /** Estamos no nível de cima de um ramo (`@junta`/salto encerram o ramo). */
  readonly branchTop: boolean;
  /** Dentro de algum ramo (um `@junta` aninhado vira salto para a junção). */
  readonly inBranch: boolean;
  /** Dentro de `@se` (aceita `@senao`/`@fim`). */
  readonly inIf: boolean;
}

type SeqEnd =
  | { kind: 'eof' }
  | { kind: 'junta'; node: DirectiveNode; manter: boolean }
  | { kind: 'jump' }
  | { kind: 'senao'; node: DirectiveNode }
  | { kind: 'fim'; node: DirectiveNode }
  | { kind: 'sibling'; node: LabelNode };

class TreeBuilder {
  i = 0;
  private readonly nodes: readonly LineNode[];
  private readonly p: LineParser;
  constructor(nodes: readonly LineNode[], p: LineParser) {
    this.nodes = nodes;
    this.p = p;
  }

  peek(): LineNode | undefined {
    return this.nodes[this.i];
  }

  seq(ctx: SeqContext): { stmts: Stmt[]; end: SeqEnd } {
    const stmts: Stmt[] = [];
    while (this.i < this.nodes.length) {
      const n = this.nodes[this.i] as LineNode;
      if (n.kind === 'directive') {
        if (n.name === 'se') {
          this.i++;
          stmts.push(this.ifBlock(n, ctx));
          continue;
        }
        if (n.name === 'senao' || n.name === 'fim') {
          if (ctx.inIf) {
            this.i++;
            return { stmts, end: n.name === 'senao' ? { kind: 'senao', node: n } : { kind: 'fim', node: n } };
          }
          this.p.error('sintaxe.bloco', `@${n.name} sem @se aberto`, n.at);
          this.i++;
          continue;
        }
        if (n.name === 'escolha') {
          this.i++;
          stmts.push(this.choice(n, ctx));
          continue;
        }
        if (n.name === 'junta') {
          const manter = n.args.some((t) => t.kind === 'word' && t.value === 'manter');
          for (const t of n.args)
            if (!(t.kind === 'word' && t.value === 'manter'))
              this.p.error('sintaxe.argumento', `@junta só aceita "manter" (veio "${t.value}")`, t.at);
          this.i++;
          if (ctx.branchTop) return { stmts, end: { kind: 'junta', node: n, manter } };
          if (ctx.inBranch) {
            stmts.push({ kind: 'junta', node: n, manter });
            continue;
          }
          this.p.error('sintaxe.ramo', '@junta fora de um ramo de escolha', n.at);
          continue;
        }
        if (n.name === 'cena') {
          this.p.error('sintaxe.cena', '@cena repetido (uma cena por arquivo)', n.at);
          this.i++;
          continue;
        }
        stmts.push({ kind: 'directive', node: n });
        this.i++;
        continue;
      }
      if (n.kind === 'label') {
        if (ctx.branchLabels?.has(n.name)) {
          if (ctx.branchTop) return { stmts, end: { kind: 'sibling', node: n } };
          this.p.error(
            'sintaxe.ramo',
            `o ramo cai dentro do ramo #${n.name} (termine o ramo com @junta ou um salto antes)`,
            n.at,
          );
        }
        stmts.push({ kind: 'label', node: n });
        this.i++;
        continue;
      }
      if (n.kind === 'jump') {
        stmts.push({ kind: 'jump', node: n });
        this.i++;
        if (ctx.branchTop) return { stmts, end: { kind: 'jump' } };
        continue;
      }
      if (n.kind === 'option') {
        this.p.error('sintaxe.opcao', 'opção (*) fora de uma @escolha', n.at);
        this.i++;
        continue;
      }
      stmts.push({ kind: 'box', node: n });
      this.i++;
    }
    return { stmts, end: { kind: 'eof' } };
  }

  ifBlock(node: DirectiveNode, outer: SeqContext): Stmt {
    if (!node.cond && node.rest.trim()) {
      // `@se <cond>` sem a palavra "se" nos argumentos: a condição é o resto da linha
    }
    const inner: SeqContext = {
      inIf: true,
      inBranch: outer.inBranch,
      branchTop: false,
      ...(outer.branchLabels ? { branchLabels: outer.branchLabels } : {}),
    };
    const then = this.seq(inner);
    let elseStmts: Stmt[] | undefined;
    let end = then.end;
    if (end.kind === 'senao') {
      const e = this.seq(inner);
      elseStmts = e.stmts;
      end = e.end;
      if (end.kind === 'senao') this.p.error('sintaxe.bloco', '@senao repetido no mesmo @se', end.node.at);
    }
    if (end.kind !== 'fim') this.p.error('sintaxe.bloco', '@se sem @fim', node.at);
    const endAt = end.kind === 'fim' || end.kind === 'senao' ? end.node.at : node.at;
    let manter = false;
    // outro argumento = AVISO, não erro: a v0 aceitava (e ignorava) argumentos no @fim, e a v0.x não pode recusar um
    // arquivo que a v0 aceitava (ROTEIRO.md, regra de mudança; §13). Vira erro só numa v1, com o conversor.
    if (end.kind === 'fim')
      for (const t of end.node.args) {
        if (t.kind === 'word' && t.value === 'manter') manter = true;
        else this.p.warn('sintaxe.argumento', `@fim só aceita "manter": "${t.value}" foi ignorado`, t.at);
      }
    return {
      kind: 'if',
      node,
      then: then.stmts,
      ...(elseStmts ? { else: elseStmts } : {}),
      endAt,
      ...(manter ? { manter } : {}),
    };
  }

  choice(node: DirectiveNode, outer: SeqContext): Stmt {
    const options: OptionNode[] = [];
    while (this.peek()?.kind === 'option') options.push(this.nodes[this.i++] as OptionNode);
    if (options.length === 0) this.p.error('sintaxe.opcao', '@escolha sem opções (* texto -> alvo)', node.at);
    const local = new Set(
      options.filter((o) => !o.target.scene && o.target.label).map((o) => o.target.label as string),
    );
    const branches: ChoiceBranch[] = [];
    const used = new Set<string>();
    for (;;) {
      const n = this.peek();
      if (!n || n.kind !== 'label' || !local.has(n.name) || used.has(n.name)) break;
      used.add(n.name);
      this.i++;
      const r = this.seq({ branchLabels: local, branchTop: true, inBranch: true, inIf: false });
      if (r.end.kind === 'sibling') {
        this.p.error(
          'sintaxe.ramo',
          `o ramo #${n.name} cai dentro do ramo #${r.end.node.name} (termine com @junta ou um salto)`,
          r.end.node.at,
        );
        branches.push({ label: n, body: r.stmts, end: 'fallthrough', endAt: r.end.node.at });
        continue;
      }
      if (r.end.kind === 'junta')
        branches.push({ label: n, body: r.stmts, end: 'junta', manter: r.end.manter, endAt: r.end.node.at });
      else if (r.end.kind === 'jump') branches.push({ label: n, body: r.stmts, end: 'jump' });
      else {
        branches.push({ label: n, body: r.stmts, end: 'eof' });
        break;
      }
    }
    void outer;
    return { kind: 'choice', node, options, branches };
  }
}

/** Analisa um `.vnr`. */
export function parseScreenplay(source: ScreenplaySource): ParseResult {
  const p = new LineParser(source.name);
  let text = source.text;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r?\n/);
  const nodes: LineNode[] = [];
  lines.forEach((raw, k) => {
    const n = p.line(raw, k + 1);
    if (n) nodes.push(n);
  });
  // anexos de opção soltos, âncoras e rótulos únicos
  const anchors = new Map<string, SourceLocation>();
  const labels = new Map<string, SourceLocation>();
  for (const n of nodes) {
    if ((n.kind === 'speech' || n.kind === 'narration' || n.kind === 'option') && n.anchor) {
      const prev = anchors.get(n.anchor);
      if (prev) p.error('sintaxe.ancora', `âncora ^${n.anchor} repetida (já usada na linha ${prev.line})`, n.at);
      else anchors.set(n.anchor, n.at);
    }
    if (n.kind === 'label') {
      const prev = labels.get(n.name);
      if (prev) p.error('sintaxe.rotulo', `rótulo #${n.name} repetido (já definido na linha ${prev.line})`, n.at);
      else labels.set(n.name, n.at);
    }
  }
  const first = nodes[0];
  if (!first || first.kind !== 'directive' || first.name !== 'cena') {
    p.error(
      'sintaxe.cena',
      'a 1ª linha útil tem de ser "@cena <ID>"',
      first?.at ?? { file: source.name, line: 1, column: 1 },
    );
    return { scene: null, diagnostics: p.diagnostics };
  }
  const idTok = first.args.find((t) => t.kind === 'word');
  const id = idTok?.value ?? '';
  if (!SCENE_ID_RE.test(id)) {
    p.error('sintaxe.cena', `ID de cena inválido "${id}" (letras, números, _ e -)`, idTok?.at ?? first.at);
    return { scene: null, diagnostics: p.diagnostics };
  }
  for (const t of first.args)
    if (t !== idTok && !(t.kind === 'named' && t.key === 'titulo'))
      p.error('sintaxe.argumento', `@cena só aceita o ID e titulo="…" (veio "${t.value}")`, t.at);
  const title = first.args.find((t) => t.kind === 'named' && t.key === 'titulo')?.value;
  const builder = new TreeBuilder(nodes.slice(1), p);
  const body = builder.seq({ branchTop: false, inBranch: false, inIf: false }).stmts;
  return {
    scene: { file: source.name, id, ...(title !== undefined ? { title } : {}), at: first.at, nodes, body },
    diagnostics: p.diagnostics,
  };
}
