/**
 * F8.13a — `vnbobo snapshot` / `vnbobo revisao` sem o Edge: as caixas de um capítulo e a chave de cache das miniaturas
 * (`model.ts`), o resumo do palco a partir do que o player desenhou (`stage.ts`), o HTML da folha (`html.ts`) e os erros
 * de uso dos dois comandos. Dados SINTÉTICOS: a fixture `vn` do formato (copiada para uma pasta temporária) e sondas
 * escritas à mão com os personagens inventados ANA e CAIO. O que precisa do Edge está em `review-sheet-edge.test.ts`.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Project } from '@vnbobo/format';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadProjectDir } from '../src/config.ts';
import { main } from '../src/index.ts';
import { renderSheetHtml, type SheetRow } from '../src/review/sheet/html.ts';
import { assetLabel, chapterBoxes, type KeyContext, type SheetBox } from '../src/review/sheet/model.ts';
import type { ProbeItem } from '../src/review/sheet/page.ts';
import { emptySheetWarning } from '../src/review/sheet/sheet.ts';
import { summarizeStage } from '../src/review/sheet/stage.ts';
import { capture } from './roteiro-mundo.ts';

const VN = join(import.meta.dirname, '..', '..', 'format', 'fixtures', 'vn');
let root = '';
let project = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-revisao-'));
  project = join(root, 'projeto');
  cpSync(VN, project, { recursive: true });
});
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

const ctx: KeyContext = { playerId: 'p1', viewport: { w: 640, h: 360 }, t: null };

describe('caixas do capítulo e chave das miniaturas', () => {
  it('uma caixa por slide com fala, na ordem; falante, texto e posição na seção', () => {
    const loaded = loadProjectDir(project);
    const boxes = chapterBoxes(loaded, 'cena', ctx);
    const withLine = loaded.sections.flatMap((s) => s.slides).filter((s) => s.line);
    expect(boxes.map((b) => b.slide)).toEqual(withLine.map((s) => s.id));
    expect(boxes.map((b) => b.n)).toEqual(boxes.map((_, i) => i + 1));
    expect(boxes[0]?.speaker).toBe('ana');
    expect(boxes[0]?.speakerName).toBe('Ana');
    expect(boxes.find((b) => b.speaker === null)?.speakerName).toBe('');
    expect(boxes.every((b) => /^[0-9a-f]{32}$/.test(b.key))).toBe(true);
    expect(boxes[1]?.inSection).toBe(2);
    expect(boxes[0]?.sectionFile).toBe('chapters/cena/main.json');
  });

  it('capítulo inexistente = erro de uso com a lista', () => {
    expect(() => chapterBoxes(loadProjectDir(project), 'nada', ctx)).toThrow(/não existe \(cena\)/);
  });

  it('a chave é estável e muda com o slide resolvido, o asset, o player, o tamanho e o instante', () => {
    const keys = (c = ctx): string[] => chapterBoxes(loadProjectDir(project), 'cena', c).map((b) => b.key);
    const k0 = keys();
    expect(keys()).toEqual(k0);
    expect(keys({ ...ctx, playerId: 'p2' })).not.toContain(k0[0]);
    expect(keys({ ...ctx, viewport: { w: 800, h: 360 } })).not.toContain(k0[0]);
    expect(keys({ ...ctx, t: 0 })).not.toContain(k0[0]);
    const file = join(project, 'chapters', 'cena', 'main.json');
    const text = readFileSync(file, 'utf8');
    type Sec = { slides: { id: string; line?: { runs: { text: string }[] }; background?: unknown }[] };
    // o TEXTO de uma caixa não muda a miniatura (o layout da fala fica escondido nela): mesma chave
    const sec = JSON.parse(text) as Sec;
    const target = sec.slides.find((s) => s.id === 'cena.s10');
    (target?.line?.runs[0] as { text: string }).text = 'Texto trocado no teste.';
    writeFileSync(file, JSON.stringify(sec, null, 2));
    try {
      expect(keys()).toEqual(k0);
      // o PALCO de uma caixa (o fundo) muda: só ela e quem herda dela
      const sec2 = JSON.parse(text) as Sec;
      const s10 = sec2.slides.find((s) => s.id === 'cena.s10') as Sec['slides'][number];
      s10.background = { type: 'solid', color: '#123456' };
      writeFileSync(file, JSON.stringify(sec2, null, 2));
      const k1 = keys();
      const slides = chapterBoxes(loadProjectDir(project), 'cena', ctx).map((b) => b.slide);
      const heirs = loadProjectDir(project)
        .sections.flatMap((s) => s.slides)
        .filter((s) => s.inherits?.from === 'cena.s10' && s.line)
        .map((s) => s.id);
      expect(slides.filter((_, i) => k1[i] !== k0[i])).toEqual(['cena.s10', ...heirs]);
    } finally {
      writeFileSync(file, text);
    }
    expect(keys()).toEqual(k0);
    // o arquivo do asset muda de data/tamanho: as caixas que o citam mudam
    const p = JSON.parse(readFileSync(join(project, 'project.json'), 'utf8')) as Project;
    const [, entry] = Object.entries(p.assets)[0] as [string, { file: string }];
    utimesSync(join(project, entry.file), new Date('2026-01-02T00:00:00Z'), new Date('2026-01-02T00:00:00Z'));
    const k2 = keys();
    expect(k2.some((k, i) => k !== k0[i])).toBe(true);
  });
});

// --- resumo do palco ---------------------------------------------------------------------------------------------

const stageProject = {
  stage: { w: 960, h: 540 },
  characters: [
    { id: 'ana', name: 'ANA', sprites: { exq: 'a-ana', 'dia/riso': 'a-ana2' } },
    { id: 'caio', name: 'CAIO', sprites: { exw: 'a-caio' } },
  ],
  assets: {
    'a-fundo': { originalName: 'cenario_q.png', origin: [{ file: 'catalogo.json', part: 'cenario_q' }] },
    'a-tela': { originalName: 'quadro_y.png', origin: [] },
    'a-ana': { originalName: 'ana.png', origin: [] },
    'a-caio': { originalName: 'caio.png', origin: [] },
  },
} as unknown as Project;

const box = (over: Partial<SheetBox> = {}): SheetBox => ({
  n: 1,
  slide: 'c.s1',
  section: 'abertura',
  sectionTitle: 'abertura',
  sectionFile: 'chapters/c/abertura.json',
  inSection: 1,
  speaker: 'caio',
  speakerName: 'CAIO',
  text: 'Ola, tudo certo?',
  layoutObjects: new Set(['lay/caixa']),
  background: 'a-fundo',
  key: '0'.repeat(32),
  ...over,
});

const item = (id: string, z: number, over: Partial<ProbeItem>): ProbeItem => ({
  id,
  kind: 'image',
  x: 0,
  y: 0,
  w: 100,
  h: 300,
  z,
  ...over,
});

describe('resumo do palco (o que o player desenhou)', () => {
  it('fundo pelo slide, personagens pelo sprite com expressão e vaga; o layout fica de fora', () => {
    const s = summarizeStage(stageProject, box(), [
      item('o/ana', 1, { asset: 'a-ana', x: 190, w: 100 }),
      item('o/caio', 2, { asset: 'a-caio', x: 670, w: 100 }),
      item('lay/caixa', 3, { kind: 'shape', x: 0, y: 380, w: 960, h: 160 }),
    ]);
    expect(s.background).toBe('cenario_q');
    expect(s.fullscreen).toBeNull();
    expect(s.characters).toEqual([
      { id: 'ana', name: 'ANA', expression: 'exq', slot: 'esquerda', xPct: 25, covered: false },
      { id: 'caio', name: 'CAIO', expression: 'exw', slot: 'direita', xPct: 75, covered: false },
    ]);
    expect(s.others).toEqual([]);
    expect(s.offstage).toBe(false);
  });

  it('tela cheia pela identidade cobre quem está abaixo; quem fala coberto está fora do palco', () => {
    const s = summarizeStage(stageProject, box(), [
      item('o/caio', 1, { asset: 'a-caio', x: 430 }),
      item('o/tela', 2, { identity: 'tela:quadro_y', asset: 'a-tela', w: 960, h: 540 }),
    ]);
    expect(s.fullscreen).toBe('quadro_y');
    expect(s.characters[0]).toMatchObject({ id: 'caio', slot: 'centro', covered: true });
    expect(s.offstage).toBe(true);
  });

  it('sem identidade: imagem de tela inteira acima de outra = tela cheia; a de baixo sem fundo = o fundo', () => {
    const s = summarizeStage(stageProject, box({ background: null, speaker: null }), [
      item('o/f', 1, { asset: 'a-fundo', w: 960, h: 540 }),
      item('o/ana', 2, { asset: 'a-ana2', x: 430 }),
      item('o/t', 3, { asset: 'a-tela', w: 960, h: 540 }),
    ]);
    expect(s.background).toBe('cenario_q');
    expect(s.fullscreen).toBe('quadro_y');
    expect(s.characters[0]).toMatchObject({ expression: 'dia/riso', covered: true });
    expect(s.offstage).toBe(false);
  });

  it('identidades do gerador (pers:, fundo:) e falante ausente do palco', () => {
    const s = summarizeStage(stageProject, box({ background: null }), [
      item('o/f', 1, { identity: 'fundo:cenario_q', w: 960, h: 540 }),
      item('o/ana', 2, { identity: 'pers:ANA', x: 430 }),
      item('o/x', 3, { kind: 'shape', name: 'Rotulo9', w: 50, h: 50 }),
    ]);
    expect(s.background).toBe('cenario_q');
    expect(s.characters[0]).toMatchObject({ id: 'ana', name: 'ANA', covered: false });
    expect(s.others).toEqual(['Rotulo9']);
    expect(s.offstage).toBe(true);
  });

  it('nome legível do asset: alias do catálogo, nome original sem extensão, ou o ID', () => {
    expect(assetLabel(stageProject, 'a-fundo')).toBe('cenario_q');
    expect(assetLabel(stageProject, 'a-tela')).toBe('quadro_y');
    expect(assetLabel(stageProject, 'nao-existe')).toBe('nao-existe');
  });
});

// --- HTML -------------------------------------------------------------------------------------------------------

const sheetRow = (n: number, over: Partial<SheetRow> = {}): SheetRow => ({
  n,
  slide: `c.s${n}`,
  section: 'abertura',
  sectionTitle: 'abertura',
  sectionFile: 'chapters/c/abertura.json',
  inSection: n,
  speaker: 'ana',
  speakerName: 'ANA',
  text: `Caixa de teste ${n}.`,
  thumb: `miniaturas/${String(n).padStart(32, '0')}.jpg`,
  stage: { background: 'cenario_q', fullscreen: null, characters: [], others: [], offstage: false },
  errors: [],
  ...over,
});

describe('HTML da folha', () => {
  const html = renderSheetHtml(
    { projectTitle: 'Teste <x>', chapterId: 'cap1', chapterTitle: 'Cap & 1', captured: 2, cached: 1, failed: 0 },
    [
      sheetRow(1, { text: '<script>alert(1)</script> & "aspas"' }),
      sheetRow(2, {
        speaker: null,
        speakerName: '',
        stage: { background: null, fullscreen: 'quadro_z', characters: [], others: [], offstage: false },
      }),
      sheetRow(3, {
        speaker: 'caio',
        speakerName: 'CAIO',
        thumb: null,
        stage: { background: 'cenario_q', fullscreen: null, characters: [], others: [], offstage: true },
        errors: ['captura falhou: x'],
      }),
    ],
  );

  it('escapa o texto e marca os filtros por linha', () => {
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;aspas&quot;');
    expect(html).toContain('Revisão · Cap &amp; 1');
    expect(html.match(/<article class="row"/g)).toHaveLength(3);
    expect(html).toMatch(/data-full="0" data-off="0" data-who="ana"/);
    expect(html).toMatch(/data-full="1" data-off="0" data-who=""/);
    expect(html).toMatch(/data-full="0" data-off="1" data-who="caio"/);
    expect(html).toContain('só caixas sobre tela cheia');
    expect(html).toContain('só falas fora do palco');
    expect(html).toContain('sem miniatura');
    expect(html).toContain('captura falhou: x');
  });

  it('autocontida e sem caminho absoluto: só miniaturas relativas, nenhum recurso de fora', () => {
    expect(html).not.toMatch(/[A-Za-z]:[\\/]|file:|https?:\/\//);
    const srcs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] as string);
    expect(srcs.length).toBeGreaterThan(0);
    for (const s of srcs) expect(s).toMatch(/^miniaturas\/[0-9a-f]{32}\.jpg$/);
  });

  it('a mesma entrada dá os mesmos bytes (sem data)', () => {
    const again = renderSheetHtml(
      { projectTitle: 'Teste <x>', chapterId: 'cap1', chapterTitle: 'Cap & 1', captured: 2, cached: 1, failed: 0 },
      [sheetRow(1)],
    );
    expect(again).toBe(
      renderSheetHtml(
        { projectTitle: 'Teste <x>', chapterId: 'cap1', chapterTitle: 'Cap & 1', captured: 2, cached: 1, failed: 0 },
        [sheetRow(1)],
      ),
    );
  });
});

describe('folha vazia (capítulo sem Slide.line, ex.: importado do PowerPoint)', () => {
  it('avisa quando há slides mas nenhuma caixa, sugerindo o snapshot do capítulo; calado nos outros casos', () => {
    const w = emptySheetWarning('cap1', 12, 0);
    expect(w).toMatch(/12 slide\(s\) mas nenhuma caixa de fala/);
    expect(w).toContain('vnbobo snapshot --capitulo cap1');
    expect(emptySheetWarning('cap1', 12, 3)).toBeNull();
    expect(emptySheetWarning('cap1', 0, 0)).toBeNull();
  });

  it('o aviso aparece no topo da folha, escapado', () => {
    const html = renderSheetHtml(
      {
        projectTitle: 'T',
        chapterId: 'c',
        chapterTitle: 'C',
        captured: 0,
        cached: 0,
        failed: 0,
        warnings: ['sem <caixa>'],
      },
      [],
    );
    expect(html).toContain('<p class="bad warn">aviso: sem &lt;caixa&gt;</p>');
    const plain = renderSheetHtml(
      { projectTitle: 'T', chapterId: 'c', chapterTitle: 'C', captured: 0, cached: 0, failed: 0 },
      [],
    );
    expect(plain).not.toContain('class="bad warn"');
  });
});

// --- erros de uso (antes de abrir o Edge) -------------------------------------------------------------------------

describe('erros de uso', () => {
  const run = async (args: string[]): Promise<{ code: number; text: string }> => {
    const io = capture();
    const code = await main(args, io);
    return { code, text: io.text() };
  };

  it('snapshot: um modo só, --out obrigatório, --t numérico, --slide grava .png', async () => {
    const out = join(root, 'snap.png');
    expect((await run(['snapshot', '--dir', project, '--out', out])).code).toBe(2);
    expect(
      (await run(['snapshot', '--dir', project, '--slide', 'cena.s1', '--capitulo', 'cena', '--out', out])).code,
    ).toBe(2);
    expect((await run(['snapshot', '--dir', project, '--slide', 'cena.s1'])).text).toMatch(/falta --out/);
    expect((await run(['snapshot', '--dir', project, '--slide', 'cena.s1', '--t', 'x', '--out', out])).text).toMatch(
      /--t: "x"/,
    );
    expect((await run(['snapshot', '--dir', project, '--slide', 'cena.s1', '--t', '-5', '--out', out])).code).toBe(2);
    expect((await run(['snapshot', '--dir', project, '--slide', 'cena.s1', '--out', join(root, 'pasta')])).code).toBe(
      2,
    );
  });

  it('snapshot: slide ou capítulo inexistente = erro de uso, sem abrir nada', async () => {
    const a = await run(['snapshot', '--dir', project, '--slide', 'cena.s99', '--out', join(root, 'x.png')]);
    expect(a.code).toBe(2);
    expect(a.text).toMatch(/inexistente.*cena\.s99/);
    const b = await run(['snapshot', '--dir', project, '--capitulo', 'nada', '--out', join(root, 'x')]);
    expect(b.code).toBe(2);
    expect(b.text).toMatch(/capítulo "nada" não existe/);
  });

  it('revisao: --capitulo e --out obrigatórios; capítulo inexistente = uso; pasta sem projeto = erro', async () => {
    expect((await run(['revisao', '--dir', project, '--out', join(root, 'f')])).text).toMatch(/falta --capitulo/);
    expect((await run(['revisao', '--dir', project, '--capitulo', 'cena'])).text).toMatch(/falta --out/);
    const c = await run(['revisao', '--dir', project, '--capitulo', 'nada', '--out', join(root, 'f')]);
    expect(c.code).toBe(2);
    expect(c.text).toMatch(/capítulo "nada" não existe \(cena\)/);
    const d = await run(['revisao', '--dir', join(root, 'vazia'), '--capitulo', 'cena', '--out', join(root, 'f')]);
    expect(d.code).toBe(1);
  });
});
