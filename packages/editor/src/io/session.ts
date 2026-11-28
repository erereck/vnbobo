/**
 * SESSÃO de persistência de um store (uma por janela do editor): o que o E02 precisa lembrar do
 * projeto aberto além do documento — a fonte ATIVA, o hash de cada arquivo como está no disco
 * (concorrência otimista), o `editor.json` e o `patches/editor.json`, a trava entre abas, o diário,
 * os bytes de assets ainda não gravados e a fila única de gravação.
 *
 * Fica FORA do store (que é do E01 e puro): chaveada pelo próprio store (`WeakMap`), começa em cada
 * `openProjectInto` (`beginSession`) e termina ao fechar/trocar de projeto (`endSession`).
 *
 * Também mora aqui o GANCHO `beforeSwitch` (docs/EDITOR.md §4.7 item 4; PLANO_F4 E02): abrir outro
 * projeto ou fechar com alteração não gravada pergunta "Salvar alterações?" — a pergunta é do E02
 * (registrada pela janela de diálogo), e quem abre (`openProjectInto`, o Fechar) espera a resposta.
 */
import type { PatchFile } from '@vnbobo/format';
import type { EditorStore } from '../doc/store.ts';
import type { EditorMeta } from './migration.ts';
import type { ProjectSource } from './source.ts';

export interface SwitchQuestion {
  /** Título do projeto aberto. */
  title: string;
  /** O que vai acontecer ("abrir outro projeto", "fechar"). */
  reason: string;
}

/**
 * Quem pergunta "Salvar alterações?" (a janela de diálogo): faz a pergunta E a gravação (com as
 * perguntas dela) e devolve `true` para seguir com a troca (gravou, ou "Não salvar") ou `false`
 * (cancelou, ou a gravação falhou). Sem guarda registrada (testes): segue sem perguntar.
 */
export type SwitchGuard = (q: SwitchQuestion) => Promise<boolean>;

export interface ProjectSession {
  readonly store: EditorStore;
  /** Fonte do projeto aberto (a que a gravação usa). */
  source: ProjectSource | null;
  /** Época do store quando este projeto abriu (gravações de outra época são ignoradas). */
  epoch: number;
  /** SHA-256 de cada arquivo como está no disco (lido ou gravado por nós); ausente = não existe/desconhecido. */
  readonly hashes: Map<string, string>;
  /** `editor.json` lido (ou gravado); `null` = projeto ainda nunca gravado pelo editor. */
  meta: EditorMeta | null;
  /** `patches/editor.json` lido/gravado. */
  patches: PatchFile | null;
  /**
   * ID do projeto NESTA pasta (o do `project.json` lido; o Salvar como troca pelo da cópia). O Salvar
   * confere: desfazer além do "Salvar como" devolveria ao documento o ID do original — e a gravação
   * seguinte o escreveria na cópia (os saves do jogador são por ID).
   */
  projectId: string | null;
  /** Aberto em SOMENTE LEITURA (outra aba edita o mesmo projeto, ou a fonte não grava). */
  readOnly: boolean;
  /** Motivo do somente leitura (pt-BR). */
  readOnlyReason: string | null;
  /** Gravação em andamento (fila única). */
  saving: Promise<unknown> | null;
  /**
   * O disco já foi conferido e não há gravação interrompida DESTA sessão (a abertura recuperou; nenhuma
   * gravação falhou depois): o Salvar não precisa reler o manifesto antes de gravar (uma ida e volta a
   * menos). Falha no meio de uma gravação volta a `false` — a próxima começa concluindo/desfazendo.
   */
  manifestChecked: boolean;
  /** Limpeza registrada pelas partes da sessão (trava, diário, assinaturas). */
  readonly cleanups: (() => void)[];
  /** Dados de cada parte (diário, pendentes…) — `ext[<parte>]`, sem acoplar os módulos. */
  readonly ext: Map<string, unknown>;
}

const sessions = new WeakMap<EditorStore, ProjectSession>();
const guards = new WeakMap<EditorStore, SwitchGuard>();

function emptySession(store: EditorStore): ProjectSession {
  return {
    store,
    source: null,
    epoch: -1,
    hashes: new Map(),
    meta: null,
    patches: null,
    projectId: null,
    readOnly: false,
    readOnlyReason: null,
    saving: null,
    manifestChecked: false,
    cleanups: [],
    ext: new Map(),
  };
}

/** A sessão do store (cria vazia na 1ª chamada). */
export function sessionOf(store: EditorStore): ProjectSession {
  let s = sessions.get(store);
  if (!s) {
    s = emptySession(store);
    sessions.set(store, s);
  }
  return s;
}

/** Termina a sessão atual (libera trava, para o diário) e começa outra para `source`. */
export function beginSession(store: EditorStore, source: ProjectSource, epoch: number): ProjectSession {
  endSession(store);
  const s = emptySession(store);
  s.source = source;
  s.epoch = epoch;
  s.readOnly = !source.fs;
  s.readOnlyReason = source.fs ? null : (source.readOnlyReason ?? 'Este projeto é somente leitura.');
  sessions.set(store, s);
  for (const l of listeners) l(store, s);
  return s;
}

/** Fecha a sessão (trava, diário, assinaturas). Idempotente. */
export function endSession(store: EditorStore): void {
  const s = sessions.get(store);
  if (!s) return;
  sessions.delete(store);
  for (const c of s.cleanups.splice(0).reverse()) {
    try {
      c();
    } catch {
      // limpeza nunca derruba a troca de projeto
    }
  }
}

type SessionListener = (store: EditorStore, session: ProjectSession) => void;
const listeners = new Set<SessionListener>();

/** Avisa quando uma sessão nova começa (o diário e a trava se ligam aqui). Devolve o "desligar". */
export function onSessionStart(fn: SessionListener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Registra quem pergunta "Salvar alterações?" (a janela de diálogo). Devolve o "desregistrar". */
export function registerSwitchGuard(store: EditorStore, guard: SwitchGuard): () => void {
  guards.set(store, guard);
  return () => {
    if (guards.get(store) === guard) guards.delete(store);
  };
}

/**
 * Antes de trocar de projeto ou fechar: descarrega o pendente e, havendo alteração não gravada
 * (em sessão que grava), pergunta pela guarda registrada. Devolve `false` se a troca deve ser
 * CANCELADA.
 */
export async function confirmSwitch(store: EditorStore, reason: string): Promise<boolean> {
  const st = store.getState();
  st.flushPending();
  if (!st.doc || !st.isDirty()) return true;
  const guard = guards.get(store);
  if (!guard) return true;
  return guard({ title: st.doc.project.title, reason });
}

const preconfirmed = new WeakSet<EditorStore>();

/** A pergunta já foi feita (o App vai chamar `openProjectInto` em seguida): não perguntar outra vez. */
export function skipNextConfirm(store: EditorStore): void {
  preconfirmed.add(store);
}

/** Consome a marca de `skipNextConfirm` (a abertura chama). */
export function consumeSkipConfirm(store: EditorStore): boolean {
  return preconfirmed.delete(store);
}
