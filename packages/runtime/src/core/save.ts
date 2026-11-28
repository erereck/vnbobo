/**
 * Saves: instantâneo ↔ estado, e "código de save" (texto comprimido para WhatsApp).
 * Armazenamento físico (IndexedDB) fica em `dom/storage.ts`.
 */
import {
  FormatError,
  SAVE_FORMAT_VERSION,
  assertValidSave,
  formatValue,
  migrateSave,
  type CallFrame,
  type ChapterId,
  type CheckpointData,
  type ExprValue,
  type JsonValue,
  type PassageState,
  type Project,
  type ProjectIndex,
  type SaveData,
  type SaveSlotId,
  type SlideId,
  type VariableDef,
  type VariableName,
  type WorldState,
} from '@vnbobo/format';
import { Inflate, deflateSync, strFromU8, strToU8 } from 'fflate';
import { RUNTIME_CONFIG } from './config.ts';
import { createRng } from './rng.ts';
import type { GameState } from './state.ts';

function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

const TRUE_TEXT = new Set(['true', 'verdadeiro', 'sim']);
const FALSE_TEXT = new Set(['', 'false', 'falso', 'não', 'nao']);

/**
 * W17 (codigo-03): o valor salvo no TIPO declarado HOJE — a variável pode ter mudado de tipo entre a versão em que o
 * save foi feito e a de agora (Variáveis › Tipo no editor). Converte o que dá sem perder o sentido (`"30"` → 30,
 * 30 → `"30"`, `"sim"` → verdadeiro, 0 → falso); o resto volta ao `initial`. `null` = já está no tipo (nada muda).
 * Antes o valor velho ficava: toda escrita passa por `coerceToVariable` (`pontos + 10` virava `"3010"` e falhava) e as
 * comparações número × texto lançam — a variável parava de funcionar naquela partida.
 */
function conformToType(def: VariableDef, v: JsonValue): { value: JsonValue; converted: boolean } | null {
  switch (def.type) {
    case 'number':
      if (typeof v === 'number' && Number.isFinite(v)) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        const n = Number(/^[-+]?\d+,\d+$/.test(t) ? t.replace(',', '.') : t);
        if (t !== '' && Number.isFinite(n)) return { value: n, converted: true };
      }
      if (typeof v === 'boolean') return { value: v ? 1 : 0, converted: true };
      break;
    case 'string':
      if (typeof v === 'string') return null;
      if (typeof v === 'number' || typeof v === 'boolean' || Array.isArray(v))
        return { value: formatValue(v as ExprValue), converted: true };
      break;
    case 'boolean':
      if (typeof v === 'boolean') return null;
      if (typeof v === 'number') return { value: v !== 0, converted: true };
      if (typeof v === 'string') {
        const t = v.trim().toLowerCase();
        if (TRUE_TEXT.has(t)) return { value: true, converted: true };
        if (FALSE_TEXT.has(t)) return { value: false, converted: true };
      }
      break;
    case 'list':
      if (Array.isArray(v)) return null;
      break;
  }
  const initial = cloneJson(def.initial);
  return JSON.stringify(initial) === JSON.stringify(v) ? null : { value: initial, converted: false };
}

/** W17 (codigo-07): o histórico sem a MESMA entrada repetida em seguida (o redirecionamento junta vizinhos). */
function withoutRepeats(history: readonly SlideId[]): SlideId[] {
  const out: SlideId[] = [];
  for (const id of history) if (out[out.length - 1] !== id) out.push(id);
  return out;
}

/** Rótulo do slot: título da seção do slide (ex. "Ch 2 - Parte 3"). */
function slotLabel(project: Project, slide: SlideId): string | undefined {
  for (const ch of project.chapters)
    for (const sec of ch.sections) if (sec.slides.includes(slide)) return sec.title || ch.title;
  return undefined;
}

/**
 * Estado → SaveData (versão atual).
 * - `'entry'` (AUTOSAVE): grava `state.entry` — o instantâneo de ENTRADA do slide, antes do
 *   `onEnter` — com `onEnterApplied: false`. Sem `entry` (o `onEnter` foi pulado ao carregar
 *   um save manual), grava o estado atual com `onEnterApplied: true` (nada duplica).
 * - `'current'` (save MANUAL, inclusive de dentro da pausa): grava o estado atual com
 *   `onEnterApplied: true` (carregar não roda o `onEnter` de novo).
 * Grava `contentVersion` do projeto (ausente = 0), `visited`, `returnTo`, RNG e checkpoint.
 * `place` (F6 — `SaveAction.label`, o NOME DO LOCAL já interpolado: "Parque") vence o rótulo padrão do slot
 * (o título da seção do slide); vazio = o padrão.
 */
export function snapshotSave(
  state: GameState,
  project: Project,
  slot: SaveSlotId,
  now: Date,
  kind: 'entry' | 'current',
  place?: string,
): SaveData {
  const fromEntry = kind === 'entry' && state.entry !== undefined;
  const src: Omit<GameState, 'entry'> = fromEntry ? (state.entry as Omit<GameState, 'entry'>) : state;
  const save: SaveData = {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId: project.id,
    contentVersion: project.contentVersion ?? 0,
    slotId: slot,
    timestamp: now.toISOString(),
    slideId: src.slideId,
    chapterId: src.chapterId,
    onEnterApplied: !fromEntry,
    vars: cloneJson(src.vars),
    world: cloneJson(src.world),
    callStack: cloneJson(src.callStack),
    history: [...src.history],
    visited: [...src.visited],
    bgm: src.bgm ? cloneJson(src.bgm) : null,
    playtimeMs: Math.max(0, Math.round(src.playtimeMs)),
    rng: src.rng,
  };
  if (project.version !== undefined) save.gameVersion = project.version;
  if (src.returnTo !== undefined) save.returnTo = src.returnTo;
  if (src.checkpoint) save.checkpoint = cloneJson(src.checkpoint);
  // F8.14: a passagem atual (a do instantâneo de entrada no autosave/"voltar fala"; a de agora no manual)
  if (src.passage) save.passage = cloneJson(src.passage);
  const label = place?.trim() || slotLabel(project, src.slideId);
  if (label) save.label = label;
  return save;
}

export interface RestoredSave {
  state: GameState;
  /** `true` = rodar o `onEnter` do slide (save de ENTRADA); `false` = já aplicado (manual). */
  runOnEnter: boolean;
  /** O que foi corrigido/descartado (log no F2). */
  notes: string[];
  /**
   * W17 (J01): o slide do save não existe mais (apagado sem redirecionamento — Reimportar, edição à mão) e o jogo foi
   * para outro lugar: `history` = o último slide do histórico (do mesmo capítulo) que ainda existe; `chapter` = o
   * início do capítulo (sem nenhum). O jogo avisa o jogador.
   */
  relocated?: { from: SlideId; to: SlideId; via: 'history' | 'chapter' };
}

/** Segue redirecionamentos (cadeias A→B→C), com proteção contra ciclos. */
function follow(map: Readonly<Record<string, string>> | undefined, id: string): string {
  if (!map) return id;
  let cur = id;
  const seen = new Set<string>();
  while (Object.hasOwn(map, cur) && !seen.has(cur)) {
    seen.add(cur);
    cur = map[cur] as string;
  }
  return cur;
}

interface VarsHolder {
  vars: Record<VariableName, JsonValue>;
}

/**
 * SaveData (qualquer versão, já migrada) → estado, aplicando as mudanças de CONTEÚDO do
 * projeto, nesta ordem:
 * 1. `project.redirects` em `slideId`, pilha, histórico, visitados, `returnTo`, checkpoint
 *    e chaves de `world.objects`;
 * 2. `VariableDef.aliases` (valor salvo com nome antigo → nome novo);
 * 3. `project.saveFixups` com `before > save.contentVersion` (ausente = 0), em ordem;
 * 4. variáveis inexistentes no projeto são descartadas; novas recebem o `initial`; W17 (codigo-03): o valor salvo vai
 *    para o TIPO declarado hoje (`"30"` → 30; o que não converte volta ao `initial`), com nota;
 * 5. pilha/histórico/visitados/checkpoint sem os slides que não existem mais; W17 (codigo-07): o histórico sem a mesma
 *    entrada repetida em seguida e os visitados sem duplicatas (o redirecionamento junta vizinhos);
 * 6. slide inexistente → W17 (J01): o último slide do HISTÓRICO (do mesmo capítulo) que ainda existe — perto de onde o
 *    jogador parou —; sem nenhum, o início do capítulo (`chapterId` ou o do `index`); o `onEnter` roda (entrada nova),
 *    com nota e `relocated` (o jogo avisa). Antes: sempre o início do capítulo — num jogo de 1 capítulo, o começo.
 * O `chapterId` do estado é sempre o da LOCALIZAÇÃO do slide (`index`). Não muta `save`.
 * Os passos 1–5 valem também para o checkpoint guardado no save.
 */
export function restoreSave(save: SaveData, project: Project, index: ProjectIndex): RestoredSave {
  const notes: string[] = [];
  const s = cloneJson(save);
  const slideMap = project.redirects?.slides;
  const objectMap = project.redirects?.objects;

  // 1. redirecionamentos
  const rs = (id: SlideId): SlideId => follow(slideMap, id);
  const redirectWorld = (w: WorldState): WorldState => {
    if (!objectMap) return w;
    const out: WorldState = { objects: {}, identities: w.identities };
    for (const [k, v] of Object.entries(w.objects)) {
      const nk = follow(objectMap, k);
      if (nk !== k) notes.push(`mundo: objeto ${k} redirecionado para ${nk}`);
      out.objects[nk] = { ...out.objects[nk], ...v };
    }
    return out;
  };
  // F8.14: a passagem segue os redirecionamentos (chaves de `visits`/`chosen` e o item escolhido)
  const redirectPassage = (p: PassageState): PassageState => {
    const out: PassageState = { section: p.section, visits: {}, chosen: {} };
    for (const [k, v] of Object.entries(p.visits)) {
      const nk = rs(k);
      out.visits[nk] = (out.visits[nk] ?? 0) + v;
    }
    for (const [k, v] of Object.entries(p.chosen)) out.chosen[rs(k)] = follow(objectMap, v);
    return out;
  };
  const redirectFrames = (frames: CallFrame[]): CallFrame[] =>
    frames.map((f) => {
      const frame: CallFrame = { returnTo: rs(f.returnTo), callee: rs(f.callee) };
      if (f.passage) frame.passage = redirectPassage(f.passage);
      return frame;
    });
  const original = s.slideId;
  s.slideId = rs(s.slideId);
  if (s.slideId !== original) notes.push(`slide ${original} redirecionado para ${s.slideId}`);
  s.callStack = redirectFrames(s.callStack);
  s.history = s.history.map(rs);
  if (s.visited) s.visited = s.visited.map(rs);
  if (s.returnTo !== undefined) s.returnTo = rs(s.returnTo);
  s.world = redirectWorld(s.world);
  if (s.passage) s.passage = redirectPassage(s.passage);
  if (s.checkpoint) {
    s.checkpoint.slideId = rs(s.checkpoint.slideId);
    s.checkpoint.callStack = redirectFrames(s.checkpoint.callStack);
    if (s.checkpoint.visited) s.checkpoint.visited = s.checkpoint.visited.map(rs);
    s.checkpoint.world = redirectWorld(s.checkpoint.world);
    if (s.checkpoint.passage) s.checkpoint.passage = redirectPassage(s.checkpoint.passage);
  }

  // 2. aliases (o nome atual vence se os dois existirem)
  const holders: VarsHolder[] = [s, ...(s.checkpoint ? [s.checkpoint] : [])];
  for (const h of holders)
    for (const def of project.variables)
      for (const alias of def.aliases ?? [])
        if (Object.hasOwn(h.vars, alias)) {
          if (!Object.hasOwn(h.vars, def.name)) {
            h.vars[def.name] = h.vars[alias] as JsonValue;
            if (h === s) notes.push(`variável ${alias} lida como ${def.name} (alias)`);
          }
          delete h.vars[alias];
        }

  // 3. correções de conteúdo
  const savedVersion = s.contentVersion ?? 0;
  for (const fx of project.saveFixups ?? []) {
    if (fx.before <= savedVersion) continue;
    for (const h of holders)
      for (const op of fx.ops) {
        if (op.op === 'setVar') h.vars[op.variable] = cloneJson(op.value);
        else {
          const cur = h.vars[op.variable];
          if (Array.isArray(cur)) h.vars[op.variable] = cur.map((x) => (x === op.from ? op.to : x));
          else if (cur === op.from) h.vars[op.variable] = op.to;
        }
      }
    notes.push(`correção de conteúdo aplicada: ${fx.description ?? `antes da versão ${fx.before}`}`);
  }

  // 4. só variáveis declaradas; novas no initial; W17 (codigo-03): no tipo declarado hoje
  for (const h of holders) {
    const vars: Record<VariableName, JsonValue> = {};
    for (const def of project.variables) {
      if (!Object.hasOwn(h.vars, def.name)) {
        vars[def.name] = cloneJson(def.initial);
        continue;
      }
      const saved = h.vars[def.name] as JsonValue;
      const fixed = conformToType(def, saved);
      vars[def.name] = fixed ? fixed.value : saved;
      if (fixed && h === s)
        notes.push(
          fixed.converted
            ? `variável ${def.name} convertida para ${def.type}: ${JSON.stringify(saved)} → ${JSON.stringify(fixed.value)}`
            : `variável ${def.name} não é mais do tipo do save (${JSON.stringify(saved)}): voltou ao valor inicial`,
        );
    }
    if (h === s)
      for (const k of Object.keys(h.vars))
        if (!Object.hasOwn(vars, k)) notes.push(`variável descartada (não existe mais): ${k}`);
    h.vars = vars;
  }

  // 5. filtros de slides inexistentes
  const exists = (id: SlideId): boolean => index.location.has(id);
  const keepFrames = (frames: CallFrame[]): CallFrame[] => frames.filter((f) => exists(f.returnTo));
  const before = s.callStack.length + s.history.length + (s.visited?.length ?? 0);
  s.callStack = keepFrames(s.callStack);
  s.history = s.history.filter(exists);
  const visited = (s.visited ?? []).filter(exists);
  const after = s.callStack.length + s.history.length + visited.length;
  if (after < before) notes.push(`${before - after} referência(s) a slides inexistentes removida(s)`);
  // W17 (codigo-07): s10 → s11 (apagado, redireciona para s13) → s13 virava [s10, s13, s13] e o "Voltar ao último
  // slide visto" (`lastViewed` = o penúltimo) ficava preso no próprio slide
  s.history = withoutRepeats(s.history);
  const visitedOnce = [...new Set(visited)];
  // F8.14: a passagem sem os slides que não existem mais (ou que mudaram de seção: a entrada decide se ela continua)
  const keepPassage = (p: PassageState | undefined): PassageState | undefined => {
    if (!p) return undefined;
    const out: PassageState = { section: p.section, visits: {}, chosen: {} };
    for (const [k, v] of Object.entries(p.visits)) if (exists(k)) out.visits[k] = v;
    for (const [k, v] of Object.entries(p.chosen)) if (exists(k)) out.chosen[k] = v;
    return out;
  };
  const passage = keepPassage(s.passage);
  for (const f of s.callStack) {
    const fp = keepPassage(f.passage);
    if (fp) f.passage = fp;
  }
  if (s.returnTo !== undefined && !exists(s.returnTo)) {
    notes.push(`returnTo ${s.returnTo} não existe mais`);
    delete s.returnTo;
  }
  let checkpoint: CheckpointData | undefined = s.checkpoint;
  if (checkpoint) {
    if (!exists(checkpoint.slideId)) {
      notes.push(`checkpoint em slide inexistente (${checkpoint.slideId}) descartado`);
      checkpoint = undefined;
    } else {
      checkpoint.callStack = keepFrames(checkpoint.callStack);
      const cpp = keepPassage(checkpoint.passage);
      if (cpp) checkpoint.passage = cpp;
      if (checkpoint.visited) checkpoint.visited = [...new Set(checkpoint.visited.filter(exists))];
    }
  }

  // 6. posição
  let slideId = s.slideId;
  let runOnEnter = !(s.onEnterApplied ?? false);
  let relocated: RestoredSave['relocated'];
  if (!exists(slideId)) {
    const ch: ChapterId | undefined =
      s.chapterId !== undefined && project.chapters.some((c) => c.id === s.chapterId)
        ? s.chapterId
        : index.location.get(project.start)?.chapter;
    const chapter = project.chapters.find((c) => c.id === ch) ?? project.chapters[0];
    // W17 (J01): perto de onde parou — o último do histórico (já sem os slides que não existem) no mesmo capítulo
    let back: SlideId | undefined;
    for (let i = s.history.length - 1; i >= 0 && back === undefined; i--) {
      const id = s.history[i] as SlideId;
      if (index.location.get(id)?.chapter === chapter?.id) back = id;
    }
    const fallback = back ?? chapter?.start ?? project.start;
    notes.push(
      back !== undefined
        ? `slide ${slideId} não existe mais: indo ao último slide visto que ainda existe (${fallback})`
        : `slide ${slideId} não existe mais: indo ao início do capítulo (${fallback})`,
    );
    relocated = { from: slideId, to: fallback, via: back !== undefined ? 'history' : 'chapter' };
    slideId = fallback;
    runOnEnter = true;
  }

  const state: GameState = {
    slideId,
    chapterId: index.location.get(slideId)?.chapter ?? s.chapterId ?? project.chapters[0]?.id ?? '',
    vars: s.vars,
    world: s.world,
    callStack: s.callStack,
    history: s.history,
    visited: visitedOnce,
    bgm: s.bgm,
    playtimeMs: s.playtimeMs,
    rng: s.rng ?? createRng(`${s.projectId}|${s.slotId}|${s.timestamp}`).state(),
  };
  if (s.returnTo !== undefined) state.returnTo = s.returnTo;
  if (checkpoint) state.checkpoint = checkpoint;
  // F8.14: save sem `passage` (de antes da F8) = a entrada do carregar começa uma passagem nova (`passage.ts`)
  if (passage) state.passage = passage;
  return relocated ? { state, runOnEnter, notes, relocated } : { state, runOnEnter, notes };
}

// ---------------------------------------------------------------------------
// Código de save (implementado: formato estável que o jogador copia e cola)
// ---------------------------------------------------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64[b0 >> 2] as string;
    out += B64[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)] as string;
    if (b1 !== undefined) out += B64[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)] as string;
    if (b2 !== undefined) out += B64[b2 & 63] as string;
  }
  return out;
}

/** Valor de cada caractere do base64url (−1 = inválido), pelo código do caractere. */
const B64_VALUE = (() => {
  const t = new Int8Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

function fromBase64Url(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '');
  // W18 (MAL-02): direto num Uint8Array do tamanho certo (a lista de números ocupava ~8× o código) e por tabela
  const out = new Uint8Array(Math.floor((clean.length * 6) / 8));
  let n = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    const v = c < 128 ? (B64_VALUE[c] as number) : -1;
    if (v < 0) throw new FormatError(`Código de save com caractere inválido: "${clean[i] ?? ''}"`);
    acc = ((acc << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, n);
}

/** Pedaço do código comprimido inflado de cada vez (bytes): no máximo ~1 MB de saída por passo (deflate ≤ 1032:1). */
const INFLATE_STEP = 1024;

/**
 * W18 (MAL-02): inflate em passos com TETO de saída (`RUNTIME_CONFIG.saveMaxBytes`) — o `inflateSync` inflava tudo antes
 * de olhar o tamanho (um código de 68 KB feito de zeros comprimidos alocava 50 MB; o de 273 KB, 600 MB). Passou do
 * teto: para na hora e lança `FormatError`; fluxo incompleto também.
 */
function inflateCapped(data: Uint8Array, max: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let total = 0;
  let over = false;
  let ended = false;
  const inflater = new Inflate((chunk, final) => {
    total += chunk.length;
    if (total > max) over = true;
    else parts.push(chunk);
    if (final) ended = true;
  });
  for (let i = 0; i < data.length && !over && !ended; i += INFLATE_STEP)
    inflater.push(data.subarray(i, i + INFLATE_STEP), i + INFLATE_STEP >= data.length);
  if (over) throw new FormatError('Código de save grande demais');
  if (!ended) throw new FormatError('Código de save corrompido');
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** SaveData → `NV1.<base64url(deflate(json))>`. */
export function encodeSaveCode(save: SaveData): string {
  return RUNTIME_CONFIG.saveCodePrefix + toBase64Url(deflateSync(strToU8(JSON.stringify(save)), { level: 9 }));
}

/**
 * Código → SaveData validado e migrado para a versão atual. Recusa save de OUTRO jogo
 * (todos os jogos em `<usuário>.github.io` dividem a origem; colar o código errado não pode
 * carregar dados sem sentido). Lança `FormatError`.
 */
export function decodeSaveCode(code: string, expectedProjectId: string): SaveData {
  // W18 (MAL-02): teto do código ANTES de qualquer conta (e do inflado, em `inflateCapped`)
  if (code.length > RUNTIME_CONFIG.saveCodeMaxChars + 4096) throw new FormatError('Código de save grande demais');
  const trimmed = code.trim();
  if (!trimmed.startsWith(RUNTIME_CONFIG.saveCodePrefix)) throw new FormatError('Código de save não reconhecido');
  if (trimmed.length > RUNTIME_CONFIG.saveCodeMaxChars) throw new FormatError('Código de save grande demais');
  let json: unknown;
  try {
    const packed = fromBase64Url(trimmed.slice(RUNTIME_CONFIG.saveCodePrefix.length));
    json = JSON.parse(strFromU8(inflateCapped(packed, RUNTIME_CONFIG.saveMaxBytes)));
  } catch (e) {
    if (e instanceof FormatError) throw e;
    throw new FormatError('Código de save corrompido');
  }
  const save = assertValidSave(migrateSave(json).save);
  if (save.projectId !== expectedProjectId)
    throw new FormatError(`Este código de save é de outro jogo (${save.projectId}), não de ${expectedProjectId}`);
  return save;
}
