/**
 * Comandos de ARQUIVO (E02) — os mesmos IDs, atalhos e perfis dos planejados em `builtin.ts`:
 * Salvar (Ctrl+B no perfil português, Ctrl+S no inglês; Shift+F12), Salvar como (F12), Abrir pasta
 * (Ctrl+O, Ctrl+F12), Novo projeto, Informações, Fechar e Jogo › Tela de Título. Todos rodam depois
 * do `flushPending` do registro (texto digitado entra antes de gravar).
 */
import type { EditorEnv } from '../app/env.tsx';
import { uiClose, uiOpenFolder, uiSave } from '../app/backstage/actions.ts';
import { openForm } from '../app/backstage/dialogs.ts';
import { ioView } from '../io/view.ts';
import { hasDoc, st } from './helpers.ts';
import { OpenIcon, SaveIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

const readOnly = (env: EditorEnv): boolean => ioView(st(env)).readOnly !== null;

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'file.save',
    label: 'Salvar',
    tip: 'Grava as alterações na pasta do projeto (só o que mudou).',
    icon: SaveIcon,
    keys: ['Ctrl+S', 'Shift+F12'],
    // PowerPoint em português: Ctrl+B salva (Ctrl+S é o sublinhado) — pergunta 6 do PLANO_F4
    keysByProfile: { pt: ['Ctrl+B', 'Shift+F12'] },
    global: true,
    // somente leitura (exemplo, 2ª aba): como no PowerPoint, Salvar abre o "Salvar como"
    enabled: hasDoc,
    describe: (env) => (readOnly(env) ? 'Salvar — somente leitura: abre o Salvar como (F12)' : 'Salvar'),
    run: async (env) => void (await uiSave(env)),
  },
  {
    id: 'file.saveAs',
    label: 'Salvar como…',
    tip: 'Copia o projeto inteiro (com imagens e sons) para outra pasta e continua editando a cópia (F12).',
    keys: ['F12'],
    global: true,
    enabled: hasDoc,
    run: (env) => void openForm(env.store, 'saveAs'),
  },
  {
    id: 'file.open',
    label: 'Abrir pasta…',
    tip: 'Abre uma pasta de projeto do computador (Ctrl+O).',
    icon: OpenIcon,
    keys: ['Ctrl+O', 'Ctrl+F12'],
    global: true,
    run: async (env) => void (await uiOpenFolder(env)),
  },
  {
    id: 'file.new',
    label: 'Novo projeto',
    tip: 'Cria um jogo novo a partir de um modelo (Em branco ou Novela visual).',
    run: (env) => void openForm(env.store, 'new'),
  },
  {
    id: 'file.info',
    label: 'Informações',
    tip: 'Título, autores, capa e configurações do jogador (velocidade do texto, slots de save…).',
    enabled: hasDoc,
    run: (env) => void openForm(env.store, 'info'),
  },
  {
    id: 'file.close',
    label: 'Fechar',
    tip: 'Fecha o projeto (pergunta se quer salvar as alterações).',
    enabled: hasDoc,
    run: async (env) => void (await uiClose(env)),
  },
  {
    id: 'game.titleScreen',
    label: 'Tela de Título',
    tip: 'O título e a capa do jogo na tela de título do jogador.',
    enabled: hasDoc,
    run: (env) => void openForm(env.store, 'titleScreen'),
  },
];
