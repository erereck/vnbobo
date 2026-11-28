/**
 * Projetos IMPORTADOS "em migração" (docs/EDITOR.md §8.4): o `vnbobo import` REGERA `chapters/` e
 * `import/` a cada reimportação e reaplica `patches/*.json` (FORMATO §11.2). Enquanto o projeto está
 * em migração, cada Salvar grava as seções (para reabrir igual) E as edições de PROPRIEDADE de
 * slides/objetos existentes em `patches/editor.json` — que sobrevivem ao reimport sem copiar nada.
 *
 * - `editor.json` = `{ editedBy, version, uid, state: "migrating" | "owned", migratedAt? }`, fora do
 *   formato, gravado JÁ na 1ª gravação (`migrating` para importados — `Project.import` presente —,
 *   `owned` para projetos novos). O `uid` é a chave estável do diário, dos Recentes e da trava.
 * - Mudança ESTRUTURAL (slide/objeto novo, excluído, movido ou reordenado, ocultar slide, capítulos e
 *   seções, variáveis, faixas, assets) não cabe num patch estável: a interface pede **Concluir
 *   migração** (`state: "owned"`; o importador para de regravar a pasta).
 *
 * Granularidade dos patches (cada patch é ATÔMICO no importador — uma operação que falha descarta o
 * patch inteiro):
 * - `editor:project` (chaves simples do projeto; `player`/`fonts.substitutions` chave a chave),
 *   `editor:slide:<id>` e `editor:object:<id>` só com `set` de chaves de TOPO (valor inteiro — como o
 *   `patchObject` do editor), sem índice de lista;
 * - `editor:chapter:<id>` e `editor:section:<cap>/<seção>`: `test` do ID no índice + `set` (o
 *   validador exige o `test` antes de caminho com índice; se a ordem mudar, só ESTE patch cai);
 * - cada `remove` num patch PRÓPRIO (`…#remove:<caminho>`): se a chave já não existir na saída do
 *   importador, só ele falha (aviso `patch.testFailed`) e o estado final é o desejado mesmo assim.
 * Compactação: mesmo alvo + caminho = só a última operação; operação igual por VALOR não muda nada.
 */
import {
  forEachObject,
  stableHash,
  stableStringify,
  type JsonValue,
  type Patch,
  type PatchFile,
  type PatchOp,
  type PatchTarget,
  type Project,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { f6FieldNames, f6FieldsOfChapterKey, f6FieldsOfObjectKey, f6FieldsOfSlideKey } from '../doc/f6.ts';
import { sectionKey, type EditorDoc } from '../doc/model.ts';

export const EDITOR_META_FILE = 'editor.json';
export const EDITOR_PATCH_FILE = 'patches/editor.json';
export const PATCH_FORMAT = 'novelo-patches/1';

export interface EditorMeta {
  editedBy: 'novelo-editor';
  version: 1;
  /** ULID estável do projeto (diário, Recentes, trava entre abas). */
  uid: string;
  state: 'migrating' | 'owned';
  /** Quando a migração foi concluída (ISO). */
  migratedAt?: string;
}

/** Lê o `editor.json` (`null` se ausente ou ilegível — trate como "ainda não gravado"). */
export function parseEditorMeta(json: unknown): EditorMeta | null {
  if (!json || typeof json !== 'object') return null;
  const m = json as Partial<EditorMeta>;
  if (m.editedBy !== 'novelo-editor' || typeof m.uid !== 'string' || !m.uid) return null;
  if (m.state !== 'migrating' && m.state !== 'owned') return null;
  return {
    editedBy: 'novelo-editor',
    version: 1,
    uid: m.uid,
    state: m.state,
    ...(typeof m.migratedAt === 'string' ? { migratedAt: m.migratedAt } : {}),
  };
}

/** Projeto que veio do importador (`vnbobo import`) — começa "em migração". */
export function isImported(project: Pick<Project, 'import'>): boolean {
  return project.import !== undefined;
}

/** `editor.json` da 1ª gravação. */
export function newEditorMeta(project: Pick<Project, 'import'>, uid: string): EditorMeta {
  return { editedBy: 'novelo-editor', version: 1, uid, state: isImported(project) ? 'migrating' : 'owned' };
}

export function concludeMigration(meta: EditorMeta, now: Date = new Date()): EditorMeta {
  return { ...meta, state: 'owned', migratedAt: now.toISOString() };
}

/** Lê `patches/editor.json` (`null` = ausente/ilegível). */
export function parsePatchFile(json: unknown): PatchFile | null {
  if (!json || typeof json !== 'object') return null;
  const f = json as Partial<PatchFile>;
  return f.format === PATCH_FORMAT && Array.isArray(f.patches) ? (f as PatchFile) : null;
}

// ---------------------------------------------------------------------------------------------
// Diferença gravado → atual
// ---------------------------------------------------------------------------------------------

/** Chaves do projeto que viram patch (o resto é estrutural). */
const PROJECT_PATCHABLE = new Set([
  'title',
  'description',
  'cover',
  'version',
  'authors',
  'locale',
  'characters',
  'contentVersion',
  'input',
]);
/** Chaves do projeto comparadas um nível abaixo (cada subchave vira um caminho). */
const PROJECT_NESTED: Record<string, string | null> = { player: null, fonts: 'substitutions' };
const CHAPTER_PATCHABLE = new Set(['title', 'kind', 'onEnd', 'unlockWhen', 'start', 'pauseSlide']);
const SECTION_PATCHABLE = new Set(['title']);
/** Rótulo (pt-BR) de slide novo, excluído ou movido — a lista da seção e o slide novo dão o mesmo. */
const SLIDES_CHANGED = 'slides novos, excluídos ou movidos';

/** Uma operação desejada sobre um alvo (antes de virar patch). */
export interface DesiredOp {
  target: PatchTarget;
  /** ID do patch principal do alvo (`editor:object:<id>`…). */
  patchId: string;
  op: 'set' | 'remove';
  path: string;
  value?: JsonValue;
  /** `test` que precisam vir antes (caminhos com índice). */
  tests?: { path: string; value: JsonValue }[];
  /**
   * `stableHash` do alvo ANTES da edição (vai no patch novo como `hash`: o importador avisa
   * `patch.convertedChanged` se a conversão daquele alvo mudar). Só em OBJETOS: o projeto e o slide
   * são tocados antes por outros patches do editor (capítulo, objetos do slide) e o aviso seria falso.
   */
  baseHash?: string;
}

export interface MigrationDiff {
  ops: DesiredOp[];
  /** Mudanças que um patch não carrega (pt-BR, uma por tipo) — pedem "Concluir migração". */
  structural: string[];
}

const same = (a: unknown, b: unknown): boolean => a === b || stableStringify(a) === stableStringify(b);
const esc = (k: string): string => k.replaceAll('~', '~0').replaceAll('/', '~1');

function keyDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  skip: ReadonlySet<string>,
): { key: string; value: unknown; removed: boolean }[] {
  const out: { key: string; value: unknown; removed: boolean }[] = [];
  for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    if (skip.has(key)) continue;
    const a = before[key];
    const b = after[key];
    if (a === b || same(a, b)) continue;
    out.push({ key, value: b, removed: b === undefined });
  }
  return out;
}

/** Esqueleto da árvore de objetos (pai e ordem): mudou = inserir/excluir/reordenar/agrupar. */
function skeleton(objects: readonly SceneObject[]): string {
  const parts: string[] = [];
  const walk = (list: readonly SceneObject[], parent: string): void => {
    for (const o of list) {
      parts.push(`${parent}>${o.id}`);
      if (o.kind === 'group') walk(o.children, o.id);
    }
  };
  walk(objects, '');
  return parts.join('|');
}

function objectMap(slide: Slide): Map<string, SceneObject> {
  const m = new Map<string, SceneObject>();
  forEachObject(slide.objects, (o) => m.set(o.id, o));
  return m;
}

const OBJECT_SKIP = new Set(['id', 'children']);
const SLIDE_SKIP = new Set(['id', 'objects']);

/**
 * O que mudou de `saved` para `doc` em termos de PATCH (propriedades de coisas que já existiam) e o
 * que é ESTRUTURAL. Só olha seções carregadas nos dois documentos.
 */
export function migrationDiff(saved: EditorDoc, doc: EditorDoc): MigrationDiff {
  const ops: DesiredOp[] = [];
  const structural = new Set<string>();
  const sp = saved.project;
  const dp = doc.project;

  // --- projeto ------------------------------------------------------------------------------
  if (sp !== dp) {
    const project: PatchTarget = { kind: 'project' };
    for (const d of keyDiff(
      sp as unknown as Record<string, unknown>,
      dp as unknown as Record<string, unknown>,
      new Set(['chapters']),
    )) {
      if (PROJECT_PATCHABLE.has(d.key)) {
        ops.push({
          target: project,
          patchId: 'editor:project',
          op: d.removed ? 'remove' : 'set',
          path: `/${esc(d.key)}`,
          ...(d.removed ? {} : { value: d.value as JsonValue }),
        });
        continue;
      }
      if (d.key in PROJECT_NESTED) {
        const sub = PROJECT_NESTED[d.key] ?? null;
        const pick = (p: Project): Record<string, unknown> => {
          const v = (p as unknown as Record<string, unknown>)[d.key] as Record<string, unknown> | undefined;
          return (sub ? (v?.[sub] as Record<string, unknown> | undefined) : v) ?? {};
        };
        const outer = sub
          ? keyDiff(
              (sp as unknown as Record<string, Record<string, unknown>>)[d.key] ?? {},
              (dp as unknown as Record<string, Record<string, unknown>>)[d.key] ?? {},
              new Set([sub]),
            )
          : [];
        if (outer.length) structural.add(`Projeto: ${d.key}`);
        for (const n of keyDiff(pick(sp), pick(dp), new Set())) {
          const path = `/${esc(d.key)}${sub ? `/${esc(sub)}` : ''}/${esc(n.key)}`;
          ops.push({
            target: project,
            patchId: 'editor:project',
            op: n.removed ? 'remove' : 'set',
            path,
            ...(n.removed ? {} : { value: n.value as JsonValue }),
          });
        }
        continue;
      }
      structural.add(
        d.key === 'assets'
          ? 'imagens ou sons novos'
          : d.key === 'variables'
            ? 'variáveis'
            : d.key === 'tracks'
              ? 'músicas'
              : d.key === 'redirects'
                ? 'slides excluídos'
                : `Projeto: ${d.key}`,
      );
    }
    if (sp.chapters !== dp.chapters) diffChapters(saved, doc, ops, structural);
  }

  // --- slides e objetos ------------------------------------------------------------------------
  const savedSlides = new Set<string>();
  for (const c of sp.chapters)
    for (const s of c.sections)
      if (saved.loaded[sectionKey(c.id, s.id)]) for (const id of s.slides) savedSlides.add(id);
  for (const c of dp.chapters) {
    for (const s of c.sections) {
      if (!doc.loaded[sectionKey(c.id, s.id)]) continue;
      for (const id of s.slides) {
        const after = doc.slides[id];
        const before = saved.slides[id];
        if (!after || after === before) continue;
        if (!before || !savedSlides.has(id)) {
          // o MESMO rótulo da lista de slides da seção (que também mudou): uma linha só na pergunta
          structural.add(SLIDES_CHANGED);
          continue;
        }
        diffSlide(before, after, ops, structural);
      }
    }
  }

  // --- F6 (L01): tabelas e scripts não cabem num patch (o importador regera `data/`; `scripts/` não é dele) ---
  if (saved.data !== doc.data) {
    const ids = new Set([...Object.keys(saved.data), ...Object.keys(doc.data)]);
    if ([...ids].some((id) => saved.data[id] !== doc.data[id] && !same(saved.data[id], doc.data[id])))
      structural.add('tabelas (Dados)');
  }
  if (saved.files !== doc.files) {
    const paths = new Set([...Object.keys(saved.files), ...Object.keys(doc.files)]);
    if ([...paths].some((p) => saved.files[p] !== doc.files[p])) structural.add('scripts');
  }
  return { ops, structural: [...structural] };
}

/**
 * F6 (PLANO_F6 §1 regra 7): enquanto o importador não validava com `ENGINE_ACCEPT`, TODO campo da F6 num importado
 * era mudança ESTRUTURAL (um patch com ele faria a reimportação recusar o projeto — o importador valida DEPOIS de
 * aplicar os patches). **Atendido na W13 onda 1** (`importer/src/patches.ts` `IMPORT_GUARD` = `ENGINE_ACCEPT` +
 * F5 recusada): `F6_PATCHABLE = true` — `timers`/`watches`/`advance.when` do slide e as condições de OBJETO
 * (`visibleWhen`/`enabledWhen`/`imageExpr`, `slideTime()` inclusive) passam a PATCH (`F6_PATCH_KEYS`); todo o resto
 * da F6 continua ESTRUTURAL: `showWhen` (pela cópia `Section.conditional` da seção, como `hidden`), `Slide.hud`,
 * HUD e Regras do Capítulo, variáveis, tabelas, scripts, componentes, barras e `slideTime()` fora dessas chaves
 * (ações, rótulos). Voltar a `false` = um lugar.
 */
const F6_PATCHABLE: boolean = true;

/**
 * As chaves que podem levar lógica da F6 num patch (regra 7) e, em cada uma, QUAIS campos da F6 (as chaves de
 * `doc/f6.ts`) — o resto, mesmo dentro dessas chaves (um componente, uma barra), continua estrutural.
 */
const F6_PATCH_KEYS: Readonly<Record<'slide' | 'object', Readonly<Record<string, ReadonlySet<string>>>>> = {
  slide: {
    timers: new Set(['timers', 'slideTime()']),
    watches: new Set(['watches', 'slideTime()']),
    advance: new Set(['advance.when', 'slideTime()']),
  },
  object: {
    visibleWhen: new Set(['slideTime()']),
    enabledWhen: new Set(['slideTime()']),
    imageExpr: new Set(['imageExpr', 'slideTime()']),
  },
};

/**
 * Os nomes (da interface) dos campos da F6 que o VALOR de uma chave traz, antes OU depois (`fieldsOf` = o percurso de
 * `doc/f6.ts` para aquela chave: slide, objeto ou capítulo). Não é só a chave de topo: `slideTime()` numa ação de
 * entrada/clique ou num rótulo, um componente, a barra… — qualquer um deles faria o patch carregar a lógica nova.
 * `patchable` = os campos que ESTA chave pode levar num patch (`F6_PATCH_KEYS`, com `F6_PATCHABLE`). Vazio = o patch
 * pode levar o valor.
 */
function f6Structural(
  fieldsOf: (value: unknown) => readonly string[],
  before: unknown,
  after: unknown,
  patchable?: ReadonlySet<string>,
): string[] {
  const fields = [...fieldsOf(before), ...fieldsOf(after)];
  return f6FieldNames(F6_PATCHABLE && patchable ? fields.filter((f) => !patchable.has(f)) : fields);
}

function diffChapters(saved: EditorDoc, doc: EditorDoc, ops: DesiredOp[], structural: Set<string>): void {
  const sc = saved.project.chapters;
  const dc = doc.project.chapters;
  if (sc.length !== dc.length || sc.some((c, i) => c.id !== dc[i]?.id)) {
    structural.add('capítulos novos, excluídos ou reordenados');
    return;
  }
  const existing = new Set<string>();
  for (const c of sc) for (const s of c.sections) for (const id of s.slides) existing.add(id);
  dc.forEach((after, ci) => {
    const before = sc[ci] as (typeof sc)[number];
    if (before === after) return;
    const target: PatchTarget = { kind: 'project' };
    const chapterTest = { path: `/chapters/${ci}/id`, value: after.id };
    for (const d of keyDiff(
      before as unknown as Record<string, unknown>,
      after as unknown as Record<string, unknown>,
      new Set(['id', 'sections']),
    )) {
      const refersNew =
        (d.key === 'start' || d.key === 'pauseSlide') && typeof d.value === 'string' && !existing.has(d.value);
      // F6: `slideTime()` numa condição do capítulo (`unlockWhen`) também não vai em patch
      const f6 = CHAPTER_PATCHABLE.has(d.key)
        ? f6Structural(
            (v) => f6FieldsOfChapterKey(d.key, v),
            (before as unknown as Record<string, unknown>)[d.key],
            d.value,
          )
        : [];
      if (!CHAPTER_PATCHABLE.has(d.key) || refersNew || f6.length) {
        // F6: nomes da interface para os campos novos do capítulo
        const name =
          d.key === 'watches' || d.key === 'hud'
            ? f6FieldNames([`chapter.${d.key}`]).join(', ')
            : f6.length
              ? f6.join(', ')
              : d.key;
        structural.add(`Capítulo ${after.id}: ${name}`);
        continue;
      }
      ops.push({
        target,
        patchId: `editor:chapter:${after.id}`,
        op: d.removed ? 'remove' : 'set',
        path: `/chapters/${ci}/${esc(d.key)}`,
        ...(d.removed ? {} : { value: d.value as JsonValue }),
        tests: [chapterTest],
      });
    }
    if (before.sections === after.sections) return;
    if (
      before.sections.length !== after.sections.length ||
      before.sections.some((s, i) => s.id !== after.sections[i]?.id)
    ) {
      structural.add('seções novas, excluídas ou reordenadas');
      return;
    }
    after.sections.forEach((sa, si) => {
      const sb = before.sections[si] as (typeof before.sections)[number];
      if (sa === sb) return;
      for (const d of keyDiff(
        sb as unknown as Record<string, unknown>,
        sa as unknown as Record<string, unknown>,
        new Set(['id']),
      )) {
        if (!SECTION_PATCHABLE.has(d.key)) {
          structural.add(
            d.key === 'slides'
              ? SLIDES_CHANGED
              : d.key === 'hidden'
                ? 'slides ocultos ou reexibidos'
                : d.key === 'conditional'
                  ? f6FieldNames(['section.conditional']).join(', ')
                  : `Seção ${sa.id}: ${d.key}`,
          );
          continue;
        }
        ops.push({
          target,
          patchId: `editor:section:${after.id}/${sa.id}`,
          op: d.removed ? 'remove' : 'set',
          path: `/chapters/${ci}/sections/${si}/${esc(d.key)}`,
          ...(d.removed ? {} : { value: d.value as JsonValue }),
          tests: [chapterTest, { path: `/chapters/${ci}/sections/${si}/id`, value: sa.id }],
        });
      }
    });
  });
}

function diffSlide(before: Slide, after: Slide, ops: DesiredOp[], structural: Set<string>): void {
  const slideTarget: PatchTarget = { kind: 'slide', id: after.id };
  for (const d of keyDiff(
    before as unknown as Record<string, unknown>,
    after as unknown as Record<string, unknown>,
    SLIDE_SKIP,
  )) {
    if (d.key === 'hidden') {
      structural.add('slides ocultos ou reexibidos');
      continue;
    }
    const f6 = f6Structural(
      (v) => f6FieldsOfSlideKey(d.key, v),
      (before as unknown as Record<string, unknown>)[d.key],
      d.value,
      F6_PATCH_KEYS.slide[d.key],
    );
    if (f6.length) {
      for (const n of f6) structural.add(n);
      continue;
    }
    ops.push({
      target: slideTarget,
      patchId: `editor:slide:${after.id}`,
      op: d.removed ? 'remove' : 'set',
      path: `/${esc(d.key)}`,
      ...(d.removed ? {} : { value: d.value as JsonValue }),
    });
  }
  if (before.objects === after.objects) return;
  if (skeleton(before.objects) !== skeleton(after.objects)) {
    structural.add('objetos inseridos, excluídos, reordenados ou agrupados');
    return;
  }
  const old = objectMap(before);
  forEachObject(after.objects, (o) => {
    const prev = old.get(o.id);
    if (!prev || prev === o) return;
    let base: string | undefined;
    for (const d of keyDiff(
      prev as unknown as Record<string, unknown>,
      o as unknown as Record<string, unknown>,
      OBJECT_SKIP,
    )) {
      const f6 = f6Structural(
        (v) => f6FieldsOfObjectKey(o, d.key, v),
        (prev as unknown as Record<string, unknown>)[d.key],
        d.value,
        F6_PATCH_KEYS.object[d.key],
      );
      if (f6.length) {
        for (const n of f6) structural.add(n);
        continue;
      }
      base ??= stableHash(prev as unknown as JsonValue);
      ops.push({
        target: { kind: 'object', id: o.id },
        patchId: `editor:object:${o.id}`,
        op: d.removed ? 'remove' : 'set',
        path: `/${esc(d.key)}`,
        ...(d.removed ? {} : { value: d.value as JsonValue }),
        baseHash: base,
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Compactação no arquivo de patches
// ---------------------------------------------------------------------------------------------

const REMOVE_SEP = '#remove:';
const DESCRIPTION = 'Edição feita no editor do VNbobo (reaplicada a cada reimportação).';

const targetKey = (t: PatchTarget): string =>
  t.kind === 'project' ? 'project' : t.kind === 'table' ? `table:${t.id}` : `${t.kind}:${t.id}`;

/**
 * Junta as operações novas ao arquivo de patches existente (compactado: mesmo alvo + caminho = só
 * a última; operação igual por VALOR não muda nada). Patches que NÃO são do editor (`id` sem o
 * prefixo `editor:`) ficam como estão. Devolve o arquivo novo (ou o MESMO objeto, se nada mudou).
 */
export function mergePatches(existing: PatchFile | null, desired: readonly DesiredOp[]): PatchFile {
  const base: PatchFile = existing ?? { format: PATCH_FORMAT, patches: [] };
  if (!desired.length) return base;
  const byId = new Map<string, Patch>(base.patches.map((p) => [p.id, p]));
  let changed = false;
  for (const d of desired) {
    const main = byId.get(d.patchId);
    const removeId = `${d.patchId}${REMOVE_SEP}${d.path}`;
    if (d.op === 'set') {
      const tests = d.tests ?? [];
      const prevSet = main?.ops.find((o) => o.op === 'set' && o.path === d.path);
      const prevTests = main?.ops.filter((o) => o.op === 'test') ?? [];
      const testsSame = tests.every((t) =>
        prevTests.some((o) => o.path === t.path && same((o as { value: JsonValue }).value, t.value)),
      );
      if (prevSet && same((prevSet as { value: JsonValue }).value, d.value) && testsSame && !byId.has(removeId))
        continue;
      const ops: PatchOp[] = (main?.ops ?? []).filter(
        (o) => !(o.op === 'set' && o.path === d.path) && !(o.op === 'test' && tests.some((t) => t.path === o.path)),
      );
      ops.push(...tests.map((t) => ({ op: 'test' as const, path: t.path, value: t.value })));
      ops.push({ op: 'set', path: d.path, value: d.value as JsonValue });
      byId.set(d.patchId, {
        id: d.patchId,
        description: DESCRIPTION,
        target: d.target,
        ...(main?.hash !== undefined ? { hash: main.hash } : d.baseHash !== undefined ? { hash: d.baseHash } : {}),
        ops: sortOps(ops),
      });
      byId.delete(removeId);
      changed = true;
    } else {
      if (main) {
        const ops = main.ops.filter((o) => !(o.op === 'set' && o.path === d.path));
        if (ops.length !== main.ops.length) {
          if (ops.some((o) => o.op !== 'test')) byId.set(d.patchId, { ...main, ops });
          else byId.delete(d.patchId);
          changed = true;
        }
      }
      if (!byId.has(removeId)) {
        byId.set(removeId, {
          id: removeId,
          description: DESCRIPTION,
          target: d.target,
          ops: [
            ...(d.tests ?? []).map((t) => ({ op: 'test' as const, path: t.path, value: t.value })),
            { op: 'remove', path: d.path },
          ],
        });
        changed = true;
      }
    }
  }
  if (!changed) return base;
  // ordem estável: patches de fora do editor primeiro (na ordem original), depois os do editor por ID
  const foreign = base.patches.filter((p) => !p.id.startsWith('editor:'));
  const mine = [...byId.values()]
    .filter((p) => p.id.startsWith('editor:'))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { format: PATCH_FORMAT, patches: [...foreign, ...mine] };
}

function sortOps(ops: PatchOp[]): PatchOp[] {
  const rank = (o: PatchOp): number => (o.op === 'test' ? 0 : 1);
  return [...ops].sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Alvos (`kind:id`) com patch do editor — para mostrar/testar. */
export function patchedTargets(file: PatchFile | null): string[] {
  return [
    ...new Set((file?.patches ?? []).filter((p) => p.id.startsWith('editor:')).map((p) => targetKey(p.target))),
  ].sort();
}
