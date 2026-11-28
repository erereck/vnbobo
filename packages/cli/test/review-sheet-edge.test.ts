/**
 * F8.13a no Edge instalado (`channel: 'msedge'`; pulado sem ele): `vnbobo snapshot` e `vnbobo revisao` sobre um projeto
 * SINTÉTICO gerado pelo `vnbobo roteiro` (ANA e CAIO inventados; imagens GERADAS por código — gradiente + ruído, com o
 * canal azul em faixas disjuntas por imagem), tudo com `--dir`/`--cache`/`--out` numa pasta temporária. Critérios do
 * `docs/PLANO_F8.md` (F8.13a):
 *
 * - o snapshot de um slide = o player publicado (`vnbobo build`) no `?still=` (métrica oficial da fidelidade abaixo do
 *   limiar de "igual"); duas execuções = o mesmo PNG; `--celular` = 800×360; `--t` amostra a entrada;
 * - a folha de um capítulo de 300 caixas: cache frio ≤ 60 s, quente ≤ 5 s (o player já construído — o bundle do player
 *   é da engine, não da folha);
 * - cada linha mostra o quadro certo — conferido NAS MINIATURAS (pixels), caixa a caixa, contra o modelo do roteiro:
 *   caixas sobre tela cheia mostram a tela, personagem que saiu não aparece, o palco logo depois de a tela fechar;
 * - os filtros funcionam (no Edge, clicando); o HTML não tem caminho absoluto.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compareImages } from '@vnbobo/fidelity';
import type { Project, SectionFile } from '@vnbobo/format';
import type { Browser } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSite } from '../src/commands/build.ts';
import { main } from '../src/index.ts';
import { vnboboPaths } from '../src/paths.ts';
import { locateProject } from '../src/project-dir.ts';
import { playerIdentity } from '../src/review/sheet/capture.ts';
import { SHEET_CONFIG } from '../src/review/sheet/config.ts';
import { serveStatic, type RunningServer } from '../src/server.ts';
import { capture, makePng, tempRoot } from './roteiro-mundo.ts';

/** Sementes → faixa do azul (`(semente·37 + 0..39) % 256`): mediana ≈ início + 20. */
const SEEDS = { cenario_q: 3, cenario_w: 2, quadro_z: 19, ana: 11, caio: 7 } as const;
type Art = keyof typeof SEEDS;
const MEDIAN: Record<Art, number> = Object.fromEntries(
  Object.entries(SEEDS).map(([k, s]) => [k, ((s * 37) % 256) + 20]),
) as Record<Art, number>;

/** O palco esperado de uma caixa (o modelo do roteiro abaixo). */
interface Expect {
  fundo: 'cenario_q' | 'cenario_w';
  ana: boolean;
  caio: boolean;
  tela: boolean;
  speaker: 'ANA' | 'CAIO' | null;
}

/** Cena 1 (os casos nomeados no critério) + cena 2 (padrão que se repete) = 300 caixas no capítulo. */
function screenplay(): { files: Record<string, string>; expected: Expect[] } {
  const expected: Expect[] = [];
  const st = { fundo: 'cenario_q' as Expect['fundo'], ana: false, caio: false, tela: false };
  const box = (speaker: Expect['speaker'], text: string): string => {
    expected.push({ ...st, speaker });
    return speaker ? `${speaker}: ${text}` : `> ${text}`;
  };
  const a: string[] = ['@cena abertura', '@fundo cenario_q'];
  a.push('@entra ANA expr=exq em=esquerda anim=subir');
  st.ana = true;
  a.push(box('ANA', 'Ola, tudo certo?'));
  a.push('@entra CAIO expr=exw em=direita');
  st.caio = true;
  a.push(box('CAIO', 'Tudo certo por aqui.'));
  a.push('@tela quadro_z');
  st.tela = true;
  a.push(box(null, 'Linha sintetica A.'));
  a.push(box(null, 'Linha sintetica B.'));
  a.push('@tela fim');
  st.tela = false;
  a.push(box('ANA', 'O quadro fechou.'));
  a.push('@sai CAIO');
  st.caio = false;
  a.push(box('CAIO', 'Falo daqui de fora.'));
  a.push('@fundo cenario_w');
  st.fundo = 'cenario_w';
  a.push(box(null, 'Mudamos de lugar.'));
  const first = expected.length;
  const b: string[] = ['@cena parque', '@fundo cenario_q', '@entra ANA expr=exq em=esquerda'];
  st.fundo = 'cenario_q';
  st.ana = true;
  for (let i = 0; i < 300 - first; i++) {
    const k = i % 20;
    if (k === 0 && i > 0) {
      st.fundo = st.fundo === 'cenario_q' ? 'cenario_w' : 'cenario_q';
      b.push(`@fundo ${st.fundo}`);
    }
    if (k === 5) {
      b.push('@entra CAIO expr=exw em=direita');
      st.caio = true;
    }
    if (k === 12) {
      b.push('@sai CAIO');
      st.caio = false;
    }
    if (k === 15) {
      b.push('@tela quadro_z');
      st.tela = true;
    }
    if (k === 17) {
      b.push('@tela fim');
      st.tela = false;
    }
    const who = (['ANA', 'CAIO', null] as const)[i % 3] ?? null;
    b.push(box(who, `Linha sintetica ${i + 1}.`));
  }
  return { files: { 'a.vnr': `${a.join('\n')}\n`, 'b.vnr': `${b.join('\n')}\n` }, expected };
}

/**
 * Folga dos limites de tempo: 1 com VNBOBO_F813A_TEMPO=1 (a medida oficial, máquina livre); 3 no portão comum, em que
 * vários agentes dividem a máquina (os tempos medidos saem no log e vão para o CONTRACT.md).
 */
const SLACK = process.env['VNBOBO_F813A_TEMPO'] ? 1 : 3;

let root = '';
let project = '';
let browser: Browser | null = null;
let site: RunningServer | null = null;
let slides: string[] = [];
let expected: Expect[] = [];
const out = (...p: string[]): string => join(root, ...p);

const run = async (args: string[]): Promise<{ code: number; text: string }> => {
  const io = capture();
  const code = await main(args, io);
  return { code, text: io.text() };
};

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const pngSize = async (p: string): Promise<[number, number]> => {
  const m = await sharp(p).metadata();
  return [m.width ?? 0, m.height ?? 0];
};

/** Mediana do azul num retângulo (frações da imagem). */
async function blueMedian(file: string, fx: number, fy: number, fw: number, fh: number): Promise<number> {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x0 = Math.round(fx * info.width);
  const y0 = Math.round(fy * info.height);
  const w = Math.max(2, Math.round(fw * info.width));
  const h = Math.max(2, Math.round(fh * info.height));
  const v: number[] = [];
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) v.push(data[(y * info.width + x) * info.channels + 2] as number);
  v.sort((p, q) => p - q);
  return v[v.length >> 1] as number;
}

/** A imagem cuja faixa de azul está mais perto da mediana medida. */
function nearest(m: number): Art {
  let best: Art = 'cenario_q';
  for (const k of Object.keys(MEDIAN) as Art[]) if (Math.abs(MEDIAN[k] - m) < Math.abs(MEDIAN[best] - m)) best = k;
  return best;
}

/** O que a miniatura mostra no céu (centro), na vaga da esquerda e na da direita. */
async function readThumb(file: string): Promise<{ sky: Art; left: Art; right: Art }> {
  return {
    sky: nearest(await blueMedian(file, 0.47, 0.1, 0.06, 0.12)),
    left: nearest(await blueMedian(file, 0.23, 0.3, 0.04, 0.1)),
    right: nearest(await blueMedian(file, 0.73, 0.3, 0.04, 0.1)),
  };
}

const want = (e: Expect): { sky: Art; left: Art; right: Art } => ({
  sky: e.tela ? 'quadro_z' : e.fundo,
  left: e.tela ? 'quadro_z' : e.ana ? 'ana' : e.fundo,
  right: e.tela ? 'quadro_z' : e.caio ? 'caio' : e.fundo,
});

describe('vnbobo snapshot / revisao no Edge (F8.13a)', { timeout: 900_000 }, () => {
  beforeAll(async () => {
    try {
      const { chromium } = await import('playwright-core');
      browser = await chromium.launch({ channel: 'msedge', headless: true });
    } catch {
      browser = null;
      return;
    }
    root = tempRoot('revisao');
    const folder = out('roteiro');
    const img = join(folder, 'img');
    mkdirSync(img, { recursive: true });
    await makePng(join(img, 'cenario_q.png'), 960, 540, SEEDS.cenario_q);
    await makePng(join(img, 'cenario_w.png'), 960, 540, SEEDS.cenario_w);
    await makePng(join(img, 'quadro_z.png'), 960, 540, SEEDS.quadro_z);
    await makePng(join(img, 'ana_exq.png'), 300, 500, SEEDS.ana, [40, 30, 220, 470]);
    await makePng(join(img, 'caio_exw.png'), 300, 500, SEEDS.caio, [40, 30, 220, 470]);
    const sp = screenplay();
    expected = sp.expected;
    for (const [name, text] of Object.entries(sp.files)) writeFileSync(join(folder, name), text);
    const cat = await run(['roteiro', folder, '--catalogar', img]);
    expect(cat.code, cat.text).toBe(0);
    project = out('projeto');
    const gen = await run(['roteiro', folder, '--dir', project]);
    expect(gen.code, gen.text).toBe(0);
    const p = JSON.parse(readFileSync(join(project, 'project.json'), 'utf8')) as Project;
    slides = [];
    for (const ch of p.chapters)
      for (const sec of ch.sections)
        for (const s of (JSON.parse(readFileSync(join(project, sec.file), 'utf8')) as SectionFile).slides)
          if (s.line) slides.push(s.id);
    // o player construído (o bundle é da engine: gerado aqui, fora da medida da folha)
    const player = await playerIdentity(vnboboPaths(), () => undefined);
    // o site PUBLICADO, para comparar com o `?still=` do player
    const loc = locateProject(
      { positionals: [], values: { dir: project, out: out('site'), cache: out('cache-site') } },
      { env: {} },
    );
    const built = await buildSite(loc.id, {
      paths: loc.paths,
      ...(loc.out ? { out: loc.out } : {}),
      playerDist: player.dir,
      projectArg: loc.commandArg,
      now: () => new Date('2026-10-26T12:00:00Z'),
      engine: { version: '0.0.0' },
    });
    site = await serveStatic(built.outDir, { port: 0 });
  }, 900_000);

  afterAll(async () => {
    const capped = (p: Promise<unknown> | undefined): Promise<unknown> =>
      Promise.race([p, new Promise((r) => setTimeout(r, 15_000))]);
    await capped(site?.close());
    await capped(browser?.close());
    if (root) rmSync(root, { recursive: true, force: true });
  }, 120_000);

  it('o projeto sintético: 300 caixas no cap1, o modelo do roteiro com uma linha por caixa', (t) => {
    if (!browser) return t.skip();
    expect(slides).toHaveLength(300);
    expect(expected).toHaveLength(300);
  });

  it('snapshot = o player publicado no ?still= (métrica oficial); duas execuções = o mesmo PNG; 1280×720', async (t) => {
    if (!browser || !site) return t.skip();
    for (const n of [2, 3, 6]) {
      const id = slides[n - 1] as string;
      const a = out(`snap-${n}-a.png`);
      const b = out(`snap-${n}-b.png`);
      const ra = await run(['snapshot', '--dir', project, '--slide', id, '--out', a, '--cache', out('cache')]);
      expect(ra.code, ra.text).toBe(0);
      const rb = await run(['snapshot', '--dir', project, '--slide', id, '--out', b, '--cache', out('cache')]);
      expect(rb.code, rb.text).toBe(0);
      expect(await pngSize(a)).toEqual([1280, 720]);
      const A = readFileSync(a);
      const B = readFileSync(b);
      const same = sha(A) === sha(B) || compareImages(A, B).diffPixels === 0;
      expect(same, `caixa ${n}: duas execuções`).toBe(true);
      // o player publicado, aberto à parte no ?still= (entrada assentada)
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(`${site.url}index.html?still=${encodeURIComponent(id)}&mode=end`);
      await page.waitForFunction(() => {
        const w = globalThis as unknown as { __vnbobo?: { screen?(): string } };
        return w.__vnbobo?.screen?.() === 'still';
      });
      await page.evaluate(() => (globalThis as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
      const ref = await page.screenshot({ type: 'png', animations: 'disabled' });
      await ctx.close();
      const cmp = compareImages(A, ref);
      expect(cmp.diff, `caixa ${n}: snapshot × ?still= publicado`).toBeLessThanOrEqual(SHEET_CONFIG.equalDiff);
    }
  });

  it('--celular = 800×360; --slides grava uma pasta; --t amostra a entrada (t=0 ≠ assentada; t grande = assentada)', async (t) => {
    if (!browser) return t.skip();
    const id = slides[0] as string;
    const cel = out('cel.png');
    expect((await run(['snapshot', '--dir', project, '--slide', id, '--celular', '--out', cel])).code).toBe(0);
    expect(await pngSize(cel)).toEqual([800, 360]);
    const dir = out('varios');
    const r = await run(['snapshot', '--dir', project, '--slides', `${slides[0]},${slides[4]}`, '--out', dir]);
    expect(r.code, r.text).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([`${slides[0]}.png`, `${slides[4]}.png`].sort());
    const end = readFileSync(join(dir, `${slides[0]}.png`));
    const t0 = out('t0.png');
    const tBig = out('tbig.png');
    expect((await run(['snapshot', '--dir', project, '--slide', id, '--t', '0', '--out', t0])).code).toBe(0);
    expect((await run(['snapshot', '--dir', project, '--slide', id, '--t', '60000', '--out', tBig])).code).toBe(0);
    // a 1ª caixa: ANA chega com "subir" — no instante 0 ela não está no lugar
    expect(compareImages(readFileSync(t0), end).diff).toBeGreaterThan(SHEET_CONFIG.equalDiff);
    expect(compareImages(readFileSync(tBig), end).diff).toBeLessThanOrEqual(SHEET_CONFIG.equalDiff);
  });

  it('folha de 300 caixas: fria ≤ 60 s, quente ≤ 5 s; cada linha mostra o quadro certo; sem caminho absoluto', async (t) => {
    if (!browser) return t.skip();
    const folha = out('folha');
    const cache = out('cache-folha');
    // o tempo da FOLHA: o total menos o bundle do player (da engine: só é gerado quando as fontes do player mudam —
    // com outros agentes editando o player, pode acontecer no meio do teste; o resumo do comando diz quanto levou)
    const sheetMs = (text: string, total: number): number => total - Number(/player (\d+) ms/.exec(text)?.[1] ?? 0);
    const t0 = performance.now();
    const cold = await run(['revisao', '--dir', project, '--capitulo', 'cap1', '--out', folha, '--cache', cache]);
    const coldMs = sheetMs(cold.text, performance.now() - t0);
    expect(cold.code, cold.text).toBe(0);
    const m = /300 caixa\(s\), (\d+) miniatura\(s\) \((\d+) capturada\(s\), 0 do cache\)/.exec(cold.text);
    expect(m, cold.text).not.toBeNull();
    const thumbs = Number(m?.[1]);
    expect(Number(m?.[2])).toBe(thumbs);
    const t1 = performance.now();
    const hot = await run(['revisao', '--dir', project, '--capitulo', 'cap1', '--out', folha, '--cache', cache]);
    const hotMs = sheetMs(hot.text, performance.now() - t1);
    expect(hot.code, hot.text).toBe(0);
    expect(hot.text).toContain(`(0 capturada(s), ${thumbs} do cache)`);
    console.log(
      `[F8.13a] folha 300 caixas (${thumbs} palcos distintos): fria ${Math.round(coldMs)} ms, quente ${Math.round(hotMs)} ms\n${cold.text}\n${hot.text}`,
    );
    expect(coldMs).toBeLessThanOrEqual(60_000 * SLACK);
    expect(hotMs).toBeLessThanOrEqual(5_000 * SLACK);
    expect(readdirSync(join(cache, 'revisao')).filter((f) => f.endsWith('.jpg'))).toHaveLength(thumbs);
    expect(readdirSync(join(folha, 'miniaturas'))).toHaveLength(thumbs);

    const sheet = JSON.parse(readFileSync(join(folha, 'revisao.json'), 'utf8')) as {
      caixas: {
        n: number;
        slide: string;
        speaker: string | null;
        thumb: string | null;
        stage: { fullscreen: string | null; offstage: boolean; characters: { name: string; covered: boolean }[] };
      }[];
    };
    expect(sheet.caixas.map((c) => c.slide)).toEqual(slides);
    const wrong: string[] = [];
    for (const [i, c] of sheet.caixas.entries()) {
      const e = expected[i] as Expect;
      expect(c.thumb).not.toBeNull();
      const seen = await readThumb(join(folha, c.thumb as string));
      const w = want(e);
      if (seen.sky !== w.sky || seen.left !== w.left || seen.right !== w.right)
        wrong.push(`#${c.n}: viu ${JSON.stringify(seen)}, esperado ${JSON.stringify(w)}`);
      // o resumo do palco (lido do player) bate com o modelo
      expect(c.stage.fullscreen, `#${c.n}`).toBe(e.tela ? 'quadro_z' : null);
      const visible = c.stage.characters.filter((x) => !x.covered).map((x) => x.name);
      expect(visible.sort(), `#${c.n}`).toEqual([
        ...(e.ana && !e.tela ? ['ANA'] : []),
        ...(e.caio && !e.tela ? ['CAIO'] : []),
      ]);
    }
    expect(wrong).toEqual([]);

    // HTML: sem caminho absoluto, só miniaturas relativas
    const html = readFileSync(join(folha, 'index.html'), 'utf8');
    expect(html).not.toContain(root);
    expect(html).not.toContain(root.replace(/\\/g, '/'));
    expect(html).not.toMatch(/[A-Za-z]:[\\/]|file:/);
    expect(existsSync(join(folha, 'miniaturas'))).toBe(true);
  });

  it.skipIf(!process.env['VNBOBO_F813A_PIOR'])(
    'pior caso (opt-in VNBOBO_F813A_PIOR=1): 300 palcos distintos = 300 capturas, fria e quente medidas',
    async (t) => {
      if (!browser) return t.skip();
      // cópia do projeto com uma marca de posição diferente em CADA caixa: nenhuma miniatura se repete
      const pior = out('projeto-pior');
      cpSync(project, pior, { recursive: true });
      const p = JSON.parse(readFileSync(join(project, 'project.json'), 'utf8')) as Project;
      let n = 0;
      for (const ch of p.chapters)
        for (const sec of ch.sections) {
          const j = JSON.parse(readFileSync(join(project, sec.file), 'utf8')) as SectionFile;
          for (const s of j.slides)
            if (s.line)
              (s.objects ??= []).push({
                id: `${s.id}/9999`,
                name: 'Marca',
                kind: 'shape',
                x: (++n * 3) % 900,
                y: 500,
                w: 24,
                h: 24,
                geometry: { preset: 'rect' },
                fill: { type: 'solid', color: '#FF2020' },
              } as never);
          writeFileSync(join(pior, sec.file), JSON.stringify(j));
        }
      const sheetMs = (text: string, total: number): number => total - Number(/player (\d+) ms/.exec(text)?.[1] ?? 0);
      const args = [
        'revisao',
        '--dir',
        pior,
        '--capitulo',
        'cap1',
        '--out',
        out('folha-pior'),
        '--cache',
        out('c-pior'),
      ];
      const t0 = performance.now();
      const cold = await run(args);
      const coldMs = sheetMs(cold.text, performance.now() - t0);
      expect(cold.text).toMatch(/300 miniatura\(s\) \(300 capturada/);
      const t1 = performance.now();
      const hot = await run(args);
      const hotMs = sheetMs(hot.text, performance.now() - t1);
      console.log(
        `[F8.13a] PIOR CASO 300 capturas: fria ${Math.round(coldMs)} ms, quente ${Math.round(hotMs)} ms\n${cold.text}`,
      );
      expect(hotMs).toBeLessThanOrEqual(5_000 * SLACK);
    },
  );

  it('os filtros da folha funcionam no Edge (tela cheia, fora do palco, falante, busca)', async (t) => {
    if (!browser) return t.skip();
    const folha = out('folha');
    if (!existsSync(join(folha, 'index.html'))) return t.skip();
    const full = expected.filter((e) => e.tela).length;
    const off = expected.filter(
      (e) => (e.speaker === 'ANA' && (!e.ana || e.tela)) || (e.speaker === 'CAIO' && (!e.caio || e.tela)),
    ).length;
    const caio = expected.filter((e) => e.speaker === 'CAIO').length;
    expect(full).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(0);
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(join(folha, 'index.html')).href);
    const count = async (): Promise<string> => (await page.textContent('#f-count')) ?? '';
    expect(await count()).toBe('300 de 300');
    await page.click('#f-full');
    expect(await count()).toBe(`${full} de 300`);
    await page.click('#f-full');
    await page.click('#f-off');
    expect(await count()).toBe(`${off} de 300`);
    await page.click('#f-off');
    await page.selectOption('#f-who', 'caio');
    expect(await count()).toBe(`${caio} de 300`);
    await page.selectOption('#f-who', '*');
    await page.fill('#f-q', 'sintetica 7.');
    expect(await count()).toBe('1 de 300');
    await ctx.close();
  });

  it('pela linha de comando (bin num processo filho): snapshot e revisao saem logo depois do resumo, sem pendurar', async (t) => {
    if (!browser) return t.skip();
    const bin = join(import.meta.dirname, '..', 'src', 'bin.ts');
    /** Roda o bin; devolve o código, a parede total e a espera entre a última saída impressa e o fim do processo. */
    const cli = (args: string[]): Promise<{ code: number | null; wallMs: number; tailMs: number; text: string }> =>
      new Promise((res, rej) => {
        const t0 = performance.now();
        let last = t0;
        let text = '';
        const ch = spawn(process.execPath, [bin, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
        const onData = (b: Buffer): void => {
          text += b.toString('utf8');
          last = performance.now();
        };
        ch.stdout.on('data', onData);
        ch.stderr.on('data', onData);
        ch.on('error', rej);
        ch.on('close', (code) => {
          const end = performance.now();
          res({ code, wallMs: end - t0, tailMs: end - last, text });
        });
      });
    const snap = await cli([
      'snapshot',
      '--dir',
      project,
      '--slide',
      slides[0] as string,
      '--out',
      out('bin', 's.png'),
      '--cache',
      out('cache'),
    ]);
    // revisao com cache NOVO: a fria abre o Edge (o caminho do close); a quente não abre nada
    const sheetArgs = [
      'revisao',
      '--dir',
      project,
      '--capitulo',
      'cap1',
      '--out',
      out('bin', 'folha'),
      '--cache',
      out('cache-bin'),
    ];
    const cold = await cli(sheetArgs);
    const hot = await cli(sheetArgs);
    console.log(
      `[F8.13a] bin (parede até sair): snapshot ${Math.round(snap.wallMs)} ms (sai ${Math.round(snap.tailMs)} ms após o resumo); revisao fria ${Math.round(cold.wallMs)} ms (sai ${Math.round(cold.tailMs)} ms após), quente ${Math.round(hot.wallMs)} ms (sai ${Math.round(hot.tailMs)} ms após)`,
    );
    expect(snap.code, snap.text).toBe(0);
    expect(cold.code, cold.text).toBe(0);
    expect(hot.code, hot.text).toBe(0);
    expect(cold.text).toMatch(/300 caixa\(s\), \d+ miniatura\(s\) \(\d+ capturada\(s\), 0 do cache\)/);
    expect(hot.text).toMatch(/\(0 capturada\(s\), \d+ do cache\)/);
    // antes do conserto o teto de 15 s do close segurava o processo: ~15 s entre o resumo e a saída
    expect(snap.tailMs).toBeLessThan(2_000 * SLACK);
    expect(cold.tailMs).toBeLessThan(2_000 * SLACK);
    expect(hot.tailMs).toBeLessThan(2_000 * SLACK);
  });
});
