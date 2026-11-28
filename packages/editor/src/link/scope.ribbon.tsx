/**
 * Jogo › Fala › **Aplicar a ▾** (`link.scope` — o controle planejado pelo arquiteto do editor; V02): o
 * MESMO seletor de alcance da barra de status, à vista também na faixa.
 */
import { LinkMultipleRegular } from '@fluentui/react-icons/svg/link-multiple';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { ScopeMenu } from './ScopeMenu.tsx';

function ScopeControl({ env, size, iconOnly = false }: RibbonControlProps) {
  return <ScopeMenu store={env.store} look={iconOnly ? 'iconOnly' : size === 'large' ? 'large' : 'small'} always />;
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'link.scope',
    label: 'Aplicar a',
    kind: 'menu',
    icon: LinkMultipleRegular,
    tip: 'Alcance da edição numa fala vinculada: só nesta fala, daqui em diante, a sequência toda ou todas as falas com o layout.',
    component: ScopeControl,
  },
];
