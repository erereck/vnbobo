/**
 * Tipos da importação compartilhados entre importador, CLI, verificador, ferramenta de
 * fidelidade e (futuramente) o editor: relatório, avisos, perfis de regras de macro e patches.
 */
import type { ChapterId, JsonObject, JsonValue, ObjectId, SlideId, TableId } from './common.ts';
import type { AssetKind, ImportSource, VariableDef, VariableType } from './project.ts';
import type { SlideKind } from './slide.ts';

export type Severity = 'info' | 'warn' | 'error';

/**
 * Catálogo de códigos de aviso. Código novo? Adicione AQUI (com severidade padrão e
 * descrição pt-BR) — todos os pacotes usam este catálogo, e o relatório agrupa por código.
 */
export const WARNING_CODES = {
  'pkg.partMissing': { severity: 'error', description: 'Parte referenciada não existe no pacote.' },
  'pkg.xmlError': { severity: 'error', description: 'XML inválido numa parte do pacote.' },
  'slide.graphicFrame': { severity: 'warn', description: 'Tabela, gráfico, SmartArt ou OLE (não suportado).' },
  'slide.placeholder': {
    severity: 'warn',
    description:
      'Parte do layout ou do Slide Mestre que não foi importada: formas do mestre/layout, aparência herdada de um espaço reservado ou espaço reservado sem posição.',
  },
  'geometry.unknownPreset': { severity: 'warn', description: 'Forma pronta sem definição; desenhada como retângulo.' },
  'geometry.customEval': { severity: 'warn', description: 'Fórmula de forma livre não pôde ser avaliada.' },
  'fill.pattern': { severity: 'info', description: 'Preenchimento com padrão (o renderer pode aproximar).' },
  'fill.groupGradient': {
    severity: 'warn',
    description: 'Preenchimento de grupo com gradiente/imagem copiado para o filho (a caixa de referência muda).',
  },
  'fill.backgroundApprox': {
    severity: 'info',
    description:
      'Preenchimento "fundo do slide" (useBgFill) emulado de forma aproximada (forma ou grupo girado/espelhado).',
  },
  'line.gradient': { severity: 'info', description: 'Contorno com gradiente (aproximado).' },
  'effect.3d': {
    severity: 'warn',
    description: 'Extrusão/bisel/material 3D sem campo no formato (XML guardado em origin.raw; candidato a raster).',
  },
  'effect.scene3d': { severity: 'info', description: 'Câmera 3D (scene3d) reproduzida com CSS 3D.' },
  'effect.perspectiveShadow': { severity: 'info', description: 'Sombra em perspectiva (aproximada).' },
  'effect.unsupported': { severity: 'warn', description: 'Efeito de forma não suportado.' },
  'image.wdpIgnored': { severity: 'info', description: 'Camada .wdp (JPEG XR) ignorada; o blip já tem os efeitos.' },
  'image.disguisedFormat': { severity: 'info', description: 'Formato real difere da extensão (ex. BMP em .png).' },
  'image.colorOpUnsupported': { severity: 'warn', description: 'Ajuste de cor de imagem não suportado.' },
  'image.missing': { severity: 'error', description: 'Imagem referenciada não existe.' },
  'image.vector': { severity: 'info', description: 'Imagem WMF/EMF (não suportada no navegador).' },
  'text.fontSubstituted': { severity: 'info', description: 'Fonte substituída por uma livre.' },
  'text.fontUnknown': { severity: 'warn', description: 'Fonte sem substituta definida; usa a genérica.' },
  'text.decorativeFont': {
    severity: 'warn',
    description: 'Fonte decorativa sem equivalente (candidata a virar imagem).',
  },
  'text.symbolFont': {
    severity: 'warn',
    description:
      'Fonte de símbolos (Wingdings/Webdings/Symbol): caracteres da área privada mapeados para Unicode ou marcados para raster.',
  },
  'text.3d': {
    severity: 'warn',
    description: 'Texto 3D/extrusão sem campo no formato (XML guardado em origin.raw; candidato a raster).',
  },
  'text.warp': { severity: 'warn', description: 'WordArt deformado (prstTxWarp) não suportado.' },
  'text.overflowRisk': { severity: 'warn', description: 'Texto pode transbordar a caixa com a fonte substituta.' },
  'text.dataHidden': { severity: 'info', description: 'Texto-dado invisível convertido em variável.' },
  // F5 (W9, pedido 1 da I01): o importador marca `text.role` dialogue/speaker pelos perfis.
  'text.roleAmbiguous': {
    severity: 'info',
    description:
      'Papel de fala ambíguo: a caixa casa com regras ou semelhantes de papéis diferentes, ou já tem outro papel; ficou com o papel que tinha (ou sem papel).',
  },
  'anim.filterApprox': { severity: 'info', description: 'Filtro de animação aproximado por esmaecer.' },
  'anim.attrUnsupported': { severity: 'warn', description: 'Atributo animado não suportado.' },
  'anim.behaviorUnsupported': { severity: 'warn', description: 'Comportamento de animação não suportado.' },
  'anim.iterateWord': { severity: 'info', description: 'Animação por palavra.' },
  'anim.clickInKiosk': { severity: 'info', description: 'Efeito "ao clicar" num slide em modo quiosque.' },
  'anim.triggerMediaDropped': {
    severity: 'info',
    description: 'ppaction://media redundante num gatilho de sequência interativa descartado.',
  },
  'anim.targetMissing': {
    severity: 'warn',
    description: 'Efeito, comportamento, sequência interativa ou bldP descartado: o alvo não existe entre os objetos.',
  },
  'anim.approx': {
    severity: 'info',
    description:
      'Recurso de tempo sem campo no formato, aproximado sem ele (p14:bounceEnd, condição por evento, accumulate, repeatDur…).',
  },
  'transition.approx': { severity: 'info', description: 'Transição exótica aproximada por esmaecer.' },
  'transition.sound': { severity: 'info', description: 'Som de transição.' },
  'action.macroUnresolved': { severity: 'warn', description: 'Macro sem regra de conversão.' },
  'action.macroMissing': { severity: 'warn', description: 'Macro não existe no VBA (link morto no original).' },
  'action.badParameter': {
    severity: 'warn',
    description: 'Parâmetro inválido no nome do shape (ex. PassarSld em "Imagem 4").',
  },
  'action.deadLink': { severity: 'error', description: 'Destino de ação não existe.' },
  'action.windowsOnly': {
    severity: 'info',
    description: 'Ação só do Windows/PowerPoint descartada (Discord, registro…).',
  },
  'action.external': { severity: 'warn', description: 'Ação de arquivo/programa externo sem equivalente web.' },
  'action.sound': { severity: 'info', description: 'Som ao clicar convertido.' },
  'action.dropped': {
    severity: 'info',
    description: 'Ação do original descartada por decisão do perfil (ex. clique acidental — DECISOES #18c).',
  },
  // W19 (fechamento; pedido 2 do grupo pipeline) — antes `project.integrity` (contorno do conserto)
  'action.approx': {
    severity: 'warn',
    description:
      'Link convertido em parte: Zoom com "Voltar ao Zoom" cujo último slide avança sozinho ("Após") ou não tem avanço genérico; apresentação personalizada fora de sequência (vai ao 1º slide dela).',
  },
  'data.imageApprox': {
    severity: 'info',
    description: 'Imagem de linha de tabela achada por nome aproximado (o nome no original diverge do arquivo).',
  },
  'data.file': {
    severity: 'warn',
    description:
      'Arquivo de dados (.lab) ausente, inválido ou sem mapeamento no perfil; linha, campo ou tipo inesperado.',
  },
  'data.ignored': {
    severity: 'info',
    description: 'Arquivo de dados ignorado de propósito (save ou estado do jogador do original).',
  },
  'media.external': { severity: 'warn', description: 'Mídia vinculada fora do arquivo.' },
  'media.unsupportedFormat': { severity: 'warn', description: 'Formato de mídia não suportado no navegador.' },
  'control.activex': { severity: 'info', description: 'Controle ActiveX convertido.' },
  'control.unsupported': { severity: 'warn', description: 'Controle ActiveX sem equivalente.' },
  'cleanup.removed': { severity: 'info', description: 'Shape técnico removido (Timer, Save, marcadores).' },
  'privacy.altText': { severity: 'info', description: 'Texto alternativo com caminho local removido.' },
  'privacy.draftDropped': { severity: 'info', description: 'Slide oculto inalcançável (rascunho) deixado de fora.' },
  'project.integrity': {
    severity: 'warn',
    description:
      'Aviso de checkProjectIntegrity (ex. referência a slide, objeto ou capítulo deixado de fora por uma importação parcial).',
  },
  'patch.applied': { severity: 'info', description: 'Patch de correção aplicado.' },
  'patch.targetLost': {
    severity: 'warn',
    description: 'Patch perdeu o alvo (o ORIGINAL mudou: sourceHash diferente).',
  },
  'patch.testFailed': {
    severity: 'warn',
    description: 'Operação "test" do patch falhou (o JSON convertido mudou); patch não aplicado.',
  },
  'patch.convertedChanged': {
    severity: 'info',
    description: 'O JSON convertido do alvo mudou desde o patch (o importador evoluiu); patch aplicado.',
  },
  'vba.parse': { severity: 'warn', description: 'Trecho de VBA não pôde ser interpretado.' },
} as const satisfies Record<string, { severity: Severity; description: string }>;

export type WarningCode = keyof typeof WARNING_CODES;

export interface ImportWarning {
  code: WarningCode;
  severity: Severity;
  /** Mensagem pt-BR específica do caso. */
  message: string;
  chapter?: ChapterId;
  slideId?: SlideId;
  objectId?: ObjectId;
  shapeName?: string;
  data?: JsonObject;
}

export interface MacroUsage {
  /** Nome completo como no XML (ex. `Slide215.Save`). */
  macro: string;
  chapter: ChapterId;
  trigger: 'click' | 'hover';
  count: number;
  resolved: number;
  /** IDs das regras que resolveram. */
  rules: string[];
  /**
   * Usos por regra (ID da regra → nº de usos que ela resolveu), para o relatório separar, na
   * MESMA macro, os usos quebrados (ex. `nomeInvalido`) dos bons. Opcional (aditivo).
   */
  byRule?: Record<string, number>;
  category: 'nav' | 'system' | 'module' | 'drop' | 'unknown';
  /** A macro existe no VBA do arquivo? (false = link morto no original). */
  existsInVba: boolean;
}

export interface UnresolvedRef {
  kind: 'macro' | 'slide' | 'asset' | 'shape' | 'expression';
  chapter: ChapterId;
  slideId?: SlideId;
  objectId?: ObjectId;
  shapeName?: string;
  macro?: string;
  detail: string;
}

export interface FontUsage {
  /** Família autorada. */
  family: string;
  chars: number;
  runs: number;
  slides: number;
  substitute?: string;
  metricCompatible?: boolean;
  decorative?: boolean;
}

export interface WeightReport {
  /** Soma dos arquivos de origem. */
  sourceBytes: number;
  /** Mídia antes do pipeline (após dedupe). */
  mediaBytes: number;
  /** Bytes economizados pelo dedupe por hash. */
  dedupedBytes: number;
  byKind: Partial<Record<AssetKind, { count: number; bytes: number }>>;
  /** Preenchido pelo build (`vnbobo build`). */
  builtBytes?: number;
}

export interface ChapterImportStats {
  id: ChapterId;
  file: string;
  slides: number;
  hidden: number;
  objects: number;
  effects: number;
  warnings: number;
  slidesWithoutWarnings: number;
}

/** Resumo de fidelidade (escrito por `tools/fidelity`). */
export interface FidelitySummary {
  generatedAt: string;
  /** `static` = sem timeline (igual ao export do PowerPoint); `end` = fim das animações. */
  mode: 'static' | 'end';
  /** Diferença média (0 = idêntico, 1 = tudo diferente). */
  meanDiff: number;
  slides: { slideId: SlideId; diff: number; diffPixels: number }[];
}

/** Resumo do verificador de fluxo (escrito por `@vnbobo/verify`). */
export interface FlowSummary {
  generatedAt: string;
  reachable: number;
  unreachable: SlideId[];
  deadEnds: SlideId[];
  deadLinks: { from: SlideId; objectId?: ObjectId; target: string }[];
}

export interface ImportReport {
  format: 'novelo-import-report/1';
  projectId: string;
  generatedAt: string;
  importerVersion: string;
  profile: string;
  durationMs: number;
  sources: (ImportSource & { slides: number; hidden: number; mediaBytes: number })[];
  chapters: ChapterImportStats[];
  warnings: ImportWarning[];
  macros: MacroUsage[];
  unresolved: UnresolvedRef[];
  fonts: FontUsage[];
  weight: WeightReport;
  /** Módulos VBA extraídos (guardados em `import/vba/<capítulo>/<módulo>.bas` como referência). */
  vba?: { chapter: ChapterId; module: string; lines: number; file: string }[];
  patches?: { id: string; status: 'applied' | 'lost' | 'skipped'; detail?: string }[];
  fidelity?: FidelitySummary;
  flow?: FlowSummary;
}

// ---------------------------------------------------------------------------
// Perfil de regras de macro (DADOS, não código) — um por jogo
// ---------------------------------------------------------------------------

/**
 * Ação com placeholders em strings (validada como `Action` depois da substituição).
 *
 * Placeholders (em qualquer string do template):
 * - `$1`…`$9`: grupos capturados por `match.pattern`.
 * - `$slide(N)`: ID estável do slide de NÚMERO N (posição 1-based no arquivo, contando
 *   ocultos — a numeração do VBA). N pode ser: `1`..`9` (captura), `#123` (literal),
 *   `+1`/`-1` (relativo ao slide atual) ou `text:Nome` (texto do shape "Nome" no mesmo slide).
 *   Não resolvido → a ação vira `unsupported` e entra no relatório.
 * - `$text(Nome)`: texto do shape "Nome" no mesmo slide.
 * - `$shapeName`, `$parentName`, `$slideId`, `$objectId`, `$chapter`.
 * Uma string que é EXATAMENTE `$num(...)` vira número: `$num(1)`, `$num(text:Nome)`.
 */
export type ActionTemplate = JsonObject;

export interface MacroRule {
  id: string;
  /** Nome da macro sem o módulo, sem diferenciar maiúsculas (`Slide215.Save` casa `Save`). */
  macro: string;
  /** Restringe ao módulo (ex. `Slide215`). */
  module?: string;
  /** Padrão: ambos. */
  trigger?: 'click' | 'hover';
  /** Restringe a capítulos. */
  chapters?: ChapterId[];
  /**
   * W19 (PPTX-09/13): restringe a jogos — a regra de UM jogo num perfil compartilhado (o `generic` leva as do
   * JANTAR). Ausente = qualquer jogo. O jogo é reconhecido pelo CONTEÚDO do arquivo quando o perfil declara a marca
   * dele (`params.projectMarks.<id>.vba`: procedimentos do VBA que só ele tem); sem marca, pelo ID da importação
   * (`ImportSettings.projectId`). O capítulo sozinho não filtra: o editor dá `cap1` ao 1º capítulo de toda
   * importação; e o ID também não basta quando há marca: no editor ele sai do nome do arquivo.
   */
  projects?: string[];
  /** Fonte dos parâmetros. `parentName` = nome do grupo pai mais próximo. */
  match?: { source: 'shapeName' | 'parentName' | 'shapeText'; pattern: string };
  actions: ActionTemplate[];
  /**
   * Tratador EMBUTIDO no importador para casos que não cabem num template (ex. `assassinar`:
   * lista de slides de tamanho variável no nome). Se presente, `actions` é ignorado.
   * Cada tratador é documentado no CONTRACT.md do importador.
   */
  handler?: string;
  category: 'nav' | 'system' | 'module' | 'drop';
  /**
   * Botão de AVANÇO de fala (ex. seta `PassarDlg` "Next"): quando a regra casa, o slide
   * recebe `advance.tapAnywhere = true` com `tapActions` = as ações geradas, e o objeto
   * ganha `ui: true` + a tag `advance-button` (DECISOES #8: tocar em qualquer lugar avança).
   */
  advance?: boolean;
  note?: string;
}

/**
 * Regra por nome de shape: convenções sem macro (Salve), marcadores (SUB) e lixo técnico.
 * Regras são aplicadas NA ORDEM do array; em `slideInput`, uma chave definida por regra
 * posterior sobrescreve a anterior (ex.: `Caixa` → confirm=next; depois `TP` → confirm=goto).
 * Capturas `$1..$9` vêm da regex `name` e valem em todos os templates da regra.
 */
export interface ShapeRule {
  id: string;
  /** Regex no nome do shape (procurado recursivamente dentro de grupos). */
  name: string;
  /** Regex opcional no texto do shape. */
  text?: string;
  chapters?: ChapterId[];
  /** W19: restringe a jogos (o mesmo `MacroRule.projects`, com a mesma marca do arquivo). */
  projects?: string[];
  /** Remove o shape do slide importado. */
  remove?: boolean;
  slideKind?: SlideKind;
  slideTags?: string[];
  /** Ações por ação de entrada no slide (`confirm`, `chart`…). */
  slideInput?: Record<string, ActionTemplate[]>;
  slideOnEnter?: ActionTemplate[];
  slideAdvance?: { tapAnywhere?: boolean; tapActions?: ActionTemplate[] };
  /** Liga um módulo ao slide (ex. `Cursor` → `surgery`). `params` é template. */
  slideModule?: { module: string; params?: ActionTemplate };
  /** Desafio pulável no slide (ex. marcador `Inimigo` → batalha). */
  slideChallenge?: {
    title: string;
    module?: string;
    params?: ActionTemplate;
    onWin: ActionTemplate[];
    onLose: ActionTemplate[];
    onSkip?: ActionTemplate[];
  };
  /** Ações de clique no PRÓPRIO shape (ex. opção de escolha `#2.284.1.2`). */
  objectClick?: ActionTemplate[];
  /** `enabledWhen` do shape (template de expressão, ex. `Alt >= $4`). */
  objectEnabledWhen?: string;
  objectTags?: string[];
  /** Marca o shape como `ui` (recebe clique em slide `tapAnywhere`: pausa, escolhas, Sim/Cancelar). */
  objectUi?: boolean;
  /** Oculta o shape no estado base (overlays e clones deixados visíveis no arquivo salvo). */
  objectHidden?: boolean;
  /** Atribui `identity` (template, ex. `$chapter:$shapeName` → `ep1:A12`). */
  objectIdentity?: string;
  /**
   * Monta `Slide.choices` com os objetos de tag `choice` do slide, na ORDEM VISUAL
   * (de cima para baixo, depois da esquerda para a direita).
   */
  slideChoices?: { wrap?: boolean; selectedColor?: string; disabledColor?: string };
  /** Converte o texto do shape numa variável (e remove o shape). */
  toVariable?: { name: string; type: VariableType };
  note?: string;
}

export interface MacroRuleProfile {
  format: 'novelo-profile/1';
  id: string;
  title: string;
  description?: string;
  /** Primeira regra que casar vence (ordem do array). */
  macros: MacroRule[];
  shapes: ShapeRule[];
  /** Variáveis que os templates do perfil usam (ex. `Alt` do Salve), declaradas no projeto. */
  variables?: VariableDef[];
  /**
   * Parâmetros do perfil. Chaves com consumidor definido no importador (CONTRACT, T05):
   * `pauseSlideByChapter` ({capítulo: nº do slide} → `Chapter.pauseSlide`),
   * `gameOverSlideByChapter` (→ `kind: 'system'` nesses slides), `chapterKind`
   * ({capítulo: 'launcher'}), `onEnd` ({capítulo: 'endShow'|'loop'}). Outras chaves = livres.
   */
  params?: JsonObject;
}

// ---------------------------------------------------------------------------
// Patches (correções reaplicadas a cada reimportação)
// ---------------------------------------------------------------------------

/**
 * Operação de patch (subconjunto do RFC 6902). `path` = JSON Pointer RELATIVO ao alvo, ex.
 * `/advance/afterMs`. REGRA: `set`/`remove`/`insert` cujo caminho passa por um ÍNDICE de
 * lista (`/on/click/1/slide`) exigem, ANTES, um `test` num prefixo do caminho que inclua esse
 * índice (ex. `test /on/click/1/do = "goto"`) — se as regras do perfil mudarem a ordem, o
 * teste falha (`patch.testFailed`) em vez de alterar a ação errada.
 */
export type PatchOp =
  /** Confere que o valor em `path` é igual a `value` (comparação profunda); senão o patch não é aplicado. */
  | { op: 'test'; path: string; value: JsonValue }
  | { op: 'set'; path: string; value: JsonValue }
  | { op: 'remove'; path: string }
  /** Acrescenta ao fim da lista em `path`. */
  | { op: 'append'; path: string; value: JsonValue }
  /** Insere na lista ANTES do índice final de `path` (ex. `/onEnter/0`). */
  | { op: 'insert'; path: string; value: JsonValue };

/** Alvo de um patch, sempre por ID ESTÁVEL. */
export type PatchTarget =
  | { kind: 'project' }
  | { kind: 'table'; id: TableId }
  | { kind: 'slide'; id: SlideId }
  | { kind: 'object'; id: ObjectId };

/**
 * Patch: correção reaplicada a cada reimportação, DEPOIS das regras do perfil e ANTES da
 * validação final.
 * - `sourceHash` detecta que o ORIGINAL mudou (FNV-1a 64 do XML canônico da subárvore do
 *   shape, da parte do slide ou dos bytes da tabela — `serializeXml` do importador): mudou →
 *   `patch.targetLost`, não aplica.
 * - `hash` (`stableHash` do JSON convertido antes do patch) só AVISA (`patch.convertedChanged`):
 *   melhorias do importador mudam o JSON sem invalidar a correção.
 */
export interface Patch {
  id: string;
  description: string;
  target: PatchTarget;
  sourceHash?: string;
  hash?: string;
  ops: PatchOp[];
}

export interface PatchFile {
  format: 'novelo-patches/1';
  patches: Patch[];
}
