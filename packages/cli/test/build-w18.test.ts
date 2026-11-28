/**
 * W18 (2ª caça a bugs pelo uso real — conserto do grupo pipeline, 23/10/2026). Projetos SINTÉTICOS (`f7-world.ts`:
 * a fixture `minimal` copiada para uma raiz temporária, player falso) — nada dos jogos.
 *
 * - MAL-01: o título/descrição do jogo com `$'`, `` $` ``, `$&` ou `$$` corrompia o `index.html` publicado — o
 *   `injectHead` usava `String.replace` com TEXTO de substituição, que interpreta esses padrões (`$'` = o resto do
 *   documento: o `<title>` engolia a página e o site ficava em "Carregando…" para sempre, sem aviso). Agora toda troca
 *   com dado do autor é LITERAL (`replaceLiteral`), também no relatório HTML da CLI.
 * - avancado-01: as ANOTAÇÕES do slide (`Slide.notes`, a aba Anotações) iam em texto aberto nos pedaços publicados.
 *   Agora o `publishReplacer` as tira (`PUBLISH_CONFIG.slideNotes`) e a retenção não mantém no site um pedaço da versão
 *   publicada que ainda as leve (`chunkHasSlideNotes`).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { BuildManifest, ImportReport, Project, SectionFile } from '@vnbobo/format';
import * as deploy from '@vnbobo/deploy';
import { PUBLISH_CONFIG } from '../src/config.ts';
import { indexHtmlCspProblems } from '../src/csp.ts';
import { replaceLiteral } from '../src/html.ts';
import {
  buildSite,
  chunkHash,
  chunkHasSlideNotes,
  headTags,
  injectHead,
  publishReplacer,
  sectionCacheDir,
  type BuildResult,
} from '../src/commands/build.ts';
import { renderCliReportHtml } from '../src/commands/report.ts';
import { NOW, bigSection, cleanupRoots, editSlideText, listAll, makeWorld, readJson, type World } from './f7-world.ts';

afterAll(cleanupRoots);

const build = (w: World, extra: Parameters<typeof buildSite>[1] = {}): Promise<BuildResult> =>
  buildSite('minimal', { paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir, ...extra });

const editProject = (w: World, edit: (p: Project) => void): void => {
  const file = join(w.dir, 'project.json');
  const p = readJson<Project>(file);
  edit(p);
  writeFileSync(file, JSON.stringify(p));
};

const editSection = (w: World, edit: (s: SectionFile) => void): void => {
  const file = join(w.dir, 'chapters/demo/main.json');
  const s = readJson<SectionFile>(file);
  edit(s);
  writeFileSync(file, JSON.stringify(s));
};

/** Os padrões de substituição do `String.replace` (MAL-01). */
const DOLLAR = ["$'", '$`', '$&', '$$', '$1', '$<x>'] as const;

/** O texto como o `<title>` e as metas o levam (`escAttr` do build). */
const attr = (s: string): string =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const titleOf = (html: string): string[] => [...html.matchAll(/<title>([\s\S]*?)<\/title>/g)].map((m) => m[1] ?? '');
const metaOf = (html: string, prop: string): string[] =>
  [...html.matchAll(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`, 'g'))].map((m) => m[1] ?? '');

// prazos como os do `build-f7.test.ts` (builds inteiros; a máquina é compartilhada com os outros grupos)
describe('W18 MAL-01 — $ do título/descrição entra LITERAL no index.html publicado', { timeout: 60_000 }, () => {
  it('replaceLiteral não interpreta nenhum padrão de substituição (o String.replace interpreta)', () => {
    for (const t of DOLLAR) {
      expect(replaceLiteral('a<x>b', '<x>', `[${t}]`)).toBe(`a[${t}]b`);
      expect(replaceLiteral('a<x>b', /<(x)>/, `[${t}]`)).toBe(`a[${t}]b`);
    }
    // o comportamento que causava o achado (documentado): `$'` = o resto depois do trecho achado
    expect('a<x>b'.replace('<x>', "[$']")).toBe('a[b]b');
  });

  it("injectHead: título com $' (e cada padrão) — 1 <title> com o texto exato, o resto do documento intacto", () => {
    const html = readFileSync(join(makeWorld().player, 'index.html'), 'utf8');
    for (const t of DOLLAR) {
      const title = `O Tesouro ${t} do Pirata`;
      const project = { title, description: `Descrição ${t} fim`, chapters: [], locale: 'pt-BR' } as unknown as Project;
      const notes: string[] = [];
      const out = injectHead(html, project, headTags(project, undefined, undefined), notes);
      expect(titleOf(out), t).toEqual([attr(title)]);
      expect(metaOf(out, 'og:title'), t).toEqual([attr(title)]);
      expect(metaOf(out, 'application-name'), t).toEqual([attr(title)]);
      expect(metaOf(out, 'description'), t).toEqual([attr(`Descrição ${t} fim`)]);
      expect(out.match(/<!doctype html>/gi), t).toHaveLength(1);
      expect(out.match(/<script\b/g), t).toHaveLength(1); // só o do player
      expect(out).not.toContain('<!--vnbobo:head');
      expect(notes).toEqual([]);
      // o documento é o de antes com o head trocado: o fim continua o fim
      expect(out.endsWith('<body><div id="app"></div></body>\n</html>\n'), t).toBe(true);
    }
  });

  it('buildSite (o caminho do Publicar): título e descrição com $ → build OK e index.html certo, CSP única', async () => {
    const w = makeWorld();
    const title = "O Tesouro $' do Pirata $` $& Ca$$h";
    const description = "Um jogo $' com $` e $& e $$ e $1.";
    editProject(w, (p) => {
      p.title = title;
      p.description = description;
    });
    const r = await build(w);
    const index = readFileSync(join(r.outDir, 'index.html'), 'utf8');
    expect(titleOf(index)).toEqual([attr(title)]);
    expect(metaOf(index, 'og:title')).toEqual([attr(title)]);
    expect(metaOf(index, 'og:description')).toEqual([attr(description)]);
    expect(indexHtmlCspProblems(index)).toEqual([]);
    expect(index.match(/http-equiv="Content-Security-Policy"/g)).toHaveLength(1);
    expect(index.match(/<script\b/g)).toHaveLength(1);
    expect(index.match(/<div id="app">/g)).toHaveLength(1);
    // o manifesto do PWA (JSON) já era certo
    expect(readJson<{ name: string }>(join(r.outDir, 'manifest.webmanifest')).name).toBe(title);
  });

  it('relatório HTML da CLI: parte com $ (endereço da fidelidade) entra literal, um <main> só', () => {
    const report: ImportReport = {
      format: 'novelo-import-report/1',
      projectId: 'minimal',
      generatedAt: '2026-10-23T10:00:00.000Z',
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
    };
    const html = renderCliReportHtml(report, { fidelityHref: "fidelidade-$'-$`-$&.html" });
    expect(html).toContain("fidelidade-$'-$`-$&amp;.html");
    expect(html.match(/<main>/g)).toHaveLength(1);
    expect(html.match(/<\/main>/g)).toHaveLength(1);
    expect(html.match(/<\/html>/g)).toHaveLength(1);
  });
});

const NOTE = 'ANOTACAO PRIVADA W18 do autor';

/** Todos os arquivos do site que contêm `text`. */
const filesWith = (dir: string, text: string): string[] =>
  listAll(dir).filter((f) => readFileSync(join(dir, f)).includes(Buffer.from(text)));

describe('W18 avancado-01 — as anotações do slide não vão para o site publicado', { timeout: 180_000 }, () => {
  it('publishReplacer tira o notes do SLIDE (só dele: o params livre de um módulo fica)', () => {
    const doc = {
      format: 'novelo/1',
      chapter: 'demo',
      section: 'main',
      slides: [
        {
          id: 'demo.s1',
          hidden: false,
          background: { type: 'none' },
          objects: [],
          advance: { onClick: false },
          notes: NOTE,
          module: { module: 'tiro', params: { notes: 'parametro do modulo' } },
        },
      ],
    };
    const text = JSON.stringify(doc, publishReplacer);
    expect(text).not.toContain(NOTE);
    expect(text).not.toContain('"notes":"ANOTACAO');
    expect(text).toContain('"params":{"notes":"parametro do modulo"}');
    expect(PUBLISH_CONFIG.slideNotes).toBe(false);
  });

  it('buildSite: a anotação escrita no slide não aparece em NENHUM arquivo do site; o projeto continua com ela', async () => {
    const w = makeWorld();
    editSection(w, (s) => {
      s.slides[0]!.notes = NOTE;
    });
    const r = await build(w);
    expect(filesWith(r.outDir, NOTE)).toEqual([]);
    expect(filesWith(r.outDir, '"notes"')).toEqual([]);
    // o pedaço tem o slide (só sem as anotações) e o projeto local continua com elas
    const chunk = Object.values(r.manifest.sections).flat()[0]!;
    const published = readJson<SectionFile>(join(r.outDir, 'game', chunk));
    expect(published.slides.length).toBeGreaterThan(0);
    expect(published.slides.every((s) => s.notes === undefined)).toBe(true);
    expect(readJson<SectionFile>(join(w.dir, 'chapters/demo/main.json')).slides[0]!.notes).toBe(NOTE);
  });

  it('versão publicada ANTES do conserto (pedaço com anotações): o pedaço não é retido e o build avisa', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const v1 = await build(w);
    // o que um build de antes do conserto publicou: o pedaço 1 COM a anotação (outro conteúdo = outro hash/nome)
    const cache = sectionCacheDir(w.cacheDir, 'minimal');
    const chunks = v1.manifest.sections['demo/main']!;
    const clean = chunks[1]!;
    const old = readJson<SectionFile>(join(cache, clean));
    old.slides[0]!.notes = NOTE;
    const oldText = JSON.stringify(old);
    const oldName = clean.replace(/\.[0-9a-f]{8}\.json$/, `.${chunkHash(oldText)}.json`);
    expect(oldName).not.toBe(clean);
    mkdirSync(dirname(join(cache, oldName)), { recursive: true });
    writeFileSync(join(cache, oldName), oldText);
    expect(chunkHasSlideNotes(oldText)).toBe(true);
    expect(chunkHasSlideNotes(readFileSync(join(cache, clean)))).toBe(false);
    // a cópia do build.json publicado (o que o @vnbobo/deploy grava no "No ar ✓") cita o pedaço com a anotação
    const published: BuildManifest = structuredClone(v1.manifest);
    published.sections['demo/main'] = chunks.map((c) => (c === clean ? oldName : c));
    const copy = join(w.cacheDir, ...deploy.publishedCopyRelPath('minimal', 'gh').split('/'));
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, JSON.stringify(published));
    // a versão nova muda o pedaço 1 (o da anotação não é citado por ela)
    editSlideText(w.dir, 60, 'fala editada');
    const v2 = await build(w);
    expect(v2.manifest.sections['demo/main']).not.toContain(oldName);
    expect(v2.retained.files).toEqual([]);
    expect(v2.retained.withNotes).toBe(1);
    expect(readJson<{ files: string[] }>(join(v2.outDir, 'game', PUBLISH_CONFIG.retainedFile)).files).toEqual([]);
    expect(v2.notes.join('\n')).toMatch(
      /1 pedaço\(s\) da versão publicada tinham anotações de slide: não ficam no site/,
    );
    expect(filesWith(v2.outDir, NOTE)).toEqual([]);
  });

  it('controle: o pedaço publicado SEM anotações continua retido (a retenção de sempre)', async () => {
    const w = makeWorld();
    bigSection(w.dir);
    const v1 = await build(w);
    const copy = join(w.cacheDir, ...deploy.publishedCopyRelPath('minimal', 'gh').split('/'));
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(v1.outDir, 'game', 'build.json'), copy);
    editSlideText(w.dir, 60, 'fala editada');
    const v2 = await build(w);
    expect(v2.retained.files).toEqual([v1.manifest.sections['demo/main']![1]]);
    expect(v2.retained.withNotes).toBeUndefined();
  });
});
