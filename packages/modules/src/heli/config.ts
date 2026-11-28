/**
 * HELI — desvie/impeça os inimigos que cruzam a tela (HeliCore, ep1). Dono: G3. Números do VBA (pt/s num palco de
 * 960 × 540 pt — porte 1:1; linhas de `local/extract/sub_ep1/vba.txt` na tabela da seção G3 do
 * `CONTRACT.md`). Chaves com o mesmo nome do perfil (`durationS`, `spawnEveryS`, `enemySpeed`,
 * `playerSpeed`); as outras têm padrão aqui e o perfil não precisa gravar.
 */
export type HeliConfig = {
  /** Sobreviver este tempo (s de JOGO) vence — o "Timerzão" (`TimerInt = 90`, −1 por `Wait(1)`). */
  durationS: number;
  /** Uma velha nasce a cada N s (a 1ª em N s), numa faixa sorteada (`Wait(1, "velha")`). */
  spawnEveryS: number;
  /** Velocidade das velhas (pt/s, para a direita; `IncrementLeft 200 * DeltaTime`). */
  enemySpeed: number;
  /** Subir/descer do helicóptero (pt/s; `IncrementTop ∓300 * DeltaTime`). */
  playerSpeed: number;
  /** Tiro: velocidade em X (negativa = para a esquerda) e queda em Y (pt/s). */
  shotSpeedX: number;
  shotSpeedY: number;
  /** O tiro nasce com o canto em `Saida + shotFromMuzzle` (`Saida.Top - 15`, `Saida.Left - 15`). */
  shotFromMuzzle: { x: number; y: number };
  /** Explosão some a esta taxa (opacidade/s; `Transparency + 3 * DeltaTime`). */
  explosionFadePerS: number;
  /** Posição inicial do helicóptero (canto, pt; `ArrumarVelhas`: o slide foi salvo com ele em outro lugar). */
  heliStart: { x: number; y: number };
  /**
   * Quanto do helicóptero pode passar da borda de CIMA (fração da altura): sobe enquanto
   * `Top + Height / 1.2 > 0` — deixa a boca (`Saida`, embaixo) alcançar a faixa 1. Embaixo, a caixa
   * inteira fica na tela (`Top + Height < SlideHeight`).
   */
  heliOverTop: number;
  /** Sorteio da faixa: `uniform` (corrigido, DECISOES #10) ou `vbaRound` (`RandomInt(1, 5)` do VBA). */
  laneChoice: string;
  /**
   * Morte: o overlay só aceita confirmar (tecla ou "Continuar") e toque no palco depois deste tempo (s) — quem
   * segura ou martela o Fogo não pula a tela sem vê-la.
   */
  deathConfirmDelayS: number;
  /** Morte: opacidade das velhas por cima do overlay (as cópias ficam acima dele; o VBA trazia o overlay para a frente). */
  deathDimEnemies: number;
  /**
   * Morte, no toque: ↑ ↓ somem e o Fogo vira este botão, no MESMO canto (o overlay do original não diz o que
   * fazer; no PC o VBA esperava o clique). Vale como confirmar; tocar no palco também (os dois com `deathConfirmDelayS`).
   */
  deathControlLabel: string;
  names: {
    heli: string;
    /** Boca do helicóptero (filho do grupo `heli`). */
    muzzle: string;
    shot: string;
    timer: string;
    explosion: string;
    /** Moldes das faixas: `<lanePrefix>1..lanes` (fora da tela, à esquerda). */
    lanePrefix: string;
    lanes: number;
    /** Overlay de morte (o número do slide de game over no ep1). */
    death: string;
  };
  /** Variante `original` (interruptor da DECISOES #10): SÓ o sorteio das faixas. */
  original: { laneChoice: string };
};

export const HELI_DEFAULTS: HeliConfig = {
  durationS: 90,
  spawnEveryS: 1,
  enemySpeed: 200,
  playerSpeed: 300,
  shotSpeedX: -800,
  shotSpeedY: 50,
  shotFromMuzzle: { x: -15, y: -15 },
  explosionFadePerS: 3,
  heliStart: { x: 770.9523, y: 282.9212 },
  heliOverTop: 1 / 1.2,
  laneChoice: 'uniform',
  deathConfirmDelayS: 0.5,
  // o overlay `5` é preto a 70 % (`#000000B3`): por baixo dele se veria 30 %
  deathDimEnemies: 0.3,
  deathControlLabel: 'Continuar',
  names: {
    heli: 'Heli',
    muzzle: 'Saida',
    shot: 'Tiro',
    timer: 'Timerzão',
    explosion: 'Explo',
    lanePrefix: 'Vó',
    lanes: 5,
    death: '5',
  },
  original: { laneChoice: 'vbaRound' },
};
