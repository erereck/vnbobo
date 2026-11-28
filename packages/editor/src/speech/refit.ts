/**
 * O AJUSTE DA FALA refeito no MESMO gesto (dono: V03 — docs/PLANO_F5.md V03, "nunca deixa uma fala transbordando;
 * o aviso fica só para o que nem o ajuste mínimo resolve"). O `line.fit` era medido só quando o texto era DIGITADO;
 * o texto MOSTRADO também muda sem digitar — trocar o falante (o "Nome: " entra na vaga do inline/NVL), o "???",
 * ligar/desligar a página nova (juntar páginas NVL), o lado (a vaga de cada lado) — e com o colar. Aqui a interface
 * despacha o gesto com uma `coalesceKey` própria, MEDE de novo as falas atingidas (`fit.ts`) e grava o ajuste
 * (`speech.lineFits`) na MESMA entrada: um Ctrl+Z desfaz os dois. Quando nem o mínimo resolve, o aviso diz QUAIS
 * slides (o número na faixa do capítulo).
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { DocCommand } from '../doc/command.ts';
import { setLineFits } from '../doc/commands/speech.ts';
import { placeOf, type EditorDoc } from '../doc/model.ts';
import { resolvedOf } from '../doc/slide-view.ts';
import { browserMeasurer, refitLines, type FitMeasurer, type LineFitResult } from './fit.ts';

let seq = 0;

/** Uma chave de coalescência NOVA (o gesto e o ajuste dele numa entrada, sem fundir com a anterior). */
export function gestureKey(what: string): string {
  return `${what}:${++seq}:${Date.now()}`;
}

/** "slide 12", "slides 12 e 15", "slides 12, 15, 20 e mais 3" (o número na faixa do capítulo). */
export function slidesPhrase(doc: EditorDoc, ids: readonly SlideId[], max = 6): string {
  const nums = ids.map((id) => placeOf(doc.project, id)?.number).filter((n): n is number => n !== undefined);
  if (!nums.length) return ids.length === 1 ? 'esta fala' : `${ids.length} falas`;
  const shown = nums.slice(0, max);
  const rest = nums.length - shown.length;
  const list =
    rest > 0
      ? `${shown.join(', ')} e mais ${rest}`
      : shown.length === 1
        ? String(shown[0])
        : `${shown.slice(0, -1).join(', ')} e ${shown[shown.length - 1]}`;
  return `${nums.length === 1 ? 'slide' : 'slides'} ${list}`;
}

/** O aviso de quem nem o ajuste mínimo faz caber. */
export function overflowWarning(doc: EditorDoc, ids: readonly SlideId[], nvl = false): string {
  const one = ids.length === 1;
  return `${one ? 'A fala' : 'As falas'} do ${slidesPhrase(doc, ids)} não ${one ? 'cabe' : 'cabem'} na caixa nem com o texto reduzido ao mínimo: encurte${nvl ? ', ligue Página nova (as falas de cima saem)' : ''} ou aumente a caixa no Slide Mestre.`;
}

/** Alguma das falas está numa página NVL? (o aviso sugere a página nova). */
export function anyNvl(doc: EditorDoc, ids: readonly SlideId[]): boolean {
  return ids.some((id) => resolvedOf(doc, id)?.behavior === 'nvl');
}

/**
 * Mede de novo as falas de `slides` (e as seguintes da página NVL) e grava o que mudou na entrada da `key`; avisa
 * quem nem o mínimo resolve. `measurer` = o do navegador (os testes passam um falso). Devolve a medida.
 */
export function refitAfter(
  env: EditorEnv,
  slides: readonly SlideId[],
  key: string,
  measurer: FitMeasurer | null = null,
): LineFitResult {
  const st = env.store.getState();
  const doc = st.doc;
  if (!doc || !slides.length) return { fits: {}, overflow: [] };
  const m = measurer ?? browserMeasurer(doc, env.assets);
  let result: LineFitResult;
  try {
    result = refitLines(doc, slides, m);
  } finally {
    if (!measurer) m?.dispose();
  }
  if (Object.keys(result.fits).length) st.dispatch(setLineFits, { fits: result.fits }, { coalesceKey: key });
  if (result.overflow.length) {
    env.store.getState().notify('warning', overflowWarning(doc, result.overflow, anyNvl(doc, result.overflow)));
  }
  return result;
}

/**
 * Despacha `cmd` e, se aplicou, refaz o ajuste das falas `slides` NA MESMA ENTRADA (ver o topo). Devolve se o
 * comando aplicou.
 */
export function dispatchRefitting<A>(
  env: EditorEnv,
  cmd: DocCommand<A>,
  args: A,
  slides: readonly SlideId[],
  measurer: FitMeasurer | null = null,
): boolean {
  const key = gestureKey(cmd.id);
  const ok = env.store.getState().dispatch(cmd, args, { coalesceKey: key });
  if (ok) refitAfter(env, slides, key, measurer);
  return ok;
}
