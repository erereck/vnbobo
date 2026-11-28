/**
 * W15 (AC1, achado de privacidade "major"): os avisos de licença do PACOTE PORTÁTIL (`launcher/licenses.ts` e o filtro
 * do `launcher/package.ts`). O texto do Node.js é o oficial da MESMA versão do `node.exe`; sem ele o empacotador FALHA.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  GNU_LICENSES,
  licenseCopyText,
  NODE_LICENSES,
  nodeLicenseText,
  PORTABLE_NOTICE_FILES,
  portableNoticeProblems,
} from '../launcher/licenses.ts';
import { keepPackageFile } from '../launcher/package.ts';

const LICENSES = join(import.meta.dirname, '..', 'launcher', 'licenses');
const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-licencas-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('licenças do pacote portátil (W15)', () => {
  it('as cópias versionadas batem com o sha256 registrado (LF), e o texto é o oficial', () => {
    for (const c of [...NODE_LICENSES, ...Object.values(GNU_LICENSES)]) {
      const text = licenseCopyText(c);
      expect(createHash('sha256').update(text).digest('hex'), c.file).toBe(c.sha256);
    }
    expect(licenseCopyText(GNU_LICENSES.lgpl3)).toMatch(/GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
    expect(licenseCopyText(GNU_LICENSES.gpl3)).toMatch(/GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/);
    for (const c of NODE_LICENSES)
      expect(licenseCopyText(c).startsWith('Node.js is licensed for use as follows:')).toBe(true);
  });

  it('CRLF (checkout com autocrlf) dá o mesmo sha256; texto mexido ou ausente = erro', () => {
    const c = GNU_LICENSES.lgpl3;
    const dir = join(tmp, 'crlf');
    mkdirSync(dir, { recursive: true });
    const text = readFileSync(join(LICENSES, c.file), 'utf8');
    writeFileSync(join(dir, c.file), text.replace(/\n/g, '\r\n'));
    expect(licenseCopyText(c, dir)).toBe(text.replace(/\r\n/g, '\n'));
    writeFileSync(join(dir, c.file), `${text} `);
    expect(() => licenseCopyText(c, dir)).toThrow(/não é o registrado/);
    expect(() => licenseCopyText({ ...c, file: 'falta.txt' }, dir)).toThrow(/Falta o texto/);
  });

  it('o LICENSE do Node: a cópia da MESMA versão; senão o do lado do node.exe; senão ERRO com o passo a passo', () => {
    const v = NODE_LICENSES[0]!;
    expect(nodeLicenseText(v.version, join(tmp, 'nada', 'node.exe')).from).toBe(`launcher/licenses/${v.file}`);
    const zipNode = join(tmp, 'node-zip');
    mkdirSync(zipNode, { recursive: true });
    writeFileSync(join(zipNode, 'LICENSE'), 'Node.js is licensed for use as follows:\r\n\r\n"""\r\nCopyright…\r\n');
    const beside = nodeLicenseText('v99.0.0', join(zipNode, 'node.exe'));
    expect(beside.from).toBe(join(zipNode, 'LICENSE'));
    expect(beside.text).not.toMatch(/\r/);
    // MSI (nada ao lado) e versão sem cópia: falha, com o que fazer
    expect(() => nodeLicenseText('v99.0.0', join(tmp, 'msi', 'node.exe'))).toThrow(
      /Falta o LICENSE do Node\.js v99\.0\.0[\s\S]*nodejs\.org\/dist\/v99\.0\.0[\s\S]*NODE_LICENSES/,
    );
    // um LICENSE qualquer ao lado não serve
    const other = join(tmp, 'outro');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'LICENSE'), 'MIT License\n');
    expect(() => nodeLicenseText('v99.0.0', join(other, 'node.exe'))).toThrow(/Falta o LICENSE/);
  });

  it('o filtro do copyPackage nunca tira licença nem o README dos @img/* (a tabela da libvips)', () => {
    for (const f of ['LICENSE', 'LICENSE.md', 'COPYING', 'NOTICE.txt', 'lib/LICENSE'])
      expect(keepPackageFile('@img/colour', f), f).toBe(true);
    expect(keepPackageFile('@img/sharp-win32-x64', 'README.md')).toBe(true);
    expect(keepPackageFile('sharp', 'README.md')).toBe(false);
    expect(keepPackageFile('@img/sharp-win32-x64', 'docs/README.md')).toBe(false);
    for (const f of ['lib/index.js.map', 'lib/index.d.ts', 'CHANGELOG.md', 'src/x.cc', 'test/a.js'])
      expect(keepPackageFile('sharp', f), f).toBe(false);
    expect(keepPackageFile('sharp', 'lib/index.js')).toBe(true);
  });

  it('a conferência do pacote montado acusa cada aviso faltando ou incompleto', () => {
    const ok: Record<string, string> = {
      [PORTABLE_NOTICE_FILES.vnbobo]: 'MIT License\n\nCopyright (c) 2026 Erick (EriLab)\n',
      [PORTABLE_NOTICE_FILES.node]: 'Node.js is licensed for use as follows:\n',
      [PORTABLE_NOTICE_FILES.server]: 'índice\n  node\\LICENSE  o Node.js\n',
      [PORTABLE_NOTICE_FILES.nodeModules]:
        '- @img/sharp-win32-x64 0.35.5\nlibvips\nGNU LESSER GENERAL PUBLIC LICENSE\n  Version 3\nGNU GENERAL PUBLIC LICENSE\n  Version 3\n',
      [PORTABLE_NOTICE_FILES.editor]: '- react 19.0.0 (MIT)\n',
      [PORTABLE_NOTICE_FILES.player]: 'Erick (EriLab)\n- fflate 0.8.3 (MIT)\n- workbox-core 7.4.1 (MIT)\n',
    };
    const read =
      (files: Record<string, string>) =>
      (rel: string): string | null =>
        files[rel] ?? null;
    expect(portableNoticeProblems(read(ok))).toEqual([]);
    const { [PORTABLE_NOTICE_FILES.node]: _node, ...semNode } = ok;
    expect(portableNoticeProblems(read(semNode))).toEqual(['falta node/LICENSE']);
    expect(
      portableNoticeProblems(read({ ...ok, [PORTABLE_NOTICE_FILES.nodeModules]: '- @img/sharp-win32-x64\nlibvips\n' })),
    ).toEqual([
      'app/node_modules/THIRD_PARTY.txt sem o texto da LGPL-3.0',
      'app/node_modules/THIRD_PARTY.txt sem o texto da GPL-3.0',
    ]);
    const { [PORTABLE_NOTICE_FILES.player]: _player, ...semPlayer } = ok;
    expect(portableNoticeProblems(read(semPlayer))).toEqual(['falta app/player/LICENSES.txt']);
    expect(portableNoticeProblems(read(semPlayer), { player: false })).toEqual([]);
  });
});
