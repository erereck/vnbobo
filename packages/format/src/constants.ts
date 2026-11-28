/**
 * Constantes do formato novelo/1. Regra do projeto: nenhum número mágico espalhado
 * pelo código — se é uma constante do formato ou da conversão OOXML, mora aqui.
 */
import type { ObjectOverride } from './types/slide.ts';
import type { RunStyle } from './types/text.ts';

/** Identificador do formato gravado em `project.json` e nos arquivos de seção. */
export const FORMAT_ID = 'novelo/1' as const;
export type FormatId = typeof FORMAT_ID;

/** Versão numérica do formato do projeto (parte depois da barra em `FORMAT_ID`). */
export const FORMAT_VERSION = 1;

/** Versão do formato de save (`SaveData.formatVersion`). Mude junto com uma migração. */
export const SAVE_FORMAT_VERSION = 1;

/** Versão do perfil do jogador (`PlayerProfile.formatVersion`). Mude junto com uma migração. */
export const PROFILE_FORMAT_VERSION = 1;

/** Palco padrão em pontos (pt): 16:9, igual ao slide do PowerPoint 13,33 × 7,5 in. */
export const STAGE_DEFAULT = { w: 960, h: 540 } as const;

// ---------------------------------------------------------------------------
// Unidades OOXML
// ---------------------------------------------------------------------------

/** EMU por ponto (1 pt = 12 700 EMU). */
export const EMU_PER_PT = 12_700;
/** EMU por polegada. */
export const EMU_PER_INCH = 914_400;
/** Pontos por polegada. */
export const PT_PER_INCH = 72;
/** Centímetros por polegada (o editor mostra medidas em cm, como o PowerPoint pt-BR). */
export const CM_PER_INCH = 2.54;
/** Ângulos OOXML são gravados em 1/60 000 de grau. */
export const OOXML_ANGLE_PER_DEG = 60_000;
/** Percentuais OOXML: 100 000 = 100 %. */
export const OOXML_PERCENT = 100_000;
/** Tamanho de fonte OOXML (`sz`) em centésimos de ponto: 2000 = 20 pt. */
export const OOXML_FONT_SIZE_PER_PT = 100;
/** Espaçamento de caractere OOXML (`spc`) em centésimos de ponto. */
export const OOXML_SPC_PER_PT = 100;

// ---------------------------------------------------------------------------
// Padrões de conversão (valores do PowerPoint quando o XML não traz o atributo)
// ---------------------------------------------------------------------------

/**
 * Duração de transição por `spd` quando não há `p14:dur` (`Transition.msSource` = `speed` ou
 * `typeDefault` sem entrada em `TRANSITION_DEFAULT_MS`; `spd` ausente = `fast`), em QUALQUER
 * tipo. O runtime lê ESTA tabela em tempo de execução: calibrar não exige reimportar.
 * Evidência (fim da onda 1, Pedido 9 do T04): o PowerPoint só omite `p14:dur` quando a duração
 * é a do `spd` — nos 1.985 `p14:dur` explícitos dos 6 jogos nenhum vale 500/750/1.000 e o `spd`
 * gravado é sempre a faixa da duração; o Morph de 2 s aparece EXPLÍCITO 23 vezes.
 */
export const TRANSITION_SPEED_MS = { fast: 500, med: 750, slow: 1000 } as const;

/**
 * Duração por TIPO para transições novas (`p14:*`, `p159:morph`) sem `p14:dur`
 * (`msSource = 'typeDefault'`): gancho de calibração, VAZIO por padrão — tipo fora da tabela
 * usa o `spd` (`TRANSITION_SPEED_MS`), como o PowerPoint. Até o fim da onda 1 o Morph tinha
 * 2.000 ms [INFERIDO]; os originais mostram que não (ver `TRANSITION_SPEED_MS`). Para voltar
 * ao comportamento antigo sem reimportar: `{ morph: 2000 }`.
 */
export const TRANSITION_DEFAULT_MS: Readonly<Partial<Record<string, number>>> = {};

export const OOXML_DEFAULTS = {
  /** Margens internas padrão de caixa de texto: 0,1 in × 0,05 in. */
  textInsets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  /** Duração de transição por `spd` quando não há `p14:dur`, em qualquer tipo (= `TRANSITION_SPEED_MS`). */
  transitionMsBySpeed: TRANSITION_SPEED_MS,
  /** Tamanho de fonte padrão (pt) quando nada na cadeia define. */
  fontSizePt: 18,
  /** Distância padrão entre tabulações (`defTabSz`), em pt. */
  tabSizePt: 72,
  /** DPI assumido para imagem sem metadado de resolução (ladrilhos). */
  imageDpi: 96,
} as const;

// ---------------------------------------------------------------------------
// Runtime / player (valores padrão de `PlayerSettings`; o projeto pode sobrescrever)
// ---------------------------------------------------------------------------

/** Alvo de toque mínimo em px CSS (diretriz de acessibilidade mobile). */
export const MIN_TOUCH_PX = 44;
/**
 * Tamanho máximo do HISTÓRICO (slides mostrados, para `lastViewed`). Os VISITADOS
 * (`visited()`) são um conjunto à parte, sem limite.
 */
export const HISTORY_LIMIT = 100;
/** Profundidade máxima da pilha de `call`/`return`; no estouro, o quadro mais antigo sai (com aviso). */
export const CALL_STACK_LIMIT = 64;
/** Número de slots manuais de save. */
export const SAVE_SLOTS = 3;
/** F8 (F8.06): máximo de slots manuais (`PlayerSettings.saveSlots`; `SAVE_SLOT_RE` aceita `1`..`99`). Era 9. */
export const MAX_SAVE_SLOTS = 99;
/** F8 (F8.07): opacidade mínima da caixa de fala quando o projeto não diz (`PlayerSettings.minBoxOpacity`). */
export const DEFAULT_MIN_BOX_OPACITY = 0.7;
/** F8 (F8.05): contraste mínimo de um par texto/superfície do tema (WCAG AA, texto normal) — abaixo = `theme.lowContrast`. */
export const THEME_MIN_CONTRAST = 4.5;

/** Comprimento (hex) do ID de asset: prefixo do SHA-256 dos bytes originais. */
export const ASSET_ID_HEX_LENGTH = 16;

/** Tamanho máximo de cada entrada de `ObjectOrigin.raw`/`SlideOrigin.raw` (caracteres). */
export const ORIGIN_RAW_MAX_CHARS = 8192;

/** Slides por pedaço de seção publicado (`BuildManifest.chunkSlides`). */
export const SECTION_CHUNK_SLIDES = 50;

/** Arquivo sem seções (JANTAR): o importador cria seções sintéticas com este nº de slides. */
export const SYNTHETIC_SECTION_SLIDES = 100;

// ---------------------------------------------------------------------------
// F5 — slide vinculado e layouts de jogo (FORMATO §5.3; `resolve.ts`)
// ---------------------------------------------------------------------------

/**
 * Saltos máximos de uma cadeia de herança (`Slide.inherits`). Uma sequência ADV herda toda da MESMA
 * base (1 salto); NVL/chat encadeiam (cada fala herda da anterior, a página inteira — o Salve tem
 * passos cumulativos curtos; uma conversa de celular passa de 30 mensagens) e um "passo de
 * encenação" pode virar a base das falas seguintes. 64 cobre os dois com folga e mantém a
 * resolução limitada; a integridade recusa cadeias maiores (o editor começa outra página).
 */
export const INHERITANCE_MAX_DEPTH = 64;

/**
 * Chaves de `ObjectOverride` (as únicas sobrescrevíveis num objeto herdado ou do layout): pose
 * (posição, tamanho, giro, espelho), visibilidade, texto, imagem e cores. O resto (geometria,
 * ações, efeitos, `identity`, nome…) é da base: mudar = editar a base ou Desvincular. O editor usa
 * esta lista para perguntar o alcance ("Só nesta fala / Daqui em diante / Sequência toda").
 */
export const OVERRIDABLE_KEYS = [
  'x',
  'y',
  'w',
  'h',
  'rot',
  'flipH',
  'flipV',
  'hidden',
  'text',
  'image',
  'fill',
  'line',
] as const satisfies readonly (keyof ObjectOverride)[];

/** Chat: espaço padrão entre mensagens (pt), quando o layout não diz (`LayoutDef.gap`). */
export const CHAT_GAP_PT = 8;

/** Balão: distância entre o balão e o topo do objeto apontado (`DialogueLine.anchor`), em pt. */
export const BALLOON_GAP_PT = 12;

/** Máquina de escrever `fade`: duração padrão do esmaecer de cada letra (ms). */
export const TYPEWRITER_FADE_MS = 250;

/**
 * Estilo do texto da fala quando a vaga `dialogue` do layout não tem texto modelo (a integridade
 * avisa): família genérica, 18 pt, branco.
 */
export const LINE_FALLBACK_STYLE: RunStyle = { font: 'sans-serif', generic: 'sans-serif', size: 18, color: '#FFFFFF' };
