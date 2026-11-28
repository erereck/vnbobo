/**
 * Comandos de ANIMAÇÃO (dono: E10 — docs/EDITOR.md §10, FORMATO §7) — PURO.
 *
 * Tudo muda `Slide.timeline` (campo do SLIDE, trocado INTEIRO — um patch por slide) a partir do slide
 * ORIGINAL do comando (`timelineSlide(baseDoc(draft))`, congelado — a timeline CRUA na F5). Cada sequência editada passa pelo
 * modelo de `animation/timing.ts`: achatar em itens (efeito + Atraso RELATIVO), mexer (Iniciar, ordem,
 * duração, efeito) e reagrupar com `relayoutGroup` — os `delay` ABSOLUTOS que o formato guarda são
 * recalculados como o PowerPoint calcula (um "Após o Anterior" acompanha a duração de quem vem
 * antes). Efeito que o painel não mexeu sai idêntico (mesmo objeto).
 *
 * Início padrão de uma animação nova: "Com o Anterior" se for a 1ª da sequência, senão "Após o
 * Anterior" — em TODO slide (decisão do E10, docs/EDITOR.md §10 manda isso no slide de fala): no
 * quiosque (`player.kiosk`, o padrão dos jogos) o toque NUNCA dispara grupos "Ao Clicar" — eles só
 * começam pelos passos do "Após" do avanço (FORMATO §5.1, §7.4); nos 3 jogos importados, 2.366 dos
 * 2.367 slides animados só têm o grupo automático. Escolher "Ao Clicar" avisa (`ctx.warn`) quando
 * ele não vai disparar como o PowerPoint faria.
 *
 * **Pincel de Animação** (`paintAnimations`): copia as animações (sequência principal) de um objeto
 * para outros — no mesmo slide ou nos semelhantes de vários slides (`doc/similar.ts`, E06) — numa
 * entrada só; a animação antiga de cada alvo sai, como no PowerPoint.
 */
import type { Draft } from 'immer';
import type {
  Behavior,
  BuildInfo,
  Effect,
  EffectGroup,
  InteractiveSequence,
  Iterate,
  Ms,
  ObjectId,
  Slide,
  SlideId,
  Timeline,
} from '@vnbobo/format';
import { effectNaturalDuration } from '@vnbobo/runtime/core';
import {
  createEffect,
  galleryItem,
  LINE_PATHS,
  matchPreset,
  reversePath,
  sameValue,
  type GalleryItem,
} from '../../animation/presets.ts';
import {
  flattenSequence,
  fromItems,
  MAIN_SEQ,
  sequenceGroups,
  spanFor,
  toItems,
  type EffectRef,
  type SeqItem,
} from '../../animation/timing.ts';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import type { EditorDoc } from '../model.ts';
import { patchObject, readObject, timelineSlide, viewSlide } from '../slide-view.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------

/**
 * O slide ORIGINAL do comando (congelado), conferindo que está carregado: os objetos VISTOS (herdados
 * inclusive) com a timeline CRUA (F5 — `timelineSlide`: ler a resolvida assaria no cru a máquina de
 * escrever e as entradas que o layout sintetiza, e o resolvedor as acrescentaria de novo).
 */
function originalSlide(draft: DraftDoc, id: SlideId): Slide {
  requireLoaded(draft, id);
  const s = timelineSlide(baseDoc(draft), id);
  if (!s) throw new CommandError(`O slide ${id} não existe.`);
  return s;
}

/** Linha do tempo com os grupos de uma sequência trocados (sequência interativa vazia sai). */
function withGroups(tl: Timeline | undefined, seq: number, groups: EffectGroup[]): Timeline {
  const base: Timeline = tl ?? { main: [] };
  if (seq === MAIN_SEQ) return { ...base, main: groups };
  const interactive: InteractiveSequence[] = (base.interactive ?? []).flatMap((q, k) =>
    k !== seq ? [q] : groups.length ? [{ ...q, groups }] : [],
  );
  const next: Timeline = { ...base };
  if (interactive.length) next.interactive = interactive;
  else delete next.interactive;
  return next;
}

/** Grava a linha do tempo (sem efeitos = sem `timeline`). Igual à de antes = nada (sem patch). */
function writeTimeline(draft: DraftDoc, id: SlideId, before: Timeline | undefined, next: Timeline): boolean {
  const empty = !next.main.some((g) => g.effects.length) && !next.interactive?.length;
  const s = draft.slides[id] as Draft<Slide>;
  if (empty) {
    if (s.timeline === undefined) return false;
    delete s.timeline;
    return true;
  }
  if (before && sameValue(before, next)) return false;
  s.timeline = next as Draft<Timeline>;
  return true;
}

/** Edita UMA sequência pelos itens (Atraso relativo preservado) e devolve a linha do tempo nova. */
function editSequence(
  slide: Slide,
  tl: Timeline | undefined,
  seq: number,
  fn: (items: SeqItem[]) => SeqItem[],
): Timeline {
  const groups = sequenceGroups(tl, seq) ?? (seq === MAIN_SEQ ? [] : null);
  if (!groups) throw new CommandError('Essa sequência de animação não existe mais.');
  const span = spanFor(slide);
  const interactive = seq !== MAIN_SEQ;
  return withGroups(tl, seq, fromItems(fn(toItems(groups, span, interactive)), span, interactive));
}

/** Refs agrupadas por sequência (índices ordenados, sem repetição; confere que existem). */
function refsBySeq(tl: Timeline | undefined, refs: readonly EffectRef[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const r of refs) {
    const n = flattenSequence(tl, r.seq).length;
    if (r.index < 0 || r.index >= n) throw new CommandError('A animação selecionada não existe mais.');
    const list = out.get(r.seq) ?? [];
    if (!list.includes(r.index)) list.push(r.index);
    out.set(r.seq, list);
  }
  for (const list of out.values()) list.sort((a, b) => a - b);
  return out;
}

/**
 * Edita as sequências das refs (cada uma uma vez), as interativas de TRÁS PARA FRENTE: uma sequência
 * interativa que fica vazia sai da lista (`withGroups`) e os índices das SEGUINTES andariam — a ref
 * seguinte apontaria para a sequência errada (recusa ou, pior, o efeito errado). A principal (−1) por
 * último não mexe nos índices das interativas.
 */
function editRefs(
  slide: Slide,
  refs: readonly EffectRef[],
  fn: (items: SeqItem[], indices: ReadonlySet<number>, seq: number) => SeqItem[],
): Timeline {
  let tl = slide.timeline;
  const bySeq = [...refsBySeq(tl, refs)].sort(([a], [b]) => b - a);
  for (const [seq, indices] of bySeq) {
    const set = new Set(indices);
    tl = editSequence(slide, tl, seq, (items) => fn(items, set, seq));
  }
  return tl ?? { main: [] };
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** Escala os tempos dos comportamentos (efeito Personalizada): o `set` de 1 ms fica com 1 ms (e o do fim, no fim). */
function scaleBehaviors(behaviors: readonly Behavior[], from: Ms, to: Ms): Behavior[] {
  const k = to / from;
  return behaviors.map((b) => {
    if (b.type === 'set' && b.dur === 1) {
      const atEnd = b.delay + 1 >= from;
      return { ...b, delay: atEnd ? Math.max(0, round(to - 1)) : round(b.delay * k) };
    }
    return { ...b, delay: round(b.delay * k), ...(typeof b.dur === 'number' ? { dur: round(b.dur * k) } : {}) };
  });
}

/** O efeito com outra duração: pelo modelo do preset (como o PowerPoint) ou escalando (Personalizada). */
export function withDuration(e: Effect, ms: Ms): Effect {
  const m = matchPreset(e);
  if (m) {
    if (m.preset.fixedDur) return e;
    return { ...e, behaviors: m.preset.build({ ...m.params, dur: ms }) };
  }
  const d = effectNaturalDuration(e.behaviors);
  if (d <= 1 || ms <= 0) return e;
  return { ...e, behaviors: scaleBehaviors(e.behaviors, d, ms) };
}

/** Efeito novo do item da galeria, mantendo o tempo/ordem e as opções de efeito de `old`. */
function replacedEffect(old: Effect, g: GalleryItem): Effect {
  const fresh = createEffect(old.target, g);
  const next: Effect = { ...fresh, start: old.start, delay: old.delay };
  for (const k of ['repeat', 'autoReverse', 'speed', 'fill', 'tmFilter'] as const) {
    if (old[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = old[k];
  }
  const iterate = g.iterate ?? old.iterate;
  if (iterate) next.iterate = iterate;
  return next;
}

/** Aviso do "Ao Clicar" (no jogo o toque não dispara grupos `click` — FORMATO §5.1/§7.4). */
function clickWarning(slide: Slide): string | null {
  if (slide.advance.tapAnywhere)
    return 'Num slide de fala o toque não dispara "Ao Clicar": a animação só começa no passo do "Após" (Transições › Avançar Slide).';
  if (slide.advance.afterMs === undefined)
    return 'No jogo o toque não dispara "Ao Clicar": sem "Após" (Transições › Avançar Slide) esta animação nunca começa.';
  return null;
}

// ---------------------------------------------------------------------------
// Adicionar / trocar
// ---------------------------------------------------------------------------

export interface AddAnimationArgs {
  slide: SlideId;
  /** Objetos que recebem a animação (na ordem). */
  objects: readonly ObjectId[];
  /** Item da galeria (`GALLERY`). */
  item: string;
  /**
   * `replace` (padrão — a galeria Animação): troca as animações em `refs` ou, sem `refs`, a 1ª
   * animação de cada objeto (objeto sem animação ganha uma); `add` (Adicionar Animação): acrescenta
   * no fim.
   */
  mode?: 'add' | 'replace';
  /** Animações a trocar (seleção do Painel de Animação). */
  refs?: readonly EffectRef[];
}

export const addAnimation = defineCommand<AddAnimationArgs>({
  id: 'animation.add',
  label: (a) => (a.mode === 'add' ? 'Adicionar Animação' : 'Animação'),
  apply(draft, args, ctx) {
    const slide = originalSlide(draft, args.slide);
    const g = galleryItem(args.item);
    if (!g) throw new CommandError(`Animação desconhecida: ${args.item}.`);
    const base = baseDoc(draft);
    const objects = args.objects.filter((id, i) => args.objects.indexOf(id) === i);
    for (const id of objects) {
      if (!readObject(base, args.slide, id)) throw new CommandError(`O objeto ${id} não está neste slide.`);
    }
    const fits = (id: ObjectId): boolean => !g.preset.media || readObject(base, args.slide, id)?.kind === 'media';
    let tl = slide.timeline;
    if (args.refs?.length && args.mode !== 'add') {
      tl = editRefs(slide, args.refs, (items, indices) =>
        items.map((it, i) => {
          if (!indices.has(i) || !fits(it.effect.target.object)) return it;
          return { ...it, effect: replacedEffect(it.effect, g) };
        }),
      );
    } else {
      const targets = objects.filter(fits);
      if (!targets.length) {
        throw new CommandError(
          g.preset.media ? `"${g.label}" só vale para áudio e vídeo.` : 'Selecione um objeto para animar.',
        );
      }
      tl = editSequence(slide, tl, MAIN_SEQ, (items) => {
        const out = [...items];
        let appended = 0;
        for (const id of targets) {
          const at = args.mode === 'add' ? -1 : out.findIndex((it) => it.effect.target.object === id);
          if (at >= 0) {
            const old = out[at] as SeqItem;
            out[at] = { ...old, effect: replacedEffect(old.effect, g) };
            continue;
          }
          const start: Effect['start'] = appended > 0 ? 'with' : out.length ? 'after' : 'with';
          out.push({ effect: { ...createEffect({ object: id }, g), start, delay: 0 }, rel: 0, lead: false });
          appended++;
        }
        return out;
      });
      if (g.text && targets.some((id) => !hasText(base, args.slide, id))) {
        ctx.warn(`"${g.label}" num objeto sem texto anima o objeto inteiro.`);
      }
    }
    writeTimeline(draft, args.slide, slide.timeline, tl);
  },
});

function hasText(doc: EditorDoc, slide: SlideId, id: ObjectId): boolean {
  const o = readObject(doc, slide, id);
  return !!o && o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.text.trim()));
}

// ---------------------------------------------------------------------------
// Remover
// ---------------------------------------------------------------------------

export interface RemoveAnimationsArgs {
  slide: SlideId;
  /** As animações (Painel de Animação). */
  refs?: readonly EffectRef[];
  /** Ou TODAS as animações destes objetos (galeria › Nenhuma). */
  objects?: readonly ObjectId[];
}

export const removeAnimations = defineCommand<RemoveAnimationsArgs>({
  id: 'animation.remove',
  label: 'Remover Animação',
  apply(draft, args) {
    const slide = originalSlide(draft, args.slide);
    let tl = slide.timeline;
    if (args.refs?.length) {
      tl = editRefs(slide, args.refs, (items, indices) => items.filter((_, i) => !indices.has(i)));
    }
    if (args.objects?.length) {
      const gone = new Set(args.objects);
      const seqs = [MAIN_SEQ, ...(tl?.interactive ?? []).map((_, k) => k)].reverse(); // interativas de trás para frente
      for (const seq of seqs) {
        tl = editSequence(slide, tl, seq, (items) => items.filter((it) => !gone.has(it.effect.target.object)));
      }
    }
    if (!tl) return;
    writeTimeline(draft, args.slide, slide.timeline, tl);
  },
});

// ---------------------------------------------------------------------------
// Intervalo: Iniciar, Duração, Atraso, Repetir…
// ---------------------------------------------------------------------------

export interface AnimationTimingArgs {
  slide: SlideId;
  refs: readonly EffectRef[];
  start?: Effect['start'];
  /** Duração (ms). */
  duration?: Ms;
  /** Atraso RELATIVO (ms), como no PowerPoint. */
  delay?: Ms;
  /** Repetir: vezes, `indefinite` (até o fim do slide) ou `null` (nenhuma). */
  repeat?: number | 'indefinite' | null;
  /** Ida e volta (Retroceder ao concluir). */
  autoReverse?: boolean;
  /** Suavizar início/fim (0..1; a soma é limitada a 1). */
  accel?: number;
  decel?: number;
}

export const setAnimationTiming = defineCommand<AnimationTimingArgs>({
  id: 'animation.timing',
  label: (a) =>
    a.start !== undefined
      ? 'Iniciar'
      : a.duration !== undefined
        ? 'Duração da Animação'
        : a.delay !== undefined
          ? 'Atraso da Animação'
          : 'Intervalo da Animação',
  apply(draft, args, ctx) {
    const slide = originalSlide(draft, args.slide);
    if (args.duration !== undefined && !(args.duration >= 0)) throw new CommandError('Duração inválida.');
    if (args.delay !== undefined && !(args.delay >= 0)) throw new CommandError('Atraso inválido.');
    const tl = editRefs(slide, args.refs, (items, indices) =>
      items.map((it, i) => {
        if (!indices.has(i)) return it;
        let e = it.effect;
        let rel = it.rel;
        let lead = it.lead;
        if (args.start !== undefined && e.start !== args.start) {
          e = { ...e, start: args.start };
          if (args.start === 'with') lead = false;
        }
        if (args.duration !== undefined) e = withDuration(e, args.duration);
        if (args.delay !== undefined) rel = args.delay;
        if (args.repeat !== undefined) {
          const next = { ...e };
          if (args.repeat === null || args.repeat === 1) delete next.repeat;
          else next.repeat = args.repeat;
          e = next;
        }
        if (args.autoReverse !== undefined) {
          const next = { ...e };
          if (args.autoReverse) next.autoReverse = true;
          else delete next.autoReverse;
          e = next;
        }
        if (args.accel !== undefined || args.decel !== undefined) {
          let accel = Math.min(1, Math.max(0, args.accel ?? e.accel ?? 0));
          let decel = Math.min(1, Math.max(0, args.decel ?? e.decel ?? 0));
          if (accel + decel > 1) {
            if (args.accel !== undefined) decel = 1 - accel;
            else accel = 1 - decel;
          }
          const next = { ...e };
          if (accel) next.accel = accel;
          else delete next.accel;
          if (decel) next.decel = decel;
          else delete next.decel;
          e = next;
        }
        return e === it.effect && rel === it.rel && lead === it.lead ? it : { effect: e, rel, lead };
      }),
    );
    if (writeTimeline(draft, args.slide, slide.timeline, tl) && args.start === 'click') {
      const main = args.refs.some((r) => r.seq === MAIN_SEQ);
      const warn = main ? clickWarning(slide) : null;
      if (warn) ctx.warn(warn);
    }
  },
});

// ---------------------------------------------------------------------------
// Opções de Efeito
// ---------------------------------------------------------------------------

export interface AnimationOptionsArgs {
  slide: SlideId;
  refs: readonly EffectRef[];
  /** Direção (subtipo do PowerPoint) — Voar, Revelar. */
  subtype?: number;
  /** Graus (Girar: ± quarto/meia/completa/duas voltas). */
  amount?: number;
  /** Linhas: Para Baixo/Esquerda/Direita/Para Cima (`presetId` 42/35/63/64). */
  line?: number;
  /** Inverter Sentido da Trajetória. */
  reversePath?: boolean;
  /** Animar texto: por letra/palavra (`iterate`) ou como um objeto (`null`). */
  iterate?: Iterate | null;
}

export const setAnimationOptions = defineCommand<AnimationOptionsArgs>({
  id: 'animation.options',
  label: (a) =>
    a.iterate !== undefined ? 'Animar Texto' : a.reversePath ? 'Inverter Sentido da Trajetória' : 'Opções de Efeito',
  apply(draft, args) {
    const slide = originalSlide(draft, args.slide);
    let applied = 0;
    const tl = editRefs(slide, args.refs, (items, indices) =>
      items.map((it, i) => {
        if (!indices.has(i)) return it;
        let e = it.effect;
        const m = matchPreset(e);
        if (args.subtype !== undefined && m?.preset.directions?.some((d) => d.subtype === args.subtype)) {
          e = { ...e, presetSubtype: args.subtype, behaviors: m.preset.build({ ...m.params, subtype: args.subtype }) };
          applied++;
        }
        if (args.amount !== undefined && m?.preset.key === 'emph.spin') {
          e = { ...e, behaviors: m.preset.build({ ...m.params, amount: args.amount }) };
          applied++;
        }
        const line = args.line !== undefined ? LINE_PATHS.find((l) => l.presetId === args.line) : undefined;
        if (line && m?.preset.family === 'path') {
          e = { ...e, presetId: line.presetId, behaviors: m.preset.build({ ...m.params, path: line.path }) };
          applied++;
        }
        // Personalizada: só tempo/ordem (inverter mexe no caminho — só nas trajetórias do modelo)
        if (args.reversePath && m?.preset.family === 'path') {
          e = {
            ...e,
            behaviors: e.behaviors.map((b) => {
              if (b.type !== 'animMotion') return b;
              const path = reversePath(b.path);
              if (path === null)
                throw new CommandError('Esta trajetória usa comandos relativos: não dá para inverter.');
              return { ...b, path };
            }),
          };
          applied++;
        }
        if (args.iterate !== undefined) {
          const next = { ...e };
          if (args.iterate) next.iterate = args.iterate;
          else delete next.iterate;
          e = next;
          applied++;
        }
        return e === it.effect ? it : { ...it, effect: e };
      }),
    );
    if (!applied) throw new CommandError('Esta opção não vale para a animação selecionada.');
    writeTimeline(draft, args.slide, slide.timeline, tl);
  },
});

// ---------------------------------------------------------------------------
// Ordem: Mover Antes / Mover Depois / arrastar no painel
// ---------------------------------------------------------------------------

export interface MoveAnimationsArgs {
  slide: SlideId;
  refs: readonly EffectRef[];
  /** −1 = Mover Antes, +1 = Mover Depois. */
  by: -1 | 1;
}

export const moveAnimations = defineCommand<MoveAnimationsArgs>({
  id: 'animation.move',
  label: (a) => (a.by < 0 ? 'Mover Antes' : 'Mover Depois'),
  apply(draft, args) {
    const slide = originalSlide(draft, args.slide);
    const tl = editRefs(slide, args.refs, (items, indices) => {
      const out = [...items];
      const order = [...indices].sort((a, b) => (args.by < 0 ? a - b : b - a));
      for (const i of order) {
        const j = i + args.by;
        if (j < 0 || j >= out.length || indices.has(j)) continue;
        [out[i], out[j]] = [out[j] as SeqItem, out[i] as SeqItem];
      }
      return out;
    });
    writeTimeline(draft, args.slide, slide.timeline, tl);
  },
});

export interface ReorderAnimationsArgs {
  slide: SlideId;
  refs: readonly EffectRef[];
  /** Posição de destino na lista SEM as animações movidas (0 = no começo). */
  to: number;
}

export const reorderAnimations = defineCommand<ReorderAnimationsArgs>({
  id: 'animation.reorder',
  label: 'Reordenar Animações',
  apply(draft, args) {
    const slide = originalSlide(draft, args.slide);
    if (new Set(args.refs.map((r) => r.seq)).size > 1) {
      throw new CommandError('Só dá para reordenar animações da mesma sequência.');
    }
    const tl = editRefs(slide, args.refs, (items, indices) => {
      const moved = items.filter((_, i) => indices.has(i));
      const rest = items.filter((_, i) => !indices.has(i));
      const to = Math.max(0, Math.min(rest.length, args.to));
      return [...rest.slice(0, to), ...moved, ...rest.slice(to)];
    });
    writeTimeline(draft, args.slide, slide.timeline, tl);
  },
});

// ---------------------------------------------------------------------------
// Gatilho: Ao Clicar em <objeto> (W18, avancado-08)
// ---------------------------------------------------------------------------

export interface AnimationTriggerArgs {
  slide: SlideId;
  refs: readonly EffectRef[];
  /** Objeto do slide cujo toque dispara as animações (`null` = sem gatilho: voltam à sequência principal). */
  trigger: ObjectId | null;
}

/**
 * Animações › Gatilho (como o PowerPoint): `trigger` = "Ao Clicar em <objeto>" — as animações saem da sequência onde
 * estão e vão para o FIM da sequência interativa do objeto (criada se não existe; cada toque no objeto dispara o grupo
 * seguinte — FORMATO §7, `timeline.interactive`); `null` = "Na Sequência de Cliques": voltam ao fim da sequência
 * principal, depois das outras ("Ao Clicar" vira "Após o Anterior": no quiosque o toque não dispara grupo de clique da
 * principal). A ordem entre elas e o Atraso de cada uma ficam.
 */
export const setAnimationTrigger = defineCommand<AnimationTriggerArgs>({
  id: 'animation.trigger',
  label: (a) => (a.trigger === null ? 'Gatilho: Na Sequência de Cliques' : 'Gatilho: Ao Clicar em'),
  apply(draft, args, ctx) {
    const slide = originalSlide(draft, args.slide);
    if (!args.refs.length)
      throw new CommandError('Selecione uma animação (Painel de Animação) para escolher o gatilho.');
    if (args.trigger !== null && !readObject(baseDoc(draft), args.slide, args.trigger)) {
      throw new CommandError('O objeto do gatilho não está neste slide.');
    }
    // a sequência de destino (`NO_SEQ` = o objeto ainda não é gatilho de nada: a sequência dele é criada)
    const NO_SEQ = -2;
    const seqOf = (tl: Timeline | undefined): number => {
      if (args.trigger === null) return MAIN_SEQ;
      const k = (tl?.interactive ?? []).findIndex((q) => q.trigger === args.trigger);
      return k < 0 ? NO_SEQ : k;
    };
    const moving = args.refs.filter((r) => r.seq !== seqOf(slide.timeline));
    if (!moving.length) return;
    // os itens que mudam de sequência, na ordem (principal, depois cada interativa)
    const span = spanFor(slide);
    const picked: SeqItem[] = [];
    for (const [seq, indices] of [...refsBySeq(slide.timeline, moving)].sort(([a], [b]) => a - b)) {
      const items = toItems(sequenceGroups(slide.timeline, seq) ?? [], span, seq !== MAIN_SEQ);
      for (const i of indices) picked.push(items[i] as SeqItem);
    }
    let tl: Timeline = editRefs(slide, moving, (items, indices) => items.filter((_, i) => !indices.has(i)));
    let seq = seqOf(tl);
    if (seq === NO_SEQ && args.trigger !== null) {
      tl = { ...tl, interactive: [...(tl.interactive ?? []), { trigger: args.trigger, groups: [] }] };
      seq = (tl.interactive?.length ?? 1) - 1;
    }
    const interactive = seq !== MAIN_SEQ;
    const moved = picked.map((it, i): SeqItem => {
      // no gatilho, a 1ª das que chegam abre um toque novo (as outras vêm com ela, "Com/Após o Anterior")
      if (interactive && i === 0 && it.effect.start !== 'click') {
        return { ...it, effect: { ...it.effect, start: 'click' } };
      }
      // na principal o "Ao Clicar" não dispara no jogo (quiosque): segue o anterior
      if (!interactive && it.effect.start === 'click') {
        return {
          ...it,
          effect: { ...it.effect, start: i === 0 && !flattenSequence(tl, MAIN_SEQ).length ? 'with' : 'after' },
        };
      }
      return it;
    });
    const before = toItems(sequenceGroups(tl, seq) ?? [], span, interactive);
    tl = withGroups(tl, seq, fromItems([...before, ...moved], span, interactive));
    writeTimeline(draft, args.slide, slide.timeline, tl);
    // num slide "Ao tocar em qualquer lugar" o toque num objeto sem "Recebe Toque" vai para o slide (avança): o
    // gatilho passa a receber o toque — a regra do Avançar Slide (EDITOR §11.4 regra 2)
    const trigger = args.trigger === null ? null : readObject(draft, args.slide, args.trigger);
    if (trigger && !trigger.ui && viewSlide(baseDoc(draft), args.slide)?.advance.tapAnywhere) {
      try {
        patchObject(draft, args.slide, trigger.id, { ui: true });
        ctx.info(
          `"${trigger.name || trigger.id}" passa a receber o toque mesmo com "Ao tocar em qualquer lugar" (Recebe Toque): tocar nele dispara a animação, não avança.`,
        );
      } catch (e) {
        if (!(e instanceof CommandError)) throw e;
        ctx.warn(
          `Este slide avança ao tocar em qualquer lugar: ligue "Recebe Toque" em "${trigger.name || trigger.id}" (Formatar), senão o toque nele avança em vez de disparar a animação.`,
        );
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Pincel de Animação
// ---------------------------------------------------------------------------

export interface PaintAnimationsArgs {
  /** Objeto de origem (as animações da sequência principal dele). */
  source: { slide: SlideId; object: ObjectId };
  /** Alvos: objetos por slide (o próprio objeto de origem é ignorado). */
  targets: readonly { slide: SlideId; ids: readonly ObjectId[] }[];
}

/** O alvo copiado para outro objeto: faixa de parágrafos/caracteres só se o outro tiver o texto. */
function retarget(target: Effect['target'], to: ObjectId, paragraphs: number): Effect['target'] {
  const out: Effect['target'] = { object: to };
  if (target.background) out.background = true;
  if (target.paragraphs && target.paragraphs[1] < paragraphs) out.paragraphs = target.paragraphs;
  if (target.chars && paragraphs > 0) out.chars = target.chars;
  return out;
}

export const paintAnimations = defineCommand<PaintAnimationsArgs>({
  id: 'animation.paint',
  label: 'Pincel de Animação',
  apply(draft, args) {
    const src = originalSlide(draft, args.source.slide);
    const base = baseDoc(draft);
    if (!readObject(base, args.source.slide, args.source.object)) {
      throw new CommandError('O objeto de origem não está mais no slide.');
    }
    const span = spanFor(src);
    const copied = toItems(sequenceGroups(src.timeline, MAIN_SEQ) ?? [], span, false).filter(
      (it) => it.effect.target.object === args.source.object,
    );
    if (!copied.length) throw new CommandError('O objeto de origem não tem animação para copiar.');
    const build: BuildInfo | undefined = src.timeline?.build?.[args.source.object];
    let objects = 0;
    const seen = new Set<SlideId>();
    for (const t of args.targets) {
      if (seen.has(t.slide)) throw new CommandError(`O slide ${t.slide} aparece duas vezes.`);
      seen.add(t.slide);
      const ids = t.ids.filter(
        (id, i) => t.ids.indexOf(id) === i && !(t.slide === args.source.slide && id === args.source.object),
      );
      if (!ids.length) continue;
      const slide = originalSlide(draft, t.slide);
      for (const id of ids) {
        if (!readObject(base, t.slide, id)) throw new CommandError(`O objeto ${id} não está no slide ${t.slide}.`);
      }
      const gone = new Set(ids);
      let tl = editSequence(slide, slide.timeline, MAIN_SEQ, (items) => {
        const out = items.filter((it) => !gone.has(it.effect.target.object));
        for (const id of ids) {
          const o = readObject(base, t.slide, id);
          const paragraphs = o?.kind === 'shape' ? (o.text?.paragraphs.length ?? 0) : 0;
          for (const it of copied) {
            const { id: _cTn, ...rest } = it.effect;
            out.push({
              effect: { ...rest, target: retarget(it.effect.target, id, paragraphs) },
              rel: it.rel,
              lead: false,
            });
          }
        }
        return out;
      });
      // tira também as interativas dos alvos (a animação antiga deles sai inteira, como no PowerPoint)
      for (const seq of (tl.interactive ?? []).map((_, k) => k).reverse()) {
        tl = editSequence(slide, tl, seq, (items) => items.filter((it) => !gone.has(it.effect.target.object)));
      }
      if (build) {
        const b = { ...(tl.build ?? {}) };
        for (const id of ids) b[id] = build;
        tl = { ...tl, build: b };
      }
      writeTimeline(draft, t.slide, slide.timeline, tl);
      objects += ids.length;
    }
    if (!objects) throw new CommandError('Escolha outro objeto para receber a animação.');
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'animation.add': (f) => [
    { slide: f.slide, objects: [f.shape], item: 'entr.fade', mode: 'add' },
    { slide: f.slide, objects: [f.top, f.nestedChild], item: 'entr.flyIn' },
    { slide: f.slide, objects: [f.shape], item: 'entr.typewriter', refs: [{ seq: -1, index: 0 }] },
    { slide: f.slide, objects: [f.media], item: 'media.play', mode: 'add' },
    { slide: 'a.s7', objects: ['a.s7/2'], item: 'entr.typewriter' },
  ],
  'animation.remove': (f) => [
    { slide: f.slide, refs: [{ seq: -1, index: 1 }] },
    { slide: f.slide, objects: [f.shape, f.group] },
  ],
  'animation.timing': (f) => [
    { slide: f.slide, refs: [{ seq: -1, index: 1 }], start: 'after', duration: 800, delay: 250 },
    { slide: f.slide, refs: [{ seq: -1, index: 0 }], start: 'with', repeat: 'indefinite', autoReverse: true },
    { slide: f.slide, refs: [{ seq: -1, index: 1 }], start: 'click', accel: 0.5, decel: 0.8 },
  ],
  'animation.options': (f) => [
    { slide: f.slide, refs: [{ seq: -1, index: 0 }], iterate: { type: 'letter', interval: { fraction: 0.1 } } },
  ],
  'animation.move': (f) => [{ slide: f.slide, refs: [{ seq: -1, index: 1 }], by: -1 }],
  'animation.trigger': (f) => [{ slide: f.slide, refs: [{ seq: -1, index: 0 }], trigger: f.top }],
  'animation.reorder': (f) => [{ slide: f.slide, refs: [{ seq: -1, index: 0 }], to: 1 }],
  'animation.paint': (f) => [
    {
      source: { slide: f.slide, object: f.shape },
      targets: [
        { slide: f.slide, ids: [f.top] },
        { slide: 'a.s7', ids: ['a.s7/2'] },
      ],
    },
  ],
};
