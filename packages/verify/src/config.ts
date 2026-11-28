/**
 * Constantes do verificador (regra do projeto: nada de número mágico espalhado) e o
 * catálogo dos códigos com severidade padrão e descrição pt-BR.
 */
import { INHERITANCE_MAX_DEPTH, type Severity } from '@vnbobo/format';
import type { VerifyCode } from './types.ts';

export const VERIFY_CONFIG = {
  /**
   * F5: saltos de herança a partir dos quais o fim de uma cadeia avisa (`vn.chainNearLimit`): 8 antes
   * do limite do formato (`INHERITANCE_MAX_DEPTH` = 64 → 56). Uma página NVL/chat é uma cadeia (e uma
   * sequência de passos de movimento também); `clear` zera só a página, não os saltos: perto do limite a
   * saída é Desvincular um slide do meio (o editor congela a fala nova no limite).
   */
  chainNearLimitHops: INHERITANCE_MAX_DEPTH - 8,
  /**
   * Largura de referência do palco na tela, em px CSS, para converter `PlayerSettings.minTouchPx`
   * em pt: celular em paisagem com ~360 px de altura → palco de 640 × 360 px (é também o
   * tamanho das capturas de fidelidade). 44 px × 960/640 = 66 pt.
   */
  referenceStagePx: 640,
  /**
   * Limite de iterações do ponto fixo das arestas dinâmicas (`lastViewed` e a volta do `return` a
   * um chamador; o `fallback` do `return` com a pilha vazia é resolvido dentro da busca e não
   * custa iteração). Só uma cadeia "volta → `lastViewed` → `fallback` → …" custa iterações;
   * projetos reais convergem em 2. Sem convergir no limite → `flow.incomplete`.
   */
  maxFixedPointIterations: 1000,
  /** Quantos chamadores/destinos citar numa mensagem antes de resumir. */
  maxListedInMessage: 3,
  /**
   * F6 (`text.smallOnPhone`): o celular de REFERÊNCIA em paisagem, em px CSS (o mesmo `PHONE_FRAME` do
   * "Ver como celular" do editor): o palco inteiro cabe nele (`fitStage`) — 960×540 → ×0,667.
   */
  phoneFramePx: { w: 800, h: 360 },
  /** F6 (`text.smallOnPhone`): menor texto legível no celular, em px CSS (`MIN_PHONE_TEXT_PX` do editor). */
  minPhoneTextPx: 12,
  /**
   * F8.16 (`asset.distorted`): desvio máximo entre a proporção da caixa de uma imagem e a do arquivo (já recortado),
   * como fração: 2 % (o mesmo limite do aviso do compilador do roteiro — F8_DESENHO §3.4).
   */
  distortionTolerance: 0.02,
  /**
   * F8.16 (`object.underDialogue`): fração da área de um objeto sob a caixa de fala a partir da qual avisa (metade). A
   * caixa é a das vagas `box`/`dialogue` do layout no slide RESOLVIDO; no player ela não cresce com o tamanho do texto
   * (o `fitSpeech` do render encolhe o texto dentro do retângulo), então o resultado em 1,0 e em 1,5 é o mesmo.
   */
  underDialogueFraction: 0.5,
  /**
   * F8.16 (`content.intensity`, `asset.branchOnly`): fração da área do PALCO que uma imagem cobre para contar como
   * "tela cheia" (90 %: a tela cheia do roteiro tem sangria; a imagem de um personagem nunca chega perto).
   */
  fullscreenMinArea: 0.9,
  /**
   * F8.16 (`content.intensity`): estimativa de tempo de leitura — caracteres por segundo da fala e o mínimo por slide
   * (o toque, a transição). Só para dar o "por minuto"; nada de exatidão.
   */
  readingCharsPerSecond: 15,
  minSlideMs: 1500,
  /** Folga do risco de transbordo: estimativa com a substituta acima de (1 + folga) × caixa. */
  overflowTolerance: 0.05,
  /** Altura de linha padrão (fração do tamanho da fonte) quando o parágrafo não define. */
  lineHeightEm: 1.2,
  /**
   * Largura MÉDIA de caractere (em em) de texto corrido, por família — estimativa grosseira usada
   * só para comparar a autorada com a substituta (risco de transbordo). Família fora da tabela =
   * `defaultCharWidthEm` (e, sem diferença entre as duas, não há risco).
   */
  defaultCharWidthEm: 0.52,
  charWidthEm: {
    // autoradas (Microsoft/Monotype e outras)
    'comic sans ms': 0.55,
    arial: 0.52,
    'arial black': 0.62,
    'arial rounded mt bold': 0.56,
    calibri: 0.47,
    'calibri light': 0.46,
    cambria: 0.49,
    'trebuchet ms': 0.49,
    'segoe ui': 0.5,
    'segoe ui semibold': 0.51,
    tahoma: 0.49,
    verdana: 0.58,
    'times new roman': 0.45,
    georgia: 0.5,
    consolas: 0.55,
    impact: 0.44,
    garamond: 0.42,
    'book antiqua': 0.47,
    'bookman old style': 0.53,
    bahnschrift: 0.47,
    'bahnschrift condensed': 0.4,
    'agency fb': 0.36,
    algerian: 0.62,
    'blackadder itc': 0.45,
    abadi: 0.47,
    'ink free': 0.5,
    // substitutas livres (@vnbobo/fonts)
    'comic relief': 0.55,
    arimo: 0.52,
    'archivo black': 0.64,
    nunito: 0.53,
    carlito: 0.47,
    caladea: 0.49,
    'fira sans': 0.52,
    'open sans': 0.55,
    tinos: 0.45,
    inconsolata: 0.5,
    anton: 0.42,
    'eb garamond': 0.43,
    barlow: 0.48,
    'barlow condensed': 0.4,
    'saira condensed': 0.4,
    'cinzel decorative': 0.68,
    'pinyon script': 0.42,
    'patrick hand': 0.45,
    'pt sans': 0.48,
    rubik: 0.53,
    chewy: 0.5,
    'cascadia mono': 0.6,
  } as Readonly<Record<string, number>>,
} as const;

/**
 * Famílias da Microsoft/Monotype (e afins) que NUNCA podem ser hospedadas (CLAUDE.md #4,
 * DECISOES #7). Comparação sem diferenciar maiúsculas. `PROPRIETARY_FONT_PREFIXES` cobre
 * famílias com variantes (`Segoe UI Semibold`, `Wingdings 3`…).
 */
export const PROPRIETARY_FONTS: readonly string[] = [
  'abadi',
  'agency fb',
  'aharoni',
  'algerian',
  'arial',
  'bahnschrift',
  'blackadder itc',
  'book antiqua',
  'bookman old style',
  'bradley hand itc',
  'britannic bold',
  'brush script mt',
  'calibri',
  'cambria',
  'cambria math',
  'candara',
  'castellar',
  'century',
  'century gothic',
  'comic sans ms',
  'consolas',
  'constantia',
  'corbel',
  'courier new',
  'ebrima',
  'elephant',
  'forte',
  'franklin gothic',
  'gabriola',
  'gadugi',
  'garamond',
  'georgia',
  'gill sans mt',
  'harrington',
  'impact',
  'ink free',
  'javanese text',
  'jokerman',
  'leelawadee',
  'malgun gothic',
  'marlett',
  'mistral',
  'monotype corsiva',
  'mv boli',
  'myanmar text',
  'nirmala ui',
  'palatino linotype',
  'papyrus',
  'perpetua',
  'rockwell',
  'segoe',
  'showcard gothic',
  'sitka',
  'snap itc',
  'sylfaen',
  'symbol',
  'tahoma',
  'tempus sans itc',
  'times new roman',
  'trebuchet ms',
  'tw cen mt',
  'verdana',
  'webdings',
  'wingdings',
  'yu gothic',
];

export const PROPRIETARY_FONT_PREFIXES: readonly string[] = [
  'arial ',
  'bahnschrift ',
  'calibri ',
  'cambria ',
  'century ',
  'franklin gothic ',
  'gill sans ',
  'leelawadee ',
  'lucida ',
  'microsoft ',
  'ms ',
  'segoe ',
  'sitka ',
  'tw cen ',
  'wingdings ',
  'yu ',
];

/** Família proprietária (Microsoft/Monotype)? */
export function isProprietaryFont(family: string): boolean {
  const f = family.trim().toLowerCase().replace(/\s+/g, ' ');
  return PROPRIETARY_FONTS.includes(f) || PROPRIETARY_FONT_PREFIXES.some((p) => f.startsWith(p));
}

/** Catálogo dos códigos do verificador: severidade PADRÃO + descrição pt-BR. */
export const VERIFY_CODES = {
  'flow.unreachable': {
    severity: 'warn',
    description: 'Slide que nenhum caminho alcança a partir das entradas (oculto inalcançável = info).',
  },
  'flow.deadEnd': {
    severity: 'warn',
    description: 'Slide alcançável sem saída de jogo (só a pausa tira o jogador dali).',
  },
  'flow.deadLink': { severity: 'error', description: 'Ação aponta para slide ou capítulo que não existe.' },
  'flow.hiddenOnlyByNext': {
    severity: 'info',
    description: 'Slide oculto alcançado só por "próximo" a partir de outro oculto (DECISOES #18b).',
  },
  'flow.callWithoutReturn': {
    severity: 'warn',
    description: 'Região chamada por `call` que pode sair sem `return` (deixa quadro velho na pilha).',
  },
  'flow.navInOnExit': { severity: 'warn', description: 'Navegação dentro de `onExit` (o runtime ignora).' },
  'flow.navShadowed': {
    severity: 'info',
    description: 'Navegação que nunca vale: outra incondicional depois, na mesma lista, vence (FORMATO §8.1).',
  },
  'flow.inertNav': {
    severity: 'info',
    description:
      'Clique sem `ui` (ou `input.confirm`) num slide `tapAnywhere`: vira "tocar em qualquer lugar" e a navegação dele, para outro destino, nunca acontece.',
  },
  'flow.incomplete': {
    severity: 'warn',
    description:
      'O ponto fixo do grafo não convergiu no limite de iterações: alcançáveis e becos sem saída podem estar incompletos.',
  },
  'expr.crossSlideBase': {
    severity: 'warn',
    description:
      '`visible()`/`textOf()` de objeto de OUTRO slide com base oculta, condicional (`visibleWhen`) ou com texto (o runtime não vê a base).',
  },
  'expr.unknownRef': {
    severity: 'warn',
    description:
      '`visible()`/`textOf()` com ID que não é objeto nem identidade do projeto; `visited()` (parâmetro `slideId` do `GAME_FUNCTIONS`) de slide que não existe — sempre falso (W17).',
  },
  'expr.typeMismatch': {
    severity: 'warn',
    description:
      'Comparação de variável com valor literal de OUTRO tipo (`pontos == "10"` com `pontos` Número; W17): `==` nunca é verdadeira, `!=` sempre, `<`/`>` param a ação.',
  },
  'touch.smallTarget': {
    severity: 'warn',
    description:
      'Alvo de clique menor que o mínimo e sem espaço livre para a ampliação automática; campo de texto menor que o mínimo (nunca é ampliado).',
  },
  'privacy.localPath': {
    severity: 'error',
    description: 'Caminho local nos dados (pasta de usuário = erro; outros caminhos absolutos = aviso).',
  },
  'privacy.metadata': { severity: 'warn', description: 'Metadado privado (e-mail) nos dados do projeto.' },
  'font.unlicensed': {
    severity: 'error',
    description: 'Fonte proprietária ou sem licença declarada que seria publicada (nunca hospedar Microsoft/Monotype).',
  },
  'text.overflowRisk': {
    severity: 'warn',
    description: 'Texto pode transbordar a caixa com a fonte substituta (estimativa por largura média).',
  },
  'asset.missing': { severity: 'error', description: 'Asset referenciado ausente do manifesto ou do disco.' },
  // --- W19 (fechamento; pedido 1 do grupo pipeline) --------------------------------------------------
  'asset.unsupportedFormat': {
    severity: 'warn',
    description:
      'Objeto ou ação cita um asset num formato que o navegador não mostra/toca (`kind: "other"` — WMF/EMF, WMV, MIDI…): o build não o publica e a versão publicada tira a referência.',
  },
  'vn.chainNearLimit': {
    severity: 'warn',
    description:
      'Fim de uma cadeia de herança perto do limite de saltos (≥ 56 de 64): para continuar encadeando, desvincule um slide do meio (a fala com `clear` não encurta a cadeia).',
  },
  'vn.layoutUnused': { severity: 'info', description: 'Layout de jogo que nenhum slide usa.' },
  'vn.characterUnused': {
    severity: 'info',
    description:
      'Num projeto com a camada de fala (layouts ou `line`): personagem que nenhuma fala usa, sem etiqueta/prefixo/cor da Fala v0 e sem imagem em nenhum slide.',
  },
  'vn.portraitMissing': {
    severity: 'warn',
    description:
      'Fala num layout com vaga de retrato e personagem sem imagem para a expressão (sem `icon`): a vaga fica vazia.',
  },
  'vn.balloonNoAnchor': {
    severity: 'warn',
    description:
      'Fala num layout de balão sem `line.anchor`: o balão fica no lugar do modelo, sem apontar para ninguém.',
  },
  'vn.overrideNoop': {
    severity: 'info',
    description: 'Sobrescrita igual ao valor herdado: não muda nada ("Restaurar herança" limpa).',
  },
  'vn.worldOnLayoutSlot': {
    severity: 'warn',
    description:
      'Ação de mundo (mostrar/ocultar/texto/imagem/posição) num objeto de layout: vale por cima da fala em todas as falas seguintes até o fim do capítulo.',
  },
  'vn.worldPoseVsOverride': {
    severity: 'warn',
    description:
      '`setPos` do mundo num objeto que também tem pose por sobrescrita (`x`/`y`): o mundo é aplicado depois e anula os passos de movimento.',
  },
  // --- F6 (L03) ---------------------------------------------------------------------------------------
  'flow.tapAnywhereMenu': {
    severity: 'warn',
    description:
      'Slide "tocar em qualquer lugar" que virou menu (`choices`, ou 2+ objetos navegando por clique para 2+ destinos): tocar fora dos botões avança em silêncio.',
  },
  'anim.clickGroupInDialogue': {
    severity: 'warn',
    description:
      'Grupo "Ao Clicar" da timeline num slide `tapAnywhere` sem `afterMs`: o toque não dispara grupos `click` (FORMATO §5.1), então a animação nunca toca.',
  },
  // --- W18 (fechamento; pedido 3 do grupo editor) ----------------------------------------------------
  'anim.triggerNotUi': {
    severity: 'warn',
    description:
      'Gatilho de sequência interativa ("Gatilho › Ao Clicar em") sem "Recebe Toque" (`ui`) num slide `tapAnywhere`: o toque nele vira "tocar em qualquer lugar" e avança o slide — a animação nunca toca.',
  },
  'text.smallOnPhone': {
    severity: 'info',
    description:
      'Texto com menos de 12 px CSS no celular de referência (800×360; palco 960×540 → ×0,667). Um por slide.',
  },
  'logic.varUndeclared': {
    severity: 'error',
    description: 'Expressão, modelo de texto ou controle cita uma variável que não está declarada.',
  },
  'logic.varNeverWritten': {
    severity: 'info',
    description:
      'Variável lida (condição, rótulo, barra) que nada escreve (ações, campo de texto, `prompt`, módulos pelos padrões da config, correções de save): vale sempre o valor inicial.',
  },
  'logic.varNeverRead': {
    severity: 'info',
    description: 'Variável escrita que nada lê (condições, rótulos, barras, regras, módulos pelos padrões da config).',
  },
  'logic.conditionConstant': {
    severity: 'warn',
    description:
      'Condição que só depende de literais e de variáveis nunca escritas: é sempre verdadeira ou sempre falsa (ex. "mostrar na sequência" sempre falsa; "só deixar avançar" sempre falsa trava o slide).',
  },
  'logic.watchSelfTrigger': {
    severity: 'warn',
    description:
      'Regra que escreve, sem condição, uma variável que ela mesma observa: dispara de novo a cada rodada até o limite da cascata.',
  },
  'logic.hudCoversUi': {
    severity: 'warn',
    description:
      'Objeto do HUD com toque cobrindo um objeto que recebe toque (`ui`, escolha) de um slide do capítulo, ou um objeto de um minigame com `hud: "show"`: o HUD rouba o toque.',
  },
  'logic.hudIgnoredField': {
    severity: 'info',
    description:
      'Slide do HUD com avanço, módulo, desafio, escolhas, temporizadores ou regras: no HUD esses campos não valem.',
  },
  'logic.hudOnEnterWrites': {
    severity: 'error',
    description:
      '"Ao Entrar" do slide do HUD muda o estado do jogo (variável, item, save, checkpoint, navegação): roda a cada montagem do HUD (inclusive ao carregar).',
  },
  'logic.itemUnknown': {
    severity: 'warn',
    description:
      'Item literal (`giveItem`/`removeItem`/`has`) que não é chave da tabela de itens da lista (`itemTable`): a imagem do inventário sumiria.',
  },
  'logic.linkIntoConditional': {
    severity: 'info',
    description:
      'Link explícito (`goto`/`call`/`randomGoto`) para um slide com "Mostrar na sequência só quando…": o link entra mesmo com a condição falsa.',
  },
  'logic.imageExprAssets': {
    severity: 'warn',
    description:
      '"Trocar imagem conforme…" (`imageExpr`) sem lista conhecida de imagens (literais ou coluna `asset` de tabela): o site leva todas as imagens do projeto.',
  },
  'logic.meterRange': {
    severity: 'warn',
    description: 'Barra (`meter`) com máximo menor ou igual ao mínimo: fica sempre vazia.',
  },
  'logic.tableType': {
    severity: 'warn',
    description: 'Célula de tabela fora do tipo da coluna (`TableDef.columns`).',
  },
  'script.opaque': {
    severity: 'info',
    description:
      'Módulo ou função de script: o verificador não enxerga o que o código lê ou escreve (um achado por módulo, no 1º slide que o usa).',
  },
  // --- W17 -------------------------------------------------------------------------------------------
  'script.varUndeclared': {
    severity: 'warn',
    description:
      'Script grava (`ctx.vars.set`) uma variável que não está declarada (pelos literais de `scriptVars`): vale na partida, mas o carregar de um save a descarta (some ao carregar).',
  },
  // --- F8.16 -----------------------------------------------------------------------------------------
  'flow.inescapableLoop': {
    severity: 'warn',
    description:
      'Ciclo de slides alcançável sem saída: depois de uma volta, nenhuma escolha nem ação leva a um slide fora dele (uma saída que só vale enquanto um slide do ciclo não foi visitado não conta).',
  },
  'asset.distorted': {
    severity: 'warn',
    description: 'Imagem esticada: a proporção da caixa difere da do arquivo (já recortado) em mais de 2 %.',
  },
  'object.underDialogue': {
    severity: 'warn',
    description:
      'Objeto do palco com mais da metade sob a caixa de fala do layout (vagas `box`/`dialogue`), nos tamanhos de texto 1,0 e 1,5.',
  },
  'vn.inheritsUnreached': {
    severity: 'warn',
    description:
      'O pai da herança (`inherits.from`) não leva ao slide por nenhum caminho: o palco herdado é o de um slide que o jogador não viu logo antes.',
  },
  'expr.passageOutside': {
    severity: 'warn',
    description:
      '`here()`/`times()`/`chosen()` de um slide de OUTRA seção (fora dela valem falso/0/nulo), ou variável de seção lida fora da seção (vale o inicial).',
  },
  'expr.exclusiveVisited': {
    severity: 'info',
    description:
      'Condições que testam dois destinos do mesmo menu por `visited()`/`here()` sem tratar "os dois" (o menu que volta a si deixa os dois visitados) — `chosen()` diz o último escolhido.',
  },
  'content.intensity': {
    severity: 'info',
    description:
      'Tremores e flashes (`Effect.intensity`) por seção e por minuto estimado de leitura, com os que caem com uma tela cheia aberta.',
  },
  'asset.branchOnly': {
    severity: 'info',
    description: 'Tela cheia que só aparece em ramos: todo caminho até ela passa por uma escolha (a escolha citada).',
  },
  'content.sensitive': {
    severity: 'info',
    description:
      'Imagem marcada como sensível, com ou sem alternativa (`sensitive.alt`); aviso quando o projeto marca imagens e não declara a opção `role: "sensitive"`.',
  },
  'chapter.endsAtTitle': {
    severity: 'info',
    description:
      'Capítulo de história cujo fim volta à tela de título e que tem um próximo capítulo de história: o jogador só segue pela tela Capítulos.',
  },
} as const satisfies Record<VerifyCode, { severity: Severity; description: string }>;
