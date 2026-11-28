// @vitest-environment node
/**
 * ZONAS DE MÚSICA (V06 — docs/PLANO_F5.md, V06): os trechos (visão dos `bgm`) e os comandos — arrastar a borda
 * (`zoneEdge`), Parar Música Aqui, Nova Zona —, com projetos SINTÉTICOS (padrões de `music-zones-support.ts`), um
 * teste de PROPRIEDADE com sorteio e o SUB importado (cópia em pasta temporária, `skipIf`):
 *
 * - as zonas = as faixas calculadas dos `bgm` de forma independente (mesma contagem, 0 diferença de limites);
 * - arrastar a borda de uma zona de 30 para 40 slides = 1 entrada, 10 slides com `bgm`, só as seções tocadas no
 *   `changedSince`;
 * - reordenar slides não muda a música de nenhum slide (o `bgm` de cada um fica igual; as zonas são recalculadas).
 */
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyPatches } from 'immer';
import { afterAll, describe, expect, it } from 'vitest';
import { CommandError, runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  extendAboveArgs,
  musicMap,
  musicZones,
  newMusicZone,
  stopMusicHere,
  suggestedZoneEnd,
  zoneEdge,
  type MusicRun,
  type ZoneEdgeArgs,
} from '../src/doc/commands/music-zones.ts';
import { moveSlides, newSlide } from '../src/doc/commands/slides.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { changedSince, createDoc, placeOf, sectionKey, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { visibleHandles, visibleSpans, zoneLayout } from '../src/music/zones/geometry.ts';
import { buildRows, rowMetrics, rowOffsets } from '../src/thumbnails/virtual.ts';
import { docProblems, shape, validateChanged } from './doc-fixture.ts';
import {
  independentRuns,
  patternDoc,
  patternOf,
  patternProject,
  seeded,
  TRACK_LETTERS,
  trackOf,
} from './music-zones-support.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';
import { copySub, folderSource, HAS_SUB, SUB_TEST_TIMEOUT_MS } from './thumbnails-support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  // depois de CADA comando: válido, íntegro e o desfazer devolve o documento igual
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}
const after = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A): EditorDoc => run(doc, cmd, args).doc;

/** Um capítulo `z` com o padrão (seções separadas por `|`). */
const docOf = (pattern: string, opts: { hiddenEvery?: number } = {}): EditorDoc =>
  patternDoc({ z: pattern.split('|') }, opts);
const id = (n: number): string => `z.s${n + 1}`;
const edge = (pattern: string, slide: number, e: 'start' | 'end', to: number): string => {
  const doc = docOf(pattern);
  return patternOf(after(doc, zoneEdge, { slide: id(slide), edge: e, to: id(to) }), 'z');
};
const short = (r: MusicRun): string => `${r.kind}${r.track ? `:${r.track}` : ''}@${r.start}-${r.end}`;

describe('trechos de música (visão dos bgm)', () => {
  it('zonas, silêncios e "continua" na ordem do capítulo, atravessando seções; nunca atravessam capítulos', () => {
    const doc = patternDoc({ z: ['--aaa', 'aa..b', 'bb--'], y: ['aa', 'a.'] });
    const map = musicMap(doc);
    expect(map.chapters.map((m) => m.runs.map(short))).toEqual([
      ['continue@0-1', 'track:t-a@2-6', 'silence@7-8', 'track:t-b@9-11', 'continue@12-13'],
      ['track:t-a@0-2', 'silence@3-3'],
    ]);
    expect(musicZones(map).map(short)).toEqual(['track:t-a@2-6', 'track:t-b@9-11', 'track:t-a@0-2']);
    expect(map.runOf('z.s5')?.track).toBe('t-a');
    expect(map.where('y.s2')).toMatchObject({ index: 1 });
    // memoizado pelas referências do documento
    expect(musicMap(doc)).toBe(map);
    // volume diferente na mesma faixa = a mesma zona
    const vol = patternProject({ z: ['aaaa'] });
    vol.sections[0]!.slides[2]!.bgm = { track: 't-a', volume: 0.5 };
    expect(musicMap(createDoc(vol.project, vol.sections)).chapters[0]!.runs.map(short)).toEqual(['track:t-a@0-3']);
  });

  it('seção ainda não carregada = trecho "loading" (não desenha nem edita)', () => {
    const { project, sections } = patternProject({ z: ['aa', 'bb', 'aa'] });
    const doc = createDoc(project, [sections[0]!, sections[2]!]);
    expect(musicMap(doc).chapters[0]!.runs.map(short)).toEqual(['track:t-a@0-1', 'loading@2-3', 'track:t-a@4-5']);
    expect(() => runCommand(doc, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'z.s3' }, ctx())).toThrow(/carregando/);
  });

  it('= os trechos calculados de forma INDEPENDENTE (todos os tipos de trecho, ocultos, 3 seções)', () => {
    const doc = docOf('--aAaa..|-bb..b|cc--', { hiddenEvery: 4 });
    const runs = musicMap(doc).chapters.flatMap((m) =>
      m.runs
        .filter((r) => r.kind === 'track' || r.kind === 'silence')
        .map((r) => [m.chapter, r.kind, r.track, m.ids[r.start], m.ids[r.end]]),
    );
    expect(runs).toEqual(independentRuns(doc.project, (x) => doc.slides[x]));
  });
});

describe('arrastar a borda (zoneEdge): os slides entre a borda antiga e a nova tocam o lado que cresce', () => {
  it('estender e encolher pelo FIM', () => {
    expect(edge('aaa--', 0, 'end', 4)).toBe('aaaaa');
    expect(edge('aaabbb', 0, 'end', 4)).toBe('aaaaab'); // a zona de baixo encolhe
    expect(edge('aaaabb', 0, 'end', 1)).toBe('aabbbb'); // a de baixo cresce
    expect(edge('aaaa--', 0, 'end', 1)).toBe('aa..--'); // fim da música: os que saem ficam em SILÊNCIO
    expect(edge('aaaa..', 0, 'end', 1)).toBe('aa....');
    expect(edge('aaaa', 0, 'end', 1)).toBe('aa..'); // fim do capítulo
  });

  it('estender e encolher pelo INÍCIO', () => {
    expect(edge('--aaa', 2, 'start', 0)).toBe('aaaaa');
    expect(edge('--aaaa', 2, 'start', 4)).toBe('----aa'); // o trecho "continua" de cima cresce
    expect(edge('bbaaaa', 2, 'start', 4)).toBe('bbbbaa');
    expect(edge('..aaaa', 2, 'start', 4)).toBe('....aa');
  });

  it('silêncio também tem bordas; borda COMPARTILHADA = a mesma fronteira pelos dois lados', () => {
    expect(edge('aa..--', 2, 'end', 4)).toBe('aa...-');
    expect(edge('aa...-', 2, 'end', 2)).toBe('aa.---');
    expect(edge('aa...', 2, 'start', 4)).toBe('aaaa.');
    for (const [a, b] of [
      [5, 6],
      [1, 2],
      [6, 7],
    ] as const) {
      expect(edge('aaaabbbb', 0, 'end', a)).toBe(edge('aaaabbbb', 4, 'start', b));
    }
  });

  it('atravessa seções (as duas entram no changedSince); recusas claras', () => {
    const doc = docOf('aaa|---|bb');
    const r = run(doc, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'z.s5' });
    expect(patternOf(r.doc, 'z')).toBe('aaa|aa-|bb');
    expect(changedSince(doc, r.doc)).toEqual({ project: false, sections: ['z/sec2'], removed: [] });
    const fail = (args: ZoneEdgeArgs, re: RegExp) => expect(() => runCommand(doc, zoneEdge, args, ctx())).toThrow(re);
    fail({ slide: 'z.s4', edge: 'end', to: 'z.s5' }, /não está numa zona/);
    fail({ slide: 'z.s1', edge: 'end', to: 'z.s9' }, /não existe/);
    fail({ slide: 'z.s7', edge: 'end', to: 'z.s5' }, /pelo menos 1 slide/);
    fail({ slide: 'z.s1', edge: 'start', to: 'z.s4' }, /pelo menos 1 slide/);
    const two = patternDoc({ z: ['aa'], y: ['--'] });
    expect(() => runCommand(two, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'y.s1' }, ctx())).toThrow(CommandError);
    expect(() => runCommand(two, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'y.s1' }, ctx())).toThrow(/capítulo/);
    // soltar no lugar: nada muda
    expect(runCommand(doc, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'z.s3' }, ctx()).patches).toEqual([]);
  });

  it('restart/fadeInMs são do INÍCIO da zona e andam com a borda de cima', () => {
    expect(edge('--Aaa', 2, 'start', 0)).toBe('Aaaaa');
    expect(edge('Aaaa--', 0, 'start', 2)).toBe('--Aa--');
    expect(edge('bbAaaa', 0, 'end', 3)).toBe('bbbbAa');
    expect(edge('bbbbAa', 0, 'end', 1)).toBe('bbAaaa');
    // estender pelo fim não copia o início para o meio
    expect(edge('Aa--', 0, 'end', 3)).toBe('Aaaa');
  });

  it('o alcance nunca é invisível: slides sem música própria logo depois que mudam de música são avisados', () => {
    const doc = docOf('aaaa--bb');
    const r = runCommand(doc, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'z.s2' }, ctx());
    expect(patternOf(r.doc, 'z')).toBe('aa..--bb');
    expect(r.messages.join(' ')).toMatch(/2 slides sem música própria logo depois também ficam em silêncio/);
    const quiet = runCommand(doc, zoneEdge, { slide: 'z.s1', edge: 'end', to: 'z.s6' }, ctx());
    expect(patternOf(quiet.doc, 'z')).toBe('aaaaaabb');
    expect(quiet.messages).toEqual([]); // os que entram já ouviam a mesma música
  });

  it('critério: borda de uma zona de 30 → 40 slides = 1 entrada, 10 slides com bgm, só as seções tocadas', () => {
    // 4 seções de 25; zona de 30 do slide 16 ao 45 (atravessa a 1ª/2ª), depois 30 sem música própria; os 10 que
    // entram atravessam a 2ª/3ª seção
    const pat = ['-'.repeat(15) + 'a'.repeat(10), 'a'.repeat(20) + '-'.repeat(5), '-'.repeat(25), 'b'.repeat(25)];
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(patternDoc({ z: pat }), 'zonas');
    const saved = store.getState().doc!;
    expect(musicMap(saved).runOf('z.s16')).toMatchObject({ start: 15, end: 44 });
    expect(store.getState().dispatch(zoneEdge, { slide: 'z.s16', edge: 'end', to: 'z.s55' })).toBe(true);
    const doc = store.getState().doc!;
    expect(store.getState().history.past).toHaveLength(1);
    const changed = Object.keys(doc.slides).filter((k) => doc.slides[k] !== saved.slides[k]);
    expect(changed).toHaveLength(10);
    expect(changed.every((k) => doc.slides[k]!.bgm?.track === 't-a')).toBe(true);
    expect(musicMap(doc).runOf('z.s16')).toMatchObject({ start: 15, end: 54 });
    const sections = [...new Set(changed.map((k) => sectionKey('z', placeOf(doc.project, k)!.section)))].sort();
    expect(sections).toEqual(['z/sec2', 'z/sec3']);
    expect(changedSince(saved, doc)).toEqual({ project: false, sections, removed: [] });
    expect(docProblems(doc)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(saved);
  });
});

describe('Parar Música Aqui, Nova Zona e Estender a Música de Cima', () => {
  it('Parar Música Aqui: silêncio daqui até o fim da zona (ou só aqui, sem música própria)', () => {
    const at = (pattern: string, i: number) => patternOf(after(docOf(pattern), stopMusicHere, { slide: id(i) }), 'z');
    expect(at('aaaaaa', 3)).toBe('aaa...');
    expect(at('aaaabb', 0)).toBe('....bb');
    expect(at('--aa', 1)).toBe('-.aa');
    expect(() => runCommand(docOf('aa..'), stopMusicHere, { slide: 'z.s3' }, ctx())).toThrow(/já para/);
  });

  it('Nova Zona: a faixa explícita do slide ao escolhido; parar depois; recusas', () => {
    const at = (pattern: string, from: number, to: number, l: string, stopAfter = false) =>
      patternOf(
        after(docOf(pattern), newMusicZone, { slide: id(from), until: id(to), track: trackOf(l), stopAfter }),
        'z',
      );
    expect(at('------', 1, 3, 'b', true)).toBe('-bbb.-');
    expect(at('------', 1, 3, 'b')).toBe('-bbb--');
    expect(at('aaaaaa', 2, 3, 'b', true)).toBe('aabbaa'); // depois tem música própria: não para
    expect(at('Aaaaaa', 0, 1, 'b')).toBe('bbAaaa'); // o início da zona de baixo anda
    const doc = docOf('aaaa');
    expect(() => runCommand(doc, newMusicZone, { slide: 'z.s1', until: 'z.s2', track: 't-a' }, ctx())).toThrow(
      /já tocam/,
    );
    expect(() => runCommand(doc, newMusicZone, { slide: 'z.s3', until: 'z.s2', track: 't-b' }, ctx())).toThrow(
      /DEPOIS/,
    );
    expect(() => runCommand(doc, newMusicZone, { slide: 'z.s1', until: 'z.s2', track: 'nada' }, ctx())).toThrow(
      /não existe/,
    );
    expect(suggestedZoneEnd(docOf('--aaa--'), 'z.s3')).toBe('z.s5');
    expect(suggestedZoneEnd(docOf('--aaa--'), 'z.s6')).toBe('z.s7');
  });

  it('Estender a Música de Cima até Aqui (o caminho pelo teclado do arrastar)', () => {
    const doc = docOf('aaa---bbb');
    expect(extendAboveArgs(doc, 'z.s5')).toEqual({ slide: 'z.s1', edge: 'end', to: 'z.s5' });
    expect(patternOf(after(doc, zoneEdge, extendAboveArgs(doc, 'z.s5')!), 'z')).toBe('aaaaa-bbb');
    expect(patternOf(after(doc, zoneEdge, extendAboveArgs(doc, 'z.s7')!), 'z')).toBe('aaaaaaabb');
    expect(extendAboveArgs(doc, 'z.s2')).toBeNull(); // já está na zona
    expect(extendAboveArgs(doc, 'z.s1')).toBeNull(); // início do capítulo
    expect(extendAboveArgs(docOf('..-a'), 'z.s3')).toBeNull(); // acima é silêncio
  });

  it('Novo Slide e Nova Fala VINCULADA no meio de uma zona copiam o bgm: a zona cresce 1 (vinculado não herda música)', () => {
    // o slide 3 com uma caixa de fala (fonte livre; nada dos jogos)
    const pp = patternProject({ z: ['-aaaa-'] });
    pp.sections[0]!.slides[2]!.objects = [
      shape('z.s3/1', 40, 380, 880, 130, {
        text: {
          insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          role: 'dialogue',
          paragraphs: [{ runs: [{ text: 'Uma fala.', font: 'Arimo', size: 20, color: '#FFFFFF' }] }],
        },
      }),
    ];
    const doc = createDoc(pp.project, pp.sections);
    const sl = runCommand(doc, newSlide, { after: 'z.s3' }, ctx()).doc;
    expect(musicMap(sl).runOf('z.s2')).toMatchObject({ kind: 'track', start: 1, end: 5 });
    // a Nova Fala vinculada da V02 (o `bgm` explícito vai junto; a herança nunca traz música)
    const ln = runCommand(doc, newLine, { after: 'z.s3', mode: 'linked' }, ctx()).doc;
    const added = Object.keys(ln.slides).find((k) => !doc.slides[k])!;
    expect(ln.slides[added]!.inherits?.from).toBe('z.s3');
    expect(ln.slides[added]!.bgm).toEqual({ track: 't-a' });
    expect(musicMap(ln).runOf('z.s2')).toMatchObject({ kind: 'track', start: 1, end: 5 });
  });
});

// ---------------------------------------------------------------------------
// Propriedade: bordas sorteadas em capítulos sorteados
// ---------------------------------------------------------------------------

/** "Música ouvida" no caminho normal (o `bgm` explícito ou o de cima). */
function heardOf(doc: EditorDoc, chapter: string): string[] {
  const c = doc.project.chapters.find((x) => x.id === chapter)!;
  let cur = '?';
  return c.sections
    .flatMap((s) => s.slides)
    .map((k) => {
      const b = doc.slides[k]!.bgm;
      if (b !== undefined) cur = b === null ? '.' : b.track;
      return cur;
    });
}

describe('propriedade (300 casos sorteados)', () => {
  it('a zona fica exatamente com a extensão nova; fora do trecho nada muda (a não ser o INÍCIO que anda); o que se ouve fora só muda na cauda sem música própria logo depois', () => {
    const rnd = seeded(20261016);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    const alphabet = ['a', 'b', 'c', '.', '-', '-', 'A'];
    let cases = 0;
    let refused = 0;
    for (let k = 0; k < 300; k++) {
      const secs = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
        let s = '';
        const n = 2 + Math.floor(rnd() * 10);
        // trechos (não letras soltas): o padrão dos jogos é de zonas longas
        while (s.length < n) s += pick(alphabet).repeat(1 + Math.floor(rnd() * 4));
        return s.slice(0, n);
      });
      const doc = patternDoc({ z: secs }, { hiddenEvery: 5 });
      const m = musicMap(doc).chapters[0]!;
      const explicitRuns = m.runs.filter((r) => r.kind === 'track' || r.kind === 'silence');
      if (!explicitRuns.length) continue;
      const r0 = pick(explicitRuns);
      const e = rnd() < 0.5 ? 'start' : 'end';
      // quase sempre um destino possível (a zona continua com 1 slide ou mais); às vezes qualquer um (a recusa)
      const lo0 = e === 'end' ? r0.start : 0;
      const hi0 = e === 'end' ? m.ids.length - 1 : r0.end;
      const t = rnd() < 0.85 ? lo0 + Math.floor(rnd() * (hi0 - lo0 + 1)) : Math.floor(rnd() * m.ids.length);
      const args = { slide: m.ids[r0.start]!, edge: e, to: m.ids[t]! } as ZoneEdgeArgs;
      let res;
      try {
        res = run(doc, zoneEdge, args);
      } catch (err) {
        if (!(err instanceof CommandError)) throw err;
        // só a recusa documentada: a zona ficaria vazia
        expect((e === 'end' && t < r0.start) || (e === 'start' && t > r0.end)).toBe(true);
        refused++;
        continue;
      }
      cases++;
      const lo = e === 'end' ? r0.start : t;
      const hi = e === 'end' ? t : r0.end;
      const key = (x: string): string => {
        const b = res.doc.slides[x]!.bgm;
        return b === undefined ? '-' : b === null ? '.' : b.track;
      };
      // 1. a zona tem exatamente a extensão nova
      const want = r0.kind === 'track' ? r0.track! : '.';
      for (let i = lo; i <= hi; i++) expect(key(m.ids[i]!)).toBe(want);
      const runNow = musicMap(res.doc).runOf(m.ids[lo]!)!;
      // (encostou numa zona da MESMA música: as duas viram uma)
      const keyBefore = (i: number): string => {
        const b0 = doc.slides[m.ids[i]!]!.bgm;
        return b0 === undefined ? '-' : b0 === null ? '.' : b0.track;
      };
      expect(runNow.start).toBeLessThanOrEqual(lo);
      expect(runNow.end).toBeGreaterThanOrEqual(hi);
      if (runNow.start < lo) expect(keyBefore(lo - 1)).toBe(want);
      if (runNow.end > hi) expect(keyBefore(hi + 1)).toBe(want);
      // 2. fora do trecho entre a borda antiga e a nova, nenhum slide muda — a não ser o novo início de uma zona
      //    (restart/fadeInMs andando com a borda)
      const [a, b] =
        e === 'end'
          ? [Math.min(r0.end, t) + 1, Math.max(r0.end, t)]
          : [Math.min(r0.start, t), Math.max(r0.start, t) - 1];
      const moved = m.ids.filter((x, i) => (i < a || i > b) && res.doc.slides[x] !== doc.slides[x]);
      for (const x of moved) {
        const before = doc.slides[x]!.bgm;
        const now = res.doc.slides[x]!.bgm;
        // mesma faixa: só o início (restart/fadeInMs) entrou ou saiu
        expect(before && now && before.track === now.track).toBeTruthy();
      }
      expect(moved.length).toBeLessThanOrEqual(2);
      // 3. o que se ouve no caminho normal fora do trecho só muda logo DEPOIS dele, nos slides sem música própria
      const h0 = heardOf(doc, 'z');
      const h1 = heardOf(res.doc, 'z');
      let tail = b + 1;
      while (tail < m.ids.length && doc.slides[m.ids[tail]!]!.bgm === undefined) tail++;
      for (let i = 0; i < m.ids.length; i++) if (i < a || i >= tail) expect(h1[i]).toBe(h0[i]);
    }
    console.log(`[V06] propriedade: ${cases} bordas arrastadas, ${refused} recusadas (zona ficaria vazia)`);
    expect(cases).toBeGreaterThan(220);
  });

  it('reordenar slides não muda a música de nenhum slide (o bgm de cada um; as zonas são recalculadas)', () => {
    const rnd = seeded(7);
    let doc = patternDoc({ z: ['--aaaaaa', 'aabbbb..', 'cccc--dd'], y: ['aa--bb'] });
    const bgm0 = new Map(Object.values(doc.slides).map((s) => [s.id, s.bgm] as const));
    for (let k = 0; k < 40; k++) {
      const ids = Object.keys(doc.slides);
      const moving = [
        ...new Set(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ids[Math.floor(rnd() * ids.length)]!)),
      ];
      const c = doc.project.chapters[Math.floor(rnd() * doc.project.chapters.length)]!;
      const s = c.sections[Math.floor(rnd() * c.sections.length)]!;
      try {
        doc = runCommand(
          doc,
          moveSlides,
          { ids: moving, to: { chapter: c.id, section: s.id, index: Math.floor(rnd() * (s.slides.length + 1)) } },
          ctx(),
        ).doc;
      } catch (e) {
        if (!(e instanceof CommandError)) throw e; // início do capítulo não sai dele etc.
      }
      for (const sl of Object.values(doc.slides)) expect(sl.bgm).toEqual(bgm0.get(sl.id));
      const runs = musicMap(doc).chapters.flatMap((m) =>
        m.runs
          .filter((r) => r.kind === 'track' || r.kind === 'silence')
          .map((r) => [m.chapter, r.kind, r.track, m.ids[r.start], m.ids[r.end]]),
      );
      expect(runs).toEqual(independentRuns(doc.project, (x) => doc.slides[x]));
    }
    expect(TRACK_LETTERS).toContain('a');
  });
});

// ---------------------------------------------------------------------------
// SUB TESTE() importado (cópia)
// ---------------------------------------------------------------------------

let sub: ReturnType<typeof copySub> | null = null;
afterAll(() => sub?.cleanup());

describe.skipIf(!HAS_SUB)('SUB TESTE() importado (cópia em pasta temporária)', () => {
  it(
    'zonas = faixas calculadas dos bgm (contagem e limites); borda 30 → 40 = 1 entrada, 10 slides, só as seções tocadas; reordenar não muda música',
    async () => {
      sub = copySub();
      const store = createEditorStore({ newUlid: seqUlid() });
      const r = await openProjectInto(store, folderSource(sub.dir));
      expect(r.ok).toBe(true);
      const doc0 = store.getState().doc!;
      // 1. zonas = gabarito independente
      const t0 = performance.now();
      const map = musicMap(doc0);
      const ms = performance.now() - t0;
      const mine = map.chapters.flatMap((m) =>
        m.runs
          .filter((x) => x.kind === 'track' || x.kind === 'silence')
          .map((x) => [m.chapter, x.kind, x.track, m.ids[x.start], m.ids[x.end]]),
      );
      const gold = independentRuns(doc0.project, (x) => doc0.slides[x]);
      expect(mine).toEqual(gold);
      const zones = musicZones(map);
      const perChapter = Object.fromEntries(
        map.chapters.map((m) => [m.chapter, m.runs.filter((x) => x.kind === 'track').length]),
      );
      console.log(
        `[V06] SUB: ${zones.length} zonas de música (${JSON.stringify(perChapter)}), ${gold.length - zones.length} silêncios; trechos em ${ms.toFixed(1)} ms`,
      );
      expect(zones.length).toBeGreaterThan(50);
      // 1b. a geometria da faixa (todas as seções abertas): uma barra por trecho, bordas sem repetir; o custo por
      //     edição (`zoneLayout`) e por QUADRO de rolagem (janela visível) no SUB inteiro
      const rows = buildRows(doc0.project, new Set(), rowMetrics(164, doc0.project.stage));
      const { offsets, total } = rowOffsets(rows);
      const tl = performance.now();
      const layout = zoneLayout(map, rows, offsets);
      const layoutMs = performance.now() - tl;
      expect(
        layout.spans.map((s) => [
          s.music.chapter,
          s.run.kind,
          s.run.track,
          s.music.ids[s.run.start],
          s.music.ids[s.run.end],
        ]),
      ).toEqual(gold);
      expect(new Set(layout.handles.map((h) => h.y)).size).toBe(layout.handles.length);
      const frames: number[] = [];
      for (let y = 0; y < total; y += 400) {
        const t = performance.now();
        visibleSpans(layout.spans, y, y + 900);
        visibleHandles(layout.handles, y, y + 900);
        frames.push(performance.now() - t);
      }
      frames.sort((a, b) => a - b);
      const p95 = frames[Math.ceil(frames.length * 0.95) - 1]!;
      console.log(
        `[V06] SUB: ${rows.length} linhas, ${layout.spans.length} barras, ${layout.handles.length} bordas; zoneLayout ${layoutMs.toFixed(1)} ms; janela por quadro p95 ${(p95 * 1000).toFixed(0)} µs (${frames.length} quadros)`,
      );
      expect(layoutMs).toBeLessThan(500);
      expect(p95).toBeLessThan(2);
      // 2. uma zona do ep1 com ≥ 40 slides: encolhe para 30 (preparo, gravado) e estende de 30 para 40 = o critério
      const ep1 = map.chapters.find((m) => m.chapter === 'ep1')!;
      const big = ep1.runs.find((x) => x.kind === 'track' && x.end - x.start + 1 >= 40)!;
      expect(big).toBeTruthy();
      const first = ep1.ids[big.start]!;
      expect(store.getState().dispatch(zoneEdge, { slide: first, edge: 'end', to: ep1.ids[big.start + 29]! })).toBe(
        true,
      );
      expect(musicMap(store.getState().doc!).runOf(first)).toMatchObject({ start: big.start, end: big.start + 29 });
      store.getState().markSaved();
      const saved = store.getState().doc!;
      const entries = store.getState().history.past.length;
      expect(store.getState().dispatch(zoneEdge, { slide: first, edge: 'end', to: ep1.ids[big.start + 39]! })).toBe(
        true,
      );
      const doc = store.getState().doc!;
      expect(store.getState().history.past.length - entries).toBe(1);
      const changed = Object.keys(doc.slides).filter((k) => doc.slides[k] !== saved.slides[k]);
      expect(changed).toHaveLength(10);
      expect(changed.every((k) => doc.slides[k]!.bgm?.track === big.track)).toBe(true);
      const sections = [...new Set(changed.map((k) => sectionKey('ep1', placeOf(doc.project, k)!.section)))].sort();
      expect(changedSince(saved, doc)).toEqual({ project: false, sections, removed: [] });
      expect(validateChanged(saved, doc)).toEqual([]);
      console.log(`[V06] SUB: zona "${big.track}" 30 → 40 slides: 1 entrada, 10 slides, seções ${sections.join(', ')}`);
      // 3. reordenar (50 slides sorteados, para outras seções do ep1) não muda o bgm de nenhum slide
      const bgm0 = new Map(Object.values(doc.slides).map((s) => [s.id, JSON.stringify(s.bgm)] as const));
      const rnd = seeded(3);
      const ids = ep1.ids.filter((x) => x !== doc.project.chapters.find((c) => c.id === 'ep1')!.start);
      const ep1c = doc.project.chapters.find((c) => c.id === 'ep1')!;
      for (let k = 0; k < 5; k++) {
        const moving = Array.from({ length: 10 }, () => ids[Math.floor(rnd() * ids.length)]!);
        const sec = ep1c.sections[Math.floor(rnd() * ep1c.sections.length)]!;
        store
          .getState()
          .dispatch(moveSlides, { ids: [...new Set(moving)], to: { chapter: 'ep1', section: sec.id, index: 0 } });
      }
      const moved = store.getState().doc!;
      expect(Object.values(moved.slides).filter((s) => JSON.stringify(s.bgm) !== bgm0.get(s.id))).toEqual([]);
      const gold2 = independentRuns(moved.project, (x) => moved.slides[x]);
      const mine2 = musicMap(moved).chapters.flatMap((m) =>
        m.runs
          .filter((x) => x.kind === 'track' || x.kind === 'silence')
          .map((x) => [m.chapter, x.kind, x.track, m.ids[x.start], m.ids[x.end]]),
      );
      expect(mine2).toEqual(gold2);
    },
    SUB_TEST_TIMEOUT_MS,
  );
});

const cleanups: (() => void)[] = [];
afterAll(() => cleanups.forEach((f) => f()));
const OTHER_GAMES = ['salve', 'jantar'].map((k) => ({ key: k, dir: join(LOCAL_PROJECTS, k) }));

describe.each(OTHER_GAMES)('$key importado (sem músicas)', ({ key, dir }) => {
  it.skipIf(!existsSync(join(dir, 'project.json')))(
    'nenhuma zona e nenhum silêncio: só trechos "continua" (nada desenhado na faixa)',
    async () => {
      // CÓPIA dos JSON numa pasta temporária (os jogos importados nunca são abertos no lugar)
      const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-v06-'));
      cleanups.push(() => rmSync(tmp, { recursive: true, force: true }));
      cpSync(join(dir, 'project.json'), join(tmp, 'project.json'));
      cpSync(join(dir, 'chapters'), join(tmp, 'chapters'), { recursive: true });
      const store = createEditorStore({ newUlid: seqUlid() });
      const r = await openProjectInto(store, folderSource(tmp));
      expect(r.ok).toBe(true);
      const map = musicMap(store.getState().doc!);
      const kinds = new Set(map.chapters.flatMap((m) => m.runs.map((x) => x.kind)));
      console.log(`[V06] ${key}: trechos ${[...kinds].join(', ')}; zonas ${musicZones(map).length}`);
      expect([...kinds]).toEqual(['continue']);
    },
    SUB_TEST_TIMEOUT_MS,
  );
});
