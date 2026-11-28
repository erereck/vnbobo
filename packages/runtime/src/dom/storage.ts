/**
 * Armazenamento de saves e do PERFIL do jogador no navegador, com prefixo por projeto
 * (`novelo:<projectId>:`), porque todos os jogos em `<usuário>.github.io` dividem a mesma
 * origem. Pede `navigator.storage.persist()`. Exportar/importar arquivo e código de save
 * ficam no player (usam `encodeSaveCode`/`decodeSaveCode(code, projectId)`).
 *
 * Testabilidade (happy-dom não tem IndexedDB): o `SaveStore` é escrito sobre um
 * `KeyValueBackend` injetável — memória nos testes do vitest, IndexedDB real só nos testes
 * com Edge (Playwright).
 *
 * Chaves (T10): `novelo:<projectId>:save:<slot>` e `novelo:<projectId>:profile`. Saves de
 * outro projeto nunca aparecem (prefixo) e um save com `projectId` diferente é recusado na
 * leitura. Saves e perfis são MIGRADOS na leitura (`migrateSave`/`migratePlayerProfile`) e
 * validados; um registro corrompido é ignorado (o jogo nunca trava por causa de um save).
 *
 * F8.06 (onda 2a, F8_DESENHO §5.3): o **índice de saves** — a lista SÍNCRONA em memória dos slots gravados (carregada
 * ao criar o armazenamento e atualizada a cada `list`/`write`/`remove`) — é a base do `hasSave()` das expressões
 * (`GameSaves.hasSave`); e a **miniatura sem captura** (`saveThumbAsset`: a imagem de tela cheia visível do momento,
 * senão o fundo) — a mesma regra que o build usa para gerar as variantes pequenas (`@vnbobo/assets`, `thumb.ts`).
 */
import {
  SAVE_SLOT_RE,
  effectiveOverrideOf,
  emptyPlayerProfile,
  migratePlayerProfile,
  migrateSave,
  validatePlayerProfile,
  validateSave,
  type AssetId,
  type ChapterId,
  type PlayerProfile,
  type SaveData,
  type SaveSlotId,
  type SceneObject,
  type Slide,
  type WorldState,
} from '@vnbobo/format';
import { RUNTIME_CONFIG } from '../core/config.ts';

/** Chave-valor assíncrono mínimo (IndexedDB, memória…). Valores são JSON. */
export interface KeyValueBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Chaves com o prefixo dado. */
  keys(prefix: string): Promise<string[]>;
}

export interface SaveSlotInfo {
  slot: SaveSlotId;
  timestamp: string;
  slideId: string;
  /** Capítulo do save (para "Continuar" por episódio). */
  chapterId?: ChapterId;
  label?: string;
  playtimeMs: number;
  /** F8.06: a miniatura do save (`SaveData.thumb`). Ausente = sem miniatura. */
  thumb?: AssetId;
}

export interface SaveStore {
  list(): Promise<SaveSlotInfo[]>;
  /** Save migrado para a versão atual, ou null. */
  read(slot: SaveSlotId): Promise<SaveData | null>;
  /**
   * O mais recente entre os slots manuais, `quick` e `auto:*` (botão Continuar; `load
   * latest`). Com `chapter`, só os saves daquele capítulo (`startChapter continue`).
   */
  latest(opts?: {
    chapter?: ChapterId;
    /**
     * Depois da F8 (PE40, S0 do plantão): só os saves aceitos (ex.: `isSaveablePlace(project, info)` — o Continuar
     * ignora um save antigo que caiu numa tela de menu). Ausente = todos (como antes).
     */
    accept?: (info: SaveSlotInfo) => boolean;
  }): Promise<SaveData | null>;
  write(save: SaveData): Promise<void>;
  remove(slot: SaveSlotId): Promise<void>;
  /** Perfil do jogador (migrado), ou um vazio (`emptyPlayerProfile`). */
  profile(): Promise<PlayerProfile>;
  saveProfile(profile: PlayerProfile): Promise<void>;
  /**
   * F8.06 (aditivo): há algum save gravado? SÍNCRONO, pelo índice em memória (`false` enquanto o índice não
   * carregou). Ausente (armazenamento de teste feito à mão) = o jogo responde `false`.
   */
  hasSave?(): boolean;
  /** F8.06 (aditivo): o índice em memória (slots gravados, ordenados), ou `null` antes de carregar. */
  indexed?(): readonly SaveSlotInfo[] | null;
  /** F8.06 (aditivo): resolve quando o índice carregou (a 1ª leitura depois de criar). */
  ready?(): Promise<void>;
}

/** Diagnóstico opcional do armazenamento (registro corrompido, save de outro jogo…). */
export type StorageLog = (level: 'warn' | 'error', message: string) => void;

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Lê um save cru: migra, valida e confere o projeto. `null` se não servir. */
function parseSave(raw: unknown, projectId: string, log?: StorageLog): SaveData | null {
  if (raw === undefined || raw === null) return null;
  try {
    const migrated = migrateSave(raw).save;
    const r = validateSave(migrated);
    if (!r.ok) {
      log?.('warn', `save inválido ignorado: ${r.errors[0]?.message ?? '?'}`);
      return null;
    }
    if (r.value.projectId !== projectId) {
      log?.('warn', `save de outro jogo ignorado (${r.value.projectId})`);
      return null;
    }
    return r.value;
  } catch (e) {
    log?.('warn', `save ilegível ignorado: ${errorText(e)}`);
    return null;
  }
}

/** Metadados de um save para a lista de slots (e o índice). */
function slotInfo(s: SaveData): SaveSlotInfo {
  const info: SaveSlotInfo = {
    slot: s.slotId,
    timestamp: s.timestamp,
    slideId: s.slideId,
    playtimeMs: s.playtimeMs,
  };
  if (s.chapterId !== undefined) info.chapterId = s.chapterId;
  if (s.label !== undefined) info.label = s.label;
  if (s.thumb !== undefined) info.thumb = s.thumb;
  return info;
}

const bySlot = (a: SaveSlotInfo, b: SaveSlotInfo): number => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0);

/** `SaveStore` sobre qualquer backend (memória nos testes, IndexedDB no navegador). */
export function createSaveStore(
  projectId: string,
  backend: KeyValueBackend,
  opts: { log?: StorageLog } = {},
): SaveStore {
  const prefix = `${RUNTIME_CONFIG.storagePrefix}:${projectId}:`;
  const savePrefix = `${prefix}save:`;
  const profileKey = `${prefix}profile`;
  const log = opts.log;

  const readAll = async (): Promise<SaveData[]> => {
    const keys = await backend.keys(savePrefix);
    const out: SaveData[] = [];
    for (const k of keys) {
      const slot = k.slice(savePrefix.length);
      if (!SAVE_SLOT_RE.test(slot)) continue;
      const s = parseSave(await backend.get(k), projectId, log);
      if (s) out.push(s);
    }
    return out;
  };

  // F8.06: o índice SÍNCRONO (slot → metadados). `null` até a 1ª leitura terminar; cada gravação/remoção o atualiza
  // (as que chegam antes da 1ª leitura ficam em `pending` e valem por cima dela: a leitura pode ser mais antiga)
  let index: Map<SaveSlotId, SaveSlotInfo> | null = null;
  const pending: [SaveSlotId, SaveSlotInfo | null][] = [];
  const setIndex = (saves: readonly SaveData[]): void => {
    const m = new Map<SaveSlotId, SaveSlotInfo>();
    for (const s of saves) m.set(s.slotId, slotInfo(s));
    if (!index) {
      for (const [slot, info] of pending.splice(0)) {
        if (info) m.set(slot, info);
        else m.delete(slot);
      }
    }
    index = m;
  };
  const touch = (slot: SaveSlotId, info: SaveSlotInfo | null): void => {
    if (!index) {
      pending.push([slot, info]);
      return;
    }
    if (info) index.set(slot, info);
    else index.delete(slot);
  };
  const first = readAll().then(
    (saves) => setIndex(saves),
    (e: unknown) => {
      log?.('warn', `índice de saves não carregou: ${errorText(e)}`);
      setIndex([]);
    },
  );

  return {
    async list() {
      const saves = await readAll();
      setIndex(saves);
      return saves.map(slotInfo).sort(bySlot);
    },
    hasSave() {
      return index !== null && index.size > 0;
    },
    indexed() {
      return index ? [...index.values()].sort(bySlot) : null;
    },
    ready() {
      return first;
    },
    async read(slot) {
      return parseSave(await backend.get(savePrefix + slot), projectId, log);
    },
    async latest(o = {}) {
      let best: SaveData | null = null;
      for (const s of await readAll()) {
        if (o.chapter !== undefined) {
          const ch = s.chapterId ?? (s.slotId.startsWith('auto:') ? s.slotId.slice(5) : undefined);
          if (ch !== o.chapter) continue;
        }
        if (o.accept && !o.accept(slotInfo(s))) continue;
        if (!best || s.timestamp > best.timestamp) best = s;
      }
      return best;
    },
    async write(save) {
      if (save.projectId !== projectId)
        throw new Error(`save de outro jogo (${save.projectId}) não pode ser gravado aqui`);
      if (!SAVE_SLOT_RE.test(save.slotId)) throw new Error(`slot de save inválido: ${save.slotId}`);
      await backend.set(savePrefix + save.slotId, JSON.parse(JSON.stringify(save)) as unknown);
      touch(save.slotId, slotInfo(save));
    },
    async remove(slot) {
      await backend.delete(savePrefix + slot);
      touch(slot, null);
    },
    async profile() {
      const raw = await backend.get(profileKey);
      if (raw === undefined || raw === null) return emptyPlayerProfile(projectId);
      try {
        const r = validatePlayerProfile(migratePlayerProfile(raw).save);
        if (r.ok && r.value.projectId === projectId) return r.value;
        log?.('warn', 'perfil do jogador inválido: começando um novo');
      } catch (e) {
        log?.('warn', `perfil do jogador ilegível: ${errorText(e)}`);
      }
      return emptyPlayerProfile(projectId);
    },
    async saveProfile(profile) {
      await backend.set(profileKey, JSON.parse(JSON.stringify(profile)) as unknown);
    },
  };
}

// ---------------------------------------------------------------------------
// Miniatura sem captura (F8.06, F8_DESENHO §5.3)
// ---------------------------------------------------------------------------

/** Fração mínima da área do palco que uma imagem cobre para ser "tela cheia" (CG) — a mesma regra do build. */
export const THUMB_FULLSCREEN_MIN_AREA = 0.9;

/**
 * A imagem pode ser miniatura de save como TELA CHEIA? Imagem de primeiro nível (não `ui`) que cobre pelo menos
 * `THUMB_FULLSCREEN_MIN_AREA` do palco. A MESMA regra do build, que escolhe as imagens que ganham a variante pequena
 * (`@vnbobo/assets`, `thumb.ts` — teste de paridade em `assets/test/thumb-*.test.ts`).
 */
export function isThumbFullscreen(o: SceneObject, stage: { w: number; h: number }): boolean {
  if (o.kind !== 'image' || o.ui === true) return false;
  return Math.max(0, o.w) * Math.max(0, o.h) >= THUMB_FULLSCREEN_MIN_AREA * stage.w * stage.h;
}

/**
 * A imagem REPRESENTATIVA do momento (`SaveData.thumb`): a imagem de tela cheia VISÍVEL mais de cima (o mundo vale:
 * `show`/`hide` e `setImage` gravados), senão a imagem do fundo do slide (`Slide.background` do slide RESOLVIDO),
 * senão nenhuma. Visível = não escondida pelo mundo e, sem mudança no mundo, `hidden` falso e `visibleWhen` (se houver)
 * verdadeiro por `visibleWhen(o)` — sem avaliador, a imagem com condição só conta se o mundo a mostrou.
 */
export function saveThumbAsset(
  slide: Pick<Slide, 'objects' | 'background'>,
  world: WorldState | undefined,
  stage: { w: number; h: number },
  visibleWhen?: (o: SceneObject) => boolean,
): AssetId | undefined {
  for (let i = slide.objects.length - 1; i >= 0; i--) {
    const o = slide.objects[i] as SceneObject;
    if (o.kind !== 'image' || !isThumbFullscreen(o, stage)) continue;
    const w = world ? effectiveOverrideOf(world, o) : undefined;
    const cond = (): boolean => {
      if (o.visibleWhen === undefined) return true;
      if (!visibleWhen) return false;
      try {
        return visibleWhen(o);
      } catch {
        return false;
      }
    };
    const visible = w?.visible ?? (o.hidden !== true && cond());
    if (!visible) continue;
    return w?.image ?? o.image.asset;
  }
  const bg = slide.background;
  return bg.type === 'image' ? bg.image.asset : undefined;
}

// ---------------------------------------------------------------------------
// Backends
// ---------------------------------------------------------------------------

const STORE = 'kv';

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB: erro desconhecido'));
  });
}

let persistAsked = false;
/** Pede armazenamento persistente (uma vez por página; falha silenciosa). */
function askPersistence(): void {
  if (persistAsked) return;
  persistAsked = true;
  try {
    const storage = (globalThis.navigator as Navigator | undefined)?.storage;
    void storage?.persist?.().catch(() => undefined);
  } catch {
    // navegador sem StorageManager
  }
}

/** Backend IndexedDB (banco `novelo`, chaves `novelo:<projectId>:…`). Testado só no Edge. */
export function createIndexedDbBackend(dbName: string = RUNTIME_CONFIG.storagePrefix): KeyValueBackend {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!idb) throw new Error('IndexedDB indisponível neste navegador');
  askPersistence();
  let dbp: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!dbp) {
      dbp = openWithRetry();
      dbp.catch(() => {
        dbp = null;
      });
    }
    return dbp;
  };
  /**
   * F8 (fechamento, pedido da F8.10): `UnknownError` ao abrir = o banco ainda preso (o navegador anterior fechando);
   * tenta de novo `idbOpenRetries` vezes antes de desistir. Os outros erros desistem na hora.
   */
  const openWithRetry = async (): Promise<IDBDatabase> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await openOnce();
      } catch (e) {
        const unknown = (e as { name?: unknown } | null)?.name === 'UnknownError';
        if (!unknown || attempt >= RUNTIME_CONFIG.idbOpenRetries) throw e;
        await new Promise<void>((r) => setTimeout(r, RUNTIME_CONFIG.idbOpenRetryMs));
      }
    }
  };
  const openOnce = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = idb.open(dbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        // outra aba atualizou a versão: fecha e reabre no próximo uso
        db.onversionchange = () => {
          db.close();
          dbp = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB: não abriu'));
      req.onblocked = () => reject(new Error('IndexedDB: bloqueado por outra aba'));
    });
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    const t = db.transaction(STORE, mode);
    const result = promisify(fn(t.objectStore(STORE)));
    await new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error ?? new Error('IndexedDB: transação falhou'));
      t.onabort = () => reject(t.error ?? new Error('IndexedDB: transação abortada'));
    });
    return result;
  };
  return {
    async get(key) {
      return (await tx('readonly', (s) => s.get(key))) as unknown;
    },
    async set(key, value) {
      await tx('readwrite', (s) => s.put(value, key));
    },
    async delete(key) {
      await tx('readwrite', (s) => s.delete(key));
    },
    async keys(prefix) {
      const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
      const keys = await tx('readonly', (s) => s.getAllKeys(range));
      return keys.map(String);
    },
  };
}

/** Backend em memória (testes, modo still, navegação privada sem IndexedDB). */
export function createMemoryBackend(): KeyValueBackend {
  const map = new Map<string, string>();
  return {
    get(key) {
      const v = map.get(key);
      return Promise.resolve(v === undefined ? undefined : (JSON.parse(v) as unknown));
    },
    set(key, value) {
      map.set(key, JSON.stringify(value));
      return Promise.resolve();
    },
    delete(key) {
      map.delete(key);
      return Promise.resolve();
    },
    keys(prefix) {
      return Promise.resolve([...map.keys()].filter((k) => k.startsWith(prefix)).sort());
    },
  };
}
