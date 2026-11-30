/**
 * W20 — o SITE DO JOGO montado no NAVEGADOR (docs/W20_EDITOR_WEB.md §3): o Publicar do editor sem o servidor do VNbobo
 * (o editor como site, e a pasta do computador no portátil). Sem DOM: as partes do navegador (decodificar/reduzir
 * imagens, ler o player e as fontes do site do editor) entram por função — os testes rodam no Node com Blobs/bytes
 * sintéticos.
 *
 * Uma implementação só com o `vnbobo build`: o JSON publicado (`publishedProject`, `chunkSections`, tabelas,
 * `retained.json`), o `index.html`/manifesto/service worker e o kit vêm de `@vnbobo/cli/site-core`; o plano de imagens,
 * a mídia usada, as miniaturas e as fontes, de `@vnbobo/assets/plan` — os mesmos `game/project.json`, pedaços e `data/`
 * byte a byte (`test/w20-web-publish.test.ts`). O que muda (sem `sharp`/`ffmpeg`): as imagens saem do canvas do
 * navegador (WebP 0,8) ou como estão, o áudio vai como está (aviso de peso), sem capa de prévia de link (Open Graph).
 */
import {
  CLI_CONFIG,
  ENGINE_VERSION,
  PUBLISH_CONFIG,
  chunkSections,
  deployKitFiles,
  describeUnpublished,
  headTags,
  indexHtmlCspProblems,
  injectHead,
  publishedProject,
  rewriteWebManifest,
  safeRel,
  unpublishedAssetIds,
  updateSwRevisions,
  withPlayerCsp,
  withoutUnpublishedAssets,
} from '@vnbobo/cli/site-core';
import {
  FONTS_CSS,
  FONTS_DIR,
  pipelineSettings,
  planDirectFamilies,
  planImages,
  publishedImage,
  referencedMedia,
  thumbCandidates,
  THUMB_CONFIG,
  WEB_FONT_FORMATS,
  withThemeImages,
  type ImageVariantRequest,
} from '@vnbobo/assets/plan';
import { sniff } from '@vnbobo/assets/sniff';
import { DEFAULT_SUBSTITUTIONS, findSubstitution, requiredFaces } from '@vnbobo/fonts';
import {
  collectAssetIds,
  collectImageRefs,
  createSlideResolver,
  forEachAction,
  hasF5Fields,
  sha256Hex,
  validateBuildManifest,
  type AssetEntry,
  type AssetId,
  type BuildEngineInfo,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';

/** Faces do `editor/fonts/index.json` do site do editor (gerado por `scripts/build-site.ts`). */
export interface SiteFontsIndex {
  readonly faces: Readonly<
    Record<string, { readonly files: readonly string[]; readonly css: string; readonly license: string }>
  >;
}

export interface PlayerFile {
  readonly path: string;
  readonly data: Uint8Array;
}

/** Uma variante de imagem a produzir (o pedido do plano + os bytes originais). */
export interface ImageJob {
  readonly request: ImageVariantRequest;
  readonly entry: AssetEntry;
  readonly bytes: Uint8Array;
  /** Formato real (pelos primeiros bytes). */
  readonly mime: string | null;
}

/** A variante pronta; `null` = formato que o navegador não mostra (WMF/EMF/JPEG XR): fica fora do site, com aviso. */
export type ImageEncoder = (
  job: ImageJob,
) => Promise<{ data: Uint8Array; mime: string; ext: string; w?: number; h?: number } | null>;

/** Miniatura de save (≤ `THUMB_CONFIG.maxBytes`); `null` = não coube (o slot fica sem miniatura, como no build). */
export type ThumbEncoder = (
  bytes: Uint8Array,
  mime: string,
) => Promise<{ data: Uint8Array; w: number; h: number } | null>;

export interface WebSiteInput {
  readonly project: Project;
  readonly sections: readonly SectionFile[];
  /** Um arquivo da pasta do projeto (assets, tabelas); `null` = não existe. */
  readFile(path: string): Promise<Uint8Array | null>;
  readonly player: readonly PlayerFile[];
  readonly fonts: { readonly index: SiteFontsIndex; read(file: string): Promise<Uint8Array> };
  readonly encodeImage: ImageEncoder;
  readonly encodeThumb?: ThumbEncoder;
  readonly now?: Date;
  /** "Esconder dos buscadores" (padrão LIGADO, como o build). */
  readonly hideFromSearch?: boolean;
  readonly engine?: BuildEngineInfo;
  onProgress?(text: string, done?: number, total?: number): void;
}

export interface WebSite {
  /** Caminho no site → bytes (sem o kit nem o `PUBLICAR.md`, que dependem do destino — `sitePackage`). */
  readonly files: Map<string, Uint8Array>;
  readonly manifest: BuildManifest;
  readonly notes: string[];
  readonly bytes: { images: number; media: number; fonts: number; json: number; player: number };
}

/** Recusa do Publicar no navegador (o motivo em pt-BR, para a janela). */
export class WebPublishRefused extends Error {
  readonly reasons: readonly string[];
  constructor(message: string, reasons: readonly string[] = []) {
    super(message);
    this.name = 'WebPublishRefused';
    this.reasons = reasons;
  }
}

export const SCRIPTS_REFUSED_TEXT =
  'Este projeto tem scripts (pasta scripts/): no navegador eles não viram site. Use o VNbobo para Windows para publicar este jogo.';

const enc = new TextEncoder();
const dec = new TextDecoder();
const mb = (n: number): string => (n / 1e6).toFixed(1).replace('.', ',');

/** O projeto tem módulos de script (`ModuleDecl.entry = scripts/…`)? */
export const hasScriptModules = (project: Pick<Project, 'modules'>): boolean =>
  (project.modules ?? []).some((m) => typeof m.entry === 'string' && m.entry.startsWith('scripts/'));

/** O RESOLVIDO de cada slide (F5) — a mesma regra do `resolveProject` da CLI: sem campos da F5, o mesmo objeto. */
export function resolveSections(project: Project, sections: readonly SectionFile[]): SectionFile[] {
  const byId = new Map<SlideId, Slide>();
  for (const sec of sections) for (const s of sec.slides) byId.set(s.id, s);
  const resolver = createSlideResolver((id) => byId.get(id));
  return sections.map((sec) => {
    let changed = false;
    const slides = sec.slides.map((s) => {
      if (!hasF5Fields(s)) return s;
      try {
        const r = resolver.resolve(project, s.id);
        if (r.slide !== s) changed = true;
        return r.slide;
      } catch {
        return s; // a integridade avisa; o plano usa o cru
      }
    });
    return changed ? { ...sec, slides } : sec;
  });
}

/** Imagens citadas que não podem ser publicadas (inexistentes ou de tipo não publicável) — a regra do build. */
function unpublishableImages(project: Project, sections: readonly SectionFile[]): { asset: AssetId; reason: string }[] {
  const out = new Map<AssetId, { asset: AssetId; reason: string }>();
  for (const sec of sections)
    for (const slide of sec.slides) {
      const ids = new Set<AssetId>();
      for (const r of collectImageRefs(slide)) ids.add(r.asset);
      forEachAction(slide, (a) => {
        if (a.do === 'setImage' && a.asset) ids.add(a.asset);
      });
      for (const id of collectAssetIds(slide)) {
        const k = project.assets[id]?.kind;
        if (k === undefined || k === 'other') ids.add(id);
      }
      for (const id of ids) {
        const e = project.assets[id];
        if (!e) out.set(id, { asset: id, reason: 'asset inexistente no projeto' });
        else if (e.kind !== 'image' && e.kind !== 'audio' && e.kind !== 'video')
          out.set(id, { asset: id, reason: `formato não publicável (${e.mime})` });
      }
    }
  return [...out.values()];
}

/** Monta o site do jogo (sem o kit): `game/` + o player. Lança `WebPublishRefused` com o motivo. */
export async function buildWebSite(input: WebSiteInput): Promise<WebSite> {
  const { project, sections } = input;
  const notes: string[] = [];
  const progress = input.onProgress ?? ((): void => {});
  if (hasScriptModules(project)) throw new WebPublishRefused(SCRIPTS_REFUSED_TEXT);
  const st = pipelineSettings();
  const resolved = resolveSections(project, sections);
  const files = new Map<string, Uint8Array>();
  const bytes = { images: 0, media: 0, fonts: 0, json: 0, player: 0 };
  const put = (path: string, data: Uint8Array): void => void files.set(path, data);
  const originals = new Map<string, Promise<Uint8Array | null>>();
  const readAsset = (entry: AssetEntry): Promise<Uint8Array | null> => {
    let p = originals.get(entry.file);
    if (!p) originals.set(entry.file, (p = input.readFile(entry.file)));
    return p;
  };
  const skipped: { asset: AssetId; key?: string; reason: string }[] = unpublishableImages(project, resolved);

  // 1. imagens: o plano do build; cada variante pelo codificador do navegador; conteúdo igual = um arquivo só
  const plan = withThemeImages(planImages(project, resolved, st), project, st).requests;
  const images: Record<string, BuiltFile> = {};
  const byContent = new Map<string, BuiltFile>();
  let done = 0;
  for (const request of plan) {
    progress('Imagens', done++, plan.length);
    const entry = project.assets[request.asset];
    if (!entry) continue;
    const data = await readAsset(entry);
    if (!data) {
      skipped.push({ asset: request.asset, reason: 'arquivo não encontrado na pasta do projeto' });
      continue;
    }
    let r;
    try {
      r = await input.encodeImage({ request, entry, bytes: data, mime: sniff(data)?.mime ?? null });
    } catch (e) {
      skipped.push({ asset: request.asset, key: request.key, reason: `conversão falhou: ${(e as Error).message}` });
      continue;
    }
    if (!r) {
      skipped.push({ asset: request.asset, reason: `formato que o navegador não mostra (${entry.mime})` });
      continue;
    }
    const hash = sha256Hex(r.data);
    let built = byContent.get(hash);
    if (!built) {
      const file = `media/${request.key}.${hash.slice(0, 8)}.${r.ext}`;
      built = {
        file,
        mime: r.mime,
        bytes: r.data.byteLength,
        ...(r.w !== undefined ? { w: r.w } : {}),
        ...(r.h !== undefined ? { h: r.h } : {}),
      };
      byContent.set(hash, built);
      put(`game/${file}`, r.data);
      bytes.images += r.data.byteLength;
    }
    images[request.key] = built;
  }

  // 2. áudio e vídeo: como estão (sem ffmpeg no navegador)
  const media: Record<AssetId, BuiltFile> = {};
  let audioFiles = 0;
  let audioBytes = 0;
  let wav = 0;
  for (const id of [...referencedMedia(project, resolved)].sort()) {
    progress('Sons e vídeos');
    const entry = project.assets[id] as AssetEntry;
    const data = await readAsset(entry);
    if (!data) {
      skipped.push({ asset: id, reason: 'arquivo não encontrado na pasta do projeto' });
      continue;
    }
    const s = sniff(data);
    const ext = s?.ext ?? (entry.file.split('.').pop() || 'bin');
    const mime = s?.mime ?? entry.mime;
    const file = `media/${id}.${ext}`;
    media[id] = {
      file,
      mime,
      bytes: data.byteLength,
      ...(entry.w !== undefined ? { w: entry.w } : {}),
      ...(entry.h !== undefined ? { h: entry.h } : {}),
    };
    put(`game/${file}`, data);
    bytes.media += data.byteLength;
    if (entry.kind === 'audio') {
      audioFiles++;
      audioBytes += data.byteLength;
      if (mime === 'audio/wav') wav++;
    }
  }
  if (audioFiles)
    notes.push(
      `áudio sem conversão no navegador: ${audioFiles} arquivo(s) publicado(s) como está(ão), ${mb(audioBytes)} MB` +
        (wav ? ` (${wav} WAV)` : '') +
        ' (o site funciona igual; só a música fica mais pesada — o VNbobo para Windows converte para AAC)',
    );

  // 3. fontes: as MESMAS faces do build (`requiredFaces` + as citadas direto), do índice do site do editor
  progress('Fontes');
  const fontFiles = new Set<string>();
  const { direct } = planDirectFamilies(project, resolved);
  const directFamilies = Object.keys(direct).sort();
  const faces = requiredFaces(
    directFamilies.length ? { ...project.fonts.substitutions, ...direct } : project.fonts.substitutions,
  );
  const css: string[] = ['/* Gerado por @vnbobo/assets: só fontes livres (OFL/Apache). */'];
  const faceCss: string[] = [];
  const licenses = new Set<string>();
  for (const f of faces) {
    const idx = input.fonts.index.faces[`${f.family}|${f.weight}|${f.style}`];
    if (!idx) {
      notes.push(`fonte "${f.family}" (${f.weight} ${f.style}) não está no site do editor: o texto usa outra fonte`);
      continue;
    }
    for (const name of idx.files) {
      const data = await input.fonts.read(name);
      put(`game/${FONTS_DIR}/${name}`, data);
      fontFiles.add(name);
      bytes.fonts += data.byteLength;
    }
    if (idx.css) faceCss.push(idx.css);
    licenses.add(idx.license);
  }
  for (const name of [...licenses].sort()) {
    const data = await input.fonts.read(name).catch(() => null);
    if (data) put(`game/${FONTS_DIR}/${name}`, data);
  }
  if (faceCss.length) css.push(faceCss.join('\n'));
  for (const face of project.fonts.faces ?? []) {
    const entry = project.assets[face.asset];
    const reject = (reason: string): void => void skipped.push({ asset: face.asset, reason });
    if (!entry) {
      reject('asset inexistente');
      continue;
    }
    if (!face.license) {
      reject('sem licença declarada');
      continue;
    }
    if (findSubstitution(face.family, DEFAULT_SUBSTITUTIONS)) {
      reject('família proprietária (Microsoft/Monotype)');
      continue;
    }
    const data = await readAsset(entry);
    const s = data ? sniff(data) : null;
    const format = s?.kind === 'font' ? WEB_FONT_FORMATS[s.ext] : undefined;
    if (!data || !s || !format) {
      reject('formato de fonte não reconhecido (só woff2/woff/ttf/otf)');
      continue;
    }
    const name = `${face.asset}.${s.ext}`;
    put(`game/${FONTS_DIR}/${name}`, data);
    bytes.fonts += data.byteLength;
    media[face.asset] = { file: `${FONTS_DIR}/${name}`, mime: s.mime, bytes: data.byteLength };
    css.push(
      [
        '@font-face {',
        `  font-family: "${face.family.replace(/["\\]/g, '')}";`,
        `  font-style: ${face.style ?? 'normal'};`,
        `  font-weight: ${face.weight ?? 400};`,
        '  font-display: block;',
        `  src: url("${name}") format("${format}");`,
        '}',
      ].join('\n'),
    );
  }
  put(`game/${FONTS_CSS}`, enc.encode(`${css.join('\n')}\n`));

  // 4. a versão publicada sem o que ficou fora (EMF, WMV…), como o build
  const unpublished = withoutUnpublishedAssets(
    project,
    [...sections],
    unpublishedAssetIds({ report: { skipped }, images, media }),
  );
  if (unpublished.items.length)
    notes.push(
      `${unpublished.items.length} referência(s) a arquivo(s) que o navegador não mostra/toca fora da versão publicada (o projeto não muda): ` +
        unpublished.items.slice(0, CLI_CONFIG.issueSamples).map(describeUnpublished).join('; '),
    );
  for (const s of skipped.slice(0, CLI_CONFIG.issueSamples)) notes.push(`não publicado: ${s.asset} (${s.reason})`);
  const pubProject = unpublished.project;
  const pubSections = unpublished.sections;

  // 5. game/: projeto, pedaços, tabelas (os MESMOS bytes do build)
  progress('Slides');
  const writeText = (rel: string, text: string): void => {
    const data = enc.encode(text);
    put(`game/${rel}`, data);
    bytes.json += data.byteLength;
  };
  const projectText = JSON.stringify(publishedProject(pubProject));
  const projectSha256 = sha256Hex(projectText);
  writeText('project.json', projectText);
  const { chunks, sections: sectionMap } = chunkSections(pubProject, pubSections, CLI_CONFIG.chunkSlides);
  for (const c of chunks) writeText(c.file, c.text);
  writeText(PUBLISH_CONFIG.retainedFile, JSON.stringify({ files: [] }));
  const tables: Record<string, string> = {};
  for (const t of project.tables) {
    const rel = safeRel(t.file, `tabela ${t.id}`);
    const data = await input.readFile(rel);
    if (!data) throw new WebPublishRefused(`Tabela ${t.id}: ${t.file} não existe na pasta do projeto.`);
    writeText(rel, JSON.stringify(JSON.parse(dec.decode(data))));
    tables[t.id] = rel;
  }

  // 6. miniaturas de save (da imagem já publicada)
  const thumbs: Record<AssetId, BuiltFile> = {};
  if (input.encodeThumb) {
    let failed = 0;
    for (const asset of [...thumbCandidates(pubProject, resolved)].sort()) {
      const src = publishedImage(images, asset);
      if (!src || !src.mime.startsWith('image/') || src.mime === 'image/svg+xml') continue;
      const data = files.get(`game/${src.file}`);
      if (!data) continue;
      const t = await input.encodeThumb(data, src.mime).catch(() => null);
      if (!t) {
        failed++;
        continue;
      }
      const file = `${THUMB_CONFIG.dir}/${asset}-${sha256Hex(t.data).slice(0, 8)}.webp`;
      put(`game/${file}`, t.data);
      bytes.images += t.data.byteLength;
      thumbs[asset] = { file, mime: 'image/webp', bytes: t.data.byteLength, w: t.w, h: t.h };
    }
    if (failed) notes.push(`${failed} miniatura(s) de save não gerada(s) (o slot fica sem miniatura)`);
  }

  // 7. o player (index.html com título/descrição e a CSP do site; manifesto do PWA; revisões do service worker)
  progress('Player');
  const hideFromSearch = input.hideFromSearch ?? true;
  const revisions: Record<string, string> = {};
  let indexHtml: string | null = null;
  let webManifest: string | null = null;
  let sw: string | null = null;
  for (const f of input.player) {
    if (f.path.endsWith('.map')) continue;
    if (f.path === 'index.html') indexHtml = dec.decode(f.data);
    else if (f.path === 'manifest.webmanifest') webManifest = dec.decode(f.data);
    else if (f.path === 'sw.js') sw = dec.decode(f.data);
    else put(f.path, f.data);
    bytes.player += f.data.byteLength;
  }
  if (indexHtml === null) throw new WebPublishRefused('O player do site do editor não veio (sem index.html).');
  const html = withPlayerCsp(
    injectHead(indexHtml, project, headTags(project, undefined, undefined, { hideFromSearch }), notes),
  );
  const csp = indexHtmlCspProblems(html);
  if (csp.length)
    throw new WebPublishRefused("O index.html do player não combina com a CSP do site (script-src 'self').", csp);
  put('index.html', enc.encode(html));
  revisions['index.html'] = sha256Hex(html).slice(0, 32);
  if (webManifest !== null) {
    const wm = rewriteWebManifest(webManifest, project);
    put('manifest.webmanifest', enc.encode(wm));
    revisions['manifest.webmanifest'] = sha256Hex(wm).slice(0, 32);
  }
  if (sw !== null) put('sw.js', enc.encode(updateSwRevisions(sw, revisions).text));
  notes.push('sem capa para a prévia de link (Open Graph): só o VNbobo para Windows gera a imagem da prévia');

  // 8. o manifesto do build (por último): `totalBytes` = `game/` inteiro, contando o próprio build.json
  let before = 0;
  for (const [k, v] of files) if (k.startsWith('game/')) before += v.byteLength;
  const manifest: BuildManifest = {
    format: 'novelo-build/1',
    projectId: project.id,
    builtAt: (input.now ?? new Date()).toISOString(),
    engineVersion: ENGINE_VERSION,
    images,
    media,
    fontsCss: FONTS_CSS,
    sections: sectionMap,
    chunkSlides: CLI_CONFIG.chunkSlides,
    tables,
    totalBytes: before,
    ...(Object.keys(thumbs).length ? { thumbs } : {}),
    engine: input.engine ?? { version: ENGINE_VERSION },
    projectSha256,
  };
  let manifestText = JSON.stringify(manifest);
  for (let i = 0; i < 3; i++) {
    const total = before + enc.encode(manifestText).byteLength;
    if (manifest.totalBytes === total) break;
    manifest.totalBytes = total;
    manifestText = JSON.stringify(manifest);
  }
  const mv = validateBuildManifest(manifest);
  if (!mv.ok)
    throw new WebPublishRefused(
      'O manifesto do site saiu inválido (erro do VNbobo).',
      mv.errors.map((e) => `${e.path}: ${e.message}`),
    );
  writeText('build.json', manifestText);
  void fontFiles;
  return { files, manifest, notes, bytes };
}

/** O `PUBLICAR.md` do site montado no navegador (o passo a passo sem terminal). */
export function webPublishGuide(project: Pick<Project, 'title'>): string {
  return `# Publicar "${project.title}"

Esta pasta é o **site do jogo**, gerado pelo VNbobo no navegador (player + \`game/\`). Funciona em qualquer hospedagem de
arquivos estáticos, na raiz ou numa subpasta. PWA, tela cheia e "Adicionar à tela inicial" exigem **HTTPS** (as opções
abaixo dão HTTPS de graça).

## Do jeito mais simples

1. **Netlify Drop** (https://app.netlify.com/drop): arraste esta pasta (descompactada) para a página. Pronto: o
   link aparece na hora.
2. **Cloudflare Pages**: Workers & Pages › Create › Pages › "Upload assets" e arraste esta pasta.
3. **GitHub Pages**: crie um repositório público, envie o CONTEÚDO desta pasta (o arquivo
   \`.github/workflows/deploy.yml\` já está incluído) e em Settings › Pages escolha Source: **GitHub Actions**.
4. **itch.io**: use o botão "Baixar para o itch.io (.zip)" do Publicar (é outro pacote).

Abra o link no celular e jogue um pouco antes de mandar para os outros.

## O que muda em relação ao VNbobo para Windows

- Sem a imagem da prévia do link (WhatsApp/Discord): ela precisa do endereço final e do conversor de imagens do VNbobo
  para Windows.
- Áudio e imagens vão como estão ou convertidos pelo próprio navegador: o site pode ficar um pouco mais pesado.
- Publicar direto numa conta (GitHub, Cloudflare, Vercel) só no VNbobo para Windows.

O arquivo \`LICENSES.txt\` (licenças do player do VNbobo e dos componentes dele) vai junto com o site — deixe-o lá.
`;
}

/** Os arquivos do pacote: o site comum (com o kit) ou o do itch.io (sem o kit; licenças das fontes juntas). */
export function sitePackage(
  site: WebSite,
  kind: 'site' | 'itch',
  project: Pick<Project, 'title'>,
  opts: { hideFromSearch?: boolean } = {},
): Map<string, Uint8Array> {
  const out = new Map(site.files);
  if (kind === 'site') {
    for (const [rel, text] of Object.entries(deployKitFiles({ hideFromSearch: opts.hideFromSearch ?? true })))
      out.set(rel, enc.encode(text));
    out.set('PUBLICAR.md', enc.encode(webPublishGuide(project)));
    return out;
  }
  // itch.io: as licenças das fontes num arquivo só (`game/fonts/LICENSES.txt`, como o `@vnbobo/deploy`)
  const lic = [...out.keys()].filter((p) => /^game\/fonts\/LICENSE[^/]*\.txt$/i.test(p)).sort();
  if (lic.length) {
    const parts = [
      'Licenças das fontes livres usadas neste jogo (juntadas num arquivo só para o pacote do itch.io).',
      '',
    ];
    for (const p of lic) {
      const text = dec.decode(out.get(p)).replace(/\r\n/g, '\n').trimEnd();
      parts.push(`===== ${p.slice(p.lastIndexOf('/') + 1)} =====`, '', text, '', '');
      out.delete(p);
    }
    out.set('game/fonts/LICENSES.txt', enc.encode(parts.join('\n')));
  }
  return out;
}
