/**
 * Modelo PURO da aba **Efeitos Artísticos** (docs/EFEITOS_ARTISTICOS.md §3): quem recebe o efeito (os ALVOS) e as
 * contas da lista de efeitos de cada um — sem DOM, sem store (os testes rodam em Node).
 *
 * ALVOS (§3.2): (1) objeto imagem (`ImageObject.image`); (2) forma com preenchimento de imagem (`fill.image`); (3) sem
 * nada selecionado, o plano de fundo de imagem do slide (`background.image`). Grupos valem pelas folhas (como o
 * Formatar). Personagem no palco = o objeto imagem/a vaga do layout que o mostra: o comando escreve no objeto VISTO e
 * o `patchObject` segue o alcance "Aplicar a" da F5 (sobrescrita `image` na vaga — a vaga troca SÓ o asset e o efeito
 * acompanha o personagem quando ele troca de expressão, `withImage` do `resolve.ts`).
 *
 * A LISTA de um alvo = as ops `artistic` do `colorOps`, na ordem (até `ARTISTIC_LIMITS.maxPerImage`). O resto das
 * operações (cor transparente, cor, correções) fica na ordem de antes e os artísticos vão POR ÚLTIMO (§1.1).
 */
import {
  ARTISTIC_LIMITS,
  type ColorOp,
  type ImageFill,
  type ImageRef,
  type ObjectId,
  type SlideId,
  type ArtisticEffectId,
} from '@vnbobo/format';
import { artisticEffect, type ArtisticEffectDef, type ParamSpec } from '@vnbobo/assets/effects';
import { formatTargets } from '../doc/commands/format.ts';
import type { EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';

export type ArtisticOp = Extract<ColorOp, { op: 'artistic' }>;

export type ArtTarget =
  | { kind: 'image'; slide: SlideId; id: ObjectId; ref: ImageRef }
  | { kind: 'shapeFill'; slide: SlideId; id: ObjectId; fill: ImageFill; ref: ImageRef }
  | { kind: 'background'; slide: SlideId; fill: ImageFill; ref: ImageRef };

export const isArtisticOp = (o: ColorOp): o is ArtisticOp => o.op === 'artistic';

/** Os alvos da seleção (ou o fundo de imagem do slide, sem seleção). */
export function artisticTargets(
  doc: EditorDoc | null,
  slide: SlideId | null,
  ids: readonly ObjectId[],
  opts: { background?: boolean } = {},
): ArtTarget[] {
  if (!doc || !slide) return [];
  const seen = viewSlide(doc, slide);
  if (!seen) return [];
  if (!ids.length || opts.background) {
    const bg = seen.background;
    return bg.type === 'image' ? [{ kind: 'background', slide, fill: bg, ref: bg.image }] : [];
  }
  const out: ArtTarget[] = [];
  for (const o of formatTargets(doc, slide, ids, ['image', 'shape'])) {
    if (o.kind === 'image') out.push({ kind: 'image', slide, id: o.id, ref: o.image as ImageRef });
    else if (o.kind === 'shape' && o.fill?.type === 'image')
      out.push({ kind: 'shapeFill', slide, id: o.id, fill: o.fill as ImageFill, ref: o.fill.image as ImageRef });
  }
  return out;
}

/** A lista de efeitos artísticos de um `colorOps`. */
export const artisticOf = (ops: readonly ColorOp[] | undefined): ArtisticOp[] => (ops ?? []).filter(isArtisticOp);

/** As operações de cor sem os artísticos (o "original" do Comparar e a base das miniaturas). */
export const withoutArtistic = (ops: readonly ColorOp[] | undefined): ColorOp[] =>
  (ops ?? []).filter((o) => !isArtisticOp(o));

/** `colorOps` com a lista nova de artísticos (no fim, como o PowerPoint aplica). */
export function withArtistic(ops: readonly ColorOp[] | undefined, list: readonly ArtisticOp[]): ColorOp[] {
  return [...withoutArtistic(ops), ...list.slice(0, ARTISTIC_LIMITS.maxPerImage)];
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A lista comum aos alvos, `'mixed'` quando diferem, `[]` sem alvos. */
export function commonList(targets: readonly ArtTarget[]): ArtisticOp[] | 'mixed' {
  const first = artisticOf(targets[0]?.ref.colorOps);
  for (const t of targets.slice(1)) if (!same(artisticOf(t.ref.colorOps), first)) return 'mixed';
  return first;
}

/** Índice da camada ATIVA (a escolhida, presa na lista; senão a última; -1 sem efeito). */
export function activeIndex(list: readonly ArtisticOp[], pref: number | null | undefined): number {
  if (!list.length) return -1;
  if (pref === null || pref === undefined || pref < 0) return list.length - 1;
  return Math.min(pref, list.length - 1);
}

/**
 * Escolha na galeria: TROCA o efeito da camada ativa (como o PowerPoint) — ou EMPILHA (`stack`, até 3; cheio = troca
 * a ativa). `null` = "Nenhum" (tira a camada ativa). O mesmo efeito de novo não muda nada (fica com os ajustes).
 * Trocar de efeito começa com os padrões (parâmetros de outro efeito não valem) e mantém a semente.
 */
export function chooseEffect(
  list: readonly ArtisticOp[],
  effect: ArtisticEffectId | null,
  opts: { layer?: number | null; stack?: boolean } = {},
): ArtisticOp[] {
  const i = activeIndex(list, opts.layer);
  if (effect === null) return i < 0 ? [...list] : list.filter((_, k) => k !== i);
  const make = (prev?: ArtisticOp): ArtisticOp => {
    const op: ArtisticOp = { op: 'artistic', effect };
    if (prev?.seed !== undefined && artisticEffect(effect)?.seeded) op.seed = prev.seed;
    return op;
  };
  if (opts.stack && list.length < ARTISTIC_LIMITS.maxPerImage) return [...list, make()];
  if (i < 0) return [make()];
  const cur = list[i] as ArtisticOp;
  if (cur.effect === effect) return [...list];
  return list.map((o, k) => (k === i ? make(cur) : o));
}

/** Troca uma camada (`i` fora da lista = nada). */
function patchAt(list: readonly ArtisticOp[], i: number, fn: (o: ArtisticOp) => ArtisticOp): ArtisticOp[] {
  if (i < 0 || i >= list.length) return [...list];
  return list.map((o, k) => (k === i ? fn(o) : o));
}

/** "Transparência" do PowerPoint (0..1) → `amount` = 1 − transparência (1 = sem a chave). */
export function setTransparency(list: readonly ArtisticOp[], i: number, transparency: number): ArtisticOp[] {
  const amount = Math.round((1 - Math.max(0, Math.min(1, transparency))) * 1000) / 1000;
  return patchAt(list, i, (o) => {
    const { amount: _old, ...rest } = o;
    return amount >= 1 ? rest : { ...rest, amount };
  });
}

/** Transparência mostrada (0..1) de uma camada. */
export const transparencyOf = (o: ArtisticOp | undefined): number => 1 - (o?.amount ?? 1);

/** Valor PADRÃO de um parâmetro. */
export const paramDefault = (spec: ParamSpec): number | boolean | string => spec.default;

/** Muda um parâmetro (igual ao padrão = sai da lista: JSON menor e o padrão novo vale se a família ajustar). */
export function setParam(
  list: readonly ArtisticOp[],
  i: number,
  spec: ParamSpec,
  value: number | boolean | string,
): ArtisticOp[] {
  return patchAt(list, i, (o) => {
    const params = { ...(o.params ?? {}) };
    if (value === spec.default) delete params[spec.key];
    else params[spec.key] = value;
    const { params: _old, ...rest } = o;
    return Object.keys(params).length ? { ...rest, params } : rest;
  });
}

/** Valor atual de um parâmetro (o gravado, ou o padrão). */
export function paramValue(o: ArtisticOp | undefined, spec: ParamSpec): number | boolean | string {
  const v = o?.params?.[spec.key];
  if (spec.kind === 'number') return typeof v === 'number' ? v : spec.default;
  if (spec.kind === 'boolean') return typeof v === 'boolean' ? v : spec.default;
  return typeof v === 'string' ? v : spec.default;
}

/** Próxima semente (determinística a partir da atual; nunca 0 nem a mesma). */
export function nextSeed(seed: number | undefined): number {
  let t = ((seed ?? 0) + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const v = ((t ^ (t >>> 14)) >>> 0) & 0x7fffffff;
  return v === 0 || v === seed ? 1 + ((seed ?? 0) % 0x7ffffffe) : v;
}

/** "Nova Variação": semente nova na camada (efeito sem semente = igual). */
export function reseed(list: readonly ArtisticOp[], i: number): ArtisticOp[] {
  return patchAt(list, i, (o) => (artisticEffect(o.effect)?.seeded ? { ...o, seed: nextSeed(o.seed) } : o));
}

/** Sobe (`-1`) ou desce (`+1`) uma camada (a ORDEM é a de aplicação: a de baixo roda primeiro). */
export function moveLayer(list: readonly ArtisticOp[], i: number, dir: -1 | 1): ArtisticOp[] {
  const j = i + dir;
  if (i < 0 || j < 0 || i >= list.length || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j] as ArtisticOp, out[i] as ArtisticOp];
  return out;
}

export const removeLayer = (list: readonly ArtisticOp[], i: number): ArtisticOp[] => list.filter((_, k) => k !== i);

/** Definição do efeito de uma camada (ou `undefined`). */
export const defOf = (o: ArtisticOp | undefined): ArtisticEffectDef | undefined =>
  o ? artisticEffect(o.effect) : undefined;

/** Rótulo de uma lista ("Lápis", "Pixel Art + Tela CRT", "Nenhum"). */
export function listLabel(list: readonly ArtisticOp[] | 'mixed'): string {
  if (list === 'mixed') return 'vários';
  if (!list.length) return 'Nenhum';
  return list.map((o) => defOf(o)?.label ?? o.effect).join(' + ');
}

/** Valor de um número na unidade da interface (`side`/`fraction` em %, `deg` em °, `count` inteiro). */
export function displayNumber(spec: Extract<ParamSpec, { kind: 'number' }>, v: number): string {
  if (spec.unit === 'count') return String(Math.round(v));
  if (spec.unit === 'deg') return `${Math.round(v)}°`;
  const pct = v * 100;
  const digits = spec.unit === 'side' && pct < 10 ? 1 : 0;
  return `${pct.toLocaleString('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: 0 })}%`;
}

/** Texto digitado → número na unidade do parâmetro (`null` se não for número). */
export function parseDisplayNumber(spec: Extract<ParamSpec, { kind: 'number' }>, text: string): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(%|°)?\s*$/.exec(text);
  if (!m) return null;
  let v = Number((m[1] as string).replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  if (spec.unit === 'side' || spec.unit === 'fraction') v /= 100;
  if (spec.unit === 'count') v = Math.round(v);
  return Math.max(spec.min, Math.min(spec.max, v));
}
