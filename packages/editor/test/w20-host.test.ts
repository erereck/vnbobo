// @vitest-environment node
/**
 * W20 — o modo do editor (`src/app/host.ts`): uma checagem só, fixada no build. Sem servidor (o editor como site):
 * as contribuições `needsServer` somem do `collect` (páginas do Arquivo, itens da barra, sobreposições, comandos), o
 * `serverFetch` recusa NA HORA sem pedido de rede, `?project=local/…` não abre e `?project=nav/<id>` é reconhecido.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectContributions, withoutServerOnly } from '../src/app/collect.ts';
import { hasServer, hostMode, NO_SERVER_TEXT, serverFetch, setHostModeForTests } from '../src/app/host.ts';
import { browserIdFromUrl, initialFromUrl } from '../src/main.tsx';

afterEach(() => setHostModeForTests('server'));

const mods = {
  'a/x.backstage.tsx': {
    PAGES: [
      { id: 'a.contas', order: 2, needsServer: true },
      { id: 'a.sempre', order: 1 },
    ],
  },
};

describe('W20 — modo do editor', () => {
  it('padrão (Vitest, sem o define do Vite) = com servidor', () => {
    expect(hostMode()).toBe('server');
    expect(hasServer()).toBe(true);
  });

  it('com servidor: tudo entra; como site: as contribuições needsServer saem (collect e withoutServerOnly)', () => {
    expect(collectContributions<{ id: string; order: number }>(mods, 'PAGES', 't').map((d) => d.id)).toEqual([
      'a.sempre',
      'a.contas',
    ]);
    setHostModeForTests('site');
    expect(hostMode()).toBe('site');
    expect(collectContributions<{ id: string; order: number }>(mods, 'PAGES', 't').map((d) => d.id)).toEqual([
      'a.sempre',
    ]);
    expect(withoutServerOnly(mods['a/x.backstage.tsx'].PAGES).map((d) => d.id)).toEqual(['a.sempre']);
  });

  it('como site, o serverFetch recusa sem chamar a rede', async () => {
    const spy = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', spy);
    try {
      setHostModeForTests('site');
      await expect(serverFetch('/__vnbobo/api/projects')).rejects.toThrow(NO_SERVER_TEXT);
      expect(spy).not.toHaveBeenCalled();
      setHostModeForTests('server');
      await serverFetch('/__vnbobo/api/projects');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('URL: nav/<id> é do navegador; local/… só com servidor', () => {
    expect(browserIdFromUrl('?project=nav/minha-novela')).toBe('minha-novela');
    expect(browserIdFromUrl('?project=nav/../x')).toBeNull();
    expect(browserIdFromUrl('?project=local/x')).toBeNull();
    expect(initialFromUrl('?project=local/subteste')).toBeDefined();
    setHostModeForTests('site');
    expect(initialFromUrl('?project=local/subteste')).toBeUndefined();
  });

  it('as contribuições do servidor estão marcadas (Contas, Atualizar do roteiro, Atualizações, vigia)', async () => {
    const [accounts, screenplay, status, update, opts, watch, cmds, upCmds, spCmds] = await Promise.all([
      import('../src/deploy/accounts.backstage.tsx'),
      import('../src/screenplay/screenplay.backstage.tsx'),
      import('../src/screenplay/screenplay.status.tsx'),
      import('../src/update/update.overlay.tsx'),
      import('../src/update/update.options.tsx'),
      import('../src/io/server-watch.overlay.tsx'),
      import('../src/commands-ui/publish.commands.ts'),
      import('../src/update/commands.ts'),
      import('../src/screenplay/commands.ts'),
    ]);
    expect(accounts.BACKSTAGE_PAGES.every((p) => p.needsServer)).toBe(true);
    expect(screenplay.BACKSTAGE_PAGES.every((p) => p.needsServer)).toBe(true);
    expect(status.STATUS_ITEMS.every((p) => p.needsServer)).toBe(true);
    expect(update.OVERLAYS.every((p) => p.needsServer)).toBe(true);
    expect(opts.OPTION_SECTIONS.every((p) => p.needsServer)).toBe(true);
    expect(watch.OVERLAYS.every((p) => p.needsServer)).toBe(true);
    expect(cmds.COMMANDS.find((c) => c.id === 'deploy.accounts')?.needsServer).toBe(true);
    expect(upCmds.UPDATE_COMMANDS.every((c) => c.needsServer)).toBe(true);
    expect(spCmds.SCREENPLAY_COMMANDS.every((c) => c.needsServer)).toBe(true);
  });
});
