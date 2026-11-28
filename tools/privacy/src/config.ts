/**
 * Constantes da varredura de privacidade (PLANO_F7 L1, F7_DESENHO §16). Regra do projeto: nada de número mágico
 * espalhado — os limiares do casamento e os caminhos ficam aqui.
 *
 * Classes:
 * - **A (bloqueia)**: conteúdo dos jogos — textos de ≥ 3 palavras, nomes de falantes/personagens/etiquetas, nomes de
 *   arquivo dos originais/`Data/`/PowerPoint de artes, AssetIds e sha256 dos assets, arquivos com os MESMOS bytes de um
 *   asset/site/render, caminhos `C:\Users\<nome>`, e-mails, segredos, perfis/catálogo/originais/fontes da Microsoft.
 * - **B (relata; bloqueia só se a pergunta 13 for "não")**: nomes de macro/forma/variável dos perfis dos jogos e
 *   identificadores do VBA importado. Um nome B que também é nome de pessoa (A) vira A (`b-person`).
 *
 * F8.12: as FONTES EXTRAS (`local/privacy/fontes-extras.json`, pastas e arquivos de projetos que moram FORA do
 * repositório — `extra-sources.ts`) entram na classe A: frases, nomes, SHA-256/AssetIds/arquivos do catálogo e os
 * PADRÕES declarados (`pattern`: o formato dos IDs do projeto externo, como expressão regular).
 */

export type PrivacyClass = 'A' | 'B';

/** O que casou. Cada tipo tem uma classe fixa (`KIND_CLASS`). */
export type FindingKind =
  | 'text'
  | 'name'
  | 'file'
  | 'asset-id'
  | 'asset-hash'
  | 'asset-bytes'
  | 'user-path'
  | 'email'
  | 'secret'
  | 'game-file'
  | 'ms-font'
  | 'b-person'
  | 'profile-name'
  | 'vba-name'
  | 'table-name'
  | 'pattern';

export const KIND_CLASS: Readonly<Record<FindingKind, PrivacyClass>> = {
  text: 'A',
  name: 'A',
  file: 'A',
  'asset-id': 'A',
  'asset-hash': 'A',
  'asset-bytes': 'A',
  'user-path': 'A',
  email: 'A',
  secret: 'A',
  'game-file': 'A',
  'ms-font': 'A',
  'b-person': 'A',
  'profile-name': 'B',
  'vba-name': 'B',
  'table-name': 'B',
  pattern: 'A',
};

/** Rótulos pt-BR dos tipos (relatórios e `docs/PUBLICAR_ENGINE.md`). */
export const KIND_LABEL: Readonly<Record<FindingKind, string>> = {
  text: 'texto dos jogos (≥ 3 palavras)',
  name: 'nome de falante/personagem',
  file: 'nome de arquivo original/Data/artes',
  'asset-id': 'AssetId real',
  'asset-hash': 'sha256 de asset real',
  'asset-bytes': 'arquivo com os bytes de um asset/site/render dos jogos',
  'user-path': 'caminho C:\\Users\\<nome>',
  email: 'e-mail',
  secret: 'chave privada ou token',
  'game-file': 'arquivo de jogo (perfil, catálogo, original, relatório, render)',
  'ms-font': 'fonte da Microsoft/Monotype',
  'b-person': 'nome estrutural que também é nome de pessoa',
  'profile-name': 'nome de macro/forma/variável dos perfis dos jogos',
  'vba-name': 'identificador do VBA dos jogos',
  'table-name': 'nome de tabela de dados dos jogos (.lab)',
  pattern: 'ID no formato declarado de um projeto externo (fontes extras)',
};

export const PRIVACY_CONFIG = {
  /** Texto do jogo entra no dicionário com ≥ 3 palavras (F7_DESENHO §16). */
  minTextWords: 3,
  /** …e pelo menos este número de palavras "de conteúdo" (fora de `COMMON_WORDS`, ≥ 3 letras). */
  minContentWords: 2,
  /** …e pelo menos este número de letras (sem espaços). */
  minTextLetters: 10,
  /**
   * Textos longos casam pela frase INTEIRA e por JANELA de palavras seguidas (um trecho copiado também vaza). A janela
   * passa pelo mesmo filtro de uma frase (`isPhrase`: ≥ `minContentWords` de conteúdo, ≥ `minTextLetters` letras) —
   * medido com o dicionário real em 18/10: com ≥ 3 de conteúdo, 32,7 % das falas longas nunca casavam nem copiadas
   * inteiras (todas as janelas eram "comuns").
   */
  windowWords: 6,
  /** Nome de falante com menos letras que isso não entra (ex. "2B", "Zé": casariam variável de código minificado). */
  minNameLetters: 4,
  /** Nome de arquivo (radical sem extensão) entra sozinho só com estas letras; com extensão, sempre. */
  minFileStemLetters: 6,
  /** Nome B "distintivo": ≥ 2 subpalavras (camelCase/sublinhado) OU uma palavra com ≥ estas letras fora das comuns. */
  minDistinctiveLetters: 7,
  /** Linha média maior que isso = arquivo minificado (bundle): nomes curtos não são procurados. */
  minifiedLineLength: 300,
  /**
   * F8.12 — num arquivo minificado, o casamento de um PADRÃO declarado (`pattern`) com menos caracteres que isso não
   * conta (como o nome curto de uma palavra): lá ele casa um token de uma biblioteca empacotada — medido: uma sigla de
   * plataforma do editor de código empacotado no bundle do editor batia num padrão curto da lista privada. O fonte (não
   * minificado) continua varrido na árvore com o padrão inteiro.
   */
  minifiedPatternMinChars: 6,
  /** Até onde procurar o byte 0 para decidir "binário". */
  binarySniffBytes: 8192,
  /** Tamanho do identificador (HMAC) de uma entrada do dicionário nos relatórios (nunca o texto). */
  entryIdHex: 12,
  /** Arquivo de texto maior que isso é varrido só pelos casos "duros" (caminho, e-mail, AssetId, segredo). */
  maxTextScanBytes: 64 * 1024 * 1024,
  /**
   * Perfil de jogo EMBUTIDO em qualquer arquivo (bundle com o JSON inlinado, outro id, reformatado, objeto TS, sem as
   * notas): o arquivo leva ≥ `profileShare` dos valores ESTRUTURAIS distintos do perfil (ids de regra, macros, nomes,
   * padrões…, com ≥ `profileValueLetters` letras) OU ≥ `profileFreeShare` das suas notas/descrições (texto livre, com
   * ≥ `profileFreeMin` delas no perfil). Medido em 18/10 na árvore: o arquivo LEGÍTIMO mais parecido com um perfil leva
   * 63 % dos estruturais (o CONTRACT do importador, perfil do Salve; a tabela por regra do `logic-rules.test.ts`: 59 %)
   * e 7 % das notas; uma cópia leva ~100 %.
   */
  profileShare: 0.75,
  profileFreeShare: 0.5,
  profileFreeMin: 5,
  profileValueLetters: 4,
  /** …e nunca com menos que isto de valores presentes (perfil minúsculo não dispara à toa). */
  profileMinValues: 8,
  /** Arquivo compactado DENTRO de um alvo (`.zip`, `.gz`, `.docx`…): aberto até esta profundidade. */
  maxArchiveDepth: 2,
  /** …e só até este tamanho descompactado por arquivo compactado. */
  maxArchiveBytes: 256 * 1024 * 1024,
  /** `data:<tipo>;base64,<…>` com pelo menos estes caracteres é decodificado (bytes e texto conferidos). */
  minDataUriChars: 16,
  /** Fontes extras (F8.12): arquivo de texto maior que isso não é lido (contado em `ExtraSourceSummary.grandes`). */
  extraMaxFileBytes: 32 * 1024 * 1024,
  /** Fontes extras: um "nome" tirado de uma linha/célula de texto tem no máximo estas palavras (o resto é descrição). */
  extraNameMaxWords: 4,
  /** Fontes extras: frase com menos palavras que isso só entra com `extraShortPhraseContent` palavras de conteúdo. */
  extraShortPhraseWords: 5,
  extraShortPhraseContent: 3,
  /**
   * Fontes extras: palavra de um nome que aparece em MINÚSCULAS nos textos das fontes extras pelo menos estas vezes
   * (e não menos que metade das vezes em que aparece com maiúscula) é palavra comum do texto, não nome próprio
   * ("o jardineiro", "a mangueira"): um nome feito só dessas palavras não entra (`CaseStats.genericName`). Só conta a
   * palavra de PROSA: pedaço de ID (`nome_feliz`, `nome-sala`) e cadeia sem espaço não contam.
   */
  extraCommonLowerMin: 2,
} as const;

/** Caminhos relativos à raiz do repositório. */
export const PRIVACY_PATHS = {
  local: 'local',
  catalog: 'local/games.json',
  projects: 'local/projects',
  dist: 'local/dist',
  renders: 'local/renders',
  /** Perfis dos jogos FORA do repositório (L1): `local/profiles/<jogo>.json`. */
  profiles: 'local/profiles',
  /** Termos extras PRIVADOS do dicionário (ex. o PowerPoint de artes): `{ files, names, texts }`. */
  terms: 'local/privacy/terms.json',
  /** Da A1 (quando existir): onde está o PowerPoint de artes do SUB. */
  artSources: 'local/art-sources.json',
  /** Relatórios (só contagens, caminhos e IDs — nunca o texto achado). */
  reports: 'local/.cache/privacy',
  /** Cache dos sha256 dos assets/sites/renders (por caminho + tamanho + data). */
  hashCache: 'local/.cache/privacy/hashes.json',
  /** Sal do HMAC dos IDs das entradas (privado; criado na 1ª rodada; a lista de permissões usa esses IDs). */
  salt: 'local/privacy/salt',
  /** Exportação pública: `<exports>/<AAAA-MM-DD>/vnbobo/`. */
  exports: 'local/.cache/publicar-engine',
  /** Perfis EMBUTIDOS no repositório hoje (saem na mudança do L1). */
  builtinProfiles: 'packages/importer/src/profiles',
  allowlist: 'tools/privacy/allowlist.json',
  /** Pedidos do L1 em forma de patch (aplicados na árvore EXPORTADA enquanto o arquiteto não os aplica). */
  pedidos: 'tools/privacy/pedidos',
  /**
   * F8.12 — lista PRIVADA de fontes extras: pastas e arquivos de projetos que moram FORA do repositório (`{ "fontes":
   * [{ "nome", "pasta" | "arquivo", "tipo": "texto" | "nomes" | "catalogo" | "padroes" }] }`). Sem ela = como antes.
   */
  extraSources: 'local/privacy/fontes-extras.json',
  /** Cache dos sha256 dos arquivos de um `catalogo` dado por pasta (chave = HMAC do caminho: nenhum nome de arquivo). */
  extraHashCache: 'local/.cache/privacy/hashes-extras.json',
} as const;

/** Tipos de fonte extra (F8_DESENHO §8). */
export const EXTRA_SOURCE_TYPES = ['texto', 'nomes', 'catalogo', 'padroes'] as const;
export type ExtraSourceType = (typeof EXTRA_SOURCE_TYPES)[number];

/**
 * Padrões de cada tipo de fonte extra dada por PASTA (a entrada da lista pode trocar: `extensoes`, `campos`). Pastas
 * sempre puladas: `.git`, `node_modules`.
 */
export const EXTRA_SOURCE_DEFAULTS = {
  /** `texto`: o roteiro (`.vnr`, só o que é exibido), prosa e dados. */
  textExtensions: ['.vnr', '.md', '.markdown', '.txt', '.json', '.csv', '.tsv', '.yaml', '.yml', '.html', '.htm'],
  /** `nomes`: listas de nomes (uma por linha, coluna de tabela Markdown) e JSON (as chaves de `campos`). */
  nameExtensions: ['.json', '.md', '.markdown', '.txt', '.csv', '.tsv'],
  /** `nomes` num JSON: os valores destas chaves (ou de um mapa guardado numa delas) são nomes. */
  nameFields: ['nome', 'nomes', 'name', 'names', 'nomeExibido', 'displayName', 'apelido', 'apelidos'],
  /**
   * `catalogo` num JSON: além de SHA-256 (64 hex), AssetIds (16 hex) e nomes de mídia, os valores destas chaves — e,
   * num caminho terminado em `*`, as CHAVES dos objetos dali (`imagens.*`: os aliases do `catalogo.json` público,
   * `docs/ROTEIRO.md` §9.3).
   */
  catalogFields: ['id', 'alias', 'aliases', 'apelido', 'imagens.*'],
  /** `catalogo`: extensões de mídia (nome de arquivo no catálogo; arquivos de uma pasta-catálogo). */
  mediaExtensions: [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.avif',
    '.bmp',
    '.svg',
    '.tif',
    '.tiff',
    '.psd',
    '.kra',
    '.mp3',
    '.ogg',
    '.oga',
    '.opus',
    '.wav',
    '.m4a',
    '.flac',
    '.mp4',
    '.webm',
    '.mov',
  ],
  /** Pastas nunca percorridas. */
  skipDirs: ['.git', 'node_modules'],
} as const;

/**
 * Regras que valem num site PUBLICADO de um jogo (`cli.ts sites`; quem publica pode passar o mesmo ao `scanFiles`):
 * o texto, os nomes e as imagens do jogo são esperados ali — contam só o NOME DE ARQUIVO original escrito como nome
 * de arquivo, com o ponto e a extensão (o radical sozinho é o título do episódio, o nome de uma carta igual ao da
 * imagem dela, o id de uma faixa; "Foto do Bolo PNG" numa descrição não é `bolo.png` — W15), caminho de usuário, e-mail,
 * segredo e perfil de jogo embutido.
 */
export const SITE_SCAN = {
  onlyKinds: ['file', 'user-path', 'email', 'secret', 'game-file'],
  fileNamesOnly: true,
} as const satisfies { onlyKinds: readonly FindingKind[]; fileNamesOnly: boolean };

/** Perfis que continuam embutidos depois da mudança (`BUILTIN_PROFILES = { generic }`). */
export const ENGINE_PROFILE_IDS: readonly string[] = ['generic'];

/** Perfis dos jogos (os que vão para `local/profiles/`). */
export const GAME_PROFILE_IDS: readonly string[] = ['subteste', 'salve'];

/**
 * Exclusões da exportação pública (além de `.gitignore`): os perfis dos jogos, o arquivo `nul` solto e o que só
 * existe para a máquina do autor. Padrões no estilo glob simples (`**`, `*`).
 */
export const EXPORT_EXCLUDE: readonly string[] = [
  'local/**',
  'nul',
  'packages/importer/src/profiles/subteste.json',
  'packages/importer/src/profiles/salve.json',
  // os pedidos do L1 carregam o diff dos arquivos de hoje (perfis citados nas linhas removidas): não vão
  'tools/privacy/pedidos/**',
  '**/*.log',
  '**/*.tsbuildinfo',
];

/** Extensões sempre binárias (não são lidas como texto; conferidas por hash e, se fonte, pela assinatura). */
export const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'bmp',
  'ico',
  'tif',
  'tiff',
  'emf',
  'wmf',
  'mp3',
  'm4a',
  'aac',
  'wav',
  'ogg',
  'oga',
  'opus',
  'flac',
  'mp4',
  'webm',
  'mov',
  'mid',
  'midi',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'ttc',
  'eot',
  'fntdata',
  'exe',
  'dll',
  'node',
  'pdb',
  'zip',
  'gz',
  'br',
  'tgz',
  '7z',
  'pdf',
  'pptx',
  'pptm',
  'ppsm',
  'ppsx',
  'ppt',
  'pps',
  'xlsx',
  'docx',
  'bin',
  'wasm',
  'dat',
]);

/** Extensões de fonte (assinatura conferida em `fonts.ts`). */
export const FONT_EXTENSIONS: ReadonlySet<string> = new Set(['woff', 'woff2', 'ttf', 'otf', 'ttc', 'eot', 'fntdata']);

/** Arquivos de apresentação do PowerPoint: nunca na árvore (checklist 2). */
export const POWERPOINT_EXTENSIONS: ReadonlySet<string> = new Set(['pptx', 'pptm', 'ppsm', 'ppsx', 'ppt', 'pps']);

/**
 * Famílias da Microsoft/Monotype (DIRECAO #26): uma fonte com uma destas famílias (ou o arquivo com um destes nomes)
 * bloqueia. Mencionar o NOME no código (tabela de substituição) não é hospedar a fonte — só arquivos contam.
 */
export const MS_FONT_FAMILIES: readonly string[] = [
  'arial',
  'arial black',
  'arial narrow',
  'arial rounded mt bold',
  'arial unicode ms',
  'bahnschrift',
  'book antiqua',
  'bookman old style',
  'calibri',
  'calibri light',
  'cambria',
  'cambria math',
  'candara',
  'century',
  'century gothic',
  'comic sans ms',
  'consolas',
  'constantia',
  'corbel',
  'courier new',
  'ebrima',
  'franklin gothic',
  'franklin gothic medium',
  'gabriola',
  'gadugi',
  'garamond',
  'georgia',
  'gill sans mt',
  'impact',
  'leelawadee ui',
  'lucida console',
  'lucida sans unicode',
  'malgun gothic',
  'marlett',
  'microsoft sans serif',
  'ms gothic',
  'ms mincho',
  'ms pgothic',
  'mv boli',
  'nirmala ui',
  'palatino linotype',
  'rockwell',
  'segoe print',
  'segoe script',
  'segoe ui',
  'segoe ui emoji',
  'segoe ui symbol',
  'simsun',
  'sitka',
  'sylfaen',
  'symbol',
  'tahoma',
  'times new roman',
  'trebuchet ms',
  'verdana',
  'webdings',
  'wingdings',
  'yu gothic',
];

/** Radicais de arquivo de fonte da Microsoft (ex. `comic.ttf`, `calibrib.ttf`, `segoeui.ttf`). */
export const MS_FONT_FILE_RE =
  /^(arial|ariblk|arialbd|ariali|arialbi|arlrdbd|calibri[a-z]?|cambria[a-z]*|candara[a-z]?|comic[a-z]{0,2}|consola[a-z]?|constan[a-z]?|corbel[a-z]?|cour[a-z]{0,2}|georgia[a-z]?|impact|lucon|micross|segoe[a-z]*|seguisym|seguiemj|tahoma[a-z]{0,2}|times[a-z]{0,2}|trebuc[a-z]{0,3}|verdana[a-z]?|webdings|wingding[a-z]?|gadugi[a-z]?|bahnschrift|gill[a-z]*|rock[a-z]{0,3}|gara[a-z]*|bookos[a-z]?|framd[a-z]?|pala[a-z]{0,2}|sylfaen|symbol|mvboli|msgothic|msmincho|simsun[a-z]*|malgun[a-z]*|yugoth[a-z]*|nirmala[a-z]?|ebrima[a-z]?|leelaw[a-z]*)\.(ttf|ttc|otf|woff2?|eot)$/i;

/** Fornecedores (OS/2 `achVendID`) da Microsoft/Monotype. Fonte com licença livre declarada (OFL/Apache) passa. */
export const MS_FONT_VENDORS: ReadonlySet<string> = new Set(['MS  ', 'MSFT', 'MONO', 'MT  ', 'AGFA', 'TMC ']);
