/**
 * Exibir › Modos de Exibição › **Mapa do Jogo** (`view.map` — o ID planejado pela L01; F6, L09): o jogo como um
 * fluxograma de blocos de slides (só visão). Abre o modo `map` (`src/map/map.view.tsx`, ponto `VIEW_MODES`); Normal e
 * Classificação de Slides saem dele. Marca a hora da abertura para o "até o 1º desenho" (critério L09 (a)). As
 * palavras do usuário na Pesquisar comandos (PLANO_F6 §1.2 e critério (h)): "mapa", "fluxograma".
 */
import { FlowchartRegular as MapIcon } from '@fluentui/react-icons/svg/flowchart';
import { patchMap } from '../map/state.ts';
import { hasDoc, st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'view.map',
    label: 'Mapa do Jogo',
    tip: 'O jogo como um fluxograma: os blocos de slides e as ligações entre eles, com os achados do Verificar (só visão).',
    icon: MapIcon,
    keywords: ['mapa', 'fluxograma', 'fluxo', 'diagrama', 'caminhos', 'ligacoes', 'grafo', 'mapa do jogo'],
    enabled: hasDoc,
    checked: (env) => st(env).view.mode === 'map',
    run: (env) => {
      if (st(env).view.mode === 'map') return;
      patchMap(env.store, { openedAt: performance.now(), firstDrawMs: null });
      // o mapa é só VISÃO: o texto em edição fecha (gravado), o teclado sai do palco e os objetos selecionados soltam —
      // nada do palco escondido fica ao alcance de uma tecla (Tab, Delete, digitar); `MapView` segura o resto
      st(env).flushPending();
      st(env).setView({ mode: 'map', focus: 'slides', editingText: null });
      if (st(env).selection.objects.length) st(env).select({ objects: [] });
      // o grafo (Worker do mapa) começa JÁ, em paralelo com o bloco preguiçoso da tela (`map.view.tsx`); a tela,
      // quando monta, reaproveita este pedido (`runMap` não repete o que está em andamento)
      void import('../map/run.ts').then((m) => m.runMap(env)).catch(() => undefined);
    },
  },
];
