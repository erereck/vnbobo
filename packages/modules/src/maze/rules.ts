/**
 * Regras PURAS do labirinto (simulação separada da renderização). Dono: G2. Fonte: LabirintoCore
 * (`local/extract/sub_ep1/vba.txt` e `sub_ep2/vba.txt`; relatório `vba_sub_minigames.md` §2.5).
 *
 * - O caminho seguro é a UNIÃO das caixas VISÍVEIS cujo nome começa com `!` (`SetarLabirinto`:
 *   `Left(shp.Name, 1) = "!"`; `CursorOnShape` = ponto na caixa, bordas incluídas, e falso se a forma
 *   está oculta — por isso o `!final` só vale depois das chaves). Qualquer outra forma (`#`, os
 *   enfeites `jgf`/`ug`… do 823) NÃO é segura: só o `!` conta, mesmo onde um `#` encosta num `!`.
 * - Portal: nome que começa com dígito no formato `N.M` (`Split(nome, ".")` → `GoToSlide N`, `ActTp = M`).
 * - Ponto de início: `$N` (o `TpMouse` leva ao CENTRO da forma).
 * - Encontro: `*`; chave: `%`; saídas: `TP FINAL` (ep1) e `Porta` (ep2).
 */
import type { JsonValue, Rect } from '@vnbobo/format';
import { contains, type Point } from '../kit/collide.ts';
import { roundHalfEven, uniformInt, type RandLike } from '../kit/rng.ts';

/** O ponto está no caminho (dentro de ALGUMA caixa segura, bordas incluídas)? */
export function onPath(p: Point, safe: readonly Rect[]): boolean {
  for (const r of safe) if (contains(r, p)) return true;
  return false;
}

/** Portal pelo nome (`"826.1"` = sala de número 826, ponto de início 1); `null` se não for portal. */
export function parsePortal(name: string): { room: number; spawn: number } | null {
  const m = /^(\d+)\.(\d+)$/.exec(name.trim());
  if (!m) return null;
  const room = Number(m[1]);
  const spawn = Number(m[2]);
  return Number.isSafeInteger(room) && Number.isSafeInteger(spawn) ? { room, spawn } : null;
}

/** Número do ponto de início (`"$3"` → 3); `null` se o nome não for um ponto de início. */
export function spawnNumber(name: string, prefix = '$'): number | null {
  if (!name.startsWith(prefix)) return null;
  const rest = name.slice(prefix.length);
  if (!/^\d+$/.test(rest)) return null;
  const n = Number(rest);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Pontos de uma varredura de `from` até `to` (sem `from`, com `to`), espaçados no máximo `step`: um
 * movimento rápido entre dois quadros não atravessa uma parede nem pula um encontro.
 */
export function sweepPoints(from: Point, to: Point, step: number): Point[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const n = Math.max(1, Math.ceil(dist / Math.max(0.5, step)));
  const out: Point[] = [];
  for (let i = 1; i <= n; i++) out.push({ x: from.x + (dx * i) / n, y: from.y + (dy * i) / n });
  return out;
}

/**
 * Chance de um encontro estar armado numa visita: a da sala (`base`); com "menos encontros", no máximo
 * `reducedCap` — SÓ para encontro ALEATÓRIO (`base` < 1: o labirinto da prisão do ep2, DECISOES #18d). O
 * encontro FIXO (`base` ≥ 1: a rede do ep1, onde o VBA armava todos no Novo Jogo e cada batalha rende
 * dinheiro que atravessa a série) não muda. Limitada a 0..1.
 */
export function armChance(base: number, reduced: boolean, reducedCap: number): number {
  const b = Number.isFinite(base) ? base : 0;
  const p = reduced && b < 1 ? Math.min(b, Number.isFinite(reducedCap) ? reducedCap : b) : b;
  return Math.max(0, Math.min(1, p));
}

/**
 * Batalha do encontro. `uniform` (padrão, DECISOES #10) ou `vbaRound` = o `Choice(a, b, c)` do BetterVB:
 * `Var(RandomNum(0, n - 1))` — o índice real vira inteiro com arredondamento BANCÁRIO, então os extremos
 * têm metade da chance dos do meio (25/50/25 com 3).
 */
export function pickBattle<T>(r: RandLike, list: readonly T[], choice: string): T {
  if (!list.length) throw new RangeError('pickBattle em lista vazia');
  const i = choice === 'vbaRound' ? roundHalfEven(r.float() * (list.length - 1)) : uniformInt(r, 0, list.length - 1);
  return list[Math.max(0, Math.min(list.length - 1, i))] as T;
}

/** Lista de textos de uma variável (outro tipo = vazia; itens que não são texto são ignorados). */
export function stringList(v: JsonValue | undefined): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string');
}

/** Ponto de volta da batalha guardado como `[ID do encontro, x, y]`; `null` se não houver/for inválido. */
export function readReturnPoint(v: JsonValue | undefined): { id: string; x: number; y: number } | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const [id, x, y] = v;
  if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { id, x, y };
}

export function writeReturnPoint(id: string, p: Point): JsonValue {
  return [id, Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000];
}

/** Inteiro positivo de uma variável/parâmetro, ou `null`. */
export function positiveInt(v: JsonValue | undefined): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
}

/** Caixas do pino (`Local`) e do sprite (`Galera`) com a PONTA do pino em `hot` (o sprite fica acima do pino). */
export function avatarPlacement(
  hot: Point,
  pin: { w: number; h: number },
  avatar: { w: number; h: number },
): { pin: Rect; avatar: Rect } {
  const pinBox = { x: hot.x - pin.w / 2, y: hot.y - pin.h, w: pin.w, h: pin.h };
  const avatarBox = { x: hot.x - avatar.w / 2, y: pinBox.y - avatar.h, w: avatar.w, h: avatar.h };
  return { pin: pinBox, avatar: avatarBox };
}

/**
 * Zona onde o arrasto pode começar: o avatar (sprite + pino) com folga `margin` dos lados e em cima, e
 * descendo até `below` pt abaixo da ponta do pino (o dedo ali deixa o avatar acima dele).
 */
export function grabZone(hot: Point, pin: Rect, avatar: Rect, margin: number, below: number): Rect {
  const left = Math.min(pin.x, avatar.x) - margin;
  const right = Math.max(pin.x + pin.w, avatar.x + avatar.w) + margin;
  const top = Math.min(pin.y, avatar.y) - margin;
  const bottom = Math.max(hot.y + below, pin.y + pin.h + margin);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Nome de RESULTADO válido no formato (`^[A-Za-z_][A-Za-z0-9_-]*$`): `prefixo-<nome>` com o que não
 * vale trocado por `_` — portal `"826.1"` → `portal-826_1`; batalha `"Amala1"` → `encounter-Amala1`.
 */
export function outcomeName(prefix: 'portal' | 'encounter', raw: string): string {
  return `${prefix}-${raw.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

/**
 * Caixa segura com ESPESSURA mínima `t` (só no eixo fino, centrada): ajuda de TOQUE para corredores de
 * 9–10 pt (o 826 do ep1: ~6 px num celular 800×360). Caixas já grossas não mudam; medido nas salas reais
 * que nenhum pedaço separado do caminho se junta (`maze-real.test.ts`).
 */
export function thicken(r: Rect, t: number): Rect {
  const w = Math.max(r.w, t);
  const h = Math.max(r.h, t);
  return w === r.w && h === r.h ? r : { x: r.x - (w - r.w) / 2, y: r.y - (h - r.h) / 2, w, h };
}
