/**
 * Comandos da JANELA (dono: E03 — PLANO_F4 §3): Arquivo › Opções, Desenvolvedor › JSON do Objeto e
 * a caixa Pesquisar. Os gerais (Desfazer, Refazer, zoom, painéis, Ctrl+F1) moram em `builtin.ts`.
 */
import { OPTIONS_EXT } from '../app/preferences.ts';
import { hasDoc, st } from './helpers.ts';
import { BracesIcon, OptionsIcon, SearchIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'file.options',
    label: 'Opções',
    tip: 'Unidades de medida, guia Desenvolvedor e atalhos de teclado (PowerPoint em português ou em inglês).',
    icon: OptionsIcon,
    run: (env) => st(env).setViewExt(OPTIONS_EXT, true),
  },
  {
    id: 'dev.inspector',
    label: 'JSON do Objeto',
    tip: 'Mostra, somente para leitura, o JSON do objeto selecionado (ou do slide) como o projeto grava.',
    icon: BracesIcon,
    enabled: hasDoc,
    checked: (env) => st(env).view.taskPane === 'inspector',
    run: (env) => st(env).setView({ taskPane: st(env).view.taskPane === 'inspector' ? null : 'inspector' }),
  },
  {
    id: 'app.search',
    label: 'Pesquisar comandos',
    tip: 'Procura um comando pelo nome e roda (como o "Diga-me" do Office).',
    icon: SearchIcon,
    // padrão provisório (pergunta 6): Alt+G no Office em português ("Diga-me"), Alt+Q no inglês
    keys: ['Alt+Q'],
    keysByProfile: { pt: ['Alt+G', 'Alt+Q'] },
    global: true,
    run: () => {
      const input = document.querySelector<HTMLInputElement>('[data-testid="command-search"] input');
      input?.focus();
      input?.select();
    },
  },
];
