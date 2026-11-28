/**
 * @vnbobo/importer — .pptx/.pptm/.ppsm → projeto novelo/1 (Node; depois também em Worker).
 *
 * Módulos e DONOS (ver CONTRACT.md):
 *   pkg/zip.ts, pkg/xml.ts ............ arquiteto (prontos)
 *   context.ts ........................ arquiteto (contrato interno)
 *   pkg/package.ts, theme/, shapes/,
 *   media/, import.ts ................. IMPORTER-CORE
 *   text/ ............................. IMPORTER-TEXT
 *   timing/ ........................... IMPORTER-TIMING
 *   actions/, vba/, report/, profiles/,
 *   patches.ts ........................ IMPORTER-LOGIC
 *
 * Este barril é do ARQUITETO e já exporta todos os módulos: agentes não acrescentam
 * exports aqui (API pública nova = pedido ao arquiteto de plantão).
 */
export * from './context.ts';
export * from './pkg/zip.ts';
export * from './pkg/xml.ts';
export * from './pkg/package.ts';
export * from './theme/theme.ts';
export * from './shapes/shapes.ts';
export * from './text/text.ts';
export * from './timing/timing.ts';
export * from './actions/actions.ts';
export * from './vba/vba.ts';
export * from './media/media.ts';
export * from './report/report.ts';
export * from './patches.ts';
export * from './import.ts';
export { loadBuiltinProfile, BUILTIN_PROFILES, type BuiltinProfileId } from './profiles/index.ts';
