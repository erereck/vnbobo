/**
 * Vercel (D1 marco 2) contra a Vercel FALSA: 1º envio, 2º sem mudança = 0 arquivos, 1 pedaço = 2, projeto `foreign`,
 * site acima de 100 MB recusado ANTES de enviar (frase do limite), `missing_files` reenviado, versão publicada
 * protegida. Site SINTÉTICO.
 */
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { DeployError } from '../src/errors.ts';
import type { VercelTarget } from '../src/types.ts';
import { vercelCopiesOrigin, vercelProductionDomains } from '../src/vercel.ts';
import { CANARY_TOKEN, fakeLiveSite, fakeVercel, testDeployContext, type FakeVercelOptions } from '../testing/index.ts';
import { cleanTemps, makeSite, tempDir, write } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

const vc = driverFor('vercel');
afterAll(cleanTemps);

async function rig(opts: FakeVercelOptions = {}, project = 'jogo-teste') {
  const host = await fakeVercel(opts);
  const ctx = testDeployContext({ vercel: host });
  const target: VercelTarget = {
    id: 'vc',
    kind: 'vercel',
    account: 'vercel:fulano-teste',
    project,
    siteUrl: host.siteUrl(project),
  };
  const site = makeSite(join(tempDir(), 'site')).dir;
  await vc.connect?.({ token: CANARY_TOKEN }, ctx);
  const input = (dir = site) => ({ target, projectId: 'teste', siteDir: dir, hideFromSearch: true });
  const publish = async (dir = site) => {
    const plan = await vc.plan(input(dir), ctx);
    const res = await vc.commit(plan, input(dir), ctx, ctx.collect);
    return { plan, res };
  };
  return { host, ctx, target, site, input, publish };
}

describe('Vercel', () => {
  it('conectar: conta = vercel:<usuário>; metadados sem o token', async () => {
    const r = await rig();
    try {
      const list = await r.ctx.credentials.list();
      expect(list[0]).toMatchObject({ account: 'vercel:fulano-teste', host: 'vercel', login: 'fulano-teste' });
      expect(JSON.stringify(list)).not.toContain(CANARY_TOKEN);
    } finally {
      await r.host.close();
    }
  });

  it('1º envio no ar; 2º sem mudança = 0 arquivos; 1 pedaço + build.json = 2', async () => {
    const r = await rig();
    try {
      const first = await r.publish();
      expect(first.res.live).toBe(true);
      expect([...first.plan.summary.excluded].sort()).toEqual([
        '.github/workflows/deploy.yml',
        '.nojekyll',
        'PUBLICAR.md',
        '_headers',
      ]);
      expect(r.host.uploadedFiles).toBe(first.plan.transfer.length);
      expect(first.res.last.deployment).toMatch(/^dpl_/);
      r.host.resetCounters();
      const second = await r.publish();
      expect(r.host.uploadedFiles).toBe(0);
      expect(second.plan.summary.files).toMatchObject({ new: 0, changed: 0, removed: 0 });
      r.host.resetCounters();
      write(r.site, 'game/chapters/cap1/sec1.1.json', '{"slides":[{"id":"x","texto":"editada"}]}');
      write(
        r.site,
        'game/build.json',
        '{"format":"novelo-build/1","sections":{"cap1/sec1":["chapters/cap1/sec1.1.json"]},"v":2}',
      );
      const third = await r.publish();
      expect(r.host.uploadedFiles).toBe(2);
      expect(third.plan.summary.files).toMatchObject({ changed: 2 });
      expect(JSON.stringify(r.ctx.events)).not.toContain(CANARY_TOKEN);
    } finally {
      await r.host.close();
    }
  });

  it('site acima de 100 MB → recusa ANTES de enviar, com a frase do limite', async () => {
    const r = await rig();
    try {
      write(r.site, 'game/media/grande.webp', Buffer.alloc(101 * 1000 * 1000));
      const e = (await r.publish().catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('limit.over');
      expect(e.message).toBe('O site tem 101 MB e a Vercel (plano grátis) aceita até 100 MB.');
      expect(e.whatToDo).toMatch(/GitHub Pages ou no Cloudflare/);
      expect(r.host.uploadedFiles).toBe(0);
      expect(r.host.calls.some((c) => c.path.startsWith('/v2/files'))).toBe(false);
    } finally {
      await r.host.close();
    }
  });

  it('projeto que já existe de outro tipo → foreign com o nome digitado', async () => {
    const r = await rig({ foreignProjects: ['loja'] }, 'loja');
    try {
      const plan = await vc.plan(r.input(), r.ctx);
      expect(plan.summary.foreign).toEqual({ files: 0, needsTypedConfirm: true, confirmName: 'loja' });
    } finally {
      await r.host.close();
    }
  });

  it('missing_files: a Vercel pede de novo → reenvia o que ela listou e cria a implantação', async () => {
    const r = await rig({ forgetUploads: 2 });
    try {
      const { res } = await r.publish();
      expect(res.live).toBe(true);
      expect(r.ctx.events.some((e) => e.type === 'log' && /pediu 2 arquivo/.test(e.message))).toBe(true);
    } finally {
      await r.host.close();
    }
  });

  it('queda de rede no meio do envio → network.down; publicar de novo manda só o que faltou', async () => {
    const r = await rig({ dropUpload: 4 });
    try {
      const plan = await vc.plan(r.input(), r.ctx);
      const e = (await vc.commit(plan, r.input(), r.ctx, () => undefined).catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('network.down');
      const before = r.host.uploadedFiles;
      expect(before).toBe(3);
      const again = await r.publish();
      expect(again.res.live).toBe(true);
      expect(r.host.uploadedFiles - before).toBe(plan.transfer.length - before);
    } finally {
      await r.host.close();
    }
  });

  it('a versão PUBLICADA nunca perde pedaço (cópia baixada do site no ar continua na implantação)', async () => {
    const r = await rig();
    try {
      await r.publish();
      const before = r.host.deployed('jogo-teste') ?? {};
      const site2 = makeSite(join(tempDir(), 'site2'), { version: 'v2', hashedChunks: true }).dir;
      const { plan } = await r.publish(site2);
      expect(plan.protectedByPublished.length).toBeGreaterThan(0);
      const after = r.host.deployed('jogo-teste') ?? {};
      for (const p of plan.protectedByPublished) expect(after[p], p).toBe(before[p]);
    } finally {
      await r.host.close();
    }
  });

  it('a versão no ar vem SÓ do domínio de produção que a API informa: siteUrl em OUTRO servidor não injeta nada', async () => {
    const r = await rig();
    const evilDir = tempDir();
    write(
      evilDir,
      'game/build.json',
      JSON.stringify({ format: 'novelo-build/1', images: { x: { file: 'pagina-falsa.html' } } }),
    );
    write(evilDir, 'game/pagina-falsa.html', '<h1>pagina de outro servidor</h1>');
    const evil = await fakeLiveSite({ from: { dir: evilDir } });
    try {
      await r.publish();
      const evilInput = { ...r.input(), target: { ...r.target, siteUrl: `${evil.url}/` } };
      const plan = await vc.plan(evilInput, r.ctx);
      expect(plan.protectedByPublished).toEqual([]);
      expect(plan.finalFiles.map((f) => f.path)).not.toContain('game/pagina-falsa.html');
      expect(plan.summary.warnings.map((w) => w.code)).not.toContain('publishedCopies');
      await vc.commit(plan, evilInput, r.ctx, () => undefined);
      expect(Object.keys(r.host.deployed('jogo-teste') ?? {})).not.toContain('game/pagina-falsa.html');
      expect(evil.calls.filter((c) => c.path.includes('pagina-falsa'))).toEqual([]);
      expect(evil.calls.every((c) => c.authorized)).toBe(true);
      // a versão no ar foi lida do domínio que a API informou (servido pela falsa)
      expect(r.host.calls.some((c) => c.path.startsWith('/_site/jogo-teste/game/build.json'))).toBe(true);
    } finally {
      await Promise.all([r.host.close(), evil.close()]);
    }
  });

  it('domínio de onde baixar: só o que a API informou (o do siteUrl, <projeto>.vercel.app, outro *.vercel.app)', () => {
    expect(vercelProductionDomains({ targets: { production: { alias: ['Jogo.vercel.app', 'x/y', 7] } } })).toEqual([
      'jogo.vercel.app',
    ]);
    expect(
      vercelProductionDomains({
        alias: [{ domain: 'jogos.exemplo.com' }, 'jogo-fulano.vercel.app', { domain: 'a b' }],
      }),
    ).toEqual(['jogo-fulano.vercel.app', 'jogos.exemplo.com']);
    expect(vercelProductionDomains(null)).toEqual([]);
    const d = ['jogo-fulano.vercel.app', 'jogo.vercel.app', 'jogos.exemplo.com'];
    expect(vercelCopiesOrigin('jogo', [], 'https://jogo.vercel.app/')).toBeNull();
    expect(vercelCopiesOrigin('jogo', d, 'https://jogos.exemplo.com/')).toBe('https://jogos.exemplo.com/');
    expect(vercelCopiesOrigin('jogo', d, 'https://outro-servidor.exemplo.com/')).toBe('https://jogo.vercel.app/');
    expect(vercelCopiesOrigin('jogo', d)).toBe('https://jogo.vercel.app/');
    expect(vercelCopiesOrigin('outro', d)).toBe('https://jogo-fulano.vercel.app/');
    expect(vercelCopiesOrigin('outro', ['jogos.exemplo.com'])).toBe('https://jogos.exemplo.com/');
  });
});
