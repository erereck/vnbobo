/**
 * Leitura de uma SALA pelos nomes dos objetos (a convenção do VBA, configurável em `names`) e dos
 * parâmetros da sala (`ModuleRef.params`). Só a API pública (`ModuleContext`/`ObjectApi`). Dono: G2.
 */
import type { JsonObject, Rect } from '@vnbobo/format';
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { center, type Point } from '../kit/collide.ts';
import type { MazeConfig, MazeParams } from './config.ts';
import { parsePortal, positiveInt, spawnNumber } from './rules.ts';
import type { MazeItem, MazePortal } from './sim.ts';

export interface RoomObjects {
  /** Caixas seguras `!…` (todas; a visibilidade é lida na hora). */
  safe: ObjectApi[];
  /** Caminho que aparece com todas as chaves (`!final`). */
  finals: ObjectApi[];
  /** `$N` → objeto (o primeiro com o número). */
  spawns: Map<number, ObjectApi>;
  portals: { obj: ObjectApi; portal: MazePortal }[];
  exits: ObjectApi[];
  keys: ObjectApi[];
  encounters: ObjectApi[];
}

/** Objetos da sala pela convenção; os de ID em `ignore` (`params.ignore`) ficam de fora de tudo. */
export function readRoom(
  ctx: ModuleContext,
  names: MazeConfig['names'],
  ignore: ReadonlySet<string> = new Set(),
): RoomObjects {
  const room: RoomObjects = {
    safe: [],
    finals: [],
    spawns: new Map(),
    portals: [],
    exits: [],
    keys: [],
    encounters: [],
  };
  for (const o of ctx.all()) {
    if (ignore.has(o.id)) continue;
    const name = o.name;
    if (name === names.finalPath) room.finals.push(o);
    if (name.startsWith(names.safe)) {
      room.safe.push(o);
      continue;
    }
    const n = spawnNumber(name, names.spawnPrefix);
    if (n !== null) {
      if (!room.spawns.has(n)) room.spawns.set(n, o);
      continue;
    }
    const portal = parsePortal(name);
    if (portal) {
      room.portals.push({ obj: o, portal: { name, room: portal.room, spawn: portal.spawn, box: o.bounds() } });
      continue;
    }
    if (names.exits.includes(name)) room.exits.push(o);
    else if (name === names.key) room.keys.push(o);
    else if (name === names.encounter) room.encounters.push(o);
  }
  return room;
}

/** Caixas seguras VISÍVEIS agora. */
export function safeBoxes(room: RoomObjects): Rect[] {
  return room.safe.filter((o) => o.visible).map((o) => o.bounds());
}

export const itemOf = (o: ObjectApi): MazeItem => ({ id: o.id, box: o.bounds() });

/** Centro do `$N` (o `TpMouse`); sem ele, o `$1`; sem nenhum dos dois, o de menor número. */
export function spawnPoint(room: RoomObjects, n: number, warn: (m: string) => void): Point | null {
  const o = room.spawns.get(n) ?? room.spawns.get(1) ?? [...room.spawns.entries()].sort((a, b) => a[0] - b[0])[0]?.[1];
  if (!o) return null;
  if (!room.spawns.has(n)) warn(`ponto de início $${n} não existe nesta sala: usando ${o.name}`);
  return center(o.bounds());
}

/** Parâmetros da sala com tipo conferido (o que vier errado vira aviso e fica de fora). */
export function readMazeParams(raw: JsonObject, warn: (m: string) => void): MazeParams {
  const out: MazeParams = {
    variant: 'network',
    room: null,
    encounterChance: null,
    encounters: null,
    keys: null,
    spawn: null,
    ignore: null,
  };
  const v = raw['variant'];
  if (v === 'random' || v === 'network') out.variant = v;
  else if (v !== undefined) warn(`params.variant "${String(v)}" desconhecido (usando network)`);
  const intParam = (key: 'room' | 'keys' | 'spawn'): void => {
    const x = raw[key];
    if (x === undefined) return;
    const n = positiveInt(x);
    if (n === null) warn(`params.${key} inválido: ${JSON.stringify(x)}`);
    else out[key] = n;
  };
  intParam('room');
  intParam('keys');
  intParam('spawn');
  const ch = raw['encounterChance'];
  if (typeof ch === 'number' && ch >= 0 && ch <= 1) out.encounterChance = ch;
  else if (ch !== undefined) warn(`params.encounterChance inválido: ${JSON.stringify(ch)}`);
  const enc = raw['encounters'];
  if (Array.isArray(enc) && enc.every((e) => typeof e === 'string' && e.length > 0)) out.encounters = enc as string[];
  else if (enc !== undefined) warn(`params.encounters inválido: ${JSON.stringify(enc)}`);
  const ign = raw['ignore'];
  if (Array.isArray(ign) && ign.every((e) => typeof e === 'string' && e.length > 0)) out.ignore = ign as string[];
  else if (ign !== undefined) warn(`params.ignore inválido: ${JSON.stringify(ign)}`);
  return out;
}
