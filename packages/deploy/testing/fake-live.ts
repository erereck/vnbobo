/**
 * Site FALSO "no ar" (F7_DESENHO §17): o `siteUrl` servindo a árvore empurrada para um `fakeGitRemote` (a hospedagem
 * "montou") ou uma pasta — para a conferência "no ar", que não usa credencial. D1 (17/10/2026). W15 (pedido 4 da D2):
 * com o `Content-Type` pela extensão, como uma hospedagem de verdade — o site "no ar" falso abre num navegador.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import type { FakeGitRemote } from './fake-git.ts';
import { sendBytes, siteContentType, startFakeServer, type FakeHost } from './http.ts';

export interface FakeLiveSiteOptions {
  /** Serve a árvore empurrada para este remoto (a "hospedagem montou") ou uma pasta. */
  readonly from: FakeGitRemote | { readonly dir: string };
  /** Atraso antes de o site "entrar no ar" depois de um envio novo (ms) — simula o build do Pages. */
  readonly delayMs?: number;
}

export async function fakeLiveSite(options: FakeLiveSiteOptions): Promise<FakeHost> {
  const from = options.from;
  let cache: { head: string; files: Map<string, string> } | null = null;
  let seenHeadAt = new Map<string, number>();
  const server = await startFakeServer(async (ex) => {
    ex.authorized = !ex.req.headers.authorization;
    const rel = decodeURIComponent(ex.path.replace(/^\/+/, '')) || 'index.html';
    if ('dir' in from) {
      const abs = normalize(join(from.dir, ...rel.split('/')));
      if (!abs.startsWith(normalize(from.dir) + sep) || !existsSync(abs) || !statSync(abs).isFile())
        return sendBytes(ex.res, 404, Buffer.from('Not Found'));
      return sendBytes(ex.res, 200, readFileSync(abs), {
        'cache-control': 'max-age=600',
        'content-type': siteContentType(rel),
      });
    }
    const head = await from.head();
    if (!head) return sendBytes(ex.res, 404, Buffer.from('Not Found'));
    if (options.delayMs) {
      const at = seenHeadAt.get(head) ?? Date.now();
      seenHeadAt.set(head, at);
      if (Date.now() - at < options.delayMs) return sendBytes(ex.res, 404, Buffer.from('Not Found'));
    }
    if (cache?.head !== head) {
      const t = await from.listTree(head);
      cache = { head, files: new Map(t.entries.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha])) };
      seenHeadAt = new Map([[head, seenHeadAt.get(head) ?? Date.now()]]);
    }
    const sha = cache.files.get(rel);
    if (!sha) return sendBytes(ex.res, 404, Buffer.from('Not Found'));
    const o = await from.readObject(sha);
    return o
      ? sendBytes(ex.res, 200, o.data, { 'content-type': siteContentType(rel) })
      : sendBytes(ex.res, 404, Buffer.from('Not Found'));
  });
  return { url: server.url, calls: server.calls, close: () => server.close() };
}
