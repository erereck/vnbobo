// @vitest-environment node
/**
 * F8.AC — roteiro (7) do `docs/PLANO_F8.md`: o projeto de ACEITAÇÃO (roteiro SINTÉTICO de
 * `packages/screenplay/test/fixtures/aceitacao/`, conteúdo inventado, imagens geradas por código) como PACOTE WINDOWS
 * (F8.10), no Edge instalado. Cada abertura é o "clique" no `<Jogo>.cmd` com o `node` do sistema FORA do PATH, um
 * `%LOCALAPPDATA%` temporário (perfil de navegador NOVO) e a rede bloqueada só no navegador
 * (`--host-resolver-rules`, exceto 127.0.0.1) — o apoio é o da F8.10 (`windows-world.ts`, só leitura).
 *
 * - 3 aberturas com perfil novo: cada uma ≤ 5 s do clique à 1ª tela (a mediana de 3 é a medida; com a máquina
 *   carregada, anotada, a tolerância da F8.10); título desenhado com "Sair" → Novo jogo → algumas falas sem erro e sem
 *   imagem quebrada; fechar pelo X → 0 `node.exe` DO PACOTE em 5 s;
 * - na 1ª: rede de fora bloqueada; F5 grava (o "save sobrevive ao X e à reabertura" é o e2e da F8.10,
 *   `windows-edge.test.ts`, sobre a fixture `f8`).
 *
 * Fila com o e2e da F8.10: os dois abrem Edge e servidores do pacote e medem tempos de abrir; rodando JUNTOS no portão
 * (CPU a 100 %) os dois estouraram os prazos (medido). Este espera, antes de começar, o da F8.10 ficar inativo por
 * `QUEUE_QUIET_MS` seguidos (no máximo `QUEUE_MS`): ativo = uma pasta temporária `vnbobo-win-*` criada há menos de
 * `QUEUE_YOUNG_MS` (o preparo dele, sem processos ainda) ou um `node.exe`/`msedge.exe` que cita uma delas. Pasta que
 * sobrou de uma rodada antiga (o Windows segura o perfil do navegador e a limpeza desiste) não conta.
 *
 * Portas da AC: 6120–6129 (o jogo na 6122; depuração 6124, 6126, 6127). Só encerra processos do pacote e do perfil do
 * teste. Pulado fora do Windows ou sem o Edge. Medidas: `VNBOBO_AC_REPORT_PACOTE=<arquivo>` (JSON).
 */
import { join } from 'node:path';
import { cpus, tmpdir } from 'node:os';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import type { Browser, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateAcceptance } from '../../screenplay/test/fixtures/aceitacao/mundo.ts';
import { buildSite, resolvePlayerDist } from '../src/commands/build.ts';
import { main } from '../src/index.ts';
import { vnboboPaths } from '../src/paths.ts';
import { locateProject } from '../src/project-dir.ts';
import { findEdge } from '../src/windows/jogo.ts';
import { buildWindowsPackage, type WindowsPackageResult } from '../src/windows/package.ts';
import {
  allGone,
  cleanupWindowsRoots,
  clickCmd,
  closeLikeX,
  killOurs,
  listProcs,
  mainEdge,
  nodeOffPath,
  packageNodes,
  playerEnv,
  tempRoot,
  waitUntil,
} from './windows-world.ts';

vi.setConfig({ testTimeout: 600_000, hookTimeout: 900_000 });

const CAN_RUN = process.platform === 'win32' && findEdge() !== null;
const GAME_PORT = 6122;
const DEBUG_PORTS = [6124, 6126, 6127] as const;
const OFFLINE = '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1';
/** O critério (PLANO_F8 F8.10/F8.AC): abrir ≤ 5 s (mediana de 3); com a máquina carregada, a tolerância da F8.10. */
const OPEN_MS = 5000;
const OPEN_LOADED_MS = 10_000;
const LOADED_CPU = 0.5;
const CLOSE_MS = 5000;
const EDGE_EXIT_MS = 45_000;
/** Fila com o e2e da F8.10 (ver o cabeçalho). */
const QUEUE_MS = 4 * 60_000;
const QUEUE_YOUNG_MS = 3 * 60_000;
const QUEUE_QUIET_MS = 10_000;

const report: Record<string, unknown> = {};
const folders: string[] = [];
const profiles: string[] = [];
let pkg: WindowsPackageResult | null = null;

interface Hooks {
  ready: Promise<void>;
  screen?(): string;
  slide(): string | null;
  errors(): string[];
  tapToPlay?(): Promise<void>;
  freePoint?(): { x: number; y: number } | null;
  vn?(): { lineComplete?: string | null } | null;
}
/** O `window` com os ganchos do player (sem `declare global`: o e2e da F8.10 declara outro `Hooks` no mesmo programa). */
interface Win {
  __vnbobo?: Hooks;
}

async function cpuBusy(ms = 1000): Promise<number> {
  const snap = () =>
    cpus().reduce(
      (a, c) => ({ idle: a.idle + c.times.idle, total: a.total + Object.values(c.times).reduce((x, y) => x + y, 0) }),
      { idle: 0, total: 0 },
    );
  const a = snap();
  await new Promise((d) => setTimeout(d, ms));
  const b = snap();
  const total = b.total - a.total;
  return total > 0 ? 1 - (b.idle - a.idle) / total : 0;
}

/** A página do jogo pela porta de depuração do Edge do jogo (só leitura e cliques). */
async function gamePage(debugPort: number, timeoutMs: number): Promise<{ browser: Browser; page: Page }> {
  const { chromium } = await import('playwright-core');
  const until = performance.now() + timeoutMs;
  let browser: Browser | null = null;
  while (!browser) {
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: AbortSignal.timeout(500) });
      if (r.ok) browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
    } catch {
      // o Edge ainda está subindo
    }
    if (!browser) {
      if (performance.now() > until) throw new Error('o Edge do jogo não abriu a porta de depuração no prazo');
      await new Promise((d) => setTimeout(d, 50));
    }
  }
  for (;;) {
    const page = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().startsWith(`http://127.0.0.1:${GAME_PORT}/`));
    if (page) return { browser, page };
    if (performance.now() > until) throw new Error('a janela do jogo não apareceu no prazo');
    await new Promise((d) => setTimeout(d, 50));
  }
}

async function playerUp(page: Page): Promise<void> {
  await page.waitForFunction(
    () => ['tap', 'title', 'game'].includes((window as unknown as Win).__vnbobo?.screen?.() ?? ''),
    undefined,
    {
      timeout: 30_000,
      polling: 50,
    },
  );
}

/** Centro de um botão DESENHADO pelo nome do objeto (`data-nv-name`), visível. */
async function namePoint(page: Page, name: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((n) => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-nv-name]')) {
      if (el.dataset['nvName'] !== n) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && getComputedStyle(el).visibility !== 'hidden')
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  }, name);
}

async function clickName(page: Page, name: string): Promise<void> {
  let p: { x: number; y: number } | null = null;
  const ok = await waitUntil(async () => (p = await namePoint(page, name)) !== null, 15_000);
  if (ok === null || !p) throw new Error(`botão desenhado ausente: ${name}`);
  await page.mouse.click((p as { x: number }).x, (p as { y: number }).y);
}

/** Imagens do palco carregadas mas quebradas (naturalWidth 0). */
async function brokenImages(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      Array.from(document.querySelectorAll<HTMLImageElement>('.nv-stage img')).filter(
        (i) => i.complete && i.naturalWidth === 0 && !!i.getAttribute('src'),
      ).length,
  );
}

/** Lê `n` falas tocando num ponto livre do palco (completa e avança), como o jogador. */
async function readLines(page: Page, n: number): Promise<number> {
  let moved = 0;
  for (let i = 0; i < n; i++) {
    const before = await page.evaluate(() => ({
      slide: (window as unknown as Win).__vnbobo?.slide() ?? '',
      complete: (window as unknown as Win).__vnbobo?.vn?.()?.lineComplete ?? null,
    }));
    const fp = await page.evaluate(() => (window as unknown as Win).__vnbobo?.freePoint?.() ?? null);
    if (!fp) break;
    await page.mouse.click(fp.x, fp.y);
    const ok = await page
      .waitForFunction(
        ([sl, was]) => {
          const h = (window as unknown as Win).__vnbobo;
          return h?.slide() !== sl || (h?.vn?.()?.lineComplete ?? null) !== was;
        },
        [before.slide, before.complete] as const,
        { timeout: 6000, polling: 25 },
      )
      .then(() => true)
      .catch(() => false);
    if (!ok) break;
    moved++;
  }
  return moved;
}

async function storedKeys(page: Page): Promise<string[]> {
  const until = performance.now() + 5000;
  for (;;) {
    try {
      return await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((res, rej) => {
          const r = indexedDB.open('novelo');
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error ?? new Error('idb'));
        });
        const keys: string[] = [];
        for (const name of Array.from(db.objectStoreNames)) {
          const got = await new Promise<IDBValidKey[]>((res) => {
            const q = db.transaction(name).objectStore(name).getAllKeys();
            q.onsuccess = () => res(q.result);
            q.onerror = () => res([]);
          });
          keys.push(...got.map((k) => `${name}:${String(k)}`));
        }
        db.close();
        return keys.sort();
      });
    } catch (e) {
      if (!/Internal error/i.test(String(e)) || performance.now() > until) throw e;
      report['IDB: novas tentativas'] = ((report['IDB: novas tentativas'] as number) ?? 0) + 1;
      await new Promise((d) => setTimeout(d, 250));
    }
  }
}

/** Fecha pelo X e mede até 0 `node.exe` do pacote; espera o navegador do jogo terminar. */
async function closeByX(local: string): Promise<number | null> {
  const procs = listProcs();
  const edge = mainEdge(local, procs);
  expect(edge, 'o Edge principal do perfil do jogo').not.toBeNull();
  const nodes = packageNodes(pkg!.folder, procs).map((p) => p.pid);
  expect(nodes).toHaveLength(1);
  const t0 = performance.now();
  expect(closeLikeX(edge!.pid), 'a janela do jogo recebeu o X').not.toBeNull();
  const gone = await waitUntil(() => allGone(nodes), CLOSE_MS, 50);
  const ms = gone === null ? null : Math.round(performance.now() - t0);
  expect(await waitUntil(() => allGone([edge!.pid]), EDGE_EXIT_MS, 100), 'o navegador do jogo terminou').not.toBeNull();
  return ms;
}

/** O e2e da F8.10 (`windows-edge.test.ts`) está rodando? (ver o cabeçalho) */
function packageE2eActive(): boolean {
  const now = Date.now();
  const roots: string[] = [];
  for (const n of readdirSync(tmpdir())) {
    if (!n.startsWith('vnbobo-win-')) continue;
    const full = join(tmpdir(), n);
    try {
      if (now - statSync(full).birthtimeMs < QUEUE_YOUNG_MS) return true;
    } catch {
      continue;
    }
    roots.push(full.toLowerCase());
  }
  if (!roots.length) return false;
  return listProcs().some((p) =>
    roots.some((r) =>
      `${p.exe}
${p.cmd}`
        .toLowerCase()
        .includes(r),
    ),
  );
}

beforeAll(async () => {
  if (!CAN_RUN) return;
  // fila: o e2e da F8.10 começa junto no portão — dá a ele tempo de criar as pastas e espera ele terminar
  await new Promise((d) => setTimeout(d, 3000));
  let quietSince = 0;
  const waited = await waitUntil(
    () => {
      if (packageE2eActive()) quietSince = 0;
      else quietSince ||= performance.now();
      return quietSince > 0 && performance.now() - quietSince >= QUEUE_QUIET_MS;
    },
    QUEUE_MS,
    2000,
  );
  report['fila (F8.10) ms'] = waited === null ? 'prazo' : Math.round(waited);
  const root = tempRoot('vnbobo-f8ac-win-');
  const projectDir = join(root, 'projeto');
  const quiet = { out: (): void => {}, err: (): void => {} };
  const gen = await generateAcceptance(root, projectDir, (a) => main(a, quiet));
  report['gerar ms'] = Math.round(gen.ms.world + gen.ms.catalog + gen.ms.first + gen.ms.second);
  const loc = locateProject(
    { positionals: [], values: { dir: projectDir, out: join(root, 'site'), cache: join(root, 'cache') } },
    { env: {} },
  );
  const player = await resolvePlayerDist(vnboboPaths(), () => undefined);
  const t0 = performance.now();
  const built = await buildSite(loc.id, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    playerDist: player.dir,
    projectArg: loc.commandArg,
    log: () => undefined,
  });
  const t1 = performance.now();
  pkg = buildWindowsPackage({ siteDir: built.outDir, out: join(root, 'pacote') });
  folders.push(pkg.folder);
  report['site ms'] = Math.round(t1 - t0);
  report['pacote ms'] = Math.round(pkg.ms);
  report['zip'] = {
    MB: Number((pkg.zipBytes / 1024 / 1024).toFixed(1)),
    bytes: pkg.zipBytes,
    arquivos: pkg.files,
    partesMB: Object.fromEntries(Object.entries(pkg.parts).map(([k, v]) => [k, Number((v / 1024 / 1024).toFixed(1))])),
  };
});

afterAll(async () => {
  killOurs(folders, profiles);
  process.stderr.write(`[F8.AC pacote] ${JSON.stringify(report)}\n`);
  const out = process.env['VNBOBO_AC_REPORT_PACOTE'];
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  await cleanupWindowsRoots();
});

describe.skipIf(!CAN_RUN)('F8.AC (7) — o projeto de aceitação como pacote Windows', () => {
  afterEach(() => killOurs(folders, profiles));

  it('3 aberturas com perfil novo, sem node no PATH e rede bloqueada: ≤ 5 s; X → 0 node.exe em 5 s; o save volta', async () => {
    const busy = await cpuBusy();
    report['CPU ocupada antes (%)'] = Math.round(busy * 100);
    // o pacote leva só o site, o servidor, o Node e as licenças (a lista é conferida na F8.10); aqui, o tamanho
    expect(pkg!.zipBytes).toBeGreaterThan(0);
    const opens: number[] = [];
    const closes: (number | null)[] = [];
    const args = ['--porta', String(GAME_PORT), '--sem-caixa'];
    for (const [i, debugPort] of DEBUG_PORTS.entries()) {
      const local = join(tempRoot('vnbobo-f8ac-perfil-'), 'LocalAppData');
      profiles.push(local);
      const env = playerEnv(local, [`--remote-debugging-port=${debugPort}`, OFFLINE]);
      expect(nodeOffPath(env), 'o node do sistema precisa estar FORA do PATH do teste').toBe(true);
      const click = clickCmd(pkg!.folder, env, args);
      const { browser, page } = await gamePage(debugPort, 30_000);
      await playerUp(page);
      opens.push(Math.round(performance.now() - click.t0));
      expect(await click.exited).toBe(0);
      if (i === 0) {
        expect(await page.locator('meta[name="vnbobo-host"]').getAttribute('content')).toBe('windows');
        const outside = await page.evaluate(() =>
          fetch('https://example.com/', { mode: 'no-cors' }).then(
            () => 'ok',
            () => 'bloqueada',
          ),
        );
        expect(outside).toBe('bloqueada');
      }
      // título DESENHADO (com o "Sair" do hospedeiro) → Novo jogo → algumas falas
      await page.evaluate(() => (window as unknown as Win).__vnbobo?.tapToPlay?.());
      expect(await waitUntil(async () => (await namePoint(page, 'novo_jogo')) !== null, 15_000)).not.toBeNull();
      // o hospedeiro do pacote sabe sair: o "Sair" desenhado fica no título
      expect(await namePoint(page, 'sair'), 'o "Sair" desenhado no título do pacote').not.toBeNull();
      await clickName(page, 'novo_jogo');
      await page.waitForFunction(() => (window as unknown as Win).__vnbobo?.screen?.() === 'game', undefined, {
        timeout: 15_000,
      });
      const lines = await readLines(page, 12);
      expect(lines).toBeGreaterThanOrEqual(10);
      expect(await brokenImages(page)).toBe(0);
      if (i === 0) {
        const before = await storedKeys(page);
        await page.keyboard.press('F5');
        expect(
          await waitUntil(async () => (await storedKeys(page)).length > before.length, 10_000),
          'F5 gravou',
        ).not.toBeNull();
        report['save'] = { slide: await page.evaluate(() => (window as unknown as Win).__vnbobo?.slide() ?? '') };
      }
      // erros do jogo: nenhum; os AVISOS de espera ("imagens/fontes não ficaram prontas em 4000 ms", só com a CPU a
      // 100 % — medido no portão) são contados nas medidas, não reprovam
      const logged = await page.evaluate(() => (window as unknown as Win).__vnbobo?.errors() ?? []);
      const warns = logged.filter((e) => e.startsWith('warn:'));
      if (warns.length) report[`avisos de espera (abertura ${i + 1})`] = warns.length;
      expect(logged.filter((e) => !e.startsWith('warn:'))).toEqual([]);
      await browser.close(); // só desconecta
      const closed = await closeByX(local);
      closes.push(closed);
      expect(closed, `abertura ${i + 1}: 0 node.exe do pacote em 5 s depois do X`).not.toBeNull();
      expect(packageNodes(pkg!.folder)).toHaveLength(0);
    }
    const sorted = [...opens].sort((a, b) => a - b);
    report['abrir ms (3 perfis novos)'] = opens;
    report['abrir: mediana ms'] = sorted[1];
    report['X → 0 node.exe ms'] = closes;
    // a tolerância de máquina carregada NÃO confere o critério: o relatório diz qual limite valeu e se os 5 s foram
    // cumpridos; `VNBOBO_AC_STRICT=1` (máquina parada, fechamento da F8) exige os 5 s sempre
    const strict = process.env['VNBOBO_AC_STRICT'] === '1';
    const limit = !strict && busy >= LOADED_CPU ? OPEN_LOADED_MS : OPEN_MS;
    report['abrir: limite aplicado ms'] = limit;
    report['abrir: critério de 5 s cumprido'] = sorted[1]! <= OPEN_MS;
    if (limit !== OPEN_MS) report['abrir: ATENÇÃO'] = 'máquina carregada: critério de 5 s NÃO conferido nesta rodada';
    expect(sorted[1]!).toBeLessThanOrEqual(limit);
  });
});
