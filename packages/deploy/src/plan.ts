/**
 * `planDeploy` — o PLANO PURO (PLANO_F7 D1, F7_DESENHO §3 e §10): site local × estado remoto × `build.json` PUBLICADO
 * → `DeployPlan` (novos, alterados, removidos, mantidos, o que vai na rede, avisos de limite, destino, excluídos).
 *
 * Regras:
 * - **Nunca remove do remoto um arquivo citado pelo `build.json` PUBLICADO**: só sai o que nem a versão nova nem a
 *   publicada citam (um jogador no meio da partida ainda pede os pedaços da versão que está no ar). Os protegidos
 *   ficam em `protectedByPublished` e no `finalFiles` (com o hash remoto ou a cópia baixada do site no ar).
 * - O que o remoto deve manter como está (`preserve`: `.github/**` no GitHub — mexer em workflow exige outra
 *   permissão) fica, sem contar como removido.
 * - `upload` = novos + alterados (por CAMINHO); `transfer` = um por CONTEÚDO que o alvo ainda não tem (o GitHub e a
 *   Vercel já guardam pelo hash; o Cloudflare diz o que falta) → `bytesOnWire`.
 * - Limites (`./limits`): avisos perto do limite; o que passa vira aviso `limit.over` — o motorista RECUSA antes de
 *   enviar (`assertWithinLimits`).
 *
 * Sem Node (o `localDigest` vem pronto do motorista): candidato ao `tsconfig.src.json` (pedido no CONTRACT).
 * D1 (marco 1, 17/10/2026).
 */
import { checkTargetLimits } from './limits.ts';
import { byPath } from './rules.ts';
import type {
  DeployPlan,
  DeployTarget,
  ExcludedFile,
  HashedFile,
  PlanDestination,
  PlanSummary,
  PlanWarning,
} from './types.ts';

/** O que está no alvo agora. */
export interface RemoteState {
  /** Cabeça remota (commit do GitHub; id da implantação nos outros) — `null` = vazio/primeira vez. */
  readonly head: string | null;
  /** Arquivos no alvo (com o hash do alvo); `null` = a hospedagem não lista (Cloudflare: só diz o que falta). */
  readonly files: readonly HashedFile[] | null;
  /** Só quando `files` é `null`: hashes que a hospedagem ainda NÃO tem (o resto ela já tem). */
  readonly missing?: readonly string[];
  /** Arquivos do remoto que ficam como estão (não são da versão nova nem removidos). */
  readonly preserve?: (path: string) => boolean;
}

/** O `build.json` da versão que está NO AR (F7_DESENHO §10). */
export interface PublishedState {
  /** Caminhos do site que ele cita (`citedPaths`). */
  readonly cited: ReadonlySet<string>;
  /** Cópias com hash dos citados que não estão em `RemoteState.files` (Cloudflare/Vercel: baixadas do site no ar). */
  readonly available?: readonly HashedFile[];
}

export interface PlanDeployInput {
  readonly target: DeployTarget;
  /** Site local, já sem os excluídos do alvo, com o hash do alvo. */
  readonly local: {
    readonly files: readonly HashedFile[];
    readonly excluded: readonly ExcludedFile[];
    readonly digest: string;
  };
  readonly remote: RemoteState;
  readonly published: PublishedState | null;
  readonly destination: PlanDestination;
  readonly siteUrl: string | null;
  readonly hideFromSearch: boolean;
  readonly visibility?: 'public' | 'private' | null;
  readonly history?: 'current-only' | 'keep' | null;
  readonly foreign?: PlanSummary['foreign'];
  /** Avisos do motorista (público, histórico, direitos, alterado fora…). */
  readonly warnings?: readonly PlanWarning[];
  /** Bytes NA REDE de um arquivo transferido (padrão: o tamanho). */
  readonly wireBytes?: (file: HashedFile) => number;
  /** Bytes fixos na rede além dos arquivos (cabeçalho do pack, árvores, commit, multipart…). */
  readonly wireOverhead?: number;
  readonly driverData?: Readonly<Record<string, unknown>>;
}

/** O plano (puro). */
export function planDeploy(input: PlanDeployInput): DeployPlan {
  const { target, local, remote, published } = input;
  const localFiles = [...local.files].sort(byPath);
  const localByPath = new Map(localFiles.map((f) => [f.path, f]));
  const remoteByPath = new Map((remote.files ?? []).map((f) => [f.path, f]));
  const remoteHashes = new Set((remote.files ?? []).map((f) => f.hash));
  const missing = remote.files === null ? new Set(remote.missing ?? []) : null;

  // 1. Local × remoto, por caminho.
  const upload: HashedFile[] = [];
  let created = 0;
  let changed = 0;
  for (const f of localFiles) {
    const r = remoteByPath.get(f.path);
    if (missing) {
      if (missing.has(f.hash)) {
        upload.push(f);
        created++;
      }
    } else if (!r) {
      upload.push(f);
      created++;
    } else if (r.hash !== f.hash) {
      upload.push(f);
      changed++;
    }
  }

  // 2. O que está no ar e não está na versão nova: protegido (publicado cita), preservado ou removido.
  const finalFiles: HashedFile[] = [...localFiles];
  const protectedByPublished: string[] = [];
  const remove: string[] = [];
  const extraWarnings: PlanWarning[] = [];
  const cited = published?.cited ?? new Set<string>();
  for (const r of remote.files ?? []) {
    if (localByPath.has(r.path)) continue;
    if (remote.preserve?.(r.path)) finalFiles.push(r);
    else if (cited.has(r.path)) {
      finalFiles.push(r);
      protectedByPublished.push(r.path);
    } else remove.push(r.path);
  }
  // citados pela versão publicada que a listagem remota não trouxe (Cloudflare/Vercel: cópias baixadas do site no ar)
  const available = new Map((published?.available ?? []).map((f) => [f.path, f]));
  const lost: string[] = [];
  for (const p of [...cited].sort()) {
    if (localByPath.has(p) || remoteByPath.has(p)) continue;
    const copy = available.get(p);
    if (copy) {
      finalFiles.push(copy);
      protectedByPublished.push(p);
    } else lost.push(p);
  }
  if (lost.length && published)
    extraWarnings.push({
      code: 'publishedMissing',
      message:
        `${lost.length} arquivo(s) da versão que está no ar não estão neste computador nem na hospedagem ` +
        `(ex.: ${lost[0]}). Quem estiver jogando agora recebe a versão nova no meio da partida.`,
    });

  // 3. O que vai NA REDE: um por conteúdo que o alvo ainda não tem.
  const transfer: HashedFile[] = [];
  const sent = new Set<string>();
  for (const f of upload) {
    if (sent.has(f.hash)) continue;
    if (missing ? !missing.has(f.hash) : remoteHashes.has(f.hash)) continue;
    sent.add(f.hash);
    transfer.push(f);
  }
  const wire = input.wireBytes ?? ((f: HashedFile) => f.size);
  const bytesOnWire = transfer.reduce((s, f) => s + wire(f), 0) + (input.wireOverhead ?? 0);

  // 4. Resumo e limites.
  finalFiles.sort(byPath);
  const uploadPaths = new Set(upload.map((f) => f.path));
  const bytesTotal = finalFiles.reduce((s, f) => s + f.size, 0);
  const limits = checkTargetLimits(
    target.kind,
    finalFiles,
    target.kind === 'github-pages' ? { pushBytes: bytesOnWire } : {},
  );
  const warnings: PlanWarning[] = [
    ...(input.warnings ?? []),
    ...extraWarnings,
    ...limits.warnings,
    ...limits.refusals.map((message): PlanWarning => ({ code: 'limit.over', message })),
  ];
  const summary: PlanSummary = {
    destination: input.destination,
    siteUrl: input.siteUrl,
    visibility: input.visibility ?? null,
    hideFromSearch: input.hideFromSearch,
    history: input.history ?? null,
    files: { new: created, changed, removed: remove.length, kept: finalFiles.length - created - changed },
    bytesOnWire,
    bytesTotal,
    foreign: input.foreign ?? { files: 0, needsTypedConfirm: false },
    warnings,
    excluded: local.excluded.map((e) => e.path),
  };
  return {
    targetId: target.id,
    kind: target.kind,
    summary,
    upload,
    remove: remove.sort(),
    keep: finalFiles.filter((f) => !uploadPaths.has(f.path)).map((f) => f.path),
    excluded: local.excluded,
    protectedByPublished: protectedByPublished.sort(),
    remoteHead: remote.head,
    localDigest: local.digest,
    finalFiles,
    transfer,
    ...(input.driverData ? { driverData: input.driverData } : {}),
  };
}

/** Frases de limite estourado do plano (vazio = pode enviar). */
export function limitRefusals(plan: DeployPlan): string[] {
  return plan.summary.warnings.filter((w) => w.code === 'limit.over').map((w) => w.message);
}
