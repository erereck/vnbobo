// @vitest-environment node
/**
 * L11 — o PUBLICAR respeita a confiança (PLANO_F6 regra 3: "projeto sem confiança não é empacotado pelo editor";
 * achado do verificador da L11: o projeto do Heli aberto num navegador NOVO era empacotado e publicado com o
 * `scripts/heli.js` sem pergunta nenhuma). Agora (`publish/flow.ts`, passo 0 do `preparePublish` — o mesmo começo do
 * "Só gerar a pasta" e do "Publicar agora" da F7): com scripts e sem resposta, a pergunta "Este projeto tem scripts"
 * aparece e o Publicar ESPERA; "Não confiar" (ou a resposta guardada) = nada gravado, empacotado nem publicado, com o
 * motivo; "Confiar" = segue. Sem scripts, nada muda.
 */
import type { Project, SectionFile } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectTrustKey, setTrust, setTrustStorage, trustQuestionRequested } from '../src/code/trust.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { beginSession } from '../src/io/session.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import type { ProjectSource } from '../src/io/source.ts';
import type { PublishClient } from '../src/publish/client.ts';
import { PUBLISH_UNTRUSTED, publishProject, publishView, setPublishClient } from '../src/publish/flow.ts';
import type { PublishResult } from '../src/publish/protocol.ts';
import { fixtureProject, seqUlid } from './support.ts';

let mem: Map<string, string>;
beforeEach(() => {
  mem = new Map();
  setTrustStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
});
afterEach(() => setTrustStorage(null));

const RESULT: PublishResult = {
  outDir: 'C:/sites/heli',
  builtAt: '2026-10-21T12:00:00.000Z',
  files: [{ path: 'index.html', size: 100 }],
  bytes: 100,
  ms: 10,
  timings: { total: 10 },
  notes: [],
  warnings: [],
  neutralized: [],
  allowed: [],
};

function fakeClient(): PublishClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async status() {
      calls.push('status');
      return { outDir: 'C:/sites/heli', built: false, readOnly: false, building: false };
    },
    async saves() {
      calls.push('saves');
      return {
        published: false,
        publishedVersion: 1,
        currentVersion: 1,
        removedSlides: 0,
        removedObjects: 0,
        removedVariables: [],
        affectsSaves: false,
        targetVersion: 1,
        needsBump: false,
        sample: { slides: [], objects: [] },
      };
    },
    async build(_t, onEvent) {
      calls.push('build');
      const done = { t: 'done' as const, result: RESULT };
      onEvent(done);
      return done;
    },
    async zip() {
      calls.push('zip');
      return { path: 'C:/sites/heli.zip', bytes: 1, files: 1, ms: 1 };
    },
    zipUrl: () => '/__vnbobo/publish/local/heli/zip',
    async open() {
      calls.push('open');
    },
    async serve() {
      calls.push('serve');
      return 'http://127.0.0.1:1/heli/';
    },
  };
}

/** O projeto "recebido" (do servidor local, `dev`) com ou sem um módulo de script; nada gravado ainda. */
function open(withScripts: boolean): {
  env: { store: EditorStore; source: ProjectSource };
  client: ReturnType<typeof fakeClient>;
} {
  const { project, sections } = fixtureProject();
  const p = project as Project;
  if (withScripts) p.modules = [...(p.modules ?? []), { id: 'heli', entry: 'scripts/heli.ts' }];
  const files: Record<string, string> = { 'project.json': JSON.stringify(p) };
  for (const s of sections as SectionFile[]) {
    const sec = p.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[sec.file] = JSON.stringify(s);
  }
  const src = createMemorySource({ key: 'heli', label: 'heli', files });
  const source = { ...src, kind: 'dev' as const, root: 'local' as const, id: 'heli' } as ProjectSource;
  const store = createEditorStore({ newUlid: seqUlid() });
  const epoch = store.getState().beginOpen();
  beginSession(store, source, epoch);
  store.getState().open(createDoc(p, sections as SectionFile[]), 'heli', epoch);
  const client = fakeClient();
  setPublishClient(store, client);
  return { env: { store, source }, client };
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

describe('Publicar × confiança dos scripts (regra 3 da F6)', () => {
  it('sem resposta: pergunta e ESPERA; "Não confiar" = nada gravado nem empacotado, com o motivo', async () => {
    const { env, client } = open(true);
    env.store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'não salvo' });
    const key = projectTrustKey(env.store)!;
    const running = publishProject(env);
    await tick();
    expect(trustQuestionRequested(key), 'a pergunta "Este projeto tem scripts" foi pedida').toBe(true);
    expect(client.calls, 'nada antes da resposta').toEqual([]);
    // a pergunta SOZINHA: a janela do Publicar sai da frente enquanto ela espera (duas modais empilhadas deixavam a
    // do Publicar escondida dos leitores de tela no Edge) e volta com a resposta
    expect(publishView(env.store.getState())).toMatchObject({ open: false, phase: 'saving' });
    expect(publishView(env.store.getState()).notes.join(' ')).toMatch(/responda se confia/);
    setTrust(key, 'distrusted');
    const v = await running;
    expect(v.open).toBe(true);
    expect(v.phase).toBe('failed');
    expect(v.message).toBe(PUBLISH_UNTRUSTED);
    expect(client.calls).toEqual([]);
    expect(env.store.getState().isDirty(), 'nem gravou').toBe(true);
    // a resposta guardada vale: o Publicar de novo para na hora, sem perguntar
    const again = await publishProject(env);
    expect(again.message).toBe(PUBLISH_UNTRUSTED);
    expect(client.calls).toEqual([]);
  });

  it('"Confiar neste projeto" = o Publicar segue (gravar, saves, build)', async () => {
    const { env, client } = open(true);
    const key = projectTrustKey(env.store)!;
    const running = publishProject(env);
    await tick();
    expect(client.calls).toEqual([]);
    setTrust(key, 'trusted');
    const v = await running;
    expect(v.phase).toBe('done');
    expect(client.calls.slice(0, 2)).toEqual(['saves', 'build']);
  });

  it('projeto SEM scripts (ou já confiável): nenhuma pergunta', async () => {
    const plain = open(false);
    const v = await publishProject(plain.env);
    expect(v.phase).toBe('done');
    expect(trustQuestionRequested(projectTrustKey(plain.env.store)!)).toBe(false);
    expect(plain.client.calls).toContain('build');

    const trusted = open(true);
    setTrust(projectTrustKey(trusted.env.store)!, 'trusted');
    const w = await publishProject(trusted.env);
    expect(w.phase).toBe('done');
    expect(trusted.client.calls).toContain('build');
  });
});
