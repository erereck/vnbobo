// @vitest-environment node
/**
 * Publicação com 1 clique (F7, D2) nos destinos SEM repositório — Cloudflare (Workers com estáticos) e Vercel — pela
 * rota do servidor local DE VERDADE e pelo cliente do editor, com o build da CLI sobre a fixture SINTÉTICA e as
 * hospedagens FALSAS do `@vnbobo/deploy/testing` (token = o canário sintético; nada fala com a internet):
 *
 * - conectar a conta (só metadados voltam) e configurar o destino SEM endereço (só a hospedagem sabe o
 *   `<script>.<subdomínio>.workers.dev` / `<projeto>.vercel.app`): o 1º plano GRAVA o endereço informado no
 *   `publish.json` e gera o site DE NOVO com ele — o `og:url` (prévia do link) sai certo já na 1ª publicação;
 * - o resumo diz o DESTINO e o aviso "o token vale para a conta inteira";
 * - "Publicar agora" → no ar; a 2ª publicação sem mudança no jogo envia só o `build.json` (data do build);
 * - canário: respostas, logs, `publish.json`, projeto e site sem o token nem os `jwt` do Cloudflare.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublishFile } from '@vnbobo/deploy';
import {
  CANARY_TOKEN,
  fakeCloudflare,
  fakeVercel,
  findCanary,
  scanTreeForCanary,
  testDeployContext,
  type FakeCloudflare,
  type FakeVercel,
  type TestDeployContext,
} from '@vnbobo/deploy/testing';
import type { DeployLocation } from '../src/deploy/client.ts';
import type { CommitStreamEvent, PlanStreamEvent } from '../src/deploy/protocol.ts';
import { serveEditor, tempRepo, type RunningEditor, type TempRepo } from './deploy-support.ts';

const at: DeployLocation = { root: 'local', id: 'demo' };
let repo: TempRepo;
let cf: FakeCloudflare;
let vc: FakeVercel;
let ctx: TestDeployContext;
let ed: RunningEditor;
let projectDir = '';
const outDir = (): string => join(repo.root, 'local', 'dist', 'demo');

beforeAll(async () => {
  repo = tempRepo('vnbobo-d2-hosts-');
  projectDir = repo.addProject('demo');
  cf = await fakeCloudflare({ subdomain: 'fulano-teste' });
  vc = await fakeVercel({ user: 'fulano-teste', readyAfterPolls: 0 });
  ctx = testDeployContext({ cloudflare: cf, vercel: vc });
  ed = await serveEditor({ repo, deploy: { context: () => ctx } });
}, 120_000);

afterAll(async () => {
  await ed?.close();
  await Promise.all([cf?.close(), vc?.close()]);
  repo?.cleanup();
});

async function plan(targetId: string): Promise<Extract<PlanStreamEvent, { t: 'planned' }>> {
  const events: PlanStreamEvent[] = [];
  const last = await ed.deploy.plan(at, targetId, (e) => events.push(e));
  if (last.t !== 'planned') throw new Error(`esperado o plano: ${JSON.stringify(last).slice(0, 800)}`);
  return last;
}

async function commit(planId: string) {
  const events: CommitStreamEvent[] = [];
  const outcome = await ed.deploy.commit(at, planId, null, (e) => events.push(e));
  return { events, outcome };
}

const readFile = (): PublishFile => JSON.parse(readFileSync(join(projectDir, 'publish.json'), 'utf8')) as PublishFile;
const ogUrl = (): string | null =>
  /<meta property="og:url" content="([^"]+)"/.exec(readFileSync(join(outDir(), 'index.html'), 'utf8'))?.[1] ?? null;

describe('Cloudflare e Vercel pela rota do editor', () => {
  it('Cloudflare: conectar, configurar SEM endereço → o 1º plano lembra o endereço da hospedagem e gera de novo; no ar; 2ª sem mudança no jogo = só o build.json (a data do build)', async () => {
    const meta = await ed.deploy.connect({ host: 'cloudflare', token: CANARY_TOKEN });
    expect(meta.account).toBe(`cloudflare:${cf.accountId}`);
    expect(JSON.stringify(meta)).not.toContain(CANARY_TOKEN);
    const file: PublishFile = {
      version: 1,
      default: 'cf',
      hideFromSearch: true,
      targets: [{ id: 'cf', kind: 'cloudflare-workers', account: meta.account, script: 'jogo-teste' }],
    };
    await ed.deploy.saveSettings(at, file);
    const p1 = await plan('cf');
    const url = 'https://jogo-teste.fulano-teste.workers.dev/';
    expect(p1.summary.siteUrl).toBe(url);
    expect(p1.summary.destination).toMatchObject({ host: 'cloudflare', script: 'jogo-teste' });
    expect(p1.summary.warnings.map((w) => w.code)).toContain('accountWideToken');
    // o endereço lembrado e o site gerado de novo com ele (a prévia do link certa já na 1ª publicação)
    expect(readFile().targets[0]).toMatchObject({ id: 'cf', siteUrl: url });
    expect(ogUrl()).toBe(url);
    const c1 = await commit(p1.planId);
    expect(c1.outcome.ok, JSON.stringify(c1.outcome.failure)).toBe(true);
    expect(c1.outcome).toMatchObject({ siteUrl: url, live: true });
    expect(cf.uploadedFiles).toBeGreaterThan(0);
    expect(readFile().targets[0]?.last?.at).toMatch(/^\d{4}-/);
    const before = cf.uploadedFiles;
    const p2 = await plan('cf');
    // cada Publicar gera o site de novo: sem mudança no jogo, só o `game/build.json` (`builtAt`) muda
    expect(p2.summary.files.new + p2.summary.files.changed + p2.summary.files.removed).toBeLessThanOrEqual(1);
    const c2 = await commit(p2.planId);
    expect(c2.outcome.ok).toBe(true);
    expect(cf.uploadedFiles - before).toBeLessThanOrEqual(1);
  }, 180_000);

  it('Vercel: o mesmo fluxo; "o token vale para a conta inteira" no resumo; no ar', async () => {
    const meta = await ed.deploy.connect({ host: 'vercel', token: CANARY_TOKEN });
    expect(meta.account).toMatch(/^vercel:/);
    const cur = readFile();
    await ed.deploy.saveSettings(at, {
      ...cur,
      default: 'vc',
      targets: [...cur.targets, { id: 'vc', kind: 'vercel', account: meta.account, project: 'jogo-teste' }],
    });
    const p1 = await plan('vc');
    expect(p1.summary.siteUrl).toBe('https://jogo-teste.vercel.app/');
    expect(p1.summary.destination).toMatchObject({ host: 'vercel', project: 'jogo-teste' });
    expect(p1.summary.warnings.map((w) => w.code)).toContain('accountWideToken');
    expect(readFile().targets.find((t) => t.id === 'vc')).toMatchObject({ siteUrl: 'https://jogo-teste.vercel.app/' });
    const c1 = await commit(p1.planId);
    expect(c1.outcome.ok, JSON.stringify(c1.outcome.failure)).toBe(true);
    expect(c1.outcome).toMatchObject({ siteUrl: 'https://jogo-teste.vercel.app/', live: true });
    expect(vc.deployed('jogo-teste')).not.toBeNull();
  }, 180_000);

  it('canário: o token e os jwt do Cloudflare não aparecem em respostas, logs, publish.json, projeto nem site', () => {
    const secrets = [CANARY_TOKEN, ...cf.issuedJwts];
    expect(cf.issuedJwts.length).toBeGreaterThan(0);
    expect(findCanary(ed.bodies.join('\n'), secrets)).toEqual([]);
    expect(findCanary(ed.logs.join('\n'), secrets)).toEqual([]);
    expect(findCanary(ctx.logs.join('\n'), secrets)).toEqual([]);
    expect(scanTreeForCanary(projectDir, secrets)).toEqual([]);
    expect(scanTreeForCanary(outDir(), secrets)).toEqual([]);
  });
});
