/**
 * Mensagens entre o hospedeiro (o editor — I2 — ou a página de medida da I1) e o Worker de importação
 * (`worker.ts`) — F7_DESENHO §11. Só tipos e constantes (puro).
 *
 * Hospedeiro → Worker: `start` (uma vez), `ack` (o escritor gravou o asset `seq`), `cancel`.
 * Worker → hospedeiro: `progress` por slide, `asset` (bytes TRANSFERIDOS; responda `ack` depois de gravar — é a
 * contrapressão: o Worker para quando passa de 64 MiB sem confirmação), `file` (texto do projeto em UTF-8, bytes
 * TRANSFERIDOS: `project.json`, seções, `data/*.json`, `import/report.*`, `import/vba/**`), `log`, e no fim UM de
 * `done`, `error` ou `cancelled`.
 * O hospedeiro grava numa pasta TEMPORÁRIA e só troca pela de verdade no `done` (falha ou cancelamento = descartar).
 * Cancelar: mande `cancel`; o Worker para no próximo slide; sem `cancelled` em `CANCEL_GRACE_MS`, `terminate()`.
 *
 * Dono: I1 (F7). O editor (I2) só hospeda.
 */
import type { ChapterId, ImportReport, Issue, MacroRuleProfile, PatchFile } from '@vnbobo/format';
import type { ImportRunStats } from './pipeline.ts';
import type { DirectoryHandleLike, FileLike } from './sources.ts';

/** Quanto o hospedeiro espera o `cancelled` antes de `terminate()` (PLANO_F7 I1 (d): cancelar ≤ 1 s). */
export const CANCEL_GRACE_MS = 1000;

/** Uma fonte (capítulo) do `start`: o `File` escolhido (lido por fatias, só leitura). */
export interface WorkerSource {
  chapter: ChapterId;
  title?: string;
  /** Nome do arquivo (sem caminho). */
  name: string;
  file: FileLike;
}

/** A pasta de dados do `start`: os arquivos já listados OU um handle só leitura (o Worker percorre). */
export type WorkerDataDir =
  { name: string; files: { path: string; file: FileLike }[] } | { name?: string; handle: DirectoryHandleLike };

export interface WorkerStart {
  type: 'start';
  options: {
    projectId: string;
    title: string;
    /** Perfil como DADO (já validado pelo hospedeiro): o Worker não embute perfis. */
    profile: MacroRuleProfile;
    patches?: PatchFile[];
    keepDrafts?: boolean;
    only?: Partial<Record<ChapterId, number[]>>;
    /** Data fixa do relatório (testes); padrão: agora. */
    nowIso?: string;
    /** Teto de bytes em trânsito (padrão 64 MiB). */
    retainLimit?: number;
  };
  sources: WorkerSource[];
  data?: WorkerDataDir;
  /** Mandar os arquivos de texto do projeto (`file`) antes do `done` (padrão true). */
  files?: boolean;
  /**
   * W16 (pedido 10 da I2): o que o DESTINO já tem (`<id>.<ext>` → bytes; a I2 recebe do `begin`). O Worker NÃO manda
   * esses assets (nem relê da pasta de dados): numa reimportação do SUB eram ~470 MB indo à página só para voltar no
   * `ack`. Contados em `done.stats.media.have`. Entradas que não são `número ≥ 0` são ignoradas.
   */
  have?: Readonly<Record<string, number>>;
}

export type HostToWorker = WorkerStart | { type: 'ack'; seq: number } | { type: 'cancel' };

export type WorkerToHost =
  | { type: 'progress'; chapter: ChapterId; slide: number; of: number }
  | { type: 'log'; message: string }
  | { type: 'asset'; seq: number; id: string; ext: string; bytes: Uint8Array }
  /**
   * Um texto do projeto em UTF-8, com os bytes TRANSFERIDOS (W15, pedido 10 da I2 à I1): a seção de até 5 MB não é
   * copiada nem recodificada na thread principal (antes, `text`: a rajada das seções no fim da conversão dava 1 quadro
   * longo de 101–181 ms na 2ª/3ª reimportação do SUB com o projeto aberto).
   */
  | { type: 'file'; path: string; bytes: Uint8Array }
  | { type: 'done'; report: ImportReport; stats: ImportRunStats; files: number; ms: number }
  | { type: 'error'; name: string; message: string; issues?: Issue[] }
  | { type: 'cancelled'; ms: number };
