/**
 * Fontes de projeto (docs/EDITOR.md §8): de onde o editor LÊ (e, quando der, GRAVA) uma pasta
 * de projeto novelo/1. Três implementações, a mesma interface:
 *
 * - `dev`      — servidor local do editor (`dev/project-server.ts`): `local/projects/<id>/` e as
 *                fixtures do formato; imagens já com as operações de cor assadas (sharp, via
 *                `@vnbobo/assets` `variantOnDemand`); fontes livres do `@vnbobo/fonts`; gravação
 *                por HTTP com `isTrustedWrite` (`dev-source.ts`).
 * - `directory`— pasta escolhida pelo usuário (File System Access API do Edge/Chrome), ou um
 *                handle INJETADO (OPFS nos testes) — `directory-source.ts`.
 * - `memory`   — arquivos em memória (testes, exemplos, projeto novo ainda não gravado).
 *
 * Caminhos são RELATIVOS à pasta do projeto, com `/` (os mesmos de `Section.file`/`AssetEntry.file`).
 * A GRAVAÇÃO vai pelo `fs` (operações mínimas sobre a pasta) com o commit em duas fases de
 * `commit.ts`; o `writer` antigo continua como atalho de "grava um arquivo".
 */
import type { AssetId, ImageRef } from '@vnbobo/format';
import type { ProjectFs } from './fs.ts';

export interface ProjectWriter {
  /** Grava um arquivo de texto (o conteúdo já vem de `serializeDocument`). Atômico por arquivo. */
  writeText(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Dicas para a URL de uma imagem. */
export interface ImageUrlOptions {
  /**
   * Largura máxima em px de TELA (miniaturas — E04): a fonte devolve uma variante REDUZIDA
   * (servidor: `?w=`; pasta: `createImageBitmap`). Ausente = a variante do palco.
   */
  maxWidthPx?: number;
}

export interface ProjectSource {
  readonly kind: 'dev' | 'directory' | 'memory';
  /** Nome para mostrar ("subteste (local)", "Pasta: MeuJogo"). */
  readonly label: string;
  /**
   * Chave da LOCALIZAÇÃO (`dev:local/subteste`, `dir:<nome>`, `mem:<id>`) — antes da 1ª gravação
   * é, com o `project.id`, a chave do diário e da trava entre abas (depois, o `uid` do
   * `editor.json` — docs/EDITOR.md §8.4).
   */
  readonly key: string;
  /** Lê e faz `JSON.parse` de um arquivo do projeto. */
  readJson(path: string): Promise<unknown>;
  /**
   * F6 (L01): lê um arquivo de TEXTO do projeto (scripts — `scripts/heli.ts`), `null` se não existe. Vale também
   * nas fontes somente leitura (o exemplo embutido). Opcional: sem ele, `sourceReadText` lê pelo `fs`.
   */
  readText?(path: string): Promise<string | null>;
  /**
   * F6 (L01): arquivos sob `dir` (recursivo, caminhos relativos ao projeto), inclusive em fontes somente leitura.
   * Opcional: sem ele, `sourceList` usa `fs.list`.
   */
  listFiles?(dir: string): Promise<string[]>;
  /** URL da imagem; `displayPt` = tamanho no palco em pt (dica de resolução). */
  imageUrl(ref: ImageRef, displayPt?: { w: number; h: number }, opts?: ImageUrlOptions): string;
  /** URL de áudio/vídeo/outros pelo AssetId. */
  mediaUrl(asset: AssetId): string;
  /** CSS `@font-face` das fontes livres usadas pelo projeto (ou `null`). */
  fontCssUrl(): string | null;
  /**
   * W18 (avancado-06): CSS `@font-face` destas famílias LIVRES (`WEB_FONTS`) — as que o documento passou a usar depois
   * de aberto (Slide Mestre › Inserir modelo, a fonte escolhida na faixa…): o `fontCssUrl` do servidor lê o
   * `project.json` GRAVADO e não as tem. Opcional (`null`/ausente = a fonte não serve fontes avulsas).
   */
  fontCssUrlFor?(families: readonly string[]): string | null;
  /** Operações sobre a pasta (ler bytes, gravar, mover, apagar); `null` = só leitura. */
  readonly fs: ProjectFs | null;
  /**
   * Por que é só leitura (exemplo embutido, pasta sem permissão…) — mensagem pt-BR para a barra
   * quando alguém tenta salvar. Ausente com `fs`.
   */
  readonly readOnlyReason?: string | undefined;
  /** `null` = somente leitura. Grava UM arquivo (sem o commit em duas fases). */
  readonly writer: ProjectWriter | null;
  /** Libera URLs de objeto/handles. */
  dispose?(): void;
}

/**
 * W18 (avancado-06): `<rota>?f=A&f=B` (famílias ordenadas, sem repetir) — `null` sem famílias.
 */
export function familiesCssUrl(route: string, families: readonly string[]): string | null {
  const list = [...new Set(families)].sort();
  return list.length ? `${route}?${list.map((f) => `f=${encodeURIComponent(f)}`).join('&')}` : null;
}

const textDecoder = new TextDecoder('utf-8', { fatal: false });

/** Texto de um arquivo da fonte (`readText`, senão pelo `fs`); `null` = não existe ou a fonte não lê texto. */
export async function sourceReadText(source: ProjectSource, path: string): Promise<string | null> {
  if (source.readText) return source.readText(path);
  if (!source.fs) return null;
  const data = await source.fs.read(path);
  return data ? textDecoder.decode(data) : null;
}

/** Arquivos sob `dir` na fonte (`listFiles`, senão `fs.list`); `null` = a fonte não lista. */
export async function sourceList(source: ProjectSource, dir: string): Promise<string[] | null> {
  if (source.listFiles) return source.listFiles(dir);
  if (source.fs?.list) return source.fs.list(dir);
  return null;
}

/** `writer` simples sobre um `fs` (texto UTF-8). */
export function writerOf(fs: ProjectFs | null): ProjectWriter | null {
  if (!fs) return null;
  const enc = new TextEncoder();
  return {
    writeText: (path, text) => fs.write(path, enc.encode(text)),
    remove: (path) => fs.remove(path),
  };
}
