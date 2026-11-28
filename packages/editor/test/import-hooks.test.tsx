/**
 * Os GANCHOS da I2 (F7) e o que fica atrás deles, provados ISOLADAMENTE enquanto a F5 fecha (os arquivos dos outros
 * donos não mudam nesta rodada — editor/CONTRACT.md, seção I2, "Pedidos"):
 *
 * - pedidos 2–4: os trechos exatos acham as âncoras nos arquivos DE HOJE (`app/extensions.tsx`,
 *   `commands-ui/builtin.ts`, `app/backstage/Backstage.tsx`), entram uma vez só e falham alto se a âncora sumir (o
 *   mesmo `applyHooks` que o build dos roteiros no Edge usa); a sobreposição NÃO é recolhida enquanto o arquivo de
 *   gancho (`src/import/import.overlay.tsx`) não existir;
 * - os comandos `import.pptx`, `import.reimport` e `import.report` registrados como o `import.meta.glob` faria com o
 *   arquivo pedido (`commands-ui/import.commands.ts`): rótulos, quando habilitam, o que fazem;
 * - os pedaços do Backstage (`ImportButton`, `ImportNavItems`): o botão abre a janela; os itens da coluna só aparecem
 *   em projeto importado (Reimportar só "em migração").
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs } from '../src/app/extensions.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createRawDevSource } from '../src/io/dev-source.ts';
import { patchIoView } from '../src/io/view.ts';
import { ImportButton, ImportNavItems } from '../src/import/backstage.tsx';
import { COMMANDS, IMPORT_PPTX, IMPORT_REIMPORT, IMPORT_REPORT } from '../src/import/commands.ts';
import { memoryOriginalsStore } from '../src/import/handles.ts';
import { IMPORT_OVERLAYS } from '../src/import/overlays.tsx';
import { setImportDeps } from '../src/import/run.ts';
import { importStore, patchImport } from '../src/import/state.ts';
import { I2_HOOKS, applyHooks } from '../e2e/F7-I2-hooks.ts';
import { REPO_ROOT, fixtureProject, seqUlid } from './support.ts';

const EDITOR = join(REPO_ROOT, 'packages', 'editor');

afterEach(() => cleanup());

/** Store com a fixture aberta; `imported` põe um `project.import` sintético; `migrating` = estado do `editor.json`. */
function storeWith(opts: { imported: boolean; migrating: boolean }): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  const { project, sections } = fixtureProject();
  if (opts.imported)
    project.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ chapter: project.chapters[0]?.id as never, file: 'Jogo Sintetico.pptx', bytes: 1234 }],
    };
  store.getState().open(createDoc(project, sections), 'teste');
  patchIoView(store, { migrating: opts.migrating });
  return store;
}

/**
 * Registro do app: com o gancho aplicado (W14, `commands-ui/import.commands.ts`) os comandos já vêm dele; antes,
 * entravam como extras (dois reais com o mesmo ID = erro).
 */
function appRegistry(): ReturnType<typeof createRegistry> {
  const plain = createRegistry();
  const real = plain.get(IMPORT_PPTX);
  return real && !real.pending ? plain : createRegistry(COMMANDS);
}

/** Servidor que não responde nada (o fluxo para mostrando o erro — sem rede de verdade). */
const offline: typeof fetch = async () => new Response('nada aqui', { status: 404 });

describe('Ganchos pedidos (I2) — os trechos exatos nos arquivos de hoje', () => {
  it('a sobreposição só entra pelo gancho (pedido 2): o editor de hoje não a recolhe; IDs sem colisão', () => {
    const hooked = existsSync(join(EDITOR, 'src', 'import', 'import.overlay.tsx'));
    const today = overlayDefs().map((d) => d.id);
    expect(IMPORT_OVERLAYS.map((d) => d.id)).toEqual(['import.report', 'import.window', 'import.drop', 'import.hook']);
    for (const d of IMPORT_OVERLAYS) expect(today.includes(d.id), d.id).toBe(hooked);
    if (!hooked) {
      const all = [...today, ...IMPORT_OVERLAYS.map((d) => d.id)];
      expect(new Set(all).size).toBe(all.length);
    }
    // o trecho do roteiro põe o módulo no resultado do glob (sem duplicar se o arquivo de verdade existir)
    const file = 'src/app/extensions.tsx';
    const out = applyHooks(file, readFileSync(join(EDITOR, file), 'utf8'));
    expect(out).toContain("import { IMPORT_OVERLAYS as __i2Overlays } from '../import/overlays.tsx';");
    expect(out).toContain("if (!('../import/import.overlay.tsx' in modules))");
  });

  it('cada trecho acha a âncora, entra no lugar certo, uma vez só; âncora sumida = erro alto', () => {
    const files = [...new Set(I2_HOOKS.map((h) => h.file))];
    expect(files.sort()).toEqual([
      'src/app/backstage/Backstage.tsx',
      'src/app/extensions.tsx',
      'src/commands-ui/builtin.ts',
    ]);
    for (const file of files) {
      const code = readFileSync(join(EDITOR, file), 'utf8').replace(/\r\n/g, '\n');
      const out = applyHooks(file, code);
      for (const h of I2_HOOKS.filter((x) => x.file === file)) {
        const at = out.indexOf(h.insert);
        expect(at, `${file}: ${h.insert.trim().slice(0, 50)}`).toBeGreaterThanOrEqual(0);
        // logo depois (ou logo antes) da âncora, e a âncora continua lá
        const anchorAt = out.indexOf(h.anchor);
        expect(anchorAt).toBeGreaterThanOrEqual(0);
        if (h.where === 'after') expect(at).toBe(anchorAt + h.anchor.length);
        else expect(at + h.insert.length).toBe(anchorAt);
      }
      // o que já foi aplicado de verdade não entra de novo (os do Backstage têm marca)
      if (file.endsWith('Backstage.tsx')) {
        expect(applyHooks(file, out)).toBe(out);
        expect(out.split('<ImportButton />').length - 1).toBe(1);
        expect(out.split('<ImportNavItems').length - 1).toBe(1);
      }
      expect(() => applyHooks(file, '// arquivo reescrito sem as âncoras\n')).toThrow(/âncora sumiu/);
    }
  });

  it('o Backstage com os ganchos: "Importar do PowerPoint…" ao lado de "Abrir pasta…"; os itens antes do Publicar', () => {
    const file = 'src/app/backstage/Backstage.tsx';
    const out = applyHooks(file, readFileSync(join(EDITOR, file), 'utf8'));
    const openFolder = out.indexOf('          Abrir pasta…\n        </Button>');
    expect(openFolder).toBeGreaterThan(0);
    const button = out.indexOf('<ImportButton />');
    expect(button).toBeGreaterThan(openFolder);
    // dentro do mesmo bloco de ações (antes de fechar o `<div>` das ações)
    expect(out.slice(openFolder, button)).not.toContain('</div>');
    const nav = out.indexOf('<ImportNavItems');
    expect(nav).toBeGreaterThan(out.indexOf("'backstage-conclude'"));
    expect(nav).toBeLessThan(out.indexOf("'Publicar',"));
    expect(out).toContain("import { ImportButton, ImportNavItems } from '../../import/backstage.tsx';");
  });
});

describe('Comandos da importação (o arquivo pedido `commands-ui/import.commands.ts`)', () => {
  it('registrados como o registro recolheria: rótulos pt-BR, sem número de tarefa', () => {
    const reg = appRegistry();
    expect(reg.get(IMPORT_PPTX)?.label).toBe('Importar do PowerPoint…');
    expect(reg.get(IMPORT_REIMPORT)?.label).toBe('Reimportar do PowerPoint');
    expect(reg.get(IMPORT_REPORT)?.label).toBe('Relatório da importação');
    for (const c of COMMANDS) {
      expect(c.pending).toBeUndefined();
      expect(`${c.label} ${c.tip ?? ''}`).not.toMatch(/\b(I1|I2|F7|PLANO|CONTRACT)\b/);
    }
    // a pesquisa ("Diga-me o que você deseja fazer") acha a importação
    expect(reg.search('powerpoint').map((c) => c.id)).toEqual(expect.arrayContaining([IMPORT_PPTX, IMPORT_REIMPORT]));
  });

  it('Importar abre a janela (com ou sem projeto); fica desligado enquanto uma importação roda', () => {
    const reg = appRegistry();
    const store = createEditorStore({ newUlid: seqUlid() });
    const env: EditorEnv = { store, source: null, assets: null };
    expect(reg.isEnabled(reg.get(IMPORT_PPTX)!, env)).toBe(true);
    expect(reg.isEnabled(reg.get(IMPORT_REIMPORT)!, env)).toBe(false);
    expect(reg.isEnabled(reg.get(IMPORT_REPORT)!, env)).toBe(false);
    expect(reg.run(IMPORT_PPTX, env)).toBe(true);
    expect(importStore(store).getState().phase).toBe('choose');
    patchImport(store, { phase: 'running' });
    expect(reg.isEnabled(reg.get(IMPORT_PPTX)!, env)).toBe(false);
    expect(reg.run(IMPORT_PPTX, env)).toBe(false);
  });

  it('Reimportar só em projeto importado, "em migração", da pasta de projetos; Relatório em qualquer importado', () => {
    const reg = appRegistry();
    const dev = createRawDevSource('local', 'jogo', offline);
    const migrating = storeWith({ imported: true, migrating: true });
    const owned = storeWith({ imported: true, migrating: false });
    const plain = storeWith({ imported: false, migrating: false });
    const enabled = (store: EditorStore, id: string, source: EditorEnv['source'] = dev): boolean =>
      reg.isEnabled(reg.get(id)!, { store, source, assets: null });
    expect(enabled(migrating, IMPORT_REIMPORT)).toBe(true);
    expect(enabled(migrating, IMPORT_REIMPORT, null)).toBe(false); // pasta do computador: não
    expect(enabled(owned, IMPORT_REIMPORT)).toBe(false);
    expect(enabled(plain, IMPORT_REIMPORT)).toBe(false);
    expect(enabled(migrating, IMPORT_REPORT)).toBe(true);
    expect(enabled(owned, IMPORT_REPORT)).toBe(true);
    expect(enabled(plain, IMPORT_REPORT)).toBe(false);
  });
});

describe('Pedaços do Backstage (atrás do pedido 4)', () => {
  function mount(store: EditorStore, ui: ReactNode, source: EditorEnv['source'] = null): EditorEnv {
    const env: EditorEnv = { store, source, assets: null };
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={env}>{ui}</EditorEnvProvider>
      </FluentProvider>,
    );
    return env;
  }

  it('"Importar do PowerPoint…" abre a janela de importação', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    mount(store, <ImportButton />);
    const b = screen.getByTestId('backstage-import');
    expect(b.textContent).toBe('Importar do PowerPoint…');
    act(() => void fireEvent.click(b));
    expect(importStore(store).getState().phase).toBe('choose');
    expect(importStore(store).getState().mode).toBe('new');
  });

  it('itens da coluna: só em projeto importado; Reimportar só "em migração" (e fecha o Backstage ao clicar)', async () => {
    mount(storeWith({ imported: false, migrating: false }), <ImportNavItems className="x" />);
    expect(screen.queryByTestId('backstage-import-report')).toBeNull();
    cleanup();
    mount(storeWith({ imported: true, migrating: false }), <ImportNavItems className="x" />);
    expect(screen.queryByTestId('backstage-reimport')).toBeNull();
    expect(screen.getByTestId('backstage-import-report').textContent).toBe('Relatório da importação');
    cleanup();
    const store = storeWith({ imported: true, migrating: true });
    setImportDeps(store, { fetcher: offline, originals: memoryOriginalsStore() });
    let closed = 0;
    mount(
      store,
      <ImportNavItems className="x" onClose={() => closed++} />,
      createRawDevSource('local', 'jogo', offline),
    );
    const re = screen.getByTestId('backstage-reimport');
    expect(re.textContent).toBe('Reimportar do PowerPoint');
    act(() => void fireEvent.click(re));
    expect(closed).toBe(1);
    // o servidor (falso) não sabe do projeto: o fluxo para mostrando o motivo, sem gravar nada
    await waitFor(() => expect(importStore(store).getState().phase).toBe('failed'));
    expect(importStore(store).getState().message).toMatch(/não foi possível ler o projeto \(404\)/);
  });
});
