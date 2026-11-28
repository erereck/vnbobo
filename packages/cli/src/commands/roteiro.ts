/**
 * `vnbobo roteiro <pasta-do-roteiro> --dir <pasta-do-projeto> …` — roteiro em texto → projeto VNbobo (F8_DESENHO
 * §3.1, §3.5–§3.9; especificação: `docs/ROTEIRO.md`). Dono: **F8.03a** (o disco, a trava, a cópia conferida das imagens,
 * o `--catalogar`, o `checkLinkedAssets` e a chamada às regras moram em `cli/src/screenplay/**`).
 *
 *   vnbobo roteiro <pasta> --dir <projeto> [--cenas a,b | --capitulos cap1] [--integrar] [--vincular] [--relatorio <pasta>]
 *   vnbobo roteiro <pasta> --verificar [--dir <projeto>]          compila, avalia as regras e o Verificar; nada gravado
 *   vnbobo roteiro <pasta> --proposta <cena.vnr> [--relatorio …]   cena fora da lista oficial; nada gravado
 *   vnbobo roteiro <pasta> --catalogar <pasta-de-imagens>          grava/atualiza o catalogo.json do roteiro
 *
 * F8.03a-fix: `--com-dependencias` (PE03 — o escopo mais as cenas que ele cita, sem mescla) e `--json` (PE11 — o
 * resumo em JSON no stdout, as linhas de andamento no stderr; com `--relatorio`, também `resumo.json` lá).
 *
 * Código de saída: 0 ok; 1 erro (compilação, dados, validação, violação de regra de severidade "erro", ou o Verificar
 * com erro no projeto gravado); 2 uso errado. As opções e o texto de uso são registrados pelo S0 em `cli/src/index.ts`.
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { CliError, fmtInt } from '../config.ts';
import { cliCwd, locateProject } from '../project-dir.ts';
import { catalogImages } from '../screenplay/catalog.ts';
import {
  diagnosticLines,
  generateFromScreenplay,
  RoteiroUsageError,
  violationLine,
  type RoteiroOutcome,
} from '../screenplay/generate.ts';
import { readScreenplayFolder } from '../screenplay/read.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { printCliError } from './report.ts';

const USAGE =
  'vnbobo roteiro <pasta-do-roteiro> --dir <pasta-do-projeto> [--cenas <ids> | --capitulos <ids>] [--proposta <arquivo.vnr>] ' +
  '[--integrar] [--vincular] [--verificar] [--relatorio <pasta>] [--force] [--cache <pasta>] [--com-dependencias] [--json]\n' +
  '       vnbobo roteiro <pasta-do-roteiro> --catalogar <pasta-de-imagens>';

const list = (v: unknown): string[] =>
  typeof v === 'string'
    ? v
        .split(/[,\s]+/)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];

/** Quem integra (a trava): `VNBOBO_AGENTE`, senão o usuário do sistema. */
function agentName(): string {
  const env = process.env['VNBOBO_AGENTE'] ?? process.env['NOVELO_AGENTE'];
  if (env?.trim()) return env.trim().slice(0, 60);
  try {
    return userInfo().username || 'vnbobo';
  } catch {
    return 'vnbobo';
  }
}

export const run: CommandRun = async (positionals, values, io) => {
  const [folderArg, ...extra] = positionals;
  if (!folderArg || extra.length) {
    io.err(`Uso: ${USAGE}`);
    return 2;
  }
  const cwd = cliCwd();
  const folder = resolve(cwd, folderArg);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.err(`Erro: a pasta do roteiro não existe (ou não é uma pasta): ${folderArg}`);
    return 1;
  }
  const str = (k: string): string | undefined => (typeof values[k] === 'string' ? (values[k] as string) : undefined);
  try {
    // --- --catalogar ------------------------------------------------------------------------------------------------
    const catalogar = str('catalogar');
    if (catalogar !== undefined) {
      for (const k of ['dir', 'cenas', 'capitulos', 'proposta', 'integrar', 'vincular', 'verificar', 'relatorio'])
        if (values[k] !== undefined) {
          io.err(`--catalogar só grava o catálogo do roteiro: não use com --${k}`);
          return 2;
        }
      const f = readScreenplayFolder(folder);
      const cache = str('cache');
      const t0 = performance.now();
      const out = await catalogImages({
        folder,
        readRoot: f.readRoot,
        images: resolve(cwd, catalogar),
        catalogFile: f.catalogFile,
        ...(cache ? { cache: resolve(cwd, cache) } : {}),
        log: (l) => io.out(l),
      });
      const r = out.report;
      io.out(
        `Catálogo gravado: ${f.catalogFile} — ${fmtInt(out.files)} arquivo(s): ${fmtInt(r.novos.length)} novo(s), ${fmtInt(r.mudaram.length)} mudaram, ` +
          `${fmtInt(r.sumiram.length)} sumiram (marcados "ausente"), ${fmtInt(r.iguais)} iguais; ${fmtInt(out.decoded)} decodificada(s), ` +
          `${fmtInt(out.hashed)} lida(s) para o SHA-256 (${Math.round(performance.now() - t0)} ms)`,
      );
      for (const a of r.novos.slice(0, 30)) io.out(`  + ${a}`);
      for (const a of r.mudaram.slice(0, 30)) io.out(`  ~ ${a}`);
      for (const a of r.sumiram.slice(0, 30)) io.out(`  - ${a} (ausente)`);
      for (const x of r.renomeados) io.out(`  ! ${x.arquivo} → alias ${x.alias} (nome repetido)`);
      return 0;
    }

    // --- geração / verificação / proposta ------------------------------------------------------------------------------
    const verifyOnly = values['verificar'] === true;
    const proposta = str('proposta');
    let dir: string | undefined;
    let cache: string | undefined;
    if (values['dir'] !== undefined || (!verifyOnly && !proposta)) {
      const loc = locateProject(
        { positionals: [], values: { dir: values['dir'], cache: values['cache'] } },
        { requireProject: false },
      );
      dir = loc.dir;
      cache = loc.paths.cache;
    } else if (str('cache')) cache = resolve(cwd, str('cache') as string);
    const relatorio = str('relatorio');
    const json = values['json'] === true;
    const out = await generateFromScreenplay({
      folder,
      ...(dir ? { dir } : {}),
      ...(cache ? { cache } : {}),
      ...(list(values['cenas']).length ? { scenes: list(values['cenas']) } : {}),
      ...(list(values['capitulos']).length ? { chapters: list(values['capitulos']) } : {}),
      ...(proposta ? { proposal: resolve(cwd, proposta) } : {}),
      integrate: values['integrar'] === true,
      link: values['vincular'] === true,
      verifyOnly,
      ...(relatorio ? { report: resolve(cwd, relatorio) } : {}),
      force: values['force'] === true,
      withDependencies: values['com-dependencias'] === true,
      agent: agentName(),
      // com --json, o stdout é só o JSON: o andamento vai para o stderr
      log: (l) => (json ? io.err(l) : io.out(l)),
    });
    const how = { verifyOnly, proposal: !!proposta };
    if (json) {
      const text = `${JSON.stringify(roteiroSummary(out, how), null, 2)}\n`;
      if (relatorio) {
        const dirAbs = resolve(cwd, relatorio);
        mkdirSync(dirAbs, { recursive: true });
        writeFileSync(join(dirAbs, 'resumo.json'), text);
      }
      io.out(text.trimEnd());
      return exitCode(out);
    }
    return printOutcome(io, out, how);
  } catch (e) {
    if (e instanceof RoteiroUsageError) {
      io.err(e.message);
      io.err(`Uso: ${USAGE}`);
      return 2;
    }
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  }
};

/** O código de saída de uma geração (o mesmo com e sem `--json`). */
function exitCode(out: RoteiroOutcome): number {
  if (!out.ok) return 1;
  return out.verify?.issues.some((i) => i.severity === 'error') ? 1 : 0;
}

/**
 * PE11: o resumo legível por máquina (`--json`; `resumo.json` com `--relatorio`). Números crus (sem separador de
 * milhar); arquivos e posições RELATIVOS (nunca o caminho do PC).
 */
export function roteiroSummary(out: RoteiroOutcome, how: { verifyOnly: boolean; proposal: boolean }): unknown {
  const issues = out.verify?.issues ?? [];
  const count = (s: string): number => issues.filter((i) => i.severity === s).length;
  return {
    formato: 'roteiro-resumo/1',
    ok: out.ok,
    modo: how.verifyOnly ? 'verificar' : how.proposal ? 'proposta' : 'gerar',
    slides: out.sections?.reduce((n, s) => n + s.slides.length, 0) ?? 0,
    cenas: out.result?.scenes.length ?? 0,
    capitulos: out.project?.chapters.length ?? 0,
    arquivosGravados: out.written,
    imagens: out.assets
      ? { copiadas: out.assets.copied, vinculadas: out.assets.linked, semMudanca: out.assets.kept }
      : null,
    idsProvisorios: out.newIds,
    travamentosGravados: out.locksWritten,
    relatorios: out.reports,
    dependencias: out.dependencies ?? [],
    foraDoProjeto: out.outside ?? [],
    tempos: out.timings,
    verificar: out.verify ? { erros: count('error'), avisos: count('warn'), informativos: count('info') } : null,
    erros:
      out.diagnostics.filter((d) => d.severity === 'error').length +
      out.violations.filter((v) => v.severity === 'erro').length,
    avisos: out.diagnostics.filter((d) => d.severity === 'warning').length,
    diagnosticos: out.diagnostics.map((d) => ({
      severidade: d.severity,
      codigo: d.code,
      mensagem: d.message,
      ...(d.at ? { arquivo: d.at.file, linha: d.at.line, coluna: d.at.column } : {}),
    })),
    violacoes: out.violations.map((v) => ({
      severidade: v.severity,
      regra: v.rule,
      motivo: v.reason,
      cena: v.scene,
      arquivo: v.at.file,
      linha: v.at.line,
      coluna: v.at.column,
    })),
    achadosDoVerificar: issues.map((i) => ({
      severidade: i.severity,
      codigo: i.code,
      mensagem: i.message,
      ...(i.slideId ? { slide: i.slideId } : {}),
    })),
  };
}

/** O resumo no terminal; devolve o código de saída. */
function printOutcome(io: CliIO, out: RoteiroOutcome, how: { verifyOnly: boolean; proposal: boolean }): number {
  for (const l of diagnosticLines(out.diagnostics)) (/: erro /.test(l) ? io.err : io.out)(l);
  for (const v of out.violations) (v.severity === 'erro' ? io.err : io.out)(violationLine(v));
  const slides = out.sections?.reduce((n, s) => n + s.slides.length, 0) ?? 0;
  const t = out.timings;
  const times = ['ler', 'compilar', 'regras', 'validar', 'verificar', 'gravar', 'total']
    .filter((k) => t[k] !== undefined)
    .map((k) => `${k} ${fmtInt(t[k] as number)} ms`)
    .join(', ');
  const fresh = Object.entries(out.newIds)
    .map(([k, n]) => `${fmtInt(n)} ${k}`)
    .join(', ');
  const errors =
    out.diagnostics.filter((d) => d.severity === 'error').length +
    out.violations.filter((v) => v.severity === 'erro').length;
  if (!out.ok) {
    io.err(`Erro: ${fmtInt(errors)} erro(s) — NADA foi gravado (${times}).`);
    return 1;
  }
  const verifyErrors = out.verify?.issues.filter((i) => i.severity === 'error').length ?? 0;
  const verifyWarns = out.verify?.issues.filter((i) => i.severity === 'warn').length ?? 0;
  if (how.verifyOnly)
    io.out(
      `Verificado: ${fmtInt(slides)} slides, 0 erro de compilação/regras; Verificar: ${verifyErrors} erro(s), ${verifyWarns} aviso(s) — nada gravado (${times}).`,
    );
  else if (how.proposal) {
    io.out(
      `Cena proposta compilada e verificada na posição do @depois — nada gravado no projeto nem nos travamentos (${times}).`,
    );
    if (out.reports.length) io.out(`Relatórios: ${out.reports.join(', ')}`);
    else if (out.request) io.out(out.request);
  } else {
    io.out(
      `Gerado: ${fmtInt(slides)} slides em ${fmtInt(out.project?.chapters.length ?? 0)} capítulo(s); ${fmtInt(out.written.length)} arquivo(s) gravado(s)` +
        `${out.assets ? `; imagens: ${fmtInt(out.assets.copied)} copiada(s), ${fmtInt(out.assets.linked)} vinculada(s), ${fmtInt(out.assets.kept)} sem mudança` : ''}` +
        `${fresh ? `; IDs provisórios: ${fresh}${out.locksWritten.length ? ' (gravados nos travamentos)' : ' (grave com --integrar)'}` : ''} (${times}).`,
    );
    if (out.dependencies)
      io.out(
        `Dependências (--com-dependencias): ${fmtInt(out.dependencies.length)} cena(s) trazida(s)` +
          `${out.dependencies.length ? `: ${out.dependencies.slice(0, 20).join(', ')}${out.dependencies.length > 20 ? '…' : ''}` : ''}.`,
      );
    if (out.locksWritten.length) io.out(`Travamentos gravados: ${out.locksWritten.join(', ')}`);
    io.out(`Verificar: ${verifyErrors} erro(s), ${verifyWarns} aviso(s).`);
    if (out.reports.length) io.out(`Relatórios: ${out.reports.join(', ')}`);
  }
  for (const i of (out.verify?.issues ?? []).filter((x) => x.severity === 'error').slice(0, 20))
    io.err(`  [${i.code}] ${i.message}`);
  return verifyErrors ? 1 : 0;
}
