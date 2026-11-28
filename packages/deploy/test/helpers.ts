/**
 * Apoio dos testes do `@vnbobo/deploy` (D1): site VNbobo SINTÉTICO (nada de conteúdo real — CLAUDE.md #3), pastas
 * temporárias com limpeza, cópia de um site real de `local/dist` (somente leitura: sempre copiado antes) e alvos.
 */
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { GitHubPagesTarget } from '../src/types.ts';

export const ROOT = join(import.meta.dirname, '..', '..', '..');
export const LOCAL_DIST = join(ROOT, 'local', 'dist');

const temps: string[] = [];

/** Pasta temporária (apagada por `cleanTemps`). */
export function tempDir(prefix = 'vnbobo-deploy-'): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

export function cleanTemps(): void {
  while (temps.length) rmSync(temps.pop() as string, { recursive: true, force: true });
}

export function write(dir: string, rel: string, content: string | Uint8Array): void {
  const p = join(dir, ...rel.split('/'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
}

const h8 = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 8);

export interface SyntheticSiteOptions {
  /** Imagens `.webp` (bytes aleatórios — incompressíveis como mídia real). */
  readonly images?: number;
  readonly imageBytes?: number;
  /** Seções (cada uma com `chunks` pedaços). */
  readonly sections?: number;
  readonly chunks?: number;
  /** Semente do texto dos pedaços (mudar = pedaços novos). */
  readonly version?: string;
  /** Nome dos pedaços com hash (`<seção>.<n>.<hash8>.json`, como o B1 vai gravar). */
  readonly hashedChunks?: boolean;
  /** Pedaços retidos de uma versão anterior (caminhos do site) — gravados e listados no `retained.json`. */
  readonly retained?: readonly string[];
  /** Arquivos extras (caminho → conteúdo). */
  readonly extra?: Readonly<Record<string, string | Uint8Array>>;
  /** Sem o kit (`.github/`, `vercel.json`…). */
  readonly noKit?: boolean;
}

export interface SyntheticSite {
  readonly dir: string;
  /** Caminhos dos pedaços citados pelo `build.json`. */
  readonly chunks: readonly string[];
  readonly files: number;
}

/** Gera um site VNbobo SINTÉTICO na pasta (formato `novelo-build/1`, kit de publicação, licenças de fontes). */
export function makeSite(dir: string, options: SyntheticSiteOptions = {}): SyntheticSite {
  const version = options.version ?? 'v1';
  const images: Record<string, { file: string; mime: string; bytes: number }> = {};
  const rng = (n: number, seed: string): Buffer => {
    const out = Buffer.alloc(n);
    let block = createHash('sha256').update(seed).digest();
    for (let i = 0; i < n; i += 32) {
      block.copy(out, i);
      block = createHash('sha256').update(block).digest();
    }
    return out;
  };
  for (let i = 0; i < (options.images ?? 6); i++) {
    const file = `media/img${i}.${h8(`img${i}`)}.webp`;
    const bytes = rng(options.imageBytes ?? 4000, `img${i}`);
    write(dir, `game/${file}`, bytes);
    images[`asset:img${i}`] = { file, mime: 'image/webp', bytes: bytes.length };
  }
  write(dir, 'game/media/musica.m4a', rng(9000, 'musica'));
  const sections: Record<string, string[]> = {};
  const chunks: string[] = [];
  for (let s = 0; s < (options.sections ?? 2); s++) {
    const list: string[] = [];
    for (let c = 0; c < (options.chunks ?? 2); c++) {
      const body = JSON.stringify({
        slides: [{ id: `slide:s${s}c${c}`, texto: `Fala sintética ${s}.${c} ${version}` }],
      });
      const name = options.hashedChunks ? `cap1/sec${s}.${c}.${h8(body)}.json` : `cap1/sec${s}.${c}.json`;
      write(dir, `game/chapters/${name}`, body);
      list.push(`chapters/${name}`);
      chunks.push(`game/chapters/${name}`);
    }
    sections[`cap1/sec${s}`] = list;
  }
  write(dir, 'game/data/tabela.json', JSON.stringify({ linhas: [1, 2, 3] }));
  write(dir, 'game/fonts/fonts.css', '@font-face { font-family: Livre; src: url(livre.woff2); }\n');
  write(dir, 'game/fonts/livre.woff2', rng(3000, 'fonte'));
  write(dir, 'game/fonts/LICENSE-livre.txt', 'Licença livre sintética A.\n');
  write(dir, 'game/fonts/LICENSE-outra.txt', 'Licença livre sintética B.\n');
  write(dir, 'game/cover.abcd1234.jpg', rng(2000, 'capa'));
  write(dir, 'game/project.json', JSON.stringify({ format: 'novelo/1', id: 'teste', title: 'Jogo sintético' }));
  const build = {
    format: 'novelo-build/1',
    projectId: 'teste',
    builtAt: '2026-10-17T12:00:00.000Z',
    engineVersion: '0.0.0',
    images,
    media: { 'asset:musica': { file: 'media/musica.m4a', mime: 'audio/mp4', bytes: 9000 } },
    fontsCss: 'fonts/fonts.css',
    sections,
    chunkSlides: 50,
    tables: { tabela: 'data/tabela.json' },
    totalBytes: 0,
    versao: version,
  };
  write(dir, 'game/build.json', `${JSON.stringify(build, null, 2)}\n`);
  if (options.retained?.length) {
    for (const p of options.retained) write(dir, p, `{"retido":"${p}"}`);
    write(dir, 'game/retained.json', JSON.stringify({ files: options.retained.map((p) => p.slice('game/'.length)) }));
  }
  write(
    dir,
    'index.html',
    '<!doctype html><title>Jogo sintético</title><script type="module" src="./assets/index-a1.js"></script>',
  );
  write(dir, 'assets/index-a1.js', 'console.log("player sintético");\n');
  write(dir, 'sw.js', 'self.addEventListener("fetch", () => {});\n');
  write(dir, 'manifest.webmanifest', '{"name":"Jogo sintético"}');
  write(dir, 'icon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  if (!options.noKit) {
    write(dir, '.nojekyll', '');
    write(dir, '_headers', '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n');
    write(dir, 'vercel.json', '{"headers":[]}\n');
    write(dir, 'PUBLICAR.md', '# Publicar (sintético)\n');
    write(dir, '.github/workflows/deploy.yml', 'name: deploy\n');
  }
  for (const [p, c] of Object.entries(options.extra ?? {})) write(dir, p, c);
  return { dir, chunks, files: countFiles(dir) };
}

export function countFiles(dir: string): number {
  let n = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else n++;
    }
  };
  walk(dir);
  return n;
}

/** Cópia de um site real de `local/dist` (o original nunca é tocado). `null` = não existe nesta máquina. */
export function copyRealSite(name: string): string | null {
  const src = join(LOCAL_DIST, name);
  if (!existsSync(join(src, 'game', 'build.json'))) return null;
  const dst = join(tempDir(`vnbobo-deploy-${name}-`), name);
  cpSync(src, dst, { recursive: true });
  return dst;
}

export const hasRealSite = (name: string): boolean => existsSync(join(LOCAL_DIST, name, 'game', 'build.json'));

export function dirBytes(dir: string): number {
  let n = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else n += statSync(p).size;
    }
  };
  walk(dir);
  return n;
}

export function githubTarget(
  owner: string,
  repo: string,
  siteUrl: string,
  over: Partial<GitHubPagesTarget> = {},
): GitHubPagesTarget {
  return {
    id: 'gh',
    kind: 'github-pages',
    account: `github:${owner}/${repo}`,
    owner,
    repo,
    branch: 'main',
    mode: 'branch',
    history: 'current-only',
    siteUrl,
    ...over,
  };
}

export const randomHex = (n: number): string => randomBytes(n).toString('hex');

/** Medida simples de tempo. */
export const ms = (t0: number): number => Math.round(performance.now() - t0);

/** Grava uma medida (linha JSON) em `local/.cache/w11/D1-medidas.ndjson` — privado, fora do git; nada se não houver `local/`. */
export function recordMeasure(kind: string, data: Record<string, unknown>): void {
  const dir = join(ROOT, 'local', '.cache', 'w11');
  if (!existsSync(join(ROOT, 'local'))) return;
  mkdirSync(dir, { recursive: true });
  const line = `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}\n`;
  writeFileSync(join(dir, 'D1-medidas.ndjson'), line, { flag: 'a' });
}
