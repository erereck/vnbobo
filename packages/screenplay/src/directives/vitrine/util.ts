/**
 * Apoio da vitrine (F8.03d): leitura dos argumentos, cores, curvas, direções, RNG com semente e as constantes da
 * encenação (`VITRINE_CONFIG`). Puro. Dono: F8.03d.
 */
import type { Rect, TransitionDir } from '@vnbobo/format';
import { namedArgs, parseArgs, parsePercentBox, positionalArgs, type ArgToken } from '../../extension.ts';
import type { CompileContext } from '../../extension.ts';
import type { SourceLocation } from '../../types.ts';

/** Constantes da encenação de vitrine (`docs/ROTEIRO_VITRINE.md` §10). */
export const VITRINE_CONFIG = Object.freeze({
  /** `@move` sem duração (ms). */
  moveMs: 800,
  /** `@camera` sem duração (ms). */
  cameraMs: 2000,
  /** `@anima` sem duração (ms). */
  animaMs: 600,
  /** `@luz`/`@foco` sem duração (ms). */
  veuMs: 800,
  /** `@lampejo` sem duração (ms) — o tempo total na tela; a entrada e a saída são `lampejoFadeMs`. */
  lampejoMs: 1500,
  lampejoFadeMs: 250,
  /** `@cartao` sem duração (ms), com entrada e saída de `cartaoFadeMs`. */
  cartaoMs: 2500,
  cartaoFadeMs: 400,
  /** `entra=<filtro>` sem duração (ms). */
  entradaMs: 500,
  /**
   * Alvo mínimo do `@alvo` (pt do palco): 44 px CSS no celular deitado de 360 px de altura, com o palco de 540 pt
   * inteiro na altura (44 × 540 / 360 = 66). Ponto menor que isso cresce em volta do centro.
   */
  minTargetPt: 66,
  /** Aro do `@alvo` (contorno discreto, o realce da seleção por teclado aparece nele). */
  ringColor: '#FFFFFFB3',
  ringWidth: 2,
  /** Opacidade padrão do véu do `@foco` nas bordas e do `@luz` com cor solta. */
  focoOpacity: 0.6,
  luzOpacity: 0.35,
  /** Tons do `@lampejo` (sépia: duotom escuro → claro) e a vinheta. */
  lampejoDark: '#2B1D10',
  lampejoLight: '#F3E6C8',
  vignette: '#1A1208',
  vignetteOpacity: 0.55,
  /** Faixa de escala da perspectiva da `@multidao` (o de trás → o da frente). */
  crowdScale: [0.55, 1] as readonly [number, number],
  /** Altura (pt) de um figurante da frente na `@multidao` sem `altura=`. */
  crowdHeight: 260,
  /** Faixa de escala e giro do `@enxame`. */
  swarmScale: [0.5, 1.1] as readonly [number, number],
  swarmRotation: 25,
});

/** Diagnóstico de leitura: erro com a posição do token. */
export function argError(ctx: CompileContext, message: string, tok?: ArgToken): void {
  ctx.error(message, tok?.at);
}

/** Lê os argumentos padrão (`parseArgs`) — o nó que as diretivas da vitrine compilam. */
export interface VitrineNode {
  readonly tokens: readonly ArgToken[];
  readonly words: readonly ArgToken[];
  readonly named: ReadonlyMap<string, ArgToken>;
  readonly at: SourceLocation;
  readonly errors: readonly { readonly message: string; readonly at: SourceLocation }[];
}

export function readNode(args: string, at: SourceLocation): VitrineNode {
  const p = parseArgs(args, at);
  return {
    tokens: p.tokens,
    words: positionalArgs(p.tokens),
    named: namedArgs(p.tokens),
    at,
    errors: p.errors,
  };
}

/** Reporta os erros de sintaxe dos argumentos e os atributos fora da lista. Devolve `false` se houve erro. */
export function checkNode(ctx: CompileContext, name: string, node: VitrineNode, keys: readonly string[]): boolean {
  let ok = true;
  for (const e of node.errors) {
    ctx.error(e.message, e.at);
    ok = false;
  }
  for (const [k, t] of node.named)
    if (!keys.includes(k)) {
      ctx.error(`atributo desconhecido em @${name}: ${k}= (conhecidos: ${keys.join(', ') || 'nenhum'})`, t.at);
      ok = false;
    }
  return ok;
}

/** Inteiro de ms (`600`, `600ms`, `1.5s`). */
export function parseMs(v: string): number | null {
  const m = /^(\d+(?:[.,]\d+)?)(ms|s)?$/.exec(v.trim());
  if (!m) return null;
  const n = Number((m[1] as string).replace(',', '.'));
  return Math.round(m[2] === 's' ? n * 1000 : n);
}

/** Número (aceita vírgula decimal). */
export function parseNum(v: string): number | null {
  const s = v.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** É um posicional de duração? */
export const isMsWord = (t: ArgToken | undefined): boolean => !!t && t.kind === 'word' && parseMs(t.value) !== null;

/** `#RRGGBB[AA]` → maiúsculas; `null` se inválida. */
export function parseColor(v: string): string | null {
  return /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/.test(v) ? v.toUpperCase() : null;
}

/** Cor com opacidade 0..1 → `#RRGGBBAA`. */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `${color.slice(0, 7).toUpperCase()}${a}`;
}

/** Fração 0..1 de `0.4`, `40%`. */
export function parseFraction(v: string): number | null {
  const s = v.trim();
  const pct = /^(-?\d+(?:[.,]\d+)?)%$/.exec(s);
  if (pct) return Number((pct[1] as string).replace(',', '.')) / 100;
  const n = parseNum(s);
  return n === null ? null : n;
}

/** Comprimento: `12` (pt) ou `5%` (de `ref`). */
export function parseLength(v: string, ref: number): number | null {
  const s = v.trim();
  const pct = /^(-?\d+(?:[.,]\d+)?)%$/.exec(s);
  if (pct) return (Number((pct[1] as string).replace(',', '.')) / 100) * ref;
  return parseNum(s);
}

/** `x%,y%,l%,a%` (frações do palco) → pt do palco. */
export function boxFromPercent(v: string, stage: { w: number; h: number }): Rect | null {
  const b = parsePercentBox(v);
  if (!b || b.w === undefined || b.h === undefined) return null;
  return { x: b.x * stage.w, y: b.y * stage.h, w: b.w * stage.w, h: b.h * stage.h };
}

/**
 * Confere uma região `x%,y%,l%,a%` já em frações (0..1): largura e altura de pelo menos `min` (1 %) e tudo
 * dentro do quadro (sem % negativo, sem `x+l`/`y+a` passando de 100 %). Devolve a mensagem do erro ou `null`.
 */
export function regionProblem(b: Rect, min = 0.01): string | null {
  const eps = 1e-9;
  if (b.w < min - eps || b.h < min - eps) return `largura e altura precisam de pelo menos ${min * 100}%`;
  if (b.x < -eps || b.y < -eps) return 'x% e y% não podem ser negativos';
  if (b.x + b.w > 1 + eps || b.y + b.h > 1 + eps) return 'a região passa de 100% (x+l e y+a vão no máximo a 100%)';
  return null;
}

/** Curvas (`curva=`) → aceleração/desaceleração das animações (frações da duração). */
export const CURVES: Readonly<Record<string, { accel?: number; decel?: number }>> = Object.freeze({
  linear: {},
  suave: { accel: 0.3, decel: 0.3 },
  entrar: { decel: 0.6 },
  sair: { accel: 0.6 },
});

/** Direções (`direcao=`, `entra=<filtro>:<direção>`) → `TransitionDir` e o sufixo dos filtros. */
export const DIRECTIONS: Readonly<Record<string, { dir: TransitionDir; filter: string }>> = Object.freeze({
  esquerda: { dir: 'l', filter: 'left' },
  direita: { dir: 'r', filter: 'right' },
  cima: { dir: 'u', filter: 'up' },
  baixo: { dir: 'd', filter: 'down' },
  dentro: { dir: 'in', filter: 'in' },
  fora: { dir: 'out', filter: 'out' },
  horizontal: { dir: 'horz', filter: 'horizontal' },
  vertical: { dir: 'vert', filter: 'vertical' },
});

/**
 * Filtros de entrada (`entra=<filtro>[:<direção>]`) → `animEffect.filter` que o runtime desenha
 * (`RENDERED_ANIM_FILTERS`: fade, wipe, circle, box, barn, diamond). `apagar` é o nome do PowerPoint em português.
 */
export const ENTRY_FILTERS: Readonly<Record<string, { filter: string; dirs?: readonly string[]; dflt?: string }>> =
  Object.freeze({
    esmaecer: { filter: 'fade' },
    apagar: { filter: 'wipe', dirs: ['esquerda', 'direita', 'cima', 'baixo'], dflt: 'esquerda' },
    circulo: { filter: 'circle', dirs: ['dentro', 'fora'], dflt: 'fora' },
    caixa: { filter: 'box', dirs: ['dentro', 'fora'], dflt: 'fora' },
    barras: { filter: 'barn', dirs: ['horizontal', 'vertical'], dflt: 'vertical' },
    losango: { filter: 'diamond', dirs: ['dentro', 'fora'], dflt: 'fora' },
  });

/** O texto `animEffect.filter` de um filtro com direção (`wipe(left)`, `circle(out)`, `barn(inVertical)`). */
export function filterString(name: string, dirWord: string | undefined): string | null {
  const f = ENTRY_FILTERS[name];
  if (!f) return null;
  if (!f.dirs) return f.filter;
  const d = dirWord ?? (f.dflt as string);
  if (!f.dirs.includes(d)) return null;
  if (f.filter === 'barn') return `barn(in${d === 'horizontal' ? 'Horizontal' : 'Vertical'})`;
  return `${f.filter}(${(DIRECTIONS[d] as { filter: string }).filter})`;
}

/**
 * RNG com semente (mulberry32): mesma semente = mesma sequência em qualquer máquina (determinismo, F8_DESENHO
 * §3.10). Não é o `createRng` do runtime (o `screenplay` só depende do formato), mas segue a mesma regra: nada de
 * `Math.random`.
 */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Arredonda em 6 casas (como o núcleo) — saída estável byte a byte. */
export const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** Identidade de um item da vitrine (`vitrine-<tipo>:<cena>:<n|nome>`). */
export const vitrineIdentity = (tipo: string, scene: string, key: string | number): string =>
  `vitrine-${tipo}:${scene}:${key}`;

/** A identidade é de um item da vitrine? */
export const isVitrineIdentity = (identity: string | undefined): boolean =>
  !!identity && identity.startsWith('vitrine-');

/** Compara posições no arquivo (linha, coluna). */
export function cmpAt(a: SourceLocation, b: SourceLocation): number {
  return a.line - b.line || a.column - b.column;
}
