/**
 * Ações: hyperlinks nativos, regras de macro (perfil = DADOS), convenções por nome de
 * shape, zonas de música (tabela `TocarMusicas` do VBA), tabelas `.lab` → dados/variáveis.
 *
 * Dono: agente IMPORTER-LOGIC (junto com `vba/`, `report/` e `patches`).
 *
 * Este arquivo é o ponto de entrada do módulo (o barril do pacote faz `export *` daqui):
 * - `hyperlink.ts` — `convertHyperlink` (shape e trecho de texto), pseudo-macros `jump:*`;
 * - `macros.ts` — `applyMacroRules`, `resolveMacro`, tratadores embutidos (`assassinar`,
 *   `checarSeMorreu`, `passarDlgSemGrupo`, `nomeInvalido`);
 * - `template.ts` — `expandTemplate` (placeholders do FORMATO §11.1 + extensões T05);
 * - `shape-rules.ts` — `applyShapeRules` (regras de shape, `params.slides`, avanço de fala,
 *   `ui`, escolhas em ordem visual, limpeza);
 * - `music.ts` — `extractMusicZones`, `applyMusicZones`;
 * - `data.ts` — tabelas `.lab`;
 * - `project.ts` — `runLogicProjectPasses` (passos de projeto) e `vbaExportFiles`;
 * - `params.ts` — leitura tipada de `MacroRuleProfile.params`;
 * - `maze.ts` — (G8) `applyMazeStructure`: a estrutura dos labirintos de convenção do VBA (passo de projeto).
 *
 * Regras com `advance: true` promovem o slide a `tapAnywhere` (ações → `tapActions`) e
 * marcam o objeto `ui` + tag `advance-button`; regras `category: 'system'` marcam `ui`.
 * Identidades atribuídas pelo importador: `<capítulo>:<nome>` (ex. `ep1:A12`); edições em
 * OUTROS slides (tratador `assassinar`) via `ImportContext.defer`.
 * Nada é descartado em silêncio: o que não resolve vira `unsupported` + `UnresolvedRef`.
 */
export { classifyHyperlink, convertHyperlink, pseudoMacroOf, type HyperlinkKind } from './hyperlink.ts';
export {
  applyMacroRules,
  expandRuleString,
  findMacroRule,
  importerIdentity,
  MACRO_HANDLERS,
  parseMacroName,
  resolveMacro,
  templateEnvFor,
  type HandlerArgs,
  type HandlerResult,
  type MacroCategory,
  type MacroHandler,
  type MacroResolution,
  type MacroRuleMatch,
  type ResolveOptions,
} from './macros.ts';
export {
  expandJson,
  expandTemplate,
  expandTemplateString,
  isTemplateFailure,
  TemplateError,
  type TemplateEnv,
  type TemplateFailure,
} from './template.ts';
export {
  applyModuleControlled,
  applyShapeRules,
  objectPlainText,
  removeObjects,
  type TimelineRemoval,
} from './shape-rules.ts';
export {
  applyMusicZones,
  extractMusicZones,
  parseMusicProcedure,
  zoneAt,
  type MusicPassInput,
  type MusicPassStats,
  type MusicProcedure,
  type MusicZone,
} from './music.ts';
export { applyLabData, convertLabData, type DataFiles, type LabData } from './data.ts';
export {
  applyProfileParams,
  musicTrackResolver,
  runLogicProjectPasses,
  vbaExportFiles,
  type LogicPassInput,
  type LogicPassResult,
} from './project.ts';
export {
  profileParams,
  slideParam,
  textInputVariableName,
  type DataParams,
  type DataTableParam,
  type DataVariableParam,
  type MazeCardParam,
  type MazeParam,
  type ModuleControlledParam,
  type MusicParams,
  type ProfileParams,
  type SlideModuleParam,
  type SlideParam,
} from './params.ts';
export {
  applyMazeStructure,
  MAZE_NAMES,
  MAZE_VARS,
  mazeOutcomeName,
  parsePortal,
  rotatedSafeIds,
  roomGaps,
  type MazeStats,
} from './maze.ts';
export {
  cNvPrOf,
  interactiveTriggerSpids,
  macroNameOf,
  slideShapes,
  txBodyText,
  xmlShapeById,
  xmlShapeByName,
  type XmlShape,
} from './xmlshapes.ts';
