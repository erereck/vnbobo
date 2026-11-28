/**
 * O editor e a LÓGICA DA F6 do formato (PLANO_F6 §1 regra 4 e §1.1; F6_DESENHO §D2) — PURO.
 *
 * - A GUARDA: todo lugar do editor que valida usa `ENGINE_ACCEPT` do `@vnbobo/format` (nunca um literal; teste de
 *   varredura `test/f6-guard-sweep.test.ts`). Aqui só o que o editor precisa A MAIS:
 * - a DETECÇÃO dos campos da F6 num documento (`f6FieldsOf*`), para a recusa de GRAVAR enquanto `F6_ON_DISK =
 *   false` (`io/save.ts`) e para a migração (todo campo da F6 num importado é ESTRUTURAL — regra 7). É um
 *   SUPERCONJUNTO da guarda do formato: os campos com efeito (os que `f6SlideFieldIssues`/`f6ProjectFieldIssues`
 *   recusam) E os inertes (`component`, `TableDef.columns`, `VariableDef.itemTable`, `SaveAction.label`) — nenhum
 *   produtor grava campo da F6 antes da hora, nem os inertes (um VNbobo antigo recusaria a chave que não conhece).
 *   Se o formato acusar um campo que esta lista não conhece, entra como "outra lógica" (nunca grava calado). A função
 *   `slideTime()` só conta num lugar com EXPRESSÃO (o percurso `forEachExprSite` do formato), nunca num texto
 *   qualquer. Para quem usa o editor, os campos aparecem pelos nomes da INTERFACE (`f6FieldNames`).
 * - O slide do HUD do capítulo (`hudChapterOf`): os comandos estruturais o protegem (PLANO_F6 L01).
 *
 * Os PERCURSOS (cópias da seção, referências de projeto) são do formato: `syncSectionCopies`,
 * `forEachProjectReference`, `remapProjectIds` — ninguém reescreve.
 */
import {
  emptySlide,
  exprCalls,
  F6_FUNCTIONS,
  f6ProjectFieldIssues,
  f6SlideFieldIssues,
  forEachExprSite,
  type ObjectId,
  type Project,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';

type Loose = Readonly<Record<string, unknown>>;
const asLoose = (x: unknown): Loose | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Loose) : null);

// ---------------------------------------------------------------------------------------------
// HUD do capítulo
// ---------------------------------------------------------------------------------------------

type Chapter = Project['chapters'][number];

/** Slide do HUD do capítulo (`Chapter.hud.slide`), ou `null`. */
export function chapterHud(chapter: Chapter): SlideId | null {
  return chapter.hud?.slide ?? null;
}

/** O slide é o HUD de algum capítulo do projeto? (o capítulo, ou `null`) */
export function hudChapterOf(project: Project, slide: SlideId): Chapter | null {
  return project.chapters.find((c) => c.hud?.slide === slide) ?? null;
}

/** Algum dos slides é o HUD de um capítulo? (o 1º capítulo achado, ou `null`) */
export function hudAmong(project: Project, ids: Iterable<SlideId>): Chapter | null {
  if (!project.chapters.some((c) => c.hud)) return null;
  for (const id of ids) {
    const c = hudChapterOf(project, id);
    if (c) return c;
  }
  return null;
}

/** A dica dos gestos desabilitados no slide do HUD (Ctrl+D, mover, recortar). */
export const HUD_SLIDE_LOCKED =
  'Este slide é o HUD do capítulo (aparece por cima de todos os slides dele): ele não sai do lugar nem é copiado. ' +
  'Edite-o em Jogo › HUD do Capítulo.';

// ---------------------------------------------------------------------------------------------
// Componentes (a marca `ObjectBase.component` — F6_DESENHO §D2.5)
// ---------------------------------------------------------------------------------------------

/**
 * A RAIZ do componente de que o objeto `id` faz parte (ele mesmo, se for a raiz — marca SEM `part` —, ou o grupo
 * mais próximo acima dele que é raiz; as partes levam `part`), ou `null`. A guia contextual "Componente" aparece
 * com ela (PLANO_F6 L01).
 */
export function componentRootOf(objects: readonly SceneObject[], id: ObjectId): SceneObject | null {
  const visit = (list: readonly SceneObject[], root: SceneObject | null): SceneObject | null | undefined => {
    for (const o of list) {
      const here = o.component && o.component.part === undefined ? o : root;
      if (o.id === id) return here;
      if (o.kind === 'group') {
        const r = visit(o.children, here);
        if (r !== undefined) return r;
      }
    }
    return undefined;
  };
  return visit(objects, null) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Campos da F6 num documento (F6_ON_DISK e migração)
// ---------------------------------------------------------------------------------------------

/** Campos de SLIDE da F6 (com efeito no jogo). */
export const F6_SLIDE_KEYS = ['timers', 'watches', 'showWhen', 'hud'] as const;
/** Campos de CAPÍTULO da F6. */
export const F6_CHAPTER_KEYS = ['watches', 'hud'] as const;
/** Campos de OBJETO da F6 (`component` é inerte, mas também é da F6). */
export const F6_OBJECT_KEYS = ['imageExpr', 'component'] as const;

/** Chave interna de um campo com efeito que o FORMATO acusa e a lista acima não conhece. */
const F6_OTHER = 'outra lógica';

/**
 * Como cada campo da F6 aparece para QUEM USA o editor (os nomes da interface — PLANO_F6 regra 9): a recusa do
 * Salvar e a pergunta da migração mostram ESTES nomes, nunca a chave do JSON nem número de fase.
 */
const F6_FIELD_NAMES: Readonly<Record<string, string>> = {
  timers: 'Temporizadores',
  watches: 'Regras do Slide',
  showWhen: 'Mostrar na sequência só quando…',
  hud: 'Ocultar o HUD do capítulo',
  'advance.when': 'Só deixar avançar quando…',
  imageExpr: 'Trocar imagem conforme…',
  component: 'Componentes',
  'control meter': 'Contador/Barra',
  'save.label': 'Nome do local (Ponto de save)',
  'slideTime()': 'Tempo no slide',
  'chapter.watches': 'Regras do Capítulo',
  'chapter.hud': 'HUD do Capítulo',
  'section.conditional': 'Mostrar na sequência só quando…',
  'table.columns': 'Colunas das tabelas (Dados)',
  'variable.itemTable': 'Itens da mochila (Variáveis)',
  [F6_OTHER]: 'outros recursos novos',
};

/** Os nomes da INTERFACE (pt-BR) dos campos da F6 `fields` (as chaves de `f6FieldsOf*`), sem repetir, na ordem. */
export function f6FieldNames(fields: Iterable<string>): string[] {
  return [...new Set([...fields].map((f) => F6_FIELD_NAMES[f] ?? F6_FIELD_NAMES[F6_OTHER] ?? f))];
}

/**
 * Campos ESTRUTURAIS da F6 num valor qualquer: objeto com `imageExpr`/`component`, a barra (`control meter`), o nome
 * do local do ponto de save (`save.label`). Textos NÃO são olhados aqui — a função `slideTime()` só conta onde há
 * expressão (`f6CallsIn`): uma anotação ou fala que cita "slideTime()" não é lógica.
 */
function scanValue(value: unknown, found: Set<string>, depth = 0): void {
  if (depth > 200 || typeof value !== 'object' || value === null) return;
  if (Array.isArray(value)) {
    for (const v of value) scanValue(v, found, depth + 1);
    return;
  }
  const o = value as Loose;
  if (typeof o['kind'] === 'string') for (const k of F6_OBJECT_KEYS) if (o[k] !== undefined) found.add(k);
  if (o['type'] === 'meter') found.add('control meter');
  if (o['do'] === 'save' && o['label'] !== undefined) found.add('save.label');
  for (const v of Object.values(o)) scanValue(v, found, depth + 1);
}

/**
 * Funções da F6 (`slideTime()`) chamadas num lugar com EXPRESSÃO, modelo ou condição do alvo — o MESMO percurso
 * (`forEachExprSite`) e a MESMA análise (`exprCalls`) da guarda do formato, nunca uma busca no texto.
 */
function f6CallsIn(target: Project | Slide, found: Set<string>): void {
  try {
    forEachExprSite(target, (src, kind) => {
      if (kind !== 'varName') for (const f of exprCalls(src, kind, F6_FUNCTIONS)) found.add(`${f}()`);
    });
  } catch {
    // estrutura fora do formato: a validação acusa (e o formato, logo abaixo, decide)
  }
}

const slideMemo = new WeakMap<object, readonly string[]>();

/** Campos da F6 de UM slide (memo por slide congelado: gravar de novo só olha os slides mudados). */
export function f6FieldsOfSlide(slide: Slide): readonly string[] {
  const hit = slideMemo.get(slide);
  if (hit) return hit;
  const found = new Set<string>();
  const s = slide as unknown as Loose;
  for (const k of F6_SLIDE_KEYS) if (s[k] !== undefined) found.add(k);
  if (asLoose(s['advance'])?.['when'] !== undefined) found.add('advance.when');
  scanValue(slide, found);
  f6CallsIn(slide, found);
  // o formato é a norma: um campo com efeito que esta lista não conhece não passa calado
  if (!found.size && f6SlideFieldIssues(slide).length) found.add(F6_OTHER);
  const out = [...found].sort();
  if (Object.isFrozen(slide)) slideMemo.set(slide, out);
  return out;
}

/** Campos da F6 do `project.json` (capítulos, seções, tabelas, variáveis, layouts, expressões). */
export function f6FieldsOfProject(project: Project): readonly string[] {
  const found = new Set<string>();
  for (const c of project.chapters) {
    const lc = c as unknown as Loose;
    for (const k of F6_CHAPTER_KEYS) if (lc[k] !== undefined) found.add(`chapter.${k}`);
    for (const s of c.sections)
      if ((s as unknown as Loose)['conditional'] !== undefined) found.add('section.conditional');
    scanValue(lc['watches'], found);
  }
  for (const t of project.tables) if ((t as unknown as Loose)['columns'] !== undefined) found.add('table.columns');
  for (const v of project.variables)
    if ((v as unknown as Loose)['itemTable'] !== undefined) found.add('variable.itemTable');
  for (const l of project.layouts ?? []) scanValue((l as unknown as Loose)['objects'], found);
  f6CallsIn(project, found);
  if (!found.size && f6ProjectFieldIssues(project).length) found.add(F6_OTHER);
  return [...found].sort();
}

// ---------------------------------------------------------------------------------------------
// O VALOR de uma chave (migração: um patch `set /<chave>` levaria exatamente este valor)
// ---------------------------------------------------------------------------------------------

const PROBE_SLIDE: SlideId = 'f6.probe';

/**
 * Campos da F6 no VALOR de uma chave de TOPO de um slide: o slide de prova tem SÓ essa chave (`slideTime()` numa ação
 * de entrada, num módulo, numa tecla; `advance.when`; as regras…). `undefined` = nada.
 */
export function f6FieldsOfSlideKey(key: string, value: unknown): readonly string[] {
  if (value === undefined || key === 'id' || key === 'objects') return [];
  return f6FieldsOfSlide({ ...emptySlide(PROBE_SLIDE), [key]: value } as Slide);
}

/**
 * Campos da F6 no VALOR de uma chave de TOPO de um objeto (`visibleWhen`/`enabledWhen`, as ações do clique, o
 * controle, `imageExpr`, `component`…): o objeto de prova tem SÓ o ID, o tipo e essa chave (os filhos de um grupo são
 * comparados um a um; o controle de um objeto `control` vira um rótulo vazio quando a chave é outra).
 */
export function f6FieldsOfObjectKey(object: SceneObject, key: string, value: unknown): readonly string[] {
  if (value === undefined || key === 'id' || key === 'children') return [];
  const o: Record<string, unknown> = { id: object.id, kind: object.kind, [key]: value };
  if (object.kind === 'group') o['children'] = [];
  if (object.kind === 'control' && key !== 'control') o['control'] = { type: 'label', text: '' };
  return f6FieldsOfSlide({ ...emptySlide(PROBE_SLIDE), objects: [o as unknown as SceneObject] });
}

/**
 * Campos da F6 no VALOR de uma chave de um capítulo (`unlockWhen`…): um `project.json` de prova com um capítulo só
 * com essa chave (as Regras do Capítulo e o HUD já são campos da F6 pela chave).
 */
export function f6FieldsOfChapterKey(key: string, value: unknown): readonly string[] {
  if (value === undefined || key === 'id' || key === 'sections') return [];
  const chapter = { id: 'f6probe', title: '', sections: [], [key]: value };
  return f6FieldsOfProject({ variables: [], tables: [], chapters: [chapter] } as unknown as Project);
}
