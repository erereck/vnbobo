/**
 * W20: o .zip do site do jogo montado no navegador — determinístico (ordem dos caminhos, data fixa = o `builtAt`);
 * imagens, sons, vídeos e fontes guardados sem recompressão (já são comprimidos), o resto com deflate.
 */
import { zipSync, type Zippable } from 'fflate';

const STORED = /\.(?:png|jpe?g|gif|webp|avif|mp3|ogg|oga|opus|m4a|aac|mp4|m4v|webm|woff2?)$/i;

export function zipSite(files: ReadonlyMap<string, Uint8Array>, mtime: Date): Uint8Array {
  const when = mtime.getUTCFullYear() >= 1980 ? mtime : new Date(Date.UTC(2026, 0, 1));
  const entries: Zippable = {};
  for (const path of [...files.keys()].sort())
    entries[path] = [files.get(path) as Uint8Array, { level: STORED.test(path) ? 0 : 6, mtime: when }];
  return zipSync(entries, { mtime: when });
}
