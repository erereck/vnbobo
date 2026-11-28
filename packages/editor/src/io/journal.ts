/**
 * DIÁRIO (autosave e recuperação — docs/EDITOR.md §8.5, como o AutoRecuperação do Office).
 *
 * - Chave: o `uid` do `editor.json`; antes da 1ª gravação, `source.key + "|" + project.id` (ao
 *   gravar o `editor.json`, o diário migra para o `uid`).
 * - Conteúdo POR SLIDE: os slides mudados desde a última gravação (não seções inteiras de até
 *   5,4 MB), o `project.json` se mudou, o SHA-256 dos arquivos-base de onde vieram e os BYTES dos
 *   assets ainda não gravados (`PendingAssets`, guardados à parte no mesmo banco).
 * - Quando: 3 s ocioso com mudanças, E no máximo a cada 30 s com mudanças (edição contínua não fica
 *   sem diário), E em `visibilitychange: hidden`/`beforeunload`/`pagehide`. Gravar limpa.
 * - SAINDO da página (`beforeunload`/`pagehide`): além do IndexedDB, uma RESERVA SÍNCRONA
 *   (`JournalStore.stash` — o `localStorage` no navegador, `withStash`). Medido no Edge: ao RECARREGAR
 *   ou navegar, o documento é descartado antes de a transação do IndexedDB começada no `pagehide`
 *   terminar (o diário não chegava e "Recuperar…" não aparecia); fechar a aba terminava. A leitura
 *   (`get`) devolve o mais novo dos dois.
 * - Recuperar: ao abrir, um diário cujo hash-base BATE com os arquivos atuais → "Recuperar
 *   alterações não salvas?"; hash diferente (o arquivo mudou fora depois do diário) → mostra e NÃO
 *   aplica sozinho.
 *
 * O banco é o IndexedDB (Dexie) no navegador; os testes usam `createMemoryJournalStore`. Nada do
 * diário vai para o projeto nem para o jogador.
 */
import { castDraft } from 'immer';
import type { AssetId, JsonValue, Project, Slide, SlideId, TableId } from '@vnbobo/format';
import { defineCommand, CommandError } from '../doc/command.ts';
import { changedSince, findSection, isScriptPath, sectionKey, tableFileOf, type EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import type { ProjectSession } from './session.ts';

export interface JournalEntry {
  key: string;
  projectId: string;
  /** Título e origem (para a pergunta "Recuperar…?"). */
  title: string;
  label: string;
  /** Quando o diário foi gravado (ms). */
  updatedAt: number;
  /** Arquivo → SHA-256 do disco na época (só os arquivos de que as mudanças dependem). */
  base: Record<string, string>;
  /** `project.json` atual (se mudou). */
  project?: Project;
  /** Slides mudados ou novos (versão atual). */
  slides: Record<SlideId, Slide>;
  /** Assets pendentes referenciados (os bytes estão em `blobs`). */
  assets: AssetId[];
  /** F6 (L01): tabelas mudadas ou novas (o JSON inteiro), por ID. Ausente = nenhuma. */
  data?: Record<TableId, JsonValue>;
  /** F6 (L01): scripts mudados ou novos (texto), por caminho. Ausente = nenhum. */
  files?: Record<string, string>;
  /** F6 (L01): scripts EXCLUÍDOS desde a gravação (o hash-base deles está em `base`). Ausente = nenhum. */
  removedFiles?: string[];
}

export interface JournalBlob {
  key: string;
  asset: AssetId;
  file: string;
  mime: string;
  blob: Blob;
}

/** Banco do diário (IndexedDB no navegador; memória nos testes). */
export interface JournalStore {
  get(key: string): Promise<JournalEntry | null>;
  put(entry: JournalEntry): Promise<void>;
  delete(key: string): Promise<void>;
  putBlob(blob: JournalBlob): Promise<void>;
  blobs(key: string): Promise<JournalBlob[]>;
  deleteBlobs(key: string, assets?: readonly AssetId[]): Promise<void>;
  /** Muda a chave (o diário de antes da 1ª gravação passa para o `uid`). */
  rekey(from: string, to: string): Promise<void>;
  /** Pede ao navegador para não despejar o banco (`navigator.storage.persist()`). */
  persist?(): Promise<boolean>;
  /**
   * RESERVA SÍNCRONA para a página que está saindo (`beforeunload`/`pagehide`): o diário de agora
   * (`null` = deixou de valer: documento limpo) com o instante `at`. Opcional (o diário em memória
   * não precisa). Ver `withStash`.
   */
  stash?(key: string, entry: JournalEntry | null, at: number): void;
}

/** Onde a reserva síncrona guarda (o `localStorage` no navegador; um mapa nos testes). */
export type StashStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Prefixo das chaves da reserva no `localStorage`. */
export const STASH_PREFIX = 'novelo.journal:';

interface Stashed {
  at: number;
  entry: JournalEntry | null;
}

/**
 * Diário com RESERVA SÍNCRONA (`stash`). O IndexedDB é assíncrono: a transação começada no `pagehide`
 * de uma página que está RECARREGANDO (ou indo para outro endereço) morre com o documento — medido no
 * Edge, o diário não chegava. O `localStorage` grava na hora. Regras:
 *
 * - `get`: o mais NOVO dos dois (a reserva com `at` maior que o `updatedAt` do banco vence; uma reserva
 *   `null` mais nova = o diário deixou de valer);
 * - `put` que termina: a reserva igual ou mais velha sai; `delete`: a reserva sai; `rekey`: ela muda
 *   de chave junto;
 * - erro do `localStorage` (cota, bloqueado) nunca derruba o diário: a reserva só não fica.
 */
export function withStash(inner: JournalStore, storage: StashStorage): JournalStore {
  const read = (key: string): Stashed | null => {
    try {
      const raw = storage.getItem(STASH_PREFIX + key);
      if (!raw) return null;
      const v = JSON.parse(raw) as Partial<Stashed> | null;
      return v && typeof v.at === 'number' ? { at: v.at, entry: v.entry ?? null } : null;
    } catch {
      return null;
    }
  };
  const drop = (key: string): void => {
    try {
      storage.removeItem(STASH_PREFIX + key);
    } catch {
      // sem armazenamento: nada a tirar
    }
  };
  const write = (key: string, s: Stashed): void => {
    try {
      storage.setItem(STASH_PREFIX + key, JSON.stringify(s));
    } catch {
      drop(key); // cota: uma reserva VELHA não pode ficar no lugar da nova
    }
  };
  const store: JournalStore = {
    async get(key) {
      const stored = await inner.get(key);
      const s = read(key);
      if (!s || (stored && stored.updatedAt >= s.at)) return stored;
      return s.entry ? { ...s.entry, key } : null;
    },
    async put(entry) {
      await inner.put(entry);
      const s = read(entry.key);
      if (s && s.at <= entry.updatedAt) drop(entry.key);
    },
    async delete(key) {
      await inner.delete(key);
      drop(key);
    },
    putBlob: (b) => inner.putBlob(b),
    blobs: (key) => inner.blobs(key),
    deleteBlobs: (key, assets) => inner.deleteBlobs(key, assets),
    async rekey(from, to) {
      await inner.rekey(from, to);
      const s = read(from);
      if (!s) return;
      drop(from);
      write(to, { at: s.at, entry: s.entry ? { ...s.entry, key: to } : null });
    },
    stash(key, entry, at) {
      write(key, { at, entry });
    },
  };
  if (inner.persist) store.persist = () => (inner.persist as () => Promise<boolean>)();
  return store;
}

export function createMemoryJournalStore(): JournalStore & {
  entries: Map<string, JournalEntry>;
  blobList: JournalBlob[];
} {
  const entries = new Map<string, JournalEntry>();
  let blobList: JournalBlob[] = [];
  const api = {
    entries,
    get blobList() {
      return blobList;
    },
    async get(key: string) {
      return entries.get(key) ?? null;
    },
    async put(entry: JournalEntry) {
      entries.set(entry.key, structuredClone(entry));
    },
    async delete(key: string) {
      entries.delete(key);
    },
    async putBlob(b: JournalBlob) {
      blobList = [...blobList.filter((x) => !(x.key === b.key && x.asset === b.asset)), b];
    },
    async blobs(key: string) {
      return blobList.filter((b) => b.key === key);
    },
    async deleteBlobs(key: string, assets?: readonly AssetId[]) {
      blobList = blobList.filter((b) => b.key !== key || (assets !== undefined && !assets.includes(b.asset)));
    },
    async rekey(from: string, to: string) {
      const e = entries.get(from);
      if (e) {
        entries.delete(from);
        entries.set(to, { ...e, key: to });
      }
      blobList = blobList.map((b) => (b.key === from ? { ...b, key: to } : b));
    },
  };
  return api as JournalStore & { entries: Map<string, JournalEntry>; blobList: JournalBlob[] };
}

/** Chave do diário/trava do projeto aberto. */
export function journalKeyOf(session: Pick<ProjectSession, 'meta' | 'source'>, projectId: string): string {
  return session.meta?.uid ?? `${session.source?.key ?? 'sem-fonte'}|${projectId}`;
}

/**
 * O diário de agora (`null` = nada a guardar): slides mudados desde `saved`, o projeto se mudou e
 * o hash-base de cada arquivo de que isso depende.
 */
export function journalEntryOf(
  session: Pick<ProjectSession, 'meta' | 'source' | 'hashes'> & Partial<Pick<ProjectSession, 'projectId'>>,
  saved: EditorDoc,
  doc: EditorDoc,
  pendingAssets: readonly AssetId[],
  now: number,
): JournalEntry | null {
  const changes = changedSince(saved, doc);
  // o ID é o da PASTA (desfazer além do Salvar como volta ao do original — a gravação corrige; o
  // diário também: senão "Recuperar" na cópia recusaria o diário como "de outro projeto")
  const pinned = session.projectId;
  const project = pinned && doc.project.id !== pinned ? { ...doc.project, id: pinned } : doc.project;
  const extra = !!(changes.data?.length || changes.files?.length || changes.removedFiles?.length);
  if (!changes.project && !changes.sections.length && !pendingAssets.length && !extra) return null;
  const slides: Record<SlideId, Slide> = {};
  const base: Record<string, string> = {};
  const pj = session.hashes.get('project.json');
  if (pj) base['project.json'] = pj;
  for (const key of changes.sections) {
    const [chapter, section] = key.split('/') as [string, string];
    const sec = findSection(doc.project, chapter, section);
    for (const id of sec?.slides ?? []) {
      const s = doc.slides[id];
      if (s && s !== saved.slides[id]) slides[id] = s;
    }
    const before = findSection(saved.project, chapter, section);
    const h = before ? session.hashes.get(before.file) : undefined;
    if (before && h) base[before.file] = h;
  }
  for (const r of changes.removed) {
    const h = session.hashes.get(r.file);
    if (h) base[r.file] = h;
  }
  // F6 (L01): tabelas e scripts, com o hash-base do arquivo de onde vieram (o de antes de um renomear também)
  let data: Record<TableId, JsonValue> | undefined;
  for (const id of changes.data ?? []) {
    (data ??= {})[id] = doc.data[id] as JsonValue;
    for (const file of [tableFileOf(saved.project, id), tableFileOf(doc.project, id)]) {
      const h = file ? session.hashes.get(file) : undefined;
      if (file && h) base[file] = h;
    }
  }
  let files: Record<string, string> | undefined;
  for (const path of changes.files ?? []) {
    (files ??= {})[path] = doc.files[path] as string;
    const h = session.hashes.get(path);
    if (h) base[path] = h;
  }
  const removedFiles = (changes.removedFiles ?? []).filter(isScriptPath);
  for (const f of changes.removedFiles ?? []) {
    const h = session.hashes.get(f);
    if (h) base[f] = h;
  }
  return {
    key: journalKeyOf(session, project.id),
    projectId: project.id,
    title: project.title,
    label: session.source?.label ?? '',
    updatedAt: now,
    base,
    ...(changes.project ? { project } : {}),
    slides,
    assets: [...pendingAssets],
    ...(data ? { data } : {}),
    ...(files ? { files } : {}),
    ...(removedFiles.length ? { removedFiles } : {}),
  };
}

/** Arquivos cujo hash atual NÃO bate com o do diário (vazio = pode recuperar sozinho). */
export function journalMismatches(entry: JournalEntry, hashes: ReadonlyMap<string, string>): string[] {
  return Object.entries(entry.base)
    .filter(([file, h]) => hashes.get(file) !== h)
    .map(([file]) => file);
}

/**
 * Comando "Recuperar alterações não salvas": põe no documento o projeto e os slides do diário (UMA
 * entrada na história — Ctrl+Z volta ao que está no disco). Seções que passam a ter todos os
 * slides são marcadas carregadas; slides que saíram de todas as seções saem do documento.
 */
export const applyJournal = defineCommand<{
  project?: Project;
  slides: Readonly<Record<SlideId, Slide>>;
  /** F6: tabelas e scripts do diário (e os scripts excluídos — o recuperar lê antes, para a exclusão contar). */
  data?: Readonly<Record<TableId, JsonValue>>;
  files?: Readonly<Record<string, string>>;
  removedFiles?: readonly string[];
}>({
  id: 'file.recover',
  label: 'Recuperar alterações não salvas',
  apply(draft, args) {
    if (args.project) {
      if (args.project.id !== draft.project.id) throw new CommandError('O diário é de outro projeto.');
      draft.project = castDraft(args.project);
    }
    for (const [id, s] of Object.entries(args.slides)) draft.slides[id] = castDraft(s);
    for (const [id, v] of Object.entries(args.data ?? {}))
      if (draft.project.tables.some((t) => t.id === id)) draft.data[id] = castDraft(v);
    for (const [path, text] of Object.entries(args.files ?? {})) if (isScriptPath(path)) draft.files[path] = text;
    for (const path of args.removedFiles ?? []) delete draft.files[path];
    // tabela que saiu do projeto recuperado não fica no documento
    for (const id of Object.keys(draft.data)) if (!draft.project.tables.some((t) => t.id === id)) delete draft.data[id];
    const listed = new Set<SlideId>();
    for (const c of draft.project.chapters) {
      for (const s of c.sections) {
        for (const id of s.slides) listed.add(id);
        const key = sectionKey(c.id, s.id);
        if (!draft.loaded[key] && s.slides.every((id) => draft.slides[id])) draft.loaded[key] = true;
      }
    }
    for (const id of Object.keys(draft.slides)) if (!listed.has(id)) delete draft.slides[id];
  },
});

export interface AutosaveOptions {
  /** Ocioso com mudanças antes de gravar o diário (padrão 3 s). */
  idleMs?: number;
  /** No máximo isto com mudanças sem diário (padrão 30 s). */
  maxMs?: number;
  now?: () => number;
  /** Assets pendentes (IDs) no momento. */
  pending?: () => AssetId[];
  /** Erro ao gravar o diário (a barra avisa uma vez). */
  onError?: (e: unknown) => void;
  /**
   * Textos de arquivo que ainda não entraram no documento (os rascunhos do Editor de Scripts — W17, erick-02): entram
   * no diário como se estivessem no documento, e mudar um deles agenda o diário como uma edição.
   */
  extraFiles?: {
    files(): Readonly<Record<string, string>>;
    subscribe(fn: () => void): () => void;
  };
  /** Janela para `beforeunload`/`pagehide` (padrão `globalThis`); o documento, para `visibilitychange`. */
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null;
}

export interface Autosave {
  /** Grava o diário agora (o que houver). */
  flush(): Promise<void>;
  /** Para (sem gravar). */
  stop(): void;
  /** Quantas gravações do diário (testes/medida). */
  writes(): number;
}

/**
 * Liga o diário de uma sessão: assina o store e grava conforme o topo do arquivo. Somente leitura
 * (2ª aba) não grava diário (a 1ª aba é a dona dele).
 */
export function startAutosave(
  session: ProjectSession,
  store: EditorStore,
  journal: JournalStore,
  opts: AutosaveOptions = {},
): Autosave {
  const idleMs = opts.idleMs ?? 3000;
  const maxMs = opts.maxMs ?? 30_000;
  const now = opts.now ?? (() => Date.now());
  let idle: ReturnType<typeof setTimeout> | null = null;
  let max: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let writes = 0;
  let lastDoc = store.getState().doc;
  let lastSaved = store.getState().savedDoc;
  let chain: Promise<void> = Promise.resolve();
  let warned = false;

  const clear = (): void => {
    if (idle) clearTimeout(idle);
    if (max) clearTimeout(max);
    idle = max = null;
  };

  /** O documento com os rascunhos de fora (o que a pessoa vê no Editor de Scripts). */
  const withExtra = (doc: EditorDoc): EditorDoc => {
    const extra = opts.extraFiles?.files() ?? {};
    let files: Record<string, string> | null = null;
    for (const [path, text] of Object.entries(extra)) {
      if (doc.files[path] === text) continue;
      (files ??= { ...doc.files })[path] = text;
    }
    return files ? { ...doc, files } : doc;
  };

  const write = (): Promise<void> => {
    clear();
    if (stopped || session.readOnly) return chain;
    const st = store.getState();
    if (!st.doc || !st.savedDoc || st.epoch !== session.epoch) return chain;
    const entry = journalEntryOf(session, st.savedDoc, withExtra(st.doc), opts.pending?.() ?? [], now());
    const key = journalKeyOf(session, st.doc.project.id);
    chain = chain
      .then(async () => {
        if (entry) await journal.put(entry);
        else await journal.delete(key);
        writes++;
      })
      .catch((e: unknown) => {
        if (!warned) {
          warned = true;
          opts.onError?.(e);
        }
      });
    return chain;
  };

  const unsubscribe = store.subscribe((s) => {
    if (stopped || (s.doc === lastDoc && s.savedDoc === lastSaved)) return;
    const savedChanged = s.savedDoc !== lastSaved;
    lastDoc = s.doc;
    lastSaved = s.savedDoc;
    if (savedChanged && s.doc === s.savedDoc) {
      // acabou de gravar (ou desfez até o gravado): o diário deixa de valer
      void write();
      return;
    }
    schedule();
  });
  // rascunho digitado (Editor de Scripts) = edição para o diário (3 s parado / no máximo 30 s)
  const unsubscribeExtra = opts.extraFiles?.subscribe(() => {
    if (!stopped) schedule();
  });
  function schedule(): void {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => void write(), idleMs);
    max ??= setTimeout(() => void write(), maxMs);
  }

  const target = opts.target === undefined ? (globalThis as unknown as Window) : opts.target;
  const docEl = opts.doc === undefined ? (globalThis.document ?? null) : opts.doc;
  const onHide = (): void => {
    if (!docEl || docEl.visibilityState === 'hidden') void write();
  };
  // a página está SAINDO (recarregar, outro endereço, fechar): a reserva síncrona primeiro (o
  // IndexedDB pode não terminar — ver o topo), depois o diário de sempre. `beforeunload` também: a
  // página ainda vive enquanto o navegador pergunta "Sair do site?", e o `pagehide` vem tarde demais
  // para o IndexedDB numa recarga.
  let stashedDoc: unknown = null;
  let stashedSaved: unknown = null;
  const onLeave = (): void => {
    if (stopped || session.readOnly) return;
    // o texto digitado e ainda não despachado (Anotações, caixa de texto) entra antes (o App também
    // descarrega no `beforeunload`, mas a ordem dos ouvintes não é garantida)
    store.getState().flushPending();
    const st = store.getState();
    if (!st.doc || !st.savedDoc || st.epoch !== session.epoch) return;
    if (journal.stash && (st.doc !== stashedDoc || st.savedDoc !== stashedSaved)) {
      stashedDoc = st.doc;
      stashedSaved = st.savedDoc;
      const at = now();
      try {
        journal.stash(
          journalKeyOf(session, st.doc.project.id),
          journalEntryOf(session, st.savedDoc, st.doc, opts.pending?.() ?? [], at),
          at,
        );
      } catch {
        // a reserva é rede de segurança da rede de segurança
      }
    }
    void write();
  };
  docEl?.addEventListener('visibilitychange', onHide);
  target?.addEventListener?.('beforeunload', onLeave);
  target?.addEventListener?.('pagehide', onLeave);

  const api: Autosave = {
    flush: write,
    stop() {
      stopped = true;
      clear();
      unsubscribe();
      unsubscribeExtra?.();
      docEl?.removeEventListener('visibilitychange', onHide);
      target?.removeEventListener?.('beforeunload', onLeave);
      target?.removeEventListener?.('pagehide', onLeave);
    },
    writes: () => writes,
  };
  session.cleanups.push(() => api.stop());
  return api;
}
