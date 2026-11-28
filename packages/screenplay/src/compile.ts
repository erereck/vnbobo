/**
 * Compilador: cenas analisadas + dados (`roteiro.json`, elenco, catálogo, palco, travamentos) → `Project` +
 * `SectionFile[]` + `frames` (F8_DESENHO §3.1, §3.3–§3.5; `docs/ROTEIRO.md`). Só tipos do `@vnbobo/format`; a
 * semântica compartilhada é a do formato (o avaliador de expressões, `iterationUnits`… — PLANO_F8 regra 8). PURO e
 * DETERMINÍSTICO: mesma entrada → mesma saída (§3.10). Dono: F8.03a.
 *
 * Fase 1 (`scene.ts`): cada cena, na ordem do capítulo, vira quadros e instruções de fluxo com o palco ESTÁTICO.
 * Fase 2 (`build.ts`): IDs (travamento + provisórios), fluxo, slides, quadros e o projeto.
 */
import type { Project, SectionFile, VariableDef } from '@vnbobo/format';
import { buildProject, type Frame, type NewId, type SceneReport, type UsedAsset } from './build.ts';
import { catalogAccess, createCastResolver, normalizeConfig, normalizeStage } from './data.ts';
import { engineRegistry } from './directives/index.ts';
import type { DirectiveRegistry } from './extension.ts';
import { probeFormatFeatures, type FormatFeatures } from './features.ts';
import type { SceneIdLock } from './ids.ts';
import { DEFAULT_LAYOUT_IDS } from './layouts.ts';
import type { ParsedScene } from './parse.ts';
import { SceneCompiler, type SceneDraft, type WalkState } from './scene.ts';
import type {
  ScreenplayCast,
  ScreenplayCatalog,
  ScreenplayConfig,
  ScreenplayDiagnostic,
  StageConfig,
} from './types.ts';

export type { Frame, FrameImage, NewId, SceneReport, UsedAsset } from './build.ts';
export {
  SCREENPLAY_CONFIG,
  SCREENPLAY_GENERATOR,
  DEFAULT_SLOTS,
  DEFAULT_LAYERS,
  TRANSITIONS,
  SHAKES,
} from './constants.ts';
export { probeFormatFeatures, NO_F8_FEATURES, type FormatFeatures } from './features.ts';
export { CONFIG_CONTENT_WARNING, CONFIG_UNKNOWN_KEY, checkConfigKeys } from './config-keys.ts';
export {
  catalogAccess,
  createCastResolver,
  normalizeConfig,
  normalizeStage,
  type CastCharacter,
  type CastResolver,
  type CatalogAccess,
  type CatalogImage,
  type NormalizedConfig,
  type NormalizedStage,
} from './data.ts';
export { defaultLayout, DEFAULT_LAYOUT_IDS } from './layouts.ts';
/** O registro da engine (núcleo + extensões instaladas, como a vitrine da F8.03d) — o padrão do compilador. */
export { engineRegistry, freshEngineRegistry } from './directives/index.ts';
export { parseMarkup, normalizeText, textHash, splitAnchor } from './text.ts';
export { translateExpr, varName } from './expr.ts';
export { placeCharacter, placeImage, eyeLineY, artBox } from './stage.ts';
export { aliasFromFileName, mergeCatalog, usefulArtBox, type CatalogScan, type CatalogMergeReport } from './catalog.ts';

export interface CompileInput {
  readonly scenes: readonly ParsedScene[];
  /** `roteiro.json` (ausente = os padrões: um capítulo `cap1` com as cenas em ordem de nome). */
  readonly config?: ScreenplayConfig;
  readonly catalog?: ScreenplayCatalog;
  readonly cast?: ScreenplayCast;
  /** `palco*.json` (juntados; chave repetida = erro). */
  readonly stage?: readonly StageConfig[];
  /** Travamentos (`<cena>.ids.json`), por ID de cena. */
  readonly locks?: Readonly<Record<string, SceneIdLock>>;
  /** Padrões do projeto sem `roteiro.json` (o nome da pasta). */
  readonly projectId?: string;
  readonly title?: string;
  /** Registro de diretivas/atributos (padrão: `engineRegistry()` — o núcleo e as extensões da engine, como a vitrine). */
  readonly registry?: DirectiveRegistry;
  /** O que o formato tem da F8 (padrão: conferido no formato instalado). */
  readonly features?: FormatFeatures;
  /** Dados extras para a extensão (`ctx.resolve.data`). */
  readonly data?: Readonly<Record<string, unknown>>;
}

export interface CompileResult {
  readonly project: Project;
  readonly sections: readonly SectionFile[];
  /** UM quadro por slide, na ordem das cenas — a entrada das regras de continuidade (03b). */
  readonly frames: readonly Frame[];
  readonly diagnostics: readonly ScreenplayDiagnostic[];
  /** O travamento de cada cena depois desta geração (o que `--integrar` grava). */
  readonly locks: Readonly<Record<string, SceneIdLock>>;
  /** IDs que não vieram do travamento (provisórios). */
  readonly newIds: readonly NewId[];
  /** Resumo por cena (relatórios). */
  readonly scenes: readonly SceneReport[];
  /** Assets usados, por alias (a CLI copia/vincula os arquivos). */
  readonly assets: Readonly<Record<string, UsedAsset>>;
  /** Variáveis que nasceram nos `.vnr`. */
  readonly implicitVariables: readonly string[];
}

/** Os códigos de personagem usados nas cenas (falas e `@entra`/`@expr`/`@tremor`). */
function codesInUse(scenes: readonly ParsedScene[]): string[] {
  const out = new Set<string>();
  for (const s of scenes)
    for (const n of s.nodes) {
      if (n.kind === 'speech') out.add(n.speaker);
      else if (n.kind === 'directive' && (n.name === 'entra' || n.name === 'expr' || n.name === 'nome')) {
        const first = n.args.find((t) => t.kind === 'word');
        if (first && /^[A-Z][A-Z0-9_]*$/.test(first.value)) out.add(first.value);
      }
    }
  return [...out].sort();
}

export function compileScreenplay(input: CompileInput): CompileResult {
  const diagnostics: ScreenplayDiagnostic[] = [];
  const diag = (d: ScreenplayDiagnostic): void => {
    diagnostics.push(d);
  };
  const features = input.features ?? probeFormatFeatures();
  const config = normalizeConfig(
    input.config,
    input.scenes,
    { ...(input.projectId ? { projectId: input.projectId } : {}), ...(input.title ? { title: input.title } : {}) },
    diag,
  );
  const stage = normalizeStage(input.stage ?? [], diag);
  const catalog = catalogAccess(input.catalog);
  if (input.catalog && !input.catalog.imagens)
    diag({
      severity: 'error',
      code: 'dados.catalogo',
      message: 'catalogo.json sem "imagens" (formato desconhecido — gere com vnbobo roteiro --catalogar)',
      at: { file: 'catalogo.json', line: 1, column: 1 },
    });
  const cast = createCastResolver(input.cast, catalog, codesInUse(input.scenes));
  for (const [code, c] of Object.entries(input.cast?.personagens ?? {}))
    if (c && c.estatura !== undefined && (typeof c.estatura !== 'number' || !Number.isFinite(c.estatura)))
      diag({
        severity: 'warning',
        code: 'dados.estatura',
        message: `elenco.json: estatura de ${code} não é um número (pt): ignorada`,
        at: { file: 'elenco.json', line: 1, column: 1 },
      });
  const variables = new Map<string, VariableDef>();
  for (const v of config.variables) variables.set(v.name, v);
  const implicitVars = new Set<string>();
  const layouts = new Set<string>([...DEFAULT_LAYOUT_IDS, ...Object.keys(stage.layouts)]);
  const registry = input.registry ?? engineRegistry();
  // gancho de pós-compilação (F8.03a-fix): a sessão de cada finalizador mora em data[key]
  const data: Record<string, unknown> = { ...(input.data ?? {}) };
  for (const f of registry.finalizers) if (data[f.key] === undefined) data[f.key] = f.create();
  const drafts: SceneDraft[] = [];
  for (const ch of config.chapters) {
    if (!ch.generate) continue;
    let previous: WalkState | undefined;
    for (const scene of ch.scenes) {
      const sc = new SceneCompiler(
        scene,
        ch,
        {
          config,
          stage,
          catalog,
          cast,
          registry,
          features,
          data,
          variables,
          implicitVars,
          layouts,
          diag,
        },
        previous,
      );
      const draft = sc.run();
      drafts.push(draft);
      previous = draft.finalState;
    }
  }
  const out = buildProject(drafts, {
    config,
    stage,
    catalog,
    cast,
    features,
    variables,
    implicitVars,
    locks: input.locks ?? {},
    diag,
  });
  let result: CompileResult = {
    project: out.project,
    sections: out.sections,
    frames: out.frames,
    diagnostics,
    locks: out.locks,
    newIds: out.newIds,
    scenes: out.scenes,
    assets: out.assets,
    implicitVariables: [...implicitVars].sort(),
  };
  for (const f of registry.finalizers) result = f.finalize(result, { session: data[f.key], stage: input.stage ?? [] });
  return result;
}

/**
 * F8.03a-fix (PE03): as OUTRAS cenas que uma cena cita — alvos de salto e de opção (`CENA`, `CENA#rotulo`), o
 * `fecha-vazio ->` do `@escolha`, `acao=ir:CENA…` de botão e as funções `visto/aqui/vezes/escolhido(CENA…)` em
 * condições (`@se`, `se …` de linha e de opção). IDs como escritos, sem repetição, em ordem.
 */
export function sceneReferences(scene: ParsedScene): string[] {
  const out = new Set<string>();
  const add = (id: string | undefined): void => {
    if (id && id !== scene.id) out.add(id);
  };
  const fromExpr = (src: string | undefined): void => {
    if (!src) return;
    for (const m of src.matchAll(/\b(?:visto|aqui|vezes|escolhido)\s*\(\s*([A-Za-z0-9][A-Za-z0-9_-]*)\s*(?:#|\))/g))
      add(m[1]);
  };
  const fromRaw = (raw: string): void => {
    const t = raw.trim();
    if (!t.startsWith('#')) add(t.split('#')[0]);
  };
  for (const n of scene.nodes) {
    if (n.kind === 'jump') add(n.target.scene);
    else if (n.kind === 'option') {
      add(n.target.scene);
      fromExpr(n.cond?.source);
    } else if (n.kind === 'directive') {
      fromExpr(n.cond?.source);
      if (n.name === 'se') fromExpr(n.rest);
      if (n.name === 'escolha') {
        const k = n.args.findIndex((a) => a.value === '->');
        const t = k >= 0 ? n.args[k + 1] : undefined;
        if (t) fromRaw(t.value);
      }
      for (const a of n.args)
        if (a.kind === 'named' && a.key === 'acao' && a.value.startsWith('ir:')) fromRaw(a.value.slice(3));
    }
  }
  return [...out];
}

/** Há erro entre os diagnósticos? */
export function hasErrors(diagnostics: readonly ScreenplayDiagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === 'error');
}
