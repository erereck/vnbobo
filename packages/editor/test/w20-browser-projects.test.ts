// @vitest-environment node
/**
 * W20 — PROJETOS NESTE NAVEGADOR (`src/io/browser-projects.ts`) sobre um OPFS FALSO: criar (modelo, `editor.json`
 * `owned`, ID pelo título sem repetir), listar (título, slides, estado, "danificado" visível), abrir (chave `nav:<id>`,
 * fontes do site), renomear (só o título; ID e pasta ficam), excluir (pasta + diário) e a cota em mensagem clara.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setHostModeForTests } from '../src/app/host.ts';
import {
  BROWSER_PROJECTS_DIR,
  browserIdOf,
  createBrowserProject,
  deleteBrowserProject,
  formatStorage,
  listBrowserProjects,
  openBrowserProject,
  QUOTA_TEXT,
  quotaFriendly,
  renameBrowserProjectFile,
  setBrowserRootForTests,
} from '../src/io/browser-projects.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { asHandle, emptyRoot, type FakeDir } from './w20-fake-dir.ts';

let root: FakeDir;
let n = 0;
const ulid = (): string => `01J${String(++n).padStart(23, '0')}`;
const dec = new TextDecoder();

const fileText = (dir: FakeDir, path: string): string | null => {
  let cur = dir.entries;
  const parts = path.split('/');
  for (const p of parts.slice(0, -1)) {
    const x = cur.get(p);
    if (!x || x.kind !== 'directory') return null;
    cur = x.entries;
  }
  const f = cur.get(parts.at(-1)!);
  return f && f.kind === 'file' ? dec.decode(f.data) : null;
};

beforeEach(() => {
  root = emptyRoot();
  setBrowserRootForTests(asHandle(root));
  setHostModeForTests('site');
});
afterEach(() => {
  setBrowserRootForTests(null);
  setHostModeForTests('server');
});

describe('W20 — Projetos neste navegador', () => {
  it('criar: pasta vnbobo-projetos/<id> com o modelo e editor.json owned; o 2º com o mesmo nome ganha outro ID', async () => {
    const a = await createBrowserProject('novela-visual', 'Minha novela', { newUlid: ulid });
    const b = await createBrowserProject('em-branco', 'Minha novela', { newUlid: ulid });
    expect(a.id).toBe('minha-novela');
    expect(b.id).not.toBe(a.id);
    expect(a.source.key).toBe('nav:minha-novela');
    expect(browserIdOf(a.source)).toBe('minha-novela');
    const meta = JSON.parse(fileText(root, `${BROWSER_PROJECTS_DIR}/minha-novela/editor.json`) ?? '{}') as {
      state?: string;
    };
    expect(meta.state).toBe('owned');
    const list = await listBrowserProjects();
    expect(list.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    const nv = list.find((p) => p.id === a.id)!;
    expect(nv.title).toBe('Minha novela');
    expect(nv.slides).toBeGreaterThan(1);
    expect(nv.state).toBe('owned');
    expect(nv.uid).toMatch(/^01J/);
    expect(nv.bytes).toBeGreaterThan(100);
  });

  it('abrir: a fonte do projeto abre no editor (fontes do site, rótulo "neste navegador")', async () => {
    const a = await createBrowserProject('novela-visual', 'Jogo A', { newUlid: ulid });
    const src = await openBrowserProject(a.id);
    expect(src).not.toBeNull();
    expect(src!.label).toContain('neste navegador');
    const store = createEditorStore();
    const r = await openProjectInto(store, src!);
    expect(r.ok).toBe(true);
    expect(store.getState().doc?.project.title).toBe('Jogo A');
    expect(await openBrowserProject('nao-existe')).toBeNull();
    expect(await openBrowserProject('../fora')).toBeNull();
  });

  it('pasta sem project.json legível aparece como danificada (nunca some calada)', async () => {
    const projects = (await asHandle(root).getDirectoryHandle(BROWSER_PROJECTS_DIR, {
      create: true,
    })) as unknown as FakeDir;
    await projects.getDirectoryHandle('quebrado', { create: true });
    const list = await listBrowserProjects();
    expect(list.find((p) => p.id === 'quebrado')?.damaged).toBe(true);
  });

  it('renomear muda só o título (o ID e a pasta ficam); excluir apaga a pasta', async () => {
    const a = await createBrowserProject('novela-visual', 'Antes', { newUlid: ulid });
    await renameBrowserProjectFile(a.id, 'Depois');
    const p = JSON.parse(fileText(root, `${BROWSER_PROJECTS_DIR}/${a.id}/project.json`) ?? '{}') as {
      id: string;
      title: string;
    };
    expect(p.title).toBe('Depois');
    expect(p.id).toBe(a.id);
    await expect(renameBrowserProjectFile(a.id, '  ')).rejects.toThrow();
    const info = (await listBrowserProjects()).find((x) => x.id === a.id)!;
    await deleteBrowserProject(info);
    expect((await listBrowserProjects()).some((x) => x.id === a.id)).toBe(false);
  });

  it('cota estourada vira a mensagem clara; tamanhos em pt-BR', () => {
    expect(quotaFriendly(Object.assign(new Error('x'), { name: 'QuotaExceededError' })).message).toBe(QUOTA_TEXT);
    expect(quotaFriendly(new Error('outra')).message).toBe('outra');
    expect(formatStorage(12_300_000)).toBe('12,3 MB');
    expect(formatStorage(40e9)).toBe('40 GB');
  });
});
