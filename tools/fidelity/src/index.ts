/**
 * @vnbobo/fidelity — CHECAGEM DE SANIDADE dos slides importados (DECISOES #19: os jogos não
 * precisam ficar 1:1 com o PowerPoint; basta a mesma animação no mesmo objeto, no mesmo
 * momento, e a mesma finalidade).
 *
 * Como funciona (`runFidelity`, detalhes em `run.ts` e no CONTRACT.md):
 *   1. o que o slide importado promete (`expect.ts`) e a camada de IMPORTAÇÃO: XML original
 *      (despejo privado `local/extract/<chave>/raw`) × projeto — objeto faltando/sobrando, caixa
 *      grosseiramente errada, efeito/transição trocados (`ooxml.ts`, `structural.ts`);
 *   2. o player servido (build ou prévia) no Edge instalado (`playwright-core`,
 *      `channel: 'msedge'` — NUNCA baixar browsers), `?still=<slide>`: captura do palco 640×360,
 *      sonda do repouso (DOM: desenhado, caixa, texto transbordando, imagens), sonda da timeline
 *      EXECUTADA (amostrada pelo próprio runtime do player) e console/rede (`capture.ts`,
 *      `page.ts`), com cache por slide (`cache.ts`);
 *   3. pixels contra `local/renders/<key>/sNNNN.png` só para ORDENAR (métrica oficial 640×360 +
 *      tolerante 160×90, `pixels.ts`), transições observadas por tipo (`transitions.ts`) e as
 *      conferências da onda 2 (`features.ts`);
 *   4. `local/fidelity/<id>/`: `fidelity.json` (`FidelitySummary`), `sanity.json` (achados) e
 *      `index.html` autocontido (piores primeiro, categorias, filtros, sobreposição).
 */
import { renderSanityHtml } from './report.ts';
import type { FidelityRun } from './run.ts';

export { FIDELITY_DEFAULTS, PROBE_VERSION, SANITY_CONFIG, SEVERITY_WEIGHT } from './config.ts';
export {
  bandDiff,
  compareImages,
  compareLow,
  cropPng,
  diffBlobs,
  readRgba,
  regionColor,
  regionDiff,
  writeCrop,
  type ImageCompareResult,
  type LowMask,
  type RgbaImage,
} from './pixels.ts';
export {
  loadProjectFolder,
  outputFiles,
  renderFileName,
  runFidelity,
  timelineArgs,
  type FidelityOptions,
  type FidelityRun,
  type SlideFidelity,
} from './run.ts';
export {
  expectSlide,
  naturalDurationMs,
  paintedBox,
  pathDisplacement,
  projects,
  revealForProbe,
  transitionKind,
  type ExpectedEffect,
  type ExpectedObject,
  type ExpectedSlide,
} from './expect.ts';
export {
  openXmlDump,
  parseSlideXml,
  readXmlSlide,
  dumpName,
  type XmlDump,
  type XmlEffect,
  type XmlShape,
  type XmlSlide,
} from './ooxml.ts';
export { compareWithXml, importedToken, xmlTransitionType } from './structural.ts';
export {
  analyzeSlide,
  executedChannels,
  knownApprox,
  slideScore,
  type SlideEvents,
  type SlideEvidence,
} from './analyze.ts';
export {
  auditTransitions,
  classifyFrames,
  expectedDirection,
  parseInset,
  transitionKey,
  transitionSamples,
} from './transitions.ts';
export { checkFeatures, flatEffects, type FeatureContext, type FeatureItem } from './features.ts';
export { renderSanityHtml } from './report.ts';
export type { ProbeObject, StaticProbe, TimelineProbe, Trace } from './probe-types.ts';
export * from './types.ts';

/** HTML autocontido do relatório (piores primeiro, filtros por capítulo/categoria, sobreposição). */
export function renderFidelityHtml(run: Omit<FidelityRun, 'htmlReport'>): string {
  return renderSanityHtml(run.sanity);
}
