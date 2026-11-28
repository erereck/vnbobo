/**
 * LABIRINTO de caminho (LabirintoCore / Labirinto2 / RandomLab, ep1 e ep2). Dono: G2. As convenções
 * por NOME do VBA ficam em `names` (outro jogo pode usar outros nomes sem mudar código).
 *
 * Mesmas chaves que o perfil grava em `ModuleDecl.config`; o player põe por cima as opções do jogador
 * (`prefs.modules[id]`: `encounters: 'reduced'`). O que é de UMA sala (chance da sala, batalhas
 * possíveis, chaves do labirinto, número da sala) vem em `ModuleRef.params` — ver `MazeParams`.
 */
export type MazeConfig = {
  /** Chance de cada encontro `*` estar armado numa visita, quando a sala não diz (`params.encounterChance`). */
  encounterChance: number;
  /** Teto da chance com a opção do jogador "menos encontros" (DECISOES #18d). */
  reducedEncounterChance: number;
  /** Opção do jogador: `'reduced'` = menos encontros (`MODULE.options`); qualquer outro valor = normal. */
  encounters: string;
  /** Batalhas possíveis quando a sala não diz (`params.encounters`): resultado `encounter-<nome>`. */
  battles: string[];
  /** Sorteio da batalha: `uniform` (padrão, DECISOES #10) ou `vbaRound` (o `Choice` do VBA: 25/50/25 com 3). */
  battleChoice: string;
  /** PC: o avatar segue o mouse SEM botão depois de passar por ele (o jeito do original). Padrão: arrastar com o botão. */
  mouseFollow: boolean;
  /**
   * Ações de teclado que voltam ao início (o `GetKeyPressed(vbKeySpace)` do VBA). No runtime o Espaço é da
   * ação `confirm` (com Enter/E/Z: uma tecla, uma ação) e o labirinto não usa `confirm` para mais nada
   * (entrar = soltar/clicar): com `confirm` aqui, o Espaço do original volta a funcionar no PC; `cancel`
   * (Backspace/X) também volta. Toque e clique nunca são ações (são `taps`).
   */
  resetActions: string[];
  /** Folga (pt) em volta do avatar na zona onde o arrasto pode começar (alvo de toque ≥ 44 px). */
  grabMarginPt: number;
  /**
   * A zona de pegar desce até esta distância (pt) ABAIXO do pino: com o dedo ali, o avatar fica ACIMA do
   * dedo (o `Galera` do VBA ficava acima do cursor). O arrasto é RELATIVO: o avatar não salta ao começar.
   */
  handleBelowPt: number;
  /**
   * No TOQUE, caminho com espessura mínima (pt; só as caixas mais finas engordam, no eixo fino): o 826 tem
   * corredores de 9–10 pt (~6 px num celular). 0 desliga. Mouse: as caixas exatas.
   */
  touchMinPathPt: number;
  /** Passo (pt) da varredura entre dois quadros: um movimento rápido não atravessa parede nem pula `*`/`%`. */
  sweepStepPt: number;
  /**
   * No TOQUE, um salto do dedo maior que isto (pt entre dois quadros) não é arrasto: é OUTRO dedo — o runtime
   * passa o gesto ao dedo mais novo sem soltar o anterior, e o `pointer()` não diz qual dedo é (pedido 6). O
   * avatar fica onde está (não salta nem volta ao início) e o arrasto termina: recomeça num novo toque na zona
   * de pegar. 60 pt por quadro = 3 600 pt/s a 60 Hz e 1 800 pt/s a 30 Hz (2 400 e 1 200 px/s a 800×360): acima
   * do arrasto de um labirinto. NÃO escala com o `dt`: num celular a 30 Hz ou num quadro lento, o 2º dedo
   * escaparia (medido no Edge: 1 de 3 com o limite escalado); o custo do contrário — um arrasto rapidíssimo num
   * quadro lento conta como outro dedo — é só pegar o avatar de novo (sem perder o avanço). 0 desliga. Mouse:
   * não se aplica.
   */
  touchJumpPt: number;
  /** Destaque do portal/saída ao alcance (solte o dedo/botão ali para entrar). */
  reachColor: string;
  /** Variáveis DECLARADAS (perfil — G8) para o estado que atravessa salas, batalhas e saves. */
  vars: {
    /** Número do ponto de início `$N` da sala de chegada (o `ActTp` do VBA). */
    spawn: string;
    /** IDs das chaves `%` pegas. */
    keys: string;
    /** IDs dos encontros `*` já usados (não armam de novo). */
    used: string;
    /**
     * Volta da batalha: `[ID do encontro, x, y]` (o `MouseX/MouseY` + `SlideAnterior` do VBA). Só vale na
     * sala do encontro e com ele em `used`; um ponto VELHO (batalha abandonada sem `return`) é ignorado e
     * apagado na 1ª sala que começar.
     */
    returnPoint: string;
  };
  names: {
    /** Prefixo do caminho seguro (`Left(nome, 1) = "!"`). */
    safe: string;
    /** Caminho que aparece com todas as chaves (também seguro, pelo prefixo). */
    finalPath: string;
    /** Armadilha: mesma cor do caminho, NÃO segura (só documentação/relatório — o que não é `!` não é seguro). */
    trap: string;
    /** Prefixo dos pontos de início (`$1`, `$2`…). */
    spawnPrefix: string;
    key: string;
    encounter: string;
    /** Sprite do grupo (fica acima do pino). */
    avatar: string;
    /** Pino: a ponta de baixo é o ponto que precisa ficar no caminho. */
    pin: string;
    /** Saídas do labirinto (resultado `win`). */
    exits: string[];
  };
  /** Variante `original` (DECISOES #10): só balanceamento. */
  original: { battleChoice: string };
};

export const MAZE_DEFAULTS: MazeConfig = {
  encounterChance: 0.5,
  reducedEncounterChance: 0.2,
  encounters: 'normal',
  battles: [],
  battleChoice: 'uniform',
  mouseFollow: false,
  resetActions: ['cancel', 'confirm'],
  grabMarginPt: 22,
  handleBelowPt: 60,
  touchMinPathPt: 20,
  sweepStepPt: 4,
  touchJumpPt: 60,
  reachColor: '#FFD54A',
  vars: { spawn: 'maze_spawn', keys: 'maze_keys', used: 'maze_used', returnPoint: 'maze_return' },
  names: {
    safe: '!',
    finalPath: '!final',
    trap: '#',
    spawnPrefix: '$',
    key: '%',
    encounter: '*',
    avatar: 'Galera',
    pin: 'Local',
    exits: ['TP FINAL', 'Porta'],
  },
  original: { battleChoice: 'vbaRound' },
};

/**
 * Parâmetros de UMA sala (`ModuleRef.params`, perfil — G8). Todos opcionais; o módulo lê com tipo
 * conferido (`readMazeParams`).
 */
export interface MazeParams {
  /** `network` (ep1: encontros usados não voltam) ou `random` (ep2: sala sorteada, encontros rearmam a cada visita, começa no `$1`). */
  variant: 'network' | 'random';
  /** Número da sala na convenção dos portais (`823` em `"823.2"`): portal para a própria sala = teleporte sem navegar. */
  room: number | null;
  /** Chance de cada `*` estar armado numa visita (ep1: 1; ep2: 0,5). */
  encounterChance: number | null;
  /** Batalhas possíveis desta sala (resultado `encounter-<nome>`, `outcomeName`). */
  encounters: string[] | null;
  /** Total de chaves do labirinto: com todas pegas, `names.finalPath` aparece. */
  keys: number | null;
  /** Ponto de início fixo desta sala (ignora a variável `spawn`). */
  spawn: number | null;
  /**
   * IDs de objetos da sala que o módulo NÃO lê como convenção (nem caminho, nem portal, chave, encontro…).
   * Para o `!` GIRADO: a API só dá a caixa alinhada aos eixos (`bounds()`), e a de uma faixa diagonal cobre
   * a sala quase inteira (no 827 do ep1, um `!` de 619×31 pt a 37° vira 512×399 pt: anda-se fora do desenho
   * e os encontros são contornados). O autor já traçou a diagonal com degraus `!` sem rotação — ignorado o
   * girado, vale a escada (a mesma finalidade). O perfil (G8) põe aqui todo `!` com rotação que não é
   * múltiplo de 90° (`auditMazeRooms` confere).
   */
  ignore: string[] | null;
}
