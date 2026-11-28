/**
 * `vnbobo import` com os ORIGINAIS (só na máquina do autor: `it.skipIf` sem `local/games.json`).
 * Grava numa pasta TEMPORÁRIA (nunca em `local/projects/`, que tem a importação completa) e só
 * confere estrutura e números — nada do conteúdo dos jogos entra no repositório.
 * Dono: T11 CLI.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  collectImageRefs,
  imageVariantKey,
  validateImportReport,
  validateProject,
  validateSectionFile,
  type BuildManifest,
  type ImportReport,
} from '@vnbobo/format';
import { vnboboPaths } from '../src/index.ts';
import { CLI_CONFIG, loadProjectDir, readImportMarker } from '../src/config.ts';
import { importCommand, importGame } from '../src/commands/import.ts';
import { buildCommand, buildSite } from '../src/commands/build.ts';
import { coverSlideOrder, findCover, hasCoverContent, imageContent } from '../src/cover.ts';

const real = vnboboPaths();
const HAS_CATALOG = existsSync(real.catalog);
const tmpRoots: string[] = [];
afterAll(() => {
  for (const r of tmpRoots) rmSync(r, { recursive: true, force: true });
});
/** Projetos e sites numa pasta temporária (o cache de assets é o compartilhado de `local/.cache`). */
const tmpPaths = (): typeof real => {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-import-'));
  tmpRoots.push(dir);
  return { ...real, projects: dir, dist: join(dir, '_dist') };
};

/** Player falso mínimo (o bundle real é do T10; aqui só importa o que o build faz com ele). */
function fakePlayer(dir: string): string {
  const p = join(dir, '_player');
  mkdirSync(join(p, 'assets'), { recursive: true });
  writeFileSync(
    join(p, 'index.html'),
    '<!doctype html><html lang="pt-BR"><head><title>x</title><!--vnbobo:head--><script type="module" src="./assets/a.js"></script></head><body></body></html>',
  );
  writeFileSync(join(p, 'assets', 'a.js'), 'console.log(1);\n');
  return p;
}

describe('import com os originais (T11)', () => {
  it.skipIf(!HAS_CATALOG)(
    'import subteste --only ep3:1-20 → pasta subteste.parcial + marcador; o build RECUSA (só publica com allow partial)',
    async () => {
      const paths = tmpPaths();
      const r = await importGame('subteste', { paths, only: 'ep3:1-20' });
      expect(r.written).toBe(true);
      expect(r.partial).toBe(true);
      expect(r.only).toEqual({ ep3: Array.from({ length: 20 }, (_, i) => i + 1) });
      // a parcial NUNCA vai para a pasta da importação completa
      const dir = join(paths.projects, 'subteste.parcial');
      expect(r.outDir).toBe(dir);
      expect(r.folder).toBe('subteste.parcial');
      expect(existsSync(join(paths.projects, 'subteste', 'project.json'))).toBe(false);
      const marker = readImportMarker(dir);
      expect(marker?.game).toBe('subteste');
      expect(marker?.only).toBe('ep3:1-20');
      expect(marker?.selection?.['ep3']).toHaveLength(20);
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as unknown;
      expect(validateProject(project).ok).toBe(true);
      const loaded = loadProjectDir(dir); // valida seções e integridade
      expect(loaded.project.chapters.map((c) => c.id)).toEqual(['ep3']);
      expect(loaded.sections.reduce((n, s) => n + s.slides.length, 0)).toBe(20);
      expect(loaded.integrityErrors).toEqual([]); // sem referência pendente: só o marcador denuncia a parcial
      for (const s of loaded.sections) expect(validateSectionFile(s).ok).toBe(true);
      const report = JSON.parse(readFileSync(join(dir, 'import', 'report.json'), 'utf8')) as ImportReport;
      expect(validateImportReport(report).ok).toBe(true);
      expect(report.flow?.reachable).toBeGreaterThan(0);
      const html = readFileSync(join(dir, 'import', 'report.html'), 'utf8');
      expect(html).toContain('Verificador (fluxo e checagens)');
      expect(html).toContain('O build recusa publicar: importação PARCIAL');
      // nenhum caminho local gravado
      const text = readFileSync(join(dir, 'project.json'), 'utf8');
      expect(text).not.toMatch(/[A-Za-z]:[\\/]{1,2}Users/);

      // build: RECUSA a importação parcial sem tocar na saída (antes da correção, publicava 20 slides)
      const lines: string[] = [];
      const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
      const player = fakePlayer(paths.projects);
      expect(await buildCommand('subteste.parcial', io, { paths, playerDist: player, allow: [] })).toBe(1);
      const t = lines.join('\n');
      expect(t).toContain('importação PARCIAL (--only ep3:1-20 (20 slide(s) de ep3))');
      expect(t).toContain('VNBOBO_BUILD_ALLOW=partial');
      expect(existsSync(join(paths.dist, 'subteste.parcial'))).toBe(false);
      // liberado (conferência local): publica, com nota
      const b = await buildSite('subteste.parcial', { paths, playerDist: player, allow: ['partial'] });
      expect(b.notes.join('\n')).toMatch(/PUBLICADO MESMO ASSIM \(allow partial\)/);
      expect(Object.values(b.manifest.sections).flat().length).toBeGreaterThan(0);
    },
    300_000,
  );

  it.skipIf(!HAS_CATALOG)(
    'import --no-write: converte e relata sem gravar; jogo fora do catálogo = uso errado',
    async () => {
      const paths = tmpPaths();
      const lines: string[] = [];
      const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
      expect(await importCommand('subteste', io, { paths, only: 'menu', write: false })).toBe(0);
      expect(existsSync(join(paths.projects, 'subteste'))).toBe(false);
      expect(existsSync(join(paths.projects, 'subteste.parcial'))).toBe(false);
      const t = lines.join('\n');
      expect(t).toMatch(/NÃO gravado/);
      expect(t).toMatch(/Macros resolvidas: menu 100,0 %/);
      expect(t).toMatch(/Fluxo: \d+ alcançáveis/);
      expect(t).toMatch(/importação PARCIAL/);
      expect(await importCommand('nao-existe', io, { paths })).toBe(2);
      expect(await importCommand('subteste', io, { paths, only: 'ep9:1' })).toBe(2);
    },
    180_000,
  );
});

// Capa da prévia de link nos sites JÁ publicados em `local/dist/<id>` (só lê; nada é gravado).
// Antes: a maior imagem do slide inicial — a vinheta PRETA no SUB TESTE() e no Salve a Pátria.
describe('capa da prévia de link com os jogos reais (T11)', () => {
  const site = (id: string): { project: string; game: string } => ({
    project: join(real.projects, id),
    game: join(real.dist, id, 'game'),
  });
  for (const id of ['subteste', 'salve', 'jantar']) {
    const s = site(id);
    it.skipIf(!existsSync(join(s.project, 'project.json')) || !existsSync(join(s.game, 'build.json')))(
      `${id}: a capa tem conteúdo (não é lisa); a regra antiga é comparada`,
      async () => {
        const loaded = loadProjectDir(s.project);
        const manifest = JSON.parse(readFileSync(join(s.game, 'build.json'), 'utf8')) as BuildManifest;
        const choice = await findCover(loaded.project, loaded.sections, manifest.images, s.game);
        expect(choice.candidate, 'nenhuma capa encontrada').toBeDefined();
        const c = choice.candidate!;
        expect(hasCoverContent(c.content)).toBe(true);
        expect(c.content.stdev).toBeGreaterThanOrEqual(CLI_CONFIG.cover.minStdev);
        expect(choice.examined).toBeLessThanOrEqual(CLI_CONFIG.cover.maxDecodes);
        // a regra antiga (maior imagem do slide inicial): nos jogos com vinheta preta, ela é recusada
        const start = coverSlideOrder(loaded.project, loaded.sections, 1)[0]!;
        let largest: { file: string; area: number } | undefined;
        for (const ref of collectImageRefs(start)) {
          const b = manifest.images[imageVariantKey(ref)];
          if (b?.w && b.h && (!largest || b.w * b.h > largest.area)) largest = { file: b.file, area: b.w * b.h };
        }
        if (largest && largest.file !== c.image.file)
          expect(hasCoverContent(await imageContent(join(s.game, largest.file)))).toBe(false);
      },
      120_000,
    );
  }
});
