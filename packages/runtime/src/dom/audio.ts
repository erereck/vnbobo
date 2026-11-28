/**
 * Áudio (Web Audio). Regras (análise §4.7; FORMATO §5 `BgmCue`, §6 `MediaSpec`):
 * - destravado no 1º toque ("Toque para jogar");
 * - música em streaming (`<audio>` → MediaElementSource → GainNode): no iPhone o volume do
 *   `<audio>` não pode ser alterado por código, por isso o ganho;
 * - canal BGM: "faixa atual" = tocando e NÃO terminada (mesma faixa não reinicia; sem `loop`
 *   e já terminada recomeça); volume efetivo = `TrackDef.volume` × volume do cue; mesma
 *   faixa com outro volume faz RAMPA, sem reiniciar; `null` = silêncio;
 * - canal SFX: sons curtos decodificados (AudioBuffer), num cache com TETO em bytes decodificados
 *   (`RUNTIME_CONFIG.sfxCacheBytes`; saem os usados há mais tempo) que o jogo esvazia ao sair para o título
 *   (`releaseSounds`) — W19, SES-01;
 * - canal CARRY: mídia do slide que "toca entre slides" (`playAcrossSlides > 1`) continua
 *   por cima da BGM; cada entrada de slide desconta 1; para no fim da contagem, em
 *   endShow/startChapter/newGame/load, em `stopSfx()` e ao terminar. Não vai para o save. UMA cópia por
 *   mídia (`CarryOptions.key`, o asset — W19, PPTX-02): voltar ao slide que a toca não empilha outra;
 * - `navigator.audioSession.type = 'playback'` quando existir (chave de silêncio do iPhone);
 * - pausa do jogo suspende o contexto; voltar retoma.
 *
 * Testabilidade (happy-dom não tem Web Audio): o `AudioContext` é INJETÁVEL.
 *
 * Implementação (T10):
 * - Antes do `unlock()` nada toca: a última música pedida fica guardada e começa no destravamento
 *   (o 1º toque do jogador). Sem Web Audio (navegador antigo), cai para `<audio>` com `volume`.
 * - Contagem do carry: `carry(el, n)` = a mídia ainda toca em mais `n` ENTRADAS de slide (a do
 *   slide para onde o jogador vai conta). `slideEntered()` com o contador em 0 para a mídia (com
 *   `fadeOutMs`); senão desconta 1. Ex.: `numSld = 2` → `carry(el, 1)`: toca no slide de origem e
 *   no seguinte; para ao entrar no terceiro.
 * - O elemento levado ao carry é MOVIDO (nunca desanexado) para um contêiner oculto do motor
 *   (`[data-nv-carry]`, filho do `<body>`), fora da raiz do slide, ANTES do `dispose` da visão (o
 *   render só para a mídia que continua dentro da raiz — regra do T08). Pela especificação HTML,
 *   mídia REMOVIDA do documento é pausada; mover num só passo (`appendChild`) não pausa (medido no
 *   Edge: desanexar parava o áudio do launcher; mover mantém tocando).
 * - O carry mantém o recorte do FIM (`trimEndMs`: para, ou volta ao `trimStartMs` com `loop`) por
 *   `timeupdate` + um temporizador curto perto do fim; ao parar, o elemento sai do contêiner.
 * - Troca de faixa: a antiga some em `fadeMs` (padrão `RUNTIME_CONFIG.musicFadeMs`) e a nova entra
 *   em `fadeMs` (ausente = na hora, como o `PlayMusic` do VBA); mesma faixa com outro volume faz
 *   rampa de `fadeMs` (padrão `musicFadeMs`).
 * - Volumes das Configurações (mestre/canal) valem NA HORA também na mídia de slide (que não passa
 *   pelo Web Audio: volume do elemento): a do carry o motor reaplica (`carry(…, { volume, channel })`);
 *   a das visões montadas o jogo reaplica pelo `onVolumeChange`.
 * - QUEDA DE REDE (W7, aceitação dos jogos): a faixa que começa sem internet deixa o `<audio>` em ERRO
 *   (`error`, `readyState` 0) e a mesma faixa não reinicia por regra — a música sumia até a zona trocar de
 *   faixa. Agora o erro da voz ATUAL marca a faixa como falha e ela é TENTADA DE NOVO (a fonte é recarregada
 *   — `load()` — e toca de onde estava): no evento `online` da janela, na próxima entrada de slide (no
 *   máximo a cada `BGM_RETRY_SLIDE_MS`) e por tempo, em espera crescente (`BGM_RETRY_DELAYS_MS`); pedir a
 *   mesma faixa com ela em falha também tenta de novo. Os sons curtos (SFX) que falharam ao baixar saem do
 *   cache de decodificação (o próximo pedido baixa de novo).
 */
import type { TrackDef } from '@vnbobo/format';
import { RUNTIME_CONFIG } from '../core/config.ts';

/** Subconjunto do `AudioContext` que o motor usa (um `AudioContext` real satisfaz). */
export type AudioContextLike = Pick<
  AudioContext,
  | 'state'
  | 'currentTime'
  | 'destination'
  | 'resume'
  | 'suspend'
  | 'close'
  | 'createGain'
  | 'decodeAudioData'
  | 'createBufferSource'
  | 'createMediaElementSource'
>;

export interface AudioEngine {
  /** Chamar dentro de um gesto do usuário. */
  unlock(): Promise<void>;
  readonly unlocked: boolean;
  music(
    track: (TrackDef & { url: string }) | null,
    opts?: { fadeMs?: number; volume?: number; restart?: boolean },
  ): void;
  /** Faixa atual (tocando e não terminada), ou null. */
  readonly currentTrack: string | null;
  sfx(url: string, volume?: number): void;
  /** Para os SFX E o canal carry (`sound { stopAll }`). */
  stopSfx(): void;
  /**
   * W19 (SES-01; aditivo): esvazia o cache de sons decodificados (`sfx()`); o que ainda toca continua (a fonte segura o
   * buffer dela até acabar). O jogo chama ao sair para o título/capítulos/carregar — o motor vive a sessão inteira.
   */
  releaseSounds?(): void;
  /** Bytes decodificados no cache de sons agora (diagnóstico/testes; aditivo, W19). */
  readonly soundCacheBytes?: number;
  /**
   * Passa uma mídia do slide que sai para o canal carry, tocando por mais `slides` entradas. O
   * motor MOVE o elemento para um contêiner próprio no documento (fora da raiz do slide).
   * `trimStartMs`/`trimEndMs` (aditivos, T10): o recorte continua valendo no carry.
   * `volume`/`channel` (aditivos, T10): com `volume`, o motor reaplica `volume × mestre × canal`
   * no elemento quando o volume muda (Configurações).
   */
  carry(media: HTMLMediaElement, slides: number, opts?: CarryOptions): void;
  /** Uma entrada de slide aconteceu (desconta o carry). */
  slideEntered(): void;
  /**
   * Para o carry (endShow, startChapter, newGame, load). Com `key` (aditivo, W19 — PPTX-02), só a mídia levada com essa
   * chave (`CarryOptions.key`): a cópia do slide que começa a tocar a MESMA mídia de novo.
   */
  stopCarry(key?: string): void;
  suspend(): void;
  resume(): void;
  setMasterVolume(v: number): void;
  destroy(): void;
  /**
   * Volume de um canal (0..1; aditivo, T10): `music` = BGM e a mídia de slide que é música
   * (`loop`, ou levada entre slides com ≥ 30 s); `sfx` = sons e o resto da mídia de slide (o jogo
   * multiplica o volume da mídia de slide por `channelVolume(canal)` e o REAPLICA quando o volume
   * muda — `onVolumeChange`; a do carry o motor reaplica).
   */
  setChannelVolume(channel: 'music' | 'sfx', v: number): void;
  /** Volume efetivo (mestre × canal) para mídia tocada fora do motor (aditivo, T10). */
  channelVolume(channel: 'music' | 'sfx'): number;
  /** Mídias no canal carry agora (diagnóstico/testes; aditivo, T10). */
  readonly carrying: number;
  /**
   * Avisa quando o volume mestre ou de um canal muda (aditivo, T10): o jogo reaplica o volume na
   * mídia de slide que já toca (ela não passa pelo Web Audio). Devolve o desligamento.
   */
  onVolumeChange?(listener: () => void): () => void;
}

/** Opções de `AudioEngine.carry`. */
export interface CarryOptions {
  fadeOutMs?: number;
  trimStartMs?: number;
  trimEndMs?: number;
  /** Volume base da mídia (`MediaSpec.volume`, sem mestre/canal). */
  volume?: number;
  /** Canal do volume (padrão `sfx`; música de slide = `music`). */
  channel?: 'music' | 'sfx';
  /**
   * W19 (PPTX-02; aditivo): identidade da mídia (o jogo usa o asset). O carry tem UMA cópia por chave: levar outra com a
   * mesma chave para a anterior na hora (nunca duas cópias da mesma música tocando juntas); `stopCarry(key)` para a dela.
   */
  key?: string;
}

export interface AudioEngineOptions {
  /** Fábrica do contexto (testes injetam um falso). Padrão: `new AudioContext()`. */
  context?: () => AudioContextLike;
  /** Cria o `<audio>` da BGM (padrão `document.createElement('audio')`). */
  createAudio?: () => HTMLAudioElement;
  /** Busca de bytes dos SFX (padrão `fetch`). */
  fetch?: (url: string) => Promise<ArrayBuffer>;
  /** Diagnóstico (falha ao tocar, formato não suportado…). */
  log?: (level: 'debug' | 'warn', message: string) => void;
  /**
   * De onde vem o evento `online` (aditivo, W7; padrão a janela global, quando houver). `null` = não ouvir
   * (as outras tentativas — entrada de slide e por tempo — continuam).
   */
  network?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null;
  /** Teto do cache de sons decodificados em bytes (aditivo, W19; padrão `RUNTIME_CONFIG.sfxCacheBytes`). */
  sfxCacheBytes?: number;
}

/**
 * Espera entre as tentativas POR TEMPO de uma faixa de música que falhou (ms; a última se repete até o teto
 * de tentativas). O evento `online` e a entrada de slide tentam fora dessa conta.
 */
export const BGM_RETRY_DELAYS_MS: readonly number[] = [2000, 5000, 10000, 20000, 30000];
/** Tentativas por tempo no máximo, por faixa (zera quando a faixa toca ou num `online`). */
export const BGM_RETRY_MAX = 12;
/** Entrada de slide tenta de novo a faixa em falha no máximo a cada N ms. */
export const BGM_RETRY_SLIDE_MS = 3000;

/**
 * Voz da BGM: um `<audio>` com a fonte e o ganho do Web Audio, REAPROVEITADA entre faixas (no
 * Chromium um elemento capturado por `createMediaElementSource` não é coletado: criar um por
 * troca de faixa vazava 1 elemento por troca — medido no ep3, que troca de faixa entre slides).
 */
interface Voice {
  el: HTMLAudioElement;
  gain: GainNode | null;
  /** Canal que usa a voz agora (tocando ou sumindo), ou null = livre. */
  channel: BgmChannel | null;
  timer: ReturnType<typeof setTimeout> | null;
}

interface BgmChannel {
  id: string;
  voice: Voice;
  /** Volume alvo (faixa × cue). */
  volume: number;
  ended: boolean;
  /** URL da faixa (para tentar de novo depois de um erro de rede). */
  url: string;
  /** O `<audio>` deu erro (rede, arquivo) e a faixa ainda não voltou a tocar. */
  failed: boolean;
  /** Tentativas por tempo já feitas desde a última vez que tocou (ou do último `online`). */
  retries: number;
  /** Instante (ms do relógio de parede) da última tentativa. */
  lastTry: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
}

/** Vozes da BGM no máximo (a atual + até duas sumindo em rampa). */
const MAX_VOICES = 3;

interface CarryItem {
  el: HTMLMediaElement;
  left: number;
  fadeOutMs: number;
  onEnded: () => void;
  onTime: () => void;
  wasPlaying: boolean;
  /** Recorte em segundos (início; segundos cortados do FIM). */
  trimStart: number;
  trimEnd: number;
  trimTimer: ReturnType<typeof setTimeout> | null;
  /** Volume base e canal (reaplicados quando o volume muda); `null` = o motor não mexe. */
  volume: number | null;
  channel: 'music' | 'sfx';
  /** Fração restante da rampa de saída (1 = sem rampa). */
  fade: number;
  /** Identidade da mídia (`CarryOptions.key`); `null` = sem chave (nunca trocada por outra). */
  key: string | null;
}

/**
 * Som curto no cache (W19, SES-01): a decodificação (uma por URL) e o tamanho DECODIFICADO (0 enquanto decodifica ou
 * sem tamanho conhecido — não conta no teto e não sai).
 */
interface SoundEntry {
  buffer: Promise<AudioBuffer | null>;
  bytes: number;
}

/** Bytes de um `AudioBuffer` decodificado (float de 32 bits por amostra e canal). */
function decodedBytes(b: AudioBuffer): number {
  const len = Number(b.length);
  const ch = Number(b.numberOfChannels);
  if (Number.isFinite(len) && len > 0 && Number.isFinite(ch) && ch > 0) return len * ch * 4;
  return 0;
}

/** Contêiner oculto do canal carry (no documento: mídia fora do documento é pausada). */
const CARRY_ATTR = 'data-nv-carry';

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}

export function createAudioEngine(opts: AudioEngineOptions = {}): AudioEngine {
  let ctx: AudioContextLike | null = null;
  let master: GainNode | null = null;
  const gains: { music: GainNode | null; sfx: GainNode | null } = { music: null, sfx: null };
  let unlocked = false;
  let destroyed = false;
  let suspended = false;
  let masterVolume = 1;
  const channelVolumes = { music: 1, sfx: 1 };
  let bgm: BgmChannel | null = null;
  /** Pedido de música feito antes do destravamento (só o último vale). */
  let pending: {
    track: (TrackDef & { url: string }) | null;
    opts: { fadeMs?: number; volume?: number; restart?: boolean };
  } | null = null;
  const voices: Voice[] = [];
  const sfxSources = new Set<AudioBufferSourceNode | HTMLAudioElement>();
  /**
   * Cache dos sons decodificados, em ordem de USO (o 1º do `Map` é o usado há mais tempo). W19 (SES-01): com teto em
   * bytes decodificados (`sfxCacheBytes`) — antes guardava cada URL até o `destroy()`.
   */
  const buffers = new Map<string, SoundEntry>();
  let bufferBytes = 0;
  const sfxCacheMax = Math.max(0, opts.sfxCacheBytes ?? RUNTIME_CONFIG.sfxCacheBytes);
  const carried: CarryItem[] = [];
  const timers = new Set<ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>>();
  const volumeListeners = new Set<() => void>();
  const log = opts.log ?? (() => undefined);

  const createAudio = (): HTMLAudioElement =>
    opts.createAudio ? opts.createAudio() : (globalThis.document.createElement('audio') as HTMLAudioElement);

  const fetchBytes =
    opts.fetch ??
    (async (url: string): Promise<ArrayBuffer> => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
      return r.arrayBuffer();
    });

  const now = (): number => ctx?.currentTime ?? 0;

  /** Rampa linear de um `AudioParam` (ou valor direto, sem contexto). */
  const ramp = (g: GainNode, to: number, ms: number): void => {
    const p = g.gain;
    const t = now();
    try {
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      if (ms > 0) p.linearRampToValueAtTime(to, t + ms / 1000);
      else p.setValueAtTime(to, t);
    } catch {
      p.value = to;
    }
  };

  const elementVolume = (channel: 'music' | 'sfx', v: number): number =>
    clamp01(v * (ctx ? 1 : masterVolume * channelVolumes[channel]));

  const play = (el: HTMLMediaElement): void => {
    try {
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch((e: unknown) => log('warn', `áudio não tocou: ${String(e)}`));
    } catch (e) {
      log('warn', `áudio não tocou: ${String(e)}`);
    }
  };

  const stopElement = (el: HTMLMediaElement): void => {
    try {
      el.pause();
      el.removeAttribute('src');
      el.load();
    } catch {
      // ambiente sem mídia
    }
  };

  const clearRetry = (ch: BgmChannel): void => {
    if (ch.retryTimer) clearTimeout(ch.retryTimer);
    ch.retryTimer = null;
  };

  /** Libera a voz (para o elemento; os nós continuam ligados para a próxima faixa). */
  const releaseVoice = (v: Voice): void => {
    if (v.timer) clearTimeout(v.timer);
    v.timer = null;
    if (v.channel) clearRetry(v.channel);
    v.channel = null;
    stopElement(v.el);
  };

  /**
   * Tenta de novo a faixa ATUAL que deu erro (queda de rede): recarrega a fonte e toca de onde estava. Sem
   * efeito se a faixa já mudou, já voltou a tocar ou o motor foi destruído.
   */
  const retryBgm = (ch: BgmChannel, why: string): void => {
    if (destroyed || bgm !== ch || !ch.failed || ch.voice.channel !== ch) return;
    clearRetry(ch);
    ch.lastTry = Date.now();
    const el = ch.voice.el;
    let at = 0;
    try {
      at = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    } catch {
      at = 0;
    }
    log('debug', `música ${ch.id}: tentando de novo (${why})`);
    try {
      el.src = ch.url;
      el.load();
    } catch (e) {
      log('warn', `música ${ch.id}: não deu para recarregar: ${String(e)}`);
    }
    if (at > 0) {
      const seek = (): void => {
        el.removeEventListener('loadedmetadata', seek);
        if (bgm !== ch) return;
        try {
          el.currentTime = at;
        } catch {
          // sem metadados
        }
      };
      el.addEventListener('loadedmetadata', seek);
    }
    if (!suspended) play(el);
  };

  /** Próxima tentativa POR TEMPO (espera crescente, até `BGM_RETRY_MAX`). */
  const scheduleRetry = (ch: BgmChannel): void => {
    if (ch.retryTimer || ch.retries >= BGM_RETRY_MAX || destroyed) return;
    const delay = BGM_RETRY_DELAYS_MS[Math.min(ch.retries, BGM_RETRY_DELAYS_MS.length - 1)] ?? 30000;
    ch.retryTimer = setTimeout(() => {
      ch.retryTimer = null;
      ch.retries++;
      retryBgm(ch, `espera de ${delay} ms`);
    }, delay);
  };

  /** O `<audio>` da faixa atual deu erro (rede caiu, arquivo não veio): marca e agenda a nova tentativa. */
  const bgmFailed = (ch: BgmChannel): void => {
    if (destroyed || bgm !== ch) return;
    const el = ch.voice.el as HTMLMediaElement & { error?: MediaError | null };
    if (!ch.failed) log('warn', `música ${ch.id} não carregou (erro ${el.error?.code ?? '?'}): tentando de novo`);
    ch.failed = true;
    scheduleRetry(ch);
  };

  /** A internet voltou: a faixa em falha tenta na hora (e a contagem de tentativas zera). */
  const onOnline = (): void => {
    const ch = bgm;
    if (!ch?.failed) return;
    ch.retries = 0;
    retryBgm(ch, 'a internet voltou');
  };
  const network =
    opts.network !== undefined
      ? opts.network
      : typeof (globalThis as { addEventListener?: unknown }).addEventListener === 'function'
        ? (globalThis as unknown as EventTarget)
        : null;
  network?.addEventListener('online', onOnline);

  /** Some com a BGM (rampa e depois para). */
  const fadeOutBgm = (ch: BgmChannel, ms: number): void => {
    const v = ch.voice;
    if (v.channel !== ch) return;
    if (v.gain && ms > 0 && !suspended) {
      ramp(v.gain, 0, ms);
      if (v.timer) clearTimeout(v.timer);
      v.timer = setTimeout(() => {
        if (v.channel === ch) releaseVoice(v);
      }, ms + 50);
    } else releaseVoice(v);
  };

  /** Uma voz livre (ou a que está sumindo há mais tempo, cortada). */
  const takeVoice = (): Voice => {
    let v = voices.find((x) => x.channel === null);
    if (!v && voices.length < MAX_VOICES) {
      const el = createAudio();
      el.preload = 'auto';
      const voice: Voice = { el, gain: null, channel: null, timer: null };
      el.addEventListener('ended', () => {
        if (voice.channel) voice.channel.ended = true;
      });
      // queda de rede: a faixa atual é tentada de novo (ver o cabeçalho); tocou = a falha acabou
      el.addEventListener('error', () => {
        if (voice.channel) bgmFailed(voice.channel);
      });
      el.addEventListener('playing', () => {
        const ch = voice.channel;
        if (!ch?.failed) return;
        ch.failed = false;
        ch.retries = 0;
        clearRetry(ch);
        log('debug', `música ${ch.id}: voltou a tocar`);
      });
      if (ctx && gains.music) {
        try {
          const src = ctx.createMediaElementSource(el);
          const g = ctx.createGain();
          g.gain.value = 0;
          src.connect(g);
          g.connect(gains.music);
          voice.gain = g;
        } catch (e) {
          log('warn', `música sem Web Audio: ${String(e)}`);
        }
      }
      voices.push(voice);
      v = voice;
    }
    if (!v) {
      // todas ocupadas: corta a mais antiga que não é a atual
      v = voices.find((x) => x.channel !== bgm) ?? (voices[0] as Voice);
      releaseVoice(v);
    }
    return v;
  };

  const ensureGraph = (): boolean => {
    if (ctx) return true;
    try {
      const make = opts.context ?? (() => new AudioContext() as AudioContextLike);
      ctx = make();
    } catch (e) {
      log('warn', `Web Audio indisponível: ${String(e)} (usando <audio> direto)`);
      ctx = null;
      return false;
    }
    master = ctx.createGain();
    master.gain.value = masterVolume;
    master.connect(ctx.destination);
    for (const ch of ['music', 'sfx'] as const) {
      const g = ctx.createGain();
      g.gain.value = channelVolumes[ch];
      g.connect(master);
      gains[ch] = g;
    }
    return true;
  };

  const startMusic = (
    track: (TrackDef & { url: string }) | null,
    o: { fadeMs?: number; volume?: number; restart?: boolean },
  ): void => {
    const fadeMs = o.fadeMs ?? RUNTIME_CONFIG.musicFadeMs;
    if (track === null) {
      if (bgm) {
        clearRetry(bgm);
        fadeOutBgm(bgm, fadeMs);
      }
      bgm = null;
      return;
    }
    const volume = clamp01((track.volume ?? 1) * (o.volume ?? 1));
    if (bgm && bgm.id === track.id && !bgm.ended && !o.restart) {
      if (Math.abs(bgm.volume - volume) > 1e-4) {
        bgm.volume = volume;
        if (bgm.voice.gain) ramp(bgm.voice.gain, volume, o.fadeMs ?? RUNTIME_CONFIG.musicFadeMs);
        else bgm.voice.el.volume = elementVolume('music', volume);
      }
      // a mesma faixa pedida de novo com ela em falha (queda de rede): tenta já
      if (bgm.failed) retryBgm(bgm, 'pedida de novo');
      return;
    }
    if (bgm) {
      clearRetry(bgm);
      fadeOutBgm(bgm, fadeMs);
    }
    const voice = takeVoice();
    const el = voice.el;
    el.loop = track.loop ?? true;
    el.src = track.url;
    if (voice.gain) {
      voice.gain.gain.value = 0;
      // a faixa nova entra em `fadeMs` (cue com `fadeInMs`/ação `music` com `fadeMs`); sem ele, na hora
      ramp(voice.gain, volume, o.fadeMs ?? 0);
    } else el.volume = elementVolume('music', volume);
    const ch: BgmChannel = {
      id: track.id,
      voice,
      volume,
      ended: false,
      url: track.url,
      failed: false,
      retries: 0,
      lastTry: Date.now(),
      retryTimer: null,
    };
    voice.channel = ch;
    bgm = ch;
    if (!suspended) play(el);
  };

  /** Contêiner do carry no documento da mídia (criado sob demanda; um por documento). */
  const carryHost = (media: HTMLMediaElement): HTMLElement | null => {
    const doc = media.ownerDocument as Document | null | undefined;
    if (!doc || typeof doc.createElement !== 'function') return null;
    let host = doc.querySelector<HTMLElement>(`[${CARRY_ATTR}]`);
    if (!host) {
      host = doc.createElement('div');
      host.setAttribute(CARRY_ATTR, '');
      host.setAttribute('aria-hidden', 'true');
      // fora da vista mas NO documento (vídeo levado ao carry só continua o som)
      host.style.cssText =
        'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
      (doc.body ?? doc.documentElement).appendChild(host);
    }
    return host;
  };

  /** Volume do elemento levado ao carry: base × mestre × canal × rampa de saída. */
  const carriedVolume = (item: CarryItem): number =>
    clamp01((item.volume ?? 1) * masterVolume * channelVolumes[item.channel]) * item.fade;

  /** O volume mudou: reaplica no carry e avisa o jogo (mídia de slide montada). */
  const volumeChanged = (): void => {
    for (const item of carried) {
      if (item.volume === null) continue;
      try {
        item.el.volume = carriedVolume(item);
      } catch {
        // elemento já liberado
      }
    }
    for (const l of [...volumeListeners]) {
      try {
        l();
      } catch (e) {
        log('warn', `aviso de volume falhou: ${String(e)}`);
      }
    }
  };

  /** Solta o elemento: para e tira do contêiner do carry. */
  const releaseCarried = (item: CarryItem): void => {
    stopElement(item.el);
    try {
      if (item.el.parentElement?.hasAttribute(CARRY_ATTR)) item.el.remove();
    } catch {
      // elemento falso (testes)
    }
  };

  /** Recorte do FIM no carry: para (ou volta ao início do recorte com `loop`) em `duração − trimEnd`. */
  const checkCarryTrim = (item: CarryItem): void => {
    const el = item.el;
    if (item.trimEnd <= 0 || el.paused || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const left = el.duration - item.trimEnd - el.currentTime;
    if (left <= 0.01) {
      if (el.loop) {
        try {
          el.currentTime = item.trimStart;
        } catch {
          // sem metadados
        }
      } else stopCarryItem(item, false);
      return;
    }
    // `timeupdate` vem a cada ~250 ms: perto do fim, um temporizador acerta o instante
    if (left < 0.4 && !item.trimTimer) {
      item.trimTimer = setTimeout(
        () => {
          item.trimTimer = null;
          if (carried.includes(item)) checkCarryTrim(item);
        },
        Math.max(0, (left * 1000) / (el.playbackRate || 1)),
      );
    }
  };

  /** Tira um som do cache (a fonte que ainda o toca segura o buffer até acabar). */
  const forgetSound = (url: string, entry: SoundEntry): void => {
    if (buffers.get(url) !== entry) return;
    buffers.delete(url);
    bufferBytes -= entry.bytes;
  };

  /** Passou do teto: saem os usados há mais tempo (os que ainda decodificam ficam). */
  const trimSounds = (): void => {
    for (const [url, entry] of [...buffers]) {
      if (bufferBytes <= sfxCacheMax) break;
      if (entry.bytes > 0) forgetSound(url, entry);
    }
  };

  /** O som da URL (do cache, que passa a ser o usado mais recente; ou baixado e decodificado agora). */
  const soundBuffer = (url: string, ac: AudioContextLike): Promise<AudioBuffer | null> => {
    const hit = buffers.get(url);
    if (hit) {
      buffers.delete(url);
      buffers.set(url, hit);
      return hit.buffer;
    }
    const entry: SoundEntry = { buffer: Promise.resolve(null), bytes: 0 };
    entry.buffer = fetchBytes(url)
      .then((bytes) => ac.decodeAudioData(bytes))
      .then((buffer) => {
        // ainda é ESTA entrada (não saiu por `releaseSounds`/`destroy` enquanto decodificava): conta no teto
        if (buffers.get(url) === entry) {
          entry.bytes = decodedBytes(buffer);
          bufferBytes += entry.bytes;
        }
        return buffer;
      })
      .catch((e: unknown) => {
        log('warn', `som não decodificado (${url}): ${String(e)}`);
        // sem internet (ou arquivo que não veio): o próximo pedido baixa de novo (W7)
        forgetSound(url, entry);
        return null;
      });
    buffers.set(url, entry);
    return entry.buffer;
  };

  const stopCarryItem = (item: CarryItem, fade: boolean): void => {
    const i = carried.indexOf(item);
    if (i >= 0) carried.splice(i, 1);
    item.el.removeEventListener('ended', item.onEnded);
    item.el.removeEventListener('timeupdate', item.onTime);
    if (item.trimTimer) clearTimeout(item.trimTimer);
    item.trimTimer = null;
    if (!fade || item.fadeOutMs <= 0 || item.el.paused) {
      releaseCarried(item);
      return;
    }
    // rampa simples no volume do elemento (a mídia de slide não passa pelo Web Audio)
    const start = item.el.volume;
    const steps = Math.max(1, Math.round(item.fadeOutMs / 50));
    let k = 0;
    const timer = setInterval(() => {
      k++;
      item.fade = Math.max(0, 1 - k / steps);
      item.el.volume = item.volume !== null ? carriedVolume(item) : Math.max(0, start * item.fade);
      if (k >= steps) {
        clearInterval(timer);
        timers.delete(timer);
        releaseCarried(item);
      }
    }, 50);
    timers.add(timer);
  };

  const engine: AudioEngine = {
    async unlock() {
      if (destroyed) return;
      try {
        const session = (globalThis.navigator as (Navigator & { audioSession?: { type: string } }) | undefined)
          ?.audioSession;
        if (session) session.type = 'playback';
      } catch {
        // sem audioSession
      }
      ensureGraph();
      if (ctx && ctx.state !== 'running' && !suspended) {
        try {
          await ctx.resume();
        } catch (e) {
          log('warn', `não foi possível destravar o áudio: ${String(e)}`);
        }
      }
      unlocked = true;
      if (pending) {
        const p = pending;
        pending = null;
        startMusic(p.track, p.opts);
      }
    },
    get unlocked() {
      return unlocked;
    },
    music(track, o = {}) {
      if (destroyed) return;
      if (!unlocked) {
        pending = { track, opts: o };
        return;
      }
      startMusic(track, o);
    },
    get currentTrack() {
      if (!unlocked) return pending?.track?.id ?? null;
      return bgm && !bgm.ended ? bgm.id : null;
    },
    sfx(url, volume = 1) {
      if (destroyed || !unlocked) return;
      const v = clamp01(volume);
      if (ctx && gains.sfx) {
        void soundBuffer(url, ctx).then((buffer) => {
          if (buffer && ctx && gains.sfx && !destroyed && !suspended) {
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            const g = ctx.createGain();
            g.gain.value = v;
            src.connect(g);
            g.connect(gains.sfx);
            sfxSources.add(src);
            src.onended = () => {
              sfxSources.delete(src);
              // W19 (SES-01): a fonte que acabou solta o buffer e o grafo dela (o cache decide se o som fica)
              try {
                src.disconnect();
                g.disconnect();
              } catch {
                // nós falsos (testes)
              }
            };
            src.start();
          }
          // o teto vale DEPOIS de tocar: um som maior que o teto toca e não fica
          trimSounds();
        });
        return;
      }
      const el = createAudio();
      el.src = url;
      el.volume = elementVolume('sfx', v);
      sfxSources.add(el);
      el.addEventListener('ended', () => sfxSources.delete(el));
      play(el);
    },
    stopSfx() {
      for (const s of sfxSources) {
        try {
          if ('stop' in s && typeof s.stop === 'function') (s as AudioBufferSourceNode).stop();
          else stopElement(s as HTMLAudioElement);
        } catch {
          // já parado
        }
      }
      sfxSources.clear();
      engine.stopCarry();
    },
    carry(media, slides, o = {}) {
      if (destroyed) return;
      // W19 (PPTX-02): uma cópia por mídia — a mesma música levada de novo troca a que já tocava (nunca empilha)
      const key = o.key ?? null;
      if (key !== null)
        for (const old of carried.filter((c) => c.key === key && c.el !== media)) stopCarryItem(old, false);
      // MOVER (não desanexar): mídia fora do documento é pausada pelo navegador
      const host = carryHost(media);
      if (host) host.appendChild(media);
      else log('warn', 'carry sem documento: a mídia pode parar ao trocar de slide');
      const item: CarryItem = {
        el: media,
        left: Math.max(0, Math.floor(slides)),
        fadeOutMs: Math.max(0, o.fadeOutMs ?? 0),
        onEnded: () => {
          if (!media.loop) stopCarryItem(item, false);
        },
        onTime: () => checkCarryTrim(item),
        wasPlaying: !media.paused,
        trimStart: Math.max(0, (o.trimStartMs ?? 0) / 1000),
        trimEnd: Math.max(0, (o.trimEndMs ?? 0) / 1000),
        trimTimer: null,
        volume: o.volume !== undefined && Number.isFinite(o.volume) ? clamp01(o.volume) : null,
        channel: o.channel ?? 'sfx',
        fade: 1,
        key,
      };
      media.addEventListener('ended', item.onEnded);
      if (item.trimEnd > 0) media.addEventListener('timeupdate', item.onTime);
      carried.push(item);
      if (suspended) media.pause();
      else checkCarryTrim(item);
    },
    slideEntered() {
      for (const item of [...carried]) {
        if (item.left <= 0) stopCarryItem(item, true);
        else item.left--;
      }
      // música em falha (queda de rede): a entrada de slide tenta de novo (no máximo a cada BGM_RETRY_SLIDE_MS)
      if (bgm?.failed && Date.now() - bgm.lastTry >= BGM_RETRY_SLIDE_MS) retryBgm(bgm, 'entrada de slide');
    },
    stopCarry(key) {
      for (const item of [...carried]) if (key === undefined || item.key === key) stopCarryItem(item, false);
    },
    releaseSounds() {
      buffers.clear();
      bufferBytes = 0;
    },
    get soundCacheBytes() {
      return bufferBytes;
    },
    suspend() {
      if (suspended || destroyed) return;
      suspended = true;
      if (bgm && !bgm.voice.el.paused) bgm.voice.el.pause();
      for (const item of carried) {
        item.wasPlaying = !item.el.paused;
        item.el.pause();
      }
      void ctx?.suspend().catch(() => undefined);
    },
    resume() {
      if (!suspended || destroyed) return;
      suspended = false;
      if (ctx && unlocked) void ctx.resume().catch(() => undefined);
      if (bgm?.failed && unlocked) retryBgm(bgm, 'volta da pausa');
      else if (bgm && !bgm.ended && unlocked) play(bgm.voice.el);
      for (const item of carried) if (item.wasPlaying) play(item.el);
    },
    setMasterVolume(v) {
      masterVolume = clamp01(v);
      if (master) master.gain.value = masterVolume;
      else if (bgm) bgm.voice.el.volume = elementVolume('music', bgm.volume);
      volumeChanged();
    },
    setChannelVolume(channel, v) {
      channelVolumes[channel] = clamp01(v);
      const g = gains[channel];
      if (g) g.gain.value = channelVolumes[channel];
      else if (channel === 'music' && bgm) bgm.voice.el.volume = elementVolume('music', bgm.volume);
      volumeChanged();
    },
    onVolumeChange(listener) {
      volumeListeners.add(listener);
      return () => {
        volumeListeners.delete(listener);
      };
    },
    channelVolume(channel) {
      return masterVolume * channelVolumes[channel];
    },
    get carrying() {
      return carried.length;
    },
    destroy() {
      if (destroyed) return;
      engine.stopSfx();
      network?.removeEventListener('online', onOnline);
      for (const v of voices) releaseVoice(v);
      voices.length = 0;
      bgm = null;
      for (const t of timers) clearTimeout(t as ReturnType<typeof setTimeout>);
      timers.clear();
      buffers.clear();
      bufferBytes = 0;
      volumeListeners.clear();
      destroyed = true;
      void ctx?.close().catch(() => undefined);
      ctx = null;
    },
  };
  return engine;
}
