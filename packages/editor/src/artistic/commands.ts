/**
 * Comandos de interface da aba **Efeitos Artísticos** (recolhidos por `commands-ui/artistic.commands.ts`):
 *
 * - `artistic.options` "Ajustes do Efeito Artístico…" (o "Opções de Efeitos Artísticos…" do PowerPoint — rótulo
 *   que não começa com "Opções" para não passar à frente de Arquivo › Opções na Pesquisar comandos, que desempata pela
 *   ordem do registro) — o painel Formatar na guia certa (Imagem; Preenchimento para forma com imagem e plano de
 *   fundo);
 * - `artistic.reseed` "Nova Variação" — semente nova na camada ativa (desabilitado em efeito sem semente);
 * - `artistic.reset` "Redefinir Efeitos" — tira SÓ os efeitos artísticos (cores e correções ficam);
 * - `artistic.stack` "Empilhar Efeitos" — a galeria acrescenta camada (até 3) em vez de trocar;
 * - `artistic.effect.<id>` — cada efeito pelo nome pt-BR (e o do PowerPoint, em pt e en) na Pesquisar comandos.
 */
import { ImageSparkleRegular } from '@fluentui/react-icons/svg/image-sparkle';
import { ArrowShuffleRegular } from '@fluentui/react-icons/svg/arrow-shuffle';
import { ArrowResetRegular } from '@fluentui/react-icons/svg/arrow-reset';
import { LayerDiagonalRegular } from '@fluentui/react-icons/svg/layer-diagonal';
import { OptionsRegular } from '@fluentui/react-icons/svg/options';
import { ARTISTIC_CATEGORIES, ARTISTIC_EFFECTS } from '@vnbobo/assets/effects';
import type { EditorEnv } from '../app/env.tsx';
import type { UiCommand } from '../commands-ui/registry.ts';
import { openFormatPane } from '../panes/format/view.ts';
import { applyArtisticChange, artisticExt, canEdit, currentTargets, setArtisticExt } from './apply.ts';
import { pickEffect } from './gallery.tsx';
import { activeIndex, artisticOf, commonList, defOf, reseed } from './model.ts';

/** Sem acento e minúsculo (palavras-chave da Pesquisar comandos). */
const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const hasTargets = (env: EditorEnv): boolean => canEdit(env) && currentTargets(env).length > 0;

const hasEffect = (env: EditorEnv): boolean =>
  canEdit(env) && currentTargets(env).some((t) => artisticOf(t.ref.colorOps).length > 0);

/** A camada ativa da lista comum (ou `undefined` — misto/sem efeito). */
function activeOp(env: EditorEnv) {
  const targets = currentTargets(env);
  const list = targets.length ? commonList(targets) : [];
  if (list === 'mixed') return undefined;
  return list[activeIndex(list, artisticExt(env.store.getState().view).layer)];
}

/** Abre o painel Formatar onde a seção "Efeitos Artísticos" mora. */
export function openArtisticOptions(env: EditorEnv): void {
  const t = currentTargets(env)[0];
  if (!t || t.kind === 'image') openFormatPane(env, { mode: 'object', tab: 'picture' });
  else if (t.kind === 'background') openFormatPane(env, { mode: 'background', tab: 'fill' });
  else openFormatPane(env, { mode: 'object', tab: 'fill' });
}

export function reseedActive(env: EditorEnv): boolean {
  const layer = artisticExt(env.store.getState().view).layer;
  return applyArtisticChange(env, (list) => reseed(list, activeIndex(list, layer)), 'Nova Variação do Efeito');
}

export function resetArtistic(env: EditorEnv): boolean {
  const ok = applyArtisticChange(env, () => [], 'Redefinir Efeitos Artísticos');
  if (ok) setArtisticExt(env, { layer: null });
  return ok;
}

const categoryLabel = (id: string): string => ARTISTIC_CATEGORIES.find((c) => c.id === id)?.label ?? '';

export const ARTISTIC_COMMANDS: readonly UiCommand[] = [
  {
    id: 'artistic.options',
    label: 'Ajustes do Efeito Artístico…',
    tip: 'Abre o painel Formatar com a Transparência e os ajustes do efeito (deslize para ver; soltar grava).',
    icon: OptionsRegular,
    keywords: ['opcoes de efeitos artisticos', 'parametros', 'forca', 'intensidade', 'efeito artistico'],
    run: openArtisticOptions,
  },
  {
    id: 'artistic.reseed',
    label: 'Nova Variação',
    tip: 'Sorteia de novo o ruído do efeito (granulação, pinceladas, falhas): mesma receita, outro resultado.',
    icon: ArrowShuffleRegular,
    keywords: ['semente', 'aleatorio', 'variar', 'sortear'],
    enabled: (env) => hasEffect(env) && !!defOf(activeOp(env))?.seeded,
    run: (env) => void reseedActive(env),
  },
  {
    id: 'artistic.reset',
    label: 'Redefinir Efeitos',
    tip: 'Tira os efeitos artísticos da seleção (as cores e correções ficam).',
    icon: ArrowResetRegular,
    keywords: ['remover efeito', 'tirar efeito', 'sem efeito', 'limpar'],
    enabled: hasEffect,
    run: (env) => void resetArtistic(env),
  },
  {
    id: 'artistic.stack',
    label: 'Empilhar Efeitos',
    tip: 'Ligado: o próximo efeito da galeria entra como camada nova (até 3, ex.: Pixel Art + Tela CRT).',
    icon: LayerDiagonalRegular,
    keywords: ['camadas', 'combinar', 'misturar efeitos'],
    checked: (env) => artisticExt(env.store.getState().view).stack,
    run: (env) => setArtisticExt(env, { stack: !artisticExt(env.store.getState().view).stack }),
  },
  ...ARTISTIC_EFFECTS.map((d): UiCommand => ({
    id: `artistic.effect.${d.id}`,
    label: `Efeito Artístico: ${d.label}`,
    tip: `${d.look}${d.pending ? ' (em breve: por enquanto a imagem fica igual)' : ''}`,
    icon: ImageSparkleRegular,
    keywords: [
      fold(d.label),
      fold(categoryLabel(d.category)),
      ...(d.powerpoint
        ? d.powerpoint
            .replace(/^PowerPoint:\s*/i, '')
            .split('/')
            .map((x) => fold(x.trim()))
        : []),
      'efeito artistico',
      'filtro',
    ].filter(Boolean),
    enabled: hasTargets,
    run: (env) => void pickEffect(env, d.id),
  })),
];
