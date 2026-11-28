/**
 * Apoio dos testes dos BLOCOS DE FALAS da faixa (V09 — docs/PLANO_F5.md, V09): um GERADOR com semente de projetos
 * de falas SINTÉTICOS (sobre o `project.json` da fixture `vn` do formato — layouts `fala`/`nvl`/`chat`/`balao`,
 * personagens `ana`/`beto`) em várias seções e capítulos — cenas ADV (base + falas irmãs + passos), páginas NVL/chat
 * com `clear`, 2ª conversa da mesma base mais adiante, base noutra seção, seções "IMPORTADAS" (cada slide com
 * `origin`, às vezes com um buraco na numeração) com cenas ADV coladas no MESMO fundo ou não — e um GABARITO
 * independente dos blocos pela regra do PLANO (lê a herança CRUA; a página, o comportamento e o fundo pelo
 * `resolveSlide` do formato, sem o código do editor). Nada dos jogos.
 */
import { resolveSlide, STAGE_DEFAULT, type Project, type SectionFile, type Slide, type SlideId } from '@vnbobo/format';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { rng, vnProject } from './doc-link-support.ts';

const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

/** Asset de imagem da fixture `vn` (o fundo de tela cheia dos cenários sorteados). */
const BACKDROP_ASSET = 'b0bddbff73a4d537';
/** Cenários sorteados: o preenchimento do slide e, no 3º, uma imagem de tela cheia por baixo. */
const BACKDROPS = [
  { color: '#335577', image: false },
  { color: '#553311', image: false },
  { color: '#335577', image: true },
] as const;

function base(id: SlideId, layout: string, text: string, backdrop = 0): Slide {
  const b = BACKDROPS[backdrop] ?? BACKDROPS[0];
  return {
    id,
    name: text,
    hidden: false,
    kind: 'dialogue',
    background: { type: 'solid', color: b.color },
    objects: [
      ...(b.image
        ? [
            {
              id: `${id}/0`,
              name: 'Fundo',
              kind: 'image' as const,
              x: 0,
              y: 0,
              w: 960,
              h: 540,
              image: { asset: BACKDROP_ASSET },
            },
          ]
        : []),
      {
        id: `${id}/1`,
        name: 'Sprite',
        kind: 'shape',
        x: 40,
        y: 120,
        w: 80,
        h: 160,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#3366AA' },
      },
    ],
    advance: ADVANCE,
    layout,
    line: { speaker: 'ana', runs: [{ text }] },
  };
}

function linked(id: SlideId, from: SlideId, text: string | null, extra: Partial<Slide> = {}): Slide {
  return {
    id,
    hidden: false,
    kind: 'dialogue',
    inherits: { from },
    background: { type: 'none' },
    objects: [],
    advance: ADVANCE,
    ...(text !== null ? { line: { speaker: text.length % 2 ? 'ana' : 'beto', runs: [{ text }] } } : {}),
    ...extra,
  };
}

function plain(id: SlideId): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects: [],
    advance: { onClick: false },
  };
}

export interface GeneratedProject {
  doc: EditorDoc;
  /** Quantos slides de cada tipo o gerador pôs (para conferir a cobertura dos sorteios). */
  counts: {
    adv: number;
    nvl: number;
    chat: number;
    clears: number;
    layoutSwaps: number;
    steps: number;
    secondTalks: number;
    crossSection: number;
    /** Cenas ADV de seção importada coladas na anterior: no MESMO fundo (junção da compactação) ou noutro. */
    gluedSame: number;
    gluedOther: number;
    /** Buracos na numeração do original (a junção não vale). */
    gaps: number;
  };
}

/**
 * Projeto sorteado (`seed`): 1–3 capítulos × 1–3 seções; em cada seção, uma sequência de peças — slide comum, cena
 * ADV (base + 1–8 falas irmãs, às vezes um passo de movimento seguido de falas que herdam dele), página NVL/chat
 * (cadeia de 2–9 falas, às vezes com `clear` no meio), 2ª conversa de uma base já usada (mais adiante, às vezes noutra
 * seção). Metade das seções é "importada": cada slide ganha `origin` (arquivo do capítulo, posição seguida — às vezes
 * com um buraco) e a cena ADV seguinte repete o cenário da anterior metade das vezes. IDs `<capítulo>.s<n>`.
 */
export function generateProject(seed: number): GeneratedProject {
  const r = rng(seed);
  const pick = (n: number): number => Math.floor(r() * n);
  const { project: vn } = vnProject();
  const counts = {
    adv: 0,
    nvl: 0,
    chat: 0,
    clears: 0,
    layoutSwaps: 0,
    steps: 0,
    secondTalks: 0,
    crossSection: 0,
    gluedSame: 0,
    gluedOther: 0,
    gaps: 0,
  };
  const chapters: Project['chapters'] = [];
  const files: SectionFile[] = [];
  const advBases: { id: SlideId; chapter: string; section: string }[] = [];
  const nChapters = 1 + pick(3);
  for (let ci = 0; ci < nChapters; ci++) {
    const cid = `k${ci + 1}`;
    let n = 0;
    const next = (): SlideId => `${cid}.s${++n}`;
    const sections: Project['chapters'][number]['sections'] = [];
    const nSections = 1 + pick(3);
    let pos = 0;
    for (let si = 0; si < nSections; si++) {
      const sid = `sec${si + 1}`;
      const slides: Slide[] = [];
      const imported = pick(2) === 0;
      let lastBackdrop = -1;
      let lastWasAdv = false;
      const pieces = 2 + pick(6);
      for (let p = 0; p < pieces; p++) {
        const kind = pick(10);
        const adv = kind >= 2 && kind < 6;
        if (!adv) lastWasAdv = false;
        if (kind < 2) {
          slides.push(plain(next()));
        } else if (kind < 6) {
          counts.adv++;
          const b = next();
          // a cena seguinte no MESMO cenário (o caso da compactação) metade das vezes
          const backdrop = lastBackdrop >= 0 && pick(2) === 0 ? lastBackdrop : pick(BACKDROPS.length);
          if (imported && lastWasAdv) {
            if (backdrop === lastBackdrop) counts.gluedSame++;
            else counts.gluedOther++;
          }
          lastBackdrop = backdrop;
          lastWasAdv = true;
          slides.push(base(b, 'fala', `cena ${b}`, backdrop));
          advBases.push({ id: b, chapter: cid, section: sid });
          const lines = 1 + pick(8);
          let from = b;
          for (let i = 0; i < lines; i++) {
            if (i > 0 && pick(6) === 0) {
              // passo de movimento (sem fala) e as falas seguintes herdam dele
              counts.steps++;
              const step = next();
              slides.push(linked(step, b, null, { overrides: { [`${b}/1`]: { x: 200 + i * 10 } } }));
              from = step;
              continue;
            }
            const id = next();
            slides.push(linked(id, from, `fala ${id}`));
          }
        } else if (kind < 8) {
          const chat = pick(3) === 0;
          if (chat) counts.chat++;
          else counts.nvl++;
          const b = next();
          slides.push(base(b, chat ? 'chat' : 'nvl', `página ${b}`));
          const lines = 1 + pick(8);
          let prev = b;
          for (let i = 0; i < lines; i++) {
            const id = next();
            const clear = i > 0 && pick(4) === 0;
            if (clear) counts.clears++;
            // às vezes a cadeia TROCA de layout (NVL ↔ chat): a página recomeça ali
            const swap = i > 0 && !clear && pick(7) === 0;
            if (swap) counts.layoutSwaps++;
            const s = linked(id, prev, `fala ${id}`, swap ? { layout: chat ? 'nvl' : 'chat' } : {});
            slides.push(clear && s.line ? { ...s, line: { ...s.line, clear: true } } : s);
            prev = id;
          }
        } else if (advBases.length) {
          // 2ª conversa de uma base ADV já usada (às vezes noutra seção/capítulo)
          counts.secondTalks++;
          const from = advBases[pick(advBases.length)] as (typeof advBases)[number];
          if (from.chapter !== cid || from.section !== sid) counts.crossSection++;
          slides.push(plain(next()));
          const lines = 1 + pick(4);
          for (let i = 0; i < lines; i++) {
            const id = next();
            slides.push(linked(id, from.id, `de volta ${id}`));
          }
        } else slides.push(plain(next()));
      }
      // seção importada: a posição de cada slide no arquivo original (às vezes um buraco — um slide que saiu)
      const placed = imported
        ? slides.map((s) => {
            if (pick(12) === 0) {
              pos++;
              counts.gaps++;
            }
            pos++;
            return { ...s, origin: { file: `${cid}.pptm`, index: pos, sldId: 255 + pos } };
          })
        : slides;
      slides.splice(0, slides.length, ...placed);
      const file = `chapters/${cid}/${sid}.json`;
      sections.push({ id: sid, title: `Seção ${si + 1}`, file, slides: slides.map((s) => s.id) });
      files.push({ format: 'novelo/1', chapter: cid, section: sid, slides });
    }
    const first = sections[0]?.slides[0] as SlideId;
    chapters.push({
      ...(vn.chapters[0] as Project['chapters'][number]),
      id: cid,
      title: `Cap ${ci + 1}`,
      start: first,
      sections,
    });
  }
  const project: Project = { ...vn, id: `blocos-${seed}`, start: chapters[0]?.start as SlideId, chapters };
  return { doc: createDoc(project, files), counts };
}

/** Bloco do gabarito: os slides, a cena e se é página. */
export interface GoldBlock {
  slides: SlideId[];
  /** Cenas (raízes) na ordem; a 1ª é a do 1º slide. */
  scenes: SlideId[];
  page: boolean;
}

/**
 * Quando duas cenas coladas ficam no MESMO bloco: `compaction` = a regra da V09 (só as que vieram de slides seguidos
 * do mesmo arquivo importado e mostram o mesmo fundo); `never` = a regra do PLANO pura (um bloco por família/cena);
 * `always` = a "conversa" da 1ª entrega (toda cena colada; para medir).
 */
export type GoldJoin = 'compaction' | 'never' | 'always';

/**
 * Gabarito INDEPENDENTE dos blocos, pela regra do PLANO (V09: "por família/cena — a base + o trecho contíguo dos
 * dependentes; NVL/chat = a página"): cena = raiz da herança CRUA (`inherits.from` até o fim); membro = vinculado ou
 * com quem herde dele; o `resolveSlide` do formato diz o comportamento (NVL/chat), a página e o fundo de cada slide
 * (TODOS resolvidos, sem atalho; o fundo, o da base resolvida). Corte entre dois slides de família vizinhos: na MESMA cena, quando o de baixo começa
 * a página (a 1ª fala da página é a dele) e o de cima mostra uma página; entre cenas DIFERENTES, sempre — menos na
 * junção da compactação (`join`), e nunca junto quando um dos dois é de NVL/chat. Bloco = trecho de ≥ 2 na seção.
 */
export function goldBlocks(doc: EditorDoc, join: GoldJoin = 'compaction'): GoldBlock[] {
  const all = Object.values(doc.slides);
  const hasDeps = new Set(all.flatMap((s) => (s.inherits ? [s.inherits.from] : [])));
  const lookup = (id: SlideId): Slide | undefined => doc.slides[id];
  const stage = doc.project.stage ?? STAGE_DEFAULT;
  const ctx = { stage, characters: doc.project.characters, layouts: doc.project.layouts };
  const sceneOf = (id: SlideId): SlideId => {
    let cur = id;
    for (let k = 0; k < 100; k++) {
      const from = doc.slides[cur]?.inherits?.from;
      if (!from || !doc.slides[from]) return cur;
      cur = from;
    }
    return cur;
  };
  const resolved = (id: SlideId) => {
    try {
      return resolveSlide(ctx, id, lookup);
    } catch {
      return null;
    }
  };
  const nvl = (id: SlideId): boolean => {
    const b = resolved(id)?.behavior;
    return b === 'nvl' || b === 'chat';
  };
  const pageStart = (id: SlideId): boolean => nvl(id) && resolved(id)?.lines[0]?.slide === id;
  const onPage = (id: SlideId): boolean => nvl(id) && (resolved(id)?.lines.length ?? 0) > 0;
  /** O fundo da cena: o da base resolvida — o preenchimento + a imagem visível de tela cheia (≥ 90 %) mais de baixo. */
  const backdrop = (scene: SlideId): string | null => {
    const slide = resolved(scene)?.slide;
    if (!slide) return null;
    const full = slide.objects.find(
      (o) => o.kind === 'image' && o.hidden !== true && o.w >= 0.9 * stage.w && o.h >= 0.9 * stage.h,
    );
    return JSON.stringify([slide.background ?? null, full?.kind === 'image' ? full.image.asset : null]);
  };
  const sameScene = (a: SlideId, b: SlideId): boolean => {
    if (join === 'never') return false;
    if (join === 'always') return true;
    const oa = doc.slides[a]?.origin;
    const ob = doc.slides[b]?.origin;
    if (!oa || !ob || oa.file !== ob.file || ob.index !== oa.index + 1) return false;
    const x = backdrop(sceneOf(a));
    return x !== null && x === backdrop(sceneOf(b));
  };
  const out: GoldBlock[] = [];
  for (const c of doc.project.chapters) {
    for (const s of c.sections) {
      let cur: GoldBlock | null = null;
      const flush = (): void => {
        if (cur && cur.slides.length >= 2) out.push(cur);
        cur = null;
      };
      for (const id of s.slides) {
        const raw = doc.slides[id];
        if (!raw || (!raw.inherits && !hasDeps.has(id))) {
          flush();
          continue;
        }
        const scene = sceneOf(id);
        const prev = cur?.slides[cur.slides.length - 1];
        const prevScene = cur?.scenes[cur.scenes.length - 1];
        const cut =
          !cur ||
          !prev ||
          (scene === prevScene ? pageStart(id) && onPage(prev) : nvl(prev) || nvl(id) || !sameScene(prev, id));
        if (!cut && cur) {
          cur.slides.push(id);
          if (scene !== prevScene) cur.scenes.push(scene);
          continue;
        }
        flush();
        cur = { slides: [id], scenes: [scene], page: nvl(id) };
      }
      flush();
    }
  }
  return out;
}
