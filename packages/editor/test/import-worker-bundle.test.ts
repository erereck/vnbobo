// @vitest-environment node
/**
 * O Worker de importação de PRODUÇÃO (F7, I2): o MESMO empacotamento do editor (`editorConfig` do `vite.config.ts`
 * — o Worker sai do `new Worker(new URL('./import.worker.ts', …))` do `host.ts`) roda num processo filho com um
 * escopo de Worker falso, sobre um `.pptx` SINTÉTICO com um `vbaProject.bin` SINTÉTICO dentro.
 *
 * Por quê: em 18/10 o Worker de produção lia o VBA como "arquivo inválido" EM SILÊNCIO (o `cfb` é UMD e só exporta
 * com `require` definido; o formato de Worker padrão do Vite não define) — a reimportação do SUB no editor saiu sem
 * as zonas de música, e todos os testes em processo (o núcleo pelo código-fonte) passavam. O contorno era o
 * `src/import/worker-env.ts`; a correção de verdade (`worker: { format: 'es' }`, G9) entrou na W13 e o contorno SAIU na
 * W15 (o Worker agora vem de `@vnbobo/importer/core`). Este teste garante: o VBA tem de ser lido no BUNDLE.
 *
 * Também confere o que vai no bundle: nenhum perfil EMBUTIDO dos jogos (o Worker recebe o perfil como dado).
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { hostImport } from '../src/import/host.ts';
import { memoryWriter } from '../src/import/writer.ts';
import { generatePptx, inProcessWorker, syntheticProfile, syntheticVbaBin, withVba } from './import-support.ts';

const EDITOR_DIR = join(import.meta.dirname, '..');
const MODULE = 'ModuloSintetico';
const CODE = `Attribute VB_Name = "${MODULE}"\r\nSub TocarFaixas()\r\n    Dim n As Integer\r\n    n = 1\r\nEnd Sub\r\n`;

const work = mkdtempSync(join(tmpdir(), 'vnbobo-i2-bundle-'));
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

/** Roda o bundle num processo filho (globais só dele) e devolve o que o Worker mandou. */
function runBundle(
  bundle: string,
  pptx: string,
  profile: string,
): Promise<{
  type: string;
  message?: string;
  files: string[];
  vba: string[];
}> {
  const runner = join(work, 'runner.mjs');
  writeFileSync(
    runner,
    [
      "import { openAsBlob, readFileSync } from 'node:fs';",
      "import { pathToFileURL } from 'node:url';",
      'const [bundle, pptx, profileFile] = process.argv.slice(2);',
      'let listener; const files = []; let done;',
      'const finished = new Promise((r) => (done = r));',
      'globalThis.self = {',
      '  postMessage(m) {',
      "    if (m.type === 'asset') queueMicrotask(() => listener({ data: { type: 'ack', seq: m.seq } }));",
      "    else if (m.type === 'file') files.push(m.path);",
      "    else if (m.type === 'done' || m.type === 'error') done(m);",
      '  },',
      '  addEventListener(_t, l) { listener = l; },',
      '};',
      'await import(pathToFileURL(bundle).href);',
      "const file = Object.assign(await openAsBlob(pptx), { name: 'jogo.pptm' });",
      "const profile = JSON.parse(readFileSync(profileFile, 'utf8'));",
      "listener({ data: { type: 'start', options: { projectId: 'p', title: 'P', profile }, sources: [{ chapter: 'cap1', title: 'C1', name: 'jogo.pptm', file }], files: true } });",
      'const m = await finished;',
      "const vba = (m.report?.warnings ?? []).filter((w) => w.code.startsWith('vba')).map((w) => w.message);",
      'console.log(JSON.stringify({ type: m.type, message: m.message, files, vba }));',
    ].join('\n'),
  );
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [runner, bundle, pptx, profile], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('close', (code) => {
      const line = out.trim().split('\n').at(-1) ?? '';
      try {
        resolve(JSON.parse(line));
      } catch {
        reject(new Error(`o Worker empacotado não respondeu (saída ${code}): ${err.slice(0, 2000)}`));
      }
    });
  });
}

describe('Worker de importação de PRODUÇÃO (empacotado como o editor)', () => {
  it(
    'o "pptm" sintético: o VBA é lido no núcleo (código-fonte) e no BUNDLE (import/vba, sem vba.parse)',
    { timeout: 300_000 },
    async () => {
      const pptm = await withVba(
        generatePptx({ slides: 4, seed: 5, audioEvery: 0 }).bytes,
        await syntheticVbaBin(MODULE, CODE),
      );
      const pptmPath = join(work, 'jogo.pptm');
      writeFileSync(pptmPath, pptm);
      const profilePath = join(work, 'perfil.json');
      writeFileSync(profilePath, JSON.stringify(syntheticProfile()));

      // 1) o núcleo pelo código-fonte (o que os outros testes usam): referência
      const target = { projects: new Map<string, Map<string, Uint8Array>>() };
      const w = memoryWriter(target);
      await w.begin('p', 'new');
      const r = await hostImport({
        createWorker: () => inProcessWorker(),
        start: {
          options: { projectId: 'p', title: 'P', profile: syntheticProfile() },
          sources: [
            {
              chapter: 'cap1',
              title: 'C1',
              name: 'jogo.pptm',
              file: new File([pptm as Uint8Array<ArrayBuffer>], 'jogo.pptm'),
            },
          ],
          files: true,
        },
        writer: w,
      }).done;
      expect(r.status).toBe('done');
      await w.finish();
      const ref = [...(target.projects.get('p') ?? new Map()).keys()];
      const refVba = ref.filter((p) => p.startsWith('import/vba/'));
      expect(refVba).toEqual([`import/vba/cap1/${MODULE}.bas`]);

      // 2) o BUNDLE de produção do editor
      const { build } = await import('vite');
      const { editorConfig } = await import('../vite.config.ts');
      const out = join(work, 'build');
      const base = editorConfig({ outDir: out });
      const t0 = performance.now();
      await build({
        ...base,
        configFile: false,
        root: EDITOR_DIR,
        logLevel: 'silent',
        publicDir: false,
        build: {
          ...base.build,
          outDir: out,
          sourcemap: false,
          emptyOutDir: true,
          copyPublicDir: false,
          rollupOptions: { input: join(EDITOR_DIR, 'src', 'import', 'host.ts') },
        },
      });
      const buildMs = Math.round(performance.now() - t0);
      const assets = join(out, 'assets');
      const name = readdirSync(assets).find((f) => /^import\.worker-.*\.js$/.test(f));
      expect(name, 'o Worker de importação saiu do build').toBeDefined();
      const bundle = join(assets, name as string);
      const got = await runBundle(bundle, pptmPath, profilePath);
      expect(got.type).toBe('done');
      expect(got.vba.filter((m) => /não pôde ser lido/.test(m))).toEqual([]);
      expect(got.files.filter((p) => p.startsWith('import/vba/'))).toEqual(refVba);
      expect(got.files.sort()).toEqual(ref.filter((p) => !p.startsWith('assets/')).sort());

      // o bundle: perfil como DADO (nenhum perfil embutido dos jogos) e o peso (registrado no CONTRACT)
      const code = readFileSync(bundle, 'utf8');
      const { BUILTIN_PROFILES } = await import('../../importer/src/profiles/index.ts');
      for (const [id, p] of Object.entries(BUILTIN_PROFILES)) {
        if (id === 'generic') continue;
        for (const s of [p.title, p.description].filter((x): x is string => typeof x === 'string' && x.length > 20))
          expect(code.includes(s) || code.includes(JSON.stringify(s).slice(1, -1)), `perfil ${id} no bundle`).toBe(
            false,
          );
      }
      const gz = gzipSync(Buffer.from(code), { level: 9 }).length;
      expect(gz).toBeLessThan(250 * 1024);
      console.log(`[I2] Worker de importação: ${code.length} B (${gz} B gzip), build ${buildMs} ms`);
    },
  );
});
