/**
 * CANÁRIO do D1 (PLANO_F7 regra 3; critério (c)): os 2 segredos SINTÉTICOS passam pelo fluxo inteiro de CADA alvo
 * contra as hospedagens falsas — com o cofre DPAPI REAL no Windows (pasta temporária) — e a varredura de TODAS as
 * saídas acha 0 ocorrências (texto, base64 nas 3 fases, hex, URL, UTF-16LE): eventos (o NDJSON da rota), logs,
 * mensagens de erro, o plano inteiro e os metadados, a pasta do site, a do cofre e a dos pacotes, os objetos do git
 * DESCOMPRIMIDOS, os `jwt` da sessão do Cloudflare, e argv + ambiente + stdout + stderr de cada PowerShell — também
 * num caso de "script quebrado" e com as falsas ECOANDO a credencial nos erros.
 */
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createCredentialStore, memoryStore, type ChildRecord } from '../src/credentials.ts';
import { driverFor } from '../src/driver.ts';
import { DeployError } from '../src/errors.ts';
import { createRedactor } from '../src/redact.ts';
import type { CredentialStore, DeployEvent, Redactor } from '../src/types.ts';
import {
  CANARY_OPAQUE,
  CANARY_SECRETS,
  CANARY_TOKEN,
  canaryForms,
  fakeCloudflare,
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  fakeVercel,
  findCanary,
  scanChildForCanary,
  scanTreeForCanary,
  testDeployContext,
} from '../testing/index.ts';
import { cleanTemps, githubTarget, makeSite, tempDir, write } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

afterAll(cleanTemps);

const WIN = process.platform === 'win32';

interface Harness {
  readonly redactor: Redactor;
  readonly store: CredentialStore;
  readonly vault: string;
  readonly children: ChildRecord[];
  readonly texts: string[];
}

function harness(): Harness {
  const redactor = createRedactor({ isolated: true });
  const vault = tempDir('vnbobo-canario-cofre-');
  const children: ChildRecord[] = [];
  const store = WIN
    ? createCredentialStore({ redactor, dir: vault, observeChild: (c) => void children.push(c) })
    : memoryStore(redactor);
  return { redactor, store, vault, children, texts: [] };
}

/** Varre tudo o que o harness juntou + pastas; `[]` = limpo. */
function sweep(h: Harness, dirs: readonly string[], extra: readonly (string | Uint8Array)[] = []): string[] {
  const found: string[] = [];
  for (const t of [...h.texts, ...extra])
    for (const hit of findCanary(t, CANARY_SECRETS)) found.push(`texto: ${hit.form}`);
  for (const d of [...dirs, h.vault])
    for (const f of scanTreeForCanary(d, CANARY_SECRETS)) found.push(`arquivo ${f.file}`);
  for (const c of h.children) for (const hit of scanChildForCanary(c, CANARY_SECRETS)) found.push(`filho ${hit.where}`);
  return found;
}

const keep = (h: Harness) => (e: DeployEvent) => void h.texts.push(JSON.stringify(e));

describe('canário — fluxos do D1 (regra 3)', () => {
  it('o redator troca os 2 segredos por [token] em TODAS as formas de canaryForms', () => {
    const r = createRedactor({ isolated: true });
    for (const s of CANARY_SECRETS) r.add(s);
    for (const s of CANARY_SECRETS)
      for (const n of canaryForms(s)) expect(findCanary(r.redact(`<${n.needle}>`)), n.form).toEqual([]);
  });

  it(`GitHub Pages: conectar → plano → envio → no ar, 2º envio, erros com a credencial ecoada (cofre ${WIN ? 'DPAPI real' : 'memória'})`, async () => {
    const h = harness();
    const git = await fakeGitRemote();
    const api = await fakeGitHub({ git, echoCredentials: true, tokenExpiresAt: '2026-11-30T00:00:00Z' });
    const live = await fakeLiveSite({ from: git });
    try {
      const ctx = testDeployContext({ github: api, git, credentials: h.store, redactor: h.redactor });
      const gh = driverFor('github-pages');
      const site = makeSite(join(tempDir(), 'site')).dir;
      const input = {
        target: githubTarget(git.owner, git.repo, `${live.url}/`),
        projectId: 't',
        siteDir: site,
        hideFromSearch: true,
      };
      const meta = await gh.connect?.({ token: CANARY_TOKEN, owner: git.owner, repo: git.repo }, ctx);
      h.texts.push(JSON.stringify(meta), JSON.stringify(await h.store.list()));
      const plan = await gh.plan(input, ctx);
      h.texts.push(JSON.stringify(plan));
      const res = await gh.commit(plan, input, ctx, keep(h));
      h.texts.push(JSON.stringify(res));
      write(site, 'game/chapters/cap1/sec0.0.json', '{"v":2}');
      const plan2 = await gh.plan(input, ctx);
      await gh.commit(plan2, input, ctx, keep(h));
      // erros com a credencial ECOADA pela hospedagem
      await api.close();
      const api2 = await fakeGitHub({ git, echoCredentials: true, failures: { 'GET /repos/{o}/{r}/pages': 500 } });
      const ctx2 = testDeployContext({ github: api2, git, credentials: h.store, redactor: h.redactor });
      const e = (await gh.plan(input, ctx2).catch((x: unknown) => x)) as DeployError;
      expect(e).toBeInstanceOf(DeployError);
      expect(e.message).toContain('recebido');
      h.texts.push(e.message, e.whatToDo, ...ctx.logs, ...ctx2.logs);
      await api2.close();
      const objects = await git.allObjectsContent();
      expect(objects.length).toBeGreaterThan(1000);
      expect(sweep(h, [site], [objects])).toEqual([]);
      if (WIN) expect(h.children.length).toBeGreaterThanOrEqual(4);
    } finally {
      await Promise.all([git.close(), live.close()]);
    }
  }, 120_000);

  it.skipIf(!WIN)(
    'cofre com o script QUEBRADO no meio do fluxo: o plano falha com frase clara e nenhuma saída tem o segredo',
    async () => {
      const redactor = createRedactor({ isolated: true });
      const vault = tempDir('vnbobo-canario-cofre-');
      const children: ChildRecord[] = [];
      const good = createCredentialStore({ redactor, dir: vault });
      await good.save('github:fulano-teste/jogo-teste', CANARY_TOKEN, {
        account: 'github:fulano-teste/jogo-teste',
        host: 'github',
        login: 'fulano-teste',
        last4: 'xxxx',
        expiresAt: null,
        scopesOk: true,
        problems: [],
        savedAt: '2026-10-17T00:00:00.000Z',
      });
      const broken = createCredentialStore({
        redactor,
        dir: vault,
        testScripts: {
          unprotect: '$x = [Console]::In.ReadToEnd(); [Console]::Error.Write($x); [Console]::Out.Write($x); exit 7',
        },
        observeChild: (c) => void children.push(c),
      });
      const git = await fakeGitRemote({ backend: 'js' });
      const api = await fakeGitHub({ git });
      try {
        const ctx = testDeployContext({ github: api, git, credentials: broken, redactor });
        const site = makeSite(join(tempDir(), 'site')).dir;
        const e = (await driverFor('github-pages')
          .plan(
            {
              target: githubTarget(git.owner, git.repo, 'https://x.github.io/y/'),
              projectId: 't',
              siteDir: site,
              hideFromSearch: true,
            },
            ctx,
          )
          .catch((x: unknown) => x)) as DeployError;
        expect(e.code).toBe('vault.unreadable');
        expect(children).toHaveLength(1);
        expect(children[0]?.code).toBe(7);
        expect(children[0]?.stderr.length).toBeGreaterThan(100); // ecoou a entrada (mascarada) inteira
        expect(scanChildForCanary(children[0] as ChildRecord, CANARY_SECRETS)).toEqual([]);
        expect(findCanary(`${e.message} ${e.whatToDo} ${ctx.logs.join(' ')}`, CANARY_SECRETS)).toEqual([]);
        expect(scanTreeForCanary(vault, CANARY_SECRETS)).toEqual([]);
        expect(api.restCalls).toBe(0);
      } finally {
        await Promise.all([git.close(), api.close()]);
      }
    },
    60_000,
  );

  it('Cloudflare (com o jwt da sessão) e Vercel com o segredo OPACO; itch e .zip: 0 ocorrências', async () => {
    const h = harness();
    const cfHost = await fakeCloudflare({ token: CANARY_OPAQUE });
    const vcHost = await fakeVercel({ token: CANARY_OPAQUE });
    const out = tempDir('vnbobo-canario-pacotes-');
    try {
      const ctx = testDeployContext({ cloudflare: cfHost, vercel: vcHost, credentials: h.store, redactor: h.redactor });
      const site = makeSite(join(tempDir(), 'site')).dir;
      const cf = driverFor('cloudflare-workers');
      await cf.connect?.({ token: CANARY_OPAQUE }, ctx);
      const cfInput = {
        target: {
          id: 'cf',
          kind: 'cloudflare-workers' as const,
          account: `cloudflare:${cfHost.accountId}` as const,
          script: 'jogo',
          siteUrl: cfHost.siteUrl('jogo'),
        },
        projectId: 't',
        siteDir: site,
        hideFromSearch: true,
      };
      const p1 = await cf.plan(cfInput, ctx);
      h.texts.push(JSON.stringify(p1), JSON.stringify(await cf.commit(p1, cfInput, ctx, keep(h))));
      const vc = driverFor('vercel');
      await vc.connect?.({ token: CANARY_OPAQUE }, ctx);
      const vcInput = {
        target: {
          id: 'vc',
          kind: 'vercel' as const,
          account: 'vercel:fulano-teste' as const,
          project: 'jogo',
          siteUrl: vcHost.siteUrl('jogo'),
        },
        projectId: 't',
        siteDir: site,
        hideFromSearch: true,
      };
      const p2 = await vc.plan(vcInput, ctx);
      h.texts.push(JSON.stringify(p2), JSON.stringify(await vc.commit(p2, vcInput, ctx, keep(h))));
      for (const kind of ['itch-zip', 'zip'] as const) {
        const d = driverFor(kind);
        const input = {
          target: { id: kind === 'zip' ? 'zip' : 'itch', kind } as never,
          projectId: 't',
          siteDir: site,
          hideFromSearch: true,
          outFile: join(out, `${kind}.zip`),
        };
        const p = await d.plan(input, ctx);
        h.texts.push(JSON.stringify(p), JSON.stringify(await d.commit(p, input, ctx, keep(h))));
      }
      h.texts.push(...ctx.logs, JSON.stringify(await h.store.list()));
      expect(sweep(h, [site, out])).toEqual([]);
      // os jwt da sessão/conclusão do Cloudflare também nunca saem
      expect(cfHost.issuedJwts.length).toBeGreaterThan(0);
      const all = h.texts.join('\n');
      for (const jwt of cfHost.issuedJwts) expect(all.includes(jwt)).toBe(false);
    } finally {
      await Promise.all([cfHost.close(), vcHost.close()]);
    }
  }, 120_000);
});
