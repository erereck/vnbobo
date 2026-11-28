/**
 * Pontos de entrada da validação. Todos recebem `unknown` (JSON recém-lido) e devolvem
 * `ValidationResult<T>`: `{ ok: true, value, warnings }` ou `{ ok: false, errors, warnings }`.
 *
 * Use `assertValid*` quando um JSON inválido deve abortar (CLI, testes).
 *
 * GUARDA DA F5 (FORMATO §5.3.7): os campos do slide vinculado (`inherits`, `line`, `overrides`,
 * `removed`, `layout`) são ACEITOS por padrão desde o fechamento da F5 (W9, 18/10/2026): todo
 * consumidor da engine resolve (runtime/prévia, verificador, `vnbobo build`/CLI, editor). Quem NÃO
 * resolve — ou quem nunca deveria ver esses campos (o importador valida o que ele mesmo gera; um
 * patch sobre um importado) — passa `{ f5: 'refuse' }` e recebe o erro com a mensagem clara
 * (`f5FieldIssues`). Um player/CLI construído ANTES da F5 continua recusando: leva no próprio pacote
 * o validador antigo, cujo padrão era `refuse`.
 *
 * GUARDA DA F6 (FORMATO §5.9.9): os campos da lógica com EFEITO no jogo (`F6_SLIDE_FIELDS`,
 * `F6_PROJECT_FIELDS`, `F6_OBJECT_FIELDS`) e as chamadas a `slideTime()` (`F6_FUNCTIONS`) são ACEITOS
 * por padrão desde o fechamento da F6 (L11, W13, 21/10/2026) — como o da F5: todo consumidor da engine
 * joga a lógica (runtime/prévia, player, CLI, editor e verificador; o importador aceita a F6 de um patch
 * do editor). Quem NÃO joga a lógica passa `{ f6: 'refuse' }` e recebe a mensagem "este projeto usa a
 * lógica da F6 (<campo>) — atualize o VNbobo". Quem joga/edita/constrói continua validando com
 * **`ENGINE_ACCEPT`** — SEMPRE a constante, nunca um literal (os 13 lugares do PLANO_F6 §1.1). Um
 * player/CLI construído ANTES da F6 continua recusando: leva no próprio pacote o validador antigo, cujo
 * padrão era `refuse`. Inertes, sem guarda: `ObjectBase.component`, `TableDef.columns`,
 * `VariableDef.itemTable`, `SaveAction.label`.
 */
import { FormatError } from '../errors.ts';
import { F6_FUNCTIONS } from '../game-functions.ts';
import type { BuildManifest } from '../types/build.ts';
import type { ImportReport, MacroRuleProfile, PatchFile } from '../types/import.ts';
import type { Project, SectionFile } from '../types/project.ts';
import type { PlayerProfile, SaveData } from '../types/save.ts';
import type { Slide } from '../types/slide.ts';
import { exprCalls, forEachExprSite } from '../walk.ts';
import { run, type Issue, type ValidationResult, type Validator } from './schema.ts';
import {
  buildManifestV,
  importReportV,
  macroRuleProfileV,
  patchFileV,
  playerProfileV,
  projectV,
  saveDataV,
  sectionFileV,
  slideV,
} from './schemas.ts';

/** Campos do slide vinculado (F5) que a guarda confere. */
export const F5_SLIDE_FIELDS = ['inherits', 'line', 'overrides', 'removed', 'layout'] as const;

/** F6 — campos do SLIDE com efeito no jogo (a guarda recusa com `{ f6: 'refuse' }`). */
export const F6_SLIDE_FIELDS = ['timers', 'watches', 'showWhen', 'hud', 'advance.when'] as const;
/** F6 — campos do PROJETO com efeito no jogo (a guarda recusa com `{ f6: 'refuse' }`). */
export const F6_PROJECT_FIELDS = ['chapters[].watches', 'chapters[].hud', 'chapters[].sections[].conditional'] as const;
/** F6 — campos de OBJETO com efeito no jogo (slides e layouts; a guarda recusa com `{ f6: 'refuse' }`). */
export const F6_OBJECT_FIELDS = ['imageExpr', 'control.type: meter'] as const;

/** Um campo da guarda da F6 (`F6_SLIDE_FIELDS`/`F6_PROJECT_FIELDS`/`F6_OBJECT_FIELDS`) ou uma função de `F6_FUNCTIONS`. */
export type F6Field =
  | (typeof F6_SLIDE_FIELDS)[number]
  | (typeof F6_PROJECT_FIELDS)[number]
  | (typeof F6_OBJECT_FIELDS)[number]
  | 'slideTime()';

/**
 * Como a mensagem da guarda CITA cada campo: o nome da INTERFACE em pt-BR (PLANO_F6 regra 9) e, entre
 * parênteses, a chave do JSON — quem abre o projeto num VNbobo antigo reconhece o que usou no editor; quem
 * mexe no JSON acha a chave. Uma lista só, para todo lugar que mostra o campo.
 */
export const F6_FIELD_LABELS: Readonly<Record<F6Field, string>> = Object.freeze({
  timers: 'Temporizadores (timers)',
  watches: 'Regras do Slide (watches)',
  showWhen: 'Mostrar na sequência só quando… (showWhen)',
  hud: 'HUD do Capítulo neste slide (hud)',
  'advance.when': 'Só deixar avançar quando… (advance.when)',
  'chapters[].watches': 'Regras do Capítulo (watches)',
  'chapters[].hud': 'HUD do Capítulo (hud)',
  'chapters[].sections[].conditional': 'Mostrar na sequência só quando… (conditional)',
  imageExpr: 'Trocar imagem conforme… (imageExpr)',
  'control.type: meter': 'Contador/Barra (meter)',
  'slideTime()': 'Tempo no slide (slideTime())',
});

export interface SlideValidationOptions {
  /**
   * Campos da F5 (`F5_SLIDE_FIELDS`): `accept` (PADRÃO desde o fechamento da F5 — quem consome
   * resolve com `resolveSlide`/`createSlideResolver`) ou `refuse` (quem não resolve, ou não deveria
   * ver esses campos: erro com mensagem clara).
   */
  f5?: 'refuse' | 'accept';
  /**
   * Lógica da F6 (`F6_SLIDE_FIELDS`, `F6_PROJECT_FIELDS`, `F6_OBJECT_FIELDS`, `F6_FUNCTIONS`): `accept`
   * (PADRÃO desde o fechamento da F6 — L11; quem joga/edita/constrói passa `ENGINE_ACCEPT` mesmo assim) ou
   * `refuse` (quem não joga a lógica: erro com a mensagem da F6).
   */
  f6?: 'refuse' | 'accept';
}

/** Opções dos pontos de entrada de projeto, seção e slide (as mesmas guardas). */
export type ValidationOptions = SlideValidationOptions;

/**
 * O que a engine ATUAL aceita: todo lugar que valida um projeto que esta engine joga/edita/constrói
 * passa esta constante (nunca um literal) — a troca de padrão no fechamento de uma fase é UMA linha.
 */
export const ENGINE_ACCEPT: Readonly<{ f5: 'accept'; f6: 'accept' }> = Object.freeze({
  f5: 'accept',
  f6: 'accept',
} as const);

/** A guarda está ligada nesta chamada? (só com `{ f5: 'refuse' }` explícito). */
const refusesF5 = (opts: SlideValidationOptions): boolean => opts.f5 === 'refuse';
/** F6: desligada por PADRÃO desde o fechamento da F6 (L11) — só liga com `{ f6: 'refuse' }` explícito. */
const refusesF6 = (opts: SlideValidationOptions): boolean => opts.f6 === 'refuse';

/** Erros da guarda da F5 para um slide (vazio = nenhum campo da F5). */
export function f5FieldIssues(slide: unknown, path = '$'): Issue[] {
  if (slide === null || typeof slide !== 'object') return [];
  const s = slide as Record<string, unknown>;
  const found = F5_SLIDE_FIELDS.filter((k) => s[k] !== undefined);
  if (!found.length) return [];
  return [
    {
      path,
      message:
        `slide com campos da F5 (${found.join(', ')}): este programa ainda não resolve slides vinculados ` +
        `e mostraria só os objetos próprios — atualize o player/editor (ou valide com { f5: 'accept' } ` +
        `depois de resolver com resolveSlide)`,
      severity: 'error',
    },
  ];
}

// ---------------------------------------------------------------------------
// Guarda da F6
// ---------------------------------------------------------------------------

/**
 * Mensagem da guarda da F6 (pt-BR, para quem joga/edita com um VNbobo antigo). `fields` = os RÓTULOS já
 * prontos (`F6_FIELD_LABELS`), na ordem em que aparecem.
 */
export function f6GuardMessage(fields: readonly string[]): string {
  return `este projeto usa a lógica da F6 (${fields.join(', ')}) — atualize o VNbobo`;
}

function f6Issue(path: string, fields: Iterable<string>): Issue[] {
  const list = [...new Set(fields)];
  return list.length ? [{ path, message: f6GuardMessage(list), severity: 'error' }] : [];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Campos de objeto da F6 numa lista de objetos crua (filhos de grupo inclusive; defensivo). */
function objectF6Fields(objects: unknown, out: Set<string>, depth = 0): void {
  if (!Array.isArray(objects) || depth > 64) return;
  for (const o of objects) {
    if (!isRecord(o)) continue;
    if (o.imageExpr !== undefined) out.add(F6_FIELD_LABELS.imageExpr);
    if (isRecord(o.control) && o.control.type === 'meter') out.add(F6_FIELD_LABELS['control.type: meter']);
    objectF6Fields(o.children, out, depth + 1);
  }
}

/** Chamadas a funções da F6 (`slideTime()`) em todo lugar com expressão do alvo (já tipado). */
function f6Calls(target: Project | Slide, out: Set<string>): void {
  try {
    forEachExprSite(target, (src, kind) => {
      if (kind !== 'varName')
        for (const f of exprCalls(src, kind, F6_FUNCTIONS)) out.add(F6_FIELD_LABELS[`${f}()` as F6Field] ?? `${f}()`);
    });
  } catch {
    // estrutura inválida: o validador estrutural já acusa
  }
}

/** Erros da guarda da F6 para um slide cru (vazio = nada da F6). */
export function f6SlideFieldIssues(slide: unknown, path = '$'): Issue[] {
  if (!isRecord(slide)) return [];
  const found = new Set<string>();
  for (const k of ['timers', 'watches', 'showWhen', 'hud'] as const)
    if (slide[k] !== undefined) found.add(F6_FIELD_LABELS[k]);
  if (isRecord(slide.advance) && slide.advance.when !== undefined) found.add(F6_FIELD_LABELS['advance.when']);
  objectF6Fields(slide.objects, found);
  f6Calls(slide as unknown as Slide, found);
  return f6Issue(path, found);
}

/** Erros da guarda da F6 para um arquivo de seção cru. */
export function f6SectionFieldIssues(json: unknown): Issue[] {
  const slides = isRecord(json) ? json.slides : undefined;
  if (!Array.isArray(slides)) return [];
  return slides.flatMap((s, i) => f6SlideFieldIssues(s, `$.slides[${i}]`));
}

/** Erros da guarda da F6 para um `project.json` cru (capítulos, seções, layouts, expressões). */
export function f6ProjectFieldIssues(json: unknown): Issue[] {
  if (!isRecord(json)) return [];
  const out: Issue[] = [];
  const chapters = Array.isArray(json.chapters) ? json.chapters : [];
  chapters.forEach((ch, ci) => {
    if (!isRecord(ch)) return;
    const found = new Set<string>();
    if (ch.watches !== undefined) found.add(F6_FIELD_LABELS['chapters[].watches']);
    if (ch.hud !== undefined) found.add(F6_FIELD_LABELS['chapters[].hud']);
    out.push(...f6Issue(`$.chapters[${ci}]`, found));
    const sections = Array.isArray(ch.sections) ? ch.sections : [];
    sections.forEach((sec, si) => {
      if (isRecord(sec) && sec.conditional !== undefined)
        out.push(
          ...f6Issue(`$.chapters[${ci}].sections[${si}]`, [F6_FIELD_LABELS['chapters[].sections[].conditional']]),
        );
    });
  });
  const layouts = Array.isArray(json.layouts) ? json.layouts : [];
  layouts.forEach((l, li) => {
    if (!isRecord(l)) return;
    const found = new Set<string>();
    objectF6Fields(l.objects, found);
    out.push(...f6Issue(`$.layouts[${li}]`, found));
  });
  const calls = new Set<string>();
  f6Calls(json as unknown as Project, calls);
  out.push(...f6Issue('$', calls));
  return out;
}

function guarded<T>(r: ValidationResult<T>, extra: Issue[]): ValidationResult<T> {
  if (!extra.length) return r;
  return { ok: false, errors: [...(r.ok ? [] : r.errors), ...extra], warnings: r.warnings };
}

function sectionF5Issues(json: unknown): Issue[] {
  const slides = (json as { slides?: unknown } | null)?.slides;
  if (!Array.isArray(slides)) return [];
  return slides.flatMap((s, i) => f5FieldIssues(s, `$.slides[${i}]`));
}

const projectGuard = (json: unknown, opts: ValidationOptions): Issue[] =>
  refusesF6(opts) ? f6ProjectFieldIssues(json) : [];
const sectionGuard = (json: unknown, opts: ValidationOptions): Issue[] => [
  ...(refusesF5(opts) ? sectionF5Issues(json) : []),
  ...(refusesF6(opts) ? f6SectionFieldIssues(json) : []),
];
const slideGuard = (json: unknown, opts: ValidationOptions): Issue[] => [
  ...(refusesF5(opts) ? f5FieldIssues(json) : []),
  ...(refusesF6(opts) ? f6SlideFieldIssues(json) : []),
];

export const validateProject = (json: unknown, opts: ValidationOptions = {}): ValidationResult<Project> =>
  guarded(run(projectV, json), projectGuard(json, opts));
export const validateSectionFile = (json: unknown, opts: ValidationOptions = {}): ValidationResult<SectionFile> =>
  guarded(run(sectionFileV, json), sectionGuard(json, opts));
export const validateSlide = (json: unknown, opts: ValidationOptions = {}): ValidationResult<Slide> =>
  guarded(run(slideV, json), slideGuard(json, opts));
export const validateSave = (json: unknown): ValidationResult<SaveData> => run(saveDataV, json);
export const validatePlayerProfile = (json: unknown): ValidationResult<PlayerProfile> => run(playerProfileV, json);
export const validateProfile = (json: unknown): ValidationResult<MacroRuleProfile> => run(macroRuleProfileV, json);
export const validatePatchFile = (json: unknown): ValidationResult<PatchFile> => run(patchFileV, json);
export const validateBuildManifest = (json: unknown): ValidationResult<BuildManifest> => run(buildManifestV, json);
export const validateImportReport = (json: unknown): ValidationResult<ImportReport> => run(importReportV, json);

function assertWith<T>(v: Validator<T>, json: unknown, what: string, extra: Issue[] = []): T {
  const r = guarded(run(v, json), extra);
  if (!r.ok) throw new FormatError(`${what} inválido`, r.errors);
  return r.value;
}

export const assertValidProject = (json: unknown, opts: ValidationOptions = {}): Project =>
  assertWith(projectV, json, 'project.json', projectGuard(json, opts));
export const assertValidSectionFile = (json: unknown, opts: ValidationOptions = {}): SectionFile =>
  assertWith(sectionFileV, json, 'Arquivo de seção', sectionGuard(json, opts));
export const assertValidSlide = (json: unknown, opts: ValidationOptions = {}): Slide =>
  assertWith(slideV, json, 'Slide', slideGuard(json, opts));
export const assertValidSave = (json: unknown): SaveData => assertWith(saveDataV, json, 'Save');
export const assertValidPlayerProfile = (json: unknown): PlayerProfile =>
  assertWith(playerProfileV, json, 'Perfil do jogador');
export const assertValidProfile = (json: unknown): MacroRuleProfile =>
  assertWith(macroRuleProfileV, json, 'Perfil de regras');
export const assertValidPatchFile = (json: unknown): PatchFile => assertWith(patchFileV, json, 'Arquivo de patches');

export {
  INTEGRITY_CODES,
  WEB_FORMAT_ISSUE_RE,
  checkProjectIntegrity,
  isWebAsset,
  tableRows,
  webActionIssue,
  webFormatIssue,
  type IntegrityCode,
  type IntegrityOptions,
} from './integrity.ts';
export type { Issue, Shape, ValidationResult, Validator } from './schema.ts';
export { run as runValidator } from './schema.ts';
/** Combinadores (`v.object`, `v.string`…) para validar formatos próprios de outros pacotes. */
export * as v from './schema.ts';
/** Validadores prontos de cada tipo (`schemas.slideV`, `schemas.actionV`…). */
export * as schemas from './schemas.ts';
