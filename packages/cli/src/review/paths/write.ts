/**
 * Saída do `vnbobo caminhos` (F8.13b): `transcricao.md` (como o jogador lê, caminho por caminho), `caminhos.json`
 * (tudo, para ferramentas — o painel "escolhas e ecos" da F9 lê daqui) e `roteiros.json` (as sequências de escolhas de
 * cada caminho, que o comando reproduz). Nenhum caminho do PC entra nos arquivos. Dono: F8.13b.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { recordedPaths, type PathReport, type PathsReport, type TranscriptEntry } from './explore.ts';

export const PATHS_FILES = {
  transcript: 'transcricao.md',
  report: 'caminhos.json',
  recorded: 'roteiros.json',
} as const;

const fmtMin = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
};

const pct = (v: number): string => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} %`;

const q = (s: string): string => (s ? `"${s}"` : '(sem texto)');

/** Uma linha da transcrição. */
function entryLine(e: TranscriptEntry, prev?: TranscriptEntry): string[] {
  const marks: string[] = [];
  // fase 2: a entrada que começa outra passagem pela mesma seção (as voltas e `aqui`/`vezes`/`escolhido` recomeçam)
  if (e.pass > 1 && prev?.section !== e.section) marks.push(`passagem ${e.pass} pela seção`);
  if (e.passVisit > 1) marks.push(`repetida, volta ${e.passVisit}`);
  if (e.echo)
    marks.push(
      `ECO de ${e.echo.origin ? q(e.echo.origin.label) : 'NENHUMA escolha neste caminho'} — se ${e.echo.cond}`,
    );
  else if (e.cond) marks.push(`se ${e.cond}`);
  const tail = marks.length ? `  _[${marks.join(' · ')}]_` : '';
  const who =
    e.kind === 'fala'
      ? `**${e.speaker ?? '?'}:** `
      : e.kind === 'narracao'
        ? ''
        : e.kind === 'passo'
          ? '_(passo sem caixa)_ '
          : '';
  const out: string[] = [];
  if (e.kind === 'menu') {
    out.push(`${e.n}. **MENU** ${e.text ? q(e.text) : ''}${tail}`);
    if (e.shown) out.push(`   - mostradas: ${e.shown.map((s) => q(s.label)).join(' · ') || '(nenhuma)'}`);
    for (const c of e.chosen ?? []) out.push(`   - → escolhida: ${q(c.label)}`);
  } else out.push(`${e.n}. ${who}${e.text}${tail}`);
  return out;
}

function pathSection(p: PathReport): string[] {
  const status =
    p.status === 'fim'
      ? `chegou ao fim (${p.end === 'endShow' ? 'fim do jogo' : p.end === 'capitulo' ? 'próximo capítulo' : 'tela de título'})`
      : `PAROU (${p.status}): ${p.reason ?? ''}`;
  const out = [
    `## ${p.id}`,
    '',
    `${status}. ${p.summary.boxes} caixa(s), ${p.summary.choices} escolha(s), ${p.summary.words} palavra(s), leitura estimada ${fmtMin(p.summary.readingMs)}. ` +
      `Reprodução: ${p.replay.ok ? 'igual, chegou ao fim' : `FALHOU — ${p.replay.reason ?? ''}`}.`,
    '',
    `Escolhas: ${p.choices.map((c) => q(c.label)).join(' → ') || '(nenhuma)'}`,
    '',
  ];
  if (p.errors.length) out.push('Erros do runtime:', ...p.errors.map((e) => `- ${e}`), '');
  p.entries.forEach((e, i) => out.push(...entryLine(e, p.entries[i - 1])));
  out.push('');
  return out;
}

/** O texto da transcrição (Markdown). */
export function transcriptMarkdown(r: PathsReport, projectName: string): string {
  const out: string[] = [
    `# Caminhos — ${projectName}, capítulo ${r.chapter}`,
    '',
    `Gerado por \`vnbobo caminhos\` (runtime de verdade sob o happy-dom). ${r.paths.length} caminho(s); ` +
      `cobertura das opções ${r.coverage.covered}/${r.coverage.total} (${pct(r.coverage.percent)}).`,
    '',
  ];
  if (r.shortest && r.longest)
    out.push(
      `- **Mais curto:** ${r.shortest.path} — ${r.shortest.boxes} caixa(s), ${r.shortest.choices} escolha(s), ${fmtMin(r.shortest.readingMs)}`,
      `- **Mais longo:** ${r.longest.path} — ${r.longest.boxes} caixa(s), ${r.longest.choices} escolha(s), ${fmtMin(r.longest.readingMs)}`,
      '',
    );
  const missing = r.coverage.options.filter((o) => !o.covered);
  if (missing.length) {
    out.push('## Opções NÃO cobertas', '');
    for (const o of missing)
      out.push(`- ${q(o.label)} (menu ${o.menu})${o.neverShown ? ' — nunca apareceu visível' : ''}`);
    out.push('');
  }
  const same = r.menus.filter((m) => m.sameTarget.length);
  if (same.length) {
    out.push('## Menus com opções no MESMO alvo', '');
    for (const m of same)
      for (const g of m.sameTarget)
        out.push(`- ${q(m.question)}: ${g.labels.map(q).join(' = ')} → ${g.targets.join(', ')}`);
    out.push('');
  }
  if (r.echoes.length) {
    out.push('## Ecos (caixas condicionadas a escolhas)', '');
    for (const e of r.echoes)
      out.push(
        `- ${q(e.text)} — se ${e.cond}: ${e.occurrences
          .map((o) => `${o.path} ← ${o.origin ? q(o.origin.label) : 'NENHUMA escolha'}`)
          .join('; ')}`,
      );
    out.push('');
  }
  for (const p of r.paths) out.push(...pathSection(p));
  return `${out.join('\n').trimEnd()}\n`;
}

/** Grava os três arquivos em `dir` (criada se preciso). Devolve os nomes gravados. */
export function writePathsReport(dir: string, r: PathsReport, projectName: string): string[] {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, PATHS_FILES.transcript), transcriptMarkdown(r, projectName));
  writeFileSync(join(dir, PATHS_FILES.report), `${JSON.stringify(r, null, 2)}\n`);
  writeFileSync(join(dir, PATHS_FILES.recorded), `${JSON.stringify(recordedPaths(r), null, 2)}\n`);
  return [PATHS_FILES.transcript, PATHS_FILES.report, PATHS_FILES.recorded];
}
