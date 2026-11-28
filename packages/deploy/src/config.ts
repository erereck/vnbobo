/**
 * Constantes da publicação (F7). PURO (`tsconfig.src.json`): só dados.
 *
 * Os números vêm do desenho normativo (`docs/F7_DESENHO.md`); quem implementa (D1) confere na hospedagem e grava a
 * data. Os nomes de arquivo e a disposição do cache são CONTRATO entre tarefas (B1 grava/lê, D1 grava/lê, D2 mostra):
 * mudar aqui = pedido ao arquiteto da F7.
 *
 * Primeira versão: S0 (arquiteto da F7, 17/10/2026). Depois do S0, dono: D1.
 */

/** Arquivo de publicação na pasta do PROJETO (fora do formato, nunca publicado, nunca com segredo — F7_DESENHO §2). */
export const PUBLISH_FILE_NAME = 'publish.json';

/** Versão do `publish.json` que este código lê e grava. */
export const PUBLISH_FILE_VERSION = 1;

/** Pedaços da versão PUBLICADA anterior que o build manteve na pasta (B1 grava; D1 e o player leem — F7_DESENHO §10). */
export const RETAINED_FILE = 'game/retained.json';

/** Manifesto do build no site (FORMATO §12). */
export const BUILD_MANIFEST_FILE = 'game/build.json';

/** Licenças das fontes juntadas num arquivo só no pacote do itch.io (F7_DESENHO §8). */
export const ITCH_FONT_LICENSES_FILE = 'game/fonts/LICENSES.txt';

/**
 * Disposição no `cacheDir` do build (o mesmo do áudio; F7_DESENHO §10). Caminhos relativos com `/`:
 * - pedaços por conteúdo: `sections/<projeto>/<nome com hash>` (B1);
 * - cópia do `build.json` PUBLICADO por alvo: `published/<projeto>/<alvo>.build.json` (D1 grava no "No ar ✓"; B1 lê).
 */
export const CACHE_SECTIONS_DIR = 'sections';
export const CACHE_PUBLISHED_DIR = 'published';

/** `published/<projeto>/<alvo>.build.json` — relativo ao `cacheDir` (o chamador junta com o `path` do Node). */
export function publishedCopyRelPath(projectId: string, targetId: string): string {
  return `${CACHE_PUBLISHED_DIR}/${projectId}/${targetId}.build.json`;
}

/**
 * Chave do cofre (`DeployTarget.account`), validada por regex FIXA (F7_DESENHO §2) — nunca vira nome de arquivo
 * diretamente (o arquivo do cofre é derivado por hash, §5).
 */
export const ACCOUNT_RE =
  /^(github:[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}|cloudflare:[0-9a-f]{32}|vercel:[A-Za-z0-9_-]{1,64})$/;

/** Texto que substitui toda credencial no que sai (log, NDJSON, erro, saída de filho — F7_DESENHO §5). */
export const REDACTED = '[token]';

/** Números do fluxo (F7_DESENHO §3–§5). */
export const DEPLOY_CONFIG = {
  /** `planId`: uso único, vale 5 min (§3). */
  planTtlMs: 5 * 60_000,
  /** Bits aleatórios do `planId` (§3). */
  planIdBits: 128,
  /** Segredo decifrado com menos que isto = "o token guardado está estragado" (§5). */
  credentialMinLength: 20,
  /** Tempo-limite de cada chamada à PowerShell do cofre (§5; medido ~0,7 s por chamada). */
  powershellTimeoutMs: 15_000,
  /** Cabeçalho fixo de um blob DPAPI em hex (§5; critério automático do cofre no D1 (c)). */
  dpapiHeaderHex: '01000000d08c9ddf0115d1118c7a00c04fc297eb',
  /** Aviso "vence em N dias" a partir de 14 dias (D2). */
  tokenExpiryWarnDays: 14,
  /** Espera do GitHub Pages: ≤ 1 consulta a cada 10 s, ≤ 60 consultas, ≤ 10 min (§4). */
  pagesPollIntervalMs: 10_000,
  pagesPollMax: 60,
  pagesWaitMaxMs: 10 * 60_000,
  /**
   * zlib do pack do git: mídia já comprimida GUARDADA (nível 0), texto nível 6. D1 (17/10, SUB inteiro, mesma
   * máquina): nível 1 na mídia = 5,0 s de CPU por 117,7 MiB; nível 0 = 0,3 s por 119,8 MiB (+1,8 %, ainda ≤ 125 MiB) —
   * o servidor do editor não fica 5 s parado e o envio começa na hora (o desenho §4 medira o nível 1).
   */
  packZlibLevelBinary: 0,
  packZlibLevelText: 6,
} as const;

/**
 * Depois da F8 (PE43) — pacotes de mídia do pacote do itch.io (`./media-packs.ts`): o pacote fecha ao chegar perto
 * de `PACK_TARGET_BYTES` (ou na troca de capítulo); só entra imagem MENOR que `PACK_MAX_FILE_BYTES` (a grande fica
 * solta: um pacote não deve atrasar a 1ª imagem de um slide mais que um arquivo solto); só os tipos de
 * `PACK_IMAGE_MIMES` (raster; SVG fica solto).
 */
export const PACK_TARGET_BYTES = 512 * 1024;
export const PACK_MAX_FILE_BYTES = 1024 * 1024;
export const PACK_IMAGE_MIMES: readonly string[] = ['image/webp', 'image/png', 'image/jpeg', 'image/gif', 'image/avif'];

/**
 * Marca do leitor de pacotes no bundle do player (`@vnbobo/player`, `MEDIA_PACK_READER` — o texto é contrato entre os
 * dois): o pacote do itch.io só agrupa as imagens se algum `.js` do site a contém (site gerado com um player de antes
 * = sem pacotes, a recusa de sempre com o que fazer).
 */
export const PACK_READER_MARKER = 'vnbobo-media-packs/1';

/**
 * Depois da F8 (PE47/PE49, trilha PACKER) — imagem REUSADA dentro de um capítulo: a que volta a aparecer depois de mais
 * de `PACK_REUSE_GAP_SLIDES` slides sem ela (o fundo que retorna mais tarde, o objeto que um slide do fim junta de
 * vários lugares). Ela vai para os pacotes de REUSO do capítulo (na ordem do 1º uso), não para o pacote do 1º uso: um
 * slide frio que junta imagens de vários pontos pede poucos pacotes (o repro do PE47: 8 → 2). Uso contínuo (a mesma
 * cena por vários slides seguidos, com até este intervalo) NÃO é reuso.
 */
export const PACK_REUSE_GAP_SLIDES = 4;
