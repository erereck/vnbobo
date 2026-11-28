// @vitest-environment node
/**
 * W19 — o rename "Novelo" → "VNbobo" (decisão #23 do Erick): o que JÁ está no disco do amigo continua funcionando.
 * - o pacote portátil que se atualizou de antes do rename (só com `Novelo.cmd` na raiz) ganha o `VNbobo.cmd` — o MESMO
 *   laço — e o `Novelo.cmd` fica intacto;
 * - "Voltar à versão anterior" para uma versão de antes do rename: a página pergunta o status também pela rota antiga;
 * - os arquivos de tipos gerados antes (`scripts/novelo.d.ts`) são reconhecidos como gerados (o editor os apaga ao
 *   regravar os tipos; um arquivo do autor com o mesmo nome, sem o cabeçalho, nunca).
 * (As rotas e o cabeçalho antigos, a pasta de projetos e a identidade do lançador: `dev-server-launcher.test.ts`; os
 * scripts com `novelo`/`novelo/kit`: `code-pure.test.ts`, `scripts-route.test.ts` e a CLI.)
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { runLauncher } from '../launcher/main.ts';
import { chooseProjectsDir, documentsDir, hasProjectFolders } from '../launcher/portable.ts';
import { VERSIONS_DIR } from '../launcher/update/config.ts';
import {
  APP_README_REL,
  ensureLauncherCmd,
  GUIDE_FILE,
  GUIDE_RENAME_MARK,
  isGeneratedReadme,
  isLegacyGuide,
  LAUNCHER_CMD,
  LEGACY_LAUNCHER_CMD,
  README_FILE,
  readmeText,
  refreshRootDocs,
  vnboboCmd,
} from '../launcher/update/package-files.ts';
import { createRelease } from '../launcher/update/release-core.ts';
import { ephemeralKeys } from '../launcher/testing/keys.ts';
import { syntheticStage } from '../launcher/testing/synthetic.ts';
import { generatedTypeFiles, isGeneratedTypesText, TYPES_FILE } from '../src/code/dts.ts';
import { ignoredFolderAdvice, type IgnoredDevFolder } from '../src/io/dev-source.ts';
import { createUpdateClient, LEGACY_UPDATE_BASE } from '../src/update/client.ts';
import { isAuthorScript, isGeneratedTypesFile, LEGACY_TYPES_FILES } from '../src/code/paths.ts';

const BOM = String.fromCharCode(0xfeff);

const temps: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'vnbobo-w19-'));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

describe('W19 — pacote portátil atualizado de antes do rename', () => {
  it('só com Novelo.cmd → ganha o VNbobo.cmd (o mesmo laço); o Novelo.cmd fica igual; a 2ª vez não regrava', () => {
    const root = temp();
    const old = '@echo off\r\nrem Novelo: o laço de antes\r\n';
    writeFileSync(join(root, LEGACY_LAUNCHER_CMD), old);
    expect(ensureLauncherCmd({ root })).toBe('created');
    expect(readFileSync(join(root, LAUNCHER_CMD), 'utf8')).toBe(vnboboCmd());
    expect(readFileSync(join(root, LEGACY_LAUNCHER_CMD), 'utf8')).toBe(old);
    writeFileSync(join(root, LAUNCHER_CMD), 'mexido pela pessoa');
    expect(ensureLauncherCmd({ root })).toBe('present');
    expect(readFileSync(join(root, LAUNCHER_CMD), 'utf8')).toBe('mexido pela pessoa');
  });

  it('pasta que não deixa gravar → "failed" (a abertura nunca cai por isso)', () => {
    expect(ensureLauncherCmd({ root: join(temp(), 'nao', 'existe', '\0') })).toBe('failed');
  });

  it('o VNbobo.cmd novo só tem ASCII e CRLF (o console antigo troca os acentos)', () => {
    const cmd = vnboboCmd();
    expect(/^[\x20-\x7e\r\n]*$/.test(cmd)).toBe(true);
    expect(cmd.split('\r\n').length).toBeGreaterThan(10);
  });
});

describe('W19 — "Voltar à versão anterior" para uma versão de antes do rename', () => {
  it('o status pela rota nova; o servidor antigo (só /__novelo/…) responde a página do editor → pergunta pela antiga', async () => {
    const seen: string[] = [];
    const status = { mode: 'portable', version: '0.9.0' };
    const oldServer: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      return url.startsWith('/__novelo/update/status')
        ? new Response(JSON.stringify(status), { headers: { 'content-type': 'application/json' } })
        : new Response('<!doctype html><title>Novelo</title>', { headers: { 'content-type': 'text/html' } });
    };
    expect(LEGACY_UPDATE_BASE).toBe('/__novelo/update');
    expect(await createUpdateClient(oldServer).status()).toMatchObject(status);
    expect(seen).toEqual(['/__vnbobo/update/status', '/__novelo/update/status']);
    // gravação NUNCA pela rota antiga
    seen.length = 0;
    expect(await createUpdateClient(oldServer).apply()).toBeNull();
    expect(seen).toEqual(['/__vnbobo/update/apply']);
    // o servidor novo responde na hora (nada de 2º pedido)
    seen.length = 0;
    const newServer: typeof fetch = async (input) => {
      seen.push(String(input));
      return new Response(JSON.stringify({ mode: 'portable', version: '0.10.0' }), {
        headers: { 'content-type': 'application/json' },
      });
    };
    expect((await createUpdateClient(newServer).status())?.version).toBe('0.10.0');
    expect(seen).toEqual(['/__vnbobo/update/status']);
  });
});

describe('W19 — tipos gerados antes do rename', () => {
  it('os de antes (novelo.d.ts, novelo-kit.d.ts) contam como gerados, não como script do autor', () => {
    expect(LEGACY_TYPES_FILES).toEqual(['scripts/novelo.d.ts', 'scripts/novelo-kit.d.ts']);
    for (const p of LEGACY_TYPES_FILES) {
      expect(isGeneratedTypesFile(p)).toBe(true);
      expect(isAuthorScript(p)).toBe(false);
    }
    expect(TYPES_FILE).toBe('scripts/vnbobo.d.ts');
  });

  it('isGeneratedTypesText: o cabeçalho de antes e o de agora; texto do autor não', () => {
    const before =
      '// Tipos do Novelo para os scripts deste projeto — gerado pelo editor (Desenvolvedor › Editor de Scripts).\r\n' +
      '// NÃO EDITE: o editor regrava este arquivo quando a versão da engine muda. Versão 12345678.\r\n';
    expect(isGeneratedTypesText(before)).toBe(true);
    expect(isGeneratedTypesText(generatedTypeFiles()[TYPES_FILE] ?? '')).toBe(true);
    expect(isGeneratedTypesText('// meu arquivo\nexport {};\n')).toBe(false);
    expect(isGeneratedTypesText(`\n${before}`)).toBe(false);
  });
});

describe('W19 — LEIA-ME e guia da raiz de um pacote que veio do Novelo (achado da verificação)', () => {
  const OLD_README = `${BOM}NOVELO — editor de jogos (versão portátil)\r\nVersão 0.9.0, gerada em 2026-10-20.\r\n\r\nCOMO ABRIR\r\n  Dê dois cliques em Novelo.cmd.\r\n`;
  const OLD_GUIDE = `${BOM}# Como usar o Novelo — jogar, criar e publicar\r\n\r\n> Guia sintético.\r\n\r\n## 1. Jogar\r\n`;
  /** A raiz de um pacote Novelo atualizado + a pasta app da versão nova (com o LEIA-ME dela). */
  const updatedFromNovelo = (): { root: string; app: string; readme: string } => {
    const root = temp();
    writeFileSync(join(root, README_FILE), OLD_README);
    writeFileSync(join(root, GUIDE_FILE), OLD_GUIDE);
    writeFileSync(join(root, LEGACY_LAUNCHER_CMD), '@echo off\r\n');
    const app = join(root, VERSIONS_DIR, '0.10.0', 'app');
    mkdirSync(app, { recursive: true });
    const readme = `${BOM}${readmeText('0.10.0', '2026-10-24')}`;
    writeFileSync(join(app, README_FILE), readme);
    return { root, app, readme };
  };

  it('LEIA-ME: o da versão em uso; guia: a nota do nome novo depois do título, o resto igual; 2ª abertura = nada', () => {
    const { root, app, readme } = updatedFromNovelo();
    expect(refreshRootDocs({ root }, app)).toEqual({ readme: 'updated', guide: 'updated' });
    expect(readFileSync(join(root, README_FILE), 'utf8')).toBe(readme);
    const guide = readFileSync(join(root, GUIDE_FILE), 'utf8');
    const lines = guide.split('\r\n');
    expect(lines[0]).toBe(`${BOM}# Como usar o Novelo — jogar, criar e publicar`);
    expect(lines[1]).toBe('');
    expect(lines[2]).toContain(GUIDE_RENAME_MARK);
    expect(guide).toMatch(/VNbobo\.cmd/);
    expect(guide).toMatch(/Documentos\\Novelo/);
    // o guia antigo continua inteiro, depois da nota
    expect(guide.endsWith(OLD_GUIDE.slice(OLD_GUIDE.indexOf('\r\n') + 2))).toBe(true);
    expect(guide.split(GUIDE_RENAME_MARK).length).toBe(2);
    expect(refreshRootDocs({ root }, app)).toEqual({ readme: 'same', guide: 'same' });
    expect(readFileSync(join(root, GUIDE_FILE), 'utf8')).toBe(guide);
    // o Novelo.cmd não é tocado
    expect(readFileSync(join(root, LEGACY_LAUNCHER_CMD), 'utf8')).toBe('@echo off\r\n');
  });

  it('arquivo da pessoa com o mesmo nome fica; versão sem o LEIA-ME na parte app (anterior) → nada muda', () => {
    const { root, app } = updatedFromNovelo();
    writeFileSync(join(root, README_FILE), 'minhas anotações');
    writeFileSync(join(root, GUIDE_FILE), 'meu guia');
    expect(refreshRootDocs({ root }, app)).toEqual({ readme: 'kept', guide: 'kept' });
    expect(readFileSync(join(root, README_FILE), 'utf8')).toBe('minhas anotações');
    expect(readFileSync(join(root, GUIDE_FILE), 'utf8')).toBe('meu guia');
    const old = updatedFromNovelo();
    rmSync(join(old.app, README_FILE));
    expect(refreshRootDocs({ root: old.root }, old.app).readme).toBe('none');
    expect(readFileSync(join(old.root, README_FILE), 'utf8')).toBe(OLD_README);
    // o guia do VNbobo (zip novo) fica como está; sem guia, nada
    writeFileSync(join(old.root, GUIDE_FILE), `${BOM}# Como usar o VNbobo — jogar, criar e publicar\r\n`);
    expect(refreshRootDocs({ root: old.root }, old.app).guide).toBe('same');
    rmSync(join(old.root, GUIDE_FILE));
    expect(refreshRootDocs({ root: old.root }, old.app).guide).toBe('none');
    // LEIA-ME apagado pela pessoa: volta o da versão
    rmSync(join(root, README_FILE));
    expect(refreshRootDocs({ root }, app).readme).toBe('updated');
    expect(existsSync(join(root, README_FILE))).toBe(true);
  });

  it('LEIA-ME novo: VNbobo, o Novelo.cmd, Documentos\\Novelo e o zip novo sobre o Novelo antigo sem apagar os jogos', () => {
    const t = readmeText('0.10.0', '2026-10-24');
    expect(isGeneratedReadme(t)).toBe(true);
    expect(isGeneratedReadme(OLD_README)).toBe(true);
    expect(isGeneratedReadme('VNbobo — editor de jogos (versão portátil)\r\nGerado em 2026-10-24.\r\n')).toBe(true);
    expect(isGeneratedReadme('minhas anotações')).toBe(false);
    expect(isLegacyGuide(OLD_GUIDE)).toBe(true);
    expect(isLegacyGuide(`${BOM}# Como usar o VNbobo`)).toBe(false);
    expect(t).not.toMatch(/VNbobo antigo/);
    expect(t).toMatch(/Novelo\.cmd/);
    expect(t).toMatch(/Documentos\\Novelo/);
    expect(t).toMatch(/descompacte este zip em qualquer pasta/);
    expect(t).toMatch(/NÃO apague a Documentos\\Novelo/);
  });

  it('a versão leva o LEIA-ME DENTRO da parte app (os mesmos bytes da raiz do zip); o guia não (meta da parte)', async () => {
    const work = temp();
    const stage = syntheticStage({ dir: work });
    const keys = ephemeralKeys();
    const pkg = join(work, 'pacote');
    const r = await createRelease({
      stage,
      version: '0.10.0',
      date: '2026-10-24',
      manifestUrls: [],
      mirrors: ['https://exemplo.invalid/0.10.0/'],
      keys: keys.trusted,
      notes: [],
      needles: [],
      signer: () => keys.active,
      out: join(work, 'saida'),
      packageDir: pkg,
    });
    const inApp = readFileSync(join(pkg, VERSIONS_DIR, '0.10.0', ...APP_README_REL.split('/')));
    expect(inApp.equals(readFileSync(join(pkg, README_FILE)))).toBe(true);
    expect(inApp.toString('utf8')).toBe(`${BOM}${readmeText('0.10.0', '2026-10-24')}`);
    expect(existsSync(join(pkg, VERSIONS_DIR, '0.10.0', 'app', GUIDE_FILE))).toBe(false);
    expect(existsSync(join(pkg, GUIDE_FILE))).toBe(true);
    // a abertura do pacote novo: nada a trocar
    expect(refreshRootDocs({ root: pkg }, join(pkg, VERSIONS_DIR, '0.10.0', 'app')).readme).toBe('same');
    expect(r.parts.app.entries).toBeGreaterThan(0);
  });
});

describe('W19 — Documentos\\VNbobo e Documentos\\Novelo (achado da verificação)', () => {
  const docs = documentsDir();
  const now = join(docs, 'VNbobo');
  const before = join(docs, 'Novelo');
  const pick = (exist: string[], games: string[]) =>
    chooseProjectsDir(
      process.env,
      (p) => exist.includes(p),
      (p) => games.includes(p),
    );

  it('só a antiga → a antiga; nenhuma → a nova; a nova VAZIA e a antiga com jogos → a antiga; as duas com jogos → a nova + aviso', () => {
    expect(pick([before], [before])).toEqual({ dir: before, legacyWithGames: null });
    expect(pick([before], [])).toEqual({ dir: before, legacyWithGames: null });
    expect(pick([], [])).toEqual({ dir: now, legacyWithGames: null });
    expect(pick([now], [now])).toEqual({ dir: now, legacyWithGames: null });
    expect(pick([now, before], [before])).toEqual({ dir: before, legacyWithGames: null });
    expect(pick([now, before], [now])).toEqual({ dir: now, legacyWithGames: null });
    expect(pick([now, before], [])).toEqual({ dir: now, legacyWithGames: null });
    expect(pick([now, before], [now, before])).toEqual({ dir: now, legacyWithGames: before });
  });

  it('hasProjectFolders: só pasta com project.json logo abaixo (pasta oculta e pasta sem projeto não contam)', () => {
    const d = temp();
    expect(hasProjectFolders(join(d, 'nao-existe'))).toBe(false);
    mkdirSync(join(d, 'vazia'));
    mkdirSync(join(d, '.oculta'));
    writeFileSync(join(d, '.oculta', 'project.json'), '{}');
    expect(hasProjectFolders(d)).toBe(false);
    mkdirSync(join(d, 'jogo'));
    writeFileSync(join(d, 'jogo', 'project.json'), '{}');
    expect(hasProjectFolders(d)).toBe(true);
  });

  it('as duas com jogos: a janela preta avisa e a tela Abrir lista os da antiga (mover); com --projects, nada', async () => {
    const root = temp();
    const dist = join(root, 'dist');
    mkdirSync(dist);
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>VNbobo</title>');
    const vnbobo = join(root, 'Documentos', 'VNbobo');
    const novelo = join(root, 'Documentos', 'Novelo');
    const project = (dir: string, id: string, title: string): void => {
      mkdirSync(join(dir, id), { recursive: true });
      writeFileSync(join(dir, id, 'project.json'), JSON.stringify({ title, chapters: [] }));
    };
    project(vnbobo, 'aventura', 'Aventura nova');
    project(novelo, 'aventura', 'Aventura de antes');
    project(novelo, 'outro', 'Outro');
    project(novelo, 'Meu Jogo', 'Meu Jogo');
    project(novelo, '.oculto', 'Oculto');
    mkdirSync(join(novelo, 'sem-projeto'));
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m?: unknown) => void logs.push(String(m)));
    const defaults = { dist, projectsDir: vnbobo, legacyProjectsDir: novelo, cacheDir: join(root, 'cache') };
    try {
      const r = await runLauncher(defaults, ['--port', '0', '--no-open']);
      try {
        const base = `http://127.0.0.1:${r.port}/__vnbobo/api/projects`;
        expect(logs.join('\n')).toContain(`Também há jogos em ${novelo}`);
        const list = (await (await fetch(base)).json()) as { id: string }[];
        expect(list.map((p) => p.id)).toEqual(['aventura']);
        const ignored = (await (await fetch(`${base}/ignored`)).json()) as IgnoredDevFolder[];
        const by = Object.fromEntries(ignored.map((f) => [f.folder, f]));
        expect(Object.keys(by).sort()).toEqual(['Meu Jogo', 'aventura', 'outro']);
        expect(by['aventura']).toMatchObject({
          reason: 'legacy',
          suggestion: 'aventura-2',
          title: 'Aventura de antes',
        });
        expect(by['outro']).toMatchObject({ reason: 'legacy', suggestion: 'outro' });
        expect(by['Meu Jogo']).toMatchObject({ reason: 'legacy', suggestion: 'meu-jogo' });
        const advice = ignoredFolderAdvice(by['aventura']!);
        expect(advice).toMatch(/Documentos\\Novelo/);
        expect(advice).toMatch(/Documentos\\VNbobo/);
        expect(advice).toMatch(/com o nome "aventura-2"/);
        expect(ignoredFolderAdvice(by['outro']!)).not.toMatch(/com o nome/);
      } finally {
        await r.close();
      }
      // com --projects a pasta é a escolhida pela pessoa: sem o aviso e sem a lista da antiga
      logs.length = 0;
      const r2 = await runLauncher(defaults, ['--port', '0', '--no-open', '--projects', vnbobo]);
      try {
        expect(logs.join('\n')).not.toContain('Também há jogos');
        const ignored = (await (await fetch(`http://127.0.0.1:${r2.port}/__vnbobo/api/projects/ignored`)).json()) as [];
        expect(ignored).toEqual([]);
      } finally {
        await r2.close();
      }
    } finally {
      spy.mockRestore();
    }
  });
});
