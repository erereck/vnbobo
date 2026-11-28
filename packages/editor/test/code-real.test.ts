// @vitest-environment node
/**
 * L10 (l) — numa CÓPIA do SUB (`local/projects/subteste`, só na máquina do autor: `skipIf`; o `project.json`, as seções
 * e a Referência VBA COPIADOS para uma pasta temporária — nada de imagem, nada dos jogos em `packages/`):
 * **Reescrever em script…** numa linha "Ignorada pelo jogo: <macro>" — pelo MESMO caminho da interface (o pedido da
 * lista de ações da L06 + o comando `dev.rewriteMacro`), com o servidor local de verdade (a rota dos scripts acha o
 * `Sub` na Referência VBA do capítulo):
 *
 * - `scripts/macros.ts` ganha `export function <macro>(api)` com o VBA COMO COMENTÁRIO (nenhuma linha do VBA fora de
 *   `//`), o módulo `macros` entra no projeto, a linha vira "Executar macro: macros.<macro>";
 * - o projeto continua VÁLIDO (`ENGINE_ACCEPT`) e o script empacota pela rota (confiança) e RODA: a função carregada do
 *   JS empacotado, chamada como o runtime chama (`scriptFunction` + uma `ScriptApi`), registra o "ainda não reescrita".
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ENGINE_ACCEPT,
  forEachAction,
  validateProject,
  validateSectionFile,
  type Action,
  type Project,
  type RunScriptAction,
  type SectionFile,
  type UnsupportedAction,
} from '@vnbobo/format';
import { scriptFunction, type ScriptApi } from '@vnbobo/runtime';
import { afterAll, describe, expect, it } from 'vitest';
import { setRewriteRequest } from '../src/actions/rewrite.ts';
import { setScriptsFetch, bundleScripts } from '../src/code/client.ts';
import { MACROS_FILE } from '../src/code/doc-commands.ts';
import { runRewriteMacro } from '../src/commands-ui/code.commands.ts';
import { createProjectMiddleware } from '../dev/project-server.ts';
import { createScriptsRoute } from '../dev/scripts-route.ts';
import { CommandError, defineCommand } from '../src/doc/command.ts';
import { createDoc, sectionFiles } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createRawDevSource } from '../src/io/dev-source.ts';
import { beginSession } from '../src/io/session.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const SUB = join(LOCAL_PROJECTS, 'subteste');
const available = existsSync(join(SUB, 'project.json')) && existsSync(join(SUB, 'import', 'vba'));

let root = '';
let server: Server | null = null;
const route = createScriptsRoute({ watchWaitMs: 500 });

afterAll(async () => {
  route.close();
  if (server) await new Promise<void>((done) => server!.close(() => done()));
  if (root) rmSync(root, { recursive: true, force: true });
}, 60_000);

/** A 1ª linha "Ignorada pelo jogo" cuja macro existe na Referência VBA: o slide, a seção e a ação. */
function firstUnsupported(project: Project): { section: SectionFile; slide: string; action: UnsupportedAction } | null {
  for (const c of project.chapters)
    for (const sec of c.sections) {
      const file = JSON.parse(readFileSync(join(root, 'sub', sec.file), 'utf8')) as SectionFile;
      for (const s of file.slides) {
        let hit: UnsupportedAction | null = null;
        forEachAction(s, (a: Action) => {
          if (!hit && a.do === 'unsupported' && /^[A-Za-z_]\w*$/.test(a.macro)) hit = a;
        });
        if (hit) return { section: file, slide: s.id, action: hit };
      }
    }
  return null;
}

describe.skipIf(!available)('Reescrever em script… numa cópia do SUB (l)', () => {
  it('o esboço com o VBA comentado, a linha vira Executar macro:, o projeto válido, o script empacota e roda', async () => {
    root = mkdtempSync(join(tmpdir(), 'vnbobo-l10-sub-'));
    const dir = join(root, 'sub');
    mkdirSync(dir, { recursive: true });
    cpSync(join(SUB, 'project.json'), join(dir, 'project.json'));
    cpSync(join(SUB, 'chapters'), join(dir, 'chapters'), { recursive: true });
    cpSync(join(SUB, 'import', 'vba'), join(dir, 'import', 'vba'), { recursive: true });
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    const found = firstUnsupported(project);
    expect(found).toBeTruthy();
    const { section, slide, action } = found!;

    // o servidor local de verdade, com a rota dos scripts
    const mw = createProjectMiddleware({
      roots: { local: root, fixture: join(root, 'nada') },
      cacheDir: join(root, 'cache'),
      variants: false,
      noRouteFiles: true,
      routes: [route],
      log: () => undefined,
    });
    server = createServer((req, res) => mw(req, res, () => void ((res.statusCode = 404), res.end())));
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
    const fetcher = ((u: RequestInfo | URL, i?: RequestInit) =>
      fetch(String(u).startsWith('/') ? `${base}${String(u)}` : u, i)) as typeof fetch;
    setScriptsFetch(fetcher);

    // o editor com a seção do slide aberta (as outras ficam sob demanda)
    const store = createEditorStore({ newUlid: seqUlid() });
    const source = createRawDevSource('local', 'sub', fetcher);
    const epoch = store.getState().beginOpen();
    beginSession(store, source, epoch);
    store.getState().open(createDoc(project, [section]), 'sub', epoch);

    // o pedido da lista de ações (L06): troca AQUELA linha pela ação nova
    const replaceAction = defineCommand<{ slide: string; from: UnsupportedAction; to: RunScriptAction }>({
      id: 'test.replaceAction',
      label: 'Reescrever em script',
      apply(draft, a) {
        const s = draft.slides[a.slide];
        if (!s) throw new CommandError('sem slide');
        const json = JSON.stringify(s).replace(JSON.stringify(a.from), JSON.stringify(a.to));
        draft.slides[a.slide] = JSON.parse(json) as typeof s;
      },
    });
    setRewriteRequest({
      action,
      slide,
      replace: (to) => void store.getState().dispatch(replaceAction, { slide, from: action, to }),
    });
    const t0 = performance.now();
    expect(await runRewriteMacro({ store, source, assets: null })).toBe(true);
    const ms = performance.now() - t0;

    const doc = store.getState().doc!;
    const text = doc.files[MACROS_FILE]!;
    expect(text).toMatch(new RegExp(`export function ${action.macro}\\(api: ScriptApi\\): void \\{`));
    expect(text).toMatch(/O VBA original está abaixo como/);
    // o VBA veio (do capítulo) e está TODO comentado
    const body = text.slice(text.indexOf(`export function ${action.macro}`));
    const vbaLines = body.split('\n').filter((l) => /^\s*\/\/ /.test(l));
    expect(vbaLines.length).toBeGreaterThan(1);
    expect(vbaLines.some((l) => new RegExp(`(Sub|Function) ${action.macro}`, 'i').test(l))).toBe(true);
    expect(
      body
        .split('\n')
        .filter((l) => /\bEnd Sub\b|\bEnd Function\b/i.test(l))
        .every((l) => /^\s*\/\//.test(l)),
    ).toBe(true);
    expect(doc.project.modules?.find((m) => m.id === 'macros')?.entry).toBe(MACROS_FILE);
    // a linha virou "Executar macro: macros.<macro>"
    const after = JSON.stringify(doc.slides[slide]);
    expect(after).toContain(JSON.stringify({ do: 'runScript', module: 'macros', fn: action.macro }));
    expect(after).not.toContain(JSON.stringify(action));
    // válido como o editor grava
    expect(validateProject(doc.project, ENGINE_ACCEPT).ok).toBe(true);
    for (const f of sectionFiles(doc)) expect(validateSectionFile(f, ENGINE_ACCEPT).ok).toBe(true);

    // empacota pela rota (com confiança) e RODA como o runtime chama
    const { results } = await bundleScripts({
      trusted: true,
      files: { [MACROS_FILE]: text },
      modules: [{ id: 'macros', entry: MACROS_FILE }],
    });
    const r = results['macros']!;
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    const js = await (await fetcher(r.url)).text();
    const file = join(root, 'macros.mjs');
    writeFileSync(file, js);
    const exports = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    const fn = scriptFunction(exports, action.macro);
    expect(fn).toBeTruthy();
    const logs: string[] = [];
    await fn!({ log: (...a: unknown[]) => void logs.push(a.join(' ')) } as unknown as ScriptApi);
    expect(logs).toEqual([`${action.macro}: ainda não reescrita`]);
    process.stdout.write(
      `L10 (l): macro ${action.macro} (slide ${slide}) reescrita em ${Math.round(ms)} ms; ${vbaLines.length} linhas de VBA comentadas; JS ${r.bytes} B (${r.bundler})\n`,
    );
    setScriptsFetch(null);
  }, 120_000);
});
