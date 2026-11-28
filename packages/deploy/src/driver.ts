/**
 * O que a rota do editor (D2, `dev/deploy-route.ts`) e a CLI (B1, `vnbobo deploy`) chamam: um "motorista" por tipo
 * de alvo com as DUAS fases (F7_DESENHO §3) — `plan` calcula e mostra; `commit` executa um plano JÁ CONFIRMADO — e,
 * nas hospedagens com conta, `connect` (confere o token na hospedagem e guarda no cofre: o `POST accounts` da rota).
 * O `planId` (uso único, 5 min, amarrado a `localDigest` + `remoteHead`) é da rota/CLI, não daqui.
 *
 * S0: tipos e `driverFor` (stub). D1 (17/10/2026): marco 1 `github-pages`; marco 2 `cloudflare-workers`, `vercel`,
 * `itch-zip`, `zip`. Ajustes de forma do D1 (avisados no CONTRACT, "Pedidos"): `connect`, `DeployContext.sleep`/
 * `live`, `PlanInput.outFile`/`cacheDir`.
 */
import { cloudflareDriver } from './cloudflare.ts';
import { githubPagesDriver } from './github.ts';
import { itchZipDriver, zipDriver } from './packages.ts';
import type { LiveClient, Transport } from './transport.ts';
import type {
  CredentialMeta,
  CredentialStore,
  DeployEvent,
  DeployPlan,
  DeployResult,
  DeployTarget,
  HostId,
  Redactor,
  TargetKind,
} from './types.ts';
import { vercelDriver } from './vercel.ts';

/** Dependências injetadas (as hospedagens falsas entram por `transport` e `live`). */
export interface DeployContext {
  readonly credentials: CredentialStore;
  readonly redactor: Redactor;
  /** Transporte de cada hospedagem (real: `createTransport`; teste: preso à `loopbackBase` de uma falsa). */
  readonly transport: (host: HostId) => Transport;
  readonly signal?: AbortSignal;
  /** Relógio injetável (testes determinísticos). */
  readonly now?: () => Date;
  /** Recebe texto JÁ redigido. */
  readonly log?: (message: string) => void;
  /** D1: espera entre consultas (padrão `setTimeout`); os testes passam uma instantânea e contam. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** D1: cliente SEM credencial da conferência "no ar" (padrão `createLiveClient()`). */
  readonly live?: LiveClient;
}

export interface PlanInput<T extends DeployTarget = DeployTarget> {
  readonly target: T;
  readonly projectId: string;
  /** Pasta do site já construído (o MESMO `buildSite`, com `siteUrl`/`hideFromSearch` do alvo). */
  readonly siteDir: string;
  readonly hideFromSearch: boolean;
  /** Bytes da cópia do `build.json` PUBLICADO deste alvo (`publishedCopyRelPath`), se houver neste PC. */
  readonly publishedBuildJson?: Uint8Array;
  /** D1, pacotes locais: arquivo de saída (padrão `<pasta do site>.zip` / `<pasta do site>-itch.zip`). */
  readonly outFile?: string;
  /**
   * D1: `cacheDir` do build (o mesmo do áudio). No "No ar ✓" o `commit` grava ali a CÓPIA do `build.json` publicado
   * (`publishedCopyRelPath(projectId, target.id)`, F7_DESENHO §10) — a retenção do B1 e o próximo plano usam.
   */
  readonly cacheDir?: string;
}

/** D1: o que o `POST accounts` da rota recebe (o token vai UMA vez ao servidor e entra no redator na hora). */
export interface ConnectInput {
  readonly token: string;
  /** GitHub: dono e repositório (um token por repositório). */
  readonly owner?: string;
  readonly repo?: string;
  /** Cloudflare: conta (quando o token alcança mais de uma). */
  readonly accountId?: string;
}

export interface DeployDriver<T extends DeployTarget = DeployTarget> {
  readonly kind: T['kind'];
  /** Hospedagens com conta: confere o token na hospedagem, guarda no cofre e devolve os metadados (nunca o token). */
  readonly connect?: (input: ConnectInput, ctx: DeployContext) => Promise<CredentialMeta>;
  /** Lê o remoto (credencial do cofre) e monta o plano — puro por baixo (`planDeploy`). */
  plan(input: PlanInput<T>, ctx: DeployContext): Promise<DeployPlan>;
  /** Executa o plano confirmado; eventos redigidos; queda no meio = refazer o plano e enviar só o que falta. */
  commit(
    plan: DeployPlan,
    input: PlanInput<T>,
    ctx: DeployContext,
    onEvent: (event: DeployEvent) => void,
  ): Promise<DeployResult>;
}

const DRIVERS: { readonly [K in TargetKind]: DeployDriver<Extract<DeployTarget, { kind: K }>> } = {
  'github-pages': githubPagesDriver,
  'cloudflare-workers': cloudflareDriver,
  vercel: vercelDriver,
  'itch-zip': itchZipDriver,
  zip: zipDriver,
};

/** O motorista do tipo de alvo. */
export function driverFor<K extends TargetKind>(kind: K): DeployDriver<Extract<DeployTarget, { kind: K }>> {
  const d = DRIVERS[kind];
  if (!d) throw new Error(`tipo de alvo desconhecido: ${String(kind)}`);
  return d;
}
