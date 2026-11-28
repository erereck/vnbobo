/**
 * Tipos da publicação com 1 clique (F7) — o CONTRATO entre `@vnbobo/deploy` (D1), a rota do editor (D2), a CLI (B1)
 * e a aceitação (AC1). PURO (`tsconfig.src.json`): só tipos e dados.
 *
 * Normativo: `docs/F7_DESENHO.md` §2 (`publish.json`), §3 (plano em duas fases, `summary`, NDJSON), §4–§9 (alvos),
 * §5 (cofre e redator), §10 (retenção). Unidades: bytes; datas ISO 8601 em UTC; caminhos do site relativos com `/`.
 *
 * Primeira versão: S0 (arquiteto da F7, 17/10/2026). Depois do S0, dono: D1 — mudança que afeta D2/B1 vai para
 * "Pedidos" no CONTRACT do pacote e para o relatório.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Alvos e o `publish.json` (F7_DESENHO §2)
// ---------------------------------------------------------------------------------------------------------------------

/** Tipos de alvo, na ordem do menu "Publicar ▾". */
export type TargetKind = 'github-pages' | 'cloudflare-workers' | 'vercel' | 'itch-zip' | 'zip';

export const TARGET_KINDS: readonly TargetKind[] = ['github-pages', 'cloudflare-workers', 'vercel', 'itch-zip', 'zip'];

/** Hospedagens com rede (itch e .zip são pacotes LOCAIS). */
export type HostId = 'github' | 'cloudflare' | 'vercel';

/**
 * Chave do cofre — NÃO é o token: `github:<login>/<repo>` (um token por repositório), `cloudflare:<id da conta, 32
 * hex>`, `vercel:<usuário>`. Validada por `ACCOUNT_RE` (`config.ts`); o arquivo do cofre é derivado por hash (§5).
 */
export type AccountKey = `github:${string}/${string}` | `cloudflare:${string}` | `vercel:${string}`;

/** A última publicação que chegou ao "No ar ✓" (escrita SÓ depois dele, junto com a cópia do `build.json`). */
export interface PublishedRecord {
  /** Quando ficou no ar (ISO 8601 UTC). */
  readonly at: string;
  /** GitHub: sha do commit publicado. */
  readonly commit?: string;
  /** Cloudflare/Vercel: identificador da implantação. */
  readonly deployment?: string;
  readonly files: number;
  readonly bytes: number;
  /** sha256 (hex) do `game/build.json` publicado; a cópia fica em `<cacheDir>/` + `publishedCopyRelPath(…)`. */
  readonly buildJson: string;
}

interface TargetCommon {
  /** Identificador do alvo no `publish.json` (`gh`, `cf`…): nome da cópia publicada e do `default`. */
  readonly id: string;
  /** Endereço do site, sempre terminando em `/` (Open Graph absoluto, "No ar ✓", QR). */
  readonly siteUrl?: string;
  readonly last?: PublishedRecord;
}

export interface GitHubPagesTarget extends TargetCommon {
  readonly kind: 'github-pages';
  readonly account: AccountKey;
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  /** `branch` (Pages "a partir de branch", raiz, `.nojekyll`) | `workflow` (repositório que já usa o Actions). */
  readonly mode: 'branch' | 'workflow';
  /** `current-only` (padrão: commit SEM pai a cada publicação) | `keep` (pergunta 14). */
  readonly history: 'current-only' | 'keep';
  /** Lida da API a cada plano; aqui só para a tela. */
  readonly visibility?: 'public' | 'private';
  /**
   * Domínio próprio (`jogos.exemplo.com`): o VNbobo LIGA ou TROCA para ele (`PUT …/pages`). `null` (o "Domínio
   * próprio" vazio do editor) ou AUSENTE = o VNbobo não liga nem DESLIGA domínio: um domínio ligado no GitHub
   * (Settings › Pages, que grava o `CNAME` no repositório) FICA e o plano INFORMA (`domainKept`) como desligar no
   * GitHub — W17, codigo-04 (correção final: `null` deixou de desligar).
   */
  readonly cname?: string | null;
}

export interface CloudflareWorkersTarget extends TargetCommon {
  readonly kind: 'cloudflare-workers';
  readonly account: AccountKey;
  /** Nome do script (Worker com arquivos estáticos). */
  readonly script: string;
}

export interface VercelTarget extends TargetCommon {
  readonly kind: 'vercel';
  readonly account: AccountKey;
  readonly project: string;
}

export interface ItchZipTarget extends TargetCommon {
  readonly kind: 'itch-zip';
  /** Só o endereço da página do jogo no itch.io, para o link. */
  readonly page?: string;
  /**
   * Depois da F8 (PE43): agrupar as imagens dos slides em pacotes de mídia (`game/media/packs/*.bin`) para caber no
   * limite de arquivos do itch.io. `auto` (padrão, ausente) = só quando a lista final passaria do limite; `always` =
   * sempre; `never` = nunca (o pacote de antes). O site e os outros alvos não mudam.
   */
  readonly packMedia?: 'auto' | 'always' | 'never';
}

export interface ZipTarget extends TargetCommon {
  readonly kind: 'zip';
}

/** Um alvo do `publish.json`. */
export type DeployTarget = GitHubPagesTarget | CloudflareWorkersTarget | VercelTarget | ItchZipTarget | ZipTarget;

/**
 * `publish.json` VALIDADO (`validatePublishFile`). Dado NÃO confiável — viaja com a pasta do projeto: conta fora do
 * cofre deste PC = configurar de novo; as bases de API nunca vêm daqui (só do código); o resumo sempre mostra o
 * DESTINO lido da hospedagem. Nunca contém segredo.
 */
export interface PublishFile {
  readonly version: 1;
  /** Alvo do clique "Publicar" (um `DeployTarget.id`). */
  readonly default?: string;
  /** "Esconder dos buscadores" (ausente no arquivo = `true`): meta `robots` + `X-Robots-Tag`. */
  readonly hideFromSearch: boolean;
  readonly targets: readonly DeployTarget[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Arquivos do site e o plano (F7_DESENHO §3, §10)
// ---------------------------------------------------------------------------------------------------------------------

/** Um arquivo do site (caminho relativo com `/`, tamanho em bytes). */
export interface SiteFile {
  readonly path: string;
  readonly size: number;
}

/**
 * Arquivo com o hash QUE O ALVO USA: SHA-1 de `blob <n>\0<bytes>` (GitHub), 32 hex do Cloudflare (os 32 primeiros
 * do SHA-256 hex de `base64(conteúdo) + extensão`, conferido no D1), SHA-1 dos bytes (Vercel); sha256 nos pacotes
 * locais.
 */
export interface HashedFile extends SiteFile {
  readonly hash: string;
}

/** Arquivo que fica FORA do envio para um alvo (`.github/` no modo branch, `PUBLICAR.md`, `vercel.json` fora da Vercel…). */
export interface ExcludedFile {
  readonly path: string;
  /** Por quê (pt-BR, para a tela). */
  readonly reason: string;
}

/** DESTINO real (lido da hospedagem, não do `publish.json`) — sempre no resumo e na confirmação. */
export interface PlanDestination {
  readonly kind: TargetKind;
  /** `local` = pacote para o itch.io ou .zip. */
  readonly host: HostId | 'local';
  readonly account?: AccountKey;
  /** Login/conta como a hospedagem respondeu. */
  readonly login?: string;
  readonly owner?: string;
  readonly repo?: string;
  readonly branch?: string;
  /** Cloudflare: id da conta. */
  readonly accountId?: string;
  readonly script?: string;
  readonly project?: string;
  /** itch/.zip: arquivo que será gravado. */
  readonly outFile?: string;
}

export type PlanWarningCode =
  | 'limit.near'
  | 'limit.over'
  | 'public'
  | 'history'
  | 'rights'
  | 'changedOutside'
  | 'accountWideToken'
  | 'publicSiteFromPrivateRepo'
  | 'tokenExpiring'
  /** D1: o `build.json` publicado cita um arquivo que não está nem aqui nem no ar (o player recupera — R1). */
  | 'publishedMissing'
  /** D1: o repositório publica pelo GitHub Actions (o `deploy.yml` do repositório fica IGUAL). */
  | 'workflowMode'
  /** D1: o tipo do repositório/alvo no `publish.json` não bate com o que a hospedagem respondeu (vale a hospedagem). */
  | 'targetMismatch'
  /**
   * D1 (correção de 18/10): arquivos da versão no ar que serão COPIADOS do endereço que a hospedagem informa
   * (Cloudflare/Vercel) para continuar na versão nova — a mensagem diz quantos e de onde.
   */
  | 'publishedCopies'
  /**
   * W17 (codigo-04): o DOMÍNIO PRÓPRIO do GitHub Pages muda com esta publicação (desliga, troca ou liga com o site já
   * no ar) — o endereço do site muda, e o progresso salvo no navegador dos jogadores fica no endereço antigo.
   */
  | 'domainChange'
  /**
   * W17 (codigo-04, correção final): INFORMAÇÃO — o GitHub tem um domínio próprio que o destino não diz (`cname`
   * ausente ou `null`) e ele CONTINUA ligado: onde o site fica e como desligar no GitHub.
   */
  | 'domainKept';

export interface PlanWarning {
  readonly code: PlanWarningCode;
  /** pt-BR, sem jargão, pronto para a tela. */
  readonly message: string;
}

/** O que a janela de confirmação mostra — TODOS os campos (F7_DESENHO §3). */
export interface PlanSummary {
  readonly destination: PlanDestination;
  readonly siteUrl: string | null;
  readonly visibility: 'public' | 'private' | null;
  readonly hideFromSearch: boolean;
  readonly history: 'current-only' | 'keep' | null;
  readonly files: {
    readonly new: number;
    readonly changed: number;
    readonly removed: number;
    readonly kept: number;
  };
  /** Bytes NA REDE para o alvo (pack comprimido no GitHub; arquivos crus no Cloudflare/Vercel; 0 nos pacotes locais). */
  readonly bytesOnWire: number;
  /** Bytes do site depois da publicação. */
  readonly bytesTotal: number;
  /** Recurso que existe e não é de um site VNbobo: o "Publicar agora" só habilita depois de digitar `confirmName`. */
  readonly foreign: {
    readonly files: number;
    readonly needsTypedConfirm: boolean;
    readonly confirmName?: string;
  };
  readonly warnings: readonly PlanWarning[];
  /** Caminhos que ficam fora do envio neste alvo. */
  readonly excluded: readonly string[];
}

/** Resultado do `plan` (D1): o resumo + as listas que o `commit` executa. */
export interface DeployPlan {
  readonly targetId: string;
  readonly kind: TargetKind;
  readonly summary: PlanSummary;
  /** Novos + alterados (com o hash do alvo). */
  readonly upload: readonly HashedFile[];
  /** Saem do remoto: só os que NEM a versão nova NEM o `build.json` PUBLICADO citam (§10). */
  readonly remove: readonly string[];
  readonly keep: readonly string[];
  readonly excluded: readonly ExcludedFile[];
  /** Mantidos SÓ porque o `build.json` publicado os cita (defesa do §10, contada à parte). */
  readonly protectedByPublished: readonly string[];
  /** Cabeça remota lida no plano: vira o `<velho>` do envio (vale como force-with-lease); `null` = vazio. */
  readonly remoteHead: string | null;
  /** Hash da lista local (caminho + hash de cada arquivo): amarra o `planId` ao site (§3). */
  readonly localDigest: string;
  /**
   * D1: TODOS os arquivos que ficam no alvo depois do envio (caminho, tamanho, hash do alvo), em ordem — o `commit`
   * monta a árvore do git / o manifesto do Cloudflare / a lista da Vercel / o zip daqui, sem ler o remoto de novo.
   */
  readonly finalFiles: readonly HashedFile[];
  /**
   * D1: o que vai NA REDE — um arquivo por CONTEÚDO de `upload` que o alvo ainda não tem (um pedaço renomeado com o
   * mesmo conteúdo não viaja de novo). `summary.bytesOnWire` é calculado daqui.
   */
  readonly transfer: readonly HashedFile[];
  /** D1: dados do motorista para o `commit` (opacos para a rota e a CLI; nunca segredo). */
  readonly driverData?: Readonly<Record<string, unknown>>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Progresso (NDJSON da rota e saída da CLI — sempre REDIGIDO) e resultado
// ---------------------------------------------------------------------------------------------------------------------

export type DeployStep = 'build' | 'check' | 'upload' | 'activate' | 'wait' | 'verify';

/**
 * Uma linha do NDJSON (F7_DESENHO §3). O desenho escreve `what_to_do`; no código e no fio fica `whatToDo` (camelCase,
 * como o resto do repositório).
 */
export type DeployEvent =
  | { readonly type: 'step'; readonly step: DeployStep; readonly message: string }
  | { readonly type: 'progress'; readonly sent: number; readonly total: number }
  | { readonly type: 'log'; readonly message: string }
  | { readonly type: 'done'; readonly siteUrl: string | null; readonly live: boolean }
  | { readonly type: 'failed'; readonly code: string; readonly message: string; readonly whatToDo: string };

export interface DeployResult {
  readonly siteUrl: string | null;
  /** `true` = conferido no ar (sha256 do `build.json` servido = o local); `false` = "a hospedagem ainda está montando". */
  readonly live: boolean;
  /** O que entra em `targets[].last` (e o sha256 da cópia publicada). */
  readonly last: PublishedRecord;
  /** D1, pacotes locais (itch.io, .zip): o arquivo gravado. */
  readonly output?: { readonly file: string; readonly bytes: number; readonly files: number };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cofre e redator (F7_DESENHO §5)
// ---------------------------------------------------------------------------------------------------------------------

/** Metadados de uma conta do cofre — a ÚNICA coisa sobre credenciais que chega à página (nunca o segredo). */
export interface CredentialMeta {
  readonly account: AccountKey;
  readonly host: HostId;
  readonly login: string;
  /** D1, GitHub: id numérico da conta (e-mail noreply `<id>+<login>@users.noreply.github.com` do commit). */
  readonly userId?: number;
  readonly repo?: string;
  readonly accountId?: string;
  /** Últimos 4 caracteres do token (para o usuário reconhecer qual é). */
  readonly last4: string;
  /** Validade (GitHub: cabeçalho `github-authentication-token-expiration`); `null` = não vence ou desconhecida. */
  readonly expiresAt: string | null;
  /** Permissões conferidas na hospedagem. */
  readonly scopesOk: boolean;
  /** O que falta/está errado (pt-BR). */
  readonly problems: readonly string[];
  readonly savedAt: string;
}

/** `dpapi` = Windows (PowerShell 5.1 por `-EncodedCommand`); `memory` = testes; `session` = sem cofre (pede a cada vez). */
export type CredentialStoreKind = 'dpapi' | 'memory' | 'session';

/**
 * Cofre de credenciais. O segredo só existe na memória do servidor durante uma publicação; todo valor lido ou gravado
 * entra no redator NA HORA. Com `VITEST`/`VNBOBO_TEST` definidos o cofre REAL é recusado (regra 2a do PLANO_F7).
 */
export interface CredentialStore {
  readonly kind: CredentialStoreKind;
  /** Grava (ou substitui) o segredo da conta e os metadados. */
  save(account: AccountKey, secret: string, meta: CredentialMeta): Promise<void>;
  /** Decifra o segredo; `null` = conta ausente. Segredo vazio ou curto depois de decifrar = erro claro. */
  read(account: AccountKey): Promise<string | null>;
  /** Apaga segredo e metadados; `false` = não existia. */
  forget(account: AccountKey): Promise<boolean>;
  /** Metadados de todas as contas (sem segredo). */
  list(): Promise<readonly CredentialMeta[]>;
}

/**
 * Redator: troca por `[token]` os formatos conhecidos (`github_pat_…`, `gh[pousr]_…`, `Authorization: …`, `Basic …`,
 * `Bearer …`, `x-access-token:…`) E todo valor registrado com `add` — com as variantes base64 (as 3 fases), hex e
 * URL-encoding. Tudo que sai do servidor passa por ele.
 */
export interface Redactor {
  /** Registra um valor de credencial obtido no fluxo (token, cabeçalho `Basic` montado, `jwt`…), na hora. */
  add(secret: string): void;
  redact(text: string): string;
}
