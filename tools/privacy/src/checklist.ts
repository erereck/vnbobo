/**
 * CHECKLIST da publicação pública da engine (PLANO_F7 L1, os 9 itens), avaliado na árvore EXPORTADA. Cada item tem um
 * resultado medido (ou "manual" quando só o autor faz: o 1º commit/push).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { POWERPOINT_EXTENSIONS, type FindingKind } from './config.ts';
import { ownerOf } from './owners.ts';
import type { ScanResult } from './scan.ts';

export type ItemStatus = 'ok' | 'falha' | 'pendente' | 'manual' | 'nao-medido';

export interface ChecklistItem {
  n: number;
  title: string;
  status: ItemStatus;
  /** Resultado medido, em uma frase (sem conteúdo privado: contagens e caminhos). */
  result: string;
  /** O que falta, com o dono. */
  todo?: string[];
}

export interface Checklist {
  items: ChecklistItem[];
  ok: boolean;
}

export interface GateRun {
  /**
   * `code` = o que vale (0 depois de uma repetição verde); `firstCode` = o da 1ª rodada completa, quando falhou;
   * `starved` = rodadas perdidas ANTES porque a máquina não iniciou processos (0xC0000142), refeitas inteiras (W16).
   */
  steps: { script: string; code: number; ms: number; firstCode?: number; starved?: StarvedRun[] }[];
  /** Contagens da 1ª rodada completa do `npm test`. */
  tests?: VitestCounts;
  /** Os arquivos que falharam na 1ª rodada, rodados de novo sozinhos uma vez (`runGate`, W16). */
  retry?: { files: string[]; code: number; ms: number; tests?: VitestCounts; starved?: StarvedRun[] };
  ok: boolean;
}

/** Uma rodada perdida porque a MÁQUINA não iniciou processos (o log dela fica em `log`, ao lado dos outros). */
export interface StarvedRun {
  code: number;
  ms: number;
  log: string;
}

export interface VitestCounts {
  passed: number;
  failed: number;
  skipped: number;
  todo: number;
  filesPassed: number;
  filesFailed: number;
  filesSkipped: number;
  /** Erros NÃO tratados ("Errors  N errors": worker que morreu…) — só quando houve. */
  errors?: number;
}

export interface ChecklistInput {
  root: string;
  /** Pasta da árvore exportada. */
  out: string;
  scan: ScanResult;
  /** Portão GLOBAL na cópia SEM `local/` (o item 8). */
  gate?: GateRun;
  /** `npm test` na cópia COM o `local/` simulado (`--com-local --gate`; critério (b) do L1), quando rodou. */
  gateWithLocal?: GateRun;
  distributed?: ScanResult[];
  /** De onde veio a varredura dos distribuídos e o carimbo (sha256 + data) de cada alvo do disco (W15). */
  distributedNote?: string;
}

const toPosix = (p: string): string => p.split(sep).join('/');

function walk(dir: string, skip: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const go = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) go(p);
      else if (e.isFile()) out.push(toPosix(relative(dir, p)));
    }
  };
  go(dir);
  return out;
}

/** Uma rodada do portão numa frase: passos, contagens e a repetição dos arquivos que falharam (se houve). */
export function gateSummary(g: GateRun, skippedWhy: string): string {
  const steps = g.steps
    .map(
      (s) =>
        `${s.script} ${s.code === 0 ? (s.firstCode ? 'ok NA REPETIÇÃO' : 'ok') : `FALHOU (${codeLabel(s.code)})`} em ${Math.round(s.ms / 1000)} s${starvedNote(s.starved)}`,
    )
    .join('; ');
  const t = g.tests;
  const counts = t
    ? `; testes: ${t.passed} passaram, ${t.failed} falharam, ${t.skipped} pulados (${skippedWhy}), ${t.todo} todo${t.errors ? `; ${t.errors} erro(s) não tratado(s) do Vitest — rodada INCOMPLETA` : ''}`
    : '';
  const r = g.retry;
  const retry = r
    ? `; ${r.files.length} arquivo(s) que falharam na 1ª rodada rodados de novo sozinhos: ${r.code === 0 ? 'VERDES' : `FALHARAM DE NOVO (${codeLabel(r.code)})`}${r.tests ? ` (${r.tests.passed} passaram, ${r.tests.failed} falharam)` : ''}${starvedNote(r.starved)} — ${r.files.join(', ')}`
    : '';
  return `${steps}${counts}${retry}`;
}

/** Código de saída legível: os NTSTATUS do Windows (≥ 0xC0000000) com o hexadecimal e, o 0xC0000142, o que é. */
export function codeLabel(code: number): string {
  const u = code < 0 ? code + 2 ** 32 : code;
  if (u === 0xc0000142) return `${code} = 0xC0000142: a máquina não iniciou processos`;
  return u >= 0xc0000000 ? `${code} = 0x${u.toString(16).toUpperCase()}` : String(code);
}

/** As rodadas perdidas por falta de recursos da máquina, refeitas inteiras (W16). */
function starvedNote(s: readonly StarvedRun[] | undefined): string {
  return s?.length
    ? ` [antes: ${s.length} rodada(s) perdida(s) porque a máquina não iniciou processos (0xC0000142), refeita(s) inteira(s) — ${s.map((x) => x.log).join(', ')}]`
    : '';
}

const count = (scan: ScanResult, kinds: readonly FindingKind[], blockingOnly = true): number =>
  scan.results.reduce(
    (n, r) =>
      n +
      r.findings
        .filter((f) => kinds.includes(f.kind) && (!blockingOnly || f.blocking))
        .reduce((m, f) => m + f.count, 0),
    0,
  );

/** Arquivos com bloqueio de certos tipos, com o dono (para o "o que falta"). */
function todoFor(scan: ScanResult, kinds?: readonly FindingKind[]): string[] {
  const out: string[] = [];
  for (const r of scan.results) {
    const fs = r.findings.filter((f) => f.blocking && (!kinds || kinds.includes(f.kind)));
    if (!fs.length) continue;
    const pending = fs.filter((f) => f.allowedBy).map((f) => f.allowedBy);
    out.push(
      `${r.path} — ${[...new Set(fs.map((f) => f.kind))].join(', ')} × ${fs.reduce((n, f) => n + f.count, 0)} (${ownerOf(r.path).owner}${pending.length ? `; aguardando aceite: ${[...new Set(pending)].join(', ')}` : ''})`,
    );
  }
  return out;
}

export function evaluateChecklist(input: ChecklistInput): Checklist {
  const { out, scan } = input;
  const files = walk(out, new Set(['node_modules', '.git']));
  const items: ChecklistItem[] = [];

  // 1. classe A = 0
  const a = scan.blockingA;
  items.push({
    n: 1,
    title: '0 ocorrências da classe A na árvore exportada (classe B conforme a pergunta 13)',
    status: a === 0 ? 'ok' : 'pendente',
    result: `classe A bloqueando: ${a} em ${scan.blockingFiles} arquivo(s); classe B: ${scan.classB} (relatada; pergunta 13 = padrão "pode")`,
    ...(a ? { todo: todoFor(scan) } : {}),
  });

  // 2. nada dos jogos: perfis, catálogo, relatório, render, originais, mídia, chave
  const gameFiles = files.filter((f) => {
    const base = f.slice(f.lastIndexOf('/') + 1).toLowerCase();
    const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : '';
    return (
      POWERPOINT_EXTENSIONS.has(ext) ||
      base === 'games.json' ||
      base === 'art-sources.json' ||
      /\.(pem|key|p12|pfx)$/.test(base) ||
      /(^|\/)renders\//.test(f)
    );
  });
  const hard = count(scan, ['game-file', 'asset-bytes', 'secret', 'asset-id', 'asset-hash']);
  items.push({
    n: 2,
    title: 'Nenhum perfil dos jogos, games.json, relatório, render, .pptm, mídia dos jogos ou chave na árvore',
    status: gameFiles.length === 0 && hard === 0 ? 'ok' : 'pendente',
    result: `${gameFiles.length} arquivo(s) proibido(s) por nome/extensão; ${hard} achado(s) de perfil/mídia/AssetId/segredo`,
    ...(gameFiles.length || hard
      ? { todo: [...gameFiles, ...todoFor(scan, ['game-file', 'asset-bytes', 'secret', 'asset-id', 'asset-hash'])] }
      : {}),
  });

  // 3. fixtures sintéticas: binários de teste/fixture listados e nenhum com bytes dos jogos
  const binFixtures = files.filter(
    (f) =>
      /(^|\/)(fixtures|test|e2e)\//.test(f) &&
      /\.(png|jpe?g|gif|webp|bmp|wav|mp3|m4a|ogg|mp4|webm|pptx|pptm|zip|woff2?|ttf)$/i.test(f),
  );
  const fixtureHits = scan.results.filter(
    (r) => binFixtures.includes(r.path) && r.findings.some((f) => f.kind === 'asset-bytes' || f.kind === 'game-file'),
  );
  items.push({
    n: 3,
    title: 'Fixtures só sintéticas (format/fixtures, gerador de .pptx), imagens geradas',
    status: fixtureHits.length === 0 ? 'ok' : 'pendente',
    result: `${binFixtures.length} binário(s) de teste/fixture na árvore, ${fixtureHits.length} com os bytes de um arquivo dos jogos (sha256 contra assets, mídia dos sites e perfis)`,
    ...(fixtureHits.length ? { todo: fixtureHits.map((r) => r.path) } : {}),
  });

  // 4. fontes da Microsoft/Monotype
  const fontFiles = files.filter((f) => /\.(ttf|otf|ttc|woff2?|eot|fntdata)$/i.test(f));
  const ms = count(scan, ['ms-font']);
  items.push({
    n: 4,
    title: 'Nenhuma fonte da Microsoft/Monotype (nem .fntdata) — por nome e por assinatura',
    status: ms === 0 ? 'ok' : 'falha',
    result: `${fontFiles.length} arquivo(s) de fonte na árvore; ${ms} da Microsoft/Monotype (nome do arquivo + tabela name/OS2)${scan.fonts['desconhecida'] ? `; ${scan.fonts['desconhecida']} sem licença declarada (conferir)` : ''}`,
    ...(ms ? { todo: todoFor(scan, ['ms-font']) } : {}),
  });

  // 5. histórico novo; .gitignore com local/; nada de nul/cache na raiz
  const gitignore = existsSync(join(out, '.gitignore')) ? readFileSync(join(out, '.gitignore'), 'utf8') : '';
  const rootEntries = readdirSync(out).filter((e) => e !== 'node_modules');
  const stray = rootEntries.filter(
    (e) => /^(nul|con|prn|aux|\.cache|coverage|dist|local)$/i.test(e) || e.endsWith('.log'),
  );
  const hasGit = existsSync(join(out, '.git'));
  const ignoresLocal = /^local\/?$/m.test(gitignore);
  const sourceNul = existsSync(resolve(input.root, 'nul'));
  items.push({
    n: 5,
    title: 'Histórico NOVO (1 commit); .gitignore com local/; nada de nul ou cache na raiz',
    status: !hasGit && ignoresLocal && stray.length === 0 ? 'manual' : 'pendente',
    result: `a cópia ${hasGit ? 'TEM .git (não devia)' : 'não tem .git (o autor faz git init + 1 commit)'}; .gitignore ${ignoresLocal ? 'ignora local/' : 'NÃO ignora local/'}; soltos na raiz da cópia: ${stray.length ? stray.join(', ') : 'nenhum'}${sourceNul ? '; no repositório de origem há um arquivo "nul" solto (não exportado — avisar o dono)' : ''}`,
  });

  // 6. README sem caminho local nem dado pessoal; e-mail só noreply
  const readme = scan.results.find((r) => r.path === 'README.md');
  const readmeBad =
    readme?.findings.filter((f) => f.blocking && ['user-path', 'email', 'name', 'text'].includes(f.kind)) ?? [];
  const authors: string[] = [];
  for (const f of files.filter((x) => x.endsWith('package.json'))) {
    const pj = JSON.parse(readFileSync(join(out, f), 'utf8')) as { author?: unknown; contributors?: unknown };
    const s = JSON.stringify([pj.author ?? null, pj.contributors ?? null]);
    for (const m of s.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g))
      if (!/@users\.noreply\.github\.com$/i.test(m[0])) authors.push(`${f}: e-mail de autor que não é noreply`);
  }
  items.push({
    n: 6,
    title: 'README.md sem caminho local nem dado pessoal; e-mail do autor só o noreply',
    status: readmeBad.length === 0 && authors.length === 0 ? 'ok' : 'pendente',
    result: `README: ${readmeBad.length} achado(s) bloqueando; package.json com e-mail que não é noreply: ${authors.length}`,
    ...(readmeBad.length || authors.length ? { todo: [...authors, ...(readmeBad.length ? ['README.md'] : [])] } : {}),
  });

  // 7. licenças
  const license = existsSync(join(out, 'LICENSE')) ? readFileSync(join(out, 'LICENSE'), 'utf8') : '';
  const third = existsSync(join(out, 'THIRD_PARTY.md')) ? readFileSync(join(out, 'THIRD_PARTY.md'), 'utf8') : '';
  const mit = /^MIT License/m.test(license) && /Permission is hereby granted, free of charge/.test(license);
  const fontsCited = /OFL-1\.1/.test(third) && /@fontsource\//.test(third);
  items.push({
    n: 7,
    title: 'Licenças: LICENSE (MIT), THIRD_PARTY.md, licenças das fontes (OFL/Apache) citadas',
    status: mit && third.length > 0 && fontsCited ? 'ok' : 'pendente',
    result: `LICENSE ${mit ? 'MIT' : 'AUSENTE ou não-MIT'}; THIRD_PARTY.md ${third ? `${statSync(join(out, 'THIRD_PARTY.md')).size} B` : 'ausente'}; fontes OFL citadas: ${fontsCited ? 'sim' : 'não'}`,
  });

  // 8. portão global na árvore exportada (sem local/; e o `npm test` com o local/ simulado, quando pedido)
  const g = input.gate;
  const gl = input.gateWithLocal;
  const both = g && (gl ? [g, gl] : [g]);
  items.push({
    n: 8,
    title: `Portão GLOBAL verde NA ÁRVORE EXPORTADA (node_modules como o de um npm ci: terceiros por links físicos, @vnbobo/* da cópia; sem local/${gl ? ' e, de novo, o npm test COM o local/ simulado' : ''})`,
    status: both ? (both.every((x) => x.ok) ? 'ok' : 'falha') : 'nao-medido',
    result: g
      ? `sem local/: ${gateSummary(g, 'dados reais sem local/')}${gl ? ` || COM local/ simulado: ${gateSummary(gl, 'dados reais ausentes')}` : ''}`
      : 'não rodado nesta exportação (use --gate)',
    ...(both && !both.every((x) => x.ok)
      ? {
          todo: [
            `ver os logs gate-*.log ao lado do export.json (${gl ? 'gate-sem-local/ e gate-com-local/' : 'gate-sem-local/'})`,
          ],
        }
      : {}),
  });

  // 9. distribuídos
  const d = input.distributed;
  const dBlocking = d?.reduce((n, r) => n + r.blockingA, 0) ?? 0;
  items.push({
    n: 9,
    title:
      'O que é distribuído (bundles, portátil, Worker do importador, site sintético, partes da atualização) passa na varredura',
    status: d ? (dBlocking === 0 ? 'ok' : 'pendente') : 'nao-medido',
    result: d
      ? `${d.map((r) => `${r.target}: classe A ${r.blockingA}, classe B ${r.classB}`).join('; ')}${input.distributedNote ? ` — ${input.distributedNote}` : ''}`
      : 'não medido (rode `node tools/privacy/src/cli.ts dist` antes da exportação)',
    ...(d && dBlocking ? { todo: d.flatMap((r) => todoFor(r)) } : {}),
  });

  return { items, ok: items.every((i) => i.status === 'ok' || i.status === 'manual') };
}
