// @vitest-environment node
/**
 * Chave de assinatura e geração de versões (F7, U1 — F7_DESENHO §12; PLANO_F7 §6.1): a chave só é criada por
 * comando explícito, CIFRADA com senha, nunca dentro do repositório (nem em `local/`), nunca sobrescrita, e a
 * pasta real é recusada em teste; o `--release` nunca cria chave, só roda com terminal e NÃO assina se a varredura
 * de privacidade achar algo nas partes. Zips das partes determinísticos e com as guardas de caminho.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../launcher/release.ts';
import { UpdateError } from '../launcher/update/errors.ts';
import { defaultKeysDir, initKey, isInside, loadKeyFile, readPublicKeys } from '../launcher/update/keys.ts';
import { verifyManifest } from '../launcher/update/manifest.ts';
import { defaultNeedles, scanFiles } from '../launcher/update/privacy.ts';
import { defaultL1Loader, loadL1Scan, releaseL1Scan, type L1Api } from '../launcher/update/privacy-l1.ts';
import { createRelease } from '../launcher/update/release-core.ts';
import { deterministicZip, entryProblem, extractPart, readPart } from '../launcher/update/zip.ts';
import { ephemeralKeys } from '../launcher/testing/keys.ts';
import { syntheticStage } from '../launcher/testing/synthetic.ts';

const EDITOR_DIR = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(EDITOR_DIR, '..', '..');
const PASS = 'senha de teste bem comprida';
const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'vnbobo-u1-rel-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const code = (fn: () => unknown): string => {
  try {
    fn();
    return 'ok';
  } catch (e) {
    return e instanceof UpdateError ? e.code : `outro: ${(e as Error).message}`;
  }
};

describe('--init-key (só o Erick)', () => {
  it('recusa gravar a chave sob a raiz do repositório (raiz, local/, outra grafia do caminho)', () => {
    for (const dir of [
      REPO_ROOT,
      join(REPO_ROOT, 'local', 'keys'),
      join(REPO_ROOT, 'packages', 'editor', 'launcher'),
      process.platform === 'win32' ? join(REPO_ROOT.toUpperCase(), 'local', 'chaves-novas') : join(REPO_ROOT, 'x'),
      join(REPO_ROOT, 'local', '..', 'local', 'k'),
    ]) {
      let err: unknown = null;
      try {
        initKey({ dir, keyId: 'k1', role: 'active', passphrase: PASS, repoRoot: REPO_ROOT });
      } catch (e) {
        err = e;
      }
      expect((err as UpdateError | null)?.code, dir).toBe('key');
      expect((err as Error).message).toMatch(/NUNCA fica dentro do repositório/);
    }
    expect(existsSync(join(REPO_ROOT, 'local', 'keys'))).toBe(false);
    expect(existsSync(join(REPO_ROOT, 'k1.pem'))).toBe(false);
  });

  it('em teste, a pasta REAL das chaves é recusada (nada é criado lá)', () => {
    const real = defaultKeysDir();
    expect(isInside(real, REPO_ROOT)).toBe(false);
    expect(
      code(() => initKey({ dir: real, keyId: 'k-teste', role: 'active', passphrase: PASS, repoRoot: REPO_ROOT })),
    ).toBe('key');
    expect(existsSync(join(real, 'k-teste.pem'))).toBe(false);
    // mesmo com só VNBOBO_TEST
    const local = tmp();
    const env = { VNBOBO_TEST: '1', LOCALAPPDATA: local };
    expect(
      code(() =>
        initKey({ dir: defaultKeysDir(env), keyId: 'k1', role: 'active', passphrase: PASS, repoRoot: REPO_ROOT, env }),
      ),
    ).toBe('key');
    expect(readdirSync(local)).toEqual([]);
  });

  // W19 (rename): as chaves de quem publica continuam onde estavam (%LOCALAPPDATA%\Novelo\signing)
  it('pasta padrão das chaves: a nova; sem ela e com a de antes (Novelo), a de antes; em teste as duas são recusadas', () => {
    const local = tmp();
    const env = { LOCALAPPDATA: local };
    const now = join(local, 'VNbobo', 'signing');
    const before = join(local, 'Novelo', 'signing');
    expect(defaultKeysDir(env, () => false)).toBe(now);
    expect(defaultKeysDir(env, (p) => p === before)).toBe(before);
    expect(defaultKeysDir(env, () => true)).toBe(now);
    for (const dir of [now, before])
      expect(
        code(() =>
          initKey({
            dir,
            keyId: 'k1',
            role: 'active',
            passphrase: PASS,
            repoRoot: REPO_ROOT,
            env: { NOVELO_TEST: '1', ...env },
          }),
        ),
      ).toBe('key');
    expect(readdirSync(local)).toEqual([]);
  });

  it('pasta temporária: PKCS#8 CIFRADO + chave pública; nunca sobrescreve; senha curta recusada', () => {
    const dir = join(tmp(), 'assinatura');
    const r = initKey({ dir, keyId: 'k1', role: 'active', passphrase: PASS, repoRoot: REPO_ROOT });
    const pem = readFileSync(r.privateFile, 'utf8');
    expect(pem).toMatch(/^-----BEGIN ENCRYPTED PRIVATE KEY-----/);
    expect(pem).not.toMatch(/BEGIN PRIVATE KEY/);
    expect(readPublicKeys(dir)).toEqual([r.key]);
    expect(code(() => initKey({ dir, keyId: 'k1', role: 'active', passphrase: PASS, repoRoot: REPO_ROOT }))).toBe(
      'key',
    );
    expect(readFileSync(r.privateFile, 'utf8')).toBe(pem);
    expect(code(() => initKey({ dir, keyId: 'k2', role: 'reserve', passphrase: 'curta', repoRoot: REPO_ROOT }))).toBe(
      'key',
    );
    // a senha abre; a errada não; sem o arquivo = erro (o --release nunca cria chave)
    expect(loadKeyFile(dir, 'k1', PASS).asymmetricKeyType).toBe('ed25519');
    expect(() => loadKeyFile(dir, 'k1', 'outra senha comprida')).toThrow(/Senha errada/);
    expect(() => loadKeyFile(dir, 'k7', PASS)).toThrow(/nunca cria chave/);
    expect(existsSync(join(dir, 'k7.pem'))).toBe(false);
  });

  it('a CLI sem terminal recusa --init-key e --release (nada é criado, nada é montado)', () => {
    const dir = join(tmp(), 'cli');
    const run = (args: string[]) =>
      spawnSync(process.execPath, [join(EDITOR_DIR, 'launcher', 'release.ts'), ...args], {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, VNBOBO_TEST: '1' },
        timeout: 60_000,
      });
    const a = run(['--init-key', '--dir', dir]);
    expect(a.status).toBe(1);
    expect(a.stderr).toMatch(/terminal/);
    expect(existsSync(dir)).toBe(false);
    const b = run(['--release', '0.9.0', '--keys-dir', dir, '--out', join(dir, 'saida')]);
    expect(b.status).toBe(1);
    expect(b.stderr).toMatch(/terminal/);
    expect(existsSync(dir)).toBe(false);
  });
});

describe('varredura de privacidade antes de assinar', () => {
  it('agulhas da máquina: pasta do usuário (sem a letra da unidade) e o repositório, nas formas de caminho', () => {
    const n = defaultNeedles('C:\\Repo\\vnbobo', 'C:\\Users\\fulano');
    const texts = n.map((x) => x.text);
    expect(texts).toContain('\\Users\\fulano');
    expect(texts).toContain('/Users/fulano');
    expect(texts).toContain('C:/Repo/vnbobo');
    expect(n.find((x) => x.text === 'PRIVATE KEY-----')?.kind).toBe('chave privada');
  });

  it('acha em UTF-8 e UTF-16LE (texto de executável), sem diferenciar maiúsculas; relata arquivo e TIPO', () => {
    const needles = [{ kind: 'caminho da pasta do usuário', text: '\\Users\\fulano' }];
    const files = new Map<string, Uint8Array>([
      ['app/server.mjs', new TextEncoder().encode('const x = "C:\\\\users\\\\FULANO\\\\a";'.replace(/\\\\/g, '\\'))],
      ['node/node.exe', new Uint8Array(Buffer.from('xx C:\\Users\\fulano\\y xx', 'utf16le'))],
      ['app/web/index.html', new TextEncoder().encode('<p>limpo</p>')],
    ]);
    const found = scanFiles(files, needles);
    expect(found).toEqual([
      { file: 'app/server.mjs', kind: 'caminho da pasta do usuário' },
      { file: 'node/node.exe', kind: 'caminho da pasta do usuário' },
    ]);
    expect(JSON.stringify(found)).not.toMatch(/fulano/i);
  });

  it('achou algo numa parte → NÃO assina (a chave nem é pedida) e nada é gravado', async () => {
    const work = tmp();
    const stage = syntheticStage({ dir: work });
    writeFileSync(join(stage, 'app', 'web', 'vazou.js'), 'const p = "C:\\\\Users\\\\fulano\\\\Desktop";');
    const signer = vi.fn(() => ephemeralKeys().active);
    let err: unknown = null;
    try {
      await createRelease({
        stage,
        version: '0.9.0',
        manifestUrls: [],
        mirrors: ['https://exemplo.invalid/0.9.0/'],
        keys: ephemeralKeys().trusted,
        notes: [],
        // as agulhas de uma máquina com a pasta do usuário C:\Users\fulano (o JS guarda com a barra escapada)
        needles: defaultNeedles(join(work, 'repo-falso'), 'C:\\Users\\fulano'),
        signer,
        out: join(work, 'saida'),
      });
    } catch (e) {
      err = e;
    }
    expect((err as UpdateError).code).toBe('privacy');
    expect((err as Error).message).toMatch(/app\/web\/vazou\.js: caminho da pasta do usuário/);
    expect((err as Error).message).not.toMatch(/fulano/i);
    expect(signer).not.toHaveBeenCalled();
    expect(existsSync(join(work, 'saida'))).toBe(false);
  });

  it('varredura do L1 somada: só o que BLOQUEIA conta (arquivo + tipo, sem trecho); achou = não assina', async () => {
    const seen: string[][] = [];
    const fakeL1: L1Api = {
      scanFiles: async (files, opts) => {
        seen.push([...files.keys()]);
        expect(opts.root).toBe('C:\\repo-falso');
        return {
          blocking: true,
          result: {
            results: [
              {
                path: 'app/web/assets/index.js',
                findings: [
                  { kind: 'name', blocking: true },
                  { kind: 'name', blocking: true },
                  { kind: 'vba-name', blocking: false },
                ],
              },
              { path: 'app/server.mjs', findings: [{ kind: 'profile-name', blocking: false }] },
            ],
          },
        };
      },
    };
    const scan = await loadL1Scan('C:\\repo-falso', async () => fakeL1);
    expect(scan).not.toBeNull();
    const work = tmp();
    const stage = syntheticStage({ dir: work });
    const signer = vi.fn(() => ephemeralKeys().active);
    let err: unknown = null;
    try {
      await createRelease({
        stage,
        version: '0.9.0',
        manifestUrls: [],
        mirrors: ['https://exemplo.invalid/0.9.0/'],
        keys: ephemeralKeys().trusted,
        notes: [],
        needles: [],
        ...(scan ? { extraScan: scan } : {}),
        signer,
        out: join(work, 'saida'),
      });
    } catch (e) {
      err = e;
    }
    expect((err as UpdateError).code).toBe('privacy');
    expect((err as Error).message).toMatch(/1 problema\(s\)/);
    expect((err as Error).message).toMatch(/app\/web\/assets\/index\.js: L1\/name/);
    expect((err as Error).message).not.toMatch(/vba-name|profile-name/);
    expect(signer).not.toHaveBeenCalled();
    expect(existsSync(join(work, 'saida'))).toBe(false);
    // as 3 partes inteiras passam pelo L1 (inclusive o app/update.json gerado)
    expect(seen[0]).toContain('node/node.exe');
    expect(seen[0]).toContain('app/update.json');
    expect(seen[0]?.some((f) => f.startsWith('app/node_modules/'))).toBe(true);
    // L1 sem nada bloqueando = nenhum achado; L1 ausente = null (o release.ts avisa)
    const clean = await loadL1Scan('C:\\repo-falso', async () => ({
      scanFiles: async () => ({ blocking: false, result: { results: [] } }),
    }));
    expect(await clean?.(new Map())).toEqual([]);
    expect(await loadL1Scan('C:\\repo-falso', async () => null)).toBeNull();
    // o carregador de verdade numa raiz sem `tools/privacy`: sem a junção, null; com ela (gancho), o módulo
    const found = await defaultL1Loader(join(work, 'sem-tools'));
    expect(found === null || typeof found.scanFiles === 'function').toBe(true);
  });

  it('L1 FALHA FECHADA: presente e quebrado (ou sem scanFiles) = recusa; ausente = recusa sem --sem-l1', async () => {
    const fakeRepo = (api: string): string => {
      const root = tmp();
      mkdirSync(join(root, 'tools', 'privacy', 'src'), { recursive: true });
      writeFileSync(join(root, 'tools', 'privacy', 'src', 'api.ts'), api);
      return root;
    };
    const failure = (p: Promise<unknown>): Promise<string> =>
      p.then(
        () => 'ok',
        (e: unknown) => (e instanceof UpdateError ? e.code : `outro: ${(e as Error).message}`),
      );
    // o arquivo do L1 existe mas lança ao carregar (módulo quebrado no meio do trabalho, dependência ausente)
    const quebrado = fakeRepo("throw new Error('quebrado no meio do trabalho');\nexport {};\n");
    expect(await failure(defaultL1Loader(quebrado))).toBe('privacy');
    expect(await failure(releaseL1Scan(quebrado, { skip: false }))).toBe('privacy');
    // existe mas não tem `scanFiles`
    const semApi = fakeRepo('export const outraCoisa = 1;\n');
    expect(await failure(defaultL1Loader(semApi))).toBe('privacy');
    // existe e funciona: a varredura volta
    const bom = fakeRepo(
      'export async function scanFiles() { return { blocking: false, result: { results: [] } }; }\n',
    );
    const scan = await releaseL1Scan(bom, { skip: false });
    expect(await scan?.(new Map())).toEqual([]);
    // ausente: recusa, dizendo como assinar só com a mínima (de propósito)
    let err: unknown = null;
    try {
      await releaseL1Scan(tmp(), { skip: false, load: async () => null });
    } catch (e) {
      err = e;
    }
    expect((err as UpdateError | null)?.code).toBe('privacy');
    expect((err as Error).message).toMatch(/--sem-l1/);
    // --sem-l1: só a mínima, com aviso, e o L1 nem é carregado
    const load = vi.fn(async () => null);
    const log = vi.fn();
    expect(await releaseL1Scan(quebrado, { skip: true, load, log })).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(log.mock.calls[0]?.[0]).toMatch(/SÓ com a varredura mínima/);
    // a linha de comando aceita a opção sem valor
    expect(parseArgs(['--release', '0.9.0', '--sem-l1']).has('--sem-l1')).toBe(true);
  });

  it('limpo: assina; o manifesto confere com as chaves embutidas; partes determinísticas; pacote inteiro', async () => {
    const work = tmp();
    const keys = ephemeralKeys();
    const stage = syntheticStage({ dir: work });
    const make = (out: string) =>
      createRelease({
        stage,
        version: '0.9.0',
        manifestUrls: ['https://exemplo.invalid/novelo-update.json'],
        mirrors: ['https://exemplo.invalid/0.9.0/'],
        keys: keys.trusted,
        notes: ['Uma novidade'],
        date: '2026-11-02',
        needles: defaultNeedles(REPO_ROOT),
        signer: () => keys.active,
        out,
        packageZip: join(out, 'VNbobo-portatil.zip'),
        packageDir: join(out, 'pacote', 'VNbobo'),
      });
    const a = await make(join(work, 'a'));
    const b = await make(join(work, 'b'));
    for (const name of ['app', 'fonts', 'node'] as const) expect(a.parts[name].sha256).toBe(b.parts[name].sha256);
    const v = verifyManifest(a.manifestBytes, a.signature, keys.trusted, new Set(), { allowLoopback: false });
    expect(v.manifest.parts.node.file).toMatch(/^node-[0-9a-f]{12}\.zip$/);
    expect(existsSync(join(work, 'a', '0.9.0', a.parts.app.file))).toBe(true);
    expect(readFileSync(join(work, 'a', 'novelo-update.json'))).toEqual(Buffer.from(a.manifestBytes));
    const pkg = join(work, 'a', 'pacote', 'VNbobo');
    expect(readFileSync(join(pkg, 'atual.txt'), 'utf8')).toBe('0.9.0\r\n');
    expect(readFileSync(join(pkg, 'VNbobo.cmd'), 'utf8')).toMatch(/goto abrir/);
    expect(readFileSync(join(pkg, 'versoes', '0.9.0', 'app', 'update.json'), 'utf8')).toMatch(/"k2"/);
    expect(existsSync(join(pkg, 'versoes', '0.9.0', 'instalada.json'))).toBe(true);
    expect(a.zip?.files).toBe(
      readdirSync(pkg, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length,
    );
  });
});

describe('zips das partes', () => {
  const z = (entries: Record<string, string>): Uint8Array =>
    zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, new TextEncoder().encode(v)])));

  it('determinístico: mesmas entradas (em qualquer ordem) = mesmos bytes', () => {
    const files = { 'app/b.txt': new Uint8Array([2]), 'app/a.txt': new Uint8Array([1]) };
    expect(deterministicZip(files)).toEqual(deterministicZip(new Map(Object.entries(files).reverse())));
  });

  it('guardas: .., absoluto, \\, :, nome reservado, fora do lugar da parte, maiúsculas repetidas', () => {
    expect(entryProblem('app/web/index.html', 'app')).toBeNull();
    expect(entryProblem('node/node.exe', 'node')).toBeNull();
    expect(entryProblem('app/node_modules/sharp/x.js', 'fonts')).toBeNull();
    for (const [name, part] of [
      ['app/../node/node.exe', 'app'],
      ['/app/x', 'app'],
      ['app\\x', 'app'],
      ['app/x:stream', 'app'],
      ['app/CON', 'app'],
      ['app/nul.txt', 'app'],
      ['app/x.', 'app'],
      ['node/node.exe', 'app'],
      ['app/node_modules/sharp/x.js', 'app'],
      ['app/x', 'fonts'],
      ['VNbobo.cmd', 'node'],
    ] as const)
      expect(entryProblem(name, part), name).not.toBeNull();
    expect(code(() => readPart(z({ 'app/ok.txt': '1', 'app/../../fora.txt': '2' }), 'app'))).toBe('bad-zip');
    expect(code(() => readPart(z({ 'app/A.txt': '1', 'app/a.txt': '2' }), 'app'))).toBe('bad-zip');
    expect(code(() => readPart(new Uint8Array([1, 2, 3]), 'app'))).toBe('bad-zip');
    expect([...readPart(z({ 'app/ok.txt': '1', 'app/sub/': '' }), 'app').keys()]).toEqual(['app/ok.txt']);
  });

  it('extrai pelo zlib do Node (fora da thread principal): guardado + deflate, sha256 de cada arquivo, nunca por cima', async () => {
    const big = new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 31) % 251); // comprime (deflate)
    const files = {
      'app/web/index.html': new TextEncoder().encode('<!doctype html><title>VNbobo</title>'),
      'app/web/assets/fonte.woff2': new Uint8Array([7, 7, 7, 1, 2, 3]), // guardado (sem compressão)
      'app/grande.bin': big,
      'app/vazio.txt': new Uint8Array(0),
    };
    const zip = deterministicZip(files);
    const entries = readPart(zip, 'app');
    expect([...entries.values()].map((e) => [e.name, e.method])).toEqual([
      ['app/grande.bin', 8],
      ['app/vazio.txt', 8],
      ['app/web/assets/fonte.woff2', 0],
      ['app/web/index.html', 8],
    ]);
    const dir = tmp();
    const r = await extractPart(zip, entries, dir);
    for (const [name, data] of Object.entries(files)) {
      // `Buffer.equals` (o `toEqual` compara 3 milhões de bytes um a um: ~17 s com a máquina carregada — medido)
      expect(readFileSync(join(dir, ...name.split('/'))).equals(data), name).toBe(true);
      expect(r.files[name], name).toBe(createHash('sha256').update(data).digest('hex'));
    }
    expect(r.bytes).toBe(Object.values(files).reduce((s, d) => s + d.byteLength, 0));
    // de novo na mesma pasta: recusa gravar por cima (a montagem é sempre numa pasta nova)
    await expect(extractPart(zip, entries, dir)).rejects.toThrow();
  });

  it('dados estragados (CRC-32), comentário no fim, zip cortado → bad-zip, nada aceito', async () => {
    const zip = deterministicZip({ 'app/a.txt': new TextEncoder().encode('conteúdo '.repeat(500)) });
    const entries = readPart(zip, 'app');
    const e = entries.get('app/a.txt');
    const bad = new Uint8Array(zip);
    const at = (e?.dataStart ?? 0) + 5;
    bad[at] = (bad[at] ?? 0) ^ 0x55;
    const err = await extractPart(bad, readPart(bad, 'app'), tmp()).then(
      () => null,
      (x: unknown) => x,
    );
    expect((err as UpdateError | null)?.code).toBe('bad-zip');
    // um comentário no fim do zip (os nossos não têm) e um zip cortado
    const withComment = new Uint8Array([...zip.subarray(0, zip.length - 2), 3, 0, 65, 66, 67]);
    expect(code(() => readPart(withComment, 'app'))).toBe('bad-zip');
    expect(code(() => readPart(zip.subarray(0, zip.length - 10), 'app'))).toBe('bad-zip');
    expect(code(() => readPart(zip.subarray(10), 'app'))).toBe('bad-zip');
  });
});
