/**
 * `testDeployContext` — o `DeployContext` dos testes e roteiros (B1 marco 2, D2, AC1): transportes PRESOS às
 * hospedagens falsas (`loopbackBase`), cofre na memória (ou o que o teste passar), espera instantânea e CONTADA, log
 * guardado (já redigido) e a conferência "no ar" sem credencial (em teste ela só fala com `127.0.0.1`; os endereços
 * públicos que a hospedagem dá — `https://<script>.<subdomínio>.workers.dev/`, `https://<projeto>.vercel.app/` — são
 * servidos pela falsa correspondente, `resolveLive`).
 *
 * D1 (marco 1, 17/10/2026).
 */
import type { DeployContext } from '../src/driver.ts';
import { memoryStore } from '../src/credentials.ts';
import { createRedactor } from '../src/redact.ts';
import { createLiveClient, createTransport } from '../src/transport.ts';
import type { CredentialStore, DeployEvent, HostId, Redactor } from '../src/types.ts';
import type { FakeCloudflare } from './fake-cloudflare.ts';
import type { FakeGitRemote } from './fake-git.ts';
import type { FakeGitHub } from './fake-github.ts';
import type { FakeVercel } from './fake-vercel.ts';

export interface TestDeployContextOptions {
  readonly github?: FakeGitHub;
  readonly git?: FakeGitRemote;
  readonly cloudflare?: FakeCloudflare;
  readonly vercel?: FakeVercel;
  readonly credentials?: CredentialStore;
  readonly redactor?: Redactor;
  readonly now?: () => Date;
}

export interface TestDeployContext extends DeployContext {
  /** Mensagens do `log` (já redigidas). */
  readonly logs: string[];
  /** Cada espera pedida (ms) — a espera do Pages é contada aqui. */
  readonly sleeps: number[];
  /** Eventos recebidos por `collect` (NDJSON da rota). */
  readonly events: DeployEvent[];
  /** `onEvent` que guarda em `events`. */
  readonly collect: (e: DeployEvent) => void;
}

export function testDeployContext(options: TestDeployContextOptions = {}): TestDeployContext {
  const redactor = options.redactor ?? createRedactor();
  const logs: string[] = [];
  const sleeps: number[] = [];
  const events: DeployEvent[] = [];
  const bases: Partial<Record<HostId, Record<string, string>>> = {};
  if (options.github || options.git)
    bases.github = {
      ...(options.github ? { 'api.github.com': options.github.url } : {}),
      ...(options.git ? { 'github.com': options.git.url } : {}),
    };
  if (options.cloudflare) bases.cloudflare = { 'api.cloudflare.com': options.cloudflare.url };
  if (options.vercel) bases.vercel = { 'api.vercel.com': options.vercel.url };
  // Os endereços PÚBLICOS que a hospedagem dá (`*.workers.dev`, `*.vercel.app`) viram o site da falsa; o resto passa
  // como está (em teste o cliente "no ar" só fala com 127.0.0.1 — um endereço de verdade é recusado lá).
  const realLive = createLiveClient();
  const resolvers = [options.cloudflare, options.vercel].filter((h) => h !== undefined);
  const mapLive = (url: string): string => {
    for (const h of resolvers) {
      const local = h.resolveLive(url);
      if (local) return local;
    }
    return url;
  };
  return {
    credentials: options.credentials ?? memoryStore(redactor),
    redactor,
    transport: (host) => {
      const lb = bases[host];
      if (!lb) throw new Error(`teste sem hospedagem falsa para ${host}`);
      return createTransport(host, { redactor, loopbackBase: lb });
    },
    live: { get: (url, opts) => realLive.get(mapLive(url), opts) },
    log: (m) => logs.push(m),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...(options.now ? { now: options.now } : {}),
    logs,
    sleeps,
    events,
    collect: (e) => events.push(e),
  };
}
