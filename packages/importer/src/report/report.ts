/**
 * Relatório de importação: `import/report.json` (`ImportReport`, validado pelo formato) e
 * `import/report.html` (pt-BR, autocontido, sem dados privados: nenhum caminho local).
 * Seções: resumo por capítulo, avisos por código e por slide, macros (resolvidas ×
 * pendentes × links mortos do original), fontes substituídas, peso antes/depois, e — quando
 * existirem — fidelidade (`tools/fidelity`) e fluxo (`@vnbobo/verify`).
 *
 * Dono: agente IMPORTER-LOGIC.
 */
import {
  WARNING_CODES,
  validateImportReport,
  type AssetKind,
  type ImportReport,
  type ImportWarning,
  type MacroUsage,
  type WarningCode,
  type WeightReport,
} from '@vnbobo/format';
import type { ImportContext } from '../context.ts';
import pkg from '../../package.json' with { type: 'json' };

/** Versão do importador gravada no relatório (a do `package.json`). */
export const REPORT_IMPORTER_VERSION: string = pkg.version;

export type ReportExtra = Pick<ImportReport, 'sources' | 'chapters' | 'durationMs'> &
  Partial<Pick<ImportReport, 'vba' | 'patches' | 'fidelity' | 'flow' | 'weight' | 'generatedAt'>>;

/** Peso a partir do registro de assets (mídia após dedupe) e das fontes. */
export function weightOf(ctx: ImportContext, sourceBytes: number): WeightReport {
  const byKind: Partial<Record<AssetKind, { count: number; bytes: number }>> = {};
  let mediaBytes = 0;
  let dedupedBytes = 0;
  for (const e of Object.values(ctx.assets.entries())) {
    mediaBytes += e.bytes;
    dedupedBytes += e.bytes * Math.max(0, e.origin.length - 1);
    const k = (byKind[e.kind] ??= { count: 0, bytes: 0 });
    k.count++;
    k.bytes += e.bytes;
  }
  return { sourceBytes, mediaBytes, dedupedBytes, byKind };
}

export function buildReport(ctx: ImportContext, extra: ReportExtra): ImportReport {
  const generatedAt = extra.generatedAt ?? (ctx.options.now?.() ?? new Date()).toISOString();
  const report: ImportReport = {
    format: 'novelo-import-report/1',
    projectId: ctx.options.projectId,
    generatedAt,
    importerVersion: REPORT_IMPORTER_VERSION,
    profile: ctx.options.profile.id,
    durationMs: Math.max(0, Math.round(extra.durationMs)),
    sources: extra.sources,
    chapters: extra.chapters,
    warnings: [...ctx.warnings.list],
    macros: ctx.macros.list(),
    unresolved: [...ctx.unresolved],
    fonts: ctx.fonts.usage(),
    weight:
      extra.weight ??
      weightOf(
        ctx,
        extra.sources.reduce((n, s) => n + s.bytes, 0),
      ),
    ...(extra.vba ? { vba: extra.vba } : {}),
    ...(extra.patches ? { patches: extra.patches } : {}),
    ...(extra.fidelity ? { fidelity: extra.fidelity } : {}),
    ...(extra.flow ? { flow: extra.flow } : {}),
  };
  const r = validateImportReport(report);
  if (!r.ok) throw new Error(`relatório inválido: ${r.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return report;
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

const esc = (s: unknown): string =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const fmtInt = (n: number): string => n.toLocaleString('pt-BR');
const fmtMB = (b: number): string => `${(b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
const pct = (a: number, b: number): string =>
  b ? `${((100 * a) / b).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} %` : '—';

/** Resumo das macros por capítulo: total, resolvidas, pendentes, inexistentes no VBA. */
export function macroSummary(macros: readonly MacroUsage[]): {
  chapter: string;
  total: number;
  resolved: number;
  pending: number;
  missing: number;
  byCategory: Record<string, number>;
}[] {
  const map = new Map<
    string,
    {
      chapter: string;
      total: number;
      resolved: number;
      pending: number;
      missing: number;
      byCategory: Record<string, number>;
    }
  >();
  for (const m of macros) {
    const s = map.get(m.chapter) ?? {
      chapter: m.chapter,
      total: 0,
      resolved: 0,
      pending: 0,
      missing: 0,
      byCategory: {},
    };
    s.total += m.count;
    if (!m.existsInVba) s.missing += m.count;
    else {
      s.resolved += m.resolved;
      s.pending += m.count - m.resolved;
    }
    s.byCategory[m.category] = (s.byCategory[m.category] ?? 0) + m.count;
    map.set(m.chapter, s);
  }
  return [...map.values()];
}

/**
 * Coluna "Regras" do detalhe por macro: com `byRule` (usos por regra, quando o coletor
 * preenche), `regra ×N` — separa, na MESMA macro, os usos quebrados (ex. `nomeInvalido`) dos
 * bons; sem ele, só a lista de regras.
 */
function rulesCell(m: MacroUsage): string {
  const by = m.byRule;
  if (!by || !Object.keys(by).length) return m.rules.join(', ');
  const order = [...m.rules, ...Object.keys(by).filter((r) => !m.rules.includes(r))];
  return order.map((r) => (by[r] !== undefined ? `${r} ×${by[r]}` : r)).join(', ');
}

const SEV_LABEL = { error: 'erro', warn: 'aviso', info: 'info' } as const;

function warningsByCode(ws: readonly ImportWarning[]): [WarningCode, ImportWarning[]][] {
  const map = new Map<WarningCode, ImportWarning[]>();
  for (const w of ws) (map.get(w.code) ?? map.set(w.code, []).get(w.code))?.push(w);
  const rank = { error: 0, warn: 1, info: 2 } as const;
  return [...map.entries()].sort(
    (a, b) => rank[WARNING_CODES[a[0]].severity] - rank[WARNING_CODES[b[0]].severity] || b[1].length - a[1].length,
  );
}

const CSS = `
:root{--bg:#fafaf8;--fg:#1d1d1b;--muted:#6b6b66;--line:#deded8;--card:#fff;--err:#b3261e;--warn:#9a6700;--info:#1f5fa8;--ok:#2e7d32}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#ececea;--muted:#a3a39c;--line:#33332f;--card:#1f1f1d;--err:#ff8a80;--warn:#ffcc66;--info:#8ab4f8;--ok:#81c995}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 64px}h1{font-size:1.6rem;margin:0 0 4px}h2{font-size:1.15rem;margin:32px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
.muted{color:var(--muted)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:12px 0}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px}.kpi b{display:block;font-size:1.3rem}
.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;background:var(--card);font-size:.9rem}th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
th{font-weight:600}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}.sev-error{color:var(--err);font-weight:600}.sev-warn{color:var(--warn);font-weight:600}.sev-info{color:var(--info)}
details{background:var(--card);border:1px solid var(--line);border-radius:8px;margin:6px 0;padding:6px 10px}summary{cursor:pointer}code{font-size:.85em}
.ok{color:var(--ok);font-weight:600}
`;

function table(head: string[], rows: string[][], numeric: number[] = []): string {
  const th = head.map((h, i) => `<th${numeric.includes(i) ? ' class="n"' : ''}>${esc(h)}</th>`).join('');
  const tr = rows
    .map((r) => `<tr>${r.map((c, i) => `<td${numeric.includes(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="wrap"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

const WARNING_SAMPLE = 60;

export function renderReportHtml(report: ImportReport): string {
  const parts: string[] = [];
  const totalSlides = report.chapters.reduce((n, c) => n + c.slides, 0);
  const bySev = { error: 0, warn: 0, info: 0 };
  for (const w of report.warnings) bySev[w.severity]++;
  const ms = macroSummary(report.macros);
  const totMacro = ms.reduce((n, s) => n + s.total, 0);
  const totResolved = ms.reduce((n, s) => n + s.resolved, 0);

  parts.push(
    `<h1>Relatório de importação — ${esc(report.projectId)}</h1>`,
    `<p class="muted">Perfil <code>${esc(report.profile)}</code> · importador ${esc(report.importerVersion)} · ${esc(report.generatedAt)} · ${fmtInt(report.durationMs)} ms</p>`,
    `<div class="grid">`,
    `<div class="kpi"><span class="muted">Slides</span><b>${fmtInt(totalSlides)}</b></div>`,
    `<div class="kpi"><span class="muted">Macros resolvidas</span><b>${pct(totResolved, totMacro)}</b><span class="muted">${fmtInt(totResolved)} de ${fmtInt(totMacro)}</span></div>`,
    `<div class="kpi"><span class="muted">Erros</span><b class="sev-error">${fmtInt(bySev.error)}</b></div>`,
    `<div class="kpi"><span class="muted">Avisos</span><b class="sev-warn">${fmtInt(bySev.warn)}</b></div>`,
    `<div class="kpi"><span class="muted">Mídia (após dedupe)</span><b>${fmtMB(report.weight.mediaBytes)}</b></div>`,
    `</div>`,
  );

  parts.push(
    `<h2>Capítulos</h2>`,
    table(
      ['Capítulo', 'Arquivo', 'Slides', 'Ocultos', 'Objetos', 'Efeitos', 'Avisos', 'Slides sem aviso'],
      report.chapters.map((c) => [
        `<code>${esc(c.id)}</code>`,
        esc(c.file),
        fmtInt(c.slides),
        fmtInt(c.hidden),
        fmtInt(c.objects),
        fmtInt(c.effects),
        fmtInt(c.warnings),
        `${fmtInt(c.slidesWithoutWarnings)} (${pct(c.slidesWithoutWarnings, c.slides)})`,
      ]),
      [2, 3, 4, 5, 6, 7],
    ),
  );

  parts.push(
    `<h2>Macros</h2><p class="muted">Cliques e hovers com macro do VBA: resolvidas em ações do VNbobo, pendentes (o VNbobo ainda não sabe fazer o que a macro fazia) e inexistentes no VBA (links mortos do original).</p>`,
    table(
      ['Capítulo', 'Total', 'Resolvidas', 'Pendentes', 'Inexistentes no VBA', 'Por categoria'],
      ms.map((s) => [
        `<code>${esc(s.chapter)}</code>`,
        fmtInt(s.total),
        `${fmtInt(s.resolved)} (${pct(s.resolved, s.total)})`,
        fmtInt(s.pending),
        fmtInt(s.missing),
        Object.entries(s.byCategory)
          .map(([k, v]) => `${esc(k)} ${fmtInt(v)}`)
          .join(' · '),
      ]),
      [1, 2, 3, 4],
    ),
    `<details><summary>Detalhe por macro (${report.macros.length})</summary>`,
    table(
      ['Capítulo', 'Macro', 'Gatilho', 'Categoria', 'Usos', 'Resolvidas', 'Regras', 'No VBA'],
      [...report.macros]
        .sort((a, b) => a.chapter.localeCompare(b.chapter) || b.count - a.count)
        .map((m) => [
          esc(m.chapter),
          `<code>${esc(m.macro)}</code>`,
          esc(m.trigger),
          esc(m.category),
          fmtInt(m.count),
          fmtInt(m.resolved),
          esc(rulesCell(m)),
          m.existsInVba ? 'sim' : '<span class="sev-warn">não</span>',
        ]),
      [4, 5],
    ),
    `</details>`,
  );

  parts.push(`<h2>Avisos por código</h2>`);
  for (const [code, list] of warningsByCode(report.warnings)) {
    const def = WARNING_CODES[code];
    const rows = list
      .slice(0, WARNING_SAMPLE)
      .map((w) => [
        esc(w.chapter ?? ''),
        `<code>${esc(w.slideId ?? '')}</code>`,
        esc(w.shapeName ?? ''),
        esc(w.message),
      ]);
    parts.push(
      `<details><summary><span class="sev-${def.severity}">${SEV_LABEL[def.severity]}</span> <code>${esc(code)}</code> — ${esc(def.description)} <b>${fmtInt(list.length)}</b></summary>`,
      table(['Capítulo', 'Slide', 'Shape', 'Mensagem'], rows),
      list.length > WARNING_SAMPLE
        ? `<p class="muted">… e mais ${fmtInt(list.length - WARNING_SAMPLE)} (todos no painel "Relatório da importação" do editor).</p>`
        : '',
      `</details>`,
    );
  }

  if (report.unresolved.length)
    parts.push(
      `<h2>Referências não resolvidas</h2>`,
      `<details><summary>${fmtInt(report.unresolved.length)} referência(s)</summary>`,
      table(
        ['Tipo', 'Capítulo', 'Slide', 'Shape', 'Macro', 'Detalhe'],
        report.unresolved
          .slice(0, 500)
          .map((u) => [
            esc(u.kind),
            esc(u.chapter),
            `<code>${esc(u.slideId ?? '')}</code>`,
            esc(u.shapeName ?? ''),
            esc(u.macro ?? ''),
            esc(u.detail),
          ]),
      ),
      `</details>`,
    );

  if (report.patches?.length)
    parts.push(
      `<h2>Patches</h2>`,
      table(
        ['Patch', 'Situação', 'Detalhe'],
        report.patches.map((p) => [
          `<code>${esc(p.id)}</code>`,
          p.status === 'applied'
            ? '<span class="ok">aplicado</span>'
            : `<span class="sev-warn">${esc(p.status)}</span>`,
          esc(p.detail ?? ''),
        ]),
      ),
    );

  if (report.fonts.length)
    parts.push(
      `<h2>Fontes</h2>`,
      table(
        ['Família autorada', 'Substituta', 'Métrica igual', 'Caracteres', 'Trechos', 'Slides'],
        [...report.fonts]
          .sort((a, b) => b.chars - a.chars)
          .map((f) => [
            esc(f.family),
            esc(f.substitute ?? (f.decorative ? 'imagem (decorativa)' : '—')),
            f.metricCompatible ? 'sim' : 'não',
            fmtInt(f.chars),
            fmtInt(f.runs),
            fmtInt(f.slides),
          ]),
        [3, 4, 5],
      ),
    );

  const w = report.weight;
  parts.push(
    `<h2>Peso</h2>`,
    table(
      ['Origem (.pptm)', 'Mídia após dedupe', 'Economizado pelo dedupe', 'Build publicado'],
      [
        [
          fmtMB(w.sourceBytes),
          fmtMB(w.mediaBytes),
          fmtMB(w.dedupedBytes),
          w.builtBytes !== undefined ? fmtMB(w.builtBytes) : '—',
        ],
      ],
      [0, 1, 2, 3],
    ),
    table(
      ['Tipo', 'Arquivos', 'Bytes'],
      Object.entries(w.byKind).map(([k, v]) => [esc(k), fmtInt(v?.count ?? 0), fmtMB(v?.bytes ?? 0)]),
      [1, 2],
    ),
  );

  if (report.vba?.length)
    parts.push(
      `<h2>VBA (referência)</h2><p class="muted">Código original guardado em <code>import/vba/</code>; não é traduzido automaticamente.</p>`,
      table(
        ['Capítulo', 'Módulo', 'Linhas', 'Arquivo'],
        report.vba.map((v) => [
          esc(v.chapter),
          `<code>${esc(v.module)}</code>`,
          fmtInt(v.lines),
          `<code>${esc(v.file)}</code>`,
        ]),
        [2],
      ),
    );

  if (report.flow)
    parts.push(
      `<h2>Fluxo</h2>`,
      `<p>${fmtInt(report.flow.reachable)} slides alcançáveis · ${fmtInt(report.flow.unreachable.length)} inalcançáveis · ${fmtInt(report.flow.deadEnds.length)} becos sem saída · ${fmtInt(report.flow.deadLinks.length)} links mortos</p>`,
    );
  if (report.fidelity)
    parts.push(
      `<h2>Fidelidade visual</h2>`,
      `<p>Modo ${esc(report.fidelity.mode)} · diferença média ${(report.fidelity.meanDiff * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} %</p>`,
      table(
        ['Slide', 'Diferença'],
        [...report.fidelity.slides]
          .sort((a, b) => b.diff - a.diff)
          .slice(0, 20)
          .map((s) => [`<code>${esc(s.slideId)}</code>`, `${(s.diff * 100).toFixed(2)} %`]),
        [1],
      ),
    );

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Importação — ${esc(report.projectId)}</title><style>${CSS}</style></head>
<body><main>${parts.join('\n')}</main></body></html>
`;
}
