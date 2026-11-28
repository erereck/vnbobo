/**
 * GUIAS FIXAS (Exibir › Guias; dono: E06) — as linhas tracejadas que o PowerPoint põe no centro do
 * slide e que se arrastam para onde se quiser; os objetos ENCAIXAM nelas (`snap.ts`). O formato
 * não guarda guias (são do editor, não do jogo): ficam no estado de visão (`view.ext.guides`) e
 * no NAVEGADOR por projeto (`localStorage`), como o PowerPoint guarda as dele no arquivo — pedido
 * ao arquiteto do formato para um lugar no projeto (CONTRACT do editor, E06).
 *
 * Puro (sem DOM): o `localStorage` entra por parâmetro. O palco (camada `layers/guides.tsx`) publica
 * as guias VISÍVEIS em `setActiveFixedGuides` para o encaixe ler (o `SnapMoveContext` do E05 não
 * traz o estado de visão).
 */
import type { ViewState } from '../../doc/store.ts';

/** Posições (pt do palco) das guias verticais (`v`, um x cada) e horizontais (`h`, um y cada). */
export interface FixedGuides {
  readonly v: readonly number[];
  readonly h: readonly number[];
}

/** Chave do estado de visão (`view.ext`). */
export const GUIDES_EXT = 'guides';

/** As guias padrão do PowerPoint: uma vertical e uma horizontal no CENTRO do slide. */
export function defaultGuides(stage: { w: number; h: number }): FixedGuides {
  return { v: [stage.w / 2], h: [stage.h / 2] };
}

/** As guias do projeto aberto (as padrão enquanto ninguém mexeu). */
export function fixedGuidesOf(view: Pick<ViewState, 'ext'>, stage: { w: number; h: number }): FixedGuides {
  const g = view.ext[GUIDES_EXT] as FixedGuides | undefined;
  return g ?? defaultGuides(stage);
}

/** Arredonda a 0,01 pt e tira repetidas (duas guias no mesmo lugar viram uma). */
export function normalizeGuides(g: FixedGuides): FixedGuides {
  const clean = (list: readonly number[]): number[] =>
    [...new Set(list.map((n) => Math.round(n * 100) / 100))].sort((a, b) => a - b);
  return { v: clean(g.v), h: clean(g.h) };
}

/** Chave do `localStorage` das guias de um projeto. */
export const guidesStorageKey = (projectId: string): string => `novelo.editor.guides.${projectId}`;

/** Lê as guias guardadas (inválido/ausente = `null`). */
export function readStoredGuides(storage: Pick<Storage, 'getItem'> | null, projectId: string): FixedGuides | null {
  try {
    const raw = storage?.getItem(guidesStorageKey(projectId));
    if (!raw) return null;
    const v = JSON.parse(raw) as unknown;
    const ok = (a: unknown): a is number[] =>
      Array.isArray(a) && a.every((n) => typeof n === 'number' && Number.isFinite(n));
    if (typeof v === 'object' && v && ok((v as FixedGuides).v) && ok((v as FixedGuides).h)) {
      return normalizeGuides(v as FixedGuides);
    }
  } catch {
    // armazenamento bloqueado/corrompido: as padrão
  }
  return null;
}

export function writeStoredGuides(storage: Pick<Storage, 'setItem'> | null, projectId: string, g: FixedGuides): void {
  try {
    storage?.setItem(guidesStorageKey(projectId), JSON.stringify(normalizeGuides(g)));
  } catch {
    // cheio/bloqueado: as guias continuam valendo nesta sessão
  }
}

let active: FixedGuides | null = null;

/** O palco publica as guias VISÍVEIS (Exibir › Guias ligado) — `null` = nenhuma. */
export function setActiveFixedGuides(g: FixedGuides | null): void {
  active = g;
}

/** As guias fixas em que o encaixe pode parar agora. */
export function activeFixedGuides(): FixedGuides | null {
  return active;
}
