/**
 * Comandos dos LAYOUTS DE JOGO (Slide Mestre de VN — docs/PLANO_F5.md V05; FORMATO §5.3.3; dono: V05).
 * Os layouts são DADOS do projeto (`project.layouts`): criar (vazio ou de um MODELO — `templates/
 * layouts.ts`), renomear, duplicar (`remapLayoutIds`), excluir (os slides que o usam passam a outro ou a
 * nenhum), vagas (`role`, `tint`, `side`), comportamento, máquina de escrever (velocidade, aparecer/
 * esmaecer ou um efeito da biblioteca do Painel de Animação por letra — `custom` —, atraso), entradas
 * (objeto, efeito, depois do começo/do texto, atraso), `area`/`gap` do chat; os OBJETOS do layout se
 * editam pelas MESMAS operações do slide visto no pseudo-slide `layout:<id>` (V02: `patchObject`,
 * `insertObjects`… — `layout.patchObject`, `layout.insertObject`, `layout.removeObjects` aqui cuidam
 * também das vagas e das sobrescritas dos slides).
 *
 * Nos SLIDES: **Layout ▾** (`slide.setLayout` — `layout` explícito; "nenhum" = `null`; "o da base" tira
 * o campo), **slide com layout X** (`slide.newWithLayout`), **Nova Fala na cena…**
 * (`layout.newLineInScene` — a Nova Fala da V02 a partir de uma cena escolhida, colocada depois do slide
 * atual) e **Criar layout a partir da seleção** (`layout.fromSelection` — caixa + nome + ▶ (+ retrato, +
 * tecla/ícone) viram vagas, as animações da timeline que miram esses objetos viram máquina de escrever e
 * entradas, e opcionalmente o slide ou a SEQUÊNCIA de falas semelhantes passa a usar o layout).
 *
 * Regras (PLANO_F5 §1): a semântica é a do formato (o resolvedor desenha; aqui só se grava o CRU); trocar
 * de layout tira as sobrescritas/remoções de objetos de layout que deixam de valer (FORMATO §5.3.1:
 * "trocou de layout, recomeça") no slide e nos que herdam dele; excluir objeto do layout tira as vagas,
 * as entradas e as sobrescritas dos slides que o citavam. Antes da P01 no portão global a INTERFACE só
 * oferece estes comandos em projeto que já usa a F5 (`linkedLinesFor`, a mesma regra da V02 — FORMATO
 * §5.3.7); os comandos em si valem em qualquer documento (testes, modelos ocultos).
 */
import { current, isDraft, type Draft } from 'immer';
import {
  collectLayoutWorldTargets,
  collectWorldTargets,
  forEachObject,
  forEachReference,
  isObjectId,
  isPresetGeometry,
  parseObjectId,
  remapLayoutIds,
  slugify,
  uniqueSlug,
  worldBounds,
  type Character,
  type Color,
  type Effect,
  type FontSubstitution,
  type Geometry,
  type LayoutBehavior,
  type LayoutDef,
  type LayoutEffect,
  type LayoutEntrance,
  type LayoutId,
  type LayoutSlot,
  type LayoutSlotRole,
  type LayoutTypewriter,
  type LineRun,
  type ObjectId,
  type ObjectOverride,
  type Project,
  type Rect,
  type Run,
  type RunStyle,
  type SceneObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { effectNaturalDuration } from '@vnbobo/runtime/core';
import { BASIC_LAYOUT_MODEL, layoutModel, scaleLayout } from '../../../templates/layouts.ts';
import { spanFor } from '../../animation/timing.ts';
import { baseDoc, CommandError, defineCommand, type ApplyContext, type ContractSamples } from '../command.ts';
import { isFullyLoaded, orderedSlideIds, placeOf, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import { probeOf, similarInSlide } from '../similar.ts';
import {
  chainOf,
  dependentsOf,
  insertObjects,
  layoutSlideId,
  lineRunsFromText,
  patchObject,
  rawSlide,
  readObject,
  removeObjectsIn,
  resolvedOf,
  walkObjects,
  type ObjectPatch,
  type ReadonlyObject,
} from '../slide-view.ts';
import { deleteObjects } from './objects.ts';
import { newSlide, placeOrThrow, sectionAt, syncSectionCopiesAt } from './slides.ts';
import { ADVANCE_TAG, currentSpeakerOf, newLine, speechPartsOf } from './speech.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------

/** Cópia profunda de JSON (o que entra no rascunho não compartilha nada com quem chamou). */
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Valor do rascunho sem rascunhos dentro. */
function snap<T>(v: T): T {
  return (isDraft(v) ? current(v as Draft<T>) : v) as T;
}

/** Os layouts do documento de ANTES do comando. */
function layoutsOf(project: Pick<Project, 'layouts'>): readonly LayoutDef[] {
  return project.layouts ?? [];
}

/** Índice do layout no rascunho (recusa se não existe). */
function layoutIndex(draft: DraftDoc, id: LayoutId): number {
  const i = (draft.project.layouts ?? []).findIndex((l) => l.id === id);
  if (i < 0) throw new CommandError(`O layout ${id} não existe.`);
  return i;
}

/** O layout no rascunho (para mutar campos de topo dele). */
function draftLayout(draft: DraftDoc, id: LayoutId): Draft<LayoutDef> {
  return (draft.project.layouts as Draft<LayoutDef>[])[layoutIndex(draft, id)] as Draft<LayoutDef>;
}

/** ID de layout NOVO a partir de um nome ou sugestão (slug único entre os layouts). */
export function newLayoutId(project: Pick<Project, 'layouts'>, hint: string): LayoutId {
  const s = slugify(hint || 'layout');
  const base = s === 'x' && !/x/i.test(hint) ? 'layout' : s;
  return uniqueSlug(base, new Set(layoutsOf(project).map((l) => l.id)));
}

/** Nome livre ("Caixa padrão", "Caixa padrão (2)"…). */
function uniqueName(project: Pick<Project, 'layouts'>, name: string): string {
  const taken = new Set(layoutsOf(project).map((l) => l.name));
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) {
    const c = `${name} (${i})`;
    if (!taken.has(c)) return c;
  }
}

/**
 * Acrescenta um layout no FIM da lista (um patch no índice novo — a frase do alcance da V02 olha só as falas desse
 * layout; trocar a lista inteira faria ela comparar as falas de TODOS os layouts).
 */
function appendLayout(draft: DraftDoc, layout: LayoutDef): void {
  const list = draft.project.layouts as Draft<LayoutDef>[] | undefined;
  if (list) list.push(layout as Draft<LayoutDef>);
  else draft.project.layouts = [layout];
}

/** Layout de um ID de objeto `layout:<id>/<local>` (`null` = objeto de slide). */
export function layoutOfObject(id: ObjectId): LayoutId | null {
  return parseObjectId(id)?.layout ?? null;
}

/** Próximo número local livre dos objetos de um layout. */
function nextLocal(layout: Pick<LayoutDef, 'objects'>): number {
  let max = 0;
  forEachObject(layout.objects ?? [], (o) => {
    const local = parseObjectId(o.id)?.shapeId;
    if (local !== undefined && local > max) max = local;
  });
  return max + 1;
}

const objectIdOf = (layout: LayoutId, n: number): ObjectId => `layout:${layout}/${n}`;

/**
 * Substituições de fonte que um layout novo precisa (família LIVRE usada direto no texto do modelo: a
 * identidade, para o build publicar a fonte — `requiredFaces` só olha as substituições do projeto).
 */
function fontsFor(project: Pick<Project, 'fonts'>, layout: LayoutDef): Record<string, FontSubstitution> {
  const out: Record<string, FontSubstitution> = {};
  const subs = project.fonts.substitutions;
  forEachObject(layout.objects ?? [], (o) => {
    if (o.kind !== 'shape' || !o.text) return;
    for (const p of o.text.paragraphs)
      for (const r of [...p.runs, ...(p.endStyle ? [p.endStyle] : [])]) {
        const f = r.font;
        if (!f || subs[f] || out[f] || !WEB_FONTS[f]) continue;
        out[f] = { family: f, metricCompatible: true };
      }
  });
  return out;
}

function addFonts(draft: DraftDoc, fonts: Readonly<Record<string, FontSubstitution>>): void {
  const subs = draft.project.fonts.substitutions;
  for (const [family, sub] of Object.entries(fonts)) if (!subs[family]) subs[family] = { ...sub };
}

/** Layout efetivo de um slide pela cadeia (`null` = nenhum) — num rascunho, o estado atual. */
function layoutOfChain(lookup: (id: SlideId) => Slide | undefined, id: SlideId): LayoutId | null {
  let cur: SlideId | undefined = id;
  for (let n = 0; cur !== undefined && n < 80; n++) {
    const s = lookup(cur);
    if (!s) return null;
    if (s.layout !== undefined) return s.layout;
    cur = s.inherits?.from;
  }
  return null;
}

const lookupIn =
  (draft: DraftDoc) =>
  (id: SlideId): Slide | undefined => {
    const s = draft.slides[id];
    return s === undefined ? undefined : snap(s as Slide);
  };

/**
 * Tira de `slide` as sobrescritas/remoções de objetos de LAYOUT que não valem mais (layout diferente do
 * efetivo — FORMATO §5.3.1, "trocou de layout, recomeça"; ou de um layout que deixou de existir). Devolve
 * quantas chaves saíram.
 */
function dropStaleLayoutKeys(draft: DraftDoc, slide: SlideId, keep: (layout: LayoutId) => boolean): number {
  const s = draft.slides[slide] as Draft<Slide> | undefined;
  if (!s) return 0;
  let n = 0;
  const stale = (id: ObjectId): boolean => {
    const l = layoutOfObject(id);
    return l !== null && !keep(l);
  };
  if (s.overrides) {
    const keys = Object.keys(s.overrides).filter(stale);
    if (keys.length) {
      n += keys.length;
      const next = { ...snap(s.overrides) };
      for (const k of keys) delete next[k];
      if (Object.keys(next).length) s.overrides = next;
      else delete s.overrides;
    }
  }
  if (s.removed) {
    const left = s.removed.filter((id) => !stale(id));
    if (left.length !== s.removed.length) {
      n += s.removed.length - left.length;
      if (left.length) s.removed = left;
      else delete s.removed;
    }
  }
  return n;
}

/**
 * Recusa enquanto o projeto não está inteiro (seção ainda carregando ou que falhou): o comando varre os
 * slides, e os de uma seção não lida ficariam para trás (apontando para um layout que deixou de existir,
 * citando um objeto excluído, sem a fala…). `what` = "excluir o layout (…)".
 */
function requireAllLoaded(base: EditorDoc, what: string): void {
  if (!isFullyLoaded(base)) throw new CommandError(`Espere o projeto terminar de carregar para ${what}.`);
}

/** Slides (carregados) que GRAVAM `layout: id` (explícito). */
function slidesUsing(doc: EditorDoc, id: LayoutId): SlideId[] {
  return Object.values(doc.slides)
    .filter((s) => s.layout === id)
    .map((s) => s.id);
}

/**
 * O que o slide GRAVA de layout (a interface do Layout ▾ marca "O da base" — fora de `src/doc` ninguém lê o
 * cru da F5): `undefined` = não grava (herda da base, se houver); `null` = "Nenhum"; senão o ID.
 */
export function explicitLayoutOf(
  doc: EditorDoc | null | undefined,
  slide: SlideId | null | undefined,
): LayoutId | null | undefined {
  if (!doc || !slide) return undefined;
  return doc.slides[slide]?.layout;
}

/** O slide herda de outro (é vinculado)? */
export function inheritsFromBase(doc: EditorDoc | null | undefined, slide: SlideId | null | undefined): boolean {
  return !!doc && !!slide && doc.slides[slide]?.inherits !== undefined;
}

/** Slides (carregados) cujo layout EFETIVO é `id` (gravado ou herdado). */
export function slidesShowing(doc: EditorDoc, id: LayoutId): SlideId[] {
  const lookup = (x: SlideId): Slide | undefined => doc.slides[x];
  return orderedSlideIds(doc.project).filter((s) => doc.slides[s] && layoutOfChain(lookup, s) === id);
}

/** Objetos do topo de um layout por ID (para conferir vagas e entradas). */
function topIds(layout: Pick<LayoutDef, 'objects'>): Set<ObjectId> {
  return new Set((layout.objects ?? []).map((o) => o.id));
}

const ROLE_NAMES: Readonly<Record<LayoutSlotRole, string>> = {
  dialogue: 'Fala',
  speaker: 'Nome',
  portrait: 'Retrato',
  box: 'Caixa',
  advance: 'Avançar',
};

/** Nome do papel na interface ("Fala", "Nome"…). */
export function roleName(role: LayoutSlotRole): string {
  return ROLE_NAMES[role];
}

// ---------------------------------------------------------------------------
// Criar, renomear, duplicar, excluir
// ---------------------------------------------------------------------------

export interface CreateLayoutArgs {
  /** ID do layout (padrão: o do modelo/nome, único). */
  id?: LayoutId;
  /** Nome (padrão: o do modelo). */
  name?: string;
  /** Modelo de `templates/layouts.ts` (`GALLERY_MODELS`); ausente = a "Caixa padrão". */
  model?: string;
}

/**
 * **Novo layout** (a Caixa padrão) ou **Inserir modelo** (um dos modelos da galeria, escalado ao palco do
 * projeto): o layout entra no fim da lista com as substituições das fontes livres que o texto usa.
 */
export const createLayout = defineCommand<CreateLayoutArgs>({
  id: 'layout.create',
  label: (a) => (a.model ? 'Inserir layout' : 'Novo layout'),
  apply(draft, args) {
    const model = args.model ? layoutModel(args.model) : BASIC_LAYOUT_MODEL;
    if (!model) throw new CommandError(`Modelo de layout inexistente: ${args.model}`);
    const base = baseDoc(draft);
    const id = args.id ?? newLayoutId(base.project, args.name ?? model.id);
    if (layoutsOf(base.project).some((l) => l.id === id)) throw new CommandError(`Já existe um layout ${id}.`);
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) throw new CommandError(`ID de layout inválido: ${id}`);
    const built = scaleLayout(model.build(id), base.project.stage);
    const layout: LayoutDef = {
      ...built,
      name: uniqueName(base.project, (args.name ?? built.name).trim() || built.name),
    };
    appendLayout(draft, layout);
    addFonts(draft, fontsFor(base.project, layout));
  },
});

export const renameLayout = defineCommand<{ layout: LayoutId; name: string }>({
  id: 'layout.rename',
  label: 'Renomear layout',
  apply(draft, args) {
    const name = args.name.trim();
    if (!name) throw new CommandError('Dê um nome ao layout.');
    const l = draftLayout(draft, args.layout);
    if (l.name === name) return;
    l.name = name;
  },
});

export interface DuplicateLayoutArgs {
  layout: LayoutId;
  id?: LayoutId;
  name?: string;
}

/** **Duplicar layout**: cópia com ID novo — objetos `layout:<novo>/<n>`, vagas e entradas acompanham. */
export const duplicateLayout = defineCommand<DuplicateLayoutArgs>({
  id: 'layout.duplicate',
  label: 'Duplicar layout',
  apply(draft, args) {
    const base = baseDoc(draft);
    const src = layoutsOf(base.project).find((l) => l.id === args.layout);
    if (!src) throw new CommandError(`O layout ${args.layout} não existe.`);
    const id = args.id ?? newLayoutId(base.project, `${src.id}-copia`);
    if (layoutsOf(base.project).some((l) => l.id === id)) throw new CommandError(`Já existe um layout ${id}.`);
    const map = new Map<ObjectId, ObjectId>();
    forEachObject(src.objects ?? [], (o) => {
      const local = parseObjectId(o.id)?.local ?? String(map.size + 1);
      map.set(o.id, `layout:${id}/${local}`);
    });
    // objetos, vagas e ENTRADAS acompanham (as entradas desde a W9 — pedido 1 da V05 ao formato)
    const copy = remapLayoutIds(src, { objects: map });
    const out: LayoutDef = { ...copy, id, name: uniqueName(base.project, args.name?.trim() || `${src.name} (cópia)`) };
    const list = [...((draft.project.layouts ?? []) as LayoutDef[])];
    const at = list.findIndex((l) => l.id === args.layout);
    draft.project.layouts = [...list.slice(0, at + 1), out, ...list.slice(at + 1)];
  },
});

export interface DeleteLayoutArgs {
  layout: LayoutId;
  /** Os slides que usam o layout passam a este (`null`/ausente = nenhum). */
  replacement?: LayoutId | null;
}

/**
 * **Excluir layout**: os slides que GRAVAM o layout passam ao escolhido (ou a nenhum — numa fala
 * vinculada, `null` não deixa voltar o da base), as sobrescritas/remoções dos objetos dele saem de todos
 * os slides e a barra diz quantas falas ficaram sem lugar. Recusa (explicando) se algum slide anima ou
 * aciona um objeto do layout (a referência ficaria pendurada).
 */
export const deleteLayout = defineCommand<DeleteLayoutArgs>({
  id: 'layout.delete',
  label: 'Excluir layout',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const doomed = layoutsOf(base.project).find((l) => l.id === args.layout);
    if (!doomed) throw new CommandError(`O layout ${args.layout} não existe.`);
    const replacement = args.replacement ?? null;
    if (replacement === args.layout) throw new CommandError('Escolha OUTRO layout para os slides.');
    if (replacement !== null && !layoutsOf(base.project).some((l) => l.id === replacement)) {
      throw new CommandError(`O layout ${replacement} não existe.`);
    }
    requireAllLoaded(base, 'excluir o layout (slides de seções ainda não lidas podem usá-lo)');
    const objects = new Set<ObjectId>();
    forEachObject(doomed.objects ?? [], (o) => objects.add(o.id));
    const users: SlideId[] = [];
    for (const s of Object.values(base.slides)) {
      forEachReference(s, (ref) => {
        if (ref.kind !== 'object' || !objects.has(ref.id)) return;
        if (ref.where.startsWith('overrides') || ref.where.startsWith('removed')) return;
        if (!users.includes(s.id)) users.push(s.id);
      });
    }
    if (users.length) {
      const nums = users.map((id) => placeOf(base.project, id)?.number ?? id).slice(0, 5);
      throw new CommandError(
        `Não dá para excluir o layout "${doomed.name}": ${users.length === 1 ? 'o slide' : 'os slides'} ${nums.join(', ')} ${users.length === 1 ? 'tem' : 'têm'} animação ou ação num objeto dele. Tire antes (ou troque o layout desses slides).`,
      );
    }
    const before = slidesShowing(base, args.layout).filter((id) => base.slides[id]?.line);
    draft.project.layouts = ((draft.project.layouts ?? []) as LayoutDef[]).filter((l) => l.id !== args.layout);
    if (!draft.project.layouts.length) delete draft.project.layouts;
    for (const id of slidesUsing(base, args.layout)) {
      const s = draft.slides[id] as Draft<Slide>;
      if (replacement !== null) s.layout = replacement;
      else if (s.inherits) s.layout = null;
      else delete s.layout;
    }
    const live = new Set(layoutsOf(snap(draft.project)).map((l) => l.id));
    for (const id of Object.keys(base.slides)) dropStaleLayoutKeys(draft, id, (l) => live.has(l));
    if (replacement === null && before.length) {
      ctx.warn(
        `${before.length === 1 ? '1 fala ficou' : `${before.length} falas ficaram`} sem layout: o texto não aparece até você escolher outro (Página Inicial › Layout).`,
      );
    }
  },
});

// ---------------------------------------------------------------------------
// Comportamento, vagas, máquina de escrever, entradas, chat
// ---------------------------------------------------------------------------

export const setLayoutBehavior = defineCommand<{ layout: LayoutId; behavior: LayoutBehavior }>({
  id: 'layout.behavior',
  label: 'Comportamento do layout',
  apply(draft, args) {
    const l = draftLayout(draft, args.layout);
    if ((l.behavior ?? 'adv') === args.behavior) return;
    l.behavior = args.behavior;
  },
});

export interface SetLayoutSlotArgs {
  layout: LayoutId;
  object: ObjectId;
  /** Papel do objeto (`null` = nenhum: deixa de ser vaga). */
  role: LayoutSlotRole | null;
  /** Propriedade que recebe a cor de quem fala (`null` = nenhuma). Ausente = mantém. */
  tint?: LayoutSlot['tint'] | null;
  /** Só vale nas falas deste lado (`null` = os dois). Ausente = mantém. */
  side?: LayoutSlot['side'] | null;
}

/**
 * Papel de um objeto do layout (Fala, Nome, Retrato, Caixa, Avançar), com a tinta e o lado. Um objeto tem
 * UMA vaga; Fala e Nome precisam de forma com texto, Retrato de imagem ou forma; a vaga fica no TOPO do
 * layout (a integridade recusa vaga dentro de grupo).
 */
export const setLayoutSlot = defineCommand<SetLayoutSlotArgs>({
  id: 'layout.slot',
  label: (a) => (a.role ? `Papel: ${ROLE_NAMES[a.role]}` : 'Tirar o papel'),
  apply(draft, args) {
    const l = draftLayout(draft, args.layout);
    const top = (l.objects ?? []).find((o) => o.id === args.object) as SceneObject | undefined;
    if (!top) {
      let nested = false;
      forEachObject(snap(l.objects ?? []) as SceneObject[], (o) => void (o.id === args.object && (nested = true)));
      throw new CommandError(
        nested
          ? 'Só objetos fora de grupo podem ter papel no layout (desagrupe antes).'
          : `O objeto ${args.object} não está neste layout.`,
      );
    }
    const slots = snap(l.slots ?? []) as LayoutSlot[];
    const old = slots.find((s) => s.object === args.object);
    if (args.role === null) {
      if (!old) return;
      const left = slots.filter((s) => s.object !== args.object);
      if (left.length) l.slots = left;
      else delete l.slots;
      return;
    }
    if ((args.role === 'dialogue' || args.role === 'speaker') && (top.kind !== 'shape' || !top.text)) {
      throw new CommandError(
        `O papel ${ROLE_NAMES[args.role]} precisa de uma forma com texto (o texto dela é o modelo).`,
      );
    }
    if (args.role === 'portrait' && top.kind !== 'image' && top.kind !== 'shape') {
      throw new CommandError('O papel Retrato precisa de uma imagem ou de uma forma.');
    }
    const next: LayoutSlot = { role: args.role, object: args.object };
    const tint = args.tint === undefined ? old?.tint : (args.tint ?? undefined);
    const side = args.side === undefined ? old?.side : (args.side ?? undefined);
    if (tint) next.tint = tint;
    if (side) next.side = side;
    if (old && JSON.stringify(old) === JSON.stringify(next)) return;
    l.slots = old ? slots.map((s) => (s.object === args.object ? next : s)) : [...slots, next];
  },
});

export const setLayoutTypewriter = defineCommand<{ layout: LayoutId; typewriter: LayoutTypewriter | null }>({
  id: 'layout.typewriter',
  label: 'Máquina de escrever do layout',
  apply(draft, args) {
    const l = draftLayout(draft, args.layout);
    if (args.typewriter === null) {
      if (l.typewriter) delete l.typewriter;
      return;
    }
    const tw = args.typewriter;
    if (!(tw.letterMs > 0) || !Number.isFinite(tw.letterMs))
      throw new CommandError('O intervalo entre letras tem de ser maior que zero.');
    if (tw.fadeMs !== undefined && !(tw.fadeMs > 0))
      throw new CommandError('A duração do esmaecer tem de ser maior que zero.');
    if (tw.delayMs !== undefined && !(tw.delayMs >= 0)) throw new CommandError('O atraso não pode ser negativo.');
    if (l.typewriter && JSON.stringify(snap(l.typewriter)) === JSON.stringify(tw)) return;
    l.typewriter = clone(tw);
  },
});

export const setLayoutEntrances = defineCommand<{ layout: LayoutId; entrances: readonly LayoutEntrance[] }>({
  id: 'layout.entrances',
  label: 'Entradas do layout',
  apply(draft, args) {
    const l = draftLayout(draft, args.layout);
    const top = topIds(snap(l) as LayoutDef);
    const seen = new Set<ObjectId>();
    for (const e of args.entrances) {
      if (!top.has(e.object)) throw new CommandError('Só objetos fora de grupo do layout podem ter entrada.');
      if (seen.has(e.object))
        throw new CommandError('Cada objeto tem uma entrada só (troque o efeito da que já existe).');
      seen.add(e.object);
      if (e.delayMs !== undefined && !(e.delayMs >= 0)) throw new CommandError('O atraso não pode ser negativo.');
    }
    const next = clone([...args.entrances]);
    if (JSON.stringify(snap(l.entrances ?? [])) === JSON.stringify(next)) return;
    if (next.length) l.entrances = next;
    else delete l.entrances;
  },
});

export interface SetLayoutChatArgs {
  layout: LayoutId;
  /** Região das mensagens (`null` = o palco). Ausente = mantém. */
  area?: Rect | null;
  /** Espaço entre mensagens (pt; `null` = o padrão). Ausente = mantém. */
  gap?: number | null;
}

export const setLayoutChat = defineCommand<SetLayoutChatArgs>({
  id: 'layout.chat',
  label: 'Mensagens do chat',
  apply(draft, args) {
    const l = draftLayout(draft, args.layout);
    if (args.area !== undefined) {
      if (args.area === null) delete l.area;
      else {
        const a = args.area;
        if (!(a.w > 0 && a.h > 0)) throw new CommandError('A área das mensagens precisa de largura e altura.');
        if (!l.area || JSON.stringify(snap(l.area)) !== JSON.stringify(a)) l.area = { x: a.x, y: a.y, w: a.w, h: a.h };
      }
    }
    if (args.gap !== undefined) {
      if (args.gap === null) delete l.gap;
      else if (!(args.gap >= 0)) throw new CommandError('O espaço entre mensagens não pode ser negativo.');
      else if (l.gap !== args.gap) l.gap = args.gap;
    }
  },
});

// ---------------------------------------------------------------------------
// Objetos do layout (pseudo-slide `layout:<id>`)
// ---------------------------------------------------------------------------

export interface PatchLayoutObjectArgs {
  layout: LayoutId;
  id: ObjectId;
  /** Chaves de TOPO (valor inteiro; `undefined` tira a chave) — como `patchObject`. */
  patch: Readonly<Record<string, unknown>>;
  /** Rótulo da história ("Preenchimento", "Mover"…). */
  label?: string;
}

/**
 * Muda um objeto do layout (Slide Mestre: cor, contorno, posição, texto modelo…) — `patchObject` no
 * pseudo-slide `layout:<id>`: UMA edição para todas as falas que usam o layout (só o `project.json` muda).
 * Fontes livres novas no texto entram nas substituições do projeto no mesmo comando.
 */
export const patchLayoutObject = defineCommand<PatchLayoutObjectArgs>({
  id: 'layout.patchObject',
  label: (a) => a.label ?? 'Editar o layout',
  apply(draft, args) {
    layoutIndex(draft, args.layout);
    patchObject(draft, layoutSlideId(args.layout), args.id, args.patch as ObjectPatch);
    const l = snap(draftLayout(draft, args.layout)) as LayoutDef;
    addFonts(draft, fontsFor(baseDoc(draft).project, l));
  },
});

/** Peça nova do layout (Slide Mestre › Inserir). */
export type LayoutPart = 'text' | 'name' | 'box' | 'portrait' | 'advance' | 'shape';

export interface InsertLayoutObjectArgs {
  layout: LayoutId;
  part: LayoutPart;
  /** Posição (pt; padrão: o lugar típico da peça). */
  at?: { x: number; y: number };
}

/** Peça nova com o papel dela já atribuído (sem vaga do papel ainda: atribui). */
export const insertLayoutObject = defineCommand<InsertLayoutObjectArgs>({
  id: 'layout.insertObject',
  label: 'Inserir no layout',
  apply(draft, args) {
    const base = baseDoc(draft);
    const i = layoutIndex(draft, args.layout);
    const l = (base.project.layouts ?? [])[i] as LayoutDef;
    const stage = base.project.stage;
    const id = objectIdOf(args.layout, nextLocal(l));
    const sx = stage.w / 960;
    const sy = stage.h / 540;
    const runStyle: RunStyle = { font: 'Nunito', size: Math.round(22 * Math.min(sx, sy)), color: '#FFFFFF' };
    const text = (t: string, s: RunStyle, anchor: TextBody['anchor'] = 't'): TextBody => ({
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor,
      wrap: true,
      autofit: 'none',
      paragraphs: [{ runs: [{ ...s, text: t }] }],
    });
    const at = (x: number, y: number) => ({ x: args.at?.x ?? x * sx, y: args.at?.y ?? y * sy });
    let o: SceneObject;
    let role: LayoutSlotRole | null = null;
    switch (args.part) {
      case 'text':
        o = {
          id,
          name: 'Texto',
          kind: 'shape',
          ...at(80, 400),
          w: 800 * sx,
          h: 110 * sy,
          geometry: { preset: 'rect' },
          fill: { type: 'none' },
          text: { ...text('Texto da fala', runStyle), autofit: 'normal' },
        };
        role = 'dialogue';
        break;
      case 'name':
        o = {
          id,
          name: 'Nome',
          kind: 'shape',
          ...at(90, 350),
          w: 200 * sx,
          h: 40 * sy,
          geometry: { preset: 'roundRect' },
          fill: { type: 'solid', color: '#444444' },
          text: text('Nome', { ...runStyle, bold: true }, 'ctr'),
        };
        role = 'speaker';
        break;
      case 'box':
        o = {
          id,
          name: 'Caixa',
          kind: 'shape',
          ...at(60, 380),
          w: 840 * sx,
          h: 140 * sy,
          geometry: { preset: 'roundRect' },
          fill: { type: 'solid', color: '#000000CC' },
          line: { width: 3, fill: { type: 'solid', color: '#FFFFFF' } },
        };
        role = 'box';
        break;
      case 'portrait':
        o = {
          id,
          name: 'Retrato',
          kind: 'shape',
          ...at(20, 300),
          w: 100 * sx,
          h: 100 * sy,
          geometry: { preset: 'roundRect' },
          fill: { type: 'solid', color: '#1A1A1A' },
        };
        role = 'portrait';
        break;
      case 'advance':
        o = {
          id,
          name: 'Avançar',
          kind: 'shape',
          ...at(860, 480),
          w: 30 * sx,
          h: 30 * sy,
          rot: 90,
          geometry: { preset: 'triangle' },
          fill: { type: 'solid', color: '#FFFFFF' },
        };
        role = 'advance';
        break;
      default:
        o = {
          id,
          name: 'Forma',
          kind: 'shape',
          ...at(380, 200),
          w: 200 * sx,
          h: 120 * sy,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#4472C4' },
        };
    }
    const dl = (draft.project.layouts as Draft<LayoutDef>[])[i] as Draft<LayoutDef>;
    insertObjects(draft, layoutSlideId(args.layout), { parent: null }, [o]);
    // o papel só entra se ainda não houver vaga dele (Fala/Nome/Caixa/Avançar: uma; Retrato: pode haver dois lados)
    const slots = snap(dl.slots ?? []) as LayoutSlot[];
    if (role && (role === 'portrait' || !slots.some((s) => s.role === role)))
      dl.slots = [...slots, { role, object: id }];
    addFonts(draft, fontsFor(base.project, snap(dl) as LayoutDef));
  },
});

/**
 * Exclui objetos do layout: as vagas e as entradas deles saem, e as sobrescritas/remoções que os slides
 * gravavam para eles também (no mesmo comando). Recusa se algum slide anima ou aciona o objeto.
 */
export const removeLayoutObjects = defineCommand<{ layout: LayoutId; ids: readonly ObjectId[] }>({
  id: 'layout.removeObjects',
  label: (a) => (a.ids.length > 1 ? 'Excluir objetos do layout' : 'Excluir objeto do layout'),
  apply(draft, args) {
    const base = baseDoc(draft);
    const i = layoutIndex(draft, args.layout);
    const l = (base.project.layouts ?? [])[i] as LayoutDef;
    const gone = new Set<ObjectId>();
    const want = new Set(args.ids);
    forEachObject(l.objects ?? [], (o, ancestors) => {
      if (want.has(o.id) || ancestors.some((a) => gone.has(a.id))) gone.add(o.id);
    });
    if (!gone.size) throw new CommandError('Os objetos não estão neste layout.');
    requireAllLoaded(base, 'excluir objetos do layout (slides de seções ainda não lidas podem usá-los)');
    for (const s of Object.values(base.slides)) {
      let hit = false;
      forEachReference(s, (ref) => {
        if (ref.kind !== 'object' || !gone.has(ref.id)) return;
        if (ref.where.startsWith('overrides') || ref.where.startsWith('removed')) return;
        hit = true;
      });
      if (hit) {
        throw new CommandError(
          `O slide ${placeOf(base.project, s.id)?.number ?? s.id} anima ou aciona este objeto do layout: tire a animação/ação antes.`,
        );
      }
    }
    removeObjectsIn(draft, layoutSlideId(args.layout), gone);
    const dl = (draft.project.layouts as Draft<LayoutDef>[])[i] as Draft<LayoutDef>;
    const slots = (l.slots ?? []).filter((s) => !gone.has(s.object));
    if (slots.length !== (l.slots ?? []).length) {
      if (slots.length) dl.slots = slots;
      else delete dl.slots;
    }
    const entrances = (l.entrances ?? []).filter((e) => !gone.has(e.object));
    if (entrances.length !== (l.entrances ?? []).length) {
      if (entrances.length) dl.entrances = entrances;
      else delete dl.entrances;
    }
    for (const s of Object.values(base.slides)) {
      const keys = Object.keys(s.overrides ?? {}).filter((k) => gone.has(k));
      const removed = (s.removed ?? []).filter((k) => gone.has(k));
      if (!keys.length && !removed.length) continue;
      const ds = draft.slides[s.id] as Draft<Slide>;
      if (keys.length) {
        const next = { ...(s.overrides ?? {}) };
        for (const k of keys) delete next[k];
        if (Object.keys(next).length) ds.overrides = next;
        else delete ds.overrides;
      }
      if (removed.length) {
        const left = (s.removed ?? []).filter((k) => !gone.has(k));
        if (left.length) ds.removed = left;
        else delete ds.removed;
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Slides: Layout ▾, slide com layout, Nova Fala na cena…
// ---------------------------------------------------------------------------

export interface SetSlideLayoutArgs {
  /** Padrão: os selecionados na faixa (ou o ativo). */
  slides?: readonly SlideId[];
  /** O layout (`null` = nenhum, mesmo que a base tenha; `'inherit'` = o da base — tira o campo). */
  layout: LayoutId | null | 'inherit';
}

/**
 * **Layout ▾**: troca o layout do slide (ou da seleção) — `layout` explícito. Tira, nesses slides e nos
 * que herdam deles, as sobrescritas/remoções de objetos do layout ANTIGO (não valem mais). Os que herdam
 * passam a mostrar o layout novo (herdam o campo): a barra diz quantos.
 */
export const setSlideLayout = defineCommand<SetSlideLayoutArgs>({
  id: 'slide.setLayout',
  label: 'Layout',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const ids = [
      ...new Set(
        args.slides ??
          (ctx.selection.slides.length ? ctx.selection.slides : ctx.selection.slide ? [ctx.selection.slide] : []),
      ),
    ];
    if (!ids.length) throw new CommandError('Selecione os slides.');
    if (
      typeof args.layout === 'string' &&
      args.layout !== 'inherit' &&
      !layoutsOf(base.project).some((l) => l.id === args.layout)
    ) {
      throw new CommandError(`O layout ${args.layout} não existe.`);
    }
    for (const id of ids) placeOrThrow(base, id);
    // as falas que herdam destes slides podem estar numa seção ainda não lida (ficariam com as
    // sobrescritas do layout antigo, e a barra contaria menos do que mudou)
    requireAllLoaded(base, 'trocar o layout (falas de seções ainda não lidas podem herdar destes slides)');
    let changed = false;
    for (const id of ids) {
      const s = draft.slides[id] as Draft<Slide>;
      if (args.layout === 'inherit') {
        if (!s.inherits) throw new CommandError('Este slide não herda de outro: escolha um layout ou "Nenhum".');
        if (s.layout === undefined) continue;
        delete s.layout;
      } else if (args.layout === null) {
        if (s.layout === null || (s.layout === undefined && !s.inherits)) continue;
        if (s.inherits) s.layout = null;
        else delete s.layout;
      } else {
        if (s.layout === args.layout) continue;
        s.layout = args.layout;
      }
      changed = true;
    }
    if (!changed) return;
    const lookup = lookupIn(draft);
    const family = new Set<SlideId>();
    for (const id of ids) {
      family.add(id);
      for (const d of dependentsOf(base, id)) family.add(d);
    }
    for (const id of family) {
      const eff = layoutOfChain(lookup, id);
      dropStaleLayoutKeys(draft, id, (l) => l === eff);
    }
    const extra = [...family].filter((x) => !ids.includes(x)).length;
    if (extra) {
      ctx.warn(
        `${extra === 1 ? '1 fala que herda' : `${extra} falas que herdam`} destes slides também ${extra === 1 ? 'passou' : 'passaram'} a mostrar o layout novo (Ctrl+Z desfaz).`,
      );
    }
  },
});

export interface NewSlideWithLayoutArgs {
  after?: SlideId;
  layout: LayoutId;
}

/**
 * **Novo Slide ▾ › slide com o layout X**: slide novo logo depois do atual (o Novo Slide de sempre: fundo,
 * avanço e música do atual) com o layout e uma fala VAZIA (a caixa aparece pronta para digitar), do mesmo
 * falante da fala atual.
 */
export const newSlideWithLayout = defineCommand<NewSlideWithLayoutArgs>({
  id: 'slide.newWithLayout',
  label: 'Novo slide com layout',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const layout = layoutsOf(base.project).find((l) => l.id === args.layout);
    if (!layout) throw new CommandError(`O layout ${args.layout} não existe.`);
    const after = args.after ?? ctx.selection.slide ?? undefined;
    const sel = newSlide.apply(draft, after ? { after } : {}, ctx) as Selection;
    const id = sel.slide as SlideId;
    const s = draft.slides[id] as Draft<Slide>;
    s.layout = args.layout;
    s.kind = 'dialogue';
    s.advance = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };
    const speaker = after ? (resolvedOf(base, after)?.line?.speaker ?? base.slides[after]?.line?.speaker) : undefined;
    s.line = speaker && base.project.characters.some((c) => c.id === speaker) ? { speaker, runs: [] } : { runs: [] };
    return sel;
  },
});

export interface NewLineInSceneArgs {
  /** Depois deste slide (padrão: o ativo). */
  after?: SlideId;
  /** Um slide da cena escolhida (a base dela, ou uma fala dela). */
  scene: SlideId;
}

/**
 * **Nova Fala na cena…**: a Nova Fala da V02 (`speech.newLine` vinculada: "o que você vê" na cena — irmã
 * da mesma base, com as sobrescritas e o falante da fala escolhida) a partir de um slide de OUTRA cena,
 * colocada logo depois do slide atual (os cortes A-B-A: voltar à cena A sem procurar a fala dela). Só no
 * mesmo capítulo e em cena ADV (numa página NVL/chat a fala nova entraria no meio da página de lá).
 */
export const newLineInScene = defineCommand<NewLineInSceneArgs>({
  id: 'layout.newLineInScene',
  label: 'Nova Fala na cena',
  apply(draft, args, ctx): Selection {
    const base = baseDoc(draft);
    const after = args.after ?? ctx.selection.slide;
    if (!after) throw new CommandError('Selecione o slide depois do qual a fala entra.');
    const here = placeOrThrow(base, after);
    const there = placeOrThrow(base, args.scene);
    if (here.ci !== there.ci) {
      throw new CommandError(
        'A cena tem de ser do mesmo capítulo (o capítulo baixado no celular precisa da base junto).',
      );
    }
    const r = resolvedOf(base, args.scene);
    if (!r) throw new CommandError('A base desta cena ainda está carregando. Tente de novo em instantes.');
    if (r.behavior === 'nvl' || r.behavior === 'chat') {
      throw new CommandError(
        'Nova Fala na cena vale para cenas de uma fala por vez: numa página de narração ou de chat, use a Nova Fala dentro da página.',
      );
    }
    const sel = newLine.apply(draft, { after: args.scene, mode: 'linked' }, ctx) as Selection;
    const id = sel.slide as SlideId;
    if (args.scene === after) return sel;
    // tira da posição depois da cena e põe depois do slide atual (a herança é por ID: nada muda nela)
    const from = sectionAt(draft, there.ci, there.si);
    from.slides = from.slides.filter((x) => x !== id);
    syncSectionCopiesAt(draft, there.ci, there.si);
    const to = sectionAt(draft, here.ci, here.si);
    const at = to.slides.indexOf(after);
    to.slides = [...to.slides.slice(0, at + 1), id, ...to.slides.slice(at + 1)];
    syncSectionCopiesAt(draft, here.ci, here.si);
    return sel;
  },
});

/** Asset de uma imagem (objeto imagem ou forma com preenchimento de imagem). */
function imageAssetOf(o: ReadonlyObject): string | null {
  if (o.kind === 'image') return o.image.asset;
  const fill = o.kind === 'shape' ? (o.fill as { type: string; image?: { asset: string } }) : null;
  return fill?.type === 'image' ? (fill.image?.asset ?? null) : null;
}

/**
 * Chave de "cena" de um slide: a raiz da cadeia (vinculado) ou — Fala v0 / slide comum, o caso do JANTAR — o
 * CENÁRIO: o fundo do slide e as imagens de TELA CHEIA (≥ 90 % do palco). A pose dos sprites e o kit de fala
 * mudam de fala em fala dentro da MESMA cena (virar, escalar, trocar de lugar): não entram na chave.
 */
function sceneKey(doc: EditorDoc, id: SlideId): string {
  const s = doc.slides[id];
  if (!s) return `?${id}`;
  if (s.inherits) {
    let cur: Slide | undefined = s;
    for (let n = 0; cur?.inherits && n < 80; n++) cur = doc.slides[cur.inherits.from];
    return `base:${cur?.id ?? s.id}`;
  }
  if (dependentsOf(doc, id).length) return `base:${id}`;
  const scenery: string[] = [];
  walkObjects(doc, id, (o) => {
    const asset = isFullScreen(doc, o) ? imageAssetOf(o) : null;
    if (asset) scenery.push(asset);
  });
  return `bg:${JSON.stringify(s.background)}|${scenery.sort().join(';')}`;
}

/**
 * Sugestão da **Nova Fala na cena…**: a última cena ANTES do corte para a cena atual (andando para trás na
 * faixa: passa a cena atual inteira e devolve o 1º slide de outra cena) — o padrão A-B-A. `null` = não há.
 */
export function suggestScene(doc: EditorDoc, current: SlideId): SlideId | null {
  const order = orderedSlideIds(doc.project);
  const at = order.indexOf(current);
  if (at < 0) return null;
  const here = sceneKey(doc, current);
  for (let i = at - 1; i >= 0; i--) {
    const id = order[i] as SlideId;
    if (!doc.slides[id]) continue;
    if (sceneKey(doc, id) !== here) return id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Criar layout a partir da seleção
// ---------------------------------------------------------------------------

export interface LayoutFromSelectionArgs {
  slide: SlideId;
  /** Objetos selecionados no slide (caixa, nome, ▶, retrato, tecla/ícone…). */
  ids: readonly ObjectId[];
  id?: LayoutId;
  name?: string;
  /**
   * `none` (padrão): só cria o layout; `slide`: este slide passa a usar o layout (os objetos saem, a fala
   * vira `line`); `sequence`: este e os slides vizinhos com a MESMA caixa (pelo "semelhante"). Nos dois, as
   * falas vinculadas que herdam a caixa passam junto (cada uma com a sua fala).
   */
  apply?: 'none' | 'slide' | 'sequence';
}

/** O que a análise da seleção achou (a janela mostra antes de criar). */
export interface SelectionLayoutPlan {
  readonly slots: readonly {
    readonly role: LayoutSlotRole;
    readonly object: ObjectId;
    readonly tint?: LayoutSlot['tint'];
  }[];
  /** A caixa de fala tem fundo/contorno próprios: vira DUAS peças (Caixa + Texto). */
  readonly split: boolean;
  /** Objetos selecionados que entram como decoração (sem papel). */
  readonly decor: readonly ObjectId[];
  readonly typewriter: LayoutTypewriter | null;
  readonly entrances: number;
  /** Animações dos objetos que não viram máquina de escrever/entrada (ficam de fora do layout). */
  readonly skippedEffects: number;
}

const rgbOf = (c: Color | undefined): string | null => (c ? c.slice(0, 7).toUpperCase() : null);

function solidColor(fill: unknown): Color | undefined {
  const f = fill as { type?: string; color?: Color } | undefined;
  return f?.type === 'solid' ? f.color : undefined;
}

function textLength(o: ReadonlyObject): number {
  if (o.kind !== 'shape' || !o.text) return 0;
  let n = 0;
  for (const p of o.text.paragraphs) for (const r of p.runs) n += r.text.length;
  return n;
}

function hasVisibleBox(o: ReadonlyObject): boolean {
  if (o.kind !== 'shape') return false;
  const fill = o.fill as { type: string; color?: string };
  const filled = fill.type !== 'none' && !(fill.type === 'solid' && /^#[0-9A-F]{6}00$/i.test(fill.color ?? ''));
  return filled || !!o.line;
}

const isImageLike = (o: ReadonlyObject): boolean =>
  o.kind === 'image' || (o.kind === 'shape' && (o.fill as { type: string }).type === 'image');

const ARROW_PRESETS: ReadonlySet<string> = new Set([
  'triangle',
  'rightArrow',
  'notchedRightArrow',
  'chevron',
  'homePlate',
  'flowChartMerge',
  'downArrow',
]);

function isArrow(g: Geometry): boolean {
  return isPresetGeometry(g) && ARROW_PRESETS.has(g.preset);
}

function goesNext(o: ReadonlyObject): boolean {
  return (o.on?.click ?? []).some((a) => a.do === 'next');
}

/** Tira o item da lista (lista LOCAL da classificação, não do documento). */
function drop<T>(list: T[], o: T): void {
  const i = list.indexOf(o);
  if (i >= 0) list.copyWithin(i, i + 1).pop();
}

interface Classified {
  dialogue: ReadonlyObject | null;
  speaker: ReadonlyObject | null;
  portrait: ReadonlyObject | null;
  box: ReadonlyObject | null;
  advance: ReadonlyObject | null;
  decor: ReadonlyObject[];
}

/** Classifica a seleção pelos papéis (`role`, o "semelhante" da Fala v0, a forma e o lugar). */
function classify(doc: EditorDoc, slide: SlideId, objects: readonly ReadonlyObject[]): Classified {
  const parts = speechPartsOf(doc, slide);
  const has = (list: readonly ObjectId[], o: ReadonlyObject): boolean => list.includes(o.id);
  const out: Classified = { dialogue: null, speaker: null, portrait: null, box: null, advance: null, decor: [] };
  const rest: ReadonlyObject[] = [];
  for (const o of objects) {
    const t = o.kind === 'shape' && o.text ? o.text.role : undefined;
    if (!out.dialogue && o.kind === 'shape' && o.text && (t === 'dialogue' || has(parts.dialogue, o))) out.dialogue = o;
    else if (!out.speaker && o.kind === 'shape' && o.text && (t === 'speaker' || has(parts.speaker, o)))
      out.speaker = o;
    else if (!out.advance && (o.tags?.includes(ADVANCE_TAG) || has(parts.advance, o))) out.advance = o;
    else if (!out.portrait && (has(parts.icons, o) || (o.kind === 'image' && !isFullScreen(doc, o)))) out.portrait = o;
    else rest.push(o);
  }
  const texts = (): ReadonlyObject[] => rest.filter((o) => textLength(o) > 0);
  if (!out.dialogue) {
    const t = [...texts()].sort((a, b) => textLength(b) - textLength(a))[0];
    if (t && textLength(t) > 2) {
      out.dialogue = t;
      drop(rest, t);
    }
  }
  const small = (o: ReadonlyObject): boolean => o.w <= doc.project.stage.w * 0.1 && o.h <= doc.project.stage.h * 0.2;
  if (!out.advance) {
    const a = rest.find(
      (o) =>
        goesNext(o) ||
        (small(o) &&
          textLength(o) <= 2 &&
          (textLength(o) > 0 || (o.kind === 'shape' && isArrow(o.geometry as Geometry)))),
    );
    if (a) {
      out.advance = a;
      drop(rest, a);
    }
  }
  if (!out.speaker) {
    const s = texts()
      .filter((o) => textLength(o) <= 24)
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (s) {
      out.speaker = s;
      drop(rest, s);
    }
  }
  if (!out.portrait) {
    const p = rest.find((o) => isImageLike(o) && !isFullScreen(doc, o));
    if (p) {
      out.portrait = p;
      drop(rest, p);
    }
  }
  if (out.dialogue) {
    const d = out.dialogue;
    const cx = d.x + d.w / 2;
    const cy = d.y + d.h / 2;
    const b = rest
      .filter(
        (o) => textLength(o) === 0 && !isImageLike(o) && o.x <= cx && o.x + o.w >= cx && o.y <= cy && o.y + o.h >= cy,
      )
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (b) {
      out.box = b;
      drop(rest, b);
    }
  }
  out.decor = rest;
  return out;
}

function isFullScreen(doc: EditorDoc, o: ReadonlyObject): boolean {
  return o.w >= doc.project.stage.w * 0.9 && o.h >= doc.project.stage.h * 0.9;
}

/** Tinta pela cor de quem fala no slide (contorno/preenchimento/texto iguais à cor do personagem). */
function tintOf(o: ReadonlyObject | null, color: string | null): LayoutSlot['tint'] | undefined {
  if (!o || !color) return undefined;
  if (
    (o.kind === 'shape' || o.kind === 'image' || o.kind === 'media') &&
    o.line &&
    rgbOf(solidColor(o.line.fill)) === color
  )
    return 'line';
  if (o.kind === 'shape' && rgbOf(solidColor(o.fill)) === color) return 'fill';
  if (o.kind === 'shape' && o.text && rgbOf(o.text.paragraphs[0]?.runs[0]?.color) === color) return 'text';
  return undefined;
}

/** Estilo de um trecho (sem texto, link nem campo). */
function runStyleOf(r: Run): RunStyle {
  const { text: _t, link: _l, field: _f, ...style } = r;
  return style;
}

/** Corpo modelo: um trecho com o estilo do 1º trecho (o texto do slide não vai para o layout). */
function templateBody(body: TextBody, placeholder: string): TextBody {
  const p0 = body.paragraphs[0];
  const r0 = p0?.runs[0];
  const { role: _r, ...rest } = body;
  if (!p0) return { ...rest, paragraphs: [{ runs: [] }] };
  const { runs: _runs, ...para } = p0;
  const style = r0 ? runStyleOf(r0 as Run) : (p0.endStyle ?? { font: 'Arial', size: 18, color: '#000000' });
  return { ...rest, paragraphs: [{ ...para, runs: [{ ...style, text: placeholder }] }] };
}

/**
 * Cópia do objeto para o layout: ID novo, posição no MUNDO (filho de grupo vira objeto do topo); os
 * filhos de um grupo ganham IDs do layout também (`nextId`).
 */
function toLayoutObject(
  doc: EditorDoc,
  slide: SlideId,
  o: ReadonlyObject,
  id: ObjectId,
  nextId: () => ObjectId,
): SceneObject {
  const chain = chainOf(doc, slide, o.id);
  const plain = clone(o) as SceneObject & { identity?: string; aliases?: string[]; raster?: unknown };
  delete plain.identity;
  delete plain.aliases;
  if (plain.kind === 'shape' || plain.kind === 'group') delete (plain as { raster?: unknown }).raster;
  const out = { ...plain, id } as SceneObject;
  if (chain && chain.length > 1) {
    const b = worldBounds(chain as SceneObject[]);
    out.x = b.x;
    out.y = b.y;
    out.w = b.w;
    out.h = b.h;
  }
  if (out.kind === 'group') {
    // IDs dos filhos também no espaço do layout
    const renum = (list: readonly SceneObject[]): SceneObject[] =>
      list.map((c) => {
        const next = { ...c, id: nextId() } as SceneObject;
        return next.kind === 'group' ? ({ ...next, children: renum(next.children) } as SceneObject) : next;
      });
    return { ...out, children: renum(out.children) } as SceneObject;
  }
  return out;
}

/** O 1º grupo automático da timeline CRUA (o que vira máquina de escrever/entradas). */
function firstAutoEffects(raw: Slide): readonly Effect[] {
  const g = raw.timeline?.main[0];
  return g && g.trigger === 'auto' ? g.effects : [];
}

const stripEffect = (e: Effect): LayoutEffect => {
  const { id: _i, target: _t, start: _s, delay: _d, iterate: _it, ...rest } = e;
  return clone(rest);
};

const isAppearOnly = (e: Effect): boolean =>
  e.behaviors.length === 1 &&
  e.behaviors[0]?.type === 'set' &&
  (e.behaviors[0] as { attr?: string }).attr === 'style.visibility';

interface AnimationPlan {
  typewriter: LayoutTypewriter | null;
  entrances: { from: ObjectId; after: 'start' | 'text'; delayMs: number; effect: LayoutEffect }[];
  skipped: number;
}

/** As animações do slide que miram os objetos escolhidos → máquina de escrever + entradas. */
function animationPlan(
  doc: EditorDoc,
  slide: SlideId,
  picked: ReadonlySet<ObjectId>,
  dialogue: ObjectId | null,
): AnimationPlan {
  const raw = rawSlide(doc, slide) as Slide;
  const view = resolvedOf(doc, slide)?.slide ?? raw;
  const all = [
    ...(raw.timeline?.main ?? []).flatMap((g) => g.effects),
    ...(raw.timeline?.interactive ?? []).flatMap((q) => q.groups.flatMap((g) => g.effects)),
  ].filter((e) => picked.has(e.target.object));
  const first = new Set(firstAutoEffects(raw));
  const out: AnimationPlan = { typewriter: null, entrances: [], skipped: 0 };
  const span = spanFor({ ...view, timeline: raw.timeline } as Slide);
  let textEnd = 0;
  const tw = all.find(
    (e) => first.has(e) && e.target.object === dialogue && e.iterate?.type === 'letter' && e.class === 'entr',
  );
  if (tw?.iterate) {
    const natural = effectNaturalDuration(tw.behaviors);
    const interval = 'ms' in tw.iterate.interval ? tw.iterate.interval.ms : tw.iterate.interval.fraction * natural;
    const letterMs = Math.max(1, Math.round(interval * 1000) / 1000);
    const t: LayoutTypewriter = { letterMs };
    if (!isAppearOnly(tw)) t.custom = stripEffect(tw);
    if (tw.delay > 0) t.delayMs = tw.delay;
    out.typewriter = t;
    textEnd = tw.delay + span(tw);
  }
  for (const e of all) {
    if (e === tw) continue;
    if (!first.has(e) || e.class !== 'entr' || e.target.paragraphs || e.target.chars || e.iterate) {
      out.skipped++;
      continue;
    }
    if (out.entrances.some((x) => x.from === e.target.object)) {
      out.skipped++;
      continue;
    }
    const afterText = tw !== undefined && e.delay + 1 >= textEnd && e.start !== 'with';
    out.entrances.push({
      from: e.target.object,
      after: afterText ? 'text' : 'start',
      delayMs: Math.max(0, Math.round(afterText ? e.delay - textEnd : e.delay)),
      effect: stripEffect(e),
    });
  }
  return out;
}

/** Os objetos (do slide visto) que existem, na ordem pedida. */
function readAll(doc: EditorDoc, slide: SlideId, ids: readonly ObjectId[]): ReadonlyObject[] {
  const out: ReadonlyObject[] = [];
  for (const id of ids) {
    const o = readObject(doc, slide, id);
    if (o) out.push(o);
  }
  return out;
}

/** Os objetos escolhidos que existem, na ORDEM DE DESENHO do slide (a janela e o comando usam a mesma). */
function pickedInOrder(doc: EditorDoc, slide: SlideId, ids: readonly ObjectId[]): ReadonlyObject[] {
  const order = new Map<ObjectId, number>();
  walkObjects(doc, slide, (o) => order.set(o.id, order.size));
  return readAll(doc, slide, ids).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/** A análise (sem criar nada) — a janela "Criar layout a partir da seleção" mostra antes. */
export function planLayoutFromSelection(doc: EditorDoc, slide: SlideId, ids: readonly ObjectId[]): SelectionLayoutPlan {
  const objects = readAll(doc, slide, ids);
  const c = classify(doc, slide, objects);
  const color = rgbOf(currentSpeakerOf(doc, slide)?.color);
  const split = !!c.dialogue && !c.box && hasVisibleBox(c.dialogue);
  const slots: { role: LayoutSlotRole; object: ObjectId; tint?: LayoutSlot['tint'] }[] = [];
  const push = (role: LayoutSlotRole, o: ReadonlyObject | null, tint?: LayoutSlot['tint']): void => {
    if (o) slots.push({ role, object: o.id, ...(tint ? { tint } : {}) });
  };
  push('dialogue', c.dialogue, split ? undefined : tintOf(c.dialogue, color));
  if (split) push('box', c.dialogue, tintOf(c.dialogue, color));
  else push('box', c.box, tintOf(c.box, color));
  push('speaker', c.speaker, tintOf(c.speaker, color));
  push('portrait', c.portrait);
  push('advance', c.advance, tintOf(c.advance, color));
  const anim = animationPlan(doc, slide, new Set(objects.map((o) => o.id)), c.dialogue?.id ?? null);
  return {
    slots,
    split,
    decor: c.decor.map((o) => o.id),
    typewriter: anim.typewriter,
    entrances: anim.entrances.length,
    skippedEffects: anim.skipped,
  };
}

/** Texto de um corpo como trechos (os parágrafos viram `\n`). */
function flatRuns(body: TextBody | undefined): Run[] {
  const out: Run[] = [];
  (body?.paragraphs ?? []).forEach((p, i) => {
    if (i > 0 && out.length) {
      const last = out[out.length - 1] as Run;
      out[out.length - 1] = { ...last, text: `${last.text}\n` };
    }
    out.push(...p.runs);
  });
  return out;
}

const plainOf = (body: TextBody | undefined): string =>
  (body?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');

/**
 * **Criar layout a partir da seleção**: caixa + nome + ▶ (+ retrato, + tecla/ícone) selecionados viram um
 * layout com as vagas pelo papel (`role`, senão o "semelhante" da Fala v0, senão a forma e o lugar), a
 * tinta pela cor de quem fala, e as animações da timeline do slide que miram esses objetos viram a
 * máquina de escrever (efeito por letra na fala) e as entradas (as outras, depois do começo ou do fim do
 * texto). A caixa de fala com fundo/contorno vira DUAS peças (Caixa com a tinta + Texto). Com `apply`, o
 * slide (ou a sequência de falas com a mesma caixa) passa a usar o layout: os objetos do kit saem (com as
 * animações deles), a fala vira `line` (trechos com ênfase, falante pelo nome/cor). As falas VINCULADAS que
 * herdam a caixa de uma base (a Nova Fala da V02 num projeto sem layout — PLANO_F5 regra 8) passam JUNTO com
 * ela no MESMO comando, cada uma com a SUA fala (`applyPlan`/`convertUnit`); kit numa fala vinculada = a
 * família da base dela. Slides que já são da camada de VN, base com uma fala que já é, ou kit citado pelo mundo
 * ficam como estavam (a barra diz quais e por quê; a janela conta pelo MESMO plano — `layoutApplyPlan`).
 * Aplicar exige o projeto inteiro carregado.
 */
export const layoutFromSelection = defineCommand<LayoutFromSelectionArgs>({
  id: 'layout.fromSelection',
  label: 'Criar layout a partir da seleção',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    placeOrThrow(base, args.slide);
    const objects = readAll(base, args.slide, args.ids);
    if (!objects.length) throw new CommandError('Selecione a caixa de fala (e o nome, o ▶…) no slide.');
    const c = classify(base, args.slide, objects);
    if (!c.dialogue) throw new CommandError('Nenhum dos objetos escolhidos tem texto para ser a caixa de fala.');
    const plan = planLayoutFromSelection(base, args.slide, args.ids);
    const id = args.id ?? newLayoutId(base.project, args.name ?? 'fala');
    if (layoutsOf(base.project).some((l) => l.id === id)) throw new CommandError(`Já existe um layout ${id}.`);
    if ((args.apply ?? 'none') !== 'none') {
      requireAllLoaded(base, 'aplicar o layout (falas de seções ainda não lidas podem herdar destes slides)');
    }
    const picked = pickedInOrder(base, args.slide, args.ids);
    let n = 0;
    const nextId = (): ObjectId => objectIdOf(id, ++n);
    const idMap = new Map<ObjectId, ObjectId>();
    const out: SceneObject[] = [];
    let textId: ObjectId | null = null;
    for (const o of picked) {
      const nid = nextId();
      idMap.set(o.id, nid);
      let lo = toLayoutObject(base, args.slide, o, nid, nextId);
      if (o.id === c.dialogue.id && lo.kind === 'shape' && lo.text) {
        const body = templateBody(lo.text, 'Texto da fala');
        if (plan.split) {
          const { text: _t, ...boxOnly } = lo;
          out.push({ ...boxOnly, name: o.name || 'Caixa' } as SceneObject);
          textId = nextId();
          out.push({
            id: textId,
            name: 'Texto',
            kind: 'shape',
            x: lo.x,
            y: lo.y,
            w: lo.w,
            h: lo.h,
            ...(lo.rot ? { rot: lo.rot } : {}),
            geometry: { preset: 'rect' },
            fill: { type: 'none' },
            text: body,
          });
          continue;
        }
        lo = { ...lo, text: body };
        textId = nid;
      } else if (c.speaker && o.id === c.speaker.id && lo.kind === 'shape' && lo.text) {
        lo = { ...lo, text: templateBody(lo.text, 'Nome') };
      }
      out.push(lo);
    }
    const slots: LayoutSlot[] = plan.slots.map((s) => {
      const object = s.role === 'dialogue' ? (textId as ObjectId) : (idMap.get(s.object) as ObjectId);
      return { role: s.role, object, ...(s.tint ? { tint: s.tint } : {}) };
    });
    const anim = animationPlan(base, args.slide, new Set(objects.map((o) => o.id)), c.dialogue.id);
    const entrances: LayoutEntrance[] = [];
    for (const e of anim.entrances) {
      const object = e.from === c.dialogue.id ? (textId as ObjectId) : idMap.get(e.from);
      if (!object) continue;
      entrances.push({
        object,
        effect: e.effect,
        ...(e.after === 'text' ? { after: 'text' as const } : {}),
        ...(e.delayMs ? { delayMs: e.delayMs } : {}),
      });
    }
    const name = uniqueName(base.project, args.name?.trim() || 'Fala');
    const layout: LayoutDef = { id, name, behavior: 'adv', objects: out, slots };
    if (anim.typewriter) layout.typewriter = anim.typewriter;
    if (entrances.length) layout.entrances = entrances;
    appendLayout(draft, layout);
    addFonts(draft, fontsFor(base.project, layout));

    const mode = args.apply ?? 'none';
    const textTint = plan.slots.some((s) => s.role === 'dialogue' && s.tint === 'text');
    let application: ApplyPlan | null = null;
    let silent = 0;
    if (mode !== 'none') {
      application = applyPlan(base, args.slide, picked, mode);
      // objeto escolhido (no slide da seleção) → as peças do layout que ele virou
      const pieces = new Map<ObjectId, ObjectId[]>();
      for (const [from, to] of idMap) pieces.set(from, [to]);
      if (plan.split && textId) pieces.get(c.dialogue.id)?.push(textId);
      for (const u of application.units)
        silent += convertUnit(draft, ctx, base, u, { layout: id, textTint, c, pieces });
    }
    const what = slots.map((s) => ROLE_NAMES[s.role]).join(', ');
    const parts = [`Layout "${name}" criado com ${slots.length === 1 ? '1 vaga' : `${slots.length} vagas`} (${what})`];
    if (anim.typewriter) parts.push('máquina de escrever');
    if (entrances.length) parts.push(entrances.length === 1 ? '1 entrada' : `${entrances.length} entradas`);
    let msg = `${parts.join(', ')}.`;
    if (anim.skipped)
      msg += ` ${anim.skipped === 1 ? '1 animação' : `${anim.skipped} animações`} desses objetos não ${anim.skipped === 1 ? 'é entrada e ficou' : 'são entradas e ficaram'} de fora.`;
    if (application) {
      const n = application.slides.length;
      msg += ` Aplicado a ${n === 1 ? '1 slide' : `${n} slides`}`;
      if (application.linked) {
        msg += `, inclusive ${application.linked === 1 ? '1 fala vinculada que herda' : `${application.linked} falas vinculadas que herdam`} a caixa (cada uma com a sua fala; Ctrl+Z desfaz)`;
      }
      msg += '.';
      if (silent) {
        msg += ` ${silent === 1 ? '1 deles não tinha fala própria (um passo) e ficou' : `${silent} deles não tinham fala própria (passos) e ficaram`} sem a caixa, como um passo da camada de VN.`;
      }
      const skipped = application.skipped.map(
        (s) => `slide ${placeOf(base.project, s.slide)?.number ?? s.slide}: ${s.why}`,
      );
      if (skipped.length)
        msg += ` Ficaram como estavam: ${skipped.slice(0, 4).join('; ')}${skipped.length > 4 ? `; e mais ${skipped.length - 4}` : ''}.`;
    }
    // W17 (erick-11): "criado" é CONFIRMAÇÃO (ícone de informação); com algo deixado de fora, aviso
    const leftOut = anim.skipped > 0 || silent > 0 || (application?.skipped.length ?? 0) > 0;
    if (leftOut) ctx.warn(msg);
    else ctx.info(msg);
  },
});

/**
 * O que "Aplicar a este slide" / "Aplicar à sequência" da janela faria (sem gravar): os slides que
 * MUDAM (as bases e TODAS as falas vinculadas a elas, que mudam junto), quantos deles são essas falas
 * vinculadas, e os que ficam como estão com o motivo. O comando usa o MESMO plano (a janela e a barra
 * dizem o mesmo número).
 */
export interface LayoutApplyPlan {
  /** Os slides que passam ao layout, na ordem da faixa. */
  readonly slides: readonly SlideId[];
  /** Quantos deles são falas vinculadas que mudam junto com a base (a caixa é da base). */
  readonly linked: number;
  /** Os que ficam como estão, com o motivo. */
  readonly skipped: readonly { readonly slide: SlideId; readonly why: string }[];
}

export function layoutApplyPlan(
  doc: EditorDoc,
  slide: SlideId,
  ids: readonly ObjectId[],
  mode: 'slide' | 'sequence',
): LayoutApplyPlan {
  const picked = pickedInOrder(doc, slide, ids);
  if (!picked.length) return { slides: [], linked: 0, skipped: [] };
  return applyPlan(doc, slide, picked, mode);
}

/** Os slides que "Aplicar à sequência" passaria ao layout (a janela mostra quantos), na ordem da faixa. */
export function layoutSequence(doc: EditorDoc, slide: SlideId, ids: readonly ObjectId[]): SlideId[] {
  return [...layoutApplyPlan(doc, slide, ids, 'sequence').slides];
}

/** Alvos do MUNDO em todo o documento carregado (memo pela versão de `doc.slides`). */
const worldMemo = new WeakMap<object, Set<string>>();
function worldTargetsOf(doc: EditorDoc): Set<string> {
  let s = worldMemo.get(doc.slides);
  if (!s) {
    const t = { objects: new Set<ObjectId>(), identities: new Set<string>() };
    for (const slide of Object.values(doc.slides)) collectWorldTargets(slide, t);
    for (const l of layoutsOf(doc.project)) collectLayoutWorldTargets(l, t);
    s = new Set([...t.objects, ...t.identities]);
    worldMemo.set(doc.slides, s);
  }
  return s;
}

/**
 * A SEQUÊNCIA de `slide`: ele e os vizinhos CONTÍGUOS na faixa (mesma seção) em que todos os objetos
 * escolhidos têm um "semelhante" (o kit de fala copiado de slide em slide). Devolve slide → (objeto
 * escolhido → o semelhante dele no slide).
 */
function sequenceOf(
  doc: EditorDoc,
  slide: SlideId,
  picked: readonly ReadonlyObject[],
): Map<SlideId, Map<ObjectId, ObjectId>> {
  const place = placeOf(doc.project, slide);
  const out = new Map<SlideId, Map<ObjectId, ObjectId>>();
  if (!place) return out;
  const list = doc.project.chapters[place.ci]?.sections[place.si]?.slides ?? [];
  const probes = picked.map((o) => ({ id: o.id, probe: probeOf(doc, { slide, id: o.id }) }));
  const match = (s: SlideId): Map<ObjectId, ObjectId> | null => {
    if (s === slide) return new Map(picked.map((o) => [o.id, o.id] as const));
    if (!doc.slides[s]) return null;
    const m = new Map<ObjectId, ObjectId>();
    const used = new Set<ObjectId>();
    for (const { id, probe } of probes) {
      if (!probe) return null;
      const hit = similarInSlide(doc, s, probe).find((x) => !used.has(x));
      if (!hit) return null;
      used.add(hit);
      m.set(id, hit);
    }
    return m;
  };
  const at = list.indexOf(slide);
  out.set(slide, match(slide) as Map<ObjectId, ObjectId>);
  for (let i = at + 1; i < list.length; i++) {
    const m = match(list[i] as SlideId);
    if (!m) break;
    out.set(list[i] as SlideId, m);
  }
  const before: [SlideId, Map<ObjectId, ObjectId>][] = [];
  for (let i = at - 1; i >= 0; i--) {
    const m = match(list[i] as SlideId);
    if (!m) break;
    before.unshift([list[i] as SlideId, m]);
  }
  return new Map([...before, ...out]);
}

/** Uma BASE (ou slide comum) que passa ao layout junto com TODA a família que herda dela, no MESMO comando. */
interface ApplyUnit {
  /** O slide que DEFINE o kit (os objetos saem dele; ele grava `layout` e a fala dele). */
  readonly root: SlideId;
  /** Objeto escolhido (no slide da seleção) → o objeto do kit no `root`. */
  readonly map: ReadonlyMap<ObjectId, ObjectId>;
  /** Todos os que herdam do `root` (`dependentsOf`): cada um grava a SUA fala. */
  readonly family: readonly SlideId[];
}

interface ApplyPlan extends LayoutApplyPlan {
  readonly units: readonly ApplyUnit[];
}

interface Refusal {
  readonly why: string;
}

const VN_ALREADY = 'já é uma fala da camada de VN (com fala ou layout)';

/** Layout da cadeia de um slide do documento (`null` = nenhum). */
const chainLayoutOf = (doc: EditorDoc, id: SlideId): LayoutId | null => layoutOfChain((x) => doc.slides[x], id);

/**
 * Quem DEFINE o kit escolhido no slide `t`: ele mesmo (Fala v0 comum, ou a base) ou a base de onde a fala
 * vinculada o herda — passar uma fala vinculada ao layout é passar a família da base dela (a caixa é UMA
 * só, a da base).
 */
function kitOwner(doc: EditorDoc, t: SlideId, map: ReadonlyMap<ObjectId, ObjectId>): { root: SlideId } | Refusal {
  const raw = doc.slides[t];
  if (!raw) return { why: 'ainda carregando' };
  if (raw.line || raw.layout !== undefined || chainLayoutOf(doc, t) !== null) return { why: VN_ALREADY };
  // pelo slide VISTO: herdado = de quem o define; senão (e fora do layout) é do próprio slide
  const r = resolvedOf(doc, t);
  if (!r) return { why: 'ainda carregando' };
  let root: SlideId | null = null;
  for (const k of map.values()) {
    const inh = r.inherited.get(k);
    const from = inh ? inh.from : !r.layoutObjects.has(k) && readObject(doc, t, k) ? t : undefined;
    if (!from) return { why: 'objeto do kit não encontrado' };
    if (root !== null && root !== from) {
      return { why: 'a caixa, o nome e o ▶ vêm de slides diferentes (desvincule antes)' };
    }
    root = from;
  }
  return root === null ? { why: 'objeto do kit não encontrado' } : { root };
}

/** A unidade que passa ao layout a partir da raiz (com a família inteira) — ou o motivo de ficar como está. */
function unitAt(
  doc: EditorDoc,
  root: SlideId,
  map: ReadonlyMap<ObjectId, ObjectId>,
  world: ReadonlySet<string>,
): ApplyUnit | Refusal {
  const raw = doc.slides[root];
  if (!raw) return { why: 'a base ainda está carregando' };
  if (raw.line || raw.layout !== undefined || chainLayoutOf(doc, root) !== null) return { why: VN_ALREADY };
  for (const k of map.values()) {
    const o = readObject(doc, root, k);
    if (!o) return { why: 'objeto do kit não encontrado' };
    if (world.has(k) || (o.identity !== undefined && world.has(o.identity))) {
      return { why: `"${o.name || k}" é usado por uma ação do jogo (mostrar/ocultar/texto)` };
    }
  }
  const family = dependentsOf(doc, root);
  const vn = family.find((d) => {
    const s = doc.slides[d];
    return !s || s.line !== undefined || s.layout !== undefined;
  });
  if (vn !== undefined) {
    const n = family.length;
    return {
      why: `é a base de ${n === 1 ? '1 fala vinculada' : `${n} falas vinculadas`} e o slide ${placeOf(doc.project, vn)?.number ?? vn} já é da camada de VN (troque o layout dele ou desvincule antes)`,
    };
  }
  return { root, map, family };
}

/**
 * O plano de "Aplicar a este slide" / "Aplicar à sequência" (a janela conta por ele; o comando aplica o
 * MESMO): cada alvo vira a unidade da raiz que define o kit dele — a base e TODAS as falas vinculadas a
 * ela mudam juntas (tirar a caixa da base sem passar a fala delas ao layout apagaria o texto de todas).
 */
function applyPlan(
  doc: EditorDoc,
  slide: SlideId,
  picked: readonly ReadonlyObject[],
  mode: 'slide' | 'sequence',
): ApplyPlan {
  const targets =
    mode === 'sequence'
      ? sequenceOf(doc, slide, picked)
      : new Map([[slide, new Map(picked.map((o) => [o.id, o.id] as const))]]);
  const world = worldTargetsOf(doc);
  const units: ApplyUnit[] = [];
  const skipped: { slide: SlideId; why: string }[] = [];
  const decided = new Set<SlideId>(); // raízes já decididas (unidade ou recusa)
  const claimed = new Set<SlideId>(); // os slides que mudam
  for (const [t, map] of targets) {
    const owner = kitOwner(doc, t, map);
    if ('why' in owner) {
      skipped.push({ slide: t, why: owner.why });
      continue;
    }
    if (decided.has(owner.root)) continue; // a mesma família (já contada, ou já recusada uma vez)
    decided.add(owner.root);
    const unit = unitAt(doc, owner.root, map, world);
    if ('why' in unit) {
      skipped.push({ slide: owner.root, why: unit.why });
      continue;
    }
    if (claimed.has(unit.root) || unit.family.some((d) => claimed.has(d))) {
      skipped.push({ slide: unit.root, why: 'a caixa é de outra família desta sequência (desvincule antes)' });
      continue;
    }
    units.push(unit);
    claimed.add(unit.root);
    for (const d of unit.family) claimed.add(d);
  }
  const pos = new Map(orderedSlideIds(doc.project).map((id, i) => [id, i] as const));
  const slides = [...claimed].sort((a, b) => (pos.get(a) ?? 0) - (pos.get(b) ?? 0));
  return { units, slides, linked: units.reduce((n, u) => n + u.family.length, 0), skipped };
}

/** A fala que o slide MOSTRA na caixa do kit: texto → trechos com ênfase; falante pela etiqueta/cor. */
function lineOf(
  doc: EditorDoc,
  slide: SlideId,
  dialogue: ObjectId | undefined,
  speaker: ObjectId | undefined,
  textTint: boolean,
): NonNullable<Slide['line']> {
  const d = dialogue ? readObject(doc, slide, dialogue) : null;
  const tpl = d && d.kind === 'shape' && d.text ? d.text.paragraphs[0]?.runs[0] : undefined;
  const ch: Character | null = currentSpeakerOf(doc, slide);
  // vaga com a tinta no TEXTO: a cor de quem fala não é ênfase (o resolvedor pinta de novo)
  const tintText = textTint ? ch?.color : undefined;
  const runs: LineRun[] =
    d && d.kind === 'shape' && d.text
      ? lineRunsFromText(flatRuns(d.text as TextBody), tpl ? runStyleOf(tpl as Run) : undefined, tintText)
      : [];
  const line: NonNullable<Slide['line']> = { runs };
  const label = speaker ? readObject(doc, slide, speaker) : null;
  const labelText = label && label.kind === 'shape' && label.text ? plainOf(label.text as TextBody).trim() : '';
  if (ch) {
    line.speaker = ch.id;
    if (labelText && labelText.toLowerCase() !== ch.name.trim().toLowerCase()) line.name = labelText;
  } else if (labelText) line.name = labelText;
  return line;
}

/** Chaves de pose/visibilidade que uma fala vinculada sobrescrevia no kit e passam às peças do layout. */
const POSE_KEYS = ['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'hidden'] as const;

interface ConvertOptions {
  readonly layout: LayoutId;
  readonly textTint: boolean;
  readonly c: Classified;
  /** Objeto escolhido (no slide da seleção) → as peças do layout que ele virou. */
  readonly pieces: ReadonlyMap<ObjectId, readonly ObjectId[]>;
}

/**
 * Passa uma unidade ao layout novo: os objetos do kit saem da RAIZ (com as animações — e, nos que herdam,
 * as sobrescritas, remoções e animações deles, pelo `removeObjectsIn` da V02), a raiz grava `layout` e a
 * fala dela, e CADA fala vinculada grava a SUA fala (o texto que mostrava pela sobrescrita da caixa —
 * "até alguém criar um layout", PLANO_F5 regra 8); a pose/visibilidade própria do kit numa fala vira
 * sobrescrita (ou remoção) das peças do layout. Vinculado sem fala própria (um passo de movimento) fica
 * sem `line`: as vagas somem, como num passo da camada de VN. Devolve quantos ficaram sem fala.
 */
function convertUnit(draft: DraftDoc, ctx: ApplyContext, base: EditorDoc, u: ApplyUnit, o: ConvertOptions): number {
  const kit = [...u.map.values()];
  const dialogue = o.c.dialogue ? u.map.get(o.c.dialogue.id) : undefined;
  const speaker = o.c.speaker ? u.map.get(o.c.speaker.id) : undefined;
  const toLayout = new Map<ObjectId, readonly ObjectId[]>();
  for (const [p, k] of u.map) toLayout.set(k, o.pieces.get(p) ?? []);
  // tudo lido no documento de ANTES (o kit ainda está no palco de cada um)
  const rootLine = lineOf(base, u.root, dialogue, speaker, o.textTint);
  const family = u.family.map((d) => {
    const raw = base.slides[d] as Slide;
    const shown = dialogue ? readObject(base, d, dialogue) : null;
    const own = dialogue ? raw.overrides?.[dialogue]?.text : undefined;
    const speaks = !!shown && !shown.hidden && own !== undefined && own !== null;
    const overrides: Record<ObjectId, ObjectOverride> = {};
    const removed: ObjectId[] = [];
    for (const [k, pieces] of toLayout) {
      const ov = raw.overrides?.[k];
      if (ov) {
        const pose: Record<string, unknown> = {};
        for (const key of POSE_KEYS) if (ov[key] !== undefined) pose[key] = ov[key];
        if (Object.keys(pose).length) for (const p of pieces) overrides[p] = clone(pose) as ObjectOverride;
      }
      if (raw.removed?.includes(k)) removed.push(...pieces);
    }
    return { id: d, line: speaks ? lineOf(base, d, dialogue, speaker, o.textTint) : null, overrides, removed };
  });
  deleteObjects.apply(draft, { slide: u.root, ids: kit }, ctx);
  const s = draft.slides[u.root] as Draft<Slide>;
  s.layout = o.layout;
  s.line = rootLine;
  if (!s.kind) s.kind = 'dialogue';
  let silent = 0;
  for (const f of family) {
    const ds = draft.slides[f.id] as Draft<Slide>;
    if (f.line) {
      ds.line = f.line;
      if (!ds.kind) ds.kind = 'dialogue';
    } else silent++;
    if (Object.keys(f.overrides).length) {
      ds.overrides = { ...(ds.overrides ? snap(ds.overrides as Slide['overrides']) : {}), ...f.overrides };
    }
    if (f.removed.length) ds.removed = [...(ds.removed ? snap(ds.removed as ObjectId[]) : []), ...f.removed];
  }
  return silent;
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (`test/doc-contract.test.ts`)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  // só o `project.json` muda (layouts e fontes): valem no projeto do contrato
  'layout.create': () => [{}, { model: 'retrato-tecla' }, { model: 'conversa', id: 'chat' }],
  // pedem um layout que o projeto do contrato não tem (o `layout.create` acima é outro comando):
  // test/layouts-commands.test.ts confere cada um (válido + íntegro + desfazer igual)
  'layout.rename': 'skip',
  'layout.duplicate': 'skip',
  'layout.delete': 'skip',
  'layout.behavior': 'skip',
  'layout.slot': 'skip',
  'layout.typewriter': 'skip',
  'layout.entrances': 'skip',
  'layout.chat': 'skip',
  'layout.patchObject': 'skip',
  'layout.insertObject': 'skip',
  'layout.removeObjects': 'skip',
  // gravam `layout`/`line` no slide: a guarda do contrato (sem `{ f5: 'accept' }`) recusaria
  'slide.setLayout': 'skip',
  'slide.newWithLayout': 'skip',
  'layout.newLineInScene': 'skip',
  'layout.fromSelection': (f) => [{ slide: f.slide, ids: [f.shape] }],
};

/** IDs de objetos válidos (para a janela conferir antes de despachar). */
export function isLayoutObjectId(id: string): boolean {
  return isObjectId(id) && layoutOfObject(id) !== null;
}
