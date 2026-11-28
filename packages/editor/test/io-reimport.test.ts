// @vitest-environment node
/**
 * Critério do E02 (PLANO_F4) com o IMPORTADOR DE VERDADE: importado "em migração" — editar o texto
 * de um BOTÃO do ep3 (cópia em pasta temporária) → Salvar → REIMPORTAR a cópia → a edição continua lá.
 *
 * "Reimportar a cópia" = o mesmo `importProject` do `vnbobo import` sobre o ORIGINAL do ep3 (só
 * leitura; caminho do catálogo privado `local/games.json`), sem gravar (`write: false`), com os
 * `patches/*.json` da CÓPIA — inclusive o `patches/editor.json` que o Salvar escreveu. Dados reais:
 * `skipIf` sem `local/`. (O `vnbobo import` em si recusa pasta com `editor.json` sem `--force`, mesmo
 * em "migrating" — pedido ao T11 no CONTRACT.)
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  forEachObject,
  stableStringify,
  validatePatchFile,
  type PatchFile,
  type SceneObject,
  type ShapeObject,
  type TextBody,
} from '@vnbobo/format';
import { loadCatalog } from '@vnbobo/cli';
import { importProject } from '@vnbobo/importer';
// o perfil do SUB mora em local/profiles: o catálogo diz o caminho (PLANO_F7 L1)
import { loadProfile } from '../../importer/test/fixtures/profiles/index.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { placeOf } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
import { diskFs, fsSource } from './io-support.ts';
import { LOCAL_PROJECTS, REPO_ROOT, seqUlid } from './support.ts';

const CATALOG = join(REPO_ROOT, 'local', 'games.json');
const SUB = join(LOCAL_PROJECTS, 'subteste');
const game = existsSync(CATALOG) ? loadCatalog(CATALOG)['subteste'] : undefined;
const ep3 = game?.sources.find((s) => s.chapter === 'ep3');
const READY = !!ep3 && existsSync(ep3.file) && existsSync(join(SUB, 'project.json'));

let copy: string | null = null;
afterAll(() => {
  if (copy) rmSync(copy, { recursive: true, force: true });
});

/** 1º botão do ep3 com texto: forma com `on.click` e algum trecho escrito. */
function firstButton(objects: readonly SceneObject[]): ShapeObject | null {
  let found: ShapeObject | null = null;
  forEachObject(objects, (o) => {
    if (found || o.kind !== 'shape' || !o.on?.click?.length || !o.text) return;
    if (o.text.paragraphs.some((p) => p.runs.some((r) => r.text.trim()))) found = o;
  });
  return found;
}

/** O mesmo corpo de texto com o 1º trecho trocado (estilo intacto). */
function retext(body: TextBody, text: string): TextBody {
  const paragraphs = body.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r })) }));
  const first = paragraphs.flatMap((p) => p.runs).find((r) => r.text.trim());
  if (first) first.text = text;
  return { ...body, paragraphs };
}

describe.skipIf(!READY)('SUB TESTE() — editar → Salvar → REIMPORTAR (importador real)', () => {
  it('o texto do botão do ep3 editado no editor continua lá depois da reimportação', async () => {
    copy = mkdtempSync(join(tmpdir(), 'vnbobo-editor-reimport-'));
    for (const name of readdirSync(SUB)) {
      if (name === 'assets' || name === 'import') continue;
      cpSync(join(SUB, name), join(copy, name), { recursive: true });
    }
    const store = createEditorStore({ newUlid: seqUlid() });
    const opened = await openProjectInto(store, fsSource(await diskFs(copy), 'sub-reimport'), {
      journal: null,
      lock: false,
      focusChapter: 'ep3',
    });
    expect(opened.errors).toEqual([]);
    const doc = store.getState().doc!;
    let target: { slide: string; obj: ShapeObject } | null = null;
    for (const c of doc.project.chapters.filter((x) => x.id === 'ep3'))
      for (const s of c.sections)
        for (const id of s.slides) {
          const obj: ShapeObject | null = target ? null : firstButton(doc.slides[id]!.objects);
          if (obj) target = { slide: id, obj };
        }
    expect(target).not.toBeNull();
    const { slide, obj } = target!;
    const edited = retext(obj.text!, 'Botão corrigido no editor');
    expect(store.getState().dispatch(setTextBody, { slide, id: obj.id, text: edited })).toBe(true);
    const saved = await saveProject(store);
    expect(saved.status).toBe('saved');
    const place = placeOf(doc.project, slide)!;
    const sectionFile = doc.project.chapters[place.ci]!.sections[place.si]!.file;
    expect(saved.written).toEqual([sectionFile, 'patches/editor.json', 'editor.json']);
    expect(JSON.parse(readFileSync(join(copy, 'editor.json'), 'utf8')).state).toBe('migrating');

    // REIMPORTAR: o importador sobre o ORIGINAL do ep3 + os patches da CÓPIA (inclusive o do editor)
    const patchDir = join(copy, 'patches');
    const patchFiles = readdirSync(patchDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => {
        const r = validatePatchFile(JSON.parse(readFileSync(join(patchDir, f), 'utf8')));
        expect(r.ok, f).toBe(true);
        return (r as { value: PatchFile }).value;
      });
    const t0 = performance.now();
    const result = await importProject({
      projectId: 'subteste',
      title: game!.title,
      sources: [{ chapter: 'ep3', file: ep3!.file, ...(ep3!.title ? { title: ep3!.title } : {}) }],
      outDir: join(copy, 'reimport-nao-grava'),
      profile: loadProfile(game!.profile, dirname(CATALOG)),
      ...(game!.dataDir ? { dataDir: game!.dataDir } : {}),
      patches: patchFiles,
      // todo o ep3; o resto do jogo fora (referências a outros capítulos viram avisos)
      only: { ep3: Array.from({ length: 5000 }, (_, i) => i + 1) },
      write: false,
    });
    const ms = performance.now() - t0;
    console.log(`[editor E02] reimportar o ep3 (importador real, sem gravar): ${(ms / 1000).toFixed(1)} s`);
    const mine = (result.report.patches ?? []).filter((p) => p.id.startsWith('editor:'));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.filter((p) => p.status !== 'applied')).toEqual([]);
    let after: SceneObject | undefined;
    for (const f of result.sections)
      for (const s of f.slides)
        if (s.id === slide)
          forEachObject(s.objects, (o) => {
            if (o.id === obj.id) after = o;
          });
    expect(after?.kind).toBe('shape');
    expect(stableStringify((after as ShapeObject).text)).toBe(stableStringify(edited));
  }, 300_000);
});
