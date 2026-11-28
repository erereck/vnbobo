/**
 * F8 (S0 marco 1) — regras COMPARTILHADAS dos campos da F8 que moram no `project.json` (FORMATO §4.4, §5.2): o padrão
 * do fim do último capítulo, a opacidade mínima da caixa, a opção sensível, as imagens e o contraste do tema, o tipo
 * de um valor de variável e a chave da passagem. Puro (sem Node, sem DOM). Quem consome (runtime, player, editor,
 * verificador, gerador do roteiro) usa daqui — não reescreve.
 */
import { contrastRatio } from './color.ts';
import { DEFAULT_MIN_BOX_OPACITY, THEME_MIN_CONTRAST } from './constants.ts';
import type { AssetId, ChapterId, JsonValue, SectionId } from './types/common.ts';
import type { GameOption, PlayerSettings, Project, VariableType } from './types/project.ts';
import type { PlayerTheme, ThemePalette } from './types/theme.ts';

/**
 * O valor EFETIVO de `PlayerSettings.lastChapterEnd` (F8_DESENHO §1, "Fim do capítulo"; decisão do Erick na W19):
 * o campo, quando existe; senão `'start'` num projeto IMPORTADO (`Project.import` — a regra da F0) e `'title'` nos
 * outros (jogo feito no editor ou gerado pelo roteiro).
 */
export function lastChapterEndOf(project: Pick<Project, 'player' | 'import'>): 'title' | 'start' {
  return project.player.lastChapterEnd ?? (project.import !== undefined ? 'start' : 'title');
}

/** A opacidade mínima EFETIVA da caixa de fala (`PlayerSettings.minBoxOpacity`, padrão `DEFAULT_MIN_BOX_OPACITY`). */
export function minBoxOpacityOf(player: Pick<PlayerSettings, 'minBoxOpacity'>): number {
  return player.minBoxOpacity ?? DEFAULT_MIN_BOX_OPACITY;
}

/** A opção do jogo "Reduzir conteúdo sensível" (`role: 'sensitive'`), se houver (no máximo uma — validador). */
export function sensitiveOptionOf(player: Pick<PlayerSettings, 'options'>): GameOption | undefined {
  return player.options?.find((o) => o.role === 'sensitive');
}

/** As imagens que um tema cita (painel, botão em cada estado, moldura do slot, ícones), na ordem do JSON. */
export function themeAssetIds(theme: PlayerTheme | undefined): AssetId[] {
  const im = theme?.images;
  if (!im) return [];
  const b = im.button;
  const out = [
    im.panel,
    b?.normal,
    b?.hover,
    b?.focus,
    b?.pressed,
    b?.disabled,
    im.slotFrame,
    ...Object.values(im.icons ?? {}),
  ];
  return out.filter((x): x is AssetId => x !== undefined);
}

/**
 * Os assets que as CONFIGURAÇÕES do player citam (hoje: as imagens do tema). Para "mídia não usada", o plano do build
 * e a integridade — junto dos de slides, layouts, personagens, faixas, capa e fontes.
 */
export function playerSettingsAssetIds(player: Pick<PlayerSettings, 'theme'>): AssetId[] {
  return themeAssetIds(player.theme);
}

/** Um par texto/superfície do tema com contraste abaixo de `THEME_MIN_CONTRAST`. */
export interface ThemeContrastIssue {
  /** `colors` ou `colors.contrast`. */
  palette: 'colors' | 'colors.contrast';
  text: 'text' | 'textMuted';
  surface: 'bg' | 'surface' | 'surfaceRaised';
  ratio: number;
}

const TEXT_TOKENS = ['text', 'textMuted'] as const;
const SURFACE_TOKENS = ['bg', 'surface', 'surfaceRaised'] as const;

function paletteContrast(p: ThemePalette, palette: ThemeContrastIssue['palette'], out: ThemeContrastIssue[]): void {
  for (const text of TEXT_TOKENS)
    for (const surface of SURFACE_TOKENS) {
      // a superfície é pintada sobre o fundo da tela (`bg`), e o fundo sobre o preto do palco
      const ratio = contrastRatio(p[text], p[surface], surface === 'bg' ? '#000000' : p.bg);
      if (ratio < THEME_MIN_CONTRAST) out.push({ palette, text, surface, ratio: Math.round(ratio * 100) / 100 });
    }
}

/**
 * F8 (F8.05): TODO par texto/superfície (`text`/`textMuted` × `bg`/`surface`/`surfaceRaised`) das duas paletas do tema
 * com contraste < 4,5:1 (WCAG AA) — o aviso `theme.lowContrast` da integridade e o script de contraste da F8.05.
 */
export function themeContrastIssues(theme: PlayerTheme): ThemeContrastIssue[] {
  const out: ThemeContrastIssue[] = [];
  paletteContrast(theme.colors, 'colors', out);
  if (theme.colors.contrast) paletteContrast(theme.colors.contrast, 'colors.contrast', out);
  return out;
}

/**
 * F8 (F8.05): as famílias do tema que não estão em `families` (as de `@vnbobo/fonts`, passadas por quem confere) nem
 * nas fontes próprias do projeto (`Project.fonts.faces`) — o aviso `theme.font`.
 */
export function themeUnknownFonts(
  theme: PlayerTheme,
  families: Iterable<string>,
  faces: readonly { family: string }[] = [],
): { slot: 'title' | 'ui' | 'reading'; family: string }[] {
  const known = new Set<string>([...families, ...faces.map((f) => f.family)].map((f) => f.toLowerCase()));
  const out: { slot: 'title' | 'ui' | 'reading'; family: string }[] = [];
  for (const slot of ['title', 'ui', 'reading'] as const) {
    const family = theme.fonts?.[slot];
    if (family !== undefined && !known.has(family.toLowerCase())) out.push({ slot, family });
  }
  return out;
}

/**
 * O valor cabe no tipo da variável? (a MESMA regra do `initial` de `VariableDef`: lista = array de texto/número). Usada
 * pelo validador (`initial`) e pela integridade (`startChapter.set`, F8).
 */
export function valueFitsVariableType(type: VariableType, value: JsonValue): boolean {
  return (
    (type === 'number' && typeof value === 'number') ||
    (type === 'string' && typeof value === 'string') ||
    (type === 'boolean' && typeof value === 'boolean') ||
    (type === 'list' && Array.isArray(value) && value.every((x) => typeof x === 'string' || typeof x === 'number'))
  );
}

/** F8 (F8.14): a chave `<capítulo>/<seção>` de uma passagem (`PassageState.section`). */
export function passageSectionKey(chapter: ChapterId, section: SectionId): string {
  return `${chapter}/${section}`;
}
