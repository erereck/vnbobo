/**
 * W20: a parte PURA das fontes publicadas (regras em `fonts.ts`, F8): as famílias citadas direto no projeto (tema e
 * texto) e a decisão de cada uma (substituição, fonte própria, face do `@vnbobo/fonts` ou aviso `text.fontUnknown`).
 * Sem Node: o Publicar do editor no navegador escolhe as MESMAS faces (`@vnbobo/assets/plan`).
 */
import type { FontSubstitution, Project, SectionFile, WarningCode } from '@vnbobo/format';
import { DEFAULT_SUBSTITUTIONS, findSubstitution, WEB_FONTS } from '@vnbobo/fonts';

export const FONTS_DIR = 'fonts';
export const FONTS_CSS = `${FONTS_DIR}/fonts.css`;

/** Formatos de fonte publicáveis (extensão do `sniff`) → `format()` do `@font-face`. EOT nunca. */
export const WEB_FONT_FORMATS: Readonly<Record<string, string>> = {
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
