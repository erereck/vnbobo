/**
 * GitHub Pages (D1 marco 1) contra as hospedagens FALSAS: conectar, plano (contagem REST), envio por git HTTP
 * inteligente (git `http-backend` de verdade quando há Git; o receptor em JS sempre), commit SEM pai, Pages, espera,
 * conferência no ar, e os casos de erro (token clássico, conta ausente, remoto alterado, branch protegida, Pages
 * desligado/privado, build com erro, queda de rede). Site SINTÉTICO.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { DeployError } from '../src/errors.ts';
import type { DeployPlan, GitHubPagesTarget } from '../src/types.ts';
import {
  CANARY_TOKEN,
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  hasGit,
  parseCommit,
  testDeployContext,
  type FakeGitHub,
  type FakeGitHubOptions,
  type FakeGitRemote,
  type FakeGitRemoteOptions,
  type FakeHost,
  type TestDeployContext,
} from '../testing/index.ts';
import { cleanTemps, githubTarget, makeSite, tempDir, write } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

const gh = driverFor('github-pages');

interface Rig {
  git: FakeGitRemote;
  api: FakeGitHub;
  live: FakeHost;
  ctx: TestDeployContext;
  target: GitHubPagesTarget;
  site: string;
  close(): Promise<void>;
}

async function rig(
  gitOpts: FakeGitRemoteOptions = {},
  apiOpts: Omit<FakeGitHubOptions, 'git'> = {},
  targetOver: Partial<GitHubPagesTarget> = {},
): Promise<Rig> {
  const git = await fakeGitRemote(gitOpts);
  const api = await fakeGitHub({ ...apiOpts, git });
  const live = await fakeLiveSite({ from: git });
  const ctx = testDeployContext({ github: api, git });
  const target = githubTarget(git.owner, git.repo, `${live.url}/`, targetOver);
  const site = makeSite(join(tempDir(), 'site')).dir;
  return {
    git,
    api,
    live,
    ctx,
    target,
    site,
    async close() {
      await Promise.all([git.close(), api.close(), live.close()]);
    },
  };
}

const input = (r: Rig, over: { publishedBuildJson?: Uint8Array } = {}) => ({
  target: r.target,
  projectId: 'teste',
  siteDir: r.site,
  hideFromSearch: true,
  ...over,
});

async function connect(r: Rig): Promise<void> {
  await gh.connect?.({ token: CANARY_TOKEN, owner: r.git.owner, repo: r.git.repo }, r.ctx);
}

async function publish(
  r: Rig,
  over: { publishedBuildJson?: Uint8Array } = {},
): Promise<{ plan: DeployPlan; live: boolean }> {
  const plan = await gh.plan(input(r, over), r.ctx);
  const res = await gh.commit(plan, input(r, over), r.ctx, r.ctx.collect);
  return { plan, live: res.live };
}

const backends: ('git-http-backend' | 'js')[] = hasGit() ? ['git-http-backend', 'js'] : ['js'];

afterAll(cleanTemps);

describe.each(backends)('GitHub Pages — envio completo (%s)', (backend) => {
  let r: Rig;
  beforeEach(async () => {
    r = await rig({ backend });
  });
  afterEach(async () => r.close());

  it('1º envio: ≤ 6 chamadas REST (com o conectar), 0 na API de blobs, Pages ligado, no ar, commit SEM pai', async () => {
    await connect(r);
    const { plan, live } = await publish(r);
    expect(r.api.restCalls).toBeLessThanOrEqual(6);
    expect(r.api.blobCreates).toBe(0);
    expect(r.api.pagesPolls).toBeLessThanOrEqual(60);
    expect(r.api.pages?.buildType).toBe('legacy');
    expect(live).toBe(true);
    expect(plan.summary.files.new).toBe(plan.finalFiles.length);
    expect([...plan.summary.excluded].sort()).toEqual(['.github/workflows/deploy.yml', 'PUBLICAR.md', 'vercel.json']);
    const head = (await r.git.head()) as string;
    const commit = parseCommit((await r.git.readObject(head))?.data ?? Buffer.alloc(0));
    expect(commit.parents).toEqual([]);
    expect(commit.author).toMatch(/^fulano-teste <4242\+fulano-teste@users\.noreply\.github\.com> \d+ \+0000$/);
    expect(await r.git.commitCount()).toBe(1);
    const fsck = await r.git.fsck();
    expect(fsck.ok, fsck.output).toBe(true);
    // a árvore remota = o site menos os excluídos, com os MESMOS hashes
    const tree = await r.git.listTree(head);
    const blobs = Object.fromEntries(tree.entries.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
    expect(Object.keys(blobs).sort()).toEqual(plan.finalFiles.map((f) => f.path).sort());
    for (const f of plan.finalFiles) expect(blobs[f.path], f.path).toBe(f.hash);
    expect(r.ctx.events.at(-1)).toEqual({ type: 'done', siteUrl: r.target.siteUrl, live: true });
  });

  it('2º envio depois de mudar 1 pedaço e o build.json: ≤ 4 REST, pack pequeno, só os objetos do caminho, 1 commit', async () => {
    await connect(r);
    await publish(r);
    const published = new Uint8Array(
      Buffer.from(
        (
          await r.git.readObject(
            (await r.git.listTree((await r.git.head()) as string)).entries.find((e) => e.path === 'game/build.json')
              ?.sha as string,
          )
        )?.data ?? [],
      ),
    );
    r.api.resetCounters();
    write(r.site, 'game/chapters/cap1/sec1.0.json', '{"slides":[{"id":"slide:s1c0","texto":"fala editada"}]}');
    write(
      r.site,
      'game/build.json',
      '{"format":"novelo-build/1","projectId":"teste","builtAt":"2026-10-17T13:00:00.000Z","engineVersion":"0.0.0","images":{},"media":{},"fontsCss":"fonts/fonts.css","sections":{"cap1/sec0":["chapters/cap1/sec0.0.json","chapters/cap1/sec0.1.json"],"cap1/sec1":["chapters/cap1/sec1.0.json","chapters/cap1/sec1.1.json"]},"chunkSlides":50,"tables":{"tabela":"data/tabela.json"},"totalBytes":0}\n',
    );
    const { plan, live } = await publish(r, { publishedBuildJson: published });
    expect(r.api.restCalls).toBeLessThanOrEqual(4);
    expect(r.api.blobCreates).toBe(0);
    expect(live).toBe(true);
    expect(plan.summary.files).toMatchObject({ new: 0, changed: 2, removed: 0 });
    const push = r.git.pushes.at(-1);
    expect(push?.ok).toBe(true);
    // 2 blobs + árvores do caminho (raiz, game, game/chapters, game/chapters/cap1) + 1 commit
    expect(push?.byType).toEqual({ blob: 2, tree: 4, commit: 1 });
    expect(push?.packBytes).toBeLessThan(200 * 1024);
    expect(plan.summary.bytesOnWire).toBeGreaterThanOrEqual(push?.packBytes ?? 0);
    expect(await r.git.commitCount()).toBe(1);
    const fsck = await r.git.fsck();
    expect(fsck.ok, fsck.output).toBe(true);
  });
});

describe('GitHub Pages — casos', () => {
  let r: Rig | null = null;
  afterEach(async () => {
    await r?.close();
    r = null;
  });

  it('token clássico (ghp_) e outros formatos são recusados ao conectar, com explicação', async () => {
    r = await rig({ backend: 'js' });
    const err = await gh
      .connect?.({ token: `ghp_${'A'.repeat(36)}`, owner: 'fulano-teste', repo: 'jogo-teste' }, r.ctx)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DeployError);
    expect((err as DeployError).code).toBe('token.classic');
    expect((err as DeployError).message).not.toContain('AAAA');
    const other = await gh
      .connect?.({ token: `gho_${'B'.repeat(36)}`, owner: 'a', repo: 'b' }, r.ctx)
      .catch((e: unknown) => e);
    expect((other as DeployError).code).toBe('token.kind');
  });

  it('conectar devolve os metadados (nunca o token) e a validade lida do cabeçalho', async () => {
    r = await rig({ backend: 'js' }, { tokenExpiresAt: '2026-11-30T12:00:00Z' });
    const meta = await gh.connect?.({ token: CANARY_TOKEN, owner: 'fulano-teste', repo: 'jogo-teste' }, r.ctx);
    expect(meta).toMatchObject({
      account: 'github:fulano-teste/jogo-teste',
      host: 'github',
      login: 'fulano-teste',
      userId: 4242,
      last4: CANARY_TOKEN.slice(-4),
      expiresAt: '2026-11-30T12:00:00.000Z',
      scopesOk: true,
    });
    expect(JSON.stringify(meta)).not.toContain(CANARY_TOKEN);
  });

  it('publish.json de outro PC (conta fora do cofre) → "configurar de novo", nada enviado', async () => {
    r = await rig({ backend: 'js' });
    const err = await gh.plan(input(r), r.ctx).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('account.missing');
    expect(r.api.restCalls).toBe(0);
    expect(r.git.pushes).toHaveLength(0);
  });

  it('remoto alterado entre o plano e o envio → remote.changed (vale como force-with-lease), nada sobrescrito', async () => {
    r = await rig({ backend: 'js' });
    await connect(r);
    await publish(r);
    const plan = await gh.plan(input(r), r.ctx);
    // outro computador publica no meio
    write(r.site, 'game/chapters/cap1/sec0.0.json', '{"outro":"pc"}');
    const other = await gh.plan(input(r), r.ctx);
    await gh.commit(other, input(r), r.ctx, () => undefined);
    const err = await gh.commit(plan, input(r), r.ctx, r.ctx.collect).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('remote.changed');
    expect(r.ctx.events.at(-1)).toMatchObject({ type: 'failed', code: 'remote.changed' });
  });

  it('site mudou depois do plano → site.changed (o conteúdo do pack é conferido)', async () => {
    r = await rig({ backend: 'js' });
    await connect(r);
    const plan = await gh.plan(input(r), r.ctx);
    write(r.site, 'game/chapters/cap1/sec0.0.json', '{"mudou":"depois do resumo"}');
    const err = await gh.commit(plan, input(r), r.ctx, () => undefined).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('site.changed');
    expect(await r.git.head()).toBeNull();
  });

  it('branch protegida contra substituição → frase com o que fazer', async () => {
    r = await rig({ backend: 'js', protectedBranch: true });
    await connect(r);
    await publish(r);
    write(r.site, 'game/chapters/cap1/sec0.0.json', '{"v":2}');
    const err = await publish(r).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('branch.protected');
    expect((err as DeployError).whatToDo).toMatch(/proteção da branch|history: keep/);
  });

  it.skipIf(!hasGit())(
    'branch protegida no git de verdade (receive.denyNonFastForwards) → branch.protected',
    async () => {
      r = await rig({ backend: 'git-http-backend', protectedBranch: true });
      await connect(r);
      await publish(r);
      write(r.site, 'game/chapters/cap1/sec0.0.json', '{"v":2}');
      const err = await publish(r).catch((e: unknown) => e);
      expect((err as DeployError).code).toBe('branch.protected');
    },
  );

  it('history: keep → o commit novo tem a cabeça anterior como pai', async () => {
    r = await rig({ backend: 'js' }, {}, { history: 'keep' });
    await connect(r);
    await publish(r);
    const first = await r.git.head();
    write(r.site, 'game/chapters/cap1/sec0.0.json', '{"v":2}');
    await publish(r);
    const head = (await r.git.head()) as string;
    expect(parseCommit((await r.git.readObject(head))?.data ?? Buffer.alloc(0)).parents).toEqual([first]);
    expect(await r.git.commitCount()).toBe(2);
  });

  it('403 ao ligar o Pages → "ligue o Pages uma vez" com o link direto', async () => {
    r = await rig({ backend: 'js' }, { failures: { 'POST /repos/{o}/{r}/pages': 403 } });
    await connect(r);
    const err = await publish(r).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('pages.notEnabled');
    expect((err as DeployError).whatToDo).toContain('https://github.com/fulano-teste/jogo-teste/settings/pages');
  });

  it('repositório privado sem plano → "Pages grátis só em público" (e o aviso de site público no plano)', async () => {
    r = await rig({ backend: 'js' }, { private: true });
    await connect(r);
    const plan = await gh.plan(input(r), r.ctx);
    expect(plan.summary.visibility).toBe('private');
    expect(plan.summary.warnings.map((w) => w.code)).toContain('publicSiteFromPrivateRepo');
    const err = await gh.commit(plan, input(r), r.ctx, () => undefined).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('pages.privatePlan');
  });

  it('build do Pages com erro → frase; espera ≤ 1 consulta a cada 10 s e ≤ 60 (contada à parte)', async () => {
    r = await rig({ backend: 'js' }, { buildFails: true });
    await connect(r);
    const err = await publish(r).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('pages.buildFailed');
    r.ctx.sleeps.length = 0;
    await r.close();
    r = await rig({ backend: 'js' }, { buildPolls: 500 });
    await connect(r);
    const res = await publish(r);
    expect(res.live).toBe(false);
    expect(r.api.pagesPolls).toBe(60);
    expect(r.ctx.sleeps.filter((s) => s === 10_000).length).toBeGreaterThanOrEqual(59);
    expect(r.ctx.sleeps.every((s) => s >= 10_000)).toBe(true);
    expect(r.ctx.events.some((e) => e.type === 'log' && /ainda está montando/.test(e.message))).toBe(true);
  });

  it('domínio próprio: PUT …/pages com o cname e o endereço https://<domínio>/', async () => {
    r = await rig({ backend: 'js' }, {}, { cname: 'jogos.exemplo.com' });
    await connect(r);
    const plan = await gh.plan({ ...input(r), target: { ...r.target, siteUrl: `${r.live.url}/` } }, r.ctx);
    await gh.commit(plan, input(r), r.ctx, () => undefined);
    expect(r.api.pages).toMatchObject({ cname: 'jogos.exemplo.com', httpsEnforced: true });
  });

  it('repositório em modo workflow: .github/ do repositório fica IGUAL e o plano avisa', async () => {
    r = await rig({ backend: 'js' }, {}, {});
    await connect(r);
    // alguém já publicou à mão com o workflow
    writeFileSync(join(r.site, 'extra.txt'), 'x');
    await publish(r);
    await r.close();
    r = await rig({ backend: 'js' }, { pages: { buildType: 'workflow' } });
    await connect(r);
    const plan = await gh.plan(input(r), r.ctx);
    expect(plan.summary.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['workflowMode', 'targetMismatch']),
    );
    expect(plan.excluded.find((e) => e.path === '.github/workflows/deploy.yml')?.reason).toMatch(
      /fica o do repositório/,
    );
  });

  it('repositório com arquivos que não são de um site VNbobo → foreign com nome digitado', async () => {
    r = await rig({ backend: 'js' });
    await connect(r);
    // o repositório recebeu outro conteúdo (sem game/build.json do VNbobo)
    const other = makeSite(join(tempDir(), 'outro'), { noKit: true }).dir;
    write(other, 'game/build.json', '{"format":"outra-coisa"}');
    await publish({ ...r, site: other } as Rig);
    const plan = await gh.plan(input(r), r.ctx);
    expect(plan.summary.foreign).toMatchObject({ needsTypedConfirm: true, confirmName: 'jogo-teste' });
    expect(plan.summary.foreign.files).toBeGreaterThan(0);
  });

  it('queda de rede no meio do envio → network.down; refazer o plano envia só o que falta', async () => {
    r = await rig({ backend: 'js', dropPush: 1 });
    await connect(r);
    const err = await publish(r).catch((e: unknown) => e);
    expect((err as DeployError).code).toBe('network.down');
    expect(await r.git.head()).toBeNull();
    const again = await publish(r);
    expect(again.live).toBe(true);
  });

  it('No ar ✓ → grava a CÓPIA do build.json publicado no cache (F7_DESENHO §10); sem o no ar, não grava', async () => {
    r = await rig({ backend: 'js' });
    await connect(r);
    const cacheDir = tempDir();
    const plan = await gh.plan({ ...input(r), cacheDir }, r.ctx);
    const res = await gh.commit(plan, { ...input(r), cacheDir }, r.ctx, () => undefined);
    expect(res.live).toBe(true);
    const copy = readFileSync(join(cacheDir, 'published', 'teste', 'gh.build.json'));
    expect(copy.equals(readFileSync(join(r.site, 'game', 'build.json')))).toBe(true);
    expect(createHash('sha256').update(copy).digest('hex')).toBe(res.last.buildJson);
    await r.close();
    r = await rig({ backend: 'js' }, { buildPolls: 500 });
    await connect(r);
    const cache2 = tempDir();
    const p2 = await gh.plan({ ...input(r), cacheDir: cache2 }, r.ctx);
    const res2 = await gh.commit(p2, { ...input(r), cacheDir: cache2 }, r.ctx, () => undefined);
    expect(res2.live).toBe(false);
    expect(existsSync(join(cache2, 'published'))).toBe(false);
  });

  it('nada mudou → sem envio (nenhum commit novo), mas confere o no ar', async () => {
    r = await rig({ backend: 'js' });
    await connect(r);
    await publish(r);
    const head = await r.git.head();
    const pushes = r.git.pushes.length;
    const { plan, live } = await publish(r);
    expect(plan.upload).toHaveLength(0);
    expect(await r.git.head()).toBe(head);
    expect(r.git.pushes.length).toBe(pushes);
    expect(live).toBe(true);
  });
});
