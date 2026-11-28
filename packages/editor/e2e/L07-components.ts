/**
 * Aceitação da L07 (COMPONENTES I — PLANO_F6 L07) no MICROSOFT EDGE instalado, BUILD DE PRODUÇÃO (`e2e/support.ts`),
 * sobre um projeto SINTÉTICO (a fixture `logic` do formato copiada para uma pasta temporária, sem o script de exemplo,
 * com uma "lixeira" de imagem e o slide Bônus como fala — nada dos jogos). Os controles são achados pelos RÓTULOS
 * visíveis (regra 13); as ações contadas como o E14-novice (regra 14: cliques; teclas de comando = 0; caracteres à
 * parte; KLM 1,3 s/clique + 0,28 s/caractere + 1,35 s/passo):
 *
 * - (d) A.4 Teclado de senha de 4 dígitos com os dois destinos (≤ 9 cliques, ≤ 6 caracteres, 0 teclas de comando) e
 *   A.5 Escolha de 3 opções com 1 "Disponível se" (≤ 22 cliques);
 * - (a) os 6 componentes criados pelo formulário (Escolha, Teclado de senha, Campo de Texto, Contador, Ponto de save,
 *   Game over) → documento válido (`ENGINE_ACCEPT` + integridade) + verificador sem erro → Salvar → Publicar → JOGADOS
 *   no site, no Edge de mesa (mouse) e no Android emulado 800 × 360 (toques reais);
 * - (g) mudar o texto de uma opção NO PALCO (duplo clique, digitar) → botão direito › Editar Componente… mostra o texto
 *   novo → OK sem mexer = documento igual (0 entrada); duplo clique numa TECLA edita o texto dela (não abre o
 *   formulário); duplo clique no Rótulo de Variável abre a janela do rótulo (pendência do E14);
 * - (e) UMA tela de derrota para dois gatilhos (0 slide copiado, contado); o JANTAR (cópia em `local/`, se existir,
 *   tornada "owned" — regra 7): a "lixeira" vira Ponto de save e Salvar abre a lista de slots;
 * - (h) Pesquisar comandos: "senha", "escolha", "salvar o jogo", "game over";
 * - 0 texto interno no build e na tela; 0 erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/L07-components.ts [--headed] [--dev]` — resumo e prints em `local/.cache/editor/L07/`.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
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
  actionCount,
  installCounter,
  machineLoad,
  openSite,
  st,
  startNewGame,
  waitSaved,
  type SitePage,
} from './E14-lib.ts';
import {
  copyLocalProject,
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

const args = process.argv.slice(2);
const outDir = outDirFor('L07');
const KLM = (clicks: number, chars: number, steps: number): number =>
  Math.round((1.3 * clicks + 0.28 * chars + 1.35 * steps) * 10) / 10;

// --- projeto sintético -------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l07-e2e-'));
const dir = join(root, 'l07demo');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic'), dir, { recursive: true });
const LIXEIRA = 'jogo.s3/7';
{
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  pj.id = 'l07demo';
  // sem o script de exemplo (o Publicar do editor só empacota script de projeto com confiança — L10)
  pj.modules = [];
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
  rmSync(join(dir, 'scripts'), { recursive: true, force: true });
  const mainPath = join(dir, 'chapters', 'jogo', 'main.json');
  const main = JSON.parse(readFileSync(mainPath, 'utf8')) as {
    slides: ({ id: string; advance: Record<string, unknown>; objects: unknown[] } & Record<string, unknown>)[];
  };
  const slide = (id: string) => main.slides.find((s) => s.id === id)!;
  delete slide('jogo.s7')['module'];
  delete slide('jogo.s8')['onEnter'];
  // o Bônus é uma FALA (tocar em qualquer lugar avança): o teclado nele vira quiosque
  slide('jogo.s5').advance = { onClick: true, tapAnywhere: true };
  delete slide('jogo.s5')['showWhen'];
  const sec = pj.chapters[0]!.sections[0]!;
  if (sec.conditional) delete sec.conditional['jogo.s5'];
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
  // a "lixeira" (uma imagem sem ação, no canto) — vira o Ponto de save
  slide('jogo.s3').objects.push({
    id: LIXEIRA,
    name: 'Lixeira',
    kind: 'image',
    x: 800,
    y: 420,
    w: 100,
    h: 100,
    image: { asset: 'b0bddbff73a4d537' },
  });
  writeFileSync(mainPath, JSON.stringify(main, null, 2));
}

const editor = await startEditor({ build: !args.includes('--dev'), server: { roots: { local: root } } });
const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
const summary: Record<string, unknown> = { mode: editor.mode, buildMs: Math.round(editor.buildMs ?? 0) };
const problems: string[] = [];
/** Critérios que dependem de um PEDIDO a outro dono (registrados, não reprovam o roteiro). */
const PENDING_KEYS = new Set(['slotShowsPlace']);
const pending = new Set<string>();
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  const d = detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${what}${ok ? '' : d}`);
  if (!ok) problems.push(`${what}${d}`);
  return ok;
};

type Json = Record<string, unknown>;
const canon = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Json).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
const docJson = (page: Page): Promise<string> =>
  st<string>(page, '(s) => JSON.stringify({ p: s.doc.project, s: s.doc.slides })');
const entries = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');
const raw = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id] ?? null))', id);

/** O objeto e a posição dele no MUNDO (grupos somam o deslocamento). */
async function located(page: Page, slide: string, id: string): Promise<{ o: Json; x: number; y: number } | null> {
  const walk = (list: Json[], ox: number, oy: number): { o: Json; x: number; y: number } | null => {
    for (const o of list) {
      if (o['id'] === id) return { o, x: ox + (o['x'] as number), y: oy + (o['y'] as number) };
      const c = o['children'] as Json[] | undefined;
      const f = c ? walk(c, ox + (o['x'] as number), oy + (o['y'] as number)) : null;
      if (f) return f;
    }
    return null;
  };
  return walk(((await raw(page, slide))['objects'] as Json[]) ?? [], 0, 0);
}
/** Partes de uma raiz, por nome. */
async function partsOf(page: Page, slide: string, rootId: string): Promise<Record<string, Json>> {
  const r = await located(page, slide, rootId);
  const out: Record<string, Json> = {};
  for (const c of ((r?.o['children'] as Json[]) ?? []) as Json[]) {
    const p = (c['component'] as Json | undefined)?.['part'] as string | undefined;
    if (p) out[p] = c;
  }
  return out;
}
/** Centro de um objeto no palco do editor (px de tela). */
async function center(page: Page, slide: string, id: string): Promise<{ x: number; y: number }> {
  const l = (await located(page, slide, id))!;
  return page.evaluate(
    ({ x, y }) => {
      const r = document
        .querySelector('[data-testid="slide-canvas"] [data-testid="slide-page"]')!
        .getBoundingClientRect();
      const k = r.width / 960;
      return { x: r.left + x * k, y: r.top + y * k };
    },
    { x: l.x + (l.o['w'] as number) / 2, y: l.y + (l.o['h'] as number) / 2 },
  );
}
/** Aba da faixa (o mouse sai de cima de um botão antes: a dica do Fluent cobriria as abas). */
const tab = async (page: Page, name: string): Promise<void> => {
  await page.mouse.move(700, 400);
  await page.waitForTimeout(150);
  await page.getByRole('tab', { name, exact: true }).click();
};
/** Vai ao slide (fora da conta: a pessoa já está nele). */
async function goSlide(page: Page, id: string): Promise<void> {
  await st(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', id);
  const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`, { timeout: 30_000 });
}

/** Conta as ações de interface (cliques e teclas de comando) e os caracteres digitados de um trecho. */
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
/** "Ir para" › o slide `n` no seletor › Usar este slide (3 cliques; rola a lista se precisar — rolar não conta). */
async function pickSlide(page: Page, scope: Locator, label: string, n: number): Promise<void> {
  await scope.getByRole('button', { name: label, exact: true }).click();
  const picker = page.getByTestId('slide-picker');
  await picker.waitFor();
  // o nome acessível da linha começa pelo texto da MINIATURA; o número fica no rótulo "Slide N"
  const row = picker
    .getByRole('option')
    .filter({ hasText: new RegExp(`Slide ${n}(\\D|$)`) })
    .first();
  // a lista é virtual: rola com a RODA do mouse até a linha aparecer (rolar não conta como clique)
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
/** Clica num campo e digita (o texto sugerido fica selecionado ao entrar: digitar troca). */
async function typeInto(page: Page, field: Locator, text: string): Promise<number> {
  await field.click();
  await page.keyboard.type(text);
  return text.length;
}

let shotPage: Page | null = null;
let seenAll: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  shotPage = page;
  const seen = watchProblems(page);
  seenAll = seen;
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  summary['buildInternalText'] = leaks;
  for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);
  summary['load'] = await machineLoad();
  await page.goto(`${editor.base}?project=local/l07demo`);
  const opened = await waitOpened(page);
  check(opened.ok, 'projeto aberto', opened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await installCounter(page);
  const slidesBefore = await st<number>(page, '(s) => Object.keys(s.doc.slides).length');

  // ---------------------------------------------------------------------------------------------------------
  // (d) A.4 — Teclado de senha de 4 dígitos com os dois destinos
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s5');
  const n0 = await entries(page);
  const a4 = await measured(page, async () => {
    const dialog = await openGallery(page, 'Teclado de senha');
    let chars = await typeInto(page, dialog.getByRole('textbox', { name: 'Senha', exact: true }), '1234');
    await pickSlide(page, dialog, 'Ao acertar: ir para', 8);
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    chars += 0;
    return { result: null, chars, steps: 4 };
  });
  const keypadRoot = (await st<string[]>(page, '(s) => s.selection.objects'))[0]!;
  const keypadParts = await partsOf(page, 'jogo.s5', keypadRoot);
  const okClick = ((keypadParts['ok']?.['on'] as Json)?.['click'] as Json[])?.[0] as Json | undefined;
  summary['A4'] = { ...a4, root: keypadRoot, ok: okClick };
  check(
    a4.clicks <= 9 && a4.chars <= 6 && a4.keys.length === 0,
    `(d) A.4 Teclado de senha: ${a4.clicks} cliques (≤ 9), ${a4.chars} caracteres (≤ 6), ${a4.keys.length} teclas de comando, KLM ${a4.klmS} s`,
    a4,
  );
  check(
    (await entries(page)) === n0 + 1 &&
      okClick?.['cond'] === 'Teclado_digitado == "1234"' &&
      canon((okClick?.['then'] as Json[])?.at(-1)) === canon({ do: 'goto', slide: 'jogo.s8' }) &&
      ((okClick?.['else'] as Json[])?.[0]?.['text'] as string) === 'Senha errada',
    '(d) o teclado: OK confere "1234" → Fim; ao errar "Senha errada" e limpa; 1 entrada de desfazer',
    { okClick },
  );
  const s5 = await raw(page, 'jogo.s5');
  check(
    (s5['advance'] as Json)['tapAnywhere'] === undefined,
    '(a) teclado numa fala: o slide vira quiosque (tocar fora não avança)',
    s5['advance'],
  );

  // ---------------------------------------------------------------------------------------------------------
  // (d) A.5 — Escolha de 3 opções com 1 "Disponível se"
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s2');
  const a5 = await measured(page, async () => {
    const dialog = await openGallery(page, 'Escolha');
    const opt = (n: number): Locator => dialog.getByRole('group', { name: `Opção ${n}`, exact: true });
    let chars = 0;
    chars += await typeInto(page, opt(1).getByRole('textbox', { name: 'Texto', exact: true }), 'Parque');
    await pickSlide(page, opt(1), 'Ir para', 3);
    chars += await typeInto(page, opt(2).getByRole('textbox', { name: 'Texto', exact: true }), 'Casa');
    await pickSlide(page, opt(2), 'Ir para', 4);
    await dialog.getByRole('button', { name: '+ Opção', exact: true }).click();
    chars += await typeInto(page, opt(3).getByRole('textbox', { name: 'Texto', exact: true }), 'Bônus');
    await pickSlide(page, opt(3), 'Ir para', 8);
    await opt(3).getByRole('button', { name: 'Definir…' }).first().click();
    chars += await typeInto(page, opt(3).getByRole('textbox', { name: 'Disponível se…: valor' }), '3');
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    return { result: null, chars, steps: 8 };
  });
  const choiceRoot = (await st<string[]>(page, '(s) => s.selection.objects'))[0]!;
  const choiceParts = await partsOf(page, 'jogo.s2', choiceRoot);
  const opts = ['option-1', 'option-2', 'option-3'].map((p) => choiceParts[p]!);
  summary['A5'] = { ...a5, root: choiceRoot };
  check(
    a5.clicks <= 22 && a5.keys.length === 0,
    `(d) A.5 Escolha de 3 opções com "Disponível se": ${a5.clicks} cliques (≤ 22), ${a5.chars} caracteres, ${a5.keys.length} teclas de comando, KLM ${a5.klmS} s`,
    a5,
  );
  const s2 = await raw(page, 'jogo.s2');
  check(
    canon(opts.map((o) => (o['on'] as Json)['click'])) ===
      canon([
        [{ do: 'goto', slide: 'jogo.s3' }],
        [{ do: 'goto', slide: 'jogo.s4' }],
        [{ do: 'goto', slide: 'jogo.s8' }],
      ]) &&
      opts[2]!['enabledWhen'] === 'Placar >= 3' &&
      canon((s2['choices'] as Json)['items']) === canon(opts.map((o) => o['id'])),
    '(a) a escolha: 3 botões com destino, "Disponível se Placar ≥ 3" na 3ª, `choices` na ordem',
    { s2choices: s2['choices'], opts: opts.map((o) => [o['id'], o['enabledWhen']]) },
  );
  // no 800 × 360 o palco 16:9 é limitado pela ALTURA: min(800/960, 360/540) = 0,667 px/pt (66 pt = 44,0 px)
  const pxPerPt = Math.min(800 / 960, 360 / 540);
  const target = opts.every((o) => Math.min(o['w'] as number, o['h'] as number) * pxPerPt >= 44 - 1e-6);
  check(target, '(a) alvos da escolha ≥ 44 px no 800 × 360');

  // ---------------------------------------------------------------------------------------------------------
  // (g) texto da opção mudado NO PALCO → Editar Componente… mostra o novo → OK sem mexer = 0 diferença
  // ---------------------------------------------------------------------------------------------------------
  const opt2 = opts[1]!['id'] as string;
  const p2 = await center(page, 'jogo.s2', opt2);
  await page.mouse.click(p2.x, p2.y); // seleciona o grupo
  await page.mouse.dblclick(p2.x, p2.y); // entra na opção (a folha) e edita o texto
  await page.waitForFunction((id) => {
    const s = (
      window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: string | null } } } } }
    ).__vnboboEditor.store.getState();
    return s.view.editingText === id;
  }, opt2);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Dormir');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const textNow = await st<string>(
    page,
    `(s, a) => { const find = (l) => { for (const o of l) { if (o.id === a.id) return o; const f = o.children && find(o.children); if (f) return f; } return null; };
      const o = find(s.doc.slides[a.slide].objects); return o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\\n'); }`,
    { slide: 'jogo.s2', id: opt2 },
  );
  check(textNow === 'Dormir', '(g) duplo clique na opção edita o TEXTO dela no palco', textNow);
  const before = await docJson(page);
  const nG = await entries(page);
  await page.mouse.click(p2.x, p2.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Editar Componente…' }).click();
  const edit = page.getByRole('dialog', { name: 'Editar Componente: Escolha' });
  await edit.waitFor();
  const shown = await edit
    .getByRole('group', { name: 'Opção 2', exact: true })
    .getByRole('textbox', { name: 'Texto', exact: true })
    .inputValue();
  await page.screenshot({ path: join(outDir, 'g-editar-componente.png') });
  await edit.getByRole('button', { name: 'OK', exact: true }).click();
  await edit.waitFor({ state: 'detached' });
  check(
    shown === 'Dormir' && (await entries(page)) === nG && (await docJson(page)) === before,
    '(g) Editar Componente… (botão direito) mostra o texto NOVO; OK sem mexer = documento igual (0 entrada)',
    { shown, entries: (await entries(page)) - nG },
  );
  // duplo clique numa TECLA: edita o texto dela, não abre o formulário
  await goSlide(page, 'jogo.s5');
  const key5 = (await partsOf(page, 'jogo.s5', keypadRoot))['key-5']!['id'] as string;
  const k5 = await center(page, 'jogo.s5', key5);
  await page.mouse.click(k5.x, k5.y);
  await page.mouse.dblclick(k5.x, k5.y);
  await page.waitForTimeout(500);
  const editingKey = await st<string | null>(page, '(s) => s.view.editingText');
  const formOpen = await page.getByRole('dialog', { name: /Teclado de senha/ }).count();
  check(
    editingKey === key5 && formOpen === 0,
    '(g) duplo clique numa tecla edita o TEXTO dela, não abre o formulário',
    { editingKey, key5, formOpen },
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------------------------------------------------
  // (a) Contador, Campo de Texto, Ponto de save (na lixeira), Game over (nova tela + a mesma tela no 2º gatilho)
  // ---------------------------------------------------------------------------------------------------------
  // o Contador no Fim (slide sem o HUD do capítulo: no canto de cima à direita o HUD da fixture fica por cima)
  await goSlide(page, 'jogo.s8');
  {
    const dialog = await openGallery(page, 'Contador');
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  const counterRoot = (await st<string[]>(page, '(s) => s.selection.objects'))[0]!;
  const counterValue = (await partsOf(page, 'jogo.s8', counterRoot))['value']!;
  check(
    canon((counterValue['control'] as Json)['text']) === canon('{Placar}'),
    '(a) Contador: o rótulo {Placar} num grupo com fundo',
    counterValue['control'],
  );
  await goSlide(page, 'jogo.s3');
  {
    const dialog = await openGallery(page, 'Campo de Texto');
    await dialog.getByRole('combobox', { name: 'Guardar em', exact: true }).click();
    await page.getByRole('option', { name: 'Nova variável…' }).click();
    await dialog.getByRole('checkbox', { name: 'Itálico' }).click();
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  const fieldRoot = (await st<string[]>(page, '(s) => s.selection.objects'))[0]!;
  const fieldObj = (await located(page, 'jogo.s3', fieldRoot))!.o;
  check(
    (fieldObj['control'] as Json)['variable'] === 'Nome' &&
      ((fieldObj['control'] as Json)['style'] as Json)['italic'] === true,
    '(a) Campo de Texto: variável nova "Nome", itálico no estilo',
    fieldObj['control'],
  );
  // Ponto de save na lixeira (clique nela no palco)
  const lix = await center(page, 'jogo.s3', LIXEIRA);
  await page.mouse.click(lix.x, lix.y);
  {
    const dialog = await openGallery(page, 'Ponto de save');
    await typeInto(page, dialog.getByRole('textbox', { name: 'Nome do local', exact: true }), 'Parque');
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  const lixObj = (await located(page, 'jogo.s3', LIXEIRA))!.o;
  check(
    canon((lixObj['on'] as Json)['click']) === canon([{ do: 'save', label: 'Parque' }]) &&
      canon(lixObj['component']) === canon({ type: 'savepoint', version: 1 }) &&
      lixObj['ui'] === true,
    '(a) Ponto de save NA lixeira: tocar = abrir a tela de salvar com o nome do local',
    { on: lixObj['on'], component: lixObj['component'] },
  );
  // Game over: o "Alvo" do slide 4 faz perder → nova tela de derrota
  await goSlide(page, 'jogo.s4');
  const alvo = await center(page, 'jogo.s4', 'jogo.s4/2');
  await page.mouse.click(alvo.x, alvo.y);
  {
    const dialog = await openGallery(page, 'Game over / Tentar de novo');
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  const sel = await st<{ slide: string; objects: string[] }>(page, '(s) => s.selection');
  const screen = sel.slide;
  const gameoverRoot = sel.objects[0]!;
  const alvoObj = (await located(page, 'jogo.s4', 'jogo.s4/2'))!.o;
  const screenSlide = await raw(page, screen);
  check(
    screen !== 'jogo.s4' &&
      screenSlide['hidden'] === true &&
      screenSlide['kind'] === 'system' &&
      canon(((alvoObj['on'] as Json)['click'] as Json[]).at(-1)) === canon({ do: 'gameOver', slide: screen }),
    '(a) Game over: tela de derrota nova (oculta, system) e o Alvo leva a ela',
    { screen, alvo: alvoObj['on'] },
  );
  // 2º gatilho (o Aro do slide 2) usa a MESMA tela
  await goSlide(page, 'jogo.s2');
  const aro = await center(page, 'jogo.s2', 'jogo.s2/1');
  await page.mouse.click(aro.x, aro.y);
  {
    const dialog = await openGallery(page, 'Game over / Tentar de novo');
    await dialog.getByRole('combobox', { name: 'Tela', exact: true }).click();
    await page.getByRole('option', { name: 'Uma tela de derrota que já existe' }).click();
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  const aroObj = (await located(page, 'jogo.s2', 'jogo.s2/1'))!.o;
  const slidesAfter = await st<number>(page, '(s) => Object.keys(s.doc.slides).length');
  check(
    canon(((aroObj['on'] as Json)['click'] as Json[]).at(-1)) === canon({ do: 'gameOver', slide: screen }) &&
      slidesAfter === slidesBefore + 1,
    `(e) UMA tela de derrota para 2 gatilhos: ${slidesAfter - slidesBefore} slide novo, 0 copiado`,
    { aro: aroObj['on'], slidesBefore, slidesAfter },
  );
  summary['created'] = { keypadRoot, choiceRoot, counterRoot, fieldRoot, savepoint: LIXEIRA, screen, gameoverRoot };

  // duplo clique no Rótulo de Variável (o valor do Contador): a janela do rótulo (pendência do E14)
  await goSlide(page, 'jogo.s8');
  const lbl = await center(page, 'jogo.s8', counterValue['id'] as string);
  await page.mouse.click(lbl.x, lbl.y);
  await page.mouse.dblclick(lbl.x, lbl.y);
  const labelDialog = page.getByRole('dialog', { name: 'Rótulo de Variável' });
  const labelOpened = await labelDialog
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  const labelText = labelOpened
    ? await labelDialog.getByRole('textbox', { name: 'Texto do rótulo' }).inputValue()
    : null;
  check(
    labelOpened && labelText === '{Placar}',
    'E14: duplo clique no Rótulo de Variável abre a janela com o texto',
    labelText,
  );
  if (labelOpened) await labelDialog.getByRole('button', { name: 'Cancelar' }).click();

  // ---------------------------------------------------------------------------------------------------------
  // (h) Pesquisar comandos
  // ---------------------------------------------------------------------------------------------------------
  const searches: Record<string, string[]> = {};
  const words: Record<string, RegExp> = {
    senha: /Teclado de senha/,
    escolha: /^Escolha/,
    'salvar o jogo': /Ponto de save/,
    'game over': /Game over/,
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
      `(h) "${q}" acha o componente entre os 3 primeiros`,
      options.slice(0, 3),
    );
    await page.keyboard.press('Escape');
  }
  summary['search'] = searches;

  // ---------------------------------------------------------------------------------------------------------
  // (a) o documento: válido com ENGINE_ACCEPT + integridade; verificador sem ERRO
  // ---------------------------------------------------------------------------------------------------------
  const files = await st<{ project: Project; sections: SectionFile[] }>(
    page,
    `(s) => {
      const p = s.doc.project;
      const sections = p.chapters.flatMap((c) => c.sections.map((sec) => ({
        format: 'novelo/1', chapter: c.id, section: sec.id,
        slides: sec.slides.map((id) => s.doc.slides[id]).filter(Boolean),
      })));
      return JSON.parse(JSON.stringify({ project: p, sections }));
    }`,
  );
  const invalid = [
    ...(validateProject(files.project, ENGINE_ACCEPT).ok ? [] : ['project.json']),
    ...files.sections.filter((f) => !validateSectionFile(f, ENGINE_ACCEPT).ok).map((f) => f.section),
  ];
  const integrity = checkProjectIntegrity(files.project, files.sections).filter((i) => i.severity === 'error');
  const issues = verifyProject(files.project, files.sections).issues;
  const errors = issues.filter((i) => i.severity === 'error').map((i) => `${i.code} ${i.slideId ?? ''}`);
  summary['final'] = { invalid, integrity: integrity.map((i) => i.message), errors };
  check(
    !invalid.length && !integrity.length,
    '(a) o documento valida com ENGINE_ACCEPT e integridade',
    summary['final'],
  );
  check(!errors.length, '(a) verificador sem ERRO', errors);

  // ---------------------------------------------------------------------------------------------------------
  // Salvar, Publicar e JOGAR o site: Edge de mesa (mouse) e Android emulado 800 × 360 (toque)
  // ---------------------------------------------------------------------------------------------------------
  await page.keyboard.press('Control+b');
  check(await waitSaved(page, 60_000), 'Salvar (Ctrl+B) gravou o projeto');
  await tab(page, 'Jogo');
  await page.locator('[data-command="game.publish"]:visible').first().click();
  const pubDialog = page.locator('[data-testid="publish-dialog"]');
  await pubDialog.waitFor();
  const t0 = Date.now();
  let pub: Json = {};
  for (;;) {
    pub = await st<Json>(page, '(s) => JSON.parse(JSON.stringify(s.view.ext["publish"] ?? {}))');
    if (pub['phase'] === 'done' || pub['phase'] === 'refused' || pub['phase'] === 'failed') break;
    if (Date.now() - t0 > 300_000) break;
    await page.waitForTimeout(200);
  }
  let url: string | null = null;
  if (pub['phase'] === 'done') {
    const [site] = await Promise.all([
      page.context().waitForEvent('page'),
      pubDialog.locator('[data-testid="publish-test"]').click(),
    ]);
    await site.waitForLoadState();
    url = site.url();
    await site.close();
  }
  summary['publish'] = { phase: pub['phase'], ms: Date.now() - t0, url, message: pub['message'] ?? null };
  check(!!url, 'Jogo › Publicar terminou e "Testar no navegador" deu o endereço do site', summary['publish']);
  await page.keyboard.press('Escape');

  const plays: Record<string, unknown> = {};
  if (url) {
    for (const mobile of [false, true]) {
      const site = await openSite(browser, url, mobile);
      const r = await playAll(site, {
        choice: opts.map((o) => o['id'] as string),
        keypad: keypadParts,
        counterValue: counterValue['id'] as string,
        field: fieldRoot,
        screen,
        screenRetry: (await partsOf(page, screen, gameoverRoot))['retry']!['id'] as string,
      });
      await site.page.screenshot({ path: join(outDir, `jogo-${mobile ? 'android' : 'pc'}.png`) });
      plays[mobile ? 'android' : 'pc'] = r;
      const errs = await site.errors();
      // o NOME DO LOCAL no slot depende do runtime honrar `SaveAction.label` (Pedido 1 da L07): registrado à parte
      const failed = Object.entries(r).filter(([k, v]) => v === false && !PENDING_KEYS.has(k));
      for (const k of PENDING_KEYS) if (r[k] === false) pending.add(`${k}: ${String(r['slotLabel'] ?? '')}`);
      check(
        failed.length === 0 && !errs.length && !site.problems.length,
        `(a) os 6 componentes JOGADOS no site — ${mobile ? 'Android emulado 800 × 360 (toque)' : 'Edge de mesa (mouse)'}`,
        { r, errs, problems: site.problems.slice(0, 5) },
      );
      await site.close();
    }
  }
  summary['plays'] = plays;

  // texto interno na tela; erros de console/HTTP
  const rendered = await page.evaluate((source) => {
    const re = new RegExp(source);
    const out: string[] = [];
    if (re.test(document.body.innerText)) out.push('texto da tela');
    for (const el of document.querySelectorAll<HTMLElement>('[title], [aria-label]'))
      for (const a of ['title', 'aria-label']) {
        const v = el.getAttribute(a);
        if (v && re.test(v)) out.push(`${a}: ${v}`);
      }
    return out;
  }, INTERNAL_TEXT.source);
  check(!rendered.length, '0 texto interno na tela', rendered);
  const errs = [...seen].filter((e) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(e));
  summary['consoleProblems'] = errs;
  check(!errs.length, '0 erro de console/página/HTTP (editor)', errs.slice(0, 5));
  await page.close();

  // ---------------------------------------------------------------------------------------------------------
  // (e) JANTAR (cópia em local/, se existir): a "lixeira" vira Ponto de save; Salvar abre a lista de slots
  // ---------------------------------------------------------------------------------------------------------
  summary['jantar'] = await jantar();
} catch (e) {
  problems.push(`exceção: ${(e as Error).message.split('\n')[0]}`);
  await shotPage?.screenshot({ path: join(outDir, 'erro.png') }).catch(() => undefined);
} finally {
  summary['problems'] = problems;
  summary['pending'] = [...pending];
  summary['console'] = seenAll.slice(0, 20);
  writeFileSync(join(outDir, 'L07-components.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  await editor.close();
  rmSync(root, { recursive: true, force: true });
}
console.log(JSON.stringify({ problems, pending: [...pending] }, null, 2));
process.exit(problems.length ? 1 : 0);

// ===========================================================================================================
// Jogar os componentes no site publicado
// ===========================================================================================================

interface PlayIds {
  choice: string[];
  keypad: Record<string, Json>;
  counterValue: string;
  field: string;
  screen: string;
  screenRetry: string;
}

async function playAll(site: SitePage, ids: PlayIds): Promise<Record<string, boolean | unknown>> {
  const out: Record<string, boolean | unknown> = {};
  const goto = (id: string): Promise<void> =>
    site.page.evaluate(
      (sid) => (window as unknown as { __vnbobo: { goto(id: string): Promise<void> } }).__vnbobo.goto(sid),
      id,
    );
  await startNewGame(site);
  out['start'] = await site.until('jogo.s1');
  // Escolha: a 3ª está indisponível (Placar 0 < 3); a 1ª leva ao Lugar B
  await goto('jogo.s2');
  out['choiceAt'] = await site.until('jogo.s2');
  await site.page.waitForTimeout(500);
  await site.tapObject(ids.choice[2]!);
  await site.page.waitForTimeout(500);
  out['choiceDisabledStays'] = (await site.slide()) === 'jogo.s2';
  await site.tapObject(ids.choice[0]!);
  out['choiceGoes'] = await site.until('jogo.s3');
  await site.page.waitForTimeout(500);
  // Campo de Texto: digitar e confirmar
  const fieldPt = await site.page.evaluate(
    (id) =>
      (
        window as unknown as { __vnbobo: { objectPoint(id: string): { x: number; y: number } | null } }
      ).__vnbobo.objectPoint(id),
    ids.field,
  );
  if (fieldPt) await site.tap(fieldPt.x, fieldPt.y);
  await site.page.waitForTimeout(200);
  await site.page.keyboard.type('Ana');
  await site.page.keyboard.press('Enter');
  await site.page.waitForTimeout(300);
  out['fieldVar'] = (await site.vars())['Nome'];
  out['fieldWorks'] = out['fieldVar'] === 'Ana';
  // Ponto de save: tocar na lixeira abre a tela de salvar; Slot 1
  await site.tapObject(LIXEIRA);
  const saveTitle = site.page.getByRole('heading', { name: 'Salvar' });
  out['saveScreen'] = await saveTitle
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (out['saveScreen']) {
    const slot1 = site.page.getByRole('button', { name: /^Slot 1/ });
    const box = await slot1.boundingBox();
    if (box) await site.tap(box.x + box.width / 2, box.y + box.height / 2);
    await site.page.waitForTimeout(800);
    // reabre: o slot 1 agora mostra o rótulo do save (o NOME DO LOCAL quando o runtime honrar `SaveAction.label`)
    await site.tapObject(LIXEIRA);
    await saveTitle.waitFor({ timeout: 5000 }).catch(() => undefined);
    out['slotLabel'] = (await site.page.getByRole('button', { name: /^Slot 1/ }).textContent())?.replace(/\s+/g, ' ');
    out['slotShowsPlace'] = /Parque/.test(String(out['slotLabel']));
    const back = site.page.locator('.nvp-slots').getByRole('button', { name: 'Voltar', exact: true });
    const bb = await back.boundingBox();
    if (bb) await site.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await site.page.waitForTimeout(400);
  }
  // Teclado de senha (slide de fala que virou quiosque): tocar fora não avança; errado limpa; certo vai ao Fim
  await goto('jogo.s5');
  out['keypadAt'] = await site.until('jogo.s5');
  await site.page.waitForTimeout(600);
  const free = await site.page.evaluate(() =>
    (window as unknown as { __vnbobo: { freePoint(): { x: number; y: number } | null } }).__vnbobo.freePoint(),
  );
  if (free) await site.tap(free.x, free.y);
  await site.page.waitForTimeout(500);
  out['keypadKiosk'] = (await site.slide()) === 'jogo.s5';
  const key = (k: string): string => ids.keypad[k === 'ok' ? 'ok' : `key-${k}`]!['id'] as string;
  for (const k of ['1', '2', '3', '9', 'ok']) {
    await site.tapObject(key(k));
    await site.page.waitForTimeout(150);
  }
  await site.page.waitForTimeout(400);
  out['keypadWrongStays'] = (await site.slide()) === 'jogo.s5' && (await site.vars())['Teclado_digitado'] === '';
  for (const k of ['1', '2', '3', '4', 'ok']) {
    await site.tapObject(key(k));
    await site.page.waitForTimeout(150);
  }
  out['keypadRight'] = await site.until('jogo.s8', 5000);
  await site.page.waitForTimeout(500);
  // Contador (no Fim): mostra o Placar
  out['counterText'] = await site.page.evaluate(
    (id) => document.querySelector(`.nv-slide [data-nv-id="${id}"]`)?.textContent?.trim() ?? null,
    ids.counterValue,
  );
  out['counterShows'] = out['counterText'] === '0';
  // Game over: o Alvo leva à tela de derrota; Tentar de novo volta ao começo da cena (o checkpoint)
  await goto('jogo.s4');
  out['gameoverAt'] = await site.until('jogo.s4');
  await site.page.waitForTimeout(400);
  await site.tapObject('jogo.s4/2');
  out['gameoverScreen'] = await site.until(ids.screen, 5000);
  await site.page.waitForTimeout(400);
  await site.tapObject(ids.screenRetry);
  out['retryToSceneStart'] = await site.until('jogo.s1', 8000);
  return out;
}

// ===========================================================================================================
// JANTAR (cópia, skipIf): a lixeira vira Ponto de save
// ===========================================================================================================

async function jantar(): Promise<unknown> {
  const src = join(REPO_ROOT, 'local', 'projects', 'jantar');
  if (!existsSync(join(src, 'project.json'))) return { skipped: 'sem local/projects/jantar' };
  const copy = copyLocalProject('jantar');
  // "migrado antes" (regra 7): o roteiro começa num projeto `owned`
  writeFileSync(
    join(copy.dir, 'editor.json'),
    JSON.stringify({
      editedBy: 'novelo-editor',
      version: 1,
      uid: 'l07e2e',
      state: 'owned',
      migratedAt: new Date().toISOString(),
    }),
  );
  // a lixeira: imagem com o texto alternativo de lixeira e clique que leva à tela de save
  const pj = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as Project;
  let found: { slide: string; id: string; triggers: { slide: string; id: string }[] } | null = null;
  for (const c of pj.chapters)
    for (const s of c.sections) {
      if (found) break;
      const f = JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as SectionFile;
      for (const sl of f.slides) {
        const o = sl.objects.find(
          (x) => /lixeira|recycle/i.test(`${x.name} ${x.alt ?? ''}`) && !!x.on?.click?.length && x.kind === 'image',
        );
        if (o) {
          // 3 gatilhos de Game over: o 1º objeto de topo com clique (que não é a lixeira) de 3 slides desta seção
          const triggers: { slide: string; id: string }[] = [];
          for (const other of f.slides) {
            if (triggers.length >= 3) break;
            const t = other.objects.find(
              (x) => x.id !== o.id && !!x.on?.click?.length && !/lixeira|recycle/i.test(`${x.name} ${x.alt ?? ''}`),
            );
            if (t) triggers.push({ slide: other.id, id: t.id });
          }
          found = { slide: sl.id, id: o.id, triggers };
          break;
        }
      }
    }
  if (!found) return { skipped: 'lixeira não encontrada' };
  const ed = await startEditor({ build: !args.includes('--dev'), server: copy.server });
  const out: Json = { slide: found.slide, object: found.id };
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const seen = watchProblems(page);
    await page.goto(`${ed.base}?project=local/jantar`);
    const opened = await waitOpened(page, 300_000);
    check(opened.ok, '(e) JANTAR (cópia, owned) aberto', opened.errors);
    await goSlide(page, found.slide);
    const slidesBefore = await st<number>(
      page,
      '(s) => s.doc.project.chapters.reduce((n, c) => n + c.sections.reduce((m, x) => m + x.slides.length, 0), 0)',
    );
    const p = await center(page, found.slide, found.id);
    await page.mouse.click(p.x, p.y);
    const dialog = await openGallery(page, 'Ponto de save');
    await typeInto(page, dialog.getByRole('textbox', { name: 'Nome do local', exact: true }), 'Local de teste');
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    const o = (await located(page, found.slide, found.id))!.o;
    out['click'] = (o['on'] as Json)['click'];
    out['component'] = o['component'];
    check(
      canon((o['on'] as Json)['click']) === canon([{ do: 'save', label: 'Local de teste' }]) &&
        (o['component'] as Json)?.['type'] === 'savepoint',
      '(e) JANTAR: a lixeira vira Ponto de save (o clique = abrir a tela de salvar com o nome do local)',
      out,
    );
    // na PRÉVIA: tocar na lixeira abre a lista de slots
    await page.keyboard.press('Shift+F5');
    await page.waitForSelector('[data-testid="preview"]', { timeout: 30_000 });
    await page.waitForTimeout(1500);
    const pt = await page.evaluate((id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="preview-stage"] [data-nv-id="${id}"]`);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, found.id);
    if (pt) await page.mouse.click(pt.x, pt.y);
    const slots = await page
      .getByRole('heading', { name: 'Salvar' })
      .waitFor({ timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    out['previewSlots'] = slots;
    if (slots) {
      await page.getByRole('button', { name: /^Slot 1/ }).click();
      await page.waitForTimeout(600);
      if (pt) await page.mouse.click(pt.x, pt.y);
      await page
        .getByRole('heading', { name: 'Salvar' })
        .waitFor({ timeout: 8000 })
        .catch(() => undefined);
      out['slotLabel'] = (await page.getByRole('button', { name: /^Slot 1/ }).textContent())?.replace(/\s+/g, ' ');
    }
    await page.screenshot({ path: join(outDir, 'e-jantar-slots.png') });
    check(slots, '(e) JANTAR na prévia: tocar na lixeira abre a lista de slots (Salvar)', out);
    out['slotShowsPlace'] = /Local de teste/.test(String(out['slotLabel'] ?? ''));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const slidesAfter = await st<number>(
      page,
      '(s) => s.doc.project.chapters.reduce((n, c) => n + c.sections.reduce((m, x) => m + x.slides.length, 0), 0)',
    );
    out['slides'] = { before: slidesBefore, after: slidesAfter };
    check(slidesAfter === slidesBefore, '(e) JANTAR: 0 slide copiado para o ponto de save', out['slides']);
    // 1 tela de derrota faz o papel das telas copiadas: 3 gatilhos (objetos com clique, no topo, de 3 slides)
    const triggers = found.triggers;
    out['triggers'] = triggers;
    let screen: string | null = null;
    for (const [i, t] of triggers.entries()) {
      await goSlide(page, t.slide);
      const c = await center(page, t.slide, t.id);
      await page.mouse.click(c.x, c.y);
      const dialog = await openGallery(page, 'Game over / Tentar de novo');
      if (i > 0) {
        await dialog.getByRole('combobox', { name: 'Tela', exact: true }).click();
        await page.getByRole('option', { name: 'Uma tela de derrota que já existe' }).click();
      }
      await dialog.getByRole('button', { name: 'OK', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      if (i === 0) screen = await st<string>(page, '(s) => s.selection.slide');
    }
    const clicks: unknown[] = [];
    for (const t of triggers)
      clicks.push(((await located(page, t.slide, t.id))?.o['on'] as Json | undefined)?.['click']);
    const slidesFinal = await st<number>(
      page,
      '(s) => s.doc.project.chapters.reduce((n, c) => n + c.sections.reduce((m, x) => m + x.slides.length, 0), 0)',
    );
    out['gameover'] = { screen, slidesFinal, clicks: clicks.map((c) => (c as Json[] | undefined)?.at(-1)) };
    check(
      triggers.length === 3 &&
        slidesFinal === slidesBefore + 1 &&
        clicks.every((c) => canon((c as Json[] | undefined)?.at(-1)) === canon({ do: 'gameOver', slide: screen })),
      `(e) JANTAR: 1 tela de derrota para ${triggers.length} gatilhos — ${slidesFinal - slidesBefore} slide novo, 0 copiado`,
      out['gameover'],
    );
    out['console'] = seen
      .filter((e) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(e))
      .slice(0, 5);
    await page.close();
  } finally {
    await ed.close();
    copy.cleanup();
  }
  void readdirSync;
  return out;
}
