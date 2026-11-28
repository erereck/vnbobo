// @vitest-environment node
/**
 * Servidor local COM GRAVAÇÃO (E02; docs/EDITOR.md §8.3 e §8.8): só o editor do próprio PC grava
 * (`isTrustedWrite`), só nos caminhos do projeto e com o conteúdo validado; exemplos (`fixture`) são
 * somente leitura; criar e copiar projeto; miniatura `?w=`; rotas de outras tarefas montadas; e o
 * ciclo inteiro abrir → editar → salvar → reabrir pela fonte do servidor (HTTP de verdade).
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serializeDocument, stableStringify } from '@vnbobo/format';
import { createProjectMiddleware, type EditorRoute } from '../dev/project-server.ts';
import { contentIssue, isWritablePath } from '../dev/project-write.ts';
import { decodeCommitBody, encodeCommitBody } from '../src/io/commit-batch.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import {
  copyDevProject,
  createDevProject,
  createRawDevSource,
  listDevProjects,
  parseServerTiming,
} from '../src/io/dev-source.ts';
import { createMemoryJournalStore, journalEntryOf, journalKeyOf } from '../src/io/journal.ts';
import { acquireTabLock } from '../src/io/lock.ts';
import { saveProjectAs } from '../src/io/new-project.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { FIXTURE_DIR } from './support.ts';

let server: Server;
let base = '';
let root = '';
let routeCalls: { parts: string[]; trusted: boolean }[] = [];
let playerDistSeen: string | null | undefined;

const W = { 'x-vnbobo-editor': '1' };
const at = (path: string, init?: RequestInit): Promise<Response> => fetch(`${base}${path}`, init);
/** `fetch` relativo ao servidor de teste (a fonte usa caminhos `/__vnbobo/…`). */
const fetcher = ((input: string | URL, init?: RequestInit) => fetch(`${base}${String(input)}`, init)) as typeof fetch;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-editor-w-'));
  cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
  cpSync(FIXTURE_DIR, join(root, 'fixture', 'minimal'), { recursive: true });
  const route: EditorRoute = {
    prefix: 'publish',
    handle: (_req, _res, ctx) => {
      routeCalls.push({ parts: ctx.parts, trusted: ctx.trusted });
      playerDistSeen = ctx.playerDist;
      ctx.send(200, JSON.stringify({ dir: ctx.projectDir('local', 'demo') !== null }), 'application/json');
    },
  };
  const mw = createProjectMiddleware({
    roots: { local: join(root, 'local'), fixture: join(root, 'fixture') },
    cacheDir: join(root, 'cache'),
    variants: true,
    noRouteFiles: true,
    routes: [route],
    log: () => undefined,
  });
  server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('fora');
    }),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

describe('guardas da gravação', () => {
  it('caminhos graváveis: só os do projeto (e o .tmp de cada um)', () => {
    for (const ok of [
      'project.json',
      'project.json.tmp',
      'editor.json',
      '.novelo-save.json',
      'chapters/ep1/a.json',
      'chapters/ep1/a.json.tmp',
      'data/t.json',
      'patches/editor.json',
      'assets/0123456789abcdef.png',
      // F6 (L01): os scripts do projeto (texto; nunca executados aqui — test/dev-server-f6.test.ts)
      'scripts/x.ts',
    ])
      expect(isWritablePath(ok), ok).toBe(true);
    for (const bad of [
      'import/report.json',
      'patches/decisoes.json',
      'scripts/x.css',
      'scripts/../x.ts',
      'assets/x.png',
      'chapters/a.txt',
      '.novelo-save.json.tmp',
      'qualquer.json',
    ])
      expect(isWritablePath(bad), bad).toBe(false);
  });

  it('escrita sem o cabeçalho do editor, de outra origem ou cross-site = 403', async () => {
    const body = readFileSync(join(FIXTURE_DIR, 'project.json'));
    expect((await at('/__vnbobo/local/demo/fs/project.json', { method: 'PUT', body })).status).toBe(403);
    expect(
      (
        await at('/__vnbobo/local/demo/fs/project.json', {
          method: 'PUT',
          body,
          headers: { ...W, origin: 'https://evil.example' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await at('/__vnbobo/local/demo/fs/project.json', {
          method: 'PUT',
          body,
          headers: { ...W, 'sec-fetch-site': 'cross-site' },
        })
      ).status,
    ).toBe(403);
    expect((await at('/__vnbobo/local/demo/fs/project.json', { method: 'DELETE' })).status).toBe(403);
    expect((await at('/__vnbobo/api/projects', { method: 'POST', body: '{"root":"local","id":"x"}' })).status).toBe(
      403,
    );
  });

  it('exemplo (fixture) é somente leitura; caminho de fora da pasta ou não permitido é recusado', async () => {
    const body = readFileSync(join(FIXTURE_DIR, 'project.json'));
    expect((await at('/__vnbobo/fixture/minimal/fs/project.json', { method: 'PUT', body, headers: W })).status).toBe(
      403,
    );
    expect((await at('/__vnbobo/local/demo/fs/import/report.json', { method: 'PUT', body, headers: W })).status).toBe(
      403,
    );
    expect(
      (await at('/__vnbobo/local/demo/fs/patches/decisoes.json', { method: 'PUT', body, headers: W })).status,
    ).toBe(403);
    expect((await at('/__vnbobo/local/demo/fs/..%2F..%2Fx.json', { method: 'PUT', body, headers: W })).status).toBe(
      400,
    );
    expect((await at('/__vnbobo/local/demo/fs/chapters%5Cx.json', { method: 'PUT', body, headers: W })).status).toBe(
      400,
    );
    expect((await at('/__vnbobo/local/../x/fs/project.json', { method: 'PUT', body, headers: W })).status).toBe(404);
  });

  it('conteúdo validado pelo destino (project.json, seção, asset pelo hash)', async () => {
    const put = (path: string, body: BodyInit) =>
      at(`/__vnbobo/local/demo/fs/${path}`, { method: 'PUT', body, headers: W });
    expect((await put('project.json.tmp', '{"format":"novelo/1"}')).status).toBe(422);
    expect((await put('chapters/demo/main.json.tmp', '{"slides":[]}')).status).toBe(422);
    expect((await put('editor.json', '{"uid":"x"}')).status).toBe(422);
    expect((await put('project.json.tmp', 'não é json')).status).toBe(422);
    const png = readFileSync(join(FIXTURE_DIR, 'assets', 'b0bddbff73a4d537.png'));
    const id = createHash('sha256').update(png).digest('hex').slice(0, 16);
    expect((await put('assets/0000000000000000.png', png)).status).toBe(422);
    expect((await put(`assets/${id}.png`, 'texto')).status).toBe(422);
    expect((await put(`assets/${id}.png`, png)).status).toBe(204);
    expect(await contentIssue('data/x.json', new TextEncoder().encode('[1,2]'))).toBeNull();
  });

  it('PUT .tmp → move → hash → list → DELETE', async () => {
    const text = serializeDocument(JSON.parse(readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8')));
    expect(
      (await at('/__vnbobo/local/demo/fs/project.json.tmp', { method: 'PUT', body: text, headers: W })).status,
    ).toBe(204);
    const listed = (await (await at('/__vnbobo/local/demo/fs/?list=1')).json()) as string[];
    expect(listed).toContain('project.json.tmp');
    expect(
      (await at('/__vnbobo/local/demo/fs/project.json.tmp?op=move&to=editor.json', { method: 'POST', headers: W }))
        .status,
    ).toBe(400);
    expect(
      (await at('/__vnbobo/local/demo/fs/project.json.tmp?op=move&to=project.json', { method: 'POST', headers: W }))
        .status,
    ).toBe(204);
    expect(readFileSync(join(root, 'local', 'demo', 'project.json'), 'utf8')).toBe(text);
    const h = (await (await at('/__vnbobo/local/demo/fs/project.json?hash=1')).json()) as { sha256: string };
    expect(h.sha256).toBe(createHash('sha256').update(text).digest('hex'));
    expect(
      ((await (await at('/__vnbobo/local/demo/fs/data/nada.json?hash=1')).json()) as { sha256: null }).sha256,
    ).toBeNull();
    expect((await at('/__vnbobo/local/demo/fs/editor.json')).status).toBe(204); // não existe: 204 (sem erro no console)
  });
});

describe('commit em lote (POST fs/?op=commit)', () => {
  const sha = (d: Uint8Array): string => createHash('sha256').update(d).digest('hex');
  const post = (body: Uint8Array, headers: Record<string, string> = W): Promise<Response> =>
    at('/__vnbobo/local/demo/fs/?op=commit', { method: 'POST', headers, body: body as BodyInit });

  it('grava tudo numa ida, sem .tmp nem manifesto; o servidor confere o SHA-256 e VALIDA cada arquivo', async () => {
    const disk = join(root, 'local', 'demo');
    const section = readFileSync(join(disk, 'chapters', 'demo', 'main.json'));
    const data = new TextEncoder().encode('{"x":1}\n');
    const ok = await post(
      encodeCommitBody(
        [
          { path: 'data/lote.json', data, sha256: sha(data) },
          { path: 'chapters/demo/main.json', data: section, sha256: sha(section) },
        ],
        [],
      ),
    );
    expect(ok.status).toBe(204);
    // onde foi o tempo do lado do servidor (o cenário no Edge mostra)
    expect(Object.keys(parseServerTiming(ok.headers.get('server-timing')))).toEqual(['read', 'validate', 'disk']);
    expect(readFileSync(join(disk, 'data', 'lote.json'), 'utf8')).toBe('{"x":1}\n');
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
    expect(existsSync(join(disk, 'data', 'lote.json.tmp'))).toBe(false);
    // apagar no mesmo lote
    expect((await post(encodeCommitBody([], ['data/lote.json']))).status).toBe(204);
    expect(existsSync(join(disk, 'data', 'lote.json'))).toBe(false);
    // SHA-256 errado, seção inválida, caminho proibido, sem o cabeçalho: nada é gravado
    const bad = new TextEncoder().encode('{"format":"novelo/1"}');
    expect((await post(encodeCommitBody([{ path: 'data/a.json', data, sha256: 'f'.repeat(64) }], []))).status).toBe(
      422,
    );
    expect(
      (await post(encodeCommitBody([{ path: 'chapters/demo/main.json', data: bad, sha256: sha(bad) }], []))).status,
    ).toBe(422);
    expect((await post(encodeCommitBody([{ path: 'import/x.json', data, sha256: sha(data) }], []))).status).toBe(403);
    expect((await post(encodeCommitBody([], ['.novelo-save.json']))).status).toBe(403);
    expect((await post(encodeCommitBody([], ['../fora.json']))).status).toBe(403);
    expect((await post(encodeCommitBody([{ path: 'data/a.json', data, sha256: sha(data) }], []), {})).status).toBe(403);
    expect((await post(new Uint8Array([0, 0, 0, 99, 1]))).status).toBe(400);
    expect(existsSync(join(disk, 'data', 'a.json'))).toBe(false);
    expect(readFileSync(join(disk, 'chapters', 'demo', 'main.json'))).toEqual(section);
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
  });

  it('o corpo codificado volta igual (cabeçalho + bytes na ordem)', () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([]);
    const body = encodeCommitBody(
      [
        { path: 'x', data: a, sha256: 'h1' },
        { path: 'y', data: b, sha256: 'h2' },
      ],
      ['z'],
    );
    const back = decodeCommitBody(body);
    expect(back.remove).toEqual(['z']);
    expect(back.files.map((f) => [f.path, [...f.data], f.sha256])).toEqual([
      ['x', [1, 2, 3], 'h1'],
      ['y', [], 'h2'],
    ]);
    expect(() => decodeCommitBody(body.subarray(0, body.length - 1))).toThrow();
    const withExpect = decodeCommitBody(encodeCommitBody([], [], { 'project.json': 'abc', 'data/n.json': null }));
    expect(withExpect.expect).toEqual({ 'project.json': 'abc', 'data/n.json': null });
  });

  it('em DOIS pedidos: prepare (confere o hash esperado, valida, .tmp + manifesto) → finish | abort', async () => {
    const disk = join(root, 'local', 'demo');
    const src = createRawDevSource('local', 'demo', fetcher);
    const fs = src.fs!;
    const project = readFileSync(join(disk, 'project.json'));
    const data = new TextEncoder().encode('{"dois":2}\n');
    const files = [{ path: 'data/dois.json', data, sha256: sha(data) }];
    // hash esperado diferente do disco: 409 com a lista, nada escrito
    const stale = await fs.prepare!(files, [], { 'project.json': 'f'.repeat(64), 'data/dois.json': null });
    expect(stale).toEqual({ conflicts: ['project.json'] });
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
    expect(existsSync(join(disk, 'data', 'dois.json.tmp'))).toBe(false);
    // como o editor viu: prepara (manifesto "writing" + .tmp) e desfaz
    const expect1 = { 'project.json': sha(project), 'data/dois.json': null };
    const p1 = await fs.prepare!(files, [], expect1);
    if (!('token' in p1)) throw new Error('conflito inesperado');
    expect(JSON.parse(readFileSync(join(disk, '.novelo-save.json'), 'utf8'))).toMatchObject({
      state: 'writing',
      id: p1.token,
    });
    expect(existsSync(join(disk, 'data', 'dois.json.tmp'))).toBe(true);
    expect(existsSync(join(disk, 'data', 'dois.json'))).toBe(false);
    await fs.abort!(p1.token);
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
    expect(existsSync(join(disk, 'data', 'dois.json.tmp'))).toBe(false);
    // de novo, e o commit
    const p2 = await fs.prepare!(files, [], expect1);
    if (!('token' in p2)) throw new Error('conflito inesperado');
    // onde foi o tempo do lado do servidor (o cenário no Edge mostra)
    expect(Object.keys(p2.serverMs ?? {})).toEqual(['read', 'validate', 'recover', 'conflicts', 'write']);
    await expect(fs.finish!('outro-token')).rejects.toThrow(/409/);
    await fs.finish!(p2.token);
    expect(readFileSync(join(disk, 'data', 'dois.json'), 'utf8')).toBe('{"dois":2}\n');
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
    // o hash do que o PRÓPRIO servidor gravou fica lembrado — e uma mudança de fora ainda é vista
    const data3 = new TextEncoder().encode('{"tres":3}\n');
    const files3 = [{ path: 'data/dois.json', data: data3, sha256: sha(data3) }];
    const p3 = await fs.prepare!(files3, [], { 'data/dois.json': sha(data) });
    if (!('token' in p3)) throw new Error('conflito inesperado');
    await fs.abort!(p3.token);
    writeFileSync(join(disk, 'data', 'dois.json'), '{"mudado por fora":true}\n');
    expect(await fs.prepare!(files3, [], { 'data/dois.json': sha(data) })).toEqual({ conflicts: ['data/dois.json'] });
    rmSync(join(disk, 'data', 'dois.json'));
    // sem o cabeçalho do editor: 403
    const r = await at('/__vnbobo/local/demo/fs/?op=finish&token=x', { method: 'POST' });
    expect(r.status).toBe(403);
  });
});

describe('ciclo pela fonte do servidor', () => {
  it('abrir → editar → salvar → reabrir (HTTP); editor.json e lista de projetos com o estado', async () => {
    const src = createRawDevSource('local', 'demo', fetcher);
    const store = createEditorStore();
    const r = await openProjectInto(store, src, { journal: null, lock: false });
    expect(r.errors).toEqual([]);
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'pelo servidor' });
    const s = await saveProject(store);
    expect(s.status).toBe('saved');
    expect(s.written).toEqual(['chapters/demo/main.json', 'editor.json']);
    const disk = join(root, 'local', 'demo');
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
    expect(JSON.parse(readFileSync(join(disk, 'chapters', 'demo', 'main.json'), 'utf8')).slides[1].notes).toBe(
      'pelo servidor',
    );
    const again = createEditorStore();
    await openProjectInto(again, createRawDevSource('local', 'demo', fetcher), { journal: null, lock: false });
    expect(stableStringify(again.getState().doc!.slides)).toBe(stableStringify(store.getState().doc!.slides));
    const list = await listDevProjects(fetcher);
    expect(list.find((p) => p.id === 'demo')).toMatchObject({ root: 'local', editor: 'owned' });
  });

  it('arquivo mudado POR FORA (pelo servidor): o próprio servidor recusa e o editor pergunta', async () => {
    const disk = join(root, 'local', 'demo');
    const store = createEditorStore();
    await openProjectInto(store, createRawDevSource('local', 'demo', fetcher), { journal: null, lock: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'minha versão' });
    const file = join(disk, 'chapters', 'demo', 'main.json');
    const outside = readFileSync(file, 'utf8').replace('"Título"', '"Título (de fora)"');
    writeFileSync(file, outside);
    const asked: string[][] = [];
    const no = await saveProject(store, { onConflict: async (f) => (asked.push(f), 'cancel') });
    expect(no.status).toBe('cancelled');
    expect(asked).toEqual([['chapters/demo/main.json']]);
    expect(readFileSync(file, 'utf8')).toBe(outside);
    expect(existsSync(join(disk, '.novelo-save.json'))).toBe(false);
    const yes = await saveProject(store, { onConflict: async () => 'overwrite' });
    expect(yes.status).toBe('saved');
    expect(readFileSync(file, 'utf8')).toContain('minha versão');
  });

  it('exemplo embutido abre somente leitura (Salvar → "use Salvar como")', async () => {
    const store = createEditorStore();
    await openProjectInto(store, createRawDevSource('fixture', 'minimal', fetcher), { journal: null, lock: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'x' });
    const s = await saveProject(store);
    expect(s.status).toBe('readOnly');
    expect(s.message).toMatch(/Salvar como/);
  });

  it('criar projeto (pasta vazia) e copiar (Salvar como) pelo servidor', async () => {
    await createDevProject('local', 'novo-jogo', fetcher);
    expect(existsSync(join(root, 'local', 'novo-jogo'))).toBe(true);
    await expect(createDevProject('local', 'novo-jogo', fetcher)).rejects.toThrow(/já existe/);
    await expect(createDevProject('local', 'Inválido!', fetcher)).rejects.toThrow(/inválido/);
    mkdirSync(join(root, 'local', 'demo', 'patches'), { recursive: true });
    writeFileSync(join(root, 'local', 'demo', 'chapters', 'demo', 'main.json.tmp'), 'lixo');
    const c = await copyDevProject({ root: 'local', id: 'demo' }, 'demo-copia', fetcher);
    expect(c.files).toBeGreaterThanOrEqual(3);
    const copy = join(root, 'local', 'demo-copia');
    expect(existsSync(join(copy, 'project.json'))).toBe(true);
    expect(existsSync(join(copy, 'assets', 'b0bddbff73a4d537.png'))).toBe(true);
    expect(existsSync(join(copy, 'editor.json'))).toBe(false); // o editor grava um novo (uid novo)
    expect(existsSync(join(copy, 'chapters', 'demo', 'main.json.tmp'))).toBe(false);
    await expect(copyDevProject({ root: 'local', id: 'demo' }, 'demo-copia', fetcher)).rejects.toThrow(/já existe/);
    // exemplo → cópia gravável
    await copyDevProject({ root: 'fixture', id: 'minimal' }, 'meu-exemplo', fetcher);
    expect(existsSync(join(root, 'local', 'meu-exemplo', 'project.json'))).toBe(true);
  });

  it('Salvar como: a cópia guarda o ID dela mesmo depois de desfazer, sem apagar o refazer; trava e diário vão para a cópia', async () => {
    cpSync(FIXTURE_DIR, join(root, 'local', 'orig-sa'), { recursive: true });
    const journal = createMemoryJournalStore();
    const store = createEditorStore();
    await openProjectInto(store, createRawDevSource('local', 'orig-sa', fetcher), { journal, autosave: false });
    const session = sessionOf(store);
    const originalKey = journalKeyOf(session, 'minimal');
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'só na cópia' });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'também' });
    // o diário do original (como o autosave deixaria) e uma 2ª aba que abriu o original só leitura
    await journal.put(journalEntryOf(session, store.getState().savedDoc!, store.getState().doc!, [], 1)!);
    const reader = await acquireTabLock(originalKey);
    expect(reader.readOnly).toBe(true);
    reader.release();

    const r = await saveProjectAs(store, { kind: 'server', id: 'copia-sa', fetcher });
    expect(r.status).toBe('saved');
    const copy = join(root, 'local', 'copia-sa');
    const orig = join(root, 'local', 'orig-sa');
    expect(JSON.parse(readFileSync(join(copy, 'project.json'), 'utf8')).id).toBe('copia-sa');
    expect(JSON.parse(readFileSync(join(copy, 'editor.json'), 'utf8')).state).toBe('owned');
    expect(readFileSync(join(copy, 'chapters', 'demo', 'main.json'), 'utf8')).toContain('só na cópia');
    expect(readFileSync(join(orig, 'chapters', 'demo', 'main.json'), 'utf8')).not.toContain('só na cópia');
    // a trava do ORIGINAL foi solta (outra aba pode editá-lo); a da cópia é desta sessão
    const free = await acquireTabLock(originalKey);
    expect(free.readOnly).toBe(false);
    free.release();
    const uid = session.meta!.uid;
    const held = await acquireTabLock(uid);
    expect(held.readOnly).toBe(true);
    held.release();
    // o original não oferece "Recuperar…" do que foi gravado na cópia
    expect(journal.entries.has(originalKey)).toBe(false);
    expect(journal.entries.size).toBe(0);

    // o ID entrou SEM entrada na história: o 1º Ctrl+Z desfaz uma edição de verdade
    const labels = (): string[] => store.getState().history.past.map((e) => e.label);
    expect(labels()).toEqual(['Editar anotações', 'Editar anotações']);
    expect(store.getState().isDirty()).toBe(false);
    // desfazer além do Salvar como (as duas edições): o ID continua o da cópia
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().doc!.project.id).toBe('copia-sa');
    expect(store.getState().doc!.slides['demo.s256']!.notes ?? '').not.toContain('só na cópia');
    // gravar NÃO apaga o refazer (o PowerPoint não apaga) nem cria entrada
    const s = await saveProject(store, { journal });
    expect(s.status).toBe('saved');
    expect(JSON.parse(readFileSync(join(copy, 'project.json'), 'utf8')).id).toBe('copia-sa');
    expect(readFileSync(join(copy, 'chapters', 'demo', 'main.json'), 'utf8')).not.toContain('só na cópia');
    expect(store.getState().isDirty()).toBe(false);
    expect(store.getState().canRedo()).toBe(true);
    expect(store.getState().history.future.length).toBe(2);
    expect(labels()).toEqual([]);
    // refazer as duas edições traz o texto de volta (com o ID da cópia) e gravar põe na cópia
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().doc!.project.id).toBe('copia-sa');
    expect(store.getState().isDirty()).toBe(true);
    expect((await saveProject(store, { journal })).status).toBe('saved');
    expect(readFileSync(join(copy, 'chapters', 'demo', 'main.json'), 'utf8')).toContain('só na cópia');
    expect(JSON.parse(readFileSync(join(copy, 'project.json'), 'utf8')).id).toBe('copia-sa');
    // desfazer até o começo da história também não devolve o ID do original
    while (store.getState().canUndo()) store.getState().undo();
    expect(store.getState().doc!.project.id).toBe('copia-sa');
    // o diário de uma edição depois de desfazer também guarda o ID da pasta ("Recuperar" não recusa)
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'depois' });
    const entry = journalEntryOf(session, store.getState().savedDoc!, store.getState().doc!, [], 2)!;
    expect(entry.projectId).toBe('copia-sa');
    expect(entry.project?.id ?? 'copia-sa').toBe('copia-sa');
    for (const c of session.cleanups.splice(0)) c();
  });
});

describe('miniaturas e rotas de outras tarefas', () => {
  it('?w= devolve a variante reduzida (só larguras das faixas)', async () => {
    const ok = await at('/__vnbobo/local/demo/image/b0bddbff73a4d537?w=96');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toMatch(/^image\//);
    expect((await at('/__vnbobo/local/demo/image/b0bddbff73a4d537?w=97')).status).toBe(400);
  });

  it('rota montada recebe o contexto (pasta, gravação confiável)', async () => {
    routeCalls = [];
    expect(await (await at('/__vnbobo/publish/local/demo')).json()).toEqual({ dir: true });
    await at('/__vnbobo/publish/x', { method: 'POST', headers: W });
    expect(routeCalls).toEqual([
      { parts: ['local', 'demo'], trusted: false },
      { parts: ['x'], trusted: true },
    ]);
    // o build do player chega às rotas (prévia/Publicar): a pasta, ou null se não foi construído
    expect(playerDistSeen === null || existsSync(join(playerDistSeen!, 'index.html'))).toBe(true);
  });
});
