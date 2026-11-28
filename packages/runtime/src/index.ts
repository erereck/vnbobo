/**
 * @vnbobo/runtime — o motor do jogo.
 *
 * - `core/`: simulação PURA (estado, ações, timeline, Morph, entrada, saves, RNG, API de
 *   módulos). Sem DOM nem Node; checado por `tsconfig.src.json`.
 * - `dom/`: adaptadores de navegador (orquestrador `createGame`, áudio, entrada, transições,
 *   pré-carga, IndexedDB).
 * Contrato completo: CONTRACT.md.
 *
 * Este barril é do ARQUITETO e já exporta todos os módulos: agentes não acrescentam
 * exports aqui (API pública nova = pedido ao arquiteto de plantão).
 */
export * from './core/index.ts';
export * from './dom/game.ts';
export * from './dom/audio.ts';
export * from './dom/storage.ts';
export * from './dom/browser.ts';
export * from './dom/version-recovery.ts';
// Depois da F8 (plantão, pedido do PLAYER): as recusas de gravação — o player usa o texto daqui, sem duplicar
export {
  PLACE_SAVE_REFUSED_TEXT,
  PlaceSaveRefusedError,
  ReplaySaveRefusedError,
  TITLE_SAVE_REFUSED_TEXT,
  TitleSaveRefusedError,
} from './dom/saves.ts';
