// @vitest-environment node
/**
 * E14 — CORREÇÃO FINAL (W7), parte do servidor: no pacote portátil o Arquivo › Publicar IGNORAVA o `--cache` do
 * lançador e lia/gravava em `%LOCALAPPDATA%\VNbobo\cache` (o roteiro do pacote não ficava isolado da máquina —
 * verificador da W7). Agora a pasta de cache dada ao servidor (`ProjectServerOptions.cacheDir`) chega às rotas
 * (`RouteContext.cacheDir`) e o Publicar guarda o dele dentro dela.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RouteContext } from '../dev/project-server.ts';
import { publishLayout, workRootOf } from '../dev/publish-route.ts';

function ctxOf(cacheDir: string | null, repoRoot: string): RouteContext {
  return {
    repoRoot,
    cacheDir,
    roots: { local: join(repoRoot, 'Documentos', 'VNbobo'), fixture: join(repoRoot, 'exemplos') },
    assetDir: (root: 'local' | 'fixture', id: string) => join(repoRoot, root, id),
  } as unknown as RouteContext;
}

describe('Publicar: a pasta de cache do servidor (o --cache do lançador)', () => {
  it('com `cacheDir` no servidor, o Publicar usa ELA (e não a da máquina)', () => {
    const app = mkdtempSync(join(tmpdir(), 'vnbobo-e14-cache-'));
    try {
      const mine = join(app, 'cache');
      const layout = publishLayout(ctxOf(mine, app), 'local', 'jogo');
      expect(layout.repoMode).toBe(false);
      expect(layout.cacheDir).toBe(mine);
      expect(workRootOf(layout)).toBe(join(mine, 'editor', 'publish'));
      // sem ela: o padrão de antes (fora do repositório, a pasta da máquina)
      const fallback = publishLayout(ctxOf(null, app), 'local', 'jogo');
      expect(fallback.cacheDir).not.toBe(mine);
      // a dependência explícita da rota (testes) continua mandando
      expect(publishLayout(ctxOf(mine, app), 'local', 'jogo', join(app, 'outra')).cacheDir).toBe(join(app, 'outra'));
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  });
});
