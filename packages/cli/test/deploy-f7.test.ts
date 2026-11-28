/**
 * F7 B1 marco 2 — `vnbobo deploy` contra as hospedagens FALSAS do D1 (`@vnbobo/deploy/testing`: GitHub REST + receptor
 * git em 127.0.0.1, token SINTÉTICO — o canário). Nenhuma rede nem token de verdade (PLANO_F7 regra 2).
 *
 * Prova: `--yes` com `VNBOBO_GITHUB_TOKEN` publica e a variável SAI do ambiente antes de qualquer trabalho; `--yes`
 * sem a variável recusa (o cofre não abre); sem `--yes` e sem TTY recusa antes de construir; com TTY falso a pergunta
 * aparece, "n"/Enter não enviam nada e "s" publica; o cofre só abre no modo interativo sem a variável; destino "de
 * fora" pede o nome digitado (e `--yes` recusa); `last` no publish.json + a cópia publicada no cache (a retenção da
 * reconstrução seguinte usa); a 2ª publicação depois de mudar 1 slide só manda o que mudou e o pedaço da versão no ar
 * fica; canário em TUDO o que sai (terminal, publish.json, pastas do site e do cache, objetos git, ambiente dos filhos).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLiveClient,
  driverFor,
  memoryStore,
  publishedCopyRelPath,
  validatePublishFile,
  type CredentialStore,
  type GitHubPagesTarget,
  type Redactor,
} from '@vnbobo/deploy';
import {
  CANARY_TOKEN,
  fakeCloudflare,
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  findCanary,
  scanChildForCanary,
  scanTreeForCanary,
  testDeployContext,
  type FakeGitHub,
  type FakeGitRemote,
  type FakeHost,
  type TestDeployContext,
} from '@vnbobo/deploy/testing';
import { playerBuildEnv } from '../src/commands/build.ts';
import { DEPLOY_COMMAND, TOKEN_ENV, deployCommand, isYes, takeTokensFromEnv } from '../src/commands/deploy.ts';
import { main } from '../src/index.ts';
import {
  NOW,
  bigSection,
  capture,
  cleanupRoots,
  editSlideText,
  makeWorld,
  readJson,
  writePublishJson,
  type World,
} from './f7-world.ts';

// servidores locais e builds de verdade numa máquina compartilhada
vi.setConfig({ testTimeout: 120_000 });

afterAll(cleanupRoots);

interface Rig {
  w: World;
  git: FakeGitRemote;
  api: FakeGitHub;
  live: FakeHost;
  ctx: TestDeployContext;
  siteUrl: string;
  close(): Promise<void>;
}

const rigs: Rig[] = [];
afterEach(async () => {
  for (const r of rigs.splice(0)) await r.close();
});

/** Projeto sintético (60 slides = 2 pedaços) + GitHub falso + publish.json com o alvo `gh`. */
async function rig(): Promise<Rig> {
  const w = makeWorld();
  bigSection(w.dir, 60);
  const git = await fakeGitRemote({ backend: 'js' });
  const api = await fakeGitHub({ git });
  const live = await fakeLiveSite({ from: git });
  const siteUrl = `https://${git.owner}.github.io/${git.repo}/`;
  const base = testDeployContext({ github: api, git });
  // o endereço https do publish.json é servido pelo site falso (em teste o cliente "no ar" só fala com 127.0.0.1)
  const lc = createLiveClient();
  const ctx: TestDeployContext = {
    ...base,
    live: { get: (u, o) => lc.get(u.startsWith(siteUrl) ? `${live.url}/${u.slice(siteUrl.length)}` : u, o) },
  };
  writePublishJson(w.dir, {
    version: 1,
    default: 'gh',
    hideFromSearch: true,
    targets: [
      {
        id: 'gh',
        kind: 'github-pages',
        account: `github:${git.owner}/${git.repo}`,
        owner: git.owner,
        repo: git.repo,
        branch: git.branch,
        mode: 'branch',
        history: 'current-only',
        siteUrl,
      },
      { id: 'zip', kind: 'zip' },
    ],
  });
  const r: Rig = {
    w,
    git,
    api,
    live,
    ctx,
    siteUrl,
    async close() {
      await Promise.all([git.close(), api.close(), live.close()]);
    },
  };
  rigs.push(r);
  return r;
}

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });
const tokenEnv = (): Record<string, string | undefined> => ({ [TOKEN_ENV.github]: CANARY_TOKEN, OUTRA: 'fica' });

/** Pergunta falsa: devolve as respostas em ordem e guarda as perguntas. */
function asker(...answers: string[]): ((q: string) => Promise<string>) & { asked: string[] } {
  const asked: string[] = [];
  const f = async (q: string): Promise<string> => {
    asked.push(q);
    return answers.shift() ?? '';
  };
  return Object.assign(f, { asked });
}

/** Varredura do canário em tudo o que este fluxo produz. */
async function noCanaryAnywhere(r: Rig, ...texts: string[]): Promise<void> {
  for (const t of texts) expect(findCanary(t)).toEqual([]);
  expect(findCanary(r.ctx.logs.join('\n'))).toEqual([]);
  expect(findCanary(JSON.stringify(r.ctx.events))).toEqual([]);
  expect(scanTreeForCanary(r.w.root)).toEqual([]); // projeto (publish.json), site, cache (cópia publicada, pedaços)
  expect(findCanary(await r.git.allObjectsContent())).toEqual([]); // objetos git DESCOMPRIMIDOS
}

describe('vnbobo deploy --yes (CI): token SÓ pela variável, que sai do ambiente', () => {
  it('publica no GitHub falso: DESTINO no resumo, No ar ✓, last no publish.json, cópia publicada; canário 0', async () => {
    const r = await rig();
    const env: Record<string, string | undefined> = {
      ...tokenEnv(),
      VNBOBO_OUTRO_TOKEN: 'segredo-de-outra-hospedagem-123',
    };
    const io = capture();
    const code = await deployCommand('minimal', io, { yes: true, env, build: build(r.w), context: r.ctx });
    expect(code, io.text()).toBe(0);
    // a variável saiu do ambiente (as outras ficam); qualquer VNBOBO_*_TOKEN também sai
    expect(env).not.toHaveProperty(TOKEN_ENV.github);
    expect(env).not.toHaveProperty('VNBOBO_OUTRO_TOKEN');
    expect(env['OUTRA']).toBe('fica');
    const text = io.text();
    expect(text).toContain(
      `DESTINO: GitHub Pages · conta ${r.git.owner} · repositório ${r.git.owner}/${r.git.repo} (branch main)`,
    );
    expect(text).toContain(`Endereço: ${r.siteUrl}`);
    expect(text).toContain('Buscadores: escondido (noindex)');
    expect(text).toContain('--yes: publicando sem perguntar.');
    expect(text).toContain(`No ar ✓ ${r.siteUrl}`);
    expect(text).toMatch(/Conta: fulano-teste \(token …[A-Za-z0-9_]{4}\)/);
    expect(await r.git.commitCount()).toBe(1);
    // last no publish.json (validado de novo) e a cópia do build.json publicado no cache do build
    const site = join(r.w.paths.dist, 'minimal');
    const buildJson = readFileSync(join(site, 'game', 'build.json'));
    const pf = validatePublishFile(readJson(join(r.w.dir, 'publish.json')));
    if (!pf.ok) throw new Error('publish.json inválido depois de publicar');
    const gh = pf.value.targets.find((t) => t.id === 'gh');
    expect(gh?.last?.buildJson).toBe(createHash('sha256').update(buildJson).digest('hex'));
    expect(gh?.last?.commit).toBe(await r.git.head());
    const copy = join(r.w.cacheDir, ...publishedCopyRelPath('minimal', 'gh').split('/'));
    expect(readFileSync(copy).equals(buildJson)).toBe(true);
    // o site saiu com o endereço e o noindex DESTE alvo
    expect(readFileSync(join(site, 'index.html'), 'utf8')).toContain(
      `<meta property="og:url" content="${r.siteUrl}" />`,
    );
    await noCanaryAnywhere(r, text, readFileSync(join(r.w.dir, 'publish.json'), 'utf8'));
  });

  it('padrão = process.env: depois da leitura a variável NÃO está mais lá; filhos com ambiente mínimo', async () => {
    const r = await rig();
    const prev = process.env[TOKEN_ENV.github];
    process.env[TOKEN_ENV.github] = CANARY_TOKEN;
    try {
      // antes de apagar: o ambiente do `vite build` do player NÃO leva o token (lista fechada)
      const child = playerBuildEnv(process.env);
      expect(scanChildForCanary({ argv: ['node', 'vite.js', 'build'], env: child })).toEqual([]);
      expect(child['NODE_ENV']).toBe('production');
      const io = capture();
      expect(await deployCommand('minimal', io, { yes: true, build: build(r.w), context: r.ctx })).toBe(0);
      expect(process.env[TOKEN_ENV.github]).toBeUndefined();
      expect(Object.keys(process.env).some((k) => /^VNBOBO_[A-Z0-9]+_TOKEN$/i.test(k))).toBe(false);
      expect(findCanary(JSON.stringify(process.env))).toEqual([]);
      await noCanaryAnywhere(r, io.text());
    } finally {
      if (prev === undefined) delete process.env[TOKEN_ENV.github];
      else process.env[TOKEN_ENV.github] = prev;
    }
  });

  it('--yes SEM a variável: recusa antes de construir; o cofre NÃO é aberto; nenhuma chamada à hospedagem', async () => {
    const r = await rig();
    let vaultOpened = 0;
    const io = capture();
    const code = await deployCommand('minimal', io, {
      yes: true,
      env: {},
      build: build(r.w),
      context: r.ctx,
      openVault: () => {
        vaultOpened++;
        return memoryStore();
      },
    });
    expect(code).toBe(1);
    expect(io.text()).toMatch(/com --yes o token vem da variável VNBOBO_GITHUB_TOKEN/);
    expect(vaultOpened).toBe(0);
    expect(r.api.restCalls).toBe(0);
    expect(existsSync(join(r.w.paths.dist, 'minimal'))).toBe(false);
  });

  it('--yes com destino que tem conteúdo de FORA do VNbobo: recusa (pede a confirmação digitada sem --yes)', async () => {
    const r = await rig();
    await seedForeign(r);
    const io = capture();
    const code = await deployCommand('minimal', io, { yes: true, env: tokenEnv(), build: build(r.w), context: r.ctx });
    expect(code).toBe(1);
    expect(io.text()).toMatch(/com --yes isso é recusado.*digite "jogo-teste"/);
    expect(r.git.pushes.filter((p) => p.ok)).toHaveLength(1); // só o conteúdo "de fora"
  });
});

describe('vnbobo deploy interativo: a pergunta só com terminal', () => {
  it('sem --yes e SEM TTY: recusa antes de construir ou falar com a hospedagem', async () => {
    const r = await rig();
    const io = capture();
    const code = await deployCommand('minimal', io, {
      isTTY: false,
      env: tokenEnv(),
      build: build(r.w),
      context: r.ctx,
    });
    expect(code).toBe(1);
    expect(io.text()).toMatch(/sem terminal interativo para confirmar — nada foi publicado/);
    expect(r.api.restCalls).toBe(0);
    expect(existsSync(join(r.w.paths.dist, 'minimal'))).toBe(false);
  });

  it('TTY falso: o resumo com o DESTINO aparece e "n" (e Enter) NÃO envia nada', async () => {
    const r = await rig();
    for (const answer of ['n', '', 'talvez']) {
      const ask = asker(answer);
      const io = capture();
      const code = await deployCommand('minimal', io, {
        isTTY: true,
        ask,
        env: tokenEnv(),
        build: build(r.w),
        context: r.ctx,
      });
      expect(code, answer).toBe(1);
      expect(ask.asked).toEqual(['Publicar agora? [s/N] ']);
      expect(io.text()).toContain('DESTINO: GitHub Pages · conta fulano-teste');
      expect(io.text()).toContain('Cancelado: nada foi enviado.');
    }
    expect(await r.git.head()).toBeNull();
    expect(r.git.pushes).toHaveLength(0);
    expect(r.api.pages).toBeFalsy(); // o Pages nem foi ligado
    const pf = readJson<{ targets: { last?: unknown }[] }>(join(r.w.dir, 'publish.json'));
    expect(pf.targets[0]?.last).toBeUndefined();
    await noCanaryAnywhere(r);
  });

  it('TTY falso + "s" SEM a variável: o cofre abre (só aqui) e publica com a conta dele', async () => {
    const r = await rig();
    // a conta já conectada NESTE PC (o cofre — aqui um cofre na memória no lugar do DPAPI)
    const vault = memoryStore(r.ctx.redactor);
    await driverFor('github-pages').connect?.(
      { token: CANARY_TOKEN, owner: r.git.owner, repo: r.git.repo },
      { ...r.ctx, credentials: vault },
    );
    let opened = 0;
    const openVault = (red: Redactor): CredentialStore => {
      opened++;
      expect(red).toBe(r.ctx.redactor);
      return vault;
    };
    const io = capture();
    const ask = asker('s');
    const code = await deployCommand('minimal', io, {
      isTTY: true,
      ask,
      env: {},
      openVault,
      build: build(r.w),
      context: r.ctx,
    });
    expect(code, io.text()).toBe(0);
    expect(opened).toBe(1);
    expect(io.text()).toContain(`No ar ✓ ${r.siteUrl}`);
    expect(await r.git.commitCount()).toBe(1);
    await noCanaryAnywhere(r, io.text());
  });

  it('cofre sem a conta: "conecte a conta" + a dica da variável; nada enviado', async () => {
    const r = await rig();
    const io = capture();
    const code = await deployCommand('minimal', io, {
      isTTY: true,
      ask: asker('s'),
      env: {},
      openVault: () => memoryStore(),
      build: build(r.w),
      context: r.ctx,
    });
    expect(code).toBe(1);
    expect(io.text()).toMatch(/não está conectada neste computador/);
    expect(io.text()).toMatch(/Ou defina VNBOBO_GITHUB_TOKEN só para este comando/);
    expect(r.git.pushes).toHaveLength(0);
  });

  it('destino com conteúdo de FORA: só publica digitando o nome; outra coisa cancela', async () => {
    const r = await rig();
    await seedForeign(r);
    const wrong = asker('jogo');
    const io1 = capture();
    expect(
      await deployCommand('minimal', io1, {
        isTTY: true,
        ask: wrong,
        env: tokenEnv(),
        build: build(r.w),
        context: r.ctx,
      }),
    ).toBe(1);
    expect(wrong.asked).toEqual(['Para substituir, digite "jogo-teste" (outra coisa cancela): ']);
    expect(io1.text()).toMatch(/ATENÇÃO: o destino tem \d+ arquivo\(s\) que não são de um site do VNbobo/);
    const right = asker('jogo-teste');
    const io2 = capture();
    expect(
      await deployCommand('minimal', io2, {
        isTTY: true,
        ask: right,
        env: tokenEnv(),
        build: build(r.w),
        context: r.ctx,
      }),
    ).toBe(0);
    expect(io2.text()).toContain('No ar ✓');
  });
});

describe('republicar: só o que mudou vai, e o pedaço da versão no ar fica', () => {
  it('2ª publicação depois de mudar 1 slide: 1 pedaço novo + build.json + retained.json; 0 removido', async () => {
    const r = await rig();
    expect(
      await deployCommand('minimal', capture(), { yes: true, env: tokenEnv(), build: build(r.w), context: r.ctx }),
    ).toBe(0);
    const site = join(r.w.paths.dist, 'minimal');
    const v1 = readJson<{ sections: Record<string, string[]> }>(join(site, 'game', 'build.json'));
    editSlideText(r.w.dir, 55, 'fala nova');
    const io = capture();
    expect(await deployCommand('minimal', io, { yes: true, env: tokenEnv(), build: build(r.w), context: r.ctx })).toBe(
      0,
    );
    expect(io.text()).toMatch(/Arquivos: 1 novo\(s\), 2 alterado\(s\), 0 removido\(s\)/);
    expect(io.text()).toMatch(/1 pedaço\(s\) da versão publicada mantidos/);
    const v2 = readJson<{ sections: Record<string, string[]> }>(join(site, 'game', 'build.json'));
    const old = Object.values(v1.sections)
      .flat()
      .find((f) => !Object.values(v2.sections).flat().includes(f))!;
    const tree = await r.git.listTree((await r.git.head()) as string);
    expect(tree.entries.some((e) => e.path === `game/${old}`)).toBe(true); // o da versão anterior continua no ar
    expect(readJson<{ files: string[] }>(join(site, 'game', 'retained.json')).files).toEqual([old]);
    expect(await r.git.commitCount()).toBe(1); // "só a versão atual": commit sem pai
    await noCanaryAnywhere(r, io.text());
  });
});

describe('outra hospedagem pelo mesmo comando', () => {
  it('Cloudflare (Workers) com VNBOBO_CLOUDFLARE_TOKEN: a conta do publish.json, No ar ✓; 2ª sem mudança = 0 arquivos', async () => {
    const w = makeWorld();
    const cf = await fakeCloudflare();
    try {
      const ctx = testDeployContext({ cloudflare: cf });
      writePublishJson(w.dir, {
        version: 1,
        default: 'cf',
        targets: [
          {
            id: 'cf',
            kind: 'cloudflare-workers',
            account: `cloudflare:${cf.accountId}`,
            script: 'jogo-teste',
            siteUrl: 'https://jogo-teste.fulano-teste.workers.dev/',
          },
        ],
      });
      const env = { [TOKEN_ENV.cloudflare]: CANARY_TOKEN };
      const io = capture();
      expect(await deployCommand('minimal', io, { yes: true, env, build: build(w), context: ctx }), io.text()).toBe(0);
      expect(env).toEqual({});
      expect(io.text()).toContain(
        `DESTINO: Cloudflare (Workers) · conta Conta de teste (${cf.accountId}) · script jogo-teste`,
      );
      expect(io.text()).toContain('No ar ✓');
      const first = cf.uploadedFiles;
      expect(first).toBeGreaterThan(0);
      const io2 = capture();
      expect(
        await deployCommand('minimal', io2, {
          yes: true,
          env: { [TOKEN_ENV.cloudflare]: CANARY_TOKEN },
          build: build(w),
          context: ctx,
        }),
      ).toBe(0);
      expect(cf.uploadedFiles - first).toBe(0);
      for (const t of [io.text(), io2.text(), ctx.logs.join('\n'), JSON.stringify(ctx.events)])
        expect(findCanary(t)).toEqual([]);
      for (const jwt of cf.issuedJwts) expect(`${io.text()}${io2.text()}`).not.toContain(jwt);
      expect(scanTreeForCanary(w.root)).toEqual([]);
    } finally {
      await cf.close();
    }
  });
});

describe('erros e o despachante', () => {
  it('token recusado pela hospedagem (401): mensagem + o que fazer, redigidos; código 1', async () => {
    const r = await rig();
    const io = capture();
    const wrongToken = `${CANARY_TOKEN.slice(0, -4)}XXXX`; // outro token (a falsa só aceita o canário)
    const env = { [TOKEN_ENV.github]: wrongToken };
    const code = await deployCommand('minimal', io, { yes: true, env, build: build(r.w), context: r.ctx });
    expect(code).toBe(1);
    expect(io.text()).toMatch(/^Erro: /m);
    expect(io.text()).toMatch(/O que fazer: /);
    expect(io.text()).not.toContain(wrongToken.slice(12, 40));
    expect(env[TOKEN_ENV.github]).toBeUndefined();
    expect(r.git.pushes).toHaveLength(0);
  });

  it('sem publish.json válido / alvo inexistente / projeto inexistente: código 1 com a explicação', async () => {
    const r = await rig();
    const io1 = capture();
    expect(
      await deployCommand('minimal', io1, {
        yes: true,
        env: tokenEnv(),
        target: 'vc',
        build: build(r.w),
        context: r.ctx,
      }),
    ).toBe(1);
    expect(io1.text()).toMatch(/o alvo "vc" não existe no publish\.json[\s\S]*Alvos: gh \(github-pages\), zip \(zip\)/);
    writePublishJson(r.w.dir, '{ quebrado');
    const io2 = capture();
    expect(await deployCommand('minimal', io2, { yes: true, env: tokenEnv(), build: build(r.w), context: r.ctx })).toBe(
      1,
    );
    expect(io2.text()).toMatch(/sem um publish\.json válido/);
    const io3 = capture();
    expect(await deployCommand('nao-existe', io3, { yes: true, env: tokenEnv(), build: build(r.w) })).toBe(1);
    expect(io3.text()).toMatch(/projeto não encontrado/);
    expect(r.api.restCalls).toBe(0);
  });

  it('--target zip: pacote local (sem conta e sem pergunta com --yes)', async () => {
    const r = await rig();
    const io = capture();
    const out = join(r.w.root, 'saida', 'jogo.zip');
    expect(
      await deployCommand('minimal', io, {
        yes: true,
        env: {},
        target: 'zip',
        outFile: out,
        build: build(r.w),
        context: r.ctx,
      }),
    ).toBe(0);
    expect(io.text()).toContain('DESTINO: arquivo .zip em');
    expect(io.text()).toMatch(/Arquivo: .*jogo\.zip \(\d+ arquivo\(s\), .*sha256 [0-9a-f]{64}\)/);
    expect(existsSync(out)).toBe(true);
    expect(r.api.restCalls).toBe(0);
  });

  it('despachante: main com DEPLOY_COMMAND (uso errado = 2; nunca há opção --token)', async () => {
    const io = capture();
    expect(await main(['deploy'], io, [DEPLOY_COMMAND])).toBe(2);
    expect(await main(['deploy', 'x', '--token', 'abc'], capture(), [DEPLOY_COMMAND])).toBe(2);
    expect(Object.keys(DEPLOY_COMMAND.options)).toEqual(['target', 'yes']);
    expect(isYes('S')).toBe(true);
    expect(isYes('sim')).toBe(true);
    expect(isYes('')).toBe(false);
    expect(isYes('não')).toBe(false);
  });

  it('takeTokensFromEnv: lê uma vez, apaga, registra no redator; variável vazia também sai', () => {
    const added: string[] = [];
    const red = { add: (s: string) => void added.push(s), redact: (t: string) => t };
    const env: Record<string, string | undefined> = {
      VNBOBO_GITHUB_TOKEN: `  ${CANARY_TOKEN}  `,
      VNBOBO_VERCEL_TOKEN: '',
      VNBOBO_XYZ_TOKEN: 'outro-segredo-qualquer-123',
      PATH: 'C:\\x',
    };
    expect(takeTokensFromEnv(env, red)).toEqual({ github: CANARY_TOKEN });
    expect(env).toEqual({ PATH: 'C:\\x' });
    expect(added).toEqual([CANARY_TOKEN, 'outro-segredo-qualquer-123']);
    expect(takeTokensFromEnv(env, red)).toEqual({}); // 2ª leitura: nada
  });
});

/** O repositório recebe um conteúdo que NÃO é de um site do VNbobo (outro `build.json`), pelo motorista do D1. */
async function seedForeign(r: Rig): Promise<void> {
  const gh = driverFor('github-pages');
  await gh.connect?.({ token: CANARY_TOKEN, owner: r.git.owner, repo: r.git.repo }, r.ctx);
  const other = join(r.w.root, 'outro-site');
  mkdirSync(join(other, 'game'), { recursive: true });
  writeFileSync(join(other, 'index.html'), '<!doctype html><title>outro</title>');
  writeFileSync(join(other, 'README.md'), 'outro site, não é do VNbobo');
  writeFileSync(join(other, 'game', 'build.json'), '{"format":"outra-coisa"}');
  const target: GitHubPagesTarget = {
    id: 'gh',
    kind: 'github-pages',
    account: `github:${r.git.owner}/${r.git.repo}`,
    owner: r.git.owner,
    repo: r.git.repo,
    branch: 'main',
    mode: 'branch',
    history: 'current-only',
    siteUrl: r.siteUrl,
  };
  const input = { target, projectId: 'outro', siteDir: other, hideFromSearch: true };
  const plan = await gh.plan(input, r.ctx);
  await gh.commit(plan, input, r.ctx, () => {});
}
