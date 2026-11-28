/**
 * PONTO DE EXTENSÃO dos MODOS DE EXIBIÇÃO (F6, L01 — `VIEW_MODES`): um modo além de Normal e Classificação de
 * Slides (o Mapa do Jogo da L09), no molde dos pontos da W9 — arquivo da TAREFA recolhido por `import.meta.glob`,
 * contrato tipado aqui (PURO: só tipos e a função de recolher), exemplo testado em
 * `test/f6-extension-points.test.tsx`.
 *
 * Arquivo da tarefa: `src/<área>/<nome>.view.tsx` exportando `VIEW_MODES: ViewModeDef[]`. O modo fica ATIVO quando
 * `view.mode === def.id` — o comando da tarefa (ex. `view.map` em `commands-ui/map.commands.ts`) faz
 * `setView({ mode: 'map' })`; Normal e Classificação de Slides (`view.normal`/`view.slideSorter`) saem dele. O
 * componente é desenhado por cima da ÁREA PRINCIPAL (miniaturas + palco + painel, entre a faixa e a barra de
 * status — `main-area.ts`), como a Classificação; some com uma janela modal aberta e volta depois. Não é modal: os
 * atalhos do app continuam (Ctrl+Z, F5…). Sem arquivo da tarefa, nada muda na tela.
 *
 * Regras: definições pela ordem do caminho → `order` → `id` (`collectContributions`; ID repetido = erro); o ID
 * não pode ser `normal` nem `sorter`; o arquivo da tarefa não importa o Shell.
 */
import type { ComponentType } from 'react';
import { collectContributions, type ContributionDef } from './collect.ts';
import type { MainArea } from './main-area.ts';

/** IDs dos modos que a janela já tem (não podem ser de extensão). */
export const BUILTIN_VIEW_MODES = ['normal', 'sorter'] as const;

export interface ViewModeProps {
  /** Onde o modo está desenhado (px da janela). */
  readonly area: MainArea;
}

export interface ViewModeDef extends ContributionDef {
  /** ID do modo = o valor de `view.mode` (`map`). */
  readonly id: string;
  /** Nome do modo ("Mapa do Jogo") — o rótulo da região para o leitor de tela. */
  readonly label: string;
  readonly component: ComponentType<ViewModeProps>;
}

/** Módulo `src/<área>/<nome>.view.tsx`. */
export interface ViewModesModule {
  readonly VIEW_MODES: readonly ViewModeDef[];
}

/** As definições recolhidas (puro; o app passa o `import.meta.glob`). ID `normal`/`sorter` = erro. */
export function collectViewModes(modules: Readonly<Record<string, unknown>>): ViewModeDef[] {
  const defs = collectContributions<ViewModeDef>(modules, 'VIEW_MODES', 'Modos de exibição');
  for (const d of defs)
    if ((BUILTIN_VIEW_MODES as readonly string[]).includes(d.id))
      throw new Error(`Modos de exibição: o ID "${d.id}" é de um modo da janela`);
  return defs;
}
