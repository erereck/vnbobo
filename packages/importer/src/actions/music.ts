/**
 * Música por zonas (FORMATO §5.4): o `Select Case CurrentSlide` do procedimento de música
 * do VBA (`TocarMusicas` no SUB) vira `bgm` EXPLÍCITO em todos os slides da zona (`null`
 * onde o VBA dá `StopAll`); fora das zonas o `bgm` fica ausente (continua o que tocava).
 *
 * Semântica do VBA preservada:
 * - `Select Case` = o PRIMEIRO `Case` que contém o slide vence (faixas sobrepostas do ep1:
 *   841 está em `789, 841 To 861` e em `795 To 841` → vale o primeiro).
 * - Slides com os marcadores da saída antecipada (`If ShapeExists2("BattleMusic") … Then
 *   Exit Function`) não trocam a música: aqui, os slides com as tags `params.music.holdTags`
 *   herdam o `bgm` do slide anterior (a introdução da batalha toca a faixa do marcador
 *   `BattleMusic`, gravada por `applyShapeRules`).
 * - `Songlist.Volume("X") = N` dentro do `Case` = volume da faixa naquela zona. Volumes são
 *   relativos ao maior volume usado no projeto: `TrackDef.volume` = maior volume da faixa,
 *   `BgmCue.volume` = volume da zona ÷ o da faixa (efetivo = o mesmo do VBA, normalizado).
 * - Game over (`gameOverSlideByChapter`) toca `params.music.gameOverTrack` — corrige o ep2,
 *   que parava essa faixa ao chegar no próprio game over (DECISOES #10).
 * - Capítulos em `params.music.silentChapters` (launcher) recebem `bgm: null`.
 * Faixas: arquivos de `dataDir/Musicas` pelo nome antes do primeiro ponto (alias do MCI);
 * faixa sem arquivo → aviso `media.external` e o `bgm`/`music` que a usa sai (nunca fica
 * referência a faixa inexistente).
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import {
  forEachAction,
  round,
  type AssetId,
  type BgmCue,
  type ChapterId,
  type Slide,
  type TrackDef,
  type TrackId,
} from '@vnbobo/format';
import type { FileContext, ImportContext, ProjectDraft } from '../context.ts';
import { procedureBody, type VbaProject } from '../vba/vba.ts';
import { profileParams } from './params.ts';

/** Zonas de música: faixas de índices do `Select Case` de `TocarMusicas` → `bgm` por slide. */
export interface MusicZone {
  /** Índices 1-based (numeração do VBA), inclusivos. */
  from: number;
  to: number;
  /** Faixa (`TrackId`) ou null = silêncio. */
  track: string | null;
  /** Volume do VBA naquela zona (MCI 0..100), quando o `Case` define. */
  volume?: number;
  /** Posição do `Case` (0 = primeiro): o primeiro que contém o slide vence. */
  order?: number;
}

export interface MusicProcedure {
  zones: MusicZone[];
  /** Shapes da saída antecipada (`ShapeExists2(...) Then Exit Function`). */
  holdShapes: string[];
  /** Trechos não entendidos (viram aviso `vba.parse`). */
  skipped: string[];
}

/** Remove comentário `'` fora de aspas e espaços. */
function stripComment(line: string): string {
  let inStr = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inStr = !inStr;
    else if (c === "'" && !inStr) return line.slice(0, i).trim();
  }
  return line.trim();
}

/** Separa `Case 1 To 3: PlayMusic "X"` no primeiro `:` fora de aspas. */
function splitColon(s: string): [string, string] {
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') inStr = !inStr;
    else if (c === ':' && !inStr) return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }
  return [s.trim(), ''];
}

/** Lê o procedimento de música (corpo do `Select Case CurrentSlide`). */
export function parseMusicProcedure(vba: VbaProject, procedure: string): MusicProcedure | null {
  const proc = procedureBody(vba, procedure);
  if (!proc) return null;
  const zones: MusicZone[] = [];
  const holdShapes: string[] = [];
  const skipped: string[] = [];
  let inSelect = false;
  let order = -1;
  let ranges: { from: number; to: number }[] = [];
  let track: string | null | undefined;
  const volumes = new Map<string, number>();

  const flush = (): void => {
    if (order < 0 || !ranges.length) return;
    if (track === undefined) {
      if (ranges.length)
        skipped.push(`Case sem PlayMusic/StopAll (${ranges.map((r) => `${r.from}-${r.to}`).join(', ')})`);
    } else {
      const vol = track !== null ? volumes.get(track.toLowerCase()) : undefined;
      for (const r of ranges) zones.push({ ...r, track, ...(vol !== undefined ? { volume: vol } : {}), order });
    }
    ranges = [];
    track = undefined;
    volumes.clear();
  };

  const statement = (st: string): void => {
    if (!st) return;
    let m = /^PlayMusic\s+"([^"]+)"$/i.exec(st);
    if (m) {
      track = m[1] as string;
      return;
    }
    if (/^\w+\.StopAll\b/i.test(st)) {
      track = null;
      return;
    }
    m = /^\w+\.Volume\(\s*"([^"]+)"\s*\)\s*=\s*(\d+(?:\.\d+)?)$/i.exec(st);
    if (m) {
      volumes.set((m[1] as string).toLowerCase(), Number(m[2]));
      return;
    }
    skipped.push(st);
  };

  for (const raw of proc.body.split('\n')) {
    const line = stripComment(raw);
    if (!line) continue;
    if (!inSelect) {
      if (/^Select\s+Case\b/i.test(line)) {
        inSelect = true;
        continue;
      }
      if (/Exit\s+(Function|Sub)/i.test(line))
        for (const m of line.matchAll(/ShapeExists2?\(\s*"([^"]+)"/gi)) holdShapes.push(m[1] as string);
      continue;
    }
    if (/^End\s+Select\b/i.test(line)) {
      flush();
      inSelect = false;
      continue;
    }
    const cm = /^Case\s+(.*)$/i.exec(line);
    if (cm) {
      flush();
      order++;
      const [head, rest] = splitColon(cm[1] as string);
      if (/^Else$/i.test(head)) skipped.push('Case Else');
      for (const item of head.split(',')) {
        const t = item.trim();
        if (!t) continue;
        const r = /^(\d+)\s+To\s+(\d+)$/i.exec(t);
        if (r) ranges.push({ from: Number(r[1]), to: Number(r[2]) });
        else if (/^\d+$/.test(t)) ranges.push({ from: Number(t), to: Number(t) });
        else if (!/^Else$/i.test(t)) skipped.push(`Case ${t}`);
      }
      for (const st of rest.split(/:\s*/)) statement(st.trim());
      continue;
    }
    for (const st of splitColon(line).filter(Boolean)) statement(st);
  }
  flush();
  return { zones, holdShapes, skipped };
}

/** Extrai as zonas do código VBA do capítulo (procedimento `params.music.procedure`). */
export function extractMusicZones(file: FileContext): MusicZone[] {
  const music = profileParams(file.ctx.options.profile).music;
  if (!music || !file.vba) return [];
  const parsed = parseMusicProcedure(file.vba, music.procedure);
  if (!parsed) return [];
  for (const s of parsed.skipped)
    file.ctx.warnings.add('vba.parse', `${music.procedure}: trecho não convertido: ${s}`, { chapter: file.chapter });
  const count = file.slides.length;
  for (const z of parsed.zones)
    if (z.from > count || z.to > count)
      file.ctx.warnings.add(
        'vba.parse',
        `${music.procedure}: faixa ${z.from}–${z.to} (${z.track ?? 'silêncio'}) passa do último slide (${count}); a parte inexistente é ignorada`,
        { chapter: file.chapter },
      );
  return parsed.zones;
}

/** Zona que vale para o slide de número `index` (o primeiro `Case`), ou undefined. */
export function zoneAt(zones: readonly MusicZone[], index: number): MusicZone | undefined {
  let best: MusicZone | undefined;
  for (const z of zones)
    if (index >= z.from && index <= z.to && (best === undefined || (z.order ?? 0) < (best.order ?? 0))) best = z;
  return best;
}

export interface MusicPassInput {
  /** Zonas por capítulo (`extractMusicZones`). */
  zones: Partial<Record<ChapterId, readonly MusicZone[]>>;
  /** Registra o arquivo da faixa e devolve o AssetId (undefined = sem arquivo). */
  resolveTrack?: (name: TrackId) => AssetId | undefined;
}

export interface MusicPassStats {
  slidesWithBgm: number;
  silentSlides: number;
  tracks: number;
  missingTracks: string[];
}

function slidesOfChapter(draft: ProjectDraft, chapter: ChapterId): Slide[] {
  return draft.sections
    .filter((s) => s.chapter === chapter)
    .flatMap((s) => s.slides)
    .sort((a, b) => (a.origin?.index ?? 0) - (b.origin?.index ?? 0));
}

/**
 * Passo de projeto: `bgm` das zonas, faixas de batalha (herança), game over, capítulos em
 * silêncio, declaração das faixas (`Project.tracks`) e limpeza de faixas sem arquivo.
 */
export function applyMusicZones(draft: ProjectDraft, ctx: ImportContext, input: MusicPassInput): MusicPassStats {
  const params = profileParams(ctx.options.profile);
  const music = params.music;
  const stats: MusicPassStats = { slidesWithBgm: 0, silentSlides: 0, tracks: 0, missingTracks: [] };
  if (!music) return stats;
  const defaultVol = music.defaultVolume;
  const cueVolume = new Map<Slide, number>();

  for (const ch of draft.project.chapters) {
    const slides = slidesOfChapter(draft, ch.id);
    const zones = input.zones[ch.id] ?? [];
    const silent = music.silentChapters.includes(ch.id);
    const goIndex = params.gameOverSlideByChapter[ch.id];
    const isHold = (s: Slide): boolean => (s.tags ?? []).some((t) => music.holdTags.includes(t));
    for (const s of slides) {
      const idx = s.origin?.index ?? 0;
      if (silent) {
        s.bgm = null;
        continue;
      }
      if (goIndex !== undefined && idx === goIndex && music.gameOverTrack) {
        s.bgm = { track: music.gameOverTrack };
        continue;
      }
      if (s.bgm !== undefined || isHold(s)) continue; // marcador de faixa (cue) ou batalha
      const z = zoneAt(zones, idx);
      if (!z) continue;
      if (z.track === null) s.bgm = null;
      else {
        s.bgm = { track: z.track };
        if (z.volume !== undefined) cueVolume.set(s, z.volume);
      }
    }
    // Herança nos slides de batalha (o VBA não troca a música neles).
    let prev: Slide | undefined;
    for (const s of slides) {
      if (isHold(s) && s.bgm === undefined && prev && prev.bgm !== undefined) {
        s.bgm = prev.bgm === null ? null : { ...prev.bgm };
        const v = cueVolume.get(prev);
        if (v !== undefined) cueVolume.set(s, v);
      }
      prev = s;
    }
  }

  // Faixas usadas (bgm + ações music) → TrackDef; sem arquivo → sai, com aviso.
  const used = new Map<string, Set<Slide>>();
  const allSlides = draft.sections.flatMap((s) => s.slides);
  for (const s of allSlides) {
    if (s.bgm) (used.get(s.bgm.track) ?? used.set(s.bgm.track, new Set()).get(s.bgm.track))?.add(s);
    forEachAction(s, (a) => {
      if (a.do === 'music' && a.track) (used.get(a.track) ?? used.set(a.track, new Set()).get(a.track))?.add(s);
    });
  }
  const declared = new Set(draft.project.tracks.map((t) => t.id));
  const available = new Map<string, AssetId>();
  for (const name of used.keys()) {
    if (declared.has(name)) continue;
    const asset = input.resolveTrack?.(name);
    if (asset) available.set(name, asset);
    else {
      stats.missingTracks.push(name);
      ctx.warnings.add(
        'media.external',
        `faixa "${name}" não encontrada em Data/${music.dir} (usada em ${used.get(name)?.size ?? 0} slide(s)); bgm/música removidos`,
      );
    }
  }
  const missing = new Set(stats.missingTracks);
  for (const s of allSlides) {
    if (s.bgm && missing.has(s.bgm.track)) delete s.bgm;
    forEachAction(s, (a) => {
      if (a.do === 'music' && a.track && missing.has(a.track)) {
        const replacement = { do: 'unsupported', macro: `music ${a.track}`, reason: 'faixa sem arquivo' };
        const obj = a as unknown as Record<string, unknown>;
        for (const k of Object.keys(obj)) if (k !== 'when' && k !== 'note') delete obj[k];
        Object.assign(obj, replacement);
      }
    });
  }

  // Volumes relativos (ver topo).
  const volOf = (s: Slide): number => cueVolume.get(s) ?? defaultVol;
  let ref = 0;
  const trackMax = new Map<string, number>();
  for (const s of allSlides) {
    if (!s.bgm) continue;
    const v = volOf(s);
    ref = Math.max(ref, v);
    trackMax.set(s.bgm.track, Math.max(trackMax.get(s.bgm.track) ?? 0, v));
  }
  for (const s of allSlides) {
    if (!s.bgm) continue;
    const max = trackMax.get(s.bgm.track) ?? ref;
    const rel = max > 0 ? round(volOf(s) / max, 3) : 1;
    const cue: BgmCue = { track: s.bgm.track, ...(rel !== 1 ? { volume: rel } : {}) };
    s.bgm = cue;
  }
  for (const [id, asset] of available) {
    const max = trackMax.get(id) ?? defaultVol;
    const volume = ref > 0 ? round(max / ref, 3) : 1;
    const def: TrackDef = {
      id,
      asset,
      title: id,
      ...(volume !== 1 ? { volume } : {}),
      ...(music.noLoop.some((n) => n.toLowerCase() === id.toLowerCase()) ? { loop: false } : {}),
      origin: `Data/${music.dir}/${id}`,
    };
    draft.project.tracks.push(def);
  }
  stats.tracks = draft.project.tracks.length;
  for (const s of allSlides) {
    if (s.bgm) stats.slidesWithBgm++;
    else if (s.bgm === null) stats.silentSlides++;
  }
  return stats;
}
