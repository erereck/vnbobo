/**
 * W19 (PPTX-03/04): som ou vídeo que o NAVEGADOR toca? O asset é registrado pelo conteúdo (`sniff` do
 * `@vnbobo/assets`): `audio`/`video` tocam (MP3, M4A/MP4, WAV, OGG); o resto — Windows Media (WMV/WMA, ASF), AVI,
 * MIDI, AIFF, formato desconhecido — fica `other`, e o build NÃO publica `other` (`unpublishableImages` do
 * `@vnbobo/assets`). Quem cita a mídia avisa `media.unsupportedFormat` com o nome do formato em português, em vez de
 * converter em silêncio uma referência que no site vira 404.
 *
 * Dono: grupo pipeline (W19).
 */
import type { AssetEntry } from '@vnbobo/format';

/** O asset é som/vídeo que o navegador toca. */
export function isPlayableMedia(entry: AssetEntry | undefined): boolean {
  return entry?.kind === 'audio' || entry?.kind === 'video';
}

/** Nomes dos formatos de mídia que o navegador não toca (pelo `mime` do `sniff`). */
const FORMAT_NAMES: Readonly<Record<string, string>> = {
  'video/x-ms-asf': 'Windows Media (WMV/WMA)',
  'video/x-msvideo': 'AVI',
  'audio/midi': 'MIDI',
  'audio/aiff': 'AIFF',
  'application/octet-stream': 'formato desconhecido',
};

/** "Windows Media (WMV/WMA)", "MIDI"… — ou o próprio `mime`. */
export function mediaFormatName(entry: Pick<AssetEntry, 'mime'>): string {
  return FORMAT_NAMES[entry.mime] ?? entry.mime;
}

/** Nome de arquivo sem pasta (privacidade: `snd@name` e afins podem trazer o caminho do computador do autor). */
export function mediaFileName(name: string | undefined, fallback: string): string {
  const base = (name ?? '').split(/[\\/]/).pop()?.trim();
  return base || fallback;
}
