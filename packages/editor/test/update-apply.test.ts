// @vitest-environment node
/**
 * ATUALIZADOR do pacote portátil (F7, U1 — PLANO_F7 U1, critérios (a)–(d)) contra o servidor de atualização
 * FALSO, com versões SINTÉTICAS assinadas por chaves EFÊMERAS:
 *
 * (a) o aviso (sem instalar nada); "Atualizar" com só o editor mudado baixa só a parte `app` (as outras por link
 *     físico, conferidas); com o Node mudado, a parte `node` também; espaço depois de 3 atualizações;
 * (b) manifesto adulterado, assinatura de outra chave, chave revogada, parte com sha256 diferente, versão menor,
 *     versão que não abre → recusa com frase e NADA muda;
 * (c) sem endereço / fora do ar = silêncio; desligado = nenhum pedido; principal fora do ar → reserva; 1× por dia;
 * (d) pasta de projetos igual antes e depois; "Voltar" só para a anterior e só se ela ainda confere.
 */
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MANIFEST_FILE, PENDING_FILE, VERSIONS_DIR } from '../launcher/update/config.ts';
import {
  diskUsage,
  readCurrent,
  readInstalled,
  readState,
  writeCurrent,
  writeState,
} from '../launcher/update/layout.ts';
import { verifyManifest } from '../launcher/update/manifest.ts';
import { servedPath } from '../launcher/testing/fake-update-server.ts';
import { channelUrl, treeHash, updateScenario, versionsListing, type UpdateScenario } from './update-support.ts';

// disco de verdade (montar versões, links, sha256): no portão com a máquina disputada o arquivo levou 643 s e o caso
// das 3 atualizações seguidas passou dos 60 s padrão (medido, 18/10)
vi.setConfig({ testTimeout: 180_000 });

let sc: UpdateScenario | null = null;
afterEach(async () => {
  await sc?.cleanup();
  sc = null;
});

const ino = (p: string): bigint => statSync(p, { bigint: true }).ino;
const vdir = (s: UpdateScenario, v: string): string => join(s.pkg, VERSIONS_DIR, v);

/** "Nada muda": o que importa no pacote, para comparar antes × depois de uma recusa. */
function snapshot(s: UpdateScenario) {
  const st = readState(s.layout);
  return {
    current: readCurrent(s.layout),
    versions: versionsListing(s.layout).filter((n) => !n.startsWith('.disponivel')),
    previous: st.previous,
    pending: existsSync(join(s.pkg, VERSIONS_DIR, PENDING_FILE)),
    restarts: s.restarts.length,
  };
}

describe('aviso e Atualizar', () => {
  it('ao abrir: só o manifesto e a assinatura são pedidos; o aviso diz versão, notas e o que baixar; nada instala', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0', notes: ['Publicar com 1 clique'] });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    const s = u.status();
    expect(s.mode).toBe('portable');
    expect(s.available?.version).toBe('0.9.0');
    expect(s.available?.notes).toEqual(['Publicar com 1 clique']);
    expect(s.available?.parts.map((p) => [p.name, p.changed])).toEqual([
      ['app', true],
      ['fonts', false],
      ['node', false],
    ]);
    expect(s.available?.downloadBytes).toBe(sc.releases.get('0.9.0')?.parts.app.bytes);
    expect(s.error).toBeNull();
    // só GET do manifesto + assinatura; nenhum dado além do User-Agent
    expect(sc.server.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      `GET /${MANIFEST_FILE}`,
      `GET /${MANIFEST_FILE}.sig`,
    ]);
    for (const r of sc.server.requests) {
      expect(r.headers['user-agent']).toBe('VNbobo/0.8.0');
      expect(r.headers['authorization']).toBeUndefined();
      expect(r.headers['cookie']).toBeUndefined();
      const own = Object.keys(r.headers).filter(
        (h) =>
          ![
            'host',
            'connection',
            'user-agent',
            'accept',
            'accept-encoding',
            'accept-language',
            'sec-fetch-mode',
            // do `cache: 'no-store'` (pedir sempre o arquivo novo): diretivas de cache, nenhum dado
            'pragma',
            'cache-control',
          ].includes(h),
      );
      expect(own, JSON.stringify(r.headers)).toEqual([]);
    }
    // NUNCA instala sozinho
    expect(readCurrent(sc.layout)).toBe('0.8.0');
    expect(sc.restarts).toEqual([]);
    expect(versionsListing(sc.layout)).toEqual(['.disponivel', '0.8.0']);
  });

  it('só o editor mudou: baixa SÓ a parte app; Node e fontes por link físico; troca o atual.txt e pede o reinício', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    const r9 = await sc.release({ version: '0.9.0' });
    const projects = join(sc.work, 'Documentos', 'VNbobo');
    mkdirSync(join(projects, 'meu-jogo'), { recursive: true });
    writeFileSync(join(projects, 'meu-jogo', 'project.json'), '{"format":"novelo/1","id":"meu-jogo"}\n');
    const before = treeHash(projects);
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    const served0 = sc.server.bytesServed();
    expect(u.apply()).toEqual({ started: true });
    await u.idle();
    expect(u.status().error).toBeNull();
    const downloaded = sc.server.bytesServed() - served0;
    expect(downloaded).toBe(r9.parts.app.bytes);
    expect(sc.server.requests.filter((r) => r.path.startsWith('/0.9.0/')).map((r) => r.path)).toEqual([
      `/0.9.0/${r9.parts.app.file}`,
    ]);
    // links físicos das partes iguais
    expect(ino(join(vdir(sc, '0.9.0'), 'node', 'node.exe'))).toBe(ino(join(vdir(sc, '0.8.0'), 'node', 'node.exe')));
    const font = join('app', 'node_modules', '@fontsource', 'fonte-0', 'files', 'f-0-latin-400-normal.woff2');
    expect(ino(join(vdir(sc, '0.9.0'), font))).toBe(ino(join(vdir(sc, '0.8.0'), font)));
    expect(readFileSync(join(vdir(sc, '0.9.0'), 'app', 'web', 'index.html'), 'utf8')).toContain('editor-0.9.0');
    // troca: atual.txt, pendente.txt (a de onde veio), anterior no estado, reinício pedido
    expect(readCurrent(sc.layout)).toBe('0.9.0');
    expect(readFileSync(join(sc.pkg, VERSIONS_DIR, PENDING_FILE), 'utf8').trim()).toBe('0.8.0');
    expect(readState(sc.layout).previous).toBe('0.8.0');
    expect(sc.restarts).toEqual([{ from: '0.8.0', to: '0.9.0' }]);
    expect(u.status().restarting).toEqual({ to: '0.9.0' });
    // o registro da versão nova confere (assinatura + arquivos)
    const rec = readInstalled(vdir(sc, '0.9.0'));
    expect(rec?.version).toBe('0.9.0');
    const v = verifyManifest(
      new Uint8Array(Buffer.from(rec?.manifest ?? '', 'base64')),
      rec?.signature ?? '',
      sc.keys.trusted,
      new Set(),
      { allowLoopback: true },
    );
    expect(v.manifest.version).toBe('0.9.0');
    expect(Object.keys(rec?.files ?? {}).length).toBe(
      r9.parts.app.entries + r9.parts.fonts.entries + r9.parts.node.entries,
    );
    // a versão nova abre: confirma, e a anterior fica (para Voltar)
    const u9 = sc.updater('0.9.0');
    await u9.confirmStarted();
    expect(existsSync(join(sc.pkg, VERSIONS_DIR, PENDING_FILE))).toBe(false);
    expect(versionsListing(sc.layout)).toEqual(['0.8.0', '0.9.0']);
    expect(u9.status().previous).toBe('0.8.0');
    expect(treeHash(projects)).toEqual(before);
  });

  it('Node mudou: baixa node + app; fontes por link', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    const r = await sc.release({ version: '0.9.0', nodeSeed: 'node-novo' });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(
      u
        .status()
        .available?.parts.filter((p) => p.changed)
        .map((p) => p.name),
    ).toEqual(['app', 'node']);
    const before = sc.server.bytesServed();
    u.apply();
    await u.idle();
    expect(u.status().error).toBeNull();
    expect(sc.server.bytesServed() - before).toBe(r.parts.app.bytes + r.parts.node.bytes);
    expect(ino(join(vdir(sc, '0.9.0'), 'node', 'node.exe'))).not.toBe(ino(join(vdir(sc, '0.8.0'), 'node', 'node.exe')));
    const font = join('app', 'node_modules', 'sharp', 'package.json');
    expect(ino(join(vdir(sc, '0.9.0'), font))).toBe(ino(join(vdir(sc, '0.8.0'), font)));
  });

  it('conferência antecipada (só leitura) das partes que não mudam; arquivo mexido no disco depois → a parte é BAIXADA', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    const r9 = await sc.release({ version: '0.9.0' });
    const logs: string[] = [];
    const u = sc.updater('0.8.0', { precheckDelayMs: 0, log: (m) => logs.push(m) });
    const before = treeHash(vdir(sc, '0.8.0'));
    u.start();
    await u.idle();
    await new Promise((ok) => setTimeout(ok, 50)); // o temporizador da conferência antecipada
    await u.idle();
    const fontsAndNode = r9.parts.fonts.entries + r9.parts.node.entries;
    expect(logs.some((l) => l.startsWith(`conferência antecipada: ${fontsAndNode} de ${fontsAndNode} arquivos`))).toBe(
      true,
    );
    // só leu: a versão instalada é a mesma, nada foi pedido além do manifesto, nada instalado
    expect(treeHash(vdir(sc, '0.8.0'))).toEqual(before);
    expect(versionsListing(sc.layout)).toEqual(['.disponivel', '0.8.0']);
    expect(sc.restarts).toEqual([]);
    // uma "fonte" da versão atual estragou no disco depois da conferência (a data muda): o Atualizar percebe, não
    // linka a parte estragada e baixa a parte das fontes inteira
    const font = join('app', 'node_modules', '@fontsource', 'fonte-0', 'files', 'f-0-latin-400-normal.woff2');
    writeFileSync(join(vdir(sc, '0.8.0'), font), 'estragado');
    const served0 = sc.server.bytesServed();
    expect(u.apply()).toEqual({ started: true });
    await u.idle();
    expect(u.status().error).toBeNull();
    expect(sc.server.bytesServed() - served0).toBe(r9.parts.app.bytes + r9.parts.fonts.bytes);
    expect(readFileSync(join(vdir(sc, '0.9.0'), font))).not.toEqual(Buffer.from('estragado'));
    expect(ino(join(vdir(sc, '0.9.0'), font))).not.toBe(ino(join(vdir(sc, '0.8.0'), font)));
    // o Node (conferido antes, igual) veio por link
    expect(ino(join(vdir(sc, '0.9.0'), 'node', 'node.exe'))).toBe(ino(join(vdir(sc, '0.8.0'), 'node', 'node.exe')));
    expect(logs.some((l) => /a parte fonts da versão atual não conferiu no disco/.test(l))).toBe(true);
    expect(logs.some((l) => /versão 0\.9\.0 montada em \d+ ms: .*fonts baixada/.test(l))).toBe(true);
  });

  it('3 atualizações seguidas: fica a atual + a anterior; espaço ≤ pacote + 2 × app (links físicos, medido)', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    const pkgBytes = diskUsage(sc.pkg).uniqueBytes;
    // o que cada versão tem de SEU: a parte app + o registro dela (`instalada.json`, os sha256 dos arquivos — no
    // pacote sintético o registro pesa mais que o "editor"; no de verdade, ~60 KB contra ~5 MB do app)
    const appBytes =
      (sc.releases.get('0.8.0')?.parts.app.unpackedBytes ?? 0) +
      statSync(join(vdir(sc, '0.8.0'), 'instalada.json')).size;
    let current = '0.8.0';
    for (const next of ['0.9.0', '0.10.0', '0.11.0']) {
      await sc.release({ version: next });
      const u = sc.updater(current);
      // (a conferência automática já rodou hoje — 1× por dia —: a pessoa pede "Procurar agora")
      expect((await u.checkNow()).available?.version).toBe(next);
      expect(u.apply()).toEqual({ started: true });
      await u.idle();
      expect(u.status().error).toBeNull();
      current = next;
      await sc.updater(current).confirmStarted();
    }
    expect(readCurrent(sc.layout)).toBe('0.11.0');
    expect(versionsListing(sc.layout).filter((n) => !n.startsWith('.'))).toEqual(['0.10.0', '0.11.0']);
    const use = diskUsage(sc.pkg);
    // pacote (com 1 app) + 1 app a mais = pacote + 1 × app; o critério é ≤ pacote + 2 × app
    expect(use.uniqueBytes).toBeLessThanOrEqual(pkgBytes + 2 * appBytes);
    expect(use.bytes).toBeGreaterThan(use.uniqueBytes); // os links contam uma vez
  });
});

describe('recusas: frase clara e NADA muda', () => {
  async function refusedAt(
    setup: (s: UpdateScenario) => Promise<void> | void,
    when: 'check' | 'apply',
    code: string,
  ): Promise<void> {
    sc = await updateScenario({ version: '0.8.0' });
    await setup(sc);
    const u = sc.updater('0.8.0');
    const before = snapshot(sc);
    if (when === 'check') {
      u.start();
      await u.idle();
      expect(u.status().available, 'automática: sem aviso').toBeNull();
      expect(u.status().error, 'automática: silêncio').toBeNull();
      const s = await u.checkNow();
      expect(s.error?.code).toBe(code);
      expect(s.error?.message).toMatch(/Nada foi mudado no VNbobo\./);
    } else {
      u.start();
      await u.idle();
      expect(u.apply()).toEqual({ started: true });
      await u.idle();
      expect(u.status().error?.code).toBe(code);
      expect(u.status().error?.message).toMatch(/Nada foi mudado no VNbobo\./);
      expect(u.status().restarting).toBeNull();
      expect(u.status().job).toBeNull();
    }
    expect(snapshot(sc)).toEqual({ ...before, versions: before.versions });
    expect(versionsListing(sc.layout).some((n) => n.startsWith('.montando-'))).toBe(false);
  }

  it('manifesto adulterado no caminho → bad-signature', () =>
    refusedAt(
      async (s) => {
        await s.release({ version: '0.9.0' });
        s.server.tamper(`/${MANIFEST_FILE}`, (b) =>
          new TextEncoder().encode(new TextDecoder().decode(b).replace('Novidades', 'Novidadez')),
        );
      },
      'check',
      'bad-signature',
    ));

  it('assinatura de outra chave com o mesmo id → bad-signature', () =>
    refusedAt(
      async (s) => void (await s.release({ version: '0.9.0', signer: (k) => k.impostor })),
      'check',
      'bad-signature',
    ));

  it('chave que o pacote não conhece → unknown-key', () =>
    refusedAt(
      async (s) => void (await s.release({ version: '0.9.0', signer: (k) => k.outsider })),
      'check',
      'unknown-key',
    ));

  it('parte com sha256 diferente → bad-part (nada montado)', () =>
    refusedAt(
      async (s) => {
        const r = await s.release({ version: '0.9.0' });
        s.server.tamper(servedPath('0.9.0', r.parts.app.file), (b) => {
          const c = new Uint8Array(b);
          c[c.length - 30] = (c[c.length - 30] ?? 0) ^ 0xff;
          return c;
        });
      },
      'apply',
      'bad-part',
    ));

  it('a versão nova não abre na conferência → smoke-failed', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0' });
    const u = sc.updater('0.8.0', { smoke: async () => false });
    const before = snapshot(sc);
    u.start();
    await u.idle();
    u.apply();
    await u.idle();
    expect(u.status().error?.code).toBe('smoke-failed');
    expect(snapshot(sc)).toEqual(before);
    expect(versionsListing(sc.layout)).not.toContain('0.9.0');
  });

  it('versão MENOR ou igual: nada é oferecido (nem com Procurar agora)', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.7.0' });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(u.status().available).toBeNull();
    const s = await u.checkNow();
    expect(s.available).toBeNull();
    expect(s.error).toBeNull();
    expect(u.apply()).toMatchObject({ started: false, error: { code: 'nothing' } });
  });

  it('versão nova que exige o zip novo (minFrom) → aviso sem "Atualizar"', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0', minFrom: '0.8.5' });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(u.status().available?.needsFullPackage).toBe(true);
    expect(u.apply()).toMatchObject({ started: false, error: { code: 'needs-full-package' } });
    expect(readCurrent(sc.layout)).toBe('0.8.0');
  });

  it('chave REVOGADA por um manifesto da reserva: depois disso, o que a ativa assinar é recusado', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    // a reserva desativa a k1 sem versão nova (troca de chave sem zip novo)
    await sc.release({ version: '0.8.0', signer: (k) => k.reserve, revoke: ['k1'] });
    const u = sc.updater('0.8.0');
    await u.checkNow();
    expect(readState(sc.layout).revoked).toEqual(['k1']);
    expect(u.status().available).toBeNull();
    // a k1 (vazada) assina uma "versão nova"
    await sc.release({ version: '0.9.0' });
    const before = snapshot(sc);
    const s = await u.checkNow();
    expect(s.error?.code).toBe('revoked-key');
    expect(s.available).toBeNull();
    expect(snapshot(sc)).toEqual(before);
    // a reserva continua valendo
    await sc.release({ version: '0.9.1', signer: (k) => k.reserve });
    expect((await u.checkNow()).available?.version).toBe('0.9.1');
  });

  it('a ativa não consegue revogar a reserva (bad-revoke); nada é guardado', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0', revoke: ['k2'] });
    const u = sc.updater('0.8.0');
    expect((await u.checkNow()).error?.code).toBe('bad-revoke');
    expect(readState(sc.layout).revoked).toEqual([]);
  });

  it.skipIf(process.platform !== 'win32')(
    'falha AO TROCAR (atual.txt somente leitura): desfaz pendente.txt, estado e a versão montada; dá para tentar de novo',
    async () => {
      sc = await updateScenario({ version: '0.8.0' });
      await sc.release({ version: '0.9.0' });
      // um "anterior" de antes (o que a troca grava por cima) tem que voltar a valer
      writeState(sc.layout, { ...readState(sc.layout), previous: '0.7.0' });
      const u = sc.updater('0.8.0');
      u.start();
      await u.idle();
      const before = snapshot(sc);
      const stateBefore = readFileSync(join(sc.pkg, 'atualizacao.json'), 'utf8');
      // o antivírus/um "somente leitura" trava o atual.txt: o Windows não deixa trocar o arquivo
      chmodSync(join(sc.pkg, 'atual.txt'), 0o444);
      try {
        expect(u.apply()).toEqual({ started: true });
        await u.idle();
      } finally {
        chmodSync(join(sc.pkg, 'atual.txt'), 0o666);
      }
      const s = u.status();
      expect(s.error?.code).toBe('disk');
      expect(s.error?.message).toMatch(/Nada foi mudado no VNbobo\./);
      expect(s.restarting).toBeNull();
      expect(snapshot(sc)).toEqual(before);
      expect(readFileSync(join(sc.pkg, 'atualizacao.json'), 'utf8')).toBe(stateBefore);
      expect(readState(sc.layout)).toMatchObject({ previous: '0.7.0', switching: null });
      expect(versionsListing(sc.layout).some((n) => n.startsWith('.montando-'))).toBe(false);
      // o aviso continua: tentar de novo (agora sem a trava) funciona
      expect(s.available?.version).toBe('0.9.0');
      expect(u.apply()).toEqual({ started: true });
      await u.idle();
      expect(u.status().error).toBeNull();
      expect(readCurrent(sc.layout)).toBe('0.9.0');
      expect(readState(sc.layout).previous).toBe('0.8.0');
      expect(sc.restarts).toEqual([{ from: '0.8.0', to: '0.9.0' }]);
    },
  );

  it('atual.txt diferente da versão em execução → recusa antes de mexer', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0' });
    const u = sc.updater('0.8.0');
    await u.checkNow();
    writeCurrent(sc.layout, '0.7.0');
    expect(u.apply()).toMatchObject({ started: false, error: { code: 'bad-layout' } });
  });
});

describe('silêncio, desligado, reserva, 1× por dia', () => {
  it('sem endereço de atualização: nenhum pedido, nenhum erro', async () => {
    sc = await updateScenario({ version: '0.8.0', manifestUrls: () => [] });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(u.status()).toMatchObject({ configured: false, available: null, error: null });
    expect(sc.server.requests).toEqual([]);
  });

  it('endereço fora do ar: conferência automática em silêncio (0 erros); a pedido, a frase', async () => {
    sc = await updateScenario({ version: '0.8.0', manifestUrls: ({ dead }) => [`${dead}${MANIFEST_FILE}`] });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(u.status()).toMatchObject({ available: null, error: null });
    expect(readState(sc.layout).lastCheckAt).toBeNull(); // sem rede: tenta de novo na próxima abertura
    expect((await u.checkNow()).error?.code).toBe('network');
  });

  it('desligado nas Opções: NENHUM pedido ao abrir', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0' });
    sc.updater('0.8.0').setEnabled(false);
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(sc.server.requests).toEqual([]);
    expect(u.status()).toMatchObject({ enabled: false, available: null });
    // "Procurar agora" é pedido da pessoa: vale mesmo desligado
    expect((await u.checkNow()).available?.version).toBe('0.9.0');
  });

  it('principal fora do ar → manifesto pela reserva; espelho principal fora do ar → parte pela reserva', async () => {
    sc = await updateScenario({
      version: '0.8.0',
      manifestUrls: ({ dead, server }) => [`${dead}${MANIFEST_FILE}`, channelUrl(server)],
    });
    await sc.release({
      version: '0.9.0',
      mirrors: ({ dead, server }, v) => [`${dead}${v}/`, `${server.url}r/${v}/`],
    });
    const u = sc.updater('0.8.0');
    u.start();
    await u.idle();
    expect(u.status().available?.version).toBe('0.9.0');
    u.apply();
    await u.idle();
    expect(u.status().error).toBeNull();
    expect(readCurrent(sc.layout)).toBe('0.9.0');
    // a parte veio pelo redirecionamento da reserva (como o download das Releases)
    expect(sc.server.requests.some((r) => r.status === 302 && r.path.startsWith('/r/0.9.0/'))).toBe(true);
  });

  it('principal respondendo erro (500) → reserva', async () => {
    sc = await updateScenario({
      version: '0.8.0',
      manifestUrls: ({ server }) => [`${server.url}quebrado/${MANIFEST_FILE}`, channelUrl(server)],
    });
    sc.server.fail(`/quebrado/${MANIFEST_FILE}`, 500);
    await sc.release({ version: '0.9.0' });
    const u = sc.updater('0.8.0');
    expect((await u.checkNow()).available?.version).toBe('0.9.0');
  });

  it('no máximo 1× por dia (o aviso guardado volta sem rede)', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0' });
    let t = Date.parse('2026-11-02T10:00:00Z');
    const now = (): number => t;
    const gets = (): number => sc?.server.requests.filter((r) => r.path === `/${MANIFEST_FILE}`).length ?? 0;
    const open = async () => {
      const u = sc?.updater('0.8.0', { now });
      u?.start();
      await u?.idle();
      return u;
    };
    await open();
    expect(gets()).toBe(1);
    t += 6 * 3600_000;
    const again = await open();
    expect(gets()).toBe(1);
    expect(again?.status().available?.version).toBe('0.9.0'); // aviso guardado, conferido de novo
    t += 19 * 3600_000;
    await open();
    expect(gets()).toBe(2);
  });
});

describe('Voltar à versão anterior', () => {
  async function updated(): Promise<UpdateScenario> {
    const s = await updateScenario({ version: '0.8.0' });
    await s.release({ version: '0.9.0' });
    const u = s.updater('0.8.0');
    await u.checkNow();
    u.apply();
    await u.idle();
    await s.updater('0.9.0').confirmStarted();
    return s;
  }

  it('volta SÓ para a anterior, conferida; os projetos não mudam', async () => {
    sc = await updated();
    const projects = join(sc.work, 'Documentos', 'VNbobo');
    mkdirSync(projects, { recursive: true });
    writeFileSync(join(projects, 'x.json'), '{}');
    const before = treeHash(projects);
    const u = sc.updater('0.9.0');
    expect(u.status().previous).toBe('0.8.0');
    expect(u.rollback()).toEqual({ started: true });
    await u.idle();
    expect(u.status().error).toBeNull();
    expect(readCurrent(sc.layout)).toBe('0.8.0');
    expect(readFileSync(join(sc.pkg, VERSIONS_DIR, PENDING_FILE), 'utf8').trim()).toBe('0.9.0');
    expect(sc.restarts.at(-1)).toEqual({ from: '0.9.0', to: '0.8.0' });
    expect(readState(sc.layout).previous).toBeNull();
    const u8 = sc.updater('0.8.0');
    await u8.confirmStarted();
    expect(u8.status().previous).toBeNull(); // não há "voltar" de novo
    expect(versionsListing(sc.layout).filter((n) => !n.startsWith('.'))).toEqual(['0.8.0']);
    expect(treeHash(projects)).toEqual(before);
  });

  it('anterior alterada no disco → recusa (no-previous) e nada muda', async () => {
    sc = await updated();
    writeFileSync(join(vdir(sc, '0.8.0'), 'app', 'web', 'index.html'), 'alterado');
    const u = sc.updater('0.9.0');
    const before = snapshot(sc);
    u.rollback();
    await u.idle();
    expect(u.status().error?.code).toBe('no-previous');
    expect(u.status().error?.message).toMatch(/alterados ou apagados/);
    expect(snapshot(sc)).toEqual(before);
  });

  it('anterior assinada por uma chave revogada depois → recusa', async () => {
    sc = await updated();
    await sc.release({ version: '0.9.0', signer: (k) => k.reserve, revoke: ['k1'] });
    const u = sc.updater('0.9.0');
    await u.checkNow();
    expect(readState(sc.layout).revoked).toContain('k1');
    u.rollback();
    await u.idle();
    expect(u.status().error?.code).toBe('no-previous');
    expect(u.status().error?.message).toMatch(/assinatura da versão anterior não confere/);
    expect(readCurrent(sc.layout)).toBe('0.9.0');
  });

  it('sem anterior: recusa na hora', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    expect(sc.updater('0.8.0').rollback()).toMatchObject({ started: false, error: { code: 'no-previous' } });
  });
});
