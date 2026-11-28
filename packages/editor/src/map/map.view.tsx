/**
 * Exibir › **Mapa do Jogo** (F6, L09) pelo ponto de extensão `VIEW_MODES` (L01): o modo `map` desenhado por cima da
 * área principal. Este arquivo entra no JS PRINCIPAL (o `import.meta.glob` dos modos é ansioso), por isso é só a
 * casca: a tela de verdade (`MapView.tsx` — `@xyflow/react`, o Worker do mapa, o layout) é um bloco PREGUIÇOSO,
 * baixado na 1ª abertura (critério L09 (e): o JS principal cresce ≤ 1 %).
 */
import { Spinner } from '@fluentui/react-components';
import { lazy, Suspense } from 'react';
import type { ViewModeDef, ViewModeProps } from '../app/view-modes.ts';

const MapView = lazy(() => import('./MapView.tsx'));

function MapMode(props: ViewModeProps) {
  return (
    <Suspense
      fallback={
        <div style={{ margin: 'auto' }}>
          <Spinner size="small" label="Abrindo o Mapa do Jogo…" />
        </div>
      }
    >
      <MapView {...props} />
    </Suspense>
  );
}

export const VIEW_MODES: readonly ViewModeDef[] = [{ id: 'map', order: 10, label: 'Mapa do Jogo', component: MapMode }];
