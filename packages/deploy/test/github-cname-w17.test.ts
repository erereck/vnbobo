/**
 * W17 (codigo-04) — GitHub Pages com DOMÍNIO PRÓPRIO ligado fora do VNbobo (Settings › Pages › Custom domain: o GitHub
 * grava o arquivo `CNAME` na branch e a API devolve `pages.cname`). Antes: (A) o alvo SEM `cname` (CLI, `publish.json`
 * de antes) e o site local sem `CNAME` → o plano tirava o `CNAME` do repositório (só `.github/**` ficava) e o domínio
 * caía no build seguinte; (B) o alvo do editor com "Domínio próprio" vazio (`cname: null`) → `PUT …/pages
 * { cname: null }` sem NENHUM aviso no plano. Agora: (A) o `CNAME` do repositório FICA; (B) também (correção final:
 * o 1º conserto avisava e desligava, mas o editor não tem como escrever o domínio num destino já configurado — o aviso
 * mandava fazer o impossível): o VNbobo só LIGA ou TROCA domínio, e o plano INFORMA (`domainKept`) que ele continua e
 * como desligar no GitHub. Hospedagens FALSAS (`127.0.0.1`, `cnameFromBranch`: o build "a partir de branch" relê o
 * `CNAME`), site SINTÉTICO.
 */
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { domainChangeWarning, domainKeptNotice, planDomain } from '../src/github.ts';
import type { DeployPlan, GitHubPagesTarget, HashedFile, Redactor } from '../src/types.ts';
import { gitBlobSha } from '../src/site.ts';
import {
  CANARY_TOKEN,
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  testDeployContext,
  type FakeGitHub,
  type FakeGitRemote,
  type FakeHost,
  type TestDeployContext,
} from '../testing/index.ts';
import { cleanTemps, githubTarget, makeSite, tempDir } from './helpers.ts';

afterAll(cleanTemps);

const gh = driverFor('github-pages');
const DOMAIN = 'jogos.exemplo.com';

interface Rig {
  git: FakeGitRemote;
  api: FakeGitHub;
  live: FakeHost;
  ctx: TestDeployContext;
  liveUrl: string;
  close(): Promise<void>;
}

let r: Rig | null = null;
afterEach(async () => {
  await r?.close();
  r = null;
});

/** Repositório falso com o Pages ligado (legacy) e o domínio que o GitHub diz ter. */
async function rig(pagesCname: string | null): Promise<Rig> {
  const git = await fakeGitRemote({ backend: 'js' });
  const api = await fakeGitHub({ git, pages: { buildType: 'legacy', cname: pagesCname }, cnameFromBranch: true });
  const live = await fakeLiveSite({ from: git });
  const ctx = testDeployContext({ github: api, git });
  await gh.connect?.({ token: CANARY_TOKEN, owner: git.owner, repo: git.repo }, ctx);
  return {
    git,
    api,
    live,
    ctx,
    liveUrl: `${live.url}/`,
    async close() {
      await Promise.all([git.close(), api.close(), live.close()]);
    },
  };
}

const target = (x: Rig, over: Partial<GitHubPagesTarget> = {}): GitHubPagesTarget =>
  githubTarget(x.git.owner, x.git.repo, x.liveUrl, over);

const site = (name: string, extra: Record<string, string> = {}, version = 'v1'): string =>
  makeSite(join(tempDir(), name), { extra, version }).dir;

async function publish(x: Rig, t: GitHubPagesTarget, dir: string): Promise<DeployPlan> {
  const inp = { target: t, projectId: 'teste', siteDir: dir, hideFromSearch: true };
  const plan = await gh.plan(inp, x.ctx);
  await gh.commit(plan, inp, x.ctx, () => undefined);
  return plan;
}

/** O repositório no estado do achado: o site do VNbobo + o `CNAME` que o GitHub gravou ao ligar o domínio. */
async function withLinkedDomain(x: Rig): Promise<void> {
  await publish(x, target(x), site('ligado', { CNAME: `${DOMAIN}\n` }));
  expect(x.api.pages?.cname).toBe(DOMAIN);
}

const domainWarnings = (p: DeployPlan) => p.summary.warnings.filter((w) => w.code === 'domainChange');
const keptNotices = (p: DeployPlan) => p.summary.warnings.filter((w) => w.code === 'domainKept');

describe('W17 codigo-04 — (A) alvo sem `cname` (CLI, publish.json de antes): o domínio ligado no GitHub fica', () => {
  it('o 2º Publicar (site sem CNAME) não tira o CNAME do repositório e o domínio continua ligado', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const plan = await publish(r, target(r), site('sem-cname', {}, 'v2'));
    expect(plan.remove).not.toContain('CNAME');
    expect(plan.finalFiles.map((f) => f.path)).toContain('CNAME');
    expect(domainWarnings(plan)).toEqual([]);
    // o build "a partir de branch" relê o CNAME da branch: continua ligado
    expect(r.api.pages?.cname).toBe(DOMAIN);
    const head = await r.git.head();
    const tree = await r.git.listTree(head ?? '');
    expect(tree.entries.some((e) => e.path === 'CNAME')).toBe(true);
  });

  it('sem `siteUrl` no alvo, o endereço do plano é o do domínio ligado', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const { siteUrl: _, ...noUrl } = target(r);
    const plan = await gh.plan(
      { target: noUrl as GitHubPagesTarget, projectId: 'teste', siteDir: site('sem-url'), hideFromSearch: true },
      r.ctx,
    );
    expect(plan.summary.siteUrl).toBe(`https://${DOMAIN}/`);
  });
});

describe('W17 codigo-04 — (B) alvo do editor com "Domínio próprio" vazio (`cname: null`)', () => {
  it('o domínio ligado no GitHub CONTINUA: o CNAME fica, nenhum PUT, e o plano informa (o 1º aviso) como desligar', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const t = target(r, { cname: null });
    const inp = { target: t, projectId: 'teste', siteDir: site('vazio', {}, 'v2'), hideFromSearch: true };
    const plan = await gh.plan(inp, r.ctx);
    expect(domainWarnings(plan)).toEqual([]);
    const k = keptNotices(plan);
    expect(k).toHaveLength(1);
    expect(plan.summary.warnings[0]?.code).toBe('domainKept');
    expect(k[0]?.message).toContain(`O domínio próprio ${DOMAIN}, ligado no GitHub, continua`);
    expect(k[0]?.message).toContain(`https://${DOMAIN}/`);
    // o caminho para desligar EXISTE (no GitHub), nada de "escreva no Domínio próprio deste destino"
    expect(k[0]?.message).toMatch(/Settings › Pages › Custom domain › Remove/);
    expect(k[0]?.message).toContain(`https://github.com/${r.git.owner}/${r.git.repo}/settings/pages`);
    expect(k[0]?.message).not.toMatch(/Domínio próprio/);
    expect(plan.remove).not.toContain('CNAME');
    const puts = (): number => r?.api.calls.filter((q) => q.method === 'PUT' && q.path.endsWith('/pages')).length ?? -1;
    const before = puts();
    await gh.commit(plan, inp, r.ctx, () => undefined);
    expect(puts()).toBe(before);
    // o build "a partir de branch" relê o CNAME da branch: continua ligado
    expect(r.api.pages?.cname).toBe(DOMAIN);
    const tree = await r.git.listTree((await r.git.head()) ?? '');
    expect(tree.entries.some((e) => e.path === 'CNAME')).toBe(true);
    // e o próximo Publicar, igual (o domínio não cai no 2º nem no 3º)
    const again = await publish(r, t, site('vazio2', {}, 'v3'));
    expect(keptNotices(again)).toHaveLength(1);
    expect(r.api.pages?.cname).toBe(DOMAIN);
  });

  it('sem `siteUrl` no alvo, o endereço do plano é o do domínio que continua', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const { siteUrl: _, ...noUrl } = target(r, { cname: null });
    const plan = await gh.plan(
      { target: noUrl as GitHubPagesTarget, projectId: 'teste', siteDir: site('x'), hideFromSearch: true },
      r.ctx,
    );
    expect(plan.summary.siteUrl).toBe(`https://${DOMAIN}/`);
  });

  it('sem domínio no GitHub, `cname: null` não avisa nem informa nada (o caso comum)', async () => {
    r = await rig(null);
    const plan = await publish(r, target(r, { cname: null }), site('comum'));
    expect([...domainWarnings(plan), ...keptNotices(plan)]).toEqual([]);
    const again = await publish(r, target(r, { cname: null }), site('comum2', {}, 'v2'));
    expect([...domainWarnings(again), ...keptNotices(again)]).toEqual([]);
    expect(r.api.pages?.cname).toBeNull();
  });

  it('o arquivo CNAME do site VAZIO é o único jeito de o plano desligar — e o aviso diz como manter', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const plan = await gh.plan(
      {
        target: target(r, { cname: null }),
        projectId: 'teste',
        siteDir: site('cname-vazio', { CNAME: '\n' }, 'v2'),
        hideFromSearch: true,
      },
      r.ctx,
    );
    const w = domainWarnings(plan);
    expect(w).toHaveLength(1);
    expect(plan.summary.warnings[0]?.code).toBe('domainChange');
    expect(w[0]?.message).toMatch(/DESLIGA \(o arquivo CNAME da pasta do site está vazio\)/);
    expect(w[0]?.message).toContain(`https://${r.git.owner.toLowerCase()}.github.io/${r.git.repo}/`);
    expect(w[0]?.message).toMatch(/progresso/);
    expect(w[0]?.message).toMatch(/escreva jogos\.exemplo\.com nesse arquivo CNAME \(ou apague o arquivo\)/);
    expect(keptNotices(plan)).toEqual([]);
  });
});

describe('W17 codigo-04 — alvo com domínio', () => {
  it('o MESMO domínio do GitHub: o CNAME do repositório fica (site sem o arquivo) e nada avisa', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const plan = await publish(r, target(r, { cname: DOMAIN }), site('mesmo', {}, 'v2'));
    expect(plan.remove).not.toContain('CNAME');
    expect(domainWarnings(plan)).toEqual([]);
    // o destino DIZ o domínio: nada a informar
    expect(keptNotices(plan)).toEqual([]);
    expect(r.api.pages?.cname).toBe(DOMAIN);
  });

  it('OUTRO domínio: o CNAME antigo sai e o plano avisa a troca', async () => {
    r = await rig(DOMAIN);
    await withLinkedDomain(r);
    const plan = await publish(r, target(r, { cname: 'novo.exemplo.com' }), site('outro', {}, 'v2'));
    expect(plan.remove).toContain('CNAME');
    const w = domainWarnings(plan);
    expect(w).toHaveLength(1);
    expect(w[0]?.message).toMatch(/muda de jogos\.exemplo\.com para novo\.exemplo\.com/);
  });

  it('ligar o domínio num site que já está no ar avisa a mudança de endereço; no 1º envio, não', async () => {
    r = await rig(null);
    const first = await publish(r, target(r), site('primeiro'));
    expect(domainWarnings(first)).toEqual([]);
    const plan = await gh.plan(
      {
        target: target(r, { cname: DOMAIN }),
        projectId: 'teste',
        siteDir: site('ligar', { CNAME: `${DOMAIN}\n` }, 'v2'),
        hideFromSearch: true,
      },
      r.ctx,
    );
    expect(domainWarnings(plan).map((w) => w.message)).toEqual([expect.stringMatching(/muda para https:\/\/jogos/)]);
    await r.close();
    r = await rig(null);
    const fresh = await gh.plan(
      {
        target: target(r, { cname: DOMAIN }),
        projectId: 'teste',
        siteDir: site('novo', { CNAME: `${DOMAIN}\n` }),
        hideFromSearch: true,
      },
      r.ctx,
    );
    expect(domainWarnings(fresh)).toEqual([]);
  });
});

describe('W17 codigo-04 — regras puras', () => {
  const t = (over: Partial<GitHubPagesTarget> = {}): GitHubPagesTarget =>
    githubTarget('fulano', 'jogo', 'https://fulano.github.io/jogo/', over);
  const cnameFile = (content: string): HashedFile => ({
    path: 'CNAME',
    size: content.length,
    hash: gitBlobSha(new TextEncoder().encode(content)),
  });
  const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

  it('planDomain: ausente fica; null fica (correção final); texto igual fica; texto diferente troca', () => {
    const remote = [cnameFile(`${DOMAIN}\n`)];
    expect(planDomain(t(), 'branch', DOMAIN, null, remote)).toEqual({
      before: DOMAIN,
      after: DOMAIN,
      keepRemoteFile: true,
    });
    expect(planDomain(t({ cname: null }), 'branch', DOMAIN, null, remote)).toEqual({
      before: DOMAIN,
      after: DOMAIN,
      keepRemoteFile: true,
    });
    // null com o CNAME do site local: ele manda (como o ausente)
    expect(planDomain(t({ cname: null }), 'branch', DOMAIN, bytes('outro.exemplo.com\n'), remote)).toMatchObject({
      after: 'outro.exemplo.com',
      keepRemoteFile: false,
    });
    expect(planDomain(t({ cname: DOMAIN }), 'branch', DOMAIN, null, [cnameFile(DOMAIN)])).toMatchObject({
      after: DOMAIN,
      keepRemoteFile: true,
    });
    expect(planDomain(t({ cname: 'outro.exemplo.com' }), 'branch', DOMAIN, null, remote)).toMatchObject({
      after: 'outro.exemplo.com',
      keepRemoteFile: false,
    });
    // o CNAME do site local manda no modo branch (ausente = a pessoa pôs o arquivo à mão)
    expect(planDomain(t(), 'branch', DOMAIN, bytes('Outro.Exemplo.com.\r\n'), remote)).toMatchObject({
      after: 'outro.exemplo.com',
      keepRemoteFile: false,
    });
    // no modo workflow o GitHub ignora o arquivo: o domínio é o do Pages
    expect(planDomain(t(), 'workflow', DOMAIN, bytes('outro.exemplo.com\n'), [])).toMatchObject({ after: DOMAIN });
  });

  it('o domínio que vem do GitHub entra no aviso redigido (nada de segredo na tela)', () => {
    const redactor: Redactor = {
      add: () => undefined,
      redact: (s: string) => s.split(CANARY_TOKEN).join('[token]'),
    };
    const w = domainChangeWarning(
      redactor,
      t(),
      { before: `x ${CANARY_TOKEN}`, after: null, keepRemoteFile: false },
      true,
    );
    expect(w?.message).not.toContain(CANARY_TOKEN);
    const k = domainKeptNotice(redactor, t({ cname: null }), {
      before: `x ${CANARY_TOKEN}`,
      after: `x ${CANARY_TOKEN}`,
      keepRemoteFile: true,
    });
    expect(k?.code).toBe('domainKept');
    expect(k?.message).not.toContain(CANARY_TOKEN);
  });

  it('domainKeptNotice: só quando o GitHub tem domínio, ele continua e o destino não o diz', () => {
    const kept = { before: DOMAIN, after: DOMAIN, keepRemoteFile: true };
    expect(domainKeptNotice(null, t(), kept)?.code).toBe('domainKept');
    expect(domainKeptNotice(null, t({ cname: null }), kept)?.code).toBe('domainKept');
    expect(domainKeptNotice(null, t({ cname: DOMAIN }), kept)).toBeNull();
    expect(domainKeptNotice(null, t({ cname: null }), { before: null, after: null, keepRemoteFile: false })).toBeNull();
    expect(
      domainKeptNotice(null, t(), { before: DOMAIN, after: 'outro.exemplo.com', keepRemoteFile: false }),
    ).toBeNull();
  });
});
