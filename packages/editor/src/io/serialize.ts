/**
 * Bytes de um arquivo de SEÇÃO para gravar — os MESMOS de `serializeDocument` (FORMATO §4.3), montados
 * slide a slide com cache: os slides do documento são imutáveis e congelados (referência igual =
 * conteúdo igual), então os BYTES canônicos de cada um (já com o recuo de dentro do arquivo) são
 * guardados por referência e só o slide que mudou é serializado e codificado de novo; o arquivo é a
 * cópia dos pedaços num `Uint8Array` (sem montar o texto inteiro nem passá-lo pelo `TextEncoder`).
 * Medido no Edge (`e2e/E02-save-recover.ts`, seção de 4,4 MB do ep3): serializar inteira levava ~45–60
 * ms a cada Salvar; o texto montado do cache + `TextEncoder` ainda custava ~40–70 ms (concatenação,
 * codificação e coleta de lixo dos 4,4 MB); com os bytes do cache, o custo é o do slide editado mais a
 * cópia.
 *
 * A montagem reproduz o `JSON.stringify(…, null, 2)` de `{ format, chapter, section, slides }` (as
 * chaves de `SectionFile`, nesta ordem canônica); qualquer chave a mais cai no `serializeDocument`
 * inteiro. `test/io-serialize.test.ts` confere os bytes contra o `serializeDocument` (fixture e as
 * seções do SUB).
 */
import { serializeDocument, type SectionFile, type Slide } from '@vnbobo/format';

const encoder = new TextEncoder();

/** Texto canônico de um slide com o recuo de dentro do arquivo (4 espaços). */
function pieceText(slide: Slide): string {
  const text = serializeDocument(slide);
  return `    ${text.slice(0, -1).replaceAll('\n', '\n    ')}`;
}

/** Bytes (UTF-8) do texto de cada slide já recuado, por referência do slide. */
const pieces = new WeakMap<Slide, Uint8Array>();

function pieceOf(slide: Slide): Uint8Array {
  let p = pieces.get(slide);
  if (p === undefined) {
    p = encoder.encode(pieceText(slide));
    pieces.set(slide, p);
  }
  return p;
}

/**
 * Põe os bytes de um slide no cache (aquecimento em fatias ociosas — `save-warm.ts`). Devolve se
 * trabalhou (`false` = já estava).
 */
export function warmSlideBytes(slide: Slide): boolean {
  if (pieces.has(slide)) return false;
  pieceOf(slide);
  return true;
}

const SECTION_KEYS = new Set(['format', 'chapter', 'section', 'slides']);
const SEPARATOR = encoder.encode(',\n');
const TAIL = encoder.encode('\n  ]\n}\n');

const canonicalShape = (file: SectionFile): boolean =>
  !Object.keys(file).some((k) => !SECTION_KEYS.has(k)) &&
  Array.isArray(file.slides) &&
  typeof file.format === 'string' &&
  typeof file.chapter === 'string' &&
  typeof file.section === 'string';

/** `textBytes(serializeDocument(file))`, com os bytes dos slides inalterados vindo do cache. */
export function serializeSectionBytes(file: SectionFile): Uint8Array {
  if (!canonicalShape(file)) return encoder.encode(serializeDocument(file));
  const head = [
    `{\n  "format": ${JSON.stringify(file.format)}`,
    `  "chapter": ${JSON.stringify(file.chapter)}`,
    `  "section": ${JSON.stringify(file.section)}`,
  ].join(',\n');
  if (!file.slides.length) return encoder.encode(`${head},\n  "slides": []\n}\n`);
  const start = encoder.encode(`${head},\n  "slides": [\n`);
  const parts = file.slides.map(pieceOf);
  let size = start.byteLength + TAIL.byteLength + SEPARATOR.byteLength * (parts.length - 1);
  for (const p of parts) size += p.byteLength;
  const out = new Uint8Array(size);
  out.set(start, 0);
  let at = start.byteLength;
  parts.forEach((p, i) => {
    if (i > 0) {
      out.set(SEPARATOR, at);
      at += SEPARATOR.byteLength;
    }
    out.set(p, at);
    at += p.byteLength;
  });
  out.set(TAIL, at);
  return out;
}

/** `serializeDocument(file)` como texto (os mesmos bytes de `serializeSectionBytes`). */
export function serializeSection(file: SectionFile): string {
  return new TextDecoder().decode(serializeSectionBytes(file));
}
