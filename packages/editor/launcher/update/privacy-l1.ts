/**
 * A varredura do L1 (`@vnbobo/privacy`, `scanFiles` — "U1 antes de assinar as partes da atualização") SOMADA à
 * varredura mínima da U1 (`privacy.ts`) no `--release`: achou classe A bloqueando = nada é assinado. O relatório
 * leva só o ARQUIVO e o TIPO (`L1/<tipo>`), nunca o trecho achado.
 *
 * Carregamento (contorno até o gancho): o editor ainda não depende de `@vnbobo/privacy` (a junção
 * `node_modules/@vnbobo/privacy` e a linha `"@vnbobo/privacy": "*"` no `package.json` do editor são pedidos — CONTRACT
 * do editor, seção U1). Por isso o módulo é achado em tempo de execução: pelo nome do pacote, se a junção existir;
 * senão pelo arquivo `tools/privacy/src/api.ts` do repositório (o `--release` só roda no repositório da engine).
 *
 * FALHA FECHADA: o L1 presente que não carrega (módulo quebrado no meio do trabalho, dependência ausente, sem
 * `scanFiles`) = RECUSA (`UpdateError('privacy')`), nunca "o L1 não achou nada". Sem L1 nenhum, o `--release` também
 * recusa — assinar só com a varredura mínima é escolha explícita (`--sem-l1`). Nada disto entra no pacote portátil
 * (só o `release.ts` usa).
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { UpdateError } from './errors.ts';
import type { PrivacyFinding } from './privacy.ts';

/** Varredura extra (assíncrona) das partes: devolve só os achados que BLOQUEIAM. */
export type ExtraScan = (files: ReadonlyMap<string, Uint8Array>) => Promise<PrivacyFinding[]>;

/** O pedaço do `@vnbobo/privacy` que a U1 usa (`tools/privacy/src/api.ts`). */
export interface L1Api {
  scanFiles(
    files: ReadonlyMap<string, Uint8Array>,
    opts: { root: string; name?: string },
  ): Promise<{
    blocking: boolean;
    result: { results: readonly { path: string; findings: readonly { kind: string; blocking: boolean }[] }[] };
  }>;
}

/** Acha e carrega o L1 (`null` = não existe neste repositório); presente e quebrado = lança. */
export type L1Loader = (repoRoot: string) => Promise<L1Api | null>;

const isApi = (m: unknown): m is L1Api =>
  typeof m === 'object' && m !== null && typeof (m as { scanFiles?: unknown }).scanFiles === 'function';

const PACKAGE = '@vnbobo/privacy';

const broken = (where: string): UpdateError =>
  new UpdateError(
    'privacy',
    `A varredura de privacidade do L1 (${where}) existe mas não carregou — nada foi assinado. Corrija o L1 e rode de novo.`,
  );

/** O pacote `@vnbobo/privacy` está instalado (a junção do workspace)? Conferido no disco, antes de importar. */
function packageInstalled(repoRoot: string): boolean {
  const editorDir = resolve(import.meta.dirname, '..', '..');
  return [editorDir, repoRoot].some((d) => existsSync(join(d, 'node_modules', ...PACKAGE.split('/'), 'package.json')));
}

/** Pelo nome do pacote (quando a junção existir); senão pelo arquivo do repositório; nenhum dos dois = `null`. */
export const defaultL1Loader: L1Loader = async (repoRoot) => {
  if (packageInstalled(repoRoot)) {
    let m: unknown;
    try {
      // especificador em variável: o TypeScript não procura o pacote (que ainda não é dependência do editor)
      const byName = PACKAGE;
      m = await import(byName);
    } catch {
      throw broken(PACKAGE);
    }
    if (!isApi(m)) throw broken(PACKAGE);
    return m;
  }
  const file = join(repoRoot, 'tools', 'privacy', 'src', 'api.ts');
  if (!existsSync(file)) return null;
  let m: unknown;
  try {
    m = await import(pathToFileURL(file).href);
  } catch {
    throw broken('tools/privacy/src/api.ts');
  }
  if (!isApi(m)) throw broken('tools/privacy/src/api.ts');
  return m;
};

/** A varredura do L1 pronta para o `createRelease` (`null` = o L1 não existe; presente e quebrado = lança). */
export async function loadL1Scan(repoRoot: string, load: L1Loader = defaultL1Loader): Promise<ExtraScan | null> {
  const api = await load(repoRoot);
  if (!api) return null;
  return async (files) => {
    const r = await api.scanFiles(files, { root: repoRoot, name: 'partes da atualização' });
    const out: PrivacyFinding[] = [];
    for (const f of r.result.results) {
      const kinds = new Set(f.findings.filter((x) => x.blocking).map((x) => x.kind));
      for (const kind of kinds) out.push({ file: f.path, kind: `L1/${kind}` });
    }
    // `blocking` sem achado por arquivo (não deveria acontecer): ainda assim recusa
    if (r.blocking && out.length === 0) out.push({ file: '(partes)', kind: 'L1/bloqueio' });
    return out;
  };
}

/**
 * A varredura do L1 que o `--release` usa: obrigatória. `skip` (`--sem-l1`, escolha EXPLÍCITA de quem publica) =
 * só a mínima, com aviso; sem `skip`, L1 ausente ou quebrado = recusa (nada é montado nem assinado).
 */
export async function releaseL1Scan(
  repoRoot: string,
  opts: { readonly skip: boolean; readonly load?: L1Loader; readonly log?: (m: string) => void },
): Promise<ExtraScan | null> {
  if (opts.skip) {
    opts.log?.('Aviso: --sem-l1 — esta versão é assinada SÓ com a varredura mínima da U1 (sem o L1).');
    return null;
  }
  const scan = await loadL1Scan(repoRoot, opts.load);
  if (!scan)
    throw new UpdateError(
      'privacy',
      'A varredura de privacidade do L1 (@vnbobo/privacy) não foi achada neste repositório — nada foi assinado. ' +
        'Para assinar só com a varredura mínima, use --sem-l1 (de propósito).',
    );
  return scan;
}
