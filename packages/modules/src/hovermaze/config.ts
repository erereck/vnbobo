/**
 * LABIRINTO DE HOVER — constantes do BOT (`bot.ts`) e da conferência. Dono: G5. Não há `ModuleDecl.config`:
 * o labirinto não é módulo (decisão G5 em `rules.ts`); a jogabilidade é a do runtime (hover por arrasto desde
 * `Slide.touch.startZone`, teste de toque do render) e a regra de dados (`hoverGoals` no perfil).
 */
export interface HoverMazeBotConfig {
  /**
   * Lado da célula da busca (pt). Os caminhos do SUB têm ~23 pt e as paredes finas ~15 pt: 2 pt sobra; os
   * testes contra os slides reais usam 6–8 pt (cada sonda do happy-dom é cara) com `samplePt` entre células.
   */
  stepPt: number;
  /** Amostragem das retas do traçado e entre células vizinhas (pt): cada ponto amostrado precisa ser caminho. */
  samplePt: number;
  /** Proteção da busca (células visitadas). */
  maxCells: number;
  /**
   * Folga (pt) do traçado que um dedo/mouse DE VERDADE arrasta (roteiro do Edge): o px arredondado e a escala
   * do palco (800×360 → 1 px = 1,5 pt) não podem encostar o traçado numa parede.
   */
  dragClearancePt: number;
}

export const HOVERMAZE_BOT: HoverMazeBotConfig = {
  stepPt: 2,
  samplePt: 1,
  maxCells: 200_000,
  dragClearancePt: 4,
};

/**
 * CURSOR DE TOQUE (pedido 7 à G7; modelo em `cursor.ts`): a PROPOSTA medida pela G5 — quem implementa (runtime/
 * player) guarda as próprias constantes; estas são as do modelo, dos testes e do roteiro do Edge.
 */
export interface HoverMazeCursorConfig {
  /** Δcursor / Δdedo. Menor = mais preciso e mais traços do dedo (CONTRACT, seção G5: medida por ganho). */
  gain: number;
  /** Lado mínimo do desenho do cursor (px de tela — o alvo mínimo de toque do projeto). */
  minSizePx: number;
}

export const HOVERMAZE_CURSOR: HoverMazeCursorConfig = {
  gain: 0.25,
  minSizePx: 44,
};
