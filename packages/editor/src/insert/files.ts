/**
 * Arquivos de MÍDIA que entram no projeto (dono: E08 — docs/EDITOR.md §8.6): imagem/áudio do
 * computador (Inserir › Imagens/Áudio, arrastar para o palco, colar, Alterar Imagem, Jogo › Músicas).
 *
 * bytes → formato REAL pelos bytes (`@vnbobo/assets/sniff`, puro; nunca pela extensão) → SHA-256 (Web
 * Crypto) → `AssetId` (16 hex) → `AssetEntry` (`assets/<id>.<ext>`, `w/h`, `dpi`, `hasAlpha`,
 * `animated`, `durationMs`, `originalName`, `origin: [{ file }]`). Os BYTES vão para o `PendingAssets`
 * do E02 ANTES do comando (o palco remonta logo depois e a imagem já sai pela URL `blob:`, sem 404; o
 * diário guarda para o "Recuperar"); comando recusado = os bytes saem. Mesmo hash = mesmo arquivo.
 */
import type { AssetEntry, AssetId, Point } from '@vnbobo/format';
import { readImageHeader, sniff } from '@vnbobo/assets/sniff';
import type { EditorEnv } from '../app/env.tsx';
import type { DocCommand } from '../doc/command.ts';
import { setObjectImage } from '../doc/commands/assets.ts';
import { insertAudio, insertImage, stageOf, type InsertAudioArgs } from '../doc/commands/insert.ts';
import { assetIdOf } from '../io/hash.ts';
import { pendingAssetsOf } from '../io/pending-assets.ts';

/** Tipos aceitos no seletor de arquivos (o formato real é conferido pelos bytes). */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,.png,.jpg,.jpeg,.gif,.webp,.bmp';
export const AUDIO_ACCEPT = 'audio/*,.mp3,.ogg,.oga,.wav,.m4a';

/** Uma mídia lida: o ID, a entrada do manifesto e os bytes. */
export interface MediaFile {
  id: AssetId;
  entry: AssetEntry;
  blob: Blob;
}

/** Nome sem caminho (alguns navegadores mandam o caminho no arrastar). */
function baseName(name: string): string {
  return name.split(/[\\/]/).pop()?.trim() || 'arquivo';
}

/** Duração de um áudio pelos metadados do navegador (até 3 s; `undefined` sem `<audio>`). */
function audioDuration(blob: Blob): Promise<number | undefined> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !('createObjectURL' in URL)) {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    const el = document.createElement('audio');
    const url = URL.createObjectURL(blob);
    let done = false;
    const end = (ms: number | undefined): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      el.removeAttribute('src');
      resolve(ms);
    };
    const timer = setTimeout(() => end(undefined), 3000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => end(Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : undefined);
    el.onerror = () => end(undefined);
    el.src = url;
  });
}

/**
 * Lê um arquivo e monta a `AssetEntry`. Recusa (lança com a mensagem pt-BR) o que não é do tipo
 * pedido ou não é suportado no jogo (SVG, WMF/EMF, vídeo neste botão…).
 */
export async function readMediaFile(file: Blob & { name?: string }, want: 'image' | 'audio'): Promise<MediaFile> {
  const name = baseName(file.name ?? (want === 'image' ? 'imagem' : 'audio'));
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (want === 'image') {
    if (!kind || kind.kind !== 'image') throw new Error(`"${name}" não é uma imagem (PNG, JPEG, GIF, WebP ou BMP).`);
    if (kind.mime === 'image/svg+xml') {
      throw new Error(`"${name}" é SVG: salve como PNG (no Paint ou no navegador) e insira de novo.`);
    }
  } else if (!kind || kind.kind !== 'audio') {
    throw new Error(`"${name}" não é um áudio (MP3, OGG, WAV ou M4A).`);
  }
  const id = await assetIdOf(bytes);
  const entry: AssetEntry = {
    kind: kind.kind,
    mime: kind.mime,
    file: `assets/${id}.${kind.ext}`,
    bytes: bytes.byteLength,
    originalName: name,
    origin: [{ file: name }],
  };
  if (want === 'image') {
    const h = readImageHeader(bytes);
    if (h) {
      const turned = (h.orientation ?? 1) >= 5;
      entry.w = turned ? h.h : h.w;
      entry.h = turned ? h.w : h.h;
      if (h.dpi) entry.dpi = turned ? { x: h.dpi.y, y: h.dpi.x } : h.dpi;
      if (h.alphaChannel) entry.hasAlpha = true;
      if (h.frames > 1) {
        entry.animated = true;
        if (h.durationMs) entry.durationMs = h.durationMs;
      }
    }
  } else {
    const ms = await audioDuration(file);
    if (ms !== undefined) entry.durationMs = ms;
  }
  return { id, entry, blob: file.type ? file : new Blob([bytes], { type: kind.mime }) };
}

/**
 * Despacha um comando que acrescenta mídia NOVA: os bytes entram no `PendingAssets` antes (o palco
 * remonta já com a URL `blob:`); recusado = os bytes que eram só deste comando saem.
 */
export function dispatchWithMedia<A>(
  env: EditorEnv,
  media: readonly MediaFile[],
  cmd: DocCommand<A>,
  args: A,
): boolean {
  const pending = pendingAssetsOf(env.store);
  const st = env.store.getState();
  // só os bytes que o projeto (gravado ou pendente) ainda não tem: mesmo hash = mesmo arquivo
  const fresh = media.filter((m) => !st.doc?.project.assets[m.id] && !pending.has(m.id));
  for (const m of fresh) pending.put(m.id, m.entry.file, m.blob);
  const ok = st.dispatch(cmd, args);
  if (!ok && fresh.length) pending.delete(fresh.map((m) => m.id));
  return ok;
}

/** Recusa com a mensagem na barra. */
function fail(env: EditorEnv, e: unknown): void {
  env.store.getState().notify('error', e instanceof Error ? e.message : String(e));
}

/**
 * Inserir › Imagens / arrastar / colar: cada arquivo vira uma imagem no slide ATUAL (tamanho
 * natural, até o tamanho do slide; centrada em `at` ou no slide; várias = em cascata), UMA entrada
 * por imagem. Devolve quantas entraram.
 */
export async function insertImageFiles(env: EditorEnv, files: readonly Blob[], at?: Point): Promise<number> {
  let n = 0;
  for (const [i, f] of files.entries()) {
    const st = env.store.getState();
    const slide = st.selection.slide;
    if (!slide || !st.doc) return n;
    try {
      const m = await readMediaFile(f, 'image');
      // várias de uma vez: em cascata (12 pt), como o PowerPoint empilha
      const shift = files.length > 1 ? i * 12 : 0;
      const stage = stageOf(st.doc);
      const center = at ?? (files.length > 1 ? { x: stage.w / 2, y: stage.h / 2 } : undefined);
      const target = center ? { x: center.x + shift, y: center.y + shift } : undefined;
      if (
        dispatchWithMedia(env, [m], insertImage, {
          slide,
          asset: m.id,
          entry: m.entry,
          ...(target ? { at: target } : {}),
        })
      ) {
        n++;
      }
    } catch (e) {
      fail(env, e);
    }
  }
  return n;
}

/** Inserir › Áudio: o arquivo vira um áudio no slide atual ("Iniciar: Automaticamente"). */
export async function insertAudioFile(
  env: EditorEnv,
  file: Blob,
  opts: Partial<InsertAudioArgs> = {},
): Promise<boolean> {
  const slide = env.store.getState().selection.slide;
  if (!slide) return false;
  try {
    const m = await readMediaFile(file, 'audio');
    const poster = await speakerIcon();
    const media = poster ? [m, poster] : [m];
    return dispatchWithMedia(env, media, insertAudio, {
      slide,
      asset: m.id,
      entry: m.entry,
      ...(poster ? { poster: { asset: poster.id, entry: poster.entry } } : {}),
      ...opts,
    });
  } catch (e) {
    fail(env, e);
    return false;
  }
}

/** Formatar/menu › Alterar Imagem: troca a imagem do objeto mantendo caixa e formatação. */
export async function changeImageFile(env: EditorEnv, objectId: string, file: Blob): Promise<boolean> {
  const slide = env.store.getState().selection.slide;
  if (!slide) return false;
  try {
    const m = await readMediaFile(file, 'image');
    return dispatchWithMedia(env, [m], setObjectImage, { slide, id: objectId, asset: m.id, entry: m.entry });
  } catch (e) {
    fail(env, e);
    return false;
  }
}

/**
 * Abre o seletor de arquivos do sistema. Precisa ser chamado DENTRO do gesto do usuário (o clique
 * no botão — `UiCommand.run` roda síncrono); resolve com a lista (vazia = cancelou).
 */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve([]);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.setAttribute('data-testid', 'insert-file-input');
    let settled = false;
    const done = (files: File[]): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => done([...(input.files ?? [])]));
    input.addEventListener('cancel', () => done([]));
    document.body.appendChild(input);
    input.click();
  });
}

// ---------------------------------------------------------------------------
// Ícone do áudio (o alto-falante do PowerPoint), desenhado no navegador
// ---------------------------------------------------------------------------

let iconCache: Promise<MediaFile | null> | null = null;

/**
 * PNG 96 × 96 do alto-falante (pôster do objeto de áudio — sem ele o ícone não aparece no palco).
 * Desenhado num `<canvas>` (sem arquivo de fora; mesmo desenho = mesmos bytes = mesmo asset em
 * todos os áudios). `null` sem canvas (testes).
 */
export function speakerIcon(): Promise<MediaFile | null> {
  iconCache ??= drawSpeaker().catch(() => null);
  return iconCache;
}

async function drawSpeaker(): Promise<MediaFile | null> {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const g = c.getContext('2d');
  if (!g || typeof c.toBlob !== 'function') return null;
  g.fillStyle = '#FFFFFF';
  g.beginPath();
  g.arc(48, 48, 46, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#4472C4';
  g.stroke();
  g.fillStyle = '#4472C4';
  g.beginPath();
  g.moveTo(20, 38);
  g.lineTo(34, 38);
  g.lineTo(52, 22);
  g.lineTo(52, 74);
  g.lineTo(34, 58);
  g.lineTo(20, 58);
  g.closePath();
  g.fill();
  g.lineWidth = 5;
  g.lineCap = 'round';
  for (const r of [12, 22]) {
    g.beginPath();
    g.arc(54, 48, r, -Math.PI / 4, Math.PI / 4);
    g.stroke();
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) return null;
  const file = Object.assign(blob, { name: 'alto-falante.png' });
  return readMediaFile(file, 'image');
}
