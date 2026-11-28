/**
 * LABIRINTO DE HOVER do ep3 (139–147) com a regra de toque da DIRECAO #22. Dono: G5 (`docs/PLANO_F2.md`).
 *
 * DECISÃO DA G5: NÃO É MÓDULO — a correção é uma REGRA DE DADOS (`rules.ts`: o clique do alvo vira hover por
 * arrasto desde a zona de início; pedido à G8, `hoverGoals` no perfil) JUNTO com o CURSOR DE TOQUE do runtime
 * (`cursor.ts` é o modelo de referência; pedido 7 à G7). Motivos (CONTRACT, seção G5): o runtime já tem o hover
 * por arrasto com zona de início e o teste de toque exato (um módulo só veria caixas alinhadas); o labirinto segue
 * jogável sem registro de módulo e no modo história (com módulo, "Pular minigames" trocaria as 5 fases por cartões
 * e esconderia o final secreto); a mesma regra serve aos labirintos do JANTAR e aos que o editor criar. Este
 * `MODULE` fica como `stub` NÃO USADO (nenhum projeto declara `builtin:hovermaze`) até o arquiteto decidir o
 * registro (pedido 6 da G5).
 *
 * Este arquivo só exporta o `MODULE` e a regra de dados. As ferramentas de TESTE e de ROTEIRO (o bot `bot.ts`, a
 * régua de precisão `tolerance.ts`, o modelo do cursor `cursor.ts`, as constantes `config.ts`) são importadas pelo
 * próprio arquivo — não entram no registro nem no player por este barril (antes dependia do tree-shaking).
 */
import { NotImplementedError } from '@vnbobo/format';
import { defineGame } from '../kit/define.ts';
import type { BuiltinModule } from '../types.ts';

export {
  applyHoverGoals,
  asHoverGoal,
  clickNavObjects,
  hasNavigation,
  hoverNavObjects,
  inZone,
  isHoverMazeSlide,
  navDestinations,
  startZoneRects,
} from './rules.ts';
export type { GoalMatcher, HoverGoalsResult } from './rules.ts';

export const MODULE: BuiltinModule = {
  name: 'hovermaze',
  title: 'Labirinto',
  status: 'stub',
  owner: 'G5',
  module: defineGame({
    id: 'hovermaze',
    title: 'Labirinto',
    create() {
      throw new NotImplementedError(
        'hovermaze não é módulo (decisão G5): o labirinto de hover é do runtime + regra de dados hoverGoals',
      );
    },
  }),
};
