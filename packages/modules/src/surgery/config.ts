/**
 * CIRURGIA do Salve a Pátria (`Core.Gameplay`). Dono: G6. Chaves com o mesmo nome do perfil
 * (`salve.json` → `Project.modules[surgery].config`). Números conferidos contra o VBA
 * (`local/extract/salve/vba.txt`, módulo `Core.bas`): `Speed = 200`, `MorSpd = 200 * ±1`,
 * `Wait(1, i & "spd")`, `Wait(5, "Morte")`, `.Top = 459: .Left = 459`, `RGB(0, 122, 229)`.
 * Tempo: 5 s (decisão menor da DECISOES: manter 5 s e corrigir o texto do tutorial).
 *
 * Variante `original` (DECISOES #10): a cirurgia NÃO tem diferença de balanceamento — os números acima
 * são os do PowerPoint nas duas variantes. O travamento ao confirmar sem seleção (índice −1) é BUG e
 * continua corrigido mesmo se o perfil pedir `crash` (ver `noSelectionRule` em `sim.ts`).
 */
export type SurgeryConfig = {
  /** Tempo para confirmar a opção certa (ms) — a barra `Morte` anima o mesmo tempo (animação do slide). */
  timeLimitMs: number;
  /** Cursor (pt/s), só pelo direcional/teclado (o mouse não move — como no original). */
  cursorSpeed: number;
  /** Obstáculos `&N`: vai-e-volta horizontal (pt/s), invertendo a cada `obstacleFlipMs`. */
  obstacleSpeed: number;
  obstacleFlipMs: number;
  /**
   * Confirmar sem ter passado por nenhuma opção: `ignore` (padrão — o VBA travava com índice −1;
   * DECISOES #10) ou `lose` (conta como erro). Qualquer outro valor (o `crash` do perfil) = `ignore`.
   */
  confirmWithoutSelection: string;
  /** Posição inicial do cursor (pt, canto superior esquerdo — o VBA fixava 459, 459). */
  cursorStart: { x: number; y: number };
  /** Cor do destaque da opção selecionada (a mesma das escolhas do Salve, `RGB(0, 122, 229)`). */
  selectedColor: string;
  /** Aviso (uma vez por cirurgia) ao confirmar sem seleção. Vazio = sem aviso. */
  noSelectionHint: string;
  names: {
    cursor: string;
    /** Opção CERTA (`#1`); qualquer outra opção é errada. */
    right: string;
    wrong: string;
    /** Barra de tempo (animação de saída de 5 s do próprio slide; o módulo não mexe nela). */
    timer: string;
    obstaclePrefix: string;
    obstacleStartPrefix: string;
  };
};

export const SURGERY_DEFAULTS: SurgeryConfig = {
  timeLimitMs: 5000,
  cursorSpeed: 200,
  obstacleSpeed: 200,
  obstacleFlipMs: 1000,
  confirmWithoutSelection: 'ignore',
  cursorStart: { x: 459, y: 459 },
  selectedColor: '#007AE5',
  noSelectionHint: 'Leve a seta até uma resposta antes de confirmar.',
  names: { cursor: 'Cursor', right: '#1', wrong: '#0', timer: 'Morte', obstaclePrefix: '&', obstacleStartPrefix: '*' },
};
