/**
 * Build dos assets de um projeto (Node): variantes de imagem (com cache), mídia, fontes livres.
 * Escreve em `gameDir` e devolve as partes do `BuildManifest` (caminhos relativos a `game/`):
 *   game/media/<variante>.<8 hex do conteúdo>.<webp|jpg>   imagens (nome muda se o conteúdo mudar;
 *                                                          conteúdo idêntico publicado uma vez só)
 *   game/media/<AssetId>.<8 hex do conteúdo>.m4a           áudio convertido para AAC (W8, `audio.ts`)
 *   game/media/<AssetId>.<ext>                             áudio/vídeo como estão (o ID já é o hash)
 *   game/fonts/fonts.css + *.woff2 + LICENSE-*.txt         só fontes livres
 * Nada é descartado em silêncio: o que não é publicado vai para `report.skipped` + log. TODA imagem
 * do projeto é publicada (também as usadas só pelas tabelas/módulos — nota com quantas), menos as
 * alternativas `ImageRef.svg` (nota) e os formatos não publicáveis (`skipped`).
 * `game/media/` e `game/fonts/` são DESTE pacote: no fim de cada build, todo arquivo de lá que não
 * está no resultado (variantes velhas, imagens que o autor tirou do projeto) é APAGADO
 * (`report.pruned`) — publicar de novo na mesma pasta não deixa peso morto nem conteúdo removido.
 */
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  collectAssetIds,
  collectImageRefs,
  forEachAction,
  playerSettingsAssetIds,
  type AssetEntry,
  type AssetId,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import {
  AUDIO_ENCODER,
  audioConcurrency,
  chooseAudioOutput,
  ensureAudio,
  findFfmpeg,
  type FfmpegLookup,
  type FfmpegOption,
} from './audio.ts';
import { sha256Hex } from './cache.ts';
import { pipelineSettings, type AssetPipelineSettings } from './config.ts';
import { buildFonts, FONTS_DIR, type FontWarning } from './fonts.ts';
import { naturalRequest, planImages, type ImagePlan, type ImageVariantRequest } from './plan.ts';
import { sniff } from './sniff.ts';
import {
  ensureVariant,
  projectFileIdentity,
  projectFileReader,
  type AssetReader,
  type VariantContext,
  type VariantResult,
} from './variant.ts';

export const MEDIA_DIR = 'media';

export interface AssetBuildOptions {
  /** Pasta do projeto (lê `assets/<id>.<ext>`). */
  projectDir: string;
  /** Pasta `game/` do site de saída. */
  gameDir: string;
  /** Cache de conversões (ex. `local/.cache/assets`). */
  cacheDir: string;
  concurrency?: number;
  log?: (message: string) => void;
  /** Leitura dos bytes originais (padrão: `projectDir/entry.file`). Ferramentas leem de outro lugar. */
  readAsset?: AssetReader;
  /** Sobrescreve constantes do pipeline (`ASSET_PIPELINE_DEFAULTS`). */
  settings?: Partial<AssetPipelineSettings>;
  /**
   * ffmpeg para o áudio (W8): ausente = automático (`VNBOBO_FFMPEG`, senão o pacote `ffmpeg-static`);
   * `null`/`false` = não converter (copia como está); texto = caminho do executável.
   */
  ffmpeg?: FfmpegOption;
}

/** Áudio do build (W8): o que foi convertido para AAC, mantido ou copiado sem conversão. */
export interface AudioBuildStats {
  /** Versão do ffmpeg usado, ou `null` (sem ffmpeg: `missing` diz por quê). */
  ffmpeg: string | null;
  missing?: string;
  /** Codificação alvo (ex. `aac-lc 96 kbps (.m4a)`). */
  target: string;
  /** Arquivos de áudio referenciados. */
  files: number;
  /** Publicados em AAC `.m4a`. */
  transcoded: number;
  /** Convertidos, mas publicados como estão: o AAC não economizaria `audioMinSavings`. */
  kept: number;
  /** Publicados como estão SEM conversão (sem ffmpeg, ou a conversão falhou). */
  copied: number;
  /** Conversões que falharam (contadas também em `copied`). */
  failed: number;
  /** Conversões vindas do cache × feitas agora. */
  fromCache: number;
  encoded: number;
  /** Bytes dos originais × bytes publicados (só áudio). */
  sourceBytes: number;
  publishedBytes: number;
  /**
   * O que o AUTOR deve saber (áudio sem conversão — sem ffmpeg, ex. pacote portátil — e conversões que
   * falharam): as MESMAS frases de `report.notes`, separadas para o build levá-las às notas que o Publicar do
   * editor mostra. Vazio quando tudo foi convertido ou mantido de propósito.
   */
  notices: string[];
}

export interface SkippedAsset {
  asset: AssetId;
  /** Chave da variante, quando o problema foi numa variante de imagem. */
  key?: string;
  reason: string;
}

/** Relatório do build de assets (peso, cache, o que ficou de fora). */
export interface AssetBuildReport {
  /** Variantes de imagem publicadas. */
  variants: number;
  /** Quantas vieram do cache (nada decodificado). */
  fromCache: number;
  /** Quantas foram convertidas agora. */
  converted: number;
  /** Variantes por codificador (`webp`, `webp-lossless`, `jpeg-original`, `webp-animated`…). */
  byEncoder: Record<string, number>;
  /**
   * Variantes cujo arquivo pronto é IDÊNTICO (mesmo SHA-256) ao de outra já publicada: apontam
   * para o mesmo arquivo (ex. a mesma arte importada como PNG e como BMP).
   */
  sharedFiles: number;
  /** Bytes das imagens publicadas (cada arquivo uma vez). */
  imageBytes: number;
  mediaBytes: number;
  fontBytes: number;
  skipped: SkippedAsset[];
  /**
   * Arquivos de um build anterior apagados de `game/media/` e `game/fonts/` por não estarem neste
   * resultado (relativos a `game/`, ordenados).
   */
  pruned: string[];
  /** Observações (ex. WAV publicado sem conversão). */
  notes: string[];
  /** Áudio (W8): conversão para AAC (aditivo). */
  audio: AudioBuildStats;
  /** F8: imagens do tema do player publicadas pela chave simples (`withThemeImages`), ordenadas. */
  themeImages: AssetId[];
  /** F8: famílias do `@vnbobo/fonts` publicadas por serem citadas direto no tema ou no texto, ordenadas. */
  fontFamilies: string[];
  /** F8: famílias citadas sem arquivo publicável (código `text.fontUnknown` de `WARNING_CODES`). */
  fontWarnings: FontWarning[];
  ms: number;
}

export interface AssetBuildResult extends Pick<BuildManifest, 'images' | 'media' | 'fontsCss' | 'totalBytes'> {
  report: AssetBuildReport;
}

function contextOf(opts: AssetBuildOptions): VariantContext {
  return {
    cacheDir: opts.cacheDir,
    settings: pipelineSettings(opts.settings),
    read: opts.readAsset ?? projectFileReader(opts.projectDir),
    // W16: com o leitor padrão, o pedido quente não relê o original (`projectFileIdentity`)
    ...(opts.readAsset ? {} : { identity: projectFileIdentity(opts.projectDir) }),
  };
}

async function copyIfChanged(from: string, to: string, size: number): Promise<void> {
  try {
    if ((await stat(to)).size === size) return;
  } catch {
    /* não existe */
  }
  await copyFile(from, to);
}

/** Copia a variante pronta (do cache) para `game/media/` e devolve o `BuiltFile`. */
async function publishVariant(key: string, r: VariantResult, gameDir: string): Promise<BuiltFile> {
  const file = `${MEDIA_DIR}/${key}.${r.meta.sha256.slice(0, 8)}.${r.meta.ext}`;
  await copyIfChanged(r.path, join(gameDir, file), r.meta.bytes);
  return { file, mime: r.meta.mime, bytes: r.meta.bytes, w: r.meta.w, h: r.meta.h };
}

/** Gera uma variante (com cache) e a publica em `gameDir/media/`. */
export async function buildImageVariant(
  req: ImageVariantRequest,
  entry: AssetEntry,
  opts: AssetBuildOptions,
): Promise<BuiltFile> {
  await mkdir(join(opts.gameDir, MEDIA_DIR), { recursive: true });
  const r = await ensureVariant(req, entry, contextOf(opts));
  return publishVariant(req.key, r, opts.gameDir);
}

/** Executa `fn` em até `limit` itens ao mesmo tempo, preservando a ordem do resultado. */
async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/** Áudio e vídeo usados (slides, sons, transições, faixas de música). */
function referencedMedia(project: Project, sections: readonly SectionFile[]): Set<AssetId> {
  const ids = new Set<AssetId>();
  const add = (id: AssetId): void => {
    const k = project.assets[id]?.kind;
    if (k === 'audio' || k === 'video') ids.add(id);
  };
  for (const sec of sections) for (const slide of sec.slides) for (const id of collectAssetIds(slide)) add(id);
  for (const t of project.tracks) add(t.asset);
  return ids;
}

function emptyAudioStats(st: AssetPipelineSettings): AudioBuildStats {
  return {
    ffmpeg: null,
    target: `${AUDIO_ENCODER} ${st.audioBitrateKbps} kbps (.m4a)`,
    files: 0,
    transcoded: 0,
    kept: 0,
    copied: 0,
    failed: 0,
    fromCache: 0,
    encoded: 0,
    sourceBytes: 0,
    publishedBytes: 0,
    notices: [],
  };
}

interface MediaBuild {
  media: Record<AssetId, BuiltFile>;
  audio: AudioBuildStats;
  bytes: number;
  skipped: SkippedAsset[];
  notes: string[];
}

/** Grava `data` em `dest` se ainda não houver um arquivo do mesmo tamanho lá (nomes por conteúdo/ID). */
async function writeIfChanged(dest: string, data: Uint8Array): Promise<void> {
  try {
    if ((await stat(dest)).size === data.length) return;
  } catch {
    /* não existe */
  }
  await writeFile(dest, data);
}

const mb = (v: number): string => (v / 1e6).toFixed(1).replace('.', ',');

/**
 * Áudio e vídeo usados → `game/media/`. Áudio vira AAC-LC `.m4a` (`audio.ts`) quando há ffmpeg e compensa
 * (`media/<AssetId>.<8 hex do conteúdo>.m4a` — o nome muda se a conversão mudar: `game/media` tem cache
 * `immutable`); senão vai como está (`media/<AssetId>.<ext>`, como antes). Vídeo: sempre como está.
 * Em paralelo (`audioConcurrency`); cada item grava o próprio arquivo; o resultado segue a ordem dos IDs.
 * Falha de conversão nunca derruba o build: o original é publicado e a nota diz por quê.
 */
async function buildMedia(
  project: Project,
  ids: readonly AssetId[],
  ctx: VariantContext,
  opts: AssetBuildOptions,
  log: (message: string) => void,
): Promise<MediaBuild> {
  const st = ctx.settings;
  const audio = emptyAudioStats(st);
  const out: MediaBuild = { media: {}, audio, bytes: 0, skipped: [], notes: [] };
  const hasAudio = ids.some((id) => project.assets[id]?.kind === 'audio');
  // preguiçoso: só procura o ffmpeg se houver áudio (e uma vez por processo — `findFfmpeg`)
  const lookup: FfmpegLookup | null = hasAudio ? await findFfmpeg(opts.ffmpeg) : null;
  if (lookup?.ok) audio.ffmpeg = lookup.ffmpeg.version;
  else if (lookup) audio.missing = lookup.reason;
  const failures: string[] = [];
  const unconverted = { wav: 0, other: 0 };
  let done = 0;
  const results = await mapPool(ids, audioConcurrency(st), async (id) => {
    const entry = project.assets[id] as AssetEntry;
    let data: Uint8Array;
    try {
      data = await ctx.read(id, entry);
    } catch (err) {
      const reason = `cópia falhou: ${err instanceof Error ? err.message : String(err)}`;
      log(`assets: mídia ${id} não publicada (${reason})`);
      return { id, skipped: { asset: id, reason } as SkippedAsset };
    }
    const s = sniff(data);
    const ext = s?.ext ?? (entry.file.split('.').pop() || 'bin');
    const mime = s?.mime ?? entry.mime;
    const isAudio = entry.kind === 'audio';
    const copyAsIs = async (): Promise<{ id: AssetId; file: BuiltFile }> => {
      const file = `${MEDIA_DIR}/${id}.${ext}`;
      await writeIfChanged(join(opts.gameDir, file), data);
      return {
        id,
        file: {
          file,
          mime,
          bytes: data.length,
          ...(entry.w !== undefined ? { w: entry.w } : {}),
          ...(entry.h !== undefined ? { h: entry.h } : {}),
        },
      };
    };
    if (!isAudio) return copyAsIs();
    audio.files++;
    audio.sourceBytes += data.length;
    const publishedAs = (r: { id: AssetId; file: BuiltFile }): { id: AssetId; file: BuiltFile } => {
      audio.publishedBytes += r.file.bytes;
      done++;
      if (done % 20 === 0) log(`assets: ${done} áudio(s) prontos`);
      return r;
    };
    if (!lookup?.ok) {
      audio.copied++;
      if (mime === 'audio/wav') unconverted.wav++;
      else unconverted.other++;
      return publishedAs(await copyAsIs());
    }
    try {
      const r = await ensureAudio(data, mime, { cacheDir: opts.cacheDir, settings: st, ffmpeg: lookup.ffmpeg });
      if (r.cached) audio.fromCache++;
      else audio.encoded++;
      if (chooseAudioOutput(mime, data.length, r.meta.bytes, st.audioMinSavings) === 'original') {
        audio.kept++;
        return publishedAs(await copyAsIs());
      }
      const file = `${MEDIA_DIR}/${id}.${r.meta.sha256.slice(0, 8)}.${r.meta.ext}`;
      await copyIfChanged(r.path, join(opts.gameDir, file), r.meta.bytes);
      audio.transcoded++;
      return publishedAs({ id, file: { file, mime: r.meta.mime, bytes: r.meta.bytes } });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      audio.failed++;
      audio.copied++;
      failures.push(`${id} (${reason})`);
      log(`assets: áudio ${id} publicado como está (conversão falhou: ${reason})`);
      return publishedAs(await copyAsIs());
    }
  });
  for (const r of results) {
    if ('skipped' in r) out.skipped.push(r.skipped);
    else {
      out.media[r.id] = r.file;
      out.bytes += r.file.bytes;
    }
  }
  // notas (ordem fixa: o relatório não depende de quem terminou primeiro)
  if (audio.transcoded > 0) {
    out.notes.push(
      `áudio: ${audio.transcoded} de ${audio.files} arquivo(s) em AAC ${st.audioBitrateKbps} kbps (.m4a), ` +
        `${mb(audio.sourceBytes)} → ${mb(audio.publishedBytes)} MB (ffmpeg ${audio.ffmpeg}; ${audio.fromCache} do cache)` +
        (audio.kept > 0
          ? `; ${audio.kept} mantido(s) como está(ão): o AAC não economizaria ${Math.round(st.audioMinSavings * 100)} %`
          : ''),
    );
  } else if (lookup?.ok && audio.kept > 0) {
    out.notes.push(
      `áudio: ${audio.kept} arquivo(s) mantido(s) como está(ão): o AAC não economizaria ${Math.round(st.audioMinSavings * 100)} %`,
    );
  }
  if (lookup && !lookup.ok && audio.files > 0) {
    out.notes.push(
      `áudio sem conversão — ${lookup.reason}: ${audio.files} arquivo(s) publicado(s) como está(ão), ${mb(audio.sourceBytes)} MB` +
        (unconverted.wav > 0 ? ` (${unconverted.wav} WAV)` : '') +
        ' (o site funciona igual; só a música fica mais pesada)',
    );
    audio.notices.push(out.notes.at(-1) as string);
  }
  if (failures.length > 0) {
    const shown = failures.slice(0, 5).join('; ');
    out.notes.push(
      `áudio: ${failures.length} conversão(ões) falhou(aram) e o original foi publicado: ${shown}${failures.length > 5 ? '; …' : ''}`,
    );
    audio.notices.push(out.notes.at(-1) as string);
  }
  return out;
}

const byKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * F8 (pedido 4 da F8.05): as imagens do TEMA do player (`playerSettingsAssetIds`: painel, botão por estado, moldura do
 * slot, ícones). O player as pede pela chave simples (`imageUrl({ asset })` → `manifest.images[<AssetId>]`); aqui cada
 * uma ganha esse pedido com no mínimo o palco inteiro (a tela nativa nunca passa da tela; `outputSize` nunca amplia) —
 * também quando a imagem só aparece num slide com `colorOps` (outra chave) ou numa caixa pequena. Sem tema, o plano
 * volta IGUAL (mesmo array). Asset inexistente ou que não é imagem: fica de fora (a integridade do formato avisa).
 */
export function withThemeImages(
  plan: ImagePlan,
  project: Project,
  st: AssetPipelineSettings,
): { requests: ImageVariantRequest[]; theme: AssetId[] } {
  const ids = [...new Set(playerSettingsAssetIds(project.player))].filter((id) => project.assets[id]?.kind === 'image');
  if (ids.length === 0) return { requests: plan.requests, theme: [] };
  const pxPerPt = Math.max(st.targetStagePx.w / project.stage.w, st.targetStagePx.h / project.stage.h) * st.zoomFactor;
  const px = (pt: number): number => Math.max(1, Math.min(st.maxSidePx, Math.ceil(pt * pxPerPt)));
  const stage = { w: px(project.stage.w), h: px(project.stage.h) };
  const byKeyMap = new Map(plan.requests.map((r) => [r.key, r]));
  for (const id of ids) {
    const cur = byKeyMap.get(id);
    if (cur) {
      if (cur.maxPx.w < stage.w || cur.maxPx.h < stage.h)
        byKeyMap.set(id, { ...cur, maxPx: { w: Math.max(cur.maxPx.w, stage.w), h: Math.max(cur.maxPx.h, stage.h) } });
    } else byKeyMap.set(id, { key: id, asset: id, maxPx: stage });
  }
  return { requests: [...byKeyMap.values()].sort((a, b) => byKey(a.key, b.key)), theme: ids.sort(byKey) };
}

/** Imagens referenciadas que não podem ser publicadas (inexistentes, WMF/EMF/WDP…). */
function unpublishableImages(project: Project, sections: readonly SectionFile[]): SkippedAsset[] {
  const out = new Map<AssetId, SkippedAsset>();
  for (const sec of sections) {
    for (const slide of sec.slides) {
      const ids = new Set<AssetId>();
      for (const r of collectImageRefs(slide)) ids.add(r.asset);
      forEachAction(slide, (a) => {
        if (a.do === 'setImage' && a.asset) ids.add(a.asset);
      });
      for (const id of collectAssetIds(slide)) {
        const k = project.assets[id]?.kind;
        if (k === undefined || k === 'other') ids.add(id);
      }
      for (const id of ids) {
        const e = project.assets[id];
        if (!e) out.set(id, { asset: id, reason: 'asset inexistente no projeto' });
        else if (e.kind !== 'image' && e.kind !== 'audio' && e.kind !== 'video')
          out.set(id, { asset: id, reason: `formato não publicável (${e.mime})` });
      }
    }
  }
  return [...out.values()];
}

/**
 * Apaga de `game/<dir>/` todo arquivo fora de `keep` (caminhos relativos a `game/`, minúsculos) →
 * `report.pruned`. Só arquivos diretos da pasta: este pacote não cria subpastas lá; uma subpasta
 * estranha fica (nota). A comparação ignora maiúsculas: num disco que também ignora (Windows,
 * macOS), um arquivo velho com outra caixa É o arquivo recém-publicado e não pode ser apagado (os
 * nomes gerados aqui já são minúsculos, menos `LICENSE-*`). Falha ao apagar → nota, não derruba.
 */
async function pruneDir(
  gameDir: string,
  dir: string,
  keep: ReadonlySet<string>,
  report: AssetBuildReport,
  log: (message: string) => void,
): Promise<void> {
  let entries;
  try {
    entries = await readdir(join(gameDir, dir), { withFileTypes: true });
  } catch {
    return; // pasta inexistente: nada a limpar
  }
  for (const e of entries) {
    const rel = `${dir}/${e.name}`;
    if (keep.has(rel.toLowerCase())) continue;
    if (e.isDirectory()) {
      const note = `subpasta ${rel}/ não é deste build e foi mantida (game/${dir} é só do @vnbobo/assets)`;
      report.notes.push(note);
      log(`assets: ${note}`);
      continue;
    }
    try {
      await rm(join(gameDir, dir, e.name), { force: true });
      report.pruned.push(rel);
    } catch (err) {
      const note = `não foi possível apagar ${rel} de um build anterior: ${err instanceof Error ? err.message : String(err)}`;
      report.notes.push(note);
      log(`assets: ${note}`);
    }
  }
}

/**
 * Build completo dos assets: variantes de imagem, mídia, fontes livres (`@vnbobo/fonts/node`)
 * → arquivos em `gameDir` + as partes do `BuildManifest` relativas a assets + relatório.
 * No fim, apaga de `game/media/` e `game/fonts/` o que um build anterior deixou e não está neste
 * resultado (`report.pruned`): essas duas pastas são só deste pacote.
 */
export async function buildAssets(
  project: Project,
  sections: readonly SectionFile[],
  opts: AssetBuildOptions,
): Promise<AssetBuildResult> {
  const t0 = performance.now();
  const log = opts.log ?? ((): void => {});
  const ctx = contextOf(opts);
  const st = ctx.settings;
  await mkdir(join(opts.gameDir, MEDIA_DIR), { recursive: true });
  const report: AssetBuildReport = {
    variants: 0,
    fromCache: 0,
    converted: 0,
    byEncoder: {},
    sharedFiles: 0,
    imageBytes: 0,
    mediaBytes: 0,
    fontBytes: 0,
    skipped: unpublishableImages(project, sections),
    pruned: [],
    notes: [],
    audio: emptyAudioStats(st),
    themeImages: [],
    fontFamilies: [],
    fontWarnings: [],
    ms: 0,
  };
  for (const s of report.skipped) log(`assets: ${s.asset} não publicado (${s.reason})`);

  // 1. Imagens (conversões em paralelo; publicação na ordem do plano, para o nome ser estável)
  const imagePlan = planImages(project, sections, st);
  const { svgOnly } = imagePlan;
  // F8: as imagens do tema do player (pedido 4 da F8.05) — contadas à parte, não como "sem uso em slide"
  const { requests: plan, theme: themeImages } = withThemeImages(imagePlan, project, st);
  const themeSet = new Set(themeImages);
  const unplaced = imagePlan.unplaced.filter((id) => !themeSet.has(id));
  const stagePx = `${Math.round(st.targetStagePx.w * st.zoomFactor)}×${Math.round(st.targetStagePx.h * st.zoomFactor)}`;
  if (unplaced.length > 0)
    report.notes.push(
      `${unplaced.length} imagem(ns) sem uso em slide (tabelas, módulos…) publicada(s) com no máximo o palco ` +
        `inteiro (${stagePx} px): o tamanho exibido só é conhecido em runtime`,
    );
  report.themeImages = themeImages;
  if (themeImages.length > 0)
    report.notes.push(
      `${themeImages.length} imagem(ns) do tema do player publicada(s) com no máximo o palco inteiro (${stagePx} px)`,
    );
  if (svgOnly.length > 0)
    report.notes.push(
      `${svgOnly.length} alternativa(s) SVG (ImageRef.svg) não publicada(s): o render usa a imagem PNG de cada uma`,
    );
  for (const n of report.notes) log(`assets: ${n}`);
  // Mídia (áudio → AAC com o ffmpeg) em paralelo com as imagens: são processos/threads independentes
  const mediaJob = buildMedia(project, [...referencedMedia(project, sections)].sort(), ctx, opts, log);
  const images: Record<string, BuiltFile> = {};
  let done = 0;
  const results = await mapPool(plan, opts.concurrency ?? st.concurrency, async (req) => {
    const entry = project.assets[req.asset] as AssetEntry;
    try {
      const r = await ensureVariant(req, entry, ctx);
      done++;
      if (done % 50 === 0) log(`assets: ${done}/${plan.length} variantes`);
      return { req, r };
    } catch (err) {
      const reason = `conversão falhou: ${err instanceof Error ? err.message : String(err)}`;
      log(`assets: variante ${req.key} não publicada (${reason})`);
      report.skipped.push({ asset: req.asset, key: req.key, reason });
      return null;
    }
  });
  // Conteúdo idêntico (mesmo SHA-256) é publicado UMA vez: a 1ª chave (ordem do plano) dá o nome.
  const byContent = new Map<string, BuiltFile>();
  for (const x of results) {
    if (!x) continue;
    const same = byContent.get(x.r.meta.sha256);
    let built: BuiltFile;
    if (same) {
      built = same;
      report.sharedFiles++;
    } else {
      built = await publishVariant(x.req.key, x.r, opts.gameDir);
      byContent.set(x.r.meta.sha256, built);
      report.imageBytes += built.bytes;
    }
    images[x.req.key] = built;
    report.variants++;
    if (x.r.cached) report.fromCache++;
    else report.converted++;
    report.byEncoder[x.r.meta.encoder] = (report.byEncoder[x.r.meta.encoder] ?? 0) + 1;
  }

  // 2. Áudio e vídeo (rodaram junto com as imagens: `mediaJob`, acima)
  const built = await mediaJob;
  const media: Record<AssetId, BuiltFile> = built.media;
  report.audio = built.audio;
  report.mediaBytes += built.bytes;
  report.skipped.push(...built.skipped);
  for (const n of built.notes) {
    report.notes.push(n);
    log(`assets: ${n}`);
  }
  // 3. Fontes livres
  const fonts = await buildFonts(project, opts.gameDir, ctx.read, log, { sections });
  for (const [id, f] of Object.entries(fonts.media)) media[id] = f;
  report.fontBytes = fonts.bytes;
  report.skipped.push(...fonts.skipped);
  // F8: famílias citadas direto (tema, texto) — publicadas do @vnbobo/fonts ou avisadas (`text.fontUnknown`)
  report.fontFamilies = fonts.directFamilies;
  report.fontWarnings = fonts.warnings;
  if (fonts.directFamilies.length > 0)
    report.notes.push(
      `${fonts.directFamilies.length} família(s) do @vnbobo/fonts citada(s) no tema ou no texto publicada(s): ` +
        fonts.directFamilies.join(', '),
    );
  if (fonts.warnings.length > 0) {
    const shown = fonts.warnings
      .slice(0, 8)
      .map((w) => `"${w.family}"${w.proprietary ? ' (Microsoft/Monotype)' : ''}`)
      .join(', ');
    report.notes.push(
      `text.fontUnknown: ${fonts.warnings.length} família(s) citada(s) sem arquivo publicado — ${shown}` +
        `${fonts.warnings.length > 8 ? ', …' : ''}: só fontes do @vnbobo/fonts, substituições e faces com licença ` +
        'declarada; o texto usa a fonte do sistema',
    );
  }
  const unpublishedFonts = Object.entries(project.assets).filter(([id, e]) => e.kind === 'font' && !fonts.media[id]);
  if (unpublishedFonts.length > 0) {
    const eot = unpublishedFonts.filter(([, e]) => e.mime === 'application/vnd.ms-fontobject').length;
    const note =
      `${unpublishedFonts.length} fonte(s) do projeto não publicada(s)` +
      (eot ? ` (${eot} EOT/.fntdata embutida(s) pelo PowerPoint)` : '') +
      ': só fontes livres (@fontsource) e faces com licença declarada em fonts.faces';
    report.notes.push(note);
    log(`assets: ${note}`);
  }

  // 4. Limpeza: o que um build anterior deixou em game/media e game/fonts e não está neste resultado
  // (variantes de tamanho/cor antigos, imagens e fontes que saíram do projeto — privacidade).
  const keep = new Set(fonts.files.map((f) => f.toLowerCase()));
  for (const f of [...Object.values(images), ...Object.values(media)]) keep.add(f.file.toLowerCase());
  await pruneDir(opts.gameDir, MEDIA_DIR, keep, report, log);
  await pruneDir(opts.gameDir, FONTS_DIR, keep, report, log);
  report.pruned.sort();
  if (report.pruned.length > 0)
    log(`assets: ${report.pruned.length} arquivo(s) de um build anterior apagado(s) de game/media e game/fonts`);

  report.ms = Math.round(performance.now() - t0);
  // números com vírgula decimal, como o resto da CLI (pt-BR; Pedido 6 do T11)
  const n = (v: number, digits: number): string => v.toFixed(digits).replace('.', ',');
  const totalBytes = report.imageBytes + report.mediaBytes + report.fontBytes;
  log(
    `assets: ${report.variants} variantes (${report.fromCache} do cache, ${report.converted} convertidas, ` +
      `${report.sharedFiles} com arquivo compartilhado), ` +
      `imagens ${n(report.imageBytes / 1e6, 1)} MB, mídia ${n(report.mediaBytes / 1e6, 1)} MB` +
      (report.audio.files > 0
        ? ` (áudio: ${report.audio.transcoded} em AAC, ${report.audio.kept + report.audio.copied} como está(ão), ` +
          `${report.audio.fromCache} do cache)`
        : '') +
      ', ' +
      `fontes ${n(report.fontBytes / 1e6, 2)} MB, ${report.skipped.length} fora, ${n(report.ms / 1000, 1)} s`,
  );
  return { images, media, fontsCss: fonts.fontsCss, totalBytes, report };
}

// ---------------------------------------------------------------------------
// Prévia (variante sob demanda)
// ---------------------------------------------------------------------------

/** Plano por pasta de projeto, reaproveitado enquanto as seções e os assets não mudarem. */
const planCache = new Map<string, { fingerprint: string; plan: Promise<Map<string, ImageVariantRequest>> }>();

function sectionFiles(project: Project): string[] {
  return project.chapters.flatMap((ch) => ch.sections.map((s) => s.file));
}

/**
 * Impressão digital barata: data/tamanho de cada seção + assets + layouts + personagens + configurações do plano.
 * Personagens (W9, pedido 3 da P04): o plano pede as imagens de `icon`/`sprites` (retratos das vagas, Pose ▾) —
 * trocar o sprite de um personagem sem mexer nas seções tem de refazer o plano da prévia.
 */
async function planFingerprint(project: Project, projectDir: string, settings: AssetPipelineSettings): Promise<string> {
  // W16: as seções consultadas de uma vez (em paralelo) — o servidor do editor passa por aqui a CADA imagem pedida; em
  // série eram N idas ao disco por pedido (SUB: 19)
  const parts = await Promise.all(
    sectionFiles(project).map(async (file) => {
      try {
        const st = await stat(join(projectDir, file));
        return `${file}:${st.mtimeMs}:${st.size}`;
      } catch {
        return `${file}:?`;
      }
    }),
  );
  const assets = Object.entries(project.assets)
    .map(([id, e]) => `${id}:${e.kind}:${e.w ?? ''}x${e.h ?? ''}:${e.displayMax?.w ?? ''}x${e.displayMax?.h ?? ''}`)
    .join(',');
  return sha256Hex(
    parts.join('|'),
    '\n',
    assets,
    '\n',
    JSON.stringify(settings),
    '\n',
    JSON.stringify(project.stage),
    '\n',
    JSON.stringify(project.layouts ?? []),
    '\n',
    JSON.stringify(project.characters ?? []),
    '\n',
    // F8: as imagens do tema entram no plano (`withThemeImages`)
    JSON.stringify(playerSettingsAssetIds(project.player)),
  );
}

async function loadSections(project: Project, projectDir: string): Promise<SectionFile[]> {
  const out: SectionFile[] = [];
  for (const file of sectionFiles(project)) {
    out.push(JSON.parse(await readFile(join(projectDir, file), 'utf8')) as SectionFile);
  }
  return out;
}

/**
 * Para o servidor de PRÉVIA: gera (ou pega do cache) a variante `key` sob demanda e devolve
 * o caminho do arquivo pronto (no cache) e o MIME. O plano do projeto (que lê as seções de
 * `projectDir`) é reaproveitado entre pedidos enquanto as seções (data/tamanho) e os assets
 * não mudarem — mesmo que o servidor releia o `project.json` a cada pedido. O plano já tem TODA
 * imagem do projeto (mesma regra do build: prévia e site publicado servem o mesmo tamanho); chave
 * fora dele que seja um AssetId de imagem (só as alternativas `ImageRef.svg`) → tamanho natural.
 * Chave desconhecida → erro.
 */
export async function variantOnDemand(
  project: Project,
  key: string,
  opts: AssetBuildOptions,
): Promise<{ path: string; mime: string }> {
  const ctx = contextOf(opts);
  const dir = resolve(opts.projectDir);
  const fingerprint = await planFingerprint(project, dir, ctx.settings);
  let cached = planCache.get(dir);
  if (!cached || cached.fingerprint !== fingerprint) {
    const plan = loadSections(project, dir).then(
      (sections) =>
        new Map(
          withThemeImages(planImages(project, sections, ctx.settings), project, ctx.settings).requests.map((r) => [
            r.key,
            r,
          ]),
        ),
    );
    cached = { fingerprint, plan };
    planCache.set(dir, cached);
    plan.catch(() => {
      if (planCache.get(dir)?.plan === plan) planCache.delete(dir);
    });
  }
  const plan = await cached.plan;
  let req = plan.get(key);
  if (!req) {
    const e = project.assets[key];
    if (e?.kind !== 'image') throw new Error(`variante desconhecida: ${key}`);
    req = naturalRequest(key, e, ctx.settings);
  }
  const entry = project.assets[req.asset];
  if (!entry) throw new Error(`asset inexistente: ${req.asset}`);
  const r = await ensureVariant(req, entry, ctx);
  return { path: r.path, mime: r.meta.mime };
}
