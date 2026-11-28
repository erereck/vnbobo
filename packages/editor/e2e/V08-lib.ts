/**
 * Apoio dos cenários de ACEITAÇÃO da F5 (docs/PLANO_F5.md, V08) no MICROSOFT EDGE — sobre `e2e/support.ts` (build de
 * PRODUÇÃO, porta livre, cópias em pasta temporária) e `e2e/E14-lib.ts` (contador de ações, leitura do store, disco,
 * sites). O que os roteiros da V08 têm em comum:
 *
 * - `V08Report`: verificações com nome/detalhe, medidas e a carga da máquina, gravadas em
 *   `local/.cache/editor/V08/<roteiro>.json` (privado; sem `local/`, na pasta temporária);
 * - `hook(page, área, nome, …)`: os ganchos de DIAGNÓSTICO das tarefas (`__vnboboEditor.link`/`speech`/`layouts`/
 *   `compact`) — só LEEM o documento (as ações dos roteiros são cliques e teclas de verdade);
 * - `lineFamilies(page)`: as falas do documento pelo cru (layout da cadeia, base, bytes do JSON canônico, objetos
 *   próprios) — para contar "0 objetos de palco copiados" e "≤ 600 bytes por fala";
 * - `waitLoaded(page)`: o projeto INTEIRO carregado (as seções chegam aos poucos).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { machineLoad, st } from './E14-lib.ts';
import { outDirFor } from './support.ts';

export const V08_OUT = outDirFor('V08');

/** Arquivos OPCIONAIS da persistência (404 esperado num projeto novo ou numa cópia). */
export const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

export interface V08Check {
  name: string;
  ok: boolean;
  detail?: string;
}

export class V08Report {
  readonly checks: V08Check[] = [];
  readonly data: Record<string, unknown> = {};
  readonly startedAt = new Date().toISOString();
  private readonly t0 = performance.now();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  check(ok: boolean, name: string, detail?: unknown): boolean {
    const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 4000) } : {}) });
    console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d && !ok ? ` — ${d.slice(0, 600)}` : ''}`);
    return ok;
  }
  set(key: string, value: unknown): void {
    this.data[key] = value;
  }
  get failed(): V08Check[] {
    return this.checks.filter((c) => !c.ok);
  }
  write(): { ok: boolean; passed: number; total: number; path: string } {
    const path = join(V08_OUT, `${this.name}.json`);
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

export { machineLoad };

/** Chama um gancho de diagnóstico (`__vnboboEditor.<área>.<nome>(…)`), esperando a área existir. */
export async function hook<T>(page: Page, area: string, name: string, ...a: unknown[]): Promise<T> {
  await page.waitForFunction(
    (ar) => !!(window as unknown as { __vnboboEditor: Record<string, unknown> }).__vnboboEditor[ar],
    area,
    { timeout: 30_000 },
  );
  return page.evaluate(
    ({ area, name, a }) => {
      const h = (window as unknown as { __vnboboEditor: Record<string, Record<string, (...x: unknown[]) => unknown>> })
        .__vnboboEditor[area];
      if (!h || typeof h[name] !== 'function') throw new Error(`sem o gancho ${area}.${name}`);
      return h[name](...a);
    },
    { area, name, a },
  ) as Promise<T>;
}

/** Espera o projeto INTEIRO carregado (todas as seções no documento, nada carregando). */
export async function waitLoaded(page: Page, timeoutMs = 180_000): Promise<void> {
  await page.waitForFunction(
    () => {
      type Doc = { project: { chapters: { sections: { slides: string[] }[] }[] }; slides: Record<string, unknown> };
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: Doc | null; loading: unknown } } } }
      ).__vnboboEditor.store.getState();
      const doc = s.doc;
      return (
        !!doc &&
        s.loading === null &&
        doc.project.chapters.every((c) => c.sections.every((x) => x.slides.every((id) => !!doc.slides[id])))
      );
    },
    null,
    { timeout: timeoutMs },
  );
}

export const historyLength = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');

/** Uma fala do documento, lida do CRU (o que é gravado). */
export interface LineInfo {
  id: string;
  /** O layout que vale na cadeia (o 1º `layout` subindo pela herança; `null` = nenhum). */
  layout: string | null;
  /** De quem herda (`null` = não herda). */
  from: string | null;
  /** Objetos PRÓPRIOS do slide cru (numa fala vinculada: 0 = nenhum objeto de palco copiado). */
  objects: number;
  /** Chaves de `overrides` e `removed` (0 = "fala sem sobrescrita"). */
  overrides: number;
  removed: number;
  /** Bytes do slide cru no JSON (o `serializeDocument` é este JSON com 2 espaços e `\n` no fim — conferido no disco). */
  bytes: number;
  speaker: string | null;
  text: string;
}

/** As falas (`line`) do documento na ordem da faixa, lidas do cru. */
export function lineFamilies(page: Page): Promise<LineInfo[]> {
  return st<LineInfo[]>(
    page,
    `(s) => {
      const d = s.doc;
      const order = d.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides));
      const layoutOf = (id) => {
        let cur = d.slides[id];
        for (let n = 0; cur && n < 80; n++) {
          if (cur.layout !== undefined) return cur.layout;
          cur = cur.inherits ? d.slides[cur.inherits.from] : undefined;
        }
        return null;
      };
      const enc = new TextEncoder();
      return order.flatMap((id) => {
        const x = d.slides[id];
        if (!x || !x.line) return [];
        return [{
          id,
          layout: layoutOf(id),
          from: x.inherits ? x.inherits.from : null,
          objects: x.objects.length,
          overrides: Object.keys(x.overrides ?? {}).length,
          removed: (x.removed ?? []).length,
          bytes: enc.encode(JSON.stringify(x, null, 2) + '\\n').length,
          speaker: x.line.speaker ?? null,
          text: (x.line.runs ?? []).map((r) => r.text).join(''),
        }];
      });
    }`,
  );
}

/** Ordem da faixa. */
export const stripOrder = (page: Page): Promise<string[]> =>
  st(page, '(s) => s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides))');

/** Abre o Slide Mestre pela faixa (Exibir › Slide Mestre) e espera o palco do layout. */
export async function openMaster(page: Page): Promise<string> {
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Exibir' }).first().click();
  await page.locator('[data-testid="ribbon"] [data-command="view.master"]').first().click();
  const win = page.locator('[data-master-window]');
  await win.waitFor({ timeout: 20_000 });
  await page.locator('[data-master-stage] [data-view="ready"]').first().waitFor({ timeout: 20_000 });
  return (await win.getAttribute('data-master-window')) as string;
}

export async function closeMaster(page: Page): Promise<void> {
  await page.locator('[data-master-close]').click();
  await page.locator('[data-master-window]').waitFor({ state: 'detached', timeout: 10_000 });
}

/** Clica e mede (dentro da página) do `pointerdown` até o documento mudar. */
export async function clickUntilDoc(page: Page, selector: string): Promise<number> {
  await page.evaluate(() => {
    type Store = { getState(): { doc: unknown }; subscribe(fn: (s: { doc: unknown }) => void): () => void };
    const w = window as unknown as { __vnboboEditor: { store: Store }; __v08doc?: Promise<number> };
    const store = w.__vnboboEditor.store;
    const before = store.getState().doc;
    let t0 = 0;
    window.addEventListener('pointerdown', () => (t0 = performance.now()), { capture: true, once: true });
    w.__v08doc = new Promise((done) => {
      const unsub = store.subscribe((s) => {
        if (s.doc === before || !t0) return;
        unsub();
        done(performance.now() - t0);
      });
    });
  });
  await page.locator(selector).first().click();
  return (await page.evaluate(() => (window as unknown as { __v08doc: Promise<number> }).__v08doc)) as number;
}

export const p95 = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * 0.95) - 1))] ?? 0;
};
export const round1 = (n: number): number => Math.round(n * 10) / 10;
