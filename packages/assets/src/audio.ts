/**
 * Áudio do BUILD (W8, DECISOES #20): música e efeitos → AAC-LC em `.m4a` com o ffmpeg do pacote
 * `ffmpeg-static` (GPL-3.0, só ferramenta de build: roda como PROGRAMA SEPARADO, nunca vai para o site).
 *
 * - Formato escolhido por medição (CONTRACT, "W8"): AAC-LC no MP4 (`-f ipod`, marca `M4A `, `faststart`)
 *   toca no Chrome do Android e no Safari do iPhone via `<audio>` + GainNode; a edit list do MP4 tira o
 *   atraso do codificador (1.024 amostras), então duração e posição ficam iguais às do original no
 *   navegador (Edge: ≤ 1 ms na duração; `currentTime = trimStart` a ≤ 3 ms em 13 de 16 buscas, máx.
 *   39 ms). Opus NÃO (pouco confiável no iOS); MP3 VBR não (a busca pelo índice Xing errou até 278 ms).
 * - Mesma taxa de amostragem da origem (teto `audioMaxSampleRate`), mono só se a origem for mono, sem
 *   metadados (`-map_metadata -1`: título/comentário/capa da origem não vão para o site) e saída
 *   determinística (`bitexact`: o mesmo arquivo em toda execução).
 * - O ffmpeg é procurado SÓ quando há áudio a converter (preguiçoso) e uma vez por processo: opção
 *   `ffmpeg` do build → variável `VNBOBO_FFMPEG` (caminho, ou `off`) → pacote `ffmpeg-static`
 *   (que também respeita `FFMPEG_BIN`). Sem binário (instalação sem devDependencies, pacote portátil
 *   do editor) a mídia é copiada como está e o relatório diz — o build NUNCA quebra por causa disso.
 * - Cache por SHA-256 da origem + parâmetros + versão do ffmpeg + `AUDIO_PIPELINE_VERSION` (mesmo
 *   esquema das imagens, `cache.ts`); pedidos simultâneos da mesma conversão são compartilhados.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync, type Stats } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { parseBuffer } from 'music-metadata';
import { cacheGet, cachePut, sha256Hex, type CacheMeta } from './cache.ts';
import type { AssetPipelineSettings } from './config.ts';
import { sniff } from './sniff.ts';

/** Suba quando a SAÍDA de uma conversão de áudio mudar (entra na chave do cache de áudio). */
export const AUDIO_PIPELINE_VERSION = 1;
/** Codificador registrado no cache/relatório. */
export const AUDIO_ENCODER = 'aac-lc';
/** Variável de ambiente: caminho de um ffmpeg, ou `off`/`0`/`none`/`false` para não converter. */
export const FFMPEG_ENV = 'VNBOBO_FFMPEG';
/** O nome de antes do rename (W19): lido quando `VNBOBO_FFMPEG` não existe. */
export const LEGACY_FFMPEG_ENV = 'NOVELO_FFMPEG';

/**
 * De onde vem o ffmpeg: `undefined` = automático (`VNBOBO_FFMPEG` → `ffmpeg-static`); `null`/`false` =
 * não converter (copia como está); texto = caminho do executável.
 */
export type FfmpegOption = string | null | false | undefined;

export interface FfmpegInfo {
  path: string;
  /** Versão (`ffmpeg -version`, 1ª linha), entra na chave do cache. */
  version: string;
  source: 'option' | 'env' | 'ffmpeg-static';
}

export type FfmpegLookup = { ok: true; ffmpeg: FfmpegInfo } | { ok: false; reason: string };

/** Formatos que já tocam em todo navegador-alvo: só são trocados quando o AAC compensa. */
const WEB_SAFE_AUDIO = new Set(['audio/mpeg', 'audio/mp4', 'audio/wav']);

export class AudioConversionError extends Error {
  override name = 'AudioConversionError';
}

/** Saída de um programa (código, fim do stderr). */
interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/**
 * Ambiente do processo filho (o ffmpeg, e o `-version` de quem se diz ffmpeg): EXPLÍCITO e MÍNIMO — nada do ambiente
 * do editor/CLI passa ao filho (um token de publicação numa variável, `NODE_OPTIONS`…; o `@vnbobo/deploy` já apaga as
 * suas variáveis cedo — esta é a 2ª camada). F7, pedido B1 5 ao dono do `@vnbobo/assets`, aplicado no fechamento da F7
 * (W15). No Windows: `SystemRoot`/`windir` (o carregador das DLLs do sistema), `PATH` só com as pastas do sistema e as
 * pastas temporárias; fora dele: um `PATH` padrão e `TMPDIR`. O ffmpeg é chamado pelo CAMINHO e não precisa de outra
 * variável para converter.
 */
export function ffmpegEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (platform === 'win32') {
    const root = env['SystemRoot'] ?? env['SYSTEMROOT'] ?? env['windir'] ?? 'C:\\Windows';
    out['SystemRoot'] = root;
    out['windir'] = root;
    out['PATH'] = `${root}\\System32;${root}`;
    for (const k of ['TEMP', 'TMP']) {
      const v = env[k];
      if (v) out[k] = v;
    }
  } else {
    out['PATH'] = '/usr/local/bin:/usr/bin:/bin';
    const t = env['TMPDIR'];
    if (t) out['TMPDIR'] = t;
  }
  return out;
}

function runProgram(path: string, args: readonly string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(path, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: ffmpegEnv() });
    } catch (err) {
      reject(err);
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => {
      stdout = (stdout + d).slice(-4000);
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (d: string) => {
      stderr = (stderr + d).slice(-4000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

/** `stat` que nunca lança (caminho inexistente, sem permissão ou inválido = `null`). */
function statOrNull(path: string): Stats | null {
  try {
    return statSync(path, { throwIfNoEntry: false }) ?? null;
  } catch {
    return null;
  }
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Motivo (para a nota do build, que o Publicar do editor também mostra) quando o `ffmpeg-static` não está. */
export const FFMPEG_STATIC_MISSING =
  'sem o conversor de áudio (pacote ffmpeg-static) nesta instalação — normal no pacote portátil';

/**
 * O caminho que o pacote `ffmpeg-static` exporta, resolvido a partir de `from` (padrão: este módulo; os testes
 * passam um lugar sem `node_modules`). Nome dinâmico: empacotadores não o embutem (o pacote portátil do editor
 * empacota este código em `app/server.mjs` e NÃO leva o ffmpeg — DEPENDENCIAS, "ffmpeg-static").
 */
export function ffmpegStaticPath(from: string = import.meta.url): { path: string | null; reason?: string } {
  const name = ['ffmpeg', 'static'].join('-');
  try {
    const exported = createRequire(from)(name) as unknown;
    if (typeof exported === 'string' && exported) return { path: exported };
    return { path: null, reason: 'o pacote ffmpeg-static não tem binário para este sistema' };
  } catch {
    return { path: null, reason: FFMPEG_STATIC_MISSING };
  }
}

const lookups = new Map<string, Promise<FfmpegLookup>>();

/**
 * Procura (uma vez por processo e por opção) o ffmpeg e confere que ele roda (`-version`). Nunca lança:
 * sem ffmpeg devolve `{ ok: false, reason }` (o build copia o áudio como está).
 */
export function findFfmpeg(option: FfmpegOption = undefined): Promise<FfmpegLookup> {
  // W19: a antiga (NOVELO_FFMPEG) só quando a nova não existe — e o motivo cita a que foi lida
  const envName =
    process.env[FFMPEG_ENV] === undefined && process.env[LEGACY_FFMPEG_ENV] !== undefined
      ? LEGACY_FFMPEG_ENV
      : FFMPEG_ENV;
  const env = process.env[envName]?.trim() ?? '';
  const key = `${option === undefined ? 'auto' : String(option)}|${envName}=${env}`;
  let found = lookups.get(key);
  if (!found) {
    found = locate(option, env, envName);
    lookups.set(key, found);
  }
  return found;
}

async function locate(option: FfmpegOption, env: string, envName: string = FFMPEG_ENV): Promise<FfmpegLookup> {
  let path: string;
  let source: FfmpegInfo['source'];
  if (option === null || option === false) return { ok: false, reason: 'conversão de áudio desligada no build' };
  if (typeof option === 'string') {
    path = option;
    source = 'option';
  } else if (env && /^(off|0|none|false|não|nao)$/i.test(env)) {
    return { ok: false, reason: `conversão de áudio desligada (${envName}=${env})` };
  } else if (env) {
    path = env;
    source = 'env';
  } else {
    const s = ffmpegStaticPath();
    if (!s.path) return { ok: false, reason: s.reason ?? 'ffmpeg-static sem binário' };
    path = s.path;
    source = 'ffmpeg-static';
  }
  // sem o caminho absoluto no motivo: as notas vão para o terminal, relatórios e o Publicar do editor (privacidade)
  const st = statOrNull(path);
  if (!st) return { ok: false, reason: `binário do ffmpeg não encontrado (${source})` };
  // uma PASTA passaria no existsSync e o spawn falharia com `spawn <caminho> ENOENT` (W8, verificação do áudio)
  if (!st.isFile()) return { ok: false, reason: `o caminho do ffmpeg (${source}) é uma pasta, não o programa` };
  try {
    // `-version` escreve no stdout
    const r = await runProgram(path, ['-hide_banner', '-version'], 15_000);
    const m = /ffmpeg version (\S+)/.exec(r.stdout + r.stderr);
    if (r.code === 0 && m) return { ok: true, ffmpeg: { path, version: m[1] as string, source } };
    return { ok: false, reason: `o ffmpeg (${source}) não respondeu à versão (código ${r.code})` };
  } catch (err) {
    // a mensagem do spawn pode trazer o caminho (`spawn <caminho> …`): troca por 'ffmpeg'
    return { ok: false, reason: `o ffmpeg (${source}) não executou: ${errText(err).split(path).join('ffmpeg')}` };
  }
}

/** Esquece as procuras feitas (testes trocam a variável de ambiente). */
export function resetFfmpegLookup(): void {
  lookups.clear();
}

/** Codificações simultâneas efetivas (`audioConcurrency` 0 = núcleos − 1, de 1 a 8). */
export function audioConcurrency(settings: Pick<AssetPipelineSettings, 'audioConcurrency'>): number {
  if (settings.audioConcurrency > 0) return Math.floor(settings.audioConcurrency);
  return Math.max(1, Math.min(8, availableParallelism() - 1));
}

/** O que importa da origem para escolher os parâmetros. */
export interface AudioSourceInfo {
  channels?: number;
  sampleRate?: number;
  durationMs?: number;
}

/** Canais, taxa e duração da origem (`music-metadata`; o que não der para ler fica ausente). */
export async function probeAudioSource(bytes: Uint8Array, mime: string): Promise<AudioSourceInfo> {
  try {
    const { format } = await parseBuffer(
      bytes,
      { mimeType: mime, size: bytes.length },
      { duration: true, skipCovers: true },
    );
    const out: AudioSourceInfo = {};
    if (format.numberOfChannels) out.channels = format.numberOfChannels;
    if (format.sampleRate) out.sampleRate = format.sampleRate;
    if (format.duration !== undefined && Number.isFinite(format.duration)) out.durationMs = format.duration * 1000;
    return out;
  } catch {
    return {};
  }
}

/** Parâmetros da conversão (puros; entram na chave do cache). */
export interface AudioEncodeParams {
  kbps: number;
  channels: 1 | 2 | null;
  sampleRate: number | null;
}

export function audioEncodeParams(
  src: AudioSourceInfo,
  settings: Pick<AssetPipelineSettings, 'audioBitrateKbps' | 'audioMaxSampleRate'>,
): AudioEncodeParams {
  const mono = src.channels === 1;
  return {
    kbps: mono ? Math.round(settings.audioBitrateKbps / 2) : settings.audioBitrateKbps,
    // mono → mono; estéreo → estéreo; mais canais → estéreo; desconhecido → o ffmpeg mantém o da origem
    channels: src.channels === undefined ? null : mono ? 1 : 2,
    sampleRate:
      src.sampleRate !== undefined && src.sampleRate > settings.audioMaxSampleRate ? settings.audioMaxSampleRate : null,
  };
}

/** Argumentos do ffmpeg: 1ª faixa de áudio → AAC-LC num `.m4a` sem metadados, determinístico. */
export function ffmpegArgs(input: string, output: string, p: AudioEncodeParams): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-v',
    'error',
    '-y',
    '-i',
    input,
    '-map',
    '0:a:0',
    '-vn',
    '-sn',
    '-dn',
    '-c:a',
    'aac',
    '-b:a',
    `${p.kbps}k`,
    ...(p.channels ? ['-ac', String(p.channels)] : []),
    ...(p.sampleRate ? ['-ar', String(p.sampleRate)] : []),
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-fflags',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    '-movflags',
    '+faststart',
    '-f',
    'ipod',
    output,
  ];
}

function u32(b: Uint8Array, o: number): number {
  return (
    (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0
  );
}

function u64(b: Uint8Array, o: number): number {
  return u32(b, o) * 2 ** 32 + u32(b, o + 4);
}

/**
 * Duração APRESENTADA de um MP4/M4A (ms): a 1ª entrada não vazia da edit list (`elst`, na escala do
 * `mvhd`) — é o que o navegador mostra em `duration`, sem o atraso do codificador —, senão a do `mdhd`
 * da 1ª trilha, senão a do `mvhd`. `null` se não for um MP4 legível.
 */
export function mp4PresentationMs(b: Uint8Array): number | null {
  let movieScale = 0;
  let movieDur = 0;
  let edit: number | null = null;
  let media: number | null = null;
  const fullBox = (o: number): { version: number; body: number } => ({ version: b[o] as number, body: o + 4 });
  // mvhd/mdhd: versão+flags, criação, modificação, escala, duração (32 ou 64 bits)
  const headerLen = (o: number): number => (b[o] === 1 ? 32 : 20);
  const walk = (start: number, end: number, depth: number): void => {
    let o = start;
    while (o + 8 <= end) {
      let size = u32(b, o);
      const type = String.fromCharCode(b[o + 4] as number, b[o + 5] as number, b[o + 6] as number, b[o + 7] as number);
      let header = 8;
      if (size === 1 && o + 16 <= end) {
        size = u64(b, o + 8);
        header = 16;
      } else if (size === 0) size = end - o;
      if (size < header || o + size > end) return;
      const d = o + header;
      if (depth < 5 && (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'edts'))
        walk(d, o + size, depth + 1);
      else if (type === 'mvhd' && d + headerLen(d) <= o + size) {
        const { version, body } = fullBox(d);
        movieScale = version === 1 ? u32(b, body + 16) : u32(b, body + 8);
        movieDur = version === 1 ? u64(b, body + 20) : u32(b, body + 12);
      } else if (type === 'mdhd' && media === null && d + headerLen(d) <= o + size) {
        const { version, body } = fullBox(d);
        const scale = version === 1 ? u32(b, body + 16) : u32(b, body + 8);
        const dur = version === 1 ? u64(b, body + 20) : u32(b, body + 12);
        if (scale > 0) media = (dur / scale) * 1000;
      } else if (type === 'elst' && edit === null && d + 8 <= o + size) {
        const { version, body } = fullBox(d);
        const n = u32(b, body);
        let p = body + 4;
        const entry = version === 1 ? 20 : 12;
        for (let i = 0; i < n && p + entry <= o + size; i++, p += entry) {
          const segment = version === 1 ? u64(b, p) : u32(b, p);
          const mediaTime = version === 1 ? u32(b, p + 8) : u32(b, p + 4);
          // media_time −1 (0xFFFFFFFF) = trecho vazio; o 1º trecho de verdade é a duração
          const empty =
            version === 1 ? mediaTime === 0xffffffff && u32(b, p + 12) === 0xffffffff : mediaTime === 0xffffffff;
          if (!empty) {
            edit = segment;
            break;
          }
        }
      }
      o += size;
    }
  };
  walk(0, b.length, 0);
  if (edit !== null && movieScale > 0) return (edit / movieScale) * 1000;
  if (media !== null) return media;
  if (movieScale > 0 && movieDur > 0) return (movieDur / movieScale) * 1000;
  return null;
}

/**
 * Publicar a conversão ou o original? Formato que já toca em todo lugar (MP3, M4A, WAV) só é trocado se
 * o AAC economizar `minSavings` (música já pequena não perde qualidade à toa); o resto converte sempre.
 */
export function chooseAudioOutput(
  sourceMime: string,
  sourceBytes: number,
  encodedBytes: number,
  minSavings: number,
): 'encoded' | 'original' {
  if (!WEB_SAFE_AUDIO.has(sourceMime)) return 'encoded';
  return encodedBytes <= sourceBytes * (1 - minSavings) ? 'encoded' : 'original';
}

export interface AudioContextOptions {
  cacheDir: string;
  settings: AssetPipelineSettings;
  ffmpeg: FfmpegInfo;
}

export interface AudioResult {
  /** Arquivo pronto NO CACHE. */
  path: string;
  meta: CacheMeta;
  cached: boolean;
  source: AudioSourceInfo;
}

const inflight = new Map<string, Promise<AudioResult>>();

/**
 * Converte (ou pega do cache) um áudio para AAC-LC `.m4a`. Lança `AudioConversionError` quando o ffmpeg
 * falha, demora mais que `audioTimeoutMs`, ou a saída não passa na conferência (formato, duração).
 */
export async function ensureAudio(bytes: Uint8Array, mime: string, ctx: AudioContextOptions): Promise<AudioResult> {
  const source = await probeAudioSource(bytes, mime);
  const params = audioEncodeParams(source, ctx.settings);
  const key = sha256Hex(
    bytes,
    '\n',
    JSON.stringify({ v: AUDIO_PIPELINE_VERSION, enc: AUDIO_ENCODER, ffmpeg: ctx.ffmpeg.version, ...params }),
  );
  const hit = await cacheGet(ctx.cacheDir, key);
  if (hit) return { ...hit, cached: true, source };
  let job = inflight.get(key);
  if (!job) {
    job = encode(bytes, mime, key, params, source, ctx).finally(() => inflight.delete(key));
    inflight.set(key, job);
  }
  return job;
}

async function encode(
  bytes: Uint8Array,
  mime: string,
  key: string,
  params: AudioEncodeParams,
  source: AudioSourceInfo,
  ctx: AudioContextOptions,
): Promise<AudioResult> {
  const tmpDir = join(ctx.cacheDir, 'tmp');
  await mkdir(tmpDir, { recursive: true });
  const stem = join(tmpDir, `${key.slice(0, 16)}.${process.pid}.${randomBytes(4).toString('hex')}`);
  const input = `${stem}.in.${sniff(bytes)?.ext ?? 'bin'}`;
  const output = `${stem}.out.m4a`;
  // as mensagens vão para a nota do build (terminal, Publicar do editor): sem caminho local (privacidade)
  const scrub = (text: string): string =>
    text
      .split(input)
      .join('<entrada>')
      .split(output)
      .join('<saída>')
      .split(ctx.cacheDir)
      .join('<cache>')
      .split(ctx.ffmpeg.path)
      .join('ffmpeg');
  try {
    await writeFile(input, bytes);
    const r = await runProgram(ctx.ffmpeg.path, ffmpegArgs(input, output, params), ctx.settings.audioTimeoutMs);
    if (r.timedOut)
      throw new AudioConversionError(`ffmpeg passou de ${Math.round(ctx.settings.audioTimeoutMs / 1000)} s`);
    if (r.code !== 0) {
      const last = r.stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '';
      throw new AudioConversionError(
        `ffmpeg terminou com código ${r.code}${last ? `: ${scrub(last).slice(0, 200)}` : ''}`,
      );
    }
    const data = new Uint8Array(await readFile(output));
    if (sniff(data)?.mime !== 'audio/mp4') throw new AudioConversionError('a saída do ffmpeg não é um M4A');
    const durationMs = mp4PresentationMs(data);
    if (durationMs === null || durationMs <= 0) throw new AudioConversionError('a saída do ffmpeg não tem duração');
    if (source.durationMs !== undefined) {
      const drift = Math.abs(durationMs - source.durationMs);
      const limit = Math.max(ctx.settings.audioDurationGuardMs, source.durationMs * 0.02);
      if (drift > limit)
        throw new AudioConversionError(
          `duração da saída ${Math.round(durationMs)} ms × origem ${Math.round(source.durationMs)} ms`,
        );
    }
    const meta: CacheMeta = {
      mime: 'audio/mp4',
      ext: 'm4a',
      w: 0,
      h: 0,
      bytes: data.length,
      sha256: sha256Hex(data),
      encoder: AUDIO_ENCODER,
      durationMs: Math.round(durationMs),
      ...(params.channels ? { channels: params.channels } : source.channels ? { channels: source.channels } : {}),
      ...(params.sampleRate
        ? { sampleRate: params.sampleRate }
        : source.sampleRate
          ? { sampleRate: source.sampleRate }
          : {}),
    };
    const put = await cachePut(ctx.cacheDir, key, data, meta);
    return { ...put, cached: false, source };
  } catch (err) {
    if (err instanceof AudioConversionError) throw err;
    throw new AudioConversionError(scrub(errText(err)));
  } finally {
    await rm(input, { force: true }).catch(() => undefined);
    await rm(output, { force: true }).catch(() => undefined);
  }
}
