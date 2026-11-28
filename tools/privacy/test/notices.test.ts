/**
 * W15 (AC1, achado de privacidade): os AVISOS DE LICENÇA do que o VNbobo distribui (`src/notices.ts`). Pacotes
 * SINTÉTICOS numa pasta temporária (nada de conteúdo real).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  collectBundleModules,
  LICENSE_FILE_RE,
  licenseBody,
  packageDirOf,
  packageNotices,
  readmeLicenseSection,
  readPackageNotice,
  renderNotices,
} from '../src/notices.ts';
import { isThirdParty } from '../src/sources.ts';

const root = mkdtempSync(join(tmpdir(), 'vnbobo-notices-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function pkg(name: string, files: Record<string, string>, extra: Record<string, unknown> = {}): string {
  const dir = join(root, 'node_modules', ...name.split('/'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', license: 'MIT', ...extra }));
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  return dir;
}

const MIT = (who: string): string => `MIT License\n\nCopyright (c) ${who}\n\nPermission is hereby granted…\n`;

describe('avisos de licença (W15)', () => {
  it('arquivos de licença reconhecidos; README e código não', () => {
    for (const f of ['LICENSE', 'LICENSE.md', 'LICENCE.txt', 'COPYING', 'COPYING.LESSER', 'NOTICE', 'license-MIT'])
      expect(LICENSE_FILE_RE.test(f), f).toBe(true);
    for (const f of ['README.md', 'index.js', 'licenses', 'my-license.txt'])
      expect(LICENSE_FILE_RE.test(f), f).toBe(false);
  });

  it('a pasta do pacote de um módulo do bundle (com escopo, \\0 e ?query); o próprio VNbobo fica de fora', () => {
    expect(packageDirOf('/r/node_modules/react/index.js')).toBe('/r/node_modules/react');
    expect(packageDirOf('\0C:\\r\\node_modules\\@a\\b\\dist\\x.js?commonjs-proxy')).toBe('C:/r/node_modules/@a/b');
    expect(packageDirOf('/r/node_modules/.pnpm/x/node_modules/y/z.js')).toBe('/r/node_modules/.pnpm/x/node_modules/y');
    expect(packageDirOf('/r/packages/player/src/app.ts')).toBeNull();
    expect(packageDirOf('/r/node_modules/@solo')).toBeNull();
  });

  it('seção de licença do README (até o próximo título do mesmo nível)', () => {
    const md = '# pkg\n\nx\n\n## Licensing\n\nApache…\n\n| Library | LGPLv3 |\n\n### detalhe\n\ny\n\n## Outra\n\nz\n';
    expect(readmeLicenseSection(md)).toBe('Apache…\n\n| Library | LGPLv3 |\n\n### detalhe\n\ny');
    expect(readmeLicenseSection('# pkg\n\nsem seção\n')).toBeNull();
  });

  it('o aviso de um pacote: arquivos de licença e, se citam terceiros/LGPL, a seção do README', () => {
    const a = readPackageNotice(pkg('alfa', { LICENSE: MIT('Alfa'), 'README.md': '# alfa\n## License\nMIT\n' }));
    expect(a.texts.map((t) => t.file)).toEqual(['LICENSE']);
    const nat = readPackageNotice(
      pkg(
        '@img/nativo',
        {
          LICENSE: 'Apache License 2.0\n',
          'README.md':
            '# n\n## Licensing\nApache.\n\nThis software contains third-party libraries:\n| libvips | LGPLv3 |\n',
        },
        { license: 'Apache-2.0 AND LGPL-3.0-or-later' },
      ),
    );
    expect(nat.texts.map((t) => t.file)).toEqual(['LICENSE', 'README.md (seção de licença)']);
    expect(nat.texts[1]?.text).toMatch(/libvips \| LGPLv3/);
    // sem arquivo de licença: a seção do README entra sozinha
    const b = readPackageNotice(pkg('beta', { 'README.md': '# beta\n## License\nISC © Beta\n' }, { license: 'ISC' }));
    expect(b.texts).toEqual([{ file: 'README.md (seção de licença)', text: 'ISC © Beta' }]);
  });

  it('textos iguais a menos da 1ª linha com o nome do pacote (os do Fluent UI) saem UMA vez, com todos os nomes', () => {
    pkg('@ui/um', { LICENSE: `@ui/um\n\n${MIT('Empresa')}` });
    pkg('@ui/dois', { LICENSE: `@ui/dois\n\n${MIT('Empresa')}` });
    pkg('gama', { LICENSE: MIT('Gama') });
    pkg('sem-licenca', {}, { license: 'BSD-2-Clause' });
    expect(licenseBody('@ui/um', `@ui/um\n\n${MIT('Empresa')}`)).toBe(MIT('Empresa').trim());
    expect(licenseBody('outro', MIT('X'))).toBe(MIT('X'));
    const ids = [
      join(root, 'node_modules', '@ui', 'um', 'index.js'),
      join(root, 'node_modules', '@ui', 'dois', 'lib', 'a.js'),
      join(root, 'node_modules', 'gama', 'g.js'),
      join(root, 'node_modules', 'gama', 'h.js'),
      join(root, 'packages', 'player', 'src', 'app.ts'),
    ];
    const list = packageNotices(ids, [join(root, 'node_modules', 'sem-licenca')]);
    expect(list.map((p) => p.name)).toEqual(['@ui/dois', '@ui/um', 'gama', 'sem-licenca']);
    const text = renderNotices(list, {
      header: ['Cabeçalho.'],
      before: [{ heading: 'VNbobo — MIT', text: MIT('Erick (EriLab)') }],
      after: [{ heading: 'LGPL', text: 'GNU LESSER GENERAL PUBLIC LICENSE' }],
    });
    expect(text.startsWith('Cabeçalho.\n')).toBe(true);
    expect(text).toMatch(/@ui\/dois 1\.0\.0, @ui\/um 1\.0\.0 — MIT/);
    expect(text.match(/Copyright \(c\) Empresa/g)).toHaveLength(1);
    expect(text).toMatch(/Sem arquivo de licença[\s\S]*- sem-licenca 1\.0\.0 \(BSD-2-Clause\)/);
    expect(text.indexOf('VNbobo — MIT')).toBeLessThan(text.indexOf('Pacotes de terceiros incluídos (4)'));
    expect(text.trimEnd().endsWith('GNU LESSER GENERAL PUBLIC LICENSE')).toBe(true);
    // determinístico
    expect(renderNotices(packageNotices([...ids].reverse()), { header: [] })).toBe(
      renderNotices(packageNotices(ids), { header: [] }),
    );
  });

  it('collectBundleModules junta os módulos dos chunks (não dos assets)', () => {
    const into = new Set<string>();
    collectBundleModules(
      { a: { type: 'chunk', moduleIds: ['x', 'y'] }, b: { type: 'asset' }, c: { type: 'chunk', modules: { z: {} } } },
      into,
    );
    expect([...into]).toEqual(['x', 'y', 'z']);
  });

  it('os avisos gerados contam como terceiros na varredura (copyright/e-mail dos autores dos pacotes)', () => {
    for (const p of [
      'LICENSES.txt',
      'app/THIRD_PARTY.txt',
      'app/web/THIRD_PARTY.txt',
      'app/node_modules/THIRD_PARTY.txt',
      'VNbobo/node/LICENSE',
      'packages/editor/launcher/licenses/node-v26.7.0-LICENSE.txt',
      'game/fonts/LICENSES.txt',
    ])
      expect(isThirdParty(p), p).toBe(true);
    for (const p of ['LICENSE', 'docs/LICENSES.md', 'app/server.mjs', 'launcher/licenses.ts'])
      expect(isThirdParty(p), p).toBe(false);
  });
});
