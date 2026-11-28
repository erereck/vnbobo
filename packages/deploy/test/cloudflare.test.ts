/**
 * Cloudflare — Workers com estáticos (D1 marco 2) contra a Cloudflare FALSA: 1º envio, 2º sem mudança = 0 arquivos,
 * 1 pedaço mudado = 2 arquivos (+ retained.json), Worker mínimo de reserva, script `foreign`, subdomínio ausente,
 * arquivo grande demais recusado antes, queda de rede (refazer envia só o que falta), versão publicada protegida, e
 * os `jwt` da sessão nunca saem em evento/log/erro. Site SINTÉTICO.
 */
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { DeployError } from '../src/errors.ts';
import type { CloudflareWorkersTarget, DeployEvent } from '../src/types.ts';
import {
  CANARY_TOKEN,
  fakeCloudflare,
  type FakeCloudflare,
  type FakeCloudflareOptions,
  fakeLiveSite,
  testDeployContext,
  type TestDeployContext,
} from '../testing/index.ts';
import { cleanTemps, makeSite, tempDir, write } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

const cf = driverFor('cloudflare-workers');
afterAll(cleanTemps);

interface Rig {
  host: FakeCloudflare;
  ctx: TestDeployContext;
  target: CloudflareWorkersTarget;
  site: string;
}

async function rig(opts: FakeCloudflareOptions = {}, script = 'jogo-teste'): Promise<Rig> {
  const host = await fakeCloudflare(opts);
  const ctx = testDeployContext({ cloudflare: host });
  const target: CloudflareWorkersTarget = {
    id: 'cf',
    kind: 'cloudflare-workers',
    account: `cloudflare:${host.accountId}`,
    script,
    siteUrl: host.siteUrl(script),
  };
  return { host, ctx, target, site: makeSite(join(tempDir(), 'site')).dir };
}

const input = (r: Rig) => ({ target: r.target, projectId: 'teste', siteDir: r.site, hideFromSearch: true });

async function publish(r: Rig) {
  const plan = await cf.plan(input(r), r.ctx);
  const res = await cf.commit(plan, input(r), r.ctx, r.ctx.collect);
  return { plan, res };
}

function noJwt(r: Rig, extra: string[] = []): void {
  const text = JSON.stringify(r.ctx.events) + r.ctx.logs.join('\n') + extra.join('\n');
  for (const jwt of r.host.issuedJwts) expect(text.includes(jwt), 'jwt vazou').toBe(false);
  expect(text.includes(CANARY_TOKEN)).toBe(false);
}

describe('Cloudflare — envio', () => {
  let r: Rig;
  beforeEach(async () => {
    r = await rig();
    await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
  });
  afterEach(() => r.host.close());

  it('conectar: conta única escolhida, metadados sem o token', async () => {
    const list = await r.ctx.credentials.list();
    expect(list[0]).toMatchObject({
      account: `cloudflare:${r.host.accountId}`,
      host: 'cloudflare',
      accountId: r.host.accountId,
      scopesOk: true,
    });
    expect(JSON.stringify(list)).not.toContain(CANARY_TOKEN);
  });

  it('1º envio: tudo; no ar; sem código de Worker; etiqueta novelo (a de antes do rename); excluídos do kit', async () => {
    const { plan, res } = await publish(r);
    expect(res.live).toBe(true);
    expect([...plan.summary.excluded].sort()).toEqual([
      '.github/workflows/deploy.yml',
      '.nojekyll',
      'PUBLICAR.md',
      'vercel.json',
    ]);
    expect(r.host.uploadedFiles).toBe(plan.transfer.length);
    expect(r.host.scriptsWithCode).toEqual([]);
    expect(Object.keys(r.host.deployed('jogo-teste') ?? {}).length).toBe(plan.finalFiles.length);
    expect(plan.summary.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['accountWideToken', 'rights']));
    // W15 (cosmético do B1): "O token da Cloudflare…" (antes saía "O token d Cloudflare…")
    expect(plan.summary.warnings.find((w) => w.code === 'accountWideToken')?.message).toMatch(
      /^O token da Cloudflare vale para a sua conta inteira/,
    );
    noJwt(r);
  });

  it('2º envio SEM mudança = 0 arquivos; 1 pedaço + build.json = 2; + retained.json = 3', async () => {
    await publish(r);
    r.host.resetCounters();
    const again = await publish(r);
    expect(r.host.uploadedFiles).toBe(0);
    expect(again.plan.summary.bytesOnWire).toBe(0);
    r.host.resetCounters();
    write(r.site, 'game/chapters/cap1/sec0.0.json', '{"slides":[{"id":"slide:s0c0","texto":"editada"}]}');
    write(
      r.site,
      'game/build.json',
      '{"format":"novelo-build/1","sections":{"cap1/sec0":["chapters/cap1/sec0.0.json"]},"versao":"2"}',
    );
    const two = await publish(r);
    expect(r.host.uploadedFiles).toBe(2);
    expect(two.plan.transfer.map((f) => f.path).sort()).toEqual(['game/build.json', 'game/chapters/cap1/sec0.0.json']);
    r.host.resetCounters();
    write(r.site, 'game/chapters/cap1/sec0.0.json', '{"slides":[{"id":"slide:s0c0","texto":"editada de novo"}]}');
    write(
      r.site,
      'game/build.json',
      '{"format":"novelo-build/1","sections":{"cap1/sec0":["chapters/cap1/sec0.0.json"]},"versao":"3"}',
    );
    write(r.site, 'game/retained.json', '{"files":[]}');
    await publish(r);
    expect(r.host.uploadedFiles).toBe(3);
    noJwt(r);
  });

  it('a versão PUBLICADA nunca perde pedaço: citado pelo build.json no ar e ausente aqui → continua no manifesto', async () => {
    await publish(r);
    const before = r.host.deployed('jogo-teste') ?? {};
    // reconstrução local troca o nome do pedaço e o build.json (sem retenção)
    const site2 = makeSite(join(tempDir(), 'site2'), { version: 'v2', hashedChunks: true }).dir;
    const plan = await cf.plan({ ...input(r), siteDir: site2 }, r.ctx);
    expect(plan.protectedByPublished.length).toBeGreaterThan(0);
    // o resumo diz quantos arquivos serão copiados e DE ONDE (o workers.dev que a API informou)
    const copies = plan.summary.warnings.find((w) => w.code === 'publishedCopies');
    expect(copies?.message).toContain(`${plan.protectedByPublished.length} arquivo(s)`);
    expect(copies?.message).toContain(`https://jogo-teste.${r.host.subdomain}.workers.dev/`);
    await cf.commit(plan, { ...input(r), siteDir: site2 }, r.ctx, () => undefined);
    const after = r.host.deployed('jogo-teste') ?? {};
    for (const p of plan.protectedByPublished) expect(after[p], p).toBe(before[p]);
  });

  it('a versão no ar vem SÓ do workers.dev que a API informa: siteUrl do publish.json em OUTRO servidor não injeta nada', async () => {
    await publish(r);
    // outro servidor (local) servindo um build.json que cita uma página dele
    const evilDir = tempDir();
    write(
      evilDir,
      'game/build.json',
      JSON.stringify({ format: 'novelo-build/1', images: { x: { file: 'pagina-falsa.html' } } }),
    );
    write(evilDir, 'game/pagina-falsa.html', '<h1>pagina de outro servidor</h1>');
    const evil = await fakeLiveSite({ from: { dir: evilDir } });
    try {
      const evilInput = { ...input(r), target: { ...r.target, siteUrl: `${evil.url}/` } };
      const plan = await cf.plan(evilInput, r.ctx);
      expect(plan.protectedByPublished).toEqual([]);
      expect(plan.finalFiles.map((f) => f.path)).not.toContain('game/pagina-falsa.html');
      expect(plan.summary.files).toMatchObject({ new: 0, changed: 0, removed: 0 });
      await cf.commit(plan, evilInput, r.ctx, () => undefined);
      expect(Object.keys(r.host.deployed('jogo-teste') ?? {})).not.toContain('game/pagina-falsa.html');
      // a página do outro servidor nunca foi pedida (só a conferência "no ar" do build.json, sem credencial)
      expect(evil.calls.filter((c) => c.path.includes('pagina-falsa'))).toEqual([]);
      expect(evil.calls.every((c) => c.authorized)).toBe(true);
    } finally {
      await evil.close();
    }
  });
});

describe('Cloudflare — casos', () => {
  it('a API recusa sem código → Worker mínimo de reserva (e avisa no log)', async () => {
    const r = await rig({ requireMainModule: true });
    try {
      await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
      const { res } = await publish(r);
      expect(res.live).toBe(true);
      expect(r.host.scriptsWithCode).toEqual(['jogo-teste']);
      expect(r.ctx.events.some((e: DeployEvent) => e.type === 'log' && /Worker mínimo/.test(e.message))).toBe(true);
    } finally {
      await r.host.close();
    }
  });

  it('script que já existe e não é do VNbobo → foreign com o nome digitado', async () => {
    const r = await rig({ foreignScripts: ['site-da-empresa'] }, 'site-da-empresa');
    try {
      await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
      const plan = await cf.plan(input(r), r.ctx);
      expect(plan.summary.foreign).toEqual({ files: 0, needsTypedConfirm: true, confirmName: 'site-da-empresa' });
    } finally {
      await r.host.close();
    }
  });

  // W19 (rename): o Worker publicado quando o VNbobo se chamava Novelo tem a etiqueta `novelo` — republicar o
  // MESMO jogo não pode pedir o nome digitado; e a etiqueta gravada continua `novelo` (o VNbobo de antes também
  // reconhece o script como dele).
  for (const tags of [['novelo'], ['vnbobo'], ['outra', 'novelo']])
    it(`script com a etiqueta ${tags.join('+')} (de antes do rename) não é foreign; a gravada continua novelo`, async () => {
      const r = await rig({ taggedScripts: { 'jogo-teste': tags } });
      try {
        await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
        const plan = await cf.plan(input(r), r.ctx);
        expect(plan.summary.foreign).toEqual({ files: 0, needsTypedConfirm: false });
        await cf.commit(plan, input(r), r.ctx, r.ctx.collect);
        expect(r.host.scriptTags('jogo-teste')).toEqual(['novelo']);
      } finally {
        await r.host.close();
      }
    });

  it('subdomínio workers.dev ainda não criado → frase com o passo no painel', async () => {
    const r = await rig({ subdomain: null });
    try {
      await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
      const e = (await cf.plan(input(r), r.ctx).catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('cloudflare.noSubdomain');
      expect(e.whatToDo).toMatch(/Workers & Pages/);
    } finally {
      await r.host.close();
    }
  });

  it('arquivo maior que 25 MiB → recusa ANTES de enviar', async () => {
    const r = await rig();
    try {
      await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
      write(r.site, 'game/media/video.mp4', Buffer.alloc(26 * 1024 * 1024));
      const e = (await cf.plan(input(r), r.ctx).catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('limit.over');
      expect(e.message).toMatch(/game\/media\/video\.mp4 tem 27,3 MB e a Cloudflare aceita até 26,2 MB por arquivo/);
      expect(r.host.uploadedFiles).toBe(0);
    } finally {
      await r.host.close();
    }
  });

  it('queda de rede no meio → network.down; refazer o plano envia só o que faltou', async () => {
    const r = await rig({ dropUpload: 2, bucketSize: 5 });
    try {
      await cf.connect?.({ token: CANARY_TOKEN }, r.ctx);
      const plan = await cf.plan(input(r), r.ctx);
      const total = plan.transfer.length;
      const e = (await cf.commit(plan, input(r), r.ctx, r.ctx.collect).catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('network.down');
      const sentFirst = r.host.uploadedFiles;
      expect(sentFirst).toBe(5);
      const again = await publish(r);
      expect(again.res.live).toBe(true);
      expect(r.host.uploadedFiles).toBe(total);
      expect(again.plan.transfer.length).toBe(total - sentFirst);
      noJwt(r, [e.message, e.whatToDo]);
    } finally {
      await r.host.close();
    }
  });
});
