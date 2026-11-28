// @vitest-environment node
/**
 * F8 — S0 marco 1, critério (f) (`docs/PLANO_F8.md` regra 7): o editor PRESERVA o que não edita. Abrir e gravar a
 * fixture SINTÉTICA `packages/format/fixtures/f8/` (que tem TODOS os campos da F8 — F8_DESENHO §1) mantém todos:
 * 0 campo perdido. A interface do editor para esses campos é da F9; aqui só a ida e volta.
 *
 * - editar uma coisa SEM relação (as notas de um slide, a velocidade do texto, o título de um capítulo, a descrição de
 *   uma variável) e gravar → o documento relido é IGUAL ao original fora do que foi editado;
 * - os arquivos que o editor não precisou regravar continuam com os MESMOS bytes;
 * - a variável local da seção (`scope: 'section'`) continua com a seção depois de "Editar Variável";
 * - "Limpar mídia não usada" não apaga a imagem que só o tema usa, e colar de outro projeto uma variável local da
 *   seção deixa o projeto VÁLIDO (vira variável do capítulo de destino, com aviso) — plantão do S0 marco 1.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { stableStringify, type Project, type SceneObject, type SectionFile } from '@vnbobo/format';
import { pasteObjects } from '../src/doc/commands/arrange.ts';
import { removeUnusedAssets } from '../src/doc/commands/assets.ts';
import { setPlayerSettings } from '../src/doc/commands/project.ts';
import { setChapter } from '../src/doc/commands/sections.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { updateVariable } from '../src/doc/commands/variables.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { memSource } from './io-support.ts';
import { seqUlid } from './support.ts';

const FIXTURE = fileURLToPath(new URL('../../format/fixtures/f8/', import.meta.url));
const NO_PERSIST = { journal: null, lock: false } as const;

/** Os arquivos JSON do projeto da fixture (sem os exemplos de save/perfil, que não são do projeto). */
function f8Files(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const rel = relative(FIXTURE, p).split('\\').join('/');
      if (statSync(p).isDirectory()) {
        if (rel !== 'saves' && rel !== 'assets') walk(p);
      } else if (name.endsWith('.json')) out[rel] = readFileSync(p, 'utf8');
    }
  };
  walk(FIXTURE);
  return out;
}

async function openF8(files: Record<string, string>) {
  const store = createEditorStore({ newUlid: seqUlid() });
  const r = await openProjectInto(store, memSource(files), NO_PERSIST);
  expect(r.errors).toEqual([]);
  return store;
}

type Json = Record<string, unknown>;
const parse = (s: string | undefined): Json => JSON.parse(s ?? 'null') as Json;

/** O documento do disco (projeto + seções), sem a ordem das chaves. */
function disk(files: Record<string, string>): { project: Json; sections: Record<string, Json> } {
  const project = parse(files['project.json']);
  const sections: Record<string, Json> = {};
  for (const ch of (project as unknown as Project).chapters)
    for (const s of ch.sections) sections[s.file] = parse(files[s.file]);
  return { project, sections };
}

/** Caminhos de todas as folhas de um JSON (para dizer QUAL campo sumiu, se sumir; comparar ordenado: a ordem das chaves muda). */
function leaves(node: unknown, path = '$', out: string[] = []): string[] {
  if (node !== null && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) leaves(v, `${path}.${k}`, out);
  } else out.push(`${path}=${JSON.stringify(node)}`);
  return out;
}

/** O que a F8 pôs na fixture: confere que o teste está mesmo olhando para os campos novos. */
const F8_KEYS = [
  '"titleSlide"',
  '"lastChapterEnd"',
  '"theme"',
  '"minBoxOpacity"',
  '"options"',
  '"autoFitSpeech"',
  '"idleHintMs"',
  '"lockedTitle"',
  '"contentWarning"',
  '"section"',
  '"autoStop"',
  '"autoHoldMs"',
  '"portrait"',
  '"sensitive"',
  '"intensity"',
  // fase B (S0 marco 1, com a janela no runtime): menus, revisita, funções
  '"backlog"',
  '"quit"',
  '"replay"',
  'hasSave()',
  'here(',
  'times(',
  'chosen(',
  'join(',
];

describe('F8 — o editor preserva os campos da F8 (fixture f8)', () => {
  it('a fixture tem os campos da F8 (o teste olha para o que importa)', () => {
    const all = Object.values(f8Files()).join('\n');
    for (const k of F8_KEYS) expect(all, k).toContain(k);
  });

  it('notas de 3 slides com campos da F8 → só essas seções regravadas, 0 campo perdido', async () => {
    const files = f8Files();
    const before = disk(files);
    const bytes = { ...files };
    const store = await openF8(files);
    const st = () => store.getState();
    for (const slide of ['cap1.s1', 'cap1.s3', 'cap1.s5', 'menu.s1'])
      st().dispatch(setSlideNotes, { slide, notes: `nota ${slide}` });
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    // o project.json não precisava mudar: mesmos bytes
    expect(files['project.json']).toBe(bytes['project.json']);
    const after = disk(files);
    for (const [file, sec] of Object.entries(after.sections)) {
      const slides = (sec as unknown as SectionFile).slides.map((s) => {
        const { notes, ...rest } = s;
        if (notes !== undefined) expect(notes).toBe(`nota ${s.id}`);
        return rest;
      });
      const want = (before.sections[file] as unknown as SectionFile).slides;
      expect(leaves(slides).sort(), file).toEqual(leaves(want).sort());
    }
    // e reaberto: o mesmo documento
    const again = await openF8(files);
    expect(stableStringify(again.getState().doc!.project)).toBe(stableStringify(st().doc!.project));
  });

  it('configurações do jogador, capítulo e variável editados → o resto do project.json igual', async () => {
    const files = f8Files();
    const before = disk(files).project as unknown as Project;
    const store = await openF8(files);
    const st = () => store.getState();
    st().dispatch(setPlayerSettings, { typewriterSpeed: 1.5 });
    st().dispatch(setChapter, { chapter: 'cap2', title: 'A conversa (revista)' });
    st().dispatch(updateVariable, { name: 'tentativas', description: 'tentativas nesta passagem pelo parque' });
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    const after = disk(files).project as unknown as Project;
    // o que foi editado
    expect(after.player.typewriterSpeed).toBe(1.5);
    expect(after.chapters.find((c) => c.id === 'cap2')?.title).toBe('A conversa (revista)');
    const tentativas = after.variables.find((v) => v.name === 'tentativas');
    expect(tentativas).toEqual({
      ...before.variables.find((v) => v.name === 'tentativas'),
      description: expect.any(String),
    });
    expect(tentativas?.section).toBe('parque');
    // o resto: igual, folha por folha
    const strip = (p: Project): Project => ({
      ...p,
      player: { ...p.player, typewriterSpeed: 0 },
      chapters: p.chapters.map((c) => (c.id === 'cap2' ? { ...c, title: '' } : c)),
      variables: p.variables.map((v) => (v.name === 'tentativas' ? { ...v, description: '' } : v)),
    });
    expect(leaves(strip(after)).sort()).toEqual(leaves(strip(before)).sort());
  });

  it('"Limpar mídia não usada" não apaga a imagem que só o TEMA usa (e apaga a que ninguém usa)', async () => {
    const files = f8Files();
    const project = parse(files['project.json']) as unknown as Project;
    const image = (id: string) => ({
      kind: 'image' as const,
      mime: 'image/png',
      file: `assets/${id}.png`,
      bytes: 118,
      w: 4,
      h: 4,
      originalName: 'sintetica.png',
      origin: [],
    });
    const themeOnly = '00000000000000a1';
    const nobody = '00000000000000a2';
    project.assets[themeOnly] = image(themeOnly);
    project.assets[nobody] = image(nobody);
    const theme = project.player.theme as NonNullable<Project['player']['theme']>;
    theme.images = { ...theme.images, slotFrame: themeOnly };
    files['project.json'] = JSON.stringify(project);
    const store = await openF8(files);
    store.getState().dispatch(removeUnusedAssets, { external: { files: {} } });
    const assets = store.getState().doc!.project.assets;
    expect(Object.keys(assets).sort()).toEqual(['00000000000000a1', 'b0bddbff73a4d537']);
  });

  it('colar de outro projeto um objeto que usa uma variável LOCAL DA SEÇÃO: ela vira variável do capítulo de destino (projeto válido), com aviso', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(syntheticDoc(), 'teste');
    const object: SceneObject = {
      id: 'x.s1/1',
      name: 'Botão colado',
      kind: 'shape',
      x: 10,
      y: 10,
      w: 100,
      h: 50,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#FF0000' },
      on: { click: [{ do: 'setVar', name: 'tentativas', op: 'add', value: '1' }] },
    };
    store.getState().dispatch(pasteObjects, {
      slide: 'a.s1',
      objects: [object],
      variables: [{ name: 'tentativas', type: 'number', initial: 0, scope: 'section', chapter: 'x', section: 'y' }],
    });
    const doc = store.getState().doc!;
    expect(doc.project.variables.find((v) => v.name === 'tentativas')).toEqual({
      name: 'tentativas',
      type: 'number',
      initial: 0,
      scope: 'chapter',
      chapter: 'a',
    });
    expect(docProblems(doc)).toEqual([]);
    expect(
      store
        .getState()
        .messages.map((m) => m.text)
        .join(' | '),
    ).toMatch(/A variável "tentativas" era local de uma seção do outro projeto: aqui ela é variável do capítulo a\./);
  });
});
