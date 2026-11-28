/**
 * Cenário do E02 (PERSISTÊNCIA) no MICROSOFT EDGE (`e2e/support.ts`; saída em `local/.cache/editor/E02/`).
 *
 * A. BUILD DE PRODUÇÃO servido por um PROCESSO PRÓPRIO (`e2e/E02-server.ts`, como o lançador; `--inproc` =
 *    o `vite preview` deste processo) + CÓPIA do SUB (`copyLocalProject`; sem `local/`, a fixture), no ep3:
 *    1. escrever nas Anotações de 1 slide + Ctrl+B (perfil português) — 1ª gravação de um importado:
 *       a seção dele + `patches/editor.json` + `editor.json` ("migrating" — NÃO conclui a migração);
 *    2. N gravações seguidas (escrever + Ctrl+B) medidas DENTRO da página (`keydown` → gravado):
 *       só a seção + o patch; mediana e p95 (meta < 300 ms) com as partes (editor, servidor —
 *       `Server-Timing` —, rede pela Resource Timing). Cada gravação vem com uma SONDA de CPU (validar
 *       a seção de 4,4 MB neste processo: ~50 ms com a máquina livre); a meta vale para as gravações com
 *       a sonda < `--free-probe` ms (EDITOR §6: máquina ociosa) e o cenário continua gravando até ter
 *       `--free-needed` delas ou acabar o `--quiet-wait`; a mediana com qualquer carga também é registrada;
 *    3. escrever e DESFAZER até o ponto gravado → Ctrl+B não grava NADA (arquivos iguais);
 *    4. Arquivo › Concluir migração → escrever + Ctrl+B grava SÓ a seção ("1 seção + nada mais");
 *    5. 2ª ABA no mesmo projeto: abre SOMENTE LEITURA (faixa), Ctrl+B nela não grava; a 1ª é avisada.
 * B. NOVO PROJETO pela interface (Arquivo › Novo › modelo › Criar) com os dois modelos → o projeto
 *    abre no editor sem erro → `buildSite` da CLI (o mesmo `vnbobo build`, que roda o verificador e
 *    RECUSA erro) → o site abre no Edge, "Novo jogo" chega ao 1º slide e um toque avança (player sem
 *    erro) — e o MESMO site num Android emulado (800 × 360, `isMobile` + `hasTouch`) só com toques de
 *    verdade: "Toque para jogar" → Novo jogo → a Novela visual vai até a escolha e chega ao fim.
 * C. PASTA DO COMPUTADOR (OPFS injetado pelo gancho `__vnboboEditor.openDirectory`; servidor de
 *    DESENVOLVIMENTO, cenário funcional — a imagem é inserida pelos módulos, como o E08 fará):
 *    escrever + inserir uma imagem (NÃO gravada) → diário (3 s ocioso) → RECARREGAR a página sem salvar
 *    → reabrir a pasta oferece "Recuperar…" → recupera inclusive a imagem (URL `blob:`, nenhum 404) →
 *    Ctrl+B grava o asset, a seção e o `editor.json` (sem `.tmp`/manifesto) e limpa o diário → 2ª aba
 *    na mesma pasta = somente leitura.
 * D. O `uid` NASCENDO FORA DO SALVAR (BUILD DE PRODUÇÃO, processo próprio; importado SINTÉTICO = a
 *    fixture com `import`, nunca gravado): Arquivo › Concluir migração pergunta (Cancelar não grava) →
 *    confirmado ANTES de qualquer gravação → 2ª aba = somente leitura e o Ctrl+B dela não grava → escrever,
 *    diário (no `uid`) e DERRUBAR a página (CDP `Page.crash`, sem `pagehide`) → reabrir oferece
 *    "Recuperar…" e devolve o texto → Salvar como (F12) leva as alterações para a cópia, SEM entrada
 *    "Salvar como" na história → o 1º Ctrl+Z desfaz a recuperação (o ID continua o da cópia) e o Ctrl+B
 *    grava sem apagar o refazer → Refazer + Ctrl+B põe o texto na cópia → o original abre para editar em
 *    outra aba e não oferece recuperar; 2ª aba na cópia = somente leitura e a aba que a edita é avisada.
 * R. RECARREGAR ANTES DOS 3 s (build de produção, processo próprio, fixture copiada): escrever e, 1,2 s
 *    ou 2 s depois, recarregar / ir a about:blank e voltar / fechar a aba → reabrir oferece "Recuperar…"
 *    e devolve o texto (a reserva síncrona do diário no `localStorage`); recarregar depois de 3,6 s é o
 *    controle.
 * I. JANELA INFORMAÇÕES de um importado: digitar título e versão → "Concluir migração" na janela →
 *    confirmar → a janela volta com o que foi digitado; OK = 1 entrada e o Ctrl+B grava.
 *
 * Uso: `node packages/editor/e2e/E02-save-recover.ts [--headed] [--runs 7] [--only A,B,C,D,R,I] [--inproc]
 * [--quiet 30] [--quiet-start 120000] [--quiet-wait 180000] [--free-probe 100] [--free-needed 5]`
 * (antes de medir, espera até `--quiet-start` ms a carga cair abaixo de `--quiet` %).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { BrowserContext, Page } from 'playwright-core';
import { buildSite, vnboboPaths, serveStatic } from '@vnbobo/cli';
import { serializeDocument, validateSectionFile } from '@vnbobo/format';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type EditorServer,
  type ProjectCopy,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const arg = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const RUNS = Number(arg('--runs') ?? 7);
const ONLY = new Set((arg('--only') ?? 'A,B,C,D,R,I').split(','));
/** `--inproc`: a parte A usa o `vite preview` dentro deste processo (como o resto) em vez do servidor próprio. */
const INPROC = args.includes('--inproc');
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const outDir = outDirFor('E02');
const report: Record<string, unknown> = { date: new Date().toISOString(), real: hasLocal };
const failures: string[] = [];

function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
}

async function machineLoad(): Promise<number> {
  const a = cpus().map((c) => c.times);
  await new Promise((r) => setTimeout(r, 1000));
  const b = cpus().map((c) => c.times);
  let idle = 0;
  let total = 0;
  b.forEach((t, i) => {
    const s = a[i] as typeof t;
    const sum = (x: typeof t): number => x.user + x.nice + x.sys + x.idle + x.irq;
    idle += t.idle - s.idle;
    total += sum(t) - sum(s);
  });
  return Math.round((1 - idle / total) * 100);
}

/**
 * Espera um momento mais calmo da máquina (outros agentes rodam em paralelo; as metas de EDITOR §6 são
 * para máquina ociosa): amostra a carga até ficar abaixo de `limit` % ou o tempo acabar. Devolve a carga.
 */
async function waitQuiet(limit = QUIET_LOAD, maxMs = QUIET_START_MS): Promise<number> {
  const t0 = Date.now();
  let load = await machineLoad();
  while (load > limit && Date.now() - t0 < maxMs) {
    await new Promise((r) => setTimeout(r, 4000));
    load = await machineLoad();
  }
  return load;
}
const QUIET_LOAD = Number(arg('--quiet') ?? 30);
/** Espera pela carga baixa ANTES de medir (depois, a sonda escolhe as gravações com a máquina livre). */
const QUIET_START_MS = Number(arg('--quiet-start') ?? 120_000);
/** Janela em que a parte A continua gravando até ter `--free-needed` gravações com a máquina livre. */
const QUIET_WAIT_MS = Number(arg('--quiet-wait') ?? 180_000);
/** Sonda de CPU (ler + JSON + validar a seção de 4,4 MB) abaixo disto = gravação feita com a máquina livre. */
const FREE_PROBE_MS = Number(arg('--free-probe') ?? 100);
/** Gravações com a máquina livre necessárias para o critério de tempo. */
const FREE_NEEDED = Number(arg('--free-needed') ?? 5);

const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? NaN;
};
const round = (x: number): number => Math.round(x * 10) / 10;

/** SHA-256 de cada arquivo da pasta (menos `assets/` e `import/`, que o editor não regrava aqui). */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(sep).join('/');
      if (e.isDirectory()) {
        if (rel !== 'assets' && rel !== 'import') walk(p);
      } else out.set(rel, createHash('sha256').update(readFileSync(p)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}

function changed(before: Map<string, string>, after: Map<string, string>): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  return [...keys].filter((k) => before.get(k) !== after.get(k)).sort();
}

interface SaveTiming {
  /** `keydown` → gravação terminada (dentro da página): o estado diz "salvo". */
  ms: number;
  /** `keydown` → o 1º quadro depois do "salvo" (a janela já redesenhou: o que a pessoa vê). */
  paintMs: number;
  dirty: boolean;
  /** O que a gravação disse (`saveProject`: tempo e partes). */
  last: { status: string; ms: number; written: number; timings: Record<string, number> } | null;
  /**
   * Pedidos de gravação ao servidor vistos pela PÁGINA (Resource Timing): `at` = início desde o
   * `keydown`, `send` = até o pedido sair (`requestStart`), `wait` = envio do corpo + servidor
   * (`responseStart − requestStart`), `dur` = total.
   */
  net: { op: string; at: number; send: number; wait: number; dur: number }[];
  /** Outros pedidos da página durante a gravação, por tipo de rota. */
  others: Record<string, number>;
  /**
   * Quadros longos da página durante a gravação (Long Animation Frames): quantos, quanto tempo, o
   * bloqueio e o tempo por script (`invoker função@arquivo`).
   */
  main: { frames: number; ms: number; blocking: number; scripts: Record<string, number> };
}

/** Ctrl+B medido dentro da página: `keydown` → `view.ext.io.savedAt` novo (gravação terminada). */
async function pressSave(page: Page): Promise<SaveTiming> {
  await page.evaluate(() => {
    type Io = { saving?: boolean; savedAt?: number | null; lastSave?: unknown };
    type St = { view: { ext: Record<string, unknown> }; isDirty(): boolean };
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): St; subscribe(fn: (s: St) => void): () => void } };
      __e02Save?: Promise<unknown>;
      __e02T0?: number;
      __e02Loaf?: PerformanceEntry[];
    };
    const store = w.__vnboboEditor.store;
    let t0 = 0;
    // quadros longos (Long Animation Frames) durante a gravação: o que ocupou a página e quanto
    if (!w.__e02Loaf) {
      w.__e02Loaf = [];
      try {
        new PerformanceObserver((l) => w.__e02Loaf!.push(...l.getEntries())).observe({
          type: 'long-animation-frame',
        });
      } catch {
        // navegador sem LoAF
      }
    }
    w.__e02Loaf.length = 0;
    // o editor carrega centenas de imagens: limpar para os pedidos da gravação caberem no buffer
    performance.clearResourceTimings();
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.key.toLowerCase() === 'b') {
        t0 = performance.now();
        w.__e02T0 = t0;
        window.removeEventListener('keydown', onKey, true);
      }
    };
    window.addEventListener('keydown', onKey, true);
    const before = (store.getState().view.ext['io'] as Io | undefined)?.savedAt ?? null;
    w.__e02Save = new Promise((done, fail) => {
      const limit = setTimeout(() => fail(new Error('tempo esgotado esperando a gravação')), 60_000);
      const unsub = store.subscribe((s) => {
        const io = (s.view.ext['io'] as Io | undefined) ?? {};
        if (!t0 || io.saving || io.savedAt == null || io.savedAt === before) return;
        unsub();
        clearTimeout(limit);
        const ms = performance.now() - t0;
        const dirty = s.isDirty();
        const last = io.lastSave ?? null;
        // o React redesenha num microtask depois do estado; o quadro seguinte já mostra o resultado
        requestAnimationFrame(() => done({ ms, paintMs: performance.now() - t0, dirty, last }));
      });
    });
  });
  await page.keyboard.press('Control+b');
  const t = (await page.evaluate(() => (window as unknown as { __e02Save: Promise<unknown> }).__e02Save)) as Omit<
    SaveTiming,
    'net' | 'others' | 'main'
  >;
  await page.waitForTimeout(50); // a entrada do último pedido chega depois do `responseEnd`
  const { net, others, main } = await page.evaluate((ms) => {
    const t0 = (window as unknown as { __e02T0?: number }).__e02T0 ?? 0;
    type Script = { duration: number; invoker?: string; sourceFunctionName?: string; sourceURL?: string };
    type Loaf = PerformanceEntry & { blockingDuration?: number; scripts?: Script[] };
    const frames = ((window as unknown as { __e02Loaf?: Loaf[] }).__e02Loaf ?? []).filter(
      (e) => e.startTime + e.duration > t0 && e.startTime < t0 + ms,
    );
    const scripts: Record<string, number> = {};
    for (const f of frames)
      for (const sc of f.scripts ?? []) {
        const k = `${sc.invoker ?? '?'} ${sc.sourceFunctionName ?? ''}@${(sc.sourceURL ?? '').split('/').pop()}`;
        scripts[k] = (scripts[k] ?? 0) + sc.duration;
      }
    const main = {
      frames: frames.length,
      ms: frames.reduce((n, f) => n + f.duration, 0),
      blocking: frames.reduce((n, f) => n + (f.blockingDuration ?? 0), 0),
      scripts,
    };
    const all = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(
      (e) => e.startTime >= t0,
    );
    // outros pedidos DURANTE a gravação (imagens, sondagens) — disputam o mesmo servidor
    const others: Record<string, number> = {};
    for (const e of all) {
      if (/\/fs\/\?op=\w+/.test(e.name)) continue;
      const kind = /\/__vnbobo\/[^/]+\/[^/]+\/([^/?]+)/.exec(e.name)?.[1] ?? new URL(e.name).pathname.slice(0, 24);
      others[kind] = (others[kind] ?? 0) + 1;
    }
    return {
      main,
      others,
      net: all
        .filter((e) => /\/fs\/\?op=\w+/.test(e.name))
        .map((e) => ({
          op: /op=(\w+)/.exec(e.name)?.[1] ?? '?',
          at: e.startTime - t0,
          send: e.requestStart - e.startTime,
          wait: e.responseStart - e.requestStart,
          dur: e.duration,
        })),
    };
  }, t.ms);
  return { ...t, net, others, main };
}

/** Escreve nas Anotações do slide atual (o despacho é o do protocolo de edição pendente). */
async function typeNotes(page: Page, text: string): Promise<void> {
  const notes = page.getByLabel('Anotações', { exact: true });
  await notes.click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

const isDirty = (page: Page): Promise<boolean> =>
  page.evaluate(() =>
    (window as unknown as { __vnboboEditor: { store: { getState(): { isDirty(): boolean } } } }).__vnboboEditor.store
      .getState()
      .isDirty(),
  );

/** Tira o mouse de cima dos botões (a dica do Fluent cobre a aba Arquivo e intercepta o clique). */
async function dismissTooltips(page: Page): Promise<void> {
  await page.mouse.move(683, 740);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
}

/**
 * SONDA de CPU: o mesmo trabalho que o servidor faz por gravação (ler + JSON + validar a seção), medido
 * neste processo — ~50 ms com a máquina livre; muito mais = a máquina está disputada (outros agentes).
 */
function probeSection(dir: string, section: string): number {
  const tp = performance.now();
  validateSectionFile(JSON.parse(readFileSync(join(dir, section), 'utf8')), { f5: 'accept' });
  return performance.now() - tp;
}

/** Depois de digitar: o protocolo de edição pendente despacha após 500 ms sem digitar (e o palco redesenha). */
const EDIT_SETTLE_MS = 900;

const resetOpened = (page: Page): Promise<void> =>
  page.evaluate(() => {
    (window as unknown as { __vnboboEditor: { opened: unknown } }).__vnboboEditor.opened = null;
  });

// ---------------------------------------------------------------------------------------------
// A. Salvar no build de produção (cópia do SUB)
// ---------------------------------------------------------------------------------------------

async function scenarioA(ctx: BrowserContext, editor: EditorServer, copy: ProjectCopy | null): Promise<void> {
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  const project = copy ? 'local/subteste&chapter=ep3' : 'fixture/minimal';
  const t0 = performance.now();
  await page.goto(`${editor.base}?project=${project}`);
  const opened = await waitOpened(page);
  check(opened.ok && opened.errors.length === 0, `A: projeto aberto (${Math.round(performance.now() - t0)} ms)`);
  if (!copy) {
    // sem dados reais: a fixture é exemplo SOMENTE LEITURA — Ctrl+B pede Salvar como
    await typeNotes(page, ' nota');
    await page.keyboard.press('Control+b');
    await page.getByTestId('dialog-saveAs').waitFor({ timeout: 10_000 });
    check(true, 'A: exemplo embutido é somente leitura (Ctrl+B abre Salvar como)');
    report['A'] = { fixture: true };
    await page.close();
    return;
  }
  const dir = copy.dir;
  const sectionOf = (): Promise<string> =>
    page.evaluate(() => {
      type P = { chapters: { sections: { file: string; slides: string[] }[] }[] };
      const s = (
        window as unknown as {
          __vnboboEditor: { store: { getState(): { doc: { project: P }; selection: { slide: string } } } };
        }
      ).__vnboboEditor.store.getState();
      for (const c of s.doc.project.chapters)
        for (const sec of c.sections) if (sec.slides.includes(s.selection.slide)) return sec.file;
      return '';
    });
  const section = await sectionOf();

  // 1. 1ª gravação de um importado: seção + patch + editor.json "migrating"
  let before = snapshot(dir);
  await typeNotes(page, ' — corrigido no editor (E02)');
  await page.waitForTimeout(EDIT_SETTLE_MS); // a edição já despachada (como nas medidas da parte 2)
  const firstProbe = probeSection(dir, section);
  const first = await pressSave(page);
  let after = snapshot(dir);
  const firstFiles = changed(before, after);
  const meta = JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')) as { state: string };
  check(
    JSON.stringify(firstFiles) === JSON.stringify([section, 'editor.json', 'patches/editor.json'].sort()),
    `A1: 1ª gravação grava ${firstFiles.join(', ')} (${round(first.ms)} ms, sonda ${round(firstProbe)} ms)`,
  );
  check(meta.state === 'migrating', 'A1: 1º Salvar de um importado NÃO conclui a migração (editor.json "migrating")');
  check(!first.dirty, 'A1: limpo depois de gravar');

  // 2. gravações seguidas medidas na página. Metas de EDITOR §6 = máquina LIVRE: cada gravação vem com
  // uma SONDA de CPU — o mesmo trabalho que o servidor faz por gravação (ler + JSON + validar a seção),
  // medido neste processo logo antes: ~50 ms com a máquina livre; muito mais = a máquina está disputada
  // (outros agentes). As gravações com a sonda < FREE_PROBE_MS são as "com a máquina livre"; o cenário
  // continua gravando (até `--quiet-wait`) enquanto não houver FREE_NEEDED delas.
  const loadA2 = await waitQuiet();
  console.log(`     carga ao medir: ${loadA2} %`);
  // quanto custa à página UMA mudança do estado de visão (o Salvar faz 1 — o "salvo", junto do
  // `markSaved` —, mais o "gravando" quando passa de 200 ms) —
  // seletores do zustand + o que o React redesenha (o flush dele é um microtask antes do nosso)
  const viewChangeMs = await page.evaluate(async () => {
    const store = (
      window as unknown as {
        __vnboboEditor: { store: { getState(): { setViewExt(k: string, v: unknown): void } } };
      }
    ).__vnboboEditor.store;
    const out: number[] = [];
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 50));
      const a = performance.now();
      store.getState().setViewExt('e02probe', i);
      await Promise.resolve();
      out.push(performance.now() - a);
    }
    return out.sort((a, b) => a - b)[2] as number;
  });
  console.log(`     uma mudança do estado de visão custa à página ${round(viewChangeMs)} ms (mediana de 5)`);
  const probe = (): number => probeSection(dir, section);
  const times: number[] = [];
  const parts: Record<string, number>[] = [];
  const inner: number[] = [];
  const probes: number[] = [];
  const written: string[][] = [];
  const free: { ms: number; paint: number; inner: number; parts: Record<string, number> }[] = [];
  // atraso do laço de eventos DESTE processo durante as gravações (com `--inproc`, o do servidor)
  const loopP50: number[] = [];
  const loopMax: number[] = [];
  const others: Record<string, number> = {};
  const mainScripts: Record<string, number> = {};
  const deadline = Date.now() + QUIET_WAIT_MS;
  for (let i = 0; i < RUNS || (free.length < FREE_NEEDED && Date.now() < deadline); i++) {
    const audit = i < RUNS; // os arquivos gravados são conferidos nas RUNS primeiras (o retrato da pasta pesa)
    await page.waitForTimeout(1100); // > coalescência (1 s): cada gravação é uma edição nova
    if (audit) before = snapshot(dir);
    await typeNotes(page, ` ${i}`);
    await page.waitForTimeout(EDIT_SETTLE_MS); // a edição já despachada (500 ms ocioso): mede o Salvar
    const p = probe();
    const loop = monitorEventLoopDelay({ resolution: 10 });
    loop.enable();
    const t = await pressSave(page);
    loop.disable();
    loopP50.push(loop.percentile(50) / 1e6);
    loopMax.push(loop.max / 1e6);
    if (audit) {
      after = snapshot(dir);
      written.push(changed(before, after));
    }
    times.push(t.ms);
    probes.push(p);
    for (const [k, n] of Object.entries(t.others)) others[k] = (others[k] ?? 0) + n;
    const net: Record<string, number> = {};
    for (const n of t.net) {
      net[`net.${n.op}.at`] = n.at;
      net[`net.${n.op}.send`] = n.send;
      net[`net.${n.op}.wait`] = n.wait;
      net[`net.${n.op}.dur`] = n.dur;
    }
    for (const [k, v] of Object.entries(t.main.scripts)) mainScripts[k] = (mainScripts[k] ?? 0) + v;
    const part = {
      ...(t.last?.timings ?? {}),
      total: t.last?.ms ?? NaN,
      keydownToSaved: t.ms,
      keydownToPainted: t.paintMs,
      probe: p,
      'main.frames': t.main.frames,
      'main.ms': t.main.ms,
      'main.blocking': t.main.blocking,
      ...net,
    };
    parts.push(part);
    inner.push(t.last?.ms ?? NaN);
    if (p < FREE_PROBE_MS) free.push({ ms: t.ms, paint: t.paintMs, inner: t.last?.ms ?? NaN, parts: part });
    if (i >= RUNS || process.env['VNBOBO_E02_VERBOSE'])
      console.log(
        `     gravação ${i + 1}: ${round(t.ms)} ms, na tela ${round(t.paintMs)} ms (sonda ${round(p)} ms${p < FREE_PROBE_MS ? ', máquina livre' : ''})`,
      );
  }
  const medianParts = (rows: Record<string, number>[]): Record<string, number> =>
    Object.fromEntries(
      Object.keys(rows[0] ?? {}).map((k) => [
        k,
        round(
          pct(
            rows.map((x) => x[k] ?? 0),
            50,
          ),
        ),
      ]),
    );
  const breakdown = medianParts(parts);
  const freeBreakdown = medianParts(free.map((f) => f.parts));
  console.log(`     partes (mediana de ${parts.length}, ms): ${JSON.stringify(breakdown)}`);
  if (free.length) console.log(`     … só com a máquina livre (${free.length}): ${JSON.stringify(freeBreakdown)}`);
  // por gravação: mediana do atraso típico e do maior atraso (ms)
  const loopMs = { p50: round(pct(loopP50, 50)), max: round(pct(loopMax, 50)) };
  console.log(
    `     sonda de CPU (ms): mediana ${round(pct(probes, 50))}, mín ${round(Math.min(...probes))}, máx ${round(Math.max(...probes))}; laço de eventos deste processo (ms): ${JSON.stringify(loopMs)}; outros pedidos durante as gravações: ${JSON.stringify(others)}`,
  );
  const topScripts = Object.entries(mainScripts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `${k} ${round(v / Math.max(1, parts.length))}`);
  console.log(`     scripts nos quadros longos (ms por gravação): ${topScripts.join(' | ')}`);
  const expected2 = JSON.stringify([section, 'patches/editor.json'].sort());
  check(
    written.every((w) => JSON.stringify(w) === expected2),
    `A2: cada gravação grava só ${expected2} (${written.length}× conferido)`,
  );
  const loadA2After = await machineLoad();
  const med = pct(times, 50);
  const p95 = pct(times, 95);
  const freeMed = pct(
    free.map((f) => f.ms),
    50,
  );
  const freeP95 = pct(
    free.map((f) => f.ms),
    95,
  );
  const freePaintMed = pct(
    free.map((f) => f.paint),
    50,
  );
  console.log(
    `     A2 com qualquer carga: mediana ${round(med)} ms, p95 ${round(p95)} ms (${times.length} gravações; só a gravação: mediana ${round(pct(inner, 50))} ms)`,
  );
  check(
    free.length >= FREE_NEEDED && freeMed < 300,
    free.length >= FREE_NEEDED
      ? `A2: salvar 1 slide do SUB com a máquina livre (keydown → salvo) — mediana ${round(freeMed)} ms, p95 ${round(freeP95)} ms, na tela ${round(freePaintMed)} ms em ${free.length} gravações (meta < 300 ms)`
      : `A2: máquina disputada — só ${free.length} de ${times.length} gravações com a sonda < ${FREE_PROBE_MS} ms (precisa de ${FREE_NEEDED}; rode com --quiet-wait maior)`,
  );

  // 3. escrever e desfazer até o ponto gravado → Salvar não grava nada
  await page.waitForTimeout(1100);
  await typeNotes(page, ' (desfeito)');
  await page.evaluate(() =>
    (window as unknown as { __vnboboEditor: { store: { getState(): { flushPending(): void } } } }).__vnboboEditor.store
      .getState()
      .flushPending(),
  );
  const dirtyAfterTyping = await isDirty(page);
  await page
    .getByRole('button', { name: /^Desfazer/ })
    .first()
    .click();
  const dirtyAfterUndo = await isDirty(page);
  before = snapshot(dir);
  const nothing = await pressSave(page);
  after = snapshot(dir);
  check(
    dirtyAfterTyping && !dirtyAfterUndo && changed(before, after).length === 0,
    `A3: desfazer até o gravado → Salvar grava NADA (${round(nothing.ms)} ms)`,
  );

  // 4. Concluir migração → só a seção
  await dismissTooltips(page);
  await page.getByTestId('file-tab').click();
  await page.getByTestId('backstage-conclude').click();
  // pergunta antes de gravar (não há como desfazer pela interface)
  await page.getByTestId('dialog-conclude').waitFor({ timeout: 10_000 });
  await page.getByTestId('conclude-confirm').click();
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } };
    };
    return (
      (w.__vnboboEditor.store.getState().view.ext['io'] as { migrating?: boolean } | undefined)?.migrating === false
    );
  });
  await page.getByRole('button', { name: 'Voltar ao projeto' }).click();
  const owned = JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')) as { state: string; migratedAt?: string };
  check(owned.state === 'owned' && !!owned.migratedAt, 'A4: Arquivo › Concluir migração → editor.json "owned"');
  const ownedTimes: number[] = [];
  const ownedWritten: string[][] = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(1100);
    before = snapshot(dir);
    await typeNotes(page, ` dono${i}`);
    await page.waitForTimeout(EDIT_SETTLE_MS);
    const t = await pressSave(page);
    after = snapshot(dir);
    ownedTimes.push(t.ms);
    ownedWritten.push(changed(before, after));
  }
  check(
    ownedWritten.every((w) => JSON.stringify(w) === JSON.stringify([section])),
    `A4: projeto do editor: salvar 1 slide grava SÓ ${section} (mediana ${round(pct(ownedTimes, 50))} ms)`,
  );

  // 5. 2ª aba no mesmo projeto: somente leitura
  const page2 = await ctx.newPage();
  const problems2 = watchProblems(page2);
  page2.on('dialog', (d) => void d.accept());
  await page2.goto(`${editor.base}?project=${project}`);
  await waitOpened(page2);
  await page2.getByTestId('banner-readonly').waitFor({ timeout: 15_000 });
  const bannerBox = await page2.getByTestId('file-banner').boundingBox();
  const notesBox = await page2.getByLabel('Anotações', { exact: true }).boundingBox();
  check(
    !!bannerBox && !!notesBox && bannerBox.y + bannerBox.height <= notesBox.y,
    'A5: o aviso de somente leitura fica logo abaixo da faixa, sem cobrir as Anotações',
  );
  before = snapshot(dir);
  await typeNotes(page2, ' (2ª aba)');
  await page2.keyboard.press('Control+b');
  await page2.waitForTimeout(800);
  after = snapshot(dir);
  const otherTab = await page.getByText('também foi aberto em outra aba').count();
  check(changed(before, after).length === 0, 'A5: 2ª aba abre SOMENTE LEITURA e Ctrl+B nela não grava');
  check(otherTab > 0, 'A5: a 1ª aba é avisada ("também foi aberto em outra aba")');
  await page2.screenshot({ path: join(outDir, 'A5-segunda-aba.png') });
  await page2.close();
  await page.screenshot({ path: join(outDir, 'A-salvo.png') });
  check(
    problems.length === 0 && problems2.length === 0,
    `A: 0 erros de console/HTTP (${[...problems, ...problems2].join(' | ')})`,
  );
  report['A'] = {
    section,
    firstSave: {
      ms: round(first.ms),
      paintMs: round(first.paintMs),
      probe: round(firstProbe),
      files: firstFiles,
      parts: Object.fromEntries(Object.entries(first.last?.timings ?? {}).map(([k, v]) => [k, round(v)])),
    },
    loadDuringSave: [loadA2, loadA2After],
    saveMs: {
      median: round(med),
      p95: round(p95),
      all: times.map(round),
      saveOnlyMedian: round(pct(inner, 50)),
      breakdown,
      free: {
        probeBelowMs: FREE_PROBE_MS,
        count: free.length,
        median: round(freeMed),
        p95: round(freeP95),
        all: free.map((f) => round(f.ms)),
        paintMedian: round(freePaintMed),
        breakdown: freeBreakdown,
      },
      probeMs: probes.map(round),
      eventLoopMs: loopMs,
      requestsDuringSaves: others,
      viewChangeMs: round(viewChangeMs),
      longFrameScripts: topScripts,
    },
    ownedSaveMs: ownedTimes.map(round),
    undoToSaved: { files: 0, ms: round(nothing.ms) },
  };
  await page.close();
}

// ---------------------------------------------------------------------------------------------
// B. Novo projeto pela interface → build da CLI → jogar no Edge
// ---------------------------------------------------------------------------------------------

async function scenarioB(
  ctx: BrowserContext,
  editor: EditorServer,
  projectsRoot: string,
  browser: Awaited<ReturnType<typeof launchEdge>>,
): Promise<void> {
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(editor.base);
  await page.getByTestId('start-screen').waitFor();
  const made: { template: string; id: string; title: string; openMs: number }[] = [];
  for (const [template, title] of [
    ['novela-visual', 'Novela E2E'],
    ['em-branco', 'Branco E2E'],
  ] as const) {
    if (made.length) {
      await dismissTooltips(page);
      await page.getByTestId('file-tab').click();
    }
    await page.getByTestId('backstage-new').click();
    await page.getByTestId(`template-${template}`).click();
    const name = page.getByLabel('Nome do jogo');
    await name.fill(title);
    if (made.length) {
      // com alteração não gravada no projeto aberto: "Deseja salvar…?" ANTES de criar a pasta nova
      const before = readdirSync(projectsRoot).sort();
      await page.getByTestId('create-project').click();
      await page.getByTestId('dialog-switch').waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Cancelar' }).click();
      await page.getByTestId('dialog-switch').waitFor({ state: 'detached' });
      check(
        (await isDirty(page)) && JSON.stringify(readdirSync(projectsRoot).sort()) === JSON.stringify(before),
        'B: "Salvar alterações?" → Cancelar: nada muda (o projeto continua aberto e sujo; nenhuma pasta nova)',
      );
      await page.getByTestId('create-project').click();
      await page.getByTestId('dialog-switch').waitFor({ timeout: 15_000 });
      await resetOpened(page);
      await page.getByTestId('switch-save').click();
    }
    await resetOpened(page);
    const t0 = performance.now();
    if (!made.length) await page.getByTestId('create-project').click();
    const r = await waitOpened(page);
    const openMs = performance.now() - t0;
    const id = await page.evaluate(
      () =>
        (
          window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } } } } }
        ).__vnboboEditor.store.getState().doc.project.id,
    );
    check(
      r.ok && r.errors.length === 0,
      `B: Novo projeto "${template}" criado e aberto (${id}, ${Math.round(openMs)} ms)`,
    );
    check(
      existsSync(join(projectsRoot, id, 'project.json')) &&
        JSON.parse(readFileSync(join(projectsRoot, id, 'editor.json'), 'utf8')).state === 'owned',
      `B: pasta ${id} com project.json e editor.json "owned"`,
    );
    if (made.length) {
      const prev = made[0] as { id: string };
      const saved = readFileSync(join(projectsRoot, prev.id, 'chapters', 'cap1', 'abertura.json'), 'utf8');
      check(saved.includes('antes de trocar'), `B: "Salvar" na pergunta gravou ${prev.id} antes de abrir o novo`);
    }
    made.push({ template, id, title, openMs: round(openMs) });
    if (made.length === 1) {
      // deixa o 1º projeto com uma alteração não gravada (o próximo "Novo" pergunta)
      await typeNotes(page, 'antes de trocar');
      await page.waitForTimeout(EDIT_SETTLE_MS);
    }
  }
  await page.screenshot({ path: join(outDir, 'B-novo-projeto.png') });
  check(problems.length === 0, `B: 0 erros de console/HTTP no editor (${problems.join(' | ')})`);
  await page.close();

  // o mesmo build da CLI (verificador incluso: erro bloqueia) e o player no Edge
  const paths = { ...vnboboPaths(), projects: projectsRoot };
  const played: Record<string, unknown>[] = [];
  const android: Record<string, unknown>[] = [];
  for (const m of made) {
    const out = mkdtempSync(join(tmpdir(), 'vnbobo-e02-site-'));
    try {
      const built = await buildSite(m.id, {
        paths,
        out,
        cacheDir: join(out, '..', `${m.id}-cache`),
        log: () => undefined,
      });
      const errors = built.verify.report.issues.filter((i) => i.severity === 'error');
      check(!built.verify.blocking && errors.length === 0, `B: vnbobo build/verify de "${m.template}" sem erro`);
      const site = await serveStatic(out, { port: 0 });
      const player = await ctx.newPage();
      const pproblems = watchProblems(player);
      try {
        await player.goto(site.url);
        await player.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
        await player.evaluate(() =>
          (window as unknown as { __vnbobo: { tapToPlay(): Promise<void> } }).__vnbobo.tapToPlay(),
        );
        await player.locator('[data-nv-action="new-game"]').click();
        await player.waitForFunction(() => {
          const n = (window as unknown as { __vnbobo: { screen(): string; slide(): string | null } }).__vnbobo;
          return n.screen() === 'game' && !!n.slide();
        });
        const first = await player.evaluate(() =>
          (window as unknown as { __vnbobo: { slide(): string } }).__vnbobo.slide(),
        );
        let second: string | null = first;
        if (m.template === 'novela-visual') {
          // a abertura avança com um toque em qualquer lugar
          await player.waitForTimeout(1500);
          // até 4 toques: com a máquina disputada, o 1º pode cair antes de o slide aceitar toque
          for (let i = 0; i < 4; i++) {
            const pt = await player.evaluate(() =>
              (
                window as unknown as { __vnbobo: { freePoint(): { x: number; y: number } | null } }
              ).__vnbobo.freePoint(),
            );
            if (pt) await player.mouse.click(pt.x, pt.y);
            const moved = await player
              .waitForFunction(
                (s) => (window as unknown as { __vnbobo: { slide(): string } }).__vnbobo.slide() !== s,
                first,
                { timeout: 4_000 },
              )
              .then(() => true)
              .catch(() => false);
            if (moved) break;
          }
          second = await player.evaluate(() =>
            (window as unknown as { __vnbobo: { slide(): string } }).__vnbobo.slide(),
          );
        }
        const errs = await player.evaluate(() =>
          (window as unknown as { __vnbobo: { errors(): string[] } }).__vnbobo.errors(),
        );
        await player.screenshot({ path: join(outDir, `B-player-${m.template}.png`) });
        check(
          errs.length === 0 && pproblems.length === 0,
          `B: "${m.template}" joga no player (1º slide ${first}${second !== first ? ` → ${second}` : ''}; erros: ${[...errs, ...pproblems].join(' | ') || '0'})`,
        );
        played.push({ template: m.template, first, second, weights: built.weights.site, files: built.weights.files });
        // o MESMO site num Android emulado (paisagem 800 × 360, toque de verdade — DECISOES #1/#8)
        android.push(await playOnAndroid(browser, site.url, m.template));
      } finally {
        await player.close();
        await site.close();
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
      rmSync(join(out, '..', `${m.id}-cache`), { recursive: true, force: true });
    }
  }
  report['B'] = { made, played, android };
}

/** Android Chrome em paisagem (o mesmo dos testes do player). */
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

type NvHooks = {
  ready: Promise<void>;
  screen(): string;
  slide(): string | null;
  errors(): string[];
  freePoint(): { x: number; y: number } | null;
  objectPoint(id: string): { x: number; y: number; exact: boolean } | null;
};
/**
 * Ganchos do player DENTRO da página: as funções passadas ao `page.evaluate` são serializadas, então
 * `nv` precisa existir lá também — `playOnAndroid` instala o MESMO corpo como global (`addInitScript`).
 */
const nv = (): NvHooks => (window as unknown as { __vnbobo: NvHooks }).__vnbobo;

/**
 * Joga o site de um projeto NOVO num Android emulado (800 × 360, `isMobile`, `hasTouch`) só com
 * TOQUES (`touchscreen.tap` — nada de clique nem gancho de atalho): "Toque para jogar" → Novo jogo →
 * a Novela visual toca até a escolha, escolhe "Ir ao parque" e chega ao fim; o Em branco entra no
 * jogo e toca uma vez. Confere 0 erros, nada além da largura da tela e o palco dentro dela.
 */
async function playOnAndroid(
  browser: Awaited<ReturnType<typeof launchEdge>>,
  url: string,
  template: string,
): Promise<Record<string, unknown>> {
  const ctx = await browser.newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
  await ctx.addInitScript(() => {
    (window as unknown as { nv: () => unknown }).nv = () => (window as unknown as { __vnbobo: unknown }).__vnbobo;
  });
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  const path: string[] = [];
  const tapEl = async (selector: string): Promise<void> => {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new Error(`sem caixa: ${selector}`);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const tapFree = async (): Promise<boolean> => {
    const pt = await page.evaluate(() => nv().freePoint());
    if (pt) await page.touchscreen.tap(pt.x, pt.y);
    return !!pt;
  };
  const slide = (): Promise<string | null> => page.evaluate(() => nv().slide());
  try {
    await page.goto(url);
    await page.waitForFunction(() => (window as unknown as { __vnbobo?: unknown }).__vnbobo !== undefined);
    await page.evaluate(() => nv().ready);
    await page.waitForFunction(() => nv().screen() === 'tap', undefined, { timeout: 15_000 });
    await tapEl('[data-nv-action="tap-to-play"]');
    await page.waitForFunction(() => nv().screen() === 'title', undefined, { timeout: 15_000 });
    await tapEl('[data-nv-action="new-game"]');
    await page.waitForFunction(() => nv().screen() === 'game' && !!nv().slide(), undefined, { timeout: 15_000 });
    path.push((await slide()) as string);
    let ended = false;
    if (template === 'novela-visual') {
      // toques livres até a escolha (o 1º toque numa fala completa o letra a letra; o 2º avança)
      for (let i = 0; i < 16 && (await slide()) !== 'cap1.s4'; i++) {
        const before = await slide();
        await page.waitForTimeout(600);
        await tapFree();
        await page.waitForTimeout(400);
        const now = await slide();
        if (now && now !== before) path.push(now);
      }
      const choice = await page.evaluate(() => nv().objectPoint('cap1.s4/3'));
      if (choice) await page.touchscreen.tap(choice.x, choice.y);
      await page
        .waitForFunction(() => nv().slide() === 'cap1.s5', undefined, { timeout: 10_000 })
        .catch(() => undefined);
      path.push((await slide()) as string);
      ended = (await slide()) === 'cap1.s5' && !!choice?.exact;
    } else {
      await page.waitForTimeout(800);
      const before = { slide: await slide(), screen: await page.evaluate(() => nv().screen()) };
      await tapFree();
      await page
        .waitForFunction((b) => nv().slide() !== b.slide || nv().screen() !== b.screen, before, { timeout: 10_000 })
        .catch(() => undefined);
      const after = await page.evaluate(() => ({ slide: nv().slide(), screen: nv().screen() }));
      path.push(`${after.screen}:${after.slide ?? '-'}`);
      ended = after.slide !== before.slide || after.screen !== before.screen;
    }
    // os dois modelos têm palco 960 × 540 pt: os cantos dele na tela pelo próprio player (`toClient`)
    const layout = await page.evaluate(() => {
      const hooks = (window as unknown as { __vnbobo: { toClient(x: number, y: number): { x: number; y: number } } })
        .__vnbobo;
      const a = hooks.toClient(0, 0);
      const b = hooks.toClient(960, 540);
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        stage: { x: Math.round(a.x), y: Math.round(a.y), w: Math.round(b.x - a.x), h: Math.round(b.y - a.y) },
      };
    });
    const errs = await page.evaluate(() => nv().errors());
    await page.screenshot({ path: join(outDir, `B-android-${template}.png`) });
    const fits =
      layout.scrollW <= layout.innerW &&
      layout.stage.w > 0 &&
      layout.stage.x >= -1 &&
      layout.stage.y >= -1 &&
      layout.stage.x + layout.stage.w <= layout.innerW + 1 &&
      layout.stage.y + layout.stage.h <= layout.innerH + 1;
    check(
      ended && fits && errs.length === 0 && problems.length === 0,
      `B: Android 800×360 com toque: "${template}" ${path.join(' → ')} (palco ${JSON.stringify(layout.stage)}, rolagem ${layout.scrollW}/${layout.innerW}; erros: ${[...errs, ...problems].join(' | ') || '0'})`,
    );
    return { template, path, layout, errors: [...errs, ...problems] };
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------------------------
// C. Pasta do computador (OPFS): diário, recarregar, recuperar (com a imagem), 2ª aba
// ---------------------------------------------------------------------------------------------

type W = Window & {
  __vnboboEditor: {
    store: { getState(): Record<string, unknown> & { doc: { project: { assets: Record<string, unknown> } } | null } };
    openDirectory?: (h: FileSystemDirectoryHandle) => Promise<boolean>;
    opened: unknown;
  };
};

async function openOpfs(page: Page, name: string): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as W).__vnboboEditor?.openDirectory === 'function');
  await resetOpened(page);
  await page.evaluate(async (n) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(n);
    void (window as unknown as W).__vnboboEditor.openDirectory!(dir);
  }, name);
  await waitOpened(page);
}

/** Arquivos da pasta do OPFS (caminho → bytes). */
function opfsFiles(page: Page, name: string): Promise<Record<string, number>> {
  return page.evaluate(async (n) => {
    const out: Record<string, number> = {};
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string): Promise<void> => {
      for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${h.name}/`);
        else out[`${prefix}${h.name}`] = (await (h as FileSystemFileHandle).getFile()).size;
      }
    };
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(n), '');
    return out;
  }, name);
}

function journalCount(page: Page): Promise<{ journal: number; blobs: number }> {
  return page.evaluate(
    () =>
      new Promise((done) => {
        const req = indexedDB.open('novelo-editor');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('journal')) return done({ journal: 0, blobs: 0 });
          const tx = db.transaction(['journal', 'blobs'], 'readonly');
          const a = tx.objectStore('journal').count();
          const b = tx.objectStore('blobs').count();
          tx.oncomplete = () => {
            done({ journal: a.result, blobs: b.result });
            db.close();
          };
        };
        req.onerror = () => done({ journal: -1, blobs: -1 });
      }),
  );
}

async function scenarioC(ctx: BrowserContext, dev: EditorServer): Promise<void> {
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(dev.base);
  await page.getByTestId('start-screen').waitFor();
  const name = `e02-${Date.now()}`;
  // a pasta "do computador": a fixture copiada para o OPFS (o seletor nativo não é automatizável)
  const copied = await page.evaluate(async (n) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(n, { create: true });
    const list = (await (await fetch('/__vnbobo/fixture/minimal/fs/?list=1')).json()) as string[];
    for (const path of list) {
      const data = new Uint8Array(await (await fetch(`/__vnbobo/fixture/minimal/fs/${path}`)).arrayBuffer());
      const parts = path.split('/');
      let d = dir;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1) as string, { create: true })).createWritable();
      await w.write(data);
      await w.close();
    }
    return list.length;
  }, name);
  await openOpfs(page, name);
  check(copied > 0, `C: pasta do OPFS aberta pelo gancho (${copied} arquivos)`);

  // editar + inserir uma imagem NÃO gravada (como o E08 fará: bytes no PendingAssets ANTES do comando)
  await typeNotes(page, ' nota da pasta');
  const asset = await page.evaluate(async () => {
    const { setObjectImage } = await import('/src/doc/commands/assets.ts' as string);
    const { pendingAssetsOf } = await import('/src/io/pending-assets.ts' as string);
    const { assetIdOf } = await import('/src/io/hash.ts' as string);
    const canvas = new OffscreenCanvas(64, 64);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#d23c3c';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#ffffff';
    g.fillRect(16, 16, 32, 32);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const id = (await assetIdOf(bytes)) as string;
    const file = `assets/${id}.png`;
    const store = (window as unknown as W).__vnboboEditor.store;
    pendingAssetsOf(store).put(id, file, blob);
    const ok = (store.getState() as unknown as { dispatch(c: unknown, a: unknown): boolean }).dispatch(setObjectImage, {
      slide: 'demo.s256',
      id: 'demo.s256/2',
      asset: id,
      entry: {
        kind: 'image',
        mime: 'image/png',
        file,
        bytes: bytes.length,
        w: 64,
        h: 64,
        hasAlpha: false,
        originalName: 'quadrado.png',
        origin: [{ file: 'quadrado.png' }],
      },
    });
    return { id, file, bytes: bytes.length, ok };
  });
  check(asset.ok, `C: imagem inserida (asset ${asset.id}, ainda não gravada)`);
  await page.waitForTimeout(3600); // diário: 3 s ocioso
  const j1 = await journalCount(page);
  check(j1.journal === 1 && j1.blobs === 1, `C: diário no IndexedDB (${j1.journal} entrada, ${j1.blobs} imagem)`);

  // recarregar SEM salvar → reabrir a pasta → "Recuperar…"
  await page.reload();
  await page.getByTestId('start-screen').waitFor();
  await openOpfs(page, name);
  await page.getByTestId('dialog-recovery').waitFor({ timeout: 15_000 });
  await page.screenshot({ path: join(outDir, 'C-recuperar.png') });
  await page.getByTestId('recovery-apply').click();
  await page.waitForFunction(
    (id) => !!(window as unknown as W).__vnboboEditor.store.getState().doc?.project.assets[id],
    asset.id,
  );
  const notes = await page.evaluate(
    () =>
      (
        (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
          doc: { slides: Record<string, { notes?: string }> };
        }
      ).doc.slides['demo.s256']?.notes ?? '',
  );
  check(notes.includes('nota da pasta'), 'C: recuperou o texto não salvo');
  // a imagem recuperada aparece no palco pelo blob: (o arquivo ainda não existe na pasta)
  await page.waitForFunction(
    () =>
      !!document.querySelector(
        '[data-testid="slide-canvas"] [src^="blob:"], [data-testid="slide-canvas"] [href^="blob:"]',
      ),
    null,
    { timeout: 15_000 },
  );
  check(true, 'C: a imagem recuperada aparece no palco pela URL blob:');
  await page.screenshot({ path: join(outDir, 'C-recuperado.png') });

  // salvar grava o asset, a seção e o editor.json; limpa o diário
  const saved = await pressSave(page);
  const files = await opfsFiles(page, name);
  check(
    files[asset.file] === asset.bytes,
    `C: Ctrl+B gravou ${asset.file} (${asset.bytes} bytes) em ${round(saved.ms)} ms`,
  );
  check(
    !!files['editor.json'] && !Object.keys(files).some((f) => f.endsWith('.tmp') || f === '.novelo-save.json'),
    'C: editor.json gravado; nenhum .tmp nem manifesto',
  );
  await page.waitForTimeout(300);
  const j2 = await journalCount(page);
  check(j2.journal === 0 && j2.blobs === 0, `C: gravar limpou o diário (${j2.journal}/${j2.blobs})`);

  // 2ª aba na mesma pasta = somente leitura
  const page2 = await ctx.newPage();
  const problems2 = watchProblems(page2);
  await page2.goto(dev.base);
  await page2.getByTestId('start-screen').waitFor();
  await openOpfs(page2, name);
  await page2.getByTestId('banner-readonly').waitFor({ timeout: 15_000 });
  check(true, 'C: 2ª aba na mesma pasta abre SOMENTE LEITURA');
  await page2.close();

  // recarregar de novo: nada a recuperar
  await page.reload();
  await page.getByTestId('start-screen').waitFor();
  await openOpfs(page, name);
  await page.waitForTimeout(500);
  check(
    (await page.getByTestId('dialog-recovery').count()) === 0,
    'C: depois de gravar, reabrir não oferece recuperar',
  );
  const http404 = [...problems, ...problems2].filter((p) => /HTTP 404/.test(p));
  check(http404.length === 0, `C: nenhum 404 (imagem não gravada servida pelo blob:) ${http404.join(' | ')}`);
  check(
    problems.length + problems2.length === 0,
    `C: 0 erros de console/HTTP (${[...problems, ...problems2].join(' | ')})`,
  );
  report['C'] = { asset, saveMs: round(saved.ms), files: Object.keys(files).length };
  await page.close();
}

// ---------------------------------------------------------------------------------------------
// D. O uid nascendo fora do Salvar: Concluir migração antes de gravar, queda e Salvar como
// ---------------------------------------------------------------------------------------------

interface DocInfo {
  id: string | null;
  dirty: boolean;
  notes: string;
  readOnly: string | null;
  migrating: boolean;
}

const docInfo = (page: Page): Promise<DocInfo> =>
  page.evaluate(() => {
    const s = (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
      doc: { project: { id: string }; slides: Record<string, { notes?: string }> } | null;
      isDirty(): boolean;
      view: { ext: Record<string, unknown> };
    };
    const io = (s.view.ext['io'] ?? {}) as { readOnly?: string | null; migrating?: boolean };
    return {
      id: s.doc?.project.id ?? null,
      dirty: s.isDirty(),
      notes: s.doc?.slides['demo.s256']?.notes ?? '',
      readOnly: io.readOnly ?? null,
      migrating: !!io.migrating,
    };
  });

/** Chaves do diário no IndexedDB (entradas e bytes). */
function journalKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const req = indexedDB.open('novelo-editor');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('journal')) return done([]);
          const keys = db.transaction('journal', 'readonly').objectStore('journal').getAllKeys();
          keys.onsuccess = () => {
            done(keys.result.map(String));
            db.close();
          };
        };
        req.onerror = () => done(['?']);
      }),
  );
}

/** Projeto IMPORTADO sintético (a fixture com `import`): "em migração" e nunca gravado pelo editor. */
function syntheticImported(root: string, id: string): string {
  const dir = join(root, id);
  cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Record<string, unknown>;
  project['import'] = {
    profile: 'generic',
    importerVersion: '0.0.0',
    sources: [{ file: 'exemplo.pptx', chapter: 'demo', bytes: 1 }],
  };
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  return dir;
}

async function scenarioD(ctx: BrowserContext, editor: EditorServer, root: string): Promise<void> {
  const id = 'importado-e2e';
  const dir = syntheticImported(root, id);
  const url = `${editor.base}?project=local/${id}`;
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(url);
  const opened = await waitOpened(page);
  const start = await docInfo(page);
  check(
    opened.ok && start.migrating && !existsSync(join(dir, 'editor.json')),
    'D: importado aberto "em migração", sem editor.json (nunca gravado)',
  );

  // 1. Arquivo › Concluir migração ANTES de gravar: pergunta; Cancelar não grava
  await dismissTooltips(page);
  await page.getByTestId('file-tab').click();
  await page.getByTestId('backstage-conclude').click();
  await page.getByTestId('dialog-conclude').waitFor({ timeout: 10_000 });
  await page.screenshot({ path: join(outDir, 'D1-concluir.png') });
  await page.getByTestId('dialog-conclude').getByRole('button', { name: 'Cancelar' }).click();
  await page.waitForTimeout(400);
  check(
    !existsSync(join(dir, 'editor.json')) && (await docInfo(page)).migrating,
    'D1: Concluir migração pergunta antes de gravar; Cancelar não grava nada',
  );
  await page.getByTestId('backstage-conclude').click();
  await page.getByTestId('conclude-confirm').click();
  await page.waitForFunction(
    () =>
      (
        (
          (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
            view: { ext: Record<string, unknown> };
          }
        ).view.ext['io'] as { migrating?: boolean } | undefined
      )?.migrating === false,
  );
  const meta = JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')) as { uid: string; state: string };
  check(meta.state === 'owned', `D1: confirmado → editor.json "owned" (o uid nasceu aqui: ${meta.uid})`);
  await page.screenshot({ path: join(outDir, 'D1-concluido.png') });
  // a pergunta fechou de verdade: a janela não ficou escondida do leitor de tela (`aria-hidden` na raiz)
  // (a pergunta fecha com a animação de saída: espera até 5 s)
  const tClose = performance.now();
  const accessible = await page
    .waitForFunction(() => document.getElementById('root')?.getAttribute('aria-hidden') !== 'true', null, {
      timeout: 5000,
    })
    .then(
      () => true,
      () => false,
    );
  check(
    accessible && (await page.getByRole('button', { name: 'Voltar ao projeto' }).count()) === 1,
    `D1: depois das perguntas, o Backstage continua acessível (sem aria-hidden na raiz; ${Math.round(performance.now() - tClose)} ms)`,
  );
  await page.getByRole('button', { name: 'Voltar ao projeto' }).click({ timeout: 5000 });

  // 2. 2ª aba no mesmo projeto (lê o editor.json → trava pelo uid): SOMENTE LEITURA
  const page2 = await ctx.newPage();
  const problems2 = watchProblems(page2);
  page2.on('dialog', (d) => void d.accept());
  await page2.goto(url);
  await waitOpened(page2);
  await page2.getByTestId('banner-readonly').waitFor({ timeout: 15_000 });
  let before = snapshot(dir);
  await typeNotes(page2, ' (2ª aba)');
  await page2.keyboard.press('Control+b');
  await page2.waitForTimeout(800);
  let after = snapshot(dir);
  check(
    changed(before, after).length === 0,
    'D2: Concluir migração sem gravar → a 2ª aba abre SOMENTE LEITURA e o Ctrl+B dela não grava',
  );
  await page2.close();

  // 3. escrever sem salvar → diário no uid → DERRUBAR a página (sem pagehide) → reabrir recupera
  await typeNotes(page, ' antes da queda');
  await page.waitForTimeout(EDIT_SETTLE_MS + 3600); // diário: 3 s ocioso
  const keys = await journalKeys(page);
  check(
    keys.length === 1 && keys[0] === meta.uid,
    `D3: o diário das alterações não salvas está no uid (${keys.join(', ')})`,
  );
  const crashProblems = problems.length;
  const cdp = await ctx.newCDPSession(page);
  const crashed = page.waitForEvent('crash', { timeout: 15_000 }).then(
    () => true,
    () => false,
  );
  void cdp.send('Page.crash').catch(() => undefined);
  check(await crashed, 'D3: página derrubada (CDP Page.crash, sem pagehide)');
  const page3 = await ctx.newPage();
  const problems3 = watchProblems(page3);
  page3.on('dialog', (d) => void d.accept());
  await page3.goto(url);
  await waitOpened(page3);
  await page3.getByTestId('dialog-recovery').waitFor({ timeout: 15_000 });
  await page3.screenshot({ path: join(outDir, 'D3-recuperar.png') });
  await page3.getByTestId('recovery-apply').click();
  await page3.waitForFunction(() =>
    (
      (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
        doc: { slides: Record<string, { notes?: string }> } | null;
      }
    ).doc?.slides['demo.s256']?.notes?.includes('antes da queda'),
  );
  const recovered = await docInfo(page3);
  check(
    recovered.dirty && recovered.readOnly === null,
    'D3: reabrir oferece "Recuperar…" e devolve o texto não salvo (gravável)',
  );

  // 4. Salvar como (F12) → a cópia leva as alterações; Ctrl+Z além do Salvar como + Ctrl+B mantém o ID
  await dismissTooltips(page3);
  await page3.keyboard.press('F12');
  await page3.getByTestId('save-as').waitFor({ timeout: 10_000 });
  await page3.getByLabel('Nome da cópia').fill('copia-e2e');
  const tSaveAs = performance.now();
  await page3.getByTestId('save-as-run').click();
  await page3.waitForFunction(() => {
    const s = (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
      doc: { project: { id: string } } | null;
      isDirty(): boolean;
    };
    return s.doc?.project.id === 'copia-e2e' && !s.isDirty();
  });
  const saveAsMs = performance.now() - tSaveAs;
  const copyDir = join(root, 'copia-e2e');
  const copyProject = JSON.parse(readFileSync(join(copyDir, 'project.json'), 'utf8')) as { id: string };
  const copyMeta = JSON.parse(readFileSync(join(copyDir, 'editor.json'), 'utf8')) as { uid: string; state: string };
  const section = 'chapters/demo/main.json';
  check(
    copyProject.id === 'copia-e2e' &&
      copyMeta.state === 'owned' &&
      copyMeta.uid !== meta.uid &&
      readFileSync(join(copyDir, section), 'utf8').includes('antes da queda') &&
      !readFileSync(join(dir, section), 'utf8').includes('antes da queda'),
    `D4: Salvar como → cópia com o ID dela, "owned", uid novo e as alterações (só nela) em ${Math.round(saveAsMs)} ms`,
  );
  // o ID da cópia entra SEM entrada na história: o 1º Ctrl+Z desfaz a recuperação (uma edição de verdade)
  const history = (): Promise<{ past: string[]; future: number }> =>
    page3.evaluate(() => {
      const h = (
        (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
          history: { past: { label: string }[]; future: unknown[] };
        }
      ).history;
      return { past: h.past.map((e) => e.label), future: h.future.length };
    });
  const afterSaveAs = await history();
  await dismissTooltips(page3);
  await page3
    .getByRole('button', { name: /^Desfazer/ })
    .first()
    .click();
  const undone = await docInfo(page3);
  const saved = await pressSave(page3);
  const copyAfter = JSON.parse(readFileSync(join(copyDir, 'project.json'), 'utf8')) as { id: string };
  const final = await docInfo(page3);
  const afterSave = await history();
  check(
    !afterSaveAs.past.includes('Salvar como') &&
      undone.id === 'copia-e2e' &&
      !undone.notes.includes('antes da queda') &&
      copyAfter.id === 'copia-e2e' &&
      final.id === 'copia-e2e' &&
      !final.dirty &&
      afterSave.future === 1 &&
      !readFileSync(join(copyDir, section), 'utf8').includes('antes da queda'),
    `D4: depois do Salvar como, o 1º Ctrl+Z desfaz a recuperação (história ${JSON.stringify(afterSaveAs.past)}; ID ${undone.id}) e o Ctrl+B (${saved.last?.status}) grava sem apagar o refazer (${afterSave.future})`,
  );
  await dismissTooltips(page3);
  await page3
    .getByRole('button', { name: /^Refazer/ })
    .first()
    .click();
  const redone = await docInfo(page3);
  const savedAgain = await pressSave(page3);
  check(
    redone.notes.includes('antes da queda') &&
      redone.id === 'copia-e2e' &&
      savedAgain.last?.status === 'saved' &&
      readFileSync(join(copyDir, section), 'utf8').includes('antes da queda') &&
      (JSON.parse(readFileSync(join(copyDir, 'project.json'), 'utf8')) as { id: string }).id === 'copia-e2e',
    'D4: Refazer traz o texto de volta (ID da cópia) e o Ctrl+B o grava na cópia',
  );

  // 5. o ORIGINAL ficou livre (outra aba edita) e não oferece recuperar o que foi para a cópia; a CÓPIA
  //    é desta aba (2ª aba nela = somente leitura, e esta é avisada)
  const page4 = await ctx.newPage();
  const problems4 = watchProblems(page4);
  page4.on('dialog', (d) => void d.accept());
  await page4.goto(url);
  await waitOpened(page4);
  await page4.waitForTimeout(800);
  const orig = await docInfo(page4);
  check(
    orig.readOnly === null &&
      (await page4.getByTestId('banner-readonly').count()) === 0 &&
      (await page4.getByTestId('dialog-recovery').count()) === 0,
    'D5: depois do Salvar como, o ORIGINAL abre em outra aba para EDITAR e sem "Recuperar…"',
  );
  await page4.close();
  const page5 = await ctx.newPage();
  const problems5 = watchProblems(page5);
  page5.on('dialog', (d) => void d.accept());
  await page5.goto(`${editor.base}?project=local/copia-e2e`);
  await waitOpened(page5);
  await page5.getByTestId('banner-readonly').waitFor({ timeout: 15_000 });
  await page3.getByText('também foi aberto em outra aba').waitFor({ timeout: 10_000 });
  check(true, 'D5: 2ª aba na CÓPIA = somente leitura, e a aba que edita a cópia é avisada');
  await page5.close();
  await page3.screenshot({ path: join(outDir, 'D-copia.png') });
  const all = [...problems.slice(0, crashProblems), ...problems2, ...problems3, ...problems4, ...problems5];
  check(all.length === 0, `D: 0 erros de console/HTTP (${all.join(' | ')})`);
  report['D'] = { uid: meta.uid, journalKeys: keys, saveAsMs: Math.round(saveAsMs), undoneId: undone.id };
  await page3.close();
}

// ---------------------------------------------------------------------------------------------
// R. Recarregar/navegar ANTES dos 3 s ociosos: o diário chega mesmo assim
// ---------------------------------------------------------------------------------------------

/** Chaves da reserva síncrona do diário no `localStorage` (`withStash`). */
const stashKeys = (page: Page): Promise<string[]> =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('novelo.journal:')));

/**
 * Recarregar (ou ir a outro endereço) logo depois de escrever, ANTES dos 3 s ociosos do diário: o
 * IndexedDB começado no `pagehide` morre com o documento. O diário agora começa já no `beforeunload` (a
 * página vive enquanto o navegador pergunta "Sair do site?") e, além dele, vai uma reserva síncrona para o
 * `localStorage`. `reload-sem-indexeddb`: a gravação no IndexedDB da página que sai FALHA (o `put` do
 * banco é trocado por um que lança, só nela) — o caso em que a transação não termina: quem salva é a
 * RESERVA (a reabertura acha o banco vazio e a reserva cheia). Fechar a aba e recarregar depois dos 3 s
 * são os controles.
 * Contexto novo por modo (banco e reserva vazios).
 */
async function scenarioR(
  browser: Awaited<ReturnType<typeof launchEdge>>,
  editor: EditorServer,
  root: string,
): Promise<void> {
  const id = 'recarregar-e2e';
  cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), join(root, id), { recursive: true });
  const url = `${editor.base}?project=local/${id}`;
  const rows: unknown[] = [];
  const modes = [
    ['reload', 1200],
    ['reload', 2000],
    ['goto-blank', 1200],
    ['close', 1200],
    ['reload-sem-indexeddb', 1200],
    ['reload', 3600],
  ] as const;
  for (const [mode, waitMs] of modes) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    let page = await ctx.newPage();
    const watched = [watchProblems(page)];
    let asked = 0;
    page.on('dialog', (d) => {
      asked++;
      void d.accept();
    });
    await page.goto(url);
    await waitOpened(page);
    const mark = ` [${mode}-${waitMs}]`;
    await typeNotes(page, mark);
    if (mode === 'reload-sem-indexeddb')
      await page.evaluate(() =>
        Object.defineProperty(IDBObjectStore.prototype, 'put', {
          value() {
            throw new DOMException('bloqueado pelo teste', 'InvalidStateError');
          },
        }),
      );
    await page.waitForTimeout(waitMs);
    const dirty = await isDirty(page);
    const before = await journalKeys(page);
    if (mode === 'reload' || mode === 'reload-sem-indexeddb') await page.reload();
    else if (mode === 'goto-blank') {
      await page.goto('about:blank');
      await page.goto(url);
    } else {
      // com `runBeforeUnload` o `close` não espera a aba fechar (a pergunta "Sair do site?" vem antes):
      // abrir a nova antes disso a deixaria SOMENTE LEITURA (a trava ainda é da aba que está fechando)
      const closed = page.waitForEvent('close', { timeout: 15_000 }).then(
        () => true,
        () => false,
      );
      await page.close({ runBeforeUnload: true });
      if (!(await closed)) watched.push(['a aba não fechou em 15 s']);
      page = await ctx.newPage();
      watched.push(watchProblems(page));
      page.on('dialog', (d) => void d.accept());
      await page.goto(url);
    }
    await waitOpened(page);
    const offered = await page
      .getByTestId('dialog-recovery')
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    const after = { journal: await journalKeys(page), stash: await stashKeys(page) };
    const readOnly = await page.evaluate(
      () =>
        (
          (
            (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
              view: { ext: Record<string, unknown> };
            }
          ).view.ext['io'] as { readOnly?: string | null } | undefined
        )?.readOnly ?? null,
    );
    let recovered = false;
    if (offered) {
      if (mode === 'reload' && waitMs === 1200) await page.screenshot({ path: join(outDir, 'R-recuperar.png') });
      await page.getByTestId('recovery-apply').click();
      recovered = await page
        .waitForFunction(
          (m) =>
            (
              (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
                doc: { slides: Record<string, { notes?: string }> } | null;
              }
            ).doc?.slides['demo.s256']?.notes?.includes(m) ?? false,
          mark,
          { timeout: 10_000 },
        )
        .then(
          () => true,
          () => false,
        );
    }
    const problems = watched.flat();
    rows.push({ mode, waitMs, dirty, asked, journalBefore: before.length, ...after, readOnly, offered, recovered });
    check(
      dirty &&
        offered &&
        recovered &&
        problems.length === 0 &&
        (mode !== 'reload-sem-indexeddb' || (after.journal.length === 0 && after.stash.length === 1)),
      `R: ${mode} ${waitMs} ms depois de escrever (diário no banco antes: ${before.length}; depois: banco ${after.journal.length}, reserva ${after.stash.length}; perguntas do navegador ${asked}) → "Recuperar…" oferecido (${offered}) e o texto volta (${recovered})${readOnly ? ' [SOMENTE LEITURA]' : ''} (${problems.join(' | ')})`,
    );
    await ctx.close();
  }
  report['R'] = rows;
}

// ---------------------------------------------------------------------------------------------
// I. Janela Informações: "Concluir migração" não perde o que foi digitado
// ---------------------------------------------------------------------------------------------

async function scenarioI(ctx: BrowserContext, editor: EditorServer, root: string): Promise<void> {
  const id = 'informacoes-e2e';
  const dir = syntheticImported(root, id);
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${editor.base}?project=local/${id}`);
  await waitOpened(page);
  await dismissTooltips(page);
  // a JANELA (comando file.info pela Pesquisa de comandos), não a página do Backstage
  await page.getByLabel('Pesquisar comandos').click();
  await page.keyboard.type('Informações');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  const info = page.getByTestId('dialog-info');
  await info.waitFor({ timeout: 10_000 });
  await info.getByLabel('Título', { exact: true }).fill('Título digitado');
  await info.getByLabel('Versão', { exact: true }).fill('9.9');
  await info.getByRole('button', { name: 'Concluir migração' }).click();
  await page.getByTestId('conclude-confirm').click({ timeout: 10_000 });
  await page.waitForFunction(
    () =>
      (
        (
          (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
            view: { ext: Record<string, unknown> };
          }
        ).view.ext['io'] as { migrating?: boolean } | undefined
      )?.migrating === false,
  );
  await info.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  const title = await info.getByLabel('Título', { exact: true }).inputValue();
  const version = await info.getByLabel('Versão', { exact: true }).inputValue();
  const meta = JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')) as { state: string };
  check(
    title === 'Título digitado' && version === '9.9' && meta.state === 'owned',
    `I: "Concluir migração" na janela Informações → "owned" e a janela volta com o que foi digitado ('${title}', '${version}')`,
  );
  await page.screenshot({ path: join(outDir, 'I-informacoes.png') });
  await info.getByLabel('Título', { exact: true }).fill('Título final');
  await page.getByTestId('info-ok').click();
  await page.waitForTimeout(400);
  const saved = await pressSave(page);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { title: string; version?: string };
  const labels = await page.evaluate(() =>
    (
      (window as unknown as W).__vnboboEditor.store.getState() as unknown as {
        history: { past: { label: string }[] };
      }
    ).history.past.map((e) => e.label),
  );
  check(
    project.title === 'Título final' && project.version === '9.9' && labels.at(-1) === 'Informações do projeto',
    `I: OK = 1 entrada ('${labels.at(-1)}') e o Ctrl+B (${saved.last?.status}) grava o título e a versão`,
  );
  check(problems.length === 0, `I: 0 erros de console/HTTP (${problems.join(' | ')})`);
  await page.close();
}

// ---------------------------------------------------------------------------------------------

/**
 * O build servido por um PROCESSO PRÓPRIO (`e2e/E02-server.ts`, como o lançador e o `npm run dev`): a
 * parte A mede o Salvar sem disputar a CPU com o Playwright e o pipeline de imagens deste processo.
 */
async function startChildServer(dist: string, options: unknown): Promise<EditorServer> {
  const child = spawn(
    process.execPath,
    [join(import.meta.dirname, 'E02-server.ts'), '--dist', dist, '--options', JSON.stringify(options)],
    { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true },
  );
  const base = await new Promise<string>((done, fail) => {
    let out = '';
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString();
      const m = /VNBOBO_READY (\S+)/.exec(out);
      if (m) done(m[1] as string);
    });
    child.once('exit', (code) => fail(new Error(`o servidor do editor saiu (${code})`)));
  });
  return {
    base,
    mode: 'build',
    close: () =>
      new Promise<void>((done) => {
        const timer = setTimeout(() => {
          child.kill();
          done();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          done();
        });
        child.stdin.end();
      }),
  };
}

const load0 = await machineLoad();
report['loadBefore'] = load0;
console.log(`carga da máquina: ${load0} %`);
const copy = hasLocal ? copyLocalProject('subteste') : null;
const projectsRoot = copy ? dirname(copy.dir) : mkdtempSync(join(tmpdir(), 'vnbobo-e02-projects-'));
const server = copy?.server ?? { roots: { local: projectsRoot } };
const browser = await launchEdge({ headed: HEADED });
const editors: EditorServer[] = [];
try {
  const build = await startEditor({ build: true, server });
  editors.push(build);
  report['buildMs'] = Math.round(build.buildMs ?? 0);
  const leaks = build.outDir ? scanBuild(build.outDir) : [];
  check(leaks.length === 0, `texto interno no JS do build: ${leaks.length}`);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  if (ONLY.has('A')) {
    const own = INPROC || !build.outDir ? null : await startChildServer(build.outDir, server);
    if (own) editors.push(own);
    report['serverA'] = own ? 'processo próprio (e2e/E02-server.ts)' : 'vite preview neste processo';
    await scenarioA(ctx, own ?? build, copy);
  }
  if (ONLY.has('B')) await scenarioB(ctx, build, projectsRoot, browser);
  await ctx.close();
  if (ONLY.has('D')) {
    // projetos SINTÉTICOS numa pasta própria; contexto novo (IndexedDB vazio — o diário é conferido)
    const rootD = mkdtempSync(join(tmpdir(), 'vnbobo-e02-d-'));
    let ownD: EditorServer | null = null;
    try {
      if (!build.outDir) throw new Error('D precisa do build de produção');
      ownD = await startChildServer(build.outDir, { roots: { local: rootD } });
      const ctxD = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      await scenarioD(ctxD, ownD, rootD);
      await ctxD.close();
    } finally {
      await ownD?.close();
      rmSync(rootD, { recursive: true, force: true });
    }
  }
  if (ONLY.has('R') || ONLY.has('I')) {
    // projetos SINTÉTICOS numa pasta própria (build de produção, processo próprio)
    const rootR = mkdtempSync(join(tmpdir(), 'vnbobo-e02-r-'));
    let ownR: EditorServer | null = null;
    try {
      if (!build.outDir) throw new Error('R/I precisam do build de produção');
      ownR = await startChildServer(build.outDir, { roots: { local: rootR } });
      if (ONLY.has('R')) await scenarioR(browser, ownR, rootR);
      if (ONLY.has('I')) {
        const ctxI = await browser.newContext({ viewport: { width: 1366, height: 768 } });
        await scenarioI(ctxI, ownR, rootR);
        await ctxI.close();
      }
    } finally {
      await ownR?.close();
      rmSync(rootR, { recursive: true, force: true });
    }
  }
  if (ONLY.has('C')) {
    const dev = await startEditor({ build: false, server });
    editors.push(dev);
    const ctxC = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await scenarioC(ctxC, dev);
    await ctxC.close();
  }
} catch (e) {
  failures.push(`erro: ${(e as Error).stack ?? String(e)}`);
  console.error(e);
} finally {
  await browser.close();
  for (const e of editors) await e.close();
  report['loadAfter'] = await machineLoad();
  report['failures'] = failures;
  writeFileSync(join(outDir, 'E02.json'), `${JSON.stringify(report, null, 2)}\n`);
  copy?.cleanup();
  if (!copy) rmSync(projectsRoot, { recursive: true, force: true });
}
console.log(failures.length ? `\nE02: ${failures.length} FALHA(S)` : '\nE02: tudo verde');
console.log(`relatório: ${join(outDir, 'E02.json')}`);
process.exit(failures.length ? 1 : 0);
