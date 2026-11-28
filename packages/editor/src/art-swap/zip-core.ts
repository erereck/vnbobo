/**
 * O leitor de `.pptx/.pptm` da troca de artes (A1 — F7_DESENHO §15): o `ZipReader` do NÚCLEO PURO do importador (I1)
 * sobre o arquivo escolhido, lido por fatias (`blobByteSource` — só leitura: um `File` não escreve no disco). Carregado
 * SOB DEMANDA pela janela (`services.ts`): o leitor e o `fflate` vão num pedaço à parte do bundle, baixado só quando a
 * pessoa escolhe um arquivo do PowerPoint.
 *
 * Pela entrada pura `@vnbobo/importer/core` (W15 — pedido A1 3; antes, caminho relativo a `pkg/zip-core.ts`): com o
 * `sideEffects` do `package.json` do importador o pedaço continua só com o leitor de ZIP, não a conversão — medido no
 * build de produção do editor, o pedaço `zip-core-*.js` saiu IGUAL (6.505 B, 3.272 B gzip, mesmo hash; total igual).
 *
 * Dono: A1 (F7).
 */
import { blobByteSource, ZipReader } from '@vnbobo/importer/core';
import type { OpenZip } from './sources.ts';

export const openZip: OpenZip = (file) => ZipReader.open(blobByteSource(file));
