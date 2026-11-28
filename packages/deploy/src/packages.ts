/**
 * Pacotes LOCAIS (F7_DESENHO §8 e §9) — D1 marco 2 (17/10/2026).
 *
 * - **`.zip`** (o "Exportar .zip" de hoje, movido para cá): a pasta do site na RAIZ do zip, `fflate` em fluxo (memória
 *   do tamanho de um arquivo), mídia já comprimida sem recompressão, gravado num `.tmp` e trocado no fim; SEM os
 *   pedaços retidos (num envio que substitui tudo eles não servem). Depois da F8 (PE50): o `game/retained.json` do
 *   site também fica fora, mas o pacote leva um VAZIO (`RETAINED_EMPTY`, bytes exatos `{"files":[]}`) — o player com
 *   service worker o pede a cada visita (sem ele, 404 no console).
 * - **itch.io**: só os arquivos do `build.json` ATUAL (sem os retidos), sem o kit (`.github/`, `vercel.json`,
 *   `_headers`, `.nojekyll`, `PUBLICAR.md`) e com as licenças das fontes juntadas em `game/fonts/LICENSES.txt`;
 *   conferido contra as regras do itch (≤ 1.000 arquivos, ≤ 500 MB descompactado, ≤ 200 MB por arquivo, caminho ≤ 240,
 *   nomes distintos sem diferenciar maiúsculas, `index.html` na raiz) — passou de uma = RECUSA explicando, antes de
 *   gravar. O passo a passo do site do itch é `ITCH_GUIDE` (`./limits`).
 * - Zip DETERMINÍSTICO (mesma pasta = mesmos bytes): ordem dos caminhos, data fixa de cada entrada (o `builtAt` do
 *   `build.json`), deflate nível 6 — o `vnbobo export --itch` do B1 compara pelo hash.
 */
import { closeSync, openSync, writeSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import {
  assertVnboboSite,
  assertPlanFor,
  assertWithinLimits,
  emitter,
  guardCommit,
  localSite,
  nowOf,
  type LocalSite,
} from './common.ts';
import { BUILD_MANIFEST_FILE, ITCH_FONT_LICENSES_FILE, RETAINED_FILE } from './config.ts';
import type { DeployContext, DeployDriver, PlanInput } from './driver.ts';
import { deployError } from './errors.ts';
import { formatSize, ITCH_GUIDE, TARGET_LIMITS } from './limits.ts';
import {
  mediaPackBytes,
  packedBuildJson,
  packedBuildJsonFile,
  planMediaPacks,
  siteReadsMediaPacks,
  type LooseImages,
  type PlannedMediaPack,
} from './media-packs.ts';
import { planDeploy } from './plan.ts';
import { byPath, FONT_LICENSE_RE } from './rules.ts';
import { isCompressedPath, listSiteFiles, readSiteFile, sha256Hex } from './site.ts';
import type { DeployPlan, HashedFile, ItchZipTarget, PlanWarning, ZipTarget } from './types.ts';

/**
 * PE50: o `game/retained.json` dos pacotes locais (`.zip` e itch.io) — nenhum pedaço retido (num envio que substitui
 * tudo não há versão anterior no ar), mas o arquivo existe para o player com service worker não receber 404.
 */
export const RETAINED_EMPTY: Uint8Array = Buffer.from('{"files":[]}', 'utf8');

/** Data fixa das entradas quando o `build.json` não diz `builtAt`. */
const FALLBACK_MTIME = new Date('2026-01-01T00:00:00Z');

/** Texto do `game/fonts/LICENSES.txt`: cada licença com um cabeçalho, em ordem. */
export async function fontLicensesText(siteDir: string): Promise<Uint8Array | null> {
  const files = listSiteFiles(siteDir).filter((f) => FONT_LICENSE_RE.test(f.path));
  if (!files.length) return null;
  const parts: string[] = [
    'Licenças das fontes livres usadas neste jogo (juntadas num arquivo só para o pacote do itch.io).',
    '',
  ];
  for (const f of files) {
    const text = Buffer.from(await readSiteFile(siteDir, f.path))
      .toString('utf8')
      .replace(/\r\n/g, '\n')
      .trimEnd();
    const name = f.path.slice(f.path.lastIndexOf('/') + 1);
    parts.push(`===== ${name} =====`, '', text, '', '');
  }
  return Buffer.from(parts.join('\n'), 'utf8');
}

interface PackagePlanData {
  readonly outFile: string;
  readonly mtime: string;
  /**
   * O conteúdo gerado (caminho → sha256) que não existe no disco: o `retained.json` vazio (PE50, os dois tipos); no
   * itch, o `LICENSES.txt` e, com pacotes de mídia (PE43), os pacotes e o `build.json` reescrito.
   */
  readonly generated: Readonly<Record<string, string>>;
  /** Depois da F8 (PE43): os pacotes de mídia do pacote do itch.io (ausente = sem pacotes, o pacote de antes). */
  readonly mediaPacks?: MediaPacksPlanData;
}

/** PE43: o que o `commit` precisa para remontar os pacotes (e o resumo: quantos arquivos em quantos pacotes). */
export interface MediaPacksPlanData {
  readonly packs: readonly PlannedMediaPack[];
  /** Arquivos lógicos agrupados. */
  readonly files: number;
  /** Bytes agrupados e o maior pacote. */
  readonly bytes: number;
  readonly largest: number;
  /** Arquivos do pacote do itch sem e com o agrupamento. */
  readonly filesBefore: number;
  readonly filesAfter: number;
  /** PE48: as imagens que ficaram soltas, por motivo (ausente nos planos de antes). */
  readonly loose?: readonly LooseImages[];
  /** PE49: grupos de imagens de vários capítulos que voltaram ao pacote do 1º capítulo para caber no limite. */
  readonly demoted?: { readonly groups: number; readonly files: number };
}

/** PE43: a linha do resumo/registro ("Imagens agrupadas: …"). */
export function mediaPacksLine(m: Pick<MediaPacksPlanData, 'files' | 'packs' | 'filesAfter'>): string {
  return `Imagens agrupadas: ${m.files} arquivo(s) em ${m.packs.length} pacote(s) (${m.filesAfter} arquivos no pacote).`;
}

/**
 * PE48/PE49: a linha das imagens SOLTAS ("Imagens soltas: N (X) — grande: a, tema: b, …"), mais quantas imagens de
 * vários capítulos voltaram ao pacote do 1º capítulo para caber no limite. `null` = plano de antes (sem o campo).
 */
export function mediaPacksLooseLine(m: Pick<MediaPacksPlanData, 'loose' | 'demoted'>): string | null {
  if (!m.loose) return null;
  const files = m.loose.reduce((s, l) => s + l.files, 0);
  const bytes = m.loose.reduce((s, l) => s + l.bytes, 0);
  const why = m.loose.map((l) => `${l.reason}: ${l.files}`).join(', ');
  const demoted = m.demoted
    ? ` ${m.demoted.files} imagem(ns) de vários capítulos foram para o pacote do 1º capítulo que as usa (para caber no limite).`
    : '';
  return `Imagens soltas: ${files} (${formatSize(bytes)})${files ? ` — ${why}` : ''}.${demoted}`;
}

/** PE43: o resumo do agrupamento num plano do itch (`null` = sem pacotes). */
export function planMediaPacksData(plan: Pick<DeployPlan, 'driverData'>): MediaPacksPlanData | null {
  return (plan.driverData as unknown as PackagePlanData | undefined)?.mediaPacks ?? null;
}

function defaultOut(siteDir: string, kind: 'zip' | 'itch-zip'): string {
  const base = resolve(siteDir);
  return kind === 'zip' ? `${base}.zip` : `${base}-itch.zip`;
}

function checkOutFile(ctx: DeployContext, siteDir: string, outFile: string): string {
  const out = resolve(outFile);
  const rel = relative(resolve(siteDir), out);
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)))
    throw deployError(
      ctx.redactor,
      'zip.outInsideSite',
      'O arquivo .zip não pode ficar dentro da pasta do site (ele entraria nele mesmo).',
      'Escolha outra pasta para o arquivo.',
    );
  return out;
}

function builtAt(site: LocalSite): Date {
  try {
    const j = JSON.parse(Buffer.from(site.buildJson ?? new Uint8Array()).toString('utf8')) as { builtAt?: unknown };
    const d = typeof j.builtAt === 'string' ? new Date(j.builtAt) : null;
    if (d && !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1980) return d;
  } catch {
    // sem data: a fixa
  }
  return FALLBACK_MTIME;
}

async function planPackage(
  kind: 'zip' | 'itch-zip',
  input: PlanInput<ZipTarget | ItchZipTarget>,
  ctx: DeployContext,
): Promise<DeployPlan> {
  const outFile = checkOutFile(ctx, input.siteDir, input.outFile ?? defaultOut(input.siteDir, kind));
  const site = await localSite(input.siteDir, kind);
  assertVnboboSite(ctx, site);
  // PE50: o retained.json do site fica fora (rules); o pacote leva um vazio
  let files: HashedFile[] = site.files.filter((f) => f.path !== RETAINED_FILE);
  const generated: Record<string, string> = {};
  const retainedHash = sha256Hex(RETAINED_EMPTY);
  files.push({ path: RETAINED_FILE, size: RETAINED_EMPTY.length, hash: retainedHash });
  generated[RETAINED_FILE] = retainedHash;
  files.sort(byPath);
  let mediaPacks: MediaPacksPlanData | undefined;
  if (kind === 'itch-zip') {
    const lic = await fontLicensesText(input.siteDir);
    if (lic) {
      const h = sha256Hex(lic);
      files.push({ path: ITCH_FONT_LICENSES_FILE, size: lic.length, hash: h });
      generated[ITCH_FONT_LICENSES_FILE] = h;
    }
    files.sort(byPath);
    // PE43: agrupar as imagens dos slides quando a lista passaria do limite do itch (ou sempre, se pedido)
    const mode = (input.target as ItchZipTarget).packMedia ?? 'auto';
    const maxFiles = TARGET_LIMITS['itch-zip'].maxFiles ?? Number.POSITIVE_INFINITY;
    const wanted = site.buildJson && (mode === 'always' || (mode === 'auto' && files.length > maxFiles));
    // um player de antes dos pacotes leria os arquivos agrupados como 404: sem a marca do leitor, sem pacotes — acima
    // do limite, a recusa de SEMPRE (mais abaixo): gerar de novo com o mesmo player não resolveria
    const reader = wanted
      ? await siteReadsMediaPacks(
          input.siteDir,
          files.map((f) => f.path),
        )
      : false;
    if (wanted && reader && site.buildJson) {
      const filesBefore = files.length;
      const manifestText = Buffer.from(site.buildJson).toString('utf8');
      const layout = await planMediaPacks(
        input.siteDir,
        JSON.parse(manifestText) as Parameters<typeof planMediaPacks>[1],
        new Map(files.map((f) => [f.path, f.size])),
        Number.isFinite(maxFiles) ? { maxFiles } : {},
      );
      if (layout.packs.length) {
        const packed = new Set(layout.packs.flatMap((p) => p.members));
        const bj = packedBuildJsonFile(manifestText, layout);
        files = files.filter((f) => !packed.has(f.path) && f.path !== BUILD_MANIFEST_FILE);
        files.push({ path: bj.path, size: bj.size, hash: bj.hash });
        generated[bj.path] = bj.hash;
        for (const p of layout.packs) {
          files.push({ path: p.path, size: p.bytes, hash: p.sha256 });
          generated[p.path] = p.sha256;
        }
        files.sort(byPath);
      }
      mediaPacks = {
        packs: layout.packs,
        files: layout.files,
        bytes: layout.bytes,
        largest: layout.largest,
        filesBefore,
        filesAfter: files.length,
        loose: layout.loose,
        ...(layout.demoted ? { demoted: layout.demoted } : {}),
      };
      // ainda acima COM pacotes: a frase nova (sem nada agrupável, a recusa de sempre do limite, mais abaixo)
      if (files.length > maxFiles && layout.packs.length)
        throw deployError(
          ctx.redactor,
          'limit.over',
          `Mesmo com as imagens agrupadas em ${layout.packs.length} pacote(s), o site tem ${files.length} arquivos e o itch.io aceita até ${maxFiles}.`,
          'O itch.io não aceita este pacote. Só as imagens dos slides vão para os pacotes: áudio, vídeo, fontes, miniaturas, imagens grandes (1 MB ou mais) e as usadas fora dos slides ficam soltas. Diminua esses arquivos ou publique no GitHub Pages/Cloudflare.',
        );
      // nada agrupado porque um slide troca imagem por expressão: dizer qual (a recusa genérica não explicaria)
      if (files.length > maxFiles && layout.dynamicSlide)
        throw deployError(
          ctx.redactor,
          'limit.over',
          `O site tem ${files.length} arquivos e o itch.io aceita até ${maxFiles}. As imagens não puderam ser agrupadas em pacotes porque o slide "${layout.dynamicSlide.slide}" (capítulo "${layout.dynamicSlide.chapter}") troca imagem por expressão — aí o player não sabe de antemão quais imagens buscar.`,
          'O itch.io não aceita este pacote. Troque a imagem por expressão desse slide (e de outros iguais) por imagens fixas ou ações com imagem escolhida, diminua o jogo ou publique no GitHub Pages/Cloudflare.',
        );
    }
  }
  const warnings: PlanWarning[] =
    kind === 'itch-zip' ? [{ code: 'rights', message: `Depois de gerar: ${ITCH_GUIDE.join(' ')}` }] : [];
  const data: PackagePlanData = {
    outFile,
    mtime: builtAt(site).toISOString(),
    generated,
    ...(mediaPacks && mediaPacks.packs.length ? { mediaPacks } : {}),
  };
  const plan = planDeploy({
    target: input.target,
    // PE51: o `game/retained.json` do site não fica "fora do envio" — o pacote leva um arquivo com esse caminho (o vazio
    // do PE50; o export diz isso numa linha própria). Os alvos de hospedagem (GitHub/Cloudflare/Vercel) não passam aqui
    local: { files, excluded: site.excluded.filter((e) => e.path !== RETAINED_FILE), digest: site.digest },
    remote: { head: null, files: [] },
    published: null,
    destination: { kind, host: 'local', outFile },
    siteUrl: kind === 'itch-zip' ? ((input.target as ItchZipTarget).page ?? null) : null,
    hideFromSearch: input.hideFromSearch,
    warnings,
    wireBytes: () => 0,
    driverData: data as unknown as Record<string, unknown>,
  });
  assertWithinLimits(
    ctx,
    plan,
    kind === 'itch-zip'
      ? 'O itch.io não aceita este pacote. Diminua o jogo (menos arquivos ou arquivos menores) ou publique no GitHub Pages/Cloudflare.'
      : 'Confira a pasta do site.',
  );
  return plan;
}

async function writePackage(
  kind: 'zip' | 'itch-zip',
  plan: DeployPlan,
  input: PlanInput<ZipTarget | ItchZipTarget>,
  ctx: DeployContext,
  onEvent: Parameters<DeployDriver['commit']>[3],
) {
  const emit = emitter(ctx, onEvent);
  return guardCommit(ctx, emit, async () => {
    assertPlanFor(ctx, plan, kind, input.target.id);
    assertWithinLimits(ctx, plan, 'Confira os limites no resumo.');
    const data = plan.driverData as unknown as PackagePlanData;
    const outFile = checkOutFile(ctx, input.siteDir, data.outFile);
    const mtime = new Date(data.mtime);
    const licenses =
      kind === 'itch-zip' && data.generated[ITCH_FONT_LICENSES_FILE] ? await fontLicensesText(input.siteDir) : null;
    // PE43: os pacotes de mídia e o build.json reescrito são remontados do disco (o hash do plano confere)
    const packs = new Map((data.mediaPacks?.packs ?? []).map((p) => [p.path, p]));
    const packedManifest = data.mediaPacks
      ? packedBuildJson(
          Buffer.from(await readSiteFile(input.siteDir, BUILD_MANIFEST_FILE)).toString('utf8'),
          data.mediaPacks,
        )
      : null;
    emit.step('build', kind === 'itch-zip' ? 'Montando o pacote do itch.io…' : 'Montando o arquivo .zip…');
    const tmp = `${outFile}.tmp`;
    await mkdir(dirname(outFile), { recursive: true });
    const fd = openSync(tmp, 'w');
    let bytes = 0;
    let failed: Error | null = null;
    let closed = false;
    const total = plan.summary.bytesTotal;
    let read = 0;
    try {
      const zip = new Zip((err, chunk, final) => {
        if (err) {
          failed = err;
          return;
        }
        if (chunk.length) {
          writeSync(fd, chunk);
          bytes += chunk.length;
        }
        if (final) {
          closeSync(fd);
          closed = true;
        }
      });
      for (const f of plan.finalFiles) {
        let content: Uint8Array;
        const pack = data.generated[f.path] ? packs.get(f.path) : undefined;
        if (f.path === ITCH_FONT_LICENSES_FILE && data.generated[f.path]) content = licenses ?? new Uint8Array();
        else if (f.path === RETAINED_FILE && data.generated[f.path]) content = RETAINED_EMPTY;
        else if (pack) content = await mediaPackBytes(input.siteDir, pack);
        else if (f.path === BUILD_MANIFEST_FILE && packedManifest && data.generated[f.path]) content = packedManifest;
        else content = await readSiteFile(input.siteDir, f.path);
        if (sha256Hex(content) !== f.hash)
          throw deployError(
            ctx.redactor,
            'site.changed',
            'O site mudou depois do resumo.',
            'Peça o resumo de novo e confirme.',
          );
        const entry = isCompressedPath(f.path) ? new ZipPassThrough(f.path) : new ZipDeflate(f.path, { level: 6 });
        entry.mtime = mtime;
        zip.add(entry);
        entry.push(content, true);
        if (failed) throw failed;
        read += content.length;
        emit.progress(read, total);
      }
      zip.end();
      if (failed) throw failed;
    } catch (e) {
      if (!closed)
        try {
          closeSync(fd);
        } catch {
          // já fechado
        }
      await rm(tmp, { force: true });
      throw e;
    }
    await rm(outFile, { force: true });
    await rename(tmp, outFile);
    const buildJson = plan.finalFiles.find((f) => f.path === BUILD_MANIFEST_FILE)?.hash ?? '';
    if (data.mediaPacks) emit.log(mediaPacksLine(data.mediaPacks));
    const looseLine = data.mediaPacks ? mediaPacksLooseLine(data.mediaPacks) : null;
    if (looseLine) emit.log(looseLine);
    emit.log(`Gravado ${outFile} (${plan.finalFiles.length} arquivos, ${bytes} bytes).`);
    const result = {
      siteUrl: plan.summary.siteUrl,
      live: false,
      last: {
        at: nowOf(ctx)
          .toISOString()
          .replace(/\.\d{3}Z$/, 'Z'),
        files: plan.finalFiles.length,
        bytes: plan.summary.bytesTotal,
        buildJson,
      },
      output: { file: outFile, bytes, files: plan.finalFiles.length },
    };
    emit.done(result.siteUrl, false);
    return result;
  });
}

export const zipDriver: DeployDriver<ZipTarget> = {
  kind: 'zip',
  plan: (input, ctx) => planPackage('zip', input, ctx),
  commit: (plan, input, ctx, onEvent) => writePackage('zip', plan, input, ctx, onEvent),
};

export const itchZipDriver: DeployDriver<ItchZipTarget> = {
  kind: 'itch-zip',
  plan: (input, ctx) => planPackage('itch-zip', input, ctx),
  commit: (plan, input, ctx, onEvent) => writePackage('itch-zip', plan, input, ctx, onEvent),
};
