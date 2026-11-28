/**
 * W18 — roteiro do CONSERTO do grupo editor no MICROSOFT EDGE, com o BUILD DE PRODUÇÃO e um projeto SINTÉTICO (cópia
 * da fixture `minimal` do formato numa pasta temporária — nada dos jogos), 1366×768:
 *
 * - avancado-08: Animações › Gatilho ▾ › Ao Clicar em <objeto> (a animação do objeto vira a sequência interativa
 *   do gatilho) e, no F5, o objeto animado só aparece depois do toque no gatilho;
 * - avancado-03: Home num item NUMERADO (o Home de verdade do navegador): "Novo " entra antes de "Segundo"; o
 *   cursor do DOM nunca fica dentro do número;
 * - avancado-07: Tab no começo do item = nível da lista; o GLIFO do marcador (Range sobre o texto dele, não a caixa
 *   do span) na margem do parágrafo, dentro da caixa, no palco, no F2 e no F5 — fechamento da W18: o render zera o
 *   `text-indent` do marcador e a numeração grava o recuo deslocado padrão (27/-27); com e sem recuo deslocado;
 * - avancado-06: Slide Mestre › Inserir modelo › Texto contornado (Caladea, que o projeto não tinha): a fonte
 *   carrega sem reabrir (`document.fonts`);
 * - avancado-02: no slide com o layout novo, Trazer para a Frente num objeto próprio (a ordem muda, sem o alerta);
 * - avancado-09: o passo de encenação na aba Fala com o Painel de Animação aberto: o botão "Escrever fala neste
 *   slide" inteiro acima da barra de status e o clique no centro escreve a fala;
 * - 0 erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/W18-editor.ts [--headed]` (grava `local/.cache/editor/W18/W18-editor.json` e prints).
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { launchEdge, outDirFor, REPO_ROOT, startEditor, waitOpened, watchProblems } from './support.ts';

const HEADED = process.argv.includes('--headed');
const OUT = outDirFor('W18');
const FIX = join(REPO_ROOT, 'packages', 'format', 'fixtures');
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const data: Record<string, unknown> = {};
const check = (ok: boolean, name: string, detail?: unknown): void => {
  const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
  checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 2000) } : {}) });
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d ? ` — ${d.slice(0, 400)}` : ''}`);
};

const root = mkdtempSync(join(tmpdir(), 'vnbobo-w18-editor-'));
const local = join(root, 'local');
mkdirSync(local);
mkdirSync(join(root, 'fixture'));
cpSync(join(FIX, 'minimal'), join(local, 'minimo'), { recursive: true });

const st = <T>(page: Page, fn: string, arg?: unknown): Promise<T> =>
  page.evaluate(
    ({ f, a }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      return JSON.parse(JSON.stringify(new Function('s', 'a', `return (${f})(s, a);`)(s, a) ?? null)) as unknown;
    },
    { f: fn, a: arg },
  ) as Promise<T>;

async function goToSlide(page: Page, slide: string): Promise<void> {
  await st(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', slide);
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`);
      return !!el && el.style.opacity === '';
    },
    slide,
    { timeout: 30_000 },
  );
}

async function selectObjects(page: Page, ids: string[]): Promise<void> {
  await st(page, "(s, ids) => { s.select({ objects: ids }); s.setView({ focus: 'canvas' }); }", ids);
  await page.evaluate(() =>
    document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')?.focus({ preventScroll: true }),
  );
}

const tab = async (page: Page, name: string): Promise<void> => {
  await page.getByRole('tab', { name, exact: true }).first().click();
  await page.waitForTimeout(250);
};

/** Retângulo (tela) de um trecho de texto no editor de texto no lugar. */
async function textPoint(page: Page, needle: string, offset: number): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ({ needle, offset }) => {
      const pm = document.querySelector('.ProseMirror');
      if (!pm) return null;
      const walker = document.createTreeWalker(pm, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n.nodeValue ?? '').indexOf(needle);
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i + offset);
        r.setEnd(n, i + offset + 1);
        const b = r.getBoundingClientRect();
        return { x: b.left + 1, y: b.top + b.height / 2 };
      }
      return null;
    },
    { needle, offset },
  );
}

/** O texto da barra de MENSAGENS (acima da barra de status; vazio = nenhuma mensagem à vista). */
const messageText = (page: Page): Promise<string> =>
  page.evaluate(() => [...document.querySelectorAll('.fui-MessageBarBody')].map((e) => e.textContent ?? '').join('\n'));

/** O passo de um nível da lista (pt) — `LIST_LEVEL_PT` do editor. */
const LEVEL_PT = 31.5;

/** Um parágrafo de lista medido na TELA (px): o GLIFO do marcador (Range sobre o texto dele), o texto e as linhas. */
interface ListPara {
  /** Borda esquerda do parágrafo (= a da área de texto: o recuo é `padding`/`text-indent` dentro dele). */
  pLeft: number;
  /** px de tela por pt (o palco escala com `transform`). */
  scale: number;
  glyph: number | null;
  glyphRight: number | null;
  /** Começo do texto da 1ª linha (sem o marcador). */
  text: number | null;
  /** Começo de cada linha do texto. */
  lines: number[];
}

/** Mede os parágrafos da caixa no palco (`.nv-bu`), no F2 (`.nv-ebu`) ou no F5 (`.nv-bu` do prévia). */
async function measureList(page: Page, where: 'palco' | 'F2' | 'F5', box: string): Promise<ListPara[]> {
  return page.evaluate(
    ({ where, box }) => {
      const root =
        where === 'F2'
          ? document.querySelector('.ProseMirror')
          : document.querySelector(
              `[data-testid="${where === 'palco' ? 'slide-canvas' : 'preview-stage'}"] .nv-o[data-nv-id="${box}"]`,
            );
      if (!root) return [];
      const marker = where === 'F2' ? '.nv-ebu' : '.nv-bu';
      const r = document.createRange();
      return [...root.querySelectorAll<HTMLElement>(where === 'F2' ? '.nv-ep' : '.nv-p')].map((p) => {
        const pr = p.getBoundingClientRect();
        const scale = p.offsetWidth ? pr.width / p.offsetWidth : 1;
        let glyph: number | null = null;
        let glyphRight: number | null = null;
        const rects: DOMRect[] = [];
        const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const t = n as Text;
          const v = t.nodeValue ?? '';
          if (t.parentElement?.closest(marker)) {
            const len = v.trimEnd().length;
            if (!len || glyph !== null) continue;
            r.setStart(t, 0);
            r.setEnd(t, len);
            const b = r.getBoundingClientRect();
            glyph = b.left;
            glyphRight = b.right;
          } else if (v.trim()) {
            r.selectNodeContents(t);
            rects.push(...[...r.getClientRects()].filter((b) => b.width > 0));
          }
        }
        // linhas = retângulos com o topo a menos de 6 px um do outro (trechos diferentes da mesma linha)
        const lines: { top: number; left: number }[] = [];
        for (const x of rects.sort((a, b) => a.top - b.top || a.left - b.left)) {
          const last = lines.at(-1);
          if (last && Math.abs(x.top - last.top) < 6) last.left = Math.min(last.left, x.left);
          else lines.push({ top: x.top, left: x.left });
        }
        return {
          pLeft: pr.left,
          scale,
          glyph,
          glyphRight,
          text: lines[0]?.left ?? null,
          lines: lines.map((l) => l.left),
        };
      });
    },
    { where, box },
  );
}

/**
 * O que está FORA do lugar numa lista medida, dado o recuo de cada parágrafo (pt): o glifo do marcador começa na
 * 1ª linha (margem + recuo); com recuo deslocado o texto começa na margem, senão depois do glifo; as linhas quebradas
 * começam na margem. Tolerância de 1,5 px. Vazio = tudo no lugar.
 */
function listProblems(ps: readonly ListPara[], indents: readonly { marginLeft: number; indent: number }[]): string[] {
  const out: string[] = [];
  const near = (a: number | null, b: number): boolean => a !== null && Math.abs(a - b) <= 1.5;
  const pt = (p: ListPara, x: number | null): string => (x === null ? '—' : `${((x - p.pLeft) / p.scale).toFixed(1)}`);
  indents.forEach(({ marginLeft, indent }, i) => {
    const p = ps[i];
    if (!p) return void out.push(`parágrafo ${i}: não achado`);
    const at = (v: number): number => p.pLeft + v * p.scale;
    if (!near(p.glyph, at(marginLeft + indent)))
      out.push(`parágrafo ${i}: glifo em ${pt(p, p.glyph)} pt (esperado ${marginLeft + indent})`);
    if (indent < 0 ? !near(p.text, at(marginLeft)) : p.text === null || p.text < (p.glyphRight ?? Infinity) - 0.5)
      out.push(
        `parágrafo ${i}: texto em ${pt(p, p.text)} pt (esperado ${indent < 0 ? marginLeft : 'depois do glifo'})`,
      );
    p.lines.slice(1).forEach((l, k) => {
      if (!near(l, at(marginLeft)))
        out.push(`parágrafo ${i}: linha ${k + 2} em ${pt(p, l)} pt (esperado ${marginLeft})`);
    });
  });
  return out;
}

/** Recuo de cada parágrafo da caixa (o documento; ausente = 0). */
const indentsOf = (page: Page, slide: string, box: string): Promise<{ marginLeft: number; indent: number }[]> =>
  st(
    page,
    `(s, a) => s.doc.slides[a.s].objects.find((x) => x.id === a.id).text.paragraphs.map((p) => ({
      marginLeft: p.marginLeft ?? 0, indent: p.indent ?? 0 }))`,
    { s: slide, id: box },
  );

/** Grava o recuo dos parágrafos da caixa por um comando de teste (o recuo dos importados; `null` = tira). */
async function setParagraphs(
  page: Page,
  slide: string,
  box: string,
  props: readonly Record<string, number | null>[],
): Promise<void> {
  await st(
    page,
    `(s, a) => s.dispatch({ id: 'e2e.w18.paragraphs', label: 'Recuo (roteiro)', apply(d) {
      const o = d.slides[a.s].objects.find((x) => x.id === a.id);
      a.props.forEach((p, i) => { const q = o.text.paragraphs[i];
        for (const k of Object.keys(p)) { if (p[k] === null) delete q[k]; else q[k] = p[k]; } });
    } }, null)`,
    { s: slide, id: box, props },
  );
  await page.waitForTimeout(300);
}

/**
 * W18, correção final (avancado-07): o GLIFO do marcador no palco, no F2 e no F5 — o verificador achou o número 27 pt
 * FORA da caixa (o span `inline-block` herdava o `text-indent` negativo do parágrafo) e o roteiro de antes media só a
 * caixa do span. `checkRender` = palco e F5 viram verificação (desde o fechamento da W18, o render zera o
 * `text-indent` do marcador — sempre ligado); sem ele, só o F2 (o editor) é verificado e o render fica registrado.
 */
async function listGlyphs(page: Page, slide: string, box: string, label: string, checkRender: boolean): Promise<void> {
  const indents = await indentsOf(page, slide, box);
  // nome do print sem acento
  const slug = label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-');
  await page.evaluate(() => document.fonts.ready);
  const palco = await measureList(page, 'palco', box);
  await page.screenshot({ path: join(OUT, `a07-palco-${slug}.png`) });
  await selectObjects(page, [box]);
  await page.keyboard.press('F2');
  await page.waitForSelector('.ProseMirror .nv-ebu', { timeout: 10_000 });
  await page.waitForTimeout(300);
  const f2 = await measureList(page, 'F2', box);
  await page.screenshot({ path: join(OUT, `a07-f2-${slug}.png`) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // o F5 no slide (sem o avanço automático de 3 s da fixture)
  await st(
    page,
    `(s, id) => s.dispatch({ id: 'e2e.w18.advance', label: 'Avanço (roteiro)', apply(d) {
      d.slides[id].advance = { onClick: true }; } }, null)`,
    slide,
  );
  await selectObjects(page, [box]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+F5');
  await page.waitForSelector(`[data-testid="preview-stage"] .nv-o[data-nv-id="${box}"] .nv-bu`, { timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const f5 = await measureList(page, 'F5', box);
  await page.screenshot({ path: join(OUT, `a07-f5-${slug}.png`) });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 15_000 });
  const found = { palco: listProblems(palco, indents), F2: listProblems(f2, indents), F5: listProblems(f5, indents) };
  data[`glifos-${label}`] = { indents, palco, f2, f5, found };
  check(
    found.F2.length === 0,
    `avancado-07 (correção final, ${label}): no F2 o glifo do marcador fica na margem do parágrafo, dentro da caixa`,
    found.F2,
  );
  for (const where of ['palco', 'F5'] as const) {
    if (checkRender) {
      check(
        found[where].length === 0,
        `avancado-07 (correção final, ${label}): no ${where} o glifo do marcador fica na margem do parágrafo, dentro da caixa`,
        found[where],
      );
    } else {
      console.log(
        `info   ${label}, ${where}: ${found[where].length ? `PENDENTE do pedido ao render — ${found[where].join('; ')}` : 'o render já desenha o marcador na margem: ligue DEFAULT_LIST_HANG_PT'}`,
      );
    }
  }
}

/**
 * Um trecho do roteiro: erro (controle que não existe — a contraprova no código de ANTES —, tempo esgotado) = FALHOU
 * com o motivo, e o roteiro segue (Esc fecha o que ficou aberto).
 */
async function section(page: Page, name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    check(false, `${name}: o roteiro não chegou ao fim`, (e as Error).message.split('\n')[0]);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(500);
  }
}

const server = await startEditor({ build: true, server: { roots: { local, fixture: join(root, 'fixture') } } });
const browser = await launchEdge({ headed: HEADED });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const problems = watchProblems(page);
  await page.goto(`${server.base}?project=local/minimo`);
  const opened = await waitOpened(page);
  if (!opened.ok) throw new Error(`abrir: ${JSON.stringify(opened.errors)}`);
  await page.waitForTimeout(800);

  // --- avancado-08: Gatilho ---------------------------------------------------------------------------------
  await section(page, 'avancado-08', async () => {
    const S = 'demo.s257';
    await goToSlide(page, S);
    await selectObjects(page, [`${S}/7`]);
    await tab(page, 'Animações');
    await page.locator('[data-control="animation.gallery"]:visible').first().click();
    await page.locator('[data-animation="entr.fade"]').first().click();
    await page.waitForTimeout(300);
    await selectObjects(page, [`${S}/7`]);
    const trigger = page.locator('[data-control="animation.trigger"]:visible').first();
    check((await trigger.count()) === 1, 'avancado-08: a aba Animações tem Gatilho ▾');
    await trigger.click();
    await page.locator(`[data-option="trigger-${S}/5"]`).click();
    await page.waitForTimeout(300);
    const tl = await st<{ main: unknown[]; interactive?: { trigger: string; groups: unknown[] }[] }>(
      page,
      '(s, id) => s.doc.slides[id].timeline',
      S,
    );
    data['trigger-timeline'] = tl;
    check(
      tl.interactive?.length === 1 && tl.interactive[0]?.trigger === `${S}/5`,
      'avancado-08: Gatilho › Ao Clicar em grava a sequência interativa do objeto',
      tl,
    );
    await page.screenshot({ path: join(OUT, 'a08-gatilho.png') });
    // F5 no slide: o objeto animado só aparece depois do toque no gatilho
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+F5');
    await page.waitForSelector('[data-testid="preview-stage"] .nv-stage', { timeout: 30_000 });
    await page.waitForTimeout(1500);
    const opacity = (): Promise<number> =>
      page.evaluate((id) => {
        const el = document.querySelector<HTMLElement>(`[data-testid="preview-stage"] .nv-o[data-nv-id="${id}"]`);
        if (!el) return -1;
        let v = 1;
        for (let e: HTMLElement | null = el; e; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
          v *= Number(cs.opacity);
        }
        return v;
      }, `${S}/7`);
    const before = await opacity();
    const box = await page.locator(`[data-testid="preview-stage"] .nv-o[data-nv-id="${S}/5"]`).first().boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(1800);
    const after = await opacity();
    const still = await st<string | null>(page, '(s) => s.view.ext?.preview?.slide ?? null');
    data['trigger-f5'] = { before, after, still };
    check(before === 0 && after > 0.9, 'avancado-08: no F5 o objeto aparece só depois do toque no gatilho', {
      before,
      after,
    });
    await page.screenshot({ path: join(OUT, 'a08-f5-depois-do-toque.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 15_000 });
  });

  // --- avancado-03 / 07: Home e Tab num item numerado --------------------------------------------------------
  await section(page, 'avancado-03/07', async () => {
    const S = 'demo.s259';
    const BOX = `${S}/2`;
    await goToSlide(page, S);
    await selectObjects(page, [BOX]);
    await page.keyboard.press('F2');
    await page.waitForSelector('.ProseMirror', { timeout: 10_000 });
    await page.keyboard.press('Control+t');
    await page.keyboard.type('Primeiro item da lista');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Segundo item com um texto mais comprido que quebra a linha e continua mais um pouco');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Terceiro');
    await page.keyboard.press('Control+t');
    await tab(page, 'Página Inicial');
    await page.getByRole('button', { name: 'Marcadores — mais opções' }).click();
    await page.getByRole('menuitemradio', { name: /Numeração 1\. 2\. 3\./ }).click();
    await page.waitForTimeout(300);
    // a caixa da fixture é centralizada: à esquerda, como uma lista
    await page.getByRole('button', { name: 'Alinhar à Esquerda', exact: true }).first().click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    // clique dentro de "Segundo" (Segund|o), Home de verdade, "Novo " e Enter
    await selectObjects(page, [BOX]);
    await page.keyboard.press('F2');
    await page.waitForSelector('.ProseMirror', { timeout: 10_000 });
    const p = await textPoint(page, 'Segundo', 6);
    if (p) await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(150);
    await page.keyboard.press('Home');
    const inMarker = await page.evaluate(() => {
      const s = document.getSelection();
      const n = s?.focusNode;
      const el = n ? (n.nodeType === 1 ? (n as Element) : n.parentElement) : null;
      return !!el?.closest('.nv-ebu');
    });
    await page.keyboard.type('Novo ');
    // Tab no COMEÇO do item (Home de novo): nível da lista
    await page.keyboard.press('Home');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(OUT, 'a03-home-tab-editando.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const paras = await st<{ text: string; level: number | null; marginLeft: number | null; indent: number | null }[]>(
      page,
      `(s, a) => {
        const sl = s.doc.slides[a.s];
        const o = sl.objects.find((x) => x.id === a.id);
        return o.text.paragraphs.map((p) => ({ text: p.runs.map((r) => r.text).join(''), level: p.level ?? null,
          marginLeft: p.marginLeft ?? null, indent: p.indent ?? null }));
      }`,
      { s: S, id: BOX },
    );
    data['bullets'] = paras;
    check(!inMarker, 'avancado-03: depois do Home o cursor do DOM não fica dentro do número', { inMarker });
    check(
      paras[1]?.text.startsWith('Novo Segundo item') === true,
      'avancado-03: Home + "Novo " entra antes de "Segundo"',
      paras.map((x) => x.text),
    );
    check(
      paras[1]?.level === 1 &&
        !(paras[1]?.text ?? '').includes('\t') &&
        paras[1]?.marginLeft === LEVEL_PT - (paras[1]?.indent ?? 0),
      'avancado-07: Tab no começo do item numerado = nível 1 (sem tabulação no texto)',
      paras[1],
    );
    // W18, fechamento: o render zera o `text-indent` do marcador (pedido 4) e a numeração volta a gravar o recuo
    // deslocado padrão (margem 27, recuo -27 — `DEFAULT_LIST_HANG_PT`): a linha quebrada alinha com o texto
    check(
      paras[0]?.indent === -27 && paras[0]?.marginLeft === 27,
      'avancado-07 (fechamento): a numeração grava o recuo deslocado padrão (margem 27, recuo -27)',
      paras[0],
    );
    // o GLIFO do marcador (não a caixa do span) no palco, no F2 e no F5: na margem do parágrafo, dentro da caixa; o
    // texto e as linhas quebradas na margem (27 pt depois do glifo)
    await listGlyphs(page, S, BOX, 'recuo deslocado', true);

    // sem recuo deslocado (a lista da correção final; o recuo tirado à mão): o glifo na margem, o texto depois dele
    await setParagraphs(page, S, BOX, [
      { marginLeft: null, indent: null },
      { marginLeft: 31.5, indent: null },
      { marginLeft: null, indent: null },
    ]);
    await listGlyphs(page, S, BOX, 'sem recuo deslocado', true);
  });

  // --- avancado-06: modelo de layout com fonte nova -----------------------------------------------------------
  await section(page, 'avancado-06', async () => {
    const S = 'demo.s257';
    await goToSlide(page, S);
    const facesBefore = await page.evaluate(() => [...document.fonts].filter((f) => /Caladea/.test(f.family)).length);
    await tab(page, 'Exibir');
    await page.getByRole('button', { name: 'Slide Mestre', exact: true }).first().click();
    await page.locator('[data-master-gallery]:visible').first().click();
    await page.locator('[data-model="texto-contornado"]').click();
    await page.waitForTimeout(500);
    await page.locator('[data-master-close]').click();
    await page.waitForTimeout(800);
    const faces = await page.evaluate(async () => {
      await document.fonts.load('20px Caladea').catch(() => []);
      return [...document.fonts]
        .filter((f) => f.family.replace(/["']/g, '') === 'Caladea')
        .map((f) => `${f.family} ${f.weight} ${f.style} ${f.status}`);
    });
    data['caladea'] = { facesBefore, faces };
    check(
      facesBefore === 0 && faces.length > 0 && faces.some((f) => f.endsWith('loaded')),
      'avancado-06: Inserir modelo › Texto contornado carrega a Caladea sem reabrir o projeto',
      { facesBefore, faces },
    );
  });

  // --- avancado-02: Trazer para a Frente num objeto próprio do slide com layout --------------------------------
  await section(page, 'avancado-02', async () => {
    const S = 'demo.s257';
    await goToSlide(page, S);
    await tab(page, 'Página Inicial');
    await page
      .getByRole('button', { name: /^Layout/ })
      .first()
      .click();
    await page.locator('[data-layout-option]').filter({ hasText: 'Texto contornado' }).first().click();
    await page.waitForTimeout(600);
    const order = (): Promise<string[]> =>
      st<string[]>(page, '(s, id) => s.doc.slides[id].objects.map((o) => o.id)', S);
    const before = await order();
    await selectObjects(page, [before[0] as string]);
    const front = page.getByRole('button', { name: 'Trazer para a Frente', exact: true });
    if ((await front.count()) === 0 || !(await front.first().isVisible())) {
      await page
        .getByRole('button', { name: /^Organizar/ })
        .first()
        .click();
    }
    await page.getByRole('button', { name: 'Trazer para a Frente', exact: true }).first().click();
    await page.waitForTimeout(400);
    const after = await order();
    const bar = await messageText(page);
    data['zorder'] = { before, after, bar };
    check(
      after.at(-1) === before[0] && !/fala vinculada/.test(bar),
      'avancado-02: Trazer para a Frente no slide-base com layout sobe o objeto (sem o alerta da "fala vinculada")',
      { before, after, bar: bar.slice(0, 200) },
    );
    // correção final: de novo no MESMO objeto (já o de cima dos próprios, com as vagas do layout por cima) — nada
    // muda e a barra de mensagens diz por quê (antes o clique ficava mudo)
    const slots = await page.locator('[data-testid="slide-canvas"] .nv-o[data-nv-id^="layout:"]').count();
    await page.getByRole('button', { name: 'Trazer para a Frente', exact: true }).first().click();
    await page.waitForTimeout(400);
    const again = await order();
    const bar2 = await messageText(page);
    data['zorder-again'] = { slots, again, bar: bar2 };
    check(
      slots > 0 && again.join() === after.join() && /Já está na frente.*ficam sempre por cima/.test(bar2),
      'avancado-02 (correção final): Trazer para a Frente no de cima dos próprios não fica mudo (a barra diz que as vagas ficam por cima)',
      { slots, again, bar: bar2.slice(0, 300) },
    );
    await page.screenshot({ path: join(OUT, 'a02-ja-esta-na-frente.png') });
  });

  // --- avancado-09: passo de encenação na aba Fala, 1366×768 com o Painel de Animação aberto -----------------
  await section(page, 'avancado-09', async () => {
    const S = 'demo.s257';
    await goToSlide(page, S);
    const line = await st<unknown>(page, '(s, id) => s.doc.slides[id].line ?? null', S);
    await tab(page, 'Animações');
    const pane = page.getByRole('button', { name: 'Painel de Animação', exact: true }).first();
    if (await pane.count()) await pane.click();
    await page.waitForTimeout(400);
    await page.getByRole('tab', { name: 'Fala', exact: true }).first().click();
    await page.waitForTimeout(400);
    const btn = page.getByTestId('speech-add-line');
    const b = await btn.boundingBox();
    const statusTop = await page.evaluate(
      () => document.querySelector('[data-testid="status-bar"]')?.getBoundingClientRect().top ?? 0,
    );
    const hit = b
      ? await page.evaluate(
          ([x, y]) => {
            const e = document.elementFromPoint(x as number, y as number);
            return !!e?.closest('[data-testid="speech-add-line"]');
          },
          [b.x + b.width / 2, b.y + b.height / 2],
        )
      : false;
    await page.screenshot({ path: join(OUT, 'a09-fala-passo.png') });
    if (b) await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(500);
    const after = await st<unknown>(page, '(s, id) => s.doc.slides[id].line ?? null', S);
    data['step'] = { line, button: b, statusTop, hit, after };
    check(
      line === null && !!b && b.y + b.height <= statusTop && hit && after !== null,
      'avancado-09: "Escrever fala neste slide" inteiro acima da barra de status; o clique escreve a fala',
      { button: b, statusTop, hit, after: after !== null },
    );
  });

  check(problems.length === 0, '0 erro de console/página/HTTP', problems);
} finally {
  writeFileSync(join(OUT, 'W18-editor.json'), JSON.stringify({ checks, data }, null, 2));
  await browser.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} verdes (${OUT})`);
process.exit(failed.length ? 1 : 0);
