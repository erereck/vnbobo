/**
 * Roteiro da I2 (F7) — IMPORTAR DO POWERPOINT NO EDITOR, no Microsoft Edge, com o BUILD DE PRODUÇÃO do editor (os
 * ganchos pedidos aplicados na memória — `F7-I2-hooks.ts`) e a rota `dev/import-route.ts` no servidor local (pedido
 * 1: entra por `ProjectServerOptions.routes`). Projetos numa pasta TEMPORÁRIA; originais SÓ LEITURA, lidos de CÓPIAS.
 *
 * A. `.pptx` SINTÉTICO (gerador da I1): tela inicial → Arquivo › Abrir › Importar do PowerPoint… → Escolher
 *    arquivos… → Importar → projeto aberto "em migração" + Relatório da importação. Cliques CONTADOS (meta ≤ 6),
 *    `vnbobo verify` sem erro, tarefas longas na thread principal (Long Tasks).
 * B. CÓPIA do ep3 (skipIf) com "Arquivo de perfil…" (o perfil do jogo gravado numa pasta temporária, fora do
 *    repositório): cliques, tarefas longas, verificador.
 * C. CÓPIA do JANTAR (skipIf): importado pelo editor = importado pela CLI (`importGame` sobre a mesma cópia):
 *    `project.json`, seções, tabelas e assets byte a byte.
 * D. REIMPORTAÇÃO do SUB pela PASTA DO JOGO (skipIf): cópia do projeto (assets por link físico) e da pasta do jogo
 *    (num diretório do OPFS do Edge — o único handle de pasta automatizável); 1ª vez escolhe a pasta, 2ª vez = os
 *    originais lembrados (cliques e pedidos de permissão contados); o resultado = a CLI (`importGame` com os mesmos
 *    patches); nenhuma tarefa longa > 100 ms na thread principal durante a conversão (que inclui o ep2).
 * E. OUTRA PORTA (outra origem: IndexedDB e OPFS vazios): a reimportação pede a pasta de novo (pelo `<input>`) e
 *    confere nome + tamanho.
 * F. Originais intactos: SHA-256 + data de modificação de cada arquivo lido, antes = depois.
 * G. Gravar numa PASTA DO COMPUTADOR (handles do OPFS): a guarda recusa a pasta do jogo; o projeto abre da pasta.
 * H. PASTA DO JOGO escolhida + destino DENTRO dela (a `Data/`, uma subpasta nova): recusados; fora do jogo: grava.
 *
 * Uso: `node packages/editor/e2e/F7-I2-import.ts [--headed] [--only A,B,C,D,E,G,H]`. Resultado (privado):
 * `local/.cache/editor/F7-I2/import-<data>.json`.
 *
 * Dono: I2 (F7).
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { availableParallelism, cpus, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from 'playwright-core';
import { build, preview, type PreviewServer } from 'vite';
import { createImportRoute } from '../dev/import-route.ts';
import { generatePptx } from '../../importer/test/gen/pptx.ts';
import { importProject } from '../../importer/src/index.ts';
import { resolveImportProfile } from '../../cli/src/config.ts';
import { loadCatalog, type CatalogGame } from '../../cli/src/catalog.ts';
import { importGame } from '../../cli/src/commands/import.ts';
import { verifyCommand } from '../../cli/src/commands/verify.ts';
import { vnboboPaths } from '../../cli/src/paths.ts';
import { i2Config } from './F7-I2-build.ts';
import { FOREGROUND_ARGS, REPO_ROOT, launchEdge, outDirFor, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const onlyArg = args.indexOf('--only') >= 0 ? (args[args.indexOf('--only') + 1] ?? '') : 'A,B,C,D,E,G,H';
const ONLY = new Set(onlyArg.split(',').map((s) => s.trim().toUpperCase()));
const OUT = outDirFor('F7-I2');
const work = mkdtempSync(join(tmpdir(), 'vnbobo-i2-e2e-'));
const projects = join(work, 'projetos');
mkdirSync(projects, { recursive: true });
const catalogPath = join(REPO_ROOT, 'local', 'games.json');
const catalog = existsSync(catalogPath) ? loadCatalog(catalogPath) : null;

type Json = Record<string, unknown>;
const result: Json = {
  date: new Date().toISOString(),
  machine: { cpus: availableParallelism(), model: cpus()[0]?.model },
};
const checks: { ok: boolean; what: string }[] = [];
const check = (ok: boolean, what: string): void => {
  checks.push({ ok, what });
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${what}`);
};
const mb = (b: number): number => Math.round((b / 1024 / 1024) * 10) / 10;

// ---------------------------------------------------------------------------------------------
// Originais: SHA-256 + data, antes e depois (só leitura)
// ---------------------------------------------------------------------------------------------

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name));
}

function fingerprint(paths: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of paths) {
    const st = statSync(p);
    out[p] = `${createHash('sha256').update(readFileSync(p)).digest('hex')}|${st.mtimeMs}|${st.size}`;
  }
  return out;
}

const hashDir = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const f of filesUnder(dir))
    out[relative(dir, f).split('\\').join('/')] = createHash('sha256').update(readFileSync(f)).digest('hex');
  return out;
};

/** Os primeiros caminhos JSON em que `a` e `b` diferem (com os valores encurtados) — só no resultado PRIVADO. */
function jsonDiff(a: unknown, b: unknown, path = '', out: string[] = [], max = 6): string[] {
  if (out.length >= max) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    const lb = (b as unknown as unknown[]).length;
    if (Array.isArray(a) && a.length !== lb) out.push(`${path}.length: ${a.length} × ${lb}`);
    for (const k of keys) jsonDiff(a[k], b[k], `${path}/${k}`, out, max);
    return out;
  }
  const short = (x: unknown): string => (JSON.stringify(x) ?? 'undefined').slice(0, 160);
  out.push(`${path || '/'}: ${short(a)} × ${short(b)}`);
  return out;
}

/** Diferenças dos arquivos JSON que não bateram (editor × CLI). */
function explainDiffs(a: string, b: string, files: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const f of files.filter((x) => x.endsWith('.json')).slice(0, 8)) {
    try {
      out[f] = jsonDiff(JSON.parse(readFileSync(join(a, f), 'utf8')), JSON.parse(readFileSync(join(b, f), 'utf8')));
    } catch (e) {
      out[f] = [`não comparado: ${(e as Error).message}`];
    }
  }
  return out;
}

/** Compara dois projetos: textos do projeto (project.json, seções, tabelas) byte a byte e os assets citados. */
function compareProjects(a: string, b: string): { equal: number; differ: string[]; onlyA: string[]; onlyB: string[] } {
  const ha = hashDir(a);
  const hb = hashDir(b);
  const keep = (k: string): boolean => k === 'project.json' || k.startsWith('chapters/') || k.startsWith('data/');
  const project = JSON.parse(readFileSync(join(b, 'project.json'), 'utf8')) as {
    assets: Record<string, { file: string }>;
  };
  const cited = new Set(Object.values(project.assets).map((x) => x.file));
  const keys = new Set([...Object.keys(ha), ...Object.keys(hb)].filter((k) => keep(k) || cited.has(k)));
  const differ: string[] = [];
  const onlyA: string[] = [];
  const onlyB: string[] = [];
  let equal = 0;
  for (const k of keys) {
    if (!(k in ha)) onlyB.push(k);
    else if (!(k in hb)) onlyA.push(k);
    else if (ha[k] !== hb[k]) differ.push(k);
    else equal++;
  }
  return { equal, differ, onlyA, onlyB };
}

// ---------------------------------------------------------------------------------------------
// Servidor e Edge
// ---------------------------------------------------------------------------------------------

const buildDir = join(work, 'build');
const serverOptions = { roots: { local: projects }, routes: [createImportRoute()] };
const config = i2Config(buildDir, serverOptions);

async function startPreview(): Promise<{ server: PreviewServer; base: string }> {
  const server = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
  const addr = server.httpServer.address();
  const port = addr && typeof addr === 'object' ? addr.port : 0;
  return { server, base: `http://localhost:${port}/` };
}

interface Opened {
  ctx: BrowserContext;
  page: Page;
  problems: string[];
}

/** Página nova (contexto novo = armazenamento novo). `pickers: false` = sem `showDirectoryPicker` (usa os `<input>`). */
async function openPage(browser: Browser, base: string, pickers: boolean, ctx?: BrowserContext): Promise<Opened> {
  const context = ctx ?? (await browser.newContext({ viewport: { width: 1366, height: 768 } }));
  const page = await context.newPage();
  await page.addInitScript((p: boolean) => {
    const w = window as unknown as Record<string, unknown>;
    if (!p)
      for (const k of ['showDirectoryPicker', 'showOpenFilePicker'])
        Object.defineProperty(w, k, { value: undefined, configurable: true, writable: true });
    w['__lt'] = [] as [number, number][];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) (w['__lt'] as [number, number][]).push([e.startTime, e.duration]);
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // sem Long Tasks
    }
    // quadros longos (LoAF) com a atribuição dos scripts: o QUE ocupou a thread principal (diagnóstico)
    w['__loaf'] = [] as unknown[];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as {
          startTime: number;
          duration: number;
          blockingDuration?: number;
          scripts?: { invoker?: string; sourceFunctionName?: string; sourceURL?: string; duration: number }[];
        }[])
          if (e.duration > 100)
            (w['__loaf'] as unknown[]).push({
              start: Math.round(e.startTime),
              ms: Math.round(e.duration),
              blocking: Math.round(e.blockingDuration ?? 0),
              scripts: (e.scripts ?? [])
                .filter((s) => s.duration > 10)
                .map((s) => `${s.invoker ?? '?'} ${s.sourceFunctionName ?? ''} ${Math.round(s.duration)} ms`),
            });
      }).observe({ type: 'long-animation-frame', buffered: true });
    } catch {
      // sem LoAF
    }
  }, pickers);
  const problems = watchProblems(page);
  await page.goto(base);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  return { ctx: context, page, problems };
}

const importState = (page: Page): Promise<Json> =>
  page.evaluate(() => {
    const s = (window as unknown as { __vnboboImport: { state(): Record<string, unknown> } }).__vnboboImport.state();
    const o = s['outcome'] as Record<string, unknown> | null;
    const r = o?.['report'] as
      { warnings: unknown[]; chapters: { slides: number }[]; patches?: { status: string }[] } | undefined;
    return {
      phase: s['phase'],
      message: s['message'],
      refusal: s['refusal'],
      needOriginals: s['needOriginals'],
      permissions: s['permissions'],
      outcome: o && {
        projectId: o['projectId'],
        mode: o['mode'],
        ms: o['ms'],
        workerMs: o['workerMs'],
        host: o['host'],
        finish: o['finish'],
        permissions: o['permissions'],
        warnings: r?.warnings.length,
        slides: r?.chapters.reduce((n, c) => n + c.slides, 0),
        patches: r?.patches?.reduce<Record<string, number>>((m, p) => ((m[p.status] = (m[p.status] ?? 0) + 1), m), {}),
      },
    };
  });

const docId = (page: Page): Promise<string | null> =>
  page.evaluate(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } | null } } } }
      ).__vnboboEditor.store.getState().doc?.project.id ?? null,
  );

/** Clique contado. */
function counter() {
  let n = 0;
  return {
    get n() {
      return n;
    },
    async click(l: Locator): Promise<void> {
      n++;
      await l.click();
    },
  };
}

/** Espera a conversão acabar e o projeto abrir; devolve o estado, as tarefas longas da conversão e os tempos. */
async function runAndWait(page: Page, start: () => Promise<void>, expectId: string) {
  // as mudanças de FASE no instante exato (pelo store da importação, na página): começo e fim da conversão
  const t0 = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & {
      __vnboboImport: { onPhase(fn: (p: string, at: number) => void): () => void };
    };
    (w['__i2unsub'] as (() => void) | undefined)?.();
    const marks: [string, number][] = [];
    w['__i2phases'] = marks;
    w['__i2unsub'] = w.__vnboboImport.onPhase((p, at) => marks.push([p, at]));
    return performance.now();
  });
  await start();
  await page.waitForFunction(
    () =>
      ['finishing', 'closed', 'failed', 'cancelled', 'choose'].includes(
        String((window as unknown as { __vnboboImport: { state(): { phase: string } } }).__vnboboImport.state().phase),
      ),
    null,
    { timeout: 900_000, polling: 100 },
  );
  // `choose` logo depois do clique = recusa/erro mostrado na janela; espera sair do `running`
  await page.waitForFunction(
    () => {
      const p = (window as unknown as { __vnboboImport: { state(): { phase: string } } }).__vnboboImport.state().phase;
      return p !== 'running' && p !== 'preparing';
    },
    null,
    { timeout: 900_000, polling: 100 },
  );
  const t1 = await page.evaluate(() => performance.now());
  await page.waitForFunction(
    () =>
      ['closed', 'failed', 'cancelled', 'choose'].includes(
        String((window as unknown as { __vnboboImport: { state(): { phase: string } } }).__vnboboImport.state().phase),
      ),
    null,
    { timeout: 900_000, polling: 100 },
  );
  const st = await importState(page);
  if (st['phase'] === 'closed') {
    await page
      .waitForFunction(
        (id) => {
          const s = (
            window as unknown as {
              __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } | null } } };
            }
          ).__vnboboEditor.store.getState();
          return s.doc?.project.id === id;
        },
        expectId,
        { timeout: 300_000 },
      )
      .catch(async (e: unknown) => {
        const why = await page.evaluate(() => {
          const s = (
            window as unknown as {
              __vnboboEditor: {
                store: { getState(): { doc: { project: { id: string } } | null; messages: { text: string }[] } };
              };
            }
          ).__vnboboEditor.store.getState();
          return { doc: s.doc?.project.id ?? null, messages: s.messages.slice(-5).map((m) => m.text) };
        });
        throw new Error(
          `o projeto ${expectId} não abriu: ${JSON.stringify({ ...why, import: st })} (${(e as Error).message})`,
        );
      });
    await page.getByTestId('editor-shell').waitFor({ timeout: 300_000 });
  }
  const t2 = await page.evaluate(() => performance.now());
  // conversão = do `running` à fase seguinte (`finishing`…); antes dela, o clique (fechar o Arquivo, abrir a janela) e
  // achar os originais (`preparing`); depois, gravar a troca e ABRIR o projeto
  const phases = (await page.evaluate(
    () => (window as unknown as { __i2phases?: [string, number][] }).__i2phases ?? [],
  )) as [string, number][];
  const iRun = phases.findIndex(([p]) => p === 'running');
  const tr = iRun >= 0 ? (phases[iRun] as [string, number])[1] : t0;
  const after = iRun >= 0 ? phases.slice(iRun + 1).find(([p]) => p !== 'running') : undefined;
  const te = after ? after[1] : t1;
  const between = (a: number, b: number): Promise<number[]> =>
    page.evaluate(
      ([x, y]) =>
        ((window as unknown as { __lt: [number, number][] }).__lt ?? [])
          .filter(([s]) => s >= x && s < y)
          .map(([, d]) => Math.round(d)),
      [a, b] as const,
    );
  const ltClick = await between(t0, tr);
  const lt = await between(tr, te);
  const ltAfter = await between(te, t2 + 1);
  // cada quadro longo com o instante desde o começo da conversão e o que faltava para o fim dela (no fim = a mensagem
  // `done` do Worker, que traz o relatório inteiro)
  const loaf = (
    (await page.evaluate(
      ([x, y]) =>
        ((window as unknown as { __loaf?: { start: number }[] }).__loaf ?? []).filter(
          (e) => e.start >= x && e.start < y,
        ),
      [tr, te] as const,
    )) as { start: number }[]
  ).map((e) => ({ ...e, fromRunMs: Math.round(e.start - tr), toEndMs: Math.round(te - e.start) }));
  const sum = (xs: number[]) => ({
    count: xs.length,
    max: xs.length ? Math.max(...xs) : 0,
    over100: xs.filter((d) => d > 100).length,
  });
  return {
    state: st,
    /** Do clique ao fim da conversão; só a conversão (`running`); do clique ao projeto aberto. */
    convertMs: Math.round(te - t0),
    runningMs: Math.round(te - tr),
    totalMs: Math.round(t2 - t0),
    phases: phases.map(([p, at]) => [p, Math.round(at - t0)]),
    longTasks: sum(lt),
    /** Quadros longos (LoAF) na conversão, com os scripts — o que segurou a thread principal. */
    longFrames: loaf,
    longTasksOpening: sum(ltAfter),
    /** Do clique ao começo da conversão (interface: fechar o Arquivo, abrir a janela; achar os originais). */
    longTasksClick: sum(ltClick),
    preparingMs: Math.round(tr - t0),
  };
}

/** `vnbobo verify` (o mesmo do comando, JSON) sobre um projeto da pasta temporária. */
async function verifyCli(id: string, root: string): Promise<{ ok: boolean; errors: number; warnings: number }> {
  const out: string[] = [];
  const code = await verifyCommand(id, { out: (l: string) => out.push(l), err: (l: string) => out.push(l) } as never, {
    paths: { ...vnboboPaths(REPO_ROOT), projects: root },
    json: true,
  });
  const j = JSON.parse(out.join('\n')) as {
    ok: boolean;
    summary?: { errors?: number; warnings?: number };
    issues?: { severity: string }[];
  };
  const issues = j.issues ?? [];
  return {
    ok: code === 0 && j.ok,
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warn' || i.severity === 'warning').length,
  };
}

/** Projeto de verdade copiado para a pasta temporária: JSON copiados, assets por LINK FÍSICO (sem copiar mídia). */
function copyProject(id: string, to: string): void {
  const src = join(REPO_ROOT, 'local', 'projects', id);
  for (const f of filesUnder(src)) {
    const rel = relative(src, f);
    const dst = join(to, rel);
    mkdirSync(dirname(dst), { recursive: true });
    if (rel.startsWith(`assets`)) linkSync(f, dst);
    else copyFileSync(f, dst);
  }
}

// ---------------------------------------------------------------------------------------------
// Roteiros
// ---------------------------------------------------------------------------------------------

async function importFiles(
  o: Opened,
  files: string[],
  fill: { title: string; chapters?: { title: string; code: string }[]; profileFile?: string },
  expectId: string,
) {
  const { page } = o;
  const c = counter();
  await c.click(page.getByTestId('backstage-import'));
  const chooser = page.waitForEvent('filechooser');
  await c.click(page.getByTestId('import-pick-files'));
  await (await chooser).setFiles(files);
  await page.getByTestId('import-title').fill(fill.title);
  for (const [i, ch] of (fill.chapters ?? []).entries()) {
    const row = page.getByTestId(`import-chapter-${i}`);
    await row.getByLabel('Título do capítulo').fill(ch.title);
    await row.getByLabel('Código do capítulo').fill(ch.code);
  }
  if (fill.profileFile) {
    const pc = page.waitForEvent('filechooser');
    await c.click(page.getByTestId('import-profile').getByText('Arquivo de perfil…'));
    await (await pc).setFiles(fill.profileFile);
    await page.getByText('Arquivo de perfil: ').waitFor();
  }
  const r = await runAndWait(page, () => c.click(page.getByTestId('import-start')), expectId);
  const report = await page.getByTestId('import-report').isVisible();
  return { clicks: c.n, reportPanel: report, ...r };
}

/**
 * G. Gravar numa PASTA DO COMPUTADOR (handle — aqui diretórios do OPFS do Edge, o único handle automatizável): com os
 * seletores do navegador, "Escolher arquivos…" (o `.pptx` sintético, num handle) → "Onde salvar: Numa pasta do
 * computador…" → a pasta DO JOGO é recusada pela guarda (contém o original) → outra pasta → Importar → o projeto abre
 * da pasta, sem pasta temporária sobrando.
 */
async function scenarioG(browser: Browser, base: string): Promise<void> {
  const gen = generatePptx({ slides: 20, seed: 33, audioEvery: 5, audioBytes: 8 * 1024 });
  const file = join(work, 'g', 'Jogo da Pasta.pptx');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, gen.bytes);
  const o = await openPage(browser, base, true);
  const { page } = o;
  try {
    await page.evaluate(() => {
      const i = document.createElement('input');
      i.type = 'file';
      i.id = 'i2-g-src';
      i.style.display = 'none';
      document.body.appendChild(i);
    });
    await page.setInputFiles('#i2-g-src', file);
    await page.evaluate(async () => {
      const input = document.getElementById('i2-g-src') as HTMLInputElement;
      const f = (input.files as FileList)[0] as File;
      input.remove();
      const root = await navigator.storage.getDirectory();
      for (const n of ['g-jogo', 'g-destino']) await root.removeEntry(n, { recursive: true }).catch(() => undefined);
      const jogo = await root.getDirectoryHandle('g-jogo', { create: true });
      await root.getDirectoryHandle('g-destino', { create: true });
      const fh = await jogo.getFileHandle(f.name, { create: true });
      const w = await fh.createWritable();
      await w.write(f);
      await w.close();
      const g = window as unknown as Record<string, unknown>;
      g['__gTarget'] = 'g-jogo';
      // os seletores do navegador (o nativo não é automatizável): arquivos = o handle do original; pasta de destino =
      // a que o roteiro escolher (primeiro a do jogo, que a guarda recusa)
      g['showOpenFilePicker'] = async () => [await jogo.getFileHandle(f.name)];
      g['showDirectoryPicker'] = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(String(g['__gTarget']));
    });
    const c = counter();
    await c.click(page.getByTestId('backstage-import'));
    await c.click(page.getByTestId('import-pick-files'));
    await page.getByTestId('import-title').waitFor();
    await c.click(page.getByText('Numa pasta do computador…'));
    await page.getByText('Na pasta g-jogo').waitFor();
    await c.click(page.getByTestId('import-start'));
    const refusal = await page.getByTestId('import-refusal').textContent({ timeout: 60_000 });
    check(
      /contém o jogo|apresentação do PowerPoint/.test(refusal ?? ''),
      'G: a pasta do jogo é recusada como destino (guarda dos originais)',
    );
    await page.evaluate(() => ((window as unknown as Record<string, unknown>)['__gTarget'] = 'g-destino'));
    // escolher outra pasta: o rádio já marcado não muda — volta à pasta de projetos e escolhe de novo
    await c.click(page.getByText('Na pasta de projetos do VNbobo'));
    await c.click(page.getByText('Numa pasta do computador…'));
    await page.getByText('Na pasta g-destino').waitFor();
    const r = await runAndWait(page, () => c.click(page.getByTestId('import-start')), 'jogo-da-pasta');
    const inPage = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const names = async (d: FileSystemDirectoryHandle): Promise<string[]> => {
        const out: string[] = [];
        for await (const k of (d as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(k);
        return out.sort();
      };
      const dest = await root.getDirectoryHandle('g-destino');
      const jogo = await root.getDirectoryHandle('g-jogo');
      const proj = await dest.getDirectoryHandle('jogo-da-pasta').catch(() => null);
      const editor = proj ? JSON.parse(await (await (await proj.getFileHandle('editor.json')).getFile()).text()) : null;
      return { dest: await names(dest), jogo: await names(jogo), project: proj ? await names(proj) : [], editor };
    });
    result['G'] = { ...r, clicks: c.n, opfs: inPage, problems: o.problems };
    check(r.state['phase'] === 'closed', 'G: importado numa pasta do computador e aberto dela');
    check(
      inPage.dest.length === 1 && inPage.dest[0] === 'jogo-da-pasta',
      `G: a pasta de destino só tem o projeto (sem pasta temporária): ${inPage.dest.join(', ')}`,
    );
    check(
      inPage.project.includes('project.json') && inPage.editor?.state === 'migrating',
      'G: projeto "em migração" na pasta',
    );
    check(inPage.jogo.length === 1, `G: a pasta do jogo não recebeu nada (${inPage.jogo.join(', ')})`);
    check(o.problems.length === 0, `G: 0 erros de console/HTTP (${o.problems.length})`);
  } finally {
    await o.ctx.close();
  }
}

/**
 * H. PASTA DO JOGO escolhida (handle) e destino DENTRO dela (handles do OPFS): a `Data/` do jogo e uma subpasta nova
 * da pasta do jogo são recusadas pela guarda (nada gravado nelas); uma pasta FORA do jogo recebe o projeto.
 */
async function scenarioH(browser: Browser, base: string): Promise<void> {
  const gen = generatePptx({ slides: 12, seed: 44, audioEvery: 4, audioBytes: 4 * 1024 });
  const file = join(work, 'h', 'Jogo H.pptx');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, gen.bytes);
  const o = await openPage(browser, base, true);
  const { page } = o;
  try {
    await page.evaluate(() => {
      const i = document.createElement('input');
      i.type = 'file';
      i.id = 'i2-h-src';
      i.style.display = 'none';
      document.body.appendChild(i);
    });
    await page.setInputFiles('#i2-h-src', file);
    await page.evaluate(async () => {
      const input = document.getElementById('i2-h-src') as HTMLInputElement;
      const f = (input.files as FileList)[0] as File;
      input.remove();
      const root = await navigator.storage.getDirectory();
      for (const n of ['h-jogo', 'h-destino']) await root.removeEntry(n, { recursive: true }).catch(() => undefined);
      const jogo = await root.getDirectoryHandle('h-jogo', { create: true });
      const put = async (d: FileSystemDirectoryHandle, name: string, data: Blob): Promise<void> => {
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        await w.write(data);
        await w.close();
      };
      await put(jogo, f.name, f);
      const data = await jogo.getDirectoryHandle('Data', { create: true });
      await put(data, 'fundo.png', new Blob([new Uint8Array([137, 80, 78, 71])]));
      await put(data, 'musica.mp3', new Blob([new Uint8Array([73, 68, 51])]));
      await jogo.getDirectoryHandle('saida-vnbobo', { create: true });
      await root.getDirectoryHandle('h-destino', { create: true });
      const g = window as unknown as Record<string, unknown>;
      g['__hTarget'] = 'h-jogo/Data';
      // pasta do jogo = h-jogo (só leitura); pasta de destino = a que o roteiro escolher (caminho no OPFS)
      g['showDirectoryPicker'] = async (opts?: { id?: string }) => {
        const r = await navigator.storage.getDirectory();
        if (opts?.id === 'novelo-jogo') return r.getDirectoryHandle('h-jogo');
        let d = r;
        for (const p of String(g['__hTarget']).split('/')) d = await d.getDirectoryHandle(p);
        return d;
      };
    });
    const c = counter();
    await c.click(page.getByTestId('backstage-import'));
    await c.click(page.getByTestId('import-pick-folder'));
    await page.getByTestId('import-title').waitFor();
    const refusals: string[] = [];
    for (const [target, label] of [
      ['h-jogo/Data', 'Data'],
      ['h-jogo/saida-vnbobo', 'saida-vnbobo'],
    ] as const) {
      await page.evaluate((t) => ((window as unknown as Record<string, unknown>)['__hTarget'] = t), target);
      // o rádio já marcado não muda: volta à pasta de projetos e escolhe de novo
      if (refusals.length) await c.click(page.getByText('Na pasta de projetos do VNbobo'));
      await c.click(page.getByText('Numa pasta do computador…'));
      await page.getByText(`Na pasta ${label}`, { exact: true }).waitFor();
      // a recusa DESTA tentativa (o estado da janela depois dela, não o texto da anterior)
      const rr = await runAndWait(page, () => c.click(page.getByTestId('import-start')), 'h-jogo');
      const refusal = rr.state['refusal'] as { message?: string } | null;
      refusals.push(`${String(rr.state['phase'])}: ${refusal?.message ?? ''}`);
    }
    check(
      /^choose: .*dentro da pasta do jogo/.test(refusals[0] ?? ''),
      `H: a Data/ do jogo é recusada como destino (${refusals[0]})`,
    );
    check(
      /^choose: .*dentro da pasta do jogo/.test(refusals[1] ?? ''),
      `H: uma subpasta nova da pasta do jogo é recusada (${refusals[1]})`,
    );
    await page.evaluate(() => ((window as unknown as Record<string, unknown>)['__hTarget'] = 'h-destino'));
    await c.click(page.getByText('Na pasta de projetos do VNbobo'));
    await c.click(page.getByText('Numa pasta do computador…'));
    await page.getByText('Na pasta h-destino', { exact: true }).waitFor();
    const r = await runAndWait(page, () => c.click(page.getByTestId('import-start')), 'h-jogo');
    const inPage = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const names = async (d: FileSystemDirectoryHandle): Promise<string[]> => {
        const out: string[] = [];
        for await (const k of (d as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(k);
        return out.sort();
      };
      const jogo = await root.getDirectoryHandle('h-jogo');
      return {
        jogo: await names(jogo),
        data: await names(await jogo.getDirectoryHandle('Data')),
        saida: await names(await jogo.getDirectoryHandle('saida-vnbobo')),
        dest: await names(await root.getDirectoryHandle('h-destino')),
      };
    });
    result['H'] = { refusals, phase: r.state['phase'], opfs: inPage, clicks: c.n, problems: o.problems };
    check(
      inPage.data.join(',') === 'fundo.png,musica.mp3' && inPage.saida.length === 0,
      `H: nada gravado dentro da pasta do jogo (Data: ${inPage.data.join(', ')}; saida-vnbobo: ${inPage.saida.join(', ')})`,
    );
    check(
      r.state['phase'] === 'closed' && inPage.dest.join(',') === 'h-jogo',
      `H: a pasta fora do jogo recebe o projeto (${inPage.dest.join(', ')})`,
    );
    check(o.problems.length === 0, `H: 0 erros de console/HTTP (${o.problems.length})`);
  } finally {
    await o.ctx.close();
  }
}

async function scenarioA(browser: Browser, base: string): Promise<void> {
  const gen = generatePptx({
    slides: 60,
    seed: 12,
    audioEvery: 6,
    audioBytes: 32 * 1024,
    imageSize: { w: 320, h: 240 },
  });
  const dir = join(work, 'sintetico');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'Jogo Sintetico.pptx');
  writeFileSync(file, gen.bytes);
  const o = await openPage(browser, base, false);
  try {
    const r = await importFiles(o, [file], { title: 'Jogo Sintético' }, 'jogo-sintetico');
    const v = await verifyCli('jogo-sintetico', projects);
    const editorJson = JSON.parse(readFileSync(join(projects, 'jogo-sintetico', 'editor.json'), 'utf8')) as Json;
    result['A'] = { ...r, verify: v, problems: o.problems, sizeMB: mb(gen.bytes.length) };
    check(r.state['phase'] === 'closed', 'A: importado e aberto');
    check(r.clicks <= 6, `A: ${r.clicks} cliques do Arquivo › Abrir até o projeto aberto (meta ≤ 6)`);
    check(editorJson['state'] === 'migrating', 'A: projeto "em migração" (editor.json)');
    check(r.reportPanel, 'A: Relatório da importação aberto');
    check(v.ok && v.errors === 0, `A: vnbobo verify sem erro (${v.errors} erros, ${v.warnings} avisos)`);
    check(
      r.longTasks.over100 === 0,
      `A: tarefas longas > 100 ms na conversão: ${r.longTasks.over100} (máx ${r.longTasks.max} ms)`,
    );
    check(o.problems.length === 0, `A: 0 erros de console/HTTP (${o.problems.length})`);
  } finally {
    await o.ctx.close();
  }
}

async function scenarioB(browser: Browser, base: string, game: CatalogGame, originals: string[]): Promise<void> {
  const ep3 = game.sources.find((s) => s.chapter === 'ep3');
  if (!ep3) return;
  const dir = join(work, 'ep3');
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, basename(ep3.file));
  copyFileSync(ep3.file, copy);
  originals.push(ep3.file);
  // o perfil do jogo como o catálogo o resolve (embutido ou `local/profiles`), gravado FORA do repositório
  const { profile } = resolveImportProfile(game.profile, dirname(catalogPath));
  const profileFile = join(work, 'perfil-sub.json');
  writeFileSync(profileFile, JSON.stringify(profile));
  const o = await openPage(browser, base, false);
  try {
    const r = await importFiles(o, [copy], { title: 'Episódio três', profileFile }, 'episodio-tres');
    const v = await verifyCli('episodio-tres', projects);
    const profileSaved = existsSync(join(projects, 'episodio-tres', 'import', 'profile.json'));
    result['B'] = { ...r, verify: v, problems: o.problems, profileSaved };
    check(r.state['phase'] === 'closed', 'B: cópia do ep3 importada (Arquivo de perfil…)');
    check(profileSaved, 'B: o perfil escolhido ficou em import/profile.json (para Reimportar)');
    check(r.clicks <= 6, `B: ${r.clicks} cliques (meta ≤ 6)`);
    check(
      r.longTasks.over100 === 0,
      `B: tarefas longas > 100 ms na conversão: ${r.longTasks.over100} (máx ${r.longTasks.max} ms)`,
    );
    check(v.errors === 0, `B: verificador sem erro (${v.errors} erros, ${v.warnings} avisos)`);
  } finally {
    await o.ctx.close();
  }
  // a MESMA cópia pelo importador do Node (o da CLI), com as mesmas escolhas da janela (capítulo e título padrão)
  const cliDir = join(work, 'cli-ep3', 'episodio-tres');
  const tn = performance.now();
  await importProject({
    projectId: 'episodio-tres',
    title: 'Episódio três',
    sources: [{ chapter: 'cap1', title: 'Capítulo 1', file: copy }],
    profile,
    outDir: cliDir,
    write: true,
  });
  const nodeMs = Math.round(performance.now() - tn);
  const cmp = compareProjects(join(projects, 'episodio-tres'), cliDir);
  const vbaOf = (d: string): number =>
    existsSync(join(d, 'import', 'vba')) ? filesUnder(join(d, 'import', 'vba')).length : 0;
  const vba = { editor: vbaOf(join(projects, 'episodio-tres')), node: vbaOf(cliDir) };
  Object.assign(result['B'] as Json, {
    nodeMs,
    vba,
    compare: { ...cmp, differ: cmp.differ.slice(0, 20) },
    ...(cmp.differ.length ? { why: explainDiffs(join(projects, 'episodio-tres'), cliDir, cmp.differ) } : {}),
  });
  check(
    cmp.differ.length === 0 && cmp.onlyA.length === 0 && cmp.onlyB.length === 0,
    `B: editor = importador do Node (${cmp.equal} arquivos iguais; ${cmp.differ.length} diferentes)`,
  );
  check(
    vba.editor > 0 && vba.editor === vba.node,
    `B: VBA de referência lido no Worker (${vba.editor} módulos; Node ${vba.node})`,
  );
}

async function scenarioC(browser: Browser, base: string, game: CatalogGame, originals: string[]): Promise<void> {
  const src = game.sources[0];
  if (!src || game.sources.length !== 1) return;
  const dir = join(work, 'jantar');
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, basename(src.file));
  copyFileSync(src.file, copy);
  originals.push(src.file);
  const o = await openPage(browser, base, false);
  let r;
  try {
    r = await importFiles(
      o,
      [copy],
      { title: game.title, chapters: [{ title: src.title ?? 'Capítulo 1', code: src.chapter }] },
      'jantar',
    );
  } finally {
    await o.ctx.close();
  }
  // a MESMA cópia pela CLI (`importGame` com um catálogo temporário apontando para ela; sem patches)
  const cliRoot = join(work, 'cli');
  mkdirSync(cliRoot, { recursive: true });
  const cat = join(work, 'catalogo-jantar.json');
  writeFileSync(cat, JSON.stringify({ jantar: { ...game, sources: [{ ...src, file: copy }] } }));
  const tc = performance.now();
  await importGame('jantar', { paths: { ...vnboboPaths(REPO_ROOT), catalog: cat, projects: cliRoot } });
  const cliMs = Math.round(performance.now() - tc);
  const cmp = compareProjects(join(projects, 'jantar'), join(cliRoot, 'jantar'));
  result['C'] = {
    ...r,
    problems: o.problems,
    cliMs,
    compare: { ...cmp, differ: cmp.differ.slice(0, 20) },
    ...(cmp.differ.length ? { why: explainDiffs(join(projects, 'jantar'), join(cliRoot, 'jantar'), cmp.differ) } : {}),
  };
  check(r?.state['phase'] === 'closed', 'C: cópia do JANTAR importada');
  check(
    cmp.differ.length === 0 && cmp.onlyA.length === 0 && cmp.onlyB.length === 0,
    `C: editor = CLI (${cmp.equal} arquivos iguais; ${cmp.differ.length} diferentes)`,
  );
  check((r?.clicks ?? 99) <= 6, `C: ${r?.clicks} cliques (meta ≤ 6)`);
  check(
    (r?.longTasks.over100 ?? 1) === 0,
    `C: tarefas longas > 100 ms na conversão: ${r?.longTasks.over100} (máx ${r?.longTasks.max} ms)`,
  );
}

/** Copia a pasta do jogo (cópia em disco) para um diretório do OPFS da origem da página e devolve o tempo. */
async function loadOpfs(page: Page, gameCopy: string): Promise<number> {
  await page.evaluate(() => {
    const i = document.createElement('input');
    i.type = 'file';
    i.id = 'i2-opfs-src';
    i.setAttribute('webkitdirectory', '');
    i.style.display = 'none';
    document.body.appendChild(i);
  });
  await page.setInputFiles('#i2-opfs-src', gameCopy);
  return page.evaluate(async () => {
    const t0 = performance.now();
    const input = document.getElementById('i2-opfs-src') as HTMLInputElement;
    const root = await navigator.storage.getDirectory();
    await root.removeEntry('jogo-sub', { recursive: true }).catch(() => undefined);
    const dir = await root.getDirectoryHandle('jogo-sub', { create: true });
    for (const f of [...(input.files ?? [])]) {
      const parts = f.webkitRelativePath.split('/').slice(1);
      let d = dir;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const fh = await d.getFileHandle(parts.at(-1) as string, { create: true });
      const w = await fh.createWritable();
      await w.write(f);
      await w.close();
    }
    input.remove();
    // o seletor de pasta devolve a pasta do OPFS (o seletor nativo não é automatizável)
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker =
      async () => (await navigator.storage.getDirectory()).getDirectoryHandle('jogo-sub');
    return Math.round(performance.now() - t0);
  });
}

async function openProject(page: Page, id: string): Promise<number> {
  const t0 = performance.now();
  await page.getByTestId(`project-local-${id}`).getByRole('button', { name: 'Abrir', exact: true }).click();
  await page.waitForFunction(
    (pid) =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } | null } } } }
      ).__vnboboEditor.store.getState().doc?.project.id === pid,
    id,
    { timeout: 300_000 },
  );
  await page.getByTestId('editor-shell').waitFor({ timeout: 300_000 });
  return Math.round(performance.now() - t0);
}

async function scenarioDE(browser: Browser, base: string, game: CatalogGame, originals: string[]): Promise<void> {
  if (!game.dataDir) return;
  const gameDir = dirname(game.dataDir);
  originals.push(...filesUnder(gameDir));
  const gameCopy = join(work, 'jogo-sub');
  const tc = performance.now();
  cpSync(gameDir, gameCopy, { recursive: true });
  const copyMs = Math.round(performance.now() - tc);
  const pid = 'subteste';
  copyProject(pid, join(projects, pid));
  const before = hashDir(join(projects, pid));
  const D: Json = { copyMs };
  result['D'] = D;
  // origem A, com "seletor de pasta" (o OPFS)
  const o = await openPage(browser, base, false);
  try {
    D['opfsMs'] = await loadOpfs(o.page, gameCopy);
    D['openMs'] = await openProject(o.page, pid);
    // 1ª reimportação nesta origem: o editor não lembra a pasta → pede
    const c1 = counter();
    await c1.click(o.page.getByTestId('file-tab'));
    await c1.click(o.page.getByTestId('backstage-reimport'));
    await o.page.getByTestId('import-pick-folder').waitFor({ timeout: 120_000 });
    const asked = await importState(o.page);
    await c1.click(o.page.getByTestId('import-pick-folder'));
    await o.page.getByTestId('import-chapters').waitFor({ timeout: 120_000 });
    const r1 = await runAndWait(o.page, () => c1.click(o.page.getByTestId('import-start')), pid);
    D['first'] = { clicks: c1.n, needOriginals: asked['needOriginals'], ...r1 };
    check(r1.state['phase'] === 'closed', 'D: SUB reimportado pela pasta do jogo (1ª vez: escolher a pasta)');
    check(c1.n <= 6, `D: 1ª reimportação em ${c1.n} cliques (Arquivo, Reimportar, Escolher a pasta, Reimportar)`);
    check(
      r1.longTasks.over100 === 0,
      `D/(f): tarefas longas > 100 ms na conversão do SUB (com o ep2): ${r1.longTasks.over100} (máx ${r1.longTasks.max} ms)`,
    );
    const after1 = hashDir(join(projects, pid));
    check(after1['editor.json'] === before['editor.json'], 'D: editor.json mantido');
    check(
      Object.keys(before)
        .filter((k) => k.startsWith('patches/'))
        .every((k) => after1[k] === before[k]),
      'D: patches/ mantidos',
    );
    // 2ª reimportação na MESMA sessão: os originais lembrados, pelo Arquivo (2 cliques: Arquivo + Reimportar)
    const c2 = counter();
    await c2.click(o.page.getByTestId('file-tab'));
    const r2 = await runAndWait(o.page, () => c2.click(o.page.getByTestId('backstage-reimport')), pid);
    D['second'] = { clicks: c2.n, ...r2 };
    check(r2.state['phase'] === 'closed', 'D: 2ª reimportação com a pasta lembrada');
    check(
      r2.longTasks.over100 === 0,
      `D/(f): 2ª reimportação — tarefas longas > 100 ms na conversão: ${r2.longTasks.over100} (máx ${r2.longTasks.max} ms; no clique, fechando o Arquivo: máx ${r2.longTasksClick.max} ms)`,
    );
    check(c2.n === 2, `D: Reimportar pelo Arquivo = ${c2.n} cliques (Arquivo + Reimportar)`);
    // 3ª: pelo botão do Relatório da importação (aberto desde a reimportação) — 1 clique
    const c3 = counter();
    await o.page.getByTestId('import-report-reimport').waitFor({ timeout: 60_000 });
    const r3 = await runAndWait(o.page, () => c3.click(o.page.getByTestId('import-report-reimport')), pid);
    D['third'] = { clicks: c3.n, ...r3 };
    const perms = (r3.state['outcome'] as Json | null)?.['permissions'];
    check(
      r3.state['phase'] === 'closed' && c3.n === 1,
      `D: Reimportar pelo Relatório = ${c3.n} clique, ${perms} pedidos de permissão (OPFS: já concedida; pasta de verdade: 1 por sessão)`,
    );
    check(
      r3.longTasks.over100 === 0,
      `D/(f): 3ª reimportação — tarefas longas > 100 ms na conversão: ${r3.longTasks.over100} (máx ${r3.longTasks.max} ms)`,
    );
    D['problems'] = o.problems;
  } finally {
    await o.ctx.close();
  }
  // a MESMA reimportação pela CLI (cópia do jogo, os mesmos patches) = o projeto do editor
  const cliRoot = join(work, 'cli-sub');
  mkdirSync(join(cliRoot, pid), { recursive: true });
  cpSync(join(REPO_ROOT, 'local', 'projects', pid, 'patches'), join(cliRoot, pid, 'patches'), { recursive: true });
  const cat = join(work, 'catalogo-sub.json');
  const rel = (p: string): string => join(gameCopy, relative(gameDir, p));
  // o perfil do jogo: desde o G16 (W13) é um ARQUIVO relativo ao catálogo de verdade (`local/profiles/…`) — no
  // catálogo temporário vai ABSOLUTO (W15; antes o roteiro parava aqui: "não é embutido nem arquivo existente")
  const profileAt = resolve(dirname(catalogPath), game.profile);
  writeFileSync(
    cat,
    JSON.stringify({
      [pid]: {
        ...game,
        ...(existsSync(profileAt) ? { profile: profileAt } : {}),
        dataDir: rel(game.dataDir),
        sources: game.sources.map((s) => ({ ...s, file: rel(s.file) })),
      },
    }),
  );
  const tcli = performance.now();
  await importGame(pid, { paths: { ...vnboboPaths(REPO_ROOT), catalog: cat, projects: cliRoot } });
  D['cliMs'] = Math.round(performance.now() - tcli);
  const cmp = compareProjects(join(projects, pid), join(cliRoot, pid));
  D['compare'] = { ...cmp, differ: cmp.differ.slice(0, 20) };
  if (cmp.differ.length) D['why'] = explainDiffs(join(projects, pid), join(cliRoot, pid), cmp.differ);
  const vbaCount = (d: string): number =>
    existsSync(join(d, 'import', 'vba')) ? filesUnder(join(d, 'import', 'vba')).length : 0;
  D['vba'] = { editor: vbaCount(join(projects, pid)), cli: vbaCount(join(cliRoot, pid)) };
  check(
    cmp.differ.length === 0 && cmp.onlyB.length === 0,
    `D: reimportado pelo editor = CLI (${cmp.equal} iguais, ${cmp.differ.length} diferentes, ${cmp.onlyB.length} só na CLI)`,
  );
  const dv = D['vba'] as { editor: number; cli: number };
  check(
    dv.editor > 0 && dv.editor === dv.cli,
    `D: VBA de referência lido no Worker (${dv.editor} módulos; CLI ${dv.cli})`,
  );

  // E. outra porta = outra origem: nada lembrado → pede de novo (pelo `<input>`) e confere nome + tamanho
  if (!ONLY.has('E')) return;
  const other = await startPreview();
  const e = await openPage(browser, other.base, false);
  try {
    await openProject(e.page, pid);
    const c = counter();
    await c.click(e.page.getByTestId('file-tab'));
    await c.click(e.page.getByTestId('backstage-reimport'));
    await e.page.getByTestId('import-pick-folder').waitFor({ timeout: 120_000 });
    const asked = await importState(e.page);
    const chooser = e.page.waitForEvent('filechooser');
    await c.click(e.page.getByTestId('import-pick-folder'));
    await (await chooser).setFiles(gameCopy);
    await e.page.getByTestId('import-chapters').waitFor({ timeout: 120_000 });
    const r = await runAndWait(e.page, () => c.click(e.page.getByTestId('import-start')), pid);
    result['E'] = { clicks: c.n, needOriginals: asked['needOriginals'], ...r, problems: e.problems };
    check(
      Array.isArray(asked['needOriginals']) && (asked['needOriginals'] as unknown[]).length === game.sources.length,
      `E: outra porta → pede os ${game.sources.length} arquivos de novo`,
    );
    check(r.state['phase'] === 'closed', 'E: reimportado depois de escolher de novo (nome + tamanho conferidos)');
  } finally {
    await e.ctx.close();
    await other.server.close();
  }
}

// ---------------------------------------------------------------------------------------------

let browser: Browser | null = null;
let main: { server: PreviewServer; base: string } | null = null;
const originals: string[] = [];
let before: Record<string, string> = {};
try {
  const tb = performance.now();
  await build(config);
  result['buildMs'] = Math.round(performance.now() - tb);
  main = await startPreview();
  browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
  const sub = catalog?.['subteste'];
  const jantar = catalog?.['jantar'];
  // originais lidos neste roteiro: impressão digital ANTES (só leitura)
  const willRead = [
    ...(ONLY.has('B') && sub ? sub.sources.filter((s) => s.chapter === 'ep3').map((s) => s.file) : []),
    ...(ONLY.has('C') && jantar ? jantar.sources.map((s) => s.file) : []),
    ...(ONLY.has('D') && sub?.dataDir ? filesUnder(dirname(sub.dataDir)) : []),
  ].filter((p) => existsSync(p));
  before = fingerprint(willRead);
  if (ONLY.has('A')) await scenarioA(browser, main.base);
  if (ONLY.has('B') && sub) await scenarioB(browser, main.base, sub, originals);
  else if (ONLY.has('B')) console.log('PULADO B (sem catálogo local)');
  if (ONLY.has('C') && jantar) await scenarioC(browser, main.base, jantar, originals);
  else if (ONLY.has('C')) console.log('PULADO C (sem catálogo local)');
  if (ONLY.has('D') && sub && existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json')))
    await scenarioDE(browser, main.base, sub, originals);
  else if (ONLY.has('D')) console.log('PULADO D/E (sem o SUB local)');
  if (ONLY.has('G')) await scenarioG(browser, main.base);
  if (ONLY.has('H')) await scenarioH(browser, main.base);
  const after = fingerprint(Object.keys(before));
  const changed = Object.keys(before).filter((k) => before[k] !== after[k]);
  result['originals'] = { files: Object.keys(before).length, changed: changed.length };
  if (Object.keys(before).length)
    check(
      changed.length === 0,
      `F: ${Object.keys(before).length} originais lidos com SHA-256 + data iguais antes e depois`,
    );
} catch (e) {
  check(false, `roteiro parou: ${(e as Error).stack ?? (e as Error).message}`);
} finally {
  await browser?.close().catch(() => undefined);
  await main?.server.close().catch(() => undefined);
  result['checks'] = checks;
  const file = join(OUT, `import-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(result, null, 2));
  console.log(`\nResultado: ${file}`);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const failed = checks.filter((c) => !c.ok).length;
console.log(failed ? `\n${failed} verificação(ões) FALHARAM.` : `\nTodas as ${checks.length} verificações OK.`);
process.exit(failed ? 1 : 0);
