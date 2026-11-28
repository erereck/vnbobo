/**
 * BIRD — o submarino do ep2 (BirdCore). Dono: G4. Números do VBA (pt e pt/s num palco de 960 × 540 pt —
 * porte 1:1; linhas de `local/extract/sub_ep2/vba.txt` na tabela da seção G4 do `CONTRACT.md`). Chaves
 * com o mesmo nome do perfil (`goal`, `spawnEveryS`, `speed`); as outras têm padrão aqui e o perfil não
 * precisa gravar.
 */
export type BirdConfig = {
  /** Moedas para vencer (`If Pontos >= 30 Then GoToNext`). */
  goal: number;
  /**
   * Um par de canos (com a moeda no vão) nasce a cada N s (`Wait(2.25 - IIf(GetKey(vbKeyShift), 1, 0))`);
   * com o acelerador, `boostSpawnEveryS`. O 1º par nasce já no começo (antes do laço, como no VBA).
   */
  spawnEveryS: number;
  boostSpawnEveryS: number;
  /** Velocidade dos canos (pt/s, para a esquerda; `IncrementLeft (-150 - IIf(Shift, 150, 0)) * DeltaTime`). */
  speed: number;
  boostSpeed: number;
  /** Sorteio do TOPO do grupo de canos (pt; `.Top = RandomInt(-20, -394)`): os dois extremos, inclusivos. */
  topRange: number[];
  /** Sorteio do topo: `uniform` (corrigido, DECISOES #10) ou `vbaRound` (o `RandomInt` com `Round` do VBA). */
  topChoice: string;
  /** O par some quando o canto esquerdo chega a este x (pt; `If Left > -75 ... Else Delete`). */
  despawnX: number;
  /**
   * Ação de entrada do acelerador (Shift no PC — precisa de `Project.input.bindings`, perfil G8; sem a
   * ligação, não há acelerador). No toque não há acelerador (PLANO_F2 §4, pergunta 2).
   */
  boostAction: string;
  /** Aviso curto (toast) mostrado UMA vez quando o jogador está no toque; vazio = sem aviso. */
  touchHint: string;
  /**
   * Aviso curto mostrado UMA vez quando o jogador está no MOUSE: o cursor É o submarino (como no PC
   * original), então ir com o mouse até o ❚❚ (ou o placar `Pontos`) leva o submarino junto — Esc pausa sem
   * mexer nele. Vazio = sem aviso.
   */
  mouseHint: string;
  /**
   * No TOQUE, o dedo em cima do botão de pausa do slide (`names.pause`), com esta folga (pt) para cada lado,
   * NÃO guia o submarino: tocar nele pausa sem levar o submarino até o canto de cima (medido no Edge: sem a
   * regra, 3/3 toques no placar com um cano passando = morte). 20 cobre a ampliação de toque do runtime (alvo
   * mínimo de 44 px = 66 pt a 800×360: 12 pt para cada lado do placar de 42 pt) até telas de ~320 px de
   * altura. Negativo = desliga. O mouse guia sempre (o cursor É o submarino, como no PC original).
   */
  pauseGuardPt: number;
  /**
   * Ação da pausa do runtime (Esc/P). No MOUSE, apertá-la num quadro do Bird = a pausa acabou de fechar
   * (pausando, o módulo nem roda): o submarino SOLTA o cursor e o jogo espera o cursor voltar à altura dele
   * (ver `mouseRegrabHint`).
   */
  pauseAction: string;
  /**
   * Aviso (toast) quando, no MOUSE, a volta da pausa encontra o cursor longe do submarino: o jogo espera o
   * cursor voltar à altura dele (sem isso o submarino saltava até o cursor — o "Continuar" do slide de pausa
   * fica no alto da tela; revisão da G4: 4/4 mortes no PC). Vazio = sem aviso (a espera continua).
   */
  mouseRegrabHint: string;
  /**
   * Depois da pausa, o mouse segura o submarino de novo quando segui-lo moveria o submarino no máximo N pt: o
   * cursor passa a até N pt do CENTRO dele, ou está além da borda com ele encostado (o salto ao segurar fica
   * ≤ N; a sobra da caixa de colisão no vão é ~38 pt).
   */
  regrabTolPt: number;
  /** Morte: o overlay só aceita toque/confirmar depois deste tempo (s) E com o dedo/botão solto. */
  deathConfirmDelayS: number;
  /**
   * Morte: opacidade dos canos (as cópias ficam ACIMA do overlay — o VBA trazia o `4` para a frente, a API
   * não tem ordem de desenho; pedido ao arquiteto). Com 0,3 o fundo já escurecido aparece através deles
   * (parecem estar por baixo do overlay preto a 70 %) e o texto "VOCÊ MORREU" continua legível.
   */
  deathPipeOpacity: number;
  names: {
    /** O submarino (imagem; o x fica parado, o y segue o dedo/mouse). */
    sub: string;
    /** Caixa de colisão menor (transparente), presa ao submarino. Ausente = a caixa do submarino. */
    hitbox: string;
    /** Grupo-molde do par de canos (fora da tela, à direita): clonado a cada `spawnEveryS`. */
    pipes: string;
    /** Filhos do grupo: cano de cima, cano de baixo e a moeda (transparente, no vão). */
    top: string;
    bottom: string;
    coin: string;
    /** Placar (texto; no slide também é o botão de pausa). */
    score: string;
    /** Botão de pausa do slide (no SUB é o próprio placar, `CLICK MACRO Pause`): ver `pauseGuardPt`. */
    pause: string;
    /** Overlay de morte ("VOCÊ MORREU"). */
    death: string;
  };
  /** Variante `original` (interruptor da DECISOES #10): SÓ o sorteio do topo. */
  original: { topChoice: string };
};

export const BIRD_DEFAULTS: BirdConfig = {
  goal: 30,
  spawnEveryS: 2.25,
  boostSpawnEveryS: 1.25,
  speed: 150,
  boostSpeed: 300,
  topRange: [-20, -394],
  topChoice: 'uniform',
  despawnX: -75,
  boostAction: 'boost',
  touchHint: 'Arraste o dedo para cima e para baixo',
  mouseHint: 'Esc pausa sem mexer o submarino',
  pauseGuardPt: 20,
  pauseAction: 'pause',
  mouseRegrabHint: 'Leve o mouse até o submarino para continuar',
  regrabTolPt: 12,
  deathConfirmDelayS: 0.5,
  deathPipeOpacity: 0.3,
  names: {
    sub: 'Sub',
    hitbox: 'Coll',
    pipes: 'Cano',
    top: '$1',
    bottom: '$2',
    coin: 'Coin',
    score: 'Pontos',
    pause: 'Pontos',
    death: '4',
  },
  original: { topChoice: 'vbaRound' },
};
