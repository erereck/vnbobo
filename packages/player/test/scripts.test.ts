// @vitest-environment happy-dom
/**
 * L04-B (F6) — os scripts do PROJETO no player (`src/scripts.ts`; FORMATO §5.9.8; F6_DESENHO §D3.4, §D7.6), sobre a
 * fixture `minimal` enriquecida EM MEMÓRIA com dois módulos de script SINTÉTICOS (um minigame-fábrica e uma função do
 * "Executar macro"), com o `import()` injetado (`PlayerDeps.importScript` — o happy-dom não importa módulos por URL):
 * - o endereço é o do `BuildManifest.scripts`, com `?v=<builtAt>`, dentro de `game/scripts/` e na origem da página;
 * - o minigame do script RODA no lugar do cartão (fábrica: estado novo por entrada; `ctx.go.end('win')` → `onWin`);
 * - "Executar macro" chama a função com a API e os argumentos posicionais e a lista espera a promessa;
 * - pré-carga junto com os pedaços: o script do slide seguinte é importado ANTES de ele entrar;
 * - nunca por parâmetro de URL (`?dev=1&modules=<endereço>` não carrega nada; `?game=` de outro site → cartão);
 * - não publicado / caminho fora de `scripts/` → cartão + registro (o importador nem é chamado);
 * - função interrompida (`ScriptStoppedError`) = registro `info`, nunca erro do jogo; o painel dev mostra os scripts;
 * - "Baixar capítulo": o MESMO endereço do script no cache de dados + as imagens do `imageExpr`; depois do download o
 *   script do capítulo já está importado (a página aberta joga sem rede) — também o que tinha FALHADO antes;
 * - a falha não fica para a sessão inteira (correção final da L04-B): queda passageira com internet = 1 nova tentativa
 *   sozinha; falhou de vez = o cartão "não deu para carregar" e, saindo do slide, o runtime esquece a falha (voltar =
 *   minigame); a internet volta com o cartão na tela = o cartão fica, sair e voltar = minigame.
 * O site de verdade no Edge (construído pelo `vnbobo build`, CSP, toques, PC) é o `cli/test/build-scripts-play-edge.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BuildManifest, ModuleDecl, Project, SectionFile, Slide } from '@vnbobo/format';
import type { GameEvent, ModuleContext, ScriptApi, ScriptExports } from '@vnbobo/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_DONE_SCRIPTS_TEXT, OFFLINE_DONE_TEXT } from '../src/app.ts';
import { DATA_CACHE, MEDIA_CACHE, planChapter, type OfflineContext } from '../src/offline.ts';
import { CARD_NOT_YET_TEXT, CARD_SCRIPT_FAILED_TEXT } from '../src/screens.ts';
import {
  PlayerScripts,
  SCRIPT_FILE_RE,
  SW_SERVES_PROJECT_SCRIPTS,
  isNetworkImportError,
  scriptStatusLines,
  scriptUrl,
  slideModuleIds,
} from '../src/scripts.ts';
import {
  MemoryCaches,
  boot,
  click,
  defaultFiles,
  destroyApps,
  fakeFetch,
  fixtureManifest,
  fixtureProject,
  fixtureSection,
  until,
  type FakeFiles,
} from './support/boot.ts';

afterEach(() => {
  vi.restoreAllMocks();
  destroyApps();
});

/** O texto do cartão "Vencer / Perder / Pular" na tela (vazio sem cartão). */
const cardText = (root: HTMLElement): string => root.querySelector('.nvp-challenge')?.textContent ?? '';

/**
 * Importador que FALHA nos pedidos do `heli.js` enquanto `fail(url)` disser que sim (o resto pelo `fakeImporter`);
 * registra cada endereço pedido.
 */
function failingHeli(probe: Probe, fail: (url: string) => boolean): (url: string) => Promise<ScriptExports> {
  const base = fakeImporter(probe);
  return (url) => {
    if (url.includes('/scripts/heli.js') && fail(url)) {
      probe.imports.push(url);
      return Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${url}`));
    }
    return base(url);
  };
}

const heliImports = (probe: Probe): string[] => probe.imports.filter((u) => u.includes('/scripts/heli.js'));

const BUILT_AT = fixtureManifest.builtAt;
const V = encodeURIComponent(BUILT_AT);

/** O projeto `minimal` com 2 scripts: `heli` (minigame-fábrica, no desafio do demo.s258) e `macro` (funções). */
function scriptFiles(opts: { publish?: Record<string, string> } = {}): FakeFiles {
  const files = defaultFiles();
  const project = fixtureProject();
  const modules: ModuleDecl[] = [
    ...(project.modules ?? []),
    { id: 'heli', entry: 'scripts/heli.ts', title: 'Heli de teste' },
    { id: 'macro', entry: 'scripts/macro.ts' },
  ];
  project.modules = modules;
  files['project.json'] = project;
  const section = fixtureSection();
  const byId = new Map(section.slides.map((s) => [s.id, s]));
  // 1º slide: "Executar macro" na entrada (args posicionais)
  (byId.get('demo.s256') as Slide).onEnter = [{ do: 'runScript', module: 'macro', fn: 'marcar', args: [5, 'ola'] }];
  // a fala leva ao minigame (o `goto` faz a pré-carga pedir o slide dele)
  (byId.get('demo.s257') as Slide).advance = {
    onClick: false,
    tapAnywhere: true,
    tapActions: [{ do: 'goto', slide: 'demo.s258' }],
  };
  const s258 = byId.get('demo.s258') as Slide;
  delete s258.challenge;
  s258.module = { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s259' }], onLose: [{ do: 'gameOver' }] };
  files['chapters/demo/main.0.json'] = section;
  const manifest = files['build.json'] as BuildManifest;
  manifest.scripts = opts.publish ?? { heli: 'scripts/heli.js', macro: 'scripts/macro.js' };
  return files;
}

interface Probe {
  imports: string[];
  ctxs: ModuleContext[];
  exits: number;
  calls: unknown[][];
  /** Resolve a função `lenta` (o teste decide quando). */
  release: () => void;
}

/** O `import()` falso: os módulos SINTÉTICOS por arquivo; registra cada endereço pedido. */
function fakeImporter(probe: Probe): (url: string) => Promise<ScriptExports> {
  const heli: ScriptExports = {
    // fábrica: estado novo por entrada
    default: (ctx: ModuleContext) => {
      probe.ctxs.push(ctx);
      return { exit: () => void probe.exits++ };
    },
  };
  let gate: Promise<void> = Promise.resolve();
  const macro: ScriptExports = {
    marcar: async (api: ScriptApi, n: unknown, s: unknown) => {
      await Promise.resolve();
      probe.calls.push([n, s]);
      api.vars.set('money', n as number);
    },
    lenta: async (api: ScriptApi) => {
      probe.calls.push(['lenta']);
      gate = new Promise<void>((r) => (probe.release = r));
      await gate;
      api.vars.set('money', 999); // o slide já saiu: a API recusa (ScriptStoppedError)
    },
  };
  return (url: string) => {
    probe.imports.push(url);
    const file = new URL(url).pathname.replace(/^.*\/game\//, '');
    if (file === 'scripts/heli.js') return Promise.resolve(heli);
    if (file === 'scripts/macro.js') return Promise.resolve(macro);
    return Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${url}`));
  };
}

const newProbe = (): Probe => ({ imports: [], ctxs: [], exits: 0, calls: [], release: () => undefined });

describe('scripts do projeto no player (L04-B)', () => {
  it('scriptUrl: só scripts/<nome>.js do manifesto, dentro de game/scripts/, na origem da página, com ?v=<builtAt>', () => {
    const m = {
      builtAt: BUILT_AT,
      scripts: {
        heli: 'scripts/heli.js',
        a: '../x.js',
        b: 'scripts/sub/x.js',
        c: 'https://evil.example/x.js',
        d: 'scripts/x.mjs',
        e: 'scripts/%2e%2e/x.js',
      },
    };
    const base = 'http://localhost:3000/jogo/game/';
    expect(scriptUrl(m, base, 'heli')).toBe(`http://localhost:3000/jogo/game/scripts/heli.js?v=${V}`);
    expect(scriptUrl(m, base, 'heli', 'http://localhost:3000')).toBe(`${base}scripts/heli.js?v=${V}`);
    for (const id of ['a', 'b', 'c', 'd', 'e', 'nada']) expect(scriptUrl(m, base, id), id).toBeNull();
    // `?game=` de outro site: o script seria de outra origem → recusado
    expect(scriptUrl(m, 'https://evil.example/game/', 'heli', 'http://localhost:3000')).toBeNull();
    expect(SCRIPT_FILE_RE.test('scripts/Heli_2-b.js')).toBe(true);
    expect(SCRIPT_FILE_RE.test('scripts/.js')).toBe(false);
  });

  it('o minigame-fábrica RODA no lugar do cartão e o "Executar macro" chama a função com os argumentos', async () => {
    const probe = newProbe();
    const files = scriptFiles();
    const { app, root } = await boot('?seed=l04b', { files, deps: { importScript: fakeImporter(probe) } });
    const logs: GameEvent[] = [];
    app.hooks.game?.()?.on((e) => void (e.type === 'log' && logs.push(e)));
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    // a função da entrada: API + args posicionais; a lista esperou a promessa (o money já mudou quando o slide começa)
    await until(() => probe.calls.length === 1);
    expect(probe.calls[0]).toEqual([5, 'ola']);
    await until(() => app.hooks.game?.()?.state.vars['money'] === 5);
    expect(probe.imports).toContain(`http://localhost:3000/game/scripts/macro.js?v=${V}`);
    // a fala: entrar nela PRÉ-CARREGA o script do minigame do slide seguinte (o `goto` dela), antes de ele entrar
    await app.hooks.goto('demo.s257');
    await until(() => probe.imports.some((u) => u.includes('/scripts/heli.js')));
    expect(app.hooks.slide()).toBe('demo.s257');
    expect(probe.ctxs).toHaveLength(0);
    // o minigame: a fábrica roda (sem o cartão "Vencer / Perder / Pular")
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
    // um import só por script (pré-carga e runtime dividem o mesmo)
    expect(probe.imports.filter((u) => u.includes('/scripts/heli.js'))).toHaveLength(1);
    probe.ctxs[0]!.go.end('win');
    await until(() => app.hooks.slide() === 'demo.s259');
    expect(probe.exits).toBe(1);
    expect(app.hooks.errors().filter((e) => e.startsWith('error'))).toEqual([]);
    expect(logs.filter((e) => e.type === 'log' && e.level === 'error')).toEqual([]);
  });

  it('nunca por parâmetro de URL: ?dev=1&modules=<endereço> não importa nada a mais; ?game= de outro site = cartão', async () => {
    const probe = newProbe();
    const files = scriptFiles();
    const evil = encodeURIComponent('http://evil.example/x.js');
    const { app, root } = await boot(`?dev=1&modules=${evil},heli&seed=x`, {
      files,
      deps: { importScript: fakeImporter(probe) },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    // só os 2 do manifesto, na origem da página
    expect(new Set(probe.imports.map((u) => new URL(u).pathname))).toEqual(
      new Set(['/game/scripts/macro.js', '/game/scripts/heli.js']),
    );
    expect(probe.imports.every((u) => u.startsWith('http://localhost:3000/game/scripts/'))).toBe(true);
    destroyApps();
    // o jogo de OUTRO site (`?game=`): os dados vêm (o `fetch` falso responde), mas script de outra origem não carrega
    const probe2 = newProbe();
    const other = await boot(`?game=${encodeURIComponent('http://evil.example/game/')}&seed=y`, {
      files: scriptFiles(),
      deps: { importScript: fakeImporter(probe2) },
    });
    await until(() => other.app.hooks.screen?.() === 'title');
    click(other.root, 'new-game');
    await until(() => other.app.hooks.slide() === 'demo.s256');
    await other.app.hooks.goto('demo.s258');
    await until(() => other.root.querySelector('[data-nv-action="win"]') !== null);
    expect(probe2.imports).toEqual([]);
    expect(other.app.hooks.errors().some((e) => /não está publicado neste jogo/.test(e))).toBe(true);
  });

  it('não publicado (script com import no empacotador sem o Vite) ou caminho fora de scripts/ → cartão, sem import', async () => {
    for (const publish of [
      { macro: 'scripts/macro.js' },
      { heli: 'scripts/sub/heli.js', macro: 'scripts/macro.js' },
      { heli: 'media/heli.js', macro: 'scripts/macro.js' },
    ]) {
      const probe = newProbe();
      const { app, root } = await boot('?seed=z', {
        files: scriptFiles({ publish }),
        deps: { importScript: fakeImporter(probe) },
      });
      await until(() => app.hooks.screen?.() === 'title');
      click(root, 'new-game');
      await until(() => app.hooks.slide() === 'demo.s256');
      await app.hooks.goto('demo.s258');
      // o cartão "Vencer / Perder / Pular" (modo história) no lugar do minigame, e o jogo segue por ele
      await until(() => root.querySelector('[data-nv-action="win"]') !== null);
      // não publicado = o minigame não existe nesta versão (a frase de sempre, não a do "não deu para carregar")
      expect(cardText(root)).toContain(CARD_NOT_YET_TEXT);
      expect(probe.imports.some((u) => u.includes('heli'))).toBe(false);
      expect(app.hooks.errors().some((e) => /o script scripts\/heli\.ts não está publicado/.test(e))).toBe(true);
      click(root, 'win');
      await until(() => app.hooks.slide() === 'demo.s259');
      destroyApps();
    }
  });

  it('import que falha: registrado, cartão; a próxima tentativa pede de novo com outro endereço (&r=1)', async () => {
    const probe = newProbe();
    let fail = true;
    const importer = failingHeli(probe, () => fail);
    const { app, root } = await boot('?seed=f', {
      files: scriptFiles(),
      deps: { importScript: importer, scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    expect(app.hooks.errors().some((e) => /o script scripts\/heli\.ts não carregou/.test(e))).toBe(true);
    // o cartão diz o porquê de verdade: o minigame está publicado, só não carregou agora
    expect(cardText(root)).toContain(CARD_SCRIPT_FAILED_TEXT);
    expect(cardText(root)).not.toContain(CARD_NOT_YET_TEXT);
    // a recarga dos scripts (a mesma da prévia) tenta de novo: endereço novo (o que falhou pode ficar no mapa de módulos)
    fail = false;
    await app.hooks.game?.()?.reloadScripts(['heli']);
    await until(() => probe.ctxs.length === 1);
    const heli = probe.imports.filter((u) => u.includes('/scripts/heli.js'));
    // cada tentativa num endereço diferente; a 1ª sem `&r=`, a que deu certo com `&r=<n ≥ 1>`
    expect(new Set(heli).size).toBe(heli.length);
    expect(heli[0]).toBe(`http://localhost:3000/game/scripts/heli.js?v=${V}`);
    const last = heli.at(-1) ?? '';
    expect(last.startsWith(`http://localhost:3000/game/scripts/heli.js?v=${V}&r=`)).toBe(true);
    expect(last).toMatch(/&r=[1-9]\d*$/);
  });

  it('sem internet o minigame vira o cartão; a internet volta (`online`) → o próximo slide com ele importa de novo', async () => {
    const probe = newProbe();
    let offline = true;
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const importer = failingHeli(probe, () => offline);
    const { app, root } = await boot('?seed=on', {
      files: scriptFiles(),
      deps: { importScript: importer, scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    // sem internet não há a nova tentativa automática: 1 pedido só
    expect(heliImports(probe)).toHaveLength(1);
    expect(cardText(root)).toContain(CARD_SCRIPT_FAILED_TEXT);
    const failedTries = probe.imports.length;
    // a pré-carga não fica pedindo o que falhou (cada slide repetiria o pedido sem rede)
    await app.hooks.goto('demo.s257');
    await new Promise((r) => setTimeout(r, 50));
    expect(probe.imports.length).toBe(failedTries);
    // a internet volta: o próximo slide com o minigame importa de novo (o runtime esqueceu a falha ao sair do slide)
    offline = false;
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
  });

  it('queda passageira COM internet: 1 nova tentativa sozinha (&r=1) e o minigame roda — sem cartão', async () => {
    const probe = newProbe();
    let drops = 1;
    const importer = failingHeli(probe, () => drops-- > 0);
    const { app, root } = await boot('?seed=t1', {
      files: scriptFiles(),
      deps: { importScript: importer, scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
    expect(heliImports(probe)).toEqual([
      `http://localhost:3000/game/scripts/heli.js?v=${V}`,
      `http://localhost:3000/game/scripts/heli.js?v=${V}&r=1`,
    ]);
    // a queda que se resolveu sozinha não é erro do jogo
    expect(app.hooks.errors().filter((e) => /heli/.test(e))).toEqual([]);
  });

  it('falhou COM internet nas 2 tentativas: cartão "não deu para carregar"; sair do slide e voltar = o minigame', async () => {
    const probe = newProbe();
    let drops = 2;
    const importer = failingHeli(probe, () => drops-- > 0);
    const { app, root } = await boot('?seed=t2', {
      files: scriptFiles(),
      deps: { importScript: importer, scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    expect(cardText(root)).toContain(CARD_SCRIPT_FAILED_TEXT);
    expect(heliImports(probe)).toHaveLength(2);
    // sai (o runtime esquece a falha guardada) e volta: importa de novo e o minigame RODA
    await app.hooks.goto('demo.s257');
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
    const heli = heliImports(probe);
    expect(heli).toHaveLength(3);
    expect(new Set(heli).size).toBe(3);
    expect(heli[2]).toBe(`http://localhost:3000/game/scripts/heli.js?v=${V}&r=2`);
  });

  it('a internet volta COM o cartão na tela: o cartão fica (sem reentrar o slide); sair e voltar = o minigame', async () => {
    const probe = newProbe();
    let offline = true;
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const importer = failingHeli(probe, () => offline);
    const { app, root } = await boot('?seed=t3', {
      files: scriptFiles(),
      deps: { importScript: importer, scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    // a internet volta com o cartão na tela: nada reentra, o jogador continua com o cartão
    offline = false;
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 50));
    expect(app.hooks.slide()).toBe('demo.s258');
    expect(root.querySelector('[data-nv-action="win"]')).not.toBeNull();
    expect(probe.ctxs).toHaveLength(0);
    // sai e volta: o minigame
    await app.hooks.goto('demo.s257');
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
    expect(app.hooks.slide()).toBe('demo.s258');
  });

  it('função interrompida (o slide saiu no meio dela) = registro info, não erro; o painel dev mostra os scripts', async () => {
    const probe = newProbe();
    const files = scriptFiles();
    const section = files['chapters/demo/main.0.json'] as SectionFile;
    (section.slides.find((s) => s.id === 'demo.s257') as Slide).onEnter = [
      { do: 'runScript', module: 'macro', fn: 'lenta' },
    ];
    const { app, root } = await boot('?dev=1&seed=s', { files, deps: { importScript: fakeImporter(probe) } });
    const logs: { level: string; message: string }[] = [];
    app.hooks.game?.()?.on((e) => void (e.type === 'log' && logs.push({ level: e.level, message: e.message })));
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    // sem esperar a navegação: a entrada do slide espera a função (ponto de suspensão)
    void app.hooks.goto('demo.s257');
    await until(() => probe.calls.some((c) => c[0] === 'lenta'));
    void app.hooks.goto('demo.s259');
    await until(() => app.hooks.slide() === 'demo.s259');
    probe.release();
    await until(() => logs.some((l) => /interrompida/.test(l.message)));
    const stop = logs.find((l) => /interrompida/.test(l.message));
    expect(stop?.level).toBe('info');
    expect(app.hooks.game?.()?.state.vars['money']).not.toBe(999);
    expect(app.hooks.errors().filter((e) => /lenta|interrompida/.test(e))).toEqual([]);
    // painel dev (F2): os módulos de script e o estado de cada um
    const dev = root.querySelector<HTMLButtonElement>('[data-nv-action="dev-panel"]');
    expect(dev).not.toBeNull();
    dev?.click();
    await until(() => (root.querySelector('.nvp-dev-info')?.textContent ?? '').includes('script macro'));
    const info = root.querySelector('.nvp-dev-info')?.textContent ?? '';
    expect(info).toContain('script heli — ');
    expect(info).toMatch(/script macro — pronto \(funções: lenta, marcar\)/);
  });

  it('nova tentativa só para falha de REDE com internet; a falha que o runtime recebeu fica marcada até o app pegá-la', async () => {
    expect(isNetworkImportError(new TypeError('Failed to fetch dynamically imported module: http://x/a.js'))).toBe(
      true,
    );
    expect(isNetworkImportError(new TypeError('error loading dynamically imported module: http://x/a.js'))).toBe(true);
    expect(isNetworkImportError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isNetworkImportError(new SyntaxError('Unexpected token'))).toBe(false);
    expect(isNetworkImportError(new TypeError('x is not a function'))).toBe(false);
    expect(isNetworkImportError('Failed to fetch')).toBe(false);
    const decl = { id: 'heli', entry: 'scripts/heli.ts' };
    const make = (importer: (u: string) => Promise<ScriptExports>, online: boolean): PlayerScripts =>
      new PlayerScripts({
        project: () => ({ modules: [decl] }),
        manifest: () => ({ builtAt: BUILT_AT, scripts: { heli: 'scripts/heli.js' } }),
        gameBase: 'http://localhost:3000/game/',
        importer,
        online: () => online,
        retryMs: 1,
      });
    // erro do PRÓPRIO script (sintaxe): sem nova tentativa (daria o mesmo), mesmo com internet
    const urls: string[] = [];
    const broken = make((u) => (urls.push(u), Promise.reject(new SyntaxError('Unexpected token'))), true);
    await expect(broken.load(decl)).rejects.toThrow('Unexpected token');
    expect(urls).toHaveLength(1);
    expect(broken.stateOf('heli')).toBe('falhou');
    // falha de rede SEM internet: sem nova tentativa; a carga que o RUNTIME recebeu fica marcada (`takeStale`)
    const net: string[] = [];
    const off = make(
      (u) => (net.push(u), Promise.reject(new TypeError('Failed to fetch dynamically imported module'))),
      false,
    );
    await expect(off.loader(decl)).rejects.toThrow();
    expect(net).toHaveLength(1);
    expect(off.loadFailed('heli')).toBe(true);
    expect(off.takeStale(new Set(['heli']))).toEqual([]); // o minigame do slide na tela fica
    expect(off.takeStale()).toEqual(['heli']);
    expect(off.takeStale()).toEqual([]); // cada falha é esquecida uma vez
    // a pré-carga não repete o que falhou; o "Baixar capítulo" (`retryFailed`) sim — com outro endereço
    await off.preload(['heli']);
    expect(net).toHaveLength(1);
    await off.preload(['heli'], { retryFailed: true });
    expect(net).toEqual([
      `http://localhost:3000/game/scripts/heli.js?v=${V}`,
      `http://localhost:3000/game/scripts/heli.js?v=${V}&r=1`,
    ]);
  });

  it('scriptStatusLines e slideModuleIds (minigame, desafio, "Executar macro", startModule, regras e temporizadores)', () => {
    expect(
      scriptStatusLines([
        { id: 'heli', entry: 'scripts/heli.ts', state: 'pronto', minigame: true, functions: ['bonus'] },
        { id: 'x', entry: 'scripts/x.ts', state: 'não publicado', error: 'o script scripts/x.ts não está publicado' },
      ]),
    ).toEqual([
      'script heli — pronto (minigame; funções: bonus)',
      'script x — não publicado — o script scripts/x.ts não está publicado',
    ]);
    const s = {
      id: 'a.s1',
      objects: [],
      advance: { onClick: false },
      module: { module: 'm1' },
      challenge: { title: 't', module: 'm2', onWin: [], onLose: [] },
      onEnter: [{ do: 'startModule', module: 'm3' }],
      timers: [{ id: 't', afterMs: 10, actions: [{ do: 'runScript', module: 'm4', fn: 'f' }] }],
      watches: [
        {
          id: 'w',
          when: 'x',
          actions: [
            { do: 'if', cond: 'x', then: [{ do: 'challenge', title: 'c', module: 'm5', onWin: [], onLose: [] }] },
          ],
        },
      ],
    } as unknown as Slide;
    expect([...slideModuleIds(s)].sort()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });
});

describe('"Baixar capítulo" com scripts e imageExpr (L04-B)', () => {
  /** O plano do capítulo (sem a interface), com o `fetch` falso sem a query dos scripts. */
  async function plan(files: FakeFiles): Promise<{ urls: string[]; scripts: string[]; ctx: OfflineContext }> {
    const net = fakeFetch(files);
    const strip = (u: string, i?: RequestInit): Promise<Response> => net(u.replace(/\?.*$/, ''), i);
    const project = files['project.json'] as Project;
    const manifest = files['build.json'] as BuildManifest;
    const gameBase = 'http://localhost:3000/game/';
    const ctx: OfflineContext = {
      project,
      manifest,
      gameBase,
      resolver: {
        imageUrl: (ref) => `${gameBase}${manifest.images[ref.asset]?.file ?? `media/${ref.asset}`}`,
        mediaUrl: (a) => `${gameBase}${manifest.media[a]?.file ?? `media/${a}`}`,
      },
      env: { caches: new MemoryCaches(), fetch: strip },
    };
    const p = await planChapter(ctx, 'demo', (f) => strip(`${gameBase}${f}`).then((r) => r.json()));
    return { urls: p.files.map((f) => f.url.slice(gameBase.length)), scripts: p.scripts, ctx };
  }

  it('o plano leva os scripts usados (o MESMO endereço do carregador, no cache de dados) e as imagens do imageExpr', async () => {
    const files = scriptFiles();
    files['scripts/heli.js'] = 'export default () => ({});';
    files['scripts/macro.js'] = 'export function marcar() {}';
    // um 3º script declarado e publicado, mas que o capítulo não usa: fica de fora
    const project = files['project.json'] as Project;
    project.modules = [...(project.modules ?? []), { id: 'outro', entry: 'scripts/outro.ts' }];
    (files['build.json'] as BuildManifest).scripts!['outro'] = 'scripts/outro.js';
    // o Inventário: uma imagem só por expressão (a do slide é a base)
    const extra = 'f6b0000000000001';
    project.assets[extra] = { ...project.assets['b0bddbff73a4d537']!, file: 'assets/extra.png' };
    (files['build.json'] as BuildManifest).images[extra] = {
      file: `media/${extra}.webp`,
      mime: 'image/webp',
      bytes: 7,
    };
    files[`media/${extra}.webp`] = 'RIFFWEBP';
    const before = await plan(files);
    expect(before.urls).not.toContain(`media/${extra}.webp`);
    expect(before.scripts).toEqual(['heli', 'macro']);
    expect(before.urls).toContain(`scripts/heli.js?v=${V}`);
    expect(before.urls).toContain(`scripts/macro.js?v=${V}`);
    expect(before.urls.some((u) => u.includes('outro'))).toBe(false);
    // o mesmo endereço que o carregador importa
    expect(`${before.ctx.gameBase}scripts/heli.js?v=${V}`).toBe(
      scriptUrl(before.ctx.manifest, before.ctx.gameBase, 'heli'),
    );
    // imageExpr numa casa do slide: qualquer imagem do projeto pode aparecer → a extra entra
    const section = files['chapters/demo/main.0.json'] as SectionFile;
    const s256 = section.slides.find((s) => s.id === 'demo.s256') as Slide;
    const imgObj = s256.objects.find((o) => o.kind === 'image');
    if (imgObj?.kind === 'image') imgObj.imageExpr = 'table("itens", "chave", "imagem")';
    const after = await plan(files);
    expect(after.urls).toContain(`media/${extra}.webp`);
  });

  it('Capítulos → Baixar: o script no cache de DADOS e já importado; sem rede o minigame roda (página aberta)', async () => {
    const probe = newProbe();
    const files = scriptFiles();
    files['scripts/heli.js'] = 'export default () => ({});';
    files['scripts/macro.js'] = 'export function marcar() {}';
    const caches = new MemoryCaches();
    const net = fakeFetch(files);
    const strip = Object.assign((u: string, i?: RequestInit) => net(u.replace(/\?.*$/, ''), i), { calls: net.calls });
    const { app, root } = await boot('?seed=o', {
      files,
      deps: { importScript: fakeImporter(probe), offline: { caches, fetch: strip } },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'chapters');
    await until(() => root.querySelector('[data-nv-action="offline-download-demo"]') !== null);
    click(root, 'offline-download-demo');
    await until(() => root.querySelector('[data-nv-action="offline-confirm-demo"]') !== null);
    expect(probe.imports).toEqual([]);
    click(root, 'offline-confirm-demo');
    await until(() => (root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'));
    const data = caches.keys(DATA_CACHE).map((u) => u.replace(/^.*\/game\//, ''));
    expect(data).toContain(`scripts/heli.js?v=${V}`);
    expect(data).toContain(`scripts/macro.js?v=${V}`);
    expect(caches.keys(MEDIA_CACHE).some((u) => u.includes('/scripts/'))).toBe(false);
    // depois do download, os scripts do capítulo já foram importados (o mapa de módulos da página)
    await until(() => probe.imports.length === 2);
    expect(new Set(probe.imports)).toEqual(
      new Set([
        `http://localhost:3000/game/scripts/heli.js?v=${V}`,
        `http://localhost:3000/game/scripts/macro.js?v=${V}`,
      ]),
    );
    // o aviso do fim do download segue o service worker: ele serve os scripts ao REABRIR sem rede (Pedido 1 da L04-B,
    // W13 onda 2) — "dá para jogar sem internet"; sem a regra, o aviso de que os minigames pedem a página aberta
    expect(root.querySelector('.nvp-toast')?.textContent).toBe(
      SW_SERVES_PROJECT_SCRIPTS ? OFFLINE_DONE_TEXT : OFFLINE_DONE_SCRIPTS_TEXT,
    );
  });

  it('baixar DEPOIS de uma falha: o download importa de novo o que falhou; sem rede o minigame roda (página aberta)', async () => {
    const probe = newProbe();
    const files = scriptFiles();
    files['scripts/heli.js'] = 'export default () => ({});';
    files['scripts/macro.js'] = 'export function marcar() {}';
    const caches = new MemoryCaches();
    const net = fakeFetch(files);
    const strip = Object.assign((u: string, i?: RequestInit) => net(u.replace(/\?.*$/, ''), i), { calls: net.calls });
    let offline = true;
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { app, root } = await boot('?seed=bf', {
      files,
      deps: {
        importScript: failingHeli(probe, () => offline),
        offline: { caches, fetch: strip },
        scriptRetryMs: 5,
        // o tamanho lembrado por outro teste (localStorage) pularia a pergunta "Baixar N MB?"
        estimates: null,
      },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    // sem internet: o minigame vira o cartão (o runtime guarda a falha)
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    expect(heliImports(probe)).toHaveLength(1);
    // a internet volta; o jogador sai para o título e baixa o capítulo
    offline = false;
    onLine.mockReturnValue(true);
    await app.hooks.game?.()?.halt('title');
    await until(() => root.querySelector('[data-nv-action="chapters"]') !== null);
    click(root, 'chapters');
    await until(() => root.querySelector('[data-nv-action="offline-download-demo"]') !== null);
    click(root, 'offline-download-demo');
    await until(() => root.querySelector('[data-nv-action="offline-confirm-demo"]') !== null);
    click(root, 'offline-confirm-demo');
    await until(() => (root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'));
    // o download importou de novo o heli que tinha falhado (outro endereço) — ele fica no mapa de módulos
    await until(() => heliImports(probe).length === 2);
    expect(heliImports(probe)[1]).toBe(`http://localhost:3000/game/scripts/heli.js?v=${V}&r=1`);
    // a rede cai de novo: o capítulo joga com o minigame de script (nenhum pedido novo)
    offline = true;
    onLine.mockReturnValue(false);
    const before = probe.imports.length;
    await until(() => root.querySelector('[data-nv-action="chapter-start-demo"]') !== null);
    click(root, 'chapter-start-demo');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
    expect(probe.imports.length).toBe(before);
  });

  it('SW_SERVES_PROJECT_SCRIPTS acompanha a regra do service worker no vite.config.ts (Pedido 1 da L04-B)', () => {
    // a regra do Workbox que serve `game/scripts/*.js` do cache de dados é do arquiteto (entrou na W13 onda 2): a
    // constante do player acompanha o `urlPattern` do `runtimeCaching` (o `scripts\/` da expressão, não um comentário)
    const cfg = readFileSync(resolve(import.meta.dirname, '..', 'vite.config.ts'), 'utf8');
    const caching = cfg.slice(cfg.indexOf('runtimeCaching'));
    expect(caching.length).toBeLessThan(cfg.length);
    const patterns = caching.split('\n').filter((l) => l.includes('urlPattern'));
    expect(SW_SERVES_PROJECT_SCRIPTS).toBe(patterns.some((l) => l.includes('scripts\\/')));
    // e é a regra do cache de DADOS (NetworkFirst — o cache em que o "Baixar capítulo" guarda os scripts)
    if (SW_SERVES_PROJECT_SCRIPTS) {
      const rule = caching.slice(caching.indexOf('scripts\\/'));
      const end = rule.indexOf('},');
      expect(rule.slice(0, end)).toContain("handler: 'NetworkFirst'");
      expect(rule.slice(0, end)).toContain(`cacheName: '${DATA_CACHE}'`);
    }
  });
});

describe('W16 — dois slides SEGUIDOS com o mesmo minigame de script que não carregou', () => {
  /**
   * O `scriptFiles` com o 2º minigame: o `demo.s259` (logo depois do `demo.s258`, pelo `onWin` dele) também é o `heli`,
   * com destinos PRÓPRIOS (`onWin` → a fala) — outro desafio.
   */
  function twoMinigames(): FakeFiles {
    const files = scriptFiles();
    const section = files['chapters/demo/main.0.json'] as SectionFile;
    const s259 = section.slides.find((s) => s.id === 'demo.s259') as Slide;
    s259.kind = 'minigame';
    s259.advance = { onClick: false };
    s259.module = { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s257' }], onLose: [{ do: 'gameOver' }] };
    return files;
  }

  /** Falhas de carga do `heli` registradas pelo JOGO (uma por carga que o runtime recebeu). */
  const heliFailures = (errors: readonly string[] | undefined): number =>
    (errors ?? []).filter((e) => e.includes('o script scripts/heli.ts não carregou')).length;

  it('ainda sem internet: o 2º TENTA de novo (outro endereço) e mostra o PRÓPRIO cartão — a resposta do 1º não decide o 2º', async () => {
    const probe = newProbe();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { app, root } = await boot('?seed=w16a', {
      files: twoMinigames(),
      deps: { importScript: failingHeli(probe, () => true), scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    expect(cardText(root)).toContain(CARD_SCRIPT_FAILED_TEXT);
    const first = heliImports(probe).length;
    expect(heliFailures(app.hooks.game?.()?.errors())).toBe(1);
    // o jogador responde o 1º cartão: "Vencer" leva ao 2º minigame
    click(root, 'win');
    await until(() => app.hooks.slide() === 'demo.s259');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    // o 2º pediu de NOVO (a falha era da entrada anterior; antes, nenhum pedido: o cartão vinha da falha do 1º) — sem
    // internet falhou de novo: o cartão DELE, com o porquê
    const heli = heliImports(probe);
    expect(heli).toHaveLength(first + 1);
    expect(new Set(heli).size).toBe(heli.length);
    expect(heli.at(-1)).toMatch(/&r=[1-9]\d*$/);
    expect(heliFailures(app.hooks.game?.()?.errors())).toBe(2);
    expect(cardText(root)).toContain(CARD_SCRIPT_FAILED_TEXT);
    // e o 2º cartão decide o 2º desafio (os destinos DELE)
    click(root, 'win');
    await until(() => app.hooks.slide() === 'demo.s257');
  });

  it('a internet volta com o 1º cartão na tela: respondido, o 2º JOGA o minigame (sem cartão)', async () => {
    const probe = newProbe();
    let offline = true;
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { app, root } = await boot('?seed=w16b', {
      files: twoMinigames(),
      deps: { importScript: failingHeli(probe, () => offline), scriptRetryMs: 5 },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.goto('demo.s258');
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    const first = heliImports(probe).length;
    // a internet volta com o cartão na tela: o cartão fica (regra da L04-B)
    offline = false;
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 50));
    expect(app.hooks.slide()).toBe('demo.s258');
    expect(root.querySelector('[data-nv-action="win"]')).not.toBeNull();
    expect(probe.ctxs).toHaveLength(0);
    // respondido, o 2º minigame (logo em seguida, o MESMO script) importa de novo e RODA — antes: o cartão de novo
    click(root, 'win');
    await until(() => app.hooks.slide() === 'demo.s259');
    await until(() => probe.ctxs.length === 1);
    expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
    const heli = heliImports(probe);
    expect(heli).toHaveLength(first + 1);
    expect(heli.at(-1)).toMatch(/&r=[1-9]\d*$/);
    probe.ctxs[0]!.go.end('win');
    await until(() => app.hooks.slide() === 'demo.s257');
    expect(probe.exits).toBe(1);
    // nenhuma falha nova depois que a internet voltou
    expect(heliFailures(app.hooks.game?.()?.errors())).toBe(1);
  });

  it('PlayerScripts: a carga que o runtime recebeu e DEU CERTO desmarca a falha (o minigame fica pronto)', async () => {
    const decl = { id: 'heli', entry: 'scripts/heli.ts' };
    let fail = true;
    const s = new PlayerScripts({
      project: () => ({ modules: [decl] }),
      manifest: () => ({ builtAt: BUILT_AT, scripts: { heli: 'scripts/heli.js' } }),
      gameBase: 'http://localhost:3000/game/',
      importer: () =>
        fail
          ? Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
          : Promise.resolve({ default: () => ({}) }),
      online: () => false,
      retryMs: 1,
    });
    await expect(s.loader(decl)).rejects.toThrow();
    expect(s.loadFailed('heli')).toBe(true);
    expect(s.minigameReady('heli')).toBe(false);
    // a entrada seguinte do runtime pede de novo (W16) e dá certo: nada mais guarda a falha
    fail = false;
    await s.loader(decl);
    await Promise.resolve();
    expect(s.loadFailed('heli')).toBe(false);
    expect(s.minigameReady('heli')).toBe(true);
    expect(s.takeStale()).toEqual([]);
  });
});
