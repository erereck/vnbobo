/**
 * A vitrine (F8.03d): encenação de "PowerPoint da VN" no roteiro — pontos clicáveis, Morph, câmera, luz, foco,
 * quadros e medidores, troca de imagem/texto, lembrança, cartões, carimbos, multidão, recorte, impacto e os
 * parâmetros de transição/entrada. Especificação: `docs/ROTEIRO_VITRINE.md`; desenho: F8_DESENHO §3.12.
 *
 * Entra SÓ pelo contrato de extensão (F8_DESENHO §3.1): `registerVitrine(reg)` só chama `reg.registerDirective` e
 * `reg.registerAttribute`; o que o palco do núcleo não sabe dizer é aplicado pelo pós-passo `finalizeVitrine` sobre o
 * `CompileResult`. Nenhum arquivo do núcleo é editado; o protocolo de `src/directives/index.ts` (PLUGINS) e o gancho
 * de pós-compilação são pedidos à F8.03a-fix (`CONTRACT.md`, F8.03d). Até lá, `compileVitrine` (em `compile.ts`)
 * compila com o registro da engine + a vitrine e aplica o pós-passo. Puro. Dono: F8.03d.
 */
import type { DirectiveRegistry } from '../../extension.ts';
import { stageMenuPlacement } from './presets.ts';
import { VITRINE_ATTRIBUTES } from './attributes.ts';
import { VITRINE_DIRECTIVES } from './stage.ts';

export { finalizeVitrine, type FinalizeOptions } from './finalize.ts';
export {
  createVitrineSession,
  resetAmbientSession,
  VITRINE_DATA_KEY,
  type ItemSpec,
  type SlidePatch,
  type VitrineSession,
} from './session.ts';
export { VITRINE_CONFIG, ENTRY_FILTERS, DIRECTIONS, CURVES, seededRng } from './util.ts';
export {
  LIGHT_PRESETS,
  TEXT_STYLES,
  CARD_PRESETS,
  STAMP_PRESETS,
  MENU_POSITIONS,
  stageMenuPlacement,
  type StageMenuConfig,
  type LightPreset,
  type VitrineTextStyle,
  type CardPreset,
} from './presets.ts';
export { cameraBox, cameraBehaviors, minTarget, radialVeil, VITRINE_DIRECTIVES } from './stage.ts';
export { VITRINE_ATTRIBUTES } from './attributes.ts';

/** Nomes das diretivas da vitrine (sem `@`). */
export const VITRINE_DIRECTIVE_NAMES: readonly string[] = VITRINE_DIRECTIVES.map((d) => d.name);

/** Registra as diretivas e os atributos da vitrine (uma vez por registro; repetir = erro do registro). */
export function registerVitrine(reg: DirectiveRegistry): void {
  for (const d of VITRINE_DIRECTIVES) reg.registerDirective(d);
  for (const a of VITRINE_ATTRIBUTES) reg.registerAttribute(a);
  // PE07: a chave `menu` do palco*.json vale para TODO @escolha (gancho (a) da F8.03a-fix; posicao= da linha vence)
  reg.registerChoiceHook({
    owner: 'F8.03d (vitrine)',
    compile(ctx) {
      const p = stageMenuPlacement(ctx.resolve.stageData('menu'), ctx.resolve.stageSize);
      if (p && Object.keys(p).length) ctx.placeMenu(p);
    },
  });
}

/** O registro já tem a vitrine? */
export function hasVitrine(reg: DirectiveRegistry): boolean {
  return reg.directives.has('alvo');
}
