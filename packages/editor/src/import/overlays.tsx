/**
 * Sobreposições da IMPORTAÇÃO (F7, I2), para o ponto de extensão `*.overlay.tsx` do E03:
 *
 * - a janela **Importar do PowerPoint** (`ImportWindow`, modal, só montada quando aberta);
 * - o painel **Relatório da importação** (`ReportPanel`, não modal);
 * - **arrastar para a tela inicial**: soltar a PASTA do jogo ou arquivos `.pptm/.pptx/.ppsm` na tela inicial (ou na
 *   janela de importação aberta) abre a importação com eles — sem projeto aberto e sem a janela, nada aqui escuta
 *   (o palco continua recebendo as imagens arrastadas como sempre).
 *
 * Também publica `window.__vnboboImport.state()` (SÓ LEITURA: fase, progresso, resultado) para os roteiros no Edge.
 *
 * NÃO é recolhido sozinho (o nome não termina em `.overlay.tsx`): ligar a importação sem a rota `dev/import-route.ts`
 * montada deixaria um fluxo pela metade (soltar um `.pptm` na tela inicial abriria a janela e o Importar pararia no
 * 404 do perfil) no editor que a F5 está aceitando. A ligação é o arquivo de 1 linha `src/import/import.overlay.tsx`
 * (`export { IMPORT_OVERLAYS as OVERLAYS } from './overlays.tsx';`), criado DEPOIS do gancho da rota
 * (editor/CONTRACT.md, seção I2, Pedidos); até lá, os roteiros a aplicam na memória (`e2e/F7-I2-hooks.ts`) e os
 * testes do app pelo `vi.mock` das sobreposições.
 *
 * Dono: I2 (F7).
 */
import { makeStyles, tokens } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { ImportWindow } from './ImportWindow.tsx';
import { ReportPanel } from './ReportPanel.tsx';
import { importDropped } from './run.ts';
import { importStore } from './state.ts';

const useStyles = makeStyles({
  hint: {
    position: 'fixed',
    inset: '16px',
    border: `3px dashed ${tokens.colorBrandStroke1}`,
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: 'rgba(255,255,255,0.85)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: tokens.fontSizeBase500,
    color: tokens.colorNeutralForeground1,
    pointerEvents: 'none',
    zIndex: 1000001,
    textAlign: 'center',
    padding: '24px',
  },
});

function ImportOverlay() {
  const env = useEditorEnv();
  const open = useStore(importStore(env.store), (s) => s.phase !== 'closed');
  return open ? <ImportWindow /> : null;
}

/** Arrastar a pasta do jogo/arquivos do PowerPoint para a tela inicial (ou para a janela aberta). */
function DropZone() {
  const env = useEditorEnv();
  const styles = useStyles();
  const hasDoc = useEditor((s) => s.doc !== null);
  const windowOpen = useStore(importStore(env.store), (s) => s.phase === 'choose');
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (hasDoc && !windowOpen) return;
    const files = (e: DragEvent): boolean => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const onOver = (e: DragEvent): void => {
      if (!files(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setOver(true);
    };
    const onLeave = (e: DragEvent): void => {
      if (e.relatedTarget === null) setOver(false);
    };
    const onDrop = (e: DragEvent): void => {
      if (!files(e) || !e.dataTransfer) return;
      e.preventDefault();
      setOver(false);
      void importDropped(env, [...e.dataTransfer.items]).then((used) => {
        if (!used)
          env.store
            .getState()
            .notify('info', 'Para importar, solte a pasta do jogo ou arquivos do PowerPoint (.pptm, .pptx, .ppsm).');
      });
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      setOver(false);
    };
  }, [hasDoc, windowOpen, env]);
  return over ? (
    <div className={styles.hint} data-testid="import-drop-hint">
      Solte aqui para importar do PowerPoint — a pasta do jogo ou os arquivos .pptm, .pptx e .ppsm
    </div>
  ) : null;
}

/** Leitura do estado para os roteiros no Edge (nada que mude o editor). */
function TestHook() {
  const env = useEditorEnv();
  useEffect(() => {
    const g = globalThis as { __vnboboImport?: { state(): unknown } };
    const store = importStore(env.store);
    const hook = {
      state: () => store.getState(),
      /** Avisa a cada mudança de fase (roteiros: o instante exato do começo e do fim da conversão). */
      onPhase: (fn: (phase: string, at: number) => void): (() => void) => {
        let last = store.getState().phase as string;
        return store.subscribe((s) => {
          if (s.phase === last) return;
          last = s.phase;
          fn(s.phase, performance.now());
        });
      },
    };
    g.__vnboboImport = hook;
    return () => {
      if (g.__vnboboImport === hook) delete g.__vnboboImport;
    };
  }, [env]);
  return null;
}

export const IMPORT_OVERLAYS: readonly OverlayDef[] = [
  { id: 'import.report', order: 5, component: ReportPanel },
  { id: 'import.window', order: 42, component: ImportOverlay },
  { id: 'import.drop', order: 90, component: DropZone },
  { id: 'import.hook', order: 91, component: TestHook },
];
