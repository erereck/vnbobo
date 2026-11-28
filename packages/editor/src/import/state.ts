/**
 * Estado da janela IMPORTAR DO POWERPOINT e do painel RELATÓRIO DA IMPORTAÇÃO (F7, I2). Fica num store PRÓPRIO por
 * janela do editor (não no `view.ext` do documento: a importação começa na tela inicial, sem projeto, e termina
 * abrindo outro projeto — a "época" do documento muda no meio). Nunca entra na história nem no projeto.
 *
 * Dono: I2 (F7).
 */
import type { ImportReport } from '@vnbobo/format';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EditorStore } from '../doc/store.ts';
import type { HostStats } from './host.ts';
import type { ImportDraft } from './plan.ts';
import type { FinishResponse, ImportRefusal, ProjectImportInfo } from './protocol.ts';

export type ImportPhase =
  /** janela fechada */
  | 'closed'
  /** escolhendo arquivos/pasta, nome, perfil */
  | 'choose'
  /** conferindo o projeto (reimportação), pedindo permissão */
  | 'preparing'
  /** o Worker convertendo e o escritor gravando */
  | 'running'
  /** troca atômica + abrir o projeto */
  | 'finishing'
  | 'failed'
  | 'cancelled';

export type ImportMode = 'new' | 'reimport' | 'copy';

/** Perfil escolhido: o genérico (recomendado), o do projeto (reimportação) ou um arquivo. */
export type ProfileChoice =
  { kind: 'generic' } | { kind: 'project' } | { kind: 'file'; name: string; profile: unknown };

/** Onde gravar: a pasta de projetos do VNbobo (servidor local) ou uma pasta do computador. */
export type TargetChoice = { kind: 'server' } | { kind: 'folder'; name: string; handle: unknown };

export interface ImportProgressView {
  /** Slides convertidos (todos os capítulos), capítulo atual e posição nele. */
  slides: number;
  chapter: string;
  slide: number;
  of: number;
  /** Slides esperados (soma dos capítulos já começados) — para a barra. */
  total: number;
}

export interface ImportOutcome {
  projectId: string;
  mode: ImportMode;
  report: ImportReport;
  /** Tempo total (ms), do clique em Importar ao projeto aberto. */
  ms: number;
  /** Só a conversão (Worker). */
  workerMs: number;
  host: HostStats;
  finish: FinishResponse;
  /** Pedidos de permissão do navegador nesta importação. */
  permissions: number;
}

export interface ImportState {
  phase: ImportPhase;
  mode: ImportMode;
  draft: ImportDraft | null;
  /** Pastas de projeto que já existiam quando o rascunho foi feito (o nome livre sugerido). */
  taken: readonly string[];
  profile: ProfileChoice;
  target: TargetChoice;
  /** Reimportação/cópia: o que o servidor disse do projeto. */
  info: ProjectImportInfo | null;
  /** Reimportação sem os originais lembrados: os nomes que a pessoa precisa escolher de novo. */
  needOriginals: string[] | null;
  /** Arquivos com tamanho diferente do da importação anterior (a pessoa confirma). */
  sizeChanged: string[];
  progress: ImportProgressView | null;
  startedAt: number | null;
  /** Mensagem de erro (pt-BR). */
  message: string | null;
  /** Recusa do destino (já existe, migração concluída…). */
  refusal: ImportRefusal | null;
  /** Último resultado (o painel mostra o relatório dele). */
  outcome: ImportOutcome | null;
  /** Painel Relatório da importação aberto, para o projeto `reportFor`. */
  reportOpen: boolean;
  reportFor: { projectId: string; report: ImportReport } | null;
  /** Pedidos de permissão nesta sessão (reimportação: meta 1). */
  permissions: number;
  /**
   * "Salvar alterações?" do projeto aberto já respondida neste fluxo (Reimportar pergunta ANTES de ler os patches no
   * servidor; o Importar seguinte não pergunta de novo).
   */
  switchConfirmed: boolean;
}

export const INITIAL_IMPORT: ImportState = {
  phase: 'closed',
  mode: 'new',
  draft: null,
  taken: [],
  profile: { kind: 'generic' },
  target: { kind: 'server' },
  info: null,
  needOriginals: null,
  sizeChanged: [],
  progress: null,
  startedAt: null,
  message: null,
  refusal: null,
  outcome: null,
  reportOpen: false,
  reportFor: null,
  permissions: 0,
  switchConfirmed: false,
};

const stores = new WeakMap<EditorStore, StoreApi<ImportState>>();

/** O store da importação desta janela do editor. */
export function importStore(store: EditorStore): StoreApi<ImportState> {
  let s = stores.get(store);
  if (!s) {
    s = createStore<ImportState>(() => ({ ...INITIAL_IMPORT }));
    stores.set(store, s);
  }
  return s;
}

export function patchImport(store: EditorStore, patch: Partial<ImportState>): ImportState {
  const s = importStore(store);
  s.setState(patch);
  return s.getState();
}

export const isBusy = (s: Pick<ImportState, 'phase'>): boolean =>
  s.phase === 'preparing' || s.phase === 'running' || s.phase === 'finishing';
