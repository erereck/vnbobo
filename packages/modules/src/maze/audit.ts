/**
 * AUDITORIA PURA das salas de labirinto contra o contrato do módulo com o perfil (seção G2 do
 * `packages/modules/CONTRACT.md`, bloco "Para a G8"). Dono: G2. Serve ao teste contra o projeto
 * IMPORTADO (assim que a G8 reimportar, ele diz se as salas estão ligadas como o módulo espera), ao
 * contorno local e, depois, a um verificador/editor ("esta sala está bem ligada?").
 *
 * O que confere em cada sala (slide com avatar + pino + caminho + início):
 * - tem `Slide.module` do labirinto, com `params` válidos (`readMazeParams`) e `onWin` (a saída) e `onLose`;
 * - tem o `challenge` de reserva (o cartão do modo história): SEM `outcomes` (senão o cartão mostraria os
 *   nomes `portal-…` como botões) e com o MESMO `onWin` do módulo;
 * - rede (`variant: network`): `params.room` = número da sala; todo portal `N.M` de OUTRA sala tem o resultado
 *   `portal-N_M` com um `goto` para a sala N (que precisa existir e ter o `$M`); portal para a própria sala NÃO
 *   precisa de resultado (teleporte); com chaves `%` no labirinto, `params.keys` = total de chaves;
 * - com encontros `*`: há batalhas (`params.encounters`/`config.battles`) e cada uma tem o resultado
 *   `encounter-<batalha>` com um `call` (a vitória da batalha faz `return` para a sala);
 * - todo `!` GIRADO (`rotatedSafe`, quem chama sabe a rotação pelo formato) está em `params.ignore`.
 *
 * Com `variables` (as declaradas do projeto): as variáveis do estado que atravessa (`config.vars`, e a do
 * destino nas salas sorteadas) estão declaradas com o tipo e o escopo do contrato — `restoreSave` descarta
 * as não declaradas, e no navegador um `vars.set` delas "funciona" em silêncio até o jogador carregar.
 * Com `slides` (o capítulo inteiro, na ordem): na rede, todo slide de FORA que leva a uma sala (avanço para a
 * seguinte ou `goto`) grava o ponto de chegada; nas sorteadas, as setas do mapa gravam o destino e sorteiam
 * só salas (`setVar` + `randomGoto` na mesma lista), nenhuma ação `challenge` do labirinto sobra (rodaria NO
 * MAPA, sem objetos de sala) e a porta de cada sala leva a cada destino gravado. Com encontros, essas
 * ENTRADAS NOVAS também zeram o ponto de volta da batalha (`setVar maze_return = []`; na seta, na mesma lista).
 */
import {
  forEachAction,
  forEachActionIn,
  type Action,
  type Challenge,
  type JsonObject,
  type JsonValue,
  type ModuleRef,
  type Slide,
  type VariableDef,
} from '@vnbobo/format';
import { MAZE_DEFAULTS, type MazeConfig } from './config.ts';
import { readMazeParams } from './room.ts';
import { outcomeName, parsePortal, spawnNumber } from './rules.ts';

export interface AuditRoom {
  /** ID do slide. */
  id: string;
  /** Número da sala na convenção dos portais (a posição no capítulo — a numeração do VBA). */
  pos: number;
  /** Nomes de TODOS os objetos da sala (grupos achatados). */
  names: readonly string[];
  /** `Slide.module` da sala. */
  module?: ModuleRef | undefined;
  /** `Slide.challenge` da sala (o cartão do modo história). */
  challenge?: Challenge | undefined;
  /** IDs dos `!` com rotação que não é múltiplo de 90° (a caixa alinhada aos eixos não é o desenho). */
  rotatedSafe?: readonly string[] | undefined;
}

export interface AuditOptions {
  /** ID do módulo no projeto (`ModuleDecl.id`). Padrão `maze`. */
  moduleId?: string;
  /** Batalhas do `config` do módulo (`config.battles`), quando a sala não diz. */
  battles?: readonly string[];
  names?: MazeConfig['names'];
  /** Nomes das variáveis do estado (`config.vars`). Padrão `MAZE_DEFAULTS.vars`. */
  vars?: MazeConfig['vars'];
  /** Variável do destino da porta nas salas sorteadas (perfil). Padrão `maze_dest`. */
  destVar?: string;
  /** Variáveis declaradas do projeto (`Project.variables`): sem elas, não confere variáveis. */
  variables?: readonly VariableDef[];
  /** ID do capítulo das salas (o escopo `chapter` das listas da rede). */
  chapter?: string;
  /** Slides do capítulo, NA ORDEM (posição = índice + 1): sem eles, não confere entradas nem setas. */
  slides?: readonly Slide[];
}

/** Destinos (`slide`) das ações `do` dadas, inclusive aninhadas (`if`…). */
function targets(list: readonly Action[] | undefined, kind: 'goto' | 'call'): string[] {
  const out: string[] = [];
  forEachActionIn(list, { where: 'module.outcome' }, (a) => {
    if (a.do === kind) out.push(a.slide);
  });
  return out;
}

/** Igualdade estrutural de JSON (ordem das chaves não importa). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => sameJson(x, bb[i]));
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return (
    ka.length === kb.length &&
    ka.every((k) => sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** A expressão é a lista vazia literal (`[]`, o valor que zera o ponto de volta)? */
function emptyListLiteral(src: string): boolean {
  try {
    const v = JSON.parse(src) as JsonValue;
    return Array.isArray(v) && v.length === 0;
  } catch {
    return false;
  }
}

/** Texto literal de uma expressão `"…"` (o valor de um `setVar`); `null` se não for literal de texto. */
function stringLiteral(src: string): string | null {
  try {
    const v = JSON.parse(src) as JsonValue;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** Chave do lugar de uma ação (`object.click#id`, `slide.onEnter`…): `setVar` e `randomGoto` na mesma lista. */
const siteKey = (where: string, objectId: string | undefined): string => `${where}#${objectId ?? ''}`;

/**
 * Problemas das salas de UM labirinto (as salas de um capítulo). Lista vazia = ligado como o módulo
 * espera. Cada problema começa pelo ID do slide (ou da variável).
 */
export function auditMazeRooms(rooms: readonly AuditRoom[], opts: AuditOptions = {}): string[] {
  const id = opts.moduleId ?? 'maze';
  const names = opts.names ?? MAZE_DEFAULTS.names;
  const vars = opts.vars ?? MAZE_DEFAULTS.vars;
  const destVar = opts.destVar ?? 'maze_dest';
  const issues: string[] = [];
  const byPos = new Map(rooms.map((r) => [r.pos, r]));
  const keyTotal = rooms.reduce((n, r) => n + r.names.filter((x) => x === names.key).length, 0);
  let network = false;
  let random = false;
  let encounters = false;
  for (const room of rooms) {
    const say = (m: string): void => {
      issues.push(`${room.id}: ${m}`);
    };
    const ref = room.module;
    if (ref?.module !== id) {
      say(`sem Slide.module "${id}"`);
      continue;
    }
    const params = readMazeParams((ref.params ?? {}) as JsonObject, (m) => say(m));
    if (!ref.onWin?.length) say('sem onWin (a saída)');
    if (!ref.onLose) say('sem onLose (padrão do contrato: [retry])');
    const ch = room.challenge;
    if (!ch) say('sem challenge (o cartão do modo história)');
    else {
      if (ch.outcomes && Object.keys(ch.outcomes).length)
        say(`challenge com outcomes (${Object.keys(ch.outcomes).join(', ')}): o cartão mostraria botões internos`);
      if (!sameJson(ch.onWin, ref.onWin)) say('challenge.onWin diferente do onWin do módulo (pular ≠ sair)');
    }
    for (const r of room.rotatedSafe ?? [])
      if (!params.ignore?.includes(r))
        say(`"${names.safe}" girado ${r} fora de params.ignore (a caixa envolvente abre a sala)`);
    const outcomes = ref.outcomes ?? {};
    const portals = room.names.flatMap((n) => {
      const p = parsePortal(n);
      return p ? [{ name: n, ...p }] : [];
    });
    if (params.variant === 'network') {
      network = true;
      if (params.room !== room.pos) say(`params.room = ${String(params.room)}, esperado ${room.pos}`);
      if (keyTotal > 0 && params.keys !== keyTotal) say(`params.keys = ${String(params.keys)}, esperado ${keyTotal}`);
      for (const p of portals) {
        if (p.room === room.pos) continue; // teleporte na própria sala: sem resultado
        const to = byPos.get(p.room);
        if (!to) {
          say(`portal ${p.name}: a sala ${p.room} não existe`);
          continue;
        }
        if (!to.names.some((n) => spawnNumber(n, names.spawnPrefix) === p.spawn))
          say(`portal ${p.name}: a sala ${p.room} não tem ${names.spawnPrefix}${p.spawn}`);
        const out = outcomeName('portal', p.name);
        const gotos = targets(outcomes[out], 'goto');
        if (!outcomes[out]) say(`falta o resultado "${out}" (goto ${to.id})`);
        else if (!gotos.includes(to.id)) say(`resultado "${out}" não leva à sala ${p.room} (${to.id})`);
      }
    } else {
      random = true;
      if (portals.length) say(`variant random com portais (${portals.map((p) => p.name).join(', ')})`);
    }
    if (room.names.includes(names.encounter)) {
      encounters = true;
      const battles = params.encounters ?? opts.battles ?? [];
      if (!battles.length) say('sala com encontros sem batalhas (params.encounters / config.battles)');
      for (const b of battles) {
        const out = outcomeName('encounter', b);
        if (!outcomes[out]) say(`falta o resultado "${out}" (call da batalha)`);
        else if (!targets(outcomes[out], 'call').length) say(`resultado "${out}" sem call (a volta precisa de return)`);
      }
    }
  }
  if (opts.variables) issues.push(...auditVariables(opts, vars, destVar, { network, random, encounters, keyTotal }));
  if (opts.slides)
    issues.push(...auditChapter(rooms, opts.slides, id, vars.spawn, destVar, encounters ? vars.returnPoint : null));
  return issues;
}

/** Variáveis do estado declaradas com o tipo/escopo do contrato (bloco "Para a G8", item 4). */
function auditVariables(
  opts: AuditOptions,
  vars: MazeConfig['vars'],
  destVar: string,
  use: { network: boolean; random: boolean; encounters: boolean; keyTotal: number },
): string[] {
  const issues: string[] = [];
  const decl = new Map((opts.variables ?? []).map((v) => [v.name, v]));
  const expect = (name: string, type: VariableDef['type'], scope: 'series' | 'chapter' | 'any'): void => {
    const v = decl.get(name);
    if (!v) {
      issues.push(`variável ${name}: não declarada (restoreSave descarta; Carregar perderia o estado)`);
      return;
    }
    if (v.type !== type) issues.push(`variável ${name}: tipo ${v.type}, esperado ${type}`);
    if (type === 'list' && !sameJson(v.initial, []))
      issues.push(`variável ${name}: valor inicial ${JSON.stringify(v.initial)}, esperado []`);
    if (scope === 'series' && v.scope !== 'series') issues.push(`variável ${name}: escopo ${v.scope}, esperado series`);
    if (scope === 'chapter') {
      if (v.scope !== 'chapter')
        issues.push(`variável ${name}: escopo ${v.scope}, esperado chapter (${opts.chapter ?? 'o da rede'})`);
      else if (opts.chapter && v.chapter !== opts.chapter)
        issues.push(`variável ${name}: capítulo ${String(v.chapter)}, esperado ${opts.chapter}`);
    }
  };
  if (use.network) {
    expect(vars.spawn, 'number', 'series');
    if (use.keyTotal > 0) expect(vars.keys, 'list', 'chapter');
  }
  if (use.encounters) {
    expect(vars.used, 'list', use.network ? 'chapter' : 'any');
    expect(vars.returnPoint, 'list', 'series');
  }
  if (use.random) expect(destVar, 'string', 'series');
  return issues;
}

/**
 * Entradas da rede e setas das salas sorteadas, olhando o capítulo inteiro. Com `returnVar` (o labirinto tem
 * encontros), toda ENTRADA NOVA (a da rede e cada seta) também zera o ponto de volta da batalha: um ponto
 * velho (batalha abandonada sem `return`) não vale numa visita nova.
 */
function auditChapter(
  rooms: readonly AuditRoom[],
  slides: readonly Slide[],
  id: string,
  spawnVar: string,
  destVar: string,
  returnVar: string | null,
): string[] {
  const issues: string[] = [];
  const roomIds = new Set(rooms.map((r) => r.id));
  const netIds = new Set(
    rooms.filter((r) => r.module?.module === id && r.module.params?.['variant'] !== 'random').map((r) => r.id),
  );
  const randomRooms = rooms.filter((r) => r.module?.module === id && r.module.params?.['variant'] === 'random');
  const randIds = new Set(randomRooms.map((r) => r.id));
  const dests = new Set<string>();
  let arrows = 0;
  slides.forEach((slide, i) => {
    if (roomIds.has(slide.id)) return;
    let setsSpawn = false;
    const gotoRooms = new Set<string>();
    const destSites = new Map<string, string[]>();
    const clearSites = new Set<string>();
    const drawSites: { key: string; slides: readonly string[] }[] = [];
    forEachAction(slide, (a, site) => {
      const key = siteKey(site.where, site.objectId);
      if (a.do === 'setVar' && a.name === spawnVar) setsSpawn = true;
      if (returnVar && a.do === 'setVar' && a.name === returnVar && a.op === 'set' && emptyListLiteral(a.value))
        clearSites.add(key);
      if (a.do === 'goto' && netIds.has(a.slide)) gotoRooms.add(a.slide);
      if (a.do === 'setVar' && a.name === destVar && a.op === 'set') {
        const d = stringLiteral(a.value);
        destSites.set(key, [...(destSites.get(key) ?? []), d ?? `(não literal: ${a.value})`]);
      }
      if (a.do === 'randomGoto' && a.slides.some((s) => randIds.has(s))) drawSites.push({ key, slides: a.slides });
      if (a.do === 'challenge' && a.module === id)
        issues.push(`${slide.id}: ação challenge "${id}" (roda o labirinto NESTE slide, sem objetos de sala)`);
    });
    // rede: avanço para a sala seguinte ou goto para uma sala, sem gravar o ponto de chegada
    const next = slides[i + 1];
    const advancesIn = !!next && netIds.has(next.id) && (slide.advance.afterMs !== undefined || slide.advance.onClick);
    const into = [...(advancesIn && next ? [next.id] : []), ...gotoRooms].join(', ');
    if (into && !setsSpawn) issues.push(`${slide.id}: leva à sala ${into} sem gravar ${spawnVar} (entrada da rede)`);
    if (into && returnVar && !clearSites.size)
      issues.push(`${slide.id}: leva à sala ${into} sem zerar ${returnVar} (entrada nova: ponto de volta velho)`);
    // sorteadas: cada sorteio grava o destino na MESMA lista e só sorteia salas
    for (const d of drawSites) {
      arrows++;
      const stray = d.slides.filter((s) => !randIds.has(s));
      if (stray.length) issues.push(`${slide.id}: randomGoto sorteia slides que não são salas (${stray.join(', ')})`);
      const set = destSites.get(d.key);
      if (!set?.length) issues.push(`${slide.id}: randomGoto das salas sem setVar ${destVar} na mesma lista`);
      if (returnVar && !clearSites.has(d.key))
        issues.push(`${slide.id}: randomGoto das salas sem setVar ${returnVar} = [] na mesma lista (visita nova)`);
      for (const x of set ?? []) dests.add(x);
    }
  });
  if (randomRooms.length && !arrows)
    issues.push(`nenhuma ação leva às salas sorteadas (setVar ${destVar} + randomGoto)`);
  for (const room of randomRooms) {
    const gotos = targets(room.module?.onWin, 'goto');
    for (const d of dests) if (!gotos.includes(d)) issues.push(`${room.id}: a porta (onWin) não leva ao destino ${d}`);
  }
  return issues;
}
