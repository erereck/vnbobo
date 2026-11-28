/**
 * W17 (erick-02) — o texto digitado no Editor de Scripts (rascunho, ainda fora do documento) entra no DIÁRIO de
 * recuperação como as edições dos slides: 3 s parado (aqui 20 ms) → diário; "o navegador caiu" (store novo, mesmo
 * banco) → "Recuperar alterações não salvas?" com o script, e recuperar devolve o texto. Fixture SINTÉTICA `minimal`
 * com um módulo `heli` (nada dos jogos).
 */
import { describe, expect, it } from 'vitest';
import { setScriptDraft } from '../src/code/drafts.ts';
import { ensureAuthorScripts } from '../src/code/live.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemoryJournalStore } from '../src/io/journal.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { openProjectInto } from '../src/io/open.ts';
import { recoverJournal } from '../src/io/recovery.ts';
import { ioView } from '../src/io/view.ts';
import { tick } from './io-support.ts';
import { fixtureFiles, seqUlid } from './support.ts';

const PATH = 'scripts/heli.ts';
const HELI =
  "import type { ModuleContext } from 'vnbobo';\n" +
  "export default (ctx: ModuleContext) => ({ tick() { ctx.log('v1'); } });\n";

function files(): Record<string, string> {
  const f = fixtureFiles();
  const project = JSON.parse(f['project.json']!) as { modules?: unknown[] };
  project.modules = [...(project.modules ?? []), { id: 'heli', entry: PATH, title: 'Heli' }];
  return { ...f, 'project.json': JSON.stringify(project), [PATH]: HELI };
}

describe('W17 erick-02 — rascunho do Editor de Scripts no diário', () => {
  it('digitar sem salvar → diário → queda → recuperar devolve o script', async () => {
    const disk = files();
    const journal = createMemoryJournalStore();
    const src = () => createMemorySource({ key: 'w17', label: 'w17', files: disk });
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, src(), {
      journal,
      lock: false,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    await ensureAuthorScripts(store);
    expect(store.getState().doc!.files[PATH]).toBe(HELI);
    const typed = HELI + '// LINHA-NAO-SALVA\n';
    setScriptDraft(store, PATH, typed);
    // o documento continua o mesmo (o rascunho mora fora), mas o diário já tem o texto
    expect(store.getState().isDirty()).toBe(false);
    await tick(80);
    const entry = [...journal.entries.values()][0];
    expect(entry?.files?.[PATH]).toBe(typed);
    expect(disk[PATH]).toBe(HELI);

    // "PC desligou": store novo, mesmo banco (nada foi gravado)
    const again = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(again, src(), { journal, lock: false, autosave: false });
    expect(r.recovery).toBe('offered');
    expect(ioView(again.getState()).recovery).toBeTruthy();
    expect(await recoverJournal(again)).toBe(true);
    expect(again.getState().doc!.files[PATH]).toBe(typed);
    expect(again.getState().isDirty()).toBe(true);
  });

  it('rascunho igual ao documento (desfeito à mão): nada no diário', async () => {
    const journal = createMemoryJournalStore();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, createMemorySource({ key: 'w17b', label: 'w17b', files: files() }), {
      journal,
      lock: false,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    await ensureAuthorScripts(store);
    setScriptDraft(store, PATH, HELI + 'x');
    await tick(60);
    expect(journal.entries.size).toBe(1);
    setScriptDraft(store, PATH, HELI);
    await tick(60);
    expect(journal.entries.size).toBe(0);
  });
});
