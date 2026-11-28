/**
 * As LINHAS do Modo Roteiro (dono: V03 — docs/PLANO_F5.md V03): a seção como lista "Nome: fala", uma linha por
 * slide — a fala da F5 (`line`, com o nome e a cor que o jogador vê: `ResolvedLine`), a caixa da Fala v0 (o
 * texto da caixa e o nome da etiqueta), o passo de encenação (cinza) e os outros slides (cinza, pelo nome). PURO.
 */
import {
  lineText,
  type CharacterId,
  type Color,
  type LineRun,
  type ObjectId,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { currentSpeakerOf, speechModeOf, speechPartsOf } from '../doc/commands/speech.ts';
import { sectionKey, type EditorDoc } from '../doc/model.ts';
import { readObject, resolvedOf } from '../doc/slide-view.ts';

export type ScriptRowKind =
  /** Fala da F5 (`line`). */
  | 'line'
  /** Caixa da Fala v0. */
  | 'v0'
  /** Passo de encenação (vinculado com layout de fala, sem fala). */
  | 'step'
  /** Outro slide (título, menu, minigame…). */
  | 'slide';

export interface ScriptRow {
  readonly slide: SlideId;
  readonly kind: ScriptRowKind;
  /** Número do slide no capítulo (contando os ocultos, como a faixa). */
  readonly number: number;
  /** Nome mostrado (F5: o do resolvedor — "???" inclusive; v0: o texto da etiqueta). `null` = narração/sem. */
  readonly name: string | null;
  readonly color?: Color;
  readonly speaker?: CharacterId;
  readonly expression?: string;
  /** O texto da fala (ou o nome do slide, nos cinzas). */
  readonly text: string;
  /** F5: os trechos gravados. */
  readonly runs?: readonly LineRun[];
  /** Fala v0: a caixa que a linha edita. */
  readonly box?: ObjectId;
  readonly hidden: boolean;
}

export interface ScriptSection {
  readonly ci: number;
  readonly si: number;
  readonly title: string;
  readonly rows: readonly ScriptRow[];
  /** A seção ainda não foi lida (a lista espera). */
  readonly loading: boolean;
}

function plain(body: Readonly<TextBody> | undefined): string {
  return (body?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

/** Linha de um slide (memo pelo documento: a lista re-renderiza linha a linha). */
export function scriptRowOf(doc: EditorDoc, slide: SlideId, number: number): ScriptRow {
  const raw = doc.slides[slide];
  const hidden = raw?.hidden ?? false;
  if (!raw) return { slide, kind: 'slide', number, name: null, text: '', hidden };
  const mode = speechModeOf(doc, slide);
  if (mode.kind === 'line' || mode.kind === 'orphan') {
    if (!raw.line) return { slide, kind: 'step', number, name: null, text: raw.name ?? '', hidden };
    const r = resolvedOf(doc, slide)?.line;
    const line = raw.line;
    return {
      slide,
      kind: 'line',
      number,
      name: r?.name ?? line.name ?? null,
      ...(r?.color ? { color: r.color } : {}),
      ...(line.speaker ? { speaker: line.speaker } : {}),
      ...(line.expression ? { expression: line.expression } : {}),
      text: lineText(line),
      runs: line.runs,
      hidden,
    };
  }
  if (mode.kind === 'v0') {
    const parts = speechPartsOf(doc, slide);
    const box = parts.dialogue[0] as ObjectId;
    const o = readObject(doc, slide, box);
    const label = parts.speaker[0] ? readObject(doc, slide, parts.speaker[0]) : null;
    const name = label?.kind === 'shape' ? plain(label.text as TextBody | undefined).trim() : '';
    const who = currentSpeakerOf(doc, slide, parts);
    const color = who?.color ?? (label?.kind === 'shape' && label.fill.type === 'solid' ? label.fill.color : undefined);
    return {
      slide,
      kind: 'v0',
      number,
      name: name || null,
      ...(color ? { color } : {}),
      ...(who ? { speaker: who.id } : {}),
      text: o?.kind === 'shape' ? plain(o.text as TextBody | undefined) : '',
      box,
      hidden,
    };
  }
  return { slide, kind: 'slide', number, name: null, text: raw.name ?? '', hidden };
}

const memo = new WeakMap<EditorDoc, Map<string, ScriptSection>>();

/** A seção `si` do capítulo `ci` como roteiro. */
export function scriptSection(doc: EditorDoc, ci: number, si: number): ScriptSection | null {
  const ch = doc.project.chapters[ci];
  const sec = ch?.sections[si];
  if (!ch || !sec) return null;
  let byKey = memo.get(doc);
  if (!byKey) memo.set(doc, (byKey = new Map()));
  const key = `${ci}/${si}`;
  const hit = byKey.get(key);
  if (hit) return hit;
  // número no capítulo: os slides das seções de antes contam
  let n = 0;
  for (let k = 0; k < si; k++) n += ch.sections[k]?.slides.length ?? 0;
  const loading = !doc.loaded[sectionKey(ch.id, sec.id)];
  const rows = loading ? [] : sec.slides.map((id) => scriptRowOf(doc, id, ++n));
  const out: ScriptSection = { ci, si, title: sec.title ?? sec.id, rows, loading };
  byKey.set(key, out);
  return out;
}

/** As falas (F5 e v0) de uma seção — a contagem do critério (f) e a barra do Modo Roteiro. */
export function countLines(section: ScriptSection): { line: number; v0: number; step: number; slide: number } {
  const out = { line: 0, v0: 0, step: 0, slide: 0 };
  for (const r of section.rows) out[r.kind]++;
  return out;
}
