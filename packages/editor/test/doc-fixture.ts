/**
 * Projeto SINTÉTICO dos testes do núcleo do documento (E01) — nada dos jogos (CLAUDE.md #3):
 * 2 capítulos, 4 seções (todas com slides), slides ocultos, um hub
 * com setas, o "voltar ao hub" com `prev`, uma fala "tocar em qualquer lugar" com ▶ `next`
 * (`advance-button`), um GRUPO girado e espelhado com forma de texto, imagem, áudio, área de
 * toque, rótulo de variável e um grupo aninhado; animações, escolhas e zona de toque apontando
 * para objetos; personagens, faixa de música e assets. É também o projeto do teste de contrato
 * (`ContractFixture`) que roda os comandos de TODAS as tarefas.
 *
 * Também: validação completa (`expectDocValid`) e a incremental (`validateChanged`, só o que mudou
 * — para o SUB real).
 */
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type AssetEntry,
  type GroupObject,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type TextBody,
  type Timeline,
} from '@vnbobo/format';
import { expect } from 'vitest';
import type { ContractFixture } from '../src/doc/command.ts';
import { changedSince, createDoc, sectionFileOf, sectionFiles, type EditorDoc } from '../src/doc/model.ts';

export const IMG = 'a1a1a1a1a1a1a1a1';
export const IMG2 = 'b2b2b2b2b2b2b2b2';
export const AUDIO = 'c3c3c3c3c3c3c3c3';

const image = (id: string, w = 10, h = 10): AssetEntry => ({
  kind: 'image',
  mime: 'image/png',
  file: `assets/${id}.png`,
  bytes: 100,
  w,
  h,
  originalName: `${id}.png`,
  origin: [{ file: `${id}.png` }],
});

export const shape = (id: string, x = 0, y = 0, w = 10, h = 10, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name: id.split('/')[1] ?? id,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#3366CC' },
  ...extra,
});

const text = (t: string): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  role: 'dialogue',
  paragraphs: [{ runs: [{ text: t, font: 'Comic Sans MS', size: 20, color: '#FFFFFF' }] }],
});

const blank = (id: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  hidden: false,
  background: { type: 'solid', color: '#FFFFFF' },
  objects: [],
  advance: { onClick: false },
  ...extra,
});

/** O slide-vitrine `a.s1`: o grupo girado/espelhado com todos os tipos de objeto. */
function showcase(): Slide {
  const nested: GroupObject = {
    id: 'a.s1/20',
    name: 'Aninhado',
    kind: 'group',
    x: 60,
    y: 50,
    w: 40,
    h: 30,
    rot: 45,
    flipV: true,
    children: [shape('a.s1/21', 0, 0, 40, 30)],
  };
  const group: GroupObject = {
    id: 'a.s1/10',
    name: 'Grupo',
    kind: 'group',
    x: 200,
    y: 100,
    // caixa FOLGADA (a união dos filhos é 0..120 × 0..100), como alguns grupos importados
    w: 130,
    h: 110,
    rot: 30,
    flipH: true,
    children: [
      shape('a.s1/11', 0, 0, 60, 40, { text: text('Olá, mundo.') }),
      { id: 'a.s1/12', name: 'Foto', kind: 'image', x: 60, y: 0, w: 60, h: 40, image: { asset: IMG } },
      {
        id: 'a.s1/13',
        name: 'Som',
        kind: 'media',
        x: 0,
        y: 60,
        w: 20,
        h: 20,
        media: { asset: AUDIO, type: 'audio' },
      },
      {
        id: 'a.s1/14',
        name: 'Voltar',
        kind: 'hotspot',
        x: 20,
        y: 60,
        w: 20,
        h: 20,
        on: { click: [{ do: 'prev' }] },
        ui: true,
      },
      {
        id: 'a.s1/15',
        name: 'Placar',
        kind: 'control',
        x: 40,
        y: 80,
        w: 20,
        h: 20,
        control: { type: 'label', text: '{money} C' },
      },
      nested,
    ],
  };
  return blank('a.s1', {
    name: 'Vitrine',
    kind: 'exploration',
    objects: [group, shape('a.s1/30', 500, 300, 100, 50, { on: { click: [{ do: 'goto', slide: 'a.s5' }] }, ui: true })],
    timeline: {
      main: [
        {
          trigger: 'click',
          effects: [
            {
              id: 1,
              target: { object: 'a.s1/11' },
              class: 'entr',
              presetId: 10,
              start: 'click',
              delay: 0,
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
            },
            {
              id: 2,
              target: { object: 'a.s1/10' },
              class: 'emph',
              presetId: 8,
              start: 'with',
              delay: 0,
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
            },
          ],
        },
      ],
    } as unknown as Timeline,
    choices: { items: ['a.s1/30'] },
    touch: { startZone: 'a.s1/14' },
    onEnter: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }],
  });
}

/** Projeto + seções (objetos novos a cada chamada). */
export function syntheticProject(): { project: Project; sections: SectionFile[] } {
  const hub = blank('a.s5', {
    name: 'Hub',
    objects: [
      shape('a.s5/2', 100, 100, 100, 40, { on: { click: [{ do: 'goto', slide: 'a.s6' }] }, ui: true }),
      shape('a.s5/3', 300, 100, 100, 40, { on: { click: [{ do: 'goto', slide: 'a.s8' }] }, ui: true }),
    ],
  });
  // o slide depois do hub com "voltar ao hub" por `prev` (JANTAR: 54 desses)
  const back = blank('a.s6', {
    objects: [shape('a.s6/2', 10, 10, 40, 40, { on: { click: [{ do: 'prev' }] }, ui: true })],
  });
  // fala: tocar em qualquer lugar + ▶ com `next` (advance-button)
  const speech = blank('a.s7', {
    kind: 'dialogue',
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    objects: [
      shape('a.s7/2', 40, 380, 880, 130, { text: text('Uma fala.') }),
      shape('a.s7/3', 880, 470, 40, 30, {
        on: { click: [{ do: 'next' }] },
        ui: true,
        tags: ['advance-button'],
      }),
    ],
    bgm: { track: 'tema' },
  });
  const a: Slide[] = [
    showcase(),
    blank('a.s2', { objects: [shape('a.s2/2', 0, 0, 50, 50, { on: { click: [{ do: 'next' }] }, ui: true })] }),
    blank('a.s3', { hidden: true, kind: 'minigame' }),
    blank('a.s4', { background: { type: 'image', image: { asset: IMG2 }, mode: 'stretch' } as Slide['background'] }),
    hub,
    back,
    speech,
    blank('a.s8', { onEnter: [{ do: 'prev' }] }),
    blank('a.s9', { notes: 'pausa' }),
    blank('a.s10'),
  ];
  const b: Slide[] = [
    blank('b.s1', { objects: [shape('b.s1/2', 0, 0, 30, 30, { on: { click: [{ do: 'goto', slide: 'a.s4' }] } })] }),
    blank('b.s2', { hidden: true }),
    blank('b.s3'),
  ];
  const ids = (list: Slide[]) => list.map((s) => s.id);
  const project: Project = {
    format: 'novelo/1',
    id: 'sintetico',
    title: 'Projeto sintético',
    version: '1.0.0',
    locale: 'pt-BR',
    stage: { w: 960, h: 540 },
    start: 'a.s1',
    chapters: [
      {
        id: 'a',
        title: 'Capítulo A',
        start: 'a.s1',
        pauseSlide: 'a.s9',
        sections: [
          {
            id: 'inicio',
            title: 'Início',
            file: 'chapters/a/inicio.json',
            slides: ids(a.slice(0, 4)),
            hidden: ['a.s3'],
          },
          { id: 'meio', title: 'Meio', file: 'chapters/a/meio.json', slides: ids(a.slice(4, 8)) },
          { id: 'extra', title: 'Extra', file: 'chapters/a/extra.json', slides: ids(a.slice(8)) },
        ],
      },
      {
        id: 'b',
        title: 'Capítulo B',
        start: 'b.s1',
        sections: [
          { id: 'principal', title: 'Principal', file: 'chapters/b/principal.json', slides: ids(b), hidden: ['b.s2'] },
        ],
      },
    ],
    variables: [{ name: 'money', type: 'number', initial: 0, scope: 'series' }],
    tables: [],
    tracks: [{ id: 'tema', asset: AUDIO }],
    characters: [
      { id: 'ana', name: 'Ana', color: '#00B0F0' },
      { id: 'bia', name: 'Bia', color: '#FF0000', icon: IMG },
    ],
    fonts: { substitutions: { 'Comic Sans MS': { family: 'Comic Relief', metricCompatible: true } } },
    player: {
      kiosk: true,
      dialogueTapAdvance: true,
      typewriterSpeed: 1,
      pauseEverywhere: true,
      saveSlots: 3,
      autosave: true,
      orientation: 'landscape',
      minTouchPx: 44,
      reduceFlashes: false,
      storyMode: false,
    },
    assets: {
      [IMG]: image(IMG),
      [IMG2]: image(IMG2, 960, 540),
      [AUDIO]: {
        kind: 'audio',
        mime: 'audio/mpeg',
        file: `assets/${AUDIO}.mp3`,
        bytes: 1000,
        durationMs: 1000,
        originalName: 'tema.mp3',
        origin: [{ file: 'tema.mp3' }],
      },
      d4d4d4d4d4d4d4d4: image('d4d4d4d4d4d4d4d4'),
    },
    contentVersion: 1,
  };
  const file = (chapter: string, section: string, slides: Slide[]): SectionFile => ({
    format: 'novelo/1',
    chapter,
    section,
    slides,
  });
  return {
    project,
    sections: [
      file('a', 'inicio', a.slice(0, 4)),
      file('a', 'meio', a.slice(4, 8)),
      file('a', 'extra', a.slice(8)),
      file('b', 'principal', b),
    ],
  };
}

export function syntheticDoc(): EditorDoc {
  const { project, sections } = syntheticProject();
  return createDoc(project, sections);
}

/** Os objetos do projeto sintético para o teste de contrato. */
export const CONTRACT_FIXTURE: ContractFixture = {
  slide: 'a.s1',
  otherSlide: 'a.s2',
  chapter: 'a',
  section: 'inicio',
  group: 'a.s1/10',
  shape: 'a.s1/11',
  image: 'a.s1/12',
  media: 'a.s1/13',
  hotspot: 'a.s1/14',
  control: 'a.s1/15',
  nested: 'a.s1/20',
  nestedChild: 'a.s1/21',
  top: 'a.s1/30',
  asset: IMG,
};

/**
 * Problemas de validação + integridade: erros estruturais e, do `project.json` (capa,
 * redirecionamentos), TAMBÉM a referência pendurada — a integridade ESTRITA do `vnbobo build`
 * recusa publicar com ela, e nenhum comando tem motivo para deixá-la. Links quebrados DENTRO dos
 * slides continuam aviso (Excluir com `references: 'keep'`, objeto excluído citado por outro —
 * o Verificar lista; docs/EDITOR.md §8.3).
 */
export function docProblems(doc: EditorDoc): string[] {
  const out: string[] = [];
  // F6 (Pedido 1 da L06, W13 onda 1): o editor joga e edita a lógica da F6 — valida como ele (`ENGINE_ACCEPT`)
  const pr = validateProject(doc.project, ENGINE_ACCEPT);
  if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${f.chapter}/${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(doc.project, sectionFiles(doc), { danglingSeverity: 'warning' })) {
    if (i.severity === 'error' || isProjectDangling(i)) out.push(`integridade ${i.path}: ${i.message}`);
  }
  return out;
}

/** Referência PENDURADA do `project.json` (`$.cover.slide`, `$.redirects.*` → inexistente). */
function isProjectDangling(i: { path: string; message: string }): boolean {
  return i.path.startsWith('$.') && /inexistente/.test(i.message);
}

/**
 * Versão BARATA das referências do `project.json` para conferir em todo passo no SUB (a integridade
 * completa custa ~0,4 s): início, início/Pausa de capítulo, capa e redirecionamentos de slide
 * apontam para slides que existem; redirecionamentos de objeto, para objetos que existem.
 */
export function projectRefProblems(doc: EditorDoc): string[] {
  const p = doc.project;
  const out: string[] = [];
  const has = (id: string): boolean => doc.slides[id] !== undefined;
  if (!has(p.start)) out.push(`$.start: ${p.start}`);
  for (const c of p.chapters) {
    if (!has(c.start)) out.push(`$.chapters[${c.id}].start: ${c.start}`);
    if (c.pauseSlide !== undefined && !has(c.pauseSlide)) out.push(`$.chapters[${c.id}].pauseSlide: ${c.pauseSlide}`);
  }
  if (p.cover?.slide !== undefined && !has(p.cover.slide)) out.push(`$.cover.slide: ${p.cover.slide}`);
  for (const [from, to] of Object.entries(p.redirects?.slides ?? {}))
    if (!has(to)) out.push(`$.redirects.slides[${from}]: ${to}`);
  const objectTargets = Object.entries(p.redirects?.objects ?? {});
  if (objectTargets.length) {
    const objects = new Set<string>();
    for (const s of Object.values(doc.slides)) for (const o of allObjects(s)) objects.add(o.id);
    for (const [from, to] of objectTargets) if (!objects.has(to)) out.push(`$.redirects.objects[${from}]: ${to}`);
  }
  return out;
}

/**
 * FORMA do documento (barata; todo passo, também no `savedDoc`): toda chave de `loaded` é uma seção
 * do projeto e `doc.slides` = exatamente os slides das seções carregadas — nada órfão (slide de
 * seção que saiu), nada faltando. Revisão do E01: `markSaved(instantâneo)` ressuscitava a seção
 * excluída no documento gravado.
 */
export function docShapeProblems(doc: EditorDoc, label = 'documento'): string[] {
  const out: string[] = [];
  const expected = new Set<string>();
  const keys = new Set<string>();
  for (const c of doc.project.chapters) {
    for (const s of c.sections) {
      const key = `${c.id}/${s.id}`;
      keys.add(key);
      if (doc.loaded[key]) for (const id of s.slides) expected.add(id);
    }
  }
  for (const k of Object.keys(doc.loaded)) if (!keys.has(k)) out.push(`${label}: seção carregada ${k} fora do projeto`);
  for (const id of Object.keys(doc.slides)) if (!expected.has(id)) out.push(`${label}: slide órfão ${id}`);
  for (const id of expected) if (!doc.slides[id]) out.push(`${label}: falta o slide ${id}`);
  return out;
}

/** Documento válido (validador + integridade sem erro estrutural). */
export function expectDocValid(doc: EditorDoc): void {
  expect(docProblems(doc)).toEqual([]);
}

/**
 * Validação INCREMENTAL (SUB real): o `project.json` se mudou e, nas seções cujo arquivo mudou
 * (`changedSince`), os SLIDES que mudaram (validação estrutural é por slide) — mais as invariantes
 * baratas de integridade (seção derivável, ocultos em sincronia). A integridade completa roda a
 * cada N passos.
 */
export function validateChanged(before: EditorDoc, after: EditorDoc, opts: { project?: boolean } = {}): string[] {
  const out: string[] = [];
  const ch = changedSince(before, after);
  if (ch.project && opts.project !== false) {
    const pr = validateProject(after.project, ENGINE_ACCEPT);
    if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  }
  for (const key of ch.sections) {
    const [chapter, section] = key.split('/') as [string, string];
    const f = sectionFileOf(after, chapter, section);
    if (!f) {
      out.push(`seção ${key} não derivável`);
      continue;
    }
    const changed = f.slides.filter((s) => before.slides[s.id] !== s);
    const r = validateSectionFile({ ...f, slides: changed }, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${key} ${e.path}: ${e.message}`));
    const sec = after.project.chapters.find((c) => c.id === chapter)?.sections.find((s) => s.id === section);
    const hidden = f.slides.filter((s) => s.hidden).map((s) => s.id);
    if (JSON.stringify(hidden) !== JSON.stringify(sec?.hidden ?? [])) out.push(`${key}: ocultos dessincronizados`);
  }
  return out;
}

/** Todos os objetos de um slide (para contas nos testes — leitura de teste, não de comando). */
export function allObjects(slide: Slide): SceneObject[] {
  const out: SceneObject[] = [];
  const walk = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      out.push(o);
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  return out;
}
