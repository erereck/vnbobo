/**
 * Build de PRODUÇÃO do editor com os ganchos da I2 aplicados na memória (`F7-I2-hooks.ts`) — o que os roteiros
 * `F7-I2-*.ts` servem — e a medida do peso: o Worker de importação (bruto/gzip), o que a I2 acrescenta ao bundle
 * principal e a varredura "a conversão (núcleo do importador) e os perfis dos jogos NÃO estão no bundle da página".
 *
 * Uso: `node packages/editor/e2e/F7-I2-build.ts [--out <pasta>]` (imprime o JSON da medida).
 *
 * Dono: I2 (F7).
 */
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type InlineConfig } from 'vite';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { editorConfig } from '../vite.config.ts';
import { i2HooksPlugin } from './F7-I2-hooks.ts';
import { EDITOR_DIR, scanBuild } from './support.ts';

export interface I2BuildMeasure {
  outDir: string;
  buildMs: number;
  files: { name: string; bytes: number; gzip: number }[];
  worker: { name: string; bytes: number; gzip: number } | null;
  mainBytes: number;
  mainGzip: number;
  /** Textos que só existem no núcleo de conversão do importador — no bundle da PÁGINA (meta: 0). */
  coreInMain: string[];
  /** Textos internos (tarefa/documento) no build (meta: 0). */
  internal: string[];
}

/** Configuração do build/prévia com os ganchos da I2 (e as opções do servidor de projetos). */
export function i2Config(outDir: string, server?: ProjectServerOptions): InlineConfig {
  const base = editorConfig({ ...(server ? { server } : {}), outDir });
  return {
    ...base,
    plugins: [i2HooksPlugin(), ...(base.plugins ?? [])],
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
  };
}

/** Marcas do núcleo de CONVERSÃO (pipeline do importador): não podem ir para o bundle da página. */
const CORE_MARKS = ['Projeto importado inválido', 'importação cancelada', 'p:sldIdLst', 'ppt/presentation.xml'];

/**
 * Sem os ganchos = o editor de HOJE (a sobreposição da I2 só entra pelo gancho — `src/import/overlays.tsx` não é
 * recolhido): a base para o que a I2 acrescenta ao bundle da página.
 */
function withoutI2(outDir: string): InlineConfig {
  return { ...editorConfig({ outDir }), configFile: false, root: EDITOR_DIR, logLevel: 'warn' };
}

export async function buildI2(
  outDir = mkdtempSync(join(tmpdir(), 'vnbobo-i2-build-')),
  opts: { baseline?: boolean } = {},
): Promise<I2BuildMeasure> {
  const t0 = performance.now();
  await build(opts.baseline ? withoutI2(outDir) : i2Config(outDir));
  const buildMs = performance.now() - t0;
  const dir = join(outDir, 'assets');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((name) => {
      const buf = readFileSync(join(dir, name));
      return { name, bytes: statSync(join(dir, name)).size, gzip: gzipSync(buf, { level: 9 }).length };
    });
  const worker = files.find((f) => f.name.startsWith('import.worker')) ?? null;
  const main = files.filter((f) => !f.name.includes('.worker'));
  const mainText = main.map((f) => readFileSync(join(dir, f.name), 'utf8')).join('\n');
  return {
    outDir,
    buildMs: Math.round(buildMs),
    files,
    worker,
    mainBytes: main.reduce((n, f) => n + f.bytes, 0),
    mainGzip: main.reduce((n, f) => n + f.gzip, 0),
    coreInMain: CORE_MARKS.filter((m) => mainText.includes(m)),
    internal: scanBuild(outDir),
  };
}

if (resolve(process.argv[1] ?? '') === resolve(import.meta.filename)) {
  const i = process.argv.indexOf('--out');
  const out = i >= 0 ? (process.argv[i + 1] as string) : mkdtempSync(join(tmpdir(), 'vnbobo-i2-build-'));
  const m = await buildI2(join(out, 'com-i2'));
  const b = await buildI2(join(out, 'sem-i2'), { baseline: true });
  const short = (x: I2BuildMeasure) => ({ ...x, files: x.files.length });
  console.log(
    JSON.stringify(
      {
        comI2: short(m),
        semI2: short(b),
        acrescimo: { mainBytes: m.mainBytes - b.mainBytes, mainGzip: m.mainGzip - b.mainGzip },
      },
      null,
      2,
    ),
  );
}
