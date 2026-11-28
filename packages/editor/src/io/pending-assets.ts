/**
 * Bytes de imagem/áudio INSERIDOS e ainda não gravados (docs/EDITOR.md §8.6; o E08 depende disto).
 *
 * A `AssetEntry` entra no documento pelo comando (E01/E08), mas o ARQUIVO `assets/<id>.<ext>` só
 * existe no disco depois do Salvar. Até lá os bytes ficam aqui:
 * - num mapa `AssetId → Blob` em memória, com uma URL `blob:` para o palco/miniaturas — o
 *   `AssetResolver` do editor (`assets.ts`) cai nela antes de pedir ao servidor/pasta (que ainda não
 *   têm o arquivo: antes, 404 e imagem quebrada até gravar);
 * - no banco do DIÁRIO (IndexedDB), já na inserção: recarregar a página sem salvar e "Recuperar"
 *   traz a imagem de volta;
 * - a gravação escreve os pendentes ANTES das seções (commit em duas fases) e os tira daqui no fim.
 *
 * Uso (E08): `pendingAssetsOf(store).put(entry.id, entry.file, blob)` ANTES de despachar o comando
 * que acrescenta a `AssetEntry` (`addAssets`/`setObjectImage` do E01 — o ID é o SHA-256 dos bytes,
 * `assetIdOf` em `hash.ts`): o palco remonta o slide logo depois do despacho e a URL precisa já ser
 * a `blob:`. Se o comando for recusado, `delete([id])`. Bytes de um asset que o documento não usa
 * nunca são gravados (a gravação confere `project.assets`).
 */
import type { AssetId } from '@vnbobo/format';
import type { EditorStore } from '../doc/store.ts';
import type { JournalStore } from './journal.ts';
import { sessionOf, type ProjectSession } from './session.ts';
import type { ProjectSource } from './source.ts';

export interface PendingAsset {
  id: AssetId;
  /** Caminho no projeto (`assets/<id>.<ext>`, o `AssetEntry.file`). */
  file: string;
  mime: string;
  blob: Blob;
}

type UrlApi = Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;

/**
 * As URLs de objeto do ambiente (`null` fora do navegador). Fora da assinatura do construtor: o
 * `in` dentro de um valor padrão de parâmetro não passa pela remoção de tipos do Node 26
 * (ERR_INVALID_TYPESCRIPT_SYNTAX) — e scripts rodados direto pelo Node importam este arquivo.
 */
function defaultUrlApi(): UrlApi | null {
  return typeof URL !== 'undefined' && 'createObjectURL' in URL ? URL : null;
}

export class PendingAssets {
  private readonly items = new Map<AssetId, PendingAsset>();
  /**
   * Bytes de arquivos que uma gravação APAGOU ("Limpar mídia não usada", E01): se um desfazer
   * trouxer o asset de volta, a próxima gravação o regrava daqui (sem isto a imagem ficaria quebrada).
   * Não contam como pendentes (nem no diário) enquanto ninguém usa.
   */
  private readonly buried = new Map<AssetId, PendingAsset>();
  private readonly urls = new Map<AssetId, string>();
  private readonly url: UrlApi | null;
  /** Diário onde os bytes também ficam (para recuperar depois de recarregar). */
  journal: { store: JournalStore; key: () => string } | null = null;
  private listeners = new Set<() => void>();

  constructor(url: UrlApi | null = defaultUrlApi()) {
    this.url = url;
  }

  /** Guarda os bytes de um asset novo (e no diário). */
  put(id: AssetId, file: string, blob: Blob): void {
    this.items.set(id, { id, file, mime: blob.type || 'application/octet-stream', blob });
    const old = this.urls.get(id);
    if (old) this.url?.revokeObjectURL(old);
    this.urls.delete(id);
    const j = this.journal;
    if (j) void j.store.putBlob({ key: j.key(), asset: id, file, mime: blob.type, blob }).catch(() => undefined);
    for (const l of this.listeners) l();
  }

  has(id: AssetId): boolean {
    return this.items.has(id);
  }

  get(id: AssetId): PendingAsset | undefined {
    return this.items.get(id);
  }

  ids(): AssetId[] {
    return [...this.items.keys()];
  }

  list(): PendingAsset[] {
    return [...this.items.values()];
  }

  /** Guarda os bytes de um arquivo que a gravação vai apagar (ver `buried`). */
  bury(id: AssetId, file: string, blob: Blob): void {
    this.buried.set(id, { id, file, mime: blob.type || 'application/octet-stream', blob });
  }

  /** Enterrados que o documento voltou a usar (a gravação regrava). */
  revived(isUsed: (id: AssetId) => boolean): PendingAsset[] {
    return [...this.buried.values()].filter((b) => isUsed(b.id));
  }

  /** O arquivo foi regravado: sai do enterro. */
  unbury(ids: readonly AssetId[]): void {
    for (const id of ids) this.buried.delete(id);
  }

  /** URL `blob:` do asset pendente (criada uma vez); `null` se não é pendente. */
  urlOf(id: AssetId): string | null {
    const item = this.items.get(id) ?? this.buried.get(id);
    if (!item || !this.url) return null;
    let u = this.urls.get(id);
    if (!u) {
      u = this.url.createObjectURL(item.blob);
      this.urls.set(id, u);
    }
    return u;
  }

  /** Tira os gravados (depois do Salvar) — o arquivo agora vem do servidor/pasta. */
  delete(ids: readonly AssetId[]): void {
    for (const id of ids) {
      this.items.delete(id);
      const u = this.urls.get(id);
      if (u) this.url?.revokeObjectURL(u);
      this.urls.delete(id);
    }
    const j = this.journal;
    if (j && ids.length) void j.store.deleteBlobs(j.key(), ids).catch(() => undefined);
    if (ids.length) for (const l of this.listeners) l();
  }

  /** Avisa mudanças (o palco remonta com a URL nova). */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  dispose(): void {
    for (const u of this.urls.values()) this.url?.revokeObjectURL(u);
    this.urls.clear();
    this.items.clear();
    this.buried.clear();
    this.listeners.clear();
  }
}

const EXT = 'pending';

/** Os pendentes do projeto aberto no store. */
export function pendingAssetsOf(store: EditorStore): PendingAssets {
  return pendingOfSession(sessionOf(store));
}

const bySource = new WeakMap<ProjectSource, PendingAssets>();

export function pendingOfSession(session: ProjectSession): PendingAssets {
  let p = session.ext.get(EXT) as PendingAssets | undefined;
  if (!p) {
    p = new PendingAssets();
    session.ext.set(EXT, p);
    const pending = p;
    session.cleanups.push(() => pending.dispose());
    if (session.source) bySource.set(session.source, pending);
  }
  return p;
}

/** Os pendentes ligados a uma FONTE (o `AssetResolver` só conhece a fonte). */
export function pendingAssetsForSource(source: ProjectSource): PendingAssets | null {
  return bySource.get(source) ?? null;
}
