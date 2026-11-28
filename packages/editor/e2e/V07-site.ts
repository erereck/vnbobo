/**
 * Cenário da V07 (compactação — docs/PLANO_F5.md, V07), parte do JOGADOR: o projeto compactado no editor pelo
 * `e2e/V07-compact.ts` (a cópia gravada em `local/.cache/editor/V07/<jogo>/`, privada) vira SITE pelo mesmo `vnbobo
 * build` (`buildSite`; as imagens do projeto original COPIADAS para a cópia — o original só é lido) e é jogado no
 * **Android emulado** (Edge, 800×360, toque) ao lado do site do ORIGINAL (construído agora, do mesmo código):
 *
 * J1. o build do compactado passa (verificador sem erro) e publica pedaços MENORES;
 * J2. em N slides compactados sorteados (semente fixa), o palco que o PLAYER monta no fim da timeline
 *     (`__vnbobo.still(id, 'end')`) = o do original: os mesmos objetos visíveis (IDs pelo `merged` da compactação),
 *     no mesmo lugar (±1 px CSS) e com o mesmo texto e a mesma imagem;
 * J3. jogar do começo com toques reais (o 1º toque completa a fala, o 2º avança — DECISOES #8) por M toques nos dois
 *     sites: a mesma sequência de slides; 0 erro de console/HTTP/jogo.
 *
 * Uso: `node packages/editor/e2e/V07-site.ts [--games jantar] [--sample 40] [--taps 60] [--headed]`.
 * Saída: `local/.cache/editor/V07/V07-site.json`.
 */
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { createRng } from '@vnbobo/runtime/core';
import { buildSite, vnboboPaths, serveStatic, type BuildResult } from '@vnbobo/cli';
import { ANDROID, machineLoad, round1 } from './E14-lib.ts';
import { FOREGROUND_ARGS, launchEdge, outDirFor, REPO_ROOT, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const opt = (k: string, d: string): string => (args.indexOf(k) >= 0 ? (args[args.indexOf(k) + 1] as string) : d);
const GAMES = opt('--games', 'jantar').split(',');
const SAMPLE = Number(opt('--sample', '40'));
const TAPS = Number(opt('--taps', '60'));
const OUT = outDirFor('V07');

const report: Record<string, unknown> = { startedAt: new Date().toISOString() };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 600)}`}`);
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} ${what}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`,
  );
  return ok;
};

/**
 * As imagens do projeto ORIGINAL copiadas para a cópia compactada (o verificador do build lista os arquivos da
 * pasta e não atravessa junção: 444 "asset.missing" com uma). A cópia é privada (`local/.cache`); o original só é lido.
 */
function copyAssets(copy: string, game: string): void {
  const at = join(copy, 'assets');
  if (existsSync(at) && lstatSync(at).isSymbolicLink()) unlinkSync(at);
  if (!existsSync(at)) cpSync(join(REPO_ROOT, 'local', 'projects', game, 'assets'), at, { recursive: true });
}

interface Obj {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  img: string;
}

/** Os objetos VISÍVEIS do palco montado (render), com a caixa em px CSS, o texto e a imagem. */
function stageObjects(page: Page): Promise<Obj[]> {
  return page.evaluate(() => {
    const root = document.querySelector('.nv-slide');
    if (!root) return [];
    const out: Obj[] = [];
    const shown = (el: Element): boolean => {
      for (let e: Element | null = el; e && e !== root.parentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      }
      return true;
    };
    const o = root.getBoundingClientRect();
    for (const el of root.querySelectorAll<HTMLElement>('.nv-o[data-nv-id]')) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      const img = el.querySelector('img');
      const file = img?.currentSrc ? (img.currentSrc.split('/').pop() ?? '').replace(/[-.@][^/]*$/, '') : '';
      out.push({
        id: el.dataset['nvId'] as string,
        x: Math.round(r.left - o.left),
        y: Math.round(r.top - o.top),
        w: Math.round(r.width),
        h: Math.round(r.height),
        // só o texto DESTE objeto (o de um grupo fica nos filhos)
        text: [...el.querySelectorAll<HTMLElement>('.nv-text')]
          .filter((t) => t.closest('.nv-o') === el)
          .map((t) => t.innerText ?? '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim(),
        img: file,
      });
    }
    return out;
  });
}

type Hook = {
  __vnbobo: {
    ready: Promise<void>;
    still(id: string, mode: 'static' | 'end'): Promise<void>;
    errors(): string[];
    slide(): string | null;
    screen(): string;
    freePoint(): { x: number; y: number } | null;
    tapToPlay(): Promise<void>;
    goto(id: string): Promise<void>;
    game(): { on(fn: (e: { type: string; slide: string }) => void): () => void };
  };
};

async function stillAt(page: Page, base: string, id: string, first: boolean): Promise<void> {
  if (first) {
    await page.goto(`${base}index.html?still=${encodeURIComponent(id)}&mode=end`);
    await page.waitForFunction(() => (window as unknown as Partial<Hook>).__vnbobo !== undefined, null, {
      timeout: 30_000,
    });
    await page.evaluate(() => (window as unknown as Hook).__vnbobo.ready);
  }
  await page.evaluate((id) => (window as unknown as Hook).__vnbobo.still(id, 'end'), id);
  await page.waitForTimeout(250);
}

const near = (a: Obj, b: Obj): boolean =>
  Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1;

/** Joga do começo com toques reais: o slide de cada toque (o 1º completa a fala, o seguinte avança). */
async function play(
  browser: Browser,
  url: string,
  start: string,
  taps: number,
): Promise<{ slides: string[]; errors: string[] }> {
  const ctx = await browser.newContext(ANDROID);
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  try {
    await page.goto(url);
    await page.waitForFunction(() => (window as unknown as Partial<Hook>).__vnbobo !== undefined, null, {
      timeout: 30_000,
    });
    await page.evaluate(() => (window as unknown as Hook).__vnbobo.ready);
    const vp = page.viewportSize() as { width: number; height: number };
    await page.touchscreen.tap(vp.width / 2, vp.height / 2);
    await page.waitForFunction(() => (window as unknown as Hook).__vnbobo.screen() === 'title', null, {
      timeout: 30_000,
    });
    // atalho de TESTE (o jogo começa no meio de uma conversa compactada: o começo do JANTAR é um menu)
    await page.evaluate((id) => (window as unknown as Hook).__vnbobo.goto(id), start);
    await page.waitForFunction((id) => (window as unknown as Hook).__vnbobo.slide() === id, start, { timeout: 30_000 });
    // cada slide que o JOGO monta (o evento de slide do runtime), não uma amostra entre os toques: um slide curto
    // (avanço automático) não some da lista por causa do relógio
    await page.evaluate((id) => {
      const w = window as unknown as Hook & { __v07: string[] };
      w.__v07 = [id];
      w.__vnbobo.game().on((e) => {
        if (e.type === 'slide') w.__v07.push(e.slide);
      });
    }, start);
    for (let i = 0; i < taps; i++) {
      await page.waitForTimeout(700);
      const pt = await page.evaluate(() => (window as unknown as Hook).__vnbobo.freePoint());
      if (!pt) break;
      await page.touchscreen.tap(pt.x, pt.y);
    }
    await page.waitForTimeout(700);
    const slides = await page.evaluate(() => (window as unknown as { __v07: string[] }).__v07);
    const errors = [...(await page.evaluate(() => (window as unknown as Hook).__vnbobo.errors())), ...seen];
    return { slides, errors };
  } finally {
    await ctx.close();
  }
}

const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  for (const game of GAMES) {
    const copy = join(OUT, game);
    const mergedFile = join(OUT, `${game}-merged.json`);
    if (!existsSync(join(copy, 'project.json')) || !existsSync(mergedFile)) {
      console.log(`pulado: rode antes node packages/editor/e2e/V07-compact.ts --games ${game}`);
      continue;
    }
    const merged = JSON.parse(readFileSync(mergedFile, 'utf8')) as Record<string, Record<string, string>>;
    copyAssets(copy, game);
    const load = await machineLoad(800);
    // J1. os dois sites, do mesmo código
    const built: Record<string, BuildResult> = {};
    for (const [kind, paths] of [
      ['original', vnboboPaths()],
      ['compactado', { ...vnboboPaths(), projects: OUT }],
    ] as const) {
      const out = join(OUT, `site-${game}-${kind}`);
      rmSync(out, { recursive: true, force: true });
      mkdirSync(out, { recursive: true });
      const t0 = performance.now();
      built[kind] = await buildSite(game, { paths, out, log: () => undefined });
      console.log(`  site ${kind}: ${round1((performance.now() - t0) / 1000)} s`);
    }
    const a = built['original'] as BuildResult;
    const b = built['compactado'] as BuildResult;
    const errs = b.verify.report.issues.filter((i) => i.severity === 'error');
    check(
      !b.verify.blocking && errs.length === 0 && b.weights.json < a.weights.json,
      `${game} J1: o build do compactado passa e publica JSON menor (${round1(a.weights.json / 1024)} K → ${round1(b.weights.json / 1024)} K; gzip ${round1(a.weights.jsonGzip / 1024)} K → ${round1(b.weights.jsonGzip / 1024)} K)`,
      errs.slice(0, 3),
    );
    const sa = await serveStatic(join(OUT, `site-${game}-original`), { port: 0 });
    const sb = await serveStatic(join(OUT, `site-${game}-compactado`), { port: 0 });
    try {
      // J2. o palco montado pelo player = o do original, em slides sorteados
      const rng = createRng(`v07-site-${game}`);
      const ids = Object.keys(merged).sort();
      const pick = new Set<string>();
      while (pick.size < Math.min(SAMPLE, ids.length)) pick.add(ids[rng.int(0, ids.length - 1)] as string);
      const ctxA = await browser.newContext(ANDROID);
      const ctxB = await browser.newContext(ANDROID);
      const pa = await ctxA.newPage();
      const pb = await ctxB.newPage();
      const seenA = watchProblems(pa);
      const seenB = watchProblems(pb);
      const diffs: string[] = [];
      let objects = 0;
      let first = true;
      for (const id of pick) {
        await stillAt(pa, sa.url, id, first);
        await stillAt(pb, sb.url, id, first);
        first = false;
        const oa = await stageObjects(pa);
        const ob = new Map((await stageObjects(pb)).map((o) => [o.id, o] as const));
        const map = merged[id] ?? {};
        const want = new Set<string>();
        for (const o of oa) {
          const nid = map[o.id] ?? o.id;
          want.add(nid);
          const got = ob.get(nid);
          objects++;
          if (!got) diffs.push(`${id}: ${o.id} (${nid}) sumiu`);
          else if (!near(o, got))
            diffs.push(`${id}: ${nid} em ${got.x},${got.y} ${got.w}×${got.h} (era ${o.x},${o.y} ${o.w}×${o.h})`);
          else if (o.text !== got.text)
            diffs.push(`${id}: ${nid} texto "${got.text.slice(0, 30)}" (era "${o.text.slice(0, 30)}")`);
          else if (o.img !== got.img) diffs.push(`${id}: ${nid} imagem ${got.img} (era ${o.img})`);
        }
        for (const nid of ob.keys()) if (!want.has(nid)) diffs.push(`${id}: ${nid} a mais`);
      }
      const errA = [...(await pa.evaluate(() => (window as unknown as Hook).__vnbobo.errors())), ...seenA];
      const errB = [...(await pb.evaluate(() => (window as unknown as Hook).__vnbobo.errors())), ...seenB];
      await ctxA.close();
      await ctxB.close();
      check(
        diffs.length === 0 && objects > 0,
        `${game} J2: Android 800×360 — ${pick.size} slides compactados montados pelo player = o original (${objects} objetos visíveis: lugar, texto, imagem)`,
        diffs.slice(0, 8),
      );
      check(errB.length === 0, `${game} J2: 0 erros no site compactado`, {
        compactado: errB.slice(0, 5),
        original: errA.slice(0, 3),
      });

      // J3. jogar do começo com toques reais nos dois
      const t0 = performance.now();
      // começa no começo do MAIOR trecho de slides compactados seguidos (uma conversa longa) e vai por toques
      const project = JSON.parse(readFileSync(join(copy, 'project.json'), 'utf8')) as {
        chapters: { sections: { slides: string[] }[] }[];
      };
      const order = project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides));
      let start = order.find((id) => id in merged) as string;
      let best = 0;
      for (let i = 0, run = 0; i < order.length; i++) {
        run = (order[i] as string) in merged ? run + 1 : 0;
        if (run > best) {
          best = run;
          start = order[i - run + 1] as string;
        }
      }
      const ga = await play(browser, sa.url, start, TAPS);
      const gb = await play(browser, sb.url, start, TAPS);
      console.log(`  jogado: original ${ga.slides.join(' ')}`);
      console.log(`  jogado: compactado ${gb.slides.join(' ')}`);
      // o mesmo caminho: a mais curta é o começo da mais longa (o último toque pode cair antes ou depois do fim da
      // máquina de escrever de um lado e do outro — o relógio, não o jogo)
      const n = Math.min(ga.slides.length, gb.slides.length);
      const same = n >= 20 && JSON.stringify(ga.slides.slice(0, n)) === JSON.stringify(gb.slides.slice(0, n));
      check(
        same && gb.errors.length === 0,
        `${game} J3: ${TAPS} toques (Android) a partir de ${start} — a mesma sequência de slides nos dois sites (${n} em comum; ${ga.slides.length} × ${gb.slides.length}); 0 erros`,
        { original: ga.slides.slice(0, 20), compactado: gb.slides.slice(0, 20), errors: gb.errors.slice(0, 5) },
      );
      report[game] = {
        load,
        sizes: {
          original: { json: a.weights.json, jsonGzip: a.weights.jsonGzip, game: a.weights.game },
          compactado: { json: b.weights.json, jsonGzip: b.weights.jsonGzip, game: b.weights.game },
        },
        still: { slides: pick.size, objects, diffs: diffs.length },
        play: { taps: TAPS, slides: gb.slides.length, ms: round1(performance.now() - t0) },
      };
    } finally {
      await sa.close();
      await sb.close();
    }
  }
} finally {
  await browser.close();
}
report['problems'] = problems;
report['ok'] = problems.length === 0;
writeFileSync(join(OUT, 'V07-site.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(problems.length ? `\n${problems.length} problema(s)` : '\nV07 (site) ok');
process.exit(problems.length ? 1 : 0);
