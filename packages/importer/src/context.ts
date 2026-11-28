/**
 * Contextos COMPARTILHADOS da importação. Este arquivo é o contrato interno entre os
 * módulos do importador (dono: arquiteto; mudanças aqui exigem avisar todos os agentes
 * do importador e rodar os testes de todos os módulos).
 *
 * Hierarquia: ImportContext (projeto) → FileContext (um .pptm = um capítulo) →
 * SlideContext (um slide) → ShapeContext (posição na árvore de shapes).
 *
 * F7 (PLANO_F7 §3): o S0 publicou aqui os tipos da importação no navegador (`DataDirSource`, `AssetSink`,
 * `ImportOptions.sink`) SEM mudar comportamento; depois do S0 este arquivo fica CEDIDO à I1 (importador no
 * navegador) durante a F7. A I1 separou o que os módulos da conversão leem (`ImportSettings`, comum ao núcleo
 * puro e à entrada Node) do que só a entrada Node usa (`ImportOptions`: caminhos, `outDir`) e ligou o `sink`.
 */
import type {
  AssetEntry,
  AssetId,
  AssetOrigin,
  ChapterId,
  Fill,
  FontUsage,
  ImportWarning,
  JsonObject,
  MacroRuleProfile,
  MacroUsage,
  ObjectId,
  PatchFile,
  Project,
  SectionFile,
  SlideId,
  UnresolvedRef,
  WarningCode,
} from '@vnbobo/format';
import type { OoxmlPackage, Relationships, SlideEntry } from './pkg/package.ts';
import type { XElement } from './pkg/xml.ts';
import type { Theme } from './theme/theme.ts';
import type { VbaProject } from './vba/vba.ts';

export interface ImportSourceSpec {
  chapter: ChapterId;
  title?: string;
  /**
   * Entrada Node: caminho ABSOLUTO do .pptx/.pptm/.ppsm (aberto só para leitura). Núcleo puro (F7, I1): o nome do
   * arquivo (sem caminho) — só aparece em mensagens.
   */
  file: string;
}

/**
 * O que a conversão lê das opções (`ImportContext.options`) — comum ao núcleo puro (`importProjectCore`, Worker) e à
 * entrada Node (`importProject`). Nada de caminho de gravação aqui.
 */
export interface ImportSettings {
  projectId: string;
  title: string;
  sources: readonly ImportSourceSpec[];
  profile: MacroRuleProfile;
  patches?: PatchFile[];
  /** Incluir ocultos que nada alcança (rascunhos). Padrão false (privacidade). */
  keepDrafts?: boolean;
  /** false = só converte e relata (sem gravar mídia/projeto), como o `survey` do protótipo. */
  write?: boolean;
  /**
   * Restringe a alguns slides por capítulo (posição 1-based) — depuração. Capítulo AUSENTE de
   * `only` não é importado. Referências pendentes a slides/objetos não importados E a capítulos
   * das fontes deixados de fora (ex. `startChapter ep1` no launcher) viram avisos
   * `project.integrity` no relatório ("referência fora da importação parcial"), não erros; os
   * rascunhos não são removidos.
   */
  only?: Partial<Record<ChapterId, number[]>>;
  log?: (message: string) => void;
  /** Relógio injetável (testes determinísticos). */
  now?: () => Date;
}

export interface ImportOptions extends ImportSettings {
  sources: ImportSourceSpec[];
  /** Pasta do projeto a gravar (ex. `local/projects/<id>`). */
  outDir: string;
  /**
   * Pasta `Data` do SUB TESTE (tabelas `.lab` e `Musicas/`), lida no Node (`nodeDataDir`/`localDataFiles`). No núcleo
   * puro (F7, I1) a mesma pasta chega como `DataDirSource`.
   */
  dataDir?: string;
  /**
   * Mídia em FLUXO (F7_DESENHO §11): cada asset NOVO vai para o `sink` assim que é registrado, sem o registro guardar
   * os bytes (teto de bytes retidos pelo importador: 64 MiB — PLANO_F7 I1 (c)). Ligado pela I1 (F7): com `write`, a
   * entrada Node grava os assets por um sink próprio (pasta de estágio → `assets/` depois da validação); este, se
   * passado, recebe os mesmos bytes ANTES (para medir ou copiar; não os guarde além do `put`).
   */
  sink?: AssetSink;
}

/**
 * Pasta de dados do jogo (a `Data/` do SUB TESTE) como fonte SÓ DE LEITURA, na forma que serve no Node (uma pasta) e
 * no navegador (`FileSystemDirectoryHandle` aberto só para leitura, ou os `File` de um `<input webkitdirectory>`,
 * num Worker) — F7_DESENHO §11. Assíncrona por causa do navegador; os passos de lógica (síncronos, `DataFiles` de
 * `actions/data.ts`) recebem o que o núcleo já leu (`dataFilesFrom`). Caminhos relativos com `/`; nada fora da pasta
 * (`..`) é lido.
 *
 * Tipo publicado pelo S0 da F7 (17/10/2026); ligado ao núcleo puro pela I1 (`importProjectCore`, `./core`).
 */
export interface DataDirSource {
  /** Nome para mensagens e relatório (o nome da pasta — nunca um caminho absoluto). */
  readonly name: string;
  /** Todos os arquivos (recursivo), relativos à pasta, com `/`, em ordem estável. */
  list(): Promise<readonly string[]>;
  /** Bytes de um arquivo; `undefined` = não existe ou está fora da pasta. */
  read(path: string): Promise<Uint8Array | undefined>;
  /**
   * Leitura SÍNCRONA, quando o ambiente tem (Node: `readFileSync`; Worker: `FileReaderSync` sobre os `File` já
   * listados). Com ela o núcleo NÃO pré-carrega a pasta: cada arquivo é lido quando o passo de lógica pede e a mídia
   * vai ao `sink` por releitura (o passo síncrono não prende 140 MB de músicas). Sem ela, o núcleo lê a pasta inteira
   * antes do passo (reserva: memória = tamanho da pasta).
   */
  readSync?(path: string): Uint8Array | undefined;
}

/**
 * Destino da mídia em FLUXO (F7_DESENHO §11): o escritor do servidor (`dev/import-route.ts`, I2), da pasta do
 * computador (handle) ou o `writeProject` da CLI.
 *
 * Tipo publicado pelo S0 da F7 (17/10/2026); a I1 o liga (ver `ImportOptions.sink`).
 */
export interface AssetSink {
  /**
   * Recebe os bytes de um asset NOVO assim que o registro o cria — uma vez por `AssetId` (o dedupe é do registro).
   * Os bytes passam a ser DO ESCRITOR (podem ser transferidos para outra thread): o importador não os lê nem os guarda
   * depois. Uma `Promise` = contrapressão: o importador espera antes de seguir.
   *
   * `ext` = extensão sem ponto, a mesma do `AssetEntry.file` (`assets/<id>.<ext>`). A poda do fim (assets sem
   * referência) acontece DEPOIS: o escritor também recebe assets que não ficam no `project.assets` final e descarta os
   * que sobrarem ao terminar.
   */
  put(id: AssetId, ext: string, bytes: Uint8Array): void | Promise<void>;
}

export interface WarningLocation {
  chapter?: ChapterId;
  slideId?: SlideId;
  objectId?: ObjectId;
  shapeName?: string;
  data?: JsonObject;
}

/** Coletor de avisos (severidade padrão vem de `WARNING_CODES`). */
export interface WarningSink {
  add(code: WarningCode, message: string, where?: WarningLocation): void;
  readonly list: readonly ImportWarning[];
}

/** Registro de assets com dedupe por SHA-256 (o AssetId é o prefixo de 16 hex). */
export interface AssetRegistry {
  /** Registra bytes e devolve o ID (o mesmo para bytes iguais, de qualquer capítulo). */
  add(bytes: Uint8Array, origin: AssetOrigin, originalName: string): AssetId;
  /** Anota um tamanho em que o asset aparece (pt) — mantém o máximo. */
  noteDisplay(id: AssetId, wPt: number, hPt: number): void;
  get(id: AssetId): AssetEntry | undefined;
  entries(): Record<AssetId, AssetEntry>;
  bytesOf(id: AssetId): Uint8Array;
  /**
   * (F7, I1) Registro num ponto ASSÍNCRONO (mídia lida do pacote): SHA-256 pelo `crypto.subtle` quando houver e
   * contrapressão do `sink`. Opcional (registros de teste); quem chama usa `registerAssetAsync` (`media/media.ts`).
   */
  addAsync?(bytes: Uint8Array, origin: AssetOrigin, originalName: string): Promise<AssetId>;
  /** (F7, I1) Entrega ao `sink` o que ficou pendente nos passos síncronos (releitura da pasta de dados). */
  flush?(): Promise<void>;
}

export interface FontCollector {
  note(family: string, chars: number, slideId: SlideId): void;
  /** A família já foi registrada (por qualquer módulo)? Barato — sem montar `usage()`. */
  has(family: string): boolean;
  usage(): FontUsage[];
}

export interface MacroCollector {
  note(u: Omit<MacroUsage, 'count' | 'resolved' | 'rules'> & { resolved: boolean; rule?: string }): void;
  list(): MacroUsage[];
}

/** Rascunho do projeto montado pelo orquestrador (todos os capítulos), antes da validação. */
export interface ProjectDraft {
  project: Project;
  sections: SectionFile[];
}

/**
 * Passo no nível do PROJETO: edições que atravessam slides/capítulos e não cabem em
 * `convertSlide` (que vê um slide por vez). Ex.: o tratador `assassinar` atribui `identity`
 * (`<capítulo>:<nome>`) aos shapes com aquele nome em OUTROS slides.
 */
export type ProjectPass = (draft: ProjectDraft, ctx: ImportContext) => void;

/**
 * `ImportContext.options`: as configurações da conversão; quando quem chama é a entrada Node, também os campos dela
 * (`outDir`, `dataDir`, `sink`) — nenhum módulo da conversão os lê.
 */
export type ImportContextOptions = ImportSettings & Partial<Pick<ImportOptions, 'outDir' | 'dataDir' | 'sink'>>;

export interface ImportContext {
  readonly options: ImportContextOptions;
  readonly warnings: WarningSink;
  readonly assets: AssetRegistry;
  readonly fonts: FontCollector;
  readonly macros: MacroCollector;
  readonly unresolved: UnresolvedRef[];
  /**
   * Agenda um passo de projeto. O orquestrador (`importProject`) roda TODOS, na ordem em que
   * foram agendados (um passo pode agendar outro), depois de converter todos os slides de todos
   * os capítulos e ANTES de (ordem real, T02): passo de lógica do T05 (`runLogicProjectPasses`:
   * parâmetros do perfil, zonas de música + faixas, tabelas `.lab` + variáveis) → módulos usados
   * → fontes substitutas → rascunhos (privacidade) → `applyPatches(…, { tables })` → poda de
   * assets → `checkProjectIntegrity` (AVISOS → relatório como `project.integrity`) →
   * `buildReport` → validação (`validateProject` + `validateSectionFile` + erros de
   * integridade) → gravação.
   */
  defer(label: string, pass: ProjectPass): void;
  /** Passos agendados (o orquestrador lê; os testes também). */
  readonly deferred: readonly { label: string; pass: ProjectPass }[];
}

/** Um arquivo de origem (= um capítulo). */
export interface FileContext {
  readonly ctx: ImportContext;
  readonly chapter: ChapterId;
  readonly source: ImportSourceSpec;
  readonly pkg: OoxmlPackage;
  /** Tema do mestre principal (slides com outro mestre usam `SlideContext.theme`). */
  readonly theme: Theme;
  readonly slides: readonly SlideEntry[];
  /** Número de slide (1-based, contando ocultos — numeração do VBA) → SlideId. */
  slideIdByIndex(index: number): SlideId | null;
  /** Parte (`ppt/slides/slide12.xml`) → SlideId (para `hlinksldjump`). */
  slideIdByPart(part: string): SlideId | null;
  readonly vba: VbaProject | null;
  /** Nomes de procedimentos do VBA (`Modulo.Proc` e `Proc`), para detectar macro inexistente. */
  readonly vbaProcedures: ReadonlySet<string>;
}

/** Um slide em conversão. */
export interface SlideContext {
  readonly file: FileContext;
  readonly entry: SlideEntry;
  readonly slideId: SlideId;
  /** Raiz `p:sld`. */
  readonly xml: XElement;
  readonly rels: Relationships;
  readonly layout: { part: string; xml: XElement; rels: Relationships };
  readonly master: { part: string; xml: XElement; rels: Relationships };
  readonly theme: Theme;
  /** `p:cNvPr id` → ObjectId (`<slideId>/<shapeId>`). */
  objectId(shapeId: number): ObjectId;
  warn(code: WarningCode, message: string, where?: Omit<WarningLocation, 'chapter' | 'slideId'>): void;
}

/** Informação mínima de um shape (para regras de macro e diagnósticos). */
export interface ShapeInfo {
  shapeId: number;
  name: string;
  objectId: ObjectId;
  element: 'sp' | 'pic' | 'grpSp' | 'cxnSp' | 'graphicFrame' | 'control' | 'contentPart';
  /** Texto plano (para `shapeText` em regras e `$text(Nome)`). */
  text: string;
}

/** Posição na árvore de shapes. */
export interface ShapeContext {
  readonly slide: SlideContext;
  /** Grupos ancestrais, do topo para o mais próximo (último = pai direto). */
  readonly ancestors: readonly ShapeInfo[];
  /** Preenchimento do grupo, para filhos com `a:grpFill`. */
  readonly groupFill?: Fill;
}
