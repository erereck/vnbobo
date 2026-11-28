/**
 * `THIRD_PARTY.md` (checklist 7 da publicação da engine): a licença de cada dependência, lida do `package-lock.json`
 * (e do `package.json` instalado quando o lock não diz). Determinístico (sem data: o hash do lock identifica a versão)
 * e já no formato do Prettier (listas, sem tabelas).
 *
 * "Execução" = dependência que não é só de desenvolvimento (`dev` ausente no lock): pode ir no site publicado, no
 * bundle do editor ou no pacote portátil. "Desenvolvimento" = ferramenta de build/teste, nunca distribuída.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Hex } from './hashes.ts';

export interface LockPackage {
  name: string;
  version: string;
  license: string;
  dev: boolean;
  optional: boolean;
}

interface LockEntry {
  version?: string;
  license?: string;
  dev?: boolean;
  optional?: boolean;
  devOptional?: boolean;
  link?: boolean;
  name?: string;
}

/** Notas fixas sobre licenças que pedem atenção (DECISOES #7, #20; DEPENDENCIAS). */
export const LICENSE_NOTES: readonly { match: RegExp; note: string }[] = [
  {
    match: /^ffmpeg-static$/,
    note: 'GPL-3.0-or-later: só FERRAMENTA de build (converte a música), roda como programa separado e nunca entra no site publicado nem no pacote portátil (DECISOES #20).',
  },
  {
    match: /^@img\/sharp-libvips-/,
    note: 'LGPL-3.0-or-later (libvips): biblioteca dinâmica do `sharp`, vai no pacote portátil do editor. O LGPL permite distribuir; o código-fonte está em https://github.com/libvips/libvips (a compilação: https://github.com/lovell/sharp-libvips). No pacote, `app/node_modules/THIRD_PARTY.txt` traz a tabela das bibliotecas da libvips (o README do `@img/sharp-*`), as versões e os textos oficiais da LGPL-3.0 e da GPL-3.0.',
  },
  {
    match: /^@fontsource\//,
    note: 'Fontes livres (OFL-1.1/Apache-2.0) copiadas para o site publicado e o pacote portátil, com o arquivo de licença de cada uma (DECISOES #7: nunca fontes da Microsoft).',
  },
];

/** Lê os pacotes do lock (sem os do workspace). */
export function readLockPackages(root: string): LockPackage[] {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as {
    packages?: Record<string, LockEntry>;
  };
  const out = new Map<string, LockPackage>();
  for (const [path, e] of Object.entries(lock.packages ?? {})) {
    const i = path.lastIndexOf('node_modules/');
    if (i < 0 || e.link) continue;
    const name = e.name ?? path.slice(i + 'node_modules/'.length);
    let license = e.license;
    if (!license) {
      const pj = join(root, path, 'package.json');
      if (existsSync(pj)) {
        const p = JSON.parse(readFileSync(pj, 'utf8')) as { license?: unknown; licenses?: { type?: string }[] };
        if (typeof p.license === 'string') license = p.license;
        else if (Array.isArray(p.licenses))
          license = p.licenses
            .map((l) => l.type)
            .filter(Boolean)
            .join(' OR ');
      }
    }
    const version = e.version ?? '?';
    const key = `${name}@${version}`;
    const prev = out.get(key);
    const pkg: LockPackage = {
      name,
      version,
      license: license || '(sem licença declarada — conferir)',
      dev: Boolean(e.dev) && !e.devOptional,
      optional: Boolean(e.optional || e.devOptional),
    };
    // a mesma versão em dois lugares: "execução" vence
    if (!prev || (prev.dev && !pkg.dev)) out.set(key, pkg);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

function group(pkgs: readonly LockPackage[]): Map<string, LockPackage[]> {
  const m = new Map<string, LockPackage[]>();
  for (const p of pkgs) {
    const list = m.get(p.license) ?? [];
    list.push(p);
    m.set(p.license, list);
  }
  return new Map([...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])));
}

/** Texto do `THIRD_PARTY.md`. */
export function renderThirdParty(pkgs: readonly LockPackage[], lockSha256: string): string {
  const runtime = pkgs.filter((p) => !p.dev);
  const dev = pkgs.filter((p) => p.dev);
  const lines: string[] = [
    '# Licenças de terceiros',
    '',
    'A engine VNbobo é MIT (`LICENSE`). Esta lista das dependências e das licenças delas é GERADA do',
    `\`package-lock.json\` (sha256 \`${lockSha256.slice(0, 16)}\`) por \`node tools/privacy/src/cli.ts third-party\` —`,
    'não edite à mão. Os jogos e os assets deles não fazem parte deste repositório.',
    '',
    '## Resumo',
    '',
    `- ${pkgs.length} pacotes: ${runtime.length} de execução (podem ir no site publicado, no editor ou no pacote portátil) e ${dev.length} só de desenvolvimento (build e testes; nunca distribuídos).`,
    `- Por licença (execução): ${[...group(runtime).entries()].map(([l, list]) => `${l} ${list.length}`).join(', ')}.`,
    `- Por licença (desenvolvimento): ${[...group(dev).entries()].map(([l, list]) => `${l} ${list.length}`).join(', ')}.`,
    '- Fora do npm: o pacote portátil do editor leva o `node.exe` oficial do Node.js com o `LICENSE` oficial da MESMA versão em `node/LICENSE` (cópia versionada em `packages/editor/launcher/licenses/`; sem ela o empacotador falha).',
    '- Avisos gerados no build (W15): `LICENSES.txt` na raiz de todo site publicado (o player: o MIT do VNbobo + fflate e Workbox), `app/web/THIRD_PARTY.txt` (o editor), `app/THIRD_PARTY.txt` (o servidor do portátil e o índice) e `app/node_modules/THIRD_PARTY.txt` (sharp, libvips e fontes); os arquivos de licença de cada pacote copiado vão junto.',
    '',
    '## Avisos',
    '',
  ];
  for (const n of LICENSE_NOTES) {
    const hit = pkgs.filter((p) => n.match.test(p.name));
    if (hit.length)
      lines.push(
        `- ${hit
          .map((p) => `\`${p.name}\``)
          .slice(0, 3)
          .join(', ')}${hit.length > 3 ? ` e mais ${hit.length - 3}` : ''}: ${n.note}`,
      );
  }
  const unknown = pkgs.filter((p) => p.license.startsWith('('));
  if (unknown.length)
    lines.push(
      `- Sem licença declarada no pacote (conferir à mão): ${unknown.map((p) => `\`${p.name}@${p.version}\``).join(', ')}.`,
    );
  for (const [title, list] of [
    ['Pacotes de execução', runtime],
    ['Pacotes só de desenvolvimento', dev],
  ] as const) {
    lines.push('', `## ${title}`);
    for (const [license, ps] of group(list)) {
      lines.push('', `### ${license} (${ps.length})`, '');
      for (const p of ps) lines.push(`- \`${p.name}\` ${p.version}${p.optional ? ' (opcional)' : ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Gera e grava. */
export function writeThirdParty(root: string, out: string): { packages: number; runtime: number; dev: number } {
  const pkgs = readLockPackages(root);
  const lockSha = sha256Hex(readFileSync(join(root, 'package-lock.json')));
  writeFileSync(out, renderThirdParty(pkgs, lockSha));
  return { packages: pkgs.length, runtime: pkgs.filter((p) => !p.dev).length, dev: pkgs.filter((p) => p.dev).length };
}
