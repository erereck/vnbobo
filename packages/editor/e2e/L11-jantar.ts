/**
 * Aceitação da F6 — L11 (c): o placar e o "tablet" numa CÓPIA do JANTAR (privado: só roda com `local/projects/jantar`;
 * sem ele, PULADO). O JANTAR não tem variáveis: o "estado" é cópia de slide (o censo puro `e2e/L11-census.ts` —
 * contadores que só mudam nos dígitos no MESMO lugar, grades de inventário, rótulos de variável). O roteiro:
 *
 * 1. o CENSO "antes" na cópia, a linha de base do verificador (códigos) e o PLANO estrutural da reforma
 *    (`reformPlan`: as pílulas do placar, onde ele sobe, o intervalo do minigame; a grade que fica, quem abre e fecha
 *    cada uma, o que muda entre as cópias);
 * 2. no EDITOR (build de produção, Edge): Arquivo › **Concluir migração** NA CÓPIA (o passo do Erick — pergunta 12; o
 *    original não é tocado) e a REFORMA pela interface (`e2e/L11-jantar-reform.ts`, rótulos visíveis, contada como o
 *    E14-novice): apagar as pílulas copiadas; Variáveis › Placar + HUD do Capítulo › Contador (o A.1 passos 1–4);
 *    "Mudar variável: Somar 1" onde o placar subia; Placar = 0 ao entrar no minigame; o HUD só nos slides dele; o
 *    tablet: Etapa, "Visível quando" no que muda entre as cópias, "Ir e voltar" em quem abre, "Voltar" no X, as cópias
 *    por "Excluir e Redirecionar…";
 * 3. JOGAR a cópia reformada na PRÉVIA do editor (Do Slide Atual): o HUD 0 → 1 → 2 → 3 nos aros, errar → recomeça com
 *    0; o tablet de cada etapa mostra o objetivo e os itens daquela etapa e o X volta a quem abriu;
 * 4. o gravado: válido, íntegro; `{Placar}` UMA vez (no HUD); grades 3 → 1; as pílulas copiadas a menos (contadas);
 *    o HUD oculto fora do minigame; o verificador sem achado NOVO fora da lógica.
 *
 * Com `--after <pasta>` (um projeto reformado pelo Erick/amigo à mão), mede o mesmo critério nele.
 *
 * Uso: `node packages/editor/e2e/L11-jantar.ts [--headed] [--after <pasta>]` — resumo em
 * `local/.cache/editor/L11/L11-jantar.json` (privado: números e IDs opacos, nenhum texto do jogo).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import type { Project, SectionFile } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { checkDisk, installCounter, machineLoad, st, waitSaved } from './E14-lib.ts';
import { census, reformPlan, type Census, type ReformPlan } from './L11-census.ts';
import { reform, thumbAt, type ReformLog } from './L11-jantar-reform.ts';
import { KLM, L11_OUT, L11Report, measured, rest, ribbon, tab, type Measured } from './L11-lib.ts';
import {
  copyLocalProject,
  FOREGROUND_ARGS,
  launchEdge,
  REPO_ROOT,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const report = new L11Report('L11-jantar');
const check = report.check.bind(report);
const SRC = join(REPO_ROOT, 'local', 'projects', 'jantar');

function readProject(dir: string): { project: Project; sections: SectionFile[] } {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return { project, sections };
}

/** Códigos do verificador (com a contagem). */
function codes(project: Project, sections: readonly SectionFile[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of verifyProject(project, [...sections]).issues)
    out[`${i.severity}:${i.code}`] = (out[`${i.severity}:${i.code}`] ?? 0) + 1;
  return out;
}

if (!existsSync(join(SRC, 'project.json'))) {
  console.log('L11-jantar: sem local/projects/jantar — PULADO');
  process.exit(0);
}

// -------------------------------------------------------------------------------------------------------------------
// a PRÉVIA do editor (Do Slide Atual) — jogar a cópia reformada
// -------------------------------------------------------------------------------------------------------------------

const previewAt = (page: Page): Promise<string | null> =>
  st<string | null>(page, "(s) => s.view.ext['preview']?.at ?? null");

async function waitAt(page: Page, want: string, ms = 15_000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if ((await previewAt(page)) === want) return true;
    await page.waitForTimeout(25);
  }
  return false;
}

/** O valor do Contador do HUD na prévia ("(sem HUD)" quando o HUD está oculto neste slide). */
const previewHud = (page: Page, hud: string): Promise<string> =>
  page.evaluate((h) => {
    const layer = document.querySelector<HTMLElement>(`[data-testid="preview-stage"] .nv-slide[data-nv-slide="${h}"]`);
    if (!layer) return '(sem HUD)';
    const cs = getComputedStyle(layer);
    if (cs.visibility === 'hidden' || cs.display === 'none' || layer.getBoundingClientRect().width === 0)
      return '(sem HUD)';
    return (layer.querySelector('[data-nv-name="Valor do contador"]')?.textContent ?? '').trim();
  }, hud);

/** O objeto aparece na prévia agora? */
const previewShown = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((oid) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="preview-stage"] .nv-o[data-nv-id="${oid}"]`);
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && r.width > 0;
  }, id);

/** O mouse fora do palco da prévia (um obstáculo que passa por baixo do cursor parado não "encosta" nele). */
async function mouseAway(page: Page): Promise<void> {
  await page.mouse.move(2, 2);
}

/**
 * Clica num objeto da prévia: espera ele aparecer (as animações de entrada) e, se `avoid` lista obstáculos ("Ao passar
 * o mouse") que se mexem, espera nenhum estar perto do ponto do clique; depois tira o mouse do palco.
 */
async function clickInPreview(page: Page, id: string, avoid: readonly string[] = []): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < 6000 && !(await previewShown(page, id))) await page.waitForTimeout(30);
  const sel = (oid: string): string => `[data-testid="preview-stage"] .nv-o[data-nv-id="${oid}"]`;
  for (let k = 0; k < 200; k++) {
    const point = await page.evaluate(
      ({ target, others }) => {
        const el = document.querySelector(target);
        const r = el?.getBoundingClientRect();
        if (!el || !r || r.width === 0) return null;
        // o toque vale para o objeto PINTADO mais de cima no ponto (FORMATO §6): um ponto do alvo que nenhum objeto
        // desenhado DEPOIS dele (mais acima) cubra — o mais perto do centro (como a pessoa toca na parte que aparece)
        const all = [...document.querySelectorAll<HTMLElement>('[data-testid="preview-stage"] .nv-o')];
        const above = all
          .slice(all.indexOf(el as HTMLElement) + 1)
          .filter((o) => !el.contains(o) && !o.contains(el))
          .filter((o) => {
            const cs = getComputedStyle(o);
            return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
          })
          .map((o) => o.getBoundingClientRect());
        const covered = (px: number, py: number): boolean =>
          above.some((b) => b.width > 0 && px >= b.left && px <= b.right && py >= b.top && py <= b.bottom);
        let x = r.left + r.width / 2;
        let y = r.top + r.height / 2;
        if (covered(x, y)) {
          let best: { x: number; y: number; d: number } | null = null;
          for (let i = 1; i < 10; i++)
            for (let j = 1; j < 10; j++) {
              const px = r.left + (r.width * i) / 10;
              const py = r.top + (r.height * j) / 10;
              const d = Math.hypot(px - x, py - y);
              if (!covered(px, py) && (!best || d < best.d)) best = { x: px, y: py, d };
            }
          if (best) {
            x = best.x;
            y = best.y;
          }
        }
        for (const o of others) {
          const b = document.querySelector(o)?.getBoundingClientRect();
          if (b && b.width > 0 && x > b.left - 24 && x < b.right + 24 && y > b.top - 24 && y < b.bottom + 24)
            return { x, y, clear: false };
        }
        return { x, y, clear: true };
      },
      { target: sel(id), others: avoid.map(sel) },
    );
    if (!point) return false;
    if (point.clear) {
      await page.mouse.click(point.x, point.y);
      await mouseAway(page);
      return true;
    }
    await page.waitForTimeout(25);
  }
  return false;
}

/** Objetos com "Ao passar o mouse" de cada slide (os obstáculos). */
function hoverIds(sections: readonly SectionFile[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of sections)
    for (const s of f.slides) {
      const ids: string[] = [];
      const walk = (list: readonly import('@vnbobo/format').SceneObject[]): void => {
        for (const o of list) {
          if (o.on?.hover?.length) ids.push(o.id);
          if (o.kind === 'group') walk(o.children);
        }
      };
      walk(s.objects);
      if (ids.length) out.set(s.id, ids);
    }
  return out;
}

/** Os cliques que levam de `from` a `to` só por CLIQUE (busca em largura nos links dos objetos; nada de passar o mouse). */
function clickPath(
  sections: readonly SectionFile[],
  from: string,
  to: string,
): { slide: string; object: string }[] | null {
  const slides = sections.flatMap((f) => f.slides);
  const index = new Map(slides.map((s, i) => [s.id, i] as const));
  const nextOf = (i: number): string | undefined => slides[i + 1]?.id;
  const prev = new Map<string, { slide: string; object: string }>();
  const queue = [from];
  const seen = new Set([from]);
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    const i = index.get(cur)!;
    const walk = (list: readonly import('@vnbobo/format').SceneObject[]): void => {
      for (const o of list) {
        for (const a of o.on?.click ?? []) {
          const dest = a.do === 'goto' ? a.slide : a.do === 'next' ? nextOf(i) : undefined;
          if (dest && !seen.has(dest) && index.has(dest)) {
            seen.add(dest);
            prev.set(dest, { slide: cur, object: o.id });
            queue.push(dest);
          }
        }
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(slides[i]!.objects);
  }
  if (!seen.has(to)) return null;
  const path: { slide: string; object: string }[] = [];
  for (let at = to; at !== from;) {
    const step = prev.get(at)!;
    path.unshift(step);
    at = step.slide;
  }
  return path;
}

/**
 * Como ERRAR no minigame depois do 1º ponto (estrutural): um objeto com "Ao passar o mouse" que leva a um slide do
 * minigame cujo clique volta ao 1º slide (a tela de derrota), num slide alcançável por cliques a partir do slide do 1º
 * ponto. Devolve os cliques até o obstáculo (do 1º slide), o obstáculo e o clique da derrota.
 */
function missPlan(
  sections: readonly SectionFile[],
  score: NonNullable<ReformPlan['score']>,
): {
  toObstacle: { slide: string; object: string }[];
  obstacle: { slide: string; object: string };
  fail: { slide: string; object: string };
} | null {
  const slides = sections.flatMap((f) => f.slides);
  const byId = new Map(slides.map((s) => [s.id, s] as const));
  const inRange = new Set(score.range);
  const backToStart = (id: string): string | null => {
    for (const o of byId.get(id)?.objects ?? [])
      if ((o.on?.click ?? []).some((a) => a.do === 'goto' && a.slide === score.start)) return o.id;
    return null;
  };
  const first = score.increments[0]!.to;
  const toFirst = clickPath(sections, score.start, first);
  if (!toFirst) return null;
  for (const id of score.range) {
    for (const o of byId.get(id)?.objects ?? []) {
      const dest = (o.on?.hover ?? []).find((a) => a.do === 'goto' && inRange.has(a.slide));
      const failSlide = dest && dest.do === 'goto' ? dest.slide : null;
      const failObject = failSlide ? backToStart(failSlide) : null;
      if (!failSlide || !failObject) continue;
      const fromFirst = clickPath(sections, first, id);
      if (!fromFirst) continue;
      return {
        toObstacle: [...toFirst, ...fromFirst],
        obstacle: { slide: id, object: o.id },
        fail: { slide: failSlide, object: failObject },
      };
    }
  }
  return null;
}

/** Passa o mouse por cima de um objeto da prévia (o "Ao passar o mouse"). */
async function hoverInPreview(page: Page, id: string): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < 6000 && !(await previewShown(page, id))) await page.waitForTimeout(30);
  const box = await page.locator(`[data-testid="preview-stage"] .nv-o[data-nv-id="${id}"]`).first().boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
}

/** Abre a prévia no slide (miniatura › Apresentação de Slides › Do Slide Atual). */
async function previewFrom(page: Page, slide: string): Promise<boolean> {
  await thumbAt(page, slide);
  await tab(page, 'Apresentação de Slides');
  await ribbon(page).getByRole('button', { name: 'Do Slide Atual' }).click();
  return waitAt(page, slide, 30_000);
}

async function closePreview(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 }).catch(() => undefined);
  await rest(page);
}

/** Toca no palco da prévia até sair do slide (falas: o 1º toque completa o texto). */
async function tapThrough(page: Page, from: string): Promise<void> {
  const stage = await page.locator('[data-testid="preview-stage"]').boundingBox();
  for (let k = 0; k < 6 && (await previewAt(page)) === from; k++) {
    if (stage) await page.mouse.click(stage.x + stage.width * 0.5, stage.y + stage.height * 0.55);
    await page.waitForTimeout(500);
  }
}

/** JOGAR a cópia reformada na prévia (passo 3 do cabeçalho). */
async function playReformed(
  page: Page,
  plan: ReformPlan,
  sections: readonly SectionFile[],
  hud: string,
  log: ReformLog,
) {
  const out: Record<string, unknown> = {};
  const score = plan.score;
  if (score) {
    // o minigame do 1º slide: 0 → 1 → 2 → 3, pelo caminho só de cliques até cada slide onde o placar sobe
    const ok = await previewFrom(page, score.start);
    const avoid = hoverIds(sections);
    await mouseAway(page);
    const climb: string[] = [await previewHud(page, hud)];
    const stuck: Record<string, unknown>[] = [];
    let at = score.start;
    let walked = ok;
    for (const inc of score.increments) {
      const path = clickPath(sections, at, inc.to);
      if (!path) {
        walked = false;
        break;
      }
      for (const step of path) {
        const reached = await waitAt(page, step.slide, 10_000);
        const clicked = reached && (await clickInPreview(page, step.object, avoid.get(step.slide) ?? []));
        if (!reached || !clicked) {
          walked = false;
          stuck.push({ value: inc.value, want: step.slide, object: step.object, at: await previewAt(page), reached });
          break;
        }
      }
      if (!walked) break;
      walked = await waitAt(page, inc.to, 10_000);
      if (!walked) stuck.push({ value: inc.value, want: inc.to, at: await previewAt(page) });
      await page.waitForTimeout(300);
      climb.push(await previewHud(page, hud));
      at = inc.to;
    }
    out['climb'] = climb;
    out['walked'] = walked;
    out['stuck'] = stuck;
    await page.screenshot({ path: join(L11_OUT, 'c-previa-placar.png') });
    check(
      walked && climb.join('|') === ['0', ...score.increments.map((i) => String(i.value))].join('|'),
      `(c) prévia: o placar do HUD ${climb.join(' → ')} nos aros do minigame do JANTAR (era a pílula copiada)`,
      out,
    );
    await closePreview(page);
    // ERRAR recomeça com 0: depois do 1º ponto, passar o dedo/mouse num obstáculo (o "Ao passar o mouse" leva à tela de
    // derrota) e, na derrota, o clique que volta ao 1º slide do minigame
    const miss = missPlan(sections, score);
    if (miss && (await previewFrom(page, score.start))) {
      for (const step of miss.toObstacle) {
        await waitAt(page, step.slide, 10_000);
        await clickInPreview(page, step.object, avoid.get(step.slide) ?? []);
      }
      await waitAt(page, miss.obstacle.slide, 10_000);
      await page.waitForTimeout(300);
      const one = await previewHud(page, hud);
      await hoverInPreview(page, miss.obstacle.object);
      const failed = await waitAt(page, miss.fail.slide, 10_000);
      const onFail = await previewHud(page, hud);
      await clickInPreview(page, miss.fail.object);
      const again = await waitAt(page, score.start, 10_000);
      await page.waitForTimeout(300);
      const zero = await previewHud(page, hud);
      out['restart'] = { one, failed, onFail, again, zero, steps: miss.toObstacle.length };
      check(
        one === '1' && failed && again && zero === '0',
        '(c) prévia: errar (passar num obstáculo depois do 1º ponto) leva à derrota e o minigame recomeça com o placar 0',
        out['restart'],
      );
      await closePreview(page);
    } else check(false, '(c) prévia: o caminho até um obstáculo depois do 1º ponto', { miss: !!miss });
  }
  const grid = plan.grid;
  if (grid) {
    // cada etapa: abrir pela miniatura de quem abre, conferir o que aparece e voltar pelo X
    const keepObjects = (era: number): Record<string, boolean> => {
      const want: Record<string, boolean> = {};
      for (const v of grid.variants) {
        const id = v.slide === grid.keep ? v.object : log.pasted[v.object];
        if (!id) continue;
        const c = v.cond;
        want[id] = c.op === '<' ? era < c.value : c.op === '>=' ? era >= c.value : era === c.value;
      }
      return want;
    };
    const eras: Record<string, unknown> = {};
    let allOk = true;
    for (const o of grid.openers) {
      const opened = await previewFrom(page, o.slide);
      // o toque em quem abre (na parte dele que aparece) e por onde a prévia passa logo depois
      const clicked = await clickInPreview(page, o.object);
      const trail: (string | null)[] = [];
      for (let k = 0; k < 8; k++) {
        trail.push(await previewAt(page));
        await page.waitForTimeout(150);
      }
      // pelas falas (que só avançam) até a grade
      for (let k = 0; k < 6 && !(await waitAt(page, grid.keep, 1500)); k++)
        await tapThrough(page, (await previewAt(page)) ?? '');
      const atGrid = await waitAt(page, grid.keep, 5000);
      await page.waitForTimeout(500);
      const want = keepObjects(o.era);
      const seen: Record<string, boolean> = {};
      for (const id of Object.keys(want)) seen[id] = await previewShown(page, id);
      const hudHere = await previewHud(page, hud);
      await page.screenshot({ path: join(L11_OUT, `c-previa-tablet-${o.era}.png`) });
      await clickInPreview(page, grid.closer);
      const back = await waitAt(page, o.slide, 8000);
      const ok = opened && atGrid && back && JSON.stringify(seen) === JSON.stringify(want) && hudHere === '(sem HUD)';
      allOk &&= ok;
      eras[`etapa ${o.era}`] = {
        opened,
        clicked,
        trail: [...new Set(trail)],
        atGrid,
        back,
        want,
        seen,
        hud: hudHere,
      };
      await closePreview(page);
    }
    out['tablet'] = eras;
    check(
      allOk,
      `(c) prévia: o tablet ÚNICO mostra o objetivo e os itens de cada etapa (${grid.openers.length}), sem o HUD, e o X volta a quem abriu`,
      eras,
    );
  }
  return out;
}

const copy = copyLocalProject('jantar');
let failed = false;
try {
  // -------------------------------------------------------------------------------------------------------------
  // 1. o censo "antes", a linha de base do verificador e o plano (na CÓPIA — o original é só lido)
  // -------------------------------------------------------------------------------------------------------------
  const before = readProject(copy.dir);
  const cBefore = census(before.project, before.sections);
  const vBefore = codes(before.project, before.sections);
  const plan = reformPlan(before.sections);
  report.set('censoAntes', cBefore);
  report.set('verificadorAntes', vBefore);
  report.set('plano', {
    pilulas: plan.score?.pills.length ?? null,
    cadeiaDoPlacar: plan.score?.chain.objects.length ?? null,
    slidesDoMinigame: plan.score?.range.length ?? null,
    ondeSobe: plan.score?.increments.length ?? null,
    grades: plan.grid ? 1 + plan.grid.copies.length : null,
    variacoes: plan.grid?.variants.length ?? null,
  });
  check(
    cBefore.variables === 0 && cBefore.gridSlides === 3,
    `1. censo antes: ${cBefore.slides} slides, 0 variáveis, ${cBefore.gridSlides} grades de inventário (o "tablet" em 3 cópias), ${cBefore.copiedCounters.objects} contadores copiados em ${cBefore.copiedCounters.chains} cadeias`,
    cBefore,
  );
  check(
    !!plan.score && !!plan.grid,
    `1. o plano estrutural: o placar (${plan.score?.chain.objects.length ?? 0} pílulas na cadeia + ${(plan.score?.pills.length ?? 0) - (plan.score?.chain.objects.length ?? 0)} no mesmo lugar, ${plan.score?.increments.length ?? 0} lugares onde sobe, ${plan.score?.range.length ?? 0} slides de minigame) e o tablet (${plan.grid ? plan.grid.copies.length + 1 : 0} grades, ${plan.grid?.variants.length ?? 0} variações)`,
    report.data['plano'],
  );
  const migratingBefore = !existsSync(join(copy.dir, 'editor.json'));
  report.set('migrandoAntes', migratingBefore);

  // -------------------------------------------------------------------------------------------------------------
  // 2. o editor: Concluir migração (na cópia) e a reforma pela interface
  // -------------------------------------------------------------------------------------------------------------
  const editor = await startEditor({ build: !args.includes('--dev'), server: copy.server });
  const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
  let log: ReformLog | null = null;
  try {
    report.set('load', await machineLoad());
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const seen = watchProblems(page);
    const t0 = performance.now();
    await page.goto(`${editor.base}?project=local/jantar`);
    const opened = await waitOpened(page, 240_000);
    check(opened.ok, `2. a cópia do JANTAR aberta (${Math.round(performance.now() - t0)} ms)`, opened.errors);
    await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 120_000 });
    await installCounter(page);
    await rest(page);
    if (migratingBefore) {
      await page.getByTestId('file-tab').click();
      await page.getByTestId('backstage-conclude').click();
      await page.getByTestId('dialog-conclude').waitFor({ timeout: 10_000 });
      await page.getByTestId('conclude-confirm').click();
      await page.waitForFunction(
        () =>
          (
            (
              window as unknown as {
                __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } };
              }
            ).__vnboboEditor.store.getState().view.ext['io'] as { migrating?: boolean } | undefined
          )?.migrating === false,
        null,
        { timeout: 240_000 },
      );
      await page.getByRole('button', { name: 'Voltar ao projeto' }).click();
      const ed = JSON.parse(readFileSync(join(copy.dir, 'editor.json'), 'utf8')) as { state: string };
      check(
        ed.state === 'owned',
        '2. Concluir migração NA CÓPIA (o passo do Erick, pergunta 12): editor.json "owned"',
        ed,
      );
    }
    const a1: Record<string, Measured<unknown>> = {};
    log = await reform(page, plan, async () => {
      a1['1 Variáveis › Placar'] = await measured(page, async () => {
        await tab(page, 'Jogo');
        await ribbon(page).getByRole('button', { name: 'Variáveis', exact: true }).click();
        await page.getByRole('textbox', { name: 'Nome da nova variável' }).click();
        await page.keyboard.type('Placar');
        await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
        await page.waitForTimeout(400);
        return { result: null, chars: 6, steps: 1 };
      });
      a1['2 HUD do Capítulo…'] = await measured(page, async () => {
        await ribbon(page).getByRole('button', { name: 'HUD do Capítulo (placar, vida, mochila)…' }).click();
        await page.getByTestId('hud-edit-band').waitFor({ timeout: 60_000 });
        return { result: null, chars: 0, steps: 1 };
      });
      a1['3 Componentes › Contador'] = await measured(page, async () => {
        await tab(page, 'Inserir');
        await ribbon(page).getByRole('button', { name: 'Componentes', exact: true }).click();
        await page.getByRole('menuitem', { name: /^Contador/ }).click();
        const dialog = page.getByRole('dialog', { name: 'Contador', exact: true });
        await dialog.waitFor({ timeout: 15_000 });
        await dialog.getByRole('button', { name: 'OK', exact: true }).click();
        await dialog.waitFor({ state: 'detached' });
        return { result: null, chars: 0, steps: 1 };
      });
      a1['4 Fechar HUD'] = await measured(page, async () => {
        await page.getByTestId('hud-edit-band').getByRole('button', { name: 'Fechar HUD' }).click();
        await page.getByTestId('hud-edit-band').waitFor({ state: 'detached', timeout: 30_000 });
        return { result: null, chars: 0, steps: 1 };
      });
    });
    const clicks = Object.values(a1).reduce((n, m) => n + m.clicks, 0);
    const keys = Object.values(a1).flatMap((m) => m.keys);
    report.set('A1passos1a4', { clicks, keys, klmS: KLM(clicks, 6, 4), steps: a1 });
    check(
      clicks <= 10 && keys.length === 0,
      `2. no JANTAR: Placar + HUD do Capítulo + Contador em ${clicks} cliques (A.1 passos 1–4 = 10), 0 tecla de comando`,
      a1,
    );
    const steps = Object.values(log.steps);
    const total = {
      clicks: steps.reduce((n, m) => n + m.clicks, 0) + clicks,
      keys: [...steps.flatMap((m) => m.keys), ...keys],
      deletes: plan.score?.pills.length ?? 0,
      chars: steps.reduce((n, m) => n + m.chars, 0) + 6,
    };
    report.set('reforma', { total, passos: log.steps, colados: Object.keys(log.pasted).length });
    for (const issue of log.issues) check(false, `2. reforma: ${issue}`);
    check(
      log.issues.length === 0 && total.keys.length === 0,
      `2. a REFORMA pela interface (o placar no HUD incluído): ${total.clicks} cliques + ${total.deletes} Delete + ${total.chars} caracteres, ${total.keys.length} tecla de comando (~${KLM(total.clicks, total.chars, steps.length + 4)} s KLM)`,
      { total, issues: log.issues },
    );
    const hud = await st<string | null>(page, '(s) => s.doc.project.chapters[0].hud?.slide ?? null');
    // o HUD no palco de um slide do minigame
    const mid = plan.score?.range[Math.floor(plan.score.range.length / 2)];
    if (mid) await thumbAt(page, mid);
    await page
      .waitForSelector(`[data-testid="slide-canvas"] [data-hud-layer="${hud}"] .nv-slide`, { timeout: 60_000 })
      .catch(() => undefined);
    const onStage = (await page.locator(`[data-testid="slide-canvas"] [data-hud-layer="${hud}"]`).count()) > 0;
    check(!!hud && onStage, '2. o HUD do capítulo criado e desenhado no palco de um slide do minigame', { onStage });
    await page.getByRole('button', { name: 'Salvar', exact: true }).first().click();
    check(await waitSaved(page, 300_000), '2. gravado (na cópia)');

    // ---------------------------------------------------------------------------------------------------------
    // 3. jogar a cópia reformada na PRÉVIA
    // ---------------------------------------------------------------------------------------------------------
    if (hud) {
      const saved = readProject(copy.dir);
      report.set('previa', await playReformed(page, plan, saved.sections, hud, log));
    }
    const real = seen.filter((x) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(x));
    check(real.length === 0, '2. 0 erro de console/página/HTTP no editor', seen);
    await ctx.close();
  } finally {
    await browser.close();
    await editor.close();
  }

  // -------------------------------------------------------------------------------------------------------------
  // 4. o gravado: válido, íntegro, o critério (c) medido
  // -------------------------------------------------------------------------------------------------------------
  const d = checkDisk(copy.dir);
  // a CÓPIA só tem os JSON (`copyLocalProject`: as imagens vêm do original pelo servidor) — o "arquivo do asset não
  // existe" da conferência de arquivos é da cópia, não do projeto
  const assetsOnlyInOriginal = d.errors.filter((e) => e.startsWith('asset.missing:')).length;
  const realErrors = d.errors.filter((e) => !e.startsWith('asset.missing:'));
  report.set('assetsSoNoOriginal', assetsOnlyInOriginal);
  check(realErrors.length === 0, '4. o gravado: válido, íntegro, verificador sem ERRO', realErrors.slice(0, 10));
  const after = readProject(copy.dir);
  const cAfter = census(after.project, after.sections);
  const vAfter = codes(after.project, after.sections);
  report.set('censoDepois', cAfter);
  report.set('verificadorDepois', vAfter);
  check(
    cAfter.labels.inHud === 1 && cAfter.labels.elsewhere === 0,
    `(c) o {Placar} UMA vez, no HUD (${cAfter.labels.inHud} no HUD, ${cAfter.labels.elsewhere} fora)`,
    cAfter.labels,
  );
  check(cAfter.gridSlides === 1, `(c) grades do tablet ${cBefore.gridSlides} → ${cAfter.gridSlides}`, cAfter);
  const removed = cBefore.copiedCounters.objects - cAfter.copiedCounters.objects;
  check(
    !!plan.score &&
      removed === plan.score.chain.objects.length &&
      cAfter.copiedCounters.chains === cBefore.copiedCounters.chains - 1,
    `(c) pílulas do placar removidas: contadores copiados ${cBefore.copiedCounters.objects} → ${cAfter.copiedCounters.objects} (${cBefore.copiedCounters.chains} → ${cAfter.copiedCounters.chains} cadeias; ${plan.score?.pills.length ?? 0} pílulas apagadas com as do mesmo lugar)`,
    { before: cBefore.copiedCounters, after: cAfter.copiedCounters },
  );
  {
    const huds = new Set(after.project.chapters.flatMap((ch) => (ch.hud ? [ch.hud.slide] : [])));
    const range = new Set(plan.score?.range ?? []);
    const all = after.sections.flatMap((f) => f.slides).filter((sl) => !huds.has(sl.id));
    // num slide de minigame o HUD já nasce oculto (`module`), a não ser com "Mostrar o HUD neste slide"
    const shows = (sl: (typeof all)[number]): boolean => (sl.module ? sl.hud === 'show' : sl.hud !== 'hide');
    const outside = all.filter((sl) => !range.has(sl.id));
    const showing = outside.filter(shows).length;
    const hiddenInGame = all.filter((sl) => range.has(sl.id) && !shows(sl)).length;
    check(
      !!plan.score && showing === 0 && hiddenInGame === 0,
      `(c) o HUD só no minigame: aparece nos ${range.size} slides dele e em ${showing} dos ${outside.length} outros (oculto em ${cAfter.hudHidden}; o slide do HUD fora da conta)`,
      { showing, hiddenInGame, hidden: cAfter.hudHidden, slides: cAfter.slides },
    );
  }
  const novos = Object.keys(vAfter).filter((k) => !(k in vBefore));
  report.set('codigosNovos', novos);
  check(
    novos.every((k) => /^(info|warn):logic\./.test(k)),
    `(c) o verificador sem achado NOVO fora da lógica (${novos.join(', ') || 'nenhum'})`,
    novos,
  );

  // -------------------------------------------------------------------------------------------------------------
  // --after: um projeto reformado À MÃO (o mesmo critério)
  // -------------------------------------------------------------------------------------------------------------
  const afterDir = opt('--after');
  if (afterDir) {
    const r = readProject(afterDir);
    const c: Census = census(r.project, r.sections);
    const v = codes(r.project, r.sections);
    report.set('censoReformadoAMao', c);
    check(
      c.labels.inHud >= 1 && c.labels.elsewhere === 0,
      `(c) reformado à mão: rótulos de variável só no HUD (${c.labels.inHud})`,
      c.labels,
    );
    check(c.gridSlides <= 1, `(c) reformado à mão: grades do tablet ${cBefore.gridSlides} → ${c.gridSlides}`, c);
    check(
      c.copiedCounters.objects < cBefore.copiedCounters.objects,
      `(c) reformado à mão: contadores copiados ${cBefore.copiedCounters.objects} → ${c.copiedCounters.objects}`,
      c.copiedCounters,
    );
    const n = Object.keys(v).filter((k) => !(k in vBefore) && !/^(info|warn):logic\./.test(k));
    check(n.length === 0, '(c) reformado à mão: o verificador sem achado novo fora da lógica', n);
  }
} catch (e) {
  failed = true;
  check(false, `roteiro interrompido: ${(e as Error).message}`, (e as Error).stack);
} finally {
  copy.cleanup();
  const path = report.write();
  console.log(`\nL11-jantar: ${report.failed.length ? `${report.failed.length} FALHA(S)` : 'tudo ok'} — ${path}`);
  process.exit(report.failed.length || failed ? 1 : 0);
}
