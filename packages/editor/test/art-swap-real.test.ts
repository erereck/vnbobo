// @vitest-environment node
/**
 * A1 — DADOS REAIS (PLANO_F7 A1, pronto (b) e (c)): uma CÓPIA do SUB (os JSON, na memória — a migração "concluída na
 * cópia": nada é gravado em `local/projects`) × o PowerPoint de artes do SUB (caminho em `local/art-sources.json`,
 * PRIVADO; lido como `Blob` do arquivo pelo `ZipReader` da I1 — o MESMO caminho do navegador — SOMENTE LEITURA: sha256 e
 * data de modificação antes = depois). Confere: os 10 ORIGINAIS maiores que a análise achou são propostos MARCADOS, os
 * menores e as variantes de roupa/cor nunca marcados, toda marcada deixa a imagem do jogo MAIOR; com o PowerPoint do
 * próprio capítulo como origem (o caminho pelo `local/games.json`), as silhuetas de personagens DIFERENTES não viram
 * par; aplicar mantém o projeto íntegro e as caixas de todo objeto dos slides tocados iguais. Com `VNBOBO_A1_BUILD=1`
 * (opt-in, minutos): o build da CLI ANTES e DEPOIS numa pasta temporária — variantes refeitas e o peso publicado; a
 * mídia de `local/projects` entra por link físico e NUNCA é gravada (o que já existe fica, conferido pela data de
 * modificação). Sem `local/` o teste pula. Os números vão para `local/.cache/a1/` (privado).
 */
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openAsBlob,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { buildSite } from '@vnbobo/cli';
import { blobByteSource, ZipReader } from '@vnbobo/importer';
import {
  checkProjectIntegrity,
  collectImageRefs,
  forEachObject,
  serializeDocument,
  type AssetId,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { applyPatches } from 'immer';
import { afterAll, describe, expect, it } from 'vitest';
import { analyzeArtSwap, type Proposal } from '../src/art-swap/analyze.ts';
import { planSwaps } from '../src/art-swap/apply.ts';
import { pptxCandidates } from '../src/art-swap/sources.ts';
import { runCommand } from '../src/doc/command.ts';
import { swapArt } from '../src/doc/commands/art-swap.ts';
import { assetUsageFiles } from '../src/doc/commands/assets.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { assetIdOf, sharpDecode, sharpRasterize } from './art-swap-support.ts';
import { LOCAL_PROJECTS, REPO_ROOT, seqUlid } from './support.ts';

const SOURCES = join(REPO_ROOT, 'local', 'art-sources.json');
const GAME = 'subteste';
const OUT = join(REPO_ROOT, 'local', '.cache', 'a1');

interface ArtSources {
  file: string;
  analysisBigger: [string, AssetId][];
  analysisSmaller: [string, AssetId][];
  variants: [string, AssetId][];
  /** Outras origens (o PowerPoint de um capítulo, pelo `local/games.json`) com os pares que NÃO podem sair. */
  otherSources?: { chapter: string; falsePairs: [string, AssetId][] }[];
}
const src: ArtSources | null = existsSync(SOURCES)
  ? ((JSON.parse(readFileSync(SOURCES, 'utf8')) as Record<string, ArtSources>)[GAME] ?? null)
  : null;
const READY = !!src && existsSync(src.file) && existsSync(join(LOCAL_PROJECTS, GAME, 'project.json'));
const CATALOG = join(REPO_ROOT, 'local', 'games.json');
/** O arquivo do capítulo (SOMENTE LEITURA) pelo catálogo privado. */
const chapterFile = (chapter: string): string | null => {
  if (!existsSync(CATALOG)) return null;
  const g = (
    JSON.parse(readFileSync(CATALOG, 'utf8')) as Record<string, { sources?: { chapter: string; file: string }[] }>
  )[GAME];
  const f = g?.sources?.find((s) => s.chapter === chapter)?.file;
  return f && existsSync(f) ? f : null;
};
const OTHER = (src?.otherSources ?? [])
  .map((o) => ({ ...o, file: chapterFile(o.chapter) }))
  .filter((o): o is { chapter: string; falsePairs: [string, AssetId][]; file: string } => !!o.file);

const temps: string[] = [];
// a pasta do build opt-in tem os dois sites e o cache (milhares de arquivos): apagar demora numa máquina carregada
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
}, 300_000);

function loadDoc(): EditorDoc {
  const dir = join(LOCAL_PROJECTS, GAME);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

const fingerprint = (path: string): string =>
  `${createHash('sha256').update(readFileSync(path)).digest('hex')}@${statSync(path).mtimeMs}`;

/** As caixas de todos os objetos vistos de um slide (o que a checagem de sanidade compara). */
function boxes(doc: EditorDoc, id: string): string {
  const s = viewSlide(doc, id) as Slide;
  const out: string[] = [];
  forEachObject(s.objects, (o) => out.push(`${o.id}:${o.kind}:${o.x},${o.y},${o.w},${o.h},${o.rot ?? 0}`));
  return out.join('|');
}

describe.skipIf(!READY)('SUB × PowerPoint de artes (dados reais, cópia)', () => {
  let proposal: Proposal;
  let doc: EditorDoc;
  const report: Record<string, unknown> = {};

  it('a proposta: os pares maiores da análise MARCADOS (≥ 10); menores e variantes de roupa/cor nunca marcados; o original intacto', async () => {
    const art = src as ArtSources;
    const before = fingerprint(art.file);
    doc = loadDoc();
    const t0 = performance.now();
    // o arquivo como Blob (o `File` do navegador): o mesmo `blobByteSource` → `ZipReader` da I1
    const zip = await ZipReader.open(blobByteSource(await openAsBlob(art.file)));
    const origin = await pptxCandidates(basename(art.file), zip);
    let decodes = 0;
    proposal = await analyzeArtSwap({
      doc,
      origin,
      readAsset: async (_id, e) => new Uint8Array(readFileSync(join(LOCAL_PROJECTS, GAME, e.file))),
      decode: (b, k, max) => {
        decodes++;
        return sharpDecode(b, k, max);
      },
      assetIdOf,
    });
    await origin.close();
    const ms = performance.now() - t0;
    expect(fingerprint(art.file)).toBe(before);

    const row = (part: string, cur: AssetId) => proposal.rows.find((r) => r.current === cur && r.candidate === part);
    const bigger = art.analysisBigger.map(([p, c]) => ({ p, c, r: row(p, c) }));
    const markedBigger = bigger.filter((b) => b.r?.marked);
    // a análise conta ORIGINAIS (10: os 6 fundos e os 4 inimigos); 2 deles servem a 2 imagens do projeto cada
    const originals = [...new Set(art.analysisBigger.map(([p]) => p))];
    const markedOriginals = originals.filter((p) => bigger.some((b) => b.p === p && b.r?.marked));
    const smallerMarked = art.analysisSmaller.filter(([p, c]) => row(p, c)?.marked);
    const variantPairs = art.variants.filter(([p, c]) => row(p, c));
    const reasons: Record<string, number> = {};
    for (const r of proposal.rows)
      reasons[`${r.marked ? 'marcada' : 'desmarcada'} ${r.reason}`] =
        (reasons[`${r.marked ? 'marcada' : 'desmarcada'} ${r.reason}`] ?? 0) + 1;
    Object.assign(report, {
      ms: Math.round(ms),
      stats: proposal.stats,
      // linha a linha (privado): o roteiro do Edge confere a MESMA proposta
      rows: proposal.rows.map((r) => ({
        current: r.current,
        candidate: r.candidate,
        marked: r.marked,
        reason: r.reason,
      })),
      decodes,
      reasons,
      bigger: bigger.map((b) => ({
        part: b.p,
        marked: !!b.r?.marked,
        reason: b.r?.reason ?? 'fora',
        d: b.r?.distance,
        gain: b.r?.visibleGain,
      })),
    });
    console.log(
      `[A1] SUB × artes: ${proposal.stats.candidates} candidatas (${proposal.stats.decodedCandidates} decodificadas), ` +
        `${proposal.stats.currents} imagens do projeto (${proposal.stats.decodedCurrents} decodificadas), ${proposal.stats.identical} já iguais; ` +
        `${proposal.stats.pairs} pares, ${proposal.stats.marked} marcados — ${JSON.stringify(reasons)}; ` +
        `análise ${(ms / 1000).toFixed(1)} s (${decodes} decodificações pelo sharp)\n` +
        `[A1] ORIGINAIS maiores da análise marcados: ${markedOriginals.length}/${originals.length} ` +
        `(pares: ${markedBigger.length}/${bigger.length}; desmarcados: ${
          bigger
            .filter((b) => !b.r?.marked)
            .map((b) => `${b.p.split('/').pop()} ${b.r ? `${b.r.reason} d=${b.r.distance}` : 'fora'}`)
            .join(', ') || 'nenhum'
        }); ` +
        `menores marcados: ${smallerMarked.length}; variantes de roupa/cor que viraram par: ${variantPairs.length}/${art.variants.length}`,
    );
    Object.assign(report, { originals: { marked: markedOriginals.length, of: originals.length } });
    expect(markedOriginals.length).toBe(originals.length);
    expect(originals.length).toBeGreaterThanOrEqual(10);
    expect(smallerMarked).toEqual([]);
    expect(variantPairs).toEqual([]);
    // marcada = a imagem do jogo fica MAIOR que a atual: a raster é maior nos dois lados, ou (vetor) o jogo pede mais
    // que a atual; menor/do mesmo tamanho (inclusive o vetor que não cresce) nunca
    for (const r of proposal.rows) {
      if (r.marked) expect(['bigger', 'vector']).toContain(r.reason);
      if (r.reason === 'smaller' || r.reason === 'same' || r.reason === 'vectorSame') expect(r.marked).toBe(false);
      if (!r.marked) continue;
      const size = r.candidateInfo.size;
      const grows =
        (size.w > (r.entry.w as number) && size.h > (r.entry.h as number)) ||
        (r.reason === 'vector' && (r.needPx.w > (r.entry.w as number) || r.needPx.h > (r.entry.h as number)));
      expect(grows, `${r.candidate} ${size.w}×${size.h} sobre ${r.entry.w}×${r.entry.h}`).toBe(true);
    }
  }, 300_000);

  it.skipIf(!OTHER.length)(
    'outra origem — o PowerPoint do próprio capítulo: silhuetas de personagens DIFERENTES nunca viram par',
    async () => {
      for (const o of OTHER) {
        const before = fingerprint(o.file);
        const t0 = performance.now();
        const origin = await pptxCandidates(
          basename(o.file),
          await ZipReader.open(blobByteSource(await openAsBlob(o.file))),
        );
        const p = await analyzeArtSwap({
          doc: loadDoc(),
          origin,
          readAsset: async (_id, e) => new Uint8Array(readFileSync(join(LOCAL_PROJECTS, GAME, e.file))),
          decode: sharpDecode,
          assetIdOf,
        });
        await origin.close();
        expect(fingerprint(o.file)).toBe(before);
        const falsePairs = o.falsePairs.filter(([part, cur]) =>
          p.rows.some((r) => r.current === cur && r.candidate === part),
        );
        const reasons: Record<string, number> = {};
        for (const r of p.rows) {
          const k = `${r.marked ? 'marcada' : 'desmarcada'} ${r.reason}`;
          reasons[k] = (reasons[k] ?? 0) + 1;
        }
        const ms = performance.now() - t0;
        Object.assign(report, {
          [`other-${o.chapter}`]: { ms: Math.round(ms), stats: p.stats, reasons, falsePairs: falsePairs.length },
        });
        console.log(
          `[A1] SUB × o PowerPoint do ${o.chapter}: ${p.stats.candidates} candidatas, ${p.stats.pairs} pares, ${p.stats.marked} marcados ` +
            `— ${JSON.stringify(reasons)}; silhuetas de outro personagem que viraram par: ${falsePairs.length}/${o.falsePairs.length}; ` +
            `${(ms / 1000).toFixed(1)} s`,
        );
        expect(falsePairs).toEqual([]);
      }
    },
    300_000,
  );

  it('aplicar as marcadas na cópia: projeto íntegro, caixas iguais nos slides tocados; desfazer volta igual', async () => {
    const art = src as ArtSources;
    const chosen = new Set(proposal.rows.filter((r) => r.marked).map((r) => r.current));
    const t0 = performance.now();
    const zip = await ZipReader.open(blobByteSource(await openAsBlob(art.file)));
    const origin = await pptxCandidates(basename(art.file), zip);
    // a proposta aponta para as partes do pacote aberto na análise: reabrir e casar pela chave
    const byKey = new Map(origin.candidates.map((c) => [c.key, c] as const));
    const rows = proposal.rows.map((r) => ({
      ...r,
      candidateInfo: { ...r.candidateInfo, source: byKey.get(r.candidate) ?? r.candidateInfo.source },
    }));
    const plan = await planSwaps(rows, chosen, {
      assetIdOf,
      rasterize: sharpRasterize,
      originName: basename(art.file),
      originKind: 'pptx',
    });
    await origin.close();
    const tPlan = performance.now() - t0;
    // como a janela: com o texto das tabelas/scripts, as antigas que ficarem sem uso saem do projeto
    const usage = Object.fromEntries(
      assetUsageFiles(doc.project).map((f) => [f, readFileSync(join(LOCAL_PROJECTS, GAME, f), 'utf8')] as const),
    );
    const r = runCommand(
      doc,
      swapArt,
      { ...plan.args, dropUnused: { files: usage } },
      { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 },
    );
    const dropped = plan.args.swaps.filter((s) => !r.doc.project.assets[s.from]).length;
    const tApply = performance.now() - t0 - tPlan;
    const integrity = checkProjectIntegrity(r.doc.project, sectionFiles(r.doc));
    expect(integrity.filter((i) => i.severity === 'error')).toEqual([]);
    const touched = orderedSlideIds(doc.project).filter(
      (id) =>
        JSON.stringify(collectImageRefs(viewSlide(doc, id) as Slide)) !==
        JSON.stringify(collectImageRefs(viewSlide(r.doc, id) as Slide)),
    );
    const changedBoxes = touched.filter((id) => boxes(doc, id) !== boxes(r.doc, id));
    expect(changedBoxes).toEqual([]);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    const newBytes = plan.media.reduce((n, m) => n + m.bytes.byteLength, 0);
    Object.assign(report, {
      applied: {
        swaps: plan.args.swaps.length,
        dropped,
        usageFiles: Object.keys(usage).length,
        rasterized: plan.rasterized,
        newAssets: plan.media.length,
        alreadyInProject: plan.media.filter((m) => doc.project.assets[m.id]).length,
        newBytes,
        touchedSlides: touched.length,
        planMs: Math.round(tPlan),
        applyMs: Math.round(tApply),
        patches: r.patches.length,
      },
    });
    console.log(
      `[A1] aplicar na cópia: ${plan.args.swaps.length} trocas (${plan.rasterized} desenhadas do SVG; ${dropped} antigas saíram — sem uso em slide, tabela ou script), ${plan.media.length} assets na troca (${plan.media.filter((m) => doc.project.assets[m.id]).length} já estavam no projeto; ${(newBytes / 1048576).toFixed(1)} MiB), ` +
        `${touched.length} slides tocados com as caixas iguais; plano ${(tPlan / 1000).toFixed(1)} s, comando ${tApply.toFixed(0)} ms, ${r.patches.length} patches`,
    );
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, 'real.json'), JSON.stringify(report, null, 1));

    if (process.env['VNBOBO_A1_BUILD'] !== '1') return;
    // build ANTES e DEPOIS (CLI de verdade, cache novo numa pasta temporária; a mídia do projeto entra por LINK
    // físico — o build só lê; os arquivos novos são criados na cópia)
    const root = mkdtempSync(join(tmpdir(), 'vnbobo-a1-build-'));
    temps.push(root);
    const local = join(root, 'local');
    const cache = join(root, 'cache');
    const paths = (id: string) => ({
      root,
      local,
      catalog: join(local, 'games.json'),
      projects: join(root, 'projetos'),
      dist: join(local, 'dist'),
      renders: join(local, 'r'),
      fidelity: join(local, 'f'),
      cache: join(local, '.cache', id),
    });
    const media = { fresh: 0, reused: 0 };
    const copyProject = (id: string, d: EditorDoc, extra: readonly { file: string; bytes: Uint8Array }[]): void => {
      const dir = join(root, 'projetos', id);
      for (const name of ['data', 'patches']) {
        if (existsSync(join(LOCAL_PROJECTS, GAME, name)))
          cpSync(join(LOCAL_PROJECTS, GAME, name), join(dir, name), { recursive: true });
      }
      mkdirSync(join(dir, 'assets'), { recursive: true });
      for (const f of readdirSync(join(LOCAL_PROJECTS, GAME, 'assets')))
        linkSync(join(LOCAL_PROJECTS, GAME, 'assets', f), join(dir, 'assets', f));
      // os arquivos novos entram na CÓPIA; um que já existe é um LINK para o de `local/projects` (mesmo hash = mesmo
      // conteúdo): gravar por cima escreveria no original — fica como está e conta como reaproveitado
      for (const e of extra) {
        if (existsSync(join(dir, e.file))) {
          media.reused++;
          continue;
        }
        writeFileSync(join(dir, e.file), e.bytes);
        media.fresh++;
      }
      writeFileSync(join(dir, 'project.json'), serializeDocument(d.project));
      for (const f of sectionFiles(d)) {
        const s = d.project.chapters.find((c) => c.id === f.chapter)?.sections.find((x) => x.id === f.section);
        mkdirSync(join(dir, (s?.file as string).split('/').slice(0, -1).join('/')), { recursive: true });
        writeFileSync(join(dir, s?.file as string), serializeDocument(f));
      }
    };
    // nada de `local/projects` é gravado: nenhum arquivo dos assets muda de data de modificação nesta rodada
    const startedAt = Date.now() - 1;
    const origAssets = join(LOCAL_PROJECTS, GAME, 'assets');
    const touchedLocal = (): number =>
      readdirSync(origAssets).filter((f) => statSync(join(origAssets, f)).mtimeMs >= startedAt).length;
    copyProject('antes', doc, []);
    copyProject(
      'depois',
      r.doc,
      plan.media.map((m) => ({ file: m.entry.file, bytes: m.bytes })),
    );
    expect(media.fresh + media.reused).toBe(plan.media.length);
    expect(touchedLocal()).toBe(0);
    const build = async (id: string) => {
      const t = performance.now();
      // o player pronto do repositório (só é copiado): o que se mede aqui são as imagens
      const res = await buildSite(id, {
        paths: paths(id),
        out: join(local, 'dist', id),
        cacheDir: cache,
        allow: ['patches'],
        playerDist: join(REPO_ROOT, 'packages', 'player', 'dist'),
      });
      const b = JSON.parse(readFileSync(join(local, 'dist', id, 'game', 'build.json'), 'utf8')) as {
        images: Record<string, { bytes: number }>;
        totalBytes: number;
      };
      return { ms: performance.now() - t, res, b };
    };
    const a = await build('antes');
    const cacheFiles = (): number => (existsSync(cache) ? readdirSync(cache, { recursive: true }).length : 0);
    const before = cacheFiles();
    const z = await build('depois');
    const rebuilt = Object.keys(z.b.images).filter((k) => !(k in a.b.images));
    const imgBytes = (b: { images: Record<string, { bytes: number }> }) =>
      Object.values(b.images).reduce((n, i) => n + i.bytes, 0);
    Object.assign(report, {
      build: {
        beforeMs: Math.round(a.ms),
        afterMs: Math.round(z.ms),
        variantsRebuilt: rebuilt.length,
        cacheFilesAdded: cacheFiles() - before,
        media: { ...media, localProjectsTouched: touchedLocal() },
        totalBytes: { before: a.b.totalBytes, after: z.b.totalBytes },
        imageBytes: {
          before: imgBytes(a.b),
          after: imgBytes(z.b),
          rebuilt: rebuilt.reduce((n, k) => n + (z.b.images[k]?.bytes ?? 0), 0),
        },
      },
    });
    console.log(`[A1] build: ${JSON.stringify(report['build'])}`);
    writeFileSync(join(OUT, 'real.json'), JSON.stringify(report, null, 1));
  }, 1_200_000);
});
