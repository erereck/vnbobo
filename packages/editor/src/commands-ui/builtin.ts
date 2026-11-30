/**
 * Comandos de interface GERAIS (janela, desfazer, exibir — dono E03) + os PLANEJADOS do editor
 * v1. Os comandos de cada área moram no arquivo da tarefa dona, `commands-ui/<área>.commands.ts`
 * (recolhido por `createRegistry`): slides e navegação em `thumbnails.commands.ts` (E04), objetos
 * do palco em `canvas.commands.ts` (E05), Organizar em `arrange.commands.ts` (E06)… Um comando
 * real substitui o planejado de mesmo ID. Planejados aparecem desabilitados na faixa; a tecla
 * deles é segurada e a barra de mensagens diz "em breve" (`shortcuts.ts`).
 */
import type { EditorEnv } from '../app/env.tsx';
import { withoutServerOnly } from '../app/collect.ts';
import type { TaskPaneId } from '../doc/store.ts';
import { slidesFocus, st } from './helpers.ts';
import {
  ActionIcon,
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AnimationIcon,
  BracesIcon,
  BoldIcon,
  ClearFormattingIcon,
  CopyIcon,
  CutIcon,
  DeveloperIcon,
  DrawIcon,
  FontGrowIcon,
  FontShrinkIcon,
  FormatPaneIcon,
  GameIcon,
  ImageIcon,
  ItalicIcon,
  JustifyIcon,
  LinkIcon,
  OpenIcon,
  PasteIcon,
  PlayCurrentIcon,
  PlayIcon,
  RedoIcon,
  SaveIcon,
  SearchIcon,
  SelectionPaneIcon,
  StrikeIcon,
  TextboxIcon,
  UnderlineIcon,
  TransitionIcon,
  UndoIcon,
  ZoomFitIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './icons.ts';
import { UiCommandRegistry, type UiCommand } from './registry.ts';

/** Passos do zoom (como o controle deslizante do PowerPoint). */
export const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

function stepZoom(env: EditorEnv, dir: 1 | -1): void {
  const { view } = st(env);
  const z = view.zoom === 'fit' ? view.effectiveZoom : view.zoom;
  const next =
    dir > 0 ? (ZOOM_STEPS.find((s) => s > z + 1e-3) ?? z) : ([...ZOOM_STEPS].reverse().find((s) => s < z - 1e-3) ?? z);
  st(env).setView({ zoom: next });
}

function togglePane(pane: TaskPaneId) {
  return (env: EditorEnv): void => {
    const { view } = st(env);
    st(env).setView({ taskPane: view.taskPane === pane ? null : pane });
  };
}

export const BUILTIN_COMMANDS: readonly UiCommand[] = [
  // --- barra de acesso rápido ---------------------------------------------------------
  {
    id: 'edit.undo',
    label: 'Desfazer',
    tip: 'Desfaz a última alteração (Ctrl+Z).',
    icon: UndoIcon,
    keys: ['Ctrl+Z'],
    // a dica diz O QUÊ, como o PowerPoint: "Desfazer Duplicar slide"
    describe: (env) => {
      const what = st(env).undoLabel();
      return what ? `Desfazer ${what}` : 'Desfazer';
    },
    enabled: (env) => st(env).canUndo(),
    run: (env) => void st(env).undo(),
  },
  {
    id: 'edit.redo',
    label: 'Refazer',
    tip: 'Refaz o que foi desfeito (Ctrl+Y).',
    icon: RedoIcon,
    keys: ['Ctrl+Y', 'Ctrl+Shift+Z'],
    describe: (env) => {
      const what = st(env).redoLabel();
      return what ? `Refazer ${what}` : 'Refazer';
    },
    enabled: (env) => st(env).canRedo(),
    run: (env) => void st(env).redo(),
  },
  // --- Exibir -------------------------------------------------------------------------
  {
    id: 'view.zoomFit',
    label: 'Ajustar à Janela',
    icon: ZoomFitIcon,
    checked: (env) => st(env).view.zoom === 'fit',
    run: (env) => st(env).setView({ zoom: 'fit' }),
  },
  { id: 'view.zoomIn', label: 'Ampliar', icon: ZoomInIcon, keys: ['Ctrl+='], run: (env) => stepZoom(env, 1) },
  { id: 'view.zoomOut', label: 'Reduzir', icon: ZoomOutIcon, keys: ['Ctrl+-'], run: (env) => stepZoom(env, -1) },
  { id: 'view.zoom100', label: '100%', run: (env) => st(env).setView({ zoom: 1 }) },
  {
    id: 'view.notes',
    label: 'Anotações',
    checked: (env) => st(env).view.notesVisible,
    run: (env) => st(env).setView({ notesVisible: !st(env).view.notesVisible }),
  },
  {
    id: 'view.selectionPane',
    label: 'Painel de Seleção',
    tip: 'Lista os objetos do slide: nomes, ordem e visibilidade (Alt+F10).',
    icon: SelectionPaneIcon,
    keys: ['Alt+F10'],
    checked: (env) => st(env).view.taskPane === 'selection',
    run: togglePane('selection'),
  },
  {
    id: 'view.ribbonToggle',
    label: 'Recolher a Faixa de Opções',
    keys: ['Ctrl+F1'],
    global: true,
    run: (env) => st(env).setView({ ribbonCollapsed: !st(env).view.ribbonCollapsed }),
  },
  {
    id: 'view.developer',
    label: 'Guia Desenvolvedor',
    tip: 'Mostra a guia Desenvolvedor (scripts, módulos, JSON do objeto).',
    icon: DeveloperIcon,
    checked: (env) => st(env).view.developer,
    run: (env) => st(env).setView({ developer: !st(env).view.developer }),
  },
];

/**
 * Comandos PLANEJADOS do editor v1 (docs/EDITOR.md §3.2): aparecem na faixa desabilitados; a
 * tecla deles é do editor desde já. A tarefa entrega o comando com o MESMO ID num arquivo próprio
 * `commands-ui/<área>.commands.ts` — sem editar este arquivo nem `tabs.ts`.
 */
function planned(id: string, label: string, task: string, extra: Partial<UiCommand> = {}): UiCommand {
  return { id, label, pending: task, run: () => undefined, ...extra };
}

export const PLANNED_COMMANDS: readonly UiCommand[] = [
  // Arquivo (Backstage)
  planned('file.new', 'Novo projeto', 'E02'),
  planned('file.open', 'Abrir pasta…', 'E02', { icon: OpenIcon, keys: ['Ctrl+O', 'Ctrl+F12'], global: true }),
  planned('file.save', 'Salvar', 'E02', {
    tip: 'Grava as seções alteradas na pasta do projeto.',
    icon: SaveIcon,
    keys: ['Ctrl+S', 'Shift+F12'],
    // PowerPoint em português: Ctrl+B salva (Ctrl+S é o sublinhado) — a confirmar (pergunta 6)
    keysByProfile: { pt: ['Ctrl+B', 'Shift+F12'] },
    global: true,
  }),
  planned('file.saveAs', 'Salvar como…', 'E02', { keys: ['F12'], global: true }),
  planned('file.info', 'Informações', 'E02', {
    tip: 'Título, autores, capa e configurações do jogador (velocidade do texto, slots de save…).',
  }),
  planned('file.close', 'Fechar', 'E02'),
  // (Opções e JSON do Objeto são do E03 e já existem: `shell.commands.ts`)
  // Área de Transferência
  planned('clipboard.paste', 'Colar', 'E06', { icon: PasteIcon, keys: ['Ctrl+V'] }),
  planned('clipboard.pasteSpecial', 'Colar Especial…', 'E06', { keys: ['Ctrl+Alt+V'] }),
  planned('clipboard.cut', 'Recortar', 'E06', { icon: CutIcon, keys: ['Ctrl+X'] }),
  planned('clipboard.copy', 'Copiar', 'E06', { icon: CopyIcon, keys: ['Ctrl+C'] }),
  planned('clipboard.formatPainter', 'Pincel de Formatação', 'E06'),
  planned('clipboard.copyFormat', 'Copiar Formatação', 'E06', { keys: ['Ctrl+Shift+C'] }),
  planned('clipboard.pasteFormat', 'Colar Formatação', 'E06', { keys: ['Ctrl+Shift+V'] }),
  // Slides / seções / modos
  planned('section.add', 'Adicionar Seção', 'E04'),
  planned('slide.moveUp', 'Mover Slide para Cima', 'E04', {
    keys: ['Ctrl+ArrowUp'],
    scope: 'slides',
    keyWhen: slidesFocus,
  }),
  planned('slide.moveDown', 'Mover Slide para Baixo', 'E04', {
    keys: ['Ctrl+ArrowDown'],
    scope: 'slides',
    keyWhen: slidesFocus,
  }),
  planned('view.normal', 'Normal', 'E04'),
  planned('view.slideSorter', 'Classificação de Slides', 'E04'),
  // Localizar / Substituir (E04, com o índice de texto do SlidePicker)
  planned('find.find', 'Localizar', 'E04', {
    tip: 'Procura texto, nome de objeto, anotações, nome ou número de slide ("ep2 705"; "ep2 #705" = posição no .pptm). F3 = próximo.',
    icon: SearchIcon,
    keys: ['Ctrl+F'],
    keysByProfile: { pt: ['Ctrl+L', 'Ctrl+F'] },
    global: true,
  }),
  planned('find.next', 'Localizar Próxima', 'E04', { keys: ['F3'], global: true }),
  planned('find.prev', 'Localizar Anterior', 'E04', { keys: ['Shift+F3'], global: true }),
  planned('find.replace', 'Substituir…', 'E04', {
    keys: ['Ctrl+H'],
    keysByProfile: { pt: ['Ctrl+U', 'Ctrl+H'] },
    global: true,
  }),
  planned('find.replaceFonts', 'Substituir Fontes…', 'E04'),
  // Fonte / Parágrafo (texto rico). Perfil `pt` = PowerPoint em português (docs/EDITOR.md §3.6).
  planned('text.bold', 'Negrito', 'E09', { icon: BoldIcon, keys: ['Ctrl+B'], keysByProfile: { pt: ['Ctrl+N'] } }),
  planned('text.italic', 'Itálico', 'E09', { icon: ItalicIcon, keys: ['Ctrl+I'] }),
  planned('text.underline', 'Sublinhado', 'E09', {
    icon: UnderlineIcon,
    keys: ['Ctrl+U'],
    keysByProfile: { pt: ['Ctrl+S'] },
  }),
  planned('text.strike', 'Tachado', 'E09', { icon: StrikeIcon }),
  // `<`, `>`, `[` e `]` pela POSIÇÃO da tecla (`KeyboardEvent.code` — ABNT2, `shortcuts.ts`)
  planned('text.grow', 'Aumentar Tamanho da Fonte', 'E09', {
    icon: FontGrowIcon,
    keys: ['Ctrl+Shift+>', 'Ctrl+]'],
  }),
  planned('text.shrink', 'Diminuir Tamanho da Fonte', 'E09', {
    icon: FontShrinkIcon,
    keys: ['Ctrl+Shift+<', 'Ctrl+['],
  }),
  planned('text.clearFormatting', 'Limpar Toda a Formatação', 'E09', {
    icon: ClearFormattingIcon,
    keys: ['Ctrl+Space'],
  }),
  planned('text.edit', 'Editar Texto', 'E09', { keys: ['F2'], scope: 'canvas' }),
  planned('text.alignLeft', 'Alinhar à Esquerda', 'E09', {
    icon: AlignLeftIcon,
    keys: ['Ctrl+L'],
    // perfil `pt`: o Ctrl+L é o Localizar; Ctrl+Q como no Office em português (Word pt-BR) —
    // PADRÃO até o print/teste do PowerPoint do Erick (PLANO_F4, pergunta 6)
    keysByProfile: { pt: ['Ctrl+Q'] },
  }),
  planned('text.alignCenter', 'Centralizar', 'E09', { icon: AlignCenterIcon, keys: ['Ctrl+E'] }),
  planned('text.alignRight', 'Alinhar à Direita', 'E09', { icon: AlignRightIcon, keys: ['Ctrl+R'] }),
  planned('text.justify', 'Justificar', 'E09', { icon: JustifyIcon, keys: ['Ctrl+J'] }),
  // Desenho / Organizar / Palco
  planned('object.group', 'Agrupar', 'E06', { keys: ['Ctrl+G'] }),
  planned('object.ungroup', 'Desagrupar', 'E06', { keys: ['Ctrl+Shift+G'] }),
  planned('object.selectAll', 'Selecionar Tudo', 'E05', {
    keys: ['Ctrl+A'],
    // Ctrl+T numa ABA comum abre outra aba (o Chromium não entrega): Ctrl+A fica como reserva
    keysByProfile: { pt: ['Ctrl+T', 'Ctrl+A'] },
  }),
  planned('object.rotateLeft', 'Girar 15° à Esquerda', 'E05', { keys: ['Alt+ArrowLeft'], scope: 'canvas' }),
  planned('object.rotateRight', 'Girar 15° à Direita', 'E05', { keys: ['Alt+ArrowRight'], scope: 'canvas' }),
  // Inserir / Desenhar / Design
  planned('insert.textbox', 'Caixa de Texto', 'E08', { icon: TextboxIcon }),
  planned('insert.image', 'Imagens', 'E08', { icon: ImageIcon }),
  planned('insert.audio', 'Áudio', 'E08'),
  planned('insert.link', 'Link', 'E11', {
    tip: 'Liga o objeto (ou o texto selecionado) a outro slide: Primeiro, Último, Próximo, Anterior ou um slide da lista — como o "Colocar neste Documento" do PowerPoint.',
    icon: LinkIcon,
    keys: ['Ctrl+K'],
  }),
  planned('insert.action', 'Ação', 'E11', {
    tip: 'Configurações de Ação do objeto selecionado: ao clicar/tocar e ao passar o mouse/arrastar o dedo.',
    icon: ActionIcon,
  }),
  planned('link.edit', 'Editar Link…', 'E11', { tip: 'Muda o destino do link do objeto ou do texto.' }),
  planned('link.remove', 'Remover Link', 'E11'),
  planned('insert.hotspot', 'Área de Toque', 'E11', {
    tip: 'Retângulo invisível que recebe toque/hover (tracejado só no editor).',
  }),
  planned('insert.variableLabel', 'Rótulo de Variável', 'E11', { tip: 'Texto com {Placar} que acompanha a variável.' }),
  planned('insert.textInput', 'Campo de Texto', 'E11', { tip: 'O jogador digita (nome, senha) numa variável.' }),
  planned('draw.pen', 'Desenhar Forma Livre', 'E08', { icon: DrawIcon }),
  planned('design.background', 'Formatar Plano de Fundo', 'E08'),
  planned('view.formatPane', 'Formatar', 'E08', {
    tip: 'Painel Formatar Forma/Imagem/Plano de Fundo.',
    icon: FormatPaneIcon,
  }),
  // Formato da Imagem / Reprodução (contextuais)
  planned('picture.crop', 'Cortar', 'E05'),
  planned('picture.reset', 'Redefinir Imagem', 'E08'),
  planned('picture.removeBackground', 'Remover Plano de Fundo', 'F7', {
    tip: 'Até lá: "Remover tela de fundo" do Paint do Windows e cole o PNG (a transparência é preservada).',
  }),
  planned('playback.play', 'Reproduzir', 'E08'),
  planned('playback.background', 'Reproduzir em Segundo Plano', 'E08', {
    tip: 'Vira música de fundo: deste slide até o slide escolhido (bgm explícito na faixa toda).',
  }),
  // Transições / Animações
  planned('transition.preview', 'Visualizar', 'E10', { tip: 'Mostra a transição deste slide.', icon: TransitionIcon }),
  planned('transition.applyAll', 'Aplicar a Todos', 'E10'),
  planned('animation.preview', 'Visualizar', 'E10', {
    tip: 'Toca as animações deste slide no palco.',
    icon: AnimationIcon,
  }),
  planned('animation.pane', 'Painel de Animação', 'E10', { icon: AnimationIcon }),
  planned('animation.painter', 'Pincel de Animação', 'E10', {
    tip: 'Copia a animação para outro objeto ou para os objetos SEMELHANTES (mesmo papel, forma e lugar, ou mesmo nome) nos slides selecionados.',
    keys: ['Alt+Shift+C'],
  }),
  planned('animation.moveEarlier', 'Mover Antes', 'E10'),
  planned('animation.moveLater', 'Mover Depois', 'E10'),
  // Apresentação de Slides (prévia = runtime/dom do player)
  planned('show.fromStart', 'Do Começo', 'E12', {
    tip: 'Joga o capítulo atual desde o início, com o estado inicial (F5).',
    icon: PlayIcon,
    keys: ['F5'],
    global: true,
  }),
  planned('show.fromCurrent', 'Do Slide Atual', 'E12', {
    tip: 'Joga a partir do slide selecionado (Shift+F5).',
    icon: PlayCurrentIcon,
    keys: ['Shift+F5'],
    global: true,
  }),
  planned('show.fromGameStart', 'Do Começo do Jogo', 'E12', { tip: 'Tela de título e Novo Jogo, como o jogador.' }),
  planned('show.phone', 'Jogar no Celular', 'E12', { tip: 'QR code para abrir a prévia no celular da mesma rede.' }),
  // Jogo (camada sem código)
  planned('game.actionSettings', 'Configurações de Ação', 'E11', {
    tip: 'O que acontece ao tocar/clicar ou ao passar o dedo/mouse no objeto (sem código).',
    icon: ActionIcon,
  }),
  planned('game.slideEvents', 'Ao Entrar/Sair do Slide', 'E11'),
  planned('game.uiElement', 'Recebe Toque', 'E11', {
    tip: 'Num slide "Ao tocar em qualquer lugar", só objetos marcados recebem o toque (ui).',
  }),
  planned('game.choices', 'Escolhas', 'E11'),
  planned('game.variables', 'Variáveis', 'E11'),
  planned('game.titleScreen', 'Tela de Título', 'E02', { tip: 'Título, capa e o slide desenhado da tela de título.' }),
  planned('game.music', 'Músicas', 'E08', { tip: 'Faixas de música do projeto e onde tocam.' }),
  planned('game.verify', 'Verificar Jogo', 'E13', { icon: GameIcon }),
  planned('game.publish', 'Publicar', 'E13'),
  // Fala v0 (E15, F4 — sem mudar o formato; na F5 os MESMOS IDs passam a criar slide vinculado)
  planned('speech.newLine', 'Nova Fala', 'E15', {
    tip: 'Próxima fala: duplica o slide, esvazia a caixa de fala e mantém o falante (Enter no Painel de Fala).',
    keys: ['Ctrl+Enter'],
  }),
  planned('speech.characters', 'Personagens', 'E15', {
    tip: 'Nome, cor e ícone de cada personagem (a etiqueta e a caixa de fala usam).',
  }),
  ...Array.from({ length: 9 }, (_, i) =>
    planned(`speech.speaker${i + 1}`, `Falante ${i + 1}`, 'E15', {
      tip: `Troca o falante da fala para o ${i + 1}º personagem: nome, cores da caixa e ícone de uma vez.`,
      keys: [`Ctrl+${i + 1}`],
    }),
  ),
  planned('speech.script', 'Modo Roteiro', 'F5'),
  planned('view.master', 'Slide Mestre', 'F5', { tip: 'Layouts de jogo (caixa de fala, nome, retrato, avançar).' }),
  // Exibir
  planned('view.showHidden', 'Mostrar Objetos Ocultos', 'E05'),
  planned('view.rulers', 'Réguas', 'E06'),
  planned('view.guides', 'Guias', 'E06'),
  // F6 — lógica sem código e scripts (PLANO_F6 §3: os IDs planejados; cada tarefa entrega o real com o MESMO ID).
  // As palavras do usuário (`keywords`) são as da PLANO_F6 §1.2 — a tarefa ajusta as do comando dela (T0).
  ...F6_PLANNED_COMMANDS(),
];

/** IDs de comando planejados pela F6 (PLANO_F6 §3). */
export const F6_PLANNED_COMMAND_IDS = [
  'game.data',
  'game.slideRules',
  'game.hud',
  'game.chapterRules',
  'slide.showWhen',
  'slide.hideHud',
  'component.edit',
  'component.convert',
  'view.map',
  'dev.scripts',
  'dev.newScript',
  'dev.console',
  'dev.rewriteMacro',
] as const;

function F6_PLANNED_COMMANDS(): UiCommand[] {
  const f6 = (id: (typeof F6_PLANNED_COMMAND_IDS)[number], label: string, extra: Partial<UiCommand>): UiCommand =>
    planned(id, label, 'F6', extra);
  return [
    // Jogo › Variáveis e Dados (L05)
    f6('game.data', 'Dados', {
      tip: 'Tabelas do jogo em grade (cartas, inimigos, loja, itens da mochila), como uma planilha.',
      icon: BracesIcon,
      keywords: ['tabela', 'tabelas', 'planilha', 'cartas', 'loja', 'inimigos', 'itens'],
    }),
    // Jogo › Interação (L06): o modo Slide das Configurações de Ação, nas regras
    f6('game.slideRules', 'Regras do Slide…', {
      tip: 'O que acontece sozinho neste slide: quando uma condição fica verdadeira, a cada N segundos, quando variáveis mudam.',
      keywords: ['regra', 'regras', 'se', 'quando', 'condicao', 'a cada', 'segundos'],
    }),
    // Jogo › Projeto (L08 / L06)
    f6('game.hud', 'HUD do Capítulo (placar, vida, mochila)…', {
      tip: 'Placar, vida, dinheiro e mochila que aparecem por cima de todos os slides do capítulo — sem copiar slide.',
      keywords: [
        'hud',
        'placar',
        'pontos',
        'pontuacao',
        'vida',
        'barra',
        'energia',
        'dinheiro',
        'mochila',
        'todos os slides',
        'todas as telas',
        'aparecer sempre',
      ],
    }),
    f6('game.chapterRules', 'Regras do Capítulo…', {
      tip: 'Regras que valem em todos os slides do capítulo (ex.: quando Vida ≤ 0 → Fim de jogo).',
      keywords: ['regra', 'regras', 'se', 'quando', 'condicao', 'perder', 'game over', 'tentar de novo'],
    }),
    // Apresentação de Slides › Configurar (ao lado de Ocultar Slide) e menu da miniatura (L06)
    f6('slide.showWhen', 'Mostrar na sequência só quando…', {
      tip: '"Próximo" pula este slide enquanto a condição for falsa (como um slide oculto); um link para ele entra mesmo assim.',
      keywords: ['esconder slide', 'pular slide', 'pular', 'condicao', 'ocultar', 'mostrar quando'],
    }),
    // Design › Personalizar e menu da miniatura (L08)
    f6('slide.hideHud', 'Ocultar o HUD do capítulo', {
      tip: 'Este slide aparece sem o placar/vida/mochila do capítulo (título, cena, créditos).',
      keywords: ['hud', 'esconder hud', 'sem placar', 'ocultar placar'],
    }),
    // guia contextual Componente (L07)
    f6('component.edit', 'Editar Componente…', {
      tip: 'Reabre o formulário do componente selecionado (o duplo clique continua editando o texto).',
      keywords: ['componente', 'formulario'],
    }),
    f6('component.convert', 'Converter em Formas', {
      tip: 'Tira a marca de componente: ficam as formas e as ações comuns (não dá mais para reabrir o formulário).',
      keywords: ['componente', 'desagrupar componente'],
    }),
    // Exibir › Modos de Exibição (L09)
    f6('view.map', 'Mapa do Jogo', {
      tip: 'O jogo como um fluxograma: os blocos de slides e as ligações entre eles (só visão).',
      keywords: ['mapa', 'fluxograma', 'fluxo', 'diagrama', 'caminhos'],
    }),
    // Desenvolvedor › Código (L10) — Alt+F11 como o Visual Basic do PowerPoint (os dois perfis). Sem "minigame" na dica:
    // a palavra do amigo leva ao "Minigame deste slide" (L06), nunca primeiro a uma guia escondida (§1.2)
    f6('dev.scripts', 'Editor de Scripts', {
      tip: 'Scripts e macros do projeto em JavaScript/TypeScript (Alt+F11, como o Visual Basic do PowerPoint).',
      icon: BracesIcon,
      keys: ['Alt+F11'],
      keywords: ['codigo', 'script', 'scripts', 'macro', 'vba', 'javascript', 'typescript', 'programar'],
    }),
    f6('dev.newScript', 'Novo Script', {
      tip: 'Cria um script ou macro na pasta scripts/ do projeto.',
      keywords: ['script', 'codigo', 'macro'],
    }),
    f6('dev.console', 'Console', {
      tip: 'Mensagens e erros dos scripts e das regras na prévia; avalia uma expressão do jogo.',
      keywords: ['log', 'erro', 'erros', 'depurar', 'console'],
    }),
    f6('dev.rewriteMacro', 'Reescrever em script…', {
      tip: 'Transforma uma macro do PowerPoint que o jogo ignora (VBA) num script do projeto.',
      keywords: ['vba', 'macro', 'reescrever'],
    }),
  ];
}

/** Módulo `commands-ui/<área>.commands.ts` de uma tarefa. */
export interface CommandsModule {
  COMMANDS: readonly UiCommand[];
}

/**
 * Registro do app: os comandos deste arquivo, os planejados e os de cada tarefa, recolhidos de
 * `./*.commands.ts` (o comando real substitui o planejado de mesmo ID). `extra` = testes.
 */
export function createRegistry(extra: readonly UiCommand[] = []): UiCommandRegistry {
  const modules = import.meta.glob<CommandsModule>('./*.commands.ts', { eager: true });
  const fromTasks = Object.keys(modules)
    .sort()
    .flatMap((k) => modules[k]?.COMMANDS ?? []);
  // W20: sem o servidor do VNbobo (editor como site), os comandos `needsServer` não entram
  return new UiCommandRegistry().register(
    ...BUILTIN_COMMANDS,
    ...PLANNED_COMMANDS,
    ...withoutServerOnly(fromTasks),
    ...extra,
  );
}
