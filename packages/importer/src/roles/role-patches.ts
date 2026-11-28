/**
 * PATCHES × PAPÉIS DE FALA (F5, tarefa I01 — docs/PLANO_F5.md). Os papéis (`text.role` `dialogue`/
 * `speaker`) são marcados DEPOIS dos patches (passo 5b do `importProject`: os patches testam o JSON
 * convertido, sem papel), mas o editor grava os patches de um projeto "em migração" a partir do objeto
 * CARREGADO — que já tem o papel. Dois efeitos, tratados aqui sem mexer no `applyPatches`:
 *
 * 1. **Hash "com papel".** O `hash` de um patch do editor é o `stableHash` do objeto carregado (COM papel);
 *    o `applyPatches` compara com o JSON convertido (SEM papel) e avisaria `patch.convertedChanged` em toda
 *    edição de uma caixa de fala ou de um nome. `guardRolePatches` reconhece o hash que o objeto convertido
 *    teria COM o papel — numa forma com texto sem papel, um dos dois papéis de fala; num grupo ou slide, os
 *    papéis que o passo daria aos objetos de dentro (`planTextRoles` sobre o rascunho ANTES dos patches) —
 *    e entrega ao `applyPatches` uma CÓPIA do patch com o hash do convertido: o aviso fica para quando a
 *    conversão mudou de verdade. Os arquivos recebidos não são alterados.
 * 2. **"Desmarcar fala"** (`speech.markRole` com `null` no editor). O patch grava `/text` sem `role`; os
 *    patches rodam antes do 5b e a regra marcaria a caixa de novo, em silêncio. Um patch reconhecido "com
 *    papel" (o objeto carregado TINHA papel de fala) que foi APLICADO, escreve `/text` (ou tira
 *    `/text/role`) e deixa o objeto SEM papel = remoção deliberada: `unmarked()` devolve esses objetos e o
 *    `markTextRoles` não os marca (nem por regra nem pelas reservas).
 *
 * Limite conhecido: um patch do editor gravado ANTES da I01 (hash SEM papel) que depois recebe um
 * "Desmarcar fala" não é reconhecido — o hash não diz que havia papel — e a caixa volta a ser marcada
 * (0 casos hoje: os 3 jogos não têm `patches/editor.json`; pedido ao editor no CONTRACT, seção I01).
 *
 * PURO (sem Node). Dono: I01 (PLANO_F5 §3).
 */
import {
  forEachObject,
  stableHash,
  type JsonValue,
  type ObjectId,
  type Patch,
  type PatchFile,
  type PatchOp,
  type PatchTarget,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { ImportContext, ProjectDraft } from '../context.ts';
import type { PatchResult } from '../patches.ts';
import { planTextRoles, type SpeechRole } from './roles.ts';

const SPEECH_ROLES: readonly SpeechRole[] = ['dialogue', 'speaker'];

/** Patch cujo `hash` é o do objeto convertido COM papel de fala. */
interface Recognized {
  id: string;
  target: PatchTarget;
  ops: readonly PatchOp[];
  /** O papel que a forma tinha no editor (`null` = grupo/slide, papéis do plano nos de dentro). */
  role: SpeechRole | null;
}

export interface RolePatchGuard {
  /** Os arquivos a passar ao `applyPatches` (os mesmos objetos, salvo os patches reconhecidos, copiados). */
  files: PatchFile[];
  /** Quantos patches tiveram o hash "com papel" reconhecido. */
  recognized: number;
  /**
   * Depois do `applyPatches` (com os resultados dele): os objetos que um patch reconhecido "com papel" e
   * aplicado deixou SEM papel de fala no `/text` — os desmarcados no editor (`MarkTextRolesOptions.exclude`).
   */
  unmarked(draft: ProjectDraft, results: readonly PatchResult[]): Set<ObjectId>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A operação escreve o corpo de texto inteiro ou o papel dele. */
const writesTextRole = (op: PatchOp): boolean =>
  (op.op === 'set' || op.op === 'remove') && (op.path === '/text' || op.path === '/text/role');

/** Põe os papéis do plano nas formas com texto (sem papel) da lista; devolve quantas mudaram. */
function applyPlan(list: SceneObject[], plan: ReadonlyMap<ObjectId, SpeechRole>): number {
  let n = 0;
  forEachObject(list, (o) => {
    const role = plan.get(o.id);
    if (role && o.kind === 'shape' && o.text && o.text.role === undefined) {
      o.text.role = role;
      n++;
    }
  });
  return n;
}

/**
 * Prepara os patches para o passo dos papéis (ver o topo do arquivo). Chame ANTES do `applyPatches`, com
 * o rascunho ainda sem os patches; o plano dos papéis só é calculado se um patch de grupo/slide precisar.
 */
export function guardRolePatches(
  draft: ProjectDraft,
  files: readonly PatchFile[],
  ctx: Pick<ImportContext, 'options'>,
): RolePatchGuard {
  let objects: Map<ObjectId, SceneObject> | undefined;
  let slides: Map<SlideId, Slide> | undefined;
  const index = (): { objects: Map<ObjectId, SceneObject>; slides: Map<SlideId, Slide> } => {
    if (!objects || !slides) {
      const o = new Map<ObjectId, SceneObject>();
      const s = new Map<SlideId, Slide>();
      // o 1º com o ID (como o `applyPatches` acha o alvo)
      for (const sec of draft.sections)
        for (const slide of sec.slides) {
          if (!s.has(slide.id)) s.set(slide.id, slide);
          forEachObject(slide.objects, (x) => {
            if (!o.has(x.id)) o.set(x.id, x);
          });
        }
      objects = o;
      slides = s;
    }
    return { objects, slides };
  };
  let plan: Map<ObjectId, SpeechRole> | undefined;
  const planned = (): Map<ObjectId, SpeechRole> => (plan ??= planTextRoles(draft, ctx));
  const records: Recognized[] = [];

  /** O hash do convertido (para a cópia do patch) se o `hash` do patch é o do convertido COM papel. */
  const recognize = (p: unknown): { now: string; record: Recognized } | null => {
    if (!isObj(p) || typeof p['hash'] !== 'string' || !isObj(p['target']) || !Array.isArray(p['ops'])) return null;
    const patch = p as unknown as Patch & { hash: string };
    const t = patch.target;
    const value: SceneObject | Slide | undefined =
      t.kind === 'object' ? index().objects.get(t.id) : t.kind === 'slide' ? index().slides.get(t.id) : undefined;
    if (!value) return null;
    const now = stableHash(value as unknown as JsonValue);
    if (now === patch.hash) return null;
    const record = (role: SpeechRole | null): { now: string; record: Recognized } => ({
      now,
      record: { id: patch.id, target: t, ops: patch.ops, role },
    });
    if (t.kind === 'object') {
      const o = value as SceneObject;
      // forma com texto ainda sem papel: no editor ela tinha um dos papéis de fala
      if (o.kind === 'shape') {
        if (!o.text || o.text.role !== undefined) return null;
        for (const role of SPEECH_ROLES)
          if (stableHash({ ...o, text: { ...o.text, role } } as unknown as JsonValue) === patch.hash)
            return record(role);
        return null;
      }
      if (o.kind !== 'group') return null;
    }
    // grupo ou slide: os papéis que o passo daria aos objetos de dentro
    const roles = planned();
    if (!roles.size) return null;
    const copy = structuredClone(value);
    const n = applyPlan(t.kind === 'slide' ? (copy as Slide).objects : [copy as SceneObject], roles);
    return n && stableHash(copy as unknown as JsonValue) === patch.hash ? record(null) : null;
  };

  const out = files.map((file): PatchFile => {
    const list: unknown = (file as { patches?: unknown } | null)?.patches;
    if (!Array.isArray(list)) return file;
    let changed = false;
    const patches = list.map((p: unknown) => {
      const hit = recognize(p);
      if (!hit) return p;
      changed = true;
      records.push(hit.record);
      return { ...(p as Patch), hash: hit.now };
    });
    return changed ? ({ ...file, patches } as PatchFile) : file;
  });

  return {
    files: out,
    recognized: records.length,
    unmarked(after, results) {
      const found = new Set<ObjectId>();
      const applied = new Set(results.filter((r) => r.status === 'applied').map((r) => r.id));
      const wanted = new Set<ObjectId>();
      for (const r of records)
        if (r.role && r.target.kind === 'object' && applied.has(r.id) && r.ops.some(writesTextRole))
          wanted.add(r.target.id);
      if (!wanted.size) return found;
      for (const sec of after.sections)
        for (const slide of sec.slides)
          forEachObject(slide.objects, (o) => {
            if (wanted.has(o.id) && o.kind === 'shape' && o.text && o.text.role === undefined) found.add(o.id);
          });
      return found;
    },
  };
}
