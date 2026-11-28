/**
 * Os SCRIPTS na PRÉVIA do editor (L10 — `src/preview/scripts.preview.ts`, `src/code/live.ts`): a prévia de verdade
 * (`createPreviewSession`, o jogo do runtime) com o gancho da L10, a rota FALSA (o `fetch`) e o `import()` falso:
 *
 * - (g) projeto SEM confiança: o minigame de script vira o CARTÃO; nenhuma chamada à rota (nada empacotado) e nenhum
 *   `import()` de script; o Console avisa por quê;
 * - com confiança: o carregador empacota pela rota e importa; o `ctx.log` e o erro do script chegam ao Console com o
 *   arquivo:linha (o JS da via `strip` tem as linhas do arquivo);
 * - (b) salvar com a prévia aberta: empacota de novo e REENTRA o slide com o código novo; com erro, a prévia continua
 *   com a versão anterior e o Console mostra o erro;
 * - (i) a linha de expressão do Console: `money + 1` e `money = 5` (o `setVar` do modo dev); nada de JavaScript;
 * - W16 (fechamento): o script que o empacotador RECUSA não é pedido de novo a cada entrada de slide (o runtime
 *   esquece a falha de carga em toda entrada desde a W16) — os mesmos scripts, o mesmo erro, sem POST; mudou, pede.
 */
import type { AudioContextLike, GameScheduler, ScriptExports } from '@vnbobo/runtime';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setScriptsFetch } from '../src/code/client.ts';
import {
  bindLiveStore,
  createPreviewLoader,
  forgetPrepared,
  reloadPreviewScripts,
  setScriptImporter,
  stopScriptsWatch,
} from '../src/code/live.ts';
import { projectTrustKey, setTrust, setTrustStorage } from '../src/code/trust.ts';
import { writeScript } from '../src/doc/commands/project-files.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { beginSession } from '../src/io/session.ts';
import { clearConsole, consoleEntries, runConsoleLine } from '../src/preview/console.ts';
import { PREVIEW_HOOKS } from '../src/preview/scripts.preview.ts';
import { createPreviewSession, type PreviewSession } from '../src/preview/session.ts';
import { fakeClock, fixtureProject, fixtureSource, seqUlid } from './support.ts';

const SLIDE = 'demo.s256';
const HELI_V1 = "export default (ctx) => { ctx.log('v1'); return { tick() {} }; };\n";

function manualScheduler(): GameScheduler & { advance(ms: number): void } {
  let time = 0;
  let queue: { fn: (t: number) => void; cancelled: boolean }[] = [];
  return {
    now: () => time,
    frame(fn) {
      const item = { fn, cancelled: false };
      queue.push(item);
      return { cancel: () => void (item.cancelled = true) };
    },
    advance(ms) {
      time += ms;
      const run = queue;
      queue = [];
      for (const q of run) if (!q.cancelled) q.fn(time);
    },
  };
}

function fakeAudio(): AudioContextLike {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  const ctx = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume: () => ((ctx.state = 'running'), Promise.resolve()),
    suspend: () => ((ctx.state = 'suspended'), Promise.resolve()),
    close: () => ((ctx.state = 'closed'), Promise.resolve()),
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    decodeAudioData: () => Promise.resolve({ duration: 1 }),
    createBufferSource: () => ({ buffer: null, connect() {}, start() {}, stop() {}, onended: null }),
    createMediaElementSource: (el: unknown) => ({ el, connect() {}, disconnect() {} }),
  };
  return ctx as unknown as AudioContextLike;
}

/** Projeto da fixture com o minigame de script `heli` ligado ao 1º slide. */
function scriptStore(text = HELI_V1): EditorStore {
  const { project, sections } = fixtureProject();
  project.modules = [...(project.modules ?? []), { id: 'heli', entry: 'scripts/heli.ts', title: 'Heli' }];
  const s0 = sections[0]!.slides[0]!;
  sections[0]!.slides[0] = { ...s0, module: { module: 'heli' } };
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
  const epoch = store.getState().beginOpen();
  beginSession(store, fixtureSource(), epoch);
  store.getState().open(createDoc(project, sections), 'minimal', epoch);
  store.getState().hydrateFiles({ 'scripts/heli.ts': text });
  return store;
}

/** A rota falsa: conta os pedidos; cada `bundle` devolve um endereço novo por texto. */
function fakeRoute(opts: { fail?: (text: string) => string | null } = {}) {
  const calls: { path: string; body: unknown }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ path, body });
    if (path.endsWith('/bundle')) {
      const files = (body?.['files'] ?? {}) as Record<string, string>;
      const text = files['scripts/heli.ts'] ?? '';
      const err = opts.fail?.(text) ?? null;
      const hash = Math.abs([...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(16);
      const results = {
        heli: err
          ? { ok: false, error: err, ms: 1 }
          : {
              ok: true,
              url: `/__vnbobo/scripts/js/${hash}/scripts/heli.js`,
              hash,
              bytes: text.length,
              bundler: 'strip',
              exactLines: true,
              warnings: [],
              ms: 1,
            },
      };
      return new Response(JSON.stringify({ results }), { status: 200 });
    }
    return new Response('não', { status: 404 });
  }) as typeof fetch;
  return { calls, fetcher };
}

/** O `import()` falso: o "módulo" de cada endereço é avaliado a partir do texto do script (sem `eval`). */
function fakeImporter(build: (url: string) => ScriptExports) {
  const urls: string[] = [];
  setScriptImporter(async (url) => {
    urls.push(url);
    return build(url);
  });
  return urls;
}

function openSession(
  store: EditorStore,
  scheduler = manualScheduler(),
): { s: PreviewSession; scheduler: typeof scheduler } {
  const host = document.createElement('div');
  const layer = document.createElement('div');
  document.body.append(host, layer);
  const s = createPreviewSession({
    host,
    layer,
    doc: store.getState().doc!,
    read: null,
    assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
    start: { kind: 'slide', slide: SLIDE },
    onClose: () => undefined,
    hooks: PREVIEW_HOOKS,
    deps: {
      scheduler,
      skipTransitions: true,
      audioContext: fakeAudio,
      readyTimeoutMs: 20,
      seed: 'teste',
      attachInput: false,
      modules: [],
    },
  });
  return { s, scheduler };
}

const flush = async (n = 6): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  setTrustStorage({ getItem: () => null, setItem: () => undefined });
  clearConsole();
  forgetPrepared();
});

afterEach(() => {
  setScriptsFetch(null);
  setScriptImporter(null);
  bindLiveStore(null);
  stopScriptsWatch();
  setTrustStorage(null);
  document.body.innerHTML = '';
});

describe('scripts na prévia do editor (L10)', () => {
  it('(g) SEM confiança: cartão, nenhuma chamada à rota, nenhum import(); o Console diz por quê', async () => {
    const store = scriptStore();
    bindLiveStore(store);
    setTrust(projectTrustKey(store)!, 'distrusted');
    const route = fakeRoute();
    setScriptsFetch(route.fetcher);
    const urls = fakeImporter(() => ({ default: () => ({}) }));
    const { s } = openSession(store);
    await s.started;
    await flush();
    expect(route.calls).toEqual([]);
    expect(urls).toEqual([]);
    expect(s.errors().some((e) => /sem carregador/.test(e) && /heli vira o cartão/.test(e))).toBe(true);
    expect(consoleEntries().some((e) => e.level === 'warn' && /DESLIGADOS/.test(e.text))).toBe(true);
    // o cartão Vencer/Perder/Pular da prévia
    expect(document.querySelector('[data-screen="challenge"], .nve-pv-screen')).toBeTruthy();
    s.dispose();
  });

  it('com confiança: empacota pela rota, importa, ctx.log e o erro do script com o arquivo:linha no Console', async () => {
    const store = scriptStore();
    bindLiveStore(store);
    setTrust(projectTrustKey(store)!, 'trusted');
    const route = fakeRoute();
    setScriptsFetch(route.fetcher);
    let ticks = 0;
    const urls = fakeImporter((url) => ({
      default: (ctx: { log(...a: unknown[]): void }) => {
        ctx.log('começou', url.split('/')[5]);
        return {
          tick() {
            ticks++;
            if (ticks === 3) {
              const e = new Error('caiu');
              e.stack = `Error: caiu\n    at tick (http://127.0.0.1:5173${url}:7:13)`;
              throw e;
            }
          },
        };
      },
    }));
    const { s, scheduler } = openSession(store);
    await s.started;
    await flush();
    expect(route.calls.filter((c) => c.path.endsWith('/bundle'))).toHaveLength(1);
    const body = route.calls[0]!.body as { trusted: boolean; files: Record<string, string>; modules: unknown[] };
    expect(body.trusted).toBe(true);
    expect(Object.keys(body.files)).toEqual(['scripts/heli.ts']);
    expect(urls).toHaveLength(1);
    for (let i = 0; i < 6; i++) {
      scheduler.advance(16);
      await flush(2);
    }
    expect(ticks).toBeGreaterThanOrEqual(3);
    const log = consoleEntries().find((e) => /começou/.test(e.text));
    expect(log?.source).toEqual({ script: 'scripts/heli.ts' });
    const err = consoleEntries().find((e) => e.level === 'error' && /caiu/.test(e.text));
    expect(err, JSON.stringify(consoleEntries())).toBeTruthy();
    expect(err!.source).toEqual({ script: 'scripts/heli.ts', line: 7, column: 13 });
    s.dispose();
  });

  it('(b) salvar com a prévia aberta: recarrega e reentra com o código NOVO; com erro, fica a versão anterior', async () => {
    const store = scriptStore();
    bindLiveStore(store);
    setTrust(projectTrustKey(store)!, 'trusted');
    const route = fakeRoute({
      fail: (t) => (/QUEBRADO/.test(t) ? 'Módulo heli: erro de sintaxe em scripts/heli.ts (linha 2): x' : null),
    });
    setScriptsFetch(route.fetcher);
    const entered: string[] = [];
    const urls = fakeImporter((url) => ({
      default: () => {
        entered.push(url);
        return { tick() {} };
      },
    }));
    const { s } = openSession(store);
    await s.started;
    await flush();
    expect(entered).toHaveLength(1);
    // o Salvar do Editor de Scripts: o texto novo entra no documento e a prévia recarrega
    store.getState().dispatch(writeScript, { path: 'scripts/heli.ts', text: HELI_V1.replace('v1', 'v2') });
    const t0 = performance.now();
    const rep = await reloadPreviewScripts(store);
    await flush();
    const ms = performance.now() - t0;
    expect(rep?.ok).toEqual(['heli']);
    expect(urls).toHaveLength(2);
    expect(urls[1]).not.toBe(urls[0]);
    expect(entered).toHaveLength(2);
    expect(entered[1]).toBe(urls[1]);
    expect(ms).toBeLessThan(1000);
    expect(consoleEntries().some((e) => /Scripts recarregados \(heli\)/.test(e.text))).toBe(true);
    // erro: nada de recarga — a prévia segue com a v2; o Console mostra o erro
    store.getState().dispatch(writeScript, { path: 'scripts/heli.ts', text: 'QUEBRADO {' });
    const bad = await reloadPreviewScripts(store);
    await flush();
    expect(bad?.ok).toEqual([]);
    expect(entered).toHaveLength(2);
    const err = consoleEntries().find(
      (e) => e.level === 'error' && /a prévia continua com a versão anterior/.test(e.text),
    );
    expect(err?.source).toEqual({ script: 'scripts/heli.ts' });
    s.dispose();
  });

  it('W16 (fechamento): recusa do empacotador = o mesmo erro sem outro POST; mudou o script ou a ROTA falhou = pede de novo', async () => {
    const store = scriptStore('QUEBRADO {');
    bindLiveStore(store);
    setTrust(projectTrustKey(store)!, 'trusted');
    let down = false;
    const route = fakeRoute({
      fail: (t) => (/QUEBRADO/.test(t) ? 'erro de sintaxe em scripts/heli.ts (linha 1)' : null),
    });
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) =>
      down ? new Response('fora', { status: 503 }) : route.fetcher(input, init)) as typeof fetch;
    setScriptsFetch(fetcher);
    fakeImporter(() => ({ default: () => ({ tick() {} }) }));
    const load = createPreviewLoader({ doc: () => store.getState().doc, trusted: () => true });
    const decl = store.getState().doc!.project.modules!.find((m) => m.id === 'heli')!;
    const bundles = (): number => route.calls.filter((c) => c.path.endsWith('/bundle')).length;
    // 1ª e 2ª entradas do slide com o mesmo script quebrado: 1 empacotamento só
    await expect(load(decl)).rejects.toThrow(/erro de sintaxe/);
    await expect(load(decl)).rejects.toThrow(/erro de sintaxe/);
    expect(bundles()).toBe(1);
    // o script mudou (o Salvar): pede de novo
    store.getState().dispatch(writeScript, { path: 'scripts/heli.ts', text: HELI_V1 });
    down = true; // ... e a ROTA está fora: falha que não fica guardada
    await expect(load(decl)).rejects.toThrow();
    down = false;
    await expect(load(decl)).resolves.toBeTruthy();
    expect(bundles()).toBe(2);
  });

  it('(i) a linha de expressão: a linguagem do FORMATO e `X = valor` numa variável; nunca JavaScript', async () => {
    const store = scriptStore();
    bindLiveStore(store);
    setTrust(projectTrustKey(store)!, 'trusted');
    setScriptsFetch(fakeRoute().fetcher);
    fakeImporter(() => ({ default: () => ({}) }));
    const { s } = openSession(store);
    await s.started;
    await flush();
    const vars = store.getState().doc!.project.variables.map((v) => v.name);
    const before = Number(s.game.state.vars['money'] ?? 0);
    expect(runConsoleLine(s.game, 'money + 1', vars).at(-1)).toEqual({ level: 'result', text: String(before + 1) });
    expect(runConsoleLine(s.game, 'money = 5', vars).at(-1)).toEqual({ level: 'result', text: 'money = 5' });
    expect(s.game.state.vars['money']).toBe(5);
    expect(runConsoleLine(s.game, 'money == 5', vars).at(-1)).toEqual({ level: 'result', text: 'true' });
    expect(runConsoleLine(s.game, 'naoexiste = 1', vars).at(-1)?.level).toBe('error');
    // com o TIPO da variável (como o painel passa): texto numa de número é recusado, e a partida não muda
    const typed = store.getState().doc!.project.variables.map((v) => ({ name: v.name, type: v.type }));
    expect(store.getState().doc!.project.variables.find((v) => v.name === 'money')?.type).toBe('number');
    const bad = runConsoleLine(s.game, 'money = "abc"', typed).at(-1);
    expect(bad?.level).toBe('error');
    expect(bad?.text).toMatch(/"money" é uma variável de número: "abc" é texto/);
    expect(s.game.state.vars['money']).toBe(5);
    expect(runConsoleLine(s.game, 'money = money + 2', typed).at(-1)).toEqual({ level: 'result', text: 'money = 7' });
    // JavaScript não roda: é só uma expressão inválida do formato
    const js = runConsoleLine(s.game, 'window.alert(1)', vars).at(-1);
    expect(js?.level).toBe('error');
    expect(runConsoleLine(null, 'money', vars).at(-1)?.text).toMatch(/Abra a prévia/);
    s.dispose();
  });
});
