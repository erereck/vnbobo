/**
 * LABIRINTO contra as SALAS REAIS do SUB (pulado sem `local/`; dono: G2). Nada de conteúdo fica aqui:
 * as salas são achadas pela convenção do próprio módulo (slide com `Galera` + `Local` + caixas `!`), o
 * número da sala é a posição no capítulo (a numeração do VBA) e as batalhas de encontro são os slides
 * de batalha com `params.encounter`. Mede:
 * - estrutura: toda sala tem caminho, início, saída/portal; todo portal aponta para uma sala que existe e
 *   que tem o ponto de chegada; todo início está no caminho;
 * - bot no FALSO: de cada ponto de chegada até cada portal/saída, arrastando (toque) pelo meio do caminho;
 * - a REDE do ep1 de ponta a ponta (todas as salas, todas as chaves, encontros vencidos com a volta ao
 *   mesmo ponto) até a saída, encadeando as salas como o perfil vai encadear (resultado → próxima sala);
 * - o ep2: cada sala sorteada do início à porta, com e sem encontro; frequência em 200 visitas.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JsonObject, JsonValue, Rect, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { seededRand } from '../src/kit/rng.ts';
import { auditMazeRooms } from '../src/maze/audit.ts';
import { MODULE } from '../src/maze/index.ts';
import { createPlanner, walkRoute, type RoutePlanner } from '../src/maze/path.ts';
import { MAZE_DEFAULTS } from '../src/maze/config.ts';
import { onPath, outcomeName, parsePortal, spawnNumber, thicken } from '../src/maze/rules.ts';
import { specsFromSlide, startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';
import { LOCAL_PROJECTS, hasLocalProject, readLocalProject } from './support/real.ts';

type Pt = { x: number; y: number };
const HAS = hasLocalProject('subteste');

interface Room {
  chapter: string;
  /** Posição 1-based no capítulo (numeração do VBA). */
  pos: number;
  slide: Slide;
  specs: FakeObjectSpec[];
}

const flat = (specs: readonly FakeObjectSpec[]): FakeObjectSpec[] =>
  specs.flatMap((s) => [s, ...flat(s.children ?? [])]);
const boxOf = (s: FakeObjectSpec): Rect => ({ x: s.x, y: s.y, w: s.w, h: s.h });
const centerOf = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const contains = (r: Rect, p: Pt): boolean => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

let cache: { rooms: Room[]; battles: Map<string, string[]>; chapters: Map<string, Slide[]> } | null = null;
/** Salas (pela convenção do módulo), batalhas de encontro e slides (na ordem) por capítulo. */
function load(): { rooms: Room[]; battles: Map<string, string[]>; chapters: Map<string, Slide[]> } {
  if (cache) return cache;
  const p = readLocalProject('subteste');
  const rooms: Room[] = [];
  const battles = new Map<string, string[]>();
  const chapters = new Map<string, Slide[]>();
  for (const ch of p.chapters) {
    let pos = 0;
    const ordered: Slide[] = [];
    chapters.set(ch.id, ordered);
    const files = new Map<string, SectionFile>();
    for (const sec of ch.sections) {
      let file = files.get(sec.file);
      if (!file) {
        file = JSON.parse(readFileSync(join(LOCAL_PROJECTS, 'subteste', sec.file), 'utf8')) as SectionFile;
        files.set(sec.file, file);
      }
      for (const id of sec.slides) {
        pos++;
        const slide = file.slides.find((s) => s.id === id);
        if (!slide) continue;
        ordered.push(slide);
        const names = new Set(flat(specsFromSlide(slide)).map((s) => s.name));
        const ref = slide.module ?? slide.challenge;
        const bp = ref?.module === 'battle' ? ref.params : undefined;
        if (bp?.['encounter'] === true && typeof bp['enemy'] === 'string') {
          const l = battles.get(ch.id) ?? [];
          if (!l.includes(bp['enemy'])) l.push(bp['enemy']);
          battles.set(ch.id, l);
        }
        // sala de labirinto JOGÁVEL: avatar + pino + caminho + um início, num slide que NÃO avança sozinho
        // (a prévia animada que abre a rede tem os mesmos objetos e avança sozinha para a 1ª sala)
        const auto = slide.advance?.afterMs !== undefined;
        if (
          !auto &&
          names.has('Galera') &&
          names.has('Local') &&
          names.has('!') &&
          [...names].some((n) => spawnNumber(n) !== null)
        )
          rooms.push({ chapter: ch.id, pos, slide, specs: specsFromSlide(slide) });
      }
    }
  }
  cache = { rooms, battles, chapters };
  return cache;
}

const named = (room: Room, test: (n: string) => boolean): FakeObjectSpec[] =>
  flat(room.specs).filter((s) => test(s.name));
const spawnsOf = (room: Room): Map<number, Pt> => {
  const m = new Map<number, Pt>();
  for (const s of flat(room.specs)) {
    const n = spawnNumber(s.name);
    if (n !== null && !m.has(n)) m.set(n, centerOf(boxOf(s)));
  }
  return m;
};
const portalsOf = (room: Room) =>
  named(room, (n) => parsePortal(n) !== null).map((s) => ({ name: s.name, ...parsePortal(s.name)!, box: boxOf(s) }));
const exitsOf = (room: Room) =>
  named(room, (n) => n === 'TP FINAL' || n === 'Porta').map((s) => ({ name: s.name, box: boxOf(s) }));
const keysOf = (room: Room) => named(room, (n) => n === '%').map((s) => ({ id: s.id as string, box: boxOf(s) }));
const encountersOf = (room: Room) => named(room, (n) => n === '*').map((s) => ({ id: s.id as string, box: boxOf(s) }));
/**
 * IDs dos `!` com rotação NO MUNDO que não é múltiplo de 90°: a API dá a caixa alinhada aos eixos (`bounds()`),
 * que numa faixa diagonal cobre a sala quase inteira (o 827 do ep1). É o que a G8 grava em `params.ignore`.
 */
function rotatedSafeIds(slide: Slide): string[] {
  const out: string[] = [];
  const walk = (os: readonly SceneObject[], rot: number): void => {
    for (const o of os) {
      const r = rot + (o.rot ?? 0);
      if (o.name.startsWith('!') && Math.abs(r / 90 - Math.round(r / 90)) > 1e-6) out.push(o.id);
      if (o.kind === 'group') walk(o.children, r);
    }
  };
  walk(slide.objects, 0);
  return out;
}
/** `params` do `Slide.module` do labirinto, se a sala já vier ligada pela G8. */
const ownParams = (room: Room): JsonObject | undefined => {
  const own = room.slide.module?.module === 'maze' ? room.slide.module.params : undefined;
  return own && Object.keys(own).length && own['variant'] !== undefined && own['rooms'] === undefined ? own : undefined;
};
/** IDs que a sala ignora: os do perfil (sala ligada) ou os `!` girados (o que a G8 grava). */
const ignoredOf = (room: Room): Set<string> => {
  const own = ownParams(room);
  const list = own ? own['ignore'] : rotatedSafeIds(room.slide);
  return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
};
/** Caixas seguras da sala (sem as ignoradas); `ignore` explícito para comparar com/sem. */
const safeOf = (room: Room, finalOpen: boolean, ignore: ReadonlySet<string> = ignoredOf(room)): Rect[] =>
  named(room, (n) => n.startsWith('!'))
    .filter((s) => !ignore.has(s.id as string))
    .filter((s) => !s.hidden || (finalOpen && s.name === '!final'))
    .map(boxOf);
const isNetwork = (rooms: readonly Room[]): boolean => rooms.some((r) => portalsOf(r).length > 0);

/** Parâmetros da sala: os do slide (depois da G8) ou os derivados da convenção (o mesmo que a G8 grava). */
function paramsFor(room: Room, rooms: readonly Room[], battles: Map<string, string[]>): JsonObject {
  const own = ownParams(room);
  if (own) return own;
  const sameCh = rooms.filter((r) => r.chapter === room.chapter);
  const network = isNetwork(sameCh);
  const keys = sameCh.reduce((n, r) => n + keysOf(r).length, 0);
  const out: JsonObject = {
    variant: network ? 'network' : 'random',
    encounters: battles.get(room.chapter) ?? [],
    encounterChance: network ? 1 : 0.5,
  };
  if (network) out['room'] = room.pos;
  if (keys) out['keys'] = keys;
  const ignore = rotatedSafeIds(room.slide);
  if (ignore.length) out['ignore'] = ignore;
  return out;
}

/**
 * Planejador por conjunto de caixas, calculado UMA vez (as grades de folga são a parte cara: a rede do ep1
 * pede o mesmo caminho dezenas de vezes — sem a memória o teste levava ~100 s numa máquina carregada).
 */
const planners = new Map<string, RoutePlanner>();
function plannerOf(safe: readonly Rect[]): RoutePlanner {
  const key = JSON.stringify(safe);
  let p = planners.get(key);
  if (!p) planners.set(key, (p = createPlanner(safe)));
  return p;
}

/** Caixas seguras VISÍVEIS agora no falso (inclui o `!final` quando aberto). */
const liveSafe = (host: FakeHost, ignore: ReadonlySet<string>): Rect[] =>
  host.ctx
    .all()
    .filter((o) => o.name.startsWith('!') && o.visible && !ignore.has(o.id))
    .map((o) => o.bounds());

/** Mesmo ponto (até 1e-6 pt). */
const near = (a: Pt | undefined, b: Pt | undefined): boolean =>
  !!a && !!b && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

const hotOf = (host: FakeHost): Pt => {
  const s = host.state('Local');
  return { x: s.x + s.w / 2, y: s.y + s.h };
};

/** Arrasta o ponto quente pela rota com o DEDO 30 pt abaixo do pino (toque), um quadro a cada `step` pt. */
function dragRoute(host: FakeHost, points: readonly Pt[], release: boolean, step = 5): void {
  const g = { x: 0, y: 30 };
  const first = points[0] as Pt;
  host.pointer(first.x + g.x, first.y + g.y, true, true);
  host.frame();
  for (const p of walkRoute(points, step)) {
    if (host.ended) return;
    host.pointer(p.x + g.x, p.y + g.y, true, true);
    host.frame();
  }
  const last = points.at(-1) as Pt;
  host.pointer(last.x + g.x, last.y + g.y, !release, true);
  host.frame();
  if (!release) {
    host.pointer(last.x + g.x, last.y + g.y, false, true);
    host.frame();
  }
}

/** Sai de dentro de `box` (se estiver) e volta, para o alvo ficar ao alcance; devolve a rota usada. */
function routeTo(
  planner: RoutePlanner,
  from: Pt,
  goal: Rect,
  avoid: readonly Rect[],
  safe: readonly Rect[],
): Pt[] | null {
  if (contains(goal, from)) {
    // já dentro (chegou pelo portal de volta): sai para um ponto do caminho fora da caixa e volta
    for (const d of [24, 40, 60])
      for (const [dx, dy] of [
        [0, -d],
        [0, d],
        [-d, 0],
        [d, 0],
      ] as const) {
        const out = { x: from.x + dx, y: from.y + dy };
        if (contains(goal, out) || !onPath(out, safe)) continue;
        const back = planner.route(out, goal, avoid);
        if (back) return [from, out, ...back.points.slice(1)];
      }
    return null;
  }
  return planner.route(from, goal, avoid)?.points ?? null;
}

describe.skipIf(!HAS)('maze — salas reais do SUB (G2)', () => {
  it('estrutura: caminho, início no caminho, saída/portal; portais apontam para salas e chegadas que existem', () => {
    const { rooms, battles } = load();
    const byCh = byChapter(rooms);
    const report: string[] = [];
    expect(rooms.length).toBeGreaterThanOrEqual(20); // 12 da rede do ep1 + 8 sorteadas do ep2 (medido)
    for (const [ch, list] of byCh) {
      const positions = new Set(list.map((r) => r.pos));
      for (const room of list) {
        const where = `${ch} ${room.pos}`;
        const safe = safeOf(room, true);
        expect(safe.length, where).toBeGreaterThan(0);
        const spawns = spawnsOf(room);
        expect(spawns.has(1) || spawns.size > 0, where).toBe(true);
        for (const [n, p] of spawns) expect(onPath(p, safe), `${where} $${n} no caminho`).toBe(true);
        expect(portalsOf(room).length + exitsOf(room).length, `${where} saída/portal`).toBeGreaterThan(0);
        for (const p of portalsOf(room)) {
          expect(positions.has(p.room), `${where} portal ${p.name} → sala inexistente`).toBe(true);
          const target = list.find((r) => r.pos === p.room) as Room;
          expect(spawnsOf(target).has(p.spawn), `${where} portal ${p.name}: a sala ${p.room} não tem $${p.spawn}`).toBe(
            true,
          );
        }
        const inEnc = [...spawns].filter(([, p]) => encountersOf(room).some((e) => contains(e.box, p)));
        if (inEnc.length) report.push(`${where}: início dentro de encontro ${inEnc.map(([n]) => `$${n}`).join(',')}`);
      }
      if (encountersOfChapter(list)) expect(battles.get(ch)?.length ?? 0, `${ch}: batalhas de encontro`).toBe(3);
    }
    expect(report).toEqual([]);
  }, 60_000); // lê o projeto inteiro (lento numa máquina carregada)

  it('contrato com o perfil (G8): as salas importadas estão ligadas como o módulo espera (ou ainda sem a estrutura)', () => {
    const { rooms, chapters } = load();
    const project = readLocalProject('subteste');
    const decl = project.modules?.find((m) => m.entry === 'builtin:maze');
    const moduleId = decl?.id ?? 'maze';
    const cfg = decl?.config?.['battles'];
    const battles = Array.isArray(cfg) ? cfg.filter((b): b is string => typeof b === 'string') : undefined;
    const structured = rooms.filter((r) => r.slide.module?.module === moduleId).length;
    const issues: string[] = [];
    for (const [ch, list] of byChapter(rooms)) {
      const audit = list.map((r) => ({
        id: r.slide.id,
        pos: r.pos,
        names: flat(r.specs).map((s) => s.name),
        module: r.slide.module,
        challenge: r.slide.challenge,
        rotatedSafe: rotatedSafeIds(r.slide),
      }));
      // com a estrutura: também as variáveis declaradas, as entradas da rede e as setas das sorteadas
      const full = structured ? { variables: project.variables, chapter: ch, slides: chapters.get(ch) ?? [] } : {};
      issues.push(...auditMazeRooms(audit, { moduleId, ...(battles ? { battles } : {}), ...full }));
    }
    if (!structured) {
      // antes da reimportação da G8: o labirinto ainda é o desafio pulável (nenhuma sala com Slide.module)
      console.info(
        `[maze-real] contrato: estrutura da G8 ainda não importada (0 de ${rooms.length} salas com Slide.module)`,
      );
      expect(issues.every((i) => i.includes('sem Slide.module'))).toBe(true);
      return;
    }
    console.info(
      `[maze-real] contrato: ${structured} de ${rooms.length} salas com Slide.module, ${issues.length} problemas`,
    );
    expect(issues).toEqual([]);
  }, 60_000);

  it('ajuda de toque (espessura mínima): só caixas finas engordam e NENHUM pedaço separado do caminho se junta', () => {
    const { rooms } = load();
    const t = MAZE_DEFAULTS.touchMinPathPt;
    // pedaços = caixas ligadas por sobreposição/encosto (a união é conexa por aí, bordas inclusivas)
    const parts = (boxes: readonly Rect[]): number[] => {
      const p = boxes.map((_, i) => i);
      const find = (i: number): number => (p[i] === i ? i : (p[i] = find(p[i] as number)));
      const touch = (a: Rect, b: Rect): boolean =>
        a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) if (touch(boxes[i] as Rect, boxes[j] as Rect)) p[find(i)] = find(j);
      return boxes.map((_, i) => find(i));
    };
    let thin = 0;
    for (const room of rooms) {
      const base = safeOf(room, true);
      const fat = base.map((b) => thicken(b, t));
      thin += fat.filter((b, i) => b !== base[i]).length;
      const a = parts(base);
      const b = parts(fat);
      // mesma partição: duas caixas no mesmo pedaço engordadas ⇔ no mesmo pedaço exatas
      for (let i = 0; i < base.length; i++)
        for (let j = i + 1; j < base.length; j++)
          expect(b[i] === b[j], `${room.chapter} ${room.pos}: caixas ${i} e ${j}`).toBe(a[i] === a[j]);
    }
    console.info(
      `[maze-real] espessura mínima no toque ${t} pt: ${thin} caixas engordam (todas as salas), 0 pedaços juntados`,
    );
    expect(thin).toBeGreaterThan(0);
  }, 60_000);

  it('bot no FALSO: de cada chegada até cada portal/saída alcançável, arrastando pelo caminho (toque)', () => {
    const { rooms, battles } = load();
    let routes = 0;
    let unreachable: string[] = [];
    /** Portais/saídas que NENHUMA chegada da sala alcança (esperado: nenhum — senão o alvo seria enfeite). */
    const orphanGoals: string[] = [];
    for (const room of rooms) {
      const params = paramsFor(room, rooms, battles);
      const reached = new Set<string>();
      const allEnc = encountersOf(room).map((e) => e.id);
      const finalOpen = named(room, (n) => n === '!final').length > 0;
      const safe = safeOf(room, finalOpen);
      const planner = plannerOf(safe);
      const arrivals = [...spawnsOf(room).keys()];
      const goals = [
        ...portalsOf(room).map((p) => ({
          label: p.name,
          outcome: outcomeName('portal', p.name),
          box: p.box,
          self: p.room === params['room'],
        })),
        ...exitsOf(room).map((e) => ({ label: e.name, outcome: 'win', box: e.box, self: false })),
      ];
      for (const n of arrivals) {
        const start = spawnsOf(room).get(n) as Pt;
        for (const goal of goals) {
          const pts = routeTo(planner, start, goal.box, [], safe);
          if (!pts) {
            unreachable.push(`${room.chapter} ${room.pos} $${n} → ${goal.label}`);
            continue;
          }
          const vars: Record<string, JsonValue> = {
            maze_spawn: n,
            maze_keys: finalOpen ? ['a', 'b', 'c', 'd', 'e'] : [],
            maze_used: allEnc,
            maze_return: [],
          };
          const host = startFakeModule(MODULE.module, {
            slide: room.slide,
            // só o caminho aqui (encontros desligados); encontros têm testes próprios abaixo
            params: params['variant'] === 'random' ? { ...params, spawn: n, encounterChance: 0 } : params,
            vars,
            seed: `${room.pos}-${n}-${goal.label}`,
          });
          host.frame();
          expect(near(hotOf(host), start), `${room.pos} $${n}`).toBe(true);
          dragRoute(host, pts, true);
          const where = `${room.chapter} ${room.pos} $${n} → ${goal.label}`;
          if (goal.self) {
            // portal da própria sala: teleporte para o $M, sem resultado
            expect(host.outcome, where).toBeNull();
            expect(near(hotOf(host), spawnsOf(room).get(parsePortal(goal.label)!.spawn)), where).toBe(true);
          } else expect(host.outcome, where).toBe(goal.outcome);
          expect(host.errors, where).toEqual([]);
          reached.add(`${goal.label}@${goal.box.x},${goal.box.y}`);
          routes++;
        }
      }
      for (const goal of goals)
        if (!reached.has(`${goal.label}@${goal.box.x},${goal.box.y}`))
          orphanGoals.push(`${room.chapter} ${room.pos} → ${goal.label}`);
    }
    // pedaços de sala só alcançáveis por teleporte (ex. o 823: o lado da chave só pelo portal da própria
    // sala) aparecem aqui como "inalcançáveis daquela chegada" — esperado; o percurso da rede abaixo prova
    // que TUDO o que importa é alcançável. Registro medido:
    unreachable = unreachable.sort();
    console.info(
      `[maze-real] rotas do bot: ${routes} ok; inalcançáveis de alguma chegada: ${unreachable.length} — ${unreachable.join('; ')}; alvos que NENHUMA chegada alcança: ${orphanGoals.length}`,
    );
    expect(routes).toBeGreaterThanOrEqual(60);
    // mas cada portal/saída de cada sala é alcançável de PELO MENOS uma chegada (sem sair do caminho)
    expect(orphanGoals).toEqual([]);
  }, 120_000);

  it('rede do ep1 de ponta a ponta no FALSO: todas as salas, todas as chaves, encontros com volta ao ponto, até a saída', () => {
    const { rooms, battles } = load();
    const byCh = byChapter(rooms);
    const [ch, list] = [...byCh].find(([, l]) => isNetwork(l)) as [string, Room[]];
    const roomAt = (pos: number): Room => list.find((r) => r.pos === pos) as Room;
    const keyTotal = list.reduce((n, r) => n + keysOf(r).length, 0);
    // alcance depende só de (sala, chegada, caminho final aberto, alvo) — não das chaves já pegas: memória
    const reachMemo = new Map<string, boolean>();
    const canReach = (room: Room, spawn: number, open: boolean, label: string, box: Rect): boolean => {
      const k = `${room.pos}/${spawn}/${open}/${label}`;
      let r = reachMemo.get(k);
      if (r === undefined) {
        const safe = safeOf(room, open);
        r = !!routeTo(plannerOf(safe), spawnsOf(room).get(spawn) as Pt, box, [], safe);
        reachMemo.set(k, r);
      }
      return r;
    };
    // 1) plano: BFS sobre (sala, chegada, chaves pegas) com rotas do planejador (sem conteúdo fixo)
    type State = { pos: number; spawn: number; keys: string[] };
    const keyOfState = (s: State): string => `${s.pos}/${s.spawn}/${[...s.keys].sort().join(',')}`;
    const startRoom = Math.min(...list.map((r) => r.pos));
    const first: State = { pos: startRoom, spawn: 1, keys: [] };
    const prev = new Map<
      string,
      { from: string; step: { pos: number; spawn: number; keys: string[]; via: string } } | null
    >();
    prev.set(keyOfState(first), null);
    const queue: State[] = [first];
    let goal: State | null = null;
    while (queue.length && !goal) {
      const s = queue.shift() as State;
      const room = roomAt(s.pos);
      const open = s.keys.length >= keyTotal;
      // pega as chaves alcançáveis desta chegada
      const keys = [...s.keys];
      for (const k of keysOf(room))
        if (!keys.includes(k.id) && canReach(room, s.spawn, open, `%${k.id}`, k.box)) keys.push(k.id);
      const openNow = keys.length >= keyTotal;
      if (openNow && exitsOf(room).some((e) => canReach(room, s.spawn, true, e.name, e.box))) {
        goal = { ...s, keys };
        prev.set(`GOAL`, { from: keyOfState(s), step: { pos: s.pos, spawn: s.spawn, keys, via: 'win' } });
        break;
      }
      for (const p of portalsOf(room)) {
        if (!canReach(room, s.spawn, openNow, p.name, p.box)) continue;
        const next: State = { pos: p.room, spawn: p.spawn, keys };
        const k = keyOfState(next);
        if (prev.has(k)) continue;
        prev.set(k, { from: keyOfState(s), step: { ...next, via: p.name } });
        queue.push(next);
      }
    }
    expect(goal, 'a saída é alcançável com todas as chaves').not.toBeNull();
    const plan: { pos: number; via: string }[] = [];
    for (let k: string | undefined = 'GOAL'; k;) {
      const e = prev.get(k);
      if (!e) break;
      const fromState = e.from.split('/');
      plan.unshift({ pos: Number(fromState[0]), via: e.step.via });
      k = e.from;
    }
    // 2) execução no FALSO, sala a sala, como o jogo: resultado → próxima sala; encontro → "batalha
    //    vencida" → a sala recomeça (o `return` do perfil) com as variáveis de volta
    let vars: Record<string, JsonValue> = { maze_spawn: 1, maze_keys: [], maze_used: [], maze_return: [] };
    const visited = new Set<number>();
    let encounters = 0;
    let returnsChecked = 0;
    let frames = 0;
    for (const step of plan) {
      const room = roomAt(step.pos);
      visited.add(room.pos);
      const params = paramsFor(room, rooms, battles);
      let done = false;
      for (let attempt = 0; attempt < 12 && !done; attempt++) {
        const host = startFakeModule(MODULE.module, {
          slide: room.slide,
          params,
          vars,
          seed: `rede-${room.pos}-${attempt}`,
        });
        host.frame();
        const wasReturn = Array.isArray(vars['maze_return']) && (vars['maze_return'] as JsonValue[]).length === 3;
        if (wasReturn) {
          const r = vars['maze_return'] as [string, number, number];
          expect(near(hotOf(host), { x: r[1], y: r[2] }), `${room.pos}: volta da batalha no mesmo ponto`).toBe(true);
          returnsChecked++;
        }
        const armed = encountersOf(room)
          .filter((e) => !(host.vars['maze_used'] as string[]).includes(e.id))
          .map((e) => e.box);
        // chaves desta sala ainda no chão (só as alcançáveis daqui)
        for (const k of keysOf(room)) {
          if ((host.vars['maze_keys'] as string[]).includes(k.id) || host.ended) continue;
          const safe = liveSafe(host, ignoredOf(room));
          const pts = routeTo(plannerOf(safe), hotOf(host), k.box, armed, safe);
          if (pts) dragRoute(host, pts, true);
        }
        if (!host.ended) {
          const target =
            step.via === 'win'
              ? (exitsOf(room)[0] as { box: Rect })
              : (portalsOf(room).find((p) => p.name === step.via) as { box: Rect });
          const safe = liveSafe(host, ignoredOf(room));
          const pts = routeTo(plannerOf(safe), hotOf(host), target.box, armed, safe);
          expect(pts, `${room.pos} → ${step.via}`).not.toBeNull();
          dragRoute(host, pts as Pt[], true);
        }
        frames += Math.round(host.time * 60);
        expect(host.errors).toEqual([]);
        vars = { ...host.vars };
        const out = host.outcome;
        if (out?.startsWith('encounter-')) {
          encounters++;
          expect(battles.get(ch)).toContain(out.slice('encounter-'.length));
          continue; // batalha vencida (o cartão/módulo da batalha é da G1) → `return` → a sala de novo
        }
        if (step.via === 'win') expect(out).toBe('win');
        else {
          const parsed = parsePortal(step.via)!;
          if (parsed.room === params['room']) {
            // teleporte na própria sala: sem resultado; segue na mesma sala a partir do novo início
            expect(out).toBeNull();
          } else expect(out).toBe(outcomeName('portal', step.via));
          expect(vars['maze_spawn']).toBe(parsed.spawn);
        }
        done = true;
      }
      expect(done, `sala ${room.pos} concluída`).toBe(true);
    }
    console.info(
      `[maze-real] rede ${ch}: ${plan.length} trechos, ${visited.size} salas, ${(vars['maze_keys'] as string[]).length} chaves, ${encounters} encontros (${returnsChecked} voltas conferidas), ${frames} quadros`,
    );
    expect(visited.size).toBe(list.length);
    expect((vars['maze_keys'] as string[]).length).toBe(keyTotal);
    expect(encounters).toBeGreaterThanOrEqual(1);
    expect(returnsChecked).toBe(encounters);
  }, 180_000);

  it('ep2 (salas sorteadas): do início à porta com e sem encontro; frequência em 200 visitas (±5 p.p.)', () => {
    const { rooms, battles } = load();
    const byCh = byChapter(rooms);
    const [, list] = [...byCh].find(([, l]) => !isNetwork(l)) as [string, Room[]];
    expect(list.length).toBe(8);
    for (const room of list) {
      const params = paramsFor(room, rooms, battles);
      expect(params['variant']).toBe('random');
      const safe = safeOf(room, false);
      const planner = plannerOf(safe);
      const exit = exitsOf(room).find((e) => e.name === 'Porta') as { box: Rect };
      for (const withEnc of [false, true]) {
        let vars: Record<string, JsonValue> = { maze_spawn: 7, maze_keys: [], maze_used: [], maze_return: [] };
        let out: string | null = null;
        for (let attempt = 0; attempt < 3 && out !== 'win'; attempt++) {
          const host = startFakeModule(MODULE.module, {
            slide: room.slide,
            params: { ...params, encounterChance: withEnc ? 1 : 0 },
            vars,
            seed: `ep2-${room.pos}-${attempt}`,
          });
          host.frame();
          if (attempt === 0) expect(near(hotOf(host), spawnsOf(room).get(1))).toBe(true); // sempre o $1
          const pts = routeTo(planner, hotOf(host), exit.box, [], safe);
          expect(pts, `${room.pos} → Porta`).not.toBeNull();
          dragRoute(host, pts as Pt[], true);
          expect(host.errors).toEqual([]);
          out = host.outcome;
          vars = { ...host.vars };
          if (!withEnc) expect(out, `${room.pos} sem encontro`).toBe('win');
        }
        expect(out, `${room.pos} ${withEnc ? 'com' : 'sem'} encontro`).toBe('win');
      }
    }
    // frequência: a sala cujo encontro é inevitável (o único caminho passa por ele), 200 visitas novas
    const forced = list.find((room) => {
      const safe = safeOf(room, false);
      const enc = encountersOf(room).map((e) => e.box);
      const exit = exitsOf(room).find((e) => e.name === 'Porta') as { box: Rect };
      const r = plannerOf(safe).route(spawnsOf(room).get(1) as Pt, exit.box, enc);
      return r?.crossedAvoid === true;
    }) as Room;
    expect(forced).toBeDefined();
    // visitas NOVAS com a semente de cada visita tirada de UM fluxo (como o RNG do jogo, que segue de sala
    // em sala); 2 000 visitas: as 200 primeiras são a medida pedida no PLANO (±5 p.p.), as 2 000 (±3 p.p.,
    // ~2,7 σ) seguram a regra sem depender da sorte de uma amostra pequena
    const rate = (prefs: JsonObject, n: number): number[] => {
      const params = paramsFor(forced, rooms, battles);
      const safe = safeOf(forced, false);
      const exit = exitsOf(forced).find((e) => e.name === 'Porta') as { box: Rect };
      const pts = plannerOf(safe).route(spawnsOf(forced).get(1) as Pt, exit.box)?.points as Pt[];
      const master = seededRand(`maze-ep2-${JSON.stringify(prefs)}`);
      const hits: number[] = [];
      for (let i = 0; i < n; i++) {
        const host = startFakeModule(MODULE.module, {
          slide: forced.slide,
          params,
          config: prefs,
          vars: { maze_used: [], maze_return: [] },
          seed: master.int(0, 2 ** 31 - 1),
        });
        host.frame();
        dragRoute(host, pts, true, 12);
        hits.push(host.outcome?.startsWith('encounter-') ? 1 : 0);
      }
      return hits;
    };
    const share = (h: readonly number[]): number => h.reduce((x, y) => x + y, 0) / h.length;
    const normal = rate({}, 2000);
    const reduced = rate({ encounters: 'reduced' }, 2000);
    const n200 = share(normal.slice(0, 200));
    const r200 = share(reduced.slice(0, 200));
    console.info(
      `[maze-real] ep2 sala ${forced.pos}: encontros — normal ${n200} (200) / ${share(normal)} (2000); menos encontros ${r200} (200) / ${share(reduced)} (2000)`,
    );
    expect(Math.abs(n200 - 0.5)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(r200 - 0.2)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(share(normal) - 0.5)).toBeLessThanOrEqual(0.03);
    expect(Math.abs(share(reduced) - 0.2)).toBeLessThanOrEqual(0.03);
  }, 240_000);
  it('`!` GIRADO (827): ignorado, nenhuma rota se perde pela escada e os encontros voltam a ser inevitáveis como no VBA', () => {
    const { rooms, battles } = load();
    const tilted = rooms.filter((r) => rotatedSafeIds(r.slide).length > 0);
    expect(tilted.length, 'salas com `!` girado (medido: 1, o 827 do ep1)').toBeGreaterThanOrEqual(1);
    const report: string[] = [];
    let forced = 0;
    for (const room of tilted) {
      const where = `${room.chapter} ${room.pos}`;
      const ignore = new Set(rotatedSafeIds(room.slide));
      expect([...ignoredOf(room)].sort(), `${where}: o perfil ignora os girados`).toEqual([...ignore].sort());
      const aabb = safeOf(room, true, new Set());
      const stairs = safeOf(room, true, ignore);
      const tilts = named(room, (x) => x.startsWith('!'))
        .filter((o) => ignore.has(o.id as string))
        .map(boxOf);
      const encs = encountersOf(room).map((e) => e.box);
      // malha FINA (1 pt, folga 0) para "não existe rota sem passar pelo encontro" não depender da grade
      const fine = createPlanner(stairs, { cell: 1, clearances: [0] });
      const fineOpen = createPlanner(aabb, { cell: 1, clearances: [0] });
      const goals = [
        ...portalsOf(room).filter((p) => p.room !== room.pos),
        ...exitsOf(room).map((e) => ({ ...e, room: 0, spawn: 0 })),
      ];
      for (const [n, from] of spawnsOf(room)) {
        if (!onPath(from, stairs)) report.push(`${where} $${n}: início fora da escada`);
        for (const g of goals) {
          const viaBox = plannerOf(aabb).route(from, g.box);
          const viaStairs = plannerOf(stairs).route(from, g.box);
          // nenhuma rota se perde (o bot do jogo usa a grade padrão)
          if (viaBox && !viaStairs) report.push(`${where} $${n} → ${g.name}: rota perdida sem o girado`);
          if (!encs.length || !viaStairs) continue;
          const open = fineOpen.route(from, g.box, encs);
          const closed = fine.route(from, g.box, encs);
          if (open?.crossedAvoid === false && closed?.crossedAvoid === true) {
            forced++;
            // no FALSO (módulo + params da sala, que ignoram o girado): a rota que contornava os encontros
            // pela caixa envolvente agora sai do caminho → volta ao início, sem resultado
            const params = paramsFor(room, rooms, battles);
            const host = startFakeModule(MODULE.module, {
              slide: room.slide,
              params,
              vars: { maze_spawn: n, maze_keys: [], maze_used: [], maze_return: [] },
              seed: `tilt-${room.pos}-${n}`,
            });
            host.frame();
            const cheat = open.points;
            const offStairs = walkRoute(cheat, 2).filter(
              (p) => !onPath(p, stairs) && tilts.some((t) => contains(t, p)),
            ).length;
            dragRoute(host, cheat, true);
            report.push(
              `${where} $${n} → ${g.name}: encontro inevitável pela escada; a rota pela caixa (${offStairs} pontos só na caixa do girado) → ${host.outcome ?? 'sem resultado'}, ponto ${JSON.stringify(hotOf(host))}`,
            );
            const reached = g.room ? outcomeName('portal', g.name) : 'win';
            expect(offStairs, `${where}: a rota da caixa sai da escada`).toBeGreaterThan(0);
            expect(host.outcome, `${where} $${n} → ${g.name}`).not.toBe(reached);
            expect(near(hotOf(host), from), `${where} $${n}: voltou ao início`).toBe(true);
            expect(host.errors).toEqual([]);
            // e SEM o ignore (o projeto antes da G2/W5): a mesma rota passava direto pelo portal
            const loose = startFakeModule(MODULE.module, {
              slide: room.slide,
              params: { ...params, ignore: [] },
              vars: { maze_spawn: n, maze_keys: [], maze_used: [], maze_return: [] },
              seed: `tilt-${room.pos}-${n}`,
            });
            loose.frame();
            dragRoute(loose, cheat, true);
            expect(loose.outcome, `${where} sem ignore`).toBe(reached);
          }
        }
      }
    }
    console.info(
      `[maze-real] \`!\` girado: ${tilted.length} sala(s); ${forced} par(es) com encontro inevitável — ${report.join('; ')}`,
    );
    expect(report.filter((r) => r.includes('rota perdida') || r.includes('início fora'))).toEqual([]);
    expect(forced, 'ao menos um trecho com encontro inevitável (o VBA: os dois do 827)').toBeGreaterThanOrEqual(1);
  }, 120_000);

  it('"menos encontros" só reduz o ALEATÓRIO: na rede do ep1 (encontro fixo) o inevitável dispara 200/200 com a opção', () => {
    const { rooms, battles } = load();
    const [, list] = [...byChapter(rooms)].find(([, l]) => isNetwork(l)) as [string, Room[]];
    // 1ª sala/chegada/alvo cujo caminho PASSA por um encontro (não há desvio)
    let found: { room: Room; from: Pt; pts: Pt[] } | null = null;
    for (const room of list) {
      const safe = safeOf(room, false);
      const encs = encountersOf(room).map((e) => e.box);
      if (!encs.length) continue;
      for (const [, from] of spawnsOf(room)) {
        for (const g of [...portalsOf(room), ...exitsOf(room)]) {
          const r = plannerOf(safe).route(from, g.box, encs);
          if (r?.crossedAvoid && !contains(g.box, from)) {
            found = { room, from, pts: r.points };
            break;
          }
        }
        if (found) break;
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    const { room, pts } = found as { room: Room; from: Pt; pts: Pt[] };
    const params = paramsFor(room, rooms, battles);
    expect(params['encounterChance']).toBe(1);
    const fired: Record<string, number> = {};
    for (const prefs of [{}, { encounters: 'reduced' }] as JsonObject[]) {
      let n = 0;
      for (let i = 0; i < 200; i++) {
        const host = startFakeModule(MODULE.module, {
          slide: room.slide,
          params,
          config: prefs,
          vars: { maze_spawn: 1, maze_keys: [], maze_used: [], maze_return: [] },
          seed: `fixo-${i}`,
        });
        host.frame();
        dragRoute(host, pts, true, 8);
        if (host.outcome?.startsWith('encounter-')) n++;
      }
      fired[JSON.stringify(prefs)] = n;
    }
    console.info(`[maze-real] encontro fixo da rede (sala ${room.pos}): ${JSON.stringify(fired)} de 200`);
    expect(Object.values(fired)).toEqual([200, 200]);
  }, 120_000);
});

/** Salas por capítulo (na ordem). */
function byChapter(rooms: readonly Room[]): Map<string, Room[]> {
  const m = new Map<string, Room[]>();
  for (const r of rooms) m.set(r.chapter, [...(m.get(r.chapter) ?? []), r]);
  return m;
}

function encountersOfChapter(list: readonly Room[]): boolean {
  return list.some((r) => encountersOf(r).length > 0);
}
