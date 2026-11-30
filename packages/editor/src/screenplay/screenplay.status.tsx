/**
 * Barra de status (ponto `*.status.tsx`): "Gerado do roteiro · em migração" quando o projeto aberto tem a marca do
 * gerador e ainda está em migração — a dica explica o que sobrevive a uma atualização (F8.03c). Dono: F8.03c.
 */
import type { StatusItemDef } from '../app/extensions.tsx';
import { useScreenplayStatus } from './generated.ts';
import { GENERATED_MIGRATING_TEXT, GENERATED_STATUS_LABEL } from './protocol.ts';

function GeneratedStatus() {
  const s = useScreenplayStatus();
  if (!s?.generated || s.state === 'owned') return null;
  return (
    <span data-testid="screenplay-status" title={GENERATED_MIGRATING_TEXT} style={{ whiteSpace: 'nowrap' }}>
      {GENERATED_STATUS_LABEL}
    </span>
  );
}

export const STATUS_ITEMS: readonly StatusItemDef[] = [
  // W20: o estado "gerado do roteiro" vem do servidor (`needsServer`)
  { id: 'screenplay.generated', order: 40, side: 'start', component: GeneratedStatus, needsServer: true },
];
