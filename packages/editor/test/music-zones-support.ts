/**
 * Apoio dos testes das ZONAS DE MÚSICA (V06): projetos SINTÉTICOS descritos por um PADRÃO de música por seção —
 * uma letra por slide: `a`…`h` = faixa `t-a`…`t-h` (explícita), `A`…`H` = a mesma faixa com `restart` e `fadeInMs`
 * (atributos de INÍCIO de zona), `.` = silêncio (`bgm: null`), `-` = sem música própria (continua). Nada dos jogos.
 */
import type { BgmCue, Project, SectionFile, Slide } from '@vnbobo/format';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { AUDIO, syntheticProject } from './doc-fixture.ts';

export const TRACK_LETTERS = 'abcdefgh';
export const trackOf = (letter: string): string => `t-${letter.toLowerCase()}`;

/** `bgm` de uma letra do padrão. */
export function bgmOf(ch: string): BgmCue | null | undefined {
  if (ch === '-') return undefined;
  if (ch === '.') return null;
  const lower = ch.toLowerCase();
  if (!TRACK_LETTERS.includes(lower)) throw new Error(`letra inválida no padrão: ${ch}`);
  return ch === lower ? { track: trackOf(lower) } : { track: trackOf(lower), restart: true, fadeInMs: 500 };
}

/** Letra de um `bgm` (o inverso de `bgmOf`). */
export function letterOf(bgm: BgmCue | null | undefined): string {
  if (bgm === undefined) return '-';
  if (bgm === null) return '.';
  const l = bgm.track.slice(2);
  return bgm.restart || bgm.fadeInMs !== undefined ? l.toUpperCase() : l;
}

const slideOf = (id: string, ch: string, hidden: boolean): Slide => {
  const bgm = bgmOf(ch);
  return {
    id,
    hidden,
    background: { type: 'solid', color: '#FFFFFF' },
    objects: [],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    ...(bgm !== undefined ? { bgm } : {}),
  };
};

/**
 * Projeto com os capítulos dados (`{ z: ['--aaa', 'aa..b'] }` = capítulo `z` com 2 seções). IDs `<capítulo>.s<n>`
 * (n contando o capítulo inteiro, 1-based). `hiddenEvery` oculta 1 slide a cada N (os ocultos também têm música).
 */
export function patternProject(
  chapters: Record<string, readonly string[]>,
  opts: { hiddenEvery?: number } = {},
): { project: Project; sections: SectionFile[] } {
  const base = syntheticProject().project;
  const sections: SectionFile[] = [];
  const projectChapters: Project['chapters'] = [];
  for (const [c, secs] of Object.entries(chapters)) {
    let n = 0;
    const list: Project['chapters'][number]['sections'] = [];
    secs.forEach((pat, si) => {
      const slides: Slide[] = [...pat].map((ch) => {
        n++;
        return slideOf(`${c}.s${n}`, ch, !!opts.hiddenEvery && n % opts.hiddenEvery === 0);
      });
      const id = `sec${si + 1}`;
      const hidden = slides.filter((s) => s.hidden).map((s) => s.id);
      list.push({
        id,
        title: `Seção ${si + 1}`,
        file: `chapters/${c}/${id}.json`,
        slides: slides.map((s) => s.id),
        ...(hidden.length ? { hidden } : {}),
      });
      sections.push({ format: 'novelo/1', chapter: c, section: id, slides });
    });
    projectChapters.push({ id: c, title: `Capítulo ${c.toUpperCase()}`, start: `${c}.s1`, sections: list });
  }
  const first = projectChapters[0]?.start ?? 'z.s1';
  const project: Project = {
    ...base,
    id: 'zonas',
    title: 'Zonas sintéticas',
    start: first,
    chapters: projectChapters,
    variables: [],
    characters: [],
    tracks: [...TRACK_LETTERS].map((l) => ({ id: trackOf(l), asset: AUDIO, title: `Faixa ${l.toUpperCase()}` })),
  };
  return { project, sections };
}

export function patternDoc(
  chapters: Record<string, readonly string[]>,
  opts: { hiddenEvery?: number } = {},
): EditorDoc {
  const { project, sections } = patternProject(chapters, opts);
  return createDoc(project, sections);
}

/** O padrão atual de um capítulo (seções separadas por `|`). */
export function patternOf(doc: EditorDoc, chapter: string): string {
  const c = doc.project.chapters.find((x) => x.id === chapter);
  if (!c) throw new Error(`capítulo ${chapter}?`);
  return c.sections.map((s) => s.slides.map((id) => letterOf(doc.slides[id]?.bgm)).join('')).join('|');
}

/** PRNG com semente (mulberry32) — sorteios reprodutíveis. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Trechos calculados de forma INDEPENDENTE (sem o código do editor), direto dos `bgm` na ordem de cada capítulo:
 * `[capítulo, tipo, faixa, 1º slide, último slide]` — o "gabarito" que as zonas desenhadas têm de igualar.
 */
export function independentRuns(
  project: Pick<Project, 'chapters'>,
  slideById: (id: string) => Pick<Slide, 'bgm'> | undefined,
): [string, 'track' | 'silence', string | null, string, string][] {
  const out: [string, 'track' | 'silence', string | null, string, string][] = [];
  for (const c of project.chapters) {
    const ids = c.sections.flatMap((s) => s.slides);
    let cur: { key: string; first: string; last: string } | null = null;
    const flush = (): void => {
      if (!cur) return;
      if (cur.key === 'null') out.push([c.id, 'silence', null, cur.first, cur.last]);
      else if (cur.key.startsWith('t:')) out.push([c.id, 'track', cur.key.slice(2), cur.first, cur.last]);
    };
    for (const id of ids) {
      const b = slideById(id)?.bgm;
      const key = b === undefined ? 'none' : b === null ? 'null' : `t:${b.track}`;
      if (cur && cur.key === key) cur.last = id;
      else {
        flush();
        cur = { key, first: id, last: id };
      }
    }
    flush();
  }
  return out;
}
