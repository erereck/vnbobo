/**
 * Banco do editor no navegador (IndexedDB via Dexie — docs/DEPENDENCIAS.md): o DIÁRIO (autosave e
 * recuperação, `journal.ts`), os BYTES dos assets ainda não gravados e os RECENTES (`recents.ts`,
 * com os handles de pasta, que são clonáveis). Nada daqui vai para o projeto nem para o jogador.
 *
 * Sem IndexedDB (janela anônima com armazenamento bloqueado, testes no Node) `editorDb()` devolve
 * `null` e quem usa cai na memória (o diário vale só enquanto a aba estiver aberta).
 */
import { Dexie, type Table } from 'dexie';
import type { AssetId } from '@vnbobo/format';
import type { JournalBlob, JournalEntry, JournalStore, StashStorage } from './journal.ts';
import { createMemoryJournalStore, withStash } from './journal.ts';

export interface RecentRecord {
  /** Chave da LOCALIZAÇÃO (`dev:local/<id>`, `dir:<uid ou nome>`). */
  id: string;
  kind: 'dev' | 'directory';
  title: string;
  label: string;
  openedAt: number;
  /** Projeto do servidor local. */
  dev?: { root: 'local' | 'fixture'; id: string };
  /** Pasta do computador (handle guardado; ao reabrir, `requestPermission`). */
  handle?: FileSystemDirectoryHandle;
}

/**
 * W20: os IDs da ÚLTIMA geração do site deste projeto NESTE navegador (o Publicar sem servidor compara com eles para
 * a versão do conteúdo — `publish/saves.ts`). Chave = `uid` do `editor.json`.
 */
export interface PublishedRecord {
  uid: string;
  /** `ContentIds` (Sets e Map: o IndexedDB guarda por clonagem estruturada). */
  ids: unknown;
  at: number;
}

export type EditorDb = Dexie & {
  journal: Table<JournalEntry, string>;
  blobs: Table<JournalBlob, [string, AssetId]>;
  recents: Table<RecentRecord, string>;
  published: Table<PublishedRecord, string>;
};

let db: EditorDb | null | undefined;

/** O banco (aberto uma vez); `null` sem IndexedDB. */
export function editorDb(): EditorDb | null {
  if (db !== undefined) return db;
  try {
    if (typeof indexedDB === 'undefined') db = null;
    else {
      const d = new Dexie('novelo-editor') as EditorDb;
      d.version(1).stores({
        journal: 'key, updatedAt',
        blobs: '[key+asset], key',
        recents: 'id, openedAt',
      });
      // W20: a versão 2 só ACRESCENTA a tabela `published` (o Publicar sem servidor)
      d.version(2).stores({ published: 'uid' });
      db = d;
    }
  } catch {
    db = null;
  }
  return db;
}

function idbJournal(d: EditorDb): JournalStore {
  return {
    get: async (key) => (await d.journal.get(key)) ?? null,
    put: async (entry) => void (await d.journal.put(entry)),
    delete: (key) => d.journal.delete(key),
    putBlob: async (b) => void (await d.blobs.put(b)),
    blobs: (key) => d.blobs.where('key').equals(key).toArray(),
    deleteBlobs: async (key, assets) => {
      if (assets) await d.blobs.bulkDelete(assets.map((a) => [key, a] as [string, AssetId]));
      else await d.blobs.where('key').equals(key).delete();
    },
    rekey: (from, to) =>
      d.transaction('rw', d.journal, d.blobs, async () => {
        const e = await d.journal.get(from);
        if (e) {
          await d.journal.delete(from);
          await d.journal.put({ ...e, key: to });
        }
        const blobs = await d.blobs.where('key').equals(from).toArray();
        await d.blobs.where('key').equals(from).delete();
        await d.blobs.bulkPut(blobs.map((b) => ({ ...b, key: to })));
      }),
    persist: async () => {
      try {
        return (await navigator.storage?.persist?.()) ?? false;
      } catch {
        return false;
      }
    },
  };
}

let shared: JournalStore | null | undefined;

/** O `localStorage` da página, se existir e deixar ler (armazenamento bloqueado lança). */
function localStash(): StashStorage | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (!ls) return null;
    ls.getItem('novelo.journal:?');
    return ls;
  } catch {
    return null;
  }
}

/**
 * O diário padrão: o IndexedDB quando existe, com a RESERVA SÍNCRONA no `localStorage` para a página
 * que está saindo (`withStash`: recarregar descarta a transação do IndexedDB começada no `pagehide`);
 * `null` sem IndexedDB (um diário só em memória não sobrevive a recarregar a página, que é justamente
 * o caso dele).
 */
export function defaultJournalStore(): JournalStore | null {
  if (shared !== undefined) return shared;
  const d = editorDb();
  const ls = d ? localStash() : null;
  shared = d ? (ls ? withStash(idbJournal(d), ls) : idbJournal(d)) : null;
  return shared;
}

/** Diário em memória (testes e exemplos). */
export { createMemoryJournalStore };
