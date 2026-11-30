/**
 * Lado do NAVEGADOR da rota dos scripts (dono: L10 — contrato em `protocol.ts`, servidor em `dev/scripts-route.ts`).
 * Toda escrita leva o cabeçalho do editor (`X-VNbobo-Editor: 1` — a guarda do servidor). Sem servidor local (editor
 * aberto só no navegador, fonte de pasta) as funções devolvem `null`/vazio: o Editor de Scripts continua lendo e
 * editando, sem tipos do TS nem prévia de scripts.
 */
import type { EditorDoc } from '../doc/model.ts';
import { isAuthorScript } from './paths.ts';
import {
  SCRIPTS_API,
  type BundleReply,
  type BundleRequest,
  type CheckReply,
  type CheckRequest,
  type ScriptModuleRef,
  type ScriptsStatus,
  type TypesReply,
  type VbaListReply,
  type VbaMacroReply,
  type WatchReply,
} from './protocol.ts';
import { serverFetch } from '../app/host.ts';

const WRITE_HEADERS = { 'content-type': 'application/json', 'X-VNbobo-Editor': '1' };

/** O `fetch` usado (testes trocam). */
let fetcher: typeof fetch = serverFetch;

export function setScriptsFetch(f: typeof fetch | null): void {
  fetcher = f ?? serverFetch;
}

async function failure(r: Response): Promise<Error> {
  let text = '';
  try {
    text = (await r.text()).slice(0, 400);
  } catch {
    // sem corpo
  }
  return new Error(text || `A rota dos scripts respondeu ${r.status}.`);
}

/** Os módulos de script do projeto (`entry` em `scripts/`). */
export function scriptModuleRefs(doc: Pick<EditorDoc, 'project'>): ScriptModuleRef[] {
  return (doc.project.modules ?? []).flatMap((m) =>
    typeof m.entry === 'string' && m.entry.startsWith('scripts/') ? [{ id: m.id, entry: m.entry }] : [],
  );
}

/** Os scripts do AUTOR no documento (sem os tipos gerados). */
export function authorScriptFiles(doc: Pick<EditorDoc, 'files'>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, t] of Object.entries(doc.files)) if (isAuthorScript(p)) out[p] = t;
  return out;
}

let statusCache: Promise<ScriptsStatus | null> | null = null;

/** O que o servidor oferece (`null` = sem servidor local / rota velha). Lembrado na página. */
export function scriptsStatus(force = false): Promise<ScriptsStatus | null> {
  if (!statusCache || force) {
    statusCache = (async () => {
      try {
        const r = await fetcher(`${SCRIPTS_API}/status`);
        if (!r.ok) return null;
        const s = (await r.json()) as Partial<ScriptsStatus>;
        return s.ready === true ? (s as ScriptsStatus) : null;
      } catch {
        return null;
      }
    })();
  }
  return statusCache;
}

/** Empacota (para a prévia) — exige a confiança (o servidor confere `trusted`). */
export async function bundleScripts(req: BundleRequest, signal?: AbortSignal): Promise<BundleReply> {
  const r = await fetcher(`${SCRIPTS_API}/bundle`, {
    method: 'POST',
    headers: WRITE_HEADERS,
    body: JSON.stringify(req),
    ...(signal ? { signal } : {}),
  });
  if (!r.ok) throw await failure(r);
  return (await r.json()) as BundleReply;
}

/** Erros de tipo/sintaxe (e do empacotador, com `bundle`). */
export async function checkScripts(req: CheckRequest, signal?: AbortSignal): Promise<CheckReply> {
  const r = await fetcher(`${SCRIPTS_API}/check`, {
    method: 'POST',
    headers: WRITE_HEADERS,
    body: JSON.stringify(req),
    ...(signal ? { signal } : {}),
  });
  if (!r.ok) throw await failure(r);
  return (await r.json()) as CheckReply;
}

/** (Re)grava os tipos gerados em `scripts/` de um projeto do servidor (só os velhos). `null` = não deu. */
export async function writeTypes(root: string, id: string): Promise<TypesReply | null> {
  try {
    const r = await fetcher(`${SCRIPTS_API}/types/${root}/${id}`, {
      method: 'POST',
      headers: WRITE_HEADERS,
      body: '{}',
    });
    return r.ok ? ((await r.json()) as TypesReply) : null;
  } catch {
    return null;
  }
}

/** Uma espera longa por mudanças em `scripts/` (`since` < 0 = só a posição). */
export async function watchScripts(
  root: string,
  id: string,
  since: number,
  signal?: AbortSignal,
): Promise<WatchReply | null> {
  const q = since >= 0 ? `?since=${since}` : '';
  // a espera longa só responde ao próprio editor (a guarda de gravação — W15, achado de segurança da AC1)
  const headers = { 'X-VNbobo-Editor': '1' };
  const r = await fetcher(`${SCRIPTS_API}/watch/${root}/${id}${q}`, signal ? { signal, headers } : { headers });
  return r.ok ? ((await r.json()) as WatchReply) : null;
}

/** A Referência VBA (`import/vba/**`) de um projeto do servidor. */
export async function vbaFiles(root: string, id: string): Promise<string[]> {
  try {
    const r = await fetcher(`${SCRIPTS_API}/vba/${root}/${id}`);
    return r.ok ? [...((await r.json()) as VbaListReply).files] : [];
  } catch {
    return [];
  }
}

/** O texto de um arquivo VBA (só leitura). */
export async function vbaText(root: string, id: string, path: string): Promise<string | null> {
  try {
    const r = await fetcher(`${SCRIPTS_API}/vba/${root}/${id}/${path.split('/').map(encodeURIComponent).join('/')}`);
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

/** O `Sub`/`Function` de uma macro na Referência VBA (o capítulo do slide primeiro). */
export async function vbaMacro(
  root: string,
  id: string,
  macro: string,
  chapter?: string,
): Promise<VbaMacroReply | null> {
  try {
    const q = new URLSearchParams({ macro, ...(chapter ? { chapter } : {}) });
    const r = await fetcher(`${SCRIPTS_API}/vba/${root}/${id}?${q.toString()}`);
    return r.ok ? ((await r.json()) as VbaMacroReply) : null;
  } catch {
    return null;
  }
}
