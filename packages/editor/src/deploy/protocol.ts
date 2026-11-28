/**
 * Conversa do editor com a rota de PUBLICAR COM 1 CLIQUE do servidor local (`dev/deploy-route.ts`; desenho em
 * `docs/F7_DESENHO.md` §2–§5, §18) — só tipos e constantes, PURO (vale no navegador e no servidor).
 *
 *   GET    …/accounts                       contas deste PC (metadados; o token NUNCA volta)
 *   POST   …/accounts                       { host, token, owner?, repo?, accountId? } → confere e guarda no cofre
 *   DELETE …/accounts/<conta>               esquece a conta (apaga do cofre)
 *   GET    …/<raiz>/<id>/settings           o `publish.json` VALIDADO + as contas deste PC
 *   POST   …/<raiz>/<id>/settings           { file } → valida e grava o `publish.json` (o `last` vem do disco)
 *   POST   …/<raiz>/<id>/plan               { target } → gera o site e o PLANO; progresso em NDJSON; `planned` no fim
 *   POST   …/<raiz>/<id>/commit             { planId, confirmName? } → ENVIA (exige `Origin` do editor); NDJSON
 *   GET    …/<raiz>/<id>/status             publicação em andamento e o último resultado
 *
 * `…` = `DEPLOY_API`. Os pedidos de escrita levam `X-VNbobo-Editor: 1` (`isTrustedWrite`); o `commit` também exige o
 * `Origin` do próprio editor (o navegador manda sozinho num `fetch` POST). Tudo que volta passa pelo redator.
 */
import type {
  CredentialMeta,
  CredentialStoreKind,
  DeployEvent,
  DeployTarget,
  HostId,
  PlanSummary,
  PublishedRecord,
  PublishFile,
  TargetKind,
} from '@vnbobo/deploy/browser';
import { DEV_API } from '../io/dev-source.ts';
import type { PublishEvent, PublishRefusal, PublishResult } from '../publish/protocol.ts';

export type {
  CredentialMeta,
  CredentialStoreKind,
  DeployEvent,
  DeployTarget,
  HostId,
  PlanSummary,
  PublishedRecord,
  PublishFile,
  TargetKind,
};

/**
 * Base da rota: `/__vnbobo/deploy/…` — o despachante do servidor recolhe `dev/deploy-route.ts` (prefixo `deploy`; no
 * servidor do repositório e no pacote portátil, a mesma lista de rotas) e nega por padrão a escrita sem `isTrustedWrite`.
 */
export const DEPLOY_API = `${DEV_API}/deploy`;

/** Destino "Só gerar a pasta" (o Publicar de antes — nada sai do computador). */
export const FOLDER_DESTINATION = 'folder';

/** Um erro da publicação para a tela: o que houve e o que fazer (pt-BR, já redigido no servidor). */
export interface DeployFailure {
  readonly code: string;
  readonly message: string;
  readonly whatToDo: string;
}

/** `GET settings`. */
export interface DeploySettings {
  /** O `publish.json` validado (`null` = não existe ou está estragado). */
  readonly file: PublishFile | null;
  /** Existe um `publish.json`, mas ele foi recusado pela validação (nada dele vale). */
  readonly invalid: boolean;
  /** Por quê (sem ecoar valor do arquivo — pode ter um token colado por engano). */
  readonly problems: readonly string[];
  /** Contas guardadas NESTE computador. */
  readonly accounts: readonly CredentialMeta[];
  /** Onde o token fica: `dpapi` (cofre do Windows), `session` (só na memória, pedido a cada vez), `memory` (teste). */
  readonly vault: CredentialStoreKind;
  /** Exemplo somente leitura: o destino não é lembrado. */
  readonly readOnly: boolean;
}

/** `POST accounts`: o token vai UMA vez ao servidor e nunca volta. */
export interface ConnectRequest {
  readonly host: HostId;
  readonly token: string;
  readonly owner?: string;
  readonly repo?: string;
  readonly accountId?: string;
}

/** Linha do NDJSON do `POST plan`: o progresso do build (o mesmo do Publicar) + o plano ou a falha. */
export type PlanStreamEvent =
  | PublishEvent
  | { readonly t: 'plan'; readonly label: string }
  | {
      readonly t: 'planned';
      readonly planId: string;
      /** Até quando o "Publicar agora" vale (ISO). */
      readonly expiresAt: string;
      readonly targetId: string;
      readonly summary: PlanSummary;
      /** O site gerado para este plano (arquivos, avisos do build, links tirados). */
      readonly result: PublishResult;
      /** Quanto levou cada etapa do plano no servidor (ms) — para a medida do "do clique ao No ar ✓". */
      readonly timings?: PlanTimings;
    }
  | ({ readonly t: 'failed' } & DeployFailure);

/**
 * Tempo de cada etapa do `POST plan` no servidor (ms): `build` = gerar o site (as duas vezes, quando o endereço veio da
 * hospedagem), `plan` = conferir o destino (o plano do `@vnbobo/deploy`: ler o remoto e comparar), `fingerprint` = a
 * impressão da pasta do site que amarra o `planId`, `total` = do pedido ao resumo.
 */
export interface PlanTimings {
  readonly build: number;
  readonly plan: number;
  readonly fingerprint: number;
  readonly total: number;
}

/** Linha do NDJSON do `POST commit`: os eventos do envio (redigidos) + o registro no `publish.json`. */
export type CommitStreamEvent =
  | DeployEvent
  | {
      readonly type: 'recorded';
      readonly targetId: string;
      readonly last: PublishedRecord;
      readonly siteUrl: string | null;
      readonly live: boolean;
      /** Pacotes locais (itch.io, .zip): o arquivo gravado. */
      readonly output?: { readonly file: string; readonly bytes: number; readonly files: number };
      /** O registro não foi gravado no `publish.json` (o envio deu certo mesmo assim). */
      readonly note?: string;
    };

/** `GET status`. */
export interface DeployStatus {
  /** Este site está sendo gerado, conferido ou enviado (por esta ou outra janela). */
  readonly busy: 'build' | 'plan' | 'commit' | null;
  /** O último envio deste projeto por ESTE servidor (desde que ele abriu), com ou sem sucesso. */
  readonly last?: {
    readonly targetId: string;
    readonly at: string;
    readonly ok: boolean;
    readonly siteUrl: string | null;
    readonly live: boolean;
    readonly code?: string;
  };
}

/** Resultado do `commit` para a janela. */
export interface CommitOutcome {
  readonly ok: boolean;
  readonly targetId: string;
  readonly siteUrl: string | null;
  readonly live: boolean;
  readonly at: string | null;
  readonly output?: { readonly file: string; readonly bytes: number; readonly files: number };
  readonly note?: string;
  readonly failure?: DeployFailure;
}

export type { PublishRefusal, PublishResult };
