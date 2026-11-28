/**
 * Comandos de INSERIR (dono: E08 — docs/EDITOR.md §3.2 Inserir/Desenhar, §8.6): formas (presets da
 * `@vnbobo/geometry` e linhas), caixa de texto, Forma Livre desenhada à mão (`custom`), imagens e
 * áudio. Cada inserção é UMA entrada da história: o asset novo (`ensureAsset` do E01 — mesmo hash =
 * mesmo arquivo) e o objeto entram no MESMO comando; a seleção passa a ser o objeto novo.
 *
 * Padrões do Office (PowerPoint 2013+, tema do Office): forma com preenchimento azul `#4472C4` e
 * contorno `#2F528F` de 1 pt; linha `#4472C4` de 0,75 pt; caixa de texto sem preenchimento nem
 * contorno, Calibri 18 preta, "Redimensionar forma para ajustar o texto"; imagem no tamanho natural
 * (px × 72 / dpi), reduzida para caber no slide; nomes como os do PowerPoint em português
 * ("Retângulo 3", "CaixaDeTexto 4", "Imagem 5") — o número vem da contagem de objetos do slide,
 * como o `cNvPr id`, e nunca repete um nome do slide.
 *
 * Os bytes de imagem/áudio NÃO passam por aqui: a interface guarda o `Blob` no `PendingAssets` do
 * E02 ANTES de despachar (`src/insert/files.ts`).
 *
 * PURO (`src/doc/`): sem DOM. As contas de caixa/caminho (`naturalImageBox`, `lineBox`,
 * `freeformShape`) também servem à interface (ferramentas `insert`/`draw` do palco).
 */
import type { Draft } from 'immer';
import {
  OOXML_DEFAULTS,
  type AssetEntry,
  type AssetId,
  type CustomGeometry,
  type Effect,
  type EffectGroup,
  type FontSubstitution,
  type Geometry,
  type ImageObject,
  type InteractiveSequence,
  type Line,
  type MediaObject,
  type ObjectId,
  type PathCommand,
  type Point,
  type Rect,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
  type Timeline,
} from '@vnbobo/format';
import { CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { newObjectId } from '../ids.ts';
import type { EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import { insertObjects, walkObjects } from '../slide-view.ts';
import { ensureAsset } from './assets.ts';
import { roundPt } from './canvas.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Padrões do Office
// ---------------------------------------------------------------------------

/** Cores e espessuras dos objetos NOVOS (tema do Office, PowerPoint 2013+). */
export const OFFICE_DEFAULTS = {
  /** Preenchimento da forma (Ênfase 1). */
  fill: '#4472C4',
  /** Contorno da forma (Ênfase 1, mais escuro 50 %). */
  line: '#2F528F',
  lineWidth: 1,
  /** Linha/seta (Ênfase 1, 0,75 pt). */
  connector: '#4472C4',
  connectorWidth: 0.75,
  /** Família do texto novo (a substituta livre entra no projeto junto — `TEXT_FONT_SUBSTITUTION`). */
  font: 'Calibri',
  fontSize: OOXML_DEFAULTS.fontSizePt,
  /** Texto dentro de uma forma preenchida (branco) e numa caixa de texto (preto). */
  shapeText: '#FFFFFF',
  boxText: '#000000',
} as const;

/** A substituta livre da família do texto novo (DECISOES #7: a métrica do Calibri). */
export const TEXT_FONT_SUBSTITUTION: Readonly<Record<string, FontSubstitution>> = Object.freeze({
  Calibri: { family: 'Carlito', metricCompatible: true },
});

/** Tamanho de uma forma inserida com um CLIQUE (sem arrastar): 1 polegada, como o PowerPoint. */
export const CLICK_SHAPE_PT = 72;
/** Caixa de texto inserida com um clique: largura (pt) e altura de uma linha de 18 pt. */
export const CLICK_TEXTBOX = { w: 240, h: 30 } as const;
/** Ícone do áudio (pt), como o alto-falante do PowerPoint. */
export const AUDIO_ICON_PT = 36;
/** DPI padrão de imagem sem metadado (o PowerPoint usa 96). */
export const IMAGE_DPI = OOXML_DEFAULTS.imageDpi;

/** Nomes-base do PowerPoint em português para o que não vem do catálogo de formas. */
export const BASE_NAMES = {
  textbox: 'CaixaDeTexto',
  image: 'Imagem',
  audio: 'Áudio',
  freeform: 'Forma Livre: Forma',
  scribble: 'Forma Livre: Rabisco',
  shape: 'Forma',
} as const;

// ---------------------------------------------------------------------------
// Contas puras (também da interface)
// ---------------------------------------------------------------------------

/** Palco do projeto (pt). */
export function stageOf(doc: Pick<EditorDoc, 'project'>): { w: number; h: number } {
  return { w: doc.project.stage?.w ?? 960, h: doc.project.stage?.h ?? 540 };
}

/**
 * Caixa de uma imagem nova: tamanho NATURAL (px × 72 / dpi; 96 sem metadado), reduzida (nunca
 * ampliada) para caber no slide; centrada em `at` (ponto do palco — soltar/colar) ou no slide, e
 * mantida dentro dele.
 */
export function naturalImageBox(
  entry: Pick<AssetEntry, 'w' | 'h' | 'dpi'>,
  stage: { w: number; h: number },
  at?: Point,
): Rect {
  const dpiX = entry.dpi?.x && entry.dpi.x > 0 ? entry.dpi.x : IMAGE_DPI;
  const dpiY = entry.dpi?.y && entry.dpi.y > 0 ? entry.dpi.y : IMAGE_DPI;
  let w = entry.w && entry.w > 0 ? (entry.w * 72) / dpiX : CLICK_SHAPE_PT * 2;
  let h = entry.h && entry.h > 0 ? (entry.h * 72) / dpiY : CLICK_SHAPE_PT * 2;
  const k = Math.min(1, stage.w / w, stage.h / h);
  w *= k;
  h *= k;
  const cx = at?.x ?? stage.w / 2;
  const cy = at?.y ?? stage.h / 2;
  const x = Math.min(Math.max(cx - w / 2, 0), stage.w - w);
  const y = Math.min(Math.max(cy - h / 2, 0), stage.h - h);
  return { x: roundPt(x), y: roundPt(y), w: roundPt(w), h: roundPt(h) };
}

/** Caixa normalizada de um arrasto (`a` → `b`) — Shift = quadrado, Ctrl = a partir do centro. */
export function dragBox(a: Point, b: Point, opts: { square?: boolean; fromCenter?: boolean } = {}): Rect {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (opts.square) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  if (opts.fromCenter) {
    return {
      x: roundPt(a.x - Math.abs(dx)),
      y: roundPt(a.y - Math.abs(dy)),
      w: roundPt(2 * Math.abs(dx)),
      h: roundPt(2 * Math.abs(dy)),
    };
  }
  return {
    x: roundPt(Math.min(a.x, a.x + dx)),
    y: roundPt(Math.min(a.y, a.y + dy)),
    w: roundPt(Math.abs(dx)),
    h: roundPt(Math.abs(dy)),
  };
}

/**
 * Caixa + espelhos de uma LINHA de `a` até `b` (o preset `line` vai do canto superior esquerdo ao
 * inferior direito da caixa; os outros sentidos são espelhos, como o PowerPoint grava). Shift =
 * passos de 45°.
 */
export function lineBox(a: Point, b: Point, snap45 = false): { box: Rect; flipH: boolean; flipV: boolean } {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (snap45) {
    const len = Math.hypot(dx, dy);
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    dx = Math.cos(ang) * len;
    dy = Math.sin(ang) * len;
    if (Math.abs(dx) < 1e-9) dx = 0;
    if (Math.abs(dy) < 1e-9) dy = 0;
  }
  return {
    box: {
      x: roundPt(Math.min(a.x, a.x + dx)),
      y: roundPt(Math.min(a.y, a.y + dy)),
      w: roundPt(Math.abs(dx)),
      h: roundPt(Math.abs(dy)),
    },
    flipH: dx < 0,
    flipV: dy < 0,
  };
}

/** Distância de `p` ao segmento `a`–`b`. */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Ramer–Douglas–Peucker: tira os pontos que ficam a menos de `tolerance` pt da linha. */
export function simplifyPolyline(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop() as [number, number];
    let best = -1;
    let dist = tolerance;
    for (let k = i + 1; k < j; k++) {
      const d = segmentDistance(points[k] as Point, points[i] as Point, points[j] as Point);
      if (d > dist) {
        dist = d;
        best = k;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([i, best], [best, j]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/**
 * Forma Livre a partir dos pontos do palco: caixa = a dos pontos; caminho no espaço da própria
 * caixa (`w × h`, sempre > 0 — FORMATO §6); `closed` fecha com `Z` e preenche; aberta = só
 * contorno (`fill: 'none'` no caminho). `null` = menos de 2 pontos distintos.
 */
export function freeformShape(
  points: readonly Point[],
  closed: boolean,
  tolerance = 0.75,
): { box: Rect; geometry: CustomGeometry } | null {
  const pts = simplifyPolyline(
    points.filter((p, i) => i === 0 || p.x !== points[i - 1]?.x || p.y !== points[i - 1]?.y),
    tolerance,
  );
  if (pts.length < 2) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  if (w === 0 && h === 0) return null;
  const pw = Math.max(w, 1);
  const ph = Math.max(h, 1);
  const r = (n: number): number => Math.round(n * 1000) / 1000;
  const commands: PathCommand[] = pts.map((p, i) => [i === 0 ? 'M' : 'L', r(p.x - x0), r(p.y - y0)] as PathCommand);
  if (closed) commands.push(['Z']);
  return {
    box: { x: roundPt(x0), y: roundPt(y0), w: roundPt(w), h: roundPt(h) },
    geometry: { custom: { paths: [{ w: r(pw), h: r(ph), ...(closed ? {} : { fill: 'none' as const }), commands }] } },
  };
}

/** Nome livre no slide: `<base> <n>` com `n` a partir do nº de objetos + 1 (o `cNvPr id` − 1, como o PowerPoint). */
export function freeName(draft: DraftDoc | EditorDoc, slide: SlideId, base: string, taken?: Set<string>): string {
  const names = taken ?? new Set<string>();
  let count = 0;
  if (!taken) {
    walkObjects(draft, slide, (o) => {
      names.add(o.name);
      count++;
    });
  } else count = names.size;
  let n = count + 1;
  while (names.has(`${base} ${n}`)) n++;
  const name = `${base} ${n}`;
  names.add(name);
  return name;
}

/** Acrescenta a substituta livre das famílias de texto novo que o projeto ainda não tem. */
function addTextFonts(draft: DraftDoc, body: TextBody | undefined): void {
  if (!body) return;
  const subs = draft.project.fonts.substitutions;
  for (const p of body.paragraphs) {
    for (const s of [...p.runs, ...(p.endStyle ? [p.endStyle] : [])]) {
      const sub = s.font ? TEXT_FONT_SUBSTITUTION[s.font] : undefined;
      if (s.font && sub && !subs[s.font]) subs[s.font] = { ...sub };
    }
  }
}

/** Corpo de uma caixa de texto nova (vazia, com o estilo do texto que vai ser digitado). */
export function emptyTextBoxBody(): TextBody {
  return {
    insets: { ...OOXML_DEFAULTS.textInsets },
    anchor: 't',
    wrap: true,
    autofit: 'shape',
    paragraphs: [
      {
        runs: [],
        endStyle: { font: OFFICE_DEFAULTS.font, size: OFFICE_DEFAULTS.fontSize, color: OFFICE_DEFAULTS.boxText },
      },
    ],
  };
}

function solidLine(color: string, width: number): Line {
  return { width, fill: { type: 'solid', color } };
}

// ---------------------------------------------------------------------------
// Formas, linhas, caixa de texto e Forma Livre
// ---------------------------------------------------------------------------

/**
 * Estilo do objeto novo: `shape` (preenchida, com contorno), `line` (só contorno; `arrow` = com
 * ponta no fim), `textbox` (sem preenchimento nem contorno, com corpo de texto), `freeform`
 * (fechada = como `shape`; aberta = como `line`).
 */
export type InsertStyle = 'shape' | 'line' | 'arrow' | 'textbox';

export interface InsertShapeArgs {
  slide: SlideId;
  geometry: Geometry;
  box: Rect;
  style?: InsertStyle;
  flipH?: boolean;
  flipV?: boolean;
  /** Nome-base do PowerPoint ("Retângulo", "Elipse"); o número vem do slide. */
  baseName?: string;
  /** Texto inicial (só caixa de texto; padrão vazio com Calibri 18). */
  text?: TextBody;
}

function shapeOf(args: InsertShapeArgs, id: ObjectId, name: string): ShapeObject {
  const style = args.style ?? 'shape';
  const box = { x: roundPt(args.box.x), y: roundPt(args.box.y), w: roundPt(args.box.w), h: roundPt(args.box.h) };
  if (box.w < 0 || box.h < 0 || !Number.isFinite(box.w + box.h + box.x + box.y)) {
    throw new CommandError('Tamanho inválido para a forma nova.');
  }
  const base: ShapeObject = {
    id,
    name,
    kind: 'shape',
    ...box,
    ...(args.flipH ? { flipH: true } : {}),
    ...(args.flipV ? { flipV: true } : {}),
    geometry: args.geometry,
    fill: { type: 'solid', color: OFFICE_DEFAULTS.fill },
  };
  const openPath =
    'custom' in args.geometry &&
    args.geometry.custom.paths.every((p) => p.fill === 'none' && p.commands.at(-1)?.[0] !== 'Z');
  if (style === 'textbox') {
    return { ...base, fill: { type: 'none' }, text: args.text ?? emptyTextBoxBody() };
  }
  if (style === 'line' || style === 'arrow' || openPath) {
    const line = solidLine(OFFICE_DEFAULTS.connector, OFFICE_DEFAULTS.connectorWidth);
    return {
      ...base,
      fill: { type: 'none' },
      line: style === 'arrow' ? { ...line, tail: { type: 'triangle' } } : line,
    };
  }
  return { ...base, line: solidLine(OFFICE_DEFAULTS.line, OFFICE_DEFAULTS.lineWidth) };
}

/**
 * Inserir › Formas / Caixa de Texto / Desenhar Forma Livre: o objeto novo POR CIMA de tudo (raiz
 * do slide), com os padrões do Office. Caixa de texto: o texto novo em Calibri leva a substituta
 * livre (Carlito) para o projeto no mesmo comando.
 */
export const insertShape = defineCommand<InsertShapeArgs>({
  id: 'insert.shape',
  label: (a) => (a.style === 'textbox' ? 'Inserir Caixa de Texto' : 'Inserir Forma'),
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const id = newObjectId(args.slide, ctx.newUlid);
    const fallback = args.style === 'textbox' ? BASE_NAMES.textbox : BASE_NAMES.shape;
    const name = freeName(draft, args.slide, args.baseName?.trim() || fallback);
    const o = shapeOf(args, id, name);
    insertObjects(draft, args.slide, { parent: null }, [o]);
    addTextFonts(draft, o.text);
    return { slide: args.slide, slides: [args.slide], objects: [id] };
  },
});

// ---------------------------------------------------------------------------
// Imagem e áudio
// ---------------------------------------------------------------------------

export interface InsertImageArgs {
  slide: SlideId;
  asset: AssetId;
  /** Entrada nova do asset (imagem que ainda não está no projeto). */
  entry?: AssetEntry;
  /** Caixa (padrão: tamanho natural, centrada — `naturalImageBox`). */
  box?: Rect;
  /** Centro desejado (soltar/colar num ponto do slide) quando não há `box`. */
  at?: Point;
  /** Texto alternativo (acessibilidade). */
  alt?: string;
}

function requireAsset(draft: DraftDoc, id: AssetId, kind: AssetEntry['kind'], what: string): AssetEntry {
  const a = draft.project.assets[id] as AssetEntry | undefined;
  if (!a) throw new CommandError(`${what} ${id} não está no projeto.`);
  if (a.kind !== kind)
    throw new CommandError(kind === 'image' ? 'Escolha um arquivo de imagem.' : 'Escolha um arquivo de áudio.');
  return a;
}

/** Inserir › Imagens (arquivo, arrastar, colar): asset (se novo) + objeto numa entrada. */
export const insertImage = defineCommand<InsertImageArgs>({
  id: 'insert.image',
  label: 'Inserir Imagem',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    if (args.entry) ensureAsset(draft, args.asset, args.entry);
    const entry = requireAsset(draft, args.asset, 'image', 'A imagem');
    const box = args.box ?? naturalImageBox(entry, stageOf(draft as EditorDoc), args.at);
    const id = newObjectId(args.slide, ctx.newUlid);
    const alt = args.alt?.trim();
    const o: ImageObject = {
      id,
      name: freeName(draft, args.slide, BASE_NAMES.image),
      kind: 'image',
      x: roundPt(box.x),
      y: roundPt(box.y),
      w: roundPt(box.w),
      h: roundPt(box.h),
      image: { asset: args.asset },
      ...(alt ? { alt } : {}),
    };
    insertObjects(draft, args.slide, { parent: null }, [o]);
    return { slide: args.slide, slides: [args.slide], objects: [id] };
  },
});

/** Ponto de partida do áudio ("Iniciar"): ao entrar no slide, ao tocar no ícone, ou nenhum. */
export type MediaStart = 'auto' | 'click' | 'none';

export interface InsertAudioArgs {
  slide: SlideId;
  asset: AssetId;
  entry?: AssetEntry;
  /** Pôster (ícone do alto-falante), quando a interface conseguiu gerar um. */
  poster?: { asset: AssetId; entry?: AssetEntry };
  /** Centro do ícone (padrão: o centro do slide). */
  at?: Point;
  /** "Iniciar" (padrão `auto`: num jogo, "Na Sequência de Cliques" nunca tocaria com o toque). */
  start?: MediaStart;
}

/**
 * Inserir › Áudio: o objeto `media` (ícone de 36 pt, oculto quando parado — como "Ocultar Durante
 * a Apresentação") e, com `start: 'auto'`, o efeito de mídia "Reproduzir" no início do slide (o
 * MESMO que o PowerPoint grava para "Automaticamente": `playFrom(0.0)` com o anterior). Para virar
 * MÚSICA DE FUNDO: Reprodução › Reproduzir em Segundo Plano (`music.ts`).
 */
export const insertAudio = defineCommand<InsertAudioArgs>({
  id: 'insert.audio',
  label: 'Inserir Áudio',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    if (args.entry) ensureAsset(draft, args.asset, args.entry);
    requireAsset(draft, args.asset, 'audio', 'O áudio');
    if (args.poster?.entry) ensureAsset(draft, args.poster.asset, args.poster.entry);
    if (args.poster) requireAsset(draft, args.poster.asset, 'image', 'O ícone');
    const stage = stageOf(draft as EditorDoc);
    const c = args.at ?? { x: stage.w / 2, y: stage.h / 2 };
    const s = AUDIO_ICON_PT;
    const id = newObjectId(args.slide, ctx.newUlid);
    const o: MediaObject = {
      id,
      name: freeName(draft, args.slide, BASE_NAMES.audio),
      kind: 'media',
      x: roundPt(Math.min(Math.max(c.x - s / 2, 0), stage.w - s)),
      y: roundPt(Math.min(Math.max(c.y - s / 2, 0), stage.h - s)),
      w: s,
      h: s,
      media: { asset: args.asset, type: 'audio', hideWhenStopped: true },
      ...(args.poster ? { poster: { asset: args.poster.asset } } : {}),
    };
    insertObjects(draft, args.slide, { parent: null }, [o]);
    const start = args.start ?? 'auto';
    if (start !== 'none') applyMediaStart(draft, args.slide, id, start);
    return { slide: args.slide, slides: [args.slide], objects: [id] };
  },
});

// ---------------------------------------------------------------------------
// "Iniciar" da mídia (efeitos de mídia da linha do tempo)
// ---------------------------------------------------------------------------

/** Efeito "Reproduzir" (Automaticamente) — o que o PowerPoint grava: `playFrom(0.0)` com o anterior. */
export function playEffect(target: ObjectId): Effect {
  return {
    target: { object: target },
    class: 'media',
    presetId: 1,
    start: 'with',
    delay: 0,
    behaviors: [{ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)', delay: 0, dur: 1, fill: 'hold' }],
  };
}

/** Efeito "Pausar/Retomar" do gatilho no próprio ícone ("Ao Ser Clicado"). */
export function toggleEffect(target: ObjectId): Effect {
  return {
    target: { object: target },
    class: 'media',
    presetId: 2,
    start: 'click',
    delay: 0,
    behaviors: [{ type: 'cmd', cmdType: 'call', cmd: 'togglePause', delay: 0, dur: 1, fill: 'hold' }],
  };
}

const isMediaEffectOf = (e: Effect, id: ObjectId): boolean => e.class === 'media' && e.target.object === id;

/** "Iniciar" atual de uma mídia, lido da linha do tempo do slide. */
export function mediaStartOf(slide: Pick<Slide, 'timeline'> | null | undefined, id: ObjectId): MediaStart {
  const tl = slide?.timeline;
  if (!tl) return 'none';
  if (
    tl.interactive?.some((q) => q.trigger === id && q.groups.some((g) => g.effects.some((e) => isMediaEffectOf(e, id))))
  ) {
    return 'click';
  }
  if (tl.main.some((g) => g.effects.some((e) => isMediaEffectOf(e, id)))) return 'auto';
  return 'none';
}

/**
 * Troca o "Iniciar" de uma mídia no rascunho: tira os efeitos de mídia dela (sequência principal e
 * a sequência interativa do próprio ícone) e põe o novo — `auto` no 1º grupo automático (criado no
 * início se não houver), `click` numa sequência interativa disparada pelo ícone. Listas trocadas
 * por INTEIRO. Devolve `true` se mudou.
 */
export function applyMediaStart(draft: DraftDoc, slide: SlideId, id: ObjectId, start: MediaStart): boolean {
  const s = draft.slides[slide] as Draft<Slide> | undefined;
  if (!s) throw new CommandError(`O slide ${slide} não existe.`);
  const before = mediaStartOf(s as Slide, id);
  if (before === start) return false;
  const tl = (s.timeline ?? { main: [] }) as Timeline;
  const main: EffectGroup[] = [];
  for (const g of tl.main) {
    const effects = g.effects.filter((e) => !isMediaEffectOf(e, id));
    if (effects.length) main.push(effects.length === g.effects.length ? g : { ...g, effects });
  }
  let interactive: InteractiveSequence[] | undefined = tl.interactive
    ? tl.interactive.flatMap((q) => {
        if (q.trigger !== id) return [q];
        const groups = q.groups
          .map((g) => ({ ...g, effects: g.effects.filter((e) => !isMediaEffectOf(e, id)) }))
          .filter((g) => g.effects.length);
        return groups.length ? [{ ...q, groups }] : [];
      })
    : undefined;
  if (start === 'auto') {
    const first = main[0];
    if (first && first.trigger === 'auto') main[0] = { ...first, effects: [...first.effects, playEffect(id)] };
    else main.unshift({ trigger: 'auto', effects: [playEffect(id)] });
  } else if (start === 'click') {
    interactive = [
      ...(interactive ?? []),
      { trigger: id, groups: [{ trigger: 'click', effects: [toggleEffect(id)] }] },
    ];
  }
  const next: Timeline = { ...tl, main };
  if (interactive?.length) next.interactive = interactive;
  else delete next.interactive;
  if (!next.main.length && !next.interactive && !next.build) delete s.timeline;
  else s.timeline = next;
  return true;
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

const SAMPLE_IMAGE: AssetEntry = {
  kind: 'image',
  mime: 'image/png',
  file: 'assets/0123456789abcdef.png',
  bytes: 10,
  w: 1920,
  h: 1080,
  originalName: 'cenario.png',
  origin: [{ file: 'cenario.png' }],
};

const SAMPLE_AUDIO: AssetEntry = {
  kind: 'audio',
  mime: 'audio/mpeg',
  file: 'assets/fedcba9876543210.mp3',
  bytes: 10,
  durationMs: 1000,
  originalName: 'tema.mp3',
  origin: [{ file: 'tema.mp3' }],
};

export const CONTRACT_SAMPLES: ContractSamples = {
  'insert.shape': (f) => [
    { slide: f.slide, geometry: { preset: 'roundRect' }, box: { x: 10, y: 10, w: 100, h: 50 }, baseName: 'Retângulo' },
    { slide: f.slide, geometry: { preset: 'line' }, box: { x: 10, y: 10, w: 100, h: 0 }, style: 'line', flipV: true },
    { slide: f.otherSlide, geometry: { preset: 'rect' }, box: { x: 10, y: 10, w: 240, h: 30 }, style: 'textbox' },
  ],
  'insert.image': (f) => [
    { slide: f.slide, asset: '0123456789abcdef', entry: SAMPLE_IMAGE },
    { slide: f.slide, asset: f.asset, at: { x: 0, y: 0 } },
  ],
  'insert.audio': (f) => [
    { slide: f.slide, asset: 'fedcba9876543210', entry: SAMPLE_AUDIO },
    { slide: f.otherSlide, asset: 'fedcba9876543210', entry: SAMPLE_AUDIO, start: 'click' },
  ],
};
