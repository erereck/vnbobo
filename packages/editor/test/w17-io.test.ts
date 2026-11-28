// @vitest-environment node
/**
 * W17 — conserto do grupo editor, parte de ENTRADA/SAÍDA (projeto SINTÉTICO `minimal`, servidor local de verdade):
 * - AMIGO-02: reabrir o MESMO projeto na mesma aba (Arquivo › Abrir, Reimportar) não abre SOMENTE LEITURA;
 * - ROB-07: a aba somente leitura fica sabendo quando a dona some sem Arquivo › Fechar (janela fechada);
 * - ROB-01: a gravação cujo commit chegou ao disco sem a resposta é reconhecida (agora ou no Ctrl+B seguinte), sem
 *   o "outro programa mudou" sobre os próprios arquivos;
 * - erick-10 / AMIGO-03 / ROB-04: "Failed to fetch" e EPERM viram a causa e o que fazer, em pt-BR, sem caminho
 *   absoluto;
 * - ROB-02: a gravação que deu certo tira da barra o erro da gravação anterior;
 * - ROB-03: pastas com projeto que a lista deixa de fora (nome que não serve, zip extraído com pasta dentro) são
 *   avisadas com o que fazer.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectMiddleware, projectFolderSlug } from '../dev/project-server.ts';
import { diskErrorText } from '../dev/project-write.ts';
import { uiSave } from '../src/app/backstage/actions.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createRawDevSource, ignoredFolderAdvice, listIgnoredDevFolders } from '../src/io/dev-source.ts';
import { friendlyIoError, isServerDown, lockedFileText, SERVER_DOWN_TEXT } from '../src/io/errors.ts';
import { acquireTabLock, type LockMessage } from '../src/io/lock.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView } from '../src/io/view.ts';
import { memSource, twoSectionFiles } from './io-support.ts';
import { FIXTURE_DIR } from './support.ts';

const tick = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('AMIGO-02 — reabrir o mesmo projeto na mesma aba', () => {
  it('soltar e pegar de novo NA HORA (o navegador solta depois): a nova continua dona', async () => {
    const a = await acquireTabLock('w17-reabrir');
    expect(a.readOnly).toBe(false);
    a.release();
    const b = await acquireTabLock('w17-reabrir');
    expect(b.readOnly).toBe(false);
    b.release();
  });

  it('a sessão velha desta aba ainda segura (solta logo depois): a nova espera e fica dona', async () => {
    const old = await acquireTabLock('w17-velha');
    setTimeout(() => old.release(), 50);
    const fresh = await acquireTabLock('w17-velha');
    expect(fresh.readOnly).toBe(false);
    fresh.release();
  });

  it('Arquivo › Abrir o MESMO projeto (store real, trava ligada): a 2ª abertura continua editável', async () => {
    const files = twoSectionFiles();
    const src = () => ({ ...memSource(files), kind: 'directory' as const, key: 'test:w17-mesma-pasta' });
    const store = createEditorStore();
    const a = await openProjectInto(store, src(), { journal: null });
    expect(a.readOnly ?? false).toBe(false);
    const b = await openProjectInto(store, src(), { journal: null });
    expect(b.readOnly ?? false).toBe(false);
    expect(ioView(store.getState()).readOnly).toBeNull();
    store.getState().close();
    for (const c of sessionOf(store).cleanups) c();
  });

  it('outra aba DE VERDADE segurando continua somente leitura', async () => {
    let free: () => void = () => undefined;
    const other = navigator.locks.request('novelo:w17-outra', () => new Promise<void>((done) => (free = done)));
    await tick(10);
    const b = await acquireTabLock('w17-outra');
    expect(b.readOnly).toBe(true);
    b.release();
    free();
    await other;
  });
});

describe('ROB-07 — a dona some sem Arquivo › Fechar', () => {
  it('a aba somente leitura recebe "released" quando o navegador solta a trava (sem aviso pelo canal)', async () => {
    let free: () => void = () => undefined;
    // a "outra janela": segura a trava sem o canal (fechar a janela não chama o release do editor)
    const other = navigator.locks.request('novelo:w17-sumiu', () => new Promise<void>((done) => (free = done)));
    await tick(10);
    const seen: LockMessage[] = [];
    const b = await acquireTabLock('w17-sumiu', { pollMs: 30, onMessage: (m) => seen.push(m) });
    expect(b.readOnly).toBe(true);
    await tick(80);
    expect(seen.filter((m) => m.type === 'released')).toEqual([]);
    free();
    await other;
    await tick(120);
    expect(seen.filter((m) => m.type === 'released').length).toBe(1);
    b.release();
  });
});

describe('erick-10 / AMIGO-03 / ROB-04 — mensagens de erro em pt-BR', () => {
  it('"Failed to fetch" (servidor fechado) vira o VNbobo fechado e o que fazer', () => {
    const e = new TypeError('Failed to fetch');
    expect(isServerDown(e)).toBe(true);
    expect(friendlyIoError(e)).toBe(SERVER_DOWN_TEXT);
    expect(SERVER_DOWN_TEXT).toMatch(/VNbobo\.cmd/);
    expect(isServerDown(new Error('a gravação parou no meio'))).toBe(false);
  });

  it('EPERM com caminho absoluto vira "outro programa está usando <arquivo do projeto>" (sem o caminho da máquina)', () => {
    const dir = 'C:\\Users\\alguem\\Documents\\VNbobo\\jogo';
    const err = new Error(
      `EPERM: operation not permitted, rename '${dir}\\chapters\\ep2\\ch-2-parte-2.json.tmp' -> '${dir}\\chapters\\ep2\\ch-2-parte-2.json'`,
    );
    const server = diskErrorText(err, dir);
    expect(server).toMatch(/^Outro programa .* chapters\/ep2\/ch-2-parte-2\.json: feche-o/);
    expect(server).not.toMatch(/Users|EPERM|operation/);
    // o editor recebe a frase dentro da mensagem da rota e mostra só ela
    const client = friendlyIoError(
      new Error(`Não foi possível concluir a gravação: a gravação parou no meio: ${server}`),
    );
    expect(client).toBe(server);
    expect(lockedFileText('EBUSY: resource busy or locked, open')).toMatch(/um arquivo do projeto/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Servidor local de verdade (o mesmo `createProjectMiddleware` do lançador)
// ---------------------------------------------------------------------------------------------------------------

let server: Server;
let base = '';
let root = '';
/** Modo da "rede" do teste: `cut-finish` = o finish chega ao servidor e a resposta se perde; `down` = nada responde. */
let net: 'ok' | 'cut-finish' | 'cut-finish-then-down' | 'down' = 'ok';
const fetcher = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  if (net === 'down') throw new TypeError('Failed to fetch');
  const r = await fetch(`${base}${url}`, init);
  if (url.includes('op=finish') && net !== 'ok') {
    if (net === 'cut-finish-then-down') net = 'down';
    throw new TypeError('Failed to fetch');
  }
  return r;
}) as typeof fetch;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-w17-io-'));
  cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
  cpSync(FIXTURE_DIR, join(root, 'local', 'Meu Jogo Ação - Cópia'), { recursive: true });
  cpSync(FIXTURE_DIR, join(root, 'local', 'jogo-extraido', 'demo'), { recursive: true });
  mkdirSync(join(root, 'local', 'pasta-vazia'));
  mkdirSync(join(root, 'fixture'));
  const mw = createProjectMiddleware({
    roots: { local: join(root, 'local'), fixture: join(root, 'fixture') },
    cacheDir: join(root, 'cache'),
    variants: false,
    noRouteFiles: true,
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

async function openDemo() {
  const store = createEditorStore();
  const r = await openProjectInto(store, createRawDevSource('local', 'demo', fetcher), { journal: null, lock: false });
  expect(r.errors).toEqual([]);
  return store;
}

const noteOnDisk = (): string | undefined =>
  (
    JSON.parse(readFileSync(join(root, 'local', 'demo', 'chapters', 'demo', 'main.json'), 'utf8')) as {
      slides: { notes?: string }[];
    }
  ).slides[1]?.notes;

describe('ROB-01 — o commit chegou ao disco, a resposta não', () => {
  it('com o servidor de pé: o editor confere o disco e dá "Salvo" na hora', async () => {
    net = 'ok';
    const store = await openDemo();
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'resposta perdida' });
    net = 'cut-finish';
    const r = await saveProject(store);
    net = 'ok';
    expect(r.status).toBe('saved');
    expect(store.getState().isDirty()).toBe(false);
    expect(noteOnDisk()).toBe('resposta perdida');
  });

  it('com o servidor caído logo depois: a mensagem não promete "o disco continua como estava" e o Ctrl+B seguinte NÃO acusa "outro programa"', async () => {
    net = 'ok';
    const store = await openDemo();
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'queda depois do commit' });
    net = 'cut-finish-then-down';
    const first = await saveProject(store);
    expect(first.status).toBe('failed');
    expect(first.message).toMatch(/Não deu para confirmar a gravação/);
    expect(first.message).toMatch(/VNbobo\.cmd/);
    expect(first.message).not.toMatch(/continua inteiro|continua como estava|Failed to fetch/);
    expect(noteOnDisk()).toBe('queda depois do commit');
    // o servidor volta (mesma porta): Ctrl+B
    net = 'ok';
    const asked: string[][] = [];
    const again = await saveProject(store, { onConflict: async (f) => (asked.push(f), 'cancel') });
    expect(asked).toEqual([]);
    expect(['saved', 'nothing']).toContain(again.status);
    expect(store.getState().isDirty()).toBe(false);
    expect(existsSync(join(root, 'local', 'demo', '.novelo-save.json'))).toBe(false);
  });

  it('servidor fechado ANTES da gravação: "Não foi possível salvar" com o VNbobo fechado (o disco intacto)', async () => {
    net = 'ok';
    const store = await openDemo();
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'nunca chegou' });
    net = 'down';
    const r = await saveProject(store);
    net = 'ok';
    expect(r.status).toBe('failed');
    expect(r.message).toMatch(/VNbobo\.cmd/);
    expect(r.message).not.toMatch(/Failed to fetch/);
    expect(noteOnDisk()).not.toBe('nunca chegou');
  });
});

describe('ROB-02 — o erro de uma gravação sai da barra quando a seguinte grava', () => {
  it('Ctrl+B falha (servidor fechado) → Ctrl+B grava: o cartão vermelho some e a barra confirma "Salvo"', async () => {
    net = 'ok';
    const store = await openDemo();
    const env = { store, source: null };
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'cartão velho' });
    net = 'down';
    expect((await uiSave(env)).status).toBe('failed');
    expect(store.getState().messages.filter((m) => m.level === 'error').length).toBe(1);
    net = 'ok';
    expect((await uiSave(env)).status).toBe('saved');
    expect(store.getState().messages.filter((m) => m.level === 'error')).toEqual([]);
    expect(store.getState().messages.at(-1)).toMatchObject({ level: 'info', text: expect.stringMatching(/^Salvo/) });
  });
});

describe('ROB-03 — pastas com projeto que a lista deixa de fora', () => {
  it('nome que não serve e projeto uma pasta abaixo: avisados com o nome que serve; pasta sem projeto, não', async () => {
    net = 'ok';
    const list = await listIgnoredDevFolders(fetcher);
    const by = Object.fromEntries(list.map((f) => [f.folder, f]));
    expect(Object.keys(by).sort()).toEqual(['Meu Jogo Ação - Cópia', 'jogo-extraido']);
    expect(by['Meu Jogo Ação - Cópia']).toMatchObject({ reason: 'name', suggestion: 'meu-jogo-acao-copia' });
    // a pasta de dentro se chama "demo", que já existe na raiz: o nome sugerido é outro
    expect(by['jogo-extraido']).toMatchObject({ reason: 'nested', inner: 'demo', suggestion: 'demo-2' });
    expect(ignoredFolderAdvice(by['jogo-extraido']!)).toMatch(/Extrair Tudo/);
    expect(ignoredFolderAdvice(by['Meu Jogo Ação - Cópia']!)).toMatch(/Renomeie a pasta para "meu-jogo-acao-copia"/);
    expect(projectFolderSlug('Jogo')).toBe('jogo');
  });
});
