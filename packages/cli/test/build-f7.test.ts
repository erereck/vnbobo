/**
 * F7 B1 marco 1 — o build da publicação com 1 clique (docs/PLANO_F7.md "B1"; F7_DESENHO §2, §10): `publish.json`
 * (leitor mínimo), pedaços com hash no nome, retenção ancorada na versão PUBLICADA, "Esconder dos buscadores", `import`
 * fora do site publicado, `danglingRefs: 'warning'` e `checkPublishable` com `patches/editor.json`. Projetos
 * SINTÉTICOS (`f7-world.ts`); dados reais em `build-f7-real.test.ts`.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  type BuildManifest,
  type ImportReport,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import * as deploy from '@vnbobo/deploy';
import { CANARY_TOKEN } from '@vnbobo/deploy/testing';
import {
  CACHE_NAME_RE,
  PUBLISH_CONFIG,
  checkPublishable,
  describeNeutralized,
  neutralizeDanglingRefs,
  readPublishSettings,
} from '../src/config.ts';
import {
  HASHED_CHUNK_RE,
  buildCommand,
  buildSite,
  chunkHash,
  deployKitFiles,
  headTags,
  originalFileNames,
  publishGuide,
  publishedCopyPath,
  readPublishedCopies,
  sectionCacheDir,
  type BuildResult,
} from '../src/commands/build.ts';
import {
  NOW,
  bigSection,
  capture,
  cleanupRoots,
  editSlideText,
  listAll,
  makeWorld,
  readJson,
  writePublishJson,
  type World,
} from './f7-world.ts';

afterAll(cleanupRoots);

const build = (w: World, extra: Parameters<typeof buildSite>[1] = {}): Promise<BuildResult> =>
  buildSite('minimal', { paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir, ...extra });

const gameOf = (r: BuildResult): string => join(r.outDir, 'game');
const chunksOf = (r: BuildResult): string[] => Object.values(r.manifest.sections).flat();

/** O que o `@vnbobo/deploy` grava no "No ar ✓": a cópia do `build.json` publicado (pela regra PÚBLICA do caminho). */
function registerPublished(w: World, r: BuildResult, target = 'gh'): string {
  const file = join(w.cacheDir, ...deploy.publishedCopyRelPath(r.manifest.projectId, target).split('/'));
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync(join(gameOf(r), 'build.json'), file);
  return file;
}

const retainedOf = (r: BuildResult): string[] =>
  readJson<{ files: string[] }>(join(gameOf(r), PUBLISH_CONFIG.retainedFile)).files;

const GOOD_PUBLISH = {
  version: 1,
  default: 'gh',
  hideFromSearch: true,
  targets: [
    {
      id: 'gh',
      kind: 'github-pages',
      account: 'github:fulano-teste/jogo',
      owner: 'fulano-teste',
      repo: 'jogo',
      branch: 'main',
      mode: 'branch',
      history: 'current-only',
      siteUrl: 'https://fulano-teste.github.io/jogo/',
    },
    {
      id: 'cf',
      kind: 'cloudflare-workers',
      account: `cloudflare:${'a'.repeat(32)}`,
      script: 'jogo',
      siteUrl: 'https://jogo.fulano.workers.dev/',
    },
    { id: 'zip', kind: 'zip' },
  ],
};

describe('contrato com o @vnbobo/deploy (nomes de arquivo e disposição do cache)', () => {
  it('publish.json, retained.json, sections/ e published/ são os mesmos nomes', () => {
    expect(PUBLISH_CONFIG.file).toBe(deploy.PUBLISH_FILE_NAME);
    expect(`game/${PUBLISH_CONFIG.retainedFile}`).toBe(deploy.RETAINED_FILE);
    expect(PUBLISH_CONFIG.sectionCacheDir).toBe(deploy.CACHE_SECTIONS_DIR);
    expect(PUBLISH_CONFIG.publishedCacheDir).toBe(deploy.CACHE_PUBLISHED_DIR);
    expect(publishedCopyPath('C:\\cache', 'minimal', 'gh')).toBe(
      join('C:\\cache', ...deploy.publishedCopyRelPath('minimal', 'gh').split('/')),
    );
    expect(sectionCacheDir('C:\\cache', 'minimal')).toBe(join('C:\\cache', deploy.CACHE_SECTIONS_DIR, 'minimal'));
  });

  it('marco 2: o build lê pelo validatePublishFile do D1 (mesmo siteUrl e hideFromSearch; o arquivo validado em file)', () => {
    const v = deploy.validatePublishFile(GOOD_PUBLISH);
    expect(v.ok).toBe(true);
    const w = makeWorld();
    writePublishJson(w.dir, GOOD_PUBLISH);
    const s = readPublishSettings(w.dir);
    if (!v.ok) throw new Error('validação');
    expect(s.hideFromSearch).toBe(v.value.hideFromSearch);
    expect(s.siteUrl).toBe(v.value.targets.find((t) => t.id === v.value.default)?.siteUrl);
    expect(s.notes).toEqual([]);
    expect(s.file).toEqual(v.value);
  });
});

describe('publish.json — leitura no build (dado NÃO confiável)', () => {
  it('sem arquivo: sem endereço, buscadores escondidos (padrão LIGADO), nada a avisar', () => {
    const w = makeWorld();
    expect(readPublishSettings(w.dir)).toEqual({ found: false, hideFromSearch: true, notes: [] });
  });

  it('default × alvo pedido; alvo inexistente; endereço inválido; hideFromSearch', () => {
    const w = makeWorld();
    writePublishJson(w.dir, GOOD_PUBLISH);
    expect(readPublishSettings(w.dir)).toMatchObject({ target: 'gh', siteUrl: 'https://fulano-teste.github.io/jogo/' });
    expect(readPublishSettings(w.dir, 'cf')).toMatchObject({
      target: 'cf',
      siteUrl: 'https://jogo.fulano.workers.dev/',
    });
    const zip = readPublishSettings(w.dir, 'zip');
    expect(zip.target).toBe('zip');
    expect(zip.siteUrl).toBeUndefined();
    const none = readPublishSettings(w.dir, 'vc');
    expect(none.siteUrl).toBeUndefined();
    expect(none.notes.join()).toMatch(/alvo "vc" não existe/);
    writePublishJson(w.dir, {
      ...GOOD_PUBLISH,
      hideFromSearch: false,
      targets: [{ ...GOOD_PUBLISH.targets[0], siteUrl: 'http://inseguro.exemplo.com/' }],
    });
    // marco 2: um alvo inválido invalida o ARQUIVO (validatePublishFile) — o padrão seguro: sem endereço, ESCONDIDO
    const bad = readPublishSettings(w.dir);
    expect(bad.found).toBe(false);
    expect(bad.hideFromSearch).toBe(true);
    expect(bad.siteUrl).toBeUndefined();
    expect(bad.file).toBeUndefined();
    expect(bad.notes.join()).toContain('publish.json inválido — ignorado');
    expect(bad.notes.join()).toContain('$.targets[0].siteUrl: endereço do site precisa começar com https://');
    // campo desconhecido: aviso (o resto vale)
    writePublishJson(w.dir, { ...GOOD_PUBLISH, novidade: 1 });
    const warn = readPublishSettings(w.dir);
    expect(warn.siteUrl).toBe('https://fulano-teste.github.io/jogo/');
    expect(warn.notes.join()).toMatch(/campo desconhecido/);
  });

  it('JSON ilegível, formato errado, campo do tipo errado → padrão + nota; nunca lança', () => {
    const w = makeWorld();
    for (const text of [
      '{ quebrado',
      '[1,2]',
      '"texto"',
      JSON.stringify({ version: 9, hideFromSearch: 'sim', default: 3 }),
    ]) {
      writePublishJson(w.dir, text);
      const s = readPublishSettings(w.dir);
      expect(s.hideFromSearch, text).toBe(true);
      expect(s.siteUrl, text).toBeUndefined();
      expect(s.notes.length, text).toBeGreaterThan(0);
    }
  });

  it('as notas NUNCA ecoam valor do arquivo — nem um token colado por engano (canário do D1)', () => {
    const w = makeWorld();
    const secret = CANARY_TOKEN;
    writePublishJson(w.dir, {
      version: 1,
      default: secret,
      hideFromSearch: secret,
      token: secret,
      targets: [
        { id: secret, siteUrl: secret },
        { id: 'gh', siteUrl: `https://${secret}.exemplo.com/?${secret}` },
      ],
    });
    for (const target of [undefined, 'gh', secret]) {
      const s = readPublishSettings(w.dir, target);
      const all = s.notes.join('\n');
      expect(all).not.toContain(secret);
      expect(all).not.toContain(secret.slice(0, 20));
      expect(all).toMatch(/parece um token/);
      expect(all).toMatch(/cofre do Windows/);
      expect(s.siteUrl).toBeUndefined();
    }
  });
});

describe('build com o publish.json: endereço lembrado, buscadores, kit, PUBLICAR.md', { timeout: 120_000 }, () => {
  it('og:image/og:url ABSOLUTOS com o siteUrl do default; meta robots; X-Robots-Tag no _headers e no vercel.json', async () => {
    const w = makeWorld();
    writePublishJson(w.dir, GOOD_PUBLISH);
    const r = await build(w);
    expect(r.siteUrl).toBe('https://fulano-teste.github.io/jogo/');
    expect(r.siteUrlFrom).toBe('publish.json');
    expect(r.hideFromSearch).toBe(true);
    const html = readFileSync(join(r.outDir, 'index.html'), 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex,nofollow" />');
    expect(html).toContain('<meta property="og:url" content="https://fulano-teste.github.io/jogo/" />');
    expect(readFileSync(join(r.outDir, '_headers'), 'utf8')).toContain('/*\n  X-Robots-Tag: noindex, nofollow');
    const vercel = readJson<{ headers: { source: string; headers: { key: string; value: string }[] }[] }>(
      join(r.outDir, 'vercel.json'),
    );
    expect(vercel.headers.find((h) => h.source === '/(.*)')?.headers).toEqual([
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ]);
    const guide = readFileSync(join(r.outDir, 'PUBLICAR.md'), 'utf8');
    expect(guide).toContain('LEMBRADO no `publish.json`');
    expect(guide).toMatch(/escondido dos buscadores/);
    // o publish.json NUNCA vai para o site
    expect(listAll(r.outDir).some((f) => f.endsWith('publish.json'))).toBe(false);
    // alvo pedido: o endereço DELE
    const cf = await build(w, { publishTarget: 'cf' });
    expect(cf.siteUrl).toBe('https://jogo.fulano.workers.dev/');
  });

  it('precedência: --site-url > VNBOBO_SITE_URL > publish.json > CNAME; o terminal diz de onde veio', async () => {
    const w = makeWorld();
    writePublishJson(w.dir, GOOD_PUBLISH);
    const opt = await build(w, { siteUrl: 'https://opcao.exemplo.com/' });
    expect([opt.siteUrl, opt.siteUrlFrom]).toEqual(['https://opcao.exemplo.com/', 'option']);
    const prev = process.env['VNBOBO_SITE_URL'];
    process.env['VNBOBO_SITE_URL'] = 'https://variavel.exemplo.com/';
    try {
      const env = await build(w);
      expect([env.siteUrl, env.siteUrlFrom]).toEqual(['https://variavel.exemplo.com/', 'env']);
    } finally {
      if (prev === undefined) delete process.env['VNBOBO_SITE_URL'];
      else process.env['VNBOBO_SITE_URL'] = prev;
    }
    rmSync(join(w.dir, 'publish.json'));
    writeFileSync(join(w.paths.dist, 'minimal', 'CNAME'), 'jogos.exemplo.com\n');
    const cname = await build(w);
    expect([cname.siteUrl, cname.siteUrlFrom]).toEqual(['https://jogos.exemplo.com/', 'cname']);
    const io = capture();
    writePublishJson(w.dir, GOOD_PUBLISH);
    rmSync(join(w.paths.dist, 'minimal', 'CNAME'));
    expect(
      await buildCommand('minimal', io, { paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir }),
    ).toBe(0);
    expect(io.text()).toContain('https://fulano-teste.github.io/jogo/ (lembrado no publish.json)');
    expect(io.text()).toMatch(/buscadores: escondido/);
  });

  it('hideFromSearch false: sem meta robots nem X-Robots-Tag; ligar de novo REESCREVE o kit (o outro padrão não é "do autor")', async () => {
    const w = makeWorld();
    writePublishJson(w.dir, { ...GOOD_PUBLISH, hideFromSearch: false });
    const off = await build(w);
    expect(off.hideFromSearch).toBe(false);
    expect(readFileSync(join(off.outDir, 'index.html'), 'utf8')).not.toContain('name="robots"');
    expect(readFileSync(join(off.outDir, '_headers'), 'utf8')).not.toContain('X-Robots-Tag');
    expect(readFileSync(join(off.outDir, 'vercel.json'), 'utf8')).not.toContain('X-Robots-Tag');
    expect(readFileSync(join(off.outDir, 'PUBLICAR.md'), 'utf8')).toMatch(/NÃO está escondido/);
    writePublishJson(w.dir, GOOD_PUBLISH);
    const on = await build(w);
    expect(on.notes.join()).not.toMatch(/kit de publicação: .* mantido/);
    expect(readFileSync(join(on.outDir, '_headers'), 'utf8')).toContain('X-Robots-Tag');
    expect(readFileSync(join(on.outDir, 'vercel.json'), 'utf8')).toContain('X-Robots-Tag');
    // kit PERSONALIZADO pelo autor continua dele (com nota)
    writeFileSync(join(on.outDir, '_headers'), '/*\n  X-Meu: 1\n');
    const mine = await build(w);
    expect(readFileSync(join(mine.outDir, '_headers'), 'utf8')).toBe('/*\n  X-Meu: 1\n');
    expect(mine.notes.join()).toMatch(/_headers diferente\(s\) do padrão — mantido/);
    // opção explícita vence o arquivo
    const forced = await build(w, { hideFromSearch: false });
    expect(readFileSync(join(forced.outDir, 'index.html'), 'utf8')).not.toContain('name="robots"');
  });

  it('kit: o _headers/vercel.json da versão anterior (antes da F7) é padrão antigo e é atualizado', async () => {
    const w = makeWorld();
    const first = await build(w);
    // o kit EXATO gravado pela versão de antes da F7 (texto do código da engine; os sites de local/ têm estes md5)
    const md5 = (t: string): string => createHash('md5').update(t).digest('hex');
    const cache = (source: string, value: string): unknown => ({ source, headers: [{ key: 'Cache-Control', value }] });
    const year = 'public, max-age=31536000, immutable';
    const oldHeaders = [
      '# Cabeçalhos de cache (Cloudflare Pages / Netlify). Nomes com hash são imutáveis; fonts.css',
      '# (nome fixo, muda quando o conjunto de fontes muda) sempre revalida.',
      ...['/assets/*', '/game/media/*'].flatMap((p) => [p, `  Cache-Control: ${year}`]),
      '/game/fonts/*.woff2',
      '  Cache-Control: public, max-age=86400',
      '/game/fonts/fonts.css',
      '  Cache-Control: no-cache',
      '/sw.js',
      '  Cache-Control: no-cache',
      '',
    ].join('\n');
    const oldVercel = `${JSON.stringify(
      {
        $schema: 'https://openapi.vercel.sh/vercel.json',
        headers: [
          cache('/assets/(.*)', year),
          cache('/game/media/(.*)', year),
          cache('/game/fonts/(.*\\.woff2)', 'public, max-age=86400'),
          cache('/game/fonts/fonts.css', 'no-cache'),
          cache('/sw.js', 'no-cache'),
        ],
      },
      null,
      2,
    )}\n`;
    expect(md5(oldHeaders)).toBe('f1163b22924839b5d90e5f2d1e501b39');
    expect(md5(oldVercel)).toBe('aa6d5d5e2ac8243c9d81c433f4a33379');
    writeFileSync(join(first.outDir, '_headers'), oldHeaders);
    writeFileSync(join(first.outDir, 'vercel.json'), oldVercel);
    const again = await build(w);
    // padrão ANTIGO (não é do autor) → trocado pelo de agora, com o X-Robots-Tag e o cache dos pedaços
    expect(readFileSync(join(again.outDir, '_headers'), 'utf8')).toBe(deployKitFiles()['_headers']);
    expect(readFileSync(join(again.outDir, 'vercel.json'), 'utf8')).toBe(deployKitFiles()['vercel.json']);
    expect(again.notes.join()).not.toMatch(/diferente\(s\) do padrão/);
    // e um texto parecido, mas EDITADO pelo autor, fica (md5 não confere)
    writeFileSync(join(again.outDir, '_headers'), `${oldHeaders}# meu\n`);
    const mine = await build(w);
    expect(readFileSync(join(mine.outDir, '_headers'), 'utf8')).toBe(`${oldHeaders}# meu\n`);
  });

  it('headTags/publishGuide/deployKitFiles: as opções', () => {
    const p = readJson<Project>(join(makeWorld().dir, 'project.json'));
    expect(headTags(p, undefined, undefined)).not.toContain('robots');
    expect(headTags(p, undefined, undefined, { hideFromSearch: true })).toMatch(
      /^<meta name="robots" content="noindex,nofollow" \/>/,
    );
    const kit = deployKitFiles();
    expect(kit['_headers']).toContain('X-Robots-Tag'); // padrão LIGADO
    expect(kit['_headers']).toContain('/game/chapters/*\n  Cache-Control: public, max-age=31536000, immutable');
    for (const f of ['build.json', 'project.json', 'retained.json'])
      expect(kit['_headers']).toContain(`/game/${f}\n  Cache-Control: no-cache`);
    const guide = publishGuide(p, 'minimal', undefined);
    expect(guide).toMatch(/nome FIXO/);
    expect(guide).toMatch(/game\/retained\.json/);
    expect(guide).not.toMatch(/pedaços das seções \(`game\/chapters\/…`\) têm nome FIXO/);
  });
});

describe('pedaços com hash no nome + retenção da versão PUBLICADA', { timeout: 180_000 }, () => {
  it('o nome é o hash do conteúdo PUBLICADO; o manifesto lista os nomes; mesmo conteúdo = mesmo nome', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const a = await build(w);
    expect(validateBuildManifest(a.manifest).ok).toBe(true);
    const files = chunksOf(a);
    expect(files).toHaveLength(3);
    for (const f of files) {
      const m = HASHED_CHUNK_RE.exec(f);
      expect(m, f).not.toBeNull();
      const bytes = readFileSync(join(gameOf(a), f));
      expect(chunkHash(bytes)).toBe(m![1]);
      expect(createHash('sha256').update(bytes).digest('hex').slice(0, 8)).toBe(m![1]);
      expect(validateSectionFile(JSON.parse(bytes.toString('utf8'))).ok).toBe(true);
    }
    const b = await build(w);
    expect(chunksOf(b)).toEqual(files);
    // sem versão publicada: retained.json vazio (sempre gravado — o player não leva 404)
    expect(retainedOf(b)).toEqual([]);
    expect(b.retained).toEqual({ files: [], targets: [], missing: 0 });
  });

  it('mudar 1 slide muda SÓ 1 pedaço (nome novo), o build.json e o retained.json', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const a = await build(w);
    const snap = new Map(listAll(a.outDir).map((f) => [f, readFileSync(join(a.outDir, f))]));
    registerPublished(w, a);
    editSlideText(w.dir, 60, 'fala editada');
    const b = await build(w);
    const after = new Map(listAll(b.outDir).map((f) => [f, readFileSync(join(b.outDir, f))]));
    const changed = [...after.keys()].filter((f) => !snap.has(f) || !snap.get(f)!.equals(after.get(f)!));
    const gone = [...snap.keys()].filter((f) => !after.has(f));
    const newChunk = chunksOf(b).find((f) => !chunksOf(a).includes(f))!;
    expect(chunksOf(b).filter((f) => !chunksOf(a).includes(f))).toHaveLength(1);
    expect(newChunk).toMatch(/main\.1\.[0-9a-f]{8}\.json$/);
    expect(changed.sort()).toEqual(['game/build.json', `game/${newChunk}`, 'game/retained.json'].sort());
    // o pedaço velho continua no site (RETIDO: está no ar), listado no retained.json
    expect(gone).toEqual([]);
    const oldChunk = chunksOf(a).find((f) => f.includes('main.1.'))!;
    expect(retainedOf(b)).toEqual([oldChunk]);
    expect(b.retained).toEqual({ files: [oldChunk], targets: ['gh'], missing: 0 });
  });

  it('N reconstruções SEM publicar mantêm os pedaços da publicada (e só eles); a nova publicada tira os da anterior', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const v1 = await build(w);
    registerPublished(w, v1);
    const published1 = new Set(chunksOf(v1));
    let last = v1;
    for (let n = 1; n <= 4; n++) {
      editSlideText(w.dir, n * 10 + 55, `edição ${n}`); // sempre no pedaço 1 (posições 50–99)
      last = await build(w);
      const site = listAll(gameOf(last)).filter((f) => f.startsWith('chapters/'));
      const expected = new Set([...chunksOf(last), ...[...published1].filter((f) => !chunksOf(last).includes(f))]);
      expect(new Set(site), `reconstrução ${n}`).toEqual(expected);
      expect(retainedOf(last)).toEqual([...published1].filter((f) => !chunksOf(last).includes(f)).sort());
    }
    // nova versão publicada (a última): na reconstrução seguinte os retidos da anterior SAEM
    registerPublished(w, last);
    const next = await build(w);
    expect(retainedOf(next)).toEqual([]);
    const site = listAll(gameOf(next)).filter((f) => f.startsWith('chapters/'));
    expect(site.sort()).toEqual([...chunksOf(next)].sort());
    // e o cache de pedaços continua com os da versão publicada (e os recentes — poda só depois de 1 dia)
    for (const f of chunksOf(last)) expect(existsSync(join(sectionCacheDir(w.cacheDir, 'minimal'), f)), f).toBe(true);
  });

  it('alvo pedido: só a versão publicada DELE; sem alvo: a de todos; cópia ilegível/de outro projeto ignorada', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const v1 = await build(w);
    registerPublished(w, v1, 'gh');
    editSlideText(w.dir, 5, 'versão do cf');
    const v2 = await build(w);
    registerPublished(w, v2, 'cf');
    editSlideText(w.dir, 5, 'versão local');
    const all = await build(w);
    const p0 = (r: BuildResult): string => chunksOf(r).find((f) => f.includes('main.0.'))!;
    expect(retainedOf(all)).toEqual([p0(v1), p0(v2)].sort());
    expect(all.retained.targets).toEqual(['cf', 'gh']);
    const gh = await build(w, { publishTarget: 'gh' });
    expect(retainedOf(gh)).toEqual([p0(v1)]);
    const zip = await build(w, { publishTarget: 'zip' });
    expect(retainedOf(zip)).toEqual([]);
    writeFileSync(publishedCopyPath(w.cacheDir, 'minimal', 'gh'), '{ estragado');
    const bad = await build(w);
    expect(retainedOf(bad)).toEqual([p0(v2)]);
    expect(bad.notes.join()).toMatch(/alvo gh\) ilegível/);
    const other = readJson<BuildManifest>(join(gameOf(v1), 'build.json'));
    writeFileSync(publishedCopyPath(w.cacheDir, 'minimal', 'gh'), JSON.stringify({ ...other, projectId: 'outro' }));
    const foreign = await build(w);
    expect(foreign.notes.join()).toMatch(/é de outro projeto/);
    expect(retainedOf(foreign)).toEqual([p0(v2)]);
    // nomes que não servem de pasta nem são procurados
    expect(readPublishedCopies(w.cacheDir, 'minimal', '../fora')).toEqual([]);
    expect(CACHE_NAME_RE.test('..')).toBe(false);
    expect(await build(w, { publishTarget: '../fora' }).then((r) => r.notes.join())).toMatch(/nome inválido/);
  });

  it('cache sem o pedaço (outro PC) ou estragado → não retém, conta em missing e avisa; nunca derruba o build', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const v1 = await build(w);
    registerPublished(w, v1);
    const cache = sectionCacheDir(w.cacheDir, 'minimal');
    const [c0, c1] = chunksOf(v1);
    rmSync(join(cache, c0!));
    writeFileSync(join(cache, c1!), '{"estragado":true}');
    editSlideText(w.dir, 5, 'a');
    editSlideText(w.dir, 55, 'b');
    const r = await build(w);
    expect(r.retained.missing).toBe(2);
    expect(retainedOf(r)).toEqual([]);
    expect(r.notes.join()).toMatch(/2 pedaço\(s\) da versão publicada não estão no cache deste PC/);
  });

  it('poda do cache: sai o que ninguém cita E tem mais de 1 dia', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const v1 = await build(w);
    const cache = sectionCacheDir(w.cacheDir, 'minimal');
    const old = chunksOf(v1).find((f) => f.includes('main.2.'))!;
    editSlideText(w.dir, 110, 'muda o pedaço 2');
    await build(w);
    expect(existsSync(join(cache, old))).toBe(true); // recente: fica
    const twoDays = (Date.now() - 2 * 24 * 3600_000) / 1000;
    utimesSync(join(cache, old), twoDays, twoDays);
    await build(w);
    expect(existsSync(join(cache, old))).toBe(false);
    // o citado por uma cópia publicada fica, mesmo velho
    const v3 = await build(w);
    registerPublished(w, v3);
    const kept = chunksOf(v3).find((f) => f.includes('main.2.'))!;
    utimesSync(join(cache, kept), twoDays, twoDays);
    editSlideText(w.dir, 110, 'de novo');
    await build(w);
    expect(existsSync(join(cache, kept))).toBe(true);
    expect(statSync(join(cache, kept)).size).toBeGreaterThan(0);
  });
});

describe('a versão do conteúdo do site nunca volta (o que a pasta-sombra do editor fazia)', { timeout: 60_000 }, () => {
  it('projeto com contentVersion MENOR que a do site na pasta de saída: publica a do site (nota); maior: a dele', async () => {
    const w = makeWorld();
    const pj = join(w.dir, 'project.json');
    const setVersion = (v: number | undefined): void => {
      const p = readJson<Project>(pj);
      if (v === undefined) delete p.contentVersion;
      else p.contentVersion = v;
      writeFileSync(pj, JSON.stringify(p));
    };
    setVersion(3);
    const a = await build(w);
    expect(readJson<Project>(join(gameOf(a), 'project.json')).contentVersion).toBe(3);
    setVersion(1); // ex.: o projeto voltou de uma cópia velha
    const b = await build(w);
    expect(readJson<Project>(join(gameOf(b), 'project.json')).contentVersion).toBe(3);
    expect(b.notes.join()).toMatch(
      /versão do conteúdo mantida em 3, a do site publicado nesta pasta \(o projeto tinha 1\)/,
    );
    expect(readJson<Project>(pj).contentVersion).toBe(1); // o projeto não muda
    setVersion(undefined);
    expect(readJson<Project>(join(gameOf(await build(w)), 'project.json')).contentVersion).toBe(3);
    setVersion(5);
    const c = await build(w);
    expect(readJson<Project>(join(gameOf(c), 'project.json')).contentVersion).toBe(5);
    expect(c.notes.join()).not.toMatch(/versão do conteúdo mantida/);
    // outra pasta de saída (sem site): sem piso
    const d = await build(w, { out: join(w.paths.dist, 'outra-pasta') });
    expect(readJson<Project>(join(gameOf(d), 'project.json')).contentVersion).toBe(5);
  });
});

describe('project.json publicado sem import; privacidade', { timeout: 60_000 }, () => {
  it('os nomes dos arquivos originais não vão para o site', async () => {
    const w = makeWorld();
    const pj = join(w.dir, 'project.json');
    const p = readJson<Project>(pj);
    p.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ chapter: 'demo', file: 'Segredo do Autor - original.pptm', bytes: 123 }],
    };
    writeFileSync(pj, JSON.stringify(p));
    // a origem de cada SLIDE também leva o nome do original (o importador grava `origin.file`)
    const secFile = join(w.dir, 'chapters/demo/main.json');
    const sec = readJson<SectionFile>(secFile);
    for (const s of sec.slides) if (s.origin) s.origin.file = 'Segredo do Autor - original.pptm';
    writeFileSync(secFile, JSON.stringify(sec));
    expect(sec.slides.filter((s) => s.origin).length).toBeGreaterThan(0);
    const r = await build(w);
    const pub = readJson<Project>(join(gameOf(r), 'project.json'));
    expect(pub.import).toBeUndefined();
    expect(validateProject(pub).ok).toBe(true);
    for (const f of listAll(r.outDir).filter((x) => /\.(json|html|md|js|txt)$/.test(x)))
      expect(readFileSync(join(r.outDir, f), 'utf8'), f).not.toContain('Segredo do Autor');
    // pedaços sem a origem do slide (o resto do slide igual) e válidos
    const chunk = readJson<SectionFile>(join(gameOf(r), chunksOf(r)[0]!));
    expect(validateSectionFile(chunk).ok).toBe(true);
    expect(chunk.slides.every((s) => s.origin === undefined)).toBe(true);
    expect(chunk.slides.map((s) => s.id)).toEqual(sec.slides.map((s) => s.id));
    expect(readJson<Project>(pj).import?.sources[0]?.file).toBe('Segredo do Autor - original.pptm'); // o projeto não muda
    expect(readJson<SectionFile>(secFile).slides[0]?.origin?.file).toBe('Segredo do Autor - original.pptm');
  });

  it('o nome do original no TEXTO publicado recusa o build (varredura); sem extensão de PowerPoint não conta', async () => {
    const w = makeWorld();
    const pj = join(w.dir, 'project.json');
    const p = readJson<Project>(pj);
    p.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ chapter: 'demo', file: 'Segredo do Autor - original.pptm', bytes: 1 }],
    };
    p.title = 'Segredo do Autor - original'; // o nome SEM a extensão pode ser o título: não é vazamento
    writeFileSync(pj, JSON.stringify(p));
    expect(originalFileNames(p, undefined)).toEqual(['Segredo do Autor - original.pptm']);
    expect((await build(w)).notes.join()).not.toMatch(/nome do arquivo original/);
    const secFile = join(w.dir, 'chapters/demo/main.json');
    const sec = readJson<SectionFile>(secFile);
    const btn = sec.slides[0]!.objects[1]!;
    if (btn.kind !== 'shape' || !btn.text) throw new Error('fixture mudou');
    btn.text.paragraphs[0]!.runs[0]!.text = 'abra o Segredo do Autor - original.pptm';
    writeFileSync(secFile, JSON.stringify(sec));
    await expect(build(w)).rejects.toThrow(/dados privados no site gerado/);
    try {
      await build(w);
    } catch (e) {
      expect((e as { issues?: string[] }).issues?.join()).toMatch(/nome do arquivo original \(\.pptm\/\.pptx\)/);
    }
  });
});

describe(
  "danglingRefs: 'warning' (pedido E13 (3)) — o Publicar do editor sem a pasta-sombra",
  { timeout: 60_000 },
  () => {
    /** Botão "Começar" com links quebrados de todos os tipos + capa e redirecionamento penduraados. */
    function withDangling(w: World): void {
      const file = join(w.dir, 'chapters/demo/main.json');
      const sec = readJson<SectionFile>(file);
      const btn = sec.slides[0]!.objects[1]!;
      btn.on = {
        click: [
          { do: 'show', targets: ['demo.s257/5', 'demo.s999/1'] },
          { do: 'randomGoto', slides: ['demo.s257', 'demo.s998'], weights: [1, 3] },
          { do: 'setText', target: 'demo.s999/2', text: 'x' },
          { do: 'goto', slide: 'demo.s999' },
        ],
      };
      writeFileSync(file, JSON.stringify(sec));
      const pj = join(w.dir, 'project.json');
      const p = readJson<Project>(pj);
      p.redirects = { slides: { 'demo.s100': 'demo.s997', 'demo.s101': 'demo.s257' } };
      p.cover = { slide: 'demo.s996' };
      writeFileSync(pj, JSON.stringify(p));
    }

    it('padrão (error): o build RECUSA, a saída nem é tocada', async () => {
      const w = makeWorld();
      withDangling(w);
      await expect(build(w)).rejects.toThrow(/erros de integridade/);
      expect(existsSync(join(w.paths.dist, 'minimal'))).toBe(false);
    });

    it('warning: publica SEM o que aponta para o nada, lista o que saiu (pt-BR) e o projeto não muda', async () => {
      const w = makeWorld();
      withDangling(w);
      const before = readFileSync(join(w.dir, 'chapters/demo/main.json'), 'utf8');
      const r = await build(w, { danglingRefs: 'warning' });
      expect(r.neutralized.map((n) => `${n.what}:${n.target}`).sort()).toEqual(
        [
          'show:demo.s999/1',
          'randomGoto:demo.s998',
          'setText:demo.s999/2',
          'goto:demo.s999',
          'redirects.slides:demo.s997',
          'cover.slide:demo.s996',
        ].sort(),
      );
      expect(r.neutralized.find((n) => n.what === 'goto')).toMatchObject({ slide: 'demo.s256', object: 'demo.s256/3' });
      expect(r.notes.join()).toMatch(/6 link\(s\) quebrado\(s\) fora da versão publicada/);
      expect(describeNeutralized(r.neutralized.find((n) => n.what === 'goto')!)).toBe(
        '"Ir para" → um slide que não existe (demo.s999) — no slide demo.s256',
      );
      expect(describeNeutralized({ what: 'show', target: 'demo.s999/1' })).toMatch(/um objeto/);
      const chunk = readJson<SectionFile>(join(gameOf(r), chunksOf(r)[0]!));
      expect(chunk.slides[0]!.objects[1]!.on?.click).toEqual([
        { do: 'show', targets: ['demo.s257/5'] },
        { do: 'randomGoto', slides: ['demo.s257'], weights: [1] },
      ]);
      const pub = readJson<Project>(join(gameOf(r), 'project.json'));
      expect(pub.redirects).toEqual({ slides: { 'demo.s101': 'demo.s257' } });
      expect(pub.cover?.slide).toBeUndefined();
      expect(readFileSync(join(w.dir, 'chapters/demo/main.json'), 'utf8')).toBe(before);
    });

    it('neutralizeDanglingRefs: nada pendurado = os MESMOS objetos; objetos de layout e aliases contam como existentes', () => {
      const w = makeWorld();
      const p = readJson<Project>(join(w.dir, 'project.json'));
      const sec = readJson<SectionFile>(join(w.dir, 'chapters/demo/main.json'));
      const same = neutralizeDanglingRefs(p, [sec]);
      expect(same.project).toBe(p);
      expect(same.sections[0]).toBe(sec);
      expect(same.items).toEqual([]);
      const s2 = structuredClone(sec);
      s2.slides[1]!.objects[0]!.aliases = ['velho/1'];
      s2.slides[0]!.objects[1]!.on = {
        click: [
          { do: 'show', targets: ['velho/1'] },
          { do: 'hide', targets: [{ identity: 'qualquer' }] },
          { do: 'startModule', module: 'm', checkpoint: 'demo.s404' },
        ],
      };
      const r = neutralizeDanglingRefs(p, [s2]);
      expect(r.items).toEqual([
        { slide: 'demo.s256', object: 'demo.s256/3', what: 'startModule.checkpoint', target: 'demo.s404' },
      ]);
      expect(r.sections[0]!.slides[0]!.objects[1]!.on?.click).toEqual([
        { do: 'show', targets: ['velho/1'] },
        { do: 'hide', targets: [{ identity: 'qualquer' }] },
        { do: 'startModule', module: 'm' },
      ]);
      expect(s2.slides[0]!.objects[1]!.on?.click?.[2]).toMatchObject({ checkpoint: 'demo.s404' }); // cópia
    });

    it('F6: Regras do Capítulo (watches) e HUD inexistente, como o Publicar do editor; Regras do SLIDE pelo passeio', () => {
      const w = makeWorld();
      const p = readJson<Project>(join(w.dir, 'project.json'));
      const sec = readJson<SectionFile>(join(w.dir, 'chapters/demo/main.json'));
      const ch = p.chapters[0]! as unknown as Record<string, unknown>;
      ch['watches'] = [
        {
          id: 'w1',
          vars: ['placar'],
          actions: [
            { do: 'goto', slide: 'demo.s995' },
            { do: 'goto', slide: 'demo.s257' },
          ],
        },
      ];
      ch['hud'] = { slide: 'demo.s994' };
      const slide = sec.slides[1]! as unknown as Record<string, unknown>;
      slide['watches'] = [{ id: 'w2', vars: ['placar'], actions: [{ do: 'show', targets: ['demo.s999/9'] }] }];
      const r = neutralizeDanglingRefs(p, [sec]);
      expect(r.items.map((n) => [n.what, n.target, n.chapter ?? n.slide])).toEqual(
        expect.arrayContaining([
          ['goto', 'demo.s995', 'demo'],
          ['chapter.hud', 'demo.s994', 'demo'],
          ['show', 'demo.s999/9', 'demo.s257'],
        ]),
      );
      expect(r.items).toHaveLength(3);
      const out = r.project.chapters[0]! as unknown as Record<string, unknown>;
      expect(out['watches']).toEqual([{ id: 'w1', vars: ['placar'], actions: [{ do: 'goto', slide: 'demo.s257' }] }]);
      expect(out['hud']).toBeUndefined();
      expect(ch['hud']).toEqual({ slide: 'demo.s994' }); // o original não muda
      const outSlide = r.sections[0]!.slides[1]! as unknown as Record<string, unknown>;
      expect(outSlide['watches']).toEqual([{ id: 'w2', vars: ['placar'], actions: [] }]);
      const goto = r.items.find((n) => n.what === 'goto')!;
      expect(describeNeutralized(goto)).toBe(
        '"Ir para" (Regras do Capítulo demo) → um slide que não existe (demo.s995)',
      );
      expect(describeNeutralized(r.items.find((n) => n.what === 'chapter.hud')!)).toBe(
        'HUD do capítulo → um slide que não existe (demo.s994)',
      );
    });
  },
);

describe('checkPublishable reconhece patches/editor.json (pedido E13 (3))', () => {
  const patch = (...ids: string[]): unknown => ({
    format: 'novelo-patches/1',
    patches: ids.map((id) => ({
      id,
      description: 'x',
      target: { kind: 'slide', id: 'demo.s256' },
      ops: [{ op: 'set', path: '/name', value: 'Novo' }],
    })),
  });
  const report = (applied: string[]): ImportReport =>
    ({
      format: 'novelo-import-report/1',
      projectId: 'minimal',
      generatedAt: '2026-10-12T10:00:00.000Z',
      importerVersion: '0.0.0',
      profile: 'generic',
      durationMs: 1,
      sources: [],
      chapters: [],
      warnings: [],
      macros: [],
      unresolved: [],
      fonts: [],
      weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
      patches: applied.map((id) => ({ id, status: 'applied' as const })),
    }) as ImportReport;

  it('só patches do editor não aplicados → publica (conta em editorPatches); outro não aplicado → recusa', async () => {
    const w = makeWorld();
    mkdirSync(join(w.dir, 'patches'));
    mkdirSync(join(w.dir, 'import'));
    writeFileSync(join(w.dir, 'patches', 'editor.json'), JSON.stringify(patch('editor-1', 'editor-2')));
    writeFileSync(join(w.dir, 'import', 'report.json'), JSON.stringify(report([])));
    const p = readJson<Project>(join(w.dir, 'project.json'));
    const ok = checkPublishable(w.dir, 'minimal', p, w.paths);
    expect(ok.blockers).toEqual([]);
    expect(ok.editorPatches).toBe(2);
    const r = await build(w);
    expect(r.publish.editorPatches).toBe(2);
    writeFileSync(join(w.dir, 'patches', 'decisoes.json'), JSON.stringify(patch('p1', 'p2')));
    writeFileSync(join(w.dir, 'import', 'report.json'), JSON.stringify(report(['p1'])));
    const bad = checkPublishable(w.dir, 'minimal', p, w.paths);
    expect(bad.blockers.map((b) => b.kind)).toEqual(['patches']);
    expect(bad.blockers[0]!.message).toMatch(/^1 de 2 patch/);
    expect(bad.blockers[0]!.details.join()).not.toMatch(/editor-/);
  });
});
