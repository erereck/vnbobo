/**
 * Constantes da ATUALIZAÇÃO DO PACOTE PORTÁTIL (F7, U1 — docs/F7_DESENHO.md §12): nomes de arquivo do pacote com
 * versões, do manifesto assinado e do estado; limites; o código de saída que pede ao `VNbobo.cmd` para abrir de
 * novo. Um lugar só — o servidor (`updater.ts`), a rota (`dev/update-route.ts`), o gerador de versões
 * (`launcher/release.ts`), o `VNbobo.cmd` (`package-files.ts`) e os testes leem daqui.
 *
 * Layout do pacote (o 1º zip com o atualizador e os seguintes):
 *
 *   VNbobo/
 *     VNbobo.cmd                 duplo clique: lê `atual.txt` e roda `versoes\<versão>\node\node.exe … app\server.mjs`;
 *                                saída 75 = "abra de novo" (depois de Atualizar / Voltar)
 *     atual.txt                  a versão em uso (`0.9.0`)
 *     atualizacao.json           estado: ligado/desligado, última conferência, chaves revogadas (sem dado do usuário)
 *     LEIA-ME.txt, COMO_USAR.txt
 *     versoes/
 *       0.9.0/                   uma pasta por versão (só a atual e a anterior ficam)
 *         node/node.exe          parte `node`
 *         app/node_modules/**    parte `fonts` (sharp + fontes livres)
 *         app/**                 parte `app` (servidor, editor, player, `update.json` com as chaves públicas)
 *         instalada.json         o manifesto ASSINADO com que a versão entrou (a "Voltar" confere de novo)
 *       pendente.txt             só durante a troca: a versão de onde viemos (a nova não abriu → o `.cmd` volta)
 *       .reinicio.json           só durante a troca: a porta (a origem do navegador é a chave do IndexedDB)
 *       .disponivel/             o último manifesto conferido com versão nova (o aviso volta sem consultar a rede)
 */

/** Formato do manifesto (`novelo-update.json`). */
export const UPDATE_FORMAT = 'novelo-update/1';
/** Formato do `app/update.json` de cada versão (chaves públicas e endereços). */
export const APP_CONFIG_FORMAT = 'novelo-update-config/1';
/** Formato do `instalada.json`. */
export const INSTALLED_FORMAT = 'novelo-instalada/1';
/** Formato do `atualizacao.json`. */
export const STATE_FORMAT = 'novelo-atualizacao/1';

export const MANIFEST_FILE = 'novelo-update.json';
/** Ed25519 dos bytes EXATOS do manifesto, em base64. */
export const SIGNATURE_FILE = 'novelo-update.json.sig';

export const CURRENT_FILE = 'atual.txt';
export const VERSIONS_DIR = 'versoes';
export const STATE_FILE = 'atualizacao.json';
export const PENDING_FILE = 'pendente.txt';
export const RESTART_FILE = '.reinicio.json';
export const AVAILABLE_DIR = '.disponivel';
export const INSTALLED_FILE = 'instalada.json';
/** Dentro da pasta da versão. */
export const APP_CONFIG_REL = 'app/update.json';
/** Prefixo das pastas temporárias de uma versão sendo montada (apagadas se algo falhar). */
export const PARTIAL_PREFIX = '.montando-';
/** Prefixo das pastas que não puderam ser apagadas (arquivo em uso) — tentadas de novo ao abrir. */
export const TRASH_PREFIX = '.apagar-';

/** Código de saída do servidor que pede ao `VNbobo.cmd` para abrir de novo (lendo `atual.txt`). */
export const RESTART_EXIT_CODE = 75;

/** As partes do pacote, na ordem do manifesto. */
export const PART_NAMES = ['app', 'fonts', 'node'] as const;
export type PartName = (typeof PART_NAMES)[number];

/** Onde cada parte mora dentro da pasta da versão (as entradas do zip da parte começam por aqui). */
export const PART_PREFIX: Readonly<Record<PartName, string>> = {
  node: 'node/',
  fonts: 'app/node_modules/',
  app: 'app/',
};

/** Rótulos pt-BR das partes (interface e mensagens). */
export const PART_LABEL: Readonly<Record<PartName, string>> = {
  app: 'editor',
  fonts: 'fontes e imagens',
  node: 'Node.js',
};

/** `0.9.0` — só números (o nome vira pasta e o `VNbobo.cmd` lê sem aspas). */
export const VERSION_RE = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
/** Identificador de chave (`k1`, `k2`, `reserva-2027`). */
export const KEY_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** Nome do arquivo de uma parte nos espelhos. */
export const PART_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.zip$/;
export const SHA256_RE = /^[0-9a-f]{64}$/;

export const UPDATE_LIMITS = {
  /** Bytes do manifesto (as notas são curtas). */
  manifestBytes: 64 * 1024,
  /** Bytes da assinatura (base64 de 64 bytes = 88 caracteres). */
  signatureBytes: 1024,
  /** Bytes de uma parte (o Node solto tem ~103 MB; o zip dele ~40 MB). */
  partBytes: 512 * 1024 * 1024,
  /** Notas de versão: quantas e quantos caracteres cada. */
  notes: 30,
  noteChars: 300,
  mirrors: 6,
  manifestUrls: 6,
  keys: 8,
  /** Arquivos dentro de uma parte. */
  partEntries: 20_000,
  /** Redirecionamentos seguidos (o download das Releases do GitHub redireciona). */
  redirects: 5,
} as const;

export const UPDATE_TIMING = {
  /** Conferir ao abrir no máximo 1× a cada 24 h. */
  checkIntervalMs: 24 * 60 * 60 * 1000,
  /** Tempo-limite do manifesto e da assinatura (a conferência é silenciosa: melhor desistir cedo). */
  manifestTimeoutMs: 15_000,
  /** Sem chegar nenhum byte de uma parte por este tempo = queda. */
  partIdleMs: 30_000,
  /** O `.reinicio.json` só vale por este tempo (a troca leva segundos). */
  restartFileMs: 120_000,
  /** Fechar o servidor antes de sair com 75: espera os pedidos em andamento até isto. */
  closeGraceMs: 5_000,
  /**
   * Com versão nova conferida, espera isto antes de ler (em segundo plano) as partes que não mudam — a abertura do
   * editor vem primeiro; até a pessoa ler o que mudou e clicar, a conferência costuma ter acabado.
   */
  precheckDelayMs: 3_000,
} as const;

/** Quantas versões ficam em `versoes/` (a atual e a anterior). */
export const KEEP_VERSIONS = 2;

/** Variáveis que marcam teste/roteiro (como `@vnbobo/deploy`: definidas, com qualquer valor). */
export const TEST_ENV_VARS = ['VITEST', 'VNBOBO_TEST', 'NOVELO_TEST'] as const;

/** Rodando em teste? (então só `127.0.0.1` na rede e nunca a pasta real das chaves). */
export function isTestEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return TEST_ENV_VARS.some((k) => env[k] !== undefined);
}

/** `User-Agent` dos pedidos (o único dado que vai: a versão do VNbobo). */
export function userAgentFor(version: string): string {
  return `VNbobo/${version}`;
}
