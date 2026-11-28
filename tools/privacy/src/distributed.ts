/**
 * O que é DISTRIBUÍDO (PLANO_F7 L1, checklist 9; F7_DESENHO §16): o bundle do editor e o do player como estão no disco
 * (com a data do build no nome do alvo), o editor de AGORA (build de produção na hora), o pacote portátil, o bundle do
 * Worker do importador (montado na hora com o `vite` instalado) e um site publicado SINTÉTICO (construído na hora da
 * fixture `packages/format/fixtures/vn` pelo `buildSite` da CLI). As partes da atualização (U1) usam
 * `scanFiles` (índice do pacote). Tudo em pastas temporárias; nada é gravado no repositório nem em `local/` (fora os
 * relatórios).
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { dirTarget, zipTarget, type Target } from './sources.ts';

/**
 * O zip do `npm run portatil` (relativo à raiz): o de agora; sem ele, o de ANTES do rename (W19 — o VNbobo se chamava
 * Novelo: `local/dist/novelo-editor/Novelo-portatil.zip`), se existir.
 */
export function portableZipRel(root: string): string {
  const now = 'local/dist/vnbobo-editor/VNbobo-portatil.zip';
  const before = 'local/dist/novelo-editor/Novelo-portatil.zip';
  return !existsSync(resolve(root, now)) && existsSync(resolve(root, before)) ? before : now;
}

export interface DistributedItem {
  name: string;
  target?: Target;
  /** Por que não há alvo (não construído, sem `local/`…). */
  note?: string;
  /** Pasta temporária a apagar depois da varredura. */
  cleanup?: string;
}

/** Monta o bundle de PRODUÇÃO do Worker do importador (`src/worker.ts`, minificado) numa pasta temporária. */
export async function buildImporterWorker(root: string): Promise<{ dir: string; bytes: number }> {
  const { build } = await import('vite');
  const importer = resolve(root, 'packages', 'importer');
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-l1-worker-'));
  await build({
    configFile: false,
    logLevel: 'silent',
    root: importer,
    build: {
      outDir: dir,
      emptyOutDir: true,
      minify: true,
      reportCompressedSize: false,
      lib: { entry: join(importer, 'src', 'worker.ts'), formats: ['es'], fileName: 'worker' },
    },
  });
  const t = dirTarget(dir, 'worker');
  return { dir, bytes: t.files.reduce((n, f) => n + f.size, 0) };
}

/**
 * Build de PRODUÇÃO do editor de AGORA (a mesma `editorConfig` do `vite.config.ts` do editor, sem `.map`) numa pasta
 * temporária: o `packages/editor/dist` e o zip portátil podem ser de dias atrás; este é o que o próximo pacote (ou a
 * próxima parte `app` da atualização) levaria — com os Workers (Verificar, importação).
 */
export async function buildEditorNow(root: string): Promise<{ dir: string; bytes: number }> {
  const { build } = await import('vite');
  const editor = resolve(root, 'packages', 'editor');
  const { editorConfig } = (await import(pathToFileURL(join(editor, 'vite.config.ts')).href)) as {
    editorConfig: (o: { outDir: string }) => { build?: Record<string, unknown> } & Record<string, unknown>;
  };
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-l1-editor-'));
  const base = editorConfig({ outDir: dir });
  await build({
    ...base,
    configFile: false,
    root: editor,
    logLevel: 'silent',
    build: { ...base.build, outDir: dir, emptyOutDir: true, sourcemap: false, reportCompressedSize: false },
  });
  const t = dirTarget(dir, 'editor');
  return { dir, bytes: t.files.reduce((n, f) => n + f.size, 0) };
}

/** Constrói um site publicado de exemplo a partir de uma fixture SINTÉTICA (sem nada dos jogos). */
export async function buildSyntheticSite(root: string, fixture = 'vn'): Promise<{ dir: string; site: string }> {
  const { buildSite, vnboboPaths } = await import('@vnbobo/cli');
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-l1-site-'));
  const projects = join(dir, 'projects');
  cpSync(resolve(root, 'packages', 'format', 'fixtures', fixture), join(projects, 'sintetico'), { recursive: true });
  const real = vnboboPaths(root);
  const site = join(dir, 'site');
  const playerDist = resolve(root, 'packages', 'player', 'dist');
  await buildSite('sintetico', {
    paths: { ...real, projects, dist: join(dir, 'dist'), cache: join(dir, 'cache'), fidelity: join(dir, 'fidelity') },
    out: site,
    cacheDir: join(dir, 'cache'),
    ...(existsSync(join(playerDist, 'index.html')) ? { playerDist } : {}),
    siteUrl: 'https://exemplo.invalid/jogo/',
    now: () => new Date('2026-10-18T00:00:00.000Z'),
  });
  return { dir, site };
}

/** Data (AAAA-MM-DD, hora local) do build no disco — o alvo diz de quando é o que foi varrido. */
function builtOn(path: string): string {
  const index = join(path, 'index.html');
  const d = statSync(existsSync(index) ? index : path).mtime;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Os alvos distribuídos que existem nesta máquina (os que faltam vêm com a nota do porquê). */
export async function distributedTargets(
  root: string,
  log: (m: string) => void = () => {},
): Promise<DistributedItem[]> {
  const out: DistributedItem[] = [];
  // os `.map` ficam de fora: o build do site e o pacote portátil não os levam (conferido: 0 `.map` no zip e nos sites)
  for (const [label, rel] of [
    ['editor', 'packages/editor/dist'],
    ['player', 'packages/player/dist'],
  ] as const) {
    const dir = resolve(root, rel);
    const name = `${label} (${rel}${existsSync(dir) ? `, build de ${builtOn(dir)}` : ''}, sem .map)`;
    out.push(
      existsSync(dir)
        ? { name, target: dirTarget(dir, name, [], (p) => p.endsWith('.map')) }
        : { name, note: `não construído (${rel} ausente: npm run build)` },
    );
  }
  try {
    log('construindo o editor de agora (produção)…');
    const e = await buildEditorNow(root);
    out.push({
      name: 'editor de agora',
      target: dirTarget(e.dir, `editor de agora (build de produção, ${e.bytes} B, sem .map)`),
      cleanup: e.dir,
    });
  } catch (err) {
    out.push({ name: 'editor de agora', note: `não construiu: ${(err as Error).message}` });
  }
  const zip = resolve(root, portableZipRel(root));
  out.push(
    existsSync(zip)
      ? { name: 'pacote portátil', target: zipTarget(zip, `pacote portátil (${basename(zip)}, de ${builtOn(zip)})`) }
      : { name: 'pacote portátil', note: 'não montado (npm run portatil)' },
  );
  try {
    log('montando o bundle do Worker do importador…');
    const w = await buildImporterWorker(root);
    out.push({
      name: 'worker do importador',
      target: dirTarget(w.dir, `worker do importador (${w.bytes} B)`),
      cleanup: w.dir,
    });
  } catch (e) {
    out.push({ name: 'worker do importador', note: `não montou: ${(e as Error).message}` });
  }
  try {
    log('construindo o site sintético…');
    const s = await buildSyntheticSite(root);
    out.push({
      name: 'site sintético',
      target: dirTarget(s.site, 'site publicado sintético (fixture vn)'),
      cleanup: s.dir,
    });
  } catch (e) {
    out.push({ name: 'site sintético', note: `não construiu: ${(e as Error).message}` });
  }
  return out;
}

/** Um alvo distribuído que está no DISCO (o relatório só vale se for mais novo que todos). */
export interface DistributedStamp {
  /** Caminho relativo à raiz, com `/`. */
  path: string;
  /** Data da última mudança (o arquivo, ou o arquivo mais novo da pasta, sem `.map`). */
  mtimeMs: number;
  /** sha256 do arquivo, ou da lista `caminho\0sha256` dos arquivos da pasta (sem `.map`). */
  sha256: string;
}

/**
 * Carimbo (data + sha256) de cada alvo distribuído que está no disco: os builds do editor e do player e o pacote
 * portátil (W15, achado de privacidade da AC1: a exportação reaproveitava o relatório de distribuídos do dia sem ver
 * que o zip tinha sido refeito DEPOIS dele).
 */
export function distributedStamps(root: string): DistributedStamp[] {
  const out: DistributedStamp[] = [];
  const hash = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');
  for (const rel of ['packages/editor/dist', 'packages/player/dist']) {
    const dir = resolve(root, rel);
    if (!existsSync(dir)) continue;
    const files = dirTarget(dir, rel, [], (p) => p.endsWith('.map')).files.sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    );
    let mtimeMs = 0;
    const lines: string[] = [];
    for (const f of files) {
      mtimeMs = Math.max(mtimeMs, statSync(join(dir, ...f.path.split('/'))).mtimeMs);
      lines.push(`${f.path}\0${hash(f.read())}`);
    }
    out.push({ path: rel, mtimeMs, sha256: hash(lines.join('\n')) });
  }
  const zipRel = portableZipRel(root);
  const zip = resolve(root, zipRel);
  if (existsSync(zip)) out.push({ path: zipRel, mtimeMs: statSync(zip).mtimeMs, sha256: hash(readFileSync(zip)) });
  return out;
}

/** O relatório de distribuídos ainda vale? Só se nenhum alvo do disco mudou depois dele. */
export function staleStamps(stamps: readonly DistributedStamp[], reportMtimeMs: number): DistributedStamp[] {
  return stamps.filter((s) => s.mtimeMs > reportMtimeMs);
}

/** Texto curto de um carimbo para o checklist: `caminho (sha256 0123456789ab…, 2026-10-22 02:15)`. */
export function stampLabel(s: DistributedStamp): string {
  const d = new Date(s.mtimeMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${s.path} (sha256 ${s.sha256.slice(0, 12)}…, ${when})`;
}

/** Apaga as pastas temporárias dos alvos montados na hora. */
export function cleanupDistributed(items: readonly DistributedItem[]): void {
  for (const i of items) if (i.cleanup) rmSync(i.cleanup, { recursive: true, force: true });
}
