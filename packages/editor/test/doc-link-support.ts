/**
 * Apoio dos testes do slide VINCULADO (V02 — docs/PLANO_F5.md): a fixture SINTÉTICA `vn` do formato e um
 * GERADOR com semente de projetos de falas (base com N objetos, falas ADV irmãs ou páginas NVL, cenas
 * repetidas) — nada dos jogos (CLAUDE.md #3). A conferência de cada passo (PLANO_F5 §1.5): formato +
 * seções com `{ f5: 'accept' }` + integridade (sem erro) + a FAMÍLIA inteira resolvível.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  createSlideResolver,
  InheritanceError,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type GroupObject,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { runCommand, type CommandResult, type DocCommand } from '../src/doc/command.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { resolvedOf, viewSlide } from '../src/doc/slide-view.ts';
import { REPO_ROOT, seqUlid } from './support.ts';

export const VN_DIR = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn');

export function vnProject(): { project: Project; sections: SectionFile[] } {
  const project = JSON.parse(readFileSync(join(VN_DIR, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(VN_DIR, s.file), 'utf8')) as SectionFile),
  );
  return { project, sections };
}

/** A fixture `vn` (ADV com base e cadeia, passo, balão, NVL, chat) com todas as seções carregadas. */
export function vnDoc(): EditorDoc {
  const { project, sections } = vnProject();
  return createDoc(project, sections);
}

/** RNG com semente (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

function sprite(slide: SlideId, k: number): ShapeObject {
  return {
    id: `${slide}/${k}`,
    name: `Sprite ${k}`,
    kind: 'shape',
    x: 20 + k * 30,
    y: 100 + (k % 5) * 20,
    w: 60,
    h: 120,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#3366AA' },
  };
}

export interface SyntheticScene {
  /** Falas da cena (a 1ª é a base). */
  readonly lines: number;
  /** `adv` = falas irmãs da base (1 salto); `nvl`/`chat` = cadeia (página). Padrão `adv`. */
  readonly kind?: 'adv' | 'nvl' | 'chat';
}

export interface SyntheticOptions {
  /** Cenas, na ordem da faixa. */
  readonly scenes: readonly SyntheticScene[];
  /** Objetos de topo de cada base (o último é um GRUPO com 2 filhos). Padrão 6. */
  readonly objects?: number;
  /** Repete a 1ª cena mais adiante, com as MESMAS bases ("2ª conversa da mesma base"): falas a mais. */
  readonly secondTalk?: number;
}

/**
 * Projeto SINTÉTICO de falas sobre o `project.json` da fixture `vn` (layouts `fala`/`nvl`/`chat`/`balao`,
 * personagens `ana`/`beto`): cada cena = uma base com `objects` objetos + falas vinculadas; capítulo `c`,
 * seção `main`, IDs `c.s<n>` na ordem da faixa.
 */
export function syntheticLines(opts: SyntheticOptions): EditorDoc {
  const { project: vn } = vnProject();
  const slides: Slide[] = [];
  let n = 0;
  const next = (): SlideId => `c.s${++n}`;
  const objects = opts.objects ?? 6;
  const bases: SlideId[] = [];
  opts.scenes.forEach((scene, si) => {
    const kind = scene.kind ?? 'adv';
    const layout = kind === 'adv' ? 'fala' : kind;
    const baseId = next();
    bases.push(baseId);
    const objs: SceneObject[] = [];
    for (let k = 1; k < objects; k++) objs.push(sprite(baseId, k));
    const group: GroupObject = {
      id: `${baseId}/99`,
      name: 'Grupo',
      kind: 'group',
      x: 600,
      y: 40,
      w: 100,
      h: 60,
      children: [
        { ...sprite(baseId, 90), x: 600, y: 40, w: 40, h: 60 },
        { ...sprite(baseId, 91), x: 660, y: 40, w: 40, h: 60 },
      ],
    };
    objs.push(group);
    slides.push({
      id: baseId,
      name: `Cena ${si + 1}`,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: '#335577' },
      objects: objs,
      advance: ADVANCE,
      bgm: null,
      layout,
      line: { speaker: 'ana', runs: [{ text: `Cena ${si + 1}, fala 1` }] },
    });
    let prev = baseId;
    for (let i = 2; i <= scene.lines; i++) {
      const id = next();
      slides.push({
        id,
        hidden: false,
        kind: 'dialogue',
        inherits: { from: kind === 'adv' ? baseId : prev },
        background: { type: 'none' },
        objects: [],
        advance: ADVANCE,
        line: { speaker: i % 2 ? 'ana' : 'beto', runs: [{ text: `Cena ${si + 1}, fala ${i}` }] },
      });
      prev = id;
    }
  });
  if (opts.secondTalk) {
    const base = bases[0] as SlideId;
    // um corte para outra cena entre as duas conversas
    const cut = next();
    slides.push({
      id: cut,
      hidden: false,
      background: { type: 'solid', color: '#000000' },
      objects: [],
      advance: { onClick: false },
    });
    for (let i = 1; i <= opts.secondTalk; i++) {
      slides.push({
        id: next(),
        hidden: false,
        kind: 'dialogue',
        inherits: { from: base },
        background: { type: 'none' },
        objects: [],
        advance: ADVANCE,
        line: { speaker: 'beto', runs: [{ text: `De volta, fala ${i}` }] },
      });
    }
  }
  const chapter = { ...(vn.chapters[0] as Project['chapters'][number]) };
  const project: Project = {
    ...vn,
    id: 'sintetico-vn',
    start: 'c.s1',
    chapters: [
      {
        ...chapter,
        id: 'c',
        title: 'C',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  return createDoc(project, [file]);
}

/**
 * Problemas do documento como seria GRAVADO (PLANO_F5 §1.5): formato, seções com `{ f5: 'accept' }`,
 * integridade (erros; avisos de órfã também, com `orphans`) e TODA a família resolvível (sem
 * `InheritanceError`) — num resolvedor novo, sem o cache do editor.
 */
export function f5Problems(doc: EditorDoc, opts: { orphans?: boolean } = {}): string[] {
  const out: string[] = [];
  const pr = validateProject(doc.project);
  if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  const files = sectionFiles(doc);
  for (const f of files) {
    const r = validateSectionFile(f, { f5: 'accept' });
    if (!r.ok) out.push(...r.errors.map((e) => `${f.chapter}/${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(doc.project, files, { danglingSeverity: 'warning' })) {
    const orphan = /órfã|não está na base nem no layout/.test(i.message);
    if (i.severity === 'error' || (opts.orphans && orphan)) out.push(`integridade ${i.path}: ${i.message}`);
  }
  const resolver = createSlideResolver((id) => doc.slides[id]);
  for (const id of Object.keys(doc.slides)) {
    try {
      resolver.resolve(doc.project, id);
    } catch (e) {
      if (e instanceof InheritanceError) out.push(`resolver ${id}: ${e.message}`);
      else throw e;
    }
  }
  return out;
}

/** Roda um comando com ULID determinístico (sem store). */
export function run<A>(
  doc: EditorDoc,
  cmd: DocCommand<A>,
  args: A,
  selection: Partial<Selection> = {},
  newUlid: () => string = seqUlid(),
): CommandResult {
  return runCommand(doc, cmd, args, { selection: { ...EMPTY_SELECTION, ...selection }, newUlid, now: 0 });
}

/** Valor de uma chave de topo de um objeto no slide VISTO (resolvido). */
export function shown(doc: EditorDoc, slide: SlideId, id: string, key: string): unknown {
  const s = viewSlide(doc, slide);
  const find = (list: readonly SceneObject[]): SceneObject | undefined => {
    for (const o of list) {
      if (o.id === id) return o;
      if (o.kind === 'group') {
        const hit = find(o.children);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  const o = s ? find(s.objects) : undefined;
  return o ? (o as unknown as Record<string, unknown>)[key] : undefined;
}

/** Os slides da faixa (ordem). */
export function strip(doc: EditorDoc): SlideId[] {
  return orderedSlideIds(doc.project);
}

/**
 * O PALCO resolvido de um slide, sem IDs (para comparar antes × depois de desvincular): objetos com
 * o ID trocado pela posição + linhagem fora, e o fundo.
 */
export function stageShape(doc: EditorDoc, slide: SlideId): string {
  const r = resolvedOf(doc, slide);
  if (!r) return `sem resolver: ${slide}`;
  const strip = (o: SceneObject): unknown => {
    const { id: _i, aliases: _a, ...rest } = o as SceneObject & { aliases?: unknown };
    if (rest.kind === 'group') return { ...rest, children: (rest as GroupObject).children.map(strip) };
    return rest;
  };
  return JSON.stringify({ background: r.slide.background, objects: r.slide.objects.map(strip) });
}

/** Bytes do slide CRU no JSON canônico (o que é gravado). */
export function rawBytes(slide: Slide): number {
  return new TextEncoder().encode(serializeDocument(slide)).length;
}

/** Profundidade da cadeia de herança (0 = não herda). */
export function depthOf(doc: EditorDoc, id: SlideId): number {
  let n = 0;
  for (let cur = doc.slides[id]?.inherits?.from; cur !== undefined; cur = doc.slides[cur]?.inherits?.from) n++;
  return n;
}
