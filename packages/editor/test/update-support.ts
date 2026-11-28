/**
 * Apoio dos testes da atualização do pacote portátil (F7, U1): versões SINTÉTICAS assinadas com chaves EFÊMERAS,
 * publicadas numa pasta servida pelo servidor de atualização FALSO (`127.0.0.1`), e o pacote instalado da 1ª
 * versão numa pasta temporária. Nada de rede de verdade, nada de chave de verdade, nada de `local/`.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MANIFEST_FILE, SIGNATURE_FILE } from '../launcher/update/config.ts';
import { layoutAt, type PackageLayout } from '../launcher/update/layout.ts';
import { createRelease, type ReleaseResult, type ReleaseSigner } from '../launcher/update/release-core.ts';
import { createUpdateTransport } from '../launcher/update/transport.ts';
import { createUpdater, type RestartRequest, type Updater } from '../launcher/update/updater.ts';
import { deadUrl, fakeUpdateServer, type FakeUpdateServer } from '../launcher/testing/fake-update-server.ts';
import { ephemeralKeys, type EphemeralKeys } from '../launcher/testing/keys.ts';
import { syntheticStage } from '../launcher/testing/synthetic.ts';

export interface VersionSpec {
  readonly version: string;
  /** Muda a parte `app`. */
  readonly marker?: string;
  /** Muda a parte `node` (outra semente = outro "Node"). */
  readonly nodeSeed?: string;
  readonly notes?: readonly string[];
  readonly minFrom?: string;
  readonly revoke?: readonly string[];
  /** Quem assina (padrão: a ativa `k1`). */
  readonly signer?: (k: EphemeralKeys) => ReleaseSigner;
  /** Endereços do manifesto embutidos (padrão: o canal do servidor falso). */
  readonly manifestUrls?: (env: { server: FakeUpdateServer; dead: string }) => string[];
  /** Espelhos das partes (padrão: o servidor falso). */
  readonly mirrors?: (env: { server: FakeUpdateServer; dead: string }, version: string) => string[];
  readonly runnable?: boolean;
  /** O servidor desta versão quebra ao abrir (sintaxe boa: passa no `node --check`). */
  readonly breakServer?: boolean;
}

export interface UpdateScenario {
  readonly work: string;
  readonly keys: EphemeralKeys;
  readonly server: FakeUpdateServer;
  readonly dead: string;
  /** Pasta do pacote instalado (`VNbobo/`). */
  readonly pkg: string;
  readonly layout: PackageLayout;
  readonly releases: Map<string, ReleaseResult>;
  /** Publica mais uma versão (e ela vira o "canal", o que os pacotes consultam). */
  release(spec: VersionSpec): Promise<ReleaseResult>;
  /** Volta o canal para uma versão já publicada. */
  setChannel(version: string): void;
  /** Atualizador do pacote, rodando na versão `version` (o que o servidor daquela versão criaria). */
  updater(
    version: string,
    opts?: {
      now?: () => number;
      smoke?: (dir: string) => Promise<boolean>;
      log?: (m: string) => void;
      precheckDelayMs?: number;
    },
  ): Updater;
  readonly restarts: RestartRequest[];
  cleanup(): Promise<void>;
}

export const channelUrl = (server: FakeUpdateServer): string => `${server.url}${MANIFEST_FILE}`;

export interface ScenarioOptions {
  /**
   * Pasta onde o pacote foi descompactado (`<temporária>/<folder>/VNbobo`). Padrão `pacote`; os testes do
   * `VNbobo.cmd` usam nomes comuns no Windows que o cmd estranha (`VNbobo-portatil (1)`, `Ze & Cia`).
   */
  readonly folder?: string;
}

/** Cria o cenário com a 1ª versão instalada em `pkg`. */
export async function updateScenario(first: VersionSpec, opts: ScenarioOptions = {}): Promise<UpdateScenario> {
  const work = mkdtempSync(join(tmpdir(), 'vnbobo-u1-'));
  const keys = ephemeralKeys();
  const releasesDir = join(work, 'publicado');
  const server = await fakeUpdateServer({ root: releasesDir });
  const dead = await deadUrl();
  const pkg = join(work, opts.folder ?? 'pacote', 'VNbobo');
  const releases = new Map<string, ReleaseResult>();
  const restarts: RestartRequest[] = [];
  const env = { server, dead };

  async function release(spec: VersionSpec, install = false): Promise<ReleaseResult> {
    const stageDir = join(work, `montagem-${spec.version}`);
    const stage = syntheticStage({
      dir: stageDir,
      appMarker: spec.marker ?? `editor-${spec.version}`,
      seed: spec.nodeSeed ?? 'base',
      ...(spec.runnable ? { runnable: true } : {}),
    });
    if (spec.breakServer)
      writeFileSync(join(stage, 'app', 'server.mjs'), "throw new Error('quebrada de propósito');\n");
    // a parte `fonts` não depende da semente do Node (fica igual entre versões)
    if (spec.nodeSeed) {
      const base = syntheticStage({ dir: join(work, 'base-fontes'), seed: 'base' });
      rmSync(join(stage, 'app', 'node_modules'), { recursive: true, force: true });
      cpSync(join(base, 'app', 'node_modules'), join(stage, 'app', 'node_modules'), { recursive: true });
    }
    const r = await createRelease({
      stage,
      version: spec.version,
      manifestUrls: spec.manifestUrls?.(env) ?? [channelUrl(server)],
      mirrors: spec.mirrors?.(env, spec.version) ?? [`${server.url}${spec.version}/`],
      keys: keys.trusted,
      notes: spec.notes ?? [`Novidades da ${spec.version}`],
      ...(spec.minFrom ? { minFrom: spec.minFrom } : {}),
      date: '2026-11-02',
      ...(spec.revoke ? { revoke: spec.revoke } : {}),
      needles: [],
      signer: () => (spec.signer ?? ((k) => k.active))(keys),
      out: releasesDir,
      policy: { allowLoopback: true },
      // versões que o pacote deve RECUSAR (outra chave, revogação errada) também são publicadas
      selfCheck: false,
      ...(install ? { packageDir: pkg } : {}),
    });
    releases.set(spec.version, r);
    rmSync(stageDir, { recursive: true, force: true });
    return r;
  }

  await release(first, true);

  return {
    work,
    keys,
    server,
    dead,
    pkg,
    layout: layoutAt(pkg),
    releases,
    release: (spec) => release(spec),
    setChannel(version) {
      for (const f of [MANIFEST_FILE, SIGNATURE_FILE])
        copyFileSync(join(releasesDir, version, f), join(releasesDir, f));
    },
    updater(version, opts = {}) {
      return createUpdater({
        layout: layoutAt(pkg),
        version,
        transport: createUpdateTransport({ userAgent: `VNbobo/${version}` }),
        restart: (req) => void restarts.push(req),
        smokeCheck: opts.smoke ?? (async () => true),
        ...(opts.now ? { now: opts.now } : {}),
        ...(opts.log ? { log: opts.log } : {}),
        ...(opts.precheckDelayMs !== undefined ? { precheckDelayMs: opts.precheckDelayMs } : {}),
      });
    },
    restarts,
    async cleanup() {
      await server.close();
      rmSync(work, { recursive: true, force: true });
    },
  };
}

/** sha256 de todos os arquivos de uma pasta (relativo → hash) — para "antes = depois". */
export function treeHash(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, rel: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else out[r] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  walk(dir, '');
  return out;
}

/** Itens de `versoes/` (pastas e arquivos), em ordem. */
export function versionsListing(layout: PackageLayout): string[] {
  try {
    return readdirSync(layout.versionsDir).sort();
  } catch {
    return [];
  }
}
