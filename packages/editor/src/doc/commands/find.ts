/**
 * Comandos de LOCALIZAR/SUBSTITUIR (dono: E04 — Página Inicial › Edição › Substituir, Substituir
 * Fontes; docs/EDITOR.md §3.3). Também o comparador de texto PURO usado pelo índice de texto do
 * Localizar/`SlidePicker` (`thumbnails/text-index.ts`): a mesma regra acha e substitui.
 *
 * - Comparação (como o PowerPoint): sem "Diferenciar maiúsculas de minúsculas" ignora só a CAIXA e
 *   respeita o ACENTO ("esta" não acha "está", "e" não acha "é" — em português são palavras
 *   diferentes, e o Substituir Tudo as trocaria em silêncio); com ela, exata. "Ignorar acentos" é
 *   uma opção à parte (desligada por padrão; o `SlidePicker` liga: procurar slide não troca nada).
 *   "Localizar apenas palavras inteiras": letra/dígito não pode encostar.
 * - Substituir troca o texto DENTRO dos trechos (`Run`), preservando estilo e link: a
 *   substituição herda o estilo do trecho onde a ocorrência COMEÇA; trechos que ficam vazios
 *   saem (o parágrafo vazio guarda o estilo em `endStyle`). Campos (`Run.field`) não são
 *   tocados. Objetos com animação por TRECHO DE CARACTERES (`target.chars`) ficam de fora com
 *   aviso — as posições mudariam. Rótulo de variável: só o texto LITERAL do modelo (as expressões
 *   `{money}` e as chaves `{{`/`}}` não são achadas nem trocadas; chave no texto novo vira literal).
 * - Autoajuste (EDITOR §7 regras 5/5b): a INTERFACE mede os corpos `shape`/`normal` que mudam
 *   (`autofitTargets`) e manda a altura/escala em `fits` — o MESMO comando grava texto e ajuste.
 * - Substituir em todos os slides = UM comando (uma entrada na história).
 */
import type { Draft } from 'immer';
import type {
  EffectGroup,
  ControlSpec,
  FontSubstitution,
  ObjectId,
  Paragraph,
  Run,
  RunStyle,
  SceneObject,
  ShapeObject,
  Slide,
  SlideId,
  TextBody,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { isFullyLoaded, orderedSlideIds, type EditorDoc } from '../model.ts';
import { childrenOf, patchObject, type ReadonlyObject } from '../slide-view.ts';

// ---------------------------------------------------------------------------
// Comparador de texto (puro)
// ---------------------------------------------------------------------------

export interface MatchOptions {
  /** "Diferenciar maiúsculas de minúsculas": comparação EXATA. Padrão: não. */
  matchCase?: boolean;
  /** "Localizar apenas palavras inteiras". */
  wholeWord?: boolean;
  /**
   * "Ignorar acentos" ("acao" acha "Ação"; sem efeito com `matchCase`). Padrão: NÃO — como o
   * PowerPoint, que sem "Diferenciar maiúsculas" ignora só a caixa.
   */
  ignoreAccents?: boolean;
}

/** Como o texto é comparado: exato, só sem CAIXA (padrão) ou sem caixa e sem ACENTO. */
export type FoldMode = 'exact' | 'case' | 'accents';

export function foldModeOf(opts: MatchOptions): FoldMode {
  return opts.matchCase ? 'exact' : opts.ignoreAccents ? 'accents' : 'case';
}

const MARKS = /\p{M}+/gu;
const MARK = /\p{M}/u;
const NON_ASCII = /[^\x00-\x7f]/;

/** Texto dobrado: sem diacríticos e em minúsculas ("Ação" → "acao") — "Ignorar acentos". */
export function fold(s: string): string {
  // ASCII puro: a NFD não muda nada e não há marcas — só a caixa (o MESMO resultado, sem a NFD e
  // a expressão Unicode; a maior parte dos nomes e muitos textos do índice frio caem aqui)
  if (!NON_ASCII.test(s)) return s.toLowerCase();
  return s.normalize('NFD').replace(MARKS, '').toLowerCase();
}

/**
 * Texto dobrado só na CAIXA, com os acentos: a forma canônica DECOMPOSTA (NFD) em minúsculas
 * ("Está" → "esta" + U+0301) — o padrão do Localizar/Substituir. A NFD faz o "é" composto e o
 * "e" + acento combinante baterem; `findInText` recusa a ocorrência que para antes de uma marca
 * combinante ("esta" dentro de "está").
 */
export function foldCase(s: string): string {
  if (!NON_ASCII.test(s)) return s.toLowerCase();
  return s.normalize('NFD').toLowerCase();
}

/** O texto como o modo compara. */
export function foldBy(mode: FoldMode, s: string): string {
  return mode === 'exact' ? s : mode === 'case' ? foldCase(s) : fold(s);
}

/** Há uma marca combinante (acento, til, cedilha decomposta…) na posição `i`? */
export function isMarkAt(s: string, i: number): boolean {
  if (i < 0 || i >= s.length) return false;
  const cp = s.codePointAt(i) as number;
  // nenhuma marca antes de U+0300: o texto ASCII não paga a expressão Unicode
  return cp >= 0x300 && MARK.test(String.fromCodePoint(cp));
}

const charFolds = { case: new Map<string, string>(), accents: new Map<string, string>() };
function foldChar(ch: string, mode: 'case' | 'accents'): string {
  const cache = charFolds[mode];
  let f = cache.get(ch);
  if (f === undefined) {
    f = mode === 'case' ? foldCase(ch) : fold(ch);
    if (cache.size < 4096) cache.set(ch, f);
  }
  return f;
}

/**
 * Dobra `s` (padrão: sem acento e sem caixa; `'case'`: só a caixa) e devolve, para cada posição do
 * texto dobrado, a posição no original (`map`, com `map[dobrado.length] = s.length`): uma
 * ocorrência achada no dobrado volta EXATA ao original.
 */
export function foldWithMap(s: string, mode: 'case' | 'accents' = 'accents'): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  for (let i = 0; i < s.length;) {
    const ch = String.fromCodePoint(s.codePointAt(i) as number);
    const f = foldChar(ch, mode);
    for (let k = 0; k < f.length; k++) map.push(i);
    folded += f;
    i += ch.length;
  }
  map.push(s.length);
  return { folded, map };
}

const WORD = /[\p{L}\p{N}_]/u;

function isWordAt(s: string, i: number): boolean {
  if (i < 0 || i >= s.length) return false;
  const cp = s.codePointAt(i);
  return cp !== undefined && WORD.test(String.fromCodePoint(cp));
}

/** O caractere ANTES de `i` é de palavra? (pares substitutos incluídos) */
function isWordBefore(s: string, i: number): boolean {
  if (i <= 0) return false;
  const lo = s.charCodeAt(i - 1);
  return isWordAt(s, lo >= 0xdc00 && lo <= 0xdfff && i >= 2 ? i - 2 : i - 1);
}

export interface TextMatch {
  /** [início, fim) no texto ORIGINAL. */
  start: number;
  end: number;
}

/** Ocorrências de `query` em `text` (sem sobreposição), nas posições do texto original. */
export function findInText(text: string, query: string, opts: MatchOptions = {}): TextMatch[] {
  if (!query || !text) return [];
  const out: TextMatch[] = [];
  const accept = (start: number, end: number): boolean =>
    !opts.wholeWord || (!isWordBefore(text, start) && !isWordAt(text, end));
  const mode = foldModeOf(opts);
  if (mode === 'exact') {
    for (let i = text.indexOf(query); i >= 0;) {
      const end = i + query.length;
      // "esta" não é ocorrência em "está" escrito com o acento combinante (a + U+0301)
      if (!isMarkAt(text, end) && accept(i, end)) {
        out.push({ start: i, end });
        i = text.indexOf(query, end);
      } else i = text.indexOf(query, i + 1);
    }
    return out;
  }
  const q = foldBy(mode, query);
  if (!q || !foldBy(mode, text).includes(q)) return out;
  const { folded, map } = foldWithMap(text, mode);
  for (let i = folded.indexOf(q); i >= 0;) {
    const start = map[i] as number;
    const end = map[i + q.length] as number;
    // só caixa: a ocorrência não pode parar antes de uma marca (depois da NFD, "está" = "esta" +
    // U+0301: "esta" acharia o começo dele); sem acento, as marcas já saíram
    if (end > start && (mode === 'accents' || !isMarkAt(folded, i + q.length)) && accept(start, end)) {
      out.push({ start, end });
      i = folded.indexOf(q, i + q.length);
    } else i = folded.indexOf(q, i + 1);
  }
  return out;
}

/**
 * Quantas ocorrências de `q` (JÁ dobrado pelo modo) há em `hay` (dobrado pelo mesmo modo), sem
 * sobreposição — a contagem rápida do palheiro do índice com a MESMA regra do `findInText` (sem
 * palavras inteiras): fora do modo sem acento, a ocorrência não pode parar antes de uma marca.
 * Para ao chegar em `limit`.
 */
export function countFolded(hay: string, q: string, mode: FoldMode, limit = Infinity): number {
  if (!q) return 0;
  let n = 0;
  for (let i = hay.indexOf(q); i >= 0;) {
    if (mode !== 'accents' && isMarkAt(hay, i + q.length)) {
      i = hay.indexOf(q, i + 1);
      continue;
    }
    if (++n >= limit) return n;
    i = hay.indexOf(q, i + q.length);
  }
  return n;
}

// ---------------------------------------------------------------------------
// Rótulo de variável: só o texto LITERAL do modelo
// ---------------------------------------------------------------------------

/**
 * O modelo de um rótulo de variável (`"{money} C"`, `parseTemplate` do formato) com as
 * EXPRESSÕES `{…}` e as chaves literais `{{`/`}}` trocadas por U+0000 — o MESMO comprimento, então
 * as posições valem no original. Localizar e Substituir procuram aqui: trocar "money" não pode
 * quebrar a referência `{money}` (nem a validação nem a integridade pegariam). Modelo inválido
 * (`{` sem `}`): do `{` ao fim fica de fora.
 */
export function labelSearchText(template: string): string {
  if (!template.includes('{') && !template.includes('}')) return template;
  let out = '';
  for (let i = 0; i < template.length;) {
    const c = template[i] as string;
    if ((c === '{' || c === '}') && template[i + 1] === c) {
      out += '\u0000\u0000';
      i += 2;
    } else if (c === '{') {
      const close = template.indexOf('}', i + 1);
      const end = close < 0 ? template.length : close + 1;
      out += '\u0000'.repeat(end - i);
      i = end;
    } else if (c === '}') {
      out += '\u0000';
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Texto novo dentro do modelo de um rótulo: as chaves viram literais (`{` → `{{`). */
export function escapeTemplateText(s: string): string {
  return s.replace(/[{}]/g, (c) => c + c);
}

// ---------------------------------------------------------------------------
// Substituir dentro de um corpo de texto (puro)
// ---------------------------------------------------------------------------

/** Estilo de um trecho (o `Run` sem texto, link e campo). */
export function runStyleOf(r: Run): RunStyle {
  const { text: _t, link: _l, field: _f, ...style } = r as Run;
  return style;
}

export interface BodyReplace {
  body: TextBody;
  /** Ocorrências substituídas. */
  replaced: number;
  /** Ocorrências achadas (inclusive as puladas). */
  found: number;
  /** Ocorrências puladas por encostarem num campo (`Run.field`). */
  skippedFields: number;
}

/**
 * Substitui as ocorrências de `query` num corpo de texto, parágrafo a parágrafo (uma ocorrência
 * nunca atravessa parágrafos). `pick(k)` escolhe quais ocorrências (k = índice na ordem do
 * texto, contando também as puladas — o mesmo índice do Localizar). Devolve o corpo NOVO (as
 * partes que não mudaram são as mesmas referências).
 */
export function replaceInBody(
  body: TextBody,
  query: string,
  replacement: string,
  opts: MatchOptions = {},
  pick: (k: number) => boolean = () => true,
): BodyReplace {
  let k = 0;
  let replaced = 0;
  let skippedFields = 0;
  const paragraphs = body.paragraphs.map((p) => {
    const runs = p.runs;
    const text = runs.map((r) => r.text).join('');
    const matches = findInText(text, query, opts);
    if (!matches.length) return p;
    // limites dos trechos no texto do parágrafo
    const starts: number[] = [];
    let pos = 0;
    for (const r of runs) {
      starts.push(pos);
      pos += r.text.length;
    }
    const runAt = (i: number): number => {
      // o trecho que CONTÉM a posição i (o seguinte, quando i cai exatamente num limite)
      let lo = 0;
      for (let j = 0; j < runs.length; j++) if ((starts[j] as number) <= i && (runs[j] as Run).text.length) lo = j;
      return lo;
    };
    const chosen: TextMatch[] = [];
    for (const m of matches) {
      const index = k++;
      if (!pick(index)) continue;
      const first = runAt(m.start);
      const last = runAt(Math.max(m.start, m.end - 1));
      let touchesField = false;
      for (let j = first; j <= last; j++) if ((runs[j] as Run).field !== undefined) touchesField = true;
      if (touchesField) {
        skippedFields++;
        continue;
      }
      chosen.push(m);
    }
    if (!chosen.length) return p;
    const texts = runs.map((r) => r.text);
    // da direita para a esquerda: as posições à esquerda continuam valendo
    for (let c = chosen.length - 1; c >= 0; c--) {
      const m = chosen[c] as TextMatch;
      const first = runAt(m.start);
      for (let j = runs.length - 1; j >= first; j--) {
        const rs = starts[j] as number;
        const re = rs + (runs[j] as Run).text.length;
        if (re <= m.start || rs >= m.end) continue;
        const a = Math.max(m.start, rs) - rs;
        const b = Math.min(m.end, re) - rs;
        const t = texts[j] as string;
        texts[j] = t.slice(0, a) + (j === first ? replacement : '') + t.slice(b);
      }
      replaced++;
    }
    const newRuns: Run[] = [];
    let lastStyle: RunStyle | null = null;
    runs.forEach((r, j) => {
      const t = texts[j] as string;
      if (t === r.text) newRuns.push(r as Run);
      else if (t.length || r.field !== undefined) newRuns.push({ ...(r as Run), text: t });
      else lastStyle = runStyleOf(r);
    });
    const next: Paragraph = { ...(p as Paragraph), runs: newRuns };
    // parágrafo que ficou vazio: o estilo do último trecho apagado define a altura dele
    if (!newRuns.length && !p.endStyle && lastStyle) next.endStyle = lastStyle;
    return next;
  });
  return {
    body: replaced ? ({ ...(body as TextBody), paragraphs } as TextBody) : (body as TextBody),
    replaced,
    found: k,
    skippedFields,
  };
}

/** Objetos do slide com animação por trecho de CARACTERES (as posições mudariam). */
export function charTargetedObjects(slide: Slide): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const scan = (groups: readonly EffectGroup[] | undefined): void => {
    for (const g of groups ?? []) for (const e of g.effects) if (e.target.chars) out.add(e.target.object);
  };
  scan(slide.timeline?.main);
  for (const seq of slide.timeline?.interactive ?? []) scan(seq.groups);
  return out;
}

// ---------------------------------------------------------------------------
// Substituir (comando)
// ---------------------------------------------------------------------------

/**
 * Ajuste MEDIDO pela interface (docs/EDITOR.md §7 regras 5/5b) para um corpo com autoajuste que a
 * substituição muda — `src/doc` é puro e não mede texto.
 */
export interface ReplaceFit {
  slide: SlideId;
  object: ObjectId;
  /** `autofit: 'shape'` ("Redimensionar forma para ajustar o texto"): altura nova da forma (pt). */
  h?: number;
  /** `autofit: 'normal'` ("Reduzir o texto quando houver excesso"): escala e redução de entrelinha. */
  fontScale?: number;
  lineSpaceReduction?: number;
}

export interface ReplaceTextArgs extends MatchOptions {
  query: string;
  replacement: string;
  /**
   * Só UMA ocorrência (botão "Substituir"): o slide, o objeto e o índice da ocorrência no texto
   * do objeto (a ordem do Localizar). Ausente = todas ("Substituir Tudo").
   */
  only?: { slide: SlideId; object: ObjectId; occurrence: number };
  /** Restringe aos slides (padrão: o projeto inteiro). */
  slides?: readonly SlideId[];
  /** Ajustes medidos dos corpos com autoajuste que mudam (`autofitTargets` + medida da interface). */
  fits?: readonly ReplaceFit[];
  /**
   * SAÍDA, preenchida pelo comando ao aplicar: ocorrências trocadas e slides tocados (a barra de
   * mensagens da interface). Refazer reaplica os patches e não mexe aqui.
   */
  report?: { replaced: number; slides: number };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const fitKey = (slide: SlideId, object: ObjectId): string => `${slide}\u0000${object}`;

/** O corpo com a escala medida (`normal`; 1 / 0 saem do JSON, como o `setTextBody` do E09). */
function withMeasuredScale(body: TextBody, fit: ReplaceFit | undefined): TextBody {
  if (!fit || body.autofit !== 'normal' || fit.fontScale === undefined || !Number.isFinite(fit.fontScale)) return body;
  const out: TextBody = { ...body };
  if (fit.fontScale >= 1) delete out.fontScale;
  else out.fontScale = fit.fontScale;
  if (!fit.lineSpaceReduction) delete out.lineSpaceReduction;
  else out.lineSpaceReduction = fit.lineSpaceReduction;
  return out;
}

/**
 * Visita os objetos com texto que a substituição alcança (formas com texto e rótulos de variável;
 * dentro dos grupos), na ordem do documento. `charTargeted` = animação por trecho de caracteres.
 */
function forEachReplaceTarget(
  doc: EditorDoc,
  args: ReplaceTextArgs,
  visit: (slide: SlideId, o: ReadonlyObject, pick: (k: number) => boolean, charTargeted: boolean) => void,
): void {
  const ids = args.only ? [args.only.slide] : (args.slides ?? orderedSlideIds(doc.project));
  const occurrence = args.only?.occurrence;
  const pick = occurrence === undefined ? () => true : (k: number) => k === occurrence;
  for (const id of ids) {
    const slide = doc.slides[id];
    if (!slide) continue;
    const charTargets = charTargetedObjects(slide);
    const walk = (parent: ObjectId | null): void => {
      for (const o of childrenOf(doc, id, parent)) {
        if (o.kind === 'group') {
          walk(o.id);
          continue;
        }
        if (args.only && o.id !== args.only.object) continue;
        const hasText = (o.kind === 'shape' && !!o.text) || (o.kind === 'control' && o.control.type === 'label');
        if (hasText) visit(id, o, pick, charTargets.has(o.id));
      }
    };
    walk(null);
  }
}

/**
 * Corpos com AUTOAJUSTE (`shape`/`normal`) que `replaceText` com estes argumentos muda, já com o
 * texto NOVO — a interface mede cada um e manda os ajustes em `fits` (docs/EDITOR.md §7 regras 5 e
 * 5b: sem isso a caixa fica menor que o texto, ou o texto transborda). Só lê.
 */
export function autofitTargets(
  doc: EditorDoc,
  args: ReplaceTextArgs,
): { slide: SlideId; object: ShapeObject; body: TextBody }[] {
  const out: { slide: SlideId; object: ShapeObject; body: TextBody }[] = [];
  if (!args.query) return out;
  forEachReplaceTarget(doc, args, (slide, o, pick, charTargeted) => {
    if (charTargeted || o.kind !== 'shape' || !o.text || o.text.autofit === 'none') return;
    const r = replaceInBody(o.text as unknown as TextBody, args.query, args.replacement, args, pick);
    if (r.replaced) out.push({ slide, object: o as unknown as ShapeObject, body: r.body });
  });
  return out;
}

/** Substitui num objeto do slide (forma com texto ou rótulo de variável). Devolve o resultado. */
function replaceInObject(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  o: ReadonlyObject,
  args: ReplaceTextArgs,
  pick: (k: number) => boolean,
  fit: ReplaceFit | undefined,
): { replaced: number; found: number; skippedFields: number } {
  const none = { replaced: 0, found: 0, skippedFields: 0 };
  if (o.kind === 'shape' && o.text) {
    const r = replaceInBody(o.text as unknown as TextBody, args.query, args.replacement, args, pick);
    if (r.replaced) {
      const body = withMeasuredScale(r.body, fit);
      const h =
        body.autofit === 'shape' && fit?.h !== undefined && Number.isFinite(fit.h) && Math.max(0, fit.h) !== o.h
          ? Math.max(0, fit.h)
          : undefined;
      patchObject(
        draft,
        slide,
        o.id,
        {
          text: body,
          ...(o.raster && !o.raster.stale ? { raster: { ...o.raster, stale: true } } : {}),
          ...(h !== undefined ? { h } : {}),
        },
        'shape',
      );
    }
    return r;
  }
  if (o.kind === 'control' && o.control.type === 'label') {
    const label = o.control;
    // só o texto literal do modelo: `{money}` e `{{`/`}}` ficam como estão
    const matches = findInText(labelSearchText(label.text), args.query, args);
    const replacement = escapeTemplateText(args.replacement);
    let k = 0;
    let text = label.text;
    let replaced = 0;
    const chosen = matches.filter(() => pick(k++));
    for (let c = chosen.length - 1; c >= 0; c--) {
      const m = chosen[c] as TextMatch;
      text = text.slice(0, m.start) + replacement + text.slice(m.end);
      replaced++;
    }
    if (replaced)
      patchObject(draft, slide, o.id, { control: { ...(label as ControlSpec), text } as ControlSpec }, 'control');
    return { replaced, found: matches.length, skippedFields: 0 };
  }
  return none;
}

/**
 * Substituir (Ctrl+U no perfil português, Ctrl+H) em todos os slides — ou numa ocorrência só
 * (`only`). Texto das formas e rótulos de variável; nomes de objeto, anotações e nomes de slide
 * o Localizar acha, mas não troca (como o PowerPoint, que substitui o texto dos slides).
 */
export const replaceText = defineCommand<ReplaceTextArgs>({
  id: 'find.replace',
  label: (a) => (a.only ? 'Substituir' : 'Substituir tudo'),
  apply(draft, args, ctx) {
    if (!args.query) throw new CommandError('Digite o texto a localizar.');
    const base = baseDoc(draft);
    if (args.only) requireLoaded(draft, args.only.slide);
    else if (!args.slides && !isFullyLoaded(base)) {
      throw new CommandError('Espere o projeto terminar de carregar para substituir em todos os slides.');
    }
    const mode = foldModeOf(args);
    const fq = foldBy(mode, args.query);
    const fits = new Map((args.fits ?? []).map((f) => [fitKey(f.slide, f.object), f]));
    let replaced = 0;
    let skippedFields = 0;
    let skippedAnim = 0;
    const touched = new Set<SlideId>();
    forEachReplaceTarget(base, args, (slide, o, pick, charTargeted) => {
      if (charTargeted) {
        // conta sem trocar: as posições da animação por caractere mudariam
        skippedAnim += replaceInBodyCount(o, args, pick, mode, fq);
        return;
      }
      const r = replaceInObject(draft, slide, o, args, pick, fits.get(fitKey(slide, o.id)));
      if (r.replaced) touched.add(slide);
      replaced += r.replaced;
      skippedFields += r.skippedFields;
    });
    if (args.report) {
      args.report.replaced = replaced;
      args.report.slides = touched.size;
    }
    const notes: string[] = [];
    if (skippedAnim) {
      notes.push(
        `${plural(skippedAnim, 'ocorrência ficou', 'ocorrências ficaram')} sem trocar: o objeto tem animação por trecho de caracteres (edite o texto à mão).`,
      );
    }
    if (skippedFields) {
      notes.push(
        `${plural(skippedFields, 'ocorrência dentro de um campo ficou', 'ocorrências dentro de campos ficaram')} sem trocar.`,
      );
    }
    // nada trocado: recusa com o motivo (aviso de comando sem efeito não apareceria na barra)
    if (!replaced) throw new CommandError(notes.length ? notes.join(' ') : `Não foi encontrado "${args.query}".`);
    for (const n of notes) ctx.warn(n);
  },
});

/** Quantas ocorrências escolhidas um objeto tem (sem trocar). */
function replaceInBodyCount(
  o: ReadonlyObject,
  args: ReplaceTextArgs,
  pick: (k: number) => boolean,
  mode: FoldMode,
  foldedQuery: string,
): number {
  const body = o.kind === 'shape' ? (o.text as unknown as TextBody | undefined) : undefined;
  const text = body
    ? body.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    : o.kind === 'control' && o.control.type === 'label'
      ? labelSearchText(o.control.text)
      : '';
  if (!text || !foldBy(mode, text).includes(foldedQuery)) return 0;
  let k = 0;
  return findInText(text, args.query, args).filter(() => pick(k++)).length;
}

// ---------------------------------------------------------------------------
// Substituir Fontes
// ---------------------------------------------------------------------------

/** Famílias AUTORADAS em uso nos slides carregados (com a contagem de trechos), por uso. */
export function fontsInUse(doc: EditorDoc): { font: string; runs: number }[] {
  const count = new Map<string, number>();
  const add = (f: string | undefined): void => {
    if (f) count.set(f, (count.get(f) ?? 0) + 1);
  };
  for (const id of orderedSlideIds(doc.project)) {
    if (!doc.slides[id]) continue;
    const visit = (parent: ObjectId | null): void => {
      for (const o of childrenOf(doc, id, parent)) {
        if (o.kind === 'group') visit(o.id);
        else if (o.kind === 'shape' && o.text) {
          for (const p of o.text.paragraphs) {
            for (const r of p.runs) add(r.font);
            add(p.endStyle?.font);
          }
        } else if (o.kind === 'control' && o.control.type === 'label') add(o.control.style?.font);
      }
    };
    visit(null);
  }
  return [...count]
    .map(([font, runs]) => ({ font, runs }))
    .sort((a, b) => b.runs - a.runs || a.font.localeCompare(b.font));
}

export interface ReplaceFontsArgs {
  /** Família autorada a trocar (exata, como em `RunStyle.font`). */
  from: string;
  to: string;
  /**
   * Substituta livre da família nova (`@vnbobo/fonts` — a interface acha; `src/doc` não importa
   * o pacote de fontes). Gravada em `project.fonts.substitutions[to]` se ainda não houver.
   */
  substitution?: FontSubstitution;
}

function swapFontInBody(body: TextBody, from: string, to: string): TextBody | null {
  let changed = false;
  const swap = <T extends { font: string }>(s: T): T => {
    if (s.font !== from) return s;
    changed = true;
    return { ...s, font: to };
  };
  const paragraphs = body.paragraphs.map((p) => {
    let local = false;
    const runs = p.runs.map((r) => {
      const n = swap(r as Run);
      if (n !== r) local = true;
      return n;
    });
    const endStyle = p.endStyle ? swap(p.endStyle as RunStyle) : undefined;
    const bullet =
      p.bullet && 'font' in p.bullet && p.bullet.font === from ? { ...(p.bullet as object), font: to } : p.bullet;
    if (bullet !== p.bullet) changed = local = true;
    if (endStyle !== p.endStyle) local = true;
    if (!local) return p as Paragraph;
    return {
      ...(p as Paragraph),
      runs,
      ...(endStyle ? { endStyle } : {}),
      ...(bullet ? { bullet: bullet as Paragraph['bullet'] } : {}),
    } as Paragraph;
  });
  return changed ? ({ ...(body as TextBody), paragraphs } as TextBody) : null;
}

/**
 * Substituir Fontes (Página Inicial › Substituir ▾): troca a família AUTORADA `from` por `to` em
 * todos os trechos, fins de parágrafo, marcadores e rótulos de variável — um comando só.
 */
export const replaceFonts = defineCommand<ReplaceFontsArgs>({
  id: 'find.replaceFonts',
  label: 'Substituir fontes',
  apply(draft, args) {
    const from = args.from;
    const to = args.to.trim();
    if (!from || !to) throw new CommandError('Escolha a fonte a substituir e a nova.');
    if (from === to) throw new CommandError('A fonte nova é igual à atual.');
    const base = baseDoc(draft);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para substituir fontes.');
    let objects = 0;
    for (const id of orderedSlideIds(base.project)) {
      const visit = (parent: ObjectId | null): void => {
        for (const o of childrenOf(base, id, parent)) {
          if (o.kind === 'group') visit(o.id);
          else if (o.kind === 'shape' && o.text) {
            const body = swapFontInBody(o.text as unknown as TextBody, from, to);
            if (body) {
              patchObject(
                draft,
                id,
                o.id,
                { text: body, ...(o.raster && !o.raster.stale ? { raster: { ...o.raster, stale: true } } : {}) },
                'shape',
              );
              objects++;
            }
          } else if (o.kind === 'control' && o.control.type === 'label' && o.control.style?.font === from) {
            const control = { ...o.control, style: { ...(o.control.style as RunStyle), font: to } };
            patchObject(
              draft,
              id,
              o.id,
              { control: control as Extract<SceneObject, { kind: 'control' }>['control'] },
              'control',
            );
            objects++;
          }
        }
      };
      visit(null);
    }
    if (!objects) throw new CommandError(`A fonte "${from}" não é usada em nenhum texto.`);
    const subs = draft.project.fonts.substitutions;
    if (args.substitution && !subs[to]) subs[to] = args.substitution;
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'find.replace': (f) => [
    // forma de texto DENTRO do grupo girado ("Olá, mundo.") — todas e uma só ocorrência
    { query: 'mundo', replacement: 'jogo' },
    { query: 'olá', replacement: 'Oi', only: { slide: f.slide, object: f.shape, occurrence: 0 } },
    // sem acento ("Ignorar acentos")
    { query: 'ola', replacement: 'Oi', ignoreAccents: true },
    // rótulo de variável ("{money} C"): só o literal
    { query: 'C', replacement: 'moedas', matchCase: true, wholeWord: true },
  ],
  'find.replaceFonts': () => [
    { from: 'Comic Sans MS', to: 'Arial', substitution: { family: 'Arimo', metricCompatible: true } },
  ],
};
