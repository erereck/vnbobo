/**
 * `@vnbobo/assets/plan` (W20): o que o Publicar do editor no NAVEGADOR usa do pipeline de imagens — o plano de
 * variantes (`planImages`, `withThemeImages`, `outputSize`), a mídia usada (`referencedMedia`), as configurações
 * (`pipelineSettings`) e as miniaturas de save (`thumbCandidates`, `THUMB_CONFIG`). PURO (sem Node; `tsconfig.src.json`).
 */
export {
  naturalRequest,
  outputSize,
  planImages,
  planImageVariants,
  referencedMedia,
  withThemeImages,
  type ImagePlan,
  type ImageVariantRequest,
  type PlanOptions,
} from './plan.ts';
export {
  ASSET_PIPELINE_DEFAULTS,
  ASSET_PIPELINE_VERSION,
  pipelineSettings,
  type AssetPipelineSettings,
} from './config.ts';
export { isThumbFullscreenObject, publishedImage, THUMB_CONFIG, thumbCandidates } from './thumb-plan.ts';
export {
  directFontFamilies,
  FONTS_CSS,
  FONTS_DIR,
  planDirectFamilies,
  WEB_FONT_FORMATS,
  type FamilyUse,
  type FontWarning,
} from './font-plan.ts';
