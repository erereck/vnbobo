/**
 * Relatórios da varredura em `local/.cache/privacy/` (PRIVADO): JSON completo + resumo em Markdown, POR CLASSE e por
 * ocorrência — contagens, caminhos, linhas, IDs (HMAC) e o dono; NUNCA o texto achado.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIND_CLASS, KIND_LABEL, type FindingKind } from './config.ts';
import type { DictionaryStats } from './dictionary.ts';
import type { ExtraSourcesInfo } from './extra-sources.ts';
import type { LocalSources } from './local-dictionary.ts';
import { ownerOf } from './owners.ts';
import type { ScanResult } from './scan.ts';

export interface ReportMeta {
  /** Quando (ISO). */
  at: string;
  /** O que foi varrido (sem caminho de usuário: relativo à raiz do repositório quando possível). */
  what: string;
  dictionary?: { stats: DictionaryStats; sources: LocalSources };
  allowlist?: string;
  blockClassB: boolean;
}

const fmt = (n: number): string => n.toLocaleString('pt-BR');

/**
 * F8.12 — as fontes extras como vão para um ARQUIVO: o rótulo que o autor deu à fonte vira "fonte nº N" (o autor
 * pode ter dado à fonte o nome do projeto, de um personagem…). O rótulo só aparece no terminal (`cli.ts
 * fontes-extras`).
 */
export function reportableExtra(extra: ExtraSourcesInfo | undefined): ExtraSourcesInfo | undefined {
  return extra && { ...extra, fontes: extra.fontes.map((f, i) => ({ ...f, nome: `fonte nº ${i + 1}` })) };
}

/** O `meta` como vai para o arquivo (as fontes extras sem os rótulos — `reportableExtra`). */
function reportableMeta(meta: ReportMeta): ReportMeta {
  const d = meta.dictionary;
  if (!d?.sources.extra) return meta;
  const extra = reportableExtra(d.sources.extra);
  return { ...meta, dictionary: { ...d, sources: { ...d.sources, ...(extra ? { extra } : {}) } } };
}

/**
 * F8.12 — as fontes extras em linhas: o rótulo (no terminal; num arquivo, já trocado por `reportableExtra`), o tipo e
 * CONTAGENS (arquivos, candidatos, entradas por tipo). Nunca o caminho (é do PC, fora do repositório) nem um termo.
 */
export function extraLines(extra: ExtraSourcesInfo | undefined): string[] {
  if (!extra) return ['Fontes extras (F8.12): não consultadas (`--sem-fontes-extras`).', ''];
  if (!extra.lista) return ['Fontes extras (F8.12): sem lista (`local/privacy/fontes-extras.json`).', ''];
  return [
    `Fontes extras (F8.12, lista privada): ${fmt(extra.fontes.length)} fonte(s), ${fmt(extra.ms)} ms`,
    '',
    ...extra.fontes.map(
      (f) =>
        `- ${f.nome} (${f.tipo}): ${
          f.ausente
            ? 'AUSENTE (opcional)'
            : `${fmt(f.arquivos)} arquivo(s), ${fmt(f.termos)} candidato(s); entradas ${
                Object.entries(f.entradas ?? {})
                  .map(([k, v]) => `${k} ${fmt(v ?? 0)}`)
                  .join(' · ') || '0'
              }${f.genericos ? `; ${fmt(f.genericos)} nome(s) que são palavra comum pelo uso (fora)` : ''}${
                f.grandes ? `; ${fmt(f.grandes)} grande(s) demais (não lidos)` : ''
              }`
        }`,
    ),
    '',
  ];
}

/** Linhas de totais por classe/tipo (tabela Markdown). */
export function totalsTable(r: ScanResult): string[] {
  const rows = [
    '| Classe | Tipo | Ocorrências | Arquivos | Entradas | Bloqueiam | Permitidas | Aguardando aceite |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
  ];
  const kinds = (Object.keys(r.totals) as FindingKind[]).sort(
    (a, b) => KIND_CLASS[a].localeCompare(KIND_CLASS[b]) || a.localeCompare(b),
  );
  for (const k of kinds) {
    const t = r.totals[k];
    if (!t) continue;
    rows.push(
      `| ${KIND_CLASS[k]} | ${KIND_LABEL[k]} | ${fmt(t.occurrences)} | ${fmt(t.files)} | ${fmt(t.entries)} | ${fmt(t.blocking)} | ${fmt(t.allowed)} | ${fmt(t.pending)} |`,
    );
  }
  if (kinds.length === 0) rows.push('| — | nenhum achado | 0 | 0 | 0 | 0 | 0 | 0 |');
  return rows;
}

/** Arquivos com achado, por classe, com o dono. `onlyBlocking` = só os que bloqueiam. */
export function filesTable(
  r: ScanResult,
  opts: { cls?: 'A' | 'B'; onlyBlocking?: boolean; limit?: number } = {},
): string[] {
  const rows = ['| Arquivo | Achados (tipo × ocorrências; linha) | Dono |', '|---|---|---|'];
  let n = 0;
  for (const f of r.results) {
    const fs = f.findings.filter((x) => (!opts.cls || x.cls === opts.cls) && (!opts.onlyBlocking || x.blocking));
    if (fs.length === 0) continue;
    if (opts.limit !== undefined && n >= opts.limit) {
      n++;
      continue;
    }
    n++;
    const byKind = new Map<FindingKind, { count: number; line: number; allowed: number }>();
    for (const x of fs) {
      const e = byKind.get(x.kind) ?? { count: 0, line: x.firstLine, allowed: 0 };
      e.count += x.count;
      e.line = Math.min(e.line, x.firstLine);
      if (x.allowedBy && !x.blocking) e.allowed += x.count;
      byKind.set(x.kind, e);
    }
    const desc = [...byKind.entries()]
      .map(([k, v]) => `${k} × ${v.count}${v.allowed ? ` (${v.allowed} permitidas)` : ''}; l. ${v.line}`)
      .join(' · ');
    rows.push(`| \`${f.path}\` | ${desc} | ${ownerOf(f.path).owner} |`);
  }
  if (opts.limit !== undefined && n > opts.limit) rows.push(`| … | mais ${fmt(n - opts.limit)} arquivo(s) no JSON | |`);
  return rows;
}

/** Grava `<nome>.json` e `<nome>.md` na pasta de relatórios. Devolve os caminhos. */
export function writeReport(
  dir: string,
  name: string,
  results: ScanResult[],
  rawMeta: ReportMeta,
): { json: string; md: string } {
  // F8.12: nada das fontes extras além de contagens e "fonte nº N" vai para o arquivo
  const meta = reportableMeta(rawMeta);
  mkdirSync(dir, { recursive: true });
  const json = join(dir, `${name}.json`);
  const md = join(dir, `${name}.md`);
  writeFileSync(json, `${JSON.stringify({ format: 'novelo-privacy-report/1', meta, results }, null, 1)}\n`);
  const lines: string[] = [
    `# Varredura de privacidade — ${name}`,
    '',
    `${meta.at} · ${meta.what} · classe B ${meta.blockClassB ? 'BLOQUEIA' : 'só relata'} (pergunta 13)`,
    '',
    'Só contagens, caminhos, linhas e IDs (HMAC) — nunca o texto achado. Para ver o trecho no TERMINAL:',
    '`node tools/privacy/src/cli.ts <comando> --reveal` (não grava nada).',
    '',
  ];
  if (meta.dictionary) {
    const s = meta.dictionary.stats;
    lines.push(
      '## Dicionário (montado de local/, só na memória)',
      '',
      `Entradas: ${Object.entries(s.entries)
        .map(([k, v]) => `${k} ${fmt(v ?? 0)}`)
        .join(' · ')}`,
      '',
      `Recusadas pelos filtros: ${Object.entries(s.skipped)
        .map(([k, v]) => `${k} ${fmt(v)}`)
        .join(' · ')}`,
      '',
      `Fontes: projetos ${meta.dictionary.sources.projects.join(', ') || '—'}; perfis ${meta.dictionary.sources.profilesFrom} (${meta.dictionary.sources.profiles.join(', ') || '—'}); Data ${fmt(meta.dictionary.sources.dataFiles)} arquivos; VBA ${fmt(meta.dictionary.sources.vbaFiles)}; assets ${fmt(meta.dictionary.sources.assetFiles)}; mídia dos sites ${fmt(meta.dictionary.sources.siteMediaFiles)}; renders ${fmt(meta.dictionary.sources.renderFiles)}; ${fmt(meta.dictionary.sources.ms)} ms`,
      '',
      ...extraLines(meta.dictionary.sources.extra),
    );
  }
  for (const r of results) {
    lines.push(
      `## ${r.target} (${r.kind})`,
      '',
      `${fmt(r.files)} arquivos, ${fmt(Math.round(r.bytes / 1024))} KiB, ${fmt(r.ms)} ms. **Classe A que bloqueia: ${fmt(r.blockingA)} ocorrência(s) em ${fmt(r.blockingFiles)} arquivo(s).** Classe B: ${fmt(r.classB)}. Fontes: ${
        Object.entries(r.fonts)
          .map(([k, v]) => `${k} ${fmt(v)}`)
          .join(', ') || 'nenhuma'
      }.`,
      '',
      ...totalsTable(r),
      '',
      '### Classe A (por arquivo)',
      '',
      ...filesTable(r, { cls: 'A' }),
      '',
      '### Classe B (por arquivo)',
      '',
      ...filesTable(r, { cls: 'B', limit: 200 }),
      '',
    );
  }
  writeFileSync(md, `${lines.join('\n')}\n`);
  return { json, md };
}

/**
 * PENDÊNCIAS da classe A por DONO (para o `docs/PUBLICAR_ENGINE.md`, que é público): só caminho, tipos, contagens, o
 * pedido e a entrada da lista de permissões que aguarda aceite — nunca o texto achado. Os arquivos cujo ÚNICO bloqueio
 * é uma entrada `proposta` (ex. o nome do autor) saem num resumo à parte (contagem por entrada), sem a tabela.
 */
export function pendingByOwner(r: ScanResult): string[] {
  const groups = new Map<string, { howTo: string; rows: string[] }>();
  const onlyWaiting = new Map<string, { files: number; occurrences: number }>();
  for (const f of r.results) {
    const fs = f.findings.filter((x) => x.cls === 'A' && x.blocking);
    if (fs.length === 0) continue;
    if (fs.every((x) => x.allowedBy)) {
      for (const id of new Set(fs.map((x) => x.allowedBy as string))) {
        const w = onlyWaiting.get(id) ?? { files: 0, occurrences: 0 };
        w.files++;
        w.occurrences += fs.filter((x) => x.allowedBy === id).reduce((n, x) => n + x.count, 0);
        onlyWaiting.set(id, w);
      }
      continue;
    }
    const o = ownerOf(f.path);
    const byKind = new Map<FindingKind, number>();
    for (const x of fs) byKind.set(x.kind, (byKind.get(x.kind) ?? 0) + x.count);
    const waiting = [...new Set(fs.map((x) => x.allowedBy).filter(Boolean))];
    const g = groups.get(o.owner) ?? { howTo: o.howTo, rows: [] };
    g.rows.push(
      `| \`${f.path}\` | ${[...byKind].map(([k, n]) => `${k} × ${n}`).join(' · ')} | ${waiting.length ? `também aguarda: ${waiting.join(', ')}` : '—'} |`,
    );
    groups.set(o.owner, g);
  }
  const out: string[] = [];
  if (onlyWaiting.size) {
    out.push('Arquivos cujo ÚNICO bloqueio aguarda o aceite de uma entrada da lista de permissões:', '');
    for (const [id, w] of onlyWaiting) out.push(`- \`${id}\`: ${w.files} arquivo(s), ${w.occurrences} ocorrência(s)`);
    out.push('');
  }
  for (const [owner, g] of [...groups].sort(
    (a, b) => b[1].rows.length - a[1].rows.length || a[0].localeCompare(b[0]),
  )) {
    out.push(`#### ${owner} — ${g.rows.length} arquivo(s); pedido: ${g.howTo}`, '');
    out.push(
      '| Arquivo | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões |',
      '|---|---|---|',
      ...g.rows,
      '',
    );
  }
  return out;
}
