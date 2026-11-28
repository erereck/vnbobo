/**
 * Depois da F8 (PE43) — PACOTES DE MÍDIA do pacote do itch.io (o itch recusa sites com mais de 1.000 arquivos; um jogo
 * com ~1.000 imagens não cabia). Desenho: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7 (PE43–PE46)" e
 * "Pedidos da adoção do itch.io (PE47–PE50)"; formato: FORMATO §12 (`BuiltFile.pack`, `BuildManifest.packs`,
 * `MediaPackInfo.sections`, `mediaPackIssues`).
 *
 * O que entra num pacote: SÓ as imagens de `images` (raster, menores que `PACK_MAX_FILE_BYTES`) de assets citados por
 * algum slide pela MESMA conta que o runtime usa antes de montar: o slide RESOLVIDO (PE48 — `createSlideResolver` com
 * o projeto: personagens, layouts, assets; `collectAssetIds(resolvido)` = o `mountAssetIds` do runtime menos o mundo).
 * Assim o retrato/pose de personagem que uma fala mostra e os objetos de layout entram. PE53: a conta é a do formato,
 * `playAssetIds(resolvido).shown` (a MESMA do "Baixar capítulo" do player) — entra também a pose que a fala só CITA
 * (`line.expression` sem vaga de retrato no layout): ela conta no uso do capítulo/seção/slide e no `sections`. Ficam SOLTOS, cada um com um
 * MOTIVO (`LooseReason`, dito no resumo do export): áudio, vídeo, fontes, JSON, miniaturas (`thumbs`), a imagem de
 * formato não-raster (`formato`), ≥ 1 MB (`grande`), as do tema/telas (`tema`), das tabelas (`tabela`), dos scripts
 * (`script`), de parâmetro de módulo/desafio (`parametro`), trocadas por expressão (`expressao`), de slide que não
 * resolve (`nao-resolvido`), a usada por vários capítulos sozinha no grupo dela (`compartilhada`) e a que nenhum slide
 * cita (`fora-dos-slides` — inclusive pose de personagem que nenhuma fala usa).
 *
 * Agrupamento (PE49): cada arquivo vai para o grupo do CONJUNTO DE CAPÍTULOS que o usa — `ch:<id>` (um só) ou
 * `set:<ids>` (vários; com UM arquivo só, fica solto). Dentro de um capítulo, a imagem REUSADA (volta depois de mais de
 * `PACK_REUSE_GAP_SLIDES` slides sem ela) vai para os pacotes de reuso do capítulo (PE47: um slide frio que junta
 * imagens de vários pontos pede poucos pacotes). Cada grupo na ordem do 1º uso (capítulos → seções → pedaços → slides
 * → assets → variantes); o pacote fecha ao passar de `PACK_TARGET_BYTES` (um slide não se divide entre pacotes do
 * grupo, salvo o que sozinho passa do alvo); arquivo lógico repetido entra uma vez. Se a lista passaria de `maxFiles`,
 * os grupos `set:` voltam ao grupo do 1º capítulo que os usa (o PE43), do menor para o maior, até caber (`demoted`).
 * "Baixar capítulo" (o plano por asset do player) pede assim só pacotes com imagens daquele capítulo.
 * `MediaPackInfo.sections` = as seções que citam algum arquivo do pacote. Nome `game/media/packs/<n>.<hash8>.bin` (n a
 * partir de 1 na ordem de abertura; hash8 = 8 hex do sha256 do pacote). Concatenação CRUA: os bytes
 * `[offset, offset + bytes)` são os do arquivo solto (sem perda). A marca do leitor continua `vnbobo-media-packs/1`.
 *
 * Node (lê o site do disco). Determinístico: mesmo site = mesmos pacotes = mesmo `build.json`.
 */
import { createHash } from 'node:crypto';
import {
  MEDIA_PACK_DIR,
  createSlideResolver,
  playAssetIds,
  type AssetId,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type ResolveContext,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import {
  BUILD_MANIFEST_FILE,
  PACK_IMAGE_MIMES,
  PACK_MAX_FILE_BYTES,
  PACK_READER_MARKER,
  PACK_REUSE_GAP_SLIDES,
  PACK_TARGET_BYTES,
} from './config.ts';
import { readSiteFile, sha256Hex } from './site.ts';

/** Um pacote planejado: caminho no SITE e os arquivos (caminhos do site, na ordem do pacote). */
export interface PlannedMediaPack {
  /** Caminho no site, ex. `game/media/packs/3.1a2b3c4d.bin`. */
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  /** Caminhos do SITE (`game/media/…`) dos arquivos, na ordem da concatenação. */
  readonly members: readonly string[];
  /**
   * PE49: as seções (`"<cap>/<seção>"`) cujos slides resolvidos citam algum arquivo do pacote, na ordem do projeto
   * (vira `MediaPackInfo.sections`). Ausente nos planos de antes.
   */
  readonly sections?: readonly string[];
  /** PE49: o grupo do pacote (`ch:<id>`, `ch:<id>+r` = reuso, `set:<ids>`) — diagnóstico e testes. */
  readonly group?: string;
}

/** PE48: por que uma imagem de `images` ficou SOLTA (fora dos pacotes). */
export type LooseReason =
  | 'tema'
  | 'tabela'
  | 'script'
  | 'parametro'
  | 'expressao'
  | 'grande'
  | 'formato'
  | 'fora-dos-slides'
  | 'compartilhada'
  | 'nao-resolvido';

/** A ordem dos motivos no resumo (e a prioridade quando um arquivo tem mais de um). */
export const LOOSE_REASONS: readonly LooseReason[] = [
  'formato',
  'grande',
  'expressao',
  'tema',
  'tabela',
  'script',
  'parametro',
  'nao-resolvido',
  'compartilhada',
  'fora-dos-slides',
];

/** PE48: as imagens soltas de um motivo (arquivos distintos do site e a soma dos bytes). */
export interface LooseImages {
  readonly reason: LooseReason;
  readonly files: number;
  readonly bytes: number;
}

/** Resultado do agrupamento (nada aqui guarda bytes: o `commit` remonta dos arquivos do disco e confere o hash). */
export interface MediaPackLayout {
  readonly packs: readonly PlannedMediaPack[];
  /** Arquivos lógicos agrupados (= soma dos `members`). */
  readonly files: number;
  /** Bytes agrupados (= soma dos pacotes). */
  readonly bytes: number;
  /** O maior pacote (bytes). */
  readonly largest: number;
  /**
   * O 1º slide que troca imagem por EXPRESSÃO (`collectDynamicAssetIds` não vazio): as imagens dele ficam soltas — a
   * recusa do limite cita o slide. Ausente = nenhum.
   */
  readonly dynamicSlide?: { readonly chapter: string; readonly slide: string };
  /** PE48: as imagens de `images` que ficaram soltas, por motivo (só os motivos com arquivo, na ordem de `LOOSE_REASONS`). */
  readonly loose: readonly LooseImages[];
  /**
   * PE49: grupos `set:` (imagem de vários capítulos) que voltaram ao pacote do 1º capítulo para a lista caber em
   * `maxFiles` (e os arquivos deles). Ausente = nenhum.
   */
  readonly demoted?: { readonly groups: number; readonly files: number };
}

const ASSET_LEN = 16;
const ASSET_RE = /^[0-9a-f]{16}$/;
const ASSET_IN_TEXT_RE = /[0-9a-f]{16}/g;

/** O asset de uma chave de `images` (`<asset>` ou `<asset>-<hash16 dos colorOps>`); `null` = chave fora do padrão. */
export function assetOfImageKey(key: string): AssetId | null {
  const a = key.slice(0, ASSET_LEN);
  if (!ASSET_RE.test(a)) return null;
  return key.length === ASSET_LEN || key[ASSET_LEN] === '-' ? a : null;
}

/** As chaves de `images` de cada asset (na ordem do manifesto). */
export function imageKeysByAsset(images: Readonly<Record<string, BuiltFile>>): Map<AssetId, string[]> {
  const out = new Map<AssetId, string[]>();
  for (const key of Object.keys(images)) {
    const a = assetOfImageKey(key);
    if (a === null) continue;
    const list = out.get(a);
    if (list) list.push(key);
    else out.set(a, [key]);
  }
  return out;
}

/** Toda string (em qualquer profundidade) que é a chave de um asset de IMAGEM do projeto. */
function walkImageStrings(project: Pick<Project, 'assets'>, value: unknown, out: Set<AssetId>): void {
  if (typeof value === 'string') {
    if (project.assets[value]?.kind === 'image') out.add(value);
  } else if (Array.isArray(value)) for (const v of value) walkImageStrings(project, v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) walkImageStrings(project, v, out);
}

const parseJson = async (siteDir: string, path: string): Promise<unknown> =>
  JSON.parse(Buffer.from(await readSiteFile(siteDir, path)).toString('utf8')) as unknown;

/** Chaves do `project.json` que a resolução do slide cobre (PE48): não são "fora dos slides". */
const RESOLVED_KEYS = new Set(['assets', 'characters', 'layouts']);

/** Um slide na ordem do projeto: capítulo, seção e o que ele cita pela conta do runtime (o resolvido). */
interface SlideUse {
  readonly chapter: string;
  readonly section: string;
  readonly assets: readonly AssetId[];
}

/** O uso de um arquivo agrupável: capítulos e seções (na ordem do 1º uso) e os índices dos slides que o citam. */
interface FileUse {
  readonly built: BuiltFile;
  readonly chapters: string[];
  readonly sections: string[];
  /** Índices (em `order`) dos slides que o citam, crescentes, sem repetir. */
  readonly slides: number[];
}

/**
 * Planeja os pacotes de um site construído. `sizes` = tamanho de cada arquivo do site (caminho do site → bytes): só
 * entra arquivo que EXISTE com o tamanho que o `build.json` diz. `maxFiles` (PE49) = o limite de arquivos do destino
 * (a lista final = `sizes` − agrupados + pacotes): acima dele, os grupos `set:` voltam ao pacote do 1º capítulo.
 * Vazio (`packs: []`) = nada pôde ser agrupado.
 */
export async function planMediaPacks(
  siteDir: string,
  manifest: BuildManifest,
  sizes: ReadonlyMap<string, number>,
  opts: { targetBytes?: number; maxFileBytes?: number; maxFiles?: number; reuseGapSlides?: number } = {},
): Promise<MediaPackLayout> {
  const target = opts.targetBytes ?? PACK_TARGET_BYTES;
  const maxFile = opts.maxFileBytes ?? PACK_MAX_FILE_BYTES;
  const reuseGap = opts.reuseGapSlides ?? PACK_REUSE_GAP_SLIDES;
  const project = (await parseJson(siteDir, 'game/project.json')) as Project;
  const empty: MediaPackLayout = { packs: [], files: 0, bytes: 0, largest: 0, loose: [] };
  if (!project || typeof project !== 'object' || !project.assets || !Array.isArray(project.chapters)) return empty;

  // 1. Imagens citadas FORA da conta dos slides (ficam soltas), com o motivo (o 1º visto vale).
  const outside = new Map<AssetId, LooseReason>();
  const mark = (ids: Iterable<AssetId>, reason: LooseReason): void => {
    for (const a of ids) if (!outside.has(a)) outside.set(a, reason);
  };
  const strings = (value: unknown): Set<AssetId> => {
    const s = new Set<AssetId>();
    walkImageStrings(project, value, s);
    return s;
  };
  mark(strings((project as { player?: unknown }).player), 'tema');
  for (const [k, v] of Object.entries(project))
    if (!RESOLVED_KEYS.has(k) && k !== 'player') mark(strings(v), 'fora-dos-slides');
  for (const file of Object.values(manifest.tables ?? {})) {
    try {
      mark(strings(await parseJson(siteDir, `game/${file}`)), 'tabela');
    } catch {
      // tabela ilegível: o player também não a usa
    }
  }
  for (const file of Object.values(manifest.scripts ?? {})) {
    try {
      const text = Buffer.from(await readSiteFile(siteDir, `game/${file}`)).toString('utf8');
      const s = new Set<AssetId>();
      for (const m of text.matchAll(ASSET_IN_TEXT_RE)) if (project.assets[m[0]]?.kind === 'image') s.add(m[0]);
      mark(s, 'script');
    } catch {
      // script ausente: nada
    }
  }

  // 2. Os slides (todos os pedaços lidos antes: a base de um slide vinculado pode morar noutra seção), na ordem do
  // projeto: o que cada um cita pela conta do runtime — o slide RESOLVIDO (PE48).
  const listed: { chapter: string; section: string; slides: Slide[] }[] = [];
  const byId = new Map<SlideId, Slide>();
  for (const ch of project.chapters)
    for (const sec of ch.sections ?? [])
      for (const file of manifest.sections[`${ch.id}/${sec.id}`] ?? []) {
        let json: unknown;
        try {
          json = await parseJson(siteDir, `game/${file}`);
        } catch {
          continue;
        }
        const slides: Slide[] = Array.isArray(json) ? (json as Slide[]) : [...((json as SectionFile).slides ?? [])];
        for (const s of slides) if (s && typeof s === 'object' && typeof s.id === 'string') byId.set(s.id, s);
        listed.push({ chapter: ch.id, section: `${ch.id}/${sec.id}`, slides });
      }
  const resolver = createSlideResolver((id) => byId.get(id));
  // o contexto da resolução é o projeto (como o runtime); um site sem palco/personagens (fora da forma) não quebra
  const resolveCtx: ResolveContext = {
    ...project,
    stage: project.stage ?? { w: 960, h: 540 },
    characters: Array.isArray(project.characters) ? project.characters : [],
  };
  const order: SlideUse[] = [];
  let dynamicSlide: { chapter: string; slide: string } | undefined;
  for (const { chapter, section, slides } of listed)
    for (const raw of slides) {
      const all = strings(raw);
      let counted: Set<AssetId>;
      try {
        const r = resolver.resolve(resolveCtx, raw.id);
        if (r.slide !== raw) walkImageStrings(project, r.slide, all);
        // PE53: a conta ÚNICA do formato (a mesma do "Baixar capítulo"): o resolvido + o retrato de cada fala
        const ids = playAssetIds(r, project);
        counted = ids.shown;
        const dyn = ids.dynamic;
        mark(dyn, 'expressao');
        if (dyn.size && !dynamicSlide) dynamicSlide = { chapter, slide: String(raw.id) };
      } catch {
        // slide que não resolve ou fora da forma (o player também não o monta): as imagens dele ficam soltas
        mark(all, 'nao-resolvido');
        continue;
      }
      // strings do slide que são imagem mas não entram na conta (parâmetros de módulo/desafio): soltas
      mark(
        [...all].filter((a) => !counted.has(a)),
        'parametro',
      );
      order.push({ chapter, section, assets: [...counted] });
    }

  // 3. Arquivos que podem ir: todos os usuários deles são variantes de assets agrupáveis; nada fora de `images`.
  const keysOf = imageKeysByAsset(manifest.images);
  const blocked = new Map<string, LooseReason>();
  const block = (file: string, reason: LooseReason): void => {
    if (!blocked.has(file)) blocked.set(file, reason);
  };
  for (const b of Object.values(manifest.media ?? {})) block(b.file, 'fora-dos-slides');
  for (const b of Object.values(manifest.thumbs ?? {})) block(b.file, 'fora-dos-slides');
  if (manifest.fontsCss) block(manifest.fontsCss, 'fora-dos-slides');
  for (const [key, b] of Object.entries(manifest.images)) {
    const a = assetOfImageKey(key);
    if (a === null || project.assets[a]?.kind !== 'image') block(b.file, 'fora-dos-slides');
    else if (!PACK_IMAGE_MIMES.includes(b.mime)) block(b.file, 'formato');
    else if (b.bytes >= maxFile) block(b.file, 'grande');
    else if (outside.has(a)) block(b.file, outside.get(a) as LooseReason);
    else if (b.pack || sizes.get(`game/${b.file}`) !== b.bytes || b.file.startsWith(MEDIA_PACK_DIR))
      block(b.file, 'fora-dos-slides');
  }

  // 4. O uso de cada arquivo agrupável (capítulos, seções, slides).
  const uses = new Map<string, FileUse>();
  order.forEach(({ chapter, section, assets }, i) => {
    for (const a of assets)
      for (const key of keysOf.get(a) ?? []) {
        const b = manifest.images[key] as BuiltFile;
        if (blocked.has(b.file)) continue;
        let u = uses.get(b.file);
        if (!u) {
          u = { built: b, chapters: [], sections: [], slides: [] };
          uses.set(b.file, u);
        }
        if (!u.chapters.includes(chapter)) u.chapters.push(chapter);
        if (!u.sections.includes(section)) u.sections.push(section);
        if (u.slides[u.slides.length - 1] !== i) u.slides.push(i);
      }
  });
  const reused = (u: FileUse): boolean => {
    for (let k = 1; k < u.slides.length; k++)
      if ((u.slides[k] as number) - (u.slides[k - 1] as number) - 1 > reuseGap) return true;
    return false;
  };
  const setKey = (u: FileUse): string | null =>
    u.chapters.length > 1 ? `set:${[...u.chapters].sort().join(',')}` : null;
  const sectionRank = new Map<string, number>();
  for (const { section } of listed) if (!sectionRank.has(section)) sectionRank.set(section, sectionRank.size);
  const setFiles = new Map<string, { files: number; bytes: number }>();
  for (const u of uses.values()) {
    const k = setKey(u);
    if (k === null) continue;
    const g = setFiles.get(k) ?? { files: 0, bytes: 0 };
    g.files++;
    g.bytes += u.built.bytes;
    setFiles.set(k, g);
  }

  // 5. Pacotes por grupo, na ordem do 1º uso. `demoted` = grupos `set:` que voltam ao 1º capítulo.
  const plan = (demoted: ReadonlySet<string>) => {
    const groupOf = (u: FileUse): string | null => {
      const k = setKey(u);
      if (k !== null && !demoted.has(k)) return (setFiles.get(k)?.files ?? 0) > 1 ? k : null;
      return `ch:${u.chapters[0] as string}${reused(u) ? '+r' : ''}`;
    };
    interface Group {
      readonly group: string;
      readonly files: string[];
      bytes: number;
    }
    const groups: Group[] = [];
    const open = new Map<string, Group>();
    const placed = new Set<string>();
    const shared = new Set<string>();
    const close = (key: string): void => {
      open.delete(key);
    };
    const start = (key: string): Group => {
      const g: Group = { group: key, files: [], bytes: 0 };
      groups.push(g);
      open.set(key, g);
      return g;
    };
    for (const { assets } of order) {
      // os arquivos NOVOS deste slide, por grupo (na ordem em que aparecem)
      const fresh = new Map<string, BuiltFile[]>();
      for (const a of assets)
        for (const key of keysOf.get(a) ?? []) {
          const b = manifest.images[key] as BuiltFile;
          if (blocked.has(b.file) || placed.has(b.file) || shared.has(b.file)) continue;
          const u = uses.get(b.file);
          if (!u) continue;
          const g = groupOf(u);
          if (g === null) {
            shared.add(b.file);
            continue;
          }
          placed.add(b.file);
          const list = fresh.get(g);
          if (list) list.push(b);
          else fresh.set(g, [b]);
        }
      for (const [key, list] of fresh) {
        // o pacote do grupo fecha ANTES do slide se ele não couber inteiro (um slide pede um pacote por grupo, salvo
        // o slide que sozinho passa do alvo — esse se divide arquivo a arquivo)
        const slideBytes = list.reduce((s, b) => s + b.bytes, 0);
        let cur = open.get(key);
        if (cur && cur.files.length && cur.bytes + slideBytes > target) close(key);
        for (const b of list) {
          cur = open.get(key);
          if (cur && cur.files.length && cur.bytes + b.bytes > target) close(key);
          cur = open.get(key) ?? start(key);
          cur.files.push(b.file);
          cur.bytes += b.bytes;
        }
      }
    }
    return { groups: groups.filter((g) => g.files.length), placed, shared };
  };
  const demoted = new Set<string>();
  let planned = plan(demoted);
  const finalFiles = (p: typeof planned): number => sizes.size - p.placed.size + p.groups.length;
  if (opts.maxFiles !== undefined) {
    // do menor para o maior (bytes; empate pelo nome do grupo), em lotes que estimam o que cada um economiza
    const candidates = [...setFiles.entries()].sort((x, y) => x[1].bytes - y[1].bytes || (x[0] < y[0] ? -1 : 1));
    let next = 0;
    while (finalFiles(planned) > opts.maxFiles && next < candidates.length) {
      let excess = finalFiles(planned) - opts.maxFiles;
      while (excess > 0 && next < candidates.length) {
        const [k, g] = candidates[next++] as [string, { files: number; bytes: number }];
        demoted.add(k);
        excess -= g.files > 1 ? Math.max(1, planned.groups.filter((x) => x.group === k).length) : 1;
      }
      planned = plan(demoted);
    }
  }

  // 6. Hash de cada pacote (lendo os arquivos, um pacote por vez) e as seções dele.
  const packs: PlannedMediaPack[] = [];
  let n = 0;
  for (const g of planned.groups) {
    n++;
    const h = createHash('sha256');
    for (const f of g.files) h.update(await readSiteFile(siteDir, `game/${f}`));
    const sha256 = h.digest('hex');
    const secs = new Set<string>();
    for (const f of g.files) for (const s of uses.get(f)?.sections ?? []) secs.add(s);
    packs.push({
      path: `game/${MEDIA_PACK_DIR}${n}.${sha256.slice(0, 8)}.bin`,
      bytes: g.bytes,
      sha256,
      members: g.files.map((f) => `game/${f}`),
      sections: [...secs].sort((x, y) => (sectionRank.get(x) ?? 0) - (sectionRank.get(y) ?? 0)),
      group: g.group,
    });
  }

  // 7. As soltas por motivo (arquivos distintos de `images`).
  const looseBy = new Map<LooseReason, { files: number; bytes: number }>();
  const seen = new Set<string>();
  for (const b of Object.values(manifest.images)) {
    if (seen.has(b.file) || planned.placed.has(b.file)) continue;
    seen.add(b.file);
    const reason: LooseReason =
      blocked.get(b.file) ?? (planned.shared.has(b.file) ? 'compartilhada' : 'fora-dos-slides');
    const r = looseBy.get(reason) ?? { files: 0, bytes: 0 };
    r.files++;
    r.bytes += b.bytes;
    looseBy.set(reason, r);
  }
  const loose = LOOSE_REASONS.filter((r) => looseBy.has(r)).map((reason) => ({
    reason,
    ...(looseBy.get(reason) as { files: number; bytes: number }),
  }));
  let demotedFiles = 0;
  for (const k of demoted) demotedFiles += setFiles.get(k)?.files ?? 0;
  return {
    packs,
    files: planned.placed.size,
    bytes: packs.reduce((s, p) => s + p.bytes, 0),
    largest: packs.reduce((m, p) => Math.max(m, p.bytes), 0),
    ...(dynamicSlide ? { dynamicSlide } : {}),
    loose,
    ...(demoted.size ? { demoted: { groups: demoted.size, files: demotedFiles } } : {}),
  };
}

/** Os bytes de um pacote (a concatenação crua dos arquivos, lidos do disco). */
export async function mediaPackBytes(siteDir: string, pack: Pick<PlannedMediaPack, 'members'>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (const m of pack.members) parts.push(await readSiteFile(siteDir, m));
  const out = Buffer.concat(parts);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

/**
 * O `build.json` DO PACOTE: o mesmo manifesto com `packs` e `BuiltFile.pack` em toda chave de `images` cujo arquivo
 * foi agrupado (o resto, inclusive a ordem das chaves, igual). PE49: `MediaPackInfo.sections` quando o plano as tem.
 * JSON compacto, como o `vnbobo build` grava.
 */
export function packedBuildJson(manifestText: string, layout: Pick<MediaPackLayout, 'packs'>): Uint8Array {
  const manifest = JSON.parse(manifestText) as BuildManifest;
  const where = new Map<string, { file: string; offset: number }>();
  const packs: NonNullable<BuildManifest['packs']> = {};
  const sizeOf = new Map<string, number>();
  for (const b of Object.values(manifest.images)) sizeOf.set(b.file, b.bytes);
  for (const p of layout.packs) {
    const rel = p.path.slice('game/'.length);
    // só seções que o manifesto tem (a regra cruzada do `mediaPackIssues`)
    const sections = (p.sections ?? []).filter((s) => s in manifest.sections);
    packs[rel] = { bytes: p.bytes, sha256: p.sha256, ...(sections.length ? { sections } : {}) };
    let offset = 0;
    for (const m of p.members) {
      const file = m.slice('game/'.length);
      where.set(file, { file: rel, offset });
      offset += sizeOf.get(file) ?? 0;
    }
  }
  for (const b of Object.values(manifest.images)) {
    const ref = where.get(b.file);
    if (ref) b.pack = { ...ref };
  }
  if (layout.packs.length) manifest.packs = packs;
  return Buffer.from(JSON.stringify(manifest), 'utf8');
}

/** Hash e tamanho do `build.json` reescrito (para o plano). */
export function packedBuildJsonFile(manifestText: string, layout: Pick<MediaPackLayout, 'packs'>) {
  const bytes = packedBuildJson(manifestText, layout);
  return { path: BUILD_MANIFEST_FILE, size: bytes.length, hash: sha256Hex(bytes), bytes };
}

/**
 * O player deste site lê pacotes de mídia? (algum `.js` do site contém `PACK_READER_MARKER`). Um site gerado com um
 * player de antes do PE43 pediria os arquivos agrupados como arquivos soltos (404): não agrupar.
 */
export async function siteReadsMediaPacks(siteDir: string, paths: Iterable<string>): Promise<boolean> {
  const marker = Buffer.from(PACK_READER_MARKER, 'utf8');
  for (const p of paths) {
    if (!p.endsWith('.js') || p.startsWith('game/')) continue;
    if (Buffer.from(await readSiteFile(siteDir, p)).includes(marker)) return true;
  }
  return false;
}
