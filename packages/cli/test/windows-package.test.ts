/**
 * F8.10 — o PACOTE WINDOWS sem o navegador (F8_DESENHO §6): o nome da pasta, a porta fixa, o conteúdo conferido (só o
 * site, o servidor, o Node e as licenças — no zip também), o `.cmd`, o LEIA-ME, as licenças, o programa
 * (`app/jogo.mjs` = `windows/jogo.ts` sem os tipos) e as rotas do servidor (identidade, Sair, outra janela, `Host`,
 * cabeçalho, porta ocupada, outra versão) rodando no próprio processo SEM janela. Fixture SINTÉTICA `minimal` (player
 * falso, exceto no teste do comando). Portas da tarefa: 6105–6109. O Edge de verdade é o `windows-edge.test.ts`.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer, type Server } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildSite } from '../src/commands/build.ts';
import { exportCommand } from '../src/commands/export.ts';
import { main } from '../src/index.ts';
import { REPO_ROOT } from '../src/paths.ts';
import { MIME_TYPES } from '../src/server.ts';
import {
  ACTION_HEADER,
  HOST_META,
  ID_PATH,
  MIME,
  PORT_BASE,
  PORT_SPAN,
  QUIT_PATH,
  TEXTS,
  WINDOW_PATH,
  findEdge,
  gamePort,
  parseGameArgs,
  runGame,
  staticPath,
  withHostMeta,
  windowArgs,
  pageTracker,
  closingMarker,
  profileDir,
  profileProcessCount,
  storageHeld,
  waitProfileFree,
  GAME_WINDOW_FLAGS,
  type GameInfo,
} from '../src/windows/jogo.ts';
import {
  LAYOUT,
  buildWindowsPackage,
  cmdText,
  gameProgram,
  layoutProblems,
  listFolder,
  nodeLicense,
  packageName,
  siteFilesForPackage,
} from '../src/windows/package.ts';
import { NOW, capture, cleanupRoots, makeWorld, type World } from './f7-world.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanupRoots);

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });

/** Um `node.exe` FALSO (pequeno) com um `LICENSE` ao lado — o teste do layout não copia 100 MB. */
function fakeNode(root: string): string {
  const dir = join(root, 'node-falso');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'node.exe'), 'MZ falso');
  writeFileSync(join(dir, 'LICENSE'), 'Node.js license (falsa, teste)\n');
  return join(dir, 'node.exe');
}

/** Os nomes das entradas de um zip (sem descompactar). */
function zipNames(file: string): string[] {
  const names: string[] = [];
  unzipSync(new Uint8Array(readFileSync(file)), {
    filter: (f) => {
      names.push(f.name);
      return false;
    },
  });
  return names.sort();
}

describe('pacote Windows — nomes, porta, programa', () => {
  it('packageName: sem acentos nem símbolos do cmd; vazio/reservado = o ID', () => {
    expect(packageName('Teste & Exemplo: o "jogo"', 'x')).toBe('Teste Exemplo o jogo');
    expect(packageName('Canção à noite', 'x')).toBe('Cancao a noite');
    expect(packageName('%PATH% ^ ! < >', 'meu-jogo')).toBe('PATH');
    expect(packageName('***', 'meu-jogo')).toBe('meu-jogo');
    expect(packageName('CON', 'meu_jogo')).toBe('meu_jogo');
    expect(packageName('x'.repeat(90), 'j')).toHaveLength(60);
  });

  it('gamePort: fixa por ID, na faixa (fora da dinâmica do Windows), diferente para IDs diferentes', () => {
    for (const id of ['minimal', 'f8', 'meu-jogo', 'a']) {
      const p = gamePort(id);
      expect(p).toBe(gamePort(id));
      expect(p).toBeGreaterThanOrEqual(PORT_BASE);
      expect(p).toBeLessThan(PORT_BASE + PORT_SPAN);
      expect(p).toBeLessThan(49152);
    }
    expect(gamePort('minimal')).not.toBe(gamePort('f8'));
  });

  it('o servidor do pacote usa os MESMOS tipos MIME do servidor da CLI e acha o MESMO Edge do lançador do editor', () => {
    expect(MIME).toEqual(MIME_TYPES);
    const editor = pathToFileURL(resolve(REPO_ROOT, 'packages/editor/launcher/server.ts')).href;
    const r = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `import { findEdge } from '${editor}'; console.log(JSON.stringify(findEdge()));`],
      { encoding: 'utf8', windowsHide: true },
    );
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout.trim().split('\n').pop()!)).toEqual(findEdge());
  });

  it('a marca do hospedeiro entra uma vez logo depois do <head>; caminhos fora do site são recusados', () => {
    const html = '<!doctype html><html><head><meta charset="UTF-8" /></head><body></body></html>';
    const once = withHostMeta(html);
    expect(once.indexOf(HOST_META)).toBeGreaterThan(once.indexOf('<head>'));
    expect(once.indexOf(HOST_META)).toBeLessThan(once.indexOf('<meta charset'));
    expect(withHostMeta(once)).toBe(once);
    const base = resolve('/site');
    expect(staticPath(base, '/../x')).toBeNull();
    expect(staticPath(base, '/a/%2e%2e/%2e%2e/x')).toBeNull();
    expect(staticPath(base, '/a\\b')).toBeNull();
    expect(staticPath(base, '/game/build.json')).toBe(join(base, 'game', 'build.json'));
  });

  it('a janela do jogo: --app no endereço local, perfil próprio, sem sincronizar com a conta nem primeira execução', () => {
    const args = windowArgs('http://127.0.0.1:6105/', 'C:\\perfil', ['--x']);
    expect(args.slice(0, 2)).toEqual(['--app=http://127.0.0.1:6105/', '--user-data-dir=C:\\perfil']);
    for (const flag of [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-sync',
      '--edge-skip-compat-layer-relaunch',
    ])
      expect(args).toContain(flag);
    expect(args.at(-1)).toBe('--x');
    expect(GAME_WINDOW_FLAGS.some((a) => a.startsWith('--remote-debugging'))).toBe(false);
  });

  it('pageTracker: o servidor fecha quando a ÚLTIMA página do navegador some (mensagens do pipe, NUL no meio)', () => {
    let closed = 0;
    const feed = pageTracker(() => closed++);
    const m = (o: object): string => `${JSON.stringify(o)}\0`;
    const created = (id: string, type = 'page') =>
      m({ method: 'Target.targetCreated', params: { targetInfo: { targetId: id, type } } });
    const destroyed = (id: string) => m({ method: 'Target.targetDestroyed', params: { targetId: id } });
    // uma página e um service worker; a mensagem chega partida em dois pedaços
    const first = created('A') + created('SW', 'service_worker');
    feed(first.slice(0, 20));
    feed(Buffer.from(first.slice(20)));
    feed(m({ id: 1, result: {} }) + created('B'));
    feed(destroyed('B'));
    expect(closed).toBe(0); // ainda há a janela A (a 2ª janela fechou)
    feed(destroyed('SW'));
    expect(closed).toBe(0);
    feed('lixo\0' + destroyed('A'));
    expect(closed).toBe(1);
  });

  it('perfil do jogo fora do pacote; a marca "acabou de fechar" ao lado dele; contar os navegadores do perfil', () => {
    const profile = profileDir('meu-jogo', { LOCALAPPDATA: 'C:\\Dados' });
    expect(profile).toBe(join('C:\\Dados', 'VNbobo', 'jogos', 'meu-jogo', 'navegador'));
    expect(closingMarker(profile)).toBe(join('C:\\Dados', 'VNbobo', 'jogos', 'meu-jogo', 'fechando.json'));
    // nenhum navegador usa um perfil que não existe (no Windows a contagem roda; fora dele, null)
    const n = profileProcessCount(join(REPO_ROOT, 'local', '.cache', 'perfil-que-nao-existe-f810'));
    expect(n).toBe(process.platform === 'win32' ? 0 : null);
    // perfil sem banco nenhum: nada segura os saves
    expect(storageHeld(join(REPO_ROOT, 'local', '.cache', 'perfil-que-nao-existe-f810'))).toEqual([]);
  });

  it('espera do perfil: com a marca, conta os processos (no máximo a cada 2,5 s) até 0; auxiliar que demora não segura com os arquivos livres', async () => {
    const empty = join(REPO_ROOT, 'local', '.cache', 'perfil-que-nao-existe-f810');
    // sem a marca: só os arquivos decidem — nenhuma contagem
    const quick = await waitProfileFree(empty, { recentClose: false, count: () => 5 });
    expect(quick).toMatchObject({ free: true, counts: 0 });
    const seen: number[] = [];
    const answers = [2, 1, 0];
    let slow = 0;
    const w = await waitProfileFree(empty, {
      recentClose: true,
      onSlow: () => slow++,
      count: () => {
        seen.push(Date.now());
        return answers.shift() ?? 0;
      },
    });
    expect(w).toMatchObject({ free: true, counts: 3 });
    expect(slow).toBe(1); // o jogador foi avisado uma vez
    for (let i = 1; i < seen.length; i++) expect(seen[i]! - seen[i - 1]!).toBeGreaterThanOrEqual(2400);
    // um processo do perfil que nunca some, com os arquivos livres: basta o tempo `enoughMs`
    const t0 = Date.now();
    expect(await waitProfileFree(empty, { recentClose: true, count: () => 1, enoughMs: 3000 })).toMatchObject({
      free: true,
    });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(2900);
    // PowerShell falhando: 3 falhas com os arquivos livres = livre; prazo estourado = abre mesmo assim
    expect(await waitProfileFree(empty, { recentClose: true, count: () => null, ms: 20_000 })).toMatchObject({
      free: true,
      counts: 3,
    });
    expect(await waitProfileFree(empty, { recentClose: true, count: () => 1, ms: 300 })).toMatchObject({ free: false });
  });

  it('banco dos saves preso: o LOCK do IndexedDB com a faixa travada é "preso"; solto, livre (Windows)', async () => {
    if (process.platform !== 'win32') return;
    // um navegador de verdade seria lento aqui: o `LOCK` vazio de um banco sintético, travado por um processo filho
    // com a MESMA trava do LevelDB do Chromium (LockFileEx na faixa inteira) — o teste no Edge cobre o caso real
    const profile = mkdtempSync(join(tmpdir(), 'vnbobo-f810-lock-'));
    try {
      const dir = join(profile, 'Default', 'IndexedDB', 'http_127.0.0.1_6109.indexeddb.leveldb');
      mkdirSync(dir, { recursive: true });
      const lock = join(dir, 'LOCK');
      writeFileSync(lock, '');
      expect(storageHeld(profile)).toEqual([]);
      const holder = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '$f = [System.IO.File]::Open($env:VNBOBO_LOCK, "Open", "ReadWrite", "ReadWrite"); $f.Lock(0, 4294967295); ' +
            '[Console]::Out.WriteLine("preso"); [Console]::Out.Flush(); [Console]::In.ReadLine() | Out-Null; $f.Close()',
        ],
        { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: { ...process.env, VNBOBO_LOCK: lock } },
      );
      try {
        await new Promise<void>((done, fail) => {
          holder.stdout.on('data', (b: Buffer) => b.toString().includes('preso') && done());
          holder.once('exit', () => fail(new Error('a trava de teste não segurou o LOCK')));
        });
        expect(storageHeld(profile)).toEqual([lock]);
      } finally {
        holder.stdin.end('\n');
        await new Promise((d) => holder.once('exit', d));
      }
      expect(storageHeld(profile)).toEqual([]);
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  });

  it('opções do programa: --porta, --navegador, --arg-navegador (repetível), --sem-caixa; desconhecida = erro', () => {
    expect(parseGameArgs(['--porta', '6105', '--arg-navegador', '-a', '--arg-navegador', '-b', '--sem-caixa'])).toEqual(
      {
        port: 6105,
        browserArgs: ['-a', '-b'],
        messageBox: false,
      },
    );
    expect(() => parseGameArgs(['--porta', '0'])).toThrow(/porta/);
    expect(() => parseGameArgs(['--x'])).toThrow(/desconhecida/);
  });

  it('app/jogo.mjs = jogo.ts sem os tipos: JavaScript válido que só importa node:*', () => {
    const js = gameProgram();
    expect(js).not.toMatch(/^import type /m);
    const imports = [...js.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const m of imports) expect(m).toMatch(/^node:/);
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: js, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
  });

  it('a licença do Node empacotada é a cópia oficial da MESMA versão (a do pacote portátil)', () => {
    const lic = nodeLicense(process.execPath, REPO_ROOT);
    expect(lic.text).toMatch(/Node\.js is licensed for use as follows/);
    const copy = resolve(REPO_ROOT, `packages/editor/launcher/licenses/node-${process.version}-LICENSE.txt`);
    expect(lic.text.replace(/\r\n/g, '\n')).toBe(readFileSync(copy, 'utf8').replace(/\r\n/g, '\n'));
  });
});

describe('pacote Windows — conteúdo (player e Node falsos)', () => {
  it('só o site, o servidor, o Node e as licenças; o zip tem a mesma lista; .cmd, LEIA-ME e jogo.json certos', async () => {
    const w = makeWorld();
    const r = await buildSite('minimal', { ...build(w), log: () => undefined });
    const site = siteFilesForPackage(r.outDir);
    // o kit de publicação e os mapas ficam de fora; as licenças do player ficam
    expect(site).toContain('index.html');
    expect(site).toContain('game/build.json');
    for (const kit of ['PUBLICAR.md', '.nojekyll', 'vercel.json', '_headers', '.github/workflows/deploy.yml'])
      expect(site).not.toContain(kit);
    expect(site.some((p) => p.endsWith('.map'))).toBe(false);

    const out = join(w.root, 'saida');
    const pkg = buildWindowsPackage({ siteDir: r.outDir, out, nodeExe: fakeNode(w.root) });
    expect(pkg.folder).toBe(join(out, pkg.folder.split(/[\\/]/).pop()!));
    const files = listFolder(pkg.folder);
    const expected = [
      `${pkg.folder.split(/[\\/]/).pop()}.cmd`,
      LAYOUT.readme,
      LAYOUT.node,
      LAYOUT.program,
      LAYOUT.info,
      ...Object.values(LAYOUT.licenses),
      ...site.map((p) => `${LAYOUT.site}/${p}`),
    ].sort();
    expect(files).toEqual(expected);
    expect(layoutProblems(files, pkg.folder.split(/[\\/]/).pop()!, site)).toEqual([]);
    // conferência pega o que sobra e o que falta
    expect(layoutProblems([...files, 'app/extra.js'], pkg.folder.split(/[\\/]/).pop()!, site)).toEqual([
      'arquivo fora do desenho: app/extra.js',
    ]);
    // o zip: a pasta do jogo na raiz, exatamente os mesmos arquivos
    const top = pkg.folder.split(/[\\/]/).pop()!;
    expect(zipNames(pkg.zip)).toEqual(files.map((f) => `${top}/${f}`).sort());
    expect(pkg.files).toBe(files.length);

    const info = JSON.parse(readFileSync(join(pkg.folder, LAYOUT.info), 'utf8')) as GameInfo;
    expect(info).toEqual({ id: 'minimal', title: info.title, port: gamePort('minimal'), build: info.build });
    expect(info.build).toMatch(/^[0-9a-f]{16}$/);
    const cmd = readFileSync(join(pkg.folder, `${top}.cmd`), 'utf8');
    expect(cmd).toBe(cmdText(top));
    expect(cmd).toContain('start "');
    expect(cmd).toContain('/min "%~dp0node\\node.exe" "%~dp0app\\jogo.mjs" %*');
    expect(/^[\x20-\x7e\r\n]*$/.test(cmd), 'o .cmd é ASCII').toBe(true);
    const readme = readFileSync(join(pkg.folder, LAYOUT.readme), 'utf8');
    for (const must of [
      'Desbloquear',
      'O Windows protegeu o computador',
      'Executar assim mesmo',
      `porta ${info.port}`,
      'Microsoft Edge',
      'Google Chrome',
      '%LOCALAPPDATA%\\VNbobo\\jogos\\minimal\\navegador',
      'node\\LICENSE ',
      'LICENCAS\\THIRD_PARTY.txt',
    ])
      expect(readme).toContain(must);
    expect(readFileSync(join(pkg.folder, LAYOUT.licenses.node), 'utf8')).toMatch(/falsa, teste/);
    expect(readme).toContain('\r\n');
    expect(readFileSync(join(pkg.folder, LAYOUT.licenses.vnbobo), 'utf8')).toMatch(/MIT License/);
    expect(readFileSync(join(pkg.folder, LAYOUT.licenses.thirdParty), 'utf8')).toMatch(/Licenças de terceiros/);
    expect(readFileSync(join(pkg.folder, LAYOUT.program), 'utf8')).toBe(gameProgram());
    // nenhum caminho deste PC no que vai para o jogador (o site e o programa)
    for (const f of files.filter((p) => /\.(json|html|js|mjs|txt|cmd)$/.test(p))) {
      const text = readFileSync(join(pkg.folder, ...f.split('/')), 'utf8');
      expect(text, f).not.toContain(w.root);
      expect(text, f).not.toContain(REPO_ROOT);
    }
  });

  it('a saída dentro da pasta do site é recusada; --out terminado em .zip grava esse arquivo', async () => {
    const w = makeWorld();
    const r = await buildSite('minimal', { ...build(w), log: () => undefined });
    expect(() =>
      buildWindowsPackage({ siteDir: r.outDir, out: join(r.outDir, 'x'), nodeExe: fakeNode(w.root) }),
    ).toThrow(/dentro da pasta do site/);
    const zip = join(w.root, 'outra', 'meu.zip');
    const pkg = buildWindowsPackage({ siteDir: r.outDir, out: zip, nodeExe: fakeNode(w.root) });
    expect(pkg.zip).toBe(zip);
    expect(pkg.folder.startsWith(join(w.root, 'outra'))).toBe(true);
  });
});

describe('pacote Windows — o servidor (sem janela, no próprio processo)', () => {
  const PORT = 6105;
  const OTHER = 6106;

  it('perfil ainda fechando: a abertura espera (com aviso) e a 2ª abertura NÃO abre janela no navegador de saída', async () => {
    const w = makeWorld();
    const r = await buildSite('minimal', { ...build(w), log: () => undefined });
    const port = 6109;
    const info: GameInfo = { id: 'minimal', title: 'Fixture', port, build: 'b1' };
    const local = mkdtempSync(join(tmpdir(), 'vnbobo-f810-espera-'));
    const profile = profileDir(info.id, { LOCALAPPDATA: local });
    try {
      // o navegador anterior ainda está saindo: o `lockfile` do perfil existe
      mkdirSync(profile, { recursive: true });
      writeFileSync(join(profile, 'lockfile'), '');
      const logs: string[] = [];
      // "navegador" = o próprio node (recusa as opções e sai na hora: nenhuma janela de verdade)
      const first = runGame({
        info,
        siteDir: r.outDir,
        browser: process.execPath,
        env: { ...process.env, LOCALAPPDATA: local },
        messageBox: false,
        log: (m) => logs.push(m),
      });
      // o servidor já escuta enquanto espera; o jogador é avisado
      await expect.poll(() => logs.some((l) => l === TEXTS.stillClosing('Fixture')), { timeout: 10_000 }).toBe(true);
      const again: string[] = [];
      const second = await runGame({
        info,
        siteDir: r.outDir,
        noWindow: true,
        messageBox: false,
        log: (m) => again.push(m),
      });
      expect(second.outcome).toBe('reused');
      expect(again).toContain(TEXTS.stillClosing('Fixture'));
      expect(again).not.toContain(TEXTS.reused('Fixture'));
      // o navegador anterior terminou: abre (o "navegador" de mentira sai sozinho e o servidor fecha)
      rmSync(join(profile, 'lockfile'));
      const run = await first;
      expect(run.outcome).toBe('started');
      expect(await run.done).toBe(0);
      expect(logs.some((l) => l.startsWith('perfil livre em '))).toBe(true);
    } finally {
      rmSync(local, { recursive: true, force: true });
    }
  });

  it('identidade, marca no index.html, faixas, Host/cabeçalho/origem, 2ª abertura, outra versão, porta ocupada, Sair', async () => {
    const w = makeWorld();
    const r = await buildSite('minimal', { ...build(w), log: () => undefined });
    const info: GameInfo = { id: 'minimal', title: 'Fixture', port: PORT, build: 'b1' };
    const logs: string[] = [];
    const run = await runGame({ info, siteDir: r.outDir, noWindow: true, messageBox: false, log: (m) => logs.push(m) });
    try {
      expect(run.outcome).toBe('started');
      const base = `http://127.0.0.1:${PORT}`;
      const id = await fetch(`${base}${ID_PATH}`).then((x) => x.json());
      expect(id).toEqual({ vnbobo: 'jogo', id: 'minimal', build: 'b1' });
      const html = await fetch(`${base}/`).then((x) => x.text());
      expect(html.split(HOST_META)).toHaveLength(2);
      expect(await fetch(`${base}/index.html`).then((x) => x.text())).toBe(html);
      // nada é gravado: só GET/HEAD no site
      expect((await fetch(`${base}/game/build.json`, { method: 'PUT', body: 'x' })).status).toBe(405);
      expect((await fetch(`${base}/nao-existe.png`)).status).toBe(404);
      const ranged = await fetch(`${base}/game/build.json`, { headers: { Range: 'bytes=0-9' } });
      expect(ranged.status).toBe(206);
      expect((await ranged.arrayBuffer()).byteLength).toBe(10);
      // rotas: Host de fora (DNS rebinding), sem o cabeçalho, origem de fora → recusadas
      const raw = (path: string, headers: Record<string, string>, method = 'POST') =>
        new Promise<number>((done, fail) => {
          import('node:http').then(({ request }) => {
            const q = request({ host: '127.0.0.1', port: PORT, path, method, headers }, (s) => {
              s.resume();
              done(s.statusCode ?? 0);
            });
            q.on('error', fail);
            q.end();
          }, fail);
        });
      // `..` codificado não sai da pasta do site
      expect(await raw('/..%2f..%2fpackage.json', {}, 'GET')).toBe(400);
      expect(await raw('/%2e%2e/%2e%2e/package.json', {}, 'GET')).toBe(404);
      expect(await raw(ID_PATH, { Host: 'mal.exemplo:80' }, 'GET')).toBe(403);
      expect(await raw(QUIT_PATH, {})).toBe(403);
      expect(await raw(QUIT_PATH, { [ACTION_HEADER]: '1', Origin: 'http://mal.exemplo' })).toBe(403);
      expect(await raw(WINDOW_PATH, { [ACTION_HEADER]: '1' })).toBe(202);
      expect(logs.some((l) => l.includes('outra janela pedida'))).toBe(true);

      // 2ª abertura do MESMO jogo: só pede outra janela e sai (nenhum servidor novo)
      const second = await runGame({ info, siteDir: r.outDir, noWindow: true, messageBox: false, log: () => {} });
      expect(second.outcome).toBe('reused');
      expect(await second.done).toBe(0);
      // outra versão do mesmo jogo aberta: mensagem, código 1
      const msgs: string[] = [];
      const other = await runGame({
        info: { ...info, build: 'b2' },
        siteDir: r.outDir,
        noWindow: true,
        messageBox: false,
        log: (m) => msgs.push(m),
      });
      expect(other.outcome).toBe('other-version');
      expect(await other.done).toBe(1);
      expect(msgs).toEqual([TEXTS.otherVersion('Fixture')]);

      // Sair (com o cabeçalho, da mesma origem): 202 e o programa termina com 0
      const quit = await fetch(`${base}${QUIT_PATH}`, {
        method: 'POST',
        headers: { [ACTION_HEADER]: 'sair', Origin: base },
      });
      expect(quit.status).toBe(202);
      expect(await run.done).toBe(0);
      expect(
        await fetch(`${base}${ID_PATH}`).then(
          () => 'respondeu',
          () => 'fechado',
        ),
      ).toBe('fechado');
    } finally {
      await run.close();
    }
  });

  it('porta ocupada por OUTRO programa: mensagem clara, código 1, nenhuma outra porta', async () => {
    const w = makeWorld();
    const r = await buildSite('minimal', { ...build(w), log: () => undefined });
    const busy: Server = createServer((_q, s) => s.end('outro programa'));
    await new Promise<void>((d) => busy.listen(OTHER, '127.0.0.1', () => d()));
    try {
      const msgs: string[] = [];
      const run = await runGame({
        info: { id: 'minimal', title: 'Fixture', port: OTHER, build: 'b1' },
        siteDir: r.outDir,
        noWindow: true,
        messageBox: false,
        log: (m) => msgs.push(m),
      });
      expect(run.outcome).toBe('port-busy');
      expect(await run.done).toBe(1);
      expect(msgs).toEqual([TEXTS.portBusy('Fixture', OTHER)]);
      expect(msgs[0]).toContain(`outro programa está usando a porta ${OTHER}`);
    } finally {
      await new Promise<void>((d) => busy.close(() => d()));
    }
  });
});

describe('vnbobo export --windows', () => {
  it('uso: --windows junto de --zip/--itch = erro de uso', async () => {
    const io = capture();
    expect(await main(['export', 'minimal', '--windows', '--zip'], io)).toBe(2);
    expect(io.text()).toContain('Escolha UM: --zip ou --itch (ou --windows).');
  });

  it('o comando monta a pasta e o zip com o Node DESTA máquina e mostra zip, tamanho e sha256', async () => {
    const w = makeWorld();
    const out = join(w.root, 'pacote');
    const io = capture();
    expect(await exportCommand('minimal', io, { kind: 'windows', out, build: build(w) }), io.text()).toBe(0);
    const text = io.text();
    expect(text).toMatch(/Pacote Windows: /);
    expect(text).toMatch(/zip .*\.zip — \d+ arquivo\(s\), [\d,.]+ MB; sha256 [0-9a-f]{64}/);
    expect(text).toContain(`porta fixa do jogo: ${gamePort('minimal')}`);
    const folder = text.match(/Pacote Windows: (.+)/)![1]!.trim();
    const top = folder.split(/[\\/]/).pop()!;
    const files = listFolder(folder);
    expect(readFileSync(join(folder, LAYOUT.node)).equals(readFileSync(process.execPath))).toBe(true);
    const zip = text.match(/zip (.+\.zip) — /)![1]!;
    expect(zipNames(zip)).toEqual(files.map((f) => `${top}/${f}`).sort());
    expect(files.filter((f) => !f.startsWith(`${LAYOUT.site}/`))).toEqual(
      [`${top}.cmd`, LAYOUT.readme, LAYOUT.node, LAYOUT.program, LAYOUT.info, ...Object.values(LAYOUT.licenses)].sort(),
    );
  });
});
