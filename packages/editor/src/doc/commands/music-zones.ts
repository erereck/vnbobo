/**
 * ZONAS DE MÚSICA (dono: V06 — docs/PLANO_F5.md, V06; FORMATO §5.4; docs/EDITOR.md §11.6 e §12.3): uma VISÃO dos
 * `Slide.bgm` — nenhum dado novo. Na ordem das miniaturas (todas as seções de um CAPÍTULO; zona nunca atravessa
 * capítulo), os slides formam TRECHOS de mesmo valor:
 *
 * - **zona de música** (`track`): slides consecutivos com `bgm` EXPLÍCITO da MESMA faixa (o volume pode variar);
 * - **silêncio** (`silence`): slides consecutivos com `bgm: null` ("Parar música");
 * - **continua** (`continue`): slides SEM `bgm` — tocam o que estiver tocando (no caminho normal, o trecho de cima);
 * - `loading`: seção ainda não lida (nada é desenhado nem editado ali).
 *
 * Comandos (cada um = UMA entrada da história; só os slides que mudam são gravados, então só as seções deles entram
 * no `changedSince`):
 *
 * - **`zoneEdge`** (arrastar a borda de uma zona ou de um silêncio na faixa): os slides entre a borda antiga e a nova
 *   passam a tocar o lado que CRESCE — a própria zona (estender) ou o vizinho (encolher: a zona/o silêncio de lá; um
 *   trecho "continua" cresce tirando o `bgm`, a não ser no FIM de uma zona de música, onde os slides que saem ficam
 *   em SILÊNCIO — senão a música continuaria tocando e nada encolheria);
 * - **`stopMusicHere`** ("Parar Música Aqui"): silêncio deste slide até o fim da zona (ou só neste, se ele não tem
 *   música própria);
 * - **`newMusicZone`** ("Nova Zona de Música a Partir Daqui…"): a faixa escolhida deste slide até o escolhido, com
 *   "parar a música depois do último slide" opcional.
 *
 * `bgm` gravado nos slides que entram é a faixa SEM `restart`/`fadeInMs`: esses atributos são do INÍCIO da zona e
 * andam com a borda de cima (senão a música recomeçaria no meio). O alcance nunca é invisível (PLANO_F5 regra 7):
 * se slides SEM música própria logo depois do trecho passam a ouvir outra coisa no caminho normal, o comando avisa
 * quantos (`ctx.warn`). Vinculado não herda música (FORMATO §5.3.1): a Nova Fala/Novo passo copiam o `bgm` (V02).
 *
 * PURO (`src/doc/`). A leitura usa o documento ANTES do comando (`baseDoc`, memoizado): os comandos daqui não se
 * compõem com outros no mesmo rascunho.
 */
import type { Draft } from 'immer';
import type { BgmCue, ChapterId, Project, SectionId, Slide, SlideId, TrackId } from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import type { EditorDoc } from '../model.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Leitura: trechos de música por capítulo
// ---------------------------------------------------------------------------

export type MusicRunKind = 'track' | 'silence' | 'continue' | 'loading';

/** Trecho de slides consecutivos (na ordem do capítulo) com a mesma música. */
export interface MusicRun {
  readonly chapter: ChapterId;
  readonly kind: MusicRunKind;
  /** A faixa (`kind: 'track'`), senão `null`. */
  readonly track: TrackId | null;
  /** Índices no capítulo (0-based; o número do slide é índice + 1, contando ocultos), inclusivos. */
  readonly start: number;
  readonly end: number;
}

/** Os trechos de um capítulo. */
export interface ChapterMusic {
  readonly chapter: ChapterId;
  /** Slides do capítulo na ordem (todas as seções). */
  readonly ids: readonly SlideId[];
  readonly runs: readonly MusicRun[];
  /** Trecho (índice em `runs`) de cada slide (índice no capítulo). */
  readonly runIndex: Int32Array;
  /** Faixa de índices `[lo, hi)` de cada seção (`<capítulo>/<seção>`). */
  readonly sections: ReadonlyMap<string, readonly [number, number]>;
}

export interface MusicMap {
  readonly chapters: readonly ChapterMusic[];
  /** Capítulo e índice de um slide (`null` = não está no projeto). */
  where(id: SlideId): { readonly music: ChapterMusic; readonly index: number } | null;
  /** O trecho de um slide. */
  runOf(id: SlideId): MusicRun | null;
}

/** Chave do valor de `bgm` para os trechos (`t:<faixa>` = zona daquela faixa). */
export function musicKey(slide: Pick<Slide, 'bgm'> | undefined): string {
  if (!slide) return 'loading';
  if (slide.bgm === undefined) return 'continue';
  if (slide.bgm === null) return 'silence';
  return `t:${slide.bgm.track}`;
}

function kindOfKey(key: string): MusicRunKind {
  return key.startsWith('t:') ? 'track' : (key as MusicRunKind);
}

function chapterMusic(project: Project, ci: number, slides: EditorDoc['slides']): ChapterMusic {
  const c = project.chapters[ci] as Project['chapters'][number];
  const ids: SlideId[] = [];
  const sections = new Map<string, readonly [number, number]>();
  for (const s of c.sections) {
    const lo = ids.length;
    for (const id of s.slides) ids.push(id);
    sections.set(`${c.id}/${s.id}`, [lo, ids.length]);
  }
  const runs: MusicRun[] = [];
  const runIndex = new Int32Array(ids.length);
  let key = '';
  let start = 0;
  const close = (end: number): void => {
    if (end < start) return;
    const kind = kindOfKey(key);
    runs.push({ chapter: c.id, kind, track: kind === 'track' ? key.slice(2) : null, start, end });
  };
  for (let i = 0; i < ids.length; i++) {
    const k = musicKey(slides[ids[i] as SlideId]);
    if (i === 0) key = k;
    else if (k !== key) {
      close(i - 1);
      key = k;
      start = i;
    }
    runIndex[i] = runs.length;
  }
  if (ids.length) close(ids.length - 1);
  return { chapter: c.id, ids, runs, runIndex, sections };
}

const mapCache = new WeakMap<Project, { slides: EditorDoc['slides']; map: MusicMap }>();

/**
 * Trechos de música do documento, memoizados pelas referências do `project` e de `slides` (uma conta O(slides) por
 * edição; a faixa de miniaturas e os selos leem daqui). Só para documentos IMUTÁVEIS (nos comandos: `baseDoc`).
 */
export function musicMap(doc: Pick<EditorDoc, 'project' | 'slides'>): MusicMap {
  const hit = mapCache.get(doc.project);
  if (hit && hit.slides === doc.slides) return hit.map;
  const chapters = doc.project.chapters.map((_, ci) => chapterMusic(doc.project, ci, doc.slides));
  const at = new Map<SlideId, readonly [number, number]>();
  chapters.forEach((m, ci) => m.ids.forEach((id, i) => at.set(id, [ci, i])));
  const map: MusicMap = {
    chapters,
    where(id) {
      const p = at.get(id);
      return p ? { music: chapters[p[0]] as ChapterMusic, index: p[1] } : null;
    },
    runOf(id) {
      const p = at.get(id);
      if (!p) return null;
      const m = chapters[p[0]] as ChapterMusic;
      return m.runs[m.runIndex[p[1]] as number] ?? null;
    },
  };
  mapCache.set(doc.project, { slides: doc.slides, map });
  return map;
}

/** Zonas de música (trechos `track`) de todo o projeto, na ordem. */
export function musicZones(map: MusicMap): MusicRun[] {
  return map.chapters.flatMap((m) => m.runs.filter((r) => r.kind === 'track'));
}

/** Slides de um trecho. */
export function runSlides(music: ChapterMusic, run: Pick<MusicRun, 'start' | 'end'>): SlideId[] {
  return music.ids.slice(run.start, run.end + 1) as SlideId[];
}

export function runLength(run: Pick<MusicRun, 'start' | 'end'>): number {
  return run.end - run.start + 1;
}

/** Título da faixa para a interface. */
export function trackTitle(project: Pick<Project, 'tracks'>, track: TrackId): string {
  return project.tracks.find((t) => t.id === track)?.title || track;
}

/** Texto de um trecho para dicas e mensagens ("música "Tema", slides 3–40 (38 slides)"). */
export function describeRun(project: Pick<Project, 'tracks'>, run: MusicRun): string {
  const n = runLength(run);
  const where = n === 1 ? `slide ${run.start + 1}` : `slides ${run.start + 1}–${run.end + 1} (${n} slides)`;
  if (run.kind === 'track') return `Música "${trackTitle(project, run.track as TrackId)}": ${where}`;
  if (run.kind === 'silence') return `Sem música (silêncio): ${where}`;
  return `Continua a música de antes: ${where}`;
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

/** Valor a gravar em `bgm`: faixa, silêncio (`null`) ou SEM música própria (`undefined` = tira a chave). */
export type BgmValue = BgmCue | null | undefined;

/** A faixa sem os atributos de INÍCIO de zona (`restart`, `fadeInMs`) — o que os slides do meio gravam. */
export function plainCue(cue: BgmCue): BgmCue {
  return { track: cue.track, ...(cue.volume !== undefined ? { volume: cue.volume } : {}) };
}

function hasStartAttrs(cue: BgmCue): boolean {
  return cue.restart !== undefined || cue.fadeInMs !== undefined;
}

function sameValue(a: BgmValue, b: BgmValue): boolean {
  if (a === undefined || b === undefined || a === null || b === null) return a === b;
  return deepEqual(a, b);
}

const valueKey = (v: BgmValue): string => (v === undefined ? 'continue' : v === null ? 'silence' : `t:${v.track}`);

/** `bgm` de um slide do capítulo no documento de antes. */
function bgmAt(base: EditorDoc, music: ChapterMusic, i: number): BgmValue {
  return (base.slides[music.ids[i] as SlideId] as Slide | undefined)?.bgm;
}

function runAt(music: ChapterMusic, i: number): MusicRun | null {
  if (i < 0 || i >= music.ids.length) return null;
  return music.runs[music.runIndex[i] as number] ?? null;
}

const LOADING = 'Esta seção ainda está carregando. Tente de novo em instantes.';

/**
 * Os atributos de INÍCIO (`restart`/`fadeInMs`) de cada zona andam com a borda de cima dela: depois das escritas, o
 * 1º slide do bloco da mesma faixa que ainda contém a zona recebe a faixa COMPLETA e o antigo 1º, se ficou no meio,
 * a faixa sem eles.
 */
function carryStarts(base: EditorDoc, music: ChapterMusic, writes: Map<number, BgmValue>): void {
  const after = (i: number): BgmValue => (writes.has(i) ? writes.get(i) : bgmAt(base, music, i));
  for (const run of music.runs) {
    if (run.kind !== 'track') continue;
    const first = bgmAt(base, music, run.start) as BgmCue;
    if (!hasStartAttrs(first)) continue;
    const key = `t:${run.track}`;
    // o 1º slide da zona que continua com a mesma faixa
    let s = run.start;
    while (s <= run.end && valueKey(after(s)) !== key) s++;
    if (s > run.end) continue; // a zona inteira mudou de música
    while (s > 0 && valueKey(after(s - 1)) === key) s--;
    if (s !== run.start || writes.has(run.start)) {
      writes.set(s, { ...first });
      if (s !== run.start && valueKey(after(run.start)) === key) writes.set(run.start, plainCue(first));
    }
  }
}

/** Música OUVIDA no caminho normal (na ordem): o `bgm` explícito ou, sem ele, a do slide de cima. */
function heard(base: EditorDoc, music: ChapterMusic, writes?: ReadonlyMap<number, BgmValue>): string[] {
  const out: string[] = new Array(music.ids.length);
  let cur = 'unknown';
  for (let i = 0; i < music.ids.length; i++) {
    const v = writes?.has(i) ? writes.get(i) : bgmAt(base, music, i);
    if (v !== undefined) cur = valueKey(v);
    out[i] = cur;
  }
  return out;
}

/**
 * Grava as escritas (só as que mudam) e devolve quantas mudaram. Avisa (regra 7) quantos slides SEM música
 * própria FORA das escritas passam a ouvir outra coisa no caminho normal.
 */
function applyWrites(
  draft: DraftDoc,
  base: EditorDoc,
  music: ChapterMusic,
  writes: Map<number, BgmValue>,
  warn: (text: string) => void,
): number {
  carryStarts(base, music, writes);
  let changed = 0;
  for (const [i, v] of writes) {
    const id = music.ids[i] as SlideId;
    requireLoaded(draft, id);
    const s = draft.slides[id] as Draft<Slide>;
    if (sameValue(s.bgm as BgmValue, v)) continue;
    changed++;
    if (v === undefined) delete s.bgm;
    else s.bgm = v === null ? null : { ...v };
  }
  if (!changed) return 0;
  const before = heard(base, music);
  const now = heard(base, music, writes);
  let outside = 0;
  let to = '';
  for (let i = 0; i < now.length; i++) {
    if (writes.has(i) || before[i] === now[i]) continue;
    outside++;
    to = now[i] as string;
  }
  if (outside) {
    const what =
      to === 'silence'
        ? 'ficam em silêncio'
        : to.startsWith('t:')
          ? `tocam "${trackTitle(base.project, to.slice(2))}"`
          : 'mudam de música';
    warn(
      `${outside} ${outside === 1 ? 'slide sem música própria logo depois também' : 'slides sem música própria logo depois também'} ${what} no caminho normal (Ctrl+Z desfaz).`,
    );
  }
  return changed;
}

function locate(base: EditorDoc, draft: DraftDoc, id: SlideId): { music: ChapterMusic; index: number } {
  requireLoaded(draft, id);
  const at = musicMap(base).where(id);
  if (!at) throw new CommandError(`O slide ${id} não existe.`);
  return at;
}

export interface ZoneEdgeArgs {
  /** Um slide do trecho (zona de música ou de silêncio) cuja borda anda. */
  slide: SlideId;
  edge: 'start' | 'end';
  /** Novo 1º slide (`start`) ou novo último slide (`end`) do trecho — do mesmo capítulo. */
  to: SlideId;
}

/** O que os slides que SAEM do trecho passam a tocar: o vizinho do outro lado da borda. */
function otherSide(base: EditorDoc, music: ChapterMusic, run: MusicRun, edge: 'start' | 'end'): BgmValue {
  const i = edge === 'end' ? run.end + 1 : run.start - 1;
  const nb = runAt(music, i);
  if (nb?.kind === 'loading') throw new CommandError(LOADING);
  if (nb?.kind === 'track') return plainCue(bgmAt(base, music, i) as BgmCue);
  if (nb?.kind === 'silence') return null;
  // sem música própria (ou fim do capítulo): o trecho "continua" cresce — menos no FIM de uma zona de música, onde
  // tirar o `bgm` deixaria a música tocando (nada encolheria): ali os slides que saem ficam em silêncio
  return run.kind === 'track' && edge === 'end' ? null : undefined;
}

/**
 * Arrastar a BORDA de uma zona de música (ou de um silêncio) na faixa de miniaturas: estende ou encolhe o trecho, numa
 * entrada, gravando `bgm` só nos slides que entram ou saem (e, se a zona tinha `restart`/`fadeInMs` no 1º slide, no
 * novo 1º slide).
 */
export const zoneEdge = defineCommand<ZoneEdgeArgs>({
  id: 'music.zoneEdge',
  label: 'Ajustar Zona de Música',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const at = locate(base, draft, args.slide);
    const target = musicMap(base).where(args.to);
    if (!target) throw new CommandError('O slide escolhido não existe.');
    if (target.music !== at.music) {
      throw new CommandError(
        'Uma zona de música não passa de um capítulo para outro: escolha um slide do mesmo capítulo.',
      );
    }
    const music = at.music;
    const run = runAt(music, at.index) as MusicRun;
    if (run.kind !== 'track' && run.kind !== 'silence') {
      throw new CommandError('Este slide não está numa zona de música (ele continua a música de antes).');
    }
    const t = target.index;
    const writes = new Map<number, BgmValue>();
    const own: BgmValue =
      run.kind === 'track' ? plainCue(bgmAt(base, music, args.edge === 'end' ? run.end : run.start) as BgmCue) : null;
    if (args.edge === 'end') {
      if (t < run.start)
        throw new CommandError('A zona fica com pelo menos 1 slide (para tirar a música: Parar Música Aqui).');
      if (t > run.end) for (let i = run.end + 1; i <= t; i++) writes.set(i, own);
      else if (t < run.end) {
        const fill = otherSide(base, music, run, 'end');
        for (let i = t + 1; i <= run.end; i++) writes.set(i, fill);
      }
    } else {
      if (t > run.end)
        throw new CommandError('A zona fica com pelo menos 1 slide (para tirar a música: Parar Música Aqui).');
      if (t < run.start) for (let i = t; i < run.start; i++) writes.set(i, own);
      else if (t > run.start) {
        const fill = otherSide(base, music, run, 'start');
        for (let i = run.start; i < t; i++) writes.set(i, fill);
      }
    }
    for (const i of writes.keys()) if (runAt(music, i)?.kind === 'loading') throw new CommandError(LOADING);
    applyWrites(draft, base, music, writes, ctx.warn);
  },
});

/**
 * **Parar Música Aqui**: silêncio (`bgm: null`) deste slide até o fim da zona de música em que ele está — ou só neste
 * slide, se ele não tem música própria (continua a de antes).
 */
export const stopMusicHere = defineCommand<{ slide: SlideId }>({
  id: 'music.stopHere',
  label: 'Parar Música Aqui',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const { music, index } = locate(base, draft, args.slide);
    const run = runAt(music, index) as MusicRun;
    if (run.kind === 'silence') throw new CommandError('A música já para neste slide.');
    const writes = new Map<number, BgmValue>();
    const end = run.kind === 'track' ? run.end : index;
    for (let i = index; i <= end; i++) writes.set(i, null);
    applyWrites(draft, base, music, writes, ctx.warn);
  },
});

export interface NewMusicZoneArgs {
  /** 1º slide da zona nova. */
  slide: SlideId;
  /** Último slide (o mesmo ou depois, no mesmo capítulo). */
  until: SlideId;
  track: TrackId;
  /** Parar a música no slide seguinte ao último, se ele não tem música própria. Padrão false. */
  stopAfter?: boolean;
}

/** **Nova Zona de Música a Partir Daqui…**: a faixa escolhida, explícita, de `slide` até `until`. */
export const newMusicZone = defineCommand<NewMusicZoneArgs>({
  id: 'music.newZone',
  label: 'Nova Zona de Música',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    if (!base.project.tracks.some((t) => t.id === args.track))
      throw new CommandError(`A faixa ${args.track} não existe.`);
    const from = locate(base, draft, args.slide);
    const to = locate(base, draft, args.until);
    if (to.music !== from.music) throw new CommandError('Escolha um slide do mesmo capítulo.');
    if (to.index < from.index) throw new CommandError('Escolha este slide ou um slide DEPOIS dele.');
    const music = from.music;
    const writes = new Map<number, BgmValue>();
    for (let i = from.index; i <= to.index; i++) writes.set(i, { track: args.track });
    const next = to.index + 1;
    if (args.stopAfter && next < music.ids.length && runAt(music, next)?.kind === 'continue') writes.set(next, null);
    if (!applyWrites(draft, base, music, writes, ctx.warn))
      throw new CommandError('Estes slides já tocam esta música.');
  },
});

// ---------------------------------------------------------------------------
// Ajudantes da interface (menus e a janela)
// ---------------------------------------------------------------------------

/**
 * "Estender a Música de Cima até Aqui": a zona de música logo acima do slide (a do slide de cima, ou a de antes do
 * trecho sem música própria que a continua) e o argumento do `zoneEdge`. `null` = não há música acima (silêncio, início
 * do capítulo) ou o slide já está nela.
 */
export function extendAboveArgs(doc: EditorDoc, slide: SlideId): ZoneEdgeArgs | null {
  const map = musicMap(doc);
  const at = map.where(slide);
  if (!at || at.index === 0) return null;
  const { music, index } = at;
  let above = runAt(music, index - 1);
  if (above?.kind === 'continue') above = runAt(music, above.start - 1);
  if (!above || above.kind !== 'track') return null;
  const here = runAt(music, index);
  if (!here || here.kind === 'loading' || here === above) return null;
  return { slide: music.ids[above.start] as SlideId, edge: 'end', to: slide };
}

/** Último slide sugerido para uma zona nova a partir de `slide`: o fim do trecho em que ele está. */
export function suggestedZoneEnd(doc: EditorDoc, slide: SlideId): SlideId | null {
  const at = musicMap(doc).where(slide);
  if (!at) return null;
  const run = runAt(at.music, at.index);
  return run ? (at.music.ids[run.end] as SlideId) : null;
}

/** O slide depois de `slide` no capítulo continua a música (sem `bgm` próprio)? */
export function continuesAfter(doc: EditorDoc, slide: SlideId): boolean {
  const at = musicMap(doc).where(slide);
  return !!at && runAt(at.music, at.index + 1)?.kind === 'continue';
}

/** Seção de cada índice (para os testes e relatórios). */
export function sectionOfIndex(music: ChapterMusic, i: number): SectionId | null {
  for (const [key, [lo, hi]] of music.sections) if (i >= lo && i < hi) return key.slice(key.indexOf('/') + 1);
  return null;
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

/** No projeto sintético, `a.s7` (seção "meio") toca a faixa `tema`; o resto do capítulo `a` não tem música própria. */
export const CONTRACT_SAMPLES: ContractSamples = {
  'music.zoneEdge': () => [
    // estende a zona do 7 até o 9 (atravessa a seção "extra") e para cima até o 5
    { slide: 'a.s7', edge: 'end', to: 'a.s9' },
    { slide: 'a.s7', edge: 'start', to: 'a.s5' },
  ],
  'music.stopHere': () => [{ slide: 'a.s7' }, { slide: 'a.s2' }],
  'music.newZone': () => [
    { slide: 'a.s2', until: 'a.s4', track: 'tema', stopAfter: true },
    { slide: 'a.s8', until: 'a.s10', track: 'tema' },
  ],
};
