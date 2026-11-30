/**
 * RECENTES (Arquivo › Abrir): os últimos projetos abertos NESTE navegador — do servidor local (pelo
 * `<raiz>/<id>`) e pastas do computador (o `FileSystemDirectoryHandle` é guardado no IndexedDB; ao
 * reabrir, `requestPermission` com o clique da pessoa). W20: os projetos deste navegador (OPFS) entram como
 * `nav:<id>` e reabrem pelo ID. Nada vai para o projeto.
 */
import { editorDb, type RecentRecord } from './idb.ts';
import type { ProjectSource } from './source.ts';
import { isSwitchable } from './switchable.ts';
import { devLocation } from './dev-source.ts';

export type { RecentRecord };

export const MAX_RECENTS = 12;

/** Registro de Recentes de uma fonte (`null` = não entra: memória). */
export function recentOf(
  source: ProjectSource,
  title: string,
  uid: string | null,
  now = Date.now(),
): RecentRecord | null {
  const real = isSwitchable(source) ? source.target : source;
  const dev = devLocation(real);
  if (dev) return { id: `dev:${dev.root}/${dev.id}`, kind: 'dev', title, label: real.label, openedAt: now, dev };
  const handle = (real as Partial<{ handle: FileSystemDirectoryHandle }>).handle;
  if (real.kind === 'directory' && handle) {
    return {
      // W20: projeto deste navegador = `nav:<id>` (a chave da fonte; reaberto pelo ID — `uiOpenRecent`)
      id: real.key.startsWith('nav:') ? real.key : `dir:${uid ?? `${handle.name}|${title}`}`,
      kind: 'directory',
      title,
      label: real.label,
      openedAt: now,
      handle,
    };
  }
  return null;
}

export async function addRecent(rec: RecentRecord): Promise<void> {
  const db = editorDb();
  if (!db) return;
  try {
    // mesma pasta com outra chave (antes do 1º Salvar não havia uid): tira a antiga
    if (rec.handle) {
      for (const old of await db.recents.toArray()) {
        if (old.id !== rec.id && old.handle && (await old.handle.isSameEntry(rec.handle).catch(() => false)))
          await db.recents.delete(old.id);
      }
    }
    await db.recents.put(rec);
    const all = await db.recents.orderBy('openedAt').reverse().toArray();
    for (const extra of all.slice(MAX_RECENTS)) await db.recents.delete(extra.id);
  } catch {
    // Recentes são conveniência
  }
}

/**
 * Depois de SALVAR: o título dos Recentes acompanha o do projeto (Jogo › Tela de Título, Informações). Antes a entrada
 * ficava com o nome da abertura — "Minha novelaMinha Novela" nos Recentes e "O Jogo do Zero" nos Projetos locais
 * (verificador da W7). Entrada que não existe com esta chave (pasta antes do 1º Salvar, sem `uid`) entra de novo pelo
 * `addRecent`, que tira a antiga da mesma pasta.
 */
export async function refreshRecent(rec: RecentRecord): Promise<void> {
  const db = editorDb();
  if (!db) return;
  try {
    const old = await db.recents.get(rec.id);
    if (!old) return await addRecent(rec);
    if (old.title !== rec.title || old.label !== rec.label)
      await db.recents.put({ ...old, title: rec.title, label: rec.label });
  } catch {
    // Recentes são conveniência
  }
}

export async function listRecents(): Promise<RecentRecord[]> {
  const db = editorDb();
  if (!db) return [];
  try {
    return await db.recents.orderBy('openedAt').reverse().limit(MAX_RECENTS).toArray();
  } catch {
    return [];
  }
}

export async function removeRecent(id: string): Promise<void> {
  try {
    await editorDb()?.recents.delete(id);
  } catch {
    // ignora
  }
}

/** W20: muda o título de um Recente (projeto deste navegador renomeado fechado). */
export async function retitleRecent(id: string, title: string): Promise<void> {
  try {
    const db = editorDb();
    const old = await db?.recents.get(id);
    if (db && old && old.title !== title) await db.recents.put({ ...old, title, label: `${title} (neste navegador)` });
  } catch {
    // Recentes são conveniência
  }
}
