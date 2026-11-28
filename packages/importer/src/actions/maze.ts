/**
 * (G8, F2b) Passo de PROJETO: a ESTRUTURA dos labirintos de convenção do VBA (`LabirintoCore`) para o módulo
 * `maze` — o contrato está na seção G2 do `packages/modules/CONTRACT.md` ("Para a G8"; referência executável da
 * G2: o contorno que gravava uma cópia do projeto importado). Lê `params.mazes` do perfil (`MazeParam`).
 *
 * Convenção de nomes (a do módulo, `MAZE_DEFAULTS.names`): avatar `Galera` + pino `Local`, caminho `!`, início
 * `$N`, chave `%`, encontro `*`, portal `N.M` (sala de POSIÇÃO N no capítulo — a numeração do VBA —, ponto `$M`).
 *
 * - **Salas** (posições `rooms` do capítulo que têm avatar, pino, caminho e início): `Slide.module` do labirinto
 *   com `onLose: [retry]` (o labirinto não perde) e:
 *   - rede (`network`): `params { variant, room: <posição>, keys: <total de %>, encounters, encounterChance,
 *     ignore }`, `onWin` = a SAÍDA (o `onWin` do desafio que a regra de shape já pôs), `outcomes`
 *     `portal-N_M` → `goto` da sala N para cada portal de OUTRA sala (portal para a própria sala é teleporte, sem
 *     resultado) e `encounter-<inimigo>` → `call` da introdução da batalha (a vitória dela faz `return`);
 *   - sorteadas (`random`): `params { variant, encounters, encounterChance, ignore }`, `onWin` = a PORTA: cadeia
 *     de `if <dest> == "<destino>" → goto <destino>` sobre os destinos que as setas do mapa gravam (nenhum casou
 *     = a 1ª tela do mapa — nunca sem navegação), `outcomes` só de encontro; sem `bgm`, a música do mapa.
 *   - `!` com rotação NO MUNDO que não é múltiplo de 90° → `params.ignore` (a API do módulo só vê a caixa
 *     alinhada aos eixos, que abriria a sala; o autor traçou a diagonal também com degraus sem rotação).
 *   - cartão do modo história (`Slide.challenge`): o texto de JOGADOR de `card`, o MESMO `onWin`, sem `outcomes`
 *     (o cartão mostraria os nomes internos como botões) e sem `params`.
 * - **Batalhas de encontro**: os desafios/módulos do capítulo com `params.encounter: true` e `params.enemy`
 *   (o `call` vai ao `checkpoint` deles — a introdução com a música da batalha).
 * - **Entradas da rede**: todo slide de FORA que avança para uma sala (auto-avanço/clique) ou faz `goto` para uma
 *   sala ganha no `onEnter` `<spawn> = 1` e, com encontros, `<return> = []` (visita NOVA: um ponto de volta velho
 *   de batalha abandonada não vale). As setas do sorteio são do PERFIL (regra de macro: `setVar` do destino +
 *   `setVar` do ponto de volta + `randomGoto` das salas, na mesma lista).
 *
 * Nada some em silêncio: sala sem a convenção, portal para sala inexistente, encontro sem batalha → aviso.
 *
 * Dono: G8 (F2b; `importer/src/actions/**` com tratador novo — registrado no CONTRACT do importador).
 */
import {
  forEachAction,
  forEachObject,
  type Action,
  type Challenge,
  type ChapterId,
  type JsonObject,
  type ModuleRef,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { ImportContext, ProjectDraft } from '../context.ts';
import { profileParams, type MazeParam } from './params.ts';

/** Nomes da convenção do VBA (os mesmos de `MAZE_DEFAULTS.names` do módulo — o importador não depende dele). */
export const MAZE_NAMES = {
  avatar: 'Galera',
  pin: 'Local',
  safe: '!',
  spawnPrefix: '$',
  key: '%',
  encounter: '*',
} as const;

/** Variáveis do estado que atravessa (os nomes de `MAZE_DEFAULTS.vars` + o destino do sorteio). */
export const MAZE_VARS = { spawn: 'maze_spawn', returnPoint: 'maze_return', dest: 'maze_dest' } as const;

/** Portal `N.M` → sala N, ponto M (`parsePortal` do módulo). */
export function parsePortal(name: string): { room: number; spawn: number } | null {
  const m = /^(\d+)\.(\d+)$/.exec(name.trim());
  if (!m) return null;
  const room = Number(m[1]);
  const spawn = Number(m[2]);
  return Number.isSafeInteger(room) && Number.isSafeInteger(spawn) ? { room, spawn } : null;
}

/** Nome do resultado (`outcomeName` do módulo): `portal-N_M`, `encounter-<inimigo>`. */
export function mazeOutcomeName(prefix: 'portal' | 'encounter', raw: string): string {
  return `${prefix}-${raw.trim().replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

function flatNames(s: Slide): string[] {
  const out: string[] = [];
  forEachObject(s.objects, (o) => out.push(o.name));
  return out;
}

/** IDs dos `!` cuja rotação no MUNDO (somada à dos grupos) não é múltiplo de 90°. */
export function rotatedSafeIds(s: Slide): string[] {
  const out: string[] = [];
  const walk = (os: readonly SceneObject[], rot: number): void => {
    for (const o of os) {
      const r = rot + (o.rot ?? 0);
      if (o.name.startsWith(MAZE_NAMES.safe) && Math.abs(r / 90 - Math.round(r / 90)) > 1e-6) out.push(o.id);
      if (o.kind === 'group') walk(o.children, r);
    }
  };
  walk(s.objects, 0);
  return out;
}

const spawnOf = (name: string): number | null => {
  if (!name.startsWith(MAZE_NAMES.spawnPrefix)) return null;
  const rest = name.slice(MAZE_NAMES.spawnPrefix.length);
  return /^\d+$/.test(rest) ? Number(rest) : null;
};

/** O que falta para o slide ser uma sala (vazio = é sala). */
export function roomGaps(s: Slide): string[] {
  const names = flatNames(s);
  const gaps: string[] = [];
  for (const n of [MAZE_NAMES.avatar, MAZE_NAMES.pin, MAZE_NAMES.safe]) if (!names.includes(n)) gaps.push(`"${n}"`);
  if (!names.some((n) => spawnOf(n) !== null)) gaps.push(`"${MAZE_NAMES.spawnPrefix}N"`);
  return gaps;
}

/** Literal de texto da linguagem de expressões (`"…"`). */
const strLit = (s: string): string => JSON.stringify(s);

/** Texto de um `setVar` cujo valor é um literal de texto (`"…"`); `null` se não for. */
function stringLiteral(src: string): string | null {
  try {
    const v = JSON.parse(src) as unknown;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

export interface MazeStats {
  chapter: ChapterId;
  variant: MazeParam['variant'];
  rooms: number;
  keys: number;
  battles: number;
  /** Resultados `portal-*` gravados (rede). */
  portals: number;
  /** Slides de fora que ganharam o `onEnter` de entrada (rede). */
  entries: number;
  /** Destinos gravados pelas setas (sorteadas). */
  dests: number;
}

/** Aplica a estrutura de todos os labirintos de `params.mazes` ao rascunho (idempotente nas salas). */
export function applyMazeStructure(draft: ProjectDraft, ctx: ImportContext): MazeStats[] {
  const params = profileParams(ctx.options.profile);
  const stats: MazeStats[] = [];
  for (const maze of params.mazes) {
    const r = applyMaze(draft, ctx, maze);
    if (r) stats.push(r);
  }
  return stats;
}

function applyMaze(draft: ProjectDraft, ctx: ImportContext, maze: MazeParam): MazeStats | null {
  const ch = maze.chapter;
  const slides = draft.sections.filter((s) => s.chapter === ch).flatMap((s) => s.slides);
  if (!slides.length) return null; // capítulo fora da importação (`only`)
  const moduleId = 'maze';
  const vars = {
    spawn: maze.vars?.spawn ?? MAZE_VARS.spawn,
    returnPoint: maze.vars?.returnPoint ?? MAZE_VARS.returnPoint,
    dest: maze.vars?.dest ?? MAZE_VARS.dest,
  };
  const warn = (code: 'action.badParameter' | 'action.deadLink', message: string, slideId?: SlideId): void =>
    ctx.warnings.add(code, `mazes.${ch}: ${message}`, { chapter: ch, ...(slideId ? { slideId } : {}) });
  const [from, to] = maze.rooms;
  const rooms: Slide[] = [];
  for (const s of slides) {
    const i = s.origin?.index;
    if (i === undefined || i < from || i > to) continue;
    const gaps = roomGaps(s);
    if (gaps.length) {
      // posição sem a convenção de sala: fica como está (cutscene/aviso dentro da faixa)
      if (s.advance.afterMs === undefined)
        warn('action.badParameter', `slide ${i} não é sala (faltam ${gaps.join(', ')})`, s.id);
      continue;
    }
    if (s.advance.afterMs !== undefined) continue; // prévia que avança sozinha: não é sala jogável
    rooms.push(s);
  }
  if (!rooms.length) {
    warn('action.badParameter', `nenhuma sala nas posições ${from}–${to}`);
    return null;
  }
  const roomIds = new Set(rooms.map((s) => s.id));

  // Batalhas de encontro do capítulo: inimigo → slide de entrada (o checkpoint = a introdução com a música).
  const battles = new Map<string, SlideId>();
  for (const s of slides) {
    const ref = s.module ?? s.challenge;
    const p = ref?.params;
    if (!p || p['encounter'] !== true || typeof p['enemy'] !== 'string') continue;
    if (!battles.has(p['enemy'])) battles.set(p['enemy'], ref?.checkpoint ?? s.id);
  }
  const hasEncounters = rooms.some((s) => flatNames(s).includes(MAZE_NAMES.encounter));
  if (hasEncounters && !battles.size) warn('action.badParameter', 'salas com encontro "*" sem batalha de encontro');
  const encOutcomes: Record<string, Action[]> = {};
  if (hasEncounters)
    for (const [enemy, intro] of battles)
      encOutcomes[mazeOutcomeName('encounter', enemy)] = [{ do: 'call', slide: intro }];
  const encounters = hasEncounters ? [...battles.keys()] : [];

  const card = (onWin: Action[]): Challenge => ({
    title: maze.card.title,
    ...(maze.card.description ? { description: maze.card.description } : {}),
    module: moduleId,
    onWin: structuredClone(onWin),
    onLose: [{ do: 'retry' }],
  });
  const baseParams = (s: Slide): JsonObject => {
    const ignore = rotatedSafeIds(s);
    return {
      ...(encounters.length ? { encounters: [...encounters] } : {}),
      encounterChance: maze.encounterChance,
      ...(ignore.length ? { ignore } : {}),
    };
  };

  if (maze.variant === 'network') {
    const byIndex = new Map(rooms.map((s) => [s.origin?.index as number, s]));
    const keys = rooms.reduce((n, s) => n + flatNames(s).filter((x) => x === MAZE_NAMES.key).length, 0);
    const exit = rooms.find((s) => s.challenge?.onWin.length)?.challenge?.onWin;
    if (!exit) {
      warn('action.badParameter', 'nenhuma sala tem a saída (onWin do desafio)');
      return null;
    }
    let portals = 0;
    for (const s of rooms) {
      const index = s.origin?.index as number;
      const outcomes: Record<string, Action[]> = { ...structuredClone(encOutcomes) };
      for (const name of flatNames(s)) {
        const p = parsePortal(name);
        if (!p || p.room === index) continue;
        const target = byIndex.get(p.room);
        if (!target) {
          warn('action.deadLink', `portal "${name.trim()}" do slide ${index}: a sala ${p.room} não existe`, s.id);
          continue;
        }
        if (!flatNames(target).some((n) => spawnOf(n) === p.spawn))
          warn(
            'action.badParameter',
            `portal "${name.trim()}" do slide ${index}: a sala ${p.room} não tem $${p.spawn}`,
            s.id,
          );
        outcomes[mazeOutcomeName('portal', name)] = [{ do: 'goto', slide: target.id }];
        portals++;
      }
      const onWin = structuredClone(s.challenge?.onWin.length ? s.challenge.onWin : exit);
      const ref: ModuleRef = {
        module: moduleId,
        params: { variant: 'network', room: index, ...(keys ? { keys } : {}), ...baseParams(s) },
        onWin,
        onLose: [{ do: 'retry' }],
        ...(Object.keys(outcomes).length ? { outcomes } : {}),
      };
      s.module = ref;
      s.challenge = card(onWin);
    }
    // Entradas: todo slide de fora que leva a uma sala grava o ponto de chegada (e zera a volta da batalha).
    let entries = 0;
    slides.forEach((s, i) => {
      if (roomIds.has(s.id)) return;
      const next = slides[i + 1];
      let into = !!next && roomIds.has(next.id) && (s.advance.afterMs !== undefined || s.advance.onClick);
      forEachAction(s, (a) => {
        if (a.do === 'goto' && roomIds.has(a.slide)) into = true;
      });
      if (!into) return;
      const add: Action[] = [];
      const has = (name: string): boolean => (s.onEnter ?? []).some((a) => a.do === 'setVar' && a.name === name);
      if (!has(vars.spawn)) add.push({ do: 'setVar', name: vars.spawn, op: 'set', value: '1' });
      if (hasEncounters && !has(vars.returnPoint))
        add.push({ do: 'setVar', name: vars.returnPoint, op: 'set', value: '[]' });
      if (add.length) s.onEnter = [...(s.onEnter ?? []), ...add];
      entries++;
    });
    return {
      chapter: ch,
      variant: 'network',
      rooms: rooms.length,
      keys,
      battles: battles.size,
      portals,
      entries,
      dests: 0,
    };
  }

  // Sorteadas: as setas do mapa (perfil) gravam o destino e sorteiam as salas.
  const dests: string[] = [];
  let firstMap: SlideId | undefined;
  let mapBgm: Slide['bgm'];
  for (const s of slides) {
    if (roomIds.has(s.id)) continue;
    forEachAction(s, (a) => {
      if (a.do === 'setVar' && a.name === vars.dest && a.op === 'set') {
        const d = stringLiteral(a.value);
        if (d !== null && !dests.includes(d)) dests.push(d);
      }
      if (a.do === 'randomGoto' && a.slides.some((x) => roomIds.has(x)) && firstMap === undefined) {
        firstMap = s.id;
        mapBgm = s.bgm;
      }
    });
  }
  if (firstMap === undefined) {
    warn('action.badParameter', 'nenhuma seta sorteia as salas (randomGoto)');
    return null;
  }
  let door: Action[] = [{ do: 'goto', slide: firstMap }];
  for (const d of [...dests].reverse())
    door = [{ do: 'if', cond: `${vars.dest} == ${strLit(d)}`, then: [{ do: 'goto', slide: d }], else: door }];
  for (const s of rooms) {
    s.module = {
      module: moduleId,
      params: { variant: 'random', ...baseParams(s) },
      onWin: structuredClone(door),
      onLose: [{ do: 'retry' }],
      ...(Object.keys(encOutcomes).length ? { outcomes: structuredClone(encOutcomes) } : {}),
    };
    s.challenge = card(door);
    if (maze.bgmFromArrows !== false && s.bgm === undefined && mapBgm) s.bgm = structuredClone(mapBgm);
  }
  return {
    chapter: ch,
    variant: 'random',
    rooms: rooms.length,
    keys: 0,
    battles: battles.size,
    portals: 0,
    entries: 0,
    dests: dests.length,
  };
}
