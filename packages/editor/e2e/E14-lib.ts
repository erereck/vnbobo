/**
 * Apoio dos cenários de ACEITAÇÃO do E14 (PLANO_F4, seção E14) no MICROSOFT EDGE — sobre `e2e/support.ts` (BUILD DE
 * PRODUÇÃO, porta livre, cópias em pasta temporária). O que os roteiros do E14 têm em comum:
 *
 * - `Report`: verificações com nome/detalhe, medidas, a carga da máquina e o JSON de saída em
 *   `local/.cache/editor/E14/<roteiro>[-<n>].json`;
 * - um CONTADOR de ações de interface dentro da página (clique/toque ou tecla de comando — o texto digitado não
 *   conta), como o do E15: é o que a pessoa faz (as 20 falas, as tarefas dos novatos);
 * - o store pelo gancho de teste (`__vnboboEditor`) só para LER/conferir — as ações do roteiro são cliques e teclas
 *   de verdade (Playwright), menos onde o comentário diz que é um atalho de teste;
 * - faixa/palco: abas da FAIXA, comando por `data-command`, desenhar uma forma, Ctrl+K pela janela Link;
 * - disco: valida o que foi gravado (formato, integridade, `@vnbobo/verify`);
 * - sites publicados: abrir e jogar (Edge e Android emulado 800 × 360 com toque).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, relative } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { hasBlockingIssues, verifyProject, type VerifyReport } from '@vnbobo/verify';
import { outDirFor, watchProblems } from './support.ts';

export const E14_OUT = outDirFor('E14');

/** Arquivos OPCIONAIS da persistência (404 esperado num projeto novo ou numa cópia). */
export const OPTIONAL_404 = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

/** Verificações e medidas de um roteiro (o JSON de saída). */
export class Report {
  readonly checks: Check[] = [];
  readonly data: Record<string, unknown> = {};
  readonly startedAt = new Date().toISOString();
  private readonly t0 = performance.now();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  check(ok: boolean, name: string, detail?: unknown): boolean {
    const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 2000) } : {}) });
    console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d && !ok ? ` — ${d.slice(0, 400)}` : ''}`);
    return ok;
  }
  set(key: string, value: unknown): void {
    this.data[key] = value;
  }
  get failed(): Check[] {
    return this.checks.filter((c) => !c.ok);
  }
  /** Grava `<E14>/<arquivo>.json` e devolve o resumo. */
  write(file = this.name): { ok: boolean; passed: number; total: number; path: string } {
    const path = join(E14_OUT, `${file}.json`);
    const out = {
      name: this.name,
      startedAt: this.startedAt,
      wallMs: Math.round(performance.now() - this.t0),
      ok: this.failed.length === 0,
      passed: this.checks.length - this.failed.length,
      total: this.checks.length,
      checks: this.checks,
      data: this.data,
    };
    writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
    return { ok: out.ok, passed: out.passed, total: out.total, path };
  }
}

/** Carga da CPU da máquina (%), amostrada em `ms` (outros agentes rodam em paralelo). */
export async function machineLoad(ms = 1000): Promise<number> {
  const a = cpus().map((c) => c.times);
  await new Promise((r) => setTimeout(r, ms));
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

export const p95 = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * 0.95) - 1))] ?? 0;
};
export const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};
export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** `#RRGGBB[AA]` ou `rgb(a)(r, g, b…)` (o `getComputedStyle`) → RGB 0..255; `null` se não entender. */
function rgbOf(color: string): [number, number, number] | null {
  const h = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(color.trim());
  if (h) return [parseInt(h[1]!, 16), parseInt(h[2]!, 16), parseInt(h[3]!, 16)];
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * Razão de contraste da WCAG 2 entre duas cores (1..21; texto comum legível ≥ 4,5). O verificador da W7 achou o
 * placar preto no slide escuro (~1,2:1) que o roteiro dava por "visível" só pelo `textContent`.
 */
export function contrastRatio(a: string, b: string): number {
  const lum = (c: string): number => {
    const rgb = rgbOf(c) ?? [0, 0, 0];
    const lin = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const [x, y] = [lum(a), lum(b)];
  return round1((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05));
}

// ---------------------------------------------------------------------------
// Store pelo gancho de teste (LEITURA; as ações são cliques e teclas)
// ---------------------------------------------------------------------------

/** Roda `fn(state, arg)` (texto de função) na página com o estado do store. */
export function st<T>(page: Page, fn: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    ({ fn, arg }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      return new Function('s', 'arg', `return (${fn})(s, arg);`)(s, arg) as unknown;
    },
    { fn, arg },
  ) as Promise<T>;
}

export type Json = Record<string, unknown>;
export const slideIds = (page: Page): Promise<string[]> =>
  st(page, '(s) => s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides))');
export const slideJson = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id] ?? null))', id);
export const selection = (page: Page): Promise<{ slide: string | null; slides: string[]; objects: string[] }> =>
  st(page, '(s) => JSON.parse(JSON.stringify(s.selection))');
export const lastMessage = (page: Page): Promise<string> => st(page, '(s) => s.messages.at(-1)?.text ?? ""');
export const projectJson = (page: Page): Promise<Json> => st(page, '(s) => JSON.parse(JSON.stringify(s.doc.project))');
export const isDirty = (page: Page): Promise<boolean> => st(page, '(s) => s.isDirty()');

/** Descarrega a edição pendente (gancho de teste; não é ação da pessoa). */
export const flush = (page: Page): Promise<void> => st(page, '(s) => { s.flushPending(); }');

/** Espera a gravação terminar (documento limpo e nada gravando). */
export async function waitSaved(page: Page, timeoutMs = 120_000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ok = await st<boolean>(page, '(s) => !s.isDirty() && !(s.view.ext["io"] && s.view.ext["io"].saving)');
    if (ok) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

/** Espera o palco mostrar o slide. */
export async function waitStage(page: Page, slide: string, timeoutMs = 30_000): Promise<void> {
  await page.waitForFunction(
    (id) => !!document.querySelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`),
    slide,
    { timeout: timeoutMs },
  );
}

/**
 * Seleciona um slide pelo store (atalho de TESTE — o roteiro diz quando a pessoa clicaria na miniatura) e põe o
 * foco do editor no palco.
 */
export async function selectSlide(page: Page, slide: string, objects: string[] = []): Promise<void> {
  await st(
    page,
    '(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: a.objects }); s.setView({ focus: "canvas" }); }',
    { slide, objects },
  );
  await waitStage(page, slide);
}

/** Clica na miniatura do slide (rola a faixa até ela, como a pessoa faria com a roda do mouse). */
export async function clickThumb(page: Page, slide: string): Promise<void> {
  const loc = page.locator(`[data-testid="thumbnails"] [data-slide="${slide}"]`).first();
  if (!(await loc.count())) {
    await st(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', slide);
    await page.waitForTimeout(200);
  }
  await loc.scrollIntoViewIfNeeded();
  await loc.click();
  await waitStage(page, slide);
}

// ---------------------------------------------------------------------------
// Contador de ações da interface (dentro da página)
// ---------------------------------------------------------------------------

/**
 * Conta, na CAPTURA da janela, cada clique/toque e cada tecla de COMANDO (Enter, Esc, Tab, F-teclas, Ctrl/Alt+…);
 * o texto digitado, Backspace/Delete e setas não contam (igual ao contador do E15).
 */
export async function installCounter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __e14: { n: number; log: string[] } };
    if (w.__e14) return;
    w.__e14 = { n: 0, log: [] };
    const mods = new Set(['Control', 'Shift', 'Alt', 'Meta']);
    window.addEventListener(
      'keydown',
      (e) => {
        if (mods.has(e.key) || e.repeat) return;
        const command = e.ctrlKey || e.altKey || e.metaKey || e.key.length > 1;
        if (!command || e.key === 'Backspace' || e.key === 'Delete' || e.key.startsWith('Arrow')) return;
        w.__e14.n++;
        w.__e14.log.push(
          [e.ctrlKey ? 'Ctrl+' : '', e.altKey ? 'Alt+' : '', e.shiftKey ? 'Shift+' : '', e.key].join(''),
        );
      },
      { capture: true },
    );
    window.addEventListener(
      'pointerdown',
      (e) => {
        w.__e14.n++;
        w.__e14.log.push(e.pointerType === 'touch' ? 'toque' : e.button === 2 ? 'botão direito' : 'clique');
      },
      { capture: true },
    );
  });
}

export const actionCount = (page: Page): Promise<{ n: number; log: string[] }> =>
  page.evaluate(() => {
    const w = window as unknown as { __e14?: { n: number; log: string[] } };
    return { n: w.__e14?.n ?? 0, log: [...(w.__e14?.log ?? [])] };
  });

/** Mede uma TAREFA: ações de interface (contador) e tempo de parede. */
export async function task<T>(
  page: Page,
  fn: () => Promise<T>,
): Promise<{ result: T; actions: number; keys: string[]; ms: number }> {
  const a = await actionCount(page);
  const t0 = performance.now();
  const result = await fn();
  const ms = performance.now() - t0;
  const b = await actionCount(page);
  return { result, actions: b.n - a.n, keys: b.log.slice(a.log.length), ms: Math.round(ms) };
}

// ---------------------------------------------------------------------------
// Faixa e palco
// ---------------------------------------------------------------------------

/** Aba da FAIXA (não as da área de baixo). */
export async function ribbonTab(page: Page, name: string): Promise<void> {
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: name }).first().click();
}

export const visible = (page: Page, sel: string) => page.locator(`${sel}:visible`).first();

/** Aba da faixa + botão do comando (`data-command`). */
export async function ribbonCommand(page: Page, tabName: string, command: string): Promise<void> {
  await ribbonTab(page, tabName);
  await visible(page, `[data-command="${command}"]`).click();
}

/** pt do slide → px da tela (palco do editor). */
export async function toClient(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ x, y }) => {
      const r = document
        .querySelector('[data-testid="slide-canvas"] [data-testid="slide-page"]')!
        .getBoundingClientRect();
      const k = r.width / 960;
      return { x: r.left + x * k, y: r.top + y * k };
    },
    { x, y },
  );
}

export async function dragScreen(page: Page, p: { x: number; y: number }, q: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 });
  await page.mouse.move(q.x, q.y, { steps: 4 });
  await page.mouse.up();
}

export async function dragOnStage(page: Page, a: [number, number], b: [number, number]): Promise<void> {
  await dragScreen(page, await toClient(page, ...a), await toClient(page, ...b));
}

/** Inserir › Formas › `preset` e arrastar de `a` a `b` (pt). Devolve o ID do objeto novo. */
export async function drawShape(page: Page, preset: string, a: [number, number], b: [number, number]): Promise<string> {
  await ribbonTab(page, 'Inserir');
  await visible(page, '[data-control="insert.shapes"]').click();
  await page.locator(`[data-shape="${preset}"]`).first().click();
  await dragOnStage(page, a, b);
  return st<string>(page, '(s) => s.selection.objects[0]');
}

/** Janela Link aberta (Ctrl+K ou Inserir › Link): busca → linha do slide (ou relativo) → OK. */
export async function pickInLinkDialog(page: Page, pick: { query?: string; slide?: string; relative?: string }) {
  const dialog = page.getByTestId('link-dialog');
  await dialog.waitFor();
  if (pick.relative) {
    await dialog.getByRole('option', { name: pick.relative, exact: true }).click();
  } else {
    if (pick.query) await dialog.getByLabel('Procurar slide').fill(pick.query);
    await dialog.locator(`[data-slide="${pick.slide}"]`).first().click();
  }
  await dialog.getByTestId('link-ok').click();
  await dialog.waitFor({ state: 'detached' });
}

/** Clica no objeto do palco pelo centro da caixa dele na tela. */
export async function clickObject(page: Page, id: string, opts: { double?: boolean } = {}): Promise<void> {
  const box = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`).first().boundingBox();
  if (!box) throw new Error(`objeto ${id} fora do palco`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (opts.double) await page.mouse.dblclick(x, y);
  else await page.mouse.click(x, y);
}

// ---------------------------------------------------------------------------
// Disco
// ---------------------------------------------------------------------------

export interface DiskCheck {
  project: Project;
  sections: SectionFile[];
  errors: string[];
  verify: VerifyReport;
  blocking: boolean;
}

/** Lê e confere um projeto gravado: formato, integridade e `@vnbobo/verify` (sem bloqueio). */
export function checkDisk(dir: string): DiskCheck {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const errors: string[] = [];
  const pr = validateProject(project);
  if (!pr.ok) errors.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of sections) {
    // (o "Novela visual" do Novo projeto sai na camada de VN desde a V03: as falas são vinculadas)
    const r = validateSectionFile(f, { f5: 'accept' });
    if (!r.ok) errors.push(...r.errors.map((e) => `${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(project, sections)) if (i.severity === 'error') errors.push(i.message);
  const fileList = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = join(d, n);
      return statSync(p).isDirectory() ? fileList(p) : [relative(dir, p).replaceAll('\\', '/')];
    });
  const verify = verifyProject(project, sections, {
    files: new Set(fileList(dir)),
    freeFontFamilies: Object.keys(WEB_FONTS),
  });
  errors.push(...verify.issues.filter((i) => i.severity === 'error').map((i) => `${i.code}: ${i.message}`));
  return { project, sections, errors, verify, blocking: hasBlockingIssues(verify) };
}

// ---------------------------------------------------------------------------
// Mídia sintética (nada dos jogos)
// ---------------------------------------------------------------------------

/** WAV PCM 16 bits mono 8 kHz com `ms` de um tom de 440 Hz (o mesmo do cenário do E08). */
export function makeWav(ms: number): Buffer {
  const rate = 8000;
  const n = Math.round((rate * ms) / 1000);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// ---------------------------------------------------------------------------
// Site publicado
// ---------------------------------------------------------------------------

export const ANDROID = {
  viewport: { width: 800, height: 360 },
  deviceScaleFactor: 2.75,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
} as const;

type PlayerHook = {
  __vnbobo: {
    ready: Promise<void>;
    slide(): string | null;
    screen?(): string;
    errors(): string[];
    objectPoint?(id: string): { x: number; y: number } | null;
    game(): { state: { vars: Record<string, unknown>; bgm?: unknown } } | null;
  };
};

/** Página do jogo publicado aberta (Edge de mesa ou Android emulado), com ajudantes de toque. */
export interface SitePage {
  page: Page;
  problems: string[];
  close(): Promise<void>;
  tap(x: number, y: number): Promise<void>;
  /** Toca no centro do palco (fala: o 1º completa o typewriter). */
  tapStage(): Promise<void>;
  tapObject(id: string): Promise<boolean>;
  slide(): Promise<string | null>;
  until(slide: string, timeoutMs?: number): Promise<boolean>;
  vars(): Promise<Record<string, unknown>>;
  errors(): Promise<string[]>;
}

export async function openSite(browser: Browser, url: string, mobile: boolean): Promise<SitePage> {
  const ctx = await browser.newContext(mobile ? ANDROID : { viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  await page.goto(url);
  await page.waitForFunction(() => (window as unknown as Partial<PlayerHook>).__vnbobo !== undefined, null, {
    timeout: 30_000,
  });
  await page.evaluate(() => (window as unknown as PlayerHook).__vnbobo.ready);
  const tap = async (x: number, y: number): Promise<void> => {
    if (mobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  const slide = (): Promise<string | null> => page.evaluate(() => (window as unknown as PlayerHook).__vnbobo.slide());
  return {
    page,
    problems,
    close: () => ctx.close(),
    tap,
    async tapStage() {
      const r = await page.evaluate(() => {
        const b = document.querySelector('.nv-slide')?.getBoundingClientRect();
        return b ? { x: b.left + b.width / 2, y: b.top + b.height * 0.4 } : null;
      });
      if (r) await tap(r.x, r.y);
    },
    async tapObject(id) {
      const pt = await page.evaluate((x) => (window as unknown as PlayerHook).__vnbobo.objectPoint?.(x) ?? null, id);
      if (!pt) return false;
      await tap(pt.x, pt.y);
      return true;
    },
    slide,
    async until(want, timeoutMs = 20_000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) {
        if ((await slide()) === want) return true;
        await page.waitForTimeout(80);
      }
      return false;
    },
    vars: () => page.evaluate(() => ({ ...((window as unknown as PlayerHook).__vnbobo.game()?.state.vars ?? {}) })),
    errors: () => page.evaluate(() => (window as unknown as PlayerHook).__vnbobo.errors()),
  };
}

/** "Toque para jogar" → tela de título → "Novo jogo" (o caminho do jogador). */
export async function startNewGame(site: SitePage): Promise<void> {
  const vp = site.page.viewportSize()!;
  await site.tap(vp.width / 2, vp.height / 2);
  await site.page.waitForFunction(() => (window as unknown as PlayerHook).__vnbobo.screen?.() === 'title', null, {
    timeout: 30_000,
  });
  const box = await site.page.getByRole('button', { name: 'Novo jogo' }).boundingBox();
  if (!box) throw new Error('sem o botão Novo jogo');
  await site.tap(box.x + box.width / 2, box.y + box.height / 2);
}
