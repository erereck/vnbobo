/**
 * TABELAS e SCRIPTS sob demanda (F6, L01 — PLANO_F6 L01 "Documento"): abrir um projeto NÃO lê `data/` nem
 * `scripts/` (o SUB tem 4 tabelas; um projeto pode ter dezenas de scripts). Quem precisa pede aqui:
 *
 * - `loadTables(store, ids?)` — lê `data/<arquivo>.json` das tabelas declaradas (todas, sem `ids`) e põe no
 *   documento (`store.hydrateData`, fora da história). Grade de Dados (L05), Inventário/Loja (L08).
 * - `listScripts(store)` / `loadScripts(store, paths?)` — os arquivos de `scripts/**` (`.ts`/`.js`/`.mjs`) e o texto
 *   deles (`store.hydrateFiles`). Editor de Scripts (L10), "Executar macro:" (L06).
 *
 * Como as seções: com `fs`, o SHA-256 dos bytes lidos fica na sessão (concorrência otimista ao gravar); a leitura
 * de uma abertura anterior (época velha) é IGNORADA; pedidos repetidos ao mesmo arquivo esperam a MESMA leitura.
 * Erros viram mensagem na barra e o arquivo continua "não lido" (pode tentar de novo). Nada é executado: o texto
 * de um script é só texto aqui.
 */
import type { JsonValue, TableId } from '@vnbobo/format';
import { isScriptPath, SCRIPTS_DIR } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { bytesText } from './fs.ts';
import { sha256Hex } from './hash.ts';
import { sessionOf, type ProjectSession } from './session.ts';
import { sourceList, sourceReadText } from './source.ts';

/** Resultado de uma carga sob demanda. */
export interface LoadFilesReport {
  /** Lidos e postos no documento nesta chamada (ou já lidos antes). */
  loaded: string[];
  /** Que falharam (mensagem pt-BR). */
  failed: { id: string; error: string }[];
  /** A sessão mudou (outro projeto abriu) no meio: nada entrou. */
  cancelled?: true;
}

const INFLIGHT_EXT = 'docFiles.inflight';

function inflight(session: ProjectSession): Map<string, Promise<unknown>> {
  let m = session.ext.get(INFLIGHT_EXT) as Map<string, Promise<unknown>> | undefined;
  if (!m) session.ext.set(INFLIGHT_EXT, (m = new Map()));
  return m;
}

/** Lê UM arquivo da fonte da sessão (bytes → hash na sessão → texto); `null` = não existe. Deduplicado. */
function readOnce(session: ProjectSession, path: string): Promise<string | null> {
  const map = inflight(session);
  const hit = map.get(path) as Promise<string | null> | undefined;
  if (hit) return hit;
  const source = session.source;
  const p = (async (): Promise<string | null> => {
    if (!source) throw new Error('Nenhum projeto aberto.');
    if (source.fs) {
      const data = await source.fs.read(path);
      if (!data) return null;
      session.hashes.set(path, await sha256Hex(data));
      return bytesText(data);
    }
    return sourceReadText(source, path);
  })();
  map.set(path, p);
  const done = (): void => void (map.get(path) === p && map.delete(path));
  p.then(done, done);
  return p;
}

/** A sessão ainda é a do projeto aberto (a época não mudou)? */
const alive = (store: EditorStore, session: ProjectSession): boolean =>
  store.getState().epoch === session.epoch && sessionOf(store) === session;

/**
 * Lê as tabelas `ids` (padrão: todas as declaradas) que o documento ainda não tem. Tabela declarada sem arquivo
 * no disco = falha com mensagem (o Verificar também acusa); JSON inválido idem.
 */
export async function loadTables(store: EditorStore, ids?: readonly TableId[]): Promise<LoadFilesReport> {
  const session = sessionOf(store);
  const doc = store.getState().doc;
  const report: LoadFilesReport = { loaded: [], failed: [] };
  if (!doc) return report;
  const wanted = ids ?? doc.project.tables.map((t) => t.id);
  await Promise.all(
    wanted.map(async (id) => {
      const def = doc.project.tables.find((t) => t.id === id);
      if (!def) {
        report.failed.push({ id, error: `A tabela ${id} não existe.` });
        return;
      }
      if (id in (store.getState().doc?.data ?? {})) {
        report.loaded.push(id);
        return;
      }
      try {
        const text = await readOnce(session, def.file);
        if (!alive(store, session)) return;
        if (text === null) throw new Error(`${def.file} não foi encontrado.`);
        let value: JsonValue;
        try {
          value = JSON.parse(text) as JsonValue;
        } catch {
          throw new Error(`${def.file} não é JSON válido.`);
        }
        if (!store.getState().hydrateData({ [id]: value }, session.epoch))
          throw new Error(`${def.file}: não carregou.`);
        report.loaded.push(id);
      } catch (e) {
        if (!alive(store, session)) return;
        const error = `Não foi possível ler a tabela ${id}: ${(e as Error).message}`;
        report.failed.push({ id, error });
        store.getState().notify('error', error);
      }
    }),
  );
  if (!alive(store, session)) return { loaded: [], failed: [], cancelled: true };
  return report;
}

/**
 * Os scripts do projeto no disco (`scripts/**` com `.ts`/`.js`/`.mjs`), mais os criados no documento e ainda não
 * gravados, sem os excluídos no documento. Fonte que não lista = só os do documento e os `entry` dos módulos.
 */
export async function listScripts(store: EditorStore): Promise<string[]> {
  const session = sessionOf(store);
  const doc = store.getState().doc;
  if (!doc || !session.source) return [];
  let disk: string[] = [];
  try {
    disk = ((await sourceList(session.source, SCRIPTS_DIR)) ?? []).filter(isScriptPath);
  } catch {
    disk = [];
  }
  const fromModules = (doc.project.modules ?? []).flatMap((m) => {
    const entry = (m as { entry?: unknown }).entry;
    return typeof entry === 'string' && isScriptPath(entry) ? [entry] : [];
  });
  const now = store.getState();
  const saved = now.savedDoc?.files ?? {};
  const current = now.doc?.files ?? {};
  // excluído no documento (estava lido e saiu) não aparece; o resto, disco + módulos + criados
  const all = new Set([...disk, ...fromModules, ...Object.keys(current)]);
  for (const p of Object.keys(saved)) if (!(p in current)) all.delete(p);
  return [...all].sort();
}

/** Lê o texto dos scripts `paths` (padrão: todos de `listScripts`) que o documento ainda não tem. */
export async function loadScripts(store: EditorStore, paths?: readonly string[]): Promise<LoadFilesReport> {
  const session = sessionOf(store);
  const report: LoadFilesReport = { loaded: [], failed: [] };
  if (!store.getState().doc) return report;
  const wanted = paths ?? (await listScripts(store));
  await Promise.all(
    wanted.map(async (path) => {
      if (!isScriptPath(path)) {
        report.failed.push({ id: path, error: `"${path}" não é um caminho de script.` });
        return;
      }
      const st = store.getState();
      if (path in (st.doc?.files ?? {})) {
        report.loaded.push(path);
        return;
      }
      // lido e excluído no documento (ainda não gravado): não volta
      if (st.savedDoc && path in st.savedDoc.files) return;
      try {
        const text = await readOnce(session, path);
        if (!alive(store, session)) return;
        if (text === null) throw new Error(`${path} não foi encontrado.`);
        if (!store.getState().hydrateFiles({ [path]: text }, session.epoch)) throw new Error(`${path}: não carregou.`);
        report.loaded.push(path);
      } catch (e) {
        if (!alive(store, session)) return;
        const error = `Não foi possível ler o script ${path}: ${(e as Error).message}`;
        report.failed.push({ id: path, error });
        store.getState().notify('error', error);
      }
    }),
  );
  if (!alive(store, session)) return { loaded: [], failed: [], cancelled: true };
  return report;
}
