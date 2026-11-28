// @vitest-environment node
/**
 * CONFIANÇA por projeto (L10 (g) — `src/code/trust.ts`; F6_DESENHO §D7.6): a resposta fica no NAVEGADOR (nunca no
 * projeto), por localização + ID + `uid`; perguntar só com scripts e sem resposta; o 1º script criado AQUI conta como
 * confiança, mas não desfaz um "não confiar"; a resposta dada antes da 1ª gravação passa para o `uid` que ela cria.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  isProjectTrusted,
  projectHasScripts,
  projectTrustKey,
  setTrust,
  setTrustStorage,
  trustAnswer,
  trustCreatedHere,
  trustKey,
  trustQuestionNeeded,
  TRUST_STORAGE_KEY,
} from '../src/code/trust.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { beginSession, sessionOf } from '../src/io/session.ts';
import { fakeClock, fixtureProject, fixtureSource, seqUlid } from './support.ts';

let mem: Map<string, string>;
beforeEach(() => {
  mem = new Map();
  setTrustStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
});
afterEach(() => setTrustStorage(null));

function open(withScripts: boolean): EditorStore {
  const { project, sections } = fixtureProject();
  if (withScripts) project.modules = [...(project.modules ?? []), { id: 'heli', entry: 'scripts/heli.ts' }];
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
  const epoch = store.getState().beginOpen();
  beginSession(store, fixtureSource(), epoch);
  store.getState().open(createDoc(project, sections), 'minimal', epoch);
  return store;
}

describe('confiança por projeto', () => {
  it('sem scripts: nada a perguntar (confiável); com scripts: pergunta até responder; resposta no navegador', () => {
    const plain = open(false);
    expect(projectHasScripts(plain.getState().doc)).toBe(false);
    expect(trustQuestionNeeded(plain)).toBe(false);
    expect(isProjectTrusted(plain)).toBe(true);

    const s = open(true);
    const key = projectTrustKey(s)!;
    expect(key).toBe(trustKey(sessionOf(s).source!.key, s.getState().doc!.project.id, null));
    expect(trustQuestionNeeded(s)).toBe(true);
    expect(isProjectTrusted(s)).toBe(false);
    setTrust(key, 'distrusted');
    expect(trustQuestionNeeded(s)).toBe(false);
    expect(isProjectTrusted(s)).toBe(false);
    expect(JSON.parse(mem.get(TRUST_STORAGE_KEY)!)[key].a).toBe('distrusted');
    // o 1º script criado aqui NÃO desfaz um "não confiar"
    trustCreatedHere(s);
    expect(isProjectTrusted(s)).toBe(false);
    setTrust(key, 'trusted');
    expect(isProjectTrusted(s)).toBe(true);
    // nada vai para o PROJETO
    expect(JSON.stringify(s.getState().doc!.project)).not.toMatch(/trust/);
  });

  it('o 1º script criado AQUI = confiança; a resposta antes da 1ª gravação vale para o uid que ela cria', () => {
    const s = open(false);
    trustCreatedHere(s);
    const bare = projectTrustKey(s)!;
    expect(trustAnswer(bare)).toBe('trusted');
    // a 1ª gravação cria o editor.json com o uid: a chave muda, a confiança dada NESTA página acompanha
    sessionOf(s).meta = { editedBy: 'novelo-editor', version: 1, uid: '01JUIDTESTE0000000000000000', state: 'owned' };
    const withUid = projectTrustKey(s)!;
    expect(withUid).not.toBe(bare);
    expect(trustAnswer(withUid)).toBe('trusted');
    // outra página (sem a resposta na memória) lê do navegador a chave com o uid
    expect(JSON.parse(mem.get(TRUST_STORAGE_KEY)!)[withUid].a).toBe('trusted');
  });

  it('um projeto RECEBIDO (outro uid no mesmo lugar) não herda a confiança', () => {
    const s = open(true);
    sessionOf(s).meta = { editedBy: 'novelo-editor', version: 1, uid: 'UID-DO-ERICK', state: 'owned' };
    setTrust(projectTrustKey(s)!, 'trusted');
    sessionOf(s).meta = { editedBy: 'novelo-editor', version: 1, uid: 'UID-DE-OUTRO-PC', state: 'owned' };
    expect(isProjectTrusted(s)).toBe(false);
    expect(trustQuestionNeeded(s)).toBe(true);
  });
});
