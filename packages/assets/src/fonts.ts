/**
 * Fontes publicadas no build: SÓ fontes livres (DECISOES #7, CLAUDE.md #4).
 * - Substitutas (`project.fonts.substitutions`) → `requiredFaces` → `.woff2` dos pacotes
 *   `@fontsource` (`locateFontFiles`) em `game/fonts/`, com a licença de cada pacote.
 * - Fontes próprias do projeto (`project.fonts.faces`) só com licença DECLARADA (`license`),
 *   formato web reconhecido pelos bytes (woff2/woff/ttf/otf) e família que NÃO seja uma das fontes
 *   autoradas da Microsoft/Monotype (as chaves da tabela de substituição); senão ficam de fora
 *   com aviso. As `.fntdata` embutidas nos .pptm (EOT) nunca passam.
 * - F8 (pedido 4 da F8.05, pedido 5 da F8.03d): as famílias citadas DIRETAMENTE — `player.theme.fonts` e o texto dos
 *   slides/layouts (`RunStyle.font`/`fontEa`/`fontCs`, ex. o estilo de um `palco*.json` no roteiro) — que não passam
 *   por uma substituição nem por uma fonte própria e EXISTEM em `@vnbobo/fonts` (`WEB_FONTS`) são publicadas como se
 *   fossem a substituta de si mesmas (os mesmos pesos de `requiredFaces`). Família fora do `@vnbobo/fonts` (inclusive
 *   as da Microsoft/Monotype, que NUNCA são hospedadas) = aviso `text.fontUnknown` (`WARNING_CODES`) em
 *   `FontBuildResult.warnings` + nota; o player cai na fonte do sistema, como antes.
 * - `game/fonts/fonts.css` com os `@font-face` (URLs relativas ao próprio CSS).
 */
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type {
  AssetEntry,
  AssetId,
  BuiltFile,
  FontSubstitution,
  Project,
  SectionFile,
  WarningCode,
} from '@vnbobo/format';
import { DEFAULT_SUBSTITUTIONS, findSubstitution, requiredFaces, WEB_FONTS } from '@vnbobo/fonts';
import { fontFaceCss, locateFontFiles, type FontFile } from '@vnbobo/fonts/node';
import { sniff } from './sniff.ts';
import type { AssetReader } from './variant.ts';

export const FONTS_DIR = 'fonts';
export const FONTS_CSS = `${FONTS_DIR}/fonts.css`;

/** Formatos de fonte publicáveis (extensão do `sniff`) → `format()` do `@font-face`. EOT nunca. */
const WEB_FONT_FORMATS: Readonly<Record<string, string>> = {
  woff2: 'woff2',
  woff: 'woff',
  ttf: 'truetype',
  otf: 'opentype',
};

/** Onde uma família citada diretamente aparece. */
export type FamilyUse = 'theme' | 'text';

/** Família citada no projeto sem arquivo publicável (fora do `@vnbobo/fonts`, sem substituição nem fonte própria). */
export interface FontWarning {
  code: Extract<WarningCode, 'text.fontUnknown'>;
  family: string;
  /** Onde aparece (tema do player, texto dos slides/layouts). */
  where: FamilyUse[];
  /** Família autorada da Microsoft/Monotype (nunca hospedada; declare a substituta em `fonts.substitutions`). */
  proprietary: boolean;
}

export interface FontBuildOptions {
  /** Seções do projeto: as famílias do texto dos slides. Sem elas, só o tema e o `project.json` (layouts). */
  sections?: readonly SectionFile[];
}

export interface FontBuildResult {
  fontsCss: string;
  /** Fontes próprias publicadas (AssetId → arquivo). */
  media: Record<AssetId, BuiltFile>;
  /** Arquivos escritos (relativos a `game/`) e bytes totais (inclui CSS e licenças). */
  files: string[];
  bytes: number;
  skipped: { asset: AssetId; reason: string }[];
  /** F8: famílias do `@vnbobo/fonts` publicadas por serem citadas diretamente (tema/texto), ordenadas. */
  directFamilies: string[];
  /** F8: famílias citadas sem arquivo publicável (`text.fontUnknown`), ordenadas. */
  warnings: FontWarning[];
}

/** Famílias genéricas/palavras-chave do CSS (não são arquivo). */
const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'math',
  'emoji',
  'fangsong',
  'inherit',
  'initial',
  'unset',
]);

/** Chaves de família nos estilos de texto (`RunStyle`, marcadores). `fontSym` fica de fora: símbolo nunca é publicado. */
const FONT_KEYS = new Set(['font', 'fontEa', 'fontCs']);
/** Ramos do `Project` que não são texto (o mapa de fontes, os assets, o relatório da importação). */
const SKIP_PROJECT_KEYS = new Set(['fonts', 'assets', 'import']);

type FamilyUses = Map<string, { family: string; where: Set<FamilyUse> }>;

function addUse(out: FamilyUses, family: string, where: FamilyUse): void {
  const f = family.trim();
  const k = f.toLowerCase();
  if (!f || GENERIC_FAMILIES.has(k) || k.startsWith('ui-')) return;
  const cur = out.get(k);
  if (cur) cur.where.add(where);
  else out.set(k, { family: f, where: new Set([where]) });
}

function walkText(node: unknown, out: FamilyUses, top = false): void {
  if (Array.isArray(node)) {
    for (const x of node) walkText(x, out);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (top && SKIP_PROJECT_KEYS.has(k)) continue;
    if (FONT_KEYS.has(k) && typeof v === 'string') addUse(out, v, 'text');
    else if (typeof v === 'object' && v !== null) walkText(v, out);
  }
}

/**
 * F8: as famílias citadas DIRETAMENTE no projeto — o tema do player (`title`/`ui`/`reading`) e o texto (slides das
 * `sections`, layouts e o resto do `project.json`, menos `fonts`/`assets`/`import`). Chave = família minúscula.
 */
export function directFontFamilies(project: Project, sections: readonly SectionFile[] = []): FamilyUses {
  const out: FamilyUses = new Map();
  const tf = project.player?.theme?.fonts;
  for (const slot of ['title', 'ui', 'reading'] as const) {
    const f = tf?.[slot];
    if (f !== undefined) addUse(out, f, 'theme');
  }
  walkText(project, out, true);
  for (const sec of sections) walkText(sec, out);
  return out;
}

/** A chave de `WEB_FONTS` (grafia oficial) de uma família, sem diferenciar maiúsculas. */
function webFontKey(family: string): string | undefined {
  const k = family.trim().toLowerCase();
  return Object.keys(WEB_FONTS).find((f) => f.toLowerCase() === k);
}

/**
 * F8: para cada família citada diretamente, decide se já está coberta (substituição do projeto ou fonte própria), se
 * vira uma face do `@vnbobo/fonts` (`direct`: a substituta de si mesma) ou se é aviso `text.fontUnknown`. PURO.
 */
export function planDirectFamilies(
  project: Project,
  sections: readonly SectionFile[] = [],
): { direct: Record<string, FontSubstitution>; warnings: FontWarning[] } {
  const subs = project.fonts.substitutions;
  const own = new Set((project.fonts.faces ?? []).map((f) => f.family.trim().toLowerCase()));
  const direct: Record<string, FontSubstitution> = {};
  const warnings: FontWarning[] = [];
  for (const { family, where } of directFontFamilies(project, sections).values()) {
    if (findSubstitution(family, subs) || own.has(family.toLowerCase())) continue;
    const web = webFontKey(family);
    if (web) direct[web] = { family: web, metricCompatible: true };
    else
      warnings.push({
        code: 'text.fontUnknown',
        family,
        where: [...where].sort(),
        proprietary: findSubstitution(family, DEFAULT_SUBSTITUTIONS) !== null,
      });
  }
  warnings.sort((a, b) => a.family.localeCompare(b.family));
  return { direct, warnings };
}

async function sizeOf(path: string): Promise<number> {
  return (await stat(path)).size;
}

/** Copia só se o destino não existir com o mesmo tamanho (nomes já são estáveis). */
async function copyIfChanged(from: string, to: string): Promise<number> {
  const size = await sizeOf(from);
  try {
    if ((await sizeOf(to)) === size) return size;
  } catch {
    /* não existe */
  }
  await copyFile(from, to);
  return size;
}

/** Nome do pacote @fontsource (ex. `comic-relief`) para nomear a licença. */
function licenseSlug(f: FontFile): string {
  return basename(dirname(f.licensePath));
}

export async function buildFonts(
  project: Project,
  gameDir: string,
  read: AssetReader,
  log: (m: string) => void,
  opts: FontBuildOptions = {},
): Promise<FontBuildResult> {
  const dir = join(gameDir, FONTS_DIR);
  await mkdir(dir, { recursive: true });
  const files: string[] = [];
  let bytes = 0;
  const media: Record<AssetId, BuiltFile> = {};
  const skipped: { asset: AssetId; reason: string }[] = [];

  // 1. Substitutas livres (@fontsource) + (F8) as famílias do @vnbobo/fonts citadas diretamente (tema, texto). Sem
  // nenhuma citada direto, exatamente o conjunto de antes (o mesmo fonts.css byte a byte).
  const { direct, warnings } = planDirectFamilies(project, opts.sections);
  const directFamilies = Object.keys(direct).sort();
  const faces = requiredFaces(
    directFamilies.length ? { ...project.fonts.substitutions, ...direct } : project.fonts.substitutions,
  );
  const fontFiles = faces.flatMap((f) => locateFontFiles(f));
  const licenses = new Map<string, string>();
  for (const f of fontFiles) {
    bytes += await copyIfChanged(f.path, join(dir, basename(f.path)));
    files.push(`${FONTS_DIR}/${basename(f.path)}`);
    licenses.set(licenseSlug(f), f.licensePath);
  }
  if (directFamilies.length)
    log(`fontes: ${directFamilies.length} família(s) citada(s) direto publicada(s): ${directFamilies.join(', ')}`);
  for (const w of warnings)
    log(
      `fontes: ${w.code} "${w.family}" (${w.where.join('/')}) sem arquivo publicado` +
        (w.proprietary ? ' — família da Microsoft/Monotype, nunca hospedada' : ' — fora do @vnbobo/fonts'),
    );
  for (const [slug, path] of licenses) {
    const name = `LICENSE-${slug}.txt`;
    try {
      bytes += await copyIfChanged(path, join(dir, name));
      files.push(`${FONTS_DIR}/${name}`);
    } catch {
      log(`fontes: licença não encontrada para ${slug}`);
    }
  }
  const css: string[] = ['/* Gerado por @vnbobo/assets: só fontes livres (OFL/Apache). */'];
  if (fontFiles.length) css.push(fontFaceCss(fontFiles, (f) => basename(f.path)));

  // 2. Fontes próprias do projeto (com licença declarada)
  for (const face of project.fonts.faces ?? []) {
    const entry: AssetEntry | undefined = project.assets[face.asset];
    const reject = (reason: string): void => {
      skipped.push({ asset: face.asset, reason });
      log(`fontes: "${face.family}" não publicada (${reason})`);
    };
    if (!entry) {
      reject('asset inexistente');
      continue;
    }
    if (!face.license) {
      reject('sem licença declarada');
      continue;
    }
    if (findSubstitution(face.family, DEFAULT_SUBSTITUTIONS)) {
      reject('família proprietária (Microsoft/Monotype)');
      continue;
    }
    const data = await read(face.asset, entry);
    const s = sniff(data);
    const format = s?.kind === 'font' ? WEB_FONT_FORMATS[s.ext] : undefined;
    if (!s || !format) {
      reject(
        s?.ext === 'eot'
          ? 'EOT/.fntdata (fonte embutida do PowerPoint) nunca é publicada'
          : 'formato de fonte não reconhecido (só woff2/woff/ttf/otf)',
      );
      continue;
    }
    const name = `${face.asset}.${s.ext}`;
    await writeFile(join(dir, name), data);
    bytes += data.length;
    files.push(`${FONTS_DIR}/${name}`);
    media[face.asset] = { file: `${FONTS_DIR}/${name}`, mime: s.mime, bytes: data.length };
    css.push(
      [
        '@font-face {',
        `  font-family: "${face.family.replace(/["\\]/g, '')}";`,
        `  font-style: ${face.style ?? 'normal'};`,
        `  font-weight: ${face.weight ?? 400};`,
        '  font-display: block;',
        `  src: url("${name}") format("${format}");`,
        '}',
      ].join('\n'),
    );
  }

  const cssText = `${css.join('\n')}\n`;
  await writeFile(join(gameDir, FONTS_CSS), cssText);
  bytes += Buffer.byteLength(cssText);
  files.push(FONTS_CSS);
  return { fontsCss: FONTS_CSS, media, files, bytes, skipped, directFamilies, warnings };
}
