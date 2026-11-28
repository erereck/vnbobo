/**
 * Linha de comando da varredura (PLANO_F7 L1). Só lê (o repositório, `local/`, os distribuídos); grava SÓ em
 * `local/.cache/privacy/` (relatórios) e, no `third-party`, o arquivo pedido.
 *
 *   node tools/privacy/src/cli.ts baseline [--deep] [--reveal]   linha de base: versionados (`git ls-files`) e a
 *                                                               árvore candidata (versionados + novos não ignorados)
 *   node tools/privacy/src/cli.ts tree [--reveal]                a árvore que a exportação levaria, com a lista
 *   node tools/privacy/src/cli.ts scan <pasta|.zip|arquivo>      um distribuído qualquer (bundle, site, parte) ou uma
 *                                [--name n]                    pasta/arquivo do repositório (caminhos da raiz)
 *   node tools/privacy/src/cli.ts dist                           todos os distribuídos (ver `distributed.ts`)
 *   node tools/privacy/src/cli.ts sites                          sites dos jogos (local/dist): só nome de original
 *                                                               (`x.ext`), caminho de usuário, e-mail e segredo
 *   node tools/privacy/src/cli.ts radicais [--reveal]            revisão MANUAL: radicais de UMA palavra da mídia
 *                                                               dos jogos na árvore (o dicionário os pula; não bloqueia)
 *   node tools/privacy/src/cli.ts third-party [--out arquivo]    gera o THIRD_PARTY.md
 *   node tools/privacy/src/cli.ts profiles-check [jogo,…] [--bytes]  estado da mudança dos perfis (antes/depois/
 *                                                               misto) e, antes, perfis por caminho = embutidos byte a
 *                                                               byte nos projetos importados (`--bytes`: só os arquivos)
 *   node tools/privacy/src/cli.ts profiles-sync                  PASSO 0 do pedido 1: recopia os embutidos para
 *                                                               local/profiles se diferirem e grava o registro
 *   node tools/privacy/src/cli.ts fontes-extras [--reveal]       F8.12: confere a lista privada de fontes extras
 *                                                               (local/privacy/fontes-extras.json) e mostra SÓ
 *                                                               contagens por fonte (arquivos, candidatos, entradas);
 *                                                               `--reveal`: os nomes que ficaram de fora por serem
 *                                                               palavra comum pelo uso (só no terminal)
 *   node tools/privacy/src/export.ts …                           exportação pública (ver o arquivo)
 *
 * Opções: `--b-blocks` (classe B bloqueia: pergunta 13 = "não"); `--reveal` mostra os trechos NO TERMINAL (nunca
 * em arquivo; `!` marca o que bloqueia e `--so-bloqueio` mostra só esses); `--json` imprime o resumo em JSON;
 * `--janela N` (revisão manual) procura trechos de N palavras das falas longas em vez de 6; `--sem-fontes-extras`
 * deixa a lista de fontes extras de fora (a comparação "antes × depois"); `--fontes-extras <arquivo>` usa outra lista
 * (em `local/` ou fora do repositório). Código de saída: 0 sem bloqueio, 1 com classe A bloqueando, 2 com erro (a
 * lista de fontes extras quebrada ou uma fonte ausente também: a varredura não roda mais fraca em silêncio).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, posix, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { loadAllowlist } from './allowlist.ts';
import { EXPORT_EXCLUDE, KIND_CLASS, PRIVACY_PATHS, SITE_SCAN, type FindingKind } from './config.ts';
import type { RawTerm } from './dictionary.ts';
import { ExtraSourcesError, extraListLabel, type ExtraSourcesInfo } from './extra-sources.ts';
import { buildLocalDictionary, collectLocalInput } from './local-dictionary.ts';
import { Matcher } from './matcher.ts';
import { extraLines, writeReport, type ReportMeta } from './report.ts';
import { findStems, oneWordStems } from './review.ts';
import { scanTarget, type RevealItem, type ScanResult } from './scan.ts';
import { dirTarget, memoryTarget, treeTarget, zipTarget, type Target } from './sources.ts';

export const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

export interface CliIO {
  out: (s: string) => void;
  err: (s: string) => void;
}

const fmt = (n: number): string => n.toLocaleString('pt-BR');

function printReveal(io: CliIO, items: RevealItem[], onlyBlocking = false): void {
  const shown = onlyBlocking ? items.filter((r) => r.blocking) : items;
  if (shown.length === 0) return;
  io.out(`\n--reveal${onlyBlocking ? ' --so-bloqueio' : ''} (só no terminal; não foi gravado):`);
  for (const r of shown)
    io.out(`  ${r.blocking ? '!' : ' '} ${KIND_CLASS[r.kind]} ${r.kind.padEnd(12)} ${r.path}:${r.line}  «${r.value}»`);
}

function summary(io: CliIO, r: ScanResult): void {
  io.out(
    `${r.target}: ${fmt(r.files)} arquivos, classe A bloqueando ${fmt(r.blockingA)} em ${fmt(r.blockingFiles)} arquivo(s), classe B ${fmt(r.classB)}, ${fmt(r.ms)} ms`,
  );
  for (const [k, t] of Object.entries(r.totals) as [FindingKind, NonNullable<ScanResult['totals'][FindingKind]>][])
    io.out(
      `   ${KIND_CLASS[k]} ${k.padEnd(13)} ${fmt(t.occurrences).padStart(7)} ocorr. ${fmt(t.files).padStart(5)} arq. ${fmt(t.entries).padStart(5)} entradas  bloq. ${fmt(t.blocking)}  perm. ${fmt(t.allowed)}`,
    );
  if (r.fileStems)
    io.out(
      `   (palavras de nome de arquivo fora da forma "nome.ext" — título, item, faixa: conteúdo do jogo, não contam: ${fmt(r.fileStems.occurrences)} ocorr. em ${fmt(r.fileStems.files)} arq.)`,
    );
}

/**
 * O alvo do `scan <alvo>`: pasta, `.zip` ou UM arquivo qualquer (antes, todo alvo que não era pasta era lido como
 * zip). Dentro do repositório e fora de `local/`, os caminhos do relatório e da lista de permissões ficam os da RAIZ
 * (`prefix`): a pasta `tools/privacy` varrida sozinha dá os mesmos achados (e os mesmos donos) da árvore.
 */
export function scanArgTarget(root: string, abs: string, label: string): { target: Target; prefix?: string } {
  const isDir = statSync(abs).isDirectory();
  const rel = relative(root, abs).split(sep).join('/');
  const inRepo = rel !== '' && rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel) && !/^local(\/|$)/.test(rel);
  const dir = isDir ? rel : posix.dirname(rel);
  const prefix = inRepo && dir !== '.' && dir !== '' ? dir : undefined;
  const target = isDir
    ? dirTarget(abs, label)
    : extname(abs).toLowerCase() === '.zip'
      ? zipTarget(abs, label)
      : memoryTarget(label, { [basename(abs)]: new Uint8Array(readFileSync(abs)) });
  return prefix ? { target, prefix } : { target };
}

/**
 * Prepara dicionário + casador + lista de permissões (uma vez por comando). `extraSources: false` deixa as fontes
 * extras de fora (F8.12); `extraList` usa outra lista.
 */
export async function prepare(
  root: string,
  opts: {
    deep?: boolean;
    log?: (m: string) => void;
    windowWords?: number;
    extraSources?: boolean;
    extraList?: string;
  } = {},
) {
  const { windowWords, ...dictOpts } = opts;
  const { dict, sources } = await buildLocalDictionary({ root, ...dictOpts });
  const matcher = new Matcher(dict, windowWords ? { windowWords } : {});
  const allowlist = loadAllowlist(resolve(root, PRIVACY_PATHS.allowlist));
  return { dict, sources, matcher, allowlist };
}

/** Linha do terminal sobre as fontes extras (só contagens). */
function extraNotice(io: CliIO, sources: { extra?: ExtraSourcesInfo }): void {
  const x = sources.extra;
  if (!x) io.err('Fontes extras: DE FORA (--sem-fontes-extras).');
  else if (x.lista) {
    const ausentes = x.fontes.filter((f) => f.ausente).length;
    io.err(
      `Fontes extras: ${fmt(x.fontes.length)} fonte(s) da lista privada${ausentes ? ` (${fmt(ausentes)} opcional(is) AUSENTE(s))` : ''}, ${fmt(x.ms)} ms.`,
    );
  }
}

/**
 * A linha de comando. Erro da lista de fontes extras (F8.12) = mensagem clara (sem termo nem caminho de fora) e
 * código 2 — nunca uma varredura que roda sem as fontes que o autor pediu.
 */
export async function main(argv: string[], io: CliIO = { out: console.log, err: console.error }): Promise<number> {
  try {
    return await runCli(argv, io);
  } catch (err) {
    if (!(err instanceof ExtraSourcesError)) throw err;
    io.err(`ERRO nas fontes extras: ${err.message}`);
    return 2;
  }
}

async function runCli(argv: string[], io: CliIO): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      deep: { type: 'boolean' },
      reveal: { type: 'boolean' },
      'so-bloqueio': { type: 'boolean' },
      'b-blocks': { type: 'boolean' },
      json: { type: 'boolean' },
      name: { type: 'string' },
      out: { type: 'string' },
      root: { type: 'string' },
      apagar: { type: 'string' },
      bytes: { type: 'boolean' },
      janela: { type: 'string' },
      'sem-fontes-extras': { type: 'boolean' },
      'fontes-extras': { type: 'string' },
    },
  });
  const root = values.root ? resolve(values.root) : REPO_ROOT;
  const [cmd, arg] = positionals;
  const blockClassB = values['b-blocks'] === true;
  const reportsDir = resolve(root, PRIVACY_PATHS.reports);
  const at = new Date().toISOString();
  // F8.12: as fontes extras (lista privada) entram por padrão; a lista quebrada = erro claro e código 2
  const extraOpts = {
    ...(values['sem-fontes-extras'] ? { extraSources: false } : {}),
    ...(values['fontes-extras'] ? { extraList: resolve(values['fontes-extras']) } : {}),
  };

  if (cmd === 'fontes-extras') {
    // F8.12: confere a lista e mostra SÓ contagens por fonte (o rótulo do autor, o tipo, arquivos, entradas)
    if (extraOpts.extraSources === false) {
      io.err('fontes-extras com --sem-fontes-extras não confere nada.');
      return 2;
    }
    // os nomes que caíram como palavra comum: SÓ com --reveal e só no terminal (o resumo e os relatórios têm a contagem)
    const generic: [string, string][] = [];
    const { dict, sources } = await buildLocalDictionary({
      root,
      ...extraOpts,
      ...(values.reveal ? { extraOnGenericName: (fonte: string, nome: string) => generic.push([fonte, nome]) } : {}),
      log: (m) => io.err(m),
    });
    const x = sources.extra;
    if (!x?.lista) {
      io.out(
        `Sem lista de fontes extras (${extraListLabel(root, extraOpts.extraList)}): a varredura usa só local/ (como antes da F8.12).`,
      );
      return 0;
    }
    for (const line of extraLines(x)) if (line) io.out(line);
    const fromExtras = dict.entries.filter((e) => e.sources.some((s) => s.startsWith('extra:'))).length;
    io.out(`Entradas do dicionário com fonte extra: ${fmt(fromExtras)} de ${fmt(dict.entries.length)}.`);
    const dropped = x.fontes.reduce((n, f) => n + (f.genericos ?? 0), 0);
    if (values.reveal && generic.length) {
      io.out(
        '\n--reveal (só no terminal; não foi gravado): nomes de fora por serem palavra comum pelo uso nos textos:',
      );
      for (const [fonte, nome] of generic) io.out(`  ${fonte}: ${nome}`);
    } else if (dropped)
      io.out(`(${fmt(dropped)} nome(s) ficaram de fora por serem palavra comum pelo uso: --reveal mostra quais.)`);
    if (values.json) io.out(JSON.stringify(x));
    return 0;
  }

  if (cmd === 'profiles-sync') {
    const { syncProfiles } = await import('./profiles-move.ts');
    const r = syncProfiles(root);
    io.out(
      `estado: ${r.state.state}; recopiados para ${PRIVACY_PATHS.profiles}: ${r.copied.length ? r.copied.join(', ') : 'nenhum (já iguais)'}`,
    );
    io.out(`perfis local/profiles = embutidos: ${JSON.stringify(r.state.identical)}`);
    for (const p of r.state.problems) io.out(`PROBLEMA: ${p}`);
    const ok = r.state.state === 'antes' && r.state.problems.length === 0;
    io.out(ok ? 'OK (registro gravado)' : 'FALHOU: o passo 0 só vale ANTES do pedido 1 (embutidos presentes)');
    return ok ? 0 : 1;
  }

  if (cmd === 'profiles-check') {
    const { checkProfilesMove } = await import('./profiles-move.ts');
    const t0 = performance.now();
    const r = await checkProfilesMove(root, {
      ...(arg ? { games: arg.split(',') } : {}),
      ...(values.bytes ? { bytesOnly: true } : {}),
      log: (m) => io.err(m),
    });
    io.out(
      `estado: ${r.state.state} (embutidos: ${r.state.builtins.join(', ') || 'nenhum'}; catálogo com caminho: ${r.state.catalogSwitched ? 'sim' : 'não'})`,
    );
    if (r.state.state === 'depois')
      io.out(`perfis local/profiles = último embutido (${r.state.lastFrom}): ${JSON.stringify(r.state.matchesLast)}`);
    for (const p of r.state.problems) io.out(`PROBLEMA: ${p}`);
    for (const g of r.games)
      io.out(
        `${g.id}: perfil ${g.profileBefore} → ${g.profileAfter} (lido de ${g.fromBefore} → ${g.fromAfter}); ${fmt(g.equal)} de ${fmt(g.files)} arquivos iguais` +
          `${g.different.length ? `, DIFERENTES: ${g.different.join(', ')}` : ''}${g.onlyBefore.length + g.onlyAfter.length ? `, só antes ${g.onlyBefore.length} / só depois ${g.onlyAfter.length}` : ''}; --no-write ${g.noWriteOk ? 'ok' : `FALHOU (${g.noWriteError})`}; ${fmt(g.ms)} ms`,
      );
    if (r.state.state === 'antes') io.out(`perfis local/profiles = embutidos: ${JSON.stringify(r.profilesIdentical)}`);
    io.out(`${r.ok ? 'OK' : 'FALHOU'} em ${fmt(Math.round(performance.now() - t0))} ms`);
    if (values.json) io.out(JSON.stringify(r));
    return r.ok ? 0 : 1;
  }

  if (cmd === 'pedidos-diff') {
    // o pedido do L1 (perfis para local/) foi aplicado no G16 (W13) e a pasta saiu na W15: um pedido NOVO tem nome
    if (!arg) {
      io.err('Uso: node tools/privacy/src/cli.ts pedidos-diff <nome> [--apagar a,b]');
      return 2;
    }
    const { writePedido } = await import('./pedidos.ts');
    const name = arg;
    const del = values.apagar ? values.apagar.split(',').filter(Boolean) : [];
    const r = writePedido(root, name, del);
    io.out(
      `pedido ${relative(root, r.patch)}: ${r.files.length} arquivo(s)${del.length ? `; apagar ${del.length}` : ''}`,
    );
    return 0;
  }

  if (cmd === 'pendencias') {
    // tabela por dono a partir de um relatório já gravado (padrão: a exportação de hoje, senão a árvore de hoje)
    const { pendingByOwner } = await import('./report.ts');
    const day = at.slice(0, 10);
    const file =
      arg ??
      [`exportacao-${day}.json`, `arvore-${day}.json`].map((n) => resolve(reportsDir, n)).find((f) => existsSync(f));
    if (!file || !existsSync(file)) {
      io.err('Sem relatório: rode `tree` ou a exportação antes (ou passe o .json).');
      return 2;
    }
    const rep = JSON.parse(readFileSync(file, 'utf8')) as { results: ScanResult[] };
    for (const r of rep.results) io.out([`### ${r.target}`, '', ...pendingByOwner(r)].join('\n'));
    return 0;
  }

  if (cmd === 'third-party') {
    const { writeThirdParty } = await import('./third-party.ts');
    const out = resolve(values.out ?? resolve(root, 'THIRD_PARTY.md'));
    const r = writeThirdParty(root, out);
    io.out(
      `THIRD_PARTY.md: ${fmt(r.packages)} pacotes (${fmt(r.runtime)} distribuídos, ${fmt(r.dev)} só de desenvolvimento) → ${relative(root, out) || out}`,
    );
    return 0;
  }

  if (cmd === 'radicais') {
    // revisão MANUAL (W15): não grava nada e não bloqueia; a palavra só com --reveal (terminal)
    // só a mídia dos jogos de local/ (as fontes extras não entram nesta revisão)
    const { input } = await collectLocalInput({ root, extraSources: false, log: (m) => io.err(m) });
    const stems = oneWordStems(
      [...input.files].filter((t: RawTerm) => /:(Data|original)$|^(termos|artes)$/.test(t.source)),
    );
    const hits = findStems(treeTarget(root, EXPORT_EXCLUDE, { name: 'arvore exportavel' }), stems);
    io.out(
      `radicais de UMA palavra da mídia dos jogos (≥ 4 letras, fora das palavras comuns): ${fmt(stems.length)}; na árvore exportável: ${fmt(hits.length)} — confira cada um (palavra comum fica; nome próprio do jogo vira exemplo inventado)`,
    );
    hits.forEach((h, i) =>
      io.out(
        `  ${values.reveal ? `«${h.stem}»` : `#${i + 1}`}  ${fmt(h.paths.length)} arquivo(s): ${h.paths.slice(0, 4).join(', ')}${h.paths.length > 4 ? ', …' : ''}`,
      ),
    );
    return 0;
  }

  if (!['baseline', 'tree', 'scan', 'dist', 'sites'].includes(cmd ?? '')) {
    io.err(
      'Uso: node tools/privacy/src/cli.ts baseline|tree|scan <alvo>|dist|sites|radicais|third-party|pendencias|profiles-check|profiles-sync|fontes-extras [--deep] [--reveal] [--b-blocks] [--janela N] [--sem-fontes-extras] [--fontes-extras <lista>]',
    );
    return 2;
  }
  // `--janela 5`: revisão MANUAL mais fina (trechos de 5 palavras; acusa também frase comum — medido em 18/10: +1
  // achado verdadeiro e +2 falsos na árvore exportada); o padrão (6) é o que o portão e a exportação usam
  const janela = values.janela ? Number(values.janela) : undefined;
  if (janela !== undefined && !(Number.isInteger(janela) && janela >= 3)) {
    io.err('--janela precisa ser um inteiro >= 3');
    return 2;
  }
  const { dict, sources, matcher, allowlist } = await prepare(root, {
    ...(values.deep ? { deep: true } : {}),
    ...(janela ? { windowWords: janela } : {}),
    ...extraOpts,
    log: (m) => io.err(m),
  });
  if (!sources.catalog && sources.projects.length === 0 && !sources.extra?.lista)
    io.err(
      'Aviso: sem local/ — o dicionário está vazio; só as regras fixas (caminho, e-mail, segredo, fonte, perfil) valem.',
    );
  extraNotice(io, sources);
  const meta = (what: string): ReportMeta => ({
    at,
    what,
    dictionary: { stats: dict.stats, sources },
    allowlist: PRIVACY_PATHS.allowlist,
    blockClassB,
  });
  const scanOpts = { matcher, allowlist, blockClassB, reveal: values.reveal === true };
  const results: ScanResult[] = [];
  const reveal: RevealItem[] = [];
  const run = (t: Target, prefix?: string): ScanResult => {
    const { result, reveal: rv } = scanTarget(t, { ...scanOpts, ...(prefix ? { prefix } : {}) });
    results.push(result);
    reveal.push(...rv);
    summary(io, result);
    return result;
  };

  let name: string;
  if (cmd === 'baseline') {
    // SEM a lista de permissões e sem exclusões: a foto do que existe hoje
    const base = { matcher, blockClassB, reveal: values.reveal === true };
    for (const [t, label] of [
      [treeTarget(root, ['local/**'], { trackedOnly: true, name: 'versionados (git ls-files)' }), 'versionados'],
      [treeTarget(root, ['local/**'], { name: 'arvore candidata (versionados + novos)' }), 'arvore'],
    ] as const) {
      const { result, reveal: rv } = scanTarget(t, base);
      results.push(result);
      reveal.push(...rv);
      summary(io, result);
      void label;
    }
    name = `baseline-${at.slice(0, 10)}`;
  } else if (cmd === 'tree') {
    run(treeTarget(root, EXPORT_EXCLUDE, { name: 'arvore exportavel (com a lista de permissões)' }));
    name = `arvore-${at.slice(0, 10)}`;
  } else if (cmd === 'scan') {
    if (!arg || !existsSync(arg)) {
      io.err(`Alvo não encontrado: ${arg ?? '(nenhum)'}`);
      return 2;
    }
    const abs = resolve(arg);
    const label = values.name ?? basename(abs);
    const { target, prefix } = scanArgTarget(root, abs, label);
    run(target, prefix);
    name = `scan-${label}-${at.slice(0, 10)}`;
  } else if (cmd === 'sites') {
    // sites dos JOGOS (local/dist/<jogo>): o texto do jogo é esperado ali; contam só nome de arquivo original escrito
    // como nome de arquivo (`x.ext` — o radical sozinho é o título, o item, a faixa: W15, `SITE_SCAN`), caminho de
    // usuário, e-mail e segredo (o B1 tira o `import` do project.json publicado)
    const distDir = resolve(root, PRIVACY_PATHS.dist);
    for (const id of existsSync(distDir) ? readdirSync(distDir) : []) {
      const dir = resolve(distDir, id);
      if (!existsSync(resolve(dir, 'index.html'))) continue;
      const { result, reveal: rv } = scanTarget(dirTarget(dir, `site ${id}`, ['.git']), {
        ...scanOpts,
        ...SITE_SCAN,
      });
      results.push(result);
      reveal.push(...rv);
      summary(io, result);
    }
    name = `sites-${at.slice(0, 10)}`;
  } else {
    const { distributedTargets, cleanupDistributed } = await import('./distributed.ts');
    const items = await distributedTargets(root, (m) => io.err(m));
    try {
      for (const d of items) {
        if (!d.target) {
          io.out(`${d.name}: ${d.note}`);
          continue;
        }
        run(d.target);
      }
    } finally {
      cleanupDistributed(items);
    }
    name = `distribuidos-${at.slice(0, 10)}`;
  }
  const files = writeReport(reportsDir, name, results, meta(cmd === 'scan' ? (arg ?? '') : (cmd ?? '')));
  io.out(`\nRelatório: ${relative(root, files.md)} (+ .json)`);
  if (values.json)
    io.out(
      JSON.stringify(
        results.map((r) => ({ target: r.target, blockingA: r.blockingA, classB: r.classB, totals: r.totals })),
      ),
    );
  if (values.reveal) printReveal(io, reveal, values['so-bloqueio'] === true);
  return results.some((r) => r.blockingA > 0) ? 1 : 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
