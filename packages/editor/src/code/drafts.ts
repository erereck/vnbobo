/**
 * Os RASCUNHOS do Editor de Scripts (dono: L10): o texto digitado numa aba que ainda não entrou no documento (o
 * documento só muda no Salvar/F5/`flushPending` — um comando `script.write` por arquivo, não um por tecla).
 *
 * Moram FORA da janela, por store: fechar a janela, escondê-la (Alt+F11 com a prévia aberta) ou desmontá-la não perde
 * o texto. Entram no documento em todo `flushPending` do editor (o ouvinte é da sobreposição, que vive enquanto o
 * editor vive — e o da janela, enquanto ela está aberta), ao FECHAR/esconder a janela, no Salvar e no F5 — e então o
 * documento fica "sujo" (Alterações não salvas, o aviso de sair da página, a pergunta ao trocar de projeto).
 *
 * O vigia de edições de FORA (`live.ts`) consulta os rascunhos: um rascunho diferente do disco é alteração não salva
 * (o Salvar pergunta qual versão vale). Rascunho de outro projeto (a época do store mudou) é descartado. Puro (sem DOM).
 */
import { writeScript } from '../doc/commands/project-files.ts';
import { MAX_SCRIPT_BYTES, scriptText } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';

export type ScriptDrafts = Readonly<Record<string, string>>;

const EMPTY: ScriptDrafts = Object.freeze({});
const encoder = new TextEncoder();

interface Entry {
  /** A época do store em que os rascunhos nasceram (outro projeto aberto = não valem). */
  readonly epoch: number;
  readonly drafts: ScriptDrafts;
}

const byStore = new WeakMap<EditorStore, Entry>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of [...listeners]) fn();
}

function entryOf(store: EditorStore): Entry | null {
  const e = byStore.get(store);
  if (!e) return null;
  if (e.epoch !== store.getState().epoch) {
    byStore.delete(store);
    return null;
  }
  return e;
}

/** Os rascunhos de agora (a MESMA referência enquanto nada muda — serve ao `useSyncExternalStore`). */
export function scriptDrafts(store: EditorStore): ScriptDrafts {
  return entryOf(store)?.drafts ?? EMPTY;
}

/** O rascunho de um arquivo (ou `undefined`). */
export function scriptDraft(store: EditorStore, path: string): string | undefined {
  return scriptDrafts(store)[path];
}

/** O rascunho é DIFERENTE do texto do documento (alteração que ainda não entrou)? */
export function hasScriptDraft(store: EditorStore, path: string): boolean {
  const d = scriptDraft(store, path);
  return d !== undefined && d !== store.getState().doc?.files[path];
}

export function subscribeScriptDrafts(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function put(store: EditorStore, drafts: ScriptDrafts): void {
  if (!Object.keys(drafts).length) byStore.delete(store);
  else byStore.set(store, { epoch: store.getState().epoch, drafts });
  emit();
}

/** Digitar numa aba: o rascunho do arquivo. */
export function setScriptDraft(store: EditorStore, path: string, text: string): void {
  const cur = scriptDrafts(store);
  if (cur[path] === text) return;
  put(store, { ...cur, [path]: text });
}

/** Esquece o rascunho de um arquivo (o texto do documento/disco vale). */
export function dropScriptDraft(store: EditorStore, path: string): void {
  const cur = scriptDrafts(store);
  if (!(path in cur)) return;
  const next: Record<string, string> = { ...cur };
  delete next[path];
  put(store, next);
}

/**
 * Os rascunhos entram no documento (um `script.write` por arquivo diferente). Devolve os arquivos que mudaram. Um
 * rascunho RECUSADO pelo comando (maior que 1 MB — o aviso já saiu) fica, para o texto não sumir.
 */
export function commitScriptDrafts(store: EditorStore): string[] {
  const cur = scriptDrafts(store);
  const paths = Object.keys(cur);
  if (!paths.length) return [];
  const written: string[] = [];
  const kept: Record<string, string> = {};
  for (const path of paths) {
    const text = cur[path]!;
    const st = store.getState();
    if (!st.doc) break;
    if (st.doc.files[path] === text) continue;
    if (st.dispatch(writeScript, { path, text })) written.push(path);
    else if (encoder.encode(scriptText(text)).length > MAX_SCRIPT_BYTES) kept[path] = text;
  }
  // a época pode ter mudado no meio (nada a guardar então)
  if (scriptDrafts(store) === cur || scriptDrafts(store) === EMPTY) put(store, kept);
  return written;
}
