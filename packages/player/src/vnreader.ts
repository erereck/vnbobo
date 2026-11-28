/**
 * O leitor de VN puro do runtime (`packages/runtime/src/core/reader.ts`, F5 — P02) pelo barril
 * `@vnbobo/runtime/core` (W9, fim da onda 2: o pedido 1 da P02 foi aceito e o import por caminho entre pacotes
 * saiu). Fica como o ponto único do player para esses nomes (os módulos e os testes do player importam daqui).
 */
export {
  Backlog,
  READER_CONFIG,
  RollbackTrail,
  autoWaitMs,
  letterCount,
  lineEntry,
  opaqueColor,
  readerCanSkip,
  roleBoxes,
  shapeText,
  slideLines,
  speakerColor,
  speechBlocks,
  trailKind,
  type BacklogEntry,
  type BacklogLine,
  type SlideLines,
  type SlideLinesInput,
  type SpeechBlock,
  type TrailEntry,
  type TrailKind,
} from '@vnbobo/runtime/core';
