/**
 * Comando de interface da COMPACTAÇÃO OPCIONAL DOS IMPORTADOS (dono: V07 — docs/PLANO_F5.md; arquivo NOVO, dono
 * pelo nome, como os da V04/V05/V06): **Compactar falas…** (`compact.open`) abre a janela na seção atual (a do menu
 * da seção ou a do slide ativo). Sem tecla. Na faixa (Jogo) é pedido ao arquiteto do editor; até lá, os menus de
 * contexto da seção e das miniaturas (`src/compact/compact.menu.ts`) e a pesquisa de comandos.
 */
import { ArrowMinimizeRegular } from '@fluentui/react-icons/svg/arrow-minimize';
import { openCompactAt } from '../compact/state.ts';
import { currentSection } from '../thumbnails/sections.ts';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'compact.open',
    label: 'Compactar falas…',
    tip: 'Projeto importado: as falas de uma seção (ou do capítulo) que repetem o mesmo palco viram falas vinculadas com um layout de jogo — o jogo fica igual, os arquivos bem menores e a caixa passa a mudar num lugar só. Mostra tudo antes de mudar; Ctrl+Z desfaz.',
    icon: ArrowMinimizeRegular,
    enabled: (env) => st(env).doc !== null && currentSection(env) !== null,
    run: (env) => openCompactAt(env.store, currentSection(env)),
  },
];
