/**
 * As caixas de um capítulo e a chave de cache de cada miniatura (F8.13a). Uma CAIXA = um slide com fala
 * (`Slide.line`), na ordem do capítulo (seções na ordem de `project.chapters[].sections[]`, slides na ordem da seção).
 *
 * A miniatura é cacheada pelo SLIDE RESOLVIDO (`createSlideResolver` do formato — o mesmo que o player usa para montar):
 * a chave junta o PALCO do slide resolvido (`stageView`: sem a fala e o layout, que a miniatura esconde), o `project.json` (personagens, layouts, tema), o tamanho e a data de cada asset que
 * ele cita, a identidade do player construído, o tamanho da captura, o instante e a versão do cache. Mudou qualquer um →
 * outra chave, captura nova; nada mudou → a mesma imagem sem abrir o Edge.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  createSlideResolver,
  lineText,
  type ChapterId,
  type Project,
  type ResolvedSlide,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { UsageError, type LoadedProject } from '../../config.ts';
import { SHEET_CONFIG } from './config.ts';

export interface SheetBox {
  /** Posição 1-based no capítulo. */
  n: number;
  slide: SlideId;
  section: string;
  sectionTitle: string;
  /** Arquivo da seção (relativo à pasta do projeto). */
  sectionFile: string;
  /** Posição 1-based da caixa na seção. */
  inSection: number;
  speaker: string | null;
  speakerName: string;
  text: string;
  /** Origem do slide importado (`arquivo #posição`), quando há. */
  origin?: string;
  notes?: string;
  /** Objetos que vieram do layout (a caixa de fala, o nome, o retrato…): fora do resumo do palco. */
  layoutObjects: ReadonlySet<string>;
  /** Fundo do slide resolvido (asset), quando é imagem. */
  background: string | null;
  key: string;
}

export interface KeyContext {
  playerId: string;
  viewport: { w: number; h: number };
  t: number | null;
}

const sha = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');

/**
 * O PALCO do slide resolvido: o que a miniatura mostra. Fora ficam a fala e o layout (caixa, nome, retrato, ▶ e os
 * efeitos que os animam — a miniatura é capturada com eles escondidos; o texto está na própria linha da folha) e o que
 * não se desenha num quadro parado (ID, nome, transição, avanço, música, ações). Caixas seguidas no mesmo palco têm a
 * MESMA chave: uma captura só.
 */
export function stageView(slide: Slide, layout: ReadonlySet<string>): unknown {
  const drop = (v: unknown): unknown => {
    if (Array.isArray(v))
      return v
        .filter((x) => {
          const target = (x as { target?: { object?: unknown } } | null)?.target;
          const id = (x as { id?: unknown } | null)?.id;
          return (
            !(typeof target?.object === 'string' && layout.has(target.object)) &&
            !(typeof id === 'string' && layout.has(id))
          );
        })
        .map(drop);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => !layout.has(k))
          .map(([k, x]) => [k, drop(x)]),
      );
    return v;
  };
  const rest: Record<string, unknown> = { ...slide };
  for (const k of [
    'id',
    'name',
    'hidden',
    'tags',
    'notes',
    'origin',
    'transition',
    'advance',
    'bgm',
    'onEnter',
    'onExit',
    'input',
  ])
    delete rest[k];
  return drop(rest);
}

/** Todo texto citado em qualquer lugar do valor (para achar os assets do slide resolvido). */
function strings(v: unknown, out: Set<string>): void {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
}

/** Nome legível de um asset: o alias do catálogo do roteiro, o nome original sem extensão, ou o ID. */
export function assetLabel(project: Project, id: string): string {
  const a = project.assets[id] as (Project['assets'][string] & { origin?: { part?: string }[] }) | undefined;
  const part = a?.origin?.find((o) => typeof o.part === 'string' && o.part)?.part;
  if (part) return part;
  if (a?.originalName) return a.originalName.replace(/\.[^.]+$/, '');
  return id;
}

/** O capítulo existe? Senão, erro de uso com a lista. */
export function requireChapter(project: Project, chapter: ChapterId): void {
  if (!project.chapters.some((c) => c.id === chapter))
    throw new UsageError(
      `--capitulo: capítulo "${chapter}" não existe (${project.chapters.map((c) => c.id).join(', ') || 'nenhum'})`,
    );
}

/** Resolve slides do projeto com um resolvedor só (cada moldura da cadeia uma vez). */
export function slideResolver(loaded: LoadedProject): (id: SlideId) => ResolvedSlide {
  const byId = new Map<SlideId, Slide>();
  for (const sec of loaded.sections) for (const s of sec.slides) byId.set(s.id, s);
  const resolver = createSlideResolver((id) => byId.get(id));
  return (id) => resolver.resolve(loaded.project, id);
}

/** As caixas do capítulo, com a chave de cache de cada miniatura. */
export function chapterBoxes(loaded: LoadedProject, chapter: ChapterId, ctx: KeyContext): SheetBox[] {
  const { project } = loaded;
  requireChapter(project, chapter);
  const resolve = slideResolver(loaded);
  const projectHash = sha(readFileSync(join(loaded.dir, 'project.json')));
  const assetStamp = new Map<string, string>();
  const stamp = (id: string): string => {
    let s = assetStamp.get(id);
    if (s !== undefined) return s;
    const a = project.assets[id];
    try {
      const st = statSync(join(loaded.dir, a?.file ?? ''));
      s = `${st.size}:${Math.round(st.mtimeMs)}`;
    } catch {
      s = 'ausente';
    }
    assetStamp.set(id, s);
    return s;
  };
  const chars = new Map(project.characters.map((c) => [c.id, c] as const));
  const ch = project.chapters.find((c) => c.id === chapter);
  const titles = new Map((ch?.sections ?? []).map((s) => [s.id, { title: s.title, file: s.file }] as const));
  const boxes: SheetBox[] = [];
  for (const sec of loaded.sections) {
    if (sec.chapter !== chapter) continue;
    let inSection = 0;
    for (const raw of sec.slides) {
      if (!raw.line) continue;
      inSection++;
      const r = resolve(raw.id);
      const refs = new Set<string>();
      strings(r.slide, refs);
      const assets = [...refs].filter((s) => s in project.assets).sort();
      const key = sha(
        JSON.stringify({
          v: SHEET_CONFIG.version,
          player: ctx.playerId,
          vp: ctx.viewport,
          t: ctx.t,
          project: projectHash,
          stage: stageView(r.slide, r.layoutObjects),
          assets: assets.map((a) => `${a}=${stamp(a)}`),
        }),
      ).slice(0, 32);
      const line = raw.line;
      const c = line.speaker ? chars.get(line.speaker) : undefined;
      const bg = r.slide.background.type === 'image' ? r.slide.background.image.asset : null;
      const info = titles.get(sec.section);
      boxes.push({
        n: boxes.length + 1,
        slide: raw.id,
        section: sec.section,
        sectionTitle: info?.title ?? sec.section,
        sectionFile: info?.file ?? '',
        inSection,
        speaker: line.speaker ?? null,
        speakerName: line.name ?? c?.name ?? line.speaker ?? '',
        text: lineText(line),
        ...(raw.origin ? { origin: `${raw.origin.file} #${raw.origin.index}` } : {}),
        ...(raw.notes ? { notes: raw.notes } : {}),
        layoutObjects: r.layoutObjects,
        background: bg,
        key,
      });
    }
  }
  return boxes;
}
