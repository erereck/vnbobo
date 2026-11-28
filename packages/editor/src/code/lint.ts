/**
 * LINTS pt-BR do Editor de Scripts (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.3), sobre o TEXTO (fichas de `scan.ts`,
 * nada de executar): o que o TypeScript diria em inglês sobre um tipo anônimo — ou não diria — vira uma frase com o
 * conserto, na linha certa:
 *
 * - `eval`, `new Function`, `setTimeout("…")` → ERRO (o site publicado tem CSP sem `unsafe-eval`: falharia lá);
 * - `Math.random` → AVISO (quebra o replay e o save: use `ctx.rand`);
 * - import proibido → ERRO, a MESMA regra do empacotador (`@vnbobo/cli`, L04): só `import type … from 'vnbobo'`,
 *   `'vnbobo/kit'` e relativo `.ts/.js/.mjs` DENTRO de `scripts/`, sem `?`/`#`;
 * - NAVEGAR → ERRO com a explicação e o conserto: `go.to`, `go.next`, `GotoSlide`, `SlideShowWindow`,
 *   `ActivePresentation`… (as chamadas que o Erick mais usa no VBA — §D7.9): "scripts não navegam: termine com
 *   `ctx.go.end("saida")` e ligue "saida" a um slide em Minigame deste slide";
 * - VBA colado (`Dim`, `End Sub`) → AVISO apontando a Ajuda "Do VBA para o VNbobo".
 */
import { lineCol, matching, splitArgs, tokenize, type Token } from './scan.ts';
import { bridgeOf, NAVIGATION_FIX, VBA_BRIDGE } from './vba.ts';

export type LintSeverity = 'error' | 'warning' | 'info';

export interface LintFix {
  /** Rótulo do botão ("Trocar por ctx.go.end('saida')"). */
  readonly label: string;
  /** Trecho a trocar (índices do texto) e o texto novo. */
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

export interface LintDiagnostic {
  readonly from: number;
  readonly to: number;
  readonly severity: LintSeverity;
  /** Código estável (`script.navigate`, `script.eval`, `script.mathRandom`, `script.import`, `script.vba`). */
  readonly code: string;
  readonly message: string;
  readonly fix?: LintFix;
}

/** O que o import pode ser (a regra do empacotador seguro — `cli/src/scripts.ts`). */
const ONLY =
  'um script só importa arquivos .ts, .js ou .mjs de dentro da pasta scripts/ (ou "vnbobo/kit"; tipos com import type de "vnbobo")';
const SCRIPT_EXT = /\.(?:ts|js|mjs)$/;

/** Problema de um especificador de import (pt-BR), ou `null` se o empacotador aceita. */
export function importProblem(spec: string, file: string, typeOnly: boolean): string | null {
  // W19 (rename): `novelo` e `novelo/kit` — os nomes de antes de 24/10/2026 — valem iguais aos novos (scripts já escritos)
  const name = spec === 'novelo' || spec.startsWith('novelo/') ? `vnbobo${spec.slice('novelo'.length)}` : spec;
  if (name === 'vnbobo/kit') return null;
  if (name === 'vnbobo' || name.startsWith('vnbobo/'))
    return typeOnly
      ? name === 'vnbobo'
        ? null
        : `"${spec}" não existe — os tipos estão em "vnbobo" e o kit em "vnbobo/kit"`
      : `"vnbobo" só tem TIPOS — escreva import type { … } from 'vnbobo' (ou importe "vnbobo/kit")`;
  if (spec.startsWith('./') || spec.startsWith('../')) {
    if (/[?#]/.test(spec)) return `"${spec}": import com "?" ou "#" (?raw, ?url, ?worker…) não é permitido — ${ONLY}`;
    const depth = file.split('/').length - 2; // pastas abaixo de scripts/
    let up = 0;
    let level = depth;
    for (const seg of spec.split('/')) {
      if (seg === '..') {
        level--;
        if (level < 0) up++;
      } else if (seg !== '.' && seg !== '') level++;
    }
    if (up > 0) return `"${spec}" fica fora da pasta scripts/ do projeto — ${ONLY}`;
    const last = spec.split('/').pop() ?? '';
    if (/\.[A-Za-z0-9]+$/.test(last) && !SCRIPT_EXT.test(last))
      return `"${spec}": ${ONLY} (CSS, JSON, imagem e texto não entram)`;
    return null;
  }
  if (/^node:/.test(spec)) return `"${spec}" é um módulo do Node — ${ONLY}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(spec) && !/^[A-Za-z]:[\\/]/.test(spec)) return `"${spec}" é um endereço — ${ONLY}`;
  if (spec.startsWith('/') || /^[A-Za-z]:[\\/]/.test(spec)) return `"${spec}" é um caminho absoluto — ${ONLY}`;
  return `"${spec}" é um pacote (npm) — ${ONLY}`;
}

/** Nomes do VBA que um script não pode usar (navegar / apresentação). */
const FORBIDDEN = new Map<string, string>();
for (const b of VBA_BRIDGE) if (b.forbidden) for (const v of b.vba) FORBIDDEN.set(v.toLowerCase(), v);

/** Métodos de `go` que NÃO existem (o VBA navegava; o script termina com um resultado). */
const GO_NAV = new Set(['to', 'next', 'prev', 'goto', 'back', 'first', 'last', 'slide']);

/** Palavras do VBA que denunciam código colado (não são JavaScript). */
const VBA_WORDS = new Set(['Dim', 'ReDim', 'Sub', 'Then', 'ElseIf', 'Wend', 'ByVal', 'ByRef']);

/** O conserto da navegação num minigame: terminar com um resultado com nome. */
const GO_END = "ctx.go.end('saida')";

/** Fichas que terminam um comando (os argumentos do jeito do VBA param antes). */
const STATEMENT_END = new Set([';', '}', ')', ']']);

/** O nome do VBA é de IR PARA um slide (`GotoSlide`, `GoToNext`…)? */
function isGoto(vbaName: string): boolean {
  return bridgeOf(vbaName)?.insert?.includes('go.end') === true;
}

/** Os lints de um arquivo (`file` = caminho do projeto, para a regra dos imports relativos). */
export function lintScript(text: string, file = 'scripts/script.ts'): LintDiagnostic[] {
  const tokens = tokenize(text);
  const out: LintDiagnostic[] = [];
  const at = (k: number): Token | undefined => tokens[k];
  /** O arquivo fala com o `ctx` de um minigame (o conserto da navegação usa `ctx.go.end`). */
  const hasCtx = tokens.some((t) => t.kind === 'name' && t.text === 'ctx');
  let vbaWarned = false;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]!;
    if (t.kind !== 'name') continue;
    const prev = at(k - 1);
    const afterDot = prev?.kind === 'punct' && (prev.text === '.' || prev.text === '?.');
    const next = at(k + 1);
    // --- código montado em texto (CSP do site) ---
    if (t.text === 'eval' && !afterDot && next?.text === '(') {
      out.push({
        from: t.from,
        to: t.to,
        severity: 'error',
        code: 'script.eval',
        message:
          'eval(…): o site publicado BLOQUEIA (CSP sem unsafe-eval) — o script falharia aí. Escreva a lógica direto no código.',
      });
      continue;
    }
    if (t.text === 'Function' && !afterDot && next?.text === '(') {
      const isNew = prev?.text === 'new';
      out.push({
        from: isNew ? prev.from : t.from,
        to: t.to,
        severity: 'error',
        code: 'script.eval',
        message:
          'new Function(…): o site publicado BLOQUEIA (CSP sem unsafe-eval) — o script falharia aí. Escreva a função direto no código.',
      });
      continue;
    }
    if ((t.text === 'setTimeout' || t.text === 'setInterval') && next?.text === '(') {
      const arg = at(k + 2);
      if (arg?.kind === 'string' || arg?.kind === 'template')
        out.push({
          from: t.from,
          to: arg.to,
          severity: 'error',
          code: 'script.eval',
          message: `${t.text}("…") com texto: o site publicado BLOQUEIA (CSP sem unsafe-eval). Use ctx.after(segundos, () => { … }).`,
        });
      else
        out.push({
          from: t.from,
          to: t.to,
          severity: 'warning',
          code: 'script.timer',
          message: `${t.text} não para com a pausa nem quando o minigame termina: use ctx.after/ctx.every (relógio do jogo).`,
        });
      continue;
    }
    // --- sorteio ---
    if (t.text === 'random' && afterDot && at(k - 2)?.text === 'Math') {
      const m = at(k - 2)!;
      out.push({
        from: m.from,
        to: t.to,
        severity: 'warning',
        code: 'script.mathRandom',
        message:
          'Math.random quebra o replay e o save (o sorteio não tem semente): use ctx.rand.int(a, b), ctx.rand.float() ou ctx.rand.pick([…]).',
        fix: { label: 'Trocar por ctx.rand.float', from: m.from, to: t.to, insert: 'ctx.rand.float' },
      });
      continue;
    }
    // --- imports ---
    if (t.text === 'import' && !afterDot) {
      // `import(…)` dinâmico
      if (next?.text === '(') {
        const arg = at(k + 2);
        const spec = arg?.kind === 'string' ? arg.value : undefined;
        const problem =
          spec === undefined
            ? `import(…) com caminho calculado não é permitido — ${ONLY}`
            : importProblem(spec, file, false);
        if (problem)
          out.push({ from: t.from, to: (arg ?? t).to, severity: 'error', code: 'script.import', message: problem });
        continue;
      }
      if (next?.text === '.') continue; // import.meta
      // `import [type] … from 'x'` ou `import 'x'`
      let j = k + 1;
      let typeOnly = at(j)?.text === 'type' && at(j + 1)?.text !== 'from' && at(j + 1)?.text !== ',';
      let allInlineTypes = false;
      if (at(j)?.kind === 'string') {
        const s = at(j)!;
        const problem = importProblem(s.value ?? '', file, false);
        if (problem) out.push({ from: t.from, to: s.to, severity: 'error', code: 'script.import', message: problem });
        continue;
      }
      if (!typeOnly && at(j)?.text === '{') {
        // `import { type A, type B } from 'vnbobo'`: só tipos (cada item começa com `type`)
        const parts = splitArgs(tokens, j);
        allInlineTypes =
          parts.length > 0 && parts.every((p) => at(p.from)?.text === 'type' && at(p.from + 1)?.kind === 'name');
        j = matching(tokens, j);
      }
      while (j < tokens.length && at(j)?.text !== 'from' && at(j)?.text !== ';') j++;
      const s = at(j + 1);
      if (at(j)?.text === 'from' && s?.kind === 'string') {
        typeOnly ||= allInlineTypes;
        const problem = importProblem(s.value ?? '', file, typeOnly);
        if (problem) out.push({ from: t.from, to: s.to, severity: 'error', code: 'script.import', message: problem });
      }
      continue;
    }
    if (t.text === 'export' && !afterDot) {
      // `export … from 'x'` reexporta: a mesma regra
      let j = k + 1;
      const typeOnly = at(j)?.text === 'type';
      while (j < tokens.length && j < k + 200 && at(j)?.text !== 'from' && at(j)?.text !== ';' && at(j)?.text !== '=') {
        if (at(j)?.text === 'function' || at(j)?.text === 'const' || at(j)?.text === 'default') break;
        j++;
      }
      const s = at(j + 1);
      if (at(j)?.text === 'from' && s?.kind === 'string') {
        const problem = importProblem(s.value ?? '', file, typeOnly);
        if (problem) out.push({ from: t.from, to: s.to, severity: 'error', code: 'script.import', message: problem });
      }
      continue;
    }
    if (t.text === 'require' && !afterDot && next?.text === '(') {
      out.push({
        from: t.from,
        to: t.to,
        severity: 'error',
        code: 'script.import',
        message: `require(…) não existe nos scripts (módulos ES): use import … from './arquivo.ts' — ${ONLY}`,
      });
      continue;
    }
    // --- navegar ---
    if (t.text === 'go' && next?.text === '.' && at(k + 2)?.kind === 'name' && GO_NAV.has(at(k + 2)!.text)) {
      const m = at(k + 2)!;
      let end = m.to;
      let fixFrom = t.from;
      // `ctx.go.next()` inteiro (o conserto troca a chamada)
      if (afterDot && at(k - 2)?.kind === 'name') fixFrom = at(k - 2)!.from;
      if (at(k + 3)?.text === '(') end = (at(matching(tokens, k + 3)) ?? m).to;
      const recv = fixFrom === t.from ? 'go' : `${at(k - 2)!.text}.go`;
      out.push({
        from: fixFrom,
        to: end,
        severity: 'error',
        code: 'script.navigate',
        message: `${recv}.${m.text}(…) não existe — ${NAVIGATION_FIX}.`,
        fix: { label: `Trocar por ${recv}.end('saida')`, from: fixFrom, to: end, insert: `${recv}.end('saida')` },
      });
      k += 2;
      continue;
    }
    // o VBA escreve com maiúscula (o editor do VBA corrige a caixa): `currentSlide` de quem programa em JS passa
    const forbidden = /^[A-Z]/.test(t.text) ? FORBIDDEN.get(t.text.toLowerCase()) : undefined;
    if (forbidden) {
      const b = bridgeOf(forbidden);
      // a CADEIA inteira (`ActivePresentation.SlideShowWindow.View.GotoSlide 5`) é UM problema, a partir do começo dela
      let start = k;
      while (at(start - 1)?.text === '.' && at(start - 2)?.kind === 'name') start -= 2;
      let last = k;
      let navigates = isGoto(forbidden);
      while (at(last + 1)?.text === '.' && at(last + 2)?.kind === 'name') {
        last += 2;
        const f = FORBIDDEN.get(at(last)!.text.toLowerCase());
        if (f && isGoto(f)) navigates = true;
      }
      // os argumentos: `(…)` ou, no jeito do VBA, o resto da linha (`GotoSlide 5`)
      let end = at(last)!.to;
      let j = last + 1;
      if (at(j)?.text === '(') {
        j = matching(tokens, j);
        end = (at(j) ?? at(last)!).to;
      } else {
        while (at(j) && !/\n/.test(text.slice(at(j - 1)!.to, at(j)!.from)) && !STATEMENT_END.has(at(j)!.text)) {
          end = at(j)!.to;
          j++;
        }
        j--;
      }
      const note = (b?.note ?? '')
        .replace(/^scripts não navegam\s*/i, '')
        .replace(/^\((.*)\)$/, '$1')
        .trim();
      out.push({
        from: at(start)!.from,
        to: end,
        severity: 'error',
        code: 'script.navigate',
        message: `${t.text} é do PowerPoint (VBA) — ${NAVIGATION_FIX}${note ? `; ${note}` : ''}.`,
        // o conserto troca a linha inteira pelo fim com resultado (só num minigame — numa macro não há `ctx.go`)
        ...(navigates && hasCtx
          ? { fix: { label: `Trocar por ${GO_END}`, from: at(start)!.from, to: end, insert: GO_END } }
          : {}),
      });
      k = Math.max(k, j);
      continue;
    }
    // --- VBA colado ---
    if (
      !vbaWarned &&
      (VBA_WORDS.has(t.text) || (t.text === 'End' && /^(Sub|If|Function|With)$/.test(next?.text ?? '')))
    ) {
      vbaWarned = true;
      out.push({
        from: t.from,
        to: (t.text === 'End' && next ? next : t).to,
        severity: 'warning',
        code: 'script.vba',
        message:
          'Isto parece VBA (Dim, Sub, End Sub…): o script é JavaScript/TypeScript. Veja Ajuda › "Do VBA para o VNbobo" para o equivalente de cada chamada.',
      });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** Linha e coluna (1-based) de um diagnóstico. */
export function diagnosticPosition(text: string, d: Pick<LintDiagnostic, 'from'>): { line: number; column: number } {
  return lineCol(text, d.from);
}
