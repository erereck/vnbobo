/**
 * Apoio dos testes do player de VN (F5, P02): a fixture SINTÉTICA `vn` do formato servida ao player (manifesto de
 * build sintetizado) e um GERADOR de capítulos de N falas — com layout (F5: base + falas vinculadas IRMÃS, máquina de
 * escrever do layout) ou na Fala v0 (caixa e etiqueta com `text.role`, máquina de escrever na timeline, como os jogos
 * importados) — com escolhas, desafio (cartão), campo de texto, variáveis e mundo mudados no `onEnter`. Nada real:
 * nomes, textos e imagens sintéticos.
 */
import {
  checkProjectIntegrity,
  validateProject,
  validateSectionFile,
  type Action,
  type BuildManifest,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import type { GameScheduler } from '@vnbobo/runtime';
import vnProjectJson from '../../../format/fixtures/vn/project.json' with { type: 'json' };
import vnSectionJson from '../../../format/fixtures/vn/chapters/cena/main.json' with { type: 'json' };
import type { FakeFiles } from './boot.ts';

export const VN_IMAGE = 'b0bddbff73a4d537';

/**
 * Relógio do jogo ACELERADO (`GameScheduler`, `PlayerDeps.scheduler`): máquina de escrever, `afterMs` e a repetição do
 * pular andam `factor`× mais rápido (quadros a cada ~4 ms). Para os testes de fluxo (pular, voltar); o do Auto mede
 * no relógio de verdade.
 */
export function warpScheduler(factor = 8): GameScheduler {
  const t0 = performance.now();
  const now = (): number => (performance.now() - t0) * factor;
  return {
    now,
    frame(fn) {
      const t = setTimeout(() => fn(now()), 4);
      return { cancel: () => clearTimeout(t) };
    },
  };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function vnProject(): Project {
  return clone(vnProjectJson as unknown as Project);
}
export function vnSection(): SectionFile {
  return clone(vnSectionJson as unknown as SectionFile);
}

/** Manifesto de build para um projeto de UMA seção por capítulo (pedaços de `chunk` slides). */
export function manifestFor(project: Project, chunk = 50): BuildManifest {
  const sections: Record<string, string[]> = {};
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const n = Math.max(1, Math.ceil(sec.slides.length / chunk));
      sections[`${ch.id}/${sec.id}`] = Array.from({ length: n }, (_, i) => `chapters/${ch.id}/${sec.id}.${i}.json`);
    }
  const images: BuildManifest['images'] = {};
  for (const [id, a] of Object.entries(project.assets))
    if (a.kind === 'image')
      images[id] = { file: `media/${id}.png`, mime: 'image/png', bytes: 100, w: a.w ?? 4, h: a.h ?? 4 };
  return {
    format: 'novelo-build/1',
    projectId: project.id,
    builtAt: '2026-10-17T00:00:00.000Z',
    engineVersion: '0.0.0',
    images,
    media: {},
    fontsCss: 'fonts/fonts.css',
    sections,
    chunkSlides: chunk,
    tables: {},
    totalBytes: 100,
  };
}

/** Arquivos de `game/` (o `fetch` falso do `boot.ts`) para um projeto + as seções dele (por arquivo de seção). */
export function filesFor(project: Project, sections: Record<string, SectionFile>, chunk = 50): FakeFiles {
  const manifest = manifestFor(project, chunk);
  const files: FakeFiles = { 'project.json': project, 'build.json': manifest };
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const sf = sections[sec.file];
      if (!sf) throw new Error(`seção sem arquivo: ${sec.file}`);
      const byId = new Map(sf.slides.map((s) => [s.id, s]));
      const parts = manifest.sections[`${ch.id}/${sec.id}`] ?? [];
      parts.forEach((file, i) => {
        const ids = sec.slides.slice(i * chunk, (i + 1) * chunk);
        files[file] = { ...sf, slides: ids.map((id) => byId.get(id)).filter(Boolean) };
      });
    }
  for (const id of Object.keys(project.assets)) files[`media/${id}.png`] = 'PNG';
  files['fonts/fonts.css'] = "@font-face{font-family:X;src:url('x.woff2') format('woff2')}";
  files['fonts/x.woff2'] = 'WOFF2';
  return files;
}

/** A fixture `vn` como `game/`. */
export function vnFiles(): FakeFiles {
  const p = vnProject();
  return filesFor(p, { 'chapters/cena/main.json': vnSection() });
}

export interface SynthOptions {
  /** Falas (slides de fala) — os slides especiais vêm além delas. */
  lines: number;
  /** `layout` = F5 (base + falas vinculadas com o layout `fala` da fixture); `v0` = caixas com `text.role`. */
  mode?: 'layout' | 'v0';
  /** Depois de qual fala (1-based) entra um slide de ESCOLHA. */
  choiceAfter?: number[];
  /** Depois de qual fala entra um DESAFIO (cartão "Vencer / Perder / Pular": módulo que a engine não tem). */
  challengeAfter?: number[];
  /** Depois de qual fala entra um slide de fala com CAMPO DE TEXTO. */
  inputAfter?: number[];
  /**
   * Depois de qual fala entra um PASSO DE MOVIMENTO (`afterMs: 0`, sem "tocar em qualquer lugar" — avança sozinho;
   * com layout, herda da base e anda com o sprite por sobrescrita, como o `cena.s4` da fixture `vn`).
   */
  stepAfter?: number[];
  /**
   * Depois de qual fala entra um slide de fala COM TEMPO (`tapAnywhere` E `afterMs: timedMs`, uma caixa da Fala v0):
   * aceita o toque, mas avança sozinho.
   */
  timedAfter?: number[];
  /** `afterMs` dos slides de `timedAfter` (padrão 0). */
  timedMs?: number;
  /** Texto da fala i (padrão "Fala i: …"). */
  text?: (i: number) => string;
}

export interface Synth {
  project: Project;
  section: SectionFile;
  /** Todos os slides na ordem. */
  order: string[];
  /** Só as FALAS, na ordem (`lineIds[i - 1]` = a fala i). */
  lineIds: string[];
  /** Slides especiais. */
  choices: string[];
  challenges: string[];
  inputs: string[];
  /** Passos de movimento (`stepAfter`) e slides de fala com tempo (`timedAfter`). */
  steps: string[];
  timed: string[];
  files: FakeFiles;
}

const text = (
  t: string,
  size = 22,
  extra: Partial<NonNullable<ShapeObject['text']>> = {},
): NonNullable<ShapeObject['text']> => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text: t, font: 'Carlito', size, color: '#FFFFFF' }] }],
  ...extra,
});

function shape(id: string, x: number, y: number, w: number, hh: number, extra: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h: hh,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#20304080' },
    ...extra,
  } as ShapeObject;
}

const NAMES = [
  { name: 'Ana', color: '#D2486C', id: 'ana' },
  { name: 'Beto', color: '#2F6FDB', id: 'beto' },
];

/** Capítulo sintético (regras no topo). IDs `c.s<n>`; capítulo `cap`, seção `main`. */
export function synthChapter(opts: SynthOptions): Synth {
  const project = vnProject();
  const mode = opts.mode ?? 'layout';
  const slides: Slide[] = [];
  const order: string[] = [];
  const lineIds: string[] = [];
  const choices: string[] = [];
  const challenges: string[] = [];
  const inputs: string[] = [];
  const steps: string[] = [];
  const timed: string[] = [];
  let n = 0;
  const next = (): string => `c.s${++n}`;
  const speech = (i: number): string => opts.text?.(i) ?? `Fala ${i}: uma frase sintética de teste para ler.`;
  const tap = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] as Action[] };
  const onEnter = (i: number): Action[] => {
    const out: Action[] = [];
    if (i % 3 === 0) out.push({ do: 'setVar', name: 'pontos', op: 'add', value: '1' });
    if (i % 5 === 0) out.push({ do: 'hide', targets: ['c.s1/3'] });
    if (i % 7 === 0) out.push({ do: 'show', targets: ['c.s1/3'] });
    return out;
  };
  const base = 'c.s1';
  for (let i = 1; i <= opts.lines; i++) {
    const id = next();
    const who = NAMES[i % 2] as (typeof NAMES)[number];
    let slide: Slide;
    if (mode === 'layout') {
      slide =
        i === 1
          ? ({
              id,
              kind: 'dialogue',
              hidden: false,
              background: { type: 'solid', color: '#223344' },
              layout: 'fala',
              objects: [
                { id: 'c.s1/2', name: 'Ana', kind: 'image', x: 80, y: 80, w: 200, h: 300, image: { asset: VN_IMAGE } },
                {
                  id: 'c.s1/3',
                  name: 'Beto',
                  kind: 'image',
                  x: 680,
                  y: 80,
                  w: 200,
                  h: 300,
                  image: { asset: VN_IMAGE },
                },
              ],
              advance: tap,
              line: { speaker: who.id, runs: [{ text: speech(i) }] },
            } as unknown as Slide)
          : ({
              id,
              kind: 'dialogue',
              hidden: false,
              background: { type: 'none' },
              inherits: { from: base },
              objects: [],
              advance: tap,
              line: { speaker: who.id, runs: [{ text: speech(i) }] },
            } as unknown as Slide);
    } else {
      // caixa e etiqueta com IDs próprios (o 1º slide também tem os sprites `c.s1/2` e `c.s1/3`)
      const box = `${id}/20`;
      const tag = `${id}/21`;
      slide = {
        id,
        kind: 'dialogue',
        hidden: false,
        background: { type: 'solid', color: '#223344' },
        objects: [
          ...(i === 1
            ? [
                { id: 'c.s1/2', name: 'Ana', kind: 'image', x: 80, y: 80, w: 200, h: 300, image: { asset: VN_IMAGE } },
                {
                  id: 'c.s1/3',
                  name: 'Beto',
                  kind: 'image',
                  x: 680,
                  y: 80,
                  w: 200,
                  h: 300,
                  image: { asset: VN_IMAGE },
                },
              ]
            : []),
          shape(box, 120, 390, 720, 120, { text: text(speech(i), 22, { role: 'dialogue' }) }),
          shape(tag, 130, 345, 180, 40, {
            fill: { type: 'solid', color: `${who.color}CC` },
            text: text(who.name, 18, { role: 'speaker' }),
          }),
        ] as SceneObject[],
        timeline: {
          main: [
            {
              trigger: 'auto',
              effects: [
                {
                  target: { object: box },
                  class: 'entr',
                  start: 'with',
                  delay: 0,
                  iterate: { type: 'letter', interval: { ms: 15 } },
                  behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
                },
              ],
            },
          ],
        },
        advance: tap,
      } as unknown as Slide;
    }
    const enter = onEnter(i);
    if (enter.length) slide.onEnter = enter;
    slides.push(slide);
    order.push(id);
    lineIds.push(id);
    if (opts.choiceAfter?.includes(i)) {
      const cid = next();
      const a = `${cid}/2`;
      const b = `${cid}/3`;
      slides.push({
        id: cid,
        kind: 'dialogue',
        hidden: false,
        background: { type: 'solid', color: '#112233' },
        objects: [
          shape(a, 300, 180, 360, 60, { ui: true, text: text('Opção A'), on: { click: [{ do: 'next' }] } }),
          shape(b, 300, 280, 360, 60, {
            ui: true,
            text: text('Opção B'),
            on: { click: [{ do: 'setVar', name: 'pontos', op: 'add', value: '10' }, { do: 'next' }] },
          }),
        ] as SceneObject[],
        choices: { items: [a, b] },
        advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
      } as unknown as Slide);
      order.push(cid);
      choices.push(cid);
    }
    if (opts.challengeAfter?.includes(i)) {
      const cid = next();
      slides.push({
        id: cid,
        kind: 'minigame',
        hidden: false,
        background: { type: 'solid', color: '#000000' },
        objects: [],
        challenge: { title: 'Desafio sintético', module: 'enigma', onWin: [{ do: 'next' }], onLose: [{ do: 'next' }] },
        advance: { onClick: false },
      } as unknown as Slide);
      order.push(cid);
      challenges.push(cid);
    }
    if (opts.inputAfter?.includes(i)) {
      const cid = next();
      slides.push({
        id: cid,
        kind: 'dialogue',
        hidden: false,
        background: { type: 'solid', color: '#112233' },
        objects: [
          shape(`${cid}/2`, 120, 390, 720, 120, { text: text('Qual é o seu nome?', 22, { role: 'dialogue' }) }),
          {
            id: `${cid}/3`,
            name: 'Campo',
            kind: 'control',
            x: 300,
            y: 200,
            w: 360,
            h: 50,
            control: { type: 'textInput', variable: 'nome' },
          },
        ] as SceneObject[],
        advance: tap,
      } as unknown as Slide);
      order.push(cid);
      inputs.push(cid);
    }
    if (opts.stepAfter?.includes(i)) {
      const cid = next();
      slides.push(
        (mode === 'layout'
          ? {
              id: cid,
              kind: 'cutscene',
              hidden: false,
              background: { type: 'none' },
              inherits: { from: base },
              objects: [],
              overrides: { 'c.s1/2': { x: 80 + 40 * (steps.length + 1) } },
              advance: { onClick: false, afterMs: 0 },
            }
          : {
              id: cid,
              kind: 'cutscene',
              hidden: false,
              background: { type: 'solid', color: '#223344' },
              objects: [],
              advance: { onClick: false, afterMs: 0 },
            }) as unknown as Slide,
      );
      order.push(cid);
      steps.push(cid);
    }
    if (opts.timedAfter?.includes(i)) {
      const cid = next();
      slides.push({
        id: cid,
        kind: 'dialogue',
        hidden: false,
        background: { type: 'solid', color: '#223344' },
        objects: [
          shape(`${cid}/2`, 120, 390, 720, 120, { text: text(`Fala com tempo ${cid}.`, 22, { role: 'dialogue' }) }),
        ] as SceneObject[],
        advance: { ...tap, afterMs: opts.timedMs ?? 0 },
      } as unknown as Slide);
      order.push(cid);
      timed.push(cid);
    }
  }
  const end = next();
  slides.push({
    id: end,
    kind: 'cutscene',
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects: [shape(`${end}/2`, 280, 220, 400, 100, { text: text('FIM') })],
    advance: { onClick: false },
  } as unknown as Slide);
  order.push(end);
  project.id = 'vnsynth';
  project.title = 'Capítulo sintético';
  project.start = 'c.s1';
  project.chapters = [
    {
      id: 'cap',
      title: 'Capítulo',
      start: 'c.s1',
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap/main.json', slides: order }],
    },
  ] as Project['chapters'];
  project.variables = [
    { name: 'pontos', type: 'number', initial: 0, scope: 'series' },
    { name: 'nome', type: 'string', initial: '', scope: 'series' },
  ] as Project['variables'];
  project.modules = [{ id: 'enigma', entry: 'builtin:enigma-sintetico', title: 'Enigma' }] as NonNullable<
    Project['modules']
  >;
  project.player = { ...project.player, typewriterSpeed: 1 };
  const section = { format: 'novelo/1', chapter: 'cap', section: 'main', slides } as unknown as SectionFile;
  // o gerador só entrega o que o formato aceita (o player valida cada pedaço)
  const vp = validateProject(project);
  if (!vp.ok) throw new Error(`projeto sintético inválido: ${JSON.stringify(vp.errors.slice(0, 3))}`);
  const vs = validateSectionFile(section, { f5: 'accept' });
  if (!vs.ok) throw new Error(`seção sintética inválida: ${JSON.stringify(vs.errors.slice(0, 3))}`);
  const bad = checkProjectIntegrity(project, [section]).filter((i) => i.severity === 'error');
  if (bad.length) throw new Error(`capítulo sintético sem integridade: ${JSON.stringify(bad.slice(0, 3))}`);
  const files = filesFor(project, { 'chapters/cap/main.json': section });
  return { project, section, order, lineIds, choices, challenges, inputs, steps, timed, files };
}
