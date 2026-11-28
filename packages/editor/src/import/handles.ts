/**
 * Os ORIGINAIS de um projeto importado, lembrados NESTE navegador para "Reimportar do PowerPoint" (F7, I2 — PLANO_F7
 * I2, F7_DESENHO §11): o handle da pasta do jogo (ou os handles dos arquivos) num IndexedDB só da importação
 * (`novelo-import` — não mexe no banco do editor), pela chave do projeto (`uid` do `editor.json`; antes de existir,
 * `dev:local/<id>`). Ao reimportar: `queryPermission({ mode: 'read' })` e, se preciso, `requestPermission` com o clique
 * da pessoa — 1 permissão por sessão. NUNCA `readwrite`: os originais são SOMENTE LEITURA (CLAUDE.md #1).
 *
 * O IndexedDB é POR ORIGEM: se o lançador cair noutra porta (5177 ocupada → até 10 tentativas), os handles somem e o
 * editor pede de novo, conferindo nome + tamanho com `project.import.sources` (`plan.ts`, `matchReimport`).
 *
 * Dono: I2 (F7).
 */
import { Dexie, type Table } from 'dexie';

export interface OriginalsRecord {
  /** `uid` do projeto (ou `dev:local/<id>`). */
  key: string;
  projectId: string;
  kind: 'folder' | 'files';
  /** Pasta do jogo (FileSystemDirectoryHandle, clonável). */
  folder?: unknown;
  /** Arquivos (FileSystemFileHandle[]). */
  files?: unknown[];
  /** Pasta `Data/` dentro da pasta do jogo (relativa), se a importação usou. */
  dataDir?: string;
  savedAt: number;
}

export interface OriginalsStore {
  get(key: string): Promise<OriginalsRecord | null>;
  put(rec: OriginalsRecord): Promise<void>;
  delete(key: string): Promise<void>;
}

type ImportDb = Dexie & { originals: Table<OriginalsRecord, string> };

let db: ImportDb | null | undefined;

function importDb(): ImportDb | null {
  if (db !== undefined) return db;
  try {
    if (typeof indexedDB === 'undefined') db = null;
    else {
      const d = new Dexie('novelo-import') as ImportDb;
      d.version(1).stores({ originals: 'key, projectId' });
      db = d;
    }
  } catch {
    db = null;
  }
  return db;
}

/** Em memória (testes; navegador sem IndexedDB: vale só enquanto a aba estiver aberta). */
export function memoryOriginalsStore(): OriginalsStore {
  const map = new Map<string, OriginalsRecord>();
  return {
    get: async (k) => map.get(k) ?? null,
    put: async (r) => void map.set(r.key, r),
    delete: async (k) => void map.delete(k),
  };
}

let fallback: OriginalsStore | null = null;

/** O padrão: IndexedDB `novelo-import`, senão memória. Nunca lança (é conveniência). */
export function defaultOriginalsStore(): OriginalsStore {
  const d = importDb();
  if (!d) return (fallback ??= memoryOriginalsStore());
  return {
    async get(key) {
      try {
        return (await d.originals.get(key)) ?? null;
      } catch {
        return null;
      }
    },
    async put(rec) {
      try {
        await d.originals.put(rec);
      } catch {
        // o handle não é clonável (OPFS de outro contexto) ou o banco está bloqueado: a reimportação pede de novo
      }
    },
    async delete(key) {
      try {
        await d.originals.delete(key);
      } catch {
        // ignora
      }
    },
  };
}

/** Chave dos originais de um projeto. */
export const originalsKey = (projectId: string, uid?: string | null): string => uid || `dev:local/${projectId}`;

interface PermissionHandle {
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
}

/**
 * Permissão de LEITURA num handle guardado: `true` se já vale; com `ask`, pede (precisa do clique da pessoa — o
 * Reimportar é o gesto). Conta os pedidos em `asked` (roteiro: 1 por sessão).
 */
export async function ensureRead(handle: unknown, ask: boolean, asked?: { count: number }): Promise<boolean> {
  const h = handle as PermissionHandle;
  if (!h.queryPermission) return true;
  try {
    if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
    if (!ask || !h.requestPermission) return false;
    if (asked) asked.count++;
    return (await h.requestPermission({ mode: 'read' })) === 'granted';
  } catch {
    return false;
  }
}
