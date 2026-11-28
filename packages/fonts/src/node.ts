/**
 * @vnbobo/fonts/node — localiza os arquivos .woff2 das fontes livres (Node apenas).
 * Usado pelo build (`@vnbobo/assets`/`@vnbobo/cli`) para copiar as fontes para o site. F8.11: a cobertura de glifos
 * de um texto por uma face livre (`glyphCoverage`), sobre a leitura da `cmap` de `glyphs.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fontCodepoints, glyphChars, inUnicodeRanges, parseUnicodeRange } from './glyphs.ts';
import { WEB_FONTS, nearestWeight, type WebFontFaceSpec } from './index.ts';

export { cmapCodepoints, fontCodepoints, fontTable, glyphChars, inUnicodeRanges, parseUnicodeRange } from './glyphs.ts';

const require = createRequire(import.meta.url);

export interface FontFile extends WebFontFaceSpec {
  /** Subconjunto Unicode (`latin`, `latin-ext`…). */
  subset: string;
  /** `unicode-range` CSS do subconjunto, quando conhecido. */
  unicodeRange?: string;
  /** Caminho absoluto do .woff2. */
  path: string;
  license: string;
  /** Caminho absoluto do arquivo de licença do pacote. */
  licensePath: string;
}

/** Subconjuntos publicados por padrão: português cabe em `latin`; `latin-ext` cobre o resto. */
export const DEFAULT_SUBSETS = ['latin', 'latin-ext'] as const;

function packageDir(pkg: string): string {
  return dirname(require.resolve(`${pkg}/package.json`));
}

function unicodeRanges(dir: string): Record<string, string> {
  const f = join(dir, 'unicode.json');
  if (!existsSync(f)) return {};
  return JSON.parse(readFileSync(f, 'utf8')) as Record<string, string>;
}

/** Arquivos .woff2 de uma face (família web + peso + estilo), para os subconjuntos pedidos. */
export function locateFontFiles(face: WebFontFaceSpec, subsets: readonly string[] = DEFAULT_SUBSETS): FontFile[] {
  const info = WEB_FONTS[face.family];
  if (!info) throw new Error(`Fonte web desconhecida: ${face.family}`);
  const dir = packageDir(info.package);
  const stem = info.package.replace('@fontsource/', '');
  const weight = nearestWeight(info.weights, face.weight);
  const style = face.style === 'italic' && info.italic ? 'italic' : 'normal';
  const ranges = unicodeRanges(dir);
  const out: FontFile[] = [];
  for (const subset of subsets) {
    const path = join(dir, 'files', `${stem}-${subset}-${weight}-${style}.woff2`);
    if (!existsSync(path)) continue;
    const range = ranges[subset];
    out.push({
      family: face.family,
      weight,
      style,
      subset,
      ...(range ? { unicodeRange: range } : {}),
      path,
      license: info.license,
      licensePath: join(dir, 'LICENSE'),
    });
  }
  return out;
}

/** Gera o CSS `@font-face` para arquivos já copiados (`urlOf` decide a URL publicada). */
export function fontFaceCss(files: readonly FontFile[], urlOf: (f: FontFile) => string): string {
  return files
    .map((f) =>
      [
        '@font-face {',
        `  font-family: "${f.family}";`,
        `  font-style: ${f.style};`,
        `  font-weight: ${f.weight};`,
        '  font-display: block;',
        `  src: url("${urlOf(f)}") format("woff2");`,
        f.unicodeRange ? `  unicode-range: ${f.unicodeRange};` : '',
        '}',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n');
}

/** Cobertura de um texto por uma face web livre (`glyphCoverage`). */
export interface GlyphCoverage {
  /** Caracteres distintos que pedem glifo (`glyphChars`). */
  total: number;
  /** Quantos deles a face desenha (num arquivo cujo `unicode-range` o navegador escolheria). */
  covered: number;
  /** Os que faltam, na ordem em que aparecem no texto. */
  missing: string[];
  /** `covered / total` (1 com texto vazio). */
  ratio: number;
  /** Arquivos consultados (os subconjuntos publicados da face). */
  files: number;
}

const codepointCache = new Map<string, Set<number>>();

function codepointsOf(path: string): Set<number> {
  let s = codepointCache.get(path);
  if (!s) {
    s = fontCodepoints(new Uint8Array(readFileSync(path)));
    codepointCache.set(path, s);
  }
  return s;
}

/**
 * F8.11 — cobertura de um texto por uma face web livre, como o navegador a usaria: para cada caractere, os arquivos
 * dos subconjuntos publicados (`subsets`, os do build por padrão) cujo `unicode-range` o contém; coberto se algum
 * deles tem o glifo. Sem o glifo, o navegador desenha aquele caractere com a fonte de reserva, no meio da palavra.
 * Arquivo sem `unicode-range` conhecido vale para todos os caracteres. Só LÊ os arquivos instalados.
 */
export function glyphCoverage(
  face: WebFontFaceSpec,
  text: string,
  subsets: readonly string[] = DEFAULT_SUBSETS,
): GlyphCoverage {
  const files = locateFontFiles(face, subsets).map((f) => ({
    path: f.path,
    ranges: f.unicodeRange ? parseUnicodeRange(f.unicodeRange) : null,
  }));
  const chars = glyphChars(text);
  const missing = chars.filter((ch) => {
    const cp = ch.codePointAt(0) as number;
    return !files.some((f) => (f.ranges === null || inUnicodeRanges(cp, f.ranges)) && codepointsOf(f.path).has(cp));
  });
  const total = chars.length;
  const covered = total - missing.length;
  return { total, covered, missing, ratio: total === 0 ? 1 : covered / total, files: files.length };
}
