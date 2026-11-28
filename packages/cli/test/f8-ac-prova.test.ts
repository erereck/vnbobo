/**
 * F8.AC — aceitação da F8 sem jogar (`docs/PLANO_F8.md`, roteiros (8) e (9)) e a FORMA do projeto de aceitação.
 *
 * O roteiro é o SINTÉTICO de `packages/screenplay/test/fixtures/aceitacao/` (conteúdo inventado; as 40 imagens são
 * geradas por código em `mundo.ts`), gerado aqui numa pasta temporária pelo `vnbobo roteiro` de verdade.
 *
 * - forma: 3 capítulos + extras `launcher`, 30 cenas, ~1.000 falas, 40 imagens, 20 telas cheias com galeria, 6
 *   tremores e 4 clarões (+ o lampejo), aviso de conteúdo, 2 imagens sensíveis com a versão suave, as 2 opções do
 *   jogo, título desenhado, e os retratos de ANA (mesma arte, margens diferentes) no MESMO lugar do palco;
 * - (8) `vnbobo caminhos` dos 3 capítulos (100 % das opções, os caminhos com funções de passagem) e `vnbobo revisao`
 *   do capítulo 2 sem erro (a folha usa o Edge: pulada sem ele);
 * - (9) `vnbobo roteiro --verificar`: 0 violação no limpo e as plantadas acusadas (uma por regra).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CONTENT_WARNING,
  IMAGES,
  acceptanceShape,
  generateAcceptance,
} from '../../screenplay/test/fixtures/aceitacao/mundo.ts';
import { main } from '../src/index.ts';
import { capture } from './roteiro-mundo.ts';

interface Obj {
  id: string;
  kind: string;
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: boolean;
  image?: { asset: string };
  sensitive?: { alt?: string };
  children?: Obj[];
}
interface SlideJ {
  id: string;
  objects: Obj[];
  inherits?: { from: string };
  overrides?: Record<string, Partial<Obj>>;
  line?: unknown;
  timeline?: { main: { effects: { intensity?: string }[] }[] };
  advance?: { tapActions?: { do: string }[] };
}
interface ProjectJ {
  start: string;
  titleSlide?: string;
  chapters: {
    id: string;
    kind?: string;
    contentWarning?: string;
    unlockWhen?: string;
    sections: { id: string; file: string; slides: string[] }[];
  }[];
  assets: Record<string, { originalName?: string }>;
  player: { options?: { id: string; label: string; role?: string }[] };
}

let root = '';
let projectDir = '';
let folder = '';
let edge = false;
const report: Record<string, unknown> = {};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-f8ac-cli-'));
  projectDir = join(root, 'projeto');
  const io = capture();
  const gen = await generateAcceptance(root, projectDir, (a) => main(a, io));
  folder = gen.folder;
  report['gerar'] = gen.ms;
  try {
    const { chromium } = await import('playwright-core');
    const b = await chromium.launch({ channel: 'msedge', headless: true });
    await b.close();
    edge = true;
  } catch {
    edge = false;
  }
}, 300_000);

afterAll(() => {
  console.info(`[F8.AC prova] ${JSON.stringify(report)}`);
  const out = process.env['VNBOBO_AC_REPORT_CLI'];
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  if (root) rmSync(root, { recursive: true, force: true });
});

const readJ = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

function load(): { project: ProjectJ; slides: Map<string, SlideJ>; bySection: Map<string, SlideJ[]> } {
  const project = readJ<ProjectJ>(join(projectDir, 'project.json'));
  const slides = new Map<string, SlideJ>();
  const bySection = new Map<string, SlideJ[]>();
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const list = readJ<{ slides: SlideJ[] }>(join(projectDir, sec.file)).slides;
      bySection.set(sec.id, list);
      for (const s of list) slides.set(s.id, s);
    }
  return { project, slides, bySection };
}

describe('F8.AC — o projeto de aceitação e a prova sem jogar', { timeout: 600_000 }, () => {
  it('forma: capítulos, cenas, falas, imagens, telas, efeitos, aviso, sensíveis, opções e título', () => {
    const { project, slides } = load();
    const shape = acceptanceShape(projectDir);
    const story = project.chapters.filter((c) => c.kind !== 'launcher');
    expect(project.chapters.map((c) => `${c.id}:${c.kind ?? 'story'}`)).toEqual([
      'extras:launcher',
      'cap1:story',
      'cap2:story',
      'cap3:story',
    ]);
    const sections = project.chapters.flatMap((c) => c.sections);
    expect(sections).toHaveLength(30);
    const lines = [...slides.values()].filter((s) => s.line).length;
    expect(lines).toBeGreaterThanOrEqual(950);
    expect(Object.keys(project.assets)).toHaveLength(Object.keys(IMAGES).length);
    expect(Object.keys(IMAGES)).toHaveLength(40);
    // 20 telas cheias, todas na galeria desenhada (um botão por tela, visível só depois de vista)
    expect(Object.keys(shape.assets).filter((a) => /^tela_\d\d$/.test(a))).toHaveLength(20);
    expect(shape.buttons[shape.gallery]).toHaveLength(21);
    // efeitos com intensidade: 6 tremores; 4 clarões (+ os do lampejo)
    const intensities = [...slides.values()].flatMap((s) =>
      (s.timeline?.main ?? []).flatMap((g) => g.effects.map((e) => e.intensity)).filter(Boolean),
    );
    const count = (k: string): number => intensities.filter((i) => i === k).length;
    report['efeitos'] = { shake: count('shake'), flash: count('flash'), motion: count('motion') };
    expect(count('shake')).toBe(6);
    expect(count('flash')).toBeGreaterThanOrEqual(4);
    // aviso de conteúdo, título desenhado, opções, imagens sensíveis com a versão suave
    expect(project.chapters.find((c) => c.id === 'cap3')?.contentWarning).toBe(CONTENT_WARNING);
    expect(project.titleSlide).toBe(shape.title);
    expect(project.player.options?.map((o) => `${o.label}${o.role ? `:${o.role}` : ''}`)).toEqual([
      'Reduzir intensidade',
      'Reduzir conteúdo sensível:sensitive',
    ]);
    const sensitive = [...slides.values()].flatMap((s) => s.objects.filter((o) => o.sensitive?.alt));
    expect(new Set(sensitive.map((o) => o.sensitive?.alt))).toEqual(
      new Set([shape.assets['tela_03_suave'], shape.assets['tela_11_suave']]),
    );
    // o fim de cada capítulo de história o conclui (o unlockWhen do seguinte)
    for (const ch of story) {
      const last = ch.sections[ch.sections.length - 1]?.slides.at(-1) as string;
      expect(slides.get(last)?.advance?.tapActions?.map((a) => a.do)).toEqual(['completeChapter', 'next']);
    }
    report['forma'] = { capitulos: project.chapters.length, cenas: sections.length, falas: lines, slides: slides.size };
  });

  it('retratos: as 4 expressões de ANA (margens diferentes, mesma arte) põem a arte no MESMO lugar do palco', () => {
    const { project, bySection } = load();
    const aliasOf = new Map(
      Object.entries(project.assets).map(([id, a]) => [id, (a.originalName ?? '').replace(/\.png$/, '')]),
    );
    const list = bySection.get('retratos') as SlideJ[];
    const base = list[0] as SlideJ;
    const ana = base.objects.find((o) => o.name === 'Ana') as Obj;
    const boxes = new Map<string, { x: number; y: number; h: number }>();
    for (const s of list) {
      const o = { ...ana, ...(s.id === base.id ? {} : (s.overrides?.[ana.id] ?? {})) } as Obj;
      const alias = aliasOf.get(o.image?.asset as string) as string;
      const img = IMAGES[alias];
      if (!img?.art || boxes.has(alias)) continue;
      const [ax, ay, aw, ah] = img.art;
      // a arte útil no palco (pt): a caixa do objeto escalada pela tela da imagem
      boxes.set(alias, {
        x: o.x + (o.w * (ax + aw / 2)) / img.w,
        y: o.y + (o.h * ay) / img.h,
        h: (o.h * ah) / img.h,
      });
    }
    report['retratos'] = Object.fromEntries(
      [...boxes].map(([k, b]) => [k, [b.x, b.y, b.h].map((v) => Math.round(v * 10) / 10)]),
    );
    expect([...boxes.keys()].sort()).toEqual(['ana_neutra', 'ana_pensativa', 'ana_sorriso', 'ana_surpresa']);
    const ref = boxes.get('ana_neutra') as { x: number; y: number; h: number };
    for (const b of boxes.values()) {
      expect(Math.abs(b.x - ref.x)).toBeLessThan(1);
      expect(Math.abs(b.y - ref.y)).toBeLessThan(1);
      expect(Math.abs(b.h - ref.h)).toBeLessThan(1);
    }
  });

  it('(8) vnbobo caminhos dos 3 capítulos: todos chegam ao fim, 100 % das opções (inclusive aqui()/vezes())', async () => {
    const out: Record<string, unknown> = {};
    for (const ch of ['cap1', 'cap2', 'cap3']) {
      const io = capture();
      const dir = join(root, `caminhos-${ch}`);
      const t0 = performance.now();
      const code = await main(['caminhos', '--dir', projectDir, '--capitulo', ch, '--out', dir], io);
      const ms = Math.round(performance.now() - t0);
      expect(code, io.text()).toBe(0);
      const j = readJ<{
        coverage: { total: number; covered: number; percent: number };
        paths: { status: string }[];
      }>(join(dir, 'caminhos.json'));
      expect(j.coverage.percent).toBe(100);
      expect(j.paths.every((p) => p.status === 'fim')).toBe(true);
      out[ch] = { ms, caminhos: j.paths.length, opcoes: `${j.coverage.covered}/${j.coverage.total}` };
    }
    // as funções de passagem existem no projeto (o menu de ordem livre do cap1 e o do cap2)
    const text = ['cap1/roteiro_livre.vnr', 'cap2/praca.vnr']
      .map((f) => readFileSync(join(folder, f), 'utf8'))
      .join('\n');
    expect(text).toMatch(/aqui\(/);
    expect(text).toMatch(/vezes\(/);
    report['(8) caminhos'] = out;
  });

  it('(8) vnbobo revisao do capítulo 2: a folha sem erro', async (t) => {
    if (!edge) return t.skip();
    const io = capture();
    const dir = join(root, 'revisao-cap2');
    const t0 = performance.now();
    const code = await main(
      ['revisao', '--dir', projectDir, '--capitulo', 'cap2', '--out', dir, '--cache', join(root, 'cache')],
      io,
    );
    report['(8) revisao'] = { ms: Math.round(performance.now() - t0), resumo: io.lines.slice(-3) };
    expect(code, io.text()).toBe(0);
    expect(existsSync(join(dir, 'index.html'))).toBe(true);
  });

  it('(9) vnbobo roteiro --verificar: 0 violação no limpo; as plantadas acusadas, uma por regra', async () => {
    const run = async (
      dir: string,
    ): Promise<{ code: number; json: { violacoes: { regra: string; arquivo: string }[] } }> => {
      const out: string[] = [];
      const code = await main(['roteiro', dir, '--verificar', '--json'], { out: (l) => out.push(l), err: () => {} });
      const raw = out.join(String.fromCharCode(10));
      return { code, json: JSON.parse(raw) as { violacoes: { regra: string; arquivo: string }[] } };
    };
    const t0 = performance.now();
    const clean = await run(folder);
    const cleanMs = Math.round(performance.now() - t0);
    expect(clean.code).toBe(0);
    expect(clean.json.violacoes).toEqual([]);
    // uma cópia com uma violação plantada por regra
    const bad = join(root, 'roteiro-plantado');
    cpSync(folder, bad, { recursive: true });
    const edit = (file: string, from: string, to: string): void => {
      const p = join(bad, file);
      const s = readFileSync(p, 'utf8');
      if (!s.includes(from)) throw new Error(`plantio: "${from}" não está em ${file}`);
      writeFileSync(p, s.replace(from, to));
    };
    // janela: a foto dos créditos no capítulo 1
    edit('cap1/chegada.vnr', '@tela tela_01 transicao=esmaecer 500', '@tela tela_20 transicao=esmaecer 500');
    // proibição: a imagem proibida na memória
    edit(
      'cap2/memoria.vnr',
      'CAIO: Só se a gente tiver muita paciência.',
      'CAIO (cansado): Só se a gente tiver muita paciência.',
    );
    // sem espelhar
    edit('cap1/fim1.vnr', '@entra ANA expr=neutra em=esquerda', '@entra ANA expr=neutra em=esquerda espelhar');
    // sequência: a 3ª foto antes da 1ª
    edit('cap3/vitrine.vnr', '@tela tela_12 transicao=esmaecer 500', '@tela tela_14 transicao=esmaecer 500');
    // termo antes da hora (aviso)
    edit(
      'cap1/telhado.vnr',
      '> Do alto, o bairro parecia uma maquete iluminada.',
      '> Do alto, o bairro esperava o eclipse.',
    );
    const planted = await run(bad);
    const rules = planted.json.violacoes.map((v) => v.regra);
    report['(9)'] = { limpoMs: cleanMs, violacoes: planted.json.violacoes.map((v) => `${v.regra}@${v.arquivo}`) };
    expect(planted.code).not.toBe(0);
    for (const r of ['janela', 'proibicao', 'espelho', 'sequencia', 'termo'])
      expect(
        rules.some((x) => x.startsWith(r)),
        `${r} em ${rules.join(', ')}`,
      ).toBe(true);
  });
});
