/**
 * Comandos de TEXTO (dono: E09 — docs/EDITOR.md §7). O editor de texto rico (Tiptap, `src/text/`)
 * converte o documento dele de volta para `TextBody` e despacha `setTextBody` com coalescência
 * `text:<id>` durante a digitação (após ~500 ms ocioso e no `flushPending` — docs/EDITOR.md §4.7) e
 * uma última vez ao sair. Os botões da faixa (Fonte/Parágrafo) aplicados à FORMA INTEIRA (sem
 * edição no lugar) despacham `formatRuns`/`formatParagraphs`; "Reduzir o texto quando houver
 * excesso" e "Redimensionar a forma" são `setTextAutofit`.
 *
 * Este arquivo é PURO (`src/doc/`): as funções de estilo (`changeRunStyle`, `changeParagraph`,
 * `normalizeRuns`, `remapTextTargets`) também servem à interface (`src/text/`), que as importa
 * DAQUI — uma definição só para a forma inteira e para a seleção de texto.
 */
import type { Draft } from 'immer';
import type {
  ControlSpec,
  Effect,
  EffectTarget,
  FontSubstitution,
  ObjectId,
  Paragraph,
  Run,
  RunStyle,
  Slide,
  SlideId,
  TextBody,
  TextLink,
  Timeline,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import type { EditorDoc } from '../model.ts';
import { patchObject, requireObject, type ObjectPatch, type ReadonlyObject } from '../slide-view.ts';

// ---------------------------------------------------------------------------
// Igualdade e normalização
// ---------------------------------------------------------------------------

/** Igualdade estrutural (JSON: ordem das chaves não importa; `undefined` = ausente). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    if (a.length !== bb.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], bb[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) if (!deepEqual(ao[k], bo[k])) return false;
  return true;
}

/** Atributos de um trecho sem o texto (o que a marca `nvRun` guarda): o `RunStyle` + `link`. */
export type RunAttrs = Omit<Run, 'text' | 'field'>;

/** `RunStyle` + `link` de um trecho (sem `text`/`field`), INTEIRO — campos futuros não caem. */
export function runAttrs(run: Run): RunAttrs {
  const { text: _t, field: _f, ...rest } = run;
  void _t;
  void _f;
  return rest;
}

/** Só o estilo (sem `link`) — o que um parágrafo vazio guarda no `endStyle`. */
export function styleOnly(run: RunStyle | Run): RunStyle {
  const { text: _t, field: _f, link: _l, ...rest } = run as Run;
  void _t;
  void _f;
  void _l;
  return rest;
}

function hasContent(r: Run): boolean {
  return r.text.length > 0 || r.field !== undefined;
}

/**
 * Forma canônica dos trechos de um parágrafo (a ida e volta pelo editor dá EXATAMENTE isto):
 * - trechos ADJACENTES com o mesmo estilo (e o mesmo `link`) viram um só (campos `field` nunca);
 * - trechos vazios saem quando o parágrafo tem texto (o render os pula: nada muda na tela, no
 *   typewriter — que conta grafemas — nem nos alvos por caractere);
 * - parágrafo SEM texto guarda só o 1º trecho vazio (o único que o render lê: `firstStyle`).
 */
export function normalizeParagraphRuns(runs: readonly Run[]): Run[] {
  if (!runs.some(hasContent)) return runs.length ? [runs[0] as Run] : [];
  const out: Run[] = [];
  for (const r of runs) {
    if (!hasContent(r)) continue;
    const last = out[out.length - 1];
    if (last && last.field === undefined && r.field === undefined && deepEqual(runAttrs(last), runAttrs(r))) {
      out[out.length - 1] = { ...last, text: last.text + r.text };
    } else out.push(r);
  }
  return out;
}

/** `normalizeParagraphRuns` em todos os parágrafos (o resto do corpo é preservado). */
export function normalizeRuns(body: TextBody): TextBody {
  return { ...body, paragraphs: body.paragraphs.map((p) => ({ ...p, runs: normalizeParagraphRuns(p.runs) })) };
}

/** Texto de um parágrafo (campos contam o texto deles), como o runtime conta (`paraOffset`). */
export function paragraphText(p: Paragraph): string {
  return p.runs.map((r) => r.text).join('');
}

// ---------------------------------------------------------------------------
// Mudanças de estilo de trecho (Fonte) e de parágrafo (Parágrafo)
// ---------------------------------------------------------------------------

/** Tamanhos da lista "Tamanho da Fonte" do PowerPoint (Aumentar/Diminuir andam por eles). */
export const FONT_SIZES: readonly number[] = [
  8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96,
];

/** Limites do tamanho de fonte (pt) — os do PowerPoint. */
export const FONT_SIZE_LIMITS = { min: 1, max: 4000 } as const;

/** Próximo tamanho da lista acima/abaixo de `size` (fora da lista: passos de 10 pt / 1 pt). */
export function stepFontSize(size: number, dir: 1 | -1): number {
  if (dir > 0) {
    const next = FONT_SIZES.find((s) => s > size + 1e-6);
    return Math.min(FONT_SIZE_LIMITS.max, next ?? Math.floor(size / 10) * 10 + 10);
  }
  const prev = [...FONT_SIZES].reverse().find((s) => s < size - 1e-6);
  return Math.max(FONT_SIZE_LIMITS.min, prev ?? Math.ceil(size) - 1);
}

export type RunStyleKey = keyof RunStyle;

/** Chaves que "Limpar Toda a Formatação" tira (fonte, tamanho, cor e idioma ficam — não há mestre). */
export const CLEARED_RUN_KEYS: readonly RunStyleKey[] = [
  'bold',
  'italic',
  'underline',
  'strike',
  'caps',
  'baseline',
  'spacing',
  'kern',
  'highlight',
  'outline',
  'shadow',
  'glow',
  'fill',
];

/**
 * Mudança de estilo de trecho, como DADO (o mesmo valor serve à forma inteira e à seleção de texto):
 * - `patch`: troca/tira chaves (`set`, `unset` — padrões ausentes, como o importador grava);
 * - `grow`/`shrink`: Aumentar/Diminuir Tamanho da Fonte (cada trecho para o próximo da lista);
 * - `clear`: Limpar Toda a Formatação;
 * - `link`: o link do TRECHO (docs/EDITOR.md §7 regra 10 — a janela Link/Configurações de Ação do
 *   E11 chama com a seleção de texto); `null` tira. Só trechos têm link: estilos de fim (`endStyle`)
 *   e o "próximo a digitar" não mudam (link não se espalha para texto novo).
 */
export type RunStyleChange =
  | { kind: 'patch'; set?: Partial<RunStyle>; unset?: readonly RunStyleKey[] }
  | { kind: 'grow' }
  | { kind: 'shrink' }
  | { kind: 'clear' }
  | { kind: 'link'; link: TextLink | null };

/** Aplica a mudança a um estilo (ou trecho: `text`/`link`/`field` ficam). Mesma referência se nada mudou. */
export function changeRunStyle<T extends RunStyle>(style: T, change: RunStyleChange): T {
  const out = { ...style } as unknown as Record<string, unknown>;
  switch (change.kind) {
    case 'patch':
      for (const k of change.unset ?? []) delete out[k];
      for (const [k, v] of Object.entries(change.set ?? {})) {
        if (v === undefined) delete out[k];
        else out[k] = v;
      }
      break;
    case 'grow':
    case 'shrink':
      out['size'] = stepFontSize(style.size, change.kind === 'grow' ? 1 : -1);
      break;
    case 'clear':
      for (const k of CLEARED_RUN_KEYS) delete out[k];
      break;
    case 'link':
      if (change.link) out['link'] = change.link;
      else delete out['link'];
      break;
  }
  return deepEqual(out, style) ? style : (out as T);
}

/** Propriedades de parágrafo editáveis pelos botões (sem os trechos e o estilo de fim). */
export type ParagraphProps = Omit<Paragraph, 'runs' | 'endStyle'>;

export interface ParagraphChange {
  set?: Partial<ParagraphProps>;
  unset?: readonly (keyof ParagraphProps)[];
  /**
   * W18 (avancado-07): o recuo de LISTA, depois do `set`/`unset`, parágrafo a parágrafo. `'hang'` (com o marcador
   * ligado): o recuo DESLOCADO padrão (`listHang`) — a linha quebrada alinha com o texto depois do marcador, como no
   * PowerPoint — no parágrafo com marcador SEM recuo próprio; `'clear'` (marcador desligado): tira o recuo deslocado
   * padrão (o próprio fica); `1`/`-1`: Aumentar/Diminuir Nível da Lista (0..8; o recuo acompanha).
   */
  listIndent?: 'hang' | 'clear' | 1 | -1;
  /**
   * O recuo deslocado (pt) que o `listIndent` usa como o PADRÃO da lista; ausente = `DEFAULT_LIST_HANG_PT`. 0 = sem
   * recuo deslocado: o marcador no começo da linha e a linha quebrada embaixo dele (só a margem anda por nível).
   */
  listHang?: number;
}

/** Recuo deslocado de uma lista no PowerPoint (pt): o espaço do marcador (o `indent` de -27 pt dele). */
export const LIST_HANG_PT = 27;
/**
 * O recuo deslocado que o EDITOR grava por padrão ao ligar o marcador e nos níveis da lista (pt). Na correção final da
 * W18 ficou 0 enquanto o span do marcador (`.nv-bu`, `inline-block`) herdava o `text-indent` negativo do parágrafo (o
 * número saía `LIST_HANG_PT` à esquerda da caixa de texto, no palco, no F5 e no site). W18, fechamento: o render zera
 * o `text-indent` do marcador e das partes divididas (`render/src/css.ts`, pedido 4 do grupo editor) — o marcador fica
 * na margem e a linha quebrada alinha com o texto, como no PowerPoint. Parágrafo com recuo próprio (importado) fica
 * como está em qualquer caso.
 */
export const DEFAULT_LIST_HANG_PT: number = LIST_HANG_PT;
/** Quanto a margem anda a cada nível da lista (pt — o passo dos níveis do PowerPoint, aproximado). */
export const LIST_LEVEL_PT = 31.5;
/** Último nível da lista (FORMATO: 0..8). */
export const LIST_MAX_LEVEL = 8;

/** A margem esquerda padrão de um nível da lista com o recuo deslocado `hang` (pt). */
export const listMargin = (level: number, hang: number = DEFAULT_LIST_HANG_PT): number => hang + LIST_LEVEL_PT * level;

const hasMarker = (b: unknown): boolean => {
  const x = b as Paragraph['bullet'];
  return !!x && (x.type === 'autoNum' || (x.type === 'char' && !!x.char));
};

/**
 * O parágrafo tem o recuo PADRÃO da lista (o que `'hang'` e os níveis põem) no `level`, com o recuo deslocado `hang`
 * (0 = só a margem do nível, sem `indent`)?
 */
function standardIndent(out: Record<string, unknown>, level: number, hang: number): boolean {
  if (hang > 0) return out['marginLeft'] === listMargin(level, hang) && out['indent'] === -hang;
  return out['indent'] === undefined && ((out['marginLeft'] as number | undefined) ?? 0) === LIST_LEVEL_PT * level;
}

function applyList(out: Record<string, unknown>, op: NonNullable<ParagraphChange['listIndent']>, hang: number): void {
  const marker = hasMarker(out['bullet']);
  const level = (out['level'] as number | undefined) ?? 0;
  const noIndent = out['marginLeft'] === undefined && out['indent'] === undefined;
  // o recuo padrão do nível `n`: com o recuo deslocado `h` (marcador) ou só a margem, de nível em nível
  const standardAt = (n: number, h: number): void => {
    if (h > 0) {
      out['marginLeft'] = listMargin(n, h);
      out['indent'] = -h;
      return;
    }
    delete out['indent'];
    if (n > 0) out['marginLeft'] = LIST_LEVEL_PT * n;
    else delete out['marginLeft'];
  };
  if (op === 'hang') {
    if (marker && noIndent && hang > 0) standardAt(level, hang);
    return;
  }
  if (op === 'clear') {
    if (!marker && hang > 0 && standardIndent(out, level, hang)) standardAt(level, 0);
    return;
  }
  const next = Math.max(0, Math.min(LIST_MAX_LEVEL, level + op));
  if (next === level) return;
  const own = marker ? hang : 0;
  const standard = noIndent || standardIndent(out, level, own);
  if (next === 0) delete out['level'];
  else out['level'] = next;
  // recuo próprio (importado): a margem anda um passo; o recuo da 1ª linha fica
  if (!standard) out['marginLeft'] = Math.max(0, ((out['marginLeft'] as number | undefined) ?? 0) + op * LIST_LEVEL_PT);
  else standardAt(next, own);
}

/** Aplica a mudança às propriedades de um parágrafo (`align: 'l'` = padrão, sai do JSON). */
export function changeParagraph<P extends Omit<Paragraph, 'runs'>>(p: P, change: ParagraphChange): P {
  const out = { ...p } as unknown as Record<string, unknown>;
  for (const k of change.unset ?? []) delete out[k];
  for (const [k, v] of Object.entries(change.set ?? {})) {
    if (v === undefined || (k === 'align' && v === 'l')) delete out[k];
    else out[k] = v;
  }
  if (change.listIndent !== undefined) applyList(out, change.listIndent, change.listHang ?? DEFAULT_LIST_HANG_PT);
  return deepEqual(out, p) ? p : (out as P);
}

/** Mudança de estilo em TODOS os trechos (e estilos de fim) de um corpo. */
export function changeBodyRuns(body: TextBody, change: RunStyleChange): TextBody {
  let changed = false;
  const paragraphs = body.paragraphs.map((p) => {
    const runs = p.runs.map((r) => changeRunStyle(r, change));
    // link é do trecho: o estilo de fim (parágrafo vazio) não ganha link
    const endStyle = p.endStyle && change.kind !== 'link' ? changeRunStyle(p.endStyle, change) : p.endStyle;
    if (runs.every((r, i) => r === p.runs[i]) && endStyle === p.endStyle) return p;
    changed = true;
    return { ...p, runs, ...(endStyle ? { endStyle } : {}) };
  });
  return changed ? { ...body, paragraphs } : body;
}

/** Mudança de parágrafo em todos os parágrafos de um corpo. */
export function changeBodyParagraphs(body: TextBody, change: ParagraphChange): TextBody {
  let changed = false;
  const paragraphs = body.paragraphs.map((p) => {
    const next = changeParagraph(p, change);
    if (next !== p) changed = true;
    return next;
  });
  return changed ? { ...body, paragraphs } : body;
}

/** Estilos de todos os trechos com conteúdo (ou de fim, em parágrafos vazios) de um corpo. */
export function bodyStyles(body: TextBody): RunStyle[] {
  const out: RunStyle[] = [];
  for (const p of body.paragraphs) {
    const withText = p.runs.filter(hasContent);
    if (withText.length) out.push(...withText);
    else if (p.endStyle) out.push(p.endStyle);
    else if (p.runs[0]) out.push(p.runs[0]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alvos de animação por parágrafo/caractere (docs/EDITOR.md §7 regra 6)
// ---------------------------------------------------------------------------

/**
 * Como as posições do texto ANTIGO caem no texto NOVO (o editor monta pelo `Mapping` do
 * ProseMirror — `src/text/remap.ts`). `deleted` = o ponto estava num trecho apagado.
 * Caracteres = deslocamento global do runtime (FORMATO §7: cada fim de parágrafo conta 1).
 */
export interface TextRemap {
  paragraph(old: number, side: 'start' | 'end'): { index: number; deleted: boolean };
  char(old: number, side: 'start' | 'end'): { offset: number; deleted: boolean };
}

export interface RemapResult {
  timeline: Timeline | undefined;
  /** Quantos alvos mudaram / quantos foram AJUSTADOS (parte do texto deles saiu). */
  moved: number;
  adjusted: number;
}

function remapTarget(t: EffectTarget, object: ObjectId, remap: TextRemap): { t: EffectTarget; adjusted: boolean } {
  if (t.object !== object || (!t.paragraphs && !t.chars)) return { t, adjusted: false };
  let out: EffectTarget = t;
  let adjusted = false;
  if (t.paragraphs) {
    const s = remap.paragraph(t.paragraphs[0], 'start');
    const e = remap.paragraph(t.paragraphs[1], 'end');
    const next: [number, number] = [s.index, Math.max(s.index, e.index)];
    adjusted ||= s.deleted || e.deleted;
    if (next[0] !== t.paragraphs[0] || next[1] !== t.paragraphs[1]) out = { ...out, paragraphs: next };
  }
  if (t.chars) {
    const s = remap.char(t.chars[0], 'start');
    const e = remap.char(t.chars[1], 'end');
    const next: [number, number] = [s.offset, Math.max(s.offset, e.offset)];
    adjusted ||= s.deleted || e.deleted || next[0] === next[1];
    if (next[0] !== t.chars[0] || next[1] !== t.chars[1]) out = { ...out, chars: next };
  }
  return { t: out, adjusted };
}

/**
 * Remapeia os alvos de efeito/comportamento por parágrafo ou caractere de `object` (efeitos da
 * linha principal e das sequências interativas). Puro: devolve a timeline nova (a MESMA referência
 * se nada mudou) e as contagens para o aviso.
 */
export function remapTextTargets(timeline: Timeline | undefined, object: ObjectId, remap: TextRemap): RemapResult {
  if (!timeline) return { timeline, moved: 0, adjusted: 0 };
  let moved = 0;
  let adjusted = 0;
  const effect = (e: Effect): Effect => {
    const top = remapTarget(e.target, object, remap);
    let behaviors = e.behaviors;
    behaviors.forEach((b, i) => {
      if (!b.target) return;
      const r = remapTarget(b.target, object, remap);
      if (r.adjusted) adjusted++;
      if (r.t !== b.target) {
        moved++;
        if (behaviors === e.behaviors) behaviors = [...e.behaviors];
        behaviors[i] = { ...b, target: r.t };
      }
    });
    if (top.adjusted) adjusted++;
    if (top.t === e.target && behaviors === e.behaviors) return e;
    if (top.t !== e.target) moved++;
    return { ...e, target: top.t, behaviors };
  };
  const groups = (list: Timeline['main']): Timeline['main'] => {
    let out = list;
    list.forEach((g, gi) => {
      const effects = g.effects.map(effect);
      if (effects.every((e, i) => e === g.effects[i])) return;
      if (out === list) out = [...list];
      out[gi] = { ...g, effects };
    });
    return out;
  };
  const main = groups(timeline.main);
  let interactive = timeline.interactive;
  timeline.interactive?.forEach((q, qi) => {
    const next = groups(q.groups);
    if (next === q.groups) return;
    if (interactive === timeline.interactive) interactive = [...(timeline.interactive ?? [])];
    (interactive as NonNullable<Timeline['interactive']>)[qi] = { ...q, groups: next };
  });
  if (main === timeline.main && interactive === timeline.interactive) return { timeline, moved, adjusted };
  return { timeline: { ...timeline, main, ...(interactive ? { interactive } : {}) }, moved, adjusted };
}

// ---------------------------------------------------------------------------
// Comandos
// ---------------------------------------------------------------------------

type DraftDoc = Draft<EditorDoc>;

/** Patch de texto de uma forma: corpo novo + imagem pronta (`raster`) marcada `stale` (FORMATO §6). */
function textPatch(o: ReadonlyObject, text: TextBody, h?: number): ObjectPatch<'shape'> {
  if (o.kind !== 'shape') throw new CommandError('Só formas e caixas de texto têm texto editável.');
  return {
    text,
    ...(o.raster && !o.raster.stale ? { raster: { ...o.raster, stale: true } } : {}),
    ...(h !== undefined && Math.max(0, h) !== o.h ? { h: Math.max(0, h) } : {}),
  };
}

function slideDraft(draft: DraftDoc, id: SlideId): Draft<Slide> {
  requireLoaded(draft, id);
  return draft.slides[id] as Draft<Slide>;
}

export interface SetTextBodyArgs {
  slide: SlideId;
  id: ObjectId;
  text: TextBody;
  /**
   * Altura nova da forma (pt), MEDIDA pela interface antes do despacho quando o corpo tem
   * `autofit: 'shape'` (a caixa cresce com o texto — `src/doc` é puro e não mede texto;
   * docs/EDITOR.md §7 regra 5). Ausente = altura mantida.
   */
  h?: number;
  /** Rótulo da entrada da história (padrão "Editar texto"; ex. "Negrito" na seleção de texto). */
  label?: string;
  /**
   * Como o texto antigo cai no novo: remapeia NO MESMO comando os alvos de animação por
   * parágrafo/caractere deste objeto (docs/EDITOR.md §7 regra 6) e avisa quando parte deles saiu.
   */
  remap?: TextRemap;
  /** Substituições de fonte que o projeto ainda não tem (família nova no texto) — ver `formatRuns`. */
  fonts?: Readonly<Record<string, FontSubstitution>>;
}

/**
 * Troca o corpo de texto de uma forma (e, com `h`, a altura). Se a forma tinha imagem pronta
 * (`raster`), ela é marcada `stale` (o renderer volta ao vetor até a imagem ser refeita). Com
 * `remap`, os alvos de efeito por parágrafo/caractere acompanham o texto.
 */
export const setTextBody = defineCommand<SetTextBodyArgs>({
  id: 'text.set',
  label: (a) => a.label ?? 'Editar texto',
  apply(draft, args, ctx) {
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'shape') throw new CommandError('Só formas e caixas de texto têm texto editável.');
    patchObject(draft, args.slide, args.id, textPatch(o, args.text, args.h), 'shape');
    addFonts(draft, args.fonts);
    if (!args.remap) return;
    const before = baseDoc(draft).slides[args.slide]?.timeline;
    const r = remapTextTargets(before, args.id, args.remap);
    if (r.timeline !== before && r.timeline) slideDraft(draft, args.slide).timeline = r.timeline;
    if (r.adjusted) {
      ctx.warn(
        r.adjusted === 1
          ? 'Uma animação de parte do texto foi ajustada ao texto que sobrou (Ctrl+Z desfaz).'
          : `${r.adjusted} animações de parte do texto foram ajustadas ao texto que sobrou (Ctrl+Z desfaz).`,
      );
    }
  },
});

/**
 * Uma forma com texto num slide (a forma inteira recebe a formatação) — ou um Rótulo de Variável /
 * Campo de Texto (`control`), cujo texto é UM estilo só (`control.style`, sem parágrafos).
 */
export interface TextTarget {
  slide: SlideId;
  id: ObjectId;
}

/**
 * Estilo do texto de um controle (`control.style`) — ou, sem ele (opcional no formato), o que o
 * `@vnbobo/render` desenha: Arial preto com 55 % da altura da caixa (mín. 8 pt).
 */
export function controlRunStyle(o: Extract<ReadonlyObject, { kind: 'control' }>): RunStyle {
  return (
    (o.control.style as RunStyle | undefined) ?? {
      font: 'Arial',
      size: Math.round(Math.max(8, o.h * 0.55) * 10) / 10,
      color: '#000000',
    }
  );
}

export interface FormatRunsArgs {
  targets: readonly TextTarget[];
  change: RunStyleChange;
  /** Rótulo da história ("Negrito", "Fonte"…). */
  label?: string;
  /**
   * Substituições de fonte que o projeto ainda não tem (Fonte › família nova): entram em
   * `project.fonts.substitutions` no MESMO comando (sem elas o jogo cairia na genérica).
   */
  fonts?: Readonly<Record<string, FontSubstitution>>;
}

function addFonts(draft: DraftDoc, fonts: FormatRunsArgs['fonts']): void {
  if (!fonts) return;
  const subs = draft.project.fonts.substitutions;
  for (const [family, sub] of Object.entries(fonts)) if (!subs[family]) subs[family] = sub;
}

/**
 * Formatação de TRECHO aplicada à forma inteira (Fonte, Tamanho, Cor, N/I/S… com a forma
 * selecionada, sem edição no lugar): todos os trechos e estilos de fim. Formas sem texto ficam
 * como estão; nada mudou = nenhuma entrada na história. Num Rótulo de Variável ou Campo de Texto, o
 * `control.style` (E14: o placar preto no slide escuro não tinha como mudar de cor pela faixa).
 */
export const formatRuns = defineCommand<FormatRunsArgs>({
  id: 'text.formatRuns',
  label: (a) => a.label ?? 'Formatar texto',
  apply(draft, args) {
    let changed = false;
    for (const t of args.targets) {
      const o = requireObject(draft, t.slide, t.id);
      if (o.kind === 'control') {
        // o controle não é trecho: link não vale nele
        if (args.change.kind === 'link') continue;
        const base = controlRunStyle(o);
        const next = changeRunStyle(base, args.change);
        if (next === base && o.control.style) continue;
        patchObject(draft, t.slide, t.id, { control: { ...o.control, style: next } as ControlSpec }, 'control');
        changed = true;
        continue;
      }
      if (o.kind !== 'shape' || !o.text) continue;
      const next = changeBodyRuns(o.text as TextBody, args.change);
      if (next === o.text) continue;
      patchObject(draft, t.slide, t.id, textPatch(o, next), 'shape');
      changed = true;
    }
    if (changed) addFonts(draft, args.fonts);
  },
});

export interface FormatParagraphsArgs {
  targets: readonly TextTarget[];
  change: ParagraphChange;
  label?: string;
}

/** Formatação de PARÁGRAFO (alinhar, espaçamento, marcadores) aplicada à forma inteira. */
export const formatParagraphs = defineCommand<FormatParagraphsArgs>({
  id: 'text.formatParagraphs',
  label: (a) => a.label ?? 'Formatar parágrafo',
  apply(draft, args) {
    for (const t of args.targets) {
      const o = requireObject(draft, t.slide, t.id);
      if (o.kind !== 'shape' || !o.text) continue;
      const next = changeBodyParagraphs(o.text as TextBody, args.change);
      if (next !== o.text) patchObject(draft, t.slide, t.id, textPatch(o, next), 'shape');
    }
  },
});

export interface SetTextAutofitArgs {
  slide: SlideId;
  id: ObjectId;
  autofit: TextBody['autofit'];
  /** `normal`: escala MEDIDA pela interface (1 = sem redução; ausente = mantém a gravada). */
  fontScale?: number;
  lineSpaceReduction?: number;
  /** `shape`: altura MEDIDA pela interface. */
  h?: number;
}

const AUTOFIT_LABEL: Record<TextBody['autofit'], string> = {
  none: 'Não Ajustar Automaticamente',
  shape: 'Redimensionar Forma para Ajustar o Texto',
  normal: 'Reduzir o Texto quando Houver Excesso',
};

/**
 * Ajuste automático do texto (Formatar › Caixa de Texto): `normal` = "Reduzir o texto quando
 * houver excesso" com `fontScale`/`lineSpaceReduction` MEDIDOS (o render usa o gravado); `shape` =
 * "Redimensionar forma para ajustar o texto" com a altura medida; `none`. Fora de `normal` a
 * escala sai do JSON.
 */
export const setTextAutofit = defineCommand<SetTextAutofitArgs>({
  id: 'text.autofit',
  label: (a) => AUTOFIT_LABEL[a.autofit],
  apply(draft, args) {
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'shape' || !o.text) throw new CommandError('A forma não tem texto.');
    const body: TextBody = { ...(o.text as TextBody), autofit: args.autofit };
    if (args.autofit === 'normal') {
      if (args.fontScale !== undefined) {
        if (args.fontScale >= 1) delete body.fontScale;
        else body.fontScale = args.fontScale;
      }
      if (args.lineSpaceReduction !== undefined) {
        if (args.lineSpaceReduction <= 0) delete body.lineSpaceReduction;
        else body.lineSpaceReduction = args.lineSpaceReduction;
      }
    } else {
      delete body.fontScale;
      delete body.lineSpaceReduction;
    }
    if (deepEqual(body, o.text) && (args.h === undefined || args.h === o.h)) return;
    patchObject(draft, args.slide, args.id, textPatch(o, body, args.autofit === 'shape' ? args.h : undefined), 'shape');
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts): a forma de texto DENTRO do grupo
// girado e espelhado ("Olá, mundo.", Comic Sans 20, branca) e a forma SEM texto do grupo aninhado
// ---------------------------------------------------------------------------

const SAMPLE_STYLE = { font: 'Comic Sans MS', size: 20, color: '#FFFFFF' } as const;

const sampleBody = (paragraphs: Paragraph[], extra: Partial<TextBody> = {}): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs,
  ...extra,
});

/** Remapeamento que empurra tudo um parágrafo/caractere para frente (um parágrafo novo no início). */
const SHIFT_ONE: TextRemap = {
  paragraph: (i) => ({ index: i + 1, deleted: false }),
  char: (c) => ({ offset: c + 1, deleted: false }),
};

export const CONTRACT_SAMPLES: ContractSamples = {
  'text.set': (f) => [
    // texto novo com dois estilos, quebra, parágrafo vazio com `endStyle` e link de trecho
    {
      slide: f.slide,
      id: f.shape,
      text: sampleBody([
        {
          runs: [
            { ...SAMPLE_STYLE, bold: true, text: 'Ana: ' },
            { ...SAMPLE_STYLE, text: 'oi!\nTudo bem?' },
          ],
        },
        { runs: [], endStyle: SAMPLE_STYLE },
        {
          align: 'ctr',
          runs: [{ ...SAMPLE_STYLE, underline: 'sng', text: 'avançar', link: { click: [{ do: 'next' }] } }],
        },
      ]),
      remap: SHIFT_ONE,
    },
    // "Redimensionar forma": altura medida no mesmo comando
    {
      slide: f.slide,
      id: f.shape,
      text: sampleBody([{ runs: [{ ...SAMPLE_STYLE, text: 'Olá, mundo. Mais texto.' }] }], { autofit: 'shape' }),
      h: 64,
    },
    // forma SEM texto ganha texto (fonte nova com a substituta livre no mesmo comando)
    {
      slide: f.slide,
      id: f.nestedChild,
      text: sampleBody([{ align: 'ctr', runs: [{ font: 'Calibri', size: 18, color: '#FFFFFF', text: 'Novo' }] }]),
      fonts: { Calibri: { family: 'Carlito', metricCompatible: true } },
    },
  ],
  'text.formatRuns': (f) => [
    { targets: [{ slide: f.slide, id: f.shape }], change: { kind: 'patch', set: { bold: true } }, label: 'Negrito' },
    { targets: [{ slide: f.slide, id: f.shape }], change: { kind: 'grow' } },
    {
      targets: [{ slide: f.slide, id: f.shape }],
      change: { kind: 'patch', set: { font: 'Arial' } },
      fonts: { Arial: { family: 'Arimo', metricCompatible: true } },
    },
  ],
  'text.formatParagraphs': (f) => [
    { targets: [{ slide: f.slide, id: f.shape }], change: { set: { align: 'ctr', lineSpacing: { pct: 1.5 } } } },
    { targets: [{ slide: f.slide, id: f.shape }], change: { set: { bullet: { type: 'char', char: '•' } } } },
  ],
  'text.autofit': (f) => [
    { slide: f.slide, id: f.shape, autofit: 'normal', fontScale: 0.85, lineSpaceReduction: 0.1 },
    { slide: f.slide, id: f.shape, autofit: 'shape', h: 52 },
  ],
};
