// @vitest-environment node
/**
 * "Arquivo › Atualizar do roteiro" (F8.03c), o lado do SERVIDOR: a rota `/__vnbobo/screenplay/…` e o núcleo
 * `updateFromScreenplay`. Roteiro SINTÉTICO (inventado: ANA numa sala; imagens geradas por código) numa pasta
 * temporária FORA do repositório.
 *
 * - atualizar pelo editor = gerar pela CLI (`vnbobo roteiro <pasta> --dir <projeto>`): os MESMOS bytes do
 *   `project.json`, dos capítulos, da marca e do `editor.json`, partindo do mesmo projeto com o mesmo ajuste do editor;
 * - o ajuste de posição feito no editor (gravado nos ajustes guardados) sobrevive; a fala nova do `.vnr` aparece;
 * - recusas sem gravar nada: migração concluída, mudança fora do gerador (a da CLI sem `--force`, sem o conselho de
 *   `--force`), roteiro com erro (arquivo:linha), projeto não gerado, pasta errada, a trava (`.roteiro.lock` de outra
 *   integração e duas atualizações ao mesmo tempo);
 * - a rota: guarda de gravação (403), status com a pasta achada ao lado do projeto e depois a lembrada.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '@vnbobo/cli';
import { acquireFolderLock, MARK_FILE } from '@vnbobo/cli/screenplay';
import { SCREENPLAY_MARK_FILE } from '../dev/project-server.ts';
import { createScreenplayRoute, foldersFile, updateFromScreenplay } from '../dev/screenplay-route.ts';
import { startLauncher, type RunningLauncher } from '../launcher/server.ts';
import { parseStatus, parseUpdateReply, refusalText, type ScreenplayRefusalCode } from '../src/screenplay/protocol.ts';

/** Porta própria desta tarefa (F8.03c: 6410–6419). */
const PORT = 6411;

const root = mkdtempSync(join(tmpdir(), 'vnbobo-f803c-'));
const folder = join(root, 'roteiro');
const cache = join(root, 'cache');
const quiet = { out: (): void => undefined, err: (): void => undefined };

const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

async function png(path: string, w: number, h: number, seed: number, alpha: boolean): Promise<void> {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = (i * seed) % 251;
    px[i * 4 + 1] = (i >> 3) % 253;
    px[i * 4 + 2] = (seed * 40) % 256;
    px[i * 4 + 3] = alpha && i % w < w / 4 ? 0 : 255;
  }
  mkdirSync(join(path, '..'), { recursive: true });
  await sharp(px, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toFile(path);
}

const SCENE =
  '@cena sala\n@fundo fundo_sala\n@entra ANA expr=neutra em=esquerda\nANA: Bom dia.\nANA: Tudo certo por aqui.\n';

/** O roteiro sintético: 1 capítulo, 1 cena, ANA com um retrato. */
async function makeScreenplay(): Promise<void> {
  await png(join(folder, 'imagens', 'fundo_sala.png'), 192, 108, 3, false);
  await png(join(folder, 'imagens', 'ana_neutra.png'), 80, 160, 5, true);
  const img = (f: string): string => sha(readFileSync(join(folder, f)));
  writeFileSync(
    join(folder, 'roteiro.json'),
    JSON.stringify({
      _leia: 'Roteiro SINTÉTICO do teste da F8.03c (inventado).',
      projeto: { id: 'teste-editor', titulo: 'Teste do editor' },
      capitulos: [{ id: 'cap1', titulo: 'Um', cenas: ['cap1/sala.vnr'] }],
    }),
  );
  writeFileSync(
    join(folder, 'elenco.json'),
    JSON.stringify({
      personagens: { ANA: { nome: 'Ana', cor: '#C8A2C8', lado: 'left', sprites: { neutra: 'ana_neutra' } } },
    }),
  );
  writeFileSync(
    join(folder, 'catalogo.json'),
    JSON.stringify({
      formato: 'catalogo/0',
      imagens: {
        fundo_sala: {
          arquivo: 'imagens/fundo_sala.png',
          largura: 192,
          altura: 108,
          alfa: false,
          sha256: img('imagens/fundo_sala.png'),
        },
        ana_neutra: {
          arquivo: 'imagens/ana_neutra.png',
          largura: 80,
          altura: 160,
          alfa: true,
          sha256: img('imagens/ana_neutra.png'),
        },
      },
    }),
  );
  mkdirSync(join(folder, 'cap1'), { recursive: true });
  writeFileSync(join(folder, 'cap1', 'sala.vnr'), SCENE);
}

async function cli(dir: string): Promise<number> {
  return main(['roteiro', folder, '--dir', dir, '--cache', cache], quiet);
}

/** Todos os arquivos de uma pasta (relativos, `/`) → SHA-256. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[relative(dir, p).split('\\').join('/')] = sha(readFileSync(p));
    }
  };
  walk(dir);
  return out;
}

type Obj = { id: string; name: string; x: number };
type Sec = { slides: { id: string; objects: Obj[] }[] };
const secFile = (dir: string): string => join(dir, 'chapters', 'cap1', 'sala.json');
const readSec = (dir: string): Sec => JSON.parse(readFileSync(secFile(dir), 'utf8')) as Sec;
const anaOf = (s: Sec): Obj => s.slides[0]!.objects.find((o) => o.name === 'Ana')!;

/** O que o editor grava ao arrastar a ANA "em migração": a seção com o x novo + o ajuste em `patches/editor.json`. */
function editorMovesAna(dir: string, x: number): void {
  const s = readSec(dir);
  const ana = anaOf(s);
  for (const sl of s.slides) for (const o of sl.objects) if (o.id === ana.id) o.x = x;
  writeFileSync(secFile(dir), `${JSON.stringify(s, null, 2)}\n`);
  mkdirSync(join(dir, 'patches'), { recursive: true });
  writeFileSync(
    join(dir, 'patches', 'editor.json'),
    `${JSON.stringify(
      {
        format: 'novelo-patches/1',
        patches: [
          {
            id: `editor:object:${ana.id}`,
            description: 'ajuste do editor',
            target: { kind: 'object', id: ana.id },
            ops: [{ op: 'set', path: '/x', value: x }],
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
}

const projects = join(root, 'projetos');
let n = 0;
/** Um projeto gerado pela CLI, novo, em `projetos/<nome>`. */
async function generated(name = `p${++n}`): Promise<string> {
  const dir = join(projects, name);
  expect(await cli(dir)).toBe(0);
  return dir;
}

beforeAll(async () => {
  await makeScreenplay();
  mkdirSync(projects, { recursive: true });
  // a integração grava os travamentos de IDs (`<cena>.ids.json`) na pasta do roteiro, como o autor faz: com eles, a
  // fala EDITADA no mesmo lugar mantém o ID (ROTEIRO §8) — e o ajuste do editor nela sobrevive
  const integrated = ['roteiro', folder, '--dir', join(root, 'integrado'), '--cache', cache, '--integrar'];
  expect(await main(integrated, quiet)).toBe(0);
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('atualizar pelo editor = gerar pela CLI', { timeout: 120_000 }, () => {
  it('mesmos bytes (project.json, capítulos, marca, editor.json, imagens); a posição do editor sobrevive; a fala nova aparece', async () => {
    const a = await generated('igual-editor');
    editorMovesAna(a, 123.5);
    const b = join(projects, 'igual-cli');
    cpSync(a, b, { recursive: true });
    expect(tree(b)).toEqual(tree(a));
    const vnr = join(folder, 'cap1', 'sala.vnr');
    writeFileSync(vnr, SCENE.replace('ANA: Bom dia.', 'ANA: Boa tarde, que surpresa!'));
    try {
      const t0 = performance.now();
      const r = await updateFromScreenplay({ projectDir: a, folder, cache });
      const editorMs = performance.now() - t0;
      expect(r.ok, JSON.stringify(r)).toBe(true);
      const t1 = performance.now();
      expect(await cli(b)).toBe(0);
      const cliMs = performance.now() - t1;
      const ta = tree(a);
      const tb = tree(b);
      expect(Object.keys(ta).sort()).toEqual(Object.keys(tb).sort());
      expect(ta).toEqual(tb);
      expect(Object.keys(ta)).toEqual(
        expect.arrayContaining(['project.json', 'chapters/cap1/sala.json', '.vnbobo-roteiro.json', 'editor.json']),
      );
      const s = readSec(a);
      expect(anaOf(s).x).toBe(123.5);
      expect(JSON.stringify(s)).toContain('Boa tarde, que surpresa!');
      expect(JSON.stringify(s)).not.toContain('Bom dia.');
      if (!r.ok) return;
      expect(r.patches).toEqual({ applied: 1, total: 1 });
      expect(r.written).toContain('chapters/cap1/sala.json');
      expect(r.verify.errors).toBe(0);
      console.log(
        `F8.03c medida: atualizar pelo editor ${Math.round(editorMs)} ms (núcleo ${r.ms} ms) × CLI ${Math.round(cliMs)} ms; ` +
          `${Object.keys(ta).length} arquivos iguais byte a byte`,
      );
    } finally {
      writeFileSync(vnr, SCENE);
    }
  });

  it('sem mudança no roteiro: nada regravado, mesmos bytes', async () => {
    const a = await generated();
    editorMovesAna(a, 77);
    const before = tree(a);
    // a 1ª só anota na marca os ajustes guardados de agora (o projeto e os capítulos não mudam)
    const r = await updateFromScreenplay({ projectDir: a, folder, cache });
    expect(r.ok && r.written).toEqual(['.vnbobo-roteiro.json']);
    const after = tree(a);
    expect({ ...after, '.vnbobo-roteiro.json': '' }).toEqual({ ...before, '.vnbobo-roteiro.json': '' });
    const r2 = await updateFromScreenplay({ projectDir: a, folder, cache });
    expect(r2.ok && r2.written).toEqual([]);
    expect(tree(a)).toEqual(after);
  });
});

describe('recusas (nada gravado)', { timeout: 120_000 }, () => {
  const refused = async (
    dir: string,
    code: ScreenplayRefusalCode,
    extra: Partial<Parameters<typeof updateFromScreenplay>[0]> = {},
  ) => {
    const before = tree(dir);
    const r = await updateFromScreenplay({ projectDir: dir, folder, cache, ...extra });
    expect(r.ok ? 'ok' : r.code, JSON.stringify(r)).toBe(code);
    expect(tree(dir)).toEqual(before);
    return r.ok ? [] : r.details;
  };

  it('migração concluída no editor ("owned")', async () => {
    const a = await generated();
    const meta = JSON.parse(readFileSync(join(a, 'editor.json'), 'utf8')) as Record<string, unknown>;
    writeFileSync(
      join(a, 'editor.json'),
      JSON.stringify({ ...meta, state: 'owned', migratedAt: '2026-10-28T00:00:00Z' }),
    );
    await refused(a, 'owned');
  });

  it('mudança fora do gerador e fora dos ajustes guardados (= a CLI sem --force), sem conselho de --force', async () => {
    const a = await generated();
    const s = readSec(a);
    s.slides.pop(); // um slide apagado no disco, sem ajuste guardado: estrutura
    writeFileSync(secFile(a), JSON.stringify(s));
    expect(await cli(a)).toBe(1); // a CLI recusa igual
    const details = await refused(a, 'changed-outside');
    expect(details).toContain('mudou: chapters/cap1/sala.json');
    expect(details.join('\n')).not.toMatch(/--force/);
  });

  it('guarda de estrutura: slide incluído + ajuste e objeto apagado + ajuste → structure-changed (a CLI recusa igual); só ajuste passa', async () => {
    // slide incluído no editor + um ajuste (os ajustes guardados mudam: antes, isso passava calado e o slide sumia)
    const a = await generated();
    const s = readSec(a);
    const last = s.slides.at(-1)!;
    const added = last.id.replace(/\.s[^.]*$/, '.s9999');
    s.slides.push({ ...structuredClone(last), id: added, objects: [] });
    writeFileSync(secFile(a), JSON.stringify(s));
    editorMovesAna(a, 55);
    const b = join(projects, 'estrutura-cli');
    cpSync(a, b, { recursive: true });
    const cliText: string[] = [];
    const io = { out: (l: string) => cliText.push(l), err: (l: string) => cliText.push(l) };
    const before = tree(b);
    expect(await main(['roteiro', folder, '--dir', b, '--cache', cache], io)).toBe(1);
    expect(tree(b)).toEqual(before);
    const details = await refused(a, 'structure-changed');
    expect(details).toContain(`incluído no editor: slide ${added} em chapters/cap1/sala.json`);
    // mesmas linhas da CLI, sem o conselho de --force
    const cliAll = cliText.join('\n');
    for (const d of details) expect(cliAll).toContain(d);
    expect(cliAll).toMatch(/--force/);
    expect(details.join('\n')).not.toMatch(/--force/);
    // objeto apagado no editor + ajuste
    const c = await generated();
    editorMovesAna(c, 66);
    const sc = readSec(c);
    // a ANA ajustada e depois apagada no editor (o roteiro ainda a cria: atualizar a ressuscitaria)
    const victim = anaOf(sc);
    sc.slides[0]!.objects = sc.slides[0]!.objects.filter((o) => o.id !== victim.id);
    writeFileSync(secFile(c), JSON.stringify(sc));
    expect(await refused(c, 'structure-changed')).toContain(
      `apagado no editor: objeto ${victim.id} em chapters/cap1/sala.json`,
    );
    // só o ajuste (o caso de sempre): atualiza
    const d = await generated();
    editorMovesAna(d, 77.5);
    const r = await updateFromScreenplay({ projectDir: d, folder, cache });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(anaOf(readSec(d)).x).toBe(77.5);
  });

  it('roteiro com erro: os erros com arquivo:linha', async () => {
    const a = await generated();
    const vnr = join(folder, 'cap1', 'sala.vnr');
    writeFileSync(vnr, `${SCENE}isto não é uma linha válida\n`);
    try {
      const details = await refused(a, 'compile');
      expect(details.join('\n')).toMatch(/cap1\/sala\.vnr:6:\d+: erro/);
    } finally {
      writeFileSync(vnr, SCENE);
    }
  });

  it('projeto que não foi gerado pelo roteiro; pasta errada', async () => {
    const plain = join(projects, 'comum');
    mkdirSync(plain, { recursive: true });
    writeFileSync(join(plain, 'project.json'), '{}');
    await refused(plain, 'not-generated');
    const a = await generated();
    expect(await refused(a, 'folder', { folder: 'relativo/roteiro' })).toEqual([
      'não é um caminho completo: relativo/roteiro',
    ]);
    await refused(a, 'folder', { folder: join(root, 'nao-existe') });
    await refused(a, 'folder', { folder: a });
    await refused(a, 'folder', { folder: cache });
  });

  it('a trava: integração da CLI rodando (.roteiro.lock) → busy com quem gera; duas atualizações juntas → uma busy', async () => {
    const a = await generated();
    const release = await acquireFolderLock(folder, { agent: 'agente-de-teste', waitMs: 0 });
    try {
      const t0 = performance.now();
      const details = await refused(a, 'busy', { lockWaitMs: 300 });
      expect(performance.now() - t0).toBeLessThan(10_000);
      expect(details.join('\n')).toContain('agente agente-de-teste');
    } finally {
      release();
    }
    editorMovesAna(a, 10);
    const [r1, r2] = await Promise.all([
      updateFromScreenplay({ projectDir: a, folder, cache }),
      updateFromScreenplay({ projectDir: a, folder, cache }),
    ]);
    const codes = [r1, r2].map((r) => (r.ok ? 'ok' : r.code)).sort();
    expect(codes).toEqual(['busy', 'ok']);
    // a trava da pasta foi solta: a próxima passa
    expect((await updateFromScreenplay({ projectDir: a, folder, cache })).ok).toBe(true);
  });

  it('textos para quem não programa: sem jargão em nenhuma recusa', () => {
    const codes: ScreenplayRefusalCode[] = [
      'not-generated',
      'mark-invalid',
      'owned',
      'changed-outside',
      'structure-changed',
      'other-screenplay',
      'busy',
      'folder',
      'compile',
      'read-only',
      'error',
    ];
    for (const c of codes) {
      const t = refusalText(c);
      expect(`${t.title} ${t.text}`, c).not.toMatch(/patch|SHA-256|--force|\.vnbobo-roteiro|owned|migrating/i);
      expect(`${t.title} ${t.text}`, c).not.toMatch(/\bJSON\b|\bCLI\b|\bID\b/);
    }
  });
});

describe('a rota HTTP', { timeout: 120_000 }, () => {
  let launcher: RunningLauncher;
  let base: string;
  const projDir = join(root, 'servidor');
  beforeAll(async () => {
    mkdirSync(projDir, { recursive: true });
    const dist = join(root, 'dist');
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>VNbobo</title>');
    launcher = await startLauncher({
      dist,
      projectsDir: projDir,
      cacheDir: join(root, 'cache-servidor'),
      port: PORT,
      log: () => undefined,
      routes: [createScreenplayRoute()],
    });
    base = `http://127.0.0.1:${launcher.port}/__vnbobo/screenplay`;
  });
  afterAll(async () => launcher?.close());

  const EDITOR = { 'X-VNbobo-Editor': '1', 'Content-Type': 'application/json' };

  it('status: gerado, em migração, pasta achada ao lado (irmã); update sem a guarda → 403; com a guarda atualiza e lembra a pasta', async () => {
    // roteiro e projeto lado a lado (roteiro/ e servidor/<id>): a pasta é achada
    const id = 'gerado';
    const dir = join(projDir, id);
    expect(await cli(dir)).toBe(0);
    const sibling = join(projDir, 'meu-roteiro');
    cpSync(folder, sibling, { recursive: true });
    const s1 = parseStatus(await (await fetch(`${base}/status/local/${id}`)).json());
    expect(s1).toMatchObject({ generated: true, roteiro: 'teste-editor', state: 'migrating', writable: true });
    expect(s1.folderGuessed).toBe(true);
    expect(s1.folder?.toLowerCase()).toBe(sibling.toLowerCase());
    rmSync(sibling, { recursive: true, force: true });

    const body = JSON.stringify({ folder });
    expect((await fetch(`${base}/update/local/${id}`, { method: 'POST', body })).status).toBe(403);
    expect(
      (
        await fetch(`${base}/update/local/${id}`, {
          method: 'POST',
          body,
          headers: { ...EDITOR, Origin: 'https://exemplo.invalid' },
        })
      ).status,
    ).toBe(403);
    expect((await fetch(`${base}/update/local/${id}`)).status).toBe(405);
    expect((await fetch(`${base}/nada/local/${id}`)).status).toBe(404);
    expect((await fetch(`${base}/status/local/nao-existe`)).status).toBe(404);

    const r = await fetch(`${base}/update/local/${id}`, { method: 'POST', body, headers: EDITOR });
    expect(r.status).toBe(200);
    const reply = parseUpdateReply(await r.json());
    expect(reply.ok).toBe(true);
    const s2 = parseStatus(await (await fetch(`${base}/status/local/${id}`)).json());
    expect(s2.folder?.toLowerCase()).toBe(folder.toLowerCase());
    expect(s2.folderGuessed).toBe(false);
    // a pasta lembrada fica no cache do computador, nunca no projeto
    expect(statSync(foldersFile(join(root, 'cache-servidor'))).isFile()).toBe(true);
    for (const f of Object.keys(tree(dir))) expect(readFileSync(join(dir, f)).toString('latin1')).not.toContain(root);

    const bad = await fetch(`${base}/update/local/${id}`, {
      method: 'POST',
      body: JSON.stringify({ folder: 'x' }),
      headers: EDITOR,
    });
    expect(bad.status).toBe(200);
    expect(parseUpdateReply(await bad.json())).toMatchObject({ ok: false, code: 'folder' });
  });

  it('a lista de projetos marca o GERADO do roteiro (generated) — plantão, pedido 2 da F8.03c', async () => {
    expect(SCREENPLAY_MARK_FILE).toBe(MARK_FILE);
    const id = 'gerado-lista';
    expect(await cli(join(projDir, id))).toBe(0);
    mkdirSync(join(projDir, 'nao-gerado'), { recursive: true });
    cpSync(join(projDir, id, 'project.json'), join(projDir, 'nao-gerado', 'project.json'));
    cpSync(join(projDir, id, 'chapters'), join(projDir, 'nao-gerado', 'chapters'), { recursive: true });
    const list = (await (await fetch(`http://127.0.0.1:${launcher.port}/__vnbobo/api/projects`)).json()) as {
      id: string;
      generated?: boolean;
    }[];
    expect(list.find((p) => p.id === id)?.generated).toBe(true);
    const plain = list.find((p) => p.id === 'nao-gerado');
    expect(plain).toBeTruthy();
    expect(plain?.generated).toBeUndefined();
  });
});
