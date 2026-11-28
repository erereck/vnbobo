/**
 * Constantes do runtime (regra: constantes em config, nunca espalhadas).
 */
import type { InputBinding } from '@vnbobo/format';

/**
 * Ações de entrada padrão e suas teclas (`KeyboardEvent.code`). Cada tecla pertence a UMA
 * ação (teste em `core-runtime.test.ts`). Toque/mouse mapeiam para `confirm` pelo pipeline
 * do toque. Com campo de texto focado, nenhuma tecla dispara.
 */
export const DEFAULT_BINDINGS: Readonly<Record<string, InputBinding>> = {
  confirm: { keys: ['Enter', 'NumpadEnter', 'Space', 'KeyE', 'KeyZ'], label: 'Confirmar' },
  cancel: { keys: ['Backspace', 'KeyX'], label: 'Voltar' },
  skip: { keys: ['ControlLeft', 'ControlRight'], label: 'Pular' },
  pause: { keys: ['Escape', 'KeyP'], label: 'Pausa' },
  up: { keys: ['ArrowUp', 'KeyW'] },
  down: { keys: ['ArrowDown', 'KeyS'] },
  left: { keys: ['ArrowLeft', 'KeyA'] },
  right: { keys: ['ArrowRight', 'KeyD'] },
  dev: { keys: ['F2'], label: 'Depuração' },
};

export const RUNTIME_CONFIG = {
  /** Intervalo do loop de módulos (ms) quando não há rAF (testes). */
  fixedStepMs: 1000 / 60,
  /** Teto de dt por quadro (s) — evita saltos após a aba voltar do segundo plano. */
  maxDtSeconds: 0.1,
  /** Autosave: no máximo uma escrita a cada N ms. */
  autosaveThrottleMs: 1500,
  /** Prefixo das chaves de armazenamento (IndexedDB/localStorage): `novelo:<projectId>:`. */
  storagePrefix: 'novelo',
  /**
   * F8 (fechamento, pedido da F8.10): o IndexedDB que não abre com `UnknownError` (o banco ainda preso pelo navegador
   * anterior que está fechando — pacote Windows) é tentado de novo até N vezes, com este intervalo (ms).
   */
  idbOpenRetries: 5,
  idbOpenRetryMs: 500,
  /** Prefixo do código de save. */
  saveCodePrefix: 'NV1.',
  /** Duração padrão de fade/rampa de música (ms). */
  musicFadeMs: 400,
  /** Esmaecer usado no lugar de transições exóticas (ms mínimos). */
  fallbackTransitionMs: 300,
  /** `skip` segurado: um passo (completar + `tapActions`) a cada N ms. */
  skipRepeatMs: 120,
  /**
   * Novas tentativas de buscar um pedaço de seção/tabela (`createFetchSlideSource`) depois de falha de
   * REDE ou HTTP transitório (408/425/429/5xx), com estas esperas (ms). 404 não repete. Aceitação da F0:
   * uma única requisição abortada (rede instável no celular) deixava o jogo numa tela preta.
   */
  fetchRetryDelaysMs: [500, 1500],
  /**
   * F5 (P01): arrasto VERTICAL mínimo (px de tela) para um gesto do dedo virar `swipe` (o histórico da
   * P02 abre por ele). Bem acima do `TAP_SLOP_PX` (12 px): um toque que escorrega continua sendo toque
   * perdido, nunca abre nada.
   */
  swipeMinPx: 64,
  /** F5 (P01): o deslocamento vertical precisa ser ≥ este fator × o horizontal (diagonal não conta). */
  swipeAxisRatio: 2,
  /**
   * F6 (L02, FORMATO §5.9.2 item 7): rodadas de uma CASCATA de regras (as mudanças feitas por regras são
   * reavaliadas; cada regra dispara no máximo 1× por cascata). Estourou = para e registra erro (o verificador
   * avisa antes: `logic.watchSelfTrigger`).
   */
  watchCascadeLimit: 8,
  /**
   * F6 (L02): camada (`z-index`) do HUD do capítulo (`Chapter.hud`) no palco: por cima dos slides (que usam
   * `auto`/1 nas transições) e por baixo da sobreposição de pausa (`pauseZIndex`).
   */
  hudZIndex: 10,
  /** F6 (L02): camada da sobreposição de pausa (`Chapter.pauseSlide`): por cima do HUD do capítulo. */
  pauseZIndex: 20,
  /**
   * W17 (J05): ao CARREGAR, quantas entradas do histórico salvo o jogo olha para trás procurando a música "tocar
   * entre slides" (`playAcrossSlides`, em repetição) que ainda tocaria no slide carregado (o carry não entra no save).
   * Os slides olhados são buscados na fonte (normalmente já no pedaço da seção carregada).
   */
  carryRestoreLookback: 24,
  /**
   * W17 (fechamento; verificador do grupo player, J01): por quanto tempo (ms) fica na tela o aviso "o ponto do save
   * não existe mais" — a frase tem ~110 caracteres (3 linhas no celular) e o 1º segundo cai no carregamento; o
   * toast padrão (2,5 s) deixava ~1,2 s sobre o slide.
   */
  relocatedNoticeMs: 6000,
  /**
   * W18 (MAL-02): tetos do código de save COLADO/ABERTO (`decodeSaveCode`; o player também confere o texto e o arquivo
   * antes): bytes do JSON depois de inflado e caracteres do código. Um código de 68 KB feito de propósito (zeros
   * comprimidos) inflava 50 MB — o de 1,4 MB, 1 GB — e travava ou derrubava a aba antes da recusa: o teto que protege
   * é o do INFLADO (o inflate para ao passar dele). Um save de verdade tem dezenas de KB (histórico ≤
   * `HISTORY_LIMIT`). O teto do código cabe o JSON máximo mesmo sem compressão nenhuma (4 MiB × 4/3 do base64 ≈ 5,6 M
   * caracteres): todo save que o jogo grava continua indo e voltando.
   */
  saveMaxBytes: 4 * 1024 * 1024,
  saveCodeMaxChars: 6_000_000,
  /**
   * W19 (SES-01): teto (bytes DECODIFICADOS) do cache de sons curtos do motor de áudio (`sfx()`: a ação "Tocar som…",
   * o `sfx` dos scripts e minigames). O `AudioBuffer` é float a 48 kHz: um m4a de ~60 KB com 10 s de voz vira ~1,8 MB
   * (mono). Sem teto, cada som DIFERENTE ficava na memória até fechar o jogo (100 falas dubladas = +183 MB, medido no
   * Edge); passando do teto saem os usados há MAIS tempo (o que ainda toca continua — a fonte segura o buffer dela).
   * 16 MiB cabem ~40 s de voz mono ou ~80 efeitos estéreo de 0,5 s (um minigame inteiro).
   */
  sfxCacheBytes: 16 * 1024 * 1024,
  /**
   * Depois da F8 (PE46): teto (ms) da espera do `ready()` (imagens e fontes do slide) numa ENTRADA, quando o jogo não
   * recebe `GameOptions.readyTimeoutMs`. Vencido, o slide entra assim mesmo e as imagens ainda não decodificadas ficam
   * invisíveis até o `decode()` delas (`SlideView.holdUndecoded`).
   */
  readyTimeoutMs: 4000,
  /**
   * PE46: o teto quando o aparelho diz que a rede é LENTA (`navigator.connection.effectiveType` em
   * `slowConnectionTypes`; o "Slow 4G" do DevTools informa `3g`). A entrada fria de um fundo de 1,4 MB nessa rede leva
   * ~8–12 s: esperar mais com o quadro anterior parado é melhor que entrar com o slide vazio. O valor explícito
   * (`GameOptions.readyTimeoutMs`) vence.
   */
  readyTimeoutSlowMs: 8000,
  slowConnectionTypes: ['slow-2g', '2g', '3g'] as readonly string[],
  /** PE46: esmaecer (ms) de cada imagem segurada pelo teto, depois do `decode()` dela. */
  revealFadeMs: 200,
  /**
   * PE47 (LOAD): de quanto em quanto tempo (ms) o slide que entrou com o teto vencido — pacotes de mídia ainda a
   * caminho — pede de novo as URLs das imagens (`SlideView.rebindImages`): cada imagem aparece (com o esmaecer) quando o
   * pacote DELA chega, não só quando chega o último.
   */
  LOAD_REBIND_POLL_MS: 250,
  /**
   * PE52 (VIEW, f8l): uma imagem de objeto conta como FUNDO do slide (pedida antes do resto, e a entrada que venceu o teto
   * ainda espera por ela até mais um teto) quando a parte dela dentro do palco cobre pelo menos esta fração do palco. A
   * imagem de `Slide.background` conta sempre.
   */
  LOAD_BACKGROUND_MIN_COVER: 0.95,
  /**
   * R1-02 (STAGE, f8m): a MAIOR imagem visível que não é fundo (uma CG, um quadro grande) também segura a revelação da
   * entrada que venceu o teto — dentro do MESMO teto extra do PE52 — quando a parte dela dentro do palco cobre pelo menos
   * esta fração do palco. Uma só por slide (a de maior cobertura); um personagem (~30 %) fica de fora.
   */
  LOAD_HOLD_MIN_COVER: 0.4,
} as const;
