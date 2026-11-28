/**
 * "O build está em dia?" para o lançador do repositório (`vnbobo.ts`) e o gerador do pacote portátil (`package.ts`)
 * — arquiteto de plantão, W7 (pedidos do GUIDE ao E02): depois de atualizar o código, o Erick via um editor velho
 * sem aviso (o lançador só montava sem `dist/` ou com `--rebuild`), e o celular/pacote recebiam o player montado da
 * última vez. Regra igual à do `vnbobo build` (`resolvePlayerDist` da CLI): o build vale quando o `index.html` dele é
 * mais novo que TODAS as fontes. Também converte o guia de uso para o Bloco de Notas (vai dentro do zip).
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Pacotes cujo `src/` entra no build do editor (as dependências `@vnbobo/*` dele). F7 (W15, G8 do PLANO_F7 §2.2):
 * `deploy` (os limites das hospedagens e as regras do `publish.json` vão para a página) e `importer` (o núcleo puro do
 * Worker de importação) — sem eles o lançador não percebia uma mudança ali e abria o editor velho. O teste
 * `launcher-freshness` confere a lista contra as dependências do `package.json` do editor e os imports do `src/`.
 */
export const EDITOR_SOURCE_PACKAGES: readonly string[] = [
  'format',
  'render',
  'runtime',
  'geometry',
  'fonts',
  'modules',
  'verify',
  'assets',
  'deploy',
  'importer',
];

/** Fontes do build de produção do editor (o próprio pacote + o `src/` dos pacotes que ele usa). */
export function editorSources(repoRoot: string): string[] {
  const editor = join(repoRoot, 'packages', 'editor');
  return [
    join(editor, 'src'),
    join(editor, 'index.html'),
    join(editor, 'vite.config.ts'),
    join(editor, 'package.json'),
    ...EDITOR_SOURCE_PACKAGES.map((p) => join(repoRoot, 'packages', p, 'src')),
  ];
}

/** Maior `mtime` (ms) entre os arquivos dados e os de dentro das pastas dadas (sem `node_modules`/`dist`). */
export function newestMtime(paths: readonly string[]): number {
  let newest = 0;
  const visit = (p: string): void => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return; // fonte que não existe (pacote sem `src/`, por exemplo) não conta
    }
    if (st.isFile()) {
      newest = Math.max(newest, st.mtimeMs);
      return;
    }
    if (!st.isDirectory()) return;
    for (const e of readdirSync(p, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue;
      visit(join(p, e.name));
    }
  };
  for (const p of paths) visit(p);
  return newest;
}

/** `true` quando o build (`index.html` dele) não existe ou é mais velho que alguma fonte. */
export function isBuildStale(builtIndex: string, sources: readonly string[]): boolean {
  if (!existsSync(builtIndex)) return true;
  return statSync(builtIndex).mtimeMs < newestMtime(sources);
}

/**
 * O guia (`docs/COMO_USAR.md`) como texto para o Bloco de Notas de qualquer Windows: quebras CRLF e a marca UTF-8
 * (BOM) — sem ela, o Bloco de Notas antigo mostra os acentos trocados.
 */
export function guideForNotepad(markdown: string): string {
  const body = markdown.replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
  return `﻿${body}`;
}
