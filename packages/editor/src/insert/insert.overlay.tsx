/**
 * Ganchos da janela das ferramentas de INSERIR (dono: E08), montados sempre (não desenha nada):
 *
 * - **Esc / Enter** com uma ferramenta armada (`insert`/`draw`), ANTES dos atalhos do editor (captura
 *   na janela; o atalho vê `defaultPrevented` e não age): Esc cancela o desenho em andamento ou a
 *   ferramenta; Enter termina a Forma Livre.
 * - **Arrastar arquivos** do computador para o palco: imagens viram imagens no ponto solto; áudio vira
 *   áudio (como o PowerPoint).
 * - **Colar** (evento `paste` do navegador, quando ele chega — o Ctrl+V do editor é do E06, que chama
 *   `insertImageFiles` para a imagem de fora): imagem da área de transferência vira imagem.
 * - **Cores no palco** (`color-bake.ts`): as operações de cor que a fonte não assa (combinação nova)
 *   são assadas no navegador e trocadas no palco/miniaturas.
 */
import { useEffect, useLayoutEffect } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { cancelDrawing, drawing, finishDrawing } from '../canvas/tools/draw.ts';
import { isTypingTarget } from '../commands-ui/shortcuts.ts';
import { stageOf } from '../doc/commands/insert.ts';
import { installColorBake } from './color-bake.ts';
import { insertAudioFile, insertImageFiles } from './files.ts';
import { disarm } from './tool.ts';

/** Ponto do palco (pt) sob o mouse, pela página do slide no palco. `null` = fora do palco. */
export function stagePointAt(
  clientX: number,
  clientY: number,
  stage: { w: number; h: number },
): { x: number; y: number } | null {
  const page = document.querySelector<HTMLElement>('[data-testid="slide-canvas"] [data-testid="slide-page"]');
  const r = page?.getBoundingClientRect();
  if (!r || r.width <= 0) return null;
  const k = r.width / stage.w;
  return { x: (clientX - r.left) / k, y: (clientY - r.top) / k };
}

const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const overCanvas = (e: Event): boolean => !!(e.target as Element | null)?.closest?.('[data-testid="slide-canvas"]');

function InsertHooks() {
  const env = useEditorEnv();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const st = env.store.getState();
      if (st.view.tool !== 'insert' && st.view.tool !== 'draw') return;
      if (st.view.modals.length || st.view.preview) return;
      if (e.key === 'Escape') {
        if (!cancelDrawing(env.store)) disarm(env);
      } else if (e.key === 'Enter' && drawing(env.store)) {
        finishDrawing(env);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onDragOver = (e: DragEvent): void => {
      if (!hasFiles(e) || !overCanvas(e) || !env.store.getState().doc) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent): void => {
      if (!hasFiles(e) || !overCanvas(e)) return;
      const st = env.store.getState();
      if (!st.doc || st.view.modals.length || st.view.preview) return;
      e.preventDefault();
      const files = [...(e.dataTransfer?.files ?? [])];
      const at = stagePointAt(e.clientX, e.clientY, stageOf(st.doc)) ?? undefined;
      const audio = files.filter((f) => f.type.startsWith('audio/'));
      const images = files.filter((f) => !f.type.startsWith('audio/'));
      void (async () => {
        if (images.length) await insertImageFiles(env, images, at);
        for (const a of audio) await insertAudioFile(env, a, at ? { at } : {});
      })();
    };
    const onPaste = (e: ClipboardEvent): void => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      const st = env.store.getState();
      if (!st.doc || st.view.modals.length || st.view.preview || st.view.editingText) return;
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!images.length) return;
      e.preventDefault();
      void insertImageFiles(env, images);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [env]);
  return null;
}

/**
 * Operações de cor assadas no navegador para o palco e as miniaturas (`color-bake.ts`). Em
 * `useLayoutEffect`: embrulha o resolvedor da fonte NOVA antes de o palco montar o slide.
 */
function ColorBakeHook() {
  const env = useEditorEnv();
  useLayoutEffect(() => {
    const handle = installColorBake(env);
    return () => handle?.dispose();
  }, [env]);
  return null;
}

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'insert.hooks', order: 0, component: InsertHooks },
  { id: 'insert.colorBake', order: 0, component: ColorBakeHook },
];
