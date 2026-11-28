/**
 * P04 (F5 — slide vinculado): `vnbobo build`, prévia, capa, relatório e a guarda sobre o RESOLVIDO
 * (FORMATO §5.3.7). Projetos SINTÉTICOS (`f5-world.ts`: a fixture `vn` enriquecida e 1.000 falas com
 * semente) numa pasta temporária; player falso. Os 3 jogos (só leitura de `local/`, `skipIf`): o
 * resolvido é o MESMO objeto e os pedaços/manifesto da linha de base da W8 saem iguais.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createSlideResolver,
  validateBuildManifest,
  validateSectionFile,
  type BuildManifest,
  type ImportReport,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { planImages } from '@vnbobo/assets';
import { vnboboPaths, type CliIO, type VnboboPaths } from '../src/index.ts';
import { CliError, loadProjectDir, resolveProject, vnStatsLine } from '../src/config.ts';
import { buildSite, chunkSections, publishReplacer, publishedProject } from '../src/commands/build.ts';
import { authorCover, coverSlideOrder } from '../src/cover.ts';
import {
  alsoInText,
  groupVerifyIssues,
  regenerateReport,
  renderCliReportHtml,
  verifyTextLines,
} from '../src/commands/report.ts';
import type { VerifyReport } from '@vnbobo/verify';
import { startPreviewServer } from '../src/server-preview.ts';
import { VN_FIXTURE_ASSET, VN_IMAGES, thousandLines, writeVnProject, writeWorld } from './f5-world.ts';

const NOW = (): Date => new Date('2026-10-16T12:00:00.000Z');
const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function makeRoot(): { root: string; paths: VnboboPaths } {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-f5-'));
  roots.push(root);
  return { root, paths: vnboboPaths(root) };
}

function capture(): CliIO & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l) };
}

/** Player falso mínimo (o bundle real é do player; aqui só importa o que o build faz com os dados). */
function fakePlayer(root: string): string {
  const dir = join(root, 'player-dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html lang="pt-BR"><head><title>x</title><!--vnbobo:head--><script type="module" src="./assets/a.js"></script></head><body></body></html>',
  );
  writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1);\n');
  return dir;
}

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

/** Bytes dos pedaços publicados (`game/chapters/**`) de um build. */
function chunkBytes(gameDir: string, manifest: BuildManifest): { total: number; largest: number } {
  let total = 0;
  let largest = 0;
  for (const files of Object.values(manifest.sections))
    for (const f of files) {
      const b = statSync(join(gameDir, f)).size;
      total += b;
      largest = Math.max(largest, b);
    }
  return { total, largest };
}

const GUARD_TEXT = 'ainda não resolve slides vinculados';

describe('guarda da F5 na CLI (P04)', () => {
  it('ANTES da P04 (validador padrão) o projeto com campos da F5 era RECUSADO com a mensagem da guarda; agora é aceito', async () => {
    const { paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    await writeVnProject(dir);
    // o comportamento de antes desta tarefa = `validateSectionFile(raw)` sem opção (config.ts:416)
    let refused: unknown;
    try {
      loadProjectDir(dir, { f5: 'refuse' });
    } catch (e) {
      refused = e;
    }
    expect(refused).toBeInstanceOf(CliError);
    expect((refused as CliError).issues.join('\n')).toContain(GUARD_TEXT);
    // a guarda do formato continua valendo para quem NÃO resolve (é o seguro do player antigo) — desde o
    // fechamento da F5 (W9) só com `refuse` EXPLÍCITO: o padrão do validador passou a `accept`
    const raw = readJson<unknown>(join(dir, 'chapters/cena/main.json'));
    const v = validateSectionFile(raw, { f5: 'refuse' });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors[0]?.message).toContain(GUARD_TEXT);
    expect(validateSectionFile(raw).ok).toBe(true);
    // agora: aceito, íntegro (a integridade roda sobre o RESOLVIDO)
    const loaded = loadProjectDir(dir);
    expect(loaded.integrityErrors).toEqual([]);
    expect(loaded.sections[0]?.slides.find((s) => s.id === 'cena.s2')?.inherits).toEqual({ from: 'cena.s1' });
  });

  it('herança que não fecha: integridade com erro e o build RECUSA antes de tocar a saída', async () => {
    const { root, paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    await writeVnProject(dir);
    const sec = readJson<SectionFile>(join(dir, 'chapters/cena/main.json'));
    (sec.slides.find((s) => s.id === 'cena.s5') as Slide).inherits = { from: 'cena.s99' };
    writeFileSync(join(dir, 'chapters/cena/main.json'), JSON.stringify(sec));
    const loaded = loadProjectDir(dir);
    expect(loaded.integrityErrors.length).toBeGreaterThan(0);
    await expect(buildSite('vn', { paths, playerDist: fakePlayer(root), now: NOW })).rejects.toThrow(/integridade/);
    expect(existsSync(join(paths.dist, 'vn'))).toBe(false);
    expect(() => resolveProject(loaded.project, loaded.sections)).toThrow(CliError);
  });
});

describe('build sobre o RESOLVIDO (P04)', { timeout: 120_000 }, () => {
  it('fixture vn: todos os sprites/retratos no manifesto, variantes nos tamanhos SOBRESCRITOS; pedaços CRUS', async () => {
    const { root, paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    const { section } = await writeVnProject(dir);
    const io = capture();
    const r = await buildSite('vn', { paths, playerDist: fakePlayer(root), now: NOW, log: io.out });
    const game = join(r.outDir, 'game');
    const manifest = readJson<BuildManifest>(join(game, 'build.json'));
    expect(validateBuildManifest(manifest).ok).toBe(true);
    const I = VN_IMAGES;
    // TODA imagem de personagem (ícone, sprites — inclusive o sem uso) e dos sprites do palco, e o modelo das vagas
    for (const im of Object.values(I)) expect(manifest.images[im.id], im.id).toBeDefined();
    expect(manifest.images[VN_FIXTURE_ASSET]).toBeDefined();
    const size = (id: string): [number, number] => [manifest.images[id]?.w ?? 0, manifest.images[id]?.h ?? 0];
    // pt → px = ×2 (palco 960 → 1920): o sprite da Ana com w/h DOBRADOS no passo 4 (e na fala 5, que herda)
    expect(size(I.spriteA.id)).toEqual([640, 1200]);
    expect(size(I.spriteB.id)).toEqual([320, 600]); // só o tamanho da base
    expect(size(I.pose.id)).toEqual([320, 600]); // Pose ▾ (overrides.image) na caixa do sprite
    // retratos na vaga (80×80 pt) pela fala: ícone da Ana, expressão "feliz", ícone do Beto
    expect(size(I.iconA.id)).toEqual([160, 160]);
    expect(size(I.feliz.id)).toEqual([160, 160]);
    expect(size(I.iconB.id)).toEqual([160, 160]);
    // sprite de personagem sem uso: publicado com o teto do palco inteiro (não amplia: fica 512×512)
    expect(size(I.bravo.id)).toEqual([512, 512]);
    // o pedaço publicado continua com os slides CRUS (o player resolve)
    const chunk = readJson<SectionFile>(join(game, manifest.sections['cena/main']?.[0] ?? ''));
    expect(chunk.slides.map((s) => s.id)).toEqual(section.slides.map((s) => s.id));
    expect(JSON.parse(JSON.stringify(chunk.slides))).toEqual(JSON.parse(JSON.stringify(section.slides)));
    expect(chunk.slides.find((s) => s.id === 'cena.s4')?.overrides).toEqual({
      'cena.s1/2': { x: 320, w: 320, h: 600 },
    });
    expect(chunk.slides.find((s) => s.id === 'cena.s2')?.objects).toEqual([]);
    // camada de VN contada (e impressa no log do build)
    expect(r.vn).toMatchObject({
      slides: 12,
      linked: 8,
      lines: 10,
      steps: 1,
      layouts: 4,
      layoutsUsed: 4,
      characters: 2,
    });
    expect(r.vn.maxDepth).toBe(2);
    expect(io.lines.some((l) => l.startsWith('Camada de VN: 8 de 12 slides vinculados'))).toBe(true);
    expect(r.timings.resolve).toBeGreaterThanOrEqual(0);
    // `project.json` publicado: layouts e personagens vão; nada de `origin` nos objetos dos layouts
    const pub = readJson<Project>(join(game, 'project.json'));
    expect(pub.layouts?.map((l) => l.id)).toEqual(['fala', 'nvl', 'chat', 'balao']);
    expect(pub.characters.map((c) => c.id)).toEqual(['ana', 'beto']);
  });

  it('o mesmo projeto num consumidor que NÃO resolve planejaria errado (o que a P04 corrige)', async () => {
    const { paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    await writeVnProject(dir);
    const loaded = loadProjectDir(dir);
    const resolved = planImages(loaded.project, loaded.sections);
    // "consumidor antigo": só os objetos próprios de cada slide (os campos da F5 ignorados)
    const strip = (s: Slide): Slide => {
      const { inherits: _i, line: _l, overrides: _o, removed: _r, layout: _y, ...rest } = s;
      return rest as Slide;
    };
    const naive = planImages(
      { ...loaded.project, layouts: [] },
      loaded.sections.map((sec) => ({ ...sec, slides: sec.slides.map(strip) })),
    );
    const max = (p: typeof resolved, id: string) => p.requests.find((x) => x.asset === id)?.maxPx;
    expect(max(resolved, VN_IMAGES.spriteA.id)).toEqual({ w: 640, h: 1200 });
    expect(max(naive, VN_IMAGES.spriteA.id)).toEqual({ w: 320, h: 600 }); // borrado na pose dobrada
    expect(naive.unplaced).toContain(VN_IMAGES.pose.id); // pose e retratos "sem uso" (palco inteiro)
    expect(resolved.unplaced).toEqual([VN_IMAGES.bravo.id]);
    expect(resolved.unresolved).toEqual([]);
  });

  it('projeto sintético de 1.000 falas: constrói; pedaços publicados ≥ 5× menores que os slides copiados', async () => {
    const { root, paths } = makeRoot();
    const world = thousandLines();
    expect(world.counts).toEqual({ lines: 1000, bases: 10, linked: 990, nvl: 300 });
    const dir = join(paths.projects, 'mil');
    await writeWorld(dir, world.project, world.section, world.images);
    const loaded = loadProjectDir(dir);
    expect(loaded.integrityErrors).toEqual([]);
    const r = await buildSite('mil', { paths, playerDist: fakePlayer(root), now: NOW });
    const game = join(r.outDir, 'game');
    expect(r.vn).toMatchObject({ slides: 1000, linked: 990, lines: 1000, bases: 300, maxDepth: 30, layoutsUsed: 2 });
    expect(Object.keys(r.manifest.images).sort()).toEqual(world.images.map((i) => i.id).sort());
    const linked = chunkBytes(game, r.manifest);
    // o MESMO projeto com cada slide COPIADO (o resolvido gravado como slide comum: palco, vagas e
    // a máquina de escrever em cada slide), publicado pelas MESMAS funções
    const copied = resolveProject(loaded.project, loaded.sections).sections;
    let copiedTotal = 0;
    let copiedLargest = 0;
    for (const c of chunkSections(loaded.project, copied).chunks) {
      const b = Buffer.byteLength(JSON.stringify(c.doc, publishReplacer));
      copiedTotal += b;
      copiedLargest = Math.max(copiedLargest, b);
    }
    const ratio = copiedTotal / linked.total;
    console.log(
      `[P04] 1.000 falas: pedaços ${(linked.total / 1e3).toFixed(0)} KB (maior ${(linked.largest / 1e3).toFixed(1)} KB) × copiados ${(copiedTotal / 1e3).toFixed(0)} KB (maior ${(copiedLargest / 1e3).toFixed(1)} KB) = ${ratio.toFixed(1)}×; resolver ${r.timings.resolve.toFixed(0)} ms, total ${r.timings.total.toFixed(0)} ms`,
    );
    expect(ratio).toBeGreaterThanOrEqual(5);
    expect(copiedLargest / linked.largest).toBeGreaterThanOrEqual(5);
  });
});

describe('prévia, capa e relatório sobre o RESOLVIDO (P04)', { timeout: 60_000 }, () => {
  it('prévia: aceita F5, serve os pedaços CRUS e o manifesto com o plano RESOLVIDO', async () => {
    const { paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    const { section } = await writeVnProject(dir);
    const s = await startPreviewServer('vn', { paths, player: 'none', port: 0 });
    try {
      const base = `${s.url}game/`;
      const manifest = (await (await fetch(`${base}build.json`)).json()) as BuildManifest;
      expect(validateBuildManifest(manifest).ok).toBe(true);
      for (const im of Object.values(VN_IMAGES)) expect(manifest.images[im.id], im.id).toBeDefined();
      expect([manifest.images[VN_IMAGES.spriteA.id]?.w, manifest.images[VN_IMAGES.spriteA.id]?.h]).toEqual([640, 1200]);
      const chunk = (await (await fetch(`${base}${manifest.sections['cena/main']?.[0]}`)).json()) as SectionFile;
      expect(chunk.slides.find((x) => x.id === 'cena.s2')?.inherits).toEqual({ from: 'cena.s1' });
      expect(JSON.parse(JSON.stringify(chunk.slides))).toEqual(JSON.parse(JSON.stringify(section.slides)));
      // a variante da pose sobrescrita é gerada sob demanda
      const v = await fetch(`${base}${manifest.images[VN_IMAGES.pose.id]?.file}`);
      expect(v.status).toBe(200);
      expect(v.headers.get('content-type')).toMatch(/^image\//);
    } finally {
      await s.close();
    }
  });

  it('capa: o slide vinculado SEM objetos próprios mostra (e oferece) a imagem HERDADA', async () => {
    const { paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    await writeVnProject(dir);
    const { project, sections } = loadProjectDir(dir);
    const images: BuildManifest['images'] = {
      [VN_IMAGES.spriteA.id]: { file: 'media/a.webp', mime: 'image/webp', bytes: 10, w: 640, h: 1200 },
    };
    const cover = authorCover({ ...project, cover: { slide: 'cena.s5' } }, sections, images);
    expect(cover?.key).toBe(VN_IMAGES.spriteA.id); // herdado de cena.s1 pela cadeia s5 → s4 → s1
    const order = coverSlideOrder(project, sections);
    const s2 = order.find((x) => x.id === 'cena.s2');
    expect(s2?.objects.some((o) => o.id === 'cena.s1/2')).toBe(true);
    expect(s2?.inherits).toBeUndefined(); // é o RESOLVIDO (sem campos da F5)
  });

  it('report conta slides vinculados, layouts e falas (terminal e HTML)', async () => {
    const { paths } = makeRoot();
    const dir = join(paths.projects, 'vn');
    await writeVnProject(dir);
    const report: ImportReport = {
      format: 'novelo-import-report/1',
      projectId: 'vn',
      generatedAt: NOW().toISOString(),
      importerVersion: '0.0.0',
      profile: 'generic',
      durationMs: 1,
      sources: [],
      chapters: [],
      warnings: [],
      macros: [],
      unresolved: [],
      fonts: [],
      weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
    };
    mkdirSync(join(dir, 'import'), { recursive: true });
    writeFileSync(join(dir, 'import', 'report.json'), JSON.stringify(report));
    const io = capture();
    const r = await regenerateReport('vn', io, { paths, now: NOW });
    expect(r.vn).toMatchObject({ linked: 8, lines: 10, layouts: 4, layoutsUsed: 4, characters: 2, bases: 5 });
    const line = vnStatsLine(r.vn as NonNullable<typeof r.vn>);
    expect(line).toContain('8 de 12 slides vinculados');
    expect(line).toContain('10 fala(s)');
    expect(line).toContain('4 layout(s) (adv, nvl, chat, balloon), 4 em uso');
    const html = readFileSync(join(dir, 'import', 'report.html'), 'utf8');
    expect(html).toContain('Camada de visual novel (slide vinculado)');
    expect(html).toContain('adv ×1, nvl ×1, chat ×1, balloon ×1');
    // projeto sem nada da F5: a frase de "nenhum"
    expect(
      renderCliReportHtml(report, {
        vn: { ...r.vn!, linked: 0, lines: 0, layouts: 0, overrides: 0, removed: 0, characters: 0, byBehavior: {} },
      }),
    ).toContain('Nenhum slide vinculado');
  });

  it('achado de objeto herdado sai UMA vez com "também em N slides" (VerifyIssue.alsoIn, P03) no terminal e no HTML', () => {
    const alsoIn = ['cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6'];
    const verify = {
      summary: { generatedAt: NOW().toISOString(), reachable: 12, unreachable: [], deadEnds: [], deadLinks: [] },
      issues: [
        {
          code: 'vn.worldPoseVsOverride',
          severity: 'error',
          slideId: 'cena.s1',
          objectId: 'cena.s1/2',
          message: 'setPos do mundo num sprite com pose sobrescrita',
          alsoIn,
        },
      ],
    } as unknown as VerifyReport;
    const groups = groupVerifyIssues(verify.issues);
    expect(groups[0]?.items[0]?.alsoIn).toEqual(alsoIn);
    expect(alsoInText(alsoIn)).toBe(' (também em 5 slide(s): cena.s2, cena.s3, cena.s4, …)');
    expect(alsoInText(undefined)).toBe('');
    const text = verifyTextLines(verify).join('\n');
    expect(text).toContain('cena.s1/2: setPos do mundo num sprite com pose sobrescrita (também em 5 slide(s)');
    const html = renderCliReportHtml(
      {
        format: 'novelo-import-report/1',
        projectId: 'vn',
        generatedAt: NOW().toISOString(),
        importerVersion: '0.0.0',
        profile: 'generic',
        durationMs: 1,
        sources: [],
        chapters: [],
        warnings: [],
        macros: [],
        unresolved: [],
        fonts: [],
        weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
      },
      { verify },
    );
    expect(html).toContain('também em 5 slide(s): cena.s2, cena.s3, cena.s4, cena.s5, cena.s6)');
  });

  it('publishedProject: objetos dos LAYOUTS sem o rastro de importação (`origin`)', async () => {
    const { project } = await (async () => {
      const { paths } = makeRoot();
      const dir = join(paths.projects, 'vn');
      return writeVnProject(dir);
    })();
    const fala = project.layouts?.[0];
    const first = fala?.objects?.[0];
    if (first) first.origin = { name: 'Retângulo 4', macro: 'PassarDlg' } as never;
    const pub = publishedProject(project);
    expect(JSON.stringify(pub.layouts)).not.toContain('"origin"');
    expect(first?.origin).toBeDefined(); // o projeto (local) continua completo
  });
});

// ---------------------------------------------------------------------------
// Os 3 jogos importados (só leitura de `local/`): nada muda
// ---------------------------------------------------------------------------

const real = vnboboPaths();
const GAMES = ['subteste', 'salve', 'jantar'] as const;

/** O projeto não mudou depois do build da linha de base (senão a comparação não vale). */
function baselineValid(id: string): boolean {
  const dir = join(real.projects, id);
  const manifest = join(real.dist, id, 'game', 'build.json');
  if (!existsSync(join(dir, 'project.json')) || !existsSync(manifest)) return false;
  const built = statSync(manifest).mtimeMs;
  const newest = (p: string): number => {
    const st = statSync(p);
    if (!st.isDirectory()) return st.mtimeMs;
    return Math.max(st.mtimeMs, ...readdirSync(p).map((e) => newest(join(p, e))));
  };
  return newest(join(dir, 'project.json')) < built && newest(join(dir, 'chapters')) < built;
}

const hasProject = (id: string): boolean => existsSync(join(real.projects, id, 'project.json'));

describe(
  'os 3 jogos importados: o resolvido é o MESMO objeto e o publicado não muda (P04)',
  { timeout: 180_000 },
  () => {
    for (const id of GAMES) {
      it.skipIf(!hasProject(id))(`${id}: 0 cópias (o resolvido é o slide cru), nada no cache do resolvedor`, () => {
        const loaded = loadProjectDir(join(real.projects, id));
        const t0 = performance.now();
        const r = resolveProject(loaded.project, loaded.sections);
        const ms = performance.now() - t0;
        // sem nenhum campo da F5: as MESMAS seções (referência) — nada a jusante (plano, mídia, capa, pedaços) muda
        expect(r.sections.every((s, k) => s === loaded.sections[k])).toBe(true);
        expect(r.stats).toMatchObject({ linked: 0, lines: 0, layouts: 0, overrides: 0, removed: 0 });
        const byId = new Map(loaded.sections.flatMap((s) => s.slides).map((s) => [s.id, s]));
        const resolver = createSlideResolver((x) => byId.get(x));
        let same = 0;
        for (const s of byId.values()) if (resolver.resolve(loaded.project, s.id).slide === s) same++;
        expect(same).toBe(byId.size);
        expect(resolver.size).toBe(0);
        const t1 = performance.now();
        const plan = planImages(loaded.project, loaded.sections);
        const planMs = performance.now() - t1;
        expect(plan.unresolved).toEqual([]);
        console.log(
          `[P04] ${id}: ${byId.size} slides, resolveProject ${ms.toFixed(1)} ms, plano ${planMs.toFixed(0)} ms (${plan.requests.length} variantes)`,
        );
      });

      // a linha de base só vale enquanto o projeto não mudou depois do site da W8 (reimportação = outra base)
      it.skipIf(!baselineValid(id))(
        `${id}: pedaços byte a byte iguais aos do site da linha de base; mesmas variantes`,
        () => {
          const loaded = loadProjectDir(join(real.projects, id));
          const dist = join(real.dist, id, 'game');
          const manifest = readJson<BuildManifest>(join(dist, 'build.json'));
          const { chunks } = chunkSections(loaded.project, resolveProject(loaded.project, loaded.sections).sections);
          for (const c of chunks)
            expect(JSON.stringify(c.doc, publishReplacer), c.file).toBe(readFileSync(join(dist, c.file), 'utf8'));
          const plan = planImages(loaded.project, loaded.sections);
          expect(plan.requests.map((x) => x.key).sort()).toEqual(Object.keys(manifest.images).sort());
        },
      );
    }
  },
);
