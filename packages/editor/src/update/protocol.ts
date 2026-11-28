/**
 * Protocolo da rota de atualização do pacote portátil (`dev/update-route.ts`, prefixo `/__vnbobo/update/`) —
 * PURO, compartilhado pelo servidor (Node) e pela página. Só METADADOS: versões, notas, tamanhos, fase do
 * trabalho e frases pt-BR; nunca caminho do computador nem dado do usuário.
 *
 * - `GET  status`   → `UpdateStatus` (lê; nunca dispara rede)
 * - `POST check`    → procurar agora (pedido da pessoa) → `UpdateStatus`
 * - `POST apply`    → "Atualizar agora": 202 e o trabalho segue no servidor (progresso pelo `status`); no fim o
 *                     VNbobo reinicia na versão nova (a página espera e recarrega)
 * - `POST rollback` → "Voltar à versão anterior" (só para ela, conferida de novo) → reinicia
 * - `POST settings` → `{ enabled }` (Opções › Atualizações: conferir ao abrir, 1× por dia)
 *
 * Todo pedido que não é GET/HEAD exige a guarda de gravação do servidor (`isTrustedWrite`: mesma origem +
 * `X-VNbobo-Editor: 1`) — uma página de outro site não instala nem rebaixa o editor.
 */

/** Prefixo das rotas (depois de `/__vnbobo/`). */
export const UPDATE_ROUTE_PREFIX = 'update';
/** Base das URLs da página. */
export const UPDATE_BASE = `/__vnbobo/${UPDATE_ROUTE_PREFIX}`;

export type UpdatePartName = 'app' | 'fonts' | 'node';

/** `portable` = pacote com versões; `repo` = repositório / `npm run dev` / pacote antigo (sem atualização). */
export type UpdateMode = 'portable' | 'repo';

export interface AvailablePart {
  readonly name: UpdatePartName;
  /** "editor", "fontes e imagens", "Node.js". */
  readonly label: string;
  readonly bytes: number;
  /** `false` = igual à instalada: não é baixada (link físico da versão atual). */
  readonly changed: boolean;
}

export interface AvailableUpdate {
  readonly version: string;
  readonly date: string | null;
  readonly notes: readonly string[];
  /** Bytes a baixar (só as partes que mudaram). */
  readonly downloadBytes: number;
  readonly parts: readonly AvailablePart[];
  /** A versão instalada é velha demais para chegar lá só com as partes: baixar o zip novo. */
  readonly needsFullPackage: boolean;
}

export type UpdateJobKind = 'update' | 'rollback';
export type UpdateJobPhase = 'baixando' | 'conferindo' | 'montando' | 'trocando';

export interface UpdateJob {
  readonly kind: UpdateJobKind;
  readonly to: string;
  readonly phase: UpdateJobPhase;
  readonly doneBytes: number;
  readonly totalBytes: number;
}

export interface UpdateFailure {
  /** Código estável (`bad-signature`, `bad-part`, `not-newer`, `network`…). */
  readonly code: string;
  /** Frase pt-BR para a pessoa (já diz que nada mudou). */
  readonly message: string;
  readonly at: string;
  /** Qual ação falhou. */
  readonly action: 'check' | 'update' | 'rollback';
}

export interface UpdateStatus {
  readonly mode: UpdateMode;
  /** Versão em uso (`null` fora do pacote). */
  readonly version: string | null;
  /** O pacote tem endereço de atualização e chaves. */
  readonly configured: boolean;
  /** Conferir ao abrir (1× por dia). */
  readonly enabled: boolean;
  readonly checking: boolean;
  readonly lastCheckAt: string | null;
  readonly available: AvailableUpdate | null;
  readonly job: UpdateJob | null;
  /** Falha de uma ação PEDIDA pela pessoa; a conferência automática que falha fica em silêncio. */
  readonly error: UpdateFailure | null;
  /** "Voltar à versão anterior" leva para esta (`null` = não há). */
  readonly previous: string | null;
  /** O servidor vai sair e abrir de novo nesta versão. */
  readonly restarting: { readonly to: string } | null;
}

export const REPO_STATUS: UpdateStatus = {
  mode: 'repo',
  version: null,
  configured: false,
  enabled: false,
  checking: false,
  lastCheckAt: null,
  available: null,
  job: null,
  error: null,
  previous: null,
  restarting: null,
};

/** Corpo do `POST settings`. */
export interface UpdateSettingsBody {
  readonly enabled: boolean;
}

/** Resposta dos POSTs que começam trabalho (`apply`, `rollback`). */
export interface UpdateStartReply {
  readonly started: boolean;
  /** Recusa (ex.: nada para instalar, outro trabalho em andamento). */
  readonly error?: UpdateFailure;
  readonly status: UpdateStatus;
}
