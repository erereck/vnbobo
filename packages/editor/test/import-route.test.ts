// @vitest-environment node
/**
 * IMPORTAR NO EDITOR (F7, I2) — a gravação: rota `dev/import-route.ts` pelo HTTP do servidor local de verdade
 * (`createProjectMiddleware` com a rota em `routes`), o escritor do editor (`serverWriter`) e o hospedeiro do Worker
 * (`hostImport`) com o Worker da I1 EM PROCESSO, sobre o `.pptx` SINTÉTICO do gerador da I1.
 *
 * Confere (PLANO_F7 I2): (b) o projeto gravado pelo editor = o da entrada Node da CLI (`importProject` com `outDir`)
 * arquivo por arquivo, menos a data/duração do relatório; (c) falha injetada em CADA passo da gravação (e da troca da
 * reimportação) → nenhuma pasta de projeto pela metade (o antigo inteiro ou nada); (d) reimportação mantém
 * `editor.json`, `patches/` e os assets que já existiam, reaplica `patches/editor.json`; `owned` recusa com
 * "Importar como cópia"; (e) a guarda recusa pasta com `.pptm`/`Data/` (e o arquivo fica intacto); guardas de escrita
 * (403 sem o cabeçalho, caminhos fora do projeto, hash errado, conteúdo inválido, limites).
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serializeDocument, validateProject, validateSectionFile, type PatchFile } from '@vnbobo/format';
import { importProject as importNode } from '@vnbobo/importer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eachLimited, unsafeDestination, workDirsIn, type ImportFsOps } from '../dev/import-route.ts';
import { hostImport } from '../src/import/host.ts';
import { IMPORT_API, type ProjectImportInfo } from '../src/import/protocol.ts';
import { ImportRefusedError, serverWriter } from '../src/import/writer.ts';
import {
  NOW_ISO,
  fileOf,
  fingerprintDir,
  generateDataDir,
  generatePptx,
  inProcessWorker,
  sha256File,
  startImportServer,
  syntheticProfile,
  type ImportServer,
} from './import-support.ts';

const GEN = generatePptx({ slides: 14, seed: 72, audioEvery: 5, audioBytes: 8 * 1024 });
const GEN2 = generatePptx({ slides: 6, seed: 73, imageEvery: 2 });
const DATA = generateDataDir(72, 4);
const PROFILE = syntheticProfile();
const BUILTINS = async (): Promise<Record<string, unknown>> => ({ sintetico: PROFILE });

const META = (uid = '01J000000000000000000000AA'): string =>
  serializeDocument({ editedBy: 'novelo-editor', version: 1, uid, state: 'migrating' });

interface ViaOptions {
  id: string;
  mode?: 'new' | 'reimport';
  title?: string;
  patches?: PatchFile[];
  /** Grava `editor.json` (importação nova). Padrão true. */
  meta?: boolean;
  slides?: Uint8Array;
}

/** A importação como o editor faz: começar → Worker + escritor → `editor.json` → terminar. */
async function importVia(server: ImportServer, o: ViaOptions) {
  const mode = o.mode ?? 'new';
  const writer = serverWriter(server.fetcher);
  const { have } = await writer.begin(o.id, mode);
  const run = hostImport({
    createWorker: () => inProcessWorker(),
    start: {
      options: {
        projectId: o.id,
        title: o.title ?? 'Jogo Sintético',
        profile: PROFILE,
        nowIso: NOW_ISO,
        ...(o.patches ? { patches: o.patches } : {}),
      },
      sources: [
        { chapter: 'cap1', title: 'Capítulo 1', name: 'jogo.pptx', file: fileOf(o.slides ?? GEN.bytes, 'jogo.pptx') },
      ],
      data: {
        name: 'Data',
        files: Object.entries(DATA).map(([path, b]) => ({ path, file: fileOf(b, path.split('/').at(-1) as string) })),
      },
      files: true,
    },
    writer,
    have,
  });
  const r = await run.done;
  if (r.status !== 'done') {
    await writer.abort();
    throw new Error(`importação: ${r.status} ${'message' in r ? r.message : ''}`);
  }
  try {
    if (mode === 'new' && o.meta !== false) await writer.putText('editor.json', META());
    const finish = await writer.finish();
    return { finish, host: r.host, report: r.report };
  } catch (e) {
    await writer.abort();
    throw e;
  }
}

const noDuration = (t: string): string =>
  t
    .replace(/"durationMs": \d+/g, '"durationMs": 0')
    .replace(/"generatedAt": "[^"]+"/g, '"generatedAt": "X"')
    .replace(/[\d.,]+ ms</g, '0 ms<');

let server: ImportServer;
let work: string;

beforeAll(async () => {
  server = await startImportServer({ builtinProfiles: BUILTINS });
  work = mkdtempSync(join(tmpdir(), 'vnbobo-i2-work-'));
});
afterAll(async () => {
  await server.close();
  rmSync(work, { recursive: true, force: true });
});

describe('Importar no editor — gravação pela rota (I2)', () => {
  it(
    '(b) o projeto gravado pelo editor = o da entrada Node da CLI, arquivo por arquivo (menos data/duração)',
    { timeout: 120_000 },
    async () => {
      const r = await importVia(server, { id: 'sintetico' });
      expect(r.finish).toMatchObject({ id: 'sintetico', mode: 'new', kept: 0 });
      const dir = join(server.root, 'sintetico');
      // a mesma importação pela entrada Node (a que a CLI usa), gravando com `outDir`
      const src = join(work, 'orig');
      mkdirSync(join(src, 'Data', 'Icones'), { recursive: true });
      writeFileSync(join(src, 'jogo.pptx'), GEN.bytes);
      for (const [p, b] of Object.entries(DATA)) {
        mkdirSync(join(src, 'Data', ...p.split('/').slice(0, -1)), { recursive: true });
        writeFileSync(join(src, 'Data', ...p.split('/')), b);
      }
      const cliOut = join(work, 'cli', 'sintetico');
      await importNode({
        projectId: 'sintetico',
        title: 'Jogo Sintético',
        sources: [{ chapter: 'cap1', title: 'Capítulo 1', file: join(src, 'jogo.pptx') }],
        dataDir: join(src, 'Data'),
        outDir: cliOut,
        profile: PROFILE,
        write: true,
        now: () => new Date(NOW_ISO),
      });
      const editor = fingerprintDir(dir);
      const cli = fingerprintDir(cliOut);
      expect(
        Object.keys(editor)
          .filter((k) => k !== 'editor.json')
          .sort(),
      ).toEqual(Object.keys(cli).sort());
      for (const rel of Object.keys(cli)) {
        if (rel.startsWith('import/report.')) {
          expect(noDuration(readFileSync(join(dir, rel), 'utf8')), rel).toBe(
            noDuration(readFileSync(join(cliOut, rel), 'utf8')),
          );
        } else expect(editor[rel], rel).toBe(cli[rel]);
      }
      // válido, "em migração", sem pasta de trabalho sobrando
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as unknown;
      expect(validateProject(project).ok).toBe(true);
      for (const f of readdirSync(join(dir, 'chapters', 'cap1')))
        expect(
          validateSectionFile(JSON.parse(readFileSync(join(dir, 'chapters', 'cap1', f), 'utf8')), { f5: 'accept' }).ok,
        ).toBe(true);
      expect(JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8'))).toMatchObject({ state: 'migrating' });
      expect(await workDirsIn(server.root)).toEqual([]);
      // aparece na lista de projetos (importado, em migração)
      const list = (await (await server.fetcher('/__vnbobo/api/projects')).json()) as { id: string; editor?: string }[];
      expect(list.find((p) => p.id === 'sintetico')).toMatchObject({ editor: 'migrating', imported: true });
    },
  );

  it('recusa sem o cabeçalho do editor (403), na raiz dos exemplos, caminhos fora do projeto e conteúdo inválido', async () => {
    const post = (path: string, body: unknown, headers: Record<string, string> = { 'X-VNbobo-Editor': '1' }) =>
      server.fetcher(`${IMPORT_API}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
    expect((await post('/local/begin', { id: 'x1', mode: 'new' }, {})).status).toBe(403);
    expect(
      (await post('/local/begin', { id: 'x1', mode: 'new' }, { 'X-VNbobo-Editor': '1', Origin: 'http://outro.site' }))
        .status,
    ).toBe(403);
    expect((await post('/fixture/begin', { id: 'x1', mode: 'new' })).status).toBe(404);
    expect((await post('/local/begin', { id: '../x', mode: 'new' })).status).toBe(400);
    expect((await post('/local/begin', { id: 'x1', mode: 'outro' })).status).toBe(400);
    const begin = await post('/local/begin', { id: 'x1', mode: 'new' });
    expect(begin.status).toBe(200);
    const { token } = (await begin.json()) as { token: string };
    const put = (rel: string, body: BodyInit, headers: Record<string, string> = { 'X-VNbobo-Editor': '1' }) =>
      server.fetcher(`${IMPORT_API}/local/${token}/file/${rel}`, { method: 'PUT', headers, body });
    expect((await put('project.json', '{}', {})).status).toBe(403);
    for (const bad of [
      'patches/editor.json',
      'scripts/a.ts',
      'import/x.pptm',
      'jogo.pptm',
      'Data/x.lab',
      'editor.json.tmp',
    ])
      expect((await put(bad, '{}')).status, bad).toBe(403);
    expect((await put('chapters/%2E%2E/x.json', '{}')).status).toBe(403);
    // asset: o nome é o SHA-256 dos bytes; extensão de apresentação nunca
    expect((await put('assets/0123456789abcdef.png', new Uint8Array([1, 2, 3]))).status).toBe(422);
    expect((await put('assets/0123456789abcdef.pptm', new Uint8Array([1, 2, 3]))).status).toBe(403);
    // texto: JSON válido pelo destino
    expect((await put('project.json', '{"format":"novelo/1"}')).status).toBe(422);
    expect((await put('chapters/cap1/a.json', 'não é json')).status).toBe(422);
    expect(
      (await put('editor.json', serializeDocument({ editedBy: 'novelo-editor', version: 1, uid: 'u', state: 'owned' })))
        .status,
    ).toBe(422);
    // terminar sem o projeto = incompleto; nada aparece
    const fin = await post(`/local/${token}/finish`, {});
    expect(fin.status).toBe(409);
    expect(((await fin.json()) as { code: string }).code).toBe('incomplete');
    expect(readdirSync(server.root)).not.toContain('x1');
    expect((await post(`/local/${token}/abort`, {})).status).toBe(204);
    expect(await workDirsIn(server.root)).toEqual([]);
    expect((await post(`/local/${token}/finish`, {})).status).toBe(404);
  });

  it('limite por arquivo (mídia em fluxo e texto) responde 413 sem gravar', async () => {
    const small = await startImportServer({ builtinProfiles: BUILTINS, maxFileBytes: 1024, maxTextBytes: 512 });
    try {
      const writer = serverWriter(small.fetcher);
      await writer.begin('grande', 'new');
      const big = new Uint8Array(4096).fill(7);
      const { createHash } = await import('node:crypto');
      const id = createHash('sha256').update(big).digest('hex').slice(0, 16);
      await expect(writer.putAsset(id, 'png', big)).rejects.toThrow(/512 MiB|grande/);
      await expect(writer.putText('data/t.json', JSON.stringify({ x: 'y'.repeat(600) }))).rejects.toThrow(/grande/);
      await writer.abort();
      expect(await workDirsIn(small.root)).toEqual([]);
    } finally {
      await small.close();
    }
  });

  it('já existe → recusa com um nome livre; projeto ocupado → "já está sendo importado"', async () => {
    const w1 = serverWriter(server.fetcher);
    const e = await w1.begin('sintetico', 'new').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ImportRefusedError);
    expect((e as ImportRefusedError).refusal).toMatchObject({ code: 'exists', suggestion: 'sintetico-2' });
    const a = serverWriter(server.fetcher);
    await a.begin('ocupado', 'new');
    const b = await serverWriter(server.fetcher)
      .begin('ocupado', 'new')
      .catch((x: unknown) => x);
    expect((b as ImportRefusedError).refusal.code).toBe('busy');
    await a.abort();
  });

  it('(e) a guarda recusa pasta de projetos com um .pptm ou uma Data/ do jogo — e o arquivo continua intacto', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vnbobo-i2-unsafe-'));
    const pptm = join(root, 'Jogo.pptm');
    writeFileSync(pptm, GEN2.bytes);
    const before = { sha: sha256File(pptm), m: readFileSync(pptm).length };
    const s = await startImportServer({ builtinProfiles: BUILTINS }, { root });
    try {
      const e = await serverWriter(s.fetcher)
        .begin('novo', 'new')
        .catch((x: unknown) => x);
      expect((e as ImportRefusedError).refusal.code).toBe('unsafe');
      expect((e as ImportRefusedError).refusal.message).toMatch(/PowerPoint/);
      expect(sha256File(pptm)).toBe(before.sha);
      expect(readdirSync(root).sort()).toEqual(['Jogo.pptm']);
    } finally {
      await s.close();
      rmSync(root, { recursive: true, force: true });
    }
    // Data/ com arquivos do jogo (não JSON) também; a `data/` de um projeto (só JSON) não
    const game = mkdtempSync(join(tmpdir(), 'vnbobo-i2-data-'));
    mkdirSync(join(game, 'Data', 'Musicas'), { recursive: true });
    writeFileSync(join(game, 'Data', 'tabela.lab'), 'x');
    expect(await unsafeDestination(game, 0)).toMatch(/Data/);
    const proj = mkdtempSync(join(tmpdir(), 'vnbobo-i2-proj-'));
    mkdirSync(join(proj, 'data'), { recursive: true });
    writeFileSync(join(proj, 'data', 't.json'), '{}');
    expect(await unsafeDestination(proj)).toBeNull();
    mkdirSync(join(proj, 'sub'), { recursive: true });
    writeFileSync(join(proj, 'sub', 'cap.ppsm'), 'x');
    expect(await unsafeDestination(proj)).toMatch(/cap\.ppsm/);
    rmSync(game, { recursive: true, force: true });
    rmSync(proj, { recursive: true, force: true });
  });
});

describe('Reimportar (I2 (d))', () => {
  it(
    'mantém editor.json, patches/ e os assets que já existiam; reaplica patches/editor.json; envia só o que falta',
    { timeout: 120_000 },
    async () => {
      await importVia(server, { id: 'reimp', title: 'Reimp' });
      const dir = join(server.root, 'reimp');
      // "o editor gravou": uma edição (o nome de um objeto) como patch + um asset que só existe no projeto + um arquivo do autor
      const section = JSON.parse(
        readFileSync(join(dir, 'chapters', 'cap1', readdirSync(join(dir, 'chapters', 'cap1'))[0] as string), 'utf8'),
      ) as {
        slides: { id: string; objects: { id: string; type: string }[] }[];
      };
      const obj = section.slides[0]?.objects[0];
      expect(obj).toBeDefined();
      const editorPatch: PatchFile = {
        format: 'novelo-patches/1',
        patches: [
          {
            id: `editor:object:${obj?.id}`,
            description: 'edição feita no editor',
            target: { kind: 'object', id: obj?.id as never },
            ops: [{ op: 'set', path: '/name', value: 'Editado no editor' }],
          },
        ],
      };
      mkdirSync(join(dir, 'patches'), { recursive: true });
      writeFileSync(join(dir, 'patches', 'editor.json'), serializeDocument(editorPatch));
      writeFileSync(join(dir, 'assets', 'ffffffffffffffff.png'), 'antigo');
      mkdirSync(join(dir, 'scripts'), { recursive: true });
      writeFileSync(join(dir, 'scripts', 'meu.ts'), '// do autor\n');
      const metaBefore = readFileSync(join(dir, 'editor.json'), 'utf8');
      const info = (await (await server.fetcher(`${IMPORT_API}/local/reimp/info`)).json()) as ProjectImportInfo;
      expect(info).toMatchObject({ exists: true, state: 'migrating', patchFiles: ['editor.json'] });
      expect(info.profile).toMatchObject({ from: 'builtin', id: 'sintetico' });
      server.requests.length = 0;
      const r = await importVia(server, { id: 'reimp', mode: 'reimport', title: 'Reimp', patches: info.patches });
      // nenhum asset reenviado (todos já estavam lá, mesmo nome = mesmo SHA-256, mesmo tamanho)
      expect(server.requests.filter((q) => q.includes('/file/assets/'))).toEqual([]);
      expect(r.host.sent).toBe(0);
      expect(r.host.skipped).toBeGreaterThan(0);
      expect(r.finish.kept).toBeGreaterThanOrEqual(4);
      expect(readFileSync(join(dir, 'editor.json'), 'utf8')).toBe(metaBefore);
      expect(readFileSync(join(dir, 'assets', 'ffffffffffffffff.png'), 'utf8')).toBe('antigo');
      expect(readFileSync(join(dir, 'scripts', 'meu.ts'), 'utf8')).toBe('// do autor\n');
      expect(readFileSync(join(dir, 'patches', 'editor.json'), 'utf8')).toBe(serializeDocument(editorPatch));
      // a edição continua (o patch foi reaplicado na conversão nova)
      const after = readdirSync(join(dir, 'chapters', 'cap1'))
        .map((f) => readFileSync(join(dir, 'chapters', 'cap1', f), 'utf8'))
        .join('\n');
      expect(after).toContain('Editado no editor');
      expect(r.report.patches?.find((p) => p.id === `editor:object:${obj?.id}`)?.status).toBe('applied');
      expect(await workDirsIn(server.root)).toEqual([]);
    },
  );

  it('migração concluída (owned) → recusa com "Importar como cópia"; projeto que não veio do PowerPoint → recusa', async () => {
    await importVia(server, { id: 'dono', title: 'Dono' });
    const dir = join(server.root, 'dono');
    writeFileSync(
      join(dir, 'editor.json'),
      serializeDocument({ editedBy: 'novelo-editor', version: 1, uid: 'u1', state: 'owned' }),
    );
    const before = fingerprintDir(dir);
    const e = await serverWriter(server.fetcher)
      .begin('dono', 'reimport')
      .catch((x: unknown) => x);
    expect((e as ImportRefusedError).refusal).toMatchObject({ code: 'owned', suggestion: 'dono-copia' });
    expect((e as ImportRefusedError).refusal.message).toMatch(/Importar como cópia/);
    expect(fingerprintDir(dir)).toEqual(before);
    const info = (await (await server.fetcher(`${IMPORT_API}/local/dono/info`)).json()) as ProjectImportInfo;
    expect(info.state).toBe('owned');
    // sem `project.import`
    mkdirSync(join(server.root, 'novo-do-editor'), { recursive: true });
    const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Record<string, unknown>;
    delete p['import'];
    writeFileSync(join(server.root, 'novo-do-editor', 'project.json'), JSON.stringify({ ...p, id: 'novo-do-editor' }));
    const n = await serverWriter(server.fetcher)
      .begin('novo-do-editor', 'reimport')
      .catch((x: unknown) => x);
    expect((n as ImportRefusedError).refusal.code).toBe('notImported');
    const m = await serverWriter(server.fetcher)
      .begin('nao-existe', 'reimport')
      .catch((x: unknown) => x);
    expect((m as ImportRefusedError).refusal.code).toBe('missing');
  });
});

describe('Falha injetada em cada passo da gravação (I2 (c)) — nunca uma pasta pela metade', () => {
  /** Operações de disco que contam as chamadas de `op` e falham na k-ésima (`Infinity` = só contar). */
  async function faultyOps(
    op: keyof ImportFsOps,
    k: number,
  ): Promise<{ ops: Partial<ImportFsOps>; calls: { n: number } }> {
    const real = await import('node:fs/promises');
    const calls = { n: 0 };
    const impl = async (...args: unknown[]): Promise<unknown> => {
      calls.n++;
      if (calls.n === k) throw new Error(`falha injetada em ${op} #${k}`);
      if (op === 'rename') return real.rename(args[0] as string, args[1] as string);
      if (op === 'rm') return real.rm(args[0] as string, { recursive: true, force: true });
      if (op === 'mkdir') return real.mkdir(args[0] as string, { recursive: true });
      if (op === 'writeFile') {
        await real.mkdir(join(args[0] as string, '..'), { recursive: true });
        return real.writeFile(args[0] as string, args[1] as Uint8Array);
      }
      await real.mkdir(join(args[1] as string, '..'), { recursive: true });
      await real.link(args[0] as string, args[1] as string);
      return 'link';
    };
    return { ops: { [op]: impl } as Partial<ImportFsOps>, calls };
  }

  /** Servidor (pasta de projetos `root`, se dada) com a operação `op` falhando na k-ésima chamada. */
  async function faulty(op: keyof ImportFsOps, k: number, root?: string) {
    const f = await faultyOps(op, k);
    const s = await startImportServer({ builtinProfiles: BUILTINS, ops: f.ops }, root ? { root } : {});
    return { s, calls: f.calls };
  }

  const reimportOn = async (s: ImportServer, slides: Uint8Array) => {
    const info = (await (await s.fetcher(`${IMPORT_API}/local/r/info`)).json()) as ProjectImportInfo;
    return importVia(s, { id: 'r', mode: 'reimport', slides, patches: info.patches });
  };

  it(
    'importação NOVA: em qualquer passo que falha, o projeto não aparece (nem pela metade)',
    { timeout: 300_000 },
    async () => {
      // quantas chamadas cada operação faz numa importação inteira
      const count = async (op: keyof ImportFsOps): Promise<number> => {
        const p = await faulty(op, Number.POSITIVE_INFINITY);
        try {
          await importVia(p.s, { id: 'p', slides: GEN2.bytes });
          return p.calls.n;
        } finally {
          await p.s.close();
        }
      };
      const writes = await count('writeFile');
      const renames = await count('rename');
      const plan: [keyof ImportFsOps, number][] = [
        ['mkdir', 2], // a pasta temporária (a 1ª é a pasta de projetos)
        ['writeFile', 1],
        ['writeFile', Math.ceil(writes / 2)],
        ['writeFile', writes],
        ['rename', 1], // o 1º asset (`.part` → nome)
        ['rename', Math.ceil(renames / 2)],
        ['rename', renames], // a troca: temporária → projeto
      ];
      expect(writes).toBeGreaterThan(3);
      expect(renames).toBeGreaterThan(3);
      for (const [op, k] of plan) {
        const { s } = await faulty(op, k);
        try {
          await expect(importVia(s, { id: 'falha', slides: GEN2.bytes }), `${op} #${k}`).rejects.toThrow();
          expect(
            readdirSync(s.root).filter((n) => n === 'falha'),
            `${op} #${k}`,
          ).toEqual([]);
          expect(await workDirsIn(s.root), `${op} #${k}`).toEqual([]);
          const list = (await (await s.fetcher('/__vnbobo/api/projects')).json()) as unknown[];
          expect(list, `${op} #${k}`).toEqual([]);
        } finally {
          await s.close();
        }
      }
    },
  );

  it(
    'REIMPORTAÇÃO: falha ao montar a pasta nova ou na troca → o projeto anterior inteiro; apagar a antiga é só limpeza',
    { timeout: 300_000 },
    async () => {
      // chamadas de `rename` numa reimportação (assets novos `.part` + projeto→antiga + nova→projeto)
      const probe = await startImportServer({ builtinProfiles: BUILTINS });
      let renames = 0;
      try {
        await importVia(probe, { id: 'r', slides: GEN2.bytes });
        const counting = await faulty('rename', Number.POSITIVE_INFINITY, probe.root);
        try {
          await reimportOn(counting.s, GEN.bytes);
          renames = counting.calls.n;
        } finally {
          await counting.s.close();
        }
      } finally {
        await probe.close();
      }
      expect(renames).toBeGreaterThanOrEqual(2);
      const cases: [keyof ImportFsOps, number, 'old' | 'new'][] = [
        ['link', 1, 'old'],
        ['link', 3, 'old'],
        ['writeFile', 2, 'old'],
        ['rename', 1, 'old'],
        ['rename', renames - 1, 'old'], // projeto → antiga
        ['rename', renames, 'old'], // nova → projeto (a antiga volta)
        ['rm', 1, 'new'], // apagar a antiga: o projeto já é o novo; o resto sai no próximo pedido
      ];
      for (const [op, k, which] of cases) {
        const base = await startImportServer({ builtinProfiles: BUILTINS });
        try {
          await importVia(base, { id: 'r', slides: GEN2.bytes });
          const dir = join(base.root, 'r');
          writeFileSync(join(dir, 'assets', 'eeeeeeeeeeeeeeee.png'), 'só no antigo');
          const before = fingerprintDir(dir);
          const armed = await faulty(op, k, base.root);
          try {
            if (which === 'old') {
              await expect(reimportOn(armed.s, GEN.bytes), `${op} #${k}`).rejects.toThrow();
              expect(fingerprintDir(dir), `${op} #${k}`).toEqual(before);
            } else {
              await reimportOn(armed.s, GEN.bytes);
              const after = fingerprintDir(dir);
              expect(after['assets/eeeeeeeeeeeeeeee.png'], `${op} #${k}`).toBe(before['assets/eeeeeeeeeeeeeeee.png']);
              expect(after, `${op} #${k}`).not.toEqual(before);
            }
            // o próximo pedido limpa (ou desfaz) os restos: nenhuma pasta de trabalho de "r" fica
            const w = serverWriter(armed.s.fetcher);
            await w.begin('outro', 'new').catch(() => undefined);
            await w.abort();
            expect(
              (await workDirsIn(base.root)).filter((n) => n.startsWith('r.')),
              `${op} #${k}`,
            ).toEqual([]);
            expect(readdirSync(base.root), `${op} #${k}`).toContain('r');
          } finally {
            await armed.s.close();
          }
        } finally {
          await base.close();
        }
      }
    },
  );
});

describe('Restos de uma queda e o que o servidor diz do projeto', () => {
  it('troca interrompida (pasta antiga sem o projeto) volta para o lugar; temporária velha sai; importação abandonada não trava', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vnbobo-i2-recover-'));
    let t = 1_000_000;
    const s = await startImportServer(
      { builtinProfiles: BUILTINS, now: () => t, idleMs: 1000, staleMs: 5000 },
      { root },
    );
    try {
      // "caiu" no meio da troca: só a antiga existe
      const old = join(root, 'jogo.antigo-0123456789abcdef0123');
      mkdirSync(join(old, 'chapters'), { recursive: true });
      writeFileSync(join(old, 'project.json'), '{}');
      // temporária de uma importação de outro servidor que morreu (velha)
      const stale = join(root, 'outro.importando-aaaaaaaaaaaaaaaaaaaa');
      mkdirSync(stale);
      utimesSync(stale, new Date(0), new Date(0));
      t = Date.now();
      const a = serverWriter(s.fetcher);
      await a.begin('qualquer', 'new');
      expect(readdirSync(root).filter((n) => !n.startsWith('qualquer.'))).toEqual(['jogo']);
      expect(readFileSync(join(root, 'jogo', 'project.json'), 'utf8')).toBe('{}');
      // abandonada: depois de `idleMs` sem pedidos, um novo começo do mesmo projeto descarta a velha
      t += 2000;
      const b = serverWriter(s.fetcher);
      await b.begin('qualquer', 'new');
      expect((await workDirsIn(root)).filter((n) => n.startsWith('qualquer.')).length).toBe(1);
      await b.abort();
      await a.abort();
      expect(await workDirsIn(root)).toEqual([]);
    } finally {
      await s.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('info: perfil do projeto (import/profile.json → catálogo → embutido), patches na ordem e validados', async () => {
    await importVia(server, { id: 'perfis', title: 'Perfis' });
    const dir = join(server.root, 'perfis');
    const info = async (): Promise<ProjectImportInfo> =>
      (await (await server.fetcher(`${IMPORT_API}/local/perfis/info`)).json()) as ProjectImportInfo;
    expect((await info()).profile).toMatchObject({ from: 'builtin', id: 'sintetico' });
    // perfil gravado na importação ("Arquivo de perfil…") vale primeiro
    writeFileSync(join(dir, 'import', 'profile.json'), serializeDocument({ ...PROFILE, title: 'meu' }));
    expect((await info()).profile).toMatchObject({ from: 'project', id: 'sintetico' });
    expect((await info()).profile?.profile.title).toBe('meu');
    rmSync(join(dir, 'import', 'profile.json'));
    // patches: ordem do nome; inválido ou repetido = erro (a reimportação recusa)
    mkdirSync(join(dir, 'patches'), { recursive: true });
    const pf = (id: string): string =>
      serializeDocument({
        format: 'novelo-patches/1',
        patches: [
          { id, description: id, target: { kind: 'project' }, ops: [{ op: 'set', path: '/title', value: id }] },
        ],
      });
    writeFileSync(join(dir, 'patches', 'b.json'), pf('b1'));
    writeFileSync(join(dir, 'patches', 'a.json'), pf('a1'));
    const ok = await info();
    expect(ok.patchFiles).toEqual(['a.json', 'b.json']);
    expect(ok.patchError).toBeUndefined();
    writeFileSync(join(dir, 'patches', 'c.json'), pf('a1'));
    expect((await info()).patchError).toMatch(/repetido/);
    writeFileSync(join(dir, 'patches', 'c.json'), '{"format":"outro"}');
    expect((await info()).patchError).toMatch(/c\.json/);
    expect(await (await server.fetcher(`${IMPORT_API}/local/nada/info`)).json()).toMatchObject({ exists: false });
  });

  it('perfil do catálogo (repositório) e o perfil embutido pelo nome; relatório em JSON e HTML estático', async () => {
    const catalogDir = mkdtempSync(join(tmpdir(), 'vnbobo-i2-cat-'));
    writeFileSync(join(catalogDir, 'perfil.json'), serializeDocument({ ...PROFILE, title: 'do catálogo' }));
    writeFileSync(
      join(catalogDir, 'games.json'),
      JSON.stringify({ catjogo: { title: 'C', profile: 'perfil.json', sources: [] } }),
    );
    const s = await startImportServer({ builtinProfiles: BUILTINS, catalogPath: join(catalogDir, 'games.json') });
    try {
      await importVia(s, { id: 'catjogo' });
      const info = (await (await s.fetcher(`${IMPORT_API}/local/catjogo/info`)).json()) as ProjectImportInfo;
      expect(info.profile).toMatchObject({ from: 'catalog', id: 'sintetico' });
      expect(info.profile?.profile.title).toBe('do catálogo');
      const g = await s.fetcher(`${IMPORT_API}/profile/sintetico`);
      expect(g.status).toBe(200);
      expect(((await g.json()) as { id: string }).id).toBe('sintetico');
      expect((await s.fetcher(`${IMPORT_API}/profile/nao-existe`)).status).toBe(404);
      const rep = await s.fetcher(`${IMPORT_API}/local/catjogo/report`);
      expect(((await rep.json()) as { format: string }).format).toBe('novelo-import-report/1');
      const html = await s.fetcher(`${IMPORT_API}/local/catjogo/report.html`);
      expect(html.headers.get('content-type')).toMatch(/text\/html/);
      expect(html.headers.get('content-security-policy')).toMatch(/default-src 'none'/);
      // W16: o corpo LIDO — sem isso a conexão não fica ociosa e o `s.close()` esperava o `keepAliveTimeout` de 60 s
      // do servidor do teste (medido: 58 s no `close`, o caso inteiro no limite de 60 s → vermelho sob carga)
      expect((await html.text()).length).toBeGreaterThan(0);
    } finally {
      await s.close();
      rmSync(catalogDir, { recursive: true, force: true });
    }
  });

  it('o perfil embutido de verdade (`generic`) sai do importador pela rota (o bundle do editor não leva perfil)', async () => {
    const s = await startImportServer();
    try {
      const r = await s.fetcher(`${IMPORT_API}/profile/generic`);
      expect(r.status).toBe(200);
      expect(((await r.json()) as { id: string }).id).toBe('generic');
    } finally {
      await s.close();
    }
  });
});

describe('Troca da reimportação — links em paralelo', () => {
  it('no máximo N ao mesmo tempo; na 1ª falha não começa outro, espera os em andamento e lança', async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 2));
    await eachLimited([...Array(50).keys()], 4, async (i) => {
      active++;
      peak = Math.max(peak, active);
      await tick();
      done.push(i);
      active--;
    });
    expect(peak).toBe(4);
    expect(done.sort((a, b) => a - b)).toEqual([...Array(50).keys()]);
    // falha no 5º: os que já tinham começado terminam antes de a falha sair; nenhum começa depois
    const started: number[] = [];
    let running = 0;
    let finishedAfterThrow = false;
    let thrown = false;
    await expect(
      eachLimited([...Array(40).keys()], 4, async (i) => {
        started.push(i);
        running++;
        await tick();
        running--;
        if (thrown) finishedAfterThrow = true;
        if (i === 5) throw new Error('falha injetada no link 5');
      }).finally(() => {
        thrown = true;
        expect(running).toBe(0);
      }),
    ).rejects.toThrow('falha injetada no link 5');
    expect(finishedAfterThrow).toBe(false);
    expect(Math.max(...started)).toBeLessThan(5 + 4);
    await eachLimited([], 16, async () => undefined);
  });
});
