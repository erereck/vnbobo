/**
 * Cenário da V03 — PAINEL DE FALA da F5 (docs/PLANO_F5.md V03) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), com teclado e mouse de verdade e o contador de AÇÕES do E14 (`E14-lib.ts`: tecla de comando —
 * Enter, Ctrl+… — ou clique; o texto digitado é conteúdo):
 *
 * A. **Novo projeto** › "Novela visual" — agora na camada de VN (layout "Caixa padrão", falas vinculadas).
 * B. **1ª fala** (miniatura, aba Fala, clique no texto, Ctrl+T, digitar) → `line.runs` da fala.
 * C. **Critério (b)**: 20 falas de 2 personagens — ≤ 1 ação por fala do MESMO falante e ≤ 2 na TROCA —, GRAVANDO
 *    `line` em slides VINCULADOS (irmãs da mesma base, 0 objetos copiados, ≤ 600 bytes no JSON canônico); Enter e
 *    Ctrl+1/2 medidos dentro da página (`measureInPage`).
 * D. **Ctrl+B** → o DISCO: formato (com `f5: accept`), integridade e `@vnbobo/verify` sem erro; as 20 falas lá.
 * J. **Ctrl+Enter DENTRO do texto em edição no palco** (duplo clique na vaga da fala): o digitado vai para
 *    `line.runs` e a Nova Fala nasce logo depois (a sessão de texto roteia a tecla ao registro — pedido E15 (3)).
 * C2. **Critério (c)** no navegador: digitar e, antes dos 500 ms, trocar de slide pela miniatura, abrir o Modo
 *    Roteiro (Jogo › Fala) e gravar (Ctrl+B) — nada se perde.
 * C3. Ctrl+Z e Ctrl+Y no campo e digitar em seguida: o texto entra DEPOIS do trecho refeito (o cursor acompanha).
 * F. **As falas jogam**: Shift+F5 na 1ª fala nova, toques passam pelas falas com o texto digitado.
 * K. **Critério (b) num BALÃO** (projeto SINTÉTICO: o modelo "Balão" da V05, sprites de Ana e Beto em PNGs gerados):
 *    20 falas contadas de novo — a âncora padrão (o sprite de quem fala) não custa ação.
 * E. **Critério (e)**: uma fala de 330 caracteres na PÍLULA (modelo da V05) → `line.fit` gravado e, desenhada pelo
 *    render do player com os 3 tamanhos de texto DO PLAYER — Normal 1, Grande 1,25 e Muito grande 1,5 (P02
 *    `player/src/vn.ts` `TEXT_SCALES`; o `textScale` da P01) —, 0 transbordo; e as falas novas da Nova Fala: 0 aviso
 *    de transbordo deixado.
 * L. **O ajuste refeito sem digitar** (correção final): num layout INLINE ("Nome: fala"), falas de vários tamanhos
 *    da Ana e Ctrl+3 = "Bartolomeu Augusto Ferreira" (o nome entra na vaga) → o ajuste medido de novo, na MESMA
 *    entrada, 0 falas transbordando (o gancho `overflowing` da própria V03).
 * M. NVL: 3 falas de 420 caracteres (a 2ª com Página nova); DESLIGAR a Página nova junta as páginas → as falas
 *    medidas de novo; transbordando só com o aviso ("não cabe… Página nova").
 * N. COLAR 30 falas numa cena NVL pelo Modo Roteiro → páginas novas onde a página encheria (o texto não encolhe), 0
 *    falas transbordando (ou o aviso), 1 entrada.
 * I. **A aba Fala na área baixa** (1366 × 768, 1280 × 650): os botões DENTRO da aba (a linha única da F5).
 * G. **Android emulado 800 × 360 com toque**: tocar no Beto troca o falante; em Nova Fala cria a fala.
 * H. 0 erros de console/HTTP (fora os arquivos OPCIONAIS da persistência); nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V03-speech.ts [--headed] [--runs 1]`. Saída: `local/.cache/editor/V03/`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import type { Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  emptyProject,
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
import { layoutModel } from '../templates/layouts.ts';
import {
  ANDROID,
  actionCount,
  checkDisk,
  clickThumb,
  flush,
  installCounter,
  machineLoad,
  p95,
  Report,
  st,
  waitSaved,
  type Json,
} from './E14-lib.ts';
import { launchEdge, measureInPage, outDirFor, scanBuild, startEditor, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const OUT = outDirFor('V03');
const report = new Report('V03-speech');
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

type Who = 'Ana' | 'Beto';
const SCRIPT: readonly Who[] = [
  'Ana',
  'Beto',
  'Beto',
  'Ana',
  'Ana',
  'Ana',
  'Beto',
  'Ana',
  'Beto',
  'Beto',
  'Ana',
  'Ana',
  'Beto',
  'Ana',
  'Beto',
  'Beto',
  'Beto',
  'Ana',
  'Beto',
  'Ana',
];
const lineText = (i: number, who: Who): string => `Fala ${i + 1} de ${who}: vamos ver se tudo funciona.`;
const FIRST_LINE = 'Oi, Beto! Vamos fazer um jogo na camada de VN?';
/** A fala longa do critério (e): 330 caracteres. */
const LONG_LINE = (
  'Eu sei que parece estranho, mas escuta com calma: ontem à noite eu voltei para casa pelo caminho da praça, ' +
  'e a lanterna da esquina estava piscando de um jeito diferente, como se alguém estivesse mandando um recado. ' +
  'Fiquei parada olhando por uns cinco minutos e, quando finalmente entendi, já era tarde demais para voltar atrás. ' +
  'E agora?'
).slice(0, 330);
/** Os tamanhos de texto DO PLAYER (P02, `packages/player/src/vn.ts` `TEXT_SCALES`: Normal, Grande, Muito grande). */
const TEXT_SCALES = [1, 1.25, 1.5] as const;
/** Nome comprido (o caso L: no inline o nome entra na vaga da fala). */
const LONG_NAME = 'Bartolomeu Augusto Ferreira';
const WORDS =
  'era uma vez um reino distante onde as estrelas caíam devagar e os rios cantavam baixinho para quem soubesse ouvir'.split(
    ' ',
  );
/** Texto SINTÉTICO de `n` caracteres. */
function long(n: number, seed = 0): string {
  let t = '';
  let i = seed;
  while (t.length < n) t += `${WORDS[i++ % WORDS.length]} `;
  return `${t.trim()}.`.slice(0, n);
}

/** Estado das falas pelo gancho do store: ordem, `line` de cada uma e o tamanho do JSON cru. */
async function lines(page: Page, ids: readonly string[]): Promise<Json[]> {
  return st<Json[]>(
    page,
    `(s, ids) => ids.map((id) => { const x = s.doc.slides[id]; return x ? JSON.parse(JSON.stringify({ id, inherits: x.inherits ?? null, line: x.line ?? null, objects: x.objects.length, bytes: new TextEncoder().encode(JSON.stringify(x)).length })) : null; })`,
    ids,
  );
}
const order = (page: Page): Promise<string[]> =>
  st(page, '(s) => s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides))');
const textOfLine = (l: Json | null): string =>
  ((l?.['line'] as { runs?: { text: string }[] } | null)?.runs ?? []).map((r) => r.text).join('');
const speakerOf = (l: Json | null): string | null =>
  ((l?.['line'] as { speaker?: string } | null)?.speaker as string | undefined) ?? null;

/** Foco no campo da fala (o ProseMirror) com o cursor no fim. */
async function focusField(page: Page): Promise<void> {
  await page.getByTestId('speech-text').click();
  await page.keyboard.press('Control+End');
}

/** As N falas ditas por `SCRIPT` a partir da fala ativa: ações contadas e as medidas da Nova Fala. */
async function twentyLines(page: Page, first: Who) {
  const perLine: { who: Who; swap: boolean; actions: number; keys: string[]; enter: number; speaker?: number }[] = [];
  let previous: Who = first;
  for (const [i, who] of SCRIPT.entries()) {
    const before = await actionCount(page);
    await flush(page);
    const enter = await measureInPage(page, 'Enter');
    let speaker: number | undefined;
    if (who !== previous) speaker = (await measureInPage(page, who === 'Ana' ? 'Control+1' : 'Control+2')).storeMs;
    await page.keyboard.type(lineText(i, who));
    const after = await actionCount(page);
    perLine.push({
      who,
      swap: who !== previous,
      actions: after.n - before.n,
      keys: after.log.slice(before.log.length),
      enter: enter.storeMs,
      ...(speaker !== undefined ? { speaker } : {}),
    });
    previous = who;
  }
  await flush(page);
  const same = perLine.filter((l) => !l.swap);
  const swaps = perLine.filter((l) => l.swap);
  return {
    perLine,
    same,
    swaps,
    summary: {
      actionsPerLine: perLine.map((l) => l.actions),
      maxSame: Math.max(...same.map((l) => l.actions)),
      maxSwap: Math.max(...swaps.map((l) => l.actions)),
      enterStoreP95: p95(perLine.map((l) => l.enter)),
      speakerStoreP95: p95(swaps.flatMap((l) => (l.speaker !== undefined ? [l.speaker] : []))),
    },
  };
}

// ---------------------------------------------------------------------------
// Projeto SINTÉTICO do balão e da pílula (modelos da V05, PNGs gerados — nada dos jogos)
// ---------------------------------------------------------------------------

function makePng(w: number, h: number, seed: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      raw[i] = (seed * 73) % 256;
      raw[i + 1] = (seed * 151) % 256;
      raw[i + 2] = (seed * 37 + 90) % 256;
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

const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

/** Grava `<root>/<id>/`: a cena do balão (b.s1 + 1 fala) e a da pílula (p.s1 + 1 fala). */
function writeSynthetic(root: string, id: string): { sprites: { ana: string; beto: string } } {
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const assets: Record<string, AssetEntry> = {};
  let seed = 3;
  const image = (name: string, w: number, h: number): string => {
    const png = makePng(w, h, seed++);
    const aid = createHash('sha256').update(png).digest('hex').slice(0, 16);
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
  const ana = image('ana.png', 120, 180);
  const beto = image('beto.png', 120, 180);
  const characters: Character[] = [
    { id: 'ana', name: 'Ana', color: '#D2486C', icon: ana, side: 'left' },
    { id: 'beto', name: 'Beto', color: '#2F6FDB', icon: beto, side: 'right' },
    { id: 'bart', name: LONG_NAME, color: '#3E8E41' },
  ];
  const models = ['balao', 'pilula', 'nome-fala', 'narracao'] as const;
  const [balao, pilula, inline, nvl] = models.map((m) => layoutModel(m)!.build(m));
  const fonts = [...new Set(models.flatMap((m) => layoutModel(m)!.fonts))];
  const sprite = (slide: string, n: number, who: string, asset: string, x: number): SceneObject => ({
    id: `${slide}/${n}`,
    name: who,
    kind: 'image',
    x,
    y: 120,
    w: 160,
    h: 240,
    image: { asset },
  });
  const base = (sid: string, layout: string, text: string): Slide => ({
    id: sid,
    name: 'Cena',
    hidden: false,
    kind: 'dialogue',
    background: { type: 'solid', color: '#3A5A40' },
    objects: [sprite(sid, 2, 'Ana', ana, 160), sprite(sid, 3, 'Beto', beto, 640)],
    advance: ADVANCE,
    bgm: null,
    layout,
    line: { speaker: 'ana', runs: [{ text }], anchor: `${sid}/2` },
  });
  const slides: Slide[] = [
    base('c.s1', 'balao', 'Começa a cena do balão.'),
    base('c.s2', 'pilula', 'Começa a cena da pílula.'),
    // (correção final) as cenas do "Nome: fala" (inline) e da narração (NVL): sem sprites, sem âncora
    { ...base('c.s3', 'nome-fala', ''), objects: [], line: { speaker: 'ana', runs: [{ text: 'Começa a cena.' }] } },
    {
      ...base('c.s4', 'narracao', ''),
      objects: [],
      line: { speaker: 'ana', runs: [{ text: 'Começa a narração.' }], clear: true },
    },
  ];
  const project: Project = {
    ...emptyProject(id, 'Balão e pílula (sintético da V03)', 'c', 'c.s1'),
    assets,
    fonts: { substitutions: Object.fromEntries(fonts.map((f) => [f, { family: f, metricCompatible: true }])) },
    characters,
    layouts: [balao!, pilula!, inline!, nvl!],
    chapters: [
      {
        id: 'c',
        title: 'Capítulo',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  // o projeto é válido ANTES de abrir (formato com a F5, integridade)
  const problems = [
    ...(validateProject(project).ok ? [] : ['project.json']),
    ...(validateSectionFile(file, { f5: 'accept' }).ok ? [] : ['main.json']),
    ...checkProjectIntegrity(project, [file])
      .filter((i) => i.severity === 'error')
      .map((i) => i.message),
  ];
  if (problems.length) throw new Error(`projeto sintético inválido: ${problems.join('; ')}`);
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(file));
  return { sprites: { ana: 'c.s1/2', beto: 'c.s1/3' } };
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

const projectsRoot = mkdtempSync(join(tmpdir(), 'vnbobo-v03-speech-'));
const editor = await startEditor({ build: true, server: { roots: { local: projectsRoot } } });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const leaks = scanBuild(editor.outDir ?? '');
report.check(leaks.length === 0, 'H: nada de texto interno no JS do build', leaks);
const browser = await launchEdge({ headed: HEADED });
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: editor.base });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());

  // A. Novo projeto: o "Novela visual" na camada de VN
  await page.goto(editor.base);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  await page.getByTestId('backstage-new').click();
  await page.getByTestId('template-novela-visual').click();
  await page.getByLabel('Nome do jogo').fill('Novela V03');
  await page.getByTestId('create-project').click();
  const opened = await waitOpened(page);
  const id = await st<string>(page, '(s) => s.doc.project.id');
  const layouts = await st<string[]>(page, '(s) => (s.doc.project.layouts ?? []).map((l) => l.name)');
  report.check(
    opened.ok && opened.errors.length === 0 && layouts.join() === 'Caixa padrão',
    `A: projeto "${id}" do modelo Novela visual na camada de VN (layouts: ${layouts.join(', ')})`,
  );

  // B. 1ª fala
  await installCounter(page);
  await clickThumb(page, 'cap1.s2');
  await page.getByRole('tab', { name: 'Fala' }).click();
  await page.getByTestId('speech-text').click();
  await page.keyboard.press('Control+t');
  await page.keyboard.type(FIRST_LINE);
  await flush(page);
  const [b] = await lines(page, ['cap1.s2']);
  report.check(textOfLine(b ?? null) === FIRST_LINE, `B: 1ª fala na line.runs da cap1.s2 ("${textOfLine(b ?? null)}")`);

  // C. 20 falas (critério b)
  const c = await twentyLines(page, 'Ana');
  report.set('C_lines', c.summary);
  report.check(
    c.same.every((l) => l.actions <= 1),
    `C: ${c.same.length} falas do MESMO falante com ≤ 1 ação (${c.same.map((l) => l.actions).join(' ')})`,
  );
  report.check(
    c.swaps.every((l) => l.actions <= 2),
    `C: ${c.swaps.length} TROCAS com ≤ 2 ações (${c.swaps.map((l) => l.actions).join(' ')})`,
  );
  const all = await order(page);
  const made = all.slice(all.indexOf('cap1.s2') + 1, all.indexOf('cap1.s2') + 1 + SCRIPT.length);
  const ls = await lines(page, made);
  const bad: string[] = [];
  ls.forEach((l, i) => {
    const who = SCRIPT[i] as Who;
    if (textOfLine(l) !== lineText(i, who)) bad.push(`${i + 1}: texto "${textOfLine(l)}"`);
    if (speakerOf(l) !== who.toLowerCase()) bad.push(`${i + 1}: falante ${speakerOf(l)}`);
    if ((l?.['inherits'] as { from?: string } | null)?.from !== 'cap1.s2') bad.push(`${i + 1}: base`);
    if (l?.['objects'] !== 0) bad.push(`${i + 1}: objetos copiados`);
    if ((l?.['bytes'] as number) > 600) bad.push(`${i + 1}: ${String(l?.['bytes'])} bytes`);
  });
  report.set('C_doc', { made: made.length, bad, bytes: ls.map((l) => l?.['bytes']) });
  report.check(
    made.length === SCRIPT.length && bad.length === 0,
    `C: as 20 falas são VINCULADAS (irmãs da cap1.s2), com line, 0 objetos, ≤ 600 bytes (${bad.join('; ') || 'ok'})`,
  );
  await page.screenshot({ path: join(OUT, 'C-20-falas.png') });

  // D. Ctrl+B → disco
  await page.keyboard.press('Control+b');
  report.check(await waitSaved(page), 'D: Ctrl+B gravou (documento limpo)');
  const disk = checkDisk(join(projectsRoot, id));
  report.check(
    disk.errors.length === 0 && !disk.blocking,
    `D: no disco, formato (f5: accept)/integridade/verificador sem erro`,
    disk.errors,
  );
  const onDisk = new Map(disk.sections.flatMap((s) => s.slides).map((s) => [s.id, s] as const));
  report.check(
    made.every(
      (sid, i) => (onDisk.get(sid)?.line?.runs ?? []).map((r) => r.text).join('') === lineText(i, SCRIPT[i] as Who),
    ),
    'D: as 20 falas no disco com o texto em line.runs',
  );

  // J. Ctrl+Enter DENTRO do texto em edição no palco (vaga da fala do layout)
  const last = made.at(-1) as string;
  await clickThumb(page, last);
  const slot = await page
    .locator('[data-testid="slide-canvas"] .nv-o[data-nv-id="layout:fala/2"]')
    .first()
    .boundingBox();
  const j: Record<string, unknown> = {};
  if (slot) {
    await page.mouse.dblclick(slot.x + slot.width / 2, slot.y + slot.height / 2);
    const t0 = Date.now();
    while ((await st<string | null>(page, '(s) => s.view.editingText')) === null && Date.now() - t0 < 5_000)
      await page.waitForTimeout(50);
    j['editing'] = await st(page, '(s) => s.view.editingText');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' (no palco)');
    const n0 = (await order(page)).length;
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(500);
    const after = await order(page);
    const sel = await st<string>(page, '(s) => s.selection.slide');
    const [typed, fresh] = await lines(page, [last, sel]);
    j['typed'] = textOfLine(typed ?? null);
    j['slides'] = [n0, after.length];
    j['next'] = after.indexOf(sel) === after.indexOf(last) + 1;
    j['freshEmpty'] = textOfLine(fresh ?? null) === '';
    j['cursorInPane'] = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="speech-text"]') !== null,
    );
    report.check(
      j['editing'] === 'layout:fala/2' &&
        j['typed'] === `${lineText(SCRIPT.length - 1, SCRIPT.at(-1) as Who)} (no palco)` &&
        after.length === n0 + 1 &&
        j['next'] === true &&
        j['freshEmpty'] === true,
      `J: Ctrl+Enter dentro do texto em edição no palco grava em line.runs e cria a fala logo depois (${JSON.stringify(j)})`,
    );
  } else report.check(false, 'J: a vaga da fala no palco');

  // C2. critério (c) no navegador: nada se perde trocando de slide, abrindo o Modo Roteiro e gravando
  {
    const target = made[3] as string;
    await clickThumb(page, target);
    await focusField(page);
    await page.keyboard.type(' [antes de trocar]');
    await clickThumb(page, made[4] as string); // < 500 ms
    const [x1] = await lines(page, [target]);
    await focusField(page);
    await page.keyboard.type(' [antes do roteiro]');
    await page.getByRole('tab', { name: 'Jogo' }).click();
    await page.locator('[data-command="speech.script"]:visible').first().click();
    await page.getByTestId('script-view').waitFor();
    const [x2] = await lines(page, [made[4] as string]);
    await page.getByTestId('script-close').click();
    await page.getByTestId('script-view').waitFor({ state: 'detached' });
    await focusField(page);
    await page.keyboard.type(' [antes de gravar]');
    await page.keyboard.press('Control+b');
    const saved = await waitSaved(page);
    const disk2 = checkDisk(join(projectsRoot, id));
    const d2 = new Map(disk2.sections.flatMap((s) => s.slides).map((s) => [s.id, s] as const));
    const t = (sid: string): string => (d2.get(sid)?.line?.runs ?? []).map((r) => r.text).join('');
    report.check(
      textOfLine(x1 ?? null).endsWith(' [antes de trocar]') &&
        textOfLine(x2 ?? null).endsWith(' [antes do roteiro]') &&
        saved &&
        t(made[4] as string).endsWith(' [antes do roteiro] [antes de gravar]'),
      'C2: nada se perde — trocar de slide, abrir o Modo Roteiro e gravar com digitação pendente',
      {
        trocar: textOfLine(x1 ?? null).slice(-30),
        roteiro: textOfLine(x2 ?? null).slice(-30),
        saved,
        disco: t(made[4] as string).slice(-50),
      },
    );
  }

  // C3 (correção final). Ctrl+Z / Ctrl+Y no campo e digitar em seguida: o texto novo entra DEPOIS do refeito
  {
    const target = made[5] as string;
    await clickThumb(page, target);
    await focusField(page);
    await page.keyboard.type(' AAA');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+y');
    await page.waitForTimeout(200);
    await page.keyboard.type(' BBB');
    await page.keyboard.press('Control+b');
    const saved = await waitSaved(page);
    const disk3 = checkDisk(join(projectsRoot, id));
    const got = (disk3.sections.flatMap((s) => s.slides).find((s) => s.id === target)?.line?.runs ?? [])
      .map((r) => r.text)
      .join('');
    report.check(
      saved && got.endsWith(' AAA BBB'),
      `C3: Ctrl+Z, Ctrl+Y e digitar: o cursor fica no fim do trecho refeito ("…${got.slice(-24)}")`,
    );
  }

  // F. as falas jogam (Shift+F5 na 1ª fala nova; toques)
  {
    await clickThumb(page, made[0] as string);
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Shift+F5');
    await page.waitForSelector('[data-testid="preview"]', { timeout: 30_000 });
    const at = (): Promise<string | null> => st(page, '(s) => s.view.ext.preview?.at ?? null');
    const played: { slide: string; shown: boolean }[] = [];
    for (let k = 0; k < 3; k++) {
      const target = made[k] as string;
      const t0 = Date.now();
      while ((await at()) !== target && Date.now() - t0 < 15_000) await page.waitForTimeout(100);
      await page.waitForTimeout(400);
      const shown = ((await page.locator('[data-testid="preview-stage"]').textContent()) ?? '').replace(/\s+/g, ' ');
      played.push({ slide: target, shown: shown.includes(lineText(k, SCRIPT[k] as Who).slice(0, 20)) });
      const box = await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox();
      if (box && k < 2) {
        let taps = 0;
        while ((await at()) !== made[k + 1] && taps < 4) {
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
          taps++;
          await page.waitForTimeout(500);
        }
      }
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
    report.set('F_preview', played);
    report.check(
      played.every((p) => p.shown),
      'F: Shift+F5 + toques passam pelas falas com o texto da line',
    );
  }

  // I. a aba Fala na área baixa (a linha única): os botões dentro da aba
  {
    const geometry: Record<string, unknown>[] = [];
    await clickThumb(page, made[0] as string);
    await page.getByRole('tab', { name: 'Fala' }).click();
    for (const [w, h] of [
      [1366, 768],
      [1280, 650],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(400);
      const g = await page.evaluate(() => {
        const pane = document.querySelector('[data-testid="speech-pane"]');
        const pb = pane?.getBoundingClientRect();
        const ids = ['speech-new-line', 'speech-more', 'speech-characters', 'speech-text'];
        const out: string[] = [];
        for (const id of ids) {
          const el = document.querySelector(`[data-testid="speech-pane"] [data-testid="${id}"]`);
          const r = el?.getBoundingClientRect();
          if (
            !pb ||
            !r ||
            r.top < pb.top - 1 ||
            r.bottom > pb.bottom + 1 ||
            r.left < pb.left - 1 ||
            r.right > pb.right + 1
          )
            out.push(id);
        }
        return {
          compact: pane?.getAttribute('data-compact') === '1',
          paneH: Math.round(pb?.height ?? 0),
          outside: out,
        };
      });
      geometry.push({ w, h, ...g });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    report.set('I_geometry', geometry);
    report.check(
      geometry.every((g) => (g['outside'] as string[]).length === 0),
      `I: a aba Fala da F5 na área baixa com todos os botões DENTRO (${JSON.stringify(geometry)})`,
    );
  }

  // K + E. projeto sintético: balão (âncora padrão) e pílula (fala longa)
  writeSynthetic(projectsRoot, 'balao-pilula');
  await page.goto(`${editor.base}?project=local/balao-pilula`);
  const openedK = await waitOpened(page);
  report.check(
    openedK.ok && openedK.errors.length === 0,
    'K: o projeto sintético do balão e da pílula abre',
    openedK.errors,
  );
  await installCounter(page);
  await clickThumb(page, 'c.s1');
  await page.getByRole('tab', { name: 'Fala' }).click();
  await focusField(page);
  const k = await twentyLines(page, 'Ana');
  report.set('K_balloon', k.summary);
  const allK = await order(page);
  const madeK = allK.slice(allK.indexOf('c.s1') + 1, allK.indexOf('c.s1') + 1 + SCRIPT.length);
  const lk = await lines(page, madeK);
  const anchors = lk.map((l) => (l?.['line'] as { anchor?: string } | null)?.anchor ?? null);
  const wrongAnchor = SCRIPT.flatMap((who, i) => (anchors[i] !== (who === 'Ana' ? 'c.s1/2' : 'c.s1/3') ? [i + 1] : []));
  report.check(
    k.same.every((l) => l.actions <= 1) && k.swaps.every((l) => l.actions <= 2),
    `K: BALÃO — 20 falas com ≤ 1 ação (mesmo falante: ${k.same.map((l) => l.actions).join(' ')}) e ≤ 2 na troca (${k.swaps.map((l) => l.actions).join(' ')})`,
  );
  report.check(
    wrongAnchor.length === 0,
    `K: o balão de cada fala aponta para o sprite de quem fala, sozinho (erradas: ${wrongAnchor.join(', ') || 'nenhuma'})`,
  );

  // E. a fala de 330 caracteres na pílula
  await clickThumb(page, 'c.s2');
  await focusField(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type(LONG_LINE);
  await flush(page);
  const longId = await st<string>(page, '(s) => s.selection.slide');
  const [longLine] = await lines(page, [longId]);
  const fit = (longLine?.['line'] as { fit?: { fontScale: number } } | null)?.fit ?? null;
  const ov = await page.evaluate(
    ([sid, scales]) =>
      (
        window as unknown as {
          __vnboboEditor: { speech: { overflow(s: string, sc: readonly number[]): unknown[] } };
        }
      ).__vnboboEditor.speech.overflow(sid as string, scales as readonly number[]),
    [longId, TEXT_SCALES] as const,
  );
  report.set('E_long', { chars: LONG_LINE.length, fit, overflow: ov });
  report.check(
    textOfLine(longLine ?? null) === LONG_LINE && !!fit && fit.fontScale < 1,
    `E: a fala de ${LONG_LINE.length} caracteres na pílula gravou line.fit (${JSON.stringify(fit)})`,
  );
  report.check(
    (ov as { overflow: boolean }[]).length === TEXT_SCALES.length &&
      (ov as ({ overflow: boolean } | null)[]).every((o) => o !== null && !o.overflow),
    `E: sem transbordo nos 3 tamanhos de texto do player (${(ov as ({ textScale: number; content: number; box: number } | null)[]).map((o) => (o ? `${o.textScale}: ${o.content}/${o.box}` : 'sem medida')).join(' · ')})`,
  );
  const newLines = [...madeK, longId];
  const overflowing = await page.evaluate(
    (ids) =>
      (
        window as unknown as { __vnboboEditor: { speech: { overflowing(s: readonly string[]): string[] } } }
      ).__vnboboEditor.speech.overflowing(ids),
    newLines,
  );
  report.check(
    overflowing.length === 0,
    `E: 0 aviso de transbordo deixado pela Nova Fala (${newLines.length} falas novas)`,
  );
  await page.screenshot({ path: join(OUT, 'E-pilula-330.png') });

  // L/M/N (correção final): o ajuste refeito quando o texto MOSTRADO muda sem digitar, e o colar numa cena NVL
  const overflowingNow = (ids: readonly string[]): Promise<string[]> =>
    page.evaluate(
      (x) =>
        (
          window as unknown as { __vnboboEditor: { speech: { overflowing(s: readonly string[]): string[] } } }
        ).__vnboboEditor.speech.overflowing(x),
      ids,
    );
  const fitOf = (l: Json | null): number | null =>
    ((l?.['line'] as { fit?: { fontScale: number } } | null)?.fit?.fontScale as number | undefined) ?? null;
  const clearOf = (l: Json | null): boolean => (l?.['line'] as { clear?: boolean } | null)?.clear === true;
  const entries = (): Promise<number> => st<number>(page, '(s) => s.history.past.length');
  const lastMessages = async (n: number): Promise<string> =>
    (await st<string[]>(page, `(s) => s.messages.slice(-${n}).map((m) => m.text)`)).join(' | ');
  const selectSlide = async (sid: string): Promise<void> => {
    await st(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', sid);
    await page.waitForTimeout(300);
  };
  /** "Página nova": o botão da aba (área alta) ou o item do Mais ▾ (área baixa). */
  const togglePage = async (): Promise<void> => {
    const b = page.getByTestId('speech-page-break');
    if (await b.isVisible().catch(() => false)) return b.click();
    await page.getByTestId('speech-more').click();
    await page.getByRole('menuitemcheckbox', { name: /Página nova/ }).click();
  };
  // L. inline: falas da Ana de vários tamanhos; Ctrl+3 = o nome comprido entra na vaga
  {
    await selectSlide('c.s3');
    await page.getByRole('tab', { name: 'Fala' }).click();
    const ids: string[] = [];
    for (const n of [180, 260, 340, 420, 500]) {
      await focusField(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      await page.keyboard.insertText(long(n, n % 7));
      await flush(page);
      ids.push(await st<string>(page, '(s) => s.selection.slide'));
    }
    const before = await lines(page, ids);
    const perSwap: number[] = [];
    for (const sid of ids) {
      await selectSlide(sid);
      await focusField(page);
      const e0 = await entries();
      await page.keyboard.press('Control+3');
      await page.waitForTimeout(400);
      perSwap.push((await entries()) - e0);
    }
    const after = await lines(page, ids);
    const over = await overflowingNow(ids);
    const changed = ids.filter((_, i) => fitOf(before[i] ?? null) !== fitOf(after[i] ?? null)).length;
    report.set('L_inline', {
      fitsBefore: before.map((l) => fitOf(l)),
      fitsAfter: after.map((l) => fitOf(l)),
      speakers: after.map((l) => speakerOf(l)),
      perSwap,
      overflowing: over,
    });
    report.check(
      over.length === 0 && after.every((l) => speakerOf(l) === 'bart') && perSwap.every((n) => n === 1) && changed > 0,
      `L: inline — Ctrl+3 (${LONG_NAME}) em ${ids.length} falas: o ajuste medido de novo em ${changed}, 1 entrada por troca, 0 transbordando`,
    );
  }
  // M. NVL: desligar a Página nova junta as páginas
  {
    await selectSlide('c.s4');
    await page.getByRole('tab', { name: 'Fala' }).click();
    const nv: string[] = [];
    for (let i = 0; i < 3; i++) {
      await focusField(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      if (i === 1) {
        await togglePage();
        await page.waitForTimeout(300);
        await focusField(page);
      }
      await page.keyboard.insertText(long(420, i * 3));
      await flush(page);
      nv.push(await st<string>(page, '(s) => s.selection.slide'));
    }
    const before = await lines(page, nv);
    await selectSlide(nv[1] as string);
    const e0 = await entries();
    await togglePage();
    await page.waitForTimeout(600);
    const e1 = await entries();
    const after = await lines(page, nv);
    const over = await overflowingNow(nv);
    const msg = await lastMessages(1);
    report.set('M_nvl', {
      fitsBefore: before.map((l) => fitOf(l)),
      fitsAfter: after.map((l) => fitOf(l)),
      clears: [before.map(clearOf), after.map(clearOf)],
      overflowing: over,
      message: msg,
      entries: e1 - e0,
    });
    report.check(
      clearOf(before[1] ?? null) &&
        !clearOf(after[1] ?? null) &&
        e1 - e0 === 1 &&
        fitOf(after[2] ?? null) !== fitOf(before[2] ?? null) &&
        (over.length === 0 || (msg.includes('não cabe') && msg.includes('Página nova'))),
      `M: NVL — desligar a Página nova mede de novo as falas da página (${before.map((l) => fitOf(l)).join('/')} → ${after.map((l) => fitOf(l)).join('/')}), 1 entrada; ${over.length ? `${over.length} transbordando COM o aviso` : '0 transbordando'}`,
    );
  }
  // N. colar 30 falas numa cena NVL (Modo Roteiro)
  {
    const all0 = await order(page);
    const lastNvl = all0[all0.length - 1] as string;
    await selectSlide(lastNvl);
    await page.getByRole('tab', { name: 'Jogo' }).click();
    await page.locator('[data-command="speech.script"]:visible').first().click();
    await page.getByTestId('script-view').waitFor();
    if (!(await page.getByTestId('script-edit').count())) {
      await page.locator(`[data-testid="script-list"] [data-slide="${lastNvl}"] [data-testid="script-text"]`).click();
    }
    await page.getByTestId('script-edit').focus();
    const pasted = Array.from(
      { length: 30 },
      (_, i) =>
        `${i % 2 ? 'Ana' : LONG_NAME}: esta é a fala ${i + 1} da página de narração, com um texto de tamanho comum.`,
    ).join('\n');
    await page.evaluate(
      async (t) =>
        navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }) })]),
      pasted,
    );
    const e0 = await entries();
    await page.keyboard.press('Control+v');
    await page.getByTestId('script-paste-dialog').waitFor();
    await page.getByTestId('script-paste-apply').click();
    await page.getByTestId('script-paste-dialog').waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
    const all = await order(page);
    const at = all.indexOf(lastNvl);
    const made = all.slice(at + 1, at + 31);
    const ls = await lines(page, made);
    const pages = ls.filter((l) => clearOf(l)).length;
    const shrunk = ls.filter((l) => !clearOf(l) && fitOf(l) !== null).length;
    const over = await overflowingNow(made);
    const msg = await lastMessages(2);
    const n = (await entries()) - e0;
    await page.getByTestId('script-close').click();
    await page.getByTestId('script-view').waitFor({ state: 'detached' });
    report.set('N_nvlPaste', {
      made: made.length,
      pages,
      shrunk,
      fits: ls.map((l) => fitOf(l)),
      overflowing: over,
      msg,
      entries: n,
    });
    report.check(
      made.length === 30 &&
        n === 1 &&
        pages > 0 &&
        shrunk === 0 &&
        msg.includes('páginas nov') &&
        (over.length === 0 || msg.includes('não cabe')),
      `N: colar 30 falas numa cena NVL — ${pages} páginas novas, ${shrunk} páginas de várias falas encolhidas, ${over.length} transbordando, 1 entrada (${msg.slice(0, 120)})`,
    );
    await page.screenshot({ path: join(OUT, 'N-nvl-colar.png') });
  }

  // G. Android emulado 800 × 360 com toque
  {
    await page.keyboard.press('Control+b');
    await waitSaved(page);
    const phone = await browser.newContext({ ...ANDROID });
    const mp = await phone.newPage();
    const seenPhone = watchProblems(mp);
    await mp.goto(`${editor.base}?project=local/balao-pilula`);
    await waitOpened(mp);
    await st(
      mp,
      `(s) => { s.select({ slide: 'c.s1', slides: ['c.s1'], objects: [] }); s.setView({ notesVisible: true }); }`,
    );
    await mp.getByRole('tab', { name: 'Fala' }).tap();
    await mp.waitForTimeout(400);
    // como a pessoa faz: rola a faixa dos personagens até o Beto (a faixa rola na linha única) e toca no que vê
    const pos = await mp.evaluate(() => {
      const sc = document.querySelector<HTMLElement>('[data-testid="speech-pane"] [data-testid="speech-speakers"]');
      const chip = document.querySelector<HTMLElement>('[data-testid="speech-pane"] [data-testid="speech-speaker-2"]');
      if (sc && chip) sc.scrollLeft = chip.offsetLeft - sc.offsetLeft - 4;
      const c = (id: string) => {
        const el = document.querySelector<HTMLElement>(`[data-testid="speech-pane"] [data-testid="${id}"]`);
        const r = el?.getBoundingClientRect();
        if (!r) return null;
        const x = Math.round(r.x + r.width / 2);
        const y = Math.round(r.y + r.height / 2);
        const hit = !!document.elementFromPoint(x, y)?.closest(`[data-testid="${id}"]`);
        return { x, y, w: Math.round(r.width), h: Math.round(r.height), hit };
      };
      return { beto: c('speech-speaker-2'), newLine: c('speech-new-line') };
    });
    let ok = false;
    if (pos.beto && pos.newLine) {
      await mp.touchscreen.tap(pos.beto.x, pos.beto.y);
      await mp.waitForTimeout(300);
      const sp = await st<string | null>(mp, `(s) => s.doc.slides['c.s1'].line.speaker`);
      const n0 = (await order(mp)).length;
      // a linha pode ter mudado de largura com o falante novo: o toque vai onde o botão ESTÁ agora (o que a pessoa vê)
      const nl = await mp.evaluate(() => {
        const r = document
          .querySelector<HTMLElement>('[data-testid="speech-pane"] [data-testid="speech-new-line"]')
          ?.getBoundingClientRect();
        return r ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null;
      });
      await mp.touchscreen.tap(nl?.x ?? pos.newLine.x, nl?.y ?? pos.newLine.y);
      const t0 = Date.now();
      while ((await order(mp)).length === n0 && Date.now() - t0 < 3_000) await mp.waitForTimeout(100);
      const n1 = (await order(mp)).length;
      ok = sp === 'beto' && n1 === n0 + 1;
      report.set('G_android_result', {
        speaker: sp,
        slides: [n0, n1],
        message: await st(mp, '(s) => s.messages.at(-1)?.text ?? null'),
        selection: await st(mp, '(s) => s.selection.slide'),
        modals: await st(mp, '(s) => s.view.modals'),
      });
    }
    report.set('G_android', pos);
    report.check(
      ok,
      `G: Android 800 × 360 com toque — tocar no Beto troca o falante e Nova Fala cria a fala (${JSON.stringify(pos)})`,
    );
    const phoneProblems = seenPhone.filter((p) => !OPTIONAL.test(p));
    report.check(phoneProblems.length === 0, 'H: 0 erros no "celular"', phoneProblems);
    await phone.close();
  }

  const problems = seen.filter((p) => !OPTIONAL.test(p));
  report.check(problems.length === 0, 'H: 0 erros de console/HTTP', problems);
  report.set('loadAfter', await machineLoad());
} finally {
  await browser.close();
  await editor.close();
}
const summary = {
  name: report.name,
  startedAt: report.startedAt,
  ok: report.failed.length === 0,
  passed: report.checks.length - report.failed.length,
  total: report.checks.length,
  checks: report.checks,
  data: report.data,
};
writeFileSync(
  join(OUT, 'V03-speech.json'),
  `${JSON.stringify(summary, null, 2)}
`,
);
console.log(`V03-speech: ${summary.passed}/${summary.total} ok — ${join(OUT, 'V03-speech.json')}`);
process.exit(summary.ok ? 0 : 1);
