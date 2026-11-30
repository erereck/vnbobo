/**
 * Perguntas e janelas da PERSISTÊNCIA (E02), como dados: quem precisa perguntar (Salvar, trocar de
 * projeto, Fechar) pede aqui e espera a resposta; a sobreposição `dialogs.overlay.tsx` mostra a de
 * cima (MODAL — `openModal`) e responde. Fora do React: a gravação e a abertura (`src/io`) não
 * conhecem a interface.
 */
import type { EditorStore } from '../../doc/store.ts';
import type { ConflictAnswer, StructuralAnswer } from '../../io/save.ts';
import type { SwitchQuestion } from '../../io/session.ts';

/** Janelas de formulário (agem sozinhas e só fecham). */
export type FormKind = 'new' | 'saveAs' | 'info' | 'titleScreen';

export type DialogRequest =
  | { kind: 'switch'; question: SwitchQuestion; resolve(a: 'save' | 'discard' | 'cancel'): void }
  | { kind: 'conflict'; files: string[]; resolve(a: ConflictAnswer): void }
  | { kind: 'structural'; changes: string[]; resolve(a: StructuralAnswer): void }
  | { kind: 'conclude'; resolve(a: boolean): void }
  | { kind: 'form'; form: FormKind; resolve(a: void): void }
  | { kind: 'choice'; question: ChoiceQuestion; resolve(a: string | null): void };

/**
 * W20: uma pergunta simples com botões (Excluir/Cancelar, Substituir/Criar uma cópia/Cancelar…). A resposta é o `id`
 * do botão; fechar (Esc) = `null`.
 */
export interface ChoiceQuestion {
  readonly title: string;
  readonly text: string;
  /** O 1º é o principal. */
  readonly choices: readonly { readonly id: string; readonly label: string; readonly danger?: boolean }[];
  readonly testid?: string;
}

interface Queue {
  items: DialogRequest[];
  listeners: Set<() => void>;
}

const queues = new WeakMap<EditorStore, Queue>();

function queueOf(store: EditorStore): Queue {
  let q = queues.get(store);
  if (!q) {
    q = { items: [], listeners: new Set() };
    queues.set(store, q);
  }
  return q;
}

function push<T>(store: EditorStore, make: (resolve: (a: T) => void) => DialogRequest): Promise<T> {
  const q = queueOf(store);
  return new Promise<T>((done) => {
    const req = make((a) => {
      q.items = q.items.filter((r) => r !== req);
      for (const l of q.listeners) l();
      done(a);
    });
    q.items = [...q.items, req];
    for (const l of q.listeners) l();
  });
}

/** "Deseja salvar as alterações…?" */
export function askSwitch(store: EditorStore, question: SwitchQuestion): Promise<'save' | 'discard' | 'cancel'> {
  return push(store, (resolve) => ({ kind: 'switch', question, resolve }));
}

/** Arquivos mudados fora do editor. */
export function askConflict(store: EditorStore, files: string[]): Promise<ConflictAnswer> {
  return push(store, (resolve) => ({ kind: 'conflict', files, resolve }));
}

/** Mudança estrutural num projeto em migração. */
export function askStructural(store: EditorStore, changes: string[]): Promise<StructuralAnswer> {
  return push(store, (resolve) => ({ kind: 'structural', changes, resolve }));
}

/** Arquivo › Concluir migração: confirma antes de gravar (não há como desfazer pela interface). */
export function askConclude(store: EditorStore): Promise<boolean> {
  return push(store, (resolve) => ({ kind: 'conclude', resolve }));
}

/** W20: pergunta com botões (`ChoiceQuestion`); `null` = fechou sem escolher. */
export function askChoice(store: EditorStore, question: ChoiceQuestion): Promise<string | null> {
  return push(store, (resolve) => ({ kind: 'choice', question, resolve }));
}

/** Abre uma janela de formulário (Novo projeto, Salvar como, Informações, Tela de Título). */
export function openForm(store: EditorStore, form: FormKind): Promise<void> {
  const open = queueOf(store).items.find((r) => r.kind === 'form' && r.form === form);
  if (open) return Promise.resolve();
  return push(store, (resolve) => ({ kind: 'form', form, resolve }));
}

/** A janela de cima (`null` = nenhuma). */
export function topDialog(store: EditorStore): DialogRequest | null {
  return queueOf(store).items.at(-1) ?? null;
}

export function subscribeDialogs(store: EditorStore, fn: () => void): () => void {
  const q = queueOf(store);
  q.listeners.add(fn);
  return () => void q.listeners.delete(fn);
}
