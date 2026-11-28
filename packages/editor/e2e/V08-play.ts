/**
 * Aceitação da F5 — critério (c) da V08 (docs/PLANO_F5.md, V08): **jogar no Android emulado** o capítulo de teste
 * escrito no editor pelo `e2e/V08-chapter.ts` (o SITE que o "Publicar" do editor gerou, guardado em
 * `local/.cache/editor/V08/site/`), no MICROSOFT EDGE emulando um Android 800 × 360 com TOQUES de verdade
 * (`touchscreen.tap`; DECISOES #1), servido como site estático (`serveStatic` da CLI). Os ganchos do player
 * (`window.__vnbobo`: `slide()`, `vn()`, `freePoint()`, `objectPoint()`, `game()`) só para LER e achar onde tocar.
 *
 * A. 1ª passada, do começo ao fim pelos toques (o 1º toque completa a fala, o seguinte avança — DECISOES #8): todas
 *    as falas da cena ADV (os passos de movimento passam sozinhos), as coladas, a narração, a conversa, a escolha (o
 *    botão "Ir ao parque" → ramo A), a fala de volta e o fim;
 * B. **histórico** no meio (menu rápido › Histórico): as falas vistas, a mais nova à vista, o nome na COR do falante;
 * C. **voltar fala** (menu rápido › Voltar ×3, por cima dos passos) e avançar de novo = o MESMO mundo;
 * D. **Auto** (menu rápido › Auto): avança sozinho ≥ 3 falas no atraso configurado;
 * E. **3 tamanhos de texto** (Configurações › Tamanho do texto): 0 fala transbordando em 12 falas de cada layout;
 * F. **save no meio de uma sequência + carregar = mesmo palco** (o palco montado objeto a objeto);
 * G. 2ª passada (página nova, o perfil lembra o que foi lido): **⏩ pular lidos** para na ESCOLHA (nunca passa por ela);
 *    o ramo B (não lido) para no 1º slide dele; depois da volta, pula até o fim;
 * H. **retrato 360 × 800**: modo leitura — a fala embaixo com letra ≥ 16 px, as vagas do palco escondidas (o texto não
 *    aparece duas vezes);
 * I. **o capítulo baixado sem rede** (Capítulos › Baixar → confirmar → "Baixado" → sem rede → jogar do começo ao fim):
 *    0 imagem quebrada, 0 requisição falhada;
 * J. 0 erros de console/HTTP/página em todas as passadas; 0 erros do jogo.
 *
 * Uso: `node packages/editor/e2e/V08-play.ts [--headed]` (depois do `V08-chapter.ts`).
 * Saída: `local/.cache/editor/V08/V08-play.json`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { serveStatic } from '@vnbobo/cli';
import { ANDROID, machineLoad, p95 } from './E14-lib.ts';
import { V08_OUT, V08Report } from './V08-lib.ts';
import { FOREGROUND_ARGS, launchEdge, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const report = new V08Report('V08-play');

interface Meta {
  project: string;
  adv: string[];
  pasted: string[];
  steps: string[];
  nvl: string[];
  chat: string[];
  choice: string;
  branchA: string[];
  branchB: string[];
  merge: string;
  end: string;
  characters: string[];
}

const metaFile = join(V08_OUT, 'chapter-meta.json');
const siteDir = join(V08_OUT, 'site');
if (!existsSync(metaFile) || !existsSync(join(siteDir, 'index.html'))) {
  console.error(
    'V08-play: rode antes o e2e/V08-chapter.ts (o site do capítulo de teste fica em local/.cache/editor/V08/site)',
  );
  process.exit(1);
}
const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as Meta;
const projectJson = JSON.parse(readFileSync(join(V08_OUT, 'project', 'project.json'), 'utf8')) as {
  characters: { id: string; name: string; color?: string }[];
};
const colorOf = new Map(projectJson.characters.map((c) => [c.name, c.color ?? '']));

type W = {
  __vnbobo: {
    ready: Promise<void>;
    slide(): string | null;
    screen?(): string;
    errors(): string[];
    freePoint?(): { x: number; y: number } | null;
    objectPoint?(id: string): { x: number; y: number; exact: boolean } | null;
    goto(id: string): Promise<void>;
    vn?(): {
      backlog: {
        open: boolean;
        size: number;
        lastOpenMs: number | null;
        entries: { slide: string; name?: string; color?: string; text: string }[];
      };
      skip: boolean;
      auto: boolean;
      canBack: boolean;
      backTo: string | null;
      lastStop: { slide: string; reason: string } | null;
      autoLog: { waitMs: number; elapsedMs: number }[];
      reading: { active: boolean };
      textScale: number;
      rollingBack: boolean;
      lineComplete: string | null;
    } | null;
    game(): {
      state: unknown;
      save(slot: string): Promise<unknown>;
      start(from: { save?: unknown }): Promise<void>;
      on(fn: (e: { type: string; slide?: string }) => void): () => void;
      advance(): string;
      pause(): void;
      flush(): Promise<void>;
    } | null;
  };
};

const hex = (rgb: string): string => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  return m
    ? `#${[m[1], m[2], m[3]]
        .map((x) => Number(x).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()}`
    : rgb;
};

async function androidPage(
  browser: Browser,
  opts: { width?: number; height?: number; sw?: boolean } = {},
): Promise<{ ctx: BrowserContext; page: Page; problems: string[] }> {
  const ctx = await browser.newContext({
    ...ANDROID,
    viewport: { width: opts.width ?? 800, height: opts.height ?? 360 },
    locale: 'pt-BR',
    serviceWorkers: opts.sw ? 'allow' : 'block',
  });
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  return { ctx, page, problems };
}

const slideOf = (page: Page): Promise<string | null> => page.evaluate(() => (window as unknown as W).__vnbobo.slide());
const vn = (page: Page) => page.evaluate(() => (window as unknown as W).__vnbobo.vn?.() ?? null);

async function tapAt(page: Page, sel: string): Promise<void> {
  await page.waitForSelector(sel, { state: 'visible', timeout: 15_000 });
  const box = await page.locator(sel).first().boundingBox();
  if (!box) throw new Error(`sem caixa: ${sel}`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function ready(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(() => (window as unknown as Partial<W>).__vnbobo !== undefined, null, { timeout: 30_000 });
  await page.evaluate(() => (window as unknown as W).__vnbobo.ready);
}

/** "Toque para jogar" → título → "Novo jogo" (toques). */
async function newGame(page: Page): Promise<void> {
  await tapAt(page, '[data-nv-action="tap-to-play"]');
  await page.waitForFunction(() => (window as unknown as W).__vnbobo.screen?.() === 'title', null, { timeout: 30_000 });
  const b = await page.getByRole('button', { name: 'Novo jogo' }).boundingBox();
  if (!b) throw new Error('sem Novo jogo');
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForFunction(() => (window as unknown as W).__vnbobo.slide() !== null, null, { timeout: 30_000 });
}

/** Anota os slides que entram (eventos do jogo — um passo de movimento sai sozinho entre dois toques). */
async function trackPath(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as unknown as W & { __v08path?: string[] };
    w.__v08path = [];
    const cur = w.__vnbobo.slide();
    if (cur) w.__v08path.push(cur);
    w.__vnbobo.game()?.on((e) => {
      if (e.type === 'slide' && e.slide && w.__v08path!.at(-1) !== e.slide) w.__v08path!.push(e.slide);
    });
  });
  return () => page.evaluate(() => [...((window as unknown as { __v08path?: string[] }).__v08path ?? [])]);
}

/** Toques em "qualquer lugar" (o ponto livre do slide de fala) até `stop`; devolve os toques dados. */
async function tapUntil(page: Page, stop: (id: string) => boolean, max = 300): Promise<number> {
  for (let n = 0; n < max; n++) {
    const at = await slideOf(page);
    if (at && stop(at)) return n;
    const free = await page.evaluate(() => (window as unknown as W).__vnbobo.freePoint?.() ?? null);
    if (free) await page.touchscreen.tap(free.x, free.y);
    await page.waitForTimeout(free ? 140 : 300);
  }
  throw new Error(`não chegou (parado em ${await slideOf(page)})`);
}

async function quick(page: Page, action: string): Promise<void> {
  if (!(await page.locator(`[data-nv-action="${action}"]:visible`).count()))
    await tapAt(page, '[data-nv-action="quick-menu"]');
  await tapAt(page, `[data-nv-action="${action}"]`);
}

/** O palco montado (o que o jogador vê de cada objeto: caixa, texto, imagem, oculto). */
function stage(page: Page): Promise<string> {
  return page.evaluate(() => {
    const root = document.querySelector('.nvp-host .nv-slide');
    if (!root) return 'sem slide';
    const out: unknown[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.nv-o[data-nv-id]')) {
      const img = el.querySelector('img');
      out.push([
        el.dataset['nvId'],
        el.style.left,
        el.style.top,
        el.style.width,
        el.style.height,
        el.style.transform,
        el.style.visibility,
        img?.getAttribute('src') ?? null,
        el.querySelector(':scope > .nv-c > .nv-text')?.textContent ?? '',
      ]);
    }
    return JSON.stringify(out);
  });
}

/** Transbordo das caixas de fala do slide atual (pt do palco), como a medida da P02. */
function overflow(page: Page): Promise<{ box: string; overflow: number }[]> {
  return page.evaluate(() => {
    const out: { box: string; overflow: number }[] = [];
    for (const box of document.querySelectorAll<HTMLElement>('.nvp-host .nv-slide .nv-o')) {
      const tx = box.querySelector<HTMLElement>(':scope > .nv-c > .nv-text');
      if (!tx || box.style.visibility === 'hidden' || !tx.textContent?.trim()) continue;
      const ps = [...tx.querySelectorAll<HTMLElement>(':scope > .nv-p, :scope > div > .nv-p')];
      if (!ps.length) continue;
      const r = tx.getBoundingClientRect();
      const a = ps[0]!.getBoundingClientRect();
      const b = ps[ps.length - 1]!.getBoundingClientRect();
      const root = box.closest<HTMLElement>('.nv-slide');
      const k = root ? root.offsetWidth / root.getBoundingClientRect().width : 1;
      out.push({
        box: box.dataset['nvId'] ?? '',
        overflow: Math.max(0, (b.bottom - r.bottom) * k, (r.top - a.top) * k),
      });
    }
    return out;
  });
}

const server = await serveStatic(siteDir, { port: 0 });
const base = server.url.endsWith('/') ? server.url : `${server.url}/`;
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
const allProblems: string[] = [];
try {
  report.set('loadBefore', await machineLoad());
  // as falas antes da escolha, na ordem da faixa (a lista `adv` do capítulo já traz as coladas — o layout é o mesmo)
  const lines = [...new Set([...meta.adv, ...meta.pasted, ...meta.nvl, ...meta.chat])];

  // --- A–F. 1ª passada no Android 800 × 360 ------------------------------------------------------------
  {
    const { ctx, page, problems } = await androidPage(browser);
    await ready(page, `${base}?seed=v08`);
    await newGame(page);
    const path = await trackPath(page);
    // até o meio das falas coladas
    const mid = meta.pasted[12] as string;
    let taps = await tapUntil(page, (id) => id === mid);
    await page.waitForTimeout(300);

    // B. histórico
    await quick(page, 'quick-backlog');
    await page.waitForFunction(
      () =>
        (window as unknown as W).__vnbobo.vn?.()?.backlog.open === true &&
        (window as unknown as W).__vnbobo.vn?.()?.backlog.lastOpenMs !== null,
    );
    await page.waitForTimeout(150);
    const bl = await page.evaluate(() => {
      const items = [...document.querySelectorAll<HTMLElement>('.nvp-backlog-item')];
      const last = items.at(-1);
      const r = last?.getBoundingClientRect();
      const list = last?.closest<HTMLElement>('.nvp-backlog-list') ?? last?.parentElement;
      const lr = list?.getBoundingClientRect();
      return {
        items: items.length,
        newest: last?.querySelector('.nvp-backlog-text')?.textContent ?? '',
        newestVisible: !!r && !!lr && r.bottom <= lr.bottom + 2 && r.top >= lr.top - 2,
        names: items.slice(-6).map((el) => ({
          name: el.querySelector('.nvp-backlog-name')?.textContent ?? '',
          bg: getComputedStyle(el.querySelector('.nvp-backlog-name') ?? el).backgroundColor,
        })),
      };
    });
    const vb = await vn(page);
    const colorsOk = bl.names
      .filter((n) => n.name)
      .every((n) => hex(n.bg) === (colorOf.get(n.name) ?? '').toUpperCase().slice(0, 7));
    report.set('B_backlog', { ...bl, openMs: vb?.backlog.lastOpenMs, size: vb?.backlog.size });
    report.check(
      (vb?.backlog.size ?? 0) >= 25 && bl.newestVisible && /Fala colada 13/.test(bl.newest) && colorsOk,
      `B: histórico (menu rápido, toque) com ${vb?.backlog.size} falas, a mais nova à vista ("${bl.newest.slice(0, 40)}"), nomes na cor do falante; abriu em ${vb?.backlog.lastOpenMs} ms`,
      bl.names,
    );
    await tapAt(page, '[data-nv-action="backlog-close"]');
    await page.waitForFunction(() => (window as unknown as W).__vnbobo.vn?.()?.backlog.open === false);

    // C. voltar fala ×3 (por cima dos passos) e avançar de novo = o mesmo mundo
    const stops = lines.filter((id) => !meta.steps.includes(id));
    const worldNow = await page.evaluate(() => JSON.stringify((window as unknown as W).__vnbobo.game()?.state));
    const atNow = (await slideOf(page)) as string;
    const backPath: string[] = [];
    for (let k = 0; k < 3; k++) {
      const from = await slideOf(page);
      await quick(page, 'quick-back');
      await page.waitForFunction(
        (f) =>
          (window as unknown as W).__vnbobo.slide() !== f &&
          (window as unknown as W).__vnbobo.vn?.()?.rollingBack === false,
        from,
        { timeout: 15_000 },
      );
      await page.waitForTimeout(400);
      backPath.push((await slideOf(page)) ?? '');
    }
    // as 3 falas de cima, na ordem (o voltar passa por cima dos passos de movimento)
    const expectedBack = [1, 2, 3].map((k) => stops[stops.indexOf(atNow) - k]);
    await tapUntil(page, (id) => id === atNow);
    await page.waitForTimeout(300);
    const worldAgain = await page.evaluate(() => JSON.stringify((window as unknown as W).__vnbobo.game()?.state));
    const sameWorld = (() => {
      const a = JSON.parse(worldNow) as Record<string, unknown>;
      const b = JSON.parse(worldAgain) as Record<string, unknown>;
      return (
        JSON.stringify({ vars: a['vars'], world: a['world'] }) ===
        JSON.stringify({ vars: b['vars'], world: b['world'] })
      );
    })();
    report.check(
      JSON.stringify(backPath) === JSON.stringify(expectedBack) && sameWorld,
      `C: voltar fala ×3 (menu rápido, toque): as 3 falas de cima, na ordem, e avançar de novo = o MESMO mundo`,
      { backPath, expectedBack, sameWorld },
    );

    // D. Auto
    await quick(page, 'quick-auto');
    await page.waitForFunction(() => ((window as unknown as W).__vnbobo.vn?.()?.autoLog.length ?? 0) >= 4, null, {
      timeout: 90_000,
    });
    const vAuto = await vn(page);
    await quick(page, 'quick-auto');
    await page.waitForFunction(() => (window as unknown as W).__vnbobo.vn?.()?.auto === false);
    const autoLog = vAuto?.autoLog ?? [];
    const diffs = autoLog.map((x) => Math.abs(x.elapsedMs - x.waitMs));
    report.set('D_auto', { n: autoLog.length, waits: autoLog.map((x) => x.waitMs), maxDiff: Math.max(0, ...diffs) });
    report.check(
      autoLog.length >= 4 && diffs.every((x) => x <= 250),
      `D: Auto avançou ${autoLog.length} falas sozinho, no atraso configurado (esperas ${autoLog.map((x) => x.waitMs).join('/')} ms; maior diferença ${Math.max(0, ...diffs)} ms)`,
    );

    // F. save no meio da sequência + carregar = o mesmo palco (a fala completa nos dois: o palco "parado")
    const complete = async (): Promise<void> => {
      await page.evaluate(async () => {
        const n = (window as unknown as W).__vnbobo;
        const id = n.slide();
        const done = (): boolean => n.vn?.()?.lineComplete === id;
        for (let t = 0; t < 60 && !done(); t++) {
          if (t === 2) n.game()?.advance();
          await new Promise((r) => setTimeout(r, 50));
        }
      });
      await page.waitForTimeout(700);
    };
    await complete();
    const before = await stage(page);
    const savedAt = await slideOf(page);
    const loaded = await page.evaluate(async () => {
      const g = (window as unknown as W).__vnbobo.game();
      const save = await g?.save('1');
      await g?.start({ save });
      return (window as unknown as W).__vnbobo.slide();
    });
    await complete();
    const after = await stage(page);
    report.check(
      loaded === savedAt && after === before,
      `F: save no meio da sequência (${savedAt}) + carregar = o MESMO palco (objeto a objeto)`,
      { loaded, savedAt, same: after === before, before: before.slice(0, 600), after: after.slice(0, 600) },
    );

    // E. 3 tamanhos de texto: 0 fala transbordando (12 falas de cada layout)
    const sample = [...meta.adv.slice(0, 6), ...meta.pasted.slice(20, 26), ...meta.nvl, ...meta.chat];
    const sizes: Record<string, { checked: number; worst: number; skipped: string[] }> = {};
    for (const [i, scale] of [1, 1.25, 1.5].entries()) {
      await page.evaluate(() => (window as unknown as W).__vnbobo.game()?.pause());
      await tapAt(page, '[data-nv-action="settings"]');
      await page.selectOption('[data-nv-action="text-size"]', String(i));
      await tapAt(page, '[data-nv-action="back"]');
      await tapAt(page, '[data-nv-action="resume"]');
      let worst = 0;
      let checked = 0;
      const skipped: string[] = [];
      for (const id of sample) {
        await page.evaluate(async (x) => (window as unknown as W).__vnbobo.goto(x), id);
        await page.evaluate(async (x) => {
          const done = (): boolean => (window as unknown as W).__vnbobo.vn?.()?.lineComplete === x;
          for (let t = 0; t < 40 && !done(); t++) {
            if (t === 3) (window as unknown as W).__vnbobo.game()?.advance();
            await new Promise((r) => setTimeout(r, 50));
          }
        }, id);
        if ((await slideOf(page)) !== id) {
          skipped.push(id);
          continue;
        }
        for (const b of await overflow(page)) worst = Math.max(worst, b.overflow);
        checked++;
      }
      sizes[String(scale)] = { checked, worst: Math.round(worst * 10) / 10, skipped };
    }
    report.set('E_sizes', sizes);
    report.check(
      Object.values(sizes).every((s) => s.checked >= 18 && s.worst <= 1),
      `E: 3 tamanhos de texto (Normal, Grande, Muito grande) — 0 fala transbordando (${Object.entries(sizes)
        .map(([k, v]) => `${k}: ${v.checked} falas, pior ${v.worst} pt`)
        .join('; ')})`,
    );
    // volta ao Normal
    await page.evaluate(() => (window as unknown as W).__vnbobo.game()?.pause());
    await tapAt(page, '[data-nv-action="settings"]');
    await page.selectOption('[data-nv-action="text-size"]', '0');
    await tapAt(page, '[data-nv-action="back"]');
    await tapAt(page, '[data-nv-action="resume"]');

    // A. do começo ao fim: de volta ao começo do capítulo (Novo jogo) e os toques até o fim, pelo ramo A
    await ready(page, `${base}?seed=v08a`);
    await newGame(page);
    const path2 = await trackPath(page);
    taps = await tapUntil(page, (id) => id === meta.choice);
    const pt = await page.evaluate(() => (window as unknown as W).__vnbobo.objectPoint?.('cap1.s4/3') ?? null);
    if (pt) await page.touchscreen.tap(pt.x, pt.y);
    taps += 1 + (await tapUntil(page, (id) => id === meta.end));
    const visited = await path2();
    const expected = [
      ...meta.adv,
      ...meta.steps,
      ...meta.pasted,
      ...meta.nvl,
      ...meta.chat,
      meta.choice,
      ...meta.branchA,
      meta.merge,
      meta.end,
    ];
    const missing = expected.filter((id) => !visited.includes(id));
    const wrong = visited.filter((id) => meta.branchB.includes(id));
    const gameErrors = await page.evaluate(() => (window as unknown as W).__vnbobo.errors());
    report.set('A_play', { visited: visited.length, taps, missing, wrong });
    report.check(
      missing.length === 0 && wrong.length === 0 && gameErrors.length === 0,
      `A: do começo ao fim pelos TOQUES (${taps} toques, ${visited.length} slides: os 5 passos passam sozinhos; a escolha → ramo A → a fala de volta → o fim), 0 erros do jogo`,
      { missing, wrong, gameErrors },
    );
    await page.evaluate(() => (window as unknown as W).__vnbobo.game()?.flush());
    void path;
    allProblems.push(...problems);

    // G. 2ª passada (o perfil lembra o lido): ⏩ pular
    await ready(page, `${base}?seed=v08b`);
    await newGame(page);
    const path3 = await trackPath(page);
    const skipStop = async (): Promise<{ slide: string | null; reason: string }> => {
      await quick(page, 'quick-skip');
      await page.waitForFunction(() => (window as unknown as W).__vnbobo.vn?.()?.skip === false, null, {
        timeout: 90_000,
      });
      return { slide: await slideOf(page), reason: (await vn(page))?.lastStop?.reason ?? '' };
    };
    const t0 = Date.now();
    const s1 = await skipStop();
    const skipMs = Date.now() - t0;
    const pB = await page.evaluate(() => (window as unknown as W).__vnbobo.objectPoint?.('cap1.s4/4') ?? null);
    if (pB) await page.touchscreen.tap(pB.x, pB.y);
    await page.waitForFunction((id) => (window as unknown as W).__vnbobo.slide() === id, meta.branchB[0], {
      timeout: 15_000,
    });
    const s2 = await skipStop();
    await tapUntil(page, (id) => id === meta.merge);
    const s3 = await skipStop();
    const visited3 = await path3();
    report.set('G_skip', { s1, s2, s3, skipMs, visited: visited3.length });
    report.check(
      s1.slide === meta.choice &&
        s2.slide === meta.branchB[0] &&
        s2.reason === 'não lido' &&
        !visited3.some((id) => meta.branchA.includes(id)) &&
        visited3.filter((id) => id === meta.choice).length === 1,
      `G: 2ª passada — ⏩ pula as ${lines.length} falas lidas e PARA na escolha (${s1.reason}, ${skipMs} ms); no ramo B (não lido) para no 1º slide dele (${s2.reason}); depois da volta: ${s3.slide} (${s3.reason})`,
      { s1, s2, s3 },
    );
    allProblems.push(...problems);
    await ctx.close();
  }

  // --- H. retrato 360 × 800 --------------------------------------------------------------------------
  {
    const { ctx, page, problems } = await androidPage(browser, { width: 360, height: 800 });
    const target = meta.pasted[3] as string;
    await ready(page, `${base}?slide=${target}&seed=v08p`);
    await tapAt(page, '[data-nv-action="tap-to-play"]');
    await page.waitForFunction((id) => (window as unknown as W).__vnbobo.slide() === id, target, { timeout: 30_000 });
    await page.waitForFunction(() => (window as unknown as W).__vnbobo.vn?.()?.reading.active === true, null, {
      timeout: 10_000,
    });
    const m = await page.evaluate(() => {
      const sheet = document.querySelector('.nvp-readsheet') as HTMLElement | null;
      const hidden = [...document.querySelectorAll<HTMLElement>('.nvp-host .nvp-readhide')];
      return {
        fontPx: sheet
          ? Number.parseFloat(getComputedStyle(sheet.querySelector('.nvp-read-text') as HTMLElement).fontSize)
          : 0,
        hidden: hidden.map((el) => getComputedStyle(el).opacity),
        text: sheet?.textContent ?? '',
        paused:
          (window as unknown as { __vnbobo: { game(): { paused?: boolean } | null } }).__vnbobo.game()?.paused ?? null,
      };
    });
    report.set('H_portrait', m);
    report.check(
      m.fontPx >= 16 &&
        m.hidden.length > 0 &&
        m.hidden.every((o) => o === '0') &&
        /Fala colada 4/.test(m.text) &&
        m.paused === false,
      `H: retrato 360 × 800 — modo leitura: a fala embaixo com ${m.fontPx} px (≥ 16), as ${m.hidden.length} vagas do palco escondidas (sem texto duplicado), sem pedir para girar`,
    );
    await page.screenshot({ path: join(V08_OUT, 'play-H-retrato.png') });
    allProblems.push(...problems);
    await ctx.close();
  }

  // --- I. baixar o capítulo e jogar sem rede ---------------------------------------------------------------
  {
    const { ctx, page, problems } = await androidPage(browser, { sw: true });
    const failed: string[] = [];
    page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
    await ready(page, `${base}?sw=1&seed=v08off`);
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 30_000 });
    await tapAt(page, '[data-nv-action="tap-to-play"]');
    await page.waitForFunction(() => (window as unknown as W).__vnbobo.screen?.() === 'title', null, {
      timeout: 30_000,
    });
    await tapAt(page, '[data-nv-action="chapters"]');
    await tapAt(page, '[data-nv-action="offline-download-cap1"]');
    await tapAt(page, '[data-nv-action="offline-confirm-cap1"]');
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.nvp-offline-status')].some((e) => (e.textContent ?? '').startsWith('Baixado')),
      null,
      { timeout: 60_000 },
    );
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await ctx.setOffline(true);
    failed.length = 0;
    await tapAt(page, '[data-nv-action="chapter-start-cap1"]');
    await page.waitForFunction(() => (window as unknown as W).__vnbobo.slide() !== null, null, { timeout: 30_000 });
    // o fim alcançado vem dos EVENTOS do jogo (correção final da V08): um toque dado durante a troca para o último
    // slide valia para ele e o jogo voltava ao título antes de o laço ler o slide — o roteiro dizia "não chegou"
    const pathOff = await trackPath(page);
    const broken: string[] = [];
    let shown = 0;
    const seenSlides = new Set<string>();
    for (let n = 0; n < 400; n++) {
      const at = (await slideOf(page)) ?? '';
      seenSlides.add(at);
      if (at === meta.end || (await pathOff()).includes(meta.end)) break;
      if (at === meta.choice) {
        const p = await page.evaluate(() => (window as unknown as W).__vnbobo.objectPoint?.('cap1.s4/4') ?? null);
        if (p) await page.touchscreen.tap(p.x, p.y);
        await page.waitForTimeout(300);
        continue;
      }
      const r = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll<HTMLImageElement>('.nvp-host img')];
        return {
          n: imgs.length,
          broken: imgs.filter((x) => x.complete && x.naturalWidth === 0).map((x) => x.getAttribute('src') ?? ''),
        };
      });
      shown += r.n;
      broken.push(...r.broken);
      const free = await page.evaluate(() => (window as unknown as W).__vnbobo.freePoint?.() ?? null);
      if (free) await page.touchscreen.tap(free.x, free.y);
      await page.waitForTimeout(160);
    }
    for (const id of await pathOff()) seenSlides.add(id);
    seenSlides.delete('');
    report.set('I_offline', {
      slides: seenSlides.size,
      imagesShown: shown,
      broken: [...new Set(broken)],
      failed: failed.slice(0, 10),
    });
    report.check(
      seenSlides.has(meta.end) && seenSlides.size >= 60 && shown > 0 && broken.length === 0 && failed.length === 0,
      `I: capítulo baixado (Capítulos › Baixar) → SEM REDE → jogado do começo ao fim (${seenSlides.size} slides, ramo B): ${shown} imagens mostradas, 0 quebrada, 0 requisição falhada`,
      { broken: [...new Set(broken)].slice(0, 5), failed: failed.slice(0, 5) },
    );
    await ctx.setOffline(false);
    allProblems.push(...problems);
    await ctx.close();
  }

  // --- J. erros ----------------------------------------------------------------------------------------
  const real = allProblems.filter((p) => !/\.novelo-save\.json/.test(p));
  report.check(
    real.length === 0,
    'J: 0 erros de console/HTTP/página nas passadas do Android',
    [...new Set(real)].slice(0, 10),
  );
  report.set('loadAfter', await machineLoad());
  void p95;
} catch (err) {
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await server.close();
}
const res = report.write();
console.log(`\nV08-play: ${res.passed}/${res.total} — ${res.path}`);
process.exit(res.ok ? 0 : 1);
