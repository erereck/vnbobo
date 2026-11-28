/**
 * **Ponto de save** (dono: L07 — F6_DESENHO §D6): a "lixeira" do JANTAR (o save point, como as estrelas do Undertale)
 * — tocar no objeto ABRE A TELA DE SALVAR (`save { label }` sem slot: o seletor de slots do player) ou SALVA DIRETO +
 * aviso (`save { slot: 'quick', label }` + `message`), com o NOME DO LOCAL ("Parque" — `SaveAction.label`, F6) e,
 * opcional, um RESUMO da história até ali (mensagem antes de salvar) e um `checkpoint` (Tentar de novo volta aqui).
 * PURO.
 *
 * A raiz é o próprio objeto: o selecionado (a imagem da lixeira, um grupo — vira o componente no lugar, sem mudar a
 * imagem nem a posição) ou um botão novo "Salvar". Relido do clique da raiz: o modo, o nome do local, o resumo e o
 * checkpoint — também no objeto que JÁ salvava antes de virar componente (o formulário abre com o que ele fazia).
 *
 * O clique que o objeto já tinha não some: as ações do Ponto de save (save, `menu save`, checkpoint, o resumo antes
 * do save, o aviso "Jogo salvo" depois do save rápido) são trocadas pelas do formulário NO LUGAR delas; as outras
 * (somar ponto, tocar um som…) ficam; só a ida a outro slide sai (o objeto passa a salvar, não a levar) — com aviso,
 * como o gatilho do Game over.
 */
import type { Action, Color, MessageAction, SaveAction, SceneObject } from '@vnbobo/format';
import { hasNavigation } from '../../doc/commands/actions.ts';
import type { ReadonlyObject } from '../../doc/slide-view.ts';
import { readObject } from '../../doc/slide-view.ts';
import { slideName } from '../../thumbnails/names.ts';
import { placeOf } from '../../doc/model.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  button,
  COLORS,
  fillColorOf,
  paramOf,
  plain,
  plainText,
  rootMark,
  ROOT_REF,
  textColorOf,
} from '../form/kit.ts';

export const SAVEPOINT_TYPE = 'savepoint';
export const SAVEPOINT_VERSION = 1;

/** Começo do aviso do save rápido (o gerador escreve "Jogo salvo: Parque"). */
const SAVED_NOTICE = 'Jogo salvo';

export interface SavePointValue {
  /** `menu` = abre a tela de salvar (o jogador escolhe o slot); `quick` = salva direto e avisa. */
  mode: 'menu' | 'quick';
  /** Nome do local no slot ("Parque"). */
  label: string;
  /** Resumo da história até ali (aparece antes de salvar); vazio = nenhum. */
  summary: string;
  /** Marca um checkpoint ("Tentar de novo" volta para cá). */
  checkpoint: boolean;
  /** O componente é um botão "Salvar" criado por ele (sem objeto selecionado) — o texto e as cores valem. */
  button: boolean;
  /** Botão: o texto e as cores. */
  text: string;
  fill: Color;
  textColor: Color;
}

/** O objeto selecionado (um só, que não é componente) vira o Ponto de save; `null` = botão novo. */
export function savePointTarget(ctx: ComponentContext): string | null {
  if (ctx.selected.length !== 1) return null;
  const id = ctx.selected[0] as string;
  const o = plain(readObject(ctx.doc, ctx.slide, id));
  return o && !o.component ? id : null;
}

/** Nome do local sugerido: o nome do slide, senão o título da seção. */
function suggestLabel(ctx: ComponentContext): string {
  const name = slideName(ctx.doc, ctx.slide);
  if (name) return name;
  const place = placeOf(ctx.doc.project, ctx.slide);
  const ch = place ? ctx.doc.project.chapters.find((c) => c.id === place.chapter) : undefined;
  return ch?.sections.find((s) => s.id === place?.section)?.title ?? '';
}

// ---------------------------------------------------------------------------------------------
// O clique: o que é do Ponto de save, o que sai e o que fica
// ---------------------------------------------------------------------------------------------

/** As ações de um clique divididas: as do Ponto de save (`owned`) e as que saem (`dropped`, a navegação). */
interface ClickSplit {
  owned: Set<number>;
  dropped: Set<number>;
}

/** Ação de salvar do Ponto de save (o `save` ou o `menu save`, sem condição)? */
function isSaveAction(a: Action | undefined): boolean {
  return !!a && a.when === undefined && (a.do === 'save' || (a.do === 'menu' && a.menu === 'save'));
}

export function splitSaveClick(click: readonly Action[]): ClickSplit {
  const owned = new Set<number>();
  const dropped = new Set<number>();
  click.forEach((a, i) => {
    if (isSaveAction(a) || (a.do === 'checkpoint' && a.when === undefined)) owned.add(i);
    else if (hasNavigation(a)) dropped.add(i);
  });
  const at = click.findIndex(isSaveAction);
  if (at >= 0) {
    const before = click[at - 1];
    if (before?.do === 'message' && before.style === 'modal' && before.when === undefined) owned.add(at - 1);
    const save = click[at];
    const after = click[at + 1];
    if (
      save?.do === 'save' &&
      save.slot === 'quick' &&
      after?.do === 'message' &&
      (after.style ?? 'toast') === 'toast' &&
      after.when === undefined &&
      after.text.startsWith(SAVED_NOTICE)
    )
      owned.add(at + 1);
  }
  return { owned, dropped };
}

/** O modo, o nome do local, o resumo e o checkpoint de um clique (o que o objeto já fazia). */
function fromClick(click: readonly Action[]): Pick<SavePointValue, 'mode' | 'label' | 'summary' | 'checkpoint'> {
  const { owned } = splitSaveClick(click);
  const mine = click.filter((_, i) => owned.has(i));
  const save = mine.find((a): a is SaveAction => a.do === 'save');
  const summary = mine.find((a): a is MessageAction => a.do === 'message' && a.style === 'modal');
  return {
    mode: save?.slot === 'quick' ? 'quick' : 'menu',
    label: save?.label ?? '',
    summary: summary?.text ?? '',
    checkpoint: mine.some((a) => a.do === 'checkpoint'),
  };
}

/** As ações do Ponto de save (as do formulário). */
export function savePointActions(v: SavePointValue): Action[] {
  const out: Action[] = [];
  if (v.checkpoint) out.push({ do: 'checkpoint' });
  if (v.summary.trim()) out.push({ do: 'message', text: v.summary, style: 'modal' });
  const save: SaveAction = { do: 'save' };
  if (v.mode === 'quick') save.slot = 'quick';
  if (v.label.trim()) save.label = v.label.trim();
  out.push(save);
  if (v.mode === 'quick')
    out.push({
      do: 'message',
      text: v.label.trim() ? `${SAVED_NOTICE}: ${v.label.trim()}` : `${SAVED_NOTICE}.`,
      style: 'toast',
    });
  return out;
}

/**
 * O clique novo: o de antes com as ações do Ponto de save trocadas pelas do formulário (no lugar da 1ª delas; no fim,
 * se não havia) e sem a navegação; `dropped` = as que saíram.
 */
export function savePointClick(
  cur: readonly Action[],
  v: SavePointValue,
): { click: Action[]; dropped: readonly Action[] } {
  const actions = savePointActions(v);
  const { owned, dropped } = splitSaveClick(cur);
  const click: Action[] = [];
  let placed = false;
  cur.forEach((a, i) => {
    if (owned.has(i)) {
      if (!placed) click.push(...actions);
      placed = true;
    } else if (!dropped.has(i)) click.push(a);
  });
  if (!placed) click.push(...actions);
  return { click, dropped: cur.filter((_, i) => dropped.has(i)) };
}

/** O objeto (raiz ao reabrir, ou o selecionado) leva hoje a outro slide ao ser tocado? (aviso do formulário) */
export function savePointDropsNavigation(ctx: ComponentContext): boolean {
  const id = ctx.root ?? savePointTarget(ctx);
  const o = id ? plain(readObject(ctx.doc, ctx.slide, id)) : null;
  return splitSaveClick((o?.on?.click ?? []) as Action[]).dropped.size > 0;
}

// ---------------------------------------------------------------------------------------------
// ComponentDef
// ---------------------------------------------------------------------------------------------

export function createSavePoint(ctx: ComponentContext): SavePointValue {
  const target = savePointTarget(ctx);
  const value: SavePointValue = {
    mode: 'menu',
    label: suggestLabel(ctx),
    summary: '',
    checkpoint: false,
    button: !target,
    text: 'Salvar',
    fill: COLORS.button,
    textColor: COLORS.buttonText,
  };
  if (!target) return value;
  // o objeto que JÁ salvava (save rápido + aviso, um nome de local): o formulário abre com o que ele fazia
  const had = fromClick((plain(readObject(ctx.doc, ctx.slide, target))?.on?.click ?? []) as Action[]);
  return { ...value, ...had, label: had.label || value.label };
}

export function readSavePoint(_ctx: ComponentContext, root: ReadonlyObject): SavePointValue {
  const o = plain(root) as SceneObject;
  return {
    ...fromClick((o.on?.click ?? []) as Action[]),
    button: paramOf(root, 'button', false),
    text: plainText(root) || 'Salvar',
    fill: fillColorOf(root) ?? COLORS.button,
    textColor: textColorOf(root) ?? COLORS.buttonText,
  };
}

export function savePointProblem(_ctx: ComponentContext, v: SavePointValue): string | null {
  if (v.label.includes('{') || v.label.includes('}')) return 'O nome do local não pode ter { }.';
  if (v.button && !v.text.trim()) return 'Escreva o texto do botão.';
  return null;
}

/** O aviso de quando a ida a outro slide sai do clique. */
function droppedWarning(name: string): string {
  return `"${name}" não leva mais a outro slide ao ser tocado: agora ele salva o jogo.`;
}

export function generateSavePoint(
  ctx: ComponentContext,
  v: SavePointValue,
  prev: ReadonlyObject | null,
): ComponentOutput {
  const p = plain(prev);
  const { click, dropped } = savePointClick((p?.on?.click ?? []) as Action[], v);
  const warnings = p && dropped.length ? [droppedWarning(p.name)] : [];
  if (p && !v.button) {
    // o objeto do autor (a lixeira, um grupo): só o clique, o `ui` e a marca mudam (os filhos de um grupo ficam)
    const root = {
      ...p,
      id: ROOT_REF,
      on: { ...(p.on ?? {}), click },
      ui: true,
      component: rootMark(SAVEPOINT_TYPE, SAVEPOINT_VERSION),
    };
    return { root: root as SceneObject, ...(warnings.length ? { warnings } : {}) };
  }
  // botão "Salvar" (novo, ou o que este componente criou)
  const b = button({
    part: 'button',
    type: SAVEPOINT_TYPE,
    version: SAVEPOINT_VERSION,
    name: p?.name ?? 'Ponto de save',
    box: p ? { x: p.x, y: p.y, w: p.w, h: p.h } : { x: ctx.stage.w - 180, y: ctx.stage.h - 86, w: 160, h: 66 },
    text: v.text,
    fill: v.fill,
    textColor: v.textColor,
    click,
    prev,
  });
  const { component: _part, ...rest } = b;
  void _part;
  return {
    root: { ...rest, id: ROOT_REF, component: rootMark(SAVEPOINT_TYPE, SAVEPOINT_VERSION, { button: true }) },
    ...(warnings.length ? { warnings } : {}),
  };
}
