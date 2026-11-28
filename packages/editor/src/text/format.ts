/**
 * Formatação de texto pela INTERFACE (faixa, atalhos, menus): com texto em edição no lugar age na
 * SELEÇÃO DE TEXTO (`activeTextSession`); sem, na FORMA INTEIRA de cada objeto selecionado
 * (grupos: as formas de dentro) — como no PowerPoint (docs/EDITOR.md §7 regra 7: os botões mudam
 * só os atributos tocados do estilo/parágrafo). Rótulo de Variável e Campo de Texto (`control`) também
 * recebem Fonte, Tamanho, Cor, Negrito… (o `control.style` — E14: o placar sem como mudar de cor),
 * mas não Parágrafo (o texto deles não tem parágrafos).
 */
import { DEFAULT_SUBSTITUTIONS, findSubstitution, WEB_FONTS } from '@vnbobo/fonts';
import type { FontSubstitution, ObjectId, Project, RunStyle, SlideId, TextBody } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import {
  bodyStyles,
  controlRunStyle,
  formatParagraphs,
  formatRuns,
  type ParagraphChange,
  type RunStyleChange,
  type TextTarget,
} from '../doc/commands/text.ts';
import type { EditorDoc } from '../doc/model.ts';
import { lineSlotRole, readObject, viewSlide } from '../doc/slide-view.ts';
import type { SceneObject } from '@vnbobo/format';
import { activeTextSession, textExtState } from './active.ts';
import { formatStateOf, type TextFormatState } from './selection-format.ts';

/**
 * Formas com texto sob os objetos selecionados no slide atual; com `controls`, também os Rótulos de
 * Variável e Campos de Texto (Fonte/Tamanho/Cor/N/I/S valem neles; Parágrafo, não).
 */
export function selectedTextTargets(env: EditorEnv, opts: { controls?: boolean } = {}): TextTarget[] {
  const st = env.store.getState();
  const slide = st.selection.slide;
  if (!st.doc || !slide || !viewSlide(st.doc, slide)) return [];
  const out: TextTarget[] = [];
  const visit = (o: SceneObject): void => {
    if (o.kind === 'shape' && o.text) out.push({ slide, id: o.id });
    else if (o.kind === 'control' && opts.controls) out.push({ slide, id: o.id });
    else if (o.kind === 'group') for (const c of o.children) visit(c);
  };
  for (const id of st.selection.objects) {
    const o = readObject(st.doc, slide, id);
    if (o) visit(o as SceneObject);
  }
  return out;
}

/**
 * Há texto a formatar (Fonte, Tamanho, Cor, N/I/S): edição no lugar, ou formas com texto / controles
 * selecionados com o foco no palco.
 */
export function canFormatText(env: EditorEnv): boolean {
  const st = env.store.getState();
  if (activeTextSession(env.store)) return true;
  return st.view.focus === 'canvas' && selectedTextTargets(env, { controls: true }).length > 0;
}

/**
 * Há PARÁGRAFOS a formatar (alinhar, marcadores, espaçamento): os controles não têm. W19 (REG3-03): a vaga de fala/nome
 * do layout também não (o texto vira `line.runs` — o parágrafo vem do modelo do layout): antes os Marcadores ligavam
 * na edição e o número sumia ao sair, sem aviso.
 */
export function canFormatParagraph(env: EditorEnv): boolean {
  const st = env.store.getState();
  const session = activeTextSession(env.store);
  if (session) return !lineSlotRole(st.doc, session.slide, session.id);
  return st.view.focus === 'canvas' && paragraphTargets(env).length > 0;
}

/** As formas com parágrafo da seleção (sem as vagas de fala/nome do layout). */
function paragraphTargets(env: EditorEnv): TextTarget[] {
  const doc = env.store.getState().doc;
  return selectedTextTargets(env).filter((t) => !lineSlotRole(doc, t.slide, t.id));
}

/** W19 (REG3-03): o motivo de a fala não aceitar formatação de parágrafo. */
export const LINE_SLOT_PARAGRAPH_TEXT =
  'A fala não tem parágrafo próprio: marcadores, numeração, alinhamento e espaçamento vêm do modelo do layout (Exibir › Slide Mestre). Para uma lista, use uma caixa de texto.';

const shapeStateCache = new WeakMap<EditorDoc, { key: string; state: TextFormatState | null }>();

/** Estado dos botões de Fonte/Parágrafo (seleção de texto, senão as formas selecionadas). */
export function textFormatState(env: EditorEnv): TextFormatState | null {
  const st = env.store.getState();
  if (activeTextSession(env.store)) return textExtState(st.view.ext);
  if (!st.doc) return null;
  const targets = selectedTextTargets(env, { controls: true });
  if (!targets.length) return null;
  const key = targets.map((t) => `${t.slide}|${t.id}`).join(',');
  const cached = shapeStateCache.get(st.doc);
  if (cached?.key === key) return cached.state;
  const styles: RunStyle[] = [];
  const paragraphs: TextBody['paragraphs'] = [];
  for (const t of targets) {
    const o = readObject(st.doc, t.slide, t.id);
    if (o?.kind === 'control') {
      styles.push(controlRunStyle(o));
      continue;
    }
    if (o?.kind !== 'shape' || !o.text) continue;
    const body = o.text as TextBody;
    styles.push(...bodyStyles(body));
    paragraphs.push(...body.paragraphs);
  }
  const state = styles.length ? formatStateOf(styles, paragraphs) : null;
  shapeStateCache.set(st.doc, { key, state });
  return state;
}

/**
 * Substituições que a família `font` precisa e o projeto não tem: a da tabela padrão (DECISOES #7:
 * nada da Microsoft é hospedado) ou a própria fonte livre. Vazio = já está no projeto, ou é uma
 * família desconhecida (fica a autorada + genérica, como no import).
 */
export function fontsFor(project: Pick<Project, 'fonts'>, font: string): Record<string, FontSubstitution> {
  if (project.fonts.substitutions[font]) return {};
  const sub = findSubstitution(font, DEFAULT_SUBSTITUTIONS);
  if (sub) return { [font]: sub };
  if (WEB_FONTS[font]) return { [font]: { family: font, metricCompatible: true } };
  return {};
}

/** Aplica uma mudança de estilo de trecho (seleção de texto ou formas inteiras). */
export function applyRunChange(env: EditorEnv, change: RunStyleChange, label: string): void {
  const st = env.store.getState();
  const font = change.kind === 'patch' ? change.set?.font : undefined;
  const fonts = font && st.doc ? fontsFor(st.doc.project, font) : {};
  const session = activeTextSession(env.store);
  if (session) {
    session.applyRunChange(change, label, Object.keys(fonts).length ? fonts : undefined);
    return;
  }
  const targets = selectedTextTargets(env, { controls: true });
  if (!targets.length) return;
  st.dispatch(formatRuns, { targets, change, label, ...(Object.keys(fonts).length ? { fonts } : {}) });
}

/** Aplica uma mudança de parágrafo (seleção de texto ou formas inteiras). */
export function applyParagraphChange(env: EditorEnv, change: ParagraphChange, label: string): void {
  const session = activeTextSession(env.store);
  const st = env.store.getState();
  if (session) {
    // W19 (REG3-03): a vaga de fala/nome não guarda parágrafo — diz em vez de mostrar e descartar ao sair
    if (lineSlotRole(st.doc, session.slide, session.id)) return void st.notify('warning', LINE_SLOT_PARAGRAPH_TEXT);
    session.applyParagraphChange(change, label);
    return;
  }
  const targets = paragraphTargets(env);
  if (targets.length) st.dispatch(formatParagraphs, { targets, change, label });
  else if (selectedTextTargets(env).length) st.notify('warning', LINE_SLOT_PARAGRAPH_TEXT);
}

/** Liga/desliga um atributo de trecho (Negrito, Itálico, Sublinhado, Tachado) pelo estado atual. */
export function toggleRunFlag(env: EditorEnv, flag: 'bold' | 'italic' | 'underline' | 'strike', label: string): void {
  const on = textFormatState(env)?.[flag] === true;
  const value = { bold: true, italic: true, underline: 'sng', strike: 'sng' }[flag];
  applyRunChange(env, on ? { kind: 'patch', unset: [flag] } : { kind: 'patch', set: { [flag]: value } }, label);
}

/** Devolve o foco ao texto em edição (depois de uma caixa da faixa que o tirou). */
export function refocusText(env: EditorEnv): void {
  activeTextSession(env.store)?.focus();
}

/** O objeto editável por texto (forma) com esse ID no slide. */
export function isTextEditable(doc: EditorDoc | null, slide: SlideId | null, id: ObjectId | undefined): boolean {
  if (!doc || !slide || !id) return false;
  return readObject(doc, slide, id)?.kind === 'shape';
}
