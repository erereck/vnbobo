/**
 * A GUARDA DE ESTRUTURA do gerador (pedido 4 da F8.03c ao núcleo da F8.03a; ROTEIRO.md §11.3): a marca guarda, por
 * arquivo de seção, os IDs de slide e de objeto que o gerador gravou (`estrutura`), e a regeneração sem `--force`
 * RECUSA quando o disco tem um slide/objeto que não veio do gerador (incluído no editor) ou não tem um que ele gravou
 * (apagado no editor) — e a nova geração não o reproduz (um patch que crie/apague, ou o roteiro que já tenha feito a
 * mesma mudança, não é perda). Antes, essa conferência só acontecia quando os patches NÃO mudavam (a dos SHA-256): um
 * slide incluído + um ajuste de posição passava calado e a estrutura nova sumia.
 *
 * Forma na marca: `{ "<arquivo>": { "slides": "id id …", "objetos": "id id …" } }` — IDs ordenados e separados por
 * espaço (os IDs do formato nunca têm espaço: `SLIDE_ID_RE`/`OBJECT_ID_RE`); uma linha por arquivo, determinística.
 * Dono: F8.03a (guarda de estrutura).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { forEachObject, type SceneObject } from '@vnbobo/format';
import { CliError } from '../config.ts';

/** IDs de UM arquivo de seção, como ficam na marca. */
export interface StructureEntry {
  readonly slides: string;
  readonly objetos: string;
}

/** Arquivo de seção (relativo, `/`) → IDs. */
export type StructureMark = Readonly<Record<string, StructureEntry>>;

/** IDs de um arquivo de seção, em conjuntos. */
export interface StructureIds {
  readonly slides: ReadonlySet<string>;
  readonly objects: ReadonlySet<string>;
}

interface SlideLike {
  readonly id: string;
  readonly objects?: readonly SceneObject[];
}

/** Os IDs de slide e de objeto (com os filhos dos grupos) de uma lista de slides. */
export function slideIds(slides: readonly SlideLike[]): StructureIds {
  const s = new Set<string>();
  const o = new Set<string>();
  for (const slide of slides) {
    s.add(slide.id);
    forEachObject(slide.objects ?? [], (obj) => {
      o.add(obj.id);
    });
  }
  return { slides: s, objects: o };
}

const join1 = (set: ReadonlySet<string>): string => [...set].sort().join(' ');
const split1 = (text: unknown): Set<string> => new Set(typeof text === 'string' ? text.split(' ').filter(Boolean) : []);

/** Conjuntos → a forma da marca (ordenada por arquivo e por ID). */
export function encodeStructure(byFile: ReadonlyMap<string, StructureIds>): Record<string, StructureEntry> {
  return Object.fromEntries(
    [...byFile.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([f, ids]) => [f, { slides: join1(ids.slides), objetos: join1(ids.objects) }]),
  );
}

/** A forma da marca → conjuntos (entrada malformada = vazia). */
export function decodeEntry(entry: unknown): StructureIds {
  const e = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
  return { slides: split1(e['slides']), objects: split1(e['objetos']) };
}

/** Lê a `estrutura` de uma marca já parseada (`undefined` = marca antiga, sem ela). */
export function readStructure(raw: unknown): StructureMark | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, StructureEntry> = {};
  for (const [f, e] of Object.entries(raw as Record<string, unknown>)) {
    const ids = decodeEntry(e);
    out[f] = { slides: join1(ids.slides), objetos: join1(ids.objects) };
  }
  return out;
}

/** Os IDs do arquivo de seção NO DISCO (`null` = não existe/ilegível — tratado como sem nada). */
export function diskIds(projectDir: string, file: string): StructureIds {
  try {
    const j = JSON.parse(readFileSync(join(projectDir, file), 'utf8')) as { slides?: unknown };
    const slides = Array.isArray(j.slides)
      ? (j.slides as unknown[]).filter(
          (s): s is SlideLike => !!s && typeof s === 'object' && typeof (s as SlideLike).id === 'string',
        )
      : [];
    return slideIds(slides.map((s) => ({ id: s.id, objects: Array.isArray(s.objects) ? sane(s.objects) : [] })));
  } catch {
    return { slides: new Set(), objects: new Set() };
  }
}

/** Só objetos com `id` texto (e grupos com `children` lista) — um arquivo mexido à mão não derruba a conferência. */
function sane(list: readonly unknown[]): SceneObject[] {
  const out: SceneObject[] = [];
  for (const o of list) {
    if (!o || typeof o !== 'object' || typeof (o as { id?: unknown }).id !== 'string') continue;
    const obj = o as SceneObject & { children?: unknown };
    out.push(
      obj.kind === 'group'
        ? ({ ...obj, children: Array.isArray(obj.children) ? sane(obj.children) : [] } as SceneObject)
        : obj,
    );
  }
  return out;
}

/** Uma diferença de estrutura. */
export interface StructureChange {
  readonly change: 'added' | 'removed';
  readonly kind: 'slide' | 'object';
  readonly id: string;
  readonly file: string;
}

/**
 * Compara, por arquivo de seção: o que a marca diz que o gerador gravou (`marked`), o que está no disco (`onDisk`) e o
 * que a geração de AGORA vai gravar, já com os patches (`next`).
 *
 * - incluído no editor: no disco, fora da marca e fora da geração nova (a regeneração o apagaria);
 * - apagado no editor: na marca e na geração nova, fora do disco (a regeneração o ressuscitaria).
 *
 * `files` = os arquivos a conferir (os que mudaram desde a marca); a ordem do resultado é a dos arquivos e dos IDs.
 */
export function structureChanges(
  files: readonly string[],
  marked: StructureMark,
  onDisk: (file: string) => StructureIds,
  next: ReadonlyMap<string, StructureIds>,
): StructureChange[] {
  const out: StructureChange[] = [];
  const none: StructureIds = { slides: new Set(), objects: new Set() };
  for (const file of [...files].sort()) {
    const m = decodeEntry(marked[file]);
    const d = onDisk(file);
    const n = next.get(file) ?? none;
    for (const [kind, key] of [
      ['slide', 'slides'],
      ['object', 'objects'],
    ] as const) {
      for (const id of [...d[key]].sort())
        if (!m[key].has(id) && !n[key].has(id)) out.push({ change: 'added', kind, id, file });
      for (const id of [...m[key]].sort())
        if (n[key].has(id) && !d[key].has(id)) out.push({ change: 'removed', kind, id, file });
    }
  }
  return out;
}

/** Uma linha da recusa, para quem não programa. */
export function structureChangeLine(c: StructureChange): string {
  const what = c.kind === 'slide' ? 'slide' : 'objeto';
  return `${c.change === 'added' ? 'incluído no editor' : 'apagado no editor'}: ${what} ${c.id} em ${c.file}`;
}

/** Trecho fixo da mensagem (o servidor do editor classifica a recusa por ele: `structure-changed`). */
export const STRUCTURE_REFUSAL = 'slides ou objetos foram INCLUÍDOS ou APAGADOS fora do roteiro';

/** A recusa (`CliError`): até 10 linhas e o que fazer. */
export function structureError(all: readonly StructureChange[]): CliError {
  // os slides primeiro (um slide apagado leva os objetos dele junto: o slide é o que a pessoa reconhece)
  const changes = [...all.filter((c) => c.kind === 'slide'), ...all.filter((c) => c.kind === 'object')];
  return new CliError(
    `${STRUCTURE_REFUSAL} (no editor ou à mão) — gerar de novo desfaria essas mudanças, então nada foi gravado`,
    [
      ...changes.slice(0, 10).map(structureChangeLine),
      ...(changes.length > 10 ? [`… e mais ${changes.length - 10}`] : []),
      'para manter: faça a mesma inclusão (ou exclusão) no roteiro (.vnr) e gere de novo',
      'rode com --force para regravar mesmo assim (essas inclusões e exclusões SE PERDEM)',
    ],
  );
}

interface ProjectLike {
  readonly chapters: readonly {
    readonly id: string;
    readonly sections: readonly { readonly id: string; readonly file: string }[];
  }[];
}
interface SectionLike {
  readonly chapter: string;
  readonly section: string;
  readonly slides: readonly SlideLike[];
}

/** Os IDs que a geração vai gravar, por arquivo de seção (o mesmo caminho que a gravação usa). */
export function sectionStructure(project: ProjectLike, sections: readonly SectionLike[]): Map<string, StructureIds> {
  const out = new Map<string, StructureIds>();
  for (const s of sections) {
    const sec = project.chapters.find((c) => c.id === s.chapter)?.sections.find((x) => x.id === s.section);
    out.set(sec?.file ?? `chapters/${s.chapter}/${s.section}.json`, slideIds(s.slides));
  }
  return out;
}
