/**
 * `vnbobo roteiro` (F8.03a, marco C): catálogo com SHA-256 (`--catalogar`), geração no `--dir`, imagens copiadas ou
 * vinculadas e conferidas, "em migração" (patches sobrevivem; `owned` e mudança fora do gerador recusam), escopo com a
 * mescla, cena proposta, `--verificar`, relatórios, determinismo e nenhum caminho absoluto. Roteiro SINTÉTICO numa pasta
 * temporária fora do repositório.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateProject, validateSectionFile, type Project } from '@vnbobo/format';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { checkLinkedAssets } from '../src/screenplay/mark.ts';
import { capture, conformidadeWorld, hashes, makePng, snapshot, tempRoot } from './roteiro-mundo.ts';

const ABS = /[A-Za-z]:\\|[A-Za-z]:\/|\/home\/|\/Users\/|\/tmp\//;

/** O gancho do plantão (Pedido 2) já está nos dois comandos? (o teste pelos comandos liga sozinho quando sim) */
const LINK_HOOK = ['build', 'verify'].every((c) =>
  /LinkedAssets/.test(readFileSync(join(import.meta.dirname, '..', 'src', 'commands', `${c}.ts`), 'utf8')),
);

async function roteiro(args: string[]): Promise<{ code: number; text: string }> {
  const io = capture();
  const code = await main(['roteiro', ...args], io);
  return { code, text: io.text() };
}

const projectOf = (dir: string): Project => JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;

describe('vnbobo roteiro — geração completa', { timeout: 180_000 }, () => {
  let root: string;
  let folder: string;
  let project: string;
  let cache: string;
  beforeAll(async () => {
    root = tempRoot('gerar');
    ({ folder, project } = await conformidadeWorld(root));
    cache = join(root, 'cache');
  }, 120_000);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('--catalogar grava o catálogo (SHA-256, tamanho, alfa, arte útil) e preserva o que era de mão', async () => {
    const r1 = await roteiro([folder, '--catalogar', join(folder, 'imagens'), '--cache', cache]);
    expect(r1.code, r1.text).toBe(0);
    const r2 = await roteiro([folder, '--catalogar', join(folder, 'sons'), '--cache', cache]);
    expect(r2.code, r2.text).toBe(0);
    const cat = JSON.parse(readFileSync(join(folder, 'catalogo.json'), 'utf8')) as {
      imagens: Record<string, Record<string, unknown>>;
    };
    const ana = cat.imagens['ana_casual_neutra'] as Record<string, unknown>;
    expect(ana['sha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(ana['largura']).toBe(200);
    expect(ana['alfa']).toBe(true);
    expect(ana['arteUtil']).toEqual([50, 25, 100, 225]); // a margem transparente achada pelo alfa
    expect(ana['olhos']).toBe(65); // de mão: preservado
    expect((cat.imagens['fundo_biblioteca'] as Record<string, unknown>)['regioes']).toEqual({
      estante: [50, 75, 100, 125],
    });
    expect((cat.imagens['fundo_biblioteca'] as Record<string, unknown>)['luz']).toBe('dia');
    expect(cat.imagens['sino']?.['sha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(cat)).not.toMatch(ABS);
  });

  it('gera o projeto no --dir: válido, Verificar sem erro, imagens conferidas, em migração, marca, sem caminho do PC', async () => {
    const before = snapshot(folder);
    const r = await roteiro([folder, '--dir', project, '--cache', cache, '--relatorio', join(root, 'relatorio')]);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(/Gerado: \d+ slides em 3 capítulo\(s\)/);
    expect(r.text).toContain('Verificar: 0 erro(s)');
    const p = projectOf(project);
    expect(validateProject(p).ok).toBe(true);
    for (const ch of p.chapters)
      for (const s of ch.sections)
        expect(validateSectionFile(JSON.parse(readFileSync(join(project, s.file), 'utf8'))).ok).toBe(true);
    for (const [id, a] of Object.entries(p.assets)) {
      const file = join(project, a.file);
      expect(existsSync(file), a.file).toBe(true);
      expect(id).toMatch(/^[0-9a-f]{16}$/);
    }
    expect(JSON.parse(readFileSync(join(project, 'editor.json'), 'utf8'))).toMatchObject({
      editedBy: 'novelo-editor',
      state: 'migrating',
    });
    const mark = JSON.parse(readFileSync(join(project, '.vnbobo-roteiro.json'), 'utf8')) as {
      roteiro: string;
      arquivos: Record<string, string>;
    };
    expect(mark.roteiro).toBe('conformidade');
    expect(Object.keys(mark.arquivos)).toContain('project.json');
    expect(p.import).toBeUndefined();
    // nenhum caminho do PC no projeto, na marca nem nos relatórios
    for (const f of ['project.json', '.vnbobo-roteiro.json'])
      expect(readFileSync(join(project, f), 'utf8')).not.toMatch(ABS);
    for (const f of ['cenas.csv', 'imagens.json', 'menus.json'])
      expect(readFileSync(join(root, 'relatorio', f), 'utf8')).not.toMatch(ABS);
    expect(r.text).not.toMatch(ABS);
    // a origem nunca muda (hash + data)
    const after = snapshot(folder);
    for (const [k, v] of Object.entries(before)) if (!k.endsWith('.ids.json')) expect(after[k], k).toBe(v);
  });

  it('regenerar sem mudança = mesmos bytes e nada regravado; o cache quente não relê as imagens', async () => {
    const h1 = hashes(snapshot(project));
    const r = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(/; 0 arquivo\(s\) gravado\(s\)/);
    expect(hashes(snapshot(project))).toEqual(h1);
  });

  it('imagem com SHA-256 diferente do catálogo = erro, nada copiado; alias fora do catálogo = erro', async () => {
    const img = join(folder, 'imagens', 'fundo_casa.png');
    const keep = readFileSync(img);
    await makePng(img, 480, 270, 999);
    rmSync(join(project, 'assets'), { recursive: true, force: true });
    const before = snapshot(project);
    const r = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/fundo_casa: imagens\/fundo_casa\.png tem SHA-256 .* o catálogo diz/);
    expect(snapshot(project)).toEqual(before);
    writeFileSync(img, keep);
    const vnr = join(folder, 'cap1', 'recado.vnr');
    const text = readFileSync(vnr, 'utf8');
    writeFileSync(vnr, text.replace('@fundo fundo_casa', '@fundo fundo_inexistente'));
    const r2 = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(r2.code).toBe(1);
    expect(r2.text).toMatch(
      /cap1\/recado\.vnr:5:\d+: erro \[roteiro\.catalogo\] alias fora do catálogo: fundo_inexistente/,
    );
    writeFileSync(vnr, text);
    const ok = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(ok.code, ok.text).toBe(0);
  });

  it('em migração: ajustes do editor (patches/editor.json) sobrevivem a 3 regenerações — objeto do slide-base e sobrescrita (F5) de um slide vinculado', async () => {
    type Sec = {
      slides: {
        id: string;
        inherits?: unknown;
        overrides?: Record<string, Record<string, unknown>>;
        objects: { id: string; name: string; x: number }[];
      }[];
    };
    const p = projectOf(project);
    const sec = p.chapters[0]!.sections[0]!;
    const file = JSON.parse(readFileSync(join(project, sec.file), 'utf8')) as Sec;
    const slide = file.slides[0]!;
    const obj = slide.objects.find((o) => o.name === 'Caio')!;
    // o editor grava a mudança de um slide VINCULADO como um "set" da chave inteira (`/overrides`): campo da F5
    const linked = file.slides.find(
      (s) => s.inherits && s.overrides && Object.values(s.overrides).some((o) => typeof o['x'] === 'number'),
    )!;
    const [key] = Object.entries(linked.overrides!).find(([, o]) => typeof o['x'] === 'number')!;
    const overrides = structuredClone(linked.overrides!);
    overrides[key]!['x'] = 321.25;
    mkdirSync(join(project, 'patches'), { recursive: true });
    writeFileSync(
      join(project, 'patches', 'editor.json'),
      JSON.stringify({
        format: 'novelo-patches/1',
        patches: [
          {
            id: `editor:object:${obj.id}`,
            description: 'ajuste do editor',
            target: { kind: 'object', id: obj.id },
            ops: [{ op: 'set', path: '/x', value: 123.5 }],
          },
          {
            id: `editor:slide:${linked.id}`,
            description: 'ajuste do editor',
            target: { kind: 'slide', id: linked.id },
            ops: [{ op: 'set', path: '/overrides', value: overrides }],
          },
        ],
      }),
    );
    for (let i = 0; i < 3; i++) {
      const r = await roteiro([folder, '--dir', project, '--cache', cache]);
      expect(r.code, r.text).toBe(0);
      expect(r.text).toContain('Patches reaplicados: 2 de 2');
      const now = JSON.parse(readFileSync(join(project, sec.file), 'utf8')) as Sec;
      expect(now.slides[0]!.objects.find((o) => o.id === obj.id)!.x, r.text).toBe(123.5);
      expect(now.slides.find((s) => s.id === linked.id)!.overrides![key]!['x'], r.text).toBe(321.25);
      expect(JSON.stringify(now)).not.toContain('__vnbobo_f5_');
    }
  });

  it('recusa sem --force: arquivo mudado fora do gerador e fora dos patches; projeto "owned" do editor', async () => {
    const p = projectOf(project);
    const f = join(project, p.chapters[1]!.sections[0]!.file);
    const keep = readFileSync(f, 'utf8');
    writeFileSync(f, keep.replace('"hidden": false', '"hidden":  false'));
    const r = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(r.code).toBe(1);
    expect(r.text).toContain('mudaram FORA do gerador');
    expect(r.text).toContain(`mudou: ${p.chapters[1]!.sections[0]!.file}`);
    const forced = await roteiro([folder, '--dir', project, '--cache', cache, '--force']);
    expect(forced.code, forced.text).toBe(0);
    expect(readFileSync(f, 'utf8')).toBe(keep);
    const meta = join(project, 'editor.json');
    const m = readFileSync(meta, 'utf8');
    writeFileSync(meta, m.replace('"migrating"', '"owned"'));
    const owned = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(owned.code).toBe(1);
    expect(owned.text).toContain('assumido pelo EDITOR');
    writeFileSync(meta, m);
  });

  it('--verificar compila, avalia e verifica sem gravar nada (código 0 limpo; ≠ 0 com erro)', async () => {
    const before = snapshot(root);
    const ok = await roteiro([folder, '--verificar', '--cache', cache]);
    expect(ok.code, ok.text).toBe(0);
    expect(ok.text).toContain('nada gravado');
    const vnr = join(folder, 'cap2', 'estacao.vnr');
    const text = readFileSync(vnr, 'utf8');
    writeFileSync(vnr, text.replace('@tremor medio', '@tremor violento'));
    const bad = await roteiro([folder, '--verificar']);
    expect(bad.code).toBe(1);
    expect(bad.text).toMatch(/cap2\/estacao\.vnr:\d+:\d+: erro \[roteiro\.tremor\]/);
    writeFileSync(vnr, text);
    const after = snapshot(root);
    expect(Object.keys(after).filter((k) => !k.startsWith('cache/'))).toEqual(
      Object.keys(before).filter((k) => !k.startsWith('cache/')),
    );
    for (const k of Object.keys(before))
      if (!k.startsWith('cache/') && !k.endsWith('estacao.vnr')) expect(after[k], k).toBe(before[k]);
  });

  it('--proposta: compila e verifica sem gravar no projeto nem no travamento; o relatório traz o pedido de inclusão', async () => {
    const prop = join(root, 'nova.vnr');
    writeFileSync(
      prop,
      '@cena desvio titulo="Um desvio"\n@depois parque\n@fundo fundo_praia\n@entra ANA expr=casual/sorriso em=centro\nANA: Vamos passar na praia antes?\n> O vento estava forte.\n',
    );
    const beforeProject = snapshot(project);
    const beforeFolder = snapshot(folder);
    const r = await roteiro([folder, '--proposta', prop, '--relatorio', join(root, 'proposta')]);
    expect(r.code, r.text).toBe(0);
    expect(snapshot(project)).toEqual(beforeProject);
    expect(snapshot(folder)).toEqual(beforeFolder);
    const pedido = readFileSync(join(root, 'proposta', 'pedido-de-inclusao.md'), 'utf8');
    expect(pedido).toContain('`desvio`');
    expect(pedido).toContain('logo depois de `parque`');
    expect(pedido).toContain('"nova.vnr"');
    expect(readFileSync(join(root, 'proposta', 'cenas.csv'), 'utf8')).toContain('desvio,cap1,3,desvio');
    const sem = join(root, 'sem-depois.vnr');
    writeFileSync(sem, '@cena solta\n> x\n');
    const r2 = await roteiro([folder, '--proposta', sem]);
    expect(r2.code).toBe(1);
    expect(r2.text).toContain('@depois');
  });

  it('escopo: --capitulos mescla sobre a geração anterior e o projeto inteiro valida; sem geração anterior = erro', async () => {
    const vnr = join(folder, 'cap2', 'lembranca.vnr');
    const text = readFileSync(vnr, 'utf8');
    writeFileSync(vnr, text.replace('> Até hoje.', '> Até hoje, e um pouco mais.'));
    const p0 = projectOf(project);
    const cap1File = join(project, p0.chapters[0]!.sections[0]!.file);
    const cap1Before = readFileSync(cap1File, 'utf8');
    const r = await roteiro([folder, '--dir', project, '--cache', cache, '--capitulos', 'cap2']);
    expect(r.code, r.text).toBe(0);
    expect(readFileSync(cap1File, 'utf8')).toBe(cap1Before);
    expect(readFileSync(join(project, p0.chapters[1]!.sections[0]!.file), 'utf8')).toContain(
      'Até hoje, e um pouco mais.',
    );
    expect(validateProject(projectOf(project)).ok).toBe(true);
    writeFileSync(vnr, text);
    const empty = join(root, 'vazio');
    const r2 = await roteiro([folder, '--dir', empty, '--cenas', 'parque']);
    expect(r2.code).toBe(1);
    expect(r2.text).toContain('gere o projeto inteiro primeiro');
    const r3 = await roteiro([folder, '--dir', project, '--cenas', 'naoexiste']);
    expect(r3.code).toBe(2);
  });

  it('um .vnr com erro de sintaxe FORA do escopo não derruba a geração do escopo', async () => {
    const vnr = join(folder, 'cap3', 'estante_b.vnr');
    const text = readFileSync(vnr, 'utf8');
    writeFileSync(vnr, `${text}\nlinha sem tipo nenhum\n`);
    const r = await roteiro([folder, '--dir', project, '--cache', cache, '--cenas', 'parque']);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(/cap3\/estante_b\.vnr:\d+:1: aviso \[sintaxe\.linha\] \(fora do escopo\)/);
    const full = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(full.code).toBe(1);
    writeFileSync(vnr, text);
  });

  it('--vincular: o asset do projeto é o MESMO arquivo da origem; editar a origem no lugar é acusado (checkLinkedAssets)', async () => {
    const linked = join(root, 'projeto-vinculado');
    const r = await roteiro([folder, '--dir', linked, '--cache', cache, '--vincular']);
    expect(r.code, r.text).toBe(0);
    const p = projectOf(linked);
    const a = Object.values(p.assets).find((x) => x.originalName?.startsWith('fundo_parque'))!;
    const src = join(folder, 'imagens', 'fundo_parque.png');
    const sa = statSync(src);
    const sb = statSync(join(linked, a.file));
    expect(sb.ino).toBe(sa.ino);
    expect(checkLinkedAssets(linked)).toEqual([]);
    // editar NO LUGAR a origem (o vínculo divide o arquivo): o build/verify acusam
    const keep = readFileSync(src);
    const tmp = join(root, 'tmp.png');
    await makePng(tmp, 480, 270, 4242);
    writeFileSync(src, readFileSync(tmp));
    const problems = checkLinkedAssets(linked);
    expect(problems.length).toBe(1);
    expect(problems[0]).toContain('a arte de origem mudou: regenere com vnbobo roteiro');
    // o caminho certo: catalogar de novo e regenerar — o vínculo NÃO conta como "mudança fora do gerador"
    const stale = await roteiro([folder, '--dir', linked, '--cache', cache, '--vincular']);
    expect(stale.code).toBe(1);
    expect(stale.text).toMatch(/fundo_parque: imagens\/fundo_parque\.png tem SHA-256 .* o catálogo diz/);
    const cat = await roteiro([folder, '--catalogar', join(folder, 'imagens'), '--cache', cache]);
    expect(cat.code, cat.text).toBe(0);
    expect(cat.text).toContain('1 mudaram');
    const again = await roteiro([folder, '--dir', linked, '--cache', cache, '--vincular']);
    expect(again.code, again.text).toBe(0);
    expect(checkLinkedAssets(linked)).toEqual([]);
    // volta a arte original (e o catálogo)
    writeFileSync(src, keep);
    const back = await roteiro([folder, '--catalogar', join(folder, 'imagens'), '--cache', cache]);
    expect(back.code, back.text).toBe(0);
  });

  // pelos COMANDOS: depende do gancho do plantão (Pedido 2 do CONTRACT: o `build` e o `verify` chamam o
  // checkLinkedAssets antes de ler o projeto). Liga sozinho quando os dois comandos o chamam; até lá, o critério é
  // provado pela função (teste acima).
  it.skipIf(!LINK_HOOK)(
    'pelos comandos: com a origem vinculada editada no lugar, vnbobo verify --dir e vnbobo build --dir saem com erro',
    async () => {
      const linked = join(root, 'projeto-vinculado-cmd');
      const r = await roteiro([folder, '--dir', linked, '--cache', cache, '--vincular']);
      expect(r.code, r.text).toBe(0);
      const io0 = capture();
      expect(await main(['verify', '--dir', linked], io0), io0.text()).toBe(0);
      const src = join(folder, 'imagens', 'fundo_parque.png');
      const keep = readFileSync(src);
      try {
        const tmp = join(root, 'tmp-cmd.png');
        await makePng(tmp, 480, 270, 4343);
        writeFileSync(src, readFileSync(tmp));
        for (const cmd of ['verify', 'build']) {
          const io = capture();
          const code = await main(
            [cmd, '--dir', linked, ...(cmd === 'build' ? ['--out', join(root, 'site')] : [])],
            io,
          );
          expect(code, `${cmd}: ${io.text()}`).toBe(1);
          expect(io.text()).toContain('a arte de origem mudou');
        }
      } finally {
        writeFileSync(src, keep);
      }
    },
  );
});

describe('vnbobo roteiro — sem pipeline externo (só PNGs e um .vnr)', { timeout: 120_000 }, () => {
  let root: string;
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('10 PNGs + um .vnr, sem catálogo, palco, elenco nem roteiro.json → projeto válido com --catalogar + roteiro, 0 edição à mão', async () => {
    root = tempRoot('minimo');
    const folder = join(root, 'meu-jogo');
    const img = join(folder, 'imagens');
    await makePng(join(img, 'fundo_casa.png'), 192, 108, 1);
    await makePng(join(img, 'fundo_rua.png'), 192, 108, 2);
    for (const [i, n] of ['ana_feliz', 'ana_triste', 'ana_brava', 'caio_feliz', 'caio_serio', 'caio_rindo'].entries())
      await makePng(join(img, `${n}.png`), 80 + i * 4, 100, 10 + i, [10 + i * 2, 5, 60, 95]);
    await makePng(join(img, 'ilustracao_um.png'), 192, 108, 30);
    await makePng(join(img, 'estrela.png'), 32, 32, 31, [4, 4, 24, 24]);
    writeFileSync(
      join(folder, 'abertura.vnr'),
      [
        '@cena abertura',
        '@fundo fundo_casa',
        '@entra ANA expr=feliz em=esquerda',
        'ANA: Bom dia!',
        '@entra CAIO expr=serio em=direita',
        'CAIO (rindo): Bom dia, Ana.',
        '@fx estrela em=50%,20% anim=pulsar',
        '@fundo fundo_rua transicao=esmaecer 500',
        'ANA (triste): Vai chover.',
        '@tela ilustracao_um',
        '> Choveu a tarde inteira.',
        '@tela fim',
        'CAIO (feliz): Passou!',
        'ANA (brava): Finalmente.',
      ].join('\n'),
    );
    const c = await roteiro([folder, '--catalogar', img]);
    expect(c.code, c.text).toBe(0);
    expect(c.text).toContain('10 novo(s)');
    const dir = join(root, 'projeto');
    const r = await roteiro([folder, '--dir', dir]);
    expect(r.code, r.text).toBe(0);
    const p = projectOf(dir);
    expect(validateProject(p).ok).toBe(true);
    expect(p.id).toBe('meu-jogo');
    expect(p.chapters.map((x) => x.id)).toEqual(['cap1']);
    expect(p.characters.map((x) => x.name)).toEqual(['ANA', 'CAIO']);
    // editar à mão a linha dos olhos, uma região e uma etiqueta; acrescentar um PNG; catalogar de novo
    const catPath = join(folder, 'catalogo.json');
    const cat = JSON.parse(readFileSync(catPath, 'utf8')) as { imagens: Record<string, Record<string, unknown>> };
    cat.imagens['ana_feliz']!['olhos'] = 22;
    cat.imagens['fundo_casa']!['regioes'] = { porta: [10, 20, 30, 40] };
    cat.imagens['caio_serio']!['etiquetas'] = { figurino: 'listras' };
    writeFileSync(catPath, JSON.stringify(cat, null, 2));
    await makePng(join(img, 'fundo_praia.png'), 192, 108, 40);
    const c2 = await roteiro([folder, '--catalogar', img]);
    expect(c2.code, c2.text).toBe(0);
    expect(c2.text).toContain('1 novo(s)');
    const cat2 = JSON.parse(readFileSync(catPath, 'utf8')) as typeof cat;
    expect(cat2.imagens['ana_feliz']!['olhos']).toBe(22);
    expect(cat2.imagens['fundo_casa']!['regioes']).toEqual({ porta: [10, 20, 30, 40] });
    expect(cat2.imagens['caio_serio']!['etiquetas']).toEqual({ figurino: 'listras' });
    expect(cat2.imagens['fundo_praia']!['sha256']).toMatch(/^[0-9a-f]{64}$/);
    const r2 = await roteiro([folder, '--dir', dir]);
    expect(r2.code, r2.text).toBe(0);
  });

  // correção final da F8.03a (achado do verificador): o compilador recusava toda imagem sem `sha256` (o ID do asset
  // sai dele), contra a F8_DESENHO §3.1 ("SHA-256 no catálogo: conferido quando existe")
  it('catálogo escrito à mão SEM SHA-256: a CLI o calcula da origem — o MESMO projeto que com o --catalogar; o escrito é conferido', async () => {
    const r0 = tempRoot('semsha');
    try {
      const folder = join(r0, 'jogo');
      const img = join(folder, 'imagens');
      await makePng(join(img, 'fundo_casa.png'), 192, 108, 1);
      await makePng(join(img, 'ana_feliz.png'), 80, 100, 10, [10, 5, 60, 95]);
      writeFileSync(
        join(folder, 'abertura.vnr'),
        ['@cena abertura', '@fundo fundo_casa', '@entra ANA expr=feliz em=esquerda', 'ANA: Oi.', ''].join('\n'),
      );
      const c = await roteiro([folder, '--catalogar', img]);
      expect(c.code, c.text).toBe(0);
      const dirA = join(r0, 'com-sha');
      const a = await roteiro([folder, '--dir', dirA]);
      expect(a.code, a.text).toBe(0);
      // o mesmo catálogo, sem nenhum sha256 (como alguém escreveria à mão)
      const catPath = join(folder, 'catalogo.json');
      const cat = JSON.parse(readFileSync(catPath, 'utf8')) as { imagens: Record<string, Record<string, unknown>> };
      const shas: Record<string, unknown> = {};
      for (const [alias, e] of Object.entries(cat.imagens)) {
        shas[alias] = e['sha256'];
        delete e['sha256'];
      }
      const handText = JSON.stringify(cat, null, 2);
      writeFileSync(catPath, handText);
      const dirB = join(r0, 'sem-sha');
      const b = await roteiro([folder, '--dir', dirB]);
      expect(b.code, b.text).toBe(0);
      expect(projectOf(dirB).assets).toEqual(projectOf(dirA).assets); // IDs dos assets = os do SHA-256 calculado
      expect(hashes(snapshot(join(dirB, 'assets')))).toEqual(hashes(snapshot(join(dirA, 'assets'))));
      expect(readFileSync(catPath, 'utf8')).toBe(handText); // gerar não grava o catálogo
      // --verificar também (só lê)
      const v = await roteiro([folder, '--verificar']);
      expect(v.code, v.text).toBe(0);
      // um sha256 ESCRITO é conferido (errado = erro, nada copiado)
      cat.imagens['fundo_casa']!['sha256'] = '0'.repeat(64);
      writeFileSync(catPath, JSON.stringify(cat, null, 2));
      const bad = await roteiro([folder, '--dir', join(r0, 'errado')]);
      expect(bad.code).toBe(1);
      expect(bad.text).toMatch(/fundo_casa: imagens\/fundo_casa\.png tem SHA-256 .* o catálogo diz 000000000000/);
      expect(existsSync(join(r0, 'errado', 'project.json'))).toBe(false);
      expect(Object.values(shas).every((s) => typeof s === 'string')).toBe(true);
    } finally {
      rmSync(r0, { recursive: true, force: true });
    }
  });
});
