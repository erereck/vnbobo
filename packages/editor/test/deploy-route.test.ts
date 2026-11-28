// @vitest-environment node
/**
 * Publicação com 1 clique (F7) pela rota do servidor local DE VERDADE (`createProjectMiddleware` com a rota do Publicar
 * e a `dev/deploy-route.ts` em `/__vnbobo/deploy/…`) e pelo cliente do editor (`src/deploy/client.ts`), com o BUILD DA CLI
 * de verdade sobre a fixture SINTÉTICA e as hospedagens FALSAS do `@vnbobo/deploy/testing` (GitHub REST + remoto git +
 * site "no ar", em `127.0.0.1`). Token SINTÉTICO (canário); nada fala com a internet.
 *
 * PLANO_F7 D2, critérios: (b) nunca sem confirmação — `commit` sem `Origin` = 403, sem plano / `planId` reusado ou
 * vencido / site ou cabeça remota mudados = 409, um envio por site; (c) canário nas respostas, logs, `publish.json`,
 * projeto, site e objetos git; (d) 2ª publicação depois de editar 1 texto (arquivos alterados e bytes na rede);
 * (e) `og:image` absoluto e `noindex` no `index.html` publicado; (f) erros da hospedagem em pt-BR com o que fazer;
 * (g) `publish.json` de "outro PC" (conta fora do cofre) não publica.
 */
import { existsSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serializePublishFile, type GitHubPagesTarget, type PublishFile } from '@vnbobo/deploy';
import { CANARY_TOKEN, findCanary, scanTreeForCanary } from '@vnbobo/deploy/testing';
import { DeployFailureError, type DeployLocation } from '../src/deploy/client.ts';
import type { CommitStreamEvent, DeploySettings, PlanStreamEvent } from '../src/deploy/protocol.ts';
import { latestPublished } from '../src/deploy/targets.ts';
import {
  OWNER,
  REPO,
  SITE_URL,
  editFirstText,
  fakeHosts,
  serveEditor,
  tempRepo,
  type FakeHosts,
  type RunningEditor,
  type TempRepo,
} from './deploy-support.ts';

const at: DeployLocation = { root: 'local', id: 'demo' };
const GH: GitHubPagesTarget = {
  id: 'gh',
  kind: 'github-pages',
  account: `github:${OWNER}/${REPO}`,
  owner: OWNER,
  repo: REPO,
  branch: 'main',
  mode: 'branch',
  history: 'current-only',
  siteUrl: SITE_URL,
  cname: null,
};
const FILE: PublishFile = {
  version: 1,
  default: 'gh',
  hideFromSearch: true,
  targets: [GH, { id: 'zip', kind: 'zip' }, { id: 'itch', kind: 'itch-zip' }],
};

let repo: TempRepo;
let hosts: FakeHosts;
let ed: RunningEditor;
let clock = Date.now();
let projectDir = '';
const outDir = (): string => join(repo.root, 'local', 'dist', 'demo');

async function plan(
  targetId = 'gh',
  client = ed.deploy,
  where = at,
): Promise<{ events: PlanStreamEvent[]; last: PlanStreamEvent }> {
  const events: PlanStreamEvent[] = [];
  const last = await client.plan(where, targetId, (e) => events.push(e));
  return { events, last };
}

const planned = (e: PlanStreamEvent): Extract<PlanStreamEvent, { t: 'planned' }> => {
  if (e.t !== 'planned') throw new Error(`esperado o plano: ${JSON.stringify(e).slice(0, 600)}`);
  return e;
};

async function commit(planId: string, confirmName: string | null = null, client = ed.deploy, where = at) {
  const events: CommitStreamEvent[] = [];
  const outcome = await client.commit(where, planId, confirmName, (e) => events.push(e));
  return { events, outcome };
}

/** Status HTTP de um pedido que o cliente transforma em erro. */
async function statusOf(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof DeployFailureError) return e.status;
    throw e;
  }
}

beforeAll(async () => {
  repo = tempRepo();
  projectDir = repo.addProject('demo');
  // capa escolhida pelo autor (Jogo › Tela de Título): a imagem da fixture — o `og:image` sai no site
  const pj = join(projectDir, 'project.json');
  const project = JSON.parse(readFileSync(pj, 'utf8')) as { assets: Record<string, { kind: string }>; cover?: unknown };
  const image = Object.entries(project.assets).find(([, a]) => a.kind === 'image')?.[0];
  project.cover = { image };
  writeFileSync(pj, JSON.stringify(project, null, 2));
  hosts = await fakeHosts();
  ed = await serveEditor({ repo, deploy: { context: () => hosts.ctx, now: () => clock } });
}, 120_000);

afterAll(async () => {
  await ed?.close();
  await hosts?.close();
  repo?.cleanup();
});

describe('contas de publicação (o token vai uma vez e nunca volta)', () => {
  it('conectar devolve só metadados; GET lista; o corpo da resposta não tem o token', async () => {
    expect(await ed.deploy.accounts()).toEqual([]);
    const meta = await ed.deploy.connect({ host: 'github', token: CANARY_TOKEN, owner: OWNER, repo: REPO });
    expect(meta).toMatchObject({
      account: `github:${OWNER}/${REPO}`,
      host: 'github',
      login: OWNER,
      repo: `${OWNER}/${REPO}`,
    });
    expect(meta.last4).toBe(CANARY_TOKEN.slice(-4));
    expect(JSON.stringify(meta)).not.toContain(CANARY_TOKEN.slice(0, 20));
    const list = await ed.deploy.accounts();
    expect(list.map((a) => a.account)).toEqual([`github:${OWNER}/${REPO}`]);
    // token clássico: recusado com a explicação (e o valor não volta)
    const classic = `ghp_${'A'.repeat(36)}`;
    try {
      await ed.deploy.connect({ host: 'github', token: classic, owner: OWNER, repo: REPO });
      throw new Error('devia recusar');
    } catch (e) {
      expect(e).toBeInstanceOf(DeployFailureError);
      const f = (e as DeployFailureError).failure;
      expect(f.code).toBe('token.classic');
      expect(f.whatToDo).toMatch(/fine-grained/);
      expect(JSON.stringify(f)).not.toContain(classic);
    }
    // escrita sem o cabeçalho do editor = 403; DELETE de conta inválida = 400
    const r = await fetch(`${ed.base}/__vnbobo/deploy/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ host: 'github', token: CANARY_TOKEN, owner: OWNER, repo: REPO }),
    });
    expect(r.status).toBe(403);
    const bad = await fetch(`${ed.base}/__vnbobo/deploy/accounts/nada`, {
      method: 'DELETE',
      headers: { 'x-vnbobo-editor': '1' },
    });
    expect(bad.status).toBe(400);
  });
});

describe('configurações (publish.json, dado não confiável)', () => {
  it('grava o publish.json validado; token colado = 422 sem eco; o registro (last) vem do disco', async () => {
    const s0 = await ed.deploy.settings(at);
    expect(s0).toMatchObject({ file: null, invalid: false, readOnly: false, vault: 'memory' });
    const saved = await ed.deploy.saveSettings(at, FILE);
    expect(saved.file?.default).toBe('gh');
    expect(readFileSync(join(projectDir, 'publish.json'), 'utf8')).toBe(serializePublishFile(saved.file!));
    // um token colado no arquivo: recusado SEM ecoar o valor
    const leaked = { ...FILE, targets: [{ ...GH, repo: CANARY_TOKEN }] } as unknown as PublishFile;
    try {
      await ed.deploy.saveSettings(at, leaked);
      throw new Error('devia recusar');
    } catch (e) {
      expect((e as DeployFailureError).status).toBe(422);
      expect(findCanary(JSON.stringify((e as DeployFailureError).failure))).toEqual([]);
    }
    // a página não inventa um `last`
    const forged = {
      ...FILE,
      targets: [{ ...GH, last: { at: '2026-01-01T00:00:00Z', files: 1, bytes: 1, buildJson: 'a'.repeat(64) } }],
    } as PublishFile;
    const s1 = await ed.deploy.saveSettings(at, forged);
    expect(s1.file?.targets[0]?.last).toBeUndefined();
    await ed.deploy.saveSettings(at, FILE);
    // exemplo somente leitura: não grava
    expect(await statusOf(ed.deploy.saveSettings({ root: 'fixture', id: 'minimal' }, FILE))).toBe(409);
  });
});

describe('plano → confirmação → envio (nunca sem confirmação)', () => {
  let firstPlanId = '';

  it('plano: gera o site com o endereço e o noindex do alvo e devolve SÓ o resumo, com o DESTINO real', async () => {
    const { events, last } = await plan();
    const p = planned(last);
    firstPlanId = p.planId;
    expect(p.planId).toMatch(/^[0-9a-f]{32}$/);
    expect(Date.parse(p.expiresAt) - clock).toBe(5 * 60_000);
    expect(events.some((e) => e.t === 'step' && e.step === 'prepare')).toBe(true);
    expect(events.some((e) => e.t === 'plan')).toBe(true);
    const s = p.summary;
    expect(s.destination).toMatchObject({
      kind: 'github-pages',
      host: 'github',
      owner: OWNER,
      repo: REPO,
      branch: 'main',
    });
    expect(s.siteUrl).toBe(SITE_URL);
    expect(s.hideFromSearch).toBe(true);
    expect(s.files.new).toBeGreaterThan(5);
    expect(s.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['public', 'history', 'rights']));
    // à página não vão as listas nem os dados do motorista
    expect(JSON.stringify(last)).not.toMatch(/driverData|finalFiles|"upload"/);
    // o site saiu com o endereço lembrado (Open Graph absoluto) e escondido dos buscadores
    const html = readFileSync(join(outDir(), 'index.html'), 'utf8');
    expect(html).toMatch(/<meta name="robots" content="noindex,nofollow"/);
    expect(html).toContain(`content="${SITE_URL}`);
    // nada foi enviado ainda
    expect(hosts.git.pushes).toHaveLength(0);
  }, 180_000);

  it('commit SEM Origin = 403; sem plano / planId inválido = 409; nada enviado', async () => {
    const url = `${ed.base}/__vnbobo/deploy/local/demo/commit`;
    const noOrigin = await fetch(url, {
      method: 'POST',
      headers: { 'x-vnbobo-editor': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ planId: firstPlanId }),
    });
    expect(noOrigin.status).toBe(403);
    const otherOrigin = await fetch(url, {
      method: 'POST',
      headers: { 'x-vnbobo-editor': '1', 'content-type': 'application/json', origin: 'http://127.0.0.1:1' },
      body: JSON.stringify({ planId: firstPlanId }),
    });
    expect(otherOrigin.status).toBe(403);
    expect(await statusOf(commit('0'.repeat(32)))).toBe(409);
    expect(await statusOf(commit('não-é-um-plano'))).toBe(409);
    expect(hosts.git.pushes).toHaveLength(0);
  });

  it('"Publicar agora" com o planId: envia, No ar ✓, grava o last; o mesmo planId de novo = 409', async () => {
    const { events, outcome } = await commit(firstPlanId);
    expect(outcome.ok, JSON.stringify(outcome.failure)).toBe(true);
    expect(outcome).toMatchObject({ targetId: 'gh', siteUrl: SITE_URL, live: true });
    expect(events.some((e) => e.type === 'done')).toBe(true);
    expect(events.at(-1)?.type).toBe('recorded');
    expect(hosts.git.pushes).toHaveLength(1);
    expect(await hosts.git.commitCount()).toBe(1);
    const file = JSON.parse(readFileSync(join(projectDir, 'publish.json'), 'utf8')) as PublishFile;
    const gh = file.targets.find((t) => t.id === 'gh')!;
    expect(gh.last?.commit).toBe(await hosts.git.head());
    expect(gh.last?.buildJson).toMatch(/^[0-9a-f]{64}$/);
    // `status`: livre e o último envio deste projeto (de outra janela, por exemplo)
    expect(await ed.deploy.status(at)).toMatchObject({
      busy: null,
      last: { targetId: 'gh', ok: true, siteUrl: SITE_URL, live: true },
    });
    // uso único
    expect(await statusOf(commit(firstPlanId))).toBe(409);
    expect(hosts.git.pushes).toHaveLength(1);
    // o index.html no repositório: og:image ABSOLUTO no endereço lembrado + noindex
    const tree = await hosts.git.listTree((await hosts.git.head())!);
    const idx = tree.entries.find((e) => e.path === 'index.html')!;
    const html = (await hosts.git.readObject(idx.sha))!.data.toString('utf8');
    expect(html).toMatch(/<meta name="robots" content="noindex,nofollow"/);
    expect(html).toContain(`<meta property="og:url" content="${SITE_URL}" />`);
    // a capa escolhida (beforeAll): `og:image` ABSOLUTO no endereço lembrado — a prévia do link sai com imagem já na 1ª
    expect(html).toMatch(new RegExp(`property="og:image" content="${SITE_URL.replace(/\./g, '\\.')}game/cover\\.`));
  }, 180_000);

  it('2ª publicação depois de editar 1 texto: ≤ 5 arquivos alterados e bytes na rede ≤ pedaço + build.json + retained.json + 10 KB', async () => {
    editFirstText(join(projectDir, 'chapters', 'demo', 'main.json'), ' (editado)');
    const p = planned((await plan()).last);
    const s = p.summary;
    expect(s.files.changed + s.files.new).toBeLessThanOrEqual(5);
    expect(s.files.removed).toBeLessThanOrEqual(1);
    const game = join(outDir(), 'game');
    const sizeOf = (rel: string): number => statSync(join(game, ...rel.split('/'))).size;
    const build = JSON.parse(readFileSync(join(game, 'build.json'), 'utf8')) as { sections: Record<string, string[]> };
    const chunks = Object.values(build.sections).flat();
    const biggestChunk = Math.max(...chunks.map(sizeOf));
    const budget = biggestChunk + sizeOf('build.json') + sizeOf('retained.json') + 10 * 1024;
    expect(s.bytesOnWire).toBeLessThanOrEqual(budget);
    const { outcome } = await commit(p.planId);
    expect(outcome.ok, JSON.stringify(outcome.failure)).toBe(true);
    const push = hosts.git.pushes.at(-1)!;
    expect(push.packBytes).toBeLessThanOrEqual(budget);
    expect(await hosts.git.commitCount()).toBe(1); // "o repositório guarda só esta versão"
    console.log(
      `[D2] 2ª publicação: ${s.files.changed} alterado(s), ${s.files.new} novo(s), ${s.files.removed} removido(s); ` +
        `na rede ${s.bytesOnWire} B (pack ${push.packBytes} B; orçamento ${budget} B)`,
    );
  }, 180_000);

  it('resumo VENCIDO = 409; site gerado de novo depois do resumo = 409', async () => {
    const p1 = planned((await plan()).last);
    clock += 5 * 60_000 + 1;
    expect(await statusOf(commit(p1.planId))).toBe(409);
    const p2 = planned((await plan()).last);
    // o site muda depois do resumo (outro "Gerar o site", um arquivo mexido…)
    const f = join(outDir(), 'game', 'build.json');
    const later = Date.now() / 1000 + 5;
    utimesSync(f, later, later);
    let failure: DeployFailureError | null = null;
    try {
      await commit(p2.planId);
    } catch (e) {
      failure = e as DeployFailureError;
    }
    expect(failure?.status).toBe(409);
    expect(failure?.failure.code).toBe('site.changed');
    expect(hosts.git.pushes).toHaveLength(2);
  }, 240_000);

  it('cabeça remota mudada (outro PC publicou depois do resumo) = 409, nada enviado', async () => {
    // "outro PC": outro servidor, outro projeto (mesmo repositório no GitHub)
    const other = tempRepo('vnbobo-d2-outro-');
    const dir = other.addProject('demo');
    writeFileSync(join(dir, 'publish.json'), serializePublishFile(FILE));
    const ed2 = await serveEditor({ repo: other, deploy: { context: () => hosts.ctx } });
    try {
      const mine = planned((await plan()).last);
      const theirs = planned((await plan('gh', ed2.deploy)).last);
      const r2 = await commit(theirs.planId, null, ed2.deploy);
      expect(r2.outcome.ok, JSON.stringify(r2.outcome.failure)).toBe(true);
      const pushes = hosts.git.pushes.length;
      let failure: DeployFailureError | null = null;
      try {
        await commit(mine.planId);
      } catch (e) {
        failure = e as DeployFailureError;
      }
      expect(failure?.status).toBe(409);
      expect(failure?.failure.code).toBe('remote.changed');
      expect(hosts.git.pushes.length).toBe(pushes);
    } finally {
      await ed2.close();
      other.cleanup();
    }
  }, 300_000);

  it('uma operação por site: um 2º plano AO MESMO TEMPO = 409', async () => {
    const first = plan();
    let second = 0;
    for (let i = 0; i < 200 && second === 0; i++) {
      const st = await ed.deploy.status(at);
      if (st.busy) second = await statusOf(plan());
      else await new Promise((d) => setTimeout(d, 10));
    }
    expect(second).toBe(409);
    planned((await first).last);
  }, 180_000);
});

describe('o registro do que foi ao ar (last) só vale no MESMO lugar', () => {
  it('trocar o repositório ou o domínio (mesmo id) tira o last; mudar só "Esconder dos buscadores" mantém', async () => {
    const dir = repo.addProject('troca-de-lugar');
    const where = { root: 'local' as const, id: 'troca-de-lugar' };
    const last = { at: '2026-10-19T12:11:09Z', commit: 'f'.repeat(40), files: 26, bytes: 9, buildJson: 'b'.repeat(64) };
    writeFileSync(join(dir, 'publish.json'), serializePublishFile({ ...FILE, targets: [{ ...GH, last }] }));
    const ghOf = (s: DeploySettings): GitHubPagesTarget =>
      s.file!.targets.find((t) => t.id === 'gh') as GitHubPagesTarget;
    // a página manda o alvo SEM o last (ela nunca o inventa); o MESMO lugar → o servidor recoloca o do disco
    const same = await ed.deploy.saveSettings(where, { ...FILE, hideFromSearch: false, targets: [GH] });
    expect(ghOf(same).last).toEqual(last);
    // outro repositório com o mesmo id: nunca foi publicado ali → sem last (o celular não mostra um QR que dá 404)
    const otherRepo = await ed.deploy.saveSettings(where, {
      ...FILE,
      targets: [
        {
          ...GH,
          repo: 'outro-repo',
          account: `github:${OWNER}/outro-repo`,
          siteUrl: `https://${OWNER}.github.io/outro-repo/`,
        },
      ],
    });
    expect(ghOf(otherRepo).repo).toBe('outro-repo');
    expect(ghOf(otherRepo).last).toBeUndefined();
    expect(latestPublished(otherRepo.file)).toBeNull();
    // de volta ao repositório de antes: o registro já saiu do disco (não volta sozinho)
    writeFileSync(join(dir, 'publish.json'), serializePublishFile({ ...FILE, targets: [{ ...GH, last }] }));
    // domínio próprio novo: outro endereço → sem last
    const domain = await ed.deploy.saveSettings(where, {
      ...FILE,
      targets: [{ ...GH, cname: 'jogos.exemplo.com', siteUrl: 'https://jogos.exemplo.com/' }],
    });
    expect(ghOf(domain).last).toBeUndefined();
    // outra branch (o mesmo repositório) também
    writeFileSync(join(dir, 'publish.json'), serializePublishFile({ ...FILE, targets: [{ ...GH, last }] }));
    const branch = await ed.deploy.saveSettings(where, { ...FILE, targets: [{ ...GH, branch: 'gh-pages' }] });
    expect(ghOf(branch).last).toBeUndefined();
  });
});

describe('destino que não está pronto neste PC (publish.json viaja com a pasta)', () => {
  it('conta fora do cofre deste PC → 409 "conecte a conta", sem gerar nem enviar', async () => {
    const dir = repo.addProject('de-outro-pc');
    const other: PublishFile = {
      ...FILE,
      targets: [{ ...GH, account: 'github:outra-pessoa/outro-jogo', owner: 'outra-pessoa', repo: 'outro-jogo' }],
    };
    writeFileSync(join(dir, 'publish.json'), serializePublishFile(other));
    const where = { root: 'local' as const, id: 'de-outro-pc' };
    const settings: DeploySettings = await ed.deploy.settings(where);
    expect(settings.file?.default).toBe('gh');
    expect(settings.accounts.some((a) => a.account === 'github:outra-pessoa/outro-jogo')).toBe(false);
    let failure: DeployFailureError | null = null;
    try {
      await plan('gh', ed.deploy, where);
    } catch (e) {
      failure = e as DeployFailureError;
    }
    expect(failure?.status).toBe(409);
    expect(failure?.failure.code).toBe('account.missing');
    expect(failure?.failure.whatToDo).toMatch(/Contas de publicação/);
    expect(existsSync(join(repo.root, 'local', 'dist', 'de-outro-pc'))).toBe(false);
  });
});

describe('pacotes locais pelo mesmo fluxo (plano → Publicar agora)', () => {
  it('.zip e pacote do itch.io: resumo LOCAL com o arquivo; o arquivo sai sem os retidos', async () => {
    for (const id of ['zip', 'itch'] as const) {
      const p = planned((await plan(id)).last);
      expect(p.summary.destination.host).toBe('local');
      expect(p.summary.destination.outFile).toMatch(id === 'zip' ? /demo\.zip$/ : /demo-itch\.zip$/);
      const { outcome } = await commit(p.planId);
      expect(outcome.ok, JSON.stringify(outcome.failure)).toBe(true);
      expect(outcome.output?.file).toBe(p.summary.destination.outFile);
      expect(existsSync(outcome.output!.file)).toBe(true);
    }
  }, 240_000);
});

describe('erros da hospedagem: frase em pt-BR e o que fazer', () => {
  async function scenario(
    github: Parameters<typeof fakeHosts>[0],
    expectCode: RegExp,
  ): Promise<{ message: string; whatToDo: string }> {
    const h = await fakeHosts(github);
    const r = tempRepo('vnbobo-d2-erro-');
    const dir = r.addProject('demo');
    writeFileSync(join(dir, 'publish.json'), serializePublishFile(FILE));
    const e2 = await serveEditor({ repo: r, deploy: { context: () => h.ctx } });
    try {
      await h.ctx.credentials.save(GH.account, CANARY_TOKEN, {
        account: GH.account,
        host: 'github',
        login: OWNER,
        repo: `${OWNER}/${REPO}`,
        last4: CANARY_TOKEN.slice(-4),
        expiresAt: null,
        scopesOk: true,
        problems: [],
        savedAt: new Date().toISOString(),
      });
      const last = (await plan('gh', e2.deploy)).last;
      if (last.t === 'failed') {
        expect(last.code).toMatch(expectCode);
        return last;
      }
      const { outcome } = await commit(planned(last).planId, null, e2.deploy);
      expect(outcome.ok).toBe(false);
      expect(outcome.failure?.code).toMatch(expectCode);
      return outcome.failure!;
    } finally {
      await e2.close();
      await h.close();
      r.cleanup();
    }
  }

  it('token vencido (401), Pages não ligado (403), repositório privado sem plano (422)', async () => {
    const expired = await scenario({ github: { failures: { 'GET /repos/{o}/{r}': 401 } } }, /^token\.invalid$/);
    expect(expired.message).toMatch(/recusou o token/);
    expect(expired.whatToDo.length).toBeGreaterThan(10);
    const pages = await scenario({ github: { failures: { 'POST /repos/{o}/{r}/pages': 403 } } }, /^pages\.notEnabled$/);
    expect(`${pages.message} ${pages.whatToDo}`).toMatch(/Pages/);
    expect(pages.whatToDo).toMatch(/settings\/pages|Settings/);
    const priv = await scenario({ github: { private: true } }, /^pages\.privatePlan$/);
    expect(`${priv.message} ${priv.whatToDo}`).toMatch(/público|Cloudflare/);
    for (const f of [expired, pages, priv])
      expect(`${f.message} ${f.whatToDo}`).not.toMatch(/Error:|undefined|\[object/);
  }, 300_000);
});

describe('canário (regra 3): o token não aparece em lugar nenhum', () => {
  it('respostas da rota, logs do servidor, publish.json, projeto, site e objetos git: 0 ocorrências', async () => {
    const all = [...ed.bodies, ...ed.logs, ...hosts.ctx.logs, JSON.stringify(hosts.ctx.events)].join('\n');
    expect(findCanary(all)).toEqual([]);
    expect(scanTreeForCanary(projectDir)).toEqual([]);
    expect(scanTreeForCanary(outDir())).toEqual([]);
    expect(scanTreeForCanary(join(repo.root, 'editor-cache'))).toEqual([]);
    expect(findCanary(await hosts.git.allObjectsContent())).toEqual([]);
    // o cofre (memória neste teste) é o ÚNICO lugar com o token
    expect(await hosts.ctx.credentials.read(GH.account)).toBe(CANARY_TOKEN);
    for (const name of readdirSync(projectDir)) expect(name).not.toMatch(/token|credential/i);
  });
});
