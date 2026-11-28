/**
 * Estado das ferramentas de INSERIR do palco (dono: E08): o que o próximo clique/arrasto no palco
 * cria. `view.tool` = `insert` (formas, linhas, caixa de texto e inserções de outras tarefas) ou
 * `draw` (Forma Livre: Forma / Rabisco, Desenhar Forma Livre) — o palco escolhe a ferramenta pelo ID
 * EXATO (`canvas/tools/insert.ts`, `canvas/tools/draw.ts`); o detalhe mora em `view.ext.insert`.
 *
 * **API para outras tarefas** (E11: Área de Toque, Rótulo de Variável, Campo de Texto): `armCustomInsert`
 * com um `create(caixa)` que despacha o comando delas — a ferramenta cuida do arrasto (prévia, Shift =
 * quadrado, clique = tamanho padrão, Esc cancela) e volta para a Selecionar.
 */
import type { Rect } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { InsertStyle } from '../doc/commands/insert.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { ShapeSpec } from './shapes.ts';

/** O que a ferramenta `insert`/`draw` vai criar. */
export type InsertMode =
  | { kind: 'shape'; preset: string; name: string; style?: InsertStyle }
  | { kind: 'textbox' }
  | { kind: 'custom'; id: string; label: string }
  | { kind: 'draw'; mode: 'freeform' | 'scribble' };

/** `view.ext[INSERT_EXT]`: o modo armado (ou ausente). */
export const INSERT_EXT = 'insert';

export function insertModeOf(view: Pick<ViewState, 'ext' | 'tool'>): InsertMode | null {
  if (view.tool !== 'insert' && view.tool !== 'draw') return null;
  return (view.ext[INSERT_EXT] as InsertMode | undefined) ?? null;
}

/** Inserção de OUTRA tarefa (E11): a ferramenta chama `create` com a caixa no fim do gesto. */
export interface CustomInsert {
  id: string;
  /** Rótulo para a barra/dica ("Área de Toque"). */
  label: string;
  /** Tamanho do clique sem arrastar (pt). Padrão 96 × 48. */
  clickSize?: { w: number; h: number };
  /** Despacha o comando da tarefa (a seleção passa a ser o objeto novo). */
  create(env: EditorEnv, box: Rect): void;
}

const customs = new WeakMap<EditorStore, CustomInsert>();

/** A inserção personalizada armada (ou `null`). */
export function customInsertOf(store: EditorStore): CustomInsert | null {
  return customs.get(store) ?? null;
}

/** Termina qualquer inserção armada (Esc, fim do gesto, outra ferramenta). */
export function disarm(env: EditorEnv): void {
  const st = env.store.getState();
  customs.delete(env.store);
  if (st.view.tool === 'insert' || st.view.tool === 'draw' || st.view.ext[INSERT_EXT] !== undefined) {
    st.setViewExt(INSERT_EXT, undefined);
    if (st.view.tool === 'insert' || st.view.tool === 'draw') st.setView({ tool: 'select' });
  }
}

function arm(env: EditorEnv, mode: InsertMode): void {
  const st = env.store.getState();
  // a seleção fica (a aba Formato da Forma continua aberta, como no PowerPoint); o Esc com uma
  // ferramenta armada é dela (`insert.overlay.tsx`, antes dos atalhos), não da Selecionar
  if (st.view.cropping !== null) st.setView({ cropping: null });
  st.setViewExt(INSERT_EXT, mode);
  st.setView({ tool: mode.kind === 'draw' ? 'draw' : 'insert', focus: 'canvas', editingText: null });
}

/** Galeria Formas: a próxima forma (ou Forma Livre) a desenhar. */
export function armShape(env: EditorEnv, spec: ShapeSpec): void {
  customs.delete(env.store);
  rememberRecent(spec);
  if (spec.draw) arm(env, { kind: 'draw', mode: spec.draw });
  else arm(env, { kind: 'shape', preset: spec.preset, name: spec.name, ...(spec.style ? { style: spec.style } : {}) });
}

/** Inserir › Caixa de Texto (clique = caixa de uma linha; arrastar = a largura arrastada). */
export function armTextBox(env: EditorEnv): void {
  customs.delete(env.store);
  arm(env, { kind: 'textbox' });
}

/** Desenhar Forma Livre (aba Desenhar): arrastar desenha um traço (Rabisco). */
export function armDraw(env: EditorEnv, mode: 'freeform' | 'scribble' = 'scribble'): void {
  customs.delete(env.store);
  arm(env, { kind: 'draw', mode });
}

/** Inserção de outra tarefa (E11): arma a ferramenta `insert` com o `create` dela. */
export function armCustomInsert(env: EditorEnv, spec: CustomInsert): void {
  customs.set(env.store, spec);
  arm(env, { kind: 'custom', id: spec.id, label: spec.label });
}

// ---------------------------------------------------------------------------
// Formas Usadas Recentemente (como a 1ª linha da galeria do PowerPoint; por pessoa, no navegador)
// ---------------------------------------------------------------------------

const RECENT_KEY = 'novelo.editor.recentShapes';
const RECENT_MAX = 10;
let recentMemory: ShapeSpec[] = [];

function storage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function recentShapes(): ShapeSpec[] {
  const s = storage();
  if (!s) return recentMemory;
  try {
    const v = JSON.parse(s.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v)
      ? v
          .filter(
            (x): x is ShapeSpec =>
              !!x && typeof (x as ShapeSpec).preset === 'string' && typeof (x as ShapeSpec).name === 'string',
          )
          .slice(0, RECENT_MAX)
      : [];
  } catch {
    return recentMemory;
  }
}

function rememberRecent(spec: ShapeSpec): void {
  const next = [spec, ...recentShapes().filter((x) => x.preset !== spec.preset || x.draw !== spec.draw)].slice(
    0,
    RECENT_MAX,
  );
  recentMemory = next;
  try {
    storage()?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // armazenamento bloqueado: fica só nesta sessão
  }
}
