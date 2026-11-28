/**
 * Cenário do E10 (Transições e Animações) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO e uma CÓPIA do SUB
 * (`e2e/support.ts`; sem `local/`, a fixture):
 *
 * 1. aba Animações + Painel de Animação num slide de fala do ep3 com typewriter: as linhas = os efeitos;
 * 2. **Reproduzir** no palco (amostrador do runtime): no meio, PARTE das letras visível (o typewriter
 *    tocando nas partes do render); no fim, nenhum estilo de animação sobrando; quadros (p95) e Long
 *    Tasks medidos DENTRO da página;
 *    2b. **Reproduzir de novo** pelo botão do painel (3× seguidas) e Parar → Reproduzir: todas tocam;
 * 3. **Reproduzir em TODOS os slides animados do ep3** (167) PELO BOTÃO do painel, conferindo em cada
 *    um que TOCOU (`playing` visto) e terminou/parou — nenhum erro de console/página;
 * 4. galeria (Voar para Dentro) + Opções de Efeito (Da Esquerda) + Duração pela faixa num objeto →
 *    o JSON confere; Ctrl+Z ×3 volta o slide igual;
 * 5. **Pincel de Animação** (Alt+Shift+C) da caixa de fala para os SEMELHANTES de 10 slides selecionados
 *    → 1 entrada, o mesmo typewriter em todos; a instrução do pincel sai da barra;
 *    5b. pincel armado + clique numa LINHA do painel → não aplica (continua armado);
 * 6. Transições › **Visualizar** num slide com Transformar (vindo do anterior, `runTransition` do jogo) —
 *    e mais 4× seguidas, todas tocam — e a galeria (Empurrar) + Ctrl+Z;
 * 7. toque (Android emulado 800 × 360, `isMobile` + `hasTouch`): as linhas do painel têm ≥ 44 px e
 *    tocar seleciona; Reproduzir, Mover/Remover, a alça e os campos do Intervalo ≥ 44 px; arrastar com o
 *    DEDO (toques pelo CDP) pelo meio da linha rola, pela ALÇA reordena;
 * 8. nenhum erro de console/HTTP; nada de texto interno no JS do build;
 * 9. a faixa a 1280 × 650 e 1366 × 768: Transições e Animações (com os controles reais) não rolam.
 *
 * Uso: `node packages/editor/e2e/E10-animations.ts [--headed]`. Saída: `local/.cache/editor/E10/`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { Effect, Project, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type ProjectCopy,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const outDir = outDirFor('E10');

type Json = Record<string, unknown>;
const summary: Json = {};
const checks: { name: string; ok: boolean; detail?: string }[] = [];
function check(name: string, ok: boolean, detail = ''): void {
  checks.push({ name, ok, ...(detail ? { detail } : {}) });
  console.log(`${ok ? 'OK ' : 'FALHOU'} ${name}${detail ? ` — ${detail}` : ''}`);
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

/** Avalia `fn(s, arg)` sobre o estado do store dentro da página. */
async function st<T>(page: Page, fn: string, arg?: unknown): Promise<T> {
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

async function selectSlide(page: Page, slide: string, objects: string[] = []): Promise<void> {
  await st(
    page,
    '(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: a.objects }); s.setView({ focus: "canvas" }); }',
    {
      slide,
      objects,
    },
  );
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`);
      return !!el && el.style.opacity === '';
    },
    slide,
    { timeout: 30_000 },
  );
}

/**
 * "Viu tocar": uma assinatura do store na página marca `__e10seen[área] = true` quando
 * `view.ext[área].playing` liga (`animation` = Reproduzir, `transition` = Visualizar) — a prévia pode
 * ser curta demais para o `waitForFunction` pegar o `playing` no meio.
 */
async function watchPlaying(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Ext = Record<string, { playing?: boolean } | undefined>;
    const w = window as unknown as {
      __e10seen?: Record<string, boolean>;
      __vnboboEditor: { store: { subscribe(fn: (s: { view: { ext: Ext } }) => void): () => void } };
    };
    if (w.__e10seen) return;
    const seen: Record<string, boolean> = {};
    w.__e10seen = seen;
    w.__vnboboEditor.store.subscribe((s) => {
      for (const k of ['animation', 'transition']) if (s.view.ext[k]?.playing) seen[k] = true;
    });
  });
}
const resetSeen = (page: Page, key: string): Promise<void> =>
  page.evaluate((k) => {
    (window as unknown as { __e10seen: Record<string, boolean> }).__e10seen[k] = false;
  }, key);
const seen = (page: Page, key: string, timeout: number): Promise<boolean> =>
  page
    .waitForFunction(
      (k) => (window as unknown as { __e10seen?: Record<string, boolean> }).__e10seen?.[k] === true,
      key,
      {
        timeout,
      },
    )
    .then(
      () => true,
      () => false,
    );
/** A prévia terminou: pedido `null` e `playing` desligado (`animation.play` / `transition.preview`). */
const idle = (page: Page, key: 'animation' | 'transition', timeout: number): Promise<boolean> =>
  page
    .waitForFunction(
      (k) => {
        const e = (
          window as unknown as {
            __vnboboEditor: { store: { getState(): { view: { ext: Record<string, Record<string, unknown>> } } } };
          }
        ).__vnboboEditor.store.getState().view.ext[k];
        return !!e && e['playing'] === false && (k === 'animation' ? e['play'] : e['preview']) === null;
      },
      key,
      { timeout },
    )
    .then(
      () => true,
      () => false,
    );

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).first().click();
const visible = (page: Page, sel: string) => page.locator(`${sel}:visible`).first();
const slideJson = (page: Page, id: string): Promise<string> =>
  st(page, '(s, id) => JSON.stringify(s.doc.slides[id])', id);
const history = (page: Page): Promise<number> => st(page, '(s) => s.history.past.length');
/** A instrução "Pincel de Animação: clique no objeto…" está na barra de mensagens? */
const armedNotice = (page: Page): Promise<boolean> =>
  st(page, '(s) => s.messages.some((m) => m.text.startsWith("Pincel de Animação: clique no objeto"))');

/** Slides do capítulo na cópia (para escolher os casos no Node). */
function chapterSlides(copy: ProjectCopy | null, chapter: string): Slide[] {
  const dir = copy ? copy.dir : join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal');
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const c = project.chapters.find((x) => x.id === chapter) ?? project.chapters[0]!;
  return c.sections.flatMap((s) => (JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile).slides);
}

const mainEffects = (s: Slide): Effect[] => s.timeline?.main.flatMap((g) => g.effects) ?? [];

/**
 * A faixa com os controles REAIS do E10 a 1280 × 650 e 1366 × 768: as abas Transições e Animações não
 * rolam (critério do E03; o E14 remede depois de todas as entregas). Volta a 1366 × 768.
 */
async function ribbonFits(page: Page): Promise<{ overflow: string[]; detail: Json }> {
  const overflow: string[] = [];
  const detail: Json = {};
  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const name of ['Transições', 'Animações']) {
      await tab(page, name);
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement;
        return {
          scroll: body.scrollWidth,
          client: body.clientWidth,
          collapsed: [...body.querySelectorAll<HTMLElement>(':scope > [data-collapsed="true"]')].map(
            (g) => g.dataset['group'] ?? '?',
          ),
        };
      });
      detail[`${name}@${w}`] = m;
      if (m.scroll > m.client + 1) overflow.push(`${name} a ${w} px (${m.scroll} > ${m.client})`);
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  return { overflow, detail };
}

async function run(browser: Browser, base: string, copy: ProjectCopy | null): Promise<string[]> {
  const project = copy ? 'local/subteste' : 'fixture/minimal';
  const chapter = copy ? 'ep3' : 'demo';
  const slides = chapterSlides(copy, chapter);
  const animated = slides.filter((s) => mainEffects(s).length > 0);
  const typewriters = animated.filter((s) => mainEffects(s).some((e) => e.iterate?.type === 'letter'));
  const tw = typewriters[0] as Slide;
  const box = mainEffects(tw).find((e) => e.iterate?.type === 'letter')!.target.object;
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${base}?project=${project}&chapter=${chapter}`);
  const opened = await waitOpened(page);
  check('A0 abre o projeto', opened.ok, JSON.stringify(opened.errors));
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { loading: unknown } } } }
      ).__vnboboEditor.store.getState().loading === null,
    null,
    { timeout: 120_000 },
  );

  // --- 1. painel ---------------------------------------------------------------------------------------
  await selectSlide(page, tw.id);
  await tab(page, 'Animações');
  await visible(page, '[data-control="animation.gallery"]').waitFor();
  await page.getByRole('button', { name: 'Painel de Animação' }).first().click();
  await page.locator('[data-testid="animation-pane"]').waitFor();
  const rows = await page.locator('[data-testid="animation-pane"] [data-anim-row]').count();
  check(
    '1 Painel de Animação: uma linha por efeito',
    rows === mainEffects(tw).length,
    `${rows} linhas, ${mainEffects(tw).length} efeitos (${tw.id})`,
  );
  await page.screenshot({ path: join(outDir, '1-painel.png') });
  const fits = await ribbonFits(page);
  summary['ribbon'] = fits.detail;
  check(
    '9 faixa a 1280 × 650 e 1366 × 768: Transições e Animações não rolam',
    fits.overflow.length === 0,
    fits.overflow.join('; '),
  );
  await tab(page, 'Animações');

  // --- 2. Reproduzir (typewriter) -------------------------------------------------------------------------
  await page.evaluate(() => {
    const w = window as unknown as { __e10: { frames: number[]; long: number[] } };
    w.__e10 = { frames: [], long: [] };
    try {
      new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__e10.long.push(e.duration))).observe({
        type: 'longtask',
        buffered: false,
      });
    } catch {
      /* sem Long Tasks */
    }
    let last = performance.now();
    const tick = (now: number): void => {
      w.__e10.frames.push(now - last);
      last = now;
      if (w.__e10.frames.length < 2000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const t0 = Date.now();
  await page.locator('[data-testid="animation-pane"] [data-action="play"]').click();
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { playing?: boolean }> } } } };
        }
      ).__vnboboEditor.store.getState().view.ext['animation']?.playing === true,
  );
  // no MEIO do typewriter: parte das letras já visível, parte ainda escondida
  const mid = await page.evaluate(
    (id) =>
      new Promise<{ at: number; hidden: number; shown: number; styled: number }>((done) => {
        const t0 = performance.now();
        const look = (): void => {
          const el = document.querySelector(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`);
          const spans = el ? [...el.querySelectorAll<HTMLElement>('span')] : [];
          const styled = spans.filter((s) => s.style.visibility !== '');
          const hidden = styled.filter((s) => s.style.visibility === 'hidden').length;
          const shown = styled.length - hidden;
          if ((hidden > 0 && shown > 0) || performance.now() - t0 > 3000)
            done({ at: Math.round(performance.now() - t0), hidden, shown, styled: styled.length });
          else requestAnimationFrame(look);
        };
        look();
      }),
    box,
  );
  await page.screenshot({ path: join(outDir, '2-reproduzir-meio.png') });
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { playing?: boolean }> } } } };
        }
      ).__vnboboEditor.store.getState().view.ext['animation']?.playing === false,
    null,
    { timeout: 60_000 },
  );
  const playMs = Date.now() - t0;
  const after = await page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`);
    return el
      ? [...el.querySelectorAll<HTMLElement>('span')].filter((s) => s.style.opacity !== '' || s.style.visibility !== '')
          .length
      : -1;
  }, box);
  const perf = await page.evaluate(() => (window as unknown as { __e10: { frames: number[]; long: number[] } }).__e10);
  const frames = [...perf.frames].sort((a, b) => a - b);
  const p95 = frames[Math.floor(frames.length * 0.95)] ?? 0;
  summary['play'] = {
    slide: tw.id,
    box,
    playMs,
    mid,
    afterStyledParts: after,
    frames: frames.length,
    frameP95: Math.round(p95 * 10) / 10,
    longTasks: perf.long.length,
    longMax: Math.round(Math.max(0, ...perf.long)),
  };
  check(
    '2 Reproduzir: no meio do typewriter parte das letras visível e parte escondida',
    mid.hidden > 0 && mid.shown > 0,
    JSON.stringify(mid),
  );
  check('2 Reproduzir: no fim nenhum estilo de animação sobra', after === 0, String(after));

  // --- 2b. Reproduzir DE NOVO pelo botão (o token voltava a 1 e só a 1ª prévia da sessão tocava) e
  //         Parar → Reproduzir ---------------------------------------------------------------------------------
  await watchPlaying(page);
  const playBtn = page.locator('[data-testid="animation-pane"] [data-action="play"]');
  const again: Json[] = [];
  for (let i = 0; i < 3; i++) {
    await resetSeen(page, 'animation');
    await playBtn.click();
    const saw = await seen(page, 'animation', 10_000);
    const ended = await idle(page, 'animation', 60_000);
    again.push({ saw, ended });
  }
  await resetSeen(page, 'animation');
  await playBtn.click();
  const sawA = await seen(page, 'animation', 10_000);
  const label = (await playBtn.textContent()) ?? '';
  await playBtn.click(); // Parar
  const stopped = await idle(page, 'animation', 5_000);
  await resetSeen(page, 'animation');
  await playBtn.click();
  const sawB = await seen(page, 'animation', 10_000);
  const endedB = await idle(page, 'animation', 60_000);
  summary['playAgain'] = { again, stop: { sawA, label, stopped, sawB, endedB } };
  check(
    '2b Reproduzir pelo botão 3× seguidas: as 3 tocam; Parar → Reproduzir toca de novo',
    again.every((r) => r['saw'] && r['ended']) && sawA && label === 'Parar' && stopped && sawB && endedB,
    JSON.stringify(summary['playAgain']),
  );

  // --- 3. todos os slides animados do capítulo, PELO BOTÃO, conferindo que cada um tocou ---------------------
  const before3 = problems.length;
  let played = 0;
  let sawAll = 0;
  let endedAll = 0;
  let stoppedAll = 0;
  const notPlayed: string[] = [];
  const t3 = Date.now();
  for (const s of animated) {
    await selectSlide(page, s.id);
    await resetSeen(page, 'animation');
    await playBtn.click();
    if (await seen(page, 'animation', 5_000)) sawAll++;
    else notPlayed.push(s.id);
    if (await idle(page, 'animation', 1_500)) endedAll++;
    else {
      // repetição infinita / fala longa: Parar (o mesmo botão)
      await playBtn.click();
      if (await idle(page, 'animation', 5_000)) stoppedAll++;
    }
    played++;
  }
  summary['playAll'] = {
    chapter,
    slides: played,
    played: sawAll,
    ended: endedAll,
    stopped: stoppedAll,
    notPlayed,
    ms: Date.now() - t3,
    problems: problems.slice(before3),
  };
  check(
    `3 Reproduzir (botão do painel) em todos os ${played} slides animados de ${chapter}: todos tocaram e pararam, sem erro`,
    problems.length === before3 && sawAll === played && endedAll + stoppedAll === played,
    JSON.stringify({ played: sawAll, ended: endedAll, stopped: stoppedAll, notPlayed: notPlayed.slice(0, 5) }) +
      (problems.length > before3 ? ` | ${problems.slice(before3).join(' | ')}` : ''),
  );

  // --- 4. galeria + Opções de Efeito + Duração pela faixa; Ctrl+Z ------------------------------------------
  const target = slides.find((s) => s.objects.length >= 2 && !s.hidden) ?? tw;
  const obj = target.objects[0]!.id;
  await selectSlide(page, target.id, [obj]);
  const json0 = await slideJson(page, target.id);
  const h0 = await history(page);
  await visible(page, '[data-control="animation.gallery"]').click();
  await page.locator('[data-control-popover="animation.gallery"] [data-animation="entr.flyIn"]').click();
  await visible(page, '[data-control="animation.effectOptions"]').click();
  await page.locator('[data-control-popover="animation.effectOptions"] [data-option="dir-8"]').click();
  const dur = visible(page, '[data-field="animation.duration"]');
  await dur.fill('1,5');
  await dur.press('Enter');
  const fx = await st<Effect | null>(
    page,
    '(s, a) => (s.doc.slides[a.slide].timeline?.main ?? []).flatMap((g) => g.effects).find((e) => e.target.object === a.obj) ?? null',
    { slide: target.id, obj },
  );
  const xKey = (
    fx?.behaviors.find((b) => b.type === 'anim' && b.attr === 'ppt_x') as
      { keyframes?: { value: unknown }[] } | undefined
  )?.keyframes?.[0]?.value;
  check(
    '4 galeria/Opções/Duração gravam o efeito',
    fx?.presetId === 2 && fx.presetSubtype === 8 && xKey === '0-#ppt_w/2' && fx.behaviors.some((b) => b.dur === 1500),
    JSON.stringify({ presetId: fx?.presetId, sub: fx?.presetSubtype, xKey }),
  );
  const h1 = await history(page);
  await page.locator('[data-testid="slide-canvas"]').focus();
  for (let i = h0; i < h1; i++) await page.keyboard.press('Control+z');
  check('4 Ctrl+Z volta o slide igual', (await slideJson(page, target.id)) === json0, `${h1 - h0} entradas`);

  // --- 5. Pincel de Animação nos semelhantes de 10 slides -----------------------------------------------------
  if (typewriters.length > 3) {
    await selectSlide(page, tw.id, [box]);
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Alt+Shift+C');
    await page.waitForFunction(
      () =>
        !!(
          window as unknown as {
            __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { painter?: unknown }> } } } };
          }
        ).__vnboboEditor.store.getState().view.ext['animation']?.painter,
    );
    const others = typewriters.slice(1, 11).map((s) => s.id);
    await st(page, '(s, ids) => s.select({ slide: ids[0], slides: ids })', others);
    const hp = await history(page);
    const tp = Date.now();
    await page.keyboard.press('Alt+Shift+C');
    await page.waitForFunction(
      (h) =>
        (
          window as unknown as { __vnboboEditor: { store: { getState(): { history: { past: unknown[] } } } } }
        ).__vnboboEditor.store.getState().history.past.length > h,
      hp,
      { timeout: 20_000 },
    );
    const paintMs = Date.now() - tp;
    const res = await st<{ entries: number; same: number; total: number }>(
      page,
      `(s, a) => {
        const strip = (e) => JSON.stringify({ ...e, target: undefined, delay: undefined, id: undefined });
        const src = (s.doc.slides[a.src].timeline.main.flatMap((g) => g.effects)).filter((e) => e.target.object === a.box).map(strip).join('|');
        let same = 0;
        for (const id of a.ids) {
          const fx = (s.doc.slides[id].timeline?.main ?? []).flatMap((g) => g.effects);
          const by = new Map();
          for (const e of fx) by.set(e.target.object, [...(by.get(e.target.object) ?? []), strip(e)]);
          if ([...by.values()].some((l) => l.join('|') === src)) same++;
        }
        return { entries: s.history.past.length - a.h, same, total: a.ids.length };
      }`,
      { src: tw.id, box, ids: others, h: hp },
    );
    summary['painter'] = { ...res, ms: paintMs };
    check(
      '5 Pincel de Animação nos semelhantes: 1 entrada, o mesmo typewriter',
      res.entries === 1 && res.same === res.total,
      JSON.stringify(res),
    );
    check('5 a instrução do Pincel sai da barra quando ele aplica', !(await armedNotice(page)));
  }

  // --- 5b. Pincel armado + clique numa LINHA do Painel de Animação: não aplica (só o clique no slide) ----------
  const multi = animated.find((s) => new Set(mainEffects(s).map((e) => e.target.object)).size >= 2);
  if (multi) {
    const fx = mainEffects(multi);
    const src = fx[0]!.target.object;
    const other = fx.findIndex((e) => e.target.object !== src);
    await selectSlide(page, multi.id, [src]);
    await tab(page, 'Animações');
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Alt+Shift+C');
    await page.waitForFunction(
      () =>
        !!(
          window as unknown as {
            __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { painter?: unknown }> } } } };
          }
        ).__vnboboEditor.store.getState().view.ext['animation']?.painter,
    );
    const armed = await armedNotice(page);
    const h5 = await history(page);
    const j5 = await slideJson(page, multi.id);
    await page.locator(`[data-testid="animation-pane"] [data-anim-row="-1:${other}"]`).click();
    await page.waitForTimeout(200);
    const after5 = await st<{ painter: boolean; objects: string[] }>(
      page,
      '(s) => ({ painter: !!s.view.ext["animation"]?.painter, objects: [...s.selection.objects] })',
    );
    const unchanged = (await history(page)) === h5 && (await slideJson(page, multi.id)) === j5;
    // Alt+Shift+C sem outro slide selecionado desarma — e a instrução sai da barra
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Alt+Shift+C');
    await page.waitForTimeout(150);
    const disarmed = await st<boolean>(page, '(s) => !s.view.ext["animation"]?.painter');
    const noticeGone = !(await armedNotice(page));
    summary['painterRow'] = { slide: multi.id, armed, ...after5, unchanged, disarmed, noticeGone };
    check(
      '5b Pincel armado + clique numa linha do painel: não aplica (continua armado); desarmar tira a instrução',
      armed && after5.painter && after5.objects[0] === fx[other]!.target.object && unchanged && disarmed && noticeGone,
      JSON.stringify(summary['painterRow']),
    );
  }

  // --- 6. Transições: Visualizar (Transformar) e galeria --------------------------------------------------------
  const morph = slides.find((s) => s.transition?.type === 'morph') ?? slides.find((s) => s.transition) ?? null;
  if (morph) {
    await selectSlide(page, morph.id);
    await tab(page, 'Transições');
    await visible(page, '[data-control="transition.gallery"]').waitFor();
    const before6 = problems.length;
    await page.getByRole('button', { name: 'Visualizar', exact: true }).first().click();
    await page.waitForFunction(
      () =>
        (
          window as unknown as {
            __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { playing?: boolean }> } } } };
          }
        ).__vnboboEditor.store.getState().view.ext['transition']?.playing === true,
      null,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(outDir, '6-transicao.png') });
    await page.waitForFunction(
      () =>
        (
          window as unknown as {
            __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { preview?: unknown }> } } } };
          }
        ).__vnboboEditor.store.getState().view.ext['transition']?.preview === null,
      null,
      { timeout: 30_000 },
    );
    const leftovers = await page.evaluate(
      () => document.querySelectorAll('[data-testid="slide-canvas"] .nv-slide').length,
    );
    check(
      `6 Visualizar a transição (${morph.transition?.type}) sem erro e sem slide sobrando`,
      problems.length === before6 && leftovers === 1,
      `${leftovers} slides no palco`,
    );
    // de novo, 4× seguidas: cada uma toca (antes a 2ª ficava pendurada com o token repetido)
    await watchPlaying(page);
    const visAgain: Json[] = [];
    for (let i = 0; i < 4; i++) {
      await resetSeen(page, 'transition');
      await page.getByRole('button', { name: 'Visualizar', exact: true }).first().click();
      const saw = await seen(page, 'transition', 10_000);
      const ended = await idle(page, 'transition', 30_000);
      const left = await page.evaluate(
        () => document.querySelectorAll('[data-testid="slide-canvas"] .nv-slide').length,
      );
      visAgain.push({ saw, ended, left });
    }
    summary['previewAgain'] = visAgain;
    check(
      '6 Visualizar a transição 4× seguidas: as 4 tocam e terminam com 1 slide no palco',
      visAgain.every((r) => r['saw'] && r['ended'] && r['left'] === 1) && problems.length === before6,
      JSON.stringify(visAgain),
    );
    const j0 = await slideJson(page, morph.id);
    await visible(page, '[data-control="transition.gallery"]').click();
    await page.locator('[data-control-popover="transition.gallery"] [data-transition="push"]').click();
    const t = await st<{ type: string } | null>(page, '(s, id) => s.doc.slides[id].transition ?? null', morph.id);
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Control+z');
    check(
      '6 galeria de transições + Ctrl+Z',
      t?.type === 'push' && (await slideJson(page, morph.id)) === j0,
      JSON.stringify(t),
    );
  }

  summary['problems'] = [...problems];
  check('8 nenhum erro de console/HTTP', problems.length === 0, problems.slice(0, 5).join(' | '));
  await ctx.close();

  // --- 7. toque: Android emulado 800 × 360 ----------------------------------------------------------------------
  const mobile = await browser.newContext({
    viewport: { width: 800, height: 360 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const mp = await mobile.newPage();
  const mProblems = watchProblems(mp);
  await mp.goto(`${base}?project=${project}&chapter=${chapter}`);
  await waitOpened(mp);
  // um slide com 3+ animações (para arrastar a 1ª para depois da 2ª)
  const tslide = animated.find((s) => mainEffects(s).length >= 3) ?? tw;
  await selectSlide(mp, tslide.id);
  await st(mp, '(s) => s.setView({ taskPane: "animation" })');
  const prow = mp.locator('[data-testid="animation-pane"] [data-anim-row]');
  const row = prow.first();
  await row.waitFor();
  const h = (await row.boundingBox())?.height ?? 0;
  await row.tap();
  const sel = await st<{ refs: unknown[] }>(mp, '(s) => s.view.ext["animation"] ?? { refs: [] }');
  check('7 toque (800 × 360): linha ≥ 44 px e tocar seleciona', h >= 44 && sel.refs.length === 1, `altura ${h}`);
  // alvos de toque: Reproduzir, Mover/Remover, a alça e os campos do Intervalo
  await mp.locator('[data-testid="animation-timing"]').waitFor();
  const sizes = await mp.evaluate(() => {
    const pane = document.querySelector('[data-testid="animation-pane"]') as HTMLElement;
    const hOf = (el: Element | null): number => Math.round(el?.getBoundingClientRect().height ?? 0);
    const timing = pane.querySelector('[data-testid="animation-timing"]');
    return {
      play: hOf(pane.querySelector('[data-action="play"]')),
      buttons: ['up', 'down', 'remove'].map((a) => hOf(pane.querySelector(`[data-action="${a}"]`))),
      handle: (() => {
        const r = pane.querySelector('[data-drag-handle]')?.getBoundingClientRect();
        return r ? [Math.round(r.width), Math.round(r.height)] : [0, 0];
      })(),
      fields: [...(timing?.querySelectorAll('.fui-Input, .fui-Dropdown') ?? [])].map(hOf),
    };
  });
  const sizesOk =
    sizes.play >= 44 &&
    sizes.buttons.every((x) => x >= 44) &&
    sizes.handle.every((x) => x >= 44) &&
    sizes.fields.length >= 6 &&
    sizes.fields.every((x) => x >= 44);
  check('7 toque: Reproduzir, Mover/Remover, alça e campos do Intervalo ≥ 44 px', sizesOk, JSON.stringify(sizes));
  await mp.screenshot({ path: join(outDir, '7-toque.png') });

  // arrastar com o DEDO (toques pelo CDP): no meio da linha = rolagem (não reordena); pela ALÇA = reordena
  const cdp = await mobile.newCDPSession(mp);
  const order = (): Promise<string> =>
    st(
      mp,
      '(s, id) => (s.doc.slides[id].timeline?.main ?? []).flatMap((g) => g.effects).map((e) => e.id + ":" + e.target.object).join(",")',
      tslide.id,
    );
  const fingerDrag = async (x: number, y0: number, y1: number): Promise<void> => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0, id: 1 }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 12, id: 1 }],
      });
      await mp.waitForTimeout(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await mp.waitForTimeout(300);
  };
  await prow.nth(1).scrollIntoViewIfNeeded();
  const o0 = await order();
  let b0 = (await prow.nth(0).boundingBox())!;
  let b1 = (await prow.nth(1).boundingBox())!;
  await fingerDrag(b0.x + b0.width / 2, b0.y + b0.height / 2, b1.y + b1.height * 0.8);
  const oBody = await order();
  await prow.nth(1).scrollIntoViewIfNeeded();
  b0 = (await prow.nth(0).boundingBox())!;
  b1 = (await prow.nth(1).boundingBox())!;
  const hb = (await prow.nth(0).locator('[data-drag-handle]').boundingBox())!;
  await fingerDrag(hb.x + hb.width / 2, hb.y + hb.height / 2, b1.y + b1.height * 0.8);
  const oHandle = await order();
  const ids0 = o0.split(',');
  const expected = [ids0[1], ids0[0], ...ids0.slice(2)].join(',');
  summary['touch'] = {
    slide: tslide.id,
    rowHeight: h,
    selected: sel.refs.length,
    sizes,
    drag: { before: o0, body: oBody, handle: oHandle, expected },
    problems: mProblems,
  };
  check(
    '7 toque: arrastar o meio da linha não reordena (rola); pela alça reordena',
    oBody === o0 && oHandle === expected,
    JSON.stringify(summary['touch']),
  );
  check('7 toque: sem erro de console', mProblems.length === 0, mProblems.slice(0, 5).join(' | '));
  await mobile.close();
  return problems;
}

const load0 = await machineLoad();
const copy = hasLocal ? copyLocalProject('subteste') : null;
const editor = await startEditor({ build: true, ...(copy ? { server: copy.server } : {}) });
const browser = await launchEdge({ headed: HEADED });
try {
  summary['buildMs'] = Math.round(editor.buildMs ?? 0);
  const scan = scanBuild(editor.outDir!);
  check('A0 build sem texto interno', scan.length === 0, scan.join(', '));
  await run(browser, editor.base, copy);
} catch (e) {
  check('cenário terminou', false, (e as Error).stack ?? String(e));
} finally {
  await browser.close();
  await editor.close();
  copy?.cleanup();
}
summary['load'] = { start: load0, end: await machineLoad() };
summary['checks'] = checks;
writeFileSync(join(outDir, 'E10.json'), JSON.stringify(summary, null, 2));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} conferências OK — ${join(outDir, 'E10.json')}`);
process.exit(failed.length ? 1 : 0);
