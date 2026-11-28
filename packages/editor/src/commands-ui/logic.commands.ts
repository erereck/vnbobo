/**
 * Comandos de interface da LÓGICA SEM CÓDIGO (dono: L06 — PLANO_F6 L06; os IDs planejados pela L01 — PLANO_F6 §3 —,
 * o real substitui o planejado de mesmo ID):
 *
 * - **Regras do Slide…** (`game.slideRules`, Jogo › Interação): abre as Configurações de Ação no modo Slide, nas
 *   Regras do Slide;
 * - **Regras do Capítulo…** (`game.chapterRules`, Jogo › Projeto): o modo Capítulo do mesmo painel;
 * - **Mostrar na sequência só quando…** (`slide.showWhen`, Apresentação de Slides › Configurar, ao lado de Ocultar
 *   Slide, e no menu da miniatura): o modo Slide, na condição de sequência;
 * - **Minigame deste Slide…** (`game.slideModule`, menu da miniatura e Pesquisar comandos): o modo Slide, no minigame;
 * - **Visível quando…** (`logic.objectConditions`, Pesquisar comandos — o menu do objeto chega pelo Formatar Forma…):
 *   Formatar › Tamanho e Propriedades › Lógica.
 *
 * Cada um com as PALAVRAS DO USUÁRIO (`keywords`, PLANO_F6 §1.2): "regra", "se", "quando", "esconder slide",
 * "minigame"…
 */
import { BranchForkRegular } from '@fluentui/react-icons/svg/branch-fork';
import { FlowSparkleRegular } from '@fluentui/react-icons/svg/flow-sparkle';
import { GamesRegular } from '@fluentui/react-icons/svg/games';
import { MathFormulaRegular } from '@fluentui/react-icons/svg/math-formula';
import type { EditorEnv } from '../app/env.tsx';
import { actionsExt, openActionsPane } from '../actions/view.ts';
import { rawSlide } from '../doc/slide-view.ts';
import { openFormatPane } from '../panes/format/view.ts';
import { st } from './helpers.ts';
import { slideReady } from './insert.commands.ts';
import type { UiCommand } from './registry.ts';

/** Há um slide do projeto (não o Slide Mestre) selecionado e carregado? */
function slideHere(env: EditorEnv): boolean {
  const s = st(env);
  return slideReady(env) && !!rawSlide(s.doc, s.selection.slide) && !String(s.selection.slide).startsWith('layout:');
}

/** Objetos selecionados no slide atual. */
function objectsHere(env: EditorEnv): boolean {
  return slideReady(env) && st(env).selection.objects.length > 0;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'game.slideRules',
    label: 'Regras do Slide…',
    tip: 'O que acontece sozinho neste slide: quando uma condição fica verdadeira, a cada N segundos, quando variáveis mudam.',
    icon: FlowSparkleRegular,
    // L11 (g): o "Avançar após N s para…" mora aqui (modo Slide das Configurações de Ação) — as palavras do QTE
    keywords: [
      'regra',
      'regras',
      'se',
      'quando',
      'condicao',
      'a cada',
      'segundos',
      'temporizador',
      'cronometro',
      'tempo',
      'contagem',
      'qte',
      'avancar apos',
      'avancar sozinho',
    ],
    enabled: slideHere,
    run: (env) => openActionsPane(env, { mode: 'slide', focus: 'rules' }),
  },
  {
    id: 'game.chapterRules',
    label: 'Regras do Capítulo…',
    tip: 'Regras que valem em todos os slides do capítulo (ex.: quando Vida ≤ 0 → Fim de jogo).',
    icon: FlowSparkleRegular,
    keywords: ['regra', 'regras', 'se', 'quando', 'condicao', 'perder', 'game over', 'tentar de novo', 'vida'],
    enabled: slideHere,
    checked: (env) => st(env).view.taskPane === 'actions' && actionsExt(st(env).view).mode === 'chapter',
    run: (env) => openActionsPane(env, { mode: 'chapter', focus: 'chapterRules' }),
  },
  {
    id: 'slide.showWhen',
    label: 'Mostrar na sequência só quando…',
    tip: '"Próximo" pula este slide enquanto a condição for falsa (como um slide oculto); um link para ele entra mesmo assim.',
    icon: BranchForkRegular,
    keywords: ['esconder slide', 'pular slide', 'pular', 'condicao', 'ocultar', 'mostrar quando', 'se', 'quando'],
    enabled: slideHere,
    checked: (env) => rawSlide(st(env).doc, st(env).selection.slide)?.showWhen !== undefined,
    run: (env) => openActionsPane(env, { mode: 'slide', focus: 'showWhen' }),
  },
  {
    id: 'game.slideModule',
    label: 'Minigame deste Slide…',
    tip: 'Liga um minigame ao slide: o que acontece se vencer (e ao pular), se perder, outros resultados e o checkpoint.',
    icon: GamesRegular,
    keywords: ['minigame', 'resultado', 'vencer', 'perder', 'desafio', 'jogo'],
    enabled: slideHere,
    run: (env) => openActionsPane(env, { mode: 'slide', focus: 'module' }),
  },
  {
    id: 'logic.objectConditions',
    label: 'Visível quando…',
    tip: 'Condições do objeto: Visível quando, Habilitado quando, Trocar imagem conforme (Formatar › Lógica).',
    icon: MathFormulaRegular,
    keywords: ['visivel', 'habilitado', 'condicao', 'esconder objeto', 'aparecer quando', 'se', 'quando', 'logica'],
    enabled: objectsHere,
    run: (env) => openFormatPane(env, { mode: 'object', tab: 'size' }),
  },
];
