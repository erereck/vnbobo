/**
 * Leitor de visual novel (F5, P02 — `docs/PLANO_F5.md` §P02): o que o player de VN lembra da SESSÃO e as regras
 * dele. PURO (sem DOM nem Node; o `tsconfig.src.json` confere): o player (`@vnbobo/player`, `src/vn.ts`) liga isto
 * aos ganchos do jogo (P01: evento `slide` com a fala, `lineComplete`, `canSkip`, `advance`, `snapshot`/`rollback`).
 *
 * - **Histórico (backlog)** — `slideLines`: as falas que um slide MOSTROU, na ordem em que entram no histórico.
 *   Slide com fala (`ResolvedLine`, F5) = essa fala (nome e cor do falante). Slide SEM `line` (os 3 jogos importados,
 *   Fala v0 — `docs/PLANO_F5.md` §1.8): o texto das caixas com `text.role: 'dialogue'` e o nome da `speaker` MAIS
 *   PERTO (até `speakerGapPt`; regra medida pela I01 nos 3 jogos), na cor da etiqueta (o preenchimento dela — a cor
 *   do personagem nos kits do SUB e do JANTAR). Para o histórico não repetir (o estilo B do SUB tem duas camadas com
 *   o mesmo texto; a narração do Salve deixa as frases de cima na tela e o Salve repete a fala em 2 slides):
 *   textos iguais no MESMO slide contam uma vez e uma caixa com o MESMO texto de uma fala do slide ANTERIOR já foi
 *   vista. O mundo vale (`setText`/`hide` gravados — `effectiveOverrideOf`, pela linhagem). `Backlog` guarda as
 *   entradas com a ordem de entrada do slide (`seq`): o "voltar fala" corta o histórico no mesmo ponto.
 * - **Pular só o lido** — `readerCanSkip`: o pular passa por um slide já visto ANTES desta entrada
 *   (`PlayerProfile.seen`) e nunca por um campo de texto; `PlayerPrefs.skipUnread` = "pular tudo". As outras
 *   paradas (escolha, módulo, tela que espera resposta, fim do capítulo, slide sem "tocar em qualquer lugar") são do
 *   pipeline do runtime.
 * - **Auto** — `autoWaitMs`: depois da fala completa, `autoDelayMs + letras × autoPerLetterMs` (preferências do
 *   jogador; padrão `READER_CONFIG`). Letra = a mesma unidade da máquina de escrever (`iterationUnits`, sem espaços).
 * - **Voltar fala** — `RollbackTrail`: o instantâneo de ENTRADA (o do autosave) de cada slide em que o jogador
 *   entrou, na ordem; "voltar" = restaurar o do slide anterior EM QUE O JOGADOR PAROU. NÃO atravessa minigame/desafio
 *   (barreira: a trilha recomeça depois dele) nem a entrada de capítulo (capítulo novo = trilha nova); atravessa
 *   escolha (o instantâneo restaura tudo e a escolha pode ser refeita) — pergunta 3 do PLANO_F5 §5, o padrão. Slide
 *   de PASSAGEM (`trailKind`: avança sozinho pelo `afterMs` — o passo de movimento, a transição de 0 ms dos jogos — ou
 *   saiu sozinho antes de qualquer gesto) fica na trilha, mas o "voltar" passa por cima dele: voltar até ele o faria
 *   avançar de novo na hora, e o jogador ficaria preso no slide atual.
 */
import {
  effectiveOverrideOf,
  forEachObject,
  iterationUnits,
  worldBounds,
  type ChapterId,
  type Color,
  type LineRun,
  type ObjectId,
  type Paragraph,
  type PlayerPrefs,
  type Rect,
  type ResolvedLine,
  type SaveData,
  type SceneObject,
  type ShapeObject,
  type Slide,
  type SlideId,
  type WorldState,
} from '@vnbobo/format';

/** Constantes do leitor de VN (regra: constantes em config). */
export const READER_CONFIG = {
  /** Falas guardadas no histórico da sessão (as mais antigas saem). */
  backlogMax: 300,
  /** F8.06: falas do histórico RECONSTRUÍDAS ao carregar um save (do `SaveData.history`). */
  restoredLines: 100,
  /** Slides guardados na trilha do "voltar fala". */
  rollbackMax: 100,
  /** Auto: espera depois do fim da fala (ms) — padrão quando o jogador não escolheu (`PlayerPrefs.autoDelayMs`). */
  autoDelayMs: 1000,
  /** Auto: espera extra por letra da fala (ms) — padrão de `PlayerPrefs.autoPerLetterMs`. */
  autoPerLetterMs: 40,
  /** Fala v0: a etiqueta `speaker` vale para a caixa se estiver a até esta distância dela (pt; I01: ≤ 96 nos 3 jogos). */
  speakerGapPt: 96,
} as const;

// ---------------------------------------------------------------------------
// Histórico
// ---------------------------------------------------------------------------

/** Uma fala que um slide mostrou. */
export interface BacklogLine {
  /** Nome mostrado (`line.name`/personagem, ou o texto da etiqueta da Fala v0). Ausente = narração. */
  name?: string;
  /** Cor do falante (`Character.color`, ou a cor da etiqueta da Fala v0), `#RRGGBB`. */
  color?: Color;
  /** Texto puro (parágrafos separados por `\n`). */
  text: string;
  /** Trechos com ênfase (só da fala F5 — `LineRun`). */
  runs?: readonly LineRun[];
  /** `line` = `Slide.line` (F5); `box` = caixa com `text.role: 'dialogue'` (Fala v0). */
  source: 'line' | 'box';
  /** Fala v0: a caixa (e a etiqueta) no palco — o modo leitura do player acompanha a máquina de escrever por ela. */
  object?: ObjectId;
  speakerObject?: ObjectId;
}

/** Entrada do histórico. */
export interface BacklogEntry extends BacklogLine {
  /** Ordem de ENTRADA do slide na sessão (o "voltar fala" corta o histórico por aqui). */
  seq: number;
  slide: SlideId;
}

export interface SlideLinesInput {
  /** O slide RESOLVIDO na tela. */
  slide: Slide;
  /** A fala deste slide (F5; `ResolvedSlide.line`). */
  line?: ResolvedLine | null;
  /** Objetos que vieram do layout (`ResolvedSlide.layoutObjects`): nunca são caixa da Fala v0. */
  layoutObjects?: ReadonlySet<ObjectId>;
  /** Mundo atual (texto/visibilidade gravados por ações). */
  world?: WorldState;
  /** Textos de fala que o slide ANTERIOR da sessão mostrou (`SlideLines.texts` dele). */
  previous?: ReadonlySet<string>;
}

export interface SlideLines {
  /** As falas NOVAS deste slide, na ordem do palco. */
  lines: BacklogLine[];
  /** TODOS os textos de fala na tela (para o `previous` do slide seguinte). */
  texts: Set<string>;
}

/** Texto de uma forma (parágrafos separados por `\n`). */
export function shapeText(o: SceneObject, world?: WorldState): string {
  if (o.kind !== 'shape' || !o.text) return '';
  const w = world ? effectiveOverrideOf(world, o) : undefined;
  if (w?.text !== undefined) return w.text;
  return o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

/** Cor `#RRGGBB` visível (alfa > 0) de uma cor do formato; `undefined` = transparente/sem cor. */
export function opaqueColor(c: Color | undefined): Color | undefined {
  if (!c || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(c)) return undefined;
  if (c.length === 9 && c.slice(7).toLowerCase() === '00') return undefined;
  return c.slice(0, 7).toUpperCase();
}

/**
 * Cor do falante na Fala v0: o preenchimento sólido da etiqueta (a cor do personagem nos kits do SUB e do JANTAR),
 * senão o contorno dela, senão o contorno da caixa da fala (o JANTAR repete a cor ali).
 */
export function speakerColor(speaker: SceneObject | undefined, box?: SceneObject): Color | undefined {
  const fillOf = (o: SceneObject | undefined): Color | undefined =>
    o && 'fill' in o && o.fill?.type === 'solid' ? opaqueColor(o.fill.color) : undefined;
  const lineOf = (o: SceneObject | undefined): Color | undefined =>
    o && 'line' in o && o.line?.fill.type === 'solid' ? opaqueColor(o.line.fill.color) : undefined;
  return fillOf(speaker) ?? lineOf(speaker) ?? lineOf(box);
}

/** A fala F5 como linha do histórico. */
export function lineEntry(line: ResolvedLine): BacklogLine {
  return {
    ...(line.name !== undefined ? { name: line.name } : {}),
    ...(line.color ? { color: line.color } : {}),
    text: line.text,
    runs: line.runs,
    source: 'line',
  };
}

/** Distância entre dois retângulos (0 = se tocam/sobrepõem). */
function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.hypot(dx, dy);
}

interface RoleBox {
  object: ShapeObject;
  bounds: Rect;
  text: string;
}

/**
 * Caixas da Fala v0 VISÍVEIS (não ocultas no slide nem pelo mundo; dentro de grupo oculto também não) com texto, na
 * ordem de desenho, com a caixa no slide (`worldBounds` pela cadeia de grupos).
 */
export function roleBoxes(
  slide: Slide,
  role: 'dialogue' | 'speaker',
  opts: { world?: WorldState; exclude?: ReadonlySet<ObjectId> } = {},
): RoleBox[] {
  const out: RoleBox[] = [];
  const shown = (o: SceneObject): boolean => {
    const w = opts.world ? effectiveOverrideOf(opts.world, o) : undefined;
    if (w?.visible === false) return false;
    return !o.hidden || w?.visible === true;
  };
  forEachObject(slide.objects, (o, ancestors) => {
    if (o.kind !== 'shape' || o.text?.role !== role || opts.exclude?.has(o.id)) return;
    if (!shown(o) || !ancestors.every(shown)) return;
    const text = shapeText(o, opts.world).trim();
    if (!text) return;
    out.push({ object: o, bounds: worldBounds([...ancestors, o]), text });
  });
  return out;
}

/** Uma caixa de fala no palco (`text.role: 'dialogue'`) com o nome da etiqueta mais perto. */
export interface SpeechBlock {
  object: ObjectId;
  bounds: Rect;
  text: string;
  speakerObject?: ObjectId;
  name?: string;
  color?: Color;
}

/**
 * As caixas de FALA no palco de um slide (resolvido): toda forma visível com `text.role: 'dialogue'` — a caixa da
 * Fala v0 ou a vaga `dialogue` de um layout (o resolvedor marca o papel) —, na ordem de desenho, cada uma com a
 * etiqueta `speaker` mais perto (até `speakerGapPt`) e a cor dela. Texto igual no mesmo slide conta uma vez (a 2ª
 * camada do estilo B do SUB). O modo leitura do player desenha a folha a partir daqui.
 */
export function speechBlocks(
  slide: Slide,
  opts: { world?: WorldState; exclude?: ReadonlySet<ObjectId> } = {},
): SpeechBlock[] {
  const boxes = roleBoxes(slide, 'dialogue', opts);
  const speakers = roleBoxes(slide, 'speaker', opts);
  const seen = new Set<string>();
  const out: SpeechBlock[] = [];
  for (const b of boxes) {
    if (seen.has(b.text)) continue;
    seen.add(b.text);
    let near: RoleBox | undefined;
    let best = Infinity;
    for (const s of speakers) {
      const d = rectGap(b.bounds, s.bounds);
      if (d <= READER_CONFIG.speakerGapPt && d < best) {
        best = d;
        near = s;
      }
    }
    const color = near ? speakerColor(near.object, b.object) : undefined;
    out.push({
      object: b.object.id,
      bounds: b.bounds,
      text: b.text,
      ...(near ? { speakerObject: near.object.id, name: near.text.replace(/\s+/g, ' ') } : {}),
      ...(color ? { color } : {}),
    });
  }
  return out;
}

/**
 * As falas que o slide mostrou (regras no topo do arquivo): a fala F5, ou as caixas da Fala v0 com o nome da etiqueta
 * mais perto — sem repetir texto do próprio slide nem do slide anterior.
 */
export function slideLines(input: SlideLinesInput): SlideLines {
  if (input.line) {
    const texts = new Set<string>([input.line.text.trim()]);
    return { lines: input.line.text.trim() ? [lineEntry(input.line)] : [], texts };
  }
  const opts = {
    ...(input.world ? { world: input.world } : {}),
    ...(input.layoutObjects ? { exclude: input.layoutObjects } : {}),
  };
  const texts = new Set<string>();
  const lines: BacklogLine[] = [];
  for (const b of speechBlocks(input.slide, opts)) {
    texts.add(b.text);
    if (input.previous?.has(b.text)) continue;
    lines.push({
      ...(b.name !== undefined ? { name: b.name } : {}),
      ...(b.speakerObject ? { speakerObject: b.speakerObject } : {}),
      ...(b.color ? { color: b.color } : {}),
      text: b.text,
      source: 'box',
      object: b.object,
    });
  }
  return { lines, texts };
}

/** Histórico da sessão: as falas na ordem em que apareceram (no máximo `max`). */
export class Backlog {
  private list: BacklogEntry[] = [];
  readonly max: number;

  constructor(max: number = READER_CONFIG.backlogMax) {
    this.max = Math.max(1, max);
  }

  /** As falas de um slide que entrou (`seq` = ordem de entrada). */
  push(seq: number, slide: SlideId, lines: readonly BacklogLine[]): void {
    for (const l of lines) this.list.push({ ...l, seq, slide });
    if (this.list.length > this.max) this.list.splice(0, this.list.length - this.max);
  }

  /**
   * F8.06: põe ANTES de tudo as falas reconstruídas de um save carregado (`historyBacklog`; `seq` ≤ 0, então o
   * "voltar fala" nunca as corta). O teto `max` vale (saem as mais antigas).
   */
  prepend(entries: readonly BacklogEntry[]): void {
    if (!entries.length) return;
    this.list = [...entries, ...this.list];
    if (this.list.length > this.max) this.list.splice(0, this.list.length - this.max);
  }

  /** "Voltar fala": tira as falas dos slides que entraram a partir de `seq` (inclusive). */
  truncateFrom(seq: number): void {
    const i = this.list.findIndex((e) => e.seq >= seq);
    if (i >= 0) this.list.length = i;
  }

  clear(): void {
    this.list = [];
    this.clears++;
  }

  /**
   * F8.06: quantas vezes o histórico foi limpo (sessão nova do leitor). Quem reconstrói o histórico de um save
   * (assíncrono) só o põe se nada limpou no meio (`Backlog.prepend` de um jogo que já saiu seria lixo).
   */
  get epoch(): number {
    return this.clears;
  }

  private clears = 0;

  entries(): readonly BacklogEntry[] {
    return this.list;
  }

  get size(): number {
    return this.list.length;
  }
}

/** O que `historyBacklog` precisa de um slide do histórico (o `ResolvedSlide` serve). */
export interface HistorySlide {
  slide: Slide;
  line?: ResolvedLine | null;
  layoutObjects?: ReadonlySet<ObjectId>;
}

/**
 * F8.06 (F8_DESENHO §5.3) — o histórico de falas RECONSTRUÍDO ao carregar um save: as falas dos slides do
 * `SaveData.history` (o atual, o ÚLTIMO, fica de fora — ele entra pelo próprio evento de slide), pela MESMA regra da
 * sessão (`slideLines`, com o "não repetir" do slide anterior), no máximo `max` falas (as mais recentes;
 * `READER_CONFIG.restoredLines`). `lookup` dá o slide resolvido (`null`/erro = o slide sumiu: pula). O mundo é o do
 * save (o texto gravado por `setText` vale como está agora). As entradas saem com `seq` ≤ 0, em ordem
 * (`Backlog.prepend`).
 */
export async function historyBacklog(
  history: readonly SlideId[],
  lookup: (id: SlideId) => Promise<HistorySlide | null>,
  opts: { world?: WorldState; max?: number } = {},
): Promise<BacklogEntry[]> {
  const max = Math.max(0, opts.max ?? READER_CONFIG.restoredLines);
  const ids = history.slice(0, -1);
  if (!max || !ids.length) return [];
  const found = await Promise.all(ids.map((id) => lookup(id).catch(() => null)));
  const out: BacklogLine[][] = [];
  let previous: ReadonlySet<string> = new Set();
  for (const r of found) {
    if (!r) {
      out.push([]);
      previous = new Set();
      continue;
    }
    const sl = slideLines({
      slide: r.slide,
      line: r.line ?? null,
      ...(r.layoutObjects ? { layoutObjects: r.layoutObjects } : {}),
      ...(opts.world ? { world: opts.world } : {}),
      previous,
    });
    out.push(sl.lines);
    previous = sl.texts;
  }
  const entries: BacklogEntry[] = [];
  out.forEach((lines, i) => {
    const seq = i - out.length; // −n … −1
    for (const l of lines) entries.push({ ...l, seq, slide: ids[i] as SlideId });
  });
  return entries.slice(Math.max(0, entries.length - max));
}

// ---------------------------------------------------------------------------
// Pular só o lido, Auto
// ---------------------------------------------------------------------------

/**
 * O pular (Ctrl segurado / ⏩) passa por este slide? Nunca por um campo de texto; com `skipUnread` ("pular tudo"),
 * por todos os outros; senão só pelos já lidos ANTES desta entrada (`SkipInfo.seenBefore` — `PlayerProfile.seen`).
 */
export function readerCanSkip(
  info: { seenBefore: boolean; hasTextInput: boolean; slide?: Pick<Slide, 'autoStop'> },
  prefs: Pick<PlayerPrefs, 'skipUnread'>,
): boolean {
  if (info.hasTextInput) return false;
  // F8.07: "momento de peso" (`Slide.autoStop`) — o Pular para aqui, como o Auto
  if (info.slide?.autoStop === true) return false;
  return prefs.skipUnread === true || info.seenBefore;
}

/**
 * F8.07 — o RITMO do Auto num slide (FORMATO §5.1, `Slide.autoStop`/`autoHoldMs`; do PRÓPRIO slide): `stop` = o Auto
 * não avança daqui (o jogador continua com um toque; o Auto segue ligado para os próximos); `holdMs` = quanto o Auto
 * segura A MAIS antes de seguir (≥ 0; o Pular passa direto). Sem os campos: `{ stop: false, holdMs: 0 }` (como antes).
 */
export function autoRhythm(slide: Pick<Slide, 'autoStop' | 'autoHoldMs'> | null | undefined): {
  stop: boolean;
  holdMs: number;
} {
  const hold = slide?.autoHoldMs;
  return {
    stop: slide?.autoStop === true,
    holdMs: typeof hold === 'number' && Number.isFinite(hold) && hold > 0 ? hold : 0,
  };
}

/** Letras de um texto na unidade da máquina de escrever (`iterationUnits`, sem os espaços). */
export function letterCount(text: string): number {
  if (!text) return 0;
  // só o texto conta para a unidade (fonte/tamanho/cor não mudam o que é letra)
  const paragraphs: Paragraph[] = text
    .split('\n')
    .map((t) => ({ runs: [{ text: t, font: '', size: 1, color: '#000000' }] }));
  return iterationUnits(paragraphs, 'letter').length;
}

/** Espera do Auto depois da fala completa (ms): `autoDelayMs + letras × autoPerLetterMs`. */
export function autoWaitMs(letters: number, prefs: Pick<PlayerPrefs, 'autoDelayMs' | 'autoPerLetterMs'>): number {
  const delay = finiteOr(prefs.autoDelayMs, READER_CONFIG.autoDelayMs);
  const per = finiteOr(prefs.autoPerLetterMs, READER_CONFIG.autoPerLetterMs);
  return Math.max(0, delay) + Math.max(0, letters) * Math.max(0, per);
}

function finiteOr(v: number | undefined, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

// ---------------------------------------------------------------------------
// Voltar fala
// ---------------------------------------------------------------------------

/** Um slide em que o jogador entrou, com o instantâneo de ENTRADA (`Game.snapshot()`). */
export interface TrailEntry {
  seq: number;
  slide: SlideId;
  chapter: ChapterId;
  snapshot: SaveData;
  /**
   * Slide de PASSAGEM: o jogador não parou nele (avança sozinho — `trailKind` `pass` — ou saiu sozinho antes de
   * qualquer gesto — `timed` sem gesto). O "voltar" passa por cima. Ausente/`false` = parada.
   */
  passing?: boolean;
}

/**
 * Como o slide espera o jogador, para o "voltar fala":
 * - `stop`: espera o jogador (sem `afterMs`, escolha, minigame/desafio) — o "voltar" para nele;
 * - `pass`: avança SOZINHO pelo `afterMs` e não aceita gesto (sem "tocar em qualquer lugar", sem escolha, sem objeto
 *   interativo — o passo de movimento da F5, as transições de 0 ms dos jogos importados): sempre passagem;
 * - `timed`: avança sozinho pelo `afterMs` MAS aceita gesto (`tapAnywhere` ou objeto interativo): parada só se o
 *   jogador fez algum gesto nele (senão saiu sozinho — passagem; quem marca é o player, `RollbackTrail.markPassing`).
 * `interactive` = o slide tem alvo de toque além do "qualquer lugar" (objeto com clique, controle — o player mede).
 */
export type TrailKind = 'stop' | 'timed' | 'pass';

export function trailKind(
  slide: Pick<Slide, 'advance' | 'choices' | 'module' | 'challenge'>,
  interactive = false,
): TrailKind {
  if (slide.module || slide.challenge || slide.choices) return 'stop';
  if (slide.advance.afterMs === undefined) return 'stop';
  return slide.advance.tapAnywhere === true || interactive ? 'timed' : 'pass';
}

/**
 * Trilha do "voltar fala": os slides em que o jogador entrou, o atual por último. Barreira (minigame/desafio) e
 * capítulo novo recomeçam a trilha — voltar nunca atravessa os dois. O alvo do "voltar" é a última PARADA antes do
 * atual (as entradas `passing` ficam na trilha, mas o voltar passa por cima delas).
 */
export class RollbackTrail {
  private list: TrailEntry[] = [];
  readonly max: number;

  constructor(max: number = READER_CONFIG.rollbackMax) {
    this.max = Math.max(2, max);
  }

  /**
   * Entrou num slide. `barrier`: slide de minigame/desafio — a trilha recomeça SEM ele (não se volta para dentro nem
   * por cima dele). Capítulo diferente do último = trilha nova.
   */
  enter(entry: TrailEntry, opts: { barrier?: boolean } = {}): void {
    const last = this.list[this.list.length - 1];
    if (opts.barrier) {
      this.list = [];
      return;
    }
    if (last && last.chapter !== entry.chapter) this.list = [];
    this.list.push(entry);
    if (this.list.length > this.max) this.list.splice(0, this.list.length - this.max);
  }

  /** O jogador não parou no slide da entrada `seq` (saiu sozinho antes de qualquer gesto): vira passagem. */
  markPassing(seq: number): void {
    const e = this.list.find((x) => x.seq === seq);
    if (e) e.passing = true;
  }

  /** A entrada do slide atual (a última), ou `null`. */
  last(): TrailEntry | null {
    return this.list[this.list.length - 1] ?? null;
  }

  /** Índice do alvo: a última PARADA antes do atual (`-1` = nenhuma). */
  private targetIndex(): number {
    for (let i = this.list.length - 2; i >= 0; i--) if (this.list[i]?.passing !== true) return i;
    return -1;
  }

  /** Para onde "voltar" leva agora (a última parada antes do slide atual), ou `null`. */
  target(): TrailEntry | null {
    const i = this.targetIndex();
    return i >= 0 ? (this.list[i] ?? null) : null;
  }

  /**
   * Tira da trilha o alvo e tudo depois dele (as passagens no meio e o atual) e devolve o alvo (`null` = não há para
   * onde voltar). O alvo volta a entrar pela entrada de slide que o `rollback` provoca; se o `rollback` falhar,
   * `undo(r)` devolve tudo.
   */
  takeBack(): { target: TrailEntry; removed: TrailEntry[] } | null {
    const i = this.targetIndex();
    if (i < 0) return null;
    const removed = this.list.splice(i);
    return { target: removed[0] as TrailEntry, removed };
  }

  /** Devolve o que `takeBack` tirou (o `rollback` falhou: o slide atual continua na tela). */
  undo(r: { removed: readonly TrailEntry[] }): void {
    this.list.push(...r.removed);
  }

  clear(): void {
    this.list = [];
  }

  get size(): number {
    return this.list.length;
  }

  entries(): readonly TrailEntry[] {
    return this.list;
  }
}
