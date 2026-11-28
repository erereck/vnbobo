/**
 * Aceitação da F6 — o ERICK escreve um minigame em TS no editor e joga no celular (L11 (d); PLANO_F6 L11, DECISOES #8
 * e #11) no MICROSOFT EDGE instalado: o EDITOR no BUILD DE PRODUÇÃO (`e2e/support.ts`) sobre um projeto SINTÉTICO
 * (Início, o slide "Heli" de FORMAS — Heli, Inimigo, Tiro, Tempo —, Venceu e Perdeu; nada dos jogos):
 *
 * 1. Exibir › Guia Desenvolvedor; Desenvolvedor › Novo Script › Minigame (módulo) › nome "heli" › Criar; o Heli
 *    (`e2e/L11-heli-source.ts`, ≤ 150 linhas, só `ctx`) colado no Editor de Scripts e salvo;
 * 2. ligado pelo **Minigame deste slide** (menu da miniatura): Minigame = Heli, Se vencer → Venceu, Se perder → Perdeu —
 *    sem o JSON do Objeto;
 * 3. Jogar (F5): jogando com ↑ ↓ | Fogo na tela; com a prévia aberta (Alt+F11 encaixa o Editor de Scripts) mudar a
 *    VELOCIDADE e salvar → o jogo recarrega com o código novo em ≤ 1 s (5 vezes, p95; o Console mostra
 *    "Heli: inimigos a N pt/s"); um ERRO DE DIGITAÇÃO aparece em Problemas e some ao corrigir;
 * 4. Jogo › Publicar ("Só gerar a pasta"): o site no Android EMULADO 800 × 360 com TOQUES reais (↑ ↓ | Fogo): seguindo
 *    a faixa do inimigo mais próximo e atirando → VENCE por tempo → slide "Venceu"; sem tocar → um inimigo passa →
 *    PERDE → slide "Perdeu"; 0 erro de console/página/HTTP, 0 violação de CSP (`securitypolicyviolation`), o script
 *    pedido em `game/scripts/heli.js`;
 * 5. **Jogar no Celular** (a prévia na rede, que agora leva os scripts com a confiança — Pedido 4 da L04-B): o
 *    "celular" abre o endereço do QR e o MESMO Heli roda (controles na tela) e vence.
 *
 * A partida "vence 100/100 sementes seguindo a faixa e atirando / perde 100/100 sem atirar" está no hospedeiro falso
 * (`test/l11-heli.test.ts`).
 *
 * Uso: `node packages/editor/e2e/L11-heli.ts [--headed] [--dev] [--base <url> --projects <pasta>]` — resumo e prints em
 * `local/.cache/editor/L11/` (`L11-heli.json`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from 'playwright-core';
import type { Project } from '@vnbobo/format';
import { resolvePlayerDist, serveStatic } from '@vnbobo/cli/site';
import { vnboboPaths } from '../../cli/src/paths.ts';
import { ANDROID, machineLoad, median, p95, st } from './E14-lib.ts';
import { HELI_SHAPES, HELI_SOURCE, HELI_SPEED_LINE } from './L11-heli-source.ts';
import { L11_OUT, L11Report, rest, ribbon, tab, type Json } from './L11-lib.ts';
import {
  FOREGROUND_ARGS,
  launchEdge,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const report = new L11Report('L11-heli');
const check = report.check.bind(report);

// --- o projeto sintético ---------------------------------------------------------------------------------------------
const reuse = opt('--base');
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l11-heli-'));
const projects = opt('--projects') ?? join(root, 'local', 'projects');
mkdirSync(projects, { recursive: true });
const ID = `l11heli${reuse ? Date.now().toString(36) : ''}`;
const S = { inicio: 'jogo.s1', heli: 'jogo.s2', venceu: 'jogo.s3', perdeu: 'jogo.s4' } as const;
{
  const dir = join(projects, ID);
  mkdirSync(join(dir, 'chapters', 'jogo'), { recursive: true });
  const base = JSON.parse(
    readFileSync(join(REPO_ROOT, 'packages', 'editor', 'templates', 'novela-visual', 'project.json'), 'utf8'),
  ) as Project;
  const text = (t: string, size = 26, color = '#FFFFFF') => ({
    anchor: 'ctr',
    autofit: 'none',
    insets: { l: 10, t: 6, r: 10, b: 6 },
    wrap: true,
    paragraphs: [{ align: 'ctr', runs: [{ text: t, font: 'Calibri', size, color, bold: true }] }],
  });
  const shape = (
    sid: string,
    n: number,
    name: string,
    box: { x: number; y: number; w: number; h: number },
    color: string,
    extra: Json = {},
  ): Json => ({
    id: `${sid}/${n}`,
    name,
    kind: 'shape',
    ...box,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color },
    ...extra,
  });
  const button = (sid: string, label: string, to: string): Json =>
    shape(sid, 2, label, { x: 330, y: 300, w: 300, h: 70 }, '#4472C4', {
      text: text(label, 24),
      on: { click: [{ do: 'goto', slide: to }] },
      ui: true,
    });
  const title = (sid: string, t: string, color: string): Json =>
    shape(sid, 1, 'Título', { x: 230, y: 120, w: 500, h: 90 }, color, { text: text(t, 34) });
  const slide = (id: string, name: string, bg: string, objects: Json[]): Json => ({
    id,
    name,
    kind: 'exploration',
    hidden: false,
    advance: { onClick: false },
    background: { type: 'solid', color: bg },
    objects,
  });
  const slides = [
    slide(S.inicio, 'Início', '#1F2A44', [
      title(S.inicio, 'Heli', '#2B7CD3'),
      button(S.inicio, 'Jogar o Heli', S.heli),
    ]),
    slide(
      S.heli,
      'Heli',
      '#0E1A2B',
      HELI_SHAPES.map((p, i) =>
        shape(S.heli, i + 1, p.name, { x: p.x, y: p.y, w: p.w, h: p.h }, p.color, {
          geometry: { preset: p.geometry },
          ...('text' in p ? { text: text(p.text, 22) } : {}),
        }),
      ),
    ),
    slide(S.venceu, 'Venceu', '#2E7D32', [title(S.venceu, 'Venceu!', '#1B5E20'), button(S.venceu, 'De novo', S.heli)]),
    slide(S.perdeu, 'Perdeu', '#7B1F1F', [title(S.perdeu, 'Perdeu', '#4A0F0F'), button(S.perdeu, 'De novo', S.heli)]),
  ];
  const project = {
    ...base,
    id: ID,
    title: 'Heli de script (sintético)',
    description: 'Projeto sintético da aceitação da F6 (L11 (d)).',
    cover: { slide: S.inicio },
    start: S.inicio,
    variables: [],
    tables: [],
    assets: {},
    chapters: [
      {
        id: 'jogo',
        title: 'Capítulo 1',
        kind: 'story',
        start: S.inicio,
        onEnd: 'endShow',
        sections: [
          { id: 'cenas', title: 'Cenas', file: 'chapters/jogo/cenas.json', slides: slides.map((x) => x['id']) },
        ],
      },
    ],
  };
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project, null, 2));
  writeFileSync(
    join(dir, 'chapters', 'jogo', 'cenas.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'jogo', section: 'cenas', slides }, null, 2),
  );
}

const editor = reuse
  ? { base: reuse, mode: 'reuse', buildMs: 0, outDir: undefined as string | undefined, close: async () => undefined }
  : await startEditor({
      build: !args.includes('--dev'),
      // o player EM DIA (o mesmo do `vnbobo build`): "Jogar no Celular" e Publicar usam este
      server: {
        roots: { local: projects },
        playerDist: (await resolvePlayerDist(vnboboPaths(REPO_ROOT), (m) => console.log(m))).dir,
      },
    });
const browser: Browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
report.set('mode', editor.mode);
report.set('buildMs', Math.round(editor.buildMs ?? 0));

const win = (page: Page): Locator => page.getByTestId('code-window');
const problemsList = (page: Page): Locator => page.getByTestId('code-problems');
const consoleRows = (page: Page): Locator =>
  page.locator('[data-testid="code-console-dock"], [data-testid="code-window"]').getByRole('log');
const docText = (page: Page): Promise<string> => st<string>(page, '(s) => s.doc.files["scripts/heli.ts"] ?? ""');

/** Troca o texto inteiro da superfície do código (uma "colagem": um evento de entrada). */
async function setCode(page: Page, code: string): Promise<void> {
  await win(page).locator('.cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(code);
}

/** Espera o documento ter o script com `marker` (o Salvar do Editor de Scripts descarrega o rascunho). */
async function waitDoc(page: Page, marker: string): Promise<void> {
  await page.waitForFunction(
    (m) => {
      const w = window as unknown as {
        __vnboboEditor: { store: { getState(): { doc: { files: Record<string, string> } } } };
      };
      return (w.__vnboboEditor.store.getState().doc.files['scripts/heli.ts'] ?? '').includes(m);
    },
    marker,
    { timeout: 20_000 },
  );
}

/** Posições do Heli e dos inimigos na TELA (px do celular) — o que o jogador vê. */
interface Scene {
  heli: { y: number; h: number; x: number } | null;
  enemies: { x: number; y: number; w: number; h: number }[];
}
const scene = (page: Page): Promise<Scene> =>
  page.evaluate(() => {
    const vis = (el: Element): boolean => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0;
    };
    const h = [...document.querySelectorAll('[data-nv-name="Heli"]')].find(vis)?.getBoundingClientRect();
    const enemies = [...document.querySelectorAll('[data-nv-tag="inimigo"]')].filter(vis).map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    });
    return { heli: h ? { y: h.top, h: h.height, x: h.left } : null, enemies };
  });

/**
 * O jogador NÃO atira e DESVIA (sai da faixa do inimigo mais próximo), com toques de verdade em ↑ ↓ — até sair do
 * slide do minigame. Devolve se um inimigo PASSOU do Heli antes do fim (a derrota "por inimigo que passa").
 */
async function dodgeNoFire(
  page: Page,
  tap: (x: number, y: number) => Promise<void>,
  controls: Locator,
  slideNow: () => Promise<string | null>,
  slide: string,
  ms = 25_000,
): Promise<{ taps: number; passed: boolean }> {
  const boxOf = async (name: string) => {
    const b = await controls.getByRole('button', { name, exact: true }).first().boundingBox();
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
  };
  const up = await boxOf('↑');
  const down = await boxOf('↓');
  if (!up || !down) throw new Error('controles ↑ ↓ não estão na tela');
  const t0 = Date.now();
  let lastY = -1;
  let taps = 0;
  let passed = false;
  const stage = await page.evaluate(() => {
    const r = document.querySelector('.nv-slide')?.getBoundingClientRect();
    return r ? { top: r.top, h: r.height } : { top: 0, h: 360 };
  });
  while (Date.now() - t0 < ms && (await slideNow()) === slide) {
    const s = await scene(page);
    if (!s.heli) {
      await page.waitForTimeout(30);
      continue;
    }
    const heli = s.heli;
    // um inimigo AO LADO do Heli (na altura dele, noutra faixa) está passando: o jogo acaba no quadro em que ele sai
    // pela esquerda (o clone some junto), então o último retrato antes do fim é este
    if (s.enemies.some((e) => e.x < heli.x + heli.h * 1.7 && Math.abs(e.y + e.h / 2 - (heli.y + heli.h / 2)) >= heli.h))
      passed = true;
    const moving = Math.abs(heli.y - lastY) > 0.5;
    lastY = heli.y;
    const near = s.enemies.filter((e) => e.x + e.w >= heli.x).sort((a, b) => a.x - b.x)[0];
    if (near && !moving && Math.abs(near.y + near.h / 2 - (heli.y + heli.h / 2)) < heli.h) {
      // na faixa do inimigo: sai dela (da faixa de cima desce; das outras, sobe)
      const frac = (heli.y + heli.h / 2 - stage.top) / stage.h;
      const b = frac < 0.42 ? down : up;
      await tap(b.x, b.y);
      taps++;
      await page.waitForTimeout(60);
    } else await page.waitForTimeout(25);
  }
  return { taps, passed };
}

/**
 * O jogador SEGUE a faixa do inimigo mais próximo e ATIRA, com toques de verdade nos controles da tela (↑ ↓ | Fogo)
 * — até sair do slide do minigame ou `ms`. Devolve os toques dados.
 */
async function followAndFire(
  page: Page,
  tap: (x: number, y: number) => Promise<void>,
  controls: Locator,
  slideNow: () => Promise<string | null>,
  slide: string,
  ms = 25_000,
): Promise<{ taps: number; frames: number }> {
  const boxOf = async (name: string) => {
    const b = await controls.getByRole('button', { name, exact: true }).first().boundingBox();
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
  };
  const up = await boxOf('↑');
  const down = await boxOf('↓');
  const fire = await boxOf('Fogo');
  if (!up || !down || !fire) throw new Error('controles ↑ ↓ Fogo não estão na tela');
  const t0 = Date.now();
  let lastY = -1;
  let taps = 0;
  let frames = 0;
  while (Date.now() - t0 < ms && (await slideNow()) === slide) {
    const s = await scene(page);
    frames++;
    if (!s.heli) {
      await page.waitForTimeout(30);
      continue;
    }
    const moving = Math.abs(s.heli.y - lastY) > 0.5;
    lastY = s.heli.y;
    const ahead = s.enemies.filter((e) => e.x + e.w >= s.heli!.x).sort((a, b) => a.x - b.x);
    const target = ahead[0];
    if (!target) {
      await page.waitForTimeout(30);
      continue;
    }
    const dy = target.y + target.h / 2 - (s.heli.y + s.heli.h / 2);
    if (Math.abs(dy) < Math.max(4, s.heli.h * 0.15)) {
      await tap(fire.x, fire.y);
      taps++;
    } else if (!moving) {
      const b = dy < 0 ? up : down;
      await tap(b.x, b.y);
      taps++;
      await page.waitForTimeout(40);
    } else await page.waitForTimeout(20);
  }
  return { taps, frames };
}

const contexts: BrowserContext[] = [];
try {
  report.set('load', await machineLoad());
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  check(leaks.length === 0, '0 texto interno no JS do build do editor', leaks);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  await page.goto(`${editor.base}?project=local/${ID}`);
  const opened = await waitOpened(page);
  check(opened.ok, 'projeto aberto', opened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await rest(page);

  // ---------------------------------------------------------------------------------------------------------------
  // 1. Desenvolvedor › Novo Script ▾ › Minigame (módulo) › "heli" › Criar; o Heli colado e salvo
  // ---------------------------------------------------------------------------------------------------------------
  await tab(page, 'Exibir');
  await ribbon(page).getByRole('button', { name: 'Guia Desenvolvedor' }).click();
  await tab(page, 'Desenvolvedor');
  await ribbon(page)
    .getByRole('button', { name: /^Novo Script/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Novo Script' });
  await dlg.waitFor();
  // o tipo "Minigame (módulo)" (o 1º da lista — já marcado; clicar nele de novo é o gesto do Erick)
  await dlg.getByRole('radio', { name: /^Minigame \(módulo\)/ }).check();
  const nameBox = dlg.getByRole('textbox').first();
  await nameBox.fill('heli');
  await dlg.getByRole('button', { name: 'Criar' }).click();
  await dlg.waitFor({ state: 'detached' });
  await win(page).waitFor({ timeout: 30_000 });
  await win(page).locator('.cm-content').getByText('ctx.controls').first().waitFor({ timeout: 30_000 });
  await setCode(page, HELI_SOURCE);
  await page.keyboard.press('Control+S');
  await waitDoc(page, HELI_SPEED_LINE);
  const lines = (await docText(page)).split('\n').length;
  report.set('heliLines', lines);
  check(lines <= 150, `1. o Heli escrito no Editor de Scripts (${lines} linhas ≤ 150) e salvo`);
  const decl = await st<Json[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.modules ?? []))');
  check(
    decl.some((m) => m['id'] === 'heli' && m['entry'] === 'scripts/heli.ts'),
    '1. o módulo de script "heli" declarado pelo Novo Script',
    decl,
  );
  await win(page).getByRole('button', { name: 'Fechar', exact: true }).click();
  await win(page).waitFor({ state: 'detached' });

  // ---------------------------------------------------------------------------------------------------------------
  // 2. Minigame deste slide (sem o JSON do Objeto)
  // ---------------------------------------------------------------------------------------------------------------
  const t2 = page.locator(`[data-testid="thumbnails"] [data-slide="${S.heli}"]`).first();
  await t2.click();
  await t2.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Minigame deste Slide…' }).click();
  const mg = page.getByTestId('actions-pane').getByRole('region', { name: 'Minigame deste slide' });
  await mg.getByRole('combobox', { name: 'Minigame' }).click();
  const options = await page.getByRole('option').allInnerTexts();
  report.set('minigameOptions', options);
  await page.getByRole('option', { name: /^Heli/ }).first().click();
  const pickSlide = async (button: string, query: string, id: string): Promise<void> => {
    await mg.getByRole('button', { name: button }).click();
    await page.getByLabel('Procurar slide').fill(query);
    await page.locator(`[data-testid="slide-picker"] [data-slide="${id}"]`).first().click();
    await page.getByRole('button', { name: 'Usar este slide' }).click();
    await page.waitForTimeout(250);
  };
  await pickSlide('Se vencer (e ao pular): ir para', 'Venceu', S.venceu);
  await pickSlide('Se perder: ir para', 'Perdeu', S.perdeu);
  const mod = await st<Json>(page, `(s) => JSON.parse(JSON.stringify(s.doc.slides["${S.heli}"].module ?? null))`);
  check(
    mod?.['module'] === 'heli' &&
      JSON.stringify(mod['onWin']) === JSON.stringify([{ do: 'goto', slide: S.venceu }]) &&
      JSON.stringify(mod['onLose']) === JSON.stringify([{ do: 'goto', slide: S.perdeu }]),
    '2. Minigame deste slide: Heli, Se vencer → Venceu, Se perder → Perdeu (sem o JSON do Objeto)',
    mod,
  );
  await page.getByRole('button', { name: 'Salvar', exact: true }).first().click();
  await page.waitForTimeout(800);

  // ---------------------------------------------------------------------------------------------------------------
  // 3. Jogar (F5); mudar a velocidade e salvar com a prévia aberta (≤ 1 s); erro de digitação aparece e some
  // ---------------------------------------------------------------------------------------------------------------
  await tab(page, 'Desenvolvedor');
  await ribbon(page).getByRole('button', { name: 'Console' }).click();
  await page.getByTestId('code-console-dock').waitFor();
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  const tPlay = performance.now();
  await win(page).getByRole('button', { name: 'Jogar (F5)' }).click();
  const pctl = page.getByTestId('preview-controls');
  await pctl.getByRole('button', { name: 'Fogo' }).waitFor({ timeout: 20_000 });
  const playMs = Math.round(performance.now() - tPlay);
  const labels = await pctl.getByRole('button').allInnerTexts();
  check(labels.join(' ') === '↑ ↓ Fogo', `3. Jogar (F5): jogando com ↑ ↓ | Fogo na tela em ${playMs} ms`, labels);
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  check((await win(page).getAttribute('data-docked')) === '1', '3. Alt+F11 na prévia: o Editor de Scripts encaixado');
  const reloads: number[] = [];
  for (const [i, speed] of [160, 170, 180, 190, 150].entries()) {
    const code = HELI_SOURCE.replace(HELI_SPEED_LINE, HELI_SPEED_LINE.replace('150', String(speed)));
    await setCode(page, code);
    const t = performance.now();
    await page.keyboard.press('Control+S');
    await consoleRows(page)
      .getByText(new RegExp(`Heli: inimigos a ${speed} pt/s`))
      .nth(i === 4 ? 1 : 0)
      .waitFor({ timeout: 15_000 });
    reloads.push(Math.round(performance.now() - t));
  }
  report.set('reloadMs', { ms: reloads, median: median(reloads), p95: p95(reloads) });
  check(
    p95(reloads) <= 1000,
    `3. mudar a velocidade e salvar com a prévia aberta → o jogo com o código novo: p95 ${p95(reloads)} ms (≤ 1 s; ${reloads.join(', ')})`,
  );
  // o erro de digitação (o "faixa" vira "faixx") aparece em Problemas e some ao corrigir — encaixado, a aba Problemas
  const probTab = win(page).getByRole('tab', { name: /^Problemas/ });
  if (await probTab.count()) await probTab.first().click();
  const typo = HELI_SOURCE.replace('nave.y = centro(faixa) - nave.h / 2;', 'nave.y = centro(faixx) - nave.h / 2;');
  await setCode(page, typo);
  const tTypo = performance.now();
  await problemsList(page).getByText(/faixx/).first().waitFor({ timeout: 15_000 });
  const typoMs = Math.round(performance.now() - tTypo);
  const typoText = (await problemsList(page).textContent()) ?? '';
  await setCode(page, HELI_SOURCE);
  const tFix = performance.now();
  await problemsList(page).getByText(/faixx/).first().waitFor({ state: 'detached', timeout: 15_000 });
  const fixMs = Math.round(performance.now() - tFix);
  report.set('typo', { appearMs: typoMs, goneMs: fixMs, text: typoText.slice(0, 300) });
  check(
    true,
    `3. o erro de digitação aparece em Problemas em ${typoMs} ms e some ${fixMs} ms depois do conserto`,
    typoText,
  );
  await page.keyboard.press('Control+S');
  await waitDoc(page, HELI_SPEED_LINE);
  await page.screenshot({ path: join(L11_OUT, 'd-editor-preview.png') });
  // fechar a prévia pelo botão (o Esc com o foco no código fica no código)
  await page
    .getByTestId('preview')
    .getByRole('button', { name: /^Fechar/ })
    .first()
    .click();
  await page
    .getByTestId('preview')
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  if (
    await win(page)
      .isVisible()
      .catch(() => false)
  )
    await win(page).getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar', exact: true }).first().click();
  await page.waitForTimeout(1000);

  // ---------------------------------------------------------------------------------------------------------------
  // 5. Jogar no Celular (a prévia na rede leva o script, com a confiança)
  // ---------------------------------------------------------------------------------------------------------------
  await page.locator(`[data-testid="thumbnails"] [data-slide="${S.heli}"]`).first().click();
  await tab(page, 'Apresentação de Slides');
  await ribbon(page).getByRole('button', { name: 'Jogar no Celular' }).click();
  const phoneUrl = ((await page.locator('[data-testid="phone-url"]').textContent({ timeout: 60_000 })) ?? '').trim();
  {
    const phone = await browser.newContext(ANDROID);
    contexts.push(phone);
    const p2 = await phone.newPage();
    const probs = watchProblems(p2);
    const scriptReq: string[] = [];
    p2.on('request', (r) => {
      if (r.url().includes('/game/scripts/')) scriptReq.push(r.url().replace(/^https?:\/\/[^/]+/, ''));
    });
    await p2.goto(phoneUrl);
    await p2.waitForFunction(() => (window as unknown as { __vnbobo?: unknown }).__vnbobo !== undefined, null, {
      timeout: 30_000,
    });
    await p2.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
    await p2.touchscreen.tap(400, 180); // "Toque para jogar" (a prévia começa no slide do editor: o Heli)
    const slideNow = () =>
      p2.evaluate(() => (window as unknown as { __vnbobo: { slide(): string | null } }).__vnbobo.slide());
    const ctl = p2.locator('body');
    const fogo = ctl.getByRole('button', { name: 'Fogo', exact: true }).first();
    const running = await fogo
      .waitFor({ timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    let result: string | null = null;
    if (running) {
      await followAndFire(p2, (x, y) => p2.touchscreen.tap(x, y), ctl, slideNow, S.heli);
      result = await slideNow();
    }
    await p2.screenshot({ path: join(L11_OUT, 'd-jogar-no-celular.png') });
    report.set('phone', { url: phoneUrl.replace(/\/[0-9a-f]{32}\//, '/<token>/'), running, result, scriptReq, probs });
    check(
      running && result === S.venceu && scriptReq.some((u) => /\/game\/scripts\/heli\.js/.test(u)),
      '5. Jogar no Celular: o Heli de SCRIPT roda no "celular" (↑ ↓ Fogo) e vence — game/scripts/heli.js servido pela prévia',
      { running, result, scriptReq },
    );
    check(probs.length === 0, '5. Jogar no Celular: 0 erro de console/página/HTTP', probs);
    await phone.close();
  }
  await page
    .locator('[data-testid="phone-close"]')
    .click()
    .catch(() => undefined);

  // ---------------------------------------------------------------------------------------------------------------
  // 4. Publicar → o site no Android emulado com toques reais
  // ---------------------------------------------------------------------------------------------------------------
  await tab(page, 'Jogo');
  await ribbon(page).getByRole('button', { name: 'Publicar', exact: true }).click();
  const pd = page.getByTestId('publish-dialog');
  await pd.waitFor();
  let phase = '';
  for (let i = 0; i < 600; i++) {
    phase = String((await st<Json>(page, '(s) => s.view.ext["publish"] ?? {}'))['phase'] ?? '');
    if (['done', 'failed', 'refused', 'confirm', 'setup'].includes(phase)) break;
    await page.waitForTimeout(250);
  }
  const pub = await st<Json>(page, '(s) => JSON.parse(JSON.stringify(s.view.ext["publish"] ?? {}))');
  const outDir = ((pub['result'] as Json | undefined)?.['outDir'] as string | undefined) ?? '';
  report.set('publish', { phase, outDir: outDir ? '(pasta do site)' : '', notes: (pub['result'] as Json)?.['notes'] });
  check(phase === 'done' && !!outDir, '4. Publicar ("Só gerar a pasta"): o site gerado', {
    phase,
    message: pub['message'],
  });
  await pd.getByRole('button', { name: 'Fechar' }).click();
  const manifest = JSON.parse(readFileSync(join(outDir, 'game', 'build.json'), 'utf8')) as { scripts?: Json };
  check(
    JSON.stringify(manifest.scripts) === JSON.stringify({ heli: 'scripts/heli.js' }),
    '4. o site leva game/scripts/heli.js',
    manifest.scripts,
  );
  const server = await serveStatic(outDir, { port: 0 });
  try {
    for (const mode of ['vencer', 'perder'] as const) {
      const c2 = await browser.newContext(ANDROID);
      contexts.push(c2);
      const p = await c2.newPage();
      await p.addInitScript(() => {
        const w = window as unknown as { __csp: string[] };
        w.__csp = [];
        document.addEventListener('securitypolicyviolation', (e) =>
          w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
        );
      });
      const probs = watchProblems(p);
      const scriptReq: string[] = [];
      p.on('request', (r) => {
        if (r.url().includes('/game/scripts/')) scriptReq.push(new URL(r.url()).pathname);
      });
      await p.goto(server.url);
      await p.waitForFunction(() => (window as unknown as { __vnbobo?: unknown }).__vnbobo !== undefined, null, {
        timeout: 30_000,
      });
      await p.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
      type H = {
        __vnbobo: {
          slide(): string | null;
          screen?(): string;
          objectPoint?(id: string): { x: number; y: number } | null;
          errors(): string[];
        };
      };
      const slideNow = () => p.evaluate(() => (window as unknown as H).__vnbobo.slide());
      await p.touchscreen.tap(400, 180); // Toque para jogar
      await p.waitForFunction(() => (window as unknown as H).__vnbobo.screen?.() === 'title', null, {
        timeout: 30_000,
      });
      const nb = await p.getByRole('button', { name: 'Novo jogo' }).boundingBox();
      await p.touchscreen.tap(nb!.x + nb!.width / 2, nb!.y + nb!.height / 2);
      await p.waitForFunction((id) => (window as unknown as H).__vnbobo.slide() === id, S.inicio, { timeout: 30_000 });
      await p.waitForTimeout(500);
      const pt = await p.evaluate((id) => (window as unknown as H).__vnbobo.objectPoint?.(id) ?? null, `${S.inicio}/2`);
      await p.touchscreen.tap(pt!.x, pt!.y); // "Jogar o Heli"
      await p.waitForFunction((id) => (window as unknown as H).__vnbobo.slide() === id, S.heli, { timeout: 30_000 });
      const ctl = p.locator('body');
      await ctl.getByRole('button', { name: 'Fogo', exact: true }).first().waitFor({ timeout: 20_000 });
      const t0 = Date.now();
      let played: { taps: number; frames?: number; passed?: boolean } = { taps: 0 };
      const tapAt = (x: number, y: number): Promise<void> => p.touchscreen.tap(x, y);
      if (mode === 'vencer') played = await followAndFire(p, tapAt, ctl, slideNow, S.heli);
      else played = await dodgeNoFire(p, tapAt, ctl, slideNow, S.heli);
      const end = await slideNow();
      const wall = Date.now() - t0;
      await p.screenshot({ path: join(L11_OUT, `d-site-${mode}.png`) });
      const csp = await p.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
      const errors = await p.evaluate(() => (window as unknown as H).__vnbobo.errors());
      report.set(`site-${mode}`, { end, wallMs: wall, ...played, csp, errors, scriptReq, probs });
      check(
        mode === 'vencer' ? end === S.venceu && wall >= 11_500 : end === S.perdeu && played.passed === true,
        mode === 'vencer'
          ? `4. Android 800 × 360: seguindo a faixa e atirando (${played.taps} toques) VENCE por tempo → "Venceu" (${Math.round(wall / 100) / 10} s)`
          : `4. Android 800 × 360: sem atirar (desviando, ${played.taps} toques), um inimigo PASSA → PERDE → "Perdeu" (${Math.round(wall / 100) / 10} s)`,
        { end, wall, passed: played.passed },
      );
      check(
        csp.length === 0 &&
          probs.length === 0 &&
          errors.length === 0 &&
          scriptReq.some((u) => u.endsWith('/game/scripts/heli.js')),
        `4. (${mode}) 0 violação de CSP, 0 erro de console/página/HTTP, 0 erro do jogo; o script pedido em game/scripts/heli.js`,
        { csp, probs, errors, scriptReq },
      );
    }
  } finally {
    await server.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // 6. o MESMO projeto RECEBIDO (outro navegador: nenhuma confiança guardada) › Jogo › Publicar: a pergunta "Este
  //    projeto tem scripts" aparece e o Publicar ESPERA; "Não confiar" = nada empacotado (regra 3 da F6); "Confiar" =
  //    publica (achado do verificador da L11: o Publicar empacotava sem perguntar)
  // ---------------------------------------------------------------------------------------------------------------
  {
    const builtAt = (): string =>
      (JSON.parse(readFileSync(join(outDir, 'game', 'build.json'), 'utf8')) as { builtAt?: string }).builtAt ?? '';
    const before = builtAt();
    const received: Json = {};
    for (const answer of ['Não confiar (só ler)', 'Confiar neste projeto'] as const) {
      const rc = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      contexts.push(rc);
      const rp = await rc.newPage();
      const rseen = watchProblems(rp);
      await rp.goto(`${editor.base}?project=local/${ID}`);
      await waitOpened(rp);
      await rp.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
      await rest(rp);
      const trustAsked = (): Promise<boolean> =>
        rp
          .getByRole('alertdialog', { name: 'Este projeto tem scripts' })
          .waitFor({ timeout: 15_000 })
          .then(() => true)
          .catch(() => false);
      await tab(rp, 'Jogo');
      await ribbon(rp).getByRole('button', { name: 'Publicar', exact: true }).click();
      const asked = await trustAsked();
      const waiting = String((await st<Json>(rp, '(s) => s.view.ext["publish"] ?? {}'))['phase'] ?? '');
      await rp
        .getByRole('alertdialog', { name: 'Este projeto tem scripts' })
        .getByRole('button', { name: answer })
        .click();
      let ph = '';
      for (let i = 0; i < 600; i++) {
        ph = String((await st<Json>(rp, '(s) => s.view.ext["publish"] ?? {}'))['phase'] ?? '');
        if (['done', 'failed', 'refused', 'confirm', 'setup'].includes(ph)) break;
        await rp.waitForTimeout(250);
      }
      const msg = String((await st<Json>(rp, '(s) => s.view.ext["publish"] ?? {}'))['message'] ?? '');
      const row: Json = { asked, waiting, phase: ph, message: msg.slice(0, 80), builtAtChanged: builtAt() !== before };
      if (answer.startsWith('Não')) {
        // de novo, no mesmo navegador: a resposta guardada vale, sem perguntar
        await rp.getByTestId('publish-dialog').getByRole('button', { name: 'Fechar' }).click();
        await ribbon(rp).getByRole('button', { name: 'Publicar', exact: true }).click();
        await rp.waitForTimeout(800);
        row['again'] = {
          asked: (await rp.getByRole('alertdialog', { name: 'Este projeto tem scripts' }).count()) > 0,
          phase: String((await st<Json>(rp, '(s) => s.view.ext["publish"] ?? {}'))['phase'] ?? ''),
        };
      }
      row['problems'] = rseen.filter(
        (x) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(x),
      );
      received[answer] = row;
      await rc.close();
    }
    report.set('publicarRecebido', received);
    const no = received['Não confiar (só ler)'] as Json;
    const yes = received['Confiar neste projeto'] as Json;
    check(
      no['asked'] === true &&
        no['waiting'] !== 'building' &&
        no['phase'] === 'failed' &&
        /sem a sua confiança/.test(String(no['message'])) &&
        no['builtAtChanged'] === false &&
        (no['again'] as Json)['asked'] === false &&
        (no['again'] as Json)['phase'] === 'failed',
      '6. projeto RECEBIDO › Publicar: pergunta "Este projeto tem scripts"; "Não confiar" = nada empacotado nem publicado (e a resposta vale no 2º Publicar)',
      no,
    );
    check(
      yes['asked'] === true && yes['phase'] === 'done' && yes['builtAtChanged'] === true,
      '6. projeto RECEBIDO › Publicar › "Confiar neste projeto" = o site sai (com o script)',
      yes,
    );
    check(
      ((no['problems'] as string[]) ?? []).length === 0 && ((yes['problems'] as string[]) ?? []).length === 0,
      '6. 0 erro de console/página/HTTP no projeto recebido',
      { no: no['problems'], yes: yes['problems'] },
    );
  }
  const realProblems = seen.filter(
    (x) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(x),
  );
  check(realProblems.length === 0, '0 erro de console/página/HTTP no editor', seen);
} catch (e) {
  check(false, `roteiro interrompido: ${(e as Error).message}`, (e as Error).stack);
} finally {
  for (const c of contexts) await c.close().catch(() => undefined);
  await browser.close();
  await editor.close();
  if (!reuse) rmSync(root, { recursive: true, force: true });
  const path = report.write();
  console.log(`\nL11-heli: ${report.failed.length ? `${report.failed.length} FALHA(S)` : 'tudo ok'} — ${path}`);
  process.exit(report.failed.length ? 1 : 0);
}
