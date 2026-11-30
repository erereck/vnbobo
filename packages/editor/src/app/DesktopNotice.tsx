/**
 * W20 (R1-06) — o editor é para o computador. No celular (tela estreita) do editor como site aparece esta tela, com a
 * saída (voltar à página do VNbobo) e "Continuar assim mesmo". PURO de estado: só olha a largura da janela.
 */
import { useState, type ReactNode } from 'react';

/** Abaixo desta largura (px) o editor não cabe. */
export const DESKTOP_MIN_WIDTH = 720;

/** A janela é estreita demais para o editor? */
export function isNarrowScreen(width: number): boolean {
  return width > 0 && width < DESKTOP_MIN_WIDTH;
}

export function DesktopNotice(props: { enabled: boolean; width?: number; children: ReactNode }) {
  const [dismissed, setDismissed] = useState(false);
  const width = props.width ?? (typeof window === 'undefined' ? 0 : window.innerWidth);
  if (!props.enabled || dismissed || !isNarrowScreen(width)) return <>{props.children}</>;
  const btn = {
    minHeight: 44,
    padding: '0 20px',
    borderRadius: 8,
    border: '1px solid #8886',
    font: 'inherit',
    cursor: 'pointer',
  } as const;
  return (
    <div
      data-testid="desktop-notice"
      style={{
        boxSizing: 'border-box',
        minHeight: '100%',
        padding: 24,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 16,
        font: '16px system-ui, sans-serif',
      }}
    >
      <h1 style={{ margin: 0, fontSize: 22 }}>O editor é para o computador</h1>
      <p style={{ margin: 0 }}>
        Para criar seu jogo, abra este endereço no Chrome ou no Edge do computador. No celular você pode jogar os jogos
        publicados.
      </p>
      <a href="../" style={{ ...btn, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        Voltar à página do VNbobo
      </a>
      <button type="button" style={btn} onClick={() => setDismissed(true)} data-testid="desktop-notice-continue">
        Continuar assim mesmo
      </button>
    </div>
  );
}
