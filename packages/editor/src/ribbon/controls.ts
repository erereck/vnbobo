/**
 * CONTROLES RICOS da faixa de opções (docs/EDITOR.md §4.4): o que não é um botão de comando —
 * caixas de combinação (Fonte, Tamanho), galerias (Formas, Transições, Animações), botões
 * divididos (Cor da Fonte, Colar), menus (Alinhar, Girar, Seção), caixas numéricas (Duração,
 * Atraso, "Após") e caixas de seleção ("Ao tocar em qualquer lugar").
 *
 * Como os comandos: `PLANNED_CONTROLS` reserva cada controle do v1 (aparece desabilitado, com a
 * tarefa na dica no build de desenvolvimento) e a tarefa dona entrega o REAL num arquivo SEU
 * `src/<área>/<nome>.ribbon.tsx` exportando `RIBBON_CONTROLS` — recolhido por `import.meta.glob`;
 * o real substitui o planejado de mesmo ID. Nenhuma tarefa edita `tabs.ts`, `Ribbon.tsx` ou este
 * arquivo para entregar um controle.
 */
import type { ComponentType } from 'react';
import type { EditorEnv } from '../app/env.tsx';
import type { IconComponent } from '../commands-ui/registry.ts';
import {
  BulletsIcon,
  FontColorIcon,
  HighlightIcon,
  LineSpacingIcon,
  ShapeFillIcon,
  ShapeOutlineIcon,
} from '../commands-ui/icons.ts';

export type RibbonControlKind = 'combo' | 'gallery' | 'split' | 'menu' | 'spin' | 'check' | 'custom';

export interface RibbonControlProps {
  env: EditorEnv;
  size: 'large' | 'small';
  /**
   * A faixa pede SÓ O ÍCONE (item `iconOnly` ou faixa encolhida na etapa 2 — `adaptive.ts`): o
   * controle que tiver ícone deve esconder o rótulo (que vai para a dica). Opcional de respeitar.
   */
  iconOnly?: boolean;
}

export interface RibbonControlDef {
  /** ID estável (`font.family`, `transition.gallery`). */
  readonly id: string;
  /** Rótulo pt-BR como no PowerPoint ("Fonte", "Transições"). */
  readonly label: string;
  readonly kind: RibbonControlKind;
  readonly tip?: string;
  /** F6 (PLANO_F6 §1.2): palavras do usuário para a Pesquisar comandos (como `UiCommand.keywords`). */
  readonly keywords?: readonly string[];
  /** Tarefa/fase que entrega (planejado: desabilitado). */
  readonly pending?: string;
  /** Ícone (itens `iconOnly` da faixa: Cor da Fonte, Marcadores…). */
  readonly icon?: IconComponent;
  /** Largura da caixa (px) de um `combo` planejado (Fonte, Tamanho), para a faixa medir certo. */
  readonly width?: number;
  /** O controle de verdade (ausente = planejado). */
  readonly component?: ComponentType<RibbonControlProps>;
  /**
   * F7 (W15): os COMANDOS que o controle mostra (o botão e os itens de um botão dividido — "Publicar ▾" mostra
   * `game.publish`, `deploy.publish` e `deploy.accounts`). A Pesquisar comandos diz que eles moram onde o controle mora
   * e não lista o controle à parte quando o rótulo dele é o de um desses comandos (sem dois "Publicar" na lista).
   */
  readonly commands?: readonly string[];
}

function planned(
  id: string,
  label: string,
  kind: RibbonControlKind,
  task: string,
  tip?: string,
  extra: Pick<RibbonControlDef, 'icon' | 'width' | 'keywords'> = {},
): RibbonControlDef {
  return { id, label, kind, pending: task, ...(tip ? { tip } : {}), ...extra };
}

/** Controles do v1 ainda não entregues (docs/EDITOR.md §3.2). */
export const PLANNED_CONTROLS: readonly RibbonControlDef[] = [
  // Página Inicial
  planned('slide.newMenu', 'Novo Slide', 'split', 'F5', 'Layouts de jogo e Nova Fala (F5).'),
  planned('slide.layout', 'Layout', 'menu', 'F5', 'Aplica um layout de jogo ao slide (F5).'),
  planned('section.menu', 'Seção', 'menu', 'E04', 'Adicionar, renomear, mover, recolher seções.'),
  planned('font.family', 'Fonte', 'combo', 'E09', 'Família autorada e, ao lado, a substituta livre (na web: …).', {
    width: 128,
  }),
  planned('font.size', 'Tamanho da Fonte', 'combo', 'E09', undefined, { width: 52 }),
  planned('font.color', 'Cor da Fonte', 'split', 'E09', undefined, { icon: FontColorIcon }),
  planned('font.highlight', 'Cor de Realce do Texto', 'split', 'E09', undefined, { icon: HighlightIcon }),
  planned('paragraph.bullets', 'Marcadores', 'split', 'E09', undefined, { icon: BulletsIcon }),
  planned('paragraph.lineSpacing', 'Espaçamento entre Linhas', 'menu', 'E09', undefined, { icon: LineSpacingIcon }),
  planned('insert.shapes', 'Formas', 'gallery', 'E08', 'Galeria dos presets (inclui Linhas › Forma Livre).'),
  planned('arrange.align', 'Alinhar', 'menu', 'E06', 'Alinhar e distribuir (ao slide ou à seleção).'),
  planned('arrange.rotate', 'Girar', 'menu', 'E05', 'Girar 90°, inverter vertical/horizontal.'),
  planned('find.replaceMenu', 'Substituir', 'split', 'E04', 'Substituir texto (Ctrl+H) e Substituir Fontes.'),
  planned('select.menu', 'Selecionar', 'menu', 'E05', 'Selecionar Tudo, Selecionar Objetos, Painel de Seleção.'),
  // Transições
  planned('transition.gallery', 'Transições', 'gallery', 'E10'),
  planned('transition.effectOptions', 'Opções de Efeito', 'menu', 'E10'),
  planned('transition.duration', 'Duração', 'spin', 'E10'),
  planned('slide.music', 'Música do Slide', 'menu', 'E08', 'Continuar / faixa / silêncio (bgm do slide).'),
  planned('advance.onTap', 'Ao tocar em qualquer lugar', 'check', 'E10', 'Slide de fala: o toque avança.'),
  planned(
    'advance.onClick',
    'Ao clicar com o mouse',
    'check',
    'W19',
    'O clique solto no slide avança (fora do quiosque).',
  ),
  planned('advance.after', 'Após', 'spin', 'E10', 'Avança sozinho depois deste tempo (mm:ss,00).'),
  // Animações
  planned('animation.gallery', 'Animação', 'gallery', 'E10'),
  planned('animation.effectOptions', 'Opções de Efeito', 'menu', 'E10', 'Direção, por letra/palavra (typewriter).'),
  planned('animation.addMenu', 'Adicionar Animação', 'gallery', 'E10'),
  planned('animation.start', 'Iniciar', 'combo', 'E10', 'Ao Clicar / Com o Anterior / Após o Anterior.'),
  planned('animation.duration', 'Duração', 'spin', 'E10'),
  planned('animation.delay', 'Atraso', 'spin', 'E10'),
  // Formato da Forma (contextual)
  planned('shape.fill', 'Preenchimento da Forma', 'split', 'E08', undefined, { icon: ShapeFillIcon }),
  planned('shape.outline', 'Contorno da Forma', 'split', 'E08', undefined, { icon: ShapeOutlineIcon }),
  planned('shape.effects', 'Efeitos de Forma', 'menu', 'E08'),
  planned('shape.edit', 'Editar Forma', 'menu', 'E08'),
  planned('object.size', 'Tamanho', 'spin', 'E08', 'Altura e largura em cm.'),
  // Formato da Imagem (contextual)
  planned('picture.corrections', 'Correções', 'menu', 'E08', 'Brilho e contraste (colorOps).'),
  planned('picture.color', 'Cor', 'menu', 'E08', 'Recolorir, Definir Cor Transparente (colorOps).'),
  planned('picture.transparency', 'Transparência', 'menu', 'E08'),
  // Efeitos Artísticos › Filtro do Slide (27/10): controles da tarefa do FILTRO DO SLIDE (`src/slide-filter/`), que
  // entrega os reais com estes IDs (docs/EFEITOS_ARTISTICOS.md §3.1)
  planned(
    'slideFilter.gallery',
    'Filtro do Slide',
    'gallery',
    'EFX',
    'Clima da cena: memória, noite, sonho, terror, VHS…',
  ),
  planned('slideFilter.intensity', 'Intensidade', 'spin', 'EFX', 'Força do filtro do slide (0–100 %).'),
  planned('slideFilter.options', 'Ajustes do Filtro', 'custom', 'EFX', 'Abre os ajustes finos do filtro no painel.'),
  planned('slideFilter.includeSpeech', 'Incluir a Caixa de Fala', 'check', 'EFX', 'O filtro também pinta a fala.'),
  planned('slideFilter.applyToAll', 'Aplicar Filtro a Todos', 'custom', 'EFX', 'O mesmo filtro nos slides do alcance.'),
  planned('slideFilter.reset', 'Remover Filtro', 'custom', 'EFX', 'Tira o filtro do slide.'),
  // Reprodução (contextual, áudio)
  planned('playback.volume', 'Volume', 'menu', 'E08'),
  planned('playback.start', 'Iniciar', 'combo', 'E08', 'Automaticamente / Ao Clicar.'),
  planned('playback.acrossSlides', 'Tocar entre slides', 'check', 'E08', 'Continua tocando nos próximos slides.'),
  // Jogo › Fala (Fala v0, E15)
  planned(
    'speech.speaker',
    'Falante',
    'menu',
    'E15',
    'Troca o falante da fala: nome, cores da caixa e ícone de uma vez (Ctrl+1..9).',
  ),
  // Jogo › Fala (F5): o seletor de ALCANCE da edição num slide vinculado (também na barra de status —
  // `*.status.tsx`); a tarefa entrega o real em `src/link/*.ribbon.tsx` com este ID
  planned(
    'link.scope',
    'Aplicar a',
    'menu',
    'F5',
    'Alcance da edição numa fala vinculada: só nesta fala, daqui em diante, a sequência toda ou todas as falas com o layout.',
  ),
  // F6 (PLANO_F6 §3): Inserir › Jogo › Componentes ▾ — a galeria dos componentes por formulário (L07/L08 entregam
  // o real em `src/components/*.ribbon.tsx` com este ID); as palavras do usuário pela PLANO_F6 §1.2
  planned(
    'insert.component',
    'Componentes',
    'gallery',
    'F6',
    'Peças prontas de jogo por formulário: contador, barra, inventário, temporizador, teclado de senha, ponto de save, game over…',
    {
      keywords: [
        'placar',
        'pontos',
        'pontuacao',
        'contador',
        'vida',
        'barra',
        'energia',
        'mochila',
        'inventario',
        'itens',
        'tempo',
        'cronometro',
        'contagem',
        'qte',
        'senha',
        'codigo',
        'teclado',
        'salvar o jogo',
        'save',
        'lixeira',
        'perder',
        'game over',
        'tentar de novo',
      ],
    },
  ),
];

/** IDs de controle planejados pela F6 (PLANO_F6 §3). */
export const F6_PLANNED_CONTROL_IDS = ['insert.component'] as const;

/** Módulo `src/<área>/<nome>.ribbon.tsx` de uma tarefa. */
export interface RibbonControlsModule {
  RIBBON_CONTROLS: readonly RibbonControlDef[];
}

export class RibbonControlRegistry {
  private readonly byId = new Map<string, RibbonControlDef>();

  /** Real substitui planejado de mesmo ID; dois reais = erro; planejado depois do real é ignorado. */
  register(...defs: readonly RibbonControlDef[]): this {
    for (const d of defs) {
      const old = this.byId.get(d.id);
      const real = (x: RibbonControlDef): boolean => !x.pending && !!x.component;
      if (old && real(old) && real(d)) throw new Error(`Controle da faixa duplicado: ${d.id}`);
      if (old && real(old) && !real(d)) continue;
      this.byId.set(d.id, d);
    }
    return this;
  }

  get(id: string): RibbonControlDef | undefined {
    return this.byId.get(id);
  }

  all(): RibbonControlDef[] {
    return [...this.byId.values()];
  }
}

/** Registro dos controles: planejados + os de cada tarefa (`src/**\/*.ribbon.tsx`). */
export function createControlRegistry(extra: readonly RibbonControlDef[] = []): RibbonControlRegistry {
  const modules = import.meta.glob<RibbonControlsModule>('../**/*.ribbon.tsx', { eager: true });
  const fromTasks = Object.keys(modules)
    .sort()
    .flatMap((k) => modules[k]?.RIBBON_CONTROLS ?? []);
  return new RibbonControlRegistry().register(...PLANNED_CONTROLS, ...fromTasks, ...extra);
}
