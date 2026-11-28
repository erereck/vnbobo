/**
 * O **Console** solto (Desenvolvedor › Console, `dev.console` — dono: L10; PLANO_F6 L10 (i)): um painel encaixado à
 * direita, por cima do editor E da prévia (o registro do jogo enquanto se joga). Com a prévia aberta ele fica EM
 * CIMA (logo abaixo da barra da apresentação), para não cobrir os botões de toque do jogo (↑ ↓ | Fogo ficam embaixo);
 * "Minimizar" o reduz à barra. Com o Editor de Scripts ENCAIXADO na prévia (Alt+F11 nela), o solto sai da frente do
 * código: o registro continua na aba Console da própria janela (e volta a aparecer quando a janela sai). O painel em
 * si (`console-panel.tsx`) é um bloco preguiçoso.
 */
import { lazy, Suspense } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { codeExt, patchCodeExt, toggleConsole } from '../code/view.ts';

const ConsolePanel = lazy(() => import('./console-panel.tsx'));

function ConsoleOverlay() {
  const env = useEditorEnv();
  const open = useEditor((s) => !!s.doc && codeExt(s.view).console === true);
  const min = useEditor((s) => codeExt(s.view).consoleMin === true);
  const preview = useEditor((s) => s.view.preview !== null);
  // o Editor de Scripts encaixado à direita da prévia: o solto (também à direita, por cima) cobriria o código
  const dockedScripts = useEditor(
    (s) => s.view.preview !== null && codeExt(s.view).open === true && codeExt(s.view).dock === true,
  );
  if (!open || dockedScripts) return null;
  return (
    <div
      role="region"
      aria-label="Console"
      data-testid="code-console-dock"
      data-min={min ? '1' : '0'}
      style={{
        position: 'fixed',
        right: 8,
        ...(preview ? { top: 48 } : { bottom: 8 }),
        width: 'min(560px, calc(100vw - 16px))',
        height: min ? 38 : 'min(280px, 40vh)',
        zIndex: 1160,
        boxShadow: '0 4px 18px rgba(0,0,0,0.45)',
        borderRadius: 6,
        overflow: 'hidden',
      }}
    >
      <Suspense fallback={null}>
        <ConsolePanel
          onClose={() => toggleConsole(env.store, false)}
          minimized={min}
          onMinimize={(v) => patchCodeExt(env.store, { consoleMin: v ? true : undefined })}
        />
      </Suspense>
    </div>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'code.console', order: 1160, component: ConsoleOverlay }];
