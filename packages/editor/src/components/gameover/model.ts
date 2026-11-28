/**
 * **Game over / Tentar de novo** (dono: L07 — F6_DESENHO §D6): perder e voltar, sem copiar a tela de derrota (o
 * JANTAR tem 12 cópias — viram 1). PURO.
 *
 * Gera só o que o formato e o player já têm (`gameOver { slide?, offerRetry }`, `retry`, `load latest`, `menu title`,
 * `checkpoint`):
 * - **Nova tela de derrota** (padrão): um slide NOVO depois do atual (oculto, `kind: 'system'` — fora da sequência e
 *   sem autosave), desenhado a partir do MODELO (`templates/gameover.ts`): título, **Tentar de novo** e **Menu**. A raiz
 *   do componente é o grupo dessa tela (reabrir: Editar Componente nela). O objeto selecionado quando o formulário
 *   abriu (o que faz perder) ganha `gameOver { slide: <a tela> }` no clique (a navegação dele sai; o resto fica).
 * - **Tela de derrota que já existe**: outra tela deste componente no projeto — o objeto que faz perder vira a raiz
 *   (marca no próprio objeto) com `gameOver { slide }`: é assim que UMA tela serve a vários lugares.
 * - **Tela nativa do jogo**: o objeto vira a raiz com `gameOver` (o player mostra "Fim de jogo", "Tentar de novo" e
 *   "Voltar ao título").
 *
 * "Tentar de novo volta para": **o início da cena** (padrão — `checkpoint` no "Ao entrar" do 1º slide da seção, o
 * `retry` volta lá), **o último checkpoint** (`retry`, sem checkpoint novo) ou **o último save** (`load latest`; só
 * na tela desenhada — a nativa só sabe o `retry`).
 *
 * Relido: o título, os textos e as cores dos botões (das partes), a ação do botão Tentar de novo, a tela do
 * `gameOver`; `params` só `screen` e `retryTo` (escolhas sem objeto visível).
 */
import type { Action, Color, ObjectId, SceneObject, SlideId } from '@vnbobo/format';
import { hasNavigation } from '../../doc/commands/actions.ts';
import { NEW_SLIDE_REF } from '../../doc/commands/components.ts';
import { placeOf, type EditorDoc } from '../../doc/model.ts';
import { readObject, viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  button,
  fillColorOf,
  paramOf,
  partMark,
  partRef,
  plain,
  plainText,
  readParts,
  rootGroup,
  rootMark,
  ROOT_REF,
  textBody,
  textColorOf,
  textStyle,
} from '../form/kit.ts';
import { GAMEOVER_TEMPLATE as TPL } from '../templates/gameover.ts';

export const GAMEOVER_TYPE = 'gameover';
export const GAMEOVER_VERSION = 1;

export type GameOverScreen = 'slide' | 'existing' | 'native';
export type GameOverRetry = 'scene' | 'checkpoint' | 'save';

export interface GameOverValue {
  screen: GameOverScreen;
  /** A tela que já existe (`screen: 'existing'`). */
  existing: SlideId | null;
  retryTo: GameOverRetry;
  /** Botão Menu na tela desenhada. */
  menuButton: boolean;
  title: string;
  retryText: string;
  menuText: string;
  /** Cor dos botões e do texto deles; cor do título. */
  fill: Color;
  textColor: Color;
  titleColor: Color;
  /** Fundo do slide novo (só ao criar). */
  background: Color;
}

/** O objeto que faz perder (selecionado quando o formulário abriu), ou `null`. */
export function triggerOf(ctx: ComponentContext): ObjectId | null {
  if (ctx.selected.length !== 1) return null;
  const id = ctx.selected[0] as ObjectId;
  return readObject(ctx.doc, ctx.slide, id) ? id : null;
}

/** As telas de derrota deste componente no projeto (slides carregados com a raiz de tela). */
export function gameOverScreens(doc: EditorDoc): SlideId[] {
  const out: SlideId[] = [];
  for (const [id, slide] of Object.entries(doc.slides)) {
    if (!slide) continue;
    const has = slide.objects.some(
      (o) => o.kind === 'group' && o.component?.type === GAMEOVER_TYPE && o.component.part === undefined,
    );
    if (has) out.push(id);
  }
  return out;
}

/** 1º slide da seção (a "cena") de `slide`. */
export function sceneStartOf(doc: EditorDoc, slide: SlideId): SlideId | null {
  const place = placeOf(doc.project, slide);
  if (!place) return null;
  const section = doc.project.chapters[place.ci]?.sections[place.si];
  return section?.slides[0] ?? null;
}

export function createGameOver(ctx: ComponentContext): GameOverValue {
  return {
    screen: 'slide',
    existing: gameOverScreens(ctx.doc)[0] ?? null,
    retryTo: 'scene',
    menuButton: true,
    title: TPL.title.text,
    retryText: TPL.retry.text,
    menuText: TPL.menu.text,
    fill: TPL.retry.fill,
    textColor: TPL.retry.color,
    titleColor: TPL.title.color,
    background: TPL.background,
  };
}

/** A ação `gameOver` de uma lista (no topo), ou `null`. */
function gameOverIn(list: readonly Action[] | undefined): Extract<Action, { do: 'gameOver' }> | null {
  return (list?.find((a) => a.do === 'gameOver') as Extract<Action, { do: 'gameOver' }> | undefined) ?? null;
}

export function readGameOver(ctx: ComponentContext, root: ReadonlyObject): GameOverValue {
  const d = createGameOver(ctx);
  const retryParam = paramOf(root, 'retryTo', 'scene');
  const retryTo: GameOverRetry = retryParam === 'checkpoint' ? 'checkpoint' : 'scene';
  if (root.kind !== 'group') {
    // a raiz é o objeto que faz perder (tela nativa ou uma que já existe)
    const go = gameOverIn(plain(root)?.on?.click);
    return { ...d, screen: go?.slide ? 'existing' : 'native', existing: go?.slide ?? null, retryTo };
  }
  const parts = readParts(root);
  const retry = parts.get('retry');
  const retryClick = (plain(retry)?.on?.click ?? []) as Action[];
  const menu = parts.get('menu');
  return {
    ...d,
    screen: 'slide',
    existing: null,
    retryTo: retryClick.some((a) => a.do === 'load') ? 'save' : retryTo,
    menuButton: !!menu,
    title: plainText(parts.get('title')) || d.title,
    retryText: plainText(retry) || d.retryText,
    menuText: plainText(menu) || d.menuText,
    fill: fillColorOf(retry) ?? d.fill,
    textColor: textColorOf(retry) ?? d.textColor,
    titleColor: textColorOf(parts.get('title')) ?? d.titleColor,
  };
}

export function gameOverProblem(ctx: ComponentContext, v: GameOverValue): string | null {
  if (v.screen === 'slide') {
    if (!v.title.trim()) return 'Escreva o título da tela.';
    if (!v.retryText.trim()) return 'Escreva o texto do botão Tentar de novo.';
    if (v.menuButton && !v.menuText.trim()) return 'Escreva o texto do botão Menu.';
    return null;
  }
  if (v.retryTo === 'save' && v.screen === 'native')
    return 'A tela nativa só volta ao checkpoint (escolha uma tela desenhada).';
  if (v.screen === 'existing') {
    if (!v.existing || !ctx.doc.slides[v.existing]) return 'Escolha a tela de derrota.';
  }
  if (!ctx.root) {
    const t = triggerOf(ctx);
    if (!t) return 'Selecione antes o objeto que faz perder (ou escolha "Nova tela de derrota").';
    if (readObject(ctx.doc, ctx.slide, t)?.component)
      return 'O objeto selecionado já faz parte de um componente: escolha "Nova tela de derrota" (ele passa a levar para ela).';
  }
  return null;
}

/** O clique do objeto que faz perder: o de antes sem a navegação de topo + o `gameOver`. */
function triggerClick(doc: EditorDoc, slide: SlideId, trigger: ObjectId, go: Action): Action[] {
  const cur = (plain(readObject(doc, slide, trigger))?.on?.click ?? []) as Action[];
  return [...cur.filter((a) => !hasNavigation(a) && a.do !== 'gameOver'), go];
}

/** As ações do botão Tentar de novo. */
function retryActions(v: GameOverValue): Action[] {
  return v.retryTo === 'save' ? [{ do: 'load', slot: 'latest' }] : [{ do: 'retry' }];
}

/** A lista de ações (com os `if` dentro) pode levar a uma derrota (`gameOver`)? */
function decidesDefeat(list: readonly Action[] | undefined): boolean {
  for (const a of list ?? []) {
    if (a.do === 'gameOver') return true;
    if (a.do === 'if' && (decidesDefeat(a.then) || decidesDefeat(a.else))) return true;
  }
  return false;
}

/**
 * Onde o `checkpoint` do "Tentar de novo" vai: o começo da cena — ou, se ESSE slide decide a derrota no "Ao entrar"
 * (W17, pedido do grupo player — AMIGO-01: ali o checkpoint não tem saída, o "Tentar de novo" voltaria à própria
 * derrota), o slide JOGÁVEL antes dele no capítulo. `moved` = o começo da cena foi trocado (a barra avisa).
 */
function checkpointSlide(ctx: ComponentContext): { slide: SlideId; moved: SlideId | null } | null {
  const start = sceneStartOf(ctx.doc, ctx.slide);
  if (!start || !ctx.doc.slides[start]) return null;
  if (!decidesDefeat(viewSlide(ctx.doc, start)?.onEnter)) return { slide: start, moved: null };
  const place = placeOf(ctx.doc.project, start);
  const order = place ? (ctx.doc.project.chapters[place.ci]?.sections.flatMap((s) => s.slides) ?? []) : [];
  for (let i = order.indexOf(start) - 1; i >= 0; i--) {
    const id = order[i] as SlideId;
    const s = ctx.doc.slides[id] ? viewSlide(ctx.doc, id) : null;
    if (s && !s.hidden && !decidesDefeat(s.onEnter)) return { slide: id, moved: start };
  }
  return null;
}

/** O `checkpoint` no começo da cena (só com "o início da cena"). */
function sceneCheckpoint(ctx: ComponentContext, v: GameOverValue): ComponentOutput['enterActions'] {
  if (v.retryTo !== 'scene') return undefined;
  const at = checkpointSlide(ctx);
  if (!at) return undefined;
  // a tela de derrota nunca é o começo da cena (ela fica DEPOIS do slide atual): sem checkpoint nela
  if (viewSlide(ctx.doc, at.slide)?.objects.some((o) => o.component?.type === GAMEOVER_TYPE && o.kind === 'group'))
    return undefined;
  return [{ slide: at.slide, actions: [{ do: 'checkpoint' }] }];
}

/** O aviso de quando o começo da cena decide a derrota no "Ao entrar" (o checkpoint foi para o slide de antes). */
function checkpointWarning(ctx: ComponentContext, v: GameOverValue): string[] {
  if (v.retryTo !== 'scene') return [];
  const at = checkpointSlide(ctx);
  const start = sceneStartOf(ctx.doc, ctx.slide);
  if (at?.moved) {
    const n = (id: SlideId): string => String(placeOf(ctx.doc.project, id)?.number ?? '?');
    return [
      `O slide ${n(at.moved)}, que começa a cena, decide a derrota no "Ao entrar": o "Tentar de novo" volta ao slide ${n(at.slide)}, antes dele (lá o jogador ainda pode mudar o placar).`,
    ];
  }
  if (!at && start && decidesDefeat(viewSlide(ctx.doc, start)?.onEnter))
    return [
      'O começo da cena decide a derrota no "Ao entrar" e não há slide jogável antes dele: o "Tentar de novo" volta ao último ponto salvo.',
    ];
  return [];
}

export function generateGameOver(
  ctx: ComponentContext,
  v: GameOverValue,
  prev: ReadonlyObject | null,
): ComponentOutput {
  const T = GAMEOVER_TYPE;
  const V = GAMEOVER_VERSION;
  const enterActions = sceneCheckpoint(ctx, v);
  const warnings = prev ? [] : checkpointWarning(ctx, v);
  const params = { screen: v.screen, retryTo: v.retryTo === 'save' ? 'scene' : v.retryTo };
  if (v.screen !== 'slide') {
    // a raiz é o objeto que faz perder
    const p = plain(prev);
    const go: Action =
      v.screen === 'existing' && v.existing ? { do: 'gameOver', slide: v.existing } : { do: 'gameOver' };
    const click = p ? triggerClick(ctx.doc, ctx.slide, p.id, go) : [go];
    const root = {
      ...(p ?? {}),
      id: ROOT_REF,
      on: { ...(p?.on ?? {}), click },
      ui: true,
      component: rootMark(T, V, params),
    } as SceneObject;
    return { root, ...(enterActions ? { enterActions } : {}), ...(warnings.length ? { warnings } : {}) };
  }
  const parts = readParts(prev);
  const scale = ctx.stage.w / 960;
  const bw = Math.round(TPL.buttonW * scale);
  const bh = Math.max(66, Math.round(TPL.buttonH * scale));
  const gap = Math.round(TPL.gap * scale);
  const titleH = Math.round(TPL.title.h * scale);
  const titleW = Math.round(ctx.stage.w * 0.8);
  const prevTitle = parts.get('title');
  const title: SceneObject = {
    id: partRef('title'),
    name: 'Título',
    kind: 'shape',
    x: 0,
    y: 0,
    w: titleW,
    h: titleH,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    text: textBody(v.title, textStyle(v.titleColor, Math.round(TPL.title.size * scale), true), prevTitle),
    component: partMark(T, V, 'title'),
  };
  const bx = (titleW - bw) / 2;
  const children: SceneObject[] = [
    title,
    button({
      part: 'retry',
      type: T,
      version: V,
      name: 'Tentar de novo',
      box: { x: bx, y: titleH + gap * 2, w: bw, h: bh },
      text: v.retryText,
      fill: v.fill,
      textColor: v.textColor,
      size: 26,
      click: retryActions(v),
      prev: parts.get('retry') ?? null,
    }),
  ];
  if (v.menuButton)
    children.push(
      button({
        part: 'menu',
        type: T,
        version: V,
        name: 'Menu',
        box: { x: bx, y: titleH + gap * 3 + bh, w: bw, h: bh },
        text: v.menuText,
        fill: TPL.menu.fill,
        textColor: v.textColor,
        size: 26,
        click: [{ do: 'menu', menu: 'title' }],
        prev: parts.get('menu') ?? null,
      }),
    );
  const totalH = titleH + gap * 2 + bh + (v.menuButton ? gap + bh : 0);
  const out: ComponentOutput = {
    root: rootGroup({
      name: 'Tela de derrota',
      mark: rootMark(T, V, params),
      at: { x: Math.round((ctx.stage.w - titleW) / 2), y: Math.round((ctx.stage.h - totalH) / 2) },
      prev,
      children,
    }),
    ...(enterActions ? { enterActions } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
  if (!prev) {
    out.newSlide = {
      after: ctx.slide,
      name: v.title.trim() || TPL.title.text,
      kind: 'system',
      background: { type: 'solid', color: v.background },
      hidden: true,
    };
    const trigger = triggerOf(ctx);
    if (trigger)
      out.clicks = [
        { object: trigger, click: triggerClick(ctx.doc, ctx.slide, trigger, { do: 'gameOver', slide: NEW_SLIDE_REF }) },
      ];
  }
  return out;
}

/** A raiz nova é o objeto que faz perder (tela nativa ou uma que já existe); a tela nova cria o grupo. */
export function gameOverTarget(ctx: ComponentContext, v: GameOverValue): ObjectId | null {
  return v.screen === 'slide' ? null : triggerOf(ctx);
}
