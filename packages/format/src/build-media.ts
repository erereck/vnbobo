/**
 * Depois da F8 (PE43) — pacotes de mídia do `BuildManifest` (FORMATO §12): regras PURAS compartilhadas por quem grava
 * (`@vnbobo/deploy`, pacote do itch.io) e quem lê (`@vnbobo/player`: resolvedor, "Baixar capítulo", service worker).
 *
 * Um pacote é a CONCATENAÇÃO CRUA dos arquivos que o citam (`BuiltFile.pack`): sem cabeçalho, sem preenchimento, sem
 * recompressão — os bytes `[offset, offset + bytes)` são os do arquivo solto. Nada aqui usa Node nem o DOM.
 */
import type { BuildManifest, BuiltFile } from './types/build.ts';

/** Pasta dos pacotes de mídia, relativa a `game/` (dentro de `media/`: o cache `CacheFirst` do service worker vale). */
export const MEDIA_PACK_DIR = 'media/packs/';

/**
 * O caminho que se BUSCA na rede (relativo a `game/`) para ter os bytes de um arquivo publicado: o pacote quando o
 * arquivo mora num (`BuiltFile.pack`), senão o próprio `file`.
 */
export function builtFileFetchPath(b: Pick<BuiltFile, 'file' | 'pack'>): string {
  return b.pack?.file ?? b.file;
}

/**
 * PE49 — os pacotes (caminhos relativos a `game/`) que o índice `MediaPackInfo.sections` liga a alguma destas seções
 * (`"<capítulo>/<seção>"`), na ordem de `packs`. Pacote sem índice (os do PE43) NÃO entra: quem precisa do conjunto
 * exato de um capítulo continua indo pelos assets (`builtFileFetchPath`); este é o atalho/conferência.
 */
export function mediaPacksForSections(manifest: Pick<BuildManifest, 'packs'>, sections: Iterable<string>): string[] {
  const wanted = new Set(sections);
  const out: string[] = [];
  for (const [file, info] of Object.entries(manifest.packs ?? {}))
    if (info.sections?.some((s) => wanted.has(s))) out.push(file);
  return out;
}

/** Todos os `BuiltFile` do manifesto (imagens, mídia e miniaturas), com de onde vieram. */
export function builtFilesOf(
  manifest: Pick<BuildManifest, 'images' | 'media' | 'thumbs'>,
): { where: 'images' | 'media' | 'thumbs'; key: string; built: BuiltFile }[] {
  const out: { where: 'images' | 'media' | 'thumbs'; key: string; built: BuiltFile }[] = [];
  for (const [key, built] of Object.entries(manifest.images)) out.push({ where: 'images', key, built });
  for (const [key, built] of Object.entries(manifest.media)) out.push({ where: 'media', key, built });
  for (const [key, built] of Object.entries(manifest.thumbs ?? {})) out.push({ where: 'thumbs', key, built });
  return out;
}

/**
 * Regras CRUZADAS dos pacotes (o validador de forma não as vê). Frases pt-BR; vazio = ok. Um site sem `packs` e sem
 * `BuiltFile.pack` = vazio (como hoje).
 * - todo `BuiltFile.pack.file` é uma chave de `packs`; todo pacote é citado por pelo menos um arquivo;
 * - cada arquivo cabe no pacote (`offset + bytes ≤ packs[f].bytes`);
 * - no MESMO pacote, dois arquivos com o mesmo `file` lógico podem dividir os bytes (duas chaves de variante → o mesmo
 *   arquivo, como `images` já permite); arquivos lógicos DIFERENTES não se sobrepõem, e a soma deles = `bytes` do pacote.
 */
export function mediaPackIssues(
  manifest: Pick<BuildManifest, 'images' | 'media' | 'thumbs' | 'packs'> & Partial<Pick<BuildManifest, 'sections'>>,
): string[] {
  const issues: string[] = [];
  const packs = manifest.packs ?? {};
  // PE49: o índice por seção (opcional) só cita seções do manifesto, sem repetir
  for (const [file, info] of Object.entries(packs)) {
    if (!info.sections) continue;
    const seen = new Set<string>();
    for (const key of info.sections) {
      if (seen.has(key)) issues.push(`packs["${file}"].sections: a seção ${key} aparece duas vezes`);
      seen.add(key);
      if (manifest.sections && !(key in manifest.sections))
        issues.push(`packs["${file}"].sections: a seção ${key} não está em sections`);
    }
  }
  /** pacote → arquivo lógico → [início, fim). */
  const spans = new Map<string, Map<string, [number, number]>>();
  for (const { where, key, built } of builtFilesOf(manifest)) {
    const ref = built.pack;
    if (!ref) continue;
    const info = packs[ref.file];
    if (!info) {
      issues.push(`${where}["${key}"]: o pacote ${ref.file} não está em packs`);
      continue;
    }
    const end = ref.offset + built.bytes;
    if (end > info.bytes)
      issues.push(`${where}["${key}"]: passa do fim do pacote ${ref.file} (${end} > ${info.bytes} bytes)`);
    let byFile = spans.get(ref.file);
    if (!byFile) spans.set(ref.file, (byFile = new Map()));
    const prev = byFile.get(built.file);
    if (prev && (prev[0] !== ref.offset || prev[1] !== end))
      issues.push(`${where}["${key}"]: o arquivo ${built.file} aparece em dois lugares do pacote ${ref.file}`);
    else byFile.set(built.file, [ref.offset, end]);
  }
  for (const [file, info] of Object.entries(packs)) {
    const byFile = spans.get(file);
    if (!byFile) {
      issues.push(`packs["${file}"]: nenhum arquivo mora neste pacote`);
      continue;
    }
    const sorted = [...byFile.entries()].sort((a, b) => a[1][0] - b[1][0]);
    let cursor = 0;
    for (const [name, [start, end]] of sorted) {
      if (start < cursor) issues.push(`packs["${file}"]: ${name} se sobrepõe ao arquivo anterior`);
      cursor = Math.max(cursor, end);
    }
    const sum = sorted.reduce((s, [, [a, b]]) => s + (b - a), 0);
    if (sum !== info.bytes)
      issues.push(`packs["${file}"]: os arquivos somam ${sum} bytes e o pacote diz ${info.bytes}`);
  }
  return issues;
}
