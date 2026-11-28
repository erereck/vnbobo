/**
 * `verifyProject`: monta o modelo e o grafo UMA vez e roda todas as checagens. Erros
 * (`severity: 'error'`) bloqueiam o build; avisos e informações não.
 *
 * F5 (P03): o modelo guarda o slide RESOLVIDO de cada slide (`buildModel`); fluxo, alvos de toque,
 * transbordo e expressões rodam sobre ele; assets e privacidade sobre o que está GRAVADO (cru,
 * layouts, personagens — é o que vai para o site); as regras `vn.*` estão em `vn.ts`. Os achados
 * repetidos de um objeto herdado (ou de layout) saem UMA vez, no slide que o define, com os outros
 * slides em `alsoIn` (`collapse.ts`).
 */
import {
  collectLayoutWorldTargets,
  collectWorldTargets,
  type Project,
  type SceneObject,
  type SectionFile,
  type SlideId,
  type WorldTargets,
} from '@vnbobo/format';
import { checkAssets } from './assets.ts';
import { collapseShared } from './collapse.ts';
import { VERIFY_CONFIG } from './config.ts';
import { checkExpressions, checkSlideRefs, checkTypeMismatch } from './expr.ts';
import { buildExprIndex } from './exprs.ts';
import { checkDistorted, checkIntensity, checkSensitive, checkUnderDialogue } from './f8-content.ts';
import { checkExclusiveVisited, checkPassageOutside } from './f8-expr.ts';
import { checkBranchOnly, checkEndsAtTitle, checkInescapableLoops, checkInheritsUnreached } from './f8-flow.ts';
import { chapterEndsReached, checkDeadLinks, checkFlow, flowSummary } from './flow.ts';
import { checkFonts, checkTextOverflow } from './fonts.ts';
import { analyzeFlow } from './graph.ts';
import { checkLogic } from './logic.ts';
import { buildModel, type ProjectModel } from './model.ts';
import { checkPrivacy } from './privacy.ts';
import { checkSlideRules } from './slide-rules.ts';
import { checkTouchTargets } from './touch.ts';
import { checkVn } from './vn.ts';
import type { ChapterFlowStats, VerifyCode, VerifyIssue, VerifyOptions, VerifyReport } from './types.ts';

/**
 * O que o MUNDO alcança no projeto (ações por ID/identidade e `visible()`/`textOf()` em todos os slides gravados
 * e nos layouts — `collectWorldTargets`): um objeto alcançado pelo ID, pela linhagem (`aliases`) ou pela
 * identidade pode ter o `hidden` base tirado pelo jogo; os outros ocultos nunca aparecem (W9, onda 2).
 */
function worldReach(model: ProjectModel): (o: SceneObject) => boolean {
  const world: WorldTargets = { objects: new Set(), identities: new Set() };
  for (const s of model.raw.values()) collectWorldTargets(s, world);
  for (const l of model.project.layouts ?? []) collectLayoutWorldTargets(l, world);
  return (o) =>
    world.objects.has(o.id) ||
    (o.identity !== undefined && world.identities.has(o.identity)) ||
    (o.aliases ?? []).some((a) => world.objects.has(a));
}

/** Alvo mínimo em pt: `minTouchPx` do projeto num palco de `referenceStagePx` px de largura. */
export function defaultMinTouchPt(project: Project): number {
  return (project.player.minTouchPx * project.stage.w) / VERIFY_CONFIG.referenceStagePx;
}

const SEVERITY_RANK = { error: 0, warn: 1, info: 2 } as const;

function sortIssues(model: ProjectModel, issues: VerifyIssue[]): VerifyIssue[] {
  const pos = (s: SlideId | undefined): number =>
    s === undefined ? -1 : (model.order.get(s) ?? Number.MAX_SAFE_INTEGER);
  return issues
    .map((issue, i) => ({ issue, i }))
    .sort(
      (a, b) =>
        pos(a.issue.slideId) - pos(b.issue.slideId) ||
        SEVERITY_RANK[a.issue.severity] - SEVERITY_RANK[b.issue.severity] ||
        a.issue.code.localeCompare(b.issue.code) ||
        a.i - b.i,
    )
    .map((x) => x.issue);
}

/** Roda todas as checagens. */
export function verifyProject(
  project: Project,
  sections: readonly SectionFile[],
  opts: VerifyOptions = {},
): VerifyReport {
  const model = buildModel(project, sections);
  const moduleOutcomes = opts.moduleOutcomes ?? (opts.modulesAlwaysWin ? 'win' : 'all');
  const analysis = analyzeFlow(model, {
    moduleOutcomes,
    ...(opts.maxFixedPointIterations !== undefined ? { maxFixedPointIterations: opts.maxFixedPointIterations } : {}),
  });

  const dead = checkDeadLinks(analysis);
  // link morto de objeto herdado: um achado (e um link no resumo) por definição, não por slide
  const deadKept = collapseShared(model, dead.issues);
  const links = deadKept.map((k) => dead.links[k.index] as (typeof dead.links)[number]);
  const flow = checkFlow(analysis);
  const issues: VerifyIssue[] = [];
  issues.push(...flow.issues);
  const exprs = buildExprIndex(model);
  issues.push(...checkExpressions(model, exprs));
  // W17 (codigo-01): visited("<slide que não existe>") — o parâmetro slideId do GAME_FUNCTIONS
  issues.push(...checkSlideRefs(model, exprs));
  // W17 (codigo-05): comparação de variável com literal de outro tipo
  issues.push(...checkTypeMismatch(model, exprs));

  const minTouchPt = opts.minTouchPt ?? defaultMinTouchPt(project);
  const tapOn = project.player.dialogueTapAdvance !== false;
  const blockers = opts.touchBlockers ?? 'aboveOrInteractive';
  const reaches = worldReach(model);
  for (const slide of model.slides.values()) {
    // num slide com MÓDULO (minigame) ou desafio, o módulo mexe nos objetos (`ObjectApi.visible`): todo oculto pode aparecer
    const worldReaches = slide.module || slide.challenge ? undefined : reaches;
    issues.push(
      ...checkTouchTargets(slide, minTouchPt, {
        uiOnly: tapOn && slide.advance.tapAnywhere === true,
        blockers,
        ...(worldReaches ? { worldReaches } : {}),
      }),
    );
    issues.push(...checkTextOverflow(project, slide));
  }
  issues.push(...checkPrivacy(project, sections));
  issues.push(...checkFonts(project, opts.freeFontFamilies));
  issues.push(...checkAssets(model, opts.files));
  issues.push(...checkVn(model));
  // F6 (L03): as regras adiadas da F4 e as da lógica e dos scripts
  issues.push(...checkSlideRules(model));
  issues.push(
    ...checkLogic(model, exprs, {
      ...(opts.scriptVars !== undefined ? { scriptVars: opts.scriptVars } : {}),
      ...(opts.tables !== undefined ? { tables: opts.tables } : {}),
    }),
  );

  // F8.16: os avisos novos (laço sem saída do PE10, herança, ramos, intensidade, sensível, proporção, caixa de fala)
  issues.push(...checkInescapableLoops(analysis));
  issues.push(...checkInheritsUnreached(analysis));
  issues.push(...checkBranchOnly(analysis));
  issues.push(...checkEndsAtTitle(analysis));
  issues.push(...checkDistorted(model));
  issues.push(...checkUnderDialogue(model));
  issues.push(...checkIntensity(model));
  issues.push(...checkSensitive(model));
  issues.push(...checkPassageOutside(model, exprs));
  issues.push(...checkExclusiveVisited(model, exprs));

  const sorted = sortIssues(model, [
    ...deadKept.map((k) => k.issue),
    ...dead.rules, // F6: links mortos das Regras do Capítulo (sem slide; fora do resumo)
    ...collapseShared(model, issues).map((k) => k.issue),
  ]);
  const counts: Partial<Record<VerifyCode, number>> = {};
  for (const i of sorted) counts[i.code] = (counts[i.code] ?? 0) + 1;

  const deadEnds = new Set(flow.deadEnds);
  const ends = chapterEndsReached(analysis);
  const chapters: ChapterFlowStats[] = project.chapters.map((ch) => {
    const ids = model.index.chapterSlides.get(ch.id) ?? [];
    const reachable = ids.filter((s) => analysis.reachable.has(s)).length;
    return {
      id: ch.id,
      slides: ids.length,
      hidden: ids.filter((s) => model.index.hidden.has(s)).length,
      reachable,
      unreachable: ids.length - reachable,
      deadEnds: ids.filter((s) => deadEnds.has(s)).length,
      endReachable: ends.has(ch.id),
    };
  });

  const generatedAt = (opts.now ? opts.now() : new Date()).toISOString();
  return {
    summary: flowSummary(analysis, flow, links, generatedAt),
    issues: sorted,
    chapters,
    counts,
  };
}

/** O relatório tem erro (bloqueia o build)? */
export function hasBlockingIssues(report: Pick<VerifyReport, 'issues'>): boolean {
  return report.issues.some((i) => i.severity === 'error');
}
