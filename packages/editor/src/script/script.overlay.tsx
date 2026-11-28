/**
 * O MODO ROTEIRO por cima do PALCO (dono: V03 — docs/PLANO_F5.md V03). Contorno de um modo de exibição: o
 * `ViewState.mode` (Normal/Classificação) e o `Shell` são do arquiteto do editor (pedido no CONTRACT: um modo
 * "Roteiro" de verdade); aqui uma sobreposição sem janela ocupa EXATAMENTE a área do palco (`#panel-canvas`,
 * acompanhando o tamanho dos painéis): a faixa, as miniaturas (clicar escolhe a linha), a aba Fala e a barra
 * de status continuam à vista e valendo. Não é modal: os atalhos do editor continuam.
 */
import { makeStyles, tokens } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor } from '../app/env.tsx';
import { ScriptView } from './ScriptView.tsx';
import { isScriptOpen } from './state.ts';

/** O painel do palco no `Shell` (o Modo Roteiro ocupa o lugar dele). */
export const STAGE_PANEL_ID = 'panel-canvas';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const useStyles = makeStyles({
  host: {
    position: 'fixed',
    // por cima do palco (camadas do editor) e por baixo dos menus/janelas do Fluent (portais no fim do body)
    zIndex: 2,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground2,
    boxShadow: `inset 0 0 0 1px ${tokens.colorNeutralStroke2}`,
  },
});

function stageBox(): Box | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(STAGE_PANEL_ID) ?? document.querySelector(`[data-panel-id="${STAGE_PANEL_ID}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function ScriptOverlay() {
  const open = useEditor((s) => isScriptOpen(s.view) && s.doc !== null);
  const styles = useStyles();
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!open) return;
    const update = (): void => {
      const b = stageBox();
      setBox((prev) =>
        prev && b && prev.left === b.left && prev.top === b.top && prev.width === b.width && prev.height === b.height
          ? prev
          : b,
      );
    };
    update();
    const el = document.getElementById(STAGE_PANEL_ID) ?? document.querySelector(`[data-panel-id="${STAGE_PANEL_ID}"]`);
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(update) : null;
    if (ro && el) ro.observe(el);
    window.addEventListener('resize', update);
    // os painéis podem mudar de lugar sem mudar de tamanho (a faixa recolhe): confere a cada quadro, barato
    let raf = 0;
    const tick = (): void => {
      update();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
      cancelAnimationFrame(raf);
    };
  }, [open]);
  if (!open) return null;
  // sem o painel do palco (testes sem o `Shell`): ocupa a janela
  const style = box
    ? { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }
    : { left: 0, top: 0, right: 0, bottom: 0 };
  return (
    <div className={styles.host} style={style} data-testid="script-overlay">
      <ScriptView />
    </div>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'script.view', order: 5, component: ScriptOverlay }];
