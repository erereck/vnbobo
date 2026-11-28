// @vitest-environment happy-dom
/**
 * F8.10 no player (happy-dom) — o "Sair" de verdade no pacote Windows (`title/package-host.ts`; F8_DESENHO §5.1, §6):
 * o servidor do pacote marca o `index.html` com `<meta name="vnbobo-host" content="windows">`; com a marca, o jogo sabe
 * sair (`POST /__vnbobo/sair` com o cabeçalho `X-VNbobo-Jogo`). Sem ela (o site), nada muda (os testes da F8.04).
 *
 * - as funções: marca, `quit` (rota, método, cabeçalho, erro do servidor), `packageHost`, `adoptPackageHost`;
 * - o app de verdade (`bootPlayer`) SEM `deps.host` (o contorno até a ligação no app): título nativo com "Sair" que
 *   chama a rota; título desenhado que MANTÉM o "Sair" (o `quitlessSlide` vê o `quit`) e o clique nele chama a rota.
 * Projeto SINTÉTICO (`f8-title-fixture.ts`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuildManifest } from '@vnbobo/format';
import type { HostCapabilities } from '@vnbobo/runtime';
import {
  PACKAGE_ACTION_HEADER,
  PACKAGE_QUIT_PATH,
  adoptPackageHost,
  isPackageHost,
  packageHost,
  packageQuit,
} from '../src/title/package-host.ts';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import { boot, click, defaultFiles, destroyApps, fixtureProject, until, type FakeFiles } from './support/boot.ts';

let meta: HTMLMetaElement | null = null;

function markPackage(): void {
  meta = document.createElement('meta');
  meta.name = 'vnbobo-host';
  meta.content = 'windows';
  document.head.appendChild(meta);
}

/** `window.fetch` falso: registra as chamadas à rota do Sair. */
function spyFetch(status = 202) {
  const calls: { url: string; method?: string; headers?: Record<string, string> }[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      ...(init?.method ? { method: init.method } : {}),
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(null, { status });
  });
  return calls;
}

function designedFiles(): FakeFiles {
  const files = defaultFiles();
  files['project.json'] = withDesignedTitle(fixtureProject());
  const m = files['build.json'] as BuildManifest;
  m.sections['menu/m'] = ['chapters/menu/m.0.json'];
  files['chapters/menu/m.0.json'] = titleSection();
  return files;
}

beforeEach(() => {
  meta = null;
});
afterEach(() => {
  meta?.remove();
  destroyApps();
  vi.restoreAllMocks();
});

describe('F8.10 — hospedeiro do pacote Windows (funções)', () => {
  it('sem a marca: nenhuma capacidade; com ela: quit = POST na rota com o cabeçalho', async () => {
    expect(isPackageHost(document)).toBe(false);
    expect(packageQuit(document)).toBeNull();
    expect(packageHost(document)).toEqual({ capabilities: {} });
    markPackage();
    expect(isPackageHost(document)).toBe(true);
    const calls = spyFetch();
    const quit = packageHost(document).capabilities.quit;
    expect(quit).toBeTypeOf('function');
    await quit!();
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).pathname).toBe(PACKAGE_QUIT_PATH);
    expect(calls[0]!.method).toBe('POST');
    expect(Object.keys(calls[0]!.headers ?? {})).toContain(PACKAGE_ACTION_HEADER);
  });

  it('o servidor recusou: o quit rejeita (o player avisa "Não foi possível fechar o jogo")', async () => {
    markPackage();
    spyFetch(403);
    await expect(packageQuit(document)!()).rejects.toThrow(/403/);
  });

  it('adoptPackageHost: acrescenta o quit ao MESMO objeto; não troca um quit já ligado; sem a marca, nada', () => {
    const site: HostCapabilities = {};
    expect(adoptPackageHost(site, document)).toBeUndefined();
    expect(site.quit).toBeUndefined();
    markPackage();
    const caps: HostCapabilities = {};
    const q = adoptPackageHost(caps, document);
    expect(q).toBeTypeOf('function');
    expect(caps.quit).toBe(q);
    const mine = vi.fn();
    const wired: HostCapabilities = { quit: mine };
    expect(adoptPackageHost(wired, document)).toBe(mine);
    expect(adoptPackageHost(Object.freeze({}), document)).toBeUndefined();
  });
});

describe('F8.10 — app de verdade servido pelo pacote (sem deps.host: o contorno no título)', () => {
  it('título nativo: "Sair" aparece e chama a rota do pacote', async () => {
    markPackage();
    const calls = spyFetch();
    const { root } = await boot('');
    await until(() => root.querySelector('[data-nv-action="exit-game"]') !== null);
    click(root, 'exit-game');
    await until(() => calls.length === 1);
    expect(new URL(calls[0]!.url).pathname).toBe(PACKAGE_QUIT_PATH);
    expect(calls[0]!.method).toBe('POST');
  });

  it('título desenhado: o "Sair" desenhado MONTA (o hospedeiro sabe sair) e o clique chama a rota', async () => {
    markPackage();
    const calls = spyFetch();
    const { app } = await boot('', { files: designedFiles() });
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() ?? null;
    await until(() => Boolean(game?.view?.get(TITLE_BUTTONS.quit)));
    game?.input({ type: 'click', object: TITLE_BUTTONS.quit, t: 0 });
    await until(() => calls.length === 1);
    expect(new URL(calls[0]!.url).pathname).toBe(PACKAGE_QUIT_PATH);
  });
});
