/**
 * Cenário da V04 (Personagens — docs/PLANO_F5.md, V04) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), com cliques e teclas de verdade e o CONTADOR de ações da página (`E14-lib.ts`); o store
 * pelo gancho de teste só para LER/conferir e para ir a um slide (atalho dito no passo).
 *
 * Projeto SINTÉTICO gerado aqui (nada dos jogos): os layouts da fixture `vn` + Ana (ícone + 5 imagens por arco e
 * expressão) e Beto (ícone + 1), PNGs gerados; uma base com os sprites dos dois e 120 falas VINCULADAS a ela
 * (100 da Ana, 20 do Beto).
 *
 * A. **3 arcos × 4 expressões importando 12 arquivos de uma vez** (Jogo › Personagens → Novo personagem → nome →
 *    Importar imagens… → os 12 `arco_expressão.png`): tempo de parede e ações, as 12 células na grade (≤ 1 min);
 * B. **Pose ▾** de um sprite herdado (botão direito › Trocar pose… → Formatar › Pose): UM clique na faixa de poses
 *    troca a imagem com o alcance do seletor (Daqui em diante), a barra diz onde mais mudou;
 * C. **Trocar a expressão de uma fala = 1 ação**: o retrato da vaga do layout selecionado no palco → um clique na
 *    faixa → `line.expression` e o retrato novo no palco; C2: o personagem de A (3 × 4, SEM ícone — a vaga de
 *    retrato some do palco), Formatar aberto e NADA selecionado (ir à fala pela miniatura) → um clique na Expressão
 *    da fala, em qualquer arco; C3: Formatar FECHADO → botão direito na miniatura › Expressão da fala… › imagem;
 * D. **Falante de 10 falas selecionadas = 1 entrada**: Shift+clique nas miniaturas → botão direito › Falante… →
 *    Beto: só `line.speaker` muda (0 objetos), o palco mostra o nome dele;
 * E. **Renomear um personagem com 100 falas = 1 entrada, 0 slides regravados**: Personagens → nome → Enter →
 *    Ctrl+B: só o `project.json` muda no disco (o arquivo da seção fica byte a byte igual), o palco mostra o nome;
 * F. alvos de TOQUE (Edge com toque, `pointer: coarse`): TODOS os controles das janelas (Personagens, Excluir, Usar
 *    imagem do projeto, Falante…, Expressão da fala…) e da Pose com ≥ 44 px;
 * G. **cópia do Salve** (`local/`, pulado sem ela): 3 personagens a partir das falas selecionadas (o botão "Criar
 *    a partir da fala selecionada"), com as imagens do projeto — 0 arquivo importado (o manifesto igual); os
 *    falantes são DESCOBERTOS no projeto (nada dele neste arquivo); as cores DISTINTAS contadas (no Salve o
 *    contorno da caixa é o mesmo para todos: a cor que sai é a do jogo);
 * H. 0 erro de console/HTTP (fora os arquivos opcionais da persistência) e nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V04-characters.ts [--headed]`. Saída: `local/.cache/editor/V04/V04.json` + prints.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Browser, Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type AssetEntry,
  type Character,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { proposeCharacter } from '../src/doc/commands/characters.ts';
import { createDoc } from '../src/doc/model.ts';
import {
  actionCount,
  clickObject,
  installCounter,
  lastMessage,
  machineLoad,
  OPTIONAL_404,
  projectJson,
  ribbonCommand,
  selectSlide,
  slideJson,
  st,
  task,
  waitSaved,
  waitStage,
} from './E14-lib.ts';
import {
  copyLocalProject,
  FOREGROUND_ARGS,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const OUT = outDirFor('V04');
const GOALS = { importMs: 60_000, expressionActions: 1, speakerEntries: 1 } as const;

const report: Record<string, unknown> = { startedAt: new Date().toISOString(), goals: GOALS };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 600)}`}`);
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} ${what}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`,
  );
  return ok;
};

// ---------------------------------------------------------------------------
// Arquivos sintéticos
// ---------------------------------------------------------------------------

/** PNG RGBA de verdade (zlib do Node): um quadro de cor com uma faixa clara (rosto) — `seed` muda a cor. */
function makePng(w: number, h: number, seed: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  const r = (seed * 73) % 256;
  const g = (seed * 151) % 256;
  const b = (seed * 37 + 90) % 256;
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      const face = y > h * 0.15 && y < h * 0.45 && x > w * 0.25 && x < w * 0.75;
      raw[i] = face ? 250 : r;
      raw[i + 1] = face ? 220 : g;
      raw[i + 2] = face ? 190 : b;
      raw[i + 3] = 255;
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const sha16 = (b: Buffer): string => createHash('sha256').update(b).digest('hex').slice(0, 16);

const VN = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn');
const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };
const ANA_LINES = 110;
const BETO_LINES = 20;

interface Written {
  dir: string;
  ana: Record<string, string>;
  beto: Record<string, string>;
  lines: string[];
}

/** Grava o projeto sintético em `<root>/<id>/`. */
function writeProject(root: string, id: string): Written {
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const vn = JSON.parse(readFileSync(join(VN, 'project.json'), 'utf8')) as Project;
  // os assets da fixture (as imagens-modelo dos retratos do layout) + os dos personagens
  cpSync(join(VN, 'assets'), join(dir, 'assets'), { recursive: true });
  const assets: Record<string, AssetEntry> = { ...vn.assets };
  let seed = 1;
  const image = (name: string, w = 96, h = 96): string => {
    const png = makePng(w, h, seed++);
    const aid = sha16(png);
    writeFileSync(join(dir, 'assets', `${aid}.png`), png);
    assets[aid] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${aid}.png`,
      bytes: png.byteLength,
      w,
      h,
      hasAlpha: true,
      originalName: name,
      origin: [{ file: name }],
    };
    return aid;
  };
  const ana: Record<string, string> = {
    icon: image('ana.png'),
    'ep1/feliz': image('ep1_feliz.png', 120, 160),
    'ep1/triste': image('ep1_triste.png', 120, 160),
    'ep2/feliz': image('ep2_feliz.png', 120, 160),
    'ep2/bravo': image('ep2_bravo.png', 120, 160),
    surpresa: image('surpresa.png'),
  };
  const beto: Record<string, string> = { icon: image('beto.png', 120, 160), serio: image('serio.png', 120, 160) };
  const characters: Character[] = [
    {
      id: 'ana',
      name: 'Ana',
      color: '#D2486C',
      icon: ana['icon'] as string,
      sprites: Object.fromEntries(Object.entries(ana).filter(([k]) => k !== 'icon')),
      side: 'left',
    },
    {
      id: 'beto',
      name: 'Beto',
      color: '#2F6FDB',
      icon: beto['icon'] as string,
      sprites: { serio: beto['serio'] as string },
      side: 'right',
    },
  ];
  const base = 'c.s1';
  const objects: SceneObject[] = [
    {
      id: `${base}/2`,
      name: 'Ana',
      kind: 'image',
      x: 120,
      y: 90,
      w: 180,
      h: 240,
      image: { asset: ana['ep1/feliz'] as string },
    },
    {
      id: `${base}/3`,
      name: 'Beto',
      kind: 'image',
      x: 660,
      y: 90,
      w: 180,
      h: 240,
      image: { asset: beto['icon'] as string },
    },
  ];
  const slides: Slide[] = [
    {
      id: base,
      name: 'Cena',
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: '#335577' },
      objects,
      advance: ADVANCE,
      bgm: null,
      layout: 'fala',
      line: { speaker: 'ana', runs: [{ text: 'Começa a cena.' }] },
    },
  ];
  const lines: string[] = [];
  for (let i = 0; i < ANA_LINES + BETO_LINES; i++) {
    const sid = `c.s${i + 2}`;
    lines.push(sid);
    slides.push({
      id: sid,
      hidden: false,
      kind: 'dialogue',
      inherits: { from: base },
      background: { type: 'none' },
      objects: [],
      advance: ADVANCE,
      line: { speaker: i < ANA_LINES ? 'ana' : 'beto', runs: [{ text: `Fala ${i + 2}.` }] },
    });
  }
  const chapter = vn.chapters[0] as Project['chapters'][number];
  const project: Project = {
    ...vn,
    id,
    title: 'Personagens (sintético da V04)',
    assets,
    characters,
    start: base,
    chapters: [
      {
        ...chapter,
        id: 'c',
        title: 'Capítulo',
        start: base,
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(file));
  return { dir, ana, beto, lines };
}

/** Os 12 arquivos do personagem novo (3 arcos × 4 expressões). */
function twelveFiles(root: string): string[] {
  const dir = join(root, 'importar');
  mkdirSync(dir, { recursive: true });
  const out: string[] = [];
  let seed = 200;
  for (const arc of ['ato1', 'ato2', 'ato3']) {
    for (const e of ['feliz', 'triste', 'bravo', 'surpreso']) {
      const p = join(dir, `${arc}_${e}.png`);
      writeFileSync(p, makePng(96, 128, seed++));
      out.push(p);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

const past = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');

async function openProject(page: Page, base: string, id: string): Promise<void> {
  const t0 = Date.now();
  await page.goto(`${base}?project=local/${id}`);
  const opened = await waitOpened(page);
  check(opened.ok, `abrir ${id}`, { errors: opened.errors, ms: Date.now() - t0 });
  await installCounter(page);
}

async function openCharactersWindow(page: Page): Promise<void> {
  await ribbonCommand(page, 'Jogo', 'speech.characters');
  await page.getByTestId('characters-dialog').waitFor();
}

async function closeCharactersWindow(page: Page): Promise<void> {
  await page.getByTestId('characters-close').click();
  await page.getByTestId('characters-dialog').waitFor({ state: 'detached' });
}

/** A imagem que o palco mostra para um objeto (o asset na URL). */
async function stageImage(page: Page, id: string): Promise<string | null> {
  return page.evaluate((oid) => {
    const el = document.querySelector(`[data-testid="slide-canvas"] .nv-slide .nv-o[data-nv-id="${oid}"]`);
    const img = el?.querySelector('img');
    const bg = el ? getComputedStyle(el.querySelector('[style*="background-image"]') ?? el).backgroundImage : '';
    return img?.getAttribute('src') ?? (bg && bg !== 'none' ? bg : null);
  }, id);
}

/**
 * O ASSET que o palco mostra para um objeto: pelo ID na URL do servidor, ou — imagem importada nesta sessão,
 * ainda sem gravar (URL `blob:`) — pelo SHA-256 dos bytes (o ID do asset são os 16 primeiros hex, `io/hash.ts`).
 */
async function stageAsset(page: Page, id: string): Promise<string | null> {
  const src = await stageImage(page, id);
  if (!src) return null;
  const m = /\/image\/([0-9a-f]{16})/.exec(src);
  if (m) return m[1] as string;
  const url = /^url\("?(.*?)"?\)$/.exec(src)?.[1] ?? src;
  if (!url.startsWith('blob:')) return null;
  return page.evaluate(async (u) => {
    const bytes = await (await fetch(u)).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...hash]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16);
  }, url);
}

/** Rola a faixa de miniaturas com a RODA do mouse até a miniatura do slide aparecer (lista virtualizada). */
async function scrollThumbsTo(page: Page, id: string): Promise<void> {
  const pane = await page.locator('[data-testid="thumbnails"]').first().boundingBox();
  if (!pane) throw new Error('faixa de miniaturas fora da tela');
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  for (let i = 0; i < 60; i++) {
    if (await page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).count()) return;
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(60);
  }
  throw new Error(`miniatura ${id} não apareceu`);
}

/** Botão direito no objeto do palco (pelo centro da caixa dele na tela). */
async function rightClickObject(page: Page, id: string): Promise<void> {
  const box = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`).first().boundingBox();
  if (!box) throw new Error(`objeto ${id} fora do palco`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
}

async function stageText(page: Page, id: string): Promise<string> {
  return page.evaluate(
    (oid) =>
      document.querySelector(`[data-testid="slide-canvas"] .nv-slide .nv-o[data-nv-id="${oid}"]`)?.textContent ?? '',
    id,
  );
}

async function runSynthetic(browser: Browser, base: string, root: string, w: Written, id: string): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await openProject(page, base, id);

  // A. 3 arcos × 4 expressões, 12 arquivos de uma vez
  const files = twelveFiles(root);
  const h0 = await past(page);
  const a = await task(page, async () => {
    await openCharactersWindow(page);
    await page.getByTestId('character-add').click();
    const made = await st<string>(page, '(s) => s.doc.project.characters.at(-1).id');
    const name = page.getByTestId(`character-name-${made}`);
    await name.press('Control+a');
    await page.keyboard.type('Carla');
    await page.keyboard.press('Enter');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByTestId('character-import').click(),
    ]);
    await chooser.setFiles(files);
    await page.waitForFunction(
      (cid) =>
        document.querySelectorAll(`[data-testid="character-images-${cid}"] [data-cell][data-filled="true"]`).length >=
        12,
      made,
      { timeout: 60_000 },
    );
    return made;
  });
  const carla = (await projectJson(page))['characters'] as Character[];
  const made = carla.find((c) => c.id === a.result);
  const keys = Object.keys(made?.sprites ?? {}).sort();
  await page.screenshot({ path: join(OUT, 'A-grade-3x4.png') });
  report['A'] = { ms: a.ms, actions: a.actions, keys: a.keys, entries: (await past(page)) - h0, sprites: keys };
  check(
    a.ms <= GOALS.importMs && keys.length === 12 && made?.name === 'Carla',
    `A. personagem com 3 arcos × 4 expressões importando 12 arquivos de uma vez em ${(a.ms / 1000).toFixed(1)} s (meta ≤ 60 s), ${a.actions} ações`,
    { keys, name: made?.name },
  );
  check(
    keys.join(',') ===
      'ato1/bravo,ato1/feliz,ato1/surpreso,ato1/triste,ato2/bravo,ato2/feliz,ato2/surpreso,ato2/triste,ato3/bravo,ato3/feliz,ato3/surpreso,ato3/triste',
    'A. cada arquivo na célula do nome (arco/expressão)',
  );
  // lado padrão pela janela
  await page.getByTestId(`character-side-${a.result}`).getByLabel('Direita').click();
  check(
    ((await projectJson(page))['characters'] as Character[]).find((c) => c.id === a.result)?.side === 'right',
    'A. lado padrão (Direita) gravado',
  );
  await closeCharactersWindow(page);

  // B. Pose ▾ de um sprite HERDADO, pelo menu do objeto
  const L = w.lines[4] as string; // c.s6
  await selectSlide(page, L); // atalho de teste: ir à fala (a pessoa clicaria na miniatura)
  await clickObject(page, 'c.s1/2');
  await rightClickObject(page, 'c.s1/2');
  await page.locator('[data-testid="context-menu-object"] [data-command="character.pose"]').click();
  const pose = page.getByTestId('format-pose');
  await pose.waitFor();
  const scopeShown = await pose.locator('[data-control="link.scope"]').count();
  const before = await stageImage(page, 'c.s1/2');
  const hB = await past(page);
  const b = await task(page, async () => {
    await pose.locator('[data-pose="ep1/triste"]').click();
    await page.waitForFunction(
      ({ slide }) => {
        const s = (
          window as unknown as {
            __vnboboEditor: {
              store: {
                getState(): { doc: { slides: Record<string, { overrides?: Record<string, { image?: unknown }> }> } };
              };
            };
          }
        ).__vnboboEditor.store.getState();
        return !!s.doc.slides[slide]?.overrides?.['c.s1/2']?.image;
      },
      { slide: L },
      { timeout: 10_000 },
    );
  });
  // o palco redesenha no quadro seguinte (máquina disputada): espera a imagem mudar (até 5 s)
  let afterImg = await stageImage(page, 'c.s1/2');
  for (let i = 0; i < 50 && afterImg === before; i++) {
    await page.waitForTimeout(100);
    afterImg = await stageImage(page, 'c.s1/2');
  }
  const msgB = await lastMessage(page);
  const prevRaw = await slideJson(page, w.lines[3] as string);
  await page.screenshot({ path: join(OUT, 'B-pose.png') });
  report['B'] = {
    actions: b.actions,
    entries: (await past(page)) - hB,
    message: msgB,
    scopeShown,
    before,
    after: afterImg,
  };
  check(
    b.actions === 1 &&
      (await past(page)) - hB === 1 &&
      before !== afterImg &&
      !!afterImg?.includes(w.ana['ep1/triste'] as string),
    `B. Pose ▾: UM clique troca a imagem do sprite herdado (${b.actions} ação, 1 entrada) e o palco mostra a pose nova`,
    { before, afterImg },
  );
  check(
    scopeShown > 0 && !(prevRaw['overrides'] as Record<string, unknown> | undefined)?.['c.s1/2'],
    'B. o alcance à vista na Pose; a fala de antes fica como estava (Daqui em diante)',
  );
  check(/Mudou também/.test(msgB), 'B. a barra diz onde mais mudou', msgB);

  // C. trocar a expressão de uma fala = 1 ação (o retrato da vaga selecionado no palco)
  await clickObject(page, 'layout:fala/4');
  await page.getByTestId('format-pose').waitFor();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="format-pose"]')?.getAttribute('data-pose-mode') === 'portrait',
    null,
    {
      timeout: 10_000,
    },
  );
  const hC = await past(page);
  const c = await task(page, async () => {
    await page.locator('[data-testid="format-pose"] [data-pose="surpresa"]').click();
    await page.waitForFunction(
      (slide) =>
        (
          window as unknown as {
            __vnboboEditor: {
              store: { getState(): { doc: { slides: Record<string, { line?: { expression?: string } }> } } };
            };
          }
        ).__vnboboEditor.store.getState().doc.slides[slide]?.line?.expression === 'surpresa',
      L,
      { timeout: 10_000 },
    );
  });
  await page.waitForTimeout(300);
  const portrait = await stageImage(page, 'layout:fala/4');
  report['C'] = { actions: c.actions, entries: (await past(page)) - hC, portrait };
  check(
    c.actions === GOALS.expressionActions &&
      (await past(page)) - hC === 1 &&
      !!portrait?.includes(w.ana['surpresa'] as string),
    `C. trocar a expressão de uma fala = ${c.actions} ação (meta ${GOALS.expressionActions}), 1 entrada, o retrato novo no palco`,
    { portrait },
  );
  await page.screenshot({ path: join(OUT, 'C-expressao.png') });

  // C2/C3. A Carla de A (3 arcos × 4 expressões importadas, SEM ícone): sem expressão, a vaga de retrato SOME do
  // palco — a troca não pode depender dela. Preparação (não conta): duas falas do Beto passam para a Carla pelo
  // Falante… (o lado padrão dela é o direito: a vaga é a layout:fala/5).
  const carlaId = a.result;
  const [k1, k2] = [w.lines[115] as string, w.lines[116] as string];
  const thumb = (id: string) => page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await selectSlide(page, k1); // atalho de teste: a faixa rola até a fala
  await thumb(k1).click();
  await thumb(k2).click({ modifiers: ['Shift'] });
  await thumb(k2).click({ button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="character.assign"]').click();
  await page.getByTestId('assign-speaker').locator(`[data-assign="${carlaId}"]`).click();
  await page.getByTestId('assign-speaker').waitFor({ state: 'detached' });
  const carlaSprites = (((await projectJson(page))['characters'] as Character[]).find((x) => x.id === carlaId)
    ?.sprites ?? {}) as Record<string, string>;
  const lineOf = (slide: string) => slideJson(page, slide).then((r) => (r['line'] ?? {}) as Record<string, unknown>);
  const portraitShown = (id: string): Promise<boolean> =>
    page.evaluate((oid) => {
      const el = document.querySelector<HTMLElement>(
        `[data-testid="slide-canvas"] .nv-slide .nv-o[data-nv-id="${oid}"]`,
      );
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return getComputedStyle(el).visibility !== 'hidden' && r.width > 0 && r.height > 0;
    }, id);
  // C2. Formatar ABERTO (desde B), ir à fala pela miniatura (navegar não é trocar) → a Expressão da fala está em
  // cima do Formatar, sem nada selecionado → UM clique numa imagem de QUALQUER arco
  await thumb(k1).click();
  await waitStage(page, k1);
  const exprSec = page.getByTestId('format-pose');
  await exprSec.waitFor();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="format-pose"]')?.getAttribute('data-pose-mode') === 'portrait',
    null,
    { timeout: 10_000 },
  );
  const hiddenBefore = !(await portraitShown('layout:fala/5'));
  const offered = await exprSec.locator('[data-pose]').count();
  const hC2 = await past(page);
  const c2 = await task(page, async () => {
    await exprSec.locator('[data-pose="ato2/bravo"]').click();
    await page.waitForFunction(
      (slide) =>
        (
          window as unknown as {
            __vnboboEditor: {
              store: { getState(): { doc: { slides: Record<string, { line?: { expression?: string } }> } } };
            };
          }
        ).__vnboboEditor.store.getState().doc.slides[slide]?.line?.expression === 'ato2/bravo',
      k1,
      { timeout: 10_000 },
    );
  });
  await page.waitForTimeout(300);
  const c2Img = await stageAsset(page, 'layout:fala/5');
  const c2Entries = (await past(page)) - hC2;
  await page.screenshot({ path: join(OUT, 'C2-expressao-sem-icone.png') });
  report['C2'] = {
    formatOpen: true,
    selection: 'nenhuma (o slide da fala)',
    portraitHiddenBefore: hiddenBefore,
    offered,
    actions: c2.actions,
    keys: c2.keys,
    entries: c2Entries,
    portrait: c2Img,
  };
  check(
    hiddenBefore &&
      offered === 12 &&
      c2.actions === GOALS.expressionActions &&
      c2Entries === 1 &&
      c2Img === carlaSprites['ato2/bravo'],
    `C2. 3 × 4 sem ícone (retrato fora do palco), Formatar aberto, nada selecionado: trocar a expressão = ${c2.actions} ação (meta ${GOALS.expressionActions}), 1 entrada, as 12 imagens à vista, o retrato aparece`,
    report['C2'],
  );
  // C3. Formatar FECHADO: botão direito na miniatura › Expressão da fala… › a imagem (a janela fecha sozinha)
  await page.locator('[data-testid="task-pane-format"] [aria-label="Fechar painel"]').click();
  await page.getByTestId('task-pane-format').waitFor({ state: 'detached' });
  const hC3 = await past(page);
  const c3 = await task(page, async () => {
    await thumb(k2).click({ button: 'right' });
    await page.locator('[data-testid="context-menu-thumbnails"] [data-command="character.expression"]').click();
    await page.getByTestId('line-expression').locator('[data-pose="ato3/feliz"]').click();
    await page.getByTestId('line-expression').waitFor({ state: 'detached' });
  });
  const c3Line = await lineOf(k2);
  await selectSlide(page, k2);
  await page.waitForTimeout(300);
  const c3Img = await stageAsset(page, 'layout:fala/5');
  const c3Entries = (await past(page)) - hC3;
  report['C3'] = {
    formatOpen: false,
    actions: c3.actions,
    keys: c3.keys,
    entries: c3Entries,
    expression: c3Line['expression'],
    portrait: c3Img,
  };
  check(
    c3Line['expression'] === 'ato3/feliz' && c3Entries === 1 && c3Img === carlaSprites['ato3/feliz'],
    `C3. Formatar fechado: botão direito na miniatura › Expressão da fala… › imagem = ${c3.actions} ações, 1 entrada, o retrato novo no palco`,
    report['C3'],
  );

  // D. Falante… de 10 falas selecionadas (Shift+clique nas miniaturas)
  const ten = w.lines.slice(10, 20);
  const rawBefore = await Promise.all(ten.map((s) => slideJson(page, s)));
  await selectSlide(page, ten[0] as string); // atalho de teste: a faixa rola até a fala
  await page.locator(`[data-testid="thumbnails"] [data-slide="${ten[0]}"]`).first().click();
  const last = page.locator(`[data-testid="thumbnails"] [data-slide="${ten[9]}"]`).first();
  await scrollThumbsTo(page, ten[9] as string);
  await last.scrollIntoViewIfNeeded();
  await last.click({ modifiers: ['Shift'] });
  const sel = await st<string[]>(page, '(s) => [...s.selection.slides]');
  const hD = await past(page);
  const d = await task(page, async () => {
    await last.click({ button: 'right' });
    await page.locator('[data-testid="context-menu-thumbnails"] [data-command="character.assign"]').click();
    await page.getByTestId('assign-speaker').locator('[data-assign="beto"]').click();
    await page.getByTestId('assign-speaker').waitFor({ state: 'detached' });
  });
  const rawAfter = await Promise.all(ten.map((s) => slideJson(page, s)));
  const onlySpeaker = rawAfter.every((r, i) => {
    const b0 = rawBefore[i] as Record<string, unknown>;
    const { line: l1, ...rest1 } = r as Record<string, unknown> & { line: Record<string, unknown> };
    const { line: l0, ...rest0 } = b0 as Record<string, unknown> & { line: Record<string, unknown> };
    const { speaker: s1, ...lr1 } = l1;
    const { speaker: s0, ...lr0 } = l0;
    void s0;
    return (
      s1 === 'beto' && JSON.stringify(rest1) === JSON.stringify(rest0) && JSON.stringify(lr1) === JSON.stringify(lr0)
    );
  });
  await selectSlide(page, ten[0] as string);
  await page.waitForTimeout(300);
  const label = await stageText(page, 'layout:fala/3');
  await page.screenshot({ path: join(OUT, 'D-falante.png') });
  report['D'] = { selected: sel.length, actions: d.actions, entries: (await past(page)) - hD, onlySpeaker, label };
  check(
    sel.length === 10 && (await past(page)) - hD === GOALS.speakerEntries && onlySpeaker,
    `D. falante de 10 falas selecionadas = ${(await past(page)) - hD} entrada (${d.actions} ações), só line.speaker mudou (0 objetos)`,
    { sel: sel.length },
  );
  check(label.includes('Beto'), 'D. o palco mostra o nome do Beto sozinho (resolvedor)', label);

  // E. renomear a Ana (100 falas) = 1 entrada, 0 slides regravados
  await page.keyboard.press('Control+b');
  check(await waitSaved(page), 'E. Ctrl+B grava antes de renomear');
  const section = join(w.dir, 'chapters', 'c', 'main.json');
  const sectionBefore = readFileSync(section);
  const mtimeBefore = statSync(section).mtimeMs;
  const projBefore = readFileSync(join(w.dir, 'project.json'), 'utf8');
  await openCharactersWindow(page);
  await page.getByTestId('character-pick-ana').click();
  const hE = await past(page);
  const e = await task(page, async () => {
    const nameField = page.getByTestId('character-name-ana');
    await nameField.press('Control+a');
    await page.keyboard.type('Ana Maria');
    await page.keyboard.press('Enter');
  });
  const entriesE = (await past(page)) - hE;
  await closeCharactersWindow(page);
  await page.keyboard.press('Control+b');
  check(await waitSaved(page), 'E. Ctrl+B grava o nome novo');
  const sectionAfter = readFileSync(section);
  const projAfter = readFileSync(join(w.dir, 'project.json'), 'utf8');
  const anaLines = (JSON.parse(sectionAfter.toString('utf8')) as SectionFile).slides.filter(
    (s) => s.line?.speaker === 'ana',
  ).length;
  await selectSlide(page, w.lines[50] as string);
  await page.waitForTimeout(300);
  const label2 = await stageText(page, 'layout:fala/3');
  report['E'] = {
    anaLines,
    actions: e.actions,
    entries: entriesE,
    sectionSame: sectionBefore.equals(sectionAfter),
    sectionMtimeSame: statSync(section).mtimeMs === mtimeBefore,
    projectChanged: projBefore !== projAfter && projAfter.includes('"Ana Maria"'),
    label: label2,
  };
  check(
    anaLines >= 100 && entriesE === 1 && sectionBefore.equals(sectionAfter) && projBefore !== projAfter,
    `E. renomear um personagem com ${anaLines} falas = ${entriesE} entrada, 0 slides regravados (seção byte a byte igual), só o project.json`,
    report['E'],
  );
  check(label2.includes('Ana Maria'), 'E. o palco mostra o nome novo nas falas dela (resolvedor)', label2);

  // disco válido e íntegro
  const proj = JSON.parse(projAfter) as Project;
  const sec = JSON.parse(sectionAfter.toString('utf8')) as SectionFile;
  const vp = validateProject(proj);
  const vs = validateSectionFile(sec, { f5: 'accept' });
  const integ = checkProjectIntegrity(proj, [sec]).filter((i) => i.severity === 'error');
  check(vp.ok && vs.ok && integ.length === 0, 'disco: formato (f5: accept) e integridade sem erro', {
    p: vp.ok ? [] : vp.errors.slice(0, 3),
    s: vs.ok ? [] : vs.errors.slice(0, 3),
    integ: integ.slice(0, 3),
  });

  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  report['problems'] = bad;
  check(bad.length === 0, 'H. 0 erro de console/HTTP (projeto sintético)', bad);
  report['actions'] = await actionCount(page);
  await ctx.close();
}

/** F. alvos de toque: Edge com toque (`pointer: coarse`), os controles da janela e da Pose. */
async function runTouch(browser: Browser, base: string, id: string, w: Written): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await openProject(page, base, id);
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  /**
   * Menor lado (px) de cada controle de `sel` (o campo de texto do Fluent = a moldura dele, `.fui-Input`/
   * `.fui-Dropdown`). `-1` = nenhum na tela (o roteiro falha: a medida tem de existir).
   */
  const measure = async (sels: Record<string, string>): Promise<Record<string, number>> => {
    // a janela do Fluent ABRE em escala (0,85 → 1): medir só com as animações paradas
    await page
      .waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, {
        timeout: 3_000,
      })
      .catch(() => undefined);
    return page.evaluate((map) => {
      const out: Record<string, number> = {};
      for (const [name, sel] of Object.entries(map)) {
        const els = [...document.querySelectorAll<HTMLElement>(sel)].map(
          (e) => (e.closest('.fui-Input, .fui-Dropdown') as HTMLElement | null) ?? e,
        );
        out[name] = els.length
          ? Math.min(...els.map((e) => Math.min(e.getBoundingClientRect().height, e.getBoundingClientRect().width)))
          : -1;
      }
      return out;
    }, sels);
  };
  await openCharactersWindow(page);
  await page.getByTestId('character-pick-ana').tap();
  const sizes = await measure({
    lista: '[data-testid^="character-pick-"]',
    subirDescer: '[aria-label^="Subir "], [aria-label^="Descer "]',
    nome: '[data-testid="character-name-ana"]',
    cor: '[data-testid="character-color-ana"]',
    lado: '[data-testid="character-side-ana"] .fui-Radio',
    celulas: '[data-testid^="character-images-"] [data-cell]',
    renomearTirar: '[data-testid^="character-images-"] [data-rename], [data-testid^="character-images-"] [data-remove]',
    novaExpressaoArco: '[aria-label="Nova expressão"], [aria-label="Novo arco"]',
    adicionarLinhaColuna: '[data-testid="character-add-expression"], [data-testid="character-add-arc"]',
    importar: '[data-testid="character-import"]',
    atualizar: '[data-testid="character-refresh-ana"]',
    excluir: '[data-testid="character-delete-ana"]',
    fechar: '[data-testid="characters-close"]',
    novo: '[data-testid="character-add"]',
    criarDaFala: '[data-testid="character-from-line"]',
  });
  await page.screenshot({ path: join(OUT, 'F-toque-janela.png') });
  // Excluir com falas: quem fala no lugar (lista), passar, narração, cancelar
  await page.getByTestId('character-delete-ana').tap();
  await page.getByTestId('character-delete-ask').waitFor();
  Object.assign(
    sizes,
    await measure({
      quemFalaNoLugar: '[data-testid="character-delete-to"]',
      excluirBotoes: '[data-testid="character-delete-ask"] button',
    }),
  );
  await page.getByTestId('character-delete-ask').getByRole('button', { name: 'Cancelar' }).tap();
  // Usar imagem do projeto (filtro, imagens, cancelar)
  await page.locator('[data-testid="character-images-ana"] [data-cell="ep1/bravo"]').tap();
  await page.locator('[data-menu="project"]').tap();
  await page.getByTestId('project-image-picker').waitFor();
  Object.assign(
    sizes,
    await measure({
      filtroImagens: '[data-testid="project-image-picker"] [aria-label="Filtrar imagens"]',
      imagensDoProjeto: '[data-testid="project-image-picker"] [data-project-image]',
      cancelarImagem: '[data-testid="project-image-picker"] .fui-DialogActions button',
    }),
  );
  await page.getByTestId('project-image-picker').getByRole('button', { name: 'Cancelar' }).tap();
  await page.getByTestId('project-image-picker').waitFor({ state: 'detached' });
  await page.getByTestId('characters-close').tap();
  // Falante… e Expressão da fala… (menu da miniatura)
  const L = w.lines[2] as string;
  await selectSlide(page, L);
  const th = page.locator(`[data-testid="thumbnails"] [data-slide="${L}"]`).first();
  await th.click({ button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="character.assign"]').click();
  await page.getByTestId('assign-speaker').waitFor();
  Object.assign(sizes, await measure({ falante: '[data-assign]', falanteCancelar: '[data-testid="assign-cancel"]' }));
  await page.getByTestId('assign-cancel').tap();
  await page.getByTestId('assign-speaker').waitFor({ state: 'detached' });
  await th.click({ button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="character.expression"]').click();
  await page.getByTestId('line-expression').waitFor();
  Object.assign(
    sizes,
    await measure({
      expressaoImagens: '[data-testid="line-expression"] [data-pose]',
      expressaoCancelar: '[data-testid="line-expression-cancel"]',
    }),
  );
  await page.getByTestId('line-expression-cancel').tap();
  await page.getByTestId('line-expression').waitFor({ state: 'detached' });
  // Formatar › Pose do sprite
  await selectSlide(page, L, ['c.s1/2']);
  await st(page, '(s) => s.setView({ taskPane: "format" })');
  await page.getByTestId('format-pose').waitFor();
  Object.assign(
    sizes,
    await measure({ pose: '[data-testid="format-pose"] [data-pose]', poseMenu: '[data-testid="pose-menu"]' }),
  );
  const small = Object.entries(sizes).filter(([, v]) => v < 44);
  report['F'] = { coarse, sizes, small };
  check(
    coarse && small.length === 0,
    `F. toque: ${Object.keys(sizes).length} tipos de controle das janelas e da Pose com ≥ 44 px`,
    {
      coarse,
      small,
    },
  );
  await ctx.close();
}

/** G. cópia do Salve: 3 personagens a partir das falas, 0 arquivo importado. */
async function runSalve(browser: Browser, base: string, copyDir: string, id: string): Promise<void> {
  const project = JSON.parse(readFileSync(join(copyDir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(copyDir, s.file), 'utf8')) as SectionFile),
  );
  const doc = createDoc(project, files);
  // os 3 falantes que mais falam (DESCOBERTOS) e uma fala de cada
  const byName = new Map<string, string[]>();
  for (const s of Object.keys(doc.slides)) {
    const p = proposeCharacter(doc, s);
    if (p.name && p.icon && p.color && !/^\?+$/.test(p.name)) byName.set(p.name, [...(byName.get(p.name) ?? []), s]);
  }
  const top = [...byName.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await openProject(page, base, id);
  const assets0 = Object.keys((await projectJson(page))['assets'] as object).length;
  const t = await task(page, async () => {
    for (const [, slides] of top) {
      await selectSlide(page, slides[0] as string); // atalho de teste: ir à fala
      await openCharactersWindow(page);
      await page.getByTestId('character-from-line').click();
      await page.waitForTimeout(150);
      await closeCharactersWindow(page);
    }
  });
  const chars = (await projectJson(page))['characters'] as Character[];
  const assets1 = (await projectJson(page))['assets'] as Record<string, AssetEntry>;
  await openCharactersWindow(page);
  await page.screenshot({ path: join(OUT, 'G-salve-personagens.png') });
  await closeCharactersWindow(page);
  report['G'] = {
    speakersFound: byName.size,
    created: chars.length,
    actions: t.actions,
    ms: t.ms,
    iconsDistinct: new Set(chars.map((c) => c.icon)).size,
    assetsBefore: assets0,
    assetsAfter: Object.keys(assets1).length,
    // cores DISTINTAS (no Salve o contorno da caixa é o mesmo ciano para todos: a cor que sai é a do jogo)
    colorsDistinct: new Set(chars.map((c) => c.color ?? null)).size,
    colors: chars.map((c) => c.color ?? null),
  };
  check(
    chars.length === 3 &&
      chars.every((c) => c.icon && assets1[c.icon]?.kind === 'image' && c.color) &&
      Object.keys(assets1).length === assets0,
    `G. Salve (cópia): 3 personagens a partir das falas selecionadas com as imagens do projeto, 0 arquivo importado (${t.actions} ações)`,
    report['G'],
  );
  check(
    chars.map((c) => c.name).join('|') === top.map(([n]) => n).join('|'),
    'G. os nomes = os das etiquetas das falas',
  );
  await page.keyboard.press('Control+b');
  check(await waitSaved(page), 'G. Ctrl+B grava a cópia');
  const proj = JSON.parse(readFileSync(join(copyDir, 'project.json'), 'utf8')) as Project;
  check(
    proj.characters.length === 3 && Object.keys(proj.assets).length === assets0,
    'G. no disco: 3 personagens, o manifesto igual',
  );
  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  check(bad.length === 0, 'H. 0 erro de console/HTTP (cópia do Salve)', bad);
  await ctx.close();
}

// ---------------------------------------------------------------------------

mkdirSync(OUT, { recursive: true });
const loadBefore = await machineLoad();
const salve = existsSync(join(REPO_ROOT, 'local', 'projects', 'salve', 'project.json'))
  ? copyLocalProject('salve')
  : null;
const root = salve ? join(salve.dir, '..') : mkdtempSync(join(tmpdir(), 'vnbobo-v04-'));
const synthId = 'v04-personagens';
const written = writeProject(root, synthId);
const touchId = 'v04-toque';
const touch = writeProject(root, touchId);
const server = await startEditor({
  build: true,
  server: salve ? salve.server : { roots: { local: root } },
});
report['buildMs'] = Math.round(server.buildMs ?? 0);
const internal = scanBuild(server.outDir as string);
check(internal.length === 0, 'H. nada de texto interno no JS do build', internal);
let browser: Browser | null = null;
try {
  browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
  await runSynthetic(browser, server.base, root, written, synthId);
  await runTouch(browser, server.base, touchId, touch);
  if (salve) await runSalve(browser, server.base, salve.dir, 'salve');
  else report['G'] = 'pulado: sem local/projects/salve';
} catch (e) {
  check(false, 'cenário terminou sem exceção', e instanceof Error ? `${e.message}\n${e.stack}` : String(e));
} finally {
  await browser?.close();
  await server.close();
  report['load'] = [loadBefore, await machineLoad()];
  report['problems'] = problems;
  report['ok'] = problems.length === 0;
  writeFileSync(join(OUT, 'V04.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (salve) salve.cleanup();
  else rmSync(root, { recursive: true, force: true });
  console.log(problems.length ? `\nV04: ${problems.length} problema(s).` : '\nV04: tudo verde.');
  console.log(`saída: ${join(OUT, 'V04.json')}`);
  process.exitCode = problems.length ? 1 : 0;
}
