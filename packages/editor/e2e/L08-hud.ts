/**
 * Aceitação da L08 (COMPONENTES II — estado — e HUD DO CAPÍTULO; PLANO_F6 L08) no MICROSOFT EDGE instalado: o EDITOR no
 * BUILD DE PRODUÇÃO (`e2e/support.ts`) sobre um projeto SINTÉTICO criado aqui (15 slides de formas, 5 imagens de cor
 * lisa geradas — nada dos jogos), e o PLAYER de verdade (build de produção, Android EMULADO 800 × 360 com TOQUES reais)
 * jogando o que o editor GRAVOU. Os controles são achados pelos RÓTULOS visíveis (regra 13); cliques contados como o
 * E14-novice (regra 14).
 *
 * Editor:
 * - (a) Jogo › HUD do Capítulo… → Editar HUD → Inserir › Componentes ▾ › Contador e Barra → Fechar HUD (o caminho A.1
 *   passos 2–4); "Ocultar o HUD do capítulo" em 2 slides pelo menu da miniatura; o contador UMA vez no JSON;
 * - (h) o HUD no palco Normal e nas miniaturas; selos; (i) clicar no HUD não seleciona e mostra "Editar no HUD do
 *   Capítulo"; (j) Excluir o slide do HUD pergunta, Ctrl+D/Recortar recusam com a dica;
 * - (b) Temporizador (QTE de 3 s) com o alvo selecionado; (c) Inventário com 5 itens criados NO FORMULÁRIO (A.6 passos
 *   1–3) e "Dar item" pelo seletor com MINIATURA; (d) Loja (3 itens com preço, dinheiro 10);
 * - (k) Slide Mestre: a entrada "HUD do Capítulo (aparece em TODOS os slides)"; um Contador que entra num layout
 *   ("Criar layout a partir da seleção…" — o Slide Mestre não insere Contador) oferece "Mover para o HUD" e o mover
 *   deixa o contador só no HUD (projeto `vn` do formato);
 * - (l) Pesquisar comandos: "placar", "vida", "mochila", "inventário", "todas as telas", "cronômetro";
 * - (f) o gravado: válido com `ENGINE_ACCEPT` + integridade, verificador sem ERRO e 0 `logic.hudCoversUi`.
 *
 * Player (Android emulado): (a) o "+1" no alvo muda o contador em ≤ 1 quadro, HUD oculto nos 2; (b) QTE: tocar a tempo
 * = sucesso; esgotar = falha a 3.000 ± 50 ms do fim da transição; com a pausa no meio, o tempo do jogo continua 3 s;
 * a barra descendo; (c) pegar 3 → casas 1–3 com as imagens certas, tirar o 2º → empacota, salvar/carregar = o mesmo;
 * (d) comprar o de 5 → dinheiro 5 e o item na lista; o de 8 → "Dinheiro insuficiente" e nada muda; (h) o quadro do
 * player 800 × 360 = o do palco Normal e o da miniatura (comparação de pixels da ferramenta de fidelidade).
 *
 * Uso: `node packages/editor/e2e/L08-hud.ts [--headed] [--dev]` — resumo e prints em `local/.cache/editor/L08/`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Browser, Locator, Page } from 'playwright-core';
import sharp from 'sharp';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import {
  compareImages,
  compareLow,
  diffBlobs,
  overlapArea,
  regionDiff,
  type LowMask,
} from '../../../tools/fidelity/src/pixels.ts';
import { FIDELITY_DEFAULTS, SANITY_CONFIG } from '../../../tools/fidelity/src/config.ts';
import type { PlayerTestHooks } from '../../player/src/types.ts';
import { androidContext, buildPlayerOnce, waitReady } from '../../player/test/support/edge.ts';
import { serveProject, type Served } from '../../player/test/support/serve.ts';
import { actionCount, installCounter, machineLoad, median, st, waitSaved } from './E14-lib.ts';
import {
  FOREGROUND_ARGS,
  INTERNAL_TEXT,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

/** Os ganchos de teste do player (`window.__vnbobo` — a declaração global vem do `types.ts` do player). */
export type PlayerHooks = PlayerTestHooks;

const args = process.argv.slice(2);
const outDir = outDirFor('L08');
const KLM = (clicks: number, chars: number, steps: number): number =>
  Math.round((1.3 * clicks + 0.28 * chars + 1.35 * steps) * 10) / 10;

// --- imagens sintéticas (PNG de cor lisa) ---------------------------------------------------------------------
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const ITEMS = [
  { name: 'Chave', id: 'c0c0c0c0c0c0c001', rgb: [230, 180, 30] as [number, number, number] },
  { name: 'Mapa', id: 'c0c0c0c0c0c0c002', rgb: [60, 160, 70] as [number, number, number] },
  { name: 'Lanterna', id: 'c0c0c0c0c0c0c003', rgb: [220, 60, 50] as [number, number, number] },
  { name: 'Corda', id: 'c0c0c0c0c0c0c004', rgb: [140, 90, 40] as [number, number, number] },
  { name: 'Moeda', id: 'c0c0c0c0c0c0c005', rgb: [70, 110, 220] as [number, number, number] },
];

// --- projeto sintético -----------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l08-e2e-'));
const dir = join(root, 'l08demo');
const text = (t: string, size = 24, color = '#FFFFFF') => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 'ctr',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ align: 'ctr', runs: [{ text: t, font: 'Calibri', size, color }] }],
});
const shape = (
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  label: string,
  extra = {},
) => ({
  id,
  name,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'roundRect' },
  fill: { type: 'solid', color },
  text: text(label),
  ...extra,
});
{
  mkdirSync(join(dir, 'chapters', 'jogo'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const assets: Record<string, unknown> = {};
  for (const it of ITEMS) {
    const bytes = png(64, 64, it.rgb);
    writeFileSync(join(dir, 'assets', `${it.id}.png`), bytes);
    assets[it.id] = {
      kind: 'image',
      w: 64,
      h: 64,
      bytes: bytes.length,
      file: `assets/${it.id}.png`,
      mime: 'image/png',
      hasAlpha: false,
      origin: [{ file: 'sintetico.pptx' }],
      originalName: `${it.name}.png`,
    };
  }
  const slides: Record<string, unknown>[] = [];
  const next = (sid: string) =>
    shape(`${sid}/2`, 'Próximo', 800, 440, 130, 70, '#404040', 'Próximo', { on: { click: [{ do: 'next' }] } });
  for (let k = 1; k <= 10; k++) {
    const sid = `jogo.s${k}`;
    slides.push({
      id: sid,
      hidden: false,
      name: `Cena ${k}`,
      kind: 'exploration',
      advance: { onClick: false },
      background: { type: 'solid', color: k % 2 ? '#2E4057' : '#3B5249' },
      objects: [
        // no slide 2, uma forma com texto POR BAIXO da Barra do HUD (20..320 × 20..56): o duplo clique no HUD não pode
        // editá-la (o (i) — achado do verificador da L08)
        ...(k === 2
          ? [shape(`${sid}/3`, 'Embaixo', 10, 10, 260, 80, '#5B7083', 'Embaixo', { geometry: { preset: 'rect' } })]
          : []),
        shape(`${sid}/1`, 'Alvo', 400, 210, 160, 120, '#ED7D31', '+1', {
          geometry: { preset: 'ellipse' },
          on: { click: [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }] },
        }),
        next(sid),
      ],
    });
  }
  const plain = (k: number, name: string, color: string, objects: unknown[]) => ({
    id: `jogo.s${k}`,
    hidden: false,
    name,
    kind: 'exploration',
    advance: { onClick: false },
    background: { type: 'solid', color },
    objects,
  });
  slides.push(plain(11, 'QTE', '#1F2A44', [shape('jogo.s11/1', 'Botão', 380, 220, 200, 100, '#C00000', 'Agora!')]));
  slides.push(
    plain(12, 'Sucesso', '#2E7D32', [shape('jogo.s12/1', 'Texto', 280, 220, 400, 100, '#2E7D32', 'Sucesso!')]),
  );
  slides.push(plain(13, 'Falha', '#7B1F1F', [shape('jogo.s13/1', 'Texto', 280, 220, 400, 100, '#7B1F1F', 'Falhou')]));
  slides.push(
    plain(14, 'Achados', '#37474F', [
      shape('jogo.s14/1', 'Pegar Lanterna', 60, 200, 190, 80, '#DC3C32', 'Lanterna'),
      shape('jogo.s14/2', 'Pegar Chave', 280, 200, 190, 80, '#E6B41E', 'Chave'),
      shape('jogo.s14/3', 'Pegar Moeda', 500, 200, 190, 80, '#466EDC', 'Moeda'),
      shape('jogo.s14/4', 'Largar Chave', 280, 320, 190, 80, '#555555', 'Largar a chave'),
    ]),
  );
  slides.push(
    plain(15, 'Mercado', '#4E342E', [shape('jogo.s15/1', 'Entrar na loja', 360, 220, 240, 90, '#8D6E63', 'Loja')]),
  );
  const minimal = JSON.parse(
    readFileSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal', 'project.json'), 'utf8'),
  ) as Project;
  const ids = slides.map((s) => s['id'] as string);
  const project: Project = {
    ...minimal,
    id: 'l08demo',
    title: 'L08 — HUD e componentes (sintético)',
    start: 'jogo.s1',
    chapters: [
      {
        id: 'jogo',
        title: 'Jogo',
        start: 'jogo.s1',
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'cenas', title: 'Cenas', file: 'chapters/jogo/cenas.json', slides: ids }],
      },
    ] as Project['chapters'],
    variables: [
      { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
      { name: 'Vida', type: 'number', initial: 3, scope: 'series' },
    ],
    tables: [],
    assets: assets as Project['assets'],
  } as Project;
  delete (project as { pauseSlide?: unknown }).pauseSlide;
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project, null, 2));
  writeFileSync(
    join(dir, 'chapters', 'jogo', 'cenas.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'jogo', section: 'cenas', slides }, null, 2),
  );
}
{
  // o projeto sintético precisa abrir: confere ANTES de subir o editor
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sec = JSON.parse(readFileSync(join(dir, 'chapters', 'jogo', 'cenas.json'), 'utf8')) as SectionFile;
  const a = validateProject(pj, ENGINE_ACCEPT);
  const b = validateSectionFile(sec, ENGINE_ACCEPT);
  const c = checkProjectIntegrity(pj, [sec]).filter((i) => i.severity === 'error');
  if (!a.ok || !b.ok || c.length) {
    console.error(
      JSON.stringify(
        {
          project: a.ok ? [] : a.errors.slice(0, 5),
          section: b.ok ? [] : b.errors.slice(0, 5),
          integrity: c.slice(0, 5),
        },
        null,
        2,
      ),
    );
    process.exit(2);
  }
}
// o projeto `vn` do formato (layouts de jogo) para o (k), com a variável Placar
const vnDir = join(root, 'l08vn');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn'), vnDir, { recursive: true });
{
  const pj = JSON.parse(readFileSync(join(vnDir, 'project.json'), 'utf8')) as Project;
  pj.id = 'l08vn';
  pj.variables = [...pj.variables, { name: 'Placar', type: 'number', initial: 0, scope: 'series' }];
  // um slide de FALA comum (caixa de texto embaixo) — "Criar layout a partir da seleção…" pede a caixa da fala
  pj.chapters[0]!.sections[0]!.slides.push('cena.s99');
  writeFileSync(join(vnDir, 'project.json'), JSON.stringify(pj, null, 2));
  const mainPath = join(vnDir, 'chapters', 'cena', 'main.json');
  const main = JSON.parse(readFileSync(mainPath, 'utf8')) as { slides: unknown[] };
  main.slides.push({
    id: 'cena.s99',
    name: 'Fala solta',
    hidden: false,
    kind: 'dialogue',
    background: { type: 'solid', color: '#2E4057' },
    advance: { onClick: true, tapAnywhere: true },
    objects: [
      {
        ...shape(
          'cena.s99/1',
          'Caixa da fala',
          40,
          380,
          880,
          130,
          '#1F2A44',
          'Uma fala bem comprida para a caixa de texto do layout.',
        ),
        geometry: { preset: 'rect' },
      },
    ],
  });
  writeFileSync(mainPath, JSON.stringify(main, null, 2));
}

const editor = await startEditor({ build: !args.includes('--dev'), server: { roots: { local: root } } });
const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
const summary: Record<string, unknown> = { mode: editor.mode, buildMs: Math.round(editor.buildMs ?? 0) };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  const d = detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${what}${ok ? '' : d}`);
  if (!ok) problems.push(`${what}${d}`);
  return ok;
};

type Json = Record<string, unknown>;
const entries = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');
const raw = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id] ?? null))', id);
const hudSlide = (page: Page): Promise<string | null> =>
  st<string | null>(page, '(s) => s.doc.project.chapters[0].hud?.slide ?? null');

/** Aba da faixa (o mouse sai de cima de um botão antes: a dica do Fluent cobriria as abas). */
const tab = async (page: Page, name: string): Promise<void> => {
  await page.mouse.move(700, 400);
  await page.waitForTimeout(150);
  await page.getByRole('tab', { name, exact: true }).click();
};
const ribbon = (page: Page): Locator => page.locator('[data-testid="ribbon"] [role="toolbar"]');

/** Vai ao slide (fora da conta). */
async function goSlide(page: Page, id: string): Promise<void> {
  await st(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', id);
  const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`, { timeout: 30_000 });
}

/** Centro de um objeto de TOPO no palco do editor (px de tela). */
async function center(page: Page, slide: string, id: string): Promise<{ x: number; y: number }> {
  const s = await raw(page, slide);
  const o = ((s['objects'] as Json[]) ?? []).find((x) => x['id'] === id) as Json;
  return page.evaluate(
    ({ x, y }) => {
      const r = document
        .querySelector('[data-testid="slide-canvas"] [data-testid="slide-page"]')!
        .getBoundingClientRect();
      const k = r.width / 960;
      return { x: r.left + x * k, y: r.top + y * k };
    },
    { x: (o['x'] as number) + (o['w'] as number) / 2, y: (o['y'] as number) + (o['h'] as number) / 2 },
  );
}

async function measured<T>(page: Page, fn: () => Promise<{ result: T; chars: number; steps: number }>) {
  const a = await actionCount(page);
  const t0 = performance.now();
  const { result, chars, steps } = await fn();
  const b = await actionCount(page);
  const log = b.log.slice(a.log.length);
  const pointer = (x: string): boolean => x === 'clique' || x === 'toque' || x === 'botão direito';
  const clicks = log.filter(pointer).length;
  return {
    result,
    clicks,
    keys: log.filter((x) => !pointer(x)),
    chars,
    steps,
    klmS: KLM(clicks, chars, steps),
    ms: Math.round(performance.now() - t0),
  };
}

/** Inserir › Componentes ▾ › <nome> (3 cliques); devolve a janela do formulário. */
async function openGallery(page: Page, name: string): Promise<Locator> {
  await tab(page, 'Inserir');
  await page.getByRole('button', { name: 'Componentes', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await dialog.waitFor({ timeout: 15_000 });
  return dialog;
}
/** "Ir para" › o slide `n` no seletor › Usar este slide (3 cliques). */
async function pickSlide(page: Page, scope: Locator, label: string, n: number): Promise<void> {
  await scope.getByRole('button', { name: label, exact: true }).click();
  const picker = page.getByTestId('slide-picker');
  await picker.waitFor();
  const row = picker
    .getByRole('option')
    .filter({ hasText: new RegExp(`Slide ${n}(\\D|$)`) })
    .first();
  const box = await picker.getByRole('listbox').or(picker).first().boundingBox();
  for (let i = 0; i < 40 && !(await row.count()); i++) {
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(60);
  }
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.getByRole('button', { name: 'Usar este slide' }).click();
  await picker.waitFor({ state: 'detached' }).catch(() => undefined);
}
/** Espera o documento e as camadas assentarem depois do OK de um formulário. */
const settle = (page: Page) => page.waitForTimeout(400);

/**
 * As EVIDÊNCIAS de diferença pela régua da ferramenta de fidelidade (`tools/fidelity` `pixelChecks`): objeto com ≥ 60 %
 * da região diferente (`pixel.region`) e mancha ≥ 24 células sem objeto desenhado por cima (`pixel.unexplained`). A
 * diferença de rasterização do texto DENTRO de um objeto não é evidência — a mesma tolerância das comparações de
 * fidelidade.
 */
function fidelityEvidence(mask: LowMask, boxes: readonly { id: string; x: number; y: number; w: number; h: number }[]) {
  const p = SANITY_CONFIG.pixel;
  const regions = boxes
    .map((b) => ({ id: b.id, ...regionDiff(mask, b) }))
    .filter((r) => r.cells >= p.minRegionCells && r.frac >= p.regionDiff);
  const slideArea = SANITY_CONFIG.stage.w * SANITY_CONFIG.stage.h;
  const unexplained = diffBlobs(mask).filter((b) => {
    const area = b.box.w * b.box.h;
    return !boxes.some(
      (d) => d.w * d.h <= 0.85 * slideArea && overlapArea(d, b.box) >= 0.25 * Math.min(area, d.w * d.h),
    );
  });
  return { regions, unexplained: unexplained.map((b) => b.box) };
}

/** PNG do palco do editor (só a página do slide), em px CSS (DPR 1). */
async function stageShot(page: Page): Promise<Buffer> {
  return page.locator('[data-testid="slide-canvas"] [data-testid="slide-page"]').first().screenshot();
}

let shotPage: Page | null = null;
let seenAll: string[] = [];
const editorShots: { stage?: Buffer; thumb?: Buffer } = {};
let savedOk = false;
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  shotPage = page;
  const seen = watchProblems(page);
  seenAll = seen;
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  summary['buildInternalText'] = leaks;
  for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);
  summary['load'] = await machineLoad();
  await page.goto(`${editor.base}?project=local/l08demo`);
  const opened = await waitOpened(page);
  check(opened.ok, 'projeto aberto', opened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await installCounter(page);

  // ---------------------------------------------------------------------------------------------------------
  // (a) HUD do Capítulo + Contador + Barra (A.1 passos 2–4)
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s1');
  const a1 = await measured(page, async () => {
    await tab(page, 'Jogo'); // a aba (fora da conta do A.1, como no E14: a faixa já está no Jogo no roteiro)
    await ribbon(page).getByRole('button', { name: 'HUD do Capítulo (placar, vida, mochila)…' }).click(); // (1)
    await page.getByTestId('hud-edit-band').waitFor({ timeout: 15_000 });
    const counter = await openGallery(page, 'Contador'); // (3)
    await counter.getByRole('button', { name: 'OK', exact: true }).click(); // (1)
    await counter.waitFor({ state: 'detached' });
    const bar = await openGallery(page, 'Barra'); // (3)
    // máximo da vida: 3 (a variável Vida já existe — sugerida); o "3" digitado
    const max = bar.getByRole('textbox', { name: 'Máximo', exact: true });
    await max.click();
    await max.fill('3');
    await bar.getByRole('button', { name: 'OK', exact: true }).click(); // (1)
    await bar.waitFor({ state: 'detached' });
    await page.getByTestId('hud-edit-band').getByRole('button', { name: 'Fechar HUD' }).click(); // (1)
    return { result: null, chars: 1, steps: 4 };
  });
  const hud = await hudSlide(page);
  const hudJson = hud ? await raw(page, hud) : {};
  const hudObjects = (hudJson['objects'] as Json[]) ?? [];
  summary['A1'] = { ...a1, hud, objects: hudObjects.map((o) => (o['component'] as Json | undefined)?.['type']) };
  check(
    !!hud &&
      hudObjects.some((o) => (o['component'] as Json)?.['type'] === 'counter') &&
      hudObjects.some((o) => (o['component'] as Json)?.['type'] === 'meter'),
    '(a) HUD do capítulo criado com o Contador e a Barra',
    summary['A1'],
  );
  // A.1 passos 2–4 = 1 + 4 + 1 (o Contador) + a Barra (4, mais o campo do máximo)
  check(
    a1.clicks <= 13 && a1.keys.length === 0,
    `(a) HUD + Contador + Barra: ${a1.clicks} cliques (A.1 2–4: 6 + Barra 5)`,
    a1,
  );
  check(
    (await st<string | null>(page, '(s) => s.selection.slide')) === 'jogo.s1',
    '(a) Fechar HUD volta ao slide de onde veio',
  );

  // o HUD no palco Normal e nas miniaturas (h), selos
  await goSlide(page, 'jogo.s1');
  await page.waitForSelector(`[data-testid="slide-canvas"] [data-hud-layer="${hud}"] .nv-slide`, { timeout: 15_000 });
  const stageHudText = await page
    .locator(`[data-testid="slide-canvas"] [data-hud-layer="${hud}"] [data-nv-name="Valor do contador"]`)
    .first()
    .textContent();
  check(
    /\b0\b/.test(stageHudText ?? ''),
    '(h) palco Normal: o HUD desenhado com o placar no valor inicial',
    stageHudText,
  );
  await page.waitForSelector(`[data-testid="thumbnails"] [data-hud-over="jogo.s1"] .nv-slide`, { timeout: 15_000 });
  check(true, '(h) miniatura: o HUD desenhado por cima');

  // Ocultar o HUD do capítulo em 2 slides (menu da miniatura)
  for (const id of ['jogo.s9', 'jogo.s10']) {
    await goSlide(page, id);
    await page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Ocultar o HUD do capítulo' }).click();
    await page.waitForTimeout(200);
  }
  const hidden = await st<string[]>(
    page,
    "(s) => Object.values(s.doc.slides).filter((x) => x.hud === 'hide').map((x) => x.id).sort()",
  );
  check(hidden.join() === 'jogo.s10,jogo.s9', '(a) "Ocultar o HUD do capítulo" em 2 slides', hidden);
  await goSlide(page, 'jogo.s9');
  check(
    (await page.locator(`[data-testid="slide-canvas"] [data-hud-layer]`).count()) === 0,
    '(a) no slide oculto o palco fica sem o HUD',
  );
  check(
    (await page.locator('[data-testid="thumbnails"] [data-slide="jogo.s9"]').first().textContent())?.includes(
      'sem HUD',
    ) ?? false,
    '(h) selo "sem HUD" na miniatura',
  );

  // (i) clicar num objeto do HUD no palco: nada selecionado + a dica com "Editar no HUD do Capítulo"
  await goSlide(page, 'jogo.s2');
  const hit = page.locator('[data-testid="slide-canvas"] [data-hud-hit]').first();
  await hit.click();
  const hint = page.locator('[data-hud-hint]');
  await hint.waitFor({ timeout: 5000 });
  const sel = await st<string[]>(page, '(s) => s.selection.objects');
  check(sel.length === 0, '(i) clicar no HUD não seleciona nada', sel);
  check(
    (await hint.getByRole('button', { name: 'Editar no HUD do Capítulo' }).count()) === 1,
    '(i) a dica "Isto é do HUD do capítulo" com "Editar no HUD do Capítulo"',
  );
  await page.screenshot({ path: join(outDir, 'i-hud-hint.png') });
  await page.keyboard.press('Escape');
  // (i) DUPLO clique na Barra do HUD por cima da forma "Embaixo" do slide: nada selecionado, nenhum texto em edição,
  // nenhuma entrada nova — o duplo clique é o gesto do PowerPoint para editar o texto (o de BAIXO não pode abrir)
  {
    const pb = await page.locator('[data-testid="slide-canvas"] [data-testid="slide-page"]').first().boundingBox();
    const k = (pb?.width ?? 960) / 960;
    const X = (pb?.x ?? 0) + 150 * k;
    const Y = (pb?.y ?? 0) + 38 * k;
    const onHud = await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x as number, y as number)?.closest('[data-hud-hit]'),
      [X, Y],
    );
    const before = await st<{ past: number; text: string }>(
      page,
      "(s) => ({ past: s.history.past.length, text: JSON.stringify(s.doc.slides['jogo.s2'].objects[0].text) })",
    );
    await page.mouse.dblclick(X, Y);
    await page.waitForTimeout(400);
    await page.keyboard.type('ZZ');
    await page.waitForTimeout(300);
    const dbl = {
      onHud,
      sel: await st<string[]>(page, '(s) => s.selection.objects'),
      editing: await st<string | null>(page, '(s) => s.view.editingText ?? null'),
      editors: await page.locator('[data-testid="slide-canvas"] [contenteditable="true"]').count(),
      ...(await st<{ past: number; text: string }>(
        page,
        "(s) => ({ past: s.history.past.length, text: JSON.stringify(s.doc.slides['jogo.s2'].objects[0].text) })",
      )),
    };
    summary['iDouble'] = { before, ...dbl };
    check(
      onHud &&
        dbl.sel.length === 0 &&
        !dbl.editing &&
        dbl.editors === 0 &&
        dbl.past === before.past &&
        dbl.text === before.text,
      '(i) duplo clique no HUD (por cima de uma forma do slide) não seleciona nem edita o objeto de baixo',
      summary['iDouble'],
    );
    await page.keyboard.press('Escape');
  }

  // (j) proteção do slide do HUD: Excluir pergunta; Ctrl+D recusa com a dica
  if (hud) {
    await goSlide(page, hud);
    await page.getByTestId('hud-edit-band').waitFor({ timeout: 10_000 });
    const before = await st<number>(page, '(s) => Object.keys(s.doc.slides).length');
    await page.locator(`[data-testid="thumbnails"] [data-slide="${hud}"]`).first().click();
    await page.keyboard.press('Delete');
    const ask = page.getByRole('dialog').filter({ hasText: 'HUD' });
    const asked = await ask
      .first()
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (asked)
      await ask
        .getByRole('button', { name: /Cancelar|Não/ })
        .first()
        .click();
    await page.keyboard.press('Control+d');
    await page.waitForTimeout(400);
    const after = await st<number>(page, '(s) => Object.keys(s.doc.slides).length');
    const msg = await st<string>(page, '(s) => s.messages.at(-1)?.text ?? ""');
    summary['j'] = { asked, before, after, msg };
    check(asked && after === before, '(j) Excluir o slide do HUD pergunta; Ctrl+D não duplica', summary['j']);
    await page.getByTestId('hud-edit-band').getByRole('button', { name: 'Fechar HUD' }).click();
  }

  // ---------------------------------------------------------------------------------------------------------
  // (b) Temporizador / QTE de 3 s no slide 11 (o alvo selecionado)
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s11');
  const botao = await center(page, 'jogo.s11', 'jogo.s11/1');
  await page.mouse.click(botao.x, botao.y);
  const qte = await measured(page, async () => {
    const dialog = await openGallery(page, 'Temporizador');
    await pickSlide(page, dialog, 'Ao esgotar', 13);
    await pickSlide(page, dialog, 'Ao tocar a tempo', 12);
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    return { result: null, chars: 0, steps: 3 };
  });
  await settle(page);
  const s11 = await raw(page, 'jogo.s11');
  const s11timer = (s11['timers'] as Json[] | undefined)?.[0];
  const s11click = ((s11['objects'] as Json[]).find((o) => o['id'] === 'jogo.s11/1')?.['on'] as Json)?.['click'];
  summary['qteEditor'] = { ...qte, timer: s11timer, click: s11click, entries: await entries(page) };
  check(
    JSON.stringify(s11timer?.['actions']) === JSON.stringify([{ do: 'goto', slide: 'jogo.s13' }]) &&
      s11timer?.['afterMs'] === 3000 &&
      JSON.stringify(s11click) === JSON.stringify([{ do: 'goto', slide: 'jogo.s12' }]),
    `(b) Temporizador: "Avançar após 3 s para: Falha" + o alvo leva ao Sucesso (${qte.clicks} cliques)`,
    summary['qteEditor'],
  );
  const lastLabel = await st<string>(page, '(s) => s.history.past.at(-1)?.label ?? ""');
  check(
    lastLabel === 'Inserir Temporizador',
    '(g) UMA entrada "Inserir Temporizador" (o comando de estado pela janela da L07 — `def.command`)',
    lastLabel,
  );

  // ---------------------------------------------------------------------------------------------------------
  // (c) Inventário: 5 itens criados NO FORMULÁRIO (A.6 passos 1–3)
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s14');
  const slidesBefore = await st<number>(page, '(s) => Object.keys(s.doc.slides).length');
  const inv = await measured(page, async () => {
    const dialog = await openGallery(page, 'Inventário'); // (3)
    let chars = 0;
    for (const [i, it] of ITEMS.entries()) {
      await dialog.getByRole('button', { name: 'Item', exact: true }).click(); // + Item (1)
      const name = dialog.getByRole('textbox', { name: `Nome do item ${i + 1}` });
      await name.click(); // (1)
      await page.keyboard.type(it.name);
      chars += it.name.length;
      await dialog.getByRole('button', { name: `Imagem do item ${i + 1}…` }).click(); // (1)
      const picker = page.getByTestId('project-image-picker');
      await picker.waitFor();
      await picker.getByRole('button', { name: new RegExp(`^${it.name}\\.png`) }).click(); // (1)
      await picker.waitFor({ state: 'detached' });
    }
    await dialog.getByRole('button', { name: 'OK', exact: true }).click(); // (1)
    await dialog.waitFor({ state: 'detached' });
    return { result: null, chars, steps: 3 };
  });
  await settle(page);
  const table = await st<Json | null>(page, "(s) => s.doc.data['itens'] ?? null");
  const itens = await st<Json | null>(page, "(s) => s.doc.project.variables.find((v) => v.name === 'Itens') ?? null");
  const slidesAfter = await st<number>(page, '(s) => Object.keys(s.doc.slides).length');
  const mochila = await st<string | null>(
    page,
    "(s) => Object.values(s.doc.slides).find((x) => x.name === 'Mochila')?.id ?? null",
  );
  summary['inventoryEditor'] = { ...inv, table, itens, mochila, newSlides: slidesAfter - slidesBefore };
  check(
    !!table && Object.keys(table).length === 5 && itens?.['itemTable'] === 'itens' && !!mochila,
    `(c) Inventário: a tabela de 5 itens, a lista com "Itens de", o slide Mochila (${inv.clicks} cliques, ${inv.chars} caracteres)`,
    summary['inventoryEditor'],
  );
  // A.6 passos 1–3 para 5 itens: 3 + 5 × 4 + 1 = 24
  check(inv.clicks <= 24 && inv.keys.length === 0, `(c) A.6 1–3 com 5 itens: ${inv.clicks} cliques (≤ 24)`, inv);
  const hudButtons = hud
    ? ((await raw(page, hud))['objects'] as Json[]).filter((o) => (o['component'] as Json)?.['type'] === 'inventory')
    : [];
  check(
    hudButtons.length === 1,
    '(c) o botão Mochila no HUD do capítulo',
    hudButtons.map((o) => o['name']),
  );

  // "Dar item" pelo seletor com a MINIATURA (Pegar Lanterna); os outros por comando (fora da medida)
  await goSlide(page, 'jogo.s14');
  const lant = await center(page, 'jogo.s14', 'jogo.s14/1');
  await page.mouse.click(lant.x, lant.y);
  await page.mouse.click(lant.x, lant.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Configurações de Ação' }).click();
  const pane = page.getByTestId('actions-pane');
  await pane.getByRole('checkbox', { name: 'Dar item:' }).click();
  await pane.getByRole('combobox', { name: 'Dar item: item' }).click();
  const thumbs = await page.getByRole('option').locator('img').count();
  await page.getByRole('option', { name: 'Lanterna' }).click();
  await page.waitForTimeout(300);
  const lantClick = ((await raw(page, 'jogo.s14'))['objects'] as Json[]).find((o) => o['id'] === 'jogo.s14/1')?.['on'];
  summary['giveItem'] = { thumbs, click: lantClick };
  check(
    thumbs >= 5 &&
      JSON.stringify((lantClick as Json)?.['click']) ===
        JSON.stringify([{ do: 'giveItem', list: 'Itens', item: '"lanterna"' }]),
    `(c) "Dar item" pelo seletor com miniatura (${thumbs} imagens na lista)`,
    summary['giveItem'],
  );
  await st(page, '(s) => s.setView({ taskPane: null })');

  // ---------------------------------------------------------------------------------------------------------
  // (d) Loja: 3 itens com preço, dinheiro 10
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s15');
  const shop = await measured(page, async () => {
    const dialog = await openGallery(page, 'Loja');
    let chars = 0;
    const want = [
      { item: ITEMS[0]!, price: '5' },
      { item: ITEMS[3]!, price: '8' },
      { item: ITEMS[1]!, price: '3' },
    ];
    for (const [i, w] of want.entries()) {
      await dialog.getByRole('button', { name: 'Item', exact: true }).click();
      const name = dialog.getByRole('textbox', { name: `Nome do item ${i + 1}` });
      await name.click();
      await page.keyboard.type(w.item.name);
      const price = dialog.getByRole('textbox', { name: `Preço do item ${i + 1}` });
      await price.click();
      await price.fill(w.price);
      chars += w.item.name.length + w.price.length;
      await dialog.getByRole('button', { name: `Imagem do item ${i + 1}…` }).click();
      const picker = page.getByTestId('project-image-picker');
      await picker.waitFor();
      await picker.getByRole('button', { name: new RegExp(`^${w.item.name}\\.png`) }).click();
      await picker.waitFor({ state: 'detached' });
    }
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    return { result: null, chars, steps: 2 };
  });
  await settle(page);
  const lojaSlide = await st<string | null>(
    page,
    "(s) => Object.values(s.doc.slides).find((x) => x.name === 'Loja')?.id ?? null",
  );
  const lojaDecl = await st<Json | null>(
    page,
    "(s) => (s.doc.project.modules ?? []).find((m) => m.entry === 'builtin:shop') ?? null",
  );
  summary['shopEditor'] = { ...shop, lojaSlide, lojaDecl };
  check(!!lojaSlide && !!lojaDecl, '(d) Loja: o slide Loja e o minigame da engine declarado', summary['shopEditor']);

  // os outros "Dar item" e o "Tirar item" pelo menu de contexto (Configurações de Ação) — o caminho comum da L06
  for (const [id, item] of [
    ['jogo.s14/2', 'Chave'],
    ['jogo.s14/3', 'Moeda'],
  ] as const) {
    const c = await center(page, 'jogo.s14', id);
    await goSlide(page, 'jogo.s14');
    await page.mouse.click(c.x, c.y);
    await page.mouse.click(c.x, c.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Configurações de Ação' }).click();
    await pane.getByRole('checkbox', { name: 'Dar item:' }).click();
    await pane.getByRole('combobox', { name: 'Dar item: item' }).click();
    await page.getByRole('option', { name: item }).click();
    await page.waitForTimeout(250);
  }
  await st(page, '(s) => s.setView({ taskPane: null })');
  // a loja pelo Link (Ctrl+K) do botão "Loja" do slide 15 — o slide Loja é o 16º da ordem (logo depois do 15)
  {
    await goSlide(page, 'jogo.s15');
    const c = await center(page, 'jogo.s15', 'jogo.s15/1');
    await page.mouse.click(c.x, c.y);
    await page.keyboard.press('Control+k');
    const order = await st<string[]>(page, '(s) => s.doc.project.chapters[0].sections.flatMap((x) => x.slides)');
    const n = order.indexOf(lojaSlide ?? '') + 1;
    const link = page.getByRole('dialog').filter({ hasText: 'Link' }).first();
    await link.waitFor({ timeout: 10_000 });
    const row = link
      .getByRole('option')
      .filter({ hasText: new RegExp(`Slide ${n}(\\D|$)`) })
      .first();
    for (let i = 0; i < 30 && !(await row.count()); i++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(60);
    }
    await row.click();
    await link.getByRole('button', { name: 'OK', exact: true }).click();
    await page.waitForTimeout(300);
    const loja = ((await raw(page, 'jogo.s15'))['objects'] as Json[])[0]?.['on'];
    summary['shopLink'] = loja;
    check(JSON.stringify(loja).includes(lojaSlide ?? '#'), '(d) o botão Loja leva ao slide Loja (Ctrl+K)', loja);
  }

  // ---------------------------------------------------------------------------------------------------------
  // (l) Pesquisar comandos com as palavras do usuário
  // ---------------------------------------------------------------------------------------------------------
  const searches: Record<string, string[]> = {};
  const words: Record<string, RegExp> = {
    placar: /HUD do Capítulo|Contador/,
    vida: /Barra|HUD do Capítulo/,
    mochila: /Inventário/,
    inventário: /Inventário/,
    'todas as telas': /HUD do Capítulo/,
    cronômetro: /Temporizador/,
  };
  for (const [q, re] of Object.entries(words)) {
    const box = page.getByRole('combobox', { name: 'Pesquisar comandos' });
    await box.click();
    await box.fill(q);
    await page.waitForTimeout(300);
    const options = await page
      .getByRole('listbox', { name: 'Resultados da pesquisa' })
      .getByRole('option')
      .allTextContents();
    searches[q] = options.slice(0, 3);
    check(
      options.slice(0, 3).some((t) => re.test(t)),
      `(l) "${q}" acha a L08 entre os 3 primeiros`,
      options.slice(0, 3),
    );
    await page.keyboard.press('Escape');
  }
  summary['search'] = searches;

  // ---------------------------------------------------------------------------------------------------------
  // (h) as capturas do editor para o WYSIWYG: palco a 640 × 360 px (zoom 66,67 %) e a miniatura, slide 1
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s1');
  await st(page, '(s) => s.select({ slide: "jogo.s1", slides: ["jogo.s1"], objects: [] })');
  await st(page, '(s) => s.setView({ zoom: 640 / 960 })').catch(() => undefined);
  await page.waitForTimeout(800);
  await page.mouse.move(5, 760);
  const stagePng = await stageShot(page);
  editorShots.stage = stagePng;
  writeFileSync(join(outDir, 'h-editor-stage.png'), stagePng);
  // a miniatura do slide 1 SEM a moldura de seleção por cima (o slide 2 selecionado)
  await st(page, '(s) => s.select({ slide: "jogo.s2", slides: ["jogo.s2"], objects: [] })');
  await page.waitForTimeout(500);
  const thumbEl = page.locator('[data-testid="thumbnails"] [data-hud-over="jogo.s1"]').first();
  const thumbPng = await thumbEl.screenshot();
  editorShots.thumb = thumbPng;
  writeFileSync(join(outDir, 'h-editor-thumb.png'), thumbPng);
  await st(page, "(s) => s.setView({ zoom: 'fit' })").catch(() => undefined);

  // ---------------------------------------------------------------------------------------------------------
  // Salvar e conferir o gravado (f)
  // ---------------------------------------------------------------------------------------------------------
  await page.keyboard.press('Control+b');
  savedOk = await waitSaved(page, 60_000);
  if (!savedOk) {
    summary['saveFailed'] = await st(
      page,
      '(s) => ({ messages: s.messages.slice(-3).map((m) => m.text), io: s.view.ext.io ?? null, modals: s.view.modals })',
    );
    await page.screenshot({ path: join(outDir, 'erro-salvar.png') });
  }
  check(savedOk, 'Salvar (Ctrl+B) gravou o projeto');
  {
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    const sections: SectionFile[] = project.chapters.flatMap((c) =>
      c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
    );
    const pr = validateProject(project, ENGINE_ACCEPT);
    const sr = sections.map((s) => validateSectionFile(s, ENGINE_ACCEPT)).filter((r) => !r.ok);
    const integ = checkProjectIntegrity(project, sections).filter((i) => i.severity === 'error');
    const tables = new Map<string, unknown>();
    for (const t of project.tables) tables.set(t.id, JSON.parse(readFileSync(join(dir, t.file), 'utf8')));
    const v = verifyProject(project, sections, { tables } as never);
    const errs = v.issues.filter((i) => i.severity === 'error');
    const covers = v.issues.filter((i) => i.code === 'logic.hudCoversUi');
    // raízes de Contador (a marca sem `part`) em TODOS os slides gravados
    let counters = 0;
    const walk = (list: readonly { component?: { type: string; part?: string }; children?: unknown[] }[]): void => {
      for (const o of list) {
        if (o.component?.type === 'counter' && o.component.part === undefined) counters++;
        if (Array.isArray(o.children)) walk(o.children as never);
      }
    };
    for (const s of sections) for (const sl of s.slides) walk(sl.objects as never);
    summary['saved'] = {
      projectOk: pr.ok,
      sectionErrors: sr.length,
      integrity: integ.map((i) => i.message),
      verifyErrors: errs.map((i) => i.code),
      hudCoversUi: covers.length,
      counterRoots: counters,
      dataFiles: existsSync(join(dir, 'data')) ? readdirSync(join(dir, 'data')) : [],
    };
    check(
      pr.ok && sr.length === 0 && integ.length === 0,
      '(f) gravado válido com ENGINE_ACCEPT + integridade',
      summary['saved'],
    );
    check(errs.length === 0 && covers.length === 0, '(f) verificador sem ERRO e 0 logic.hudCoversUi', summary['saved']);
    check(counters === 1, '(a) o contador existe UMA vez no JSON (0 cópia)', counters);
  }

  // ---------------------------------------------------------------------------------------------------------
  // (k) Slide Mestre: a entrada do HUD; Contador num layout → "Mover para o HUD"
  // ---------------------------------------------------------------------------------------------------------
  await page.goto(`${editor.base}?project=local/l08vn`);
  const vnOpened = await waitOpened(page);
  check(vnOpened.ok, '(k) projeto vn aberto', vnOpened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await installCounter(page);
  const firstSlide = 'cena.s99';
  await goSlide(page, firstSlide);
  // um Contador no slide (pela galeria)
  const counterDlg = await openGallery(page, 'Contador');
  await counterDlg.getByRole('button', { name: 'OK', exact: true }).click();
  await counterDlg.waitFor({ state: 'detached' });
  const counterRoot = (await st<string[]>(page, '(s) => s.selection.objects'))[0]!;
  // "Criar layout a partir da seleção…" com o contador
  const cc = await page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="slide-canvas"] [data-nv-id="${id}"]`);
    const r = el?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, counterRoot);
  // a caixa da fala + o contador selecionados (Shift+clique — o seletor do palco; aqui pelo store, fora da conta)
  await st(page, '(s, ids) => s.select({ slide: "cena.s99", slides: ["cena.s99"], objects: ids })', [
    'cena.s99/1',
    counterRoot,
  ]);
  await page.waitForTimeout(200);
  if (cc) await page.mouse.click(cc.x, cc.y, { button: 'right' });
  const fromSel = page.getByRole('menuitem', { name: 'Criar layout a partir da seleção…' });
  const canCreate = (await fromSel.count()) > 0;
  let movedOk = false;
  if (canCreate) {
    await fromSel.click();
    const dlg = page.getByRole('dialog').filter({ hasText: 'layout' }).first();
    await dlg.waitFor({ timeout: 10_000 });
    await dlg
      .getByRole('button', { name: /^(Criar|OK)/ })
      .first()
      .click();
    await page.waitForTimeout(500);
    const msg = await st<{ text: string; action?: { label: string } } | null>(page, '(s) => s.messages.at(-1) ?? null');
    summary['kMessage'] = msg;
    const offer = msg?.action?.label === 'Mover para o HUD';
    check(offer, '(k) o Contador que entra num layout oferece "Mover para o HUD" (mensagem do mesmo gesto)', msg);
    if (offer) {
      // o botão DENTRO da janela do Slide Mestre (a mensagem do store aparece lá — MasterMessage da V05)
      await page.locator('[data-master-window] [data-master-message-action]').first().click();
      await page.waitForTimeout(400);
      const where = await st<Json>(
        page,
        `(s) => {
          const inLayouts = (s.doc.project.layouts ?? []).flatMap((l) => l.objects ?? []).filter((o) => JSON.stringify(o).includes('"counter"')).length;
          const hud = s.doc.project.chapters[0].hud?.slide;
          const inHud = hud ? s.doc.slides[hud].objects.filter((o) => JSON.stringify(o).includes('"counter"')).length : 0;
          return { inLayouts, inHud, hud };
        }`,
      );
      summary['kMoved'] = where;
      movedOk = where['inLayouts'] === 0 && (where['inHud'] as number) >= 1;
      check(movedOk, '(k) "Mover para o HUD" deixa o contador só no HUD', where);
    }
  } else check(false, '(k) "Criar layout a partir da seleção…" no menu do contador');
  // a entrada no Slide Mestre
  // "Criar layout a partir da seleção…" já abre o Slide Mestre no layout novo; senão, Exibir › Slide Mestre
  if (!(await page.locator('[data-master-window]').count())) {
    await tab(page, 'Exibir');
    await ribbon(page).getByRole('button', { name: 'Slide Mestre' }).click();
  }
  const entry = page.locator('[data-master-window] [role="toolbar"]').getByRole('button', {
    name: 'HUD do Capítulo (aparece em TODOS os slides)',
  });
  const hasEntry = await entry
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  check(hasEntry, '(k) Slide Mestre: a entrada "HUD do Capítulo (aparece em TODOS os slides)"');
  await page.screenshot({ path: join(outDir, 'k-master-entry.png') });
  if (hasEntry) {
    await entry.click();
    const band = await page
      .getByTestId('hud-edit-band')
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    check(band, '(k) a entrada fecha o Slide Mestre e abre o Editar HUD');
  }
  await page.screenshot({ path: join(outDir, 'k-hud-edit.png') });
} catch (e) {
  problems.push(`exceção no editor: ${(e as Error).stack ?? String(e)}`);
  if (shotPage) await shotPage.screenshot({ path: join(outDir, 'erro-editor.png') }).catch(() => undefined);
}

// =============================================================================================================
// O PLAYER (Android emulado 800 × 360, toques) jogando o que o editor gravou
// =============================================================================================================
let served: Served | null = null;
let player: Browser | null = null;
try {
  if (!savedOk) throw new Error('o editor não gravou: o player não tem o que jogar');
  const playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: dir, playerDir });
  player = browser;
  const ctx = await androidContext(player);
  const p = await ctx.newPage();
  const pageErrors: string[] = [];
  p.on('pageerror', (e) => pageErrors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(`console: ${m.text()}`);
  });
  await p.goto(`${served.url}?seed=l08`);
  await waitReady(p);
  const tapSel = async (sel: string) => {
    const box = await p.locator(sel).first().boundingBox();
    if (!box) throw new Error(`sem caixa: ${sel}`);
    await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  await tapSel('[data-nv-action="tap-to-play"]');
  await p.waitForFunction(() => window.__vnbobo?.screen?.() === 'title', undefined, { timeout: 15_000 });
  await tapSel('[data-nv-action="new-game"]');
  await p.waitForFunction(() => window.__vnbobo?.slide() === 'jogo.s1', undefined, { timeout: 15_000 });
  await p.waitForTimeout(400);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const hudId = project.chapters[0]!.hud!.slide;
  const vars = () => p.evaluate(() => ({ ...(window.__vnbobo?.game?.()?.state.vars as Record<string, unknown>) }));
  const tapObj = async (id: string) => {
    const pt = await p.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
    if (!pt) {
      // objeto sem clique (a casa da loja: o toque é do minigame) — o centro dele na tela
      const box = await p.locator(`[data-nv-id="${id}"]`).first().boundingBox();
      if (!box) throw new Error(`objeto sem ponto: ${id}`);
      await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      return;
    }
    await p.touchscreen.tap(pt.x, pt.y);
  };

  // o quadro PARADO: a transição de entrada do 1º slide terminou (o slide e os pais opacos)
  await p.waitForFunction(
    () => {
      let el: Element | null = document.querySelector('.nv-slide[data-nv-slide="jogo.s1"]');
      if (!el) return false;
      for (; el; el = el.parentElement) if (Number(getComputedStyle(el).opacity) < 0.999) return false;
      return true;
    },
    undefined,
    { timeout: 10_000, polling: 50 },
  );
  // e a transição do jogo (escurecer/clarear por cima do slide) — a do player dura até ~1 s
  await p.waitForTimeout(1500);
  // o palco = a caixa do slide na tela (px CSS do celular emulado)
  const stageRect = await p.evaluate(() => {
    const r = document.querySelector('.nv-slide[data-nv-slide="jogo.s1"]')?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  });
  summary['playerStage'] = stageRect;
  const clip = stageRect ? { clip: { x: stageRect.x, y: stageRect.y, width: stageRect.w, height: stageRect.h } } : {};
  // o quadro do player COMO ESTÁ. O véu da pausa (`.nv-overlay::before` do `player/src/style.css` — escurece e desfoca
  // o jogo inteiro) não pode cair no HUD, que o runtime também monta como sobreposição (Pedido 1 da L08 ao player L04 /
  // runtime L02). Com o conserto na árvore (o `::before` do HUD sem conteúdo) o (h) compara o quadro CRU — nenhum CSS
  // do roteiro; sem ele, registra o véu e compara com o conserto injetado só para medir o lado do editor (o (h) fica
  // PENDENTE — conta como problema).
  const playerShotRaw = await p.screenshot(clip);
  writeFileSync(join(outDir, 'h-player-stage-raw.png'), playerShotRaw);
  const veil = await p.evaluate((id) => {
    const el = document.querySelector(`.nv-slide.nv-overlay[data-nv-slide="${id}"]`);
    if (!el) return null;
    const cs = getComputedStyle(el, '::before');
    return cs.content === 'none' || cs.content === 'normal' || cs.display === 'none' ? null : cs.backgroundColor;
  }, hudId);
  summary['hudVeil'] = veil;
  let playerShot = playerShotRaw;
  if (veil) {
    writeFileSync(join(outDir, 'h-player-stage-veil.png'), playerShotRaw);
    await p.addStyleTag({
      content: `.nvp-root .nv-slide.nv-overlay[data-nv-slide="${hudId}"]::before { display: none !important; }`,
    });
    await p.waitForTimeout(200);
    playerShot = await p.screenshot(clip);
  }
  writeFileSync(join(outDir, 'h-player-stage.png'), playerShot);
  check(
    veil === null,
    '(h) o player NÃO põe o véu da pausa no HUD (o jogo por baixo do HUD sem escurecer/desfocar — Pedido 1 ao player/runtime)',
    { veil },
  );

  // (a) o "+1" no alvo muda o contador em ≤ 1 quadro
  const counterSel = `[data-nv-slide="${hudId}"]`;
  const frames: number[] = [];
  for (let i = 0; i < 5; i++) {
    await p.evaluate((sel) => {
      const w = window as unknown as { __l08: { frames: number; done: boolean; t0: number; ms: number } };
      const root = document.querySelector(sel)!;
      const before = root.textContent;
      w.__l08 = { frames: 0, done: false, t0: 0, ms: -1 };
      window.addEventListener('pointerdown', () => (w.__l08.t0 = performance.now()), { capture: true, once: true });
      const obs = new MutationObserver(() => {
        if (w.__l08.done || root.textContent === before) return;
        w.__l08.done = true;
        w.__l08.ms = performance.now() - w.__l08.t0;
        obs.disconnect();
      });
      obs.observe(root, { subtree: true, characterData: true, childList: true });
      const tick = () => {
        if (w.__l08.done) return;
        if (w.__l08.t0) w.__l08.frames++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, counterSel);
    await tapObj('jogo.s1/1');
    await p.waitForFunction(() => (window as unknown as { __l08: { done: boolean } }).__l08.done, undefined, {
      timeout: 5000,
    });
    frames.push(await p.evaluate(() => (window as unknown as { __l08: { frames: number } }).__l08.frames));
  }
  const after5 = await vars();
  const hudText = await p.locator(counterSel).first().textContent();
  summary['plusOne'] = { frames, Placar: after5['Placar'], hudText };
  check(
    after5['Placar'] === 5 && frames.every((f) => f <= 1),
    `(a) "+1" no alvo: o contador muda em ≤ 1 quadro (${frames.join(', ')} quadros)`,
    summary['plusOne'],
  );
  // HUD oculto nos 2 e montado UMA vez
  const hudState = async () =>
    p.evaluate((sel) => {
      const all = document.querySelectorAll(sel);
      const el = all[0] as HTMLElement | undefined;
      return {
        count: all.length,
        visibility: el?.style.visibility ?? null,
        display: el ? getComputedStyle(el).visibility : null,
      };
    }, counterSel);
  await p.evaluate(() => window.__vnbobo?.goto('jogo.s9'));
  await p.waitForTimeout(500);
  const on9 = await hudState();
  await p.evaluate(() => window.__vnbobo?.goto('jogo.s2'));
  await p.waitForTimeout(500);
  const on2 = await hudState();
  summary['hudHidden'] = { on9, on2 };
  check(
    on9.display === 'hidden' && on2.display === 'visible' && on2.count === 1,
    '(a) HUD oculto no slide 9, visível no 2, montado uma vez',
    summary['hudHidden'],
  );

  // (b) QTE: medir com os eventos do jogo (dentro da página)
  const qteRun = async (opts: { tapAtMs?: number; pauseAtMs?: number; pauseForMs?: number }) => {
    await p.evaluate(() => {
      const w = window as unknown as {
        __qte: {
          enter: number;
          leave: number;
          to: string;
          bar: number[];
          pausedAt: number;
          pausedMs: number;
          frames: number[];
        };
        __qteOff?: () => void;
      };
      w.__qte = { enter: 0, leave: 0, to: '', bar: [], pausedAt: 0, pausedMs: 0, frames: [] };
      // os quadros da página: o runtime NÃO conta um quadro além de 100 ms (`RUNTIME_CONFIG.maxDtSeconds` — a
      // travada do navegador vale como pausa); com a máquina compartilhada carregada, a travada tem de aparecer na conta
      const q = w.__qte;
      const tick = (t: number): void => {
        if (w.__qte !== q || q.leave) return;
        q.frames.push(t);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      w.__qteOff?.();
      w.__qteOff = window.__vnbobo!.game!()!.on((e) => {
        if (e.type !== 'slide') return;
        if (e.slide === 'jogo.s11') w.__qte.enter = performance.now();
        else if (w.__qte.enter && !w.__qte.leave) {
          w.__qte.leave = performance.now();
          w.__qte.to = e.slide;
        }
      });
    });
    await p.evaluate(() => window.__vnbobo?.goto('jogo.s11'));
    await p.waitForFunction(() => (window as unknown as { __qte: { enter: number } }).__qte.enter > 0, undefined, {
      timeout: 10_000,
    });
    const fr = async () =>
      p.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-nv-slide="jogo.s11"] .nv-meter-fill');
        return Number(el?.dataset['nvFraction'] ?? 'NaN');
      });
    const bar: number[] = [];
    if (opts.pauseAtMs !== undefined) {
      await p.waitForTimeout(opts.pauseAtMs);
      // a duração da pausa medida DENTRO da página: a ida e volta do CDP sob carga não pode entrar na conta (correção
      // final: 4.396 ms de parede com a máquina carregada — o jogo tinha contado os 3 s)
      await p.evaluate(() => {
        (window as unknown as { __qte: { pausedAt: number } }).__qte.pausedAt = performance.now();
        window.__vnbobo?.game?.()?.pause();
      });
      await p.waitForTimeout(opts.pauseForMs ?? 1000);
      await p.evaluate(() => {
        window.__vnbobo?.game?.()?.resume();
        const q = (window as unknown as { __qte: { pausedAt: number; pausedMs: number } }).__qte;
        q.pausedMs = performance.now() - q.pausedAt;
      });
    } else if (opts.tapAtMs !== undefined) {
      await p.waitForTimeout(opts.tapAtMs);
      await tapObj('jogo.s11/1');
    } else {
      await p.waitForTimeout(500);
      bar.push(await fr());
      await p.waitForTimeout(1500);
      bar.push(await fr());
    }
    await p.waitForFunction(() => (window as unknown as { __qte: { leave: number } }).__qte.leave > 0, undefined, {
      timeout: 10_000,
    });
    const r = await p.evaluate(() => {
      const w = window as unknown as {
        __qte: { enter: number; leave: number; to: string; pausedAt: number; pausedMs: number; frames: number[] };
      };
      const q = w.__qte;
      const ms = q.leave - q.enter;
      // a travada: o que passou de 100 ms em cada quadro entre a entrada e a saída (o runtime não conta); o quadro
      // que cai na pausa já está no tempo da pausa (não conta duas vezes)
      const fs = q.frames.filter((t) => t >= q.enter - 100 && t <= q.leave + 100);
      let stallMs = 0;
      let maxGap = 0;
      let maxGapAt = 0;
      for (let i = 1; i < fs.length; i++) {
        const gap = (fs[i] as number) - (fs[i - 1] as number);
        const inPause =
          q.pausedMs > 0 && (fs[i] as number) > q.pausedAt && (fs[i - 1] as number) < q.pausedAt + q.pausedMs;
        if (!inPause) stallMs += Math.max(0, gap - 100);
        if (gap > maxGap) {
          maxGap = gap;
          maxGapAt = (fs[i - 1] as number) - q.enter;
        }
      }
      return {
        ms: Math.round(ms),
        to: q.to,
        pausedMs: Math.round(q.pausedMs),
        stallMs: Math.round(stallMs),
        maxGap: Math.round(maxGap),
        maxGapAt: Math.round(maxGapAt),
        gameMs: Math.round(ms - q.pausedMs - stallMs),
      };
    });
    return { ...r, bar };
  };
  const expiries: number[] = [];
  const runs: Awaited<ReturnType<typeof qteRun>>[] = [];
  let barSamples: number[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await qteRun({});
    runs.push(r);
    // a parede menos a travada que o runtime não conta (0 numa máquina sem carga)
    if (r.to === 'jogo.s13') expiries.push(r.gameMs);
    if (i === 0) barSamples = r.bar;
  }
  const paused = await qteRun({ pauseAtMs: 1000, pauseForMs: 1000 });
  const tapped = await qteRun({ tapAtMs: 1000 });
  summary['qte'] = { expiries, runs, barSamples, paused, tapped };
  const walls = runs.map((r) => r.ms);
  const stalls = runs.map((r) => r.stallMs);
  check(
    expiries.length === 3 &&
      expiries.every((ms) => Math.abs(ms - 3000) <= 50 + 17) &&
      Math.abs(median(expiries) - 3000) <= 50,
    `(b) QTE de 3 s esgota na Falha a ${expiries.join(', ')} ms do fim da transição (3.000 ± 50; parede ${walls.join(
      ', ',
    )} ms, travada da página ${stalls.join(', ')} ms)`,
    summary['qte'],
  );
  check(
    paused.to === 'jogo.s13' && paused.pausedMs >= 900 && Math.abs(paused.gameMs - 3000) <= 50 + 17,
    `(b) com a pausa de ${paused.pausedMs} ms no meio, a falha sai a ${paused.ms} ms (o jogo contou ${paused.gameMs} ms — a pausa não conta)`,
    paused,
  );
  check(tapped.to === 'jogo.s12', '(b) tocar no alvo antes = Sucesso', tapped);
  check(
    barSamples.length === 2 && barSamples[0]! > barSamples[1]! && barSamples[0]! < 1,
    `(b) a barra de tempo desce (${barSamples.map((x) => x.toFixed(2)).join(' → ')})`,
    barSamples,
  );

  // (c) Inventário: pegar 3 em ordem → casas 1–3; tirar o 2º → empacota; salvar/carregar = o mesmo
  await p.evaluate(() => window.__vnbobo?.goto('jogo.s14'));
  await p.waitForTimeout(500);
  for (const id of ['jogo.s14/1', 'jogo.s14/2', 'jogo.s14/3']) {
    await tapObj(id);
    await p.waitForTimeout(250);
  }
  const got = (await vars())['Itens'];
  // abrir a mochila pelo botão do HUD (toque)
  const hudBtn = (
    JSON.parse(
      readFileSync(join(dir, project.chapters[0]!.sections.find((s) => s.slides.includes(hudId))!.file), 'utf8'),
    ) as SectionFile
  ).slides
    .find((s) => s.id === hudId)!
    .objects.find((o) => o.component?.type === 'inventory')!;
  // o botão do HUD (camada por cima do slide): toque no centro dele na tela
  {
    const box = await p.locator(`[data-nv-slide="${hudId}"] [data-nv-id="${hudBtn.id}"]`).first().boundingBox();
    if (!box) throw new Error('o botão Mochila do HUD não está na tela');
    await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  }
  const mochilaId = (hudBtn.on?.click?.[0] as { slide: string }).slide;
  await p.waitForFunction((id) => window.__vnbobo?.slide() === id, mochilaId, { timeout: 10_000 });
  await p.waitForTimeout(400);
  const slots = async () =>
    p.evaluate((sid) => {
      const root = document.querySelector(`[data-nv-slide="${sid}"]`);
      const out: (string | null)[] = [];
      for (let k = 1; k <= 8; k++) {
        const el = [...(root?.querySelectorAll<HTMLElement>('[data-nv-id]') ?? [])].find(
          (e) => e.getAttribute('data-nv-name') === `Item ${k}` || e.dataset['nvName'] === `Item ${k}`,
        );
        const vis = el && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
        const img = el?.querySelector('img, image');
        const src = img?.getAttribute('src') ?? img?.getAttribute('href') ?? '';
        out.push(vis ? (src.match(/[0-9a-f]{16}/)?.[0] ?? src) : null);
      }
      return out;
    }, mochilaId);
  const first3 = await slots();
  // tirar o 2º (a variável lista sem a chave — o mesmo estado do "Tirar item"; a mochila está na tela)
  await p.evaluate(() => window.__vnbobo?.game?.()?.setVar('Itens', ['lanterna', 'moeda']));
  await p.waitForTimeout(250);
  const packed = await slots();
  const saved: string = await p.evaluate(async () =>
    JSON.stringify((await window.__vnbobo?.game?.()?.save('1')) ?? null),
  );
  await p.evaluate((json) => window.__vnbobo?.game?.()?.start({ save: JSON.parse(json) }), saved);
  await p.waitForTimeout(800);
  const reloaded = { itens: (await vars())['Itens'], slots: await slots() };
  summary['inventoryPlayer'] = { got, first3, packed, reloaded };
  const [L, C, M] = [ITEMS[2]!.id, ITEMS[0]!.id, ITEMS[4]!.id];
  check(
    JSON.stringify(got) === JSON.stringify(['lanterna', 'chave', 'moeda']) &&
      JSON.stringify(first3.slice(0, 4)) === JSON.stringify([L, C, M, null]),
    '(c) pegar 3 em ordem → casas 1–3 com as imagens certas na ordem',
    summary['inventoryPlayer'],
  );
  check(
    JSON.stringify(packed.slice(0, 3)) === JSON.stringify([L, M, null]),
    '(c) tirar o 2º → a grade empacota',
    packed,
  );
  check(
    JSON.stringify(reloaded.itens) === JSON.stringify(['lanterna', 'moeda']) &&
      JSON.stringify(reloaded.slots.slice(0, 3)) === JSON.stringify([L, M, null]),
    '(c) salvar/carregar = o mesmo',
    reloaded,
  );

  // (d) Loja: dinheiro 10; comprar o de 5 → 5 e o item; o de 8 → "Dinheiro insuficiente", nada muda
  const lojaId = Object.values(
    Object.fromEntries(
      project.chapters[0]!.sections.flatMap((s) =>
        (JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile).slides.map((x) => [x.id, x]),
      ),
    ),
  ).find((x) => x.name === 'Loja')!.id;
  const messages: string[] = [];
  await p.exposeFunction('__l08msg', (t: string) => void messages.push(t));
  await p.evaluate(() =>
    window.__vnbobo?.game?.()?.on((e) => {
      if (e.type === 'message') (window as unknown as { __l08msg(t: string): void }).__l08msg(e.text);
    }),
  );
  await p.evaluate((id) => window.__vnbobo?.goto(id), lojaId);
  await p.waitForTimeout(1200);
  const v0 = await vars();
  const findName = async (name: string) =>
    p.evaluate(
      ({ sid, name }) => {
        const root = document.querySelector(`[data-nv-slide="${sid}"]`);
        const el = [...(root?.querySelectorAll<HTMLElement>('[data-nv-id]') ?? [])].find(
          (e) => e.getAttribute('data-nv-name') === name || e.dataset['nvName'] === name,
        );
        return el?.getAttribute('data-nv-id') ?? null;
      },
      { sid: lojaId, name },
    );
  const c1 = await findName('Compra1');
  const c2 = await findName('Compra2');
  if (c1) await tapObj(c1);
  await p.waitForTimeout(700);
  const v1 = await vars();
  const notice1 = await p.locator(`[data-nv-slide="${lojaId}"]`).first().textContent();
  if (c2) await tapObj(c2);
  await p.waitForTimeout(700);
  const v2 = await vars();
  const notice2 = await p.locator(`[data-nv-slide="${lojaId}"]`).first().textContent();
  summary['shopPlayer'] = {
    c1,
    c2,
    v0: { d: v0['Dinheiro'], c: v0['Compras'] },
    v1: { d: v1['Dinheiro'], c: v1['Compras'] },
    v2: { d: v2['Dinheiro'], c: v2['Compras'] },
    messages,
  };
  check(
    v0['Dinheiro'] === 10 && v1['Dinheiro'] === 5 && JSON.stringify(v1['Compras']) === JSON.stringify(['Chave']),
    '(d) comprar o de 5 com 10 → dinheiro 5 e o item na lista',
    summary['shopPlayer'],
  );
  check(
    v2['Dinheiro'] === 5 &&
      JSON.stringify(v2['Compras']) === JSON.stringify(['Chave']) &&
      ((notice2 ?? '').includes('Dinheiro insuficiente') || messages.some((m) => m.includes('Dinheiro insuficiente'))),
    '(d) o de 8 → "Dinheiro insuficiente" e nada muda',
    { notice1: notice1?.slice(0, 80), notice2: notice2?.slice(0, 80), messages },
  );
  await p.screenshot({ path: join(outDir, 'd-player-shop.png') });

  // (h) WYSIWYG: palco do editor e miniatura × o quadro do player, com a tolerância da ferramenta de fidelidade
  const allSlides = project.chapters[0]!.sections.flatMap(
    (sec) => (JSON.parse(readFileSync(join(dir, sec.file), 'utf8')) as SectionFile).slides,
  );
  const boxes = [
    ...allSlides.find((x) => x.id === 'jogo.s1')!.objects,
    ...allSlides.find((x) => x.id === hudId)!.objects,
  ].map((o) => ({ id: o.id, x: o.x, y: o.y, w: Math.abs(o.w), h: Math.abs(o.h) }));
  if (editorShots.stage) {
    const size = await sharp(editorShots.stage).metadata();
    const w = size.width ?? 640;
    const h = size.height ?? 360;
    const playerAt = await sharp(playerShot).resize(w, h, { fit: 'fill' }).png().toBuffer();
    writeFileSync(join(outDir, 'h-player-at-editor.png'), playerAt);
    const exact = compareImages(
      new Uint8Array(editorShots.stage),
      new Uint8Array(playerAt),
      FIDELITY_DEFAULTS.threshold,
    );
    const low = await compareLow(new Uint8Array(editorShots.stage), new Uint8Array(playerAt));
    const ev = fidelityEvidence(low, boxes);
    writeFileSync(join(outDir, 'h-diff-stage.png'), exact.diffPng);
    summary['wysiwygStage'] = {
      size: [w, h],
      diff: Number(exact.diff.toFixed(4)),
      lowDiff: Number(low.diff.toFixed(4)),
      ...ev,
    };
    check(
      ev.regions.length === 0 && ev.unexplained.length === 0,
      `(h) palco Normal = quadro do player (diff ${exact.diff.toFixed(4)}; 0 evidência da régua de fidelidade)`,
      summary['wysiwygStage'],
    );
  }
  if (editorShots.stage && summary['hudVeil']) {
    // registro: o quadro do player COMO ESTÁ (com o véu da pausa por cima do jogo)
    const size = await sharp(editorShots.stage).metadata();
    const raw = await sharp(playerShotRaw)
      .resize(size.width ?? 640, size.height ?? 360, { fit: 'fill' })
      .png()
      .toBuffer();
    const low = await compareLow(new Uint8Array(editorShots.stage), new Uint8Array(raw));
    const exact = compareImages(new Uint8Array(editorShots.stage), new Uint8Array(raw), FIDELITY_DEFAULTS.threshold);
    summary['wysiwygStageRaw'] = {
      diff: Number(exact.diff.toFixed(4)),
      lowDiff: Number(low.diff.toFixed(4)),
      ...fidelityEvidence(low, boxes),
      veil: summary['hudVeil'],
    };
    console.log(
      `REGISTRO (h) o player COMO ESTÁ escurece o jogo por baixo do HUD (véu da pausa): diff ${exact.diff.toFixed(4)} — pedido ao player`,
    );
  }
  if (editorShots.thumb) {
    const meta = await sharp(editorShots.thumb).metadata();
    const w = meta.width ?? 160;
    const h = meta.height ?? 90;
    // a miniatura mostra o slide inteiro na largura; a camada do HUD é a caixa da imagem (a altura pode ter 2–3 px a
    // menos que 16:9): o quadro do player na MESMA largura, recortado do topo — sem esticar
    const full = Math.round((w * 360) / 640);
    const playerAt = await sharp(playerShot)
      .resize(w, full, { fit: 'fill' })
      .extract({ left: 0, top: 0, width: w, height: Math.min(h, full) })
      .png()
      .toBuffer();
    writeFileSync(join(outDir, 'h-player-at-thumb.png'), playerAt);
    const low = await compareLow(new Uint8Array(editorShots.thumb), new Uint8Array(playerAt));
    const ev = fidelityEvidence(low, boxes);
    summary['wysiwygThumb'] = { size: [w, h], lowDiff: Number(low.diff.toFixed(4)), ...ev };
    check(
      ev.regions.length === 0 && ev.unexplained.length === 0,
      `(h) miniatura = quadro do player (diff baixa resolução ${low.diff.toFixed(4)}; 0 evidência da régua de fidelidade)`,
      summary['wysiwygThumb'],
    );
  }
  summary['playerErrors'] = pageErrors;
  check(pageErrors.length === 0, 'player: 0 erro de página/console', pageErrors);
  await ctx.close();
} catch (e) {
  problems.push(`exceção no player: ${(e as Error).stack ?? String(e)}`);
}

const internal = seenAll.filter((x) => INTERNAL_TEXT.test(x));
summary['pageProblems'] = seenAll;
check(seenAll.length === 0, 'editor: 0 erro de console/página/HTTP', seenAll.slice(0, 8));
check(internal.length === 0, '0 texto interno na tela');
summary['problems'] = problems;
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(`\nresumo: ${join(outDir, 'summary.json')}`);
await served?.close().catch(() => undefined);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 15_000))]);
await editor.close();
console.log(problems.length ? `\n${problems.length} problema(s).` : '\nL08: tudo ok.');
process.exit(problems.length ? 1 : 0);
