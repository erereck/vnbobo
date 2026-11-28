/**
 * Patches: correções reaplicadas a cada reimportação (FORMATO §11.2; tipo `Patch`).
 *
 * Ordem no `importProject`: DEPOIS das regras do perfil e dos passos de projeto
 * (`ImportContext.defer`), ANTES da validação final.
 * - Alvo por ID ESTÁVEL: `{kind:'project'}`, `{kind:'table', id}`, `{kind:'slide'|'object', id}`.
 * - `sourceHash` ≠ hash atual do XML de origem (`xmlHash` da subárvore do shape/da parte do
 *   slide; bytes da tabela) → `patch.targetLost`, não aplica.
 * - `hash` ≠ `stableHash` do JSON convertido → só `patch.convertedChanged` (aplica).
 * - `test` que falha → `patch.testFailed`, nenhuma operação do patch é aplicada.
 * - Aplicado → `patch.applied`.
 *
 * Detalhes desta implementação:
 * - Cada patch é validado ANTES (`validatePatchFile`: forma, `test` antes de índice — FORMATO
 *   §11.2): patch que o validador recusaria não é aplicado (`patch.testFailed`), mesmo que o
 *   chamador não tenha validado o arquivo.
 * - O patch é ATÔMICO: as operações rodam numa cópia; qualquer falha (teste, caminho
 *   inexistente) descarta a cópia. Um slide/objeto/projeto que ficaria inválido para o
 *   validador do formato também não é aplicado (`patch.testFailed`), nem um que crie
 *   referência PENDURADA (slide/objeto inexistente no rascunho, ou alvo de timeline/escolha/
 *   zona de toque fora do próprio slide — `forEachReference`): recusar o patch é melhor que
 *   derrubar a importação inteira na validação final.
 * - `set` cria objetos intermediários ausentes (nunca listas) e substitui índice existente;
 *   `remove` apaga chave/índice; `append` acrescenta a uma lista; `insert` insere antes do
 *   índice final (0..tamanho).
 * - Tabelas: o rascunho não carrega `data/*.json`; o conteúdo vem em `extra.tables`
 *   (`LogicPassResult.tables` — é o que o `importProject` passa) ou, se o chamador não passar,
 *   do registro interno que o `runLogicProjectPasses` faz para o MESMO rascunho (rede de
 *   segurança para outros chamadores); é alterado no lugar.
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import {
  ENGINE_ACCEPT,
  forEachObject,
  forEachReference,
  stableHash,
  stableStringify,
  validatePatchFile,
  validateProject,
  validateSlide,
  type JsonValue,
  type ObjectId,
  type Patch,
  type PatchFile,
  type PatchOp,
  type PatchTarget,
  type SceneObject,
  type Slide,
  type SlideId,
  type TableId,
} from '@vnbobo/format';
import { draftTables } from './actions/project.ts';
import type { ImportContext, ProjectDraft } from './context.ts';

export interface PatchResult {
  id: string;
  status: 'applied' | 'lost' | 'skipped';
  detail?: string;
}

export interface PatchExtra {
  /** Conteúdo das tabelas (`data/<id>.json`), alterado no lugar por patches de tabela. */
  tables?: Record<TableId, JsonValue>;
}

class PatchOpError extends Error {}

function segments(pointer: string): string[] {
  if (pointer === '') return [];
  return pointer
    .split('/')
    .slice(1)
    .map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
}

type Container = Record<string, unknown> | unknown[];

function isContainer(v: unknown): v is Container {
  return typeof v === 'object' && v !== null;
}

function indexOf(list: unknown[], seg: string, allowEnd: boolean): number {
  if (!/^\d+$/.test(seg)) throw new PatchOpError(`índice inválido: ${seg}`);
  const i = Number(seg);
  if (i > list.length || (!allowEnd && i === list.length))
    throw new PatchOpError(`índice ${i} fora da lista (${list.length})`);
  return i;
}

function getAt(root: unknown, segs: readonly string[]): unknown {
  let cur = root;
  for (const s of segs) {
    if (Array.isArray(cur)) cur = cur[indexOf(cur, s, false)];
    else if (isContainer(cur) && Object.hasOwn(cur, s)) cur = (cur as Record<string, unknown>)[s];
    else throw new PatchOpError(`caminho inexistente: /${segs.join('/')}`);
  }
  return cur;
}

/** Pai do último segmento (cria objetos intermediários se `create`). */
function parentOf(root: unknown, segs: readonly string[], create: boolean): Container {
  let cur = root;
  for (const s of segs.slice(0, -1)) {
    if (Array.isArray(cur)) cur = cur[indexOf(cur, s, false)];
    else if (isContainer(cur)) {
      const obj = cur as Record<string, unknown>;
      if (!Object.hasOwn(obj, s) || obj[s] === undefined) {
        if (!create) throw new PatchOpError(`caminho inexistente: /${segs.join('/')}`);
        obj[s] = {};
      }
      cur = obj[s];
    } else throw new PatchOpError(`caminho inexistente: /${segs.join('/')}`);
  }
  if (!isContainer(cur)) throw new PatchOpError(`pai não é objeto/lista: /${segs.join('/')}`);
  return cur;
}

function applyOp(root: unknown, op: PatchOp): unknown {
  const segs = segments(op.path);
  if (op.op === 'test') {
    const v = getAt(root, segs);
    if (stableStringify(v) !== stableStringify(op.value))
      throw new PatchOpError(`test ${op.path}: esperado ${stableStringify(op.value)}, veio ${stableStringify(v)}`);
    return root;
  }
  if (segs.length === 0) {
    if (op.op === 'set') return structuredClone(op.value);
    throw new PatchOpError(`${op.op} na raiz não é permitido`);
  }
  const last = segs[segs.length - 1] as string;
  switch (op.op) {
    case 'set': {
      const parent = parentOf(root, segs, true);
      if (Array.isArray(parent)) parent[indexOf(parent, last, false)] = structuredClone(op.value);
      else parent[last] = structuredClone(op.value);
      return root;
    }
    case 'remove': {
      const parent = parentOf(root, segs, false);
      if (Array.isArray(parent)) parent.splice(indexOf(parent, last, false), 1);
      else if (Object.hasOwn(parent, last)) delete parent[last];
      else throw new PatchOpError(`remove: caminho inexistente ${op.path}`);
      return root;
    }
    case 'append': {
      const list = getAt(root, segs);
      if (!Array.isArray(list)) throw new PatchOpError(`append: ${op.path} não é lista`);
      list.push(structuredClone(op.value));
      return root;
    }
    case 'insert': {
      const parent = parentOf(root, segs, false);
      if (!Array.isArray(parent)) throw new PatchOpError(`insert: pai de ${op.path} não é lista`);
      parent.splice(indexOf(parent, last, true), 0, structuredClone(op.value));
      return root;
    }
    default:
      throw new PatchOpError(`operação desconhecida`);
  }
}

interface Located {
  /** JSON atual do alvo. */
  value: unknown;
  /** Grava o novo valor no lugar; devolve erro de validação (texto) ou null. */
  commit(next: unknown): string | null;
}

function findObject(list: SceneObject[], id: ObjectId): { list: SceneObject[]; index: number } | null {
  for (let i = 0; i < list.length; i++) {
    const o = list[i] as SceneObject;
    if (o.id === id) return { list, index: i };
    if (o.kind === 'group') {
      const r = findObject(o.children, id);
      if (r) return r;
    }
  }
  return null;
}

/**
 * A guarda do que o importador VALIDA depois dos patches (PLANO_F6 §1.1; W13 onda 1, arquiteto de plantão):
 * - lógica da F6 = como a engine (`ENGINE_ACCEPT` — a constante, nunca um literal): um patch do editor sobre um
 *   importado pode trazer `timers`/`watches`/`advance.when` e condições de objeto (PLANO_F6 regra 7), e a
 *   reimportação não pode cair com `ImportValidationError` por isso;
 * - campos da F5 (`inherits`, `line`, `overrides`, `removed`, `layout`) = RECUSADOS de propósito (fechamento da
 *   F5, W9): o importador nunca os gera e o editor, num projeto "em migração", pede Concluir migração antes de gravar
 *   um — aqui eles só chegariam por erro.
 */
export const IMPORT_GUARD: Readonly<{ f5: 'refuse'; f6: 'accept' }> = Object.freeze({ ...ENGINE_ACCEPT, f5: 'refuse' });

function slideError(s: unknown): string | null {
  const r = validateSlide(s, IMPORT_GUARD);
  return r.ok
    ? null
    : r.errors
        .map((e) => `${e.path}: ${e.message}`)
        .slice(0, 3)
        .join('; ');
}

/** Referências que precisam apontar para objetos do PRÓPRIO slide (como no `checkProjectIntegrity`). */
const LOCAL_REF_RE = /^(timeline\.|touch\.startZone|choices\.items|overrides|removed)/;

/** Objetos que um slide referencia (ações, timeline, escolhas…), sem as definições. */
function objectRefsOf(s: Slide): Set<ObjectId> {
  const out = new Set<ObjectId>();
  forEachReference(s, (r) => {
    if (!r.definition && r.kind === 'object') out.add(r.id);
  });
  return out;
}

/** Índice de IDs do rascunho (slides; dono de cada objeto), mantido a cada patch aplicado. */
class IdIndex {
  readonly slides = new Set<SlideId>();
  readonly owner = new Map<ObjectId, SlideId>();
  /** Quem referencia cada objeto (montado só quando um patch tira/renomeia objeto). */
  private referrers: Map<ObjectId, Set<SlideId>> | undefined;
  private readonly draft: ProjectDraft;
  constructor(draft: ProjectDraft) {
    this.draft = draft;
    for (const sec of draft.sections) for (const s of sec.slides) this.add(s);
  }
  add(s: Slide): void {
    this.slides.add(s.id);
    forEachObject(s.objects, (o) => this.owner.set(o.id, s.id));
  }
  replace(before: Slide, after: Slide): void {
    this.slides.delete(before.id);
    forEachObject(before.objects, (o) => {
      if (this.owner.get(o.id) === before.id) this.owner.delete(o.id);
    });
    this.add(after);
    if (this.referrers) {
      for (const id of objectRefsOf(before)) this.referrers.get(id)?.delete(before.id);
      for (const id of objectRefsOf(after)) this.noteReferrer(id, after.id);
    }
  }
  private noteReferrer(id: ObjectId, slide: SlideId): void {
    const set = this.referrers?.get(id);
    if (set) set.add(slide);
    else this.referrers?.set(id, new Set([slide]));
  }
  /** Objetos do slide que SAEM com o patch e ainda são usados por OUTRO slide (ex. alvo de `hide`). */
  orphaned(before: Slide, after: Slide): string[] {
    const kept = new Set<ObjectId>();
    forEachObject(after.objects, (o) => kept.add(o.id));
    const lost: ObjectId[] = [];
    forEachObject(before.objects, (o) => {
      if (!kept.has(o.id)) lost.push(o.id);
    });
    if (!lost.length) return [];
    if (!this.referrers) {
      this.referrers = new Map();
      for (const sec of this.draft.sections)
        for (const s of sec.slides) for (const id of objectRefsOf(s)) this.noteReferrer(id, s.id);
    }
    return lost.flatMap((id) => {
      const users = [...(this.referrers?.get(id) ?? [])].filter((s) => s !== before.id);
      return users.length ? [`${id} (usado em ${users.slice(0, 2).join(', ')})`] : [];
    });
  }
  /** Referências pendentes de um slide (`onde:id`), para comparar antes × depois. */
  dangling(s: Slide): Set<string> {
    const local = new Set<ObjectId>();
    forEachObject(s.objects, (o) => local.add(o.id));
    const out = new Set<string>();
    forEachReference(s, (r) => {
      if (r.definition) return;
      const ok =
        r.kind === 'slide'
          ? this.slides.has(r.id) || r.id === s.id
          : local.has(r.id) || (!LOCAL_REF_RE.test(r.where) && this.owner.has(r.id) && this.owner.get(r.id) !== s.id);
      if (!ok) out.add(`${r.where}: ${r.id}`);
    });
    return out;
  }
}

/** Erro se `after` cria referência pendurada que `before` não tinha (ou null). */
function newDangling(index: IdIndex, before: Slide, after: Slide): string | null {
  const old = index.dangling(before);
  const added = [...index.dangling(after)].filter((d) => !old.has(d));
  if (added.length) return `referência a ID inexistente (${added.slice(0, 3).join('; ')})`;
  const orphaned = index.orphaned(before, after);
  return orphaned.length ? `objeto ainda referenciado em outro slide (${orphaned.slice(0, 3).join('; ')})` : null;
}

function locate(draft: ProjectDraft, target: PatchTarget, extra: PatchExtra, index: () => IdIndex): Located | null {
  switch (target.kind) {
    case 'project':
      return {
        value: draft.project,
        commit: (next) => {
          const r = validateProject(next, IMPORT_GUARD);
          if (!r.ok)
            return r.errors
              .map((e) => `${e.path}: ${e.message}`)
              .slice(0, 3)
              .join('; ');
          const slides = index().slides;
          const refs = [
            ['start', r.value.start],
            ...r.value.chapters.flatMap((c) => [
              [`chapters.${c.id}.start`, c.start],
              ...(c.pauseSlide !== undefined ? [[`chapters.${c.id}.pauseSlide`, c.pauseSlide]] : []),
            ]),
          ] as [string, SlideId][];
          const bad = refs.filter(([, id]) => !slides.has(id));
          if (bad.length)
            return `referência a slide inexistente (${bad
              .slice(0, 3)
              .map(([w, id]) => `${w}: ${id}`)
              .join('; ')})`;
          draft.project = r.value;
          return null;
        },
      };
    case 'table': {
      const tables = extra.tables ?? draftTables.get(draft);
      if (!tables || !Object.hasOwn(tables, target.id)) return null;
      return {
        value: tables[target.id],
        commit: (next) => {
          tables[target.id] = next as JsonValue;
          return null;
        },
      };
    }
    case 'slide':
      for (const sec of draft.sections) {
        const i = sec.slides.findIndex((s) => s.id === target.id);
        if (i < 0) continue;
        return {
          value: sec.slides[i],
          commit: (next) => {
            const err = slideError(next);
            if (err) return err;
            const before = sec.slides[i] as Slide;
            const after = next as Slide;
            const ref = newDangling(index(), before, after);
            if (ref) return ref;
            sec.slides[i] = after;
            index().replace(before, after);
            return null;
          },
        };
      }
      return null;
    case 'object':
      for (const sec of draft.sections)
        for (const slide of sec.slides) {
          const hit = findObject(slide.objects, target.id);
          if (!hit) continue;
          return {
            value: hit.list[hit.index],
            commit: (next) => {
              const before = structuredClone(slide);
              const prev = hit.list[hit.index] as SceneObject;
              hit.list[hit.index] = next as SceneObject;
              const err = slideError(slide) ?? newDangling(index(), before, slide);
              if (err) {
                hit.list[hit.index] = prev;
                return err;
              }
              index().replace(before, slide);
              return null;
            },
          };
        }
      return null;
  }
}

function describe(t: PatchTarget): string {
  return t.kind === 'project' ? 'projeto' : `${t.kind} ${t.id}`;
}

/**
 * Aplica os patches ao rascunho (mutando-o). `sourceHashOf(target)` devolve o hash ATUAL da
 * origem do alvo (o orquestrador guarda isso durante a conversão), ou undefined se o alvo
 * não existir mais.
 */
export function applyPatches(
  draft: ProjectDraft,
  files: readonly PatchFile[],
  sourceHashOf: (target: PatchTarget) => string | undefined,
  ctx: ImportContext,
  extra: PatchExtra = {},
): PatchResult[] {
  const results: PatchResult[] = [];
  const result = (p: Patch, status: PatchResult['status'], detail: string): PatchResult => {
    const r: PatchResult = { id: p.id, status, detail };
    results.push(r);
    return r;
  };
  let idx: IdIndex | undefined;
  const index = (): IdIndex => (idx ??= new IdIndex(draft));
  for (const file of files) {
    const list: unknown = (file as { patches?: unknown } | null)?.patches;
    if (!Array.isArray(list)) {
      ctx.warnings.add('patch.testFailed', `arquivo de patches inválido (sem a lista "patches"): ignorado`);
      continue;
    }
    for (const patch of list as Patch[]) {
      const checked = validatePatchFile({ format: (file as { format?: unknown }).format, patches: [patch] });
      if (!checked.ok) {
        const id = typeof patch?.id === 'string' ? patch.id : '(sem id)';
        const why = checked.errors
          .map((e) => `${e.path}: ${e.message}`)
          .slice(0, 3)
          .join('; ');
        ctx.warnings.add('patch.testFailed', `patch ${id} recusado pelo validador: ${why}`, { data: { patch: id } });
        results.push({ id, status: 'skipped', detail: `inválido: ${why}` });
        continue;
      }
      const where = { data: { patch: patch.id, target: describe(patch.target) } };
      const loc = locate(draft, patch.target, extra, index);
      if (!loc) {
        ctx.warnings.add('patch.targetLost', `patch ${patch.id}: alvo ${describe(patch.target)} não existe`, where);
        result(patch, 'lost', 'alvo inexistente');
        continue;
      }
      if (patch.sourceHash !== undefined) {
        const now = sourceHashOf(patch.target);
        if (now !== patch.sourceHash) {
          ctx.warnings.add(
            'patch.targetLost',
            `patch ${patch.id}: o ORIGINAL de ${describe(patch.target)} mudou (sourceHash ${patch.sourceHash} → ${now ?? 'ausente'})`,
            where,
          );
          result(patch, 'lost', `sourceHash ${patch.sourceHash} → ${now ?? 'ausente'}`);
          continue;
        }
      }
      if (patch.hash !== undefined) {
        const now = stableHash(loc.value as JsonValue);
        if (now !== patch.hash)
          ctx.warnings.add(
            'patch.convertedChanged',
            `patch ${patch.id}: o JSON convertido mudou (${patch.hash} → ${now}); aplicado`,
            where,
          );
      }
      let next: unknown = structuredClone(loc.value);
      try {
        for (const op of patch.ops) next = applyOp(next, op);
      } catch (e) {
        if (!(e instanceof PatchOpError)) throw e;
        ctx.warnings.add('patch.testFailed', `patch ${patch.id} não aplicado: ${e.message}`, where);
        result(patch, 'skipped', e.message);
        continue;
      }
      const err = loc.commit(next);
      if (err) {
        ctx.warnings.add(
          'patch.testFailed',
          `patch ${patch.id} não aplicado: o resultado seria inválido (${err})`,
          where,
        );
        result(patch, 'skipped', `resultado inválido: ${err}`);
        continue;
      }
      ctx.warnings.add(
        'patch.applied',
        `patch ${patch.id} aplicado em ${describe(patch.target)}: ${patch.description}`,
        where,
      );
      result(patch, 'applied', patch.description);
    }
  }
  return results;
}
