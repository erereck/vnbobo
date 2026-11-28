/**
 * API curta para quem DISTRIBUI (U1 antes de assinar as partes da atualização; B1/D2 num site antes de publicar):
 * monta o dicionário de `local/` uma vez por processo e varre arquivos em memória ou uma pasta.
 *
 *   const r = await scanFiles(new Map([['app/server.mjs', bytes]]), { root });
 *   if (r.blocking) recusar(r.result);   // classe A sem permissão aceita
 */
import { resolve } from 'node:path';
import { loadAllowlist, type Allowlist } from './allowlist.ts';
import { PRIVACY_PATHS, type FindingKind } from './config.ts';
import { buildLocalDictionary } from './local-dictionary.ts';
import { Matcher } from './matcher.ts';
import { scanTarget, type ScanResult } from './scan.ts';
import { dirTarget, memoryTarget, zipTarget } from './sources.ts';

const cache = new Map<string, Promise<{ matcher: Matcher; allowlist: Allowlist }>>();

/** Dicionário + lista de permissões de um repositório (memória; uma vez por processo e raiz). */
export function scannerFor(root: string): Promise<{ matcher: Matcher; allowlist: Allowlist }> {
  const key = resolve(root);
  let p = cache.get(key);
  if (!p) {
    p = buildLocalDictionary({ root: key }).then(({ dict }) => ({
      matcher: new Matcher(dict),
      allowlist: loadAllowlist(resolve(key, PRIVACY_PATHS.allowlist)),
    }));
    cache.set(key, p);
  }
  return p;
}

export interface QuickScanOptions {
  /** Raiz do repositório (onde estão `local/` e a lista de permissões). */
  root: string;
  name?: string;
  /** Só estes tipos contam (ex. num site publicado: `file`, `user-path`, `email`, `secret`). */
  onlyKinds?: readonly FindingKind[];
  /** `file` só COM a extensão (num site do jogo — `SITE_SCAN` traz as duas opções prontas). */
  fileNamesOnly?: boolean;
}

export interface QuickScan {
  result: ScanResult;
  /** Há classe A bloqueando? */
  blocking: boolean;
}

/** Varre arquivos em memória (partes da atualização, um bundle). */
export async function scanFiles(files: ReadonlyMap<string, Uint8Array>, opts: QuickScanOptions): Promise<QuickScan> {
  const { matcher, allowlist } = await scannerFor(opts.root);
  const { result } = scanTarget(memoryTarget(opts.name ?? 'arquivos', Object.fromEntries(files)), {
    matcher,
    allowlist,
    ...(opts.onlyKinds ? { onlyKinds: opts.onlyKinds } : {}),
    ...(opts.fileNamesOnly ? { fileNamesOnly: true } : {}),
  });
  return { result, blocking: result.blockingA > 0 };
}

/** Varre uma pasta ou um `.zip`. */
export async function scanPath(path: string, opts: QuickScanOptions): Promise<QuickScan> {
  const { matcher, allowlist } = await scannerFor(opts.root);
  const name = opts.name ?? path;
  const target = /\.zip$/i.test(path) ? zipTarget(path, name) : dirTarget(path, name, ['node_modules', '.git']);
  const { result } = scanTarget(target, {
    matcher,
    allowlist,
    ...(opts.onlyKinds ? { onlyKinds: opts.onlyKinds } : {}),
    ...(opts.fileNamesOnly ? { fileNamesOnly: true } : {}),
  });
  return { result, blocking: result.blockingA > 0 };
}
