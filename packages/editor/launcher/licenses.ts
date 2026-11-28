/**
 * AVISOS DE LICENÇA do pacote portátil (W15, AC1 — achado de privacidade "major": o pacote que a F7 passa a DISTRIBUIR
 * levava o `node.exe`, a libvips do `sharp` e o código empacotado do editor sem os avisos que as licenças exigem).
 *
 * - `node/LICENSE`: o texto OFICIAL do Node.js da MESMA versão do `node.exe` empacotado. O Node deste PC veio do
 *   instalador MSI, que não põe o `LICENSE` ao lado do `node.exe` — por isso a cópia versionada em `licenses/`
 *   (`NODE_LICENSES`: baixada do nodejs.org, conferida pelo `SHASUMS256.txt` e pelo `node.exe` idêntico). Versão sem
 *   cópia e sem `LICENSE` ao lado do `node.exe` = o empacotador FALHA (nunca pula em silêncio).
 * - `app/node_modules/THIRD_PARTY.txt`: o aviso do que vai em `app/node_modules` (sharp, `@img/*` com a tabela das
 *   bibliotecas da libvips, as fontes livres) + os textos da LGPL-3.0 e da GPL-3.0 (a LGPL incorpora a GPL e pede as
 *   DUAS junto da obra — §4(b)). Fica na parte "fonts-sharp" da atualização, junto da libvips.
 * - `app/THIRD_PARTY.txt`: o aviso do SERVIDOR empacotado (`app/server.mjs` + `app/chunks/`) e o índice de todos.
 *
 * Textos de licença em `launcher/licenses/` (com LF; a conferência normaliza CRLF → LF, o `.gitattributes` também):
 * só fonte oficial, versão fixa, registro em `docs/DEPENDENCIAS.md` (DECISOES #21).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const LICENSES_DIR = join(import.meta.dirname, 'licenses');

export interface LicenseCopy {
  /** Arquivo em `launcher/licenses/`. */
  readonly file: string;
  /** sha256 do texto com fins de linha LF. */
  readonly sha256: string;
  /** De onde veio (fonte oficial). */
  readonly source: string;
}

export interface NodeLicenseCopy extends LicenseCopy {
  /** `process.version` a que o texto pertence. */
  readonly version: string;
  /** sha256 do `node.exe` oficial dessa versão (`win-x64/node.exe` no `SHASUMS256.txt`) — o que foi conferido. */
  readonly nodeExeSha256: string;
}

/** O `LICENSE` do Node.js por versão (acrescente uma linha ao atualizar o Node — o empacotador avisa qual). */
export const NODE_LICENSES: readonly NodeLicenseCopy[] = [
  {
    version: 'v26.7.0',
    file: 'node-v26.7.0-LICENSE.txt',
    sha256: '5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace',
    nodeExeSha256: 'e921fe5307e29bf6fd00000dd594356affd3a7b044e52720c7f10decbdc305b9',
    source:
      'https://nodejs.org/dist/v26.7.0/node-v26.7.0-win-x64.zip (sha256 d3bd7275…7c90f8 no SHASUMS256.txt; o LICENSE de dentro, CRLF sha256 ed34dd8e…70f8e9)',
  },
];

/** Os textos da GNU que a libvips (LGPL-3.0-or-later) pede junto. */
export const GNU_LICENSES = {
  lgpl3: {
    file: 'LGPL-3.0.txt',
    sha256: 'e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118',
    source: 'https://www.gnu.org/licenses/lgpl-3.0.txt',
  },
  gpl3: {
    file: 'GPL-3.0.txt',
    sha256: '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986',
    source: 'https://www.gnu.org/licenses/gpl-3.0.txt (o mesmo texto do LICENSE do ffmpeg-static)',
  },
} as const satisfies Record<string, LicenseCopy>;

const lf = (text: string): string => text.replace(/\r\n/g, '\n');
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** O texto de uma cópia versionada, CONFERIDO pelo sha256 (LF). Lança se faltar ou não bater. */
export function licenseCopyText(copy: LicenseCopy, dir = LICENSES_DIR): string {
  const path = join(dir, copy.file);
  if (!existsSync(path)) throw new Error(`Falta o texto de licença ${copy.file} em ${dir}.`);
  const text = lf(readFileSync(path, 'utf8'));
  const got = sha256(text);
  if (got !== copy.sha256)
    throw new Error(`O texto de licença ${copy.file} não é o registrado (sha256 ${got.slice(0, 12)}…).`);
  return text;
}

/** Começo do `LICENSE` oficial do Node.js (todas as versões recentes). */
const NODE_LICENSE_START = 'Node.js is licensed for use as follows:';

/**
 * O `LICENSE` do Node.js para o `node.exe` que vai no pacote: a cópia versionada da MESMA versão (`process.version`)
 * ou, sem ela, o `LICENSE` ao lado do `node.exe` (o Node instalado por zip traz). Nenhum dos dois = ERRO com o passo
 * a passo (o pacote nunca sai sem o aviso).
 */
export function nodeLicenseText(
  version: string = process.version,
  execPath: string = process.execPath,
  dir = LICENSES_DIR,
): { text: string; from: string } {
  const copy = NODE_LICENSES.find((c) => c.version === version);
  if (copy) return { text: licenseCopyText(copy, dir), from: `launcher/licenses/${copy.file}` };
  const beside = join(dirname(execPath), 'LICENSE');
  if (existsSync(beside)) {
    const text = lf(readFileSync(beside, 'utf8'));
    if (text.startsWith(NODE_LICENSE_START)) return { text, from: beside };
  }
  throw new Error(
    [
      `Falta o LICENSE do Node.js ${version} (o pacote portátil não sai sem ele).`,
      `Baixe node-${version}-win-x64.zip de https://nodejs.org/dist/${version}/, confira o sha256 no SHASUMS256.txt,`,
      `copie o LICENSE de dentro para packages/editor/launcher/licenses/node-${version}-LICENSE.txt (fins de linha LF)`,
      'e registre a versão em NODE_LICENSES (launcher/licenses.ts) e em docs/DEPENDENCIAS.md.',
    ].join('\n'),
  );
}

/** O que a conferência do pacote montado procura (`portableNoticeProblems`). */
export const PORTABLE_NOTICE_FILES = {
  vnbobo: 'app/LICENSE',
  node: 'node/LICENSE',
  server: 'app/THIRD_PARTY.txt',
  nodeModules: 'app/node_modules/THIRD_PARTY.txt',
  editor: 'app/web/THIRD_PARTY.txt',
  player: 'app/player/LICENSES.txt',
} as const;

/**
 * Problemas de licença numa pasta `VNbobo/` montada (vazio = ok): cada aviso existe e traz o que deve — o MIT do VNbobo,
 * o LICENSE do Node.js, a tabela da libvips + LGPL + GPL, o React no editor, o fflate/Workbox no player. Usada pelo
 * empacotador (falha) e pelos roteiros (o zip e as partes da atualização).
 */
export function portableNoticeProblems(
  read: (rel: string) => string | null,
  opts: { player?: boolean } = {},
): string[] {
  const problems: string[] = [];
  const need = (rel: string, checks: readonly [RegExp, string][]): void => {
    const text = read(rel);
    if (text === null) {
      problems.push(`falta ${rel}`);
      return;
    }
    for (const [re, what] of checks) if (!re.test(text)) problems.push(`${rel} sem ${what}`);
  };
  need(PORTABLE_NOTICE_FILES.vnbobo, [[/MIT License/, 'a licença MIT do VNbobo']]);
  need(PORTABLE_NOTICE_FILES.node, [[/^Node\.js is licensed for use as follows:/, 'o texto oficial do Node.js']]);
  need(PORTABLE_NOTICE_FILES.nodeModules, [
    [/@img\/sharp-win32-x64|@img\/sharp-[a-z0-9-]+/, 'o pacote nativo do sharp'],
    [/libvips/i, 'o aviso da libvips'],
    [/GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/, 'o texto da LGPL-3.0'],
    [/GNU GENERAL PUBLIC LICENSE\s+Version 3/, 'o texto da GPL-3.0'],
  ]);
  need(PORTABLE_NOTICE_FILES.server, [[/node\/LICENSE|node\\LICENSE/, 'o índice dos avisos']]);
  need(PORTABLE_NOTICE_FILES.editor, [[/^- react /m, 'o React']]);
  if (opts.player !== false)
    need(PORTABLE_NOTICE_FILES.player, [
      [/Erick \(EriLab\)/, 'a licença MIT do VNbobo'],
      [/^- fflate /m, 'o fflate'],
      [/^- workbox-/m, 'o Workbox'],
    ]);
  return problems;
}
