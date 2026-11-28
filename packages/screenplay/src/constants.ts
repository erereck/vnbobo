/**
 * Constantes do gerador (ROTEIRO.md §10): os padrões do projeto mínimo, documentados no `docs/ROTEIRO.md`. Mudar um
 * valor daqui muda a saída do gerador (os bytes): suba `SCREENPLAY_GENERATOR.version` e registre no `ROTEIRO.md`.
 */
import type { TransitionType } from '@vnbobo/format';
import type { AnimPrimitiveConfig, StageSlotConfig } from './types.ts';

/** Identifica o gerador na marca `.vnbobo-roteiro.json` e nos relatórios. */
export const SCREENPLAY_GENERATOR = Object.freeze({ name: 'vnbobo-screenplay', version: 8, syntax: 'ROTEIRO v0.7' });

export const SCREENPLAY_CONFIG = Object.freeze({
  /** Palco padrão (pt). */
  stage: Object.freeze({ w: 960, h: 540 }),
  /** Largura de referência dos tamanhos em px (uma imagem de 1920 px ocupa o palco inteiro). */
  referencePxWidth: 1920,
  /** Linha dos olhos padrão: fração da altura da arte útil, a partir do topo dela. */
  eyeLineFraction: 0.2,
  /** Sangria do fundo numa cena com `@tremor`, de cada lado (fração do palco). */
  shakeBleed: 0.03,
  /** Duração padrão de uma transição sem duração (ms) — `morph` tem a sua. */
  transitionMs: 500,
  morphMs: 1000,
  /** Profundidade máxima de uma página NVL/chat (o formato aceita 64 saltos de herança). */
  maxPageChain: 60,
  /** Limiar do alfa para a caixa da arte útil (0..255). */
  alphaThreshold: 8,
  /** Botões das opções de escolha (pt, fração da largura do palco). */
  options: Object.freeze({ widthFraction: 0.6, height: 52, gap: 12, top: 40, bottom: 360, fontSize: 20 }),
  /** Tamanho padrão de um `@botao` sem largura/altura (pt do palco 960 × 540; a altura é o alvo de toque mínimo). */
  button: Object.freeze({ w: 220, h: 66 }),
  /** Família de letra dos layouts e objetos padrão (livre, `@vnbobo/fonts`). */
  font: 'Arimo',
  /** Layout padrão de cada tipo de caixa (`@layout padrao`). */
  defaultLayoutOf: Object.freeze({ fala: 'fala', narracao: 'narracao' }),
  /** Raio padrão (pt, palco de 540 de altura) da borda suave dos bustos com `palco*.json > bustos > esfumar: true` (PE20). */
  bustSoftEdge: 24,
  /** Variável lista do `@item` (sem `roteiro.json > inventario`). */
  inventory: 'itens',
});

/** Vagas padrão (pt, palco 960 × 540). */
export const DEFAULT_SLOTS: Readonly<Record<string, StageSlotConfig>> = Object.freeze({
  esquerda: Object.freeze({ x: 240, olhos: 150, alturaUtil: 400 }),
  centro: Object.freeze({ x: 480, olhos: 150, alturaUtil: 400 }),
  direita: Object.freeze({ x: 720, olhos: 150, alturaUtil: 400 }),
});

/** Papéis de camada (o que cada diretiva usa) → nome padrão da camada. */
export const LAYER_ROLES = Object.freeze({
  fundo: 'fundo',
  cenario: 'cenario',
  multidao: 'multidao',
  personagens: 'personagens',
  insertos: 'insertos',
  efeitos: 'efeitos',
  tela: 'tela',
  interface: 'interface',
} as const);
export type LayerRole = keyof typeof LAYER_ROLES;

/** Ordem padrão das camadas (de baixo para cima). */
export const DEFAULT_LAYERS: readonly string[] = Object.freeze([
  'fundo',
  'cenario',
  'multidao',
  'personagens',
  'insertos',
  'efeitos',
  'tela',
  'interface',
]);

/** `transicao=` do roteiro → tipo do formato. `esmaecer-preto` = `fade` com `throughBlack`. */
export const TRANSITIONS: Readonly<Record<string, { type: TransitionType; throughBlack?: true }>> = Object.freeze({
  corte: { type: 'cut' },
  esmaecer: { type: 'fade' },
  'esmaecer-preto': { type: 'fade', throughBlack: true },
  dissolver: { type: 'dissolve' },
  empurrar: { type: 'push' },
  varrer: { type: 'wipe' },
  cobrir: { type: 'cover' },
  puxar: { type: 'pull' },
  dividir: { type: 'split' },
  zoom: { type: 'zoom' },
  circulo: { type: 'circle' },
  clarao: { type: 'flash' },
  morph: { type: 'morph' },
});

/** `@tremor <força>`: amplitude (fração da largura do palco) e duração. A amplitude nunca passa da sangria. */
export const SHAKES: Readonly<Record<string, { amplitude: number; ms: number }>> = Object.freeze({
  leve: { amplitude: 0.006, ms: 400 },
  medio: { amplitude: 0.012, ms: 600 },
  forte: { amplitude: 0.024, ms: 800 },
});

/** Animações padrão (`anim=`), feitas das primitivas (ROTEIRO.md §9.4). */
export const DEFAULT_ANIMS: Readonly<Record<string, readonly AnimPrimitiveConfig[]>> = Object.freeze({
  surgir: [{ primitiva: 'fade', de: 0, para: 1, ms: 300 }],
  sumir: [{ primitiva: 'fade', de: 1, para: 0, ms: 300 }],
  pulsar: [{ primitiva: 'escala', de: 1, para: 1.08, ms: 900, repetir: 'sempre', vaiEVolta: true }],
  flutuar: [{ primitiva: 'move', dy: -12, ms: 1600, repetir: 'sempre', vaiEVolta: true }],
  // v0.1 (ROTEIRO.md §13): ênfases curtas e deslocamentos (CHEGADA em @entra/@fx/@objeto, PARTIDA em @sai — §9.4)
  piscar: [{ primitiva: 'fade', de: 1, para: 0.25, ms: 180, repetir: 3, vaiEVolta: true }],
  tremular: [{ primitiva: 'gira', graus: 4, ms: 90, repetir: 6, vaiEVolta: true }],
  girar: [{ primitiva: 'gira', graus: 360, ms: 900 }],
  subir: [{ primitiva: 'move', dy: -40, ms: 500, deslocamento: true }],
  descer: [{ primitiva: 'move', dy: 40, ms: 500, deslocamento: true }],
  'deslizar-esquerda': [{ primitiva: 'move', dx: -160, ms: 500, deslocamento: true }],
  'deslizar-direita': [{ primitiva: 'move', dx: 160, ms: 500, deslocamento: true }],
});

/** `intensidade=` do roteiro → `Effect.intensity` (F8_DESENHO §1). */
export const INTENSITIES: Readonly<Record<string, 'shake' | 'flash' | 'motion'>> = Object.freeze({
  tremor: 'shake',
  flash: 'flash',
  movimento: 'motion',
});

/** Ações de botão (`acao=menu:…`) → `MenuAction.menu`. `historico`/`sair` dependem do formato da F8. */
export const BUTTON_MENUS: Readonly<Record<string, string>> = Object.freeze({
  pausa: 'pause',
  salvar: 'save',
  carregar: 'load',
  opcoes: 'settings',
  historico: 'backlog',
  titulo: 'title',
  sair: 'quit',
  capitulos: 'chapters',
});
