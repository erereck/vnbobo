/**
 * @vnbobo/fonts — substituição de fontes (parte PURA, segura no navegador).
 *
 * Regra (DECISOES #7): fontes da Microsoft/Monotype NUNCA são hospedadas. Toda família
 * autorada no PowerPoint é trocada por uma família LIVRE (OFL/Apache), de mesma métrica
 * quando existir. Os arquivos .woff2 vêm dos pacotes @fontsource (ver `./node`).
 *
 * O importador grava `Project.fonts.substitutions` a partir de `DEFAULT_SUBSTITUTIONS`
 * (só as famílias usadas); o renderer monta a pilha CSS com `cssFontStack`.
 */
import type { FontSubstitution, GenericFontFamily } from '@vnbobo/format';

/** Fonte web livre disponível no monorepo (pacote @fontsource instalado). */
export interface WebFontInfo {
  /** Nome do pacote npm. */
  package: string;
  /** Pesos com arquivo (latin). */
  weights: readonly number[];
  /** Tem itálico verdadeiro (senão o navegador sintetiza). */
  italic: boolean;
  license: 'OFL-1.1' | 'Apache-2.0';
}

/** Famílias web livres instaladas (chave = nome da família CSS). */
export const WEB_FONTS: Readonly<Record<string, WebFontInfo>> = {
  Anton: { package: '@fontsource/anton', weights: [400], italic: false, license: 'OFL-1.1' },
  'Archivo Black': { package: '@fontsource/archivo-black', weights: [400], italic: false, license: 'OFL-1.1' },
  Arimo: { package: '@fontsource/arimo', weights: [400, 500, 600, 700], italic: true, license: 'OFL-1.1' },
  Barlow: {
    package: '@fontsource/barlow',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
    italic: true,
    license: 'OFL-1.1',
  },
  'Barlow Condensed': {
    package: '@fontsource/barlow-condensed',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
    italic: true,
    license: 'OFL-1.1',
  },
  Caladea: { package: '@fontsource/caladea', weights: [400, 700], italic: true, license: 'OFL-1.1' },
  Carlito: { package: '@fontsource/carlito', weights: [400, 700], italic: true, license: 'OFL-1.1' },
  'Cascadia Mono': {
    package: '@fontsource/cascadia-mono',
    weights: [200, 300, 400, 500, 600, 700],
    italic: true,
    license: 'OFL-1.1',
  },
  Chewy: { package: '@fontsource/chewy', weights: [400], italic: false, license: 'Apache-2.0' },
  'Cinzel Decorative': {
    package: '@fontsource/cinzel-decorative',
    weights: [400, 700, 900],
    italic: false,
    license: 'OFL-1.1',
  },
  'Comic Relief': { package: '@fontsource/comic-relief', weights: [400, 700], italic: false, license: 'OFL-1.1' },
  'EB Garamond': {
    package: '@fontsource/eb-garamond',
    weights: [400, 500, 600, 700, 800],
    italic: true,
    license: 'OFL-1.1',
  },
  'Fira Sans': {
    package: '@fontsource/fira-sans',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
    italic: true,
    license: 'OFL-1.1',
  },
  // F8.11: serifada com a métrica da Georgia (substituta da Georgia, DECISOES #7).
  Gelasio: { package: '@fontsource/gelasio', weights: [400, 500, 600, 700], italic: true, license: 'OFL-1.1' },
  Inconsolata: {
    package: '@fontsource/inconsolata',
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
    italic: false,
    license: 'OFL-1.1',
  },
  'Noto Sans Symbols 2': {
    package: '@fontsource/noto-sans-symbols-2',
    weights: [400],
    italic: false,
    license: 'OFL-1.1',
  },
  Nunito: {
    package: '@fontsource/nunito',
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
    italic: true,
    license: 'OFL-1.1',
  },
  'Open Sans': {
    package: '@fontsource/open-sans',
    weights: [300, 400, 500, 600, 700, 800],
    italic: true,
    license: 'OFL-1.1',
  },
  'Patrick Hand': { package: '@fontsource/patrick-hand', weights: [400], italic: false, license: 'OFL-1.1' },
  'Pinyon Script': { package: '@fontsource/pinyon-script', weights: [400], italic: false, license: 'OFL-1.1' },
  'PT Sans': { package: '@fontsource/pt-sans', weights: [400, 700], italic: true, license: 'OFL-1.1' },
  Rubik: {
    package: '@fontsource/rubik',
    weights: [300, 400, 500, 600, 700, 800, 900],
    italic: true,
    license: 'OFL-1.1',
  },
  'Saira Condensed': {
    package: '@fontsource/saira-condensed',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
    italic: false,
    license: 'OFL-1.1',
  },
  Tinos: { package: '@fontsource/tinos', weights: [400, 700], italic: true, license: 'OFL-1.1' },
};

const sub = (family: string, metricCompatible: boolean, extra: Partial<FontSubstitution> = {}): FontSubstitution => ({
  family,
  metricCompatible,
  ...extra,
});

/**
 * Tabela padrão: família autorada → substituta livre. Baseada no censo das fontes dos
 * 3 jogos (análise, tabela `fonts`). Ajustes por projeto vão em `project.json`.
 */
export const DEFAULT_SUBSTITUTIONS: Readonly<Record<string, FontSubstitution>> = {
  'Comic Sans MS': sub('Comic Relief', true),
  Rubik: sub('Rubik', true, { note: 'a mesma fonte (OFL)' }),
  'Arial Rounded MT Bold': sub('Nunito', false, { weight: 700 }),
  'Trebuchet MS': sub('Fira Sans', false),
  Calibri: sub('Carlito', true),
  'Calibri Light': sub('Carlito', true),
  Cambria: sub('Caladea', true),
  Arial: sub('Arimo', true),
  'Arial Black': sub('Archivo Black', false),
  'Times New Roman': sub('Tinos', true),
  // F8.11: a Gelasio foi desenhada com a métrica da Georgia — larguras praticamente iguais (Δ medido ≤ 0,02 % em
  // texto corrido, com as ligaduras desligadas como no player); diferem as ligaduras fi/fl/ff (desligadas no player) e
  // poucos glifos (µ ¸ ‡ ‰; ¼ ½ ¾ e Ó Ö Ø no itálico; Ì Í Î ¢ no negrito itálico): lista no CONTRACT.
  Georgia: sub('Gelasio', true),
  Abadi: sub('PT Sans', false),
  'Abadi Extra Light': sub('PT Sans', false),
  'Segoe UI': sub('Open Sans', false),
  'Segoe UI Semibold': sub('Open Sans', false, { weight: 600 }),
  'Segoe UI Symbol': sub('Noto Sans Symbols 2', false, { note: 'símbolos; conferir glifos' }),
  'Segoe UI Emoji': sub('Noto Sans Symbols 2', false, { note: 'emoji usam a fonte do aparelho' }),
  Webdings: sub('Noto Sans Symbols 2', false, { note: 'símbolos Webdings não têm equivalente direto: revisar' }),
  Tahoma: sub('Open Sans', false),
  Consolas: sub('Inconsolata', false),
  'Cascadia Mono': sub('Cascadia Mono', true),
  'Cascadia Code': sub('Cascadia Mono', true),
  Impact: sub('Anton', false),
  Bahnschrift: sub('Barlow', false),
  'Bahnschrift Condensed': sub('Barlow Condensed', false),
  'Bahnschrift Light Condensed': sub('Barlow Condensed', false, { weight: 300 }),
  Garamond: sub('EB Garamond', false),
  'Book Antiqua': sub('EB Garamond', false),
  'Bookman Old Style': sub('EB Garamond', false),
  Aharoni: sub('Rubik', false, { weight: 700 }),
  // Decorativas: candidatas a virar imagem (DECISOES #7); até lá, parecida livre.
  Algerian: sub('Cinzel Decorative', false, { decorative: true }),
  'Blackadder ITC': sub('Pinyon Script', false, { decorative: true }),
  'Candy Beans': sub('Chewy', false, { decorative: true }),
  'Ink Free': sub('Patrick Hand', false, { decorative: true }),
  'Agency FB': sub('Saira Condensed', false, { decorative: true }),
};

/** Procura a substituição (sem diferenciar maiúsculas/espaços nas pontas). */
export function findSubstitution(
  family: string,
  table: Readonly<Record<string, FontSubstitution>> = DEFAULT_SUBSTITUTIONS,
): FontSubstitution | null {
  const key = family.trim().toLowerCase();
  for (const [name, s] of Object.entries(table)) if (name.toLowerCase() === key) return s;
  return null;
}

const GENERIC_FALLBACK: Record<GenericFontFamily, string> = {
  'sans-serif': 'sans-serif',
  serif: 'serif',
  monospace: 'monospace',
  cursive: 'cursive, sans-serif',
  fantasy: 'fantasy, sans-serif',
};

function quote(f: string): string {
  return `"${f.replace(/["\\]/g, '')}"`;
}

/**
 * Pilha CSS `font-family` de um trecho: SUBSTITUTA primeiro (mesma aparência em todos os
 * aparelhos), depois a família autorada (caso a web font falhe), depois a genérica.
 */
export function cssFontStack(
  family: string,
  substitutions: Readonly<Record<string, FontSubstitution>>,
  generic: GenericFontFamily = 'sans-serif',
): string {
  const s = findSubstitution(family, substitutions);
  const parts =
    s && s.family.toLowerCase() !== family.toLowerCase() ? [quote(s.family), quote(family)] : [quote(family)];
  return `${parts.join(', ')}, ${GENERIC_FALLBACK[generic]}`;
}

/** Monta o mapa de substituições para as famílias usadas num projeto (o que o importador grava). */
export function substitutionsFor(
  families: Iterable<string>,
  table: Readonly<Record<string, FontSubstitution>> = DEFAULT_SUBSTITUTIONS,
): { substitutions: Record<string, FontSubstitution>; unknown: string[] } {
  const substitutions: Record<string, FontSubstitution> = {};
  const unknown: string[] = [];
  for (const f of new Set(families)) {
    const s = findSubstitution(f, table);
    if (s) substitutions[f] = s;
    else unknown.push(f);
  }
  return { substitutions, unknown: unknown.sort() };
}

/** Faces que o build precisa publicar para um conjunto de substituições. */
export interface WebFontFaceSpec {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
}

/** Escolhe o peso disponível mais próximo (regra CSS simplificada). */
export function nearestWeight(available: readonly number[], wanted: number): number {
  let best = available[0] ?? 400;
  for (const w of available) if (Math.abs(w - wanted) < Math.abs(best - wanted)) best = w;
  return best;
}

/**
 * Faces necessárias: para cada substituta usada, regular + negrito (e itálicos quando a
 * família tem). `weight` da substituição vira o peso "normal" daquela família autorada.
 */
export function requiredFaces(substitutions: Readonly<Record<string, FontSubstitution>>): WebFontFaceSpec[] {
  const out = new Map<string, WebFontFaceSpec>();
  for (const s of Object.values(substitutions)) {
    const info = WEB_FONTS[s.family];
    if (!info) continue;
    const base = s.weight ?? 400;
    const weights = new Set([nearestWeight(info.weights, base), nearestWeight(info.weights, Math.max(base, 700))]);
    for (const weight of weights) {
      for (const style of info.italic ? (['normal', 'italic'] as const) : (['normal'] as const)) {
        out.set(`${s.family}|${weight}|${style}`, { family: s.family, weight, style });
      }
    }
  }
  return [...out.values()].sort(
    (a, b) => a.family.localeCompare(b.family) || a.weight - b.weight || a.style.localeCompare(b.style),
  );
}
