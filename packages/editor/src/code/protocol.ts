/**
 * Contrato entre o editor e a rota dos SCRIPTS do servidor local (`dev/scripts-route.ts` — dono: L10; PLANO_F6 L10,
 * F6_DESENHO §D7.3/§D7.5/§D7.6). Só tipos, constantes e funções puras (o servidor e o navegador importam).
 *
 * ```
 * GET  /__vnbobo/scripts/status                         → ScriptsStatus
 * POST /__vnbobo/scripts/bundle    BundleRequest          → BundleReply        (pedido CONFIÁVEL + `trusted: true`)
 * GET  /__vnbobo/scripts/js/<hash>/scripts/<id>.js      → o JS empacotado (guardado em memória pelo `bundle`)
 * POST /__vnbobo/scripts/check     CheckRequest           → CheckReply         (idem)
 * GET  /__vnbobo/scripts/types/<raiz>/<id>              → TypesReply (o que está velho)
 * POST /__vnbobo/scripts/types/<raiz>/<id>              → TypesReply (regrava `vnbobo.d.ts`, `vnbobo-kit.d.ts`,
 *                                                         `tsconfig.json` em `scripts/` — só o que mudou)
 * GET  /__vnbobo/scripts/watch/<raiz>/<id>?since=<n>    → WatchReply (espera até `WATCH_WAIT_MS` por mudança)
 * GET  /__vnbobo/scripts/vba/<raiz>/<id>                → VbaListReply (`import/vba/**`, SÓ LEITURA)
 * GET  /__vnbobo/scripts/vba/<raiz>/<id>/<caminho>      → texto do arquivo VBA
 * GET  /__vnbobo/scripts/vba/<raiz>/<id>?macro=<nome>   → VbaMacroReply (o `Sub`/`Function` da macro)
 * ```
 *
 * **Confiança** (F6_DESENHO §D7.6): o `bundle` e o `check` exigem `trusted: true` no corpo — o editor só manda
 * quando o projeto tem a confiança DESTE navegador (`trust.ts`); sem ela a rota responde 403 sem tocar no
 * empacotador nem no TypeScript (o espião de `test/scripts-route.test.ts` confere). O servidor nunca EXECUTA o que
 * chega: empacota pelo empacotador seguro da CLI (`bundleScript`, L04-A) numa pasta temporária que só tem os
 * `scripts/` enviados.
 */

/** Prefixo da rota no servidor local. */
export const SCRIPTS_ROUTE_PREFIX = 'scripts';
/** Caminho da rota no navegador. */
export const SCRIPTS_API = `/__vnbobo/${SCRIPTS_ROUTE_PREFIX}`;

/** Limites do que o editor manda (o mesmo 1 MB por arquivo da rota `fs/`). */
export const SCRIPT_POST_LIMITS = {
  /** Arquivos por pedido. */
  files: 400,
  /** Bytes por arquivo (texto UTF-8). */
  fileBytes: 1024 * 1024,
  /** Bytes do corpo inteiro. */
  bodyBytes: 16 * 1024 * 1024,
} as const;

/** Quanto o `watch` espera por uma mudança antes de responder vazio (ms). */
export const WATCH_WAIT_MS = 25_000;

/** Um módulo de script do projeto (`ModuleDecl` com `entry` em `scripts/`). */
export interface ScriptModuleRef {
  readonly id: string;
  readonly entry: string;
}

export interface ScriptsStatus {
  readonly ready: true;
  /** Empacotador disponível: `vite` (repositório) ou `strip` (pacote portátil — scripts de UM arquivo). */
  readonly bundler: 'vite' | 'strip';
  /** Erros de tipo pelo TypeScript do repositório (`tsc`) ou só sintaxe (`syntax`). */
  readonly types: 'tsc' | 'syntax';
  /** Versão dos tipos gerados (`dts.ts`). */
  readonly typesVersion: string;
}

export interface BundleRequest {
  /** O projeto tem a confiança deste navegador (sem isto: 403, nada empacotado). */
  readonly trusted: boolean;
  readonly modules: readonly ScriptModuleRef[];
  /** Texto de TODOS os scripts do autor (`scripts/**` — imports relativos entre eles). */
  readonly files: Readonly<Record<string, string>>;
  /** Módulos a empacotar (padrão: todos de `modules`). */
  readonly ids?: readonly string[];
}

export type BundleResult =
  | {
      readonly ok: true;
      /** Endereço do JS (`/__vnbobo/scripts/js/<hash>/scripts/<id>.js`) — mesmo texto = mesmo endereço. */
      readonly url: string;
      readonly hash: string;
      readonly bytes: number;
      /** `vite` (empacotado e minificado) ou `strip` (um arquivo, linhas no lugar). */
      readonly bundler: 'vite' | 'strip';
      /** O JS servido tem as MESMAS linhas do arquivo (erro com arquivo:linha certos)? */
      readonly exactLines: boolean;
      readonly warnings: readonly string[];
      readonly ms: number;
    }
  | { readonly ok: false; readonly error: string; readonly ms: number };

export interface BundleReply {
  readonly results: Readonly<Record<string, BundleResult>>;
}

export interface CheckRequest {
  readonly trusted: boolean;
  readonly files: Readonly<Record<string, string>>;
  readonly modules?: readonly ScriptModuleRef[];
  /** Também passa pelo empacotador (as recusas dele viram problemas) — no Salvar. */
  readonly bundle?: boolean;
}

export type DiagnosticSource = 'ts' | 'syntax' | 'bundler';

export interface ScriptDiagnostic {
  /** `scripts/…` (ou `''` quando o problema é do módulo inteiro). */
  readonly file: string;
  /** 1-based (0 = sem linha). */
  readonly line: number;
  readonly column: number;
  readonly severity: 'error' | 'warning';
  /** `TS2339`, `syntax`, `bundler`. */
  readonly code: string;
  readonly message: string;
  readonly source: DiagnosticSource;
}

export interface CheckReply {
  readonly engine: 'tsc' | 'syntax';
  readonly diagnostics: readonly ScriptDiagnostic[];
  readonly ms: number;
}

export interface TypesReply {
  readonly version: string;
  /** Arquivos velhos (GET) ou regravados (POST). */
  readonly files: readonly string[];
}

export interface WatchReply {
  /** Número da última mudança vista (o próximo `since`). */
  readonly seq: number;
  /** Caminhos `scripts/…` que mudaram desde `since` (sem os tipos gerados). */
  readonly changed: readonly string[];
}

export interface VbaListReply {
  /** `import/vba/<capítulo>/<Módulo>.bas` (só leitura). */
  readonly files: readonly string[];
}

export interface VbaMacroReply {
  readonly file: string;
  /** Linha (1-based) do `Sub`/`Function`. */
  readonly line: number;
  /** O texto do `Sub … End Sub` (ou `null` se não achou). */
  readonly text: string | null;
}

/** Caminho de script que a rota aceita (o mesmo critério do `isScriptPath` do editor e da rota `fs/`). */
export function isPostedScriptPath(path: string): boolean {
  if (!/^scripts\/(?:[^/]+\/)*[^/]+\.(?:ts|js|mjs)$/.test(path)) return false;
  return path
    .split('/')
    .every(
      (seg) =>
        seg !== '' &&
        seg !== '.' &&
        seg !== '..' &&
        !/[\\:*?"<>|#\x00-\x1f]/.test(seg) &&
        !/[. ]$/.test(seg) &&
        !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(seg),
    );
}

/** Arquivo VBA servido (só leitura): `import/vba/**.{bas,cls,frm}`, segmentos portáteis. */
export function isVbaPath(path: string): boolean {
  if (!/^import\/vba\/(?:[^/]+\/)*[^/]+\.(?:bas|cls|frm)$/i.test(path)) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && !/[\\:*?"<>|\x00-\x1f]/.test(seg));
}

/**
 * Acha o `Sub`/`Function` de uma macro num texto VBA (sem diferenciar maiúsculas, como o VBA): devolve a linha
 * (1-based) e o bloco até o `End Sub`/`End Function`. Puro.
 */
export function findVbaMacro(text: string, macro: string): { line: number; text: string } | null {
  const name = macro.includes('.') ? macro.slice(macro.lastIndexOf('.') + 1) : macro;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
  const lines = text.split(/\r\n|\r|\n/);
  const start = new RegExp(`^\\s*(?:(?:Public|Private|Friend)\\s+)?(?:Static\\s+)?(Sub|Function)\\s+${name}\\b`, 'i');
  for (let i = 0; i < lines.length; i++) {
    const m = start.exec(lines[i]!);
    if (!m) continue;
    const end = new RegExp(`^\\s*End\\s+${m[1]}\\b`, 'i');
    let j = i;
    while (j < lines.length - 1 && !end.test(lines[j]!)) j++;
    return { line: i + 1, text: lines.slice(i, j + 1).join('\n') };
  }
  return null;
}

/**
 * Lê a saída do `tsc --pretty false` (`scripts/x.ts(3,5): error TS2339: …`) em diagnósticos. Linhas de
 * continuação (mensagens com várias linhas) entram na mensagem anterior. Puro.
 */
export function parseTscOutput(out: string): ScriptDiagnostic[] {
  const diags: ScriptDiagnostic[] = [];
  let last: { -readonly [K in keyof ScriptDiagnostic]: ScriptDiagnostic[K] } | null = null;
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.replace(/\u001b\[[0-9;]*m/g, '');
    const m = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/.exec(line);
    if (m) {
      const file = m[1]!.split('\\').join('/');
      last = {
        file: file.startsWith('scripts/') ? file : file.slice(Math.max(0, file.lastIndexOf('scripts/'))),
        line: Number(m[2]),
        column: Number(m[3]),
        severity: m[4] === 'warning' ? 'warning' : 'error',
        code: m[5]!,
        message: m[6]!,
        source: 'ts',
      };
      diags.push(last);
      continue;
    }
    const g = /^(?:error|warning) (TS\d+): (.*)$/.exec(line);
    if (g) {
      last = { file: '', line: 0, column: 0, severity: 'error', code: g[1]!, message: g[2]!, source: 'ts' };
      diags.push(last);
      continue;
    }
    if (last && /^\s+\S/.test(line)) last.message += ` ${line.trim()}`;
  }
  return diags;
}

/** O "(linha N)" de uma recusa do empacotador (pt-BR), para pôr o problema na linha certa. */
export function bundlerProblemLine(message: string): number {
  const m = /\(linha (\d+)\)/.exec(message) ?? /linha (\d+)/.exec(message);
  return m ? Number(m[1]) : 0;
}

/** O arquivo `scripts/…` citado numa recusa do empacotador (ou `''`). */
export function bundlerProblemFile(message: string): string {
  const m = /(scripts\/[^\s"'():,]+\.(?:ts|js|mjs))/.exec(message);
  return m ? m[1]! : '';
}
