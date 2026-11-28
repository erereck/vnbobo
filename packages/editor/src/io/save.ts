/**
 * SALVAR (docs/EDITOR.md §8.3; PLANO_F4 E02). Uma fila ÚNICA por sessão; cada gravação:
 *
 * 1. `saveSnapshot()` (descarrega o pendente — §4.7) → `changedSince(gravado, instantâneo)`;
 * 2. cada arquivo por `serializeDocument` (bytes canônicos); arquivo com bytes IGUAIS aos do disco
 *    (comparação por VALOR, pelo SHA-256 lido/gravado) não é regravado — desfazer/refazer recria
 *    objetos com o mesmo conteúdo;
 * 3. projeto "em migração": as edições de propriedade viram `patches/editor.json`; mudança estrutural
 *    pergunta "Concluir migração?"; a 1ª gravação cria o `editor.json` (o `uid` nasce aqui);
 * 4. VALIDA antes (`validateProject` + `validateSectionFile` + `checkProjectIntegrity` com
 *    `danglingSeverity: 'warning'`): só erro ESTRUTURAL bloqueia — link para slide inexistente é aviso;
 * 5. concorrência otimista: o hash de cada arquivo a regravar (e do `project.json`) é conferido de
 *    novo; mudou fora → pergunta (Sobrescrever / Recarregar / Salvar como / Cancelar);
 * 6. commit em DUAS FASES (`commit.ts`): assets pendentes, seções, patches, `editor.json` e por último o
 *    `project.json`; depois apaga as seções que saíram;
 * 7. `markSaved(instantâneo)` — o que foi editado DURANTE a gravação continua sujo; os assets
 *    pendentes gravados saem do `PendingAssets`; o diário é limpo (ou migra para o `uid`).
 */
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  newUlid as formatUlid,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type AssetId,
  type SectionFile,
} from '@vnbobo/format';
import { CommandError, defineCommand } from '../doc/command.ts';
import { removedAssetFiles } from '../doc/commands/assets.ts';
import { f6FieldNames, f6FieldsOfProject, f6FieldsOfSlide } from '../doc/f6.ts';
import {
  changedSince,
  isFullyLoaded,
  sectionFileOf,
  sectionFiles,
  tableFileOf,
  type DocChanges,
  type EditorDoc,
} from '../doc/model.ts';
import type { EditorState, EditorStore, SaveSnapshot } from '../doc/store.ts';
import { commitFiles, recoverPendingSave, type CommitFile } from './commit.ts';
import { friendlyIoError } from './errors.ts';
import { bytesText, textBytes, type ProjectFs } from './fs.ts';
import { sha256Hex } from './hash.ts';
import { journalKeyOf, type JournalStore } from './journal.ts';
import {
  concludeMigration,
  EDITOR_META_FILE,
  EDITOR_PATCH_FILE,
  mergePatches,
  migrationDiff,
  newEditorMeta,
  parseEditorMeta,
  parsePatchFile,
  type EditorMeta,
} from './migration.ts';
import { autosaveOfSession, journalOfSession, OFFER_EXT, recoveryOfferOf, relockSession } from './open.ts';
import { pendingOfSession } from './pending-assets.ts';
import { serializeSectionBytes } from './serialize.ts';
import { sessionOf, type ProjectSession } from './session.ts';

export type ConflictAnswer = 'overwrite' | 'reload' | 'saveAs' | 'cancel';
export type StructuralAnswer = 'conclude' | 'keep' | 'cancel';

export interface SaveOptions {
  /** Arquivos que mudaram FORA desde a leitura (padrão: cancelar). */
  onConflict?: (files: string[]) => Promise<ConflictAnswer>;
  /** Projeto em migração com mudança estrutural (padrão: gravar sem concluir). */
  onStructural?: (changes: string[]) => Promise<StructuralAnswer>;
  /** Diário a limpar/migrar depois de gravar (padrão: o da sessão; `null` = nenhum). */
  journal?: JournalStore | null;
  newUlid?: () => string;
  now?: () => Date;
  /**
   * Chamado SÓ quando gravou, logo depois do `markSaved` e no mesmo bloco síncrono (a interface põe o
   * "Salvo" no estado de visão sem um 2º redesenho); o diário e a trava pelo `uid` vêm depois.
   */
  onSaved?: (result: SaveResult) => void;
}

/** Onde foi o tempo de uma gravação (ms) — medido no Edge pelo `e2e/E02-save-recover.ts`. */
export interface SaveTimings {
  /** Gravação interrompida + instantâneo + diferença "em migração" (patches). */
  prepare: number;
  /** Texto + bytes dos arquivos (inclui `hash`). */
  serialize: number;
  /** SHA-256 dos arquivos (Web Crypto; parte de `serialize`). */
  hash: number;
  /** Montar e despachar o pedido (o navegador copia o corpo na hora; parte de `write`). */
  send: number;
  validate: number;
  conflicts: number;
  write: number;
  /** Depois de gravar: trava pelo `uid` e limpeza do diário. */
  after: number;
  /** Do lado do servidor local (`server.body`, `server.validate`, `server.disk`), quando ele diz. */
  [server: `server.${string}`]: number;
}

export interface SaveResult {
  status: 'saved' | 'nothing' | 'cancelled' | 'readOnly' | 'invalid' | 'failed';
  /** Arquivos gravados, na ordem da troca. */
  written: string[];
  removed: string[];
  /** Arquivos mudados por referência mas com os MESMOS bytes do disco (não regravados). */
  skipped: string[];
  ms: number;
  timings: SaveTimings;
  /** Mensagem pt-BR (motivo de não gravar, erro). */
  message?: string;
  /** Resposta à pergunta de conflito (a interface trata "Recarregar"/"Salvar como"). */
  conflict?: { files: string[]; answer: ConflictAnswer };
  /** Avisos que não impediram a gravação (links quebrados, recuperação de uma gravação anterior). */
  warnings: string[];
  /** A migração foi concluída nesta gravação. */
  concluded?: boolean;
}

const zeroTimings = (): SaveTimings => ({
  prepare: 0,
  serialize: 0,
  hash: 0,
  send: 0,
  validate: 0,
  conflicts: 0,
  write: 0,
  after: 0,
});

const PROJECT_ID = /^[a-z0-9][a-z0-9_-]*$/;

/**
 * F6 (PLANO_F6 §1 regra 4): os campos da lógica da F6 só vão para o DISCO quando a engine inteira os jogar — L02
 * (marcos 1a e 1b), L03 e L04-A no portão GLOBAL. Enquanto `false`, o editor LÊ com `ENGINE_ACCEPT` e as tarefas da F6
 * trabalham com o documento em memória (prévia, testes, modelos OCULTOS); gravar um documento com campo da F6 é
 * RECUSADO com a mensagem `f6RefusedMessage` e nenhum arquivo é escrito. **LIGADA pelo arquiteto da F6 de plantão no
 * fim da onda 1 (W13, 19/10/2026)**: os três no portão global, o player e o importador validando com a constante
 * (`ENGINE_ACCEPT` / `IMPORT_GUARD`). Voltar a `false` = um lugar só (a recusa e as frases continuam aqui).
 */
export const F6_ON_DISK: boolean = true;

/**
 * A mensagem da recusa (pt-BR, com os nomes da INTERFACE — `f6FieldNames` —, sem chave do JSON, número de fase ou de
 * tarefa). `onDisk` = os campos que o projeto JÁ tinha no disco (aberto de um arquivo feito por fora): desfazer não
 * resolve, então a frase é outra.
 */
export function f6RefusedMessage(fields: readonly string[], onDisk: readonly string[] = []): string {
  const names = (list: readonly string[]): string => f6FieldNames(list).join(', ');
  const old = fields.filter((f) => onDisk.includes(f));
  if (old.length) {
    const fresh = fields.filter((f) => !onDisk.includes(f));
    return (
      `Este projeto já usa recursos (${names(old)}) que esta versão do VNbobo abre e mostra na prévia, mas ainda ` +
      'não grava: nada foi salvo, e as mudanças continuam abertas aqui. ' +
      (fresh.length ? `(As mudanças de agora também usam: ${names(fresh)}.) ` : '') +
      'Para salvar este projeto, use uma versão mais nova do VNbobo.'
    );
  }
  // W13 onda 1 (Pedido 4 da L05): as colunas dos Dados e os itens da mochila só servem à grade e ao seletor do
  // editor — "já funciona na prévia" não seria verdade para eles
  if (fields.length && fields.every((f) => EDITOR_ONLY_F6_FIELDS.has(f)))
    return (
      `Ainda não dá para salvar (${names(fields)}): esta versão do VNbobo ainda não grava esse recurso. ` +
      'Desfaça (Ctrl+Z) essa mudança para salvar o resto.'
    );
  return (
    `Ainda não dá para salvar a lógica nova (${names(fields)}): ela já funciona na prévia, mas esta versão do VNbobo ` +
    'só grava quando todo o jogo souber jogá-la. Desfaça (Ctrl+Z) a lógica nova para salvar o resto.'
  );
}

/** Campos da F6 que só o EDITOR usa (a grade dos Dados e o seletor de itens) — a prévia não os mostra. */
const EDITOR_ONLY_F6_FIELDS: ReadonlySet<string> = new Set(['table.columns', 'variable.itemTable']);

/**
 * Campos da F6 no que a gravação ESCREVERIA (o `project.json`, se mudou, e as seções mudadas) e no projeto inteiro
 * já em memória (o `project.json` decide a navegação: com campo da F6 nele, o documento é "da F6"). Vazio = pode
 * gravar com `F6_ON_DISK = false`.
 */
export function f6FieldsToWrite(doc: EditorDoc, changes: Pick<DocChanges, 'sections'>): string[] {
  const found = new Set<string>(f6FieldsOfProject(doc.project));
  for (const key of changes.sections) {
    const [chapter, section] = key.split('/') as [string, string];
    const sec = doc.project.chapters.find((c) => c.id === chapter)?.sections.find((s) => s.id === section);
    for (const id of sec?.slides ?? []) {
      const s = doc.slides[id];
      if (s) for (const f of f6FieldsOfSlide(s)) found.add(f);
    }
  }
  return [...found].sort();
}

/**
 * Troca o ID do projeto como COMANDO (entra na história). Só o recurso de `rebaseProjectId` com uma
 * transação aberta; o Salvar como e o Salvar usam `rebaseProjectId`.
 */
export const setProjectId = defineCommand<{ id: string }>({
  id: 'file.saveAs.id',
  label: 'Salvar como',
  apply(draft, { id }) {
    if (!PROJECT_ID.test(id)) throw new CommandError(`Nome de projeto inválido: ${id}`);
    if (draft.project.id !== id) draft.project.id = id;
  },
});

type HistoryPatch = EditorState['history']['past'][number]['patches'][number];

/** O mesmo patch com o ID novo onde ele aparece (`project.id`, o `project` inteiro, o documento inteiro). */
function rebasePatch(p: HistoryPatch, id: string): HistoryPatch {
  const [a, b] = p.path;
  if (p.path.length === 2 && a === 'project' && b === 'id' && p.value !== undefined && p.value !== id)
    return { ...p, value: id };
  const v = p.value as { id?: unknown; project?: { id?: unknown } } | undefined;
  if (p.path.length === 1 && a === 'project' && v && typeof v === 'object' && v.id !== undefined && v.id !== id)
    return { ...p, value: { ...v, id } };
  if (p.path.length === 0 && v?.project && v.project.id !== id)
    return { ...p, value: { ...v, project: { ...v.project, id } } };
  return p;
}

/**
 * Troca o ID do projeto SEM entrar na história (o ID é da PASTA, não uma edição): Salvar como, e o
 * Salvar quando o documento traz um ID que não é o da pasta. O documento E cada entrada de
 * desfazer/refazer passam a ter o ID novo — Ctrl+Z nunca devolve o do original, o 1º Ctrl+Z depois do
 * Salvar como desfaz uma edição de verdade e gravar não apaga o "refazer" (o PowerPoint não apaga).
 *
 * O documento GRAVADO (`savedDoc`) continua com o ID que está no disco, e nenhum ponto da história
 * passa a ser o gravado (`cleanId` = -1, que `topId` nunca devolve): o documento fica sujo até a próxima
 * gravação regravar o `project.json` (desfazer até "o gravado" não traz de volta o ID velho).
 *
 * Pela ação do store que muda o documento FORA da história (`rebaseOutsideHistory`, entregue pela V02 da F5 —
 * pedidos E02 (8)/E13 (9); antes era um contorno pelo `setState` do zustand). Com uma TRANSAÇÃO aberta (as
 * prévias guardam o documento de antes), cai no comando `setProjectId`. `false` = ID inválido ou sem documento.
 */
export function rebaseProjectId(store: EditorStore, id: string): boolean {
  const st = store.getState();
  if (!st.doc || !PROJECT_ID.test(id)) return false;
  const sameDoc = st.doc.project.id === id;
  if (st.inTransaction()) return sameDoc || st.dispatch(setProjectId, { id });
  // o documento já tem o ID: só a história (uma entrada antiga que o traria de volta), se houver
  return st.rebaseOutsideHistory(
    (doc) => (doc.project.id === id ? doc : { ...doc, project: { ...doc.project, id } }),
    (p) => rebasePatch(p as HistoryPatch, id) as typeof p,
  );
}

/** Grava o projeto aberto (fila única por sessão). Nunca lança: o resultado diz o que houve. */
export function saveProject(store: EditorStore, opts: SaveOptions = {}): Promise<SaveResult> {
  const session = sessionOf(store);
  let tail: Promise<void> = Promise.resolve();
  const run = (session.saving ?? Promise.resolve()).then(() => doSave(store, session, opts, (t) => (tail = t)));
  // a próxima gravação espera também o que esta deixou para depois (limpeza do diário)
  session.saving = run.then(
    () => tail,
    () => undefined,
  );
  return run;
}

/**
 * Espera a fila de gravação terminar — inclusive o que a última gravação deixou para depois de
 * responder (limpar o diário no IndexedDB: o "Salvo" aparece sem esperar por ele).
 */
export async function whenSaved(store: EditorStore): Promise<void> {
  await sessionOf(store).saving;
}

/** Hash do arquivo como está AGORA no disco (`null` = não existe). */
async function diskHash(fs: ProjectFs, path: string): Promise<string | null> {
  if (fs.hash) return fs.hash(path);
  const data = await fs.read(path);
  return data ? sha256Hex(data) : null;
}

/** Gravação cujo commit pode ter chegado ao disco sem a resposta (W17, ROB-01): os hashes enviados. */
const UNCONFIRMED_EXT = 'save.unconfirmed';

interface UnconfirmedSave {
  readonly hashes: ReadonlyMap<string, string>;
  readonly removed: readonly string[];
}

/**
 * O disco tem EXATAMENTE o que a gravação enviou (os documentos com os hashes enviados; os removidos fora)? Os
 * assets têm o hash no nome (gravados primeiro) e não entram. Sem resposta do disco = `false`.
 */
async function landedOnDisk(
  fs: ProjectFs,
  hashes: ReadonlyMap<string, string>,
  removed: readonly string[],
): Promise<boolean> {
  try {
    const docs = [...hashes].filter(([path]) => !path.startsWith('assets/'));
    const cur = await Promise.all(docs.map(([path]) => diskHash(fs, path)));
    if (docs.some(([, h], i) => cur[i] !== h)) return false;
    const gone = await Promise.all(removed.map((path) => diskHash(fs, path)));
    return gone.every((h) => h === null);
  } catch {
    return false;
  }
}

/**
 * Antes de gravar de novo depois de um commit sem confirmação: os arquivos que estão no disco com o hash que ESTA
 * sessão enviou são nossos — a sessão passa a esperá-los (senão a conferência acusaria "outro programa mudou" os
 * arquivos que o próprio editor gravou). O `editor.json`/patch que chegaram passam a valer. Sem resposta, fica
 * para a próxima.
 */
async function reconcileUnconfirmed(fs: ProjectFs, session: ProjectSession): Promise<void> {
  const u = session.ext.get(UNCONFIRMED_EXT) as UnconfirmedSave | undefined;
  if (!u) return;
  try {
    const adopted: string[] = [];
    for (const [path, h] of u.hashes) {
      if ((await diskHash(fs, path)) !== h) continue;
      session.hashes.set(path, h);
      adopted.push(path);
    }
    for (const path of u.removed) if ((await diskHash(fs, path)) === null) session.hashes.delete(path);
    if (adopted.includes(EDITOR_META_FILE)) {
      const meta = parseEditorMeta(JSON.parse(bytesText((await fs.read(EDITOR_META_FILE)) ?? textBytes('null'))));
      if (meta) session.meta = meta;
    }
    if (adopted.includes(EDITOR_PATCH_FILE)) {
      const p = parsePatchFile(JSON.parse(bytesText((await fs.read(EDITOR_PATCH_FILE)) ?? textBytes('null'))));
      if (p) session.patches = p;
    }
    session.ext.delete(UNCONFIRMED_EXT);
  } catch {
    // o disco ainda não responde: a próxima gravação tenta de novo
  }
}

/** Recalcula o hash dos arquivos tocados por uma gravação interrompida que foi concluída/desfeita. */
async function refreshHashes(fs: ProjectFs, hashes: Map<string, string>, files: readonly string[]): Promise<void> {
  for (const f of files) {
    const h = await diskHash(fs, f);
    if (h) hashes.set(f, h);
    else hashes.delete(f);
  }
}

function result(t0: number, partial: Partial<SaveResult> & Pick<SaveResult, 'status'>): SaveResult {
  return {
    written: [],
    removed: [],
    skipped: [],
    timings: zeroTimings(),
    warnings: [],
    ...partial,
    ms: performance.now() - t0,
  };
}

/**
 * Problemas que BLOQUEIAM a gravação (estruturais); links pendurados viram aviso. `validatedByTarget`
 * = o destino valida cada arquivo antes de aceitar (servidor local): não repete `validateProject`/
 * `validateSectionFile` aqui — a INTEGRIDADE do projeto (que o servidor não vê inteiro) continua.
 */
export function saveIssues(
  doc: EditorDoc,
  written: readonly SectionFile[],
  projectChanged: boolean,
  validatedByTarget = false,
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fmt = (i: { path: string; message: string }): string => `${i.path}: ${i.message}`;
  if (projectChanged && !validatedByTarget) {
    const r = validateProject(doc.project, ENGINE_ACCEPT);
    if (!r.ok) errors.push(...r.errors.slice(0, 3).map(fmt));
  }
  for (const f of validatedByTarget ? [] : written) {
    // F5 (V02)/F6 (L01): o editor grava o CRU e resolve para mostrar — aceita o que a engine joga (`ENGINE_ACCEPT`)
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) errors.push(...r.errors.slice(0, 3).map((i) => `${f.chapter}/${f.section} ${fmt(i)}`));
  }
  const full = isFullyLoaded(doc);
  for (const i of checkProjectIntegrity(doc.project, sectionFiles(doc), { danglingSeverity: 'warning' })) {
    // seção ainda não lida (gravar durante a carga): não é problema do que vai ser gravado
    if (!full && /^arquivo da seção .+ não foi fornecido/.test(i.message)) continue;
    if (i.severity === 'error') errors.push(fmt(i));
    else warnings.push(fmt(i));
  }
  return { errors, warnings };
}

async function doSave(
  store: EditorStore,
  session: ProjectSession,
  opts: SaveOptions,
  later: (tail: Promise<void>) => void,
): Promise<SaveResult> {
  const t0 = performance.now();
  const timings = zeroTimings();
  const warnings: string[] = [];
  const st = store.getState();
  if (!st.doc) return result(t0, { status: 'nothing' });
  const fs = session.source?.fs ?? null;
  if (!fs || session.readOnly) {
    return result(t0, {
      status: 'readOnly',
      message:
        session.readOnlyReason ?? session.source?.readOnlyReason ?? 'Este projeto é somente leitura: use Salvar como….',
    });
  }
  if (st.epoch !== session.epoch) return result(t0, { status: 'cancelled', message: 'Outro projeto foi aberto.' });
  // o ID é o da PASTA: um documento com outro ID (o Salvar como já rebaseia a história, então isto é só
  // a rede de segurança) escreveria na cópia o ID do original (saves do jogador misturados). Volta ao da
  // pasta antes — SEM entrada na história (gravar não apaga o "refazer").
  if (session.projectId && st.doc.project.id !== session.projectId) rebaseProjectId(store, session.projectId);
  // gravação anterior interrompida NESTA sessão: termina/desfaz antes de tudo. Sem falha desde a
  // abertura (que já recuperou), não há o que conferir — uma ida e volta a menos por Salvar; outra aba
  // não grava este projeto (trava) e o servidor local ainda recupera no `prepare`.
  const projectId = store.getState().doc?.project.id ?? st.doc.project.id;
  const oldKey = journalKeyOf(session, projectId);
  const prepared = await ensureNoPendingSave(fs, session, warnings);
  if (prepared) return result(t0, { status: 'failed', message: `Não foi possível preparar a gravação. ${prepared}` });
  // a gravação anterior pode ter chegado ao disco sem a resposta (W17, ROB-01): o que está lá é nosso
  await reconcileUnconfirmed(fs, session);
  // a gravação que caiu DEPOIS do ponto de commit já tinha posto o `editor.json`: o `uid` nasceu na
  // recuperação — a trava e o diário passam para ele já (como na 1ª gravação)
  const key = await lockNewKey(store, session, oldKey, projectId);
  const journal = opts.journal === undefined ? journalOfSession(session) : opts.journal;
  if (key !== oldKey && journal) await tidyJournal(store, session, journal, oldKey, key);
  return writeSnapshot(store, session, fs, opts, later, t0, timings, warnings);
}

/** Conclui/desfaz a gravação interrompida desta sessão, se houver. Devolve a mensagem de erro, ou `null`. */
async function ensureNoPendingSave(fs: ProjectFs, session: ProjectSession, warnings: string[]): Promise<string | null> {
  if (session.manifestChecked) return null;
  try {
    await recoverPending(fs, session, warnings);
    session.manifestChecked = true;
    return null;
  } catch (e) {
    return friendlyIoError(e);
  }
}

/**
 * Depois de gravar algo: se o `uid` acabou de NASCER (1ª gravação que grava, ou Arquivo › Concluir
 * migração antes dela), a chave do projeto deixa de ser `source.key|project.id`. A trava entre abas
 * passa a valer TAMBÉM pela chave nova — antes de responder: uma aba aberta depois lê o `editor.json`
 * e trava pelo `uid`. Devolve a chave atual.
 *
 * Trava da SESSÃO DA GRAVAÇÃO (não a do store): se outro projeto abriu enquanto gravava ("Não Salvar"
 * na pergunta), a sessão já terminou — a trava do `uid` velho não vai para a sessão nova (as outras
 * abas veriam o projeto antigo como "aberto em outra aba") e o diário não é arrumado (`sessionEnded`).
 */
async function lockNewKey(
  store: EditorStore,
  session: ProjectSession,
  oldKey: string,
  projectId: string,
): Promise<string> {
  const key = journalKeyOf(session, projectId);
  if (key !== oldKey && !sessionEnded(store, session)) await relockSession(store, session, key);
  return key;
}

/** A sessão terminou (outro projeto abriu, ou o projeto foi fechado). */
function sessionEnded(store: EditorStore, session: ProjectSession): boolean {
  return store.getState().epoch !== session.epoch || sessionOf(store) !== session;
}

/**
 * Arruma o DIÁRIO depois de gravar (ou de a chave mudar — Salvar como): chave nova → a entrada e os
 * bytes pendentes migram para ela (sem isto, uma queda antes do próximo Salvar perderia as alterações:
 * a reabertura procura pelo `uid`); documento limpo → o diário sai; ainda sujo com chave nova → regrava
 * o de agora (o autosave pode ter gravado na chave nova ANTES do `rekey`, que cobriu com a antiga).
 * Nunca lança (o diário é rede de segurança).
 */
export async function tidyJournal(
  store: EditorStore,
  session: ProjectSession,
  journal: JournalStore,
  oldKey: string,
  key: string,
): Promise<void> {
  // a sessão terminou durante a gravação: o documento do store é OUTRO projeto (o `isDirty` dele não
  // diz nada deste diário) — quem trocou já decidiu ("Não Salvar" apaga o diário)
  if (sessionEnded(store, session)) return;
  try {
    if (key !== oldKey) {
      await journal.rekey(oldKey, key);
      const offer = recoveryOfferOf(session);
      if (offer?.key === oldKey) session.ext.set(OFFER_EXT, { ...offer, key });
    }
    if (sessionEnded(store, session)) return;
    if (!store.getState().isDirty()) {
      await journal.delete(key);
      await journal.deleteBlobs(key);
    } else if (key !== oldKey) await autosaveOfSession(session)?.flush();
  } catch {
    // o diário é só rede de segurança
  }
}

/** Conclui/desfaz a gravação interrompida no disco e põe a sessão em dia com o resultado. */
async function recoverPending(fs: ProjectFs, session: ProjectSession, warnings: string[]): Promise<void> {
  const rec = await recoverPendingSave(fs);
  if (rec.status === 'none') return;
  await refreshHashes(fs, session.hashes, rec.files);
  warnings.push(...rec.problems);
  // a gravação que caiu já tinha posto o `editor.json`/patch no lugar: a sessão passa a usá-los
  // (o `uid` não muda de uma tentativa para a outra)
  if (rec.status === 'completed' && rec.files.includes(EDITOR_META_FILE)) {
    const meta = parseEditorMeta(JSON.parse(bytesText((await fs.read(EDITOR_META_FILE)) ?? textBytes('null'))));
    if (meta) session.meta = meta;
  }
  if (rec.status === 'completed' && rec.files.includes(EDITOR_PATCH_FILE)) {
    const p = parsePatchFile(JSON.parse(bytesText((await fs.read(EDITOR_PATCH_FILE)) ?? textBytes('null'))));
    if (p) session.patches = p;
  }
}

/** O resto da gravação: instantâneo → arquivos → validação/concorrência → commit → depois. */
async function writeSnapshot(
  store: EditorStore,
  session: ProjectSession,
  fs: ProjectFs,
  opts: SaveOptions,
  later: (tail: Promise<void>) => void,
  t0: number,
  timings: SaveTimings,
  warnings: string[],
): Promise<SaveResult> {
  const snap = store.getState().saveSnapshot() as SaveSnapshot;
  if (snap.epoch !== session.epoch) return result(t0, { status: 'cancelled', message: 'Outro projeto foi aberto.' });
  const changes = changedSince(snap.saved, snap.doc);
  const doc = snap.doc;
  const newUlid = opts.newUlid ?? (() => formatUlid());

  // --- F6: a lógica nova não vai para o disco antes da hora (nada é escrito) ---------------------
  if (!F6_ON_DISK) {
    const f6 = f6FieldsToWrite(doc, changes);
    if (f6.length) {
      // o que o disco JÁ tinha (o mesmo olhar sobre o documento gravado): desfazer não tira
      const onDisk = f6FieldsToWrite(snap.saved, changes);
      return result(t0, { status: 'invalid', message: f6RefusedMessage(f6, onDisk) });
    }
  }

  // --- editor.json e patches (estado "em migração") -----------------------------------------
  let meta: EditorMeta = session.meta ?? newEditorMeta(doc.project, newUlid());
  const metaIsNew = session.meta === null;
  let concluded = false;
  let patches = session.patches;
  if (meta.state === 'migrating') {
    const diff = migrationDiff(snap.saved, doc);
    if (diff.structural.length) {
      const answer = (await opts.onStructural?.(diff.structural)) ?? 'keep';
      if (answer === 'cancel') return result(t0, { status: 'cancelled', message: 'Gravação cancelada.' });
      if (answer === 'conclude') {
        meta = concludeMigration(meta, (opts.now ?? (() => new Date()))());
        concluded = true;
      } else {
        warnings.push(
          `Estas mudanças não sobrevivem a uma reimportação: ${diff.structural.join('; ')} (Arquivo › Concluir migração).`,
        );
      }
    }
    if (meta.state === 'migrating') patches = mergePatches(session.patches, diff.ops);
  }

  // --- arquivos ---------------------------------------------------------------------------------
  const ts = performance.now();
  timings.prepare = ts - t0;
  const files: CommitFile[] = [];
  const skipped: string[] = [];
  const pending = pendingOfSession(session);
  const savedAssets: AssetId[] = [];
  const used = (id: AssetId): boolean => !!doc.project.assets[id];
  for (const p of [...pending.list(), ...pending.revived(used)]) {
    if (!used(p.id) || savedAssets.includes(p.id)) continue; // inserido e depois tirado: não grava
    savedAssets.push(p.id);
    if (session.hashes.has(p.file)) continue;
    files.push({ path: p.file, data: new Uint8Array(await p.blob.arrayBuffer()) });
  }
  // "Limpar mídia não usada" (E01): os arquivos que saíram do manifesto são apagados — com os bytes
  // guardados na sessão, para um desfazer depois de gravar não deixar a imagem quebrada
  const assetRemovals: string[] = [];
  for (const file of removedAssetFiles(snap.saved, doc)) {
    if (files.some((f) => f.path === file)) continue;
    const id = Object.entries(snap.saved.project.assets).find(([, a]) => a.file === file)?.[0];
    try {
      const bytes = await fs.read(file);
      if (bytes && id)
        pending.bury(id, file, new Blob([bytes as BlobPart], { type: snap.saved.project.assets[id]?.mime ?? '' }));
    } catch {
      continue; // sem ler os bytes, não apaga
    }
    assetRemovals.push(file);
  }
  const addDoc = async (path: string, value: unknown, bytes?: Uint8Array): Promise<void> => {
    const data = bytes ?? textBytes(serializeDocument(value));
    const th = performance.now();
    const sha256 = await sha256Hex(data);
    timings.hash += performance.now() - th;
    if (session.hashes.get(path) === sha256) skipped.push(path);
    else files.push({ path, data, sha256 });
  };
  const writtenSections: SectionFile[] = [];
  for (const key of changes.sections) {
    const [chapter, section] = key.split('/') as [string, string];
    const file = sectionFileOf(doc, chapter, section);
    const sec = doc.project.chapters.find((c) => c.id === chapter)?.sections.find((s) => s.id === section);
    if (!file || !sec) continue;
    writtenSections.push(file);
    await addDoc(sec.file, file, serializeSectionBytes(file));
  }
  // F6 (L01): tabelas pela serialização canônica; scripts como TEXTO (LF — o documento já guarda normalizado)
  for (const id of changes.data ?? []) {
    const file = tableFileOf(doc.project, id);
    if (file && id in doc.data) await addDoc(file, doc.data[id]);
  }
  for (const path of changes.files ?? []) {
    const text = doc.files[path];
    if (text !== undefined) await addDoc(path, undefined, textBytes(text));
  }
  if (patches && patches !== session.patches) await addDoc(EDITOR_PATCH_FILE, patches);
  if (changes.project) await addDoc('project.json', doc.project);
  const writing = new Set(files.map((f) => f.path));
  const removed = [
    ...changes.removed.map((r) => r.file).filter((f) => !writing.has(f) && session.hashes.has(f)),
    // tabela/script que saiu: só o que o editor leu (o hash é conhecido — senão a conferência acusaria conflito)
    ...(changes.removedFiles ?? []).filter((f) => !writing.has(f) && session.hashes.has(f)),
    ...assetRemovals.filter((f) => !writing.has(f)),
  ];
  // o `editor.json` nasce com a 1ª gravação QUE GRAVA ALGO (Salvar sem mudança não marca o projeto)
  if ((files.length || removed.length || concluded) && (metaIsNew || concluded)) await addDoc(EDITOR_META_FILE, meta);
  timings.serialize = performance.now() - ts;

  if (!files.length && !removed.length) {
    store.getState().markSaved(snap);
    if (!metaIsNew) session.meta = meta;
    session.patches = patches;
    return result(t0, { status: 'nothing', skipped, timings, warnings });
  }

  const ordered = [
    ...files.filter((f) => f.path.startsWith('assets/')),
    ...files.filter((f) => !f.path.startsWith('assets/') && f.path !== 'project.json'),
    ...files.filter((f) => f.path === 'project.json'),
  ];
  // concorrência otimista: como o editor viu cada arquivo (assets: o nome é o hash do conteúdo)
  const check = [...new Set([...files.map((f) => f.path), ...removed, 'project.json'])].filter(
    (path) => !path.startsWith('assets/'),
  );
  const expected = Object.fromEntries(check.map((path) => [path, session.hashes.get(path) ?? null]));
  /**
   * A gravação falhou. `stage`: `prepare` = antes de qualquer troca (o disco continua como estava); `finish` = o
   * commit do servidor pode ter chegado ao disco sem a resposta (a próxima gravação confere — W17, ROB-01);
   * `commit` = no meio das trocas (a próxima gravação conclui ou desfaz pelo manifesto). W17 (erick-10/ROB-04): a
   * causa em pt-BR (`friendlyIoError`), não o "Failed to fetch" nem o caminho da máquina.
   */
  const failed = (e: unknown, tw: number, stage: 'prepare' | 'finish' | 'commit'): SaveResult => {
    // pode ter ficado um manifesto no disco: a próxima gravação começa concluindo/desfazendo
    session.manifestChecked = false;
    if (stage === 'finish') session.ext.set(UNCONFIRMED_EXT, { hashes: new Map(hashes), removed: [...removed] });
    const why = friendlyIoError(e);
    const message =
      stage === 'finish'
        ? `Não deu para confirmar a gravação. ${why} Nada foi perdido: salve de novo e o editor confere o que chegou ao disco.`
        : stage === 'prepare'
          ? `Não foi possível salvar. ${why} Nada foi perdido: o projeto no disco continua como estava.`
          : `Não foi possível salvar. ${why} Nada foi perdido: salve de novo (o editor conclui ou desfaz a gravação interrompida).`;
    return result(t0, { status: 'failed', timings: { ...timings, write: performance.now() - tw }, message });
  };
  const invalid = (errors: readonly string[]): SaveResult =>
    result(t0, {
      status: 'invalid',
      timings,
      message: `O projeto tem erros que impedem a gravação: ${errors.slice(0, 2).join('; ')}`,
    });
  const cancelled = (conflicts: string[], answer: ConflictAnswer): SaveResult =>
    result(t0, {
      status: 'cancelled',
      timings,
      conflict: { files: conflicts, answer },
      message: 'Gravação cancelada: o projeto foi mudado fora do editor.',
    });
  const hashes = new Map<string, string>();
  for (const f of ordered) hashes.set(f.path, f.sha256 ?? (await sha256Hex(f.data)));
  const withHash = ordered.map((f) => ({ path: f.path, data: f.data, sha256: hashes.get(f.path) as string }));
  const serverTiming = (ms: Record<string, number> | undefined, phase: string): void => {
    for (const [k, v] of Object.entries(ms ?? {})) timings[`server.${phase}${k}`] = v;
  };

  if (fs.prepare && fs.finish && fs.abort) {
    // --- DOIS pedidos (servidor local): o servidor confere, valida e grava os `.tmp` ENQUANTO o editor
    // confere a integridade do projeto; só então o commit (`finish`) — ou o desfazer (`abort`)
    const tw = performance.now();
    // (o Edge despacha o pedido — corpo incluso, um `Blob` — sem esperar a tarefa atual terminar:
    // medido, o servidor recebe os 4,4 MB enquanto a página ainda confere)
    let prep = fs.prepare(withHash, removed, expected);
    const tv = performance.now();
    timings.send = tv - tw;
    const issues = saveIssues(doc, writtenSections, changes.project, fs.validates === true);
    timings.validate = performance.now() - tv;
    let prepared: Awaited<ReturnType<NonNullable<ProjectFs['prepare']>>>;
    try {
      prepared = await prep;
      if ('conflicts' in prepared) {
        timings.conflicts = performance.now() - tw;
        const answer = (await opts.onConflict?.(prepared.conflicts)) ?? 'cancel';
        if (answer !== 'overwrite') return cancelled(prepared.conflicts, answer);
        prep = fs.prepare(withHash, removed, null);
        prepared = await prep;
        if ('conflicts' in prepared) return cancelled(prepared.conflicts, 'cancel');
      }
    } catch (e) {
      return failed(e, tw, 'prepare');
    }
    serverTiming(prepared.serverMs, 'prepare.');
    if (issues.errors.length) {
      await fs.abort(prepared.token).catch(() => {
        session.manifestChecked = false;
      });
      return invalid(issues.errors);
    }
    if (issues.warnings.length)
      warnings.push(`${issues.warnings.length} aviso(s) de integridade (ver Verificar Jogo).`);
    try {
      const done = await fs.finish(prepared.token);
      serverTiming(done ? done.serverMs : undefined, 'finish.');
    } catch (e) {
      // a resposta se perdeu (ou o servidor caiu logo depois do commit): se o disco já tem exatamente o que foi
      // enviado, a gravação ACONTECEU (W17, ROB-01)
      if (!(await landedOnDisk(fs, hashes, removed))) return failed(e, tw, 'finish');
      session.manifestChecked = false;
    }
    timings.write = performance.now() - tw;
  } else {
    // --- validação (só o estrutural bloqueia) ---------------------------------------------------
    const tv = performance.now();
    const issues = saveIssues(doc, writtenSections, changes.project, fs.validates === true);
    timings.validate = performance.now() - tv;
    if (issues.errors.length) return invalid(issues.errors);
    if (issues.warnings.length)
      warnings.push(`${issues.warnings.length} aviso(s) de integridade (ver Verificar Jogo).`);

    // --- concorrência otimista (os arquivos em paralelo) -----------------------------------------
    const tc = performance.now();
    const current = await Promise.all(check.map((path) => diskHash(fs, path)));
    const conflicts = check.filter((path, i) => current[i] !== expected[path]);
    timings.conflicts = performance.now() - tc;
    if (conflicts.length) {
      const answer = (await opts.onConflict?.(conflicts)) ?? 'cancel';
      if (answer !== 'overwrite') return cancelled(conflicts, answer);
    }

    // --- commit em duas fases -------------------------------------------------------------------
    const tw = performance.now();
    try {
      const r = await commitFiles(fs, withHash, removed, opts.now);
      serverTiming(r.serverMs, '');
    } catch (e) {
      // (o manifesto da gravação em duas fases fica no disco: a próxima gravação ou abertura conclui ou desfaz)
      return failed(e, tw, 'commit');
    }
    timings.write = performance.now() - tw;
  }
  for (const [path, h] of hashes) session.hashes.set(path, h);
  for (const path of removed) session.hashes.delete(path);

  // --- depois de gravar --------------------------------------------------------------------------
  const ta = performance.now();
  const oldKey = journalKeyOf(session, doc.project.id);
  session.meta = meta;
  session.patches = patches;
  pending.delete(savedAssets);
  pending.unbury(savedAssets);
  timings.after = performance.now() - ta;
  const res = result(t0, {
    status: 'saved',
    written: ordered.map((f) => f.path),
    removed,
    skipped,
    timings,
    warnings,
    ...(concluded ? { concluded } : {}),
  });
  if (store.getState().epoch === session.epoch) {
    store.getState().markSaved(snap);
    // no MESMO bloco síncrono: a janela redesenha UMA vez com o documento limpo e o estado de visão
    try {
      opts.onSaved?.(res);
    } catch {
      // a gravação aconteceu; a interface se acerta pelo resultado
    }
  }
  const key = await lockNewKey(store, session, oldKey, doc.project.id);
  const journal = opts.journal === undefined ? journalOfSession(session) : opts.journal;
  // o diário (IndexedDB) é rede de segurança: arrumado DEPOIS de responder, mas dentro da fila
  // (a próxima gravação espera; `whenSaved`)
  if (journal) later(tidyJournal(store, session, journal, oldKey, key));
  return res;
}

/**
 * Conclui a migração SEM outra mudança (Arquivo › Concluir migração): grava só o `editor.json` — na
 * MESMA fila das gravações (nunca ao mesmo tempo que um Salvar). Antes da 1ª gravação, o `uid` nasce
 * AQUI: a trava e o diário passam para ele como na 1ª gravação (`lockNewKey`/`tidyJournal`).
 */
export function concludeMigrationNow(
  store: EditorStore,
  opts: Pick<SaveOptions, 'journal' | 'newUlid' | 'now'> = {},
): Promise<SaveResult> {
  const session = sessionOf(store);
  const run = (session.saving ?? Promise.resolve()).then(() => concludeNow(session, store, opts));
  session.saving = run.catch(() => undefined);
  return run;
}

async function concludeNow(
  session: ProjectSession,
  store: EditorStore,
  opts: Pick<SaveOptions, 'journal' | 'newUlid' | 'now'>,
): Promise<SaveResult> {
  const t0 = performance.now();
  const now = opts.now ?? (() => new Date());
  const fs = session.source?.fs;
  if (!fs || session.readOnly)
    return result(t0, { status: 'readOnly', message: session.readOnlyReason ?? 'Somente leitura.' });
  const doc = store.getState().doc;
  if (!doc || store.getState().epoch !== session.epoch) return result(t0, { status: 'nothing' });
  const warnings: string[] = [];
  // a chave de ANTES de tudo: o `uid` pode nascer na recuperação abaixo ou neste commit
  const oldKey = journalKeyOf(session, doc.project.id);
  // gravação interrompida desta sessão: o manifesto dela não pode ser coberto pelo deste commit
  const prepared = await ensureNoPendingSave(fs, session, warnings);
  if (prepared) return result(t0, { status: 'failed', message: `Não foi possível concluir a migração: ${prepared}` });
  const meta = concludeMigration(session.meta ?? newEditorMeta(doc.project, (opts.newUlid ?? formatUlid)()), now());
  const data = textBytes(serializeDocument(meta));
  try {
    const r = await commitFiles(fs, [{ path: EDITOR_META_FILE, data }], [], now);
    for (const [p, h] of r.hashes) session.hashes.set(p, h);
    session.meta = meta;
  } catch (e) {
    session.manifestChecked = false;
    return result(t0, { status: 'failed', message: `Não foi possível concluir a migração: ${(e as Error).message}` });
  }
  // o `uid` pode ter nascido agora: a trava e o diário (com os bytes pendentes) passam para ele
  const key = await lockNewKey(store, session, oldKey, doc.project.id);
  const journal = opts.journal === undefined ? journalOfSession(session) : opts.journal;
  if (journal && key !== oldKey) await tidyJournal(store, session, journal, oldKey, key);
  return result(t0, { status: 'saved', written: [EDITOR_META_FILE], warnings, concluded: true });
}
