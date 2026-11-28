/**
 * Saída do build (`vnbobo build`) — contrato entre `@vnbobo/assets`/`@vnbobo/cli`
 * (escrevem) e `@vnbobo/player` (lê no navegador).
 *
 * Layout publicado (raiz do site estático, ex. `local/dist/<id>/`):
 *
 *   index.html, assets/…            ← bundle do player (Vite)
 *   manifest.webmanifest, sw.js     ← PWA (casca do app)
 *   game/project.json               ← `Project` (sem campos privados: sem `import`, assets sem `origin`/`derivedFrom`)
 *   game/build.json                 ← `BuildManifest` (este tipo)
 *   game/retained.json              ← `{ "files": [...] }`: pedaços da versão PUBLICADA anterior mantidos (F7), FORA
 *                                     deste manifesto
 *   game/chapters/<cap>/<seção>.<n>.<hash8>.json  ← PEDAÇOS da seção (`chunkSlides` slides cada; F7: hash no nome)
 *   game/data/<tabela>.json
 *   game/scripts/<módulo>.js        ← módulos de script do projeto, já empacotados
 *   game/media/<arquivo>            ← imagens (variantes), áudio, vídeo
 *   game/fonts/fonts.css + *.woff2  ← só fontes livres
 *   game/cover.<hash>.jpg           ← capa da prévia de link (Open Graph), FORA deste manifesto
 *
 * Todos os caminhos aqui são RELATIVOS a `game/`. O player nunca monta URL com hash
 * por conta própria: sempre consulta este manifesto.
 */
import type { AssetId } from './common.ts';

export interface BuiltFile {
  /** Caminho relativo a `game/`, ex. `media/9c1e04d2a3f9c2e1.webp`. */
  file: string;
  mime: string;
  bytes: number;
  /** Dimensões em px (imagens/vídeo). */
  w?: number;
  h?: number;
  /**
   * Depois da F8 (PE43 — aditivo e opcional): o arquivo mora DENTRO de um pacote de mídia (`BuildManifest.packs`) —
   * os bytes `[pack.offset, pack.offset + bytes)` do pacote `pack.file` são EXATAMENTE os do arquivo (sem recompressão).
   * Com `pack`, `file` continua o nome LÓGICO (identidade e chave de cache; ele NÃO existe no site). Ausente = o arquivo
   * está solto em `game/<file>`, como sempre. Quem precisa da URL de rede usa `builtFileFetchPath`.
   */
  pack?: BuiltFilePackRef;
}

/** PE43 — onde um `BuiltFile` mora dentro de um pacote de mídia (`BuiltFile.pack`). */
export interface BuiltFilePackRef {
  /** Caminho do pacote relativo a `game/` (chave de `BuildManifest.packs`), ex. `media/packs/3.1a2b3c4d.bin`. */
  file: string;
  /** Início do arquivo dentro do pacote (bytes, inteiro ≥ 0). O fim é `offset + BuiltFile.bytes`. */
  offset: number;
}

/** PE43 — um pacote de mídia (`BuildManifest.packs`): a concatenação crua dos arquivos que o citam. */
export interface MediaPackInfo {
  /** Tamanho do pacote (bytes) = soma dos `bytes` dos arquivos dele (sem cabeçalho nem preenchimento). */
  bytes: number;
  /** SHA-256 (64 hex minúsculos) dos bytes do pacote. */
  sha256: string;
  /**
   * Depois da F8 (PE49 — aditivo e opcional): as SEÇÕES (`"<capítulo>/<seção>"`, chaves de `BuildManifest.sections`)
   * cujos slides — RESOLVIDOS, como o runtime monta — citam algum arquivo deste pacote, na ordem do projeto, sem
   * repetir. Índice para quem baixa por capítulo/seção e para a política de memória do leitor;
   * NÃO é necessário para ler o pacote (o leitor de antes o ignora). Ausente = desconhecido (os pacotes do PE43).
   */
  sections?: string[];
}

export interface BuildManifest {
  format: 'novelo-build/1';
  projectId: string;
  /** ISO 8601. */
  builtAt: string;
  engineVersion: string;
  /**
   * Chave `imageVariantKey(ref)` → arquivo da variante (com operações de cor assadas). Inclui
   * GIF animado (convertido em WebP animado) e as imagens usadas só pelas tabelas (ex. cartas:
   * chave = o próprio AssetId, sem `colorOps`). Duas chaves podem apontar para o MESMO arquivo.
   */
  images: Record<string, BuiltFile>;
  /** AssetId → arquivo (áudio, vídeo, fontes do projeto). Imagens — inclusive GIF — ficam em `images`. */
  media: Record<AssetId, BuiltFile>;
  /** CSS com os `@font-face`, relativo a `game/` (ex. `fonts/fonts.css`). */
  fontsCss: string;
  /**
   * `<capítulo>/<seção>` → arquivos publicados da seção, em ordem. O pedaço k contém os
   * slides nas posições [k·chunkSlides, (k+1)·chunkSlides) de `Section.slides` (o player
   * calcula o pedaço de um slide sem índice extra). Seções grandes (o JANTAR não tem seções;
   * o importador cria seções sintéticas) não obrigam a baixar MB de JSON de uma vez.
   * Conteúdo de um pedaço: um `SectionFile` com SÓ os slides dele (forma do build; o player valida
   * com o validador de seção) — o player aceita também uma lista de slides. Nome (F7, B1 — FORMATO §12):
   * `chapters/<cap>/<seção>.<n>.<hash8>.json`, `hash8` = 8 hex do sha256 do JSON PUBLICADO do pedaço
   * (mesmo conteúdo, mesmo nome; conteúdo novo, nome novo — quem joga com o `build.json` velho nunca recebe um
   * pedaço novo com o nome de um velho). O tipo não muda: o player nunca monta o nome, sempre lê esta lista.
   * Antes da F7 os nomes eram fixos (`<seção>.<n>.json`) — o player aceita os dois.
   */
  sections: Record<string, string[]>;
  /** Slides por pedaço de seção (padrão `SECTION_CHUNK_SLIDES`). */
  chunkSlides: number;
  /** Tabelas: id → arquivo. */
  tables: Record<string, string>;
  /** Módulos de script do projeto (`ModuleDecl.entry = scripts/…`): id → JS empacotado. */
  scripts?: Record<string, string>;
  /** Bytes totais publicados (relatório de peso). */
  totalBytes: number;
  /**
   * F7 (W15, G4 — aditivo e opcional): SHA-256 (64 hex minúsculos) dos BYTES de `game/project.json` como o build
   * os gravou (UTF-8, sem BOM). O player confere o par `project.json` + `build.json` relido na recuperação de versão
   * (R1, `versionMismatch`) e na abertura: um `project.json` de uma publicação com o `build.json` de outra (cache da
   * hospedagem no meio da troca) é recusado mesmo quando o número de pedaços e os assets não mudaram. Ausente (site
   * de antes da W15, prévia do editor/CLI) = a conferência estrutural de sempre.
   */
  projectSha256?: string;
  /**
   * F8 (S0 marco 1; F8.06 — aditivo e opcional): a VARIANTE PEQUENA (~320 px de largura, WebP, ≤ 30 KB) de cada imagem
   * que pode ser miniatura de save (`SaveData.thumb`), por `AssetId`. Todo arquivo citado existe no site. Ausente = o
   * slot fica sem miniatura.
   */
  thumbs?: Record<AssetId, BuiltFile>;
  /**
   * F8 (S0 marco 1; F8.01): com que ENGINE o site foi gerado — a versão do pacote e, quando há git, o commit (40 hex
   * minúsculos) e se a árvore estava suja. Nenhum caminho. Ausente = build de antes da F8.
   */
  engine?: BuildEngineInfo;
  /**
   * Depois da F8 (PE43 — aditivo e opcional): pacotes de mídia — caminho do pacote (relativo a `game/`) → tamanho e
   * hash. Só o pacote do itch.io os grava hoje (limite de 1.000 arquivos): as imagens (`images`/`thumbs`) agrupadas em
   * poucos arquivos, cada uma com `BuiltFile.pack`. Áudio, vídeo e fontes ficam soltos. Ausente = nenhum pacote (todo
   * site de antes e todo site que não precisou). Regras cruzadas: `mediaPackIssues`.
   */
  packs?: Record<string, MediaPackInfo>;
}

/** F8 (F8.01) — `BuildManifest.engine`. */
export interface BuildEngineInfo {
  /** Versão do pacote da engine (`package.json`). */
  version: string;
  /** Commit do git (40 hex minúsculos), quando há git. */
  commit?: string;
  /** A árvore de trabalho tinha mudanças sem commit, quando há git. */
  dirty?: boolean;
}
