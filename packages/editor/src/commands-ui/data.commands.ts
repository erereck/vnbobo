/**
 * Comandos de DADOS (F6, L05 — PLANO_F6 L05): **Jogo › Variáveis e Dados › Dados** (`game.data`, o ID planejado
 * da L01) abre a janela Dados — as tabelas do jogo em grade (`src/data/`). As palavras do usuário na Pesquisar
 * comandos (PLANO_F6 §1.2 e o critério L05 (i)): "tabela", "dados", "planilha" — mais os nomes das tabelas que os
 * jogos usam (cartas, loja, inimigos, itens) e "csv"/"excel" (importar uma planilha).
 */
import { closeData, dataExt, openData } from '../data/view.ts';
import { st } from './helpers.ts';
import { BracesIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'game.data',
    label: 'Dados',
    tip: 'Tabelas do jogo em grade (cartas, inimigos, loja, itens da mochila), como uma planilha.',
    icon: BracesIcon,
    keywords: ['tabela', 'tabelas', 'planilha', 'dados', 'cartas', 'loja', 'inimigos', 'itens', 'csv', 'excel'],
    enabled: (env) => st(env).doc !== null,
    checked: (env) => dataExt(st(env).view).open === true,
    run: (env) => {
      if (dataExt(st(env).view).open) closeData(env.store);
      else openData(env.store);
    },
  },
];
