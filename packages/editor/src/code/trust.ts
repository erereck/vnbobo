/**
 * CONFIANÇA POR PROJETO (dono: L10 — PLANO_F6 L10 (g); F6_DESENHO §D7.6; pergunta 4 do PLANO, padrão): um projeto
 * com scripts que não foi criado NESTE navegador pergunta UMA vez "Este projeto tem scripts…". Sem confiança:
 *
 * - os minigames de script viram o cartão Vencer/Perder/Pular na prévia (nenhum `import()` de script);
 * - o Editor de Scripts abre só para LER;
 * - a rota do servidor local não empacota nem confere (`dev/scripts-route.ts` exige `trusted: true`).
 *
 * QUANDO pergunta: na hora em que os scripts IMPORTAM — ao abrir o Editor de Scripts e depois de uma prévia em que um
 * minigame de script virou cartão por falta da resposta (`requestTrustQuestion`). Nunca ao abrir o projeto: uma
 * janela modal na abertura travaria quem só quer editar slides (e todo projeto de exemplo com script).
 *
 * A resposta fica no NAVEGADOR (`localStorage`), nunca no projeto: um projeto recebido não traz a confiança de
 * quem o mandou. Chave = a localização da fonte (`dev:local/<id>`, `dir:<nome>`…) + o ID do projeto + o `uid` do
 * `editor.json` (vazio antes da 1ª gravação; a confiança dada nesta página passa para o `uid` que a 1ª gravação
 * cria). Criar um script pelo editor (Novo Script) conta como confiança (o código é seu).
 */
import type { EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { sessionOf } from '../io/session.ts';

export type TrustAnswer = 'trusted' | 'distrusted';

/** Chave do `localStorage`. */
export const TRUST_STORAGE_KEY = 'novelo.scripts.trust.v1';

interface TrustRecord {
  readonly a: TrustAnswer;
  /** Quando (ms). */
  readonly t: number;
}

/** Armazenamento (troca nos testes). */
export interface TrustStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

let storage: TrustStorage | null = null;
const memory = new Map<string, string>();
const memoryStorage: TrustStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
};

function store(): TrustStorage {
  if (storage) return storage;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // navegador sem armazenamento (modo privado restrito): só na memória desta página
  }
  return memoryStorage;
}

/** Testes: outro armazenamento (`null` = o do navegador). */
export function setTrustStorage(s: TrustStorage | null): void {
  storage = s;
  given.clear();
  asked.clear();
  notify();
}

function readAll(): Record<string, TrustRecord> {
  try {
    const raw = store().getItem(TRUST_STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, TrustRecord>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, TrustRecord>): void {
  try {
    store().setItem(TRUST_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // sem espaço/armazenamento: vale só nesta página (a memória abaixo)
  }
}

/** Respostas dadas NESTA página (valem mesmo sem `localStorage`; e migram para o `uid` da 1ª gravação). */
const given = new Map<string, TrustAnswer>();
const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version++;
  for (const fn of [...listeners]) fn();
}

/** Avisa quando alguma confiança muda (devolve o cancelamento). */
export function subscribeTrust(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Versão (muda a cada resposta) — para `useSyncExternalStore`. */
export function trustVersion(): number {
  return version;
}

/** A chave de confiança de um projeto (localização + ID + `uid`). */
export function trustKey(location: string, projectId: string, uid: string | null | undefined): string {
  return `${location}|${projectId}|${uid ?? ''}`;
}

/** A chave do projeto aberto no store (`null` sem projeto/fonte). */
export function projectTrustKey(store: EditorStore): string | null {
  const doc = store.getState().doc;
  const session = sessionOf(store);
  if (!doc || !session.source) return null;
  return trustKey(session.source.key, doc.project.id, session.meta?.uid);
}

/** A resposta guardada para a chave (`null` = nunca perguntado). */
export function trustAnswer(key: string): TrustAnswer | null {
  const now = given.get(key);
  if (now) return now;
  const rec = readAll()[key];
  if (rec && (rec.a === 'trusted' || rec.a === 'distrusted')) return rec.a;
  // a 1ª gravação criou o `uid`: a resposta dada NESTA página ao projeto sem `uid` vale para ele
  const bare = key.replace(/\|[^|]*$/, '|');
  if (bare !== key) {
    const before = given.get(bare);
    if (before) {
      setTrust(key, before);
      return before;
    }
  }
  return null;
}

/** Guarda a resposta (navegador + página). */
export function setTrust(key: string, answer: TrustAnswer): void {
  given.set(key, answer);
  const all = readAll();
  all[key] = { a: answer, t: Date.now() };
  writeAll(all);
  notify();
}

/** O projeto tem scripts (módulo de script ou arquivo em `scripts/` lido)? */
export function projectHasScripts(doc: Pick<EditorDoc, 'project' | 'files'> | null): boolean {
  if (!doc) return false;
  if ((doc.project.modules ?? []).some((m) => typeof m.entry === 'string' && m.entry.startsWith('scripts/')))
    return true;
  return Object.keys(doc.files).some((p) => !p.endsWith('.d.ts'));
}

/** O projeto aberto tem a confiança deste navegador? (Sem scripts = nada a confiar: `true`.) */
export function isProjectTrusted(store: EditorStore): boolean {
  const doc = store.getState().doc;
  if (!doc) return false;
  const key = projectTrustKey(store);
  if (!key) return false;
  const a = trustAnswer(key);
  if (a) return a === 'trusted';
  return !projectHasScripts(doc);
}

/** A pergunta "Este projeto tem scripts…" deve aparecer agora (scripts e nenhuma resposta guardada)? */
export function trustQuestionNeeded(store: EditorStore): boolean {
  const doc = store.getState().doc;
  const key = projectTrustKey(store);
  return !!doc && !!key && projectHasScripts(doc) && trustAnswer(key) === null;
}

/** Pedidos de pergunta desta página (chaves de projeto): a prévia pede depois de mostrar um cartão no lugar do script. */
const asked = new Set<string>();

/** A prévia (ou outra parte) pede a pergunta para o projeto aberto (só se ainda não há resposta). */
export function requestTrustQuestion(store: EditorStore): void {
  const key = projectTrustKey(store);
  if (!key || trustAnswer(key) !== null || asked.has(key)) return;
  asked.add(key);
  notify();
}

/** Alguém pediu a pergunta para esta chave (e ela ainda não foi respondida)? */
export function trustQuestionRequested(key: string): boolean {
  return asked.has(key) && trustAnswer(key) === null;
}

/**
 * O autor criou o 1º script AQUI (Novo Script num projeto sem scripts): o projeto passa a ter a confiança deste
 * navegador. Uma resposta já dada (inclusive "não confiar") não muda.
 */
export function trustCreatedHere(store: EditorStore): void {
  const key = projectTrustKey(store);
  if (key && trustAnswer(key) === null) setTrust(key, 'trusted');
}
