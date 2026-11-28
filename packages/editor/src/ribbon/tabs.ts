/**
 * Conteúdo da faixa de opções (docs/EDITOR.md §3.2) como DADOS: abas → grupos → itens. Um item é
 * um BOTÃO de comando (`commands-ui`, botão ou alternância) ou um CONTROLE rico (`controls.ts`:
 * caixa de combinação, galeria, botão dividido, menu, caixa numérica, caixa de seleção). Os
 * nomes seguem o PowerPoint em português. Este arquivo já tem TODOS os itens do v1: os ainda
 * planejados aparecem desabilitados; a tarefa entrega o comando/controle com o mesmo ID e o item
 * passa a funcionar sem mudar este arquivo. Item NOVO na faixa = pedido ao E03.
 *
 * Também mora aqui (E03): a letra da KeyTip de cada aba (`keyTip`, padrão provisório até o print
 * do PowerPoint do Erick), o ícone de cada grupo (botão do grupo RECOLHIDO) e a cor das abas
 * contextuais.
 */
import { findObject, type SceneObject } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import {
  ActionIcon,
  AnimationIcon,
  ArrangeIcon,
  BracesIcon,
  CheckIcon,
  ClipboardIcon,
  DrawIcon,
  DuplicateSlideIcon,
  EditingIcon,
  FontGroupIcon,
  GameIcon,
  ImageIcon,
  LinkIcon,
  MediaIcon,
  NewSlideIcon,
  ParagraphGroupIcon,
  PictureAdjustIcon,
  PlaybackIcon,
  PlayIcon,
  ShapesIcon,
  ShowGroupIcon,
  SizeIcon,
  SlideLayoutIcon,
  SlideSetupIcon,
  SpeechIcon,
  StylesIcon,
  TextboxIcon,
  TimingIcon,
  TransitionIcon,
  WindowIcon,
  ZoomFitIcon,
} from '../commands-ui/icons.ts';
import type { IconComponent } from '../commands-ui/registry.ts';
import { componentRootOf } from '../doc/f6.ts';
import { viewSlide } from '../doc/slide-view.ts';
import type { RibbonTabId } from '../doc/store.ts';
import { ioView } from '../io/view.ts';

/**
 * `keepLabel` (W15, achado de produto da AC1): o item NUNCA vira "só ícone" quando a faixa encolhe (fica pequeno, com o
 * rótulo) — a ação principal de uma fase que o guia manda clicar pelo nome (Jogo › Publicar ▾).
 */
export type RibbonItemDef =
  | {
      readonly command: string;
      readonly size?: 'large' | 'small';
      readonly iconOnly?: boolean;
      readonly keepLabel?: boolean;
    }
  | {
      readonly control: string;
      readonly size?: 'large' | 'small';
      readonly iconOnly?: boolean;
      readonly keepLabel?: boolean;
    };

export interface RibbonGroupDef {
  id: string;
  label: string;
  items: readonly RibbonItemDef[];
  /**
   * Itens em LINHAS (como os grupos Fonte e Parágrafo do Office: caixas de fonte/tamanho em cima,
   * N I S e cores embaixo, só ícone), em vez de colunas de 3 itens pequenos. `items` = as linhas
   * em sequência (`rowsGroup`).
   */
  rows?: readonly (readonly RibbonItemDef[])[];
  /**
   * Prioridade para ENCOLHER/RECOLHER quando falta largura (maior antes; padrão 0 = da direita
   * para a esquerda). Na Página Inicial: Edição → Organizar → Desenho antes de Fonte/Parágrafo,
   * que são o que mais se usa ao escrever falas.
   */
  collapseFirst?: number;
  /** Grupo planejado e ainda sem itens: a tarefa/fase que o entrega. */
  pending?: string;
  /** Ícone do botão do grupo RECOLHIDO (faixa adaptativa, como no Office). */
  icon?: IconComponent;
}

export interface RibbonTabDef {
  id: RibbonTabId;
  label: string;
  groups: readonly RibbonGroupDef[];
  /** Só aparece com a guia Desenvolvedor ligada (Arquivo › Opções; DECISOES #11). */
  developer?: boolean;
  /**
   * Aba CONTEXTUAL (Formato da Forma/Imagem, Reprodução): aparece só quando `when` vale, com a
   * COR própria (texto e faixa acima do rótulo), como as abas contextuais do Office.
   */
  contextual?: { readonly when: (env: EditorEnv) => boolean; readonly color?: string };
  /**
   * Letra da KeyTip (Alt). PADRÃO provisório até o print do PowerPoint do Erick em português
   * (PLANO_F4, pergunta 6) — trocar é só aqui (e `ITEM_KEYTIPS` em `keytips.ts`).
   */
  keyTip?: string;
}

const L = (command: string): RibbonItemDef => ({ command, size: 'large' });
const S = (command: string): RibbonItemDef => ({ command, size: 'small' });
const CL = (control: string): RibbonItemDef => ({ control, size: 'large' });
const CS = (control: string): RibbonItemDef => ({ control, size: 'small' });
/** Botão/controle pequeno SÓ com ícone (o rótulo vai na dica), como N/I/S no Office. */
const I = (command: string): RibbonItemDef => ({ command, size: 'small', iconOnly: true });
const CI = (control: string): RibbonItemDef => ({ control, size: 'small', iconOnly: true });

function rowsGroup(
  id: string,
  label: string,
  rows: readonly (readonly RibbonItemDef[])[],
  extra: Partial<RibbonGroupDef> = {},
): RibbonGroupDef {
  return { id, label, items: rows.flat(), rows, ...extra };
}

/** Objetos selecionados no slide ativo (vistos — F5: inclui herdados). */
function selectedObjects(env: EditorEnv): SceneObject[] {
  const s = env.store.getState();
  const slide = viewSlide(s.doc, s.selection.slide);
  if (!slide) return [];
  return s.selection.objects.flatMap((id) => findObject(slide.objects, id)?.object ?? []);
}

const hasKind = (pred: (o: SceneObject) => boolean) => (env: EditorEnv) => selectedObjects(env).some(pred);

/** Cores das abas contextuais (como o Office destaca "Formato da Forma"/"Formato da Imagem"). */
export const CONTEXTUAL_COLORS = {
  shape: '#B7472A',
  picture: '#7A4F9E',
  playback: '#1F7A5A',
  // F6: Componente (como o "Design do SmartArt" do Office)
  component: '#2B579A',
} as const;

/** F6: a seleção é a raiz ou uma parte de um COMPONENTE (`ObjectBase.component`) — a guia "Componente". */
function componentSelected(env: EditorEnv): boolean {
  const s = env.store.getState();
  if (!s.selection.objects.length) return false;
  const slide = viewSlide(s.doc, s.selection.slide);
  if (!slide) return false;
  return s.selection.objects.some((id) => componentRootOf(slide.objects, id) !== null);
}

const ARRANGE: RibbonGroupDef = {
  id: 'arrange',
  label: 'Organizar',
  icon: ArrangeIcon,
  collapseFirst: 2,
  items: [
    S('object.front'),
    S('object.back'),
    S('object.forward'),
    S('object.backward'),
    CS('arrange.align'),
    CS('arrange.rotate'),
    S('object.group'),
    S('object.ungroup'),
  ],
};

export const RIBBON_TABS: readonly RibbonTabDef[] = [
  {
    id: 'home',
    label: 'Página Inicial',
    keyTip: 'C',
    groups: [
      {
        id: 'clipboard',
        label: 'Área de Transferência',
        icon: ClipboardIcon,
        items: [L('clipboard.paste'), S('clipboard.cut'), S('clipboard.copy'), S('clipboard.formatPainter')],
      },
      {
        id: 'slides',
        label: 'Slides',
        icon: DuplicateSlideIcon,
        items: [
          L('slide.new'),
          CS('slide.newMenu'),
          CS('slide.layout'),
          S('slide.duplicate'),
          S('slide.delete'),
          S('slide.toggleHidden'),
          CS('section.menu'),
        ],
      },
      rowsGroup(
        'font',
        'Fonte',
        [
          [CS('font.family'), CS('font.size'), I('text.grow'), I('text.shrink'), I('text.clearFormatting')],
          [
            I('text.bold'),
            I('text.italic'),
            I('text.underline'),
            I('text.strike'),
            CI('font.color'),
            CI('font.highlight'),
          ],
        ],
        // o que mais se usa ao escrever falas: o ÚLTIMO a recolher
        { icon: FontGroupIcon, collapseFirst: -1 },
      ),
      rowsGroup(
        'paragraph',
        'Parágrafo',
        [
          [CI('paragraph.bullets'), I('text.listOutdent'), I('text.listIndent'), CI('paragraph.lineSpacing')],
          [I('text.alignLeft'), I('text.alignCenter'), I('text.alignRight'), I('text.justify')],
        ],
        { icon: ParagraphGroupIcon, collapseFirst: -1 },
      ),
      {
        id: 'drawing',
        label: 'Desenho',
        icon: ShapesIcon,
        collapseFirst: 1,
        // na Página Inicial, como no Office: Formas grande + preenchimento/contorno só com ícone
        items: [CL('insert.shapes'), CI('shape.fill'), CI('shape.outline')],
      },
      ARRANGE,
      {
        id: 'editing',
        label: 'Edição',
        icon: EditingIcon,
        collapseFirst: 3,
        items: [
          S('find.find'),
          CS('find.replaceMenu'),
          CS('select.menu'),
          S('object.duplicate'),
          S('object.delete'),
          S('view.selectionPane'),
        ],
      },
    ],
  },
  {
    id: 'insert',
    label: 'Inserir',
    keyTip: 'T',
    groups: [
      { id: 'slides', label: 'Slides', icon: NewSlideIcon, items: [L('slide.new')] },
      { id: 'images', label: 'Imagens', icon: ImageIcon, items: [L('insert.image')] },
      { id: 'illustrations', label: 'Ilustrações', icon: ShapesIcon, items: [CL('insert.shapes')] },
      // como no PowerPoint: Link (Ctrl+K, "Colocar neste Documento") e Ação
      { id: 'links', label: 'Links', icon: LinkIcon, items: [L('insert.link'), L('insert.action')] },
      { id: 'text', label: 'Texto', icon: TextboxIcon, items: [L('insert.textbox')] },
      {
        id: 'game',
        label: 'Jogo',
        icon: GameIcon,
        // F6 (L01): Componentes ▾ (galeria dos componentes por formulário — L07/L08)
        items: [L('insert.hotspot'), S('insert.variableLabel'), S('insert.textInput'), CL('insert.component')],
      },
      { id: 'media', label: 'Mídia', icon: MediaIcon, items: [L('insert.audio')] },
    ],
  },
  {
    id: 'draw',
    label: 'Desenhar',
    keyTip: 'D',
    groups: [{ id: 'tools', label: 'Ferramentas de Desenho', icon: DrawIcon, items: [L('draw.pen')] }],
  },
  {
    id: 'design',
    label: 'Design',
    keyTip: 'G',
    groups: [
      {
        id: 'customize',
        label: 'Personalizar',
        icon: StylesIcon,
        // F6 (L01): Ocultar o HUD do capítulo — o análogo do "Ocultar gráficos de fundo" do PowerPoint (L08)
        items: [L('design.background'), S('slide.hideHud')],
      },
    ],
  },
  {
    // Efeitos Artísticos (27/10, a pedido de um amigo do Erick — docs/EFEITOS_ARTISTICOS.md §3.1): efeitos da IMAGEM
    // (assados no build; `src/artistic/`) e o Filtro do SLIDE ao vivo (controles da tarefa do filtro, `slideFilter.*`)
    id: 'artisticEffects',
    label: 'Efeitos Artísticos',
    keyTip: 'Y',
    groups: [
      {
        id: 'imageEffects',
        label: 'Efeitos da Imagem',
        icon: PictureAdjustIcon,
        items: [
          CL('artistic.gallery'),
          CS('artistic.amount'),
          S('artistic.options'),
          S('artistic.reseed'),
          CS('artistic.layers'),
        ],
      },
      { id: 'compare', label: 'Comparar', icon: ImageIcon, items: [CL('artistic.compare'), L('artistic.reset')] },
      {
        id: 'slideFilter',
        label: 'Filtro do Slide',
        icon: StylesIcon,
        items: [
          CL('slideFilter.gallery'),
          CS('slideFilter.intensity'),
          CS('slideFilter.options'),
          CS('slideFilter.includeSpeech'),
          CS('slideFilter.applyToAll'),
          CS('slideFilter.reset'),
        ],
      },
    ],
  },
  {
    id: 'transitions',
    label: 'Transições',
    keyTip: 'K',
    groups: [
      { id: 'preview', label: 'Visualizar', icon: TransitionIcon, items: [L('transition.preview')] },
      {
        id: 'transition',
        label: 'Transição para este Slide',
        icon: TransitionIcon,
        items: [CL('transition.gallery'), CL('transition.effectOptions')],
      },
      {
        id: 'timing',
        label: 'Intervalo',
        icon: TimingIcon,
        items: [
          CS('slide.music'),
          CS('transition.duration'),
          S('transition.applyAll'),
          CS('advance.onTap'),
          CS('advance.onClick'),
          CS('advance.after'),
        ],
      },
    ],
  },
  {
    id: 'animations',
    label: 'Animações',
    keyTip: 'S',
    groups: [
      { id: 'preview', label: 'Visualizar', icon: AnimationIcon, items: [L('animation.preview')] },
      {
        id: 'animation',
        label: 'Animação',
        icon: AnimationIcon,
        items: [CL('animation.gallery'), CL('animation.effectOptions')],
      },
      {
        id: 'advanced',
        label: 'Animação Avançada',
        icon: AnimationIcon,
        items: [CL('animation.addMenu'), S('animation.pane'), CS('animation.trigger'), S('animation.painter')],
      },
      {
        id: 'timing',
        label: 'Intervalo',
        icon: TimingIcon,
        items: [
          CS('animation.start'),
          CS('animation.duration'),
          CS('animation.delay'),
          S('animation.moveEarlier'),
          S('animation.moveLater'),
        ],
      },
    ],
  },
  {
    id: 'slideshow',
    label: 'Apresentação de Slides',
    keyTip: 'L',
    groups: [
      {
        id: 'start',
        label: 'Iniciar Apresentação de Slides',
        icon: PlayIcon,
        // "Ver como Celular" (E12) na faixa: pedido 3 do E12, aplicado pelo arquiteto na W6
        items: [
          L('show.fromStart'),
          L('show.fromCurrent'),
          S('show.fromGameStart'),
          S('show.asPhone'),
          L('show.phone'),
        ],
      },
      // F6 (L01): Mostrar na sequência só quando… ao lado de Ocultar Slide (L06)
      { id: 'setup', label: 'Configurar', icon: SlideSetupIcon, items: [L('slide.toggleHidden'), S('slide.showWhen')] },
    ],
  },
  {
    id: 'game',
    label: 'Jogo',
    keyTip: 'J',
    groups: [
      {
        id: 'interaction',
        label: 'Interação',
        icon: ActionIcon,
        // F6 (L01): Regras do Slide… (o modo Slide das Configurações de Ação, nas regras — L06)
        items: [
          L('game.actionSettings'),
          S('game.slideEvents'),
          S('game.uiElement'),
          S('game.choices'),
          S('game.slideRules'),
        ],
      },
      // F6 (L01): Dados (tabelas em grade — L05)
      { id: 'logic', label: 'Variáveis e Dados', icon: BracesIcon, items: [L('game.variables'), S('game.data')] },
      {
        id: 'project',
        label: 'Projeto',
        icon: GameIcon,
        // F6 (L01): HUD do Capítulo (L08) e Regras do Capítulo (L06) — sem grupo novo (a aba Jogo já tem 8)
        // F7 (gancho G5 da A1, W13 onda 1): Trocar por versões melhores… — a 3ª linha da coluna pequena (sem largura nova)
        // F7 (G10 da I2, W15): Reimportar do PowerPoint NÃO entra aqui (abria uma coluna nova — `QUICK_ACCESS_WHEN`)
        items: [
          L('game.titleScreen'),
          L('game.music'),
          S('game.hud'),
          S('game.chapterRules'),
          S('picture.betterVersions'),
        ],
      },
      {
        id: 'speech',
        label: 'Fala',
        icon: SpeechIcon,
        // Fala v0 (E15) na F4; Modo Roteiro, slide vinculado e o seletor de alcance ("Aplicar a") na F5
        items: [L('speech.newLine'), S('speech.newStep'), CS('speech.speaker'), S('speech.script'), CS('link.scope')],
      },
      {
        // F5 (W9, pedido 7 da V02): Desvincular, Restaurar herança e Excluir base de falas na faixa (antes só
        // nos menus de contexto e na pesquisa de comandos)
        id: 'link',
        label: 'Vínculo',
        icon: LinkIcon,
        items: [S('link.unlink'), S('link.restore'), S('link.deleteBase')],
      },
      {
        // F5 (W9, pedido 1 da V04): Falante…, Expressão da fala… e Criar personagem a partir desta fala junto de
        // Personagens
        id: 'characters',
        label: 'Personagens',
        icon: SpeechIcon,
        items: [L('speech.characters'), S('character.assign'), S('character.expression'), S('character.fromLine')],
      },
      {
        // F5 (W9, pedido 4 da V05): Criar layout a partir da seleção na faixa; o Slide Mestre também aqui (o lugar
        // dele no PowerPoint, Exibir › Modos de Exibição Mestres, continua)
        id: 'layouts',
        label: 'Layouts de Jogo',
        icon: SlideLayoutIcon,
        // W9 (fim da onda 2, pedido 1 da V07): Compactar falas… junto do que a compactação cria (layouts)
        // V08 (B.4): Reajustar o texto das falas — depois de reestilizar um layout no Slide Mestre
        items: [S('view.master'), S('layout.fromSelection'), S('compact.open'), S('speech.refitLines')],
      },
      {
        id: 'check',
        label: 'Verificar e Publicar',
        icon: CheckIcon,
        // F7 (G6 da D2, W15): Publicar ▾ — botão dividido (clique = `game.publish`; seta = destinos + Contas de
        // publicação…), o controle `game.publishMenu` de `src/deploy/publish.ribbon.tsx`
        // W15 (achado de produto da AC1): o "Publicar ▾" ficava SÓ ÍCONE em todas as larguras de notebook (o grupo era
        // o último dos 8 e encolhia primeiro) — agora é o ÚLTIMO a encolher e os dois nunca perdem o rótulo
        collapseFirst: -2,
        items: [
          { ...L('game.verify'), keepLabel: true },
          { ...CL('game.publishMenu'), keepLabel: true },
        ],
      },
    ],
  },
  {
    id: 'view',
    label: 'Exibir',
    keyTip: 'X',
    groups: [
      {
        id: 'modes',
        label: 'Modos de Exibição',
        icon: SlideLayoutIcon,
        // F6 (L01): Mapa do Jogo (um modo de exibição de tarefa — `VIEW_MODES`, L09)
        items: [L('view.normal'), L('view.slideSorter'), L('view.map')],
      },
      { id: 'master', label: 'Modos de Exibição Mestres', icon: SlideLayoutIcon, items: [L('view.master')] },
      {
        id: 'show',
        label: 'Mostrar',
        icon: ShowGroupIcon,
        items: [S('view.notes'), S('view.rulers'), S('view.guides'), S('view.showHidden'), S('view.developer')],
      },
      {
        id: 'zoom',
        label: 'Zoom',
        icon: ZoomFitIcon,
        items: [L('view.zoomFit'), S('view.zoomIn'), S('view.zoomOut'), S('view.zoom100')],
      },
      {
        id: 'window',
        label: 'Janela',
        icon: WindowIcon,
        items: [L('view.selectionPane'), L('view.formatPane')],
      },
    ],
  },
  {
    id: 'developer',
    label: 'Desenvolvedor',
    keyTip: 'E',
    developer: true,
    groups: [
      { id: 'inspect', label: 'Inspecionar', icon: BracesIcon, items: [L('dev.inspector')] },
      // F6 (L01): Editor de Scripts (Alt+F11), Novo Script e Console (L10)
      {
        id: 'code',
        label: 'Código',
        icon: BracesIcon,
        items: [L('dev.scripts'), S('dev.newScript'), S('dev.console')],
      },
    ],
  },
  // --- abas contextuais (aparecem com a seleção, como no PowerPoint) -------------------
  {
    id: 'shapeFormat',
    label: 'Formato da Forma',
    keyTip: 'FO',
    contextual: {
      when: hasKind((o) => o.kind === 'shape' || o.kind === 'group' || o.kind === 'hotspot'),
      color: CONTEXTUAL_COLORS.shape,
    },
    groups: [
      {
        id: 'insertShapes',
        label: 'Inserir Formas',
        icon: ShapesIcon,
        items: [CL('insert.shapes'), CS('shape.edit')],
      },
      {
        id: 'styles',
        label: 'Estilos de Forma',
        icon: StylesIcon,
        items: [CS('shape.fill'), CS('shape.outline'), CS('shape.effects')],
      },
      ARRANGE,
      { id: 'size', label: 'Tamanho', icon: SizeIcon, items: [CS('object.size')] },
    ],
  },
  {
    id: 'pictureFormat',
    label: 'Formato da Imagem',
    keyTip: 'FI',
    contextual: { when: hasKind((o) => o.kind === 'image'), color: CONTEXTUAL_COLORS.picture },
    groups: [
      {
        id: 'adjust',
        label: 'Ajustar',
        icon: PictureAdjustIcon,
        items: [
          L('picture.removeBackground'),
          // F7 (gancho G5 da M1 e da A1, aplicado pela W13 onda 1): Cor Transparente, Restaurar a Original, Versões melhores
          S('picture.transparentColor'),
          CS('picture.corrections'),
          CS('picture.color'),
          // Efeitos Artísticos (27/10): paridade com o PowerPoint (a mesma galeria compacta + Opções…)
          CS('picture.artisticEffects'),
          CS('picture.transparency'),
          S('picture.reset'),
          S('picture.restoreOriginal'),
          S('picture.betterVersions'),
        ],
      },
      ARRANGE,
      {
        id: 'size',
        label: 'Tamanho',
        icon: SizeIcon,
        // F7 (gancho G5 da M1): Proporção ▾ ao lado de Cortar
        items: [L('picture.crop'), CS('picture.cropRatio'), CS('object.size')],
      },
    ],
  },
  {
    id: 'playback',
    label: 'Reprodução',
    keyTip: 'R',
    contextual: {
      when: hasKind((o) => o.kind === 'media' && o.media.type === 'audio'),
      color: CONTEXTUAL_COLORS.playback,
    },
    groups: [
      { id: 'preview', label: 'Visualizar', icon: PlaybackIcon, items: [L('playback.play')] },
      {
        id: 'options',
        label: 'Opções de Áudio',
        icon: PlaybackIcon,
        items: [CS('playback.volume'), CS('playback.start'), CS('playback.acrossSlides')],
      },
      { id: 'styles', label: 'Estilos de Áudio', icon: PlaybackIcon, items: [L('playback.background')] },
    ],
  },
  {
    // F6 (L01): guia contextual do COMPONENTE (como o SmartArt/Gráfico do PowerPoint): reabrir o formulário e
    // converter em formas comuns — L07 entrega os comandos; o duplo clique continua editando o TEXTO da forma
    id: 'component',
    label: 'Componente',
    keyTip: 'FC',
    contextual: { when: componentSelected, color: CONTEXTUAL_COLORS.component },
    groups: [
      {
        id: 'component',
        label: 'Componente',
        icon: GameIcon,
        items: [L('component.edit'), L('component.convert')],
      },
      ARRANGE,
    ],
  },
];

/** Barra de Ferramentas de Acesso Rápido (na barra de título). */
export const QUICK_ACCESS: readonly string[] = [
  'file.save',
  'edit.undo',
  'edit.redo',
  'show.fromStart',
  'import.reimport',
];

/**
 * Itens do Acesso Rápido que só aparecem QUANDO VALEM, só com o ícone (o rótulo vai na dica e no nome acessível).
 *
 * F7 (G10 da I2 — W15, correção final da T2): **Reimportar do PowerPoint** num projeto importado "em migração" (como o
 * item do Arquivo; Concluir migração o tira). Na faixa ele abria uma coluna nova em Jogo › Projeto (+179 px na etapa 0,
 * desabilitado em todo projeto fora da migração) e a aba Jogo encolhia mais — medido no Edge pelo verificador da T2:
 * Projeto pequeno em 1.280–1.600 px e Personagens só ícone em 1.920 px.
 */
export const QUICK_ACCESS_WHEN: Readonly<Record<string, (env: EditorEnv) => boolean>> = {
  'import.reimport': (env) => ioView(env.store.getState()).migrating,
};

/** Todos os IDs de comando e de controle usados pela faixa (testes de cobertura). */
export function ribbonItemIds(): { commands: string[]; controls: string[] } {
  const commands = new Set<string>(QUICK_ACCESS);
  const controls = new Set<string>();
  for (const t of RIBBON_TABS)
    for (const g of t.groups)
      for (const i of g.items) {
        if ('command' in i) commands.add(i.command);
        else controls.add(i.control);
      }
  return { commands: [...commands], controls: [...controls] };
}
