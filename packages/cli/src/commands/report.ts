/**
 * `vnbobo report <projeto>` — junta o relatório da importação (`import/report.json`), o fluxo
 * (verificador rodado AGORA sobre o projeto gravado), a fidelidade (`local/fidelity/<id>/fidelity.json`,
 * se existir) e o peso do último build (`local/dist/<id>/game/build.json`, se existir) e regrava
 * `import/report.json` (com `flow`, `fidelity`, `weight.builtBytes`) e `import/report.html`.
 *
 * O HTML é o do importador (`renderReportHtml`: avisos por código de `WARNING_CODES`, macros,
 * fontes, peso…) com uma parte da CLI: alertas no TOPO (`flow.incomplete`, build bloqueado), o
 * verificador por capítulo e os achados por código de `VERIFY_CODES` (catálogo próprio — FORMATO
 * §11.3), o build e o link para o relatório de fidelidade. F5 (P04): as contagens da camada de visual
 * novel — slides vinculados, bases, cadeia máxima, falas, passos, layouts (em uso pelo resolvido),
 * personagens, sobrescritas (`resolveProject`, `vnStatsLine`, `vnHtml`); só no terminal e no HTML (o
 * `ImportReport` é do formato, congelado na onda 1). F6 (L04-A): as contagens da lógica sem código e dos scripts —
 * scripts, "Executar macro", Regras do Slide/do Capítulo, temporizadores, HUD, componentes, "mostrar/só avançar
 * quando", barras, "trocar imagem conforme" (`logicStats`, `logicStatsLine`, `logicHtml`); também só terminal e HTML.
 *
 * Também exporta os formatadores usados por `import`, `verify` e `build`. Dono: T11 CLI.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import {
  WARNING_CODES,
  forEachAction,
  forEachChapterAction,
  forEachLayoutAction,
  forEachObject,
  serializeDocument,
  validateBuildManifest,
  validateImportReport,
  type BuildManifest,
  type FidelitySummary,
  type ImportReport,
  type Issue,
  type Project,
  type SceneObject,
  type SectionFile,
  type Severity,
  type WarningCode,
} from '@vnbobo/format';
import { macroSummary, renderReportHtml } from '@vnbobo/importer';
import { VERIFY_CODES, type VerifyCode, type VerifyIssue, type VerifyReport } from '@vnbobo/verify';
import {
  CLI_CONFIG,
  CliError,
  checkPublishable,
  dirSize,
  displayPath,
  fmtInt,
  fmtMB,
  fmtMs,
  fmtPct,
  formatIntegrityIssue,
  hasVnLayer,
  loadProjectDir,
  patchStatusLabel,
  readImportReport,
  resolveProject,
  vnStatsLine,
  type PublishBlocker,
  type PublishCheck,
  type VnStats,
} from '../config.ts';
import { replaceLiteral } from '../html.ts';
import { distDir, vnboboPaths, projectDir, type VnboboPaths } from '../paths.ts';
import { locateForCommand } from '../project-dir.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { verifyLoaded } from './verify.ts';

export { readImportReport };

const ALLOW_HINT: Record<PublishBlocker['kind'], string> = {
  partial: 'VNBOBO_BUILD_ALLOW=partial só para conferir localmente',
  drafts: 'VNBOBO_BUILD_ALLOW=drafts',
  patches: 'VNBOBO_BUILD_ALLOW=patches',
};

/** Linhas do terminal para o que impede a publicação (parcial, rascunhos, patches), no TOPO. */
export function publishBlockerLines(
  blockers: readonly PublishBlocker[],
  max: number = CLI_CONFIG.issueSamples,
): string[] {
  const out: string[] = [];
  for (const b of blockers) {
    out.push(`ATENÇÃO: o build RECUSA publicar — ${b.message}`);
    for (const d of b.details.slice(0, max)) out.push(`  ${d}`);
    if (b.details.length > max) out.push(`  … e mais ${fmtInt(b.details.length - max)}`);
    out.push(`  (publicar mesmo assim: ${ALLOW_HINT[b.kind]})`);
  }
  return out;
}

const SEV_LABEL: Record<Severity, string> = { error: 'erro', warn: 'aviso', info: 'info' };
const SEV_RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 };

/** Códigos que vão para o TOPO (invalidam a leitura do resto). */
const TOP_CODES: readonly VerifyCode[] = ['flow.incomplete'];

/** Imprime um `CliError` (mensagem + problemas, limitados). */
export function printCliError(io: CliIO, e: CliError, max = 40): void {
  io.err(`Erro: ${e.message}`);
  for (const i of e.issues.slice(0, max)) io.err(`  ${i}`);
  if (e.issues.length > max) io.err(`  … e mais ${fmtInt(e.issues.length - max)}`);
}

export interface IssueGroup {
  code: string;
  /** A mais grave do código (um código pode ter severidades diferentes por caso). */
  severity: Severity;
  description: string;
  count: number;
  bySeverity: Record<Severity, number>;
  items: { slideId?: string; objectId?: string; message: string; severity: Severity; alsoIn?: readonly string[] }[];
}

/**
 * F5 (P03 → P04): achado de objeto HERDADO ou do layout sai UMA vez, no slide que o define, com os outros slides
 * em `VerifyIssue.alsoIn` — "(também em 11 slide(s): a, b, c…)". A frase é NEUTRA (W9, pedido 2 da P03): os
 * slides do `alsoIn` HERDAM do citado (objeto do palco), USAM o layout (objeto de layout) ou têm falas do mesmo
 * personagem (`vn.portraitMissing`).
 */
export function alsoInText(alsoIn: readonly string[] | undefined, max = 3): string {
  if (!alsoIn?.length) return '';
  const shown = alsoIn.slice(0, max).join(', ');
  return ` (também em ${fmtInt(alsoIn.length)} slide(s): ${shown}${alsoIn.length > max ? ', …' : ''})`;
}

/**
 * Achados do verificador agrupados por código: `flow.incomplete` primeiro, depois por severidade
 * (erro, aviso, info) e quantidade. Erros de integridade do projeto entram como
 * `project.integrity` (erro).
 */
export function groupVerifyIssues(
  issues: readonly VerifyIssue[],
  integrityErrors: readonly Issue[] = [],
  integrityWarnings: readonly Issue[] = [],
): IssueGroup[] {
  const map = new Map<string, IssueGroup>();
  for (const i of issues) {
    let g = map.get(i.code);
    if (!g) {
      g = {
        code: i.code,
        severity: i.severity,
        description: VERIFY_CODES[i.code].description,
        count: 0,
        bySeverity: { error: 0, warn: 0, info: 0 },
        items: [],
      };
      map.set(i.code, g);
    }
    if (SEV_RANK[i.severity] < SEV_RANK[g.severity]) g.severity = i.severity;
    g.count++;
    g.bySeverity[i.severity]++;
    g.items.push({
      ...(i.slideId ? { slideId: i.slideId } : {}),
      ...(i.objectId ? { objectId: i.objectId } : {}),
      message: i.message,
      severity: i.severity,
      ...(i.alsoIn?.length ? { alsoIn: i.alsoIn } : {}),
    });
  }
  const integrity = (list: readonly Issue[], severity: Severity, code: string, description: string): void => {
    if (!list.length) return;
    map.set(code, {
      code,
      severity,
      description,
      count: list.length,
      bySeverity: { error: 0, warn: 0, info: 0, [severity]: list.length },
      items: list.map((i) => ({ message: formatIntegrityIssue(i), severity })),
    });
  };
  integrity(
    integrityErrors,
    'error',
    'project.integrity',
    'Integridade do projeto (referência pendente, ID repetido…): o build recusa.',
  );
  integrity(integrityWarnings, 'warn', 'project.integrity:warn', 'Integridade do projeto (avisos).');
  const top = (c: string): number => (TOP_CODES.includes(c as VerifyCode) ? 0 : 1);
  return [...map.values()].sort(
    (a, b) =>
      top(a.code) - top(b.code) ||
      SEV_RANK[a.severity] - SEV_RANK[b.severity] ||
      b.count - a.count ||
      a.code.localeCompare(b.code),
  );
}

const where = (i: { slideId?: string; objectId?: string }): string => i.objectId ?? i.slideId ?? '';

/** Linhas do terminal com o resultado do verificador (resumo, capítulos, achados por código). */
export function verifyTextLines(
  v: VerifyReport,
  opts: {
    samples?: number;
    integrityErrors?: readonly Issue[];
    integrityWarnings?: readonly Issue[];
    /** Só os exemplos dos ERROS (o resto só com a contagem). */
    compact?: boolean;
    /** Para marcar capítulos `launcher` (menu sem fim, por definição). */
    project?: Pick<Project, 'chapters'>;
  } = {},
): string[] {
  const launchers = new Set((opts.project?.chapters ?? []).filter((c) => c.kind === 'launcher').map((c) => c.id));
  const out: string[] = [];
  const samples = opts.samples ?? CLI_CONFIG.issueSamples;
  const groups = groupVerifyIssues(v.issues, opts.integrityErrors, opts.integrityWarnings);
  for (const g of groups.filter((x) => TOP_CODES.includes(x.code as VerifyCode)))
    out.push(`ATENÇÃO: ${g.code} — ${g.description} (alcançáveis e becos sem saída podem estar incompletos)`);
  const s = v.summary;
  out.push(
    `Fluxo: ${fmtInt(s.reachable)} alcançáveis · ${fmtInt(s.unreachable.length)} inalcançáveis · ` +
      `${fmtInt(s.deadEnds.length)} becos sem saída · ${fmtInt(s.deadLinks.length)} links mortos`,
  );
  if (v.chapters?.length) {
    out.push(
      `Capítulos: ${v.chapters
        .map(
          (c) =>
            `${c.id} ${fmtInt(c.reachable)}/${fmtInt(c.slides)} alcançáveis, ` +
            (launchers.has(c.id) ? 'menu (launcher)' : `fim ${c.endReachable ? 'alcançável' : 'NÃO alcançável'}`),
        )
        .join(' · ')}`,
    );
  }
  const bySev: Record<Severity, number> = { error: 0, warn: 0, info: 0 };
  for (const g of groups) for (const k of ['error', 'warn', 'info'] as const) bySev[k] += g.bySeverity[k];
  out.push(`Achados: ${fmtInt(bySev.error)} erro(s), ${fmtInt(bySev.warn)} aviso(s), ${fmtInt(bySev.info)} info`);
  for (const g of groups) {
    out.push(
      `  ${SEV_LABEL[g.severity].padEnd(5)} ${g.code} ×${fmtInt(g.count)}${mixedSeverity(g)} — ${g.description}`,
    );
    if (opts.compact && g.severity !== 'error') continue;
    // exemplos: os mais graves primeiro
    const items = [...g.items].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
    for (const i of items.slice(0, samples))
      out.push(`        ${where(i) ? `${where(i)}: ` : ''}${i.message}${alsoInText(i.alsoIn)}`);
    if (items.length > samples) out.push(`        … e mais ${fmtInt(items.length - samples)}`);
  }
  return out;
}

/** ` (37 aviso, 15 info)` quando o código aparece com mais de uma severidade. */
function mixedSeverity(g: IssueGroup): string {
  const parts = (['error', 'warn', 'info'] as const).filter((k) => g.bySeverity[k] > 0);
  if (parts.length < 2) return '';
  return ` (${parts.map((k) => `${fmtInt(g.bySeverity[k])} ${SEV_LABEL[k]}`).join(', ')})`;
}

/** Linhas do terminal com o resumo de uma importação (capítulos, macros, avisos por código, patches). */
export function importReportLines(report: ImportReport, top: number = CLI_CONFIG.topCodes): string[] {
  const out: string[] = [];
  for (const c of report.chapters)
    out.push(
      `  ${c.id.padEnd(6)} ${fmtInt(c.slides).padStart(6)} slides (${fmtInt(c.hidden)} ocultos) · ${fmtInt(c.objects)} objetos · ` +
        `${fmtInt(c.effects)} efeitos · ${fmtInt(c.warnings)} avisos · ${fmtPct(c.slidesWithoutWarnings, c.slides)} sem aviso`,
    );
  const ms = macroSummary(report.macros);
  if (ms.length)
    out.push(
      `Macros resolvidas: ${ms
        .map(
          (m) =>
            `${m.chapter} ${fmtPct(m.resolved, m.total)} (${fmtInt(m.resolved)}/${fmtInt(m.total)}${m.missing ? `, ${fmtInt(m.missing)} inexistentes no VBA` : ''})`,
        )
        .join(' · ')}`,
    );
  const counts = new Map<WarningCode, number>();
  for (const w of report.warnings) counts.set(w.code, (counts.get(w.code) ?? 0) + 1);
  const sorted = [...counts.entries()].sort(
    (a, b) =>
      SEV_RANK[WARNING_CODES[a[0]].severity] - SEV_RANK[WARNING_CODES[b[0]].severity] ||
      b[1] - a[1] ||
      a[0].localeCompare(b[0]),
  );
  const bySev: Record<Severity, number> = { error: 0, warn: 0, info: 0 };
  for (const w of report.warnings) bySev[w.severity]++;
  out.push(
    `Avisos da importação: ${fmtInt(report.warnings.length)} (${fmtInt(bySev.error)} erro(s), ${fmtInt(bySev.warn)} aviso(s), ${fmtInt(bySev.info)} info)`,
  );
  for (const [code, n] of sorted.slice(0, top))
    out.push(`  ${SEV_LABEL[WARNING_CODES[code].severity].padEnd(5)} ${code} ×${fmtInt(n)}`);
  if (sorted.length > top) {
    const rest = sorted.slice(top).reduce((n, [, k]) => n + k, 0);
    out.push(`  … e mais ${sorted.length - top} código(s) (${fmtInt(rest)} avisos) — ver report.html`);
  }
  if (report.unresolved.length) out.push(`Referências não resolvidas: ${fmtInt(report.unresolved.length)}`);
  if (report.patches?.length) {
    const st: Record<string, number> = {};
    for (const p of report.patches) st[p.status] = (st[p.status] ?? 0) + 1;
    out.push(
      `Patches: ${Object.entries(st)
        .map(([k, n]) => `${fmtInt(n)} ${patchStatusLabel(k, true)}`)
        .join(', ')}`,
    );
    for (const p of report.patches.filter((x) => x.status !== 'applied'))
      out.push(`  ${patchStatusLabel(p.status)}: ${p.id}${p.detail ? ` — ${p.detail}` : ''}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// HTML (parte da CLI injetada no relatório do importador)
// ---------------------------------------------------------------------------

const esc = (s: string): string =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function htmlTable(head: string[], rows: string[][], numeric: number[] = []): string {
  const th = head.map((h, i) => `<th${numeric.includes(i) ? ' class="n"' : ''}>${esc(h)}</th>`).join('');
  const tr = rows
    .map((r) => `<tr>${r.map((c, i) => `<td${numeric.includes(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="wrap"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

export interface ReportContext {
  verify?: VerifyReport;
  integrityErrors?: readonly Issue[];
  integrityWarnings?: readonly Issue[];
  /** O que impede a publicação (`checkPublishable`): alerta no TOPO. */
  publishBlockers?: readonly PublishBlocker[];
  /** `dir` = pasta do site para MOSTRAR (relativa à raiz do repositório quando dentro dele). */
  build?: { manifest: BuildManifest; siteBytes: number; siteFiles: number; dir: string };
  /** Link relativo (a partir de `import/report.html`) para o relatório de fidelidade. */
  fidelityHref?: string;
  /** Camada de visual novel (F5): slides vinculados, falas, layouts (`resolveProject`). */
  vn?: VnStats;
  /** Lógica da F6 e scripts (`logicStats`). */
  logic?: LogicStats;
}

/** Seção HTML "Camada de visual novel" (F5): o que o projeto usa de slide vinculado, falas e layouts. */
export function vnHtml(s: VnStats): string {
  const head = `<h2>Camada de visual novel (slide vinculado)</h2>`;
  if (!hasVnLayer(s) && !s.characters)
    return `${head}<p class="muted">Nenhum slide vinculado, fala ou layout de jogo: cada slide é desenhado só com os objetos dele (jogo importado ou criado slide a slide).</p>`;
  const behaviors = Object.entries(s.byBehavior)
    .map(([b, n]) => `${esc(b)} ×${fmtInt(n)}`)
    .join(', ');
  return [
    head,
    `<p class="muted">Contado nos slides gravados; layouts "em uso" pelo slide RESOLVIDO (o player e o build resolvem; o site publica os slides crus).</p>`,
    htmlTable(
      [
        'Slides',
        'Vinculados',
        'Bases',
        'Cadeia máx. (saltos)',
        'Falas',
        'Passos sem fala',
        'Layouts (em uso)',
        'Personagens',
        'Sobrescritas / remoções',
      ],
      [
        [
          fmtInt(s.slides),
          fmtInt(s.linked),
          fmtInt(s.bases),
          fmtInt(s.maxDepth),
          fmtInt(s.lines),
          fmtInt(s.steps),
          `${fmtInt(s.layouts)} (${fmtInt(s.layoutsUsed)})${behaviors ? ` — ${behaviors}` : ''}`,
          fmtInt(s.characters),
          `${fmtInt(s.overrides)} / ${fmtInt(s.removed)}`,
        ],
      ],
      [0, 1, 2, 3, 4, 5, 7],
    ),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// F6 (L04-A) — contagens da lógica sem código e dos scripts (FORMATO §5.9)
// ---------------------------------------------------------------------------

/** O que o projeto usa da lógica da F6 e dos scripts (contado nos arquivos gravados — slides CRUS e layouts). */
export interface LogicStats {
  /** Módulos de script (`ModuleDecl.entry = scripts/…`). */
  scripts: number;
  /** Ações "Executar macro" (`runScript`) em slides, layouts e Regras do Capítulo. */
  runScript: number;
  /** Regras do Slide (`Slide.watches`). */
  slideRules: number;
  /** Regras do Capítulo (`Chapter.watches`). */
  chapterRules: number;
  /** Temporizadores (`Slide.timers`). */
  timers: number;
  /** Slides com "Mostrar na sequência só quando…" (`showWhen`). */
  showWhen: number;
  /** Slides com "Só deixar avançar quando…" (`advance.when`). */
  advanceWhen: number;
  /** Capítulos com HUD (`Chapter.hud`). */
  huds: number;
  /** Slides com `hud: 'hide'` / `hud: 'show'`. */
  hudHidden: number;
  hudShown: number;
  /** Contadores/Barras (`control.type: 'meter'`) e "Trocar imagem conforme…" (`imageExpr`), slides + layouts. */
  meters: number;
  imageExpr: number;
  /** Componentes (raízes com `component` sem `part`) e o tipo de cada um. */
  components: number;
  byComponent: Record<string, number>;
}

/** Conta a lógica da F6 de um projeto lido (`loadProjectDir`): o que o `vnbobo report` mostra. */
export function logicStats(project: Project, sections: readonly SectionFile[]): LogicStats {
  const s: LogicStats = {
    scripts: (project.modules ?? []).filter((m) => m.entry.startsWith('scripts/')).length,
    runScript: 0,
    slideRules: 0,
    chapterRules: 0,
    timers: 0,
    showWhen: 0,
    advanceWhen: 0,
    huds: 0,
    hudHidden: 0,
    hudShown: 0,
    meters: 0,
    imageExpr: 0,
    components: 0,
    byComponent: {},
  };
  const countObjects = (objects: readonly SceneObject[]): void =>
    forEachObject(objects, (o) => {
      if (o.kind === 'control' && o.control.type === 'meter') s.meters++;
      if (o.kind === 'image' && o.imageExpr !== undefined) s.imageExpr++;
      if (o.component && o.component.part === undefined) {
        s.components++;
        s.byComponent[o.component.type] = (s.byComponent[o.component.type] ?? 0) + 1;
      }
    });
  const onAction = (a: { do: string }): void => {
    if (a.do === 'runScript') s.runScript++;
  };
  for (const c of project.chapters) {
    s.chapterRules += c.watches?.length ?? 0;
    if (c.hud) s.huds++;
    forEachChapterAction(c, onAction);
  }
  for (const l of project.layouts ?? []) {
    countObjects(l.objects ?? []);
    forEachLayoutAction(l, onAction);
  }
  for (const f of sections)
    for (const slide of f.slides) {
      s.slideRules += slide.watches?.length ?? 0;
      s.timers += slide.timers?.length ?? 0;
      if (slide.showWhen !== undefined) s.showWhen++;
      if (slide.advance.when !== undefined) s.advanceWhen++;
      if (slide.hud === 'hide') s.hudHidden++;
      if (slide.hud === 'show') s.hudShown++;
      countObjects(slide.objects);
      forEachAction(slide, onAction);
    }
  return s;
}

/** O projeto usa alguma coisa da lógica da F6 ou scripts? */
export const hasLogic = (s: LogicStats): boolean =>
  s.scripts + s.runScript + s.slideRules + s.chapterRules + s.timers + s.showWhen + s.advanceWhen + s.huds > 0 ||
  s.hudHidden + s.hudShown + s.meters + s.imageExpr + s.components > 0;

const componentList = (s: LogicStats): string =>
  Object.entries(s.byComponent)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([t, n]) => `${t} ×${fmtInt(n)}`)
    .join(', ');

/** Uma linha para o terminal (`vnbobo report`). */
export function logicStatsLine(s: LogicStats): string {
  if (!hasLogic(s)) return 'Lógica (F6): nenhuma regra, temporizador, HUD, componente ou script';
  const comps = componentList(s);
  return (
    `Lógica (F6): ${fmtInt(s.scripts)} script(s) (${fmtInt(s.runScript)} "Executar macro"), ` +
    `${fmtInt(s.slideRules + s.chapterRules)} regra(s) (${fmtInt(s.chapterRules)} do capítulo), ` +
    `${fmtInt(s.timers)} temporizador(es), HUD em ${fmtInt(s.huds)} capítulo(s)` +
    `${s.hudHidden || s.hudShown ? ` (oculto em ${fmtInt(s.hudHidden)}, à mostra em ${fmtInt(s.hudShown)} slide(s))` : ''}, ` +
    `${fmtInt(s.components)} componente(s)${comps ? ` (${comps})` : ''}, ` +
    `"mostrar só quando" ${fmtInt(s.showWhen)}, "só avançar quando" ${fmtInt(s.advanceWhen)}, ` +
    `barras ${fmtInt(s.meters)}, "trocar imagem conforme" ${fmtInt(s.imageExpr)}`
  );
}

/** Seção HTML "Lógica e scripts" (F6). */
export function logicHtml(s: LogicStats): string {
  const head = `<h2>Lógica e scripts (F6)</h2>`;
  if (!hasLogic(s))
    return `${head}<p class="muted">Nenhuma regra, temporizador, HUD, componente ou script: a lógica do projeto (se houver) está nas ações dos objetos e dos slides.</p>`;
  return [
    head,
    `<p class="muted">Contado nos arquivos gravados (slides e layouts). Os scripts são empacotados pelo build em <code>game/scripts/</code>; o site publicado bloqueia <code>eval</code> (CSP).</p>`,
    htmlTable(
      [
        'Scripts',
        '"Executar macro"',
        'Regras do Slide',
        'Regras do Capítulo',
        'Temporizadores',
        'HUD (capítulos)',
        'Componentes',
        'Mostrar só quando',
        'Só avançar quando',
        'Barras',
        'Trocar imagem conforme',
      ],
      [
        [
          fmtInt(s.scripts),
          fmtInt(s.runScript),
          fmtInt(s.slideRules),
          fmtInt(s.chapterRules),
          fmtInt(s.timers),
          `${fmtInt(s.huds)}${s.hudHidden || s.hudShown ? ` (oculto em ${fmtInt(s.hudHidden)}, à mostra em ${fmtInt(s.hudShown)})` : ''}`,
          `${fmtInt(s.components)}${componentList(s) ? ` — ${esc(componentList(s))}` : ''}`,
          fmtInt(s.showWhen),
          fmtInt(s.advanceWhen),
          fmtInt(s.meters),
          fmtInt(s.imageExpr),
        ],
      ],
      [0, 1, 2, 3, 4, 7, 8, 9, 10],
    ),
  ].join('\n');
}

const CLI_CSS = `
.alert{border:1px solid var(--err);border-left-width:6px;border-radius:8px;padding:10px 14px;margin:12px 0;background:var(--card)}
.alert.warn{border-color:var(--warn)}.alert b{display:block;margin-bottom:2px}
`;

/** Relatório HTML completo: o do importador + alertas no topo + verificador + build + fidelidade. */
export function renderCliReportHtml(report: ImportReport, ctx: ReportContext = {}): string {
  const base = renderReportHtml(report);
  const top: string[] = [];
  const parts: string[] = [];
  for (const b of ctx.publishBlockers ?? [])
    top.push(
      `<div class="alert"><b>O build recusa publicar: ${esc(b.message)}</b>${b.details
        .slice(0, CLI_CONFIG.htmlIssueSamples)
        .map((d) => esc(d))
        .join(
          '<br>',
        )}<br><span class="muted">Publicar mesmo assim: <code>${esc(ALLOW_HINT[b.kind])}</code>.</span></div>`,
    );
  const v = ctx.verify;
  if (v) {
    const groups = groupVerifyIssues(v.issues, ctx.integrityErrors, ctx.integrityWarnings);
    const errors = groups.reduce((n, g) => n + g.bySeverity.error, 0);
    for (const g of groups.filter((x) => TOP_CODES.includes(x.code as VerifyCode)))
      top.push(
        `<div class="alert warn"><b>${esc(g.code)} — o verificador não convergiu</b>${esc(g.description)} Os números de fluxo abaixo podem estar incompletos.</div>`,
      );
    if (errors)
      top.push(
        `<div class="alert"><b>Build bloqueado: ${fmtInt(errors)} erro(s) do verificador</b>O <code>vnbobo build</code> recusa publicar até corrigir (ver "Verificador" abaixo).</div>`,
      );
    parts.push(
      `<h2>Verificador (fluxo e checagens)</h2>`,
      `<p class="muted">Catálogo próprio <code>VERIFY_CODES</code> (@vnbobo/verify), separado dos avisos da importação. Gerado em ${esc(v.summary.generatedAt)}.</p>`,
    );
    if (v.chapters?.length)
      parts.push(
        htmlTable(
          ['Capítulo', 'Slides', 'Ocultos', 'Alcançáveis', 'Inalcançáveis', 'Becos sem saída', 'Fim alcançável'],
          v.chapters.map((c) => [
            `<code>${esc(c.id)}</code>`,
            fmtInt(c.slides),
            fmtInt(c.hidden),
            fmtInt(c.reachable),
            fmtInt(c.unreachable),
            fmtInt(c.deadEnds),
            c.endReachable ? '<span class="ok">sim</span>' : '<span class="sev-warn">não</span>',
          ]),
          [1, 2, 3, 4, 5],
        ),
      );
    if (!groups.length) parts.push(`<p class="ok">Nenhum achado.</p>`);
    for (const g of groups) {
      const rows = [...g.items]
        .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity])
        .slice(0, CLI_CONFIG.htmlIssueSamples)
        .map((i) => [
          `<span class="sev-${i.severity}">${SEV_LABEL[i.severity]}</span>`,
          `<code>${esc(i.slideId ?? '')}</code>`,
          `<code>${esc(i.objectId ?? '')}</code>`,
          esc(`${i.message}${alsoInText(i.alsoIn, 8)}`),
        ]);
      parts.push(
        `<details${g.severity === 'error' || TOP_CODES.includes(g.code as VerifyCode) ? ' open' : ''}><summary><span class="sev-${g.severity}">${SEV_LABEL[g.severity]}</span> <code>${esc(g.code)}</code> — ${esc(g.description)} <b>${fmtInt(g.count)}</b>${esc(mixedSeverity(g))}</summary>`,
        htmlTable(['Severidade', 'Slide', 'Objeto', 'Mensagem'], rows),
        g.items.length > CLI_CONFIG.htmlIssueSamples
          ? `<p class="muted">… e mais ${fmtInt(g.items.length - CLI_CONFIG.htmlIssueSamples)} (todos em Jogo › Verificar Jogo, no editor).</p>`
          : '',
        `</details>`,
      );
    }
  }
  if (ctx.vn) parts.push(vnHtml(ctx.vn));
  if (ctx.logic) parts.push(logicHtml(ctx.logic));
  const b = ctx.build;
  if (b) {
    const m = b.manifest;
    const uniq = (files: { file: string; bytes: number }[]): { n: number; bytes: number } => {
      const seen = new Map<string, number>();
      for (const f of files) seen.set(f.file, f.bytes);
      return { n: seen.size, bytes: [...seen.values()].reduce((a, x) => a + x, 0) };
    };
    const imgs = uniq(Object.values(m.images));
    const media = uniq(Object.values(m.media));
    const chunks = Object.values(m.sections).reduce((n, l) => n + l.length, 0);
    parts.push(
      `<h2>Build publicado</h2>`,
      `<p class="muted">${esc(b.dir)} · ${esc(m.builtAt)} · engine ${esc(m.engineVersion)}</p>`,
      htmlTable(
        [
          'Site inteiro',
          'Arquivos',
          'Dados do jogo (game/)',
          'Imagens',
          'Mídia e fontes próprias',
          'Seções em pedaços',
        ],
        [
          [
            fmtMB(b.siteBytes),
            fmtInt(b.siteFiles),
            fmtMB(m.totalBytes),
            `${fmtInt(imgs.n)} arquivos, ${fmtMB(imgs.bytes)} (${fmtInt(Object.keys(m.images).length)} variantes)`,
            `${fmtInt(media.n)} arquivos, ${fmtMB(media.bytes)}`,
            `${fmtInt(chunks)} pedaços de até ${fmtInt(m.chunkSlides)} slides`,
          ],
        ],
        [0, 1, 2],
      ),
    );
  }
  if (ctx.fidelityHref)
    parts.push(
      `<p>Relatório completo de fidelidade: <a href="${esc(ctx.fidelityHref)}">${esc(ctx.fidelityHref)}</a></p>`,
    );
  let html = base;
  const style = `<style>${CLI_CSS}</style>`;
  // W18 (MAL-01): as partes levam nomes e mensagens do projeto — troca LITERAL (sem `$'`/`$&`… interpretados)
  html = html.includes('</head>') ? replaceLiteral(html, '</head>', `${style}</head>`) : style + html;
  if (top.length) html = html.includes('<main>') ? replaceLiteral(html, '<main>', `<main>${top.join('\n')}`) : html;
  if (parts.length)
    html = html.includes('</main>')
      ? replaceLiteral(html, '</main>', `${parts.join('\n')}</main>`)
      : replaceLiteral(html, '</body>', `<main>${parts.join('\n')}</main></body>`);
  return html;
}

/** Grava `import/report.json` (canônico) e `import/report.html`. */
export async function writeReportFiles(dir: string, report: ImportReport, ctx: ReportContext = {}): Promise<void> {
  const v = validateImportReport(report);
  if (!v.ok)
    throw new CliError(
      'Relatório de importação inválido (não gravado)',
      v.errors.slice(0, 20).map((i) => `${i.path}: ${i.message}`),
    );
  await mkdir(join(dir, 'import'), { recursive: true });
  await writeFile(join(dir, 'import', 'report.json'), serializeDocument(report));
  await writeFile(join(dir, 'import', 'report.html'), renderCliReportHtml(report, ctx));
}

/**
 * Último build do projeto (se houver e for válido). O peso é medido como no build (sem `.git`: a
 * pasta pode ser o clone do GitHub Pages) e o caminho é o de MOSTRAR (relativo a `root`).
 */
export function readBuildInfo(dist: string, root: string): ReportContext['build'] | undefined {
  const file = join(dist, 'game', 'build.json');
  if (!existsSync(file)) return undefined;
  try {
    const v = validateBuildManifest(JSON.parse(readFileSync(file, 'utf8')));
    if (!v.ok) return undefined;
    const size = dirSize(dist);
    return { manifest: v.value, siteBytes: size.bytes, siteFiles: size.files, dir: displayPath(dist, root) };
  } catch {
    return undefined;
  }
}

export interface ReportRunOptions {
  paths?: VnboboPaths;
  now?: () => Date;
}

export interface ReportRunResult {
  report: ImportReport;
  html: string;
  verify?: VerifyReport;
  /** Camada de VN (F5) — ausente se o projeto não pôde ser lido ou resolvido. */
  vn?: VnStats;
  /** Lógica da F6 e scripts — ausente se o projeto não pôde ser lido. */
  logic?: LogicStats;
  /** Projeto lido (para marcar capítulos `launcher` na saída). */
  project?: Project;
  fidelity: boolean;
  build: boolean;
  /** O que impede a publicação (parcial, rascunhos, patches). */
  publish?: PublishCheck;
}

/** Corpo do `vnbobo report` (testável). */
export async function regenerateReport(id: string, io: CliIO, opts: ReportRunOptions = {}): Promise<ReportRunResult> {
  const paths = opts.paths ?? vnboboPaths();
  const dir = projectDir(id, paths);
  const report = readImportReport(dir);
  const ctx: ReportContext = {};
  let project: Project | undefined;
  let publish: PublishCheck | undefined;
  try {
    const loaded = loadProjectDir(dir);
    const v = verifyLoaded(loaded, opts.now ? { now: opts.now } : {});
    ctx.verify = v.report;
    project = loaded.project;
    ctx.integrityErrors = loaded.integrityErrors;
    ctx.integrityWarnings = loaded.integrityWarnings;
    report.flow = v.report.summary;
    publish = checkPublishable(dir, id, loaded.project, paths);
    if (publish.blockers.length) ctx.publishBlockers = publish.blockers;
    io.out(`Verificador: ${fmtMs(v.ms)} (${v.blocking ? 'com ERROS — o build recusa' : 'sem erros'})`);
    // F6 (L04-A): o que o projeto usa da lógica sem código e dos scripts
    ctx.logic = logicStats(loaded.project, loaded.sections);
    // F5: contagens da camada de VN (a herança que não fecha já é erro de integridade, listado acima)
    try {
      ctx.vn = resolveProject(loaded.project, loaded.sections).stats;
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      io.err(`Aviso: ${e.message} — camada de VN não contada`);
    }
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    io.err(`Aviso: o projeto não pôde ser verificado (${e.message}); relatório sem o fluxo atualizado.`);
    for (const i of e.issues.slice(0, 10)) io.err(`  ${i}`);
  }
  let fidelity = false;
  const fidDir = join(paths.fidelity, id);
  const fidFile = join(fidDir, 'fidelity.json');
  if (existsSync(fidFile)) {
    try {
      const summary = JSON.parse(readFileSync(fidFile, 'utf8')) as FidelitySummary;
      const ok = validateImportReport({ ...report, fidelity: summary }).ok;
      if (ok) {
        report.fidelity = summary;
        fidelity = true;
      } else io.err(`Aviso: ${displayPath(fidFile, paths.root)} inválido; ignorado.`);
    } catch (e) {
      io.err(`Aviso: ${displayPath(fidFile, paths.root)} ilegível (${(e as Error).message}); ignorado.`);
    }
    if (existsSync(join(fidDir, 'index.html')))
      ctx.fidelityHref = relative(join(dir, 'import'), join(fidDir, 'index.html')).split('\\').join('/');
  }
  const build = readBuildInfo(distDir(id, paths), paths.root);
  if (build) {
    ctx.build = build;
    report.weight.builtBytes = build.siteBytes;
  }
  await writeReportFiles(dir, report, ctx);
  return {
    report,
    html: renderCliReportHtml(report, ctx),
    ...(ctx.verify ? { verify: ctx.verify } : {}),
    ...(ctx.vn ? { vn: ctx.vn } : {}),
    ...(ctx.logic ? { logic: ctx.logic } : {}),
    ...(project ? { project } : {}),
    fidelity,
    build: !!build,
    ...(publish ? { publish } : {}),
  };
}

export const run: CommandRun = async (positionals, values, io) => {
  // F8.01: `<projeto>` ou `--dir`/VNBOBO_PROJECT_DIR; o relatório fica DENTRO do projeto (`import/report.*`)
  const loc = locateForCommand(positionals, values, io, 'vnbobo report <projeto> | --dir <pasta-do-projeto>', {
    unsupported: ['out'],
    command: 'report',
  });
  if (typeof loc === 'number') return loc;
  const { id, paths } = loc;
  try {
    const r = await regenerateReport(id, io, { paths });
    const dir = projectDir(id, paths);
    io.out(`Relatório de ${id}: importação de ${r.report.generatedAt}`);
    for (const l of publishBlockerLines(r.publish?.blockers ?? [])) io.out(l);
    for (const l of importReportLines(r.report)) io.out(l);
    if (r.verify)
      for (const l of verifyTextLines(r.verify, { compact: true, ...(r.project ? { project: r.project } : {}) }))
        io.out(l);
    if (r.vn) io.out(vnStatsLine(r.vn));
    if (r.logic) io.out(logicStatsLine(r.logic));
    io.out(
      `Fidelidade: ${r.report.fidelity ? `diferença média ${fmtPct(r.report.fidelity.meanDiff, 1)} (${fmtInt(r.report.fidelity.slides.length)} slides, modo ${r.report.fidelity.mode})` : 'sem fidelity.json (rode "vnbobo fidelity")'}`,
    );
    io.out(
      `Build: ${r.report.weight.builtBytes !== undefined ? fmtMB(r.report.weight.builtBytes) : 'nenhum (rode "vnbobo build")'}`,
    );
    io.out(`Gravado: ${displayPath(join(dir, 'import', 'report.html'), paths.root)} (+ report.json)`);
    return 0;
  } catch (e) {
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  }
};
